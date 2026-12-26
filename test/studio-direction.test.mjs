import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { after, test } from 'node:test';

import { closeCompositionBrowsers, readTimeline, renderComposition } from '../runtime/composition-render.mjs';
import { prepareDucking, duckFilter, duckGain } from '../runtime/composition-ducking.mjs';
import { mixPcm, sliceAudio } from '../runtime/composition-quality.mjs';
import { stageScore, refreshScore } from '../runtime/creative-score.mjs';
import { directFilm } from '../runtime/film-director.mjs';
import { surfaceMotion, surfaceRenderer } from '../runtime/studio-surface.mjs';
import { autoBalance } from '../runtime/studio-balance.mjs';
import { planAutoSfxFromScenes, synthesizeStudioBundle } from '../runtime/synth-engine.mjs';

const ffmpeg=process.env.PIXELOOP_FFMPEG ?? 'ffmpeg';
const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};
after(()=>closeCompositionBrowsers());
async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(),'pl-score-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
const shot = (phase='full',frames=90) => ({
  id:'confirm',title:'确认排期',transition:'cut',frames,layout:'operation',
  operation:{subject:'拍摄单',before:'等待确认',action:'确认排期',after:'已排入周五',phase},
});
const film = () => ({width:640,height:360,duration:3,fps:30,audio:[],scenes:[shot()]});

test('only an actual press produces a tap and a separate result follows its visual checkpoint',()=>{
  const hits=(phase,n=450)=>planAutoSfxFromScenes([shot(phase,n)],30).map(e=>[e.semantic,Math.round(e.at*30)]);
  assert.deepEqual(hits('full'),[['press',207],['result',368]]);
  assert.deepEqual(hits('action'),[['press',225],['result',404]]);
  assert.deepEqual(hits('before'),[]);
  assert.deepEqual(hits('after'),[]);
  assert.equal(hits('full',6).length,1);
});

test('parallel results share one clock but separate in pitch and position, then converge',()=>{
  const {plan}=directFilm({title:'协同检索',brief:'输入「便携电源」，关键词和语义检索同时召回，去重合并，再按相关性排序。片尾：免费试用',duration:15,fps:30});
  const [left,right]=plan.events.filter(e=>e.semantic==='branch');
  const merge=plan.events.find(e=>e.semantic==='merge');
  assert.equal(left.frame,right.frame);
  assert.notEqual(left.pitch,right.pitch);
  assert.ok(left.pan<0 && right.pan>0 && merge.pan===0 && merge.frame>left.frame);
});

test('the shot changes orchestration with the brand and tempo fixed, copy edits do not change the score',async t=>{
  const outDir=await folder(t);
  const compose=async scene=>(await synthesizeStudioBundle({outDir,duration:3,sampleRate:12000,fps:30,
    brandName:'Orbit',mood:'minimal',bpm:112,cues:[],scenes:[{...scene,frames:90}]})).plan;
  const parts=[];
  for (const scene of [shot(),{layout:'stage3d'},{continuous:{motif:'rigid'}},{layout:'chart'}])
    parts.push(await compose(scene));
  assert.deepEqual(parts.map(p=>p.direction.texture),['demo','spatial','physical','data']);
  assert.equal(new Set(parts.map(p=>p.tracks[0].instrument)).size,4);
  assert.deepEqual((await compose({...shot(),title:'周五'})).tracks,parts[0].tracks);
  assert.equal(parts[0].tracks.length,5);
});

test('rolling sound follows supported motion across cuts, with no sound during the initial rest',()=>{
  const {scenes}=directFilm({title:'力量的传递',brief:'一颗黄铜球沿斜坡滚下，依次撞倒六块多米诺骨牌，无字幕',duration:15,fps:30});
  let frames=0;
  for(const scene of scenes){scene.startFrame=frames;frames+=scene.frames;}
  const motion=surfaceMotion({scenes,frames,fps:30},640,360);
  const first=motion.speed.findIndex(x=>x>.1);
  assert.ok(first>0 && motion.pan[first]<0 && motion.speed.at(-1)===0);
  const reverse=structuredClone(scenes);
  for(const s of reverse) s.continuous.rigid.direction='left';
  const mirror=surfaceMotion({scenes:reverse,frames,fps:30},640,360);
  assert.deepEqual(mirror.speed,motion.speed);
  assert.deepEqual(mirror.distance,motion.distance);
  const portrait=surfaceMotion({scenes,frames,fps:30},360,640);
  assert.ok(motion.distance[first]>0 && portrait.distance[first]>motion.distance[first]);
  assert.ok(Math.abs(mirror.pan[first]+motion.pan[first])<.0001);
  const length=8000*5, L=new Float32Array(length),R=new Float32Array(length);
  surfaceRenderer(motion,8000)(0,length,L,R);
  assert.ok(L.slice(0,200).every(x=>x===0));
  const power=a=>a.reduce((s,v)=>s+v*v,0);
  assert.ok(power(L)>power(R) && power(R)>0);
  assert.equal(surfaceMotion({scenes:[shot()],frames:90,fps:30},640,360),undefined);
});

test('recuts update generated cues, clean up static shots and retain explicit cue moves',async t=>{
  const dir=await folder(t), assets=[], raw=film();
  await stageScore({dir,raw,assets,mood:'minimal'});
  const refresh=async fn=>{
    const previous=structuredClone(raw);
    fn(raw);
    return refreshScore({dir,raw,assets,previous});
  };
  const {musicPath,foleyPath,attacks}=raw.studioScore;
  assert.ok(foleyPath && attacks.length===2 && attacks.every(a=>Number.isFinite(a.relativeDb)));
  assert.equal(await refresh(x=>x.scenes[0].title='周五'),false);
  assert.equal(await refresh(x=>x.scenes[0].operation.region={x:.7,width:.2}),true);
  assert.ok(raw.studioScore.events[0].pan>0);
  assert.equal(raw.studioScore.musicPath,musicPath);
  assert.notEqual(raw.studioScore.foleyPath,foleyPath);
  await refresh(x=>x.scenes[0]=shot('after'));
  assert.equal(raw.studioScore.foleyPath,null);
  assert.deepEqual(raw.audio.map(a=>a.role),['music']);
  assert.deepEqual(raw.avCues,[]);
  await refresh(x=>x.scenes[0]=shot('action',120));
  assert.deepEqual(raw.studioScore.events.map(e=>e.frame),[60,107]);
  await refresh(x=>x.avCues[0].frame=17);
  await refresh(x=>x.scenes[0].operation.phase='full');
  assert.deepEqual(raw.studioScore.events.map(e=>e.frame),[17,98]);
  await refresh(x=>x.scenes[0].operation.phase='before');
  assert.deepEqual(raw.studioScore.events.map(e=>e.frame),[17]);
});

test('no automatic master or extra sounds for a custom score, imported stem, or manual gain',async t=>{
  const dir=await folder(t), assets=[], raw=film();
  await stageScore({dir,raw,assets});
  const match=(score=raw.studioScore)=>autoBalance(score,raw.audio,raw.audio.map(a=>({...a,duration:3})),3);
  assert.equal(match().attacks.length,2);
  assert.equal(match({...raw.studioScore,mixVersion:undefined}),undefined);
  raw.audio[0].gain=.6;
  assert.equal(match(),undefined);
  raw.audio[0].gain=.9;
  raw.audio[1].studioGenerated=false;
  assert.equal(match(),undefined);
  const custom=film();
  await stageScore({dir,raw:custom,assets,cues:[]});
  const previous=structuredClone(custom);
  custom.scenes.push({...shot(),id:'next'});
  await refreshScore({dir,raw:custom,assets,previous});
  assert.equal(custom.studioScore.foleyPath,null);
  assert.equal(custom.studioScore.automatic,false);
});

test('a score without a scene list remains stable on a free canvas',async t=>{
  const dir=await folder(t), assets=[], raw=film();
  delete raw.scenes;
  await stageScore({dir,raw,assets});
  assert.equal(await refreshScore({dir,raw,assets,previous:structuredClone(raw)}),false);
});

test('sentence gains agree in preview, trimmed playback and stereo export even for opposite-phase music',native,async t=>{
  const root=await folder(t);
  const make=(path,expr)=>execFileSync(ffmpeg,['-nostdin','-v','error','-f','lavfi','-i','aevalsrc='+expr+':s=48000:d=4',join(root,path)]);
  make('m.wav','.1*sin(440*2*PI*t)|-.1*sin(440*2*PI*t)');
  make('v.wav','.1*sin(880*2*PI*t)');
  const track={src:'m.wav',role:'music',gain:1,offset:0,start:0,duration:4};
  const v={src:'v.wav',role:'narration',gain:.3,offset:0,start:.5,duration:.8};
  const voices=[v,{...v,gain:1,start:2.5}];
  const untouched={...track};
  await prepareDucking(root,[untouched,...voices],ffmpeg,{priority:false});
  assert.equal(untouched.duck,undefined);
  await prepareDucking(root,[track,...voices],ffmpeg,{balance:{music:track,attacks:[]}});
  const {duck}=track;
  assert.ok(duckGain(duck,.9)<duckGain(duck,2.9) && duckGain(duck,2.9)<duckGain(duck,2));
  assert.throws(()=>duckFilter({...track,duck:{...duck,floors:[0,NaN]}}));
  const start=.2,tracks=sliceAudio([track],start,3.2);
  const pcm=await mixPcm({ffmpeg,root,tracks,duration:3,channels:2,rate:48000});
  for(const at of [.9,2,2.9]){
    const n=Math.round((at-start)*48000);
    let peak=0;
    for(let i=0;i<2400;i++)peak=Math.max(peak,Math.abs(pcm.readFloatLE((n+i)*8)));
    assert.ok(Math.abs(peak/.1-duckGain(duck,at))<.01);
  }
});

test('a fresh operation film has measurable AAC and two synchronized cues, a muted delivery has neither',native,async t=>{
  const dir=await folder(t), raw=film();
  await stageScore({dir,raw,assets:[],mood:'minimal'});
  await writeFile(join(dir,'composition.json'),JSON.stringify(raw));
  const f=await readTimeline(dir);
  assert.equal(f.soundReview.studio,true);
  const render=audio=>renderComposition({root:dir,output:join(dir,audio+'.mp4'),workers:1,ffmpeg,audio});
  const {loudnessReport:l,soundReview:r}=await render('required');
  assert.equal(l.mode,'studio');
  assert.ok(Math.abs(l.lufs+17)<=.5 && l.truePeakDbtp<=-1.5 && l.compliant);
  assert.equal(r.source,'decoded-aac');
  assert.equal(r.accents.length,2);
  assert.ok(r.accents.every(a=>a.similarity>.3));
  const silent=await render('silent');
  assert.equal(silent.audio,false);
  assert.equal(silent.soundReview,undefined);
  assert.equal(silent.loudnessReport,undefined);
});
