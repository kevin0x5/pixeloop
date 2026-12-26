import {describePhoto,photoDirection,subjectRuns,union as evidenceBox} from './photo-direction.mjs';
import {spokenCuts} from './spoken-cuts.mjs';
import {limitsSubject} from './material-vernacular.mjs';
import {alignScreen,screenRecording} from './material-screen.mjs';
import {integer,evidenceCenter,spokenMatch,corroborate,resolveReadings,voiceOrder,labelRuns,spokenHints} from './material-speech.mjs';
import {localChange,progression,illustrationVisits} from './material-changes.mjs';
import {keepOrder} from './local-speech.mjs';
import {guidedOrder,assembledOrder} from './material-order.mjs';
import {pictureBeats,explainShort,phoneDelivery} from './short-explainer.mjs';
import {distance,bestWindow,measureMaterials} from './material-input.mjs';
import {staticImage} from './composition-sources.mjs';
import {referenceVideo} from './composition-reference.mjs';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const clean=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');
const noWords=/不(?:加|要|用|放)(?:任何)?(?:文字|字幕|文案)|纯画面|无(?:字幕|文字)|no (?:captions|text)/i;
const noCrop=/不(?:要)?裁[切剪]|保留全图|全程全景|不(?:要)?(?:放大|运镜)|no (?:crop|zoom)/i;
const pictureNoun=/照片|图片|图像|截图|原图|(?:张|这些|那些|上传的|所附的)图(?!表|形)|相册|\b(?:photos?|stills?|pictures?|images?)\b/iu;
const clipNoun=/视频|片段|实拍|录屏|屏幕录(?:制|像)|screen ?recording|\b(?:clips?|footage|videos?)\b/iu;
const justReference=/(?:仅|只)(?:用作|用于|供|作|是|做|当)?(?:风格|构图)?参考|不要入镜|reference only/iu;
function referenceOnly(text,kind){
  return text.split(/[，,。；;！？\n]/u).some(part=>justReference.test(part)&&
    (kind.test(part)||!pictureNoun.test(part)&&!clipNoun.test(part)));
}
export function includeClips(brief){
  const text=String(brief??'').split('\n桌面创作设置 ')[0];
  if(/(?:不要|别|不|无需)(?:使用|用|剪入|加入|放入)(?:我上传的|我的|这些|这几段|这段|上传的)?(?:视频素材|视频片段|实拍|视频(?!号))(?!的|里|上)|\b(?:skip|ignore|without|do not use|don't use) (?:the |my |these |this )?(?:clips?|footage|videos?)\b/iu.test(text))return false;
  if(referenceOnly(text,clipNoun)||/参考(?:片|视频|风格|素材)|不(?:要)?(?:放入|用|加入|剪入)(?:这段)?视频|reference (?:clip|video)|remake/i.test(text))return false;
  if(screenRecording(text)){
    if(/(?:参考|不要|不用|不剪|别用|不加入|不放入|忽略).{0,10}(?:录屏|屏幕录(?:制|像))|(?:ignore|skip|reference|do not use|without).{0,12}screen ?recording/iu.test(text))return false;
    if(/(?:用|配|将|剪|截|选|从|把|拿|上传|我的).{0,20}(?:录屏|屏幕录(?:制|像))|(?:录屏|屏幕录(?:制|像)).{0,16}(?:做|剪|对齐|配|同步|演示|讲解|教程)|(?:use|cut|edit|sync|with|my) .{0,22}screen ?recordings?/iu.test(text))return true;
  }
  return /(?:用|剪|截|选|从|把|拿).{0,22}(?:视频素材|视频片段|实拍|这(?:几)?段视频|拍的(?:这段)?视频|素材视频|这些视频)|剪辑|混剪|use (?:my |these |the )?(?:clips|footage)/iu.test(text);
}

export function wantsPictures(brief,recorded=false){
  const text=String(brief??'').split('\n桌面创作设置 ')[0];
  const exclude=/(?:只参考|不用|不要|别用|不使用|无需|请勿)(?:使用|用|放入|加入|展示)?(?:我上传的|我的|上传的|这些|这(?:几|[一二三四五六七八九十\d]+)?张)?(?:照片|图片|图像|原图|截图|图(?!片|像|形|表))(?!里|上|的)|\b(?:skip|ignore|without|do not use|don't use) (?:the |my |these |this )?(?:images?|photos?|pictures?)\b/iu;
  if(referenceOnly(text,pictureNoun)||exclude.test(text))return false;
  return recorded||explainShort(text)||phoneDelivery(text)||keepOrder(text)||pictureNoun.test(text)||
    /用图|(?:把|用|拿)(?:这[些几份张段]*|上传的|我的)(?:素材|附件)|(?:做成|剪成|拼成|串成).{0,5}(?:视频|短片)|slideshow|(?:turn|make) these into/iu.test(text);
}

function digits(text){
  const numbers=new Set();
  for(const m of text.matchAll(/(?:(?<![\d.])(\d{1,2})|([零一二两三四五六七八九十]+))(?=\s*(?:个|格|件|处|组|根|块|列|排|行|只|颗|张|枚|条|层|项|dots?|cells?|items?|objects?|rows?|columns?))/giu)){
    const value=integer(m[1]??m[2]);
    if(value!==undefined)numbers.add(value);
  }
  return numbers;
}
function overlap(phrase,name){
  const a=clean(phrase),b=clean(name);
  if(a.length<2||b.length<2)return 0;
  if(a.includes(b)||b.includes(a))return Math.min(9,Math.min(a.length,b.length)+2);
  let hits=0;
  for(let i=1;i<b.length;i++)if(a.includes(b.slice(i-1,i+1)))hits++;
  return hits?Math.min(hits+1,6):0;
}
function hue([r,g,b]){
  const hi=Math.max(r,g,b),delta=hi-Math.min(r,g,b);
  if(delta<48)return;
  const h=(6+(hi===r?(g-b)/delta:hi===g?2+(b-r)/delta:4+(r-g)/delta))%6;
  return h<.32||h>5.67?'红':h<.73?'橙':h<1.21?'黄':h<2.66?'绿':h<3.25?'青':h<4.45?'蓝':'紫';
}
function match(text,item){
  const label=item.name.replace(/\.[^.]+$/,'').replace(/^(?:img|dsc|scan|photo|image|video|picture|截屏|图片|素材|微信图片)?[-_ ]*[\d _-]+/i,'');
  let score=overlap(text,label),why=score>=3?'filename':null;
  let word,group,route;
  const named=[];
  for(const w of item.words??[]){
    const tag=clean(w.text),at=clean(text).indexOf(tag);
    if(w.confidence<.52&&(tag.length<2||at<0))continue;
    const value=overlap(text,w.text);
    if(at>=0&&tag.length>=2)named.push({...w,at});
    if(value>=3&&value+1>score){word=w;score=value+1;why='text';}
  }
  const nums=digits(text);
  const multipleCounts=[...nums].filter(n=>n>=3).length>1;
  const shade=text.match(/([红橙黄绿青蓝紫])色/u)?.[1];
  const matching=item.groups.filter(g=>nums.has(g.boxes.length)&&(!shade||hue(g.rgb)===shade));
  if(matching.length===1&&!multipleCounts){
    group=matching[0];score+=shade?7:5;
    why='count';
  }
  // Trace a path only if the narration gives a direction and the labels
  // are distinct on the same still. Never infer a link from proximity.
  if(!item.video&&!group&&named.length>=2&&named.length<=6&&/从.+(?:经过|流向|到)|先.+再.+最后|from .+ to /iu.test(text)){
    const steps=named.sort((a,b)=>a.at-b.at);
    if(steps.every((w,i)=>!i||steps[i-1].at+clean(steps[i-1].text).length<=w.at)&&
       (steps.length>=3||!/经过.+到|先.+再.+最后|\bvia\b/iu.test(text))){
      route=steps.map(w=>w.box);score+=4;why='text';
    }
  }
  return {score,why,word,group,route};
}

// Maximum weight one-to-one matching, including unused images. A greedy
// first hit can take the only usable picture from a later sentence.
function assignment(scores) {
  const n=scores.length,m=scores[0].length;
  const u=Array(n+1).fill(0),v=Array(m+1).fill(0),p=Array(m+1).fill(0),way=Array(m+1).fill(0);
  for(let i=1;i<=n;i++){
    p[0]=i;
    const min=Array(m+1).fill(Infinity),used=new Set();
    let j=0;
    do{
      used.add(j);
      const row=p[j];
      let delta=Infinity,next;
      for(let k=1;k<=m;k++)if(!used.has(k)){
        const cur=-scores[row-1][k-1]-u[row]-v[k];
        if(cur<min[k]){min[k]=cur;way[k]=j;}
        if(min[k]<delta){delta=min[k];next=k;}
      }
      for(let k=0;k<=m;k++){
        if(used.has(k)){u[p[k]]+=delta;v[k]-=delta;}
        else min[k]-=delta;
      }
      j=next;
    }while(p[j]!==0);
    do{const old=way[j];p[j]=p[old];j=old;}while(j);
  }
  const result=[];
  for(let j=1;j<=m;j++)if(p[j])result[p[j]-1]=j-1;
  return result;
}

function frameSpans(places,last){
  return places.map((first,i)=>({first,frames:(places[i+1]??last)-first}));
}
function timing(speech,voice,count,fps,total){
  const base=pictureBeats(voice,count,fps,total)??frameSpans(Array.from({length:count},(_,i)=>Math.round(i*total/count)),total);
  const rows=speech.rows??[];
  if(speech.kind==='local-asr'||speech.turns?.length){
    const cuts=spokenCuts(rows,voice,base,fps,total,speech.turns);
    if(cuts)return cuts;
  }
  if(rows.length>base.length&&base.length>1&&rows.length<=120){
    // Choose complete clauses across all shots. Only fall back to a
    // mid-phrase cut if there is no feasible sequence of boundaries.
    let prior=[{index:0,first:0,cost:0,places:[0]}];
    for(let i=1;i<base.length;i++){
      const next=[];
      for(let j=i;j<=rows.length-(base.length-i);j++){
        const end=Math.ceil(rows[j-1].end*fps),start=Math.ceil(rows[j].start*fps);
        const first=clamp(base[i].first,end,start);
        if(first>total-(base.length-i)*fps)continue;
        let best;
        for(const prev of prior){
          if(j<=prev.index||j-prev.index>8||first-prev.first<fps)continue;
          const cost=prev.cost+Math.abs(first-base[i].first)/fps-
            Math.min(.7,(start-end)/fps)-Number(/[。！？.!?]$/u.test(rows[j-1].text))*.3;
          if(!best||cost<best.cost)best={index:j,first,cost,places:[...prev.places,first]};
        }
        if(best)next.push(best);
      }
      prior=next;
    }
    const best=prior.filter(p=>rows.length-p.index<=8).sort((a,b)=>a.cost-b.cost)[0];
    if(best)return frameSpans(best.places,total);
  }
  if(rows.length===base.length&&rows.length>1){
    const places=rows.map((row,i)=>{
      if(!i)return 0;
      const start=Math.ceil(row.start*fps),end=Math.ceil(rows[i-1].end*fps);
      return clamp(base[i].first,end,start);
    });
    const timed=frameSpans(places,total);
    if(timed.every(b=>b.frames>=fps))return timed;
  }
  return base;
}
// One original can be discussed several times. Keep the whole explanation
// and only switch focus between clauses when all originals are accounted for.
function followLabels(visual,rows,speech,fps,total){
  if(rows.length<2||rows.length>120||rows.length<=visual.length||visual.some(v=>v.video))return;
  const runs=labelRuns(visual,rows,speech.keys,speech.kind==='local-asr');
  if(!runs)return;
  const places=runs.map(({start,after},i)=>i?Math.ceil(Math.max(after,start-.17)*fps-1e-7):0);
  const beats=frameSpans(places,total);
  if(beats.some(b=>b.frames<fps*1.5))return;
  return {runs,beats};
}

// A two-second clip cannot fill half a long voice memo. Calculate the
// feasible interval for each cut backwards, then choose the nearest pause
// going forwards. Never move a cut across a known word or a subtitle.
function fitFootage(beats,items,rows,voice,fps,total){
  const capacity=items.map(a=>a.video?Math.max(fps,Math.floor(a.duration*fps+1e-6)):total);
  if(beats.every((b,i)=>b.frames<=capacity[i]))return beats;
  const ranges=[...beats.map(({first},i)=>{
    if(!i)return [0,0];
    let lo=0,hi=total;
    for(const row of rows){
      const start=Math.ceil(row.start*fps-1e-7),end=Math.ceil(row.end*fps-1e-7);
      if(end<=first)lo=Math.max(lo,end);
      else if(start>=first)hi=Math.min(hi,start);
      else return [first,first];
    }
    return [lo,hi];
  }),[total,total]];
  for(let i=beats.length-1;i>=0;i--){
    const [lo,hi]=ranges[i+1];
    ranges[i][0]=Math.max(ranges[i][0],lo-capacity[i]);
    ranges[i][1]=Math.min(ranges[i][1],hi-fps);
    if(ranges[i][0]>ranges[i][1])return beats;
  }
  const pauses=voice.flatMap(t=>[t.start,...(t.pauses??[]).map(p=>t.start+p)]).map(t=>Math.round(t*fps));
  const cuts=[0];
  for(let i=1;i<beats.length;i++){
    const lo=Math.max(cuts.at(-1)+fps,ranges[i][0]),hi=Math.min(cuts.at(-1)+capacity[i-1],ranges[i][1]);
    const near=clamp(beats[i].first,lo,hi);
    const pause=pauses.filter(p=>p>=lo&&p<=hi&&Math.abs(p-near)<=fps*.42)
      .sort((a,b)=>Math.abs(a-near)-Math.abs(b-near))[0];
    cuts.push(pause??near);
  }
  return frameSpans(cuts,total);
}

function scriptTiming(speech,voice,fps,total){
  if(!speech.sentences)return speech.rows??[];
  const sentences=speech.sentences;
  const weights=sentences.map(s=>Math.max(2,clean(s).replace(/[a-z]{2,}/gi,'aa').length));
  const sum=weights.reduce((a,b)=>a+b,0);
  const pauses=voice.flatMap(t=>[t.start,...(t.pauses??[]).map(p=>t.start+p)]).map(t=>Math.round(t*fps));
  const active=voice.length?Math.min(total,Math.ceil((voice.at(-1).start+voice.at(-1).duration)*fps)):total;
  const places=[0];
  let cumulative=0;
  for(let i=1;i<sentences.length;i++){
    cumulative+=weights[i-1];
    const guess=Math.round(active*cumulative/sum);
    const near=pauses.filter(p=>p>places.at(-1)+fps*.5&&Math.abs(p-guess)<Math.min(fps*.88,active/sentences.length*.35))
      .sort((a,b)=>Math.abs(a-guess)-Math.abs(b-guess))[0];
    places.push(clamp(near??guess,places.at(-1)+1,active-sentences.length+i));
  }
  if(active<sentences.length)return [];
  return frameSpans(places,active).map(({first,frames},i)=>({start:first/fps,end:(first+frames)/fps,text:sentences[i]}));
}

function sourceMatch(parts,item,speech){
  const spoken=speech.kind==='local-asr';
  const text=parts.map(r=>r.text).join(' ');
  if(!spoken&&!item.video&&limitsSubject(text))
    return spokenMatch(spokenHints(parts),item,undefined,hue);
  if(spoken)return spokenMatch(parts,item,speech.keys,hue);
  const exact=match(text,item);
  if(item.video||exact.group||exact.route||exact.word)return exact;
  const photo=spokenMatch(parts,item,undefined,hue);
  return photo.score>exact.score?photo:exact;
}

// When a long shot spans several complete statements, placing a new
// picture at the start of the shot may reveal it a full sentence early.
// Ask for one more timing pass only when a later clause has its own subject.
function alignSubjects(beats,rows,visual,speech,brief,voice,fps,total){
  if(voice.length!==1||rows.length<=beats.length||beats.length!==visual.length)return;
  const average=total/fps/beats.length;
  if(average<3||!beats.some(b=>b.frames>average*fps*1.2))return;
  const candidates=[];
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i];
    if(b.start-a.end>.6||Math.min(a.end-a.start,b.end-b.start)<average*.45||b.confidence<.5)continue;
    if(beats.some(({first,frames})=>frames>average*fps*1.2&&
        a.start*fps>=first-fps*.5&&(b.start+b.end)*fps/2<first+frames))candidates.push(i);
  }
  if(!candidates.length)return;
  const parts=rows.map(r=>[r]);
  const raw=parts.map(p=>visual.map(item=>sourceMatch(p,item,speech)));
  const hits=corroborate(raw,parts,visual,speech.keys,brief,true);
  const choices=voiceOrder(hits);
  const onsets=[];
  for(const i of candidates){
    const {matched,index}=choices[i];
    if(!matched||!['filename','text','subject','sound','view'].includes(hits[i][index].why)||
       hits[i-1][index].score>=3)continue;
    onsets.push((rows[i-1].end+rows[i].start)/2);
    // Keep a distinct earlier picture from absorbing the intervening
    // sentence simply because a new boundary is now available.
    const prior=choices[i-2];
    if(prior?.matched&&hits[i-2][prior.index].score>=4&&
       rows[i-1].start-rows[i-2].end<=.6&&hits[i-1][prior.index].score<3)
      onsets.push((rows[i-2].end+rows[i-1].start)/2);
  }
  if(onsets.length)return spokenCuts(rows,voice,beats,fps,total,onsets);
}

function combineGuide(guide,heard){
  const explicit=guide.source==='brief';
  // An old chapter title is a hint, never a reason to displace a
  // contradictory spoken label. Explicit instructions take precedence.
  const locked=guide.choices.map(c=>c.matched?c.index:null);
  if(!explicit&&voiceOrder(heard).some((c,i)=>c.matched&&heard[i][c.index].score>=4&&
     (locked[i]!=null&&locked[i]!==c.index||locked[i]==null&&locked.includes(c.index))))return;
  const matches=heard.map((row,i)=>row.map((hit,j)=>{
    if(locked[i]===j)return guide.matches[i][j];
    return locked[i]!=null||locked.includes(j)?{score:0}:hit;
  }));
  return {...guide,matches,choices:voiceOrder(matches)};
}

function sameSubjects(a,b){
  const labels=item=>(item.labels??[]).filter(l=>l.confidence>.65).map(l=>l.name).sort().join('|');
  return labels(a)===labels(b)&&(a.faces?.length??0)===(b.faces?.length??0)&&
    (a.foreground??[]).join() === (b.foreground??[]).join();
}
const useEveryPhoto=/(?:每(?:一)?张|全(?:用|部)|都(?:要|用)|all (?:the )?(?:pictures|photos|images))/iu;
function cull(inputs,notes,ordered){
  const picked=[];
  for(const input of inputs){
    const dupe=picked.findIndex(r=>!r.video&&!input.video&&r.size.every((v,i)=>Math.abs(v/input.size[i]-1)<.04)
      &&sameSubjects(r,input)&&distance(r.fingerprint,input.fingerprint)<1.65&&!localChange(r,input)&&JSON.stringify(r.groups)===JSON.stringify(input.groups)
      &&(r.words??[]).map(w=>w.text).join('')===(input.words??[]).map(w=>w.text).join(''));
    if(dupe<0||ordered)picked.push(input);
    else{
      const prior=picked[dupe];
      if(input.sharpness>prior.sharpness)picked[dupe]=input;
      notes.push('两张图非常相近，初稿采用更清晰的一张，素材均保留。');
    }
  }
  return picked;
}
function localCues(rows,first,frames,fps){
  return rows.flatMap(r=>{
    const startFrame=Math.max(0,Math.ceil(r.start*fps-1e-7)-first);
    const endFrame=Math.min(frames,Math.ceil(r.end*fps-1e-7)-first);
    if(endFrame<=startFrame)return [];
    return [{startFrame,endFrame,text:r.text,punctuation:'verbatim',sourceMs:[Math.round(r.start*1000),Math.round(r.end*1000)]}];
  });
}
function accents(voice,beat,fps){
  return voice.flatMap(t=>(t.emphasis??[]).map(s=>Math.round((s+t.start)*fps)-beat.first))
    .filter(f=>f>=0&&f<beat.frames).sort((a,b)=>a-b);
}

export function directMaterials(project,{media,speech,notes=[]}){
  const {format:{duration,fps},requirements:brief}=project;
  const voice=(project.recordings??[]).filter(r=>r.placed),total=Math.round(duration*fps);
  const ordered=keepOrder(brief);
  const visual=cull(media.map(item=>describePhoto(item,hue)),notes,ordered||useEveryPhoto.test(brief));
  if(ordered&&/按(?:照)?(?:文件名|檔名)(?:的)?[顺順]序/u.test(brief))visual.sort((a,b)=>a.name.localeCompare(b.name,'zh',{numeric:true}));
  const recognized=speech.kind==='local-asr';
  const rawRows=scriptTiming(speech,voice,fps,total);
  const rows=recognized?spokenHints(rawRows):rawRows;
  const plan={basis:speech.kind,fps,notes,shots:[],unused:[],
    ...(rows.length&&!visual.length&&{transcript:rawRows})};
  if(!visual.length)return {plan,scenes:[]};
  const count=Math.min(visual.length,24,Math.floor(total/fps));
  if(count<1)return {plan,scenes:[]};
  const untimed=!ordered&&!rows.length&&['visual','pauses'].includes(speech.kind);
  const initial=timing({rows,kind:speech.kind,turns:speech.turns},voice,count,fps,total);
  // A complete user outline still matters when the reader only recognises
  // a fragment. One named take per photo keeps the exact take boundaries.
  const takeBeats=recognized&&voice.length===count?pictureBeats(voice,count,fps,total):undefined;
  let guide=!ordered&&(untimed||recognized)?guidedOrder({brief,items:visual,voice,
    beats:takeBeats??initial,chapters:speech.chapters,fps,total,
    match:(parts,item)=>sourceMatch(parts,item,{kind:'visual'})}):undefined;
  if(guide&&recognized){
    const speechHits=guide.beats.map(({first,frames})=>{
      const lines=rows.filter(r=>(r.start+r.end)*fps/2>=first&&(r.start+r.end)*fps/2<first+frames);
      return visual.map(item=>sourceMatch(lines,item,speech));
    });
    guide=combineGuide(guide,speechHits);
  }
  const follow=!ordered&&!guide&&((!noCrop.test(brief)&&followLabels(visual,rows,speech,fps,total))||
    subjectRuns(rows,visual,(row,item)=>sourceMatch([row],item,speech),fps,total));
  let beats=guide?.beats??follow?.beats??initial;
  if(recognized&&!ordered&&!guide&&!follow)
    beats=alignSubjects(beats,rows,visual,speech,brief,voice,fps,total)??beats;
  if(guide)plan.orderSource=guide.source;
  // Extra unrelated photos should not force cutting one clearly matched
  // sentence in half. Drop an extra only if every phrase has its own anchor.
  if(recognized&&!ordered&&!guide&&rows.length>=2&&rows.length<beats.length&&
    !useEveryPhoto.test(brief)&&
    rows.length*7>=duration&&rows.every(r=>r.end-r.start>=1&&r.end-r.start<=7)){
    const simple=timing({rows},voice,rows.length,fps,total);
    if(simple.length===rows.length&&simple.every((b,i)=>b.frames>=fps&&b.frames<=fps*7&&
      (rows[i].start+rows[i].end)*fps/2>=b.first&&(rows[i].start+rows[i].end)*fps/2<b.first+b.frames)&&
      voiceOrder(rows.map(r=>visual.map(item=>{
        const hit=spokenMatch([r],item,speech.keys,hue);
        return hit.why==='context'||hit.why==='sound'?{score:0}:hit;
      }))).every(c=>c.matched))beats=simple;
  }
  if(beats.some(b=>b.frames<fps)){
    notes.push('原声片段短于一秒，需合并相邻画面。');
    return {plan,scenes:[]};
  }
  // Separate attempts can overlap. A correction can also withdraw a noun
  // from the previous row. Never recover that noun from another attempt.
  const blocked=speech.clues?.length?rawRows.filter((r,i)=>limitsSubject(r.text)||!rows[i].text):[];
  const alternateRows=recognized&&!ordered&&!follow&&!guide?(speech.clues??[])
    .filter(c=>!blocked.some(r=>r.start<c.end&&r.end>c.start)):[];
  const clues=alternateRows.filter(c=>!c.shared).map(c=>spokenHints([c])[0]);
  const centers=rows.map(r=>evidenceCenter(r,clues,speech.keys)*fps);
  const spoken=beats.map(({first,frames})=>rows.filter((r,i)=>
    centers[i]>=first&&centers[i]<first+frames));
  const phrases=spoken.map(parts=>parts.map(r=>r.text).join(' '));
  const rawMatches=guide?.matches??spoken.map(parts=>visual.map(item=>sourceMatch(parts,item,speech)));
  const alternates=beats.map(({first,frames})=>alternateRows.filter(r=>{
    const t=(r.start+r.end)*fps/2;
    return t>=first&&t<first+frames&&(r.end-r.start)*fps<=frames*1.35;
  }));
  const hints=clues.length?spoken.map((group,i)=>[...group,
    ...alternates[i].filter(r=>!r.shared).map(r=>({...spokenHints([r])[0],supportOnly:true}))]):spoken;
  let matches=ordered||follow||guide?rawMatches:corroborate(rawMatches,spoken,visual,speech.keys,brief,recognized,hints);
  if(recognized&&!ordered&&!follow&&!guide&&visual.length>1){
    const source=new Map(rows.map((row,i)=>[row,rawRows[i]]));
    const original=spoken.map(group=>group.filter(r=>r.text&&r.text===source.get(r).text).map(r=>source.get(r)));
    matches=resolveReadings(matches,original,visual,speech.keys,brief,alternates);
  }
  const choices=guide?.choices??(follow?follow.runs.map(({index})=>({index,matched:true})):
    recognized&&!ordered?voiceOrder(matches):null);
  const scores=matches.map((row,i)=>row.map(({score},j)=>
    (score>=3?score:0)+(i===j?.38:0)-.01*Math.abs(i-j)+(visual.length>beats.length?
      .32*Math.min(visual[j].sharpness/6,1)-(visual[j].contrast<5?.9:0):0)));
  const inferred=untimed&&!guide&&visual.length===beats.length&&assembledOrder(visual,brief);
  if(inferred){
    plan.orderSource='assembly';
    notes.push('按同一张图的各部分和合并画面推测顺序，未核对口播。');
  }
  const sequence=inferred||!ordered&&!follow&&!guide&&visual.length===beats.length&&
    !voiceOrder(matches).some(choice=>choice.matched)&&progression(visual,brief,rows,recognized);
  const pick=sequence||(ordered?beats.map((_,i)=>i):choices?choices.map(c=>c.index):assignment(scores));
  if(!sequence&&!ordered&&!choices){
    // The diagonal preference in the global assignment breaks ties between
    // plausible photos. It must not invert the remaining unclaimed originals.
    const free=pick.flatMap((k,i)=>matches[i][k].score<3?[i]:[]);
    const original=free.map(i=>pick[i]).sort((a,b)=>a-b);
    free.forEach((i,j)=>{pick[i]=original[j];});
  }
  if(pick.some(k=>visual[k].video))
    beats=fitFootage(beats,pick.map(k=>visual[k]),rows,voice,fps,total);
  plan.unused=media.filter(item=>!pick.some(k=>visual[k].path===item.path)).map(a=>a.path);
  const subtitles=speech.kind==='subtitles'&&!noWords.test(brief);
  if(subtitles&&rows.some(r=>Math.ceil(r.end*fps-1e-7)<=Math.ceil(r.start*fps-1e-7))){
    notes.push('有字幕短于一帧，需合并或延长原稿中的短句。');
    return {plan,scenes:[]};
  }
  const scenes=[];
  for(const [i,{first,frames}] of beats.entries()){
    const k=pick[i],item=visual[k],target=follow?.runs?.[i],text=phrases[i];
    const hit=target?.hit??(target?.tentative?{why:'sound'}:target?{word:target.word,why:'text'}:matches[i][k]);
    const strong=!sequence&&(choices?choices[i].matched:hit.score>=3&&matches[i].every((other,j)=>k===j||other.score<hit.score));
    const why=sequence?'progression':strong?hit.why:'order';
    const trustworthy=strong&&!item.video&&!recognized&&!guide;
    const spokenDetail=recognized&&!guide&&strong&&hit.word&&!item.video&&
      (target||spoken[i].some(r=>r.confidence>=.68&&clean(speech.keys?.get(r.text)?.[0]??r.text).includes(clean(hit.word.text))));
    const route=trustworthy&&hit.route;
    const groupFocus=recognized&&!guide&&strong&&!item.video&&hit.detail&&spoken[i].some(r=>r.confidence>=.60)?
      evidenceBox(hit.detail):undefined;
    const grid=trustworthy&&hit.group&&hit.group.boxes.length<=12?hit.group.boxes:undefined;
    const faces=item.faces??[],words=item.words??[];
    let focus=groupFocus??(route?evidenceBox(route):grid?evidenceBox(grid):(trustworthy||spokenDetail)&&hit.word?hit.word.box:
      faces.length?evidenceBox(faces):item.subject??item.focus);
    const small=focus[2]<.33&&focus[3]<.33&&(faces.length||item.groups.length);
    const locked=!!sequence||noCrop.test(brief)||item.video||target?.tentative;
    const visits=!guide&&!locked&&!grid&&!groupFocus&&!route&&!hit.word&&!target&&
      illustrationVisits(item,frames,fps,first,voice,spoken[i],brief);
    let motion=locked?'hold':visits?'detail':
      groupFocus?'push':grid||(trustworthy||spokenDetail)&&hit.word||small?'detail':faces.length||item.groups.length?'push':words.length?'hold':'drift';
    if(item.video)focus=[0,0,1,1];
    const id='material'+(i+1);
    const pulses=accents(voice,{first,frames},fps);
    const cues=subtitles?localCues(rows,first,frames,fps):[];
    if(cues.length>120||cues.some(c=>c.text.length>160)){
      notes.push('单镜字幕密度过高，需拆分画面后再套用原稿。');
      return {plan:{...plan,shots:[]},scenes:[]};
    }
    const photo=!visits&&!hit.word&&!grid&&!groupFocus&&!route&&photoDirection({
      item,locked,focus,frames,fps,index:i,last:i===beats.length-1,previous:scenes.at(-1)?.material.framing,cues});
    if(photo)motion=photo.motion;
    // A designed page already has its own heading. Keep all four edges
    // visible while bringing a long narrated page gently up to full size.
    const page=!item.video&&!faces.length&&words.length>=4&&
      words.some(w=>w.box[1]<.3&&clean(w.text).length>=2)&&
      words.some(w=>w.box[1]+w.box[3]>.55);
    const headerRequested=/加片名|显示片名|添加标题|show title/iu.test(brief);
    const pageMove=page&&!locked&&!headerRequested&&motion==='hold'&&!photo&&!target&&!hit.word&&
      voice.length>0&&frames>=4*fps&&!cues.length&&
      !/静止|不动|固定镜头|不要动|static|still frame/iu.test(brief);
    if(pageMove)motion='drift';
    const key=hit.word?.text;
    const anchor=(target?.hit?undefined:target)??rows.find(r=>r.start*fps>=first&&r.end*fps<=first+frames&&
      (grid?digits(r.text).has(grid.length):key&&clean(r.text).includes(clean(key))));
    const window=anchor&&!route&&anchor.end-anchor.start>=1&&anchor.end-anchor.start<frames/fps*.78
      ?[Math.max(0,Math.floor(anchor.start*fps)-first),Math.min(frames,Math.ceil(anchor.end*fps)-first)]:undefined;
    // A salient patch is not the extent of a diagram. Keep the wider
    // contrast envelope for unlabeled artwork or a small isolated detail.
    const overview=photo&&item.focus&&(!item.labels?.some(label=>label.confidence>=.5)||
      focus[2]*focus[3]<item.focus[2]*item.focus[3]*.25);
    const context=photo?evidenceBox([focus,...(overview?[item.focus]:[]),...faces,
      ...words.map(w=>w.box),...(item.subject?[item.subject]:[])]):
      groupFocus?evidenceBox([item.focus,focus,...words.map(w=>w.box),...item.groups.flatMap(g=>g.boxes)]):
      motion==='detail'&&focus===hit.word?.box&&hit.word.subject?evidenceBox([focus,hit.word.subject]):undefined;
    const direction={asset:item.path,background:item.background,size:item.size,focus,motion,
      ...(visits&&{visits}),...(sequence&&subtitles&&{captionSpace:true}),
      ...(context&&{context}),...(pageMove&&{framing:'page'}),...(photo?.framing&&{framing:photo.framing}),
      emphasis:pulses.slice(0,24),showTitle:!noWords.test(brief)&&(!page||headerRequested)&&(!!sequence||i===0&&pick[i+1]!==k)&&project.title.length<=32,
      ...(window&&{window}),
      ...(noWords.test(brief)?{}:route?{effect:'trace',markers:route.map(([x,y,w,h])=>[x+w/2,Math.min(.98,y+h+.055)])}:
        grid?{markers:grid.map(b=>[b[0]+b[2]/2,b[1]+b[3]/2]),effect:'count'}:
        trustworthy&&hit.word?{effect:/箭头|arrow/iu.test(text+' '+brief)?'arrow':/框出|圈出|框选|outline/iu.test(text+' '+brief)?'outline':'underline'}:{})};
    const scene={id,title:(!sequence&&i&&(recognized?'镜头 '+(i+1):text)||project.title).slice(0,100),frames,asset:item.path,transition:'cut',
      material:direction,...(cues.length&&{cues,captionsOnly:true})};
    let aligned;
    if(item.video){
      const lines=rows.filter(r=>r.start*fps>=first-1&&r.start*fps<first+frames);
      const sync=alignScreen(item,recognized?lines:spokenHints(lines),speech,voice,first,frames,fps);
      const best=sync??bestWindow(item.samples,item.duration,frames/fps);
      aligned=sync?.aligned;
      if(screenRecording(brief+' '+item.name)&&!/片名|标题|\btitle\b/iu.test(brief))direction.showTitle=false;
      const playable=Math.min(frames,Math.floor((item.duration-best.offset)*fps+1e-6));
      if(playable<1||frames-playable>fps*1.5){
        notes.push('视频片段不足以覆盖原声，请补充相关画面，避免长时间定格。');
        return {plan:{...plan,shots:[]},scenes:[]};
      }
      scene.layout='showcase';
      scene.excerpt={offset:best.offset,...(frames>playable&&{holdFrames:frames-playable})};
    }
    const risk=[];
    if(item.contrast<7||item.exposure<12||item.exposure>247)risk.push('low-contrast');
    const tentative=guide&&guide.source!=='brief'||why==='context'||why==='sound'||target?.tentative;
    if(tentative||sequence||(!aligned&&!strong&&!ordered)||item.pages&&!aligned)risk.push('unconfirmed');
    if(item.video&&!aligned&&why==='text'&&!(item.at>=scene.excerpt.offset&&item.at<scene.excerpt.offset+frames/fps))
      risk.push('unconfirmed');
    if(ordered&&matches[i].some(h=>h.score>=hit.score+3))risk.push('check-order');
    plan.shots.push({id,asset:item.path,first,frames,why:aligned?'screen':why,motion,focus,...(aligned&&{aligned}),
      ...((trustworthy||spokenDetail)&&hit.word&&{matchedLabel:hit.word.text.slice(0,64)}),
      ...(visits&&{regions:visits.length}),...(groupFocus&&{regions:hit.detail.length}),...(grid&&{regions:grid.length}),...(route&&{waypoints:route.length}),...(item.video&&{sampled:item.samples.length}),
      ...(scene.excerpt&&{offset:scene.excerpt.offset}),...(direction.effect&&{effect:direction.effect}),
      ...(risk.length&&{risk}),...((recognized?spoken[i].length:rows.length)&&{timed:true}),
      ...(cues.length?{subtitled:true,phrase:cues.map(c=>c.text).join(' ')}:!recognized&&text?{phrase:text.slice(0,160)}:{})});
    scenes.push(scene);
  }
  if(scenes.reduce((n,s)=>n+(s.cues?.length??0),0)>120){
    notes.push('字幕条数超过单片上限，请按句子合并。');
    return {plan:{...plan,shots:[]},scenes:[]};
  }
  if(recognized&&!ordered&&!guide&&visual.length>1){
    const unresolved=plan.shots.filter(s=>s.why==='order'&&s.risk?.includes('unconfirmed'));
    if(unresolved.length>=2){
      const times=unresolved.map(s=>+(s.first/fps).toFixed(2)).join('、');
      notes.push('第 '+times+' 秒起的画面仅按素材顺序放置。合并核对这些片段的原声与画面，保留可靠镜头。无法确认的内容不要补写字幕或局部标注。');
    }
  }
  return {plan,scenes};
}

export async function prepareMaterials(project,backend,signal,{inferClipLength=false}={}){
  const brief=project.requirements??'';
  const useClips=includeClips(brief);
  const usePictures=wantsPictures(brief,!!project.recordings?.length);
  const inputs=project.assets.flatMap(a=>usePictures&&staticImage(a.path)?[a]:
    useClips&&referenceVideo(a.path)?[{...a,video:true}]:[]);
  if(!inputs.length&&(!project.recordings?.length||(!process.env.PIXELOOP_ASR_MODEL&&!project.sources?.length)))return;
  if(project.recordings?.some(r=>!r.placed&&!r.disabled))return;
  if(inputs.length>32||inputs.filter(a=>a.video).length>6)
    return {plan:{basis:'manual',notes:['素材较多，请分组检查后选片。'],shots:[]},scenes:[]};
  const measured=await measureMaterials(project,backend,inputs,signal);
  if(!inputs.length&&['pauses','visual'].includes(measured.speech.kind))return;
  if(inferClipLength&&measured.media.length&&measured.media.every(m=>m.video)&&!project.recordings?.some(t=>t.placed)){
    // When no length is requested, never stretch short footage to the default.
    const {fps,duration}=project.format;
    const available=measured.media.reduce((n,a)=>n+Math.min(Math.floor(a.duration*fps),fps*6),0);
    project={...project,format:{...project.format,duration:Math.min(duration,Math.max(1,available/fps))}};
  }
  return directMaterials(project,measured);
}
