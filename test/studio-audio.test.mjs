import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { buildScore } from '../runtime/composition-score.mjs';
import { composeStems } from '../runtime/composition-sound.mjs';
import { synthesizeStudioBundle, synthesizeStudioTrack, synthesizeSfxTrack, computeAudioSpectrum } from '../runtime/synth-engine.mjs';

async function temp(t) {
  const root = await mkdtemp(join(tmpdir(), 'studio-audio-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function checkMidi(data, plan) {
  assert.equal(data.toString('ascii', 0, 4), 'MThd');
  assert.equal(data.readUInt32BE(4), 6);
  assert.equal(data.readUInt16BE(8), 1);
  assert.equal(data.readUInt16BE(10), plan.tracks.length + 1);
  const ppq = data.readUInt16BE(12);
  let pos = 14, tempo;
  function variable() {
    let result = 0, b;
    do { b = data.readUInt8(pos++); result = result * 128 + (b & 127); } while (b >= 128);
    return result;
  }
  for (const part of [null, ...plan.tracks]) {
    assert.equal(data.toString('ascii', pos, pos + 4), 'MTrk');
    const end = pos + 8 + data.readUInt32BE(pos + 4);
    pos += 8;
    let time = 0, count = 0, finished = false;
    const playing = new Set(), pedals=[];
    while (pos < end) {
      time += variable();
      const status = data[pos++];
      if (status === 255) {
        const meta = data[pos++], size = variable();
        if (meta === 81) tempo = data.readUIntBE(pos, size);
        if (meta === 47) finished = true;
        if (part && meta === 3) assert.equal(data.toString('utf8', pos, pos + size), part.name);
        pos += size;
      } else {
        assert.equal(status & 15, part.channel);
        if (status >> 4 === 12) { assert.equal(data[pos++], part.program); continue; }
        const pitch = data[pos++], velocity = data[pos++];
        if (status >> 4 === 11) {
          assert.equal(pitch,64);
          pedals.push([time,velocity]);
          continue;
        }
        if (status >> 4 === 9) {
          const note = part.notes[count++];
          assert.equal(time, Math.round(note.start * ppq * 1e6 / (tempo * plan.sampleRate)));
          assert.deepEqual([pitch, velocity], [note.pitch, note.velocity]);
          assert.ok(!playing.has(pitch));
          playing.add(pitch);
        } else {
          assert.equal(status >> 4, 8);
          assert.ok(playing.delete(pitch));
        }
      }
    }
    assert.equal(tempo, Math.round(60e6 / plan.bpm));
    assert.equal(time, Math.round(plan.samples * ppq * 1e6 / (tempo * plan.sampleRate)));
    assert.equal(count, part?.notes.length ?? 0);
    assert.equal(playing.size, 0);
    const tick=sample=>Math.round(sample*ppq*1e6/(tempo*plan.sampleRate));
    assert.deepEqual(pedals,(part?.pedals??[]).flatMap(([a,b])=>[[tick(a),127],[tick(b),0]]));
    assert.ok(finished && pos === end);
  }
  assert.equal(pos, data.length);
}

test('studio: WAV stems sum exactly, MIDI follows the same notes, and foley is independent', async t => {
  const root = await temp(t);
  const options = { outDir: root, duration: 8.125, mood: 'tech', bpm: 137, brandName: 'Studio 零',
    scenes: [{ layout: 'title', frames: 43 }, { layout: 'adcta', transition: 'cut', frames: 152 }], fps: 24 };
  const cues = [{ at: 1.45, kind: 'click' }, { at: 4, kind: 'riser', duration: 2 }, { at: 6.5, kind: 'whoosh' }];
  const { musicPath, foleyPath, midiPath, stems, plan } = await synthesizeStudioBundle({ ...options, cues });
  assert.equal(plan.sections.at(-1).name, 'resolve');
  assert.ok(new Set(plan.sections.map(s => s.name)).size >= 4);
  assert.ok(plan.tracks.find(p => p.name === 'drums' && p.channel === 9).notes.some(n => n.start === 86000));
  assert.ok(!JSON.stringify(plan).includes(root));
  assert.deepEqual(stems.map(s => s.name).sort(), ['arp', 'bass', 'drums', 'melody', 'pad']);
  const music = await readFile(musicPath), foley = await readFile(foleyPath);
  assert.equal(music.length, 44 + 4 * Math.round(options.duration * 48000));
  assert.equal(foley.length, music.length);
  assert.ok(!foley.subarray(44, 44 + 48000 * 4).some(Boolean));
  assert.ok(foley.subarray(44).some(Boolean));
  const layers = await Promise.all(stems.map(s => readFile(s.path)));
  for (const stem of layers) {
    assert.equal(stem.length, music.length);
    assert.ok(stem.subarray(44).some(Boolean));
  }
  for (let i = 44; i < music.length; i += 2) {
    let sum = 0;
    for (const layer of layers) sum += layer.readInt16LE(i);
    assert.equal(sum, music.readInt16LE(i));
  }
  checkMidi(await readFile(midiPath), plan);
  const clean = await synthesizeStudioBundle({ ...options, cues: [] });
  assert.equal(clean.foleyPath, null);
  assert.ok((await readFile(clean.musicPath)).equals(music));
  assert.ok((await readFile(clean.midiPath)).equals(await readFile(midiPath)));
  const output = join(root, 'effects.wav');
  await synthesizeSfxTrack({ output, events: cues, duration: options.duration });
  assert.ok((await readFile(output)).equals(foley));
  const tracks = [{ src: relative(root, musicPath), role: 'music' }, { src: relative(root, foleyPath), role: 'foley' }];
  const spec = await computeAudioSpectrum({ root, tracks: tracks.filter(track => track.role !== 'music'), duration: options.duration });
  assert.equal(spec.frames[0][3], 0);
  assert.ok(spec.frames.some(row => row[3] === 1));
});

test('studio: automatic cues, scene, brand and mood change the arrangement; single-track legacy output works', async t => {
  const root = await temp(t);
  const options = { outDir: root, duration: 4, mood: 'luxury', brandName: 'Alpha', scenes: [{ layout: 'title', frames: 120 }] };
  const a = await synthesizeStudioBundle(options);
  assert.ok(a.foleyPath);
  for (const variant of [{ brandName: 'Beta' }, { scenes: [{ layout: 'chart', frames: 120 }] }, { mood: 'cyber' }]) {
    const b = await synthesizeStudioBundle({ ...options, ...variant });
    assert.notDeepEqual(b.plan.tracks[0].notes, a.plan.tracks[0].notes);
    assert.ok(!(await readFile(b.musicPath)).equals(await readFile(a.musicPath)));
  }
  const output = join(root, 'legacy.wav');
  const info = await synthesizeStudioTrack({ output, duration: 4, mood: 'luxury', chords: 'Fm9 Dbmaj7',
    cues: [{ at: .5, kind: 'shimmer' }, { at: 1.5, kind: 'bassdrop' }, { at: 2.5, kind: 'swoosh-down' }] });
  assert.deepEqual(info.chords, ['Fm9', 'Dbmaj7']);
  assert.equal(info.sampleRate, 48000);
  const pcm = await readFile(output);
  let power = 0, peak = 0;
  for (let i = 44; i < pcm.length; i += 2) {
    const value = pcm.readInt16LE(i) / 32768;
    power += value ** 2;
    peak = Math.max(peak, Math.abs(value));
  }
  const rms = Math.sqrt(power / ((pcm.length - 44) / 2));
  assert.ok(rms > .08 && rms < .35 && peak <= .96, `RMS ${rms}, peak ${peak}`);
});

test('spectrum: no late drift at 30 fps, respects trim, repeated placements, gain, duck and silence', async t => {
  const root = await temp(t);
  const src = 'click.wav', input = join(root, src);
  await synthesizeSfxTrack({ output: input, duration: 1, events: [{ at: .41, kind: 'click' }] });
  const direct = await computeAudioSpectrum({ input, duration: 1, fps: 30 });
  assert.equal(direct.frames[12][3], 1);
  const placement = { src, offset: .4, duration: .1 };
  const { frames } = await computeAudioSpectrum({ root, fps: 30, duration: 180, tracks: [
    { ...placement, start: 1, gain: 0 }, { ...placement, start: 2, gain: .5 },
    { ...placement, start: 3, duck: { origin: 3, floor: .25, windows: [[2, 4]], attack: .1, release: .3 } },
    { ...placement, start: 179.8 },
  ] });
  assert.equal(frames.length, 5400);
  assert.equal(frames[30][3], 0);
  assert.ok(Math.abs(frames[60][3] - .5) < .01);
  assert.ok(Math.abs(frames[90][3] - .25) < .01);
  assert.equal(frames[5394][3], 1);
  assert.ok((await computeAudioSpectrum({ root, duration: 1, tracks: [] })).frames.every(row => !row.some(Boolean)));
  await assert.rejects(computeAudioSpectrum({ root, duration: 1, tracks: [{ src: '../click.wav' }] }), /相对路径/);
});

test('studio: longer phrases break down, return and resolve on the tonic', async t => {
  const outDir = await temp(t);
  const { plan, midiPath } = await synthesizeStudioBundle({ outDir, duration: 27, sampleRate: 16000,
    chords: ['Dm9', 'Fmaj7'], bpm: 119.5, mood: 'lofi', cues: [] });
  const rest = plan.sections.find(s => s.name === 'break');
  assert.ok(rest);
  const drums = plan.tracks.find(t => t.name === 'drums').notes;
  assert.ok(!drums.some(n => n.start >= Math.round(rest.start * 16000) && n.start < Math.round(rest.end * 16000)));
  assert.ok(drums.some(n => n.start >= Math.round(rest.end * 16000)));
  assert.equal(plan.tracks.find(t => t.name === 'bass').notes.at(-1).pitch, 38);
  checkMidi(await readFile(midiPath), plan);
});

const pattern = { frame: 1, tempo: 239, division: 16, steps: 13, repeats: 12,
  notes: [{ kind: 'hat', step: 1, lengthSteps: 1 }, { kind: 'kick', step: 2, lengthSteps: 1 }] };
const score = { fps: 10, patterns: [pattern] };

test('score: absolute 48 kHz steps survive sub-frame durations and repeated fractional beats', () => {
  const plan = buildScore(3, score);
  assert.equal(plan.events[0].frame, plan.events[1].frame);
  for (const [index, event] of plan.events.entries()) {
    const step = Math.floor(index / 2) * 13 + 1 + index % 2;
    assert.equal(event.startSample, 4800 + Math.round(step * 48000 * 60 / (239 * 16)));
    assert.equal(event.startSample + event.lengthSamples, 4800 + Math.round((step + 1) * 48000 * 60 / (239 * 16)));
  }
  assert.throws(() => buildScore(1, { fps: 10, patterns: [{ ...pattern, frame: 9, repeats: 1,
    notes: [{ kind: 'hat', step: 6, lengthSteps: 1 }] }] }), /超过工程上限/);
});

test('score: NumPy renderer observes precise note onset', async t => {
  const root = await temp(t);
  const pack = await composeStems({ root, duration: 3, score }).catch(error => {
    if (!error.message.includes('NumPy')) throw error;
    t.skip('No NumPy interpreter');
  });
  if (!pack) return;
  const data = await readFile(pack.tracks[0].path);
  assert.equal(data.length, 44 + pack.samples * 4);
  const first = 44 + pack.plan.events[0].startSample * 4;
  assert.ok(!data.subarray(44, first).some(Boolean));
  assert.ok(data.subarray(first, first + 40).some(Boolean));
});

test('studio: resource limits and cancellation leave no partial files', async t => {
  const outDir = await temp(t);
  for (const invalid of [{ duration: 181 }, { sampleRate: 1e9 }, { cues: Array(513) }, { scenes: Array(257) }])
    await assert.rejects(synthesizeStudioBundle({ outDir, ...invalid }));
  const controller = new AbortController();
  const task = synthesizeStudioBundle({ outDir, duration: 180, signal: controller.signal });
  setTimeout(() => controller.abort(), 25);
  await assert.rejects(task, { name: 'AbortError' });
  assert.deepEqual(await readdir(outDir), []);
});
