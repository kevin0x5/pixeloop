import { Invalid } from './domain.mjs';

export const captionPolicy=6;
export const captionModes=['clean','verbatim'];

// Estimate time for a deliberately held result (price, date, instruction).
// Do not infer visible words from a shot title, dialogue or a description.
export function readingFrames(copy,fps){
  if(typeof copy!=='string'||!copy.trim()||!(fps>0))return 0;
  const text=copy.normalize('NFKC').trim();
  const cjk=/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
  const characters=text.match(cjk)?.length??0;
  const words=text.replace(cjk,' ').match(/[\p{L}\p{M}\p{N}]+/gu)??[];
  const attention=words.reduce((n,w)=>n+Math.ceil(w.length/9),0);
  const breaks=Math.min(3,text.match(/[，,、；;。!！?？\n]+/gu)?.length??0);
  const seconds=.28+characters/7+attention/3.6+breaks*.1;
  return Math.ceil(Math.max(.72,seconds)*fps);
}

// DOM text is a search hint only. A match can be occluded and lettering
// painted in an image can be perfectly legible without any DOM text.
export function readingSamples(samples,shot,fps){
  const check=shot?.check;
  if(!check?.readText||!Number.isInteger(check.throughFrame))return;
  const first=shot.startFrame+check.frame,last=shot.startFrame+check.throughFrame;
  const tidy=s=>s.normalize('NFKC').replace(/\s+/gu,'');
  const expected=tidy(check.readText);
  // Ignore presentational separators, never decimal signs, time codes,
  // minus signs or punctuation inside a number. Keep literal hits separate.
  const soft=s=>s.replace(/(?<!\d)[,，、；;。!?！？]|[,，、；;。!?！？](?!\d)/gu,'');
  const target=soft(expected);
  const contains=(text,word)=>{
    if(!word)return false;
    for(let pos=text.indexOf(word);pos>=0;pos=text.indexOf(word,pos+1)){
      if(/^\d/u.test(word)&&/[\d.+\-−:/]$/u.test(text.slice(0,pos)))continue;
      if(/\d$/u.test(word)&&/^(?:\d|[.,:/]\d)/u.test(text.slice(pos+word.length)))continue;
      if(/\d/u.test(word)&&/^\/[\p{L}\d]/u.test(text.slice(pos+word.length)))continue;
      return true;
    }
    return false;
  };
  const points=new Map();
  for(const {time,text} of samples){
    const frame=Math.round(time*fps);
    if(frame<first||frame>last||!Array.isArray(text))continue;
    const copy=tidy(text.join(''));
    points.set(frame,contains(copy,expected)?2:contains(soft(copy),target)?1:0);
  }
  const missed=[...points.keys()].sort((a,b)=>a-b).filter(f=>!points.get(f));
  const inside=missed.find(f=>f>first&&f<last);
  const matches=points.size-missed.length;
  const equivalent=[...points.values()].filter(value=>value===1).length;
  const span=points.has(first)&&points.has(last)&&matches===points.size&&points.size>=2;
  return {samples:points.size,domMatches:matches-equivalent,
    ...(equivalent&&{punctuationVariants:equivalent}),
    ...(span&&{sampledSpanSeconds:+((last-first+1)/fps).toFixed(4),
      recommendedSeconds:readingFrames(check.readText,fps)/fps,
      largestGapSeconds:Math.max(...[...points.keys()].sort((a,b)=>a-b).map((f,i,all)=>i?(f-all[i-1])/fps:0))}),
    ...(missed.length&&{firstUnmatched:missed[0]/fps}),
    ...(matches&&inside!==undefined&&{inspectAt:inside/fps})};
}

// Keep every sample time, but only send unchanged on-screen copy once.
export function visibleCopyRuns(samples){
  const runs=[];
  let previous;
  for(const {time,text} of samples){
    const copy=text;
    const signature=JSON.stringify(copy);
    if(previous===signature)(runs.at(-1).alsoAt??=[]).push(time);
    else runs.push({time,text:copy});
    previous=signature;
  }
  return runs;
}

export function checkReadingIssue(issue,checks=[]){
  if(issue.action!=='revise')return issue;
  if(issue.critical===false)return {...issue,action:'note'};
  if(issue.basis!=='reading-time'||!Number.isFinite(issue.visibleSeconds)||issue.visibleSeconds<0)return issue;
  const held=checks.find(c=>c.at<=issue.at&&c.through>=issue.at&&c.reading?.sampledSpanSeconds);
  if(!held||held.reading.sampledSpanSeconds<=issue.visibleSeconds+.1)return issue;
  // Disagreement is not a pass. Resolve against actual playback rather
  // than spending a revision on contradictory timing estimates.
  return {...issue,action:'watch',critical:true,from:held.at,to:held.through,
    observation:issue.observation+' 页面文字在首尾样本间跨度为 '+held.reading.sampledSpanSeconds+' 秒，请核实实际可读时长和遮挡。'};
}

export function captionReviewSummary(report){
  if(!report)return report;
  const {inkSamples,...summary}=report;
  return inkSamples?{...summary,sampledFrames:inkSamples.length,
    visibleFrames:inkSamples.filter(sample=>sample.visible).length}:summary;
}

export function formatCaption(text,mode='clean'){
  if(mode==='verbatim')return text;
  return text.replace(/(?<=[\p{L}\p{N}”’」』）】》〉])。(?=[\s”’」』）】》〉"')\]]*$)|(?<=\p{Script=Han})\.(?=[\s”’」』）】》〉"')\]]*$)/u,'');
}

export function captionTiming(cues){
  return cues.flatMap(({start,end,text})=>{
    const han=(text.match(/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/gu)??[]).length;
    const words=(text.match(/[\p{Script=Latin}\p{N}]+/gu)??[]).length;
    const duration=end-start;
    const recommended=readingFrames(text,100)/100;
    if(han+words<4||duration>=.65&&duration>=recommended*.82)return [];
    return [{from:start,to:end,text,kind:'reading-time',recommendedSeconds:recommended,
      observation:'这句字幕显示 '+duration.toFixed(2)+' 秒，建议留约 '+recommended+' 秒。'}];
  });
}

export function parseCaptionChecks(checks, { fps, duration }) {
  if (checks === undefined) return null;
  const { minFontSize, cues, punctuation='clean' } = checks ?? {};
  if (!Number.isFinite(minFontSize) || minFontSize <= 0 || minFontSize > 400 ||
      !Array.isArray(cues) || !cues.length || cues.length > 120 || !captionModes.includes(punctuation)) {
    throw new Invalid('字幕验收须提供最小字号及 1–120 条字幕。');
  }
  const frames = [];
  const normalized=[];
  let previous = 0;
  for (const cue of cues) {
    const { start, end, text, punctuation:mode=punctuation } = cue ?? {};
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < previous || end > duration ||
        typeof text !== 'string' || !text.trim() || text.length > 600 || !captionModes.includes(mode)) {
      throw new Invalid('字幕须使用片内时间且顺序排列，文字不能为空。');
    }
    const first = Math.ceil(start * fps - 1e-8);
    const last = Math.ceil(end * fps - 1e-8) - 1;
    if (first > last) throw new Invalid('每条字幕至少须覆盖一个输出帧。');
    const {minReadableSeconds,visualSubject,visualPhrase}=cue;
    if(minReadableSeconds!==undefined&&(!Number.isFinite(minReadableSeconds)||minReadableSeconds<=0||minReadableSeconds>duration))
      throw new Invalid('字幕完整阅读时长须在影片时长内。');
    if(visualSubject!==undefined&&(typeof visualSubject!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(visualSubject)))
      throw new Invalid('字幕对应的画面主体编号无效。');
    if(visualPhrase!==undefined&&(!visualSubject||typeof visualPhrase!=='string'||!visualPhrase.trim()||!text.includes(visualPhrase)))
      throw new Invalid('画面关键词须出现在字幕里，并关联画面主体。');
    const shown=formatCaption(text,mode);
    const index=normalized.length;
    normalized.push({start,end,text:shown,...(cue.cue!==undefined&&{cue:cue.cue}),...(minReadableSeconds!==undefined&&{minReadableSeconds}),
      ...(visualSubject&&{visualSubject}),...(visualPhrase&&{visualPhrase}),...(shown!==text&&{sourceText:text}),...(mode==='verbatim'&&{punctuation:mode})});
    for (const frame of new Set([first, Math.floor((first + last) / 2), last])) {
      frames.push({frame,text:shown,index});
    }
    previous = end;
  }
  return {minFontSize,punctuation,frames,cues:normalized};
}

// Runs only on subtitle text nodes, keeping any per-word formatting intact.
export function captionRenderer(format,cues,style){
  const edited=new Map();
  let safety;
  return async time=>{
    safety??=window.pixeloopKit?.titleSafety?.();
    safety?.reset();
    window.pixeloopTitleChecks=[];
    for(const [node,{original,shown}] of edited)if(node.data===shown)node.data=original;
    edited.clear();
    await window.pixeloopFrame(time);
    if(safety)for(const el of document.querySelectorAll('[data-pixeloop-safe-title]')){
      const result=safety.fit(el);
      if(result)window.pixeloopTitleChecks.push(result);
    }
    const active=cues.find(cue=>time>=cue.start-1e-8&&time<cue.end-1e-8);
    const mode=active?.punctuation??style;
    if(mode==='verbatim')return;
    for(const caption of document.querySelectorAll('[data-pixeloop-caption]')){
      if(caption.hidden||!caption.getClientRects().length)continue;
      const walker=document.createTreeWalker(caption,NodeFilter.SHOW_TEXT);
      const nodes=[];
      while(walker.nextNode()){
        const node=walker.currentNode;
        const parent=node.parentElement;
        if(node.data&&parent?.getClientRects().length&&getComputedStyle(parent).visibility==='visible')nodes.push(node);
      }
      const source=nodes.map(node=>node.data).join('');
      const display=format(source,mode);
      if(display===source)continue;
      let index=0;
      while(index<display.length&&source[index]===display[index])index++;
      for(const node of nodes){
        if(index>=node.length){index-=node.length;continue;}
        const original=node.data;
        node.deleteData(index,source.length-display.length);
        edited.set(node,{original,shown:node.data});
        break;
      }
    }
  };
}

// Executed in Chromium after seeking the actual composition to the sampled frame.
export function inspectCaption(expected,minFontSize) {
  const problem=issue=>({issue});
  const normalize=text=>text.trim().replace(/\s+/gu,' ').replace(/(?<=[\p{Script=Han}，。！？、：；]) (?=[\p{Script=Han}，。！？、：；])/gu,'');
  const visible = [...document.querySelectorAll('[data-pixeloop-caption]')].filter(el => {
    const bounds = el.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return false;
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) < .5) return false;
    }
    return true;
  });
  if (visible.length !== 1 || normalize(visible[0].innerText??visible[0].textContent) !== normalize(expected))
    return {issue:'可见字幕与时间线文字不一致',absent:visible.length===0||visible.length===1&&!(visible[0].innerText??visible[0].textContent).trim()};
  const caption = visible[0];
  const bounds = caption.getBoundingClientRect();
  const fontSize = Number.parseFloat(getComputedStyle(caption).fontSize) * bounds.height / (caption.offsetHeight || bounds.height);
  if (fontSize < minFontSize - .25) return problem('字幕字号小于设定值');
  const clip = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  for (let node = caption; node; node = node.parentElement) {
    const style = getComputedStyle(node), rect = node.getBoundingClientRect();
    if (style.overflowX !== 'visible') {
      clip.left = Math.max(clip.left, rect.left);
      clip.right = Math.min(clip.right, rect.right);
    }
    if (style.overflowY !== 'visible') {
      clip.top = Math.max(clip.top, rect.top);
      clip.bottom = Math.min(clip.bottom, rect.bottom);
    }
  }
  const walker = document.createTreeWalker(caption, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const rows=[];
  let margin=Infinity;
  let x1=innerWidth,y1=innerHeight,x2=0,y2=0;
  while (walker.nextNode()) {
    if (!walker.currentNode.textContent.trim()) continue;
    let alpha=1;
    for(let parent=walker.currentNode.parentElement;parent;parent=parent.parentElement){
      const style=getComputedStyle(parent);
      alpha*=Number(style.opacity);
      if(alpha<.5||style.contentVisibility==='hidden')return problem('字幕中有文字未完整显示');
      if(parent===caption)break;
    }
    range.selectNodeContents(walker.currentNode);
    for (const rect of range.getClientRects()) {
      if (!rect.width || !rect.height) continue;
      if (rect.left < clip.left - 1 || rect.right > clip.right + 1 || rect.top < clip.top - 1 || rect.bottom > clip.bottom + 1) {
        return problem('字幕在画幅内被裁切');
      }
      const center=(rect.top+rect.bottom)/2;
      if(!rows.some(y=>Math.abs(y-center)<fontSize*.48))rows.push(center);
      x1=Math.min(x1,rect.left);y1=Math.min(y1,rect.top);
      x2=Math.max(x2,rect.right);y2=Math.max(y2,rect.bottom);
      margin=Math.min(margin,rect.left/innerWidth,(innerWidth-rect.right)/innerWidth,
        rect.top/innerHeight,(innerHeight-rect.bottom)/innerHeight);
    }
  }
  const x=Math.max(0,Math.floor(x1)-2),y=Math.max(0,Math.floor(y1)-2);
  const width=Math.min(innerWidth,Math.ceil(x2)+2)-x,height=Math.min(innerHeight,Math.ceil(y2)+2)-y;
  return rows.length&&width>0&&height>0?{rows:rows.length,edge:Math.round(margin*1000)/1000,
    bounds:{x,y,width,height}}:problem('没有可见的字幕字形');
}
