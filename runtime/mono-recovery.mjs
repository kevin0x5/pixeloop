import {limitsSubject} from './material-vernacular.mjs';

// FFmpeg duplicates a single channel for the stereo analysis pass. Check
// both channels before trying a second view that has no spatial cues.
export function dualMono(stereo){
  for(let i=0;i+3<stereo.length;i+=4){
    if(stereo.readInt16LE(i)!==stereo.readInt16LE(i+2))return false;
  }
  return true;
}

const compact=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
const repeated=s=>/(.{2,24}?)\1{2,}/u.test(s);
const overlap=(a,b)=>Math.min(a.end,b.end)-Math.max(a.start,b.start);

// In traffic a decoder can repeat an invented line with increasing
// confidence. Count even rejected occurrences before trusting the tail.
export function noiseEvidence(){
  const lines=[],counts=new Map(),phrases=new Map(),bookends=new Map();
  const ends=key=>key.slice(0,5)+key.slice(-5);
  function add(start,end,text,confidence,silence){
    const key=compact(text);
    if(!key||lines.length>=240)return;
    if(!counts.has(key))counts.set(key,[]);
    counts.get(key).push(start);
    // A loop can acquire a stutter in the middle and still score highly.
    if(key.length>=10){
      const edge=ends(key);
      if(!bookends.has(edge))bookends.set(edge,[]);
      bookends.get(edge).push(start);
    }
    // The leading words can change while the same invented ending
    // persists. Count short sliding phrases within one acoustic context.
    const seen=new Set();
    if(key.length<=80)for(let i=0;i+5<=key.length;i++){
      const phrase=key.slice(i,i+5);
      if(seen.has(phrase))continue;
      seen.add(phrase);
      if(!phrases.has(phrase))phrases.set(phrase,[]);
      phrases.get(phrase).push(start);
    }
    lines.push({start,end,text,confidence,silence,key});
  }
  function loop(row){
    const key=compact(row.text);
    const recurring=times=>times?.length>=3&&times.filter(t=>Math.abs(t-row.start)<12).length>=3;
    if(repeated(key)||key.length>=3&&recurring(counts.get(key)))return true;
    if(key.length>=10&&recurring(bookends.get(ends(key))))return true;
    if(row.confidence>=.65)return false;
    if(/(.{4,24}?)\1/u.test(key)||row.confidence<.43&&/(.{2,12}?)\1/u.test(key))return true;
    for(let i=0;i+5<=key.length;i++){
      const times=phrases.get(key.slice(i,i+5));
      if(key.length<=12&&recurring(times))return true;
    }
    return false;
  }
  function reliable(rows){
    return rows.filter((r,i)=>{
      if(loop(r))return false;
      const key=compact(r.text);
      if(key.length<3)return true;
      return ![rows[i-1],rows[i+1]].some(p=>p&&compact(p.text)===key&&
        overlap(p,r)>-.65&&r.confidence<.65);
    });
  }
  function candidates(){
    const corrections=lines.filter(p=>limitsSubject(p.text));
    return lines.filter(r=>r.confidence>=.18&&r.silence<=.45&&r.end-r.start<=8&&
      r.key.length>=2&&r.key.length<=48&&r.key.length<=(r.end-r.start)*9+3&&
      counts.get(r.key).length===1&&!loop(r)&&!corrections.some(p=>overlap(p,r)>0));
  }
  return {add,reliable,candidates};
}

// Only literal spans heard in both readings of the same time interval.
// These are ephemeral picture hints, never new transcript lines. Keep
// punctuation as a boundary so fragments cannot form a new word.
export function sharedSpans(first,second){
  const before=first.candidates(),after=second.candidates();
  const hits=[];
  for(const a of before)for(const b of after){
    const start=Math.max(a.start,b.start),end=Math.min(a.end,b.end);
    if(end-start<.32||end-start<.55*Math.min(a.end-a.start,b.end-b.start)||
       Math.max(a.confidence,b.confidence)<.26||a.confidence+b.confidence<.48)continue;
    const found=new Set();
    for(const [part] of a.text.matchAll(/[\u3400-\u9fff]{2,}/gu)){
      for(let i=0;i<part.length-1;i++){
        let j=i+2;
        if(!b.text.includes(part.slice(i,j)))continue;
        while(j<part.length&&b.text.includes(part.slice(i,j+1)))j++;
        const text=part.slice(i,j);
        if(new Set(text).size>=2&&!found.has(text)){
          hits.push({text,start,end,shared:true});
          found.add(text);
          if(hits.length>=48)return hits;
        }
        i=j-1;
      }
    }
  }
  return hits;
}
