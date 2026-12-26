import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test, { after } from 'node:test';
import { BrandKitStore, exportDesignMd, exportTokensCss, importDesignMd, importTokensCss } from '../runtime/brand-kits.mjs';
import { contrastRatio, deriveStyleTonalSystem, deriveTonalSystem, renderDesignSpecSheetHtml, renderTokensCss } from '../runtime/design-tokens.mjs';
import { availableChromium, closeCompositionBrowsers, inspectComposition, readTimeline, withCompositionPage } from '../runtime/composition-render.mjs';
import { exportLogoBrandKit } from '../runtime/logo-studio.mjs';
import { styles } from '../runtime/scene-catalog.mjs';

const chromium = availableChromium();
const browser = spawnSync(chromium, ['--version'], { stdio: 'ignore' }).status === 0;
const fixture = async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-review-brand-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
};
const kitFields = ({ name, brandName, style, aspectRatio, palette }) => ({ name, brandName, style, aspectRatio, palette });
const cssValue = (css, name) => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1];
after(closeCompositionBrowsers);

test('the gallery 4:5 kit round-trips YAML and keeps its label separate from the brand name', async t => {
  const store = new BrandKitStore(await fixture(t));
  const builtin = await store.get('builtin-museum-gallery');
  const md = exportDesignMd(builtin);
  assert.match(md, /^style: "gallery"\naspectRatio: "4:5"$/m);
  assert.match(md, /\*\*Visual Style\*\*: `gallery`/);
  assert.match(md, /\*\*Default Aspect Ratio\*\*: `4:5`/);
  assert.match(md, /not a full implementation/);
  assert.deepEqual(importDesignMd(md), kitFields(builtin));
  const saved = await store.save({ ...builtin, name: 'Gallery — Autumn', brandName: 'North Gallery' });
  const yamlOnly = exportDesignMd(saved).split('\n---\n')[0] + '\n---\n';
  assert.deepEqual(importDesignMd(yamlOnly), kitFields(saved));
});

test('edited YAML overrides stale prose and supports quoted strings, comments and short hex', () => {
  const original = {
    name: 'Gallery', brandName: 'Old Brand', style: 'gallery', aspectRatio: '4:5',
    palette: { surface: '#f4f1ea', text: '#141413', accent: '#d9381e' },
  };
  const edited = '\uFEFF' + exportDesignMd(original)
    .replace(/^name: .+$/m, "name: 'Iris''s Workshop: #2'  # new name")
    .replace(/^kitName: .+$/m, 'kitName: "Iris \\"Portrait\\""')
    .replace(/^style: .+$/m, "'style' : precision")
    .replace(/^aspectRatio: .+$/m, 'aspectRatio: 9:16  # portrait')
    .replace(/^    canvas: .+$/m, "    canvas: '#Def'  # cool paper")
    .replace(/^    inkPrimary: .+$/m, '    inkPrimary: "#123"')
    .replace(/^    primary: .+$/m, '    primary: "#119988"')
    .replace(/\n/g, '\r\n');
  const imported = importDesignMd(edited);
  assert.deepEqual(imported, {
    name: 'Iris "Portrait"', brandName: "Iris's Workshop: #2", style: 'precision', aspectRatio: '9:16',
    palette: { surface: '#ddeeff', text: '#112233', accent: '#119988' },
  });
  assert.deepEqual(importDesignMd(exportDesignMd(imported)), imported);
  assert.throws(() => importDesignMd(edited.replace("canvas: '#Def'", 'canvas: #Def')), /canvas.*引号/);
});

test('legacy prose and tokens.css migrate without replacing known values with defaults', () => {
  const palette = { surface: '#eeeeee', text: '#222222', accent: '#aa3355' };
  const prose = `# DESIGN.md — Archive
- **Brand Name**: North Archive
- **Visual Style**: \`gallery\`
- **Default Aspect Ratio**: \`4:5\`
- **Surface**: \`#EEE\`
- **Primary Text**: \`#222\`
- **Accent**: \`#a35\`
`;
  assert.deepEqual(importDesignMd(prose), {
    name: 'North Archive (DESIGN.md)', brandName: 'North Archive', style: 'gallery', aspectRatio: '4:5', palette,
  });
  const css = `:root {
  /* Brand colors: --brand-accent: #000; */
  --brand-surface: #eee; --brand-text: #222;
  --brand-accent: #A35
}`;
  const imported = importTokensCss(css, { name: 'Archive', brandName: 'North Archive', style: 'gallery', aspectRatio: '4:5' });
  assert.deepEqual(imported, { name: 'Archive', brandName: 'North Archive', style: 'gallery', aspectRatio: '4:5', palette });
  assert.deepEqual(importDesignMd(css).palette, palette);
  const modern = exportTokensCss(imported);
  assert.equal(cssValue(modern, 'brand-surface'), 'var(--px-canvas)');
  assert.equal(cssValue(modern, 'brand-text'), 'var(--px-ink-primary)');
  assert.equal(cssValue(modern, 'brand-accent'), 'var(--px-primary)');
  assert.deepEqual(importTokensCss(modern).palette, palette);
  const prior = importDesignMd(exportDesignMd(imported).replace(/^kitName:.*\n|^style:.*\n|^aspectRatio:.*\n/gm, ''));
  assert.deepEqual([prior.style, prior.aspectRatio, prior.palette], ['gallery', '4:5', palette]);
});

test('CSS and preview use final author colors, select readable CTA text, and flag a true near miss', () => {
  const palette = { surface: '#ffffff', text: '#767776', accent: '#777777' };
  const kit = { name: 'Contrast Study', style: 'expressive', palette };
  const sys = deriveStyleTonalSystem({ style: kit.style, palette, brandName: kit.name });
  const css = exportTokensCss(kit), md = exportDesignMd(kit);
  assert.equal(cssValue(css, 'px-canvas'), palette.surface);
  assert.equal(cssValue(css, 'px-ink-primary'), palette.text);
  assert.equal(cssValue(css, 'px-primary'), palette.accent);
  assert.equal(cssValue(css, 'px-on-primary'), '#000000');
  assert.match(css, /^\/\* Primary ink on canvas: 4\.49:1 \(below 4\.5:1\)/);
  assert.equal(sys.contrastAudit.onPrimaryContrast, contrastRatio(palette.accent, '#000000'));
  assert.ok(sys.contrastAudit.onPrimaryContrast >= 4.5);
  assert.equal(sys.contrastAudit.inkOnCanvas.toFixed(2), '4.50');
  assert.ok(sys.contrastAudit.inkOnCanvas < 4.5);
  assert.match(md, /4\.49:1 \(below 4\.5:1\)/);
  assert.throws(() => importDesignMd(md), /对比度.*4\.5/);
  const preview = renderDesignSpecSheetHtml(sys);
  assert.ok(preview.includes(`background:${palette.surface};color:${palette.text}`));
  assert.ok(preview.includes(`background:${palette.accent};color:#000000`));
  assert.ok(preview.includes('4.49:1 (below 4.5:1)'));
});

async function writeFilm(root, brand) {
  await writeFile(join(root, 'composition.json'), JSON.stringify({
    width: 960, height: 540, fps: 12, duration: 2, brand, sceneLanguage: 'en',
    scenes: [
      { id: 'compare', title: 'Two options', layout: 'compare', frames: 12, transition: 'cut', lines: ['Current', 'Proposed'] },
      { id: 'chart', title: 'Annual results', layout: 'chart', frames: 12, transition: 'cut', values: [{ label: 'Year one', value: 3 }, { label: 'Year two', value: 5 }] },
    ],
  }));
  return readTimeline(root);
}

const readTheme = async (root, film) => withCompositionPage({ root, film, chromium }, ({ evaluate }) => evaluate(`(async () => {
  await window.pixeloopCapture(0.5);
  const article = document.querySelector('.compare'), stage = document.querySelector('#stage'),
    card = article.querySelector('p'), last = article.querySelector('p:last-child'), chart = document.querySelector('.chart');
  const hex = css => '#' + css.match(/\\d+/g).slice(0, 3).map(n => (+n).toString(16).padStart(2, '0')).join('');
  const read = getComputedStyle;
  return {
    surface: hex(read(article).backgroundColor), text: hex(read(article.querySelector('h1')).color),
    accent: read(article).getPropertyValue('--accent').trim(), card: hex(read(card).backgroundColor),
    cardInk: hex(read(card).color), featured: hex(read(last).backgroundColor), featuredInk: hex(read(last).color),
    radius: read(card).borderRadius, shadow: read(card).boxShadow, weight: read(article.querySelector('h1')).fontWeight,
    track: hex(read(chart.querySelector('.chart-track')).backgroundColor),
    bar: hex(read(chart.querySelector('.chart-row:nth-child(2) .bar')).backgroundColor),
    controlled: read(stage).getPropertyValue('--px-canvas').trim(), chrome: read(stage, '::after').display,
    backdrop: read(article).backgroundImage,
  };
})()`));

test('Chromium applies exported tonal roles in expressive and precision scenes', { skip: !browser, timeout: 60_000 }, async t => {
  const root = await fixture(t);
  const cases = [
    { style: 'expressive' },
    { style: 'precision' },
    { style: 'precision', accent: styles.precision.accent },
    { style: 'expressive', palette: { surface: '#13151f', text: '#eef3ff', accent: '#777777' } },
    { style: 'precision', palette: { surface: '#ede5d7', text: '#24201e', accent: '#6f2211' } },
  ];
  for (const brand of cases) {
    const film = await writeFilm(root, { name: 'Field Notes', ...brand });
    const rendered = await readTheme(root, film);
    const mode = brand.style === 'precision' ? 'dark' : 'light';
    const seed = styles[brand.style].accent;
    const css = brand.palette ? exportTokensCss(brand) : renderTokensCss(deriveTonalSystem({
      mode, variant: brand.style, seed, ...(brand.accent && { palette: { accent: brand.accent } }),
    }));
    for (const [actual, token] of Object.entries({
      surface: 'canvas', text: 'ink-primary', accent: 'primary', card: 'surface-card', cardInk: 'ink-secondary',
      featured: 'primary-container', featuredInk: 'on-primary-container', track: 'surface-low', bar: 'primary',
      radius: brand.style === 'expressive' ? 'radius-panel' : 'radius-card', weight: 'weight-display',
    })) {
      assert.equal(rendered[actual], cssValue(css, `px-${token}`), `${brand.style}: ${actual}`);
    }
    assert.equal(rendered.shadow, 'none');
    assert.equal(rendered.backdrop, 'none');
    assert.equal(rendered.chrome, 'none');
    assert.ok(contrastRatio(rendered.featuredInk, rendered.featured) >= 4.5);
    if (brand.palette) {
      const report = await inspectComposition({ root, chromium, times: [0.5], saveImage: async () => 'sample.jpg' });
      assert.deepEqual(report.brandReview.checks.map(check => check.actual), [brand.palette, brand.palette]);
      assert.ok(report.brandReview.checks.every(check => check.matched));
    }
  }
});

test('Chromium brand verification still passes for legacy quiet light and dark scenes', { skip: !browser, timeout: 40_000 }, async t => {
  const root = await fixture(t);
  const quietKits = [
    ['graphite', { surface: '#131721', text: '#f5f5ee', accent: '#e0b15c' }],
    ['linen', { surface: '#faf4e5', text: '#141917', accent: '#1f6f54' }],
  ];
  for (const [style, palette] of quietKits) {
    const film = await writeFilm(root, { name: 'Field Notes', style, palette });
    const rendered = await readTheme(root, film);
    assert.equal(rendered.controlled, '', `${style} must retain its legacy theme`);
    assert.equal(rendered.chrome, 'none');
    assert.equal(rendered.backdrop, 'none');
    const report = await inspectComposition({ root, chromium, times: [0.5], saveImage: async () => 'sample.jpg' });
    assert.deepEqual(report.brandReview.checks.map(check => check.actual), [palette, palette]);
    assert.ok(report.brandReview.checks.every(check => check.matched));
  }
});

test('Logo Studio validates normal inputs before writing files', async t => {
  const root = await fixture(t), outputDir = join(root, 'brand');
  await assert.rejects(exportLogoBrandKit({ brandName: 'Field Notes' }), /输出目录/);
  await assert.rejects(exportLogoBrandKit({ brandName: 'Field Notes', archetype: 'oval', outputDir }), /Logo 原型/);
  await assert.rejects(exportLogoBrandKit({ brandName: 'Field Notes', accent: 'purple', outputDir }), /十六进制颜色/);
  await assert.rejects(exportLogoBrandKit({ brandName: 'Field Notes', outputDir, signal: AbortSignal.abort() }),
    { name: 'AbortError' });
  await assert.rejects(stat(outputDir), { code: 'ENOENT' });
});

test('Logo manifest icons resolve beside the manifest and match the actual PNG dimensions', { skip: !browser, timeout: 40_000 }, async t => {
  const dir = join(await fixture(t), 'nested', 'brand kit');
  const result = await exportLogoBrandKit({ brandName: 'Field Notes', outputDir: dir, chromium });
  const manifestUrl = pathToFileURL(join(dir, 'site.webmanifest'));
  const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
  assert.deepEqual(manifest.icons.map(icon => icon.src), ['apple-touch-icon.png', 'icon-512.png']);
  for (const icon of manifest.icons) {
    assert.ok(result.files.includes(icon.src));
    const png = await readFile(new URL(icon.src, manifestUrl));
    assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
    assert.equal(icon.sizes, `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
  }
});
