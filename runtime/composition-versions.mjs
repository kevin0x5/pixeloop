import {soundOnlyRevision} from './composition-revisions.mjs';
import {randomUUID} from 'node:crypto';
import {constants as fsConstants} from 'node:fs';
import {copyFile,mkdir,mkdtemp,readdir,rename,rm} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {hash,Invalid,isId} from './domain.mjs';
import {projectPath} from './composition-files.mjs';
import {readTimeline} from './composition-render.mjs';
import {sourceIdPattern} from './composition-sources.mjs';
import {shaFile} from './render.mjs';
import {atomic,dirEntries,inventoryFile,isFile,mediaTypes,optionalJson} from './project-files.mjs';

export async function restoredInventory(project,root,versionId,legacyAssets){
  const saved=await optionalJson(inventoryFile(project,versionId));
  const assets=[];
  for(const record of saved?.assets??legacyAssets??[]){
    if(await isFile(join(root,projectPath(record.path))))assets.push(record);
  }
  // Legacy snapshots had no inventory. The active head may no longer name
  // all of their canonical assets, even though the bytes survived in history.
  if(!saved){
    const known=new Set(assets.map(asset=>asset.path));
    for(const entry of await dirEntries(join(root,'assets'))){
      const path='assets/'+entry.name;
      if(!entry.isFile()||known.has(path)||!/^[a-f0-9]{24}\./.test(entry.name)||!mediaTypes.test(entry.name))continue;
      const sha256=await shaFile(join(root,projectPath(path)));
      assets.push({id:randomUUID(),path,name:basename(path),sha256});
    }
  }
  // Imported documents already keep their complete descriptor in the
  // snapshot. Reconstruct the listing there, not from the current head.
  const sources=[];
  for(const entry of await dirEntries(join(root,'sources'))){
    if(!entry.isDirectory()||!sourceIdPattern.test(entry.name))continue;
    const material=await optionalJson(join(root,'sources',entry.name,'index.json'));
    if(!material||material.id!==entry.name||!Array.isArray(material.units))continue;
    sources.push({id:material.id,name:material.name,kind:material.kind,units:material.units.length,total:material.pageCount});
  }
  const context=saved?.context;
  if(context&&typeof context.requirements==='string'){
    return {assets,sources,restoredContext:{
      requirements:context.requirements,shotPlan:context.shotPlan,direction:context.direction,
      ...(context.title&&{title:context.title}),
    }};
  }
  // Legacy revised versions may still have their own recorded brief.
  const legacy=await optionalJson(join(root,'brief-revision.json'));
  return {assets,sources,...(typeof legacy?.current==='string'&&{requirements:legacy.current})};
}

// Copy-on-write clone on APFS/Btrfs/XFS avoids duplicating large media assets
// across versions while keeping every version directory fully isolated on write.
export async function cloneTree(src, dst) {
  await mkdir(dst, { recursive: true, mode: 0o700 });
  const entries = await readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const from = join(src, entry.name);
    const to = join(dst, entry.name);
    if (entry.isDirectory()) {
      await cloneTree(from, to);
    } else if (entry.isFile()) {
      try {
        await copyFile(from, to, fsConstants.COPYFILE_FICLONE);
      } catch {
        await copyFile(from, to);
      }
    }
  }
}

export async function commitVersion(backend,project,state,summary,change,baseVersionId){
  if(!isId(baseVersionId))throw new Invalid('版本编号无效。');
  const directory=join(project,'versions');
  const stage=await mkdtemp(join(directory,'staged-'));
  try{
    await cloneTree(join(directory,baseVersionId),stage);
    const details=await change(stage);
    if(!details.changes.length)return state;
    const checked=await readTimeline(stage);
    // Once a postponed take has been placed or explicitly replaced, it must not reappear on a later edit.
    const assets=details.assets??state.assets;
    if(assets?.some(a=>a.recording?.deferred)){
      const used=new Set(checked.audio?.filter(t=>t.role==='narration').map(t=>t.src));
      details.assets=assets.map(a=>{
        if(!a.recording?.deferred||(!details.releaseRecordings&&!used.has(a.path)))return a;
        const {deferred,...recording}=a.recording;
        return {...a,recording};
      });
    }
    const versionId=randomUUID();
    const priorHistory=Array.isArray(state.history)?state.history:[];
    const history=[
      {versionId:state.versionId,revision:state.revision,summary:state.summary,at:state.updated??Date.now()},
      ...priorHistory.filter(item=>item?.versionId&&item.versionId!==state.versionId),
    ].slice(0,60);
    const samePicture=await soundOnlyRevision({state,baseVersionId,details,checked,
      before:join(directory,baseVersionId),after:stage});
    const next={...state,pictureVersion:samePicture?state.pictureVersion??state.versionId:versionId,...(details.title&&{title:details.title}),revision:hash([state.revision,details.changes]),versionId,summary,updated:Date.now(),assets:details.assets??state.assets,
      history,
      ...(details.sources&&{sources:details.sources}),...(details.shotPlan&&{shotPlan:details.shotPlan}),
      ...(details.direction&&{direction:details.direction}),
      ...details.restoredContext,
      ...(state.titlePinned&&details.restoredContext&&{title:state.title}),
      ...(details.requirements&&{requirements:details.requirements}),
      impact:details.impact,avChange:details.avChange};
    const pending=next.direction;
    if(next.preproduction&&pending?.trials&&!pending.selection&&Object.values(pending.trials).some(t=>t.source)){
      const source=await backend.rehearsalSource(next,stage);
      if(Object.values(pending.trials).some(t=>t.source&&t.source!==source))
        next.direction={...pending,comparison:undefined,trials:undefined,needsReshoot:true};
    }
    const checkpoint=inventoryFile(project,state.versionId);
    await mkdir(dirname(checkpoint),{recursive:true,mode:0o700});
    // The brief and shot clock belong to the saved cut. A later edit
    // must not change the instructions or timing used after undo.
    await atomic(checkpoint,{assets:state.assets??[],context:{
      requirements:state.requirements,shotPlan:state.shotPlan,direction:state.direction,
      ...(!state.titlePinned&&{title:state.title}),
    }});
    const destination=join(directory,versionId);
    await rename(stage,destination);
    try{await atomic(join(project,'head.json'),next);}
    catch(error){await rm(destination,{recursive:true,force:true});throw error;}
    return next;
  }finally{await rm(stage,{recursive:true,force:true});}
}
