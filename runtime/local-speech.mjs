// Opt-in, offline evidence for the first picture cut. The installer is never
// invoked here. Keep user audio and tentative words out of process arguments.
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {lstat,readFile,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {promisify} from 'node:util';
import {workspaceAsset} from './composition-files.mjs';
import {cantoneseCue,limitsSubject} from './material-vernacular.mjs';
import {noiseBreaks,possibleVoice} from './speech-gaps.mjs';
import {rememberReadings} from './heard-words.mjs';
import {interviewWindows,voiceTurns} from './voice-turns.mjs';
import {movingFloor} from './moving-floor.mjs';
import {dualMono,noiseEvidence,sharedSpans} from './mono-recovery.mjs';
import {focusVoice} from './voice-focus.mjs';
import {steadyTones} from './room-tone.mjs';
import {filledGaps,reduceFloor} from './voice-floor.mjs';
import {analysisCopy,liftQuietSpeech,timingLevels} from './recording-evidence.mjs';
import {recordingInput,speechActivity} from './recorded-voice.mjs';
import {pcmWave} from './spoken-delivery.mjs';
import {readSrt} from './timed-script.mjs';

const run=promisify(execFile);
const sha=data=>createHash('sha256').update(data).digest('hex');
// Only these pinned, mutually exclusive weights can use the bundled adapter.
// Select the filename here, never from a path supplied by an installation.
const models=new Map([
  ['818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7',['tiny.bin',32152673]],
  ['422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',['base.bin',59707625]]
]);
const previousWrapper='95c07cd3029c88c772c94952be9552aaaa50841afbc0b29d80b94e645433cbf7';
const sourceHash='7ab15dc88022d2425ad94dcffd8abbf1b6d7018089b4e48d6b40780738e0b445';
const rate=16000;
export function keepOrder(brief){
  const request=String(brief??'').replace(/順/gu,'顺').replace(/上傳/gu,'上传').replace(/檔名/gu,'文件名')
    .replace(/相片|相(?=嘅?顺序)|圖片/gu,'图片').replace(/嘅顺序/gu,'的顺序')
    .replace(/(?:唔好|莫|咪|勿要|弗要|毋通)(?:打亂|打乱|調整|调整|改動|改动|改)/gu,'不要改动').replace(/(?:照返|照著|照着)/gu,'按照')
    .replace(/(?:唔好|咪|毋通|弗要|甭|莫|勿要|別)(?:按|照)(?:照|返)?/gu,'不要按')
    .replace(/(?:不要|不必|不用|无需|不|别)按(?:照)?(?:上传|原|文件名|给定|图片|素材|发送)(?:的)?顺序/gu,'');
  return /按(?:照)?(?:上传|原|文件名|给定|图片|素材|发送)(?:的)?顺序|(?:不要|别|不用|无需|禁止)(?:调整|重排|改变|改动|打乱)(?:图片|照片|素材|原有|原来)?(?:的)?顺序|顺序(?:保持不变|不变|不要改|别改)|保留(?:原始|上传|原有|原来)(?:的)?顺序|keep (?:the )?(?:original |upload )?order/i.test(request);
}
export function shouldListen(brief,count,env=process.env,diagram=false){
  if(env.PIXELOOP_ASR_DISABLE==='1'||keepOrder(brief)||
     /(?:唔好|唔使|毋須|毋使|毋通|弗要|勿要|咪|免|別|别|不要|无需|不必|不用|禁止|关闭|關閉|禁用|停用|不开启|跳过|跳過|甭|莫).{0,6}(?:轉寫|转写|語音辨識|语音辨识|轉(?:做|成)?文字|转(?:做|成)?文字|聽寫|听写|識別語音|识别语音|語音識別|语音识别|ASR)/iu.test(brief)||
     /(?:no|without|skip|disable|turn off|do not use|don't use) (?:local )?(?:speech recognition|transcription|asr)|(?:do not|don't|never) transcribe/iu.test(brief))return false;
  return !!env.PIXELOOP_ASR_MODEL||count>1||diagram;
}

export async function speechReader(env=process.env){
  if(env.PIXELOOP_ASR_DISABLE==='1')return;
  const model=env.PIXELOOP_ASR_MODEL;
  if(model){
    if(!isAbsolute(model)||!(await lstat(model)).isFile())throw Error('Invalid local model');
    return {model,binary:env.PIXELOOP_ASR_BIN||'whisper-cli',external:true};
  }
  const home=env.PIXELOOP_ASR_HOME||join(homedir(),'.local/share/pixeloop/speech-v1');
  if(!isAbsolute(home))throw Error('Invalid reader directory');
  let parent;
  try{parent=await lstat(home);}
  catch(e){if(e.code==='ENOENT')return;throw e;}
  const trusted=s=>s.uid===process.getuid?.()&&!(s.mode&0o022);
  if(!parent.isDirectory()||!trusted(parent))throw Error('Unsafe reader directory');
  async function load(name,limit,hashOnly=false){
    const path=join(home,name),s=await lstat(path);
    if(!s.isFile()||s.size>limit||!trusted(s))throw Error('Invalid reader file');
    if(!hashOnly)return readFile(path);
    const hash=createHash('sha256');
    for await(const block of createReadStream(path))hash.update(block);
    return hash.digest('hex');
  }
  const info=JSON.parse(await load('install.json',4096));
  const spec=models.get(info.model);
  const wrapper=sha(await readFile(new URL('speech-reader.cpp',import.meta.url)));
  const reader=await load('reader',5000000,true);
  const upgrading=info.wrapper===previousWrapper&&info.upgrade?.wrapper===wrapper&&info.upgrade.reader===reader;
  if(process.platform!=='darwin'||process.arch!=='arm64'||info.format!=='pixeloop-speech-v1'||
     !spec||info.source!==sourceHash||
     ![previousWrapper,wrapper].includes(info.wrapper)||(!upgrading&&info.reader!==reader)||
     info.model!==await load(...spec,true))
    throw Error('Local reader verification failed');
  return {model:join(home,spec[0]),binary:join(home,'reader')};
}

// Stereo voice memos may have one quiet channel, or opposite polarity.
// Normalize a private mono copy, never the track heard in the film.
export function speechPCM(stereo,filter=true,profile,focus=false,interview=false){
  const voice=focus&&focusVoice(stereo);
  const mono=voice||analysisCopy(stereo);
  if(voice&&profile)profile.focused=true;
  if(!mono)return;
  const bands=[];
  let peak=0,energy=0;
  for(let i=0;i<mono.length;i+=2){
    const v=mono.readInt16LE(i);
    peak=Math.max(peak,Math.abs(v));energy+=v*v;
    if((i+2)%1280===0){bands.push(energy);energy=0;}
  }
  bands.sort((a,b)=>a-b);
  if(bands.length<10||peak<24||bands[Math.floor(.2*bands.length)]>=.8*bands[Math.floor(.95*bands.length)])return;
  if(peak<6000){
    const scale=Math.min(16,18000/peak);
    for(let i=0;i<mono.length;i+=2)mono.writeInt16LE(Math.round(mono.readInt16LE(i)*scale),i);
  }
  if(!filter){
    const noisy=filledGaps(timingLevels(mono,false));
    if(profile){
      profile.noisy=noisy;
      if(noisy&&!voice&&dualMono(stereo))profile.mono=true;
    }
    if(noisy){
      if(!possibleVoice(mono))return;
      // In a long interview there is no second pass. A global floor
      // built from several voices can erase the quietest respondent.
      if(interview&&profile?.mono&&mono.length>60*rate*2)return mono;
      reduceFloor(mono);
    }
  }
  liftQuietSpeech(mono,filter);
  return mono;
}

function plausible(text){
  const compact=text.replace(/[\s\p{P}]/gu,'');
  return text.length<=400&&/[\p{L}\p{N}]/u.test(compact)&&
    !/^[[【(（].{0,32}[\]】)）]$/u.test(text)&&!/(.{1,12})\1{3,}/u.test(compact);
}

// A noisy recording can make the decoder repeat a short loop until
// the end of the file. Discard the loop, including its first occurrence,
// without discarding unrelated sentences or filling the hole with text.
export function withoutLoops(rows){
  const text=rows.map(r=>r.text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,''));
  const drop=new Set();
  for(let period=1;period<=3;period++){
    const minimum=period===1?3:4*period;
    for(let i=0;i+minimum<=rows.length;){
      let end=i+period;
      while(end<rows.length&&text[end]===text[end-period]&&rows[end].start-rows[end-1].end<.8)end++;
      const rapid=period===1&&end-i===3&&text[i].length>=6&&rows[end-1].end-rows[i].start<=4;
      if(rapid||end-i>=4*period){
        for(let j=i;j<end;j++)drop.add(j);
        i=end;
      }else i++;
    }
  }
  // Repetitions can straddle several lines with different boundaries.
  // Require a run of four copies of the same phrase, never an isolated echo.
  for(let i=0;i+1<text.length;i++){
    const unit=/^(.{3,16}?)\1+$/u.exec(text[i])?.[1];
    if(!unit)continue;
    let end=i+1,count=text[i].length/unit.length;
    while(end<rows.length&&rows[end].start-rows[end-1].end<.8&&text[end].length&&
          text[end]===unit.repeat(Math.floor(text[end].length/unit.length))){
      count+=text[end].length/unit.length;end++;
    }
    if(count>=4)for(let j=i;j<end;j++)drop.add(j);
  }
  const repeats=new Map();
  for(const s of text)if(s.length>=6)repeats.set(s,(repeats.get(s)??0)+1);
  return rows.filter((r,i)=>!drop.has(i)&&!(repeats.get(text[i])>=4));
}

// Recognition timestamps are rough. Prefer the middle of a real breath
// when a boundary falls near its edge. Keep gaps and take offsets intact.
export function speechRows(output,take,clues,evidence){
  const rows=[],uncertain=[];
  const {duration,start:origin=0,pauses=[],pauseLengths=[]}=take;
  for(const line of output.split('\n')){
    const [a,b,c,n,words,options]=line.split('\t');
    if(!words||![a,b,c,n].every(v=>v?.trim()&&Number.isFinite(+v)))continue;
    const text=words.trim(),start=+a,end=Math.min(duration,+b);
    if(+c<0||+c>1||+n<0||+n>.76||start<0||end-start<.2||!plausible(text)||
       end<=(take.activeStart??0)||start>=(take.activeEnd??duration))continue;
    evidence?.add(origin+start,origin+end,text,+c,+n);
    if(+c<.31)continue;
    // A window-wide silence prediction can hide isolated words. Keep
    // uncertain clauses on a separate, untimed-for-editing path.
    if(+c<.4||+n>.55){
      if(clues&&uncertain.length<120&&end-start>=.5&&end-start<=12&&compactLength(text)>=3)
        uncertain.push({start:origin+start,end:origin+end,text,confidence:+c});
      continue;
    }
    if(rows.length>=120||start<(rows.at(-1)?.end??0)-.12)return [];
    const row={start:Math.max(start,rows.at(-1)?.end??0),end,text,confidence:+c};
    rememberReadings(row,words,options);
    rows.push(row);
  }
  for(let i=1;i<rows.length;i++){
    const prev=rows[i-1],next=rows[i];
    if(next.start-prev.end>.5)continue;
    const middle=(prev.end+next.start)/2;
    const gap=pauses.map((time,k)=>({time,length:pauseLengths[k]??0}))
      .filter(g=>g.length>=.28&&g.time>prev.start+.35&&g.time<next.end-.35&&
        Math.abs(g.time-middle)<=Math.min(.82,g.length/2+.19))
      .sort((a,b)=>Math.abs(a.time-middle)-Math.abs(b.time-middle))[0];
    if(gap)prev.end=next.start=gap.time;
  }
  if(clues)clues.push(...withoutLoops(uncertain));
  for(const row of rows){row.start+=origin;row.end+=origin;}
  return withoutLoops(rows);
}

// Only a stated recording language should override auto-detection.
// The reader has a shared Chinese decoder, not separate dialect models.
const regionalNames=[
  '四川','上海','河南','东北','東北','福建','重庆','重慶','湖南','山东','山東','天津','湖北',
  '陕西','陝西','云南','雲南','北京','成都','南京','武汉','武漢','温州','溫州','苏州','蘇州',
  '杭州','潮汕','潮州','客家','福州','闽南','閩南','闽东','閩東','山西','长沙','長沙','广西',
  '廣西','广府','廣府','台山','佛山','顺德','順德','汕头','汕頭','厦门','廈門','苏北','蘇北',
  '贵州','貴州','西安','青岛','青島','哈尔滨','哈爾濱','川渝','广州','廣州','广东','廣東'
];
const region=new RegExp('(?:'+regionalNames.join('|')+')(?:[话話腔]|口音)','u');
const languageName=/(?:[閩闽]方言|普通[话話]|[国國][语語]|[汉漢][语語]|[闽閩]南[语語]|[吴吳台臺湘赣贛晉晋客沪滬][语語]|中文(?:录音|录製|錄音|口播|讲解|講解)|\b(?:mandarin|hokkien|hakka|shanghainese|sichuanese|teochew)\b)/iu;
export function recordingLanguage(brief=''){
  const text=String(brief??'').normalize('NFKC');
  if(/英语|英文|英語|[日韩法德西韓][语語]|双语|雙語|双言|中英|[粵粤]英|英[粵粤]|\b(?:english|bilingual|japanese|korean)\b/iu.test(text))return 'auto';
  const cue=region.exec(text)??cantoneseCue.exec(text)??languageName.exec(text);
  if(!cue||/(?:不要|不(?:用|是)|别|唔[係系]|毋[是係]|without|not\b|don't)[^，,。]{0,5}$/iu.test(text.slice(0,cue.index)))return 'auto';
  return 'zh';
}

// A breath near the middle of a missing passage may recover an entire
// thought. Prefer strong breaks over short hesitations and bound extra
// work independently of the number of photos.
function recoveryCuts(take,rows,sparse){
  if(take.duration<4)return [];
  if(!sparse&&!rows.some(r=>r.end-r.start>6.5))return [];
  const gap=sparse?Math.min(4.1,take.duration*.35):2,selected=[];
  const breaks=(take.pauses??[]).map((time,i)=>({time,length:take.pauseLengths?.[i]??0}));
  for(const p of breaks.sort((a,b)=>b.length-a.length)){
    if(p.length<(sparse?.35:.48)||p.time<gap||take.duration-p.time<gap||
       selected.some(t=>Math.abs(t-p.time)<gap))continue;
    selected.push(p.time);
    if(selected.length>=6)break;
  }
  if(!sparse&&selected.length<rows.length)return [];
  return selected.sort((a,b)=>a-b).map(t=>Math.round(t*rate));
}

// Preserve reliable passages verbatim. Never splice a retry across an
// existing word, let a hallucinated tail overlap another take, or use
// repeated syllables to fill a long silence.
export function recoverRows(initial,split){
  if(!split.length)return initial;
  const overlaps=(a,b)=>a.start<b.end&&a.end>b.start;
  const result=initial.flatMap(row=>{
    if(row.end-row.start<=6.5)return [row];
    const parts=split.filter(p=>p.start>=row.start&&p.end<=row.end&&p.confidence>=Math.max(.55,row.confidence-.15));
    const span=row.end-row.start,coverage=parts.reduce((s,p)=>s+p.end-p.start,0)/span;
    if(parts.length>=2&&coverage>=.85)return parts;
    // A short utterance with a long leading timestamp can swallow entire
    // clauses. Replace it only if two timed passages confirm its words
    // independently and the new reading also restores missing content.
    if(span>=12&&row.confidence<.6&&compactLength(row.text)<span*2&&parts.length>=3&&coverage>=.55){
      const compact=s=>s.replace(/[\s\p{P}]/gu,'');
      // A repeated filler can make a sparse retry appear complete.
      if(new Set(parts.map(p=>compact(p.text))).size!==parts.length)return [row];
      const text=compact(row.text);
      let at=0,count=0;
      for(const part of parts){
        if(part.confidence<.62)continue;
        const next=compact(part.text);
        for(let i=0;i+5<=next.length;i++){
          const word=next.slice(i,i+5),k=text.indexOf(word,at);
          if(k<0||new Set(word).size<4)continue;
          at=k+5;count++;break;
        }
      }
      if(count>=2&&parts.reduce((s,p)=>s+compactLength(p.text),0)>=text.length*1.25)return parts;
    }
    return [row];
  });
  for(const r of split){
    if(result.some(v=>overlaps(v,r)))continue;
    if(r.confidence<.43||r.end-r.start<.45||compactLength(r.text)<2)continue;
    result.push(r);
  }
  return result.length<=120?result.sort((a,b)=>a.start-b.start):initial;
}
const compactLength=text=>text.replace(/[\s\p{P}]/gu,'').length;

async function readTake(reader,file,take,stem,ffmpeg,opts,language,clues,focus,turns){
  const input=['-nostdin','-xerror',...recordingInput(file,take.name??file),'-ss',String(take.offset??0),
    '-t',String(take.duration),'-map','0:a:0','-map_metadata','-1','-af','highpass=f=70','-ar','16000'];
  const {stdout}=await run(ffmpeg,[...input,'-ac','2','-f','s16le','pipe:1'],
    {...opts(),encoding:'buffer',maxBuffer:12*1024*1024});
  if(turns){
    const mono=analysisCopy(stdout);
    if(mono)turns.push(...voiceTurns(mono));
  }
  if(!reader)return [];
  // Explicitly configured readers may implement their own silence checks.
  const profile={};
  const pcm=speechPCM(stdout,!!reader.external,profile,focus&&!reader.external,!!turns)??(reader.external?analysisCopy(stdout):undefined);
  if(!pcm)return [];
  if(reader.external){
    await writeFile(stem+'.wav',pcmWave(pcm,rate),{mode:0o600,flag:'wx'});
    await run(reader.binary,['-m',reader.model,'-f',stem+'.wav','-l',language,'-osrt','-of',stem],opts());
    const path=stem+'.srt',s=await lstat(path);
    if(!s.isFile()||s.size>512000)return [];
    return withoutLoops(readSrt(await readFile(path,'utf8')).flatMap(({text,startMs,endMs})=>{
      const origin=take.start??0;
      const start=origin+startMs/1000,end=origin+Math.min(endMs/1000,take.duration);
      return end>start&&plausible(text)?[{start,end,text}]:[];
    }));
  }
  if(profile.focused){
    // The other speaker may have filled every pause in the unfiltered
    // take. Re-estimate breath boundaries for this decoder only.
    const {selected}=speechActivity(timingLevels(pcm,false));
    take={...take,pauses:selected.map(g=>g.at),pauseLengths:selected.map(g=>g.length/50)};
  }
  await writeFile(stem+'.pcm',pcm,{mode:0o600,flag:'wx'});
  const first=profile.mono?noiseEvidence():undefined;
  async function decode(cuts=[],lang=language,path=stem+'.pcm',evidence){
    const settings=opts();
    if(clues)settings.env={...process.env,PIXELOOP_SPEECH_OPTIONS:'1'};
    const {stdout}=await run(reader.binary,[reader.model,path,lang,...cuts.map(String)],settings);
    const uncertain=clues?[]:undefined;
    const rows=speechRows(stdout,take,uncertain,evidence);
    const result=evidence?evidence.reliable(rows):rows;
    if(clues)clues.push(...(evidence?evidence.reliable(uncertain):uncertain),...result);
    return result;
  }
  const windows=first&&turns?interviewWindows(take,turns):[];
  const initial=await decode(windows,language,stem+'.pcm',first);
  if(take.duration>60)return initial;
  // A long timestamp with only a few words can cover missed speech.
  const sparse=initial.reduce((t,r)=>t+r.end-r.start,0)<take.duration*.78||
    (profile.noisy||profile.focused)&&initial.some(r=>r.confidence<.6&&r.end-r.start>=12&&
      compactLength(r.text)<(r.end-r.start)*2&&/\p{Script=Han}/u.test(r.text));
  const cuts=recoveryCuts(take,initial,sparse);
  const loud=sparse&&(profile.noisy||profile.focused&&!cuts.length);
  const denoise=sparse&&(loud||steadyTones(pcm).length>0);
  if(!denoise&&!cuts.length)return initial;
  try{
    const zh=initial.some(r=>r.confidence>=.5&&/\p{Script=Han}{3}/u.test(r.text))&&
      !initial.some(r=>/[\p{Script=Hiragana}\p{Script=Katakana}]|[a-z]{4}/iu.test(r.text));
    if(denoise){
      // Filtering can erase quiet consonants. Keep a good first pass
      // and retry when gaps coincide with a steady background or hum.
      const path=stem+'-filtered.pcm';
      // Repeating the same broadband reduction can erase the same soft
      // consonants twice. In an unsteady mono scene also listen to the
      // high-passed original, without changing the delivered recording.
      // For narration require a persistent tone and enough real pauses
      // to fix the decoder windows. Measuring breaks on the enhanced
      // signal alone can move a word to the wrong photo.
      const narration=first&&focus&&language==='zh';
      const raw=first&&(!focus||cuts.length>=2||narration)&&analysisCopy(stdout);
      const useRaw=raw&&!focus;
      const adaptive=raw&&focus&&steadyTones(raw).length>0;
      // A steady motor masks weak consonants. Give the existing retry a
      // brighter copy of the clean signal, never the exported soundtrack.
      const brighten=narration&&adaptive;
      const copy=brighten?Buffer.from(pcm):useRaw||adaptive?raw:speechPCM(stdout,true,null,profile.focused);
      if(!copy)return initial;
      if(brighten){
        let previous=0;
        for(let i=0;i<copy.length;i+=2){
          const sample=copy.readInt16LE(i);
          const value=Math.round(2*(sample-.83*previous));
          copy.writeInt16LE(Math.max(-32768,Math.min(32767,value)),i);
          previous=sample;
        }
      }else if(adaptive)movingFloor(copy);
      const split=loud?noiseBreaks(copy,useRaw?[]:cuts,initial,take.start):[];
      if(!copy.equals(pcm)||split.length){
        await writeFile(path,copy,{flag:'wx',mode:0o600});
        const second=first?noiseEvidence():undefined;
        const filtered=await decode(split,zh?'zh':language,path,second);
        if(clues&&first&&!copy.equals(pcm))clues.push(...sharedSpans(first,second));
        return recoverRows(initial,filtered);
      }
      if(!cuts.length)return initial;
    }
    const split=await decode(cuts,zh?'zh':language);
    return recoverRows(initial,split);
  }catch(e){if(e.name==='AbortError')throw e;}
  return initial;
}

export function conversation(brief=''){
  return /(?:街[访訪]|访谈|訪談|對話|对话|交[谈談]|[倾傾][偈計计]|群聊|采访|採訪|双人|雙人|多人|每个[人聲声]|所有[人聲声]|全部[人聲声]|[两兩二2][个個位]?人|[圆圓]桌|[辩辯][论論]|\b(?:interviews?|debate|dialogue|dialog|conversation|multi[- ]speaker|(?:both|all|two|multiple) (?:speakers|voices))\b)/iu.test(brief);
}

export function focusNarration(brief=''){
  return !conversation(brief)&&!/(?:不要|不用|别|別|唔好|勿).{0,5}分[离離]|\bno separation\b/iu.test(brief);
}

export async function localTranscript(reader,root,takes,backend,dir,notes,signal,brief,clues,turns){
  if(process.env.PIXELOOP_ASR_DISABLE==='1')return [];
  const focus=focusNarration(brief);
  const boundaries=turns&&takes.length===1&&!takes[0].start&&conversation(brief)?turns:undefined;
  if(!reader&&!boundaries)return [];
  const until=Date.now()+60000;
  const opts=()=>({signal,timeout:Math.max(1,until-Date.now()),killSignal:'SIGKILL',maxBuffer:1024*1024});
  const rows=[];
  for(const [i,take] of takes.entries()){
    signal?.throwIfAborted();
    if(Date.now()>=until){notes.push('剩余录音保留原声，按停顿编排。');break;}
    const file=await workspaceAsset(root,take.path);
    try{
      const candidates=clues?[]:undefined;
      const parts=await readTake(reader,file,take,join(dir,'take-'+i),backend.ffmpeg,opts,recordingLanguage(brief),candidates,focus,boundaries);
      if((parts.length||candidates?.some(c=>c.shared))&&rows.length+parts.length<=120){
        rows.push(...parts);
        if(clues)for(const r of candidates){
          if(clues.length>=120)break;
          if(parts.includes(r)||parts.some(v=>v.start<r.end&&v.end>r.start&&
             (v.confidence>=.65||v.text===r.text||limitsSubject(v.text))))continue;
          clues.push(r);
        }
        continue;
      }
    }catch{signal?.throwIfAborted();}
    if(takes.length>1)notes.push('第 '+(i+1)+' 段录音未能可靠识别，保留原声与停顿。');
  }
  return rows;
}
