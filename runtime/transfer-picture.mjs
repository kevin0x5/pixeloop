// Overhead tabletop. Surface texture, lighting and cast shadows stay in
// world space while the camera dollies. Everything is a function of time.
export function drawTransfer(world,phase){
  const {ctx:c,width:w,height:h,linear,radial,ellipse,line,seed,cfg,span}=world;
  const stage=world.stage??=transferRig(cfg.transfer,contactRig);
  const clock=world.clock??=contactClock(stage.rig.events,cfg.from,cfg.to,span);
  const p=clock(phase);
  const {scale,project,world:bodies,vertical}=stage.view(p,w,h,cfg.clean);
  const {radius,far}=stage,ball=cfg.transfer.shape==='ball',r=radius*scale;
  const tau=2*Math.PI,origin=project(0,0);
  const center=project((far-radius)*.47,0);
  const field=Math.max(w,h);
  const fill=paint=>{c.fillStyle=paint;c.fillRect(0,0,w,h);};
  const disc=(x,y,size,paint,edge,l)=>ellipse(x,y,size,size,paint,edge,l);
  const arc=(x,y,size,a,b,style,weight)=>{
    c.beginPath();c.arc(x,y,size,a,b);c.strokeStyle=style;c.lineWidth=weight;c.stroke();
  };
  fill(radial(center.x,center.y,field*.68,...(ball?
    ['#267369','#155851','#083a39','#031e23']:['#375b71','#1f3d54','#102737','#081827'])));
  // Broad window lights, with one soft mullion and a narrow rim.
  const drift=(p-.5)*r*.55;
  const lx=center.x+drift,ly=center.y;
  fill(linear(lx-field*.46,ly-field*.24,lx+field*.46,ly+field*.24,
    '#010d18a8','#06142123','#ffeecc20','#ffedc616','#02162565','#00122865','#fff6d525','#ffedca16','#08152360','#040e1caa'));
  if(!world.grain){
    const tile=document.createElement('canvas');
    tile.width=tile.height=256;
    const g=tile.getContext('2d'),pixels=g.createImageData(256,256);
    for(let i=0;i<256*256;i++){
      const v=seed(i+371);
      pixels.data.set([v<.51?0:255,v<.51?10:254,v<.51?19:241,Math.round(Math.abs(v-.51)*21)],4*i);
    }
    g.putImageData(pixels,0,0);
    world.grain=c.createPattern(tile,'repeat');
  }
  c.save();
  c.translate(origin.x,origin.y);
  c.scale(scale*.54,scale*.54);
  c.fillStyle=world.grain;
  c.fillRect(-origin.x/(scale*.54),-origin.y/(scale*.54),w/(scale*.54),h/(scale*.54));
  c.restore();
  // Engraved reference arcs make the resting positions legible as the
  // lens moves. Keep the contact lanes free of decoration.
  c.save();
  c.translate(origin.x,origin.y);
  if(vertical)c.rotate(Math.PI/2);
  c.scale(r,r);
  const finish=project(far-radius,0);
  const distance=((vertical?finish.y-origin.y:finish.x-origin.x)/r);
  if(distance<0)c.scale(-1,1);
  for(const [x,size] of [[0,1.38],[Math.abs(distance),2.66]]){
    arc(x,0,size,0,tau,'#fce8b13d',.012);
    arc(x,0,size+.087,0,tau,'#ffefcf1c',.008);
    for(let i=0;i<64;i++){
      const a=tau*i/64,cos=Math.cos(a),sin=Math.sin(a),d=size+(i%8?.041:.13);
      line([x+size*cos,size*sin],[x+d*cos,d*sin],'#fff5c64a',.012);
    }
  }
  c.restore();
  const points=Object.entries(bodies).map(([id,q])=>({...q,...project(q.x,q.y),id,leader:id==='a'}));
  const shadow=(x,y,a,b,colors)=>{
    c.save();c.translate(x,y);c.rotate(.86);c.scale(a,b);
    disc(0,0,1,radial(0,0,1,...colors));c.restore();
  };
  for(const q of points){
    c.save();c.translate(q.x,q.y);c.scale(r,r);
    shadow(ball?.88:.28,ball?1.04:.42,ball?2.1:1.68,1.11,['#010d1bca','#010911b0','#010d1a77','#06171f00']);
    shadow(.11,.16,1.26,1.13,['#00060efc','#00060edf','#000710a5','#00091200']);
    c.restore();
  }
  function sphere(leader,travel,direction){
    const skin=leader?['#ffec98','#ffc145','#e58811','#8e3809','#421806','#92511e']:
      ['#fffef6','#f3ecdb','#ddd6be','#89958a','#234c4e','#447f75'];
    disc(0,0,1,radial(-.41,-.50,1.74,...skin));
    c.save();
    c.clip();
    // An inlaid latitude seen in orthographic projection. Only the
    // visible hemisphere contributes, so the inset rolls under the ball.
    c.save();c.rotate(direction);
    const angle=travel/radius-.85;
    for(let i=-1;i<=1;i++){
      const a=angle+i*.069;
      if(Math.cos(a)<=0)continue;
      c.beginPath();
      for(let j=0;j<=64;j++){
        const b=(j/64-.5)*Math.PI,x=Math.sin(a)*Math.cos(b),y=Math.sin(b);
        if(j)c.lineTo(x,y);else c.moveTo(x,y);
      }
      c.strokeStyle=leader?'#95410b80':'#718a7e75';
      c.lineWidth=(i?.012:.032)*Math.cos(a);c.stroke();
    }
    c.restore();
    disc(0,0,1,radial(0,0,1,'#ffffff00','#ffffff00','#f2fdff00','#dcfff826'));
    c.save();c.translate(-.38,-.53);c.rotate(-.62);
    ellipse(0,0,.32,.18,radial(0,0,.32,'#ffffffe0','#fffefc70','#ffffff00'));
    for(const j of [-1,1]){
      c.beginPath();c.roundRect(j*.068-.059,-.05,.118,.096,.022);
      c.fillStyle='#ffffffdd';c.fill();
    }
    c.restore();
    arc(0,0,.982,.25,1.38,'#c3fff250',.016);
    arc(0,0,.99,3.49,4.86,'#fffdec83',.018);
    c.restore();
  }
  function medal(leader){
    const bevel=linear(-1,-.43,1,.38,...(leader?
      ['#f4a742','#c0741c','#ffe388','#fff0b0','#b46311','#6a3008','#d48e22','#ffca65']:
      ['#b0b5ac','#757b7e','#f2f5e9','#ffffff','#bfc1b4','#55616b','#8b918a','#cecfc3']));
    disc(0,.126,1,linear(-1,0,1,0,...(leader?
      ['#ffd677','#a6661b','#743911','#5e2d0c','#a46a26']:['#dddacc','#a0a8a5','#545d67','#3b4954','#788188'])));
    disc(0,0,1,bevel);
    const face=leader?['#ffdf8d','#e4a344','#f7bd57','#d58a2d','#b96a14']:
      ['#fffcf1','#fffdf4','#eee9d9','#dfdacb','#cbc8bb'];
    disc(0,0,.945,linear(-.66,-.65,.67,.72,...face),'#4e340964',.009);
    if(leader){
      const bands=c.createConicGradient(-.9,0,0);
      ['#ffde8500','#fff5c295','#fff5d300','#743b0f5e','#ffe89a00','#ffedab89','#ffe18900','#91481250','#ffde8500']
        .forEach((color,i)=>bands.addColorStop(i/8,color));
      disc(0,0,.942,bands);
      for(let j=1;j<=65;j++)arc(0,0,.09+j*.012,0,tau,'#91411113',.003);
    }
    arc(0,.013,.806,0,tau,'#fffef3a1',.016);
    arc(0,0,.806,0,tau,leader?'#7f3d1490':'#62696080',.012);
    disc(0,0,.129,bevel,'#5d3e245f',.01);
    disc(0,0,.097,leader?'#774312':'#25445a');
    arc(0,0,.98,3.33,5.01,'#fff9debd',.022);
    arc(0,0,.98,.18,1.81,'#31313c40',.02);
  }
  for(const q of points){
    c.save();c.translate(q.x,q.y);c.scale(r,r);
    if(ball){
      // A deflected ball rolls in its own direction, not the cue ball's.
      const along=q.leader?1:stage.roll[q.id].vx,across=q.leader?0:stage.roll[q.id].vy,sign=distance<0?-1:1;
      sphere(q.leader,q.travel,vertical?Math.atan2(sign*along,across):Math.atan2(across,sign*along));
    }else medal(q.leader);
    // Local occlusion grows continuously on approach, then recedes.
    c.beginPath();c.arc(0,0,1,0,tau);c.clip();
    for(const b of points){
      if(b===q)continue;
      const x=(b.x-q.x)/r,y=(b.y-q.y)/r,d=Math.hypot(x,y);
      if(d>=2.8)continue;
      c.globalAlpha=Math.max(0,Math.min(1,(2.8-d)*1.25));
      disc(x/d*1.19,y/d*1.19,.64,radial(x/d*1.19,y/d*1.19,.64,'#07101b8a','#15232a35','#11192800'));
    }
    c.restore();
  }
  fill(radial(w/2,h/2,Math.hypot(w,h)*.59,'#020c1700','#020c1700','#020c1709','#020c175a'));
}
