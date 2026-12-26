import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { Renderer } from '../runtime/render.mjs';
import { readScenes } from '../runtime/composition-scenes.mjs';
import { instantiateBlock } from '../runtime/composition-blocks.mjs';
import { inspectComposition, captureRepairFrames, readTimeline, availableChromium } from '../runtime/composition-render.mjs';
import { inheritReceiverFields,receiptContinuity } from '../runtime/composition-route.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';
import { resultFocus } from '../runtime/composition-operation.mjs';

const op={subject:'秋季拍摄单',before:'待确认',action:'确认排期',after:'已排入周五'};
const config=(id,operation,extras={})=>({id,title:'确认拍摄排期',layout:'operation',transition:'cut',frames:48,operation,...extras});
const native=process.env.PIXELOOP_TEST_NATIVE&& (process.env.PIXELOOP_CHROMIUM??availableChromium());
const source={kind:'book',color:'#cba255',label:'精装目录',subjectId:'copy',fixture:'shelf'};
test('结果镜头在宽屏和竖屏中完整容纳边缘目标，再回到原构图',()=>{
  for(const [pw,ph] of [[1080,420],[640,760]])for(const [x,y] of [[0,0],[.77,.76]]){
    const roi={x,y,width:.23,height:.24},poses=[0,3,10,20,34,39].map(f=>resultFocus(f,40,pw,ph,1000,540,roi));
    assert.deepEqual(poses[0],{zoom:1,x:0,y:0});
    assert.ok(poses[1].zoom>1&&poses[1].zoom<poses[2].zoom);assert.equal(poses[2].zoom,poses[3].zoom);
    assert.ok(poses[4].zoom<poses[3].zoom&&poses[4].zoom>1);
    assert.equal(poses[5].zoom,1);assert.equal(Math.abs(poses[5].x)+Math.abs(poses[5].y),0);
    const f=poses[3],fit=Math.min(pw/1000,ph/540),w=fit*1000,h=fit*540;
    const left=f.x+((pw-w)/2+x*w)*f.zoom,top=f.y+((ph-h)/2+y*h)*f.zoom;
    assert.ok(left>=-.01&&left+roi.width*w*f.zoom<=pw+.01&&top>=-.01&&top+roi.height*h*f.zoom<=ph+.01);
  }
});
test('临近接收继承装置与物件，独立开场与不同编号独立构图',async()=>{
  const turn=instantiateBlock('trigger-route','out',24,{frames:72,route:source});
  function makeReceiver(route={}){
    return instantiateBlock('receive-hold','in',24,inheritReceiverFields('receive-hold',{frames:48,route},turn));
  }
  for(const route of [{},{subjectId:'copy'},{subjectId:'close-copy',continueFrom:'copy'}]){
    const next=makeReceiver(route);
    assert.equal(next.receiverFixture,'shelf');assert.equal(next.objects[0].kind,'book');
    assert.equal(next.objects[0].color,source.color);assert.equal(next.transition,'match');
    const p=await readScenes('.',{duration:5,scenes:[turn,next]},24);
    assert.deepEqual(receiptContinuity(...p.scenes).issues,[]);
  }
  for(const route of [{standalone:true,subjectId:'copy'},{subjectId:'another'}]){
    const next=makeReceiver(route),p=await readScenes('.',{duration:5,scenes:[turn,next]},24);
    assert.equal(next.transition,'cut');assert.equal(receiptContinuity(...p.scenes),null);
  }
  assert.throws(()=>makeReceiver({fixture:'tray'}),/接收装置/);
  await assert.rejects(readScenes('.',{duration:2,scenes:[config('bad',{...op,after:op.before})]},24),/差异/);
});

test('示意与成对截图实际按下控件，拒绝区域未变的结果图，查出旧版接收断链',{skip:!native},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pixeloop-operation-'));
  const {ffmpeg,ffprobe}=new Renderer(dir);
  const backend=new NativeComposition({root:dir,ffmpeg,ffprobe,chromium:native});
  try{
    const actions=new Map();registerCompositionTools({backend,install:(id,d,s,h)=>actions.set(id,h)});
    const create=()=>backend.create({title:'拍摄排期',brief:'展示按下控件和具体结果',options:{resolution:'720p',fps:24,duration:2}});
    const inspect=v=>inspectComposition({root:backend.version(v.projectId,v.versionId),chromium:native,times:[.25,1,1.8],saveImage:async()=>null});
    const designed=await actions.get('pixeloop_save_scenes')({...await create(),scenes:[config('step',op)]});
    const draft=await inspect(designed),e=draft.operationReview[0];
    assert.deepEqual(draft.issues,[]);assert.ok(e.samples.press.contact&&e.samples.press.pressed);
    assert.ok(e.samples.result.objectX>.65&&e.samples.before.objectX<.35);
    const root=backend.version(designed.projectId,designed.versionId);
    const visible=await captureRepairFrames({root,film:await readTimeline(root),chromium:native,
      scope:{probes:[0,22,39],illustration:[],fullResolution:true}});
    assert.equal(new Set(visible.map(f=>f.digest)).size,3);
    const region={x:.55,y:.50,width:.30,height:.25};
    let project=await create();const files=[];
    for(const [id,color,extra] of [['in','#763321',false],['out','#387f59',false],['wrong','#763321',true]]){
      const path=join(dir,id+'.png');
      execFileSync(ffmpeg,['-loglevel','error','-f','lavfi','-i','color=c=0x202c3b:s=320x192',
        '-vf','drawbox=x=176:y=96:w=96:h=48:color=0x'+color.slice(1)+':t=fill'+(extra?',drawbox=x=10:y=5:w=52:h=10:color=white:t=fill':''),
        '-frames:v','1',path]);
      project=await backend.importMedia(project.projectId,id,path,id+'.png');files.push(project.path);
    }
    const shot=result=>config('source',{...op,region,resultRegion:region,resultAsset:result},{asset:files[0]});
    const pair=await actions.get('pixeloop_save_scenes')({...project,scenes:[shot(files[1])]});
    const real=await inspect(pair);
    assert.deepEqual(real.issues,[]);assert.equal(real.operationReview[0].mode,'screenshots');
    assert.equal(real.operationReview[0].samples.activation.activated,true);
    assert.equal(real.operationReview[0].samples.beforeResult.status,'已点按「确认排期」');
    assert.equal(real.operationReview[0].samples.beforeResult.actualImage,'before');
    assert.ok(real.operationReview[0].samples.result.resultPixels>1000);
    const wrong=await actions.get('pixeloop_save_scenes')({...pair,scenes:[shot(files[2])]});
    const broken=await inspect(wrong);
    assert.equal(broken.operationReview[0].samples.result.resultPixels,0);
    assert.ok(broken.issues.some(issue=>issue.kind==='operation'));
    const handoff=await actions.get('pixeloop_insert_block')({...await create(),blockId:'trigger-route',sceneId:'turn',fields:{frames:72,route:source}});
    const close=await actions.get('pixeloop_insert_block')({...handoff,blockId:'receive-hold',sceneId:'end',fields:{frames:48,route:{subjectId:'copy'}}});
    assert.deepEqual((await inspect(close)).issues,[]);
    const legacy=join(dir,'legacy');await mkdir(legacy);
    const oldClose=instantiateBlock('receive-hold','old',24,{frames:48,route:{subjectId:'copy'}});
    await writeFile(join(legacy,'composition.json'),JSON.stringify({fps:24,duration:5,width:1280,height:720,
      scenes:[instantiateBlock('trigger-route','start',24,{frames:72,route:source}),oldClose]}));
    const audit=await inspectComposition({root:legacy,chromium:native,times:[1],saveImage:async()=>null});
    assert.equal(audit.issues.filter(i=>i.kind==='continuity').length,3);
  }finally{await backend.close();await rm(dir,{recursive:true,force:true});}
});
