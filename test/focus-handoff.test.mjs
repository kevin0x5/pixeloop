import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {handoffSheet} from '../runtime/continuity-trace.mjs';
import {focusHandoffs} from '../runtime/composition-focus.mjs';
import {directionTimes,validateDirection} from '../runtime/composition-direction.mjs';
import {normalizeShotPlan} from '../runtime/composition-production.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {qualityPolicy} from '../runtime/composition-direction.mjs';
import {capturePolicy} from '../runtime/composition-render.mjs';

const film={duration:4,fps:20};
const contract={before:'蓝色挂牌',after:'旅客身上的挂牌',guide:'挂牌上独特的缺角'};
const goals=[{id:'goal',intent:'跨镜辨认同一张挂牌'}];
const shot=id=>({id,frames:40,goalIds:['goal'],title:id,action:'取下挂牌',outcome:'放好',handoff:'保持',check:{frame:30,expect:'可见物件'}});
const outline=()=>normalizeShotPlan({...film,goals,shots:[{...shot('take'),focusHandoff:contract},shot('hold')]});
const settings={duration:4,from:1,to:3,goal:'观察交接',beats:[{at:2,intent:'交接'}],cuts:[]};

test('焦点交接仅在有意承接的镜头提问，明确计划优先，范围以帧和相邻镜头为界',()=>{
  assert.deepEqual(focusHandoffs(null,null,film),[]);
  const plan=outline(),[q]=focusHandoffs(plan,null,film);
  assert.deepEqual([q.from,q.at,q.to,q.shotId,q.nextShotId],[1.2,2,2.8,'take','hold']);
  assert.deepEqual(q.expected,contract);
  assert.deepEqual(q.sampleTimes,[1.2,1.95,2,2.35,2.75]);
  assert.ok(q.sampleTimes.every(t=>directionTimes(null,film,{outline:plan}).includes(t)));
  const [short]=focusHandoffs(plan,null,film,{from:1.9,to:2.2});
  assert.deepEqual([short.from,short.to],[1.9,2.2]);
  assert.deepEqual(focusHandoffs(plan,null,film,{from:2,to:3}),[]);
  assert.throws(()=>normalizeShotPlan({...film,goals,shots:[shot('one'),{...shot('last'),focusHandoff:contract}]}),/下一镜/);
  assert.throws(()=>validateDirection({...settings,cuts:[{at:2,intent:'旧物件',kind:'cut',focusHandoff:{before:'旧'}}]}),/承接线索/);
  const direction=validateDirection({...settings,cuts:[{kind:'carry',at:2,intent:'红点引向地图',subject:'pin'}]});
  assert.deepEqual(focusHandoffs(null,direction,film)[0].expected,{intent:'红点引向地图'});
  assert.deepEqual(focusHandoffs(plan,direction,film)[0].expected,contract);
  const scenePlan={scenes:[{id:'a',title:'选路线',startFrame:0,endFrame:40,objects:[]},
    {id:'b',title:'到达',startFrame:40,endFrame:80,link:{type:'match',carry:['p']},objects:[{id:'p',label:'苹果'}]}]};
  assert.match(focusHandoffs(null,null,{...film,scenePlan})[0].expected.guide,/苹果/);
});

function setup(mode,beforeReview){
  const plan=outline();
  plan.review={verdict:'proceed'};
  const [q]=focusHandoffs(plan,null,film);
  const samples=q.sampleTimes.map(time=>({time,text:[],image:'frame'+time}));
  const evidence={samples,issues:[],duration:4,run:'same-take'};
  const candidate={subjects:[],duration:4,focusHandoffs:[q]};
  const current={requirements:'看清挂牌的交接',shotPlan:plan,evidence};
  const tools=new Map();
  let sessions=0,record;
  const backend={
    read:async()=>current,same(){},qualitySignals:async()=>({evidence,candidate}),startProductionActivity:()=>()=>{},
    reviewSheet:async data=>({imagePath:'rendered',columns:3,frames:data.samples.map(s=>s.time)}),
    readFilmEvidence:async()=>evidence,wholeFilmEvidence:async()=>evidence,evidenceImage:(_p,_v,path)=>path,
    inspect:async()=>evidence,
    recordVerify:async(_,result)=>evidence.verify={...result,evidenceRun:evidence.run},
    recordQualityReview:async(_,result)=>{
      record={...result,policy:qualityPolicy,capturePolicy,evidenceRun:evidence.run};
      current.evidence.qualityReview=record;
      return record;
    },
    readEvidenceRun:async()=>evidence,preview:async()=>({}),recordPrototype:async(_,__,r)=>r,
    prototypeTrials:async()=>['one','two'].map((id,i)=>({id,versionId:id,fingerprint:String(i),clock:[320,180,4,20],focusHandoffs:[q]})),
    prototypeComparison:()=>null,selectPrototype:async(_,__,___,choice)=>choice,
    repairs:{plan:async(_,data)=>data}
  };
  registerCompositionTools({backend,install:(name,_description,_schema,fn)=>tools.set(name,fn),
    canAttachEvidence:async()=>mode!=='missing',attachEvidence:async()=>({evidenceImage:'pixels'}),
    agents:{root:async()=>({agent:{id:'independent-'+(++sessions)},dispose:async()=>{}}),main:async(agent,prompt)=>{
      await beforeReview?.();
      const packet=JSON.parse(prompt.split('\n').at(-1));
      if(packet.spoken){
        if(mode==='factual'&&packet.readouts?.[0]?.reset)return {session:agent.id,value:{
          verdict:'fail',targets:[{at:1.5,reason:'同一测点的读数与原稿冲突'}],reason:'核对原稿发现冲突'}};
        return {session:agent.id,value:{verdict:'pass',targets:[],reason:'文案一致'}};
      }
      if(Array.isArray(packet)){
        assert.doesNotMatch(prompt,/缺角|挂牌|旅客|蓝色|take|hold/);
        return {session:agent.id,value:{observations:packet.map(p=>({id:p.id,before:'左边有标签',after:mode==='wrong'?'视线落在屋顶':'右边的标签',
          guide:'看见对应的外轮廓',recognizedAt:p.cut+(mode==='late'?.4:0),basis:mode==='lost'?'lost':'visible'}))}};
      }
      const bundle=packet.focus??packet.audience;
      assert.deepEqual(bundle.questions[0].expected,contract);
      const audience=bundle.questions.map(q=>({id:q.id,verdict:mode==='wrong'||mode==='factual'?'revise':'clear',reason:'比对前后焦点和可见标记'}));
      return {session:agent.id,value:{verdict:'select',winner:'A',assessments:[{candidate:'A',at:2,observation:'左'},
        {candidate:'B',at:2,observation:'右'}],reason:'核对完成',prototypeIssues:[],issues:[],audience}};
    }}});
  return {q,evidence,candidate,current,backend,call:(name,signal)=>tools.get('pixeloop_'+name)({projectId:'p',versionId:'v',revision:'r'},
    {agent:{id:'author'},signal}),get record(){return record;},get sessions(){return sessions;}};
}

test('画面已退回时提前核对异常读数，一次列出两类修订，重复请求沿用结论',async()=>{
  const h=setup('factual');
  h.candidate.readouts=h.evidence.readouts=[{from:1,at:1.5,was:35,now:0,unit:'V',reset:true}];
  const review=await h.call('quality_review');
  assert.equal(review.verdict,'revise');
  assert.equal(review.verify,'fail');
  assert.match(review.issues[0].observation,/读数与原稿/);
  assert.ok(review.issues.some(issue=>issue.dimension==='transition'));
  const count=h.sessions;
  await h.call('quality_review');
  assert.equal(h.sessions,count);
});

test('在制镜头只自测，全部就绪后首次整片自测自动审画面和文案，重看沿用结果',async()=>{
  const h=setup('good');
  h.current.shotPlan.authored=['take'];
  assert.equal((await h.call('inspect_editable')).productionReview,undefined);
  assert.equal(h.sessions,0);
  h.current.shotPlan.authored.push('hold');
  const result=await h.call('inspect_editable');
  assert.equal(result.productionReview.verdict,'needs_playback');
  assert.equal(result.productionReview.verify,'pass');
  assert.equal(result.verify.evidenceRun,result.qualityReview.evidenceRun);
  assert.equal(h.sessions,3);
  assert.deepEqual((await h.call('inspect_editable')).productionReview,result.productionReview);
  assert.equal(h.sessions,3);
});

test('同版本整片审片合并在途请求，取消一个请求不取消另一位的审片',async()=>{
  const started=Promise.withResolvers(),resume=Promise.withResolvers();
  const h=setup('good',async()=>{started.resolve();await resume.promise;});
  const controller=new AbortController();
  const cancelled=h.call('quality_review',controller.signal);
  const cancellation=assert.rejects(cancelled,{name:'AbortError'});
  const other=h.call('quality_review');
  await started.promise;
  controller.abort();
  resume.resolve();
  await cancellation;
  const received=await other;
  assert.equal(received.verdict,'needs_playback');
  assert.equal(received.verify,'pass');
  assert.equal(h.sessions,3);
  assert.equal((await h.call('quality_review')).reviewer,received.reviewer);
  assert.equal(h.sessions,3);
});

test('整片用独立无答案图组判读；缺图和跟丢都需要有界静音回放，返工锁定画面与切点',async()=>{
  for(const [mode,expected] of [['good','needs_playback'],['wrong','revise'],['lost','needs_playback'],['missing','needs_playback']]){
    const h=setup(mode),review=await h.call('quality_review');
    assert.equal(review.verdict,expected);
    if(mode==='wrong'){
      assert.equal(review.issues[0].nextShotId,'hold');
      const plan=await h.call('plan_repair');
      assert.deepEqual([plan.findings[0].channel,plan.findings[0].observe,plan.findings[0].from,plan.findings[0].to],['picture','playback',1.2,2.8]);
      assert.equal(plan.findings[0].viewerMode,'silent');
    }else if(expected==='needs_playback')assert.deepEqual([review.windows[0].from,review.windows[0].to,review.windows[0].viewerMode],[1.2,2.8,'silent']);
  }
});

test('关键镜头单原型和多拍法选定前均检查盲看结果',async()=>{
  for(const [mode,expected] of [['good','needs_playback'],['wrong','revise'],['lost','needs_playback']]){
    const h=setup(mode);
    h.current.direction={...settings,prototype:{versionId:'v',verdict:'tested',candidate:h.candidate}};
    const verify=await h.call('verify_prototype');
    assert.equal(verify.verdict,expected);
    assert.deepEqual(verify.requiredPlaybackModes,['silent']);
    h.current.direction.alternatives=[{id:'one'},{id:'two'}];
    const selection=await h.call('select_prototype');
    assert.equal(selection.verdict,expected);
    assert.equal(selection.winner,null);
    if(mode==='wrong')assert.deepEqual(selection.blockedCandidates,['one','two']);
  }
});

test('切镜与旁白词位同时被要求时，原型独审生成两种必看的播放方式',async()=>{
  const h=setup('good');
  h.candidate.captions={timing:{findings:[{level:'review',kind:'spoken-anchor',index:0,from:1.8,to:2.2,
    observation:'听到挂牌时能看清缺角'}]}};
  h.current.direction={...settings,prototype:{versionId:'v',verdict:'tested',candidate:h.candidate}};
  const verified=await h.call('verify_prototype');
  assert.equal(verified.verdict,'needs_playback');
  assert.deepEqual(verified.requiredPlaybackModes,['silent','sound']);
});

test('完整逐帧衔接必须有独立的及时辨认和审片结论，听觉或证据不足保留回看',async()=>{
  for(const mode of ['good','late','lost','sound','gap','wrong']){
    const h=setup(mode);
    h.current.direction={...settings,alternatives:[{id:'one'},{id:'two'}]};
    const trials=await h.backend.prototypeTrials();
    h.backend.prototypeTrials=async()=>trials.map(t=>({...t,requiredPlaybackModes:mode==='sound'?['sound','silent']:['silent']}));
    h.backend.focusReviewSheet=async()=>({imagePath:'checked',columns:6,sequence:{fps:20,count:32,digest:'a'.repeat(64)},
      frames:Array.from({length:32},(_,i)=>(24+i+(i===3&&mode==='gap'?1:0))/20)});
    const choice=await h.call('select_prototype');
    if(mode==='good'){
      assert.equal(choice.winner,'one');
      assert.ok(choice.focusHandoffs.every(q=>q.verdict==='clear'&&q.sequence.count===32));
    }else{
      assert.equal(choice.winner,null,mode);
      assert.equal(choice.verdict,mode==='wrong'?'revise':'needs_playback',mode);
    }
  }
});

test('连续接缝图保留每一帧，单帧闪黑不能自动放行',{skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const root=await mkdtemp(join(tmpdir(),'focus-sequence-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const question={from:1,to:2,at:1.5};
  for(const flash of [false,true]){
    const path=join(root,'clip-'+flash+'.mp4');
    execFileSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','testsrc2=duration=1:size=320x180:rate=12',
      ...(flash?['-vf','drawbox=color=black:t=fill:enable=eq(n\\,6)']:[]),'-c:v','libx264',path]);
    const clip={path,checks:{frames:12,width:320,height:180,fps:12,decode:true}};
    const sheet=await handoffSheet({clip,question,ffmpeg:'ffmpeg'});
    if(flash)assert.equal(sheet,undefined);
    else{
      assert.equal(sheet.sequence.count,12);
      assert.deepEqual(sheet.frames,Array.from({length:12},(_,i)=>(i+12)/12));
      assert.match(sheet.sequence.digest,/^[a-f0-9]{64}$/);
    }
  }
});

test('全帧独立盲看确认焦点时允许导出，缺帧或慢辨认仍需原速复核',async()=>{
  const {verifiedHandoff}=await import('../runtime/composition-focus.mjs');
  const [q]=focusHandoffs(outline(),null,film);
  const row={...q,...contract,reason:'同一处缺角',observer:'viewer',basis:'visible',recognizedAt:q.at+.05,
    verdict:'clear',sequence:{fps:20,count:32,digest:'f'.repeat(64)}};
  const review={reviewer:'editor',evidenceRun:'proof',audience:[row]};
  assert.ok(verifiedHandoff(q,review,{},20));
  for(const change of [{verdict:'revise'},{observer:'editor'},{sequence:{...row.sequence,count:31}},
    {recognizedAt:q.at+.25},{basis:'uncertain'},{guide:''}]){
    assert.ok(!verifiedHandoff(q,{...review,audience:[{...row,...change}]},{},20));
  }
  review.audience=[{...row,verdict:'playback'}];
  review.windows=[{focusHandoff:true,at:q.at,viewerMode:'silent'}];
  assert.ok(!verifiedHandoff(q,review,{},20));
  const playbackReviews=[{window:0,evidenceRun:'proof',verdict:'pass',played:{normalSpeed:true,viewerMode:'silent'}}];
  assert.ok(verifiedHandoff(q,review,{playbackReviews},20));
});
