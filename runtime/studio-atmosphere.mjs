import { open } from 'node:fs/promises';
import { hash, Invalid } from './domain.mjs';
import { normalizeEvent } from './composition-score.mjs';
import { interval, resolvePassages } from './studio-passages.mjs';
import { header } from './studio-pcm.mjs';

// Plan a continuous location across editorial cuts. Explicit scene ambience
// replaces the default, and an empty list creates a hard boundary for silence.
export function planAtmosphere({scenes,frames,fps},defaults=[],rate=48000,rests=[]) {
  if(!Array.isArray(defaults) || defaults.length>8) throw new Invalid('无效的环境声安排。');
  const items=scenes.length ? scenes : [{frames,startFrame:0}];
  const boundaries=new Set([0,frames]);
  const toFrames=span=>span.map(s=>Math.max(0,Math.min(frames,Math.round(s*fps))));
  const layersByTime=defaults.map(layer=>{
    const [from,to]=toFrames(interval(layer??{},frames/fps));
    boundaries.add(from);boundaries.add(to);
    const skip=layer?.except ? resolvePassages(layer.except,frames/fps).ambience.map(toFrames) : [];
    for(const [start,stop] of skip){boundaries.add(start);boundaries.add(stop);}
    return {layer,from,to,skip};
  });
  const silent=rests.map(span=>{
    const pair=toFrames(span);
    pair.forEach(n=>boundaries.add(n));
    return pair;
  });
  const edges=[...boundaries].sort((a,b)=>a-b);
  const list=items.flatMap(scene=>{
    const start=scene.startFrame,end=start+scene.frames;
    const points=[start,...edges.filter(n=>n>start&&n<end),end];
    return points.slice(1).map((stop,i)=>({startFrame:points[i],frames:stop-points[i],ambience:scene.ambience}));
  });
  const clips=[], active=new Map();
  for(const scene of list){
    const t=scene.startFrame;
    if(silent.some(([a,b])=>a<=t&&t<b))continue;
    const request=scene.ambience ?? layersByTime.filter(({from,to,skip})=>
      from<=t && t<to && !skip.some(([a,b])=>a<=t&&t<b)).map(r=>r.layer).slice(0,4);
    const layers=request==='none' ? [] : Array.isArray(request) ? request : [request];
    if(layers.length>4) throw new Invalid('一个镜头最多支持四层环境声。');
    const used=new Set();
    for (const item of layers) {
      const data=typeof item==='string' ? {kind:item} : item;
      if(!data || typeof data!=='object') throw new Invalid('请指定环境声类型。');
      const event=normalizeEvent({level:.29,...data,lengthFrames:scene.frames},scene.startFrame,frames,'ambience');
      if(event.role!=='ambience') throw new Invalid('请为镜头选择环境声。');
      const {frame,lengthFrames,...params}=event;
      const key=hash(params);
      if(used.has(key))continue;
      used.add(key);
      const prev=active.get(key);
      if(prev && prev.frame+prev.lengthFrames===frame) prev.lengthFrames+=lengthFrames;
      else { clips.push(event); active.set(key,event); }
    }
  }
  const at=n=>Math.round(n*rate/fps);
  return clips.map(e=>{
    const end=e.frame+e.lengthFrames;
    // A new sound may begin exactly when the named sound must stop.
    const hardEnd=layersByTime.some(r=>r.layer?.kind===e.kind && r.skip.some(([a])=>a===end));
    return {...e,startSample:at(e.frame),lengthSamples:at(end)-at(e.frame),...(hardEnd&&{hardEnd})};
  });
}

// A location change can overlap the two beds for a short equal-power fade.
// This only affects automatic beds. Never extend through an explicit rest,
// or move precisely timed events from an authored score.
export function blendLocations(events,rate) {
  const starts=new Map();
  for(const e of events) {
    const duration=Math.min(Math.round(.16*rate),Math.floor(e.lengthSamples/4));
    starts.set(e.startSample,Math.min(starts.get(e.startSample)??Infinity,duration));
  }
  return events.map(e=>{
    const blend=starts.get(e.startSample+e.lengthSamples);
    if(!blend || e.hardEnd)return e;
    return {...e,lengthSamples:e.lengthSamples+blend,blend};
  });
}

// The music project's single-file preview and download use the same mix.
// The archive keeps dry music and ambience separate for further editing.
export async function listeningMix(music,ambience,output,samples,rate,signal) {
  const opened=[];
  try {
    for(const path of [music,ambience]) opened.push(await open(path,'r'));
    const file=await open(output,'wx',0o600);
    opened.push(file);
    await file.writeFile(header(samples,rate));
    const batch=16384;
    const buffers=[Buffer.alloc(batch*4),Buffer.alloc(batch*4)];
    for(let base=0;base<samples;base+=batch){
      signal?.throwIfAborted();
      const bytes=Math.min(samples-base,batch)*4;
      for(let i=0;i<2;i++) {
        const {bytesRead}=await opened[i].read(buffers[i],0,bytes,44+base*4);
        if(bytesRead!==bytes)throw new Invalid('配乐和环境声长度不一致。');
      }
      const [a,b]=buffers;
      for(let i=0;i<bytes;i+=4) {
        const l=a.readInt16LE(i)*.9+b.readInt16LE(i);
        const r=a.readInt16LE(i+2)*.9+b.readInt16LE(i+2);
        const peak=Math.max(Math.abs(l),Math.abs(r));
        const gain=peak>26000 ? (26000+3800*Math.tanh((peak-26000)/3800))/peak : 1;
        a.writeInt16LE(Math.round(gain*l),i);
        a.writeInt16LE(Math.round(gain*r),i+2);
      }
      await file.writeFile(a.subarray(0,bytes));
    }
  } finally { await Promise.all(opened.map(f=>f.close())); }
}
