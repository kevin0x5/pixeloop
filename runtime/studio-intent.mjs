import { passage } from './studio-passages.mjs';
import { acousticPrograms } from './studio-acoustic.mjs';

// Match sound requests only in the brief. On-screen text, filenames and
// narration transcripts should never commission their own soundtrack.
const instruments = {
  rhodes:/电钢琴|电钢|electric piano|\brhodes\b/i, piano:/(?<!电)钢琴|(?<!electric )\bpiano\b/i,
  cello:/大提琴|\bcello\b/i, violin:/小提琴|\bviolin\b/i, viola:/中提琴|\bviola\b/i, flute:/长笛|\bflute\b/i,
  harp:/竖琴|\bharp\b/i, guitar:/(?<!电)吉他|(?<!electric )\bguitar\b/i,
  strings:/弦乐|\bstrings\b|\bstring (?:quartet|ensemble)\b/i, marimba:/马林巴|\bmarimba\b/i, vibes:/颤音琴|\bvibraphone\b/i,
};
const sounds = {
  rain:/雨声|雨滴声|下雨声|雨打|淅沥|窗外.{0,3}雨|\b(?:steady|light|heavy|gentle) rain\b|\brain(?:fall)?\s*(?:sounds?|ambien(?:ce|t)|on |outside|through)|\bsound of rain\b|\bonly rain\b|\brain only\b/i,
  wind:/风声|风吹树叶|呼啸的风|\bwind (?:noise|sounds?|through|ambience|gusts?)/i,
  forest:/鸟鸣|鸟叫|林间声|森林环境音?|\bbird(?:song|s? chirping| calls?)\b|\bforest ambience/i,
  surf:/海浪声|海潮声|浪花声|海浪拍|\b(?:ocean waves|surf sounds?|waves breaking)\b/i,
  stream:/溪流声|溪水声|流水声|潺潺|\b(?:babbling brook|running water|stream sounds?)\b/i,
  fire:/篝火声|柴火声|火苗声|壁炉声|木柴.{0,4}噼啪|\b(?:crackling fire|campfire sounds?|fireplace sounds?)\b/i,
  city:/车流声|街道声|街头环境|城市环境|\b(?:traffic noise|city ambience|passing cars)\b/i,
  room:/室内底噪|房间底噪|室内环境声|\broom tone\b/i,
};
const negative=/(?:不要|不加|不配|不需要|不使用|无需|不用|没有|避免|去掉|去(?=鼓|配乐|音效)|禁用|关掉|别加|取消|移除|无(?:需|任何)?(?:背景)?\s*$|关闭|\b(?:no|without|avoid|remove|exclude|disable|mute)\b)/i;
const only=/只(?:保留|留下|留|要|用|有|听)|仅(?:保留|用|有)|纯(?:雨声|风声|海浪声|环境声)|\bonly\b/i;
const music=/配乐|音乐(?!会)|背景乐|\b(?:music|score|soundtrack|bgm)\b/i;
const drums=/鼓点|鼓声|鼓组|架子鼓|打击乐|鼓(?!励|舞)|\b(?:drums?|percussion|drumbeats?)\b/i;
const effects=/(?:操作|动作|界面)?音效|拟音|点击声|按键声|点击音效|\b(?:sfx|foley|sound effects?|click sounds?|clicks)\b/i;
const taps=/点击声|按键声|点击音效|\bclicks?(?: sounds?)?\b/i;
const ambience=/环境[声音]|\bambi(?:ence|ent sound)\b/i;
const silent=/(?:^|全片|保持|请|要|段|秒|为|程|部|片|版|后|前|用|做成|制作|\s)静音(?!键|按钮|图标|模式)|无声(?:版|视频|短片|动画|电影|$|[，,。\s])|(?:不要|不加|去掉|无)(?:任何)?声音|\b(?:no audio|without audio|no sound(?! effects?)|(?:muted|silent) (?:clip|video|render|animation|film))\b/i;
export function clauses(brief){
  if(typeof brief!=='string')return [];
  return brief.normalize('NFKC').replace(/(?:“[^”]*”|「[^」]*」|"[^"]*")/g,'')
    .split(/[,!;。\n]|\.(?!\d)|(?=但(?:是)?|\bbut\b)/i).map(s=>s.trim()).filter(Boolean);
}
function negated(part,i){
  return negative.test(part.slice(0,i).split(/(?:但|改用|保留|加上|加入|需要有|只(?:要|留|有|听|用)|仅(?:用|有)|\b(?:but|with|keep|only|add)\b)/i).pop());
}
function requested(parts,matchers) {
  const chosen=new Map();
  for(const part of parts){
    const hits=Object.entries(matchers).map(([name,re])=>({name,index:part.search(re)}))
      .filter(hit=>hit.index>=0).sort((a,b)=>a.index-b.index);
    for(const {name,index} of hits)chosen.set(name,!negated(part,index));
  }
  return [...chosen].filter(([,yes])=>yes).map(([name])=>name);
}

const quartetParts=['violin','violin','viola','cello'];
export function isQuartet(names){
  return names?.length===4&&quartetParts.every((name,i)=>names[i]===name);
}
export function performanceIntent(brief) {
  const parts=clauses(brief);
  const names=requested(parts,instruments).filter(name=>Object.hasOwn(acousticPrograms,name)).slice(0,4);
  let percussion;
  for(const part of parts){
    const i=part.search(drums);
    if(i>=0&&!passage(part))percussion=!negated(part,i);
  }
  const omitted=Object.entries(instruments).filter(([name,re])=>!names.includes(name)&&parts.some(p=>re.test(p))).map(([name])=>name);
  if (!names.length && percussion===undefined && !omitted.length)return;
  const quartet=names.includes('strings')&&names.every(n=>n==='strings'||quartetParts.includes(n))&&
    !omitted.some(n=>quartetParts.includes(n))&&parts.some(p=>/弦乐四重奏|\bstring quartet\b/i.test(p));
  if(quartet)names.splice(0,names.length,...quartetParts);
  const solo=names.length===1 && parts.some(segment=>instruments[names[0]].test(segment) &&
    /独奏|独弹|独吹|仅用|只用|纯钢琴|\bsolo\b|\bonly\b/i.test(segment));
  const strongBeat=percussion && !solo && parts.some(p=>drums.test(p)&&
    /有力|强劲|厚重|强烈|\b(?:punchy|strong|heavy|driving)\b/i.test(p));
  return {names,solo,drums:percussion===true&&!solo,noDrums:solo||percussion===false,
    ...(strongBeat&&{strongBeat:true}),...(omitted.length&&{omitted})};
}

// Keep standalone production instructions out of cards, titles and CTAs.
// Preserve quotes, product names and descriptions of visible audio controls.
export function soundDirection(line){
  if(/["“「《]|按钮|图标|开关|界面上|显示|字幕|\b(?:button|icon|label|show)\b/i.test(line))return false;
  const part=line.trim();
  if(/^(?:(?:配乐|音乐|背景乐|节奏|速度|BGM|tempo|music)\s*(?:为|用|保持|设为|采用|[:：])?\s*)?(?:\d{2,3}\s*bpm\b|bpm\s*[:：]?\s*\d{2,3}|每分钟\s*\d{2,3}\s*拍)/i.test(part))return true;
  if(/^(?:全片)?(?:静音|无声)(?:版)?$|^(?:silent|no audio)$/i.test(part))return true;
  if(![music,effects,ambience,drums,silent,...Object.values(sounds)].some(re=>re.test(part)))return false;
  return /^(?:请)?(?:(?:整片|全片|全程|只|仅|完全|前半段|后半段|最后[一二两三四五六七八九十\d]+秒)?(?:保留|留下|要|用|关闭|去掉|取消|不要|禁用|移除|别加|只保留|加入|不配|不加|不需要|不用|无需|静音)|无(?:配乐|音乐|音效)|(?:no|without|only|remove|keep|mute|disable|add)\s)/i.test(part);
}

// A direction belongs to a lane, not to the entire mix. Keep named rests
// relative to the cut. A custom cue sheet is processed separately.
export function soundtrackIntent(brief) {
  const rules=[];
  const result={};
  for(const part of clauses(brief)){
    const span=passage(part);
    const target=span?{...span}:result;
    const mute=silent.test(part) || span && (/留白|\b(?:silence|silent)\b/i.test(part) ||
      /安静|\bquiet\b/i.test(part)&&!music.test(part)&&!Object.values(instruments).some(re=>re.test(part)));
    if(mute&&!/不要静音|取消静音|关闭静音/.test(part)){
      if(!span)return {silent:true,music:false,effects:'none',ambience:false};
      Object.assign(target,{music:false,foley:false,ambience:false});
    }
    const m=part.search(music),f=part.search(effects),d=part.search(drums),a=part.search(ambience);
    const bed=Object.values(sounds).some(re=>re.test(part));
    if(m>=0 && !mute){
      if(negated(part,m) || part.slice(0,m).endsWith('不'))target.music=false;
      else if(only.test(part)||/纯音乐(?!器)/.test(part)){
        target.foley=false;target.ambience=false;
      }
    }
    if(f>=0 && !mute) {
      const off=negated(part,f),click=taps.test(part);
      if(span){ if(off)target.foley=false; }
      else if(off)result.effects=click?'noClick':'none';
      else result.effects=click&&only.test(part)?'click':/操作音效|界面音效/.test(part)?'operation':'all';
      if(!off&&only.test(part)&&m<0){target.music=false;if(!bed)target.ambience=false;}
    }
    if(a>=0&&negated(part,a))target.ambience=false;
    if((bed||a>=0)&&only.test(part)&&m<0&&f<0&&!Object.values(instruments).some(re=>re.test(part))){
      target.music=false;target.foley=false;
    }
    if(span&&d>=0&&negated(part,d))target.drums=false;
    if(span&&/收尾|结束|尾奏|\b(?:outro|resolve|finish)\b/i.test(part))target.close=true;
    if(/(?:渐强|逐渐增强|慢慢增强|逐步增强|\b(?:build up|crescendo|gradually build)\b)/i.test(part)){
      if(span)target.build=true;
      else rules.push({build:true});
    }
    if(span&&Object.keys(target).length>Object.keys(span).length)rules.push(target);
  }
  if(result.foley===false)result.effects='none';
  delete result.foley;
  if(rules.length)result.rules=rules.slice(0,32);
  return result;
}

export function selectEffects(events,mode,rests){
  const clicks=new Set(['click','press']);
  const actions=new Set(['press','click','result','drop','extract','flag','deduplicate','export','reading','baseline','branch','merge','item','highlight','output']);
  return events.filter(e=>{
    if(rests?.some(([from,to])=>e.at>=from&&e.at<to))return false;
    const click=clicks.has(e.semantic)||(!e.semantic&&e.kind==='click');
    if(mode==='click')return click;
    if(mode==='noClick')return !click;
    if(mode==='operation')return actions.has(e.semantic)||click;
    return mode!=='none';
  });
}

export function atmosphereIntent(brief) {
  if(soundtrackIntent(brief).ambience===false)return [];
  const parts=clauses(brief);
  const carry=parts.some(p=>passage(p)?.half===2 && /加入|加上|叠加|\b(?:add|layer|bring in)\b/i.test(p));
  // "Start with just rain, add piano, finish with just rain" describes
  // a continuous location. Never fill a gap between explicitly timed
  // effects, a replacement, or a direction to remove that sound.
  const bed=new Set();
  for(const [kind,re] of Object.entries(sounds)){
    const first=parts.findIndex(p=>passage(p)?.edge==='start'&&only.test(p)&&re.test(p));
    const last=parts.findLastIndex(p=>passage(p)?.edge==='end'&&only.test(p)&&re.test(p));
    if(first<0||last<=first||negated(parts[first],parts[first].search(re))||
       negated(parts[last],parts[last].search(re)))continue;
    const between=parts.slice(first+1,last);
    if(between.some(p=>/加入|叠加|加上|\b(?:add|layer|bring in)\b/i.test(p)&&
        Object.values(instruments).some(pattern=>pattern.test(p)))&&
       !between.some(p=>re.test(p)||only.test(p)||silent.test(p)||/换成|切换|淡出|停止|\b(?:replace|switch|stop|fade out)\b/i.test(p)))
      bed.add(kind);
  }
  const layers=new Map(), exclusions=new Map();
  for(const part of parts){
    const span=passage(part);
    for(const [kind,re] of Object.entries(sounds)){
      const i=part.search(re);
      if(i<0)continue;
      const framed=bed.has(kind)&&span?.edge&&only.test(part);
      const bounds=framed||carry&&span?.half===1?undefined:span;
      const key=JSON.stringify([kind,bounds]);
      if(negated(part,i)){
        if(span){
          const rests=exclusions.get(kind)??[];
          if(rests.length<32)rests.push({...span,ambience:false});
          exclusions.set(kind,rests);
        }else{
          for(const [id,layer] of layers)if(layer.kind===kind)layers.delete(id);
        }
        continue;
      }
      const local=part.split(/(?:和|与|以及|同时|、|\band\b)/i).find(p=>re.test(p))??part;
      const outside=/隔着|窗外|隔窗|through (?:a |the )?window|outside/i.test(local);
      const near=/室内|屋内|近处|近景|身边|\b(?:inside|indoors?|nearby)\b/i.test(local);
      const far=/远处|远方|\b(?:far|distant)\b/i.test(local);
      const pan=/左侧|左边|\bleft\b/i.test(local)?-.52:/右侧|右边|\bright\b/i.test(local)?.52:0;
      layers.set(key,{kind,...bounds,...(pan&&{pan}),
        ...(outside&&kind!=='room'?{distance:.36,space:'room',occlusion:.6}:
          near?{distance:.08,space:'room'}:far?{distance:.72}:{}),
        ...(kind==='rain'&&/玻璃|窗|glass|window/i.test(local)&&{material:'glass'})});
    }
  }
  return [...layers.values()].slice(0,8).map(layer=>{
    const except=exclusions.get(layer.kind);
    return except ? {...layer,except} : layer;
  });
}
