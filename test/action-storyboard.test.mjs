import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {actionCheckpoints,normalizeShotPlan,shotPlanReviewView} from '../runtime/composition-production.mjs';
import {directionTimes} from '../runtime/composition-direction.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {desktopFetch} from '../runtime/desktop-bridge.mjs';
import {createHttp} from '../runtime/http.mjs';

const goals=[{id:'bounce',intent:'看见球向左反弹'}];
const shot=(id)=>({id,title:'反弹',frames:24,goalIds:['bounce'],action:'来球碰到挡板',outcome:'球向左返回',
  handoff:'视线跟随球',check:{frame:22,expect:'球已离开挡板'},actionContract:{subject:'球',cause:'挡板挡住来球',
    beforeFrame:2,actionFrame:11,resultFrame:19}});

test('关键拍法先验收观众问题并锁定试拍区间，已确认的风险会阻止绕过试拍导出',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-shot-trial-'));
  const backend=new NativeComposition({root});
  try{
    const project=await backend.create({title:'反弹',brief:'看见球碰到挡板后向左离开'});
    const stage=shot('action');
    stage.check.question='球碰到挡板后往哪里走？';
    const risk={shotId:stage.id,fromFrame:0,toFrame:24,failure:'切镜和碰撞位置由这一拍决定'};
    const inputs={...project,duration:2,fps:24,shots:[stage,shot('after')],goals};
    await assert.rejects(backend.planShots({...inputs,prototypeRisk:{...risk,fromFrame:3,toFrame:27}}),/前因/);
    const outline=await backend.planShots({...inputs,prototypeRisk:risk});
    const directions={...project,duration:2,from:0,to:1,goal:'看懂碰撞',beats:[{at:.5,intent:'碰撞'}],cuts:[],
      alternatives:[{id:'side',title:'侧拍',approach:'正侧面看见左向离开'},
        {id:'upper',title:'俯拍',approach:'俯视，轨迹穿过两块地面标记'}]};
    await assert.rejects(backend.planDirection(directions),/独立确认/);
    await backend.recordShotPlanReview(project,outline.id,{verdict:'proceed'});
    await assert.rejects(backend.exportPreflight({...project,audio:'silent'}),/还没有试拍/);
    await assert.rejects(backend.planDirection({...directions,to:1.25}),/约定的试拍区间/);
    const ready=await backend.planDirection(directions);
    assert.equal(ready.risk.question,stage.check.question);
    assert.equal(ready.risk.shotPlanId,outline.id);
    await assert.rejects(backend.exportPreflight({...project,audio:'silent'}),/动作原型/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('动作合同使用严格镜内帧，长分镜保留所有合同采样；普通标题与读字题可独立使用',()=>{
  const shots=Array.from({length:60},(_,i)=>shot('s'+i));
  const plan=normalizeShotPlan({fps:24,duration:60,goals,shots});
  const expected=actionCheckpoints(plan);
  assert.equal(expected.length,60);
  assert.equal(shotPlanReviewView(plan)[5].actionContract.actionAt,5+11/24);
  const all=new Set(directionTimes(null,plan,{outline:plan}));
  for(const c of expected)for(const value of [c.beforeAt,c.actionAt,c.resultAt])assert.ok(all.has(value));
  const partial=new Set(directionTimes({from:1.3,to:2.5},plan,{prototype:true,outline:plan}).map(t=>Math.round(t*24)));
  assert.ok(partial.has(35)&&partial.has(43)&&partial.has(50));
  assert.ok(!partial.has(26)&&!partial.has(67));
  const one=shot('s');
  const normalize=x=>normalizeShotPlan({fps:24,duration:1,goals,shots:[x]});
  for(const override of [{subject:''},{cause:''},{actionFrame:2},{resultFrame:11},{beforeFrame:-1},{resultFrame:24},{beforeFrame:.5}]){
    assert.throws(()=>normalize({...one,actionContract:{...one.actionContract,...override}}),/关键动作/);
  }
  const {actionContract:omitted,...ordinary}=one;
  const reading={...ordinary,check:{...ordinary.check,question:'牌子上写了哪个出口？',evidence:'text'}};
  assert.equal(normalize(reading).shots[0].check.evidence,'text');
  assert.deepEqual(actionCheckpoints(normalize(reading)),[]);
  assert.throws(()=>normalize({...reading,check:{...reading.check,listen:true}}),/读字题/);
  assert.throws(()=>normalize({...ordinary,check:{...ordinary.check,evidence:'text'}}),/读字题/);
  assert.deepEqual(actionCheckpoints(normalizeShotPlan({fps:24,duration:1,shots:[{id:'title',title:'片头',frames:24}]})),[]);
});

test('正常分镜与试拍链路让独立导演实际收到十二个动作阶段帧，缺图时留下播放请求',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async()=>{
    const root=await mkdtemp(join(tmpdir(),'pixeloop-action-storyboard-'));
    const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
    const handlers=new Map(),attachments=[];
    let showPictures=true,missingVisual=false;
    registerCompositionTools({backend,install:(name,description,schema,handler)=>handlers.set(name,handler),
      canAttachEvidence:async()=>showPictures,attachEvidence:async path=>({evidenceImage:path}),agents:{
        root:async()=>({agent:{id:'independent'},dispose:async()=>{}}),
        main:async(_agent,prompt,_schema,_signal,pictures)=>{
          const payload=JSON.parse(prompt.split('\n').at(-1));
          if(prompt.includes('独立分镜审查员')){
            const conflict=payload.shots.find(s=>s.actionContract?.cause==='只切换标题');
            return {session:'board-editor',value:{reason:'核对关键动作是否能看见',issues:conflict?[{shotId:conflict.id,
              briefQuote:'让观众看到球的实际运动',planQuote:conflict.actionContract.cause,reason:'仅换标题没有呈现运动'}]:[]}};
          }
          if(prompt.includes('匿名试拍')){
            attachments.push({manifest:payload.pictures,files:pictures,risk:payload.prototypeRisk});
            return {session:'trial-selector',value:{verdict:'select',winner:'A',reason:'这一版近景中能看清反弹',
              assessments:['A','B'].map(candidate=>({candidate,at:11/24,observation:'球碰到挡板'}))}};
          }
          assert.match(prompt,/独立影片导演/);
          attachments.push({manifest:payload.pictures,files:pictures});
          return {session:'trial-editor',value:{reason:missingVisual?'待判断运动':'顺序画面中看到方向变化',prototypeIssues:[]}};
        }
      }});
    const call=(name,args)=>handlers.get('pixeloop_'+name)(args,{agent:{id:'author'}});
    const source=color=>'<body style="background:#0e1824;color:'+color+'"><b>●</b><script>window.pixeloopFrame=t=>{const f=Math.floor(t*24+1e-8)%24;const b=document.querySelector("b");b.textContent=f<7?"来球":f<16?"接触":"反弹";b.style.marginLeft=(f<12?f*8:(24-f)*8)+"px"}</script>';
    try{
      const start=await backend.create({title:'追踪反弹',brief:'让观众看到球的实际运动'});
      const save=(state,color)=>backend.save({...state,summary:'球实际改变运动方向',files:[
        {path:'composition.json',content:JSON.stringify({width:320,height:180,duration:4,fps:24,audio:[]})},
        {path:'index.html',content:source(color)}]});
      const v=await save(start,'white');
      const shots=Array.from({length:4},(_,i)=>shot('s'+i));
      const board={...v,duration:4,fps:24,shots,goals};
      const bad=shots.map((s,i)=>i?s:{...s,actionContract:{...s.actionContract,cause:'只切换标题'}});
      await call('plan_shots',{...board,shots:bad});
      assert.equal((await call('verify_shot_plan',v)).verdict,'revise');
      await call('plan_shots',board);
      assert.equal((await call('verify_shot_plan',v)).verdict,'proceed');
      await call('plan_direction',{...v,from:0,to:4,duration:4,goal:'观察反弹',beats:[{at:.5,intent:'球碰到挡板'}],cuts:[]});
      const tested=await call('test_prototype',v);
      const checks=tested.candidate.actionChecks;
      assert.equal(checks.length,4);
      const stageTimes=checks.flatMap(c=>[c.beforeAt,c.actionAt,c.resultAt]);
      for(const c of checks)assert.deepEqual(c.sampled,{before:true,action:true,result:true});
      const evidence=await backend.readEvidenceRun(v.projectId,v.versionId,tested.evidenceRun);
      const samples=new Map(evidence.samples.map(s=>[s.time,s]));
      checks.forEach(c=>[[c.beforeAt,'来球'],[c.actionAt,'接触'],[c.resultAt,'反弹']].forEach(([t,word])=>{
        assert.match(JSON.stringify(samples.get(t).text),new RegExp(word));assert.ok(samples.get(t).image.endsWith('.jpg'));
      }));
      assert.equal((await call('verify_prototype',v)).verdict,'proceed');
      assert.equal(attachments[0].files.length,2);
      const pictureTimes=attachments[0].manifest.flatMap(sheet=>sheet.frames);
      assert.deepEqual(pictureTimes.filter(at=>stageTimes.includes(at)),stageTimes);
      assert.ok(tested.candidate.shotChecks.every(check=>pictureTimes.includes(check.at)));
      const next=await save(v,'yellow');
      await call('test_prototype',next);
      showPictures=false;missingVisual=true;
      const gated=await call('verify_prototype',next);
      assert.equal(gated.verdict,'needs_playback');
      assert.equal(gated.prototypeIssues.length,4);
      showPictures=true;
      const question='球碰到挡板后往哪里走？';
      const riskShots=shots.map((s,i)=>i?s:{...s,check:{...s.check,question}});
      await call('plan_shots',{...board,...next,shots:riskShots,
        prototypeRisk:{shotId:'s0',fromFrame:0,toFrame:96,failure:'反弹方向决定接下来的跟拍'}});
      assert.equal((await call('verify_shot_plan',next)).verdict,'proceed');
      await call('plan_direction',{...next,from:0,to:4,duration:4,goal:'比较两种反弹拍法',beats:[{at:.5,intent:'球碰到挡板'}],cuts:[],
        alternatives:[{id:'near',title:'近景',approach:'挡板挤入画面'},{id:'far',title:'远景',approach:'跟随球轨迹'}]});
      assert.equal((await call('test_prototype',{...next,candidateId:'near'})).actionChecks.length,4);
      const last=await save(next,'pink');
      await call('test_prototype',{...last,candidateId:'far'});
      await call('select_prototype',last);
      const observed=attachments.at(-1);
      assert.equal(observed.risk.question,question);
      assert.deepEqual(observed.manifest.map(sheet=>sheet.kind),['A','A-2','B','B-2']);
      for(const id of ['A','B'])assert.deepEqual(observed.manifest.filter(sheet=>sheet.kind.startsWith(id)).flatMap(sheet=>sheet.frames),stageTimes);
    }finally{await backend.close();await rm(root,{recursive:true,force:true});}
  });

test('一分钟六十镜的完整取证保留全部关键帧及首尾镜头进度',{skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-action-minute-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  try{
    const project=await backend.create({title:'六十镜动作取证',brief:'逐镜确认反弹方向'});
    const current=await backend.save({...project,summary:'一分钟样片',files:[
      {path:'composition.json',content:JSON.stringify({width:320,height:180,duration:60,fps:24,audio:[]})},
      {path:'index.html',content:'<body style="background:#214357;color:white"><b>球</b><script>window.pixeloopFrame=t=>document.querySelector("b").style.marginLeft=80*Math.abs(Math.sin(Math.PI*t))+"px"</script>'}]});
    const shots=Array.from({length:60},(_,i)=>shot('s'+i));
    const plan=await backend.planShots({...current,duration:60,fps:24,goals,shots});
    const captured=await backend.inspect(current);
    const times=new Set(captured.samples.map(item=>item.time));
    assert.ok(times.size>180);
    for(const check of actionCheckpoints(plan))for(const at of [check.beforeAt,check.actionAt,check.resultAt])assert.ok(times.has(at));
    const projectView=await backend.read(current);
    assert.equal(projectView.production.sampled,60);
    assert.equal(projectView.evidence.productionSamples.length,times.size);
    const transport=createHttp(null,null,null,0,null,null,backend);
    try{
      const sample=captured.samples.at(-1);
      assert.match(sample.image,/-\d{3}\.jpg$/);
      const route='/api/compositions/'+current.projectId+'/evidence/'+current.versionId+'/'+sample.image;
      const response=await desktopFetch(transport)(new Request('http://localhost/desktop?'+new URLSearchParams({route})));
      assert.equal(response.status,200);
      assert.equal(response.headers.get('content-type'),'image/jpeg');
      assert.equal(Buffer.from(await response.arrayBuffer()).readUInt16BE(),0xffd8);
    }finally{transport.server.closeAllConnections();await new Promise(resolve=>transport.server.close(resolve));}
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});
