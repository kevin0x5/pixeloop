import {execFile} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {writeFile, copyFile, mkdtemp, rm} from 'node:fs/promises';
import {homedir, tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {Invalid} from './domain.mjs';

const run=promisify(execFile);
const script=fileURLToPath(new URL('./mandarin.py',import.meta.url));
const digest='b78e1ac42b852e839cceaafbe88f66806bf5860992d1d7b9a3f2ad1198427aed';
const interpreter=home=>join(home,'env',process.platform==='win32'?'Scripts/python.exe':'bin/python');

// A package is explicitly installed once. Detection never starts a server,
// fetches files or consults the current project's working directory.
export function mandarinHome(env=process.env){
  const home=env.PIXELOOP_MANDARIN_HOME??join(homedir(),'.local','share','pixeloop','mandarin-v1');
  if(!isAbsolute(home)||!existsSync(interpreter(home)))return;
  try{
    if(readFileSync(join(home,'ready'),'utf8').trim()===digest&&
      ['model.onnx','voices.bin','tokens.txt','espeak-ng-data','lexicon-zh.txt','lexicon-us-en.txt',
        'date-zh.fst','phone-zh.fst','number-zh.fst'].every(f=>existsSync(join(home,'kokoro-multi-lang-v1_1',f))))return home;
  }catch{return;}
}

export function speechEngine(requested,language,voice,explain=false){
  const selected=(requested??process.env.PIXELOOP_TTS_PROVIDER??'auto').toLowerCase();
  const auto=selected==='auto'&&explain&&language==='zh'&&(!voice||voice==='warm'||voice==='clear')&&
    !process.env.PIXELOOP_PIPER_MODEL&&!process.env.PIXELOOP_KOKORO_URL&&!process.env.PIXELOOP_COSYVOICE_URL;
  if(selected!=='mandarin'&&!auto)return requested;
  if(language!=='zh')throw new Invalid('本地普通话音色仅用于中文。请选择匹配语种的旁白。');
  if(mandarinHome())return 'mandarin';
  if(!auto)throw new Invalid('本地普通话音色还未安装。请先安装音色或选用现有语音。');
  return requested;
}

// Share a single model load across the uncached lines of the same request.
// Each waiter owns its own destination. Only the last cancellation stops a batch.
let pending=[],active=false;
async function drain(){
  if(active||!pending.length)return;
  active=true;
  const batch=pending.splice(0,60);
  const live=batch.filter(x=>!x.signal.aborted);
  for(const x of batch)if(x.signal.aborted)x.reject(x.signal.reason);
  const ctl=new AbortController();
  const stop=()=>{if(live.every(x=>x.signal.aborted))ctl.abort();};
  let folder;
  try{
    if(!live.length)return;
    const home=mandarinHome();
    if(!home)throw new Invalid('普通话音色不可用。');
    for(const x of live)x.signal.addEventListener('abort',stop,{once:true});
    folder=await mkdtemp(join(tmpdir(),'pixeloop-speech-'));
    const entries=live.map(({text,voice,rate})=>({text,sid:voice==='clear'?3:60,speed:rate}));
    await writeFile(join(folder,'lines.json'),JSON.stringify(entries),{mode:0o600});
    await run(interpreter(home),['-I',script,'read','--home',home,'--folder',folder],
      {signal:ctl.signal,timeout:60_000+live.length*45_000}).catch(()=>{
      ctl.signal.throwIfAborted();
      throw new Invalid('本地普通话合成失败，请检查音色文件和脚本长度。');
    });
    await Promise.all(live.map(async(x,i)=>{
      if(x.signal.aborted)return x.reject(x.signal.reason);
      await copyFile(join(folder,i+'.wav'),x.temp).then(x.resolve,x.reject);
    }));
  }catch(e){for(const x of live)x.reject(e);}
  finally{
    for(const x of live)x.signal.removeEventListener('abort',stop);
    if(folder)await rm(folder,{recursive:true,force:true}).catch(()=>{});
    active=false;
    if(pending.length)setTimeout(drain,10);
  }
}

export function mandarinLine(line){
  if(!['warm','clear'].includes(line.voice))throw new Invalid('本地普通话音色可选 warm 或 clear。');
  return new Promise((resolve,reject)=>{
    pending.push({...line,resolve,reject});
    if(!active&&pending.length===1)setTimeout(drain,20);
  });
}
