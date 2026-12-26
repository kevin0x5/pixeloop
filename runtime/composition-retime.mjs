import {join} from 'node:path';
import {hash,Invalid} from './domain.mjs';
import {readSoundScore} from './composition-render.mjs';
import {rescaleScore} from './composition-score.mjs';
import {atomic} from './project-files.mjs';

export function inferCanvasFormat(width, height) {
  const shortSide = Math.min(width, height);
  const resolution = shortSide <= 720 ? '720p' : '1080p';
  const ratio = width / height;
  const aspectRatio = Math.abs(ratio - 9 / 16) < 0.05 ? '9:16'
    : Math.abs(ratio - 4 / 5) < 0.05 ? '4:5'
    : '16:9';
  return { aspectRatio, resolution };
}

export function canvasDimensions(aspectRatio, resolution) {
  const small = resolution === '720p';
  const shortSide = small ? 720 : 1080;
  const longSide = small ? 1280 : 1920;
  if (aspectRatio === '9:16') return { width: shortSide, height: longSide };
  if (aspectRatio === '4:5') return { width: shortSide, height: Math.round(shortSide * 5 / 4) };
  return { width: longSide, height: shortSide };
}

export async function retimeSound(raw,film,dir) {
  const replacements=new Map();
  for(const path of new Set([raw.soundScore,...(raw.audio??[]).map(t=>t.actionScore)].filter(Boolean))){
    const score=rescaleScore(await readSoundScore(dir,path,film.fps),raw.fps);
    const target='sound-design/'+hash(score)+'.json';
    await atomic(join(dir,target),score);
    replacements.set(path,target);
  }
  if(raw.soundScore)raw.soundScore=replacements.get(raw.soundScore);
  const total=Math.round(raw.duration*raw.fps);
  const scale=n=>Math.round(n*raw.fps/film.fps);
  const at=n=>Math.min(total-1,scale(n));
  const span=(start,length)=>Math.max(1,Math.min(total,scale(start+length))-at(start));
  if(raw.avCues)raw.avCues=raw.avCues.map(cue=>({...cue,frame:at(cue.frame),
    ...(cue.lengthFrames!==undefined&&{lengthFrames:span(cue.frame,cue.lengthFrames)})}));
  const retimeBound=item=>{
    if(item.cue===undefined)return item;
    const base=film.avCues[item.cue].frame;
    const start=base+(item.offsetFrames??0);
    return {...item,offsetFrames:at(start)-at(base),
      ...(item.lengthFrames!==undefined&&{lengthFrames:span(start,item.lengthFrames)})};
  };
  if(raw.audio)raw.audio=raw.audio.map(track=>{
    const next=retimeBound(track.actionScore?{...track,actionScore:replacements.get(track.actionScore)}:track);
    if(next.duration===undefined)return next;
    const start=next.cue===undefined?next.start??0:(at(film.avCues[next.cue].frame)+next.offsetFrames)/raw.fps;
    return start+next.duration>raw.duration ? {...next,duration:raw.duration-start} : next;
  });
  if(!raw.scenes&&raw.captionChecks?.cues)raw.captionChecks.cues=raw.captionChecks.cues.map(retimeBound);
  if(raw.soundBindings)raw.soundBindings=raw.soundBindings.map(b=>({...b,
    offsetFrames:scale(b.offsetFrames),attackFrames:scale(b.attackFrames),releaseFrames:Math.max(1,scale(b.releaseFrames))}));
}

export function scaleSceneFps(scene, oldFps, newFps, origin, clock) {
  const scale = value => Math.max(0, Math.round(value * newFps / oldFps));
  const frames = clock.to-clock.from;
  const local = frame => frame===0?0:frame===scene.frames?frames:
    Math.max(0,Math.min(frames,scale(origin+frame)-clock.from));
  // Map each shared instant once. Contact ends are inclusive, while the
  // speech clock uses exclusive ends. Keep distinct poses in order.
  const times=new Set([0,scene.frames]);
  for(const cue of scene.cues??[]){
    times.add(cue.startFrame);
    times.add(cue.endFrame);
  }
  for(const obj of scene.objects??[]){
    for(const key of [...(obj.keyframes??[]),...(obj.joint?.tip.keyframes??[])])times.add(key.frame);
    for(const span of [...(obj.holds??[]),...(obj.joint?.supports??[])]){
      times.add(span.from);
      times.add(span.through+1);
    }
  }
  if(times.size>frames+1)throw new Invalid('当前帧率不足以保留镜头内的动作和声音时点，请选择更高帧率。');
  const mapped=new Map();
  let previous=-1;
  for(const t of [...times].sort((a,b)=>a-b)){
    previous=Math.max(previous+1,Math.min(local(t),frames-(times.size-1-mapped.size)));
    mapped.set(t,previous);
  }
  const keys=items=>items.map(k=>({...k,frame:mapped.get(k.frame)}));
  const ranges=items=>items.map(r=>({...r,from:mapped.get(r.from),through:mapped.get(r.through+1)-1}));
  const next = { ...scene, frames };
  if(scene.material){
    next.material={...scene.material};
    if(scene.material.emphasis)next.material.emphasis=scene.material.emphasis.map(local).filter(t=>t<frames);
    if(scene.material.window){
      const [a,b]=scene.material.window.map(local);
      next.material.window=[Math.min(frames-1,a),Math.max(1,b)];
    }
  }
  if (scene.holdFrames) next.holdFrames = Math.min(frames-1,Math.max(1,scale(scene.holdFrames)));
  if (Array.isArray(scene.cues)) {
    next.cues = scene.cues.map((cue,index) => {
      const exact=clock.cues[index];
      const startFrame = exact?Math.max(0,exact.start-clock.from):mapped.get(cue.startFrame);
      const endFrame = exact?Math.min(frames,exact.end-clock.from):mapped.get(cue.endFrame);
      if(endFrame<=startFrame)throw new Invalid('当前帧率下有字幕无法放入镜头，请选择更高帧率。');
      return { ...cue, startFrame, endFrame };
    });
  }
  if (scene.detail) {
    const minSpan = Math.max(3, Math.ceil(newFps * 0.8));
    const startFrame = Math.min(frames - minSpan, local(scene.detail.startFrame));
    const endFrame = Math.min(frames, Math.max(startFrame + minSpan, local(scene.detail.endFrame)));
    next.detail = { ...scene.detail, startFrame, endFrame };
  }
  if (scene.entry) {
    next.entry = {
      ...(scene.entry.intervalFrames !== undefined && { intervalFrames: Math.max(1, scale(scene.entry.intervalFrames)) }),
      ...(scene.entry.enterFrames !== undefined && { enterFrames: Math.max(1, scale(scene.entry.enterFrames)) }),
    };
  }
  if (scene.excerpt?.holdFrames) {
    next.excerpt = { ...scene.excerpt, holdFrames: Math.min(frames - 1, Math.max(1, scale(scene.excerpt.holdFrames))) };
  }
  if (scene.chart?.transitionFrames) {
    next.chart = { ...scene.chart, transitionFrames: Math.min(frames - 1, Math.max(1, scale(scene.chart.transitionFrames))) };
  }
  if (Array.isArray(scene.objects)) {
    next.objects = scene.objects.map(obj => ({
      ...obj,
      // cue is a line index. Its timing comes from the retimed cue above.
      ...(obj.keyframes && {keyframes:keys(obj.keyframes)}),
      ...(obj.holds && {holds:ranges(obj.holds)}),
      ...(obj.joint && {joint:{...obj.joint,
        ...(obj.joint.supports&&{supports:ranges(obj.joint.supports)}),
        tip:{...obj.joint.tip,...(obj.joint.tip.keyframes&&{keyframes:keys(obj.joint.tip.keyframes)})},
      }}),
    }));
  }
  return next;
}
