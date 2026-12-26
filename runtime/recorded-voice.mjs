import {execFile} from 'node:child_process';
import {extname} from 'node:path';
import {promisify} from 'node:util';
import {Invalid} from './domain.mjs';
import {analysisCopy,localLevels,timingLevels} from './recording-evidence.mjs';
import {wave24k} from './spoken-delivery.mjs';

const run=promisify(execFile);
const formats=new Map(['wav','mp3','aac','ogg','flac'].map(f=>['.'+f,f]));
formats.set('.m4a','mov');
formats.set('.opus','ogg');
export const voiceFile=name=>formats.has(extname(name).toLowerCase());
const limits={timeout:20000,killSignal:'SIGKILL'};

export function recordingInput(file,name){
  const format=formats.get(extname(name).toLowerCase());
  if(!format)throw new Invalid('请添加支持的讲解录音。');
  // Force a single local demuxer on every read. Never follow playlists.
  return ['-v','error','-protocol_whitelist','file','-f',format,'-i',file];
}

export function speechActivity(levels){
  const envelope=localLevels(levels);
  const gaps=[];
  let first=-1,last=-1;
  for(let i=0;i<levels.length;i++){
    if(levels[i]<=envelope[i].gate)continue;
    if(first<0)first=i;
    if(last>=0&&i-last>=14)gaps.push({at:(last+1+i)/100,length:i-last-1});
    last=i;
  }
  const selected=gaps.sort((a,b)=>b.length-a.length).slice(0,40).sort((a,b)=>a.at-b.at);
  return {first,last,envelope,selected};
}

// Stereo energy in 20 ms windows. Opposite-polarity channels must not
// disappear during analysis. All times include the original room tone.
function analyzeTake(pcm,duration){
  const original=[];
  let peak=0;
  for(let i=0;i<pcm.length;i+=1280){
    let both=0;
    const end=Math.min(i+1280,pcm.length);
    for(let j=i;j<end;j+=2){
      const sample=pcm.readInt16LE(j);
      both+=sample**2;
      peak=Math.max(peak,Math.abs(sample));
    }
    original.push(Math.sqrt(both*2/(end-i)));
  }
  // The playback fader must still be derived from both original channels.
  const ordered=[...original].sort((a,b)=>a-b);
  const loud=ordered[Math.floor(.96*ordered.length)]??0;
  const gate=Math.max(12,Math.min(loud*.22,Math.max(loud*.065,(ordered[Math.floor(.08*ordered.length)]??0)*1.8)));
  const active=ordered.filter(v=>v>gate);
  if(active.length<2)throw new Invalid('没有检测到清晰的声音，请检查录音或换一个文件。');
  const mono=analysisCopy(pcm);
  const measured=mono&&timingLevels(mono);
  const levels=measured?.some(level=>level>gate)?measured:original;
  const {first,last,envelope,selected}=speechActivity(levels);
  if(first<0)throw new Invalid('没有检测到清晰的声音，请检查录音或换一个文件。');
  // Keep only well separated local energy peaks. An accent is a timing
  // hint for a reveal, never a word boundary or a transcription.
  const accents=[];
  for(let i=1;i+1<levels.length;i++){
    const v=levels[i];
    if(v<=envelope[i].gate*2||v*envelope[i].boost<loud*.62||v<levels[i-1]||v<=levels[i+1])continue;
    const previous=accents.at(-1);
    if(previous&&i-previous.frame<18){
      if(previous.v<v)accents[accents.length-1]={frame:i,v};
    }else accents.push({frame:i,v});
  }
  const emphasis=accents.sort((a,b)=>b.v-a.v).slice(0,96).map(a=>a.frame/50).sort((a,b)=>a-b);
  // One static fader per take keeps breaths and dynamics intact. Leave
  // ordinary levels alone, limit peak gain and never rewrite the source.
  const speech=active[Math.floor(active.length*.8)]/32768;
  const adjustment=speech<.06||speech>.15 ? .09/speech : 1;
  const gain=Number(Math.min(4,.85*32768/peak,adjustment).toFixed(4));
  return {duration,emphasis,activeStart:first/50,activeEnd:Math.min(duration,(last+1)/50),gain,
    pauses:selected.map(g=>g.at),pauseLengths:selected.map(g=>g.length/50)};
}

export async function readRecording(file,name,{ffmpeg,ffprobe,signal}){
  const input=recordingInput(file,name);
  const opts={...limits,signal};
  try{
    const info=await run(ffprobe,[...input,'-show_entries','stream=codec_type,duration:stream_disposition=attached_pic','-of','json'],opts);
    const {streams}=JSON.parse(info.stdout);
    if(streams.filter(s=>s.codec_type==='audio').length!==1||
       streams.some(s=>s.codec_type==='video'&&!s.disposition?.attached_pic))
      throw new Invalid('请选择一条独立的讲解录音。');
    const {stdout}=await run(ffmpeg,['-nostdin','-xerror',...input,'-map','0:a:0','-t','181','-ac','2','-ar','16000',
      '-f','s16le','pipe:1'],{...opts,encoding:'buffer',maxBuffer:12*1024*1024});
    if(!stdout.length)throw new Invalid('没有读到录音内容。');
    let duration=stdout.length/64000;
    // AAC in an M4A container often decodes a padded last packet. Respect
    // its declared playback length only within that final packet.
    const declared=Number(streams.find(s=>s.codec_type==='audio').duration);
    if(extname(name).toLowerCase()==='.m4a'&&declared>0&&duration>=declared&&duration-declared<.08){
      duration=declared;
    }
    if(duration>180)throw new Invalid('讲解录音超过 3 分钟，请分段制作。');
    return analyzeTake(stdout.subarray(0,Math.ceil(duration*16000)*4),duration);
  }catch(error){
    signal?.throwIfAborted();
    if(error instanceof Invalid)throw error;
    throw new Invalid('无法读取讲解录音，请检查文件是否完整，或换用 WAV、MP3、M4A。');
  }
}

// Audition the isolated take with its initial fader. Re-encode only on
// demand so a browser can play any accepted codec without receiving tags.
export async function audition(file,take,ffmpeg,signal){
  try{
    const {stdout}=await run(ffmpeg,['-nostdin','-xerror',...recordingInput(file,take.name),'-map','0:a:0',
      '-t',String(Math.min(take.duration,180)),'-af','volume='+(take.gain??1),
      '-ac','2','-ar','24000','-f','s16le','pipe:1'],
      {...limits,signal,encoding:'buffer',maxBuffer:18*1024*1024});
    // Only pass decoded samples to the player. Voice-memo tags can include personal details.
    if(!stdout.length||stdout.length%4)throw Error();
    return wave24k(stdout,2);
  }catch{
    signal?.throwIfAborted();
    throw new Invalid('暂时无法试听这段录音，请重新添加。');
  }
}

export function voiceDuration(pending,fps=30){
  if(pending.filter(s=>s.kind==='recording').length>60)throw new Invalid('请将讲解录音合并至 60 段以内。');
  const seconds=pending.reduce((sum,s)=>s.kind==='recording'?sum+s.duration:sum,0);
  if(seconds>180+1e-8)throw new Invalid('讲解录音合计超过 3 分钟，请分段制作。');
  return seconds?Math.max(1,Math.ceil(seconds*fps-1e-8)/fps):undefined;
}

// Asking to avoid a new voice does not turn off the supplied recording.
export function useOriginal(brief){
  const text=brief.normalize('NFKC').replace(/\n桌面创作设置 [^\n]+/gu,'');
  if(/(?:不要|不用|去除|去掉|不加|不使用|无需|不放|不保留|别用|移除)\s*(?:用|使用)?(?:我的|原始|这段|上传的|任何)?(?:录音|讲解音频|原声|人声|声音)|纯画面|(?:全片|全程|整片)静音|(?:^|[，,。 ])静音(?:版|视频|[。 ，,]|$)|\b(?:silent (?:film|video)|no audio|without (?:my |the )?recording)\b/iu.test(text))return false;
  if(/(?:只用|保留|沿用|使用|用|按|跟着)(?:我(?:的)?|这段|上传的|原始)?(?:原声|录音|声音|讲解音频)|\b(?:use|keep) (?:my|the) (?:original )?(?:voice|recording|audio)\b/iu.test(text))return true;
  return !/(?:不要|不用|去掉|不加|无需|不放)(?:任何)?(?:旁白|口播|解说)|\b(?:no|without) (?:voice[ -]?over|narration)\b/iu.test(text);
}

export function placedRecordings(assets,tracks){
  return assets.filter(a=>a.recording).map(a=>{
    const track=tracks.find(t=>t.role==='narration'&&t.src===a.path&&t.gain!==0);
    const {deferred,disabled,...meta}=a.recording;
    const take={name:a.name,path:a.path,...meta,placed:!!track};
    if(!track)return {...take,...(disabled&&{disabled}),...(deferred&&{deferred})};
    const offset=track.offset??0,length=Math.max(0,Math.min(track.duration??take.duration,take.duration-offset));
    const points=(take.pauses??[]).map((p,i)=>({at:p-offset,length:take.pauseLengths?.[i]??.6}))
      .filter(p=>p.at>0&&p.at<length);
    const clamp=t=>Math.max(0,Math.min(length,t-offset));
    return {...take,start:track.start??0,duration:length,gain:track.gain??1,
      ...(offset||length<take.duration-1e-6?{offset,originalDuration:take.duration}:{}),
      activeStart:clamp(take.activeStart??0),activeEnd:clamp(take.activeEnd??take.duration),
      ...(take.emphasis&&{emphasis:take.emphasis.filter(t=>t>=offset&&t<offset+length).map(t=>t-offset)}),
      pauses:points.map(p=>p.at),pauseLengths:points.map(p=>p.length)};
  });
}

// Keep spoken takes on the same clock, even when an author supplies
// a fresh audio array with just the background score.
export function takeTracks(assets){
  let start=0;
  return assets.map(({path,recording:{duration,gain=1}})=>{
    const track={src:path,start,duration,gain,role:'narration'};
    start+=duration;
    return track;
  });
}

export function preserveTakes(current,draft,assets,replace=false){
  const takes=assets.filter(a=>a.recording);
  if(!takes.length)return false;
  const paths=new Set(takes.map(a=>a.path));
  const personal=t=>paths.has(t?.src)&&t.role==='narration';
  const prior=(current.audio??[]).filter(personal);
  if(replace){
    if(draft.audio===undefined||draft.audio===current.audio)draft.audio=(current.audio??[]).filter(t=>!personal(t));
    return true;
  }
  let keep=prior;
  if(!keep.length){
    const waiting=takes.filter(a=>a.recording.deferred);
    if(!waiting.length||current.audio?.some(t=>t.role==='narration'))return false;
    keep=takeTracks(waiting);
    const end=keep.at(-1).start+keep.at(-1).duration;
    if(current.duration+1e-8>=end||draft.duration+1e-8<end)return false;
  }
  if(draft.audio!==undefined&&!Array.isArray(draft.audio))throw new Invalid('请提供音轨列表。');
  const audio=draft.audio??current.audio??[];
  const kept=new Set(keep.map(t=>t.src));
  const rest=audio.filter(t=>!kept.has(t?.src));
  if(rest.some(t=>t?.role==='narration'&&!current.audio?.some(old=>old.src===t.src&&old.role==='narration')))
    throw new Invalid('已有讲解录音，请保留原声。仅在明确要求更换旁白时使用 replaceRecording。',409);
  for(const t of keep){
    if((t.start??0)+(t.duration??0)>draft.duration+1e-8)
      throw new Invalid('片长不足以放下整段录音，请让画面覆盖原声。',409);
  }
  // Preserve track order and IDs for existing sound bindings.
  const inserted=new Set();
  draft.audio=audio.flatMap(t=>{
    if(!kept.has(t?.src))return [t];
    const match=keep.find(k=>k.src===t.src&&!inserted.has(k));
    if(!match)return [];
    inserted.add(match);
    return [match];
  }).concat(keep.filter(t=>!inserted.has(t)));
  return true;
}

export function originalCaptions(scenes,tracks,assets,editedNarration=false){
  const paths=new Set(assets.filter(a=>a.recording).map(a=>a.path));
  if(!tracks?.some(t=>t.role==='narration'&&t.gain!==0&&paths.has(t.src)))return scenes;
  if(editedNarration)throw new Invalid('正在使用原声录音，本次修改未保存。要改屏幕文字，请编辑字幕；要生成新旁白，请先静音或替换原声。',409);
  return scenes.map(scene=>{
    if(scene?.voiceover)
      throw new Invalid('原声已覆盖整片，无需给每个镜头再挂录音。请仅提交画面和核对过的字幕。',409);
    if(!scene||typeof scene!=='object'||Array.isArray(scene))return scene;
    // Ignore a generated read-aloud line. It is not a transcript of the supplied take.
    const {narration,...picture}=scene;
    return picture.cues?.length?{...picture,captionsOnly:true}:picture;
  });
}
