// Use a disposable Chromium world so page scripts cannot replace the canvas
// primitives or the stored probe state.
export async function stillEvidenceEvaluator(call) {
  const { frameTree } = await call('Page.getFrameTree');
  const { executionContextId } = await call('Page.createIsolatedWorld', {
    frameId: frameTree.frame.id, worldName: 'pixeloop-still-evidence',
  });
  return async expression => {
    const reply = await call('Runtime.evaluate', {
      expression, contextId: executionContextId, awaitPromise: true, returnByValue: true,
    });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? '无法读取静图的像素证据。');
    return reply.result.value;
  };
}

async function decodeStill(encoded, type = 'image/png') {
  const bytes = Uint8Array.fromBase64
    ? Uint8Array.fromBase64(encoded)
    : Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
  return createImageBitmap(new Blob([bytes], { type }));
}

async function hasAlphaPixel(bitmap) {
  // Inspect the actual encoded image, not its channel header: a PNG with an
  // alpha channel can still contain only 255s. Tile high-DPR output without
  // downsampling away small transparent regions.
  const size = 512;
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  context.globalCompositeOperation = 'copy';
  try {
    for (let y = 0; y < bitmap.height; y += size) {
      for (let x = 0; x < bitmap.width; x += size) {
        const w = Math.min(size, bitmap.width - x);
        const h = Math.min(size, bitmap.height - y);
        context.drawImage(bitmap, x, y, w, h, 0, 0, w, h);
        const { data } = context.getImageData(0, 0, w, h);
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 255) return true;
        }
      }
    }
    return false;
  } finally {
    bitmap.close();
  }
}

export async function stillHasTransparency(evaluate, encoded, mime) {
  return evaluate(`(${decodeStill.toString()})(${JSON.stringify(encoded)},${JSON.stringify(mime)}).then(${hasAlphaPixel.toString()})`);
}

// Runs in Chromium after the composition has been drawn. The paired black and
// white ink probes locate glyph pixels without confusing pale/transparent ink
// for blank space. A separate muted image reveals the real backdrop at those
// pixels (including gradients, media, overlays and translucent surfaces).
export function createStillContrastProbe() {
  const entries = [];
  const edits = new Map();
  const backgrounds = new Map();
  const bounds = [Infinity, Infinity, 0, 0];
  const pixels = [];
  let raster;
  const colorCache = new Map();
  const color = new OffscreenCanvas(1, 1).getContext('2d', {
    colorSpace: 'srgb', colorType: 'float16', willReadFrequently: true,
  });
  color.globalCompositeOperation = 'copy';
  function rgba(css) {
    if (colorCache.has(css)) return colorCache.get(css);
    if (!CSS.supports('color', css)) return null;
    color.fillStyle = '#010203';
    color.fillStyle = css;
    const parsed = color.fillStyle;
    color.fillStyle = '#040506';
    color.fillStyle = css;
    if (color.fillStyle !== parsed) return null;
    color.fillRect(0, 0, 1, 1);
    let channels;
    if (color.getContextAttributes?.().colorType === 'float16') {
      const { data } = color.getImageData(0, 0, 1, 1, { colorSpace: 'srgb', pixelFormat: 'rgba-float16' });
      if (data.BYTES_PER_ELEMENT === 2) channels = [data[0] * 255, data[1] * 255, data[2] * 255, data[3]];
    }
    if (!channels) {
      const { data } = color.getImageData(0, 0, 1, 1);
      channels = [data[0], data[1], data[2], data[3] / 255];
    }
    channels = channels.map((value, i) => Math.max(0, Math.min(i === 3 ? 1 : 255, value)));
    colorCache.set(css, channels);
    return channels;
  }

  function splitLayers(css) {
    const layers = [];
    let start = 0, depth = 0, quote = '';
    for (let i = 0; i < css.length; i++) {
      const char = css[i];
      if (char === '\\') { i++; continue; }
      if (quote) {
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'") quote = char;
      else if (char === '(') depth++;
      else if (char === ')') depth--;
      else if (!depth && char === ',') {
        layers.push(css.slice(start, i).trim());
        start = i + 1;
      }
    }
    return [...layers, css.slice(start).trim()];
  }

  function add(el, range, issue) {
    const rects = [...range.getClientRects()]
      .map(r => [Math.max(0, Math.floor(r.left)), Math.max(0, Math.floor(r.top)),
        Math.min(innerWidth, Math.ceil(r.right)), Math.min(innerHeight, Math.ceil(r.bottom))])
      .filter(([l, t, r, b]) => r > l && b > t);
    if (!rects.length) return;
    const style = getComputedStyle(el);
    const svg = Boolean(el.closest('text,tspan,textPath')?.ownerSVGElement);
    let ink = rgba(svg ? style.fill : style.webkitTextFillColor || style.color);
    let opacity = svg ? Number(style.fillOpacity) : 1;
    let gradientText = false;
    for (let node = el; node; node = node.parentElement) {
      const cs = getComputedStyle(node);
      opacity *= Number(cs.opacity);
      const clips = cs.backgroundClip.split(',').map(clip => clip.trim());
      if (clips.includes('text') && !backgrounds.has(node)) {
        // Keep any non-text layers on a mixed-clip background, including the
        // color (which is clipped by the last layer).
        const images = splitLayers(cs.backgroundImage);
        backgrounds.set(node, {
          image: images.map((image, i) => clips[i % clips.length] === 'text' ? 'none' : image).join(', '),
          color: clips[(images.length - 1) % clips.length] === 'text',
        });
      }
      gradientText ||= clips.includes('text');
    }
    if (gradientText || parseFloat(style.webkitTextStrokeWidth) > 0 || (svg && style.stroke !== 'none')) ink = null;
    entries.push({ el, svg, ink, opacity, rects, issue });
    for (const [left, top, right, bottom] of rects) {
      bounds[0] = Math.min(bounds[0], left);
      bounds[1] = Math.min(bounds[1], top);
      bounds[2] = Math.max(bounds[2], right);
      bounds[3] = Math.max(bounds[3], bottom);
    }
  }

  function setInk(fill) {
    function save(el) {
      if (!edits.has(el)) edits.set(el, el.getAttribute('style'));
    }
    for (const { el, svg } of entries) {
      save(el);
      el.style.setProperty('-webkit-text-fill-color', fill, 'important');
      el.style.setProperty('-webkit-text-stroke-color', 'transparent', 'important');
      el.style.setProperty('text-shadow', 'none', 'important');
      if (svg) {
        el.style.setProperty('fill', fill, 'important');
        el.style.setProperty('stroke', 'none', 'important');
      }
    }
    for (const [el, background] of backgrounds) {
      save(el);
      el.style.setProperty('background-image', background.image, 'important');
      if (background.color) el.style.setProperty('background-color', 'transparent', 'important');
    }
  }

  function restore() {
    for (const [el, style] of edits) {
      if (style === null) el.removeAttribute('style');
      else el.setAttribute('style', style);
    }
    edits.clear();
  }

  // WCAG luminance is evaluated in linear sRGB; source-over blending happens
  // first in screenshot sRGB. Don't compare the straight RGB of translucent ink.
  const linear = value => {
    const c = value / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  };
  const levels = Array.from({ length: 256 }, (_, value) => linear(value));
  const lum = (rgb, i) => .05 + .2126 * levels[rgb[i]] + .7152 * levels[rgb[i + 1]] + .0722 * levels[rgb[i + 2]];
  const weights = [.2126, .7152, .0722];
  const ratio = (x, y) => Math.max(x, y) / Math.min(x, y);

  async function addShot(shot, decode) {
    const bitmap = await decode(shot);
    try {
      const [left, top, right, bottom] = bounds;
      const w = right - left, h = bottom - top;
      if (right > bitmap.width || bottom > bitmap.height ||
          (raster && (raster.width !== bitmap.width || raster.height !== bitmap.height))) {
        throw new Error('静图对比度探测的画幅不一致。');
      }
      if (!raster) {
        const context = new OffscreenCanvas(w, h).getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
        context.globalCompositeOperation = 'copy';
        raster = { width: bitmap.width, height: bitmap.height, context };
      }
      raster.context.drawImage(bitmap, left, top, w, h, 0, 0, w, h);
      pixels.push(raster.context.getImageData(0, 0, w, h).data);
    } finally {
      bitmap.close();
    }
  }

  function measure() {
    const [actual, backdrop, black, white, repeat] = pixels;
    const [originX, originY, rightEdge] = bounds;
    const width = rightEdge - originX;
    const offset = (x, y) => 4 * ((y - originY) * width + x - originX);
    const coverage = i => (white[i] - black[i] + white[i + 1] - black[i + 1] + white[i + 2] - black[i + 2]) / 3;
    const contrastIssues = [];
    const contrastUnknown = [];
    for (const { opacity, ink, rects, issue } of entries) {
      let worst = Infinity;
      let unknown = false;
      for (const [left, top, right, bottom] of rects) {
        let peak = 0;
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) peak = Math.max(peak, coverage(offset(x, y)));
        }
        if (peak < 8) { unknown = true; continue; }
        const samples = [];
        let moving = 0;
        for (let y = top; y < bottom; y++) {
          for (let x = left; x < right; x++) {
            const i = offset(x, y);
            const cover = coverage(i);
            if (cover < .94 * peak) continue; // Ignore lightly antialiased glyph edges.
            if (backdrop[i + 3] < 255 || actual[i + 3] < 255 ||
                weights.some((_, c) => Math.abs(repeat[i + c] - backdrop[i + c]) > 4)) {
              moving++;
              continue;
            }
            const backdropLum = lum(backdrop, i);
            let inkLum = lum(actual, i);
            // If all three captures agree with plain source-over, calculate
            // the sRGB ink precisely, without 8-bit/edge rounding. For masks,
            // non-flat ink and other paint effects, keep the measured pixels.
            if (ink) {
              const a = cover / 255;
              if (weights.every((_, c) => {
                const bg = backdrop[i + c];
                return Math.abs(black[i + c] - bg * (1 - a)) <= 2 &&
                  Math.abs(white[i + c] - (bg + (255 - bg) * a)) <= 2 &&
                  Math.abs(actual[i + c] - (bg + (ink[c] - bg) * ink[3] * a)) <= 2;
              })) {
                const alpha = ink[3] * Math.min(opacity, peak / 255);
                inkLum = .05 + weights.reduce((sum, weight, c) =>
                  sum + weight * linear(backdrop[i + c] + (ink[c] - backdrop[i + c]) * alpha), 0);
              }
            }
            samples.push(ratio(inkLum, backdropLum));
          }
        }
        if (!samples.length || moving > Math.max(2, samples.length * .05)) { unknown = true; continue; }
        // Use the weaker end of the glyph-core samples on each line. A small
        // tolerance for isolated raster outliers does not erase a weak region.
        samples.sort((a, b) => a - b);
        worst = Math.min(worst, samples[Math.floor((samples.length - 1) * .05)]);
      }
      if (worst < issue.required) contrastIssues.push({ ...issue, ratio: Number(worst.toFixed(2)) });
      if (unknown) contrastUnknown.push(issue);
    }
    return { contrastIssues, contrastUnknown };
  }

  return {
    add, setInk, restore, addShot, measure, normalizeColor: rgba,
    get size() { return entries.length; },
  };
}

export async function measureStillContrast(call, evaluate) {
  const probe = 'globalThis.pixeloopStillContrast';
  const capture = async () => {
    const { data } = await call('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: false,
    });
    await evaluate(`${probe}.addShot(${JSON.stringify(data)},${decodeStill.toString()})`);
  };
  await capture();
  try {
    // The second muted shot guards against moving backdrops, including
    // animated CSS images that expose no document animation object.
    for (const fill of ['transparent', 'black', 'white', 'transparent']) {
      await evaluate(`${probe}.setInk(${JSON.stringify(fill)})`);
      await capture();
    }
  } finally {
    await evaluate(`${probe}.restore()`).catch(() => {});
  }
  return evaluate(`${probe}.measure()`);
}
