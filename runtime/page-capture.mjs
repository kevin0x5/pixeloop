import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Invalid } from './domain.mjs';
import { availableChromium } from './composition-render.mjs';

function isAllowedCaptureUrl(raw) {
  let u;
  try { u = new URL(String(raw ?? '').trim()); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
  return u;
}

// Pure zero-dependency Real Page & Product UI Capture Engine:
// Launches local headless Chromium via CDP against a target product URL or local dev server
// and extracts: (1) 2x full-page texture PNG, (2) up to 12 4x element cutouts,
// (3) exact layout.json coordinate manifest, and (4) computed CSS Design Tokens.
export async function captureProductPage({
  url,
  outputDir,
  viewport = { width: 1440, height: 900 },
  selectors = [],
  fullPage = true,
  scale = 2,
  elementScale = 4,
  maxElements = 12,
  waitMs = 900,
  chromium = availableChromium(),
  signal,
} = {}) {
  signal?.throwIfAborted();
  const parsed = isAllowedCaptureUrl(url);
  if (!parsed) throw new Invalid('请提供不含登录凭据的 HTTP 或 HTTPS 页面地址。');
  if (typeof outputDir !== 'string' || !outputDir.trim() || outputDir.includes('\0')) {
    throw new Invalid('请提供有效的采集输出目录。');
  }

  const outDir = resolve(outputDir);
  const cutoutsDir = join(outDir, 'cutouts');
  await mkdir(cutoutsDir, { recursive: true, mode: 0o700 });

  const width = Math.max(360, Math.min(2560, Math.round(Number(viewport?.width) || 1440)));
  const height = Math.max(360, Math.min(2560, Math.round(Number(viewport?.height) || 900)));
  const dpr = Math.max(1, Math.min(3, Number(scale) || 2));
  const elDpr = Math.max(2, Math.min(4, Number(elementScale) || 4));
  const capLimit = Math.max(1, Math.min(16, Math.round(Number(maxElements) || 12)));

  const { spawn } = await import('node:child_process');
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');

  const userDir = await mkdtemp(join(tmpdir(), 'pixeloop-pagecap-'));
  const proc = spawn(chromium, [
    '--headless=new', '--no-first-run', ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), '--no-default-browser-check',
    '--disable-background-networking', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-gpu', '--hide-scrollbars', '--remote-debugging-address=127.0.0.1',
    '--remote-debugging-port=0', `--user-data-dir=${userDir}`,
    `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });
  let launchFailed = false;
  proc.once('error', () => { launchFailed = true; });

  let ws;
  try {
    let wsUrl = '';
    const deadline = Date.now() + 12_000;
    while (!wsUrl && Date.now() < deadline) {
      if (launchFailed || proc.exitCode !== null || proc.signalCode !== null) {
        throw new Error('无法启动网页采集。请检查 Chromium 的安装和运行权限。');
      }
      signal?.throwIfAborted();
      try {
        const pf = await readFile(join(userDir, 'DevToolsActivePort'), 'utf8');
        const port = Number(pf.split('\n')[0]);
        const list = await fetch(`http://127.0.0.1:${port}/json/list`, {
          signal: AbortSignal.timeout(1500),
        }).then(r => r.json());
        wsUrl = list.find(t => t.type === 'page')?.webSocketDebuggerUrl || '';
      } catch {}
      if (!wsUrl) await new Promise(r => setTimeout(r, 120));
    }
    if (!wsUrl) throw new Error('无头浏览器页面采集通道启动超时。');

    ws = new WebSocket(wsUrl);
    const disconnected = new AbortController();
    const close = () => disconnected.abort(new Error('网页采集连接已中断。'));
    ws.addEventListener('close', close, { once: true });
    ws.addEventListener('error', close, { once: true });
    proc.once('exit', close);
    const lifetime = AbortSignal.any([disconnected.signal, AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]);

    // Commands are serial. Expire the current operation on exit, cancellation or a missing reply.
    const waitFor = (name, start) => new Promise((resolve, reject) => {
      lifetime.throwIfAborted();
      const timer = setTimeout(() => {
        disconnected.abort(new Error('网页采集超时，请重试。步骤 ' + name));
      }, 15_000);
      const abort = () => finish(lifetime.reason);
      let cleanup;
      function finish(error, value) {
        clearTimeout(timer);
        lifetime.removeEventListener('abort', abort);
        cleanup?.();
        if (error) reject(error);
        else resolve(value);
      }
      lifetime.addEventListener('abort', abort, { once: true });
      try { cleanup = start(finish); } catch (error) { finish(error); }
    });
    await waitFor('连接浏览器', done => {
      const opened = () => done();
      ws.addEventListener('open', opened, { once: true });
      return () => ws.removeEventListener('open', opened);
    });
    let seq = 0;
    const call = (method, params = {}) => waitFor(method, done => {
      const id = ++seq;
      const receive = event => {
        try {
          const message = JSON.parse(event.data);
          if (message.id !== id) return;
          if (message.error) done(new Error('浏览器未能完成网页采集步骤 ' + method));
          else done(null, message.result);
        } catch {
          done(new Error('无法读取浏览器的网页采集结果。'));
        }
      };
      ws.send(JSON.stringify({ id, method, params }));
      ws.addEventListener('message', receive);
      return () => ws.removeEventListener('message', receive);
    });
    const evaluate = async expression => {
      const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? '页面采集脚本执行失败。');
      return r.result.value;
    };

    await call('Page.enable');
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: width <= 500 });
    const navigation = await call('Page.navigate', { url: parsed.toString() });
    if (navigation.errorText) throw new Error('页面无法打开，请检查网址和网络连接。');

    for (let i = 0; i < 80; i++) {
      signal?.throwIfAborted();
      const ready = await evaluate('document.readyState === "complete"');
      if (ready) break;
      await new Promise(r => setTimeout(r, 120));
    }
    await evaluate('document.fonts?.ready?.then?.(() => true, () => false)');
    if (waitMs > 0) await new Promise(r => setTimeout(r, Math.min(5000, waitMs)));

    // 1. Extract Design Tokens + Candidate Element Coordinates from real computed styles
    const selectorList = Array.isArray(selectors) ? selectors.filter(s => typeof s === 'string' && s.trim()) : [];
    const analysis = await evaluate(`(()=>{
      const W = window.innerWidth, H = window.innerHeight;
      const docH = Math.max(H, document.documentElement.scrollHeight, document.body?.scrollHeight || H);
      const toHex = rgb => {
        const m = String(rgb || '').match(/\\d+/g);
        if (!m || m.length < 3) return null;
        if (m.length >= 4 && Number(m[3]) === 0) return null;
        return '#' + m.slice(0, 3).map(v => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0')).join('');
      };
      const bodyCs = getComputedStyle(document.body || document.documentElement);
      const htmlCs = getComputedStyle(document.documentElement);
      const bgHex = toHex(bodyCs.backgroundColor) || toHex(htmlCs.backgroundColor) || '#ffffff';
      const inkHex = toHex(bodyCs.color) || '#111827';
      const colorCounts = new Map();
      const radii = [];
      const fonts = new Set();
      for (const el of document.querySelectorAll('h1,h2,h3,p,button,a,[class*="btn"],[class*="card"],section,header,nav')) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.1) continue;
        if (cs.fontFamily) fonts.add(cs.fontFamily.split(',')[0].replace(/["']/g, '').trim());
        const br = parseFloat(cs.borderRadius);
        if (Number.isFinite(br) && br > 0 && br <= 48) radii.push(Math.round(br));
        for (const c of [toHex(cs.backgroundColor), toHex(cs.color), toHex(cs.borderColor)]) {
          if (!c || c === bgHex || c === inkHex || c === '#000000' || c === '#ffffff') continue;
          colorCounts.set(c, (colorCounts.get(c) || 0) + 1);
        }
      }
      const sortedAccents = [...colorCounts.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
      const explicitSelectors = ${JSON.stringify(selectorList)};
      const nodes = [];
      const seen = new Set();
      const pushNode = (el, label) => {
        if (!el || seen.has(el) || nodes.length >= ${capLimit}) return;
        const r = el.getBoundingClientRect();
        if (r.width < 48 || r.height < 28 || r.width > W * 0.98 && r.height > H * 0.95) return;
        if (r.bottom < 0 || r.top > Math.min(docH, H * 3)) return;
        seen.add(el);
        nodes.push({
          id: 'el-' + String(nodes.length + 1).padStart(2, '0'),
          tag: el.tagName.toLowerCase(),
          label: label || (el.getAttribute('aria-label') || el.innerText || el.id || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 48),
          rect: { x: Math.round(r.left + window.scrollX), y: Math.round(r.top + window.scrollY), width: Math.round(r.width), height: Math.round(r.height) },
          norm: { x: Number((r.left / W).toFixed(4)), y: Number((r.top / H).toFixed(4)), w: Number((r.width / W).toFixed(4)), h: Number((r.height / H).toFixed(4)) },
        });
      };
      for (const sel of explicitSelectors) {
        try { for (const el of document.querySelectorAll(sel)) pushNode(el, sel); } catch {}
      }
      if (!explicitSelectors.length) {
        for (const sel of ['header,nav', 'main h1, h1', '[class*="hero"], section:first-of-type', '[class*="card"], article', 'table, canvas, svg', 'button, [class*="cta"]']) {
          for (const el of document.querySelectorAll(sel)) pushNode(el);
        }
      }
      return {
        title: document.title || '',
        viewport: { width: W, height: H, scrollHeight: docH },
        tokens: {
          surface: bgHex,
          ink: inkHex,
          accent: sortedAccents[0] || '#2563eb',
          secondaryAccents: sortedAccents.slice(1, 5),
          fonts: [...fonts].slice(0, 6),
          medianRadius: radii.length ? radii.sort((a, b) => a - b)[Math.floor(radii.length / 2)] : 12,
        },
        elements: nodes,
      };
    })()`);

    // 2. Capture Viewport (2x) and Full-Page Texture PNG
    const vpShot = await call('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const viewportPath = join(outDir, 'viewport-2x.png');
    await writeFile(viewportPath, Buffer.from(vpShot.data, 'base64'), { mode: 0o600 });

    let fullPagePath = null;
    if (fullPage) {
      const fpShot = await call('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: true });
      fullPagePath = join(outDir, 'fullpage-2x.png');
      await writeFile(fullPagePath, Buffer.from(fpShot.data, 'base64'), { mode: 0o600 });
    }

    // 3. Capture High-Res 4x Element Cutouts for crisp 3D / PageCam zoom!
    const cutouts = [];
    for (const el of analysis.elements) {
      signal?.throwIfAborted();
      const pad = 8;
      const clip = {
        x: Math.max(0, el.rect.x - pad),
        y: Math.max(0, el.rect.y - pad),
        width: Math.max(16, el.rect.width + pad * 2),
        height: Math.max(16, el.rect.height + pad * 2),
        scale: elDpr / dpr,
      };
      try {
        const shot = await call('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: true, clip });
        const filename = `${el.id}.png`;
        const filePath = join(cutoutsDir, filename);
        await writeFile(filePath, Buffer.from(shot.data, 'base64'), { mode: 0o600 });
        cutouts.push({ ...el, filename, path: filePath, scale: elDpr });
      } catch {
        lifetime.throwIfAborted();
      }
    }
    lifetime.throwIfAborted();

    // 4. Write layout.json manifest (coordinates + tokens + cutouts)
    const manifest = {
      schema: 1,
      // Keep signed paths, query parameters and fragments out of the shareable layout.
      url: parsed.origin,
      capturedAt: new Date().toISOString(),
      title: analysis.title,
      viewport: analysis.viewport,
      tokens: analysis.tokens,
      files: {
        viewport: 'viewport-2x.png',
        ...(fullPagePath && { fullPage: 'fullpage-2x.png' }),
      },
      elements: cutouts.map(({ path: _p, ...rest }) => rest),
    };
    const layoutPath = join(outDir, 'layout.json');
    await writeFile(layoutPath, JSON.stringify(manifest, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });

    return {
      outputDir: outDir,
      layoutPath,
      viewportPath,
      ...(fullPagePath && { fullPagePath }),
      tokens: analysis.tokens,
      elementCount: cutouts.length,
      elements: cutouts,
    };
  } finally {
    try { ws?.close(); } catch {}
    proc.kill('SIGKILL');
    await new Promise(r => setTimeout(r, 200));
    await rm(userDir, { recursive: true, force: true }).catch(() => {});
  }
}
