const tau=2*Math.PI;
const unit=x=>Math.max(0,Math.min(1,x));

// Retain the air column and its spectrum through a legato fingering.
function flute(note,hz,rate,touch,color,links){
  const {from,to}=links??{};
  const {connected,slur}=note;
  const span=Math.max(1,note.end-note.start);
  const register=.8+.38*unit((hz-260)/540);
  const weights=[1,.29,.155,.081,.05,.03,.016,.008]
    .filter((_,i)=>(i+1)*hz*1.035<rate*.47)
    .map((p,i)=>i?p*(.48+.77*touch)*register:p);
  const fundamental=tau*hz/rate;
  const speed=tau*(4.95+color*.83);
  const depth=(note.vibrato===false?0:note.vibrato?1.33:1)*.0037;
  const driftRate=39/rate;
  let phase=0,vib=tau*color,drift=0;
  const result={value:0,side:0};
  return function sample(elapsed,noise,air,onset){
    if(from&&!elapsed){phase=from.phase;vib=from.vibrato;drift=from.drift;}
    const seconds=elapsed/rate;
    const settle=from?unit(seconds/.037):1;
    const u=unit(elapsed/span);
    const arc=Math.sin(Math.PI*u);
    const ease=unit((seconds-(connected?.018:.082))*5);
    const vibrato=vib+speed*seconds+.22*Math.sin(seconds*6);
    const vibr=Math.sin(vibrato);
    const amount=depth*(from?1:ease)*(.45+.65*arc);
    const width=from?from.width+(amount-from.width)*settle:amount;
    drift+=driftRate*(noise-drift);
    const pressure=.88+.19*arc+.032*ease*vibr+.54*drift;
    let energy=pressure*(slur?1:1-.19*u**4);
    let force=pressure+.09*onset;
    if(from){
      energy=from.energy+(energy-from.energy)*settle;
      force=from.force+(force-from.force)*settle;
    }
    const pitch=1+.042*drift-(connected?0:.014)*onset;
    const step=fundamental*(pitch+width*vibr);
    const change=from?unit(elapsed/(rate*.003)):1;
    const mix=from?unit(elapsed/(rate*.018)):1;
    phase+=change<1?from.step+(step-from.step)*change:step;
    if(to&&elapsed===span-1)Object.assign(to,{energy,force,width,drift,vibrato,phase,step,weights});
    let a=0,b=Math.sin(phase);
    const twiceCos=2*Math.cos(phase);
    let core=b*(weights[0]??0),edge=0;
    for(let n=1;n<weights.length;n++){
      const next=twiceCos*b-a;
      const weight=mix<1?weights[n]*mix+(from.weights[n]??0)*(1-mix):weights[n];
      if(n<3)core+=weight*next*force;
      else edge+=weight*next;
      a=b;b=next;
    }
    const airLevel=.104*(.55+.47*touch+(connected?0:2.65)*onset);
    result.value=(core+edge*force*force+air*airLevel)*energy;
    return result;
  };
}

// A bow supplies energy continuously. A move in pitch sweeps *each*
// harmonic through different, fixed air, plate and bridge resonances.
// Centre frequency, bandwidth in Hz and relative radiated amplitude.
const resonances=[
  [277,25,1.16],[407,33,.68],[466,21,1.23],[536,29,1.08],[603,40,.74],
  [716,43,.48],[828,50,.84],[971,54,.54],[1136,59,.76],[1284,62,.67],
  [1460,80,.63],[1691,83,.95],[1878,111,.72],[2142,102,1.05],
  [2378,133,1.28],[2571,125,1.33],[2868,159,1.16],[3146,141,1.03],
  [3476,189,.81],[3910,231,.54],[4571,330,.42],[5231,462,.24],
];

// The cello's lowest air and plate modes and its much broader upper
// bridge response are independent. A single size ratio makes the low
// strings buzz and barely excites the bridge on the upper string.
const celloModes=[
  [98,12,.87],[111,16,.71],[168,17,.68],[197,15,1.34],[224,22,.75],
  [268,28,.56],[291,24,1.04],[341,28,.66],[395,23,.99],[426,33,.86],
  [497,40,.79],[584,61,.58],[691,44,.88],[776,64,.73],[843,48,.97],
  [952,83,.79],[1104,67,.83],[1276,107,.94],[1458,123,.85],
  [1663,117,1.18],[1850,129,1.04],[2104,158,1.21],[2393,149,.79],
  [2797,203,.63],[3220,215,.41],[3987,305,.29],[4826,370,.14],
];

function soundBox(instrument,rate,desk){
  const cello=instrument==='cello',viola=instrument==='viola';
  const modes=[];
  for(const [centre,width,level] of cello?celloModes:resonances){
    const high=unit((centre-720)/2100);
    const size=viola?.817+.064*high:1;
    const f=centre*size*(1+desk*.013*Math.sin(centre));
    if(f>=.45*rate)continue;
    const w=tau*f/rate,cos=Math.cos(w);
    const alpha=Math.sin(w)*width/(2*centre);
    const k=1/(1+alpha);
    const g=level*(cello?1:viola?1+.13*high:1-.25*high);
    modes.push({cos,alpha,g,b0:alpha*k*g,a1:2*cos*k,a2:(alpha-1)*k,x:0,y:0});
  }
  let x1=0,x2=0;
  const direct=.018;
  return {
    // Evaluate the same filters at the nominal partials once per note.
    // Set a playing level here, never chase the vibrato with a compressor.
    response(f){
      const w=tau*f/rate,cos=Math.cos(w),sin=Math.sin(w);
      let real=direct,imag=0;
      for(const m of modes){
        const a=cos-m.cos,b=m.alpha*sin;
        const scale=m.g*b/(a*a+b*b);
        real+=scale*b;
        imag+=scale*a;
      }
      return real*real+imag*imag;
    },
    tick(input){
      const diff=input-x2;
      x2=x1;x1=input;
      let value=direct*input;
      for(const m of modes){
        const v=m.b0*diff+m.a1*m.x+m.a2*m.y;
        m.y=m.x;m.x=v;
        value+=v;
      }
      return value;
    },
  };
}

// Four harmonic sums span the two contact positions and their pressure
// responses. Tabulate a single cycle, keep hand motion, vibrato, and the
// body on the sample clock. No recorded audio or repeated envelope.
const period=1024;
const sine=Float64Array.from({length:period},(_,i)=>Math.sin(i*tau/period));
function cycle(weights,tilt,contactChange,gain){
  const shape=new Float64Array((period+1)*4);
  for(let i=0;i<weights.length;i++){
    const level=weights[i]*gain,brightness=tilt[i],move=contactChange[i];
    for(let j=1;j<period;j++){
      const v=sine[(j*(i+1))&(period-1)]*level;
      shape[4*j]+=v;
      shape[4*j+1]+=v*brightness;
      shape[4*j+2]+=v*move;
      shape[4*j+3]+=v*move*brightness;
    }
  }
  return shape;
}

function readCycle(table,x,contact,tilt){
  const i=Math.floor(x),p=4*i;
  const a=table[p]+tilt*table[p+1]+contact*(table[p+2]+tilt*table[p+3]);
  const b=table[p+4]+tilt*table[p+5]+contact*(table[p+6]+tilt*table[p+7]);
  return a+(x-i)*(b-a);
}

function bowString(hz,rate,instrument,touch,position,detune,desk,limit,links){
  const {from,to}=links??{};
  const ceiling=Math.min(10800,rate*.46/limit);
  const fundamental=tau*hz/rate*detune;
  const cello=instrument==='cello',viola=instrument==='viola';
  const upper=cello?unit((hz-114)/132):0;
  const radiation=cello?130+upper*131:viola?345:269;
  const treble=cello?2500+upper*1430:viola?3550:5420;
  let body=soundBox(instrument,rate,desk);
  const count=Math.min(48,Math.floor(ceiling/hz));
  const weights=new Float64Array(count),tilt=new Float64Array(count);
  const contactChange=new Float64Array(count);
  let power=0;
  for(let i=0;i<count;i++){
    const n=i+1,f=n*hz;
    const low=1/Math.sqrt(1+(radiation/f)**8);
    const contact=n*position*Math.PI;
    const floor=cello?.16:.33;
    const pick=floor+(1-floor)*Math.abs(Math.cos(contact));
    // A moving contact point changes the balance of individual overtones.
    // Interpolate two nearby bow positions instead of scaling the whole spectrum.
    const next=floor+(1-floor)*Math.abs(Math.cos(contact+n*(cello?.046:.035)*Math.PI));
    contactChange[i]=(next-pick)/(next+pick);
    const loss=Math.exp(-f/(4000+touch*5300))/(1+(f/treble)**4);
    tilt[i]=unit((n-1)*.28+f/4500);
    const bridge=cello?1+upper*1.13*Math.exp(-(((f-1640)/827)**2)):1;
    const amp=low*loss*(pick+next)*.5*(1+(touch-.67)*tilt[i])*bridge/
      n**(cello?1.09-.29*upper:viola?.78:.86);
    weights[i]=amp;
    power+=amp*amp*body.response(f*detune);
  }
  const gain=Math.min(9,1.07/Math.sqrt(.004+power));
  const table=cycle(weights,tilt,contactChange,gain);
  let phase=tau+desk*.87,step=fundamental;
  const change=rate*.013,settle=rate*.033;
  return function sample(speed,pressure,contact,friction,elapsed,last){
    if(from&&!elapsed){
      phase=from.phase;
      body=from.body;
    }
    step=fundamental*speed;
    if(from&&elapsed<change){
      const u=elapsed/change;
      step=from.step+(step-from.step)*(u*u*(3-2*u));
    }
    phase+=step;
    phase-=Math.floor(phase/tau)*tau;
    const x=phase*(period/tau);
    let input=readCycle(table,x,contact,pressure-1);
    if(from&&elapsed<settle){
      const old=readCycle(from.table,x,from.contact,from.pressure-1);
      input=old+(input-old)*(elapsed/settle);
    }
    if(to&&last)Object.assign(to,{phase,step,body,table});
    return body.tick(input+friction*(.77+.23*Math.cos(phase)));
  };
}

// Slow changes in hand position, bow travel and contact are independent
// of the finger vibrato. Keep the state through slurs, including the
// energy already in the body when the next pitch begins.
export function sustainedPlayer(note,instrument,hz,rate,touch,color,links){
  if(instrument==='flute')return flute(note,hz,rate,touch,color,links);
  const {from,to}=links??{};
  const section=instrument==='strings',cello=instrument==='cello';
  const {connected,slide=0,slur}=note;
  const span=Math.max(1,note.end-note.start);
  const bow=note.stroke??1;
  const position=(note.lightBow?.157:.087)+.008*bow+.019*color;
  const glide=!from&&connected?2**(Math.max(-3,Math.min(3,slide))/12)-1:0;
  const limit=1.035+Math.max(0,glide);
  const solo=bowString(hz,rate,instrument,touch,position,1,0,limit,links);
  const left=section&&bowString(hz,rate,instrument,touch,position*.81,.997-.001*color,-1,limit);
  const right=section&&bowString(hz,rate,instrument,touch,position*1.21,1.0038-.001*color,1,limit);
  const speed=tau*((cello?4.41:4.97)+color*.88)/rate;
  const depth=note.vibrato===false?0:note.vibrato?(cello?.0088:.0102):(cello?.0055:.0046);
  const sustained=cello?unit((span/rate-.32)/.76):0;
  const apex=.36+.22*color;
  const driftGain=Math.sqrt(rate/48000);
  // A hand does not reset its motion at a finger change. A slow mean
  // position and a quicker fluctuation modulate the contact independently.
  let positionDrift=0,pressureDrift=0;
  const pressureRate=47/rate,positionRate=8/rate;
  const bowLength=(cello?3.18:2.77)*(1.22-.44*touch+.21*color);
  const passes=section||note.short?1:Math.ceil(span/(rate*bowLength));
  const driftRate=32/rate,grainRate=380/rate;
  const catchRate=(cello?19:26)+8*touch;
  const catchLoss=Math.exp(-catchRate/rate);
  let bite=from?0:1;
  const grainScale=Math.sqrt(rate/48000);
  const slideLoss=Math.exp(-1/(rate*.012));
  const result={value:0,side:0};
  let drift=0,grain=0,portamento=glide,vibrato=tau*color;
  const offset=tau*color;
  return function sample(elapsed,noise,air,onset){
    if(from&&!elapsed){vibrato=from.vibrato;drift=from.drift;grain=from.grain;}
    const t=elapsed/rate;
    const last=elapsed===span-1;
    const u=unit(elapsed/span);
    const arc=Math.sin(Math.PI*u);
    const settle=from?unit(t/.043):1;
    drift+=driftRate*(noise-drift);
    grain+=grainRate*(noise-grain);
    if(cello){
      if(from&&!elapsed){positionDrift=from.positionDrift;pressureDrift=from.pressureDrift;}
      pressureDrift+=pressureRate*(noise*driftGain-pressureDrift);
      positionDrift+=positionRate*(pressureDrift-positionDrift);
    }
    const hand=Math.sin(offset+3.72*t+.23*Math.sin(8.3*t));
    const motion=Math.sin(5.28*t+offset*1.7+.37*hand);
    const travel=u*passes+.096*arc*bow;
    const turn=passes>1&&travel>.5&&travel<passes-.5?
      Math.max(0,1-Math.abs(travel-Math.round(travel))*span/(rate*passes*.106)):0;
    let contact=.51*hand-.26*motion+.18*bow+.81*drift;
    const swell=.74+.29*arc+.08*bow*hand+.081*motion;
    const change=turn*turn*(3-2*turn);
    // A change of direction unloads the string briefly. Independent bows
    // in a section never stop at one common instant.
    // During the catch the bow slips before regular motion takes over.
    // Pass the scrape through the same body as the pitched string.
    const catchUp=bite*(.71+.29*Math.cos(118*t));
    bite*=catchLoss;
    let energy=(swell+1.05*drift-.25*change)*(slur?1:1-.31*u**4);
    let pressure=(.91+.24*arc+.123*hand+.08*motion+1.37*drift+.43*grain+
      .28*onset-.29*change)*(note.lightBow?.55:1);
    vibrato+=speed*(1+.063*motion+.038*hand+.36*drift);
    const ease=unit((t-(from?0:.087+color*.053))*4.1);
    let width=depth*(from?1:ease)*(.43+.57*arc+.16*motion);
    if(cello){
      // The bow leans into a note, unloads on the return and releases
      // the upper partials before the lower body has stopped ringing.
      const travelArc=unit(u<apex?u/apex:(1-u)/(1-apex));
      const weight=travelArc*travelArc*(3-2*travelArc);
      const lean=weight-.45;
      const release=slur?0:u**4;
      energy*=1+sustained*(.25*lean+.055*hand+2.62*positionDrift-.058*change);
      pressure+=sustained*(.39*lean+.11*motion+3.8*pressureDrift-.16*release);
      contact=1.25*contact+3.4*positionDrift+.23*lean*bow;
      width*=1+.28*lean+.16*hand+2.5*positionDrift;
    }
    if(from){
      energy=from.energy+(energy-from.energy)*settle;
      pressure=from.pressure+(pressure-from.pressure)*settle;
      contact=from.contact+(contact-from.contact)*settle;
      width=from.width+(width-from.width)*settle;
    }
    if(to&&last)Object.assign(to,{energy,pressure,contact,width,drift,grain,vibrato,positionDrift,pressureDrift});
    const pitch=1+portamento+.029*drift+(.015+.078*catchUp+.025*change)*grain+.0016*hand
      -(connected?0:.012)*onset+.003*change*bow;
    portamento*=slideLoss;
    const rub=(cello?.09+.043*sustained*pressure:section?.082:.17)+.074*touch;
    const friction=air*grainScale*(rub+1.86*catchUp+(cello?.33:.64)*change)*(note.lightBow?.73:1);
    const bend=pitch+width*Math.sin(vibrato)+(cello?.081*positionDrift+.031*pressureDrift:0);
    const core=solo(bend,pressure,contact,friction,elapsed,last);
    let value=core;
    if(section){
      const l=left(pitch+width*Math.sin(.92*vibrato-offset),pressure-.095*motion,-contact,friction*.62,elapsed,last);
      const r=right(pitch+width*Math.sin(1.07*vibrato+1.37),pressure+.093*hand,hand,friction*.68,elapsed,last);
      result.side=.19*(l-r)*energy;
      value=.57*core+.33*l+.33*r;
    }
    result.value=value*energy;
    return result;
  };
}
