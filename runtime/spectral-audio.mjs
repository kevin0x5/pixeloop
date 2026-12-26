import { execFile } from 'node:child_process';
import { setImmediate } from 'node:timers/promises';
import { promisify } from 'node:util';

const exec = promisify(execFile);

// Pure zero-dependency Windowed Discrete Cosine Transform (DCT-II) pure-code audio codec.
// Encodes speech, sound effects, or music into compact, human-readable quantized cosine
// coefficients + residual noise energy, and reconstructs them via 50% sine-window overlap-add.
const DEFAULT_SR = 16000;
const DEFAULT_WIN = 512; // 32 ms at 16 kHz
const DEFAULT_HOP = 256; // 16 ms hop (50% overlap -> Princen-Bradley perfect reconstruction with sine window)

function buildCosTable(N, maxBin) {
  const table = new Float32Array(maxBin * N);
  const scale = Math.sqrt(2 / N);
  for (let k = 0; k < maxBin; k++) {
    const ck = k === 0 ? Math.sqrt(1 / N) : scale;
    const rowOff = k * N;
    for (let n = 0; n < N; n++) {
      table[rowOff + n] = ck * Math.cos((Math.PI * (n + 0.5) * k) / N);
    }
  }
  return table;
}

function buildSineWindow(N) {
  const win = new Float32Array(N);
  for (let n = 0; n < N; n++) win[n] = Math.sin((Math.PI * (n + 0.5)) / N);
  return win;
}

function* spectralFrames(samples, N, H, head, maxBin, topK) {
  if (head && !samples.some(value => value !== 0)) return;
  const binsLimit = Math.min(N, maxBin);
  const cosTable = buildCosTable(N, binsLimit);
  const win = buildSineWindow(N);
  const totalSamples = samples.length;
  const numFrames = head
    ? Math.ceil(totalSamples / H) + 1
    : Math.max(1, Math.ceil(Math.max(0, totalSamples - N) / H) + 1);
  const coeffs = new Float32Array(binsLimit);
  const windowed = new Float32Array(N);

  for (let f = 0; f < numFrames; f++) {
    const start = f * H - head;
    let frameEnergy = 0;
    for (let n = 0; n < N; n++) {
      const i = start + n;
      const s = i >= 0 && i < totalSamples ? samples[i] : 0;
      const w = s * win[n];
      windowed[n] = w;
      frameEnergy += w * w;
    }
    if (frameEnergy < 1e-8) {
      yield { g: -60, n: 0, b: [] };
      continue;
    }

    let peak = 1e-6;
    for (let k = 0; k < binsLimit; k++) {
      const rowOff = k * N;
      let sum = 0;
      for (let n = 0; n < N; n++) sum += windowed[n] * cosTable[rowOff + n];
      coeffs[k] = sum;
      const a = Math.abs(sum);
      if (a > peak) peak = a;
    }

    // Select top-K dominant cosine bins by magnitude
    const indices = Array.from({ length: binsLimit }, (_, k) => k);
    indices.sort((a, b) => Math.abs(coeffs[b]) - Math.abs(coeffs[a]));
    const picked = indices.slice(0, topK);
    let keptEnergy = 0;
    const quantized = [];
    for (const k of picked) {
      const q = Math.round((coeffs[k] / peak) * 63);
      if (q === 0) continue;
      const recon = (q / 63) * peak;
      keptEnergy += recon * recon;
      quantized.push(k, q);
    }
    const residual = Math.max(0, frameEnergy - keptEnergy);
    const noiseRms = Math.sqrt(residual / N);
    const gainDb = Number((20 * Math.log10(peak)).toFixed(1));
    const noiseLevel = Math.min(99, Math.round(noiseRms * 400));
    yield { g: gainDb, n: noiseLevel, b: quantized };
  }
}

function encoding(samples, {
  sampleRate = DEFAULT_SR, windowSize = DEFAULT_WIN, hopSize = DEFAULT_HOP, maxBin = 192, topK = 22, preserveSilence = false,
} = {}) {
  // Half-window padding gives the endpoints of a finite mix the same overlap
  // as interior samples. Record exact zeros so sparse DCT can't ring into gaps.
  const head = preserveSilence ? hopSize : 0;
  const spec = {
    codec: 'pixeloop-dct-v1',
    sr: sampleRate,
    win: windowSize,
    hop: hopSize,
    samples: samples.length,
    ...(head && { head }),
    frames: [],
  };
  if (preserveSilence && samples.some(value => value !== 0)) {
    const zeros = Buffer.alloc(Math.ceil(samples.length / 8));
    let hasZeros = false;
    for (let i = 0; i < samples.length; i++) {
      if (samples[i] !== 0) continue;
      zeros[i >>> 3] |= 1 << (i & 7);
      hasZeros = true;
    }
    if (hasZeros) spec.zeros = zeros.toString('base64');
  }
  return { spec, frames: spectralFrames(samples, windowSize, hopSize, head, maxBin, topK) };
}

export function encodeSpectralSamples(samples, options) {
  const { spec, frames } = encoding(samples, options);
  for (const frame of frames) spec.frames.push(frame);
  return spec;
}

export async function encodeSpectralSamplesAsync(samples, options, signal) {
  signal?.throwIfAborted();
  const { spec, frames } = encoding(samples, options);
  for (const frame of frames) {
    spec.frames.push(frame);
    if (spec.frames.length % 64 === 0) await setImmediate(undefined, { signal });
  }
  signal?.throwIfAborted();
  return spec;
}

export function decodeSpectralSamples(spec) {
  const N = spec.win || DEFAULT_WIN;
  const H = spec.hop || DEFAULT_HOP;
  const frames = spec.frames || [];
  const totalSamples = spec.samples ?? (frames.length * H + N);
  const head = spec.head || 0;
  const out = new Float32Array(totalSamples);
  if (!frames.some(fr => fr.b?.length || fr.n)) return out;
  const win = buildSineWindow(N);
  const table = buildCosTable(N, N);
  // Pre-window the basis once. The browser decodes whole projects at play,
  // without doing a cosine evaluation per coefficient per output sample.
  for (let i = 0; i < table.length; i++) table[i] *= win[i % N];
  let seed = 1337;
  const rand = () => { seed = (Math.imul(1664525, seed) + 1013904223) >>> 0; return (seed / 0xffffffff) * 2 - 1; };

  for (let f = 0; f < frames.length; f++) {
    const fr = frames[f];
    const start = f * H - head;
    const from = Math.max(0, -start);
    const to = Math.min(N, totalSamples - start);
    const bins = fr.b || [];
    if (!bins.length && !fr.n) continue;
    const db = Number(fr.g ?? -60);
    const peak = Math.pow(10, (Number.isFinite(db) ? db : -60) / 20);
    const noiseAmp = (Number(fr.n) || 0) / 400;
    for (let i = 0; i < bins.length; i += 2) {
      const row = bins[i] * N;
      const val = (bins[i + 1] / 63) * peak;
      for (let n = from; n < to; n++) out[start + n] += val * table[row + n];
    }
    if (noiseAmp > 0.002) {
      let lp = 0;
      for (let n = 0; n < to; n++) {
        lp = lp * 0.65 + rand() * 0.35;
        if (n >= from) out[start + n] += lp * noiseAmp * 0.35 * win[n];
      }
    }
  }
  if (spec.zeros) {
    const zeros = atob(spec.zeros);
    for (let i = 0; i < totalSamples; i++) {
      if (zeros.charCodeAt(i >>> 3) & (1 << (i & 7))) out[i] = 0;
    }
  }
  return out;
}

// Serialize this exact decoder, including its basis and defaults, for offline SVGs.
export function spectralDecoderSource() {
  return `(()=>{const DEFAULT_WIN=${DEFAULT_WIN},DEFAULT_HOP=${DEFAULT_HOP};
    ${buildCosTable.toString()}
    ${buildSineWindow.toString()}
    return ${decodeSpectralSamples.toString()};
  })()`;
}

export async function encodeAudioFileToSpectralCode({ ffmpeg = 'ffmpeg', input, maxSeconds = 12, topK = 20, signal }) {
  const { stdout } = await exec(ffmpeg, [
    '-nostdin', '-v', 'error', '-i', input, '-vn',
    '-ac', '1', '-ar', String(DEFAULT_SR),
    '-t', String(maxSeconds),
    '-f', 'f32le', 'pipe:1',
  ], { signal, encoding: 'buffer', maxBuffer: maxSeconds * DEFAULT_SR * 4 + 65536, timeout: 25_000 });
  const floats = new Float32Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.byteLength / 4));
  return encodeSpectralSamplesAsync(floats, { sampleRate: DEFAULT_SR, topK }, signal);
}
