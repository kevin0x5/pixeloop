import {screenTerms} from './material-speech.mjs';

export const screenRecording=text=>/录屏|屏幕录(?:制|像)|\bscreen[ _-]?recordings?\b/iu.test(text);
export const screenRate=5,screenWidth=112,screenHeight=64;

// Scan a small, bounded luminance stream for changes followed by a steady
// view. The pointer alone should not trigger another OCR pass.
export function steadyPages(buf,duration,limit){
  const area=screenWidth*screenHeight;
  const n=Math.floor(buf.length/area);
  if(n<screenRate*2||Math.abs(n/screenRate-duration)>.4)return [];
  const changes=[{at:0,settled:0}];
  for(let k=1;k<n;k++){
    let moved=0;
    for(let i=k*area;i<(k+1)*area;i++)if(Math.abs(buf[i]-buf[i-area])>26)moved++;
    if(moved<area*.003)continue;
    const last=changes.at(-1);
    if(k/screenRate-last.settled<=.41&&last.at>0)last.settled=k/screenRate;
    else changes.push({at:k/screenRate,settled:k/screenRate});
  }
  const pages=changes.flatMap(({at,settled},i)=>{
    const end=changes[i+1]?.at??duration;
    if(end-settled<.6||settled-at>1.6)return [];
    return [{at:settled,mid:(settled+end)/2,end}];
  });
  if(pages.length>limit||pages.length<2||pages.reduce((s,p)=>s+p.end-p.at,0)<duration*.70)return [];
  return pages;
}

// Use the onset of speech after a long pause, not the midpoint used
// for cuts between photographs. A subtitle already has its own timestamp.
function onset(row,voice,asr){
  if(row.spokenAt!==undefined)return row.spokenAt;
  if(!asr)return row.start;
  for(const take of voice){
    for(const [i,time] of (take.pauses??[]).entries()){
      const length=take.pauseLengths?.[i]??0,mid=take.start+time;
      if(length>.38&&Math.abs(mid-row.start)<.15&&mid+length/2<row.end-.15)return mid+length/2;
    }
  }
  return row.start;
}

// Move the in-point only. A single offset cannot correct conflicting
// actions, different playback rates or a short source. Keep these for review.
export function alignScreen(item,rows,speech,voice,first,frames,fps){
  if(!item.pages?.length||!rows.length)return;
  const anchors=screenTerms(item.pages,rows,speech);
  if(!anchors.length||!anchors.some(a=>a.literal)||anchors.some((a,i)=>i&&a.page.at<=anchors[i-1].page.at))return;
  const times=anchors.map(({row})=>onset(row,voice,speech.kind==='local-asr')-first/fps);
  // A correction confirms which step was intended but the exact time of
  // the replacement word is unknown. Let intact phrases set the clock.
  const timed=anchors.map((a,i)=>({...a,i})).filter(a=>a.row.spokenAt===undefined);
  if(!timed.some(a=>a.literal)||timed.length===1&&(timed[0].length<3||timed[0].page.at===0))return;
  const sorted=timed.map(({page,i})=>page.at-times[i]).sort((a,b)=>a-b);
  if(sorted.at(-1)-sorted[0]>.8)return;
  const mid=Math.floor(sorted.length/2);
  const median=(sorted[mid]+sorted[sorted.length-1-mid])/2;
  // Avoid flashing a few frames of a different screen at the head or tail.
  const start=times[0]<.32&&times[0]>=0&&Math.abs(anchors[0].page.at-median)<.4?
    anchors[0].page.at:median;
  const max=Math.floor(item.duration*fps+1e-6)-frames;
  if(max<0)return;
  const offset=Math.max(0,Math.min(max,Math.round(start*fps)))/fps;
  if(timed.some(({page,i})=>Math.abs(offset+times[i]-page.at)>.55)||
     anchors.some(({page},i)=>times[i]+offset+.25>=page.end||page.at>offset+times[i]+.55||
       page.at>=offset+frames/fps||page.end<=offset))return;
  return {offset,aligned:anchors.length};
}
