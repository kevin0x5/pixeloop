import { createHash, randomUUID } from 'node:crypto';
import { accessSync, constants, createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, delimiter, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { hash, RESOLUTIONS } from './domain.mjs';

const exec = promisify(execFile);
const code = fileURLToPath(new URL('./renderer.py', import.meta.url));
const evidenceCode = fileURLToPath(new URL('./template-evidence.py', import.meta.url));
const bundled = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/python/bin/python3.12';
export const rendererPython=()=>process.env.PIXELOOP_PYTHON??(existsSync(bundled)?bundled:'python3');

function executableFile(path) {
  try {
    accessSync(path, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function commandNames(name) {
  if (process.platform !== 'win32' || /\.[a-z0-9]+$/i.test(name)) return [name];
  const exts = (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean);
  return [name, ...exts.map(ext => name + ext.toLowerCase()), ...exts.map(ext => name + ext)];
}

export function resolveExecutable(command) {
  if (typeof command !== 'string' || !command.trim()) return null;
  if (command.includes('/') || command.includes('\\')) return executableFile(command) ? command : null;
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute);
  const names = commandNames(command);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = join(dir, name);
      if (executableFile(candidate)) return candidate;
    }
  }
  return null;
}

// GUI desktop apps on macOS often inherit a minimal PATH without Homebrew or
// MacPorts. Check standard install locations before falling back to PATH.
function locateMediaTool(name) {
  if (process.platform === 'darwin') {
    const standard = ['/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin', join(homedir(), '.local', 'bin')];
    for (const dir of standard) {
      const candidate = join(dir, name);
      if (executableFile(candidate)) return candidate;
    }
  }
  return resolveExecutable(name) ?? name;
}

export function rendererTools(overrides = {}) {
  return {
    python: overrides.python ?? rendererPython(),
    ffmpeg: overrides.ffmpeg ?? process.env.PIXELOOP_FFMPEG ?? locateMediaTool('ffmpeg'),
    ffprobe: overrides.ffprobe ?? process.env.PIXELOOP_FFPROBE ?? locateMediaTool('ffprobe'),
  };
}

export async function shaFile(path, signal) {
  const digest = createHash('sha256');
  for await(const chunk of createReadStream(path, signal ? { signal } : undefined)) digest.update(chunk);
  return digest.digest('hex');
}

export class Renderer {
  constructor(root) {
    this.root=root;
    Object.assign(this, rendererTools());
    this.renderIdentity=hash([this.python,this.ffmpeg,hash(readFileSync(code,'utf8'))]);
  }

  path(job,key,ext) {
    const dst=join(this.root,'media',job,`${key}.${ext}`);
    mkdirSync(dirname(dst),{recursive:true,mode:0o700});
    return dst;
  }

  asset(id) { return join(this.root,'assets',`${id}.audio`); }

  async command(job,payload,signal) {
    const name=this.path(job, `request-${randomUUID()}`,'json');
    writeFileSync(name,JSON.stringify(payload),{mode:0o600});
    try {
      const script=payload.operation==='evidence'&&payload.poster?evidenceCode:code;
      const {stdout}=await exec(this.python,[script,name],{signal,timeout:240000,maxBuffer:4*1024*1024});
      return JSON.parse(stdout);
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      throw new Error(`媒体处理失败。 ${String(error.stderr ?? error.message).split('\n').filter(Boolean).at(-1)?.slice(0,220) ?? ''}`);
    } finally { rmSync(name,{force:true}); }
  }

  async evidence(job, project, frames, key, signal) {
    const poster=this.path(job,key,'png');
    const result=await this.command(job,{operation:'evidence',manifest:project,frames,poster},signal);
    const digest=hash(result.frames.map(f=>[f.frame,f.pixel_sha]));
    return { ...result, digest, poster:key, renderer:this.renderIdentity };
  }

  async fingerprint(job,project,frames,signal) {
    return this.command(job,{operation:'evidence',manifest:project,frames},signal);
  }

  async export(job, project, kind, audio, signal) {
    const nonce=randomUUID();
    const key=`${kind}-${hash([project,audio?.sha ?? '',this.renderIdentity]).slice(0,18)}`;
    const final=this.path(job,key,'mp4');
    const file=this.path(job,`${nonce}-partial`,'mp4');
    const image=this.path(job,`${nonce}-partial`,'png');
    const audioWork=this.path(job,`${nonce}-partial`,'wav');
    if (existsSync(final) && existsSync(this.path(job,key,'png'))) {
      return { key, digest:await shaFile(final), specs:await this.inspect(final,project,signal,kind==='final'), renderer:this.renderIdentity };
    }
    try {
      await this.command(job,{operation:'export',manifest:project,ffmpeg:this.ffmpeg,output:file,poster:image,
        wav:audioWork,audio_path:audio ? this.asset(audio.id) : null,
        crf:kind==='rough'?26:project.resolution==='1080p'?16:18},signal);
      const specs=await this.inspect(file,project,signal,kind==='final');
      signal?.throwIfAborted();
      renameSync(image,this.path(job,key,'png'));
      renameSync(file,final);
      return { key,digest:await shaFile(final),specs,renderer:this.renderIdentity };
    } finally {
      for(const path of [file,image,audioWork]) rmSync(path,{force:true});
    }
  }

  async inspect(file,project,signal,full) {
    const { stdout }=await exec(this.ffprobe,['-v','error','-show_streams','-show_format','-of','json',file],{signal,timeout:20000});
    const media=JSON.parse(stdout);
    const track=media.streams.find(s=>s.codec_type==='video');
    const audio=media.streams.some(s=>s.codec_type==='audio');
    const expected=project.fps*project.duration;
    const [width,height]=RESOLUTIONS[project.resolution??'432p'];
    if (!track || Number(track.nb_frames)!==expected ||
        track.width!==width || track.height!==height ||
        track.avg_frame_rate!==`${project.fps}/1` || audio!==(project.soundtrack!=='none') ||
        Math.abs(Number(media.format.duration)-project.duration)>1/project.fps) throw new Error('导出规格复核失败。');
    if (full) await exec(this.ffmpeg,['-v','error','-xerror','-i',file,'-map','0:v:0','-map','0:a?','-f','null','-'],{signal,timeout:90000});
    return {width:track.width,height:track.height,frames:expected,fps:project.fps,duration:project.duration,audio,decode:full};
  }

  async validArtifact(job, artifact) {
    if (!artifact || artifact.renderer!==this.renderIdentity) return false;
    const path=this.path(job,artifact.key,'mp4');
    return existsSync(path) && await shaFile(path)===artifact.digest;
  }
}
