import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {acousticVoice} from '../runtime/studio-acoustic.mjs';
import {auditionWindow} from '../runtime/studio-pcm.mjs';
import {voiceChords,leadIntoHit,phraseRhythm} from '../runtime/studio-voicing.mjs';
import {parseChordSymbol,synthMoods,synthesizeStudioBundle} from '../runtime/synth-engine.mjs';
import {musicBrief,scoreMoments} from '../runtime/studio-music-brief.mjs';
import {performanceIntent} from '../runtime/studio-intent.mjs';
import {articulate,pedalPart} from '../runtime/studio-performance.mjs';
import {stageScore} from '../runtime/creative-score.mjs';

function rms(values){
  return Math.sqrt(values.reduce((s,v)=>s+v*v,0)/values.length);
}
function brightness(signal){
  return rms(signal.map((v,i)=>v-(signal[i-1]??v)))/rms(signal);
}
function tone(instrument,params={},rate=24000,split=0){
  const v=acousticVoice({pitch:62,velocity:91,start:0,end:rate,...params},instrument,rate,.26,77);
  const audio=new Float32Array(v.end*2);
  if(split)v.mix(audio,0,split);
  v.mix(audio.subarray(2*split),split,v.end-split);
  assert.ok(audio.every(x=>Number.isFinite(x)&&Math.abs(x)<1),instrument);
  return audio.filter((v,i)=>i%2===0);
}
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'studio-expressive-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('touch, contact position and string damping affect spectrum and sustain independently of loudness',()=>{
  const bright=(instrument,opts)=>brightness(tone(instrument,opts).slice(150,3900));
  assert.ok(bright('piano',{velocity:114})>bright('piano',{velocity:49})*1.1);
  assert.ok(bright('piano',{})>bright('piano',{felt:true})*1.08);
  assert.ok(bright('guitar',{brightPick:true})>bright('guitar',{pick:true})*1.1);
  assert.ok(bright('viola',{})>bright('viola',{lightBow:true})*1.04);
  assert.ok(rms(tone('guitar',{muted:true}).slice(9000,12000))<rms(tone('guitar').slice(9000,12000))*.15);
  assert.ok(rms(tone('violin',{pizzicato:true}).slice(15000,22000))<rms(tone('violin').slice(15000,22000))*.35);
  assert.ok(rms(tone('piano',{pedal:.4}).slice(24500,26000))>2*rms(tone('piano').slice(24500,26000)));
});

test('fractional strings stay in tune across registers and render block boundaries',()=>{
  for(const rate of [8000,16000,44100,48000,96000]){
    for(const instrument of ['harp','guitar']){
      for(const pitch of [40,57,83]){
        const audio=tone(instrument,{pitch},rate);
        const hz=440*2**((pitch-69)/12);
        // At a full period the delayed signal should match closely even
        // in the treble. Interpolate the measurement between samples.
        const d=rate/hz,k=Math.floor(d),frac=d-k;
        let error=0,energy=0;
        for(let i=Math.round(rate*.2);i<rate*.65;i++){
          const v=audio[i];
          const prior=audio[i-k]*(1-frac)+audio[i-k-1]*frac;
          error+=(prior-v)**2;
          energy+=v*v;
        }
        assert.ok(energy>1e-5&&error/energy<.06,[instrument,pitch,rate,error/energy]);
      }
    }
  }
  for(const name of ['violin','viola','cello','strings','flute','piano','harp','guitar']){
    const a=tone(name),b=tone(name,{},24000,7093);
    assert.equal(a.findIndex((x,i)=>x!==b[i]),-1,name);
  }
});

test('a common tone stays on its desk and a return avoids octave jumps',()=>{
  const chords=['C','Am','F','G','C'].map(x=>parseChordSymbol(x));
  const travel=seq=>seq.slice(1).reduce((total,row,i)=>total+
    row.reduce((sum,n,j)=>sum+Math.abs(n-seq[i][j]),0),0);
  for(const open of [false,true]){
    const result=voiceChords(chords,open,true);
    assert.ok(travel(result)<travel(chords.map(c=>c.notes))*.4);
    assert.deepEqual(result.at(-1),result[0]);
    for(const [i,voicing] of result.entries()){
      assert.equal(new Set(voicing.map(n=>n%12)).size,3);
      assert.ok(voicing.every(p=>chords[i].notes.some(n=>p%12===n%12)));
    }
  }
});

test('pedal clears at a repeated key, a changed chord, and a rest, and MIDI catches the same releases',async t=>{
  const piano={name:'melody',instrument:'piano',notes:[
    [0,300,60],[250,440,64],[620,770,60],[1000,1190,62],[1760,1900,64],
  ].map(([start,end,pitch])=>({start,end,pitch,velocity:80}))};
  articulate(piano,{pedal:true},1000,[]);
  pedalPart(piano,1000,.5,[{chord:'C',end:1},{chord:'D',end:2}],[[1.4,1.6]]);
  assert.ok(piano.notes.every(n=>n.pedal>0));
  for(const [a,b] of piano.pedals){
    assert.ok([620,1000,1400,2000].every(stop=>stop<=a||stop>b));
    assert.ok(piano.notes.filter(n=>n.end>=a&&n.end<b).every(n=>n.end+Math.round(n.pedal*1000)===b));
  }
  const outDir=await temp(t);
  for(const [brief,down] of [['钢琴独奏，踩踏板',true],['钢琴独奏，不要踏板',false]]){
    const {midiPath}=await synthesizeStudioBundle({outDir,sampleRate:16000,duration:6,brief});
    const midi=await readFile(midiPath);
    for(const value of [0,127])assert.equal(midi.includes(Buffer.from([176,64,value])),down);
  }
});

test('mid-phrase audition advances through held notes and tails without replaying a fresh attack',()=>{
  const sampleRate=12000;
  const note={start:0,end:24000,pitch:60,velocity:74,pedal:.46,pan:0};
  const track={name:'melody',notes:[note],instrument:'piano'};
  const plan={duration:4,sampleRate,samples:4*sampleRate,bpm:90,tracks:[track]};
  const request={preset:synthMoods.luxury,seed:95};
  const start=auditionWindow(plan,0,request);
  const mid=auditionWindow(plan,1.25,request);
  const tail=auditionWindow(plan,2.12,request);
  const overlap=start.melody.subarray(30000);
  assert.equal(overlap.findIndex((x,i)=>x!==mid.melody[i]),-1);
  assert.ok(rms(tail.melody)>1e-5&&rms(tail.melody)<rms(mid.melody));
  const silence=auditionWindow(plan,1.25,{...request,passages:{music:[[1,3]]}});
  assert.ok(silence.melody.every(v=>v===0));
});

test('articulations can change locally without affecting the other player, triggers or quoted video labels',()=>{
  const music=musicBrief('小提琴与中提琴，第 2 秒到第 4 秒小提琴拨奏，第 4 秒小提琴改回弓奏');
  assert.equal(music.moves,undefined);
  const {techniques}=scoreMoments(music,6);
  for(const instrument of ['violin','viola']){
    const track={instrument,notes:[1,2,3,4,5].map(t=>({start:t*1000,end:t*1000+900}))};
    articulate(track,music,1000,techniques);
    assert.deepEqual(track.notes.filter(n=>n.pizzicato).map(n=>n.start),instrument==='violin'?[2000,3000]:[]);
  }
  assert.deepEqual(musicBrief('标题是“毛毡钢琴，前半段弦乐拨奏，跳弓”'),{});
  const off=musicBrief('钢琴不用延音踏板，小提琴不要拨奏，吉他不要闷音');
  const quartet=performanceIntent('弦乐四重奏，前半段小提琴拨奏');
  assert.deepEqual(quartet.names,['violin','violin','viola','cello']);
  const en=musicBrief('String quartet, pizzicato in the first half, legato in the second');
  assert.deepEqual(scoreMoments(en,8).techniques.map(x=>[x.start,x.end]),[[0,4],[4,8]]);
  const negative=scoreMoments(off,4).techniques;
  for(const instrument of ['piano','violin','guitar']){
    const track={instrument,notes:[{start:50,end:120}]};
    articulate(track,off,1000,negative);
    assert.deepEqual(track.notes,[{start:50,end:120}]);
  }
});

test('string quartet assigns four playable lines and changes patch in MIDI and audio',async t=>{
  const outDir=await temp(t);
  const options={outDir,duration:10,sampleRate:16000,bpm:104,brief:'弦乐四重奏，前半段拨奏，后半段连弓，最后淡出'};
  const {plan,midiPath,stems}=await synthesizeStudioBundle(options);
  const desks=plan.tracks.filter(p=>p.notes.length);
  assert.deepEqual(desks.map(p=>p.program),[40,40,41,42]);
  const data=await readFile(midiPath);
  for(const p of desks){
    const {notes}=p;
    assert.ok(notes.some(n=>n.pizzicato)&&notes.some(n=>!n.pizzicato));
    assert.ok(notes.every((n,i)=>(!i||n.start>=notes[i-1].end)&&!!n.pizzicato===(n.start<80000)));
    const switchOn=data.indexOf(Buffer.from([192|p.channel,45]));
    assert.ok(switchOn>0);
    assert.ok(data.indexOf(Buffer.from([192|p.channel,p.program]),switchOn)>switchOn);
    const raw=await readFile(stems.find(s=>s.name===p.name).path);
    assert.ok(raw.subarray(44,44+80000*4).some(Boolean)&&raw.subarray(44+80000*4).some(Boolean));
  }
  assert.equal(plan.selection.candidates.length,3);
  for(const take of plan.selection.candidates){
    assert.ok(Number.isFinite(take.collision+take.uniformity+take.penalty));
    assert.ok(take.preview.every(w=>w.masking>=0&&w.masking<=1));
    assert.equal(take.preview.at(-1).from,8.4);
  }
  assert.ok(plan.selection.final.penalty<=Math.min(...plan.selection.candidates.map(c=>c.penalty)));
});

test('a touch revision preserves the duet and a later instruction can release the dampers again',async t=>{
  const dir=await temp(t);
  const ctx={dir,assets:[],raw:{duration:8,fps:30,scenes:[{id:'one',frames:240}]}};
  await stageScore({...ctx,brief:'钢琴和长笛二重奏，钢琴踩踏板'});
  const read=async()=>JSON.parse(await readFile(join(dir,ctx.raw.studioScore.planPath)));
  const original=await read();
  await stageScore({...ctx,revise:true,revisionBrief:'钢琴不用踏板'});
  const dry=await read();
  assert.ok(original.tracks[0].pedals.length);
  assert.equal(dry.tracks[0].pedals,undefined);
  assert.deepEqual(dry.tracks.find(p=>p.instrument==='flute'),original.tracks.find(p=>p.instrument==='flute'));
  assert.equal(original.selection.variant,dry.selection.variant);
  await stageScore({...ctx,revise:true,revisionBrief:'钢琴踩踏板'});
  assert.deepEqual((await read()).tracks,original.tracks);
});

test('the answer develops the meter and the pickup approaches a fixed visual accent',()=>{
  for(const meter of [3,4,6])for(const variant of [0,1,2]){
    const phrases=Array.from({length:8},(_,i)=>phraseRhythm(meter,i,variant,'develop'));
    assert.ok(new Set(phrases.map(v=>v.join(','))).size>=4);
    assert.deepEqual(phrases[0],phraseRhythm(meter,11,variant,'reprise'));
    assert.ok(phrases.every(row=>row[0]===0&&row.every(v=>v<(meter===4?16:12))));
  }
  const phrase=[{start:0,pitch:60},{start:500,pitch:62}];
  const original=structuredClone(phrase);
  leadIntoHit(phrase,1,1000,.5,76,()=>parseChordSymbol('Am'),[]);
  assert.deepEqual(phrase,original);
  const guide=()=>parseChordSymbol('C#m');
  leadIntoHit(phrase,1,1000,.5,76,guide,[{start:.5}]);
  assert.deepEqual(phrase,original);
  leadIntoHit(phrase,1,1000,.5,76,guide,[]);
  assert.ok(Math.abs(phrase[1].pitch-76)<=8&&Math.abs(phrase[1].pitch-60)<=8);
  assert.deepEqual(phrase.map(n=>n.start),[0,500]);
});

test('timed picking and strumming stay on their own guitar attacks, including an edit',async t=>{
  const dir=await temp(t);
  const ctx={dir,assets:[],raw:{duration:12,fps:24,scenes:[{id:'one',frames:288}]}};
  const read=async()=>JSON.parse(await readFile(join(dir,ctx.raw.studioScore.planPath)));
  await stageScore({...ctx,brief:'木吉他独奏，前半段指弹，后半段扫弦，最后两秒闷音，不要鼓点'});
  const first=await read();
  const rate=first.sampleRate;
  const lead=first.tracks[0].notes;
  const before=lead.filter(n=>n.start<6*rate);
  const after=lead.filter(n=>n.start>=6*rate);
  assert.ok(before.length&&before.every(n=>n.pick&&!n.support));
  assert.ok(after.some(n=>n.support)&&after.every(n=>!n.pick));
  assert.ok(after.some(n=>n.muted)&&lead.every(n=>!!n.muted===(n.start>=10*rate)));
  const wav=async()=>readFile(join(dir,ctx.raw.studioScore.musicPath));
  const original=await wav();
  await stageScore({...ctx,revise:true,revisionBrief:'后半段木吉他也改为指弹，其他不动'});
  const next=await read();
  assert.deepEqual(next.tracks[0].notes.filter(n=>n.start<6*rate),before);
  assert.ok(next.tracks[0].notes.every(n=>n.pick&&!n.support));
  const edit=await wav();
  assert.ok(edit.subarray(44,44+6*rate*4).equals(original.subarray(44,44+6*rate*4)));
  assert.ok(!edit.subarray(44+6*rate*4).equals(original.subarray(44+6*rate*4)));
});

test('a spotlight within a duet leaves both players audible before and after it',async t=>{
  const outDir=await temp(t);
  const {plan,stems}=await synthesizeStudioBundle({outDir,duration:12,sampleRate:16000,
    brief:'钢琴与长笛二重奏，六八拍，第 4 秒到第 8 秒只保留钢琴，其余部分一起演奏'});
  for(const [i,name] of ['piano','flute'].entries()){
    const part=plan.tracks[i];
    assert.equal(part.instrument,name);
    const wav=await readFile(stems.find(s=>s.name===part.name).path);
    for(const at of [0,4,8]){
      const start=at*plan.sampleRate,end=(at+4)*plan.sampleRate;
      const wanted=i===0||at!==4;
      assert.equal(part.notes.some(n=>n.start>=start&&n.start<end),wanted,name+' at '+at);
      assert.equal(wav.subarray(44+start*4,44+end*4).some(Boolean),wanted,name+' audio at '+at);
    }
  }
});

test('a request can keep one player and change how that player performs in the same passage',async t=>{
  const outDir=await temp(t);
  const {plan}=await synthesizeStudioBundle({outDir,duration:8,sampleRate:16000,
    brief:'钢琴和木吉他二重奏，前半段吉他指弹，后半段只保留吉他扫弦'});
  const [piano,guitar]=plan.tracks;
  assert.ok(piano.notes.length&&piano.notes.every(n=>n.end<=64000));
  assert.ok(guitar.notes.some(n=>n.start<64000&&n.pick));
  assert.ok(guitar.notes.some(n=>n.start>=64000&&n.lead&&!n.pick));
  assert.ok(guitar.notes.some(n=>n.start>=64000&&n.support&&!n.lead));
  const en=musicBrief('Piano and flute duet, from 4 to 8 seconds keep only felt piano');
  assert.equal(en.moves[0].keep,true);
  assert.deepEqual(en.techniques[0].names,['piano']);
  assert.equal(en.techniques[0].change.felt,true);
});

test('spoken time ranges and the rest of the cue keep independent bow changes',async t=>{
  const outDir=await temp(t);
  const quartet='弦乐四重奏，';
  const a=quartet+'第四秒到第八秒小提琴拨奏，其他时候连弓';
  const b=quartet+'其余时间连弓，第 4 秒至第 8 秒小提琴拨奏';
  const opts={outDir,duration:12,sampleRate:16000,bpm:92};
  const {plan,midiPath}=await synthesizeStudioBundle({...opts,brief:a});
  const midi=await readFile(midiPath);
  for(const part of plan.tracks.slice(0,4)){
    const target=part.instrument==='violin';
    assert.equal(part.notes.some(n=>n.pizzicato),target);
    for(const n of part.notes){
      const pluck=target&&n.start>=64000&&n.start<128000;
      assert.equal(!!n.pizzicato,pluck);
      assert.equal(!!n.legato,!pluck);
    }
    assert.equal(midi.includes(Buffer.from([192|part.channel,45])),target);
  }
  const next=await synthesizeStudioBundle({...opts,brief:b});
  assert.deepEqual(next.plan.tracks,plan.tracks);
  assert.deepEqual(await readFile(next.midiPath),midi);
});

