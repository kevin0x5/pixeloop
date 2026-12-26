// The liquid and contact ripples use one world position and one impact
// clock. The camera can follow the falling drop without moving the cup.
export function drawPour({ctx:g,width:w,height:h,portrait,ease,ramp,linear,radial,path,line,ellipse,seed,glow,impacts},p){
  const close=ease(p,.146,.328)-ease(p,.665,.865);
  const scale=Math.min(w/(portrait?885:1580),h/(portrait?1175:900));
  const sun=w*(portrait?.265:.31)-p*w*.034;
  const horizon=h*(portrait?.40:.39);
  g.fillStyle=linear(0,0,0,h,'#b8d9ce','#ffdeb4','#f7b870','#1a594f','#123032');
  g.fillRect(0,0,w,h);
  glow(sun,horizon-60*scale,350*scale,'#fff0a8c4');
  ellipse(sun,horizon-62*scale,106*scale,106*scale,'#fffbda');
  // Distant ridges slide more slowly than the foreground trees.
  for(let j=0;j<5;j++){
    const color=['#dc9769','#bd8264','#697e6c','#31635a','#133f39'][j];
    const shift=(34*p+close*6)*(j+1);
    const ridge=x=>horizon+(j*64+58*Math.sin(x*.007+2.2*j)+22*Math.cos(x*.013+j)+
      10*Math.sin(x*.029+2*j)+4*Math.cos(x*.091+j*4))*scale;
    g.beginPath();g.moveTo(0,h);
    for(let x=-160;x<w/scale+400;x+=4)g.lineTo((x-shift)*scale,ridge(x));
    g.lineTo(w,h);g.fillStyle=color;g.fill();
    if(j>1)for(let i=0;i<220;i++){
      const x=i*14-155+seed(i+31)*7;
      const size=(8+seed(i+j*160)*13)*(j-1);
      g.save();g.translate((x-shift)*scale,ridge(x)+2*scale);g.scale(size*scale,size*scale);
      path('M0 -1L.14 -.55H.065L.22 -.22H.13L.27 .2H-.27L-.13 -.22H-.22L-.065 -.55H-.14Z',color);
      g.restore();
    }
    if(j<4){g.fillStyle=linear(0,horizon,0,h,'#ffe29d00','#ffe1b082');g.fillRect(0,0,w,h);}
  }
  g.save();
  const zoom=scale*(1+.05*p+close*.94);
  const x=w*((portrait?.505:.675)-.032*close),y=h*(portrait?.543:.476)-close*103*zoom;
  g.translate(x,y);g.scale(zoom,zoom);
  const wood=linear(0,289,0,560,'#e09959','#b86138','#7a341f','#48291f');
  g.fillStyle=wood;g.fillRect(-2200,288,4400,1800);
  for(let i=0;i<95;i++){
    const x=seed(i+19)*2400-1530,s=294+seed(i+200)*460;
    line([x,s],[x+80+seed(i)*390,s],i%2?'#562c2240':'#fcc07942',seed(i+212)*3+.4);
  }
  ellipse(78,368,467,54,'#44221ec9');
  const brass=linear(-279,0,-233,0,'#4b2923','#af6b36','#fff0b6','#a05429','#402117');
  ellipse(-70,352,321,65,'#43251d');
  ellipse(-70,343,321,62,linear(-390,0,230,0,'#fbe1a1','#a04f23','#482421','#d68549'));
  ellipse(-70,337,320,59,'#2e3933');
  ellipse(-66,336,302,49,'#202c28','#ffc0738c',1.8);
  path('M-270 332V-119Q-270 -151 -234 -151H-98',null,'#3c2119',43);
  path('M-266 331V-119Q-266 -145 -230 -145H-98',null,brass,36);
  ellipse(-265,330,32,9,'#c0874f');
  const glass=linear(-170,0,172,0,'#fff7d3e8','#f9f8ea55','#642c1536','#fbffe029','#edf3ffee','#65230d96');
  // Glass handle behind the liquid, then the back rim and the body.
  path('M137 158C285 106 248 266 122 266',null,'#ffeec9b5',26);
  path('M137 155C285 100 248 263 122 263',null,'#673d2682',14);
  path('M160 143C263 116 246 232 160 251',null,'#fff4c9',3);
  const cup='M-174 116Q-165 255 -130 312C-112 348 112 348 130 312Q165 255 174 116Z';
  path(cup,glass,'#fff3d9df',4);
  ellipse(0,116,174,37,'#fce6b435','#fff9de',4);
  ellipse(0,310,133,28,'#36191083','#ffefbfbc',4);
  const level=t=>296-9*ease(t,impacts[0],.48)-108*ease(t,.482,.726)-4*ease(t,.726,impacts.at(-1));
  const ly=level(p),rw=135+(.176*(296-ly));
  const fill=ease(p,impacts[0]-.001,impacts[0]+.022);
  if(fill>0){
    g.save();g.clip(new Path2D(cup));g.globalAlpha=fill;
    g.globalAlpha*=ease(p,.35,.51);
    g.fillStyle=linear(-160,ly,155,ly,'#b73e13','#da641d','#63220f','#39150d','#9e4418');
    g.fillRect(-180,ly,360,301-ly);
    ellipse(0,301,144,27,'#451a12');
    g.globalAlpha=fill;
    const radius=12+(rw-12)*ease(p,.344,.495);
    ellipse(0,ly,radius,radius*.17,radial(0,ly,rw,'#37150a','#5f210b','#a24d1c'),'#faa95f',4);
    for(let i=0;i<60;i++){
      const a=i*4.02,b=seed(i+256)*.16+.82;
      ellipse(Math.cos(a)*radius*b,ly+radius*.16*b*Math.sin(a),seed(i+17)*4+1,1.5,'#f09f46b3');
    }
    for(const t of impacts){
      const u=ramp(p,t,t+.062);
      if(!u||u===1)continue;
      g.globalAlpha=(1-u)*.95;
      ellipse(0,ly,4+126*u,2+21*u,null,'#ffe0a1',3.4);
      ellipse(0,ly,6+77*u,2+12*u,null,'#de7228',2.4);
      if(u<.58)ellipse(0,ly-6,9,16*Math.sin(u/.58*Math.PI),'#99431b');
    }
    g.restore();
  }
  path('M-164 128 Q-156 250 -119 309Q-128 261 -133 137Z','#fff3bd58');
  path('M150 141Q144 240 113 306',null,'#fffbd59a',9);
  path('M-174 116C-168 164 168 164 174 116',null,'#fff8dc',5);
  // Porcelain fluting follows the taper of the filter.
  const vessel='M-194 -261H194L68 -41Q63 -29 50 -28H-50Q-63 -29 -68 -41Z';
  path(vessel,linear(-180,0,172,0,'#a94528','#f3844d','#cb4b25','#a5321b','#692414'),'#612514',3);
  g.save();g.clip(new Path2D(vessel));
  for(let i=-9;i<=9;i++){
    const x=Math.sin(i/10*Math.PI/2);
    path(`M${196*x} -248 Q${186*x} -199 ${52*x-15} -21`,null,'#73251294',11);
    path(`M${196*x+6} -248 Q${186*x+6} -199 ${52*x-9} -21`,null,'#ffb669b3',6);
  }
  g.restore();
  ellipse(0,-261,199,44,'#fff3d0','#d97842',5);
  ellipse(0,-260,180,35,'#6e3a20');
  const bloom=ease(p,.118,.245);
  ellipse(0,-253-bloom*8,149,22+bloom*10,radial(0,-253,160,'#441b10','#aa581f','#391f14'));
  for(let i=0;i<97;i++){
    const a=seed(i)*6.283,r=seed(i+100)*.94;
    ellipse(145*r*Math.sin(a),-253-8*bloom+22*r*Math.cos(a),1+seed(i+22)*4,1.45,i%3?'#2b1d11ac':'#ffc282cf');
  }
  ellipse(0,-65,121,17,'#742416');
  ellipse(0,-70,122,14,linear(-114,0,121,0,'#e86233','#ffc987','#843013'));
  ellipse(0,-30,57,8,'#391d0e');
  path('M-265 -129Q-213 -118 -128 -118C-109 -71 114 -71 139 -114',null,'#55351e',21);
  path('M-264 -133Q-213 -122 -127 -122C-109 -75 114 -75 139 -118',null,
    linear(-230,0,135,0,'#ffe59c','#9f5d23','#ffdb8b','#a35620','#6a301a'),13);
  // A thin continuous pour does most of the filling between discrete
  // drops. Break the tail from the spout before it reaches the pool.
  const tip=ramp(p,.45,.494),tail=ramp(p,.673,.712);
  if(tip>0&&tail<1){
    const top=-30+(ly+30)*tail*tail,bottom=-30+(ly+30)*tip*tip;
    const width=4+2.8*Math.sin((p-.45)*12);
    const stream=linear(-width,0,width,0,'#9d471b','#351107','#77300e','#e38327');
    path(`M${-width} ${top}L${width} ${top} Q2 ${(bottom+top)/2} 5 ${bottom}H-5Q-3 ${(bottom+top)/2} ${-width} ${top}Z`,stream);
    if(tip===1){
      ellipse(0,ly,12,3,'#e69345');
      for(let i=0;i<3;i++){
        const u=(p*12+i/3)%1;
        g.save();g.globalAlpha=(1-u)*.64;
        ellipse(0,ly,u*88,15*u,null,'#ffcb8c',2);g.restore();
      }
    }
  }
  for(const t of impacts){
    const u=ramp(p,t-.062,t-.04),fall=ramp(p,t-.04,t);
    if(!u||fall===1)continue;
    const dy=-30+18*u+(level(t)+12)*fall*fall;
    if(fall<.1)path(`M-7 -31Q0 ${dy} 7 -31Z`,'#482010');
    ellipse(0,dy,u*9.4,u*(11+6*fall),'#6b260c','#fc9c49',1.4);
    ellipse(-3,dy-3,u*2.1,u*4,'#ffc172');
  }
  if(p<.62){
    const k=ease(p,0,.077)-ease(p,.465,.62);
    const tipX=91+36*Math.cos(34*p)+420*(1-k),tipY=-344-240*(1-k);
    g.save();g.translate(tipX,tipY);
    path('M-11 2Q20 -101 121 -48C225 14 188 49 345 15L810 -65V75L345 130Q228 142 179 49C116 -47 58 -78 14 6Z',
      linear(0,-75,0,90,'#162624','#2f4541','#101d1b','#0a1311'),'#d4a153',2);
    path('M-6 1Q27 -96 119 -42C217 21 210 73 286 60',null,'#fce7bc7a',4);
    ellipse(0,3,14,5,'#182523','#ffc586',3);g.restore();
    const v=ramp(p,.074,.118),end=ramp(p,.422,.461),tx=11+56*Math.cos(34*p);
    if(v>0&&end<1){
      const bend=t=>[tipX+(tx-tipX)*t,tipY+(6+(-259-tipY)*t*t)];
      for(let j=0;j<25;j++){
        const a=bend(end+(v-end)*j/25),b=bend(end+(v-end)*(j+1)/25);
        line(a,b,'#b2e5e9b1',11-j*.16);line([a[0]-2,a[1]],[b[0]-2,b[1]],'#fff9e1',2.7);
      }
      if(v===1)ellipse(tx,-255,23+5*Math.sin(90*p),5,null,'#ffe09c',2.4);
    }
  }
  for(let i=0;i<5;i++){
    const a=i*1.68+p*31;
    g.save();g.globalAlpha=.17+.12*Math.cos(a);
    const x=(i-2)*32+9*Math.sin(a),y=p<.645?-283:ly-20;
    if(p<.645||p>.694){
      g.globalAlpha*=p<.645?1-ease(p,.48,.645):ease(p,.694,.81);
      path(`M${x} ${y}c-22 -43 ${60*Math.sin(a)} -78 3 -144`,null,
        linear(0,y,0,y-144,'#fff7c5','#fffef4','#fff7d300'),4+i);
    }
    g.restore();
  }
  g.restore();
}
