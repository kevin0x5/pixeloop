import { currentSketch } from './sketch-version.mjs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Invalid } from './domain.mjs';
import { availableChromium } from './composition-render.mjs';
import { renderStillImage } from './composition-image.mjs';
import { exportDesignMd, exportTokensCss } from './brand-kits.mjs';
import { normalizeHex } from './design-tokens.mjs';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const logoArchetypes = Object.freeze(['aperture', 'monolith', 'orbit', 'prism', 'loop', 'monogram', 'grid', 'crest', 'wave', 'spark']);

// Pure geometric mark generator on exact 512x512 optical grid (agency-grade constructive geometry, zero glow, crisp at 16px!)
export function buildMarkPaths({ archetype = 'loop', initials = 'PX', fg = '#141413', accent = '#c9a96e', mono = false } = {}) {
  const c1 = fg;
  const c2 = mono ? fg : accent;
  const type = logoArchetypes.includes(archetype) ? archetype : 'loop';

  if (type === 'grid') {
    // Swiss 3x3 asymmetric architectural matrix with intentional void & focal block
    return `<g id="mark-grid">
      <rect x="68" y="68" width="112" height="112" rx="14" fill="${c1}"/>
      <rect x="200" y="68" width="112" height="112" rx="14" fill="${c1}"/>
      <rect x="332" y="68" width="112" height="112" rx="56" fill="${c2}"/>
      <rect x="68" y="200" width="112" height="112" rx="14" fill="${c1}"/>
      <rect x="200" y="200" width="244" height="112" rx="14" fill="${c1}" opacity="${mono ? '0.78' : '0.86'}"/>
      <rect x="68" y="332" width="244" height="112" rx="14" fill="${c2}"/>
      <rect x="332" y="332" width="112" height="112" rx="14" fill="${c1}"/>
    </g>`;
  }
  if (type === 'crest') {
    // Minimal architectural shield emblem with precision chevron core
    return `<g id="mark-crest">
      <path d="M256 52 L428 112 V246 C428 344 354 418 256 460 C158 418 84 344 84 246 V112 Z" fill="none" stroke="${c1}" stroke-width="40" stroke-linejoin="miter"/>
      <path d="M168 232 L256 320 L344 232" fill="none" stroke="${c2}" stroke-width="44" stroke-linecap="square" stroke-linejoin="miter"/>
      <polygon points="256,144 296,184 256,224 216,184" fill="${c1}"/>
    </g>`;
  }
  if (type === 'wave') {
    // Dual-phase acoustic harmonic ribbon (balanced optical weight at 16px)
    return `<g id="mark-wave">
      <path d="M64 256 C116 124 196 124 256 256 C316 388 396 388 448 256" fill="none" stroke="${c1}" stroke-width="48" stroke-linecap="round"/>
      <path d="M64 256 C116 388 196 388 256 256 C316 124 396 124 448 256" fill="none" stroke="${c2}" stroke-width="28" stroke-linecap="round" opacity="${mono ? '0.68' : '0.92'}"/>
    </g>`;
  }
  if (type === 'spark') {
    // 4-point precision astroid optical star + architectural diagonal anchor
    return `<g id="mark-spark">
      <path d="M256 48 C264 176 336 248 464 256 C336 264 264 336 256 464 C248 336 176 264 48 256 C176 248 248 176 256 48 Z" fill="${c1}"/>
      <circle cx="256" cy="256" r="42" fill="${c2}"/>
      <circle cx="384" cy="128" r="24" fill="${c2}"/>
    </g>`;
  }

  if (type === 'aperture') {
    // Golden-ratio 4-blade architectural iris with negative-space diamond core
    return `<g id="mark-aperture">
      <path d="M256 56 L364 164 A84 84 0 0 1 256 164 Z" fill="${c2}"/>
      <path d="M456 256 L348 364 A84 84 0 0 1 348 256 Z" fill="${c1}"/>
      <path d="M256 456 L148 348 A84 84 0 0 1 256 348 Z" fill="${c1}"/>
      <path d="M56 256 L164 148 A84 84 0 0 1 164 256 Z" fill="${c1}" opacity="${mono ? '1' : '0.82'}"/>
      <polygon points="256,214 298,256 256,298 214,256" fill="${c2}"/>
    </g>`;
  }
  if (type === 'monolith') {
    // Bauhaus architectural split monolith with razor 45-degree negative-space cut
    return `<g id="mark-monolith">
      <path d="M88 96 C88 80 100 68 116 68 L312 68 L88 292 Z" fill="${c1}"/>
      <path d="M424 416 C424 432 412 444 396 444 L200 444 L424 220 Z" fill="${c1}"/>
      <polygon points="366,68 424,68 424,126 126,424 88,424 88,346" fill="${c2}"/>
    </g>`;
  }
  if (type === 'orbit') {
    // Swiss kinetic arc + counterbalance focal sphere
    return `<g id="mark-orbit">
      <path d="M376 136 A170 170 0 1 0 398 344" fill="none" stroke="${c1}" stroke-width="44" stroke-linecap="butt"/>
      <path d="M168 344 A124 124 0 0 1 344 168" fill="none" stroke="${c2}" stroke-width="28" stroke-linecap="butt"/>
      <circle cx="386" cy="140" r="34" fill="${c2}"/>
    </g>`;
  }
  if (type === 'prism') {
    // Isometric architectural hex-prism with calibrated 3-value optical shading
    return `<g id="mark-prism">
      <polygon points="256,56 430,156 256,256 82,156" fill="${c2}"/>
      <polygon points="82,178 244,271 244,456 82,363" fill="${c1}"/>
      <polygon points="430,178 268,271 268,456 430,363" fill="${c1}" opacity="${mono ? '0.62' : '0.72'}"/>
    </g>`;
  }
  if (type === 'monogram') {
    const letters = String(initials || 'PX').trim().slice(0, 2).toUpperCase();
    return `<g id="mark-monogram">
      <rect x="64" y="64" width="384" height="384" rx="24" fill="${c1}"/>
      <rect x="356" y="100" width="52" height="14" fill="${c2}"/>
      <text x="256" y="324" text-anchor="middle" fill="${mono ? '#ffffff' : '#f3efe6'}" font-size="${letters.length > 1 ? 192 : 236}" font-weight="500" letter-spacing="-0.03em" font-family="Didot,Bodoni MT,Georgia,serif">${esc(letters)}</text>
    </g>`;
  }
  // Default: 'loop' — sculptural interlocking precision optical ribbon (true negative-space crossing!)
  return `<g id="mark-loop">
    <path d="M188 128 C110 128 56 184 56 256 C56 328 110 384 188 384 C236 384 268 358 294 316 L248 286 C230 314 212 330 188 330 C142 330 110 298 110 256 C110 214 142 182 188 182 C222 182 246 204 274 256 C306 316 342 384 404 384 C432 384 456 374 456 374 L436 322 C424 328 414 330 404 330 C372 330 348 302 320 250 C288 190 254 128 188 128 Z" fill="${c1}"/>
    <path d="M324 128 C294 128 268 140 248 164 L290 198 C302 186 312 182 324 182 C370 182 402 214 402 256 C402 298 370 330 324 330 L324 384 C402 384 456 328 456 256 C456 184 402 128 324 128 Z" fill="${c2}"/>
  </g>`;
}

export function buildLogoVariants({
  brandName = 'PIXELOOP',
  tagline = '',
  archetype = 'loop',
  surface = '#f5f3ee',
  darkSurface = '#121214',
  ink = '#18181b',
  lightInk = '#f4f4f5',
  accent = '#d97706',
  fontFamily = 'SF Pro Display,Inter,PingFang SC,system-ui,sans-serif',
} = {}) {
  const name = String(brandName || 'BRAND').trim().slice(0, 32);
  const tag = String(tagline || '').trim().slice(0, 56);
  const initials = name.replace(/[^A-Za-z0-9\u4e00-\u9fff]/g, '').slice(0, 2) || 'PX';

  const makeMarkSvg = ({ fg, acc, mono, bg = null }) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">\n` +
    (bg ? `  <rect width="512" height="512" rx="108" fill="${bg}"/>\n` : '') +
    `  ${buildMarkPaths({ archetype, initials, fg, accent: acc, mono })}\n</svg>\n`;

  const wordW = Math.max(420, Math.round(name.length * 64 + 80));
  const makeWordmarkSvg = ({ fg, acc, mono }) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wordW} 140" width="${wordW}" height="140">\n` +
    `  <text x="24" y="96" fill="${fg}" font-size="84" font-weight="640" letter-spacing="-0.03em" font-family="${esc(fontFamily)}">${esc(name)}</text>\n` +
    `  <circle cx="${wordW - 28}" cy="86" r="10" fill="${mono ? fg : acc}"/>\n</svg>\n`;

  const lockW = Math.max(640, Math.round(200 + name.length * 56 + 64));
  const makeLockupSvg = ({ fg, acc, muted, mono }) =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lockW} 180" width="${lockW}" height="180">\n` +
    `  <g transform="translate(18,18) scale(0.28125)">${buildMarkPaths({ archetype, initials, fg, accent: acc, mono })}</g>\n` +
    `  <text x="192" y="${tag ? 98 : 114}" fill="${fg}" font-size="76" font-weight="640" letter-spacing="-0.03em" font-family="${esc(fontFamily)}">${esc(name)}</text>\n` +
    (tag ? `  <text x="194" y="138" fill="${mono ? fg : muted}" opacity="${mono ? '0.72' : '1'}" font-size="24" font-weight="450" font-family="${esc(fontFamily)}">${esc(tag)}</text>\n` : '') +
    `</svg>\n`;

  const makeRevealSvg = () =>
    `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lockW} 220" width="${lockW}" height="220">\n` +
    `  <style>\n` +
    `    @keyframes pxMarkIn{0%{opacity:0;transform:scale(.76) rotate(-8deg)}100%{opacity:1;transform:scale(1) rotate(0deg)}}\n` +
    `    @keyframes pxWordIn{0%{opacity:0;transform:translateX(-18px)}100%{opacity:1;transform:translateX(0)}}\n` +
    `    @keyframes pxLineIn{0%{transform:scaleX(0)}100%{transform:scaleX(1)}}\n` +
    `    .px-m{transform-origin:94px 110px;animation:pxMarkIn .75s cubic-bezier(.16,1,.3,1) both}\n` +
    `    .px-w{animation:pxWordIn .65s cubic-bezier(.16,1,.3,1) .18s both}\n` +
    `    .px-t{animation:pxWordIn .65s cubic-bezier(.16,1,.3,1) .32s both}\n` +
    `    .px-r{transform-origin:192px 168px;animation:pxLineIn .6s cubic-bezier(.16,1,.3,1) .42s both}\n` +
    `  </style>\n` +
    `  <rect width="${lockW}" height="220" rx="20" fill="${darkSurface}"/>\n` +
    `  <g class="px-m"><g transform="translate(22,38) scale(0.28125)">${buildMarkPaths({ archetype, initials, fg: lightInk, accent, mono: false })}</g></g>\n` +
    `  <text class="px-w" x="192" y="${tag ? 114 : 132}" fill="${lightInk}" font-size="76" font-weight="640" letter-spacing="-0.03em" font-family="${esc(fontFamily)}">${esc(name)}</text>\n` +
    (tag ? `  <text class="px-t" x="194" y="152" fill="#a1a1aa" font-size="23" font-weight="450" font-family="${esc(fontFamily)}">${esc(tag)}</text>\n` : '') +
    `  <rect class="px-r" x="192" y="168" width="96" height="3" rx="1.5" fill="${accent}"/>\n` +
    `</svg>\n`;

  return {
    brandName: name,
    tagline: tag,
    archetype,
    initials,
    palette: { surface, darkSurface, ink, lightInk, accent },
    svgs: {
      'mark-light.svg': makeMarkSvg({ fg: ink, acc: accent, mono: false }),
      'mark-dark.svg': makeMarkSvg({ fg: lightInk, acc: accent, mono: false }),
      'mark-mono.svg': makeMarkSvg({ fg: '#000000', acc: '#000000', mono: true }),
      'mark-app-icon.svg': makeMarkSvg({ fg: lightInk, acc: accent, mono: false, bg: darkSurface }),
      'wordmark-light.svg': makeWordmarkSvg({ fg: ink, acc: accent, mono: false }),
      'wordmark-dark.svg': makeWordmarkSvg({ fg: lightInk, acc: accent, mono: false }),
      'wordmark-mono.svg': makeWordmarkSvg({ fg: '#000000', acc: '#000000', mono: true }),
      'lockup-light.svg': makeLockupSvg({ fg: ink, acc: accent, muted: '#52525b', mono: false }),
      'lockup-dark.svg': makeLockupSvg({ fg: lightInk, acc: accent, muted: '#a1a1aa', mono: false }),
      'lockup-mono.svg': makeLockupSvg({ fg: '#000000', acc: '#000000', muted: '#000000', mono: true }),
      'logo-reveal.svg': makeRevealSvg(),
    },
  };
}

// Pure Node.js binary ICO builder wrapping multiple PNG frames (16/32/48/64px) -> valid image/x-icon!
export function buildIcoFromPngs(entries) {
  const count = entries.length;
  const headerSize = 6 + count * 16;
  const totalBytes = headerSize + entries.reduce((s, e) => s + e.png.length, 0);
  const buf = Buffer.alloc(totalBytes);
  buf.writeUInt16LE(0, 0);     // reserved
  buf.writeUInt16LE(1, 2);     // type = 1 (ICO)
  buf.writeUInt16LE(count, 4); // image count
  let dataOffset = headerSize;
  entries.forEach((entry, idx) => {
    const dirOff = 6 + idx * 16;
    const dim = entry.size >= 256 ? 0 : entry.size;
    buf.writeUInt8(dim, dirOff);
    buf.writeUInt8(dim, dirOff + 1);
    buf.writeUInt8(0, dirOff + 2);
    buf.writeUInt8(0, dirOff + 3);
    buf.writeUInt16LE(1, dirOff + 4);
    buf.writeUInt16LE(32, dirOff + 6);
    buf.writeUInt32LE(entry.png.length, dirOff + 8);
    buf.writeUInt32LE(dataOffset, dirOff + 12);
    entry.png.copy(buf, dataOffset);
    dataOffset += entry.png.length;
  });
  return buf;
}

async function rasterizeHtml({ html, width, height, output, chromium, signal }) {
  const scratch = await mkdtemp(join(tmpdir(), 'pixeloop-logo-'));
  try {
    await writeFile(join(scratch, 'composition.json'), JSON.stringify({ sketchVersion: currentSketch, width, height, fps: 24, duration: 1 }));
    await writeFile(join(scratch, 'index.html'), html);
    await renderStillImage({ root: scratch, chromium, at: 0, format: 'png', scale: 1, output, signal });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

// Renders a 6-panel industrial Logo Stress-Test Presentation Sheet (1920x1080 PNG)
export async function renderLogoStressSheet({ spec, output, chromium = availableChromium(), signal }) {
  const v = spec.svgs ? spec : buildLogoVariants(spec);
  const b64 = key => `data:image/svg+xml;base64,${Buffer.from(v.svgs[key]).toString('base64')}`;
  const html = `<!doctype html><html><body style="margin:0;width:1920px;height:1080px;background:#121214;color:#f4f4f5;font-family:-apple-system,'PingFang SC',system-ui,sans-serif;padding:52px 60px;box-sizing:border-box;display:flex;flex-direction:column;gap:24px">
    <div style="display:flex;justify-content:space-between;align-items:baseline">
      <div>
        <div style="font-size:14px;color:#a1a1aa">Pixeloop Brand Identity Stress-Test Sheet · Archetype: ${esc(v.archetype)}</div>
        <h1 style="margin:6px 0 0;font-size:38px;font-weight:600;letter-spacing:-.025em">${esc(v.brandName)} — 品牌标志六维工业验收板</h1>
      </div>
      <div style="font:500 14px/1 'SF Mono',Menlo,monospace;color:#a1a1aa">16px · Mono · Reversed · Lockup · App Icon · Tokens</div>
    </div>
    <div style="display:grid;grid-template-columns:1.25fr 1.25fr 1fr;grid-template-rows:1fr 1fr;gap:20px;flex:1;min-height:0">
      <div style="background:${v.palette.surface};color:${v.palette.ink};border-radius:16px;padding:28px;display:flex;flex-direction:column;justify-content:space-between">
        <span style="font:500 12px/1 'SF Mono',monospace;color:#52525b">01 · Primary Lockup (Light Paper)</span>
        <div style="display:grid;place-items:center;flex:1"><img src="${b64('lockup-light.svg')}" style="max-width:86%;max-height:132px;object-fit:contain"/></div>
      </div>
      <div style="background:${v.palette.darkSurface};color:${v.palette.lightInk};border:1px solid rgba(255,255,255,.10);border-radius:16px;padding:28px;display:flex;flex-direction:column;justify-content:space-between">
        <span style="font:500 12px/1 'SF Mono',monospace;color:#a1a1aa">02 · Reversed Lockup (Deep Graphite)</span>
        <div style="display:grid;place-items:center;flex:1"><img src="${b64('lockup-dark.svg')}" style="max-width:86%;max-height:132px;object-fit:contain"/></div>
      </div>
      <div style="background:#ffffff;color:#000000;border-radius:16px;padding:28px;display:flex;flex-direction:column;justify-content:space-between">
        <span style="font:500 12px/1 'SF Mono',monospace;color:#52525b">03 · One-Color Monochrome Test</span>
        <div style="display:grid;place-items:center;flex:1"><img src="${b64('lockup-mono.svg')}" style="max-width:88%;max-height:110px;object-fit:contain"/></div>
        <span style="font-size:12px;color:#52525b">✓ 无渐变无阴影单黑成立</span>
      </div>
      <div style="background:#18181b;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:28px;display:flex;flex-direction:column;justify-content:space-between">
        <span style="font:500 12px/1 'SF Mono',monospace;color:#a1a1aa">04 · Micro-Scale Pixel Legibility Test (16px → 96px)</span>
        <div style="display:flex;align-items:flex-end;justify-content:space-around;flex:1;padding-bottom:18px">
          ${[16, 24, 32, 48, 96].map(sz => `<div style="display:grid;justify-items:center;gap:12px"><div style="padding:10px;border-radius:10px;background:#ffffff;display:grid;place-items:center"><img src="${b64('mark-light.svg')}" width="${sz}" height="${sz}" style="display:block"/></div><span style="font:500 12px/1 'SF Mono',monospace;color:#a1a1aa">${sz}px</span></div>`).join('')}
        </div>
      </div>
      <div style="background:#18181b;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:28px;display:flex;flex-direction:column;justify-content:space-between">
        <span style="font:500 12px/1 'SF Mono',monospace;color:#a1a1aa">05 · App Icon &amp; Browser Tab Context</span>
        <div style="display:flex;align-items:center;justify-content:space-around;flex:1">
          <img src="${b64('mark-app-icon.svg')}" width="144" height="144" style="border-radius:32px;box-shadow:0 18px 42px rgba(0,0,0,.55)"/>
          <div style="width:260px;border-radius:12px;background:#0e0e11;border:1px solid rgba(255,255,255,.1);padding:12px 14px;display:flex;align-items:center;gap:10px">
            <img src="${b64('mark-dark.svg')}" width="20" height="20"/>
            <span style="font-size:14px;font-weight:500;color:#e4e4e7">${esc(v.brandName)} — Docs</span>
          </div>
        </div>
      </div>
      <div style="background:#18181b;border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:28px;display:flex;flex-direction:column;justify-content:space-between">
        <span style="font:500 12px/1 'SF Mono',monospace;color:#a1a1aa">06 · Brand Color Ramp &amp; Spec</span>
        <div style="display:grid;gap:12px;margin-top:14px">
          ${[
            ['Paper Surface', v.palette.surface],
            ['Graphite Dark', v.palette.darkSurface],
            ['Primary Ink', v.palette.ink],
            ['Brand Accent', v.palette.accent],
          ].map(([label, hex]) => `<div style="display:flex;align-items:center;gap:12px"><span style="width:32px;height:32px;border-radius:8px;background:${hex};border:1px solid rgba(255,255,255,.16);display:block"></span><span style="flex:1;font-size:14px;color:#d4d4d8">${label}</span><code style="font:600 13px/1 'SF Mono',monospace;color:#a1a1aa">${hex}</code></div>`).join('')}
        </div>
      </div>
    </div>
    <script>window.pixeloopFrame = () => {};</script>
  </body></html>`;
  await rasterizeHtml({ html, width: 1920, height: 1080, output, chromium, signal });
  return { output, brandName: v.brandName, archetype: v.archetype };
}

// Exports a complete production Logo Brand Kit directory:
// 10 SVGs + multi-size PNGs (16/32/48/64/180/512) + real binary favicon.ico + OG 1200x630 + stress-test-sheet.png + DESIGN.md + tokens.css + site.webmanifest
export async function exportLogoBrandKit({
  brandName,
  tagline = '',
  archetype = 'loop',
  surface = '#f5f3ee',
  darkSurface = '#121214',
  ink = '#18181b',
  lightInk = '#f4f4f5',
  accent = '#d97706',
  outputDir,
  chromium = availableChromium(),
  signal,
} = {}) {
  if (!brandName || typeof brandName !== 'string' || !brandName.trim()) {
    throw new Invalid('请提供品牌名称（brandName）。');
  }
  if (typeof outputDir !== 'string' || !outputDir.trim() || outputDir.includes('\0')) {
    throw new Invalid('请提供 Logo 品牌包的输出目录。');
  }
  if (!logoArchetypes.includes(archetype)) throw new Invalid('请选择有效的 Logo 原型。');
  const colors = [surface, darkSurface, ink, lightInk, accent];
  if (colors.some(color => typeof color !== 'string')) throw new Invalid('Logo 色值需要使用十六进制颜色。');
  [surface, darkSurface, ink, lightInk, accent] = colors.map(normalizeHex);
  signal?.throwIfAborted();
  const dir = resolve(outputDir);
  await mkdir(dir, { recursive: true });
  const variants = buildLogoVariants({ brandName, tagline, archetype, surface, darkSurface, ink, lightInk, accent });
  const files = [];

  // 1. Write all 10 clean SVG files
  for (const [name, content] of Object.entries(variants.svgs)) {
    const p = join(dir, name);
    await writeFile(p, content, 'utf8');
    files.push(name);
  }

  const iconSizes = [16, 32, 48, 64, 180, 512];
  const iconB64 = `data:image/svg+xml;base64,${Buffer.from(variants.svgs['mark-app-icon.svg']).toString('base64')}`;
  const lockDarkB64 = `data:image/svg+xml;base64,${Buffer.from(variants.svgs['lockup-dark.svg']).toString('base64')}`;
  const ogPath = join(dir, 'og-card-1200x630.png');
  const sheetPath = join(dir, 'stress-test-sheet.png');

  const rasterTasks = [
    ...iconSizes.map(size => async () => {
      const pngName = size === 180 ? 'apple-touch-icon.png' : `icon-${size}.png`;
      const pngPath = join(dir, pngName);
      await rasterizeHtml({
        html: `<!doctype html><html><body style="margin:0;width:${size}px;height:${size}px;background:transparent;display:grid;place-items:center"><img src="${iconB64}" width="${size}" height="${size}" style="display:block"/><script>window.pixeloopFrame=()=>{};</script></body></html>`,
        width: size, height: size, output: pngPath, chromium, signal,
      });
      return { kind: 'icon', size, pngName, pngPath };
    }),
    async () => {
      await rasterizeHtml({
        html: `<!doctype html><html><body style="margin:0;width:1200px;height:630px;background:${darkSurface};color:${lightInk};font-family:-apple-system,'PingFang SC',sans-serif;padding:72px 84px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;border:1px solid rgba(255,255,255,.08)">
          <div style="font:500 15px/1 'SF Mono',monospace;color:#a1a1aa">Brand Identity System · ${esc(variants.archetype)}</div>
          <img src="${lockDarkB64}" style="max-width:760px;max-height:190px;object-fit:contain;object-position:left"/>
          <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid rgba(255,255,255,.08);padding-top:24px;font-size:18px;color:#a1a1aa">
            <span>${esc(tagline || 'Deterministic Brand Visual System')}</span>
            <span style="color:${accent};font-family:'SF Mono',monospace">${accent}</span>
          </div>
          <script>window.pixeloopFrame=()=>{};</script>
        </body></html>`,
        width: 1200, height: 630, output: ogPath, chromium, signal,
      });
      return { kind: 'og', name: 'og-card-1200x630.png' };
    },
    async () => {
      await renderLogoStressSheet({ spec: variants, output: sheetPath, chromium, signal });
      return { kind: 'sheet', name: 'stress-test-sheet.png' };
    },
  ];

  // Each simultaneous page can launch a separate browser. Reuse one for
  // this small batch and stop scheduling files immediately on failure.
  const rasterResults = [];
  for (const render of rasterTasks) {
    signal?.throwIfAborted();
    rasterResults.push(await render());
  }

  const icoEntries = [];
  const manifestIcons = [];
  for (const item of rasterResults) {
    if (item.kind === 'icon') {
      files.push(item.pngName);
      if (item.size < 180) icoEntries.push({ size: item.size, png: await readFile(item.pngPath) });
      else manifestIcons.push({ src: item.pngName, sizes: `${item.size}x${item.size}`, type: 'image/png' });
    } else {
      files.push(item.name);
    }
  }
  const icoPath = join(dir, 'favicon.ico');
  await writeFile(icoPath, buildIcoFromPngs(icoEntries));
  files.push('favicon.ico');

  // 5. Export DESIGN.md, tokens.css, and site.webmanifest
  const kitObj = {
    name: variants.brandName,
    brandName: variants.brandName,
    style: 'graphite',
    palette: { surface: darkSurface, text: lightInk, accent },
    aspectRatio: '16:9',
  };
  await writeFile(join(dir, 'DESIGN.md'), exportDesignMd(kitObj, { tagline, archetype }), 'utf8');
  await writeFile(join(dir, 'tokens.css'), exportTokensCss(kitObj), 'utf8');
  await writeFile(join(dir, 'site.webmanifest'), JSON.stringify({
    name: variants.brandName,
    short_name: variants.brandName.slice(0, 12),
    theme_color: darkSurface,
    background_color: darkSurface,
    display: 'standalone',
    icons: manifestIcons,
  }, null, 2) + '\n', 'utf8');
  files.push('DESIGN.md', 'tokens.css', 'site.webmanifest');

  return {
    outputDir: dir,
    brandName: variants.brandName,
    archetype: variants.archetype,
    fileCount: files.length,
    files,
    stressSheet: sheetPath,
    faviconIco: icoPath,
    ogCard: ogPath,
  };
}
