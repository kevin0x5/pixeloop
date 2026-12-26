// A schematic, not a recording analysis. Keep the example local to this film.
export function drawTranscription({ctx:g,width:w,height:h,portrait,ease,ramp,linear,glow,line,ellipse,seed,cfg,brand},p){
  const accent=brand.accent;
  g.fillStyle=linear(0,0,w*.82,h,'#07152a','#09142b','#161028');
  g.fillRect(0,0,w,h);
  const unit=Math.min(w/1600,h/900);
  g.translate(w/2,h*(portrait?.555:.572));g.scale(unit,unit);
  const phrase=[...(cfg.example||'你好，世界')];
  const bins=phrase.length;
  const span=1320/bins;
  const split=ease(p,.165,.33),bands=ease(p,.265,.49),group=ease(p,.445,.69),resolve=ease(p,.664,.934);
  const cursor=-760+1520*ramp(p,.018,.25);
  const palette=['#80f1e9','#68bcff','#8989ff','#ec8cd3','#fdb782'];
  const tint=i=>palette[Math.floor(4*i/Math.max(1,bins-1))];
  glow(-440+750*p,-105,741,'#0d439b4d');glow(530-260*p,120,540,'#6b307d38');
  g.save();g.globalAlpha=1-resolve;
  for(let i=0;i<=88;i++){
    const x=(i-44)*15;
    line([x,290],[x,290+(i%11===0?19:i%2?6:10)],'#7fafe487',1.5);
  }
  line([-660,0],[660,0],'#6c99c460',1);
  if(p<.25){
    line([cursor,-248],[cursor,276],accent,2);
    glow(cursor,0,77,accent+'30');
  }
  g.restore();
  const n=242;
  const ink=(x,t)=>.17+.83*Math.abs(Math.sin(x*10.1+t)*Math.sin(x*7.2+t*.36))*Math.pow(Math.sin(Math.PI*x),.38);
  for(let i=0;i<n;i++){
    const x0=i/(n-1),s=x0*bins,id=Math.min(bins-1,Math.floor(s));
    const center=-660+span*(id+.5);
    const x=center+(s-id-.5)*span*(1-.146*split);
    const u=ease(p,.623+id*.205/bins,.752+id*.205/bins);
    const amp=211*ink(x0,6.2*Math.min(.29,p))* (.45+.55*seed(i+17));
    const a=ease(cursor,x-18,x+77);
    g.save();
    g.globalAlpha=(.09+.91*a)*(1-u);
    if(bands<1){
      g.globalAlpha*=1-bands;
      line([x,-amp],[x,amp],tint(id),3.2);
    }
    if(bands>0){
      g.globalAlpha=(1-u)*bands;
      for(let j=0;j<34;j++){
        const freq=j/33;
        const z=.5+.5*Math.sin(freq*46-5*Math.sin(9*x0+p*4)-Math.sin(.16*i));
        const q=.5+.5*Math.cos(i*.63+8*freq+4*p);
        const power=Math.max(0,Math.min(1,(z*z*.61+q*.3)*(.29+.71*amp/105)));
        const y=(freq-.5)*(113+260*bands)*(1-.43*group)+17*Math.sin(id*4+freq*4)*group;
        const X=x+(center-x)*group*.42;
        g.fillStyle=power>.81?'#fff7da':tint(id);
        g.globalAlpha=(1-u)*bands*(.075+power*.91);
        g.fillRect(X-2.2,y,4.4-group*2,2+6*power);
      }
    }
    g.restore();
  }
  for(const [i,c] of phrase.entries()){
    const u=ease(p,.634+i*.205/bins,.739+i*.205/bins);
    const x0=-660+span*(i+.5);
    const step=Math.min(178,1100/bins);
    const x=x0+(step*(i-(bins-1)/2)-x0)*resolve;
    const tone=tint(i);
    g.save();
    if(split>0){
      g.globalAlpha=split*(1-u)*.86;
      const y=259-86*group,b=span*(.44-.144*group);
      line([x0-b,-y],[x0-b+16,-y],tone,2);line([x0-b,-y],[x0-b,-y+16],tone,2);
      line([x0+b,y],[x0+b-16,y],tone,2);line([x0+b,y],[x0+b,y-16],tone,2);
      if(group>0)ellipse(x0,-217,group*6,group*6,tone);
    }
    if(u>0){
      g.globalAlpha=u;
      glow(x,0,step,tone+'48');
      if(!cfg.clean){
        g.fillStyle=linear(0,-step/2,0,step/2,'#ffffff','#ffffff',tone);
        g.font=`600 ${step*(.67+.168*u)}px "PingFang SC",system-ui,sans-serif`;
        g.textAlign='center';g.textBaseline='middle';
        g.fillText(c,x,49*(1-u));
      }else line([x,-step*.32],[x,step*.32],tone,step*.12);
    }
    g.restore();
  }
}
