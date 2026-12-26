// Work in a stable world plane. Each item keeps its color, order and
// rotation seed through the operations, even when seeking across a cut.
export function drawMaterial(ctx,data){
  const {w,h,s,p,beats,program,rand,mix,fade,textures}=data;
  const {sin,cos,PI}=Math,tau=PI*2;
  const light=window.pixeloopKit.light;
  const pulp=program.material==='fiber';
  const organic=program.material==='produce';
  const tall=h>w;
  // Operation peaks and foley use the same clock. Use a staggered
  // approach, then allow the last moving part to settle into place.
  function stage(operation,delay=0){
    const i=program.ops.indexOf(operation);
    if(i<0)return 0;
    const beat=beats[i],span=beat-(beats[i-1]??0);
    return fade(beat-(.77-delay)*span,beat,p);
  }
  function plane(x,y,rx,ry,fill){
    ctx.fillStyle=fill;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,tau);ctx.fill();
  }
  function shape(path,fill){ctx.fillStyle=fill;ctx.fill(new Path2D(path));}
  function leaf(x,y,r,angle){
    ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(r/100,r/100);
    plane(0,0,14,8,'#69380986');
    shape('M-5 1Q-9 -17 2 -29L7 -26Q0 -11 5 1Z','#554c21');
    const green=ctx.createLinearGradient(8,-20,71,-57);
    green.addColorStop(0,'#082d1c');green.addColorStop(.56,'#15603d');green.addColorStop(1,'#8aae23');
    shape('M0 -15Q18 -60 92 -54Q53 -6 0 -15Z',green);
    shape('M0 -15Q53 -6 92 -54Q58 -33 0 -15Z','#052a1d88');
    shape('M0 -15Q41 -34 88 -52Q45 -32 0 -13Z','#bad268ae');
    ctx.restore();
  }
  function grain(){
    if(!textures.has('fiber')){
      const tile=new OffscreenCanvas(240,240);
      const tex=tile.getContext('2d'),pixels=tex.createImageData(240,240);
      for(let i=0;i<pixels.data.length;i+=4){
        const gray=rand(i)*255;
        pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=gray;
        pixels.data[i+3]=Math.round(18*rand(i+3));
      }
      tex.putImageData(pixels,0,0);textures.set('fiber',tile);
    }
    ctx.fillStyle=ctx.createPattern(textures.get('fiber'),'repeat');
    ctx.fillRect(0,0,w,h);
  }
  const clean=stage('wash');
  const sorted=stage('sort');
  const packed=stage('pack');
  const bath=clean*(1-Math.max(sorted,packed));
  function water(front){
    if(bath<.001)return;
    ctx.save();ctx.globalAlpha=bath;
    if(!front){
      const g=ctx.createLinearGradient(-280,-180,170,213);
      g.addColorStop(0,'#addfe7');g.addColorStop(.4,'#79c8dc');g.addColorStop(1,'#e6f1eb');
      plane(0,2,Math.min(534,w/s*457)*bath,228*bath,g);
      ctx.lineWidth=2;
      for(let i=0;i<24;i++){
        const a=rand(i)*tau+5*p;
        ctx.beginPath();
        ctx.ellipse(0,4,(260+rand(i+7)*165)*bath,(95+rand(i+1)*145)*bath,0,a,a+.4+rand(i+20));
        ctx.strokeStyle=i%2?'#fbffffc9':'#167baa47';ctx.stroke();
      }
    }else{
      for(let i=0;i<65;i++){
        const phase=(p*6+rand(i+13))%1,theta=i*2.4+phase*.3;
        const x=(224+phase*199)*cos(theta),y=(125+phase*90)*sin(theta)-60*4*phase*(1-phase);
        const r=(1+rand(i+84)*8)*Math.sin(phase*PI);
        plane(x,y,r,r,'#138abd73');plane(x-r*.24,y-r*.36,.45*r,.43*r,'#ffffffd4');
      }
    }
    ctx.restore();
  }
  function tray(front){
    const reveal=fade(.03,.82,packed);
    if(!reveal)return;
    ctx.save();ctx.globalAlpha=reveal;ctx.translate(0,60*(1-reveal));
    if(!front){
      light.ground(ctx,0,151,332,86,0,{alpha:.35});
      shape('M-261 -211H261L357 133H-357Z','#90532e');
      shape('M-261 -211H261V-162H-261Z','#aa6d39');
      shape('M-261 -211L-246 -160L-307 124L-357 133Z','#d59654');
      shape('M261 -211L246 -160L307 124L357 133Z','#825142');
      for(const x of [-1,1]){
        ctx.save();ctx.scale(x,1);
        shape('M78 -173L95 -189L127 140L109 141Z','#e8ae6b');
        shape('M261 -211L292 -245L414 77L357 133Z','#eac08a');
        ctx.restore();
      }
    }else{
      light.relief(ctx,new Path2D('M-357 126H357L346 208H-346Z'),[-357,126,714,82],'#c58a54',{finish:'paper',bevel:2});
      ctx.fillStyle='#f0c998';ctx.fillRect(-357,124,714,7);
      ctx.beginPath();ctx.roundRect(-60,154,120,21,11);ctx.fillStyle='#58321e';ctx.fill();
      ctx.fillStyle='#996438';
      for(const x of [-1,1])for(let j=0;j<4;j++)ctx.fillRect(x*(302-j*8),142,3,41);
    }
    ctx.restore();
  }
  function solids(){
    water(false);
    tray(false);
    const items=[];
    for(let i=0;i<9;i++){
      const tone=i%3,row=Math.floor(i/3),f=row-1;
      const id=[5,0,7,3,2,8,1,6,4][i];
      const angle=i*tau/9+.16*sin(5*p+i)+2.8*clean;
      const a=stage('sort',rand(i+8)*.29);
      const b=stage('pack',(row*3+tone)*.044);
      const lift1=sin(PI*a),lift2=sin(PI*b);
      const entry=fade(0,Math.min(.27,beats[1]*.75),p);
      const x0=(id%3-1)*222+90*(rand(i)-.5);
      const y0=(Math.floor(id/3)-1)*119+35*(rand(i+7)-.5);
      const wash=clean;
      const x1=mix(x0*(1.33-.33*entry),339*cos(angle),wash);
      const y1=mix(y0*(1.28-.28*entry),136*sin(angle),wash);
      const x=mix(mix(x1,(tone-1)*301+sin(i*8)*24,a),(tone-1)*(193+f*23),b);
      const y=mix(mix(y1,f*141+cos(i)*13,a),f*111,b);
      const r=program.bySize?(52+tone*18)*(1+f*.087):mix(73+rand(i+4)*13,84+f*7,b);
      const lift=49*(1-entry)*rand(i+1)+lift1*(62+rand(i+25)*62)+lift2*(100+rand(i)*62);
      const spin=(rand(i+31)-.52)*1.25+lift1*.56-lift2*.42+wash*.24;
      items.push({x,y,r,lift,tone:program.bySize?0:tone,spin,i});
    }
    for(const {x,y,r,lift} of items)light.ground(ctx,x,y+r*.72,r*1.15,r*.42,lift);
    for(const {x,y,r,lift,tone,spin,i} of items.sort((a,b)=>a.y-b.y)){
      const cy=y-lift;
      const colors=organic?['#ee5906','#ffb312','#99b623']:['#2e5551','#de5523','#175dbb'];
      light.round(ctx,x,cy,r,colors[tone],{roughness:organic?.76:.32,bump:organic?.61:.12});
      if(organic)leaf(x+sin(spin)*r*.59,cy-cos(spin)*r*.79,r*(.72+.39*rand(i)),spin-.4);
      if(clean>.01){
        ctx.save();ctx.globalAlpha=clean*(1-packed*.8);
        for(let j=0;j<13;j++){
          const t=rand(i*50+j)*tau,d=Math.sqrt(rand(i+j*.3))*.79*r;
          const dx=x+cos(t)*d,dy=cy+sin(t)*d,dr=r*(.013+.044*rand(i+18+j));
          plane(dx,dy,dr,dr,'#50130040');plane(dx-dr*.3,dy-dr*.3,dr*.48,dr*.42,'#fffbd4e3');
        }
        ctx.restore();
      }
    }
    water(true);
    tray(true);
  }
  function sheets(){
    const broken=stage('break');
    const filtered=stage('filter');
    const pressed=stage('press');
    const print=['#e64826','#25343d','#384fa3'];
    light.ground(ctx,0,159,385,88,120*(1-pressed),{alpha:.28});
    if(filtered>0&&pressed<1){
      ctx.save();ctx.globalAlpha=filtered*(1-pressed)*.55;
      ctx.strokeStyle='#6d6758';ctx.lineWidth=2;
      for(const side of [-1,1]){
        ctx.beginPath();
        for(let j=0;j<=25;j++){
          const x=side*(277+j*4);
          ctx.moveTo(x,-137);ctx.lineTo(x+45,149);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    // A stack of printed sheets shares the same tessellation as the
    // fibre field, so the original print breaks up along its actual edges.
    const parts=Array.from({length:144},(_,i)=>{
      const sheet=i%3,id=Math.floor(i/3);
      const col=id%8,row=Math.floor(id/8);
      const angle=Math.PI*(sheet-1)*.114+.06*sin(23*p+sheet);
      const a=(col-3.5)*43,b=(row-2.5)*51;
      const x0=(sheet-1)*163+cos(angle)*a-sin(angle)*b;
      const y0=(sheet-1)*18+cos(angle)*b+sin(angle)*a;
      const th=(2.4*i)%tau+2.6*broken+.17*sin(i+13*p);
      const r=Math.sqrt((i+.5)/144);
      const out=sheet===1&&filtered>0;
      const x1=cos(th)*r*(442-191*filtered)+(out?Math.sign(cos(2.4*i))*filtered*579:0);
      const y1=sin(th)*r*(224-52*filtered);
      const x2=(col-3.5)*61+(row-2.5)*19;
      const y2=(row-2.5)*42+(2-sheet)*10;
      const seam=fade(.82,1,pressed);
      return {sheet,id,col,row,x:mix(mix(x0,x1,broken),x2,pressed),y:mix(mix(y0,y1,broken),y2,pressed),
        spin:mix(angle,(rand(i+214)-.5)*4.1+.43*sin(8*p+i),broken)*(1-pressed),alpha:out?1-fade(.6,1,filtered):1,
        width:mix(mix(44,10+rand(i+17)*34,broken),62,pressed),
        height:mix(mix(52,7+rand(i)*19,broken),43,pressed),seam};
    });
    for(const item of parts.sort((a,b)=>a.sheet-b.sheet)){
      const {x,y,width,height,spin,col,row,sheet,alpha,seam}=item;
      if(!alpha)continue;
      ctx.save();
      ctx.globalAlpha=alpha;ctx.translate(x,y);ctx.rotate(spin);
      ctx.transform(1,0,pressed*19/42,1,0,0);
      ctx.translate(-width/2,-height/2);
      if((col===7||row===5)&&broken<1||broken>0&&pressed<1){
        ctx.fillStyle='rgba(62,38,22,'+(.17*(1-seam))+')';ctx.fillRect(4,7,width,height);
      }
      ctx.fillStyle=sheet===2?'#fffcf0':'#d6c6a7';
      ctx.fillRect(0,0,width,height);
      ctx.globalAlpha*=1-pressed;
      ctx.fillStyle=print[sheet];
      if(row<2||col===2&&row<5){
        ctx.fillRect(0,0,width,height);
      }else if(row!==5&&col>0&&col<7){
        for(let j=0;j<4;j++)ctx.fillRect(0,3+j*height*.24,width,.076*height);
      }
      ctx.restore();
    }
    if(pressed>.86){
      ctx.save();ctx.globalAlpha=fade(.86,1,pressed);
      ctx.transform(1,0,19/42,1,0,0);
      for(let i=4;i>=1;i--){
        ctx.fillStyle=i%2?'#e6d3b1':'#f3e8d4';
        ctx.fillRect(-244-i*2.3,-126+5*i,488,252);
      }
      ctx.fillStyle=light.surface(ctx,-244,-126,488,252,'#fffbee','paper');
      ctx.fillRect(-244,-126,488,252);
      shape('M163 -126L244 -126L244 -57Z','#e7d8c1');
      shape('M163 -126Q170 -72 244 -57L163 -57Z','#fffcf4');
      ctx.restore();
    }
  }
  ctx.save();
  ctx.translate(w*.5,h*(data.captions?.5:tall?.592:.617));
  const zoom=(tall?.96:1.06)*s/1000*(1+.04*sin(p*PI)+
    (pulp?(tall?.49:.29)*stage('press'):(tall?.108:.085)*packed));
  ctx.scale(zoom,zoom);
  if(pulp)sheets();else solids();
  ctx.restore();
  grain();
}
