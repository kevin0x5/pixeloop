import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { availableChromium } from '../runtime/composition-render.mjs';
import { resolveStillOptions } from '../runtime/composition-image.mjs';
import { handleMcpRequest } from '../runtime/mcp.mjs';

test('静图参数校验、画幅预设解析与桌面网关静图/套图路由安全', async () => {
  const film = { width: 1920, height: 1080, fps: 30, duration: 6 };
  const opts = resolveStillOptions(film, { format: 'png', scale: 2, aspectRatio: '3:4', transparent: true });
  assert.equal(opts.width, 1080);
  assert.equal(opts.height, 1440);
  assert.equal(opts.dpr, 2);
  assert.equal(opts.transparent, true);

  assert.throws(() => resolveStillOptions(film, { format: 'jpeg', transparent: true }), /透明底/);
  assert.throws(() => resolveStillOptions(film, { format: 'bmp' }), /静图格式/);
  assert.throws(() => resolveStillOptions(film, { aspectRatio: '21:9' }), /不支持的静图画幅/);

  const gateway = desktopFetch({ ready: Promise.reject(new Error('offline')), token: 't' });
  const pid = '11111111-1111-4111-8111-111111111111';
  const imgId = '22222222-2222-4222-8222-222222222222';
  for (const route of [`/api/compositions/${pid}/render-image`, `/api/compositions/${pid}/render-carousel`]) {
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
      method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
    }))).status, 503);
  }
  for (const route of [
    `/api/compositions/${pid}/images/${imgId}/still.png`,
    `/api/compositions/${pid}/images/${imgId}/slide-01.webp`,
    `/api/compositions/${pid}/images/${imgId}/carousel.zip`,
  ]) {
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`))).status, 503);
  }
  // Traversal / invalid filename rejected with 404
  assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${pid}/images/${imgId}/secret.txt`)}`))).status, 404);
});

test('原生 Chromium 实测：超清 2× 静图直出、透明底、3:4 多页套图 ZIP 且完全不影响视频工程导出', {
  skip: !process.env.PIXELOOP_TEST_NATIVE || !availableChromium(),
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-still-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium: availableChromium() });
  try {
    const created = await backend.create({
      title: '图文视频双栖实测',
      brief: '验证静图与套图直出零视频退化',
      options: { duration: 4, fps: 24, resolution: '720p' },
    });
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      scenes: [
        { id: 'c1', title: '封面主视觉', frames: 32, layout: 'title', motion: 'push', transition: 'cut', lines: ['Pixeloop Visual'] },
        { id: 'c2', title: '核心特性', frames: 32, layout: 'list', motion: 'stagger', transition: 'cut', lines: ['超清 2× 静图', '多页套图 ZIP'] },
        { id: 'c3', title: '性能对比', frames: 32, layout: 'chart', motion: 'stagger', transition: 'cut', values: [{ label: '静图直出', value: 98 }, { label: '增量导出', value: 94 }] },
      ],
      summary: '创建三镜视觉工程',
    });

    // 1. Direct 2x Retina 3:4 still image capture without mutating 16:9 video project
    const t0 = Date.now();
    const still = await backend.renderImage({
      projectId: created.projectId,
      versionId: saved.versionId,
      format: 'png',
      scale: 2,
      aspectRatio: '3:4',
    });
    const stillMs = Date.now() - t0;
    assert.equal(still.format, 'png');
    assert.equal(still.width, 2160);
    assert.equal(still.height, 2880);
    const pngBytes = await readFile(still.path);
    assert.deepEqual([...pngBytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

    // 2. Transparent WebP capture
    const transparent = await backend.renderImage({
      projectId: created.projectId,
      versionId: saved.versionId,
      format: 'webp',
      scale: 1,
      transparent: true,
    });
    assert.equal(transparent.transparent, true);
    assert.equal(transparent.format, 'webp');
    assert.ok(transparent.bytes > 200);

    // 3. Multi-page carousel deck via MCP
    const t1 = Date.now();
    const mcpRes = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {
        name: 'pixeloop_render_carousel',
        arguments: { projectId: created.projectId, format: 'png', scale: 2, aspectRatio: '3:4' },
      },
    }, { backend, python: backend.python });
    const carouselMs = Date.now() - t1;
    const deck = JSON.parse(mcpRes.result.content[0].text);
    assert.equal(deck.count, 3);
    assert.equal(deck.slides.length, 3);
    assert.ok(deck.zipMediaPath.endsWith('/carousel.zip'));

    // 4. Verify original 16:9 video project is 100% untouched & renders cleanly
    const read = await backend.read({ projectId: created.projectId });
    assert.equal(read.versionId, saved.versionId);
    const videoJob = await backend.render({
      projectId: created.projectId, revision: saved.revision, versionId: saved.versionId,
      audio: 'silent', quality: 'draft', waitSeconds: 90,
    });
    assert.equal(videoJob.state, 'completed');
    assert.equal(videoJob.checks.width, 1280);
    assert.equal(videoJob.checks.height, 720);
    assert.equal(videoJob.checks.frames, 96);

    t.diagnostic(JSON.stringify({
      stillMs, stillSize: `${still.width}x${still.height}`, stillKB: Math.round(still.bytes / 1024),
      carouselMs, slides: deck.count,
    }));
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});
