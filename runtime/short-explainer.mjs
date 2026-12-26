// Infer a phone canvas only for a requested delivery, never from a
// comparison with another platform or a manually selected canvas.
export function phoneDelivery(text){
  const brief=text.normalize('NFKC');
  if(/(?:not|avoid|never|without)\s+(?:for\s+)?(?:youtube shorts|tiktok|vertical video|instagram reels)\b/iu.test(brief))return false;
  if(/不要竖屏|不做竖版|无需竖屏|别用竖屏/u.test(brief))return false;
  if(/(?:不要|不用|不做|不发|避免|无需|非|并非|不投|不传|不适配)[^,，。；\n]{0,10}(?:抖音|视频号|竖屏|竖版|短视频)/u.test(brief))return false;
  return /竖屏|竖版|竖向短片|vertical (?:video|short)|\b(?:for |on |make (?:a |an )?)(?:youtube shorts?|tiktok|instagram reels?)\b|(?:科普|讲解)短片|(?:抖音|视频号)(?:上|用|的|里)?(?:做|发|讲|解释|演示)|(?:发(?:布)?(?:到|在|上)?|上传(?:到|至)?|适合|适配|投放(?:到)?|给|面向|用于|做(?:个|一条|一个|一支)?)\s*(?:微信)?(?:抖音|视频号)|(?:抖音|视频号)(?:上用|发布|竖版|短片|科普|短视频|口播)|(?:科普|讲解|口播)短视频|短视频(?:科普|讲解|口播)/iu.test(brief);
}

export function explainShort(input){
  if(typeof input!=='string')return false;
  const brief=input.normalize('NFKC').replace(/\n桌面创作设置 [^\n]+/gu,'');
  if(/(?:不用|不做|不要|无需|别做|取消)(?:这条)?\s*(?:做|拍|加)?(?:科普|讲解)|\b(?:no|without) (?:an? )?(?:explainer|explanation)\b/iu.test(brief))return false;
  const explicit=/科普|原理|科学实验|知识讲解|科学讲解|科学动画|讲解短(?:片|视频)|短视频讲解|\b(?:science|physics|chemistry|explainer)\b/iu.test(brief);
  const short=phoneDelivery(brief)||/短视频|短片|短动画|9\s*:\s*16|\bshort (?:video|film|explainer|animation)\b/iu.test(brief);
  const timed=/(?:^|[^\d.])(?:[1-9]\d?|1[0-7]\d|180)\s*(?:秒|[- ]?s(?:ec(?:ond)?s?)?\b)|(?:一|两|二|三|[123])\s*分钟/iu.test(brief);
  if(!(short||timed&&explicit))return false;
  if(explicit)return true;
  return !/带货|广告|宣传片|种草|产品发布|品牌|购买|转化率|促销|教程|段子|剧情|\b(?:promo|marketing|tutorial|advertisement)\b/iu.test(brief)&&
    /为什么|为何|怎么会|讲清|讲明白|解释|揭秘|成因|现象|谁(?:先|更)|哪[个边种侧条颗]更|哪(?:个|种|一[种个])会|会发生什么|如何(?:运作|形成|产生|工作)|\b(?:why|what happens|how (?:do|does|can|is|are)|explain)\b/iu.test(brief);
}

// An explicit running time takes priority over imported narration.
export const shortDefaultSeconds=24;
export function minuteDuration(brief){
  const m=brief.normalize('NFKC').match(/(?:^|[^\d.])([一两二三123])\s*分钟(?:的|科普|讲清|讲解|短|视频|动画|[，,。!！]|$)/u);
  return m?60*({'一':1,'两':2,'二':2,'三':3}[m[1]]??Number(m[1])):undefined;
}

// At conversational speed a break of about a third of a second can
// separate phrases. Retain longer breaks as stronger candidates.
export const phrasePause=(take,i)=>(take.pauseLengths?.[i]??.6)>=.35;

// Suggested picture cut points, not inferred words. Spread the shots
// across the voice, prefer real pauses, and retain the full recording.
export function pictureBeats(recordings,imageCount,fps,totalFrames){
  if(!recordings?.length||!imageCount||recordings.some(r=>!r.placed))return;
  const end=Math.ceil(Math.max(...recordings.map(r=>r.start+r.duration))*fps-1e-8);
  const last=totalFrames??end;
  if(last<end||!Number.isInteger(last)||last<=0)return;
  // One photo per recorded take. Unequal explanations need unequal
  // holds. A longer requested film holds the final image through the tail.
  if(imageCount===recordings.length&&imageCount<=24&&recordings[0].start===0&&
      recordings.every((r,i)=>r.duration>=.8&&(!i||Math.abs(r.start-recordings[i-1].start-recordings[i-1].duration)<1/fps))){
    const edges=recordings.map(r=>Math.round(r.start*fps));
    return edges.map((first,i)=>({first,frames:(edges[i+1]??last)-first}));
  }
  const count=Math.min(imageCount,Math.max(1,Math.floor(end/(1.25*fps))),24);
  const ideal=end/count;
  const gaps=recordings.flatMap(r=>[{time:r.start,weight:1},...(r.pauses??[]).map((p,i)=>({
    time:r.start+p,weight:Math.min(1,r.pauseLengths?.[i]??.6),
  })).filter((_,i)=>phrasePause(r,i))]).map(g=>({frame:Math.round(g.time*fps),weight:g.weight}));
  // Pick the sequence as a whole. Greedy snapping can leave the last
  // image on a syllable even when several well-spaced breaths exist.
  let prior=[{frame:0,cost:0}];
  for(let i=1;i<=count;i++){
    const aim=Math.round(i*ideal);
    const choices=i===count?[{frame:end,weight:1}]:
      gaps.filter(g=>Math.abs(g.frame-aim)<ideal*.48)
        .sort((a,b)=>b.weight-a.weight||Math.abs(a.frame-aim)-Math.abs(b.frame-aim))
        .slice(0,24).concat({frame:aim,weight:0});
    prior=choices.map(({frame,weight})=>{
      let best=Infinity,previous;
      for(const step of prior){
        const span=(frame-step.frame)/ideal;
        if(span<.52)continue;
        const cost=step.cost+(span-1)**2+.55*(1-weight);
        if(cost<best){best=cost;previous=step;}
      }
      return {frame,cost:best,previous};
    });
  }
  const edges=[];
  for(let step=prior[0].previous;step;step=step.previous)edges.unshift(step.frame);
  return edges.map((first,i)=>({first,frames:(edges[i+1]??last)-first}));
}

export const shortDirection='Use shortFilm cues. Open on a visible question, comparison or result. Show the outcome early, trace the cause on the same object and test the explanation with one variable changed. Verify claims, units and assumptions against reliable sources. Mark diagrams, slow motion and illustrative scales. Use one short caption at a time, clear of the right edge and bottom controls. Check the opening and answer muted at phone size, then listen through the whole cut. Never publish automatically.';
