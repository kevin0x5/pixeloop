import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { planJumpCutSwap } from '../runtime/composition-jumpcut-swap.mjs';
import { readTimeline } from '../runtime/composition-render.mjs';

const original = 'assets/interview.wav', replacement = 'assets/interview-jumpcut.m4a';
const video = 'assets/interview.mov', newVideo = 'assets/interview-jumpcut.mp4';
const untouched = 'assets/room.wav';
const media = 'placeholder for timeline compilation only';
const sha = createHash('sha256').update(media).digest('hex');
const card = { id: 'card', title: '说明', frames: 120 };
const composition = fields => ({ width: 640, height: 360, fps: 24, duration: 5, narrationPriority: false, scenes: [card], ...fields });
const cuts = {
  duration: 10, keptDuration: 6.601, removedSeconds: 3.399, hasVideo: false,
  keepSegments: [
    { start: .25, end: 2.1, duration: 1.851 }, // The summary can round differently from the endpoints.
    { start: 3.75, end: 5.25, duration: 1.5 },
    { start: 6.5, end: 9.75, duration: 3.25 },
  ],
};
const identity = {
  duration: 10, keptDuration: 10, removedSeconds: 0, hasVideo: false,
  keepSegments: [{ start: 0, end: 10, duration: 10 }],
};

async function timeline(raw, extra = {}) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-jumpcut-map-'));
  try {
    const assets = [...(raw.audio ?? []).map(item => item.src),
      ...(raw.scenes ?? []).flatMap(scene => [scene.asset, scene.voice, scene.voiceover?.path])];
    const files = { ...Object.fromEntries(assets.filter(Boolean).map(path => [path, media])), ...extra,
      'composition.json': JSON.stringify(raw) };
    for (const [path, content] of Object.entries(files)) {
      const file = join(root, path);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, content);
    }
    return await readTimeline(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} should be ${expected}`);

test('remaps each audio occurrence from compiled placements, preserving a named cue and the film clock', async () => {
  const raw = composition({
    avCues: [{ id: 'entry', frame: 54 }],
    audio: [
      { id: 'take', src: original, start: .25, offset: .5, duration: 1.6, gain: .65 },
      { id: 'room', src: untouched, start: .5, offset: 1, duration: 4 },
      { id: 'take', src: original, cue: 'entry', offsetFrames: 6, offset: 6.8, spoken: '继续讲述。' },
      { src: original, start: 1, offset: 3.75, duration: 1.5 },
    ],
  });
  const before = structuredClone(raw);
  const film = await timeline(raw);
  assert.equal(film.audio[2].start, 2.5);
  assert.equal(film.audio[2].duration, 2.5);
  const plan = planJumpCutSwap({ raw, film, asset: original, analysis: cuts });
  const after = plan.replace(replacement);
  assert.deepEqual(raw, before);
  near(after.audio[0].offset, .25);
  near(after.audio[2].offset, 3.65);
  near(after.audio[3].offset, 1.85);
  assert.deepEqual(after, { ...before, audio: before.audio.map((track, i) => i === 1 ? track :
    { ...track, src: replacement, offset: after.audio[i].offset }) });
  const compiledAfter = await timeline(after);
  assert.deepEqual(compiledAfter.audio.map(({ start, duration, cue }) => ({ start, duration, cue })),
    film.audio.map(({ start, duration, cue }) => ({ start, duration, cue })));
  after.avCues[0].frame = 12;
  assert.deepEqual(plan.replace(original), before);
  assert.deepEqual(plan.replace(replacement).avCues, before.avCues);
});

test('rejects all replacements if even one clip overlaps a removed pause', async () => {
  const raw = composition({ audio: [
    { id: 'clean', src: original, offset: .5, duration: 1 },
    { id: 'across-pause', src: original, offset: 1.9, duration: 2 },
  ] });
  const before = structuredClone(raw);
  const result = planJumpCutSwap({ raw, film: await timeline(raw), asset: original, analysis: cuts });
  assert.match(result.reason, /across-pause.*1\.9–3\.9 秒.*同一段保留区间.*另存/);
  assert.equal(result.replace, undefined);
  assert.deepEqual(raw, before);
});

test('distinguishes no known placement from custom HTML or an unhandled JSON reference', async () => {
  const unused = composition({ audio: [{ src: untouched, duration: 2 }] });
  const custom = composition({ scenes: undefined, audio: [{ src: original, offset: .5, duration: 1 }] });
  const unhandled = composition({ audio: custom.audio, pluginConfig: { input: original } });
  for (const [raw, message] of [[unused, /没有引用.*interview\.wav/], [custom, /自定义 HTML.*动态引用/],
    [unhandled, /pluginConfig\.input.*仍引用/]]) {
    const result = planJumpCutSwap({ raw, film: await timeline(raw), asset: original, analysis: cuts });
    assert.match(result.reason, message);
    assert.equal(result.replace, undefined);
  }
});

test('does not retarget digest-bound audio, pinned soundtrack sources, or external score stems', async () => {
  const track = { id: 'speech', src: original, offset: .5, duration: 1 };
  const bind = { id: 'pulse', src: original, trackId: track.id, kind: 'beat', band: 'full', sha256: sha,
    offsetFrames: 0, attackFrames: 0, releaseFrames: 1, floor: 0, points: [.7] };
  const bound = composition({ audio: [track], soundBindings: [bind] });
  assert.match(planJumpCutSwap({ raw: bound, film: await timeline(bound), asset: original, analysis: identity }).reason, /声音绑定.*pulse.*重新分析/);

  const pinnedPath = `assets/${sha.slice(0, 24)}.wav`;
  const pinned = composition({ audio: [{ ...track, src: pinnedPath }], trackSource: { title: '歌单版本 A', sha256: sha } });
  const film = await timeline(pinned);
  assert.equal(film.audio[0].role, 'music');
  assert.match(planJumpCutSwap({ raw: pinned, film, asset: pinnedPath, analysis: cuts }).reason, /配乐.*歌单版本 A.*固定来源/);

  const scorePath = 'sound-design/stems.json';
  const scored = composition({ audio: [track], soundScore: scorePath });
  const score = { fps: 24, frames: 120, tracks: [{ role: 'foley', src: original }], events: [] };
  const scoredFilm = await timeline(scored, { [scorePath]: JSON.stringify(score) });
  assert.match(planJumpCutSwap({ raw: scored, film: scoredFilm, asset: original, analysis: cuts }).reason, /分轨事件文件.*stems\.json.*分轨来源/);
});

test('preserves unrelated bindings and pinned sources on a successful swap', async () => {
  const pinnedPath = `assets/${sha.slice(0, 24)}.wav`;
  const raw = composition({
    audio: [{ src: original, offset: .5, duration: 1 }, { id: 'music', src: pinnedPath }],
    trackSource: { title: '歌单版本 A', sha256: sha },
    soundBindings: [{ id: 'pulse', src: pinnedPath, trackId: 'music', kind: 'beat', band: 'full', sha256: sha,
      offsetFrames: 0, attackFrames: 0, releaseFrames: 1, floor: 0, points: [.7] }],
  });
  const plan = planJumpCutSwap({ raw, film: await timeline(raw), asset: original, analysis: cuts });
  assert.deepEqual(plan.replace(replacement), { ...raw, audio: [{ ...raw.audio[0], src: replacement, offset: .25 }, raw.audio[1]] });
});

test('shifts recorded voiceover source time without moving its scene or captions', async () => {
  const voice = { id: 'voiced', title: '旁白镜头', frames: 36, voiceover: { path: original, offset: 6.75 },
    cues: [{ startFrame: 0, endFrame: 24, text: '继续讲述。' }] };
  const raw = composition({ duration: 3, scenes: [{ ...card, frames: 36 }, voice] });
  const film = await timeline(raw);
  assert.deepEqual(film.audio.map(({ start, duration }) => [start, duration]), [[1.5, 1.5]]);
  const after = planJumpCutSwap({ raw, film, asset: original, analysis: cuts }).replace(replacement);
  near(after.scenes[1].voiceover.offset, 3.6);
  assert.deepEqual(after, { ...raw, scenes: [raw.scenes[0],
    { ...voice, voiceover: { path: replacement, offset: after.scenes[1].voiceover.offset } }] });
  assert.deepEqual((await timeline(after)).captionChecks, film.captionChecks);
});

test('remaps a cropped showcase that uses a held frame through its outgoing fade', async () => {
  const excerpt = { offset: 4, x: .1, y: .2, width: .8, height: .7, holdFrames: 24 };
  const shot = { id: 'reel', title: '作品展映', frames: 48, layout: 'showcase', asset: video, excerpt };
  const next = { ...card, frames: 24 };
  const raw = composition({ duration: 3, scenes: [shot, next] });
  const film = await timeline(raw);
  assert.equal(film.scenePlan.scenes[1].fade, 6);
  const after = planJumpCutSwap({ raw, film, asset: video, analysis: { ...cuts, hasVideo: true } }).replace(newVideo);
  near(after.scenes[0].excerpt.offset, 2.1);
  assert.deepEqual(after, { ...raw, scenes: [{ ...shot, asset: newVideo, excerpt: { ...excerpt, offset: after.scenes[0].excerpt.offset } }, next] });
  assert.match(planJumpCutSwap({ raw, film, asset: video, analysis: cuts }).reason, /无法确认可替换的视频画面/);
  const conflict = { ...raw, scenes: [shot, { ...next, blendTail: 'source' }] };
  assert.match(planJumpCutSwap({ raw: conflict, film: await timeline(conflict), asset: video, analysis: { ...cuts, hasVideo: true } }).reason, /已设停帧.*出镜过渡/);
});

test('includes the outgoing source tail unless the incoming transition explicitly holds', async () => {
  const shot = { id: 'reel', title: '作品展映', frames: 24, layout: 'showcase', asset: video, excerpt: { offset: 4.1 } };
  const next = { ...card, frames: 24, transition: 'blend' };
  const analysis = { ...cuts, hasVideo: true };
  for (const mode of ['source', 'auto', 'hold']) {
    const raw = composition({ duration: 2, scenes: [shot, { ...next, blendTail: mode }] });
    const plan = planJumpCutSwap({ raw, film: await timeline(raw), asset: video, analysis });
    if (mode === 'hold') near(plan.replace(newVideo).scenes[0].excerpt.offset, 2.2);
    else assert.match(plan.reason, /含出镜过渡.*4\.1–5\.35 秒.*保留区间/);
  }
  const earlier = composition({ duration: 2, scenes: [{ ...shot, excerpt: { offset: 3.9 } }, { ...next, blendTail: 'source' }] });
  const plan = planJumpCutSwap({ raw: earlier, film: await timeline(earlier), asset: video, analysis });
  near(plan.replace(newVideo).scenes[0].excerpt.offset, 2);
});

test('one video can have distinct source ranges for picture, recording and placed audio', async () => {
  const scene = { id: 'reel', title: '带同期声的展映', frames: 24, layout: 'showcase', asset: video,
    excerpt: { offset: 4 }, voiceover: { path: video, offset: 6.75 } };
  const raw = composition({
    duration: 1, scenes: [scene], audio: [{ id: 'alternate', src: video, offset: .5, gain: .25 }],
  });
  const film = await timeline(raw);
  const after = planJumpCutSwap({ raw, film, asset: video, analysis: { ...cuts, hasVideo: true } }).replace(newVideo);
  assert.equal(after.scenes[0].asset, newVideo);
  assert.equal(after.scenes[0].voiceover.path, newVideo);
  assert.equal(after.audio[0].src, newVideo);
  near(after.scenes[0].excerpt.offset, 2.1);
  near(after.scenes[0].voiceover.offset, 3.6);
  near(after.audio[0].offset, .25);
});

test('permits a safe no-removal identity without writing default offsets; refuses unsupported or unknown clocks', async () => {
  const shot = { id: 'talk', title: '真人讲解', frames: 24, layout: 'presenter', asset: video };
  const raw = composition({ duration: 1, scenes: [shot], audio: [{ src: original }] });
  const film = await timeline(raw);
  const noCut = planJumpCutSwap({ raw, film, asset: original, analysis: identity }).replace(replacement);
  assert.deepEqual(noCut, { ...raw, audio: [{ src: replacement }] });
  const videoIdentity = { ...identity, hasVideo: true };
  const noVideoCut = planJumpCutSwap({ raw, film, asset: video, analysis: videoIdentity }).replace(newVideo);
  assert.deepEqual(noVideoCut, { ...raw, scenes: [{ ...shot, asset: newVideo }] });
  assert.match(planJumpCutSwap({ raw, film, asset: video, analysis: { ...cuts, hasVideo: true } }).reason, /真人讲解.*不支持视频源偏移/);
  assert.match(planJumpCutSwap({ raw, film, asset: original, analysis: { ...cuts, keepSegments: [] } }).reason, /没有可确认.*保留区间/);
  assert.match(planJumpCutSwap({ raw, film, asset: original,
    analysis: { ...cuts, keepSegments: cuts.keepSegments.toReversed() } }).reason, /没有可确认.*保留区间/);

  const generated = composition({ scenes: [{ ...card, voice: original, narration: '合成的旁白。' }] });
  assert.match(planJumpCutSwap({ raw: generated, film: await timeline(generated), asset: original, analysis: identity }).reason, /合成旁白.*重新合成/);
});
