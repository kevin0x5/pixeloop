import {basename,join} from 'node:path';
import {isId,Invalid} from './domain.mjs';
import {setTimeout as delay} from 'node:timers/promises';
import {matchesMedia} from './export-integrity.mjs';
import {dirEntries,optionalJson} from './project-files.mjs';

export const exportDirectory=project=>join(project,'exports');
export const isPlate=job=>job?.renderRecipe?.audioMixMode==='plate';
export const isMovie=job=>job?.state==='completed'&&!job.previewOnly&&!isPlate(job);
export const isPreview=job=>job?.state==='completed'&&job.previewOnly===true&&!isPlate(job);
const latestFirst=(a,b)=>(b.selectedAt??b.started)-(a.selectedAt??a.started);
export function visibleMovies(ordered,versionId){
  return [ordered.find(job=>isMovie(job)&&job.versionId===versionId),
    ordered.find(job=>isMovie(job)&&job.versionId!==versionId)];
}

export function retainedExports(sorted,versionId){
  return new Set([
    ...sorted.filter(activeExportJob),...sorted.filter(isMovie).slice(0,2),
    ...visibleMovies(sorted,versionId),
    sorted.find(job=>job.versionId===versionId&&isPreview(job)),
    sorted.find(job=>job.versionId===versionId&&job.state==='completed'&&isPlate(job)),
  ].filter(Boolean).map(job=>job.id));
}
export const maxExportWaitSeconds=300;

// Expiry of one synchronous wait does not stop the renderer. Pin the job
// and version so another export can never satisfy this wait.
export async function followExport(initial,read,{signal,interval=350}={}){
  const {id,projectId,versionId,started,timeoutMs}=initial;
  const deadline=started+timeoutMs;
  let job=initial;
  while(job.state==='running'){
    signal?.throwIfAborted();
    if(!isId(id)||!isId(projectId)||!isId(versionId)||!Number.isFinite(deadline)||timeoutMs<=0)
      throw new Invalid('缺少有效的导出任务记录。',409);
    const left=deadline-Date.now();
    if(left>0)await delay(Math.min(interval,left),undefined,{signal});
    signal?.throwIfAborted();
    job=await read(projectId,id);
    signal?.throwIfAborted();
    if(job?.id!==id||job.projectId!==projectId||job.versionId!==versionId)
      throw new Invalid('导出任务或版本发生变化，请查看原任务。',409);
    if(job.state==='running'&&Date.now()>=deadline)
      throw new Invalid('本机导出超时，已保留工程和完成的片段。',408);
  }
  return job;
}
export const activeExportJob=job=>{
  if(job?.state!=='running'||!Number.isInteger(job.ownerPid)||job.ownerPid<1||
      !Number.isFinite(job.started)||Date.now()-job.started>(job.timeoutMs??maxExportWaitSeconds*1000)+300000)return false;
  try{process.kill(job.ownerPid,0);return true;}
  catch(error){return error.code==='EPERM';}
};
// A completed job can outlive its file after a move, cleanup or interrupted copy.
export async function availableExport(project,id,job,options){
  if(job?.id!==id||job.projectId!=null&&job.projectId!==basename(project))return null;
  if(job.state!=='completed')return job;
  if(!await matchesMedia(join(exportDirectory(project),id,'film.mp4'),job,options))
    return {...job,state:'failed',stage:'failed',error:'视频文件缺失或不完整，请重新导出。'};
  return job;
}
export async function exportIds(project){
  return (await dirEntries(exportDirectory(project))).filter(e=>e.isDirectory()&&isId(e.name)).map(e=>e.name);
}
export async function exportRecords(project,ids){
  const directory=exportDirectory(project);
  const jobs=await Promise.all((ids??await exportIds(project)).map(async id=>{
    const job=await optionalJson(join(directory,id,'job.json')).catch(error=>{
      if(error instanceof SyntaxError)return null;
      throw error;
    });
    return availableExport(project,id,job);
  }));
  return jobs.filter(Boolean).sort(latestFirst);
}
