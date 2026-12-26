import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {desktopFetch} from '../runtime/desktop-bridge.mjs';
import {createHttp} from '../runtime/http.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {Renderer} from '../runtime/render.mjs';
import {preparePhoneCopy,readStaticImage} from '../runtime/composition-sources.mjs';

test('photo import reports a missing reader without disclosing local paths or blaming the photo',async()=>{
  const python=join(tmpdir(),'unavailable-reader-'+process.pid,'python3');
  const diagnostic=err=>err.status===400&&/Python 3.*Pillow/.test(err.message)&&!err.message.includes(python);
  await assert.rejects(preparePhoneCopy('copy','one.heic',python),diagnostic);
  await assert.rejects(readStaticImage('copy','one.png',{python}),diagnostic);
});

const version=({projectId,revision,versionId})=>({projectId,revision,versionId});
const fields={subject:'交接单',before:'待确认',action:'确认完成',after:'已交接'};
const region={x:.5,y:.5,width:.25,height:.25};

test('桌面资料按内容接收三种静态图，建项中断后恢复原名和路径，原图与局部可绑定同一镜头',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-inbox-images-'));
  const {python,ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,python,ffmpeg,ffprobe});
  const transport=createHttp(null,null,null,0,null,null,backend);
  t.after(async()=>{
    transport.server.closeAllConnections();await new Promise(done=>transport.server.close(done));
    await backend.close();await rm(root,{recursive:true,force:true});
  });
  await transport.ready;
  const gateway=desktopFetch(transport);
  const session='desk';
  const post=(name,bytes)=>gateway(new Request('http://desktop/api/pixeloop/desktop?'+
    new URLSearchParams({route:'/api/source-inbox',session,name}),{method:'POST',headers:{'x-pixeloop-intent':'studio'},body:bytes}));
  const call=new Map(),execution={agent:{session:{id:session}}};
  let deliversPixels=true;
  registerCompositionTools({backend,install:(name,description,schema,fn,flags)=>call.set(name,{fn,flags}),
    attachEvidence:async(path)=>deliversPixels?{visualInput:'attached',pixelCount:(await readFile(path)).length}:
      {visualInput:'path_only',visualReason:'route_has_no_vision'}});
  const tool=(name,args)=>call.get('pixeloop_'+name).fn(args,execution);

  const buffers=[];
  for(const [i,name] of ['操作前.PNG','操作后.JPEG','其他参考.webp'].entries()){
    const file=join(root,name);
    execFileSync(python,['-c','import sys\nfrom PIL import Image\nim=Image.new("RGB",(320,180),"#1c2834")\nim.paste(sys.argv[2],(160,90,240,135))\nim.save(sys.argv[1])',file,['red','green','blue'][i]]);
    const bytes=await readFile(file);buffers.push(bytes);
    const response=await post(name,bytes);assert.equal(response.status,201);
    const item=await response.json();
    assert.deepEqual([item.name,item.kind,item.width,item.height],[name,'image',320,180]);
  }
  assert.equal((await post('假图.webp',buffers[0])).status,400);
  assert.equal((await post('截断.png',buffers[0].subarray(0,20))).status,400);
  const animation=join(root,'animation.webp');
  execFileSync(python,['-c','import sys\nfrom PIL import Image\nframes=[Image.new("RGB",(32,32),c) for c in ("red","blue")]\nframes[0].save(sys.argv[1],save_all=True,append_images=frames[1:],duration=100,loop=0)',animation]);
  assert.equal((await post('动画.webp',await readFile(animation))).status,400);
  assert.equal((await post('不支持.svg',Buffer.from('<svg/>'))).status,400);
  assert.equal((await post('另一个名字.png',buffers[0])).status,201);
  assert.equal((await backend.pendingSources(session)).length,4);
  const request={title:'操作交接',brief:'8秒功能流程演示，展示一次完整的操作。',templateId:'feature-workflow',fields};

  const remove=backend.removeSourceFromInbox.bind(backend);
  let removes=0;
  backend.removeSourceFromInbox=async(...args)=>{
    if(++removes===2)throw new Error('模拟一张图已提交但收件箱未清理');
    await remove(...args);
  };
  await assert.rejects(tool('create_editable',request),/模拟/);
  assert.equal((await backend.pendingSources(session)).length,3);
  backend.removeSourceFromInbox=remove;
  const [created,retry]=await Promise.all([tool('create_editable',request),tool('create_editable',request)]);
  assert.equal(created.projectId,retry.projectId);assert.equal(created.versionId,retry.versionId);
  assert.equal(created.status,'bind_sources');assert.deepEqual(created.referenceAssets,[]);
  assert.match(created.next,/pixeloop_inspect_image/);assert.doesNotMatch(created.next,/inspect_reference/);
  assert.equal((await backend.pendingSources(session)).length,0);
  const images=Object.fromEntries(created.imageAssets.map(item=>[item.name,item.path]));
  assert.equal(Object.keys(images).length,4);assert.equal(images['操作前.PNG'],images['另一个名字.png']);
  assert.equal(new Set(Object.values(images)).size,3);
  assert.deepEqual(await readFile(join(backend.version(created.projectId,created.versionId),images['操作后.JPEG'])),buffers[1]);

  const asset=images['操作前.PNG'],resultAsset=images['操作后.JPEG'];
  assert.ok(call.get('pixeloop_inspect_image').flags.visual);
  const original=await tool('inspect_image',{...version(created),asset});
  assert.equal(original.visualInput,'attached');assert.deepEqual([original.width,original.height],[320,180]);
  const cropped={...version(created),asset:resultAsset,region};
  const [detail,again]=await Promise.all([tool('inspect_image',cropped),tool('inspect_image',cropped)]);
  assert.equal(detail.imagePath,again.imagePath);
  assert.deepEqual([detail.previewWidth,detail.previewHeight],[80,45]);
  const rgb=execFileSync(ffmpeg,['-v','error','-i',detail.imagePath,'-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
  assert.ok(rgb[1]>100&&rgb[0]<12&&rgb[2]<12,'结果区域含实际绿色像素');
  deliversPixels=false;
  const textOnly=await tool('inspect_image',{...version(created),asset});
  assert.equal(textOnly.visualInput,'path_only');assert.equal(textOnly.pixelCount,undefined);
  await assert.rejects(tool('inspect_image',{...version(created),asset:'../head.json'}),/已登记/);
  await assert.rejects(tool('inspect_image',{...version(created),asset,region:{...region,x:.9}}),/落在源图/);
  await assert.rejects(tool('inspect_reference',{...version(created),asset}),/参考视频/);
  const applied=await tool('apply_template',{...version(created),templateId:'feature-workflow',fields:{...fields,asset,resultAsset,region,resultRegion:region}});
  const timeline=JSON.parse(await readFile(join(backend.version(created.projectId,applied.versionId),'composition.json')));
  assert.equal(timeline.scenes[1].asset,asset);assert.equal(timeline.scenes[1].operation.resultAsset,resultAsset);
  const recovered=await tool('create_editable',request);
  assert.equal(recovered.status,'existing_cut');assert.equal(recovered.versionId,applied.versionId);
  assert.deepEqual(recovered.imageAssets,created.imageAssets);
  await assert.rejects(tool('inspect_image',{...version(created),asset}),/VERSION_CONFLICT/);
});
