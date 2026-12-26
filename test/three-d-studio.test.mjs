import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { availableChromium } from '../runtime/composition-render.mjs';
import { kitClientScript } from '../runtime/composition-kit.mjs';
import { instantiateBlock, sceneBlocks } from '../runtime/composition-blocks.mjs';
import { read3dScene } from '../runtime/composition-3d-layouts.mjs';
import { lintComposition } from '../runtime/composition-lint.mjs';

test('window.pixeloopKit.threeD 与 4 套内置 3D 积木/布局参数校验、WebGL 静态预检全链路通过', async () => {
  for (const id of ['3d-sculpture', '3d-device-showcase', '3d-iso-chart', '3d-arch-stack']) {
    assert.ok(Object.hasOwn(sceneBlocks, id), `missing 3D block ${id}`);
    const scene = instantiateBlock(id, `s-${id}`, 30);
    const parsed = read3dScene(scene);
    assert.ok(Object.keys(parsed).length === 1);
  }

  // Verify kitClientScript exposes window.pixeloopKit.threeD helpers cleanly
  const sandbox = { location: { search: '' } };
  new Function('window', 'location', kitClientScript(1920, 1080))(sandbox, sandbox.location);
  const td = sandbox.pixeloopKit.threeD;
  assert.ok(td && typeof td.shaderStage === 'function');
  assert.equal(td.hexToVec3('#ff8000')[0], 1);
  assert.match(td.perspectiveBox({ rotateY: -12, rotateX: 6 }), /perspective\(1100px\)/);
  assert.match(td.isoBars({ items: [{ label: 'A', value: 40 }, { label: 'B', value: 90 }], progress: 1 }), /<svg/);
  assert.match(td.archStack({ layers: [{ label: 'L1', sub: 'Core' }, { label: 'L2', sub: 'UI' }], progress: 1 }), /<svg/);
  assert.match(td.deviceShowcase({ title: 'Demo' }), /transform-style:preserve-3d/);

  // Verify static linter catches WebGL requestAnimationFrame loop pitfall
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-3d-lint-'));
  try {
    await writeFile(join(root, 'composition.json'), JSON.stringify({ width: 1280, height: 720, fps: 30, duration: 4 }));
    await writeFile(join(root, 'index.html'), '<!doctype html><html><body><canvas id="c"></canvas><script>const gl=c.getContext("webgl2");function loop(){requestAnimationFrame(loop);}window.pixeloopFrame=()=>{};</script></body></html>');
    const report = await lintComposition(root);
    assert.ok(report.warnings.some(w => w.rule === 'webgl-raf-loop'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('原生 Chromium 实测：4 套原生 3D 场景直出 2× 超清套图 + WebGL2 零白屏确定性视频导出', {
  skip: !process.env.PIXELOOP_TEST_NATIVE || !availableChromium(),
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-3d-native-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium: availableChromium() });
  try {
    const created = await backend.create({
      title: 'Pixeloop 原生 3D 能力展映',
      brief: '验证 WebGL2 3D 雕塑、3D 透视设备、3D 等距数据图与 3D 分层架构',
      options: { duration: 4, fps: 24, resolution: '720p' },
    });
    const scenes = [
      instantiateBlock('3d-sculpture', 's1', 24, { title: 'WebGL2 品牌雕塑', frames: 24 }),
      instantiateBlock('3d-device-showcase', 's2', 24, { title: '3D 旗舰产品展台', frames: 24 }),
      instantiateBlock('3d-iso-chart', 's3', 24, { title: '3D 等距立体指标', frames: 24 }),
      instantiateBlock('3d-arch-stack', 's4', 24, { title: '3D 引擎分层架构', frames: 24 }),
    ];
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      scenes,
      brand: { name: 'PIXELOOP', style: 'keynote', palette: { surface: '#050916', text: '#f8fafc', accent: '#38bdf8' } },
      summary: '编排 4 镜原生 3D 视觉场景',
    });

    // 1. Render 4-slide 2x Retina 3D carousel
    const t0 = Date.now();
    const deck = await backend.renderCarousel({
      projectId: created.projectId, versionId: saved.versionId, format: 'png', scale: 2,
    });
    const carouselMs = Date.now() - t0;
    assert.equal(deck.count, 4);
    for (const slide of deck.slides) {
      const bytes = await readFile(slide.path);
      assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
      assert.ok(bytes.length > 20_000, `slide ${slide.filename} should have rich rendered 3D pixels`);
    }

    // 2. Render full 3D video (tests automatic preserveDrawingBuffer + gl.finish determinism)
    const video = await backend.render({
      projectId: created.projectId, revision: saved.revision, versionId: saved.versionId,
      audio: 'silent', quality: 'draft', waitSeconds: 90,
    });
    assert.equal(video.state, 'completed');
    assert.equal(video.checks.frames, 96);
    assert.equal(video.checks.decode, true);

    t.diagnostic(JSON.stringify({
      carouselMs,
      slideSizesKB: deck.slides.map(s => Math.round(s.bytes / 1024)),
      videoFrames: video.checks.frames,
    }));
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('同一段运动可换机位、倒序定位和跨帧率重放，触发点只登记一次',()=>{
  const browser={location:{search:''}};
  new Function('window','location',kitClientScript(1280,720))(browser,browser.location);
  const {motionTrace}=browser.pixeloopKit;
  let calls=0;
  const initial={x:-1,v:2};
  const trace=motionTrace({initial,hz:120,duration:1.003,step(s,dt,t,mark){
    if(s.v>0&&t>=.5){mark('触地');s.v=-s.v;}
    s.x+=dt*s.v;
    calls++;
  }});
  assert.equal(calls,121);
  assert.equal(initial.x,-1);
  assert.deepEqual(trace.events,[{name:'触地',time:.5}]);
  const a=trace.at(15/30);
  trace.at(.96).x=999;
  assert.deepEqual(trace.at(12/24),a);
  assert.deepEqual(trace.at(30/60),a);
  assert.deepEqual(trace.at(-2),initial);
  assert.deepEqual(trace.at(3),trace.at(1.003));
  assert.ok(Math.abs(trace.at(.0125).x+.975)<1e-10);
  assert.equal(calls,121);
  assert.throws(()=>motionTrace({duration:1,initial,step(s){s.v=NaN;}}),/有限值/);
  assert.throws(()=>motionTrace({duration:1,initial,step(){},hz:0}),/步频/);
});
