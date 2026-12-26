// Both functions also run inside a seekable composition. Keep them free of
// module state. Geometry is in drawing units, film times in seconds.
export function propagation(links,{from=0,rate=1}={}){
  const finite=Number.isFinite;
  const positive=x=>finite(x)&&x>0;
  const point=p=>Array.isArray(p)&&p.length===2&&p.every(finite);
  if(!Array.isArray(links)||!links.length||links.length>256||!finite(from)||!positive(rate))
    throw new TypeError('请提供 1–256 个步骤、开始时间和正播放速率。');
  const steps=new Map();
  const events=Object.create(null);
  for(const link of links){
    const {id,path,seconds,speed,after=[],delay=0}=link??{};
    if(typeof id!=='string'||!id.trim()||steps.has(id)||!Array.isArray(after)||!finite(delay)||delay<0)
      throw new TypeError('每个步骤需要唯一名称、前置步骤数组和非负延迟。');
    if(path!==undefined&&(!Array.isArray(path)||path.length<2||path.length>4096||!path.every(point)))
      throw new TypeError('路径至少需要两个有效坐标点。');
    const points=[],lengths=[];
    let distance=0;
    for(const [x,y] of path??[]){
      const prev=points.at(-1);
      const length=prev?Math.hypot(x-prev[0],y-prev[1]):0;
      if(prev&&length===0)continue;
      distance+=length;
      points.push([x,y]);
      lengths.push(distance);
    }
    if((path&&!positive(distance))||(speed!==undefined?(!positive(speed)||!path||seconds!==undefined):!positive(seconds)))
      throw new TypeError('请给定传播用时，或提供非零路径和速度。');
    const duration=seconds??distance/speed;
    steps.set(id,{points,lengths,distance,duration,delay,after:[...new Set(after)]});
  }

  const pending=new Set();
  function schedule(id){
    if(!steps.has(id))throw new TypeError('找不到前置步骤。');
    if(events[id])return events[id];
    if(pending.has(id))throw new TypeError('请检查前置步骤是否存在，循环过程需要按轮次展开。');
    pending.add(id);
    const {duration,distance,after,delay}=steps.get(id);
    let start=from;
    for(const parent of after)start=Math.max(start,schedule(parent).end);
    start+=delay/rate;
    const end=start+duration/rate;
    if(!finite(start)||!finite(end)||end<=start)throw new RangeError('步骤持续时间超出范围。');
    pending.delete(id);
    return events[id]=Object.freeze({start,end,distance,seconds:duration});
  }
  for(const id of steps.keys())schedule(id);
  Object.freeze(events);

  function at(t){
    if(!finite(t))throw new TypeError('请传入影片秒数。');
    const frame=Object.create(null);
    for(const [id,{points,lengths,distance}] of steps){
      const {start,end}=events[id];
      const progress=Math.max(0,Math.min(1,(t-start)/(end-start)));
      const travelled=distance*progress;
      const value=frame[id]={started:t>=start,arrived:t>=end,progress,travelled};
      if(!points.length)continue;
      let i=1;
      while(i<points.length-1&&lengths[i]<travelled)i++;
      const u=(travelled-lengths[i-1])/(lengths[i]-lengths[i-1]);
      value.point=points[i-1].map((x,k)=>x+(points[i][k]-x)*u);
      value.trail=t<start?[]:points.slice(0,i).map(p=>p.slice());
      if(progress>0)value.trail.push(value.point.slice());
    }
    return frame;
  }
  return {events,at};
}

export function illustration(ctx,{theme='dusk',seed=7}={}){
  const schemes={
    dusk:['#060e23','#213966','#ed9566','#10182c','#f8eddb','#ffc07d','#8fe9ff'],
    paper:['#f3ead3','#ede1c7','#f6e2b4','#cbbf9f','#24302e','#b23a26','#145764'],
    studio:['#111314','#323c42','#738486','#1d292d','#faf9ee','#fee787','#89ecbf']
  };
  const colors=Object.hasOwn(schemes,theme)?schemes[theme]:theme;
  if(!Array.isArray(colors)||colors.length!==7||!colors.every(c=>/^#[\da-f]{6}$/iu.test(c))||!Number.isInteger(seed))
    throw new TypeError('可用 dusk、paper、studio 或七个六位十六进制色值和整数种子。');
  const [sky,middle,horizon,base,ink,light,accent]=colors;
  function wash(x,y,w,h){
    const fill=ctx.createLinearGradient(x,y,x,y+h);
    fill.addColorStop(0,sky);fill.addColorStop(.39,middle);
    fill.addColorStop(.72,horizon);fill.addColorStop(1,base);
    ctx.save();ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);ctx.restore();
  }
  function halo(x,y,rx,ry,color=light,alpha=.55){
    if(!(rx>0&&ry>0&&alpha>0))return;
    ctx.save();
    try{
      ctx.translate(x,y);ctx.scale(rx,ry);
      const g=ctx.createRadialGradient(0,0,0,0,0,1);
      g.addColorStop(0,color);
      g.addColorStop(1,'transparent');
      ctx.globalAlpha*=Math.min(1,alpha);
      ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);
    }finally{ctx.restore();}
  }
  // Draw several nested strokes instead of a shadow blur. The silhouette
  // scales with the restored camera and remains crisp on a phone.
  function trace(points,color=accent,width=3,glow=.62){
    if(!points?.length||points.length<2||width<=0)return;
    const path=new Path2D();
    for(const [x,y] of points)path.lineTo(x,y);
    ctx.save();
    const opacity=ctx.globalAlpha;
    ctx.lineCap=ctx.lineJoin='round';ctx.strokeStyle=color;
    if(glow>0)for(const [scale,a] of [[9,.07],[4,.17],[1.9,.35]]){
      ctx.globalAlpha=opacity*a*Math.min(1,glow);
      ctx.lineWidth=width*scale;ctx.stroke(path);
    }
    ctx.lineWidth=width;ctx.globalAlpha=opacity;ctx.stroke(path);ctx.restore();
  }
  // A bounded, deterministic tile, independent of the playback position.
  // Repeated seeks and out-of-order rendering produce the same surface.
  function grain(x,y,w,h,alpha=.09){
    if(!(alpha>0))return;
    const cache=illustration.tiles??=new WeakMap();
    let tile=cache.get(ctx);
    if(tile?.seed!==seed){
      const size=173;
      const canvas=ctx.canvas.ownerDocument?.createElement('canvas')??new OffscreenCanvas(size,size);
      canvas.width=canvas.height=size;
      const c=canvas.getContext('2d'),image=c.createImageData(size,size);
      let state=seed>>>0;
      for(let i=0;i<image.data.length;i+=4){
        state=(Math.imul(1664525,state)+1013904223)>>>0;
        image.data[i]=image.data[i+1]=image.data[i+2]=state>>>24;
        image.data[i+3]=255;
      }
      c.putImageData(image,0,0);
      tile={seed,pattern:ctx.createPattern(canvas,'repeat')};
      cache.set(ctx,tile);
    }
    ctx.save();ctx.globalAlpha*=Math.min(1,alpha);
    ctx.globalCompositeOperation='soft-light';
    ctx.fillStyle=tile.pattern;ctx.fillRect(x,y,w,h);
    ctx.restore();
  }
  // Place the most important labels first. Reserve every anchor, even
  // when the name is revealed later. Coordinates follow the scene camera.
  function callouts(items,{box,avoid=[],gap=18}={}){
    const rect=b=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[2]>0&&b[3]>0;
    if(!rect(box)||!Array.isArray(items)||items.length>64||!Array.isArray(avoid)||!avoid.every(rect)||
        !Number.isFinite(gap)||gap<=0)throw new TypeError('请提供安全区域、避让框和正间距。');
    const [left,top,width,height]=box;
    const right=left+width,bottom=top+height;
    // When the actual canvas font is available, reserve its ink as well
    // as the line box. This also works with mixed CJK and Latin units.
    const labels=items.map(item=>{
      if(item.size!==undefined||!item.text||typeof item.text!=='string'||!ctx.measureText)return item;
      const metrics=item.text.split('\n').map(line=>ctx.measureText(line));
      const width=Math.max(...metrics.map(m=>Math.max(m.width,(m.actualBoundingBoxLeft+m.actualBoundingBoxRight)||0)));
      const em=Number(ctx.font?.match(/([\d.]+)px/u)?.[1])||0;
      const lineHeight=Math.max(em*1.25,...metrics.map(m=>(m.fontBoundingBoxAscent+m.fontBoundingBoxDescent)||
        (m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)||0));
      return {...item,size:[Math.ceil(width+em*.15),Math.ceil(lineHeight*metrics.length)]};
    });
    const marks=labels.map(({at,size})=>{
      if(!Array.isArray(at)||at.length!==2||!Array.isArray(size)||size.length!==2||!rect([...at,...size]))
        throw new TypeError('请提供标注点和预计字框宽高。');
      return [at[0]-gap/2,at[1]-gap/2,gap,gap];
    });
    const occupied=[...avoid,...marks],leaders=[];
    const directions={left:[-1,0],right:[1,0],above:[0,-1],below:[0,1]};
    const hits=([x,y,w,h],[a,b,c,d])=>x<a+c&&a<x+w&&y<b+d&&b<y+h;
    // Segment clipped against the two slabs of a rectangle.
    function crosses([[x,y],[u,v]],[a,b,c,d]){
      let lo=0,hi=1;
      for(const [value,step,min,max] of [[x,u-x,a,a+c],[y,v-y,b,b+d]]){
        if(!step){if(value<min||value>max)return false;continue;}
        const p=(min-value)/step,q=(max-value)/step;
        lo=Math.max(lo,Math.min(p,q));hi=Math.min(hi,Math.max(p,q));
        if(lo>hi)return false;
      }
      return true;
    }
    return labels.map(({at:[x,y],size:[w,h],side='right'},i)=>{
      if(x<left||x>right||y<top||y>bottom)return null;
      for(const distance of [gap*1.5,gap*3,gap*5]){
        for(const key of new Set([side,...Object.keys(directions)])){
          if(!Object.hasOwn(directions,key))continue;
          const [dx,dy]=directions[key];
          // At an edge slide the box along the perpendicular axis. Keep
          // the straight leader pointing to a point within the label edge.
          const cx=dx?x+dx*(distance+w/2):Math.max(left+w/2,Math.min(right-w/2,x));
          const cy=dy?y+dy*(distance+h/2):Math.max(top+h/2,Math.min(bottom-h/2,y));
          const area=[cx-w/2,cy-h/2,w,h];
          if(area[0]<left||area[1]<top||area[0]+w>right||area[1]+h>bottom)continue;
          const margin=gap/4;
          const padded=[area[0]-margin,area[1]-margin,w+2*margin,h+2*margin];
          if(occupied.some(b=>hits(padded,b))||leaders.some(l=>crosses(l,padded)))continue;
          const leader=[[x,y],[x+dx*(distance-margin),y+dy*(distance-margin)]];
          if(occupied.some(b=>b!==marks[i]&&crosses(leader,b)))continue;
          // Leaders are horizontal/vertical. Reserve a narrow corridor so
          // a later callout cannot cross or run on top of a previous one.
          const [[a,b],[u,v]]=leader;
          const lane=[Math.min(a,u)-margin,Math.min(b,v)-margin,Math.abs(u-a)+2*margin,Math.abs(v-b)+2*margin];
          if(leaders.some(l=>crosses(l,lane)))continue;
          occupied.push(padded);leaders.push(leader);
          return {x:cx,y:cy,box:area,leader};
        }
      }
      return null;
    });
  }
  // Magnify an already painted feature while retaining the original
  // reference. Placement uses the full swept region, never the current
  // silhouette, so a moving part cannot make the view jump across a cut.
  function inset(source,{avoid=[],progress=1,magnification=3,caption=true}={}){
    const {width:W,height:H}=ctx.canvas;
    const valid=r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)&&r[2]>0&&r[3]>0;
    if(!valid(source)||!Array.isArray(avoid)||!avoid.every(valid)||
       !Number.isFinite(progress)||!Number.isFinite(magnification)||magnification<=1)
      throw new TypeError('请用画布坐标指定细节范围和需要避开的区域。');
    const [x,y,w,h]=source;
    if(x<0||y<0||x+w>W||y+h>H)return null;
    const edge=Math.min(W,H),gap=edge*.035;
    const top=H*.1,bottom=H*(caption ? .75:.91),left=W*.075,right=W-left;
    const maxZoom=Math.min(5,magnification,W*(H>W ? .64:.38)/w,H*(H>W ? .28:.52)/h);
    if(maxZoom<1.35)return null;
    const cx=x+w/2,cy=y+h/2;
    const occupied=[source,...avoid].map(([i,j,k,l])=>[i-gap,j-gap,i+k+gap,j+l+gap])
      .filter(([i,j,r,d])=>r>left&&i<right&&d>top&&j<bottom).sort((p,q)=>p[1]-q[1]);
    // A free rectangle can slide sideways up to a boundary. At each such
    // position sweep the occupied vertical intervals for the nearest gap.
    function place(z){
      const a=w*z,b=h*z;
      const xs=new Set([left,right-a,cx-a/2]);
      for(const [l,,r] of occupied){xs.add(l-a);xs.add(r);}
      let best=Infinity,result=null;
      for(const X of xs){
        if(X<left||X+a>right+1e-7)continue;
        let y0=top;
        function fit(y1){
          if(y1-y0<b-1e-7)return;
          const Y=Math.max(y0,Math.min(y1-b,cy-b/2));
          const distance=Math.hypot(X+a/2-cx,Y+b/2-cy);
          if(distance<best){best=distance;result=[X,Y,a,b];}
        }
        for(const [l,t,r,d] of occupied){
          if(X+a<=l+1e-7||X>=r-1e-7)continue;
          fit(t);
          y0=Math.max(y0,d);
          if(y0+b>bottom+1e-7)break;
        }
        fit(bottom);
      }
      return result;
    }
    let zoom=maxZoom,box=place(zoom);
    if(!box){
      zoom=1.35;
      box=place(zoom);
      if(!box)return null;
      let hi=maxZoom;
      for(let i=0;i<8;i++){
        const mid=(zoom+hi)/2,trial=place(mid);
        if(trial){zoom=mid;box=trial;}else hi=mid;
      }
    }
    const [X,Y,a,b]=box;
    const t=Math.min(1,Math.max(0,progress)),alpha=t*t*(3-2*t);
    if(alpha>0){
      const outer=new Path2D(),inner=new Path2D();
      outer.roundRect(X,Y,a,b,Math.min(gap*.64,a/8,b/8));
      inner.roundRect(x,y,w,h,Math.min(gap*.32,w/8,h/8));
      ctx.save();
      try{
        ctx.resetTransform();
        ctx.globalAlpha*=alpha;
        ctx.globalCompositeOperation='source-over';
        ctx.filter='none';
        ctx.shadowColor='rgba(5,10,20,.28)';
        ctx.shadowBlur=gap*.8;ctx.shadowOffsetY=gap*.26;ctx.shadowOffsetX=0;
        ctx.fillStyle=base;ctx.fill(outer);
        ctx.shadowColor='transparent';
        ctx.save();
        try{
          ctx.clip(outer);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
          ctx.drawImage(ctx.canvas,x,y,w,h,X,Y,a,b);
        }finally{ctx.restore();}
        ctx.lineWidth=Math.max(1,edge*.0035);ctx.strokeStyle=accent;
        ctx.stroke(inner);ctx.stroke(outer);
      }finally{ctx.restore();}
    }
    return {box,zoom};
  }
  return {sky,middle,horizon,base,ink,light,accent,wash,halo,trace,grain,callouts,inset};
}
