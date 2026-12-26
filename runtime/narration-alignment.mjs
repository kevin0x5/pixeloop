import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Invalid } from './domain.mjs';
import { dryNarration, spokenText } from './narration.mjs';

const run=promisify(execFile);
const rate=8000, hop=80, size=200;
const poles=Array.from({length:24},(_,index)=>2*Math.cos(2*Math.PI*180*19**(index/23)/rate));
const window=Array.from({length:size},(_,index)=>.5-.5*Math.cos(2*Math.PI*index/(size-1)));

function features(pcm){
  const frames=[];
  for(let at=0;at+size<=pcm.length/2;at+=hop){
    const values=window.map((weight,index)=>weight*pcm.readInt16LE((at+index)*2)/32768);
    const energy=Math.sqrt(values.reduce((sum,value)=>sum+value*value,0)/size);
    const bands=poles.map(pole=>{
      let previous=0,older=0;
      for(const value of values){
        const next=value+pole*previous-older;
        older=previous;
        previous=next;
      }
      return Math.log(.0001+Math.max(0,previous*previous+older*older-pole*previous*older));
    });
    const mean=bands.reduce((sum,value)=>sum+value,0)/bands.length;
    const spread=Math.hypot(...bands.map(value=>value-mean))||1;
    frames.push({at:(at+size/2)/rate,energy,bands:bands.map(value=>(value-mean)/spread)});
  }
  return frames;
}

function phraseMatch(frames,template,tempo){
  const threshold=Math.max(.004,Math.max(0,...template.map(frame=>frame.energy))*.085);
  const active=template.map((point,index)=>point.energy>=threshold?index:-1).filter(index=>index>=0);
  if(active.length<16)return null;
  const first=active[0], width=active.at(-1)-first;
  const points=active.filter((_,index)=>index%3===0);
  const fits=[];
  for(const ratio of [.86,.93,1,1.07,1.14].map(value=>value/tempo)){
    for(let start=0;start+Math.round(width*ratio)<frames.length;start+=2){
      let score=0;
      for(const index of points){
        const frame=frames[start+Math.round((index-first)*ratio)];
        if(frame.energy<.003)continue;
        score+=template[index].bands.reduce((sum,band,bin)=>sum+band*frame.bands[bin],0);
      }
      fits.push({start,end:start+Math.round(width*ratio),score:score/points.length});
    }
  }
  fits.sort((a,b)=>b.score-a.score);
  const best=fits[0];
  if(!best||best.score<.72)return null;
  const competitor=fits.find(item=>Math.abs(item.start-best.start)>Math.max(14,width*.32));
  if(competitor&&best.score-competitor.score<.075)return null;
  return {from:frames[best.start].at,to:frames[best.end].at,similarity:Number(best.score.toFixed(3))};
}

async function decode(path,options){
  const {stdout}=await run(options.ffmpeg,['-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',path,
    '-vn','-t','180','-ac','1','-ar',String(rate),'-f','s16le','pipe:1'],
  {signal:options.signal,timeout:30_000,encoding:'buffer',maxBuffer:3_200_000});
  return features(stdout);
}

export function validateKeyPhrases(cues){
  for(const cue of cues){
    const terms=cue.keyPhrases??[];
    if(!Array.isArray(terms)||terms.length>4||new Set(terms).size!==terms.length||terms.some(phrase=>{
      if(typeof phrase!=='string'||phrase.trim()!==phrase||phrase.length<2||phrase.length>32)return true;
      const first=cue.text.indexOf(phrase);
      return first<0||cue.text.indexOf(phrase,first+1)>=0;
    }))throw new Invalid('关键词须在对应旁白句内唯一出现，每句最多四个。');
  }
}

export async function alignNarrationPhrases(generated,line,audible,options){
  const terms=line.keyPhrases??[];
  if(!terms.length)return [];
  const frames=await decode(generated.path,options);
  const placed=[];
  for(const phrase of [...terms].sort((left,right)=>line.text.indexOf(left)-line.text.indexOf(right))){
    const start=line.text.indexOf(phrase),end=start+phrase.length;
    const overlapping=(line.pronunciations??[]).filter(item=>{
      const left=line.text.indexOf(item.phrase);
      return left<end&&left+item.phrase.length>start;
    });
    const overrides=(line.pronunciations??[]).filter(item=>{
      const left=line.text.indexOf(item.phrase);
      return left>=start&&left+item.phrase.length<=end;
    });
    if(overrides.length!==overlapping.length){placed.push({phrase,status:'unresolved'});continue;}
    const text=spokenText(phrase,options.language,overrides,options.explain);
    const reference=await dryNarration({...options,voice:generated.voice,provider:generated.provider,text});
    const fit=phraseMatch(frames,await decode(reference.path,options),generated.tempos?.[0]??1);
    const valid=fit&&audible&&fit.from>=audible.from-.04&&fit.to<=audible.to+.04&&fit.to<=line.end-line.start;
    const round=time=>Number(time.toFixed(3));
    placed.push(valid?{phrase,status:'candidate',from:round(line.start+fit.from),to:round(line.start+fit.to),similarity:fit.similarity}:
      {phrase,status:'unresolved'});
  }
  const matches=placed.filter(item=>item.status==='candidate');
  if(matches.some((item,index)=>index>0&&item.from<matches[index-1].to-.08))
    return placed.map(({phrase})=>({phrase,status:'unresolved'}));
  return placed;
}
