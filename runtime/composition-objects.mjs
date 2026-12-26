import { Invalid } from './domain.mjs';
import { compileJoint, contactRanges, createObjectSampler, motionTimings } from './object-motion.mjs';

export const objectKinds=Object.freeze({
  route:{label:'路线与读数'},
  marker:{label:'定位点'},
  metric:{label:'数据量尺'},
  figure:{label:'线描角色'},
  part:{label:'部件示意'},
  joint:{label:'双节关节'},
  ball:{label:'球形道具'},
  parcel:{label:'立体包裹'},
  book:{label:'精装书'},
});

const idPattern=/^[a-z0-9][a-z0-9_-]{0,55}$/i;
const colorPattern=/^#[0-9a-f]{6}$/i;
const unit=value=>Number.isFinite(value)&&value>=0&&value<=1;

export function compileObjects(input=[],cues=[],frames){
  if(!Array.isArray(input)||input.length>6)throw new Invalid('每镜最多可安排六个画面对象。');
  const seen=new Set();
  const objects=input.map(object=>{
    const {id,kind,label,color,x,y,size,straight=0,value=null,cue,keyframes=[]}=object??{};
    if(typeof id!=='string'||!idPattern.test(id)||seen.has(id)||!Object.hasOwn(objectKinds,kind)||
       typeof label!=='string'||!label.trim()||label.length>28||typeof color!=='string'||!colorPattern.test(color)||
       !unit(x)||!unit(y)||!unit(straight)||!Number.isFinite(size)||size<.03||size>.66||
       value!==null&&(typeof value!=='string'||!value.trim()||value.length>16)||
       cue!==undefined&&(!Number.isInteger(cue)||!cues[cue])||!Array.isArray(keyframes)||keyframes.length>10){
      throw new Invalid('画面对象需要唯一编号、类型、名称、颜色、有效位置和大小。');
    }
    seen.add(id);
    const initial={x,y,size,straight};
    let last=0, pose=initial;
    const poses=keyframes.map(item=>{
      const {frame,timing,...change}=item??{};
      const next={...pose,...change};
      if(!Number.isInteger(frame)||frame<=last||frame>=frames||!unit(next.x)||!unit(next.y)||
         !unit(next.straight)||!Number.isFinite(next.size)||next.size<.03||next.size>.66||
         !motionTimings.includes(timing??'smooth')||Object.keys(change).some(key=>!Object.hasOwn(initial,key))){
        throw new Invalid('对象关键帧必须依镜内帧号递增，且位置、大小与形态均在有效范围。');
      }
      last=frame;
      pose=next;
      return {frame,...next,...(timing&&{timing})};
    });
    const {matchFrom}=object;
    if(matchFrom!==undefined&&(typeof matchFrom!=='string'||!idPattern.test(matchFrom)))
      throw new Invalid('请用上一镜头的对象编号指定部件来源。');
    if(kind!=='joint'&&object.joint!==undefined||kind==='joint'&&object.holds!==undefined)
      throw new Invalid('双节关节使用末端目标，被抓持的物件使用抓持区间。');
    const joint=kind==='joint'?compileJoint(object.joint,frames):null;
    const holds=contactRanges(object.holds,frames,true);
    if(joint&&cue!==undefined&&joint.supports.some(r=>r.from<cues[cue].startFrame))
      throw new Invalid('支撑动作必须安排在关节出现之后。');
    return {id,kind,label,color,...initial,value,keyframes:poses,cue,cueFrame:cue===undefined?0:cues[cue].startFrame,
      ...(matchFrom&&{matchFrom}),...(joint&&{joint}),...(holds.length&&{holds})};
  });
  for(const object of objects){
    for(const hold of object.holds??[]){
      const owner=objects.find(item=>item.id===hold.joint);
      if(owner?.kind!=='joint'||hold.from<Math.max(object.cueFrame,owner.cueFrame))
        throw new Invalid('抓持开始时，物件和它所跟随的关节都应在画面中。');
    }
  }
  return objects;
}

export function compileTransition(scene,previous,objects,fps){
  const type=scene.transition??'blend';
  if(!['cut','blend','match','wipe','zoom','morph'].includes(type))throw new Invalid('请选择有效的镜头衔接。');
  if(objects.some(item=>item.matchFrom&&(type!=='match'||!Array.isArray(scene.carry)||!scene.carry.includes(item.id))))
    throw new Invalid('部件来源只适用于当前主体接续列表中的对象。');
  if(type!=='match'){
    const sec=type==='morph'?.38:.24;
    const frames=previous&&['blend','wipe','zoom','morph'].includes(type)?Math.min(Math.ceil(sec*fps),scene.frames-1):0;
    return {type,frames,carry:[]};
  }
  const carry=scene.carry;
  if(!previous||!Array.isArray(carry)||!carry.length||carry.length>3||new Set(carry).size!==carry.length){
    throw new Invalid('主体接续需要相邻镜头共有的 1–3 个对象。');
  }
  let moves=false;
  const sources=new Set(), mapped=[];
  for(const id of carry){
    const to=objects.find(item=>item.id===id);
    const source=to?.matchFrom??id;
    const from=previous.objects.find(item=>item.id===source);
    if(!from||!to||sources.has(source)||!to.matchFrom&&(from.kind!==to.kind||from.label!==to.label||from.color!==to.color)){
      throw new Invalid('主体接续必须保留上一镜同编号、同类型、同名称和同颜色的对象。');
    }
    if((from.kind==='joint')!==(to.kind==='joint'))throw new Invalid('关节接续需要两侧都有根、弯曲点和末端。');
    sources.add(source);
    if(to.matchFrom)mapped.push({from:source,to:id});
    const exit=from.keyframes.at(-1)??from;
    if(Math.min(exit.size,to.size)<.12)throw new Invalid('接续主体需要足够大的可见面积。');
    moves ||= Math.hypot(exit.x-to.x,exit.y-to.y)>=.035||Math.abs(exit.size-to.size)>=.045||
      Math.abs(exit.straight-to.straight)>=.2||from.value!==to.value||
      from.kind==='joint'&&JSON.stringify(from.joint)!==JSON.stringify(to.joint)||
      !!to.matchFrom&&(from.kind!==to.kind||from.label!==to.label||from.color!==to.color);
  }
  if(!moves)throw new Invalid('主体接续需要实际位置、大小、形态或读数变化。');
  return {type,frames:Math.min(scene.frames-1,Math.max(2,Math.round(.72*fps))),carry,...(mapped.length&&{mapped})};
}

// Executed in the render page. All coordinates and visibility derive from the requested frame.
export function createObjectStage(stage,width,height,sampler=createObjectSampler(width,height)){
  const layer=document.createElement('div');
  layer.className='px-object-stage';
  stage.append(layer);
  const nodes=new Map();
  const min=Math.min(width,height);
  function makeLimb(object){
    const root=document.createElement('div');
    root.className='px-film-object px-joint-object';
    root.dataset.objectId=object.id;
    root.setAttribute('aria-label',object.label);
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg');
    const path=document.createElementNS(ns,'polyline');
    path.setAttribute('fill','none');
    path.setAttribute('stroke',object.color);
    path.setAttribute('stroke-linecap','round');
    path.setAttribute('stroke-linejoin','round');
    const tip=document.createElementNS(ns,'circle');
    tip.dataset.jointTip=object.id;
    tip.setAttribute('fill',object.color);
    svg.append(path,tip);root.append(svg);layer.append(root);
    return {root,svg,path,tip};
  }
  function paintLimb(node,points,size){
    const entries=[points.root,points.elbow,points.tip];
    const stroke=Math.max(3,min*size*.11), pad=stroke*1.1;
    const left=Math.min(...entries.map(p=>p.x))-pad, top=Math.min(...entries.map(p=>p.y))-pad;
    const w=Math.max(...entries.map(p=>p.x))+pad-left, h=Math.max(...entries.map(p=>p.y))+pad-top;
    Object.assign(node.root.style,{left:left+'px',top:top+'px',width:w+'px',height:h+'px'});
    node.svg.setAttribute('viewBox',[left,top,w,h].join(' '));
    node.path.setAttribute('points',entries.map(p=>p.x+','+p.y).join(' '));
    node.path.setAttribute('stroke-width',stroke);
    node.tip.setAttribute('cx',points.tip.x);
    node.tip.setAttribute('cy',points.tip.y);
    node.tip.setAttribute('r',stroke*.65);
    node.tip.dataset.goalX=String(points.goal.x);
    node.tip.dataset.goalY=String(points.goal.y);
  }
  function makeArt(object){
    if(!['book','parcel'].includes(object.kind)){
      const canvas=document.createElement('canvas');
      canvas.width=700;canvas.height=228;
      return canvas;
    }
    const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
    svg.setAttribute('viewBox','0 0 100 100');svg.setAttribute('preserveAspectRatio','none');
    svg.setAttribute('aria-hidden','true');svg.setAttribute('class','px-prop-art');
    function face(points,fill){
      const polygon=document.createElementNS(ns,'polygon');
      polygon.setAttribute('points',points);polygon.setAttribute('fill',fill);svg.append(polygon);
    }
    if(object.kind==='book'){
      face('3,27 72,9 98,27 98,74 28,94 3,73','#233847');
      face('25,42 95,25 95,70 26,88','#fff2d4');
      for(const y of [52,62,72,82])face('28,'+y+' 92,'+(y-17)+' 92,'+(y-15.5)+' 28,'+(y+1.5),'#aa9576');
      face('2,24 72,5 99,24 27,45',object.color);
      face('2,24 27,45 27,93 2,72',object.color);
      face('3,28 10,34 10,77 3,71','#191e2980');
      face('17,25 72,10 83,18 29,33','#ffffff47');
      face('66,74 74,72 74,90 70,86 66,93',object.color);
    }else{
      face('3,31 54,7 96,27 46,53','#f4ca91');
      face('3,31 46,53 46,92 3,69',object.color);
      face('46,53 96,27 96,68 46,92',object.color);
      face('46,53 96,27 96,68 46,92','#13182440');
      face('22,22 31,18 74,38 65,43','#ffe6bf');
      face('65,43 74,38 74,54 65,59','#e6c698');
      face('12,47 28,55 28,65 12,57','#fff2d8');
    }
    return svg;
  }
  function make(object){
    const root=document.createElement('div');
    root.className='px-film-object';
    if(['ball','parcel','book'].includes(object.kind))root.setAttribute('aria-label',object.label);
    root.style.color=object.color;
    root.dataset.objectId=object.id;
    const art=makeArt(object);
    const label=document.createElement('span');
    label.className='px-object-label';
    label.textContent=object.label;
    const value=document.createElement('strong');
    value.className='px-object-value';
    root.append(art,label,value);
    layer.append(root);
    return {root,art,label,value};
  }
  function paint(node,object,straight,shownValue){
    if(object.kind==='parcel'||object.kind==='book'){node.value.hidden=true;return;}
    const ctx=node.art.getContext('2d');
    const {width:w,height:h}=node.art;
    ctx.clearRect(0,0,w,h);
    if(object.kind==='ball'){
      ctx.save();
      ctx.scale(w/2,h/2);
      const light=ctx.createRadialGradient(.7,.65,.04,1,1,1);
      light.addColorStop(0,'white');light.addColorStop(.46,object.color);light.addColorStop(1,'#263341');
      ctx.fillStyle=light;
      ctx.beginPath();ctx.arc(1,1,.98,0,Math.PI*2);ctx.fill();ctx.restore();
      node.value.hidden=true;
      return;
    }
    for(let x=24;x<w;x+=34){
      for(let y=18;y<h;y+=30){
        ctx.fillStyle='#c4e3d421';
        ctx.fillRect(x,y,2,2);
      }
    }
    ctx.strokeStyle=object.color;
    ctx.fillStyle=object.color;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.lineWidth=object.kind==='marker'?5:20;
    ctx.beginPath();
    if(object.kind==='figure'){
      const cx=w*.5, shift=w*(straight-.5)*.15;
      ctx.arc(cx,h*.29,h*.092,0,Math.PI*2);
      ctx.moveTo(cx,h*.41);
      ctx.lineTo(cx,h*.65);
      ctx.lineTo(cx-shift-38,h*.86);
      ctx.moveTo(cx,h*.65);
      ctx.lineTo(cx+shift+38,h*.86);
      ctx.moveTo(cx-shift-70,h*.54);
      ctx.lineTo(cx,h*.45);
      ctx.lineTo(cx+shift+70,h*(.54-.2*straight));
    }else if(object.kind==='part'){
      for(let i=-1;i<=1;i++){
        const offset=i*(54+straight*84), x=w*.5+offset, y=h*.5-offset*.28;
        ctx.moveTo(x-82,y);
        ctx.lineTo(x,y-43);
        ctx.lineTo(x+82,y);
        ctx.lineTo(x,y+43);
        ctx.closePath();
      }
    }else if(object.kind==='metric'){
      ctx.moveTo(w*.11,h*.5);
      ctx.lineTo(w*(.11+.78*straight),h*.5);
    }else if(object.kind==='marker'){
      ctx.arc(w*.5,h*.5,42,0,Math.PI*2);
    }else{
      ctx.moveTo(w*.11,h*.50);
      ctx.bezierCurveTo(w*.24,h*(.86-.36*straight),w*.31,h*(.08+.42*straight),w*.49,h*(.43+.07*straight));
      ctx.bezierCurveTo(w*.63,h*(.76-.26*straight),w*.71,h*(.75-.25*straight),w*.89,h*.50);
    }
    ctx.stroke();
    const endpoints=object.kind==='marker'?[w*.5]:object.kind==='route'?[w*.11,w*.89]:[];
    for(const x of endpoints){
      ctx.beginPath();
      ctx.arc(x,h*.50,object.kind==='marker'?14:17,0,Math.PI*2);
      ctx.fill();
      ctx.lineWidth=4;
      ctx.strokeStyle='#092821';
      ctx.stroke();
    }
    node.value.textContent=shownValue??'';
    node.value.hidden=!shownValue;
  }
  return (scene,previous,frame)=>{
    for(const node of nodes.values())node.root.hidden=true;
    const local=frame-scene.startFrame;
    const {frames,carry}=scene.link;
    const time=frames?Math.min(1,local/frames):1;
    const eased=time*time*(3-2*time);
    for(const [order,object] of scene.objects.entries()){
      const prior=carry.includes(object.id)?previous?.objects.find(item=>item.id===(object.matchFrom??object.id)):null;
      const from=prior?sampler.poseIn(previous,prior,previous.frames-1):null;
      if(!prior&&local<object.cueFrame)continue;
      // A repeated id on a hard cut may intentionally introduce a different graphic.
      const key=JSON.stringify([object.id,object.kind,object.label,object.color]);
      if(!nodes.has(key))nodes.set(key,object.kind==='joint'?makeLimb(object):make(object));
      const node=nodes.get(key);
      node.root.style.zIndex=String(order);
      const target=sampler.poseIn(scene,object,local,previous);
      const gripOwnsPosition=object.holds?.some(range=>range.from<=local);
      const coordinate=name=>from&&!(gripOwnsPosition&&(name==='x'||name==='y'))?from[name]+(target[name]-from[name])*eased:target[name];
      const size=coordinate('size')*min;
      const useTarget=local>=object.cueFrame;
      const shown=useTarget?object.value:prior?.value;
      node.root.hidden=false;
      const color=prior&&object.matchFrom&&prior.color!==object.color&&eased<1?
        `color-mix(in srgb, ${prior.color} ${(1-eased)*100}%, ${object.color})`:object.color;
      if(object.kind==='joint'){
        const points=sampler.limbIn(scene,object,local,previous);
        node.path.setAttribute('stroke',color);
        node.tip.setAttribute('fill',color);
        paintLimb(node,points,coordinate('size'));
        continue;
      }
      node.root.style.color=color;
      node.root.style.left=coordinate('x')*width+'px';
      node.root.style.top=coordinate('y')*height+'px';
      const shape=kind=>kind==='ball'?[1,1]:kind==='parcel'||kind==='book'?[1.18,.84]:[1.78,.49];
      const [w,h]=shape(object.kind),[ow,oh]=shape(prior?.kind??object.kind);
      node.root.style.width=size*(ow+(w-ow)*eased)+'px';
      node.root.style.height=size*(oh+(h-oh)*eased)+'px';
      node.root.style.fontSize=Math.max(14,Math.min(min*.028,size*.12))+'px';
      const visibleKind=prior&&eased<.5?prior.kind:object.kind;
      node.root.className=['ball','parcel','book'].includes(visibleKind)?'px-film-object px-loose-prop':'px-film-object';
      if(visibleKind==='ball')node.root.classList.add('px-ball-object');
      const migrating=prior&&object.matchFrom&&eased<1;
      const sourceKey=migrating?JSON.stringify([prior.kind,prior.color]):null;
      if(migrating&&sourceKey!==node.sourceKey){
        node.sourceArt?.remove();node.sourceKey=sourceKey;
        node.sourceArt=makeArt(prior);
        node.root.insertBefore(node.sourceArt,node.art);
      }
      if(node.sourceArt)node.sourceArt.style.opacity=migrating?String(1-eased):'0';
      node.art.style.opacity=migrating?String(eased):'1';
      if(migrating)paint({...node,art:node.sourceArt},prior,from.straight,prior.value);
      node.label.textContent=migrating&&eased<.5?prior.label:object.label;
      const signature=JSON.stringify([coordinate('straight'),shown,migrating&&eased<.5]);
      if(node.signature!==signature){
        paint(node,object,coordinate('straight'),shown);
        node.signature=signature;
      }
      if(migrating){
        const value=eased<.5?prior.value:shown;
        node.value.textContent=value??'';
        node.value.hidden=!value;
      }
    }
  };
}
