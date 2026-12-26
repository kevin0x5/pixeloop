import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { audioInputs, audioMix } from './composition-quality.mjs';

const exec = promisify(execFile);

// Decodes the project's placed audio mix via FFmpeg at 8 kHz mono and reduces
// it into normalized amplitude peaks [0..1] for timeline waveform rendering.
export async function computeWaveform({ root, film, ffmpeg, bins = 160, signal }) {
  const count = Math.max(24, Math.min(400, Number(bins) || 160));
  if (!film.audio?.length) {
    return { duration: film.duration, hasAudio: false, bins: count, peaks: new Array(count).fill(0) };
  }
  const sampleRate = 8000;
  const sources = audioInputs(root, film.audio);
  const filter = audioMix(film.audio, 0);
  const { stdout } = await exec(ffmpeg, [
    '-nostdin', '-v', 'error', ...sources,
    '-filter_complex', `${filter};[a]aresample=${sampleRate},pan=mono|c0=0.5*c0+0.5*c1[m]`,
    '-map', '[m]', '-t', String(film.duration), '-f', 's16le', 'pipe:1',
  ], { signal, encoding: 'buffer', maxBuffer: Math.ceil(film.duration * sampleRate * 2) + 65536, timeout: 30_000 });

  const totalSamples = Math.floor(stdout.length / 2);
  if (!totalSamples) {
    return { duration: film.duration, hasAudio: false, bins: count, peaks: new Array(count).fill(0) };
  }
  const raw = new Float32Array(count);
  let maxAmp = 0;
  for (let b = 0; b < count; b++) {
    const start = Math.floor((b * totalSamples) / count);
    const end = Math.max(start + 1, Math.floor(((b + 1) * totalSamples) / count));
    let peak = 0;
    for (let i = start; i < end && i < totalSamples; i++) {
      const v = Math.abs(stdout.readInt16LE(i * 2)) / 32768;
      if (v > peak) peak = v;
    }
    raw[b] = peak;
    if (peak > maxAmp) maxAmp = peak;
  }
  const scale = maxAmp > 0.01 ? 1 / maxAmp : 1;
  const peaks = Array.from(raw, v => Number(Math.min(1, v * scale).toFixed(3)));
  return { duration: film.duration, hasAudio: maxAmp > 0.002, bins: count, peakLevel: Number(maxAmp.toFixed(3)), peaks };
}

// Extracts a compact horizontal thumbnail filmstrip (single tiled JPEG) from a
// verified MP4 for instant NLE-style timeline scrubbing without live frame decode lag.
export async function generateFilmstrip({ videoSource, duration, ffmpeg, count = 12, thumbWidth = 160, signal }) {
  const frames = Math.max(4, Math.min(24, Number(count) || 12));
  const width = Math.max(80, Math.min(240, Number(thumbWidth) || 160));
  const rate = (frames + 0.5) / Math.max(0.5, Number(duration) || 1);
  const { stdout } = await exec(ffmpeg, [
    '-nostdin', '-v', 'error', '-i', videoSource,
    '-vf', `fps=${rate.toFixed(4)},scale=${width}:-2,tile=${frames}x1`,
    '-frames:v', '1', '-q:v', '6', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1',
  ], { signal, encoding: 'buffer', maxBuffer: 4 * 1024 * 1024, timeout: 20_000 });
  if (!stdout.length) throw new Error('未能从视频生成胶片缩略图条带。');
  return { count: frames, thumbWidth: width, mime: 'image/jpeg', bytes: stdout };
}
