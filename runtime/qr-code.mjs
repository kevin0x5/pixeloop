// QR Code Model 2, byte mode, error correction M (ISO/IEC 18004).
// Versions 1–40 cover up to 2331 ASCII bytes or 2330 bytes with UTF-8 ECI.
// Keep all helpers inside this function: composition pages embed qrSvg.toString().
export function qrSvg(text, { size = 148, fg = '#0f172a', bg = '#ffffff' } = {}) {
  if (text == null) return '';
  const dimension = Number(size);
  if (!Number.isFinite(dimension) || dimension <= 0) throw new RangeError('QR size must be a positive finite number.');

  const input = String(text);
  const tooLong = () => new RangeError('QR text exceeds 2331 UTF-8 bytes (2330 with ECI).');
  if (input.length > 2331) throw tooLong();
  const bytes = [];
  for (const char of input) {
    let cp = char.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd; // Unpaired UTF-16 surrogate.
    if (cp <= 0x7f) bytes.push(cp);
    else if (cp <= 0x7ff) bytes.push(0xc0 | (cp >>> 6), 0x80 | (cp & 63));
    else if (cp <= 0xffff) bytes.push(0xe0 | (cp >>> 12), 0x80 | ((cp >>> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xf0 | (cp >>> 18), 0x80 | ((cp >>> 12) & 63), 0x80 | ((cp >>> 6) & 63), 0x80 | (cp & 63));
  }
  const utf8Eci = bytes.some(byte => byte >= 128);

  // Error-correction codewords per block and block count, indexed by version 1–40.
  const parityLengths = [
    10, 16, 26, 18, 24, 16, 18, 22, 22, 26,
    30, 22, 22, 24, 24, 28, 28, 26, 26, 26,
    26, 28, 28, 28, 28, 28, 28, 28, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  ];
  const blockCounts = [
    1, 1, 1, 2, 2, 4, 4, 4, 5, 5,
    5, 8, 9, 9, 10, 10, 11, 13, 14, 16,
    17, 17, 18, 20, 21, 23, 25, 26, 28, 29,
    31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
  ];
  const alignmentCount = v => v === 1 ? 0 : 2 + Math.floor(v / 7);
  const totalWords = v => {
    const side = 4 * v + 17;
    const a = alignmentCount(v);
    // Three 8×8 finder regions, two timing tracks, two formats plus fixed dark module.
    const misc = 3 * 64 + 2 * (side - 16) + 31 + (v >= 7 ? 36 : 0);
    // Three alignment centers are skipped; others on timing tracks overlap by five modules.
    const align = a ? (a * a - 3) * 25 - (a - 2) * 10 : 0;
    return Math.floor((side * side - misc - align) / 8);
  };
  const dataWords = v => totalWords(v) - parityLengths[v - 1] * blockCounts[v - 1];
  const countBits = v => v < 10 ? 8 : 16;
  let version = 1;
  for (; version <= 40; version++) {
    if ((utf8Eci ? 12 : 0) + 4 + countBits(version) + bytes.length * 8 <= dataWords(version) * 8) break;
  }
  if (version > 40) throw tooLong();

  const data = new Uint8Array(dataWords(version));
  let cursor = 0;
  const append = (value, length) => {
    for (let shift = length - 1; shift >= 0; shift--, cursor++) {
      data[cursor >>> 3] |= ((value >>> shift) & 1) << (7 - (cursor & 7));
    }
  };
  if (utf8Eci) {
    append(0b0111, 4); // ECI mode
    append(26, 8); // UTF-8 assignment
  }
  append(0b0100, 4);
  append(bytes.length, countBits(version));
  for (const byte of bytes) append(byte, 8);
  append(0, Math.min(4, data.length * 8 - cursor));
  const firstPad = Math.ceil(cursor / 8);
  for (let i = firstPad; i < data.length; i++) data[i] = (i - firstPad) % 2 ? 0x11 : 0xec;

  // Reed–Solomon over GF(256), primitive polynomial x^8+x^4+x^3+x^2+1.
  const ecc = parityLengths[version - 1];
  const blockCount = blockCounts[version - 1];
  const exp = new Uint8Array(510);
  const log = new Uint8Array(256);
  for (let i = 0, power = 1; i < 255; i++) {
    exp[i] = exp[i + 255] = power;
    log[power] = i;
    power <<= 1;
    if (power & 0x100) power ^= 0x11d;
  }
  const multiply = (a, b) => a && b ? exp[log[a] + log[b]] : 0;
  let polynomial = Uint8Array.of(1);
  for (let root = 0; root < ecc; root++) {
    const next = new Uint8Array(polynomial.length + 1);
    for (let i = 0; i < polynomial.length; i++) {
      next[i] ^= polynomial[i];
      next[i + 1] ^= multiply(polynomial[i], exp[root]);
    }
    polynomial = next;
  }
  const remainder = chunk => {
    const work = new Uint8Array(chunk.length + ecc);
    work.set(chunk);
    for (let i = 0; i < chunk.length; i++) {
      const factor = work[i];
      if (factor) for (let j = 0; j <= ecc; j++) work[i + j] ^= multiply(factor, polynomial[j]);
    }
    return work.subarray(chunk.length);
  };

  const stream = new Uint8Array(totalWords(version));
  const shortLength = Math.floor(data.length / blockCount);
  const longBlocks = data.length % blockCount;
  const blocks = [];
  let offset = 0;
  for (let i = 0; i < blockCount; i++) {
    const length = shortLength + Number(i >= blockCount - longBlocks);
    const chunk = data.subarray(offset, offset + length);
    blocks.push({ chunk, check: remainder(chunk) });
    offset += length;
  }
  offset = 0;
  for (let i = 0; i <= shortLength; i++) {
    for (const { chunk } of blocks) if (i < chunk.length) stream[offset++] = chunk[i];
  }
  for (let i = 0; i < ecc; i++) {
    for (const { check } of blocks) stream[offset++] = check[i];
  }

  // A -1 cell belongs to the data stream; the other cells are fixed function modules.
  const side = 4 * version + 17;
  const fixed = new Int8Array(side * side).fill(-1);
  const put = (matrix, x, y, value) => { matrix[y * side + x] = Number(value); };
  for (let i = 8; i < side - 8; i++) {
    put(fixed, i, 6, i % 2 === 0);
    put(fixed, 6, i, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [side - 4, 3], [3, side - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= side || y >= side) continue;
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      put(fixed, x, y, ring !== 2 && ring !== 4);
    }
  }
  const alignCount = alignmentCount(version);
  if (alignCount) {
    const last = side - 7;
    const spacing = version === 32 ? 26 : 2 * Math.ceil((last - 6) / (2 * (alignCount - 1)));
    const centers = [6];
    for (let i = alignCount - 2; i >= 0; i--) centers.push(last - i * spacing);
    for (const cy of centers) for (const cx of centers) {
      if ((cy === 6 && (cx === 6 || cx === last)) || (cy === last && cx === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        put(fixed, cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }

  const bch = (value, generator, degree, dataBits) => {
    const payload = value << degree;
    let rest = payload;
    for (let i = dataBits - 1; i >= 0; i--) if ((rest >>> (i + degree)) & 1) rest ^= generator << i;
    return payload | rest;
  };
  const writeFormat = (matrix, mask) => {
    // Level M is 00, so the five-bit format payload is just the mask number.
    const bits = bch(mask, 0x537, 10, 5) ^ 0x5412;
    const bit = i => (bits >>> i) & 1;
    for (let i = 0; i < 6; i++) put(matrix, 8, i, bit(i));
    put(matrix, 8, 7, bit(6));
    put(matrix, 8, 8, bit(7));
    put(matrix, 7, 8, bit(8));
    for (let i = 9; i < 15; i++) put(matrix, 14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) put(matrix, side - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) put(matrix, 8, side - 15 + i, bit(i));
  };
  writeFormat(fixed, 0);
  put(fixed, 8, side - 8, 1);
  if (version >= 7) {
    const bits = bch(version, 0x1f25, 12, 6);
    for (let i = 0; i < 18; i++) {
      const x = side - 11 + i % 3, y = Math.floor(i / 3), bit = (bits >>> i) & 1;
      put(fixed, x, y, bit);
      put(fixed, y, x, bit);
    }
  }

  const unmasked = fixed.slice();
  const dataCells = [];
  for (let right = side - 1, up = true; right >= 1; right -= 2, up = !up) {
    if (right === 6) right--; // Skip the timing column.
    for (let row = 0; row < side; row++) {
      const y = up ? side - row - 1 : row;
      for (let x = right; x >= right - 1; x--) {
        const index = y * side + x;
        if (fixed[index] !== -1) continue;
        const i = dataCells.length;
        dataCells.push(index);
        // Any remainder modules beyond the last codeword are zero before masking.
        unmasked[index] = i < stream.length * 8 ? (stream[i >>> 3] >>> (7 - (i & 7))) & 1 : 0;
      }
    }
  }

  const masks = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x, y) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
    (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
    (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
    (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
  ];
  const linePenalty = (matrix, start, step) => {
    const runs = [0]; // Alternate light and dark, starting with a light run.
    let color = 0, score = 0;
    for (let i = 0; i < side; i++) {
      const next = matrix[start + i * step];
      if (next !== color) {
        runs.push(0);
        color = next;
      }
      runs[runs.length - 1]++;
    }
    for (const run of runs) if (run >= 5) score += run - 2;
    if (color) runs.push(0);
    // The light region outside the symbol can complete a finder-like pattern.
    runs[0] += side;
    runs[runs.length - 1] += side;
    for (let i = 1; i + 5 < runs.length; i += 2) {
      const n = runs[i];
      if (runs[i + 1] !== n || runs[i + 2] !== 3 * n || runs[i + 3] !== n || runs[i + 4] !== n) continue;
      if (runs[i - 1] >= 4 * n && runs[i + 5] >= n) score += 40;
      if (runs[i + 5] >= 4 * n && runs[i - 1] >= n) score += 40;
    }
    return score;
  };
  const penalty = matrix => {
    let score = 0, dark = 0;
    for (let y = 0; y < side; y++) {
      score += linePenalty(matrix, y * side, 1) + linePenalty(matrix, y, side);
      for (let x = 0; x < side; x++) {
        const i = y * side + x;
        const cell = matrix[i];
        dark += cell;
        if (x && y && cell === matrix[i - 1] && cell === matrix[i - side] && cell === matrix[i - side - 1]) score += 3;
      }
    }
    return score + 10 * Math.floor(Math.abs(20 * dark - 10 * matrix.length) / matrix.length);
  };
  let matrix, bestScore = Infinity;
  for (let mask = 0; mask < masks.length; mask++) {
    const candidate = unmasked.slice();
    for (const i of dataCells) {
      if (masks[mask](i % side, Math.floor(i / side))) candidate[i] ^= 1;
    }
    writeFormat(candidate, mask);
    const score = penalty(candidate);
    if (score < bestScore) {
      matrix = candidate;
      bestScore = score;
    }
  }

  const quiet = 4;
  const extent = side + 2 * quiet;
  const runs = [];
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side;) {
      if (!matrix[y * side + x]) { x++; continue; }
      const start = x++;
      while (x < side && matrix[y * side + x]) x++;
      const length = x - start;
      runs.push(`M${start + quiet} ${y + quiet}h${length}v1h-${length}z`);
    }
  }
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
  const escape = value => String(value).replace(/[&<>"']/g, ch => entities[ch]);
  return `<svg width="${dimension}" height="${dimension}" viewBox="0 0 ${extent} ${extent}" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg"><rect width="${extent}" height="${extent}" fill="${escape(bg)}"/><path fill="${escape(fg)}" d="${runs.join('')}"/></svg>`;
}
