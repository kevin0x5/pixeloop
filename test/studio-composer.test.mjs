import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { synthesizeStudioBundle } from '../runtime/synth-engine.mjs';
import { musicBrief, tempoRequest } from '../runtime/studio-music-brief.mjs';
import { musicClock } from '../runtime/studio-composer.mjs';
import { planCreative } from '../runtime/creative-project.mjs';
import { runStudioTool } from '../runtime/composition-tools.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';

const rate=16000;
async function workspace(t) {
  const dir=await mkdtemp(join(tmpdir(),'studio-composer-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
async function render(t) {
  const outDir=await workspace(t);
  return async (brief,options={})=>{
    const result=await synthesizeStudioBundle({outDir,duration:12,sampleRate:rate,brief,...options});
    const pcm=await readFile(result.musicPath);
    const pcmPart=async name=>readFile(result.stems.find(s=>s.name===name).path);
    return {...result,pcm,pcmPart};
  };
}
function audio(wav,start=0,end=12) {
  return wav.subarray(44+Math.round(start*rate)*4,44+Math.round(end*rate)*4);
}
function rms(data) {
  let sum=0;
  for(let i=0;i<data.length;i+=2)sum+=data.readInt16LE(i)**2;
  return Math.sqrt(sum/(data.length/2));
}

test('the film director and music arranger accept the same explicit tempo and ignore quoted copy',()=>{
  for(const bpm of [84,132]){
    const options={title:'回声',brief:'产品发布，屏幕上写着“96 BPM”，背景配乐 '+bpm+' BPM',duration:12};
    const film=planCreative({...options,kind:'film'});
    assert.equal(film.director.bpm,bpm);
    assert.equal(planCreative({...options,kind:'music'}).creative.bpm,bpm);
    assert.equal(planCreative({...options,kind:'film',bpm:100}).director.bpm,100);
  }
  assert.deepEqual(tempoRequest('只把速度从 82 BPM 改到 94 BPM'),{bpm:94});
  assert.throws(()=>tempoRequest('从 70 BPM 加速到 200 BPM'),/55/);
  assert.deepEqual(musicBrief('标题写“第 4 秒加入大提琴，三拍子，首尾无缝循环”'),{});
});

test('different feelings produce distinct harmonies, repeated requests retain the same audible performance',async t=>{
  const play=await render(t);
  const a=await play('一段温暖的钢琴独奏'),b=await play('悲伤而孤独的钢琴独奏');
  assert.notDeepEqual(a.plan.chords,b.plan.chords);
  assert.notDeepEqual(a.plan.motif,b.plan.motif);
  assert.notEqual(Buffer.compare(a.pcm,b.pcm),0);
  assert.equal(Buffer.compare(a.pcm,(await play('一段温暖的钢琴独奏')).pcm),0);
  const {candidates,final}=a.plan.selection;
  assert.equal(candidates.length,3);
  for(const take of candidates)assert.ok(take.preview.some(p=>p.rms>0&&p.peak>p.rms));
  assert.ok(final.penalty<=Math.min(...candidates.map(c=>c.penalty)));
  assert.deepEqual(a.plan.tracks.filter(p=>p.notes.length).map(p=>p.instrument).filter(n=>n!=='piano'),[]);
});

test('named instruments enter on the right sample, carry the lead and leave no room tail during a solo',async t=>{
  const play=await render(t);
  const trio=await play('钢琴开场，第4秒加入大提琴，第8秒小提琴接过旋律');
  for(const [instrument,second] of [['piano',0],['cello',4],['violin',8]]){
    const part=trio.plan.tracks.find(p=>p.instrument===instrument);
    assert.equal(part.notes[0].start,second*rate);
    const wav=await trio.pcmPart(part.name);
    assert.ok(!audio(wav,0,second).some(Boolean));
    assert.ok(rms(audio(wav,second,second+.25))>100);
    if(second===8)assert.equal(part.notes[0].lead,true);
  }
  const notes=trio.plan.tracks[0].notes;
  const violin=trio.plan.tracks[2].notes;
  assert.ok(notes.some(n=>n.support&&n.start<4*rate));
  assert.ok(notes.every(n=>n.start<8*rate||n.support));
  assert.equal(trio.plan.selection.final.melodyNotes,notes.filter(n=>!n.support).length+violin.length);
  const swap=await play('前半段钢琴独奏，后半段换成小提琴独奏');
  for(const part of swap.plan.tracks){
    const wav=await swap.pcmPart(part.name);
    if(part.instrument==='piano')assert.ok(!audio(wav,6).some(Boolean));
    else if(part.instrument==='violin')assert.ok(!audio(wav,0,6).some(Boolean));
    else assert.ok(!audio(wav).some(Boolean));
  }
  assert.ok(rms(audio(swap.pcm,6,8))>100);
});

test('explicit reveals hit the frame, heartbeat and fade change the rendered music',async t=>{
  const play=await render(t);
  for(const s of [7,10]){
    const {plan}=await play('科技感发布片，第'+s+'秒产品亮相时爆发');
    assert.ok(plan.accents.includes(s));
    assert.ok(plan.tracks[0].notes.some(n=>n.start===s*rate));
    assert.equal(plan.selection.final.misses,0);
  }
  const {plan,pcm}=await play('无歌词电子配乐，开头像心跳，结尾让最后一颗音符自然消失');
  assert.deepEqual(plan.tracks[4].notes.slice(0,4).map(n=>n.pitch),[36,45,36,45]);
  for(let s=0;s<11;s++)assert.ok(rms(audio(pcm,s,s+1))>100);
  assert.ok(rms(audio(pcm,11.96))<rms(audio(pcm,11,11.36))*.2);
});

test('waltz, compound time, march and tempo changes share a real MIDI clock with PCM',async t=>{
  const play=await render(t);
  const phrases=['三拍子圆舞曲','6/8拍','四拍子进行曲'];
  const hashes=[];
  for(const [i,phrase] of phrases.entries()){
    const {plan,midiPath,pcm}=await play('钢琴独奏，90 BPM，'+phrase);
    const midi=await readFile(midiPath);
    const meter=[3,6,4][i];
    assert.equal(plan.meter,meter);
    assert.ok(midi.includes(Buffer.from([255,88,4,meter,meter===6?3:2,meter===6?36:24,8])));
    assert.ok(hashes.every(other=>Buffer.compare(pcm,other)!==0));
    hashes.push(pcm);
  }
  const {plan,midiPath}=await play('电子乐，从 80 BPM 逐渐加速到 140 BPM');
  const midi=await readFile(midiPath);
  const marks=plan.tempoMap;
  assert.equal(marks.length,22);
  let seconds=0;
  for(const [i,m] of marks.entries()){
    assert.ok(!i||m.bpm>marks[i-1].bpm);
    assert.ok(Math.abs(m.at-seconds)<.00005);
    const micros=Math.round(60000000/m.bpm);
    assert.ok(midi.includes(Buffer.from([255,81,3,micros>>>16,micros>>>8,micros])));
    seconds+=micros/1e6;
  }
  assert.ok(Math.abs(seconds-12)<.00005);
});

test('an uneven loop has no double kick, no silent tail and reconstructs exactly from the stems',async t=>{
  const play=await render(t);
  const cycle=await play('适合阅读的 Lo-Fi，82 BPM，首尾无缝循环，不要收尾');
  assert.equal(cycle.plan.direction.resolve,12);
  const kick=cycle.plan.tracks[4].notes.filter(n=>n.pitch===36);
  assert.ok(12-kick.at(-1).start/rate>.5);
  assert.ok(rms(audio(cycle.pcm,11.95))>25);
  for(const channel of [0,2]){
    const jump=cycle.pcm.readInt16LE(44+channel)-cycle.pcm.readInt16LE(cycle.pcm.length-4+channel);
    assert.ok(Math.abs(jump)<1000);
  }
  const stems=await Promise.all(cycle.stems.map(s=>readFile(s.path)));
  for(let i=44;i<cycle.pcm.length;i+=2)
    assert.equal(stems.reduce((sum,wav)=>sum+wav.readInt16LE(i),0),cycle.pcm.readInt16LE(i));
  for(const bpm of [55,121,180])for(const duration of [1,1.02,8.575,180]){
    const clock=musicClock(bpm,{loop:true,endBpm:90},duration);
    assert.ok(clock.line.every(m=>Number.isFinite(m.bpm)&&m.bpm>0));
    assert.ok(Math.abs(clock.line.reduce((v,m)=>v+60/m.bpm,0)-duration)<1e-6);
  }
});

test('project edits preserve the take, instruments and earlier directions across tempo and range changes',async t=>{
  const root=await workspace(t);
  const api=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  try{
    const create=title=>runStudioTool('pixeloop_create_creative',api,
      {kind:'music',title,brief:'适合阅读的 Lo-Fi，82 BPM，前一秒不要鼓',duration:8});
    const {projectId}=await create('山间');
    async function current(id=projectId){
      const {versionId,revision}=await api.read({projectId:id});
      const dir=api.version(id,versionId);
      const json=async path=>JSON.parse(await readFile(join(dir,path)));
      const score=(await json('composition.json')).studioScore;
      return {score,plan:await json(score.planPath),dir,head:{projectId:id,versionId,revision}};
    }
    const original=await current();
    const alternate=await current((await create('海边')).projectId);
    assert.equal(original.score.musicSha256,alternate.score.musicSha256);
    const revise=async (prev,options)=>{
      await runStudioTool('pixeloop_synth_music',api,{...prev.head,...options});
      return current();
    };
    const faster=await revise(original,{bpm:94});
    assert.equal(faster.plan.bpm,94);
    assert.equal(faster.plan.mood,'lofi');
    assert.equal(faster.plan.tracks[0].instrument,'rhodes');
    for(const k of ['chords','motif','rhythm'])assert.deepEqual(faster.plan[k],original.plan[k]);
    assert.equal(faster.score.take,original.score.take);
    assert.equal(faster.plan.selection.reason,'retained');
    const changed=await revise(faster,{brief:'第 4 秒到第 6 秒去掉鼓，其他不动'});
    const before=faster.plan.tracks[4].notes;
    const after=changed.plan.tracks[4].notes;
    const time=n=>n.start/changed.plan.sampleRate;
    assert.ok(before.some(n=>time(n)>=4&&time(n)<6));
    assert.ok(after.length&&after.every(n=>time(n)>=1&&(time(n)<4||time(n)>=6)));
    assert.deepEqual(after.filter(n=>time(n)>=6),before.filter(n=>time(n)>=6));
    assert.deepEqual(changed.plan.tracks.slice(0,4),faster.plan.tracks.slice(0,4));
    const stem=await readFile(join(changed.dir,changed.score.stems.find(s=>s.name==='drums').path));
    assert.ok(!stem.subarray(44+4*48000*4,44+6*48000*4).some(Boolean));
    const again=await revise(changed,{bpm:94});
    assert.equal(again.score.planSha256,changed.score.planSha256);
    const only=await revise(again,{brief:'第 2 到第 4 秒只留电钢琴'});
    for(const stem of only.score.stems){
      const bytes=await readFile(join(only.dir,stem.path));
      const span=bytes.subarray(44+2*48000*4,44+4*48000*4);
      assert.equal(span.some(Boolean),stem.name==='melody');
    }
    for(const [i,p] of only.plan.tracks.entries()){
      const outside=note=>time(note)>=4;
      assert.deepEqual(p.notes.filter(outside),changed.plan.tracks[i].notes.filter(outside));
    }
  }finally{await api.close();}
});

test('a named theme survives a recut and explicit tempo revisions leave hand-timed foley alone',async t=>{
  const play=await render(t);
  const common={brandName:'Reed',mood:'keynote'};
  const a=await play('明亮',{...common,scenes:[{layout:'title',duration:12}]});
  const b=await play('克制',{...common,scenes:[{layout:'stage3d',duration:12}]});
  assert.deepEqual(a.plan.motif,b.plan.motif);
  assert.equal(b.plan.direction.texture,'spatial');
  assert.equal(b.plan.selection.candidates.length,3);
  const {stageScore}=await import('../runtime/creative-score.mjs');
  const context={dir:await workspace(t),raw:{duration:4,fps:24,audio:[]},assets:[]};
  await stageScore({...context,mood:'lofi',bpm:82,cues:[{kind:'pop',at:.567}]});
  const {foleySha256,events}=context.raw.studioScore;
  assert.ok(foleySha256);
  await stageScore({...context,revise:true,revisionBrief:'保持原旋律，改成 94 BPM'});
  assert.equal(context.raw.studioScore.foleySha256,foleySha256);
  assert.deepEqual(context.raw.studioScore.events,events);
  assert.equal(context.raw.studioScore.bpm,94);
});

test('picking, strumming, bowing and pedal change actual samples with no extra players',async t=>{
  const play=await render(t);
  for(const [a,b] of [['吉他独奏，扫弦','吉他独奏，指弹'],['小提琴独奏，跳弓，无揉弦','小提琴独奏，连弓，揉弦'],['钢琴独奏，无踏板','钢琴独奏，踩踏板']]){
    const left=await play(a,{duration:4}),right=await play(b,{duration:4});
    assert.notEqual(Buffer.compare(left.pcm,right.pcm),0);
    for(const {plan} of [left,right])
      assert.equal(new Set(plan.tracks.filter(p=>p.notes.length).map(p=>p.instrument)).size,1);
  }
});
