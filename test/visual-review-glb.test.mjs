import test from 'node:test';
import assert from 'node:assert/strict';
import { kitClientScript } from '../runtime/composition-kit.mjs';
import { createGlbReader } from '../runtime/composition-glb-reader.mjs';
import { createMeshBuilder } from '../runtime/mesh-builder.mjs';

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1DkAAAAASUVORK5CYII=', 'base64');
const align4 = size => (size + 3) & ~3;
const vertices = [[0, 0, 0], [1, 0, 1], [0, 1, 1]];
const localNormal = [-1, -1, 1].map(n => n / Math.sqrt(3));

function glbFixture(change = () => {}, { indexType = 5123 } = {}) {
  const indexBytes = { 5121: 1, 5123: 2, 5125: 4 }[indexType] * 3;
  const indexOffset = 100;
  const imageOffset = align4(indexOffset + indexBytes);
  const binLength = imageOffset + pixel.length;
  const bin = Buffer.alloc(align4(binLength));
  for (const [i, p] of vertices.entries()) {
    const off = 4 + 32 * i;
    bin.writeFloatLE(99, off); // Padding that must not be read as a position component.
    p.forEach((v, j) => bin.writeFloatLE(v, off + 4 + j * 4));
    localNormal.forEach((v, j) => bin.writeFloatLE(v, off + 16 + j * 4));
    bin.writeUInt16LE(i === 1 ? 65535 : 0, off + 28);
    bin.writeUInt16LE(i === 2 ? 32768 : 0, off + 30);
    if (indexType === 5121) bin.writeUInt8(i, indexOffset + i);
    else if (indexType === 5123) bin.writeUInt16LE(i, indexOffset + i * 2);
    else bin.writeUInt32LE(i, indexOffset + i * 4);
  }
  pixel.copy(bin, imageOffset);
  const doc = {
    asset: { version: '2.0' },
    scene: 1,
    scenes: [{ nodes: [0] }, { nodes: [1, 3] }],
    nodes: [
      { mesh: 1, translation: [1000, 1000, 1000] },
      { translation: [10, 4, -2], rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], children: [2] },
      { mesh: 0, scale: [2, 3, 4], translation: [1, 2, 3] },
      { mesh: 0, matrix: [-2, 0, 0, 0, 0, 5, 0, 0, 0, 0, 1.5, 0, -4, 1, -1, 1] },
    ],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_1: 2 }, indices: 3, material: 0 }] },
      { primitives: [{ mode: 1, attributes: { POSITION: 0 } }] }, // Inactive and must not be rendered or rejected.
    ],
    materials: [{ doubleSided: true, pbrMetallicRoughness: { baseColorTexture: { index: 0, texCoord: 1 } } }],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ minFilter: 9729, wrapS: 33071 }],
    images: [{ bufferView: 2, mimeType: 'image/png' }],
    buffers: [{ byteLength: binLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 4, byteLength: 96, byteStride: 32 },
      { buffer: 0, byteOffset: indexOffset, byteLength: indexBytes },
      { buffer: 0, byteOffset: imageOffset, byteLength: pixel.length },
    ],
    accessors: [
      { bufferView: 0, byteOffset: 4, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 0, byteOffset: 16, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 0, byteOffset: 28, componentType: 5123, normalized: true, count: 3, type: 'VEC2' },
      { bufferView: 1, componentType: indexType, count: 3, type: 'SCALAR' },
    ],
  };
  change(doc);
  const raw = Buffer.from(JSON.stringify(doc));
  const json = Buffer.alloc(align4(raw.length), 0x20);
  raw.copy(json);
  const glb = Buffer.alloc(28 + json.length + bin.length);
  for (const [off, value] of [[0, 0x46546C67], [4, 2], [8, glb.length], [12, json.length], [16, 0x4E4F534A],
    [20 + json.length, bin.length], [24 + json.length, 0x004E4942]]) glb.writeUInt32LE(value, off);
  json.copy(glb, 20);
  bin.copy(glb, 28 + json.length);
  return glb;
}

function browser({ bitmap, fetch } = {}) {
  const window = { location: { search: '' } };
  new Function('window', 'location', 'createImageBitmap', 'fetch', kitClientScript(960, 540))(window, window.location, bitmap, fetch);
  return window.pixeloopKit.threeD;
}

const near = (actual, expected, tolerance = 1e-6) => {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < tolerance, `${actual} should match ${expected}`));
};
const transformed = (m, [x, y, z], w = 1) => [0, 1, 2].map(i => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i] * w);
const transformedNormal = (m, [x, y, z]) => [0, 1, 2].map(i => m[i] * x + m[3 + i] * y + m[6 + i] * z);
const dot = (a, b) => a.reduce((sum, n, i) => sum + n * b[i], 0);
const unit = v => { const length = Math.hypot(...v); return v.map(x => x / length); };

test('GLB reads interleaved data, normalized UVs and every unsigned index type', () => {
  const { parseGlb } = browser();
  for (const [indexType, cls] of [[5121, Uint8Array], [5123, Uint16Array], [5125, Uint32Array]]) {
    const model = parseGlb(glbFixture(undefined, { indexType }));
    assert.equal(model.primitives.length, 2);
    const [a, b] = model.primitives;
    assert.equal(a.pos, b.pos); // Two nodes reference one mesh.
    assert.deepEqual([...a.pos], vertices.flat());
    near(a.normals, [...localNormal, ...localNormal, ...localNormal]);
    near(a.uvs, [0, 0, 1, 0, 0, 32768 / 65535]);
    assert.ok(a.indices instanceof cls);
    assert.deepEqual([...a.indices], [0, 1, 2]);
    assert.deepEqual(Buffer.from(a.baseColorImage.bytes), pixel);
    assert.equal(a.baseColorImage.wrapS, 33071);
    assert.equal(a.baseColorImage.minFilter, 9729);
    assert.deepEqual(a.baseColor, [1, 1, 1]); // An absent glTF base color factor does not tint the PNG.
  }
});

test('GLB active scene controls world bounds, node instancing and inverse-transpose normals', () => {
  const { parseGlb, normalTransform } = createGlbReader();
  const model = parseGlb(glbFixture());
  near(model.center, [1, 4, 2]);
  assert.ok(Math.abs(model.scale - 0.96 / Math.sqrt(67)) < 1e-10);
  const [a, b] = model.primitives;
  const expectedA = [[8, 5, 1], [8, 7, 5], [5, 5, 5]];
  const expectedB = [[-4, 1, -1], [-6, 1, 0.5], [-4, 6, 0.5]];
  vertices.forEach((p, i) => {
    near(transformed(a.modelMatrix, p), expectedA[i]);
    near(transformed(b.modelMatrix, p), expectedB[i]);
  });
  near(a.centroid, [7, 17 / 3, 11 / 3]);
  near(b.centroid, [-14 / 3, 8 / 3, 0]);
  for (const [primitive, mirror, expected] of [[a, false, [1 / 3, -1 / 2, 1 / 4]], [b, true, [1 / 2, -1 / 5, 2 / 3]]]) {
    const normal = normalTransform(primitive.modelMatrix);
    assert.equal(normal.mirrored, mirror);
    const transformedN = unit(transformedNormal(normal.matrix, localNormal));
    near(transformedN, unit(expected));
    for (const tangent of vertices.slice(1)) assert.ok(Math.abs(dot(transformedN, transformed(primitive.modelMatrix, tangent, 0))) < 1e-6);
  }
});

test('GLB rejects unsupported formats explicitly and still reads mesh-builder files', () => {
  const { parseGlb } = browser();
  const mismatches = [
    [doc => { doc.extensionsRequired = ['KHR_draco_mesh_compression']; }, /必需扩展 KHR_draco/],
    [doc => { doc.scene = 0; }, /TRIANGLES/],
    [doc => { doc.scene = 2; }, /scene 索引 2/],
    [doc => { doc.scenes[1].nodes = []; }, /活动场景不包含/],
    [doc => { doc.nodes[2].children = [1]; }, /重复出现或形成循环/],
    [doc => { doc.accessors[0].componentType = 5123; }, /POSITION.*FLOAT/],
    [doc => { doc.accessors[1].count = 2; }, /NORMAL 数量/],
    [doc => { doc.bufferViews[0].byteStride = 8; }, /byteStride 无效/],
    [doc => { doc.bufferViews[0].byteLength = 92; }, /超出 bufferView/],
    [doc => { doc.accessors[0].sparse = {}; }, /sparse/],
    [doc => { doc.images[0] = { uri: 'texture.png' }; }, /内嵌 PNG\/JPEG/],
  ];
  for (const [change, error] of mismatches) assert.throws(() => parseGlb(glbFixture(change)), error, String(error));
  const wrongVersion = glbFixture();
  wrongVersion.writeUInt32LE(1, 4);
  assert.throws(() => parseGlb(wrongVersion), /glTF 2.0/);
  assert.throws(() => parseGlb(glbFixture().subarray(0, -4)), /长度/);
  const builder = createMeshBuilder();
  builder.box({ w: 1, h: 2, d: 3 });
  const mesh = parseGlb(builder.toGlb());
  assert.equal(mesh.primitives.length, 1);
  near(mesh.primitives[0].modelMatrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
});

function webgl() {
  let next = 0, boundTexture, frontFace;
  const active = new Map(), draws = [], textureUploads = [], textureParams = [], uniforms = {};
  const effect = () => {};
  const constants = Object.fromEntries(`VERTEX_SHADER FRAGMENT_SHADER COMPILE_STATUS LINK_STATUS
    ARRAY_BUFFER ELEMENT_ARRAY_BUFFER STATIC_DRAW FLOAT UNSIGNED_INT UNSIGNED_BYTE UNSIGNED_SHORT RGBA
    TEXTURE_2D TEXTURE0 TEXTURE_MIN_FILTER TEXTURE_MAG_FILTER TEXTURE_WRAP_S TEXTURE_WRAP_T TRIANGLES
    CW CCW DEPTH_TEST COLOR_BUFFER_BIT DEPTH_BUFFER_BIT`.trim().split(/\s+/).map((field, i) => [field, i + 1]));
  const create = type => () => { const id = ++next; active.set(id, type); return id; };
  const remove = id => assert.ok(active.delete(id), `invalid or double deletion: ${id}`);
  const setUniform = (name, value) => { uniforms[name] = value; };
  const draw = (mode, count, type) => draws.push({ mode, count, type, frontFace, texture: boundTexture, ...uniforms });
  const gl = {
    ...constants, NO_ERROR: 0,
    createProgram: create('program'), createShader: create('shader'), createTexture: create('texture'),
    createVertexArray: create('vao'), createBuffer: create('buffer'),
    deleteProgram: remove, deleteShader: remove, deleteTexture: remove, deleteVertexArray: remove, deleteBuffer: remove,
    shaderSource: effect, compileShader: effect, attachShader: effect, detachShader: effect, linkProgram: effect,
    getShaderParameter: () => true, getProgramParameter: () => true,
    getAttribLocation: (_, name) => ['aPos', 'aNorm', 'aUv'].indexOf(name),
    getUniformLocation: (_, name) => name,
    bindBuffer: effect, bufferData: effect, bindVertexArray: effect,
    enableVertexAttribArray: effect, vertexAttribPointer: effect, isContextLost: () => false, getError: () => 0,
    activeTexture: effect, bindTexture: (_, value) => { boundTexture = value; },
    texImage2D: (...args) => textureUploads.push(args.at(-1)), generateMipmap: effect,
    texParameteri: (_, name, value) => textureParams.push([name, value]),
    viewport: effect, enable: effect, clearColor: effect, clear: effect, useProgram: effect, finish: effect,
    frontFace: value => { frontFace = value; },
    uniform1f: setUniform, uniform1i: setUniform, uniform3f: (name, ...value) => setUniform(name, value),
    uniformMatrix4fv: (name, _, value) => setUniform(name, [...value]),
    uniformMatrix3fv: (name, _, value) => setUniform(name, [...value]),
    drawElements: draw, drawArrays: (mode, _, count) => draw(mode, count, null),
  };
  const canvas = { width: 960, height: 540, clientWidth: 960, clientHeight: 540, getContext: () => gl };
  return { gl, canvas, active, draws, textureUploads, textureParams };
}

test('GLB stage waits for texture upload and draws separate transforms with a shared texture', { timeout: 1000 }, async () => {
  const ctx = webgl(), { active, gl, draws } = ctx;
  let decoded = 0, closed = 0;
  const started = Promise.withResolvers(), complete = Promise.withResolvers();
  const threeD = browser({ bitmap: async blob => {
    assert.equal(blob.type, 'image/png');
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), pixel);
    decoded++;
    started.resolve();
    await complete.promise;
    return { close: () => { closed++; } };
  } });
  const stage = threeD.glbStage(ctx.canvas);
  const loading = stage.loadBuffer(glbFixture());
  await Promise.race([started.promise, loading]);
  stage.render();
  assert.equal(draws.length, 0);
  complete.resolve();
  await loading;
  assert.equal(decoded, 1);
  assert.equal(closed, 1);
  assert.equal([...active.values()].filter(type => type === 'vao').length, 1);
  assert.equal(ctx.textureUploads.length, 1);
  assert.ok(ctx.textureParams.some(([name, value]) => name === gl.TEXTURE_WRAP_S && value === 33071));

  stage.render({ yaw: 0, pitch: 0 });
  assert.equal(draws.length, 2);
  assert.deepEqual(draws.map(d => d.frontFace), [gl.CCW, gl.CW]);
  assert.ok(draws.every(d => d.count === 3 && d.type === gl.UNSIGNED_SHORT && d.texture === draws[0].texture && d.uHasTex === 1));
  assert.notDeepEqual(draws[0].uModel, draws[1].uModel);
  const model = threeD.parseGlb(glbFixture());
  near(transformed(draws[0].uModel, [0, 0, 0]), [7, 1, -1].map(x => x * model.scale));
  near(unit(transformedNormal(draws[0].uNormalMatrix, localNormal)), unit([1 / 3, -1 / 2, 1 / 4]));
  stage.dispose();
  stage.dispose();
  assert.equal(active.size, 0);
});

test('GLB stage surfaces load errors and releases resources on failure or cancellation', { timeout: 1000 }, async () => {
  const ctx = webgl();
  let closed = 0;
  const started = Promise.withResolvers(), complete = Promise.withResolvers();
  const threeD = browser({
    fetch: async () => ({ ok: false, status: 404 }),
    bitmap: () => { started.resolve(); return complete.promise; },
  });
  const stage = threeD.glbStage(ctx.canvas);
  await assert.rejects(stage.loadUrl('missing.glb'), /HTTP 404.*重新导入/);
  assert.throws(() => stage.render(), /HTTP 404/);
  assert.equal(ctx.draws.length, 0);

  const pending = stage.loadBuffer(glbFixture());
  await Promise.race([started.promise, pending]);
  const rejected = assert.rejects(pending, { name: 'AbortError' });
  stage.dispose();
  assert.equal(ctx.active.size, 0);
  complete.resolve({ close: () => { closed++; } });
  await rejected;
  assert.equal(closed, 1);

  const failed = webgl();
  const badStage = browser({ bitmap: async () => { throw new Error('invalid image'); } }).glbStage(failed.canvas);
  await assert.rejects(badStage.loadBuffer(glbFixture()), /无法加载基础颜色纹理.*PNG\/JPEG/);
  assert.throws(() => badStage.render(), /无法加载基础颜色纹理/);
  assert.deepEqual([...failed.active.values()], ['program']);
  badStage.dispose();
  assert.equal(failed.active.size, 0);

  const demo = webgl(), demoStage = threeD.glbStage(demo.canvas);
  demoStage.render();
  assert.equal(demo.draws.length, 1);
  const original=threeD.modelViewAxis(demo.canvas);
  demoStage.render({zoom:1.35,lightAngle:2,pulse:1,offsetX:1});
  near(threeD.modelViewAxis(demo.canvas),original);
  demoStage.render({yaw:1.6});
  assert.ok(Math.abs(threeD.modelViewAxis(demo.canvas)[0]-original[0])>.1);
  demoStage.dispose();
  assert.equal(threeD.modelViewAxis(demo.canvas),undefined);
  assert.equal(demo.active.size, 0);
});
