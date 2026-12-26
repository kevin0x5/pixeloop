import { audibleWindows } from './composition-audio-analysis.mjs';
import { mixPcm } from './composition-quality.mjs';

export const speechPolicy=5;
const round=value=>Number(value.toFixed(3));
const written=text=>text?.normalize('NFKC').replace(/[\p{P}\p{Z}\s]/gu,'')??'';

function placement(track,asset,captions){
  const recognized=track.role==='narration'||track.narrationText||asset?.narration||asset?.sceneSpeech||
    /^narration-[0-9a-f]+$/.test(asset?.id??'');
  if(!recognized||track.role&&track.role!=='narration')return [];
  if(asset?.narration?.length){
    return asset.narration.map(({start,end,text,language,tempo,anchors})=>({from:start,to:end,text,language,tempo,anchors,basis:'generated'}));
  }
  if(track.narrationText)return [{from:track.offset,to:track.offset+track.duration,text:track.narrationText,
    language:track.narrationLanguage,basis:'track'}];
  const inside=captions.filter(cue=>cue.start>=track.start-.08&&cue.end<=track.start+track.duration+.08);
  if(inside.length)return inside.map(cue=>({from:track.offset+cue.start-track.start-.06,
    to:track.offset+cue.end-track.start+.08,text:cue.text,language:asset?.sceneSpeech?.language,basis:'captions'}));
  return [{from:track.offset,to:track.offset+track.duration,basis:'track'}];
}

// Measure the same gain, pan and ducking as the export in 20 ms stereo windows.
async function mixedPower(input,tracks){
  if(!tracks.some(track=>track.gain>0))return [];
  const pcm=await mixPcm({...input,tracks,rate:8000,channels:2});
  const width=320,steps=Math.ceil(pcm.length/(4*width)),power=new Float64Array(steps);
  for(let i=0;i<steps;i++){
    const start=i*width,end=Math.min(pcm.length/4,start+width);
    let energy=0;
    for(let j=start;j<end;j++)energy+=pcm.readFloatLE(4*j)**2;
    power[i]=energy/(end-start);
  }
  return power;
}

// A sentence average hides short conflicts. Count active syllables only,
// so breaths, single peaks and silence in an imported take do not trigger repairs.
function maskedWords(voice,gain,bed,from,to) {
  const first=Math.max(0,Math.floor(from*50)), end=Math.min(voice.length,Math.ceil(to*50));
  if(!bed.length || end-first<7 || !gain)return [];
  const active=voice.slice(first,end).filter(x=>x>=1e-6).sort();
  const threshold=Math.max(1e-6,(active[Math.floor((active.length-1)*.97)]??0)*.0025);
  const conflicts=[];
  for(let i=first;i+7<=end;i+=2) {
    let v=0,b=0,count=0,buried=0,begin,stop;
    for(let j=i;j<Math.min(end,i+10);j++){
      if(voice[j]<threshold)continue;
      const level=voice[j]*gain*gain, other=bed[j]??0;
      if(other>level*4)buried++;
      begin??=j;
      stop=j+1;
      v+=level;b+=other;count++;
    }
    if(count<6 || buried<4 || b<8*v || b/count<1e-5)continue;
    const marginDb=round(10*Math.log10(v/b));
    const prev=conflicts.at(-1);
    if(prev&&begin/50<=prev.to+.04){
      prev.to=stop/50;
      prev.marginDb=Math.min(prev.marginDb,marginDb);
    }else conflicts.push({from:begin/50,to:stop/50,marginDb});
  }
  return conflicts;
}

function lineMix(voice,gain,bed,from,to,pauses){
  let count=0,foreground=0,background=0,pause=0;
  for(let i=Math.floor(from/.02);i<Math.ceil(to/.02);i++){
    const at=(i+.5)*.02;
    while(pauses[pause]&&pauses[pause].to<=at)pause++;
    if(pauses[pause]&&at>=pauses[pause].from)continue;
    foreground+=voice[i]??0;background+=bed[i]??0;count++;
  }
  const db=sum=>sum&&count?round(10*Math.log10(sum/count)):null;
  const voiceDbfs=db(foreground*gain*gain),backgroundDbfs=db(background);
  const marginDb=voiceDbfs!==null&&backgroundDbfs!==null?round(voiceDbfs-backgroundDbfs):null;
  const status=voiceDbfs===null||voiceDbfs< -58?'quiet':marginDb!==null&&marginDb< -14?'masked':'clear';
  const conflicts=status==='clear'?maskedWords(voice,gain,bed,from,to):[];
  return {status:conflicts.length?'partial':status,voiceDbfs,backgroundDbfs,marginDb,
    ...(conflicts.length&&{conflicts})};
}

async function mixLanes(input,placed){
  const lanes=[],index=new Map();
  for(const track of [...placed].sort((a,b)=>a.start-b.start)){
    let lane=lanes.find(item=>item.end<=track.start+.000001);
    if(!lane){lane={tracks:[],end:0};lanes.push(lane);}
    lane.tracks.push(track);lane.end=track.start+track.duration;index.set(track,lane);
  }
  for(const lane of lanes){
    // A uniform gain gives the source envelope even when the authored track is muted.
    // Per-track gain is applied to the measured power inside its own placement.
    lane.power=await mixedPower(input,lane.tracks.map(track=>({...track,gain:1})));
    lane.envelope=lane.power.map(Math.sqrt);
  }
  return index;
}

// A caption can represent a whole utterance or consecutive pieces of it.
// Assign each occurrence once, preferring temporal overlap for repeated text.
export function matchCaptions(lines,captions){
  const candidates=[],matched=new Map(),recognized=new Set(),used=new Set();
  const texts=captions.map(cue=>written(cue.text));
  for(const line of lines){
    if(!line.text||line.basis==='captions'||!(line.sourceAudible??line.audible))continue;
    const target=written(line.text);
    if(!target)continue;
    for(let first=0;first<texts.length;first++){
      let joined='';
      for(let last=first;last<texts.length;last++){
        joined+=texts[last];
        if(!target.startsWith(joined))break;
        if(joined!==target)continue;
        const cues=captions.slice(first,last+1);
        const covered=cues.reduce((n,c)=>n+Math.max(0,Math.min(c.end,line.to)-Math.max(c.start,line.from)),0);
        const distance=Math.abs(cues[0].start-line.from)+Math.abs(cues.at(-1).end-line.to);
        recognized.add(line);candidates.push({line,first,last,covered,distance});break;
      }
    }
  }
  candidates.sort((a,b)=>b.covered/(b.line.to-b.line.from)-a.covered/(a.line.to-a.line.from)||a.distance-b.distance);
  for(const item of candidates){
    if(matched.has(item.line))continue;
    let free=true;
    for(let i=item.first;i<=item.last;i++)if(used.has(i)){free=false;break;}
    if(!free)continue;
    matched.set(item.line,item);
    for(let i=item.first;i<=item.last;i++)used.add(i);
  }
  return {matched,recognized};
}

export async function measureSpeech({root,timeline,assets,ffmpeg,signal}){
  const byPath=new Map(assets.map(asset=>[asset.path,asset]));
  const captions=timeline.captionChecks?.cues??[];
  const windows=[];
  for(const track of timeline.audio){
    for(const part of placement(track,byPath.get(track.src),captions)){
      const from=Math.max(track.offset,part.from),to=Math.min(track.offset+track.duration,part.to);
      if(to>from)windows.push({...part,from,to,track});
    }
  }
  const placed=new Set(windows.map(item=>item.track));
  const input={root,duration:timeline.duration,ffmpeg,signal};
  const [lanes,bed]=placed.size?await Promise.all([mixLanes(input,placed),
    mixedPower(input,timeline.audio.filter(track=>!placed.has(track)))]):[new Map(),[]];
  const lines=[];
  for(const part of windows){
    const {track,text,language,tempo,anchors,basis}=part;
    const time=value=>round(track.start+value-track.offset);
    const lane=lanes.get(track);
    const [span]=audibleWindows(lane.envelope,[{from:time(part.from),to:time(part.to)}]);
    const from=round(span?.from??time(part.from)),to=round(span?.to??time(part.to));
    const quiet=span?.quiet.map(gap=>({from:round(gap.from),to:round(gap.to)}))??[];
    const mix=lineMix(lane.power,track.gain,bed,from,to,quiet);
    const count=(text?.match(/\p{Script=Han}/gu)??[]).length;
    const words=(text?.match(/[\p{Script=Latin}\p{N}]+(?:['’][\p{Script=Latin}]+)*/gu)??[]).length;
    const unit=count>words?'han':words?'word':null;
    const units=unit==='han'?count:words;
    const aligned=anchors?.map(anchor=>anchor.status==='candidate'&&span&&anchor.from>=part.from&&anchor.to<=part.to?
      {...anchor,from:time(anchor.from),to:time(anchor.to)}:{phrase:anchor.phrase,status:'unresolved'});
    lines.push({from,to,sourceAudible:!!span,audible:!!span&&mix.status==='clear',mix,basis,
      ...(quiet.length&&{quiet}),...(text&&{text}),...(language&&{language}),...(tempo&&{tempo}),
      ...(aligned?.length&&{anchors:aligned}),...(unit&&span&&to>from&&{unit,units,rate:round(units/(to-from))})});
  }
  return speechReport(lines,captions,timeline.fps,timeline.duration);
}

export function speechReport(input,captions,fps,duration){
  const lines=[...input].sort((left,right)=>left.from-right.from||left.to-right.to);
  const findings=[];
  const byUnits=Object.groupBy(lines.filter(line=>line.rate&&(line.units??0)>=7),line=>[line.language??'',line.unit].join(':'));
  function flag(kind,from,to,observation,revision,{strong=true,seconds}={}){
    if(to<=from)return;
    findings.push({id:`${kind}-${Math.round(from*fps)}-${Math.round(to*fps)}`,kind,from:round(from),to:round(to),
      at:round((from+to)/2),strong,observation,revision,...(seconds!==undefined&&{seconds:round(seconds)})});
  }
  const {matched,recognized}=matchCaptions(lines,captions);
  for(const line of lines){
    const {from,to,unit,rate,language,tempo}=line;
    const group=byUnits[[language??'',unit].join(':')]??[];
    const rates=group.map(item=>item.rate).sort((left,right)=>left-right);
    const typical=rates[Math.floor((rates.length-1)/2)];
    const quick=group.length>=4&&(line.units??0)>=9&&rate>=typical*1.25&&rate-typical>=(unit==='han'?1.1:.8);
    if(tempo>=1.45||quick){
      const estimate=unit==='han'?'字':'词';
      flag('pace',from,to,tempo>=1.45?`本句合成时压缩到 ${tempo} 倍语速。`:
        `本句约 ${rate.toFixed(1)} ${estimate}/秒，同组句子中位数约 ${typical.toFixed(1)} ${estimate}/秒。`,
      '实际听审语速，优先缩短台词或调整镜头时长，保留自然重音。');
    }
    if(line.mix?.status==='partial'){
      for(const conflict of line.mix.conflicts){
        flag('mix',conflict.from,conflict.to,`短句内人声一度比背景低 ${-conflict.marginDb} dB。`,
          '只在这段发声时放轻背景或提示音，保留相邻的停顿和节拍。',{strong:conflict.marginDb<=-12});
      }
    }else if(line.mix&&line.mix.status!=='clear'&&(line.sourceAudible||line.text)){
      const message=line.mix.status==='masked'?`按最终增益，人声比同窗背景低 ${Math.abs(line.mix.marginDb).toFixed(1)} dB。`:
        line.mix.voiceDbfs===null?'已安排旁白的时段没有人声输出。':`按最终增益，人声低至 ${line.mix.voiceDbfs.toFixed(1)} dBFS RMS。`;
      flag('mix',from,to,message,'回听最终混音，核对人声是否清楚；检查旁白增益与背景压低设置。');
    }
    if(recognized.has(line)){
      const match=matched.get(line);
      if(!match)flag('sync',from,to,'相同文字的字幕已对应另一处发声，本句缺少独立的显示区间。','核对重复台词和字幕的出现顺序。');
      else if(!match.covered||to-from-match.covered>Math.max(.24,2/fps)){
        const start=captions[match.first].start,end=captions[match.last].end;
        flag('sync',Math.min(from,start),Math.max(to,end),
          `实际发声 ${from.toFixed(2)}–${to.toFixed(2)} 秒，匹配字幕 ${start.toFixed(2)}–${end.toFixed(2)} 秒，有发声落在对应字幕外。`,
          '用实测发声起止对齐字幕，并回看本句对应动作。');
      }
    }
  }
  const audible=lines.filter(line=>line.audible||line.mix?.status==='partial');
  const pauses=[];
  const addPause=(from,to)=>{
    const seconds=to-from;
    if(seconds>=.15)pauses.push({from,to,seconds:round(seconds)});
    if(seconds>=1.35)flag('pause',from,to,`旁白有 ${seconds.toFixed(2)} 秒没有检测到发声。`,
      '连续播放检查是否是有意的转场或停顿。返工后复测相邻句及整条旁白。',{seconds});
  };
  for(const line of audible)for(const quiet of line.quiet??[])addPause(quiet.from,quiet.to);
  let end=audible[0]?.to;
  for(const line of audible.slice(1)){
    addPause(end,line.from);
    end=Math.max(end,line.to);
  }
  const tail=end===undefined?null:round(duration-end);
  const paceSections=[];
  const allPace=Object.groupBy(lines.filter(line=>line.rate),line=>[line.language??'',line.unit].join(':'));
  for(const group of Object.values(allPace)){
    if(group.length<6)continue;
    const sections=Array.from({length:3},(_,index)=>{
      const chunk=group.slice(Math.floor(index*group.length/3),Math.floor((index+1)*group.length/3));
      return {from:chunk[0].from,to:chunk.at(-1).to,rate:round(chunk.reduce((sum,line)=>sum+line.units,0)/
        chunk.reduce((sum,line)=>sum+line.to-line.from,0))};
    });
    const [opening,middle,ending]=sections;
    const unit=group[0].unit;
    paceSections.push({unit,language:group[0].language,sections});
    if(ending.rate>=opening.rate*1.05&&ending.rate>=middle.rate*1.05&&ending.rate-opening.rate>=(unit==='han'?.2:.15)){
      const strong=ending.rate>=opening.rate*1.2&&ending.rate>=middle.rate*1.12&&ending.rate-opening.rate>=(unit==='han'?.65:.45);
      flag('pace',ending.from,ending.to,`后段估算语速约 ${ending.rate.toFixed(1)} ${unit==='han'?'字':'词'}/秒，前段约 ${opening.rate.toFixed(1)}。`,
        '连续比较前后段的听感。检查片尾是否因赶时长而挤快，优先调句子长度与画面节拍。',{strong});
    }
  }
  // A dense closing instruction can compete with reading the end card even at normal delivery speed.
  const closing=audible.at(-1);
  if(closing?.unit==='han'&&closing.text&&/(搜索|扫码|扫描|点击|下载|关注|打开|搜尋|掃碼|點擊|下載|打開)/u.test(closing.text)){
    const earlier=audible.slice(0,-2).filter(line=>line.unit===closing.unit&&line.units>0).map(line=>line.units).sort((a,b)=>a-b);
    const typical=earlier[Math.floor(earlier.length/2)];
    if(!findings.some(item=>item.kind==='pace'&&item.from===round(closing.from)&&item.to===round(closing.to))&&
        earlier.length>=3&&closing.from>=duration*.65&&closing.units>=18&&closing.units>=1.6*typical){
      flag('pace',closing.from,closing.to,`片尾行动提示有 ${closing.units} 字，之前单句的中位数为 ${typical} 字。`,
        '在手机宽度看一遍片尾，确认观众能同时辨认入口、听清行动提示。删减重复说明，保留事实和必要条件。',{strong:false});
    }
  }
  return {policy:speechPolicy,lines,pauses:pauses.sort((left,right)=>left.from-right.from),tail,
    maxPause:Math.max(0,...pauses.map(item=>item.seconds)),paceSections,findings};
}

export function speechRepairIssues(before,after,scope){
  const issues=[];
  const targets=scope.targets.filter(item=>item.speechKind);
  for(const item of after.findings.filter(finding=>finding.strong)){
    const sameKind=targets.filter(target=>target.speechKind===item.kind);
    if(!sameKind.length)continue;
    const inside=sameKind.some(target=>item.from<target.end/scope.fps&&item.to>target.start/scope.fps);
    const existed=before.findings.some(prior=>prior.kind===item.kind&&prior.strong&&
      Math.abs(prior.from-item.from)<.2&&Math.abs(prior.to-item.to)<.2);
    if(inside||!existed)issues.push(`${item.from.toFixed(2)}–${item.to.toFixed(2)} 秒：${inside?'返工目标仍有异常。':'返工后其他位置出现同类异常。'}${item.observation}`);
  }
  return issues;
}
