// Static triangle-scene subset of glTF 2.0. Also injected as source into composition pages.
export function createGlbReader() {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const multiply4 = (a, b) => {
    const result = Array(16);
    for (let c = 0; c < 16; c += 4) for (let r = 0; r < 4; r++) {
      result[c + r] = a[r] * b[c] + a[4 + r] * b[c + 1] + a[8 + r] * b[c + 2] + a[12 + r] * b[c + 3];
    }
    return result;
  };
  const point = (m, x, y, z) => [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
  const normalTransform = m => {
    const v = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
    const max = Math.max(...v.map(Math.abs));
    if (!max || !Number.isFinite(max)) return null;
    const [a, b, c, d, e, f, g, h, i] = v.map(x => x / max);
    const cofactors = [
      e * i - f * h, f * g - d * i, d * h - e * g,
      c * h - b * i, a * i - c * g, b * g - a * h,
      b * f - c * e, c * d - a * f, a * e - b * d,
    ];
    const cofactorMax = Math.max(...cofactors.map(Math.abs));
    if (!cofactorMax) return null;
    const det = a * cofactors[0] + b * cofactors[1] + c * cofactors[2];
    // The shader normalizes the result, so divide by a common scale instead of a
    // tiny determinant. Keep its sign so mirrored transforms preserve normal direction.
    const sign = det < 0 ? -1 : 1;
    return { matrix: cofactors.map(x => sign * (x / cofactorMax)), mirrored: sign < 0 };
  };

  const parseGlb = input => {
    const fail = message => { throw new Error(`GLB：${message}`); };
    let view;
    try { view = ArrayBuffer.isView(input) ? new DataView(input.buffer, input.byteOffset, input.byteLength) : new DataView(input); }
    catch { fail('未收到可读取的二进制文件。'); }
    if (view.byteLength < 20 || view.getUint32(0, true) !== 0x46546C67) fail('无效的文件头；请导入二进制 .glb 文件。');
    if (view.getUint32(4, true) !== 2) fail('仅支持二进制 glTF 2.0；请以 glTF 2.0 (.glb) 重新导出。');
    if (view.getUint32(8, true) !== view.byteLength) fail('文件长度与 GLB 文件头不符。');
    const bytes = (offset, length) => new Uint8Array(view.buffer, view.byteOffset + offset, length);
    let doc, bin;
    for (let off = 12; off < view.byteLength;) {
      if (off + 8 > view.byteLength) fail('数据块文件头被截断。');
      const length = view.getUint32(off, true), type = view.getUint32(off + 4, true), start = off + 8;
      if (length % 4 || start + length > view.byteLength) fail('数据块长度无效。');
      if (off === 12 && type !== 0x4E4F534A) fail('首个数据块必须是 JSON。');
      if (type === 0x4E4F534A) {
        if (off !== 12) fail('存在重复的 JSON 数据块。');
        try { doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes(start, length))); }
        catch { fail('无法读取模型 JSON。'); }
      } else if (type === 0x004E4942) {
        if (bin) fail('存在重复的 BIN 数据块。');
        bin = { start, length };
      }
      off = start + length;
    }
    if (doc?.asset?.version !== '2.0' || (doc.asset.minVersion && doc.asset.minVersion !== '2.0')) fail('模型需要兼容 glTF 2.0。');
    if (doc.extensionsRequired !== undefined && !Array.isArray(doc.extensionsRequired)) fail('extensionsRequired 需要数组。');
    if (doc.extensionsRequired?.length) fail(`不支持必需扩展 ${doc.extensionsRequired.join(', ')}；请导出不依赖这些扩展的 GLB。`);
    const buffer = doc.buffers?.[0], logicalLength = buffer?.byteLength;
    if (!bin || doc.buffers?.length !== 1 || buffer?.uri !== undefined) fail('需要单一内嵌 BIN 缓冲区，请将模型数据打包到 .glb 文件。');
    if (!Number.isInteger(logicalLength) || logicalLength <= 0 || logicalLength > bin.length || bin.length - logicalLength > 3) fail('BIN 缓冲区长度不符。');

    const items = (arr, label) => {
      if (!Array.isArray(arr)) fail(`${label} 需要数组。`);
      return arr;
    };
    const entry = (arr, i, label) => {
      if (!Number.isInteger(i) || i < 0 || !Array.isArray(arr) || i >= arr.length || !arr[i]) fail(`${label} 索引 ${i} 无效。`);
      return arr[i];
    };
    const bufferView = idx => {
      const bv = entry(doc.bufferViews, idx, 'bufferView');
      if (bv.extensions?.EXT_meshopt_compression) fail(`bufferView ${idx} 使用了不支持的 meshopt 压缩。`);
      const offset = bv.byteOffset ?? 0, length = bv.byteLength;
      if (bv.buffer !== 0 || !Number.isInteger(offset) || offset < 0 ||
          !Number.isInteger(length) || length < 1 || offset > logicalLength - length) fail(`bufferView ${idx} 超出内嵌缓冲区。`);
      return { offset, length, stride: bv.byteStride };
    };
    const readAccessor = (idx, semantic) => {
      const acc = entry(doc.accessors, idx, 'accessor');
      if (acc.sparse !== undefined) fail(`${semantic} accessor ${idx} 使用了不支持的 sparse 数据。`);
      const indices = semantic === 'indices';
      const uv = semantic.startsWith('TEXCOORD_');
      const components = indices ? 1 : uv ? 2 : 3;
      const type = indices ? 'SCALAR' : uv ? 'VEC2' : 'VEC3';
      const ct = acc.componentType;
      const float = ct === 5126 && !acc.normalized;
      const normalizedUv = uv && acc.normalized === true && (ct === 5121 || ct === 5123);
      if (acc.type !== type || (indices ? ![5121, 5123, 5125].includes(ct) || acc.normalized : !float && !normalizedUv)) {
        fail(`${semantic} accessor ${idx} 的类型不受支持：${acc.type}/${ct}；需要 ${type}${indices ? ' 无符号整数' : uv ? ' 浮点或归一化的无符号字节/短整型' : ' FLOAT'}。`);
      }
      const bv = bufferView(acc.bufferView);
      const unit = ct === 5121 ? 1 : ct === 5123 ? 2 : 4;
      const element = unit * components, offset = acc.byteOffset ?? 0;
      const stride = bv.stride ?? element, count = acc.count;
      if (bv.stride !== undefined && (indices || !Number.isInteger(stride) || stride < element || stride < 4 || stride > 252 || stride % 4)) {
        fail(`${semantic} accessor ${idx} 的 byteStride 无效。`);
      }
      if (!Number.isInteger(count) || count < 1 || !Number.isInteger(offset) || offset < 0 ||
          (bv.offset + offset) % unit || offset + (count - 1) * stride + element > bv.length) {
        fail(`${semantic} accessor ${idx} 超出 bufferView 或未对齐。`);
      }
      const Type = indices ? (ct === 5121 ? Uint8Array : ct === 5123 ? Uint16Array : Uint32Array) : Float32Array;
      const result = new Type(count * components);
      let base = bin.start + bv.offset + offset, out = 0;
      for (let j = 0; j < count; j++, base += stride) for (let k = 0; k < components; k++) {
        const p = base + k * unit;
        const value = ct === 5126 ? view.getFloat32(p, true) : ct === 5121 ? view.getUint8(p) :
          ct === 5123 ? view.getUint16(p, true) : view.getUint32(p, true);
        if (!Number.isFinite(value)) fail(`${semantic} accessor ${idx} 含非有限数值。`);
        result[out++] = normalizedUv ? value / (ct === 5121 ? 255 : 65535) : value;
      }
      return result;
    };
    const generatedNormals = (pos, idx) => {
      const sum = new Float64Array(pos.length);
      const count = idx?.length ?? pos.length / 3;
      for (let j = 0; j < count; j += 3) {
        const i0 = 3 * (idx ? idx[j] : j), i1 = 3 * (idx ? idx[j + 1] : j + 1), i2 = 3 * (idx ? idx[j + 2] : j + 2);
        const ax = pos[i1] - pos[i0], ay = pos[i1 + 1] - pos[i0 + 1], az = pos[i1 + 2] - pos[i0 + 2];
        const bx = pos[i2] - pos[i0], by = pos[i2 + 1] - pos[i0 + 1], bz = pos[i2 + 2] - pos[i0 + 2];
        const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        for (const i of [i0, i1, i2]) { sum[i] += nx; sum[i + 1] += ny; sum[i + 2] += nz; }
      }
      const out = new Float32Array(pos.length);
      for (let i = 0; i < sum.length; i += 3) {
        const length = Math.hypot(sum[i], sum[i + 1], sum[i + 2]);
        if (!length) out[i + 2] = 1;
        else { out[i] = sum[i] / length; out[i + 1] = sum[i + 1] / length; out[i + 2] = sum[i + 2] / length; }
      }
      return out;
    };

    const textures = new Map(), images = new Map();
    const readTexture = idx => {
      if (textures.has(idx)) return textures.get(idx);
      const tex = entry(doc.textures, idx, 'texture');
      if (tex.source === undefined) fail(`texture ${idx} 缺少可用的 PNG/JPEG 图像；请将图像内嵌。`);
      const img = entry(doc.images, tex.source, 'image');
      if (!images.has(tex.source)) {
        let mimeType = img.mimeType, data;
        if (img.bufferView !== undefined) {
          const bv = bufferView(img.bufferView);
          mimeType ??= 'image/png';
          data = bytes(bin.start + bv.offset, bv.length);
        } else {
          const encoded = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(img.uri ?? '');
          if (!encoded) fail(`image ${tex.source} 不是内嵌 PNG/JPEG；请将纹理打包到 .glb 文件。`);
          mimeType = encoded[1];
          try { data = Uint8Array.from(atob(encoded[2]), char => char.charCodeAt(0)); }
          catch { fail(`image ${tex.source} 内嵌图像编码无效。`); }
        }
        if (!['image/png', 'image/jpeg'].includes(mimeType)) fail(`不支持 ${mimeType} 纹理；请使用内嵌 PNG/JPEG 图像。`);
        images.set(tex.source, { bytes: data, mimeType });
      }
      const samp = tex.sampler === undefined ? {} : entry(doc.samplers, tex.sampler, 'sampler');
      const { magFilter = 9729, minFilter = 9987, wrapS = 10497, wrapT = 10497 } = samp;
      if (![9728, 9729].includes(magFilter) || ![9728, 9729, 9984, 9985, 9986, 9987].includes(minFilter) ||
          ![33071, 33648, 10497].includes(wrapS) || ![33071, 33648, 10497].includes(wrapT)) fail(`texture ${idx} 的采样参数无效。`);
      const result = { ...images.get(tex.source), magFilter, minFilter, wrapS, wrapT };
      textures.set(idx, result);
      return result;
    };

    const vector = (value, n, label) => {
      if (!Array.isArray(value) || value.length !== n || !value.every(Number.isFinite)) fail(`${label} 需要 ${n} 个有限数值。`);
      return value;
    };
    const unitInterval = (value, label) => {
      if (!Number.isFinite(value) || value < 0 || value > 1) fail(`${label} 必须在 0–1 之间。`);
      return value;
    };
    const geometry = new Map();
    const readMesh = idx => {
      if (geometry.has(idx)) return geometry.get(idx);
      const mesh = entry(doc.meshes, idx, 'mesh');
      const parts = items(mesh.primitives, `mesh ${idx} primitives`).map(pr => {
        if ((pr?.mode ?? 4) !== 4) fail(`mesh ${idx} 不是 TRIANGLES；请以三角面重新导出。`);
        if (pr?.targets?.length) fail(`mesh ${idx} 使用了不支持的 morph targets；请先烘焙形变。`);
        if (pr?.attributes?.POSITION === undefined) fail(`mesh ${idx} 缺少可用的 POSITION；请导出不依赖压缩扩展的模型。`);
        if (pr.attributes.COLOR_0 !== undefined) fail('暂不支持 COLOR_0 顶点色；请将颜色烘焙为基础颜色纹理。');
        const pos = readAccessor(pr.attributes.POSITION, 'POSITION');
        const indices = pr.indices === undefined ? null : readAccessor(pr.indices, 'indices');
        if ((indices?.length ?? pos.length / 3) % 3 || indices?.some(i => i >= pos.length / 3)) fail(`mesh ${idx} 的三角面索引或顶点数量无效。`);
        const normals = pr.attributes.NORMAL === undefined ? generatedNormals(pos, indices) : readAccessor(pr.attributes.NORMAL, 'NORMAL');
        if (normals.length !== pos.length) fail(`mesh ${idx} 的 NORMAL 数量与 POSITION 不一致。`);
        const mat = pr.material === undefined ? null : entry(doc.materials, pr.material, 'material');
        const pbr = mat?.pbrMetallicRoughness;
        if (mat?.normalTexture || mat?.occlusionTexture || mat?.emissiveTexture || mat?.emissiveFactor?.some(x => x !== 0) || pbr?.metallicRoughnessTexture) {
          fail(`material ${pr.material} 使用了不支持的材质贴图；仅支持基础颜色纹理。`);
        }
        if (!['OPAQUE', 'MASK'].includes(mat?.alphaMode ?? 'OPAQUE')) fail(`material ${pr.material} 使用了不支持的透明混合；请使用不透明或遮罩材质。`);
        const color = mat ? vector(pbr?.baseColorFactor ?? [1, 1, 1, 1], 4, 'baseColorFactor').map(x => unitInterval(x, 'baseColorFactor')) :
          [0.68, 0.84, 0.98, 1];
        const info = pbr?.baseColorTexture;
        if (info?.extensions?.KHR_texture_transform) fail('暂不支持 KHR_texture_transform；请将纹理变换烘焙为 UV。');
        const uvIndex = info?.texCoord ?? 0;
        if (!Number.isSafeInteger(uvIndex) || uvIndex < 0) fail('baseColorTexture.texCoord 无效。');
        const uvSemantic = `TEXCOORD_${uvIndex}`, uv = pr.attributes[uvSemantic];
        if (info && uv === undefined) fail(`mesh ${idx} 的基础颜色纹理缺少 ${uvSemantic}。`);
        const uvs = uv === undefined ? null : readAccessor(uv, uvSemantic);
        if (uvs && uvs.length / 2 !== pos.length / 3) fail(`mesh ${idx} 的 ${uvSemantic} 数量与 POSITION 不一致。`);
        const centroid = [0, 0, 0];
        for (let i = 0; i < pos.length; i++) centroid[i % 3] += pos[i];
        return {
          pos, normals, uvs, indices, centroid: centroid.map(x => x / (pos.length / 3)),
          baseColorImage: info ? readTexture(info.index) : null,
          baseColor: color.slice(0, 3), opacity: color[3],
          alphaCutoff: mat?.alphaMode === 'MASK' ? unitInterval(mat.alphaCutoff ?? 0.5, 'alphaCutoff') : -1,
          doubleSided: mat?.doubleSided === true,
          metallic: unitInterval(pbr?.metallicFactor ?? (mat ? 1 : 0.65), 'metallicFactor'),
          roughness: unitInterval(pbr?.roughnessFactor ?? (mat ? 1 : 0.28), 'roughnessFactor'),
        };
      });
      geometry.set(idx, parts);
      return parts;
    };

    const nodeMatrix = (node, id) => {
      if (node.matrix !== undefined) {
        if (node.translation !== undefined || node.rotation !== undefined || node.scale !== undefined) fail(`节点 ${id} 不能同时使用 matrix 和 TRS。`);
        const m = vector(node.matrix, 16, `节点 ${id} matrix`);
        if (m[3] !== 0 || m[7] !== 0 || m[11] !== 0 || m[15] !== 1) fail(`节点 ${id} matrix 必须是仿射变换。`);
        return m;
      }
      const [tx, ty, tz] = vector(node.translation ?? [0, 0, 0], 3, `节点 ${id} translation`);
      const [sx, sy, sz] = vector(node.scale ?? [1, 1, 1], 3, `节点 ${id} scale`);
      const q = vector(node.rotation ?? [0, 0, 0, 1], 4, `节点 ${id} rotation`);
      const length = Math.hypot(...q);
      if (!length || !Number.isFinite(length)) fail(`节点 ${id} 的旋转四元数无效。`);
      const [x, y, z, w] = q.map(n => n / length);
      return [
        sx * (1 - 2 * (y * y + z * z)), sx * 2 * (x * y + z * w), sx * 2 * (x * z - y * w), 0,
        sy * 2 * (x * y - z * w), sy * (1 - 2 * (x * x + z * z)), sy * 2 * (y * z + x * w), 0,
        sz * 2 * (x * z + y * w), sz * 2 * (y * z - x * w), sz * (1 - 2 * (x * x + y * y)), 0,
        tx, ty, tz, 1,
      ];
    };
    const primitives = [];
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const instance = (mesh, modelMatrix) => {
      if (!normalTransform(modelMatrix)) return; // A fully collapsed instance has no visible triangle area.
      for (const data of readMesh(mesh)) {
        const { pos, centroid } = data;
        for (let i = 0; i < pos.length; i += 3) {
          const p = point(modelMatrix, pos[i], pos[i + 1], pos[i + 2]);
          for (let axis = 0; axis < 3; axis++) {
            if (!Number.isFinite(p[axis])) fail('节点变换后的几何坐标超出范围。');
            min[axis] = Math.min(min[axis], p[axis]);
            max[axis] = Math.max(max[axis], p[axis]);
          }
        }
        primitives.push({ ...data, modelMatrix, centroid: point(modelMatrix, ...centroid) });
      }
    };
    if (doc.scenes !== undefined || doc.nodes !== undefined || doc.scene !== undefined) {
      const nodes = items(doc.nodes ?? [], 'nodes');
      let roots;
      if (doc.scenes !== undefined || doc.scene !== undefined) {
        const active = entry(doc.scenes, doc.scene ?? 0, 'scene');
        roots = items(active.nodes ?? [], 'scene.nodes');
      } else {
        const childNodes = new Set(nodes.flatMap((node, id) => items(node?.children ?? [], `节点 ${id} children`)));
        roots = nodes.map((_, i) => i).filter(i => !childNodes.has(i));
      }
      const stack = [...roots].reverse().map(node => [node, identity]);
      const seen = new Set();
      while (stack.length) {
        const [id, parent] = stack.pop();
        if (seen.has(id)) fail(`活动场景中的节点 ${id} 重复出现或形成循环。`);
        seen.add(id);
        const node = entry(nodes, id, 'node');
        const world = multiply4(parent, nodeMatrix(node, id));
        if (!world.every(Number.isFinite)) fail(`节点 ${id} 的组合变换超出范围。`);
        if (node.skin !== undefined) fail(`节点 ${id} 使用了不支持的蒙皮骨骼；请先烘焙模型。`);
        if (node.extensions?.EXT_mesh_gpu_instancing) fail(`节点 ${id} 使用了不支持的 EXT_mesh_gpu_instancing；请导出普通节点实例。`);
        if (node.mesh !== undefined) instance(node.mesh, world);
        const children = items(node.children ?? [], `节点 ${id} children`);
        for (let i = children.length - 1; i >= 0; i--) stack.push([children[i], world]);
      }
      if (doc.scenes === undefined && seen.size !== nodes.length) fail('节点层级不完整或含循环。');
    } else {
      // Older mesh-only imports omitted a scene graph. Preserve their identity transforms.
      items(doc.meshes ?? [], 'meshes').forEach((_, i) => instance(i, identity));
    }
    if (!primitives.length) fail('活动场景不包含可绘制的三角网格。');
    const center = min.map((v, i) => v / 2 + max[i] / 2);
    const radius = Math.max(0.001, Math.hypot(...min.map((v, i) => max[i] / 2 - v / 2)));
    if (!Number.isFinite(radius)) fail('活动场景范围过大；请缩放模型后重新导出。');
    return { primitives, center, halfExtents: max.map((n,i) => (n - center[i]) * 0.96 / radius), scale: 0.96 / radius };
  };

  return Object.freeze({ parseGlb, multiply4, normalTransform, identity });
}
