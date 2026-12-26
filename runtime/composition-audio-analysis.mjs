import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { Invalid } from './domain.mjs';
import { projectPath } from './composition-files.mjs';
import { rendererPython } from './render.mjs';

const run=promisify(execFile);
const audioTiming=fileURLToPath(new URL('./audio-timing.py',import.meta.url));

async function timingAnalysis(pcm,python,signal){
  for(const executable of new Set([process.env.PIXELOOP_NUMPY_PYTHON,python,rendererPython(),'python3'].filter(Boolean))){
    const time=AbortSignal.any([AbortSignal.timeout(18_000),...(signal?[signal]:[])]);
    const worker=spawn(executable,[audioTiming],{signal:time,stdio:['pipe','pipe','ignore']});
    const info=await new Promise((resolve,reject)=>{
      let stdout='';
      worker.stdout.setEncoding('utf8').on('data',data=>stdout+=data);
      worker.stdin.on('error',()=>{});
      worker.on('error',error=>error.code==='ENOENT'?resolve(null):reject(error));
      worker.on('close',code=>{
        if(code===42)resolve(null);
        else if(code!==0)reject(new Invalid('无法提取关键声音时标。'));
        else resolve(stdout);
      });
      worker.stdin.end(pcm);
    });
    if(info)return JSON.parse(info);
  }
  return null;
}

async function audioLevels(path,ffmpeg,signal,band,{offset=0,duration=180}={}){
  const filter=band==='bass'?['-af','lowpass=f=150']:band==='high'?['-af','highpass=f=1600']:[];
  const {stdout:pcm}=await run(ffmpeg,['-nostdin','-v','error','-protocol_whitelist','file,pipe',
    ...(offset?['-ss',String(offset)]:[]),'-i',path,'-vn',...filter,'-t',String(duration),'-ac','1','-ar','8000','-f','s16le','pipe:1'],
    {encoding:'buffer',maxBuffer:3_200_000,timeout:30_000,signal});
  const step=160, energy=[];
  for(let at=0;at+step*2<=pcm.length;at+=step*2){
    let total=0;
    for(let i=0;i<step;i++){
      const sample=pcm.readInt16LE(at+i*2);
      total+=sample*sample;
    }
    energy.push(Math.sqrt(total/step)/32768);
  }
  if(!energy.length)throw new Invalid('没有可分析的音频。');
  return {pcm,energy,floor:Math.max(.016,Math.max(...energy)*.12)};
}

export async function audibleSpan(path,ffmpeg,signal){
  return (await audibleSpans(path,ffmpeg,[{from:0,to:180}],signal))[0];
}

export async function audibleSpans(path,ffmpeg,ranges,signal){
  const {energy}=await audioLevels(path,ffmpeg,signal);
  return audibleWindows(energy,ranges);
}

export function audibleWindows(energy,ranges){
  return ranges.map(({from,to})=>{
    const offset=Math.max(0,Math.floor(from/.02+1e-8));
    const levels=energy.slice(offset,Math.ceil(to/.02-1e-8));
    const floor=Math.max(.016,Math.max(...levels)*.12);
    const first=levels.findIndex(level=>level>=floor);
    const last=levels.findLastIndex(level=>level>=floor);
    if(first<0)return null;
    const quiet=[];
    let active=first;
    for(let index=first+1;index<=last;index++){
      if(levels[index]<floor)continue;
      if(index-active>8)quiet.push({from:(offset+active+1)*.02,to:(offset+index)*.02});
      active=index;
    }
    return {from:Math.max(from,(offset+first)*.02),to:Math.min(to,(offset+last+1)*.02),quiet};
  });
}

export async function analyzeAudio(root,relative,ffmpeg,signal,python,band,window){
  const {pcm,energy,floor}=await audioLevels(join(root,projectPath(relative)),ffmpeg,signal,band,window);
  const accents=[];
  let last=-20;
  for(let i=2;i<energy.length-2;i++){
    const before=(energy[i-1]+energy[i-2])/2;
    if(i-last<12||energy[i]<floor||energy[i]<before*1.65||energy[i+1]<floor*.55)continue;
    accents.push({at:i*.02,level:Math.round(energy[i]*1000)/1000});
    last=i;
  }
  const timing=await timingAnalysis(pcm,python,signal);
  return {duration:energy.length*.02,anchors:accents.slice(0,band?2400:180),unit:'seconds',
    ...(window&&{levels:Array.from({length:Math.ceil(energy.length/5)},(_,i)=>Math.max(...energy.slice(5*i,5*i+5)))}),
    method:timing?'频谱起音与节拍估计':'音量起音候选',timingAvailable:!!timing,
    ...(timing&&{onsets:band?timing.onsets:timing.onsets.slice(0,240),beats:band?timing.beats:timing.beats.slice(0,240),tempo:timing.tempo,beatConfidence:timing.confidence,
      activity:timing.activity})};
}

// Compare registered source media before placing it in a demonstration.
// Expose differences without inferring that intelligibility has improved.
export function comparePcm(a,b){
  const length=Math.floor(Math.min(a.length,b.length)/2);
  if(length<4000)throw new Invalid('请选取至少半秒的重叠片段。');
  const levels=[];
  let aa=0,bb=0,ab=0;
  for(let i=0;i<length;){
    const end=Math.min(length,i+320);
    let x=0,y=0;
    for(;i<end;i++){
      const left=a.readInt16LE(i*2),right=b.readInt16LE(i*2);
      x+=left*left;y+=right*right;ab+=left*right;
    }
    aa+=x;bb+=y;
    levels.push({x,y});
  }
  const seconds=length/8000;
  if(Math.min(aa,bb)/length<4)return {seconds,status:'silent',needsListening:true};
  const ratio=(a,b)=>Number((10*Math.log10(Math.max(1,a)/Math.max(1,b))).toFixed(2));
  const residual=Math.sqrt(Math.max(0,1-ab*ab/(aa*bb)));
  // Time windows are chosen on the first recording only. Scaling the
  // entire signal cannot improve the difference between quiet and loud.
  levels.sort((a,b)=>a.x-b.x);
  const n=Math.max(1,Math.floor(levels.length*.2));
  const delta=part=>ratio(part.reduce((s,t)=>s+t.y,0),part.reduce((s,t)=>s+t.x,0));
  const quiet=levels.slice(0,n),loud=levels.slice(-n);
  const separated=quiet.at(-1).x<loud[0].x*.3&&quiet.at(-1).x>320*4;
  return {seconds,status:residual<.012?'same-or-scaled':'different',gainDb:ratio(bb,aa),
    residual:Number(residual.toFixed(5)),needsListening:true,
    ...(separated&&{quietDeltaDb:delta(quiet),loudDeltaDb:delta(loud)})};
}

export async function compareSourceAudio(root,path,comparison,ffmpeg,signal){
  const {path:after,from=0,afterFrom=0,duration=8}=comparison;
  if(![from,afterFrom,duration].every(Number.isFinite)||Math.min(from,afterFrom)<0||Math.max(from,afterFrom)>7200||
    duration<.5||duration>30)throw new Invalid('对照片段请选取 0.5–30 秒，起点在素材范围内。');
  const get=(file,offset)=>audioLevels(join(root,projectPath(file)),ffmpeg,signal,'full',{offset,duration});
  const [a,b]=await Promise.all([get(path,from),get(after,afterFrom)]);
  const result=comparePcm(a.pcm,b.pcm);
  return {...result,from,afterFrom,truncated:result.seconds+.025<duration};
}
