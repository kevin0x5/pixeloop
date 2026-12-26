import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {rhythmProbe,reviewSize} from '../runtime/film-rhythm.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {commentTargets} from '../runtime/composition-revisions.mjs';
import {commentSheet} from '../runtime/composition-compare.mjs';
import {visibleCopyRuns,readingSamples,checkReadingIssue} from '../runtime/composition-captions.mjs';
import {observeAudience,audienceQuestions} from '../runtime/composition-audience.mjs';
import {stageFiles,checkStageClock,syncStageCues} from '../runtime/story-stage.mjs';
import {illustration} from '../runtime/science-illustration.mjs';
import {speechCuts} from '../runtime/science-story.mjs';
import {measuredCuts,validateCues,narrateTracks,measureNarration} from '../runtime/narration.mjs';
import {mandarinHome} from '../runtime/mandarin.mjs';

const native=process.env.PIXELOOP_TEST_NATIVE==='1';
async function workspace(t){
  const root=await mkdtemp(join(tmpdir(),'film-detail-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}

test('loss of local texture requires restoration, not a cut, a highlight or a moving object',()=>{
  for(const format of [{width:640,height:360},{width:540,height:960},{width:600,height:600}]){
    const [w,h]=reviewSize(format);
    const base=Buffer.alloc(w*h,70),art=Buffer.from(base),next=Buffer.from(base);
    for(let i=0;i<16;i++){
      art[(14+i%2)*w+8+i]=194;
      next[(19+i%2)*w+8+i]=194;
    }
    const probe=(frames,scenes=[])=>{
      const r=rhythmProbe({format,first:19,fps:24,scenes});
      frames.forEach(r.push);
      return r.finish();
    };
    const missing=probe([art,base,art]);
    assert.equal(missing.dropouts,1);
    assert.deepEqual(missing.review[0].compareFrames,[19,20,21]);
    assert.ok(missing.review[0].box.every(x=>x>=0&&x<=1));
    for(const frames of [[base,art,base],[art,next,art],[art,base,next],[art,base,base]])
      assert.equal(probe(frames).dropouts,0);
    assert.equal(probe([art,base,art],[{startFrame:20,endFrame:24}]).dropouts,0);
  }
});

test('read holds include the last frame and keep numeric differences and occlusion actionable',()=>{
  const shot={startFrame:0,check:{frame:0,throughFrame:39,readText:'速度，8.5米！'}};
  const samples=[0,1,2,3.9].map(time=>({time,text:['速度','８.５ 米']}));
  const reading=readingSamples(samples,shot,10);
  assert.equal(reading.punctuationVariants,4);
  assert.equal(reading.sampledSpanSeconds,4);
  const issue={at:1.5,basis:'reading-time',action:'revise',visibleSeconds:1,observation:'停留短'};
  const checks=[{at:0,through:3.9,reading}];
  assert.equal(checkReadingIssue(issue,checks).action,'watch');
  assert.equal(checkReadingIssue({...issue,basis:'occlusion'},checks).action,'revise');
  assert.equal(checkReadingIssue({...issue,visibleSeconds:4},checks).action,'revise');
  samples[1].text=['速度','85 米'];
  assert.equal(readingSamples(samples,shot,10).inspectAt,1);
  for(const copy of ['18.5米','-8.5米','8.5米/秒']){
    const num={...shot,check:{...shot.check,readText:'8.5米'}};
    assert.equal(readingSamples([{time:0,text:[copy]}],num,10).domMatches,0);
  }
  const dense=Array.from({length:24},(_,i)=>String(i));
  const change=visibleCopyRuns([{time:0,text:dense},{time:.1,text:dense.slice(0,-1)},{time:.2,text:dense}]);
  assert.equal(change.length,3);
  assert.equal(change[2].text.at(-1),'23');
  const runs=visibleCopyRuns(samples);
  assert.equal(runs.length,3);
  assert.deepEqual(runs[2].alsoAt,[3.9]);
});

test('only the generated wrapper can be rebound to a reviewed cue table',()=>{
  const format={width:640,height:360,fps:24,duration:2};
  const plan={...format,goals:[{}],review:{verdict:'proceed'},shots:[
    {id:'line',startFrame:0,endFrame:48,check:{frame:11,readText:'倾斜',throughFrame:47}}]};
  const html=stageFiles(plan,format,'void 0')[0].content;
  plan.shots[0].check.frame=15;
  assert.throws(()=>checkStageClock(html,plan),/时点/);
  const bound=syncStageCues(html,plan,format);
  assert.equal(bound,stageFiles(plan,format,'void 0')[0].content);
  checkStageClock(bound,plan);
  for(const custom of [html+' ',html.replace('paint.js','user.js'),html.replace('0,5.5,11','0,5.5,12')])
    assert.equal(syncStageCues(custom,plan,format),undefined);
  assert.equal(syncStageCues(html,{...plan,review:{}},format),undefined);
  plan.shots[0].endFrame--;
  assert.equal(syncStageCues(html,plan,format),undefined);
});

test('comment positions are ordered and deduplicated with no one-frame offset',()=>{
  const notes='请一次修改以下 4 处\n• 0.5 秒（第 13 帧）：甲\n• 0.0417 秒（第 2 帧）：乙\n• 0.5 秒（第 13 帧）：丙\n• 4 秒（第 97 帧）：丁';
  const targets=commentTargets(notes,{duration:2,fps:24},[{id:'a',startFrame:0,endFrame:12},{id:'b',startFrame:12,endFrame:48}]);
  assert.deepEqual(targets,[{frame:1,seconds:1/24,shotId:'a'},{frame:12,seconds:.5,shotId:'b'}]);
  assert.deepEqual(commentTargets(notes,{duration:2,fps:30}),[]);
});

test('only the matching version attaches a single contact sheet and retries a missing one',async()=>{
  const state={projectId:'abc',versionId:'v2',revision:12,format:{fps:25,duration:14}};
  const input={projectId:state.projectId,view:'progress'};
  const draft={...state,batch:'请一次修改以下 2 处\n• 0.04 秒（第 2 帧）：改字\n• 12 秒（第 301 帧）：放大'};
  let read,count=0,attach=false;
  const agent={id:'a'};
  const backend={read:async()=>state,withCommentSheet:async(current,targets,signal,send)=>{
    count++;
    assert.deepEqual(targets.map(t=>t.frame),[1,300]);
    return attach?send('film.jpg'):undefined;
  }};
  registerCompositionTools({install:(id,label,schema,fn,options)=>{
    if(id==='pixeloop_read_editable'){
      assert.equal(options.visual,true);
      read=fn;
    }
  },backend,getBatch:owner=>owner===agent?draft:undefined,attachEvidence:async file=>({evidenceImage:file})});
  assert.equal((await read(input,{agent:{}})).commentTargets,undefined);
  assert.equal((await read(input,{agent})).commentTargets.length,2);
  assert.ok(!draft.shown);
  attach=true;
  assert.equal((await read(input,{agent})).evidenceImage,'film.jpg');
  assert.equal((await read(input,{agent})).evidenceImage,undefined);
  state.versionId='v3';
  assert.equal((await read(input,{agent})).commentTargets,undefined);
  assert.equal(count,2);
});

test('movie sheets use decoded ordinals and refuse blank tail cells',{skip:!native},async t=>{
  const root=await workspace(t),path=join(root,'clip.mp4');
  const ffmpeg=process.env.PIXELOOP_FFMPEG??'ffmpeg';
  execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','testsrc2=s=240x160:r=24:d=1',path]);
  const run=indices=>commentSheet({ffmpeg,path,indices,output:join(root,indices.join('-')+'.jpg')});
  const sheet=await run([0,8,23]);
  assert.equal(sheet.columns,3);
  assert.ok((await stat(sheet.imagePath)).size>1500);
  assert.equal(await run([3,1]),undefined);
  assert.equal(await run([0,24]),undefined);
});

test('a repeated silent observation needs identical verified pixels, question, project and viewer scope',async()=>{
  const plan={fps:24,goals:[{}],duration:2,shots:[{id:'a',startFrame:0,endFrame:48,check:{frame:20},actionContract:{
    beforeFrame:0,actionFrame:8,resultFrame:16,subject:'轮轴',cause:'施力',track:{id:'wheel'}}}]};
  const questions=audienceQuestions(plan);
  const frames=questions[0].phaseTimes;
  let calls=0,digest='a'.repeat(64);
  const backend={actionReviewSheet:async()=>({frames,columns:3,digest,proof:{legibleContext:true}})};
  const agents={root:async()=>({agent:{},dispose:async()=>{}}),main:async()=>({session:'observer'+(++calls),
    value:{answers:[{id:questions[0].id,basis:'action',answer:'顺时针转动',stages:frames.map(at=>({at,seen:'转动'}))}]}})};
  const go=(projectId='one',other={})=>observeAudience({questions,evidence:{projectId,stageMotion:[{}]},agents,backend,
    execution:{agent:{id:'author'}},reuseActions:true,attach:async rows=>Promise.all(rows.map(async([kind,load])=>({kind,...await load()}))),...other});
  assert.equal((await go())[0]?.observer,'observer1');
  assert.equal((await go())[0]?.reused,true);
  assert.equal(calls,1);
  await go('other');
  digest='b'.repeat(64);
  await go();
  await go('one',{exclude:['observer3']});
  await go('one',{dense:true});
  assert.equal(calls,5);
});

test('a translated subtitle stays visible at entry, hold and exit across repeated captures',{skip:!native},async t=>{
  const {inspectComposition,availableChromium,closeCompositionBrowsers}=await import('../runtime/composition-render.mjs');
  const root=await workspace(t);
  t.after(()=>closeCompositionBrowsers(root));
  const cues=['先看图中的两条线。','比较这两个位置的变化。','再看一次。']
    .map((text,i)=>({start:i*1.8,end:i*1.8+1.65,text,punctuation:'verbatim'}));
  await writeFile(join(root,'composition.json'),JSON.stringify({
    width:1920,height:1080,fps:30,duration:6,captionChecks:{minFontSize:20,cues}
  }));
  await writeFile(join(root,'index.html'),'<!doctype html><style>body{background:#080e17;margin:0}'+
    'div{position:absolute;bottom:4%;left:50%;transform:translateX(-50%);z-index:10;padding:.22em .6em;'+
    'background:#060a15eb;color:#fff;font:45px/1.28 system-ui;border-radius:.48em}</style>'+
    '<div data-pixeloop-caption></div><script>const c=document.querySelector("div"),cues='+JSON.stringify(cues)+';'+
    'window.pixeloopFrame=t=>{const text=cues.find(v=>t>=v.start&&t<v.end)?.text||"";'+
    'if(c.textContent!==text)c.textContent=text;};</script>');
  const result=await inspectComposition({root,chromium:availableChromium(),times:[0,2,4],saveImage:async()=>null});
  assert.equal(result.captionReview.inkSamples.length,9);
  assert.ok(result.captionReview.inkSamples.every(s=>s.visible&&s.contrast3>30));
});

test('detail views avoid source, labels and captions or decline when space runs out',()=>{
  const art=illustration({canvas:{width:540,height:960}});
  const source=[160,322,90,95];
  const {box:[x,y,w,h],zoom}=art.inset(source,{avoid:[[0,0,540,300]],progress:0});
  assert.ok(x>=0&&x+w<=540&&y>300&&y+h<=720&&zoom>1);
  const slim=art.inset(source,{avoid:[[0,0,540,567]],progress:0});
  assert.ok(slim.zoom>1.35&&slim.zoom<2&&slim.box[1]>=567+540*.035);
  const gap=art.inset([410,170,31,29],{avoid:[[0,0,540,220],[0,375,540,585]],progress:0});
  assert.equal(gap.zoom,3);
  assert.ok(gap.box[1]>220&&gap.box[1]+gap.box[3]<375);
  assert.equal(art.inset(source,{avoid:[[0,0,540,960]]}),null);
  assert.equal(art.inset([-5,20,40,50]),null);
});

test('flexible speech can borrow across a full neighbour but preserves barriers and the total clock',()=>{
  const shots=['连起来之后，回头看一看刚刚发生了什么。','再看。','停一下。'].map(spoken=>({lesson:{spoken,visible:'旋转',moment:.4}}));
  const guide={try:true,fps:25},counts=[16,22,220];
  const result=speechCuts(counts,shots,guide);
  assert.ok(result[0]>16&&result[2]<220&&result.reduce((a,b)=>a+b)===258);
  shots[1].performance={};
  assert.deepEqual(speechCuts(counts,shots,guide),counts);
  assert.deepEqual(speechCuts(counts,shots,{...guide,preserveSpeech:true}),counts);
  assert.equal(validateCues(1,[{start:.1,end:.1+.2,text:'甲'},{start:.3,end:.5,text:'乙'}]).length,2);
  assert.throws(()=>validateCues(1,[{start:0,end:.4,text:'甲'},{start:.3,end:.5,text:'乙'}]),/第2句/);
});

test('measured Mandarin cadence, separate stems and warm replay share the same clock',
  {skip:!native||!mandarinHome()},async t=>{
    const root=await workspace(t);
    const options={root,provider:'mandarin',ffmpeg:'ffmpeg',ffprobe:'ffprobe',language:'zh',duration:6,explain:true,
      cues:['快了吗？','看指针。','再试一次。'].map((text,i)=>({start:i*2,end:i*2+1.7,text}))};
    const {timing}=await measureNarration(options);
    // A warm local PCM take already carries its exact duration.
    const cached=await measureNarration({...options,ffprobe:join(root,'no-external-probe')});
    assert.deepEqual(cached.timing,timing);
    const first=await narrateTracks(options),second=await narrateTracks(options);
    assert.deepEqual(first.map(t=>t.path),second.map(t=>t.path));
    first.forEach((track,i)=>{
      assert.equal(track.cues[0].start,0);
      assert.equal(track.cues[0].text,options.cues[i].text);
      assert.ok(Math.abs(track.tempos[0]-timing[i].requiredTempo)<.01);
    });
  });

test('a measured cut leaves room for the answer and never compresses a take to fit',()=>{
  const lines=['为什么？','因为，','再看。'].map((text,i)=>({text,naturalSeconds:[1.38,1.75,1.02][i]}));
  for(const fps of [12,24,25,30,60]){
    const {windows:w,freeTailFrames}=measuredCuts(lines,6,fps);
    assert.ok(w.every((v,i)=>v.end-v.start>=lines[i].naturalSeconds&&v.end<=6&&(!i||v.start>w[i-1].end)));
    assert.ok(w[1].startFrame-w[0].endFrame>w[2].startFrame-w[1].endFrame);
    assert.ok(freeTailFrames>=0);
    assert.ok(measuredCuts(lines,3,fps).needMoreSeconds>0);
  }
});
