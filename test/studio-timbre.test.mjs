import test from 'node:test';
import assert from 'node:assert/strict';
import {acousticVoice} from '../runtime/studio-acoustic.mjs';
import {auditionWindow} from '../runtime/studio-pcm.mjs';
import {synthMoods} from '../runtime/synth-engine.mjs';

const rate=48000;
function render(instrument,pitch,options={},r=rate,chunks=[]){
  const note={start:0,end:Math.round(3.3*r),velocity:79,pitch,...options};
  const voice=acousticVoice(note,instrument,r,.225,2049);
  const out=new Float32Array(voice.end*2);
  let base=0;
  for(const next of [...chunks,voice.end]){
    if(next<=base||next>voice.end)continue;
    voice.mix(out.subarray(base*2,next*2),base,next-base);
    base=next;
  }
  assert.ok(out.every(Number.isFinite),instrument);
  return out;
}
function rms(pcm,start,end){
  let sum=0;
  for(let i=start;i<end;i++)sum+=((pcm[i*2]+pcm[i*2+1])*.5)**2;
  return Math.sqrt(sum/(end-start));
}
function amplitude(pcm,hz,start,end){
  let s=0,c=0;
  for(let i=start;i<end;i++){
    const phase=i*2*Math.PI*hz/rate;
    const a=(pcm[i*2]+pcm[i*2+1])*.5;
    c+=a*Math.cos(phase);
    s+=a*Math.sin(phase);
  }
  return Math.hypot(s,c)/(end-start);
}

test('a key speaks immediately but its sound builds after contact in several registers',()=>{
  for(const pitch of [45,55,60,62,69,76,84]){
    const a=render('piano',pitch,{end:rate});
    const first=rms(a,0,240);
    const peak=Math.max(...Array.from({length:22},(_,i)=>rms(a,i*240,(i+1)*240)));
    assert.ok(first>.055*peak&&first<.72*peak,[pitch,first,peak]);
    assert.ok(rms(a,rate*.5,rate*.6)<peak*.64,pitch);
  }
});

test('the bass bridge can favour an overtone and a hard hammer excites higher modes',()=>{
  const ratio=(a,n)=>amplitude(a,110*n,960,6240)/amplitude(a,110,960,6240);
  assert.ok(ratio(render('piano',45,{end:rate}),2)>1.35);
  const band=velocity=>{
    const a=render('piano',60,{velocity,end:rate});
    return amplitude(a,261.626*5,960,6240)/amplitude(a,261.626,960,6240);
  };
  assert.ok(band(115)>band(38)*2);
});

test('a long solo bow changes energy through the stroke without a gap or a tremolo gate',()=>{
  for(const [instrument,pitch] of [['violin',55],['violin',67],['viola',62],['cello',48]]){
    const a=render(instrument,pitch);
    const samples=Array.from({length:31},(_,i)=>rms(a,15360+i*3840,15360+(i+1)*3840));
    const contrast=Math.max(...samples)/Math.min(...samples);
    assert.ok(contrast>1.43&&contrast<3.7,[instrument,pitch,contrast]);
  }
});

test('bow pressure keeps changing with finger vibrato explicitly off',()=>{
  const plain=render('violin',69,{vibrato:false});
  const expressive=render('violin',69,{vibrato:true});
  // Average phase error over a full string period. The body can move
  // with the bow even when the finger does not oscillate around the note.
  function error(pcm){
    let diff=0,sum=0;
    const period=rate/440,k=Math.floor(period),f=period-k;
    for(let i=rate*.5;i<rate*2.45;i++){
      const a=pcm[i*2];
      diff+=(a-pcm[(i-k)*2]*(1-f)-pcm[(i-k-1)*2]*f)**2;
      sum+=a*a;
    }
    return diff/sum;
  }
  assert.ok(error(expressive)>1.15*error(plain));
  const a=rms(plain,rate*.44,rate*.63),b=rms(plain,rate*1.3,rate*1.5);
  assert.ok(Math.abs(a-b)>.045*Math.max(a,b));
});

test('render chunks do not restart the key, bow, or section at preview and delivery rates',()=>{
  for(const r of [8000,12000,44100,48000,96000]){
    for(const [kind,pitch] of [['piano',84],['cello',36],['viola',63],['violin',94],['strings',69]]){
      const opts={end:Math.floor(r*.33),start:19};
      const a=render(kind,pitch,opts,r);
      const b=render(kind,pitch,opts,r,[5,20,61,255,256,257,499,4501,16384]);
      assert.equal(a.findIndex((x,i)=>x!==b[i]),-1,[kind,r]);
      assert.ok(a.every(x=>Math.abs(x)<1),[kind,r]);
    }
  }
});

test('a forced silence which cuts off a slur cannot transfer an unfinished bow',()=>{
  const a={pitch:57,velocity:82,start:0,end:11520,slur:true};
  const b={pitch:64,velocity:67,start:a.end,end:21400,connected:true};
  const playback=notes=>auditionWindow({
    duration:2,bpm:80,sampleRate:12000,samples:24000,
    tracks:[{name:'melody',instrument:'violin',notes,rests:[[.51,.72]]}],
  },0,{preset:synthMoods.cinematic,seed:102}).melody;
  const pcm=playback([a,b]);
  assert.ok(pcm.every(Number.isFinite));
  assert.ok(!pcm.subarray(2*6120,2*b.start).some(Boolean));
  assert.deepEqual(pcm.subarray(2*b.start),playback([b]).subarray(2*b.start));
});

