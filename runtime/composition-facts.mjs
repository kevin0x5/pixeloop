import { Invalid } from './domain.mjs';

const keyPattern=/^[a-z][a-z0-9_-]{0,63}$/i;
const cameraCount=/(?<![0-9一二两三四五六七八九十])([0-9]{1,2}|[一二两三四五六七八九十])\s*颗\s*(?:[0-9]+\s*万\s*像素\s*)?(?:融合式\s*)?(?:摄像头|镜头)/gu;
const chineseDigits={一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};

export function parseFacts(input={}) {
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Invalid('工程事实须使用键值对象。');
  const items=Object.entries(input);
  if(items.length>100||items.some(([key,value])=>!keyPattern.test(key)||
      !(typeof value==='string'&&value.length<=200||typeof value==='number'&&Number.isFinite(value))))
    throw new Invalid('工程事实须使用简短的文本或数字。');
  return Object.fromEntries(items);
}

export function expandNarration(cues,facts) {
  const references=[];
  const lines=cues.map(cue=>{
    for(const entry of Array.isArray(cue.pronunciations)?cue.pronunciations:[]){
      const phrase=typeof entry?.phrase==='string'?entry.phrase.trim():'';
      if(!phrase||/[{}]/u.test(phrase)||!cue.text.includes(phrase))
        throw new Invalid('指定读法须引用展开前的旁白原文，不能改写绑定事实。');
    }
    const text=cue.text.replace(/\{\{([a-z][a-z0-9_-]{0,63})\}\}/gi,(_,key)=>{
      if(!Object.hasOwn(facts,key))throw new Invalid(`没有定义旁白事实 ${key}。`);
      const value=facts[key];
      references.push({key,value,start:cue.start,end:cue.end});
      return String(value);
    });
    return {...cue,text};
  });
  return {cues:lines,references};
}

export function verifySpokenFacts(timeline,assets) {
  const known=new Map(assets.map(asset=>[asset.path,asset]));
  for(const track of timeline.audio){
    for(const ref of known.get(track.src)?.spokenFacts??[]){
      if(ref.end<=track.offset||ref.start>=track.offset+track.duration)continue;
      if(!Object.hasOwn(timeline.facts,ref.key)||timeline.facts[ref.key]!==ref.value){
        const at=track.start+Math.max(0,ref.start-track.offset);
        throw new Invalid(`旁白待更新：${at.toFixed(2)} 秒的 ${ref.key} 仍是「${ref.value}」，当前工程为「${timeline.facts[ref.key]??'未定义'}」。`,409);
      }
    }
  }
}

// Only standalone count claims are checked. Text such as “取其中一颗镜头” scopes the count.
export function cameraCountConflicts(requirements,samples) {
  const amount=match=>chineseDigits[match[1]]??Number(match[1]);
  const expected=[...new Set([...requirements.matchAll(cameraCount)].map(amount))];
  if(expected.length!==1)return [];
  const conflicts=[];
  for(const {time,text} of samples){
    for(let i=0;i<text.length;i++){
      const fragment=text.slice(i,i+3).join(' ');
      const match=[...fragment.matchAll(cameraCount)].find(item=>item.index===0);
      if(!match||amount(match)===expected[0])continue;
      const phrase=match[0];
      // Keep only heading-style assertions without a following qualifier.
      const immediate=fragment.slice(phrase.length).trimStart()[0];
      if(immediate && !/[，、。,.！!]/u.test(immediate) && phrase!==text[i])continue;
      if(!conflicts.some(item=>item.claim===phrase)){
        conflicts.push({at:time,claim:phrase,reason:`画面写「${phrase}」，简报要求展示 ${expected[0]} 颗摄像头。`});
      }
    }
  }
  return conflicts;
}
