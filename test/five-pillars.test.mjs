import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { availableChromium, renderComposition } from '../runtime/composition-render.mjs';
import { planAutoSfxFromScenes, synthesizeSfxTrack } from '../runtime/synth-engine.mjs';
import { detectTtsCapabilities, resolveTtsProvider } from '../runtime/narration.mjs';
import { runDoctor } from '../runtime/doctor.mjs';
import { startHttpMcpServer } from '../runtime/mcp.mjs';

const chromium = availableChromium();

test('P0-1: 自动拟音规划与 48kHz 合成且无 .tmp.wav 临时文件泄漏', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-sfx-test-'));
  try {
    const scenes = [
      { id: 's1', layout: 'title', frames: 48, transition: 'cut' },
      { id: 's2', layout: 'screencast', frames: 72, transition: 'morph', screencast: { steps: [{ at: 0.5, x: 0.6, y: 0.4, zoom: 1.7, click: true }] } },
      { id: 's3', layout: 'chart', motion: 'stagger', frames: 48, transition: 'wipe', values: [{ label: 'A', value: 10 }, { label: 'B', value: 20 }] },
    ];
    const events = planAutoSfxFromScenes(scenes, 24);
    assert.deepEqual(events.filter(e => e.semantic === 'reading').map(e => e.frame), [129, 141]);
    assert.ok(events.length >= 5);
    assert.ok(events.some(e => e.kind === 'click'));
    assert.ok(events.some(e => e.kind === 'whoosh'));
    const out = join(dir, 'sfx.m4a');
    const res = await synthesizeSfxTrack({ output: out, duration: 7, events, ffmpeg: 'ffmpeg' });
    assert.equal(res.eventCount, events.length);
    assert.ok((await stat(out)).size > 1000);
    assert.equal(existsSync(out + '.tmp.wav'), false, '.tmp.wav 必须在转码后自动清理');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('P0-3 & P1-5: 神经 TTS 能力探测与 Doctor 真实 Chromium 探测', async () => {
  const caps = await detectTtsCapabilities();
  assert.ok(['kokoro', 'piper', 'cosyvoice', 'http-tts', 'edge', 'macos', 'unavailable'].includes(caps.active));
  assert.ok(caps.providers.kokoro && caps.providers.piper && caps.providers.cosyvoice);
  assert.equal(resolveTtsProvider('kokoro'), 'kokoro');
  assert.throws(() => resolveTtsProvider('piper'), /PIXELOOP_PIPER_MODEL/);

  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-doc-test-'));
  try {
    const report = await runDoctor({ dataDir: dir });
    assert.ok(report.ttsCapabilities);
    const chromeCheck = report.checks.find(c => c.id === 'chromium');
    assert.ok(chromeCheck);
    assert.ok(!String(chromeCheck.fix ?? '').includes('PIXELOOP_CHROME='), '修复指引应指向 PIXELOOP_CHROMIUM');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('P1-9: Streamable HTTP MCP 批处理数量上限保护（>20 拒绝）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-mcp-batch-'));
  const srv = await startHttpMcpServer({ dataRoot: dir, port: 0 });
  try {
    const batch = Array.from({ length: 21 }, (_, i) => ({ jsonrpc: '2.0', id: i + 1, method: 'ping' }));
    const res = await fetch(srv.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(batch),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error.message, /Batch limit/);
  } finally {
    await srv.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('P0-1/2/4/5: screencast、morph 转场、TeX 公式/向量场/注意力、model3d 爆炸视图、Motion Blur 与交互课件导出', { skip: !chromium }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-5p-test-'));
  const backend = new NativeComposition({ root: dir, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium });
  try {
    const created = await backend.create({ title: 'Five Pillars', brief: 'regression suite', options: { duration: 6, fps: 24, resolution: '720p' } });
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      brand: { name: 'PIXELOOP', style: 'aurora' },
      scenes: [
        { id: 'sc1', title: '自动跟焦演示', layout: 'screencast', motion: 'hold', frames: 48, transition: 'cut',
          screencast: { steps: [{ at: 0.6, x: 0.6, y: 0.4, zoom: 1.65, click: true, callout: 'Smart Focus' }] } },
        { id: 'sc2', title: '公式平滑变形', layout: 'explainer', motion: 'hold', frames: 48, transition: 'morph',
          explainer: { mode: 'formula', fromFormula: 'E = \\frac{1}{2}mv^2', toFormula: 'E = mc^2', steps: ['TeX→SVG 零依赖排版'] } },
        { id: 'sc3', title: '3D 爆炸视图与标注', layout: 'model3d', motion: 'hold', frames: 48, transition: 'blend',
          model3d: { explode: 0.4, callouts: [{ label: 'IBL Softbox', x: 0.76, y: 0.3 }] } },
      ],
      summary: 'five pillars test',
    });

    const still = await backend.renderImage({ projectId: created.projectId, versionId: saved.versionId, at: 0.8, format: 'png', scale: 1 });
    assert.ok(still.bytes > 10_000);

    const courseware = await backend.delivery(created.projectId, saved.versionId, 'explainer-html');
    assert.equal(courseware.type, 'text/html; charset=utf-8');
    assert.ok(courseware.content.includes('px-ex-scrub'));
    assert.ok(courseware.content.includes('morphFormula'));

    const mbOut = join(dir, 'mb.mp4');
    await renderComposition({
      root: backend.version(created.projectId, saved.versionId),
      output: mbOut, chromium, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe',
      audio: 'silent', quality: 'draft', reviewRange: { first: 0, end: 12 }, workers: 1,
      motionBlur: { samples: 2, shutterAngle: 180 },
    });
    assert.ok((await stat(mbOut)).size > 5000);
  } finally {
    await backend.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('Quiet Craft: graphite/linen 主题、redline 原地红线演进、材质滤镜与反装饰过载审计门禁', { skip: !chromium }, async () => {
  const { auditStillImage } = await import('../runtime/composition-image.mjs');
  const { writeFile } = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-quiet-test-'));
  const backend = new NativeComposition({ root: dir, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium });
  try {
    const c = await backend.create({ title: 'Quiet Craft', brief: 'verify quiet themes & redline', options: { duration: 4, fps: 24, resolution: '720p' } });
    const s = await backend.saveScenes({
      projectId: c.projectId, revision: c.revision, versionId: c.versionId,
      brand: { name: 'October 2026', style: 'graphite', palette: { surface: '#121214', text: '#f4f4f5', accent: '#d97706' } },
      scenes: [
        { id: 'q1', title: '静谧克制数据页', layout: 'chart', motion: 'hold', frames: 48, values: [{ label: 'A', value: 42 }, { label: 'B', value: 78 }, { label: 'C', value: 64 }] },
        { id: 'q2', title: '红线演进', layout: 'redline', motion: 'hold', frames: 48, redline: {} },
      ],
      summary: 'quiet craft',
    });
    const cleanAudit = await backend.auditImage({ projectId: c.projectId, versionId: s.versionId, at: 0.5 });
    assert.equal(cleanAudit.axes.restraint, 100);
    assert.ok(cleanAudit.score >= 95);

    const noisyDir = join(dir, 'noisy');
    await (await import('node:fs/promises')).mkdir(noisyDir, { recursive: true });
    await writeFile(join(noisyDir, 'composition.json'), JSON.stringify({ width: 1280, height: 720, fps: 24, duration: 1 }));
    await writeFile(join(noisyDir, 'index.html'), `<!doctype html><html><body style="margin:0;width:1280px;height:720px;background:#0e0720;color:#fff;padding:80px;box-sizing:border-box">
      <h1 style="font-size:52px;font-style:italic;background:linear-gradient(90deg,#a855f7,#38bdf8);-webkit-background-clip:text;-webkit-text-fill-color:transparent">超级赋能!! 🚀</h1>
      <div style="display:flex;gap:16px">
        <div style="padding:16px;box-shadow:0 0 32px rgba(168,85,247,.7)"><span style="font-size:14px;letter-spacing:-0.6px">✨ 标签</span></div>
        <div style="padding:16px;box-shadow:0 0 32px rgba(56,189,248,.7)"><span>🔥 指标</span></div>
        <div style="padding:16px;box-shadow:0 0 32px rgba(244,114,182,.7)"><span>⚡ 数据</span></div>
      </div><script>window.pixeloopFrame=()=>{};</script></body></html>`);
    const noisyAudit = await auditStillImage({ root: noisyDir, chromium, at: 0 });
    assert.ok(noisyAudit.axes.restraint <= 40, '反装饰过载门禁应明显扣分');
    assert.ok(noisyAudit.metrics.restraintSignals.gradientTextCount >= 1);
    assert.ok(noisyAudit.metrics.restraintSignals.cjkItalicCount >= 1);
    assert.ok(noisyAudit.metrics.restraintSignals.emojiDecorationCount >= 1);

    // Single-file animated SVG v2 with living botanical art, brush calligraphy, scrubber, FFT EQ & DCT spectral audio decoder
    const svgStory = await backend.delivery(c.projectId, s.versionId, 'svg-story');
    assert.equal(svgStory.type, 'image/svg+xml; charset=utf-8');
    assert.ok(svgStory.content.startsWith('<?xml version="1.0"'));
    assert.ok(svgStory.content.includes('id="px-svg-story"'));
    assert.ok(svgStory.content.includes('px-eq-bars'));
    assert.ok(svgStory.content.includes('px-scrub-hit'));
    assert.ok(svgStory.content.includes('decodeSpectral'));
    assert.ok(svgStory.content.includes('AudioContext'));

    // Mathematical round-trip proof for pure-code Windowed DCT-II Spectral Audio Codec
    const { encodeSpectralSamples, decodeSpectralSamples } = await import('../runtime/spectral-audio.mjs');
    const sr = 16000;
    const orig = new Float32Array(sr); // 1 second harmonic chord signal
    for (let i = 0; i < sr; i++) {
      const t = i / sr;
      orig[i] = 0.45 * Math.sin(2 * Math.PI * 440 * t) + 0.3 * Math.sin(2 * Math.PI * 660 * t) + 0.2 * Math.sin(2 * Math.PI * 880 * t);
    }
    const encoded = encodeSpectralSamples(orig, { sampleRate: sr, topK: 16 });
    const recon = decodeSpectralSamples(encoded);
    let dot = 0, normA = 0, normB = 0;
    for (let i = 512; i < sr - 512; i++) {
      dot += orig[i] * recon[i];
      normA += orig[i] * orig[i];
      normB += recon[i] * recon[i];
    }
    const corr = dot / Math.sqrt(normA * normB);
    assert.ok(corr > 0.98, `DCT 频域纯代码重构相关性应 > 0.98，实测 ${corr.toFixed(4)}`);
  } finally {
    await backend.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('手绘批注、信息图渲染、镜头多样性检查与分镜审片', { skip: !chromium }, async () => {
  const { auditSceneVariety } = await import('../runtime/composition-lint.mjs');
  const monotone = auditSceneVariety([
    { id: 'a', layout: 'title', frames: 90, transition: 'blend' },
    { id: 'b', layout: 'title', frames: 90, transition: 'blend' },
    { id: 'c', layout: 'title', frames: 90, transition: 'blend' },
    { id: 'd', layout: 'title', frames: 90, transition: 'blend' },
  ], 30);
  assert.ok(monotone.score < 70, '连续重复构图与转场应被多样性审计扣分');
  assert.ok(monotone.issues.some(i => i.rule === 'consecutive-same-layout'));
  assert.ok(monotone.issues.some(i => i.rule === 'low-layout-diversity'));

  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-hs-test-'));
  const backend = new NativeComposition({ root: dir, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium });
  try {
    const c = await backend.create({ title: 'Infographic & Storyboard', brief: 'Check sketch overlays and the storyboard for an infographic', options: { duration: 6, fps: 24, resolution: '720p' } });
    const s = await backend.saveScenes({
      projectId: c.projectId, revision: c.revision, versionId: c.versionId,
      brand: { name: 'Editorial Q4', style: 'graphite', palette: { surface: '#121214', text: '#f4f4f5', accent: '#d97706' } },
      scenes: [
        { id: 'i1', title: '增长时间轴', layout: 'infographic', motion: 'hold', frames: 48, transition: 'cut',
          infographic: { kind: 'timeline', items: [{ label: '架构设计', value: 'Q1', sub: '本地确定性引擎' }, { label: '像素闭环', value: 'Q2', sub: '五维体检上线' }, { label: '全介质交付', value: 'Q3', sub: '视频/PDF/SVG' }] } },
        { id: 'i2', title: '转化漏斗拆解', layout: 'infographic', motion: 'hold', frames: 48, transition: 'wipe',
          infographic: { kind: 'funnel', items: [{ label: '触达曝光', value: '100%' }, { label: '黄金 3 秒留存', value: '64%' }, { label: '点击转化', value: '28%' }] } },
        { id: 'i3', title: '技术路线四象限', layout: 'infographic', motion: 'hold', frames: 48, transition: 'morph',
          infographic: { kind: 'quadrant', sketch: true, items: [{ label: 'Pixeloop 闭环', value: 'A+', sub: '可控 + 零幻觉' }, { label: '手工剪辑', value: 'B', sub: '高人力成本' }, { label: '盲渲染模板', value: 'C', sub: '易穿模遮挡' }, { label: '纯抽卡生成', value: 'B-', sub: '难精准微调' }] } },
      ],
      summary: 'infographic + storyboard',
    });
    const lintRes = await backend.lint({ projectId: c.projectId, versionId: s.versionId });
    assert.ok(lintRes.variety && typeof lintRes.variety.score === 'number');

    const sb = await backend.delivery(c.projectId, s.versionId, 'storyboard-html');
    assert.equal(sb.type, 'text/html; charset=utf-8');
    assert.equal(sb.summary.shotCount, 3);
    assert.ok(sb.content.includes('data:image/jpeg;base64,'));
    assert.ok(sb.content.includes('导出审片结论 JSON'));
  } finally {
    await backend.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('Logo Studio + DESIGN.md 契约 + logoreveal & barrace 动态模板', { skip: !chromium }, async () => {
  const { exportLogoBrandKit } = await import('../runtime/logo-studio.mjs');
  const { exportDesignMd, importDesignMd } = await import('../runtime/brand-kits.mjs');
  const { readFile } = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-logo-suite-'));
  const backend = new NativeComposition({ root: dir, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium });
  try {
    const kitDir = join(dir, 'brand-kit');
    const res = await exportLogoBrandKit({
      brandName: 'PIXELOOP',
      tagline: 'Code Every Pixel · Loop Until Perfect',
      archetype: 'loop',
      accent: '#d97706',
      outputDir: kitDir,
      chromium,
    });
    assert.ok(res.fileCount >= 20, `Logo 品牌包应产出 20+ 文件，实测 ${res.fileCount}`);
    const ico = await readFile(res.faviconIco);
    assert.equal(ico.readUInt16LE(0), 0);
    assert.equal(ico.readUInt16LE(2), 1, 'favicon.ico 必须为合法 ICO 头');
    assert.equal(ico.readUInt16LE(4), 4, 'favicon.ico 应内嵌 16/32/48/64 四帧');

    // DESIGN.md round-trip contract
    const md = await readFile(join(kitDir, 'DESIGN.md'), 'utf8');
    const imported = importDesignMd(md);
    assert.equal(imported.brandName, 'PIXELOOP');
    assert.equal(imported.palette.accent, '#d97706');
    assert.ok(exportDesignMd(imported).includes('PIXELOOP'));

    // logoreveal + barrace structured motion scenes
    const c = await backend.create({ title: 'Viral Motion', brief: 'logoreveal + barrace', options: { duration: 6, fps: 24, resolution: '720p' } });
    const s = await backend.saveScenes({
      projectId: c.projectId, revision: c.revision, versionId: c.versionId,
      brand: { name: 'PIXELOOP', style: 'graphite', palette: { surface: '#121214', text: '#f4f4f5', accent: '#d97706' } },
      scenes: [
        { id: 'br1', title: '演示数据的分期排名', layout: 'barrace', motion: 'hold', frames: 72, transition: 'cut', barrace: { unit: 'K' } },
        { id: 'lr1', title: 'PIXELOOP', layout: 'logoreveal', motion: 'hold', frames: 72, transition: 'blend', logoreveal: { brandName: 'PIXELOOP', tagline: 'Code Every Pixel', archetype: 'loop', url: 'pixeloop.dev' } },
      ],
      summary: 'barrace + logoreveal',
    });
    const img1 = await backend.renderImage({ projectId: c.projectId, versionId: s.versionId, at: 2.2, format: 'png', scale: 1 });
    const img2 = await backend.renderImage({ projectId: c.projectId, versionId: s.versionId, at: 5.0, format: 'png', scale: 1 });
    assert.ok(img1.bytes > 10_000 && img2.bytes > 10_000);
  } finally {
    await backend.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('OKLCH 22-Token 感知色阶引擎、YAML 9 章节 DESIGN.md 与 expressive/precision 主题', { skip: !chromium }, async () => {
  const { deriveTonalSystem, renderDesignSpecSheetHtml, renderStandardDesignMd, renderTokensCss } = await import('../runtime/design-tokens.mjs');
  for (const mode of ['light', 'dark']) {
    const sys = deriveTonalSystem({ seed: '#6750a4', mode, variant: 'expressive', brandName: 'Pixeloop Expressive' });
    assert.ok(sys.contrastAudit.inkOnCanvas >= 7.0, `${mode} 模式主文字对比度须 >= 7:1，实测 ${sys.contrastAudit.inkOnCanvas}`);
    assert.ok(sys.contrastAudit.onPrimaryContrast >= 4.5, `${mode} 模式按钮对比度须 >= 4.5:1`);
    const md = renderStandardDesignMd(sys);
    assert.ok(md.startsWith('---\nname:'));
    assert.ok(md.includes('## 9. Agent Quick Reference'));
    assert.ok(renderTokensCss(sys).includes('--px-primary-container:'));
    assert.ok(renderDesignSpecSheetHtml(sys).includes('DARK MODE'));
  }

  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-tonal-test-'));
  const backend = new NativeComposition({ root: dir, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium });
  try {
    const c = await backend.create({ title: 'Tonal Themes', brief: 'expressive + precision', options: { duration: 4, fps: 24, resolution: '720p' } });
    const s = await backend.saveScenes({
      projectId: c.projectId, revision: c.revision, versionId: c.versionId,
      brand: { name: 'Tonal System', style: 'expressive', palette: { surface: '#f7f2fa', text: '#1d1b20', accent: '#6750a4' } },
      scenes: [{ id: 'e1', title: '明朗色阶表达主题', layout: 'compare', motion: 'hold', frames: 96, lines: ['无阴影色阶容器层次', '28–36px 有机大圆角与强调标题'] }],
      summary: 'expressive',
    });
    const audit = await backend.auditImage({ projectId: c.projectId, versionId: s.versionId, at: 1 });
    assert.equal(audit.axes.restraint, 100);
    assert.ok(audit.score >= 95);
  } finally {
    await backend.close();
    await rm(dir, { recursive: true, force: true });
  }
});
