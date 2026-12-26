// Both structured scenes and the code helpers resolve these families locally.
export const displayFace='"Avenir Next","Inter","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif';
export const textFace='-apple-system,BlinkMacSystemFont,"Inter","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif';

// Serialized into the frame renderer. All measurements use composition pixels,
// so the player zoom and the order of seeks do not affect the exported lines.
export function filmType(width,height){
  const short=Math.min(width,height),portrait=height>width*1.15;
  const pen=document.createElement('canvas').getContext('2d');
  const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter('zh',{granularity:'word'}):null;
  const cjk=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
  const cache=new Map();
  function safeBoundary(text,i){
    const a=text.slice(0,i).trimEnd(),b=text.slice(i).trimStart();
    if(!a||!b||/[“‘《（【(「『]$/u.test(a)||/^[”’》），。！？：；、】」』,.!?;:)]/u.test(b))return false;
    if(/[\d.％%°]$/u.test(a)&&/^(?:\d|[.,%％℃°倍秒分小时年月日千米克毫厘]|(?:k?m|cm|mm|kg|mg|ml|g|s|ms|hz|fps|px|gb|mb|db)\b)/iu.test(b))return false;
    if((/\d\s*(?:cm|mm|km|m)$/iu.test(a)&&/^\//u.test(b))||(/[°/]$/u.test(a)&&/^[a-z]/iu.test(b)))return false;
    return true;
  }
  function linePlan(text,style,available,ideal,minimum){
    const tracking=(parseFloat(style.letterSpacing)||0)/(parseFloat(style.fontSize)||1);
    const key=JSON.stringify([text,style.fontFamily,style.fontWeight,tracking,available,ideal,minimum]);
    if(cache.has(key))return cache.get(key);
    const em=96;
    pen.font=style.fontWeight+' '+em+'px '+style.fontFamily;
    const measure=s=>pen.measureText(s.trim()).width/em+Math.max(0,tracking)*Array.from(s.trim()).length;
    const full=measure(text);
    let size=ideal,split=0,wrap;
    if(full*size>available*.985){
      let best=Infinity;
      const boundaries=segmenter?Array.from(segmenter.segment(text),s=>s.index):
        Array.from(text.matchAll(/[\s，。！？、,.;:!?]|\p{Script=Han}/gu),s=>s.index+s[0].length);
      const safe=boundaries.filter(i=>safeBoundary(text,i));
      for(const i of safe){
        const a=text.slice(0,i).trimEnd(),b=text.slice(i).trimStart();
        const l=measure(a),r=measure(b);
        const penalty=/[，。！？：；,;:!?]$/u.test(a)?-.13:0;
        const cost=Math.abs(l-r)/full+penalty+(Math.min(l,r)<full*.26?.45:0);
        const fits=available*.965/Math.max(l,r);
        if(fits<minimum||cost>=best)continue;
        split=i;size=Math.min(ideal,Math.floor(fits));best=cost;
      }
      if(!split){
        size=Math.max(minimum,Math.min(ideal,Math.floor(available*1.84/full)));
        const points=[0,...safe,text.length];
        const chunks=safe.map((_,i)=>text.slice(points[i],points[i+1])).concat(text.slice(points.at(-2)));
        if(safe.length&&chunks.every(s=>measure(s)*size<available*.95))wrap=chunks;
      }
    }
    const result={size,split,wrap};
    cache.set(key,result);
    return result;
  }
  function compose(node,text,available,ideal,minimum){
    node.classList.toggle('pl-cjk',cjk.test(text));
    const plan=linePlan(text,getComputedStyle(node),available,Math.round(ideal),Math.round(minimum));
    node.style.fontSize=plan.size+'px';
    if(!plan.split&&!plan.wrap){node.textContent=text;return;}
    // Keep the exact text for accessibility, subtitles and the edit layer.
    const span=s=>{
      const child=document.createElement('span');
      child.style.whiteSpace='nowrap';
      child.textContent=s;
      return child;
    };
    const chunks=plan.wrap??[text.slice(0,plan.split),text.slice(plan.split)];
    node.replaceChildren(...chunks.flatMap((s,i)=>i?[document.createElement('wbr'),span(s)]:[span(s)]));
  }
  function heading(node,layout){
    const text=node.textContent;
    const column=layout.side;
    const safe=width*(column?.28:.85);
    const cap=column?.078:portrait?.089:.071;
    const floor=column?.058:portrait?.048:.041;
    compose(node,text,safe,short*cap,short*floor);
    const lead=node.firstElementChild;
    if(!column&&lead&&node.childElementCount===3&&/[，,：:]$/u.test(lead.textContent.trim())){
      Object.assign(lead.style,{display:'block',fontWeight:'500',fontSize:'.82em',letterSpacing:'.012em',opacity:'.85',marginBottom:'.12em'});
    }
    const band=column?layout.bh:layout.top||height*.17;
    const limit=band-height*(column?.12:.046);
    let px=parseFloat(node.style.fontSize);
    while(node.offsetHeight>limit&&px>Math.ceil(short*.035)){
      node.style.fontSize=--px+'px';
    }
    node.style.top=Math.round(Math.max(height*.022,(band-node.offsetHeight)/2))+'px';
  }
  let previous;
  function caption(node,text,scene){
    if(previous?.text===text&&previous.scene===scene&&node.textContent===text)return;
    previous={text,scene};
    node.hidden=!text;
    node.style.removeProperty('font-size');
    if(!text){node.textContent='';return;}
    const source=!!scene.material;
    if(!source&&scene.layout==='showcase'){node.textContent=text;return;}
    const available=width*(source?.838:.82)-(source?0:short*.06);
    const scale=portrait?.056:source?.044:.042;
    compose(node,text,available,Math.max(18,short*scale),Math.max(16,short*(portrait?.039:.034)));
  }
  return {caption,heading};
}
