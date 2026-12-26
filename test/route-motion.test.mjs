import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { instantiateBlock } from '../runtime/composition-blocks.mjs';
import { readScenes } from '../runtime/composition-scenes.mjs';
import { createObjectSampler } from '../runtime/object-motion.mjs';
import { compositionRecipe } from '../runtime/composition-recipes.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { Renderer } from '../runtime/render.mjs';
import { availableChromium, captureAudienceAction, captureRepairFrames, inspectComposition, readTimeline } from '../runtime/composition-render.mjs';

const body={subjectId:'copy',kind:'book',label:'装订样书',color:'#cb7654',fixture:'shelf'};
const shot=(branch,direction)=>instantiateBlock('trigger-route','turn',24,{frames:120,title:'样书分流',
  lines:['读码器','装订复核','直行出口'],route:{...body,branch,direction,triggerFrame:29,switchFrames:13,arrivalFrame:87}});
const close=()=>instantiateBlock('receive-hold','end',24,{frames:72,title:'装订复核',
  lines:['接收托盘'],route:{...body,continueFrom:'copy'}});

test('同一动作按左右、上下分流，实际位姿到站后保持并能跨镜接续',async()=>{
  for(const branch of ['upper','lower'])for(const direction of ['left','right']){
    const scenes=[shot(branch,direction),close()];
    const plan=await readScenes('.', {duration:8,scenes},24),[wide,near]=plan.scenes,obj=wide.objects[0];
    assert.deepEqual(plan.scenes.map(s=>s.receiverFixture),['shelf','shelf']);
    assert.deepEqual(near.link.carry,['copy']);
    assert.equal(near.link.type,'match');
    const sample=frame=>createObjectSampler(1080,1920).poseIn(wide,obj,frame);
    assert.equal(sample(29).y,sample(42).y);
    assert.equal(branch==='upper',sample(53).y<sample(42).y);
    assert.equal(direction==='right',sample(53).x>sample(42).x);
    assert.equal(sample(119).x,sample(87).x);
    assert.equal(sample(119).y,sample(87).y);
  }
  assert.equal(compositionRecipe(undefined,'物件经过感应器改道落入支路').matches[0].id,'trigger-route');
  assert.throws(()=>instantiateBlock('trigger-route','bad',24,{route:{triggerFrame:65,arrivalFrame:70}}),/停稳/);
  assert.throws(()=>instantiateBlock('receive-hold','bad',24,{route:{fixture:'misspelled'}}),/双层架格/);
  const wrong=shot('upper','right');wrong.objects[0].keyframes[2].y=wrong.objects[0].y;
  await assert.rejects(readScenes('.',{duration:5,scenes:[wrong]},24),/分岔/);
});

const chromium=process.env.PIXELOOP_CHROMIUM??availableChromium();
test('原生工具的分流和接收可重现运动、停稳与实际接续首帧', {skip:!chromium},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pixeloop-route-motion-'));
  const {ffmpeg,ffprobe}=new Renderer(dir);
  const backend=new NativeComposition({root:dir,ffmpeg,ffprobe,chromium});
  try{
    const tools=new Map();
    registerCompositionTools({backend,install:(id,description,schema,handler)=>tools.set(id,{schema,handler})});
    const initial=await backend.create({title:'样书分流',brief:'展示读码改道、到站停稳和下一镜接续',options:{fps:24,duration:8,resolution:'720p'}});
    const insert=tools.get('pixeloop_insert_block');
    assert.ok(insert.schema.properties.fields.properties.route.properties.kind.enum.includes('book'));
    const route=await insert.handler({...initial,blockId:'trigger-route',sceneId:'turn',fields:{frames:120,lines:['读码器','装订复核','直行出口'],
      route:{...body,triggerFrame:29,switchFrames:13,arrivalFrame:87}}});
    const final=await insert.handler({...route,blockId:'receive-hold',sceneId:'end',fields:{frames:72,
      route:{...body,continueFrom:'copy'}}});
    const root=backend.version(final.projectId,final.versionId),film=await readTimeline(root);
    const checks=await inspectComposition({root,chromium,times:[.3,2,4,6,7.5],saveImage:async()=>null});
    assert.deepEqual(checks.issues,[]);
    assert.deepEqual(checks.phoneReview.small,[]);
    assert.deepEqual(checks.continuity[0].objects,['copy']);
    const stills=[87,119,138,191];
    const frames=await captureRepairFrames({root,film,chromium,scope:{probes:[10,29,42,68,...stills],illustration:stills,fullResolution:true},
      saveImage:async bytes=>bytes});
    assert.equal(new Set(frames.slice(0,5).map(f=>f.digest)).size,5);
    const rgb=frames.slice(4).map(sample=>execFileSync(ffmpeg,['-loglevel','error','-i','pipe:0','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{input:sample.image}));
    function changed(a,b){
      assert.equal(a.length,b.length);
      let pixels=0;
      for(let i=0;i<a.length;i+=3)if(Math.max(...[0,1,2].map(k=>Math.abs(a[i+k]-b[i+k])))>10)pixels++;
      return pixels;
    }
    assert.ok(changed(rgb[0],rgb[1])<=10,'远景物件和机构保持');
    assert.ok(changed(rgb[2],rgb[3])<=10,'近景稳定');
    assert.ok(changed(rgb[1],rgb[2])>1000,'确实切到了特写');
    const blind=await captureAudienceAction({root,film,chromium,phaseTimes:[.5,1.75,3.625],saveImage:async()=>null});
    assert.equal(blind.proof.textMasked,true);assert.equal(blind.proof.stageFramesDiffer,true);
    const ball=await insert.handler({...final,blockId:'trigger-route',sceneId:'ball',fields:{route:{kind:'ball'}}});
    const ballRoot=backend.version(ball.projectId,ball.versionId),ballFilm=await readTimeline(ballRoot);
    const unknown=await captureAudienceAction({root:ballRoot,film:ballFilm,chromium,phaseTimes:[8.25,9.25,11],saveImage:async()=>null});
    assert.equal(unknown,null,'旧的画布球形道具仍需连续审片');
  }finally{await backend.close();await rm(dir,{recursive:true,force:true});}
});
