import { explainShort } from './short-explainer.mjs';
import { shortDirectionFor } from './short-direction.mjs';
import {readingSchedule} from './reading-layout.mjs';
import { readingFrames } from './composition-captions.mjs';
import { presentationShots } from './presentation.mjs';
import { clauses, briefStructure, statedValue } from './brief-structure.mjs';
import { directFlow, storyFlow } from './story-flow.mjs';
import { continuousShots, followContinuousSound } from './continuous-direction.mjs';
import { hash, Invalid } from './domain.mjs';
import { styles } from './scene-catalog.mjs';
import { instantiateShotRecipe } from './shot-recipes.mjs';
import { tempoRequest } from './studio-music-brief.mjs';
import { soundDirection } from './studio-intent.mjs';
import { demoSounds } from './studio-demo.mjs';
import { motionCueFrame, synthMoods } from './synth-engine.mjs';
import { timeNewScenes } from './composition-scenes.mjs';

// Local, deterministic editorial decisions. No generated performance figures,
// endorsements, URL, narration or source assets are implied by a brief.
const clean = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
const clip = (value, limit) => {
  const chars = Array.from(clean(value));
  return chars.length > limit ? chars.slice(0, limit - 1).join('') + '…' : chars.join('');
};
const palettes = [
  [/水彩|绘本|watercolou?r/i, 'watercolor', 'lofi'],
  [/木刻|版画|浮世绘|woodblock/i, 'woodblock', 'cinematic'],
  [/雷达|遥感|radar/i, 'radar', 'tech'],
  [/胶片|纪实|35mm|cinema/i, 'cinema35', 'cinematic'],
  [/奢华|黑金|珠宝|luxury/i, 'luxury', 'luxury'],
  [/纸张|拼贴|paper/i, 'paper', 'lofi'],
  [/墨线|白板|ink\b/i, 'ink', 'minimal'],
  [/蓝图|工程|blueprint/i, 'blueprint', 'tech'],
  [/霓虹|赛博|极客|cyber/i, 'cyber', 'cyber'],
  [/极光|aurora/i, 'aurora', 'ambient'],
  [/编辑|杂志|editorial/i, 'editorial', 'minimal'],
  [/发布会|keynote/i, 'keynote', 'keynote'],
];
const moods = { gallery: 'ambient', linen: 'lofi', graphite: 'minimal', swiss: 'minimal',
  expressive: 'upbeat', precision: 'tech', pixel: 'cyber', atlas: 'cinematic' };

// Preserve a short condition and its result as one readable beat. Work only
// with adjacent, approved copy so a removed instruction can never return.
function pairStoryBeats(parts, points, limit) {
  const pairs = new Map();
  for (let i = 0; i + 2 < parts.length; i += 2) {
    const lead = parts[i], comma = parts[i + 1], action = parts[i + 2];
    if (!/^[,，]$/u.test(comma) || !action || lead.length + action.length > 2 * limit || /[:：=]/u.test(lead + action)) continue;
    const chinese = /^(?:一旦|如果|只要|每当).+|^.+(?:的时候|之后|之前|时)$/u.test(lead) &&
      !/(?:小时|计时|用时|耗时|限时|延时|课时|工时|准时|同时|随时)$/u.test(lead);
    if (!chinese && !/^(?:when|once|as soon as|if|until|before|after)\s+\S/iu.test(lead)) continue;
    const line = lead + (comma === ',' ? ', ' : comma) + action;
    if ([...line].length <= limit) pairs.set(lead, { action, line });
  }
  const beats = [];
  for (let i = 0; i < points.length; i++) {
    const pair = pairs.get(points[i]);
    if (pair && points[i + 1] === pair.action) {
      beats.push(pair.line);
      i++;
    } else beats.push(points[i]);
  }
  return beats;
}

// Give English sentences the same boundaries as Chinese ones before looking
// for a closing line or extracting brand and metric fields. Keep the original
// brief for verbatim code, timing and motion requests.
function editorialText(raw) {
  return raw.replace(/```[\s\S]*?```|"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|\b(?:Mr|Mrs|Ms|Dr|Prof|[a-zA-Z](?:\.[a-zA-Z])+)\.|(?<!\.)\.(?=\s|$)|\?(?=\s+\S)/gu,
    token => token === '.' ? '\n' : token === '?' ? '?\n' : token);
}

function interpret({ title, raw, brandName, style, aspectRatio }, { body, closing: ending }) {
  // A prompt asking for social proof is a direction, not a source. Keep it
  // out of titles, cards and CTAs, including the bilingual gallery examples.
  const socialProof = /证言|口碑背书|(?:五|5)\s*星(?:级)?(?:真实)?(?:好评|评价|口碑)|(?:客户|用户)好评|social proof|testimonials?|5[- ]star reviews?/iu;
  const short=explainShort(raw);
  const prose=short?body.replace(/([?？])(?=[^\s])/gu,'$1\n'):body;
  const parts = clauses(prose.replace(/```[\s\S]*?```/gu, '')).map(clean);
  const chunks = parts.filter((part, i) => i % 2 === 0 && !soundDirection(part))
    .filter(s => s && !/^(?:(?:画面中?|全片|镜头中?|片头|片尾)?(?:不要|禁止|避免|请勿|不使用|不需要|不做|无须)|只拍连续动作|无(?:字幕|文字|标题)$)/u.test(s))
    .filter(s => !/^(?:no|without|avoid)\s+(?:subtitles?|captions?|voice[- ]?over|on-screen text)$/iu.test(s))
    .filter(s => !socialProof.test(s));
  const ad = /电商|广告|竖屏转化片|vertical conversion ad|e-commerce/iu.test(`${title ?? ''} ${raw}`);
  const prompt = `${clean(title)} ${chunks.join(' ')}`;
  const selected = Object.hasOwn(styles, style) ? style :
    Object.keys(styles).find(key => styles[key].label === style) ??
    palettes.find(([pattern]) => pattern.test(prompt))?.[1] ?? 'studio';
  const mood = palettes.find(([, key]) => key === selected)?.[2] ?? moods[selected] ?? 'keynote';
  const portrait = aspectRatio === '9:16' || aspectRatio === '4:5';
  const slow = /慢镜|慢节奏|沉静|舒缓|留白|slow\b/i.test(prompt);
  const quick = !slow && /快切|快节奏|卡点|高能|快闪|黄金三秒|3-second metric hook|fast[- ]?paced/i.test(prompt);
  const pace = quick ? 'punchy' : slow || synthMoods[mood].bpm < 100 ? 'measured' :
    ['cyber', 'upbeat'].includes(mood) ? 'punchy' : 'steady';
  const bpm = quick ? Math.max(126, synthMoods[mood].bpm) : slow ? Math.min(88, synthMoods[mood].bpm) : synthMoods[mood].bpm;
  const copy = chunks.join('\n');
  const name = clip(clean(brandName) || copy.match(/(?:品牌名?|brand)\s*[:：=]\s*([^\n，,。；;]+)/iu)?.[1], 35);
  const focus = copy.match(/(?:主角|主推|主体|产品名?|hero|\bproduct(?: name)?)\s*[:：=是]\s*([^\n，,。；;]+)/iu)?.[1];
  const cta = ending && !socialProof.test(ending) ? ending : chunks.find(line => /^(?:CTA|行动号召|结尾|片尾|立即|现在就|欢迎|马上|预约|了解更多|试用|报名|下载)/iu.test(line))
    ?.replace(/^(?:CTA|行动号召|结尾|片尾)\s*[:：]?\s*/iu, '');
  const points = [...new Set(chunks
    .filter(s=>!short||!/^(?:(?:发(?:布)?(?:到|上)?|给|为|面向)?(?:微信)?(?:抖音|视频号))?(?:(?:做|拍|制作|生成)?(?:个|一条|一支)?)?\s*(?:\d+\s*秒(?:钟)?(?:的)?)?(?:科普|讲解)?(?:短视频|短片|动画)?$/u.test(s))
    .filter(s=>!/^(?:(?:给|为).{1,48}(?:制作|设计|拍摄|生成|做一).{0,26}(?:开场|片头|动画|宣传片|短片|视频)|(?:标题|字体|文案|画面|镜头|转场|配乐|字幕|背景|剪辑)(?:请|需要|尽量|要|用|保持|不要|更|采用|使用).{0,32})$/u.test(s))
    .filter(s => !/^(?:a )?(?:vertical|horizontal) (?:ad|video|film)$/iu.test(s))
    // A production request may be the only place the subject is named.
    .map(s => s.replace(/^(?:please )?(?:make|create|produce|design|generate)\b.*?\b(?:video|animation|trailer|intro|promo|film)(?: (?:about|for|featuring) (.+)| with .{0,40}\bmusic)?$/iu, '$1'))
    .filter(s => !/^(?:风格|画幅|时长|CTA|行动号召|结尾|片尾|主角|主体|品牌名?|产品名?|brand|hero|product(?: name)?|style|duration|aspect ratio|fps)\s*[:：=是]/iu.test(s))
    .filter(s => !/^(?:科普|产品|知识|教学|讲解|演示|教程|宣传|示意|流程|广告|手绘|动画|数据回顾|软件界面)(?:类|小)?(?:视频|短片|动画|片)?$/u.test(s))
    .filter(s => !ad || !/钩子|锚点|收口|安全区|竖屏转化片|vertical conversion ad|price anchor reveal|metric hook|urgent CTA/iu.test(s))
    .map(s => s.replace(/^(?:重点展示|重点介绍|突出|先展示|再展示|展示|强调|讲解|介绍|卖点)\s*[:：]?\s*/u, ''))
    .filter(s => s && s !== cta && (s !== title || /流程|步骤|→/u.test(raw)) && s !== focus && !/^(?:请|帮我|制作|生成|做一个|做一支|拍一支|一支|一部|用.{1,8}风格|快节奏|慢节奏|快切|横屏|竖屏|\d+秒)/u.test(s)))];
  // Gallery names and directions describe the shoot, not the product. When
  // source facts are absent, offer neutral browsing prompts instead of claims.
  if (ad && !points.length) points.push('看外观', '看细节', '了解规格');
  const displayTitle = /黄金三秒|竖屏转化片|hook ad/iu.test(clean(title)) ? '' : clean(title);
  const hero = clip(clean(focus) || displayTitle || name || (ad ? '新品预览' : points[0]) || '未命名作品', portrait ? 16 : 24);
  const facts = points.map(statedValue).filter(Boolean);
  const topic = /3d|三维|爆炸图|拆解|机械|零件|硬件|结构展示/iu.test(prompt) ? 'structure' :
    /代码|终端|命令行|编程|\b(api|cli|code|sdk)\b/iu.test(prompt) || raw.includes('```') ? 'developer' :
    facts.length >= 2 || /数据|指标|报表|趋势|增长|统计|data\b/iu.test(prompt) ? 'data' :
    /教程|步骤|流程|原理|课程|教学|科普|workflow|tutorial/iu.test(prompt) ? 'explain' :
    /软件|界面|交互|点击|操作|工作台|\b(app|ui|saas)\b/iu.test(prompt) ? 'interface' :
    /故事|旅行|自然|风景|绘本|探险|山谷|海洋|星空|story/iu.test(prompt) ? 'story' : 'brand';
  const beats = topic === 'brand' || topic === 'story' ? pairStoryBeats(parts, points, portrait ? 25 : 42) : points;
  return { raw, short, hero, name, points: beats, facts, cta: clip(cta || (ad ? '查看详情' : ''), 32), style: selected, mood, pace, bpm, topic, portrait };
}

// The local draft can demonstrate a supplied comparison without inventing
// missing quantities. Use a shared zero baseline and preserve the final claim.
function questionChart(d,fps){
  if(!d.short||d.cta||d.name||d.duration<6||d.duration>30||
    /不要|不需要|不使用|不用|不加|禁止|纯文字|纯画面|实拍|无字|广告|without|do not|text.only/iu.test(d.raw))return;
  const [question,...body]=d.points;
  if(!question||question.length>32||!/[?？]$/u.test(question)||body.length<2)return;
  const conclusion=statedValue(body.at(-1))?undefined:body.pop();
  if(conclusion&&(conclusion.length>40||/[?？]|[:：]/u.test(conclusion)))return;
  if(body.length<2||body.length>4||body.length!==d.facts.length)return;
  const values=[];
  let unit;
  for(const line of body){
    const row=statedValue(line);
    if(!row||row.label.length>12||values.some(v=>v.label===row.label))return;
    const tokens=row.value.match(/^([\d,.]+)\s*([\p{L}°/µ²³%％]*)$/u);
    if(!tokens||unit!==undefined&&unit!==tokens[2])return;
    unit=tokens[2];
    const value=Number(tokens[1].replaceAll(',',''));
    if(!Number.isFinite(value)||value<0||value>1e9||String(value)!==tokens[1].replaceAll(',',''))return;
    values.push({label:row.label,value});
  }
  if(!values.some(v=>v.value>0))return;
  // Keep the measured objects on screen while the answer is read.
  const minimum=Math.ceil(fps*(1.5+.6*values.length));
  const setupMin=Math.max(Math.ceil(1.5*fps),readingFrames(question,fps));
  const finishMin=conclusion?Math.max(Math.ceil(fps*1.65),readingFrames(conclusion,fps)):0;
  const extra=d.totalFrames-setupMin-finishMin-minimum;
  if(extra<0)return;
  const setup=setupMin+Math.min(Math.round(extra*.17),Math.round(fps*.65));
  const finish=finishMin+(conclusion?Math.min(Math.round(extra*.32),Math.round(fps*1.55)):0);
  const shots=[{role:'opening',action:'提出问题',energy:3,until:setup,
    scene:{layout:values.length===2?'compare':'title',title:question,motion:'hold',
      lines:values.length===2?values.map(v=>v.label):[]}},
    {role:conclusion?'reveal':'closing',action:'同一刻度对照原始数据',energy:3,until:d.totalFrames-finish,
      scene:{layout:'chart',title:question,values,chart:{unit,study:conclusion?'answer':'values'},motion:'stagger'}}];
  if(conclusion)shots.push({role:'closing',action:'用原文回答',energy:2,
    scene:{layout:'title',title:conclusion,motion:'hold'}});
  return shots;
}

function storyboard(d, count, fps) {
  const { hero, name, portrait, pace, topic, points, facts, raw, style } = d;
  const compact = text => clip(text, portrait ? 14 : 21);
  const point = i => clip(points[i], portrait ? 25 : 42);
  const label = name || hero;
  const cue = topic==='brand'&&count>2&&points.length===1?'':points[0]===hero?point(1):point(0);
  const card = (key, params) => instantiateShotRecipe(key, params, fps).scene;
  const shots = [];
  const relief=topic==='brand'&&['studio','keynote','precision','swiss','editorial','luxury','gallery','linen','graphite','aurora'].includes(style)
    && !/纯文字|仅文字|只用文字|不要|无图|无字|禁止|text[- ]only|without |no (?:image|art|graphic)/iu.test(raw);
  const add = (role, action, energy, scene) => {
    if(['title','wordmark','list','poster'].includes(scene.layout)){
      // A heading repeated as its own bullet is never a second fact.
      scene.lines=(scene.lines??[]).filter(text=>text!==scene.title&&text!==name);
      if(scene.layout==='list'&&!scene.lines.length){
        scene.layout='title';scene.motion='push';delete scene.entry;
      }
      if(relief&&['title','wordmark','list'].includes(scene.layout))
        scene.relief=role==='closing'?'sign':role==='single'||role==='opening'?'lead':'detail';
    }
    shots.push({role,action,energy,scene});
  };
  const opening = pace === 'punchy' && count > 1
    ? card('hook-three-beat-punch', { title: hero, kicker: name || '序章', subtitle: cue === name ? '' : cue })
    : card('hero-single-focus', { title: hero, subtitle: cue === name ? '' : cue });
  add(count === 1 ? 'single' : 'opening', '聚焦主角', pace === 'punchy' ? 4 : 2, opening);
  if (count === 1) return shots;

  const features = points.length > 1 ? points : [hero, ...points.filter(p => p !== hero)];
  const flow = (steps = features) => card('morph-continuity-cut', {
    title: hero, direction: portrait ? 'vertical' : 'horizontal',
    nodes: (steps.length > 1 ? steps : [hero, '观察', '拆解', '回顾']).slice(0, 8).map(p => clip(p, portrait ? 12 : 10)),
  });
  const detail = (i, text) => {
    const heading = compact(text || hero);
    if (i === 0 && topic === 'structure') {
      return card('exploded-3d-showcase', { title: hero, subtitle: point(1) || '几何结构示意', kicker: '切面示意 · 非产品模型' });
    }
    if (i === 0 && topic === 'developer') {
      const supplied = raw.match(/```[^\n]*\n([\s\S]+?)```/u)?.[1]?.trim();
      if (supplied && supplied.length <= 2400) return card('code-spotlight-walkthrough', {
        title: hero, source: supplied, highlights: [1], filename: '简报中的代码',
      });
      const source = `const subject = ${JSON.stringify(clip(hero, 14))};\nconst fps = ${fps};\nconst frames = Math.round(${d.duration} * fps);`;
      return card('code-spotlight-walkthrough', { title: hero, source, filename: '分镜示例 · timing.mjs' });
    }
    if (i === 1 && topic === 'developer') return card('terminal-live-command', {
      title: '本片帧数', command: `node -p "Math.round(${d.duration} * ${fps})"`, output: [String(d.totalFrames)],
    });
    if (i === 0 && topic === 'data') return card('infographic-metric-wall', {
      title: hero, kicker: facts.length ? '简报数据' : '关注维度',
      items: facts.length ? facts.slice(0, 4) : features.slice(0, 3).map((s, j) => ({ label: clip(s, 12), value: `0${j+1}`, sub: '主题序号' })),
    });
    if (i === 0 && topic === 'interface') return card('screencast-auto-zoom', {
      title: hero, subtitle: '界面示意', badge: '交互示意', kicker: label,
      steps: [{ at: .45, x: .25, y: .5, zoom: 1.08, callout: '定位' },
        { at: 1.6, x: .5, y: .5, zoom: 1.42, click: true, callout: point(1) || '选择画幅' },
        { at: 3.1, x: .5, y: .5, zoom: 1, callout: '全景' }],
    });
    if (i === 0 && topic === 'explain'&&points.length>1) return flow(points);
    if (topic === 'story' && i % 3 === 0) return {
      layout: 'parallax25d', motion: 'hold', title: heading,
      parallax25d: { world: /星|宇宙|太空/u.test(raw) ? 'cosmos' : /城市|霓虹/u.test(raw) ? 'cyber' : /展览|画廊/u.test(raw) ? 'gallery' : 'alpine',
        kicker: label, subtitle: point(i + 2) },
    };
    const start = Math.floor(i * features.length / (count - 2));
    const batch = features.slice(start, Math.floor((i + 1) * features.length / (count - 2)));
    if (topic === 'explain' && i > 0 && batch.length >= 2) return flow(batch);
    if (batch.length >= 2 && /对[照比]|前后|区别|比较|vs\b/iu.test(raw)) {
      return card('compare-duel-statement', { title: hero, lines: batch.slice(0, 2).map(compact) });
    }
    if (batch.length >= 2) return card('card-deal-cascade', { title: hero, lines: batch.slice(0, 4).map(p=>clip(p,portrait?30:48)) });
    if (batch.length && batch[0] !== hero && (i % 2 || topic === 'story'))
      return { layout: 'title', title: label, lines: [clip(batch[0], portrait ? 42 : 72)], motion: 'reveal' };
    const headline = compact(batch[0] || heading);
    return { layout: i % 2 ? 'title' : 'poster', title: headline, motion: pace === 'measured' ? 'hold' : 'slide',
      lines: headline === hero ? [] : [hero] };
  };
  for (let i = 0; i < count - 2; i++) {
    const scene = detail(i, point(i + 1) || point(i));
    const action = { model3d: '环绕展开', code: '高亮关键行', terminal: '呈现输出', infographic: '对齐指标',
      flow: '串联步骤', screencast: '推近并点击', compare: '对照要点', parallax25d: '拉开景深', list: '逐项落定' }[scene.layout] ?? '停顿强调';
    add(i === 0 ? 'reveal' : i === count - 3 ? 'recap' : 'detail', action, i % 2 ? 2 : pace === 'measured' ? 3 : 4, scene);
  }
  const tag = name && name !== hero ? hero : topic==='brand'&&count>2&&points.length===1?'':point(points.length-1);
  const ending = d.cta ? card('keynote-finale-cta', { title: hero, cta: d.cta, kicker: name || '下一步', subtitle: point(points.length - 1) }) :
    name && count > 2 && pace !== 'measured' ? card('logo-kinetic-reveal', {
      title: name, subtitle: hero === name ? tag : hero, archetype: /cyber|precision|blueprint/.test(style) ? 'prism' : 'orbit',
    }) : card('wordmark-ink-stamp', { title: label, subtitle: tag });
  add('closing', d.cta ? '明确下一步' : '回到主角', 2, ending);
  return shots;
}

// Reserve a full second per shot, then distribute the remainder by cumulative
// weight. The final boundary is exact even at fractional durations and odd fps.
function schedule(d, shots, fps, section='') {
  const study=shots[1]?.scene.chart?.study;
  const process=shots.length===3&&shots[1].scene.flow;
  const weights = shots.map(({ role, energy, scene }) =>
    (process&&scene.flow ? 1.32+.34*process.nodes.length : 1) *
    (role === 'closing' ? 1.06 : role === 'opening' ? .94 : 1) *
    (['code', 'model3d', 'flow', 'infographic', 'screencast'].includes(scene.layout) ? 1.35 : 1) *
    (1 + (3 - energy) * .08));
  const reading=readingSchedule(shots,weights,d.totalFrames,fps);
  const sum = weights.reduce((a, b) => a + b, 0);
  const extra = d.totalFrames - shots.length * fps;
  const prefix = hash([d.hero, d.name, d.raw, d.style, d.portrait, d.totalFrames, fps,...(section?[section]:[])]).slice(0, 12);
  const events = [], scenes = [], plan = [];
  let weight = 0, start = 0;
  for (const [index, { scene, role, action, energy }] of shots.entries()) {
    weight += weights[index];
    const sequence=scene.continuous;
    let end = reading?.ends[index]??shots[index].until??(sequence ? Math.round(d.totalFrames*sequence.to) : (index + 1) * fps + Math.round(extra * weight / sum));
    // Move only nearby cuts, using absolute musical time so rounding cannot
    // drift across a long edit. Never shorten a continuous action to fit a beat.
    if(!shots[index].until&&!sequence&&d.withMusic&&d.pace==='punchy'&&index+1<shots.length){
      const beat=fps*60/d.bpm;
      const accent=Math.round(Math.round(end/beat)*beat);
      const half=Math.round(Math.round(2*end/beat)*beat/2);
      const limit=Math.round(fps*.11);
      const nearest=[accent,half].find(frame=>Math.abs(frame-end)<=limit&&
        frame>=start+fps&&frame<=d.totalFrames-(shots.length-index-1)*fps&&
        (!reading||(frame>=end||frame-start>=reading.demand[index])&&
          (frame<=end||reading.ends[index+1]-frame>=reading.demand[index+1])));
      if(nearest!==undefined)end=nearest;
    }
    const frames = end - start;
    const target = Math.ceil(fps * (role === 'closing' ? 1.2 : d.pace === 'measured' ? 1.15 : .7));
    const readingHold=reading?Math.min(Math.floor(frames*.42),Math.floor(reading.demand[index]*.38)):0;
    const holdFrames = sequence ? (sequence.to===1 ? Math.ceil(fps*.28) : 0) : Math.min(frames - Math.ceil(fps * .75), Math.max(target, readingHold, scene.holdFrames ?? 0));
    const span = frames - holdFrames;
    const previous = scenes.at(-1);
    const transition = study || sequence || !index ? 'cut' : role === 'closing' || d.pace === 'measured' ? 'blend' :
      index <= 3 && previous.transition !== 'morph' && scene.title === previous.title ? 'morph' :
        d.pace === 'punchy' || energy >= 4 ? 'cut' : 'blend';
    const id = `film-${prefix}-${index + 1}`;
    Object.assign(scene, { id, frames, holdFrames, transition });
    const [timed]=timeNewScenes([scene],fps,[],d.pace);
    if(timed.cadence)scene.cadence=timed.cadence;
    if (scene.motion === 'stagger') {
      // Reveal one quantity at a time. Sound, image and review use the same landings.
      const n=scene.values?.length??0;
      scene.entry = study
        ? {intervalFrames:Math.max(1,Math.floor(span*.48/(n-1))),enterFrames:Math.max(1,Math.floor(span*.30))}
        : {intervalFrames:Math.max(1,Math.floor(span*.16)),enterFrames:Math.max(1,Math.floor(span*.23))};
    }
    if (scene.screencast) for (const step of scene.screencast.steps)
      step.at = Math.round(step.at * span / 3.8) / fps;
    const sound = [];
    const emit = (local, kind, semantic, level, anchor) => {
      const aligned=motionCueFrame(scene,anchor);
      const frame = start + Math.min(span,frames-1,Math.max(0,aligned??Math.round(local)));
      events.push({ sceneId: id, frame, at: frame / fps, kind, semantic, level,
        ...(aligned!==undefined&&{motionAnchor:anchor}) });
      sound.push(kind);
    };
    const quiet = d.pace === 'measured';
    if (sequence) {
      const {from,to}=sequence;
      for (const [t,kind,semantic,level,spatial] of shots[index].sounds) {
        emit((span-(holdFrames?0:1))*(t-from)/(to-from),kind,semantic,level);
        Object.assign(events.at(-1),{phase:t},spatial);
        if(kind==='pour')events.at(-1).untilPhase=t<.2?.461:.712;
      }
    } else if (!previous) emit(.05 * fps, quiet ? 'shimmer' : 'impact', 'hero', quiet ? .18 : .35,'peak');
    else if (role === 'closing') emit(0, 'riser', 'return', .18);
    else emit(0, transition === 'cut' ? 'tick' : 'whoosh', 'handoff', quiet ? .12 : .22);
    if (scene.screencast || scene.layout === 'chart') {
      for (const cue of demoSounds(scene, start, fps)) {
        events.push({ ...cue, sceneId: id });
        sound.push(cue.kind);
      }
    } else if (scene.entry) {
      scene.lines.forEach((_, j) => emit(scene.entry.enterFrames + j * scene.entry.intervalFrames, 'tick', 'item', .24));
    } else if (scene.model3d) emit(span / 1.45, 'impact', 'explode', .32);
    else if (scene.terminal) emit(.38 * span, 'click', 'output', .3);
    else if (scene.code) emit(.45 * span, 'tick', 'highlight', .26);
    else if (scene.flow) {
      const n=scene.flow.nodes.length;
      for(let j=1;j<n;j++)emit(1+(.11+.78*j/(n-1))*(span-2),j===n-1?'chime':'tick','item',.17);
    }
    else if (scene.infographic) emit(.65 * span, 'pop', 'reveal', .26);
    if (!sequence && (role === 'closing' || role === 'single')) emit(.65 * span, 'resolve', 'resolve', .28,'end');
    const focus = (sequence?.presentation&&action) || scene.screencast?.steps.find(s => s.click)?.callout ||
      scene.flow?.nodes.at(-1)?.label || scene.lines?.[0] || scene.title;
    const incoming = !previous ? `建立主角：${d.hero}` : role === 'closing' ? `从「${plan.at(-1).focus}」回到「${d.hero}」` :
      transition === 'morph' ? `承接标题「${scene.title}」，${action}` : `由「${plan.at(-1).focus}」转向「${focus}」`;
    plan.push({ sceneId: id, role, subject: d.hero, focus, action, energy, layout: scene.layout, incoming,
      startFrame: start, endFrame: end, frames, holdFrames, holdStartFrame: end - holdFrames, transition,
      previousSceneId: previous?.id ?? null, nextSceneId: null, outgoing: d.cta || `落定「${d.name || d.hero}」`, sound });
    if (previous) Object.assign(plan[index - 1], { nextSceneId: id, outgoing: incoming });
    scenes.push(scene);
    start = end;
  }
  if(scenes[0]?.continuous){
    const timed=scenes.map((s,i)=>({...s,startFrame:plan[i].startFrame}));
    return {scenes,shots:plan,events:events.map(e=>followContinuousSound(e,timed,fps))};
  }
  return { scenes, shots: plan, events };
}

// A conclusion is appended to the performance. The original graph keeps
// a normalized clock of its own, including the last merge and its sound.
function joinCuts(d,fps,main,tail){
  if(Array.isArray(tail)&&!tail.length)return main;
  const offset=main.shots.at(-1).endFrame;
  const end=Array.isArray(tail)?schedule({...d,totalFrames:d.totalFrames-offset},tail,fps,'closing'):tail;
  const shots=main.shots.concat(end.shots.map(shot=>({...shot,startFrame:shot.startFrame+offset,
    endFrame:shot.endFrame+offset,holdStartFrame:shot.holdStartFrame+offset})));
  for(const [i,shot] of shots.entries()){
    shot.role=i===0?'opening':i===shots.length-1?'closing':shot.role==='opening'||shot.role==='closing'||shot.role==='single'?'detail':shot.role;
    shot.previousSceneId=shots[i-1]?.sceneId??null;
    shot.nextSceneId=shots[i+1]?.sceneId??null;
    if(i&&i>=main.shots.length){
      shot.incoming=shots[i-1].focus;
      shots[i-1].outgoing=shot.focus;
    }
  }
  return {...main,scenes:main.scenes.concat(end.scenes),shots,
    events:main.events.concat(end.events.map(e=>({...e,frame:e.frame+offset,at:(e.frame+offset)/fps})))};
}

function appendix(d,structure,flow){
  const finish=['results','documents'].includes(flow?.story?.art)?flow.story.art:null;
  const tail=[];
  if(flow&&structure.facts.length){
    for(let i=0;i<structure.facts.length;i+=4){
      const items=structure.facts.slice(i,i+4);
      tail.push({role:'detail',energy:2,action:items.map(x=>x.label+' '+x.value).join(' · '),
        scene:{layout:'list',title:d.hero,lines:items.map(x=>x.label+'  '+x.value),motion:'stagger'}});
    }
  }
  if(d.cta)tail.push({role:'closing',action:d.cta,energy:2,
    scene:{layout:'adcta',motion:'hold',title:d.name||d.hero,adcta:{...(finish&&{finish}),kicker:'',button:d.cta,subline:'',note:''}}});
  return tail;
}

export function directFilm({ title, brief, brandName, duration = 15, fps = 30, style, aspectRatio = '16:9', mood, bpm, withMusic=true } = {}) {
  if (!Number.isFinite(duration) || duration < 1 || duration > 180 || !Number.isInteger(fps) || fps < 12 || fps > 120)
    throw new Invalid('导演计划需要 1–180 秒的片长和 12–120 的整数帧率。');
  const totalFrames = Math.round(duration * fps);
  const raw = String(brief ?? '');
  const structure = briefStructure(editorialText(raw));
  const d = { ...interpret({ title, raw, brandName, style, aspectRatio }, structure), totalFrames, duration,aspectRatio,withMusic };
  const tempo=bpm??(withMusic?tempoRequest(brief).bpm:undefined);
  if(tempo!==undefined)d.bpm=tempo;
  const seconds = (d.pace === 'measured' ? 5.2 : d.pace === 'punchy' ? 3 : 4) * (d.portrait ? .94 : 1);
  const minimum = duration < 4 ? 1 : duration < 7 ? 2 : 3;
  // Sparse material should breathe rather than repeat the same list for
  // dozens of cuts. Long briefs can expand up to the native 60-shot limit.
  const count = duration < 4 ? 1 : Math.min(60, 5 + d.points.length, Math.max(minimum, Math.round(duration / seconds)));
  // Build the explanation, evidence and conclusion on separate clocks.
  let flow=d.topic!=='structure'&&d.raw.length<=600&&storyFlow(structure.body);
  const tail=appendix(d,structure,flow);
  const reserved=Math.round(fps*tail.length*Math.min(d.duration*.28,2.8));
  const mainFrames=totalFrames-reserved;
  const hasRoom=mainFrames>=fps*2&&reserved>=tail.length*fps&&tail.length<12;
  let evidence;
  if(flow&&structure.changes.length){
    const minAction=Math.ceil(fps*Math.max(2,flow.nodes.length*.7));
    const allotted=Math.min(mainFrames-minAction,Math.floor(mainFrames*.52),Math.round(fps*(1.6+structure.changes.length*2)));
    const measure={...d,totalFrames:allotted,duration:allotted/fps};
    const rows=hasRoom&&allotted>0&&
      presentationShots(measure,{...structure,rest:[],facts:[]});
    if(rows)evidence=schedule(measure,rows,fps,'measures');
    else flow=null;
  }
  const remaining=mainFrames-(evidence?.shots.at(-1).endFrame??0);
  const performance=hasRoom?{...d,totalFrames:remaining,duration:remaining/fps}:d;
  const presentation=hasRoom&&!flow&&presentationShots(performance,structure);
  const directed=presentation||continuousShots(d);
  if(presentation)d.topic=directed[0].scene.continuous.motif==='records'?'interface':'data';
  const motif=presentation?.[0]?.scene.continuous.motif;
  if(motif&&tail.at(-1)?.scene.adcta)tail.at(-1).scene.adcta.finish=motif;
  if(!style&&d.style==='studio'&&(motif||['results','documents'].includes(flow?.story?.art))){
    d.mood=motif==='records'?'lofi':motif==='metrics'?'minimal':'tech';
    d.bpm=synthMoods[d.mood].bpm;
  }
  if(['transfer','rigid'].includes(directed?.[0].scene.continuous.motif))d.topic='explain';
  if(directed&&!presentation&&!style&&d.style==='studio'){
    const motif=directed[0].scene.continuous.motif;
    [d.style,d.mood]=['transfer','rigid'].includes(motif)?['graphite','minimal']:motif==='pour'?['linen','lofi']:motif==='spectrum'?['graphite','ambient']:['precision','tech'];
    d.bpm=synthMoods[d.mood].bpm;
  }
  if(mood&&mood!==d.mood&&Object.hasOwn(synthMoods,mood)){
    d.mood=mood;
    d.bpm=synthMoods[mood].bpm;
  }
  // Visual palettes may suggest a tempo. The user's clock wins for both
  // the picture cut and its score, including the split presentation path.
  if(tempo!==undefined)d.bpm=tempo;
  performance.bpm=d.bpm;
  let cut;
  if(presentation){
    cut=joinCuts(d,fps,schedule(performance,presentation,fps),tail);
  }else if(flow&&!directed&&(hasRoom||!tail.length)){
    d.topic='explain';
    const main=directFlow(performance,flow,fps);
    cut=joinCuts(d,fps,evidence?joinCuts(d,fps,main,evidence):main,tail);
  }else cut=schedule(d,directed??questionChart(d,fps)??storyboard(d,count,fps),fps);
  const {scenes,shots,events,keyPicture}=cut;
  const brand = { name: d.name, style: d.style };
  const shortFilm=shortDirectionFor({requirements:brief,format:{fps,duration,width:d.portrait?9:16,height:d.portrait?16:9}});
  return { scenes, brand, plan: {
    ...(shortFilm&&{shortFilm}),hero: d.hero, topic: d.topic, style: d.style, aspectRatio, fps, totalFrames, duration: totalFrames / fps,
    pace: d.pace, mood: d.mood, bpm: d.bpm, shots, events, ...(keyPicture && {keyPicture}),
  } };
}
