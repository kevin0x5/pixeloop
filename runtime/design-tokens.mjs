import { Invalid } from './domain.mjs';

// Zero-dependency OKLCH tonal roles from a brand seed, with optional authored colors.

const clamp01 = v => Math.max(0, Math.min(1, v));
const srgbToLinear = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const linearToSrgb = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(clamp01(c), 1 / 2.4) - 0.055);

export function parseHex(hex) {
  const s = String(hex ?? '').trim().replace(/^#/, '');
  const full = s.length === 3 ? s.split('').map(c => c + c).join('') : s;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Invalid(`无效的十六进制颜色：${hex}`);
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ];
}

export function rgbToHex(r, g, b) {
  const h = v => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

export const normalizeHex = hex => rgbToHex(...parseHex(hex));

export function hexToOklch(hex) {
  const [sr, sg, sb] = parseHex(hex);
  const r = srgbToLinear(sr), g = srgbToLinear(sg), b = srgbToLinear(sb);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const b2 = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  const C = Math.hypot(a, b2);
  let H = Math.atan2(b2, a) * (180 / Math.PI);
  if (H < 0) H += 360;
  return { L, C, H };
}

export function oklchToHex(L, C, H) {
  const rad = (H * Math.PI) / 180;
  const a = C * Math.cos(rad);
  const b = C * Math.sin(rad);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
  return rgbToHex(linearToSrgb(r), linearToSrgb(g), linearToSrgb(bl));
}

function relLuminance(hex) {
  const [r, g, b] = parseHex(hex).map(srgbToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Keep full precision for threshold decisions; only presentation rounds.
export function contrastRatio(hex1, hex2) {
  const l1 = relLuminance(hex1), l2 = relLuminance(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

export const TEXT_CONTRAST_MIN = 4.5;
const GRAPHIC_CONTRAST_MIN = 3;
const neutralInk = background => contrastRatio('#000000', background) >= contrastRatio('#ffffff', background) ? '#000000' : '#ffffff';
const readableInk = (preferred, background) =>
  contrastRatio(preferred, background) >= TEXT_CONTRAST_MIN ? preferred : neutralInk(background);

const lightStyles = new Set(['linen', 'gallery', 'swiss', 'editorial', 'paper', 'ink', 'expressive']);
export const isTonalStyle = style => style === 'expressive' || style === 'precision';

// Brand Kit exports and native tonal scenes use the same style, seed and palette rules.
export function deriveStyleTonalSystem({ style = 'precision', seed, palette, brandName } = {}) {
  const mode = palette?.surface === undefined
    ? (lightStyles.has(style) ? 'light' : 'dark')
    : (neutralInk(palette.surface) === '#ffffff' ? 'dark' : 'light');
  return deriveTonalSystem({
    seed: palette?.accent ?? seed, mode, variant: isTonalStyle(style) ? style : 'editorial', brandName, palette,
  });
}

export function deriveTonalSystem({
  seed,
  mode = 'light',
  variant = 'expressive',
  brandName = 'Pixeloop System',
  palette,
} = {}) {
  seed = normalizeHex(seed ?? palette?.accent ?? '#635bff');
  const { C: rawC, H } = hexToOklch(seed);
  const dark = String(mode).toLowerCase() === 'dark';
  const v = ['expressive', 'precision', 'editorial', 'monochrome'].includes(variant) ? variant : 'expressive';
  const tintC = v === 'monochrome' ? 0.002 : v === 'precision' ? 0.006 : v === 'editorial' ? 0.011 : 0.022;
  const priC = v === 'monochrome' ? 0.004 : Math.max(0.11, Math.min(0.22, rawC || 0.16));
  const secH = (H + 34) % 360;
  const terH = (H + 148) % 360;

  const colors = dark ? {
    canvas: oklchToHex(v === 'precision' ? 0.135 : 0.155, tintC, H),
    surfaceLow: oklchToHex(v === 'precision' ? 0.165 : 0.185, tintC * 1.1, H),
    surfaceCard: oklchToHex(v === 'precision' ? 0.205 : 0.225, tintC * 1.25, H),
    surfaceHigh: oklchToHex(v === 'precision' ? 0.265 : 0.275, tintC * 1.35, H),
    inkPrimary: oklchToHex(0.975, tintC * 0.4, H),
    inkSecondary: oklchToHex(0.845, tintC * 0.6, H),
    inkTertiary: oklchToHex(0.665, tintC * 0.5, H),
    inkMuted: oklchToHex(0.515, tintC * 0.4, H),
    outlineSubtle: 'rgba(255,255,255,0.06)',
    outline: 'rgba(255,255,255,0.10)',
    outlineStrong: 'rgba(255,255,255,0.18)',
    primary: oklchToHex(0.74, priC, H),
    onPrimary: oklchToHex(0.16, tintC, H),
    primaryContainer: oklchToHex(0.30, priC * 0.62, H),
    onPrimaryContainer: oklchToHex(0.93, priC * 0.22, H),
    secondary: oklchToHex(0.76, priC * 0.48, secH),
    secondaryContainer: oklchToHex(0.27, priC * 0.34, secH),
    onSecondaryContainer: oklchToHex(0.90, priC * 0.18, secH),
    tertiary: oklchToHex(0.77, priC * 0.52, terH),
    tertiaryContainer: oklchToHex(0.29, priC * 0.38, terH),
    onTertiaryContainer: oklchToHex(0.92, priC * 0.18, terH),
  } : {
    canvas: oklchToHex(v === 'editorial' ? 0.962 : 0.968, tintC * 0.85, H),
    surfaceLow: oklchToHex(0.985, tintC * 0.5, H),
    surfaceCard: oklchToHex(v === 'expressive' ? 0.938 : 0.995, tintC * 1.15, H),
    surfaceHigh: oklchToHex(v === 'expressive' ? 0.904 : 0.945, tintC * 1.4, H),
    inkPrimary: oklchToHex(0.195, tintC * 0.7, H),
    inkSecondary: oklchToHex(0.375, tintC * 0.6, H),
    inkTertiary: oklchToHex(0.515, tintC * 0.5, H),
    inkMuted: oklchToHex(0.625, tintC * 0.4, H),
    outlineSubtle: 'rgba(20,20,24,0.06)',
    outline: 'rgba(20,20,24,0.11)',
    outlineStrong: 'rgba(20,20,24,0.22)',
    primary: oklchToHex(0.49, priC, H),
    onPrimary: '#ffffff',
    primaryContainer: oklchToHex(0.89, priC * 0.45, H),
    onPrimaryContainer: oklchToHex(0.22, priC * 0.55, H),
    secondary: oklchToHex(0.47, priC * 0.42, secH),
    secondaryContainer: oklchToHex(0.90, priC * 0.32, secH),
    onSecondaryContainer: oklchToHex(0.24, priC * 0.38, secH),
    tertiary: oklchToHex(0.50, priC * 0.48, terH),
    tertiaryContainer: oklchToHex(0.91, priC * 0.36, terH),
    onTertiaryContainer: oklchToHex(0.24, priC * 0.42, terH),
  };

  // Author colors are fixed. Recompute only generated foregrounds against
  // their final backgrounds; report any remaining failure without recoloring.
  for (const [role, token] of [['surface', 'canvas'], ['text', 'inkPrimary'], ['accent', 'primary']]) {
    if (palette?.[role] !== undefined) colors[token] = normalizeHex(palette[role]);
  }
  for (const [ink, surface] of [
    ['inkSecondary', 'canvas'], ['inkTertiary', 'canvas'], ['onPrimary', 'primary'],
    ['onPrimaryContainer', 'primaryContainer'], ['onSecondaryContainer', 'secondaryContainer'],
    ['onTertiaryContainer', 'tertiaryContainer'],
  ]) {
    colors[ink] = readableInk(colors[ink], colors[surface]);
  }

  const typography = v === 'precision' ? {
    displayFont: '"Inter","SF Pro Display","PingFang SC",system-ui,sans-serif',
    bodyFont: '"Inter","SF Pro Text","PingFang SC",system-ui,sans-serif',
    monoFont: '"JetBrains Mono","SF Mono",Menlo,monospace',
    displayWeight: 510,
    emphasisWeight: 590,
    bodyWeight: 400,
    displayTracking: '-0.032em',
    displayLineHeight: 1.04,
    fontFeatures: '"cv01" 1, "ss03" 1, "kern" 1',
  } : v === 'editorial' ? {
    displayFont: 'Didot,"Bodoni MT",Georgia,"Songti SC",serif',
    bodyFont: '"SF Pro Text","Inter","PingFang SC",system-ui,sans-serif',
    monoFont: '"JetBrains Mono","SF Mono",Menlo,monospace',
    displayWeight: 500,
    emphasisWeight: 600,
    bodyWeight: 400,
    displayTracking: '-0.024em',
    displayLineHeight: 1.08,
    fontFeatures: '"kern" 1, "liga" 1',
  } : {
    displayFont: '"SF Pro Display","Inter","PingFang SC",system-ui,sans-serif',
    bodyFont: '"SF Pro Text","Inter","PingFang SC",system-ui,sans-serif',
    monoFont: '"JetBrains Mono","SF Mono",Menlo,monospace',
    displayWeight: 660,
    emphasisWeight: 600,
    bodyWeight: 420,
    displayTracking: '-0.036em',
    displayLineHeight: 1.06,
    fontFeatures: '"kern" 1, "liga" 1',
  };

  const shape = v === 'expressive'
    ? { radiusCard: '28px', radiusPanel: '36px', radiusControl: '14px', radiusChip: '8px', radiusPill: '999px' }
    : v === 'precision'
      ? { radiusCard: '12px', radiusPanel: '16px', radiusControl: '8px', radiusChip: '6px', radiusPill: '999px' }
      : { radiusCard: '14px', radiusPanel: '20px', radiusControl: '10px', radiusChip: '6px', radiusPill: '999px' };

  const motion = v === 'expressive'
    ? { curve: 'cubic-bezier(0.34, 1.45, 0.5, 1)', durationFast: '220ms', durationEnter: '420ms' }
    : { curve: 'cubic-bezier(0.16, 1, 0.3, 1)', durationFast: '160ms', durationEnter: '360ms' };

  return {
    name: brandName,
    seed,
    mode: dark ? 'dark' : 'light',
    variant: v,
    colors,
    typography,
    shape,
    motion,
    contrastAudit: {
      inkOnCanvas: contrastRatio(colors.inkPrimary, colors.canvas),
      secondaryOnCanvas: contrastRatio(colors.inkSecondary, colors.canvas),
      onPrimaryContrast: contrastRatio(colors.onPrimary, colors.primary),
      onPrimaryContainerContrast: contrastRatio(colors.onPrimaryContainer, colors.primaryContainer),
      primaryOnCanvas: contrastRatio(colors.primary, colors.canvas),
    },
  };
}

export function renderTokensCss(sys, { selector = ':root', brandAliases = false } = {}) {
  const c = sys.colors;
  const t = sys.typography;
  const s = sys.shape;
  const m = sys.motion;
  const notice = brandAliases && sys.contrastAudit.inkOnCanvas < TEXT_CONTRAST_MIN
    ? `/* Primary ink on canvas: ${contrastLabel(sys.contrastAudit.inkOnCanvas)}. */\n` : '';
  return `${notice}${selector} {
  /* 4-Tier Tonal Surface Elevation */
  --px-canvas: ${c.canvas};
  --px-surface-low: ${c.surfaceLow};
  --px-surface-card: ${c.surfaceCard};
  --px-surface-high: ${c.surfaceHigh};

  /* 4-Tier Ink Luminance Hierarchy */
  --px-ink-primary: ${c.inkPrimary};
  --px-ink-secondary: ${c.inkSecondary};
  --px-ink-tertiary: ${c.inkTertiary};
  --px-ink-muted: ${c.inkMuted};

  /* 3-Tier Structural Borders */
  --px-outline-subtle: ${c.outlineSubtle};
  --px-outline: ${c.outline};
  --px-outline-strong: ${c.outlineStrong};

  /* Chromatic Role Containers */
  --px-primary: ${c.primary};
  --px-on-primary: ${c.onPrimary};
  --px-primary-container: ${c.primaryContainer};
  --px-on-primary-container: ${c.onPrimaryContainer};
  --px-secondary: ${c.secondary};
  --px-secondary-container: ${c.secondaryContainer};
  --px-on-secondary-container: ${c.onSecondaryContainer};
  --px-tertiary: ${c.tertiary};
  --px-tertiary-container: ${c.tertiaryContainer};
  --px-on-tertiary-container: ${c.onTertiaryContainer};

  /* Typography, Shape & Motion */
  --px-font-display: ${t.displayFont};
  --px-font-body: ${t.bodyFont};
  --px-font-mono: ${t.monoFont};
  --px-weight-display: ${t.displayWeight};
  --px-weight-body: ${t.bodyWeight};
  --px-tracking-display: ${t.displayTracking};
  --px-line-height-display: ${t.displayLineHeight};
  --px-font-features: ${t.fontFeatures};
  --px-radius-card: ${s.radiusCard};
  --px-radius-panel: ${s.radiusPanel};
  --px-radius-control: ${s.radiusControl};
  --px-radius-chip: ${s.radiusChip};
  --px-radius-pill: ${s.radiusPill};
  --px-motion-curve: ${m.curve};${brandAliases ? `

  /* Brand Kit compatibility aliases. Edit the --px-* roles above. */
  --brand-surface: var(--px-canvas);
  --brand-text: var(--px-ink-primary);
  --brand-accent: var(--px-primary);` : ''}
}
`;
}

// Round down for display so a failing ratio never prints as the threshold.
const contrastLabel = (ratio, minimum = TEXT_CONTRAST_MIN) =>
  `${(Math.floor(ratio * 100) / 100).toFixed(2)}:1 (${ratio >= minimum ? 'passes' : 'below'} ${minimum}:1)`;

// Emits Pixeloop's DESIGN.md subset, not a general external schema implementation.
export function renderStandardDesignMd(sys, {
  tagline = '', archetype = 'loop', style = isTonalStyle(sys.variant) ? sys.variant : 'graphite',
  aspectRatio = '16:9', brandName = sys.name, kitName,
} = {}) {
  const c = sys.colors;
  const t = sys.typography;
  const s = sys.shape;
  const m = sys.motion;
  const name = String(sys.name ?? '').replace(/\s+/g, ' ');
  const serializedName = String(brandName ?? '');
  return `---
name: ${JSON.stringify(serializedName)}
${kitName === undefined ? '' : `kitName: ${JSON.stringify(kitName)}\n`}style: ${JSON.stringify(style)}
aspectRatio: ${JSON.stringify(aspectRatio)}
mode: ${sys.mode}
variant: ${sys.variant}
seed: ${JSON.stringify(sys.seed)}
archetype: ${JSON.stringify(archetype)}
tokens:
  colors:
    canvas: ${JSON.stringify(c.canvas)}
    surfaceLow: ${JSON.stringify(c.surfaceLow)}
    surfaceCard: ${JSON.stringify(c.surfaceCard)}
    surfaceHigh: ${JSON.stringify(c.surfaceHigh)}
    inkPrimary: ${JSON.stringify(c.inkPrimary)}
    inkSecondary: ${JSON.stringify(c.inkSecondary)}
    inkTertiary: ${JSON.stringify(c.inkTertiary)}
    primary: ${JSON.stringify(c.primary)}
    onPrimary: ${JSON.stringify(c.onPrimary)}
    primaryContainer: ${JSON.stringify(c.primaryContainer)}
    tertiaryContainer: ${JSON.stringify(c.tertiaryContainer)}
  shape:
    card: ${JSON.stringify(s.radiusCard)}
    panel: ${JSON.stringify(s.radiusPanel)}
    control: ${JSON.stringify(s.radiusControl)}
  motion:
    curve: ${JSON.stringify(m.curve)}
---

# DESIGN.md — ${name}

${tagline ? `> ${tagline}\n\n` : ''}## 1. Visual Theme & Atmosphere
- **Variant**: \`${sys.variant}\` (${sys.mode} mode), mathematically derived in perceptual OKLCH space from seed \`${sys.seed}\`.
- **Philosophy**: Surface elevation comes from calibrated tonal container steps and quiet structural borders—never heavy drop shadows or neon chrome overload.

## 2. Color Palette & Roles
| Role | Hex / Value | Function | Contrast |
| :--- | :--- | :--- | :--- |
| **Canvas** | \`${c.canvas}\` | Primary full-bleed backdrop | — |
| **Surface Low** | \`${c.surfaceLow}\` | Quiet sidebar / subtle section step | — |
| **Surface Card** | \`${c.surfaceCard}\` | Resting card / tonal container | — |
| **Surface High** | \`${c.surfaceHigh}\` | Elevated panel / active state | — |
| **Primary Ink** | \`${c.inkPrimary}\` | Headlines & primary figures | On canvas: ${contrastLabel(sys.contrastAudit.inkOnCanvas)} |
| **Secondary Ink** | \`${c.inkSecondary}\` | Body copy & descriptions | On canvas: ${contrastLabel(sys.contrastAudit.secondaryOnCanvas)} |
| **Tertiary Ink** | \`${c.inkTertiary}\` | Metadata, axis labels, timestamps | — |
| **Primary Accent** | \`${c.primary}\` | Primary CTA, active highlight | CTA text: ${contrastLabel(sys.contrastAudit.onPrimaryContrast)}; mark on canvas: ${contrastLabel(sys.contrastAudit.primaryOnCanvas, GRAPHIC_CONTRAST_MIN)} |
| **Primary Container** | \`${c.primaryContainer}\` | Soft tonal accent surface | Container text: ${contrastLabel(sys.contrastAudit.onPrimaryContainerContrast)} |
| **Tertiary Container** | \`${c.tertiaryContainer}\` | Secondary highlight / organic badge | — |

These checks compare individual color pairs, not the finished artwork. Brand Kit import and application require primary text to reach 4.5:1 against the canvas.

## 3. Typography Rules
- **Display**: ${t.displayFont} (weight \`${t.displayWeight}\`, tracking \`${t.displayTracking}\`, line-height \`${t.displayLineHeight}\`)
- **Body**: ${t.bodyFont} (weight \`${t.bodyWeight}\`, relaxed line-height \`1.5\`)
- **Mono**: ${t.monoFont} (tabular numerals enabled everywhere)
- **OpenType Features**: \`${t.fontFeatures}\`

## 4. Component Stylings
- **Cards**: \`${s.radiusCard}\` radius, filled with \`${c.surfaceCard}\`, resting shadowless.
- **Controls & Buttons**: \`${s.radiusControl}\` / \`${s.radiusPill}\` pill CTAs filled with \`${c.primary}\` + \`${c.onPrimary}\`.
- **Filter Chips**: \`${s.radiusChip}\` crisp corner contrast.

## 5. Layout Principles
- Strict \`4px\` spatial rhythm across padding, gaps, and section cadence.
- Every frame carries **one bright focal element** surrounded by calm negative space.

## 6. Depth & Elevation
- Tonal container layering (\`canvas → surfaceLow → surfaceCard → surfaceHigh\`) + \`1px\` hairlines (\`${c.outlineSubtle}\` / \`${c.outline}\`).

## 7. Do's and Don'ts
- **Do**: Reserve \`${c.primary}\` for the single most meaningful action or metric in each frame.
- **Don't**: Never apply gradient text, colored neon box-shadows, emoji icons, or CJK italics.

## 8. Responsive & Multi-Aspect Behavior
- Maintain readable hierarchy across \`16:9\` (1080p/4K), \`3:4\` / \`4:5\` editorial cards, and \`9:16\` mobile video safe zones.

## 9. Agent Quick Reference
- **Brand Name**: ${serializedName.replace(/\s+/g, ' ')}
- **Surface**: \`${c.canvas}\`
- **Primary Text**: \`${c.inkPrimary}\`
- **Accent**: \`${c.primary}\`
- **Visual Style**: \`${style}\`
- **Default Aspect Ratio**: \`${aspectRatio}\`

Pixeloop imports a YAML subset of single-line values in block mappings: \`name\`, optional \`kitName\`, \`style\`, \`aspectRatio\`, and \`tokens.colors\` (\`canvas\`, \`inkPrimary\`, \`primary\`). Quote hex values so YAML treats them as colors, not comments. These fields take precedence over the legacy quick-reference text. For tokens.css migration, Pixeloop reads literal \`--px-canvas\`, \`--px-ink-primary\` and \`--px-primary\` (or legacy \`--brand-surface\`, \`--brand-text\` and \`--brand-accent\`). Other tokens are generated from the kit and are not stored as editable Brand Kit fields. This is not a full implementation of an external DESIGN.md specification.
`;
}

// Generates a self-contained Light + Dark Visual Specimen Sheet HTML (preview.html)
export function renderDesignSpecSheetHtml(sys) {
  const panelSystem = mode => sys.mode === mode ? sys
    : deriveTonalSystem({ seed: sys.seed, mode, variant: sys.variant, brandName: sys.name });
  const light = panelSystem('light');
  const dark = panelSystem('dark');
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const panel = (s, label) => `
    <section style="background:${s.colors.canvas};color:${s.colors.inkPrimary};border-radius:${s.shape.radiusPanel};padding:36px;border:1px solid ${s.colors.outline};display:grid;gap:24px">
      <div style="display:flex;justify-content:space-between;align-items:baseline">
        <div>
          <div style="font:600 12px/1 ${s.typography.monoFont};color:${s.colors.inkTertiary};letter-spacing:.12em">${esc(label)} · ${esc(s.variant.toUpperCase())}</div>
          <h2 style="margin:8px 0 0;font-family:${s.typography.displayFont};font-size:40px;font-weight:${s.typography.displayWeight};letter-spacing:${s.typography.displayTracking};line-height:1.05">${esc(s.name)}</h2>
        </div>
        <span style="padding:10px 20px;border-radius:${s.shape.radiusPill};background:${s.colors.primary};color:${s.colors.onPrimary};font:600 14px/1 ${s.typography.bodyFont}">Primary CTA · ${contrastLabel(s.contrastAudit.onPrimaryContrast)}</span>
      </div>
      <div style="font:400 14px/1.35 ${s.typography.bodyFont};color:${s.colors.inkSecondary}">Primary ink on canvas · ${contrastLabel(s.contrastAudit.inkOnCanvas)}</div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px">
        ${[
          ['Canvas', s.colors.canvas],
          ['Surface Low', s.colors.surfaceLow],
          ['Surface Card', s.colors.surfaceCard],
          ['Surface High', s.colors.surfaceHigh],
        ].map(([n, hex]) => `<div style="background:${hex};border:1px solid ${s.colors.outline};border-radius:${s.shape.radiusCard};padding:18px;display:grid;gap:8px"><strong style="font-size:14px">${n}</strong><code style="font:500 12px/1 ${s.typography.monoFont};color:${s.colors.inkSecondary}">${hex}</code></div>`).join('')}
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px">
        <div style="background:${s.colors.primaryContainer};color:${s.colors.onPrimaryContainer};border-radius:${s.shape.radiusCard};padding:20px"><div style="font-size:12px;opacity:.75">Primary Container</div><div style="font-size:28px;font-weight:700;margin-top:6px">99.4%</div></div>
        <div style="background:${s.colors.secondaryContainer};color:${s.colors.onSecondaryContainer};border-radius:${s.shape.radiusCard};padding:20px"><div style="font-size:12px;opacity:.75">Secondary Container</div><div style="font-size:28px;font-weight:700;margin-top:6px">2.8×</div></div>
        <div style="background:${s.colors.tertiaryContainer};color:${s.colors.onTertiaryContainer};border-radius:${s.shape.radiusCard};padding:20px"><div style="font-size:12px;opacity:.75">Tertiary Container</div><div style="font-size:28px;font-weight:700;margin-top:6px">100 A+</div></div>
      </div>
    </section>`;

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(sys.name)} · Design Specimen</title></head>
  <body style="margin:0;background:#0e0e11;color:#f4f4f5;font-family:-apple-system,'PingFang SC',sans-serif;padding:36px;display:grid;gap:28px">
    <p style="margin:0">The ${esc(sys.mode)} panel uses the exported tokens. The other panel is generated from the same seed.</p>
    ${panel(light, 'LIGHT MODE')}
    ${panel(dark, 'DARK MODE')}
    <script>window.pixeloopFrame=()=>{};</script>
  </body></html>`;
}
