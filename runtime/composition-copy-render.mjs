import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {hash} from './domain.mjs';
import {shaFile} from './render.mjs';
import {planWorkers,renderPieces} from './composition-render-plan.mjs';
import {stageFiles} from './story-stage.mjs';
import {reactsToMix} from './sound-motion.mjs';
import {planIncrementalSegments,readTimeline,withCompositionPage} from './composition-render.mjs';

// A matching storyboard or a comment range alone cannot establish that a
// frame is unchanged. Restrict comparisons to the built-in synchronous stage.
// Save just the source digest, never a second copy of the frame buffer.
export async function stageStamp(root,film,state){
  if(!state.illustrated||!state.shotPlan?.goals||film.scenePlan||film.frameMode==='replay'||
    film.soundBindings?.length||reactsToMix(film)||film.captionChecks?.cues?.length||
    film.width*film.height>2073600||film.duration>60||film.fps*film.duration<48)return;
  const [html,paint,raw]=await Promise.all(['index.html','paint.js','composition.json'].map(
    file=>readFile(join(root,file),'utf8')));
  if(/\b(?:window|document|globalThis|self|this|constructor|eval|Function|import|fetch|Image|Audio|Video|Date|performance|random|requestAnimationFrame|setTimeout|setInterval|Worker|crypto|location|navigator|async|await|Promise|drawImage|createPattern|canvas)\b|pixeloop(?:Audio|Cues|Captions)/.test(paint))return;
  const plan=state.shotPlan;
  if(plan.review?.verdict!=='proceed')return;
  const [host,script]=stageFiles(plan,film,paint.slice(paint.indexOf('\n')+1,-3));
  if(host.content!==html||script.content!==paint)return;
  return {digest:hash([html,paint,raw]),clock:hash([html,raw]),
    program:hash(paint.replace(/(["'])([^"'\n\\]{1,200})\1/gu,'$1\0$1'))};
}

// Run inside the same isolated Chromium renderer as the export. The stage
// resets the canvas and the label layer on each integer frame. Include the
// full-resolution artwork AND positioned text, even when a label is occluded.
async function frameDigests(indices,fps){
  const node=document.querySelector('main[data-story-clock]');
  const canvas=node?.querySelector('canvas');
  if(!canvas||canvas.width!==innerWidth||canvas.height!==innerHeight||!crypto.subtle)return null;
  const ctx=canvas.getContext('2d');
  const hashes=[];
  for(const i of indices){
    await window.pixeloopDrawFrame(i/fps);
    if(document.fonts.status!=='loaded'||document.getAnimations().length)return null;
    const bytes=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    const digest=async data=>Array.from(new Uint32Array(await crypto.subtle.digest('SHA-256',data))).join('.');
    hashes.push(await digest(bytes)+':'+await digest(new TextEncoder().encode(node.outerHTML)));
  }
  return hashes;
}

async function compareStageFrames(versions,count,fps,total,signal){
  // One differing frame rules a block OUT. Matching samples never rule it in.
  // Match the independent GOPs used for a clean full export. Only copy
  // whole pieces, so a P or B frame never refers to an edited neighbour.
  const ranges=renderPieces({start:0,end:total}).map(({start,end})=>[start,end]);
  const owner=new Uint16Array(total);
  ranges.forEach(([s,e],i)=>owner.fill(i,s,e));
  const dirty=new Set();
  async function check(indices){
    // Never hold a page while waiting for another lease. With a single
    // available slot, the two versions run serially and exchange hashes only.
    if(!indices.length)return;
    const results=versions.map(()=>new Map());
    const tasks=versions.flatMap((options,side)=>{
      let cursor=0;
      return Array.from({length:Math.min(count,Math.ceil(indices.length/12))},()=>
        withCompositionPage(options,async page=>{
          while(cursor<indices.length){
            signal.throwIfAborted();
            const start=cursor;cursor+=12;
            const part=indices.slice(start,cursor).filter(n=>!dirty.has(owner[n]));
            if(!part.length)continue;
            const js='('+frameDigests.toString()+')('+JSON.stringify(part)+','+fps+')';
            const hashes=await page.evaluate(js);
            if(hashes?.length!==part.length)throw new Error('Incomplete frame comparison');
            part.forEach((n,j)=>{
              const prior=results[1-side].get(n);
              if(prior!==undefined&&prior!==hashes[j])dirty.add(owner[n]);
              results[side].set(n,hashes[j]);
            });
          }
        }));
    });
    const failed=(await Promise.allSettled(tasks)).find(t=>t.status==='rejected');
    if(failed)throw failed.reason;
    for(const frame of indices){
      if(!dirty.has(owner[frame])&&results.some(result=>!result.has(frame)))throw new Error('Incomplete frame comparison');
    }
  }
  const middles=ranges.map(([s,e])=>Math.floor((s+e)/2));
  await check(middles);
  const changed=()=>ranges.filter((_,i)=>dirty.has(i));
  if(dirty.size&&!planIncrementalSegments(0,total,changed()))return;
  const rest=[];
  for(const [i,[s,e]] of ranges.entries())if(!dirty.has(i))
    for(let n=s;n<e;n++)if(n!==middles[i])rest.push(n);
  await check(rest);
  return planIncrementalSegments(0,total,changed())?changed():undefined;
}

export async function copyRenderPlan({stamp,prior,root,previousRoot,source,film,chromium,ffmpeg,workers,signal}){
  if(!stamp||prior?.story?.program!==stamp.program||prior.story.clock!==stamp.clock||
     prior.story.digest===stamp.digest||!prior.mediaDigest)return;
  const files=await Promise.all(['index.html','paint.js','composition.json'].map(
    file=>readFile(join(previousRoot,file),'utf8')));
  if(hash(files)!==prior.story.digest||await shaFile(source)!==prior.mediaDigest)return;
  const old=await readTimeline(previousRoot);
  const options={chromium,ffmpeg,signal};
  const capacity=await planWorkers({workers,limit:4,width:film.width,height:film.height,lossless:true});
  const total=Math.round(film.duration*film.fps);
  const count=capacity>=4&&total>=240?2:1;
  const versions=[{...options,root:previousRoot,film:old},{...options,root,film}];
  const dirtyRanges=await compareStageFrames(versions,count,film.fps,total,signal);
  if(dirtyRanges)return {source,dirtyRanges,fromJob:prior.id,copyGops:true};
}
