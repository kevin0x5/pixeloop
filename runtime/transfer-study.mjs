import { contactRig } from './contact-rig.mjs';

// Work in one shared unit of time. Solve the initial spacing from the
// desired rhythm, then use the simulation (including deflections) as truth.
export function transferRig({count,arrangement,shape,direction='auto'},makeRig) {
  const fork=arrangement==='fork',radius=60,drag=1.14,restitution=fork?.97:1;
  const speed=fork?1140:count===2?680:790;
  const flight=p=>-speed*Math.expm1(-p*drag)/drag;
  const bodies={a:{x:0,y:0,radius,vx:speed}};
  let x=0,prev=0;
  for(let i=1;i<count;i++){
    const phase=fork?.413:count===2?.456:.272+.424*(i-1)/(count-2);
    const sin=fork?.576:0;
    if(!fork||i===1)x+=2*radius*Math.sqrt(1-sin*sin)+flight(phase)-flight(prev);
    bodies[String.fromCharCode(97+i)]={x,y:2*radius*sin*(i===1?-1:1),radius};
    prev=phase;
  }
  const rig=makeRig({bodies,duration:1,drag,restitution});
  const hits=[...new Set(rig.events.map(e=>e.time))],first=hits[0],last=hits.at(-1);
  const all=[0,...hits,1].flatMap(t=>Object.values(rig.at(t)));
  const far=Math.max(...all.map(p=>p.x))+radius;
  const across=Math.max(...all.map(p=>Math.abs(p.y)))+radius;
  const reverse=direction==='left'||direction==='up';
  const axis=portrait=>direction==='auto'?portrait:direction==='up'||direction==='down';
  function view(p,w,h,clean=true){
    const vertical=axis(h>w),sign=reverse?-1:1;
    // Begin at full speed and ease only the tail of the unimpeded glide.
    const u=Math.max(0,(p-last)/(1-last)),time=p+(1-last)*u*u*(1-u);
    const world=rig.at(time);
    const ease=t=>t*t*(3-2*t);
    const head=clean?0:h*.28;
    const along=vertical?h-head:w,cross=vertical?w:h-head;
    // Lock the camera while momentum travels. The resting neighbours are
    // the viewer's reference, so they must not slide during the handoff.
    const mid=(far-radius)/2;
    const left=flight(first),right=x;
    const push=ease(Math.min(1,p/first,(1-p)/(1-last)));
    const weight=fork?1:count===2?.32:.18;
    const track=mid+((left+right)/2-mid)*push*weight;
    const base=Math.min(along*.86/(far+radius),cross*.82/(2*across));
    const close=Math.min(along*.84/(right-left+2*radius),cross*.76/(2*radius*(fork?2.8:1)));
    const points=Object.values(world);
    const extent=Math.max(...points.map(q=>Math.abs(q.x-track)))+radius;
    const transverse=Math.max(...points.map(q=>Math.abs(q.y)))+radius;
    const scale=Math.min(base+(Math.min(base*1.5,close)-base)*push*weight,
      along*.456/extent,cross*.44/transverse);
    const project=(x,y)=>{
      const a=(x-track)*sign*scale,b=y*scale;
      return {x:w/2+(vertical?b:a),y:(h+head)/2+(vertical?a:b)};
    };
    return {scale,project,world,vertical};
  }
  function sounds(aspect,clean=true){
    const [w,h]=aspect.split(':').map(Number);
    // Coincident partners form one sound at their acoustic centre.
    return hits.map(t=>{
      const group=rig.events.filter(e=>e.time===t);
      const {project,scale}=view(t,w,h,clean);
      const pan=group.reduce((s,e)=>s+project(e.x,e.y).x,0)/group.length/w;
      const velocity=Math.min(1,Math.hypot(...group.map(e=>e.normalSpeed))/speed);
      const distance=Math.max(0,1-9*scale*radius/Math.min(w,h));
      return [t,'knock','contact',.72,{velocity,distance,pitch:shape==='ball'?85:75,pan:Math.max(-.8,Math.min(.8,1.52*(pan-.5)))}];
    });
  }
  return {rig,radius,far,view,roll:rig.at(1),sounds};
}

// Only select this staging for an explicit, unambiguous planar interaction.
// Leave stories, non-circular props and unsupported choreography to the director.
export function transferShots(d) {
  const s=d.raw;
  if(!['studio','graphite'].includes(d.style)||d.cta||/(?:3d|三维|立体|标题卡|纯文字|text.only)/iu.test(s)||
    !/碰撞|连撞|撞(?:上|击|开|向)|相撞|击中|撞到|传递动量|动量传递|依次碰|撞散|\b(?:collid\w*|collision\w*|strik\w*|hits?|knock\w*|chain reaction|momentum transfer)\b/iu.test(s)||
    /(?:不|勿|无|禁止|避免|没有|不要|不能|不会|别).{0,4}(?:碰|撞|击中)|\b(?:no|without|never|avoid\w*)\s+(?:\w+\s+)?(?:colli|hit|strik)|墙|板球|台球|桌球|坠|弹跳|弹起|反弹|反向|回弹|弹开|弹回|返回|分裂|破裂|碎裂|裂开|粘住|黏住|相吸|合并|落下|地面|弹簧|斜坡|重力|方块|方形|方盒|多米诺|球拍|足球|篮球|人物|双手|手指|牛顿摆|爆|破碎|撞碎|轨道|红色|蓝色|紫色|绿色|透明|玻璃|文字说明|字幕显示|广告|wall|bounc|rebound|breaks? apart|crack|merge|stick together|falling|glass|gravity|domino|block|cube|rectangle|billiard|pool ball|table tennis|shatter|person|hand\b/iu.test(s))return;
  const ball=/小球|圆球|球体|弹珠|钢珠|滚珠|金属球|铜球|白球|木球|瓷球|[颗枚个只]球|[颗枚个只]白色球|\b(?:balls?|marbles?|spheres?)\b/iu.test(s);
  const puck=/圆[片盘饼]|冰球|\b(?:dis[ck]s?|pucks?)\b/iu.test(s);
  if(ball===puck)return;
  const nwords=['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
  const quantities=[...s.matchAll(/(\d+|[一二三四五六七八九十两]+)\s*[颗枚个只块片]\s*(?:[金黄铜白黑色质属制瓷钢木小圆的]|黄铜){0,7}(?:圆[片盘饼]|球体?|冰球|[弹钢滚]珠)|\b(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:small|metal|metallic|white|ivory|gold|brass|ceramic|other)\s+){0,3}(?:balls?|marbles?|spheres?|dis[ck]s?|pucks?)\b/giu)]
    .map(m=>(m[1]??m[2]).toLowerCase()).map(w=>w==='a'||w==='an'?1:w==='两'?2:/^\d+$/u.test(w)?Number(w):nwords.includes(w)?nwords.indexOf(w):'零一二三四五六七八九十'.indexOf(w));
  const fork=/同时|对称|分叉|两侧|撞开两|一撞二|一分为二|simultaneous|at once|both|symmetr|split apart/iu.test(s);
  const count=quantities.length===2?quantities[0]+quantities[1]:quantities[0];
  if(quantities.some(q=>q<1||q>7)||!count||count<2||count>7||quantities.length>2||quantities.length===2&&quantities[0]!==1||fork&&count!==3||
    count>2&&!fork&&!/依次|一排|排成|连(?:锁|撞|续)|传递|逐[一颗个枚]|接力|chain|in (?:a )?(?:row|line|sequence)|one by one/iu.test(s))return;
  const direction=/向左|从右往左|右向左|从右到左|right to left|leftward/iu.test(s)?'left':
    /向右|从左往右|左向右|从左到右|left to right|rightward/iu.test(s)?'right':
    /向上|从下往上|由下至上|从下到上|upward/iu.test(s)?'up':/向下|从上往下|由上至下|从上到下|downward/iu.test(s)?'down':'auto';
  const transfer={count,arrangement:fork?'fork':'line',shape:ball?'ball':'puck',direction};
  const clean=!/片名|片头写|标题[为是：:]|title reads/iu.test(s);
  if(!clean&&[...d.hero].length>12)return;
  const sounds=transferRig(transfer,contactRig).sounds(d.aspectRatio,clean);
  // A short insert needs only one continuous take. Separate setup and
  // payoff would leave too little time to see the transfer itself.
  const cuts=d.duration<5?[0,1]:[0,.214,.756,1];
  const actions=['沿运动方向建立位置关系',fork?'同时接触后沿各自法线分开':'在接触瞬间传递速度','跟随末端滑行至停稳'];
  return (cuts.length===2?[actions.join('，')]:actions).map((action,i)=>{
    const from=cuts[i],to=cuts[i+1];
    return {role:['opening','detail','closing'][i],action,energy:3,
      sounds:sounds.filter(([p])=>p>=from&&p<to),
      scene:{layout:'continuous',title:d.hero,lines:[],motion:'hold',
        continuous:{motif:'transfer',from,to,clean,transfer:{...transfer}}}};
  });
}
