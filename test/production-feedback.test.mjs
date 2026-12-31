import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {productionFeedback} from '../runtime/production-feedback.mjs';
import {desktopFetch} from '../runtime/desktop-bridge.mjs';

function fixture(){
  const received=[],session='video-edit';
  const agent={session:{id:session},status:'running',steer(message){received.push(message);}};
  const feedback=productionFeedback(),controller=new AbortController();
  feedback.enter(agent,1,controller.signal,[]);
  const project={projectId:randomUUID(),versionId:randomUUID()};
  const target=feedback.describe(session,project,{bound:true,stage:'review'});
  const send=text=>({...target,text,requestId:randomUUID(),session});
  return {received,agent,controller,session,project,feedback,target,send};
}

test('制作中追加多条意见，先前的工具可正常结束，后续调用等到意见进入下一步',async()=>{
  const {feedback,agent,controller,received,send,target,session,project}=fixture();
  const first=send('第十秒标题左移');
  const current=Promise.resolve('本轮完成');
  const receipt=feedback.deliver(first,target);
  assert.equal(receipt.accepted,true);
  assert.deepEqual(feedback.deliver(first,target),receipt);
  assert.ok(feedback.deliver(send('第十五秒不变'),target).accepted);
  assert.equal(await current,'本轮完成');
  assert.equal(controller.signal.aborted,false);
  assert.deepEqual(received.map(m=>m.content[0].text),['第十秒标题左移','第十五秒不变']);
  assert.ok(received.every(m=>m.source.kind==='user'&&m.role==='user'));
  assert.equal(feedback.defer(agent),true);
  assert.equal(feedback.describe(session,project,{bound:true}).pending,2);
  feedback.enter(agent,1,controller.signal,[received[0]]);
  assert.equal(feedback.defer(agent),true);
  feedback.enter(agent,1,controller.signal,[received[1]]);
  assert.equal(feedback.defer(agent),false);
  assert.equal(feedback.defer(undefined),false);
});

test('过期画面、空消息、错会话、取消或已结束的任务都不能发起新请求',()=>{
  const {feedback,agent,controller,received,send,target,session,project}=fixture();
  const request=send('慢一点');
  for(const change of [{text:' '},{session:'other'},{versionId:randomUUID()},{projectId:'other'},{key:randomUUID()}])
    assert.ok(feedback.deliver({...request,...change},target).error);
  assert.equal(feedback.describe(session,project,{bound:false,stage:'review'}),undefined);
  agent.status='idle';
  assert.ok(feedback.deliver(request,target).error);
  agent.status='running';
  controller.abort();
  assert.ok(feedback.deliver(request,target).error);
  feedback.enter(agent,2,new AbortController().signal,[]);
  assert.ok(feedback.deliver(request,target).error);
  feedback.leave(agent);
  assert.equal(feedback.describe(session,project,{bound:true}),undefined);
  assert.equal(received.length,0);
});

test('追加意见限桌面工作台，拒绝跨站、缺少操作头的请求和沙箱内容',async()=>{
  const {feedback,received,send,target}=fixture();
  const gateway=desktopFetch({feedback:{submit:data=>feedback.deliver(data,target)}});
  const submit=(headers)=>gateway(new Request('http://dsh.internal/api/pixeloop/desktop?route=/api/production-feedback',{
    method:'POST',headers,body:JSON.stringify(send('保持原声'))}));
  const ok={'x-pixeloop-intent':'studio'};
  for(const headers of [{},{...ok,origin:'null'},{...ok,'sec-fetch-site':'cross-site'}])
    assert.equal((await submit(headers)).status,403);
  assert.equal(received.length,0);
  assert.equal((await submit(ok)).status,200);
  assert.equal(received.length,1);
});

test('桌面桥交给同一轮的下一步，模型收到之前旧计划不能启动下一次工具',async t=>{
  const {mkdtemp,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {apply}=await import('../runtime/plugin.mjs');
  const temp=await mkdtemp(join(tmpdir(),'pl-steer-'));
  const data=process.env.PIXELOOP_DATA,port=process.env.PIXELOOP_PORT;
  process.env.PIXELOOP_DATA=temp;
  process.env.PIXELOOP_PORT='0';
  const listeners={},tools={},cleanups=[];
  let call;
  t.after(async()=>{
    for(const clean of cleanups.reverse())await clean();
    await rm(temp,{recursive:true,force:true});
    for(const [k,v] of Object.entries({PIXELOOP_DATA:data,PIXELOOP_PORT:port})){
      if(v===undefined)delete process.env[k];else process.env[k]=v;
    }
  });
  const ctx={
    logger:()=>console,on:(event,fn)=>{listeners[event]=fn;},
    effect:run=>{const off=run();if(typeof off==='function')cleanups.push(off);},
    tools:{register(tool){tools[tool.name]=tool;}},
    get:key=>key==='connection'?{fetch:{register(route){call=route.fetch;}}}:null,
    inject:(_,init)=>init(ctx)
  };
  apply(ctx);
  const {agent,session,controller,received}=fixture();
  const step=(step,messages)=>listeners['agent/pre-step']({agent,messages,turn:3,step,signal:controller.signal},
    async()=>({kind:'enter',messages}));
  await step(1,[{source:{kind:'user'},content:'用 Pixeloop 制作一个视频'}]);
  const request=async(route,data)=>call(new Request('http://dsh.internal/api/pixeloop/desktop?'+new URLSearchParams({route,session}),
    data?{method:'POST',headers:{'x-pixeloop-intent':'studio'},body:JSON.stringify(data)}:{}));
  const current=await (await request('/api/composition-session')).json();
  assert.ok(current.feedback?.key);
  const note={...current.feedback,requestId:randomUUID(),session,text:'开场改成夜景'};
  assert.equal((await request('/api/production-feedback',note)).status,200);
  assert.equal(received[0].content[0].text,note.text);
  assert.equal((await tools.pixeloop_open.execute({},{agent})).status,'feedback_pending');
  const result=await step(2,received);
  assert.equal(result.messages[0].content[0].text,note.text);
  assert.ok((await tools.pixeloop_open.execute({},{agent})).url);
  listeners['agent/status']({agent,status:'idle'});
  assert.equal((await request('/api/production-feedback',note)).status,409);
});

test('分镜修改按镜头定位，单镜和多镜各送达一次，计划变动时整组保留',()=>{
  const {feedback,project,target,send,received,agent,controller}=fixture();
  const shots=['开头','示范','收尾'].map((title,i)=>({id:'shot-'+i,title,from:2*i,to:2*i+2,action:'动作 '+i}));
  const refs=shots.map((shot,i)=>({...shot,number:i+1}));
  project.production={shots};
  const single={...send('只改示范'),shotRefs:[refs[1]]};
  const multiple={...send('调整开头和收尾'),shotRefs:[refs[0],refs[2]]};
  const submit=arg=>feedback.deliver(arg,target,project);
  assert.ok(submit(single).accepted);
  assert.equal(submit(single).id,submit(single).id);
  assert.equal(received.length,1);
  feedback.enter(agent,1,controller.signal,received);
  assert.equal(feedback.defer(agent),false);
  for(const shotRefs of [[],{},[null],[refs[1],refs[1]],[refs[2],refs[0]],[{...refs[0],number:0}],
      [refs[0],{...refs[2],id:'other'}],[refs[0],{...refs[2],to:7}],[{...refs[1],title:'换镜'}]])
    assert.match(submit({...multiple,shotRefs}).error,/分镜已更新/);
  shots[2].action='新动作';
  assert.ok(submit(multiple).error);
  assert.equal(received.length,1);
  assert.equal(feedback.defer(agent),false);
  shots[2].action=refs[2].action;
  shots[0].status='sampled';
  assert.ok(submit(multiple).accepted);
  assert.equal(submit(multiple).id,submit(multiple).id);
  assert.deepEqual(received.map(x=>x.content[0].text),['只改示范','调整开头和收尾']);
  assert.equal(feedback.defer(agent),true);
  assert.equal(controller.signal.aborted,false);
});
