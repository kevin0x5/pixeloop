import { matchCaptions } from './composition-speech.mjs';

const round=time=>Number(time.toFixed(4));
const normalized=text=>String(text??'').normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu,'');

// Match observed runs on the output clock. A window ending between samples
// is not a frame-exact boundary; the next negative sample bounds the uncertainty.
function windows(samples,test,fps,lastFrame){
  const answer=[];
  let current;
  for(let index=0;index<samples.length;index++){
    const sample=samples[index];
    if(!test(sample)){current=undefined;continue;}
    if(!current){current={from:round(sample.frame/fps),to:0};answer.push(current);}
    current.to=round(Math.min(lastFrame+1,samples[index+1]?.frame??lastFrame+1)/fps);
  }
  return answer;
}

function longestPossible(samples,range,fps){
  let start=range.first,longest=0;
  for(const {frame,complete} of samples){
    if(complete!==false)continue;
    longest=Math.max(longest,frame-start);
    start=frame+1;
  }
  return Math.max(longest,range.last+1-start)/fps;
}

function readingEstimate(text){
  const han=(text.match(/\p{Script=Han}/gu)??[]).length;
  const words=(text.match(/[\p{Script=Latin}\p{N}]+(?:['’][\p{Script=Latin}]+)*/gu)??[]).length;
  return han+words<4?null:round(han*.12+words*.3);
}

export function captionTimelinePlan(film,speech){
  const cues=film.captionChecks?.cues??[];
  const sources=speech?.lines??[];
  const {matched}=matchCaptions(sources,cues);
  const byCaption=new Map();
  for(const [line,match] of matched){
    // A short masking conflict does not invalidate speech timing elsewhere.
    if(!line.audible && line.mix?.status!=='partial')continue;
    for(let index=match.first;index<=match.last;index++)
      byCaption.set(index,{line,shared:match.first!==match.last});
  }
  const stride=Math.max(1,Math.ceil(film.fps/8));
  return cues.map((cue,index)=>{
    const first=Math.ceil(cue.start*film.fps-1e-8), last=Math.ceil(cue.end*film.fps-1e-8)-1;
    const match=byCaption.get(index);
    const line=match?.line;
    const visuals=[];
    for(const check of film.factChecks??[]){
      const label=film.facts[check.key], phrase=normalized(label);
      // Only associate mentions with their actual storyboard checkpoint.
      // Brand names repeated elsewhere are not implicit simultaneity requirements.
      if(!phrase||normalized(cue.text).indexOf(phrase)<0||check.at<cue.start||check.at>=cue.end)continue;
      const existing=visuals.find(v=>v.key===check.key&&v.marker===check.marker);
      const checkpoint=Math.min(last,Math.max(first,Math.floor(check.at*film.fps+1e-8)));
      if(existing)existing.checkpoints.push(checkpoint);
      else visuals.push({key:check.key,label,marker:check.marker,kind:'fact',checkpoints:[checkpoint]});
    }
    if(cue.visualSubject)visuals.push({key:cue.visualSubject,label:cue.visualPhrase??cue.visualSubject,
      subject:cue.visualSubject,kind:'subject',checkpoints:[]});
    const frames=new Set([first,last,Math.floor((first+last)/2)]);
    const step=cue.minReadableSeconds!==undefined?1:stride;
    for(let frame=first;frame<=last;frame+=step)frames.add(frame);
    for(const visual of visuals)for(const frame of visual.checkpoints)frames.add(frame);
    const linked=cue.cue!==undefined&&Object.hasOwn(film.avCues??{},cue.cue)?film.avCues[cue.cue]:null;
    const event=linked?{id:linked.id,label:linked.label,kind:linked.kind,from:linked.frame/film.fps,to:(linked.frame+linked.lengthFrames)/film.fps}:null;
    return {index,cue,first,last,frames:[...frames].sort((a,b)=>a-b),visuals,line,shared:match?.shared,event};
  });
}

// Surface nearby checkpoints at their real times. A nearby mention explains
// their relevance, but does not establish that the fact appeared during speech.
export function linkAdjacentFacts(timing,ink,facts){
  for(const point of ink){
    const label=facts[point.key],phrase=normalized(label);
    if(!phrase)continue;
    const matches=timing.lines.filter(line=>normalized(line.text).includes(phrase))
      .map(line=>({line,gap:Math.max(line.from-point.at,point.at-line.to,0)}))
      .filter(hit=>hit.gap<=.5).sort((a,b)=>a.gap-b.gap);
    const first=matches[0];
    if(!first||point.at>=first.line.from&&point.at<first.line.to||
      matches[1]&&Math.abs(matches[1].gap-first.gap)<1e-8)continue;
    (first.line.nearbyFacts??=[]).push({label,at:point.at,visible:point.visible});
  }
}

// Runs inside the rendered composition. Named facts and subject bounds are
// evidence for finding the passage; an independent viewer assesses the action.
export function timelineVisuals(visuals,time,measureSubjects){
  const out=[];
  const subjects=visuals.filter(v=>v.kind==='subject').map(v=>v.subject);
  const observations=subjects.length?measureSubjects(subjects,time,innerWidth,innerHeight):{};
  for(const [index,v] of visuals.entries()){
    if(v.kind==='subject'){
      if(observations[v.subject]?.length)out.push(index);
      continue;
    }
    const nodes=[...document.querySelectorAll('[data-pixeloop-fact]')].filter(node=>
      node.dataset.pixeloopFact===v.marker&&node.textContent.trim().replace(/\s+/gu,' ')===v.label.trim().replace(/\s+/gu,' '));
    if(nodes.some(node=>{
      const range=document.createRange();range.selectNodeContents(node);
      const rect=range.getBoundingClientRect();
      let left=Math.max(0,rect.left),top=Math.max(0,rect.top),right=Math.min(innerWidth,rect.right),bottom=Math.min(innerHeight,rect.bottom),opacity=1;
      for(let parent=node;parent;parent=parent.parentElement){
        const style=getComputedStyle(parent);
        if(style.display==='none'||style.visibility!=='visible'||style.contentVisibility==='hidden')return false;
        opacity*=Number(style.opacity);
        if(style.overflowX==='visible'&&style.overflowY==='visible')continue;
        const box=parent.getBoundingClientRect();
        if(style.overflowX!=='visible'){left=Math.max(left,box.left);right=Math.min(right,box.right);}
        if(style.overflowY!=='visible'){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);}
      }
      return opacity>=.35&&right-left>=Math.max(2,rect.width*.8)&&bottom-top>=Math.max(2,rect.height*.8);
    }))out.push(index);
  }
  return out;
}

export function summarizeCaptionTimeline(plan,samples,fps){
  const findings=[];
  const lines=plan.map((item,index)=>{
    const {cue,line,first,last}=item,observations=samples[index];
    const readable=windows(observations,p=>p.complete===true,fps,last);
    const row={index,text:cue.text,from:cue.start,to:cue.end,readable,visuals:[],
      samplingFps:cue.minReadableSeconds!==undefined?fps:round(fps/Math.max(1,Math.ceil(fps/8))),
      ...(item.event&&{event:item.event})};
    const add=(kind,level,from,to,observation)=>findings.push({kind,level,index,from:round(from),to:round(to),observation});
    const possible=longestPossible(observations,{first,last},fps);
    const minimum=cue.minReadableSeconds??readingEstimate(cue.text);
    if(minimum!==null&&possible+1e-7<minimum){
      const required=cue.minReadableSeconds!==undefined;
      add('reading-window',required?'fail':'review',cue.start,cue.end,
        `整句持续完整显示的时间至多 ${round(possible)} 秒，${required?'工程要求':'建议复核的参考值为'} ${minimum} 秒。`);
    }else if(cue.minReadableSeconds!==undefined&&!readable.some(w=>w.to-w.from+1e-7>=minimum)){
      add('reading-window','review',cue.start,cue.end,'取样边界不足以确认工程指定的整句阅读时长，请按原帧率复核。');
    }
    if(line){
      row.speech={from:line.from,to:line.to,...(line.language&&{language:line.language})};
      if(item.shared)row.speech.shared=true;
      if(line.quiet?.length){
        const activity=[];
        let start=line.from;
        for(const gap of line.quiet){
          if(gap.to<=start||gap.from>=line.to)continue;
          if(gap.from>start)activity.push({from:start,to:gap.from});
          start=Math.min(line.to,Math.max(start,gap.to));
        }
        if(start<line.to)activity.push({from:start,to:line.to});
        row.speech.activity=activity;
      }
      const sounding=frame=>{const at=frame/fps;return at>=line.from&&at<line.to&&
        !line.quiet?.some(gap=>at>=gap.from&&at<gap.to);};
      const missing=windows(observations,p=>p.absent===true&&sounding(p.frame),fps,last);
      for(const gap of missing){
        // Require repeated absence: one missed sample must not imply a long gap.
        const missingSamples=observations.filter(p=>p.absent===true&&p.frame/fps>=gap.from-.0001&&p.frame/fps<gap.to-.0001);
        if(missingSamples.length<2||((missingSamples.at(-1).frame-missingSamples[0].frame)/fps)<.24)continue;
        add('speech-picture-gap','fail',Math.max(cue.start,gap.from-.12),Math.min(cue.end,gap.to+.12),
          '匹配的旁白仍在发声，对应字幕在多处取样帧完全消失。');
      }
    }
    for(const [slot,v] of item.visuals.entries()){
      const active=windows(observations,p=>p.visuals.includes(slot),fps,last);
      const visual={key:v.key,label:v.label,kind:v.kind,windows:active,...(v.ink?.length&&{ink:v.ink})};
      for(const ink of v.ink??[]){
        if(ink.visible===false)add('visual-occlusion','fail',Math.max(cue.start,ink.at-.5),Math.min(cue.end,ink.at+.5),
          `工程标记「${v.label}」在已约定的 ${ink.at.toFixed(2)} 秒没有可见字形。`);
        if(ink.visible===null)add('visual-ink','review',Math.max(cue.start,ink.at-.5),Math.min(cue.end,ink.at+.5),
          `画面在变化，未能确认「${v.label}」的实际字形，需连续回看。`);
      }
      const anchor=cue.visualPhrase&&v.kind==='subject' ? line?.anchors?.find(a=>a.phrase===cue.visualPhrase&&a.status==='candidate') : null;
      if(anchor)visual.speechAnchor={from:anchor.from,to:anchor.to};
      row.visuals.push(visual);
      const spoken=anchor??line;
      if(v.kind==='subject'&&cue.visualPhrase){
        const start=spoken?.from??cue.start,end=spoken?.to??cue.end;
        // Isolating a word and locating a subject help select the clip. Checking
        // the action itself requires hearing the word and watching the movement.
        add('spoken-anchor','review',Math.max(cue.start,Math.min(cue.end-.001,start)-.35),
          Math.min(cue.end,Math.max(cue.start+.001,end)+.5),
          anchor?`试听「${cue.visualPhrase}」并核对主体实际开始动作的时点。`:
            `「${cue.visualPhrase}」缺少已确认的词位，需试听核对画面时点。`);
      }
      if(!spoken){
        if(v.kind==='subject'&&!active.length)add('subject-visibility','review',cue.start,cue.end,
          `本句关联的画面主体「${v.label}」未在取样帧出现，需回看对应动作。`);
        continue;
      }
      const from=Math.max(cue.start,spoken.from),to=Math.min(cue.end,spoken.to);
      if(to<=from||observations.filter(p=>p.frame/fps>=from&&p.frame/fps<to).length<2)continue;
      if(!active.some(w=>w.from<to&&w.to>from))add('spoken-visual','review',from,to,
        `发声时没有取到「${v.label}」的可见画面线索，请按原速核对。`);
    }
    return row;
  });
  return {samplingFps:round(fps/Math.max(1,Math.ceil(fps/8))),lines,findings};
}
