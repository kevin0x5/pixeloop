import { clauses, performanceIntent } from './studio-intent.mjs';
import { passage, seconds, interval } from './studio-passages.mjs';
import { technique } from './studio-performance.mjs';
import { Invalid } from './domain.mjs';

// Retain musical instructions, never copy the full prompt into a score or MIDI.
const feels = {
  tender:/温暖|温柔|治愈|柔和|清晨|温馨|gentle|tender|cosy|cozy|warm\b/i,
  bright:/欢快|俏皮|明亮|活泼|阳光|快乐|希望|轻盈|雀跃|bright|joyful|playful|hopeful/i,
  wistful:/悲伤|忧伤|失落|孤独|惆怅|离别|伤感|哀伤|忧郁|melanchol|wistful|lonely|\bsad\b/i,
  tense:/压迫|紧张|不安|悬疑|危机|紧迫|tension|tense|anxious|urgent/i,
  triumph:/恢弘|宏大|胜利|振奋|热血|史诗|激昂|壮阔|epic|triumph|soaring/i,
  quiet:/克制|平静|舒缓|轻柔|空灵|安宁|宁静|安静|沉静|restrained|meditative|calm/i,
};
const moodRules=[
  [/电钢琴|阅读|lo[- ]?fi|雨天|\brhodes\b/i,'lofi'],[/氛围|睡眠|冥想|ambient/i,'ambient'],
  [/预告|悬疑|戏剧|dramatic|trailer/i,'dramatic'],[/管弦|弦乐|电影|cinematic|orchestral/i,'cinematic'],
  [/玻璃|极简|马林巴|minimal/i,'minimal'],[/爵士|钢琴|黑金|luxury|piano|jazz/i,'luxury'],
  [/赛博|电子舞曲|cyber/i,'cyber'],[/科技|电子配乐|电子乐|electronic|tech\b/i,'tech'],[/欢快|轻快|upbeat/i,'upbeat'],
];
// A film may mention a glass case or a rainy window. Only a musical
// instruction should override the director's palette.
export function requestedMood(brief) {
  for(const line of clauses(brief)){
    if(!/(?:配乐|音乐|曲风|背景乐|做成|换成|改为|风格改|lo[- ]?fi|\b(?:score|music|track|soundtrack|jazz|bgm)\b)/i.test(line))continue;
    const part=line.replace(/^.*?(?:配乐|音乐|背景乐|曲风)(?:用|改为|改成|换成|采用|是|为|:)\s*/,'');
    const match=moodRules.find(([rule])=>rule.test(part));
    if(match&&!/(?:不要|去掉|取消|不用|without|no)\s*$/i.test(part.slice(0,part.search(match[0]))))
      return match[1];
  }
}

export function musicalDirection(brief) {
  const words=clauses(brief).join(' ');
  const mood=requestedMood(brief)??moodRules.find(([pattern])=>pattern.test(words))?.[1]??'keynote';
  const bpm=tempoRequest(brief).bpm??(/舒缓|缓慢|慢速|\bslow\b/i.test(words)?76:/快速|快节奏|\bfast\b/i.test(words)?128:undefined);
  return {mood,bpm};
}
export function tempoRequest(brief) {
  for(const line of clauses(brief)){
    const edit=/(?:改为|改成|改到|调至|调到|调整到|调整为|set(?: the)? tempo to)\s*(\d{1,4})\s*bpm\b/i.exec(line);
    if(edit){
      const bpm=Number(edit[1]);
      if(bpm<55||bpm>180)throw new Invalid('配乐速度须在 55–180 BPM 之间。');
      return {bpm};
    }
    const ramp=/bpm|每分钟/i.test(line)&&/(?:从|from)?\s*(\d{2,3})\s*(?:bpm)?\s*(?:逐渐|缓慢|gradually\s*)?(?:加速到|加速至|减速到|减速至|放慢到|升到|升至|降到|降至|变为|到|至|to|→)\s*(\d{2,3})\s*(?:bpm|拍)/i.exec(line);
    const fixed=/(?:\bbpm\s*[:=]?\s*(\d{2,3})|(?<!\d)(\d{2,3})\s*bpm\b|每分钟\s*(\d{2,3})\s*拍)/i.exec(line);
    if(!ramp&&!fixed)continue;
    const bpm=+(ramp?.[1]??fixed[1]??fixed[2]??fixed[3]);
    if([bpm,...(ramp?[+ramp[2]]:[])].some(t=>t<55||t>180))throw new Invalid('配乐速度须在 55–180 BPM 之间。');
    return {bpm,...(ramp&&{endBpm:+ramp[2]})};
  }
  return {};
}

function timeOf(text){
  const span=passage(text);
  if(span)return span;
  const timed=/(?:第|到|在)\s*(\d+(?:\.\d+)?|[一二两三四五六七八九十]{1,3})\s*秒|(?:^|\s)(\d+(?:\.\d+)?)\s*秒(?:时|后|加入|开始|进入|产品|切换|爆发)|\b(?:at|after|from)\s*(\d+(?:\.\d+)?)\s*(?:s|sec(?:ond)?s?)?\b/i.exec(text);
  if(timed)return {at:seconds(timed[1]??timed[2]??timed[3])};
  if(/^(?:最后|片尾|尾声|第三段)/.test(text))return {fraction:.8};
  if(/开头|开场|起初|开篇|一开始|第一段|前面|前奏|\b(?:start|opening|intro|first section)\b/i.test(text))return {fraction:0};
  if(/中间|中段|第二段|\b(?:middle|second section)\b/i.test(text))return {fraction:.42};
  if(/片尾|最后|尾声|收尾|结尾|结束|第三段|\b(?:outro|ending|finally)\b/i.test(text))return {fraction:.8};
}
function feeling(text){
  return Object.entries(feels).find(([,pattern])=>{
    const i=text.search(pattern);
    return i>=0&&!/(?:不想|不要|避免|without|not|no)\s*$/i.test(text.slice(0,i));
  })?.[0];
}

export function musicBrief(brief){
  const parts=clauses(brief);
  const words=parts.join(' ');
  const result={};
  const meter=/三拍子|三拍|圆舞曲|华尔兹|3\s*\/\s*4(?:拍|\b)|\bwaltz\b/i.test(words)?3:
    /6\s*\/\s*8(?:拍|\b)|六八拍/.test(words)?6:4;
  if(meter!==4||/四拍子|四四拍|4\s*\/\s*4(?:拍|\b)|进行曲|\bmarch\b/i.test(words))result.meter=meter;
  if(/(?:无缝|首尾|音乐|配乐|可以|可|一直|反复|单曲)循环|循环(?:播放|配乐|音乐|衔接)|首尾相接|\b(?:seamless(?:ly)? loop|loopable|loop seamlessly|looping music)\b/i.test(words)
    && !/(?:不要|取消|不需|不)循环|不要无缝循环|\b(?:no|without) loop/i.test(words))result.loop=true;
  if(/不要(?:无缝)?循环|取消循环|自然收尾|\b(?:no|without) loop/i.test(words))result.loop=false;
  if(/心跳(?:式|声|感|般|一样|节奏|脉冲|$|\s)|像心跳|heartbeat|heart beat/i.test(words)&&!/不要心跳|without heartbeat/i.test(words))result.heartbeat=true;
  if(/自然消失|淡出|渐弱|渐隐|fade out|decrescendo/i.test(words))result.fade=true;
  if(/不要淡出|取消淡出|\bno fade/i.test(words))result.fade=false;
  if(result.loop)result.fade=false;
  if(/进行曲|踏步|\bmarch\b/i.test(words))result.march=true;
  if(/爵士|摇摆|\bjazz\b|\bswing\b/i.test(words))result.swing=true;
  const defaults=[],techniques=[];
  const ensemble=new Set();
  if(/(?:回到|回归|重现|再现).{0,8}(?:开头|主题|主旋律|动机)|reprise|return to (?:the )?theme/i.test(words))result.reprise=true;
  const {endBpm}=tempoRequest(brief);
  if(endBpm)result.endBpm=endBpm;
  const moves=[],hits=[],colors=[];
  for(const part of parts){
    const when=timeOf(part)??(techniques.at(-1)?.half===1&&/\bin the second\s*$/i.test(part)?{half:2}:undefined);
    const feel=feeling(part);
    if(feel){
      if(when)colors.push({...when,feel});
      if(!when||when.fraction===0||when.half===1||when.edge==='start')result.feel??=feel;
    }
    if(when && /亮相|登场|揭晓|高潮|强调|落点|重音|爆发|爆点|卡点|落版|定格|揭幕|跃起|撞击|落地|reveal|climax|impact|\bhit\b|drop\b|logo/i.test(part))
      hits.push({...when,resolve:/落版|收尾|结束|logo/i.test(part)});
    const names=performanceIntent(part)?.names??[];
    if(!when&&names.length>1)for(const name of names)ensemble.add(name);
    const keepOnly=/只(?:保留|留|剩)|仅保留|\bkeep only\b/i.test(part);
    const change=technique(part);
    const lead=/接过|接回|接手|主奏|主旋律|领奏|接棒|\btakes? (?:over|back)\b|\blead(?:s|ing)?\b/i.test(part);
    const enter=/加入|登场|开场|进入|开始(?:拉|奏|弹|吹)|\b(?:enters?|joins?|add|bring in)\b/i.test(part);
    const solo=/独奏|只用|只有|仅用|\b(?:solo|only)\b/i.test(part);
    const switchPlayer=/(?:换成|切换到?|改为)\s*(?:由|用)?\s*(?:电?钢琴|[大中小]提琴|木?吉他|竖琴|长笛|弦乐|马林巴|颤音琴)|\bswitch to (?:the )?(?:piano|violin|viola|cello|flute|harp|guitar|strings)\b/i.test(part);
    if(Object.keys(change).length){
      // Only an unscoped instruction can set the whole arrangement's texture.
      if(!when){
        for(const key of ['pick','strum'])if(key in change)result[key]=change[key];
      }
      const fallback=/其[他余](?:时间|时候|部分|时段|地方|段落)|\botherwise\b/i.test(part);
      const group=fallback?defaults:techniques;
      group.push({...(when??{fraction:0}),names,change});
      if(!keepOnly&&!solo&&!lead&&!enter&&!switchPlayer)continue;
    }
    if(!names.length||!when)continue;
    const mode=keepOnly||solo||switchPlayer?'only':lead?'lead':'add';
    // An existing player taking a solo has not been silent up to this
    // point. A specified entrance still determines their first note.
    const keep=keepOnly||mode!=='add'&&!enter&&names.every(name=>ensemble.has(name));
    moves.push({...when,names,mode,...(keep&&{keep:true})});
  }
  if(result.reprise && result.feel && !colors.some(c=>c.fraction===.8))
    colors.push({fraction:.78,feel:result.feel});
  if(defaults.length||techniques.length)result.techniques=[...defaults,...techniques].slice(0,24);
  if(colors.length)result.colors=colors.slice(0,24);
  if(moves.length)result.moves=moves.slice(0,24);
  if(hits.length)result.hits=hits.slice(0,24);
  return result;
}

export function scoreSpan(rule,duration) {
  if(Number.isFinite(rule?.at))return [rule.at,duration];
  if(Number.isFinite(rule?.fraction))return [rule.fraction*duration,duration];
  return interval(rule??{},duration);
}

export function scoreMoments(brief,duration) {
  const moments=key=>(Array.isArray(brief[key])?brief[key].slice(0,24):[]).filter(item=>
    item&&typeof item==='object'&&(key!=='moves'||Array.isArray(item.names))).map(item=>{
    const [start,end]=scoreSpan(item,duration);
    return {...item,start,end};
  }).filter(v=>v.start>=0&&v.start<duration&&v.end>v.start).sort((a,b)=>key==='techniques'?0:a.start-b.start);
  return {techniques:moments('techniques'),moves:moments('moves'),colors:moments('colors'),hits:moments('hits')};
}
