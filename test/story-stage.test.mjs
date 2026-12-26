import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, mkdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';
import { storyClock, stageTimes, storySignals, stageFiles, checkStageClock } from '../runtime/story-stage.mjs';
import { requestsIllustration } from '../runtime/creative-intent.mjs';
import { compileStoryboard } from '../runtime/action-director.mjs';
import { audienceDecisions, measuredDirection, observeAudience } from '../runtime/composition-audience.mjs';
import { actionRegion, patchMotion, revealBounds } from '../runtime/composition-compare.mjs';
import { motionPath, motionPhase } from '../runtime/composition-kit.mjs';

const ref = ({projectId,revision,versionId}) => ({projectId,revision,versionId});
const shots = [{id:'a',startFrame:0,endFrame:12,frames:12},{id:'b',startFrame:12,endFrame:36,frames:24}];

test('运动速度峰值可移，曲线路径按距离行进，穿越接触点时不断速',()=>{
  const timing={start:1,peak:1.25,end:2};
  const phase=t=>motionPhase(t,timing);
  assert.equal(phase(3),1);
  assert.equal(phase(1),0);
  assert.equal(phase(1.25),.25);
  const h=.0001;
  const speed=t=>(phase(t+h)-phase(t-h))/(2*h);
  assert.ok(speed(1.25)>1.99&&speed(1)<.001&&speed(2)<.001);
  assert.throws(()=>motionPhase(.1,{peak:0}));
  const line=motionPath([[0,1],[5,1],[100,1]]);
  assert.ok(Math.abs(line.at(.5).x-50)<.001);
  const route=motionPath([[0,10],[20,50],[160,10],[170,5]]);
  const pass=t=>route.pass(t,{start:0,via:1.25,end:2,index:1});
  assert.equal(pass(1.25).x,20);
  assert.equal(pass(1.25).y,50);
  const left=pass(1.25-h),right=pass(1.25+h);
  assert.ok(left.x<20&&right.x>20&&left.y<=50&&right.y<=50);
  assert.ok(Math.abs((pass(1.25).distance-left.distance)/(right.distance-pass(1.25).distance)-1)<.002);
  assert.deepEqual(pass(1.25-h),left);
  assert.equal(pass(3).x,170);
  assert.throws(()=>route.pass(1,{start:0,via:2,end:2}));
});

test('接触瞬间取连续三帧，不把切镜或跳读当成单帧突变',()=>{
  const plan={fps:12,shots:[{...shots[0],actionContract:{beforeFrame:0,actionFrame:4,contactFrame:6,resultFrame:10}},shots[1]]};
  const times=stageTimes([],plan);
  for(const i of [5,6,7])assert.ok(times.includes(i/12));
  const make=(n,v)=>({time:n/12,image:Buffer.alloc(64*36*4,v).toString('base64')});
  const [row]=storySignals([make(5,0),make(6,220),make(7,0)],plan);
  assert.deepEqual(row.transient.times,[5/12,6/12,7/12]);
  for(const [a,b,c] of [[5,6,8],[10,11,12],[11,12,13]]){
    assert.ok(storySignals([make(a,0),make(b,220),make(c,0)],plan).every(s=>!s.transient));
  }
});

test('测量画面纹理的真实位移，静止时不猜方向，独立观察与实测矛盾时既不放行也不指挥返工',()=>{
  function draw(dx,dy){
    const frame=new Uint8Array(96*80);
    for(let y=18;y<59;y++)for(let x=18;x<64;x++)frame[(y+dy)*96+x+dx]=((x*129+y*373+x*y*31)%227)+26;
    return frame;
  }
  const a=draw(0,0);
  assert.equal(patchMotion(a,a,96,80),null);
  assert.equal(revealBounds(a,a,96,80),null);
  const rect=new Uint8Array(32*16);
  for(let y=4;y<12;y++)rect.fill(240,32*y+6,32*y+10);
  assert.deepEqual(revealBounds(new Uint8Array(rect.length),rect,32,16),{left:6,right:9,top:4,bottom:11,count:32,change:'lighter'});
  for(const [dx,dy,d] of [[-9,0,'left'],[18,0,'right'],[0,-13,'up'],[0,15,'down']]){
    const shifts=[{from:1,to:3,...patchMotion(a,draw(dx,dy),96,80)}];
    assert.equal(measuredDirection(shifts),d);
    const q={id:'x',mode:'action'},obs={id:'x',basis:'action',observer:'other',stages:[{},{},{}],
      proof:{legibleContext:true,stageFramesDiffer:true,region:[0,0,1,1],shifts}};
    for(const verdict of ['clear','revise']){
      const check=travel=>audienceDecisions([q],[{...obs,travel}],[{id:'x',verdict}],'editor')[0].verdict;
      assert.equal(check('unclear'),'playback');
      assert.equal(check(d),verdict);
    }
  }
});

test('盲看使用真实拼图格号绑定到帧，错序、残留文字和单条缺阶段不能连带放行或丢掉其它观察',async()=>{
  const phaseTimes=[1/30,5/30,13/30],unavailable=new Map();
  const questions=['a','b','c','d'].map(id=>({id,mode:'action',question:'变化',phaseTimes,expected:'不可泄露'}));
  const result=await observeAudience({questions,unavailable,
    attach:async tasks=>Promise.all(tasks.map(async([kind,get])=>({kind,...await get(),columns:3,attachment:{}}))),
    backend:{actionReviewSheet:async()=>({frames:[1/30,3/30,5/30,9/30,13/30],proof:{legibleContext:true,raster:true}})},
    agents:{root:async()=>({agent:{id:'viewer'},dispose:async()=>{}}),main:async(agent,prompt)=>{
      assert.doesNotMatch(prompt,/不可泄露/);
      const packet=JSON.parse(prompt.split('\n').at(-1));
      assert.deepEqual(packet[0].slots,[1,3,5]);
      return {session:agent.id,value:{answers:packet.map(({id,slots})=>({id,basis:'action',answer:'升起',
        noReadableText:id!=='b',stages:(id==='c'?[1,5,3]:id==='d'?[1,5]:slots).map(frame=>({frame,seen:'第'+frame+'格'}))}))}};
    }}});
  assert.deepEqual(result.map(r=>r.id),['a']);
  assert.deepEqual(result[0].stages.map(s=>s.at),phaseTimes);
  assert.deepEqual(Object.fromEntries(unavailable),{b:'readable_text',c:'unmatched_stages',d:'unmatched_stages'});
});

test('同一状态按镜头顺序延续，可反向寻帧、错开变化，准确覆盖两侧边界', () => {
  for (const f of [35,12,0,11,15]) {
    const at = storyClock(shots, 12, f/12);
    const s = at.state({v:3,h:12}, {b:{h:[30,.25,.75]},a:{v:9}});
    assert.equal(s.h, f===35 ? 30 : 12);
    assert.equal(s.v, f===0 ? 3 : 9);
    assert.equal(at.shot, f<12 ? 'a' : 'b');
    assert.equal(at.p('a'), f === 0 ? 0 : 1);
    assert.throws(()=>at.p('missing'), /找不到/);
    assert.throws(()=>at.state({}, {a:{v:4}}), /初态/);
  }
  const times=stageTimes([1], {fps:12,shots});
  assert.equal(new Set(times).size,times.length);
  for (const i of [0,11,12,35]) assert.ok(times.includes(i/12));
});

test('画布取证只将实际框内像素变化记在主体上，换镜和标记位移不算',()=>{
  const actionContract={track:{id:'hero'},beforeFrame:0,actionFrame:4,contactFrame:2,resultFrame:8};
  const plan={fps:12,shots:[{...shots[0],actionContract},shots[1]]};
  const times=stageTimes([],plan);
  for(const i of [0,1,2,3,4,6,8,11,12])assert.ok(times.includes(i/12));
  const pixels=Buffer.alloc(128*72*4);
  const shot=(i,x)=>({time:i/12,image:pixels.toString('base64'),width:128,box:[x,0,x+6,6]});
  const samples=[shot(0,1)];
  pixels.fill(255,16*4,20*4);
  samples.push(shot(2,40));
  pixels.fill(255,40*4,43*4);
  samples.push(shot(4,40),shot(11,40));
  pixels.fill(0);
  samples.push(shot(12,40));
  const [first,second]=storySignals(samples,plan);
  assert.equal(first.moving,2);
  assert.equal(first.region.pairs,2);
  assert.equal(first.region.changed,1);
  assert.deepEqual(first.region.times,[2/12,4/12]);
  assert.ok(second.cut>0);
  assert.equal(second.moving,0);
});

test('取景跟随已审分镜，拍法变更要求重新保存画面',()=>{
  const plan={duration:3,fps:12,goals:[{}],review:{verdict:'proceed'},shots};
  const html=stageFiles(plan,{duration:3,fps:12,width:640,height:360},'p.compose([120,50,180,160],()=>{});')[0].content;
  checkStageClock(html,plan);
  const changed={...plan,shots:[{...shots[0],staging:{scale:'detail'}},shots[1]]};
  assert.throws(()=>checkStageClock(html,changed),/取景/);
});

test('创作形式分流保留纯文字需求',()=>{
  assert.equal(requestsIllustration('给孩子看懂什么是蒸发'),true);
  assert.equal(requestsIllustration('日常故事，树影在墙上缓慢变长'),true);
  assert.equal(requestsIllustration('用纯文字解释为什么天黑'),false);
  assert.equal(requestsIllustration('文字为主，科普海洋'),false);
  assert.equal(requestsIllustration('不要标题卡，讲清原理的动画'),true);
  assert.equal(requestsIllustration('不做纯文字改用绘本动画'),true);
  assert.equal(requestsIllustration('不用动画，纯文字叙述故事'),false);
});

test('水平折返必须包含两段相反行程，不把单向运动误当转向',()=>{
  const performance={subject:'物件',cause:'牵引',id:'part',motion:'turnX',before:.1,peak:.5,result:.9};
  const draft={goal:'位置变化',shots:[{title:'行程',weight:1,risk:1,action:'滑过',outcome:'停住',handoff:'静止',check:'位置',performance}]};
  const compile=()=>compileStoryboard(draft,{duration:4,fps:12},{rehearse:false});
  assert.throws(compile,/水平折返/);
  performance.reversal='leftThenRight';
  assert.equal(compile().shots[0].actionContract.track.motion,'turnX');
  performance.motion='move';
  delete performance.reversal;
  assert.equal(compile().shots[0].actionContract.track.motion,'move');
});

async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),'pl-story-'));
  const backend=new NativeComposition({root,ffmpeg:process.env.PIXELOOP_FFMPEG??'ffmpeg'});
  t.after(async()=>{await backend.close();await rm(root,{recursive:true,force:true});});
  const tools=new Map();
  const draft={goal:'看清形状变化',shots:['聚集','伸长'].map(title=>({
    title,weight:1,risk:1,action:title,outcome:'线变长',handoff:'保持位置',check:'形状变了',
  }))};
  let count=0;
  const agents={
    root:async()=>({agent:{id:'s'+(++count)},dispose:async()=>{}}),
    main:async (agent,prompt)=>({session:agent.id,value:prompt.includes('原创动画导演')?draft:{issues:[],reason:'逐镜核对'}}),
  };
  registerCompositionTools({root,backend,agents,install:(name,desc,params,run)=>tools.set(name,run)});
  const workspace=join(root,'work');
  const call=(name,args)=>tools.get('pixeloop_'+name)(args,{agent:{id:'writer',session:{id:'new-story',header:{cwd:workspace}}}});
  const req={kind:'film',title:'映射',brief:'做动画讲清形状变化',duration:4,fps:12};
  const start=await call('create_creative',req);
  assert.equal(start.director.status,'author',JSON.stringify(start.director));
  assert.equal(start.route,'editable');
  assert.ok(start.director.planId);
  const retry=await call('create_creative',req);
  assert.equal(retry.director.planId,start.director.planId);
  assert.equal(count,2);
  return {backend,call,start,workspace,save:{...ref(start),summary:'绘制',planId:start.director.planId}};
}

test('整片绘图按路径读取会话内文件，拒绝二义输入、越界、链接和非 JS 内容',async t=>{
  const {call,workspace,save,backend}=await setup(t);
  await mkdir(workspace);
  await writeFile(join(workspace,'draw.js'),'ctx.fillRect(0,0,W,H);');
  await writeFile(join(workspace,'..','outside.js'),'throw new Error();');
  await symlink('../outside.js',join(workspace,'link.js'));
  for(const source of ['../outside.js','link.js','other.txt'])
    await assert.rejects(call('save_stage',{...save,source}),/工作/);
  for(const extra of [{},{source:'draw.js',paint:'void 0'}])
    await assert.rejects(call('save_stage',{...save,...extra}),/其中一项/);
  const saved=await call('save_stage',{...save,source:'draw.js'});
  assert.deepEqual((await backend.read(saved)).shotPlan.authored,['shot1','shot2']);
});

test('桌面原创镜头仅保存已审版本，拒绝过期、空白和语法错误的画面',async t=>{
  const {call,backend,save}=await setup(t);
  await assert.rejects(call('save_stage',{...save,paint:'if ('}),/语法错误/);
  await assert.rejects(call('save_stage',{...save,paint:''}),/绘制函数/);
  await assert.rejects(call('save_stage',{...save,planId:'other',paint:'void 0'}),/最新已审分镜/);
  await assert.rejects(backend.exportPreflight(save),/制作画面/);
  const saved=await call('save_stage',{...save,paint:'ctx.fillRect(0,0,W,H)'});
  assert.deepEqual(saved.changedFiles,['index.html','paint.js']);
  assert.deepEqual((await backend.read(saved)).shotPlan.authored,['shot1','shot2']);
  await assert.rejects(call('save_stage',{...save,paint:'void 0'}),/VERSION_CONFLICT/);
  await assert.rejects(backend.exportPreflight(saved),/音画审片/);
});

test('长动作同时提供过程和落点，读数变化与字幕分开，复核能看到新的中间帧',
  {skip:!process.env.PIXELOOP_TEST_NATIVE},async t=>{
    const {backend,call,save}=await setup(t);
    const saved=await call('save_stage',{...save,paint:`
      ctx.fillStyle='#e8f1f2';ctx.fillRect(0,0,W,H);
      const x=35+p('shot1')*W*.6,shape=new Path2D();
      shape.roundRect(x,100,180,160,20);
      K.light.ground(ctx,x+90,260,104,18);
      K.light.relief(ctx,shape,[x,100,180,160],'#ca9050',{finish:'paper',lift:6});
      ctx.fillStyle='#17212e';ctx.font='42px sans-serif';
      ctx.fillText('功率 '+(t<1.6?28:0)+' W',90,355);
      label('观察',W*.5,H*.84,40,'black');
    `});
    const evidence=await backend.inspect(saved);
    const reset=evidence.readouts.find(row=>row.reset);
    assert.deepEqual([reset.label,reset.was,reset.now,reset.unit],['功率',28,0,'W']);
    assert.ok(reset.from<1.6&&reset.at>=1.6);
    assert.ok(!evidence.samples.some(s=>s.text.includes('功率')));
    const phases=[0,1,2];
    const first=await backend.actionReviewSheet(evidence,phases);
    assert.deepEqual(first.frames,[0,.5,1,1.5,2]);
    const dense=await backend.actionReviewSheet(evidence,phases,undefined,{dense:true});
    assert.deepEqual(dense.frames,[0,.25,.75,1,1.25,1.75,2]);
    assert.equal(dense.proof.sampleTimes.length,9);
    assert.ok(first.proof.legibleContext&&dense.proof.legibleContext);
    assert.equal((await backend.actionReviewSheet(evidence,phases)).digest,first.digest);
});

test('真实画布测量排除文字变化，识别镜内动作，重剪后旧时钟失效',{skip:!process.env.PIXELOOP_TEST_NATIVE},async t=>{
  const {backend,call,save}=await setup(t);
  const saved=await call('save_stage',{...save,paint:`
    ctx.fillStyle='#eaddef';ctx.fillRect(0,0,W,H);
    const s=state({w:20},{shot1:{w:W*.5}});
    if(p.beat().progress<0||p.beat().progress>1)throw new Error('动作越界');
    p.focus([0,0,W*.65,H*.6],()=>{
      if(ctx.getTransform().a<=1)throw new Error('未能放大焦点');
      ctx.fillStyle='#484154';ctx.fillRect(100,100,s.w,240);
    });
    if(ctx.getTransform().a!==1)throw new Error('机位状态泄露');
    label(String(frame), W/2, H*.8, 64, 'black');
  `});
  const evidence=await backend.inspect(saved);
  assert.deepEqual(evidence.issues,[]);
  assert.ok(evidence.stageMotion[0].moving>1);
  assert.equal(evidence.stageMotion[1].moving,0);
  assert.equal(evidence.stageMotion[1].cut,0);
  assert.ok(evidence.samples.some(s=>s.text.includes('24')));
  const blind=await backend.actionReviewSheet(evidence,[0,.5,1]);
  assert.equal(blind.proof.raster,true);
  assert.equal(blind.proof.stageFramesDiffer,true);
  assert.equal(blind.proof.legibleContext,true);
  assert.deepEqual(blind.frames,[0,.5,1]);
  const subjects=[0,.5,1].map((at,stage)=>({check:'action',at,stage,shotId:'a',boxes:[[.11+.12*stage,.25,.12,.16]]}));
  const region=actionRegion(subjects,[0,.5,1]);
  assert.ok(region[0]<=.11&&region[0]+region[2]>=.47);
  assert.equal(actionRegion(subjects.slice(0,2),[0,.5,1]),null);
  const focus=await backend.actionReviewSheet({...evidence,subjects},[0,.5,1]);
  assert.equal(focus.rows,2);
  assert.equal(focus.columns,3);
  assert.deepEqual(focus.proof.region,region);
  assert.notEqual(focus.digest,blind.digest);
  assert.equal((await backend.actionReviewSheet({...evidence,subjects},[0,.5,1])).digest,focus.digest);
  const strip=await backend.actionReviewSheet({...evidence,subjects},[0,.5,1],undefined,{dense:true});
  assert.equal(strip.frames.length,5);
  assert.equal(strip.rows,5);
  assert.equal(strip.columns,strip.proof.surround.detail?3:2);
  assert.equal(strip.proof.surround.order,'rows');
  assert.ok(strip.frames.every(t=>t<=1));
  assert.equal(strip.proof.sampleTimes.length,9);
  assert.equal(strip.proof.strip,strip.digest);
  assert.notEqual(strip.digest,focus.digest);
  const held=await backend.actionReviewSheet(evidence,[2,2.25,2.5]);
  assert.equal(held.proof.staticInterval,true);
  const still=await call('save_stage',{...save,...ref(saved),paint:`
    ctx.fillStyle=shot==='shot1'?'#e6ced5':'#364556';ctx.fillRect(0,0,W,H);
    label('变化 '+frame,W/2,H/2,64);
  `});
  assert.ok((await backend.inspect(still)).issues.some(item=>item.kind==='staticArtwork'));
  const raw=await backend.read(still);
  const plan=await backend.planShots({...ref(still),shots:raw.shotPlan.shots.map(s=>({...s,title:s.title+'2'}))});
  assert.notEqual(plan.id,save.planId);
  await assert.rejects(backend.exportPreflight(still),/独立审查/);
  const cuts=plan.shots.map((s,i)=>({...s,frames:s.frames+(i?-1:1)}));
  await backend.planShots({...ref(still),shots:cuts});
  await assert.rejects(backend.exportPreflight(still),/分镜已更新/);
});

test('多镜头独立盲看限制并发，按原顺序合并，授权错误停止派发并释放会话',async()=>{
  for(const fail of [false,true]){
    let active=0,peak=0,opened=0;
    const phaseTimes=[0,.5,1];
    const questions=['a','b','c','d','e'].map(id=>({id,mode:'action',question:'变化',phaseTimes,expected:'不可泄露'}));
    const run=observeAudience({questions,evidence:{stageMotion:[{}]},
      attach:async tasks=>Promise.all(tasks.map(async([kind,get])=>({kind,...await get(),columns:3,attachment:{}}))),
      backend:{actionReviewSheet:async()=>({frames:phaseTimes,proof:{legibleContext:true,raster:true}})},
      agents:{root:async()=>{peak=Math.max(peak,++active);return {agent:{id:'v'+(++opened)},dispose:async()=>{active--;}};},
        main:async(agent,prompt,schema,signal)=>{
          assert.doesNotMatch(prompt,/不可泄露/);
          const packet=JSON.parse(prompt.split('\n').at(-1));
          assert.equal(packet.length,1);
          const [{id,slots}]=packet;
          if(fail&&id==='b')throw new Error('模型额度不足');
          await new Promise(resolve=>setTimeout(resolve,id==='a'?20:1));
          signal.throwIfAborted();
          return {session:agent.id,value:{answers:[{id,basis:'action',answer:'升起',noReadableText:true,
            stages:slots.map(frame=>({frame,seen:'帧'+frame}))}]}};
        }}});
    if(fail)await assert.rejects(run,/模型额度不足/);
    else assert.deepEqual((await run).map(r=>r.id),questions.map(q=>q.id));
    assert.deepEqual([active,peak,opened],[0,2,fail?2:5]);
  }
});

test('桌面原创分镜在同一工程向绘制和配乐传递时间，不需要用户重写提示',async t=>{
  const {backend,start,save,call}=await setup(t);
  assert.equal(start.director.edit.length,2);
  assert.ok(start.director.previewTimes.includes(0));
  const saved=await call('save_stage',{...save,paint:'ctx.fillRect(0,0,W,H);'});
  const scored=await backend.synthesizeMusic({...ref(saved),bpm:98});
  const current=await backend.read({projectId:scored.projectId,path:'composition.json'});
  assert.equal(current.versionId,scored.versionId);
  const {studioScore}=JSON.parse(current.file.content);
  assert.ok(studioScore.pictureKey);
  assert.equal(studioScore.bpm,98);
});

test('制作中的修改意见能跟上配乐更新，画面改变后不能指向错误版本',async t=>{
  const {backend,call,save}=await setup(t);
  const saved=await call('save_stage',{...save,paint:'ctx.fillRect(0,0,W,H);'});
  const session='review-draft';
  await backend.bindSession(session,saved.projectId);
  const draft=await backend.prepareRevision({...ref(saved),session,inProgress:true,time:1.5});
  const scored=await backend.synthesizeMusic({...ref(saved),bpm:92});
  const message=draft.part+'镜头推慢一点';
  assert.ok((await backend.revisionContext(session,message)).includes(scored.versionId));
  await call('save_stage',{...save,...ref(scored),paint:'ctx.fillRect(12,12,20,20);'});
  assert.match(await backend.revisionContext(session,message),/失效/);
});
