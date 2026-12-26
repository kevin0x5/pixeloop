// Render from one absolute clock. Never use a previous bitmap as state.
export function drawPresentation(view,p) {
  const {ctx:g,width:w,height:h,portrait:tall,brand,cfg,title,ease,lerp}=view;
  const readings=[];
  g.canvas[Symbol.for('pixeloop.readings')]=readings;
  const data=cfg.presentation,chart=cfg.motif==='metrics';
  const u=w/(tall?720:1280),W=w/u,H=h/u;
  g.scale(u,u);
  const light=['linen','paper','editorial','swiss','gallery','ink'].includes(brand.style)||
    (!chart&&brand.style==='studio');
  const base=brand.palette?.surface??(light?'#f6f4ef':'#101519');
  const ink=brand.palette?.text??(light?'#171d24':'#f6f6f3');
  const rgb=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
  const blend=(a,b,f)=>'#'+rgb(a).map((v,i)=>Math.round(lerp(v,rgb(b)[i],f)).toString(16).padStart(2,'0')).join('');
  const luminance=c=>rgb(c).reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*Math.pow(v/255,2.2),.05);
  const tone=(c,min)=>{
    let f=0;
    while(f<1&&Math.max(luminance(c)/luminance(base),luminance(base)/luminance(c))<min){
      c=blend(c,ink,.14);f+=.1;
    }
    return c;
  };
  const accent=tone(brand.palette?.accent||brand.accent||(light?'#12655c':'#99e6d1'),3.4);
  const soft=tone(blend(base,ink,.63),4.55),rule=blend(base,ink,.16);
  const surface=blend(base,ink,.043),alert=tone('#e54536',4.6);
  const sans='-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, "PingFang SC", sans-serif';
  const face=(size,weight)=>{g.font=weight+' '+size+'px '+sans;};
  function type(s,x,y,size,weight=500,color=ink,align='left',limit=W){
    face(size,weight);
    const measured=g.measureText(s).width;
    if(measured>limit)face(size*limit/measured,weight);
    g.fillStyle=color;g.textAlign=align;g.textBaseline='middle';g.fillText(s,x,y);
    if(g.globalAlpha>=.75&&x>=0&&x<=W&&y>=0&&y<=H)readings.push(s);
  }
  function rect(x,y,width,height,fill,r=0,stroke){
    g.beginPath();g.roundRect(x,y,width,height,r);
    if(fill){g.fillStyle=fill;g.fill();}
    if(stroke){g.lineWidth=1.4;g.strokeStyle=stroke;g.stroke();}
  }
  const faded=(alpha,paint)=>{
    if(alpha<=0)return;
    g.save();g.globalAlpha*=alpha;paint();g.restore();
  };
  function pointer(x,y,press){
    g.save();g.translate(x,y);g.scale(1-press*.14,1-press*.14);
    g.shadowColor='#11182040';g.shadowBlur=5*u;
    const arrow=new Path2D('M0 0 L8 34 L15 24 L23 37 L30 33 L22 21 L34 20 Z');
    g.fillStyle='#171b22';g.fill(arrow);g.strokeStyle='#fff';g.lineWidth=2.6;g.stroke(arrow);
    g.restore();
  }
  g.fillStyle=base;g.fillRect(0,0,W,H);
  const left=tall?48:84,right=W-left,span=right-left;
  const top=tall?H*.105:91;
  const corner=brand.name&&brand.name!==title?brand.name:chart?'': '交互示意';
  type(title,left,top,tall?42:48,650,ink,'left',span*(corner?.7:1));
  if(corner)type(corner,right,top+4,tall?22:21,520,soft,'right',span*.26);
  rect(left,top+46,span,1.3,rule);
  if(chart){
    const {rows,notes,english}=data;
    const first=top+65,last=H-(tall?H*.138:100);
    const cell=(last-first)/rows.length;
    const steps=.81/rows.length;
    const number=s=>Number(s.replaceAll(',',''));
    const format=(n,unit)=>n+(!unit?'':/^[%％°]/u.test(unit)?'':' ')+unit;
    const labelA=english?'Before':'之前',labelB=english?'After':'现在';
    for(const [i,m] of rows.entries()){
      const pos=(p-i*steps)/steps;
      const show=ease(pos,.28,.87);
      const bright=.40+.60*ease(pos,-.14,.05);
      const y=first+cell*i,mid=y+cell*.5;
      const max=Math.max(number(m.before),number(m.after),1e-10);
      const gap=Math.min(tall?124:123,cell*(tall?.28:.26));
      const sz=Math.min(tall?65:94,gap*.86);
      const start=left+(tall?74:span*.25),end=right-(tall?span*.42:span*.305);
      const barWidth=end-start;
      if(i)rect(left,y,span,1,rule);
      faded(bright,()=>{
        type(m.label,left,tall?mid-gap*.98:mid,tall?30:36,610,ink,'left',tall?span:span*.205);
        for(const second of [false,true]){
          const value=second?m.after:m.before;
          const color=second?accent:soft;
          const cy=mid+gap*((second?.5:-.5)+(tall?.35:0));
          const unitWidth=barWidth*number(value)/max;
          const thick=Math.min(gap*.32,tall?22:30);
          type(second?labelB:labelA,tall?left:start,cy-(tall?0:thick*.95+6),tall?21:19,500,soft,'left',tall?64:barWidth);
          const center=cy+(tall?0:10);
          rect(start,center-thick/2,barWidth,thick,rule,thick*.14);
          const beforeWidth=barWidth*number(m.before)/max;
          const extent=second?lerp(beforeWidth,unitWidth,show):unitWidth;
          const reveal=second?ease(pos,.17,.31):1;
          faded(reveal,()=>{
            if(extent>0)rect(start,center-thick/2,extent,thick,color,thick*.14);
          });
          if(!second){
            const cursor=ease(pos,-.035,.18),x=start+beforeWidth*cursor;
            faded(ease(pos,-.035,.04)*(1-ease(pos,.22,.39)),()=>{
              rect(x-2,center-thick*.85,4,thick*1.7,accent,2);
            });
          }else if(Math.abs(unitWidth-beforeWidth)>10){
            // Align both baselines, then show the direction of travel.
            // The fine rule stays at the exact old value throughout.
            faded(reveal*(1-ease(pos,.88,1.12)),()=>{
              rect(start+beforeWidth-1.5,center-gap+thick*.58,3,gap+thick*.27,soft,1.5);
              const x=start+extent;
              rect(x-2,center-thick*.8,4,thick*1.6,ink,2);
            });
          }
          faded(second?ease(pos,.55,.87):1,()=>{
            type(format(value,m.unit),right,cy+(second?(1-show)*10:0),second?sz:sz*.74,second?660:490,
              second?ink:soft,'right',right-end-(tall?12:24));
          });
        }
      });
    }
    rect(left,last,span,1.2,rule);
    const line=notes.join('   ·   ');
    if(line)type(line,left,last+36,tall?22:21,480,soft,'left',span);
    return;
  }

  const {count,keep,source,output,fields}=data;
  const tableTop=top+(tall?139:122),tableBottom=H-(tall?H*.185:154);
  const rowHeight=Math.min((tableBottom-tableTop)/count,tall?159:100);
  const closing=ease(p,.775,.86),flag=ease(p,.50,.562),collapse=ease(p,.684,.76);
  const part=(span-(tall?234:345))/fields.length;
  const column=j=>left+(tall?152:249)+(j+.5)*part;
  const ref=tall?27:26;
  const showSheet=ease(p,.164,.255);
  const dup=count-1;
  const yRow=i=>tableTop+rowHeight*(i+.5)+(tableBottom-tableTop-count*rowHeight)*.5;
  const buttonY=tableBottom+(tall?66:57),bw=tall?175:194;
  rect(left,tableTop-60,span,55,surface,9);
  type(source,left+17,tableTop-31,22,600,ink,'left',tall?122:215);
  fields.forEach((k,i)=>type(k,column(i),tableTop-31,22,530,soft,'center',part-12));
  // Reuse the original mark and field lengths on the duplicate. Synthetic
  // slips deliberately carry no amounts, dates, signatures or client data.
  for(let i=0;i<count;i++){
    const index=i===dup?0:i;
    const y=yRow(i)-rowHeight*collapse*(i===dup?1:0);
    const shift=ease(p,.03+i*.008,.161+i*.008);
    const scan=ease(p,.235+.10*i/count,.42+.03*i/count);
    const cx=left+32+(1-shift)*(span*.37),cy=lerp((tableTop+tableBottom)*.5+(i-(count-1)/2)*12,y,shift);
    const isLast=i===dup;
    faded(isLast?1-collapse:1,()=>{
      if(isLast)faded(flag,()=>rect(left,y-rowHeight*.43,span,rowHeight*.86,blend(base,alert,.102),8));
      faded(showSheet,()=>{
        const col=isLast&&p>.53?alert:ink;
        type(source+' '+String(index+1).padStart(2,'0'),left+68,y,ref*.88,540,col,'left',tall?90:155);
        if(!isLast)rect(left,y+rowHeight*.5,span,1,rule);
        fields.forEach((field,j)=>{
          const amount=/金额|价|费用|单笔|总计|合计/u.test(field),date=/日期|时间|月份/u.test(field);
          const len=Math.min(tall?106:182,part*.74);
          const dots=amount?[3+index%3,2]:date?[4,2,2]:[3+(index*3+j*7)%5];
          const step=len/(dots.reduce((a,b)=>a+b)+dots.length-1);
          let px=column(j)-len/2;
          faded(scan,()=>{
            for(const [k,n] of dots.entries()){
              if(k)type(amount?'.':date?'/':'',px-step/2,y,18,500,soft,'center',step);
              const width=step*n;
              rect(px,y-4,width*scan,8,blend(base,col,.61),4);
              px+=width+step;
            }
          });
        });
        const x=right-39;
        if(isLast&&flag>0)faded(flag,()=>type('重复',x,y,22,630,alert,'center',67));
        else faded(scan,()=>{
          g.beginPath();g.moveTo(x-8,y);g.lineTo(x-2,y+6);g.lineTo(x+9,y-7);g.strokeStyle=accent;g.lineWidth=3;g.stroke();
        });
      });
      g.save();g.translate(cx,cy);g.rotate((i-count*.5)*.10*(1-shift));
      const z=1+(1-shift)*2.6;
      g.scale(z,z);
      rect(-15,-19,30,38,base,4,isLast&&flag>0?alert:soft);
      for(let r=0;r<3;r++)rect(-9,r*6-9,r===0?10:18,2,r?rule:accent,1);
      g.restore();
    });
  }
  const scanY=lerp(tableTop,tableBottom,ease(p,.235,.45));
  faded(Math.min(ease(p,.21,.25),1-ease(p,.414,.45)),()=>rect(left,scanY,span,2,accent));
  const action=p<.195?'导入'+source:p<.5?'提取字段':p<.76?'移除重复项':'导出'+output;
  type(action,left,buttonY,ref,610,ink,'left',span-bw-20);
  const btn=closing===1?keep+' 行已导出':p<.50?count+' 份':p<.76?'去重':'导出';
  const down=Math.max(0,1-Math.abs(p-.684)*48);
  rect(right-bw+down*4,buttonY-28+down*2,bw-down*8,56-down*4,ink,28);
  type(btn,right-bw*.5,buttonY,23,600,base,'center',bw-20);
  if(p<.18)faded(1-ease(p,.163,.18),()=>pointer(lerp(left+span*.42,left+39,ease(p,.03,.161)),lerp((tableTop+tableBottom)*.5,yRow(0),ease(p,.03,.161)),0));
  const reach=ease(p,.55,.672);
  faded(ease(p,.493,.55)*(1-ease(p,.861,.896)),()=>{
    pointer(right-45-reach*bw*.18,lerp(yRow(dup),buttonY+4,reach),Math.max(down,Math.max(0,1-Math.abs(p-.825)*43)));
  });
  faded(closing,()=>rect(left,buttonY+49,(span-bw-26)*closing,3,accent,2));
}
