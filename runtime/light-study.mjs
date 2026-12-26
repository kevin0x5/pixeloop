// Triangular prism in the plane of the rays. Indices span an exaggerated
// range for legibility. The light front advances in explanatory time.
export function dispersion(u){
  const rad=Math.PI/180;
  const tilt=30*rad;
  const n=1.49+.13*(.54*u+.46*u*u);
  const incidence=-23*rad;
  const internal=tilt+Math.asin(Math.sin(incidence-tilt)/n);
  const emergent=Math.asin(n*Math.sin(internal+tilt))-tilt;
  const slope=Math.tan(internal);
  const x=154*(Math.sqrt(3)+slope)/(Math.sqrt(3)-slope);
  const exit=[x,(x+154)*slope];
  const at=distance=>[distance,exit[1]+(distance-x)*Math.tan(emergent)];
  return {n,entry:[-154,0],exit,at,internal,incidence,emergent};
}

export function drawSpectrum({ctx:g,width:w,height:h,portrait,ease,ramp,linear,radial,path,ellipse,glow,line,seed},p){
  const forward=ease(p,.08,.39),wide=ease(p,.475,.815);
  const zoom=1+.52*forward-.58*wide+.042*ease(p,.8,1);
  const unit=Math.min(w/(portrait?1200:1600),h/900)*zoom;
  g.fillStyle=linear(0,0,w,h,'#050913','#091425','#030610');
  g.fillRect(0,0,w,h);
  g.translate(w*((portrait?.51:.532)+.06*forward-.114*wide),h*((portrait?.55:.50)+.056*forward-.064*wide));
  g.scale(unit,unit);
  glow(13,14,554,'#1646727a');
  glow(-155,40,301,'#1c596945');
  const dy=19*Math.sin(.4+p*2.7);
  const apex=-154*Math.sqrt(3),base=apex+255*Math.sqrt(3);
  const front=`M0 ${apex}L255 ${base}H-255Z`;
  const depth=48+dy,edgeY=-42+dy;
  const back=`M${depth} ${apex+edgeY}L${255+depth} ${base+edgeY}H${-255+depth}Z`;
  g.save();g.scale(1,.17);
  glow(5,1133,530,'#3aa8df43');glow(-14,1100,338,'#62e7fc70');
  ellipse(12,1140,382,85,'#020413ba');
  g.restore();
  for(let i=0;i<166;i++){
    const x=seed(i)*2100-1050+Math.cos(i*23)*65*p,y=seed(i+98)*1270-640-32*p;
    ellipse(x,y,.38+seed(i+1)*1.2,.38+seed(i+1)*1.2,'#e2fcff'+(31+Math.floor(73*seed(i+9))).toString(16));
  }
  path(back,linear(-144,base,121,apex,'#407cb746','#b5edff10','#6bcbff3d'),'#a3ddff8a',1);
  path(`M0 ${apex}l${depth} ${edgeY}L${255+depth} ${base+edgeY}L255 ${base}Z`,
    linear(16,apex,259,base,'#b9edff95','#2c5986b4','#b8e5ff39','#5b86c380','#83d7ffb5'),'#c3f9ff98',1.5);
  path(`M-255 ${base}l${depth} ${edgeY}h510L255 ${base}Z`,
    linear(0,base+edgeY,0,base,'#ace9ff44','#16305184','#d8fafe86'),'#c6ebffe8',1.2);
  path(front,linear(-214,134,144,-140,'#438cb257','#86cef822','#093b6229','#bbe4ff6a','#14304e99'),'#e5faff',2.35);
  g.save();g.clip(new Path2D(front));
  const glint=-375+760*ease(p,-.2,.8);
  g.fillStyle=linear(glint-140,0,glint+80,96,'#def6ff00','#d5f7ff2d','#e4ffff04','#fcffff00');
  g.fillRect(-260,apex,520,490);
  for(let i=0;i<4;i++){
    g.save();g.translate(0,-3*i);g.scale(1-.014*i,1-.014*i);
    path(front,null,'#8df6ff33',.85);g.restore();
  }
  g.restore();
  line([0,apex],[depth,apex+edgeY],'#f8ffff',2);
  line([-252,base-2],[249,base-2],'#e8ffff88',1.7);
  const beam=dispersion(0);
  const first=-Math.min(812,.405*w/unit);
  const x=first+(-154-first)*ramp(p,0,.205);
  const start=[-1250,(-1250+154)*Math.tan(beam.incidence)];
  const head=[x,(x+154)*Math.tan(beam.incidence)];
  g.globalCompositeOperation='lighter';
  for(const [size,ink] of [[62,'#72afee08'],[26,'#8fdaff11'],[12,'#bceeff39'],[4.2,'#f6ffff']])
    line(start,head,ink,size);
  glow(...head,88,'#acf6ff65');glow(...head,21,'#feffffbf');
  const colors=['#ff4d33','#ff8a26','#ffda48','#7ffc79','#28ebdb','#379aff','#8355ff','#af42ff'];
  const inside=ramp(p,.205,.494),outside=ramp(p,.494,.817);
  const tip=165+1100*outside;
  if(inside>0){
    const at=(u,far)=>{
      const r=dispersion(u);
      return far?r.at(tip):[r.entry[0]+(r.exit[0]-r.entry[0])*inside,r.exit[1]*inside];
    };
    // Contiguous fans, without separate coloured rays before entry.
    for(let i=0;i<colors.length;i++){
      const lo=i/colors.length,hi=(i+1)/colors.length,col=colors[i];
      const a=at(lo,false),b=at(hi,false);
      path(`M-154 0L${a}L${b}Z`,col+'79',col+'58',1);
      if(outside>0){
        const c=at(lo,true),d=at(hi,true);
        const fade=linear(a[0],0,tip,0,col+'d8',col+'d2',col+'ac',col+'42');
        path(`M${a}L${c}L${d}L${b}Z`,fade,col+'66',1.5);
        line(a,c,col+'18',13);
        glow(...c,35,col+'6b');
      }
    }
    for(const u of [0,.5,1]){
      const q=at(u,false);
      glow(...q,60,'#a4dbff23');glow(...q,15,'#ecfeff53');
    }
  }
  for(let i=0;i<78;i++){
    const k=(seed(i+70)+p*.87)%1;
    const q=-1030+876*k;
    if(q<x)ellipse(q,(q+154)*Math.tan(beam.incidence)+26*(seed(i)-.5),.85,.85,'#d4f7ff9a');
    if(outside>0&&q+1210<tip){
      const [a,b]=dispersion(seed(i+12)).at(q+1210);
      ellipse(a,b,1.85,.9,'#fffdeeb0');
    }
  }
  g.globalCompositeOperation='source-over';
  const corner=radial(0,0,Math.max(w,h)/unit,'#00000000','#00020800','#000209a8');
  g.fillStyle=corner;g.fillRect(-w/unit,-h/unit,w*2/unit,h*2/unit);
}
