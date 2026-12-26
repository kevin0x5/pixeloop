import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeInput } from '../runtime/domain.mjs';
import { Queue } from '../runtime/loop.mjs';
import { Renderer } from '../runtime/render.mjs';
import { Store } from '../runtime/store.mjs';

async function fixture(t,{capacity=3,repairCaption,inspect}) {
  const dir=await mkdtemp(join(tmpdir(),'pixeloop-template-recovery-'));
  const store=new Store(dir),renderer=new Renderer(dir);
  let calls=0,reviewers=0,peak=0,active=0;
  const authored=[],receipts=[];
  const model={capacity:()=>capacity,root:async()=>{calls++;return {agent:{id:'lead'},dispose:async()=>{}};},
    main:async(parent,prompt)=>{
      calls++;
      let value={note:'已核对'};
      if(prompt.startsWith('为 2D'))value={intent:'说明测量过程',shots:[
        {title:'取样',detail:'取一枚砝码',intent:'选择',seconds:2,motif:'grid'},
        {title:'测量',detail:'等待读数稳定',intent:'观察',seconds:2,motif:'bars'},
        {title:'记录',detail:'写下读数',intent:'结果',seconds:2,motif:'signal'}]};
      if(prompt.startsWith('定位全片反馈'))value={changes:[]};
      return {session:parent.id,value};
    },
    child:async(parent,role,prompt,schema,signal,tool)=>{
      const session='test-'+(++calls);
      active++;peak=Math.max(peak,active);
      try{
        if(tool){await tool('匀速移动',{id:session},signal);return {session,value:{note:'完成'}};}
        if(role==='任务反思')return {session,value:{lesson:''}};
        const data=JSON.parse(prompt.split('\n').at(-1));
        if(role==='逐秒制作'){
          authored.push(data.second);
          return {session,value:{caption:data.second===0?(data.previous&&repairCaption!==undefined?repairCaption:'待修字幕'):'',emphasis:45,offset:2}};
        }
        if(data.goal.export)reviewers++;
        const value=await inspect?.({data,reviewers,queue,store,id:job.id,receipts})??{verdict:'pass',reason:'通过',category:'other',targets:[]};
        receipts.push({goal:data.goal,frames:data.evidence.frames.map(f=>f.frame),palette:data.evidence.sampledPalette,verdict:value.verdict});
        return {session,value};
      }finally{active--;}
    }};
  const job=store.create(normalizeInput({title:'记录读数',brief:'说明如何用砝码记录读数',duration:6,fps:12,palette:'cobalt',
    shotCount:3,soundtrack:'none',templateId:'process-explainer',templateVersion:1}));
  const queue=new Queue(store,renderer,model);
  t.after(async()=>{await queue.shutdown();store.close();await rm(dir,{recursive:true,force:true});});
  await queue.launch(job.id);
  return {id:job.id,queue,store,receipts,authored,counts:()=>({calls,peak,reviewers}),
    progress:()=>store.progress(job.id),resume:async()=>{queue.resume(job.id);await queue.current.pending;}};
}
const reject={verdict:'fail',reason:'删除第零秒字幕',category:'copy',targets:[{second:0,reason:'删除字幕'}]};

test('原样返工不会交付，先检查 Harness 容量',async(t)=>{
  const one=await fixture(t,{capacity:1});
  assert.equal(one.progress().job.state,'blocked');
  assert.equal(one.counts().calls,0);
  const result=await fixture(t,{capacity:2,inspect:({data,reviewers})=>data.goal.export&&reviewers===1?reject:null});
  assert.equal(result.progress().job.state,'blocked');
  assert.equal(result.counts().reviewers,1);
  assert.ok(result.counts().peak<=2);
  assert.equal(result.progress().checkpoints.delivery,undefined);
  assert.match(result.progress().job.error,/相同/);
});

test('返工中暂停后复用已修的秒，重新验镜再交付',async(t)=>{
  let paused=false;
  const result=await fixture(t,{repairCaption:'',inspect:({data,reviewers,queue,id})=>{
    if(data.goal.export&&reviewers===1)return reject;
    if(!paused&&reviewers===1&&data.goal.slices?.[0].caption===''){
      paused=true;queue.stop(id);
    }
  }});
  const atPause=result.progress();
  assert.equal(atPause.job.state,'paused');
  assert.equal(atPause.checkpoints['second-0'].slice.caption,'');
  assert.equal(atPause.checkpoints['shot-01'],undefined);
  assert.ok(atPause.checkpoints['pending-shot-01']);
  const before=atPause.checkpoints.modelCalls;
  const calls=result.counts().calls;
  const authors=result.authored.length;
  await result.resume();
  const {job,checkpoints}=result.progress();
  assert.equal(job.state,'passed',job.error);
  assert.ok(before>0);
  assert.equal(checkpoints.modelCalls,before+result.counts().calls-calls-1);
  assert.equal(authors,result.authored.length);
  assert.equal(checkpoints['pending-shot-01'],undefined);
  assert.equal(checkpoints['shot-01'].slices[0].caption,'');
  assert.equal(checkpoints.delivery.project.shots[0].slices[0].caption,'');
});

test('已用完的片级调用预算在续跑时仍生效',async(t)=>{
  const result=await fixture(t,{inspect:({data,queue,store,id})=>{
    if(!data.goal.export)return null;
    const job=store.get(id);
    const limit=3*(2*job.input.duration+2*job.input.shotCount+10);
    store.save(id,job.generation,'modelCalls',limit);
    queue.stop(id);
  }});
  assert.equal(result.progress().job.state,'paused');
  const before=result.counts().calls;
  const budget=result.store.checkpoint(result.id,'modelCalls');
  await result.resume();
  assert.equal(result.progress().job.state,'blocked');
  assert.match(result.progress().job.error,/累计模型调用预算/);
  assert.equal(result.counts().calls,before+1);
  assert.equal(result.store.checkpoint(result.id,'modelCalls'),budget);
});

test('确切动作补证使用新相邻帧，缺少声音证据恢复后也不会原样重审',async(t)=>{
  const more=await fixture(t,{inspect:({data,reviewers})=>data.goal.export&&reviewers===1?
    {verdict:'needs_evidence',reason:'补看第二秒连续位置',category:'motion',targets:[{second:2,reason:'轨迹'}]}:null});
  assert.equal(more.progress().job.state,'passed');
  const [sampled,enlarged]=more.receipts.filter(r=>r.goal.export);
  assert.ok(enlarged.frames.length>sampled.frames.length);
  assert.ok(Array.from({length:12},(_,i)=>24+i).every(frame=>enlarged.frames.includes(frame)));
  assert.ok(enlarged.palette.colors.some(c=>c.rgb==='#172756'&&c.percent>0));
  const sound=await fixture(t,{inspect:({data})=>data.goal.export?
    {verdict:'needs_evidence',reason:'请试听真实配乐',category:'media',targets:[]}:null});
  assert.equal(sound.progress().job.state,'blocked');
  await sound.resume();
  assert.equal(sound.counts().reviewers,1);
  assert.equal(sound.progress().job.state,'blocked');
});

test('恢复历史工程时核对父镜与已修逐秒记录',async(t)=>{
  let oldShot,paused=false;
  const result=await fixture(t,{repairCaption:'',inspect:({data,reviewers,queue,store,id})=>{
    if(data.goal.export&&reviewers===1){oldShot=store.checkpoint(id,'shot-01');return reject;}
    if(!paused&&reviewers===1&&data.goal.slices?.[0].caption===''){paused=true;queue.stop(id);}
  }});
  // Older versions kept this accepted shot after the repaired child checkpoint was saved.
  result.store.db.prepare('DELETE FROM checkpoints WHERE job=? AND key=?').run(result.id,'pending-shot-01');
  result.store.db.prepare('INSERT INTO checkpoints(job,key,data) VALUES(?,?,?)').run(result.id,'shot-01',JSON.stringify(oldShot));
  await result.resume();
  assert.equal(result.progress().job.state,'passed');
  assert.equal(result.progress().checkpoints.delivery.project.shots[0].slices[0].caption,'');
  assert.equal(result.authored.filter(s=>s===0).length,2);
});
