import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { availableChromium } from '../runtime/composition-render.mjs';
import { instantiateBlock, sceneBlocks } from '../runtime/composition-blocks.mjs';
import { kitClientScript } from '../runtime/composition-kit.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { handleMcpRequest } from '../runtime/mcp.mjs';

test('纯代码 2.5D 多平面视差引擎、数学/神经原理教学引擎、滚动视差微站导出与网关安全全链路通过', async () => {
  for (const id of ['25d-parallax-world', 'math-explainer', 'neural-explainer']) {
    assert.ok(Object.hasOwn(sceneBlocks, id), `missing block ${id}`);
  }
  const sandbox = { location: { search: '' } };
  new Function('window', 'location', kitClientScript(1920, 1080))(sandbox, sandbox.location);
  const { parallax, math, threeD } = sandbox.pixeloopKit;
  assert.ok(parallax && typeof parallax.worlds.alpine === 'function' && typeof parallax.worlds.cyber === 'function');
  assert.ok(math && typeof math.calculusStage === 'function' && typeof math.neuralGraph === 'function');
  assert.ok(typeof threeD.depthStage === 'function');

  assert.match(parallax.worlds.alpine({ progress: 0.4 }), /translate3d/);
  assert.match(math.calculusStage({ progress: 0.9 }), /<svg/);
  assert.match(math.neuralGraph({ progress: 0.8 }), /<svg/);

  const gateway = desktopFetch({ ready: Promise.reject(new Error('offline')), token: 't' });
  const pid = '11111111-1111-4111-8111-111111111111';
  const vid = '22222222-2222-4222-8222-222222222222';
  assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${pid}/delivery/${vid}/microsite`)}`))).status, 503);
});

test('原生 Chromium 实测：纯代码 2.5D 视差世界 + WebGL2 深度图 POM 重打光 + 微积分/神经网络原理动画 + 交互微站 HTML + 视觉锚点体检', {
  skip: !process.env.PIXELOOP_TEST_NATIVE || !availableChromium(),
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-parallax-explainer-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium: availableChromium() });
  try {
    // 1. Multi-scene project combining 2.5D Parallax (Alpine + Cyber) + Calculus + Neural Forward Pass
    const created = await backend.create({
      title: '2.5D 视差与数学科普视觉引擎',
      brief: '纯代码多平面视差、数学微积分与神经网络前向脉冲演示',
      options: { duration: 4, fps: 24, resolution: '720p' },
    });
    const scenes = [
      instantiateBlock('25d-parallax-world', 'p1', 24, { title: '纯代码山海 2.5D 视差', frames: 24, parallax25d: { world: 'alpine', kicker: 'PURE-CODE 2.5D PARALLAX', subtitle: '四层景深矢量视差引擎 · 无需视觉模型直出 4K 视频与滚动微站' } }),
      instantiateBlock('25d-parallax-world', 'p2', 24, { title: '赛博纵深霓虹视差', frames: 24, parallax25d: { world: 'cyber', kicker: 'MULTI-PLANE DEPTH STACK', subtitle: '自动边缘防露白缩放与微倾斜交互视差' } }),
      instantiateBlock('math-explainer', 'm1', 24, { title: '微积分切线与黎曼积分', frames: 24 }),
      instantiateBlock('neural-explainer', 'n1', 24, { title: '神经网络前向传播脉冲', frames: 24 }),
    ];
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      scenes,
      brand: { name: 'PIXELOOP', style: 'keynote', palette: { surface: '#040915', text: '#f8fafc', accent: '#38bdf8' } },
      summary: '视差 + 科普四镜',
    });

    // 2. Render all 4 scenes at 2x Retina & save previews for visual inspection
    const deck = await backend.renderCarousel({ projectId: created.projectId, versionId: saved.versionId, format: 'png', scale: 2 });
    assert.equal(deck.count, 4);
    await mkdir(join(root, 'previews'), { recursive: true });
    for (const s of deck.slides) {
      assert.ok(s.bytes > 25_000, `expected rich slide ${s.filename}`);
      await copyFile(s.path, join(root, 'previews', s.filename));
    }

    // 3. Export self-contained interactive Scroll Parallax Microsite HTML via MCP
    const mcp = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'pixeloop_export_asset', arguments: { projectId: created.projectId, versionId: saved.versionId, kind: 'microsite' } },
    }, { backend, python: backend.python });
    const exported = JSON.parse(mcp.result.content[0].text);
    assert.match(exported.type, /text\/html/);
    assert.match(exported.content, /px-ms-stage-wrap/);
    assert.match(exported.content, /prefers-reduced-motion/);
    await writeFile(join(root, 'previews/parallax-microsite.html'), exported.content, 'utf8');

    // 4. Test Visual-Anchor Critic output on deliberate overlapping HTML
    const bad = await backend.create({ title: '视觉锚点测试', brief: '测试锚点定位', options: { duration: 2, fps: 24 } });
    const badSaved = await backend.save({
      projectId: bad.projectId, revision: bad.revision, versionId: bad.versionId,
      summary: '制造碰撞文本',
      files: [{
        path: 'index.html',
        content: '<!doctype html><html><body style="margin:0;width:1280px;height:720px;background:#040915;color:#fff;position:relative"><h1 style="position:absolute;left:80px;top:80px;font-size:48px">Title Alpha</h1><p style="position:absolute;left:90px;top:92px;font-size:32px">Colliding Subtitle</p><script>window.pixeloopFrame=()=>{};</script></body></html>',
      }],
    });
    const badAudit = await backend.auditImage({ projectId: bad.projectId, versionId: badSaved.versionId, at: 0 });
    assert.equal(badAudit.passed, false);
    assert.ok(badAudit.anchors.some(a => a.kind === 'collision' && a.zone === 'top-left' && a.suggestedPatch));

    // 5. Test WebGL2 32-step POM Depth-Map 3D Relighting stage with procedural Color + Depth canvases!
    const pom = await backend.create({ title: 'WebGL2 深度视差重打光', brief: '验证 32 步 POM + Sobel 法线重打光', options: { duration: 2, fps: 24, resolution: '720p' } });
    const pomSaved = await backend.save({
      projectId: pom.projectId, revision: pom.revision, versionId: pom.versionId,
      summary: 'POM 深度重打光测试',
      files: [{
        path: 'index.html',
        content: `<!doctype html><html><body style="margin:0;width:1280px;height:720px;overflow:hidden;background:#030712">
          <canvas id="gl" style="width:1280px;height:720px;display:block"></canvas>
          <script>
            const c = document.createElement('canvas'); c.width = 512; c.height = 288;
            const cx = c.getContext('2d');
            const g = cx.createLinearGradient(0,0,512,288); g.addColorStop(0,'#0f2848'); g.addColorStop(1,'#040915');
            cx.fillStyle = g; cx.fillRect(0,0,512,288);
            cx.fillStyle = '#38bdf8'; cx.beginPath(); cx.arc(256,144,72,0,Math.PI*2); cx.fill();
            cx.fillStyle = '#e0f2fe'; cx.fillRect(92,90,90,110);

            const d = document.createElement('canvas'); d.width = 512; d.height = 288;
            const dx = d.getContext('2d');
            dx.fillStyle = '#181818'; dx.fillRect(0,0,512,288);
            const dg = dx.createRadialGradient(256,144,8,256,144,76); dg.addColorStop(0,'#ffffff'); dg.addColorStop(1,'#202020');
            dx.fillStyle = dg; dx.beginPath(); dx.arc(256,144,76,0,Math.PI*2); dx.fill();
            dx.fillStyle = '#b0b0b0'; dx.fillRect(92,90,90,110);

            const st = window.pixeloopKit.threeD.depthStage(document.getElementById('gl'), { scale: 2 });
            st.setSources({ colorSource: c, depthSource: d });
            window.pixeloopFrame = t => st.render({ px: Math.sin(t*2)*0.6, py: Math.cos(t*2)*0.3, lightX: Math.cos(t*2)*1.2, lightY: 0.6, lightColor: '#38bdf8' });
          </script>
        </body></html>`,
      }],
    });
    const pomStill = await backend.renderImage({ projectId: pom.projectId, versionId: pomSaved.versionId, at: 0.6, format: 'png', scale: 2 });
    assert.ok(pomStill.bytes > 30_000);
    await copyFile(pomStill.path, join(root, 'previews/pom-relight.png'));

    t.diagnostic(JSON.stringify({
      slidesKB: deck.slides.map(s => Math.round(s.bytes / 1024)),
      micrositeKB: Math.round(exported.content.length / 1024),
      badAuditAnchors: badAudit.anchors.length,
      pomStillKB: Math.round(pomStill.bytes / 1024),
    }));
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});
