import {test} from 'node:test';
import {kitClientScript} from '../runtime/composition-kit.mjs';
import {scoreCues} from '../runtime/composition-score.mjs';
import {comparePerformances,viewDifference,actionProbes,performanceEvidence} from '../runtime/action-evidence.mjs';
import {frameBatches} from '../runtime/composition-quality.mjs';
import {readingFrames,readingSamples} from '../runtime/composition-captions.mjs';
import {shotHandoffs,shotPlanReviewView,cameraBeats} from '../runtime/composition-production.mjs';
import {directionTimes} from '../runtime/composition-direction.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {audienceDecisions,audienceQuestions} from '../runtime/composition-audience.mjs';
import {actionRig,actionCamera} from '../runtime/action-rig.mjs';
import {allocateFrames,compileStoryboard,preproductionPolicy,rehearsalDirection} from '../runtime/action-director.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools,singleSceneBrief} from '../runtime/composition-tools.mjs';
import {handleMcpRequest} from '../runtime/mcp.mjs';
import {readTimeline,renderComposition} from '../runtime/composition-render.mjs';

const brief='拍球落下后反弹，表现真实运动';
const hit={subject:'球',cause:'落到挡块',id:'ball',motion:'bounce',before:.08,peak:.5,result:.88};
const shot={title:'回弹',weight:1,action:'落到挡块后反弹',outcome:'离开挡块',handoff:'停在上方',risk:3,check:'球回到上方',performance:hit};
const draft={goal:'看到球回弹',shots:[shot]};
const format={duration:2,fps:12};

test('为需要读完的结果借帧，时长、动作顺序、接触和手工分配均保留',()=>{
  const readText='请在 08:30 前到达北门';
  const intro={...shot,weight:10,performance:undefined};
  const hero={...shot,weight:.1,readText,performance:{...hit,partner:'pad',contact:.42}};
  const shots=[intro,hero,intro];
  for(const fps of [12,24,25,30,60,120]){
    const fmt={duration:8,fps};
    const plan=compileStoryboard({...draft,shots},fmt,{balance:true,rehearse:false});
    const {check,actionContract:c,startFrame,endFrame}=plan.shots[1];
    assert.equal(plan.shots.at(-1).endFrame,8*fps);
    assert.ok(c.beforeFrame<c.contactFrame&&c.contactFrame<c.actionFrame&&c.actionFrame<c.resultFrame);
    assert.equal(c.resultFrame,check.frame);
    assert.ok(check.throughFrame-check.frame+1>=readingFrames(readText,fps));
    assert.equal(shotHandoffs(plan)[1].fromFrame,endFrame);
    const view=shotPlanReviewView(plan)[1];
    assert.equal(view.check.readText,readText);
    assert.equal(view.check.suggestEarlierBySeconds,undefined);
    assert.equal(cameraBeats(plan)[0].restFrom,view.check.atSeconds);
    assert.equal(cameraBeats(plan)[0].restUntil,endFrame/fps);
    const times=directionTimes(null,fmt,{outline:plan});
    assert.ok(times.includes((startFrame+check.frame)/fps)&&times.includes((endFrame-1)/fps));
    const manual=compileStoryboard({...draft,shots},fmt,{balance:false,rehearse:false});
    assert.deepEqual(manual.shots.map(s=>s.frames),allocateFrames(8*fps,shots));
    assert.ok(shotPlanReviewView(manual)[1].check.suggestEarlierBySeconds>0);
  }
});

test('很短的动作不合并关键帧，字样缺失只给出取证位置',()=>{
  const readText='8 点到达北门';
  const plan=compileStoryboard({...draft,shots:[{...shot,readText}]},{duration:3,fps:1},{balance:true,rehearse:false});
  assert.equal(plan.shots[0].actionContract.resultFrame,2);
  const held={startFrame:10,check:{frame:2,throughFrame:14,readText}};
  const samples=[{time:1,text:[]},{time:1.2,text:['８ 点','到达北门']},{time:1.8,text:[]},{time:2.4,text:[readText]}];
  assert.deepEqual(readingSamples(samples,held,10),{samples:3,domMatches:2,firstUnmatched:1.8,inspectAt:1.8});
  assert.equal(readingSamples(samples,{...held,check:{frame:2}},10),undefined);
});
const ref=({projectId,versionId,revision})=>({projectId,versionId,revision});
const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};

test('自动导演按动作风险选择区间，按帧分配片长，保留明确的文字及草稿意图',()=>{
  assert.equal(preproductionPolicy(brief,{mode:'fast'}),undefined);
  assert.equal(preproductionPolicy('文字为主，讲一讲运球和扣篮',{}),undefined);
  assert.equal(preproductionPolicy('两颗球先后击响各自的铃铛',{}).kind,'action');
  assert.equal(preproductionPolicy('折叠台灯从收起到展开，灯头照亮纸面，3D 动画',{}).kind,'spatial');
  for(const fps of [12,24,30,60,120]){
    const shots=[{...shot,weight:1.7,risk:0},shot,{...shot,weight:.4,risk:1}];
    assert.equal(allocateFrames(10*fps,shots).reduce((a,b)=>a+b),10*fps);
    const plan=compileStoryboard({...draft,shots},{duration:10,fps});
    const r=plan.prototypeRisk;
    assert.equal(r.shotId,'shot2');
    const key=plan.shots[1],c=key.actionContract;
    assert.ok(r.fromFrame<=key.startFrame+c.beforeFrame&&r.toFrame>key.startFrame+c.resultFrame);
    assert.ok(r.toFrame-r.fromFrame>=fps&&r.toFrame-r.fromFrame<=8*fps);
    const d=rehearsalDirection(plan,{kind:'spatial'});
    assert.equal(d.beats[1].at,(key.startFrame+c.actionFrame)/fps);
    assert.deepEqual(d.alternatives.map(a=>a.id),['master','orbit']);
  }
  assert.throws(()=>compileStoryboard({...draft,shots:[{...shot,performance:undefined}]},format),/关键动作/);
  assert.throws(()=>compileStoryboard(draft,{duration:30,fps:24}),/八秒/);
  assert.throws(()=>allocateFrames(2,[shot]),/片长/);
});

test('相同编号跨镜时保留动作主体与视线，换对象时按出镜线索验收',()=>{
  const a={...shot,risk:1,handoff:'前景向右滚出画面'};
  const b={...shot,performance:{...hit,before:0,peak:.22,result:.48}};
  const plan=compileStoryboard({...draft,shots:[a,b]},format);
  const cut=rehearsalDirection(plan,{}).cuts[0];
  assert.equal(cut.kind,'carry');
  assert.equal(cut.subject,'ball');
  assert.equal(cut.focusHandoff.guide,a.handoff);
  const focus={before:'球',after:'接球手',guide:'球滚向镜外伸过来的手'};
  const next=compileStoryboard({...draft,shots:[{...a,focusHandoff:focus},{...b,performance:{...b.performance,id:'hand'}}]},format);
  assert.deepEqual(rehearsalDirection(next,{}).cuts[0].focusHandoff,focus);
  assert.equal(rehearsalDirection(next,{}).cuts[0].kind,'cut');
});

test('挂接、脱手、抛物线与多次触地可倒序定位，变换机位不改变物体状态',()=>{
  const rig=actionRig({duration:4,gravity:800,tracks:{
    hand:{radius:12,keys:[{t:0,x:10,y:160},{t:1,x:150,y:180,z:10}]},
    ball:{radius:10,keys:[{t:0,attach:'hand',y:-22},{t:1,attach:'hand',y:-22,event:'release'},
      {t:2,x:300,y:360,mode:'flight',event:'impact'},{t:3.75,x:600,y:360,mode:'bounce',count:3,restitution:.5}]}
  }});
  assert.equal(rig.at(.5).ball.y,rig.at(.5).hand.y-22);
  assert.equal(rig.at(1.5).ball.y,159);
  assert.deepEqual(rig.events.map(e=>e.time),[1,2,3,3.5,3.75]);
  for(const e of rig.events.slice(1))assert.equal(rig.at(e.time).ball.y,360);
  assert.deepEqual(scoreCues(rig.cues(30),120).map(c=>c.frame),[30,60,90,105,113]);
  assert.throws(()=>rig.cues(0),/帧率/);
  const options={width:720,height:420,rig,subject:'ball',impact:2};
  const win={};
  Function('window',kitClientScript(720,420,null,'orbit'))(win);
  const drawn=[];
  win.pixeloopKit.actionStage({rig,subject:'ball',impact:2,draw:(state,t)=>drawn.push([t,state.bounds])});
  for(const t of [2,0,1.5]){
    win.pixeloopFrame(t);
    assert.deepEqual(win.pixeloopWorldAt(t),rig.at(t));
    assert.deepEqual(drawn.at(-1),[t,win.pixeloopSubjectBounds(t)]);
    assert.deepEqual(drawn.at(-1)[1],actionCamera({...options,take:'orbit'}).at(t).bounds);
  }
  const views=['master','follow','orbit'].map(take=>actionCamera({...options,take}));
  for(const t of [2,0,1.5,3.75,1.5]){
    const samples=views.map(v=>v.at(t));
    for(const sample of samples)assert.deepEqual(sample.world,rig.at(t));
    assert.notDeepEqual(samples[0].bounds.ball,samples[1].bounds.ball);
  }
  assert.throws(()=>actionRig({duration:1,tracks:{a:{radius:1,keys:[{t:0,attach:'a'}]}}}),/循环/);
});

test('动作约束核对落点次数、支撑滑动和三维接触，漏拍与穿透均退回',()=>{
  const tracks={
    ball:{radius:10,keys:[{t:0,x:0,y:20},{t:.2,x:0,y:120},{t:1,x:50,y:120,mode:'bounce',count:2}]},
    hand:{radius:10,keys:[{t:0,x:20,y:20},{t:.2,x:20,y:20,z:25}]},
    foot:{radius:10,keys:[{t:0,x:25,y:120},{t:.099,x:25,y:120},{t:.1,x:27,y:120},{t:.101,x:25,y:120}]}
  };
  const run=(...constraints)=>actionRig({duration:1,tracks,constraints});
  const floor={type:'floor',id:'ball',plane:130,count:3,from:0,to:1};
  const palm={type:'touch',id:'ball',other:'hand',at:0};
  const foot={type:'plant',id:'foot',from:0,to:.09};
  assert.doesNotThrow(()=>run(floor,palm,foot));
  assert.throws(()=>run({...floor,count:2}),/实际检测到 3 次/);
  assert.throws(()=>run({...floor,plane:125}),/穿过支撑面/);
  assert.throws(()=>run({...foot,to:.2}),/滑动/);
  assert.throws(()=>run({...palm,at:.2}),/没有碰到/);
  assert.throws(()=>run({...palm,id:'foot',at:.2}),/没有碰到/);
  tracks.hand.keys[0]={t:0,x:0,y:20,z:25};
  assert.throws(()=>run(palm),/没有碰到/);
  tracks.hand.keys[0]={t:0,x:19,y:20};
  assert.throws(()=>run(palm),/互相穿透/);
});

test('三维试拍按主体裁切后比较，单纯缩放或整体提亮不计作新视角',()=>{
  const encode=fn=>Buffer.from(Array.from({length:484},(_,i)=>fn(i%22,Math.floor(i/22)))).toString('base64');
  const face=encode(x=>x>15?190:45),light=encode(x=>x>15?230:85);
  const side=encode((x,y)=>x>6+y*.2?190:45);
  const take=(image,shift)=>({details:[image,image,image],performance:[{shotId:'s',world:'same',
    framing:[[shift,.25,.4,.4]],issues:[]}]});
  const pair=[take(face,.1),take(light,.2)];
  assert.ok(viewDifference(face,light)<.001);
  assert.throws(()=>comparePerformances(pair,'s',true),/侧面/);
  assert.doesNotThrow(()=>comparePerformances(pair,'s',false));
  assert.doesNotThrow(()=>comparePerformances([pair[0],take(side,.2)],'s',true));
  const front=Array(3).fill([0,0,1]);
  const angled=front.map((a,i)=>i===1?[.6,0,.8]:a);
  const models=[{...pair[0],axes:front},{...take(side,.2),axes:front}];
  assert.throws(()=>comparePerformances(models,'s',true),/朝向/);
  assert.doesNotThrow(()=>comparePerformances(models,'s',false));
  assert.doesNotThrow(()=>comparePerformances([models[0],{...models[1],axes:angled}],'s',true));
});

test('同样数量的重复样本不能补齐动作，一帧接触姿势也不能充当反弹',()=>{
  const plan=compileStoryboard(draft,format);
  const film={...format,width:320,height:180};
  const samples=actionProbes(plan,film);
  const actionPixels=[{shotId:'shot1',differences:[.2,.3]}];
  const run=subjects=>performanceEvidence(plan,film,{subjects,actionPixels})[0].issues;
  const subjects=samples.map(s=>({...s,inFrame:[1],boxes:[[.3,.4,.1,.1]],world:[0,1-Math.abs(s.at-1),0]}));
  assert.deepEqual(run([...subjects].reverse()),[]);
  assert.match(run([subjects[0],...subjects.slice(0,-1)])[0].reason,/取证不全/);
  assert.match(run(subjects.map(p=>({...p,world:[0,p.stage===1?1:0,0]})))[0].reason,/一帧/);
});

test('水平折返按指定的先后方向验收，旧分镜未指定时两种朝向均可',()=>{
  function inspect(reversal,sign,tracked){
    const plan=compileStoryboard({...draft,shots:[{...shot,performance:{...hit,motion:'turnX',reversal}}]},format,{rehearse:true});
    assert.equal(plan.shots[0].actionContract.track.reversal,reversal);
    const film={...format,width:320,height:180};
    const probes=actionProbes(plan,film);
    const t=probes.find(s=>s.stage===1).at;
    const subjects=probes.map(s=>{
      const x=.4+sign*Math.abs(s.at-t)*.2;
      return {...s,inFrame:[1],boxes:[[x,.4,.1,.1]],...(tracked&&{world:[x,0,0]})};
    });
    return performanceEvidence(plan,film,{subjects,actionPixels:[{shotId:'shot1',differences:[.2,.3]}]})[0].issues;
  }
  for(const tracked of [true,false])for(const sign of [1,-1]){
    const order=sign===1?'leftThenRight':'rightThenLeft';
    assert.deepEqual(inspect(order,sign,tracked),[]);
    assert.match(inspect(order,-sign,tracked)[0].reason,sign===1?/先左后右/:/先右后左/);
    assert.deepEqual(inspect(undefined,sign,tracked),[]);
  }
  assert.throws(()=>inspect('left',1,true),/leftThenRight/);
});

test('跟拍提前容纳接触双方，撞击期间稳住景别，跳播与正放一致',()=>{
  const rig=actionRig({duration:2,tracks:{
    ball:{radius:12,keys:[{t:0,x:65,y:128},{t:1,x:541,y:128},{t:2,x:172,y:128}]},
    hand:{radius:12,keys:[{t:0,x:565,y:128}]}
  }});
  for(const take of ['follow','orbit']){
    const opts={width:640,height:360,rig,take,subject:'ball',partner:'hand',impact:1};
    const camera=actionCamera(opts);
    const path=Array.from({length:121},(_,i)=>camera.at(i/60));
    assert.deepEqual(path[46].bounds,actionCamera(opts).at(46/60).bounds);
    assert.equal(path[56].zoom,path[64].zoom);
    for(const frame of path)for(const [x,y,w,h] of Object.values(frame.bounds)){
      assert.ok(x>=0&&x+w<=640&&y>=0&&y+h<=360);
    }
    assert.ok(path[15].zoom<1.55);
    assert.ok(path[0].zoom<path[60].zoom);
  }
});

test('跟拍停在离场前，机位固定后主体继续移动',()=>{
  const rig=actionRig({duration:2,tracks:{a:{radius:18,keys:[{t:0,x:100,y:140},{t:1,x:320,y:140},{t:2,x:990,y:140}]}}});
  const opts={width:640,height:360,rig,subject:'a',impact:1,holdAt:1};
  for(const take of ['follow','orbit']){
    const camera=actionCamera({...opts,take});
    const point={x:100,y:140,z:0};
    assert.deepEqual(camera.at(1).project(point),camera.at(2).project(point));
    assert.ok(camera.at(2).bounds.a[0]>640);
    assert.equal(camera.at(2).world.a.x,990);
  }
  assert.throws(()=>actionCamera({...opts,holdAt:-1}),/固定机位/);
  assert.throws(()=>allocateFrames(3,[{...shot,performance:{...hit,exitEdge:'left'}}]),/片长/);
});

async function studio(t,options={}){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-director-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  t.after(async()=>{await backend.close();await rm(root,{recursive:true,force:true});});
  const handlers=new Map(),calls=[];
  let serial=0;
  const agents={root:async()=>({agent:{id:'reader-'+(++serial)},dispose:async()=>{}}),
    main:async({id},prompt,schema,signal,pictures=[])=>{
      const input=JSON.parse(prompt.split('\n').at(-1));
      const send=value=>({session:id,value});
      if(prompt.includes('你是动作导演')){
        calls.push('plan');
        if(options.repeat||options.rejectOnce&&!input.correction)
          return send({...draft,shots:[{...shot,action:'用文字介绍'}]});
        return send(draft);
      }
      if(prompt.includes('独立分镜审查员')){
        calls.push('verify');
        return send({reason:'检查表演',issues:input.shots[0].action==='用文字介绍'?[{shotId:'shot1',
          briefQuote:'真实运动',planQuote:'用文字介绍',reason:'没有表演'}]:[]});
      }
      if(prompt.includes('静音观众')){
        calls.push('blind');
        assert.doesNotMatch(prompt,/回弹|落到挡块|ball|球|expected|shot1/);
        assert.equal(pictures.length,input.length);
        return send({answers:input.map(q=>({id:q.id,answer:'先下落再上升',basis:options.vague?'unclear':'action',
          noReadableText:true,stages:q.phaseTimes.map((at,i)=>({at,seen:['在上方','到最低点','向上'][i]}))}))});
      }
      if(prompt.includes('匿名试拍')){
        calls.push('select');
        assert.equal(input.audience.observations.length,2);
        assert.ok(pictures.length>=2);
        return send({verdict:'select',winner:'A',reason:'可见完整运动弧线',
          assessments:['A','B'].map(candidate=>({at:1,candidate,observation:'球在挡块上'})),
          audience:input.audience.questions.flatMap(q=>Array(options.duplicate?2:1).fill({id:q.id,verdict:options.rejectAction?'revise':'clear',reason:'方向对照'}))});
      }
      if(input.candidate){
        calls.push('film');
        return send({reason:'对照',issues:[],audience:(input.audience?.questions??[]).map(q=>({id:q.id,verdict:'clear',reason:'对照'}))});
      }
      if(options.single&&prompt.includes('只验收这份版本')){
        calls.push('facts');
        return send({verdict:'pass',reason:'符合',targets:[]});
      }
      throw new Error('unexpected call');
    }};
  registerCompositionTools({root,backend,agents,install:(id,_,schema,fn)=>handlers.set(id,fn),
    canAttachEvidence:async()=>!options.noPictures,attachEvidence:async path=>({evidenceImage:path})});
  const call=(name,input)=>handlers.get('pixeloop_'+name)(input,{agent:{id:'writer',session:{id:'director-test'}}});
  if(options.single)return {backend,call,calls};
  const start=options.inline?await call('create_editable',{title:'准备好的分镜',brief,...format,directorDraft:draft}):await call('create_creative',{title:'竖直反弹',kind:'film',brief,...format,withMusic:false});
  return {backend,call,calls,start};
}

test('制作前独立退回一次后重新编排，同版续作无重复调用，手动修改不会被覆盖',async t=>{
  const {backend,call,calls,start}=await studio(t,{rejectOnce:true});
  assert.equal(start.director.status,'prototype_test',JSON.stringify(start.director));
  assert.deepEqual(calls,['plan','verify','plan','verify']);
  const again=await call('direct',ref(start));
  assert.equal(again.risk.shotId,'shot1');
  assert.equal(again.format.fps,format.fps);
  assert.equal(again.planId,again.risk.shotPlanId);
  assert.match(again.next,/pixeloopWorldAt.*pixeloop_shoot/);
  assert.equal(calls.length,4);
  await assert.rejects(backend.exportPreflight({...ref(start),audio:'silent'}),/试拍/);
  const changed=await call('update_requirements',{...ref(start),feedback:'保留原片时长'});
  await assert.rejects(backend.planDirection({...ref(changed),...rehearsalDirection(compileStoryboard(draft,format),{})}),/独立/);
  await call('direct',ref(changed));
  assert.equal(calls.at(-1),'verify');
  await assert.rejects(call('direct',ref(start)),/VERSION_CONFLICT/);
  const manual=compileStoryboard({...draft,shots:[{...shot,action:'用文字介绍'}]},format);
  await backend.planShots({...ref(changed),...manual});
  const v=await call('direct',ref(changed));
  assert.equal(v.status,'revise');
  assert.equal(calls.filter(s=>s==='plan').length,2);
});
test('创作时已提供分镜就只做独立审查，不再调用规划模型',async t=>{
  const {calls,start,backend}=await studio(t,{inline:true});
  assert.equal(start.director.status,'prototype_test');
  assert.deepEqual(calls,['verify']);
  assert.equal((await backend.read(start)).production.rehearsal.total,2);
});
test('重复同一错误不会无限重拍',async t=>{
  const {calls,start}=await studio(t,{repeat:true});
  assert.equal(start.director.status,'revise');
  assert.deepEqual(calls,['plan','verify','plan']);
});

function code(kind){
  return `<body style="margin:0;background:#142030"><div data-pixeloop-subject="ball" style="position:absolute;border-radius:50%;background:white"></div>
    <script>
    const {take,actionRig,actionCamera}=pixeloopKit;
    const k='${kind}',b=document.querySelector('div');
    const rig=actionRig({duration:2,tracks:{ball:{radius:12,keys:[
      {t:0,x:80,y:k==='wrong'?140:40},{t:1,x:145,y:k==='wrong'?40:142},
      {t:2,x:k==='drift'&&take==='follow'?290:230,y:k==='wrong'?140:40}]}}});
    const cam=actionCamera({width:320,height:180,rig,take:k==='tint'?'master':take,subject:'ball',impact:1});
    if(k!=='untracked')window.pixeloopWorldAt=rig.at;
    window.pixeloopFrame=t=>{
      const [x,y,w,h]=cam.at(t).bounds.ball;
      Object.assign(b.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',background:k==='tint'&&take==='follow'?'#00fe91':'#eee'});
      if(k==='hidden')b.style.background='transparent';
    };</script>`;
}
const save=(backend,current,kind)=>backend.save({...ref(current),files:[
  {path:'composition.json',content:JSON.stringify({...format,width:320,height:180,audio:[]})},
  {path:'index.html',content:code(kind)}],summary:'保存共用表演'});

test('一份工程两种实拍，去掉答案后盲看，获选版本能继续编辑，整片动作回退会被发现',native,async t=>{
  const {start,call,calls,backend}=await studio(t);
  const saved=await save(backend,start,'good');
  assert.match(saved.next,/shot1.*pixeloop_shoot/);
  const [chosen,repeated]=await Promise.all([call('shoot',ref(saved)),call('shoot',ref(saved))]);
  assert.ok(chosen.selection?.winner,JSON.stringify(chosen));
  assert.equal(chosen.versionId,repeated.versionId);
  assert.deepEqual(calls,['plan','verify','blind','select']);
  const state=await backend.read(ref(chosen));
  const trials=Object.values(state.direction.trials);
  assert.notEqual(trials[0].fingerprint,trials[1].fingerprint);
  assert.equal(trials[0].performance[0].world,trials[1].performance[0].world);
  assert.equal(trials[0].performance[0].samples,7);
  const raw=JSON.parse(await readFile(join(backend.version(chosen.projectId,chosen.versionId),'composition.json')));
  assert.equal(raw.actionCamera,chosen.selection.winner);
  assert.equal((await call('shoot',ref(chosen))).selection.winner,chosen.selection.winner);
  assert.equal(calls.length,4);
  const bad=await save(backend,chosen,'wrong');
  const quality=await call('quality_review',ref(bad));
  assert.equal(quality.verdict,'revise');
  assert.match(JSON.stringify(quality.issues),/方向/);
  assert.equal(calls.length,4);
});

for(const [kind,reason] of [['untracked',/世界坐标/],['wrong',/方向/],['hidden',/可见变化/],['drift',/世界坐标/],['tint',/构图/]]){
  test('试拍自测拦住 '+kind,native,async t=>{
    const {start,call,calls,backend}=await studio(t);
    const result=await call('shoot',ref(await save(backend,start,kind)));
    assert.match(JSON.stringify(result),reason);
    assert.equal(result.verdict,'self_test_failed');
    const status=(await backend.read(ref(result))).production.rehearsal;
    assert.equal(status.label,'检查未通过');
    assert.match(status.reason,reason);
    const repeated=await call('shoot',ref(result));
    assert.equal(repeated.versionId,result.versionId);
    assert.equal(repeated.takes.at(-1).reused,true);
    assert.deepEqual(repeated.takes.at(-1).issues,result.takes.at(-1).issues);
    assert.deepEqual(calls,['plan','verify']);
    await assert.rejects(backend.exportPreflight({...ref(result),audio:'silent'}),/试拍/);
  });
}

test('附件恢复后原拍法接续独立审查，缺图时重复点击不重拍、不重复付费',native,async t=>{
  const options={noPictures:true};
  const {start,call,calls,backend}=await studio(t,options);
  const previous=await call('shoot',ref(await save(backend,start,'good')));
  assert.equal(previous.missingPictures,true);
  assert.equal((await call('shoot',ref(previous))).reusedReview,true);
  assert.deepEqual(calls,['plan','verify']);
  options.noPictures=false;
  const current=await call('shoot',ref(previous));
  assert.ok(current.takes.every(t=>t.reused));
  assert.ok(current.selection.winner);
  assert.deepEqual(calls,['plan','verify','blind','select']);
  assert.equal((await call('shoot',ref(current))).selection.winner,current.selection.winner);
  assert.deepEqual(calls,['plan','verify','blind','select']);
});

test('对比时缺一组动作帧就不请求模型，恢复只补取证并沿用候选',native,async t=>{
  const {start,call,calls,backend}=await studio(t,{});
  const read=backend.actionReviewSheet.bind(backend);
  let available=false,attempts=0;
  backend.actionReviewSheet=async(...args)=>{
    attempts++;
    if(!available&&attempts===1)return null;
    if(available&&attempts===3)throw new DOMException('Local capture timed out','TimeoutError');
    return read(...args);
  };
  const previous=await call('shoot',ref(await save(backend,start,'good')));
  assert.equal(previous.missingPictures,true);
  assert.equal(attempts,2);
  assert.deepEqual(calls,['plan','verify']);
  available=true;
  const current=await call('shoot',ref(previous));
  assert.equal(attempts,5);
  assert.ok(current.takes.every(t=>t.reused));
  assert.ok(current.selection.winner);
  assert.deepEqual(calls,['plan','verify','blind','select']);
});

for(const [option,verdict] of [['duplicate','needs_playback'],['noPictures','needs_playback'],['vague','needs_playback'],['rejectAction','revise']]){
  test('独立选片必须有证据 '+option,native,async t=>{
    const {start,call,calls,backend}=await studio(t,{[option]:true});
    const result=await call('shoot',ref(await save(backend,start,'good')));
    assert.equal(result.verdict,verdict,JSON.stringify(result));
    const count=calls.length;
    const retry=await call('shoot',ref(result));
    assert.equal(retry.reusedReview,true);
    assert.ok(retry.takes.every(take=>take.reused));
    assert.equal(calls.length,count);
    const edited=await save(backend,result,'drift');
    await assert.rejects(call('select_prototype',ref(edited)),/源码已变化/);
  });
}
test('同一组取证帧才允许共享一次解码，缺号、重复、倒放和不同版本分开读取',()=>{
  assert.deepEqual(frameBatches(['a-0.jpg','a-1.jpg','a-3.jpg','a-3.jpg','a-2.jpg','b-3.jpg','b-4.jpg','b-6.png','b-7.png'])
    .map(s=>s.count),[2,1,1,1,2,1,1]);
  assert.deepEqual(frameBatches(Array.from({length:300},(_,i)=>'a-'+i+'.jpg')).map(g=>g.count),[128,128,44]);
});

test('只升不落和完整起跳分开验收，明确出画必须走对边并在镜尾离开',()=>{
  const film={...format,width:320,height:180};
  const actionPixels=[{shotId:'shot1',differences:[.2,.3]}];
  const inspect=(motion,exitEdge,change=()=>{})=>{
    const performance={...hit,motion,exitEdge};
    const plan=compileStoryboard({...draft,shots:[{...shot,performance}]},format);
    const subjects=actionProbes(plan,film).map(row=>{
      if(row.check==='exit')return {...row,boxes:[],inFrame:[]};
      const leaving=exitEdge&&row.stage===2;
      const x=leaving ? .97:.14+row.at*.38,y=motion==='fall' ? .1+.2*row.at:.8-.2*row.at;
      return {...row,inFrame:[leaving ? .35:1],boxes:[[x,y,leaving ? .03:.1,.1]],world:[x,y,0]};
    });
    change(subjects);
    return performanceEvidence(plan,film,{subjects,actionPixels})[0].issues;
  };
  for(const motion of ['rise','fall'])assert.deepEqual(inspect(motion),[]);
  assert.match(inspect('jump')[0].reason,/先上后下/);
  assert.deepEqual(inspect('move','right'),[]);
  assert.match(inspect('move','left')[0].reason,/指定/);
  assert.match(inspect('move','right',rows=>rows.find(r=>r.check==='exit').boxes.push([.6,.6,.1,.1]))[0].reason,/离场/);
  assert.match(inspect('move','right',rows=>rows.find(r=>r.stage===1).inFrame=[.2])[0].reason,/主体/);
  assert.match(inspect('move',undefined,rows=>rows.find(r=>r.stage===2).inFrame=[.35])[0].reason,/主体/);
  assert.throws(()=>inspect('move','middle'),/exitEdge/);
});

test('实拍离场检查边缘穿越、画外运动和最后一帧，提前消失仍退回',native,async t=>{
  const {backend,start}=await studio(t);
  const film={...format,width:320,height:180};
  const plan=compileStoryboard({...draft,shots:[{...shot,performance:{...hit,motion:'move',exitEdge:'right'}}]},format);
  const probes=actionProbes(plan,film);
  const times=[...new Set(probes.map(p=>p.at))].sort((a,b)=>a-b);
  const at=probes.find(p=>p.stage===2).at;
  let current=start;
  for(const hide of [false,true]){
    const html='<body style="background:#24242c;margin:0;overflow:hidden"><div data-pixeloop-subject="ball" '+
      'style="background:white;position:absolute;width:24px;height:24px;top:72px"></div><script>'+
      'const x=t=>60+260*t/'+at+';window.pixeloopWorldAt=t=>({ball:{x:x(t),y:84}});'+
      'window.pixeloopFrame=t=>{const s=document.querySelector("div").style;s.left=(x(t)-12)+"px";'+
      (hide?'s.visibility=t>1.2?"hidden":"visible";':'')+'};</script>';
    current=await backend.save({...ref(current),files:[{path:'index.html',content:html},
      {path:'composition.json',content:JSON.stringify({...film,audio:[]})}],summary:'测试边缘'});
    const evidence=await backend.inspect({...ref(current),times,probes});
    const report=performanceEvidence(plan,film,evidence)[0];
    assert.equal(report.issues.length===0,!hide,JSON.stringify(report.issues));
  }
});

test('已审动作自动送进两个机位，移动落点后只重做对应音效',native,async t=>{
  const {start,call,calls,backend}=await studio(t);
  const html=hitAt=>`<body style="background:#111;margin:0"><canvas width="320" height="180"></canvas>
    <script>
    const K=window.pixeloopKit,g=document.querySelector('canvas').getContext('2d');
    const rig=K.actionRig({duration:2,tracks:{ball:{radius:14,keys:[
      {t:0,x:71,y:42},{t:${hitAt},x:148,y:150,event:'contact'},{t:2,x:245,y:35}]}}});
    K.actionStage({rig,draw({bounds}){
      g.fillStyle='#142333';g.fillRect(0,0,320,180);
      const [x,y,w,h]=bounds.ball;
      g.fillStyle='#fafafa';g.beginPath();g.arc(x+w/2,y+h/2,w/2,0,Math.PI*2);g.fill();
    }});
    </script>`;
  const saved=await backend.save({...ref(start),files:[
    {path:'index.html',content:html(1)},
    {path:'composition.json',content:JSON.stringify({...format,width:320,height:180,audio:[]})}],summary:'落地'});
  const timeline=r=>readFile(join(backend.version(r.projectId,r.versionId),'composition.json'),'utf8').then(JSON.parse);
  assert.equal((await timeline(saved)).actionBeats[0].subject,'ball');
  const chosen=await call('shoot',ref(saved));
  assert.ok(chosen.selection?.winner,JSON.stringify(chosen));
  assert.deepEqual(calls,['plan','verify','blind','select']);
  const req={projectId:start.projectId,...format,attach:true,events:[
    {kind:'click',lengthFrames:3,material:'wood',action:{subject:'ball',event:'contact'}},
    {kind:'note',lengthFrames:12,frame:0}]};
  const sound=await call('synthesize_stems',req);
  assert.equal(sound.attached,true);
  assert.deepEqual(sound.actionLinks[0].frames,[12]);
  assert.equal((await timeline(sound)).actionCamera,chosen.selection.winner);
  const probe=async version=>(await backend.inspect({...ref(version),times:[0,1,1.75]})).issues.filter(i=>i.kind==='actionSync');
  assert.deepEqual(await probe(sound),[]);
  const again=await call('synthesize_stems',req);
  assert.equal(again.versionId,sound.versionId);
  const replaced=await call('synthesize_stems',{...req,events:[{...req.events[1],pitch:73}]});
  const film=await readTimeline(backend.version(replaced.projectId,replaced.versionId));
  assert.deepEqual(film.audioEvents.map(e=>[e.kind,e.frame]),[['note',0],['click',12]]);
  assert.deepEqual(await probe(replaced),[]);
  const moved=await backend.save({...ref(replaced),files:[{path:'index.html',content:html(1.25)}],summary:'后移落点'});
  assert.match((await probe(moved))[0].reason,/12.*15/);
  await assert.rejects(renderComposition({root:backend.version(moved.projectId,moved.versionId),
    output:join(backend.root,'review.mp4'),audio:'required',workers:1}),/音效帧 12.*动作帧 15/);
  await assert.rejects(backend.importMediaBatch(moved.projectId,[],undefined,null,null,{expected:sound}),/VERSION_CONFLICT/);
  const {attach,...args}=req;
  const rpc=await handleMcpRequest({id:1,jsonrpc:'2.0',method:'tools/call',
    params:{name:'pixeloop_synthesize_stems',arguments:args}},{backend});
  assert.ok(!rpc.result.isError,rpc.result.content[0].text);
  const fixed=JSON.parse(rpc.result.content[0].text);
  assert.equal(fixed.attached,true);
  assert.deepEqual(fixed.actionLinks[0].frames,[15]);
  const stem=(s,role)=>s.tracks.find(t=>t.role===role).path;
  assert.equal(stem(fixed,'music'),stem(sound,'music'));
  assert.notEqual(stem(fixed,'foley'),stem(sound,'foley'));
  // Compare the rendered stereo samples, independent of score metadata.
  for(const [version,sample] of [[sound,48000],[fixed,60000]]){
    const wav=await readFile(join(backend.version(version.projectId,version.versionId),stem(version,'foley')));
    const start=44+sample*4;
    assert.ok(wav.subarray(44,start).every(n=>n===0));
    assert.ok(wav.subarray(start,start+480*4).some(n=>n!==0));
  }
  assert.deepEqual(await probe(fixed),[]);
  assert.equal((await backend.testMix(fixed)).tracks,2);
  assert.deepEqual(calls,['plan','verify','blind','select']);
});

test('单向运动到达后允许停稳，冻结、掉头、突然跳变和明确要求持续位移仍退回',()=>{
  const film={...format,width:320,height:180};
  for(const tracked of [true,false])for(const dir of ['up','down','left','right']){
    const plan=compileStoryboard({...draft,shots:[{...shot,action:'平移后停稳',outcome:'停稳',
      performance:{...hit,motion:undefined,travel:{into:dir,out:dir}}}]},format);
    const run=(f,pixels=[.2,0])=>{
      const subjects=actionProbes(plan,film).map(p=>{
        const delta=f(p.at)*(dir==='up'||dir==='left'?-.2:.2);
        const x=.4+(/left|right/.test(dir)?delta:0),y=.4+(/up|down/.test(dir)?delta:0);
        return {...p,boxes:[[x,y,.1,.1]],inFrame:[1],...(tracked&&{world:[x,y,0]})};
      });
      return performanceEvidence(plan,film,{subjects,actionPixels:[{shotId:'shot1',differences:pixels}]})[0];
    };
    const ease=t=>Math.min(1,t);
    assert.equal(run(ease).settled,'arrived');
    assert.deepEqual(run(ease).issues,[]);
    for(const f of [()=>0,t=>Number(t>=1),t=>-ease(t),t=>1-Math.abs(t-1)])assert.ok(run(f).issues.length);
    assert.ok(run(ease,[0,0]).issues.length);
    const depart=t=>Math.max(0,t-1);
    assert.ok(run(depart,[0,.2]).issues.length);
    plan.shots[0].action='先静止后平移';
    assert.equal(run(depart,[0,.2]).settled,'departed');
    for(const f of [()=>0,t=>Number(t>1),t=>-depart(t)])assert.ok(run(f,[0,.2]).issues.length);
    assert.ok(run(depart,[0,0]).issues.length);
    plan.shots[0].action='全程持续移动';
    assert.ok(run(ease).issues.length);
  }
});

test('新建无声短动画走单镜流程，声音、3D、复杂动作和修改不适用',()=>{
  assert.equal(singleSceneBrief('6秒无声动画，云层缓慢散开'),true);
  for(const text of ['带配音的无声动画','有音乐的动画','3D 无声动画','修改这段无声动画','无声动画，两车碰撞'])
    assert.equal(singleSceneBrief(text),false);
});

test('一次提交无声短动画，独立分镜、画面和文案核查后本地导出',{skip:!process.env.PIXELOOP_TEST_NATIVE},async t=>{
  const {call,calls,backend}=await studio(t,{single:true});
  const input={title:'流光',brief:'2秒无声动画，光带穿过深蓝色背景',duration:2,action:'光带从左向右移动',outcome:'光带抵达右侧',
    paint:"ctx.fillStyle='#102342';ctx.fillRect(0,0,W,H);ctx.fillStyle='#fbce82';ctx.fillRect(.8*u*W,0,.2*W,H);"};
  const result=await call('animate',input);
  assert.equal(result.status,'delivered',JSON.stringify(result).slice(0,1200));
  assert.deepEqual(calls,['verify','film','facts']);
  assert.equal((await backend.read(result)).format.duration,2);
  assert.ok((await readFile(result.outputPath)).length>1000);
  const again=await call('quality_review',{...ref(result),exportAudio:'silent'});
  assert.equal(again.status,'delivered');
  assert.deepEqual(calls,['verify','film','facts']);
});

test('静止尾镜必须有同一主体上一镜的实测位移，且保持衔接位置',()=>{
  const move={...shot,action:'沿轨道升起',outcome:'到达上方',performance:{...hit,motion:'rise',travel:{into:'up',out:'up'}}};
  const plan=compileStoryboard({...draft,shots:[move,{...move,action:'保持不动',outcome:'停稳'}]},{...format,duration:4});
  const film={...format,duration:4,width:320,height:180};
  const run=(jump,freeze=false)=>{
    const subjects=actionProbes(plan,film).map(p=>{
      const y=p.shotId==='shot1'&&!freeze?.6-.2*Math.min(1,p.at):.4+jump;
      return {...p,boxes:[[.3,y,.1,.1]],inFrame:[1]};
    });
    return performanceEvidence(plan,film,{subjects,actionPixels:plan.shots.map((s,i)=>({shotId:s.id,differences:[i?0:.1,0]}))});
  };
  assert.equal(run(0)[1].settled,'held');
  const qs=audienceQuestions(plan,run(0)).filter(q=>q.mode==='action');
  assert.equal(qs[1].holdsAfter,qs[0].id);
  const eyes=qs.map(({id},i)=>({id,basis:i?'unchanged':'action',observer:'viewer'+i,stages:[{},{},{}],
    proof:{legibleContext:true,stageFramesDiffer:!i,staticInterval:!!i}}));
  const ok=qs.map(({id})=>({id,verdict:'clear',reason:'位置正确'}));
  const decision=(obs,judgments=ok,questions=qs)=>audienceDecisions(questions,obs,judgments,'editor',true)[1].verdict;
  assert.equal(decision(eyes),'clear');
  assert.equal(decision(eyes.slice(1)),'playback');
  assert.equal(decision(eyes,ok.slice(0,1)),'playback');
  assert.equal(decision(eyes,ok,audienceQuestions(plan).filter(q=>q.mode==='action')),'revise');
  assert.ok(run(.1)[1].issues.length);
  assert.ok(run(0,true)[1].issues.length);
});

test('连续粒子流按相邻帧的局部运动核对方向，孤立粒子、反向和静止仍退回',async()=>{
  const {textureFlow}=await import('../runtime/action-evidence.mjs');
  const w=96;
  let seed=257;
  const src=Uint8Array.from({length:w*(w+4)},()=>((seed=Math.imul(seed,1664525)+1013904223)>>>24));
  const images=[0,2,4].map(offset=>src.slice(offset*w,(offset+w)*w));
  const up=textureFlow(images,w,w),down=textureFlow([...images].reverse(),w,w);
  const still=textureFlow(images.map(()=>images[0]),w,w);
  const film={...format,width:320,height:180};
  function run(flow,action='水汽粒子从湖面升起'){
    const plan=compileStoryboard({...draft,shots:[{...shot,action,performance:{...hit,motion:'rise'}}]},format);
    const subjects=actionProbes(plan,film).map(p=>({...p,boxes:[[.3,.3,.25,.4]],inFrame:[1]}));
    const actionPixels=[{shotId:subjects[0].shotId,differences:[.2,.15],flow}];
    return performanceEvidence(plan,film,{subjects,actionPixels})[0];
  }
  assert.equal(run(up).flow,'up');
  assert.deepEqual(run(up).issues,[]);
  for(const r of [run(down),run(still),run([up[0],down[1]]),run(up,'一颗粒子升起'),run(up,'圆球升起')])
    assert.ok(r.issues.some(i=>i.kind==='motionDirection'));
});
