import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setImmediate as turn} from 'node:timers/promises';
import {captureCapacity,CaptureScheduler} from '../runtime/capture-scheduler.mjs';
import {captureRecovery,CaptureTimeout} from '../runtime/capture-connection.mjs';
import {followExport} from '../runtime/composition-exports.mjs';
import {confirmProtectedFrames} from '../runtime/repair-confirmation.mjs';
import {disputedFrames} from '../runtime/composition-repair.mjs';

test('capture limits respect CPU, memory, overrides and a bounded default',()=>{
  const gib=1024**3;
  assert.equal(captureCapacity(12,36*gib,0),4);
  assert.equal(captureCapacity(12,5*gib,9),2);
  assert.equal(captureCapacity(32,64*gib,99),6);
  assert.equal(captureCapacity(2,64*gib,99),2);
  assert.equal(captureCapacity(1,gib,0),1);
});

test('queued captures share slots fairly, cancel promptly and release capacity on failure',async()=>{
  const pool=new CaptureScheduler(2);
  const signal=new AbortController().signal;
  const controller=new AbortController();
  const events=[];
  const usage={active:0,peak:0};
  const heavyUsage={active:0,peak:0};
  const work=(name,group,gate,weight=1,token=signal)=>pool.run({group,weight,signal:token,
    usage:weight===2?heavyUsage:usage},async()=>{
    events.push(name);
    await gate;
  });
  let release,finish;
  const a=work(1,'a',new Promise(resolve=>{release=resolve;}));
  const b=work(2,'a',new Promise(resolve=>{finish=resolve;}));
  const c=work(3,'a');
  const cancelled=work(4,'c',null,1,controller.signal);
  const d=work(5,'b');
  controller.abort();
  await assert.rejects(cancelled,{name:'AbortError'});
  assert.deepEqual(events,[1,2]);
  assert.deepEqual(usage,{active:2,peak:2});
  release();
  await Promise.all([a,c,d]);
  assert.deepEqual(events,[1,2,5,3]);
  const heavy=work(6,'c',null,2);
  await turn();
  assert.equal(events.includes(6),false);
  assert.deepEqual(heavyUsage,{active:0,peak:0});
  finish();
  await Promise.all([b,heavy]);
  await assert.rejects(pool.run({group:'a',signal,weight:2,usage},()=>{throw new Error('failed');}),/failed/);
  await work(7,'b',null,2);
  assert.deepEqual(events,[1,2,5,3,6,7]);
  assert.deepEqual(usage,{active:0,peak:2});
  assert.deepEqual(heavyUsage,{active:0,peak:1});
});

test('a failed draw claims one replay across shards and never replays a cancelled or stale job',async()=>{
  const controller=new AbortController();
  const events=[];
  const recovery=captureRecovery({canRetry:async()=>true,onRetry:part=>events.push(part)});
  const {signal}=controller;
  assert.equal(await recovery.claim(new Error('authored script'),signal),false);
  const fault=new CaptureTimeout('draw');
  assert.deepEqual(await Promise.all([1,2].map(n=>recovery.claim(fault,signal,n))),[true,false]);
  assert.deepEqual(events,[1]);
  assert.equal(await captureRecovery({canRetry:async()=>false}).claim(fault,signal),false);
  await assert.rejects(captureRecovery({canRetry:()=>{controller.abort();return true;}}).claim(fault,signal),{name:'AbortError'});
});

const running=()=>({projectId:randomUUID(),versionId:randomUUID(),id:randomUUID(),
  started:Date.now(),timeoutMs:300000,state:'running'});
test('waiting follows the original export to completion or failure without submitting again',async()=>{
  for(const state of ['failed','completed']){
    const job=running();
    let polls=0;
    const result=await followExport(job,async(project,id)=>{
      assert.equal(project,job.projectId);
      assert.equal(id,job.id);
      return ++polls<2?job:{...job,state};
    },{interval:0});
    assert.equal(result.state,state);
    assert.equal(polls,2);
  }
});
test('a wait cannot switch export or version, outlive its deadline or ignore cancellation',async()=>{
  const job=running();
  for(const key of ['id','projectId','versionId'])
    await assert.rejects(followExport(job,async()=>({...job,[key]:randomUUID()}),{interval:0}),{status:409});
  await assert.rejects(followExport({...job,started:0},async()=>job),{status:408});
  await assert.rejects(followExport(job,()=>assert.fail(),{signal:AbortSignal.abort()}),{name:'AbortError'});
});

const scope={picture:[{start:1,end:2}],total:3,targets:[],probes:[0,1,2],illustration:[]};
const proof=(last='c')=>['a','b',last].map((digest,frame)=>({frame,digest,pixels:digest}));
test('fresh serial captures can clear a bad cache entry but keep a real one-frame spill',async()=>{
  const original=proof(),candidate=proof('bad'),order=[];
  const result=await confirmProtectedFrames({scope,original,candidate,capture:async(side,slice)=>{
    assert.deepEqual(slice.probes,[1,2]);
    assert.equal(slice.fullResolution,true);
    order.push(side);
    return proof();
  }});
  assert.deepEqual(order,[0,1,0,1]);
  assert.deepEqual(result,{confirmed:1,repeated:1});
  assert.deepEqual(disputedFrames(scope,original,candidate),[]);
  candidate[2]=proof('changed')[2];
  await confirmProtectedFrames({scope,original,candidate,capture:async side=>proof(side?'changed':'c')});
  assert.deepEqual(disputedFrames(scope,original,candidate),[2]);
});
test('unstable pixels or missing region evidence cannot be committed as a repair failure',async()=>{
  const original=proof(),candidate=proof('other');
  let reads=0;
  await assert.rejects(confirmProtectedFrames({scope,original,candidate,
    capture:async()=>proof('unstable'+(++reads))}),{status:409});
  assert.deepEqual(original,proof());
  assert.deepEqual(candidate,proof('other'));
  const region={...scope,targets:[{frame:1,lockOutsideAt:true}]};
  await assert.rejects(confirmProtectedFrames({scope:region,original,candidate,capture:async()=>proof()}),{status:409});
});
test('protected regions and disputes beyond the summary limit are checked even across batches',async()=>{
  const probes=Array.from({length:84},(_,i)=>i);
  const region={...scope,total:84,targets:[{frame:1,lockOutsideAt:true}],probes};
  const rows=side=>probes.map(frame=>({frame,digest:String(side),pixels:frame===1?'x':String(side),
    regions:{outside:frame===1?String(side):'same'}}));
  const original=rows(0),candidate=rows(1);
  const result=await confirmProtectedFrames({scope:region,original,candidate,capture:async(side,slice)=>{
    assert.ok(slice.confirmFrames.size<=80);
    return rows(side);
  }});
  assert.equal(result.confirmed,84);
  assert.deepEqual(disputedFrames(region,original,candidate),probes);
});
test('only decoded pixels matter when different PNG encodings represent the same protected frame',async()=>{
  const original=proof(),candidate=proof('other');
  await confirmProtectedFrames({scope,original,candidate,capture:async side=>{
    const frames=proof(side?'other':'c');
    frames[2].pixels='same';
    return frames;
  }});
  assert.deepEqual(disputedFrames(scope,original,candidate),[]);
});

test('template import during live capture does not tear down the active browser',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const {NativeComposition}=await import('../runtime/native-composition.mjs');
  const {exportCommunityTemplate}=await import('../runtime/composition-interop.mjs');
  const {availableChromium}=await import('../runtime/composition-render.mjs');
  const root=await mkdtemp(join(tmpdir(),'pixeloop-active-page-'));
  const api=new NativeComposition({root,chromium:availableChromium(),ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  const WS=globalThis.WebSocket;
  let imported,closed=0;
  t.after(async()=>{
    globalThis.WebSocket=WS;
    await imported;
    await api.close();
    await rm(root,{recursive:true,force:true});
  });
  const film=await api.createCreative({kind:'film',title:'山间咖啡',brief:'清晨手冲，从研磨到第一滴咖啡',duration:8,withMusic:false});
  const template=await exportCommunityTemplate(api.version(film.projectId,film.versionId),await api.state(film.projectId));
  globalThis.WebSocket=class extends WS{
    send(message){
      const result=super.send(message);
      if(!imported&&message.includes('"Page.captureScreenshot"')){
        imported=turn().then(()=>api.importExternal({kind:'template',content:JSON.stringify(template)}));
        imported.catch(()=>{});
      }
      if(message.includes('"Browser.close"'))closed++;
      return result;
    }
  };
  const {projectId,revision,versionId}=film;
  const report=await api.inspect({projectId,revision,versionId,refresh:true,times:[.1,1,2,3,4,5,6,7]});
  assert.ok(await imported);
  assert.equal(report.samples.length,8);
  assert.equal(closed,0);
});

test('a disconnected drawing page recovers only its uncommitted piece under the original export ID',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const {NativeComposition}=await import('../runtime/native-composition.mjs');
  const {availableChromium}=await import('../runtime/composition-render.mjs');
  const root=await mkdtemp(join(tmpdir(),'pixeloop-replay-'));
  const api=new NativeComposition({root,chromium:availableChromium(),ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  const WS=globalThis.WebSocket;
  t.after(async()=>{
    globalThis.WebSocket=WS;
    await api.close();
    await rm(root,{recursive:true,force:true});
  });
  const draft=await api.create({title:'Motion',brief:'A moving shape',options:{duration:4,fps:24,resolution:'720p',mode:'fast'}});
  const {projectId,revision,versionId}=await api.saveScenes({...draft,brand:{name:'Shapes',style:'keynote'},scenes:[
    {id:'start',title:'Move',layout:'title',frames:48,transition:'cut',objects:[
      {id:'dot',kind:'part',label:'Light',color:'#49b0d5',x:.56,y:.42,size:.12,keyframes:[{frame:9,x:.72},{frame:44,x:.56}]}]},
    {id:'rest',title:'Rest',layout:'title',frames:48,transition:'cut'},
  ]});
  const draws=[];
  let cut=false;
  globalThis.WebSocket=class extends WS{
    send(message){
      const match=JSON.parse(message).params?.expression?.match(/^window\.pixeloopCapture\(([0-9.]+)\)$/);
      if(match){
        const frame=Math.round(Number(match[1])*24);
        draws.push(frame);
        if(!cut&&frame===36&&draws.length>=30){
          cut=true;
          this.close();
          return;
        }
      }
      return super.send(message);
    }
  };
  const job=await api.exportLocal({projectId,revision,versionId,audio:'silent',workers:1,waitSeconds:0});
  const result=await api.waitForExport(job);
  assert.equal(cut,true);
  assert.equal(result.id,job.id);
  assert.equal(result.state,'completed',result.error);
  assert.equal(result.current,true);
  assert.deepEqual(result.recoveryPart,{start:30,count:30});
  assert.equal(draws.filter(n=>n===15).length,1);
  assert.equal(draws.filter(n=>n===33).length,2);
  assert.equal(result.checks.frames,96);
  assert.equal(result.checks.decode,true);
});
