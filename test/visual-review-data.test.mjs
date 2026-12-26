import test from 'node:test';
import assert from 'node:assert/strict';
import { create3dGuide, read3dScene } from '../runtime/composition-3d-layouts.mjs';
import { kitClientScript } from '../runtime/composition-kit.mjs';
import { instantiateBlock } from '../runtime/composition-blocks.mjs';
import { instantiateIndustryPack } from '../runtime/industry-packs.mjs';
import { qrSvg } from '../runtime/qr-code.mjs';

class Element {
  constructor(tag = 'div') {
    this.tag = tag;
    this.children = [];
    this.dataset = {};
    this.style = { setProperty: (name, value) => { this.style[name] = value; } };
  }
  append(...children) { for (const child of children) child.parent = this; this.children.push(...children); }
  prepend(...children) { for (const child of children) child.parent = this; this.children.unshift(...children); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); }
  setAttribute(name, value) { this[name] = value; }
  set innerHTML(html) {
    this.markup = html;
    this.classesInMarkup = new Map(Array.from(html.matchAll(/class="([\w-]+)"[^>]*>([^<]*)/g), ([, name, text]) => {
      const el = new Element();
      el.className = name;
      el.textContent = text;
      return [name, el];
    }));
  }
  get innerHTML() { return this.markup; }
  querySelector(selector) {
    if (selector === 'h1') return this.children.find(x => x.tag === 'h1');
    const name = selector.slice(1);
    if (this.classesInMarkup?.has(name)) return this.classesInMarkup.get(name);
    for (const child of this.children) {
      const found = child.className === name ? child : child.querySelector(selector);
      if (found) return found;
    }
  }
}

function browser(threeD) {
  const window = { location: { search: '' } };
  new Function('window', 'location', kitClientScript(960, 540))(window, window.location);
  if (threeD) window.pixeloopKit = { ...window.pixeloopKit, threeD };
  const document = { createElement: tag => new Element(tag) };
  const computed = () => ({ getPropertyValue: () => '#38bdf8' });
  const createGuide = new Function('window', 'document', 'getComputedStyle', `return (${create3dGuide.toString()});`)(window, document, computed);
  return { kit: window.pixeloopKit, createGuide };
}

const row = (name, value) => ({ name, value });
const periods = [
  { label: 'Apr', values: [row('Stable', 2.375), row('Fading', 6), row('Zero', 0)] },
  { label: 'May', values: [row('Entering', 4.5), row('Stable', 4.5), row('Zero', 0)] },
  { label: 'Jun', values: [row('Later', 6), row('Stable', 1.25)] },
];

test('bar race validates every supplied period and retains no-period demos', () => {
  const read = barrace => read3dScene({ layout: 'barrace', barrace }).barrace;
  assert.equal(read(undefined).periods.length, 3);
  assert.equal(read({ unit: 'K' }).periods[2].label, '2026');
  assert.deepEqual(read({ periods }).periods, periods);
  assert.deepEqual(read({ periods: [{ label: 'A', values: [row('Only', 0)] }, periods[1]] }).periods[0].values, [row('Only', 0)]);
  const malformed = [
    { periods: [] }, { periods: null }, { periods: [periods[0]] }, { periods: Array(11).fill(periods[0]) },
    ...[
      { ...periods[1], label: '' },
      { ...periods[1], values: [] },
      { ...periods[1], values: Array.from({ length: 9 }, (_, i) => row(`Name ${i}`, i)) },
      { ...periods[1], values: [row('Stable', 1), row(' Stable ', 2)] },
      { ...periods[1], values: [row('Stable', 1), row('New', '2')] },
      { ...periods[1], values: [row('Stable', 1), row('New', -1)] },
      { ...periods[1], values: [row('Stable', 1), row('New', Infinity)] },
    ].map(bad => ({ periods: [periods[0], bad, periods[2]] })),
  ];
  for (const cfg of malformed) assert.throws(() => read(cfg), /barrace\.periods/);
});

test('bar race renders exact rank, membership, fractions and zero width at endpoints', () => {
  const { kit, createGuide } = browser();
  const sampler = kit.data.barRaceSampler(periods);
  const data = at => sampler.sample(at).rows.map(({ name, value, rank }) => [name, value, rank]);
  assert.deepEqual(data(0), [['Fading', 6, 0], ['Stable', 2.375, 1], ['Zero', 0, 2]]);
  assert.deepEqual(data(1), [['Entering', 4.5, 0], ['Stable', 4.5, 1], ['Zero', 0, 2]]);
  assert.deepEqual(data(2), [['Later', 6, 0], ['Stable', 1.25, 1]]);
  const inFlight = sampler.sample(0.5).rows;
  assert.equal(inFlight.find(x => x.name === 'Entering').value, 2.25);
  assert.equal(inFlight.find(x => x.name === 'Fading').value, 3);
  assert.equal(inFlight.find(x => x.name === 'Fading').opacity, 0.5);
  assert.equal(inFlight.find(x => x.name === 'Entering').opacity, 0.5);
  assert.ok(inFlight.find(x => x.name === 'Stable').position < 1);
  assert.ok(!inFlight.some(x => x.name === 'Later'));

  const article = new Element('article');
  const cfg = read3dScene({ layout: 'barrace', barrace: { periods, unit: 'K' } });
  const guide = createGuide(article, { layout: 'barrace', frames: 22, ...cfg }, 960, 540);
  const board = article.querySelector('.px-br-board');
  const visible = () => new Map(board.children.filter(x => !x.hidden).map(x => [x.querySelector('.px-br-label').textContent, x]));
  guide(0);
  assert.equal(visible().get('Stable').querySelector('.px-br-val').textContent, '2.375 K');
  assert.equal(visible().get('Zero').querySelector('.px-br-fill').style.width, '0%');
  assert.equal(visible().get('Fading').querySelector('.px-br-rank').textContent, '01');
  guide(11);
  assert.equal(article.querySelector('.px-br-period').textContent, 'May');
  assert.equal(visible().get('Entering').querySelector('.px-br-rank').textContent, '01');
  assert.equal(visible().has('Fading'), false);
  guide(21);
  assert.deepEqual([...visible().keys()].sort(), ['Later', 'Stable']);
  guide(0);
  assert.deepEqual([...visible().keys()].sort(), ['Fading', 'Stable', 'Zero']);
});

test('calculus plots the supplied quadratic and its actual tangent', () => {
  const { kit } = browser();
  const formula = String.raw`L(w) = -\frac{3}{2}w^{2} + 4w - 2`;
  const equation = kit.data.parseQuadratic(formula);
  assert.deepEqual([equation.name, equation.variable, equation.a, equation.b, equation.c], ['L', 'w', -1.5, 4, -2]);
  const svg = kit.math.calculusStage({ label: formula, xRange: [-2, 2], yRange: [-20, 20], tangentX: 1.15 });
  assert.match(svg, /L′\(1.15\) [=≈] 0\.55</);
  const plot = svg.match(/<polyline points="([^"]+)"/)[1].split(' ');
  assert.equal(plot[48], '494.0,286.9'); // f(0) = -2 on these axes.
  const [, x, y] = svg.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="8"/);
  assert.ok(Math.abs(Number(x) - (72 + (1.15 + 2) * 844 / 4)) < 0.051);
  assert.ok(Math.abs(Number(y) - (46 + 438 - (0.61625 + 20) * 438 / 40)) < 0.051);
  const [, x1, y1, x2, y2] = svg.match(/<line x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)" stroke="#fbbf24"/).map(Number);
  const slope = -(y2 - y1) / (438 / 40) / ((x2 - x1) / (844 / 4));
  assert.ok(Math.abs(slope - 0.55) < 0.01);
  assert.match(kit.math.calculusStage({ label: 'h(x) = -7x + 2' }), /h′\(1.15\) = -7/);
  assert.throws(() => read3dScene({ layout: 'explainer', explainer: { mode: 'calculus', formula: 'f(x) = sin(x)' } }), /二次式.*formula 模式/);
});

test('plain, TeX and legacy symbolic gallery formulas still render honestly', () => {
  const { kit } = browser();
  const demo = read3dScene(instantiateBlock('math-explainer', 'math', 30)).explainer;
  const pack = instantiateIndustryPack('fintech-report').scenes.find(s => s.explainer);
  assert.match(kit.math.calculusStage({ label: demo.formula }), /f′\(1.15\)/);
  assert.match(kit.math.calculusStage({ label: read3dScene(pack).explainer.formula }), /R′\(1.15\)/);
  const currentDefault = read3dScene({ layout: 'explainer' }).explainer.formula;
  assert.match(currentDefault, /\\frac/);
  assert.equal(kit.data.parseQuadratic(currentDefault).a, 0.35);
  const legacy = String.raw`f(x) = \frac{1}{2}x^2 + \alpha x`;
  const migrated = read3dScene({ layout: 'explainer', explainer: { formula: legacy } }).explainer.formula;
  assert.doesNotMatch(migrated, /alpha/);
  assert.equal(kit.data.parseQuadratic(migrated).a, 0.5);
});

test('attention uses provided row weights or identifies stable simulated data', () => {
  const { kit } = browser();
  const tokens = ['Code', 'Pixel', 'Loop'];
  const weights = [[2, 1, 1], [1, 1, 1], [1e308, 1e308, 0]];
  const read = input => read3dScene({ layout: 'explainer', explainer: { mode: 'attention', tokens, ...input } }).explainer;
  assert.deepEqual(read({ weights }).weights, weights);
  const figures = svg => Array.from(svg.matchAll(/font-size="13"[^>]*>(\d\.\d{2})<\/text>/g), m => Number(m[1]));
  const actual = kit.math.attentionHeatmap({ tokens, weights });
  assert.match(actual, /PROVIDED ATTENTION · ROW-NORMALIZED/);
  assert.doesNotMatch(actual, /SIMULATED/);
  assert.deepEqual(figures(actual), [0.5, 0.25, 0.25, 0.34, 0.33, 0.33, 0.5, 0.5, 0]);
  const simulated = kit.math.attentionHeatmap({ tokens });
  assert.match(simulated, /SIMULATED ATTENTION · NOT MODEL OUTPUT/);
  const earlier = figures(kit.math.attentionHeatmap({ tokens, progress: 0.4 }));
  assert.deepEqual(earlier, figures(simulated).slice(0, 3));
  assert.throws(() => read({ weights: [[1, 0], [0, 1]] }), /3×3/);
  assert.throws(() => read({ weights: [[1, 0, 0], [0, 0, 0], [0, 0, 1]] }), /第 2 行不能全为 0/);
  assert.throws(() => read({ weights, tokens: ['A', '', 'C'] }), /tokens/);
});

test('browser CTA renders the shared QR for the exact URL and keeps copy textual', () => {
  const { kit, createGuide } = browser();
  const url = 'https://pixeloop.dev/展览?q=film&v=1';
  const read = adcta => read3dScene({ title: 'Preview', layout: 'adcta', adcta }).adcta;
  const cfg = read({ url: ` ${url} `, kicker: 'Film & “Art”', button: 'View < Draft', note: 'Open in 2 minutes' });
  const standalone = qrSvg(url, { size: 164 });
  assert.equal(cfg.url, url);
  assert.equal(kit.ad.qrSvg(cfg.url, { size: 164 }), standalone);
  assert.match(standalone, /shape-rendering="crispEdges".*<path /);
  const article = new Element('article');
  createGuide(article, { layout: 'adcta', adcta: cfg }, 960, 540);
  assert.match(article.querySelector('.px-ad-card').innerHTML, /Film &amp; “Art”/);
  assert.equal(article.querySelector('.px-cta-btn').textContent, 'View < Draft →');
  assert.equal(article.querySelector('.px-cta-qr').innerHTML, `${standalone}<small>SCAN TO EXPLORE</small>`);
  assert.equal(read({}).url, '');
  assert.throws(() => read({ url: 'pixeloop.dev/exhibition' }), /完整的 HTTP\(S\) 链接/);
  assert.throws(() => read({ url: `https://pixeloop.dev/${'a'.repeat(180)}` }), /请缩短链接/);
  const bad = new Element('article');
  createGuide(bad, { layout: 'adcta', adcta: { ...cfg, url: 'pixeloop.dev/exhibition' } }, 960, 540);
  assert.match(bad.querySelector('.px-visual-error').textContent, /无法生成二维码.*HTTP\(S\)/);
  assert.equal(bad.querySelector('.px-cta-qr'), undefined);
});

test('model scene shows its GLB load error without rendering the crystal', async () => {
  let rendered = 0, disposed = 0;
  const { createGuide } = browser({
    glbStage: (_, { builtin }) => {
      assert.equal(builtin, false);
      return {
        async loadUrl(asset) { assert.equal(asset, 'assets/diagram.glb'); throw new Error('暂不支持模型压缩。'); },
        render() { rendered++; },
        dispose() { disposed++; },
      };
    },
  });
  const article = new Element('article');
  const scene = { layout: 'model3d', title: 'Product model', asset: 'assets/diagram.glb' };
  const guide = createGuide(article, { ...scene, ...read3dScene(scene) }, 960, 540);
  await assert.rejects(guide(0), /Product model.*暂不支持模型压缩/);
  await assert.rejects(guide(8), /暂不支持模型压缩/);
  assert.equal(article.querySelector('.px-visual-error').role, 'alert');
  assert.equal(article.querySelector('.px-3d-canvas'), undefined);
  assert.equal(rendered, 0);
  assert.equal(disposed, 1);
});
