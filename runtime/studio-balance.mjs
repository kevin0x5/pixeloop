import { open } from 'node:fs/promises';

// Review generated stems before they are attached. They are stereo 16-bit
// PCM with a fixed RIFF header. Read only the short attacks, even on long cuts.
const foreground = new Set(['contact', 'branch', 'merge', 'click', 'press', 'result',
  'drop','extract','flag','deduplicate','export','reading','baseline','handoff','reveal','explode']);
async function energy(file, first, length) {
  const bytes = Buffer.allocUnsafe(length * 4);
  const { bytesRead } = await file.read(bytes, 0, bytes.length, 44 + first * 4);
  if (bytesRead !== bytes.length) throw new Error('配乐分轨长度不足。');
  let sum = 0;
  for (let j = 0; j < bytesRead; j += 2) sum += (bytes.readInt16LE(j) / 32768) ** 2;
  return Math.sqrt(sum / (2 * length));
}

export async function measureAttacks(music, foley, score, signal, ambience) {
  const windows = new Map();
  for (const { semantic, at, kind } of score.events) {
    if (!foreground.has(semantic) || ['riser','whoosh','pour'].includes(kind)) continue;
    const first = Math.round(at * score.sampleRate);
    if (first >= Math.round(score.duration * score.sampleRate)) continue;
    windows.set(first, { at, semantic });
  }
  if (!windows.size) return [];
  const bed = await open(music, 'r');
  let hit, air;
  try {
    hit = await open(foley, 'r');
    if (ambience) air = await open(ambience, 'r');
    const report = [];
    for (const [first, event] of windows) {
      signal?.throwIfAborted();
      const length = Math.min(Math.round(.04 * score.sampleRate), Math.round(score.duration * score.sampleRate) - first);
      const [background, sound, location] = await Promise.all([
        energy(bed, first, length), energy(hit, first, length), air ? energy(air, first, length) : 0,
      ]);
      // A very quiet or absent hit isn't evidence for turning the music off.
      const active = sound > .001;
      const relative = active ? 20 * Math.log10(sound / Math.max(.00001, Math.hypot(background * .9,location))) : null;
      const target = ['baseline', 'handoff'].includes(event.semantic) ? -6 : 1;
      const floor = active ? Math.max(.36, Math.min(1, 10 ** ((relative - target) / 20))) : 1;
      report.push({ ...event, relativeDb: active ? +relative.toFixed(2) : null, floor: +floor.toFixed(3) });
    }
    return report;
  } finally {
    await Promise.all([bed.close(), hit?.close(), air?.close()]);
  }
}

// Never move the level of an imported soundtrack, deliberately muted part,
// detached score, custom cue sheet, or hand-balanced mix.
export function autoBalance(score, audio, tracks, duration) {
  if (score?.mixVersion !== 1 || !score.automatic || !score.attached || !['auto','director'].includes(score.source) ||
      !Array.isArray(score.attacks) || score.attacks.length > 512 || score.duration !== duration) return;
  let music, foley, ambience;
  for (const [i, track] of tracks.entries()) {
    if (track.role === 'narration') continue;
    if (!audio[i]?.studioGenerated || track.offset || track.start || track.duration !== duration) return;
    if (track.role === 'music' && track.src === score.musicPath && track.gain === .9 && !music) music = track;
    else if (track.role === 'foley' && track.src === score.foleyPath && track.gain === 1 && !foley) foley = track;
    else if (track.role === 'ambience' && track.src === score.ambiencePath && track.gain === 1 && !ambience) ambience = track;
    else return;
  }
  if (Boolean(score.ambiencePath) !== Boolean(ambience)) return;
  if (!music || Boolean(score.foleyPath) !== Boolean(foley)) return;
  const attacks = score.attacks.filter(a => Number.isFinite(a?.at) && a.at >= 0 && a.at < duration &&
    Number.isFinite(a.floor) && a.floor >= .36 && a.floor <= 1);
  return { attacks, music, foley, ...(ambience && {ambience}) };
}
