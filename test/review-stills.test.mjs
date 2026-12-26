import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { auditStillImage, renderCarouselImages, renderDesignPack, renderStillImage } from '../runtime/composition-image.mjs';
import { availableChromium, closeCompositionBrowsers, readTimeline, withCompositionPage } from '../runtime/composition-render.mjs';

const chromium = availableChromium();
const native = { skip: spawnSync(chromium, ['--version'], { stdio: 'ignore' }).status !== 0 && 'Chromium unavailable' };
const frame = { width: 640, height: 360, fps: 24, duration: 2 };
after(closeCompositionBrowsers);

async function fixture(t, { css, body, script = 'window.pixeloopFrame = () => {};', composition } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-review-still-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'composition.json'), JSON.stringify({ ...frame, ...composition }));
  if (body !== undefined) {
    await writeFile(join(root, 'index.html'), `<!doctype html><meta charset="utf-8"><style>
      * { box-sizing: border-box }
      body { margin: 0; font: 20px/1.35 system-ui, sans-serif }
      article { position: relative; width: 100%; min-height: 100vh; padding: 66px 72px }
      h1 { font-size: 46px; margin: 0 0 18px }
      p { margin: 0 0 14px }
      ${css ?? ''}
      </style><body>${body}<script>${script}</script></body>`);
  }
  return root;
}

function contrastAnchor(audit, text) {
  return audit.anchors.find(anchor => anchor.kind === 'contrast' && anchor.target === text);
}

const auditAt = (root, at = .8) => auditStillImage({ root, chromium, at });

test('very pale color-mix ink fails the still audit with its real contrast ratio', native, async t => {
  const root = await fixture(t, {
    css: `body { background: white; color: #141519 }
          article { background: color(srgb 1 1 1); border-bottom: 1px solid #ddd }
          h1 { color: color-mix(in srgb, white 97.75%, black) }`,
    body: '<article><h1>Pale headline</h1><p>Legible supporting copy</p></article>',
  });
  const audit = await auditAt(root);
  assert.equal(audit.passed, false);
  assert.ok(audit.score < 85, JSON.stringify(audit));
  assert.deepEqual(Object.keys(audit.axes), ['contrast', 'margins', 'collision', 'hierarchy', 'balance', 'restraint']);
  const anchor = contrastAnchor(audit, 'Pale headline');
  assert.ok(anchor?.bbox.length === 4 && anchor.zone);
  assert.match(anchor.suggestedPatch, /1\.0[4-6]:1/);
  assert.match(audit.findings.join(' '), /WCAG/);
  assert.equal(contrastAnchor(audit, 'Legible supporting copy'), undefined);
});

test('modern colors compose over translucent panels and do not audit closed menu options', native, async t => {
  const root = await fixture(t, {
    css: `body { background: color(srgb .025 .035 .05) }
          article { background: oklch(100% 0 0 / .06) }
          section { padding: 14px; background: color(display-p3 1 1 1 / .07) }
          h1 { color: oklch(98% 0 0 / .98) }
          p { color: color(srgb .89 .92 .96 / .97); opacity: .9 }
          select { position: absolute; right: 12px; bottom: 10px; color: white; background: white }
          option { color: white; background: white }`,
    body: `<article><section><h1>Legible title</h1><p>Translucent ink</p></section>
      <select aria-label="Example control"><option>Menu label</option><option>Unopened option</option></select>
      <details><summary style="display:none">Disclosure</summary><p>Unopened details</p></details></article>`,
  });
  const audit = await auditAt(root);
  assert.equal(audit.metrics.textCount, 2);
  assert.equal(audit.axes.contrast, 100, JSON.stringify(audit));
  assert.equal(audit.passed, true);
});

test('foreground and ancestor opacity are included in observed still contrast', native, async t => {
  const root = await fixture(t, {
    css: `body { background: white }
          h1 { color: oklch(0% 0 0 / .12) }
          section { background: #000; color: #fff; opacity: .25; padding: 8px 14px }`,
    body: '<article><h1>Transparent ink</h1><section><p>Transparent group</p></section></article>',
  });
  const audit = await auditAt(root);
  assert.equal(audit.passed, false);
  assert.match(contrastAnchor(audit, 'Transparent ink')?.suggestedPatch ?? '', /1\.[23]\d:1/);
  assert.match(contrastAnchor(audit, 'Transparent group')?.suggestedPatch ?? '', /1\.[78]\d:1/);
});

test('the contrast audit measures gradients and painted image layers behind the glyphs', native, async t => {
  const root = await fixture(t, {
    css: `body { background: #101725; color: #fff }
          article { background-image: linear-gradient(90deg, #f8f8f8 55%, #101725 64%) }
          .image { position: absolute; inset: 164px 0 0; width: 100%; height: 90px; pointer-events: none }
          p { position: absolute; left: 86px; top: 184px }`,
    body: `<article><h1>Pale over gradient</h1>
      <img class="image" src="surface.svg" alt=""><p>White over image</p></article>`,
  });
  await writeFile(join(root, 'surface.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="90"><path fill="#ffffff" d="M0 0h640v90H0z"/></svg>');
  const audit = await auditAt(root);
  assert.equal(audit.passed, false);
  assert.ok(contrastAnchor(audit, 'Pale over gradient'));
  assert.match(contrastAnchor(audit, 'White over image')?.suggestedPatch ?? '', /1:1/);
});

test('unmeasurable covered ink does not earn a contrast pass', native, async t => {
  const root = await fixture(t, {
    css: `body { color: white; background: #182237 }
          div { position: absolute; inset: 56px 58px auto; height: 88px; background: #182237 }`,
    body: '<article><h1>Covered headline</h1><p>Visible supporting copy</p><div></div></article>',
  });
  const audit = await auditAt(root);
  assert.equal(audit.passed, false);
  assert.match(contrastAnchor(audit, 'Covered headline')?.suggestedPatch ?? '', /无法.*验证对比度/);
  assert.equal(contrastAnchor(audit, 'Visible supporting copy'), undefined);
});

test('a measured weak line does not hide an unmeasurable line in the same text node', native, async t => {
  const root = await fixture(t, {
    css: `body { color: white; background: #182237 }
          article { border-top: 1px solid #203044 }
          h1 { color: #596272; white-space: pre-line }
          div { position: absolute; inset: 56px 58px auto; height: 79px; background: #182237 }`,
    body: '<article><h1>Covered line\nDim second line</h1><p>Visible supporting copy</p><div></div></article>',
  });
  const audit = await auditAt(root);
  assert.equal(audit.passed, false, JSON.stringify(audit));
  assert.match(audit.findings.join(' '), /低于 WCAG/);
  assert.match(audit.findings.join(' '), /无法从当前画面验证/);
});

test('a dark legacy gradient remains measurable and readable', native, async t => {
  const root = await fixture(t, {
    css: `body { color: #f5f7fb; background: radial-gradient(ellipse at 30% 20%, #22354c, #111929) }
          p { width: fit-content; padding: 12px 18px; background: linear-gradient(#1b2b49, #161f32) }`,
    body: '<article><h1>Night sky</h1><p>Readable over a gradient</p></article>',
  });
  const audit = await auditAt(root);
  assert.equal(audit.passed, true, JSON.stringify(audit));
  assert.equal(audit.axes.contrast, 100);
});

async function imagePixels(root, images) {
  const encoded = await Promise.all(images.map(async image => ({
    data: (await readFile(image.path)).toString('base64'), mime: image.mime,
  })));
  return withCompositionPage({ root, chromium, film: await readTimeline(root) }, ({ evaluate }) => evaluate(`(async () => {
    const result = [];
    for (const { data, mime } of ${JSON.stringify(encoded)}) {
      const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: mime }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(bitmap, 0, 0);
      const corner = [...ctx.getImageData(0, 0, 1, 1).data];
      const center = [...ctx.getImageData(bitmap.width >> 1, bitmap.height >> 1, 1, 1).data];
      const pixels = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      result.push({ corner, center, hasInk: pixels.some((channel, i) => i % 4 === 3 && channel === 255) });
      bitmap.close();
    }
    return result;
  })()`));
}

const structured = {
  brand: { style: 'keynote', name: 'Sample studio', palette: { surface: '#111827', text: '#ffffff', accent: '#189bdd' } },
  scenes: [
    { id: 'one', layout: 'title', title: 'First still', frames: 24, motion: 'hold', transition: 'cut' },
    { id: 'two', layout: 'title', title: 'Second still', frames: 24, motion: 'hold', transition: 'cut' },
  ],
};

test('structured PNG/WebP stills and carousel remove backdrops without losing artwork', native, async t => {
  const root = await fixture(t, { composition: structured });
  const png = await renderStillImage({ root, chromium, output: join(root, 'first.png'), transparent: true, scale: 1 });
  const webp = await renderStillImage({ root, chromium, output: join(root, 'first.webp'), transparent: true, format: 'webp', scale: 1 });
  const carousel = await renderCarouselImages({ root, chromium, outDir: join(root, 'carousel'), transparent: true, scale: 1 });
  assert.equal(png.transparent, true);
  assert.equal(webp.transparent, true);
  assert.equal(carousel.transparent, true);
  assert.deepEqual(carousel.slides.map(s => s.sceneId), ['one', 'two']);
  const pixels = await imagePixels(root, [png, webp, ...carousel.slides.map(s => ({ ...s, mime: carousel.mime }))]);
  assert.ok(pixels.every(sample => sample.corner[3] === 0 && sample.hasInk));
});

test('a root repaint is removed for custom stills, but opaque artwork is preserved and rejected as transparent', native, async t => {
  const root = await fixture(t, {
    css: `html { background: #555 } .badge { position: fixed; inset: 25%; background: #bb392d }
          .artwork { position: fixed; inset: 0; background: #191d26 }`,
    body: '<div class="badge"></div><div class="artwork" hidden></div>',
    script: `window.pixeloopFrame = t => {
      document.body.style.setProperty('background', '#25364a', 'important');
      document.querySelector('.artwork').hidden = t < 1;
    };`,
  });
  const webp = await renderStillImage({ root, chromium, output: join(root, 'custom.webp'), transparent: true, format: 'webp', scale: 1, at: .5 });
  const [pixels] = await imagePixels(root, [webp]);
  assert.equal(pixels.corner[3], 0);
  assert.equal(pixels.center[3], 255);
  const opaque = await renderStillImage({ root, chromium, output: join(root, 'opaque.png'), scale: 1, at: 1.5 });
  const [opaquePixels] = await imagePixels(root, [opaque]);
  assert.equal(opaquePixels.corner[3], 255);
  for (const format of ['png', 'webp']) {
    const output = join(root, `invalid.${format}`);
    await assert.rejects(renderStillImage({ root, chromium, output, transparent: true, format, scale: 1, at: 1.5 }), /未检测到透明像素/);
    await assert.rejects(readFile(output), { code: 'ENOENT' });
  }
  const outDir = join(root, 'mixed-carousel');
  await assert.rejects(renderCarouselImages({ root, chromium, outDir, transparent: true, scale: 1, times: [.5, 1.5] }), /第 2 页未检测到透明像素/);
  assert.deepEqual(await readdir(outDir), []);
});

test('design pack only publishes an opt-in verified sticker and never retains a stale sticker ZIP', native, async t => {
  const root = await fixture(t, {
    css: `body { background: #25364a }
          .badge { position: fixed; inset: 25%; background: #bb392d }
          .artwork { position: fixed; inset: 0; background: #191d26 }`,
    body: '<div class="badge"></div><div class="artwork" hidden></div>',
    script: `window.pixeloopFrame = t => { document.querySelector('.artwork').hidden = t < 1; };`,
  });
  const outDir = join(root, 'pack');
  const args = { root, chromium, outDir, channels: ['1:1', '1:1'], includePdf: false, scale: 1, at: .5 };
  const ordinary = await renderDesignPack(args);
  assert.deepEqual(ordinary.assets.map(asset => asset.channel), ['1:1']);
  assert.equal(ordinary.count, 1);
  assert.ok(!(await readFile(ordinary.zipPath)).includes('channel-transparent.png'));

  const pack = await renderDesignPack({ ...args, includeTransparent: true });
  assert.deepEqual(pack.assets.map(asset => asset.channel), ['1:1', 'transparent']);
  const sticker = pack.assets[1];
  assert.equal(sticker.transparent, true);
  const [pixels] = await imagePixels(root, [sticker]);
  assert.equal(pixels.corner[3], 0);
  assert.equal(pixels.center[3], 255);
  assert.ok((await readFile(pack.zipPath)).includes('channel-transparent.png'));

  await assert.rejects(renderDesignPack({ ...args, includeTransparent: true, at: 1.5 }), /设计包的透明贴纸未检测到透明像素/);
  await assert.rejects(readFile(sticker.path), { code: 'ENOENT' });
  await assert.rejects(readFile(pack.zipPath), { code: 'ENOENT' });
  const flatPack = await renderDesignPack({ ...args, at: 1.5 });
  assert.deepEqual(flatPack.assets.map(asset => asset.transparent), [false]);
  assert.ok(!(await readFile(flatPack.zipPath)).includes('channel-transparent.png'));
});

test('JPEG transparency is a validation error in each still export path', async () => {
  const chromium = 'unused-chromium';
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-still-format-'));
  try {
    await writeFile(join(root, 'composition.json'), JSON.stringify(frame));
    const args = { root, chromium, format: 'jpeg', transparent: true };
    const outDir = join(root, 'pack');
    await assert.rejects(renderStillImage({ ...args, output: join(root, 'still.jpg') }), /透明底静图仅支持 png 或 webp/);
    await assert.rejects(renderCarouselImages({ ...args, outDir }), /透明底静图仅支持 png 或 webp/);
    await assert.rejects(renderDesignPack({ ...args, outDir, includeTransparent: true }), /透明底静图仅支持 png 或 webp/);
    assert.deepEqual(await readdir(root), ['composition.json']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
