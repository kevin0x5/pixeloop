import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stillAspectPresets } from '../runtime/still-presets.mjs';

// One row is one independent brief, not a seed, crop, phase or reviewer.
const posters = [
  ['潮间带', '自然观察招募', '周六清晨 · 南岸集合', '周日清晨 · 北岸集合', '3:4', 'watercolor', 'woodblock'],
  ['老街印记', '城市版画展', '仓库展厅 · 五月开幕', '仓库展厅 · 六月延展', 'A4', 'woodblock', 'linen'],
  ['夜航观测站', '天文社夜间活动', '预约望远镜', '携带观测手册', '9:16', 'radar', 'cinema35'],
  ['光影之间', '独立影展宽幅封面', '短片竞赛单元', '长片首映单元', '16:9', 'cinema35', 'graphite'],
  ['方寸实验室', '几何设计课招生', '基础构成 · 第一期', '空间构成 · 第二期', '1:1', 'graphite', 'radar'],
  ['茶席小记', '茶会邀请函', '春分品茗', '谷雨品茗', '4:5', 'linen', 'watercolor'],
  ['一粒种子', '儿童植物读物分享卡', '寻找风的方向', '跟着蒲公英出发', '2:1', 'watercolor', 'linen'],
  ['鼓与浪', '码头民乐节', '日落舞台 · 免费入场', '渡口舞台 · 凭票入场', '3:4', 'woodblock', 'cinema35'],
  ['海底测绘', '科学报告会投屏', '浅海地形图谱', '深海声呐图谱', '16:10', 'radar', 'graphite'],
  ['手作日历', '纸艺市集预告', '十二月 · 旧钟楼', '一月 · 新书房', '9:16', 'linen', 'woodblock'],
];
const music = [
  ['开场倒数', '新品揭幕，鼓点利落', 'keynote', 116, 124],
  ['霓虹骑行', '夜骑片尾，电子脉冲', 'cyber', 138, 128],
  ['迁徙', '候鸟纪录片，弦乐展开', 'cinematic', 90, 98],
  ['窗边早餐', '咖啡馆晨间，温暖电钢', 'lofi', 82, 90],
  ['拆信', '极简手作教程，清脆轻巧', 'minimal', 112, 102],
  ['云层之上', '呼吸练习，缓慢漂浮', 'ambient', 76, 66],
  ['丝绒', '首饰橱窗，低调庄重', 'luxury', 86, 78],
  ['校准', '精密仪表演示，机械律动', 'tech', 120, 130],
  ['野餐篮', '夏日家庭短片，明快跳跃', 'upbeat', 118, 126],
  ['决赛前夜', '赛事预告，低音紧张感', 'dramatic', 100, 92],
];
const films = [
  ['晨光灯', '柔和照明，触控调光', '预约体验', '查看色温', 'studio', 'keynote'],
  ['林间探险', '山谷故事，沿溪而上，寻找树屋', '加入旅途', '翻开地图', 'watercolor', 'linen'],
  ['城市骑行年报', '数据回顾，线路：12，站点：36', '下载年报', '浏览路线', 'radar', 'swiss'],
  ['纸飞机课堂', '教程，对折，压出机翼，试飞', '开始练习', '再飞一次', 'paper', 'ink'],
  ['日程工作台', '软件界面，选择日期，创建日程', '立即试用', '打开日历', 'aurora', 'precision'],
  ['齿轮时钟', '机械结构，零件拆解，转动示意', '了解原理', '查看细节', 'blueprint', 'graphite'],
  ['终端入门', '命令行教学，查看目录，输出文件名', '进入课程', '开始实操', 'cyber', 'pixel'],
  ['陶器新展', '手作陶杯，釉色对比，暖白，深蓝', '预约到馆', '查看展期', 'gallery', 'woodblock'],
  ['河岸放映会', '露天电影，日落开场，自带坐垫', '领取入场券', '现场购票', 'cinema35', 'editorial'],
  ['高山滑雪营', '快切，雪道体验，小班教学', '报名冬令营', '查看课表', 'expressive', 'atlas'],
];

export function catalog(smoke) {
  const select = rows => smoke ? rows.slice(0, 1) : rows;
  const image = select(posters).map(([title, purpose, from, to, aspectRatio, ...styles]) => ({
    kind: 'image', title, styles, aspectRatio, ...stillAspectPresets[aspectRatio],
    brief: `${purpose}海报「${title}」，${aspectRatio}，副标题「${from}」。`,
    edit: `副标题改为「${to}」。`, from, to,
  }));
  const audio = select(music).map(([title, purpose, mood, from, to]) => ({
    kind: 'audio', title, mood, duration: smoke ? 3 : 16, sampleRate: smoke ? 24000 : 48000,
    brief: `「${title}」纯音乐，${purpose}，${from} BPM。`, edit: `调整至 ${to} BPM。`, from, to,
  }));
  const video = select(films).map(([title, text, from, to, ...styles]) => ({
    kind: 'video', title, text, styles, duration: smoke ? 4 : 9, fps: smoke ? 12 : 24,
    width: smoke ? 640 : 1280, height: smoke ? 360 : 720,
    brief: `无声短片「${title}」：${text}，片尾「${from}」。`, edit: `片尾改为「${to}」。`, from, to,
  }));
  return [image, audio, video].flatMap(group => group.map((task, i) => {
    const id = `${task.kind}-${String(i + 1).padStart(2, '0')}`;
    const spec = task.kind === 'audio' ? `${task.duration}s · ${task.sampleRate}Hz · 双声道`
      : `${task.width}×${task.height}` + (task.fps ? ` · ${task.duration}s · ${task.fps}fps` : '');
    const prompt = `${task.brief}${task.edit} ${spec}`;
    const briefHash = createHash('sha256').update(prompt).digest('hex');
    return { ...task, id, prompt, briefHash };
  }));
}

export const formats = { image: 'png', audio: 'wav', video: 'mp4' };
export const filename = (task, phase) => `${task.id}.${phase}.${formats[task.kind]}`;

// Called twice in the same fresh worker and workspace. Both passes produce a
// real delivery; the second changes the requested copy/tempo, not just a path.
export async function produce(task, arm, phase, root, output) {
  const { title, width, height, fps, duration } = task;
  const revision = phase === 'hot' ? task.to : task.from;
  const variant = arm === 'candidate' ? 0 : 1;
  if (task.kind === 'audio') {
    const { synthesizeStudioTrack } = await import('../runtime/synth-engine.mjs');
    const seed = Number.parseInt(task.briefHash.slice(0, 8), 16) + variant;
    await synthesizeStudioTrack({ output, mood: task.mood, duration, sampleRate: task.sampleRate,
      bpm: revision, brandName: title, seed, cues: [] });
    return;
  }
  const style = task.styles[variant];
  const timeline = join(root, 'composition.json');
  if (task.kind === 'image') {
    const { buildPoster } = await import('../runtime/poster-studio.mjs');
    const { renderStillImage } = await import('../runtime/composition-image.mjs');
    const poster = buildPoster({ title, subtitle: revision, aspectRatio: task.aspectRatio, style });
    await writeFile(join(root, 'index.html'), poster.html);
    await writeFile(timeline, JSON.stringify({ width, height, duration: 1, fps: 24 }));
    await renderStillImage({ root, output, scale: 1 });
    return;
  }
  const { directFilm } = await import('../runtime/film-director.mjs');
  const { renderComposition } = await import('../runtime/composition-render.mjs');
  const brief = `主角：${title}，${task.text}，片尾：${revision}`;
  const { scenes, brand } = directFilm({ title, brief, style, fps, duration });
  await writeFile(timeline, JSON.stringify({ width, height, fps, duration, scenes, brand }));
  await renderComposition({ root, output, workers: 1, audio: 'silent' });
}
