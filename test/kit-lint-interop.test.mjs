import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  camera, counter, ease, frameSpec, interpolate, pathDraw,
  resolveElementTimeline, spring, stagger, typewriter,
} from '../runtime/composition-kit.mjs';
import { lintComposition } from '../runtime/composition-lint.mjs';
import { alignScenesToBeats } from '../runtime/composition-beat-sync.mjs';
import { adaptHtmlTimeline, makeOtio, parseMarkdownScript } from '../runtime/composition-interop.mjs';
import { instantiateBlock } from '../runtime/composition-blocks.mjs';
import { resolveTtsProvider } from '../runtime/narration.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { closeCompositionBrowsers, inspectComposition, renderComposition } from '../runtime/composition-render.mjs';

const ffmpeg = process.env.PIXELOOP_FFMPEG ?? (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const ffprobe = process.env.PIXELOOP_FFPROBE ?? (existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe');

test('pixeloopKit 动效原语、防截断打字机、解耦元素时间线与画幅排版令牌准确确定', () => {
  assert.equal(spring({ frame: 0, fps: 30 }), 0);
  assert.ok(spring({ frame: 15, fps: 30 }) > 0.5);
  assert.equal(spring({ frame: 90, fps: 30 }), 1);
  assert.equal(interpolate(5, [0, 10], [0, 100]), 50);
  assert.equal(interpolate(-5, [0, 10], [0, 100]), 0);
  assert.equal(interpolate(15, [0, 10], [0, 100]), 100);
  assert.equal(stagger(0, 1, { interval: 0.2, duration: 0.4 }), 0);
  assert.equal(stagger(1, 1, { interval: 0.2, duration: 0.4 }), 1);

  // Guaranteed 100% full text at progress >= 1 (fixes final-frame truncation edge case)
  const phrase = 'Make it your own · 中文完整输出';
  assert.equal(typewriter(phrase, 0), '');
  assert.equal(typewriter(phrase, 1), phrase);
  assert.equal(typewriter(phrase, 1.2), phrase);

  assert.equal(counter(0, 12500, 1, { prefix: '¥', suffix: '+' }), '¥12,500+');
  assert.equal(pathDraw(200, 1).strokeDashoffset, '0');
  assert.match(camera({ zoom: 1.15, x: 10, y: -5 }), /scale\(1\.1500\)/);

  // Decoupled element timeline: shifting beat 1 ripples beat 2 automatically
  const tl = resolveElementTimeline(
    [{ id: 'intro', length: 30 }, { id: 'body', length: 45, gap: 5 }, { id: 'outro', length: 20 }],
    { intro: { start: 10, stretch: 1.5 } },
  );
  assert.equal(tl.beats.intro.start, 10);
  assert.equal(tl.beats.intro.length, 45);
  assert.equal(tl.beats.body.start, 60);
  assert.equal(tl.beats.outro.start, 105);
  assert.equal(tl.progress('intro', 55, ease.linear), 1);

  const landscape = frameSpec(1920, 1080);
  const portrait = frameSpec(1080, 1920);
  assert.equal(landscape.isPortrait, false);
  assert.equal(portrait.isPortrait, true);
  assert.ok(portrait.type.display >= 100);
});

test('毫秒级静态预检 Linter 精准拦住结构错误、非确定性动画与重度 CSS 性能陷阱', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-lint-'));
  try {
    await writeFile(join(root, 'composition.json'), JSON.stringify({
      width: 1920, height: 1080, fps: 30, duration: 5, audio: [{ src: 'assets/missing.wav' }],
    }));
    await writeFile(join(root, 'index.html'), `<!doctype html><html><head><style>
      .card { backdrop-filter: blur(36px); transition: opacity 0.4s; animation: spin 2s infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
    </style></head><body>
      <div id="dup">A</div><div id="dup">B</div>
      <img src="https://example.com/bad.png">
      <script>const r = Math.random(); setInterval(() => {}, 100);</script>
    </body></html>`);

    const bad = await lintComposition(root);
    assert.equal(bad.ok, false);
    const errRules = bad.errors.map(e => e.rule);
    assert.ok(errRules.includes('missing-asset'));
    assert.ok(errRules.includes('missing-pixeloop-frame'));
    assert.ok(errRules.includes('duplicate-dom-id'));
    assert.ok(errRules.includes('external-network-resource'));
    const warnRules = bad.warnings.map(w => w.rule);
    assert.ok(warnRules.includes('css-keyframes-nondeterministic'));
    assert.ok(warnRules.includes('css-transition-nondeterministic'));
    assert.ok(warnRules.includes('nondeterministic-js'));
    assert.ok(warnRules.includes('timer-driven-animation'));
    const perfRules = bad.performanceHints.map(h => h.rule);
    assert.ok(perfRules.includes('expensive-backdrop-filter'));
    assert.ok(perfRules.includes('expensive-large-blur'));

    // Clean deterministic HTML passes with 0 errors/warnings/perf hints
    await writeFile(join(root, 'composition.json'), JSON.stringify({ width: 1920, height: 1080, fps: 30, duration: 5, audio: [] }));
    await writeFile(join(root, 'index.html'), '<!doctype html><html><body><h1 id="ok">Clean</h1><script>window.pixeloopFrame=t=>{};</script></body></html>');
    const clean = await lintComposition(root);
    assert.equal(clean.ok, true);
    assert.equal(clean.errors.length, 0);
    assert.equal(clean.warnings.length, 0);
    assert.equal(clean.performanceHints.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('代码演示布局（code / terminal / flow）、现代主题与新物理转场（wipe / zoom）完整编排', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-dev-layouts-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe });
  try {
    const created = await backend.create({ title: '开发者发布片', brief: '演示代码、终端与架构流', options: { fps: 24, duration: 14 } });
    const s1 = instantiateBlock('code-walkthrough', 's1', 24);
    const s2 = { ...instantiateBlock('terminal-demo', 's2', 24), transition: 'wipe' };
    const s3 = { ...instantiateBlock('architecture-flow', 's3', 24), transition: 'zoom' };
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      brand: { name: 'Pixeloop 2.0', style: 'keynote' },
      scenes: [s1, s2, s3],
    });
    const detail = await backend.read({ projectId: created.projectId });
    assert.equal(detail.scenes.length, 3);
    assert.equal(detail.scenes[0].layout, 'code');
    assert.equal(detail.scenes[1].layout, 'terminal');
    assert.equal(detail.scenes[2].layout, 'flow');
    assert.equal(detail.brand.style, 'keynote');

    // OpenTimelineIO (.otio) export
    const otioRes = await backend.delivery(created.projectId, saved.versionId, 'otio');
    const otio = JSON.parse(otioRes.content);
    assert.equal(otio.OTIO_SCHEMA, 'Timeline.1');
    assert.equal(otio.tracks.children[0].children.length, 3);
    assert.equal(otio.tracks.children[0].children[1].metadata.pixeloop.transition, 'wipe');

    // Lint passes cleanly
    const lint = await backend.lint({ projectId: created.projectId });
    assert.equal(lint.ok, true);
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('音乐节拍自动对齐、跨平台 TTS 路由与开放格式互通（Markdown 剧本 / HTML 动画 / 社区模板 / 批量变体）', async () => {
  // Beat-locked scene alignment
  const aligned = alignScenesToBeats(
    [{ id: 'a', frames: 90 }, { id: 'b', frames: 90 }, { id: 'c', frames: 90 }],
    { duration: 9, beats: [0.5, 1.5, 2.5, 3.2, 4.5, 5.8, 7.0, 8.5], tempo: 120 },
    30,
  );
  assert.equal(aligned.method, 'beat');
  assert.equal(aligned.scenes.reduce((s, x) => s + x.frames, 0), 270);
  assert.equal(aligned.scenes[0].frames, 96); // snapped to 3.2s
  assert.equal(aligned.scenes[1].frames, 78); // snapped to 5.8s
  assert.equal(aligned.snapped, 2);

  // Pluggable TTS provider resolution
  assert.equal(resolveTtsProvider('edge'), 'edge');
  assert.equal(resolveTtsProvider('macos'), 'macos');
  if (!process.env.PIXELOOP_TTS_API_KEY || !process.env.PIXELOOP_TTS_ENDPOINT) {
    assert.throws(() => resolveTtsProvider('http-tts'), /PIXELOOP_TTS_ENDPOINT/);
  }

  // Markdown script parser + standalone HTML timeline adapter
  const parsed = parseMarkdownScript(`# 品牌发布片\nBrand colors: #0d1117 #f0f6fc #58a6ff\n### Shot 1 (0-3s): 抛出核心痛点\n### Shot 2 (3-7s): 代码演进高潮\n`);
  assert.equal(parsed.title, '品牌发布片');
  assert.equal(parsed.duration, 7);
  assert.equal(parsed.shots.length, 2);
  assert.equal(parsed.palette.accent, '#58a6ff');

  const adapted = adaptHtmlTimeline('<div data-width="1080" data-height="1920" data-fps="24" data-duration="6"><h1 data-start="0" data-duration="6">Hello Pixeloop</h1></div>');
  assert.equal(adapted.width, 1080);
  assert.equal(adapted.height, 1920);
  assert.equal(adapted.fps, 24);
  assert.equal(adapted.duration, 6);
  assert.match(adapted.html, /window\.pixeloopFrame/);

  // End-to-end import + publish community template + hot-load + batch variants
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-interop-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe });
  try {
    const fromMd = await backend.importExternal({
      kind: 'markdown-script',
      content: '# 社区片头\n### Shot 1 (0-3s): 开场\n### Shot 2 (3-6s): 收尾',
    });
    assert.equal(fromMd.shots, 2);

    const fromHtml = await backend.importExternal({
      kind: 'html-timeline',
      title: 'HTML Demo',
      content: '<body data-width="640" data-height="360" data-fps="24" data-duration="4"><h1>Hi</h1></body>',
    });
    assert.equal(fromHtml.format.width, 640);

    // Publish to local community template library and hot-load
    const published = await backend.publishCommunityTemplate({ projectId: fromMd.projectId });
    assert.equal(published.schema, 'pixeloop-template/v1');
    const catalog = await backend.communityTemplates();
    assert.equal(catalog.length, 1);
    assert.equal(catalog[0].id, published.id);

    // Remix from community template
    const remixed = await backend.importExternal({ kind: 'template', content: JSON.stringify(catalog[0]), title: '二次创作版' });
    assert.equal(remixed.title, '二次创作版');

    // Batch parameterized variants
    const batch = await backend.batchVariants({
      projectId: fromMd.projectId, revision: fromMd.revision, versionId: fromMd.versionId,
      rows: [
        { title: '城市 A', replacements: { 开场: '上海开场' } },
        { title: '城市 B', replacements: { 开场: '深圳开场' } },
      ],
    });
    assert.equal(batch.count, 2);
    const vA = await backend.read({ projectId: batch.variants[0].projectId });
    assert.equal(vA.scenes[0].title, '上海开场');

    // Desktop gateway security checks for all new routes
    const gateway = desktopFetch({ ready: Promise.resolve('http://127.0.0.1:1'), token: 'mock-only' });
    const comp = `/api/compositions/${fromMd.projectId}`;
    for (const route of ['/api/compositions/import', `${comp}/lint`, `${comp}/beat-sync`, `${comp}/publish-template`, `${comp}/batch`]) {
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
        method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
      }))).status, 503);
    }
    for (const route of ['/api/community-templates', `${comp}/delivery/${fromMd.versionId}/otio`, `${comp}/delivery/${fromMd.versionId}/template`]) {
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`))).status, 503);
    }
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('原生 Chromium 实测：pixeloopKit 注入、0-100 质量评分卡、code/terminal/flow 渲染与多路并行分片提速', { skip: !process.env.PIXELOOP_TEST_NATIVE }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-parallel-native-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe });
  try {
    // 1. Structured dev layouts + keynote theme + scorecard
    const created = await backend.create({ title: '并行渲染实测', brief: '验证代码/终端/流图与并行分片渲染', options: { fps: 24, duration: 5, resolution: '720p' } });
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      brand: { name: 'Pixeloop', style: 'keynote' },
      scenes: [
        instantiateBlock('code-walkthrough', 's1', 24, { frames: 48 }),
        { ...instantiateBlock('terminal-demo', 's2', 24, { frames: 36 }), transition: 'wipe' },
        { ...instantiateBlock('architecture-flow', 's3', 24, { frames: 36 }), transition: 'zoom' },
      ],
    });
    const work = backend.version(created.projectId, saved.versionId);
    const inspected = await inspectComposition({ root: work, times: [0.8, 2.8, 4.4], saveImage: async () => 'f.jpg' });
    assert.ok(inspected.scorecard);
    assert.ok(inspected.scorecard.overall >= 70, `scorecard overall should be healthy, got ${inspected.scorecard.overall}`);
    assert.equal(inspected.lint.ok, true);

    // 2. Compare 1-worker vs 3-worker parallel sharded render on 120 frames (720p24)
    const out1 = join(root, 'single.mp4');
    const out3 = join(root, 'parallel.mp4');
    const t1 = Date.now();
    const res1 = await renderComposition({ root: work, output: out1, ffmpeg, ffprobe, audio: 'silent', quality: 'draft', workers: 1 });
    const ms1 = Date.now() - t1;
    assert.equal(res1.frames, 120);
    assert.equal(res1.workers, 1);

    const t3 = Date.now();
    const res3 = await renderComposition({ root: work, output: out3, ffmpeg, ffprobe, audio: 'silent', quality: 'draft', workers: 3 });
    const ms3 = Date.now() - t3;
    assert.equal(res3.frames, 120);
    assert.equal(res3.workers, 3);
    assert.equal(res3.decode, true);

    t.diagnostic(JSON.stringify({ frames: 120, singleMs: ms1, parallel3Ms: ms3, speedup: Number((ms1 / Math.max(1, ms3)).toFixed(2)), scorecard: inspected.scorecard }));
  } finally {
    await backend.close();
    await closeCompositionBrowsers();
    await rm(root, { recursive: true, force: true });
  }
});
