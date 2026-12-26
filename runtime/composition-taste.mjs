import {reviewSize} from './film-rhythm.mjs';

const columns=6,rows=4;
const grid=(w,h)=>({x:Math.max(2,Math.round(w/32)),y:Math.max(2,Math.round(h/18)),bottom:Math.floor(h*.82)});
const round=value=>Number(value.toFixed(3));
const sameLayout=.86;
const normalize=value=>String(value??'').normalize('NFKC').replace(/[\p{P}\p{Z}\s]/gu,'').toLowerCase();
const slogan=/^(?:重新定义.{1,14}|让(?:每一份|每一次|每一个).{1,12}都有(?:无限)?可能|开启.{0,8}全新篇章|不止于.{1,10}更在于.{1,12}|解锁无限可能|赋能未来|让未来触手可及|unlockendlesspossibilities|reimaginethefuture|thefutureishere)$/u;
const removeCopy=/不要|别说|别用|不准|不许|禁止|避免|删掉|去掉|不出现|\b(?:avoid|omit|remove|never|don['’]t)\b/iu;

function keepsCopy(brief,phrase){
  return String(brief??'').split(/[。！？\n；;]/u)
    .some(clause=>normalize(clause).includes(phrase)&&!removeCopy.test(clause));
}

// Measure where contrast falls across the rendered image. Ignore the edges
// and bottom caption band. Weak gradients and palette changes should not
// dominate the signal. This locates a possible repetition for a reviewer.
export function layoutFingerprint(gray,width=96,height=54){
  const cells=Array(columns*rows).fill(0);
  const {x:insetX,y:insetY,bottom}=grid(width,height);
  const right=width-insetX;
  let total=0;
  for(let y=insetY;y<bottom;y++){
    for(let x=insetX;x<right;x++){
      const i=y*width+x;
      const edge=Math.max(Math.abs(gray[i+2]-gray[i-2]),Math.abs(gray[i+width*2]-gray[i-width*2]));
      if(edge<18)continue;
      const cell=Math.floor((y-insetY)*rows/(bottom-insetY))*columns+Math.floor((x-insetX)*columns/(right-insetX));
      const weight=Math.min(55,edge);
      cells[cell]+=weight;
      total+=weight;
    }
  }
  return total>=1400?cells.map(value=>round(value/total)):null;
}

export function layoutSimilarity(a,b){
  if(!a||!b)return null;
  return round(a.reduce((sum,part,i)=>sum+Math.min(part,b[i]),0));
}

// An authored box locates the point to inspect. The contrast map comes from
// the finished composite. Neither can establish visibility on its own.
export function focusReadings({subjects=[],frames,shots=[],width,height,fps}){
  if(!width||!height||!fps)return [];
  const [sw,sh]=reviewSize({width,height});
  const {x:ix,y:iy,bottom}=grid(sw,sh);
  const result=[];
  for(const shot of shots){
    const cues=subjects.filter(s=>s.shotId===shot.id&&s.check==='action'&&s.stage>=0&&s.boxes?.length);
    const peak=cues.find(s=>s.stage===1);
    if(!peak)continue;
    const [x,y,w,h]=peak.boxes[0];
    if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)continue;
    const frame=frames.find(f=>Math.abs(f.time-peak.at)<.5/fps);
    const cells=frame?.layout;
    const span=[Math.round(390*w),Math.round(390*height/width*h)];
    const flags=[];
    if(Math.min(...span)<16)flags.push('小屏细节');
    if(cells&&cells.length===columns*rows){
      // A high contrast contact partner is part of the action. Do not
      // call it a distraction or borrow its box from a different instant.
      const region=subjects.filter(s=>s.shotId===shot.id&&s.check==='action'&&
        Math.abs(s.at-peak.at)<.5/fps).flatMap(s=>s.boxes??[]);
      let local=0,away=0;
      for(const [i,mass] of cells.entries()){
        const col=i%columns,row=Math.floor(i/columns);
        const dx=(sw-2*ix)/columns,dy=(bottom-iy)/rows;
        const l=(ix+col*dx)/sw,r=(ix+(col+1)*dx)/sw;
        const t=(iy+row*dy)/sh,b=(iy+(row+1)*dy)/sh;
        if(region.some(([a,bx,c,d])=>a+c>=l&&a<r&&bx+d>=t&&bx<b))local=Math.max(local,mass);
        else away=Math.max(away,mass);
      }
      if(y<.8&&away>.12&&away>local*3)flags.push('画面别处的明暗对比更强');
    }
    const end=cues.find(s=>s.stage===2);
    const remaining=end?round(shot.endFrame/fps-end.at):null;
    if(remaining!=null&&remaining<.2&&shot===shots.at(-1))flags.push('结尾结果出现较晚');
    if(flags.length)result.push({shotId:shot.id,at:peak.at,span,remaining,flags});
  }
  return result;
}

export function tasteSignals({frames,samples,spoken=[],shots,fps,duration,brief}){
  const picks=(shots??[]).map(shot=>{
    const from=shot.startFrame/fps,to=shot.endFrame/fps;
    const goal=from+(to-from)*.64;
    const selected=frames.filter(f=>f.layout&&f.time>=from+(to-from)*.2&&f.time<to)
      .reduce((best,f)=>!best||Math.abs(f.time-goal)<Math.abs(best.time-goal)?f:best,null);
    return {shot,from,to,selected};
  });
  const signals=[];
  for(let i=1;i<picks.length-1;i++){
    const [a,b,c]=picks.slice(i-1,i+2);
    if(!a.selected||!b.selected||!c.selected)continue;
    // Adjacent chapters of one advancing path intentionally share a stage.
    const [x,y,z]=[a,b,c].map(p=>p.shot.flow);
    if(x?.story&&y?.story&&z?.story&&x.story.to===y.story.from&&y.story.to===z.story.from&&
       [x,z].every(f=>JSON.stringify([f.nodes,f.edges])===JSON.stringify([y.nodes,y.edges])))continue;
    const [first,mid,last]=[a,b,c].map(p=>p.shot.continuous);
    if(mid?.presentation&&first?.to===mid.from&&mid.to===last?.from&&
      [first,last].every(v=>v.motif===mid.motif&&JSON.stringify(v.presentation)===JSON.stringify(mid.presentation))&&
      [first,mid,last].every(v=>v.to>v.from)&&a.shot.endFrame===b.shot.startFrame&&b.shot.endFrame===c.shot.startFrame)continue;
    const comparisons=[[a,b],[b,c],[a,c]].map(([p,q])=>layoutSimilarity(p.selected.layout,q.selected.layout));
    if(!comparisons.every(score=>score>=sameLayout))continue;
    signals.push({id:'layout-'+b.shot.id,kind:'layout-repeat',at:b.selected.time,from:b.from,to:b.to,
      shots:[a.shot.id,b.shot.id,c.shot.id],times:[a,b,c].map(p=>p.selected.time),
      anchors:[a.selected.layout,c.selected.layout],similarity:Math.min(...comparisons),
      question:'三个镜头沿用了相似构图。中间一镜的构图帮助观众理解新的信息了吗？'});
    i++;
    if(signals.length>=2)break;
  }
  const matched=new Set();
  for(const line of spoken){
    const phrase=normalize(line.text);
    if(line.basis==='captions'||!line.sourceAudible||!slogan.test(phrase)||keepsCopy(brief,phrase))continue;
    const from=Math.max(0,line.from),to=Math.min(duration,line.to);
    if(!(from<to))continue;
    signals.push({id:'spoken-copy',kind:'spoken-copy',at:(from+to)/2,from,to,times:[],phrase,line:line.text,
      question:'这句旁白有没有说出此处画面里具体发生了什么？若涉及实际听感，按原速听这一句。'});
    matched.add(phrase);
    break;
  }
  for(const sample of samples){
    for(const line of sample.text??[]){
      const phrase=normalize(line);
      if(matched.has(phrase)||!slogan.test(phrase)||keepsCopy(brief,phrase))continue;
      const shot=picks.find(p=>sample.time>=p.from&&sample.time<p.to);
      signals.push({id:'copy-'+matched.size,kind:'generic-copy',at:sample.time,
        from:shot?.from??Math.max(0,sample.time-1),to:shot?.to??Math.min(duration,sample.time+1.5),
        times:[sample.time],phrase,line,
        question:'这行画面文字有本片才说得出的内容，还是在重复画面并未呈现的承诺？'});
      return signals;
    }
  }
  return signals;
}

export function decideTaste(signals,decisions,pictures){
  const available=pictures.filter(sheet=>sheet.kind==='taste').flatMap(sheet=>sheet.frames);
  return signals.map(({anchors,...hint})=>{
    const covered=hint.times.every(t=>available.some(at=>Math.abs(t-at)<.00001));
    const replies=(decisions??[]).filter(row=>row.id===hint.id);
    const answer=replies.length===1?replies[0]:null;
    if(!covered||!answer?.observation?.trim()||!answer?.impact?.trim())return {...hint,verdict:'unreviewed'};
    if(!['keep','edit','watch'].includes(answer.verdict)||answer.verdict!=='keep'&&!answer.revision?.trim())
      return {...hint,verdict:'unreviewed'};
    return {...hint,verdict:answer.verdict,observation:answer.observation.trim().slice(0,250),
      impact:answer.impact.trim().slice(0,250),...(answer.revision&&{revision:answer.revision.trim().slice(0,250)})};
  });
}

export function tasteTarget(signal){
  return signal.kind==='layout-repeat'?{kind:signal.kind,anchors:signal.anchors}:
    {kind:signal.kind,phrase:signal.phrase};
}

export function validTasteTarget(target){
  return target?.kind==='layout-repeat'&&Array.isArray(target.anchors)&&target.anchors.length===2&&
    target.anchors.every(anchor=>Array.isArray(anchor)&&anchor.length===columns*rows&&anchor.every(v=>Number.isFinite(v)&&v>=0&&v<=1))||
    ['generic-copy','spoken-copy'].includes(target?.kind)&&typeof target.phrase==='string'&&slogan.test(target.phrase);
}

export function tasteStillPresent(target,{layout,text}){
  if(target.kind!=='layout-repeat')return text?.some(line=>slogan.test(normalize(line)))??false;
  if(!layout)return true;
  return target.anchors.every(anchor=>layoutSimilarity(anchor,layout)>=sameLayout);
}
