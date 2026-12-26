import { Invalid } from './domain.mjs';

// 6 high-frequency commercial industry blueprint packs — each bundles
// Brand Palette + Visual Style + Multi-Scene Story Arc + Audio Mood + Target Platform Safe-Zone.
export const industryPacks = Object.freeze({
  'ecommerce-flash': Object.freeze({
    id: 'ecommerce-flash',
    name: '新品促销广告',
    industry: 'ecommerce',
    description: '竖屏展示产品、原价与优惠价，最后引导购买。价格和优惠为示例。',
    aspectRatio: '9:16',
    duration: 14,
    fps: 30,
    platform: 'douyin-9x16',
    synthMood: 'cyber',
    brand: { name: 'BRAND', style: 'keynote', palette: { surface: '#070912', text: '#ffffff', accent: '#f97316' } },
    buildScenes: ({ brandName = 'NOVA PRO', hook = '还在为剪片慢发愁？', product = '全新一代智能旗舰', originalPrice = '¥1,299', salePrice = '¥799', badge = '限时直降 ¥500', cta = '立即锁定首发权益', url = '' } = {}) => [
      { id: 'ad-1', title: hook, layout: 'adhook', motion: 'hold', frames: 90, transition: 'cut', adhook: { kicker: `${brandName} · 新品首发`, badge: '新品预览', metric: '3', metricLabel: '项首发礼遇', subtitle: '先看产品，再看首发价' } },
      { id: 'ad-2', title: product, layout: 'device3d', motion: 'hold', frames: 120, transition: 'wipe', device3d: { badge: `${brandName} · 新品`, subtitle: '首发优惠，限时开放', metrics: [{ label: '原价', value: originalPrice }, { label: '首发价', value: salePrice }], tilt: -12 } },
      { id: 'ad-3', title: '首发限时礼遇', layout: 'adoffer', motion: 'hold', frames: 120, transition: 'zoom', adoffer: { badge, productName: product, originalPrice, salePrice, perks: ['配送方式', '售后服务', '随附配件'] } },
      { id: 'ad-4', title: cta, layout: 'adcta', motion: 'hold', frames: 90, transition: 'blend', adcta: { kicker: brandName, button: cta, subline: url ? '扫码查看活动详情' : '查看活动详情与参与方式', url, note: '示例价格与活动信息' } },
    ],
  }),

  'saas-launch': Object.freeze({
    id: 'saas-launch',
    name: 'SaaS / AI 产品发布会',
    industry: 'saas',
    description: '以 3D 动画开场，用终端和图表讲解功能，最后邀请用户试用。',
    aspectRatio: '16:9',
    duration: 18,
    fps: 30,
    platform: 'youtube-16x9',
    synthMood: 'keynote',
    brand: { name: 'PIXELOOP', style: 'keynote', palette: { surface: '#040915', text: '#f8fafc', accent: '#38bdf8' } },
    buildScenes: ({ brandName = 'PIXELOOP', hook = '用代码制作视频', cta = '免费开始使用', url = '' } = {}) => [
      { id: 's-1', title: hook, layout: 'stage3d', motion: 'hold', frames: 105, transition: 'cut', stage3d: { shape: 'knot', material: 'glass', kicker: `${brandName} · LAUNCH`, subtitle: '在本机制作动画、海报和配乐', speed: 1 } },
      { id: 's-2', title: '一行命令导出视频', layout: 'terminal', motion: 'hold', frames: 120, transition: 'blend', terminal: { prompt: '$', command: 'pixeloop render "$ID" --out film.mp4', output: ['# 同一项目也能导出封面', 'pixeloop image "$ID" --out cover.png'], highlight: 2 } },
      { id: 's-3', title: '按用途选择画质', layout: 'iso3d', motion: 'hold', frames: 120, transition: 'wipe', iso3d: { subtitle: '横屏视频高度 · 像素', items: [{ label: '预览', value: 720, unit: 'p' }, { label: '高清', value: 1080, unit: 'p' }, { label: '4K', value: 2160, unit: 'p' }] } },
      { id: 's-4', title: '修改一处，保留其余', layout: 'adproof', motion: 'hold', frames: 105, transition: 'blend', adproof: { quote: '改标题、换配乐，或把横版视频做成竖版。每次保存都可以回看。' } },
      { id: 's-5', title: cta, layout: 'adcta', motion: 'hold', frames: 90, transition: 'blend', adcta: { kicker: `${brandName} · PRODUCT TOUR`, button: cta, subline: '支持 Desktop Studio · CLI · MCP · Headless SDK', url } },
    ],
  }),

  'brand-film': Object.freeze({
    id: 'brand-film',
    name: '品牌形象片',
    industry: 'brand',
    description: '从山景过渡到 3D 结构和金属材质，最后展示品牌标志。',
    aspectRatio: '16:9',
    duration: 16,
    fps: 30,
    platform: 'billboard-16x9',
    synthMood: 'cinematic',
    brand: { name: 'AURA', style: 'keynote', palette: { surface: '#030816', text: '#f8fafc', accent: '#60a5fa' } },
    buildScenes: ({ brandName = 'AURA', hook = '以精密工程重塑视觉想象', cta = '探索品牌官网', url = '' } = {}) => [
      { id: 'b-1', title: hook, layout: 'parallax25d', motion: 'hold', frames: 120, transition: 'cut', parallax25d: { world: 'alpine', kicker: `${brandName} · BRAND FILM`, subtitle: '跨越光影与景深，定义下一代数字美学' } },
      { id: 'b-2', title: '从创意到成片', layout: 'stack3d', motion: 'hold', frames: 135, transition: 'blend', stack3d: { subtitle: '一支短片的四个步骤', layers: [{ label: '导出', sub: '生成视频与封面' }, { label: '检查', sub: '核对画面和声音' }, { label: '渲染', sub: '生成动画' }, { label: '分镜', sub: '安排画面和节奏' }] } },
      { id: 'b-3', title: '精雕细琢每一像素', layout: 'stage3d', motion: 'hold', frames: 120, transition: 'blend', stage3d: { shape: 'orb', material: 'chrome', kicker: 'CRAFTED TO PERFECTION', subtitle: '电影级 ACES 色调映射与实时动态光影', speed: 0.9 } },
      { id: 'b-4', title: brandName, layout: 'adcta', motion: 'hold', frames: 105, transition: 'blend', adcta: { kicker: 'BRAND FILM', button: cta, subline: '每一帧，皆经得起大屏检视', url } },
    ],
  }),

  'social-growth': Object.freeze({
    id: 'social-growth',
    name: '社交平台图文与短视频',
    industry: 'social',
    description: '4:5 竖版视频，按封面、要点、示例和总结排版。也可导出 3:4 套图。',
    aspectRatio: '4:5',
    duration: 12,
    fps: 30,
    platform: 'xiaohongshu-3x4',
    synthMood: 'lofi',
    brand: { name: 'STUDIO', style: 'swiss', palette: { surface: '#f6f4ee', text: '#111317', accent: '#e11d48' } },
    buildScenes: ({ hook = '怎样让封面更易读？', cta = '收藏这份检查清单', url = '' } = {}) => [
      { id: 'sg-1', title: hook, layout: 'adhook', motion: 'hold', frames: 90, transition: 'cut', adhook: { kicker: '封面设计', badge: '手机排版', metric: '3', metricLabel: '个设计细节', subtitle: '字号、位置与留白' } },
      { id: 'sg-2', title: '封面检查清单', layout: 'list', motion: 'stagger', frames: 105, transition: 'wipe', lines: ['01 让标题比副标题更醒目', '02 避开右下角的互动按钮', '03 一页只讲一件事'] },
      { id: 'sg-3', title: '发布前，缩小看一眼', layout: 'adproof', motion: 'hold', frames: 90, transition: 'blend', adproof: { quote: '缩到手机屏幕的大小，还能一眼看清标题吗？' } },
      { id: 'sg-4', title: cta, layout: 'adcta', motion: 'hold', frames: 75, transition: 'blend', adcta: { kicker: '持续分享高阶视觉技巧', button: cta, subline: '一键导出 3:4 套图 ZIP 与短视频', url } },
    ],
  }),

  'fintech-report': Object.freeze({
    id: 'fintech-report',
    name: '商业 / 金融季度数据简报',
    industry: 'finance',
    description: '用柱状图和曲线讲解季度变化，发布前请替换示例数据。',
    aspectRatio: '16:9',
    duration: 14,
    fps: 30,
    platform: 'youtube-16x9',
    synthMood: 'minimal',
    brand: { name: 'INSIGHTS', style: 'keynote', palette: { surface: '#060c18', text: '#f1f5f9', accent: '#38bdf8' } },
    buildScenes: ({ hook = '2026 Q4 核心经营业绩简报', cta = '查看完整 PDF 报告', url = '' } = {}) => [
      { id: 'fn-1', title: hook, layout: 'adhook', motion: 'hold', frames: 90, transition: 'cut', adhook: { kicker: 'QUARTERLY REPORT', badge: '示例数据', metric: '112', metricLabel: '第四季度营收（百万美元）', subtitle: '按季度观察营收变化' } },
      { id: 'fn-2', title: '季度营收变化', layout: 'iso3d', motion: 'hold', frames: 120, transition: 'wipe', iso3d: { subtitle: '单位：百万美元 · 示例数据', items: [{ label: 'Q1', value: 42, unit: 'M' }, { label: 'Q2', value: 58, unit: 'M' }, { label: 'Q3', value: 79, unit: 'M' }, { label: 'Q4', value: 112, unit: 'M' }] } },
      { id: 'fn-3', title: '怎么看增长速度？', layout: 'explainer', motion: 'hold', frames: 120, transition: 'blend', explainer: { mode: 'calculus', kicker: '示意曲线 · 非业绩预测', formula: 'R(t) = 0.35t² − 0.15t + 0.5', steps: ['横轴表示时间', '纵轴表示收入', '上升段越陡，增长越快'] } },
      { id: 'fn-4', title: cta, layout: 'adcta', motion: 'hold', frames: 90, transition: 'blend', adcta: { kicker: 'INVESTOR RELATIONS', button: cta, subline: '支持一键同步输出印刷级矢量 PDF 与高清视频', url } },
    ],
  }),

  'edu-course': Object.freeze({
    id: 'edu-course',
    name: 'AI 科普短课',
    industry: 'education',
    description: '通过曲线和神经网络示意图，解释模型如何学习。',
    aspectRatio: '16:9',
    duration: 16,
    fps: 30,
    platform: 'youtube-16x9',
    synthMood: 'minimal',
    brand: { name: 'ACADEMY', style: 'keynote', palette: { surface: '#040814', text: '#f8fafc', accent: '#38bdf8' } },
    buildScenes: ({ hook = '神经网络怎样学习？', cta = '继续学习下一讲', url = '' } = {}) => [
      { id: 'ed-1', title: hook, layout: 'adhook', motion: 'hold', frames: 90, transition: 'cut', adhook: { kicker: '第一课', badge: '动画演示', metric: '2', metricLabel: '个关键概念', subtitle: '梯度下降与前向传播' } },
      { id: 'ed-2', title: '导数切线指向最快下降方向', layout: 'explainer', motion: 'hold', frames: 150, transition: 'blend', explainer: { mode: 'calculus', kicker: 'STEP 01 · GRADIENT INTUITION', formula: 'L(w) = 0.35w² − 0.15w + 0.5', steps: ['损失函数构成平滑凸曲面', '切线斜率 f′(w) 决定更新方向', '沿负梯度迭代收敛至全局极小值'] } },
      { id: 'ed-3', title: '前向传播激活特征网络', layout: 'explainer', motion: 'hold', frames: 150, transition: 'blend', explainer: { mode: 'neural', kicker: 'STEP 02 · FORWARD PROPAGATION', steps: ['输入层将原始数据映射为向量', '多层权重矩阵提取高阶抽象特征', '输出层生成精确预测概率分布'], layers: [3, 5, 5, 2], labels: ['Input', 'Hidden 1', 'Hidden 2', 'Output'] } },
      { id: 'ed-4', title: cta, layout: 'adcta', motion: 'hold', frames: 90, transition: 'blend', adcta: { kicker: 'OPEN COURSEWARE', button: cta, subline: '跟着图解回顾这一讲的关键步骤', url } },
    ],
  }),
});

export function listIndustryPacks() {
  return Object.values(industryPacks).map(({ buildScenes, ...meta }) => meta);
}

export function instantiateIndustryPack(packId, overrides = {}) {
  const pack = industryPacks[packId];
  if (!pack) throw new Invalid(`找不到行业场景包：${packId}。可选：${Object.keys(industryPacks).join(' / ')}`);
  const scenes = pack.buildScenes(overrides);
  const totalFrames = scenes.reduce((sum, s) => sum + s.frames, 0);
  return {
    packId: pack.id,
    name: pack.name,
    industry: pack.industry,
    platform: pack.platform,
    synthMood: pack.synthMood,
    aspectRatio: overrides.aspectRatio ?? pack.aspectRatio,
    fps: pack.fps,
    duration: Number((totalFrames / pack.fps).toFixed(3)),
    brand: {
      ...pack.brand,
      ...(overrides.brandName && { name: overrides.brandName }),
      ...(overrides.palette && { palette: overrides.palette }),
    },
    scenes,
  };
}
