import { readSrt } from './timed-script.mjs';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Invalid } from './domain.mjs';
import { rendererPython,shaFile } from './render.mjs';
import { voiceFile } from './recorded-voice.mjs';
import { referenceVideo } from './composition-reference.mjs';

const run = promisify(execFile);
const office = fileURLToPath(new URL('./source-office.py',import.meta.url));
const pdf = fileURLToPath(new URL('./source-pdf.m',import.meta.url));
const imageReader = fileURLToPath(new URL('./source-image.py',import.meta.url));
export const sourceLimit=50*1024*1024;
export const sourceTypes=/\.(pdf|pptx|docx|txt|md|csv|srt)$/iu;
export const staticImage=name=>typeof name==='string'&&/\.(png|jpe?g|webp)$/iu.test(name);
export function inboxKind(name){
  if(typeof name!=='string'||name.length>160)return null;
  if(staticImage(name)||/\.hei[cf]$/iu.test(name))return 'image';
  if(referenceVideo(name))return 'reference';
  if(voiceFile(name))return 'recording';
  return sourceTypes.test(name)?'document':null;
}

// Keep private paths in interpreter diagnostics out of user-visible messages.
function checkImageTools(error){
  if(error.code==='ENOENT'||error.code==='EACCES')
    throw new Invalid('导入照片需要可用的 Python 3 和 Pillow。请检查 PIXELOOP_PYTHON 设置。');
  if(/(?:ModuleNotFoundError|ImportError):[^\n]*(?:\bPIL\b|_imaging\b)/u.test(error.stderr??''))
    throw new Invalid('导入照片需要 Pillow。请将 PIXELOOP_PYTHON 指向装有 Pillow 的 Python 3。');
}

// The inbox owns this copy. Project assets always use browser-decodable
// formats, including when inspected or re-rendered on another platform.
export async function preparePhoneCopy(snapshot,name,python){
  if(!/\.hei[cf]$/iu.test(name))return name;
  try{
    const {stdout}=await run(python??rendererPython(),[imageReader,snapshot,'phone-copy'],{timeout:55000,maxBuffer:16384});
    const {error}=JSON.parse(stdout);
    if(error)throw new Invalid(error);
    if((await stat(snapshot)).size>sourceLimit)throw new Invalid('转换后的照片超过 50 MB，请缩小后添加。');
    return name.slice(0,-5)+'.jpg';
  }catch(error){
    if(error instanceof Invalid)throw error;
    checkImageTools(error);
    throw new Invalid('无法读取这张照片，请转成 JPEG 或 PNG 后添加。');
  }
}

export async function readStaticImage(file,name,{python,output,region,signal,thumbnail=false}={}){
  const ext=extname(name).toLowerCase();
  if(!staticImage(name))throw new Invalid('请选择 PNG、JPEG 或 WebP 静态图片。');
  if(region){
    const {x,y,width,height}=region;
    if(![x,y,width,height].every(Number.isFinite)||x<0||y<0||x>=1||y>=1||width<=0||height<=0||x+width>1.000001||y+height>1.000001)
      throw new Invalid('图片区域必须完整落在源图内，坐标为 0–1。');
  }
  try{
    const args=[imageReader,file,ext,...(output?[output,JSON.stringify(region??null)]:thumbnail?['thumbnail']:[])];
    const {stdout}=await run(python??rendererPython(),args,{signal,timeout:30_000,maxBuffer:16_384});
    const result=JSON.parse(stdout);
    if(result.error)throw new Invalid(result.error);
    return result;
  }catch(error){
    signal?.throwIfAborted();
    if(error instanceof Invalid)throw error;
    checkImageTools(error);
    throw new Invalid('本机图片读取失败，请检查 Pixeloop 的图像运行环境。');
  }
}
export const sourceIdPattern=/^[a-f0-9]{64}$/u;

export function normalizeQuote(value){
  return value.normalize('NFKC').replace(/\s+/gu,'').trim();
}

async function extract(path,ext,output,python,signal){
  if(ext==='.pdf'||ext==='.pptx'||ext==='.docx'){
    if(ext==='.pdf'&&process.platform!=='darwin')throw new Invalid('原页 PDF 导入当前需要 macOS 的 PDFKit。');
    const helper=join(output,'.pdf-reader');
    try{
      const options={signal,timeout:45_000,maxBuffer:5*1024*1024};
      if(ext==='.pdf'){
        await run('/usr/bin/clang',['-fobjc-arc','-framework','Foundation','-framework','AppKit',
          '-framework','PDFKit',pdf,'-o',helper],options).catch(()=>{
          signal?.throwIfAborted();
          throw new Invalid('PDF 读取器启动失败，请检查本机 macOS 命令行工具。');
        });
      }
      const result=ext==='.pdf'?await run(helper,[path,output],options):await run(python??'python3',[office,ext,path],options);
      return JSON.parse(result.stdout);
    }catch(error){
      signal?.throwIfAborted();
      if(error instanceof Invalid)throw error;
      throw new Invalid(ext==='.pdf'?'无法读取 PDF，请确认文件可以直接打开。':'无法读取 Office 文件。请重新保存为 PPTX 或 DOCX。');
    }finally{
      if(ext==='.pdf')await rm(helper,{force:true});
    }
  }
  const file=await open(path,'r');
  let raw;
  try{
    const buffer=Buffer.alloc(1024*1024);
    const {bytesRead}=await file.read(buffer,0,buffer.length,0);
    raw=new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,bytesRead),{stream:true});
  }catch{
    throw new Invalid('文稿请用 UTF-8 编码保存。');
  }finally{await file.close();}
  if(ext==='.srt'){
    const cues=readSrt(raw);
    return {pageCount:cues.length,units:cues.map(({text,startMs,endMs})=>({text,startMs,endMs,label:startMs/1000+'–'+endMs/1000+' 秒'}))};
  }
  const segments=(ext==='.csv'?raw.split(/\r?\n/u):raw.split(/\r?\n\s*\r?\n/u)).filter(item=>item.trim());
  return {pageCount:segments.length,units:segments.slice(0,80).map((text,index)=>({
    label:ext==='.csv'?'数据行 '+(index+1):'原文段 '+(index+1),text:text.slice(0,12000),
  }))};
}

export async function readSource(path,name,output,{python,signal}={}){
  const file = await stat(path);
  const ext=extname(name).toLowerCase();
  if(!sourceTypes.test(name)||!file.isFile()||!file.size||file.size>sourceLimit)throw new Invalid('请选择 50 MB 以内的 PDF、PPTX、DOCX、TXT、Markdown、SRT 或 CSV。');
  await mkdir(output,{recursive:true,mode:0o700});
  const id=await shaFile(path);
  const {units,pageCount}=await extract(path,ext,output,python,signal);
  if(!units.length||!units.some(unit=>unit.text.trim()||unit.page))throw new Invalid('资料没有可读取的内容。');
  return {id,name,kind:ext.slice(1),pageCount,units:units.map(({label,text,page,startMs,endMs},index)=>({
    ...(startMs!==undefined&&{startMs,endMs}),
    number:index+1,label,text,...(page&&{page:'sources/'+id+'/'+page}),
  }))};
}

export async function sourceFile(root,id){
  if(typeof id!=='string'||!sourceIdPattern.test(id))throw new Invalid('资料编号无效。');
  try{return JSON.parse(await readFile(join(root,'sources',id,'index.json'),'utf8'));}
  catch(error){
    if(error.code==='ENOENT')throw new Invalid('这个工程里没有该资料。',404);
    throw error;
  }
}

export async function snapshotSource(version,digest,path,name,options){
  const folder=join(version,'sources',digest);
  const extracted=await readSource(path,name,folder,options);
  const copy=join(folder,'original.'+extracted.kind);
  await copyFile(path,copy);
  if(extracted.id!==digest||await shaFile(copy)!==digest)throw new Invalid('资料在读取期间发生了变化。');
  await writeFile(join(folder,'index.json'),JSON.stringify(extracted));
  return {id:digest,name,kind:extracted.kind,units:extracted.units.length,total:extracted.pageCount};
}

export async function sourcePage(version,sourceId,start,limit){
  if(!Number.isInteger(start)||start<1||!Number.isInteger(limit)||limit<1||limit>8)throw new Invalid('一次可读取 1–8 个资料片段。');
  const material=await sourceFile(version,sourceId);
  return {id:material.id,name:material.name,total:material.pageCount,
    units:material.units.slice(start-1,start-1+limit).map(unit=>({...unit,text:unit.text.slice(0,4500)})),
    next:start+limit<=material.units.length?start+limit:null};
}
