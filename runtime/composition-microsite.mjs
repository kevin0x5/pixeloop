import { computeAudioSpectrum } from './synth-engine.mjs';
import { reactsToMix, soundMotionScript } from './sound-motion.mjs';
import { kitClientScript, vibeStyle } from './composition-kit.mjs';
import { filmFontCSS } from './film-fonts.mjs';
import { brandStyle } from './composition-brand.mjs';
import { captionRenderer, formatCaption } from './composition-captions.mjs';
import { htmlAttr, makeOfflineStage, scriptJSON } from './composition-offline.mjs';
import { installFixedStep } from './composition-pixels.mjs';
import { mediaFrame } from './composition-render.mjs';
import { reviewTimeline } from './composition-review-timeline.mjs';
import { installSoundBindings } from './composition-sound-binding.mjs';
import { solveJoint } from './object-motion.mjs';

const offlinePolicy = "default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; font-src data:; connect-src data: blob:; base-uri 'none'; form-action 'none'";

// Runs in the authored document, at the same logical dimensions as capture.
function installStage(videoFrame) {
  const issues = window.__pixeloopOfflineIssues = new Set();
  const report = detail => {
    if (issues.size >= 4 || issues.has(detail)) return;
    issues.add(detail);
    window.dispatchEvent(new CustomEvent('pixeloop-offline-error', { detail }));
  };
  window.addEventListener('securitypolicyviolation', event => report('素材未离线嵌入：' + event.effectiveDirective));
  window.addEventListener('error', event => {
    report(event.message || '素材加载失败：' + (event.target?.tagName ?? '未知素材'));
  }, true);
  window.addEventListener('unhandledrejection', event => report(event.reason?.message ?? '画面脚本未能执行。'));
  document.fonts?.addEventListener('loadingerror', () => report('离线字体无法解码。'));

  const getContext = HTMLCanvasElement.prototype.getContext;
  const glContexts = new Set();
  HTMLCanvasElement.prototype.getContext = function(type, options) {
    if (!['webgl', 'webgl2', 'experimental-webgl'].includes(type)) return getContext.call(this, type, options);
    const gl = getContext.call(this, type, { preserveDrawingBuffer: true, ...options });
    if (gl) glContexts.add(gl);
    return gl;
  };
  const seekAnimations = time => {
    for (const anim of document.getAnimations?.() ?? []) {
      try { anim.pause(); anim.currentTime = time * 1000; } catch {}
    }
    try { window.gsap?.globalTimeline?.pause().time(time); } catch {}
    for (const timeline of Object.values(window.__timelines ?? {})) {
      try {
        timeline?.pause?.();
        if (typeof timeline?.time === 'function') timeline.time(time);
        else timeline?.seek?.(time);
      } catch {}
    }
    for (const anim of window.lottie?.getRegisteredAnimations?.() ?? []) {
      try { anim.goToAndStop(time * (anim.frameRate || 30), true); } catch {}
    }
  };
  window.pixeloopPointer = { x: 0, y: 0 };
  let ready, firstDraw = true;
  window.__pixeloopOfflineDraw = async (time, pointer) => {
    ready ??= (async () => {
      await document.fonts?.ready;
      const images = [...document.images].filter(img =>
        img.currentSrc || img.getAttribute('src') || img.getAttribute('srcset') || img.closest('picture')?.querySelector('source[srcset]'));
      await Promise.all(images.map(img => {
        img.loading = 'eager';
        return img.decode();
      }));
      if (typeof window.pixeloopFrame !== 'function') {
        if (!document.getAnimations?.().length && !window.gsap?.globalTimeline && !window.__timelines && !window.lottie) {
          throw new Error('缺少 window.pixeloopFrame(seconds)。');
        }
        window.pixeloopFrame = () => {}; // CSS/WAAPI-only composition.
      }
    })();
    await ready;
    window.pixeloopPointer = pointer;
    seekAnimations(time);
    await window.pixeloopDrawFrame(time);
    // The first draw can insert the only text using an embedded font.
    // Resolve its layout before publishing the frame to the outer player.
    if (firstDraw && document.fonts?.size) {
      void document.documentElement.offsetHeight;
    }
    if (document.fonts?.status === 'loading') await document.fonts.ready;
    firstDraw = false;
    for (const video of document.querySelectorAll('video[data-start],video[data-pixeloop-cue]')) {
      if (video.networkState === HTMLMediaElement.NETWORK_NO_SOURCE ||
          (!video.getAttribute('src') && !video.querySelector('source[src]'))) {
        throw new Error('影片素材缺失，或浏览器不支持这个影片格式。');
      }
    }
    await videoFrame(time);
    for (const gl of glContexts) if (!gl.isContextLost()) gl.finish();
  };
}

function stageSetup(film, frames, motion) {
  // The srcdoc has the same no-network rule as capture. Unknown dynamically
  // constructed dependencies surface as playback errors instead of falling back
  // to the network or adjacent files.
  return `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${offlinePolicy}">`
    + (!film.scenePlan&&film.typefaces?'<style>'+filmFontCSS(film.typefaces)+'</style>':'')
    + brandStyle(film.palette) + (film.vibe ? vibeStyle(film.vibe) : '') + `<script>
    (${installStage.toString()})(${mediaFrame});
    ${motion}
    ${kitClientScript(film.width, film.height, film.vibe,film.actionCamera,film.actionBeats,film.fps,film.typefaces,film.sketchVersion)}
    window.pixeloopJoint=${solveJoint.toString()};
    window.pixeloopBrand=Object.freeze(${scriptJSON(film.palette ?? {})});
    window.pixeloopFacts=Object.freeze(${scriptJSON(film.facts ?? {})});
    window.pixeloopAudioEvents=Object.freeze(${scriptJSON(film.audioEvents ?? [])});
    window.pixeloopCues=Object.freeze(${scriptJSON(film.avCues ?? {})});
    window.pixeloopCaptions=Object.freeze(${scriptJSON(film.captionChecks?.cues ?? [])});
    window.pixeloopDrawFrame=(${captionRenderer.toString()})(${formatCaption.toString()},window.pixeloopCaptions,${scriptJSON(film.captionPunctuation ?? 'clean')});
    (${installSoundBindings.toString()})(${scriptJSON(film.soundBindings ?? [])});
    ${film.frameMode === 'replay' ? `(${installFixedStep.toString()})(${film.fps},${frames});` : ''}
  </script>`;
}

// Serialize asynchronous draws and video seeks. While one is running, only the
// newest requested frame/pointer is kept; stale callbacks never finish last.
function connectStage(stage, fps, onLoad) {
  const errorBox = document.getElementById('px-offline-error');
  const report = error => {
    errorBox.textContent = '离线播放问题：' + String(error?.message ?? error).slice(0, 240);
    errorBox.hidden = false;
  };
  const loaded = new Promise((resolve, reject) => {
    const done = () => {
      try {
        const doc = stage.contentDocument, win = stage.contentWindow;
        if (doc?.URL === 'about:blank') return;
        stage.removeEventListener('load', done);
        if (typeof win?.__pixeloopOfflineDraw !== 'function') throw new Error('未能初始化离线画面。');
        win.addEventListener('pixeloop-offline-error', event => report(event.detail));
        for (const issue of win.__pixeloopOfflineIssues) report(issue);
        onLoad?.(win);
        resolve(win);
      } catch (error) { reject(error); }
    };
    stage.addEventListener('load', done);
    if (stage.contentDocument?.readyState === 'complete') done();
  });
  let pending, active, rendered, running = false;
  async function drain() {
    running = true;
    try {
      const win = await loaded;
      while (pending) {
        active = pending;
        pending = null;
        try {
          await win.__pixeloopOfflineDraw(active.frame / fps, active.pointer);
          stage.dataset.frame = String(active.frame);
          rendered = active;
        } catch (error) { report(error); }
        active = null;
      }
    } catch (error) { report(error); }
    finally { running = false; }
  }
  return (frame, x = 0, y = 0) => {
    const last = pending ?? active ?? rendered;
    if (last?.frame === frame && last.pointer.x === x && last.pointer.y === y) return;
    pending = { frame, pointer: { x, y } };
    if (!running) void drain();
  };
}

function scrollPlayer({ fps, frames, chapters, width, height }, connect) {
  const stage = document.getElementById('px-ms-viewport'), nav = document.getElementById('px-ms-nav');
  const label = document.getElementById('px-ms-label'), fill = document.querySelector('#px-ms-bar i');
  const pointer = !matchMedia('(prefers-reduced-motion: reduce), (pointer: coarse)').matches;
  const scrollLimit = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);
  let snap = null, current = 0, x = 0, y = 0;
  function render() {
    const progress = Math.max(0, Math.min(1, scrollY / scrollLimit()));
    if (snap?.top !== scrollY) snap = null;
    const frame = snap?.frame ?? Math.min(frames - 1, Math.floor(progress * frames));
    current = chapters.findIndex(ch => ch.startFrame <= frame && frame < ch.endFrame);
    label.textContent = chapters[current].title;
    fill.style.width = (progress * 100).toFixed(1) + '%';
    dots.forEach((button, i) => button.setAttribute('aria-current', String(i === current)));
    draw(frame, x, y);
  }
  const dots = chapters.map(ch => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'px-ms-dot';
    button.title = ch.title;
    button.setAttribute('aria-label', ch.title);
    button.onclick = () => {
      // Scroll coordinates are integer CSS pixels, not film frames. Keep the
      // exact chapter frame at the snapped coordinate until the next free scroll.
      const top = Math.round(ch.startFrame / frames * scrollLimit());
      snap = { top, frame: ch.startFrame };
      scrollTo(0, top);
      render();
    };
    nav.append(button);
    return button;
  });
  function keys(event) {
    if (event.defaultPrevented || event.target?.closest?.('input,textarea,select,[contenteditable]')) return;
    const delta = ({ ArrowDown: 1, PageDown: 1, ArrowUp: -1, PageUp: -1 })[event.key];
    if (!delta) return;
    const next = Math.max(0, Math.min(chapters.length - 1, current + delta));
    if (next !== current) { event.preventDefault(); dots[next].click(); }
  }
  function move(event) {
    x = 2 * event.clientX / Math.max(1, this.innerWidth) - 1;
    y = 2 * event.clientY / Math.max(1, this.innerHeight) - 1;
    render();
  }
  const draw = connect(stage, fps, win => {
    win.addEventListener('keydown', keys);
    if (pointer) win.addEventListener('pointermove', move, { passive: true });
    win.addEventListener('wheel', event => {
      if (event.defaultPrevented || event.ctrlKey) return;
      event.preventDefault();
      scrollBy(0, event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1));
    }, { passive: false });
  });
  const fit = () => {
    stage.style.setProperty('--scale', Math.min(innerWidth / width, innerHeight / height));
    render();
  };
  window.addEventListener('resize', fit);
  window.addEventListener('scroll', render, { passive: true });
  window.addEventListener('keydown', keys);
  if (pointer) window.addEventListener('pointermove', move, { passive: true });
  fit();
}

function coursePlayer({ fps, frames, chapters, width, height }, connect) {
  const stage = document.getElementById('px-ex-vp'), canvas = document.getElementById('px-ex-canvas');
  const play = document.getElementById('px-ex-play'), speed = document.getElementById('px-ex-speed');
  const scrub = document.getElementById('px-ex-scrub'), time = document.getElementById('px-ex-time');
  const steps = document.getElementById('px-ex-steps'), draw = connect(stage, fps);
  const speeds = [0.5, 1, 1.5, 2];
  const last = frames - 1, duration = (frames / fps).toFixed(2);
  let frame = 0, playing = false, raf = 0, anchorTime = 0, anchorFrame = 0, speedIndex = 1;
  const setFrame = next => {
    frame = Math.max(0, Math.min(last, next));
    scrub.value = String(frame);
    const stamp = (frame / fps).toFixed(3) + 's';
    time.textContent = stamp + ' / ' + duration + 's';
    scrub.setAttribute('aria-valuetext', stamp + ' · 第 ' + (frame + 1) + ' 帧');
    buttons.forEach((button, i) => {
      const active = frame >= chapters[i].startFrame && frame < chapters[i].endFrame;
      button.classList.toggle('active', active);
      button.setAttribute('aria-current', String(active));
    });
    draw(frame);
  };
  const stop = (ended = false) => {
    playing = false;
    cancelAnimationFrame(raf);
    play.textContent = ended ? '↺ 重播' : '▶ 播放';
  };
  const buttons = chapters.map((ch, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'px-ex-btn';
    button.textContent = (i + 1) + '. ' + ch.title;
    button.onclick = () => { stop(); setFrame(ch.startFrame); };
    steps.append(button);
    return button;
  });
  const clock = now => anchorFrame + Math.max(0, now - anchorTime) * fps * speeds[speedIndex] / 1000;
  const tick = now => {
    if (!playing) return;
    const position = clock(now);
    setFrame(Math.floor(position));
    if (position >= frames) stop(true);
    else raf = requestAnimationFrame(tick);
  };
  play.onclick = () => {
    if (playing) { stop(); return; }
    if (frame === last) setFrame(0);
    anchorFrame = frame;
    anchorTime = performance.now();
    playing = true;
    play.textContent = '⏸ 暂停';
    raf = requestAnimationFrame(tick);
  };
  speed.onclick = () => {
    if (playing) {
      const now = performance.now();
      anchorFrame = clock(now);
      anchorTime = now;
    }
    speedIndex = (speedIndex + 1) % speeds.length;
    speed.textContent = speeds[speedIndex].toFixed(1) + '×';
  };
  scrub.oninput = () => {
    setFrame(scrub.valueAsNumber);
    anchorFrame = frame;
    anchorTime = performance.now();
  };
  const fit = () => stage.style.setProperty('--scale', Math.max(.01, Math.min((canvas.clientWidth - 24) / width, (canvas.clientHeight - 24) / height)));
  new ResizeObserver(fit).observe(canvas);
  fit();
  setFrame(0);
}

const commonStyle = `
  html,body{margin:0;background:#030712;color:#e2e8f0;font-family:-apple-system,"PingFang SC",system-ui,sans-serif}
  .px-stage{display:block;position:absolute;left:50%;top:50%;border:0;transform:translate(-50%,-50%) scale(var(--scale,1));box-shadow:0 28px 80px rgba(0,0,0,.68)}
  #px-offline-error{position:fixed;z-index:3;top:12px;left:12px;right:12px;margin:0;padding:9px 14px;border-radius:9px;background:#781e1e;color:white;font-size:13px}
  .px-audio-note{font-size:12px;opacity:.8}
`;
const scrollStyle = `
  #px-ms-stage-wrap{position:fixed;inset:0;overflow:hidden}
  #px-ms-nav{position:fixed;right:20px;top:50%;transform:translateY(-50%);display:grid;gap:10px;padding:12px 10px;max-height:calc(100vh - 60px);overflow-y:auto;overscroll-behavior:contain;border-radius:999px;background:#040915bb;border:1px solid #94a3b842}
  .px-ms-dot{width:10px;height:10px;border-radius:50%;border:1.5px solid #94a3b8a6;background:transparent;padding:0;cursor:pointer}
  .px-ms-dot[aria-current="true"]{background:#38bdf8;border-color:#38bdf8;transform:scale(1.35);box-shadow:0 0 12px #38bdf8d9}
  #px-ms-hud{position:fixed;left:22px;bottom:20px;display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:9px 16px;border-radius:999px;background:#040915c2;border:1px solid #94a3b842;font-size:12px;font-weight:600}
  #px-ms-bar{width:96px;height:4px;border-radius:99px;background:#94a3b842;overflow:hidden}
  #px-ms-bar i{display:block;height:100%;width:0;background:#38bdf8}
`;
const courseStyle = `
  html,body{overflow:hidden}
  #px-ex-shell{display:grid;grid-template-rows:minmax(0,1fr) auto;height:100vh;height:100dvh}
  #px-ex-canvas{position:relative;overflow:hidden}
  #px-ex-vp{border-radius:16px}
  #px-ex-bar{display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:12px 22px;background:#080e1cf0;border-top:1px solid #94a3b82e}
  .px-ex-btn{padding:7px 14px;border-radius:10px;border:1px solid #94a3b847;background:#ffffff0f;color:#f8fafc;font:inherit;font-size:13px;cursor:pointer}
  .px-ex-btn.primary{background:#38bdf8;color:#040915;border-color:#38bdf8}
  .px-ex-btn.active{border-color:#38bdf8;color:#38bdf8;background:#38bdf824}
  #px-ex-scrub{flex:1;min-width:160px;accent-color:#38bdf8}
  #px-ex-steps{display:flex;gap:8px;flex-wrap:wrap;max-height:28vh;overflow-y:auto}
  #px-ex-time{font:600 12px/1 "SF Mono",Menlo,monospace;color:#94a3b8;text-align:right}
`;

async function makePlayer(root, film, title, mode, { signal,ffmpeg } = {}) {
  signal?.throwIfAborted();
  const scroll = mode === 'scroll';
  const { fps, frames, scenes } = reviewTimeline(film, scroll ? 8 : 1);
  const chapters = scenes.map(({ title: name, startFrame, endFrame }, i) => ({
    title: name || (scroll ? `Chapter ${i + 1}` : title), startFrame, endFrame,
  }));
  const spectrum=film.audio?.length&&reactsToMix(film)?await computeAudioSpectrum({
    ffmpeg,root,tracks:film.audio,fps,duration:film.duration,signal,
  }):null;
  const motion=soundMotionScript(spectrum?.frames??[],fps);
  const stage = await makeOfflineStage(root, film, stageSetup(film, frames, motion), signal);
  const { width, height } = film;
  const frame = `<iframe class="px-stage" id="${scroll ? 'px-ms-viewport' : 'px-ex-vp'}" title="${htmlAttr(title)}" width="${width}" height="${height}" srcdoc="${htmlAttr(stage)}"></iframe>`;
  const audioNote = film.audio?.length ? '<span class="px-audio-note">离线播放不包含工程混音</span>' : '';
  const body = scroll
    ? `<div id="px-ms-stage-wrap">${frame}</div><div style="height:${Math.max(260, chapters.length * 120)}vh" aria-hidden="true"></div>
       <nav id="px-ms-nav" aria-label="章节导航"></nav>
       <div id="px-ms-hud"><span id="px-ms-label"></span><span id="px-ms-bar" aria-hidden="true"><i></i></span><span>滚动探索 · ↑↓ 切换章节</span>${audioNote}</div>`
    : `<div id="px-ex-shell"><div id="px-ex-canvas">${frame}</div><div id="px-ex-bar">
       <button id="px-ex-play" class="px-ex-btn primary" type="button">▶ 播放</button>
       <button id="px-ex-speed" class="px-ex-btn" type="button" aria-label="切换播放速度">1.0×</button>
       <input id="px-ex-scrub" type="range" min="0" max="${frames - 1}" step="1" value="0" aria-label="播放位置">
       <span id="px-ex-time"></span><div id="px-ex-steps"></div>${audioNote}</div></div>`;
  return {
    content: `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="${offlinePolicy}; frame-src 'self'">
    <title>${htmlAttr(title)}</title><style>${commonStyle}${scroll ? scrollStyle : courseStyle}</style></head>
    <body><p id="px-offline-error" role="alert" hidden></p>${body}
    <script>(${(scroll ? scrollPlayer : coursePlayer).toString()})(${scriptJSON({ fps, frames, chapters, width, height })},${connectStage.toString()});</script></body></html>`,
    type: 'text/html; charset=utf-8',
  };
}

export function makeMicrosite(root, film, title = 'Pixeloop Interactive Story', options) {
  return makePlayer(root, film, title, 'scroll', options);
}

export function makeExplainerPlayer(root, film, title = 'Pixeloop Interactive Courseware', options) {
  return makePlayer(root, film, title, 'course', options);
}
