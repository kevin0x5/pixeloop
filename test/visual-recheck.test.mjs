import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compileStoryboard} from '../runtime/action-director.mjs';
import {shotPlanReviewView} from '../runtime/composition-production.mjs';
import {storyClock,focusFrame,stageFiles,checkStageClock} from '../runtime/story-stage.mjs';
import {surfaceTrace,traceNote} from '../runtime/visual-trace.mjs';
import {revealBounds,detailCrop} from '../runtime/composition-compare.mjs';
import {focusReadings} from '../runtime/composition-taste.mjs';
import {traceLandmarks,persistence,movementProof,alignedEdges,edgeTravel} from '../runtime/continuity-trace.mjs';
import {audiencePlaybackWindows,stageViewerVersion} from '../runtime/composition-audience.mjs';
import {canRecheckActions,recheckActions,adjudicateAction,groupReviewWindows} from '../runtime/action-recheck.mjs';

const staging={scale:'detail',focus:'滑块的缺口',anchor:'固定边缘',contrast:'亮轮廓与哑光表面'};
const shot={title:'移动',weight:1,action:'滑块移动',outcome:'缺口露出',handoff:'滑块停住',risk:2,check:'能看清缺口',staging,
  performance:{subject:'滑块',cause:'牵引',id:'part',motion:'move',before:.08,peak:.61,result:1}};
const format={width:1280,height:720,duration:6,fps:30};

test('微小位移使用同一放大范围，取景不会超界，匹配不足时不猜测焦点',()=>{
  const region=[.2,.2,.6,.6],shift={anchor:[.5,.5],dx:0,dy:-6,support:13,matched:14};
  for(const aspect of [16/9,9/16,1,4/3]){
    const [x,y,w,h]=detailCrop(region,shift,aspect);
    assert.ok(x>=.2&&y>=.2&&x+w<=.8&&y+h<=.8&&w<.2&&h<.2);
    assert.equal(x+w/2,.5);assert.equal(y+h/2,.5);
  }
  for(const bad of [{support:5},{matched:44},{dy:0},{dy:40},{anchor:[0,0]}])
    assert.equal(detailCrop(region,{...shift,...bad},9/16),undefined);
});

test('自动分配给关键动作和落幅留帧，显式节拍不被重排，视觉焦点跨分镜复核保留',()=>{
  const draft={goal:'对齐缺口',shots:[{...shot,weight:200},shot]};
  const raw=compileStoryboard(draft,format,{rehearse:false});
  const plan=compileStoryboard(draft,format,{rehearse:false,balance:true});
  const final=plan.shots[1],c=final.actionContract;
  assert.equal(raw.shots[1].actionContract.resultFrame,raw.shots[1].frames-1);
  assert.equal(final.endFrame,180);
  assert.ok(final.frames>=30&&c.resultFrame<final.frames-1);
  assert.deepEqual(shotPlanReviewView(plan)[1].staging,staging);
  const cues=plan.shots.map(({actionContract:a})=>[a.beforeFrame,a.actionFrame,a.resultFrame]);
  for(const i of [2,0,1]){
    const time=(final.startFrame+cues[1][i])/plan.fps;
    const beat=storyClock(plan.shots,plan.fps,time,cues).p.beat();
    assert.ok(Math.abs(beat.progress-i*.5)<1e-8);
    assert.equal(beat.at,(final.startFrame+c.actionFrame)/plan.fps);
  }
  const [html]=stageFiles({...plan,review:{verdict:'proceed'}},format,'void 0');
  checkStageClock(html.content,plan);
  final.actionContract.actionFrame++;
  assert.throws(()=>checkStageClock(html.content,plan),/时点/);
});

test('局部取景保留整体边界和参照，小尺寸审美信号只定位不判返工',()=>{
  for(const box of [[0,0,50,50],[290,160,30,20],[70,50,88,34],[0,0,320,180]]){
    const {x,y,scale}=focusFrame(320,180,box,3);
    assert.ok(x<=0&&y<=0&&x+320*scale>=320&&y+180*scale>=180);
    assert.ok(x+box[0]*scale>=0&&x+(box[0]+box[2])*scale<=320);
    assert.ok(y+box[1]*scale>=0&&y+(box[1]+box[3])*scale<=180);
  }
  assert.throws(()=>focusFrame(100,100,[0,0,0,5],2),/取景/);
  const info=focusReadings({...format,subjects:[{check:'action',at:.5,shotId:'s',stage:1,boxes:[[.2,.2,.02,.02]]}],
    frames:[],shots:[{id:'s',endFrame:24}]});
  assert.deepEqual(info[0].flags,['小屏细节']);
  assert.equal(info[0].verdict,undefined);
});

test('无纹理开合与纵向覆盖分开测量，倒放反向，闪烁、切换、静止不给方向',()=>{
  const make=(n,vertical=false)=>{
    const buf=new Uint8Array(80*60).fill(200);
    for(let j=0;j<60;j++)for(let i=0;i<80;i++){
      if(vertical?j>=50-n&&j<50&&i>20&&i<60:Math.abs(i-40)<n&&j>=10&&j<50)buf[j*80+i]=15;
    }
    return buf;
  };
  const measure=frames=>surfaceTrace(frames,80,60,revealBounds(frames[0],frames.at(-1),80,60));
  const ns=[0,3,6,9,12,15,18,21,24];
  const frames=ns.map(n=>make(n));
  assert.match(traceNote(measure(frames)),/左右两边向外/);
  assert.match(traceNote(measure([...frames].reverse())),/左右两边向内/);
  assert.match(traceNote(measure(ns.map(n=>make(n,true)))),/上边缘向外扩展（向上）/);
  for(const sequence of [[0,0,0,0,0],[0,0,24,24,24],[0,24,0,24,0],[0,24,0,24,24]]){
    assert.equal(measure(sequence.map(n=>make(n))),undefined);
  }
});

test('连续色块保留通过轨迹，单帧消失、同色歧义、来回假修均不能证明抵达',()=>{
  const paint=(x,duplicate=false)=>{
    const f=new Uint8Array(320*180*3);
    function square(left,y,color){
      for(let j=0;j<10;j++)for(let i=0;i<10;i++)f.set(color,((y+j)*320+left+i)*3);
    }
    square(16,16,[0,0,255]);
    if(x!=null)square(x,80,[255,0,30]);
    if(duplicate)square(x+11,80,[255,0,30]);
    return f;
  };
  const frames=Array.from({length:21},(_,i)=>paint(98+4*i));
  const landmark=traceLandmarks(frames,4);
  assert.equal(landmark.fixed,1);
  const trace={landmark,at:4,frames:21,fps:30,change:{box:[.44,.4,.50,.54],stable:5}};
  assert.match(movementProof(trace),/完整通过/);
  for(const bad of [paint(null),paint(134,true),paint(230)])assert.equal(traceLandmarks(frames.with(10,bad),4),undefined);
  const change=values=>persistence(values.map(v=>new Uint8Array(320*180*3).fill(v)),[.4,.45,.6,.65],1);
  assert.equal(change([0,0,30,120,255,255,255]).stable,3);
  assert.equal(change([0,240,0,240,240]).retrace,1);
  assert.equal(change([0,0,240,240,0]),undefined);
});

test('两处边界要在同一坐标系中逐帧靠近并稳定，跳切、遮挡、倒退和整屏平移都不能证明已对齐',()=>{
  function frame(level,reference=94,axis='y'){
    const f=new Uint8Array(320*180*3).fill(220);
    for(let x=0;x<320;x++)for(let y=0;y<180;y++){
      const [i,j]=axis==='y'?[x,y]:[y,x];
      if(j>=(i>=45&&i<105?level:i>=135&&i<170?reference:330))f.set([12,120,140],(y*320+x)*3);
    }
    return f;
  }
  const good=[100,99,98,97,96,95,94,94,94];
  for(const axis of ['x','y']){
    const frames=good.map(n=>frame(n,94,axis));
    const ends=(a,b,d=-6)=>alignedEdges(a,b,axis==='y'?[.1,.25,.28,.55]:[.2,.2,.3,.47],axis,d);
    const pair=ends(frames[0],frames.at(-1));
    const proof=edgeTravel(frames,pair);
    assert.deepEqual(proof.levels,[[100,94],[98,94],[96,94],[94,94],[94,94]]);
    assert.equal(proof.held,4);
    assert.equal(proof.support,undefined);
    assert.match(movementProof({edges:proof}),/最后连续 4 帧/);
    assert.equal(ends(frame(100,84,axis),frame(94,84,axis)),undefined);
    assert.equal(ends(frames[0],frames.at(-1),6),undefined);
    for(const sample of [frame(100,94,axis),frame(94,89,axis),frame(180,94,axis)])
      assert.equal(edgeTravel(frames.with(5,sample),pair),undefined);
    assert.equal(edgeTravel([100,100,94,94,94].map(n=>frame(n,94,axis)),pair),undefined);
  }
});

const q={id:'x',shotId:'shot2',mode:'action',at:1,from:0,to:2.1,phaseTimes:[0,1,2],
  question:'发生什么',expected:{action:'期望只发给裁定者'}};
function report(verdict='revise'){
  const first={...q,verdict,observer:'oldviewer',answer:'上次的猜测',proof:{legibleContext:true,stageFramesDiffer:true}};
  return {stageViewer:4,verdict:verdict==='revise'?'revise':'needs_playback',reviewer:'firstEditor',candidate:{stageMotion:[{}]},
    shotPlanId:'plan',evidenceRun:'run',audience:[first,{id:'ok',mode:'action',verdict:'clear',observer:'oldok'}],
    issues:verdict==='revise'?[{at:1,from:0,to:2.1,action:'revise',shotId:q.shotId,dimension:'composition',observation:first.answer}]:[],
    windows:verdict==='playback'?audiencePlaybackWindows(q):[]};
}
const state={illustrated:true,shotPlan:{id:'plan'}};
test('仅升级同版本机器分歧，有人看过、硬失败、已升级、已通过都不会触发重判',()=>{
  const review=report();
  const ev={run:'run',qualityReview:review};
  assert.equal(canRecheckActions(state,ev),true);
  for(const extra of [{issues:[{}]},{run:'old'},{verify:{verdict:'fail'}},{artReview:{verdict:'pass'}},{playbackReviews:[{}]}])
    assert.ok(!canRecheckActions(state,{...ev,...extra}));
  for(const extra of [{stageViewer:stageViewerVersion},{verdict:'ready_for_playback'},{shotPlanId:'old'},
    {issues:[...review.issues,{action:'revise',dimension:'sound'}]},{technicalIssues:[{}]}])
    assert.ok(!canRecheckActions(state,{...ev,qualityReview:{...review,...extra}}));
});

test('仅因旧图混入了后镜才允许补看，新图、确定的退回和无关待播不会重复消耗',()=>{
  const review=report('playback');
  const disputed=review.audience[0];
  disputed.proof.surround={following:[2.3]};
  disputed.recheck={protocol:9};
  const eligible=()=>canRecheckActions(state,{run:'run',qualityReview:review});
  assert.equal(eligible(),true);
  disputed.proof.surround.order='rows';
  assert.equal(eligible(),false);
  delete disputed.proof.surround.order;
  disputed.recheck.protocol=stageViewerVersion;
  assert.equal(eligible(),false);
  disputed.recheck.protocol=9;
  disputed.verdict='revise';
  assert.equal(eligible(),false);
  disputed.verdict='playback';
  disputed.proof.surround.following=[];
  assert.equal(eligible(),false);
});

test('观众所见与实际结果要分别成立，单项命中、冲突或缺失不构成通过或返工依据',()=>{
  for(const viewer of ['supported','contradicted','uncertain'])for(const result of ['supported','contradicted','uncertain']){
    const actual=adjudicateAction({viewer,result,verdict:'clear'});
    assert.equal(actual,viewer===result?({supported:'clear',contradicted:'revise',uncertain:'playback'})[viewer]:'playback');
  }
  assert.equal(adjudicateAction({viewer:'supported'}),undefined);
  assert.equal(adjudicateAction({result:'supported',viewer:'clear'}),undefined);
});

test('同机位的完整静音片段只播一次，保留两项问题，不合并音画时序、交接或仅部分重叠的片段',()=>{
  const review=report('playback');
  review.stageViewer=stageViewerVersion;
  review.taste=[{id:'layout',kind:'layout-repeat',verdict:'watch',question:'机位是否合适',shots:['a',q.shotId,'c'],from:0,to:3}];
  const layout={from:0,to:3,at:1,taste:{kind:'layout-repeat'},tasteId:'layout',viewerMode:'silent',observation:'同一机位'};
  review.windows.unshift(layout);
  const grouped=groupReviewWindows(review);
  assert.equal(grouped.windows.length,1);
  assert.equal(grouped.windows[0].to,3);
  assert.equal(grouped.windows[0].actionCheck.to,q.to);
  assert.equal(grouped.windows[0].layoutQuestion,'同一机位');
  assert.equal(groupReviewWindows(grouped),grouped);
  assert.equal(review.windows.length,2);
  for(const extra of [{to:1.9},{viewerMode:'sound'},{focusHandoff:true},{timingKeys:['sync']},{tasteId:'else'}]){
    const other={...review,windows:[{...layout,...extra},review.windows[1]]};
    assert.equal(groupReviewWindows(other),other);
  }
});
async function runCheck({verdict='clear',first='revise',axis='x',missing=false,conflict=false,duplicate=false,interrupt=false,quota=false,uncertain=false}={}){
  const review=report(first);
  const preserved={from:0,to:2.1,at:1,viewerMode:'sound',timingKeys:['guard'],observation:q.question,shotId:q.shotId};
  review.windows.push(preserved);
  const sheet={digest:'d',frames:[0,.5,1,1.5,2],columns:5,proof:{region:[0,0,.4,.4],legibleContext:true,raster:true,
    stageFramesDiffer:true,strip:'d',sampleTimes:[0,.5,1,1.5,2],surface:{axis:'x',rows:[null,[3,6],[1,9]],widths:[0,4,9]}}};
  let calls=0,disposed=0;
  const result=await recheckActions({review,brief:'简报保密',questions:[q],evidence:{stageMotion:[{}]},signal:AbortSignal.timeout(2000),
    attach:async tasks=>(await Promise.all(tasks.map(async([kind,load])=>{
      const file=await load();return file&&{kind,...file,attachment:{}};
    }))).filter(Boolean),backend:{actionReviewSheet:async(_e,_times,_signal,{dense})=>dense?sheet:null},
    agents:{root:async()=>({agent:{id:'agent'+(++calls)},dispose:async()=>{disposed++;}}),
      main:async(agent,prompt)=>{
        assert.doesNotMatch(prompt,/上次的猜测/);
        if(calls===1){
          assert.doesNotMatch(prompt,/期望只发给裁定者|简报保密/);
          if(quota)throw new Error('模型额度不足');
          return {session:agent.id,value:{answers:[{id:q.id,noReadableText:true,basis:'action',answer:'看见间距变化',
            stages:[1,3,5].map(frame=>({frame,seen:'格'+frame}))}]}};
        }
        assert.match(prompt,/期望只发给裁定者/);
        assert.match(prompt,/简报保密/);
        if(interrupt)throw new Error('模型请求失败');
        const viewer=verdict==='clear'?'supported':'contradicted';
        const row={id:q.id,viewer,result:uncertain?'uncertain':viewer,reason:uncertain?'接触点被遮挡':'变化有迹可循',axis,evidence:missing?'':'锚点未动，暗区变宽'};
        return {session:conflict?'agent1':agent.id,value:{answers:duplicate?[row,row]:[row]}};
      }}});
  assert.equal(calls,quota?1:2);assert.equal(disposed,calls);
  assert.equal(result.audience[1],review.audience[1]);
  assert.ok(result.windows.includes(preserved));
  assert.equal(result.stageViewer,stageViewerVersion);
  return result;
}
test('额外证据仅解决对应疑点，同段声音和时间门禁独立保留',async()=>{
  const result=await runCheck();
  assert.equal(result.verdict,'needs_playback');
  assert.equal(result.windows.length,1);
  assert.equal(result.audience[0].verdict,'clear');
  assert.equal(result.issues.length,0);
  assert.equal(result.audience[0].recheck.first.verdict,'revise');
  assert.equal((await runCheck({verdict:'revise'})).verdict,'revise');
  assert.equal((await runCheck({verdict:'revise',first:'playback'})).audience[0].verdict,'playback');
  await assert.rejects(runCheck({conflict:true}),/独立会话/);
});
test('方向冲突、缺少观察、重复裁定、审查中断，均保留待确认片段',async()=>{
  for(const args of [{axis:'y'},{missing:true},{duplicate:true},{interrupt:true},{quota:true},{uncertain:true}]){
    const result=await runCheck(args);
    assert.equal(result.audience[0].verdict,'playback');
    if(args.uncertain){
      assert.equal(result.audience[0].recheck.verdict,'playback');
      assert.equal(result.audience[0].reason,'接触点被遮挡');
    }
    assert.equal(result.windows.length,2);
  }
});
