import { execFile } from 'node:child_process';
import { writeZip } from './zip-export.mjs';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { scenePage } from './composition-scenes.mjs';
import { Invalid } from './domain.mjs';

const run=promisify(execFile);
const kinds={vtt:'text/vtt; charset=utf-8',srt:'text/plain; charset=utf-8',script:'text/plain; charset=utf-8',zip:'application/zip',
  poster:'image/jpeg',gif:'image/gif',webp:'image/webp',audio:'audio/mp4'};

export function posterTime({duration, fps, scenePlan}, at) {
  const last = Math.max(0, duration - 1 / fps);
  if (Number.isFinite(at)) return Math.max(0, Math.min(last, at));
  // The first landing shows the model against its contact shadow before the side view.
  const first = scenePlan?.scenes?.[0];
  const hit = first?.model3d?.bounce?.firstImpact;
  if (Number.isFinite(hit) && first.frames > 0) {
    const frame = Math.max(0, Math.min(first.frames - 1, Math.ceil(hit * fps - .5 - 1e-8)));
    return Math.min(last, frame / fps);
  }
  return Math.min(last, Number((duration * .4).toFixed(3)));
}

export async function makePoster({ ffmpeg, videoPath, destination, at = 0, signal }) {
  const seek = Math.max(0, Number.isFinite(at) ? at : 0);
  await run(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-ss', String(seek), '-i', videoPath,
    '-frames:v', '1', '-q:v', '2', destination], { signal, timeout: 30_000 });
  return { path: destination, type: kinds.poster };
}

export async function makeGif({ ffmpeg, videoPath, destination, maxWidth = 640, fps = 15, maxSeconds = 15, signal }) {
  const filter = `fps=${fps},scale='min(${maxWidth},iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`;
  await run(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-t', String(maxSeconds), '-i', videoPath,
    '-vf', filter, '-loop', '0', destination], { signal, timeout: 90_000 });
  return { path: destination, type: kinds.gif };
}

// 24-bit full-color Animated WebP (automatically falls back to native 24-bit APNG if libwebp is absent in local FFmpeg).
export async function makeAnimatedWebp({ ffmpeg, videoPath, destination, maxWidth = 800, fps = 20, maxSeconds = 15, quality = 82, signal }) {
  try {
    await run(ffmpeg, [
      '-nostdin', '-y', '-v', 'error', '-t', String(maxSeconds), '-i', videoPath,
      '-vf', `fps=${fps},scale='min(${maxWidth},iw)':-1:flags=lanczos`,
      '-vcodec', 'libwebp_anim', '-lossless', '0', '-q:v', String(quality), '-loop', '0', '-an',
      destination,
    ], { signal, timeout: 90_000 });
    return { path: destination, type: kinds.webp };
  } catch (error) {
    signal?.throwIfAborted();
    if (!/unknown encoder|encoder .*not found|encoder .*disabled/i.test(error.stderr ?? error.message)) throw error;
    await run(ffmpeg, [
      '-nostdin', '-y', '-v', 'error', '-t', String(maxSeconds), '-i', videoPath,
      '-vf', `fps=${fps},scale='min(${maxWidth},iw)':-1:flags=lanczos`,
      '-c:v', 'apng', '-f', 'apng', '-plays', '0', '-an',
      destination,
    ], { signal, timeout: 90_000 });
    return { path: destination, type: 'image/apng' };
  }
}

export async function makeAudioDelivery({ ffmpeg, videoPath, destination, signal }) {
  await run(ffmpeg, ['-nostdin', '-y', '-v', 'error', '-i', videoPath,
    '-vn', '-c:a', 'copy', '-movflags', '+faststart', destination], { signal, timeout: 30_000 });
  return { path: destination, type: kinds.audio };
}

function timestamp(value,separator){
  const ms=Math.round(value*1000);
  return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60]
    .map(part=>String(part).padStart(2,'0')).join(':')+separator+String(ms%1000).padStart(3,'0');
}

export function deliveryText(film,kind){
  const cues=film.captionChecks?.cues??[];
  if(kind==='srt'||kind==='vtt'){
    if(!cues.length)return '';
    const web=kind==='vtt';
    const blocks=cues.map(({start,end,text},index)=>{
      const separator=web?'.':',';
      const range=timestamp(start,separator)+' --> '+timestamp(end,separator);
      const payload=web?text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
        .trim().replace(/\r\n?/g,'\n').replace(/\n[ \t]*\n+/g,'\n'):text;
      return (web?'':(index+1)+'\n')+range+'\n'+payload+'\n';
    });
    return (web?'WEBVTT\n\n':'')+blocks.join('\n');
  }
  return film.scenePlan?.scenes.map(scene=>{
    const spoken=scene.cues.length?scene.cues.map(cue=>cue.text).join('\n'):scene.narration;
    return `[${(scene.startFrame/film.fps).toFixed(2)}s] ${scene.title}\n${spoken}`;
  }).join('\n\n')??cues.map(cue=>cue.sourceText??cue.text).join('\n');
}

// Keep generated companions beside the source so relative asset URLs still work.
// Reserve names on case-insensitive filesystems too, including existing directories.
async function companionWriter(project, signal) {
  const key = name => name.normalize('NFC').toLowerCase();
  const reserved = new Set((await readdir(project)).map(key));
  return async (preferred, content) => {
    signal?.throwIfAborted();
    const dot = preferred.lastIndexOf('.');
    const stem = preferred === 'index.html' ? 'preview' : preferred.slice(0, dot);
    let name = preferred;
    for (let n = 1; reserved.has(key(name)); n++) {
      name = 'pixeloop-' + stem + (n === 1 ? '' : '-' + n) + preferred.slice(dot);
    }
    await writeFile(join(project, name), content, { flag: 'wx', signal });
    reserved.add(key(name));
  };
}

export async function makeDelivery(root,film,kind,destination,{signal}={}){
  signal?.throwIfAborted();
  if(!Object.hasOwn(kinds,kind))throw new Invalid('未知的交付文件。');
  if(kind!=='zip'){
    const content=deliveryText(film,kind);
    if(!content.trim())throw new Invalid('该工程没有可导出的字幕或旁白文稿。',404);
    return {content,type:kinds[kind]};
  }
  const scratch=await mkdtemp(join(tmpdir(),'pixeloop-delivery-'));
  try{
    const project=join(scratch,'project');
    await cp(root,project,{recursive:true,filter:()=>{signal?.throwIfAborted();return true;}});
    signal?.throwIfAborted();
    const add = await companionWriter(project, signal);
    if(film.sketchVersion){
      const file=join(project,'composition.json');
      const raw=JSON.parse(await readFile(file,'utf8'));
      if(raw.sketchVersion===undefined)
        await writeFile(file,JSON.stringify({...raw,sketchVersion:film.sketchVersion},null,2)+'\n');
    }
    if(film.scenePlan)await add('index.html',scenePage(film));
    for(const item of ['srt','vtt','script']){
      const content=deliveryText(film,item);
      if(content.trim())await add(item==='script'?'script.txt':'captions.'+item,content);
    }
    await writeZip(destination, ['.'], { cwd: project, recursive: true, signal });
    return {path:destination,type:kinds.zip};
  }finally{await rm(scratch,{recursive:true,force:true});}
}
