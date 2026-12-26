import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { closeCompositionBrowsers, planIncrementalSegments } from '../runtime/composition-render.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { rendererPython } from '../runtime/render.mjs';
import { createMcpBackend, handleMcpRequest } from '../runtime/mcp.mjs';
import { referenceEvents, referenceSheetSelection } from '../runtime/composition-compare.mjs';
import { referenceShots, referenceBoundaries } from '../runtime/reference-remake.mjs';
import { referenceReviewWindows } from '../runtime/composition-reference.mjs';

const exec = promisify(execFile);
const ffmpeg = process.env.PIXELOOP_FFMPEG ?? (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const ffprobe = process.env.PIXELOOP_FFPROBE ?? (existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe');
const python = rendererPython();

test('参考片保留连续镜头，闪帧不切镜，切点两侧使用相邻原帧',()=>{
  const samples=Array.from({length:60},(_,n)=>({
    n,at:n/30,score:[7,8,37].includes(n) ? .92 : 0,change:[7,8,37].includes(n)?140:0,
    pixels:Buffer.alloc(80*46*3/2,n===7||n>=37?210:20),
  }));
  const scan={from:0,seconds:2,samples,...referenceEvents(samples)};
  assert.deepEqual(scan.flashes,[{at:7/30,until:8/30}]);
  assert.deepEqual(scan.cuts.map(c=>c.at),[37/30]);
  const {ticks,frames}=referenceSheetSelection(scan);
  assert.ok([7,36,37].every(n=>ticks.includes(n)));
  assert.deepEqual(frames,ticks.map(n=>Math.round(n*1000/30)/1000));
  const continuous={...scan,cuts:[],samples:samples.slice(0,37),seconds:37/30};
  const single=referenceShots(continuous,30,6);
  assert.equal(single.length,1);
  assert.equal(single[0].motion,'hold');
});

test('测得的起动、峰值和停稳映射到目标帧率，合并多个切点时不猜方向',()=>{
  const samples=Array.from({length:120},(_,n)=>({n,at:n/30,pixels:Buffer.alloc(80*46*3/2),
    change:n>12&&n<=30?n===20?7:3:0}));
  const scan={samples,from:0,seconds:4,cuts:[],flashes:[]};
  const [shot]=referenceShots(scan,24,6);
  assert.equal(shot.frames,96);
  assert.equal(shot.profile.kind,'motion');
  assert.equal(shot.cadence.start,.4*24/95);
  assert.equal(shot.cadence.peak,.65*24/95);
  assert.equal(shot.cadence.end,24/95);
  const twice=samples.map(f=>f.n>60&&f.n<=71?{...f,change:4}:f);
  const [multi]=referenceShots({...scan,samples:twice},24,6);
  assert.equal(multi.profile.moves.length,2);
  assert.ok(multi.profile.moves[0].settle<multi.profile.moves[1].onset);
  assert.equal(multi.cadence,undefined);
  const [merged]=referenceShots({...scan,cuts:[{at:2.04,score:.83}]},24,1);
  assert.equal(merged.profile.kind,'multiple');
  assert.equal(merged.motion,'hold');
  const edges=referenceBoundaries([1,2,3,4,8,12].map(at=>({at,score:.8})),16,24,3);
  assert.equal(edges.length,4);
  assert.ok(edges.some(e=>e.at===8));
  assert.ok(edges.slice(1).every((e,i)=>e.frame-edges[i].frame>=24));
  assert.equal(edges.at(-1).frame,384);
});

test('试拍、剪辑重排与片尾审查都按工程时钟映射到原片位置',()=>{
  const plan={asset:'assets/reference.mp4',beats:[
    {id:'a',cutIn:0,referenceIn:50,frames:60},
    {id:'b',cutIn:60,referenceIn:1,frames:90},
    {id:'c',cutIn:150,referenceIn:48,frames:120},
    {id:'x',issue:'素材失效',cutIn:null,referenceIn:90,frames:60},
  ]};
  const [tail]=referenceReviewWindows(plan,30,7,8);
  assert.deepEqual(tail.beats,['c']);
  assert.ok(tail.from>49&&tail.from<=50&&tail.from+tail.seconds>51);
  assert.equal(referenceReviewWindows(plan,30).length,2);
  assert.deepEqual(referenceReviewWindows(plan,30,2,3)[0].beats,['b']);
  assert.deepEqual(referenceReviewWindows(plan,30,10,11),[]);
});

test('增量分段规划合并重叠脏区间，过滤过小复用收益并保持精确帧覆盖', () => {
  const plan = planIncrementalSegments(0, 300, [[90, 140], [130, 160]]);
  assert.ok(plan);
  assert.equal(plan.dirtyFrames, 70);
  assert.equal(plan.reusedFrames, 230);
  assert.deepEqual(plan.segments.map(s => [s.kind, s.start, s.end]), [
    ['reuse', 0, 90],
    ['render', 90, 160],
    ['reuse', 160, 300],
  ]);
  // Full-film impact returns null (no incremental savings)
  assert.equal(planIncrementalSegments(0, 300, [[0, 290]]), null);
});

test('全局 Brand Kit 资产库支持跨工程保存、一键套用、删除保护与 MCP 调用', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-brandkits-'));
  const ctx = createMcpBackend(root);
  const { backend } = ctx;
  try {
    const initial = await backend.brandKits.list();
    assert.ok(initial.length >= 3);
    assert.ok(initial.every(k => k.builtin));

    const saved = await backend.brandKits.save({
      name: '极光紫金',
      brandName: 'AURORA',
      palette: { surface: '#0b0820', text: '#f8fafc', accent: '#c084fc' },
      style: 'keynote',
      vibe: { preset: 'neon', energy: 1.3, typeScale: 1.1, glow: 1.4 },
      aspectRatio: '16:9',
    });
    assert.ok(saved.id);

    const created = await backend.create({ title: '换皮演示', brief: '测试全局品牌包一键换皮' });
    const applied = await backend.applyBrandKit({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId, kitId: saved.id,
    });
    assert.equal(applied.kit.name, '极光紫金');
    const detail = await backend.read({ projectId: created.projectId });
    assert.equal(detail.palette.accent, '#c084fc');
    assert.equal(detail.vibe.energy, 1.3);

    // MCP list & apply check
    const mcpList = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'pixeloop_brand_kit', arguments: { action: 'list' } },
    }, ctx);
    assert.ok(JSON.parse(mcpList.result.content[0].text).kits.some(k => k.id === saved.id));

    await assert.rejects(() => backend.brandKits.remove('builtin-keynote-ice'), /内置/);
    const removed = await backend.brandKits.remove(saved.id);
    assert.equal(removed.deleted, true);
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('真实音频波形解码、本地智能抠图与保时序同位换图全链路通过', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-media-studio-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe, python });
  try {
    const created = await backend.create({ title: '素材与波形测试', brief: '测试波形、本地透明抠图和同位换图', options: { duration: 4, fps: 24 } });

    // 1. Real WAV audio + decoded waveform peaks
    const wavPath = join(root, 'tone.wav');
    await exec(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-ar', '48000', '-ac', '2', wavPath]);
    const audioImp = await backend.importMedia(created.projectId, 'tone-1', wavPath, '配乐.wav');
    const attached = await backend.attachAudioTracks({
      projectId: created.projectId, revision: audioImp.revision, versionId: audioImp.versionId,
      tracks: [{ path: audioImp.path, start: 0, duration: 4, gain: 0.9, role: 'music' }],
    });
    const wave = await backend.waveform({ projectId: created.projectId, bins: 64 });
    assert.equal(wave.hasAudio, true);
    assert.equal(wave.peaks.length, 64);
    assert.ok(wave.peakLevel > 0.05);
    assert.ok(Math.max(...wave.peaks) >= 0.95);

    // 2. Real studio white-background product PNG → local flood-fill cutout → swap in-place preserving scene timing
    const prodImg = join(root, 'product.png');
    await exec(python, ['-c', `
from PIL import Image, ImageDraw
img = Image.new("RGB", (240, 240), (255, 255, 255))
ImageDraw.Draw(img).ellipse((60, 60, 180, 180), fill=(30, 120, 230))
img.save(${JSON.stringify(prodImg)})
`]);
    const imgImp = await backend.importMedia(created.projectId, 'prod-1', prodImg, '产品图.png');
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: imgImp.revision, versionId: imgImp.versionId,
      scenes: [{ id: 's1', title: '产品展示', frames: 96, layout: 'list', lines: ['核心卖点'], asset: imgImp.path, motion: 'push' }],
    });
    const cut = await backend.cutoutAsset({
      projectId: created.projectId, revision: saved.revision, versionId: saved.versionId,
      asset: imgImp.path, swap: true,
    });
    assert.equal(cut.swapped, true);
    assert.notEqual(cut.path, imgImp.path);

    // Verify alpha channel of output PNG (transparent corner, opaque center) & preserved scene timing
    const outPng = join(backend.version(created.projectId, cut.versionId), cut.path);
    const { stdout: alphaJson } = await exec(python, ['-c', `
import json
from PIL import Image
im = Image.open(${JSON.stringify(outPng)}).convert("RGBA")
w, h = im.size
print(json.dumps({"corner": im.getpixel((0, 0))[3], "center": im.getpixel((w // 2, h // 2))[3]}))
`]);
    const alpha = JSON.parse(alphaJson);
    assert.equal(alpha.corner, 0);
    assert.equal(alpha.center, 255);

    const detail = await backend.read({ projectId: created.projectId });
    assert.equal(detail.scenes[0].asset, cut.path);
    assert.equal(detail.history[1].versionId,saved.versionId,'抠图与替换只应产生一个版本');
    assert.equal(cut.replacedCount,1);
    assert.equal(detail.scenes[0].frames, 96);
    assert.equal(detail.scenes[0].motion, 'push');
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('生图期间恢复旧版本，迟到的导入和换图都不能写入已恢复的工程',async t=>{
  const root=await mkdtemp(join(tmpdir(),'px-image-version-'));
  const backend=new NativeComposition({root,ffmpeg,ffprobe,python});
  const vars=['PIXELOOP_IMAGE_ENDPOINT','PIXELOOP_IMAGE_API_KEY'];
  const before=vars.map(name=>process.env[name]);
  t.after(async()=>{
    vars.forEach((name,i)=>{if(before[i]==null)delete process.env[name];else process.env[name]=before[i];});
    await backend.close();await rm(root,{recursive:true,force:true});
  });
  const image=async color=>(await exec(ffmpeg,['-v','error','-f','lavfi','-i',`color=${color}:s=32x32`,
    '-frames:v','1','-vcodec','png','-f','image2pipe','pipe:1'],{encoding:'buffer'})).stdout;
  const source=join(root,'source.png');
  await writeFile(source,await image('red'));
  const bytes=await image('blue');
  const {projectId}=await backend.create({title:'蓝色版',brief:'替换素材',options:{duration:4,fps:24}});
  const original=await backend.importMedia(projectId,'original',source,'source.png');
  const base=await backend.saveScenes({...original,scenes:[{id:'first',layout:'title',asset:original.path,title:'第一版',frames:96}]});
  process.env.PIXELOOP_IMAGE_ENDPOINT='http://127.0.0.1:1/test';
  process.env.PIXELOOP_IMAGE_API_KEY='local-test';
  let started,release;
  t.mock.method(globalThis,'fetch',async()=>{
    started.resolve();
    await release.promise;
    return new Response(bytes,{headers:{'content-type':'image/png'}});
  });
  let current=base;
  for(const swapFrom of [original.path,undefined]){
    const changed=await backend.editScene({...current,sceneId:'first',patch:{title:'改稿'}});
    started=Promise.withResolvers();release=Promise.withResolvers();
    const late=backend.generateImageAsset({...changed,prompt:'蓝色',swapFrom});
    await Promise.race([started.promise,late]);
    current=await backend.restoreVersion({...changed,targetVersionId:base.versionId});
    const snapshot=await backend.state(projectId);
    release.resolve();
    await assert.rejects(late,error=>error.status===409&&/VERSION_CONFLICT/.test(error.message));
    assert.deepEqual(await backend.state(projectId),snapshot);
  }
  await assert.rejects(backend.generateImageAsset({...current,prompt:'蓝色',swapFrom:'assets/missing.png'}),{status:404});
  assert.equal((await backend.state(projectId)).versionId,current.versionId);
  const success=await backend.generateImageAsset({...current,prompt:'蓝色',swapFrom:original.path});
  const view=await backend.read({projectId});
  assert.equal(view.history[1].versionId,current.versionId);
  assert.equal(view.scenes[0].asset,success.path);
  assert.equal(success.replacedCount,1);
});

test('从导入视频建立可编辑分镜和对照计划，验证品牌色与网关权限', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-remake-test-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe, python });
  try {
    // Generate a 6s reference video with a hard visual cut at 2.25s + stereo audio
    const refMp4 = join(root, 'ref.mp4');
    await exec(ffmpeg, [
      '-nostdin', '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=24:d=2.25',
      '-f', 'lavfi', '-i', 'color=c=white:s=640x360:r=24:d=3.75',
      '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6',
      '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]',
      '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', refMp4,
    ], { timeout: 25_000 });

    const created = await backend.create({ title: '分镜时间草稿', brief: '分析导入素材并保留切镜对照时间', options: { mode: 'fast', duration: 6, fps: 24 } });
    const imported = await backend.importMedia(created.projectId, 'ref-1', refMp4, '参考样片.mp4');
    const remade = await backend.remakeReference({
      projectId: created.projectId, revision: imported.revision, versionId: imported.versionId,
      asset: imported.path, brandKitId: 'builtin-keynote-ice', maxShots: 6,
    });
    assert.equal(remade.shotSource,'detected');
    assert.deepEqual(remade.shots.map(shot=>shot.frames),[54,90]);
    const current=await backend.read(remade);
    assert.equal(current.scenes[1].link.type,'cut');
    assert.ok(current.scenes.every(s=>s.motion==='hold'));
    const sheet=await backend.inspectReference({...remade,asset:imported.path,from:1,seconds:3});
    assert.ok(sheet.frames.includes(2.25)&&sheet.frames.includes(2.208));
    assert.ok(sheet.motion.every(m=>m.kind==='still'));
    assert.ok(!('samples' in sheet));
    assert.equal(remade.shots[1].start,2.25);
    assert.equal(remade.palette.accent, '#38bdf8');
    assert.equal(remade.referencePlan.beats.length, remade.shots.length);

    // Desktop gateway checks for all new routes
    const gateway = desktopFetch({ ready: Promise.resolve('http://127.0.0.1:1'), token: 'mock-only' });
    const comp = `/api/compositions/${created.projectId}`;
    for (const route of ['/api/brand-kits', '/api/brand-kits/delete', `${comp}/apply-brand-kit`, `${comp}/remake-reference`, `${comp}/cutout`, `${comp}/generate-image`, `${comp}/swap-asset`]) {
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
        method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
      }))).status, 503);
    }
    for (const route of ['/api/brand-kits', `${comp}/waveform`]) {
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`))).status, 503);
    }
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('原生 Chromium 实测：局部修改触发帧段级增量导出，精准复用未改镜头并显著提速', { skip: !process.env.PIXELOOP_TEST_NATIVE }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-inc-native-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe, python });
  try {
    const created = await backend.create({ title: '增量渲染实测', brief: '修改第 2 镜并复用第 1 和第 3 镜', options: { mode: 'fast', duration: 6, fps: 24, resolution: '720p' } });
    const v1 = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      brand: { name: 'Pixeloop', style: 'keynote' },
      scenes: [
        { id: 's1', title: '第一镜开场', frames: 48, layout: 'title', transition: 'cut' },
        { id: 's2', title: '第二镜原版', frames: 48, layout: 'list', lines: ['修改前内容'], transition: 'cut' },
        { id: 's3', title: '第三镜收尾', frames: 48, layout: 'wordmark', transition: 'cut' },
      ],
    });
    const tFull = Date.now();
    const fullExport = await backend.waitForExport(await backend.render({
      projectId: created.projectId, revision: v1.revision, versionId: v1.versionId,
      audio: 'silent', quality: 'standard', waitSeconds: 90,
    }));
    const fullMs = Date.now() - tFull;
    assert.equal(fullExport.state, 'completed');
    assert.equal(fullExport.checks.frames, 144);

    // Edit ONLY Scene 2 (frames 48..96) → frames 0..48 and 96..144 (96 frames) are untouched!
    const v2 = await backend.editScene({
      projectId: created.projectId, revision: v1.revision, versionId: v1.versionId,
      sceneId: 's2', patch: { title: '第二镜已精修', lines: ['只改这一镜，前后两镜自动复用'] },
    });
    const tInc = Date.now();
    const incExport = await backend.waitForExport(await backend.render({
      projectId: created.projectId, revision: v2.revision, versionId: v2.versionId,
      audio: 'silent', quality: 'standard', waitSeconds: 90,
    }));
    const incMs = Date.now() - tInc;
    assert.equal(incExport.state, 'completed');
    assert.equal(incExport.checks.frames, 144);
    assert.equal(incExport.checks.decode, true);
    assert.equal(incExport.picture?.mode, 'incremental');
    assert.equal(incExport.picture?.reusedFrames, 96);
    assert.equal(incExport.picture?.renderedFrames, 48);

    t.diagnostic(JSON.stringify({ totalFrames: 144, fullMs, incrementalMs: incMs, speedup: Number((fullMs / Math.max(1, incMs)).toFixed(2)), reusedFrames: incExport.picture.reusedFrames, renderedFrames: incExport.picture.renderedFrames }));
  } finally {
    await backend.close();
    await closeCompositionBrowsers();
    await rm(root, { recursive: true, force: true });
  }
});
