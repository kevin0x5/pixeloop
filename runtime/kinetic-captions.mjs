import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Invalid } from './domain.mjs';
import { audioInputs, audioMix } from './composition-quality.mjs';

const exec = promisify(execFile);

const PUNCT_ATTACH = /^[，。！？、；：,.!?;:」』”"'）)\]]+$/u;
const PAUSE_PUNCT = /[，。！？、；：,.!?;:]+$/u;
const CJK_CHAR = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u;

// Splits mixed CJK / Latin / numeric captions into readable word/glyph tokens
// while attaching trailing punctuation so no orphan marks float on screen.
export function tokenizeCaption(text) {
  const clean = String(text ?? '').replace(/\s+/gu, ' ').trim();
  if (!clean) return [];
  const raw = clean.match(/[A-Za-z0-9]+(?:['’.-][A-Za-z0-9]+)*[%×+]?|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[^\s]/gu) ?? [];
  const tokens = [];
  for (const part of raw) {
    if (PUNCT_ATTACH.test(part) && tokens.length) {
      tokens[tokens.length - 1] += part;
    } else {
      tokens.push(part);
    }
  }
  return tokens;
}

function tokenWeight(token) {
  const core = token.replace(PAUSE_PUNCT, '');
  const hasPause = PAUSE_PUNCT.test(token);
  const base = CJK_CHAR.test(core)
    ? Math.max(1, Array.from(core).length * 1.15)
    : Math.max(1, Math.sqrt(Math.max(1, core.length)) * 1.35);
  return base + (hasPause ? 0.65 : 0);
}

// Computes deterministic millisecond word timings for a single caption cue,
// optionally guided by a normalized audio energy envelope (bins over [start..end]).
export function alignWordsForCue({ start, end, text, emphasis = [], audioEnergy = null }) {
  const tokens = tokenizeCaption(text);
  const s = Number(start) || 0;
  const e = Math.max(s + 0.1, Number(end) || s + 1);
  if (!tokens.length) return [];
  const totalDur = e - s;
  const emphasizeSet = new Set((emphasis ?? []).map(w => String(w).toLowerCase()));

  // Trim leading/trailing silence within the cue window when an energy envelope is supplied.
  let speechStart = s;
  let speechEnd = e;
  if (Array.isArray(audioEnergy) && audioEnergy.length >= 8) {
    const threshold = 0.08;
    const firstActive = audioEnergy.findIndex(v => v >= threshold);
    let lastActive = audioEnergy.length - 1;
    while (lastActive > 0 && audioEnergy[lastActive] < threshold) lastActive--;
    if (firstActive >= 0 && lastActive > firstActive) {
      const lead = (firstActive / audioEnergy.length) * totalDur;
      const tail = ((audioEnergy.length - 1 - lastActive) / audioEnergy.length) * totalDur;
      if (lead < totalDur * 0.35) speechStart = s + lead;
      if (tail < totalDur * 0.35) speechEnd = Math.max(speechStart + 0.15, e - tail);
    }
  }

  const weights = tokens.map(tokenWeight);
  const sumW = weights.reduce((a, b) => a + b, 0) || 1;
  const activeDur = speechEnd - speechStart;
  let cursor = speechStart;
  return tokens.map((word, index) => {
    const dur = (weights[index] / sumW) * activeDur;
    const wStart = Number(cursor.toFixed(3));
    const wEnd = index === tokens.length - 1 ? Number(speechEnd.toFixed(3)) : Number((cursor + dur).toFixed(3));
    cursor += dur;
    const stripped = word.replace(PAUSE_PUNCT, '').toLowerCase();
    const emphasize = emphasizeSet.has(stripped) || emphasizeSet.has(word.toLowerCase()) ||
      /^\d+(?:\.\d+)?[%×xX+kmKM]?$/.test(stripped);
    return { index, word, start: wStart, end: Math.max(wStart + 0.03, wEnd), emphasize };
  });
}

async function extractCueEnvelopes({ root, film, cues, ffmpeg, signal }) {
  if (!film.audio?.length || !ffmpeg || !cues.length) return new Map();
  const sampleRate = 4000;
  const sources = audioInputs(root, film.audio);
  const filter = audioMix(film.audio, 0);
  const { stdout } = await exec(ffmpeg, [
    '-nostdin', '-v', 'error', ...sources,
    '-filter_complex', `${filter};[a]aresample=${sampleRate},pan=mono|c0=0.5*c0+0.5*c1[m]`,
    '-map', '[m]', '-t', String(film.duration), '-f', 's16le', 'pipe:1',
  ], { signal, encoding: 'buffer', maxBuffer: Math.ceil(film.duration * sampleRate * 2) + 65536, timeout: 25_000 });

  const totalSamples = Math.floor(stdout.length / 2);
  if (!totalSamples) return new Map();
  const map = new Map();
  const binsPerCue = 24;
  for (const [idx, cue] of cues.entries()) {
    const startSample = Math.max(0, Math.floor(cue.start * sampleRate));
    const endSample = Math.min(totalSamples, Math.ceil(cue.end * sampleRate));
    if (endSample - startSample < binsPerCue) continue;
    const env = [];
    let peak = 0;
    for (let b = 0; b < binsPerCue; b++) {
      const a = startSample + Math.floor((b * (endSample - startSample)) / binsPerCue);
      const z = startSample + Math.floor(((b + 1) * (endSample - startSample)) / binsPerCue);
      let max = 0;
      for (let i = a; i < z; i++) {
        const v = Math.abs(stdout.readInt16LE(i * 2)) / 32768;
        if (v > max) max = v;
      }
      env.push(max);
      if (max > peak) peak = max;
    }
    if (peak > 0.01) map.set(idx, env.map(v => Number((v / peak).toFixed(3))));
  }
  return map;
}

export const kineticCaptionStyles = Object.freeze(['karaoke', 'pop', 'wipe', 'highlight']);

export async function alignKineticCaptions({ root, film, cues, style = 'karaoke', emphasis = [], ffmpeg, signal }) {
  if (!kineticCaptionStyles.includes(style)) {
    throw new Invalid(`字幕动效样式仅支持：${kineticCaptionStyles.join(' / ')}。`);
  }
  const sourceCues = Array.isArray(cues) && cues.length
    ? cues
    : (film.captionChecks?.cues?.length
      ? film.captionChecks.cues
      : (film.scenePlan?.scenes ?? []).map(scene => ({
        start: Number((scene.startFrame / film.fps).toFixed(3)),
        end: Number((scene.endFrame / film.fps).toFixed(3)),
        text: scene.title || scene.lines?.[0] || '',
      })).filter(c => c.text));
  if (!sourceCues.length) {
    return { style, alignedWithAudio: false, cueCount: 0, wordCount: 0, cues: [] };
  }
  let envelopes = new Map();
  try {
    envelopes = await extractCueEnvelopes({ root, film, cues: sourceCues, ffmpeg, signal });
  } catch {
    envelopes = new Map();
  }
  const aligned = sourceCues.map((cue, idx) => ({
    index: idx,
    start: Number(cue.start),
    end: Number(cue.end),
    text: String(cue.text ?? '').trim(),
    words: alignWordsForCue({
      start: cue.start,
      end: cue.end,
      text: cue.text,
      emphasis: cue.emphasis ?? emphasis,
      audioEnergy: envelopes.get(idx) ?? null,
    }),
  }));
  return {
    style,
    alignedWithAudio: envelopes.size > 0,
    cueCount: aligned.length,
    wordCount: aligned.reduce((sum, c) => sum + c.words.length, 0),
    cues: aligned,
  };
}
