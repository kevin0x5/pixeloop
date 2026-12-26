import {Invalid} from './domain.mjs';
import {displayFace,textFace} from './film-type.mjs';

// Family names only. Each stack has a CJK fallback and ends in a generic
// family. Project files contain role IDs, never CSS, paths or font data.
const song='Georgia,"Songti SC","STSong","Source Han Serif SC","Noto Serif CJK SC","Noto Serif SC",SimSun,serif';
const faces={
  sans:{family:displayFace,weight:600,tracking:'-.008em'},
  serif:{family:song,weight:700,tracking:'.022em'},
  fangsong:{family:'Georgia,STFangsong,FangSong,"FangSong_GB2312",'+song,weight:500,tracking:'.045em'},
  kai:{family:'Georgia,"Kaiti SC",STKaiti,KaiTi,"KaiTi_GB2312",BiauKai,'+song,weight:500,tracking:'.048em'},
  rounded:{family:'"Avenir Next","Yuanti SC","Hiragino Maru Gothic ProN","YouYuan",'+displayFace,weight:600,tracking:'.01em'},
  hand:{family:'"Bradley Hand","Hannotate SC","HanziPen SC","Kaiti SC",STKaiti,KaiTi,'+song,weight:500,tracking:'.038em'},
};
const roles=['title','caption','body'];
export function readTypefaces(value){
  if(value===undefined)return;
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([key,id])=>
    !roles.includes(key)||typeof id!=='string'||!Object.hasOwn(faces,id)))
    throw new Invalid('请用支持的字体名称指定标题、字幕或正文字体。');
  const result=Object.fromEntries(roles.filter(k=>Object.hasOwn(value,k)).map(k=>[k,value[k]]));
  return Object.keys(result).length?result:undefined;
}

// Put longer aliases first: 仿宋体, 圆黑体 and 无衬线体 are atomic.
const names={
  fangsong:/仿宋(?:体)?|\bfang[ -]?song\b/iu,
  rounded:/圆体|圆润体|圆黑体|幼圆|\b(?:yuanti|rounded)\b/iu,
  sans:/黑体(?!辐射|光谱|吸收)|无衬线(?:体)?|苹方|微软雅黑|思源黑(?:体)?|\bsans(?:[ -]?serif)?\b/iu,
  serif:/宋体|明朝体|衬线体|思源宋(?:体)?|\b(?:songti|serif)\b/iu,
  kai:/楷体|楷书|正楷|\bkai(?:ti)?\b/iu,
  hand:/手写(?:体|字|风格|风)|手账体|\bhandwrit(?:ten|ing)\b/iu,
  reset:/(?:默认|自动)(?:的)?字体|默认字形|\bdefault font\b/iu,
};
const named=new RegExp(Object.entries(names).map(([key,re])=>'(?<'+key+'>'+re.source+')').join('|'),'giu');
const targets={
  title:/标题|片名|题目|片头字|主标|大字|\b(?:title|head(?:ing|line))s?\b/iu,
  caption:/字幕|旁白文字|解说词|\b(?:caption|subtitle)s?\b/iu,
  body:/正文|说明文字|内文|\bbody(?: text)?\b/iu,
};
const targetRoles=text=>roles.filter(k=>targets[k].test(text));
function automatic(text){
  if(/儿童绘本|少儿科普|幼儿启蒙|亲子动画|童趣(?:风|插画)|\bchildren's picture book\b/iu.test(text))return 'rounded';
  if(/手账风|旅行日记|手写日记|手绘日记|日记体/iu.test(text))return 'hand';
  if(/古诗(?:词|朗诵|赏析)|唐诗|宋词|水墨(?:国风|风|动画)|书法风/u.test(text))return 'kai';
  if(/人文纪录片|自然纪录片|历史纪录片|文学短片|散文诗|杂志风|画册风|东方美学|\beditorial (?:film|style)\b/iu.test(text))return 'serif';
  if(/科技发布会|产品演示|操作教程|软件教程|数据可视化|科普短视频/u.test(text))return 'sans';
}

const instruction=/(?:用|改成|改为|改回|换成|换为|换|设为|选|保持|保留|字体|字形|字型|全片|全部|统一|设成|恢复|重置|还原|\b(?:use|font|set|switch to))\s*(?:为|成|是|一下|中文|[：:]|思源|华文|方正|粗|细|的)?\s*$/iu;
const roleOnly=/^(?:主?标题|片名|片头字|字幕|正文|title|caption|subtitle|body)\s*[：:]?\s*$/iu;
const reversed=/^\s*(?:的|作为|用于|做|作|给|for(?: the)?)?\s*(?:主?标题|片名|字幕|正文|titles?|headings?|subtitles?|captions?|body(?: text)?)/iu;
const negative=/(?:不要|不用|别|避免|禁止|不使用|去掉|取消|不改|不想用|不喜欢|不需要|不采用|不选|不是|without|avoid|\bno|\bnot)[^，。]{0,10}$/iu;

// Only interpret the current instruction. Never scan subtitle rows, file
// names or the concatenated history of earlier edits for type directions.
export function requestedTypefaces(text,previous,{create=false}={}){
  const value={...readTypefaces(previous)};
  const brief=text.replace(/“[^”]*”|「[^」]*」|《[^》]*》|"[^"]*"|‘[^’]*’/gu,(quoted,at)=>{
    const word=quoted.slice(1,-1).trim();
    // Keep “宋体” as a font argument, not as the quoted name of a film.
    return !quoted.startsWith('《')&&instruction.test(text.slice(0,at))&&
      Object.values(names).some(re=>re.exec(word)?.[0]===word)?word:' ';
  });
  const auto=create&&automatic(brief.split(/[，,。;；！!？?\n]/u)
    .filter(s=>!/(?:不要|不用|避免|别用|不要用|不喜欢|不是|without|avoid)/iu.test(s)).join(' '));
  if(auto)value.title=auto;
  let pending=[];
  for(const part of brief.split(/[，,。;；！!？?\n]|但是|而是/u)){
    const entries=Array.from(part.matchAll(named));
    let offset=0;
    if(!entries.length){
      pending=roleOnly.test(part.trim().replace(/^(?:只改|只换|修改)/u,''))?targetRoles(part):[];
      continue;
    }
    for(const [i,m] of entries.entries()){
      const prefix=part.slice(offset,m.index).trim();
      offset=m.index+m[0].length;
      const after=part.slice(offset,entries[i+1]?.index);
      const scoped=targetRoles(prefix);
      if(negative.test(prefix)||/从$/u.test(prefix)&&/^(?:改|换)/u.test(after)){
        pending=scoped.length?scoped:targetRoles(after.match(reversed)?.[0]??'');
        continue;
      }
      if(/^(?:辐射|光谱|的?(?:区别|历史|起源|演变|特点|发展史)|不要|不变)/u.test(after.trim()))continue;
      const suffix=!scoped.length&&after.match(reversed);
      if(!instruction.test(prefix)&&!suffix&&!roleOnly.test(prefix)&&m[0]!==part.trim())continue;
      if(suffix)offset+=suffix[0].length;
      const to=scoped.length?scoped:suffix?targetRoles(suffix[0]):pending;
      pending=[];
      if(!to.length&&entries.length>1&&/^\s*(?:和|与|或|还是|对比|vs\b)/iu.test(after))continue;
      const id=Object.keys(m.groups).find(key=>m.groups[key]!==undefined);
      for(const role of to.length?to:roles){
        if(id==='reset')delete value[role];
        else value[role]=id;
      }
    }
  }
  return readTypefaces(value);
}

export function filmFonts(input){
  const spec=readTypefaces(input);
  const title=faces[spec?.title];
  return {
    title:title?.family??displayFace,
    caption:faces[spec?.caption]?.family??textFace,
    body:faces[spec?.body]?.family??textFace,
    ...(title&&{weight:title.weight,tracking:title.tracking}),
  };
}

export function filmFontCSS(input,structured=false){
  const spec=readTypefaces(input);
  if(!spec)return '';
  const font=filmFonts(spec);
  const title=structured?'#stage article h1':'h1,[data-pixeloop-title],[data-pixeloop-edit="title"],[data-pixeloop-safe-title]';
  const subtitle=structured?'#stage #caption':'[data-pixeloop-caption],#caption';
  const body=structured?'#stage article .lines,#stage article .lines p':'[data-pixeloop-body],#labels [data-pixeloop-read="label"]:not([data-pixeloop-title])';
  const blocks=[];
  if(spec.body)blocks.push(body+'{font-family:'+font.body+'!important}');
  if(spec.title){
    blocks.push(title+'{font-family:'+font.title+'!important}');
    if(structured)blocks.push(title+'.pl-cjk{font-weight:'+font.weight+'!important;letter-spacing:'+font.tracking+'!important}');
  }
  if(spec.caption)blocks.push(subtitle+'{font-family:'+font.caption+'!important}');
  return blocks.join('\n');
}
