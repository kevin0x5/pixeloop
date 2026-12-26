import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Invalid } from './domain.mjs';

const exec = promisify(execFile);

const cutoutPy = `
import collections, sys
from PIL import Image

src, dst, tol_s, feather_s = sys.argv[1:5]
tol = float(tol_s)
feather = max(1.0, float(feather_s))

img = Image.open(src).convert("RGBA")
w, h = img.size
px = img.load()

# Sample border pixels to estimate dominant studio background color
border = []
for x in range(w):
    border.append(px[x, 0][:3])
    border.append(px[x, h - 1][:3])
for y in range(h):
    border.append(px[0, y][:3])
    border.append(px[w - 1, y][:3])

# Pick median RGB of border for robustness against corner artifacts
bg = tuple(sorted(c[i] for c in border)[len(border) // 2] for i in range(3))

def dist(rgb):
    return ((rgb[0] - bg[0]) ** 2 + (rgb[1] - bg[1]) ** 2 + (rgb[2] - bg[2]) ** 2) ** 0.5

visited = bytearray(w * h)
q = collections.deque()

def seed(x, y):
    idx = y * w + x
    if not visited[idx] and dist(px[x, y][:3]) <= tol + feather:
        visited[idx] = 1
        q.append((x, y))

for x in range(w):
    seed(x, 0)
    seed(x, h - 1)
for y in range(h):
    seed(0, y)
    seed(w - 1, y)

while q:
    x, y = q.popleft()
    r, g, b, a = px[x, y]
    d = dist((r, g, b))
    if d <= tol:
        px[x, y] = (r, g, b, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                nidx = ny * w + nx
                if not visited[nidx]:
                    nd = dist(px[nx, ny][:3])
                    if nd <= tol + feather:
                        visited[nidx] = 1
                        q.append((nx, ny))
    else:
        alpha = int(round(a * max(0.0, min(1.0, (d - tol) / feather))))
        px[x, y] = (r, g, b, alpha)

bbox = img.getbbox()
if bbox:
    bw, bh = bbox[2] - bbox[0], bbox[3] - bbox[1]
    pad = max(4, int(min(bw, bh) * 0.04))
    crop = (max(0, bbox[0] - pad), max(0, bbox[1] - pad), min(w, bbox[2] + pad), min(h, bbox[3] + pad))
    img = img.crop(crop)

img.save(dst, format="PNG")
`;

// Local zero-cost studio background removal via border flood-fill + anti-aliased edge feathering.
export async function cutoutImage({ python, input, output, tolerance = 34, feather = 12, signal }) {
  const tol = Math.max(5, Math.min(120, Number(tolerance) || 34));
  const f = Math.max(1, Math.min(60, Number(feather) || 12));
  try {
    await exec(python, ['-c', cutoutPy, input, output, String(tol), String(f)], { signal, timeout: 30_000 });
  } catch (error) {
    const msg = `${error?.stderr ?? ''}\n${error?.message ?? ''}`;
    if (/No module named ['"]?PIL/i.test(msg)) {
      throw new Invalid('本地抠图需要 Python Pillow，请运行 pip3 install pillow 后重试。');
    }
    throw error;
  }
  return { output, tolerance: tol, feather: f };
}

const studioCompositePy = `
import json, sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter

src, dst, accent_hex, shadow_op_s, wrap_s = sys.argv[1:6]
shadow_op = max(0.0, min(1.0, float(shadow_op_s)))
wrap_amt = max(0.0, min(0.8, float(wrap_s)))

def parse_hex(h):
    h = h.lstrip('#')
    if len(h) == 3: h = ''.join(c*2 for c in h)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))

accent = parse_hex(accent_hex)
fg = Image.open(src).convert("RGBA")
w, h = fg.size
pad_x = max(24, int(w * 0.14))
pad_top = max(20, int(h * 0.1))
pad_bot = max(48, int(h * 0.24))
cw, ch = w + pad_x * 2, h + pad_top + pad_bot
canvas = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))

# 1. Extract dominant product accent color for automatic palette harmonization
small = fg.resize((48, 48)).getdata()
opaque = [(r, g, b) for r, g, b, a in small if a > 180 and (max(r,g,b) - min(r,g,b)) > 24]
if not opaque:
    opaque = [(r, g, b) for r, g, b, a in small if a > 180] or [accent]
dom = tuple(sum(c[i] for c in opaque) // len(opaque) for i in range(3))

# 2. Ground contact shadow (tight dark core + wide soft ambient occlusion ellipse)
sh_layer = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
draw = ImageDraw.Draw(sh_layer)
cx = cw // 2
cy = pad_top + h - int(h * 0.03)
rx_wide = int(w * 0.44)
ry_wide = max(10, int(h * 0.085))
draw.ellipse((cx - rx_wide, cy - ry_wide, cx + rx_wide, cy + ry_wide), fill=(4, 7, 15, int(190 * shadow_op)))
sh_wide = sh_layer.filter(ImageFilter.GaussianBlur(radius=max(12, int(w * 0.055))))

sh_core = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
d2 = ImageDraw.Draw(sh_core)
rx_core = int(w * 0.30)
ry_core = max(5, int(h * 0.038))
d2.ellipse((cx - rx_core, cy - ry_core, cx + rx_core, cy + ry_core), fill=(0, 0, 0, int(235 * shadow_op)))
sh_core = sh_core.filter(ImageFilter.GaussianBlur(radius=max(4, int(w * 0.018))))
canvas = Image.alpha_composite(canvas, sh_wide)
canvas = Image.alpha_composite(canvas, sh_core)

# 3. Subtle studio rim light-wrap along foreground silhouette
if wrap_amt > 0.01:
    alpha = fg.getchannel("A")
    eroded = alpha.filter(ImageFilter.MinFilter(5))
    rim_mask = ImageChops.subtract(alpha, eroded).filter(ImageFilter.GaussianBlur(radius=3))
    rim_fill = Image.new("RGBA", (w, h), (*accent, int(255 * wrap_amt)))
    rim_fill.putalpha(ImageChops.multiply(rim_mask, Image.new("L", (w, h), int(255 * wrap_amt))))
    fg = Image.alpha_composite(fg, rim_fill)

canvas.alpha_composite(fg, (pad_x, pad_top))
canvas.save(dst, format="PNG")
print(json.dumps({"width": cw, "height": ch, "dominantHex": "#{:02x}{:02x}{:02x}".format(*dom)}))
`;

// Upgrades any transparent product cutout into a studio-lit composite with realistic
// contact shadow + ambient occlusion + studio rim light-wrap + dominant product accent color!
export async function compositeStudioCutout({ python, input, output, accent = '#38bdf8', shadowOpacity = 0.85, lightWrap = 0.32, signal }) {
  try {
    const { stdout } = await exec(
      python,
      ['-c', studioCompositePy, input, output, accent, String(shadowOpacity), String(lightWrap)],
      { signal, timeout: 30_000 }
    );
    const meta = JSON.parse(stdout.trim() || '{}');
    return { output, ...meta };
  } catch (error) {
    const msg = `${error?.stderr ?? ''}\n${error?.message ?? ''}`;
    if (/No module named ['"]?PIL/i.test(msg)) {
      throw new Invalid('棚拍阴影融合需要 Python Pillow，请运行 pip3 install pillow 后重试。');
    }
    throw error;
  }
}

function detectImageExt(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return '.webp';
  return null;
}

// Vendor-neutral BYOK HTTP image generation slot configured via env vars:
// PIXELOOP_IMAGE_ENDPOINT + PIXELOOP_IMAGE_API_KEY (+ optional PIXELOOP_IMAGE_MODEL).
export async function generateExternalImage({ prompt, width = 1024, height = 1024, outputBase, signal }) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2000) {
    throw new Invalid('请提供 1–2000 字符的图像生成描述。');
  }
  const endpoint = process.env.PIXELOOP_IMAGE_ENDPOINT;
  const apiKey = process.env.PIXELOOP_IMAGE_API_KEY;
  if (!endpoint || !apiKey) {
    throw new Invalid('外部生图未配置：请设置环境变量 PIXELOOP_IMAGE_ENDPOINT 与 PIXELOOP_IMAGE_API_KEY。');
  }
  let parsedEndpoint;
  try { parsedEndpoint = new URL(endpoint); } catch { throw new Invalid('PIXELOOP_IMAGE_ENDPOINT 不是有效的 URL。'); }
  if (parsedEndpoint.username || parsedEndpoint.password) throw new Invalid('请通过密钥配置认证，不要将凭据写入生图服务地址。');
  const isLoopback = parsedEndpoint.hostname === '127.0.0.1' || parsedEndpoint.hostname === 'localhost';
  if (parsedEndpoint.protocol !== 'https:' && !(parsedEndpoint.protocol === 'http:' && isLoopback)) {
    throw new Invalid('PIXELOOP_IMAGE_ENDPOINT 仅允许使用 HTTPS 或本机回环地址。');
  }
  const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
  const model = process.env.PIXELOOP_IMAGE_MODEL;
  const size = `${Math.max(256, Math.min(2048, Number(width) || 1024))}x${Math.max(256, Math.min(2048, Number(height) || 1024))}`;
  const res = await fetch(endpoint, {
    redirect: 'error',
    method: 'POST',
    signal,
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(model && { model }), prompt: prompt.trim(), size, n: 1, response_format: 'b64_json' }),
  });
  if (!res.ok) throw new Error(`外部生图接口请求失败（HTTP ${res.status}）。`);

  let bytes;
  const ct = (res.headers.get('content-type') ?? '').toLowerCase();
  if (ct.startsWith('image/')) {
    if (Number(res.headers.get('content-length')) > MAX_IMAGE_BYTES) throw new Invalid('生成的图片超过 25 MB 限制。', 413);
    bytes = Buffer.from(await res.arrayBuffer());
  } else {
    const payload = await res.json();
    const b64 = payload?.data?.[0]?.b64_json ?? payload?.b64_json ?? payload?.image_base64;
    const url = payload?.data?.[0]?.url ?? payload?.url;
    if (typeof b64 === 'string' && b64.length > 64) {
      bytes = Buffer.from(b64, 'base64');
    } else if (typeof url === 'string' && /^https:\/\//i.test(url)) {
      const imgRes = await fetch(url, { signal });
      if (!imgRes.ok) throw new Error(`无法下载生成的图片（HTTP ${imgRes.status}）。`);
      if (Number(imgRes.headers.get('content-length')) > MAX_IMAGE_BYTES) throw new Invalid('生成的图片超过 25 MB 限制。', 413);
      bytes = Buffer.from(await imgRes.arrayBuffer());
    } else {
      throw new Error('外部生图接口未返回可识别的图片内容。');
    }
  }
  if (bytes.length > MAX_IMAGE_BYTES) throw new Invalid('生成的图片超过 25 MB 限制。', 413);
  const ext = detectImageExt(bytes);
  if (!ext) throw new Error('外部生图返回的数据不是有效的 PNG/JPEG/WebP 图片。');
  const outputPath = outputBase + ext;
  await writeFile(outputPath, bytes, { mode: 0o600 });
  return { path: outputPath, ext, bytes: bytes.length };
}

// Replaces all references to oldPath with newPath inside composition.json and
// index.html without recalculating the timeline for the replacement media.
export async function replaceAssetReferences(dir, oldPath, newPath) {
  const changes = [];
  let replacedCount = 0;

  const compFile = join(dir, 'composition.json');
  const comp = JSON.parse(await readFile(compFile, 'utf8'));
  let compDirty = false;

  if (Array.isArray(comp.scenes)) {
    for (const scene of comp.scenes) {
      if (scene.asset === oldPath) { scene.asset = newPath; compDirty = true; replacedCount++; }
      if (scene.operation?.resultAsset === oldPath) { scene.operation.resultAsset = newPath; compDirty = true; replacedCount++; }
      if (scene.voiceover?.path === oldPath) { scene.voiceover.path = newPath; compDirty = true; replacedCount++; }
    }
  }
  if (Array.isArray(comp.audio)) {
    for (const track of comp.audio) {
      if (track?.src === oldPath) { track.src = newPath; compDirty = true; replacedCount++; }
    }
  }
  if (compDirty) {
    const text = JSON.stringify(comp, null, 2) + '\n';
    await writeFile(compFile, text);
    changes.push(['composition.json', text]);
  }

  const htmlFile = join(dir, 'index.html');
  const html = await readFile(htmlFile, 'utf8').catch(() => null);
  if (typeof html === 'string' && html.includes(oldPath)) {
    const nextHtml = html.replaceAll(oldPath, newPath);
    if (nextHtml !== html) {
      await writeFile(htmlFile, nextHtml);
      changes.push(['index.html', nextHtml]);
      replacedCount++;
    }
  }

  return { changes, replacedCount };
}
