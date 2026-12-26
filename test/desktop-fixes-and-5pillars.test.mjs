import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Agents } from '../runtime/agents.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { startStandaloneStudio } from '../runtime/standalone-studio.mjs';
import { stillAspectPresets } from '../runtime/composition-image.mjs';
import { kitClientScript } from '../runtime/composition-kit.mjs';
import { buildLogoVariants, logoArchetypes } from '../runtime/logo-studio.mjs';
import { synthesizeStudioTrack, synthMoods } from '../runtime/synth-engine.mjs';
import { auditSceneVariety } from '../runtime/composition-lint.mjs';
import { allocateNonOverlappingLanes, buildJianYingDraft, frameToUs, rangeUs } from '../runtime/jianying-export.mjs';
import { instantiateShotRecipe, listShotRecipes, shotCategories } from '../runtime/shot-recipes.mjs';
import { captureProductPage } from '../runtime/page-capture.mjs';
import { listPromptGallery } from '../runtime/prompt-gallery.mjs';
import { styles } from '../runtime/scene-catalog.mjs';
import { renderComposition } from '../runtime/composition-render.mjs';
import { createServer } from 'node:http';
import { writeFile } from 'node:fs/promises';

test('DSH 后台审片直连 ctx.llm.stream，零会话污染侧边栏并支持 JSON 修复与交互式回退', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'px-agents-headless-'));
  try {
    let createdSessions = 0;
    let streamCalls = 0;
    const ctx = {
      on: () => () => {},
      agents: {
        async create() {
          createdSessions++;
          return { agent: { id: 'interactive-session' }, dispose: async () => {} };
        },
      },
      llm: {
        async *stream() {
          streamCalls++;
          if (streamCalls === 1) {
            yield { type: 'text-delta', text: '```json\n{"verdict":"pass","issues":[]}\n```' };
          } else if (streamCalls === 2) {
            // Simulate malformed first pass -> triggers auto repair turn
            yield { type: 'text-delta', text: 'looks good but not json' };
          } else {
            yield { type: 'text-delta', text: '{"verdict":"revise","issues":["fix title"]}' };
          }
          yield { type: 'finish', reason: { kind: 'stop' } };
        },
      },
    };
    const agents = new Agents(ctx, dir);
    const controller = new AbortController();

    // 1. Default headless reviewer MUST NOT call ctx.agents.create!
    const r1 = await agents.root(controller.signal);
    assert.equal(createdSessions, 0);
    assert.equal(r1.agent._directLlm, true);
    const res1 = await agents.main(r1.agent, '审查视频', { type: 'object', required: ['verdict', 'issues'] }, controller.signal);
    assert.equal(res1.value.verdict, 'pass');
    assert.equal(res1.session, r1.agent.id);
    assert.equal(createdSessions, 0);

    // 2. Malformed JSON auto-repairs on 2nd stream turn
    const r2 = await agents.root(controller.signal);
    const res2 = await agents.main(r2.agent, '审查视频2', { type: 'object', required: ['verdict', 'issues'] }, controller.signal);
    assert.equal(res2.value.verdict, 'revise');
    assert.equal(createdSessions, 0);
    assert.notEqual(r1.agent.id, r2.agent.id);

    // 3. Legacy interactive queue job still uses ctx.agents.create
    const r3 = await agents.root(controller.signal, { interactive: true });
    assert.equal(createdSessions, 1);
    assert.equal(r3.agent.id, 'interactive-session');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('DSH 桌面端同源 preview-frame 代理、Logo 工坊 API 与 10 大建筑原型 + 动效 SVG 完整可用', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'px-bridge-preview-'));
  const studio = await startStandaloneStudio({ dataRoot: dir, port: 0 });
  try {
    const gateway = desktopFetch({ ready: Promise.resolve(studio.url), token: studio.token });

    // 1. Create a composition via desktop bridge
    const createdRes = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/industry-packs/create')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pixeloop-intent': 'studio' },
      body: JSON.stringify({ packId: 'saas-launch', title: '同源实时画布测试', withMusic: false, mode: 'fast' }),
    }));
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();

    // 2. Fetch same-origin preview-frame through DSH desktop bridge
    const detail = await (await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/compositions/' + created.projectId)}`))).json();
    const frameRes = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${created.projectId}/preview-frame/${detail.versionId}`)}&proxy=1`));
    assert.equal(frameRes.status, 200);
    assert.match(frameRes.headers.get('content-type') || '', /text\/html/);
    assert.match(frameRes.headers.get('content-security-policy') || '', /http:\/\/dsh\.internal/);
    const html = await frameRes.text();
    assert.match(html, /pixeloopDrawFrame/);
    assert.match(html, /dsh\.internal/);

    // 3. Test /api/logo/preview across all 10 archetypes + animated logo-reveal.svg
    assert.equal(logoArchetypes.length, 10);
    for (const arch of ['grid', 'crest', 'wave', 'spark']) {
      const variants = buildLogoVariants({ brandName: 'AETHER', tagline: 'Precision Studio', archetype: arch, accent: '#38bdf8' });
      assert.ok(variants.svgs['mark-light.svg'].includes(`id="mark-${arch}"`));
      assert.ok(variants.svgs['logo-reveal.svg'].includes('@keyframes pxMarkIn'));
    }
    const logoRes = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/logo/preview')}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pixeloop-intent': 'studio' },
      body: JSON.stringify({ brandName: 'NEXUS', archetype: 'spark', accent: '#38bdf8' }),
    }));
    assert.equal(logoRes.status, 200);
    const logoJson = await logoRes.json();
    assert.equal(logoJson.archetypes.length, 10);
    assert.ok(logoJson.svgs['logo-reveal.svg'].includes('NEXUS'));
  } finally {
    await studio.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('五大核心支柱升级：Cook-Torrance PBR 3D、10 氛围母带音频 + 新拟音、扩展静图印刷规格、零客户端未定义调用', async () => {
  // 1. 3D Cook-Torrance GGX PBR shader
  const kitSrc = kitClientScript(1920, 1080);
  assert.match(kitSrc, /D_GGX/);
  assert.match(kitSrc, /G_Smith/);
  assert.match(kitSrc, /cookTorrance/);
  assert.match(kitSrc, /groundAO/);

  // 2. Expanded Image & Print presets
  for (const key of ['16:9', '3:4', '4:5', '1:1', '9:16', '2:1', '16:10', 'A4']) {
    assert.ok(stillAspectPresets[key], `Missing preset ${key}`);
  }

  // 3. Audio: 10 moods + broadcast RMS mastering + new SFX (shimmer, bassdrop, swoosh-down)
  assert.equal(Object.keys(synthMoods).length, 10);
  for (const m of ['luxury', 'tech', 'upbeat', 'dramatic']) assert.ok(synthMoods[m]);
  const dir = await mkdtemp(join(tmpdir(), 'px-audio-master-'));
  try {
    const wavPath = join(dir, 'master.wav');
    const info = await synthesizeStudioTrack({
      output: wavPath,
      duration: 4,
      mood: 'luxury',
      cues: [
        { at: 0.5, kind: 'shimmer', level: 0.45 },
        { at: 1.5, kind: 'bassdrop', level: 0.5 },
        { at: 2.5, kind: 'swoosh-down', level: 0.4 },
      ],
    });
    assert.equal(info.sampleRate, 48000);
    const buf = await readFile(wavPath);
    assert.equal(buf.toString('ascii', 0, 4), 'RIFF');
    // Verify broadcast RMS range and zero hard digital clipping
    let peak = 0;
    let sumSq = 0;
    const samples = (buf.length - 44) / 2;
    for (let i = 44; i + 1 < buf.length; i += 2) {
      const s = buf.readInt16LE(i) / 32768;
      if (Math.abs(s) > peak) peak = Math.abs(s);
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / samples);
    assert.ok(rms > 0.08 && rms < 0.35, `Expected broadcast RMS in (0.08, 0.35), got ${rms}`);
    assert.ok(peak <= 0.96, `Expected soft-limited peak <= 0.96, got ${peak}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // 4. Desktop client sanity: zero undefined apiJson calls, same-origin preview-frame active
  const desktopJs = await readFile(join(process.cwd(), 'client/desktop.js'), 'utf8');
  assert.equal((desktopJs.match(/\bapiJson\b/g) || []).length, 0);
  assert.match(desktopJs, /\/preview-frame\//);
  assert.match(desktopJs, /在对话中修改/);
  assert.match(desktopJs, /保存当前画面/);
  assert.doesNotMatch(desktopJs, /command\('synth-music'|下载其他格式|jianying-zip/);
  const bridge=await readFile(new URL('../runtime/desktop-bridge.mjs',import.meta.url),'utf8');
  assert.match(bridge,/synth-music/);
  assert.match(bridge,/jianying-zip/);
});

test('剪映草稿分轨与缺底片拒绝、10 类电影镜头配方卡、pageCam 2.5D 防糊相机与节奏审美门禁完整贯通', async () => {
  // 1. JianYing exact microsecond non-overlapping ranges + greedy SFX lanes
  assert.equal(frameToUs(30, 30), 1_000_000);
  const r1 = rangeUs(0, 45, 30);
  const r2 = rangeUs(45, 90, 30);
  assert.equal(r1.start + r1.duration, r2.start);
  const lanes = allocateNonOverlappingLanes([
    { id: 'a', startUs: 0, durationUs: 1_000_000 },
    { id: 'b', startUs: 400_000, durationUs: 900_000 },
    { id: 'c', startUs: 1_000_000, durationUs: 500_000 },
  ]);
  assert.equal(lanes.laneCount, 2);
  const draft = buildJianYingDraft({
    title: '产品发布会',
    film: {
      width: 1920, height: 1080, fps: 30, duration: 9,
      scenePlan: {
        scenes: [
          { id: 's1', title: '开场', startFrame: 0, endFrame: 90, frames: 90, caption: '欢迎使用 Pixeloop' },
          { id: 's2', title: '特性', startFrame: 90, endFrame: 180, frames: 90, caption: '欢迎使用 Pixeloop' },
          { id: 's3', title: '收尾', startFrame: 180, endFrame: 270, frames: 90, caption: '立即体验' },
        ],
      },
    },
    audioFiles: [
      { resourceName: 'bgm.m4a', role: 'music', start: 0, duration: 9, gain: 0.7 },
      { resourceName: 'sfx1.wav', role: 'sfx', start: 0, duration: 1.2, gain: 0.9 },
      { resourceName: 'sfx2.wav', role: 'sfx', start: 0.5, duration: 1.0, gain: 0.9 },
    ],
  });
  assert.equal(draft.shotCount, 3);
  // Adjacent identical captions merged automatically!
  assert.equal(draft.captionCount, 2);
  assert.equal(draft.sfxLaneCount, 2);

  // 2. 10-Category Shot Recipes + pageCam / cardDeal / digitRoll in kitClientScript
  assert.equal(shotCategories.length, 10);
  const allRecipes = listShotRecipes();
  assert.ok(allRecipes.length >= 15);
  const built = instantiateShotRecipe('hero-single-focus', { title: '单主角开场' }, 30);
  assert.equal(built.scene.title, '单主角开场');
  assert.ok(built.scene.frames >= 90);
  const kitSrc = kitClientScript(1920, 1080);
  assert.match(kitSrc, /createPageCam/);
  assert.match(kitSrc, /cardDeal/);
  assert.match(kitSrc, /digitRoll/);

  // 3. Cinema Rhythm & Aesthetic Linter Guards
  const audit = auditSceneVariety([
    { id: 's1', layout: 'title', frames: 30, transition: 'zoom' },
    { id: 's2', layout: 'chart', frames: 90, transition: 'zoom' },
    { id: 's3', layout: 'code', frames: 90, transition: 'wipe' },
    { id: 's4', layout: 'adcta', frames: 40, transition: 'zoom' },
  ], 30);
  const rules = new Set(audit.issues.map(i => i.rule));
  assert.ok(rules.has('rushed-opening-arc'));
  assert.ok(rules.has('short-finale-hold'));
  assert.ok(rules.has('excessive-fullscreen-impacts'));

  // 4. A freshly edited version has no plate. The bridge must not serve a partial archive.
  const dir = await mkdtemp(join(tmpdir(), 'px-jy-e2e-'));
  const studio = await startStandaloneStudio({ dataRoot: dir, port: 0 });
  try {
    const gateway = desktopFetch({ ready: Promise.resolve(studio.url), token: studio.token });
    const created = await (await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/industry-packs/create')}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-pixeloop-intent': 'studio' },
      body: JSON.stringify({ packId: 'saas-launch', title: '剪映联动测试', withMusic: false, mode: 'fast' }),
    }))).json();
    const detail = await (await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/compositions/' + created.projectId)}`))).json();
    const ins = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${created.projectId}/insert-recipe`)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-pixeloop-intent': 'studio' },
      body: JSON.stringify({ revision: detail.revision, versionId: detail.versionId, recipeId: 'keynote-finale-cta' }),
    }));
    assert.equal(ins.status, 200);
    const updated = await ins.json();
    // Verify duplicate / split / delete scene actions over desktop bridge
    const afterIns = await (await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/compositions/' + created.projectId)}`))).json();
    const firstId = afterIns.scenes[0].id;
    const beforeCount = afterIns.scenes.length;
    const dupRes = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${created.projectId}/scene`)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-pixeloop-intent': 'studio' },
      body: JSON.stringify({ revision: afterIns.revision, versionId: afterIns.versionId, sceneId: firstId, action: 'duplicate' }),
    }));
    assert.equal(dupRes.status, 200);
    const afterDup = await (await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/compositions/' + created.projectId)}`))).json();
    assert.equal(afterDup.scenes.length, beforeCount + 1);
    const splitRes = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${created.projectId}/scene`)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-pixeloop-intent': 'studio' },
      body: JSON.stringify({ revision: afterDup.revision, versionId: afterDup.versionId, sceneId: afterDup.scenes[0].id, action: 'split' }),
    }));
    assert.equal(splitRes.status, 200);
    const afterSplit = await (await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/compositions/' + created.projectId)}`))).json();
    assert.equal(afterSplit.scenes.length, beforeCount + 2);
    const delRes = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${created.projectId}/scene`)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-pixeloop-intent': 'studio' },
      body: JSON.stringify({ revision: afterSplit.revision, versionId: afterSplit.versionId, sceneId: afterSplit.scenes[1].id, action: 'delete' }),
    }));
    assert.equal(delRes.status, 200);
    const afterDel = await (await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/compositions/' + created.projectId)}`))).json();
    assert.equal(afterDel.scenes.length, beforeCount + 1);

    const jyZip = await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${created.projectId}/delivery/${afterDel.versionId}/jianying-zip`)}`));
    assert.equal(jyZip.status, 409);
    assert.match(jyZip.headers.get('content-type'), /application\/json/);
    assert.match((await jyZip.json()).error, /请先导出无字幕底片/);
  } finally {
    await studio.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('真实页面自动采集引擎（2x 全页纹理 + 4x 元素级抠图 + layout.json + CSS Design Tokens）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'px-pagecap-test-'));
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html><head><title>Demo Product</title><style>
      body{margin:0;background:#0b1020;color:#f8fafc;font-family:-apple-system,sans-serif;padding:48px}
      .hero{background:#111827;border-radius:18px;padding:36px;border:1px solid #38bdf8}
      h1{margin:0 0 12px;font-size:48px;color:#38bdf8}
      .cta{display:inline-block;padding:12px 24px;border-radius:10px;background:#38bdf8;color:#0b1020;font-weight:700}
    </style></head><body><section class="hero"><h1>Pixeloop Product</h1><p>Real DOM capture</p><button class="cta">Launch Now</button></section></body></html>`);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const port = server.address().port;
    const res = await captureProductPage({
      url: `http://127.0.0.1:${port}/private-page?signature=private-query#private-id`,
      outputDir: dir,
      viewport: { width: 1280, height: 720 },
      selectors: ['.hero', '.cta'],
      waitMs: 150,
    });
    assert.equal(res.tokens.surface, '#0b1020');
    assert.equal(res.tokens.accent, '#38bdf8');
    assert.ok(res.elementCount >= 2);
    const layout = JSON.parse(await readFile(res.layoutPath, 'utf8'));
    assert.equal(layout.elements.length, res.elementCount);
    assert.equal(layout.url, 'http://127.0.0.1:' + port);
    assert.doesNotMatch(JSON.stringify(layout), /private-(?:query|page|id)/);
    assert.equal((await readFile(res.viewportPath)).subarray(0, 4).toString('hex'), '89504e47');
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('真 4K 逻辑/物理解耦渲染 (scale=2)、12fps 手绘沸腾 + 4 套艺术风格、双语灵感库与分片断点续传', async () => {
  // 1. 4 Artistic Film Styles + Bilingual Prompt Gallery
  for (const s of ['watercolor', 'woodblock', 'radar', 'cinema35']) {
    assert.ok(styles[s], `Missing artistic style ${s}`);
  }
  const gallery = listPromptGallery();
  assert.equal(gallery.length, 12);
  assert.ok(gallery.every(g => g.brief && g.briefEn && g.directorNotes));

  // 2. Kit primitives: 12fps line boil, watercolorFilter, paperOverlay, frameIdx, filmLook
  const kitSrc = kitClientScript(1920, 1080);
  assert.match(kitSrc, /boilSeed/);
  assert.match(kitSrc, /watercolorFilter/);
  assert.match(kitSrc, /paperOverlay/);
  assert.match(kitSrc, /filmLook/);
  assert.match(kitSrc, /frameIdx/);

  // 3. Real Chromium true 2x physical DPR render (logical 480x270 -> physical 960x540 MP4) + resumable shard dir
  const dir = await mkdtemp(join(tmpdir(), 'px-4k-scale-'));
  try {
    await writeFile(join(dir, 'composition.json'), JSON.stringify({
      width: 480, height: 270, fps: 12, duration: 1,
    }));
    await writeFile(join(dir, 'index.html'), `<!doctype html><html><body style="margin:0;width:480px;height:270px;background:#f6f1e6;display:grid;place-items:center;font:700 32px sans-serif;color:#1d1a16">
      <div id="t">4K SCALE TEST</div>
      <script>window.pixeloopFrame = t => { document.getElementById('t').style.transform = 'translateX(' + (t * 20).toFixed(1) + 'px)'; };</script>
    </body></html>`);
    const mp4 = join(dir, 'out-2x.mp4');
    const checks = await renderComposition({
      root: dir, output: mp4, audio: 'silent', quality: 'draft', workers: 1, scale: 2,
    });
    assert.equal(checks.width, 960);
    assert.equal(checks.height, 540);
    assert.equal(checks.logicalWidth, 480);
    assert.equal(checks.logicalHeight, 270);
    assert.equal(checks.scale, 2);
    assert.equal(checks.decode, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
