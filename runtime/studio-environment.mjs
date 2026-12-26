import { studioRoom } from './studio-room.mjs';

// The bed and foreground have independent clocks. A distant source shares
// more of its low end between the ears, while close events have their own
// direction. No recording, repeating noise buffer or wall clock is involved.
export const environments = ['rain','wind','room','forest','surf','stream','fire','city'];
const tau = 2*Math.PI;
function generator(seed) {
  let n = seed >>> 0;
  return () => (n = (Math.imul(n,1664525)+1013904223)>>>0) / 4294967296;
}

// A smooth random control, sampled in time rather than once per output block.
function wander(rate, seconds, random) {
  let a=random(), b=random(), step=0, length=0;
  return () => {
    if(step>=length) {
      a=b; b=random(); step=0;
      length=Math.max(1,Math.round(rate*seconds*(.53+random())));
    }
    const t=step++/length;
    return a+(b-a)*t*t*(3-2*t);
  };
}

function texture(rate,kind) {
  const k = hz => 1-Math.exp(-tau*hz/rate);
  const high=k(6900), air=k(1950), mid=k(580), low=k(148), dc=k(36);
  let h=0,a=0,m=0,l=0,d=0;
  return (n,gust,crest,passing) => {
    h+=high*(n-h); a+=air*(n-a); m+=mid*(n-m); l+=low*(n-l); d+=dc*(n-d);
    const hiss=h-a, leaves=a-m, body=m-l, rumble=l-d;
    switch(kind){
      case 'rain': return (.21*hiss+.41*leaves+.49*body+.56*rumble)*(.73+.43*gust);
      case 'wind': return (1.93*rumble+.47*body+.19*leaves*gust)*(.24+1.18*gust);
      case 'room': return (.94*rumble+.19*body+.035*leaves)*(.81+.24*gust);
      case 'forest': return (.42*rumble+.21*body+.26*leaves+.11*hiss)*(.35+.89*gust);
      case 'stream': return (.16*hiss+.37*leaves+.39*body+.37*rumble)*(.77+.25*gust);
      case 'surf': return (1.2*rumble+.53*body)*(.42+.82*crest)+(.48*leaves+.29*hiss)*crest;
      case 'fire': return (.81*rumble+.29*body+.11*leaves+.05*hiss)*(.54+.86*gust);
      case 'city': return .96*rumble+.22*body+passing*(.39*body+.53*leaves+.13*hiss);
    }
  };
}

const surface = {
  glass:[2170,54], wood:[680,98], metal:[3360,36], stone:[1240,81],
  paper:[510,155], cloth:[320,216], neutral:[1480,105],
};
// A droplet rings briefly on a solid, or bends upward as an air pocket
// collapses in water. Fire has a much faster, predominantly noisy attack.
function grain(kind,material,rate,random) {
  const [base,loss]=surface[material] ?? surface.neutral;
  const bubble=kind==='stream', fire=kind==='fire', bird=kind==='forest';
  const size=.55+random()**2*1.47, direction=random()*1.76-.88;
  const pitch=bird ? 1850+random()*1450 : (bubble ? 935 : fire ? 490 : base)/size;
  const damping=bird ? 0 : (fire ? 122 : bubble ? 49 : loss) / Math.sqrt(size);
  const span=Math.round(rate*(bird ? .071+random()*.142 : 5/damping));
  const amount=(bird ? .16:fire ? .42:.25)*(.23+random()**2);
  const strike = .25+random()*.5;
  const up = random()>.42;
  const step=tau*pitch/rate, decay=Math.exp(-damping/rate);
  return { left:Math.sqrt(1-direction)*amount, right:Math.sqrt(1+direction)*amount,
    bird,bubble,fire,step,span,decay,strike,up,i:0,x:0,amp:1 };
}

function foreground(kind,material,rate,speed,random) {
  const density={rain:53,stream:27,fire:9,forest:1.45}[kind];
  if(!density) return;
  const active=[];
  let wait=Math.floor(random()*rate/(speed*density)), phrase=0;
  const pair=[0,0];
  return (gust,noise) => {
    if (--wait<=0) {
      if (active.length<28) active.push(grain(kind,material,rate,random));
      if(kind==='forest'){
        if(!phrase) phrase=2+Math.floor(random()*3);
        wait=rate*(--phrase ? .19+.095*random() : .9+2.4*random())/speed;
      } else {
        wait=-Math.log(1-random())*rate/(density*speed*(.56+.8*gust));
      }
    }
    let l=0,r=0;
    for(let i=active.length-1;i>=0;i--){
      const g=active[i], t=g.i/g.span;
      let sample;
      if(g.bird) {
        const arc=.19*Math.sin(t*Math.PI)+(g.up ? .31*t : -.28*t);
        g.x+=g.step*(1+arc+.016*Math.sin(t*31));
        sample=(Math.sin(g.x)+.12*Math.sin(2*g.x))*Math.sin(t*Math.PI)**1.6;
      } else {
        g.x+=g.step*(g.bubble ? 1+.54*t : 1);
        const ring=Math.sin(g.x)+(g.bubble ? .15 : .31)*Math.sin(g.x*1.72);
        sample=(ring*(g.fire ? .31:.72)+noise*g.strike*(g.fire?2.7:.92))*g.amp
          *Math.min(1,g.i/(rate*.0008),(g.span-g.i)/(.003*rate));
        g.amp*=g.decay;
      }
      l+=sample*g.left; r+=sample*g.right;
      if(++g.i>=g.span) active.splice(i,1);
    }
    pair[0]=l; pair[1]=r;
    return pair;
  };
}

export function environmentVoice(event,rate,seed) {
  const { kind, speed=1, material='neutral', space='dry', distance=0, occlusion=0 } = event;
  const salt=Math.imul(environments.indexOf(kind)+7,0x9e3779b1);
  const random=generator(seed^salt), control=generator(seed^salt^0x72694d);
  const gust=wander(rate,(kind==='fire' ? .26:1.36)/speed,control);
  const flicker=wander(rate,.24/speed,control);
  const left=texture(rate,kind),right=texture(rate,kind);
  const grains=foreground(kind,material,rate,speed,generator(seed^salt^0x2c710e));
  const width = .79-.36*distance-.19*occlusion;
  const shared = Math.sqrt(1-width*width);
  const damp=1-Math.exp(-tau*17800*2**(-2.8*distance-4*occlusion)/rate);
  const room=studioRoom(rate,space,.21+.2*distance);
  const level=Math.sqrt(rate/48000) * .94 / (1+1.8*distance+.88*occlusion);
  let l=0,r=0,phase=control()*.32,period=3.6+control()*2.2;
  return (out,from,to) => {
    for(let i=from*2;i<to*2;i+=2){
      const g=.75*gust()+.25*flicker();
      if((phase+=speed/(rate*period))>=1){ phase-=1; period=3.6+control()*2.2; }
      const crest = kind==='surf' ? Math.sin(Math.PI*phase**.59)**2 : 0;
      const pass = kind==='city' ? Math.sin(Math.PI*phase)**6 : 0;
      const near = pass ? (phase-.5)*1.7 : 0;
      const center=2*random()-1;
      const detail=grains?.(g,center);
      const a=left(center*shared+(2*random()-1)*width,g,crest,pass*(1-near));
      const b=right(center*shared+(2*random()-1)*width,g,crest,pass*(1+near));
      l+=damp*(a+(detail?.[0]??0)-l);
      r+=damp*(b+(detail?.[1]??0)-r);
      out[i]=l*level; out[i+1]=r*level;
    }
    room?.(out,from,to);
  };
}
