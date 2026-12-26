import { Invalid } from './domain.mjs';
import { availableChromium, readTimeline, withCompositionPage } from './composition-render.mjs';

// Real-world social & billboard platform UI safe-zone specs (normalized fractions [0..1]).
// Text, price tags, and CTA buttons placed outside these margins get occluded by native app chrome.
export const platformSafeZones = Object.freeze({
  'douyin-9x16': Object.freeze({
    id: 'douyin-9x16',
    label: '抖音 / TikTok 9:16 竖屏信息流',
    aspect: '9:16',
    safe: { left: 0.06, right: 0.80, top: 0.12, bottom: 0.76 },
    occluders: [
      { name: '顶部搜索与关注栏', rect: [0, 0, 1, 0.12] },
      { name: '右侧点赞/评论/收藏栏', rect: [0.80, 0.42, 1, 0.86] },
      { name: '底部标题与购物袋 CTA 区', rect: [0, 0.76, 1, 1] },
    ],
  }),
  'reels-9x16': Object.freeze({
    id: 'reels-9x16',
    label: 'Instagram Reels / Shorts 9:16',
    aspect: '9:16',
    safe: { left: 0.06, right: 0.82, top: 0.13, bottom: 0.78 },
    occluders: [
      { name: '顶部状态栏', rect: [0, 0, 1, 0.13] },
      { name: '右侧互动按钮列', rect: [0.82, 0.48, 1, 0.86] },
      { name: '底部账号与配乐栏', rect: [0, 0.78, 1, 1] },
    ],
  }),
  'xiaohongshu-3x4': Object.freeze({
    id: 'xiaohongshu-3x4',
    label: '小红书 3:4 封面与图文卡片',
    aspect: '3:4',
    safe: { left: 0.06, right: 0.94, top: 0.07, bottom: 0.88 },
    occluders: [
      { name: '底部页码指示点', rect: [0.35, 0.92, 0.65, 1] },
    ],
  }),
  'wechat-channels-9x16': Object.freeze({
    id: 'wechat-channels-9x16',
    label: '微信视频号 9:16 竖屏',
    aspect: '9:16',
    safe: { left: 0.06, right: 0.82, top: 0.12, bottom: 0.78 },
    occluders: [
      { name: '右侧赞/转发/推荐按钮', rect: [0.82, 0.50, 1, 0.86] },
      { name: '底部文案与商品链接条', rect: [0, 0.78, 1, 1] },
    ],
  }),
  'youtube-16x9': Object.freeze({
    id: 'youtube-16x9',
    label: 'YouTube / B站 16:9 横屏',
    aspect: '16:9',
    safe: { left: 0.05, right: 0.95, top: 0.06, bottom: 0.88 },
    occluders: [
      { name: '底部播放进度条', rect: [0, 0.90, 1, 1] },
      { name: '右下角时长角标', rect: [0.86, 0.84, 1, 0.96] },
    ],
  }),
  'billboard-16x9': Object.freeze({
    id: 'billboard-16x9',
    label: '机场 / 发布会 16:9 巨幕大屏',
    aspect: '16:9',
    safe: { left: 0.05, right: 0.95, top: 0.06, bottom: 0.92 },
    occluders: [],
  }),
});

// Audits visible text/CTA/price elements against a target ad platform's UI safe-zone!
export async function auditPlatformSafeZone({
  root,
  platform = 'douyin-9x16',
  at,
  chromium = availableChromium(),
  signal,
}) {
  const spec = platformSafeZones[platform];
  if (!spec) throw new Invalid(`不支持的投放平台安全区：${platform}。可选：${Object.keys(platformSafeZones).join(' / ')}`);
  signal = AbortSignal.any([AbortSignal.timeout(45_000), ...(signal ? [signal] : [])]);
  const film = await readTimeline(root);
  const sampleTime = Number.isFinite(at) ? Math.max(0, Math.min(film.duration - 1 / film.fps, Number(at))) : Number((film.duration * 0.5).toFixed(3));

  return withCompositionPage({ root, film, chromium, signal }, async ({ evaluate }) => {
    await evaluate(`window.pixeloopCapture(${sampleTime})`);
    const violations = await evaluate(`(()=>{
      const W = innerWidth, H = innerHeight;
      const safe = ${JSON.stringify(spec.safe)};
      const occs = ${JSON.stringify(spec.occluders)};
      const hits = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const text = walker.currentNode.textContent.trim();
        const el = walker.currentNode.parentElement;
        if (!text || !el || el.closest('script,style,noscript,template')) continue;
        let vis = true;
        for (let p = el; p; p = p.parentElement) {
          const cs = getComputedStyle(p);
          if (cs.display === 'none' || cs.visibility !== 'visible' || Number(cs.opacity) < 0.08) { vis = false; break; }
        }
        if (!vis) continue;
        const r = document.createRange();
        r.selectNodeContents(walker.currentNode);
        const rect = r.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) continue;
        const nx1 = rect.left / W, ny1 = rect.top / H, nx2 = rect.right / W, ny2 = rect.bottom / H;
        const hitOcc = occs.find(o => nx1 < o.rect[2] && nx2 > o.rect[0] && ny1 < o.rect[3] && ny2 > o.rect[1]);
        const outSafe = nx1 < safe.left || nx2 > safe.right || ny1 < safe.top || ny2 > safe.bottom;
        if (hitOcc || outSafe) {
          hits.push({
            text: text.slice(0, 36),
            occluder: hitOcc ? hitOcc.name : '超出平台安全边距',
            box: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
            suggestedPatch: ny2 > safe.bottom ? '将底部文案/价格/CTA 上移至画幅 72% 高度以上。' : nx2 > safe.right ? '将右侧元素左移至 78% 宽度以内，避开平台互动按钮列。' : '将元素缩进至平台安全区内。',
          });
        }
      }
      return hits;
    })()`);

    const score = Math.max(0, 100 - violations.length * 22);
    return {
      platform: spec.id,
      label: spec.label,
      at: sampleTime,
      safe: spec.safe,
      passed: violations.length === 0,
      score,
      violationCount: violations.length,
      violations,
    };
  });
}

// Expands Hooks × Offers × CTAs into a clean A/B performance ad creative matrix (capped at 20 variants).
export function planAdMatrix({ hooks = [], ctas = [], offers = [], baseTitle = 'Ad Campaign' } = {}) {
  const hList = Array.isArray(hooks) && hooks.length ? hooks : [null];
  const cList = Array.isArray(ctas) && ctas.length ? ctas : [null];
  const oList = Array.isArray(offers) && offers.length ? offers : [null];
  const rows = [];
  for (let hi = 0; hi < hList.length; hi++) {
    for (let oi = 0; oi < oList.length; oi++) {
      for (let ci = 0; ci < cList.length; ci++) {
        if (rows.length >= 20) break;
        const code = `H${hi + 1}${oList[0] ? `-O${oi + 1}` : ''}${cList[0] ? `-C${ci + 1}` : ''}`;
        const replacements = {};
        const facts = {};
        if (hList[hi]) {
          if (typeof hList[hi] === 'string') { facts.hook = hList[hi]; replacements['{{HOOK}}'] = hList[hi]; }
          else if (hList[hi].from && hList[hi].to) replacements[hList[hi].from] = hList[hi].to;
        }
        if (oList[oi]) {
          if (typeof oList[oi] === 'string') { facts.offer = oList[oi]; replacements['{{OFFER}}'] = oList[oi]; }
          else if (oList[oi].from && oList[oi].to) replacements[oList[oi].from] = oList[oi].to;
        }
        if (cList[ci]) {
          if (typeof cList[ci] === 'string') { facts.cta = cList[ci]; replacements['{{CTA}}'] = cList[ci]; }
          else if (cList[ci].from && cList[ci].to) replacements[cList[ci].from] = cList[ci].to;
        }
        rows.push({
          variantCode: code,
          title: `${baseTitle} [${code}]`,
          facts,
          replacements,
        });
      }
    }
  }
  return rows;
}
