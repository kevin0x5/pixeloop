// Record a forward-only world once, before attaching any camera. For
// author-supplied solvers advance(time,dt) may mutate its own state.
export function motionTake({rig,advance,duration=rig?.duration,events=rig?.events??[],rate=120,edits}={}){
  const fail=()=>{throw new TypeError('请核对动作录制时长、轨迹、事件和回放范围。');};
  const read=advance??rig?.at;
  const valid=Number.isFinite;
  if(typeof read!=='function'||!valid(duration)||duration<=0||duration>180||!Number.isInteger(rate)||rate<1||rate>240||
    !Array.isArray(events)||events.length>4096||events.some(e=>!e||!valid(e.time)||e.time<0||e.time>duration))fail();
  const times=new Set(events.map(e=>e.time));
  for(let i=0;i<duration*rate;i++)times.add(i/rate);
  times.add(duration);
  const clock=[...times].sort((a,b)=>a-b).filter((t,i,a)=>!i||t-a[i-1]>1e-10);
  const unit=q=>{
    if(!Array.isArray(q)||q.length!==4||!q.every(valid))fail();
    const n=Math.hypot(...q);
    if(!n||!valid(n))fail();
    return q.map(v=>v/n);
  };
  let ids;
  const samples=clock.map((t,i)=>{
    const world=read(t,i?t-clock[i-1]:0);
    if(!world || typeof world!=='object')fail();
    ids??=Object.keys(world);
    if(!ids.length||ids.length*clock.length>650000||Object.keys(world).length!==ids.length)fail();
    return ids.map(id=>{
      const {x,y,z=0,radius,angle,travel,quaternion,width,height,shape,fixed}=world[id]??{};
      if(![x,y,z,radius].every(valid)||radius<=0||angle!==undefined&&!valid(angle))fail();
      const planar=shape==='circle'?{shape,fixed}:shape==='box'&&valid(width)&&width>0&&valid(height)&&height>0?
        {shape,fixed,width,height}:{};
      return {x,y,z,radius,...planar,...(valid(travel)&&{travel}),...(angle!==undefined&&{angle}),...(quaternion!==undefined&&{quaternion:unit(quaternion)})};
    });
  });
  const lerp=(a,b,p)=>a+(b-a)*p;
  function rotate(a,b,p){
    const dot=a.reduce((v,x,i)=>v+x*b[i],0);
    const theta=Math.acos(Math.min(1,Math.abs(dot)));
    const w=u=>theta<1e-6?u:Math.sin(theta*u)/Math.sin(theta);
    return unit(a.map((x,j)=>x*w(1-p)+(dot<0?-1:1)*b[j]*w(p)));
  }
  function project(t){
    let lo=0,hi=clock.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(clock[mid]>t)hi=mid;else lo=mid;
    }
    const p=Math.max(0,Math.min(1,(t-clock[lo])/(clock[hi]-clock[lo])));
    return Object.fromEntries(ids.map((id,i)=>{
      const a=samples[lo][i],b=samples[hi][i],pose={};
      for(const key of ['x','y','z','radius','angle','travel']){
        if(a[key]!==undefined||b[key]!==undefined)pose[key]=lerp(a[key]??0,b[key]??0,p);
      }
      if(a.shape&&a.shape===b.shape){
        pose.shape=a.shape;pose.fixed=!!a.fixed;
        if(a.shape==='box'){
          const u=Math.abs(Math.cos(pose.angle??0)),v=Math.abs(Math.sin(pose.angle??0));
          pose.width=lerp(a.width,b.width,p);pose.height=lerp(a.height,b.height,p);
          pose.halfWidth=(u*pose.width+v*pose.height)/2;pose.halfHeight=(u*pose.height+v*pose.width)/2;
        }
      }
      if(a.quaternion||b.quaternion)pose.quaternion=rotate(a.quaternion??[0,0,0,1],b.quaternion??[0,0,0,1],p);
      return [id,pose];
    }));
  }
  const markers=events.map(e=>Object.freeze({...e}));
  function edit(list=[{from:0,to:duration,seconds:duration}]){
    if(!Array.isArray(list)||!list.length||list.length>120)fail();
    let end=0;
    const hits=[],seen=new Set();
    const clips=list.map(({from,to,seconds=Math.abs(to-from)})=>{
      if(![from,to,seconds].every(valid)||Math.min(from,to)<0||Math.max(from,to)>duration||seconds<=0)fail();
      const start=end;
      end+=seconds;
      if(end>180+1e-8)fail();
      // A freeze does not retrigger a sound. Identical boundary hits
      // shared by two adjacent clips count once, including reverse cuts.
      if(from!==to)for(const e of markers){
        const u=(e.time-from)/(to-from);
        if(u<0||u>1)continue;
        const time=start+u*seconds,key=JSON.stringify([e.subject,e.name,e.other,e.edge,time.toFixed(9)]);
        if(!seen.has(key))hits.push(Object.freeze({...e,time,...(valid(e.normalSpeed)&&{
          normalSpeed:e.normalSpeed*Math.abs(to-from)/seconds})}));
        seen.add(key);
        if(hits.length>4096)fail();
      }
      return {start,end,from,to,seconds};
    });
    function sourceTime(t){
      if(!valid(t))fail();
      const c=clips.find(x=>t<x.end)??clips.at(-1);
      return lerp(c.from,c.to,Math.max(0,Math.min(1,(t-c.start)/c.seconds)));
    }
    hits.sort((a,b)=>a.time-b.time);
    const cues=fps=>{
      const frames=Math.round(end*fps);
      if(!Number.isInteger(fps)||fps<1||fps>120||!frames||Math.abs(frames-end*fps)>1e-6||hits.length>120)fail();
      return hits.map(({time,name},i)=>({id:'hit'+(i+1),kind:'action',label:name,frame:Math.min(frames-1,Math.round(time*fps))}));
    };
    return Object.freeze({duration:end,at:t=>project(sourceTime(t)),sourceTime,edit,cues,events:Object.freeze(hits)});
  }
  return edit(edits);
}
