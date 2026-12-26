// Two independent result sets share one identity. Only one copy survives
// contact, and stable row IDs follow the final permutation.
export function drawResults(g,{w,h,groups,beats,inks,light,fade,mix,p,paper,captions,ink}){
  const identities=[];
  g.canvas[Symbol.for('pixeloop.readings')]=identities;
  const tall=h>w,u=w/(tall?720:1280);
  g.scale(u,u);
  const W=w/u,H=h/u,center=W/2;
  const contrast=ink||(light?'#12171d':'#f2f5fc');
  const axis=H*(captions?.47:.60),split=beats[1],join=beats[2],rank=beats[3];
  const fork=fade(beats[0],split,p),merge=fade(split+.16*(join-split),join,p);
  const order=rank?fade(join+.18*(rank-join),rank,p):0;
  const dist=tall?166:275,step=tall?112:88,r=tall?26:21;
  const alpha=(a,fn)=>{
    if(a<=0)return;
    g.save();g.globalAlpha*=a;fn();g.restore();
  };
  const rect=(x,y,b,d,rad,color)=>{
    g.fillStyle=color;g.beginPath();g.roundRect(x,y,b,d,rad);g.fill();
  };
  const label=(s,x,y,size,max,color)=>{
    g.textAlign='center';g.textBaseline='middle';g.fillStyle=color;
    g.font='600 '+size+'px -apple-system, "PingFang SC", Arial, sans-serif';
    g.fillText(s,x,y,max);
  };
  const lineColor=light?'#2e343a':'#fff';
  const colors=[inks[0][1],inks[1][1],inks[2][1]];
  const open=fade(.02,.28,fork);
  const request=groups[0][0].label;
  const search=request.match(/[「『“"]([^」』”"]{1,24})/u)?.[1]??request.match(/^(?:输入|搜索|查询|搜)\s*[:：]?\s*(.{1,18})$/u)?.[1];
  if(search){
    const y=axis-step*1.9;
    alpha(1-merge,()=>{
      const sw=Math.min(W*.75,Math.max(246,[...search].length*31+112));
      alpha(.11,()=>rect(center-sw/2,y-32,sw,64,32,lineColor));
      label(search,center+15,y,29,sw-95,contrast);
      g.strokeStyle=contrast;g.lineWidth=3;
      g.beginPath();g.arc(center-sw/2+33,y-3,10,0,Math.PI*2);g.moveTo(center-sw/2+41,y+5);g.lineTo(center-sw/2+49,y+13);g.stroke();
    });
  }
  for(const [lane,side] of [-1,1].entries()){
    alpha(open*(1-merge),()=>{
      const X=center+side*dist;
      if(!captions)label(groups[1][lane].label,X,axis-step*1.14,23,dist*1.7,contrast);
      g.strokeStyle=inks[lane][1];g.lineWidth=2.5;
      g.beginPath();g.moveTo(center,axis-step*1.53);
      g.bezierCurveTo(center,axis-step*1.4,X,axis-step*1.75,X,axis-step*1.34);g.stroke();
      g.beginPath();g.arc(X,axis-step*1.34,4,0,Math.PI*2);g.fillStyle=inks[lane][1];g.fill();
    });
  }
  const cards=[[0,0,0],[1,1,0],[2,1,1],[1,0,1]];
  for(const [key,lane,row] of cards){
    if(merge===1&&key===1&&lane===0)continue;
    const side=lane===0?-1:1;
    const halfway=Math.sin(Math.PI*order);
    const start=axis-step*1.25;
    const x=center+side*dist*fork*(1-merge)+halfway*(key===0?1:key===1?-1:0)*step*.65;
    const y=mix(start,mix(axis+step*(row-.33),axis+step*(mix(key,[1,0,2][key],order)-1),merge),fork);
    const bw=mix(tall?282:372,tall?486:610,merge);
    const bh=step*.77;
    const pulse=key===1?Math.exp(-Math.pow((p-join)/.039,2)):0;
    alpha(fade(.18+.10*row,.65+.14*row,fork),()=>{
      if(g.globalAlpha>=.75&&x>=0&&x<=W&&y>=0&&y<=H)identities.push(key);
      g.translate(x,y);
      const scale=.75+.25*fork+.044*pulse;
      g.scale(scale,scale);
      rect(-bw/2,-bh/2,bw,bh,bh*.24,paper);
      alpha(.092,()=>rect(-bw/2,-bh/2,bw,bh,bh*.24,lineColor));
      if(key===1){
        g.strokeStyle=colors[key];g.lineWidth=2+3*pulse;
        alpha(.78*fade(split*.67,split,p)*(1-order),()=>g.stroke());
      }
      const a=-bw*.5+bh*.53;
      g.fillStyle=colors[key];g.beginPath();
      if(!key)g.arc(a,0,r*.78,0,Math.PI*2);
      if(key===1){g.moveTo(a,-r*.92);g.lineTo(a+r*.92,0);g.lineTo(a,r*.92);g.lineTo(a-r*.92,0);}
      if(key===2)g.roundRect(a-r*.72,-r*.72,r*1.44,r*1.44,4);
      g.fill();
      const len=(bw-bh*1.72)*[.66,.92,.52][key];
      alpha(.85,()=>rect(a+bh*.55,-10,len,8,4,contrast));
      alpha(.38,()=>rect(a+bh*.55,6,len*.57,5,3,contrast));
      alpha(order,()=>label('0'+[2,1,3][key],bw*.5-42,0,tall?26:22,56,contrast));
    });
  }
}
