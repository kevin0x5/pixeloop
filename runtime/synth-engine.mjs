import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Invalid } from './domain.mjs';
import { projectPath, workspaceAsset } from './composition-files.mjs';
import { audioMix, mixPcm } from './composition-quality.mjs';
import { maxDuckWindows } from './composition-ducking.mjs';
import { demoSounds } from './studio-demo.mjs';
import { mixAction } from './studio-foley.mjs';
import { resolvePassages } from './studio-passages.mjs';
import { soundtrackIntent, selectEffects, performanceIntent } from './studio-intent.mjs';
import { musicBrief, musicalDirection } from './studio-music-brief.mjs';
import { scoreHarmony } from './studio-composer.mjs';
import { arrangeStudio } from './studio-arrangement.mjs';
import { operationCheckpoints } from './composition-operation.mjs';
import { studioMidi } from './studio-midi.mjs';
import { renderStudioPcm } from './studio-pcm.mjs';

const exec = promisify(execFile);

const NOTE_OFFSETS = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const CHORD_INTERVALS = {
  '': [0, 4, 7],
  maj7: [0, 4, 7, 11],
  add9: [0, 4, 7, 14],
  m: [0, 3, 7],
  m7: [0, 3, 7, 10],
  m9: [0, 3, 7, 10, 14],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
};

export function parseChordSymbol(symbol, baseOctave = 3) {
  const m = /^([A-G][#b]?)(maj7|add9|m9|m7|m|sus2|sus4)?$/.exec(String(symbol ?? '').trim());
  if (!m) return { bass: 38, notes: [50, 57, 60, 64, 69] };
  const root = NOTE_OFFSETS[m[1]] ?? 2;
  const quality = m[2] ?? '';
  const midiRoot = (baseOctave + 1) * 12 + root;
  const intervals = CHORD_INTERVALS[quality] ?? CHORD_INTERVALS[''];
  return {
    bass: midiRoot - 12,
    notes: intervals.map(iv => midiRoot + iv),
  };
}

export const synthMoods = Object.freeze({
  keynote: { label: '发布会深蓝质感', bpm: 120, chords: ['Dm9', 'Bbmaj7', 'Fmaj7', 'Cadd9'], padGain: 0.046, arpGain: 0.095, kickGain: 0.24, hatGain: 0.032, sidechain: 0.34, brightness: 6400 },
  cyber: { label: '赛博脉冲合成器', bpm: 128, chords: ['Am7', 'Fmaj7', 'Cadd9', 'G'], padGain: 0.048, arpGain: 0.118, kickGain: 0.29, hatGain: 0.044, sidechain: 0.42, brightness: 7800 },
  cinematic: { label: '电影氛围弦乐', bpm: 92, chords: ['Cm9', 'Abmaj7', 'Ebmaj7', 'Bbsus2'], padGain: 0.064, arpGain: 0.068, kickGain: 0.15, hatGain: 0.0, sidechain: 0.18, brightness: 5200 },
  lofi: { label: '温暖 Lo-Fi 电钢', bpm: 88, chords: ['Fmaj7', 'Em7', 'Dm9', 'Cmaj7'], padGain: 0.048, arpGain: 0.105, kickGain: 0.21, hatGain: 0.024, sidechain: 0.22, brightness: 3900 },
  minimal: { label: '极简玻璃马林巴', bpm: 112, chords: ['Em9', 'Cmaj7', 'Gadd9', 'Dsus2'], padGain: 0.034, arpGain: 0.112, kickGain: 0.17, hatGain: 0.018, sidechain: 0.18, brightness: 6800 },
  ambient: { label: '深空漂浮氛围', bpm: 72, chords: ['Dsus2', 'Bbmaj7', 'Fsus2', 'Cadd9'], padGain: 0.068, arpGain: 0.055, kickGain: 0.0, hatGain: 0.0, sidechain: 0.0, brightness: 4600 },
  luxury: { label: '奢华黑金钢琴弦乐', bpm: 84, chords: ['Fm9', 'Dbmaj7', 'Abmaj7', 'Ebadd9'], padGain: 0.062, arpGain: 0.092, kickGain: 0.12, hatGain: 0.014, sidechain: 0.14, brightness: 5400 },
  tech: { label: '现代科技精密脉冲', bpm: 124, chords: ['Em7', 'Cmaj7', 'Gadd9', 'D'], padGain: 0.042, arpGain: 0.112, kickGain: 0.25, hatGain: 0.038, sidechain: 0.36, brightness: 7400 },
  upbeat: { label: '轻快商业产品节奏', bpm: 118, chords: ['Cmaj7', 'Gadd9', 'Am7', 'Fmaj7'], padGain: 0.044, arpGain: 0.115, kickGain: 0.24, hatGain: 0.036, sidechain: 0.30, brightness: 7000 },
  dramatic: { label: '史诗预告低音张力', bpm: 96, chords: ['Dm', 'Bbmaj7', 'Gm7', 'Asus4'], padGain: 0.068, arpGain: 0.072, kickGain: 0.30, hatGain: 0.020, sidechain: 0.38, brightness: 5800 },
});

const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);

// Synthesizes crisp studio SFX events directly into stereo PCM buffers (L, R).
// Supported kinds: 'knock' | 'droplet' | 'pour' | 'whoosh' | 'pop' | 'click' | 'riser' | 'impact' | 'tick' | 'chime' | 'resolve'
function mixSfxEvent({ L, R, N, sampleRate, duration, cue, rand }) {
  const at = Number(cue?.at ?? cue?.time ?? 0);
  if (!Number.isFinite(at) || at < 0 || at >= duration) return;
  const kind = String(cue?.kind ?? 'chime').toLowerCase();
  const level = Math.max(0.05, Math.min(1, Number(cue?.level ?? 0.38)));

  if (mixAction({ L, R, N, sampleRate, cue, level })) return;

  if (kind === 'whoosh') {
    const dur = Math.max(0.18, Math.min(0.9, Number(cue?.duration ?? 0.42)));
    const w0 = Math.max(0, Math.floor((at - dur * 0.45) * sampleRate));
    const w1 = Math.min(N, Math.floor((at + dur * 0.55) * sampleRate));
    let lp = 0, hp = 0;
    for (let i = w0; i < w1; i++) {
      const u = (i - w0) / Math.max(1, w1 - w0);
      const env = Math.sin(Math.PI * u) * Math.sin(Math.PI * u) * level * 0.24;
      const noise = rand();
      const cutoff = 0.04 + 0.32 * Math.sin(Math.PI * u);
      lp += cutoff * (noise - lp);
      hp = lp - hp * 0.65;
      const pan = (u - 0.5) * 0.7;
      L[i] += hp * env * (1 - pan * 0.35);
      R[i] += hp * env * (1 + pan * 0.35);
    }
    return;
  }
  if (kind === 'droplet' || kind === 'pour') {
    const pouring=kind==='pour';
    const start=Math.round(at*sampleRate);
    const span=pouring?Math.max(.08,Math.min(8,cue.duration??.8)):.205;
    const end=Math.min(N,start+Math.round(span*sampleRate));
    const tone=pouring?840:530+rand()*107;
    let low=0,high=0,phase=0;
    for(let i=start;i<end;i++){
      const t=(i-start)/sampleRate;
      low+=.13*(rand()-low);high+=.017*(low-high);
      const envelope=Math.min(1,t/.0015,(end-i)/(.012*sampleRate));
      phase+=2*Math.PI*tone*(1+.93*(1-Math.exp(-34*t)))/sampleRate;
      const splash=pouring?(low-high)*(.7+.16*Math.sin(27*t)+.14*Math.sin(41*t))*Math.min(1,(span-t)/.12):
        Math.sin(phase)*Math.exp(-28*t)*.36+(low-high)*Math.exp(-70*t)*.9+
          Math.sin(2*Math.PI*2410*t)*Math.exp(-18*t)*.045;
      const sample=level*envelope*splash;
      L[i]+=sample*.95;R[i]+=sample;
    }
    return;
  }
  if (kind === 'pop') {
    const c0 = Math.floor(at * sampleRate);
    const c1 = Math.min(N, Math.floor((at + 0.14) * sampleRate));
    for (let i = c0; i < c1; i++) {
      const dt = (i - c0) / sampleRate;
      const hz = 240 + 480 * Math.exp(-dt * 28);
      const env = Math.min(1, dt / 0.003) * Math.exp(-dt * 32);
      const v = Math.sin(2 * Math.PI * hz * dt) * env * level * 0.36;
      L[i] += v; R[i] += v;
    }
    return;
  }
  if (kind === 'click') {
    const c0 = Math.floor(at * sampleRate);
    const c1 = Math.min(N, Math.floor((at + 0.045) * sampleRate));
    for (let i = c0; i < c1; i++) {
      const dt = (i - c0) / sampleRate;
      const env = Math.min(1, dt / 0.001) * Math.exp(-dt * 115);
      const v = (Math.sin(2 * Math.PI * 1950 * dt) * 0.6 + Math.sin(2 * Math.PI * 4100 * dt) * 0.25 + rand() * 0.15) * env * level * 0.42;
      L[i] += v; R[i] += v;
    }
    return;
  }
  if (kind === 'knock') {
    // A short broadband attack excites inharmonic modes of a hard shell.
    const start=Math.round(at*sampleRate),end=Math.min(N,start+Math.ceil(.19*sampleRate));
    const omega=2*Math.PI*midiHz(cue.pitch??76);
    let last=0;
    for(let i=start;i<end;i++){
      const t=(i-start)/sampleRate,p=omega*t,noise=rand();
      const attack=(noise-last)*.31*Math.exp(-630*t);
      last=noise;
      const ring=Math.sin(p)*.44*Math.exp(-42*t)+Math.sin(2.74*p)*.24*Math.exp(-80*t)+Math.sin(4.33*p)*.15*Math.exp(-123*t);
      const v=level*(attack+ring)*Math.min(1,t*5200);
      L[i]+=v;R[i]+=v;
    }
    return;
  }
  if (kind === 'tick') {
    const c0 = Math.floor(at * sampleRate);
    const c1 = Math.min(N, Math.floor((at + 0.06) * sampleRate));
    for (let i = c0; i < c1; i++) {
      const dt = (i - c0) / sampleRate;
      const env = Math.min(1, dt / 0.0015) * Math.exp(-dt * 75);
      const v = Math.sin(2 * Math.PI * 1180 * dt) * env * level * 0.28;
      L[i] += v * 0.96; R[i] += v * 1.04;
    }
    return;
  }
  if (kind === 'impact') {
    const c0 = Math.floor(at * sampleRate);
    const c1 = Math.min(N, Math.floor((at + 0.65) * sampleRate));
    let lp = 0;
    for (let i = c0; i < c1; i++) {
      const dt = (i - c0) / sampleRate;
      const phase = 38 * dt + 88 * (1 - Math.exp(-18 * dt)) / 18;
      const sub = Math.sin(2 * Math.PI * phase) * Math.min(1, dt / 0.004) * Math.exp(-dt * 5.2);
      lp = lp * 0.78 + rand() * 0.22;
      const punch = lp * Math.exp(-dt * 28) * 0.35;
      const v = (sub * 0.75 + punch) * level * 0.48;
      L[i] += v; R[i] += v;
    }
    return;
  }
  if (kind === 'riser') {
    const dur = Math.max(0.35, Math.min(2.0, Number(cue?.duration ?? 0.95)));
    const w0 = Math.max(0, Math.floor((at - dur) * sampleRate));
    const w1 = Math.min(N, Math.floor(at * sampleRate));
    let lp = 0;
    for (let i = w0; i < w1; i++) {
      const u = (i - w0) / Math.max(1, w1 - w0);
      const env = u * u * level * 0.22;
      const hz = 180 + 1100 * u * u;
      lp += (0.04 + 0.35 * u) * (rand() - lp);
      const v = (Math.sin(2 * Math.PI * hz * ((i - w0) / sampleRate)) * 0.45 + lp * 0.55) * env;
      L[i] += v * (0.9 + 0.1 * u); R[i] += v * (1.1 - 0.1 * u);
    }
    return;
  }
  if (kind === 'shimmer') {
    const c0 = Math.floor(at * sampleRate);
    const c1 = Math.min(N, Math.floor((at + 1.1) * sampleRate));
    const freqs = [1046.5, 1318.5, 1568.0, 2093.0];
    for (let i = c0; i < c1; i++) {
      const dt = (i - c0) / sampleRate;
      const env = Math.min(1, dt / 0.03) * Math.exp(-dt * 2.8);
      let sL = 0, sR = 0;
      for (let k = 0; k < freqs.length; k++) {
        const f = freqs[k];
        sL += Math.sin(2 * Math.PI * (f * 0.999) * dt + k * 0.6);
        sR += Math.sin(2 * Math.PI * (f * 1.001) * dt + k * 0.9);
      }
      L[i] += sL * env * level * 0.09;
      R[i] += sR * env * level * 0.09;
    }
    return;
  }
  if (kind === 'bassdrop') {
    const c0 = Math.floor(at * sampleRate);
    const c1 = Math.min(N, Math.floor((at + 1.25) * sampleRate));
    for (let i = c0; i < c1; i++) {
      const dt = (i - c0) / sampleRate;
      const phase = 28 * dt + 68 * (1 - Math.exp(-3.5 * dt)) / 3.5;
      const env = Math.min(1, dt / 0.008) * Math.exp(-dt * 2.1);
      const v = (Math.sin(2 * Math.PI * phase) * 0.85 + Math.sin(4 * Math.PI * phase) * 0.15) * env * level * 0.48;
      L[i] += v; R[i] += v;
    }
    return;
  }
  if (kind === 'swoosh-down') {
    const dur = Math.max(0.22, Math.min(1.0, Number(cue?.duration ?? 0.45)));
    const w0 = Math.max(0, Math.floor(at * sampleRate));
    const w1 = Math.min(N, Math.floor((at + dur) * sampleRate));
    let lp = 0;
    for (let i = w0; i < w1; i++) {
      const u = (i - w0) / Math.max(1, w1 - w0);
      const env = Math.sin(Math.PI * u) * (1 - u * 0.4) * level * 0.24;
      lp += (0.34 - 0.28 * u) * (rand() - lp);
      L[i] += lp * env * (1.1 - 0.2 * u);
      R[i] += lp * env * (0.9 + 0.2 * u);
    }
    return;
  }
  const pitch = Number(cue?.pitch ?? (kind === 'resolve' ? 72 : 76));
  const notes = kind === 'resolve' ? [pitch, pitch + 7, pitch + 12] : [pitch, pitch + 7];
  for (const m of notes) {
    const hz = midiHz(m);
    const c0 = Math.floor(at * sampleRate);
    const c1 = Math.min(N, Math.floor((at + 1.4) * sampleRate));
    for (let i = c0; i < c1; i++) {
      const dt = (i - c0) / sampleRate;
      const env = Math.min(1, dt / 0.008) * Math.exp(-dt * 2.6);
      const v = (Math.sin(2 * Math.PI * hz * dt) + 0.18 * Math.sin(4 * Math.PI * hz * dt) * Math.exp(-dt * 6)) * env * level * 0.24;
      L[i] += v * 0.96; R[i] += v * 1.04;
    }
  }
}

// The last active pose is also the first frame of an explicit reading hold.
export function motionCueFrame(scene,anchor){
  if (anchor === 'press' || anchor === 'result') {
    if (scene?.layout !== 'operation' || !scene.operation || !Number.isInteger(scene.frames) ||
        ['before','after'].includes(scene.operation.phase)) return;
    return operationCheckpoints(scene.frames, scene.operation.phase)[anchor];
  }
  const fraction=scene?.cadence?.[anchor];
  if(!['peak','end'].includes(anchor)||!Number.isFinite(fraction)||fraction<0||fraction>1||
      !Number.isInteger(scene.frames))return;
  return Math.round(fraction*(scene.frames-Math.max(1,scene.holdFrames??0)));
}

// The same landmark is used for inspection, rendering and later retiming.
export function operationSounds(scene, startFrame, fps) {
  const press = motionCueFrame(scene, 'press'), result = motionCueFrame(scene, 'result');
  if (press === undefined) return [];
  const region = scene.operation.region;
  const pan = region && Number.isFinite(region.x + region.width) ?
    Math.max(-.75, Math.min(.75, (region.x + region.width / 2 - .5) * 1.5)) : 0;
  const cue = (offset, kind, semantic, level, pan) => ({
    at: (startFrame + offset) / fps, kind, semantic, motionAnchor: semantic, level, pan,
  });
  const cues = [cue(press, 'click', 'press', .42, pan)];
  // A very fast tap and its visual response read as one event.
  if ((result - press) / fps >= .12) cues.push(cue(result, 'chime', 'result', .27, 0));
  return cues;
}

export function planAutoSfxFromScenes(scenes = [], fps = 30) {
  const events = [];
  let cursor = 0;
  for (let i = 0; i < scenes.length && events.length < 512; i++) {
    const s = scenes[i];
    cursor = s.startFrame ?? cursor;
    const startSec = cursor / fps;
    const durSec = (s.frames ?? fps * (s.duration ?? 3)) / fps;
    const actions = demoSounds(s, cursor, fps);
    if (s.layout === 'operation') {
      const frames = s.frames ?? Math.round(durSec * fps);
      events.push(...operationSounds({ ...s, frames }, cursor, fps));
    } else if (i > 0) {
      const tr = s.transition ?? s.link?.type ?? 'blend';
      if (s.layout === 'screencast' || s.layout === 'chart') {
        if (!actions.some(a => a.at - startSec < .30) && !s.chart?.transitionFrames)
          events.push({ at: startSec, semantic: 'handoff', kind: 'tick', level: .17 });
      } else events.push({ at: startSec, kind: tr === 'cut' ? 'impact' : 'whoosh', level: tr === 'cut' ? .34 : .42 });
    } else if (['title', 'adhook', 'stage3d'].includes(s.layout)) {
      const peak=motionCueFrame(s,'peak');
      events.push({ at: peak===undefined ? Number((startSec + 0.06).toFixed(3)) : (cursor+peak)/fps,
        ...(peak!==undefined&&{motionAnchor:'peak'}),kind:'impact',level:.36 });
    }
    if (['adoffer', 'adproof', 'adcta'].includes(s.layout)) {
      events.push({ at: Number((startSec + 0.18).toFixed(3)), kind: 'pop', level: 0.4 });
    }
    if (s.layout === 'iso3d') {
      const n = Math.min(4, (s.iso3d?.items?.length ?? 3));
      for (let k = 0; k < n; k++) {
        const local = .25 + k * .16;
        if (local < durSec) events.push({ at: Number((startSec + local).toFixed(3)), kind: 'tick', level: .32 });
      }
    }
    events.push(...actions);
    cursor += durSec * fps;
  }
  return events.slice(0, 512);
}

function studioRequest({ performance, brief, music, take, rules, duration = 16, sampleRate = 48000, seed = 2026, mood, chords, bpm,
  scenes = [], fps = 30, brandName = '', cues, pictureCues, motion, dialogue, signal }, onlySfx = false) {
  signal?.throwIfAborted();
  if (!Number.isFinite(duration) || duration < 1 || duration > 180 || !Number.isInteger(sampleRate) ||
      sampleRate < 8000 || sampleRate > 96000) throw new Invalid('合成需要 1–180 秒时长和 8–96 kHz 采样率。');
  if (!Number.isFinite(fps) || fps < 1 || fps > 120 || !Array.isArray(scenes) || scenes.length > 256 ||
      scenes.some(s => !s || !Number.isFinite(s.frames ?? s.duration ?? 3) || (s.frames ?? s.duration ?? 3) <= 0 ||
        !Number.isFinite(s.startFrame ?? 0) || s.startFrame < 0 || typeof (s.layout ?? '') !== 'string' || s.layout?.length > 80))
    throw new Invalid('配乐需要有效帧率和最多 256 个镜头。');
  if (typeof brandName !== 'string' || brandName.length > 512) throw new Invalid('品牌名称过长。');
  const inferred=brief&&!onlySfx?musicalDirection(brief):{};
  mood = String(mood??inferred.mood??'keynote').toLowerCase();
  music??=onlySfx?{}:musicBrief(brief);
  bpm??=inferred.bpm;
  if (!Object.hasOwn(synthMoods, mood)) mood = 'keynote';
  const preset = synthMoods[mood];
  const tempo = Number.isFinite(Number(bpm)) ? Math.max(55, Math.min(180, Number(bpm))) : preset.bpm;
  const chordList = (Array.isArray(chords) && chords.length ? chords :
    typeof chords === 'string' && chords.trim() ? chords.slice(0, 1024).trim().split(/\s+/, 16) : scoreHarmony(preset.chords,music))
    .slice(0, 16).map(c => String(c).slice(0, 24));
  if (dialogue !== undefined && (!Array.isArray(dialogue) || dialogue.length > 60 ||
      dialogue.some(pair => !Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isFinite) ||
        pair[0] < 0 || pair[1] <= pair[0]))) throw new Invalid('请提供有效的旁白起止时间。');
  const intent=soundtrackIntent(brief);
  const passages=resolvePassages(rules??intent.rules,duration);
  const raw = cues ?? selectEffects(planAutoSfxFromScenes(scenes,fps),intent.effects,passages.foley);
  if (!Array.isArray(raw) || raw.length > 512) throw new Invalid('拟音事件最多 512 个。');
  if(pictureCues && (!Array.isArray(pictureCues)||pictureCues.length>512))throw new Invalid('画面事件最多 512 个。');
  // Retain independent cue identities for later retiming. Only the mix
  // collapses automatic contacts that land on the same output frame.
  const strikes=new Map();
  for(const cue of raw){
    if(cue?.kind!=='knock'||cue.semantic!=='contact'||!Number.isFinite(cue.phase)||
       !Number.isInteger(cue.frame)||!Number.isFinite(cue.impulse)||!(cue.impulse>0)||(cue.level??.38)<=0)continue;
    const prior=strikes.get(cue.frame);
    if(!prior||cue.impulse>prior.impulse||cue.impulse===prior.impulse&&cue.phase<prior.phase)
      strikes.set(cue.frame,cue);
  }
  const events = [];
  for (const cue of raw) {
    if(cue?.kind==='knock'&&cue.semantic==='contact'&&Number.isFinite(cue.phase)&&
       Number.isFinite(cue.impulse)&&strikes.has(cue.frame)&&strikes.get(cue.frame)!==cue)continue;
    if (!cue) continue;
    const at = Number(cue.at ?? cue.time ?? (cue.frame ?? 0) / fps);
    const kind = String(cue.kind ?? 'chime').toLowerCase();
    if (!Number.isFinite(at) || at < 0 || at >= duration || (kind === 'riser' && at === 0)) continue;
    const level = Number(cue.level ?? .38), pitch = Number(cue.pitch ?? (kind === 'resolve' ? 72 : 76));
    const span = Number(cue.duration ?? (kind === 'riser' ? .95 : kind === 'whoosh' ? .42 : .45));
    if (![level, pitch, span].every(Number.isFinite)) throw new Invalid('拟音参数无效。');
    if (level <= 0) continue;
    const pan=Number.isFinite(cue.pan)?Math.max(-1,Math.min(1,cue.pan)):0;
    const strength=Number.isFinite(cue.velocity)?.6+.4*Math.sqrt(Math.max(0,Math.min(1,cue.velocity))):1;
    events.push({ kind, at, level:level*strength, pan, semantic:cue.semantic,
      ...(Number.isFinite(cue.impulse) && cue.impulse > 0 && {impulse:cue.impulse}),
      ...(Number.isFinite(cue.distance) && {distance:Math.min(1,Math.max(0,cue.distance))}),
      ...(kind==='knock'&&['wood','metal'].includes(cue.material)&&{material:cue.material}),pitch: Math.max(0, Math.min(115, pitch)),
      duration: kind === 'riser' ? Math.min(2, Math.max(.35, span)) : kind === 'whoosh' ? Math.min(.9, Math.max(.18, span)) : span });
  }
  seed = (Number(seed) || 2026) >>> 0;
  const plan = onlySfx ? { duration, sampleRate, samples: Math.round(duration * sampleRate), tracks: [] }
    : arrangeStudio({ duration, sampleRate, music, take, mood, preset, bpm: tempo, chords: chordList,
      harmony: chordList.map(c => parseChordSymbol(c)), scenes, fps, brandName, seed, dialogue, passages, performance:performance ?? performanceIntent(brief), cues: pictureCues??raw });
  if (motion && (!Number.isFinite(motion.fps) || motion.fps !== fps ||
      ![motion.pan,motion.speed,...(motion.distance?[motion.distance]:[])].every(a=>a instanceof Float32Array && a.length === Math.round(duration*fps)+1 &&
        a.every(x=>Number.isFinite(x)&&Math.abs(x)<=1)))) throw new Invalid('无效的物体运动音轨。');
  return { plan, preset, events, seed, mixSfxEvent, motion, passages, signal };
}

// Bundle paths are local handles; the serializable plan contains no filesystem paths.
// Omit cues to derive them from shots, or pass [] to request music only.
export async function synthesizeStudioBundle({ outDir, ...options }) {
  const request = studioRequest(options);
  const { plan, events, signal } = request;
  await mkdir(outDir, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(join(outDir, 'studio-'));
  try {
    const musicPath = join(dir, 'music.wav'), midiPath = join(dir, 'music.mid');
    const foleyPath = events.length ? join(dir, 'foley.wav') : null;
    const stems = plan.tracks.map(({ name }) => ({ name, path: join(dir, `${name}.wav`) }));
    const paths = Object.fromEntries(stems.map(({ name, path }) => [name, path]));
    await renderStudioPcm({ ...request, paths: { ...paths, music: musicPath, ...(foleyPath && { foley: foleyPath }) } });
    signal?.throwIfAborted();
    await writeFile(midiPath, studioMidi(plan), { mode: 0o600, signal });
    return { musicPath, foleyPath, midiPath, stems, plan };
  } catch (error) {
    await rm(dir, { force: true, recursive: true });
    throw error;
  }
}

async function singleTrack({ output, ffmpeg, signal }, request, role) {
  await mkdir(dirname(output), { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(join(dirname(output), 'studio-'));
  try {
    const wav = join(dir, 'mix.wav');
    await renderStudioPcm({ ...request, paths: { [role]: wav } });
    let source = wav;
    if (ffmpeg && extname(output).toLowerCase() !== '.wav') {
      source = join(dir, 'encoded' + extname(output));
      await exec(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-i', wav, '-c:a', 'aac', '-b:a', '192k', source], { signal, timeout: 30_000 });
    }
    signal?.throwIfAborted();
    await rename(source, output);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function synthesizeSfxTrack({ duration = 12, events = [], ...options }) {
  const request = studioRequest({ ...options, duration, cues: events }, true);
  await singleTrack(options, request, 'foley');
  return { output: options.output, duration, eventCount: request.events.length, sampleRate: request.plan.sampleRate, channels: 2 };
}

export async function synthesizeStudioTrack(options) {
  const request = studioRequest(options);
  await singleTrack(options, request, 'music');
  const { duration, mood, bpm, chords, sampleRate } = request.plan;
  return { output: options.output, duration, mood, bpm, chords, sampleRate, channels: 2 };
}

// Pre-computes deterministic per-frame 4-band audio energy [bass, mid, high, rms]
// for window.pixeloopAudioSpectrum(seconds) audio-reactive visuals!
export async function computeAudioSpectrum({ ffmpeg = 'ffmpeg', root = '.', tracks, input, fps = 30, duration, signal }) {
  signal?.throwIfAborted();
  if (!Number.isFinite(fps) || fps < 1 || fps > 120 || !Number.isFinite(duration) || duration <= 0 || duration > 180)
    throw new Invalid('频谱需要有效时长和帧率。');
  const sampleRate = 8000;
  const frameCount = Math.max(1, Math.round(duration * fps));
  let pcm;
  if (tracks !== undefined) {
    if (!Array.isArray(tracks) || tracks.length > 128) throw new Invalid('频谱音轨数量无效。');
    const mix = tracks.map(track => {
      const { src, start = 0, offset = 0, gain = 1, duration: length = duration - start, duck } = track ?? {};
      if (![start, offset, gain, length].every(Number.isFinite) || start < 0 || offset < 0 ||
          gain < 0 || gain > 4 || length <= 0) throw new Invalid('频谱音轨时间或增益无效。');
      if (duck && (![duck.attack, duck.release, duck.floor, duck.origin].every(Number.isFinite) ||
          duck.attack <= 0 || duck.release <= 0 || duck.floor < 0 || duck.floor > 1 ||
          !Array.isArray(duck.windows) || duck.windows.length > maxDuckWindows ||
          !duck.windows.every(w => Array.isArray(w) && w.length === 2 && w.every(Number.isFinite) && w[0] <= w[1])))
        throw new Invalid('旁白压低参数无效。');
      return { src: projectPath(src), start, offset, gain, duration: Math.min(length, duration - start),
        duck: duck?.windows.length ? duck : undefined };
    }).filter(t => t.gain > 0 && t.duration > 0);
    // Same trims, gain automation, delays and additive mix as the video encoder.
    if (Buffer.byteLength(audioMix(mix)) > 96 * 1024) throw new Invalid('频谱音轨的压低窗口过多。');
    await Promise.all([...new Set(mix.map(track => track.src))].map(src => workspaceAsset(resolve(root), src)));
    pcm = await mixPcm({ root, tracks: mix, duration, ffmpeg, signal, rate: sampleRate });
  } else {
    if (!input) throw new Invalid('请提供音频素材或工程音轨。');
    const { stdout } = await exec(ffmpeg, [
      '-nostdin', '-v', 'error', '-i', input, '-map', '0:a:0', '-vn', '-ac', '1', '-ar', String(sampleRate),
      '-t', String(duration), '-f', 'f32le', 'pipe:1',
    ], { signal, encoding: 'buffer', maxBuffer: Math.ceil(duration * sampleRate * 4) + 65536, timeout: 30_000 });
    pcm = stdout;
  }
  const totalSamples = Math.floor(pcm.length / 4);
  const frames = [];
  let maxBass = 0.001, maxMid = 0.001, maxHigh = 0.001, maxRms = 0.001;

  // Simple 3-band recursive filter split per frame (zero external FFT deps, blazingly fast!)
  let lpBass = 0, lpMid = 0;
  for (let f = 0; f < frameCount; f++) {
    const start = Math.min(totalSamples, Math.round(f * sampleRate / fps));
    const end = Math.min(totalSamples, Math.round((f + 1) * sampleRate / fps));
    let eBass = 0, eMid = 0, eHigh = 0, eAll = 0;
    const n = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const x = pcm.readFloatLE(i * 4);
      lpBass += 0.12 * (x - lpBass); // ~180 Hz
      lpMid += 0.45 * (x - lpMid);   // ~1200 Hz
      const b = lpBass;
      const m = lpMid - lpBass;
      const h = x - lpMid;
      eBass += b * b; eMid += m * m; eHigh += h * h; eAll += x * x;
    }
    const row = [Math.sqrt(eBass / n), Math.sqrt(eMid / n), Math.sqrt(eHigh / n), Math.sqrt(eAll / n)];
    if (row[0] > maxBass) maxBass = row[0];
    if (row[1] > maxMid) maxMid = row[1];
    if (row[2] > maxHigh) maxHigh = row[2];
    if (row[3] > maxRms) maxRms = row[3];
    frames.push(row);
  }
  return {
    fps,
    duration,
    frames: frames.map(([b, m, h, r]) => [
      Number((b / maxBass).toFixed(3)),
      Number((m / maxMid).toFixed(3)),
      Number((h / maxHigh).toFixed(3)),
      Number((r / maxRms).toFixed(3)),
    ]),
  };
}
