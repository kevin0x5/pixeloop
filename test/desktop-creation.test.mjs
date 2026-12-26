import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { posterTime } from '../runtime/composition-delivery.mjs';
import { desktopIntegrations } from '../runtime/plugin.mjs';
import { isPreviewParent, buildPreviewDocument } from '../runtime/composition-render.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { planCreative } from '../runtime/creative-project.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';
import { Renderer, shaFile } from '../runtime/render.mjs';
import { Store } from '../runtime/store.mjs';

async function sandbox(t) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-desktop-test-'));
  t.after(() => rm(root,{recursive:true,force:true}));
  return root;
}

test('播放器只在桌面代理页面接受来自同一 DSH 桌面的播放控制', async t=>{
  const app='dsh-app://app';
  assert.ok(isPreviewParent(app,app,true));
  assert.ok(!isPreviewParent(app,app,false));
  assert.ok(!isPreviewParent(app,'http://localhost:9000',true));
  for (const origin of ['null','dsh-app://elsewhere','dsh-app://app.example.com','https://dsh.internal.other','file://','https://example.com'])
    assert.equal(isPreviewParent(origin,app,true),false);
  for (const origin of ['http://dsh.internal','https://localhost:3000','http://127.0.0.1:12345'])
    assert.ok(isPreviewParent(origin,origin,false));
  const root=await sandbox(t);
  await writeFile(join(root,'index.html'),'<body></body>');
  const html=await buildPreviewDocument(root,{timeline:{width:640,height:360,fps:30,duration:3,audio:[],facts:{}}});
  assert.ok(html.includes(isPreviewParent.toString()));
  assert.match(html,/ev\.source!==window\.parent/);
});

test('单独安装时不显示选曲或创作记忆，按桌面已注册的插件独立启用',async t=>{
  const root=await sandbox(t);
  const profile=join(root,'profiles','desktop');
  await mkdir(profile,{recursive:true});
  for(const [music,memory] of [[false,false],[true,false],[false,true],[true,true]]){
    const bundles=['dsh-pixeloop',...(music?['dsh-songstudio']:[]),...(memory?['dsh-knowu']:[])];
    await writeFile(join(profile,'package.json'),JSON.stringify({dsh:{profile:{bundles}}}));
    assert.deepEqual(await desktopIntegrations(root),{music,memory});
  }
});

test('3D 动画以可再次打开的影片保存，时长、材质、形状和无声选择进入实际镜头',async t=>{
  const root=await sandbox(t);
  const backend=new NativeComposition({root});
  try{
    const request={kind:'film',visual:'turntable',title:'琥珀',brief:'暖橙色玻璃棱镜缓慢旋转',duration:6,withMusic:false};
    const saved=await backend.createCreative(request);
    const project=await backend.read(saved);
    assert.equal(project.creative.visual,'turntable');
    assert.equal(project.scenes[0].layout,'stage3d');
    assert.equal(project.scenes[0].frames,180);
    assert.equal(project.scenes[0].stage3d.material,'glass');
    assert.equal(project.scenes[0].stage3d.shape,'prism');
    assert.ok(project.scenes[0].stage3d.speed<1);
    assert.equal(project.hasAudio,false);
    const [entry]=await backend.list();
    assert.equal(entry.creative.visual,'turntable');
    assert.equal(planCreative({...request,brief:'陶瓷球体'}).scenes[0].stage3d.shape,'orb');
    assert.equal(planCreative({...request,brief:'金属绳结'}).scenes[0].stage3d.material,'metal');
    assert.equal(planCreative({...request,visual:undefined}).creative.visual,undefined);
    const explicit=planCreative({...request,visual:undefined,brief:'做一段 3D 动画，玻璃棱镜缓慢旋转'});
    assert.equal(explicit.scenes[0].stage3d.clean,true);
    for(const subject of ['GPU 芯片跳动','螺丝分拣','篮球落地','火车进站']){
      assert.throws(()=>planCreative({...request,brief:subject}),/建模/);
      assert.throws(()=>planCreative({...request,visual:undefined,brief:'做一段 3D 动画，'+subject}),/建模/);
    }
    assert.equal(planCreative({...request,visual:undefined,brief:'做一期介绍 3D 动画的历史的科普影片'}).creative.visual,undefined);
    const page=await backend.delivery(saved.projectId,saved.versionId,'model-html',{at:0});
    assert.match(page.type,/text\/html/);
    assert.match(page.content,/uInspect/);
    assert.match(page.content,/"shape":2/);
    await assert.rejects(backend.delivery(saved.projectId,saved.versionId,'model-html',{at:6}),/镜头/);
  } finally {await backend.close();}
});

test('作品库与播放器按当前镜头和模型渲染代码识别 3D，不依赖标题或注释',async t=>{
  const backend=new NativeComposition({root:await sandbox(t)});
  t.after(()=>backend.close());
  const initial=await backend.create({title:'3D 动画',brief:'立体造型的物体',options:{mode:'fast',fps:30,duration:5}});
  const html=body=>[{path:'index.html',content:'<body><canvas></canvas><script>'+body+'</script></body>'}];
  const check=async(ref,expected)=>{
    const detail=await backend.read(ref);
    const [entry]=await backend.list();
    assert.equal(!!detail.is3D,expected);
    assert.equal(!!entry.is3D,expected);
  };
  const text=await backend.save({...initial,files:html('/* stage.render({}) */ const note="glbStage()"; window.pixeloopFrame=()=>{};'),summary:'文字'});
  await check(text,false);
  const rendered=await backend.save({...text,files:html('const stage=window.pixeloopKit.threeD.glbStage(canvas);window.pixeloopFrame=()=>stage.render({yaw:1})'),summary:'自定义模型'});
  await check(rendered,true);
  const mixed=await backend.saveScenes({...rendered,scenes:[
    {id:'art',layout:'stage3d',title:'旋转',frames:30},
    {id:'flat',layout:'title',title:'说明',frames:120},
  ]});
  await check(mixed,false);
  const spatial=await backend.saveScenes({...mixed,scenes:[
    {id:'art',layout:'stage3d',title:'旋转',frames:120},
    {id:'flat',layout:'title',title:'说明',frames:30},
  ]});
  await check(spatial,true);
});

test('模型动作按工程帧率落地，跳帧定位不改变姿态',async()=>{
  const {read3dScene}=await import('../runtime/composition-3d-layouts.mjs');
  const {kitClientScript}=await import('../runtime/composition-kit.mjs');
  const sandbox={location:{search:''}};
  new Function('window','location',kitClientScript(1920,1080))(sandbox,sandbox.location);
  const {bouncePose}=sandbox.pixeloopKit.threeD;
  const config={layout:'model3d',asset:'assets/model.glb',model3d:{bounce:{bpm:48,firstImpact:.62}}};
  assert.throws(()=>read3dScene({...config,asset:undefined}),/GLB/);
  assert.throws(()=>read3dScene({...config,model3d:{bounce:{bpm:0}}}),/BPM/);
  const {model3d}=read3dScene(config);
  const pose=(frame,fps=30,aspect=16/9)=>bouncePose({...model3d,frame,fps,totalFrames:fps*8,halfExtents:[.65,.15,.65],aspect});
  for(const fps of [24,30,60,120]){
    for(let i=0;i<6;i++){
      const landing=Math.round((.62+i*1.25)*fps);
      assert.equal(pose(landing,fps).lift,0);
      assert.ok(pose(landing,fps).pulse>=1);
      assert.ok(pose(landing-Math.round(.3*fps),fps).lift>.3);
      assert.ok(pose(landing+Math.round(.13*fps),fps).lift>0);
    }
  }
  const prior=pose(12);
  assert.ok(pose(12,30,9/16).zoom<prior.zoom);
  assert.deepEqual(pose(12),prior);
  assert.equal(pose(239).lift,0);
});

test('模型跳动封面选择首次落地，用户明确截帧时保持自己的选择',()=>{
  const film={duration:8,fps:30};
  assert.equal(posterTime(film),3.2);
  const scene={frames:30,model3d:{bounce:{firstImpact:.62}}};
  film.scenePlan={scenes:[scene]};
  assert.equal(posterTime(film),19/30);
  assert.equal(posterTime(film,0),0);
  assert.equal(posterTime(film,4.5),4.5);
  assert.equal(posterTime(film,10),8-1/30);
  scene.model3d.bounce.firstImpact=.999;
  assert.equal(posterTime(film),29/30);
});

test('桌面视频设置在快捷影片中生效并自动清空，修订时可通过 pixeloop_attach_sources 导入附件', async t => {
  const root = await sandbox(t);
  const store = new Store(root);
  const renderer = new Renderer(root);
  const backend = new NativeComposition({ root: join(root, 'native'), ffmpeg: renderer.ffmpeg, ffprobe: renderer.ffprobe, python: renderer.python });
  try {
  const tools = new Map();
  registerCompositionTools({ install: (name, _d, _s, fn) => tools.set(name, fn), backend, root, store, renderer });
  const run = (name, args, session = 'quick-session') => tools.get('pixeloop_' + name)(args, { agent: { session: { id: session } } });

  // 1. Aspect ratio, duration and silent soundtrack from desktop Video Settings
  store.setCreationSettings('quick-session', { aspectRatio: '9:16', duration: 8, soundtrack: 'none' });
  const silent = await run('create_creative', { kind: 'film', title: '山间咖啡', brief: '山间咖啡，清晨手冲，慢一点。' });
  const silentView = await backend.read({ projectId: silent.projectId });
  assert.equal(silentView.format.aspectRatio, '9:16');
  assert.equal(silentView.format.duration, 8);
  assert.equal(silentView.hasAudio, false);
  assert.equal(store.creationSettings('quick-session'), null);

  // 2. Uploaded local music track from desktop Video Settings
  const audioId = '11111111-2222-3333-4444-555555555555';
  const trackFile = renderer.asset(audioId);
  await mkdir(join(root, 'assets'), { recursive: true });
  execFileSync(renderer.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-ar', '48000', '-ac', '2', '-f', 'wav', trackFile]);
  store.registerAsset({ id: audioId, name: '我的配乐.wav', sha: await shaFile(trackFile) });
  store.setCreationSettings('music-session', { aspectRatio: '4:5', duration: 6, audioId, soundtrack: 'pulse' });
  const scored = await run('create_creative', { kind: 'film', title: '午后茶歇', brief: '午后阳光，温热的茶。' }, 'music-session');
  const scoredView = await backend.read({ projectId: scored.projectId });
  assert.equal(scoredView.format.aspectRatio, '4:5');
  assert.equal(scoredView.format.duration, 6);
  assert.ok(scoredView.mixTracks.some(track => track.role === 'music' && track.name === '我的配乐.wav'));
  assert.equal(scoredView.hasStems, false);
  assert.equal(store.creationSettings('music-session'), null);

  // 3. Attaching inbox files during revision of an existing project
  const pngPath = join(root, 'cup.png');
  execFileSync(renderer.ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=orange:s=320x180', '-frames:v', '1', pngPath]);
  const notePath = join(root, 'notes.txt');
  await writeFile(notePath, '第二镜改为暖色灯光\n');
  await backend.stageSource('revise-session', 'cup.png', pngPath);
  await backend.stageSource('revise-session', 'notes.txt', notePath);
  const attached = await run('attach_sources', { projectId: silent.projectId }, 'revise-session');
  assert.equal(attached.attached.length, 2);
  assert.ok(attached.imageAssets.some(img => img.name === 'cup.png'));
  assert.ok(attached.sources.some(src => src.name === 'notes.txt'));
  assert.notEqual(attached.versionId, silent.versionId);
  assert.deepEqual(await backend.pendingSources('revise-session'), []);
  } finally {
    await backend.close();
    store.close();
  }
});
