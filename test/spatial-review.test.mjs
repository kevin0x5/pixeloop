import {test} from 'node:test';
import assert from 'node:assert/strict';
import {measureSpatial,bindSpatial,transit,adjacentTrack} from '../runtime/spatial-motion.mjs';
import {spatialDecision,travelConstraint} from '../runtime/spatial-review.mjs';
import {canRecheckActions,mergeRecheck,groupReviewWindows} from '../runtime/action-recheck.mjs';
import {audiencePlaybackWindows,stageViewerVersion} from '../runtime/composition-audience.mjs';
import {fixedFraming} from '../runtime/continuity-trace.mjs';
import {checkFrameSeek,contourNoise} from '../runtime/composition-pixels.mjs';

const fps=20,at=12;
const q={id:'one',shotId:'first',mode:'action',question:'发生什么变化',phaseTimes:[0,.2,.6],at:.2,from:0,to:.65};
const stages=xs=>xs.map((x,stage)=>({shotId:q.shotId,stage,at:q.phaseTimes[stage],check:'action',boxes:[[x/320,.46,2/320,.1]]}));
const proof={region:[.25,.25,.5,.5],surface:{box:[67.2,37.8,111,87.2],axis:'x',change:'darker'}};
function rect(frame,x,y,w,h,colour){
  for(let i=x;i<x+w;i++)for(let j=y;j<y+h;j++)frame.set(colour,3*(j*320+i));
}
function picture(radius,x=99,y=90){
  const f=new Uint8Array(320*180*3).fill(217);
  rect(f,18,20,12,11,[20,30,205]);
  rect(f,144-radius,72,2*radius,36,[39,39,39]);
  rect(f,x-5,y-5,11,11,[208,28,33]);
  return f;
}
const frames=Array.from({length:39},(_,k)=>picture(Math.min(k*2,16),99+4*Math.max(0,k-at)));
function observe(data,points=stages([143,151,159]),p=proof,lead){
  const m=bindSpatial(measureSpatial(data,at,p,fps),points,q,lead);
  if(m?.kind!=='aperture')return m;
  const path=m.actor.approach?.path??m.actor.path;
  const frames=m.actor.approach?[0,8,17]:[23,30,36];
  const phaseTimes=frames.map(k=>k/fps);
  const adjacent={shotId:'partner',verdict:'clear',observer:'observer',mode:'action',basis:'action',proof:{stageFramesDiffer:true},phaseTimes};
  const subjects=frames.map((k,stage)=>({shotId:'partner',at:phaseTimes[stage],check:'action',stage,
    boxes:[[path[k][0]-.03,.45,.06,.1]]}));
  const link=adjacentTrack({...m,start:0,first:0},subjects,adjacent);
  return {...m,link:link&&{...link,expected:lead?'left':'right'}};
}
const view={id:q.id,noReadableText:true,recognisable:true,scene:'笼子',local:'双扇窗',reference:'红色方块',context:'金属外框'};
const goal={id:q.id,required:'apart_x',identified:true,complete:true,strictOrder:true,companionRequired:true,binding:'窗和红方块'};
const decide=(measure,g=goal,v=view)=>spatialDecision({measure:{...measure,digest:'test'},q},v,g);

test('左右开启后连续穿越，方向、主体身份、先后顺序和独立静物读图缺一不可',()=>{
  const m=observe(frames);
  assert.equal(m.kind,'aperture');
  assert.equal(m.actor.direction,'right');
  assert.ok(m.actor.enter>m.available);
  assert.equal(decide(m),'clear');
  for(const diff of [{required:'together_x'},{required:'apart_y'},{complete:false},{identified:false},{id:'wrong'}])
    assert.equal(decide(m,{...goal,...diff}),undefined);
  for(const diff of [{recognisable:false},{noReadableText:false},{local:''},{id:'wrong'}])
    assert.equal(decide(m,goal,{...view,...diff}),undefined);
  assert.equal(decide(observe(frames,stages([159,151,143]))),undefined);
  const mirror=frames.map((_,i)=>picture(Math.min(2*i,16),189-4*Math.max(0,i-at)));
  const reverse=observe(mirror);
  assert.ok(!decide(reverse));
  assert.equal(decide({...reverse,link:{...reverse.link,expected:'left'}}),'clear');
});

test('单帧替换、闪动、跳变、开后复位、错层绕行及中途消失都不能证明通行',()=>{
  const bad=[
    frames.map((_,k)=>picture(k===at?16:0)),
    frames.map((_,k)=>picture(k<6?0:16,99+4*Math.max(0,k-at))),
    frames.with(7,picture(0)),frames.with(at+1,picture(0)),
    frames.map((_,k)=>picture(Math.min(k*2,16),99+4*Math.max(0,k-at),124)),
    frames.with(24,picture(16,204)),frames.with(24,picture(16,144,130))
  ];
  for(const seq of bad)assert.notEqual(decide(observe(seq)),'clear');
  const path=Array.from({length:50},(_,i)=>({x:147,y:50+2*i,colour:2,n:90}));
  const box=[.4,.45,.5,.6];
  assert.equal(transit(path,'y',box,7).direction,'down');
  assert.ok(!transit(path,'y',box,19));
  assert.ok(!transit(path.with(22,{...path[22],x:90}),'y',box,7));
  assert.ok(!transit(path.with(22,path[18]),'y',box,7));
});

test('关闭需有关联主体进入后停留的独立轨迹，附近静止装饰不算',()=>{
  const data=frames.map((_,k)=>picture(Math.max(16-2*k,0)));
  const lead=Array.from({length:19},(_,k)=>picture(16,189-5*k));
  const p={...proof,surface:{...proof.surface,change:'lighter'}};
  const check=previous=>decide(observe(data,stages([159,151,143]),p,previous),{...goal,required:'together_x'});
  assert.equal(check(lead),'clear');
  assert.ok(!check());
  assert.ok(!check(lead.map(()=>picture(16))));
  assert.ok(!check(lead.with(7,picture(16,90))));
});
test('局部露出和邻近反应的先后顺序单独判定，严格先后不能用同时冒充',()=>{
  const p={region:[.25,.25,.5,.5],surface:{box:[67.2,37.8,111,87.2],axis:'y',change:'darker'},
    surround:{effect:{box:[210,101,228,125],change:'darker'}}};
  function build(onset){
    return Array.from({length:22},(_,k)=>{
      const f=picture(0);
      const d=Math.min(36,Math.max(0,k-2)*6);
      rect(f,128,108-d,32,d,[22,22,22]);
      if(k>=onset)rect(f,175,84,16,21,[55,55,55]);
      return f;
    });
  }
  const boxes=stages([136,136,136]).map((s,i)=>({...s,boxes:[[.4,.4-i*.04,.1,.2]]}));
  const testGoal={...goal,required:'front_up',side:'none'};
  assert.equal(decide(observe(build(6),boxes,p),testGoal),'clear');
  assert.ok(!decide(observe(build(1),boxes,p),testGoal));
  const same=observe(build(3),boxes,p);
  assert.ok(!decide(same,testGoal));
  assert.equal(decide(same,{...testGoal,strictOrder:false}),'clear');
  assert.ok(!decide(observe(build(99),boxes,p),testGoal));
});

test('已合并的旧版动作和构图拆开核对，保留声音、检查意见和真实人工记录',()=>{
  const row={...q,verdict:'playback',recheck:{protocol:10,unavailable:'readable_text'}};
  const layout={from:0,to:1,at:.4,taste:{kind:'layout-repeat'},tasteId:'crop',viewerMode:'silent',observation:'固定视角'};
  const sound={...layout,viewerMode:'sound',timingKeys:['sound']};
  const original=groupReviewWindows({stageViewer:stageViewerVersion,verdict:'needs_playback',evidenceRun:'r',
    shotPlanId:'id',reviewer:'r1',candidate:{stageMotion:[{}]},issues:[],audience:[row],
    windows:[layout,...audiencePlaybackWindows(row),sound],taste:[{id:'crop',kind:'layout-repeat',verdict:'watch',
      question:'能看清吗',shots:['prev',q.shotId,'next'],from:0,to:1}]});
  assert.equal(original.windows.length,2);
  const state={illustrated:true,shotPlan:{id:'id'}};
  const old={...original,stageViewer:10};
  const e={run:'r',qualityReview:old};
  assert.ok(canRecheckActions(state,e));
  assert.ok(!canRecheckActions(state,{...e,playbackReviews:[{}]}));
  assert.ok(!canRecheckActions(state,{...e,qualityReview:{...old,stageViewer:stageViewerVersion}}));
  const updated=mergeRecheck(old,new Map([[q.id,{...row,verdict:'clear'}]]));
  assert.equal(updated.verdict,'needs_playback');
  assert.equal(updated.windows.length,2);
  assert.ok(updated.windows.includes(sound));
  assert.equal(updated.windows[0].observation,layout.observation);
  assert.equal(updated.windows[0].actionCheck,undefined);
  assert.ok(!canRecheckActions(state,{...e,qualityReview:updated}));
});
test('相邻镜头的同一主体在三个时刻都被量到才能补充未指明的方位，不纠正明确的反向要求',()=>{
  const m={...observe(frames),start:0,first:0,link:undefined};
  const checkpoints=[23,30,36];
  const phaseTimes=checkpoints.map(k=>k/fps);
  const neighbour={shotId:'next',verdict:'clear',observer:'someone',proof:{stageFramesDiffer:true},
    phaseTimes,mode:'action',basis:'action',travel:'right'};
  const subjects=checkpoints.map((k,i)=>({shotId:'next',stage:i,check:'action',at:phaseTimes[i],
    boxes:[[m.actor.path[k][0]-.03,.45,.06,.1]]}));
  const link=adjacentTrack(m,subjects,neighbour);
  assert.equal(link.travel,'right');
  assert.equal(decide(m),undefined);
  assert.equal(decide({...m,link:{...link,expected:'right'}}),'clear');
  assert.equal(decide({...m,link:{...link,expected:'left'}}),undefined);
  assert.equal(travelConstraint({action:'由左向右滑过长廊'}),'right');
  assert.equal(travelConstraint({action:'不要向右移动'}),'ambiguous');
  assert.equal(travelConstraint({action:'先向右跑，再向左退'}),'ambiguous');
  assert.equal(travelConstraint({action:'左侧有一盏指示灯'}),undefined);
  assert.equal(travelConstraint({action:'It slides to the left'}),'left');
  for(const n of [{travel:'left'},{verdict:'playback'},{phaseTimes:[0,1,2]},{observer:null}])
    assert.ok(!adjacentTrack(m,subjects,{...neighbour,...n}));
  for(const rows of [subjects.slice(1),[...subjects,subjects[0]],subjects.with(1,{...subjects[1],boxes:[[0,0,.6,.7]]}),
    subjects.with(1,{...subjects[1],boxes:[[.4,.75,.11,.1]]})])assert.ok(!adjacentTrack(m,rows,neighbour));
});

test('微小对齐要有片内、片外两条独立边界，结果闪回或参照跟着移动时不得通过',()=>{
  const p={region:[.2,.25,.4,.5],shifts:[{from:1,to:3,dx:0,dy:-7,support:32,matched:34}]};
  const boxes=stages([100,100,100]).map((s,i)=>({...s,boxes:[[.25,[.55,.53,.525][i],.22,.01]]}));
  function sample(y,other=95){
    const f=new Uint8Array(320*180*3).fill(225);
    rect(f,12,27,15,15,[15,41,205]);
    rect(f,85,y,80,180-y,[11,123,150]);
    rect(f,220,other,60,180-other,[11,123,150]);
    return f;
  }
  const d=Array.from({length:19},(_,k)=>sample(100-Math.min(k,5)));
  const g={...goal,required:'alignment_up',companionRequired:false};
  const ok=observe(d,boxes,p);
  assert.equal(ok.kind,'alignment');
  assert.equal(decide(ok,g),'clear');
  assert.ok(!decide(ok,{...g,companionRequired:true}));
  assert.equal(decide(ok,{...g,required:'alignment_down'}),'opposite');
  for(const seq of [d.with(at+1,sample(100)),d.with(4,sample(91)),d.with(5,sample(95,88)),d.map((_,k)=>sample(k<6?100:95))])
    assert.ok(!decide(observe(seq,boxes,p),g));
});

test('物体和长边必须每帧同步，静止边、换主体、逆向升降不能靠相同终点通过',()=>{
  const p={region:[.2,.25,.4,.5],shifts:[{from:1,to:3,dx:0,dy:-16,support:32,matched:34}]};
  const boxes=stages([110,110,110]).map((s,i)=>({...s,boxes:[[.33,(85-[0,4,12][i])/180,.11,.09]]}));
  function sample(y,h){
    const f=new Uint8Array(320*180*3).fill(235);
    rect(f,12,27,15,15,[15,41,205]);
    rect(f,68,h,120,180-h,[40,40,40]);
    rect(f,119,y-5,11,11,[203,41,20]);
    return f;
  }
  const d=Array.from({length:22},(_,i)=>sample(92-i,101-i));
  const g={...goal,required:'parallel_up'};
  assert.equal(decide(observe(d,boxes,p),g),'clear');
  for(const seq of [d.with(5,sample(87,101)),d.with(6,sample(115,95)),d.map((_,i)=>sample(92-i,101))])
    assert.ok(!decide(observe(seq,boxes,p),g));
});
test('固定视角必须仍能分辨全景中的三个动作，复用同一动作、仅放大可见或没有共同参照都不通过',()=>{
  const top=[36,134,253],areas=top.map(x=>[x/320,.22,.18,.55]);
  function draw(x,w,base=true){
    const f=new Uint8Array(320*180*3).fill(220);
    if(base)for(let a=0;a<5;a++)rect(f,5+a*64,12,26,13,[30,40,50]);
    rect(f,x,69,w,22,[60,78,120]);
    return f;
  }
  const d=top.flatMap(x=>[0,12,24].map(w=>draw(x,w)));
  const result=fixedFraming(d,areas);
  assert.equal(result.changes.length,3);
  assert.ok(!fixedFraming([...d.slice(0,3),...d.slice(0,3),...d.slice(6)],[areas[0],areas[0],areas[2]]));
  assert.ok(!fixedFraming(d.with(4,d[5]),areas));
  assert.ok(!fixedFraming(d.with(5,draw(top[1],1)),areas));
  assert.ok(!fixedFraming(top.flatMap(x=>[0,12,24].map(w=>draw(x,w,false))),areas));
  assert.ok(!fixedFraming(d.with(4,new Uint8Array(320*180*3)),areas));
});
test('原尺寸复核只接受已有高反差边缘的稀疏色差，不放行新轮廓、移位和成片变化',()=>{
  const a=new Uint8Array(128*96*4).fill(240);
  for(let y=12;y<80;y++)for(let x=22;x<92;x++)a.set([22,25,30,240],(y*128+x)*4);
  const change=(x,y,d,length=1)=>{
    const b=a.slice();
    for(let j=0;j<length;j++)b[4*((y+j)*128+x)]+=d;
    return contourNoise(a,b,128,96);
  };
  assert.ok(change(22,41,24,2));
  assert.ok(!change(42,41,24));
  assert.ok(!change(22,41,47));
  assert.ok(!change(22,41,12,16));
  const shifted=a.slice();
  for(let y=12;y<80;y++)shifted.set([240,240,240,240],4*(y*128+22));
  assert.ok(!contourNoise(a,shifted,128,96));
});

test('缩略图判为微小差异时原尺寸只补测一次，高反差变化不能走边缘复核',async()=>{
  async function probe({contours=true,peak=31,contrast14=0}={}){
    const seq=['a','b','a','b','a','b','c','d'],scales=[];
    const page={reset:async()=>{},evaluate:async()=>{},call:async(method,args)=>{
      if(method==='Page.captureScreenshot'){scales.push(args.clip.scale);return {data:seq.shift()};}
      if(method==='Page.getFrameTree')return {frameTree:{frame:{id:'film'}}};
      if(method==='Page.createIsolatedWorld')return {executionContextId:1};
      const native=args.expression.includes('function contourNoise');
      return {result:{value:{pixels:native?2073600:230400,peak,above2:7,above8:4,above24:2,changed:12,contrast14,...(native&&{contours})}}};
    }};
    const check=await checkFrameSeek(page,{fps:24,width:1920,height:1080},1);
    return {check,scales};
  }
  const {check,scales}=await probe();
  assert.equal(check.classification,'edge_raster');
  assert.equal(check.consistent,true);
  assert.deepEqual(scales,[...Array(6).fill(1/3),1,1]);
  assert.equal((await probe({contours:false})).check.consistent,false);
  for(const bad of [{peak:95},{contrast14:1}]){
    const {check,scales}=await probe(bad);
    assert.equal(check.consistent,false);
    assert.equal(scales.length,6);
  }
});
