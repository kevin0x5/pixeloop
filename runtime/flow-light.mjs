// A bundle is a cross-section of the moving path. Its projected width,
// twist and glints vary along the path. Evaluate the entire surface at
// film time so a cut, a reverse seek and a shutter sample agree.
export function drawCurrent(ctx,view){
  const {w,h,s,p,progress,beats,groups,story,inks,light,rand,fade,mix}=view;
  const {cos,sin,PI}=Math,tau=2*PI;
  const tall=h>w;
  const last=groups.length-1;
  const head=i=>mix(tall?.36:.13,tall?.83:.87,i/last);
  const turn=story.back?groups.findIndex(row=>row.some(n=>n.id===story.back.to)):beats.length>groups.length?last+1:-1;
  const loop=turn>0;
  const period=loop?turn:1;
  const theta=tau*(.38+p*1.2);
  const axis=loop?null:head(progress);
  const maxLanes=Math.max(...groups.map(row=>row.length));
  const opening=groups.findIndex(row=>row.length>1);
  const junction=groups.findIndex((row,i)=>i>opening&&row.length===1);
  const lanes=Math.max(1,maxLanes);
  const split=opening<0?0:head(opening);
  const rest=junction<0?1.18:head(junction);
  const inlet=opening<1?-.16:head(opening-1);
  const breathe=(1-.85*fade(junction-.15,junction+.26,progress)*Number(junction>=0));
  const spreadAt=x=>lanes===1?0:fade(inlet,split,x)*(1-fade(split,rest,x))*breathe;
  const ux=loop?(progress>last?mix(last,period+(view.returnRank??0),progress-last):progress)%period:axis;
  function position(x,lane){
    if(loop){
      // A return travels through the outside of the loop, so the
      // original destination stays put instead of teleporting.
      const a=(x/period)*tau-PI*.78;
      const z=cos(a+.6);
      return [w*.5+w*(tall?.305:.32)*cos(a),h*(tall?.59:.575)+h*(tall?.197:.237)*sin(a)-s*.075*sin(2*a),z];
    }
    const sign=lanes===1?0:2*lane/(lanes-1)-1;
    const curve=.074*sin(tau*(1.38*x-.07)-theta*.66)+.029*sin(10*x+theta);
    const bend=curve+sign*spreadAt(x)*(tall?.245:.178);
    const z=sin(x*tau+theta+lane*PI);
    return tall?[w*(.5+bend),x*h,z]:[w*x,h*(.61+bend),z];
  }
  function glow(x,y,r,color,power){
    ctx.globalAlpha=power;
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);g.addColorStop(.26,color+'70');g.addColorStop(1,color+'00');
    ctx.fillStyle=g;
    ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  ctx.save();
  if(!light)ctx.globalCompositeOperation='lighter';
  const intensity=light?.52:1;
  const shift=view.captions?-.112*h:0;
  ctx.translate(0,shift);
  const beat=Math.exp(-Math.pow((p-beats.reduce((a,b)=>Math.abs(p-a)<Math.abs(p-b)?a:b))/.023,2));
  // Atmospheric depth is fixed to world space, never random per frame.
  for(let i=0;i<230;i++){
    const x=rand(i+210)*w,y=(.32+.73*rand(i+127))*h;
    const radius=(.25+rand(i)*1.1)*s/1000;
    ctx.globalAlpha=(.16+.32*rand(i+128))*intensity;
    ctx.fillStyle=inks[i%inks.length][1];
    ctx.beginPath();ctx.arc(x,y,radius,0,tau);ctx.fill();
  }
  const focus=[];
  for(let lane=0;lane<lanes;lane++){
    const [dark,mid,hot]=inks[lane%inks.length];
    const [fx,fy]=position(ux,lane);
    const joined=lane>0&&junction>0?fade(junction-.2,junction,progress):0;
    const strength=1-joined*.91;
    glow(fx,fy,.59*s,mid,.19*intensity*strength);
    const count=loop?236:172;
    const start=loop?0:tall?.19:-.06,end=loop?period:1.06;
    const path=[];
    const ribs=lanes===1?98:72;
    for(let i=0;i<=count;i++){
      const u=i/count,x=mix(start,end,u);
      const [a,b,z]=position(x,lane);
      const [x1,y1]=position(x+.001,lane);
      const n=Math.hypot(y1-b,x1-a)||1;
      const delta=Math.abs(x-ux);
      const dist=loop?Math.min(delta,end-delta)/end:delta;
      const burst=Math.exp(-Math.pow(dist/.094,2));
      const twist=(loop?u*2:x*1.62)*tau-theta*1.47+lane*.9;
      const settled=junction>0?fade(junction-.14,junction+.52,progress):0;
      const r=s*(lanes===1?.17:.105+.09*settled)*(1+.27*z)*(.86+.14*cos(2*twist))*(1-.69*burst);
      path.push({a,b,nx:(b-y1)/n,ny:(x1-a)/n,r,
        front:r*(.57*sin(twist)+.15),side:r*.47*cos(twist),wave:r*.27*sin(twist*2),x});
    }
    function trace(f,lo=0,hi=count){
      ctx.beginPath();
      for(let i=lo;i<=hi;i++){
        const q=path[i];
        const d=q.front*f+q.side*(1-2*f*f)+q.wave*Math.sin(f*PI);
        ctx.lineTo(q.a+q.nx*d,q.b+q.ny*d);
      }
      ctx.stroke();
    }
    const ramp=ctx.createLinearGradient(0,tall?h*.245:0,tall?0:w,tall?h:0);
    const center=tall?(fy/h-.245)/.755:fx/w;
    for(const [distance,col] of [[-.55,dark],[-.27,mid],[-.085,mid],[-.016,hot],[.016,hot],[.1,mid],[.29,dark],[.67,mid]]){
      ramp.addColorStop(Math.max(0,Math.min(1,center+distance)),col);
    }
    ctx.strokeStyle=ramp;
    for(let j=0;j<ribs;j++){
      const f=2*j/(ribs-1)-1;
      const rim=Math.abs(f)>.98;
      ctx.lineWidth=(rim?1.9:.88)*s/900;
      ctx.globalAlpha=strength*(rim?.88:.18+.25*(.5+.5*sin(6*f+theta))**3)*(light?.76:1);
      trace(f);
    }
    ctx.lineCap='round';
    // Bright flecks move along the material itself, not a screen overlay.
    for(let j=0;j<105;j++){
      const at=(rand(j+25*lane)+p*(.65+rand(j+44)*.7))%1;
      const i=Math.floor(at*(count-3));
      ctx.globalAlpha=(.16+.6*rand(j+400))*strength;
      ctx.lineWidth=(.45+1.43*rand(j+65))*s/900;
      ctx.strokeStyle=j%4?mid:hot;
      trace(rand(j+96)*2-1,i,i+1+j%3);
    }
    if(lane===0||spreadAt(ux)>.025)focus.push([fx,fy,mid,hot]);
  }
  for(const [x,y,mid,hot] of focus){
    const power=1+beat*.6;
    glow(x,y,.16*s*power,mid,.61*intensity);
    glow(x,y,.054*s*power,hot,.88*intensity);
    ctx.fillStyle=hot;ctx.globalAlpha=1;
    ctx.beginPath();ctx.arc(x,y,s*.009*power,0,tau);ctx.fill();
  }
  ctx.restore();
  // Record identity survives a split. Duplicates share the center
  // diamond, other records stay distinct through the join.
  if(story.unique&&lanes===2&&junction>0){
    ctx.save();
    ctx.translate(0,shift);
    const shown=fade(opening-.76,opening,progress);
    const spacing=s*.053*shown;
    const radius=s*.017*shown;
    const vertical=tall?1:0;
    for(const [j,k] of [[0,-1],[1,1],[0,0],[1,0]]){
      if(k===0&&j===1&&progress>=junction)continue;
      const [cx,cy]=position(ux,j);
      const x=cx+spacing*k*vertical,y=cy+spacing*k*(1-vertical);
      ctx.save();ctx.translate(x,y);ctx.rotate(PI/4);
      ctx.fillStyle=k===0?'#fff5bb':inks[j][1];
      ctx.strokeStyle='#0b101c';ctx.lineWidth=s*.003;
      ctx.beginPath();
      if(k===1)ctx.arc(0,0,radius*1.1,0,tau);
      else ctx.rect(-radius,-radius,radius*2,radius*2);
      ctx.fill();ctx.stroke();ctx.restore();
    }
    ctx.restore();
  }
  if(!loop){
    const band=tall?.345:.36;
    const shade=ctx.createLinearGradient(0,0,0,h*band+shift);
    shade.addColorStop(0,view.paper);
    shade.addColorStop(tall?.69:.43,view.paper);
    shade.addColorStop(1,view.paper+'00');
    ctx.fillStyle=shade;ctx.fillRect(0,0,w,h*band+shift);
  }
}
