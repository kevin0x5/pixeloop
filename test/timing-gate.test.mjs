import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {includeTimingWindows,prototypePlaybackModes,timingFindings,timingRepairFinding} from '../runtime/composition-timing-review.mjs';
import {repairScope} from '../runtime/composition-repair.mjs';
import {qualityPolicy,unresolvedPlayback} from '../runtime/composition-direction.mjs';
import {capturePolicy} from '../runtime/composition-render.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';

const finding=(kind,from,to,level='review')=>({index:0,kind,from,to,level,observation:kind});
test('可兼容的时序复验共用播放，听声与强制静音分别保留，原型区间不外溢',async()=>{
  assert.deepEqual(prototypePlaybackModes([],[],true),['sound']);
  assert.deepEqual(prototypePlaybackModes([{}],[],true),['silent','sound']);
  const incoming=[{at:2,from:1,to:3,viewerMode:'silent',observation:'辨认交接'}];
  const issues=[finding('reading-window',1.2,2.3),finding('spoken-anchor',1.5,2.5),finding('spoken-visual',2,3.5),
    finding('reading-window',20,46),finding('reading-window',0,.5,'fail')];
  const w=includeTimingWindows(incoming,issues);
  assert.deepEqual(w.map(x=>[x.from,x.to,x.viewerMode]),[[1,3,'silent'],[1.5,3.5,'sound'],[20,32,undefined],[32,44,undefined],[44,46,undefined]]);
  assert.deepEqual(incoming,[{at:2,from:1,to:3,viewerMode:'silent',observation:'辨认交接'}]);
  assert.deepEqual(timingFindings({timing:{findings:issues}},{from:3,to:4}),[{...issues[2],from:3}]);
  const wins=includeTimingWindows([{at:0,from:0,to:1.7,observation:''},{at:2,from:1,to:3,observation:''}],[issues[0]]);
  assert.equal(wins[0].timingKeys,undefined);
  assert.deepEqual([wins[1].from,wins[1].to],[1,3]);
  const qualityReview={verdict:'needs_playback',policy:qualityPolicy,evidenceRun:'cut',windows:[w[1]]};
  const receipt={window:0,evidenceRun:'cut',verdict:'pass',note:'已核对动作词位',played:{normalSpeed:true,viewerMode:'silent'}};
  assert.equal(unresolvedPlayback({qualityReview,playbackReviews:[receipt]}),true);
  assert.equal(unresolvedPlayback({qualityReview,playbackReviews:[{...receipt,played:{normalSpeed:true,viewerMode:'sound'}}]}),false);
  const root=await mkdtemp(join(tmpdir(),'pixeloop-review-display-')),backend=new NativeComposition({root});
  try{
    const project=await backend.create({title:'接球',brief:'核对接球词位'});
    backend.readEvidence=async()=>({capturePolicy,qualityReview,playbackReviews:[receipt]});
    assert.deepEqual((await backend.read(project)).evidence.confirmedWindows,[null]);
    receipt.played.viewerMode='sound';
    assert.deepEqual((await backend.read(project)).evidence.confirmedWindows,[receipt.note]);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('返工前后必须分别以指定模式和正常速度完整复验',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-repair-mode-'));
  const backend=new NativeComposition({root});
  try{
    const project=await backend.create({title:'接球',brief:'旁白说接球时能看到球'});
    const scope=repairScope({duration:.4,fps:10},[timingRepairFinding(finding('spoken-anchor',.1,.3))]);
    const [target]=scope.targets;
    assert.deepEqual([target.viewerMode,target.observe,target.channel,target.requiredChange],['sound','playback','both','either']);
    backend.repairs.read=async()=>({active:{baseline:{versionId:'prior'},status:'awaiting_verify',scope,
      attempts:[{versionId:project.versionId,run:'r',verify:{verdict:'needs_playback'}}]}});
    backend.repairs.verdict=async(_input,decision)=>decision;
    backend.renderReviewClip=async(_project,versionId,from,to)=>({versionId,filename:'clip.mp4',
      checks:{decode:true,from,to,fps:10,frames:4}});
    const clip=await backend.reviewRepairWindow({...project,repairRun:'r',window:0});
    const proof=side=>({token:clip[side].playbackToken,position:.4,duration:.4,ranges:[[0,.4]],
      ended:true,normalSpeed:true,viewerMode:'sound'});
    const pair={'0-0-before':proof('before'),'0-0-after':proof('after')};
    const accept=played=>backend.recordRepairPlayback(project,{run:'r',verdict:'pass',reason:'原声和接球对齐',played});
    assert.equal(clip.before.normalSpeed&&clip.after.normalSpeed,true);
    await delay(420);
    await assert.rejects(accept({...pair,'0-0-before':{...proof('before'),viewerMode:'silent'}}),/开启声音/);
    await assert.rejects(accept({...pair,'0-0-after':{...proof('after'),normalSpeed:false}}),/正常速度/);
    await assert.rejects(accept({'0-0-after':proof('after')}),/重新打开/);
    assert.equal((await accept(pair)).playback.length,2);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('同一成片重新出具审查要求后，旧播放器不能替新问题签收',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-review-change-'));
  const backend=new NativeComposition({root});
  try{
    const project=await backend.create({title:'挂牌',brief:'核对接缝'});
    const input={...project,run:'capture',window:0,from:0,to:.4};
    const range={from:0,to:.4,at:.2,viewerMode:'silent',focusHandoff:true,observation:'看左边挂牌'};
    const review={policy:qualityPolicy,capturePolicy,evidenceRun:'capture',verdict:'needs_playback',windows:[range],recordedAt:1};
    backend.readEvidence=async()=>({qualityReview:review});
    backend.renderReviewClip=async()=>({versionId:project.versionId,filename:'clip.mp4',checks:{decode:true,from:0,to:.4,fps:10,frames:4}});
    const {playbackToken}=await backend.openQualityPlayback(input);
    review.windows=[{...range,observation:'看右边接挂牌的人'}];
    await assert.rejects(backend.recordQualityPlayback({...input,verdict:'pass',note:'已看左边挂牌',
      playback:{token:playbackToken,ended:true,position:.4,duration:.4,ranges:[[0,.4]],viewerMode:'silent',normalSpeed:true}}),/重新打开/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('原生导出先取得字幕时序证据，过短参考值要求连续播放，明示下限直接返工', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',timeout:90000,
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-reading-gate-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  const tools=new Map();
  registerCompositionTools({root,backend,install:(name,desc,schema,fn)=>tools.set(name,fn),agents:{
    root:async()=>({agent:{id:'editor'},dispose:async()=>{}}),main:async()=>({session:'editor',value:{reason:'检查通过',issues:[]}})}});
  const text='请仔细核对订单',cue={text,start:.5,end:1};
  const book={width:320,height:180,fps:12,duration:2,audio:[],captionChecks:{minFontSize:12,cues:[cue]}};
  try{
    const first=await backend.create({title:'阅读',brief:'在画面确认订单'});
    let state=await backend.save({...first,summary:'排版',files:[
      {path:'composition.json',content:JSON.stringify(book)},
      {path:'index.html',content:'<!doctype html><style>body{background:#123;color:#fff;font:24px sans-serif}div{position:absolute;left:30px;top:50px}</style><div data-pixeloop-caption></div><script>window.pixeloopFrame=t=>document.querySelector("div").textContent=t>=.5&&t<1?"请仔细核对订单":"";</script>'}
    ]});
    await assert.rejects(backend.render({...state,audio:'silent'}),/字幕与声画时点/);
    const current=await backend.read(state);
    assert.ok(current.evidence.captionReview.timing.findings.some(f=>f.kind==='reading-window'&&f.level==='review'));
    const review=await tools.get('pixeloop_quality_review')(state);
    assert.equal(review.verdict,'needs_playback');
    assert.deepEqual(review.windows.map(w=>[w.from,w.to]),[[.5,1]]);
    await assert.rejects(backend.exportPreflight({...state,audio:'silent'}),/待连续播放/);
    book.captionChecks.cues[0]={...cue,minReadableSeconds:1};
    state=await backend.save({...state,summary:'要求完整显示一秒',files:[{path:'composition.json',content:JSON.stringify(book)}]});
    await assert.rejects(backend.render({...state,audio:'silent'}),/工程要求/);
    assert.equal((await tools.get('pixeloop_quality_review')(state)).issues[0].timingKind,'reading-window');
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('分段回看可乱序、留空和多次标记，未播放与已退回的片段不能算作通过',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-review-windows-'));
  const backend=new NativeComposition({root});
  try{
    const project=await backend.create({title:'四个片段',brief:'顺序可选'});
    const {mkdir,writeFile}=await import('node:fs/promises');
    const dir=backend.evidenceDir(project.projectId,project.versionId);
    await mkdir(dir,{recursive:true});
    const run='capture',windows=[0,1,2,3].map(from=>({from,to:from+.4,at:from+.2,observation:'看动作'}));
    const qualityReview={policy:qualityPolicy,capturePolicy,evidenceRun:run,verdict:'needs_playback',windows,recordedAt:1,issues:[]};
    const store=review=>writeFile(join(dir,'latest.json'),JSON.stringify({capturePolicy,run,qualityReview:review}));
    const read=()=>backend.readEvidence(project.projectId,project.versionId);
    const open=window=>backend.openQualityPlayback({...project,window,run,...windows[window]});
    backend.renderReviewClip=async(_id,versionId,from,to)=>({versionId,filename:'view.mp4',checks:{decode:true,from,to,fps:10,frames:4}});
    await store({...qualityReview,verdict:'revise'});
    await assert.rejects(open(0),/审看片段/);
    await store(qualityReview);
    const clips=await Promise.all(windows.map((_,i)=>open(i)));
    const proof=token=>({token,ended:true,position:.4,duration:.4,ranges:[[0,.4]]});
    const decide=(window,verdict,note,playback=proof(clips[window].playbackToken))=>
      backend.recordQualityPlayback({...project,run,window,verdict,playback,...(note!==undefined&&{note})});
    await delay(40);
    await assert.rejects(decide(0,'pass','',proof(clips[1].playbackToken)),/重新打开/);
    await assert.rejects(decide(1,'pass','',{...proof(clips[1].playbackToken),ended:false}),/从头到尾/);
    await assert.rejects(decide(1,'pass',123),/评论/);
    await assert.rejects(decide(1,'pass','a'.repeat(601)),/评论/);
    await assert.rejects(decide(1,'other',''),/保留或调整/);
    assert.equal((await read()).playbackReviews,undefined);
    assert.equal((await decide(2,'pass')).note,'');
    assert.deepEqual((await backend.read(project)).evidence.confirmedWindows,[null,null,true,null]);
    assert.ok(unresolvedPlayback(await read()));
    await assert.rejects(decide(2,'pass'),/重新打开/);
    const blank=await decide(1,'revise','  ');
    assert.equal(blank.note,'');
    assert.equal((await open(2)).checks.from,2);
    clips[1]=await open(1);
    clips[0]=await open(0);
    await delay(40);
    await assert.rejects(decide(1,'pass'),/已有选择/);
    await decide(0,'revise',' 稍慢一些 ');
    await decide(3,'pass','结尾保留');
    const evidence=await read();
    assert.equal(evidence.qualityReview.verdict,'revise');
    assert.deepEqual(evidence.qualityReview.issues.map(i=>i.from),[0,1]);
    assert.equal(evidence.qualityReview.issues[0].observation,'稍慢一些');
    assert.deepEqual((await backend.read(project)).evidence.confirmedWindows,[null,null,true,'结尾保留']);
    await store({...qualityReview,recordedAt:2});
    clips[1]=await open(1);
    await delay(40);
    await decide(1,'pass','   ');
    assert.deepEqual((await backend.read(project)).evidence.confirmedWindows,[null,true,null,null]);
    assert.ok(unresolvedPlayback(await read()));
    for(const i of [3,2,0])clips[i]=await open(i);
    await delay(40);
    for(const i of [3,2,0])await decide(i,'pass');
    assert.deepEqual((await backend.read(project)).evidence.confirmedWindows,[true,true,true,true]);
    assert.equal(unresolvedPlayback(await read()),false);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});
