// Runs inside the frame renderer. Each draw starts from the authored pose.
// Inspect the actual line boxes, not the often much wider heading element.
export function titleSafety(){
  let edited=[];
  function reset(){
    for(const {el,key,value,priority,applied} of edited){
      if(el.style.getPropertyValue(key)!==applied)continue;
      if(value)el.style.setProperty(key,value,priority);else el.style.removeProperty(key);
    }
    edited=[];
  }
  function write(el,key,setting){
    const {style}=el;
    const entry={el,key,value:style.getPropertyValue(key),priority:style.getPropertyPriority(key)};
    style.setProperty(key,setting,'important');
    edited.push({...entry,applied:style.getPropertyValue(key)});
  }
  function read(el){
    const r=document.createRange();
    r.selectNodeContents(el);
    const lines=Array.from(r.getClientRects()).filter(b=>b.width>.5&&b.height>.5);
    if(!lines.length)return;
    return {left:Math.min(...lines.map(b=>b.left)),top:Math.min(...lines.map(b=>b.top)),
      right:Math.max(...lines.map(b=>b.right)),bottom:Math.max(...lines.map(b=>b.bottom))};
  }
  const area=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*
    Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
  function fit(el,stage){
    const result=state=>({state,text:el.textContent.trim().slice(0,96)});
    if(!el||!el.textContent.trim()||!el.getClientRects().length)return;
    const rect=stage?.getBoundingClientRect(),zoom=rect?rect.width/stage.offsetWidth:1;
    if(!Number.isFinite(zoom)||zoom<=0)return;
    const viewport=rect??{left:0,top:0,right:innerWidth,bottom:innerHeight};
    let {left,top,right,bottom}=viewport,alpha=1;
    for(let n=el;n;n=n.parentElement){
      const s=getComputedStyle(n);
      alpha*=Number(s.opacity);
      if(alpha<.65||s.display==='none'||s.contentVisibility==='hidden'||s.visibility!=='visible')return;
      if(n===stage)break;
      if(s.clipPath!=='none'||s.maskImage&&s.maskImage!=='none')return;
      if(s.overflowX==='visible'&&s.overflowY==='visible')continue;
      const b=n.getBoundingClientRect();
      if(s.overflowX!=='visible'){left=Math.max(left,b.left);right=Math.min(right,b.right);}
      if(s.overflowY!=='visible'){top=Math.max(top,b.top);bottom=Math.min(bottom,b.bottom);}
    }
    const before=read(el);
    if(!before||right<=left||bottom<=top)return;
    const clipped=box=>box.left<left-zoom||box.top<top-zoom||box.right>right+zoom||box.bottom>bottom+zoom;
    if(!clipped(before))return;
    const w=before.right-before.left,h=before.bottom-before.top;
    // Do not drag offscreen actors, masking effects or intentional
    // entrances back into frame. Escalate ambiguous cases to inspection.
    if(area(before,{left,right,top,bottom})<w*h*.62)return result('review');
    const style=getComputedStyle(el);
    if(style.rotate!=='none'||style.writingMode!=='horizontal-tb')return result('review');
    const shrink=Math.min(1,(right-left-4*zoom)/w,(bottom-top-4*zoom)/h);
    const scale=style.scale==='none'?1:Number(style.scale);
    const base=style.translate==='none'?[0,0]:style.translate.split(' ').map(s=>s.endsWith('px')?parseFloat(s):NaN);
    if(shrink<.84||!(scale>0)||base.length>2||!base.every(Number.isFinite))return result('review');
    const saved=edited;
    edited=[];
    let keep=false;
    try{
      if(shrink<1)write(el,'scale',String(scale*shrink));
      const box=shrink<1?read(el):before;
      if(!box)return result('review');
      const dx=Math.max(left-box.left+zoom,Math.min(0,right-box.right-zoom))/zoom;
      const dy=Math.max(top-box.top+zoom,Math.min(0,bottom-box.bottom-zoom))/zoom;
      if(Math.abs(dx)>.16*(right-left)/zoom||Math.abs(dy)>.14*(bottom-top)/zoom)return result('review');
      if(dx||dy)write(el,'translate',(base[0]+dx)+'px '+((base[1]??0)+dy)+'px');
      const after=read(el);
      if(!after||clipped(after))return result('review');
      // A narrower title must not cover a caption or another line.
      const parent=el.closest('article')??stage??document;
      const avoid=[...parent.querySelectorAll('.name,.lines,[data-pixeloop-read]'),
        ...document.querySelectorAll('[data-pixeloop-caption]')];
      for(const sibling of avoid){
        if(el.contains(sibling)||sibling.contains(el)||!sibling.textContent.trim())continue;
        const text=read(sibling);
        if(text&&area(after,text)>area(before,text)+zoom*zoom)return result('review');
      }
      keep=true;
      return {...result('adjusted'),dx,dy,scale:shrink};
    }finally{
      if(!keep)reset();
      edited=saved.concat(edited);
    }
  }
  return {reset,fit};
}
