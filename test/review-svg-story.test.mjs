import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { openSvgStory } from './fixtures/open-svg-story.mjs';
import { crc32, deflateSync } from 'node:zlib';
import { mixPcm } from '../runtime/composition-quality.mjs';
import { availableChromium, closeCompositionBrowsers, readTimeline, withCompositionPage } from '../runtime/composition-render.mjs';
import { makeSvgStory } from '../runtime/composition-svg-story.mjs';
import { decodeSpectralSamples } from '../runtime/spectral-audio.mjs';

const ffmpeg = process.env.PIXELOOP_FFMPEG ?? 'ffmpeg';
const chromium = availableChromium();
const installed = command => spawnSync(command, ['--version'], { stdio: 'ignore', timeout: 5000 }).status === 0;
const hasFfmpeg = spawnSync(ffmpeg, ['-version'], { stdio: 'ignore', timeout: 5000 }).status === 0;
const sr = 16000;

function wave(seconds, channels, sample) {
  const wave = Buffer.alloc(44 + seconds * sr * channels * 2);
  wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(channels, 22);
  wave.writeUInt32LE(sr, 24); wave.writeUInt32LE(sr * channels * 2, 28);
  wave.writeUInt16LE(channels * 2, 32); wave.writeUInt16LE(16, 34);
  wave.write('data', 36); wave.writeUInt32LE(wave.length - 44, 40);
  for (let i = 0; i < seconds * sr; i++) {
    for (let c = 0; c < channels; c++)
      wave.writeInt16LE(Math.round(32767 * sample(i / sr, c)), 44 + (i * channels + c) * 2);
  }
  return wave;
}

function stillPng() {
  const chunk = (id, data) => {
    const header = Buffer.alloc(8), checksum = Buffer.alloc(4);
    header.writeUInt32BE(data.length); header.write(id, 4);
    checksum.writeUInt32BE(crc32(Buffer.concat([header.subarray(4), data])));
    return Buffer.concat([header, data, checksum]);
  };
  const hdr = Buffer.from([0, 0, 0, 2, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', hdr),
    chunk('IDAT', deflateSync(Buffer.from([0, 20, 200, 80, 90, 50, 180]))), chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function fixture(t, withAudio) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-svg-review-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'assets', 'authored.png'), stillPng());
  const sine = (time, hz) => .6 * Math.sin(2 * Math.PI * hz * time);
  if (withAudio) {
    await Promise.all([
      writeFile(join(root, 'assets', 'muted.wav'), wave(14, 1, t => sine(t, 181))),
      writeFile(join(root, 'assets', 'late.wav'), wave(4, 2, (t, c) => sine(t, t < 1 ? 173 : c ? 811 : 499))),
    ]);
  }
  const draft = {
    width: 640, height: 360, duration: 16, fps: 24,
    brand: { name: 'Authored Studio', style: 'graphite', palette: { surface: '#171622', text: '#ffffff', accent: '#a367e0' } },
    scenes: [
      { id: 'chart', title: 'Signed chart', layout: 'chart', frames: 48, motion: 'hold', transition: 'cut',
        asset: 'assets/authored.png', lines: ['Authored <copy> & ]]>'], chart: { domain: [-20, 80], unit: 'ms' },
        values: [{ label: 'Cold', value: -12 }, { label: 'Warm', value: 33.25 }],
        cues: [
          { startFrame: 1, endFrame: 3, text: '第一句。' },
          { startFrame: 3, endFrame: 5, text: '第二句。', punctuation: 'verbatim' },
        ] },
      { id: 'redline', title: 'Redline', layout: 'redline', frames: 48, motion: 'hold', transition: 'blend',
        caption: 'Redline caption',
        redline: { before: { headline: 'Original Dashboard' }, after: { headline: 'Edited Dashboard' } } },
      { id: 'flow', title: 'Vector flow', layout: 'flow', frames: 288, motion: 'hold', transition: 'cut',
        flow: { nodes: [{ id: 'src', label: 'Actual Source' }, { id: 'dst', label: 'Actual Destination' }] } },
    ],
    audio: withAudio ? [
      { src: 'assets/muted.wav', start: .375, offset: .5, duration: 13, gain: 0 },
      { src: 'assets/late.wav', start: 11.375, offset: 1.25, duration: 2.5, gain: .4 },
    ] : [],
  };
  await writeFile(join(root, 'composition.json'), JSON.stringify(draft));
  const film = await readTimeline(root);
  if (withAudio) {
    film.audio[1].duck = { origin: 11.375, attack: .1, release: .32, floor: .25, windows: [[12.1, 12.5]] };
  }
  return { root, film };
}

function embedded(xml, id) {
  const script = xml.match(new RegExp(`id="${id}">([\\s\\S]*?)</script>`));
  return script ? JSON.parse(script[1]) : null;
}

const rms = (pcm, a, b) => {
  const window = pcm.subarray(Math.round(a * sr), Math.round(b * sr));
  return Math.sqrt(window.reduce((sum, n) => sum + n * n, 0) / window.length);
};

test('SVG Story encodes the full placed mix, including mute, offset, gain, duck ramps and silence', { skip: !hasFfmpeg }, async t => {
  const { root, film } = await fixture(t, true);
  const story = await makeSvgStory(root, film, 'Audit <SVG>', { ffmpeg });
  assert.equal(story.type, 'image/svg+xml; charset=utf-8');
  assert.doesNotMatch(story.content, /<!\[CDATA\[/, 'Standalone stories must be safe to parse across stream boundaries');
  const meta = embedded(story.content, 'px-story-meta');
  assert.deepEqual(meta.scenes, JSON.parse(JSON.stringify(film.scenePlan.scenes.map(scene => ({
    ...scene, start: scene.startFrame / 24, end: scene.endFrame / 24,
  })))));
  assert.deepEqual(meta.captions.map(cue => [cue.startFrame, cue.endFrame]), [[1, 3], [3, 5], [48, 96]]);
  assert.equal(meta.audio.mode, 'mix');
  assert.deepEqual(meta.audio.tracks, film.audio);
  const spec = embedded(story.content, 'px-spectral-audio');
  assert.equal(spec.samples, 16 * sr);
  assert.equal(spec.sr, sr);
  assert.equal(spec.channels, 2);
  assert.ok(spec.right);
  const left = decodeSpectralSamples(spec);
  assert.equal(rms(left, 0, 11.30), 0);
  assert.equal(rms(left, 13.95, 16), 0);
  assert.ok(rms(left, 11.6, 11.9) > .15);
  assert.ok(rms(left, 12.2, 12.4) < rms(left, 11.6, 11.9) * .3);
  assert.ok(rms(left, 12.6, 12.7) > rms(left, 12.2, 12.4));
  assert.ok(rms(left, 12.6, 12.7) < rms(left, 13.0, 13.2));

  const mix = await mixPcm({ root, tracks: film.audio, duration: 16, ffmpeg, channels: 2, rate: sr });
  let dot = 0, power = 0, reconstructed = 0;
  for (let i = 0; i < left.length; i++) {
    const expected = mix.readFloatLE(i * 8);
    dot += expected * left[i];
    power += expected * expected;
    reconstructed += left[i] * left[i];
  }
  assert.ok(dot / Math.sqrt(power * reconstructed) > .98, 'decoded signal follows the shared placed mix');

  const muted = await makeSvgStory(root, { ...film, audio: film.audio.map(track => ({ ...track, gain: 0 })) }, undefined, { ffmpeg });
  const mutedSpec = embedded(muted.content, 'px-spectral-audio');
  assert.equal(embedded(muted.content, 'px-story-meta').audio.mode, 'mix');
  assert.equal(mutedSpec.samples, 16 * sr);
  assert.ok(decodeSpectralSamples(mutedSpec).every(n => n === 0));

  const noEmbed = await makeSvgStory(root, film, undefined, { embedSpectralAudio: false, ffmpeg: 'unused' });
  assert.equal(embedded(noEmbed.content, 'px-story-meta').audio.mode, 'disabled');
  assert.equal(embedded(noEmbed.content, 'px-spectral-audio'), null);
});

test('SVG Story refuses unsupported picture sources and decode failures rather than inventing a picture or track', async t => {
  const { root, film } = await fixture(t, false);
  await writeFile(join(root, 'index.html'), '<canvas id="authored-artwork"></canvas>');
  await assert.rejects(makeSvgStory(root, { ...film, scenePlan: null }), /custom HTML.*canvas.*regular video/);
  const altered = scene => ({ ...film, scenePlan: { ...film.scenePlan, scenes: [scene, ...film.scenePlan.scenes.slice(1)] } });
  const first = film.scenePlan.scenes[0];
  await assert.rejects(makeSvgStory(root, altered({ ...first, layout: 'stage3d' })), /stage3d.*regular video/);
  await assert.rejects(makeSvgStory(root, altered({ ...first, objects: [{ kind: 'ball' }] })), /canvas artwork.*regular video/);
  await assert.rejects(makeSvgStory(root, { ...film, soundBindings: [{}] }), /sound-driven picture bindings.*regular video/);
  await assert.rejects(makeSvgStory(root, altered({ ...first, voiceover: { path: 'assets/voice.wav' } })), /resolved narration placements/);
  await assert.rejects(makeSvgStory(root, { ...film, audio: [{ src: 'assets/missing.wav' }] }), /cannot read audio asset.*Re-import/);
  if (hasFfmpeg) {
    await writeFile(join(root, 'assets', 'malformed.wav'), 'not a WAV');
    await assert.rejects(makeSvgStory(root, { ...film, audio: [{ src: 'assets/malformed.wav' }] }, undefined, { ffmpeg }), /could not mix the placed audio/);
  }
  const aborted = AbortSignal.abort(new Error('Cancel this export'));
  await assert.rejects(makeSvgStory(root, film, undefined, { signal: aborted }), /Cancel this export/);
  const procedural = await makeSvgStory(root, film, undefined, { mood: 'ambient' });
  assert.equal(embedded(procedural.content, 'px-story-meta').audio.mode, 'procedural');
  assert.equal(embedded(procedural.content, 'px-story-meta').audio.bpm, 72);
  const quiet = await makeSvgStory(root, film, undefined, { proceduralAudio: false });
  assert.equal(embedded(quiet.content, 'px-story-meta').audio.mode, 'silent');
});

function installTestAudio() {
  const h = window.svgAudioTest = { now: 0, state: 'suspended', created: 0, starts: [], stops: 0, oscillators: 0, promises: [] };
  const frameCallbacks = new Map();
  let next = 0;
  window.requestAnimationFrame = callback => { frameCallbacks.set(++next, callback); return next; };
  window.cancelAnimationFrame = id => frameCallbacks.delete(id);
  h.frame = time => {
    h.now = time;
    const callbacks = [...frameCallbacks.values()];
    frameCallbacks.clear();
    callbacks.forEach(callback => callback(999999));
  };
  h.running = time => { h.now = time; h.state = 'running'; h.promises.splice(0).forEach(resolve => resolve()); };
  const node = () => ({ connect() {}, disconnect() {} });
  window.AudioContext = class {
    constructor() { h.created++; this.destination = {}; }
    get currentTime() { return h.now; }
    get state() { return h.state; }
    resume() { return new Promise(resolve => h.promises.push(resolve)); }
    createAnalyser() { return { ...node(), frequencyBinCount: 32, getByteFrequencyData() {} }; }
    createGain() { return { ...node(), gain: {} }; }
    createBuffer(channels, samples, rate) {
      h.buffer = { duration: samples / rate, channels, pcm: [], copyToChannel(pcm, c) { this.pcm[c] = pcm; } };
      return h.buffer;
    }
    createBufferSource() { return { ...node(), start(...args) { h.starts.push(args); }, stop() { h.stops++; } }; }
    createOscillator() { h.oscillators++; throw new Error('No procedural sound on an authored mix'); }
  };
}

test('standalone browser story retains the scene DOM, frame captions and the AudioContext clock', {
  skip: !hasFfmpeg || !installed(chromium), timeout: 30_000,
}, async t => {
  const { root, film } = await fixture(t, true);
  const story = await makeSvgStory(root, film, 'Audit <SVG>', { ffmpeg });
  await writeFile(join(root, 'story.svg'), story.content);
  const readChart = `(() => {
    const scene=document.querySelector('[data-pixeloop-scene="chart"]');
    const rows=[...scene.querySelectorAll('.chart-row')];
    const img=scene.querySelector('img');
    return {
      title:scene.querySelector('h1').textContent, copy:scene.querySelector('.lines').textContent,
      background:getComputedStyle(scene).backgroundColor, labelX:rows[0].firstChild.getBoundingClientRect().left,
      values:rows.map(row=>[row.querySelector('strong').textContent,row.querySelector('.bar').style.cssText]),
      image:[img.naturalWidth,img.naturalHeight],
    };
  })()`;
  try {
    await withCompositionPage({ root, film: { ...film, audio: [] }, chromium, signal: AbortSignal.timeout(25_000) }, async ({ call, evaluate }) => {
      const expectedChart = await evaluate(readChart);
      await openSvgStory({ call, evaluate }, 'story.svg');
      await evaluate(`(${installTestAudio.toString()})();`);
      const seek = at => evaluate(`(async()=>{await pixeloopSvgSeek(${at});
        const svg=document.documentElement;
        const caption=document.querySelector('#px-caption-text');
        return { frame:Number(svg.dataset.frame), caption:caption.parentElement.hidden ? null : caption.textContent };
      })()`);
      assert.deepEqual(await seek(0), { frame: 0, caption: null });
      assert.deepEqual(await seek(1 / 24), { frame: 1, caption: '第一句' });
      assert.deepEqual(await seek(2 / 24), { frame: 2, caption: '第一句' });
      assert.deepEqual(await seek(3 / 24), { frame: 3, caption: '第二句。' });
      assert.deepEqual(await seek(5 / 24), { frame: 5, caption: null });
      assert.deepEqual(await evaluate(readChart), expectedChart);
      assert.equal(await evaluate(`document.querySelector('#scene-chart img').getAttribute('src').startsWith('data:image/png;base64,')`), true);

      const redline = () => evaluate(`document.querySelector('#scene-redline .px-rl-app [data-pixeloop-read]').textContent`);
      assert.deepEqual(await seek(2), { frame: 48, caption: 'Redline caption' });
      assert.equal(await redline(), 'Original Dashboard');
      const opacity = () => evaluate(`Number(document.querySelector('#scene-redline').style.opacity)`);
      assert.equal(await opacity(), 0);
      await seek(50 / 24);
      const faded = await opacity();
      assert.ok(Math.abs(faded - 2 / film.scenePlan.scenes[1].fade) < 1e-5, `unexpected blend opacity: ${faded}`);
      await seek(3.96);
      assert.equal(await redline(), 'Edited Dashboard');
      await seek(2);
      assert.equal(await redline(), 'Original Dashboard');
      assert.deepEqual(await seek(4), { frame: 96, caption: null });
      assert.equal(await evaluate(`document.querySelector('#scene-flow path').namespaceURI`), 'http://www.w3.org/2000/svg');
      assert.equal(await evaluate(`document.querySelector('#scene-flow .px-flow-node text').textContent`), 'Actual Source');
      assert.equal(await evaluate(`document.querySelectorAll('#px-picture canvas').length`), 0);
      assert.equal(await evaluate('svgAudioTest.created'), 0, 'paused seeks never create an audio context');
      assert.deepEqual(await seek(16), { frame: 384, caption: null });

      const d = "document.getElementById('px-play-toggle')";
      const click = `${d}.dispatchEvent(new Event('click'));`;
      const startsAt = async (when, offset, span) => {
        const [start, ...range] = await evaluate('svgAudioTest.starts.at(-1)');
        assert.ok(Math.abs(start - when) < 1e-8);
        assert.deepEqual(range, [offset, span]);
      };
      await seek(11.5);
      await evaluate(`${click}${click}svgAudioTest.running(70);`);
      assert.equal(await evaluate('svgAudioTest.starts.length'), 0, 'a pending AudioContext resume cannot start sound after pause');
      await evaluate(click);
      await startsAt(70.02, 11.5, 4.5);
      const nodePCM = decodeSpectralSamples(embedded(story.content, 'px-spectral-audio'));
      const i = Math.round(11.5 * sr);
      assert.deepEqual(await evaluate(`Array.from(svgAudioTest.buffer.pcm[0].slice(${i},${i + 8}))`), Array.from(nodePCM.slice(i, i + 8)));
      const time = () => evaluate('Number(document.documentElement.dataset.time)');
      await evaluate('svgAudioTest.frame(70.52)');
      assert.ok(Math.abs((await time()) - 12) < 1e-8, 'RAF timestamps do not drive audio playback');
      await seek(13);
      await startsAt(70.54, 13, 3);
      assert.equal(await evaluate('svgAudioTest.stops'), 1);
      await evaluate(`svgAudioTest.now = 70.79; ${click}`);
      assert.ok(Math.abs((await time()) - 13.25) < 1e-8, 'pause reads the audio clock between animation frames');
      assert.equal(await evaluate('svgAudioTest.stops'), 2);
      await seek(15.75);
      await evaluate('svgAudioTest.frame(80)');
      assert.equal(await time(), 15.75);
      assert.equal(await evaluate('svgAudioTest.starts.length'), 2);
      await evaluate(click);
      await startsAt(80.02, 15.75, .25);
      await evaluate('svgAudioTest.frame(80.5)');
      assert.equal(await time(), 16);
      assert.equal(await evaluate('document.documentElement.dataset.playback'), 'paused');
      assert.equal(await evaluate('svgAudioTest.stops'), 3);
      assert.equal(await evaluate('svgAudioTest.oscillators'), 0);
    });
  } finally {
    await closeCompositionBrowsers();
  }
});
