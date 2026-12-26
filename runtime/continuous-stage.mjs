import { drawPresentation } from './presentation-picture.mjs';
import { contactRig, contactClock } from './contact-rig.mjs';
import { rigidRig } from './rigid-rig.mjs';
import { rigidStudy, getRigidStudy } from './rigid-study.mjs';
import { drawRigid, rigidPose, registerRigid } from './rigid-picture.mjs';
import { drawTransfer } from './transfer-picture.mjs';
import { transferRig } from './transfer-study.mjs';
import { drawProcess } from './process-study.mjs';
import { impacts } from './continuous-direction.mjs';
import { dispersion, drawSpectrum } from './light-study.mjs';
import { drawPour } from './pour-study.mjs';
import { drawTranscription } from './signal-study.mjs';

// Each stage renders from its absolute phase. The same drawing methods are
// used in preview, inspection, arbitrary seeking and out-of-order capture.
export function continuousScript(scenes){
  const used=new Set(scenes.flatMap(s=>s.continuous?[s.continuous.motif]:[]));
  if(!used.size)return '';
  // Exported standalone HTML can run without the editor's kit.
  const physical=[
    used.has('transfer')||used.has('rigid')?'const contactClock='+contactClock.toString()+';':'',
    used.has('transfer')?'const transferRig='+transferRig.toString()+';const contactRig='+contactRig.toString()+';':'',
    used.has('rigid')?'const studies=new Map(),rigidRig='+rigidRig.toString()+',rigidStudy='+rigidStudy.toString()+
      ',getRigidStudy='+getRigidStudy.toString()+',rigidPose='+rigidPose.toString()+';('+registerRigid.toString()+')(book);':'',
  ].join('');
  return `const buildStudy=${buildStudy.toString()};
    ${physical}
    const mediaStudies={
      ${used.has('metrics')?'metrics: '+drawPresentation.toString()+',':''}
      ${used.has('records')?'records: '+drawPresentation.toString()+',':''}
      ${used.has('rigid')?'rigid: '+drawRigid.toString()+',':''}
      ${used.has('transfer')?'transfer: '+drawTransfer.toString()+',':''}
      ${used.has('process')?'process: '+drawProcess.toString()+',':''}
      ${used.has('spectrum')?'spectrum: '+drawSpectrum.toString()+',':''}
      ${used.has('pour')?'pour: '+drawPour.toString()+',':''}
      ${used.has('transcription')?'transcription: '+drawTranscription.toString()+',':''}
    };
    const impactTimes=${JSON.stringify(impacts)};
    ${used.has('spectrum')?'const dispersion='+dispersion.toString()+';':''}`;
}

export const continuousStyles=`
  #stage article.continuous{padding:0;justify-content:start;isolation:isolate;background:#070b14;overflow:hidden}
  #stage article.continuous:before,#stage article.continuous:after{display:none}
  #stage .continuous .study-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:0;pointer-events:none}
  #stage .continuous .study-copy{position:absolute;top:10%;left:7%;width:44%;z-index:2;display:grid;gap:calc(.45 * var(--body));color:#f9fafc}
  #stage .continuous .study-copy h1{color:inherit;line-height:1.16;letter-spacing:-.035em;font-weight:620;background:none;
    -webkit-text-fill-color:currentColor;max-width:100%;text-align:left;margin:0;filter:none;font-size:calc(var(--headline)*var(--size));text-wrap:balance}
  #stage .continuous .study-copy .name{color:inherit;margin:0;line-height:1.3;font-size:var(--small);opacity:.8}
  #stage .continuous .study-copy .lines{margin:0;display:block;color:inherit;max-width:100%;font-size:var(--body);opacity:.85}
  #stage .continuous .study-copy .lines p{color:inherit;line-height:1.45;border:none;padding:0;box-shadow:none;background:none}
  #stage .continuous[data-study="pour"] .study-copy{color:#133b38;top:15%;width:38%}
  #stage .continuous[data-study="pour"] .study-copy h1{font-family:"Songti SC","Noto Serif CJK SC",Georgia,serif;letter-spacing:.015em;font-weight:700}
  #stage.mobile .continuous .study-copy,#stage.mobile .continuous[data-study] .study-copy{top:10%;width:86%}
  #stage.branded .continuous .study-copy{color:var(--film-text);background:var(--film-surface);padding:calc(var(--body)*.48);border-radius:calc(var(--body)*.36)}
  #stage .continuous .study-copy[hidden]{display:none}
`;

function buildStudy(article,scene,width,height,brand,paint,impacts) {
  const cfg=scene.continuous;
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:cfg.motif==='transcription'||cfg.motif==='transfer'||cfg.motif==='rigid'});
  canvas.className='study-canvas';
  canvas.setAttribute('aria-hidden','true');
  const h1=article.querySelector('h1');
  const copy=document.createElement('div');
  copy.className='study-copy';
  article.dataset.study=cfg.motif;
  copy.hidden=cfg.clean;
  for(const el of article.querySelectorAll('.name,h1'))copy.append(el);
  if(scene.lines.length){
    const line=document.createElement('p'),group=document.createElement('div');
    line.textContent=scene.lines[0];
    group.className='lines';group.append(line);copy.append(group);
  }
  article.append(canvas,copy);
  const portrait=height>width;
  const length=Array.from(h1.textContent).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.61),0);
  copy.style.setProperty('--size',Math.min(1.03,Math.max(.52,(portrait?8.2:7)/Math.max(length,1))));
  const clamp=v=>Math.max(0,Math.min(1,v));
  const ramp=(x,a,b)=>clamp((x-a)/(b-a));
  const ease=(x,a,b)=>{const s=ramp(x,a,b);return s*s*(3-2*s);};
  const lerp=(a,b,s)=>a+(b-a)*s;
  const gradient=(g,colors)=>{
    colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));return g;
  };
  const linear=(x,y,u,v,...stops)=>gradient(ctx.createLinearGradient(x,y,u,v),stops);
  const radial=(x,y,r,...stops)=>gradient(ctx.createRadialGradient(x,y,0,x,y,r),stops);
  const ellipse=(x,y,w,h,fill,stroke,l=1)=>{
    ctx.beginPath();ctx.ellipse(x,y,w,h,0,0,Math.PI*2);
    if(fill){ctx.fillStyle=fill;ctx.fill();}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=l;ctx.stroke();}
  };
  const path=(d,fill,stroke,l=1)=>{
    const p=new Path2D(d);
    if(fill){ctx.fillStyle=fill;ctx.fill(p);}
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=l;ctx.stroke(p);}
    return p;
  };
  const line=(a,b,c,w)=>{ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);ctx.strokeStyle=c;ctx.lineWidth=w;ctx.stroke();};
  const glow=(x,y,r,color)=>{
    ctx.fillStyle=radial(x,y,r,color,color.slice(0,7)+'00');
    ctx.fillRect(x-r,y-r,r*2,r*2);
  };
  const seed=n=>{const u=10000*Math.sin(n*179.147+11.7);return u-Math.floor(u);};
  const world={ctx,width,height,portrait,title:scene.title,span:Math.max(1,scene.frames-1),clamp,ramp,ease,lerp,linear,radial,ellipse,path,line,glow,seed,brand,cfg,impacts};
  let previous=-1;
  return frame=>{
    const u=clamp(frame/Math.max(1,scene.frames-1));
    const p=u===1?cfg.to:lerp(cfg.from,cfg.to,u);
    const dpr=Math.min(2,window.devicePixelRatio||1,4096/Math.max(width,height));
    const scale=Math.max(1,dpr);
    if(canvas.width!==Math.round(width*scale)||canvas.height!==Math.round(height*scale)){
      canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);previous=-1;
    }
    if(previous===u)return;
    ctx.save();
    try{
      ctx.setTransform(canvas.width/width,0,0,canvas.height/height,0,0);
      ctx.lineCap='round';ctx.lineJoin='round';
      paint(world,p);
    }finally{ctx.restore();}
    const enter=cfg.from===0?1:ease(u,0,.17);
    const leave=cfg.to===1?1:1-ease(u,.83,1);
    copy.style.opacity=String(enter*leave);
    copy.style.transform='translateY('+(1-enter)*.016*height+'px)';
    previous=u;
  };
}
