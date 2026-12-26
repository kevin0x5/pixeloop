import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { availableChromium } from '../runtime/composition-render.mjs';
import { kitClientScript } from '../runtime/composition-kit.mjs';
import { tokenizeCaption, alignWordsForCue } from '../runtime/kinetic-captions.mjs';
import { narrationLanguages } from '../runtime/narration.mjs';
import { handleMcpRequest } from '../runtime/mcp.mjs';

const exec = promisify(execFile);

test('字级卡拉 OK 动效字幕支持中英混排切分、音频能量对齐、Kit 渲染原语与 8 语种本地旁白', async () => {
  for (const lang of ['zh', 'yue', 'en', 'ja', 'ko', 'fr', 'de', 'es']) {
    assert.ok(narrationLanguages.includes(lang), `missing language ${lang}`);
  }

  const tokens = tokenizeCaption('Pixeloop 3× 并行渲染，快到离谱！');
  assert.deepEqual(tokens, ['Pixeloop', '3×', '并', '行', '渲', '染，', '快', '到', '离', '谱！']);

  const words = alignWordsForCue({
    start: 1.0,
    end: 3.0,
    text: 'Code every pixel 100%',
    emphasis: ['pixel'],
    audioEnergy: [0, 0, 0.4, 0.8, 1.0, 0.9, 0.7, 0.5, 0.2, 0],
  });
  assert.equal(words.length, 4);
  assert.ok(words[0].start > 1.0, 'leading silence should trim word start');
  assert.equal(words[2].emphasize, true);
  assert.equal(words[3].emphasize, true);

  // Verify kitClientScript exposes window.pixeloopKit.ui.kineticCaption
  const sandbox = { location: { search: '' } };
  const fn = new Function('window', 'location', kitClientScript(1920, 1080));
  fn(sandbox, sandbox.location);
  for (const style of ['karaoke', 'pop', 'wipe', 'highlight']) {
    const html = sandbox.pixeloopKit.ui.kineticCaption({ words, time: words[1].start + 0.01, style });
    assert.match(html, /data-pixeloop-caption="1"/);
    assert.match(html, /every/);
  }

  const root = await mkdtemp(join(tmpdir(), 'pixeloop-kinetic-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3' });
  try {
    const created = await backend.create({ title: '字幕对齐工程', brief: '测试音频能量字级对齐', options: { duration: 4, fps: 24 } });
    const wavPath = join(root, 'voice.wav');
    await exec(backend.ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', wavPath]);
    const imported = await backend.importMedia(created.projectId, 'voice-1', wavPath, 'voice.wav');
    const attached = await backend.attachAudioTracks({
      projectId: created.projectId, revision: imported.revision, versionId: imported.versionId,
      tracks: [{ path: imported.path, start: 0, duration: 4, gain: 0.9, role: 'narration' }],
    });
    const res = await backend.kineticCaptions({
      projectId: created.projectId,
      versionId: attached.versionId,
      style: 'pop',
      cues: [{ start: 0.2, end: 3.8, text: '欢迎使用 Pixeloop 2026' }],
    });
    assert.equal(res.style, 'pop');
    assert.equal(res.alignedWithAudio, true);
    assert.equal(res.cueCount, 1);
    assert.ok(res.wordCount >= 6);

    const mcp = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'pixeloop_kinetic_captions', arguments: { projectId: created.projectId, style: 'highlight', cues: [{ start: 0, end: 2, text: '秒级增量导出' }] } },
    }, { backend, python: backend.python });
    const parsed = JSON.parse(mcp.result.content[0].text);
    assert.equal(parsed.style, 'highlight');
    assert.equal(parsed.cueCount, 1);
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('本地可编程 Motion Blocks 插件体系支持静态预检、热加载插入、MCP 调用与桌面网关鉴权', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-blocks-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3' });
  try {
    // Static preflight rejects incomplete block template
    await assert.rejects(() => backend.blockPlugins.install({
      id: 'bad-chart', title: '空图表', template: { layout: 'chart', values: [{ label: '仅一项', value: 10 }] },
    }), /预检未通过/);

    // Install verified custom local block plugin
    const installed = await backend.blockPlugins.install({
      id: 'kpi-spotlight',
      title: '核心指标聚焦',
      description: '三项核心增长 KPI 卡片动效积木',
      seconds: 3,
      tags: ['kpi', 'launch'],
      template: {
        layout: 'chart',
        motion: 'stagger',
        transition: 'wipe',
        values: [{ label: '帧复用率', value: 85 }, { label: '并行提速', value: 320 }],
      },
    });
    assert.equal(installed.id, 'kpi-spotlight');
    assert.equal(installed.verified, true);

    const list = await backend.blockPlugins.list();
    assert.ok(list.some(b => b.id === 'kpi-spotlight' && b.builtin === false));
    assert.ok(list.some(b => b.id === 'code-walkthrough' && b.builtin === true));

    // Insert custom plugin block directly into a real project via MCP
    const created = await backend.create({ title: '插件插入工程', brief: '测试自定义动效积木', options: { duration: 6, fps: 24 } });
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      scenes: [{ id: 'intro', title: '开场', frames: 72, layout: 'title', motion: 'push', transition: 'cut', lines: ['开场'] }],
      summary: '初始化开场镜头',
    });
    const mcpInsert = await handleMcpRequest({
      jsonrpc: '2.0', id: 2, method: 'tools/call',
      params: {
        name: 'pixeloop_blocks',
        arguments: {
          action: 'insert',
          blockId: 'kpi-spotlight',
          projectId: created.projectId,
          revision: saved.revision,
          versionId: saved.versionId,
          fields: { title: '季度 KPI 实测' },
        },
      },
    }, { backend, python: backend.python });
    const inserted = JSON.parse(mcpInsert.result.content[0].text);
    assert.ok(inserted.sceneId);

    const read = await backend.read({ projectId: created.projectId });
    assert.equal(read.scenes.length, 2);
    assert.equal(read.scenes[1].title, '季度 KPI 实测');
    assert.equal(read.scenes[1].layout, 'chart');

    // Built-in protection & custom removal
    await assert.rejects(() => backend.blockPlugins.remove('code-walkthrough'), /不可删除/);
    await backend.blockPlugins.remove('kpi-spotlight');
    assert.equal(await backend.blockPlugins.get('kpi-spotlight'), null);

    // Desktop gateway allowlist & intent security
    const gateway = desktopFetch({ ready: Promise.reject(new Error('offline')), token: 't' });
    const pid = created.projectId;
    for (const route of ['/api/blocks', '/api/blocks/delete', `/api/compositions/${pid}/kinetic-captions`]) {
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
        method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
      }))).status, 503);
    }
    for (const route of ['/api/blocks', `/api/compositions/${pid}/filmstrip`, `/api/compositions/${pid}/kinetic-captions`]) {
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`))).status, 503);
    }
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('原生 Chromium 实测：脏段并行分片增量导出提速 + 本地视频胶片条缓存', {
  skip: !process.env.PIXELOOP_TEST_NATIVE || !availableChromium(),
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-filmstrip-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium: availableChromium() });
  try {
    const created = await backend.create({ title: '胶片条与并行增量实测', brief: '验证并行脏段增量与胶片条', options: { duration: 6, fps: 24, resolution: '720p' } });
    const s1 = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      scenes: [
        { id: 's1', title: '开场大字', frames: 48, layout: 'title', motion: 'push', transition: 'cut', lines: ['Pixeloop'] },
        { id: 's2', title: '中段数据', frames: 48, layout: 'list', motion: 'stagger', transition: 'cut', lines: ['增量导出', '本地闭环'] },
        { id: 's3', title: '尾帧收口', frames: 48, layout: 'title', motion: 'reveal', transition: 'cut', lines: ['零外部依赖'] },
      ],
      summary: '初版三镜',
    });
    const fullStart = Date.now();
    const fullJob = await backend.render({
      projectId: created.projectId, revision: s1.revision, versionId: s1.versionId,
      audio: 'silent', quality: 'draft', waitSeconds: 90,
    });
    const fullMs = Date.now() - fullStart;
    assert.equal(fullJob.state, 'completed');

    // Generate real JPEG thumbnail filmstrip & verify cache hit
    const strip1 = await backend.filmstrip({ projectId: created.projectId, count: 8, thumbWidth: 120 });
    assert.ok(strip1 && strip1.bytes.length > 500);
    assert.equal(strip1.bytes[0], 0xff);
    assert.equal(strip1.bytes[1], 0xd8);
    const strip2 = await backend.filmstrip({ projectId: created.projectId, count: 8, thumbWidth: 120 });
    assert.equal(strip1, strip2, 'filmstrip should hit memory cache');

    // Edit middle 48-frame scene -> triggers multi-worker dirty-scoped incremental render
    const edited = await backend.editScene({
      projectId: created.projectId, revision: s1.revision, versionId: s1.versionId,
      sceneId: 's2', patch: { title: '多路脏段增量', lines: ['复用 96 帧', '2 Worker 并发渲染 48 帧'] },
    });
    assert.equal(await backend.filmstrip({projectId:created.projectId}),null,'new version must not display the earlier filmstrip');
    assert.equal(await backend.filmstrip({projectId:created.projectId,deliveryId:fullJob.id,count:8,thumbWidth:120}),strip1);
    const incStart = Date.now();
    const incJob = await backend.render({
      projectId: created.projectId, revision: edited.revision, versionId: edited.versionId,
      audio: 'silent', quality: 'draft', waitSeconds: 90,
    });
    const incMs = Date.now() - incStart;
    assert.equal(incJob.state, 'completed');
    assert.equal(incJob.picture?.mode, 'incremental');
    assert.equal(incJob.picture?.reusedFrames, 96);
    assert.equal(incJob.picture?.renderedFrames, 48);
    assert.ok(incMs < fullMs, `expected multi-worker incremental (${incMs}ms) < full (${fullMs}ms)`);
    t.diagnostic(JSON.stringify({
      fullMs, incMs, speedup: Number((fullMs / Math.max(1, incMs)).toFixed(2)),
      filmstripBytes: strip1.bytes.length,
    }));
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});
