// A document and its two inspection paths share a clock. Keep the sheet
// upright throughout the split and draw the report from the same two marks.
export function drawDocuments(g,{w,h,groups,beats,inks,light,fade,mix,p,ink,captions}){
  const tall=h>w,scale=w/(tall?720:1280),W=w/scale,H=h/scale;
  const [entry,branch,merge,report]=beats;
  const fork=fade(entry+.22*(branch-entry),branch,p);
  const pair=fade(branch+.38*(merge-branch),merge,p);
  const reveal=report?fade(merge+.25*(report-merge),report,p):0;
  const scan=fade(branch-.08*(branch-entry),branch+.36*(merge-branch),p);
  const x=W/2,y=H*(captions?.49:tall?.608:.653),spread=(tall?160:262)*fork*(1-pair);
  const unit=tall?Math.min(1.05,H/1020):1;
  const marks=[];
  g.canvas[Symbol.for('pixeloop.readings')]=marks;
  g.scale(scale,scale);
  g.lineCap='round';g.lineJoin='round';
  const inside='#1a2535',mute='#8695a6',rule='#cdd5de';
  const lane=i=>inks[i][1];
  const alpha=(amount,fn)=>{
    if(amount<=0)return;
    g.save();g.globalAlpha*=amount;fn();g.restore();
  };
  function line(x1,y1,x2,y2,color,size){
    g.strokeStyle=color;g.lineWidth=size;g.beginPath();g.moveTo(x1,y1);g.lineTo(x2,y2);g.stroke();
  }
  function dot(cx,cy,r,color){
    g.fillStyle=color;g.beginPath();g.arc(cx,cy,r,0,Math.PI*2);g.fill();
  }
  function text(str,cx,cy,width){
    g.fillStyle=ink;g.font='570 '+(tall?24:22)+'px -apple-system, "PingFang SC", sans-serif';
    g.textAlign='center';g.textBaseline='middle';g.fillText(str,cx,cy,width);
  }
  // A fixed reference makes it possible to follow a lane even at the cut.
  alpha(fork*(1-pair),()=>{
    const start=y-174*unit;
    for(const [j,sign] of [-1,1].entries()){
      const end=x+sign*spread;
      g.beginPath();g.moveTo(x,start);g.bezierCurveTo(x,start+22,end,start-8,end,start+24);
      g.lineWidth=3;g.strokeStyle=lane(j);g.stroke();
      dot(end,start+24,4,lane(j));
      if(!captions)text(groups[1][j].label,end,y+164*unit,tall?282:422);
    }
  });
  function page(laneIndex,offset){
    const opening=fade(0,entry+.15*(branch-entry),p);
    const split=fork*(1-pair);
    const factor=unit*(1-.16*split+.08*reveal);
    const target=x+offset;
    const inFlight=Math.sin(Math.PI*fork)+Math.sin(Math.PI*pair);
    g.save();
    g.translate(target,y+36*(1-opening)-9*inFlight);
    g.scale(factor,factor);
    g.rotate(inFlight*(laneIndex?1:-1)*.046);
    const width=208+122*reveal,left=-width/2;
    const right=width/2;
    g.beginPath();g.moveTo(left+12,-130);g.lineTo(right-47,-130);g.lineTo(right,-83);g.lineTo(right,118);
    g.quadraticCurveTo(right,130,right-12,130);g.lineTo(left+12,130);
    g.quadraticCurveTo(left,130,left,118);g.lineTo(left,-118);g.quadraticCurveTo(left,-130,left+12,-130);g.closePath();
    g.save();g.shadowBlur=24*scale;g.shadowOffsetY=9*scale;g.shadowColor=light?'#27334524':'#03091684';
    g.fillStyle='#f6f8fb';g.fill();g.restore();
    g.beginPath();g.moveTo(right-47,-130);g.lineTo(right-47,-83);g.lineTo(right,-83);g.fillStyle=rule;g.fill();
    const a=left+30;
    dot(a+4,-92,7,inside);
    line(a+24,-92,a+79,-92,inside,9);
    line(a,-62,right-30,-62,rule,2);
    const write=pair>.999;
    for(let row=0;row<2;row++){
      const tone=lane(row),v=-22+row*74;
      const lit=write?1:row===laneIndex?scan:0;
      line(a,v,right-65,v,rule,7);
      line(a,v+21,right-94+row*21,v+21,rule,5);
      if(lit>0)alpha(lit,()=>{
        line(a,v,right-65,v,inside,7);line(a,v+21,right-94+row*21,v+21,mute,5);
        dot(right-36,v+6,12,tone);
        line(right-39,v+6,right-33,v+6,inside,3);
        if(lit>.94)marks.push(row);
      });
    }
    alpha(split*fade(0,.1,scan)*(1-fade(.9,1,scan)),()=>{
      const sy=mix(-106,102,scan);
      g.shadowColor=lane(laneIndex);g.shadowBlur=16*scale;
      line(left-15,sy,right+15,sy,lane(laneIndex),3);
      dot(right+15,sy,5,lane(laneIndex));
    });
    alpha((1-fork)*opening,()=>{
      const cy=66;
      dot(0,cy,31,inside);
      line(0,cy+14,0,cy-13,'#fff',4);
      for(const sign of [-1,1])line(0,cy-13,sign*11,cy-2,'#fff',4);
    });
    g.restore();
  }
  if(spread>0)alpha(fade(0,.27,fork)*(1-fade(.78,1,pair)),()=>page(1,spread));
  page(0,-spread);
}
