import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { projectPath, workspaceAsset } from './composition-files.mjs';
import { audioMix, mixPcm } from './composition-quality.mjs';
import { maxDuckWindows } from './composition-ducking.mjs';
import { Invalid } from './domain.mjs';
import { encodeSpectralSamplesAsync } from './spectral-audio.mjs';
import { planAutoSfxFromScenes, synthMoods } from './synth-engine.mjs';

const sampleRate = 16000;

export async function svgStoryAudio(root, film, scenes, { mood, proceduralAudio, embedSpectralAudio, ffmpeg, signal }) {
  const { audio: input = [], duration, fps } = film;
  if (!Array.isArray(input) || input.length > 120)
    throw new Invalid('SVG Story accepts up to 120 placed audio tracks.');
  const sceneVoice = scenes.some(scene => scene.voice || scene.voiceover);
  if (!embedSpectralAudio && (input.length || sceneVoice))
    return { score: { mode: 'disabled', trackCount: input.length } };
  if (!input.length) {
    if (sceneVoice) throw new Invalid('SVG Story needs the resolved narration placements. Read the project timeline before exporting it.');
    if (!proceduralAudio) return { score: { mode: 'silent' } };
    const name = String(mood).toLowerCase();
    const { bpm, chords } = Object.hasOwn(synthMoods, name) ? synthMoods[name] : synthMoods.keynote;
    return { score: {
      mode: 'procedural', mood: name, bpm, chords,
      sfx: planAutoSfxFromScenes(scenes.map(scene => ({ ...scene, transition: scene.link.type })), fps),
    } };
  }
  const tracks = input.map(track => {
    const { src, role, id, start = 0, offset = 0, duration: length = duration - start, gain = 1, duck } = track ?? {};
    if (![start, offset, length, gain].every(Number.isFinite) || start < 0 || offset < 0 || length <= 0 ||
        start + length > duration + 1e-5 || gain < 0 || gain > 4)
      throw new Invalid('SVG Story needs audio clips with valid start, offset, duration and gain.');
    if (duck && (!Array.isArray(duck.windows) || !duck.windows.length || duck.windows.length > maxDuckWindows ||
        ![duck.attack, duck.release, duck.floor, duck.origin].every(Number.isFinite) ||
        duck.attack <= 0 || duck.release <= 0 || duck.floor < 0 || duck.floor > 1 ||
        duck.windows.some(w => !Array.isArray(w) || w.length !== 2 || !w.every(Number.isFinite) || w[0] > w[1])))
      throw new Invalid('SVG Story needs a valid project ducking envelope.');
    return { src: projectPath(src), start, offset, duration: length, gain, ...(role && { role }), ...(id && { id }), ...(duck && { duck }) };
  });
  // The shared mixer passes its filtergraph as a single FFmpeg argument.
  if (Buffer.byteLength(audioMix(tracks)) > 96 * 1024)
    throw new Invalid('SVG Story audio has too many ducking windows to embed in one mix. Simplify the mix or export the regular video.');
  for (const src of new Set(tracks.map(track => track.src))) {
    signal?.throwIfAborted();
    try {
      const path = await workspaceAsset(resolve(root), src);
      if (!(await stat(path)).isFile()) throw new Error('Not a file');
    } catch {
      signal?.throwIfAborted();
      throw new Invalid(`SVG Story cannot read audio asset "${src}". Re-import it, or export without embedded audio.`);
    }
  }
  let pcm;
  try {
    pcm = await mixPcm({ root, tracks, duration, ffmpeg, signal, rate: sampleRate, channels: 2 });
  } catch (error) {
    signal?.throwIfAborted();
    const failure = new Invalid('SVG Story could not mix the placed audio. Check the source files and FFmpeg, or export without embedded audio.');
    failure.cause = error;
    throw failure;
  }
  const samples = Math.ceil(duration * sampleRate);
  const left = new Float32Array(samples), right = new Float32Array(samples);
  let stereo = false;
  // A clip whose trim outlives its input is silent; preserve the full film
  // duration even if FFmpeg produced a short buffer or no audio samples.
  for (let i = 0; i < samples && (i + 1) * 8 <= pcm.length; i++) {
    left[i] = pcm.readFloatLE(i * 8);
    right[i] = pcm.readFloatLE(i * 8 + 4);
    stereo ||= left[i] !== right[i];
  }
  const options = { sampleRate, maxBin: 320, topK: 24, preserveSilence: true };
  const spectral = await encodeSpectralSamplesAsync(left, options, signal);
  if (stereo) spectral.right = await encodeSpectralSamplesAsync(right, options, signal);
  spectral.channels = 2;
  return { score: { mode: 'mix', tracks, sampleRate, channels: 2 }, spectral };
}

// Runs in the exported document. Transport supplies a single AudioContext
// time anchor for both the project mix and the picture.
export function storyAudioTransport(score, spectral, decodeSpectral) {
  let context, analyser, bins, buffer, bus, voices = [];
  function prepare() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio || (score.mode !== 'mix' && score.mode !== 'procedural')) return null;
    if (!context) {
      context = new Audio();
      analyser = context.createAnalyser();
      analyser.fftSize = 64;
      bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.connect(context.destination);
    }
    return context;
  }
  function stop() {
    // Disconnect the output immediately, including anything scheduled in the future.
    bus?.disconnect();
    bus = null;
    for (const voice of voices) {
      try { voice.stop(); } catch {}
      voice.disconnect();
    }
    voices = [];
  }
  function cueMix() {
    if (buffer || !spectral) return;
    const left = decodeSpectral(spectral);
    buffer = context.createBuffer(spectral.channels, left.length, spectral.sr);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(spectral.right ? decodeSpectral(spectral.right) : left, 1);
  }
  function start(when, offset, duration) {
    bus = context.createGain();
    bus.connect(analyser);
    if (buffer) {
      const span = Math.min(duration, buffer.duration) - offset;
      if (span <= 0) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(bus);
      source.start(when, offset, span);
      voices.push(source);
      return;
    }
    if (score.mode !== 'procedural') return;
    // Legacy pads, arpeggio and auto-SFX for projects with no authored mix.
    bus.gain.value = 0.25;
    const notes = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
    const intervals = { '': [0, 4, 7], maj7: [0, 4, 7, 11], add9: [0, 4, 7, 14], m: [0, 3, 7], m7: [0, 3, 7, 10], m9: [0, 3, 7, 10, 14], sus2: [0, 2, 7], sus4: [0, 5, 7] };
    const hz = note => 440 * 2 ** ((note - 69) / 12);
    const envelope = (points, at) => {
      for (let i = 1; i < points.length; i++) {
        const [end, value] = points[i];
        if (at <= end) {
          const [from, previous] = points[i - 1];
          return previous + (value - previous) * (at - from) / (end - from);
        }
      }
      return points.at(-1)[1];
    };
    function tone(at, length, type, pitch, peak, attack, endPitch = pitch) {
      const from = Math.max(offset, at), end = Math.min(duration, at + length);
      if (from >= end) return;
      const st = when + (from - offset), en = when + (end - offset);
      const osc = context.createOscillator(), gain = context.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(pitch * (endPitch / pitch) ** ((from - at) / length), st);
      if (endPitch !== pitch) osc.frequency.exponentialRampToValueAtTime(pitch * (endPitch / pitch) ** ((end - at) / length), en);
      const points = attack ? [[0, 0], [attack, peak], [length, 0]] : [[0, peak], [length, 0]];
      gain.gain.setValueAtTime(envelope(points, from - at), st);
      if (at + attack > from && at + attack < end) gain.gain.linearRampToValueAtTime(peak, when + (at + attack - offset));
      gain.gain.linearRampToValueAtTime(0, en);
      osc.connect(gain); gain.connect(bus);
      osc.start(st); osc.stop(en);
      voices.push(osc);
    }
    const beat = 60 / score.bpm, bar = beat * 4;
    for (let i = Math.max(0, Math.floor((offset - 0.45) / bar)); i * bar < duration; i++) {
      const at = i * bar;
      const chord = /^([A-G][#b]?)(.*)$/.exec(score.chords[i % score.chords.length]);
      const root = 48 + (notes[chord?.[1]] ?? 2);
      const midi = (intervals[chord?.[2]] ?? intervals.m7).map(step => root + step);
      midi.forEach((note, j) => tone(at, bar, j === 0 ? 'triangle' : 'sine', hz(j === 0 ? note - 12 : note), j === 0 ? 0.17 : 0.075, 0.22));
      for (let j = 0; j < 8; j++) tone(at + j * beat / 2, 0.45, 'sine', hz(midi[j % midi.length] + 12), 0.09, 0.01);
    }
    for (const { at, kind } of score.sfx) {
      if (kind === 'impact') tone(at, 0.28, 'sine', 125, 0.34, 0, 38);
      else if (kind === 'click' || kind === 'tick') tone(at, 0.045, 'triangle', kind === 'click' ? 1850 : 1180, 0.22, 0);
      else tone(at, 0.18, 'sine', kind === 'pop' ? 540 : 320, 0.18, 0, kind === 'pop' ? 240 : 720);
    }
  }
  return {
    prepare, stop, cueMix, start,
    spectrum() {
      analyser.getByteFrequencyData(bins);
      return bins;
    },
  };
}
