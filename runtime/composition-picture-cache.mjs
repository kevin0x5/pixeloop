import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir, release } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash, isId } from './domain.mjs';
import { shaFile } from './render.mjs';
import { reactsToMix } from './sound-motion.mjs';

const runtime = fileURLToPath(new URL('.', import.meta.url));
const implementation = async () => Promise.all((await readdir(runtime)).filter(name => name.endsWith('.mjs')).sort()
  .map(async name => [name, await shaFile(join(runtime, name))]));
const fontRoots = process.platform === 'darwin'
  ? ['/System/Library/Fonts', '/Library/Fonts', join(homedir(), 'Library/Fonts')]
  : process.platform === 'win32'
    ? [join(process.env.WINDIR || 'C:\\Windows', 'Fonts'),join(homedir(),'AppData/Local/Microsoft/Windows/Fonts')]
    : ['/usr/share/fonts', '/usr/local/share/fonts', join(homedir(), '.local/share/fonts'), join(homedir(), '.fonts')];

// Cache system fonts and Chromium frameworks only while the file identity
// (including inode and nanosecond change time) is unchanged. Never memoize inputs.
// Downloadable macOS fonts live outside /System/Library/Fonts. The system
// asset ID and file identity change on installation or replacement. Reading
// metadata here avoids streaming the entire optional font pack on startup.
const fileIdentity=info=>[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].join(':');
export async function systemFontAssets(root='/System/Library/AssetsV2'){
  const names=await readdir(root).catch(error=>{
    if(error.code==='ENOENT')return [];
    throw error;
  });
  const entries=[];
  for(const group of names.filter(name=>/^com_apple_MobileAsset_Font\d*$/u.test(name)).sort()){
    const folder=join(root,group);
    const paths=(await readdir(folder,{recursive:true})).filter(p=>/\.(otf|ttf|ttc|otc|dfont)$/iu.test(p)).sort();
    for(const path of paths){
      const info=await stat(join(folder,path),{bigint:true});
      if(info.isFile())entries.push([group,path,fileIdentity(info)]);
    }
  }
  return hash(entries);
}

const systemDigests = new Map();
async function systemDigest(path) {
  const info = await stat(path,{bigint:true});
  if(!info.isFile())throw new Error('无法校对系统渲染资源');
  const identity = fileIdentity(info);
  const known = systemDigests.get(path);
  if(known?.identity===identity)return known.digest;
  const digest = await shaFile(path);
  systemDigests.set(path,{identity,digest});
  return digest;
}

async function fileTree(root, {fonts=false,ignore=()=>false}={}, relative = '') {
  const entries = await readdir(join(root, relative), { withFileTypes: true });
  entries.sort((a,b) => a.name.localeCompare(b.name, 'en'));
  const result = [];
  for (const entry of entries) {
    const name = join(relative, entry.name);
    const path=join(root,name);
    if (entry.isDirectory()) result.push(...await fileTree(root,{fonts,ignore},name));
    else if (fonts) result.push([name,await systemDigest(path)]);
    else if(!ignore(path,name,entry.name)){
      if (!entry.isFile()) throw new Error('无法校对工程素材');
      result.push([name, await shaFile(path)]);
    }
  }
  return result;
}

async function binaryIdentity(command) {
  const paths = isAbsolute(command)||command.includes('/') ? [resolve(command)] : (process.env.PATH || '').split(delimiter).map(dir => join(dir, command));
  for (const path of paths) {
    const info = await stat(path).catch(() => null);
    // macOS may touch the Chrome launcher's metadata during launch
    // without replacing any bytes. Cache on its actual content.
    if (info?.isFile()) {
      const binary=await realpath(path);
      const result=[binary,await shaFile(binary)];
      // On macOS the small launcher loads Chromium from a versioned framework.
      if(process.platform==='darwin'&&binary.includes('.app/Contents/MacOS/')){
        const frameworks=join(dirname(binary),'..','Frameworks');
        const names=await readdir(frameworks).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
        for(const name of names.filter(n=>n.endsWith(' Framework.framework')).sort()){
          const library=await realpath(join(frameworks,name,'Versions','Current',name.slice(0,-'.framework'.length)));
          result.push(library,await systemDigest(library));
        }
      }
      return result;
    }
  }
  throw new Error('渲染工具不可用');
}

// Imported players, live clocks, GPU or external scripts may render different
// pictures on identical inputs. Only a self-contained DOM/SVG frame program
// qualifies for automatic reuse; other compositions remain fully renderable.
function boundedCustomPage(html) {
  const activeMarkup=/<(?:audio|video|img|image|use|canvas|object|embed|iframe|foreignObject|animate(?:Transform|Motion)?|set|link)\b|<script\b[^>]*\b(?:src|type)\s*=|<[\w:-]+\b[^>]*\son[a-z]+\s*=/i;
  const timedStyle=/@(?:import|keyframes)\b|\b(?:animation|transition)(?:-[a-z-]+)?\s*:/i;
  const sourceUrls=[...html.matchAll(/\burl\(\s*['"]?\s*([^'")\s]+)/gi)];
  if(activeMarkup.test(html)||timedStyle.test(html)||sourceUrls.some(match=>!match[1].startsWith('#')))return false;
  const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi)].map(match=>match[1]);
  if (!scripts.length) return true;
  const volatile=/\b(?:globalThis|this|new|postMessage|eval|Reflect|Proxy|SharedArrayBuffer|Atomics|DateTimeFormat|global|frames|XMLHttpRequest|EventSource|WebTransport|BroadcastChannel|requestIdleCallback|setImmediate|queueMicrotask|indexedDB|caches|self|top|parent|opener|constructor|Function|import|fetch|WebSocket|Worker|Image|Audio|AudioContext|navigator|performance|Date|crypto|random|requestAnimationFrame|cancelAnimationFrame|setTimeout|setInterval|location|history|localStorage|sessionStorage|cookie|currentScript|ownerDocument|defaultView|MutationObserver|ResizeObserver|IntersectionObserver|matchMedia|getComputedStyle|addEventListener|animate|fonts)\b/;
  for(const code of scripts){
    const controlled=code.replace(/\.style\.top\b/g,'').replace(/\baddEventListener\(\s*(['"])resize\1\s*,/g,'(');
    if(volatile.test(controlled))return false;
    const localInputs=code.replace(/\bwindow\.(?:pixeloopFrame|pixeloopCues|pixeloopCaptions|pixeloopFacts|pixeloopBrand|pixeloopAudioEvents|pixeloopAudioSpectrum|pixeloopAudioPulse|pixeloopSoundLevel|pixeloopSoundBindings|pixeloopJoint|devicePixelRatio)\b/g,'')
      .replace(/\bdocument\.(?:body|documentElement|getElementById|querySelectorAll|querySelector|createElementNS|createElement)\b/g,'');
    if(/\b(?:window|document)\b/.test(localInputs))return false;
  }
  return true;
}

export async function pictureEnvironmentIdentity(tools) {
  try {
    const [binaries,fonts,source,optionalFonts]=await Promise.all([
      Promise.all(tools.map(binaryIdentity)),
      Promise.all(fontRoots.map(async dir=>{
        const exists=await stat(dir).catch(error=>{if(error.code!=='ENOENT')throw error;});
        return exists?fileTree(dir,{fonts:true}):[];
      })),
      implementation(),
      process.platform==='darwin'?systemFontAssets():null,
    ]);
    const config=process.env.FONTCONFIG_FILE;
    return hash([process.platform,process.arch,release(),process.versions.node,
      Intl.DateTimeFormat().resolvedOptions(),process.env.PIXELOOP_GL??'auto',config,config&&await shaFile(config),
      process.env.FONTCONFIG_PATH,binaries,fonts,optionalFonts,source]);
  }catch{return null;}
}

export async function pictureIdentity(root, film, tools, pictureOptions = null, environment) {
  try {
    const raw = JSON.parse(await readFile(join(root, 'composition.json'), 'utf8'));
    // Only the gain of an otherwise-identical source clip may differ. Visual
    // sound bindings include their effective gain in the resolved timeline.
    const html=film.scenePlan?'':await readFile(join(root,'index.html'),'utf8');
    if (!boundedCustomPage(html)) return null;
    if (raw.audio&&!reactsToMix(film)&&!/(?:pixeloopAudioSpectrum|pixeloopAudioPulse|\.audio\b)/u.test(html)) raw.audio = raw.audio.map(({gain,...rest}) => rest);
    const context=environment===undefined?await pictureEnvironmentIdentity(tools):environment;
    if(!context)return null;
    const files=await fileTree(root,{ignore:(_,name)=>name==='composition.json'});
    return hash([6,raw,film.sketchVersion,film.soundBindings,files,pictureOptions,context]);
  } catch { return null; }
}

// Unlike audio-only remux, restart requires *all* inputs (including gain),
// the resolved frame program, delivery settings and actual encoder to match.
// Worker count, output path and transient directory names are not inputs.
export async function openPictureCheckpoint({root,output,resumeDir,film,tools,environment,options}) {
  if(!resumeDir||film.frameMode==='replay')return null;
  const directory=resolve(resumeDir);
  const target=resolve(output);
  let key;
  try {
    if(!film.scenePlan&&!boundedCustomPage(await readFile(join(root,'index.html'),'utf8')))return null;
    const context=environment===undefined?await pictureEnvironmentIdentity(tools):environment;
    if(!context)return null;
    const files=await fileTree(resolve(root),{ignore:(path,_,name)=>path===target||
      (dirname(path)===directory&&/^pixeloop-[0-9a-f]{64}-\d+-\d+\.(mp4|json)$/.test(name))});
    key=hash(['checkpoint-v1',files,film,context,options]);
  }catch{return null;}
  await mkdir(directory,{recursive:true,mode:0o700});
  if(!(await lstat(directory)).isDirectory())throw new Error('断点目录必须为真实目录。');
  const owned=new Set();
  const paths=({start,end})=>{
    const stem=join(directory,`pixeloop-${key}-${start}-${end}`);
    return {video:stem+'.mp4',record:stem+'.json'};
  };
  return {
    async restore(seg,verify,signal){
      const {video,record}=paths(seg);
      try{
        const info=await lstat(record);
        if(!info.isFile()||info.size>1024||!(await lstat(video)).isFile())return false;
        const meta=JSON.parse(await readFile(record,'utf8'));
        if(meta.key!==key||meta.start!==seg.start||meta.end!==seg.end||!/^[0-9a-f]{64}$/.test(meta.digest))return false;
        // Validate and mux the same private snapshot, even during another export.
        await copyFile(video,seg.file,constants.COPYFILE_FICLONE);
        if(await shaFile(seg.file)!==meta.digest||!await verify())return false;
        owned.add(video).add(record);
        return true;
      }catch{signal.throwIfAborted();return false;}
    },
    async publish(seg){
      const {video,record}=paths(seg);
      const temp=join(directory,`.pixeloop-${randomUUID()}`);
      try{
        const digest=await shaFile(seg.file);
        await copyFile(seg.file,temp,constants.COPYFILE_FICLONE|constants.COPYFILE_EXCL);
        await rename(temp,video);
        await writeFile(temp,JSON.stringify({key,start:seg.start,end:seg.end,digest}),{flag:'wx',mode:0o600});
        await rename(temp,record);
        owned.add(video).add(record);
      }finally{await rm(temp,{force:true}).catch(()=>{});}
    },
    async accepted(){
      // Never recursively remove (or enumerate for deletion) a caller's path.
      for(const path of owned)await rm(path,{force:true}).catch(()=>{});
    },
  };
}

export async function findPicture(project, key, capturePolicy) {
  if (!key || !capturePolicy) return null;
  const directory = join(project, 'exports');
  const names = await readdir(directory).catch(e=>{if(e.code==='ENOENT')return [];throw e;});
  const jobs = await Promise.all(names.filter(isId).map(async id => {
    try {
      const job=JSON.parse(await readFile(join(directory,id,'job.json'),'utf8'));
      return job.id===id && job.capturePolicy===capturePolicy && job.mediaDigest===job.picture?.digest ? job : null;
    }
    catch { return null; }
  }));
  for (const job of jobs.filter(job=>job?.state==='completed' && job.checks?.decode && job.picture?.key===key && isId(job.id)).sort((a,b)=>b.started-a.started)) {
    const path = join(directory,job.id,'film.mp4');
    if (await shaFile(path).catch(()=>null) === job.picture.digest) return { path, id:job.id };
  }
  return null;
}
