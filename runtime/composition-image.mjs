import { currentSketch } from './sketch-version.mjs';
import { writeZip } from './zip-export.mjs';
import { copyFile, mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Invalid } from './domain.mjs';
import { availableChromium, enableTransparentCapture, readTimeline, withCompositionPage } from './composition-render.mjs';
import { createStillContrastProbe, measureStillContrast, stillEvidenceEvaluator, stillHasTransparency } from './composition-still-evidence.mjs';
import { printStillPdf } from './still-pdf.mjs';
import { stillAspectPresets } from './still-presets.mjs';
import { composeStillLayout } from './still-layout.mjs';

export const stillFormats = Object.freeze({
  png: { ext: 'png', mime: 'image/png', cdp: 'png' },
  webp: { ext: 'webp', mime: 'image/webp', cdp: 'webp' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg', cdp: 'jpeg' },
});

export { stillAspectPresets };

function resolveStillFormat(format, transparent) {
  const key = String(format).toLowerCase();
  if (!Object.hasOwn(stillFormats, key)) throw new Invalid('静图格式仅支持 png、webp 或 jpeg。');
  const fmt = stillFormats[key];
  if (transparent && fmt.cdp === 'jpeg') throw new Invalid('透明底静图仅支持 png 或 webp 格式。');
  return fmt;
}

export function resolveStillOptions(film, { format = 'png', scale = 2, quality = 94, transparent = false, aspectRatio, width, height } = {}) {
  const fmt = resolveStillFormat(format, transparent);
  const dpr = Math.max(1, Math.min(3, Number(scale) || 1));
  const q = Math.max(50, Math.min(100, Math.round(Number(quality) || 94)));
  let w = film.width;
  let h = film.height;
  if (aspectRatio && aspectRatio !== 'source') {
    if (!Object.hasOwn(stillAspectPresets, aspectRatio)) throw new Invalid(`不支持的静图画幅：${aspectRatio}`);
    const preset = stillAspectPresets[aspectRatio];
    w = preset.width;
    h = preset.height;
  }
  if (Number.isInteger(width) && width >= 256 && width <= 4096) w = width;
  if (Number.isInteger(height) && height >= 256 && height <= 4096) h = height;
  return { fmt, dpr, quality: q, transparent: Boolean(transparent), width: w, height: h };
}

function defaultCaptureTime(film, at) {
  if (Number.isFinite(at)) return Math.max(0, Math.min(Math.max(0, film.duration - 1 / film.fps), Number(at)));
  if (film.scenePlan?.scenes?.length) {
    const first = film.scenePlan.scenes[0];
    return Math.min(film.duration - 1 / film.fps, (first.startFrame + Math.floor(first.frames * 0.65)) / film.fps);
  }
  return Math.min(film.duration - 1 / film.fps, film.duration * 0.5);
}

class OpaqueStillCapture extends Invalid {
  constructor(label = '静图') {
    super(`${label}未检测到透明像素。请移除覆盖整个画幅的不透明内容，或关闭透明底导出。`);
  }
}

async function withStillCapture(page, opts, run) {
  const { call, evaluate } = page;
  const restore = opts.transparent ? await enableTransparentCapture(page) : null;
  try {
    const verify = opts.transparent ? await stillEvidenceEvaluator(call) : null;
    return await run(async (at, label, prepare) => {
      await evaluate(`window.pixeloopCapture(${at})`);
      if (prepare) await prepare(verify ?? await stillEvidenceEvaluator(call));
      const { data } = await call('Page.captureScreenshot', {
        format: opts.fmt.cdp,
        fromSurface: true,
        captureBeyondViewport: false,
        ...(opts.fmt.cdp !== 'png' && { quality: opts.quality }),
      });
      if (verify && !await stillHasTransparency(verify, data, opts.fmt.mime)) throw new OpaqueStillCapture(label);
      return Buffer.from(data, 'base64');
    });
  } finally {
    await restore?.();
  }
}

// Use a fresh archive so a retry never retains entries from an earlier ZIP.
async function zipStillFiles(zipPath, files, signal) {
  try {
    await writeZip(zipPath, files, { signal, timeout: 20_000 });
    return true;
  } catch {
    signal.throwIfAborted();
    return false;
  }
}

// Sub-second direct Chromium still-image capture (skips MP4 encoding completely).
export async function renderStillImage({ root, output, chromium = availableChromium(), at, format = 'png', scale = 2, quality = 94, transparent = false, aspectRatio, width, height, signal }) {
  signal = AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);
  const film = await readTimeline(root);
  const opts = resolveStillOptions(film, { format, scale, quality, transparent, aspectRatio, width, height });
  const captureTime = defaultCaptureTime(film, at);
  return captureStillFile({ root, output, film, chromium, opts, captureTime, signal });
}

async function captureStillFile({ root, output, film, chromium, opts, captureTime, signal, design, pdfOutput }) {
  const stillFilm = { ...film, width: opts.width, height: opts.height };

  return withCompositionPage({ root, film: stillFilm, chromium, deviceScaleFactor: opts.dpr, signal }, page =>
    withStillCapture(page, opts, async capture => {
      let report;
      const bytes = await capture(captureTime, undefined, design && (async inspect => {
        // Never move an opaque sticker layer off-canvas to manufacture alpha.
        report = await inspect(`(${composeStillLayout.toString()})(${!opts.transparent})`);
      }));
      signal.throwIfAborted();
      await writeFile(output, bytes, { mode: 0o600, signal });
      const pdf = pdfOutput && await printStillPdf(page, {
        ...opts, output: pdfOutput, at: captureTime, aspectRatio: design, signal,
      });
      return {
        path: output,
        format: opts.fmt.cdp,
        ext: opts.fmt.ext,
        mime: opts.fmt.mime,
        at: Number(captureTime.toFixed(3)),
        width: opts.width * opts.dpr,
        height: opts.height * opts.dpr,
        logicalWidth: opts.width,
        logicalHeight: opts.height,
        scale: opts.dpr,
        transparent: opts.transparent,
        bytes: bytes.length,
        ...(report && { report }),
        ...(pdf && { pdf: { ...pdf, report, channel: design, filename: 'poster.pdf' } }),
      };
    }));
}

// Captures one crisp high-res still image per scene (or evenly sampled slides)
// in a single warm Chromium session, plus an optional ZIP package for instant sharing.
export async function renderCarouselImages({ root, outDir, chromium = availableChromium(), format = 'png', scale = 2, quality = 94, transparent = false, aspectRatio, width, height, times, maxSlides = 12, signal }) {
  signal = AbortSignal.any([AbortSignal.timeout(90_000), ...(signal ? [signal] : [])]);
  const film = await readTimeline(root);
  const opts = resolveStillOptions(film, { format, scale, quality, transparent, aspectRatio, width, height });
  const stillFilm = { ...film, width: opts.width, height: opts.height };
  await mkdir(outDir, { recursive: true, mode: 0o700 });

  let targets;
  if (Array.isArray(times) && times.length) {
    targets = times.slice(0, maxSlides).map((t, idx) => ({
      index: idx + 1,
      title: `画面 ${idx + 1}`,
      at: Math.max(0, Math.min(Math.max(0, film.duration - 1 / film.fps), Number(t) || 0)),
    }));
  } else if (film.scenePlan?.scenes?.length) {
    targets = film.scenePlan.scenes.slice(0, maxSlides).map((scene, idx) => ({
      index: idx + 1,
      sceneId: scene.id,
      title: scene.title || `第 ${idx + 1} 镜`,
      at: Math.min(film.duration - 1 / film.fps, (scene.startFrame + Math.floor(scene.frames * 0.65)) / film.fps),
    }));
  } else {
    const count = Math.max(2, Math.min(maxSlides, Math.round(film.duration / 2.5) || 4));
    targets = Array.from({ length: count }, (_, idx) => ({
      index: idx + 1,
      title: `画面 ${idx + 1}`,
      at: Number((((idx + 0.5) / count) * film.duration).toFixed(3)),
    }));
  }

  const scratch = await mkdtemp(join(outDir, '.pixeloop-carousel-'));
  try {
    const slides = await withCompositionPage({ root, film: stillFilm, chromium, deviceScaleFactor: opts.dpr, signal }, page =>
      withStillCapture(page, opts, async capture => {
        const result = [];
        // Reuse only verified files from this capture. No cross-project cache
        // or retained high-resolution buffers; a later request sees new assets.
        const frames = new Map();
        for (const target of targets) {
          signal.throwIfAborted();
          const label = `套图第 ${target.index} 页`;
          const filename = `slide-${String(target.index).padStart(2, '0')}.${opts.fmt.ext}`;
          const path = join(scratch, filename);
          const cached = frames.get(target.at);
          if (cached) await copyFile(cached.path, path);
          else {
            const bytes = await capture(target.at, label);
            await writeFile(path, bytes, { mode: 0o600, signal });
            frames.set(target.at, { path, size: bytes.length });
          }
          result.push({
            index: target.index,
            ...(target.sceneId && { sceneId: target.sceneId }),
            title: target.title,
            at: Number(target.at.toFixed(3)),
            filename,
            path: join(outDir, filename),
            bytes: frames.get(target.at).size,
          });
        }
        return result;
      }));
    const zipFilename = 'carousel.zip';
    const zipPath = join(outDir, zipFilename);
    const hasZip = await zipStillFiles(join(scratch, zipFilename), slides.map(s => join(scratch, s.filename)), signal);
    signal.throwIfAborted();
    await rm(zipPath, { force: true });
    for (const slide of slides) await rename(join(scratch, slide.filename), slide.path);
    if (hasZip) await rename(join(scratch, zipFilename), zipPath);
    return {
      format: opts.fmt.cdp,
      ext: opts.fmt.ext,
      mime: opts.fmt.mime,
      width: opts.width * opts.dpr,
      height: opts.height * opts.dpr,
      scale: opts.dpr,
      transparent: opts.transparent,
      count: slides.length,
      slides,
      ...(hasZip && { zipPath, zipFilename }),
    };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

// Print-grade vector PDF export via Chromium Page.printToPDF (selectable vector text, zero margins).
export async function renderVectorPdf({ root, output, chromium = availableChromium(), at, aspectRatio, width, height, signal }) {
  signal = AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]);
  const film = await readTimeline(root);
  const opts = resolveStillOptions(film, { format: 'png', scale: 1, aspectRatio, width, height });
  const captureTime = defaultCaptureTime(film, at);
  const stillFilm = { ...film, width: opts.width, height: opts.height };

  return withCompositionPage({ root, film: stillFilm, chromium, deviceScaleFactor: 1, signal }, async page => {
    await page.evaluate(`window.pixeloopCapture(${captureTime})`);
    return printStillPdf(page, { ...opts, output, at: captureTime, aspectRatio, signal });
  });
}

// Keep at most two pack pages live across requests. Never clean up a scratch
// directory while a failed worker's siblings are still encoding into it.
let activePackPages = 0;
const packQueue = new Set();
const publishing = new Map();

async function withPackSlot(work, signal) {
  signal.throwIfAborted();
  if (activePackPages < 2) activePackPages++;
  else await new Promise((resolve, reject) => {
    const cancel = () => { packQueue.delete(start); reject(signal.reason); };
    const start = () => {
      packQueue.delete(start);
      signal.removeEventListener('abort', cancel);
      resolve();
    };
    packQueue.add(start);
    signal.addEventListener('abort', cancel, { once:true });
  });
  try {
    signal.throwIfAborted();
    return await work();
  } finally {
    const next = packQueue.values().next().value;
    if (next) next(); else activePackPages--;
  }
}

async function publishPack(dir, task) {
  const pending = publishing.get(dir) ?? Promise.resolve();
  const result = pending.catch(() => {}).then(task);
  publishing.set(dir, result);
  try { return await result; }
  finally { if (publishing.get(dir)===result) publishing.delete(dir); }
}

// Responsive multi-channel Design Pack: exports one composition cleanly adapted
// across multiple aspect ratios (16:9 cover, 3:4 card, 1:1 square, 9:16 poster) + optional vector PDF & ZIP.
export async function renderDesignPack({
  root,
  outDir,
  chromium = availableChromium(),
  at,
  channels = ['16:9', '3:4', '1:1', '9:16'],
  format = 'png',
  scale = 2,
  quality = 94,
  includePdf = true,
  includeTransparent = false,
  signal,
}) {
  signal = AbortSignal.any([AbortSignal.timeout(120_000), ...(signal ? [signal] : [])]);
  const validChannels = [...new Set((Array.isArray(channels) ? channels : ['16:9', '3:4', '1:1', '9:16'])
    .filter(ch => typeof ch==='string' && Object.hasOwn(stillAspectPresets, ch)))];
  if (!validChannels.length) throw new Invalid(`请至少指定一个有效画幅（${Object.keys(stillAspectPresets).join(' / ')}）。`);
  const { ext } = resolveStillFormat(format, includeTransparent);
  const film = await readTimeline(root);
  const captureTime = defaultCaptureTime(film, at);
  const pdfChannel = includePdf && (validChannels.includes('A4') ? 'A4' : validChannels[0]);
  await mkdir(outDir, { recursive: true, mode: 0o700 });
  const directory = await realpath(outDir);
  const scratch = await mkdtemp(join(outDir, '.pixeloop-design-pack-'));
  const zipFilename = 'design-pack.zip';
  const zipPath = join(outDir, zipFilename);
  const clearPack = () => Promise.all([zipFilename, 'channel-transparent.png', 'channel-transparent.webp']
    .map(filename => rm(join(outDir, filename), { force: true })));
  try {
    let sticker;
    if (includeTransparent) {
      const filename = `channel-transparent.${ext}`;
      try {
        const opts = resolveStillOptions(film, { format, scale, quality, transparent: true });
        const res = await withPackSlot(() => captureStillFile({
          root, output: join(scratch, filename), film, chromium, opts, captureTime, signal, design: 'transparent',
        }), signal);
        sticker = { channel: 'transparent', label: '透明底贴纸', filename, ...res };
      } catch (error) {
        if (!(error instanceof OpaqueStillCapture)) throw error;
        // An explicitly requested sticker is part of the deliverable. A
        // full-frame opaque artwork cannot satisfy that request, even on a retry.
        await publishPack(directory, clearPack);
        throw new OpaqueStillCapture('设计包的透明贴纸');
      }
    }
    const stop = new AbortController();
    const batchSignal = AbortSignal.any([signal, stop.signal]);
    const tasks = validChannels.map(ch => withPackSlot(async () => {
      const filename = `channel-${ch.replace(':', 'x')}.${ext}`;
      const opts = resolveStillOptions(film, { format, scale, quality, aspectRatio: ch });
      const res = await captureStillFile({
        root, output: join(scratch, filename), chromium, captureTime, film, opts, signal: batchSignal,
        design: ch, pdfOutput: ch===pdfChannel ? join(scratch,'poster.pdf') : undefined,
      });
      return { channel: ch, label: stillAspectPresets[ch].label, filename, ...res };
    }, batchSignal).catch(error => { stop.abort(error); throw error; }));
    const batch = await Promise.allSettled(tasks);
    batchSignal.throwIfAborted();
    const pdf = batch.find(r => r.value.pdf)?.value.pdf;
    const assets = batch.map(({ value: { pdf: ignored, ...asset } }) => asset);
    if (sticker) assets.push(sticker);

    const files = [...assets, ...(pdf ? [pdf] : [])];
    const reportFile = join(scratch,'layout-report.json');
    await writeFile(reportFile, JSON.stringify(files.map(({ filename, channel, report, paper, verification }) =>
      ({ filename, channel, report, paper, verification })), null, 2), { mode: 0o600, signal });
    const hasZip = await zipStillFiles(join(scratch, zipFilename), [...files.map(file => file.path), reportFile], signal);
    await publishPack(directory, async () => {
      signal.throwIfAborted();
      await clearPack();
      for (const file of files) {
        const path = join(outDir, file.filename);
        await rename(file.path, path);
        file.path = path;
      }
      if (hasZip) await rename(join(scratch, zipFilename), zipPath);
    });
    return {
      count: files.length,
      assets,
      ...(pdf && { pdf }),
      ...(hasZip && { zipPath, zipFilename }),
    };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

// Still-image Art-Director 5-axis self-healing audit:
// Evaluates WCAG contrast, typographic hierarchy, safe margins/clipping, visual balance, and text collision.
export async function auditStillImage({ root, chromium = availableChromium(), at, aspectRatio, width, height, signal }) {
  signal = AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);
  const film = await readTimeline(root);
  const opts = resolveStillOptions(film, { format: 'png', scale: 1, aspectRatio, width, height });
  const captureTime = defaultCaptureTime(film, at);
  const stillFilm = { ...film, width: opts.width, height: opts.height };

  return withCompositionPage({ root, film: stillFilm, chromium, deviceScaleFactor: 1, signal }, async ({ call, evaluate }) => {
    await evaluate(`window.pixeloopCapture(${captureTime})`);
    const inspect = await stillEvidenceEvaluator(call);
    const raw = await inspect(`(()=>{
      const W = innerWidth, H = innerHeight;
      const probe = globalThis.pixeloopStillContrast = (${createStillContrastProbe.toString()})();
      const textBoxes = [];
      const fonts = [];
      const overflowIssues = [];
      const marginRatioX = 0.035, marginRatioY = 0.035;
      const marginViolations = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const t = walker.currentNode.textContent.trim();
        const el = walker.currentNode.parentElement;
        // Native control options and closed disclosure content are not
        // painted as ordinary document glyphs.
        if (!t || !el || el.closest('script,style,noscript,template,select,datalist,textarea')) continue;
        let visible = true;
        for (let p = el; p; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.display === 'none' || cs.visibility !== 'visible' || cs.contentVisibility === 'hidden' ||
              Number(cs.opacity) < 0.08 || (p.matches('details:not([open])') &&
              !p.querySelector(':scope > summary')?.contains(el))) { visible = false; break; }
        }
        if (!visible) continue;
        const r = document.createRange();
        r.selectNodeContents(walker.currentNode);
        const rect = r.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;
        const cs = getComputedStyle(el);
        const fs = parseFloat(cs.fontSize) || 16;
        fonts.push(fs);
        const minCr = fs >= 24 || (fs >= 56 / 3 && Number(cs.fontWeight) >= 700) ? 3.0 : 4.5;
        probe.add(el, r, { text: t.slice(0, 32), required: minCr, box: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)] });
        if (rect.left < -2 || rect.top < -2 || rect.right > W + 2 || rect.bottom > H + 2) {
          overflowIssues.push({ text: t.slice(0, 32), box: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)] });
        } else if (rect.left < W * marginRatioX || rect.right > W * (1 - marginRatioX) || rect.top < H * marginRatioY || rect.bottom > H * (1 - marginRatioY)) {
          marginViolations.push({ text: t.slice(0, 32), box: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)] });
        }
        textBoxes.push({ text: t.slice(0, 32), left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, area: rect.width * rect.height });
      }
      const collisions = [];
      for (let i = 0; i < textBoxes.length; i++) {
        for (let j = i + 1; j < textBoxes.length; j++) {
          const a = textBoxes[i], b = textBoxes[j];
          const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
          const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
          const overlap = ox * oy;
          if (overlap > 120 && overlap / Math.max(1, Math.min(a.area, b.area)) > 0.15) {
            collisions.push({ a: a.text, b: b.text, box: [Math.round(Math.min(a.left, b.left)), Math.round(Math.min(a.top, b.top)), Math.round(Math.max(a.right, b.right) - Math.min(a.left, b.left)), Math.round(Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top))] });
          }
        }
      }
      let fgArea = 0;
      for (const el of document.querySelectorAll('h1,h2,h3,p,img,svg,canvas,figure,article > div')) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility !== 'visible' || Number(cs.opacity) < 0.08) continue;
        const r = el.getBoundingClientRect();
        if (r.width >= W * 0.96 && r.height >= H * 0.96 && el.tagName !== 'CANVAS') continue;
        const a = Math.max(0, Math.min(r.right, W) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0));
        fgArea += a;
      }
      const occupancy = Math.min(1, fgArea / Math.max(1, W * H));
      const maxFont = fonts.length ? Math.max(...fonts) : 0;
      const minFont = fonts.length ? Math.min(...fonts) : 0;
      // Aesthetic craft & quiet-restraint audit:
      // 1) Verify deliberate depth (surface elevation steps, hairlines, gradients, or media — not an accidental empty solid void)
      // 2) Detect visual clutter & decorative noise signals (gradient text, glow overload, emoji icons, CJK italic, small-text negative tracking, shouty copy)
      const allEls = [document.body, ...document.querySelectorAll('article,section,main,div,h1,h2,h3,p,span,button')].slice(0, 64);
      const distinctSurfaces = new Set();
      for (const el of allEls) {
        const bgc = probe.normalizeColor(getComputedStyle(el).backgroundColor);
        if (bgc && bgc[3] >= 0.5) distinctSurfaces.add(Math.round(bgc[0] / 6) + ',' + Math.round(bgc[1] / 6) + ',' + Math.round(bgc[2] / 6));
      }
      const hasVisualDepth = Boolean(
        document.querySelector('canvas,svg,img,video') ||
        distinctSurfaces.size >= 2 ||
        allEls.some(el => {
          const cs = getComputedStyle(el);
          const hasBgImg = cs.backgroundImage && cs.backgroundImage !== 'none';
          const hasHairline = parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor !== 'rgba(0, 0, 0, 0)';
          return hasBgImg || hasHairline;
        })
      );
      let gradientTextCount = 0;
      let coloredGlowCount = 0;
      let cjkItalicCount = 0;
      let smallNegTrackCount = 0;
      let emojiDecorationCount = 0;
      let shoutyCopyCount = 0;
      const emojiRe = /[\\u{1F300}-\\u{1FAFF}\\u{2600}-\\u{27BF}]/u;
      const cjkRe = /[\\u4e00-\\u9fff\\u3040-\\u30ff\\uac00-\\ud7af]/;
      for (const el of allEls) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility !== 'visible' || Number(cs.opacity) < 0.08) continue;
        if ((cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text') && cs.backgroundImage && cs.backgroundImage !== 'none') {
          gradientTextCount++;
        }
        const sh = cs.boxShadow || '';
        if (sh && sh !== 'none') {
          const blurMatch = sh.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)[^)]*\\)\\s+-?\\d+(?:\\.\\d+)?px\\s+-?\\d+(?:\\.\\d+)?px\\s+(\\d+(?:\\.\\d+)?)px/);
          if (blurMatch) {
            const r = Number(blurMatch[1]), g = Number(blurMatch[2]), b = Number(blurMatch[3]), blur = Number(blurMatch[4]);
            const sat = Math.max(r, g, b) - Math.min(r, g, b);
            if (blur >= 20 && sat >= 45) coloredGlowCount++;
          }
        }
        const directText = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ');
        if (directText) {
          const fs = parseFloat(cs.fontSize) || 16;
          const ls = parseFloat(cs.letterSpacing);
          if (cs.fontStyle === 'italic' && cjkRe.test(directText)) cjkItalicCount++;
          if (fs <= 16 && Number.isFinite(ls) && ls < -0.2) smallNegTrackCount++;
          if (emojiRe.test(directText)) emojiDecorationCount++;
          if (/[!！]{2,}/.test(directText) || (/^h[1-3]$/i.test(el.tagName) && /[!！]$/.test(directText))) shoutyCopyCount++;
        }
      }
      return {
        width: W, height: H, textCount: textBoxes.length,
        maxFont: Number(maxFont.toFixed(1)), minFont: Number(minFont.toFixed(1)),
        hierarchyRatio: minFont > 0 ? Number((maxFont / minFont).toFixed(2)) : 1,
        occupancy: Number(occupancy.toFixed(3)),
        hasVisualDepth,
        restraintSignals: { gradientTextCount, coloredGlowCount, cjkItalicCount, smallNegTrackCount, emojiDecorationCount, shoutyCopyCount },
        contrastProbeCount: probe.size,
        overflowIssues, marginViolations, collisions,
      };
    })()`);

    const { contrastIssues, contrastUnknown } = raw.contrastProbeCount
      ? await measureStillContrast(call, inspect)
      : { contrastIssues: [], contrastUnknown: [] };
    const sig = raw.restraintSignals ?? {};
    const slopPenalty =
      (sig.gradientTextCount > 0 ? 6 : 0) +
      (sig.coloredGlowCount >= 3 ? 10 : 0) +
      (sig.cjkItalicCount > 0 ? 8 : 0) +
      (sig.smallNegTrackCount > 0 ? 6 : 0) +
      (sig.emojiDecorationCount > 0 ? 8 : 0) +
      (sig.shoutyCopyCount > 0 ? 6 : 0);
    const restraintScore = Math.max(0, 100 - slopPenalty * 2);
    // The overall art-direction verdict is not a WCAG certification. Keep
    // ordinary misses actionable, but near-invisible ink is a hard failure.
    const criticalContrast = issue => issue.ratio < Math.max(2, issue.required / 2);
    const contrastPenalty = contrastIssues.reduce((sum, issue) => sum + (criticalContrast(issue) ? 65 : 18), 0);
    const contrastScore = Math.max(0, 100 - contrastPenalty - contrastUnknown.length * 10);
    const marginScore = Math.max(0, 100 - raw.overflowIssues.length * 30 - raw.marginViolations.length * 8);
    const collisionScore = Math.max(0, 100 - raw.collisions.length * 35);
    const hierarchyScore = raw.textCount <= 1 ? 96 : (raw.hierarchyRatio >= 1.55 ? 100 : raw.hierarchyRatio >= 1.25 ? 84 : 68);
    const balanceScore = raw.occupancy >= 0.12 && raw.occupancy <= 0.78 ? 100 : raw.occupancy < 0.06 ? 62 : 78;
    const craftPenalty = (!raw.hasVisualDepth ? 12 : 0) + (raw.textCount > 18 ? 8 : 0) + Math.min(26, slopPenalty);
    const score = Math.max(0, Math.round(contrastScore * 0.25 + marginScore * 0.25 + collisionScore * 0.25 + hierarchyScore * 0.15 + balanceScore * 0.10) - craftPenalty);
    const grade = score >= 92 ? 'A+' : score >= 85 ? 'A' : score >= 75 ? 'B' : 'C';
    const findings = [];
    if (contrastIssues.length) findings.push(`发现 ${contrastIssues.length} 处文字对比度低于 WCAG 标准（如「${contrastIssues[0].text}」${contrastIssues[0].ratio}:1）。`);
    if (contrastUnknown.length) findings.push(`有 ${contrastUnknown.length} 处文字无法从当前画面验证对比度（如「${contrastUnknown[0].text}」）。`);
    if (raw.overflowIssues.length) findings.push(`发现 ${raw.overflowIssues.length} 处文字超出画幅裁切边界（如「${raw.overflowIssues[0].text}」）。`);
    if (raw.collisions.length) findings.push(`发现 ${raw.collisions.length} 处文本区域重叠（如「${raw.collisions[0].a}」与「${raw.collisions[0].b}」）。`);
    if (raw.marginViolations.length) findings.push(`发现 ${raw.marginViolations.length} 处文字过于贴近画面边缘安全区。`);
    if (raw.textCount > 1 && raw.hierarchyRatio < 1.35) findings.push(`主副标题字号层级偏接近（${raw.hierarchyRatio}×），建议拉开至 1.6× 以上。`);
    if (!raw.hasVisualDepth) findings.push('画面背景为单调纯色且缺少层级，建议采用表面明度阶梯 + 细发丝边框，或叠加克制的径向聚光。');
    if (raw.textCount > 18) findings.push(`单帧文本块过多（${raw.textCount} 处），视觉焦点易分散，建议精简信息密度。`);
    if (sig.gradientTextCount > 0) findings.push(`检测到 ${sig.gradientTextCount} 处渐变文字（background-clip: text），易显模板感，建议改用纯色高对比文字并依靠字号区分层级。`);
    if (sig.coloredGlowCount >= 3) findings.push(`检测到 ${sig.coloredGlowCount} 处大半径彩色发光阴影，建议收拢外壳光效，把色彩聚焦于单一主体元素。`);
    if (sig.cjkItalicCount > 0) findings.push(`检测到 ${sig.cjkItalicCount} 处中文斜体排版，建议取消 italic 以保证汉字视觉工整。`);
    if (sig.smallNegTrackCount > 0) findings.push(`检测到 ${sig.smallNegTrackCount} 处小字号使用负字距，建议小字号保持 0 或轻微正字距以提升可读性。`);
    if (sig.emojiDecorationCount > 0) findings.push(`检测到 ${sig.emojiDecorationCount} 处 Emoji 图标装饰，建议替换为统一线宽的简洁矢量图标或克制状态圆点。`);
    if (sig.shoutyCopyCount > 0) findings.push(`检测到 ${sig.shoutyCopyCount} 处感叹号标语式文案，建议改为克制、具体的事实陈述。`);

    const zoneOf = box => {
      if (!Array.isArray(box)) return 'center';
      const cx = (box[0] + box[2] / 2) / Math.max(1, opts.width);
      const cy = (box[1] + box[3] / 2) / Math.max(1, opts.height);
      return `${cy < 0.33 ? 'top' : cy > 0.67 ? 'bottom' : 'middle'}-${cx < 0.33 ? 'left' : cx > 0.67 ? 'right' : 'center'}`;
    };
    // Visual-Anchor Critic output: maps every visual defect to spatial zone + concrete code repair hint.
    const anchors = [
      ...raw.collisions.map(c => ({ kind: 'collision', zone: zoneOf(c.box), bbox: c.box, target: `${c.a} / ${c.b}`, suggestedPatch: '增加父容器 gap 或改用双栏 grid/flex 隔离重叠元素，避免绝对定位相撞。' })),
      ...raw.overflowIssues.map(o => ({ kind: 'overflow', zone: zoneOf(o.box), bbox: o.box, target: o.text, suggestedPatch: '缩小字号或设置 max-width 与安全内边距（padding >= 7%），消除画幅边缘裁切。' })),
      ...contrastIssues.map(c => ({ kind: 'contrast', zone: zoneOf(c.box), bbox: c.box, target: c.text, suggestedPatch: `当前对比度 ${c.ratio}:1 低于 ${c.required}:1，请拉开文字与背景的明度差，或在文字下增加衬底。` })),
      ...contrastUnknown.map(c => ({ kind: 'contrast', zone: zoneOf(c.box), bbox: c.box, target: c.text, suggestedPatch: '当前无法从画面验证对比度。请检查文字是否清晰，必要时使用高对比实色衬底。' })),
      ...raw.marginViolations.map(m => ({ kind: 'margin', zone: zoneOf(m.box), bbox: m.box, target: m.text, suggestedPatch: '将该元素向内缩进至画幅 4%–8% 安全边距以内。' })),
    ];

    return {
      at: Number(captureTime.toFixed(3)),
      width: opts.width,
      height: opts.height,
      score,
      grade,
      passed: score >= 85 && !contrastIssues.some(criticalContrast) && !contrastUnknown.length &&
        !raw.overflowIssues.length && !raw.collisions.length,
      axes: { contrast: contrastScore, margins: marginScore, collision: collisionScore, hierarchy: hierarchyScore, balance: balanceScore, restraint: restraintScore },
      metrics: { textCount: raw.textCount, maxFont: raw.maxFont, minFont: raw.minFont, hierarchyRatio: raw.hierarchyRatio, occupancy: raw.occupancy, restraintSignals: sig },
      findings,
      anchors,
    };
  });
}

// Headless 4-Up Multi-Angle 3D Turntable Contact Sheet (FRONT / HERO 3/4 / SIDE / TOP)
// for instant AI-agent & designer visual inspection of any Binary glTF 2.0 (.glb) asset.
export async function render3dContactSheet({ glbPath, output, chromium = availableChromium(), accent = '#38bdf8', surface = '#050916', title = '3D MODEL 4-UP SHEET', signal }) {
  signal = AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);
  const scratch = await mkdtemp(join(tmpdir(), 'pixeloop-3d-4up-'));
  try {
    await copyFile(glbPath, join(scratch, 'model.glb'));
    await writeFile(join(scratch, 'composition.json'), JSON.stringify({ sketchVersion: currentSketch, width: 1280, height: 800, fps: 30, duration: 1 }));
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0}
      body{width:1280px;height:800px;background:${surface};color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display",sans-serif;padding:24px;display:grid;grid-template-rows:auto 1fr;gap:14px}
      header{display:flex;justify-content:space-between;align-items:center;font:700 14px/1 "SF Mono",monospace;letter-spacing:.18em;color:${accent}}
      .grid{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;gap:14px}
      .cell{position:relative;border-radius:14px;overflow:hidden;border:1px solid rgba(148,163,184,.22);background:#071122}
      .cell canvas{width:100%;height:100%;display:block}
      .lbl{position:absolute;left:12px;top:10px;padding:4px 10px;border-radius:999px;background:rgba(4,9,21,.76);border:1px solid rgba(125,211,252,.3);font:700 11px/1 "SF Mono",monospace;letter-spacing:.14em;color:#bae6fd}
    </style></head><body>
      <header><span>${title.replace(/</g, '&lt;')}</span><span>WEBGL2 PBR · 4-ANGLE AUDIT</span></header>
      <div class="grid">
        <div class="cell"><canvas id="c0"></canvas><span class="lbl">01 · HERO 3/4</span></div>
        <div class="cell"><canvas id="c1"></canvas><span class="lbl">02 · FRONT</span></div>
        <div class="cell"><canvas id="c2"></canvas><span class="lbl">03 · SIDE 90°</span></div>
        <div class="cell"><canvas id="c3"></canvas><span class="lbl">04 · TOP ISO</span></div>
      </div>
      <script>
        const td = window.pixeloopKit.threeD;
        const angles = [
          { id: 'c0', yaw: 0.65, pitch: 0.30, zoom: 1.02 },
          { id: 'c1', yaw: 0.00, pitch: 0.06, zoom: 1.02 },
          { id: 'c2', yaw: 1.57, pitch: 0.08, zoom: 1.02 },
          { id: 'c3', yaw: 0.78, pitch: 1.18, zoom: 0.96 },
        ];
        const stages = angles.map(a => ({ ...a, st: td.glbStage(document.getElementById(a.id), { scale: 2 }) }));
        const ready = fetch('model.glb').then(response => {
          if (!response.ok) throw new Error('无法读取联系表的 GLB 模型。');
          return response.arrayBuffer();
        }).then(buffer => {
          if (stages.some(item => !item.st)) throw new Error('当前浏览器无法初始化 WebGL2 棚拍画布。');
          return Promise.all(stages.map(item => item.st.loadBuffer(buffer)));
        });
        window.pixeloopFrame = async () => {
          await ready;
          for (const item of stages) {
            item.st.render({ yaw: item.yaw, pitch: item.pitch, zoom: item.zoom, offsetX: 0, accent: ${JSON.stringify(accent)}, surface: '#071122' });
          }
        };
      </script>
    </body></html>`;
    await writeFile(join(scratch, 'index.html'), html);
    return await renderStillImage({ root: scratch, output, chromium, at: 0, format: 'png', scale: 2, signal });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
