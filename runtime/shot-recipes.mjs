import { randomUUID } from 'node:crypto';
import { Invalid } from './domain.mjs';

// Keep authoring data in saveScenes format. Do not carry compiled layout fields
// (e.g. code.lines) back into editable scenes.
function recipe({ buildScene, ...meta }) {
  return Object.freeze({ ...meta, buildScene(params = {}, fps = 30) {
    if (!Number.isInteger(fps) || fps < 1 || fps > 120) throw new Invalid('镜头帧率须为 1–120 的整数。');
    const p = params ?? {};
    const frames = Math.round(meta.seconds * fps);
    const scene = buildScene(p, fps);
    const config = scene[scene.layout];
    if (config && typeof config === 'object') {
      // Accept both the card inspector's flat fields and native nested fields.
      const nested = p[scene.layout] ?? {};
      for (const key of Object.keys(config)) {
        if (scene.flow && key === 'nodes') continue;
        const value = nested[key] ?? p[key] ?? config[key];
        if (value === undefined) delete config[key];
        else config[key] = value;
      }
    }
    if (scene.lines && p.lines) scene.lines = p.lines;
    if (p.asset) scene.asset = p.asset;
    if (p.adjustments) scene.adjustments = p.adjustments;
    return structuredClone({
      id: `rcp-${randomUUID()}`, motion: 'hold', transition: 'blend', frames,
      holdFrames: Math.min(frames - 1, Math.ceil(meta.minHoldSec * fps)), ...scene,
    });
  } });
}

function normalizeSteps(nodes) {
  if (!Array.isArray(nodes)) throw new Invalid('流程卡需要 2–8 个节点。');
  const used = new Set(nodes.map(node => node?.id));
  return nodes.map((node, i) => {
    if (typeof node !== 'string') {
      if (!node || typeof node.id !== 'string') throw new Invalid('流程节点需要 id 和 label。');
      return { ...node, id: node.id.trim() };
    }
    let id = `step-${i + 1}`;
    while (used.has(id)) id += '-';
    used.add(id);
    return { id, label: node };
  });
}

export const shotCategories = Object.freeze([
  { id: 'opening', label: '开场与品牌', description: '突出主角、品牌名称或 Logo' },
  { id: 'camera', label: '运镜', description: '放大界面细节，或环绕展示 3D 模型' },
  { id: 'transitions', label: '转场', description: '用连续动作衔接前后镜头' },
  { id: 'typography', label: '文字排版', description: '对比修改前后的差别' },
  { id: 'ui-entrance', label: '界面动画', description: '让卡片逐张出现，展示多个要点' },
  { id: 'interaction', label: '产品交互演示', description: '真人操作节奏的终端命令、代码与光标演示' },
  { id: 'data', label: '数据与图表', description: '呈现关键指标和排名变化' },
  { id: 'light', label: '强调重点', description: '用光影突出一段文字' },
  { id: 'rhythm', label: '快节奏', description: '用短句开场，快速切入主题' },
  { id: 'outro', label: '片尾', description: '展示网址、按钮或二维码' },
]);

export const shotRecipes = Object.freeze([
  // 1. Opening & Brand
  {
    id: 'hero-single-focus',
    category: 'opening',
    name: '聚焦主角',
    energy: 3,
    seconds: 3.5,
    minHoldSec: 1.0,
    sfx: [{ offset: 0.05, kind: 'impact' }, { offset: 0.8, kind: 'shimmer' }],
    pitfall: '开场只突出一个主体。镜头推近后停留一秒，方便看清细节。',
    buildScene: ({ title = '让第一帧讲清主角', subtitle = '聚光 · 推近 · 落定' }) => ({
      title, layout: 'title', motion: 'push', lines: subtitle ? [subtitle] : [],
    }),
  },
  {
    id: 'wordmark-ink-stamp',
    category: 'opening',
    name: '品牌名称入场',
    energy: 2,
    seconds: 3.0,
    minHoldSec: 1.0,
    sfx: [{ offset: 0.15, kind: 'impact' }],
    pitfall: '品牌名称完整出现后，至少停留一秒。',
    buildScene: ({ title = 'PIXELOOP', subtitle = 'MOTION STUDIO' }) => ({
      title, layout: 'wordmark', lines: subtitle ? [subtitle] : [],
    }),
  },
  {
    id: 'logo-kinetic-reveal',
    category: 'opening',
    name: 'Logo 动画',
    energy: 3,
    seconds: 3.2,
    minHoldSec: 1.0,
    sfx: [{ offset: 0.0, kind: 'riser' }, { offset: 0.65, kind: 'shimmer' }],
    pitfall: 'Logo 完整出现后保持静止。',
    buildScene: ({ title = 'PIXELOOP', subtitle = '视觉设计工作室' }) => ({
      title, layout: 'logoreveal',
      logoreveal: { brandName: title, tagline: subtitle, archetype: 'aperture', url: '' },
    }),
  },

  // 2. Camera (2.5D PageCam & 3D)
  {
    id: 'exploded-3d-showcase',
    category: 'camera',
    name: '3D 爆炸视图',
    energy: 4,
    seconds: 4.0,
    minHoldSec: 0.8,
    sfx: [{ offset: 0.0, kind: 'whoosh' }, { offset: 0.4, kind: 'impact' }],
    pitfall: '从侧面平视产品，避免仰拍挡住零件。',
    buildScene: ({ title = '从轮廓到结构', subtitle = '旋转视角，观察各部分的相对位置', asset }) => ({
      title, layout: 'model3d',
      model3d: {
        kicker: asset ? '结构展开' : '结构示意 · 水晶切面', subtitle,
        yawStart: -0.58, yawEnd: 0.88, pitch: 0.18, zoom: 0.9, explode: 0.35,
        callouts: asset ? [] : [{ x: 0.72, y: 0.74, label: '切面展开', sub: '几何示意' }],
      },
    }),
  },
  {
    id: 'screencast-auto-zoom',
    category: 'camera',
    name: '界面局部放大',
    energy: 3,
    seconds: 4.5,
    minHoldSec: 0.7,
    sfx: [{ offset: 0.6, kind: 'whoosh' }, { offset: 1.6, kind: 'click' }],
    pitfall: '放大后检查文字是否清楚，给观众留出跟上操作的时间。',
    buildScene: ({ title = '跟随光标，聚焦细节', subtitle = '选择画幅', asset }) => ({
      title, layout: 'screencast',
      screencast: {
        kicker: '工作区', badge: asset ? '操作演示' : '界面示意', subtitle,
        steps: [
          { at: 0.3, x: 0.28, y: 0.36, zoom: 1.12, callout: '找到工作区' },
          { at: 1.6, x: 0.50, y: 0.50, zoom: 1.48, click: true, callout: subtitle },
          { at: 3.1, x: 0.50, y: 0.50, zoom: 1, callout: '回到全景' },
        ],
      },
    }),
  },

  // 3. Transitions
  {
    id: 'morph-continuity-cut',
    category: 'transitions',
    name: '流程图转场',
    energy: 4,
    seconds: 3.0,
    minHoldSec: 0.6,
    sfx: [{ offset: 0.0, kind: 'whoosh' }],
    pitfall: '避免连续使用大幅度转场，必要时改用直接切换或叠化。',
    buildScene: ({ title = '从构思到交付', nodes = ['创意简报', '镜头编排', '画面精修', '交付'], flow }) => {
      const steps = normalizeSteps(flow?.nodes ?? nodes);
      const edges = steps.slice(1).map((n, i) => ({ from: steps[i].id, to: n.id }));
      return { title, layout: 'flow', transition: 'morph', flow: { nodes: steps, edges, direction: 'horizontal' } };
    },
  },

  // 4. Typography
  {
    id: 'editorial-redline-makeover',
    category: 'typography',
    name: '改版前后对比',
    energy: 3,
    seconds: 4.0,
    minHoldSec: 1.0,
    sfx: [{ offset: 0.5, kind: 'tick' }, { offset: 1.8, kind: 'shimmer' }],
    pitfall: '正文对比字号必须 ≥ 32px（@1080p），确保手机小窗一眼读清改前改后差异。',
    buildScene: ({ title = '把焦点还给内容' }) => ({
      title, layout: 'redline',
      redline: {
        kicker: '版式示意', steps: ['观察', '间距', '用色', '字形'],
        before: { headline: '画布设置 · 全部选项！', badge: 'NEW',
          metrics: [{ label: '内边距', value: '13 px' }, { label: '间距', value: '11 px' }, { label: '圆角', value: '26 px' }] },
        after: { headline: '画布设置',
          metrics: [{ label: '内边距', value: '32 px' }, { label: '间距', value: '24 px' }, { label: '圆角', value: '16 px' }] },
      },
    }),
  },
  {
    id: 'compare-duel-statement',
    category: 'typography',
    name: '左右对照',
    energy: 3,
    seconds: 3.5,
    minHoldSec: 0.9,
    sfx: [{ offset: 0.2, kind: 'pop' }],
    pitfall: '仅保留 2-3 组最强对比论据，右侧高亮色只给胜出方案。',
    buildScene: ({ title = '两种剪辑思路', before = '时间轴：逐帧调节动作', after = '代码：用参数描述动作' }) => ({
      title, layout: 'compare', motion: 'stagger', transition: 'cut', lines: [before, after],
    }),
  },

  // 5. UI Entrance
  {
    id: 'card-deal-cascade',
    category: 'ui-entrance',
    name: '卡片依次飞入',
    energy: 4,
    seconds: 3.8,
    minHoldSec: 0.5,
    sfx: [{ offset: 0.2, kind: 'tick' }, { offset: 0.45, kind: 'tick' }, { offset: 0.7, kind: 'pop' }],
    pitfall: '卡片依次加速出现，最后一张出现后至少停留半秒。',
    buildScene: ({ title = '为每块屏幕安排构图' }, fps) => ({
      title, layout: 'list', motion: 'stagger',
      entry: { intervalFrames: Math.max(1, Math.round(fps * 0.25)), enterFrames: Math.max(1, Math.round(fps * 0.38)) },
      lines: ['16:9 · 横屏主片', '4:5 · 信息流海报', '9:16 · 手机竖屏'],
    }),
  },

  // 6. Interaction
  {
    id: 'terminal-live-command',
    category: 'interaction',
    name: '终端命令演示',
    energy: 3,
    seconds: 4.0,
    minHoldSec: 0.8,
    sfx: [{ offset: 0.3, kind: 'click' }, { offset: 1.5, kind: 'resolve' }],
    pitfall: '打字速度贴近真实阅读节奏，命令执行完留足结果阅读时间。',
    buildScene: ({ title = '用帧数描述时长', command, terminal }, fps) => ({
      title, layout: 'terminal', transition: 'cut',
      terminal: { prompt: '$', command: `node -p "4 * ${fps}"`, output: command || terminal?.command ? [] : [String(4 * fps)], highlight: 0 },
    }),
  },
  {
    id: 'code-spotlight-walkthrough',
    category: 'interaction',
    name: '高亮代码',
    energy: 2,
    seconds: 4.0,
    minHoldSec: 0.8,
    sfx: [{ offset: 0.3, kind: 'tick' }],
    pitfall: '代码片段控制在 6–10 行以内，非焦点行压暗，确保小窗清晰可读。',
    buildScene: ({ title = '时间如何变成帧' }, fps) => ({
      title, layout: 'code',
      code: {
        language: 'js', filename: 'timing.mjs', highlights: [3],
        source: `const fps = ${fps};\nconst seconds = 4;\nconst frames = seconds * fps;`,
        before: undefined,
      },
    }),
  },

  // 7. Data
  {
    id: 'barrace-momentum',
    category: 'data',
    name: '动态排名条形图',
    energy: 4,
    seconds: 4.0,
    minHoldSec: 0.8,
    sfx: [{ offset: 0.2, kind: 'tick' }, { offset: 2.2, kind: 'resolve' }],
    pitfall: '用强调色标出第一名，其他项目用灰色。',
    buildScene: ({ title = '观察排名变化', periods, barrace }) => ({
      title, layout: 'barrace',
      barrace: {
        kicker: periods || barrace?.periods ? '动态排名' : '示例数据', unit: '',
        periods: [[8, 5, 3], [9, 12, 7], [13, 14, 16]].map((scores, i) => ({
          label: `0${i + 1}`, values: scores.map((value, j) => ({ name: ['A', 'B', 'C'][j], value })),
        })),
      },
    }),
  },
  {
    id: 'infographic-metric-wall',
    category: 'data',
    name: '关键指标卡片',
    energy: 3,
    seconds: 4,
    minHoldSec: 1.0,
    sfx: [{ offset: 0.25, kind: 'pop' }],
    pitfall: '一屏最多呈现 3–4 个核心指标，主数字 ≥ 72px，单位清晰可辨。',
    buildScene: ({ title = '镜头参数', items, infographic }, fps) => ({
      title, layout: 'infographic',
      infographic: {
        kind: 'kpis', kicker: items || infographic?.items ? '指标概览' : '镜头示例', subtitle: '', sketch: false,
        items: [
          { label: '帧率', value: fps, sub: '帧 / 秒' },
          { label: '时长', value: 4, sub: '秒' },
          { label: '总帧数', value: 4 * fps, sub: '帧' },
        ],
      },
    }),
  },

  // 8. Light & Emphasis
  {
    id: 'spotlight-proof-quote',
    category: 'light',
    name: '突出一句话',
    energy: 2,
    seconds: 3.6,
    minHoldSec: 1.0,
    sfx: [{ offset: 0.2, kind: 'shimmer' }],
    pitfall: '高光仅给主卡片一次且严禁溢出圆角边框。',
    buildScene: ({ title = '设计手记', subtitle, author, adproof }) => ({
      title, layout: 'adproof',
      // A supplied author alone must never be attached to the sample sentence.
      adproof: { quote: subtitle ?? (author || adproof?.author ? undefined : '把最重要的一句话留在光里。'),
        author: undefined, rating: undefined, metric: undefined, metricLabel: undefined },
    }),
  },

  // 9. Rhythm
  {
    id: 'hook-three-beat-punch',
    category: 'rhythm',
    name: '三秒开场',
    energy: 5,
    seconds: 3.0,
    minHoldSec: 0.6,
    sfx: [{ offset: 0.05, kind: 'bassdrop' }, { offset: 0.8, kind: 'impact' }],
    pitfall: '把大幅度动作留给关键节拍，避免画面连续晃动。',
    buildScene: ({ title = '改一个字，要重剪整支片吗？', subtitle = '拆开文字、配图和动作，让每一层都能单独调整。' }) => ({
      title, layout: 'adhook', transition: 'cut',
      adhook: { kicker: '剪辑提问', badge: '', subtitle, metric: '', metricLabel: '' },
    }),
  },

  // 10. Outro
  {
    id: 'keynote-finale-cta',
    category: 'outro',
    name: '片尾按钮与二维码',
    energy: 5,
    seconds: 3.5,
    minHoldSec: 1.2,
    sfx: [{ offset: 0.0, kind: 'riser' }, { offset: 0.7, kind: 'resolve' }],
    pitfall: '请在手机上确认网址可读，并给观众留出扫码时间。',
    buildScene: ({ title = '开启你的第一支作品', cta = '开始创作', subtitle = '从一句简报开始' }) => ({
      title, layout: 'adcta',
      adcta: { kicker: '下一步', button: cta, subline: subtitle, note: '', url: undefined },
    }),
  },
].map(recipe));

export function listShotRecipes({ category, minEnergy, maxEnergy } = {}) {
  return shotRecipes
    .filter(r => (!category || r.category === category))
    .filter(r => (minEnergy === undefined || r.energy >= Number(minEnergy)))
    .filter(r => (maxEnergy === undefined || r.energy <= Number(maxEnergy)))
    .map(({ buildScene: _b, ...meta }) => meta);
}

export function instantiateShotRecipe(recipeId, params = {}, fps = 30) {
  const recipe = shotRecipes.find(r => r.id === recipeId);
  if (!recipe) return null;
  return {
    recipe: { id: recipe.id, category: recipe.category, name: recipe.name, energy: recipe.energy, minHoldSec: recipe.minHoldSec, pitfall: recipe.pitfall, sfx: recipe.sfx },
    scene: recipe.buildScene(params, fps),
  };
}
