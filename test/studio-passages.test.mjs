import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { captionTimelinePlan } from '../runtime/composition-caption-timeline.mjs';
import { readTimeline } from '../runtime/composition-render.mjs';
import { measureSpeech } from '../runtime/composition-speech.mjs';
import { stageScore, refreshScore, scoreDelivery } from '../runtime/creative-score.mjs';
import { header } from '../runtime/studio-pcm.mjs';
import { phrasePart } from '../runtime/studio-acoustic.mjs';
import { performanceIntent, soundtrackIntent, atmosphereIntent } from '../runtime/studio-intent.mjs';
import { resolvePassages } from '../runtime/studio-passages.mjs';
import { synthesizeSfxTrack, synthesizeStudioBundle } from '../runtime/synth-engine.mjs';

const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};
const ffmpeg=process.env.PIXELOOP_FFMPEG??'ffmpeg';
const rate=48000;
const json=async(dir,file)=>JSON.parse(await readFile(join(dir,file)));
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'pixeloop-passage-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  return dir;
}
function clip(seconds,level,hz=350){
  const samples=Math.round(seconds*rate);
  const pcm=Buffer.alloc(samples*4);
  for(let i=0;i<samples;i++){
    const n=Math.round(32767*level(i/rate)*Math.sin(2*Math.PI*hz*i/rate));
    pcm.writeInt16LE(n,i*4);
    pcm.writeInt16LE(n,i*4+2);
  }
  return Buffer.concat([header(samples,rate),pcm]);
}
function portion(wav,from=0,to){
  return wav.subarray(44+Math.round(from*rate)*4,to==null?undefined:44+Math.round(to*rate)*4);
}
function power(data,channel=0){
  let sum=0;
  for(let i=channel*2;i<data.length;i+=4)sum+=data.readInt16LE(i)**2;
  return sum/(data.length/4);
}

test('separate musical, environmental and action requests respect quotes and time scopes',()=>{
  assert.deepEqual(soundtrackIntent('no music, only clicks'),{music:false,effects:'click',ambience:false});
  assert.equal(soundtrackIntent('字幕写“不要音乐”，保留配乐').music,undefined);
  assert.equal(soundtrackIntent('keep the soundtrack, no sound effects').effects,'none');
  assert.equal(soundtrackIntent('静音按钮亮起').silent,undefined);
  assert.equal(soundtrackIntent('全片静音，加入点击声').silent,true);
  assert.equal(performanceIntent('科技感，无鼓点').noDrums,true);
  assert.equal(performanceIntent('piano and violin without percussion').noDrums,true);
  const {rules}=soundtrackIntent('first two seconds silent, no drums in the second half, 最后1.25秒静音');
  assert.deepEqual(resolvePassages(rules,8).music,[[0,2],[6.75,8]]);
  assert.deepEqual(resolvePassages(rules,12).drums,[[6,12]]);
  assert.throws(()=>resolvePassages([null],4));
  const [rain,fire]=atmosphereIntent('左侧窗外雨声和右侧室内壁炉声');
  assert.ok(rain.pan<0&&rain.occlusion>.5&&rain.distance>fire.distance);
  assert.ok(fire.pan>0&&!fire.occlusion);
});

test('a film can keep only taps, mute all sound, or drop effects without changing music',async t=>{
  const dir=await temp(t);
  const api=new NativeComposition({root:dir,ffmpeg,ffprobe:'ffprobe'});
  t.after(()=>api.close());
  async function make(suffix) {
    const p=await api.createCreative({kind:'film',duration:8,fps:24,title:'发布演示',
      brief:'打开拍摄单，点击确认排期，进入周五日程'+suffix});
    const root=api.version(p.projectId,p.versionId);
    return {root,raw:await json(root,'composition.json'),timeline:await readTimeline(root)};
  }
  const a=await make(''), b=await make('，保留配乐，取消所有音效');
  assert.deepEqual(a.timeline.audio.map(t=>t.role),['music','foley']);
  assert.deepEqual(b.timeline.audio.map(t=>t.role),['music']);
  assert.equal(b.raw.studioScore.musicSha256,a.raw.studioScore.musicSha256);
  assert.deepEqual(b.raw.studioScore.events,[]);
  assert.doesNotMatch(JSON.stringify(b.raw.scenes),/取消所有音效|保留配乐/);
  const {root,raw,timeline}=await make('，不要配乐，只保留点击声');
  assert.deepEqual(timeline.audio.map(t=>t.role),['foley']);
  assert.equal(raw.studioScore.planPath,undefined);
  assert.deepEqual(raw.studioScore.events.map(e=>e.semantic),['click']);
  await assert.rejects(scoreDelivery({dir:root,kind:'music-wav'}),/尚未生成配乐/);
  const at=raw.studioScore.events[0].at;
  const wav=await readFile(join(root,raw.studioScore.foleyPath));
  assert.ok(power(portion(wav,at,at+.1))>0);
  assert.equal(power(portion(wav,0,at-.01)),0);
  const compact=await make('，不用配乐只要操作音效');
  assert.deepEqual(compact.timeline.audio.map(t=>t.role),['foley']);
  assert.ok(compact.raw.studioScore.events.some(e=>e.semantic==='click'));
  assert.doesNotMatch(JSON.stringify(compact.raw.scenes),/只要操作音效/);
  const muted=await make('，全片静音，窗外雨声');
  assert.deepEqual(muted.timeline.audio,[]);
});

test('a relative rest follows recuts without leaking release tails through the delivered WAV',async t=>{
  const dir=await temp(t), assets=[];
  const raw={duration:5,fps:25,audio:[],creative:{kind:'music',brief:'前半段只有雨声，后半段加入钢琴独奏，最后0.5秒静音'}};
  await stageScore({dir,raw,assets});
  async function check(length){
    const score=raw.studioScore;
    const plan=await json(dir,score.planPath);
    const start=length/2;
    const tracks=plan.tracks.filter(part=>part.notes.length);
    assert.ok(tracks.length && tracks.every(track=>track.instrument==='piano'));
    const music=await readFile(join(dir,score.musicPath));
    assert.ok(!portion(music,0,start).some(Boolean));
    assert.ok(portion(music,start,length-.5).some(Boolean));
    await writeFile(join(dir,'composition.json'),JSON.stringify(raw));
    const mix=await readFile((await scoreDelivery({dir,kind:'music-wav'})).path);
    assert.ok(portion(mix,0,start).some(Boolean));
    assert.equal(mix.length,44+length*rate*4);
    for(const file of [mix,music,await readFile(join(dir,score.ambiencePath))])
      assert.ok(!portion(file,length-.5).some(Boolean));
    assert.equal(score.atmosphere.length,1);
  }
  await check(5);
  const previous=structuredClone(raw);
  raw.fps=30;raw.duration=7;
  await refreshScore({dir,raw,previous,assets});
  await check(7);
});

test('percussion rests reach MIDI notes and stem samples, with a picture-timed reveal and close',async t=>{
  const outDir=await temp(t);
  const common={outDir,duration:5,mood:'tech',sampleRate:rate,scenes:[{id:'a',frames:150,layout:'title'}],
    cues:[{semantic:'reveal',sceneId:'a',at:1.373},{semantic:'resolve',sceneId:'a',at:4.17}]};
  const a=await synthesizeStudioBundle({...common,brief:'前半段不要鼓点'});
  assert.equal(a.plan.direction.resolve,4.17);
  const drum=await readFile(a.stems.find(s=>s.name==='drums').path);
  assert.ok(!portion(drum,0,2.5).some(Boolean)&&portion(drum,2.5).some(Boolean));
  assert.ok(a.plan.tracks.find(s=>s.name==='drums').notes.every(n=>n.start>=2.5*rate));
  assert.ok(a.plan.tracks[0].notes.some(n=>Math.abs(n.start/rate-1.373)<.075));
  const b=await synthesizeStudioBundle({...common,brief:'科技感，不要鼓点'});
  assert.deepEqual(b.plan.tracks.find(s=>s.name==='drums').notes,[]);
  assert.ok(!portion(await readFile(b.stems.find(s=>s.name==='drums').path)).some(Boolean));
  assert.ok(portion(await readFile(b.musicPath)).some(Boolean));
});

test('a repeated wind note rearticulates without shifting sync points',()=>{
  const track={name:'melody',instrument:'flute',notes:[67,67,69].map((pitch,i)=>({
    start:i*12000,end:(i+1)*12000,pitch,velocity:80}))};
  phrasePart(track,rate,42,.5);
  assert.deepEqual(track.notes.map(n=>n.start),[0,12000,24000]);
  assert.ok(track.notes[0].end<12000&&!track.notes[1].connected);
  assert.equal(track.notes[2].connected,true);
});

test('contact distance, side and local edits are audible in the rendered stem',async t=>{
  const dir=await temp(t);
  const hit={at:1,kind:'knock',pan:-.65,level:.35,material:'wood'};
  async function render(name,events,rules){
    const output=join(dir,name+'.wav');
    await synthesizeSfxTrack({output,duration:2,events,rules,sampleRate:rate});
    return portion(await readFile(output),1,1.33);
  }
  const a=await render('near',[hit]);
  assert.ok(power(a)>power(a,1)*2);
  const b=await render('far',[{...hit,distance:.85}]);
  assert.ok(power(b)<power(a)*.6);
  const c=await render('insert',[{kind:'click',at:.1},hit]);
  assert.ok(a.equals(c));
  const d=await render('end',[hit],[{edge:'end',seconds:.95,foley:false}]);
  assert.ok(d.subarray(0,2400*4).some(Boolean)&&!d.subarray(2400*4).some(Boolean));
});

test('speech padding and explicit re-scoring order leave the same surrounding music and note data',native,async t=>{
  const dir=await temp(t),assets=[];
  const raw={duration:8,fps:24,width:640,height:360,audio:[]};
  const args={dir,raw,assets,ffmpeg,mood:'tech',brandName:'Arc'};
  await writeFile(join(dir,'short.wav'),clip(1,()=>.15));
  await writeFile(join(dir,'padded.wav'),clip(8,t=>t>=3&&t<4?.15:0));
  await stageScore(args);
  const initial=await json(dir,raw.studioScore.planPath);
  const original=raw.studioScore.musicSha256;
  const previous=structuredClone(raw);
  raw.audio.push({src:'short.wav',start:3,duration:1,role:'narration'});
  await refreshScore({dir,raw,assets,previous});
  assert.equal(raw.studioScore.musicSha256,original);
  await stageScore(args);
  const short=structuredClone(raw.studioScore);
  const drums=p=>p.tracks.find(t=>t.name==='drums').notes;
  const outside=p=>drums(p).filter(n=>n.end/rate<2.8||n.start/rate>4.2);
  const revised=await json(dir,short.planPath);
  assert.equal(short.dialogue.length,1);
  assert.notEqual(short.musicSha256,original);
  assert.ok(!drums(revised).some(n=>n.start/rate>=3&&n.start/rate<4));
  assert.ok(outside(initial).length>5);
  assert.deepEqual(outside(revised),outside(initial));
  const padded={...previous,studioScore:undefined,audio:[{role:'narration',src:'padded.wav',duration:8}]};
  await stageScore({...args,raw:padded});
  assert.equal(padded.studioScore.musicSha256,short.musicSha256);
  assert.equal(padded.studioScore.midiSha256,short.midiSha256);
  const bound={...previous,studioScore:undefined,soundScore:'sound-design/stage.json',
    audio:[{role:'narration',src:'short.wav',cue:'speak',offsetFrames:6,duration:1}]};
  await mkdir(join(dir,'sound-design'));
  await writeFile(join(dir,bound.soundScore),JSON.stringify({frames:192,fps:24,tracks:[],
    events:[],cues:[{id:'speak',frame:66}]}));
  await stageScore({...args,raw:bound});
  assert.equal(bound.studioScore.musicSha256,short.musicSha256);
  padded.narrationPriority=false;
  await stageScore({...args,raw:padded});
  assert.equal(padded.studioScore.musicSha256,original);
});

test('local review catches a masked word even at a good sentence average and ignores pauses',native,async t=>{
  const root=await temp(t);
  const overlap=x=>x>=1.2&&x<1.54;
  await writeFile(join(root,'voice.wav'),clip(3,x=>overlap(x)?.018:.15));
  await writeFile(join(root,'pause.wav'),clip(3,x=>overlap(x)?0:.15));
  await writeFile(join(root,'music.wav'),clip(3,x=>overlap(x)?.22:.002,860));
  async function review(priority,voice='voice.wav'){
    const raw={width:640,height:360,duration:3,fps:30,narrationPriority:priority,audio:[
      {src:voice,role:'narration'},{src:'music.wav',role:'music'}]};
    await writeFile(join(root,'composition.json'),JSON.stringify(raw));
    const timeline=await readTimeline(root);
    return measureSpeech({root,timeline,ffmpeg,assets:[]});
  }
  const unprotected=await review(false);
  const {mix}=unprotected.lines[0];
  assert.ok(mix.marginDb>0);
  assert.equal(mix.status,'partial');
  assert.ok(mix.conflicts.some(c=>c.from<=1.33&&c.to>1.33&&c.to-c.from<.6));
  assert.ok(unprotected.findings.some(f=>f.kind==='mix'));
  const line={...unprotected.lines[0],text:'订单已提交'};
  const cues=[{text:line.text,start:0,end:3}];
  assert.equal(captionTimelinePlan({fps:30,captionChecks:{cues}},{lines:[line]})[0].line,line);
  for(const r of [await review(true),await review(false,'pause.wav')])
    assert.ok(!r.findings.some(f=>f.kind==='mix'));
});

test('a named rest stops only the requested layer without restarting a continuous bed',async t=>{
  const api=new NativeComposition({root:await temp(t),ffmpeg,ffprobe:'ffprobe'});
  t.after(()=>api.close());
  async function bed(brief){
    const p=await api.createCreative({kind:'music',title:'夜晚',brief,duration:4,fps:24});
    const path=(await api.delivery(p.projectId,p.versionId,'music-wav')).path;
    return readFile(path);
  }
  const fire=await bed('只要壁炉声');
  const quiet=await bed('只要雨声和壁炉声，最后两秒不要雨声');
  assert.notEqual(Buffer.compare(portion(quiet,0,2),portion(fire,0,2)),0);
  assert.ok(portion(fire,2).some(Boolean));
  assert.equal(Buffer.compare(portion(quiet,2),portion(fire,2)),0);
  const change=await bed('只要雨声，后半段不要雨声，后半段加入壁炉声');
  const reference=await bed('后半段只要壁炉声，不要音乐');
  assert.ok(portion(change,0,2).some(Boolean));
  assert.equal(Buffer.compare(portion(change,2),portion(reference,2)),0);
});

test('a location-only audio work previews and downloads its actual bed without dummy notes or stems',async t=>{
  const root=await temp(t);
  const api=new NativeComposition({root,ffmpeg,ffprobe:'ffprobe'});
  t.after(()=>api.close());
  const request={kind:'music',title:'夜雨',brief:'只要窗外的雨声，不配乐，最后一秒静音',duration:4,fps:24};
  const p=await api.createCreative(request);
  const dir=api.version(p.projectId,p.versionId);
  const preview=await api.read({projectId:p.projectId});
  assert.equal(preview.hasStems,false);
  assert.equal(preview.ambienceOnly,true);
  assert.deepEqual((await readTimeline(dir)).audio.map(t=>t.role),['ambience']);
  const download=await api.delivery(p.projectId,p.versionId,'music-wav');
  const wav=await readFile(download.path);
  assert.ok(portion(wav,0,3).some(Boolean)&&!portion(wav,3).some(Boolean));
  assert.equal(join(dir,(await json(dir,'composition.json')).studioAmbience.ambiencePath),download.path);
  await assert.rejects(api.delivery(p.projectId,p.versionId,'stems-zip'),/WAV/);
  await writeFile(download.path,'invalid');
  await assert.rejects(api.delivery(p.projectId,p.versionId,'music-wav'),/校验/);
});
