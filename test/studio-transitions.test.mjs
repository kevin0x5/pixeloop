import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {phrasePart} from '../runtime/studio-acoustic.mjs';
import {seatPlayers} from '../runtime/studio-composer.mjs';
import {atmosphereIntent} from '../runtime/studio-intent.mjs';
import {auditionWindow,renderStudioPcm} from '../runtime/studio-pcm.mjs';
import {passageGain} from '../runtime/studio-passages.mjs';
import {parseChordSymbol,synthesizeStudioBundle,synthMoods} from '../runtime/synth-engine.mjs';

const rate=12000;
const n=(start,end,pitch)=>({start,end,pitch,velocity:82,pan:0});
const request={seed:122,preset:synthMoods.cinematic};
const planFor=(instrument,notes)=>({duration:3,samples:3*rate,sampleRate:rate,bpm:98,
  tracks:[{name:'melody',instrument,notes}]});
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'studio-joins-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
function seat(names,notes,extras,moves,anchors=[]){
  const tracks=['melody','arp','pad','bass','drums'].map((name,i)=>({
    name,instrument:names[i]??'piano',notes:i===0?notes:i===1?extras:[]}));
  seatPlayers({tracks,performance:{names},rate:1000,samples:5000,beat:.6,
    harmonyAt:()=>parseChordSymbol('C'),moves,anchors});
  return tracks;
}

test('introducing a guest keeps the original player sounding across both edges',()=>{
  const line=[n(0,950,60),n(1500,2680,64),n(3360,4200,67)];
  const [piano,flute]=seat(['piano','flute'],structuredClone(line),[n(2150,2520,67),n(3470,4100,69)],
    [{start:2,end:3.5,mode:'add',names:['flute']}]);
  assert.deepEqual(piano.notes,line);
  assert.equal(flute.notes[0].start,2000);
  assert.equal(flute.notes.length,1);
  assert.equal(flute.notes[0].end,2520);
  assert.deepEqual(flute.rests,[[0,2],[3.5,5]]);
});

test('a brief pickup on a picture accent survives trimming at a solo',()=>{
  const [,violin]=seat(['piano','violin'],[n(0,800,60),n(1700,2260,64)],
    [n(1940,2220,67),n(3200,3500,64)],[{start:2,end:3,mode:'only',keep:true,names:['piano']}],[{start:1.94}]);
  assert.equal(violin.notes[0].start,1940);
  assert.equal(violin.notes[0].end,2000);
  assert.equal(violin.notes[1].start,3000);
});

test('the new melody player inherits a held pitch instead of jumping to a fixed chord degree',()=>{
  const [,violin]=seat(['piano','violin'],[n(0,800,60),n(1300,2350,67),n(2600,2920,64)],
    [],[{start:2,end:5,mode:'only',names:['violin']}]);
  assert.deepEqual(violin.notes.map(p=>[p.start,p.pitch]),[[2000,67],[2600,64]]);
});

test('a connected player carries energy across a block edge and a late audition',async t=>{
  const dir=await temp(t);
  for(const instrument of ['violin','viola','cello','flute']){
    const plan=planFor(instrument,[n(0,9200,62),n(9200,16384,65),n(16384,24000,64),n(24000,32000,67)]);
    const part=plan.tracks[0];
    phrasePart(part,rate,request.seed,.6);
    assert.ok(part.notes.slice(1).every(x=>x.connected));
    const path=join(dir,instrument+'.wav');
    await renderStudioPcm({...request,plan,events:[],paths:{music:path}});
    const pcm=await readFile(path);
    const raw=auditionWindow(plan,0,request).melody;
    const late=auditionWindow(plan,1.25,request).melody;
    assert.ok(late.every(Number.isFinite));
    for(let i=0;i<late.length;i++){
      const k=i+rate*2*1.25;
      if(k<raw.length)assert.equal(raw[k],late[i]);
      // Audition stores Float32 before quantization, delivery rounds
      // directly from the mixer. Only half a PCM unit plus rounding error.
      assert.ok(Math.abs(pcm.readInt16LE(44+k*2)-late[i]*32767)<.502);
    }
    for(const start of [9200,16384,24000]){
      let jump=0,peak=0;
      const x=i=>pcm.readInt16LE(44+i*4);
      for(let i=start-120;i<start+120;i++){
        if(i!==start)peak=Math.max(peak,Math.abs(x(i)-x(i-1)));
        else jump=Math.abs(x(i)-x(i-1));
      }
      assert.ok(jump<=1.25*peak&&peak>10,instrument);
    }
  }
});

test('a short rest breaks slurs, discards room tails and lets a returning attack speak',()=>{
  const rests=[[.6,.65]];
  const notes=[n(0,7200,60),n(7800,11300,62)];
  const line=planFor('flute',notes).tracks[0];
  phrasePart(line,rate,5,.5,4,[],rests);
  assert.ok(!notes[0].slur&&!notes[1].connected);
  const piano=planFor('piano',[n(0,7200,60)]);
  const {melody}=auditionWindow(piano,0,{...request,passages:{music:rests}});
  assert.ok(melody.slice(0,rate).some(Boolean));
  assert.ok(melody.slice(14400).every(v=>v===0));
  const gate=passageGain([[.5,.9],[.94,1]],1000,.19,.014);
  assert.ok(gate(410)>.3&&gate(410)<.6);
  assert.equal(gate(500),0);
  assert.equal(gate(912),1);
  assert.equal(gate(940),0);
});

test('keep a location under added instruments, respecting explicit exceptions and timed effects',()=>{
  const bed=atmosphereIntent('前两秒只留雨声，第2秒加入钢琴，最后两秒只留雨声');
  assert.deepEqual(bed,[{kind:'rain'}]);
  const cut=atmosphereIntent('前两秒只留雨声，第2秒加入钢琴，中间不要雨声，最后两秒只留雨声');
  assert.ok(cut.every(layer=>layer.edge));
  const separate=atmosphereIntent('前两秒雨声，第2秒加入钢琴，最后两秒雨声');
  assert.deepEqual(separate.map(i=>i.edge),['start','end']);
});

test('the listening pass checks actual changes of player and technique in every take',async t=>{
  const outDir=await temp(t);
  const {plan}=await synthesizeStudioBundle({outDir,duration:11,sampleRate:rate,
    brief:'钢琴与大提琴二重奏，第3秒到第6秒只保留钢琴，第8秒大提琴改为拨奏'});
  for(const take of plan.selection.candidates){
    const joins=take.preview.filter(w=>w.join).map(w=>w.join);
    assert.deepEqual(joins.map(j=>j.at),[3,6,8]);
    assert.ok(joins.every(j=>Number.isFinite(j.dipDb+j.stepDb)));
  }
});
