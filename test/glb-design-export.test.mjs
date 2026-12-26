import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { availableChromium } from '../runtime/composition-render.mjs';
import { instantiateBlock } from '../runtime/composition-blocks.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { kitClientScript } from '../runtime/composition-kit.mjs';

// Builds a genuine spec-compliant Binary glTF 2.0 (.glb) faceted 3D prism mesh in pure JS!
function buildSampleGlb() {
  const vertices = new Float32Array([
    0, 1.2, 0,  0.95, 0, 0.35,  -0.35, 0, 0.95,
    0, 1.2, 0,  -0.35, 0, 0.95,  -0.95, 0, -0.35,
    0, 1.2, 0,  -0.95, 0, -0.35,  0.35, 0, -0.95,
    0, 1.2, 0,  0.35, 0, -0.95,  0.95, 0, 0.35,
    0, -1.2, 0,  -0.35, 0, 0.95,  0.95, 0, 0.35,
    0, -1.2, 0,  -0.95, 0, -0.35,  -0.35, 0, 0.95,
    0, -1.2, 0,  0.35, 0, -0.95,  -0.95, 0, -0.35,
    0, -1.2, 0,  0.95, 0, 0.35,  0.35, 0, -0.95,
  ]);
  const binRaw = Buffer.from(vertices.buffer);
  const binPad = (4 - (binRaw.length % 4)) % 4;
  const binBuf = Buffer.concat([binRaw, Buffer.alloc(binPad)]);
  const gltf = {
    asset: { version: '2.0', generator: 'pixeloop-test' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.32, 0.78, 0.98, 1], metallicFactor: 0.85, roughnessFactor: 0.16 } }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
    buffers: [{ byteLength: binBuf.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: binRaw.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: vertices.length / 3, type: 'VEC3', min: [-0.95, -1.2, -0.95], max: [0.95, 1.2, 0.95] }],
  };
  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const out = Buffer.alloc(totalLen);
  out.writeUInt32LE(0x46546C67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(totalLen, 8);
  out.writeUInt32LE(jsonBuf.length, 12);
  out.writeUInt32LE(0x4E4F534A, 16);
  jsonBuf.copy(out, 20);
  const binOff = 20 + jsonBuf.length;
  out.writeUInt32LE(binBuf.length, binOff);
  out.writeUInt32LE(0x004E4942, binOff + 4);
  binBuf.copy(out, binOff + 8);
  return out;
}

test('Binary glTF 2.0 (.glb) 解析器 + 桌面网关 PDF/设计包/静图体检安全校验', async () => {
  const sandbox = { location: { search: '' } };
  new Function('window', 'location', kitClientScript(1920, 1080))(sandbox, sandbox.location);
  const glb = buildSampleGlb();
  const parsed = sandbox.pixeloopKit.threeD.parseGlb(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength));
  assert.equal(parsed.primitives.length, 1);
  assert.equal(parsed.primitives[0].pos.length, 72);
  assert.equal(parsed.primitives[0].normals.length, 72);
  assert.ok(parsed.scale > 0);

  const gateway = desktopFetch({ ready: Promise.reject(new Error('offline')), token: 't' });
  const pid = '11111111-1111-4111-8111-111111111111';
  const iid = '22222222-2222-4222-8222-222222222222';
  for (const route of [`/api/compositions/${pid}/render-pdf`, `/api/compositions/${pid}/render-design-pack`, `/api/compositions/${pid}/audit-image`]) {
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
      method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
    }))).status, 503);
  }
  for (const file of ['poster.pdf', 'channel-3x4.png', 'design-pack.zip']) {
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(`/api/compositions/${pid}/images/${iid}/${file}`)}`))).status, 503);
  }
});

test('原生 Chromium 实测：真实 .glb PBR 棚拍 + 折射玻璃雕塑 + 矢量 PDF + 全渠道设计包 + 艺术总监静图体检', {
  skip: !process.env.PIXELOOP_TEST_NATIVE || !availableChromium(),
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-3d-peak-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium: availableChromium() });
  try {
    const created = await backend.create({
      title: '3D 棚拍与全渠道设计包实测',
      brief: '验证真实 GLB PBR、折射玻璃、矢量 PDF、多画幅设计包与静图体检',
      options: { duration: 4, fps: 24, resolution: '720p' },
    });
    const glbFile = join(root, 'prism.glb');
    await writeFile(glbFile, buildSampleGlb());
    const imported = await backend.importMedia(created.projectId, 'glb-1', glbFile, 'prism.glb');

    const scenes = [
      instantiateBlock('3d-sculpture', 's1', 24, { title: 'ACES 折射玻璃雕塑', frames: 48, stage3d: { shape: 'knot', material: 'glass', kicker: 'ACES FILMIC · DISPERSION GLASS', subtitle: '纯本地 WebGL2 折射色散与双柔光箱高光反射。', speed: 1 } }),
      instantiateBlock('3d-model-studio', 's2', 24, { title: 'GLB 模型 PBR 棚拍', frames: 48, asset: imported.path }),
    ];
    const saved = await backend.saveScenes({
      projectId: created.projectId, revision: imported.revision, versionId: imported.versionId,
      scenes,
      brand: { name: 'PIXELOOP', style: 'keynote', palette: { surface: '#050916', text: '#f8fafc', accent: '#38bdf8' } },
      summary: '折射玻璃 + GLB PBR 双镜',
    });

    // 1. Art-director still audit
    const audit = await backend.auditImage({ projectId: created.projectId, versionId: saved.versionId, at: 0.8 });
    assert.ok(audit.score >= 85, `expected high art-director score, got ${audit.score}: ${audit.findings.join(' ')}`);
    assert.equal(audit.passed, true);

    // 2. Vector PDF export (%PDF- magic header)
    const pdf = await backend.renderPdf({ projectId: created.projectId, versionId: saved.versionId, at: 0.8 });
    const pdfBytes = await readFile(pdf.path);
    assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.equal(pdf.vector, true);

    // 3. Multi-channel Design Pack (16:9 + 3:4 + 1:1 + PDF + ZIP)
    const pack = await backend.renderDesignPack({
      projectId: created.projectId, versionId: saved.versionId, at: 0.8,
      channels: ['16:9', '3:4', '1:1'], format: 'png', scale: 2, includePdf: true,
    });
    assert.equal(pack.assets.length, 3);
    assert.ok(pack.pdf && pack.zipMediaPath.endsWith('/design-pack.zip'));

    // 4. Direct 2x still of real imported .glb PBR scene (scene 2 at t=2.8s)
    const glbStill = await backend.renderImage({ projectId: created.projectId, versionId: saved.versionId, at: 2.8, format: 'png', scale: 2 });
    assert.ok(glbStill.bytes > 30_000);

    await mkdir(join(root, 'previews'), { recursive: true });
    await copyFile(pack.assets[0].path, join(root, 'previews/glass-16x9.png'));
    await copyFile(pack.assets[1].path, join(root, 'previews/glass-3x4.png'));
    await copyFile(glbStill.path, join(root, 'previews/glb-pbr-16x9.png'));

    t.diagnostic(JSON.stringify({
      auditScore: audit.score,
      auditGrade: audit.grade,
      pdfKB: Math.round(pdf.bytes / 1024),
      packChannels: pack.assets.map(a => `${a.channel}:${a.width}x${a.height}`),
      glbStillKB: Math.round(glbStill.bytes / 1024),
    }));
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});
