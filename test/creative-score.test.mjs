import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { refreshScore, scoreDelivery, stageScore } from '../runtime/creative-score.mjs';
import { readTimeline } from '../runtime/composition-render.mjs';
import { directFilm } from '../runtime/film-director.mjs';
import { shaFile } from '../runtime/render.mjs';

const exec = promisify(execFile);
const save = (dir, raw) => writeFile(join(dir, 'composition.json'), JSON.stringify(raw));

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), 'creative-score-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, 'version');
  await mkdir(dir);
  const raw = { width: 1280, height: 720, fps: 24, duration: 2, narrationPriority: false };
  return { root, dir, raw, assets: [], packageDir: join(root, 'packages') };
}

async function instrumentFiles(dir, score) {
  return Promise.all([score.musicPath, score.midiPath, ...score.stems.map(s => s.path)].map(async path => {
    const file = await stat(join(dir, path), { bigint: true });
    return [path, file.ino, file.mtimeNs];
  }));
}

test('stageScore registers immutable assets once, preserves user tracks and supports detached scores', async t => {
  const context = await project(t);
  const { raw, dir, assets } = context;
  const tracks = ['foley', 'narration', 'ambience'].map(role => ({ role, src: `${role}.wav`, gain: .3 }));
  raw.audio = [...tracks, { role: 'music', src: 'old.wav' }];
  raw.avCues = [{ id: 'user', label: '原有锚点', frame: 0 }];
  const options = { ...context, mood: 'lofi', chords: 'Fmaj7 G', bpm: 90, cues: [{ at: .567, kind: 'pop' }] };
  const first = await stageScore(options);
  assert.deepEqual(first, { path: raw.studioScore.musicPath, foleyPath: raw.studioScore.foleyPath, attached: true,
    mood: 'lofi', chords: ['Fmaj7', 'G'], bpm: 90, duration: 2, channels: 2, sampleRate: 48000 });
  assert.deepEqual(raw.audio.slice(0, 3), tracks);
  assert.deepEqual(raw.audio.slice(3).map(t => t.src), [first.path, first.foleyPath]);
  assert.equal(assets.length, 2);
  for (const item of assets) {
    assert.equal(item.path, `assets/${item.sha256.slice(0, 24)}.wav`);
    assert.equal(await shaFile(join(dir, item.path)), item.sha256);
    assert.ok(item.id && item.name);
  }
  const prior = structuredClone(raw);
  const files = await instrumentFiles(dir, raw.studioScore);
  assert.deepEqual(await stageScore(options), first);
  assert.deepEqual(raw, prior);
  assert.equal(assets.length, 2);
  assert.deepEqual(await instrumentFiles(dir, raw.studioScore), files);
  const detached = await stageScore({ ...options, cues: [], attach: false });
  assert.equal(detached.attached, false);
  assert.equal(detached.foleyPath, null);
  assert.deepEqual(raw.audio, prior.audio);
  assert.deepEqual(raw.avCues, [prior.avCues[0]]);
  const again = await stageScore({ ...options, cues: [{ at: .8, kind: 'click' }] });
  assert.notEqual(again.foleyPath, first.foleyPath);
  assert.equal(again.path, first.path);
  assert.deepEqual(raw.audio.slice(0, 3), tracks);
  assert.deepEqual(raw.audio.slice(3).map(t => t.src), [first.path, again.foleyPath]);
  assert.equal(await shaFile(join(dir, first.foleyPath)), prior.studioScore.foleySha256);
  assert.deepEqual(await instrumentFiles(dir, raw.studioScore), files);
});

test('scoreDelivery exports only verified files from the selected version, with MIDI, plan and optional foley', async t => {
  const context = await project(t);
  const { dir, raw, root } = context;
  await assert.rejects(async () => {
    await save(dir, raw);
    await scoreDelivery({ ...context, kind: 'music-wav' });
  }, { status: 404 });
  await stageScore({ ...context, mood: 'tech', cues: [{ at: 1, kind: 'click' }], attach: false });
  assert.equal(raw.audio, undefined);
  assert.equal(JSON.stringify(raw.studioScore).includes(root), false);
  await save(dir, raw);
  const moved = join(root, 'copied');
  await cp(dir, moved, { recursive: true });
  const { studioScore: score } = raw;
  const wav = await scoreDelivery({ ...context, dir: moved, kind: 'music-wav' });
  assert.deepEqual(wav, { path: join(moved, score.musicPath), type: 'audio/wav' });
  const zip = await scoreDelivery({ ...context, dir: moved, kind: 'stems-zip' });
  assert.equal(zip.type, 'application/zip');
  const { stdout } = await exec('/usr/bin/unzip', ['-Z1', zip.path]);
  assert.deepEqual(stdout.trim().split('\n').sort(),
    ['arp.wav', 'bass.wav', 'drums.wav', 'foley.wav', 'melody.wav', 'music.mid', 'music.wav', 'pad.wav', 'plan.json']);
  const { stdout: plan } = await exec('/usr/bin/unzip', ['-p', zip.path, 'plan.json']);
  assert.equal(JSON.parse(plan).events[0].at, 1);
  assert.equal(JSON.parse(plan).tracks.length, 5);
  const { stdout: music } = await exec('/usr/bin/unzip', ['-p', zip.path, 'music.wav'], { encoding: 'buffer' });
  assert.deepEqual(music, await readFile(wav.path));
  await writeFile(join(moved, score.stems[0].path), 'corrupt');
  await assert.rejects(scoreDelivery({ ...context, dir: moved, kind: 'stems-zip' }), { status: 409 });
  await rm(wav.path);
  await symlink(join(dir, score.musicPath), wav.path);
  await assert.rejects(scoreDelivery({ ...context, dir: moved, kind: 'music-wav' }), { status: 409 });
  await save(moved, { ...raw, studioScore: { ...score, musicPath: '../version/' + score.musicPath } });
  await assert.rejects(scoreDelivery({ ...context, dir: moved, kind: 'music-wav' }), { status: 409 });
  await stageScore({ ...context, mood: 'tech', cues: [] });
  await save(dir, raw);
  const clean = await scoreDelivery({ ...context, kind: 'stems-zip' });
  assert.notEqual(clean.path, zip.path);
  assert.doesNotMatch((await exec('/usr/bin/unzip', ['-Z1', clean.path])).stdout, /foley/);
});

test('moving a director anchor re-renders just the foley at its exact frame and leaves the previous version intact', async t => {
  const context = await project(t);
  const { raw, dir, assets, root } = context;
  raw.scenes = [{ id: 'intro', title: '开场', frames: 48, layout: 'title' }];
  raw.director = { events: [{ sceneId: 'intro', semantic: 'click', kind: 'click', level: .6, frame: 6, at: .25 }] };
  raw.avCues = [{ id: 'user', frame: 5 }];
  await stageScore(context);
  raw.audio[1].gain = .45;
  await save(dir, raw);
  const previous = JSON.parse(await readFile(join(dir, 'composition.json')));
  const next = join(root, 'clone');
  await cp(dir, next, { recursive: true });
  const files = await instrumentFiles(next, raw.studioScore);
  const anchor = raw.avCues.find(c => c.id !== 'user');
  assert.equal((await readTimeline(dir)).avCues[anchor.id].frame, 6);
  const input = { dir: next, raw, assets, previous };
  raw.avCues[0].frame = 4;
  raw.scenes[0].title = '只改文案';
  raw.scenes[0].objects = [];
  assert.equal(await refreshScore(input), false);
  anchor.frame = 31;
  assert.equal(await refreshScore(input), true);
  assert.equal(await refreshScore(input), false);
  assert.equal(raw.studioScore.musicPath, previous.studioScore.musicPath);
  assert.notEqual(raw.studioScore.foleyPath, previous.studioScore.foleyPath);
  assert.equal(raw.audio[1].gain, .45);
  assert.equal(raw.audio[1].src, raw.studioScore.foleyPath);
  assert.equal(raw.director.events[0].frame, 31);
  assert.equal(raw.director.events[0].at, 31 / 24);
  assert.equal(raw.avCues[0].frame, 4);
  assert.equal(assets.length, 3);
  assert.deepEqual(await instrumentFiles(next, raw.studioScore), files);
  const foley = await readFile(join(next, raw.studioScore.foleyPath));
  const onset = 44 + 31 * 2000 * 4;
  assert.ok(!foley.subarray(44, onset).some(Boolean));
  assert.ok(foley.subarray(onset, onset + 32).some(Boolean));
  await save(next, raw);
  assert.equal((await readTimeline(next)).avCues[anchor.id].frame, 31);
  assert.equal((await readTimeline(dir)).avCues[anchor.id].frame, 6);
  assert.equal(await shaFile(join(dir, previous.studioScore.planPath)), previous.studioScore.planSha256);
  assert.equal(JSON.parse(await readFile(join(next, raw.studioScore.planPath))).events[0].frame, 31);
});

test('tempo revisions keep a hand-timed automatic click pinned to its edited frame', async t => {
  const context = await project(t);
  const { raw, dir } = context;
  raw.scenes = [{ id: 'demo', frames: 48, layout: 'screencast',
    screencast: { steps: [{ at: .5, zoom: 1, click: true }] } }];
  await stageScore(context);
  const previous = structuredClone(raw);
  assert.equal(raw.avCues[0].frame, 12);
  raw.avCues[0].frame = 31;
  await refreshScore({ ...context, previous });
  const edited = structuredClone(raw.studioScore);
  assert.equal(edited.events[0].pinned, true);
  await stageScore({ ...context, revise: true, bpm: 94 });
  assert.equal(raw.studioScore.bpm, 94);
  assert.equal(raw.studioScore.automatic, true);
  assert.equal(raw.avCues[0].frame, 31);
  assert.deepEqual(raw.studioScore.events, edited.events);
  assert.equal(raw.studioScore.foleySha256, edited.foleySha256);
  const plan = JSON.parse(await readFile(join(dir, raw.studioScore.planPath)));
  assert.equal(plan.events[0].frame, 31);
});

test('muting and restoring effects after a cue edit never rewrites the instrumental or MIDI', async t => {
  const context = await project(t);
  const { raw, dir } = context;
  raw.scenes = [{ id: 'a', frames: 48, layout: 'title' }];
  raw.director = { events: [{ sceneId: 'a', frame: 6, semantic: 'reveal', kind: 'chime' }] };
  await stageScore(context);
  const previous = structuredClone(raw);
  raw.avCues[0].frame = 25;
  await refreshScore({ ...context, previous });
  const edited = structuredClone(raw.studioScore);
  const files = await instrumentFiles(dir, edited);
  for (const [revisionBrief, muted] of [['取消所有音效', true], ['恢复音效', false]]) {
    await stageScore({ ...context, revise: true, revisionBrief });
    const score = raw.studioScore;
    assert.equal(score.effects, muted ? 'none' : 'all');
    assert.equal(score.foleySha256, muted ? null : edited.foleySha256);
    assert.equal(score.midiSha256, edited.midiSha256);
    assert.equal(score.musicSha256, edited.musicSha256);
    assert.deepEqual(await instrumentFiles(dir, score), files);
    const plan = JSON.parse(await readFile(join(dir, score.planPath)));
    assert.deepEqual(plan.events.map(e => e.frame), muted ? [] : [25]);
    assert.equal(raw.audio.some(track => track.role === 'foley'), !muted);
  }
});

test('motion accents follow the revised pose without recomposing music or overriding a manual cue',async t=>{
  const context=await project(t);
  const {raw,dir}=context;
  const film=directFilm({title:'春天',duration:2,fps:24});
  Object.assign(raw,{director:film.plan,scenes:film.scenes,brand:film.brand});
  await stageScore(context);
  const prior=structuredClone(raw);
  const files=await instrumentFiles(dir,raw.studioScore);
  const hero=()=>raw.studioScore.events.find(e=>e.semantic==='hero');
  const scene=raw.scenes[0];
  const span=scene.frames-Math.max(scene.holdFrames,1);
  assert.equal(hero().motionAnchor,'peak');
  assert.equal(hero().frame,Math.round(scene.cadence.peak*span));
  scene.cadence.peak=.13;
  assert.equal(await refreshScore({...context,previous:prior}),true);
  assert.equal(hero().frame,Math.round(.13*span));
  assert.deepEqual(await instrumentFiles(dir,raw.studioScore),files);
  const revised=structuredClone(raw);
  raw.avCues.find(c=>c.id===hero().cueId).frame=1;
  assert.equal(await refreshScore({...context,previous:revised}),true);
  const manual=structuredClone(raw);
  scene.cadence.peak=.29;
  await refreshScore({...context,previous:manual});
  assert.equal(hero().frame,1);
  assert.equal(hero().motionAnchor,undefined);
});

test('director sounds follow scene IDs across reordering, shortening, insertion, removal and FPS conversion', async t => {
  const context = await project(t);
  const { dir, raw } = context;
  const { plan, scenes, brand } = directFilm({ title: '行星', duration: 4, fps: 24 });
  Object.assign(raw, { director: plan, scenes, brand, duration: 4 });
  await stageScore(context);
  const intro = scenes[0], end = scenes[1];
  const prior = structuredClone(raw);
  const hero = prior.studioScore.events.find(e => e.semantic === 'hero');
  raw.scenes = [end, intro];
  assert.equal(await refreshScore({ ...context, previous: prior }), true);
  const moved = raw.director.events.find(e => e.semantic === 'hero');
  assert.equal(moved.sceneId, intro.id);
  assert.equal(moved.frame, end.frames + hero.frame);
  assert.equal(moved.cueId, hero.cueId);
  assert.equal(raw.director.shots[1].startFrame, end.frames);
  assert.notEqual(raw.studioScore.cut, prior.studioScore.cut);
  const beforeEdit = structuredClone(raw);
  raw.scenes = [{ ...intro, frames: 24, holdFrames: 0 }, { id: 'new', title: '新镜头', layout: 'title', frames: 30 }];
  raw.duration = 54 / 24;
  assert.equal(await refreshScore({ ...context, previous: beforeEdit }), true);
  assert.equal(raw.studioScore.duration, raw.duration);
  assert.equal(raw.director.totalFrames, 54);
  assert.ok(raw.director.events.every(e => e.sceneId !== end.id && e.frame < 54 && e.frame / raw.fps === e.at));
  assert.ok(raw.director.events.some(e => e.sceneId === 'new' && e.frame === 24));
  assert.equal(raw.audio.length, 2);
  await save(dir, raw);
  assert.equal((await readTimeline(dir)).duration, raw.duration);
  const beforeFps = structuredClone(raw);
  const files = await instrumentFiles(dir, raw.studioScore);
  raw.fps *= 2;
  raw.scenes = raw.scenes.map(scene => ({ ...scene, frames: scene.frames * 2 }));
  raw.avCues = raw.avCues.map(cue => ({ ...cue, frame: cue.frame * 2 }));
  assert.equal(await refreshScore({ ...context, previous: beforeFps }), true);
  assert.deepEqual(raw.director.events.map(e => e.frame), beforeFps.director.events.map(e => e.frame * 2));
  assert.deepEqual(await instrumentFiles(dir, raw.studioScore), files);
  assert.equal(raw.studioScore.foleyPath, beforeFps.studioScore.foleyPath);
  assert.equal(await refreshScore({ ...context, previous: beforeFps }), false);
});

test('automatic anchors share the timeline budget and refreshing respects manually replaced tracks', async t => {
  const context = await project(t);
  const { raw, dir } = context;
  raw.scenes = [{ id: 'a', frames: 24, title: '第一幕', layout: 'title' },
    { id: 'b', frames: 24, title: '第二幕', layout: 'title' }];
  const user = Array.from({ length: 119 }, (_, i) => ({ id: `user-${i}`, frame: i % 20 }));
  raw.avCues = user;
  await stageScore(context);
  assert.equal(raw.studioScore.events.length, 2);
  assert.equal(raw.avCues.length, 120);
  assert.deepEqual(raw.avCues.slice(0, 119), user);
  await save(dir, raw);
  assert.equal(Object.keys((await readTimeline(dir)).avCues).length, 120);
  const previous = structuredClone(raw);
  const manual = [{ role: 'music', src: 'user.wav' }, { role: 'foley', src: 'manual.wav' }];
  raw.audio = manual;
  raw.scenes[0].frames = 36;
  assert.equal(await refreshScore({ ...context, previous }), true);
  assert.deepEqual(raw.audio, manual);
  assert.equal(raw.duration, 2.5);
  assert.equal(raw.studioScore.events[1].frame, 36);
  assert.equal(raw.studioScore.events[1].at, 1.5);
});

test('explicit seconds retain sub-frame timing, while scene-bound events follow their original shots', async t => {
  const context = await project(t);
  const { raw } = context;
  raw.scenes = [{ id: 'left', frames: 24 }, { id: 'right', frames: 24 }];
  await stageScore({ ...context, cues: [{ at: .1234, kind: 'tick' }] });
  const previous = structuredClone(raw);
  raw.scenes.reverse();
  await refreshScore({ ...context, previous });
  assert.equal(raw.studioScore.events[0].at, .1234);
  await stageScore({ ...context, cues: [{ sceneId: 'right', frame: 12, kind: 'click', semantic: 'click' }] });
  const before = structuredClone(raw);
  raw.scenes.reverse();
  await refreshScore({ ...context, previous: before });
  assert.equal(raw.studioScore.events[0].frame, 36);
  assert.equal(raw.studioScore.events[0].at, 1.5);
});

test('cancellation and invalid inputs leave raw and the asset registry untouched', async t => {
  const context = await project(t);
  const { raw, dir, assets } = context;
  const previous = structuredClone(raw);
  assert.equal(await refreshScore({ ...context, previous }), false);
  await assert.rejects(stageScore({ ...context, signal: AbortSignal.abort() }), { name: 'AbortError' });
  await assert.rejects(stageScore({ ...context, cues: [{ at: .1, level: NaN }] }), /拟音/);
  assert.deepEqual(raw, previous);
  assert.deepEqual(assets, []);
  assert.ok(!(await readdir(dir)).some(name => name.startsWith('score-')));
});
