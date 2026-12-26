import {Invalid} from './domain.mjs';

const tuple=(a,n,lo,hi)=>Array.isArray(a)&&a.length===n&&a.every(x=>Number.isFinite(x)&&x>=lo&&x<=hi);
// A visit uses a normalized time, so a change of frame rate preserves the path.
function validVisits(visits){
  return Array.isArray(visits)&&visits.length>=2&&visits.length<=4&&
    visits.every((v,i)=>tuple(v,5,0,1)&&v[0]>=.1&&v[0]<=.9&&(!i||v[0]-visits[i-1][0]>=.1)&&
      v[3]>0&&v[4]>0&&v[1]+v[3]<=1.0001&&v[2]+v[4]<=1.0001);
}
export function readMaterial(scene,path){
  const m=scene.material;
  if(m==null||m.asset!==path)return;
  if(!path||!['list','showcase'].includes(scene.layout??'list')||scene.objects?.length||scene.lines?.length||scene.detail||
     !tuple(m.background,3,0,255)||!tuple(m.size,2,1,100000)||!tuple(m.focus,4,0,1)||
     m.focus[2]<=0||m.focus[3]<=0||m.focus[0]+m.focus[2]>1.0001||m.focus[1]+m.focus[3]>1.0001||
     (m.context!==undefined&&(!tuple(m.context,4,0,1)||m.context[0]>m.focus[0]||m.context[1]>m.focus[1]||
       m.context[0]+m.context[2]>1.0001||m.context[1]+m.context[3]>1.0001||
       m.context[0]+m.context[2]<m.focus[0]+m.focus[2]-.0001||m.context[1]+m.context[3]<m.focus[1]+m.focus[3]-.0001))||
     !['hold','push','drift','detail'].includes(m.motion)||
     (m.framing!==undefined&&(!['settle','reveal','page'].includes(m.framing)||m.framing==='page'&&m.motion!=='drift'))||
     (m.effect!==undefined&&!['count','underline','outline','arrow','trace'].includes(m.effect))||
     (m.emphasis!==undefined&&(!Array.isArray(m.emphasis)||m.emphasis.length>96||
       m.emphasis.some(t=>!Number.isInteger(t)||t<0||t>24000)))||
     (m.markers!==undefined&&(!Array.isArray(m.markers)||m.markers.length>24||m.markers.some(p=>!tuple(p,2,0,1))))||
     (m.visits!==undefined&&(!validVisits(m.visits)||m.motion!=='detail'||m.context||m.window||m.effect||m.markers||scene.excerpt))||
     (m.window!==undefined&&(!tuple(m.window,2,0,scene.frames)||!m.window.every(Number.isInteger)||m.window[0]>=m.window[1]))||
     (m.effect==='count'&&!m.markers?.length)||(m.effect==='trace'&&!(m.markers?.length>=2)))
    throw new Invalid('请使用素材原图内的焦点和标记坐标，或保留完整画面。');
  return {asset:path,background:m.background,size:m.size,focus:m.focus,motion:m.motion,
    ...(m.framing&&{framing:m.framing}),...(m.captionSpace===true&&{captionSpace:true}),...(m.visits&&{visits:m.visits}),...(m.context&&{context:m.context}),...(m.window&&{window:m.window}),...(m.effect&&{effect:m.effect}),...(m.markers&&{markers:m.markers}),
    emphasis:m.emphasis??[],showTitle:m.showTitle===true};
}

// Both the renderer and preflight use the same source-to-screen transform.
// Playback only depends on the requested frame, including reverse seeks.
export function materialView(w,h,scene,frame,fps){
  const m=scene.material;
  const [iw,ih]=m.size,[x,y,fw,fh]=m.focus;
  const clamp=v=>Math.max(0,Math.min(1,v));
  const ease=v=>.5-.5*Math.cos(Math.PI*clamp(v));
  const vertical=h>w*1.15,header=m.showTitle,caption=!!(m.captionSpace||scene.caption||scene.cues?.length);
  const side=!vertical&&w>1.38*h&&header&&iw<1.28*ih;
  // When the title fits in the existing margin, keep matching stills
  // on the same axis across the cut as the heading disappears.
  const margin=vertical&&!caption&&(scene.title?.length??33)<=12&&w*ih/iw*1.24<=h*.73&&m.motion!=='detail';
  const left=side?w*.36:0,top=header&&!side&&!margin?h*(vertical?.17:.21):0;
  const band=Math.max(caption?h*(vertical?.21:.19):0,m.captionBand??0);
  const bw=w-left,bh=h-top-band;
  const fit=Math.min(bw/iw,bh/ih);
  const [from,to]=m.window??[0,scene.frames];
  const f=clamp((frame-from)/Math.max(1,to-from-1));
  if(m.framing==='page'){
    const accent=m.emphasis?.find(t=>t>=from+(to-from)*.65&&t<=from+(to-from)*.93);
    const settle=accent===undefined?.9:(accent-from)/(to-from);
    const factor=.955+.045*ease(f/settle);
    const width=iw*fit*factor,height=ih*fit*factor;
    return {left,top,bw,bh,side,ox:(bw-width)/2,oy:(bh-height)/2,width,height,factor};
  }
  if(m.visits?.length){
    // Interpolate complete source rectangles. This keeps the frame covered
    // even between two off-centre subjects with very different proportions.
    const x0=Math.min(...m.visits.map(v=>v[1])),x1=Math.max(...m.visits.map(v=>v[1]+v[3]));
    const y0=Math.min(...m.visits.map(v=>v[2])),y1=Math.max(...m.visits.map(v=>v[2]+v[4]));
    // Keep the other subjects available for comparison, even in portrait.
    const shared=Math.min(.92*bw/(iw*fit*(x1-x0)),.92*bh/(ih*fit*(y1-y0)));
    const pose=([at,u,v,a,b])=>{
      const scale=Math.max(1,Math.min(2.15,shared,bw*.82/(iw*a*fit),bh*.82/(ih*b*fit)));
      const width=iw*fit*scale,height=ih*fit*scale;
      const align=(area,span,mid,lo,hi)=>{
        if(span<=area)return (area-span)/2;
        const lower=Math.min(0,Math.max(area-span,.04*area-lo*span));
        const upper=Math.max(area-span,Math.min(0,.96*area-hi*span));
        return Math.min(upper,Math.max(lower,area/2-mid*span));
      };
      return {at,ox:align(bw,width,u+a/2,x0,x1),oy:align(bh,height,v+b/2,y0,y1),factor:scale};
    };
    const full={at:0,ox:(bw-iw*fit)/2,oy:(bh-ih*fit)/2,factor:1};
    const i=m.visits.findIndex(v=>v[0]>=f);
    const a=i===0?full:pose(m.visits.at(i<0?-1:i-1));
    const b=i<0?{...full,at:1}:pose(m.visits[i]);
    const span=b.at-a.at;
    const movement=Math.min(span*.84,Math.max(1.25,Math.min(3,span*scene.frames/fps*.66))*fps/scene.frames);
    const t=ease((f-(a.at+b.at-movement)/2)/movement);
    const mix=(x,y)=>t===1?y:x+(y-x)*t;
    const factor=mix(a.factor,b.factor);
    const attention=m.visits.map(([at])=>mix(Number(at===a.at),Number(at===b.at)));
    return {left,top,bw,bh,side,attention,ox:mix(a.ox,b.ox),oy:mix(a.oy,b.oy),
      width:iw*fit*factor,height:ih*fit*factor,factor};
  }
  const first=m.emphasis?.find(t=>t>from+fps*.35&&t<from+(to-from)*.55);
  const end=first?Math.max(.31,(first-from)/(to-from)):.38;
  const hold=ease((f-.035)/(end-.035))*(1-ease((f-.79)/.2));
  // Give short labels enough screen space on a phone without pushing past
  // the full target or enlarging a long screenshot indefinitely.
  const detail=Math.max(2.55,Math.min(3.6,.23*Math.min(w,h)/(fit*Math.max(iw*fw,ih*fh))));
  const peak=m.motion==='detail'?detail:m.motion==='push'?1.24:m.motion==='drift'?1.09:1;
  const room=m.motion==='detail'?.73:.91;
  const context=m.context;
  const bounds=context?Math.min(.865*bw/(fit*iw*context[2]),.865*bh/(fit*ih*context[3])):Infinity;
  const limit=Math.max(1,Math.min(peak,bounds,bw*room/(fit*iw*fw),bh*room/(fit*ih*fh)));
  const phase=m.framing==='settle'?ease((f-.035)/.68):
    m.framing==='reveal'?1-ease((f-.05)/.73):m.motion==='drift'?ease(f):hold;
  const factor=1+(limit-1)*phase;
  const zoom=fit*factor;
  // Interpolate the two complete rectangles. Easing the target of an
  // already-scaled image again briefly clips subjects near an edge.
  const offset=(area,full,mid,axis)=>{
    const span=full*fit*limit;
    const origin=(area-full*fit)/2;
    if(context&&m.motion==='detail')mid=context[axis]+context[axis+2]/2;
    const anchor=m.framing?(axis===1?.44:mid<.36?.4:mid>.64?.6:.5):.5;
    let target=span<=area?(area-span)/2:Math.min(0,Math.max(area-span,area*anchor-mid*span));
    if(context&&span>area){
      // Protect the wider comparison while leaning toward the spoken detail.
      const pad=Math.min(area*.057,Math.max(0,(area-context[axis+2]*span)/2));
      const lo=Math.min(0,pad-context[axis]*span);
      const hi=Math.max(area-span,area-pad-(context[axis]+context[axis+2])*span);
      target=Math.min(hi,Math.max(lo,target));
    }
    return origin+(target-origin)*phase;
  };
  return {left,top,bw,bh,side,ox:offset(bw,iw,x+fw/2,0),oy:offset(bh,ih,y+fh/2,1),
    width:iw*zoom,height:ih*zoom,factor};
}

export const materialStyles=`
#stage article.pl-source{padding:0;isolation:isolate;background:var(--paper);color:var(--type)}
#stage .pl-source::before,#stage .pl-source::after,#stage .pl-source figure::after,
#stage .pl-source .name,#stage .pl-source .lines{display:none}
#stage .pl-source figure{position:absolute;inset:auto;overflow:hidden;border:0;outline:0;background:transparent;filter:none;box-shadow:none;transform:none}
#stage .pl-source figure :is(img,video){position:absolute;inset:auto;max-width:none;max-height:none;object-fit:contain;transform:none;filter:none}
#stage .pl-source canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
#stage article.pl-source h1{position:absolute;inset:auto 7% auto 7%;top:6%;line-height:1.2;text-align:center;max-width:86%;letter-spacing:-.035em;text-wrap:balance;z-index:2;padding:0;color:var(--type);-webkit-text-fill-color:currentColor;opacity:1;background:none;text-shadow:none;font-weight:700}
#stage article.pl-source h1.pl-cjk{font-weight:600;letter-spacing:-.012em}
#stage article.pl-source.no-heading h1{display:none}
#stage article.pl-source.side h1{left:5%;right:auto;top:30%;text-align:left;max-width:29%;width:29%}
#stage:has(.pl-source[data-current]) #caption{font-size:var(--subtitle);color:var(--ink);background:none;left:50%;max-width:85%;width:max-content;bottom:4.8%;padding:0;line-height:1.26;letter-spacing:0;font-weight:550;text-align:center;text-wrap:balance;overflow-wrap:anywhere;text-shadow:none;transform:translateX(-50%);-webkit-text-fill-color:currentColor}
#stage.mobile:has(.pl-source[data-current]) #caption{bottom:9.5%;line-height:1.32}
`;

// Measure the real family and line breaks once in composition pixels. A
// whole run of the same picture keeps a single frame, even through pauses.
export function materialCaptions(scenes,articles,node,type,format,mode,w,h){
  let run=[],band=0;
  function finish(){
    if(band)for(const s of run)s.material.captionBand=band;
    run=[];band=0;
  }
  for(const [i,scene] of scenes.entries()){
    if(!scene.material||scene.asset!==run.at(-1)?.asset)finish();
    if(!scene.material)continue;
    run.push(scene);
    const article=articles[i];
    article.setAttribute('data-current','');
    const lines=scene.captionPages??(scene.cues.length?scene.cues:[{text:scene.caption}]);
    for(const cue of lines){
      const text=format(cue.text.trim(),cue.punctuation??mode);
      if(!text)continue;
      type.caption(node,text,scene);
      const bottom=parseFloat(getComputedStyle(node).bottom);
      band=Math.max(band,Math.ceil(bottom+node.offsetHeight+Math.min(w,h)*.02));
    }
    article.removeAttribute('data-current');
  }
  finish();
  node.hidden=true;
  node.textContent='';
}

export function createMaterial(article,scene,w,h,fps,view,type){
  const m=scene.material,fig=article.querySelector('figure'),source=fig.querySelector('video,img');
  const canvas=m.effect?document.createElement('canvas'):null;
  const title=article.querySelector('h1');
  const size=Math.min(w,h);
  const [r,g,b]=m.background,light=.2126*r+.7152*g+.0722*b>134;
  const ink=light?'#0b1011':'#fff';
  article.style.setProperty('--paper','rgb('+m.background.join(',')+')');
  article.style.setProperty('--type',ink);
  article.classList.toggle('no-heading',!m.showTitle);
  const layout=view(w,h,scene,0,fps);
  article.classList.toggle('side',layout.side);
  title.style.overflowWrap='anywhere';
  if(m.showTitle)type.heading(title,layout);
  const {left,top,bw,bh}=layout;
  Object.assign(fig.style,{left:left+'px',top:top+'px',width:bw+'px',height:bh+'px'});
  if(canvas){
    canvas.width=Math.round(bw);canvas.height=Math.round(bh);
    fig.appendChild(canvas);
  }
  // Soften only the neighbours of an isolated illustration. Feather in
  // the blank gutters and leave every pixel of the active subject intact.
  function panelLight(visits){
    if(!visits)return;
    for(const axis of [1,2]){
      const strips=[];
      for(const [i,v] of visits.entries()){
        const lo=v[axis],hi=lo+v[axis+2];
        const same=strips.find(r=>r.lo===lo&&r.hi===hi);
        if(same)same.ids.push(i);
        else strips.push({lo,hi,ids:[i]});
      }
      strips.sort((a,b)=>a.lo-b.lo);
      if(strips.length<2||strips.some((r,i)=>i&&r.lo-strips[i-1].hi<.025))continue;
      return weights=>{
        const amount=weights.reduce((a,b)=>a+b,0);
        const stops=strips.map(({lo,hi,ids})=>{
          const alpha=1-.60*(amount-ids.reduce((s,i)=>s+weights[i],0));
          return 'rgba(0,0,0,'+alpha.toFixed(4)+') '+lo*100+'% '+hi*100+'%';
        });
        source.style.maskImage='linear-gradient('+(axis===1?'to right':'to bottom')+','+stops.join(',')+')';
      };
    }
  }
  const lightPanels=panelLight(m.visits);
  const ctx=canvas?.getContext('2d');
  const ease=p=>.5-.5*Math.cos(Math.PI*Math.max(0,Math.min(1,p)));
  const frameOf=(at,lo,hi)=>m.emphasis.filter(f=>f>=lo&&f<=hi&&Math.abs(f-at)<fps*.14)
    .sort((a,b)=>Math.abs(a-at)-Math.abs(b-at))[0]??at;
  return frame=>{
    const {ox,oy,width,height,attention}=view(w,h,scene,frame,fps);
    lightPanels?.(attention);
    Object.assign(source.style,{width:width+'px',height:height+'px',left:ox+'px',top:oy+'px'});
    if(article.hasAttribute('data-current')){
      const stage=article.parentElement;
      stage.style.setProperty('--ink',ink);
    }
    if(!m.effect)return;
    ctx.clearRect(0,0,bw,bh);
    if(m.window&&(frame<m.window[0]||frame>=m.window[1]))return;
    const point=([x,y])=>[ox+x*width,oy+y*height];
    const [x,y]=point(m.focus),rw=m.focus[2]*width,rh=m.focus[3]*height;
    const [from,to]=m.window??[0,scene.frames];
    const t=(frame-from)/(to-from);
    const rise=ease((t-.18)/.23);
    ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=Math.max(2,size*.006);
    ctx.strokeStyle=light?'#005599':'#fff1a6';
    if(m.effect==='count'){
      const n=m.markers.length;
      const step=(to-from)*.52/Math.max(1,n-1);
      const points=m.markers.map(point);
      for(let i=0;i<n;i++){
        const at=from+(to-from)*.16+i*step;
        const on=frameOf(at,at-step*.38,at+step*.38);
        const p=ease((frame-on)/Math.max(2,Math.min(fps*.18,step)));
        if(p===0)continue;
        const [cx,cy]=points[i];
        const gap=Math.min(...points.map(([u,v],j)=>j===i?Infinity:Math.hypot(u-cx,v-cy)));
        const radius=Math.min(size*.043,gap*.35);
        if(radius<size*.016)continue;
        ctx.save();ctx.translate(cx,cy);ctx.scale(.75+.25*p,.75+.25*p);ctx.globalAlpha=p;
        ctx.fillStyle='#112529';ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fill();
        ctx.fillStyle='#fff';ctx.font='650 '+radius*(i>=9?.98:1.17)+'px system-ui,sans-serif';
        ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(String(i+1),0,0);
        ctx.restore();
      }
    }else{
      ctx.save();ctx.globalAlpha=rise;ctx.beginPath();
      if(m.effect==='underline'){
        const line=Math.min(bh-size*.012,y+rh+size*.012);
        ctx.moveTo(x,line);ctx.lineTo(x+rw*rise,line);
      }else if(m.effect==='trace'){
        const points=m.markers.map(point);
        const progress=ease((t-.14)/.59)*(points.length-1);
        const leg=Math.min(points.length-2,Math.floor(progress));
        const [a,b]=points[leg],[c,d]=points[leg+1];
        const tip=[a+(c-a)*(progress-leg),b+(d-b)*(progress-leg)];
        ctx.moveTo(...points[0]);
        for(let i=1;i<=leg;i++)ctx.lineTo(...points[i]);
        ctx.lineTo(...tip);ctx.stroke();
        ctx.fillStyle=ctx.strokeStyle;
        for(let i=0;i<=leg;i++){
          ctx.beginPath();ctx.arc(...points[i],size*.013,0,Math.PI*2);ctx.fill();
        }
        ctx.translate(...tip);ctx.rotate(Math.atan2(d-b,c-a));
        ctx.beginPath();ctx.arc(0,0,size*.038,0,Math.PI*2);ctx.globalAlpha=rise*.22;ctx.fill();
        ctx.globalAlpha=rise;
        ctx.beginPath();ctx.moveTo(size*.022,0);ctx.lineTo(-size*.014,-size*.018);
        ctx.lineTo(-size*.014,size*.018);ctx.closePath();ctx.fill();
        ctx.restore();
        return;
      }else if(m.effect==='arrow'){
        const dir=x+rw*.5>bw/2?1:-1;
        const end=dir===1?x:x+rw,mid=y+rh/2;
        ctx.moveTo(end-dir*size*.135,mid);ctx.lineTo(end,mid);
        ctx.moveTo(end-dir*size*.027,mid-size*.023);ctx.lineTo(end,mid);ctx.lineTo(end-dir*size*.027,mid+size*.023);
      }else ctx.rect(x,y,rw,rh);
      ctx.stroke();ctx.restore();
    }
  };
}
