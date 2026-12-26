// Independent of playback order and output frame rate. Coordinates use a
// downward y axis. Positive angles turn clockwise on the screen.
export function rigidRig({duration,bodies,gravity=9.81,friction=.58,rolling=.018,
  restitution=.18,impactSpeed,rate=240}={}){
  const fail=why=>{throw new TypeError('刚体运动：'+why);};
  const valid=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
  const idList=Object.keys(bodies??{}).sort();
  const [gx,gy]=Array.isArray(gravity)?gravity:[0,gravity];
  const unit=v=>valid(v,0,1);
  if(!valid(duration,.001,30)||!Number.isInteger(rate)||!valid(rate,120,480)||
     !valid(gx,-1e5,1e5)||!valid(gy,-1e5,1e5)||Array.isArray(gravity)&&gravity.length!==2||
     !idList.length||idList.length>24||Array.isArray(bodies)||
     !unit(friction)||!unit(restitution)||!unit(rolling)||
     impactSpeed!==undefined&&!valid(impactSpeed,0,1e6))fail('请核对重力、时长、材质和物体数量。');
  const norm=Math.hypot,abs=Math.abs,clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const axes=a=>{
    a.c=Math.cos(a.angle);a.s=Math.sin(a.angle);
    a.ex=a.r||abs(a.c)*a.w+abs(a.s)*a.h;
    a.ey=a.r||abs(a.s)*a.w+abs(a.c)*a.h;
    return a;
  };
  const world=idList.map(id=>{
    const {x,y,radius:r,width,height,angle=0,spin=0,vx=0,vy=0,mass=1,fixed=false,
      friction:mu=friction,rolling:rr=rolling,restitution:e=restitution,material,space}=bodies[id]??{};
    if(!/^[a-zA-Z][a-zA-Z0-9_-]{0,46}$/.test(id)||![x,y,angle,spin,vx,vy].every(n=>valid(n,-1e6,1e6))||
       typeof fixed!=='boolean'||fixed&&(spin||vx||vy)||!valid(mass,.001,1e5)||![mu,rr,e].every(unit)||
       [material,space].some(s=>s!==undefined&&(typeof s!=='string'||s.length>48))||
       (r!==undefined?(!valid(r,.001,1e5)||width!==undefined||height!==undefined):
         !valid(width,.002,2e5)||!valid(height,.002,2e5)))fail('物体 '+id+' 需要圆半径或矩形宽高以及有效的初始状态。');
    const w=r||width/2,h=r||height/2,im=fixed?0:1/mass;
    return axes({id,x,y,r,w,h,vx,vy,angle,spin,mu,rr,e,material,space,travel:0,
      reach:r||norm(w,h),im,ii:im/(r?r*r*.5:(w*w+h*h)/3)});
  });
  if(world.every(a=>!a.im))fail('至少需要一个可动物体。');
  const size=Math.min(...world.map(a=>Math.min(a.w,a.h)));
  const eps=size*1e-5,g=norm(gx,gy),quiet=Math.max(1e-6,2*g/rate);
  const threshold=impactSpeed??Math.max(quiet,.10*Math.sqrt(size*g));
  const pairs=[];
  for(let i=0;i<world.length;i++)for(let j=i+1;j<world.length;j++){
    let a=world[i],b=world[j];
    if(!a.im&&!b.im)continue;
    if(!a.r&&b.r)[a,b]=[b,a];
    pairs.push({a,b});
  }

  // Separating faces of two oriented boxes. Clip the opposing edge against
  // both ends of the reference face so a resting flat side has two supports.
  function boxes(a,b,tol){
    let gap=-Infinity,ref,inc,nx,ny,extent,side;
    for(const u of [a,b]){
      const v=u===a?b:a,dx=v.x-u.x,dy=v.y-u.y;
      for(let i=0;i<2;i++){
        const x=i?-u.s:u.c,y=i?u.c:u.s,d=dx*x+dy*y;
        const half=i?u.h:u.w;
        const sep=abs(d)-half-v.w*abs(x*v.c+y*v.s)-v.h*abs(y*v.c-x*v.s);
        if(sep>tol)return;
        if(sep<=gap+eps*.02)continue;
        gap=sep;ref=u;inc=v;nx=d<0?-x:x;ny=d<0?-y:y;extent=half;side=i?u.w:u.h;
      }
    }
    const tx=-ny,ty=nx;
    const u=inc.c*nx+inc.s*ny,v=inc.c*ny-inc.s*nx;
    const along=abs(u)>abs(v),sign=(along?u:v)>0?1:-1;
    const dx=along?inc.c:-inc.s,dy=along?inc.s:inc.c;
    const width=along?inc.h:inc.w,depth=along?inc.w:inc.h;
    const x=inc.x-sign*depth*dx,y=inc.y-sign*depth*dy;
    const offset=(x-ref.x)*tx+(y-ref.y)*ty;
    const k=dx*nx+dy*ny;
    const lo=(-side-offset)/k,hi=(side-offset)/k;
    const l=Math.max(-width,Math.min(lo,hi)),r=Math.min(width,Math.max(lo,hi));
    if(l>r+eps)return;
    const points=[];
    for(const t of r-l>eps?[l,r]:[(l+r)/2]){
      const px=x-dy*t,py=y+dx*t;
      const sep=(px-ref.x)*nx+(py-ref.y)*ny-extent;
      if(sep<=tol)points.push({x:px-nx*sep/2,y:py-ny*sep/2,sep});
    }
    if(points.length)return {nx:ref===a?nx:-nx,ny:ref===a?ny:-ny,points};
  }
  function contact(a,b,tol){
    const dx=b.x-a.x,dy=b.y-a.y;
    if(abs(dx)>a.ex+b.ex+tol||abs(dy)>a.ey+b.ey+tol)return;
    if(!a.r)return boxes(a,b,tol);
    let x=dx,y=dy;
    if(!b.r){
      const u=clamp(dx*b.c+dy*b.s,-b.w,b.w),v=clamp(dy*b.c-dx*b.s,-b.h,b.h);
      x-=u*b.c-v*b.s;y-=v*b.c+u*b.s;
    }
    const dist=norm(x,y),sep=dist-a.r-(b.r||0);
    if(sep>tol)return;
    if(dist<1e-12)fail('请分开重叠的物体 '+a.id+' 和 '+b.id+'。');
    const nx=x/dist,ny=y/dist;
    return {nx,ny,points:[{x:a.x+(a.r+sep/2)*nx,y:a.y+(a.r+sep/2)*ny,sep}]};
  }
  for(const {a,b} of pairs)if(contact(a,b,-eps))fail('初始位置重叠：'+a.id+' 和 '+b.id+'。');

  const events=[],clock=[],poses=[];
  let now=0;
  function record(){
    const row=new Float64Array(8*world.length);
    let i=0;
    for(const a of world){
      row[i++]=a.x;row[i++]=a.y;row[i++]=a.angle;row[i++]=a.vx;row[i++]=a.vy;row[i++]=a.spin;row[i++]=a.travel;row[i++]=a.support?1:0;
    }
    clock.push(now);poses.push(row);
  }
  function apply(c,n,t){
    const {a,b,nx,ny,an,bn,at,bt}=c;
    const x=n*nx-t*ny,y=ny*n+nx*t;
    a.vx-=a.im*x;a.vy-=a.im*y;a.spin-=a.ii*(an*n+at*t);
    b.vx+=b.im*x;b.vy+=b.im*y;b.spin+=b.ii*(bn*n+bt*t);
  }
  function resolve(dt){
    const contacts=[];
    for(const a of world)a.support=false;
    for(const pair of pairs){
      const {a,b}=pair,m=contact(a,b,eps);
      if(!m){pair.last=null;continue;}
      const {nx,ny,points}=m;
      const mu=Math.sqrt(a.mu*b.mu),arm=Math.min(a.r||Infinity,b.r||Infinity);
      const roll=Number.isFinite(arm)?arm*Math.sqrt(a.rr*b.rr):0;
      const prev=pair.last,keep=prev&&prev.nx*nx+prev.ny*ny>.995;
      const group={a,b,nx,ny,pair,points,dt,peak:0};
      for(const [i,p] of points.entries()){
        const an=(p.x-a.x)*ny-(p.y-a.y)*nx,bn=(p.x-b.x)*ny-(p.y-b.y)*nx;
        const at=(p.x-a.x)*nx+(p.y-a.y)*ny,bt=(p.x-b.x)*nx+(p.y-b.y)*ny;
        const va=a.vx*nx+a.vy*ny+a.spin*an,vb=b.vx*nx+b.vy*ny+b.spin*bn;
        const speed=va-vb;
        const cached=keep&&prev.points.length===points.length?prev.points[i]:null;
        const warm=cached&&prev.dt&&dt&&speed<quiet?Math.min(dt/prev.dt,1.2):0;
        Object.assign(p,{a,b,nx,ny,an,bn,at,bt,mu,roll,
          kn:1/(a.im+b.im+a.ii*an*an+b.ii*bn*bn),kt:1/(a.im+b.im+a.ii*at*at+b.ii*bt*bt),
          target:speed>quiet?speed*Math.max(a.e,b.e):0,
          n:warm?cached.n*warm:0,t:warm?cached.t*warm:0,r:0});
        if(speed>group.peak){group.peak=speed;group.point=p;group.swap=!a.im||b.im&&-vb>va;}
      }
      // Solve both ends of a flat support as one two-variable constraint.
      // This prevents a level stack from acquiring a spurious rocking torque.
      if(points.length===2){
        const [p,q]=points;
        const cross=a.im+b.im+a.ii*p.an*q.an+b.ii*p.bn*q.bn;
        const det=1/(p.kn*q.kn)-cross*cross;
        if(det*p.kn*q.kn>1e-5){
          p.side=q;p.cross=cross;p.det=det;q.second=true;
        }
      }
      contacts.push(group);pair.last=group;a.support=b.support=true;
    }
    if(!contacts.length)return;
    const constraints=contacts.flatMap(m=>m.points);
    for(const p of constraints)if(p.n)apply(p,p.n,p.t);
    // Limit the total tangent impulse to the friction cone. Rolling loss
    // resists relative spin at the patch, never the free flight of a ball.
    for(let pass=0;pass<32;pass++){
      let error=0;
      for(const p of constraints){
        const {a,b,nx,ny,an,bn,at,bt}=p;
        const vn=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny+b.spin*bn-a.spin*an;
        let n=p.second?0:Math.max(-p.n,(p.target-vn)*p.kn);
        if(p.side){
          const q=p.side,d=p.cross;
          const u=p.target-vn+p.n/p.kn+d*q.n;
          const v=q.target-((b.vx-a.vx)*nx+(b.vy-a.vy)*ny+b.spin*q.bn-a.spin*q.an)+q.n/q.kn+d*p.n;
          let x=(u/q.kn-d*v)/p.det,y=(v/p.kn-d*u)/p.det;
          // Unilateral contact. If one corner lifts, the other alone
          // carries the load. A separating face carries no load.
          if(x<0||y<0){
            x=Math.max(0,u*p.kn);
            if(d*x>=v)y=0;
            else{x=0;y=Math.max(0,v*q.kn);}
          }
          const change=y-q.n;
          error=Math.max(error,abs(change)/q.kn);
          q.n=y;apply(q,change,0);n=x-p.n;
        }
        p.n+=n;apply(p,n,0);
        const vt=(b.vy-a.vy)*nx-(b.vx-a.vx)*ny+b.spin*bt-a.spin*at;
        const lim=p.mu*p.n,t=clamp(p.t-vt*p.kt,-lim,lim)-p.t;
        p.t+=t;apply(p,0,t);
        const limit=p.roll*p.n;
        const r=clamp(p.r+(a.spin-b.spin)/(a.ii+b.ii),-limit,limit)-p.r;
        p.r+=r;a.spin-=a.ii*r;b.spin+=b.ii*r;
        error=Math.max(error,abs(n)/p.kn,abs(t)/p.kt,abs(r)*(a.ii+b.ii)*size);
      }
      if(error<1e-8)break;
    }
    for(const {a,b,pair,peak,point,swap,points} of contacts){
      const impulse=points.reduce((s,p)=>s+p.n,0);
      if(!point||impulse*(a.im+b.im)<quiet*.01||peak<Math.max(quiet,threshold)||now-pair.hit<.025)continue;
      pair.hit=now;
      const [source,other]=swap?[b,a]:[a,b];
      events.push(Object.freeze({name:'impact',subject:source.id,other:other.id,time:now,x:point.x,y:point.y,
        normalSpeed:peak,impulse,...(source.material&&{material:source.material}),...(source.space&&{space:source.space})}));
      if(events.length>1024)fail('撞击过多，请缩短片段。');
    }
    // Correct geometry separately. Translating a support must not inject
    // kinetic energy or produce another impact sound.
    // A correction may create another contact (e.g. pushing the last
    // tile back into the floor). Recheck all pairs including new supports.
    for(let pass=0;pass<24;pass++){
      let worst=0;
      for(const {a,b} of pairs){
        const m=contact(a,b,-eps);
        if(!m)continue;
        const {nx,ny,points}=m;
        let ux=0,da=0,db=0;
        for(const p of points){
          const u=(p.x-a.x)*ny-(p.y-a.y)*nx,v=(p.x-b.x)*ny-(p.y-b.y)*nx;
          const shift=-.75*p.sep/(a.im+b.im+a.ii*u*u+b.ii*v*v);
          worst=Math.max(worst,-p.sep);
          ux+=shift;da+=u*shift;db+=v*shift;
        }
        a.x-=nx*ux*a.im;a.y-=ny*ux*a.im;a.angle-=a.ii*da;axes(a);
        b.x+=nx*ux*b.im;b.y+=ny*ux*b.im;b.angle+=b.ii*db;axes(b);
      }
      if(worst<eps)break;
    }
  }
  function predict(a,h){
    if(!a.im)return a;
    const mid=a.support?0:h/2;
    return axes({...a,x:a.x+(a.vx+mid*gx)*h,y:a.y+(a.vy+mid*gy)*h,angle:a.angle+a.spin*h});
  }
  // Limit both translation and corner travel. Refine a new impact before
  // applying its impulse, even if it is much shorter than a display frame.
  resolve(0);record();
  while(duration-now>1e-10){
    if(clock.length>=18000)fail('运动过快或尺寸差异过大，请缩短片段或调整尺度。');
    let speed=0;
    for(const a of world)if(a.im)speed=Math.max(speed,norm(a.vx,a.vy)+abs(a.spin)*a.reach);
    const bound=speed+g/rate;
    let dt=Math.min(1/rate,duration-now,bound ? .2*size/bound:1/rate);
    if(!Number.isFinite(dt)||dt<1e-12)fail('物体速度超出计算范围。');
    for(const {a,b,last} of pairs){
      const pad=2*bound*dt;
      if(last||pad<eps||abs(a.x-b.x)>a.ex+b.ex+pad||abs(a.y-b.y)>a.ey+b.ey+pad)continue;
      if(!contact(predict(a,dt),predict(b,dt),0)||contact(a,b,eps))continue;
      let low=0,high=dt;
      for(let i=0;i<16;i++){
        const mid=(high+low)*.5;
        if(contact(predict(a,mid),predict(b,mid),0))high=mid;else low=mid;
      }
      dt=high;
    }
    for(const a of world)if(a.im){
      // A supported body already carries the constrained velocity. Adding a free-fall
      // displacement here would continuously push it through the supporting face.
      const mid=a.support?0:dt/2;
      const dx=(a.vx+mid*gx)*dt,dy=(a.vy+mid*gy)*dt;
      a.x+=dx;a.y+=dy;a.angle+=a.spin*dt;axes(a);
      a.travel+=norm(dx,dy);a.vx+=gx*dt;a.vy+=gy*dt;
    }
    now=Math.min(duration,now+dt);
    resolve(dt);record();
  }
  function at(t){
    if(!Number.isFinite(t))fail('请提供有限的播放时间。');
    const time=clamp(t,0,now);
    let lo=0,hi=clock.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(clock[mid]>time)hi=mid;else lo=mid;
    }
    const p=(time-clock[lo])/(clock[hi]-clock[lo]);
    const value=i=>p===1?poses[hi][i]:poses[lo][i]+(poses[hi][i]-poses[lo][i])*p;
    const out={};
    for(const [i,a] of world.entries()){
      const k=i*8,angle=value(k+2);
      // Never smear the outgoing impulse backward into the approach.
      const row=poses[lo],dt=time-clock[lo],free=a.im&&!row[k+7]?dt:0;
      const pose={x:value(k),y:value(k+1),z:0,radius:a.reach,angle,shape:a.r?'circle':'box',fixed:!a.im,
        supported:Boolean((p===1?poses[hi]:row)[k+7]),
        vx:p===1?value(k+3):row[k+3]+gx*free,vy:p===1?value(k+4):row[k+4]+gy*free,
        spin:p===1?value(k+5):row[k+5],travel:value(k+6)};
      if(!a.r){
        const u=abs(Math.cos(angle)),v=abs(Math.sin(angle));
        pose.width=2*a.w;pose.height=2*a.h;
        pose.halfWidth=u*a.w+v*a.h;pose.halfHeight=v*a.w+u*a.h;
      }
      out[a.id]=pose;
    }
    return out;
  }
  return Object.freeze({duration,at,events:Object.freeze(events)});
}
