import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dependents, draftSlices, duplicateCaptions, manifest, normalizeInput, reviseStoryboard, sliceImpact, storyboard } from '../runtime/domain.mjs';
import { Renderer } from '../runtime/render.mjs';
import { Store } from '../runtime/store.mjs';

const input=normalizeInput({title:'海岸观测',brief:'请记录沿岸昼夜信号',duration:4,fps:13,shotCount:2,palette:'tide',soundtrack:'pulse'});
const plan=storyboard(input,{intent:'连续观测',shots:[
  {title:'沿海信号',detail:'信号沿海岸向远处输出',intent:'信号展示',seconds:2,motif:'signal'},
  {title:'留下时间记录',detail:'同一地点的长期变化',intent:'长期记录',seconds:2,motif:'bars'},
]});
const baseline=manifest(input,plan);
const editLast=patch=>manifest(input,plan,{'shot-01':draftSlices(plan.shots[0]).map(slice=>slice.second===1?{...slice,...patch}:slice)});
const frames=(length)=>Array.from({length},(_,i)=>i);
const fixtures=()=>{
  const root=mkdtempSync(join(tmpdir(),'pixeloop-test-'));
  const cleanup=()=>rmSync(root,{recursive:true,force:true});
  return {root,cleanup};
};

test('自定义帧率和镜头边界保持准确',()=>{
  assert.equal(input.fps,13);
  assert.deepEqual(plan.shots.map(({start,end})=>[start,end]),[[0,2],[2,4]]);
  const revised=reviseStoryboard({...input,edits:[{},{title:'记录这一刻'}]},plan);
  assert.equal(revised.shots[1].title,'记录这一刻');
  assert.equal(revised.shots[1].start,2);
  assert.deepEqual(dependents(baseline,manifest(input,revised)),[[26,52]]);
});

test('逐秒依赖覆盖前一秒插值和下一镜头叠化，跨镜头假修被拒绝',()=>{
  assert.deepEqual(sliceImpact(baseline,editLast({caption:'观测启动'}),'shot-01',1),[[13,26]]);
  assert.deepEqual(sliceImpact(baseline,editLast({offset:30}),'shot-01',1),[[0,30]]);
  for (const tamper of [
    project=>{project.shots[1].title='替换了保留标题';},
    project=>{project.shots[1].slices[1].caption='在另一镜头插字幕';},
    project=>{project.palette[0]='#000000';},
    project=>{project.shots[0].slices[0].offset=20;},
  ]) {
    const candidate=structuredClone(editLast({caption:'观测启动'}));
    tamper(candidate);
    assert.throws(()=>sliceImpact(baseline,candidate,'shot-01',1),/保持项/);
  }
});

test('全片识别跨镜头重复文案并保留第一次出现',()=>{
  const project=structuredClone(baseline);
  project.shots[0].slices[0].caption='沿岸 信号！';
  project.shots[1].slices[0].caption='沿岸信号';
  project.shots[1].slices[1].caption='沿岸信号。';
  assert.deepEqual(duplicateCaptions(project).map(check=>[check.first,check.second]),[[0,2],[0,3]]);
});

test('全量像素对照覆盖自动依赖并校验真实 MP4 的帧率、音轨和文件完整性',{timeout:40000},async()=>{
  const {root,cleanup}=fixtures();
  try {
    const renderer=new Renderer(root);
    const all=frames(52);
    const before=await renderer.fingerprint('test',baseline,all);
    const variants=[editLast({caption:'观测启动'}),editLast({offset:30})];
    for(const [index,candidate] of variants.entries()){
      const impact=sliceImpact(baseline,candidate,'shot-01',1);
      const after=await renderer.fingerprint('test',candidate,all);
      const actual=after.frames.filter((frame,i)=>frame.pixel_sha!==before.frames[i].pixel_sha).map(f=>f.frame);
      assert.equal(actual.some(frame=>frame>=26),index===1,'只有图形改动可以影响下一镜头');
      assert.ok(closeEvery(actual,impact), '局部复验覆盖所有全量对照的变化');
      const affectedCount=impact.reduce((sum,[a,b])=>sum+b-a,0);
      assert.ok(affectedCount<all.length/1.5);
      assert.equal(after.violations.length,0);
    }
    const delivery=await renderer.export('test',variants[0],'final',null,AbortSignal.timeout(30000));
    assert.deepEqual(delivery.specs,{width:768,height:432,frames:52,fps:13,duration:4,audio:true,decode:true});
    assert.equal(await renderer.validArtifact('test',delivery),true);
    assert.equal(await renderer.validArtifact('test',{...delivery,digest:'wrong'}),false);
  } finally { cleanup(); }
});

test('直接渲染 1080p60 并复核像素尺寸与帧率',{timeout:60000},async()=>{
  const {root,cleanup}=fixtures();
  try {
    const renderer=new Renderer(root);
    const hd={...baseline,resolution:'1080p',styleId:'minimal-product',fps:60};
    const original=(await renderer.fingerprint('hd',{...baseline,fps:60},[0,120]));
    const proof=await renderer.fingerprint('hd',hd,[0,120]);
    assert.deepEqual(proof.violations,[]);
    assert.deepEqual(proof.frames[0].detail.visible,['信号沿海岸向远处输出']);
    assert.deepEqual(proof.frames[0].caption.visible,[]);
    assert.deepEqual(proof.frames.map(f=>f.center),original.frames.map(f=>f.center));
    assert.notEqual(proof.frames[0].pixel_sha,original.frames[0].pixel_sha);
    const asset=await renderer.export('hd',hd,'final',null,AbortSignal.timeout(50000));
    assert.deepEqual(asset.specs,{width:1920,height:1080,frames:240,fps:60,duration:4,audio:true,decode:true});
  } finally { cleanup(); }
});

function closeEvery(actual,ranges){
  return actual.every(frame=>ranges.some(([start,end])=>frame>=start&&frame<end));
}

test('恢复检查点，拒绝旧一轮结果，并将交付和通过状态原子提交',()=>{
  const {root,cleanup}=fixtures();
  let store;
  try {
    store=new Store(root);
    const job=store.create(input);
    const generation=store.start(job.id);
    store.save(job.id,generation,'plan',plan);
    assert.throws(()=>new Store(root),/另一个进程/);
    store.close();
    store=new Store(root);
    assert.equal(store.get(job.id).state,'paused');
    assert.deepEqual(store.checkpoint(job.id,'plan'),plan);
    const current=store.start(job.id);
    assert.throws(()=>store.save(job.id,generation,'plan',{}),/迟到结果/);
    store.deliver(job.id,current,{version:'v-test'});
    assert.equal(store.get(job.id).state,'passed');
    assert.equal(store.checkpoint(job.id,'delivery').version,'v-test');
    assert.equal(store.progress(job.id).events.at(-1).phase,'passed');
  } finally { store?.close(); cleanup(); }
});

test('全局候选需要同一类别在独立项目重复出现，派生修订不多计',()=>{
  const {root,cleanup}=fixtures();
  const store=new Store(root);
  const finish=(parent=null)=>{
    const job=store.create(input,parent);
    const generation=store.start(job.id);
    store.save(job.id,generation,'reflection',{text:'合并重复字幕',category:'copy',sources:[2]});
    store.deliver(job.id,generation,{version:'v-test'});
    return job.id;
  };
  try {
    const original=finish();
    finish(original);
    assert.equal(store.globalReflections().length,0);
    finish();
    assert.deepEqual(store.globalReflections().map(({category,projects,status})=>({category,projects,status})),
      [{category:'copy',projects:2,status:'requires-independent-replay'}]);
  } finally { store.close(); cleanup(); }
});
