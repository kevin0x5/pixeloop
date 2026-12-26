import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {sourceFile} from './composition-sources.mjs';
import {conversation,keepOrder,localTranscript,shouldListen,speechReader} from './local-speech.mjs';
import {recordingInput} from './recorded-voice.mjs';
import {diagramLabels,spokenHints} from './material-speech.mjs';
import {otherLetters} from './heard-words.mjs';
import {readingTerms} from './material-subjects.mjs';
import {screenRecording,screenRate,screenWidth,screenHeight,steadyPages} from './material-screen.mjs';
import {workspaceAsset} from './composition-files.mjs';
import {rendererPython} from './render.mjs';

const run=promisify(execFile);
const here=name=>fileURLToPath(new URL(name,import.meta.url));
const options=(signal,timeout=20000)=>({signal,timeout,killSignal:'SIGKILL',maxBuffer:2*1024*1024});
async function localOCR(dir,signal) {
  if(process.platform!=='darwin')return 'system';
  const file=join(dir,'read-text');
  try{
    await run('/usr/bin/clang',['-fobjc-arc','-framework','Foundation','-framework','Vision',
      '-framework','CoreGraphics',here('material-vision.m'),'-o',file],options(signal,12000));
    return file;
  }catch{signal?.throwIfAborted();return 'system';}
}

async function speechKeys(dir,helper,speech,media,signal){
  if(helper==='system'||speech.kind!=='local-asr')return;
  const keys=[...new Set([...speech.rows.map(r=>r.text),...spokenHints(speech.rows).map(r=>r.text),...media.flatMap(m=>[
    m.name.replace(/\.[^.]+$/,''),...(m.words??[]).map(w=>w.text),...(m.pages??[]).flatMap(p=>p.words.map(w=>w.text))]),
    ...media.flatMap(readingTerms),...(speech.clues??[]).map(r=>spokenHints([r])[0].text),
    ...speech.rows.flatMap(otherLetters)])]
    .filter(s=>s.length<=512&&/\p{Script=Han}/u.test(s)).slice(0,1800);
  if(!keys.length)return;
  const path=join(dir,'words.json');
  try{
    await writeFile(path,JSON.stringify(keys),{mode:0o600,flag:'wx'});
    const {stdout}=await run(helper,[path,'keys'],options(signal,5000));
    const normalized=JSON.parse(stdout);
    if(normalized.length===keys.length)speech.keys=new Map(keys.map((s,i)=>[s,normalized[i]]));
  }catch{signal?.throwIfAborted();}
}

async function images(paths,dir,helper,backend,signal,full=true){
  if(!paths.length)return [];
  const {stdout}=await run(backend.python??rendererPython(),
    [here('material-image.py'),dir,helper,full==='spoken'?'spoken':full?'full':'quick',...paths],options(signal,full?36000:12000));
  return JSON.parse(stdout);
}

export function distance(a,b){
  if(!a||!b||a.length!==b.length)return Infinity;
  let error=0;
  for(let i=0;i<a.length;i+=2)error+=Math.abs(parseInt(a.slice(i,i+2),16)-parseInt(b.slice(i,i+2),16));
  return error*2/a.length;
}

export function bestWindow(frames,duration,hold){
  if(!frames.length||!(duration>0))return;
  // Balance usable detail and movement. Hard cuts or a dark leader
  // should not win merely because adjacent frames differ a lot.
  const score=frames.map((shot,i)=>{
    const delta=i?distance(shot.fingerprint,frames[i-1].fingerprint):0;
    const clarity=Math.min(1,shot.sharpness/7)*.5+Math.min(1,shot.contrast/54)*.5;
    const dark=shot.exposure<16||shot.exposure>244;
    return clarity+(delta>62?-.24:Math.min(.27,delta/72))-(dark?.9:0);
  });
  const span=Math.min(duration,hold);
  let best;
  for(const {at} of frames){
    const offset=Math.min(Math.max(0,duration-span),Math.max(0,at-span*.5));
    const rows=frames.map((s,i)=>({...s,score:score[i]})).filter(s=>s.at>=offset&&s.at<offset+span);
    if(!rows.length)continue;
    const value=rows.reduce((n,s)=>n+s.score,0)/rows.length+.25*Math.min(...rows.map(s=>s.score));
    if(!best||value>best.value)best={offset,value,poster:rows.sort((a,b)=>b.score-a.score)[0]};
  }
  return best;
}

async function clip(file,index,dir,helper,backend,signal,budget){
  const type=extname(file).toLowerCase()==='.webm'?'matroska':'mov';
  const input=['-v','error','-protocol_whitelist','file','-f',type];
  const {stdout}=await run(backend.ffprobe,[...input,'-select_streams','v:0','-show_entries',
    'stream=duration,width,height:format=duration','-of','json',file],options(signal));
  const {streams,format}=JSON.parse(stdout);
  const duration=Number(streams[0]?.duration??format?.duration);
  if(!Number.isFinite(duration)||duration<.3||duration>7200||!streams[0]?.width)return;
  const count=Math.max(1,Math.min(14,Math.ceil(duration*1.5)));
  const times=Array.from({length:count},(_,i)=>(i+.4)*duration/count);
  const still=async(at,label)=>{
    const path=join(dir,'v'+index+'-'+label+'.jpg');
    await run(backend.ffmpeg,['-nostdin',...input,'-ss',String(at),'-i',file,'-map','0:v:0',
      '-frames:v','1','-vf','scale=720:720:force_original_aspect_ratio=decrease','-map_metadata','-1',path],options(signal,8000));
    return path;
  };
  const paths=[];
  for(const [j,at] of times.entries())paths.push(await still(at,j));
  const samples=(await images(paths,dir,'',backend,signal,false))
    .flatMap((s,i)=>s?[{...s,path:paths[i],at:times[i]}]:[]);
  const best=bestWindow(samples,duration,3);
  if(!best)return;
  let poster;
  try{[poster]=await images([best.poster.path],dir,helper,backend,signal);}
  catch{signal?.throwIfAborted();poster={...best.poster,groups:[]};}
  if(!poster)return;
  const item={...poster,duration,samples,at:best.poster.at};
  if(!budget||budget.left<2||duration>120||duration<2)return item;
  try{
    const {stdout:buf}=await run(backend.ffmpeg,['-nostdin',...input,'-i',file,'-map','0:v:0','-t','120',
      '-vf','fps='+screenRate+',scale='+screenWidth+':'+screenHeight+':flags=area,format=gray',
      '-c:v','rawvideo','-f','rawvideo','pipe:1'],{...options(signal,10000),encoding:'buffer',maxBuffer:5*1024*1024});
    const pages=steadyPages(buf,duration,Math.min(9,budget.left));
    if(!pages.length)return item;
    budget.left-=pages.length;
    const selected=[];
    for(const [i,page] of pages.entries()){
      const sample=samples.find(s=>s.at>=page.at+.18&&s.at<page.end-.18);
      selected.push(sample?.path??await still(page.mid,'s'+i));
    }
    const labels=await images(selected,dir,helper,backend,signal);
    if(labels.every(Boolean))item.pages=pages.map(({at,end},i)=>({at,end,words:labels[i].words??[]}));
  }catch{signal?.throwIfAborted();}
  return item;
}

async function transcript(project,backend,root,dir,notes,signal,count,diagram=false){
  const {sources=[],requirements='',format}=project;
  const srt=sources.filter(s=>s.kind==='srt');
  const scripts=sources.filter(s=>['txt','md'].includes(s.kind)&&
    /口播|讲稿|逐字|文稿|旁白稿|原稿|transcript|script/i.test(s.name+' '+requirements));
  if(srt.length===1){
    const {units}=await sourceFile(root,srt[0].id);
    if(units.at(-1).endMs<=format.duration*1000+1000/format.fps)
      return {kind:'subtitles',rows:units.map(({text,startMs,endMs})=>({start:startMs/1000,end:endMs/1000,text}))};
    notes.push('字幕超出片长，已保留原稿，未截断套用。');
  }else if(srt.length>1)notes.push('有多份字幕，尚未选择其中一份。');
  if(scripts.length===1){
    const {units}=await sourceFile(root,scripts[0].id);
    const sentences=units.flatMap(u=>u.text.split(/(?<=[。？！!?])|(?<=\.)\s+|\n/u))
      .map(s=>s.trim()).filter(Boolean);
    if(sentences.length>0&&sentences.length<=120&&sentences.every(s=>s.length<=160))
      return {kind:'script',sentences};
  }
  const takes=project.recordings?.filter(r=>r.placed)??[];
  if(takes.length&&!srt.length&&!scripts.length&&shouldListen(requirements,count,process.env,diagram)){
    try{
      const reader=await speechReader();
      const turns=count>1&&takes.length===1&&!takes[0].start&&conversation(requirements)?[]:undefined;
      if(!reader&&!turns)return {kind:'pauses'};
      const clues=[];
      const rows=await localTranscript(reader,root,takes,backend,dir,notes,signal,requirements,clues,turns);
      if(rows.length||count>1&&clues.some(r=>r.shared))return {kind:'local-asr',rows,clues,...(turns?.length&&{turns})};
      if(turns?.length)return {kind:'pauses',turns};
      if(!reader)return {kind:'pauses'};
    }catch{signal?.throwIfAborted();}
    notes.push('本地转写不可用，沿用原声与停顿。');
  }
  return {kind:takes.length?'pauses':'visual'};
}

export async function measureMaterials(project,backend,assets,signal){
  const root=backend.version(project.projectId,project.versionId);
  const dir=await mkdtemp(join(tmpdir(),'pixeloop-materials-'));
  const notes=[],media=[];
  try{
    const single=assets.length===1&&!assets[0].video;
    const screen=assets.some(a=>a.video&&screenRecording(project.requirements+' '+a.name));
    let speech=single?null:await transcript(project,backend,root,dir,notes,signal,assets.length,screen);
    const budget={left:12};
    const files=await Promise.all(assets.map(a=>workspaceAsset(root,a.path)));
    const helper=assets.length?await localOCR(dir,signal):'';
    const photos=assets.flatMap((a,i)=>a.video?[]:[files[i]]);
    let details;
    try{
      // Single photos and silent albums also need the subject bounds
      // for framing. Without the system helper this remains a local scan.
      details=await images(photos,dir,helper,backend,signal,'spoken');
    }catch{
      signal?.throwIfAborted();
      // OCR is optional. A timeout should still yield an editable picture cut.
      details=await images(photos,dir,'',backend,signal);
      notes.push('图片识别未完成，已使用原图。');
    }
    if(single){
      const diagram=project.format.duration>=3&&new Set(diagramLabels(details[0]?.words).map(w=>w.text)).size>1;
      speech=await transcript(project,backend,root,dir,notes,signal,1,diagram);
    }
    for(const [i,asset] of assets.entries()){
      signal?.throwIfAborted();
      let info;
      if(!asset.video)info=details.shift();
      else try{
        const sync=screenRecording(project.requirements+' '+asset.name)&&(speech.rows?.length||speech.sentences?.length);
        info=await clip(files[i],i,dir,helper,backend,signal,sync?budget:null);
      }
      catch{signal?.throwIfAborted();}
      if(info)media.push({...asset,...info});
      else notes.push('第 '+(i+1)+' 份素材未能读取画面，已保留原文件。');
    }
    // Embedded chapter titles can identify scenes without transcribing
    // the take. Read only the fields needed, and discard them after use.
    const takes=project.recordings?.filter(t=>t.placed)??[];
    if(['pauses','local-asr'].includes(speech.kind)&&takes.length===1&&photos.length>=2&&!keepOrder(project.requirements)&&
       backend.ffprobe&&/\.(?:m4a|mp3|ogg|opus|flac|wav)$/iu.test(takes[0].name)){
      try{
        const take=takes[0],source=await workspaceAsset(root,take.path);
        const {stdout}=await run(backend.ffprobe,[...recordingInput(source,take.name),'-show_entries',
          'chapter=start_time,end_time:chapter_tags=title','-of','json'],{...options(signal,4000),maxBuffer:32768});
        const {chapters}=JSON.parse(stdout);
        if(chapters?.length===photos.length)speech.chapters=chapters;
      }catch{signal?.throwIfAborted();}
    }
    await speechKeys(dir,helper,speech,media,signal);
    return {speech,media,notes};
  }finally{await rm(dir,{recursive:true,force:true});}
}
