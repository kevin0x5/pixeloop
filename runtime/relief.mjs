// Branded type treatments share the same projected sculpture, material
// and lighting. Only the camera and the turn of the fins change.
export const reliefStyles=`
  #stage article.px-relief{display:flex;align-items:flex-start;justify-content:center;
    text-align:left;padding:6% 51% 7% 7%;gap:calc(var(--body)*.86);background:var(--stock);color:var(--print)}
  #stage article.px-relief::before,#stage article.px-relief::after,
  #stage article.px-relief .name::after{display:none}
  #stage article.px-relief canvas{position:absolute;inset:0;width:100%;height:100%}
  #stage article.px-relief :is(h1,.name,.lines,.lines p){position:relative;z-index:1;
    background:none;border:none;border-radius:0;padding:0;margin:0;max-width:100%;color:var(--print);
    text-align:left;box-shadow:none;-webkit-text-fill-color:currentColor;overflow-wrap:anywhere;text-wrap:balance}
  #stage article.px-relief .name{font-size:var(--small);letter-spacing:.035em;opacity:.8}
  #stage article.px-relief h1{font-family:inherit;font-size:var(--display-size);font-weight:730;line-height:1.13;
    letter-spacing:-.046em;clip-path:none}
  #stage article.px-relief .lines{display:grid;grid-template-columns:1fr;gap:.46em;font-size:var(--notes-size);width:100%}
  #stage article.px-relief .lines p{font-size:inherit;opacity:.84;font-weight:510;line-height:1.33;letter-spacing:-.01em}
  #stage article.px-relief.list .lines p{border-top:1px solid color-mix(in srgb,var(--print) 22%,transparent);padding-top:.4em}
  #stage.mobile article.px-relief{justify-content:flex-start;padding:10% 7% 0;gap:calc(var(--body)*.64)}
`;

export function reliefScript(scenes){
  if(!scenes.some(s=>s.relief))return 'const relief=null;';
  return 'const reliefCamera='+reliefCamera.toString()+'; const relief=('+createRelief.toString()+')();';
}
// Each side of a dissolve draws the very same object at movie time.
// A hold stops motion and the next shot starts at that exact pose.
export function reliefCamera(scenes,index,frame,fps){
  const shot=scenes[index];
  let first=index,last=index;
  while(scenes[first-1]?.relief)first--;
  while(scenes[last+1]?.relief)last++;
  const span=Math.max(1,shot.frames-Math.max(1,shot.holdFrames??0));
  const local=Math.max(0,Math.min(span,frame-shot.startFrame));
  const ease=u=>u*u*(3-2*u);
  const t=(index-first+ease(local/span))/(last-first+1);
  const level=n=>Number(scenes[n].relief==='detail');
  const target=level(index);
  if(first===index||!shot.fade)return {t,push:target};
  const duration=Math.min(span,Math.max(shot.fade,.92*fps));
  const k=ease(Math.min(1,local/duration));
  return {t,push:level(index-1)*(1-k)+target*k};
}

function createRelief(){
  const layers=[];
  return (article,scene,book,index)=>{
    const w=book.width,h=book.height,s=Math.min(w,h),tall=h>w;
    const style=book.plan.brand.style;
    const light=['swiss','editorial','paper','gallery','linen'].includes(style);
    const gold=style==='luxury';
    const stock=light?'#f4f1e9':gold?'#110e0d':'#070910';
    const ink=light?'#12131a':'#f7f9fa';
    const tint=book.plan.brand.accent;
    const detail=scene.relief==='detail';
    const folded=['linen','gallery','editorial','swiss','luxury'].includes(style);
    article.classList.add('px-relief');
    article.style.setProperty('--stock',stock);
    article.style.setProperty('--print',ink);
    const title=article.querySelector('h1');
    const cap=article.querySelector('.lines');
    const brand=article.querySelector('.name');
    const length=Array.from(scene.title).reduce((n,c)=>n+(/[A-Za-z0-9]/.test(c)?.61:1),0);
    const area=tall?.86:w/s*.42;
    const initial=Math.min(.16,area/(length+.1)*(length>area/.087?2:1));
    let ready=false;
    function fit(){
      let display=Math.max(.064,Math.min(initial,detail?.085:.162))*s;
      let note=(detail?.052:.042)*s;
      const max=h*(tall?.334:.68);
      for(let i=0;i<18;i++){
        article.style.setProperty('--display-size',display+'px');
        article.style.setProperty('--notes-size',note+'px');
        const read=title.offsetHeight+(cap?.offsetHeight||0)+(brand?.offsetHeight||0)+s*.062;
        if(read<=max)break;
        display*=.939;note*=.939;
      }
    }
    return (_frame,{t,push})=>{
      if(!ready){fit();ready=true;}
      const canvas=layers[index%2]??=document.createElement('canvas');
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      if(canvas.parentNode!==article)article.prepend(canvas);
      // Canvas readback must not switch rasterizers midway through a shot.
      const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
      ctx.reset();ctx.fillStyle=stock;ctx.fillRect(0,0,w,h);
      const {cos,sin,PI}=Math,tau=PI*2;
      const angle=tau*(.06+.31*t);
      const tilt=.33+.24*sin(3.5*t);
      const radius=s*(tall?.33:.338)*(1+.47*push);
      const cx=tall?w*.5:w*(.744+.106*push);
      const cy=h*(tall?.611+.082*push:.5);
      const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,radius*1.6);
      glow.addColorStop(0,tint);glow.addColorStop(1,stock);
      ctx.fillStyle=glow;ctx.globalAlpha=light?.27:.26;
      ctx.fillRect(0,0,w,h);ctx.globalAlpha=1;
      ctx.save();
      ctx.translate(cx,cy);ctx.rotate(-.32+.15*t);
      const faces=[];
      const plates=folded?42:64;
      for(let i=0;i<plates;i++){
        const a=tau*i/plates+angle;
        const wave=sin(a*3-angle*4);
        const r=.713+.075*wave;
        const turn=folded?.64*cos(3*a-angle*2.4)+.3:1.16*sin(a*2-angle*2.67)+.45;
        const spread=.39+.056*cos(2*a+angle);
        const centerZ=folded?.41*cos(3*a-angle):.27*sin(2*a-angle*3);
        function project(offset,depth){
          const d=r+offset*cos(turn)-depth*sin(turn);
          const x=d*cos(a),y=d*sin(a),z=centerZ+offset*sin(turn)+depth*cos(turn);
          const yp=y*cos(tilt)-z*sin(tilt),zp=y*sin(tilt)+z*cos(tilt);
          const k=radius*4.65/(4.65-zp);
          return [k*x,k*yp,zp];
        }
        const corners=[project(-spread,-.17),project(spread,-.17),project(spread,.17),project(-spread,.17)];
        const reflection=.5+.5*sin(2*a+turn-angle);
        faces.push({corners,reflection,z:project(0,0)[2]});
      }
      const blend=(a,b,n)=>'color-mix(in srgb, '+a+', '+b+' '+Math.round(n*100)+'%)';
      const base=light?'#111d41':gold?'#381d0a':'#0b1542';
      const highlight=light?'#fffcec':'#edfcff';
      const edge=blend(tint,highlight,.79);
      for(const {corners,reflection:f,z} of faces.sort((a,b)=>a.z-b.z)){
        const [a,b,c,d]=corners;
        const grad=ctx.createLinearGradient(a[0],a[1],c[0],c[1]);
        grad.addColorStop(0,blend(base,tint,.15+.64*f));
        grad.addColorStop(.2,blend(base,tint,.15+.33*f));
        grad.addColorStop(.35+f*.27,blend(base,highlight,f**4*.74+.1));
        grad.addColorStop(.78,blend(base,tint,.27+.39*f));
        grad.addColorStop(1,blend(tint,highlight,.19+.7*f));
        ctx.globalAlpha=.8+.17*Math.max(-1,Math.min(1,z+.32));
        ctx.beginPath();ctx.moveTo(...a.slice(0,2));
        for(const v of [b,c,d])ctx.lineTo(v[0],v[1]);
        ctx.closePath();ctx.fillStyle=grad;ctx.fill();
        ctx.strokeStyle=blend(tint,highlight,.2+.5*f);ctx.lineWidth=s*.0012;ctx.stroke();
        ctx.globalAlpha=.34+.64*f;
        ctx.beginPath();ctx.moveTo(d[0],d[1]);ctx.lineTo(c[0],c[1]);ctx.lineTo(b[0],b[1]);
        ctx.strokeStyle=edge;ctx.lineWidth=s*.0021;ctx.stroke();
      }
      ctx.restore();
      const shape=ctx.createLinearGradient(0,0,tall?0:w,tall?h:0);
      shape.addColorStop(tall?.315:.423,stock);
      shape.addColorStop(tall?.46:.58,stock+'00');
      ctx.fillStyle=shape;ctx.fillRect(0,0,w,h);
    };
  };
}
