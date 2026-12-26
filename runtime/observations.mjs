// Evaluate every subject at the same physical times. Return fresh positions
// on every seek, including replay, with no dependence on playback history.
export function observationTrack(now,{from,to,paths,steps=5,axis,seconds=1}){
  if(![now,from,to,seconds].every(Number.isFinite)||to<=from||seconds<=0||
    !Number.isInteger(steps)||steps<1||steps>24||!Array.isArray(paths)||!paths.length||
    paths.length>6||!paths.every(f=>typeof f==='function')||![undefined,'x','y'].includes(axis))
    throw new Error('请提供有效时间段、1–6 条轨迹和 1–24 个等时间隔。');
  function pose(u){
    const points=paths.map(f=>{
      const xy=f(u*seconds);
      if(!Array.isArray(xy)||xy.length!==2||!xy.every(Number.isFinite))
        throw new Error('轨迹应返回一对有限坐标。');
      return [xy[0],xy[1]];
    });
    const k=axis==='x'?0:1;
    const aligned=!!axis&&points.length>1&&points.every(p=>Math.abs(points[0][k]-p[k])<1e-6);
    return {elapsed:u*seconds,points,aligned};
  }
  const u=Math.max(0,Math.min(1,(now-from)/(to-from)));
  const history=[];
  for(let i=0;i<steps&&i/steps<u-1e-8;i++)history.push(pose(i/steps));
  return {...pose(u),history,progress:u,slowdown:(to-from)/seconds};
}

// Interpolate between a full photograph and a verified region. Source
// coordinates stay in original pixels, so labels follow the image exactly.
export function photoView(time,{size,box,from,to,focus,zoom=2}){
  const valid=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite)&&v.slice(-2).every(s=>s>0);
  if(!valid(size,2)||!valid(box,4)||![time,from,to,zoom].every(Number.isFinite)||from>=to||zoom<1||zoom>4)
    throw new TypeError('请给出图片尺寸、取景框和有效的起止秒数。');
  const [w,h]=size,[x,y,bw,bh]=box;
  const regions=focus==null?[]:Array.isArray(focus[0])?focus:[focus];
  if(regions.length>32||!regions.every(r=>valid(r,4)&&r[0]>=0&&r[1]>=0&&r[0]+r[2]<=w&&r[1]+r[3]<=h))
    throw new TypeError('请在原图范围内指定需要看清的细节和参照物。');
  const fit=Math.min(bw/w,bh/h);
  const range=i=>regions.length?[Math.min(...regions.map(r=>r[i])),Math.max(...regions.map(r=>r[i]+r[i+2]))]:[0,size[i]];
  const [left,right]=range(0),[top,bottom]=range(1);
  const limit=Math.max(fit,Math.min(zoom*fit,.88*bw/(right-left),.88*bh/(bottom-top)));
  const clamp=t=>Math.min(1,Math.max(0,t));
  const active=time>=from&&time<to;
  const span=to-from;
  const ramp=Math.min(.85,span*.21);
  const u=span<1.6?0:clamp(Math.min((time-from-span*.1)/ramp,(to-time-span*.12)/ramp));
  const progress=u*u*(3-2*u);
  const scale=fit+(limit-fit)*progress;
  function offset(full,space,center){
    const room=space-full*limit;
    const stop=room>=0?room/2:Math.min(0,Math.max(room,space/2-center*limit));
    return (space-full*fit)/2*(1-progress)+stop*progress;
  }
  const dx=x+offset(w,bw,(left+right)/2),dy=y+offset(h,bh,(top+bottom)/2);
  const point=(a,b)=>[dx+scale*a,dy+scale*b];
  const rect=([a,b,r,s])=>[...point(a,b),r*scale,s*scale];
  return {active,progress,point,rect,draw(ctx,image){
    if(!active)return;
    ctx.save();
    try{
      ctx.beginPath();ctx.rect(...box);ctx.clip();
      ctx.drawImage(image,dx,dy,w*scale,h*scale);
    }finally{ctx.restore();}
  }};
}
