import { execFile } from 'node:child_process';
import { availableParallelism, freemem, totalmem } from 'node:os';
import { promisify } from 'node:util';

const exec=promisify(execFile);
const MiB=1024**2;

async function memoryBudget(){
  let available=process.availableMemory?.()??freemem();
  // macOS reports only unused pages. Count reclaimable file-backed pages
  // conservatively, without assuming that all inactive anonymous RAM is free.
  if(process.platform==='darwin'){
    try{
      const {stdout}=await exec('/usr/bin/vm_stat',[],{timeout:1000});
      const bytes=Number(/page size of (\d+)/.exec(stdout)?.[1]);
      const inactive=Number(/Pages inactive:\s+(\d+)/.exec(stdout)?.[1]);
      const backed=Number(/File-backed pages:\s+(\d+)/.exec(stdout)?.[1]);
      const reclaimable=bytes*Math.min(inactive,backed);
      if(Number.isFinite(reclaimable))available+=reclaimable;
    }catch{/* Limit to free pages if the OS does not expose page statistics. */}
  }
  return Math.min(available*.75,totalmem()*.5);
}

export async function planWorkers({workers,limit,width,height,lossless,blur,cores=availableParallelism(),budget}){
  const pixels=width*height;
  const bytes=220*MiB+pixels*((lossless?164:112)+(blur?.samples??0)*6);
  const byMemory=Math.floor((budget??await memoryBudget())/bytes);
  const env=Number(process.env.PIXELOOP_RENDER_WORKERS);
  const auto=Math.floor(cores/(pixels>=3840*2160||blur?5:3));
  const requested=workers==='auto'?(Number.isInteger(env)&&env>0?env:Math.min(4,auto)):Number(workers)||1;
  return Math.max(1,Math.min(limit,cores,byMemory,Math.floor(requested)));
}

// Keep restart boundaries stable even when resource pressure changes. Avoid
// a 1–2 frame tail: short H.264 GOPs can carry different reorder metadata.
export function renderPieces({start,end}){
  const pieces=[];
  while(start<end){
    const count=end-start<38?end-start:30;
    pieces.push({kind:'render',start,end:start+count,count});
    start+=count;
  }
  return pieces;
}

// Proven holds in the generated scenePage only. Never infer stillness by
// sampling two matching frames: a one-frame flash could occur between them.
export function stillRanges(film){
  const scenes=film.scenePlan?.scenes;
  if(!scenes||film.soundBindings?.length||scenes.some(s=>s.objects.length))return [];
  const ranges=[];
  for(const scene of scenes){
    if(!['title','list','compare'].includes(scene.layout)||scene.asset||scene.rhythm||scene.operation||
       scene.chart||scene.values.length||scene.blockId||scene.link?.type==='morph'||
       !['hold','slide','reveal','push'].includes(scene.motion))continue;
    // Timed shots settle on their final scheduled pose. Legacy pushes
    // continue through the last active frame, including their focus change.
    const entrance=scene.study||scene.relief?scene.frames-(scene.holdFrames??0)
      :scene.cadence?Math.ceil(scene.cadence.end*(scene.frames-Math.max(1,scene.holdFrames??0)))
      :scene.motion==='push'?scene.frames-(scene.holdFrames??0)
      :scene.motion==='hold'?0:Math.ceil(scene.frames/7);
    const start=scene.startFrame+Math.max(entrance,scene.fade,scene.link?.frames??0);
    const boundaries=new Set([start,scene.endFrame]);
    // Match the actual playback clock, including automatically paged text.
    for(const cue of scene.captionPages??scene.cues)for(const local of [cue.startFrame,cue.endFrame]){
      const at=scene.startFrame+local;
      if(at>start&&at<scene.endFrame)boundaries.add(at);
    }
    const edges=[...boundaries].sort((a,b)=>a-b);
    for(let i=1;i<edges.length;i++){
      if(edges[i]-edges[i-1]>1)ranges.push({start:edges[i-1],end:edges[i]});
    }
  }
  return ranges;
}
