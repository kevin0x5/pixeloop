import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeInput } from '../runtime/domain.mjs';
import { Queue } from '../runtime/loop.mjs';
import { Store } from '../runtime/store.mjs';
import { Renderer } from '../runtime/render.mjs';

test('独立拒绝和总装退回驱动不同范围返工，经验只取通过闭环',{timeout:60000},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pixeloop-loop-test-'));
  const store=new Store(dir);
  const renderer=new Renderer(dir);
  let next=0;
  const rejected=new Set();
  const model={
    capacity:()=>8,
    root:async()=>({agent:{id:'author-lead'},dispose:async()=>{}}),
    main:async(_parent,prompt)=>{
      let value={note:'完成总装检查'};
      if (prompt.startsWith('为 2D')) value={intent:'夜间观测',
        shots:[{title:'观测开始',detail:'检测沿岸信号',intent:'建立信号',seconds:2,motif:'signal'},
          {title:'观测结果',detail:'连续记录建立曲线',intent:'收束记录',seconds:2,motif:'grid'}]};
      if (prompt.startsWith('定位全片反馈')) value={changes:[{second:0,directive:'删去不必要的解释'}]};
      return {session:'author-lead',value};
    },
    child:async(parent,role,prompt,_schema,signal,tool)=>{
      const session='session-'+String(++next);
      if(tool){
        await tool('保持相邻秒的图形运动', {id:session}, signal);
        return {session,value:{note:'镜头完成'}};
      }
      if(role==='任务反思') return {session,value:{lesson:'逐秒字幕只保留在画面中可验证的信息。'}};
      const info=JSON.parse(prompt.split('\n').at(-1));
      if(role==='逐秒制作')
        return {session,parent:parent.id,value:{caption:info.feedback?'观测开始':'',offset:2,emphasis:47}};
      const {goal}=info;
      const category=Number.isInteger(goal.second)&&goal.second===1?'second':goal.export?'film':'';
      if(category && !rejected.has(category)){
        rejected.add(category);
        return {session,value:{verdict:'fail',reason:'字幕需要明确观测动作。'}};
      }
      return {session,value:{verdict:'pass',reason:'检查完成。'}};
    },
  };
  const queue=new Queue(store,renderer,model);
  try{
    const job=store.create(normalizeInput({title:'夜间观测',brief:'请解释如何观察夜间的海岸信号。',
      duration:4,fps:12,shotCount:2,palette:'tide',soundtrack:'none'}));
    await queue.launch(job.id);
    const {job:done,events,checkpoints}=store.progress(job.id);
    assert.equal(done.state,'passed',done.error);
    assert.equal(events.filter(event=>event.phase==='verify-fail').length,2);
    assert.equal(events.filter(event=>event.phase==='rework').length,1);
    assert.equal(events.filter(event=>event.phase==='plan' && event.scope==='shot-02').length,1);
    assert.equal(events.filter(event=>event.phase==='reflection').length,1);
    assert.equal(checkpoints.reflection.sources.length,2);
    assert.equal(checkpoints.delivery.specs.frames,48);
    for(const event of events.filter(e=>e.phase==='verify-pass')) assert.notEqual(event.author,event.reviewer);
  }finally{
    await queue.shutdown();
    store.close();
    await rm(dir,{recursive:true,force:true});
  }
});
