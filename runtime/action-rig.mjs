// Analytic motion in scene units. Y points down, positive Z is nearer the lens.
// The same function runs in the editor, offline renderer and Node tests.
export function actionRig({duration,gravity=980,tracks,constraints=[]}={}){
  const number=Number.isFinite;
  const ids=Object.keys(tracks??{});
  const fail=detail=>{throw new TypeError('动作轨迹无效，'+detail);};
  if(!number(duration)||duration<=0||duration>180||!number(gravity)||gravity<=0||!ids.length||ids.length>64)
    fail('请核对片长、重力和物体数量');
  const compiled=new Map(),visiting=new Set(),events=[];
  // Angles are unwrapped clockwise radians in the plane of the stage.
  // Keep the incoming derivative at a key. The following segment may be a
  // release even if the supporting joint stops at that exact instant.
  const origin={x:0,y:0,z:0,angle:0};
  const axes=Object.keys(origin);
  const finite=p=>axes.every(axis=>number(p[axis]));
  const point=({x,y,z=0,angle=0})=>({x,y,z,angle});
  const add=(p,q,s=1)=>({x:p.x+s*q.x,y:p.y+s*q.y,z:p.z+s*q.z,angle:p.angle+s*q.angle});
  const rate=(a,b,s)=>({x:(b.x-a.x)*s,y:(b.y-a.y)*s,z:(b.z-a.z)*s,angle:(b.angle-a.angle)*s});
  function mounted(parent,p,v){
    if(!parent)return {p,v};
    const {p:a,v:b}=parent,c=Math.cos(a.angle),s=Math.sin(a.angle);
    const x=c*p.x-s*p.y,y=s*p.x+c*p.y;
    return {p:add(a,{x,y,z:p.z,angle:p.angle}),
      v:add(b,{x:c*v.x-s*v.y-b.angle*y,y:s*v.x+c*v.y+b.angle*x,z:v.z,angle:v.angle})};
  }
  function event(subject,time,name){
    if(typeof name!=='string'||!name.trim()||name.length>64||events.length>=4096)fail('事件应有简短的名称，且总数不超过 4096');
    const {material,space}=tracks[subject];
    events.push(Object.freeze({subject,time,name,...(material&&{material}),...(space&&{space})}));
  }
  function apex(id,key,start,dt,offset){
    if(key.apexEvent===undefined)return;
    if(!number(offset)||offset<=0||offset>=dt)fail(id+' 的最高点不在这段飞行内，无法绑定顶点事件');
    event(id,start+offset,key.apexEvent);
  }
  function build(id){
    if(compiled.has(id))return compiled.get(id);
    if(!ids.includes(id)||visiting.has(id)||!/^[A-Za-z][A-Za-z0-9_-]{0,46}$/.test(id))fail('挂接对象缺失或循环依赖 '+id);
    visiting.add(id);
    const {keys,radius}=tracks[id]??{};
    if(!number(radius)||radius<=0||!Array.isArray(keys)||!keys.length||keys.length>256||keys[0]?.t!==0)
      fail(id+' 需要正半径和从 0 秒开始的关键点');
    let last,rotates=false;
    const segments=[];
    for(const k of keys){
      if(!number(k?.t)||k.t>duration||last&&k.t<=last.t)fail(id+' 的时点必须在片内递增');
      const {t,attach,mode='linear'}=k;
      if(k.event!==undefined)event(id,t,k.event);
      if(!['ease','linear','accelerate','brake','flight','bounce','release','dock'].includes(mode)||!last&&mode!=='linear')
        fail(id+' 的运动方式不支持');
      if(mode!=='release'&&(k.impulse!==undefined||k.spin!==undefined))fail('只有脱离时可追加速度或指定自转');
      if(k.apexY!==undefined&&mode!=='flight')fail('只有指定落点的 flight 可以设置最高点高度');
      if(k.apexEvent!==undefined&&mode!=='flight'&&mode!=='release')fail('飞行顶点事件需要 flight 或 release');
      const parent=attach===undefined?null:build(attach);
      rotates||=k.angle!==undefined||!!parent?.rotates||k.spin!==undefined;
      const from=last?.t??0,dt=t-from;
      let local,target,sample;
      if(mode==='release'){
        if(parent||axes.some(axis=>k[axis]!==undefined)||!last.sample)
          fail('脱离需要前一段运动，终点由速度和重力决定，请省略挂接和坐标');
        const {p,v}=last.sample(1,from);
        const {impulse={}}=k;
        if(!impulse||typeof impulse!=='object'||Array.isArray(impulse)||Object.keys(impulse).some(axis=>!['x','y','z'].includes(axis)))
          fail('附加速度应为世界坐标下的 x、y、z 分量');
        const speed=add(v,point({x:0,y:0,...impulse}));
        speed.angle=k.spin===undefined?v.angle:k.spin;
        if(!finite(speed))fail('脱离速度无效');
        apex(id,k,from,dt,-speed.y/gravity);
        sample=u=>{
          const elapsed=u*dt,position=add(p,speed,elapsed);
          position.y+=.5*gravity*elapsed*elapsed;
          return {p:position,v:{...speed,y:speed.y+gravity*elapsed}};
        };
        local=target=sample(1).p;
      }else{
        local=point(parent?{x:0,y:0,...k}:k);
        if(!finite(local))fail(id+' 坐标缺失');
        target=mounted(parent?.state(t),local,origin).p;
        if(last){
          const dock=mode==='dock';
          if(dock&&!parent)fail(id+' 吸合需要指定接收物体 attach');
          const relative=parent&&(attach===last.attach||dock);
          if(relative&&['flight','bounce'].includes(mode))fail('挂接期间请使用相对坐标');
          let a=relative?last.local:last.position;
          const b=relative?local:target;
          if(dock){
            // Transform the live world pose into the socket frame. The
            // closing distance stays monotonic even on a rotating receiver.
            const socket=parent.state(from).p;
            const dx=last.position.x-socket.x,dy=last.position.y-socket.y;
            const cos=Math.cos(socket.angle),sin=Math.sin(socket.angle);
            a={x:cos*dx+sin*dy,y:cos*dy-sin*dx,z:last.position.z-socket.z,angle:last.position.angle-socket.angle};
            if(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-8)fail(id+' 吸合前需要留出间隙');
            if(k.event===undefined)event(id,t,'dock');
          }
          let acceleration=gravity;
          if(mode==='flight'){
            // A single parabola must reach both endpoints. With a specified
            // top, time to each end scales with the square root of its drop.
            if(k.apexY!==undefined){
              if(!number(k.apexY)||k.apexY>=Math.min(a.y,b.y))fail(id+' 的飞行最高点应高于出发点和落点');
              const dropRate=(Math.sqrt(a.y-k.apexY)+Math.sqrt(b.y-k.apexY))/dt;
              acceleration=2*dropRate*dropRate;
              if(!number(acceleration)||acceleration<=0)fail(id+' 的飞行高度或时长超出有效范围');
            }
            apex(id,k,from,dt,dt/2-(b.y-a.y)/(acceleration*dt));
          }
          let stops;
          if(mode==='bounce'){
            const {count=1,restitution=.72}=k;
            if(!Number.isInteger(count)||count<1||count>32||a.y!==b.y||!number(restitution)||restitution<=0||restitution>1)
              fail('反弹需要同高的两个触地点、1–32 次弹跳和 (0,1] 回弹系数');
            stops=[0];
            const first=restitution===1?dt/count:dt*(1-restitution)/(1-restitution**count);
            for(let j=1;j<=count;j++){
              const stop=j===count?dt:stops[j-1]+first*restitution**(j-1);
              if(stop-stops[j-1]<1e-6)fail('相邻触地点过近，请减少弹跳次数');
              stops.push(stop);
              if(j<count||!k.event)event(id,from+stop,'impact');
            }
          }
          sample=(u,time,incoming=false)=>{
            let r=u,d=1;
            if(mode==='ease'){r=u*u*(3-2*u);d=6*u*(1-u);}
            if(mode==='accelerate'){r=u*u;d=2*u;}
            if(mode==='brake'){r=u*(2-u);d=2*(1-u);}
            if(dock){r=u*u*u;d=3*u*u;}
            const p=add(a,rate(a,b,1),r),v=rate(a,b,d/dt);
            if(dock){
              // Register the mating surfaces before contact. A release at
              // the next beat inherits the receiver velocity after capture.
              const f=Math.min(1,u/.8);
              p.angle=a.angle+(b.angle-a.angle)*f*f*(3-2*f);
              v.angle=(b.angle-a.angle)*6*f*(1-f)/(.8*dt);
              if(u===1)return mounted(parent.state(time),local,origin);
            }
            if(mode==='flight'||stops){
              const elapsed=u*dt;
              const end=stops?Math.max(1,stops.findIndex(x=>x>=elapsed)):1;
              const startTime=stops?stops[end-1]:0,endTime=stops?stops[end]:dt;
              p.y-=.5*acceleration*(elapsed-startTime)*(endTime-elapsed);
              v.y+=acceleration*(elapsed-(startTime+endTime)/2);
            }
            return mounted(relative?parent.state(time,incoming||u===1):null,p,v);
          };
        }
      }
      if(!finite(target))fail(id+' 运动超出有效范围');
      if(last)segments.push({from,to:t,sample});
      last={t,attach,parent,local,position:target,sample};
    }
    // A parent can drive many children. Reuse only an identical instant and
    // side of a joint, never integrate from the previously drawn frame.
    let cached;
    function state(time,incoming=false){
      if(cached?.time===time&&cached.incoming===incoming)return cached.pose;
      const seg=segments.find(s=>time<s.to||incoming&&time===s.to);
      const pose=seg?seg.sample((time-seg.from)/(seg.to-seg.from),time,incoming):
        mounted(last.parent?.state(time,incoming),last.local,origin);
      cached={time,incoming,pose};
      return pose;
    }
    const at=time=>{
      const {x,y,z,angle}=state(time).p;
      return {x,y,z,radius,...(rotates&&{angle})};
    };
    Object.assign(at,{state,rotates});
    compiled.set(id,at);visiting.delete(id);
    return at;
  }
  ids.forEach(build);
  function at(t){
    if(!number(t))fail('请提供有限的播放时间');
    const time=Math.min(duration,Math.max(0,t));
    return Object.fromEntries(ids.map(id=>[id,compiled.get(id)(time)]));
  }
  // Test actual positions, including key times and intermediate bounces.
  // Contacts are between marked spheres, not arbitrary mesh surfaces.
  if(!Array.isArray(constraints)||constraints.length>32)fail('最多检查 32 处动作约束');
  const times=new Set(events.map(e=>e.time));
  for(const id of ids)for(const k of tracks[id].keys)times.add(k.t);
  let samples=0;
  for(const c of constraints){
    const {type,id,other,from=c?.at,to=c?.at,tolerance=.5,plane,count}=c??{};
    if(!compiled.has(id)||!['plant','floor','touch','separate','zone'].includes(type)||
        ![from,to,tolerance].every(number)||from<0||to<from||to>duration||tolerance<0||
        ['touch','separate'].includes(type)&&(!compiled.has(other)||other===id)||
        type==='zone'&&(![c.x,c.y,c.z??0,c.radius].every(number)||c.radius<=0)||
        type==='floor'&&(!number(plane)||count!==undefined&&(!Number.isInteger(count)||count<0)))
      fail('请核对支撑、地面或接触的对象和时段');
    const get=compiled.get(id),base=get(from);
    const instants=new Set([from,to]);
    for(let i=1;from+i/120<to;i++)instants.add(from+i/120);
    for(const t of times)if(t>from&&t<to)instants.add(t);
    samples+=instants.size;
    if(samples>100000)fail('动作检查过长，请聚焦支撑或接触的时段');
    let grounded=false,hits=0;
    for(const t of [...instants].sort((a,b)=>a-b)){
      const p=get(t),tag=id+' '+t.toFixed(3)+' 秒';
      if(type==='floor'){
        const depth=p.y+p.radius-plane;
        if(depth>tolerance+1e-7)fail(tag+' 穿过支撑面');
        if(!grounded&&depth>=-tolerance-1e-7)hits++;
        grounded=depth>=-tolerance-1e-7;
      }else{
        const q=type==='zone'?{x:c.x,y:c.y,z:c.z??0}:type==='plant'?base:compiled.get(other)(t);
        const gap=Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z);
        if(type==='zone'){
          if(gap+p.radius>c.radius+tolerance+1e-7)fail(tag+' 未完整进入指定区域');
          continue;
        }
        if(type==='separate'){
          if(gap+tolerance+1e-7<p.radius+q.radius)fail(tag+' 与 '+other+' 互相穿透');
          continue;
        }
        const target=type==='touch'?p.radius+q.radius:0;
        if(Math.abs(gap-target)>tolerance+1e-7)
          fail(tag+(type==='plant'?' 支撑点发生滑动':gap>target?' 没有碰到 '+other:' 与 '+other+' 互相穿透'));
      }
    }
    if(type==='floor'&&count!==undefined&&hits!==count)
      fail(id+' 应有 '+count+' 次触地，实际检测到 '+hits+' 次');
  }
  events.sort((a,b)=>a.time-b.time);
  function cues(fps){
    const frames=Math.round(duration*fps);
    if(!Number.isInteger(fps)||fps<1||fps>120||!frames||Math.abs(frames-duration*fps)>1e-6)
      fail('请使用能完整覆盖片长的帧率');
    if(events.length>120)fail('声画事件过多，请从 events 选择关键落点');
    return events.map(({name,time},i)=>({id:'hit'+(i+1),kind:'action',label:name,
      frame:Math.min(frames-1,Math.round(time*fps))}));
  }
  return Object.freeze({duration,at,cues,events:Object.freeze(events)});
}

// A deterministic camera with a smooth lead-in and a stationary contact beat.
// Frame a group instead of pinning the moving object to the middle of the screen.
export function actionCamera({width,height,take='master',rig,subject,partner,from=0,to=rig?.duration,impact=(from+to)/2,holdAt}){
  if(![width,height,from,to,impact].every(Number.isFinite)||width<=0||height<=0||
      !['master','follow','orbit'].includes(take)||!(from>=0&&from<=impact&&impact<to&&to<=rig?.duration))
    throw new TypeError('请核对拍摄区间、机位和画幅。');
  if(holdAt!==undefined&&(!Number.isFinite(holdAt)||holdAt<from||holdAt>to))
    throw new RangeError('固定机位的时刻必须位于镜头内。');
  const anchors=rig.at(impact);
  if(!Object.hasOwn(anchors,subject)||partner!==undefined&&!Object.hasOwn(anchors,partner))
    throw new TypeError('拍摄对象不在运动轨迹中。');
  const D=Math.max(width,height)*1.7;
  const near=take!=='master';
  function framing(time){
    const world=rig.at(time);
    const u=Math.min(1,Math.max(0,(time-from)/(to-from)));
    const ease=u*u*(3-2*u);
    const yaw=take==='orbit'?(.8*ease-.65):0;
    const cos=Math.cos(yaw),sin=Math.sin(yaw);
    const a=anchors[subject],b=world[subject];
    const r=Math.min(1,Math.max(0,(Math.abs(time-impact)-.08)/.32));
    const w=near ? .45*r*r*(3-2*r) : 0;
    const follow=(k,c)=>near?c*.23+a[k]*(.77-w)+b[k]*w:c;
    const cx=follow('x',width/2),cy=follow('y',height/2),cz=follow('z',0);
    const raw=({x,y,z=0})=>{
      const dx=x-cx,dz=z-cz;
      const depth=dz*cos-dx*sin;
      if(depth>=.95*D)throw new RangeError('物体过于靠近镜头。');
      const scale=D/(D-depth);
      return {x:(dx*cos+dz*sin)*scale,y:(y-cy)*scale,scale,depth};
    };
    let zoom=near?1.55:1;
    if(near)for(const p of [b,...(partner?[world[partner]]:[]),...(rig.partners?.(subject,time)??[]).map(id=>world[id])]){
      const {x,y,scale}=raw(p);
      zoom=Math.min(zoom,.445*width/(Math.abs(x)+(p.halfWidth??p.radius)*scale),.445*height/(Math.abs(y)+(p.halfHeight??p.radius)*scale));
    }
    return {world,raw,yaw,limit:zoom};
  }
  // Anticipate both performers at a fixed sampling rate, independent of render
  // order. Hold the lens over contact. The exact per-frame limit still wins.
  const count=near?Math.min(240,Math.ceil((to-from)*48)):0;
  const step=near?(to-from)/count:1;
  const lens=[];
  if(near){
    const lock=.08+step;
    let contact=framing(impact).limit;
    for(let i=0;i<=count;i++){
      const t=i===count?to:from+i*step;
      lens[i]=framing(holdAt===undefined?t:Math.min(t,holdAt)).limit;
      if(Math.abs(t-impact)<=lock)contact=Math.min(contact,lens[i]);
    }
    for(let i=0;i<=count;i++)if(Math.abs(from+i*step-impact)<=lock)lens[i]=contact;
    const growth=Math.exp(Math.min(2,1.6*step));
    for(let i=1;i<=count;i++)lens[i]=Math.min(lens[i],lens[i-1]*growth);
    for(let i=count-1;i>=0;i--)lens[i]=Math.min(lens[i],lens[i+1]*growth);
  }
  function at(time){
    // For a planned departure the camera stops but the scene clock keeps running.
    const clock=holdAt===undefined?time:Math.min(time,holdAt);
    const {world:captured,raw,yaw,limit}=framing(clock);
    const world=clock===time?captured:rig.at(time);
    const f=Math.min(count,Math.max(0,(clock-from)/step)),i=Math.floor(f);
    const zoom=near?Math.min(limit,lens[i]+(lens[Math.min(count,i+1)]-lens[i])*(f-i)):limit;
    function project(p){
      const q=raw(p);
      return {x:width/2+q.x*zoom,y:height/2+q.y*zoom,scale:q.scale*zoom,depth:q.depth};
    }
    const bounds=Object.fromEntries(Object.entries(world).map(([id,p])=>{
      const {x,y,scale}=project(p),w=(p.halfWidth??p.radius)*scale,h=(p.halfHeight??p.radius)*scale;
      return [id,[x-w,y-h,w*2,h*2]];
    }));
    return {world,project,bounds,zoom,yaw};
  }
  return Object.freeze({at});
}
