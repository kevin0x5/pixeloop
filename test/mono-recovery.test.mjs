import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {conversation,focusNarration,localTranscript,speechPCM,speechRows} from '../runtime/local-speech.mjs';
import {dualMono,noiseEvidence,sharedSpans} from '../runtime/mono-recovery.mjs';
import {movingFloor} from '../runtime/moving-floor.mjs';
import {interviewWindows,voiceTurns} from '../runtime/voice-turns.mjs';
import {directMaterials} from '../runtime/material-direction.mjs';
import {heardSubjects} from '../runtime/heard-words.mjs';

const rate=16000;
function scene(kind='voices'){
  const stereo=Buffer.alloc(12*rate*4),mono=Buffer.alloc(12*rate*2);
  let phase=0,seed=18;
  for(let i=0;i<mono.length/2;i++){
    const t=i/rate,flat=kind==='tones';
    const pitch=kind==='one'||t<7.2?133:237;
    phase+=2*Math.PI*pitch*(flat?1:1+.11*Math.sin(10*t))/rate;
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    const value=Math.round((flat?6000:5100+3600*Math.sin(t*8))*Math.sin(phase)+(flat?0:680*(seed/2**32-.5)));
    mono.writeInt16LE(value,2*i);
    stereo.writeInt16LE(value,4*i);
    stereo.writeInt16LE(value,4*i+2);
  }
  return {stereo,mono};
}
const photo=(name,i)=>({path:'assets/'+i+'.jpg',name:'IMG_'+i+'.jpg',size:[640,480],focus:[.2,.2,.6,.6],
  labels:[{name,confidence:.96}],words:[],groups:[],contrast:45,sharpness:6,exposure:100,background:[80,40,20]});
const media=[photo('bus',0),photo('elephant',1)];
const take={duration:12,placed:true,start:0,path:'room.wav'};
const project={requirements:'按粤语街访配图',title:'街访',recordings:[take],format:{duration:12,fps:30}};

test('duplicate channels get one analysis stream and the original keeps every sample',()=>{
  const {mono,stereo}=scene(),saved=Buffer.from(stereo),profile={};
  assert.equal(dualMono(stereo),true);
  assert.equal(speechPCM(stereo,false,profile,true).length,mono.length);
  assert.ok(profile.mono&&profile.noisy);
  assert.deepEqual(stereo,saved);
  stereo[stereo.length-1]^=1;
  assert.equal(dualMono(stereo),false);
  const a=Buffer.from(mono),b=Buffer.from(mono);
  movingFloor(a);movingFloor(b);
  assert.deepEqual(a,b);
  assert.equal(a.length,mono.length);
  assert.notDeepEqual(a,mono);
  assert.ok(a.subarray(-640).some(Boolean));
  const silence=Buffer.alloc(rate*2);
  movingFloor(silence);
  assert.ok(!silence.some(Boolean));
  const long=Buffer.alloc(rate*2*61,7);
  movingFloor(long);
  assert.ok(long.every(x=>x===7));
});

test('a handoff can guide pictures without becoming a pause, speaker ID or subtitle',()=>{
  assert.ok(conversation('廣東話街訪')&&conversation('street interview'));
  assert.ok(focusNarration('粤语口播，有路人在说话'));
  assert.ok(!conversation('不用分离')&&!focusNarration('不用分离'));
  assert.deepEqual(voiceTurns(scene('one').mono),[]);
  assert.deepEqual(voiceTurns(scene('tones').mono),[]);
  assert.deepEqual(voiceTurns(Buffer.alloc(16000)),[]);
  const turns=voiceTurns(scene().mono);
  assert.equal(turns.length,1);
  assert.ok(Math.abs(turns[0]-7.2)<.2);
  const saved=structuredClone(project);
  const {plan,scenes}=directMaterials(project,{media,speech:{kind:'pauses',turns}});
  assert.equal(plan.shots.length,2);
  assert.ok(Math.abs(plan.shots[1].first/30-7.2)<.2);
  assert.equal(scenes.reduce((n,s)=>n+s.frames,0),360);
  assert.equal(scenes.some(s=>s.cues),false);
  assert.equal(plan.transcript,undefined);
  assert.deepEqual(project,saved);
  const rows=[{start:0,end:5,text:'第一句',confidence:.9},{start:5,end:12,text:'第二句',confidence:.9}];
  const directed=directMaterials(project,{media,speech:{kind:'local-asr',rows,turns}});
  assert.equal(directed.plan.shots[1].first,150);
});

test('long interview windows use existing time points with bounded spacing and no short tail',()=>{
  const turns=Array.from({length:90},(_,i)=>2*i);
  assert.deepEqual(interviewWindows(take,turns),[]);
  assert.deepEqual(interviewWindows({duration:150}),[]);
  const cuts=interviewWindows({duration:180,pauses:[18],pauseLengths:[1]},turns);
  assert.ok(cuts.length>0&&cuts.length<=9);
  assert.equal(cuts[0],18*rate);
  for(const [i,p] of [...cuts,180*rate].entries())assert.ok(p-(cuts[i-1]??0)>=8*rate);
});

function listen(...lines){
  const evidence=noiseEvidence();
  const rows=speechRows(lines.join('\n'),{duration:60},[],evidence);
  return {evidence,rows:evidence.reliable(rows)};
}
test('rejected early fragments expose a loop, distant recurring answers survive',()=>{
  const same='走到下一個路口';
  const bad=listen('1\t2\t.22\t.1\t'+same,'2\t3\t.28\t.1\t'+same,'3\t4\t.8\t.1\t'+same);
  assert.deepEqual(bad.rows,[]);
  const variants=['前方是一片茂密的树林','前方是一片一片茂密的树林','前方是一片很茂密的树林'];
  const stutter=listen(...variants.map((s,i)=>[i*3,i*3+2,.9,.1,s].join('\t')));
  assert.deepEqual(stutter.rows,[]);
  assert.deepEqual(listen('1\t3\t.55\t.1\t沿海公路，沿海公路').rows,[]);
  assert.equal(listen(...[0,20,40].map(s=>[s,s+1,.9,.1,same].join('\t'))).rows.length,3);
});

test('weak speech needs coincident time, two readings and an unambiguous visual match',()=>{
  const a=listen('1\t3\t.23\t.1\t睇到大象');
  const b=listen('1.2\t4\t.29\t.2\t大象行過');
  assert.deepEqual([...a.rows,...b.rows],[]);
  const hits=sharedSpans(a.evidence,b.evidence);
  assert.deepEqual(hits,[{shared:true,text:'大象',start:1.2,end:3}]);
  const match=items=>heardSubjects([[]],items,null,'粤语',false,[hits])[0].findIndex(Boolean);
  assert.equal(match(media),1);
  assert.equal(match([...media,photo('elephant',2)]),-1);
  assert.equal(match([media[0],{...media[1],labels:[],name:'大象.jpg'}]),-1);
  assert.equal(match([media[0],{...media[1],labels:[],words:[{text:'大象',confidence:.93}]}]),1);
  for(const alt of ['3.5\t4\t.29\t.1\t大象','1\t4\t.29\t.1\t大，象','1\t3\t.2\t.1\t大象',
    '1\t3\t.3\t.1\t唔係大象','1\t3\t.29\t.7\t大象']){
    assert.deepEqual(sharedSpans(a.evidence,listen(alt).evidence),[],alt);
  }
  const {plan,scenes}=directMaterials(project,{media,speech:{kind:'local-asr',rows:[],clues:hits}});
  assert.equal(plan.shots[0].asset,media[1].path);
  assert.ok(!JSON.stringify({plan,scenes}).includes('大象'));
  assert.equal(scenes.some(s=>s.cues),false);
});

test('one optional local retry and no reader fallback both preserve input audio',
  {skip:process.platform==='win32'||process.env.PIXELOOP_ASR_DISABLE==='1'},async t=>{
    const root=await mkdtemp(join(tmpdir(),'pixeloop-mono-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const {stereo}=scene(),path=join(root,take.path);
    await writeFile(path,stereo);
    const binary=join(root,'decoder'),ffmpeg=join(root,'pcm');
    await writeFile(ffmpeg,'#!/bin/sh\ncat "$(dirname "$0")/room.wav"\n',{mode:0o700});
    await writeFile(binary,'#!/bin/sh\necho pass >> "$(dirname "$0")/count"\n'+
      'case "$2" in *filtered*) printf "1.2\\t4\\t.29\\t.1\\t大象行過\\n";; '+
      '*) printf "1\\t3\\t.23\\t.1\\t睇到大象\\n";; esac\n',{mode:0o700});
    const read=(reader,clues,turns)=>localTranscript(reader,root,[take],{ffmpeg},root,[],undefined,
      project.requirements,clues,turns);
    const cues=[],turns=[];
    assert.deepEqual(await read(undefined,[],turns),[]);
    assert.equal(turns.length,1);
    assert.deepEqual(await read({model:'local',binary},cues,[]),[]);
    assert.deepEqual(cues,[{shared:true,text:'大象',start:1.2,end:3}]);
    assert.equal((await readFile(join(root,'count'),'utf8')).trim().split('\n').length,2);
    assert.deepEqual(await readFile(path),stereo);
  });
