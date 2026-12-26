import { Invalid } from './domain.mjs';

// Keep relative directions on the score. Resolve them against the current
// edit each time, including after a frame-rate or duration change.
const digits='零一二三四五六七八九';
const counts=['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
export function seconds(word) {
  if(word==='两')return 2;
  if(digits.includes(word))return digits.indexOf(word);
  if(word.includes('十')){
    const [a,b]=word.split('十');
    return (a?digits.indexOf(a):1)*10+(b?digits.indexOf(b):0);
  }
  return counts.includes(word)?counts.indexOf(word):Number(word);
}

export function passage(part) {
  // Require a seconds unit. A tempo ramp, aspect ratio or bar number
  // should never mute part of a piece.
  const range=/(?<![\d.零一二两三四五六七八九十百])(?:第\s*|从\s*|\bfrom\s+)?(\d{1,3}(?:\.\d{1,5})?|[零一二两三四五六七八九十]{1,3})\s*(?:秒|s(?:ec(?:ond)?s?)?)?\s*(?:到|至|–|—|~|-|to)\s*第?\s*(\d{1,3}(?:\.\d{1,5})?|[零一二两三四五六七八九十]{1,3})\s*(?:秒|s(?:ec(?:ond)?s?)?\b)/i.exec(part);
  if(range){
    const from=seconds(range[1]),to=seconds(range[2]);
    if(from>=0&&to>from)return {from,to};
  }
  const match=/(最后|开头|结尾|前|后)\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]{1,3})\s*秒|\b(first|last|final)\s+(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:s|sec(?:ond)?s?)\b/i.exec(part);
  if(match){
    const length=seconds((match[2]??match[4]).toLowerCase());
    if(length>0 && Number.isFinite(length))return {edge:/^(前|开头|first)$/i.test(match[1]??match[3])?'start':'end',seconds:length};
  }
  if(/前半(?:段|部[分份])?|\bfirst half\b/i.test(part))return {half:1};
  if(/后半(?:段|部[分份])?|\bsecond half\b/i.test(part))return {half:2};
}

export function interval(span,duration){
  if(Number.isFinite(span.from)&&Number.isFinite(span.to))return [Math.min(duration,span.from),Math.min(duration,span.to)];
  if(span.half===1)return [0,duration/2];
  if(span.half===2)return [duration/2,duration];
  if(Number.isFinite(span.seconds) && span.seconds>0){
    return span.edge==='start'?[0,Math.min(span.seconds,duration)]:[Math.max(0,duration-span.seconds),duration];
  }
  return [0,duration];
}

export function resolvePassages(rules,duration){
  if(rules!=null && (!Array.isArray(rules) || rules.length>32 || rules.some(r=>
    !r || typeof r!=='object' || Array.isArray(r) ||
    (r.from!==undefined || r.to!==undefined) &&
      (!Number.isFinite(r.from)||r.from<0||!Number.isFinite(r.to)||r.to<=r.from) ||
    r.half!==undefined && r.half!==1 && r.half!==2 ||
    r.seconds!==undefined && (!Number.isFinite(r.seconds) || r.seconds<=0 || !['start','end'].includes(r.edge)))))
    throw new Invalid('请提供有效的声音分段，最多 32 段。');
  const result={music:[],foley:[],ambience:[],drums:[]};
  for(const rule of rules??[]){
    const [from,to]=interval(rule,duration);
    if(to<=from)continue;
    if(rule.build)result.build=[from,to];
    if(rule.close && from>0)result.close=from;
    for(const role of ['music','foley','ambience','drums'])if(rule[role]===false)result[role].push([from,to]);
  }
  for(const key of ['music','foley','ambience','drums']){
    const merged=[];
    for(const [from,to] of result[key].sort((a,b)=>a[0]-b[0])){
      const last=merged.at(-1);
      if(last && last[1]>=from)last[1]=Math.max(last[1],to);
      else merged.push([from,to]);
    }
    result[key]=merged;
  }
  return result;
}

// Fade into the edge, never across it. A guard on the final bus is needed
// even with a clean score because rooms, sweeps and note releases have tails.
export function passageGain(rests,rate,fade,rise,exits){
  const transfers=new Set(exits?.map(t=>Math.round(t*rate)));
  if(!rests?.length)return;
  const spans=rests.map(([from,to])=>[Math.round(from*rate),Math.round(to*rate)]);
  let index=0;
  return sample=>{
    while(index<spans.length && sample>=spans[index][1])index++;
    const next=spans[index]?.[0]??Infinity;
    const previous=spans[index-1]?.[1]??-Infinity;
    if(!rise)return Math.max(0,Math.min(1,(next-sample-1)/(rate*fade),(sample-previous)/(rate*fade)));
    // Ease the release well before silence. Leave the player's own attack
    // audible on returning, including when the playable gap is very short.
    const space=Math.max(1,next-Math.max(0,previous));
    const fall=transfers.has(next)?Math.min(.055,fade):fade;
    const u=Math.max(0,Math.min(1,(next-sample-1)/Math.min(rate*fall,space*.55),
      (sample-previous)/Math.min(rate*rise,space*.22)));
    return u*u*(3-2*u);
  };
}

export function fitNotes(track,passages,rate) {
  const rests=track.name==='drums'?[...passages.music,...passages.drums]:passages.music;
  if(!rests.length&&!passages.build)return;
  track.notes=track.notes.filter(note=>{
    for(const [a,b] of rests){
      const from=Math.round(a*rate), to=Math.round(b*rate);
      if(note.start>=from && note.start<to)return false;
      if(note.start<from)note.end=Math.min(note.end,from);
    }
    if(passages.build && note.start>=passages.build[0]*rate && note.start<passages.build[1]*rate){
      const [a,b]=passages.build;
      const strength=Math.max(0,Math.min(1,(note.start/rate-a)/(b-a)));
      note.velocity=Math.max(1,Math.round(note.velocity*(.46+.54*strength)));
    }
    return note.end-note.start>=.008*rate;
  });
}
