import {asWord,compact,latin,subjectAliases,classified,setting,dialectSupport,photoSupport,pairedSubject,sameReading,soundSupport} from './material-subjects.mjs';
export {subjectAliases} from './material-subjects.mjs';
import {affirmed,earlierSetting,exclusion,spokenHints} from './material-vernacular.mjs';
export {spokenHints};
import {heardSubjects} from './heard-words.mjs';
import {photoViewScore} from './photo-direction.mjs';

// Local speech is fallible. Use several kinds of visual evidence and keep
// weak readings out of captions, labels, counters and on-screen instructions.
const measure=/([零一二两三四五六七八九十\d]+)\s*(?:个|格|件|处|组|根|块|列|排|行|只|颗|张|枚|条|层|项|朵|台|辆|本|片|支|棵|杯|瓶|把|人|名)/gu;
const numbers='零一二三四五六七八九';
export function integer(value){
  if(/^\d+$/u.test(value))return Number(value);
  const s=value.replace('两','二');
  if(s.length===1&&numbers.includes(s))return numbers.indexOf(s);
  if(/^([一二]?)十([一二三四五六七八九]?)$/u.test(s)){
    const [a,b]=s.split('十');
    return (a?numbers.indexOf(a):1)*10+(b?numbers.indexOf(b):0);
  }
}

const colorWords={red:'红',orange:'橙',yellow:'黄',green:'绿',blue:'蓝',purple:'紫'};
const normalized=(keys,s)=>keys?.get(s)??[s,''];

// Verify a spoken dimension against the row and column layout. Counting
// disconnected patches alone cannot establish the shape of an array.
function matrix(boxes,rows,columns){
  if(rows<2||columns<2||boxes.length!==rows*columns)return false;
  function count(axis){
    const centers=boxes.map(b=>b[axis]+b[axis+2]/2).sort((a,b)=>a-b);
    const size=Math.min(...boxes.map(b=>b[axis+2]));
    const result=[];
    for(const v of centers){
      if(!result.length||v-result.at(-1).v>size*.45)result.push({v,n:0});
      result.at(-1).n++;
    }
    return [result.length,result.every(c=>c.n===boxes.length/result.length)];
  }
  const [x,regularX]=count(0),[y,regularY]=count(1);
  return regularX&&regularY&&((x===rows&&y===columns)||(x===columns&&y===rows));
}

function mentionedColor(text){
  const shades=[...text.matchAll(/([红橙黄绿青蓝紫])色|\b(red|orange|yellow|green|blue|purple)\b/giu)]
    .map(m=>m[1]||colorWords[m[2].toLowerCase()]);
  return new Set(shades).size===1?shades[0]:undefined;
}
const informative=key=>key.length>=2&&!/^\d+$/u.test(key)&&!/^(?:图片|照片|示意图|图示|时间|项目|说明|image|photo|slide|diagram|figure)$/i.test(key);

// A single diagram only warrants speech analysis if there is something
// distinct to follow. General photographs stay on the lightweight path.
export function diagramLabels(words=[]){
  return words.filter(w=>(w.confidence??1)>=.5&&informative(compact(w.text))&&w.box?.length===4);
}

// Only consider a near reading inside an already grounded sequence. Require
// at least one literal character and at most one changed vowel. The result
// is a picture hint, never a region, caption or replacement transcript.
function similarReading(row,label,keys){
  if(row.confidence<.75||!/^\p{Script=Han}{2,8}$/u.test(label.plain))return false;
  const [plain,sound]=normalized(keys,row.text);
  const syllables=latin(sound).trim().split(' ');
  const term=latin(normalized(keys,label.word.text)[1]).trim().split(' ');
  const chars=plain.replace(/[^\p{Script=Han}]/gu,'');
  if(term.length!==label.plain.length||chars.length!==syllables.length)return false;
  for(let i=0;i<=chars.length-term.length;i++){
    if(!term.some((_,j)=>chars[i+j]===label.plain[j]))continue;
    let diff=0;
    if(term.every((t,j)=>{
      const s=syllables[i+j];
      if(t===s)return true;
      if(t.length!==s.length||t[0]!==s[0]||t.length<3)return false;
      for(let k=1;k<t.length;k++){
        if(t[k]===s[k])continue;
        if(!/[aeiou]/.test(t[k])||!/[aeiou]/.test(s[k])||++diff>1)return false;
      }
      return true;
    }))return true;
  }
  return false;
}

// Shared headings and multi-target comparisons cannot drive a focus change.
export function labelRuns(media,rows,keys,recognized){
  const labels=media.flatMap((item,index)=>diagramLabels(item.words)
    .map(word=>({word,index,plain:normalized(keys,word.text)[0].trim()})));
  if(labels.length<2)return;
  const runs=[],exact=new Set();
  const terms=rows.map(row=>{
    if(recognized&&!(row.confidence>=.68))return [];
    const text=normalized(keys,row.text)[0];
    if(exclusion.test(text))return [];
    const hits=labels.filter(({plain})=>asWord(text,plain));
    if(hits.length===1)exact.add(hits[0]);
    return hits;
  });
  if(exact.size<2)return;
  for(const [i,row] of rows.entries()){
    if(recognized&&!(row.confidence>=.68))continue;
    const text=normalized(keys,row.text)[0];
    if(exclusion.test(text))continue;
    if(terms[i].length>1)return;
    let target=terms[i][0];
    if(!target&&recognized&&media.length>1&&keys&&exact.size===labels.length-1){
      const sounds=labels.filter(label=>similarReading(row,label,keys));
      if(sounds.length===1&&!exact.has(sounds[0]))target={...sounds[0],tentative:true};
    }
    if(!target)continue;
    const last=runs.at(-1);
    if(target.word===last?.word){last.end=row.end;continue;}
    if(last?.index===target.index){
      if(last.tentative||target.tentative)continue;
      const [x,y,w,h]=target.word.box,[u,v,a,b]=last.word.box;
      if(Math.hypot(x+w/2-u-a/2,y+h/2-v-b/2)<.15)return;
    }
    runs.push({...target,start:row.start,end:row.end,after:rows[i-1]?.end??0});
  }
  if(runs.length<2||runs.length>24||new Set(runs.map(r=>r.index)).size!==media.length)return;
  return runs;
}

function visualWords(item,text,sound,keys){
  let best=0,word,why;
  const heard=new Set(),read=new Set();
  const title=item.name.replace(/\.[^.]+$/,'').replace(/^(?:img|dsc|scan|photo|image|video|picture|截屏|图片|素材|微信图片)?[-_ ]*[\d _-]+/i,'');
  for(const w of [...(item.words??[]),{text:title,filename:true}]){
    const [plain,phonetic]=normalized(keys,w.text);
    const key=compact(plain);
    if(!informative(key))continue;
    const exact=asWord(text,plain.trim());
    const sameSound=!!phonetic&&/^\p{Script=Han}{2,10}$/u.test(key)&&sound.includes(latin(phonetic));
    if(sameSound)heard.add(key);
    let value=0;
    if(exact){
      read.add(key);
      value=4+Math.min(4,key.length-2);
    }else if(sameSound&&key.length>=3)value=3;
    else if(key.length>=4){
      // Long captions may contain a shorter, discriminative term.
      for(let i=0;i<=key.length-3;i++){
        const part=key.slice(i,i+3);
        if(/^\p{Script=Han}{3}$/u.test(part)&&compact(text).includes(part)){value=3;break;}
      }
    }
    if(value>best){
      best=value;
      why=w.filename?'filename':exact?'text':sameSound?'sound':'text';
      word=exact&&!w.filename&&(w.confidence??1)>=.65?w:undefined;
    }
  }
  if(heard.size>=2&&best<4){best=4;why='sound';}
  return {score:best+Math.min(3,Math.max(0,read.size-1)*2),word,why};
}

// A word that occurs on several screens is probably persistent chrome.
// Phonetic evidence is useful only with a separate literal anchor.
export function screenTerms(pages,rows,speech){
  const keys=speech.keys,asr=speech.kind==='local-asr';
  const labels=new Map();
  for(const page of pages){
    for(const w of diagramLabels(page.words)){
      const [plain,sound]=normalized(keys,w.text);
      const key=compact(plain);
      if((w.confidence??1)<.65||key.length>40||/^(?:下一步|继续|完成|保存|确定|取消|返回|更多|ok|next|cancel|back|done|continue)$/iu.test(key))continue;
      if(!labels.has(key))labels.set(key,{page,plain:plain.trim(),sound,key});
      else if(labels.get(key)?.page!==page)labels.set(key,null);
    }
  }
  const hits=[];
  for(const row of rows){
    if(asr&&!(row.confidence>=.62))continue;
    const [words,reading]=normalized(keys,row.text);
    if(!words||exclusion.test(words))continue;
    const found=new Map();
    for(const l of labels.values()){
      if(!l)continue;
      const literal=asWord(words,l.plain);
      if(!literal&&!(asr&&l.sound&&row.confidence>=.72&&/^\p{Script=Han}{3,10}$/u.test(l.key)&&
         latin(reading).includes(latin(l.sound))))continue;
      if(!found.has(l.page)||literal)found.set(l.page,{row,page:l.page,literal,length:l.key.length});
    }
    if(found.size===1)hits.push([...found.values()][0]);
  }
  if(!hits.some(h=>h.literal))return [];
  return hits.filter(h=>hits.filter(v=>v.page===h.page).length===1);
}

// A decoder may time a sentence from the start of a long noisy window.
// A second, shorter reading of the same phrase can localize its picture.
// Do not change the original speech, cut times or subtitle intervals.
export function evidenceCenter(row,clues,keys){
  const center=(row.start+row.end)/2,span=row.end-row.start;
  if(span<7||row.confidence>=.65||!clues?.length||exclusion.test(row.text))return center;
  const text=compact(normalized(keys,row.text)[0]);
  if(text.length<5)return center;
  const eligible=[];
  for(const c of clues){
    const length=c.end-c.start,mid=(c.start+c.end)/2;
    const overlap=Math.min(row.end,c.end)-Math.max(row.start,c.start);
    if(!(c.confidence>=.48&&length>0&&length<=span*.77&&overlap>=length*.55&&
         mid>=row.start&&mid<row.end)||exclusion.test(c.text))continue;
    const p=compact(normalized(keys,c.text)[0]);
    for(let j=0;j<=p.length-5;j++){
      const part=p.slice(j,j+5);
      const at=text.indexOf(part);
      if(at>=0&&new Set(part).size>=4){
        eligible.push({...c,at,unique:at===text.lastIndexOf(part)});
        break;
      }
    }
  }
  if(!eligible.length)return center;
  const first=eligible[0],last=eligible.at(-1);
  if(eligible.length===1)return (first.start+first.end)/2;
  // Two consecutive clauses may locate a single line that was timed from
  // the start of the noise. Duplicates, contradictions and distant repeats
  // are ambiguous. Never combine unrelated fragments across a long pause.
  if(last.end-first.start>span*.72)return center;
  for(const [i,c] of eligible.entries()){
    const prev=eligible[i-1];
    if(!c.unique||prev&&(c.at<prev.at+5||c.start<prev.end||c.start-prev.end>.5))return center;
  }
  return (first.start+last.end)/2;
}

function relevantParts(usable,keys){
  const parts=usable.map(r=>normalized(keys,r.text));
  // A disavowed subject invalidates only its clause. Never borrow the
  // phonetics of a rejected clause to select a photograph or a label.
  return parts.flatMap(([s,p])=>{
    const positive=affirmed(s);
    return positive?[[positive,positive===s?p:'']]:[];
  });
}

export function spokenMatch(rows,item,keys,hue){
  const usable=rows.filter(r=>r.confidence===undefined||r.confidence>=.49);
  const allowed=relevantParts(usable,keys);
  const text=allowed.map(([s])=>s).join(' ');
  if(!text)return {score:0};
  const sound=latin(allowed.map(([,p])=>p).join(' '));
  let {score,word,why}=visualWords(item,text,sound,keys);
  const shade=mentionedColor(text);
  const amounts=new Set([...text.matchAll(measure)].map(m=>integer(m[1])).filter(n=>n>=3&&n<=20));
  for(const m of text.matchAll(/\b(\d{1,2})\s*(?:dots?|cells?|items?|objects?|rows?|columns?|squares?)\b/gi))
    if(+m[1]>=3)amounts.add(+m[1]);
  const dims=[...text.matchAll(/([二两三四五六七八九2-9])\s*([乘成行排×x])\s*([二两三四五六七八九2-9])/giu)];
  let detail;
  const groupMatches=(item.groups??[]).filter(g=>!shade||hue(g.rgb)===shade);
  const array=dims.length===1&&groupMatches.find(g=>matrix(g.boxes,integer(dims[0][1]),integer(dims[0][3])));
  const count=amounts.size===1&&groupMatches.filter(g=>amounts.has(g.boxes.length));
  if(count?.length===1&&(!array||count[0]===array)){
    score+=shade?7:5;
    why='count';detail=count[0].boxes;
  }else if(array&&!amounts.size){
    // A misheard multiplier is useful for sorting only when the spoken
    // total is independently consistent with the visible grid.
    const unit=['','yi','er','san','si','wu','liu','qi','ba','jiu'][array.boxes.length];
    const supports=unit&&sound.includes(' '+unit+' ge ');
    if(dims[0][2]!=='成'||supports){score+=4;why='layout';detail=array.boxes;}
  }
  const foreground=shade&&item.foreground?.includes(shade);
  if(foreground){
    score+=5;why??='color';
  }else if(shade&&(item.colors??[]).reduce((sum,c)=>sum+(hue(c.rgb)===shade?c.share:0),0)>=.11){
    score+=3;why??='color';
  }
  const subjects=classified(item,text);
  if(subjects){
    score+=subjects>1?6:4;
    why??='subject';
    const view=photoViewScore(item,text);
    if(view){score+=view;if(why==='subject')why='view';}
  }
  // A low-scoring category may break an otherwise empty tie, but never
  // create a cut, override literal evidence or count as a verified subject.
  if(!score&&(setting(item,text)||classified(item,text,.40))){score=3;why='context';}
  if(item.faces?.length&&[...text.matchAll(/([一二两三四五六七八九1-9])(?:个|位|名)?人/gu)]
    .some(m=>integer(m[1])===item.faces.length)){
    score+=3;why??='faces';
  }
  if(!score&&keys&&sound.trim()&&usable.every(row=>row.confidence>=.55)&&
     subjectAliases(item).some(term=>{
       const key=keys.get(term)?.[1];
       return key&&!text.includes(term)&&sound.includes(latin(key));
     })){
    score=3;why='sound';
  }
  return {score,why,word,detail};
}

export function corroborate(matches,parts,items,keys,brief,recognized=false,hints=parts){
  if(items.length<2||matches.length<2)return matches;
  const contexts=reserve(matches,parts.map(rows=>{
    const checked=recognized?rows:spokenHints(rows);
    const text=relevantParts(checked.filter(r=>(r.confidence??1)>=.65),keys).map(([s])=>s).join(' ');
    return items.map(item=>photoSupport(text,item));
  }));
  const confirmed=voiceOrder(contexts).some((c,i)=>c.matched&&contexts[i][c.index].score>=4);
  const dialect=recognized?reserve(contexts,hints.map(rows=>{
    const clauses=rows.flatMap(r=>r.confidence>=.31?
      relevantParts([r],keys).map(([s,p])=>[s,p,r.confidence,r.supportOnly]):[]);
    const settings=rows.flatMap(r=>{
      if(r.supportOnly||!(r.confidence>=.43))return [];
      const first=earlierSetting(normalized(keys,r.text)[0]);
      return first?[first]:[];
    });
    // A single explanation can straddle an ASR break. Only combine
    // adjacent affirmative lines for paired scene cues, never for literal
    // words or sound-alikes. Alternate decodes are not a second sentence.
    for(let i=1;i<rows.length;i++){
      const a=rows[i-1],b=rows[i];
      if(a.supportOnly||b.supportOnly||!(a.confidence>=.55&&b.confidence>=.55)||
         !(b.start>=a.end&&b.start-a.end<=.4&&b.end-a.start<=8))continue;
      const pair=[a,b].map(r=>normalized(keys,r.text)[0]);
      if(pair.every(t=>t&&affirmed(t)===t)&&!/[。！？!?]$/u.test(pair[0]))
        settings.push(pair.join(' '));
    }
    return items.map(item=>dialectSupport(clauses,item,keys,confirmed,brief,settings));
  })):contexts;
  if(!keys)return dialect;
  const visual=reserve(dialect,parts.map(rows=>{
    const weak=relevantParts(rows.filter(r=>r.confidence>=.43&&r.confidence<.49),keys);
    return items.map(item=>pairedSubject(weak,item,keys));
  }));
  // Count only independent visual assignments. Phonetic guesses may
  // never bootstrap one another or displace a stronger visual match.
  const anchors=voiceOrder(visual).flatMap((c,i)=>c.matched&&visual[i][c.index].why!=='sound'?
    [visual[i][c.index]]:[]);
  const literal=anchors.filter(h=>h.score>=4&&h.why!=='context').length;
  const dense=anchors.length>=3&&literal>=1;
  if(!literal)return visual;
  const heard=reserve(visual,parts.map(rows=>{
    const phrases=relevantParts(rows.filter(r=>r.confidence>=.49),keys);
    return items.map(item=>sameReading(phrases,item,keys));
  }));
  if(!dense&&literal<2)return heard;
  return reserve(heard,parts.map(rows=>{
    const sounds=relevantParts(rows.filter(r=>r.confidence>=.68||
      dense&&r.confidence>=.62&&compact(r.text).length>=8),keys);
    return items.map(item=>soundSupport(sounds,item,keys,dense));
  }));
}

export function resolveReadings(matches,parts,items,keys,brief,alternates){
  const anchors=voiceOrder(matches);
  if(anchors.filter(c=>!c.matched).length<2)return matches;
  const literal=anchors.some((c,i)=>c.matched&&matches[i][c.index].score>=4&&
    !['sound','context'].includes(matches[i][c.index].why));
  return reserve(matches,heardSubjects(parts,items,keys,brief,literal,alternates));
}

function reserve(matches,evidence){
  // A candidate must win in both directions. Reserve any row or column
  // with stronger evidence, even if its exact assignment is ambiguous.
  return matches.map((row,i)=>{
    if(row.some(hit=>hit.score>=3))return row;
    return row.map((hit,j)=>{
      const candidate=evidence[i][j];
      if(!candidate||matches.some(r=>r[j].score>=3)||
         evidence[i].some((w,k)=>k!==j&&w?.weight>=candidate.weight*.7)||
         evidence.some((r,k)=>k!==i&&r[j]?.weight>=candidate.weight*.7))return hit;
      return {score:3,why:candidate.why};
    });
  });
}

// A shared heading, generic color or repeated noun is not a reason to
// shuffle pictures. Lock only clear, non-conflicting anchors, then keep
// the remaining originals in their relative order.
export function voiceOrder(matches){
  const result=matches.map(()=>null),claims=new Map();
  for(const [i,row] of matches.entries()){
    const literal=row.some(hit=>hit.score>=4&&!['sound','context'].includes(hit.why));
    const scores=row.map(hit=>literal&&hit.score===3&&['sound','context'].includes(hit.why)?0:hit.score);
    const high=Math.max(...scores),j=scores.indexOf(high);
    if(high<3||scores.some((score,k)=>k!==j&&score>=high-1))continue;
    if(!claims.has(j))claims.set(j,[]);
    const tentative=['sound','context'].includes(row[j].why);
    claims.get(j).push({i,high,tentative});
  }
  const taken=new Set();
  for(const [j,choices] of claims){
    choices.sort((a,b)=>b.high-a.high);
    if(choices.length>1&&choices[0].high-choices[1].high<2){
      const [first,...rest]=choices;
      if(first.high<4||first.tentative||rest.some(c=>first.high===c.high||!c.tentative&&first.high-c.high<2))continue;
    }
    result[choices[0].i]=j;taken.add(j);
  }
  const rest=matches[0].map((_,j)=>j).filter(j=>!taken.has(j));
  return result.map(anchor=>({index:anchor??rest.shift(),matched:anchor!==null}));
}
