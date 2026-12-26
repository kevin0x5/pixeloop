import { createHash } from 'node:crypto';
import { getTemplate } from './templates.mjs';

export const PALETTES = Object.freeze({
  dusk: ['#171830', '#AD9DFF', '#F9F5EC'],
  tide: ['#132F3D', '#65E2BF', '#F1F6EE'],
  ember: ['#302336', '#FFA478', '#FFF2E8'],
  cobalt: ['#172756', '#83C0FF', '#FAF6EC'],
});
export const MOTIFS = ['orbit', 'bars', 'signal', 'grid'];
export const RESOLUTIONS = Object.freeze({'432p':[768,432],'720p':[1280,720],'1080p':[1920,1080]});
const STYLES = ['classic','minimal-product'];
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
export const isId = value => typeof value === 'string' && /^[0-9a-f-]{36}$/.test(value);

export function reflectionKey(category,lesson){
  if(typeof lesson!=='string')return null;
  const normalized=lesson.normalize('NFKC').trim().replace(/\s+/gu,' ').replace(/[。.!！]+$/u,'');
  return normalized?hash([category,normalized]):null;
}

export class Invalid extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function str(value, label, max, min = 1) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)) {
    throw new Invalid(`${label}须为 ${min}–${max} 字。`);
  }
  return value.trim();
}

function int(value, lo, hi, label) {
  if (!Number.isInteger(value) || value < lo || value > hi) throw new Invalid(`${label}须在 ${lo}–${hi} 范围内。`);
  return value;
}

export function normalizeInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Invalid('需要一个有效的工程。');
  const duration = int(input.duration, 4, 60, '时长');
  const fps = int(input.fps, 12, 60, '帧率');
  const shotCount = int(input.shotCount, 2, Math.min(8, duration), '镜头数量');
  if (!Object.hasOwn(PALETTES, input.palette)) throw new Invalid('不支持此配色。');
  const value = {
    title: str(input.title, '片名', 80),
    brief: str(input.brief, '创作简报', 2400, 5),
    duration,
    fps,
    shotCount,
    palette: input.palette,
    soundtrack: ['none', 'pulse', 'upload'].includes(input.soundtrack) ? input.soundtrack : 'pulse',
    language: input.language === 'en' ? 'en' : 'zh',
  };
  if(input.creativeNotes!==undefined){
    const notes=input.creativeNotes;
    if(!Array.isArray(notes)||notes.length>8)throw new Invalid('最多选择八条创作偏好。');
    if(notes.length)value.creativeNotes=notes.map(note=>{
      if(!note||!['user','project'].includes(note.scope))throw new Invalid('创作偏好范围无效。');
      return {id:str(note.id,'偏好编号',160),text:str(note.text,'创作偏好',400),scope:note.scope};
    });
  }
  if(input.trackSource!==undefined){
    const track=input.trackSource;
    if(!track||value.soundtrack!=='upload'||!['A','B'].includes(track.version)||
       !['karaoke','myVoice','aiRef'].includes(track.role)||!/^[a-f0-9]{64}$/.test(track.sha256))
      throw new Invalid('所选配乐的版本信息无效。');
    value.trackSource={workId:str(track.workId,'音乐作品编号',120),version:track.version,role:track.role,
      title:str(track.title,'音乐作品名',160),sha256:track.sha256};
  }
  if(input.reviewStoryboard===true) value.reviewStoryboard=true;
  if(input.direction!==undefined){
    value.direction=str(input.direction,'修订要求',600);
    if(typeof input.shotId!=='string'||!/^shot-0[1-8]$/.test(input.shotId)) throw new Invalid('请选择要修改的镜头。');
    value.shotId=input.shotId;
  }
  if (value.soundtrack === 'upload') {
    if (!isId(input.audioId)) throw new Invalid('请先上传配乐。');
    value.audioId = input.audioId;
  }
  if (input.edits !== undefined) value.edits = normalizeEdits(input.edits, shotCount);
  if (input.resolution !== undefined) {
    if (!Object.hasOwn(RESOLUTIONS,input.resolution)) throw new Invalid('不支持此输出分辨率。');
    value.resolution=input.resolution;
  }
  if(input.styleId!==undefined){
    if(!STYLES.includes(input.styleId)) throw new Invalid('不支持此视觉风格。');
    value.styleId=input.styleId;
  }
  if (input.templateId !== undefined) {
    const template=getTemplate(input.templateId,input.templateVersion);
    if(!template) throw new Invalid('模板或版本不可用。');
    if(shotCount!==template.beats.length) throw new Invalid('镜头数须符合模板的分镜结构。');
    if(template.audioRequired && value.soundtrack==='none') throw new Invalid('音乐短片需要选用配乐。');
    value.templateId=template.id;
    value.templateVersion=template.version;
    if(template.closingLabel){
      value.closingLine=str(input.closingLine,template.closingLabel,70);
    }
    if(template.fields){
      const fields=input.templateFields;
      if(!fields || typeof fields!=='object' || Array.isArray(fields)) throw new Invalid('请填写模板的专用内容。');
      if(Object.keys(fields).some(key=>!template.fields.some(field=>field.key===key)))
        throw new Invalid('模板包含未知字段。');
      value.templateFields=Object.fromEntries(template.fields.map(field=>{
        const submitted=str(fields[field.key],field.label,field.max);
        if(field.kind==='metric' && (!/\p{N}/u.test(submitted) || !/[^\p{N}\s.,+−–-]/u.test(submitted)))
          throw new Invalid('请输入数字与单位，例如 128 次。');
        return [field.key,submitted];
      }));
    }
    for(const lock of templateLocks(value,template)){
      const edit=value.edits?.[lock.index]?.[lock.key];
      if(edit!==undefined && edit!==lock.value)
        throw new Invalid(lock.index===shotCount-1?'片尾文案须保留已确认的原文。':'模板文案须保留已确认的原文。');
    }
  }
  return value;
}

function normalizeEdits(edits, count) {
  if (!Array.isArray(edits) || edits.length !== count) throw new Invalid('镜头编辑列表与镜头数量不符。');
  return edits.map((shot, index) => {
    if (!shot || typeof shot !== 'object') throw new Invalid(`镜头 ${index + 1} 内容无效。`);
    const next = {};
    if (shot.title !== undefined) next.title = str(shot.title, '镜头标题', 38);
    if (shot.detail !== undefined) next.detail = str(shot.detail, '镜头说明', 70);
    if (shot.motif !== undefined) {
      if (!MOTIFS.includes(shot.motif)) throw new Invalid('不支持此图形。');
      next.motif = shot.motif;
    }
    return next;
  });
}

function templateLocks(input,template){
  const locks=(template.fields??[]).filter(field=>field.shot!==undefined).map(field=>({
    index:field.shot,key:'detail',value:input.templateFields[field.key],
  }));
  if(input.closingLine) locks.push({index:input.shotCount-1,key:'detail',value:input.closingLine});
  if(template.layout==='title'){
    const title=str(input.title,'品牌名称',38);
    locks.push({index:1,key:'title',value:title},{index:input.shotCount-1,key:'title',value:title});
  }
  return locks;
}

export function storyboard(input, proposal) {
  if (!Array.isArray(proposal?.shots) || proposal.shots.length !== input.shotCount) {
    throw new Invalid(`计划必须提交 ${input.shotCount} 个镜头。`);
  }
  const template=getTemplate(input.templateId,input.templateVersion);
  const locks=template?templateLocks(input,template):[];
  const weights = template?.beats.map(beat=>beat.weight) ??
    proposal.shots.map(shot => Number.isInteger(shot?.seconds) && shot.seconds > 0 ? shot.seconds : 1);
  const allocated = allocateSeconds(input.duration, weights);
  let start = 0;
  const shots = proposal.shots.map((modelShot, index) => {
    const approvedEdit = input.edits?.[index] ?? {};
    const beat=template?.beats[index];
    const content=Object.fromEntries(locks.filter(lock=>lock.index===index).map(lock=>[lock.key,lock.value]));
    const shot = {
      id: `shot-${String(index + 1).padStart(2, '0')}`,
      start,
      end: start + allocated[index],
      title: str(content.title ?? approvedEdit.title ?? modelShot.title, '镜头标题', 38),
      detail: str(content.detail ?? approvedEdit.detail ?? modelShot.detail, '镜头说明', 70),
      intent: str(modelShot.intent, '镜头意图', 150),
      motif: approvedEdit.motif ?? beat?.motif ?? modelShot.motif,
    };
    if(beat) shot.beat={name:beat.name,criterion:beat.criterion};
    if(Object.keys(content).length) shot.locked=Object.keys(content);
    if (!MOTIFS.includes(shot.motif)) throw new Invalid('计划使用了未知图形。');
    start = shot.end;
    return shot;
  });
  const plan={title:input.title,intent:str(proposal.intent, '全片意图', 180),shots};
  if(template) plan.template={id:template.id,version:template.version,name:template.name,review:template.review};
  return plan;
}

export function reviseStoryboard(input, prior) {
  if (!input.edits || prior.shots.length !== input.shotCount) throw new Invalid('修订工程的镜头数量不一致。');
  return { ...prior, shots:prior.shots.map((shot,index)=>({ ...shot, ...input.edits[index] })) };
}

export function reviseShot(prior,replacement,shotId) {
  const change=replacement.shots.find(s=>s.id===shotId);
  if(!change || !prior.shots.some(s=>s.id===shotId)) throw new Invalid('找不到要修订的镜头。');
  return {...prior,shots:prior.shots.map(shot=>shot.id===shotId?
    {...change,start:shot.start,end:shot.end}:shot)};
}

export function templateChecks(input, project) {
  const template=getTemplate(input.templateId,input.templateVersion);
  if (!template) return [];
  const failures=[];
  if(project.shots.length!==template.beats.length ||
     template.beats.some((beat,index)=>project.shots[index]?.beat?.name!==beat.name))
    failures.push({id:'template_beat_order',frame:0});
  for(const lock of templateLocks(input,template)){
    if(project.shots[lock.index]?.[lock.key]!==lock.value)
      failures.push({id:lock.index===input.shotCount-1?'template_locked_close':'template_locked_text',
        frame:(project.shots[lock.index]?.start??0)*input.fps,key:lock.key});
  }
  if (template.audioRequired && project.soundtrack==='none')
    failures.push({id:'template_audio_required',frame:0});
  return failures;
}

function allocateSeconds(duration, weights) {
  const count = weights.length;
  const remaining = duration - count;
  const sum = weights.reduce((a, b) => a + b, 0);
  const scaled = weights.map(w => w * remaining / sum);
  const values = scaled.map(v => 1 + Math.floor(v));
  const left = duration - values.reduce((a, b) => a + b, 0);
  const order = weights.map((_, i) => i).sort((a, b) => (scaled[b] % 1 - scaled[a] % 1) || a - b);
  for (let i = 0; i < left; i++) values[order[i]]++;
  return values;
}

export function sliceCandidate(value, second) {
  if (!value || typeof value !== 'object') throw new Invalid('逐秒候选为空。');
  return {
    second,
    caption: str(value.caption, '字幕', 34, 0),
    emphasis: int(value.emphasis, 20, 80, '运动强度'),
    offset: int(value.offset, -44, 44, '图形偏移'),
  };
}

export function draftSlices(shot) {
  return Array.from({ length: shot.end - shot.start }, (_, i) => ({
    second: shot.start + i, caption: '', emphasis: 45, offset: 0,
  }));
}

export function manifest(input, plan, accepted = {}) {
  const template=getTemplate(input.templateId,input.templateVersion);
  return {
    schema: 1, fps: input.fps, duration: input.duration, palette: PALETTES[input.palette],
    title: input.title, soundtrack: input.soundtrack,
    ...(input.resolution?{resolution:input.resolution}:{}),
    ...(input.styleId?{styleId:input.styleId}:{}),
    ...(template?.layout?{templateVisual:{layout:template.layout,fields:input.templateFields??{},locale:input.language}}:{}),
    shots: plan.shots.map(s => ({ ...s, slices: accepted[s.id] ?? draftSlices(s) })),
  };
}

const captionKey = caption => caption.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');

export function duplicateCaptions(project) {
  const seen=new Map();
  const duplicates=[];
  for(const shot of project.shots) for(const slice of shot.slices){
    const key=captionKey(slice.caption);
    if(!key) continue;
    const first=seen.get(key);
    if(first===undefined) seen.set(key,slice.second);
    else duplicates.push({id:'duplicate_caption',second:slice.second,first,frame:slice.second*project.fps});
  }
  return duplicates;
}

// A quarter-second dissolve reads only the graphics region of the previous shot's last frame.
export const dissolveFrames = fps => Math.ceil(fps/4);

// The host authorizes one change in the structured timeline. The visual range may cross its seam.
export function sliceImpact(baseline, candidate, shotId, second) {
  const masked=project=>({
    ...project,
    shots:project.shots.map(shot=>shot.id!==shotId?shot:{
      ...shot,slices:shot.slices.map(slice=>slice.second===second?{second}:slice),
    }),
  });
  if (hash(masked(baseline))!==hash(masked(candidate)))
    throw new Invalid('逐秒候选改变了范围外的镜头或保持项。',422);
  return dependents(baseline,candidate);
}

export function dependents(previous, next) {
  if (previous.duration !== next.duration || previous.fps !== next.fps ||
      (previous.resolution??'432p') !== (next.resolution??'432p') ||
      (previous.styleId??'classic') !== (next.styleId??'classic') ||
      JSON.stringify(previous.templateVisual??null)!==JSON.stringify(next.templateVisual??null) ||
      JSON.stringify(previous.palette) !== JSON.stringify(next.palette) ||
      previous.soundtrack !== next.soundtrack) return [[0, next.duration * next.fps]];
  const fps = next.fps;
  const old = new Map(previous.shots.map(shot => [shot.id, shot]));
  const spans = [];
  for (const [index,shot] of next.shots.entries()) {
    const before = old.get(shot.id);
    const nextShot=next.shots[index+1];
    const addDissolve=()=>{
      if (nextShot) spans.push([nextShot.start*fps, nextShot.start*fps+dissolveFrames(fps)]);
    };
    if (!before || before.start!==shot.start || before.end!==shot.end) return [[0,next.duration*fps]];
    if (['title','detail','motif'].some(k => before[k] !== shot[k])) {
      spans.push([Math.min(shot.start,before?.start ?? shot.start)*fps, Math.max(shot.end,before?.end ?? shot.end)*fps]);
      if(before.motif!==shot.motif) addDissolve();
      continue;
    }
    const slices = new Map(before.slices.map(s => [s.second,s]));
    for (const slice of shot.slices) {
      const prior = slices.get(slice.second);
      if (!prior || JSON.stringify(prior) !== JSON.stringify(slice)) {
        const drawsMotion = !prior || prior.emphasis !== slice.emphasis || prior.offset !== slice.offset;
        spans.push([Math.max(shot.start, slice.second - Number(drawsMotion)) * fps, (slice.second + 1) * fps]);
        if (drawsMotion && slice.second===shot.end-1) addDissolve();
      }
    }
  }
  if (old.size !== next.shots.length) return [[0, next.duration * fps]];
  return mergeRanges(spans);
}

export function mergeRanges(spans) {
  const merged = [];
  for (const span of spans.sort((a,b)=>a[0]-b[0])) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1],span[1]);
    else merged.push([...span]);
  }
  return merged;
}
