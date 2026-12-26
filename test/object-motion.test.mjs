import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { availableChromium, inspectComposition } from '../runtime/composition-render.mjs';
import { compileObjects, compileTransition } from '../runtime/composition-objects.mjs';
import { createObjectSampler } from '../runtime/object-motion.mjs';
import { repairCandidateProbes, repairScope } from '../runtime/composition-repair.mjs';
import { instantiateBlock } from '../runtime/composition-blocks.mjs';
import { verifyObjectMotion } from '../runtime/object-inspection.mjs';

const marker={id:'part-a',label:'工件',kind:'marker',x:.60,y:.70,size:.16,color:'#85d6b6'};
const joint={id:'arm',kind:'joint',label:'手臂',color:'#eaba67',x:.7,y:.48,size:.12,
  keyframes:[{frame:40,x:.73,timing:'pass'}],
  joint:{upper:.21,lower:.22,bend:-1,tip:{x:.75,y:.66,keyframes:[{frame:28,x:.81,y:.65,timing:'pass'}]},
    supports:[{from:8,through:25}]}};
const carried={...marker,x:.61,y:.67,holds:[{joint:'arm',from:8,through:25}],keyframes:[{frame:52,x:.87,y:.77,timing:'pass'}]};
const compiled=(objects)=>compileObjects(objects,[],60);

test('motion sampling preserves older pacing, supports world contacts and releases a prop from its grip point',()=>{
  const sampler=createObjectSampler(960,540);
  const [smooth,straight,stop,impact,hold]=[undefined,'pass','stop','impact','hold'].map(timing=>
    compiled([{...marker,x:.1,keyframes:[{frame:30,x:.9,...(timing&&{timing})}]}])[0]);
  const p=(o,frame)=>sampler.poseIn({objects:[o]},o,frame).x;
  assert.ok(Math.abs(p(smooth,7)-.1-.8*(7/30)**2*(3-2*7/30))<1e-8);
  assert.deepEqual([straight,stop,impact,hold].map(o=>Math.round(100*p(o,15))),[50,70,30,10]);
  const scene={objects:compiled([joint,carried])};
  const [arm,prop]=scene.objects;
  const anchor=sampler.limb(arm,8).tip;
  for(let frame=8;frame<=25;frame++){
    const grip=sampler.poseIn(scene,prop,frame);
    assert.ok(Math.hypot(grip.x*960-anchor.x,grip.y*540-anchor.y)<1e-7);
    const geometry=sampler.limb(arm,frame);
    assert.ok(Math.abs(Math.hypot(geometry.elbow.x-geometry.root.x,geometry.elbow.y-geometry.root.y)-.21*540)<1e-7);
  }
  const first=sampler.poseIn(scene,prop,26), end=sampler.poseIn(scene,prop,52);
  assert.ok(Math.abs(first.x-(anchor.x/960+(.87-anchor.x/960)/27))<1e-8);
  assert.equal(end.x,.87);
  const [again]=compiled([{...joint,joint:{...joint.joint,supports:[{from:3,through:12},{from:14,through:19}]}}]);
  const [once]=compiled([{...joint,joint:{...joint.joint,supports:[{from:3,through:12}]}}]);
  assert.deepEqual(sampler.limb(again,14).goal,sampler.limb(once,14).goal);
  assert.deepEqual(sampler.limb(again,19).goal,sampler.limb(once,14).goal);
  assert.throws(()=>compiled([carried]),/关节/);
});

test('cross-shot correspondence is explicit and one to one',()=>{
  const from=compiled([marker]), objects=compiled([{...marker,id:'exploded',kind:'part',matchFrom:marker.id}]);
  const match={transition:'match',carry:['exploded'],frames:60};
  const link=compileTransition(match,{objects:from},objects,30);
  assert.deepEqual(link.mapped,[{from:marker.id,to:'exploded'}]);
  assert.throws(()=>compileTransition({...match,transition:'cut'},{objects:from},objects,30),/接续/);
  assert.throws(()=>compileTransition({...match,carry:['exploded','second']},{objects:from},
    [...objects,{...objects[0],id:'second'}],30),/接续/);
});

test('speed checks reject a frozen object and an eased midpoint masquerading as constant travel',async()=>{
  const scene={startFrame:0,link:{carry:[]},objects:compiled([{...marker,x:.1,keyframes:[{frame:40,x:.9,timing:'pass'}]}])};
  for(const progress of [()=>0,t=>t*t*(3-2*t),t=>t]){
    let frame=0;
    const node={dataset:{objectId:marker.id},querySelector:()=>null,getBoundingClientRect:()=>({
      left:100*(.1+.8*progress(frame/40))-.5,top:.7*100-.5,width:1,height:1})};
    const window={pixeloopDrawFrame:t=>{frame=t*30;}};
    const document={querySelector:()=>({getBoundingClientRect:()=>({left:0,top:0,width:100,height:100})}),querySelectorAll:()=>[node]};
    const issues=[];
    const checks=await verifyObjectMotion({scenePlan:{scenes:[scene]},fps:30},code=>runInNewContext(code,{window,document}),issue=>issues.push(issue));
    assert.equal(checks[0].samples,5);
    assert.equal(issues.length,progress(.25)===.25?0:1);
  }
});

test('返工逐帧检验受影响镜头和有依赖的下一镜，跳过无依赖的稳定镜头',()=>{
  const scene=(id,startFrame,objects)=>({id,startFrame,endFrame:startFrame+144,frames:144,objects,link:{type:'cut',frames:0,carry:[]}});
  const original=scene('indicator',576,compiled([marker]));
  const modified=scene('indicator',576,compiled([{...marker,keyframes:[
    {frame:37,x:.87,timing:'hold'},{frame:38,x:marker.x,timing:'hold'}]}]));
  const film=s=>({duration:30,fps:24,scenePlan:{brand:{},scenes:[s]}});
  const scope=repairScope(film(original),[{channel:'picture',from:12,to:18,at:13,criterion:'修订速度'}]);
  assert.equal(scope.probes.includes(613),true);
  for(const [a,b] of [[original,modified],[modified,original]]){
    const probes=repairCandidateProbes(scope,film(a),film(b));
    assert.ok([612,613,614].every(f=>probes.includes(f)));
    assert.equal(probes.includes(102),false);
  }
  const first=scene('elsewhere',0,compiled([marker]));
  const changed={...first,objects:compiled([{...marker,x:.70}])};
  const downstream={...scene('alias',144,compiled([{...marker,id:'second',matchFrom:marker.id}])),link:{type:'match',frames:17,carry:['second']}};
  const cross=s=>({duration:30,fps:24,scenePlan:{brand:{},scenes:[s,downstream]}});
  const remote=repairCandidateProbes(scope,cross(first),cross(changed));
  for(let frame=143;frame<288;frame++)assert.ok(remote.includes(frame));
  const removedLink={...cross(first),scenePlan:{brand:{},scenes:[first,{...downstream,link:{type:'cut',frames:0,carry:[]}}]}};
  const cut=repairCandidateProbes(scope,cross(first),removedLink);
  for(let frame=143;frame<=161;frame++)assert.ok(cut.includes(frame));
  const example=instantiateBlock('lift-release','exercise',24);
  assert.equal(compileObjects(example.objects,[],example.frames)[1].kind,'ball');
});

test('rendered part motion, support and transfer survive direct seeks and catch unreachable supports',
  {skip:!process.env.PIXELOOP_TEST_NATIVE},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-structured-motion-'));
  try{
    const mover={...marker,x:.1,keyframes:[{frame:15,x:.5,timing:'pass'},{frame:30,x:.9,timing:'pass'}]};
    const scenes=[{id:'travel',title:'穿过中线',transition:'cut',frames:60,objects:[mover]},
      {id:'support',title:'握持与释放',transition:'cut',frames:60,objects:[joint,carried]},
      {id:'detail',title:'部件展开',transition:'match',carry:['exploded'],frames:60,
        objects:[{...marker,id:'exploded',kind:'part',matchFrom:marker.id,x:.79,y:.65,size:.24}]}];
    async function inspect(scenes){
      await writeFile(join(root,'composition.json'),JSON.stringify({width:960,height:540,fps:30,duration:scenes.length*2,scenes}));
      return inspectComposition({root,chromium:process.env.PIXELOOP_CHROMIUM??availableChromium(),times:[.5],saveImage:async()=>null,
        directionProbes:[7,8,14,15,16,22,23].map(frame=>({at:frame/30,subject:marker.id}))});
    }
    const result=await inspect(scenes);
    assert.deepEqual(result.issues,[]);
    assert.ok(result.motionChecks.some(c=>c.kind==='hold'&&c.maxErrorPixels<.1));
    assert.ok(result.motionChecks.some(c=>c.kind==='support'&&c.maxErrorPixels<.1));
    const center=s=>{const [x,,w]=s.boxes[0];return (x+w/2)*960;};
    const centers=result.subjects.map(center);
    // Public subject boxes are rounded to one thousandth of the viewport.
    for(const [a,b] of [[0,1],[2,3],[3,4],[5,6]])assert.ok(Math.abs(centers[b]-centers[a]-25.6)<1,centers.join(','));
    assert.ok(result.continuity.some(point=>point.objects.includes('exploded')));
    const broken={...joint,joint:{...joint.joint,upper:.016,lower:.016}};
    const bad=await inspect([{...scenes[1],objects:[broken,carried]}]);
    assert.ok(bad.issues.some(i=>i.kind==='objectMotion'&&i.reason.includes('支撑')));
  }finally{await rm(root,{recursive:true,force:true});}
});
