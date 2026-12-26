// Local ordering hints for a cut with no reliable speech text. Titles and brief
// fragments are never timed speech and must not become captions or labels.
import {corroborate,voiceOrder} from './material-speech.mjs';

const reversed=/(?:倒序|逆序|反过来|从后往前|从多到少|从大到小|先看结果|先看整体|先展示结果|先合后分)|\b(?:reverse|backwards|result first|largest first)\b/iu;
const negative=/(?:唔好|唔係|唔系|毋通|毋是|弗要|甭用|咪用|別用|不要|别用|不按|排除|并非|不是|不需要|无需|不必|勿)|\b(?:not|without|never|except|don't)\b/iu;
const clean=s=>s.normalize('NFKC').replace(/\n桌面创作设置 [^\n]+/gu,'')
  .replace(/(?:不要|不必|不用|无需|禁止|别|关闭|禁用|不开启|跳过)(?:本地)?\s*(?:转写|识别语音|转文字|语音识别|ASR)|(?:no|without|skip|disable|turn off) (?:local )?(?:speech recognition|transcription|asr)/giu,'').trim();

function outline(brief,n){
  const request=clean(brief).replace(/順序/gu,'顺序').replace(/最後/gu,'最后')
    .replace(/首?先睇|頭一個睇/gu,'先看')
    .replace(/跟住(?:再)?睇?|接落[嚟来黎]睇?|然後|(?:接下來|後頭|后头|后面)(?=[看睇讲講])/gu,'然后')
    .replace(/最尾(?:再)?睇?|最后(?:再)?睇/gu,'最后');
  if(reversed.test(request))return;
  const list=request.match(/(?:依次|按顺序|顺序(?:为|是)(?!乱|打乱|被打散)|按以下顺序|按这个顺序|in this order\b|in order\b)\s*(?:看|展示|播放|介绍|讲解|讲|放)?\s*[:：]?\s*([^。！？!?\n;；]+)/iu);
  const arrows=request.split(/[,，。！？!?\n;；]/u).find(part=>/(?:->|→|⇒)/u.test(part));
  const ordered=request.match(/(?:先(?!生|前|后|进)|\bfirst\b)[\s\S]+/iu);
  const sequence=arrows??list?.[1]??ordered?.[0];
  if(!sequence||negative.test(sequence)||negative.test(request.slice(0,request.indexOf(sequence)).split(/[,，。；;!\n]/u).at(-1)))return;
  const parts=sequence.split(arrows?/\s*(?:->|→|⇒)\s*/u:list?/[、,，]|\s+then\s+/iu:
    /(?:然后再?|接下来|接着再?|最后再?|随后|再(?:看|放|讲|展示)?|\b(?:and then|then|next|finally|lastly)\b)/iu)
    .map(x=>x.replace(/^(?:先|first\b)/iu,'').replace(/^[\s,，。:：]+|[\s,，。:：]+$/gu,''));
  if(parts.length===n&&parts.every(s=>s.length&&s.length<=96))return parts;
}

function namedTakes(voice,beats,fps){
  if(voice.length!==beats.length||voice.some((t,i)=>!t.name||Math.round(t.start*fps)!==beats[i].first))return;
  const names=voice.map(t=>t.name.replace(/\.[^.]+$/u,'').replace(/^[\d ._-]+/u,'').trim());
  if(names.some(name=>!/[\p{L}]/u.test(name)||/^(?:录音|原声|语音|旁白|音频|第.{1,3}段|audio|recording|voice|take|track|clip)[ _\d-]*$/iu.test(name)))return;
  return names;
}

function chapterBeats(chapters,take,n,fps,total){
  if(!Array.isArray(chapters)||chapters.length!==n||n<2||n>24||take.start!==0||take.offset||take.originalDuration)return;
  if(chapters.some(c=>!c||c.start_time==null||c.end_time==null||typeof c.tags?.title!=='string'))return;
  const starts=chapters.map(c=>Math.round(Number(c.start_time)*fps));
  const titles=chapters.map(c=>c.tags.title.trim());
  if(starts[0]!==0||new Set(titles).size!==n||titles.some(t=>!t||t.length>96||/[\p{C}]/u.test(t))||
     chapters.some((c,i)=>{
       const end=Number(c.end_time)*fps;
       return !Number.isFinite(end)||!Number.isInteger(starts[i])||
         Math.abs(end-(starts[i+1]??take.duration*fps))>2||end-starts[i]<fps-1;
     }))return;
  const beats=starts.map((first,i)=>({first,frames:(starts[i+1]??total)-first}));
  if(beats.every(b=>b.frames>=fps))return {titles,beats};
}

export function guidedOrder({brief,items,voice,beats,chapters,fps,total,match}){
  const n=items.length;
  if(n<2||n>24||items.some(a=>a.video)||reversed.test(brief))return;
  const explicit=outline(brief,n);
  if(!explicit&&negative.test(clean(brief)))return;
  const layout=voice.length===1&&chapterBeats(chapters,voice[0],n,fps,total);
  const timing=layout?.beats??beats;
  if(timing.length!==n)return;
  const titles=explicit??layout?.titles??namedTakes(voice,timing,fps);
  if(!titles||new Set(titles).size!==n)return;
  const parts=titles.map(text=>[{text}]);
  const hits=parts.map(row=>items.map(item=>match(row,item)));
  const matches=corroborate(hits,parts,items);
  const choices=voiceOrder(matches);
  const anchors=choices.filter(c=>c.matched);
  if(anchors.length<Math.max(2,Math.ceil(n/2))||
     !choices.some((c,i)=>c.matched&&matches[i][c.index].score>=4))return;
  return {beats:timing,choices,matches,source:explicit?'brief':layout?'chapters':'takes'};
}

// Only infer a visual build when an unordered set explicitly needs sorting.
// A blank scaffold, distinct parts in a shared ink, and their registered
// union must all exist. Similar colors or more objects alone do not suffice.
export function assembledOrder(items,brief){
  const request=clean(brief);
  if(items.length<4||items.length>8||negative.test(request)||reversed.test(request)||
     !/(?:乱序|顺序.{0,4}(?:乱|打散)|打乱|重新排序|顺序不对|按讲解排序)|\b(?:shuffled|out of order|unsorted)\b/iu.test(request)||
     /先|然后|再看|最后|顺序(?:为|是)(?!乱|打乱|被打散)|依次|→|->|逐渐|从.+到|\b(?:first|then|finally)\b/iu.test(request))return;
  const base=items[0];
  if(items.some(a=>a.video||a.faces?.length||a.words?.length||a.labels?.some(l=>l.confidence>=.5)||
     a.grid?.length!==9600||a.size.some((v,i)=>v!==base.size[i])||
     a.background.some((v,i)=>Math.abs(v-base.background[i])>10)))return;
  const empty=items.filter(a=>!a.groups?.length);
  if(empty.length!==1)return;
  const palette=items.flatMap(a=>a.groups.map(g=>g.rgb));
  const close=(a,b,d)=>a.every((v,j)=>Math.abs(v-b[j])<=d);
  if(!palette.some(rgb=>items.every(a=>a===empty[0]||a.groups.some(g=>close(g.rgb,rgb,24)))))return;
  const grids=items.map(a=>Buffer.from(a.grid,'hex'));
  const masks=items.map(()=>new Set());
  let stable=0,landmarks=0;
  for(let i=0;i<1600;i++){
    const colors=grids.map(g=>g.subarray(i*3,i*3+3));
    if(colors.every(rgb=>!close(rgb,base.background,50)))landmarks++;
    if(colors.every(rgb=>close(rgb,colors[0],18))){stable++;continue;}
    if(i<40||i>=1560||i%40===0||i%40===39)return;
    for(const [j,rgb] of colors.entries())if(palette.some(t=>close(rgb,t,26)))masks[j].add(i);
  }
  if(stable<880||landmarks<16)return;
  const order=items.map((_,i)=>i).sort((a,b)=>masks[a].size-masks[b].size);
  const union=masks[order.at(-1)],covered=new Set();
  if(items[order[0]]!==empty[0]||masks[order[0]].size>3||union.size<32)return;
  for(const [i,index] of order.slice(1,-1).entries()){
    const region=masks[index];
    if(region.size-masks[order[i]].size<Math.max(8,union.size*.09)||
       [...region].filter(p=>covered.has(p)||!union.has(p)).length>region.size*.08)return;
    for(const p of region)covered.add(p);
  }
  if([...union].filter(p=>!covered.has(p)).length>union.size*.08)return;
  return order;
}
