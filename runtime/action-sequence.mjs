// One continuous take on the film clock. Compute the camera path once, before
// any draws. A seek, a reverse scrub and a parallel frame render agree.
export function actionSequence({width,height,rig,beats,take='follow',fps=30}={}){
  const {duration}=rig??{};
  if(![width,height,duration].every(n=>Number.isFinite(n)&&n>0)||duration>180||
     typeof rig?.at!=='function'||!Number.isInteger(fps)||fps<1||fps>120||!['master','follow','orbit'].includes(take))
    throw new TypeError('请提供画幅、完整运动轨迹和拍摄机位。');
  if(!Array.isArray(beats)||!beats.length||beats.length>60)
    throw new TypeError('请使用已审分镜中的动作轨迹，或为单镜头指定 subject。');
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const mix=(a,b,u)=>a+(b-a)*u;
  const valid=id=>typeof id==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,46}$/.test(id);
  const cuts=beats.map(({from,to,contactAt,actionAt,impact,subject,partner,scale='medium',exitEdge,restFrom,restUntil},i)=>{
    if(contactAt!==undefined)impact=contactAt;
    if(impact===undefined)impact=actionAt;
    if(actionAt===undefined)actionAt=impact;
    if(![from,to,impact].every(Number.isFinite)||from<0||from>impact||impact>=to||to>duration+1e-8||
       !Number.isFinite(actionAt)||actionAt<from||actionAt>=to||contactAt!==undefined&&!partner||
       i&&from<beats[i-1].to||!valid(subject)||partner!==undefined&&(!valid(partner)||partner===subject)||
       !['wide','medium','detail'].includes(scale)||exitEdge!==undefined&&!['left','right','top','bottom'].includes(exitEdge))
      throw new TypeError('请核对第 '+(i+1)+' 段跟拍的时间和主体。');
    const holdAt=Math.max(impact,actionAt);
    if((restFrom!==undefined||restUntil!==undefined)&&
      (exitEdge||![restFrom,restUntil].every(Number.isFinite)||restFrom<holdAt||restFrom>=restUntil||restUntil>to))
      throw new TypeError('阅读停留须安排在关键动作之后，且不能与主动出画重叠。');
    return {from,to,impact,actionAt,holdAt,subject,partner,scale,exitEdge,restFrom,restUntil};
  });
  const halfX=width/2,halfY=height/2,D=Math.max(width,height)*1.7;
  const master={x:halfX,y:halfY,z:0,yaw:0,zoom:1};
  const cutAt=t=>cuts.find(c=>c.from<=t&&(t<c.to||t===duration&&c.to===duration));
  function extents(p){
    const w=p.halfWidth??p.radius,h=p.halfHeight??p.radius;
    if(![p.x,p.y,p.z??0,w,h].every(Number.isFinite)||w<=0||h<=0)
      throw new TypeError('请为跟拍对象提供坐标和有效半径或半宽、半高。');
    return {w,h};
  }
  function projector({x,y,z,yaw,zoom}){
    const co=Math.cos(yaw),si=Math.sin(yaw);
    return p=>{
      const dx=p.x-x,dz=(p.z??0)-z;
      const depth=dz*co-dx*si;
      if(depth>=D*.95)throw new RangeError('物体过于靠近镜头。');
      const scale=zoom*D/(D-depth);
      return {x:halfX+(dx*co+dz*si)*scale,y:halfY+(p.y-y)*scale,scale,depth};
    };
  }
  function subjects(c,world,t){
    if(!c)return [];
    // Leave the thrower behind after release. Bring the receiver in as the
    // subject approaches. The lens path smooths this change ahead of time.
    const together=c.impact===c.actionAt||(c.impact<c.actionAt?t<=c.impact+.16:t>=c.impact-.16);
    return [c.subject,together&&c.partner].filter(id=>id&&Object.hasOwn(world,id)).map(id=>world[id]);
  }
  function target(c,points,t){
    if(!points.length)return master;
    const p=points[0],q=points[1]??p;
    const [weight,zoom]=c.scale==='detail'?[.84,1.92]:c.scale==='medium'?[.68,1.52]:[.18,1.1];
    const center=axis=>((p[axis]??0)+(q[axis]??0))/2;
    const u=clamp(t/duration,0,1);
    return {x:mix(halfX,center('x'),weight),y:mix(halfY,center('y'),weight),z:center('z')*weight,
      yaw:take==='orbit'?.8*u*u*(3-2*u)-.65:0,zoom};
  }
  // For contacts, time comes gently to rest at the impact. Only the camera
  // stops. If the subject leaves later, follow to the last key pose first.
  function clock(t,c){
    if(!c)return t;
    // Ease only the camera to rest. Dialogue, secondary animation and
    // the subject's trajectory keep their original clock.
    if(c.restFrom!==undefined&&t<c.restUntil){
      if(t>=c.restFrom)return c.restFrom;
      const lead=Math.min(.24,(c.restFrom-c.holdAt)*.5);
      if(lead>0&&t>c.restFrom-lead){
        const u=(c.restFrom-t)/lead;
        t=c.restFrom-lead*u*u*(2-u);
      }
    }
    if(!c.partner&&!c.exitEdge)return t;
    if(c.exitEdge)t=Math.min(t,c.holdAt);
    const span=t<c.impact?c.impact-c.from:(c.restFrom??c.to)-c.impact;
    const d=Math.abs(t-c.impact),hold=Math.min(.09,span*.23),spanEnd=Math.min(.32,span*.8);
    if(d<=hold)return c.impact;
    if(d>=spanEnd)return t;
    const u=(d-hold)/(spanEnd-hold);
    return c.impact+Math.sign(t-c.impact)*u*u*((2-u)*spanEnd+(1-u)*hold);
  }
  // Include every output frame, even at high frame rates. Low frame rates
  // still need intermediate samples for motion blur and sub-frame scrubbing.
  const rate=fps*Math.ceil(48/fps),n=Math.max(1,Math.ceil(duration*rate-1e-8)),step=duration/n;
  let path=[];
  function fit(pose,points){
    if(!points.length)return pose.zoom;
    const project=projector({...pose,zoom:1});
    let limit=pose.zoom;
    for(const p of points){
      const {w,h}=extents(p),{x,y,scale}=project(p);
      limit=Math.min(limit,halfX*.9/(Math.abs(x-halfX)+w*scale),halfY*.9/(Math.abs(y-halfY)+h*scale));
    }
    return limit;
  }
  if(take!=='master'){
    const taps=Math.min(n,Math.ceil(.55/step));
    const weights=Array.from({length:taps*2+1},(_,k)=>1+Math.cos(Math.PI*(k-taps)/taps));
    const total=weights.reduce((a,b)=>a+b,0);
    const targets=[],limits=[],solo=[];
    for(let i=0;i<=n;i++){
      const t=i===n?duration:i*step,c=cutAt(t),world=rig.at(t);
      const points=subjects(c,world,t);
      targets.push(target(c,points,t));
      // Reserve space in front of the moving subject. A change of partner,
      // framing or shot must never look like a burst of subject velocity.
      solo.push(points.length===1&&points[0]===world[c.subject]&&!c.exitEdge&&c.scale!=='wide'
        ? {cut:c,x:points[0].x,y:points[0].y} : null);
      // Include the recipient before a handoff. Otherwise its appearance
      // could require a one-frame change of lens at the boundary.
      const protect=cuts.filter(b=>b.from-.12<=t&&t<=b.to+.12&&(!b.exitEdge||t<=b.holdAt));
      limits.push(protect.flatMap(b=>[
        ...subjects(b,world,t),...(rig.partners?.(b.subject,t)??[]).map(id=>world[id]),
      ]));
    }
    const reach=Math.max(1,Math.round(.14/step));
    for(let i=reach;i+reach<=n;i++){
      const p=solo[i],a=solo[i-reach],b=solo[i+reach];
      if(!p||a?.cut!==p.cut||b?.cut!==p.cut)continue;
      const dx=b.x-p.x,dy=b.y-p.y;
      if(dx*(p.x-a.x)+dy*(p.y-a.y)<=0)continue;
      const pose=targets[i];
      const space=Math.min(1,.075*Math.min(width,height)/(pose.zoom*Math.hypot(dx,dy)));
      pose.x+=dx*space;
      pose.y+=dy*space;
    }
    for(let i=0;i<=n;i++){
      const pose={x:0,y:0,z:0,yaw:0,zoom:0};
      for(let j=0;j<weights.length;j++){
        const p=targets[clamp(i+j-taps,0,n)],weight=weights[j]/total;
        for(const k of ['x','y','z','yaw','zoom'])pose[k]+=p[k]*weight;
      }
      path.push(pose);
    }
    // Apply the hold before fitting each frame. A fast prop keeps moving
    // while the camera rests, so the whole hold must share the widest lens.
    const retimed=[];
    let lastClock,departure;
    for(let i=0;i<=n;i++){
      const t=i===n?duration:i*step,c=cutAt(t),s=clock(t,c);
      let pose=lastClock===s?retimed[i-1]:poseAt(s);
      if(departure&&t>=departure.to){
        const until=Math.min(departure.to+.48,c&&c!==departure.held?c.impact-.1:Infinity);
        if(t<until){
          const u=(t-departure.to)/(until-departure.to);
          pose=blend(departure.pose,pose,u*u*(3-2*u));
        }else departure=null;
      }
      if(c?.exitEdge&&t>=c.holdAt)departure={pose,to:c.to};
      if(c?.restFrom!==undefined&&t>=c.restFrom&&t<c.restUntil)
        departure={pose,to:c.restUntil,held:c};
      pose.zoom=fit(pose,limits[i]);
      retimed.push(pose);
      lastClock=s;
    }
    path=retimed;
    // Anticipate a wide framing before the subjects separate. Bound zoom in
    // both directions so a close-up also recovers gradually after a catch.
    const growth=Math.exp(.8*step);
    for(let i=1;i<=n;i++)path[i].zoom=Math.min(path[i].zoom,path[i-1].zoom*growth);
    for(let i=n-1;i>=0;i--)path[i].zoom=Math.min(path[i].zoom,path[i+1].zoom*growth);
  }
  function blend(a,b,u){
    return {x:mix(a.x,b.x,u),y:mix(a.y,b.y,u),z:mix(a.z,b.z,u),yaw:mix(a.yaw,b.yaw,u),zoom:mix(a.zoom,b.zoom,u)};
  }
  function poseAt(t){
    if(take==='master')return master;
    const index=clamp(t/step,0,n),i=Math.floor(index);
    const a=path[i],b=path[Math.min(i+1,n)],u=index-i;
    return blend(a,b,u);
  }
  function at(time){
    if(!Number.isFinite(time))throw new TypeError('请提供有限的播放时间。');
    const t=clamp(time,0,duration),pose=poseAt(t),world=rig.at(t);
    const project=projector(pose);
    const bounds=Object.fromEntries(Object.entries(world).map(([id,p])=>{
      const {w,h}=extents(p),{x,y,scale}=project(p);
      return [id,[x-w*scale,y-h*scale,2*w*scale,2*h*scale]];
    }));
    return {world,project,bounds,zoom:pose.zoom,yaw:pose.yaw,cx:pose.x,cy:pose.y};
  }
  return Object.freeze({at});
}
