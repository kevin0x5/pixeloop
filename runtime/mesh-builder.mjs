import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Invalid } from './domain.mjs';

function hexToRgb01(hex = '#38bdf8') {
  const clean = String(hex).trim().replace(/^#/, '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [0.22, 0.74, 0.97];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function transformPositions(pos, { translate = [0, 0, 0], rotate = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  const [tx, ty, tz] = translate;
  const [rx, ry, rz] = rotate;
  const [sx, sy, sz] = Array.isArray(scale) ? scale : [scale, scale, scale];
  const cx = Math.cos(rx), sxr = Math.sin(rx);
  const cy = Math.cos(ry), syr = Math.sin(ry);
  const cz = Math.cos(rz), szr = Math.sin(rz);
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    let x = pos[i] * sx, y = pos[i + 1] * sy, z = pos[i + 2] * sz;
    // Rotate X -> Y -> Z
    let y1 = y * cx - z * sxr, z1 = y * sxr + z * cx; y = y1; z = z1;
    let x2 = x * cy + z * syr, z2 = -x * syr + z * cy; x = x2; z = z2;
    let x3 = x * cz - y * szr, y3 = x * szr + y * cz; x = x3; y = y3;
    out[i] = x + tx; out[i + 1] = y + ty; out[i + 2] = z + tz;
  }
  return out;
}

function computeNormals(pos, indices) {
  const norm = new Float32Array(pos.length);
  const triCount = indices ? indices.length / 3 : pos.length / 9;
  for (let t = 0; t < triCount; t++) {
    const i0 = indices ? indices[t * 3] : t * 3;
    const i1 = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const i2 = indices ? indices[t * 3 + 2] : t * 3 + 2;
    const ax = pos[i1 * 3] - pos[i0 * 3], ay = pos[i1 * 3 + 1] - pos[i0 * 3 + 1], az = pos[i1 * 3 + 2] - pos[i0 * 3 + 2];
    const bx = pos[i2 * 3] - pos[i0 * 3], by = pos[i2 * 3 + 1] - pos[i0 * 3 + 1], bz = pos[i2 * 3 + 2] - pos[i0 * 3 + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    for (const ii of [i0, i1, i2]) { norm[ii * 3] += nx; norm[ii * 3 + 1] += ny; norm[ii * 3 + 2] += nz; }
  }
  for (let i = 0; i < norm.length; i += 3) {
    const l = Math.hypot(norm[i], norm[i + 1], norm[i + 2]) || 1;
    norm[i] /= l; norm[i + 1] /= l; norm[i + 2] /= l;
  }
  return norm;
}

function boxMesh(w = 1, h = 1, d = 1) {
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const faces = [
    [[-hw,-hh,hd],[hw,-hh,hd],[hw,hh,hd],[-hw,hh,hd]],
    [[hw,-hh,-hd],[-hw,-hh,-hd],[-hw,hh,-hd],[hw,hh,-hd]],
    [[-hw,hh,hd],[hw,hh,hd],[hw,hh,-hd],[-hw,hh,-hd]],
    [[-hw,-hh,-hd],[hw,-hh,-hd],[hw,-hh,hd],[-hw,-hh,hd]],
    [[hw,-hh,hd],[hw,-hh,-hd],[hw,hh,-hd],[hw,hh,hd]],
    [[-hw,-hh,-hd],[-hw,-hh,hd],[-hw,hh,hd],[-hw,hh,-hd]],
  ];
  const pos = [];
  const idx = [];
  let v = 0;
  for (const f of faces) {
    for (const p of f) pos.push(p[0], p[1], p[2]);
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    v += 4;
  }
  return { pos: new Float32Array(pos), indices: new Uint16Array(idx) };
}

function sphereMesh(radius = 0.6, segs = 24, rings = 16) {
  const pos = [], idx = [];
  for (let y = 0; y <= rings; y++) {
    const phi = (y / rings) * Math.PI;
    for (let x = 0; x <= segs; x++) {
      const theta = (x / segs) * Math.PI * 2;
      pos.push(radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta));
    }
  }
  const stride = segs + 1;
  for (let y = 0; y < rings; y++) {
    for (let x = 0; x < segs; x++) {
      const a = y * stride + x, b = a + stride;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { pos: new Float32Array(pos), indices: new Uint16Array(idx) };
}

function cylinderMesh(radiusTop = 0.5, radiusBottom = 0.5, height = 1.2, segs = 28) {
  const pos = [], idx = [];
  const hh = height / 2;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(radiusTop * c, hh, radiusTop * s);
    pos.push(radiusBottom * c, -hh, radiusBottom * s);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, b, c, b, d, c);
  }
  // Top & bottom caps
  const topCenter = pos.length / 3; pos.push(0, hh, 0);
  const botCenter = pos.length / 3; pos.push(0, -hh, 0);
  for (let i = 0; i < segs; i++) {
    const t0 = i * 2, t1 = (i + 1) * 2;
    const b0 = t0 + 1, b1 = t1 + 1;
    idx.push(topCenter, t1, t0);
    idx.push(botCenter, b0, b1);
  }
  return { pos: new Float32Array(pos), indices: new Uint16Array(idx) };
}

function torusMesh(major = 0.85, minor = 0.22, segs = 36, tubeSegs = 18) {
  const pos = [], idx = [];
  for (let i = 0; i <= segs; i++) {
    const u = (i / segs) * Math.PI * 2, cu = Math.cos(u), su = Math.sin(u);
    for (let j = 0; j <= tubeSegs; j++) {
      const v = (j / tubeSegs) * Math.PI * 2, cv = Math.cos(v), sv = Math.sin(v);
      const r = major + minor * cv;
      pos.push(r * cu, minor * sv, r * su);
    }
  }
  const stride = tubeSegs + 1;
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < tubeSegs; j++) {
      const a = i * stride + j, b = a + stride;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { pos: new Float32Array(pos), indices: new Uint16Array(idx) };
}

// Pure zero-dependency Parametric 3D Mesh Builder & Spec-Compliant Binary glTF 2.0 (.glb) Exporter.
export function createMeshBuilder() {
  const parts = [];
  const addPart = (raw, opts = {}) => {
    const pos = transformPositions(raw.pos, opts);
    const indices = raw.indices;
    const normals = computeNormals(pos, indices);
    const rgb = Array.isArray(opts.color) ? opts.color : hexToRgb01(opts.color ?? '#38bdf8');
    parts.push({
      pos, normals, indices,
      material: {
        baseColorFactor: [rgb[0], rgb[1], rgb[2], 1],
        metallicFactor: Math.max(0, Math.min(1, Number(opts.metallic ?? 0.72))),
        roughnessFactor: Math.max(0.05, Math.min(1, Number(opts.roughness ?? 0.24))),
      },
    });
    return api;
  };

  const api = {
    box(opts = {}) { return addPart(boxMesh(opts.w ?? opts.size ?? 1, opts.h ?? opts.size ?? 1, opts.d ?? opts.size ?? 1), opts); },
    sphere(opts = {}) { return addPart(sphereMesh(opts.radius ?? 0.6, opts.segments ?? 24, opts.rings ?? 16), opts); },
    cylinder(opts = {}) { return addPart(cylinderMesh(opts.radiusTop ?? opts.radius ?? 0.5, opts.radiusBottom ?? opts.radius ?? 0.5, opts.height ?? 1.2, opts.segments ?? 28), opts); },
    cone(opts = {}) { return addPart(cylinderMesh(0.001, opts.radius ?? 0.6, opts.height ?? 1.2, opts.segments ?? 28), opts); },
    torus(opts = {}) { return addPart(torusMesh(opts.major ?? 0.85, opts.minor ?? 0.22, opts.segments ?? 36, opts.tubeSegments ?? 18), opts); },
    partCount() { return parts.length; },
    toGlb() {
      if (!parts.length) throw new Invalid('3D 模型至少需要添加一个几何体零件。');
      const binChunks = [];
      const bufferViews = [];
      const accessors = [];
      const materials = [];
      const primitives = [];
      let byteOffset = 0;

      const appendChunk = (typedArr, target) => {
        const raw = Buffer.from(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
        const pad = (4 - (raw.length % 4)) % 4;
        const viewIdx = bufferViews.length;
        bufferViews.push({ buffer: 0, byteOffset, byteLength: raw.length, ...(target && { target }) });
        binChunks.push(raw);
        if (pad) binChunks.push(Buffer.alloc(pad));
        byteOffset += raw.length + pad;
        return viewIdx;
      };

      for (const part of parts) {
        let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < part.pos.length; i += 3) {
          for (let k = 0; k < 3; k++) {
            if (part.pos[i + k] < min[k]) min[k] = part.pos[i + k];
            if (part.pos[i + k] > max[k]) max[k] = part.pos[i + k];
          }
        }
        const posBv = appendChunk(part.pos, 34962);
        const posAcc = accessors.length;
        accessors.push({ bufferView: posBv, componentType: 5126, count: part.pos.length / 3, type: 'VEC3', min, max });

        const normBv = appendChunk(part.normals, 34962);
        const normAcc = accessors.length;
        accessors.push({ bufferView: normBv, componentType: 5126, count: part.normals.length / 3, type: 'VEC3' });

        const idxBv = appendChunk(part.indices, 34963);
        const idxAcc = accessors.length;
        accessors.push({ bufferView: idxBv, componentType: 5123, count: part.indices.length, type: 'SCALAR' });

        const matIdx = materials.length;
        materials.push({ pbrMetallicRoughness: part.material });
        primitives.push({ attributes: { POSITION: posAcc, NORMAL: normAcc }, indices: idxAcc, material: matIdx });
      }

      const binBuf = Buffer.concat(binChunks);
      const gltf = {
        asset: { version: '2.0', generator: 'Pixeloop Parametric 3D Builder' },
        scene: 0,
        scenes: [{ nodes: [0] }],
        nodes: [{ mesh: 0 }],
        materials,
        meshes: [{ primitives }],
        buffers: [{ byteLength: binBuf.length }],
        bufferViews,
        accessors,
      };
      let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
      const jPad = (4 - (jsonBuf.length % 4)) % 4;
      if (jPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jPad, 0x20)]);

      const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
      const out = Buffer.alloc(totalLen);
      out.writeUInt32LE(0x46546C67, 0);
      out.writeUInt32LE(2, 4);
      out.writeUInt32LE(totalLen, 8);
      out.writeUInt32LE(jsonBuf.length, 12);
      out.writeUInt32LE(0x4E4F534A, 16);
      jsonBuf.copy(out, 20);
      const bOff = 20 + jsonBuf.length;
      out.writeUInt32LE(binBuf.length, bOff);
      out.writeUInt32LE(0x004E4942, bOff + 4);
      binBuf.copy(out, bOff + 8);
      return out;
    },
    async saveGlb(outputPath) {
      const buf = api.toGlb();
      await mkdir(dirname(outputPath), { recursive: true, mode: 0o700 });
      await writeFile(outputPath, buf, { mode: 0o600 });
      return { path: outputPath, bytes: buf.length, parts: parts.length };
    },
  };
  return api;
}

// Declarative JSON spec -> Binary .glb compiler (for Agent / MCP / CLI programmatic 3D CAD!)
export function compileMeshSpec(spec) {
  if (!Array.isArray(spec?.parts) || !spec.parts.length || spec.parts.length > 64) {
    throw new Invalid('3D 参数化模型需要 1–64 个几何零件（parts）。');
  }
  const builder = createMeshBuilder();
  for (const part of spec.parts) {
    const kind = String(part?.kind ?? 'box').toLowerCase();
    if (!['box', 'sphere', 'cylinder', 'cone', 'torus'].includes(kind)) {
      throw new Invalid(`不支持的 3D 几何原语：${kind}`);
    }
    builder[kind](part);
  }
  return builder;
}
