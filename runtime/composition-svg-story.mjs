import { formatCaption } from './composition-captions.mjs';
import { sceneCaptions } from './composition-scenes.mjs';
import { Invalid } from './domain.mjs';
import { spectralDecoderSource } from './spectral-audio.mjs';
import { storyAudioTransport, svgStoryAudio } from './svg-story-audio.mjs';
import { svgStoryPicture } from './svg-story-picture.mjs';

const xml = value => String(value)
  .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

// A streamed SVG can arrive in the middle of a CDATA section. Use XML
// text for executable code and JSON escapes for embedded user content.
function json(id, value) {
  const data = JSON.stringify(value)
    .replaceAll('&', '\\u0026').replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  return `<script type="application/json" id="${id}">${data}</script>`;
}

function storyCaptions(film, plan) {
  const { fps, duration } = film;
  const mode = film.captionPunctuation ?? film.captionChecks?.punctuation ?? 'clean';
  const cues = film.captionChecks?.cues ?? sceneCaptions(plan, fps).map(cue => ({
    ...cue, text: formatCaption(cue.text, cue.punctuation ?? mode),
  }));
  if (!Array.isArray(cues) || cues.length > 120) throw new Invalid('SVG Story accepts up to 120 caption cues.');
  let end = 0;
  return cues.map(cue => {
    if (![cue.start, cue.end].every(Number.isFinite) || cue.start < end || cue.start >= cue.end || cue.end > duration ||
        typeof cue.text !== 'string')
      throw new Invalid('SVG Story captions must be ordered, non-overlapping and on the project clock.');
    end = cue.end;
    return { ...cue, startFrame: Math.ceil(cue.start * fps - 1e-8), endFrame: Math.ceil(cue.end * fps - 1e-8) };
  });
}

/**
 * Single-file browser SVG (live XHTML and SVG, not flattened to images).
 * Authored audio is the placed stereo mix, encoded at 16 kHz. Turning off
 * embedSpectralAudio suppresses that mix, never substitutes music. Legacy
 * mood/auto-SFX playback applies only if there are no tracks; set
 * proceduralAudio:false to export those projects silently too.
 */
export async function makeSvgStory(root, film, title = 'Pixeloop SVG Story', {
  mood = 'keynote', embedSpectralAudio = true, proceduralAudio = true, ffmpeg = 'ffmpeg', signal,
} = {}) {
  signal?.throwIfAborted();
  const { width, height, fps, duration } = film;
  const frames = Math.round(fps * duration);
  if (![width, height].every(side => Number.isInteger(side) && side >= 2 && side <= 4096) ||
      !Number.isInteger(fps) || fps < 1 || fps > 120 ||
      !Number.isFinite(duration) || duration < 1 || duration > 180 || Math.abs(fps * duration - frames) > 1e-7)
    throw new Invalid('SVG Story needs a valid project size (up to 4096 px), frame rate (1–120 fps) and whole-frame duration (1–180 s).');
  const picture = await svgStoryPicture(root, film, signal);
  const { scenes, ...scenePlan } = picture.plan;
  const captions = storyCaptions(film, picture.plan);
  const { score: audio, spectral } = await svgStoryAudio(root, film, scenes, { mood, proceduralAudio, embedSpectralAudio, ffmpeg, signal });
  signal?.throwIfAborted();
  const meta = {
    width, height, duration, fps, frames, scenePlan,
    scenes: scenes.map(scene => ({ ...scene, start: scene.startFrame / fps, end: scene.endFrame / fps })),
    captions, captionPunctuation: film.captionPunctuation ?? 'clean', audio,
  };
  const accent = /^#[0-9a-f]{6}$/i.test(scenePlan.brand.accent) ? scenePlan.brand.accent : '#92bcff';
  // Keep the entire canonical picture at its authored dimensions. The small
  // vector controls are overlaid and can be hidden for a clean browser capture.
  const scale = Math.min(1, width / 580, height / 320);
  const dotStep = Math.min(15, 260 / scenes.length);
  const dots = scenes.map((scene, i) => `<circle class="px-ch-dot px-hud-btn" data-frame="${scene.startFrame}" data-seek="${scene.startFrame / fps}" cx="${i * dotStep}" cy="0" r="${Math.min(3, dotStep * 0.38)}" fill="${accent}"><title>${xml(scene.title)}</title></circle>`).join('');
  const bars = Array.from({ length: 16 }, (_, i) =>
    `<rect class="px-eq-bar" x="${i * 4}" y="-2" width="2.5" height="2" rx="1" fill="${accent}"/>`).join('');
  const playLabel = ['mix', 'procedural'].includes(audio.mode) ? 'Play with sound' : 'Play';
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" id="px-svg-story" data-duration="${duration}" data-fps="${fps}">
  <title>${xml(title)}</title>
  <desc>A browser SVG with live Pixeloop scene text, CSS and vector artwork, project-clock captions, and optional Web Audio. Open it directly in a modern browser.</desc>
  <style>${xml(picture.style + `
    #px-hud { font: 12px system-ui, sans-serif; fill: #fff; }
    .px-hud-btn { cursor: pointer; }
    #px-scrub-hit { cursor: ew-resize; }
  `)}</style>
  <foreignObject id="px-scenes" width="${width}" height="${height}">
    <div xmlns="http://www.w3.org/1999/xhtml" id="px-picture"><main id="stage"/></div>
  </foreignObject>
  <g id="px-hud">
    <g id="px-eq-bars" transform="translate(${8 * scale} ${height - 12 * scale}) scale(${scale})">${bars}</g>
    <g id="px-chapter-dots" transform="translate(${width / 2 - (scenes.length - 1) * dotStep * scale / 2} ${height - 15 * scale}) scale(${scale})">${dots}</g>
    <g transform="translate(${width - 210 * scale} ${height - 10 * scale}) scale(${scale})">
      <text id="px-time-readout" text-anchor="end" y="-7" stroke="#101016" stroke-width="2.5" paint-order="stroke">0.0s / ${duration.toFixed(1)}s</text>
      <g id="px-play-toggle" class="px-hud-btn" role="button" tabindex="0" transform="translate(9 -23)">
        <rect width="193" height="23" rx="11.5" fill="#16161e" opacity=".92"/>
        <text id="px-play-label" x="96.5" y="16" text-anchor="middle">${playLabel}</text>
      </g>
    </g>
    <rect x="0" y="${height - 5 * scale}" width="${width}" height="${5 * scale}" fill="#24242b"/>
    <rect id="px-progress-fill" x="0" y="${height - 5 * scale}" width="0" height="${5 * scale}" fill="${accent}"/>
    <rect id="px-scrub-hit" x="0" y="${height - 9 * scale}" width="${width}" height="${9 * scale}" fill="transparent"/>
  </g>
  ${json('px-story-meta', meta)}
  ${json('px-picture-assets', picture.assets)}
  ${spectral ? json('px-spectral-audio', spectral) : ''}
  <script>${xml(picture.script)}</script>
  <script>${xml(`(${svgStoryPlayer.toString()})(${storyAudioTransport.toString()},${spectralDecoderSource()});`)}</script>
</svg>\n`;
  return { content: svg, type: 'image/svg+xml; charset=utf-8' };
}

function svgStoryPlayer(audioTransport, decodeSpectral) {
  const get = id => document.getElementById(id);
  const meta = JSON.parse(get('px-story-meta').textContent);
  const { duration, fps, frames, width, scenes, captions } = meta;
  const spectral = get('px-spectral-audio');
  const audio = audioTransport(meta.audio, spectral && JSON.parse(spectral.textContent), decodeSpectral);
  const root = get('px-svg-story');
  const progress = get('px-progress-fill'), timeReadout = get('px-time-readout'), playLabel = get('px-play-label');
  const caption = get('caption');
  caption.id = 'px-caption-layer';
  const captionText = document.createElementNS('http://www.w3.org/1999/xhtml', 'span');
  captionText.id = 'px-caption-text';
  const dots = [...get('px-chapter-dots').children];
  const bars = [...get('px-eq-bars').children];
  const hasSound = ['mix', 'procedural'].includes(meta.audio.mode);
  let time = 0, frameKey = -1, state = 'paused', animation, generation = 0;
  let audioClock, clockStart, timelineStart;
  const clamp = value => Math.min(duration, Math.max(0, value));
  const clock = () => audioClock ? audioClock.currentTime : performance.now() / 1000;
  const position = () => state === 'playing' ? clamp(timelineStart + Math.max(0, clock() - clockStart)) : time;

  function showState() {
    root.dataset.playback = state;
    playLabel.textContent = state === 'playing' ? root.dataset.audioUnavailable ? 'Pause (no audio)' : 'Pause' : state === 'starting' ? 'Cancel play'
      : root.dataset.audioUnavailable ? 'Play (audio unavailable)' : hasSound ? 'Play with sound' : 'Play';
  }
  function pictureFailed() {
    root.dataset.pictureError = 'true';
    const title = get('px-picture');
    const warning = document.createElementNS('http://www.w3.org/1999/xhtml', 'p');
    warning.style.cssText = 'position:absolute;z-index:200;top:0;left:0;background:#16161e;color:#fff;padding:.5em';
    warning.textContent = 'The embedded SVG Story picture could not be loaded.';
    if (!title.querySelector('.px-picture-error')) {
      warning.className = 'px-picture-error';
      title.append(warning);
    }
  }
  function paint(target, force = false) {
    time = target;
    const tick = time === duration ? frames : Math.min(frames - 1, Math.floor(time * fps + 1e-7));
    const frame = Math.min(tick, frames - 1);
    root.dataset.frame = tick;
    root.dataset.time = time;
    progress.setAttribute('width', width * time / duration);
    timeReadout.textContent = time.toFixed(1) + 's / ' + duration.toFixed(1) + 's';
    if (force || frameKey !== tick) {
      frameKey = tick;
      const active = scenes.findIndex(scene => frame < scene.endFrame);
      const scene = scenes[active];
      if (scene.link.type === 'morph' && frame < scene.startFrame + scene.fade) {
        // The canonical FLIP samples geometry; do not measure last seek's
        // transform on the incoming node.
        const incoming = get('scene-' + scene.id);
        incoming.querySelectorAll('[data-morph-id],h1,.name').forEach(node => {
          node.style.transform = '';
          node.style.opacity = '';
        });
        incoming.querySelector('h1')?.style.removeProperty('translate');
      }
      // Supported picture guides draw synchronously; the canonical frame API
      // returns a Promise so it can also serve video/WebGL in regular exports.
      Promise.resolve(window.pixeloopFrame(frame / fps)).catch(pictureFailed);
      const cue = captions.find(line => line.startFrame <= tick && tick < line.endFrame);
      captionText.textContent = cue?.text ?? '';
      caption.replaceChildren(captionText);
      caption.hidden = !cue;
      dots.forEach((dot, i) => dot.setAttribute('opacity', i === active ? '1' : '.46'));
    }
    const spectrum = state === 'playing' && audioClock && audioClock.state === 'running' ? audio.spectrum() : null;
    bars.forEach((bar, i) => {
      const h = 2 + Math.round((spectrum?.[i] ?? 0) * 13 / 255);
      bar.setAttribute('height', h);
      bar.setAttribute('y', -h);
    });
  }

  function cancelRun() {
    generation++;
    window.cancelAnimationFrame(animation);
    audio.stop();
    audioClock = null;
  }
  function pause(at = position()) {
    cancelRun();
    state = 'paused';
    paint(at);
    showState();
  }
  function nextFrame() {
    if (state !== 'playing') return;
    const at = position();
    if (at >= duration) {
      pause(duration);
      return;
    }
    paint(at);
    animation = window.requestAnimationFrame(nextFrame);
  }
  const picture = get('px-picture');
  const ready = Promise.all([document.fonts?.ready, ...[...picture.querySelectorAll('img')].map(img => img.decode())])
    .then(() => paint(time, true), pictureFailed);
  async function play(at) {
    cancelRun();
    const run = generation;
    state = 'starting';
    paint(at);
    showState();
    let context;
    try {
      context = audio.prepare();
      // Start resume directly in the user gesture, before awaiting assets.
      await Promise.all([context?.state !== 'running' ? context?.resume() : undefined, ready]);
      if (run !== generation) return;
      if (context?.state !== 'running') context = null;
      if (context) {
        audio.cueMix();
        // Reconstruction happens before taking the anchor. Leave a small lead
        // time for scheduling, and hold the picture until the same anchor.
        clockStart = context.currentTime + 0.02;
        audio.start(clockStart, at, duration);
        audioClock = context;
      }
    } catch {
      if (run !== generation) return;
      audio.stop();
    }
    if (!audioClock) {
      if (hasSound) root.dataset.audioUnavailable = 'true';
      clockStart = performance.now() / 1000;
    } else {
      delete root.dataset.audioUnavailable;
    }
    timelineStart = at;
    state = 'playing';
    showState();
    nextFrame();
  }
  function seek(target) {
    const next = Number(target);
    if (!Number.isFinite(next)) return ready;
    const at = clamp(next);
    if (state === 'paused' || at === duration) pause(at);
    else void play(at);
    return ready;
  }
  function toggle() {
    if (state !== 'paused') pause();
    else void play(time === duration ? 0 : time);
  }
  get('px-play-toggle').addEventListener('click', toggle);
  get('px-scrub-hit').addEventListener('click', event => {
    const local = new DOMPoint(event.clientX, event.clientY).matrixTransform(root.getScreenCTM().inverse());
    seek(local.x / width * duration);
  });
  dots.forEach(dot => dot.addEventListener('click', () => seek(Number(dot.dataset.frame) / fps)));
  window.addEventListener('keydown', event => {
    if (event.code === 'Space' || (event.code === 'Enter' && event.target === get('px-play-toggle'))) {
      event.preventDefault();
      toggle();
    } else if (event.code === 'ArrowRight' || event.code === 'ArrowLeft') {
      event.preventDefault();
      seek(position() + (event.code === 'ArrowRight' ? 1 : -1));
    }
  });
  window.addEventListener('pagehide', () => pause());
  window.pixeloopSvgSeek = seek;
  paint(0);
  showState();
}
