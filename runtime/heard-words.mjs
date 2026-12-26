import {cantoneseKey} from './cantonese-readings.mjs';
import {cantoneseCue,limitsSubject} from './material-vernacular.mjs';
import {subjectAliases} from './material-subjects.mjs';

// Keep the decoder's runners-up local to their actual audio rows. They
// must not become part of a serialized project, transcript or caption.
const readings=new WeakMap();
const character=/^[\u3400-\u9fff]$/u;
export function rememberReadings(row,raw,options){
  if(!options||options.length>1080||row.text!==raw.trim()||!/\p{Script=Han}/u.test(raw))return;
  const bytes=Buffer.from(raw),offset=raw.length-raw.trimStart().length;
  const picks=[];
  for(const part of options.trim().split(' ')){
    const match=/^(\d{1,4}),(\d{1,2}),(\d{1,3}),((?:[a-f0-9]{2}){1,12})$/u.exec(part);
    if(!match)continue;
    const at=+match[1],n=+match[2],gap=+match[3];
    if(!n||at+n>bytes.length||match[4].length!==2*n||gap>160)continue;
    const copy=Buffer.from(bytes);
    copy.write(match[4],at,n,'hex');
    const next=copy.toString('utf8');
    if(next.length!==raw.length||next.includes('\uFFFD'))continue;
    let i=0;
    while(i<raw.length&&next[i]===raw[i])i++;
    if(i<offset||i>=offset+row.text.length||!character.test(raw[i])||
       !character.test(next[i])||raw.slice(i+1)!==next.slice(i+1))continue;
    picks.push({index:i-offset,letter:next[i],gap});
    if(picks.length>=32)break;
  }
  if(picks.length)readings.set(row,picks);
}
export function otherLetters(row){
  return (readings.get(row)??[]).map(o=>o.letter);
}

const normalize=(s,keys)=>keys?.get(s)?.[0]??s;
const noun=/^[\u3400-\u9fff]{2,8}$/u;
const generic=/^(?:动物|植物|人物|人群|照片|天空|蓝天|夜空|水面|草地|食物|物体|建筑|图示|图片|素材|名称|示例|说明|一杯|这杯|那杯)$/u;
function vocabulary(items,keys){
  const byWord=new Map();
  for(const [index,item] of items.entries()){
    if(item.video)continue;
    const labels=subjectAliases(item);
    const printed=(item.words??[]).filter(w=>w.confidence>=.88&&noun.test(w.text)).slice(0,20);
    for(const term of [...labels,...printed.map(w=>w.text)]){
      const word=normalize(term,keys);
      if(!noun.test(word)||generic.test(word))continue;
      const prev=byWord.get(word);
      byWord.set(word,prev===undefined||prev===index?index:-1);
    }
  }
  return byWord;
}

function sameSyllable(a,b){
  const x=cantoneseKey(a),y=cantoneseKey(b);
  return !!(x&&y&&x.slice(0,-1)===y.slice(0,-1));
}
// Two passes can retain the same uncertain word in otherwise different
// clauses. Require both its time and its immediate context to agree.
function corroborated(row,text,start,others,keys){
  return others.some(other=>{
    if(other===row||other.text===row.text||!(other.confidence>=.33)||limitsSubject(other.text))return false;
    const overlap=Math.min(row.end,other.end)-Math.max(row.start,other.start);
    if(overlap<Math.min(row.end-row.start,other.end-other.start)*.65)return false;
    const phrase=normalize(other.text,keys);
    if(limitsSubject(phrase))return false;
    for(let i=Math.max(0,start-2);i<=start&&i+4<=text.length;i++){
      const part=text.slice(i,i+4);
      if(noun.test(part)&&new Set(part).size>=3&&phrase.includes(part))return true;
    }
    return false;
  });
}

function reading(row,text,term,keys,regional,anchor,others){
  if(text.includes(term)||row.text.length!==text.length)return false;
  const choices=readings.get(row)??[];
  for(let start=0;start<=text.length-term.length;start++){
    const heard=text.slice(start,start+term.length);
    if(!noun.test(heard))continue;
    let changed=-1;
    for(let j=0;j<term.length;j++){
      if(term[j]===heard[j])continue;
      if(changed>=0){changed=-2;break;}
      changed=j;
    }
    // Both characters may be written differently. Require one near-tie
    // at this exact audio token and an independent full syllable for
    // the other character. Two similar spellings alone do not qualify.
    if(changed===-2&&term.length===2&&row.confidence<.65){
      const backed=()=>corroborated(row,text,start,others,keys);
      if(choices.some(c=>{
        const j=c.index-start;
        return (j===0||j===1)&&normalize(c.letter,keys)===term[j]&&
          sameSyllable(heard[1-j],term[1-j])&&(c.gap<=55||c.gap<=120&&backed());
      }))return true;
      if(sameSyllable(heard[0],term[0])&&sameSyllable(heard[1],term[1])&&
         [0,1].some(j=>cantoneseKey(heard[j])===cantoneseKey(term[j]))&&backed())return true;
    }
    if(changed<0)continue;
    const a=cantoneseKey(heard[changed]),b=cantoneseKey(term[changed]);
    const same=sameSyllable(heard[changed],term[changed]);
    const candidate=choices.find(c=>c.index===start+changed&&normalize(c.letter,keys)===term[changed]);
    if(candidate&&(candidate.gap<=65||candidate.gap<=120&&(same||term.length>=3)))return true;
    // Without a matching alternative, require a full syllable and a
    // different, unambiguous shot. Never expand a single spoken character.
    if(anchor&&same&&(a===b||regional)&&row.confidence<.68)return true;
  }
  return false;
}

// Second opinion for the picture edit only. The source transcript, cut
// points, word boxes and strong assignments have already been determined.
export function heardSubjects(parts,items,keys,brief,anchor,alternates=[]){
  const words=vocabulary(items,keys),regional=cantoneseCue.test(brief);
  return parts.map((rows,i)=>{
    const hits=new Set(),more=alternates[i]??[];
    // A weak word shared by two audio passes needs a third, visual
    // observation. Match literally, never by sound or another near-tie.
    for(const r of more){
      if(!r.shared||limitsSubject(r.text))continue;
      const text=normalize(r.text,keys);
      if(limitsSubject(text))continue;
      for(const [term,index] of words){
        if(text.includes(term))hits.add(index);
      }
    }
    for(const row of rows){
      if(!(row.confidence>=.42&&row.confidence<.76)||limitsSubject(row.text))continue;
      const text=normalize(row.text,keys);
      if(text.length>180||(text.match(/\p{Script=Han}/gu)?.length??0)<5||limitsSubject(text))continue;
      for(const [term,index] of words){
        if(!reading(row,text,term,keys,regional,anchor,more))continue;
        hits.add(index);
      }
    }
    return items.map((_,j)=>hits.size===1&&hits.has(j)?{weight:1,why:'sound'}:undefined);
  });
}
