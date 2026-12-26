import { rigidRig } from './rigid-rig.mjs';

export function rigidStudy({arrangement,count,direction='right'},solve) {
  const tower=arrangement==='tower';
  const slope=.405,length=3,thickness=.26;
  const cos=Math.cos(slope),sin=Math.sin(slope);
  const radius=tower?.22:.285;
  const half=tower?.215:.089,height=tower?.47:.83;
  const start=length-.38;
  const bodies={
    floor:{x:0,y:.25,width:40,height:.5,fixed:true,restitution:.04,friction:.72},
    ramp:{x:-(length*cos+thickness*sin)/2,y:(-length*sin+thickness*cos)/2,
      width:length,height:thickness,angle:slope,fixed:true,restitution:.03},
    ball:{x:-start*cos+radius*sin,y:-start*sin-radius*cos,radius,mass:tower?3.1:1.48,
      material:'metal',rolling:.043,restitution:.23}
  };
  const ids=Array.from({length:count},(_,i)=>'block'+(i+1));
  ids.forEach((id,i)=>{
    bodies[id]={x:tower?.8:.62+i*.428,y:-height*(tower?i+.5:.5),width:2*half,height,
      mass:tower?.68:1,friction:tower?.26:.59,restitution:.085,material:'wood'};
  });
  const rig=solve({bodies,duration:4.2,rolling:.046,impactSpeed:.26});

  // Reserve a tail only after the last perceptible movement. Do not invent
  // an end pose if the contact chain never reached the far end.
  const moving=['ball',...ids];
  let stop=rig.duration;
  while(stop>.35){
    const pose=rig.at(stop-.35);
    if(moving.some(k=>Math.hypot(pose[k].vx,pose[k].vy,pose[k].spin*pose[k].radius)>.044))break;
    stop-=1/60;
  }
  const end=rig.at(stop);
  const fallen=tower?ids.every(k=>-end[k].y<height*count*.62):ids.every(k=>end[k].angle>.92);
  const chain=ids.map((id,i)=>rig.events.find(e=>e.subject===(i?ids[i-1]:'ball')&&e.other===id));
  if(!fallen||!chain[0]||!tower&&chain.some((e,i)=>!e||i&&e.time<=chain[i-1].time))
    throw new Error('没有完成连续倾倒，请检查运动轨迹。');

  // Avoid a volley of clicks from a single landing. Keep the actual impact
  // time of the strongest contact in each cluster, including the first push.
  const accents=[];
  for(const e of rig.events){
    if(e.time>=stop||e.normalSpeed<.56||e.impulse<.1)continue;
    const last=accents.at(-1);
    if(last&&e.time-last.time<.086){
      if(e===chain[0]||last!==chain[0]&&e.normalSpeed*e.impulse>last.normalSpeed*last.impulse)
        accents[accents.length-1]=e;
    }else accents.push(e);
  }
  const events=accents.map(e=>({...e,time:e.time/stop}));
  let left=0,right=0,top=0;
  for(let i=0;i<=100;i++){
    const world=rig.at(stop*i/100);
    for(const id of moving){
      const a=world[id];
      left=Math.min(left,a.x-(a.halfWidth??a.radius));
      right=Math.max(right,a.x+(a.halfWidth??a.radius));
      top=Math.min(top,a.y-(a.halfHeight??a.radius));
    }
  }
  const sign=direction==='left'?-1:1;
  function view(p,w,h,clean=true){
    const t=p*stop,world=rig.at(t);
    const head=clean?0:.26*h;
    const ratio=w/(h-head),mobile=ratio<1.15;
    const width=right-left,wide=width+.68;
    // Lead the rolling ball in a narrow frame. Lock both axes before
    // contact and keep the full falling group in view until rest.
    const reach=right+1.18;
    const span=mobile?reach:wide;
    const scale=Math.min(w/span,(h-head)*.64/(-top+.24));
    const u=Math.min(1,t/(chain[0].time-.04));
    const track=u**5*(6-5*u);
    const start=left+span*.32;
    const center=mobile?start+((right-.34)*.5-start)*track:(left+right)*.5;
    const floor=head+(h-head)*.66;
    const project=(x,y,z=0)=>({x:w*.5+sign*scale*(x-center+z*.28),y:floor+scale*(.96*y+.28*z)});
    return {world,scale,project,floor,sign};
  }
  function sounds(aspect,clean=true){
    const [w,h]=aspect.split(':').map(Number);
    return events.map(e=>{
      const {project,scale}=view(e.time,w,h,clean);
      const distance=Math.max(0,1-9*scale*radius/Math.min(w,h));
      const pan=Math.max(-.8,Math.min(.8,1.6*(project(e.x,e.y).x/w-.5)));
      const velocity=Math.min(1,Math.sqrt(e.normalSpeed*e.impulse)*.56);
      return [e.time,'knock','contact',.62,{velocity,distance,pitch:e.subject==='ball'?83:e.other==='floor'?63:71,
        material:e.subject==='ball'?'metal':'wood',impulse:e.impulse,pan}];
    });
  }
  return {rig,stop,ids,bodies,view,events,sounds};
}

// Share a solved trajectory across neighbouring shots and changes of aspect.
const studies=new Map();
export function getRigidStudy(options){
  const key=JSON.stringify([options.arrangement,options.count,options.direction??'right']);
  if(!studies.has(key)){
    if(studies.size>=6)studies.delete(studies.keys().next().value);
    studies.set(key,rigidStudy(options,rigidRig));
  }
  return studies.get(key);
}

// Route only a single ball on a slope striking a row or a stack.
// Other staging requests remain available to the general director.
export function rigidShots(d){
  const s=d.raw.toLowerCase();
  if(!['studio','graphite'].includes(d.style)||d.cta||
    !/斜坡|斜面|坡道|滑道|坡上|ramp|slope|incline/.test(s)||
    !/滚|滑下|滚落|冲下|roll|slide/.test(s)||
    !/撞|击倒|推倒|打倒|碰倒|hits?|strik|knock|toppl|collid|tumbles?/.test(s)||
    /(?:不|勿|无|禁止|避免|没有|不要|不能|不会|别).{0,5}(?:滚|撞|碰|倒|滑)|\b(?:never|avoid|without|no|not)\s+(?:\w+\s+)?(?:roll|hit|strik|knock|toppl)|三维|3d|立体|玻璃|足球|篮球|台球|弹起|反弹|跳起|循环|碎|爆|飞出|文字说明|标题卡|广告|人物|手指|红色|蓝色|绿色|彩色|钢球|木球|网球|弹簧|\b(?:red|green|blue|steel|glass|hand|person|break|bounce|shatter|loop|football)\b/.test(s))return;
  if((s.match(/球|弹珠|滚珠|\b(?:balls?|marbles?|spheres?)\b/g)??[]).length!==1||
    /(?:[二两三四五六七八九十几多2-9]|\d{2,})\s*[颗枚个只粒]?\s*(?:黄铜|铜|黄|金色|金属|小|圆)?(?:球|弹珠|滚珠)|\b(?:balls|marbles|spheres)\b/.test(s))return;
  const row=/多米诺|骨牌|一排.{0,8}(?:木块|积木)|domino|\b(?:row|line) of (?:\w+ ){0,3}blocks/.test(s);
  const tower=/积木塔|木块塔|(?:叠|摞|堆).{0,7}(?:木块|积木)|(?:木块|积木).{0,7}(?:塔|叠|摞)|\b(?:tower|stack|stacked)\b.*\bblocks?\b|\bblock tower/.test(s);
  if(row===tower||/两排|两座|多排|两组|s[ -]?曲线|绕弯|转弯|curved/.test(s))return;
  const quantity=s.match(/([零一二三四五六七八九十两百\d]+)\s*(?:块|张|枚|片|个|根|层|只|颗)?\s*(?:木质|木制|白色|的|竖立的|叠放的|叠起来的|叠成的|小)*\s*(?:多米诺|骨牌|木块|积木)|\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:wooden|stacked|standing|ivory|wood|small)\s+){0,3}(?:domino(?:es|s)?|blocks?)\b/);
  const value=quantity?.[1]??quantity?.[2];
  const count=!value?(row?6:4):/^\d+$/.test(value)?Number(value):
    Math.max([...'零一二三四五六七八九'].indexOf(value),
      ['zero','one','two','three','four','five','six','seven','eight','nine'].indexOf(value));
  if(count<3||count>(row?9:5))return;
  const clean=!/片名|片头写|标题[为是：:]|title reads/.test(s);
  if(!clean&&[...d.hero].length>12)return;
  const rigid={count,arrangement:row?'row':'tower',direction:/向左|右向左|右往左|右到左|right to left|leftward/.test(s)?'left':'right'};
  const sounds=getRigidStudy(rigid).sounds(d.aspectRatio,clean);
  // Keep both sides of every impact inside the moving part of a shot.
  const clear=p=>Math.min(...sounds.map(([t])=>Math.abs(p-t)));
  const cut=[.74,.70,.78,.66,.8].reduce((a,b)=>clear(b)>clear(a)?b:a);
  const cuts=d.duration<5?[0,1]:[0,.26,cut,1];
  const actions=['跟随小球沿坡加速',row?'跟随接触逐块倾倒':'底层受撞，上层失去支撑','留出落地和停稳的时间'];
  return (cuts.length===2?[actions.join('，')]:actions).map((action,i)=>{
    const from=cuts[i],to=cuts[i+1];
    return {role:['opening','detail','closing'][i],action,energy:3,sounds:sounds.filter(([t])=>t>=from&&t<to),
      scene:{layout:'continuous',title:d.hero,lines:[],motion:'hold',continuous:{motif:'rigid',from,to,clean,rigid:{...rigid}}}};
  });
}
