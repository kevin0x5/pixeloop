import { Invalid } from './domain.mjs';
import { createVisualData } from './composition-visual-data.mjs';

const safeStr = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const { parseQuadratic, normalizeAttention, ctaUrl } = createVisualData();
const defaultAttentionTokens = ['Code', 'Every', 'Pixel', 'Loop', 'Until', 'Perfect'];
const coordinate = (value, fallback, lo, hi) => Number.isFinite(value) ? Math.max(lo, Math.min(hi, value)) : fallback;

// Previously saved templates may contain invented endorsements. Identify the
// exact legacy presets, never a generic rating, user-supplied quote or scene ID.
const legacyProofs = [
  ['口碑证言与评分背书', '品牌增长负责人', '99.4%', '交付效率直接提升 3 倍，每一帧画质都经得起放大检视。'],
  ['研发与创意团队一致好评', '产品增长负责人 · 科技独角兽团队', '10,000+', '把原本 2 天的宣传片与社媒套图交付压到 10 分钟内，零文字遮挡返工。'],
  ['真实投放数据反馈', '资深新媒体主理人', '+186%', '按照安全区与对比度体检改完封面后，自然流量直接起飞。'],
];
function readProof(scene) {
  const cfg = scene.adproof ?? {};
  if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('adproof 镜头需要 adproof 配置对象。');
  const sample = legacyProofs.find(([,author,metric,quote]) => cfg.author === author &&
    cfg.metric === metric && cfg.quote === quote && cfg.rating === 5);
  if (sample && !scene.refs?.length) {
    return {
      ...(scene.title === sample[0] && { title: '设计手记' }),
      adproof: { quote: '让标题和画面说清同一件事。' },
    };
  }
  const hasQuote = safeStr(cfg.quote, 180);
  return {
    adproof: {
      ...(Number.isFinite(cfg.rating) && cfg.rating >= 1 && cfg.rating <= 5 && { rating: cfg.rating }),
      ...(safeStr(cfg.metric, 24) && { metric: cfg.metric.trim() }),
      ...(safeStr(cfg.metricLabel, 40) && { metricLabel: cfg.metricLabel.trim() }),
      ...(hasQuote && { quote: cfg.quote.trim() }),
      ...(hasQuote && safeStr(cfg.author, 56) && { author: cfg.author.trim() }),
    },
  };
}

const readRacePeriods = raw => {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 10) {
    throw new Invalid('barrace.periods 必须包含 2–10 个周期；要使用演示数据请省略 periods。');
  }
  return Array.from(raw, (period, i) => {
    const path = `barrace.periods[${i}]`;
    if (!safeStr(period?.label, 20)) throw new Invalid(`${path}.label 需要 1–20 个字符。`);
    if (!Array.isArray(period.values) || period.values.length < 1 || period.values.length > 8) {
      throw new Invalid(`${path}.values 必须包含 1–8 项数据。`);
    }
    const names = new Set();
    const values = Array.from(period.values, (row, j) => {
      if (!safeStr(row?.name, 24) || !Number.isFinite(row.value) || row.value < 0) {
        throw new Invalid(`${path}.values[${j}] 需要 1–24 个字符的 name 及非负有限数字 value。`);
      }
      const name = row.name.trim();
      if (names.has(name)) throw new Invalid(`${path}.values 中的 name 不能重复：「${name}」。`);
      names.add(name);
      return { name, value: row.value };
    });
    return { label: period.label.trim(), values };
  });
};

function motionWindow(cfg){
  if(cfg.from===undefined&&cfg.to===undefined)return {};
  const {from=0,to=1}=cfg;
  if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to>1||to-from<1e-8||cfg.bounce)
    throw new Invalid('3D 镜头的动作区间须在 0 到 1 之间递增。跳动镜头请直接调整节拍。');
  return {from,to};
}

export function read3dScene(scene) {
  const { layout } = scene;
  if (layout === 'stage3d') {
    const cfg = scene.stage3d ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('stage3d 镜头需要 stage3d 配置对象。');
    if (cfg.shape !== undefined && !['knot','orb','prism'].includes(cfg.shape))
      throw new Invalid('内置立体形状仅支持球体、棱镜和绳结。请为其他物体建模或使用自定义三维场景。');
    if(cfg.pulse!==undefined&&typeof cfg.pulse!=='boolean')throw new Invalid('节拍律动请使用布尔值。');
    const shape = cfg.shape ?? 'knot';
    const material = ['metal', 'glass', 'ceramic', 'chrome'].includes(cfg.material) ? cfg.material : 'metal';
    const kicker = safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : '材质与光影';
    const subtitle = safeStr(cfg.subtitle, 140) ? cfg.subtitle.trim() : '';
    const speed = Number.isFinite(Number(cfg.speed)) ? Math.max(0.2, Math.min(3, Number(cfg.speed))) : 1;
    return { stage3d: { ...motionWindow(cfg), shape, material, kicker, subtitle, speed, ...(cfg.pulse&&{pulse:true}), ...(cfg.clean===true&&{clean:true}) } };
  }
  if (layout === 'model3d') {
    const cfg = scene.model3d ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('model3d 镜头需要 model3d 配置对象。');
    const kicker = safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : scene.asset ? '模型展示' : '水晶切面示意';
    const subtitle = safeStr(cfg.subtitle, 140) ? cfg.subtitle.trim() : '';
    const yawStart = Number.isFinite(Number(cfg.yawStart)) ? Number(cfg.yawStart) : -0.45;
    const yawEnd = Number.isFinite(Number(cfg.yawEnd)) ? Number(cfg.yawEnd) : 1.15;
    const pitch = Number.isFinite(Number(cfg.pitch)) ? Number(cfg.pitch) : 0.28;
    const zoom = Number.isFinite(Number(cfg.zoom)) ? Math.max(0.5, Math.min(2.4, Number(cfg.zoom))) : 1.05;
    const explode = Number.isFinite(Number(cfg.explode)) ? Math.max(0, Math.min(2.0, Number(cfg.explode))) : 0;
    const callouts = Array.isArray(cfg.callouts)
      ? cfg.callouts.slice(0, 4).map(c => ({
        label: String(c?.label ?? '').trim().slice(0, 28),
        sub: String(c?.sub ?? '').trim().slice(0, 48),
        x: coordinate(c?.x, 0.68, 0.1, 0.92),
        y: coordinate(c?.y, 0.35, 0.14, 0.86),
      })).filter(c => c.label)
      : [];
    let bounce;
    if (cfg.bounce !== undefined) {
      const opts = cfg.bounce;
      if (!opts || typeof opts !== 'object' || Array.isArray(opts) || !scene.asset)
        throw new Invalid('请为跳动镜头选择 GLB 模型并提供节拍设置。');
      const { bpm = 60, firstImpact = 0.5, rebound = true } = opts;
      if (!Number.isFinite(bpm) || bpm < 24 || bpm > 180 || !Number.isFinite(firstImpact) ||
          firstImpact < 0 || typeof rebound !== 'boolean' || explode || callouts.length || subtitle || safeStr(cfg.kicker,64))
        throw new Invalid('跳动镜头需要 24–180 BPM 和非负的首次落地秒数。请将拆解、标注和标题放在单独的镜头。');
      bounce = { bpm, firstImpact, rebound };
    }
    return { model3d: { ...motionWindow(cfg), kicker: bounce ? '' : kicker, subtitle, yawStart, yawEnd, pitch, zoom, explode, callouts, ...(bounce && {bounce}) } };
  }
  if (layout === 'screencast') {
    const cfg = scene.screencast ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('screencast 镜头需要 screencast 配置对象。');
    const kicker = safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : scene.asset ? '操作演示' : '界面示意';
    const badge = safeStr(cfg.badge, 48) ? cfg.badge.trim() : '自动跟焦';
    const subtitle = safeStr(cfg.subtitle, 140) ? cfg.subtitle.trim() : '';
    const steps = Array.isArray(cfg.steps)
      ? cfg.steps.slice(0, 8).map(s => ({
        at: Number.isFinite(Number(s?.at)) ? Math.max(0, Number(s.at)) : 1,
        x: coordinate(s?.x, 0.5, 0.05, 0.95),
        y: coordinate(s?.y, 0.5, 0.05, 0.95),
        zoom: coordinate(s?.zoom, 1.6, 1, 2.6),
        click: Boolean(s?.click),
        callout: safeStr(s?.callout, 64) ? s.callout.trim() : '',
      }))
      : [{ at: 1.0, x: 0.64, y: 0.38, zoom: 1.75, click: true, callout: '查看细节' }];
    return { screencast: { kicker, badge, subtitle, steps } };
  }
  if (layout === 'redline') {
    const cfg = scene.redline ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('redline 镜头需要 redline 配置对象。');
    const kicker = safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : 'Design Redline Pass';
    const steps = Array.isArray(cfg.steps) && cfg.steps.length
      ? cfg.steps.slice(0, 5).map(s => String(s).trim().slice(0, 28)).filter(Boolean)
      : ['Audit', 'Spacing', 'Color', 'Type & Details'];
    const before = {
      headline: safeStr(cfg.before?.headline, 64) ? cfg.before.headline.trim() : 'Design settings · Customize now!',
      badge: safeStr(cfg.before?.badge, 32) ? cfg.before.badge.trim() : 'NEW',
      metrics: Array.isArray(cfg.before?.metrics) && cfg.before.metrics.length
        ? cfg.before.metrics.slice(0, 3)
        : [{ label: 'PADDING', value: '13 px' }, { label: 'GAP', value: '11 px' }, { label: 'RADIUS', value: '26 px' }],
    };
    const after = {
      headline: safeStr(cfg.after?.headline, 64) ? cfg.after.headline.trim() : 'Design settings',
      metrics: Array.isArray(cfg.after?.metrics) && cfg.after.metrics.length
        ? cfg.after.metrics.slice(0, 3)
        : cfg.before?.metrics?.length ? before.metrics : [{ label: 'Padding', value: '32 px' }, { label: 'Gap', value: '24 px' }, { label: 'Radius', value: '16 px' }],
    };
    return { redline: { kicker, steps, before, after } };
  }
  if (layout === 'infographic') {
    const cfg = scene.infographic ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('infographic 镜头需要 infographic 配置对象。');
    const kind = ['timeline', 'funnel', 'pyramid', 'quadrant', 'steps', 'kpis'].includes(cfg.kind) ? cfg.kind : 'timeline';
    const kicker = safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : `INFOGRAPHIC · ${kind.toUpperCase()}`;
    const subtitle = safeStr(cfg.subtitle, 140) ? cfg.subtitle.trim() : '';
    const rawItems = Array.isArray(cfg.items) ? cfg.items : [];
    const items = rawItems.slice(0, 6).map(it => ({
      label: String(it?.label ?? '').trim().slice(0, 32),
      value: it?.value !== undefined ? String(it.value).trim().slice(0, 24) : '',
      sub: safeStr(it?.sub, 48) ? it.sub.trim() : '',
    })).filter(it => it.label);
    return { infographic: { kind, kicker, subtitle, sketch: Boolean(cfg.sketch), items } };
  }
  if (layout === 'logoreveal') {
    const cfg = scene.logoreveal ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('logoreveal 镜头需要 logoreveal 配置对象。');
    const archetype = ['aperture', 'monolith', 'orbit', 'prism', 'loop', 'monogram'].includes(cfg.archetype) ? cfg.archetype : 'loop';
    const brandName = safeStr(cfg.brandName, 36) ? cfg.brandName.trim() : (scene.title || 'PIXELOOP');
    const tagline = safeStr(cfg.tagline, 96) ? cfg.tagline.trim() : '';
    const url = safeStr(cfg.url, 80) ? cfg.url.trim() : '';
    return { logoreveal: { archetype, brandName, tagline, url } };
  }
  if (layout === 'barrace') {
    const cfg = scene.barrace === undefined ? {} : scene.barrace;
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('barrace 镜头需要 barrace 配置对象。');
    const kicker = cfg.periods === undefined ? '示例数据 · DYNAMIC RANKING' : safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : 'DYNAMIC RANKING';
    const unit = safeStr(cfg.unit, 16) ? cfg.unit.trim() : '';
    const periods = cfg.periods === undefined
      ? [
        { label: '2024', values: [{ name: 'A', value: 24 }, { name: 'B', value: 58 }, { name: 'C', value: 72 }] },
        { label: '2025', values: [{ name: 'A', value: 68 }, { name: 'B', value: 61 }, { name: 'C', value: 79 }] },
        { label: '2026', values: [{ name: 'A', value: 88 }, { name: 'B', value: 63 }, { name: 'C', value: 84 }] },
      ]
      : readRacePeriods(cfg.periods);
    return { barrace: { kicker, unit, periods } };
  }
  if (layout === 'device3d') {
    const cfg = scene.device3d ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('device3d 镜头需要 device3d 配置对象。');
    const badge = safeStr(cfg.badge, 48) ? cfg.badge.trim() : 'LIVE PREVIEW';
    const subtitle = safeStr(cfg.subtitle, 140) ? cfg.subtitle.trim() : '';
    const metrics = Array.isArray(cfg.metrics)
      ? cfg.metrics.slice(0, 4).map(m => ({ label: String(m?.label ?? '').trim().slice(0, 24), value: String(m?.value ?? '').trim().slice(0, 24) })).filter(m => m.label && m.value)
      : [];
    const tilt = Number.isFinite(Number(cfg.tilt)) ? Math.max(-28, Math.min(28, Number(cfg.tilt))) : -14;
    return { device3d: { badge, subtitle, metrics, tilt } };
  }
  if (layout === 'iso3d') {
    const rawItems = scene.iso3d?.items ?? scene.values;
    if (!Array.isArray(rawItems) || rawItems.length < 2 || rawItems.length > 7) {
      throw new Invalid('iso3d 立体柱状图需要 2–7 项数据（iso3d.items 或 values）。');
    }
    const items = rawItems.map(item => {
      const label = String(item?.label ?? '').trim().slice(0, 24);
      const value = Number(item?.value);
      if (!label || !Number.isFinite(value) || value < 0) throw new Invalid('iso3d 每项数据需含有效 label 与非负 value。');
      return { label, value, ...(safeStr(item?.unit, 12) && { unit: item.unit.trim() }) };
    });
    const subtitle = safeStr(scene.iso3d?.subtitle, 120) ? scene.iso3d.subtitle.trim() : '';
    return { iso3d: { items, subtitle } };
  }
  if (layout === 'stack3d') {
    const rawLayers = scene.stack3d?.layers;
    if (!Array.isArray(rawLayers) || rawLayers.length < 2 || rawLayers.length > 5) {
      throw new Invalid('stack3d 立体架构层需要 2–5 层（stack3d.layers）。');
    }
    const layers = rawLayers.map(layer => {
      const label = String(layer?.label ?? '').trim().slice(0, 32);
      const sub = String(layer?.sub ?? '').trim().slice(0, 56);
      if (!label) throw new Invalid('stack3d 每层须含 label（1–32 字）。');
      return { label, sub };
    });
    const subtitle = safeStr(scene.stack3d?.subtitle, 120) ? scene.stack3d.subtitle.trim() : '';
    return { stack3d: { layers, subtitle } };
  }
  if (layout === 'parallax25d') {
    const cfg = scene.parallax25d ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('parallax25d 镜头需要 parallax25d 配置对象。');
    const world = ['alpine', 'cyber', 'gallery', 'cosmos'].includes(cfg.world) ? cfg.world : 'alpine';
    const kicker = safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : '2.5D PARALLAX WORLD';
    const subtitle = safeStr(cfg.subtitle, 160) ? cfg.subtitle.trim() : '';
    const layers = Array.isArray(cfg.layers) ? cfg.layers.slice(0, 6).map(l => ({
      asset: typeof l?.asset === 'string' ? l.asset : undefined,
      depth: Number.isFinite(Number(l?.depth)) ? Math.max(0, Math.min(1.2, Number(l.depth))) : 0.5,
      opacity: Number.isFinite(Number(l?.opacity)) ? Math.max(0.05, Math.min(1, Number(l.opacity))) : 1,
    })).filter(l => l.asset) : [];
    return { parallax25d: { world, kicker, subtitle, layers } };
  }
  if (layout === 'explainer') {
    const cfg = scene.explainer ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('explainer 教学镜头需要 explainer 配置对象。');
    const mode = ['calculus', 'neural', 'formula', 'vector', 'attention'].includes(cfg.mode) ? cfg.mode : 'calculus';
    const modeKicker = {
      neural: 'NEURAL FORWARD PASS',
      formula: 'SYMBOLIC EQUATION MORPH',
      vector: '2D VECTOR FIELD ANALYSIS',
      attention: 'TRANSFORMER SELF-ATTENTION',
      calculus: 'MATHEMATICAL EXPLAINER',
    }[mode];
    const kicker = safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : modeKicker;
    const subtitle = safeStr(cfg.subtitle, 160) ? cfg.subtitle.trim() : '';
    let formula = safeStr(cfg.formula, 140) ? cfg.formula.trim() : 'f(x) = \\frac{1}{2}x^2 + \\alpha x';
    if (mode === 'calculus') {
      const authored = typeof cfg.formula === 'string' && !cfg.formula.trim() ? undefined : cfg.formula;
      try { formula = parseQuadratic(authored).formula; }
      catch (error) { throw new Invalid(error.message); }
    }
    const fromFormula = safeStr(cfg.fromFormula, 140) ? cfg.fromFormula.trim() : 'E = \\frac{1}{2}mv^2';
    const toFormula = safeStr(cfg.toFormula, 140) ? cfg.toFormula.trim() : 'E = mc^2';
    let weights = mode === 'attention' ? cfg.weights : undefined;
    let tokens = Array.isArray(cfg.tokens) && cfg.tokens.length >= 3
      ? cfg.tokens.slice(0, 8).map(t => String(t ?? '').trim().slice(0, 14)).filter(Boolean)
      : defaultAttentionTokens;
    if (tokens.length < 3) tokens = defaultAttentionTokens;
    if (weights !== undefined) {
      if (cfg.tokens !== undefined && (!Array.isArray(cfg.tokens) || cfg.tokens.length < 3 || cfg.tokens.length > 8 ||
          Array.from(cfg.tokens).some(token => !safeStr(token, 14)))) {
        throw new Invalid('提供 explainer.weights 时，tokens 必须包含 3–8 个非空文字，每项最长 14 个字符。');
      }
      try { normalizeAttention(weights, tokens.length); }
      catch (error) { throw new Invalid(error.message); }
      weights = weights.map(row => [...row]);
    }
    const steps = Array.isArray(cfg.steps) ? cfg.steps.slice(0, 5).map(s => String(s).trim().slice(0, 72)).filter(Boolean) : [];
    const layers = Array.isArray(cfg.layers) && cfg.layers.length >= 2 && cfg.layers.length <= 6
      ? cfg.layers.map(n => Math.max(1, Math.min(7, Math.round(Number(n) || 3)))) : [3, 5, 5, 2];
    const labels = Array.isArray(cfg.labels) ? cfg.labels.slice(0, 6).map(s => String(s).trim().slice(0, 20)) : ['Input', 'Hidden 1', 'Hidden 2', 'Output'];
    return { explainer: { mode, kicker, subtitle, formula, fromFormula, toFormula, tokens, steps, layers, labels, ...(weights !== undefined && { weights }) } };
  }
  if (layout === 'adhook') {
    const cfg = scene.adhook ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('adhook 镜头需要 adhook 配置对象。');
    return {
      adhook: {
        kicker: safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : '产品亮点',
        badge: safeStr(cfg.badge, 48) ? cfg.badge.trim() : '',
        metric: safeStr(cfg.metric, 24) ? cfg.metric.trim() : '',
        metricLabel: safeStr(cfg.metricLabel, 36) ? cfg.metricLabel.trim() : '',
        subtitle: safeStr(cfg.subtitle, 140) ? cfg.subtitle.trim() : '',
      },
    };
  }
  if (layout === 'adoffer') {
    const cfg = scene.adoffer ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('adoffer 镜头需要 adoffer 配置对象。');
    return {
      adoffer: {
        badge: safeStr(cfg.badge, 48) ? cfg.badge.trim() : '产品信息',
        productName: safeStr(cfg.productName, 64) ? cfg.productName.trim() : scene.title,
        originalPrice: safeStr(cfg.originalPrice, 24) ? cfg.originalPrice.trim() : '',
        salePrice: safeStr(cfg.salePrice, 24) ? cfg.salePrice.trim() : '',
        perks: Array.isArray(cfg.perks) ? cfg.perks.slice(0, 4).map(p => String(p).trim().slice(0, 40)).filter(Boolean) : [],
      },
    };
  }
  if (layout === 'adproof') return readProof(scene);
  if (layout === 'adcta') {
    const cfg = scene.adcta ?? {};
    if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Invalid('adcta 镜头需要 adcta 配置对象。');
    let url;
    try { url = ctaUrl(cfg.url); }
    catch (error) { throw new Invalid(error.message); }
    return {
      adcta: {
        ...(['results','metrics','records','documents'].includes(cfg.finish)&&{finish:cfg.finish}),
        kicker: safeStr(cfg.kicker, 64) ? cfg.kicker.trim() : cfg.finish?'':'下一步',
        button: safeStr(cfg.button, 40) ? cfg.button.trim() : scene.title,
        subline: safeStr(cfg.subline, 120) ? cfg.subline.trim() : '',
        url,
        note: safeStr(cfg.note, 80) ? cfg.note.trim() : '',
      },
    };
  }
  return {};
}

export const threeDLayoutStyles = `
  #stage :is(.stage3d,.model3d,.device3d,.screencast,.redline,.infographic,.logoreveal,.barrace,.iso3d,.stack3d,.parallax25d,.explainer,.adhook,.adoffer,.adproof,.adcta){justify-content:flex-start;padding:7% 7.5% 9%;overflow:hidden}
  #stage :is(.stage3d,.model3d,.parallax25d,.logoreveal,.adhook,.adoffer,.adproof,.adcta){justify-content:center}
  .px-lr-stage{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;width:100%;height:100%}
  .px-lr-frame{position:absolute;inset:3.8% 4.2%;border:1px solid color-mix(in srgb,currentColor 10%,transparent);pointer-events:none;z-index:1}
  .px-lr-folio{position:absolute;top:5.6%;left:6%;right:6%;display:flex;justify-content:space-between;font:500 12px/1 "SF Mono",Menlo,monospace;letter-spacing:.18em;opacity:.45;pointer-events:none;z-index:2}
  .px-lr-lockup{display:flex;align-items:center;gap:calc(var(--body)*.9);max-width:100%;overflow-wrap:anywhere}
  .px-lr-mark svg{width:calc(var(--headline)*1.8);height:auto}
  #stage.mobile .px-lr-lockup{flex-direction:column;text-align:center}
  .px-lr-name{font-family:Didot,"Bodoni MT",Georgia,"Songti SC",serif;font-size:calc(var(--headline)*1.24);font-weight:500;letter-spacing:.04em;line-height:1}
  .px-lr-tag{font-size:calc(var(--body)*.88);opacity:.62;letter-spacing:.14em;margin-top:12px;text-transform:uppercase}
  .px-lr-url{position:absolute;bottom:6%;left:50%;transform:translateX(-50%);font:500 13px/1 "SF Mono",Menlo,monospace;letter-spacing:.2em;opacity:.48}
  #stage .logoreveal .name{display:none}
  .px-br-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding-bottom:22px;margin-bottom:26px;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent);position:relative;z-index:2}
  .px-br-period{font:400 calc(var(--headline)*1.35)/0.92 Didot,"Bodoni MT",Georgia,serif;color:var(--accent);font-variant-numeric:tabular-nums;letter-spacing:-.02em}
  .px-br-board{position:relative;flex:1;min-height:0;width:100%}
  .px-br-grid{position:absolute;inset:0 130px 28px 258px;display:grid;grid-template-columns:repeat(4,1fr);pointer-events:none}
  .px-br-grid i{border-right:1px dashed color-mix(in srgb,currentColor 10%,transparent);display:block;height:100%}
  .px-br-ghost{position:absolute;right:24px;bottom:-12px;font:500 220px/0.85 Didot,"Bodoni MT",Georgia,serif;color:currentColor;opacity:.055;pointer-events:none;font-variant-numeric:tabular-nums;user-select:none}
  .px-br-row{position:absolute;left:0;right:0;height:86px;display:grid;grid-template-columns:minmax(24px,4%) minmax(0,19%) minmax(0,1fr) minmax(48px,13%);align-items:center;gap:clamp(6px,1%,18px)}
  .px-br-row[hidden]{display:none}
  .px-br-rank{font:600 15px/1 "JetBrains Mono","SF Mono",monospace;opacity:.48;font-variant-numeric:tabular-nums}
  .px-br-label{font-size:var(--px-br-type,23px);font-weight:540;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-.01em}
  .px-br-track{position:relative;height:min(44px,54%);border-radius:6px;background:color-mix(in srgb,currentColor 5%,transparent);overflow:hidden}
  .px-br-fill{height:100%;border-radius:6px}
  .px-br-val{font:600 var(--px-br-type,24px)/1 "JetBrains Mono","SF Mono",monospace;text-align:right;font-variant-numeric:tabular-nums}
  .px-rl-top{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:18px;position:relative;z-index:5}
  #stage .redline h1{font-size:calc(var(--headline)*.62);margin-bottom:.45em}
  #stage.mobile .px-rl-grid{grid-template-columns:1fr}
  #stage.mobile .px-rl-top{flex-wrap:wrap}
  .px-rl-pills{display:flex;gap:8px;flex-wrap:wrap}
  .px-rl-step{padding:6px 12px;border-radius:8px;font:500 13px/1 "SF Mono",Menlo,monospace;color:#71717a;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03)}
  .px-rl-step.active{color:#fafafa;border-color:rgba(255,255,255,.24);background:rgba(255,255,255,.08)}
  .px-rl-canvas{position:relative;flex:1;min-height:0;width:100%;display:grid;place-items:center}
  .px-rl-app{position:relative;width:100%;max-width:1180px;border:1px solid rgba(255,255,255,.1);overflow:visible}
  .px-rl-slop-wash{position:absolute;inset:0;pointer-events:none;border-radius:inherit;background:radial-gradient(circle at 82% 18%,rgba(168,85,247,.38),transparent 52%),radial-gradient(circle at 14% 85%,rgba(56,189,248,.28),transparent 55%)}
  .px-rl-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
  .px-rl-card{position:relative;border:1px solid rgba(255,255,255,.1);display:flex;flex-direction:column;gap:8px}
  .px-rl-tag{position:absolute;z-index:30;padding:4px 9px;border-radius:6px;font:600 12px/1 "SF Mono",Menlo,monospace;white-space:nowrap;pointer-events:none;box-shadow:0 6px 18px rgba(0,0,0,.4)}
  .px-rl-measure{position:absolute;z-index:28;pointer-events:none;display:flex;align-items:center;justify-content:center}
  .px-3d-callout{position:absolute;z-index:5;display:flex;align-items:center;gap:10px;padding:10px 16px;border-radius:14px;background:rgba(8,14,28,.84);backdrop-filter:blur(12px);border:1px solid color-mix(in srgb,var(--accent) 48%,rgba(255,255,255,.18));box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 18px 42px rgba(0,0,0,.48);transform:translate(-50%,-50%);white-space:nowrap}
  .px-3d-callout i{width:10px;height:10px;border-radius:50%;background:var(--accent);box-shadow:0 0 14px var(--accent);display:block;flex:none}
  .px-3d-callout strong{display:block;font-size:15px;font-weight:750;color:#f8fafc;line-height:1.2}
  .px-3d-callout span{display:block;font-size:12px;color:#94a3b8;margin-top:2px}
  .px-sc-head{position:relative;z-index:4;display:flex;align-items:baseline;justify-content:space-between;gap:18px;margin-bottom:18px}
  .px-sc-stage{position:relative;z-index:2;flex:1;min-height:0;width:100%;border-radius:26px;overflow:hidden;padding:24px;background:radial-gradient(ellipse 90% 80% at 75% 15%,color-mix(in srgb,var(--accent) 34%,#0d1b36),#060b18 76%);border:1px solid color-mix(in srgb,var(--accent) 32%,rgba(255,255,255,.16));box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 34px 90px rgba(0,0,0,.58)}
  .px-sc-cam{position:relative;width:100%;height:100%;transform-origin:0 0;will-change:transform}
  .px-sc-win{position:relative;width:100%;height:100%;border-radius:18px;overflow:hidden;background:#0a1120;border:1px solid rgba(255,255,255,.14);box-shadow:0 28px 80px rgba(0,0,0,.62);display:flex;flex-direction:column}
  .px-sc-bar{height:38px;flex:none;display:flex;align-items:center;gap:8px;padding:0 16px;background:rgba(255,255,255,.04);border-bottom:1px solid rgba(255,255,255,.08);font:600 12px/1 "SF Mono",Menlo,monospace;color:#94a3b8}
  .px-sc-bar b{width:10px;height:10px;border-radius:50%;display:inline-block;background:#ff5f57}
  .px-sc-bar b:nth-child(2){background:#febc2e}.px-sc-bar b:nth-child(3){background:#28c840}
  .px-sc-view{position:relative;flex:1;min-height:0;overflow:hidden;background:linear-gradient(150deg,#0f172a,#070d1b)}
  .px-sc-view img{width:100%;height:100%;object-fit:cover;display:block}
  .px-sc-example{height:100%;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3%;align-items:center;
    padding:0 8%;color:#eff6ff;text-align:center;font-size:var(--body);font-variant-numeric:tabular-nums}
  .px-sc-example div{height:60%;border-radius:.6em;display:grid;place-content:center;gap:.6em;border:1px solid #eff6ff40;background:#ffffff09}
  .px-sc-example div:nth-child(2){box-shadow:inset 0 0 0 2px var(--accent);background:color-mix(in srgb,var(--accent) 20%,transparent)}
  .px-sc-example i{display:block;height:1.8em;aspect-ratio:var(--ratio);margin:auto;border:2px solid currentColor;border-radius:.12em}
  .px-sc-cursor{position:absolute;z-index:20;pointer-events:none;left:0;top:0;transform:translate(-6px,-5px)}
  .px-sc-ripple{position:absolute;z-index:18;pointer-events:none;width:48px;height:48px;border-radius:50%;border:2.5px solid var(--accent);transform:translate(-50%,-50%) scale(.2);opacity:0}
  .px-sc-callout{position:absolute;z-index:25;left:50%;bottom:20px;transform:translateX(-50%);padding:10px 22px;border-radius:999px;background:rgba(4,9,21,.88);backdrop-filter:blur(12px);border:1px solid color-mix(in srgb,var(--accent) 55%,rgba(255,255,255,.2));color:#f8fafc;font-size:16px;font-weight:720;box-shadow:0 14px 36px rgba(0,0,0,.5);white-space:nowrap}
  .px-tex-banner{flex:none;display:flex;justify-content:center;align-items:center;padding:12px 24px;margin-bottom:22px;border-radius:16px;background:rgba(15,23,42,.72);border:1px solid color-mix(in srgb,var(--accent) 32%,rgba(255,255,255,.12));box-shadow:inset 0 1px 0 rgba(255,255,255,.12)}
  /* Platform safe-zone aware vertical padding on 9:16 / 4:5 mobile ads (avoids Douyin/Reels bottom & right UI!) */
  #stage.mobile :is(.adhook,.adoffer,.adproof,.adcta){padding:13% 21% 25% 7.5%;justify-content:center}
  .px-ad-atmos{position:absolute;inset:0;pointer-events:none;z-index:0;overflow:hidden}
  .px-ad-atmos svg{width:100%;height:100%;display:block}
  .px-ad-card{position:relative;z-index:2;display:grid;gap:20px;max-width:100%}
  .px-ad-pill{display:inline-flex;align-items:center;gap:8px;width:fit-content;padding:9px 18px;border-radius:999px;
    background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 26%,rgba(255,255,255,.04)),color-mix(in srgb,var(--accent) 10%,transparent));
    border:1px solid color-mix(in srgb,var(--accent) 55%,rgba(255,255,255,.18));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 10px 28px color-mix(in srgb,var(--accent) 18%,transparent);
    color:var(--accent);font:700 calc(var(--small)*.86)/1.1 "SF Mono",Menlo,monospace;letter-spacing:.14em}
  .px-ad-hero-metric{display:inline-flex;align-items:baseline;gap:16px;padding:18px 24px;border-radius:18px;width:fit-content;
    background:linear-gradient(145deg,color-mix(in srgb,var(--accent) 20%,rgba(14,22,40,.78)),rgba(8,13,26,.68));
    border:1px solid color-mix(in srgb,var(--accent) 46%,rgba(255,255,255,.14));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 20px 44px rgba(0,0,0,.38)}
  .px-ad-hero-metric strong{font-size:calc(var(--headline)*1.16);font-weight:900;color:var(--accent);line-height:1;font-variant-numeric:tabular-nums;
    text-shadow:0 0 32px color-mix(in srgb,var(--accent) 48%,transparent)}
  .px-ad-hero-metric span{font-size:calc(var(--small)*1.0);opacity:.9;font-weight:600}
  .px-ad-rule{width:64px;height:3px;border-radius:99px;background:linear-gradient(90deg,var(--accent),transparent)}
  .px-offer-box{position:relative;z-index:2;display:grid;gap:20px;padding:34px 36px;border-radius:26px;
    background:linear-gradient(155deg,rgba(18,26,46,.82) 0%,rgba(9,13,24,.90) 100%);
    border:1px solid color-mix(in srgb,var(--accent) 48%,rgba(255,255,255,.18));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.24),0 34px 80px rgba(0,0,0,.55),0 0 60px color-mix(in srgb,var(--accent) 16%,transparent);
    max-width:780px}
  #stage:is(.editorial,.paper,.ink,.swiss,.gallery) .px-offer-box,#stage:is(.editorial,.paper,.ink,.swiss,.gallery) .px-proof-box{
    background:linear-gradient(155deg,rgba(255,255,255,.96),rgba(248,245,238,.92));border-color:rgba(17,24,39,.14);
    box-shadow:inset 0 1px 0 #fff,0 24px 56px rgba(17,24,39,.10)}
  #stage:is(.editorial,.paper,.ink,.swiss,.gallery) .px-ad-hero-metric{background:rgba(255,255,255,.9);border-color:color-mix(in srgb,var(--accent) 36%,rgba(17,24,39,.12));box-shadow:0 12px 30px rgba(17,24,39,.08)}
  .px-price-row{display:flex;align-items:baseline;gap:20px;flex-wrap:wrap;padding:6px 0 4px;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent)}
  .px-price-sale{font-size:calc(var(--headline)*1.38);font-weight:900;color:var(--accent);letter-spacing:-.045em;line-height:1;font-variant-numeric:tabular-nums;
    text-shadow:0 0 38px color-mix(in srgb,var(--accent) 36%,transparent)}
  .px-price-orig{font-size:calc(var(--headline)*.56);opacity:.48;text-decoration:line-through;font-weight:600;font-variant-numeric:tabular-nums}
  .px-perks{display:flex;flex-wrap:wrap;gap:10px}
  .px-perk{padding:8px 14px;border-radius:999px;background:color-mix(in srgb,var(--accent) 14%,transparent);
    border:1px solid color-mix(in srgb,var(--accent) 28%,transparent);font-size:calc(var(--small)*.88);font-weight:650}
  .px-proof-box{position:relative;z-index:2;display:grid;gap:20px;padding:34px 38px;border-radius:26px;
    background:linear-gradient(155deg,rgba(18,26,46,.82) 0%,rgba(9,13,24,.90) 100%);
    border:1px solid color-mix(in srgb,var(--accent) 34%,rgba(255,255,255,.16));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 30px 72px rgba(0,0,0,.5);max-width:860px}
  .px-stars{font-size:calc(var(--headline)*.48);color:#fbbf24;letter-spacing:.14em;text-shadow:0 0 18px rgba(251,191,36,.38)}
  .px-quote{font-size:calc(var(--headline)*.54);line-height:1.45;font-weight:620;letter-spacing:-.01em}
  .px-cta-wrap{position:relative;z-index:2;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:36px;align-items:center;max-width:980px}
  #stage.mobile .px-cta-wrap{grid-template-columns:1fr;gap:22px}
  .px-cta-btn{display:inline-flex;align-items:center;gap:12px;width:fit-content;padding:19px 36px;border-radius:999px;
    background:linear-gradient(135deg,color-mix(in srgb,var(--accent) 88%,#ffffff),var(--accent));color:#040915;
    font-size:calc(var(--headline)*.48);font-weight:850;letter-spacing:-.01em;
    box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 18px 46px color-mix(in srgb,var(--accent) 46%,transparent)}
  .px-cta-qr{padding:12px;border-radius:20px;background:#fff;box-shadow:0 22px 52px rgba(0,0,0,.44),0 0 0 1px rgba(255,255,255,.24);width:fit-content;display:grid;gap:6px;justify-items:center}
  #stage article.px-signed{align-items:center;justify-content:center;text-align:center}
  #stage .px-signed .px-cta-wrap{grid-template-columns:minmax(0,1fr);width:100%;justify-items:center}
  #stage .px-signed .px-ad-card{gap:clamp(22px,4vh,80px);justify-items:center}
  #stage .px-signed .px-cta-btn{box-shadow:none;font-size:calc(.98 * var(--body));line-height:1.35;max-width:100%;overflow-wrap:anywhere}
  .px-identity{display:flex;gap:.7em;align-items:center;font-size:var(--body)}
  .px-identity i{width:1em;height:1em;background:#ff8554;transform:rotate(45deg)}
  .px-identity i:nth-child(2){background:#2daffd;border-radius:50%}
  .px-identity i:last-child{background:#af79ff;border-radius:.19em;transform:none}
  .px-cta-qr small{font:700 10px/1 "SF Mono",monospace;letter-spacing:.16em;color:#475569}
  .px-visual-error{position:relative;z-index:2;max-width:38ch;color:inherit;font-size:var(--small);line-height:1.45}
  .px-parallax-bg{position:absolute;inset:0;overflow:hidden;z-index:0}
  .px-explainer-split{position:relative;z-index:2;width:100%;flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1.28fr) minmax(0,.72fr);gap:3.5%;align-items:center}
  .px-explainer-steps{display:grid;gap:12px;align-content:center}
  .px-explainer-step{padding:14px 16px;border-radius:12px;background:rgba(10,18,36,.72);border:1px solid rgba(148,163,184,.2);font-size:calc(var(--small)*.95);line-height:1.45;opacity:.48;color:#eef2fa}
  .px-explainer-step.active{opacity:1;border-color:var(--accent);background:color-mix(in srgb,var(--accent) 14%,rgba(10,18,36,.85))}
  #stage.mobile .px-explainer-split{grid-template-columns:1fr}
  .px-3d-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:0}
  .px-3d-art{position:absolute;inset:0}
  #stage :is(.model3d,.device3d,.screencast).has-image h1{max-width:100%}
  #stage :is(.model3d,.stage3d,.device3d,.screencast,.infographic,.barrace,.redline,.adhook,.adcta,.adproof)>.name{
    position:absolute;top:4%;left:7.5%;font-size:var(--micro);z-index:2;max-width:80%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #stage.mobile :is(.model3d,.stage3d,.device3d,.screencast,.infographic,.barrace,.redline,.adhook,.adcta,.adproof){padding-top:13%}
  /* Top insets use the actual portrait height. Percentage padding alone
     resolves against width and leaves the brand behind the platform bar. */
  #stage.mobile :is(.model3d,.stage3d,.device3d,.screencast,.infographic,.barrace,.redline,.adhook,.adcta,.adproof)>.name{
    top:13.5%;max-width:70%}
  #stage .px-sc-sub{font-size:var(--small);margin-top:.42em}
  #stage:is(.linen,.watercolor,.woodblock,.expressive) :is(.px-proof-box,.px-ad-hero-metric,.px-offer-box){
    background:rgba(255,255,255,.8);box-shadow:0 12px 40px #24150f14}
  #stage:is(.editorial,.paper,.ink,.swiss,.gallery,.linen,.watercolor,.woodblock,.expressive) .px-rl-step.active{
    background:var(--accent);color:#fff}
  #stage :is(.px-proof-box,.px-offer-box,.px-cta-wrap){max-width:86%}
  #stage.mobile :is(.px-proof-box,.px-offer-box,.px-cta-wrap){max-width:100%}
  #stage .px-sc-callout{white-space:normal;text-align:center;max-width:90%;width:max-content;font-size:var(--small)}
  #stage .px-cta-btn{color:var(--button-ink,#040915)}
  #stage .px-3d-callout{width:max-content;max-width:35%;white-space:normal;overflow-wrap:anywhere}
  #stage.mobile .px-3d-callout{max-width:48%}
  #stage .px-3d-callout strong{font-size:var(--small)}
  #stage .px-3d-callout span{font-size:var(--micro)}
  .px-3d-hud{position:relative;z-index:2;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;max-width:48%}
  .px-3d-hud h1{font-size:calc(var(--headline)*.88);line-height:1.08}
  .px-3d-kicker{font:700 calc(var(--small)*.84)/1.2 "SF Mono",Menlo,monospace;letter-spacing:.2em;color:var(--accent);text-transform:uppercase}
  .px-3d-sub{font-size:calc(var(--small)*1.08);line-height:1.45;opacity:.82;max-width:26em}
  #stage :is(.px-3d-hud h1,.px-3d-kicker,.px-3d-sub,.px-3d-callout strong,.px-3d-callout span,
    .px-3d-metric span,.px-quote,.px-ad-pill,.px-cta-btn,.px-sc-sub,.px-sc-callout,.px-lr-tag){
    min-width:0;text-wrap:balance;line-break:strict;word-break:normal;overflow-wrap:anywhere}
  .px-3d-split{position:relative;z-index:2;width:100%;flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);gap:4.5%;align-items:center}
  .px-3d-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px}
  .px-3d-metric{padding:12px 14px;border-radius:12px;background:rgba(15,23,42,.55);border:1px solid color-mix(in srgb,var(--accent) 28%,rgba(255,255,255,.12))}
  .px-3d-metric strong{display:block;font-size:calc(var(--headline)*.56);color:var(--accent);font-weight:800;line-height:1.1}
  .px-3d-metric span{display:block;margin-top:4px;font-size:calc(var(--small)*.86);opacity:.8}
  .px-3d-device-wrap{width:100%;display:grid;place-items:center;perspective:1200px}
  .px-3d-svg-wrap{position:relative;z-index:2;width:100%;flex:1;min-height:0;display:grid;place-items:center}
  .px-3d-svg-wrap svg{width:100%;height:100%;max-height:100%;overflow:visible}
  #stage.mobile .px-3d-split{grid-template-columns:1fr;gap:18px}
  #stage.mobile :is(.stage3d,.model3d){justify-content:flex-start;padding-top:11%}
  #stage.mobile .px-3d-hud{max-width:100%}
`;

// Browser-side deterministic 3D scene guide injected via Function.prototype.toString()
export function create3dGuide(article, scene, width, height, fps = 30) {
  const kit = window.pixeloopKit;
  const threeD = kit?.threeD;
  if (!threeD) return null;
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const getColors = () => {
    const st = getComputedStyle(article);
    const accent = st.getPropertyValue('--accent').trim() || window.pixeloopBrand?.accent || '#38bdf8';
    const surface = window.pixeloopBrand?.surface || st.getPropertyValue('--art-stock').trim() || '#050b18';
    const text = window.pixeloopBrand?.text || st.getPropertyValue('--art-text').trim() || '#f8fafc';
    return { accent, surface, text };
  };

  const totalFrames = Math.max(1, scene.frames || 60);
  const {from=0,to=1}=scene.stage3d??scene.model3d??{};
  const sourceFrames=totalFrames/(to-from);
  const sourceFrame=frame=>from*sourceFrames+frame;
  const hudOpacity=frame=>kit.ease.outCubic(Math.min(1,sourceFrame(frame)/Math.max(8,sourceFrames*.25)));
  const brandNode = article.querySelector('.name');
  if (brandNode && brandNode.textContent === scene[scene.layout]?.kicker) brandNode.remove();

  if (scene.layout === 'stage3d' && scene.stage3d) {
    const canvas = document.createElement('canvas');
    canvas.className = 'px-3d-canvas px-3d-art';
    article.prepend(canvas);
    const hud = document.createElement('div');
    hud.className = 'px-3d-hud';
    const h1 = article.querySelector('h1');
    hud.innerHTML = `<div class="px-3d-kicker">${esc(scene.stage3d.kicker)}</div>`;
    if (h1) hud.append(h1);
    if (scene.stage3d.subtitle) {
      const p = document.createElement('p');
      p.className = 'px-3d-sub';
      p.dataset.pixeloopRead = '1';
      p.textContent = scene.stage3d.subtitle;
      hud.append(p);
    }
    if(scene.stage3d.clean)brandNode?.remove();
    else article.append(hud);
    const shapeMode = scene.stage3d.shape === 'orb' ? 1 : scene.stage3d.shape === 'prism' ? 2 : 0;
    const matMode = scene.stage3d.material === 'glass' ? 1 : scene.stage3d.material === 'ceramic' ? 2 : scene.stage3d.material === 'chrome' ? 3 : 0;
    const stage = threeD.shaderStage(canvas, threeD.sculptureShader, { scale: 1 });
    if (!stage) throw new Error('无法启动 3D 画面，请确认当前环境支持 WebGL 2。');
    return frame => {
      const t = (sourceFrame(frame) / sourceFrames) * 4.2 * (scene.stage3d.speed || 1);
      const { accent, surface } = getColors();
      stage.render(t, {
        ...(scene.stage3d.clean&&{uInspect:[0,.14,1]}),
        uAccent: threeD.hexToVec3(accent),
        uSurface: threeD.hexToVec3(surface),
        uBeat: scene.stage3d.pulse ? kit.audio.pulse(((scene.startFrame??0)+frame)/fps) : 0,
        uShape: shapeMode,
        uMaterial: matMode,
      });
      const p = hudOpacity(frame);
      hud.style.opacity = p.toFixed(3);
      hud.style.transform = `translateY(${((1 - p) * 22).toFixed(1)}px)`;
    };
  }

  if (scene.layout === 'model3d' && scene.model3d) {
    const art = document.createElement('div');
    art.className = 'px-3d-art';
    const canvas = document.createElement('canvas');
    canvas.className = 'px-3d-canvas';
    art.append(canvas);
    article.prepend(art);
    const hud = document.createElement('div');
    hud.className = 'px-3d-hud';
    const h1 = article.querySelector('h1');
    hud.innerHTML = `<div class="px-3d-kicker">${esc(scene.model3d.kicker)}</div>`;
    if (h1) hud.append(h1);
    if (scene.model3d.subtitle) {
      const p = document.createElement('p');
      p.className = 'px-3d-sub';
      p.dataset.pixeloopRead = '1';
      p.textContent = scene.model3d.subtitle;
      hud.append(p);
    }
    article.append(hud);
    const bounce = scene.model3d.bounce;
    let floor;
    if (bounce) {
      if (bounce.firstImpact >= totalFrames / fps) throw new Error('第一次落地必须在镜头结束前。');
      if (brandNode) brandNode.style.display = 'none';
      hud.hidden = true;
      hud.style.display = 'none';
      floor = document.createElement('canvas');
      floor.width = width;
      floor.height = height;
      floor.className = 'px-3d-canvas';
      art.prepend(floor);
    }
    const calloutNodes = (scene.model3d.callouts ?? []).map(c => {
      const el = document.createElement('div');
      el.className = 'px-3d-callout';
      el.style.top = (c.y * 100).toFixed(1) + '%';
      el.innerHTML = `<i></i><div><strong>${esc(c.label)}</strong>${c.sub ? `<span>${esc(c.sub)}</span>` : ''}</div>`;
      art.append(el);
      // Place the whole label inside the canvas. Reading layout dimensions
      // avoids depending on the preview zoom or the animated transform.
      const inset = (el.offsetWidth || 0) / 2 + width * .025;
      el.style.left = `${Math.max(inset, Math.min(width - inset, c.x * width))}px`;
      return el;
    });
    let stage, failure, loadPromise;
    const showLoadError = cause => {
      if (failure) return failure;
      failure = new Error(`镜头「${scene.title}」无法显示 3D 模型：${cause.message}`, { cause });
      stage?.dispose();
      canvas.remove();
      for (const node of calloutNodes) node.remove();
      const issue = document.createElement('p');
      issue.className = 'px-visual-error';
      issue.setAttribute('role', 'alert');
      issue.textContent = failure.message;
      hud.hidden = false;
      hud.style.display = '';
      hud.append(issue);
      return failure;
    };
    try {
      stage = threeD.glbStage(canvas, { scale: 1, builtin: !scene.asset });
      if (!stage) throw new Error('当前环境不可用 WebGL2；请使用支持 WebGL2 的浏览器或渲染环境。');
      if (scene.asset) loadPromise = stage.loadUrl(scene.asset).catch(showLoadError);
    } catch (error) {
      showLoadError(error);
    }
    return async frame => {
      await loadPromise;
      if (failure) throw failure;
      const u = sourceFrame(frame) / Math.max(1, sourceFrames - 1);
      const yaw = scene.model3d.yawStart + (scene.model3d.yawEnd - scene.model3d.yawStart) * kit.ease.inOutCubic(u);
      const explodePeak = scene.model3d.explode ?? 0;
      const explodeNow = explodePeak > 0 ? explodePeak * kit.ease.inOutCubic(Math.min(1, u * 1.45)) : 0;
      const { accent, surface } = getColors();
      try {
        if (bounce) {
          const pose = threeD.bouncePose({ ...scene.model3d, frame, fps, totalFrames,
            aspect: width / height, halfExtents: stage.halfExtents });
          threeD.drawContactPlane(floor, pose, accent);
          stage.render({ ...pose, accent, transparent: true });
          return;
        }
        stage.render({
          yaw,
          pitch: scene.model3d.pitch,
          zoom: scene.model3d.zoom * Math.min(1, width / height * 1.2),
          offsetX: width < height ? 0 : 0.92,
          transparent: true,
          lightAngle: 0.7 + u * 1.1,
          explode: explodeNow,
          accent,
          surface,
        });
      } catch (error) {
        throw showLoadError(error);
      }
      const p = hudOpacity(frame);
      hud.style.opacity = p.toFixed(3);
      hud.style.transform = `translateY(${((1 - p) * 20).toFixed(1)}px)`;
      calloutNodes.forEach((node, idx) => {
        const cp = kit.ease.outCubic(kit.clamp((u - 0.2 - idx * 0.12) / 0.25, 0, 1));
        node.style.opacity = cp.toFixed(3);
        node.style.transform = `translate(-50%, calc(-50% + ${((1 - cp) * 14).toFixed(1)}px)) scale(${(0.92 + 0.08 * cp).toFixed(3)})`;
      });
    };
  }

  if (scene.layout === 'screencast' && scene.screencast && kit.demo) {
    const cfg = scene.screencast;
    const h1 = article.querySelector('h1');
    const head = document.createElement('div');
    head.className = 'px-sc-head';
    const left = document.createElement('div');
    left.innerHTML = `<div class="px-3d-kicker">${esc(cfg.kicker)}</div>`;
    if (h1) { h1.style.fontSize = 'calc(var(--headline)*.68)'; left.append(h1); }
    if (cfg.subtitle) {
      const sub = document.createElement('p');
      sub.className = 'px-sc-sub';
      sub.textContent = cfg.subtitle;
      left.append(sub);
    }
    const pill = document.createElement('div');
    pill.className = 'px-ad-pill';
    pill.textContent = '◉ ' + cfg.badge;
    head.append(left, pill);
    article.append(head);

    const stageBox = document.createElement('div');
    stageBox.className = 'px-sc-stage';
    const cam = document.createElement('div');
    cam.className = 'px-sc-cam';
    const win = document.createElement('div');
    win.className = 'px-sc-win';
    win.innerHTML = `<div class="px-sc-bar"><b></b><b></b><b></b><span style="margin-left:10px">${esc(scene.asset ? cfg.badge : '画幅示意')}</span></div>`;
    const view = document.createElement('div');
    view.className = 'px-sc-view';
    if (scene.asset) {
      const image = document.createElement('img');
      image.alt = scene.title;
      image.src = scene.asset;
      view.append(image);
    } else {
      view.innerHTML = `<div class="px-sc-example">${['16:9', '4:5', '9:16'].map(ratio =>
        `<div><i style="--ratio:${ratio.replace(':', '/')}"></i>${ratio}</div>`).join('')}</div>`;
    }
    const rippleEl = document.createElement('div');
    rippleEl.className = 'px-sc-ripple';
    const cursorEl = document.createElement('div');
    cursorEl.className = 'px-sc-cursor';
    view.append(rippleEl, cursorEl);
    win.append(view);
    cam.append(win);
    const calloutEl = document.createElement('div');
    calloutEl.className = 'px-sc-callout';
    calloutEl.style.opacity = '0';
    stageBox.append(cam, calloutEl);
    article.append(stageBox);

    const dur = totalFrames / fps;
    return frame => {
      const time = frame / fps;
      const { accent } = getColors();
      const st = kit.demo.evaluateScreencast({ steps: cfg.steps, time, duration: dur });
      // Client coordinates are unscaled composition pixels, independent of the
      // outer preview zoom, scene adjustment and backing-store pixel ratio.
      const sw = cam.clientWidth, sh = cam.clientHeight;
      const tx = sw * 0.5 - (view.offsetLeft + st.cx * view.clientWidth) * st.zoom;
      const ty = sh * 0.5 - (view.offsetTop + st.cy * view.clientHeight) * st.zoom;
      const minX = sw * (1 - st.zoom), minY = sh * (1 - st.zoom);
      const cxTx = Math.max(minX, Math.min(0, tx));
      const cyTy = Math.max(minY, Math.min(0, ty));
      cam.style.transform = `translate3d(${cxTx.toFixed(1)}px, ${cyTy.toFixed(1)}px, 0) scale(${st.zoom.toFixed(4)})`;
      cursorEl.style.left = (st.cx * 100).toFixed(2) + '%';
      cursorEl.style.top = (st.cy * 100).toFixed(2) + '%';
      cursorEl.innerHTML = kit.demo.renderCursorSvg({ accent, scale: st.clickScale, swayDeg: st.swayDeg });
      if (st.ripple > 0) {
        rippleEl.style.left = (st.cx * 100).toFixed(2) + '%';
        rippleEl.style.top = (st.cy * 100).toFixed(2) + '%';
        rippleEl.style.opacity = String(Math.max(0, 1 - st.ripple));
        rippleEl.style.transform = `translate(-50%,-50%) scale(${(0.3 + st.ripple * 1.9).toFixed(3)})`;
      } else {
        rippleEl.style.opacity = '0';
      }
      if (st.callout) {
        calloutEl.textContent = st.callout;
        calloutEl.style.opacity = '1';
      } else {
        calloutEl.style.opacity = '0';
      }
    };
  }

  if (scene.layout === 'redline' && scene.redline) {
    const cfg = scene.redline;
    const top = document.createElement('div');
    top.className = 'px-rl-top';
    top.innerHTML = `<div style="font:500 15px/1 system-ui,sans-serif;color:#a1a1aa">${esc(cfg.kicker)}</div>`;
    const pillsWrap = document.createElement('div');
    pillsWrap.className = 'px-rl-pills';
    const stepPills = cfg.steps.map((s, i) => {
      const el = document.createElement('span');
      el.className = 'px-rl-step';
      el.textContent = `0${i + 1} ${s}`;
      pillsWrap.append(el);
      return el;
    });
    top.append(pillsWrap);
    article.append(top);

    const canvas = document.createElement('div');
    canvas.className = 'px-rl-canvas';
    const app = document.createElement('div');
    app.className = 'px-rl-app';
    const wash = document.createElement('div');
    wash.className = 'px-rl-slop-wash';
    const headerRow = document.createElement('div');
    headerRow.style.cssText = 'position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:16px';
    const titleEl = document.createElement('div');
    titleEl.dataset.pixeloopRead = '1';
    const badgeEl = document.createElement('span');
    badgeEl.textContent = cfg.before.badge;
    headerRow.append(titleEl, badgeEl);

    const grid = document.createElement('div');
    grid.className = 'px-rl-grid';
    grid.style.position = 'relative';
    grid.style.zIndex = '2';
    const cards = cfg.before.metrics.map((bm, i) => {
      const card = document.createElement('div');
      card.className = 'px-rl-card';
      const lbl = document.createElement('div');
      const val = document.createElement('div');
      val.dataset.pixeloopRead = '1';
      val.style.fontVariantNumeric = 'tabular-nums';
      const del = document.createElement('div');
      card.append(lbl, val, del);
      grid.append(card);
      return { card, lbl, val, del, before: bm, after: cfg.after.metrics[i] ?? bm };
    });

    // Live redline measurement tags (crimson when off-grid -> clean white/emerald once aligned!)
    const tagGap = document.createElement('div'); tagGap.className = 'px-rl-tag';
    const tagRad = document.createElement('div'); tagRad.className = 'px-rl-tag';
    const tagGlow = document.createElement('div'); tagGlow.className = 'px-rl-tag';
    app.append(wash, headerRow, grid, tagGap, tagRad, tagGlow);
    canvas.append(app);
    article.append(canvas);

    const lerp = (a, b, t) => a + (b - a) * t;
    return frame => {
      const u = frame / Math.max(1, totalFrames - 1);
      // 4 sequential in-place passes: 0.0-0.22 audit, 0.22-0.46 spacing, 0.46-0.68 color/glow, 0.68-0.90 type/copy/radius
      const pSpace = kit.ease.inOutCubic(kit.clamp((u - 0.20) / 0.24, 0, 1));
      const pColor = kit.ease.inOutCubic(kit.clamp((u - 0.44) / 0.22, 0, 1));
      const pType = kit.ease.inOutCubic(kit.clamp((u - 0.66) / 0.22, 0, 1));
      const pCleanFade = kit.clamp((u - 0.88) / 0.10, 0, 1);

      const stepIdx = Math.min(stepPills.length - 1, Math.floor(u * stepPills.length / 0.88));
      stepPills.forEach((p, idx) => p.classList.toggle('active', idx === stepIdx));

      const pad = lerp(13, 32, pSpace);
      const gap = lerp(11, 24, pSpace);
      const outerR = lerp(26, 16, pType);
      const innerR = lerp(6, 12, pType);

      app.style.padding = `${pad.toFixed(1)}px`;
      app.style.borderRadius = `${outerR.toFixed(1)}px`;
      app.style.backgroundColor = pColor > 0.5 ? '#161619' : '#120d26';
      app.style.borderColor = `rgba(${Math.round(lerp(168, 255, pColor))},${Math.round(lerp(85, 255, pColor))},${Math.round(lerp(247, 255, pColor))},${lerp(0.45, 0.08, pColor).toFixed(2)})`;
      app.style.boxShadow = pColor < 0.95 ? `0 0 ${lerp(48, 0, pColor).toFixed(0)}px rgba(168,85,247,${lerp(0.32, 0, pColor).toFixed(2)})` : 'none';
      wash.style.opacity = String((1 - pColor).toFixed(3));

      headerRow.style.marginBottom = `${gap.toFixed(1)}px`;
      titleEl.textContent = pType > 0.48 ? cfg.after.headline : cfg.before.headline;
      titleEl.style.fontSize = `${lerp(28, 30, pType).toFixed(1)}px`;
      titleEl.style.fontWeight = String(Math.round(lerp(850, 560, pType)));
      titleEl.style.letterSpacing = `${lerp(-0.01, -0.025, pType).toFixed(3)}em`;
      titleEl.style.color = pColor > 0.5 ? '#f4f4f5' : '#e9d5ff';

      badgeEl.style.cssText = `padding:6px 14px;border-radius:999px;font:700 12px/1 "SF Mono",monospace;background:linear-gradient(90deg,#9333ea,#3b82f6);color:#fff;box-shadow:0 0 22px rgba(147,51,234,.55);opacity:${(1 - pColor).toFixed(3)};transform:scale(${(1 - pColor * 0.25).toFixed(3)})`;

      grid.style.gap = `${gap.toFixed(1)}px`;
      cards.forEach((item, idx) => {
        const wSpace = kit.ease.inOutCubic(kit.clamp((u - 0.20 - idx * 0.03) / 0.22, 0, 1));
        const wColor = kit.ease.inOutCubic(kit.clamp((u - 0.44 - idx * 0.03) / 0.20, 0, 1));
        const wType = kit.ease.inOutCubic(kit.clamp((u - 0.66 - idx * 0.03) / 0.20, 0, 1));
        item.card.style.padding = `${lerp(13 + idx * 4, 24, wSpace).toFixed(1)}px`;
        item.card.style.borderRadius = `${lerp(6 + idx * 7, innerR, wType).toFixed(1)}px`;
        item.card.style.backgroundColor = wColor > 0.5 ? '#1b1b1f' : 'rgba(139,92,246,0.14)';
        item.card.style.borderColor = wColor > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(192,132,252,0.45)';
        item.card.style.boxShadow = wColor < 0.9 ? `0 0 ${lerp(24, 0, wColor).toFixed(0)}px rgba(168,85,247,${lerp(0.24, 0, wColor).toFixed(2)})` : 'none';
        item.lbl.textContent = wType > 0.48 ? item.after.label : item.before.label;
        item.lbl.style.cssText = `font-size:14px;font-weight:${Math.round(lerp(700, 480, wType))};letter-spacing:${lerp(0.14, 0, wType).toFixed(3)}em;color:${wColor > 0.5 ? '#a1a1aa' : '#c4b5fd'}`;
        item.val.textContent = wType > 0.48 ? item.after.value : item.before.value;
        item.val.style.cssText = `font-size:38px;font-weight:${Math.round(lerp(850, 560, wType))};color:${idx === 0 && wColor > 0.5 ? 'var(--accent)' : '#fafafa'};letter-spacing:-.03em;margin-top:4px`;
        item.del.textContent = (wType > 0.48 ? item.after.delta : item.before.delta) ?? '';
        item.del.style.cssText = `font-size:13px;font-weight:500;color:${wColor > 0.5 ? '#34d399' : '#f472b6'}`;
      });

      const redlineAlpha = (1 - pCleanFade).toFixed(3);
      const gapFixed = pSpace > 0.92;
      tagGap.style.cssText = `top:-16px;left:28px;opacity:${redlineAlpha};background:${gapFixed ? '#fafafa' : '#ef4444'};color:${gapFixed ? '#18181b' : '#fff'}`;
      tagGap.textContent = `pad ${Math.round(pad)}px · gap ${Math.round(gap)}px ${gapFixed ? '✓ 4px grid' : '✕ uneven'}`;

      const radFixed = pType > 0.92;
      tagRad.style.cssText = `bottom:-16px;right:28px;opacity:${redlineAlpha};background:${radFixed ? '#fafafa' : '#ef4444'};color:${radFixed ? '#18181b' : '#fff'}`;
      tagRad.textContent = `radius ${Math.round(outerR)}/${Math.round(innerR)}px ${radFixed ? '✓ nested' : '✕ mismatched'}`;

      const glowFixed = pColor > 0.92;
      tagGlow.style.cssText = `top:-16px;right:28px;opacity:${redlineAlpha};background:${glowFixed ? '#fafafa' : '#ef4444'};color:${glowFixed ? '#18181b' : '#fff'}`;
      tagGlow.textContent = glowFixed ? 'chrome: quiet neutral ✓' : 'glow + badge noise ✕';
    };
  }

  if (scene.layout === 'infographic' && scene.infographic && kit.infographic) {
    const cfg = scene.infographic;
    const h1 = article.querySelector('h1');
    const kickerEl = document.createElement('div');
    kickerEl.className = 'px-3d-kicker';
    kickerEl.style.position = 'relative';
    kickerEl.style.zIndex = '2';
    kickerEl.style.marginBottom = '12px';
    kickerEl.textContent = cfg.kicker;
    if (h1) h1.before(kickerEl);
    if (cfg.subtitle) {
      const sub = document.createElement('p');
      sub.className = 'px-3d-sub';
      sub.dataset.pixeloopRead = '1';
      sub.textContent = cfg.subtitle;
      article.append(sub);
    }
    const wrap = document.createElement('div');
    wrap.className = 'px-3d-svg-wrap';
    article.append(wrap);
    return frame => {
      const u = Math.min(1, frame / Math.max(10, totalFrames * 0.65));
      const { accent, text, surface } = getColors();
      const stageEl = article.closest('#stage');
      const isLight = Boolean(stageEl && ['editorial', 'paper', 'ink', 'swiss', 'gallery', 'linen', 'watercolor', 'woodblock', 'expressive'].some(c => stageEl.classList.contains(c)));
      wrap.innerHTML = kit.infographic.render({
        kind: cfg.kind,
        items: cfg.items,
        progress: u,
        accent,
        text: isLight ? '#18181b' : (text || '#f4f4f5'),
        muted: isLight ? '#52525b' : '#a1a1aa',
        card: isLight ? '#ffffff' : '#18181b',
        border: isLight ? 'rgba(24,24,27,0.10)' : 'rgba(255,255,255,0.10)',
        width: wrap.clientWidth || Math.round(width * 0.84),
        height: wrap.clientHeight || Math.round(height * 0.58),
        sketch: cfg.sketch,
        sketchKit: kit.sketch,
      });
    };
  }

  if (scene.layout === 'logoreveal' && scene.logoreveal) {
    const cfg = scene.logoreveal;
    const h1 = article.querySelector('h1');
    if (h1) h1.style.display = 'none';
    const frameEl = document.createElement('div'); frameEl.className = 'px-lr-frame';
    const folioEl = document.createElement('div'); folioEl.className = 'px-lr-folio';
    folioEl.innerHTML = `<span>IDENTITY</span><span>${esc(cfg.archetype.toUpperCase())}</span>`;
    const box = document.createElement('div');
    box.className = 'px-lr-stage';
    const lockup = document.createElement('div');
    lockup.className = 'px-lr-lockup';
    const markWrap = document.createElement('div');
    markWrap.className = 'px-lr-mark';
    const textWrap = document.createElement('div');
    textWrap.innerHTML = `<div class="px-lr-name" data-pixeloop-read="1">${esc(cfg.brandName)}</div>` +
      (cfg.tagline ? `<div class="px-lr-tag" data-pixeloop-read="1">${esc(cfg.tagline)}</div>` : '');
    lockup.append(markWrap, textWrap);
    box.append(lockup);
    let urlEl = null;
    if (cfg.url) {
      urlEl = document.createElement('div');
      urlEl.className = 'px-lr-url';
      urlEl.textContent = cfg.url;
      article.append(urlEl);
    }
    article.append(frameEl, folioEl, box);
    const initials = cfg.brandName.replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '').slice(0, 2).toUpperCase() || 'PX';
    return frame => {
      const u = frame / Math.max(1, totalFrames - 1);
      const { accent, text } = getColors();
      const fg = text || '#f2ede4';
      const p1 = kit.spring({ frame, fps, config: { stiffness: 145, damping: 18 } });
      const p2 = kit.spring({ frame, delay: fps * .2, fps, config: { stiffness: 140, damping: 18 } });
      const p3 = kit.spring({ frame, delay: fps * .4, fps, config: { stiffness: 135, damping: 18 } });
      const pText = kit.ease.outCubic(kit.clamp((u - 0.22) / 0.34, 0, 1));
      const arch = cfg.archetype;
      let inner = '';
      if (arch === 'aperture') {
        inner = `<path d="M256 56 L364 164 A84 84 0 0 1 256 164 Z" fill="${accent}" transform="translate(0,${((1 - p1) * -42).toFixed(1)})"/>
          <path d="M456 256 L348 364 A84 84 0 0 1 348 256 Z" fill="${fg}" transform="translate(${((1 - p2) * 42).toFixed(1)},0)"/>
          <path d="M256 456 L148 348 A84 84 0 0 1 256 348 Z" fill="${fg}" transform="translate(0,${((1 - p2) * 42).toFixed(1)})"/>
          <path d="M56 256 L164 148 A84 84 0 0 1 164 256 Z" fill="${fg}" opacity="0.82" transform="translate(${((1 - p3) * -42).toFixed(1)},0)"/>
          <polygon points="256,214 298,256 256,298 214,256" fill="${accent}" opacity="${p3.toFixed(3)}"/>`;
      } else if (arch === 'prism') {
        inner = `<polygon points="256,56 430,156 256,256 82,156" fill="${accent}" transform="translate(0,${((1 - p1) * -44).toFixed(1)})"/>
          <polygon points="82,178 244,271 244,456 82,363" fill="${fg}" transform="translate(${((1 - p2) * -32).toFixed(1)},${((1 - p2) * 24).toFixed(1)})"/>
          <polygon points="430,178 268,271 268,456 430,363" fill="${fg}" opacity="0.72" transform="translate(${((1 - p3) * 32).toFixed(1)},${((1 - p3) * 24).toFixed(1)})"/>`;
      } else if (arch === 'orbit') {
        inner = `<path d="M376 136 A170 170 0 1 0 398 344" fill="none" stroke="${fg}" stroke-width="44" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${((1 - p1) * 100).toFixed(1)}"/>
          <path d="M168 344 A124 124 0 0 1 344 168" fill="none" stroke="${accent}" stroke-width="28" pathLength="100" stroke-dasharray="100" stroke-dashoffset="${((1 - p2) * 100).toFixed(1)}"/>
          <circle cx="386" cy="140" r="${(34 * p3).toFixed(1)}" fill="${accent}"/>`;
      } else if (arch === 'monolith') {
        inner = `<path d="M88 96 C88 80 100 68 116 68 L312 68 L88 292 Z" fill="${fg}" transform="translate(${((1 - p1) * -36).toFixed(1)},${((1 - p1) * -28).toFixed(1)})"/>
          <path d="M424 416 C424 432 412 444 396 444 L200 444 L424 220 Z" fill="${fg}" transform="translate(${((1 - p2) * 36).toFixed(1)},${((1 - p2) * 28).toFixed(1)})"/>
          <polygon points="366,68 424,68 424,126 126,424 88,424 88,346" fill="${accent}" opacity="${p3.toFixed(3)}"/>`;
      } else if (arch === 'monogram') {
        inner = `<rect x="64" y="64" width="384" height="384" rx="24" fill="${fg}" opacity="${p1.toFixed(3)}"/>
          <rect x="356" y="100" width="52" height="14" fill="${accent}" opacity="${p3.toFixed(3)}"/>
          <text x="256" y="324" text-anchor="middle" fill="#121214" font-size="${initials.length > 1 ? 192 : 236}" font-weight="500" opacity="${p2.toFixed(3)}" font-family="Didot,Bodoni MT,Georgia,serif">${esc(initials)}</text>`;
      } else {
        // Sculptural interlocking optical ribbon (piece-by-piece spring assembly, zero stray sheen box!)
        inner = `<path d="M188 128 C110 128 56 184 56 256 C56 328 110 384 188 384 C236 384 268 358 294 316 L248 286 C230 314 212 330 188 330 C142 330 110 298 110 256 C110 214 142 182 188 182 C222 182 246 204 274 256 C306 316 342 384 404 384 C432 384 456 374 456 374 L436 322 C424 328 414 330 404 330 C372 330 348 302 320 250 C288 190 254 128 188 128 Z" fill="${fg}" transform="translate(${((1 - p1) * -48).toFixed(1)},0)" opacity="${Math.min(1, p1 * 1.2).toFixed(3)}"/>
          <path d="M324 128 C294 128 268 140 248 164 L290 198 C302 186 312 182 324 182 C370 182 402 214 402 256 C402 298 370 330 324 330 L324 384 C402 384 456 328 456 256 C456 184 402 128 324 128 Z" fill="${accent}" transform="translate(${((1 - p2) * 48).toFixed(1)},0)" opacity="${Math.min(1, p2 * 1.2).toFixed(3)}"/>`;
      }
      markWrap.innerHTML = `<svg width="168" height="168" viewBox="0 0 512 512">${inner}</svg>`;
      textWrap.style.opacity = pText.toFixed(3);
      textWrap.style.transform = `translateX(${((1 - pText) * 24).toFixed(1)}px)`;
      if (urlEl) urlEl.style.opacity = kit.ease.outCubic(kit.clamp((u - 0.5) / 0.28, 0, 1)).toFixed(3);
    };
  }

  if (scene.layout === 'barrace' && scene.barrace) {
    const cfg = scene.barrace;
    const h1 = article.querySelector('h1');
    const head = document.createElement('div');
    head.className = 'px-br-head';
    const left = document.createElement('div');
    left.innerHTML = `<div class="px-3d-kicker" style="margin-bottom:10px">${esc(cfg.kicker)}</div>`;
    if (h1) left.append(h1);
    const periodEl = document.createElement('div');
    periodEl.className = 'px-br-period';
    head.append(left, periodEl);
    article.append(head);

    const board = document.createElement('div');
    board.className = 'px-br-board';
    board.innerHTML = '<div class="px-br-grid"><i></i><i></i><i></i><i></i></div><div class="px-br-ghost"></div>';
    const ghostEl = board.querySelector('.px-br-ghost');
    article.append(board);

    const race = kit.data.barRaceSampler(cfg.periods);
    // Put every authored snapshot on a real frame even when segment lengths do not divide evenly.
    const keyframes = cfg.periods.map((_, i) => Math.round(i * (totalFrames - 1) / (cfg.periods.length - 1)));
    const allNames = [...new Set(cfg.periods.flatMap(p => p.values.map(v => v.name)))];
    const rows = new Map(allNames.map(name => {
      const row = document.createElement('div');
      row.className = 'px-br-row';
      row.hidden = true;
      row.innerHTML = `<div class="px-br-rank">01</div><div class="px-br-label" data-pixeloop-read="1">${esc(name)}</div><div class="px-br-track"><div class="px-br-fill"></div></div><div class="px-br-val">0</div>`;
      board.append(row);
      return [name, { row, rank: row.querySelector('.px-br-rank'), fill: row.querySelector('.px-br-fill'), val: row.querySelector('.px-br-val') }];
    }));

    return frame => {
      const t = kit.clamp(frame, 0, totalFrames - 1);
      const segment = keyframes.findLastIndex(at => at <= t);
      const next = keyframes[segment + 1];
      const position = segment + (next === undefined ? 0 : (t - keyframes[segment]) / (next - keyframes[segment]));
      const { accent } = getColors();
      const { label, periodEnd, rows: ranked } = race.sample(position);
      periodEl.textContent = label;
      ghostEl.textContent = label;
      const availH = Math.max(1, (board.clientHeight || height * 0.56) - 12);
      const rowStep = Math.min(126, availH / race.slots);
      board.style.setProperty('--px-br-type', `${Math.max(11, Math.min(23, rowStep * 0.44))}px`);
      const present = new Set(ranked.map(row => row.name));
      rows.forEach((ui, name) => { ui.row.hidden = !present.has(name); });
      ranked.forEach(item => {
        const ui = rows.get(item.name);
        const { rank } = item;
        ui.row.style.height = `${Math.min(86, rowStep)}px`;
        ui.row.style.opacity = String(item.opacity);
        ui.row.style.transform = `translateY(${(item.position * rowStep + 12).toFixed(1)}px)`;
        ui.rank.textContent = String(rank + 1).padStart(2, '0');
        ui.rank.style.color = rank === 0 ? accent : 'inherit';
        ui.rank.style.opacity = rank === 0 ? '1' : '0.45';
        ui.fill.style.width = `${(item.value / race.maxValue) * 100}%`;
        ui.fill.style.background = rank === 0 ? accent : 'color-mix(in srgb,currentColor 20%,transparent)';
        ui.val.style.color = rank === 0 ? accent : 'inherit';
        const rounded = Number(item.value.toPrecision(4));
        const value = periodEnd || !Number.isFinite(rounded) ? item.value : rounded;
        ui.val.textContent = `${value}${cfg.unit ? ' ' + cfg.unit : ''}`;
      });
    };
  }

  if (scene.layout === 'device3d' && scene.device3d) {
    const split = document.createElement('div');
    split.className = 'px-3d-split';
    const left = document.createElement('div');
    left.className = 'px-3d-hud';
    left.style.maxWidth = '100%';
    const h1 = article.querySelector('h1');
    left.innerHTML = `<div class="px-3d-kicker">${esc(scene.device3d.badge)}</div>`;
    if (h1) left.append(h1);
    if (scene.device3d.subtitle) {
      const p = document.createElement('p');
      p.className = 'px-3d-sub';
      p.dataset.pixeloopRead = '1';
      p.textContent = scene.device3d.subtitle;
      left.append(p);
    }
    if (scene.device3d.metrics?.length) {
      const grid = document.createElement('div');
      grid.className = 'px-3d-metrics';
      grid.innerHTML = scene.device3d.metrics.map(m => `<div class="px-3d-metric"><strong>${esc(m.value)}</strong><span>${esc(m.label)}</span></div>`).join('');
      left.append(grid);
    }
    const right = document.createElement('div');
    right.className = 'px-3d-device-wrap';
    split.append(left, right);
    article.append(split);
    const { accent } = getColors();
    right.innerHTML = threeD.deviceShowcase({
      title: scene.title, subtitle: scene.device3d.subtitle, badge: scene.device3d.badge,
      imageSlot: !!scene.asset, accent,
    });
    const device = right.firstElementChild;
    const gloss = right.querySelector('[data-px-gloss]');
    if (scene.asset) right.querySelector('img').src = scene.asset;
    return frame => {
      const u = frame / Math.max(1, totalFrames - 1);
      const intro = kit.ease.outCubic(Math.min(1, u * 3.2));
      const baseTilt = scene.device3d.tilt ?? -14;
      const rotY = baseTilt + Math.sin(u * Math.PI * 1.4) * 5 + (1 - intro) * -12;
      const rotX = 7 + Math.cos(u * Math.PI) * 2.5;
      device.style.transform = threeD.perspectiveBox({ perspective: 1200, rotateX: rotX, rotateY: rotY });
      gloss.style.setProperty('--gloss-pos', `${15 + u * 70}%`);
      left.style.opacity = intro.toFixed(3);
      left.style.transform = `translateY(${((1 - intro) * 18).toFixed(1)}px)`;
    };
  }

  if (scene.layout === 'iso3d' && scene.iso3d) {
    const wrap = document.createElement('div');
    wrap.className = 'px-3d-svg-wrap';
    if (scene.iso3d.subtitle) {
      const sub = document.createElement('p');
      sub.className = 'px-3d-sub';
      sub.textContent = scene.iso3d.subtitle;
      article.append(sub);
    }
    article.append(wrap);
    return frame => {
      const u = Math.min(1, frame / Math.max(10, totalFrames * 0.62));
      const { accent, surface } = getColors();
      wrap.innerHTML = threeD.isoBars({
        items: scene.iso3d.items,
        progress: u,
        accent,
        surface,
        width: Math.max(760, Math.round(width * 0.82)),
        height: Math.max(420, Math.round(height * 0.62)),
      });
    };
  }

  if (scene.layout === 'stack3d' && scene.stack3d) {
    const wrap = document.createElement('div');
    wrap.className = 'px-3d-svg-wrap';
    if (scene.stack3d.subtitle) {
      const sub = document.createElement('p');
      sub.className = 'px-3d-sub';
      sub.textContent = scene.stack3d.subtitle;
      article.append(sub);
    }
    article.append(wrap);
    return frame => {
      const u = Math.min(1, frame / Math.max(10, totalFrames * 0.68));
      const { accent } = getColors();
      wrap.innerHTML = threeD.archStack({
        layers: scene.stack3d.layers,
        progress: u,
        accent,
        width: Math.max(780, Math.round(width * 0.84)),
        height: Math.max(430, Math.round(height * 0.64)),
      });
    };
  }

  if (scene.layout === 'parallax25d' && scene.parallax25d && kit.parallax) {
    const bg = document.createElement('div');
    bg.className = 'px-parallax-bg';
    article.prepend(bg);
    const planes = scene.parallax25d.layers.map(layer => {
      const img = document.createElement('img');
      img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
      img.src = layer.asset;
      img.alt = '';
      img.style.opacity = layer.opacity;
      bg.append(img);
      return { img, depth: layer.depth };
    });
    const hud = document.createElement('div');
    hud.className = 'px-3d-hud';
    hud.style.maxWidth = '58%';
    const h1 = article.querySelector('h1');
    hud.innerHTML = `<div class="px-3d-kicker">${esc(scene.parallax25d.kicker)}</div>`;
    if (h1) hud.append(h1);
    if (scene.parallax25d.subtitle) {
      const p = document.createElement('p');
      p.className = 'px-3d-sub';
      p.dataset.pixeloopRead = '1';
      p.textContent = scene.parallax25d.subtitle;
      hud.append(p);
    }
    article.append(hud);
    return frame => {
      const u = frame / Math.max(1, totalFrames - 1);
      const ptr = window.pixeloopPointer || { x: 0, y: 0 };
      const { accent, surface } = getColors();
      if (planes.length) {
        for (const {img,depth} of planes)
          img.style.transform = kit.parallax.layerTransform(depth, { progress: u, pointerX: ptr.x, pointerY: ptr.y });
      } else {
        const worldFn = kit.parallax.worlds[scene.parallax25d.world] ?? kit.parallax.worlds.alpine;
        bg.innerHTML = worldFn({ accent, surface, progress: u, pointerX: ptr.x, pointerY: ptr.y })
          .replaceAll('px-mist-a', `px-mist-a-${scene.id}`).replaceAll('px-planet', `px-planet-${scene.id}`);
      }
      hud.style.transform = kit.parallax.layerTransform(0.45, { progress: u, pointerX: ptr.x, pointerY: ptr.y, travelX: 38, travelY: 16, overscan: 0 });
    };
  }

  if (scene.layout === 'explainer' && scene.explainer && kit.math) {
    const cfg = scene.explainer;
    const h1 = article.querySelector('h1');
    const topKicker = document.createElement('div');
    topKicker.className = 'px-3d-kicker';
    topKicker.style.position = 'relative';
    topKicker.style.zIndex = '2';
    topKicker.textContent = cfg.kicker;
    if (h1) h1.before(topKicker);
    const split = document.createElement('div');
    split.className = cfg.steps?.length ? 'px-explainer-split' : 'px-3d-svg-wrap';
    const chartWrap = document.createElement('div');
    chartWrap.className = 'px-3d-svg-wrap';
    split.append(chartWrap);
    let stepNodes = [];
    if (cfg.steps?.length) {
      const col = document.createElement('div');
      col.className = 'px-explainer-steps';
      stepNodes = cfg.steps.map((txt, idx) => {
        const d = document.createElement('div');
        d.className = 'px-explainer-step';
        d.dataset.pixeloopRead = '1';
        d.innerHTML = `<strong style="color:var(--accent);margin-right:8px">0${idx + 1}</strong>${esc(txt)}`;
        col.append(d);
        return d;
      });
      split.append(col);
    }
    const equation = cfg.mode === 'calculus' ? kit.data.parseQuadratic(cfg.formula) : null;
    const bannerFormula = equation?.formula ?? (cfg.mode === 'vector' ? cfg.formula : '');
    const texBanner = bannerFormula && kit.math.renderTex
      ? document.createElement('div') : null;
    if (texBanner) {
      texBanner.className = 'px-tex-banner';
      article.append(texBanner);
    }
    article.append(split);
    return frame => {
      const u = frame / Math.max(1, totalFrames - 1);
      const { accent } = getColors();
      const svgW = Math.max(760, Math.round(width * (cfg.steps?.length ? 0.56 : 0.84)));
      const svgH = Math.max(360, Math.round(height * (texBanner ? 0.45 : 0.62)));
      if (texBanner) {
        texBanner.innerHTML = kit.math.renderTex(bannerFormula, { fontSize: 34, color: '#f8fafc', accent, height: 86 });
      }
      if (cfg.mode === 'neural') {
        chartWrap.innerHTML = kit.math.neuralGraph({ layers: cfg.layers, labels: cfg.labels, progress: u, accent, width: svgW, height: svgH });
      } else if (cfg.mode === 'formula' && kit.math.morphFormula) {
        chartWrap.innerHTML = kit.math.morphFormula(cfg.fromFormula, cfg.toFormula, u, { fontSize: 58, color: '#f8fafc', accent, width: svgW, height: Math.min(260, svgH) });
      } else if (cfg.mode === 'vector' && kit.math.vectorField) {
        chartWrap.innerHTML = kit.math.vectorField({ progress: u, accent, width: svgW, height: svgH });
      } else if (cfg.mode === 'attention' && kit.math.attentionHeatmap) {
        chartWrap.innerHTML = kit.math.attentionHeatmap({ tokens: cfg.tokens, weights: cfg.weights, progress: u, accent, width: svgW, height: svgH });
      } else {
        chartWrap.innerHTML = kit.math.calculusStage({ progress: u, accent, width: svgW, height: svgH, equation, showLabel: !texBanner });
      }
      if (stepNodes.length) {
        const active = Math.min(stepNodes.length - 1, Math.floor(u * stepNodes.length));
        stepNodes.forEach((n, idx) => n.classList.toggle('active', idx <= active));
      }
    };
  }

  const mountAdAtmosphere = (accent, variant = 'rings') => {
    variant += `-${scene.id}`;
    const bg = document.createElement('div');
    bg.className = 'px-ad-atmos';
    const isPort = height > width;
    const cx = isPort ? width * 0.78 : width * 0.80;
    const cy = isPort ? height * 0.18 : height * 0.44;
    const r1 = Math.round(Math.min(width, height) * (isPort ? 0.34 : 0.38));
    const r2 = Math.round(r1 * 1.48);
    const r3 = Math.round(r1 * 0.62);
    bg.innerHTML = `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="ad-glow-${variant}" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${accent}" stop-opacity="0.34"/>
          <stop offset="55%" stop-color="${accent}" stop-opacity="0.09"/>
          <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="ad-beam-${variant}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${accent}" stop-opacity="0.16"/>
          <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <circle cx="${cx}" cy="${cy}" r="${r2}" fill="url(#ad-glow-${variant})"/>
      <circle cx="${cx}" cy="${cy}" r="${r1}" fill="none" stroke="${accent}" stroke-opacity="0.24" stroke-width="1.5"/>
      <circle cx="${cx}" cy="${cy}" r="${r2 * 0.88}" fill="none" stroke="${accent}" stroke-opacity="0.12" stroke-width="1" stroke-dasharray="6 10"/>
      <circle cx="${cx}" cy="${cy}" r="${r3}" fill="url(#ad-beam-${variant})" stroke="${accent}" stroke-opacity="0.32" stroke-width="1.2"/>
      <path d="M ${Math.round(width*0.045)} ${Math.round(height*0.065)} h 28 M ${Math.round(width*0.045)} ${Math.round(height*0.065)} v 28" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.6" fill="none"/>
      <path d="M ${Math.round(width*0.955)} ${Math.round(height*0.065)} h -28 M ${Math.round(width*0.955)} ${Math.round(height*0.065)} v 28" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.6" fill="none"/>
      <line x1="${Math.round(width*0.045)}" y1="${Math.round(height*0.94)}" x2="${Math.round(width*0.955)}" y2="${Math.round(height*0.94)}" stroke="${accent}" stroke-opacity="0.14" stroke-width="1"/>
    </svg>`;
    article.prepend(bg);
    return bg;
  };

  if (scene.layout === 'adhook' && scene.adhook) {
    const cfg = scene.adhook;
    const h1 = article.querySelector('h1');
    const atmos = mountAdAtmosphere(getColors().accent, 'hook');
    const card = document.createElement('div');
    card.className = 'px-ad-card';
    card.innerHTML = `<div class="px-3d-kicker">${esc(cfg.kicker)}</div>` + (cfg.badge ? `<div class="px-ad-pill">✦ ${esc(cfg.badge)}</div>` : '');
    if (h1) card.append(h1);
    const rule = document.createElement('div'); rule.className = 'px-ad-rule'; card.append(rule);
    if (cfg.metric) {
      const m = document.createElement('div');
      m.className = 'px-ad-hero-metric';
      m.innerHTML = `<strong>${esc(cfg.metric)}</strong><span>${esc(cfg.metricLabel)}</span>`;
      card.append(m);
    }
    if (cfg.subtitle) {
      const p = document.createElement('p');
      p.className = 'px-3d-sub';
      p.dataset.pixeloopRead = '1';
      p.textContent = cfg.subtitle;
      card.append(p);
    }
    article.append(card);
    return frame => {
      const p = kit.spring({ frame, fps, config: { stiffness: 170, damping: 16 } });
      const phase = frame / Math.max(1, totalFrames - 1);
      rule.style.transformOrigin = 'left';
      rule.style.transform = `scaleX(${kit.ease.outCubic(kit.clamp((phase - .18) * 5))})`;
      const sub = card.querySelector('.px-3d-sub');
      if (sub) sub.style.opacity = .9 * kit.ease.outCubic(kit.clamp((phase - .34) * 4));
      card.style.opacity = Math.min(1, p * 1.4).toFixed(3);
      card.style.transform = `translateY(${((1 - p) * 26).toFixed(1)}px) scale(${(0.96 + 0.04 * p).toFixed(4)})`;
      atmos.style.transform = `scale(${(1 + (frame / totalFrames) * 0.05).toFixed(4)})`;
    };
  }

  if (scene.layout === 'adoffer' && scene.adoffer) {
    const cfg = scene.adoffer;
    const h1 = article.querySelector('h1');
    const atmos = mountAdAtmosphere(getColors().accent, 'offer');
    const box = document.createElement('div');
    box.className = 'px-offer-box';
    box.innerHTML = `<div class="px-ad-pill">★ ${esc(cfg.badge)}</div>`;
    if (h1) box.append(h1);
    const pr = document.createElement('div');
    pr.className = 'px-price-row';
    pr.innerHTML = `<span class="px-price-sale" data-pixeloop-read="1">${esc(cfg.salePrice)}</span>` + (cfg.originalPrice ? `<span class="px-price-orig">${esc(cfg.originalPrice)}</span>` : '');
    box.append(pr);
    if (cfg.perks?.length) {
      const pk = document.createElement('div');
      pk.className = 'px-perks';
      pk.innerHTML = cfg.perks.map(item => `<span class="px-perk">✓ ${esc(item)}</span>`).join('');
      box.append(pk);
    }
    article.append(box);
    return frame => {
      const p = kit.spring({ frame, fps, config: { stiffness: 155, damping: 15 } });
      box.style.opacity = Math.min(1, p * 1.35).toFixed(3);
      box.style.transform = `translateY(${((1 - p) * 28).toFixed(1)}px)`;
      atmos.style.transform = `scale(${(1 + (frame / totalFrames) * 0.04).toFixed(4)})`;
    };
  }

  if (scene.layout === 'adproof' && scene.adproof) {
    const cfg = scene.adproof;
    const h1 = article.querySelector('h1');
    mountAdAtmosphere(getColors().accent, 'proof');
    const box = document.createElement('div');
    box.className = 'px-proof-box';
    if (cfg.rating) {
      const stars = Number.isInteger(cfg.rating) ? '★'.repeat(cfg.rating) + '☆'.repeat(5 - cfg.rating) : `★ ${cfg.rating} / 5`;
      box.innerHTML = `<div class="px-stars">${stars}</div>`;
    }
    if (h1) box.append(h1);
    const m = document.createElement('div');
    m.className = 'px-ad-hero-metric';
    m.innerHTML = `<strong>${esc(cfg.metric)}</strong><span>${esc(cfg.metricLabel)}</span>`;
    const q = document.createElement('p');
    q.className = 'px-quote';
    q.dataset.pixeloopRead = '1';
    q.textContent = cfg.author ? `“${cfg.quote}”` : cfg.quote;
    const a = document.createElement('div');
    a.className = 'px-3d-sub';
    a.textContent = `— ${cfg.author}`;
    if (cfg.metric) box.append(m);
    if (cfg.quote) box.append(q);
    if (cfg.author && cfg.quote) box.append(a);
    article.append(box);
    return frame => {
      const p = kit.ease.outCubic(Math.min(1, frame / Math.max(8, totalFrames * 0.28)));
      box.style.opacity = p.toFixed(3);
      box.style.transform = `translateY(${((1 - p) * 22).toFixed(1)}px)`;
    };
  }

  if (scene.layout === 'adcta' && scene.adcta) {
    const cfg = scene.adcta;
    const h1 = article.querySelector('h1');
    const quiet=cfg.finish&&!cfg.url;
    const atmos=quiet?null:mountAdAtmosphere(getColors().accent, 'cta');
    if(quiet)article.classList.add('px-signed');
    const wrap = document.createElement('div');
    wrap.className = 'px-cta-wrap';
    const left = document.createElement('div');
    left.className = 'px-ad-card';
    left.innerHTML = `<div class="px-3d-kicker">${esc(cfg.kicker)}</div>`;
    if(quiet&&!cfg.kicker)left.replaceChildren();
    if(quiet&&cfg.finish==='results'){
      const marks=document.createElement('div');
      marks.className='px-identity';
      marks.innerHTML='<i></i><i></i><i></i>';
      left.prepend(marks);
    }
    if (h1) left.append(h1);
    if (cfg.subline) {
      const p = document.createElement('p');
      p.className = 'px-3d-sub';
      p.dataset.pixeloopRead = '1';
      p.textContent = cfg.subline;
      left.append(p);
    }
    const btn = document.createElement('div');
    btn.className = 'px-cta-btn';
    const [r,g,b] = kit.threeD.hexToVec3(getColors().accent);
    if (.2126*r + .7152*g + .0722*b < .48) btn.style.setProperty('--button-ink','#ffffff');
    btn.dataset.pixeloopRead = '1';
    btn.textContent = `${cfg.button} →`;
    left.append(btn);
    if (cfg.note) {
      const n = document.createElement('small');
      n.style.opacity = '.55';
      n.textContent = cfg.note;
      left.append(n);
    }
    wrap.append(left);
    if (cfg.url && kit.ad?.qrSvg) {
      try {
        const url = kit.ad.validateUrl(cfg.url);
        if (url) {
          const qr = document.createElement('div');
          qr.className = 'px-cta-qr';
          qr.innerHTML = kit.ad.qrSvg(url, { size: width < height ? 136 : 164 }) + '<small>SCAN TO EXPLORE</small>';
          wrap.append(qr);
        }
      } catch (error) {
        const issue = document.createElement('p');
        issue.className = 'px-visual-error';
        issue.setAttribute('role', 'alert');
        issue.textContent = `无法生成二维码：${error.message}`;
        wrap.append(issue);
      }
    }
    article.append(wrap);
    return frame => {
      const p = kit.spring({ frame, fps, config: { stiffness: 150, damping: 16 } });
      wrap.style.opacity = Math.min(1, p * 1.4).toFixed(3);
      wrap.style.transform = `scale(${(0.95 + 0.05 * p).toFixed(4)})`;
      if(atmos)atmos.style.transform = `scale(${(1 + (frame / totalFrames) * 0.04).toFixed(4)})`;
    };
  }

  return null;
}
