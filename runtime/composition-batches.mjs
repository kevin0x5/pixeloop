import {randomUUID} from 'node:crypto';
import {lstat,mkdir,rename,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {hash,Invalid,isId} from './domain.mjs';
import {withCompositionWriteLock} from './composition-write-lock.mjs';
import {readTimeline} from './composition-render.mjs';
import {cloneTree,commitVersion} from './composition-versions.mjs';
import {atomic,dirEntries,json,optionalJson} from './project-files.mjs';

const scratchFor=(root,id)=>join(root,'.copies-'+id);
const locked=(root,task)=>withCompositionWriteLock(root,join(root,'.publish-copies'),task);
const inspect=path=>lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e;});

// An interrupted or damaged journal must not hide other projects. A broken
// manifest is kept in place for recovery, never interpreted as a commit.
const journal=file=>optionalJson(file).catch(error=>{
  if(error instanceof SyntaxError)return null;
  throw error;
});

// A single unlink of the pending manifest commits the entire batch. A crash
// before it must leave *none* of the new projects visible. Do not trust paths
// from a stale journal or remove an unrelated project at the destination.
async function recover(root){
  for(const entry of await dirEntries(root)){
    if(!entry.isDirectory()||!entry.name.startsWith('.copies-'))continue;
    const id=entry.name.slice(8);
    if(!isId(id))continue;
    const dir=scratchFor(root,id);
    const owner=await inspect(join(dir,'owner'));
    if(!owner?.isFile()||owner.size!==38||await journal(join(dir,'owner'))!==id)continue;
    const file=join(dir,'pending.json');
    const info=await inspect(file);
    if(info){
      if(!info.isFile()||info.size>32768)continue;
      const members=await journal(file);
      if(!Array.isArray(members)||!members.length||members.length>20||
         !members.every(m=>isId(m?.projectId)&&isId(m?.versionId)))continue;
      for(const {projectId,versionId} of members){
        const dest=join(root,projectId),staged=join(dir,projectId);
        if(await inspect(staged)||!(await inspect(dest))?.isDirectory())continue;
        if(!(await inspect(join(dest,'head.json')))?.isFile())continue;
        const head=await journal(join(dest,'head.json'));
        if(head?.copyBatch===id&&head.projectId===projectId&&head.versionId===versionId)
          await rename(dest,staged);
      }
    }
    await rm(dir,{recursive:true,force:true});
  }
}

// Snapshot only the directory entries under the publisher lock. Rendering,
// media reads and the rest of the library stay outside this critical section.
export async function libraryEntries(root){
  const list=async()=>(await dirEntries(root)).filter(e=>e.isDirectory()&&isId(e.name));
  if(!await inspect(root))return [];
  try{return await locked(root,async()=>{await recover(root);return list();});}
  catch(error){
    // Read-only archives can still be browsed. Pending heads are filtered
    // independently by waitForBatch, never returned as finished copies.
    if(['EROFS','EACCES','EPERM'].includes(error.code)||[8,14].includes(error.errcode&255))return list();
    throw error;
  }
}

export async function waitForBatch(root,id){
  if(!isId(id)||!await inspect(join(scratchFor(root,id),'pending.json')))return false;
  await locked(root,()=>recover(root));
  if(await inspect(join(scratchFor(root,id),'pending.json')))
    throw new Invalid('这批副本尚未完成，原作品已保留。',404);
  return true;
}

function validate(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>20)throw new Invalid('批量变体需要 1–20 行 JSON 参数。');
  const record=value=>value&&typeof value==='object'&&!Array.isArray(value);
  for(const [index,row] of rows.entries()){
    if(!record(row)||row.title!==undefined&&typeof row.title!=='string'||
       row.facts!==undefined&&!record(row.facts)||row.replacements!==undefined&&
       (!record(row.replacements)||Object.keys(row.replacements).some(key=>!key)))
      throw new Invalid('第 '+(index+1)+' 行的片名、数据或替换文字格式不正确。');
  }
}

async function stage(backend,state,rows,scratch,batchId){
  const source=backend.version(state.projectId,state.versionId);
  const copies=[];
  for(const [index,row] of rows.entries()){
    const title=(row.title?.trim()||state.title+' #'+(index+1)).slice(0,100);
    const projectId=randomUUID(),versionId=randomUUID();
    const project=join(scratch,projectId);
    const dir=join(project,'versions',versionId);
    await cloneTree(source,dir);
    const timeline=await readTimeline(dir);
    const sourceFile=join(dir,'composition.json');
    const raw=await json(sourceFile);
    if(raw.sketchVersion===undefined)await atomic(sourceFile,{...raw,sketchVersion:timeline.sketchVersion});
    // Keep the creative intent, never references to approvals, trials or
    // render jobs that belong to the source project's private history.
    const {mode,materialCut,preproduction,illustrated,trackSource,templateChoice,
      templateSoundtrack,creativeNotes,assets,sources,requirements,shotPlan,direction}=state;
    const head={copyBatch:batchId,projectId,title,requirements,mode,materialCut,preproduction,illustrated,trackSource,
      templateChoice,templateSoundtrack,creativeNotes,assets:assets??[],sources,
      ...(shotPlan&&{shotPlan:{...shotPlan,working:[],review:undefined}}),
      ...(direction&&{direction:{...direction,plannedAtVersion:versionId,prototype:undefined,
        trials:undefined,selection:undefined,comparison:undefined,needsReshoot:undefined}}),
      versionId,revision:hash([state.revision,projectId]),updated:Date.now(),summary:'复制自「'+state.title+'」'};
    if(!row.replacements&&!row.facts){
      await atomic(join(project,'head.json'),head);
      copies.push({projectId,title,versionId,revision:head.revision});
      continue;
    }
    const next=await commitVersion(backend,project,head,'批量参数 #'+(index+1),async target=>{
      const file=join(target,'composition.json');
      const raw=await json(file);
      if(row.facts)raw.facts={...raw.facts,...row.facts};
      if(row.replacements){
        if(!Array.isArray(raw.scenes))throw new Invalid('第 '+(index+1)+' 行需要可替换文字的分镜。');
        const pairs=Object.entries(row.replacements);
        const replace=text=>typeof text!=='string'?text:
          pairs.reduce((value,[key,word])=>value.replaceAll(key,()=>String(word)),text);
        raw.scenes=raw.scenes.map(s=>({...s,title:replace(s.title),caption:replace(s.caption),
          narration:replace(s.narration),lines:s.lines?.map(replace),
          cues:s.cues?.map(c=>({...c,text:replace(c.text)}))}));
      }
      const content=JSON.stringify(raw,null,2)+'\n';
      await writeFile(file,content);
      return {changes:[['composition.json',hash(content)]]};
    },versionId);
    copies.push({projectId,title,revision:next.revision,versionId:next.versionId});
  }
  return copies;
}

export function copyCuts(backend,state,rows){
  validate(rows);
  const root=backend.root;
  return locked(root,async()=>{
    await recover(root);
    const id=randomUUID(),scratch=scratchFor(root,id);
    await mkdir(scratch,{mode:0o700});
    const file=join(scratch,'pending.json');
    try{
      await writeFile(join(scratch,'owner'),JSON.stringify(id),{mode:0o600,flag:'wx'});
      const copies=await stage(backend,state,rows,scratch,id);
      await atomic(file,copies.map(({projectId,versionId})=>({projectId,versionId})));
      for(const {projectId} of copies){
        const dest=backend.project(projectId);
        if(await inspect(dest))throw new Invalid('副本已存在，请重试。',409);
        await rename(join(scratch,projectId),dest);
      }
      await rm(file);
      // The batch is committed. A housekeeping failure must not invite
      // a retry that creates a second batch. Recovery reaps leftover files.
      await rm(scratch,{recursive:true,force:true}).catch(()=>{});
      return copies;
    }catch(error){
      await recover(root);
      throw error;
    }
  });
}
