import { Invalid } from './domain.mjs';

export function routeSubject(input, frames) {
  const allowed = ['subjectId','label','kind','color','direction','branch','triggerFrame','switchFrames','arrivalFrame','fixture'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key)))
    throw new Invalid('改道参数需要包含物件、方向或动作时点。');
  const {subjectId='traveler', label='物件', kind='parcel', color='#eda961', direction='right', branch='upper',
    triggerFrame=Math.round((frames-1)*.29), switchFrames=Math.max(2,Math.round((frames-1)*.105)),
    arrivalFrame=Math.round((frames-1)*.77)} = input;
  const fork = triggerFrame + switchFrames + Math.floor(switchFrames/2);
  if (!['left','right'].includes(direction) || !['upper','lower'].includes(branch) || !['ball','parcel','book'].includes(kind))
    throw new Invalid('请选择物件形态、左右运行方向和上下出口。');
  if (![frames,triggerFrame,switchFrames,arrivalFrame].every(Number.isInteger) || triggerFrame < 1 || switchFrames < 2 ||
      arrivalFrame < fork+2 || arrivalFrame > frames-2)
    throw new Invalid('依次安排感应、换向和抵达，最后至少留一帧停稳。');
  const x = n => direction === 'right' ? n : 1-n;
  const y = branch === 'upper' ? .37 : .74;
  return {id:subjectId, kind, label, color, size:.14, x:x(.10), y:.555, keyframes:[
    {frame:triggerFrame, x:x(.34), y:.555, timing:'pass'},
    {frame:fork, x:x(.48), y:.555, timing:'pass'},
    {frame:Math.min(arrivalFrame-1,fork+Math.ceil((arrivalFrame-fork)*.58)), x:x(.68), y, timing:'pass'},
    {frame:arrivalFrame, x:x(.86), y, timing:'stop'},
  ]};
}

export function validateRouteScene(scene, objects) {
  const subject = objects[0];
  if (!subject || !['ball','parcel','book'].includes(subject.kind) || subject.holds || subject.cue !== undefined ||
      subject.keyframes.length !== 4 || scene.lines?.length !== 3 || scene.lines.some(line => [...line].length > 14) ||
      scene.values?.length || scene.asset || scene.motion === 'stagger')
    throw new Invalid('分流镜头需要一个有四个关键帧的主体，以及感应器、选中出口、另一出口的三个短名称。');
  const [trigger,fork,turn,end]=subject.keyframes;
  const points=[subject,trigger,fork,turn,end], direction=Math.sign(end.x-subject.x);
  if (points.slice(1).some((point,i) => (point.x-points[i].x)*direction < .035) ||
      Math.abs(subject.y-trigger.y)>.005 || Math.abs(trigger.y-fork.y)>.005 || Math.abs(turn.y-end.y)>.005 ||
      Math.abs(end.y-fork.y)<.07 || end.frame>=scene.frames-1 ||
      fork.frame-trigger.frame<2 || objects[0].size>.28 || objects[0].keyframes.some(key=>key.size>.28))
    throw new Invalid('物件须先沿同一条线通过感应器和分岔，再进入选中支路并停稳。');
}

export function receivingSubject(input) {
  const fields=['subjectId','continueFrom','label','kind','color','fixture','standalone'];
  if(!input || typeof input!=='object' || Array.isArray(input) || Object.keys(input).some(key=>!fields.includes(key)))
    throw new Invalid('托盘接收物件可指定编号、来源、名称、形态和颜色。');
  const {subjectId='traveler',continueFrom,label='物件',kind='parcel',color='#eda961'}=input;
  if(input.standalone!==undefined&&typeof input.standalone!=='boolean'||input.standalone&&continueFrom)
    throw new Invalid('独立接收镜头不能同时指定上镜物件。');
  if(!['ball','parcel','book'].includes(kind)||continueFrom!==undefined&&(typeof continueFrom!=='string'||!continueFrom))
    throw new Invalid('请选择托盘物件形态，并用上一镜物件编号指定接续来源。');
  const shelf=input.fixture==='shelf';
  const subject={id:subjectId,label,kind,color,x:.50,y:shelf?.60:.53,size:shelf?.34:.42};
  if(continueFrom&&continueFrom!==subjectId)subject.matchFrom=continueFrom;
  return {objects:[subject],...(input.standalone&&{receiverStandalone:true}),...(continueFrom?{transition:'match',carry:[subjectId]}:{transition:'cut'})};
}

export function inheritReceiverFields(blockId,fields,previous){
  if(blockId!=='receive-hold'||previous?.layout!=='junction'||!previous.objects?.length)return fields;
  if(fields!==undefined&&(!fields||typeof fields!=='object'||Array.isArray(fields))||
     fields?.route!==undefined&&(!fields.route||typeof fields.route!=='object'||Array.isArray(fields.route)))return fields;
  const source=previous.objects[0],route=fields?.route??{};
  if(route.standalone||route.continueFrom&&route.continueFrom!==source.id||!route.continueFrom&&route.subjectId&&route.subjectId!==source.id)return fields;
  for(const key of ['kind','label','color']){
    if(route[key]!==undefined&&route[key]!==source[key])
      throw new Invalid('接收特写须保留分流物件的造型、名称和颜色。');
  }
  const fixture=previous.receiverFixture??'tray';
  if(route.fixture!==undefined&&route.fixture!==fixture)throw new Invalid('同一物件的接收特写须保留上一镜的接收装置。');
  return {...fields,lines:fields?.lines??[previous.lines[1]],route:{...route,fixture,kind:source.kind,
    color:source.color,label:source.label,subjectId:route.subjectId??source.id,continueFrom:source.id}};
}

export function receiptContinuity(previous,scene){
  if(previous?.layout!=='junction'||scene.layout!=='receiver'||scene.receiverStandalone)return null;
  const before=previous.objects[0],after=scene.objects[0];
  if(!after||!before||(after.matchFrom??after.id)!==before.id)return null;
  const issues=[];
  if(scene.link.type!=='match'||!scene.link.carry.includes(after.id))issues.push('切点没有接续物件');
  if(before.kind!==after.kind||before.label!==after.label||before.color!==after.color)issues.push('物件造型、名称或颜色发生变化');
  if((previous.receiverFixture??'tray')!==(scene.receiverFixture??'tray'))issues.push('接收装置发生变化');
  return {subject:after.id,issues};
}

// The same fixture is used in the wide shot and during its matched close-up.
export function makeReceivingTray(svg,fixture) {
  const ns='http://www.w3.org/2000/svg';
  const node=(parent,tag,attrs)=>{
    const result=document.createElementNS(ns,tag);
    for(const [key,value] of Object.entries(attrs))result.setAttribute(key,value);
    parent.append(result);
    return result;
  };
  const group=node(svg,'g',{fill:'none','stroke-linejoin':'round','stroke-linecap':'round'});
  if(fixture==='shelf'){
    // The adjoining empty bay makes the support recognizable in a muted close-up.
    node(group,'path',{d:'M-62 -119 V44 H62 V-119 M-62 -114 H62 M-62 -47 H62',stroke:'currentColor','stroke-width':4.5});
    node(group,'path',{d:'M-56 -109 H56 V-52 H-56 Z M-56 -41 H56 V38 H-56 Z',fill:'var(--route-bed)',opacity:.62});
    node(group,'path',{d:'M-62 -114 l9 -6 H69 v156 l-7 8 M62 -47 l7 -7',stroke:'currentColor','stroke-width':2.5,opacity:.65});
    const rim=node(group,'path',{d:'M-61 41 H62',stroke:'currentColor','stroke-width':4.5});
    return (x,y,diameter,closed)=>{
      group.setAttribute('transform','translate('+x+' '+(y-diameter*.02)+') scale('+diameter/100+')');
      rim.setAttribute('stroke',closed?'var(--accent)':'currentColor');
    };
  }
  const outline='M-60 -13 L-60 23 Q-60 34 -48 34 H48 Q60 34 60 23 V-13';
  node(group,'path',{d:outline,stroke:'currentColor','stroke-width':9});
  node(group,'path',{d:outline,stroke:'var(--route-bed)','stroke-width':5});
  node(group,'path',{d:'M-45 41 H45',stroke:'currentColor','stroke-width':3,opacity:.38});
  const jaws=[-1,1].map(side=>node(group,'path',{d:'M'+(side*66)+' -12 V7 L'+(side*59)+' 14',stroke:'var(--accent)','stroke-width':6}));
  return (x,y,diameter,closed)=>{
    group.setAttribute('transform','translate('+x+' '+y+') scale('+diameter/100+')');
    jaws.forEach((jaw,i)=>jaw.setAttribute('transform','translate('+((i?1:-1)*(closed?-8:3))+' 0)'));
  };
}

export function createReceivingGuide(article,scene,previous,width,height,sampler,makeTray) {
  const ns='http://www.w3.org/2000/svg', svg=document.createElementNS(ns,'svg');
  svg.setAttribute('class','route-guide');svg.setAttribute('viewBox','0 0 '+width+' '+height);
  svg.setAttribute('aria-hidden','true');article.append(svg);
  const tray=makeTray(svg,scene.receiverFixture), subject=scene.objects[0];
  const old=scene.link.carry.includes(subject.id)?previous?.objects.find(obj=>obj.id===(subject.matchFrom??subject.id)):null;
  const start=old?sampler.poseIn(previous,old,previous.frames-1):null;
  const label=document.createElement('span');label.className='route-name route-arrived';
  label.dataset.pixeloopRead='';
  label.textContent=scene.lines[0]??'';article.append(label);
  return frame=>{
    const pose=sampler.poseIn(scene,subject,frame,previous);
    const u=Math.min(1,Math.max(0,frame/(scene.link.frames||1))), p=u*u*(3-2*u);
    const mix=k=>start?start[k]+(pose[k]-start[k])*p:pose[k];
    const x=mix('x')*width,y=mix('y')*height,diameter=mix('size')*Math.min(width,height);
    tray(x,y,diameter,true);
    label.style.left=(x/width*100)+'%';label.style.top=((y+diameter*.57)/height*100)+'%';
    label.style.transform='translateX(-50%)';
  };
}

// The guide is derived from the four editable poses of the moving subject.
export function createRouteGuide(article, scene, width, height, makeTray) {
  const ns='http://www.w3.org/2000/svg';
  const el=(parent,tag,attrs={})=>{
    const node=document.createElementNS(ns,tag);
    for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
    parent.append(node);
    return node;
  };
  const size=Math.min(width,height);
  const svg=el(article,'svg',{class:'route-guide',viewBox:'0 0 '+width+' '+height,'aria-hidden':true});
  const [origin,detector,fork,bend,end]=[scene.objects[0],...scene.objects[0].keyframes].map(p=>({x:p.x*width,y:p.y*height,frame:p.frame}));
  const opposite={x:end.x,y:fork.y},direction=Math.sign(end.x-origin.x);
  const points=path=>path.map(p=>p.x+','+p.y).join(' ');
  const path=(list,color,weight,extra={})=>el(svg,'polyline',{points:points(list),fill:'none',stroke:color,
    'stroke-width':weight,'stroke-linecap':'round','stroke-linejoin':'round',...extra});
  const accent='var(--accent)',metal='currentColor';
  const armLength=Math.min(Math.hypot(bend.x-fork.x,bend.y-fork.y)*.90,Math.abs(opposite.x-fork.x)*.72,size*.24);
  const socket=to=>{
    const distance=Math.hypot(to.x-fork.x,to.y-fork.y);
    return {x:fork.x+(to.x-fork.x)*armLength/distance,y:fork.y+(to.y-fork.y)*armLength/distance};
  };
  const branches=[[origin,detector,fork],[socket(bend),bend,end],[socket(opposite),opposite]];
  for (const route of branches) path(route,metal,size*.075,{'stroke-opacity':.20});
  for (const route of branches) {
    path(route,'var(--route-bed)',size*.062);
    path(route,metal,size*.035,{'stroke-opacity':.31,'stroke-linecap':'butt','stroke-dasharray':size*.003+' '+size*.017});
  }
  const active=path(branches[1],accent,size*.005,{'stroke-opacity':0});
  const tray=makeTray(svg,scene.receiverFixture);
  const d=size*.024;
  path([{x:opposite.x-direction*d,y:opposite.y-d*.6},opposite,{x:opposite.x-direction*d,y:opposite.y+d*.6}],metal,size*.005);
  const signal=el(svg,'g',{});
  const ry=size*.078;
  for(const y of [detector.y-ry,detector.y+ry]) {
    el(signal,'rect',{x:detector.x-size*.025,y:y-size*.016,width:size*.05,height:size*.032,rx:size*.008,fill:metal});
  }
  const beam=el(signal,'line',{x1:detector.x,x2:detector.x,y1:detector.y-ry,y2:detector.y+ry,
    stroke:accent,'stroke-width':size*.005,'stroke-dasharray':size*.009+' '+size*.005});
  const arm=el(svg,'g',{});
  const plate=el(arm,'g',{transform:'scale('+direction+' 1)'});
  const a=armLength,thick=size*.025;
  el(plate,'path',{d:'M'+(-thick)+' '+(-thick*.55)+' Q0 '+(-thick*1.2)+' '+(a*.24)+' '+(-thick*.86)+
    ' L'+(a*.94)+' '+(-thick*.36)+' L'+a+' 0 L'+(a*.94)+' '+(thick*.6)+' L'+(a*.18)+' '+thick+
    ' L'+(-thick)+' '+(thick*.54)+' Z',fill:metal,stroke:'var(--route-bed)','stroke-width':size*.008,'stroke-linejoin':'round'});
  el(plate,'path',{d:'M'+(a*.2)+' 0 L'+(a*.9)+' 0',stroke:accent,'stroke-width':size*.012,'stroke-linecap':'round'});
  el(plate,'circle',{cx:a*.90,cy:0,r:size*.013,fill:accent,stroke:'var(--route-bed)','stroke-width':size*.004});
  el(plate,'circle',{cx:0,cy:0,r:size*.016,fill:'var(--route-bed)',stroke:metal,'stroke-width':size*.005});
  const name=(text,p,position)=>{
    const label=document.createElement('span');
    label.className='route-name';
    label.dataset.pixeloopRead='';
    label.textContent=text;
    label.style.left=p.x/width*100+'%';
    label.style.top=(p.y+position*size*.10)/height*100+'%';
    label.style.transform=position<0?'translate(-50%,-100%)':'translateX(-50%)';
    article.append(label);
    return label;
  };
  name(scene.lines[0],detector,-1);
  const selectedPosition=Math.sign(end.y-fork.y);
  const dockLabel=scene.receiverFixture==='shelf'&&selectedPosition<0?{x:end.x,y:end.y-size*scene.objects[0].keyframes[3].size*.85}:end;
  const selected=name(scene.lines[1],dockLabel,selectedPosition);
  name(scene.lines[2],opposite,Math.sign(fork.y-end.y));
  const angle=Math.atan2(bend.y-fork.y,(bend.x-fork.x)*direction);
  return frame=>{
    const switchFrames=Math.ceil((fork.frame-detector.frame)*2/3);
    const t=Math.min(1,Math.max(0,(frame-detector.frame)/switchFrames));
    const theta=angle*t*t*(3-2*t);
    arm.setAttribute('transform','translate('+fork.x+' '+fork.y+') rotate('+(theta*direction*180/Math.PI)+')');
    beam.setAttribute('opacity',frame>=detector.frame?'1':'.32');
    signal.setAttribute('color',frame>=detector.frame?accent:'inherit');
    active.setAttribute('stroke-opacity',String(.5*Math.min(1,Math.max(0,(frame-fork.frame)/(bend.frame-fork.frame)))));
    const arrived=frame>=end.frame;
    tray(end.x,end.y,scene.objects[0].keyframes[3].size*size,arrived);
    selected.classList.toggle('route-arrived',arrived);
  };
}
