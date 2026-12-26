// Runs only inside the disposable inspection page. Canvas draw calls are
// search hints, never proof of visibility (clipping and later paint can hide them).
export async function sampleReadouts(time){
  const canvas=document.querySelector('[data-story-clock] canvas');
  const ctx=canvas?.getContext('2d');
  if(!ctx||!Object.isExtensible(ctx)){await window.pixeloopCapture(time);return [];}
  const marks=[],restore=[];
  try{
    for(const method of ['fillText','strokeText']){
      const saved=Object.getOwnPropertyDescriptor(ctx,method);
      const paint=ctx[method];
      if(typeof paint!=='function'||saved&&!saved.configurable)continue;
      Object.defineProperty(ctx,method,{configurable:true,writable:true,value:function(...args){
        const result=paint.apply(this,args);
        const [value,x,y]=args;
        if(this===ctx&&marks.length<80&&ctx.globalAlpha>=.45&&
          (typeof value==='string'||typeof value==='number')&&Number.isFinite(x)&&Number.isFinite(y)){
          const point=ctx.getTransform().transformPoint({x,y});
          const u=point.x/canvas.width,v=point.y/canvas.height;
          const text=String(value).trim().replace(/\s+/gu,' ').slice(0,64);
          if(text&&u>=0&&v>=0&&u<=1&&v<=1)marks.push({text,x:+u.toFixed(3),y:+v.toFixed(3)});
        }
        return result;
      }});
      restore.push(()=>{if(saved)Object.defineProperty(ctx,method,saved);else delete ctx[method];});
    }
    await window.pixeloopCapture(time);
  }finally{for(const reset of restore)reset();}
  return marks;
}

// Match the same label, unit and spatial anchor. Never compare different
// series on a chart or infer a contradiction from a changing number alone.
export function readoutChanges(samples){
  let prior=new Map();
  const found=[];
  for(const {time,marks=[]} of samples){
    const current=new Map();
    for(const mark of marks){
      const m=/^([^\d+\-−=]{0,18}?)[\s:：]*([+−-]?\d{1,9}(?:\.\d{1,6})?)\s*([\p{L}%°℃²³/]{0,10})$/u.exec(mark.text.normalize('NFKC'));
      if(!m)continue;
      const near=marks.filter(p=>p!==mark&&!/\d/u.test(p.text)&&p.text.length<=18&&
        Math.abs(p.y-mark.y)<.035&&p.x<=mark.x&&mark.x-p.x<.32)
        .sort((a,b)=>Math.hypot(a.x-mark.x,a.y-mark.y)-Math.hypot(b.x-mark.x,b.y-mark.y))[0];
      const label=m[1].trim()||near?.text||'',unit=m[3];
      if(!label&&!unit)continue;
      const value=Number(m[2].replace('−','-'));
      const key=JSON.stringify([label,unit]);
      const row={label,unit,value,x:mark.x,y:mark.y,time};
      const list=current.get(key)??[];
      if(!list.some(p=>p.x===row.x&&p.y===row.y&&p.value===row.value))list.push(row);
      current.set(key,list);
    }
    for(const [key,rows] of current){
      const before=prior.get(key);
      if(!before||time<=before[0].time||time-before[0].time>1.5)continue;
      const near=(a,b)=>Math.abs(a.x-b.x)<.04&&Math.abs(a.y-b.y)<.025;
      for(const row of rows){
        const prev=before.filter(p=>near(p,row));
        if(prev.length!==1||rows.filter(r=>near(r,prev[0])).length!==1)continue;
        const p=prev[0];
        if(p.value===row.value)continue;
        const reset=p.value!==0&&row.value===0;
        const change={label:p.label,unit:p.unit,from:p.time,at:time,was:p.value,now:row.value,
          point:[row.x,row.y],...(reset&&{reset:true})};
        // Keep a bounded set even on animated counters.
        if(found.length<8)found.push(change);
        else if(reset){
          const i=found.findIndex(item=>!item.reset);
          if(i>=0)found[i]=change;
        }
      }
    }
    prior=current;
  }
  return found.sort((a,b)=>Number(!!b.reset)-Number(!!a.reset)||a.at-b.at).slice(0,4);
}

// A claim about motion needs more than a lone still. Keep a blocking
// playback requirement if the editor did not see the interval in question.
// Independent action evidence, copy, clipping and audio have their own gates.
export function checkMotionIssue(issue,pictures,duration){
  if(issue.basis!=='motion'||issue.action!=='revise'||issue.dimension==='sound'||
     !Number.isFinite(issue.at)||issue.critical===false)return issue;
  const at=issue.at;
  const from=Math.max(0,at-6,Number.isFinite(issue.from)&&issue.from<=at?issue.from:at-.7);
  const to=Math.min(duration,at+6,Number.isFinite(issue.to)&&issue.to>at?issue.to:at+.7);
  const seen=new Set(pictures.filter(p=>/^candidate(?:-\d+)?$/u.test(p.kind))
    .flatMap(p=>p.frames??[]).filter(t=>t>=from&&t<to));
  if(seen.size>=2&&(issue.dimension!=='transition'||Math.min(...seen)<at&&Math.max(...seen)>=at))return issue;
  return {...issue,from,to,action:'watch',critical:true,
    observation:issue.observation+' 这段的抽帧不足以判断连续动作，需要原速回看。'};
}

// Existing in-shot samples only. When an object crosses the screen between
// two key poses, show the movement as well as the landings to the editor.
export function bridgeFrames(contracts,samples){
  const rows=[];
  for(const {beforeAt,actionAt,resultAt} of contracts){
    for(const [from,to] of [[beforeAt,actionAt],[actionAt,resultAt]]){
      if(!(to-from>=.45))continue;
      const middle=(to+from)/2;
      const choice=samples.filter(s=>s.time>from+.15*(to-from)&&s.time<to-.15*(to-from))
        .sort((a,b)=>Math.abs(a.time-middle)-Math.abs(b.time-middle))[0];
      if(choice)rows.push({span:to-from,at:choice.time});
    }
  }
  return rows.sort((a,b)=>b.span-a.span).map(row=>row.at);
}
