// A column of parts lives in world coordinates. Incoming material, objects
// left behind and camera travel are sampled on the same continuous clock.
export function drawProcess({ctx:g,width:w,height:h,portrait,ease,ramp,linear,ellipse,path,glow,line,seed,cfg},p){
  const grain=cfg.material==='grain';
  const parts=cfg.steps,count=parts.length,t=p*count;
  let position=0;
  for(let i=1;i<count;i++)position+=ease(t,i-.32,i+.15);
  const pitch=1010;
  const scale=Math.min(w/(portrait?864:1600),h/960);
  const lens=(1+.09*Math.cos(position*2.27+.4)+.03*Math.sin(6*t)-.055*ease(t,count-.4,count));
  const unit=scale*lens;
  const axis=w*(portrait?.5:.637)+Math.sin(position*2.48)*scale*(portrait?16:65);
  g.fillStyle=linear(0,0,w,h,'#10212e','#071821','#031016');
  g.fillRect(0,0,w,h);
  g.translate(axis,h*(portrait?.567:.49));
  g.scale(scale,scale);
  glow(60,-40,704,'#177d935c');
  for(let i=0;i<270;i++){
    const x=2100*(seed(i+9)-.5),y=2048*((seed(i+642)+t*.04-position*.18+2)%1-.5);
    ellipse(x,y,1.1,1.1,'#b9ede645');
  }
  g.scale(lens,lens);
  const bright='#cbfff5',wire='#99e3db88',teal='#7ae3d9';
  const metal=linear(-260,0,260,0,'#1b404d','#87afad','#285466','#123542','#427179','#0f2a37');
  const glass=linear(-210,0,210,0,'#73ded777','#8af6ed18','#00344d24','#49a3b83d','#e1faff88');
  const liquid=linear(-192,0,192,0,'#4bded5b5','#11979fba','#00738bc4','#51d8d7ca');
  const band=(y,r,depth,fill=metal)=>{
    const b=r*.254;
    path(`M-${r} ${y}v${depth}a${r} ${b} 0 0 0 ${2*r} 0v-${depth}a${r} ${b} 0 0 1 -${2*r} 0Z`,fill,wire,1.5);
    ellipse(0,y,r,b,'#113644',bright,2);
    ellipse(0,y,r-8,b-4,null,wire);
  };
  const stream=(start,end,spread,energy)=>{
    if(start>=end||energy<=0)return;
    g.save();g.globalAlpha=energy;
    for(let i=0;i<31;i++){
      const x=(seed(i*7)-.5)*spread;
      const y=start+(end-start)*((t*(.94+.4*seed(26+i))+seed(i+2))%1);
      if(grain){ellipse(x,y,4,5,i%3?'#f1c083':bright);continue;}
      line([x,y],[x,Math.min(end,y+7+seed(i+12)*18)],i%4?'#68efedb0':bright,1.4+i%3);
    }
    g.restore();
  };
  function chamber(u,settle){
    const level=settle?-118:148-ease(u,.13,.8)*276;
    band(171,210,28);
    path(`M-201 ${level}V161a201 51 0 0 0 402 0V${level}Z`,grain?'#a06c44':liquid);
    ellipse(0,level,201,52,grain?'#e4b370':'#45cec1',bright,2.2);
    if(grain)for(let j=0;j<250;j++){
      const angle=seed(j+78)*6.28,r=Math.sqrt(seed(j+959));
      ellipse(r*193*Math.sin(angle),level+49*r*Math.cos(angle),4,4,j%2?'#ffe2bb':'#b17b46');
    }
    else for(let j=0;j<3;j++){
      const f=(u*2+j/3+2*count)%1;
      ellipse(0,level,f*165,f*41,null,'#e2ffff93',1.7);
    }
    if(settle)for(let j=0;j<225;j++){
      const a=seed(j+153)*Math.PI*2,r=Math.sqrt(seed(j+992));
      const y=168*r*.25*Math.sin(a)+153;
      const start=-114+seed(61+j)*140;
      const z=ease(u,.02+seed(900+j)*.24,.55+seed(j+981)*.29);
      ellipse(184*r*Math.cos(a),start+(y-start)*z,4.6,3.8,j%4?'#d79e55':'#ffe6a1');
    }
    path('M-208 -180V173A208 53 0 0 0 208 173V-180A208 53 0 0 1-208-180Z',glass,wire,2.5);
    for(let j=0;j<=12;j++){
      const y=-120+j*23;
      line([174-(j%3?17:35),y],[174,y-5],bright,j%3?1.5:3);
    }
    band(-186,213,15);
    stream(-180,level,35,ease(u,0,.21)*(1-ease(u,.72,.95)));
  }
  function screen(u){
    for(let layer=2;layer>=0;layer--){
      const y=layer*119-132;
      if(layer<2)stream(y+28,y+106,181,ease(u,.23+.12*layer,.4+.13*layer));
      band(y,245,19);
      // Project a mesh onto the elliptical plane.
      for(let k=-9;k<=9;k++){
        const x=k*24,dy=Math.sqrt(232*232-x*x)*.245;
        line([x,y-dy],[x,y+dy],wire,1.7);
        line([-dy*4,y+x*.245],[dy*4,y+x*.245],wire,1.6);
      }
      if(!layer&&u>0)for(let j=0;j<8;j++){
        const x=-164+43*j,y0=y+(seed(j+90)-.5)*68;
        g.save();
        const drop=ease(u,.02+j*.036,.26+j*.039);
        g.globalAlpha=ease(drop,0,.25);
        g.translate(x*ease(drop,0,.88),y0-330*(1-drop));
        g.rotate((seed(j*7+8)-.5)*2+.21*Math.sin(j+t*3));
        if(grain){ellipse(0,0,13,14,'#fbac64','#fff3c7',2);g.restore();continue;}
        path('M-22 0Q0-23 23-3Q0 19-22 0Z',j%2?'#e3a94f':'#f2d288');
        line([-19,0],[14,-2],'#8a5c32',1.7);
        g.restore();
      }
    }
  }
  function canopy(u){
    band(206,263,32);
    ellipse(0,206,245,60,'#164f4f');
    for(let j=0;j<11;j++){
      const x=(j-5)*40,y=202+Math.sin(j*3)*27;
      const f=ease(u,.07+seed(j+96)*.32,.66+seed(j+77)*.32),high=400-5*Math.abs(x)*.21+65*seed(36+j);
      if(f<=0)continue;
      g.save();g.translate(x,y);g.scale(f,f);
      g.rotate(.0021*x+.065*Math.sin(j+5*u));
      const grad=linear(0,0,0,-high,'#16796e','#64d491','#d3f793');
      path(`M0 0Q-12 -132 0 -${high}`,null,'#91cd8e',4);
      for(let k=1;k<=5;k++){
        g.save();g.translate(-4,-high*(.13+k*.13));g.scale((k+j)%2?1:-1,.85);
        g.rotate(.05*Math.sin(4*t+k));
        path('M0 0Q-5-70 87-96Q92-25 0 0Z',grad,'#d1ffa667',2);
        line([0,0],[62,-74],'#0e6a5b91',1.7);g.restore();
      }
      g.restore();
    }
  }
  function hopper(){
    path('M-274-117L-52 134V207A52 14 0 0 0 52 207V134L274-117Z',glass,wire,3);
    for(let j=0;j<85;j++){
      const fraction=(seed(j*3)+t*1.61)%1,rad=201-170*fraction;
      const a=seed(13+j)*6.28+t;
      ellipse(rad*Math.cos(a),-115+269*fraction+rad*.22*Math.sin(a),3.1,4.5,grain?'#f8b56c':teal);
    }
    band(141,60,21);band(-133,277,26);
    stream(-459,-122,391,1);
  }
  function diverter(u){
    for(let j=-1;j<=1;j++){
      const x=j*196;
      path(`M0-184C0-41 ${x}-85 ${x} 56V120`,null,wire,16);
      const f=(u*2+2*count+1+j/3)%1;
      ellipse(x*ease(f,.02,.76),-176+292*f,14,14,j===0?teal:'#ffd491');
      g.save();g.translate(x,149);band(0,82,55);g.restore();
    }
    band(-187,79,32);
  }
  for(let i=0;i<count;i++){
    const y=(i-position)*pitch,u=Math.max(-.5,t-i);
    if(Math.abs(y)>h/unit*.5+pitch)continue;
    g.save();g.translate(0,y);
    const part=parts[i];
    const ready=ease(u,.45,.72);
    const last=i===count-1;
    const outlet=part==='filter'?157:236;
    if(!last){
      path(`M-32 ${outlet}V${pitch-208}M32 ${outlet}V${pitch-208}`,null,'#98ede958',2);
      stream(outlet,pitch-205,44,ready);
    }
    if(part!=='collect'){
      stream(-612,part==='grow'?155:-153,part==='grow'?420:34,ease(u,-.3,.02)*(last?1-ease(u,.56,.91):1));
    }
    if(part==='collect')hopper();
    if(part==='filter')screen(u);
    if(part==='store'||part==='settle')chamber(u,part==='settle');
    if(part==='grow')canopy(u);
    if(part==='sort')diverter(u);
    g.restore();
  }
}
