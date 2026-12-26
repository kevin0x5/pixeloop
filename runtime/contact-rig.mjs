// Event-driven hard discs on a plane. All bodies share linear drag so
// s(t) is a common free-flight clock. Collisions are roots, not samples.
export function contactRig({duration,bodies,bounds,drag=0,restitution=.93}={}){
  const fail=message=>{throw new TypeError('接触运动：'+message);};
  const number=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
  const ids=Object.keys(bodies??{}).sort();
  if(!number(duration,1e-6,180)||!number(drag,0,20)||!number(restitution,0,1)||
      !ids.length||ids.length>32||Array.isArray(bodies))fail('请提供时长、1–32 个物体和有效的阻力与回弹系数。');
  if(bounds!==undefined&&(!Array.isArray(bounds)||bounds.length!==4||
      !Array.from(bounds).every((n,i)=>number(n,i<2?-1e6:1e-4,1e6))))fail('边界应为 [左,上,宽,高]。');
  const state=ids.map(id=>{
    const {x,y,radius:r,mass=1,vx=0,vy=0,fixed=false,spin=0,angle=0,material,space}=bodies[id]??{};
    if(!/^[A-Za-z][A-Za-z0-9_-]{0,46}$/.test(id)||![x,y,vx,vy,spin,angle].every(v=>number(v,-1e6,1e6))||
        !number(r,.001,1e5)||!number(mass,.001,1e5)||typeof fixed!=='boolean'||fixed&&(vx||vy||spin)||
        [material,space].some(v=>v!==undefined&&(typeof v!=='string'||v.length>48)))fail('请核对 '+id+' 的位置、半径、质量和初速度。');
    if(bounds){
      const [l,t,w,h]=bounds;
      if(2*r>=Math.min(w,h)||x-r<l-1e-8||y-r<t-1e-8||x+r>l+w+1e-8||y+r>t+h+1e-8)
        fail(id+' 起始位置超出边界。');
    }
    return {id,x,y,r,vx,vy,spin,angle,travel:0,inv:fixed?0:1/mass,material,space};
  });
  const rails=[];
  if(bounds){
    const [x,y,w,h]=bounds;
    rails.push(['left',-1,0,-x],['right',1,0,x+w],['top',0,-1,-y],['bottom',0,1,y+h]);
  }
  const paths=[],events=[];
  const timeAt=s=>drag?-Math.log1p(-s*drag)/drag:s;
  const phase=t=>drag?-Math.expm1(-t*drag)/drag:t;
  const end=phase(duration);
  const dot=(a,x,y)=>a?a.vx*x+a.vy*y:0;
  const eps=1e-7;
  const approach=1e-8;
  let now=0;
  function record(){
    paths.push({s:now,points:state.map(({x,y,vx,vy,angle,travel})=>({x,y,vx,vy,angle,travel}))});
  }
  function next(){
    let soon=Infinity;
    for(const [i,a] of state.entries()){
      if(a.inv)for(const [,nx,ny,offset] of rails){
        const speed=dot(a,nx,ny);
        if(speed>approach)soon=Math.min(soon,Math.max(0,offset-a.x*nx-a.y*ny-a.r)/speed);
      }
      for(let j=i+1;j<state.length;j++){
        const b=state[j],x=b.x-a.x,y=b.y-a.y,r=a.r+b.r;
        const dx=a.vx-b.vx,dy=a.vy-b.vy;
        const projection=x*dx+y*dy;
        const distance=Math.hypot(x,y);
        if(distance<r-eps)fail(a.id+' 与 '+b.id+' 重叠。');
        if(projection<=approach*distance)continue;
        // Use the shorter root and reject tangencies. The cross product
        // keeps a small, distant object from disappearing into roundoff.
        const gap=Math.max(0,distance-r)*(distance+r);
        const disc=r*r*(dx*dx+dy*dy)-(x*dy-y*dx)**2;
        if(disc<=(approach*r)**2)continue;
        soon=Math.min(soon,gap/(projection+Math.sqrt(disc)));
      }
    }
    return soon;
  }
  function strike(){
    const set=[];
    function pair(a,b,nx,ny,edge){
      if(!a.inv&&!b?.inv)return;
      const speed=dot(a,nx,ny)-dot(b,nx,ny);
      const swap=b&&(!a.inv||b.inv&&-dot(b,nx,ny)>dot(a,nx,ny));
      set.push({a,b,nx,ny,edge,source:swap?b:a,receiver:swap?a:b,
        speed,goal:-Math.max(0,speed)*restitution,impulse:0});
    }
    for(const [i,a] of state.entries()){
      for(const [name,nx,ny,offset] of rails)if(offset-a.x*nx-a.y*ny-a.r<=eps)pair(a,null,nx,ny,name);
      for(let j=i+1;j<state.length;j++){
        const b=state[j],x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y);
        if(d<=a.r+b.r+eps)pair(a,b,x/d,y/d);
      }
    }
    // Solve one island of simultaneous contacts together. Recomputing
    // restitution at each pass would add energy and bias the first branch.
    let settled=false;
    for(let pass=0;pass<2048;pass++){
      let error=0;
      for(const contact of set){
        const {a,b,nx,ny,goal,impulse}=contact;
        const inv=a.inv+(b?.inv??0);
        const speed=dot(a,nx,ny)-dot(b,nx,ny);
        const delta=Math.max(-impulse,(speed-goal)/inv);
        error=Math.max(error,Math.abs(delta)*inv);
        contact.impulse+=delta;
        a.vx-=delta*nx*a.inv;a.vy-=delta*ny*a.inv;
        if(b){b.vx+=delta*nx*b.inv;b.vy+=delta*ny*b.inv;}
      }
      if(error<1e-10){settled=true;break;}
    }
    if(!settled)fail('同一时刻接触过多，请减小质量差或分开摆放。');
    const count=events.length,time=Math.min(duration,timeAt(now)),gain=Math.exp(-time*drag);
    for(const {a,b,nx,ny,edge,source,receiver,impulse,speed} of set){
      if(impulse*(a.inv+(b?.inv??0))<approach)continue;
      events.push(Object.freeze({subject:source.id,name:edge?'rail':'impact',time,
        ...(edge?{edge}:{other:receiver.id}),x:a.x+a.r*nx,y:a.y+a.r*ny,
        normalSpeed:Math.max(0,speed)*gain,impulse:impulse*gain,
        ...(source.material&&{material:source.material}),...(source.space&&{space:source.space})}));
    }
    if(count===events.length)fail('接触距离过小，无法稳定求解。');
    if(events.length>1024)fail('碰撞超过 1024 次，请缩短区间或减小速度。');
  }
  record();
  while(now<end){
    const dt=next();
    if(dt>end-now+1e-12)break;
    const advance=Math.min(dt,end-now);
    for(const a of state){
      a.x+=advance*a.vx;a.y+=advance*a.vy;
      a.travel+=advance*Math.hypot(a.vx,a.vy);
      a.angle+=advance*a.spin;
    }
    now+=advance;
    strike();record();
  }
  function at(t){
    if(!Number.isFinite(t))fail('请提供有限的播放时间。');
    const time=Math.max(0,Math.min(duration,t)),s=phase(time);
    let lo=0,hi=paths.length;
    while(lo+1<hi){
      const m=(lo+hi)>>1;
      if(paths[m].s<=s+1e-12)lo=m;else hi=m;
    }
    const {points,s:start}=paths[lo],dt=Math.max(0,s-start),gain=Math.exp(-drag*time);
    const world={};
    for(const [i,a] of state.entries()){
      const b=points[i];
      world[a.id]={x:b.x+b.vx*dt,y:b.y+b.vy*dt,z:0,radius:a.r,angle:b.angle+a.spin*dt,
        vx:b.vx*gain,vy:b.vy*gain,travel:b.travel+Math.hypot(b.vx,b.vy)*dt};
    }
    return world;
  }
  return Object.freeze({duration,at,events:Object.freeze(events)});
}

// Map the output clock to physical time. Use one strictly ordered knot per
// frame, choosing the strongest contact when the shutter cannot resolve two.
// Audio retains all identities and is grouped separately at mix time.
export function contactClock(events,from,to,span,lastFrame=span){
  if(![from,to,span,lastFrame].every(Number.isFinite)||span<=0||to<=from||lastFrame<0||lastFrame>span)
    throw new TypeError('接触时间区间无效。');
  const scale=span/(to-from),keys=new Map();
  for(const e of events){
    if(!(e.time>=from&&e.time<=to))continue;
    const k=Math.min(lastFrame,Math.round((e.time-from)*scale));
    if(!lastFrame||k===span||k===0&&lastFrame===span)continue;
    const current=keys.get(k);
    if(!current||e.impulse>current.impulse||e.impulse===current.impulse&&e.time<current.time)keys.set(k,e);
  }
  if(!keys.size)return t=>t;
  const knots=[...keys].sort(([a],[b])=>a-b).map(([frame,e])=>[frame,e.time]);
  if(!keys.has(0))knots.unshift([0,from]);
  knots.push([span,to]);
  return t=>{
    const f=(t-from)*scale;
    if(f<=0)return knots[0][1];
    if(f>=span)return to;
    let lo=0,hi=knots.length-1;
    while(hi-lo>1){
      const k=(lo+hi)>>1;
      if(knots[k][0]>f)hi=k;else lo=k;
    }
    const [a,x]=knots[lo],[b,y]=knots[hi];
    if(f-a<1e-8)return x;
    if(b-f<1e-8)return y;
    return x+(y-x)*(f-a)/(b-a);
  };
}
