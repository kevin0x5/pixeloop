import {randomUUID} from 'node:crypto';
import {readFile,readdir,stat,writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';

export const mediaTypes=/\.(png|jpe?g|webp|gif|m4a|wav|mp3|aac|ogg|opus|flac|mp4|mov|webm|woff2?|glb|gltf)$/i;
export const json=async(file)=>JSON.parse(await readFile(file,'utf8'));
export const optionalJson=file=>json(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
export const inventoryFile=(project,versionId)=>join(project,'version-inventories',versionId+'.json');
export const isFile=file=>stat(file).then(info=>info.isFile(),error=>{if(error.code==='ENOENT')return false;throw error;});
export const dirEntries=dir=>readdir(dir,{withFileTypes:true}).catch(error=>{if(error.code==='ENOENT')return [];throw error;});

export async function atomic(file,data){
  const temp=file+'.'+randomUUID();
  try{await writeFile(temp,JSON.stringify(data,null,2),{mode:0o600});await rename(temp,file);}
  finally{await rm(temp,{force:true});}
}
