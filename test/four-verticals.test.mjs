import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { availableChromium } from '../runtime/composition-render.mjs';
import { computeAudioSpectrum, parseChordSymbol, synthesizeStudioTrack, synthMoods } from '../runtime/synth-engine.mjs';
import { compileMeshSpec, createMeshBuilder } from '../runtime/mesh-builder.mjs';
import { parseDiagramDsl, renderDiagramSvg } from '../runtime/diagram-dsl.mjs';
import { cameraRig, kitClientScript, morphPoints } from '../runtime/composition-kit.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { handleMcpRequest } from '../runtime/mcp.mjs';

test('四大垂直方向纯本地核心引擎：零依赖 48kHz 复音配乐 + 参数化 3D GLB 构建器 + Text-to-Diagram SVG + 路径变形与相机 Rig', async () => {
  // 1. Code2Music: Pure Node.js 48kHz stereo polyphonic synth + 4-band audio spectrum
  assert.equal(Object.keys(synthMoods).length, 10);
  assert.equal(parseChordSymbol('Dm9').bass, 38);
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-4v-'));
  try {
    const wavPath = join(root, 'track.wav');
    const synth = await synthesizeStudioTrack({
      output: wavPath, duration: 4, mood: 'keynote', bpm: 120,
      chords: 'Dm9 Bbmaj7', cues: [{ at: 2.0, kind: 'whoosh' }, { at: 3.5, kind: 'resolve' }],
    });
    assert.equal(synth.channels, 2);
    assert.equal(synth.sampleRate, 48000);
    assert.ok((await stat(wavPath)).size > 700_000);

    const spec = await computeAudioSpectrum({ ffmpeg: 'ffmpeg', input: wavPath, fps: 24, duration: 4 });
    assert.equal(spec.frames.length, 96);
    assert.ok(spec.frames.some(row => row[0] > 0.5 && row[3] > 0.5));

    // 2. Code2-3D: Pure JS parametric CAD -> valid Binary glTF 2.0 (.glb)
    const builder = createMeshBuilder()
      .cylinder({ radius: 0.45, height: 1.4, color: '#38bdf8', metallic: 0.85, roughness: 0.18 })
      .torus({ major: 0.88, minor: 0.14, rotate: [0.6, 0.3, 0], color: '#e0f2fe', metallic: 0.9, roughness: 0.12 })
      .sphere({ radius: 0.32, translate: [0, 0.82, 0], color: '#7dd3fc', metallic: 0.6, roughness: 0.25 });
    const glb = builder.toGlb();
    assert.equal(glb.readUInt32LE(0), 0x46546C67); // glTF magic
    const sandbox = { location: { search: '' } };
    new Function('window', 'location', kitClientScript(1920, 1080))(sandbox, sandbox.location);
    const parsed = sandbox.pixeloopKit.threeD.parseGlb(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength));
    assert.equal(parsed.primitives.length, 3);

    // 3. Code2Image: D2-style Text-to-Diagram DSL -> standalone editable SVG
    const dsl = `
      Brief [简报/脚本] -> Agent [编排与预检]: 规划
      Agent -> Render Pool [4路暖池]: 并行
      Render Pool -> MP4 | 4K PNG | Vector SVG | Microsite
    `;
    const graph = parseDiagramDsl(dsl);
    assert.equal(graph.nodes.length, 7);
    assert.ok(graph.edges.length >= 6);
    const svg = renderDiagramSvg(graph, { title: 'Pixeloop Architecture' });
    assert.match(svg, /^<svg /);
    assert.match(svg, /Render Pool/);
    assert.match(svg, /Vector SVG/);

    // 4. Motion & Audio-Reactive: morphPoints + cameraRig + audioVisualizer
    const morphed = morphPoints([[0, 0], [100, 0], [100, 100]], [[50, 0], [100, 100], [0, 100]], 0.5);
    assert.equal(morphed.length, 3);
    assert.match(cameraRig({ targetX: 400, targetY: 300, zoom: 1.5 }), /scale\(1\.5000\)/);
    assert.match(sandbox.pixeloopKit.ui.audioVisualizer({ bands: [0.8, 0.6, 0.4, 0.7], style: 'radial' }), /<svg/);

    // 5. Desktop gateway security checks for new routes
    const gateway = desktopFetch({ ready: Promise.reject(new Error('offline')), token: 't' });
    const pid = '11111111-1111-4111-8111-111111111111';
    const vid = '22222222-2222-4222-8222-222222222222';
    for (const route of [`/api/compositions/${pid}/synth-music`, `/api/compositions/${pid}/build-3d`, `/api/compositions/${pid}/diagram-svg`]) {
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
      assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
        method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
      }))).status, 503);
    }
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${pid}/delivery/${vid}/webp`)}`))).status, 503);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('原生 Chromium 实测：参数化 3D 模型 4 视角检视表 + 音乐频谱联动音频响应动画 + 24-bit Animated WebP 交付', {
  skip: !process.env.PIXELOOP_TEST_NATIVE || !availableChromium(),
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-4v-native-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium: availableChromium() });
  try {
    const created = await backend.create({ title: '四域联动原生实测', brief: '验证 3D 4视角 + 音频频谱联动 + Animated WebP', options: { duration: 2, fps: 24, resolution: '720p' } });

    // 1. Build real parametric 3D assembly (.glb) + 4-up 2x Retina inspection contact sheet via MCP!
    const buildRes = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {
        name: 'pixeloop_build_3d_glb',
        arguments: {
          projectId: created.projectId,
          name: 'pixeloop-totem',
          renderSheet: true,
          parts: [
            { kind: 'cylinder', radius: 0.42, height: 1.3, color: '#0ea5e9', metallic: 0.85, roughness: 0.18 },
            { kind: 'torus', major: 0.82, minor: 0.14, rotate: [0.55, 0.2, 0], color: '#bae6fd', metallic: 0.92, roughness: 0.12 },
            { kind: 'torus', major: 0.82, minor: 0.12, rotate: [-0.55, 0.8, 0.4], color: '#38bdf8', metallic: 0.88, roughness: 0.16 },
            { kind: 'sphere', radius: 0.34, translate: [0, 0.85, 0], color: '#f8fafc', metallic: 0.6, roughness: 0.2 },
          ],
        },
      },
    }, { backend, python: backend.python });
    const built = JSON.parse(buildRes.result.content[0].text);
    assert.equal(built.parts, 4);
    assert.ok(built.sheet?.bytes > 30_000);
    await mkdir(join(root, 'previews'), { recursive: true });
    await copyFile(built.sheet.path, join(root, 'previews/3d-4up-sheet.png'));

    // 2. Pure Node.js 48kHz stereo music synthesis + attach
    const music = await backend.synthesizeMusic({
      projectId: created.projectId, revision: built.revision, versionId: built.versionId,
      mood: 'cyber', bpm: 128, chords: 'Am7 Fmaj7', attach: true,
    });
    assert.equal(music.attached, true);

    // 3. Audio-reactive HTML using window.pixeloopAudioSpectrum(t) + ui.audioVisualizer + Animated WebP export!
    const saved = await backend.save({
      projectId: created.projectId, revision: music.revision, versionId: music.versionId,
      summary: '音频频谱响应式可视化',
      files: [{
        path: 'index.html',
        content: `<!doctype html><html><body style="margin:0;width:1280px;height:720px;background:#040915;color:#fff;display:grid;place-items:center;font-family:sans-serif">
          <div id="vis" style="width:860px;text-align:center"></div>
          <script>
            window.pixeloopFrame = t => {
              const bands = window.pixeloopAudioSpectrum(t);
              document.getElementById('vis').innerHTML =
                '<h1 style="font-size:48px;margin-bottom:28px">AUDIO-REACTIVE PIXELOOP</h1>' +
                window.pixeloopKit.ui.audioVisualizer({ bands, style: 'bars', accent: '#38bdf8', width: 820, height: 220, barCount: 28 });
            };
          </script>
        </body></html>`,
      }],
    });
    const video = await backend.render({
      projectId: created.projectId, revision: saved.revision, versionId: saved.versionId,
      audio: 'required', quality: 'draft', waitSeconds: 90,
    });
    assert.equal(video.state, 'completed');
    assert.equal(video.checks.audio, true);

    const webp = await backend.delivery(created.projectId, saved.versionId, 'webp');
    assert.ok(['image/webp', 'image/apng'].includes(webp.type));
    const webpBytes = await readFile(webp.path);
    const isWebp = webpBytes.subarray(0, 4).toString('ascii') === 'RIFF' && webpBytes.subarray(8, 12).toString('ascii') === 'WEBP';
    const isApng = webpBytes[0] === 0x89 && webpBytes[1] === 0x50 && webpBytes[2] === 0x4e && webpBytes[3] === 0x47;
    assert.ok(isWebp || isApng, 'expected valid Animated WebP or 24-bit APNG');

    t.diagnostic(JSON.stringify({
      glbBytes: built.bytes,
      sheetKB: Math.round(built.sheet.bytes / 1024),
      animatedWebpKB: Math.round(webpBytes.length / 1024),
    }));
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});
