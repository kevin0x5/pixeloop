import {formatCaption,readingFrames} from './composition-captions.mjs';

const segmenter=new Intl.Segmenter('zh',{granularity:'word'});
const widthOf=text=>Array.from(text).reduce((total,c)=>total+(/[ -~]/.test(c)?.54:1),0);
const stop=/[。！？!?；;…]$/u;
const comma=/[，,、：:]$/u;
const closing=/^[\s，,。.!！?？:：、；;）)〉》」】”’%％°]/u;
const opening=/[（(《「【“‘]$/u;
const unit=/^(?:km|cm|mm|kg|mg|mL|m|s|ms|Hz|kHz|MHz|GB|MB|px|fps|°C|℃|秒|分钟|小时|公里|千米|厘米|毫升|公斤|万元|元|年|月|日|倍|次|个|格|米)(?:\b|$|[^\p{Script=Latin}])/iu;

// Untimed scene copy only. A page boundary is an integer frame, never a
// change to authored SRT, speech synchronization, object cues or duration.
export function captionPages(text,frames,fps,portrait){
  const limit=portrait?25:35;
  const value=formatCaption(text.trim());
  if(widthOf(value)<=limit||frames<2*fps||readingFrames(value,fps)>frames)return;
  const ends=[0];
  for(const {index} of segmenter.segment(value)){
    if(!index)continue;
    const left=value.slice(0,index).trimEnd(),right=value.slice(index);
    if(!left||closing.test(right)||opening.test(left))continue;
    if(/\d$/u.test(left)&&unit.test(right))continue;
    // Avoid orphaning a classifier or introducing a measurement on the next page.
    if(/(?:[一二三四五六七八九十两\d]+[杯个条块张枚]|[是把从让在比的第])$/u.test(left)&&/^[\p{Script=Han}\d]/u.test(right))continue;
    if(/[\p{Script=Latin}\d][.\/+×-]?$/u.test(left)&&/^[.\/+×-]?[\p{Script=Latin}\d]/u.test(right)&&
       (!/\s$/u.test(value.slice(0,index))||/[.\/+×-]$/u.test(left)))continue;
    ends.push(index);
  }
  ends.push(value.length);
  // A well-balanced paragraph can miss the cut by a few frames. Keep
  // cheaper-to-read alternatives when neither dominates the other, so a
  // valid split is not thrown away just because the ideal one was too slow.
  const best=ends.map(()=>[]);
  best[0].push({cost:0,need:0,parts:[]});
  for(let end=1;end<ends.length;end++){
    for(let start=end-1;start>=0;start--){
      const part=value.slice(ends[start],ends[end]).trim();
      const width=widthOf(part);
      // In a tight cut allow a closing stop to hang by half a character.
      // Prefer the normal measure whenever a readable split fits in time.
      if(width>limit+.5)break;
      if(width>limit&&!stop.test(part))continue;
      if(!best[start].length||width<3)continue;
      const boundary=end===ends.length-1||stop.test(part)?0:comma.test(part)?.28:1.15;
      const penalty=1+boundary+(width>limit?4:0)+2.5*((width-limit*.78)/limit)**2;
      const read=readingFrames(part,fps);
      for(const prior of best[start]){
        const cost=prior.cost+penalty,need=prior.need+read;
        if(need>frames||best[end].some(p=>p.cost<=cost&&p.need<=need))continue;
        best[end]=best[end].filter(p=>p.cost<cost||p.need<need);
        best[end].push({cost,need,parts:[...prior.parts,{text:part,need:read}]});
      }
    }
  }
  const result=best.at(-1).sort((a,b)=>a.cost-b.cost)[0];
  if(!result||result.parts.length<2)return;
  let cursor=0,sum=0;
  return result.parts.map(({text,need})=>{
    const startFrame=cursor;
    sum+=need;
    cursor=Math.round(sum*frames/result.need);
    return {startFrame,endFrame:cursor,text,punctuation:'verbatim'};
  });
}

export function preparePages(scenes,fps,portrait,mode){
  if(mode==='verbatim')return;
  let remaining=120-scenes.reduce((n,s)=>n+(s.cues.length||Number(!!s.caption.trim())),0);
  for(const scene of scenes){
    if(remaining<=0||scene.cues.length||!scene.caption.trim()||scene.narration||scene.voiceover)continue;
    const pages=captionPages(scene.caption,scene.frames,fps,portrait);
    if(!pages||pages.length-1>remaining)continue;
    scene.captionPages=pages;
    remaining-=pages.length-1;
  }
}

// Allocate only a director's flexible clock. Leave timed action, recordings,
// imported cuts and hard boundaries intact, even when reading is tight.
export function readingSchedule(shots,weights,total,fps){
  if(shots.some(s=>s.until!=null||s.scene.continuous||s.scene.cues?.length||s.scene.voiceover||s.scene.narration))return;
  const demand=shots.map(({scene:s})=>{
    const groups=[s.lines,s.flow?.nodes,s.infographic?.items,s.values].find(items=>items?.length)??[];
    const items=groups.map(v=>typeof v==='string'?v:[v.label,v.value,v.value!=null?s.chart?.unit:undefined].filter(v=>v!=null).join(' '));
    const reading=readingFrames([s.title,...items,s.caption].filter(Boolean).join(' '),fps);
    const reveal=items.length?Math.min(.92,.14*items.length):.18;
    return Math.max(fps,Math.min(6*fps,reading+Math.ceil(fps*reveal)));
  });
  const extra=total-fps*shots.length;
  if(extra<=0||demand.every(n=>n<=1.5*fps))return;
  const need=demand.reduce((a,n)=>a+n-fps,0);
  const weight=weights.reduce((a,b)=>a+b,0);
  // Whenever the full reading budget fits, pay it before distributing
  // spare time by pace. Under pressure leave room for movement as well.
  const reserved=need<=extra?need:extra*.78;
  let acc=0;
  const ends=demand.map((n,i)=>{
    acc+=(n-fps)*reserved/need+weights[i]*(extra-reserved)/weight;
    return (i+1)*fps+Math.round(acc);
  });
  ends[ends.length-1]=total;
  return {ends,demand};
}
