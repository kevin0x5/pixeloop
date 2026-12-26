import { Invalid } from './domain.mjs';

import { acousticPrograms } from './studio-acoustic.mjs';
import { environments } from './studio-environment.mjs';

const roles={note:'music',bass:'music',kick:'music',snare:'music',hat:'music',
  ...Object.fromEntries(Object.keys(acousticPrograms).map(name=>[name,'music'])),
  ...Object.fromEntries(environments.map(name=>[name,'ambience'])),
  step:'foley',paper:'foley',click:'foley',door:'foley',whoosh:'foley',chime:'foley'};
export const soundEvents=Object.keys(roles);
export const soundRole=kind=>Object.hasOwn(roles,kind)?roles[kind]:undefined;
export const materials=['neutral','wood','metal','paper','glass','cloth','stone'];
export const spaces=['dry','room','hall'];
export const cueKinds=['action','speech','music','visual','transition'];
export const scoreSampleRate=48000;
const cueId=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;
const between=(value,min,max)=>Number.isFinite(value)&&value>=min&&value<=max;
const integer=(value,min,max)=>Number.isInteger(value)&&between(value,min,max);

export function scoreCues(cues,frames){
  if(!Array.isArray(cues)||cues.length>120)throw new Invalid('最多支持 120 个命名声画事件。');
  const seen=new Set();
  return cues.map(item=>{
    const {id,frame,kind='action',label=id,lengthFrames=1}=item??{};
    if(typeof id!=='string'||!cueId.test(id)||seen.has(id)||!integer(frame,0,frames-1)||
        !integer(lengthFrames,1,frames-frame)||!cueKinds.includes(kind)||typeof label!=='string'||!label.trim()||label.length>80)
      throw new Invalid('命名事件须使用唯一编号、片内帧范围和有效类型。');
    seen.add(id);
    return {id,label:label.trim(),kind,frame,lengthFrames};
  });
}

export function normalizeEvent(event,frame,frames,path){
  const {kind,lengthFrames,level=.55,pan=0,pitch=60,speed=1,material='neutral',distance=0,space='dry',occlusion=0}=event??{};
  if(!integer(frame,0,frames-1))
    throw new Invalid(`${path}.frame：起点是 ${frame}，允许 0–${frames-1}。`);
  if(!integer(lengthFrames,1,frames-frame))
    throw new Invalid(`${path}.lengthFrames：从第 ${frame} 帧开始，结束于 ${frame+lengthFrames}，工程上限 ${frames}。此处最多 ${frames-frame} 帧。`);
  for(const [valid,field,hint] of [
    [Object.hasOwn(roles,kind),'kind',soundEvents.join(' / ')],
    [between(level,Number.EPSILON,1),'level','大于 0 且不超过 1'],
    [between(pan,-1,1),'pan','-1 至 1'],
    [integer(pitch,24,96),'pitch','24 至 96 的整数'],
    [between(speed,.25,4),'speed','0.25 至 4'],
    [materials.includes(material),'material',materials.join(' / ')],
    [between(distance,0,1),'distance','0 至 1'],
    [between(occlusion,0,1)&&(!occlusion||roles[kind]==='ambience'),'occlusion','仅环境声可用，0 至 1'],
    [spaces.includes(space),'space',spaces.join(' / ')],
  ]){
    if(!valid)throw new Invalid(`${path}.${field}：允许 ${hint}。`);
  }
  return {kind,role:roles[kind],frame,lengthFrames,level,pan,pitch,speed,material,distance,space,...(occlusion&&{occlusion})};
}

// Keep the original stem samples. Recompute both the playback markers and
// editable offsets so a later cue edit uses the new video clock as well.
export function rescaleScore(score,fps){
  const ratio=fps/score.fps;
  const frames=Math.max(1,Math.round(score.frames*ratio));
  const at=n=>Math.min(frames-1,Math.round(n*ratio));
  const cues=new Map((score.cues??[]).map(c=>[c.id,c.frame]));
  function retime(item){
    const anchor=cues.get(item.cue);
    const start=anchor===undefined?item.frame:anchor+(item.offsetFrames??0);
    const frame=at(start);
    const end=Math.min(frames,Math.round((start+item.lengthFrames)*ratio));
    return {...item,...(anchor===undefined?{frame}:{offsetFrames:frame-at(anchor)}),lengthFrames:Math.max(1,end-frame)};
  }
  const events=score.events.map(event=>{
    if(!Number.isInteger(event.startSample)||!Number.isInteger(event.lengthSamples)||!(score.sampleRate>0)){
      const mapped=retime({...event,cue:undefined});
      return {...event,frame:mapped.frame,lengthFrames:mapped.lengthFrames};
    }
    const frame=Math.min(frames-1,Math.round(event.startSample*fps/score.sampleRate));
    const end=Math.min(frames,Math.round((event.startSample+event.lengthSamples)*fps/score.sampleRate));
    return {...event,frame,lengthFrames:Math.max(1,end-frame)};
  });
  const result={...score,fps,frames,events,cues:(score.cues??[]).map(retime)};
  if(score.authoring){
    const {events=[],patterns=[],actionLinks}=score.authoring;
    result.authoring={...score.authoring,events:events.map(retime),
      patterns:patterns.map(p=>({...p,frame:at(p.frame)}))};
    if(actionLinks)result.authoring.actionLinks=actionLinks.map(link=>({
      ...link,frames:[...new Set(link.frames.map(at))],
    }));
  }
  return result;
}

export function buildScore(duration,score){
  const {fps,seed=0,events=[],patterns=[],cues=[]}=score;
  const frames=Math.round(duration*fps);
  if(!between(duration,1,180)||!integer(fps,1,120)||Math.abs(frames-duration*fps)>1e-7||!integer(seed,0,0xffffffff)||
      !Array.isArray(events)||events.length>1024||!Array.isArray(patterns)||patterns.length>24)
    throw new Invalid('声音设计需要帧对齐的时长、帧率和有效乐谱。');
  const marks=scoreCues(cues,frames);
  const sampleAtFrame=frame=>Math.round(frame*scoreSampleRate/fps);
  const samples=sampleAtFrame(frames);
  const byId=new Map(marks.map(mark=>[mark.id,mark]));
  const authoredEvents=events.map((event,index)=>{
    const path=`events[${index}]`;
    const binding=event?.cue;
    const mark=byId.get(binding);
    const offset=event?.offsetFrames??0;
    if(binding!==undefined){
      if(!mark)throw new Invalid(`${path}.cue：未定义「${binding}」。在 cues 中定义它，或改用 frame。`);
      if(event.frame!==undefined)throw new Invalid(`${path}：cue 和 frame 只能填一个。保留 cue 时删除 frame。`);
      if(!integer(offset,-frames,frames))throw new Invalid(`${path}.offsetFrames：须为 -${frames} 至 ${frames} 的整数。`);
    }else if(event?.offsetFrames!==undefined)throw new Invalid(`${path}.offsetFrames：偏移帧只能与命名事件一起使用。`);
    const resolved=normalizeEvent(event,mark?mark.frame+offset:event?.frame,frames,path);
    const {role,frame,...parameters}=resolved;
    return mark?{...parameters,cue:mark.id,offsetFrames:offset}:{...parameters,frame};
  });
  const requests=authoredEvents.map((event,index)=>{
    const mark=byId.get(event.cue);
    const resolved=normalizeEvent(event,mark?mark.frame+event.offsetFrames:event.frame,frames,`events[${index}]`);
    const startSample=sampleAtFrame(resolved.frame);
    return {...resolved,startSample,lengthSamples:sampleAtFrame(resolved.frame+resolved.lengthFrames)-startSample,
      ...(mark&&{cue:mark.id})};
  });
  for(const [index,pattern] of patterns.entries()){
    const path=`patterns[${index}]`;
    const {frame,tempo,division=4,steps,repeats=1,notes}=pattern??{};
    if(!integer(frame,0,frames-1)||!between(tempo,35,260)||!integer(division,1,16)||!integer(steps,1,256)||
        !integer(repeats,1,64)||!Array.isArray(notes)||!notes.length||requests.length+notes.length*repeats>1024)
      throw new Invalid(`${path}：检查 frame、tempo（35–260）、division（1–16）、steps（1–256）、repeats（1–64）及 notes。`);
    // Quantize each absolute musical boundary once. Frames are preview metadata only.
    const sampleAt=step=>Math.round((frame/fps+step*60/(tempo*division))*scoreSampleRate);
    const frameAt=step=>frame+Math.round(step*fps*60/(tempo*division));
    for(const [noteIndex,note] of notes.entries()){
      if(!integer(note?.step,0,steps-1)||!integer(note?.lengthSteps,1,256)||roles[note?.kind]!=='music')
        throw new Invalid(`${path}.notes[${noteIndex}]：检查 step（0–${steps-1}）、lengthSteps（1–256）及音乐类型。`);
    }
    const endStep=Math.max(...notes.map(note=>note.step+note.lengthSteps));
    const last=(repeats-1)*steps+endStep;
    if(sampleAt(last)>samples){
      const endFrame=Math.max(frames+1,frameAt(last));
      let fits=repeats-1;
      while(fits>0&&sampleAt((fits-1)*steps+endStep)>samples)fits--;
      const hint=fits?`最多完整重复 ${fits} 次，或移动起点、缩短末尾音符`:'连一次完整循环都放不下，请移动起点或缩短音符';
      throw new Invalid(`${path}：结束帧 ${endFrame} 超过工程上限 ${frames}（多 ${endFrame-frames} 帧）。${hint}。`);
    }
    for(let repeat=0;repeat<repeats;repeat++)for(const [noteIndex,note] of notes.entries()){
      const step=repeat*steps+note.step;
      const start=Math.min(frames-1,frameAt(step));
      const lengthFrames=Math.max(1,frameAt(step+note.lengthSteps)-start);
      const startSample=sampleAt(step);
      const lengthSamples=sampleAt(step+note.lengthSteps)-startSample;
      requests.push({...normalizeEvent({...note,lengthFrames},start,frames,`${path}.notes[${noteIndex}] 第 ${repeat+1} 次`),
        startSample,lengthSamples});
    }
  }
  if(!requests.length)throw new Invalid('请至少安排一个声音事件。');
  if(requests.reduce((sum,event)=>sum+event.lengthSamples,0)>scoreSampleRate*180*32)
    throw new Invalid('乐谱总发声时长超过上限，请减少重叠的长音。');
  return {fps,frames,seed,sampleRate:scoreSampleRate,samples,cues:marks,events:requests,
    authoring:{events:authoredEvents,patterns,...(score.actionLinks?.length&&{actionLinks:score.actionLinks})}};
}
