import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { getWorkflowGuide, workflowTopics } from '../runtime/workflow-guides.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { closeCompositionBrowsers, inspectComposition } from '../runtime/composition-render.mjs';

const exec = promisify(execFile);
const ffmpeg = process.env.PIXELOOP_FFMPEG ?? (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const ffprobe = process.env.PIXELOOP_FFPROBE ?? (existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe');

test('按需工作流指引覆盖全主题，常驻系统提示词已显著瘦身', async () => {
  for (const topic of workflowTopics) {
    const result = getWorkflowGuide(topic);
    assert.equal(result.topic, topic);
    if (topic === 'all') {
      assert.ok(Object.keys(result.guides).length >= 9);
    } else {
      assert.ok(typeof result.guide === 'string' && result.guide.length > 80);
    }
  }
  const missing = getWorkflowGuide('nonexistent');
  assert.equal(missing.guide, null);
  assert.match(missing.error, /未知主题/);

  const pluginSource = await readFile(new URL('../runtime/plugin.mjs', import.meta.url), 'utf8');
  const match = pluginSource.match(/pixeloop:director[\s\S]*?text:\[([\s\S]*?)\]\.join/);
  assert.ok(match, 'pixeloop:director section should exist');
  assert.ok(match[1].length < 4000, `director prompt should stay compact (<4000 chars), got ${match[1].length}`);
  assert.match(match[1], /pixeloop_workflow_guide/);
});

test('作品库区分预览、等待确认和当前版本的下载，不能错取较新的旧版文件', async () => {
  const root=await mkdtemp(join(tmpdir(),'pixeloop-delivery-'));
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  try {
    const {projectId,versionId}=await backend.create({title:'预览版',brief:'横版调整为竖版'});
    const item=async()=>(await backend.list()).find(row=>row.projectId===projectId);
    const evidence=backend.evidenceDir(projectId,versionId);
    await mkdir(evidence,{recursive:true});
    const check=report=>writeFile(join(evidence,'latest.json'),JSON.stringify(report));
    const draft={verify:{verdict:'needs_evidence'},qualityReview:{verdict:'ready_for_playback'}};
    await check(draft);
    assert.equal((await item()).statusLabel,'可预览');
    assert.ok(!(await item()).needsInput);
    await check({qualityReview:{verdict:'needs_playback',policy:2,windows:[{at:1}]}});
    assert.equal((await item()).needsInput,true);
    assert.equal((await item()).statusLabel,'可回看片段');
    await check({verify:{verdict:'fail'}});
    assert.equal((await item()).status,'blocked');
    await check(draft);
    const movie=async (versionId,started)=>{
      const id=randomUUID(),dir=join(backend.project(projectId),'exports',id);
      await mkdir(dir,{recursive:true});
      await writeFile(join(dir,'film.mp4'),Buffer.alloc(64));
      await writeFile(join(dir,'job.json'),JSON.stringify({id,versionId,started,state:'completed',mediaBytes:64}));
      return id;
    };
    await movie(randomUUID(),200);
    const previous=await item();
    assert.ok(previous.hasDelivery);
    assert.equal(previous.deliveryId,undefined);
    assert.equal(previous.statusLabel,'可预览');
    const current=await movie(versionId,100);
    const ready=await item();
    assert.equal(ready.deliveryId,current);
    assert.equal(ready.status,'passed');
    assert.equal(ready.statusLabel,'可下载');
    const output=join(backend.project(projectId),'exports',current,'film.mp4');
    assert.equal(await backend.exportFile(projectId,current),output);
    await writeFile(output,Buffer.alloc(5));
    await assert.rejects(backend.exportFile(projectId,current),{status:404});
    assert.equal((await item()).deliveryId,undefined);
    assert.equal((await backend.read({projectId,exportJobId:current})).export.state,'failed');
    await rm(output);
    await assert.rejects(backend.exportFile(projectId,current),{status:404});
    assert.notEqual((await item()).status,'passed');
    assert.equal((await backend.read({projectId})).deliveries.some(x=>x.id===current),false);
    assert.equal(await backend.filmstrip({projectId,deliveryId:current}),null);
    await assert.rejects(backend.exportFile(projectId,'../'),/编号/);
    await assert.rejects(backend.exportFile(randomUUID(),current),{status:404});
  } finally {
    await backend.close();
    await rm(root,{recursive:true,force:true});
  }
});

test('工程全生命周期：重命名、复制副本、版本历史安全回滚、删除与丰富列表', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-lifecycle-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe });
  try {
    const created = await backend.create({ title: '初版作品', brief: '测试工程管理生命周期' });
    const v1 = await backend.save({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      summary: '写入开场标题',
      files: [{ path: 'index.html', content: '<!doctype html><html><body><h1 id="t">V1</h1><script>window.pixeloopFrame=()=>{};</script></body></html>' }],
    });
    const v2 = await backend.save({
      projectId: created.projectId, revision: v1.revision, versionId: v1.versionId,
      summary: '改为第二版',
      files: [{ path: 'index.html', content: '<!doctype html><html><body><h1 id="t">V2</h1><script>window.pixeloopFrame=()=>{};</script></body></html>' }],
    });

    const renamed = await backend.renameProject({ projectId: created.projectId, title: '重命名后的作品' });
    assert.equal(renamed.title, '重命名后的作品');

    const detail = await backend.read({ projectId: created.projectId });
    assert.equal(detail.title, '重命名后的作品');
    assert.equal(detail.history.length, 3);
    assert.equal(detail.history[0].current, true);
    assert.equal(detail.history[1].versionId, v1.versionId);

    // Non-destructive version restore
    const restored = await backend.restoreVersion({
      projectId: created.projectId, revision: v2.revision, versionId: v2.versionId, targetVersionId: v1.versionId,
    });
    assert.notEqual(restored.versionId, v2.versionId);
    assert.notEqual(restored.versionId, v1.versionId);
    const restoredFile = await backend.read({ projectId: created.projectId, path: 'index.html' });
    assert.match(restoredFile.file.content, /V1/);

    // Duplicate project (independent copy)
    const copy = await backend.duplicateProject({ projectId: created.projectId, title: '横竖屏变体' });
    assert.notEqual(copy.projectId, created.projectId);
    assert.equal(copy.title, '横竖屏变体');
    const copyFile = await backend.read({ projectId: copy.projectId, path: 'index.html' });
    assert.match(copyFile.file.content, /V1/);

    // Enriched list metadata
    const list = await backend.list();
    assert.equal(list.length, 2);
    const originalItem = list.find(item => item.projectId === created.projectId);
    assert.equal(originalItem.title, '重命名后的作品');
    assert.equal(originalItem.aspectRatio, '16:9');
    assert.equal(originalItem.resolution, '1080p');
    assert.ok(originalItem.versionCount >= 4);
    assert.ok(originalItem.statusLabel);

    // Delete copy
    const deleted = await backend.deleteProject({ projectId: copy.projectId });
    assert.equal(deleted.deleted, true);
    await assert.rejects(() => backend.state(copy.projectId), /找不到/);
    assert.equal((await backend.list()).length, 1);
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('一键规格转换 reformat 支持画幅、清晰度与帧率自动等比换算', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-reformat-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe });
  try {
    const created = await backend.create({ title: '多画幅测试', brief: '16:9 转 9:16 并降帧率', options: { fps: 30, duration: 6 } });
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      scenes: [
        { id: 's1', title: '开场', frames: 90, layout: 'title', lines: ['第一段说明'], cues: [{ startFrame: 0, endFrame: 60, text: '第一句字幕' }] },
        { id: 's2', title: '结论', frames: 90, layout: 'list', lines: ['要点一', '要点二'] },
      ],
    });
    const reformatted = await backend.reformat({
      projectId: created.projectId, revision: saved.revision, versionId: saved.versionId,
      aspectRatio: '9:16', resolution: '720p', fps: 24,
    });
    assert.equal(reformatted.width, 720);
    assert.equal(reformatted.height, 1280);
    assert.equal(reformatted.fps, 24);
    assert.equal(reformatted.duration, 6);
    const detail = await backend.read({ projectId: created.projectId });
    assert.equal(detail.format.aspectRatio, '9:16');
    assert.equal(detail.format.resolution, '720p');
    assert.equal(detail.scenes[0].frames, 72);
    assert.equal(detail.scenes[1].frames, 72);
    assert.equal(detail.scenes[0].cues[0].endFrame, 48);

    // No-op reformat returns unchanged
    const same = await backend.reformat({
      projectId: created.projectId, revision: reformatted.revision, versionId: reformatted.versionId,
      aspectRatio: '9:16', resolution: '720p', fps: 24,
    });
    assert.equal(same.unchanged, true);
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('清理仍保留播放器可见的两版，下载不读取正在修改的画面或已损坏的其他版本',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-keep-downloads-'));
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  try{
    const first=await backend.create({title:'保留下载',brief:'两个版本'});
    const {projectId,versionId}=await backend.save({...first,summary:'新版',
      files:[{path:'index.html',content:'<!doctype html><div>新版</div><script>window.pixeloopFrame=()=>{};</script>'}]});
    const movie=async(versionId,started,overrides={})=>{
      const id=randomUUID(),dir=join(backend.project(projectId),'exports',id);
      await mkdir(dir,{recursive:true});
      await writeFile(join(dir,'film.mp4'),Buffer.alloc(64));
      await writeFile(join(dir,'job.json'),JSON.stringify({id,projectId,versionId,started,state:'completed',
        mediaBytes:64,path:'/ignored.mp4',...overrides}));
      return id;
    };
    const previous=await movie(first.versionId,1);
    await movie(versionId,2);
    await movie(versionId,3);
    const current=await movie(versionId,4);
    const invalid=await movie(first.versionId,5,{mediaBytes:100});
    const foreign=await movie(first.versionId,6,{projectId:randomUUID()});
    const incomplete=await movie(first.versionId,7,{state:'running'});
    for(const id of [invalid,foreign,incomplete])await assert.rejects(backend.exportFile(projectId,id),{status:404});
    const visible=async()=>(await backend.read({projectId})).deliveries.map(row=>row.id);
    assert.deepEqual(await visible(),[current,previous]);
    const before=await backend.storageSummary(projectId);
    const pruned=await backend.pruneProject(projectId);
    assert.equal(pruned.removedExports,before.prunableExportCount);
    assert.deepEqual(await visible(),[current,previous]);
    await writeFile(join(backend.version(projectId,versionId),'composition.json'),'{');
    await assert.rejects(backend.read({projectId}));
    for(const id of [current,previous])assert.equal(await backend.exportFile(projectId,id),
      join(backend.project(projectId),'exports',id,'film.mp4'));
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('存储统计与安全缓存清理保留当前版本与有效成片，回收中间历史', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-prune-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe });
  try {
    let cur = await backend.create({ title: '存储测试', brief: '多次保存后清理缓存' });
    for (let i = 1; i <= 4; i++) {
      cur = await backend.save({
        projectId: cur.projectId, revision: cur.revision, versionId: cur.versionId,
        summary: `迭代 ${i}`,
        files: [{ path: 'index.html', content: `<!doctype html><html><body><div>${'x'.repeat(2048)}-${i}</div><script>window.pixeloopFrame=()=>{};</script></body></html>` }],
      });
    }
    // Generate a zip package to test package reclamation too
    await backend.delivery(cur.projectId, cur.versionId, 'zip');
    const before = await backend.storageSummary(cur.projectId);
    assert.equal(before.versionCount, 5);
    assert.equal(before.prunableVersionCount, 4);
    assert.ok(before.reclaimableBytes > 0);

    const pruned = await backend.pruneProject(cur.projectId);
    assert.equal(pruned.removedVersions, 4);
    assert.ok(pruned.removedPackages >= 1);
    assert.ok(pruned.reclaimedBytes > 0);
    assert.equal(pruned.summary.versionCount, 1);
    assert.equal(pruned.summary.reclaimableBytes, 0);

    // Current head version is completely intact
    const head = await backend.read({ projectId: cur.projectId, path: 'index.html' });
    assert.match(head.file.content, /-4<\/div>/);
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('多格式交付生成真实封面图 JPG、循环动图 GIF 与独立音轨 M4A，且桌面网关校验新路由', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-delivery-formats-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe });
  try {
    const created = await backend.create({ title: '多格式交付', brief: '验证封面、动图与音频提取', options: { duration: 2, fps: 15 } });
    // Create a real 2s MP4 with audio as a completed export artifact
    const exportId = randomUUID();
    const exportDir = join(root, created.projectId, 'exports', exportId);
    await mkdir(exportDir, { recursive: true });
    const mp4 = join(exportDir, 'film.mp4');
    await exec(ffmpeg, [
      '-nostdin', '-y', '-v', 'error',
      '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x180:rate=15',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2', '-shortest', mp4,
    ], { timeout: 20_000 });
    await writeFile(join(exportDir, 'job.json'), JSON.stringify({
      id: exportId, projectId: created.projectId, versionId: created.versionId,
      state: 'completed', started: Date.now(), checks: { width: 320, height: 180, duration: 2, fps: 15, frames: 30, audio: true, decode: true },
    }));

    const poster = await backend.delivery(created.projectId, created.versionId, 'poster', { at: 0.5 });
    assert.equal(poster.type, 'image/jpeg');
    const posterBytes = await readFile(poster.path);
    assert.equal(posterBytes[0], 0xff);
    assert.equal(posterBytes[1], 0xd8);

    const gif = await backend.delivery(created.projectId, created.versionId, 'gif');
    assert.equal(gif.type, 'image/gif');
    const gifHeader = (await readFile(gif.path)).subarray(0, 6).toString('ascii');
    assert.equal(gifHeader, 'GIF89a');

    const audio = await backend.delivery(created.projectId, created.versionId, 'audio');
    assert.equal(audio.type, 'audio/mp4');
    const probe = JSON.parse((await exec(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', audio.path])).stdout);
    assert.ok(probe.streams.some(s => s.codec_type === 'audio'));
    assert.ok(!probe.streams.some(s => s.codec_type === 'video'));

    // Desktop gateway security checks for new routes
    const gateway = desktopFetch({ ready: Promise.resolve('http://127.0.0.1:1'), token: 'mock-only' });
    const comp = `/api/compositions/${created.projectId}`;
    for (const action of ['rename', 'duplicate', 'delete', 'restore', 'reformat', 'prune']) {
      const noIntent = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`${comp}/${action}`)}`, { method: 'POST', body: '{}' }));
      assert.equal(noIntent.status, 403);
      const withIntent = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`${comp}/${action}`)}`, {
        method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
      }));
      assert.equal(withIntent.status, 503);
    }
    for (const route of [
      `${comp}/storage`,
      `${comp}/delivery/${created.versionId}/poster`,
      `${comp}/delivery/${created.versionId}/gif`,
      `${comp}/delivery/${created.versionId}/audio`,
    ]) {
      const res = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}&at=0.5`));
      assert.equal(res.status, 503);
    }
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('暖池 Chromium 复用加速连续取证并干净关闭', { skip: !process.env.PIXELOOP_TEST_NATIVE }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-pool-'));
  try {
    await writeFile(join(root, 'composition.json'), JSON.stringify({ width: 320, height: 180, fps: 12, duration: 2, audio: [] }));
    await writeFile(join(root, 'index.html'), '<!doctype html><html><body style="margin:0;background:#123;color:#fff"><h1 id="t">Pool</h1><script>window.pixeloopFrame=t=>{document.getElementById("t").textContent="T="+t.toFixed(2);};</script></body></html>');
    const saveImage = async () => 'frame.jpg';
    const first = await inspectComposition({ root, times: [0, 1], saveImage });
    assert.equal(first.samples.length, 2);
    assert.match(first.samples[0].text.join(' '), /T=0\.00/);
    const t0 = Date.now();
    const second = await inspectComposition({ root, times: [0.5, 1.5], saveImage });
    const elapsed = Date.now() - t0;
    assert.equal(second.samples.length, 2);
    assert.match(second.samples[1].text.join(' '), /T=1\.50/);
    assert.ok(elapsed < 4000, `warm pooled inspect should be fast, took ${elapsed}ms`);
  } finally {
    await closeCompositionBrowsers();
    await rm(root, { recursive: true, force: true });
  }
});

test('桌面多镜创作精简首次调用，数字分辨率沿用工程格式',async()=>{
  const {illustratedStart,desktopVideoArgs}=await import('../runtime/plugin.mjs');
  const {singleSceneBrief,registerCompositionTools}=await import('../runtime/composition-tools.mjs');
  const {S}=await import('../runtime/agents.mjs');
  const schemas=new Map();
  registerCompositionTools({install:(key,_,schema)=>schemas.set(key,schema)});
  for(const key of ['pixeloop_create_editable','pixeloop_reformat']){
    const spec=schemas.get(key).properties.resolution;
    assert.equal(spec,S.resolution);
    assert.equal(spec.type,'integer');
    assert.deepEqual(spec.enum,[720,1080]);
  }
  const brief='用 Pixeloop 做一支视频，9 秒横屏无声动画，三个连续镜头，片尾停留一秒。';
  assert.equal(illustratedStart(brief),true);
  assert.equal(singleSceneBrief(brief),false);
  for(const text of ['继续修改'+brief,brief+'沿用已有工程',brief+'用附件','解释一下分镜的作用','用 Pixeloop 做一段 3D 科普动画'])
    assert.equal(illustratedStart(text),false);
  for(const resolution of [720,1080]){
    const args={title:'短片',resolution};
    assert.deepEqual(desktopVideoArgs(args),{...args,resolution:resolution+'p'});
    assert.deepEqual(desktopVideoArgs(desktopVideoArgs(args)),desktopVideoArgs(args));
  }
  assert.deepEqual(desktopVideoArgs({brief}),{brief});
});

test('对话进度按会话隔离，迟到的工具回执和新一轮不沿用旧进度',async()=>{
  const {chatProduction}=await import('../runtime/composition-production.mjs');
  const p=chatProduction(),project={projectId:'a'};
  const older=p.begin('s','pixeloop_plan_repair',project);
  const finish=p.begin('s','pixeloop_test_repair',{...project,brief:'private'});
  assert.equal(p.read('another',project),undefined);
  assert.equal(p.read('s',{projectId:'b'}).bound,false);
  older({status:'failed'});
  assert.equal(p.read('s',project).stage,'comparing');
  assert.equal(p.read('s',project).bound,true);
  finish({status:'pass',detail:'private'});
  assert.equal(p.read('s',project).last,'comparing');
  assert.ok(!JSON.stringify(p.read('s',project)).includes('private'));
  p.begin('s','pixeloop_verify_repair',project)();
  assert.equal(p.read('s',project).stage,'interrupted');
  const late=p.begin('s','pixeloop_quality_review',project);
  p.reset('s');
  late({status:'delivered'});
  assert.equal(p.read('s',project),undefined);
});
