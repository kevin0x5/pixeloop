import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { availableChromium } from '../runtime/composition-render.mjs';
import { instantiateIndustryPack, listIndustryPacks } from '../runtime/industry-packs.mjs';
import { planAdMatrix, platformSafeZones } from '../runtime/ad-studio.mjs';
import { kitClientScript } from '../runtime/composition-kit.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { handleMcpRequest } from '../runtime/mcp.mjs';

test('6 大商业行业场景包、A/B 广告矩阵规划、纯代码 QR 码与平台安全区网关校验全通过', async () => {
  const packs = listIndustryPacks();
  assert.equal(packs.length, 6);
  for (const id of ['ecommerce-flash', 'saas-launch', 'brand-film', 'social-growth', 'fintech-report', 'edu-course']) {
    const built = instantiateIndustryPack(id);
    assert.ok(built.scenes.length >= 4, `pack ${id} should have >=4 scenes`);
    assert.ok(Object.hasOwn(platformSafeZones, built.platform));
  }

  const rows = planAdMatrix({
    baseTitle: '双十二大促',
    hooks: ['3 秒省一半时间', '别再手动剪片了', '一键直出 4K 大片'],
    ctas: ['立即免费试用', '扫码领首发价'],
  });
  assert.equal(rows.length, 6);
  assert.equal(rows[0].variantCode, 'H1-C1');
  assert.equal(rows[5].variantCode, 'H3-C2');

  const sandbox = { location: { search: '' } };
  new Function('window', 'location', kitClientScript(1080, 1920))(sandbox, sandbox.location);
  const qr = sandbox.pixeloopKit.ad.qrSvg('https://pixeloop.dev');
  assert.match(qr, /^<svg /);
  assert.match(qr, /<rect /);

  const gateway = desktopFetch({ ready: Promise.reject(new Error('offline')), token: 't' });
  const pid = '11111111-1111-4111-8111-111111111111';
  for (const route of ['/api/industry-packs/create', `/api/compositions/${pid}/audit-platform`, `/api/compositions/${pid}/ad-matrix`]) {
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
      method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
    }))).status, 503);
  }
  assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent('/api/industry-packs')}`))).status, 503);
});

test('原生 Chromium 实测：一键生成电商 9:16 爆款广告（含配乐）+ 抖音安全区体检 100 分 + A/B 矩阵批量变体 + 2× 套图验收', {
  skip: !process.env.PIXELOOP_TEST_NATIVE || !availableChromium(),
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-ad-studio-'));
  const backend = new NativeComposition({ root, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe', python: 'python3', chromium: availableChromium() });
  try {
    // 1. One-click e-commerce 9:16 flash ad via MCP (auto-generates scenes + 48kHz cyber soundtrack!)
    const mcpCreate = await handleMcpRequest({
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: {
        name: 'pixeloop_industry_pack',
        arguments: {
          action: 'create',
          packId: 'ecommerce-flash',
          title: 'NOVA PRO 首发大促',
          withMusic: true,
          overrides: {
            brandName: 'NOVA PRO',
            hook: '3 秒把创意变成 4K 爆款广告',
            product: 'NOVA PRO 视觉旗舰',
            originalPrice: '¥1,299',
            salePrice: '¥799',
            cta: '立即锁定首发价',
          },
        },
      },
    }, { backend, python: backend.python });
    const created = JSON.parse(mcpCreate.result.content[0].text);
    assert.equal(created.sceneCount, 4);
    assert.equal(created.aspectRatio, '9:16');
    assert.ok(created.musicPath);

    // 2. Audit Douyin/TikTok 9:16 platform safe-zone on the Hook & Offer frames!
    const safeHook = await backend.auditPlatform({ projectId: created.projectId, versionId: created.versionId, platform: 'douyin-9x16', at: 1.5 });
    assert.equal(safeHook.passed, true, `Douyin safe-zone violations on Hook: ${JSON.stringify(safeHook.violations)}`);
    assert.equal(safeHook.score, 100);

    const safeOffer = await backend.auditPlatform({ projectId: created.projectId, versionId: created.versionId, platform: 'douyin-9x16', at: 8.5 });
    assert.equal(safeOffer.passed, true, `Douyin safe-zone violations on Offer: ${JSON.stringify(safeOffer.violations)}`);

    // 3. Render 4-slide 2x Retina preview of the e-commerce 9:16 ad for visual inspection
    const deck = await backend.renderCarousel({ projectId: created.projectId, versionId: created.versionId, format: 'png', scale: 1 });
    assert.equal(deck.count, 4);
    await mkdir(join(root, 'previews'), { recursive: true });
    for (const s of deck.slides) await copyFile(s.path, join(root, 'previews', s.filename));

    // 4. Generate 2×2 = 4 A/B test ad variants in one call
    const matrix = await backend.createAdMatrix({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      hooks: [
        { from: '3 秒把创意变成 4K 爆款广告', to: '投放 ROI 翻倍的秘密武器' },
        { from: '3 秒把创意变成 4K 爆款广告', to: '零团队 5 分钟出 20 条信息流广告' },
      ],
      ctas: [
        { from: '立即锁定首发价', to: '点击抢 500 元首发券' },
        { from: '立即锁定首发价', to: '免费生成你的第一支广告' },
      ],
    });
    assert.equal(matrix.count, 4);
    assert.equal(matrix.variants[0].variantCode, 'H1-C1');
    assert.equal(matrix.variants[3].variantCode, 'H2-C2');

    t.diagnostic(JSON.stringify({
      safeHookScore: safeHook.score,
      safeOfferScore: safeOffer.score,
      adMatrixCount: matrix.count,
      slidesKB: deck.slides.map(s => Math.round(s.bytes / 1024)),
    }));
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});
