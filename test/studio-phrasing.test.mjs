import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {phrasePart} from '../runtime/studio-acoustic.mjs';
import {articulate,technique} from '../runtime/studio-performance.mjs';
import {celloRegister,longBows} from '../runtime/studio-phrasing.mjs';
import {auditionWindow,renderStudioPcm} from '../runtime/studio-pcm.mjs';
import {synthesizeStudioBundle,synthMoods} from '../runtime/synth-engine.mjs';

const rate=12000;
const note=(start,end,pitch)=>({start,end,pitch,velocity:78,pan:0});
const request={seed:122,preset:synthMoods.cinematic};
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'studio-phrasing-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('pp changes the hammer only inside its phrase and normal touch restores it',()=>{
  const piano={instrument:'piano',notes:[0,1,2].map(t=>note(t*rate,(t+.68)*rate,60))};
  const change=technique('钢琴极弱奏');
  assert.ok(change.pianissimo&&technique('pianissimo').pianissimo);
  assert.equal(technique('不要极弱奏').pianissimo,false);
  const restore=technique('恢复正常力度');
  articulate(piano,{},rate,[{start:1,end:3,change},{start:2,end:3,change:restore}]);
  assert.deepEqual(piano.notes.map(n=>n.velocity),[78,37,78]);
  const other={instrument:'cello',notes:[note(0,rate,55)]};
  articulate(other,change,rate,[]);
  assert.equal(other.notes[0].velocity,78);
});

test('long bows keep marked attacks, rests, pitch classes and a playable register',()=>{
  const opts={rate:1000,beat:.6,sections:[{end:1.8},{end:3}],anchors:[{start:.9}],
    rests:[[1.4,1.8]],dialogue:[],techniques:[]};
  const p={name:'bass',instrument:'cello',notes:[0,300,600,900,1200,1800,2100].map((s,i)=>
    ({...note(s,s+160,[48,50,55,67,72,41,43][i]),longBow:true}))};
  longBows(p,opts);
  assert.deepEqual(p.notes.map(n=>[n.start,n.end]),[[0,900],[900,1400],[1800,3000]]);
  celloRegister(p,opts);
  assert.deepEqual(p.notes.map(n=>n.pitch%12),[0,7,5]);
  assert.ok(p.notes.every(n=>n.pitch>=36&&n.pitch<=69));
});

test('a connected change from support to lead has the same signal in audition and WAV',async t=>{
  const path=join(await temp(t),'line.wav');
  const part={name:'melody',instrument:'cello',notes:[
    {...note(0,9200,52),support:true},note(9200,16384,55),{...note(16384,24000,53),support:true}]};
  phrasePart(part,rate,request.seed,.6);
  assert.ok(part.notes[1].connected);
  const plan={duration:2,samples:2*rate,sampleRate:rate,bpm:100,tracks:[part]};
  await renderStudioPcm({...request,plan,events:[],paths:{music:path}});
  const pcm=await readFile(path);
  const {melody,backing}=auditionWindow(plan,.35,request);
  assert.ok(melody.some(Boolean)&&backing.some(Boolean));
  for(let i=0;i<melody.length;i++){
    const at=44+4*(.35*rate)+i*2;
    assert.ok(Math.abs(pcm.readInt16LE(at)-(melody[i]+backing[i])*32767)<.51);
  }
});

test('the original player stays in the duet, yields the theme and returns for the last solo',async t=>{
  const {plan}=await synthesizeStudioBundle({outDir:await temp(t),sampleRate:rate,duration:18,
    brief:'钢琴和大提琴二重奏，钢琴极弱奏，72 BPM。前 3 秒钢琴独奏，第 3 秒大提琴长音加入，第 7 秒大提琴接过主旋律，第 11 秒钢琴接回主旋律，最后 3 秒只保留钢琴。'});
  const notes=name=>plan.tracks.filter(p=>p.instrument===name).flatMap(p=>p.notes);
  const within=(begin,end)=>n=>n.start>=begin*rate&&n.start<end*rate;
  assert.ok(notes('piano').some(within(3,7)));
  assert.ok(notes('piano').some(n=>within(7,11)(n)&&n.support));
  assert.ok(notes('piano').some(within(15,18)));
  assert.ok(notes('cello').every(n=>n.start>=3*rate&&n.end<=15*rate));
  assert.ok(notes('cello').some(n=>within(7,11)(n)&&n.lead&&n.longBow));
  for(const take of plan.selection.candidates){
    const joins=take.preview.flatMap(w=>w.join?[w.join]:[]);
    assert.deepEqual(joins.map(j=>j.at),[3,7,11,15]);
    assert.ok(joins.every(j=>Number.isFinite(j.gapDb+j.stepDb)));
  }
});
