// Both the painter and the review sample this function. A review does
// not need to paint a frame or advance the solver to inspect it.
export function rigidPose(world,phase){
  const {cfg,span,width,height}=world;
  const stage=world.stage??=getRigidStudy(cfg.rigid);
  const clock=world.clock??=contactClock(stage.events,cfg.from,cfg.to,span);
  return stage.view(clock(phase),width,height,cfg.clean);
}

export function registerRigid(book){
  const spans=new Map();
  function sample(t){
    const {width,height,fps,plan}=book;
    const frame=Math.min(plan.scenes.at(-1).endFrame-1,Math.max(0,Math.floor(t*fps+1e-7)));
    const scene=plan.scenes.find(s=>s.endFrame>frame);
    const cfg=scene?.continuous;
    if(cfg?.motif!=='rigid')return {};
    const span=Math.max(1,scene.frames-Math.max(1,scene.holdFrames??0));
    if(!spans.has(scene))spans.set(scene,{width,height,cfg,span});
    const u=Math.min(1,(frame-scene.startFrame)/span);
    const {world,project,scale,sign}=rigidPose(spans.get(scene),u===1?cfg.to:cfg.from+u*(cfg.to-cfg.from));
    const positions={},bounds={};
    for(const [id,p] of Object.entries(world)){
      if(p.fixed)continue;
      const {x,y}=project(p.x,p.y);
      const depth=p.width?(cfg.rigid.arrangement==='tower'?.21:.155)*.28:0;
      const rx=scale*(p.width?p.halfWidth+depth:p.radius);
      const ry=scale*(p.height?p.halfHeight*.96+depth:p.radius);
      positions[id]={...p,x:p.x*sign,angle:p.angle*sign,spin:p.spin*sign,vx:p.vx*sign};
      bounds[id]=[x-rx,y-ry,2*rx,2*ry];
    }
    return {positions,bounds};
  }
  window.pixeloopWorldAt=t=>sample(t).positions??{};
  window.pixeloopSubjectBounds=t=>sample(t).bounds??{};
}

// Project the contact plane and the visible faces of each piece separately.
// A light fixed in the room catches the changing face normals as blocks fall.
export function drawRigid(world,phase){
  const {ctx:c,width:w,height:h,linear,radial,ellipse,line,seed,cfg}=world;
  const {world:bodies,scale:s,project,floor,sign}=rigidPose(world,phase);
  const {stage}=world;
  const {ball,ramp}=bodies,tower=cfg.rigid.arrangement==='tower';
  const point=(x,y,z=0)=>{const p=project(x,y,z);return [p.x,p.y];};
  const poly=(points,fill,edge,width)=>{
    c.beginPath();for(const p of points)c.lineTo(...p);c.closePath();
    c.fillStyle=fill;c.fill();
    if(edge){c.strokeStyle=edge;c.lineWidth=width;c.stroke();}
  };
  const wash=fill=>{c.fillStyle=fill;c.fillRect(0,0,w,h);};
  const shade=(x,y,rx,ry,color)=>{
    c.save();c.translate(x,y);c.scale(rx,ry);
    c.fillStyle=radial(0,0,1,color,'#02120f00');c.fillRect(-1,-1,2,2);c.restore();
  };
  const horizon=floor-s*.46,unit=Math.max(w,h);
  const key=project(.24,-1.5);
  wash(linear(0,0,0,horizon,'#06171e','#0d343d','#326463'));
  wash(radial(key.x,horizon,unit*.58,'#caf6cb4d','#8ce3d325','#12232d00'));
  // Soft daylight across the wall.
  wash(linear(w*.16,-h*.23,w*.94,h*.33,'#09212d70','#163b4700','#dcfff71c','#1b414a19','#08172075'));
  c.fillStyle=linear(0,horizon-s*.09,0,horizon+s*.06,'#24494400','#214844ab','#183435');
  c.fillRect(0,horizon-s*.09,w,s*.15);
  c.fillStyle=linear(0,horizon,0,h,'#193734','#346661','#1d4a4c','#103239','#0c252d');
  c.fillRect(0,horizon,w,h-horizon);
  c.save();c.beginPath();c.rect(0,horizon,w,h-horizon);c.clip();
  wash(radial(key.x,floor,unit*.48,'#83b7aa42','#16383a00'));
  for(let i=0;i<320;i++){
    const y=horizon+seed(i+71)*(h-horizon),x=seed(i+19)*w;
    line([x,y],[x+seed(i+640)*s*.67,y],'#ebfffa09',.0017*s);
  }
  c.restore();
  const [base]=point(0,0);
  shade(base-sign*s*1.64,floor,2.34*s,.25*s,'#010810d8');
  const local=(b,x,y,z=0)=>{
    const a=Math.cos(b.angle),k=Math.sin(b.angle);
    return point(b.x+x*a-y*k,b.y+x*k+y*a,z);
  };
  const rampLeft=local(ramp,-ramp.width/2,-ramp.height/2);
  const lip=local(ramp,0,-ramp.height/2);
  const left=point(-ramp.width*Math.cos(ramp.angle),0,.33);
  const tip=point(0,0,.33),top=local(ramp,-ramp.width/2,-ramp.height/2,.33);
  poly([top,tip,left],linear(0,top[1],0,tip[1],'#31565b','#0c242d','#06171f'));
  poly([local(ramp,-ramp.width/2,-ramp.height/2,-.33),point(0,0,-.33),tip,top],
    linear(...rampLeft,...lip,'#f4f3d9','#a8bdb7','#59756f'),'#dae6d0',.003*s);
  line(top,tip,'#fff3c8',s*.01);
  line([top[0],top[1]+s*.048],[tip[0]-sign*s*.11,tip[1]],'#86a9a37a',s*.006);
  for(const id of stage.ids){
    const b=bodies[id],alt=Math.max(0,-b.y-b.halfHeight),[x,y]=point(b.x,0);
    const spread=s*(b.halfWidth+.16+alt*.26);
    shade(x+.23*s*(alt+b.halfHeight),y,s*.19+spread,s*.114,'#0015198c');
    shade(x,y+.02*s,spread,s*.092,'rgba(0,8,13,'+.88/(1+alt*7)+')');
    c.save();c.globalAlpha=.08/(1+alt*5);
    c.fillStyle=linear(x,y,x,y+s*.38,'#ffce82','#fcbc7800');
    c.fillRect(x-spread*.56,y,spread*1.12,.38*s);c.restore();
  }
  function block(id,i,frontOnly){
    const b=bodies[id],dx=b.width/2,dy=b.height/2,d=tower?.21:.155;
    const face=z=>[[-dx,-dy],[dx,-dy],[dx,dy],[-dx,dy]].map(([x,y])=>local(b,x,y,z));
    const front=face(d),back=face(-d),red=tower?i%3===0:i===stage.ids.length-1;
    const contour=red?'#8d3827':'#b89364';
    if(!frontOnly)for(let j=0;j<4;j++){
      const k=(j+1)%4;
      const a=b.angle+j*Math.PI/2,nx=Math.sin(a),ny=-Math.cos(a);
      if(nx*.28+ny*.28/.96>0)continue;
      const side=[front[j],back[j],back[k],front[k]];
      const warm=red?['#fd9877','#c84821','#711c17']:['#fff6d8','#e3bc7d','#88542f'];
      const color=ny<-.75?warm[0]:ny<-.22?warm[1]:warm[2];
      poly(side,linear(...front[j],...back[j],contour,color,color),contour,s*.002);
    }
    if(!frontOnly)return;
    c.save();
    const [x,y]=local(b,0,0,d);
    c.translate(x,y);c.scale(s*sign,s*.96);c.rotate(b.angle);
    c.beginPath();c.roundRect(-dx,-dy,2*dx,2*dy,.013);
    c.fillStyle=linear(-dx,-dy,dx,dy,...(red?
      ['#ff9161','#e9552e','#b72718']:['#ffefd0','#efce9e','#daa770']));
    c.fill();c.clip();
    for(let k=0;k<23;k++){
      const u=(2*seed(i*41+k)-1)*dx;
      line([u,-dy],[u+.008*Math.sin(k),dy],k%2?'#65341310':'#ffffef1d',.002+seed(k)*.005);
    }
    c.fillStyle='rgba(50,23,12,'+(.06+.09*(1-Math.cos(b.angle)))+')';
    c.fillRect(-dx,-dy,2*dx,2*dy);
    c.strokeStyle=linear(-dx,-dy,dx,dy,'#fff7dccc','#cba27644','#69300888');
    c.lineWidth=.018;c.stroke();
    if(!tower){
      const tint=red?'#ffdfb6':'#503429';
      line([-dx,0],[dx,0],red?'#7119058c':'#88461975',.009);
      for(const half of [-1,1]){
        const n=1+(i+(half>0?2:0))%5;
        for(let j=0;j<n;j++){
          const x=n%2&&j===n-1?0:(j%2?1:-1)*.036;
          const y=half*dy*.5+(x===0?0:(j%2?1:-1)*(j>1?-1:1)*.087);
          ellipse(x,y+.004,.02,.022,'#ffffdbb0');ellipse(x,y,.019,.022,tint);
        }
      }
    }else{
      // An inset ring makes a square's rotation readable even after a half turn.
      ellipse(0,0,.106,.106,null,red?'#fee3bc':'#9c552b',.015);
      ellipse(.04,-.036,.026,.026,red?'#fee3bc':'#9c552b');
    }
    c.restore();
  }
  const {x:bx,y:by}=project(ball.x,ball.y),r=s*ball.radius;
  const slope=ball.x<0?ramp.angle:0;
  const support=Math.min(0,ball.x*Math.tan(ramp.angle));
  const gap=Math.max(0,(support-ball.y)*Math.cos(slope)-ball.radius);
  c.save();c.translate(bx,by+.96*(support-ball.y)*s);
  c.rotate(slope*sign);shade(.18*r,0,1.75*r,.34*r,'#01081191');
  shade(0,0,r,.18*r,'rgba(0,0,4,'+.95/(1+gap*12)+')');c.restore();
  for(const front of [false,true])for(const [i,id] of stage.ids.entries())block(id,i,front);
  // Reflected window, dark horizon, floor bounce and a rotating inlay.
  c.save();c.translate(bx,by);c.scale(r,r);
  c.beginPath();c.arc(0,0,1,0,Math.PI*2);c.clip();
  c.fillStyle=radial(-.29,-.4,1.42,'#ffffe9','#ffdf8d','#cb812a','#894310','#592711','#ffd16a');
  c.fillRect(-1,-1,2,2);
  c.beginPath();c.moveTo(-1,-.08);c.quadraticCurveTo(.11,.27,1,-.08);
  c.lineTo(1,1);c.lineTo(-1,1);c.closePath();
  c.fillStyle=linear(0,.02,0,1,'#2f1509','#873b0b','#e39024','#ffda69','#773608');c.fill();
  c.fillStyle=radial(.08,-.08,1.05,'#fee38500','#fff19500','#ffb62822','#71350655','#ffec9f');
  c.fillRect(-1,-1,2,2);
  c.save();c.rotate(sign*ball.angle);
  ellipse(0,0,.28,.995,null,'#6436129c',.033);
  ellipse(.02,0,.282,.994,null,'#ffffccad',.012);
  ellipse(.59,-.09,.09,.106,'#733a0e','#ffe8a8',.026);
  c.restore();c.rotate(-.46);
  ellipse(-.18,-.66,.45,.105,'#ffffdbba');ellipse(-.27,-.67,.21,.094,'#fffdea');
  ellipse(-.21,-.61,.46,.375,radial(-.21,-.61,.37,'#fffdea99','#fffbdf00'));
  c.restore();
  wash(radial(w*.49,h*.49,unit*.74,'#04101d00','#04101d00','#000b1899'));
}
