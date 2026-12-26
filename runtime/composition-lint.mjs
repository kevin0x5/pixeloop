import {captionTiming} from './composition-captions.mjs';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { projectPath } from './composition-files.mjs';

const isFile = path => stat(path).then(info => info.isFile(), () => false);

// Director Variety & Pacing Audit: millisecond preflight check flagging monotonous layouts,
// repeated transitions, and flat shot durations before rendering begins.
export function auditSceneVariety(scenes = [], fps = 30) {
  const issues = [];
  if (!Array.isArray(scenes) || scenes.length < 2) {
    return { score: 100, uniqueLayouts: scenes?.length ?? 0, issues };
  }
  // Slices of a continuous demonstration share a performance. Count
  // contiguous progress ranges as a single shot for composition variety.
  const grouped=[];
  for(const shot of scenes){
    const previous=grouped.at(-1),a=previous?.continuous,b=shot?.continuous;
    if(a&&b&&previous.layout==='continuous'&&shot.layout==='continuous'&&a.motif===b.motif&&
       a.to===b.from&&a.transfer?.count===b.transfer?.count&&a.transfer?.shape===b.transfer?.shape&&
       a.transfer?.arrangement===b.transfer?.arrangement&&a.transfer?.direction===b.transfer?.direction&&a.material===b.material&&JSON.stringify(a.steps)===JSON.stringify(b.steps)&&a.example===b.example&&Number.isFinite(b.from)&&shot.transition==='cut'){
      grouped[grouped.length-1]={...previous,frames:previous.frames+shot.frames,continuous:{...a,to:b.to}};
    }else grouped.push(shot);
  }
  scenes=grouped;
  if(scenes.length===1)return {score:100,uniqueLayouts:1,issues};
  const layoutsUsed = scenes.map(s => s?.layout ?? 'title');
  const uniqueLayouts = new Set(layoutsUsed).size;
  let penalty = 0;

  let streakLayout = 1;
  for (let i = 1; i < scenes.length; i++) {
    if (layoutsUsed[i] === layoutsUsed[i - 1]) {
      streakLayout++;
      if (streakLayout === 2) {
        penalty += 10;
        issues.push({
          rule: 'consecutive-same-layout',
          sceneId: scenes[i].id ?? `scene-${i + 1}`,
          message: `相邻镜头连续使用相同布局「${layoutsUsed[i]}」，易造成视觉审美疲劳。`,
          fix: '建议交替穿插对比/图表/信息图/3D/演示等不同构图以拉出视觉节奏起伏。',
        });
      }
    } else streakLayout = 1;
  }

  if (scenes.length >= 4 && uniqueLayouts < 2) {
    penalty += 18;
    issues.push({
      rule: 'low-layout-diversity',
      sceneId: scenes[0].id ?? 'scene-1',
      message: `全片 ${scenes.length} 个镜头仅使用了 ${uniqueLayouts} 种布局，整体节奏偏单调。`,
      fix: '建议至少搭配 2–3 种差异化布局（如 title → infographic → chart → screencast）。',
    });
  }

  let sameTrans = 1;
  for (let i = 2; i < scenes.length; i++) {
    const tPrev = scenes[i - 1]?.transition ?? 'blend';
    const tCur = scenes[i]?.transition ?? 'blend';
    if (tCur === tPrev) {
      sameTrans++;
      if (sameTrans === 3) {
        penalty += 8;
        issues.push({
          rule: 'monotone-transitions',
          sceneId: scenes[i].id ?? `scene-${i + 1}`,
          message: `连续 ${sameTrans} 次转场均使用「${tCur}」，镜头衔接缺少变化。`,
          fix: '可交替使用 cut / blend / wipe / morph / zoom 区分叙事停顿与情绪递进。',
        });
      }
    } else sameTrans = 1;
  }

  for (const s of scenes) {
    const sec = (Number(s?.frames) || 0) / Math.max(1, Number(fps) || 30);
    if (sec > 7.5 && (s?.motion ?? 'hold') === 'hold' && ['title', 'list', 'compare'].includes(s?.layout)) {
      penalty += 8;
      issues.push({
        rule: 'long-static-hold',
        sceneId: s.id ?? 'scene',
        message: `静态镜头「${s.id ?? s.title}」持续 ${sec.toFixed(1)}s 且无动态演进，观众注意力易流失。`,
        fix: '建议拆分为两个短镜，或改用 stagger / infographic / screencast 等递进动画。',
      });
    }
  }

  // Cinema Rhythm & Pacing Guards (opening >= 2.5s, finale hold >= 2.5s, full-screen slam/zoom <= 3)
  const firstSec = (Number(scenes[0]?.frames) || 0) / Math.max(1, Number(fps) || 30);
  if (firstSec > 0 && firstSec < 2.2) {
    penalty += 6;
    issues.push({
      rule: 'rushed-opening-arc',
      sceneId: scenes[0]?.id ?? 'scene-1',
      message: `开场镜头仅 ${firstSec.toFixed(1)}s，单主角开场动作与品牌落定难以充分呼吸。`,
      fix: '建议将开场延长至 3.0s 左右，并保留至少 1.0s 的稳态停留。',
    });
  }
  const lastScene = scenes.at(-1);
  const lastSec = (Number(lastScene?.frames) || 0) / Math.max(1, Number(fps) || 30);
  if (lastSec > 0 && lastSec < 2.2 && ['adcta', 'wordmark', 'logoreveal', 'title'].includes(lastScene?.layout)) {
    penalty += 6;
    issues.push({
      rule: 'short-finale-hold',
      sceneId: lastScene?.id ?? 'finale',
      message: `收尾品牌/行动号召镜头仅 ${lastSec.toFixed(1)}s，观众来不及看清收口文案或网址。`,
      fix: '建议将收尾镜头延长至 ≥ 3.0s，确保落定后有 ≥ 1.0s 静止呼吸。',
    });
  }
  const slamCount = scenes.filter(s => ['zoom', 'wipe'].includes(s?.transition)).length;
  if (slamCount > 3) {
    penalty += 8;
    issues.push({
      rule: 'excessive-fullscreen-impacts',
      sceneId: scenes[0]?.id ?? 'scene-1',
      message: `全片使用了 ${slamCount} 次强幅全画幅转场（zoom/wipe），易造成画面晃动疲劳。`,
      fix: '建议全片全画幅重击转场控制在 ≤ 3 处，其余改用干净 cut 或柔和 blend。',
    });
  }

  return { score: Math.max(0, 100 - penalty), uniqueLayouts, issues };
}

export async function lintComposition(root) {
  const errors = [];
  const warnings = [];
  const performanceHints = [];

  const push = (bucket, rule, file, message, fix) => bucket.push({ rule, file, message, fix });

  let raw;
  try {
    raw = JSON.parse(await readFile(join(root, 'composition.json'), 'utf8'));
  } catch (error) {
    push(errors, 'invalid-composition-json', 'composition.json',
      `composition.json 无法读取或不是合法 JSON：${error.message}`, '修复 composition.json 语法。');
    return { ok: false, errors, warnings, performanceHints };
  }

  const { width, height, fps, duration, audio = [], scenes, captionChecks } = raw;
  if (![width, height, fps].every(Number.isInteger) || width < 2 || height < 2 || width > 4096 || height > 4096 ||
      width % 2 || height % 2 || fps < 1 || fps > 120 || !Number.isFinite(duration) || duration < 1 || duration > 180) {
    push(errors, 'invalid-timeline', 'composition.json',
      '时间线宽高须为 2–4096 的偶数，fps 为 1–120，时长为 1–180 秒。', '调整 width/height/fps/duration。');
  } else if (Math.abs(duration * fps - Math.round(duration * fps)) > 1e-7) {
    push(errors, 'non-integer-frames', 'composition.json',
      `时长 ${duration}s × ${fps}fps 不是整数帧。`, '调整 duration 使其对应整数帧。');
  }

  if(Number.isInteger(fps)&&fps>0){
    let cursor=0;
    for(const s of Array.isArray(scenes)?scenes:[]){
      if(!Number.isInteger(s?.frames))continue;
      const cues=Array.isArray(s.cues)&&s.cues.length?s.cues:[{text:s.caption,startFrame:0,endFrame:s.frames}];
      const visible=cues.filter(c=>typeof c?.text==='string'&&Number.isFinite(c.startFrame)&&Number.isFinite(c.endFrame));
      const busy=captionTiming(visible.map(c=>({text:c.text,start:(cursor+c.startFrame)/fps,end:(cursor+c.endFrame)/fps})))[0];
      if(busy)push(warnings,'reading-time','composition.json',busy.from.toFixed(2)+' 秒 · '+busy.observation,
        s.captionsOnly?'保留原时码，减少同步的标签和运镜。':'精简这句字幕，或给这个镜头多留一点时间。');
      cursor+=s.frames;
    }
  }

  for (const track of Array.isArray(audio) ? audio : []) {
    if (!track?.src) {
      push(errors, 'missing-audio-src', 'composition.json', '存在缺少 src 的音轨条目。', '填写有效的相对音频路径。');
      continue;
    }
    try {
      const key = projectPath(track.src);
      if (!await isFile(join(root, key))) {
        push(errors, 'missing-asset', 'composition.json', `找不到音轨文件：${key}`, '重新导入该音频素材或修正路径。');
      }
    } catch {
      push(errors, 'invalid-asset-path', 'composition.json', `非法音频路径：${track.src}`, '使用工程目录内的相对路径。');
    }
  }

  if (Array.isArray(scenes)) {
    const ids = new Set();
    for (const scene of scenes) {
      if (!scene?.id) continue;
      if (ids.has(scene.id)) push(errors, 'duplicate-scene-id', 'composition.json', `镜头 ID 重复：${scene.id}`, '为每个镜头指定唯一 ID。');
      ids.add(scene.id);
      for (const assetField of ['asset', 'voice']) {
        if (typeof scene[assetField] === 'string' && scene[assetField]) {
          try {
            const key = projectPath(scene[assetField]);
            if (!await isFile(join(root, key))) {
              push(errors, 'missing-asset', 'composition.json', `镜头「${scene.id}」找不到素材：${key}`, '导入缺失素材或更新镜头引用。');
            }
          } catch {
            push(errors, 'invalid-asset-path', 'composition.json', `镜头「${scene.id}」素材路径非法。`, '改用工程相对路径。');
          }
        }
      }
    }
    const variety = auditSceneVariety(scenes, fps);
    for (const v of variety.issues) {
      push(warnings, v.rule, 'composition.json', v.message, v.fix);
    }
    return { ok: errors.length === 0, errors, warnings, performanceHints, variety, mode: 'scenes' };
  }

  // Custom HTML composition static audit
  let html;
  try {
    html = await readFile(join(root, 'index.html'), 'utf8');
  } catch {
    push(errors, 'missing-index-html', 'index.html', '缺少入口文件 index.html。', '保存包含 window.pixeloopFrame(seconds) 的 index.html。');
    return { ok: false, errors, warnings, performanceHints, mode: 'html' };
  }

  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi)].map(m => m[1]).join('\n');
  const cssAnimation = /@keyframes\b|\banimation(?:-name)?\s*:/i.test(html);
  const timerDriven = /\b(?:setInterval|setTimeout|requestAnimationFrame)\s*\(/.test(scripts);
  const seekableAnimation = raw.frameMode !== 'replay' && !timerDriven &&
    (cssAnimation || /(?:\.animate\s*\(|\bnew\s+Animation\b|\b(?:gsap|lottie|__timelines)\b)/.test(scripts));
  if (!/\bpixeloopFrame\b/.test(html) && !seekableAnimation) {
    push(errors, 'missing-pixeloop-frame', 'index.html',
      '未检测到帧绘制函数或可寻帧的网页动画。', '定义 window.pixeloopFrame(seconds)，或使用可按时刻寻帧的 CSS / Web Animations。');
  }

  if (captionChecks?.cues?.length && !/data-pixeloop-caption/.test(html)) {
    push(warnings, 'missing-caption-marker', 'index.html',
      'composition.json 声明了 captionChecks，但 index.html 未见 data-pixeloop-caption 标记。',
      '为字幕容器添加 data-pixeloop-caption 属性，确保导出自动校验字形与时序。');
  }

  // Detect duplicate static DOM id="..."
  const domIds = new Map();
  for (const match of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) {
    const id = match[1];
    domIds.set(id, (domIds.get(id) ?? 0) + 1);
  }
  const dupIds = [...domIds.entries()].filter(([, n]) => n > 1).map(([id]) => id);
  if (dupIds.length) {
    push(errors, 'duplicate-dom-id', 'index.html',
      `存在重复 DOM id：${dupIds.slice(0, 6).join(', ')}`, '改用唯一 id，防止跨镜头动画互相覆盖。');
  }

  // Non-deterministic CSS animations / transitions (breaks frame seeking!)
  if (cssAnimation) {
    push(warnings, 'css-keyframes-nondeterministic', 'index.html',
      '检测到 CSS @keyframes / animation，按帧跳转渲染时状态可能与实时播放不一致。',
      '改用 window.pixeloopFrame(t) 配合 window.pixeloopKit.spring/interpolate 驱动样式。');
  }
  if (/\btransition(?:-property|-duration)?\s*:/i.test(html)) {
    push(warnings, 'css-transition-nondeterministic', 'index.html',
      '检测到 CSS transition，直接跳帧时无法还原过渡中间态。',
      '移除 CSS transition，改为按当前 seconds 计算精确插值。');
  }

  // Non-deterministic JS APIs
  if (/\b(?:Math\.random|Date\.now|new\s+Date|performance\.now)\s*\(/.test(scripts) && raw.frameMode !== 'replay') {
    push(warnings, 'nondeterministic-js', 'index.html',
      '脚本中调用了 Math.random/Date.now/performance.now，可能导致多次渲染同一帧结果不一致。',
      '改用基于 seconds 的确定性函数，或在模拟场景中设置 frameMode: "replay" + window.pixeloopReset()。');
  }
  if (/getContext\s*\(\s*['"]webgl2?['"]/.test(scripts) && /\brequestAnimationFrame\s*\(/.test(scripts)) {
    push(warnings, 'webgl-raf-loop', 'index.html',
      'WebGL 场景中检测到 requestAnimationFrame 自循环，跳帧截静图或并行渲染时可能出现帧时序漂移。',
      '请改用 window.pixeloopKit.threeD.shaderStage(...) 并在 window.pixeloopFrame(seconds) 内同步调用 render(seconds)。');
  }
  if (timerDriven) {
    push(warnings, 'timer-driven-animation', 'index.html',
      '脚本中使用了定时器/rAF 驱动状态，离线导出按帧截图时不会按真实时钟触发。',
      '把状态计算移入 window.pixeloopFrame(seconds) 内按传入时间直接求值。');
  }

  // Performance anti-patterns (major Chrome frame-capture slowdowns!)
  if (/\bbackdrop-filter\s*:/i.test(html)) {
    push(performanceHints, 'expensive-backdrop-filter', 'index.html',
      '检测到 backdrop-filter，在 Headless Chrome 1080p 逐帧渲染时可能使耗时增加 2–3 倍。',
      '若非必要可用半透明纯色/渐变叠加替代，或仅用于小面积局部卡片。');
  }
  const bigBlur = [...html.matchAll(/blur\(\s*(\d+(?:\.\d+)?)px\s*\)/gi)].find(m => Number(m[1]) >= 24);
  if (bigBlur) {
    push(performanceHints, 'expensive-large-blur', 'index.html',
      `检测到较大半径的高斯模糊 blur(${bigBlur[1]}px)，会显著拖慢软件光栅化与预览帧率。`,
      '可用径向渐变模拟背景柔光，减少预览时的计算量。');
  }
  if (/<img\b[^>]*src\s*=\s*["']https?:\/\//i.test(html) || /<script\b[^>]*src\s*=\s*["']https?:\/\//i.test(html)) {
    push(errors, 'external-network-resource', 'index.html',
      '检测到外链 HTTP/HTTPS 资源，Pixeloop 离线沙箱渲染会拦截外网请求导致资源丢失。',
      '通过 pixeloop_import_media 导入本地素材，或使用内置 window.pixeloopKit。');
  }

  return { ok: errors.length === 0, errors, warnings, performanceHints, mode: 'html' };
}
