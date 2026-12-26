import test from 'node:test';
import assert from 'node:assert/strict';
import {noiseBreaks,possibleVoice} from '../runtime/speech-gaps.mjs';
import {recordingLanguage,shouldListen,speechPCM} from '../runtime/local-speech.mjs';
import {directMaterials} from '../runtime/material-direction.mjs';
import {evidenceCenter} from '../runtime/material-speech.mjs';
import {filledGaps} from '../runtime/voice-floor.mjs';
import {timingLevels} from '../runtime/recording-evidence.mjs';

const hz=16000;
function samples(seconds,value){
  const data=Buffer.alloc(seconds*hz*2);
  for(let i=0;i<seconds*hz;i++)data.writeInt16LE(Math.round(value(i/hz)),2*i);
  return data;
}

test('explicit regional recording labels share a decoder and mixed speech keeps auto detection',()=>{
  for(const cue of ['廣府話','白話旁白','粤語講解','zh-HK','yue_Hant_HK','顺德话','厦门话','苏北口音'])
    assert.equal(recordingLanguage(cue),'zh',cue);
  for(const cue of ['白话文','唔係廣府話','粵英夾雜的粤语对话','not Cantonese','粤语中英混讲','A poem by Yue'])
    assert.equal(recordingLanguage(cue),'auto',cue);
  for(const cue of ['唔好轉做文字','別聽寫','不要转成文字','别开语音辨识'])
    assert.equal(shouldListen(cue,4,{PIXELOOP_ASR_MODEL:'configured'}),false,cue);
});

test('broadband pulses alone are not speech, short voiced sections in the same noise survive',()=>{
  let seed=7277;
  const wind=samples(7,t=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return (seed/2**32-.5)*(6500+4100*Math.sin(2.2*t));
  });
  const stereo=Buffer.alloc(wind.length*2);
  function duplicate(mono){
    for(let i=0;i<mono.length;i+=2){
      stereo.writeInt16LE(mono.readInt16LE(i),2*i);
      stereo.writeInt16LE(mono.readInt16LE(i),2*i+2);
    }
    return stereo;
  }
  assert.equal(filledGaps(timingLevels(wind,false)),true);
  assert.equal(possibleVoice(wind),false);
  assert.equal(speechPCM(duplicate(wind),false),undefined);
  // A quiet consonant or a very short take must not be screened out by this test.
  assert.ok(possibleVoice(wind.subarray(0,hz)));
  const voice=samples(7,t=>wind.readInt16LE(2*Math.round(t*hz))+
    (t>4.1&&t<4.47?6400*Math.sin(2*Math.PI*(235*t+39*t*t)):0));
  assert.ok(possibleVoice(voice));
  const copy=Buffer.from(duplicate(voice));
  assert.equal(speechPCM(stereo,false).length,voice.length);
  assert.deepEqual(stereo,copy);
});

test('listen again at sustained dips only, without splitting reliable words or a natural cadence',()=>{
  const voice=samples(26,t=>Math.abs(t-8)<.2||Math.abs(t-17)<.2?270:2600);
  const cuts=noiseBreaks(voice,[],[]);
  assert.equal(cuts.length,2);
  assert.ok(cuts.every((v,i)=>Math.abs(v/hz-[8,17][i])<.18));
  const words=[{start:27,end:29,confidence:.85}];
  assert.ok(!noiseBreaks(voice,[],words,20).some(v=>Math.abs(v/hz-8)<.5));
  assert.deepEqual(noiseBreaks(voice,[6*hz,16*hz],[]),[6*hz,16*hz]);
  const click=samples(20,t=>Math.abs(t-10)<.01?0:1000);
  assert.deepEqual(noiseBreaks(click,[],[]),[]);
  const long=samples(60,t=>t%6<.5?300:4000);
  const limited=noiseBreaks(long,[],[]);
  assert.ok(limited.length>0&&limited.length<=6);
  assert.ok(limited.every((x,i)=>x-(limited[i-1]??0)>=4*hz&&x<=56*hz));
});

test('contiguous independent phrases localize a late line without retiming unrelated words',()=>{
  const line=Object.freeze({start:3,end:20,confidence:.57,text:'沿着河岸走到桥边，再转到城里的钟楼'});
  const a={start:13,end:15.5,confidence:.69,text:'沿着河岸走到桥边'};
  const b={start:15.7,end:19,confidence:.73,text:'再转到城里的钟楼'};
  assert.equal(evidenceCenter(line,[a,b]),16);
  for(const clues of [[a,a],[b,a],[a,{...b,start:16.4}],[a,{...b,start:15.2}],
    [{...a,text:b.text},{...b,text:a.text}]]){
    assert.equal(evidenceCenter(line,clues),11.5);
  }
  assert.equal(evidenceCenter({...line,confidence:.9},[a,b]),11.5);
  assert.equal(evidenceCenter({...line,text:'不要'+line.text},[a,b]),11.5);
});

test('a new subject after a whole sentence stays with its own picture in a long uneven narration',()=>{
  const media=['雨伞','纸船','沙丘','路灯'].map((name,i)=>({
    name:name+'.jpg',path:'assets/'+i+'.jpg',size:[600,460],focus:[.2,.2,.6,.6],
    groups:[],words:[],contrast:45,sharpness:6,exposure:100,background:[80,40,20]
  }));
  const points=[0,7,15.5,24.5,33,42],rows=['窗外有一把雨伞','一阵风过去了','看这盏路灯',
    '光影随树枝摆动','小小的纸船漂走了'].map((text,i)=>({text,start:points[i],end:points[i+1],confidence:.62}));
  const take={placed:true,start:0,duration:42,pauses:[7,15.8,24.5,33],pauseLengths:[.85,.4,.75,.8]};
  const cut=directMaterials({title:'风景',requirements:'根据口播配图',format:{duration:42,fps:24},
    recordings:[take]},{media,speech:{kind:'local-asr',rows,keys:new Map()}});
  const at=t=>cut.plan.shots.find(s=>s.first<=24*t&&s.first+s.frames>24*t).asset;
  assert.deepEqual([3,11,20,28,38].map(at),[0,2,3,3,1].map(i=>media[i].path));
});
