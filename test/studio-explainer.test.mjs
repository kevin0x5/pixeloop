import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { readTimeline } from '../runtime/composition-render.mjs';
import { mixPcm, sliceAudio } from '../runtime/composition-quality.mjs';
import { duckFilter, duckGain, prepareDucking } from '../runtime/composition-ducking.mjs';
import { refreshScore, stageScore } from '../runtime/creative-score.mjs';
import { computeAudioSpectrum, planAutoSfxFromScenes } from '../runtime/synth-engine.mjs';

const ffmpeg = process.env.PIXELOOP_FFMPEG ?? 'ffmpeg';
const native = { skip: process.env.PIXELOOP_TEST_NATIVE !== '1' };
async function temp(t) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-explainer-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
const demo = steps => ({ layout:'screencast', frames:90, id:'d', title:'Review', screencast:{steps} });
const clip = (role, src) => ({role, src, start:0, offset:0, gain:1, duration:4});
function tone(root, src, expr, seconds = 4) {
  execFileSync(ffmpeg, ['-nostdin','-v','error','-f','lavfi','-i',
    'aevalsrc=' + expr + ':s=48000:d=' + seconds, join(root, src)]);
}

test('cursor contact, not a repeated zoom value, drives the demo', () => {
  const scene = demo([.51,.54,.77,1.5,2.8,4].map((at,i) => ({at, zoom:1.8, click:true, x:i ? .85 : .15})));
  scene.holdFrames = 15;
  const cues = planAutoSfxFromScenes([scene],30);
  assert.equal(cues.filter(c=>c.kind==='whoosh').length,1);
  const taps = cues.filter(c=>c.kind==='click');
  assert.deepEqual(taps.map(c=>c.frame),[16,24,45]);
  assert.ok(taps[0].pan<0 && taps[1].pan>0 && taps[1].level<taps[0].level);
  assert.deepEqual(planAutoSfxFromScenes([demo([{at:1,zoom:1,click:false}])],30),[]);
});

test('charts sound when rows settle or a comparison ends, never as a guessed pulse train', () => {
  const chart = { layout:'chart', frames:90, values:[1,2,3,4], holdFrames:11 };
  assert.deepEqual(planAutoSfxFromScenes([chart],30),[]);
  const stagger = { ...chart, motion:'stagger', entry:{enterFrames:7,intervalFrames:11} };
  assert.deepEqual(planAutoSfxFromScenes([stagger],30).map(c=>c.frame),[7,18,29,40]);
  const dense = { ...stagger, entry:{enterFrames:5,intervalFrames:1} };
  assert.deepEqual(planAutoSfxFromScenes([dense],30).map(c=>c.frame),[8]);
  const update = { ...chart, startFrame:120,chart:{transitionFrames:20} };
  assert.deepEqual(planAutoSfxFromScenes([chart, update],30).map(c=>c.frame),[140]);
});

test('revising a demo moves and removes its automatic cues without replacing music or a manual tap', async t => {
  const dir = await temp(t), assets = [];
  const raw = { duration:3, fps:30, audio:[], scenes:[demo([{at:.51,zoom:1,x:.1,click:true}])] };
  await stageScore({dir,raw,assets});
  const { musicPath, foleyPath, events:[first] } = raw.studioScore;
  const update = edit => {
    const previous = structuredClone(raw);
    edit(raw.scenes[0].screencast.steps);
    return refreshScore({dir,raw,assets,previous});
  };
  assert.equal(await update(steps=>Object.assign(steps[0],{at:1.13,x:.85})),true);
  const [moved] = raw.studioScore.events;
  assert.equal(moved.frame,34);
  assert.ok(moved.pan>0 && moved.cueId===first.cueId);
  assert.notEqual(raw.studioScore.foleyPath,foleyPath);
  assert.equal(raw.studioScore.musicPath,musicPath);
  await update(steps=>steps[0].click=false);
  assert.equal(raw.studioScore.foleyPath,null);
  assert.deepEqual(raw.avCues,[]);
  await update(steps=>steps[0].click=true);
  await update(()=>raw.avCues[0].frame=29);
  await update(steps=>steps[0].at=1.6);
  assert.deepEqual(raw.studioScore.events.map(e=>e.frame),[29]);
  assert.equal(await update(()=>{}),false);
});

test('new HTML scores leave space for actual narration while preserving an existing soundtrack', async t => {
  const dir = await temp(t), assets = [];
  const raw = {fps:30,duration:4,audio:[clip('narration','voice.wav')]};
  await stageScore({dir,raw,assets});
  const read = async () => JSON.parse(await readFile(join(dir,raw.studioScore.planPath)));
  const {musicPath} = raw.studioScore;
  assert.equal((await read()).direction.texture,'speech');
  const previous = structuredClone(raw);
  raw.audio[0].gain = 0;
  assert.equal(await refreshScore({dir,raw,previous,assets}),false);
  assert.equal(raw.studioScore.musicPath,musicPath);
  const quiet = {fps:30,duration:4,audio:[{...clip('narration','silent.wav'),gain:0}]};
  await stageScore({dir,raw:quiet,assets});
  assert.equal(JSON.parse(await readFile(join(dir,quiet.studioScore.planPath))).direction.texture,'theme');
});

test('a soft clause gets space within one sentence, with matching preview, export and trimmed review',native,async t=>{
  const root=await temp(t);
  tone(root,'v.wav',String.raw`(.03+.12*not(between(t\,1\,2.4)))*sin(2*PI*440*t)`);
  tone(root,'m.wav','.11*sin(2*PI*330*t)');
  const m=clip('music','m.wav'),v=clip('narration','v.wav');
  const review=await prepareDucking(root,[m,v],ffmpeg);
  assert.equal(review.speech.length,1);
  assert.ok(duckGain(m.duck,1.3)<duckGain(m.duck,.5)*.46);
  assert.ok(Math.abs(duckGain(m.duck,.5)-duckGain(m.duck,3.5))<.01);
  const sample=(tracks,duration)=>mixPcm({root,tracks,duration,ffmpeg,rate:48000,channels:2});
  const full=await sample([m],4), cut=await sample(sliceAudio([m],.8,2.8),2);
  for(let i=0;i<190;i++) {
    const at = i*480;
    let power=0;
    for(let j=0;j<480;j++)power+=cut.readFloatLE((at+j)*8)**2;
    const expected=duckGain(m.duck,.8+i/100);
    assert.ok(Math.abs(Math.sqrt(2*power/480)/(.11*Math.SQRT1_2)-expected)<.023);
    assert.ok(Math.abs(cut.readFloatLE((at+53)*8)-full.readFloatLE((38400+at+53)*8))<.0001);
  }
});

test('speech with just synthesized effects ducks the loud cue, preserving soft clicks, pauses and manual edits',native,async t=>{
  const root=await temp(t);
  tone(root,'v.wav',String.raw`.08*lt(t\,2.5)*sin(2*PI*280*t)`);
  tone(root,'fx.wav',String.raw`(.004+.2*between(t\,1\,1.3)+.2*gt(t\,3))*sin(2*PI*1000*t)`);
  const voice=clip('narration','v.wav'),fx=clip('foley','fx.wav');
  const raw={width:640,height:360,fps:30,duration:4,audio:[voice,fx],soundScore:'sound-design/fx.json'};
  await mkdir(join(root,'sound-design'));
  const score={fps:30,frames:120,sampleRate:48000,authoring:{events:[]},tracks:[{role:'foley',src:'fx.wav'}],
    events:[{role:'foley',kind:'chime',frame:30,lengthFrames:9}]};
  await writeFile(join(root,raw.soundScore),JSON.stringify(score));
  async function read(changes){
    await writeFile(join(root,'composition.json'),JSON.stringify({...raw,...changes}));
    return readTimeline(root);
  }
  const film=await read({});
  assert.equal(film.soundReview.studio,false);
  assert.equal(film.audio[0].duck,undefined);
  assert.deepEqual([.5,3.5].map(at=>duckGain(film.audio[1].duck,at)),[1,1]);
  assert.ok(duckGain(film.audio[1].duck,1.2)<.2);
  const adjusted=(await read({audio:[voice,{...fx,gain:.85}]})).audio[1];
  assert.equal(adjusted.gain,.85);
  assert.equal(duckGain(adjusted.duck,1.2),duckGain(film.audio[1].duck,1.2));
  for(const changes of [{narrationPriority:false},{soundScore:undefined},
    {audio:[voice,{...fx,duration:3}]},{audio:[voice,fx,fx]}]){
    assert.equal((await read(changes)).audio[1].duck,undefined);
  }
});

test('overlapping dips cannot invert polarity or cause an empty recursive filter',()=>{
  const duck={floor:.1,attack:.1,release:.32,origin:0,windows:[[0,1],[.6,1.2],[.7,1.6]]};
  assert.ok(Math.abs(duckGain(duck,.8)-.1)<1e-6);
  assert.throws(()=>duckFilter({gain:1,duck:{...duck,windows:[]}}));
});

test('the same cue keeps its identity when a new click precedes it and the frame rate changes', async t=>{
  const dir=await temp(t),assets=[];
  const raw={duration:3,fps:30,audio:[],scenes:[demo([{at:1.13,zoom:1,click:true}])]};
  await stageScore({dir,raw,assets});
  const id=raw.avCues[0].id;
  const previous=structuredClone(raw);
  raw.fps=60;
  raw.scenes[0].frames=180;
  raw.scenes[0].screencast.steps.unshift({at:.5,zoom:1,click:true});
  await refreshScore({dir,raw,previous,assets});
  assert.deepEqual(raw.studioScore.events.map(e=>e.frame),[30,68]);
  assert.equal(raw.avCues.find(c=>c.id===id).frame,68);
  assert.equal(new Set(raw.avCues.map(c=>c.id)).size,2);
});

test('a pinned chart sound stays with its row after the rows are reordered',async t=>{
  const dir=await temp(t),assets=[];
  const chart={id:'list',layout:'chart',frames:90,motion:'stagger',entry:{enterFrames:10,intervalFrames:15},
    values:['a','b','c'].map((id,i)=>({id,label:id,value:i+1}))};
  const raw={duration:3,fps:30,audio:[],scenes:[chart]};
  await stageScore({dir,raw,assets});
  const [a,b,c]=raw.avCues.map(cue=>cue.id);
  let previous=structuredClone(raw);
  raw.avCues[0].frame=14;
  await refreshScore({dir,raw,previous,assets});
  previous=structuredClone(raw);
  chart.values.reverse();
  await refreshScore({dir,raw,previous,assets});
  assert.deepEqual(raw.avCues.map(cue=>[cue.id,cue.frame]),[[c,10],[a,14],[b,25]]);
  previous=structuredClone(raw);
  chart.values.shift();
  await refreshScore({dir,raw,previous,assets});
  assert.deepEqual(raw.avCues.map(cue=>[cue.id,cue.frame]),[[b,10],[a,14]]);
});

test('a single loud transient does not hide a sustained quiet line or lift the music in a short breath',native,async t=>{
  const root=await temp(t);
  tone(root,'v.wav',String.raw`(.7*lt(t\,.02)+.025*between(t\,.25\,1)+.025*between(t\,1.72\,2.8))*sin(2*PI*440*t)`);
  tone(root,'m.wav','.09*sin(2*PI*340*t)');
  const m=clip('music','m.wav'),v=clip('narration','v.wav');
  await prepareDucking(root,[m,v],ffmpeg);
  assert.ok(duckGain(m.duck,.8)<.16 && duckGain(m.duck,2.2)<.16);
  assert.ok(duckGain(m.duck,1.5)<.6);
  assert.equal(duckGain(m.duck,3.5),1);
});

test('three minutes of fluctuating speech stay within the filter budget and seek without a gain reset',native,async t=>{
  const root=await temp(t);
  tone(root,'v.wav','(.105+.082*sin(2*PI*1.9*t))*sin(2*PI*410*t)',180);
  tone(root,'m.wav','.12*sin(2*PI*330*t)',180);
  tone(root,'fx.wav','(.09+.085*sin(2*PI*3.4*t))*sin(2*PI*710*t)',180);
  const music={...clip('music','m.wav'),duration:180},voice={...clip('narration','v.wav'),duration:180};
  const foley={...clip('foley','fx.wav'),duration:180},air={...music,role:'ambience',gain:.4};
  await prepareDucking(root,[music,voice,foley,air],ffmpeg,{balance:{music,foley,ambience:air,attacks:[]}});
  assert.ok([music,foley,air].reduce((sum,track)=>sum+duckFilter(track).length,0)<94000);
  const tracks=sliceAudio([music,foley,air],177,179);
  const pcm=await mixPcm({root,tracks,ffmpeg,duration:2,channels:2});
  assert.equal(pcm.length,2*8000*8);
  assert.ok(pcm.some(n=>n!==0));
});

test('one backing track under three minutes of speech still drives audio-reactive visuals',native,async t=>{
  const root=await temp(t);
  tone(root,'v.wav','(.105+.082*sin(2*PI*.75*t))*sin(2*PI*410*t)',180);
  tone(root,'m.wav','.12*sin(2*PI*330*t)',180);
  const music={...clip('music','m.wav'),duration:180},voice={...clip('narration','v.wav'),duration:180};
  const tracks=[music,voice];
  await prepareDucking(root,tracks,ffmpeg);
  const {frames}=await computeAudioSpectrum({root,tracks,ffmpeg,duration:180,fps:24});
  assert.equal(frames.length,4320);
  assert.ok(frames.at(-1)[3]>0);
  assert.ok(duckGain(music.duck,179.66)<duckGain(music.duck,179));
});

test('a short line in a long demo softens only the bars it overlaps', async t=>{
  const dir=await temp(t);
  const raw={fps:24,duration:14,audio:[{role:'narration',src:'voice.wav',start:5.2,duration:1.4}]};
  await stageScore({dir,raw,assets:[],mood:'tech',brandName:'Studio'});
  const plan=JSON.parse(await readFile(join(dir,raw.studioScore.planPath)));
  const hits=plan.tracks.find(track=>track.name==='drums').notes.map(n=>n.start/plan.sampleRate);
  assert.ok(hits.some(at=>at<5.2));
  assert.ok(!hits.some(at=>at>=5.2 && at<6.6));
  assert.ok(hits.some(at=>at>=6.6));
});

test('music eases in and out of narration without a slope jump at the boundaries',()=>{
  const duck={windows:[[1,2]],origin:0,attack:.1,release:.32,floor:.25};
  assert.ok(duckGain(duck,.91)>.97);
  assert.ok(duckGain(duck,2.032)<.28);
  assert.ok(Math.abs(duckGain(duck,.95)-.625)<1e-6);
  assert.equal(duckGain(duck,1.5),.25);
});
