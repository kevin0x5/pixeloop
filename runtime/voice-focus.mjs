import {analysisWindow as taper,transform} from './voice-floor.mjs';

// On a stereo recording the narrator near the middle and another voice
// to the side can have different arrival times. Do not assume either
// channel alone is the narrator. All delays below are in 16 kHz samples.
const radius=16;
function directions(stereo,n){
  const count=Math.min(420,Math.floor(n/480));
  if(count<80)return;
  const votes=Array.from({length:2*radius+1},()=>[]);
  const left=new Float64Array(320),right=new Float64Array(320+2*radius);
  const correlations=[];
  let active=0;
  for(let i=0;i<count;i++){
    const start=1+Math.floor(i*(n-right.length-1)/(count-1));
    let a=0,b=0;
    for(let j=0;j<right.length;j++){
      const k=4*(start+j)+2;
      right[j]=stereo.readInt16LE(k)-stereo.readInt16LE(k-4);
      b+=right[j]**2;
    }
    for(let j=0;j<left.length;j++){
      const k=4*(start+j+radius);
      left[j]=stereo.readInt16LE(k)-stereo.readInt16LE(k-4);
      a+=left[j]**2;
    }
    if(Math.min(a,b)<320*14**2)continue;
    active++;
    // Mono material is frequently decoded as identical L/R samples.
    if(left.every((v,k)=>v===right[k+radius]))continue;
    const path=new Float32Array(votes.length);
    const halves=new Float32Array(votes.length*2);
    correlations.push({path,halves});
    let best=.6,lag=-1,gain=0;
    for(let d=0;d<votes.length;d++){
      let cross=0,power=0;
      for(let part=0;part<2;part++){
        let ab=0,aa=0,bb=0;
        for(let j=160*part;j<160*(part+1);j++){
          const l=left[j],r=right[d+j];
          ab+=l*r;aa+=l*l;bb+=r*r;
        }
        cross+=ab;power+=bb;
        halves[2*d+part]=ab/Math.sqrt(1+aa*bb);
      }
      const agreement=cross/Math.sqrt(1+a*power);
      path[d]=agreement;
      if(agreement>best){best=agreement;lag=d;gain=Math.sqrt(a/power);}
    }
    if(lag>=0)votes[lag].push({i,gain,best});
  }
  const peaks=votes.map((rows,k)=>({rows,delay:k-radius})).sort((a,b)=>b.rows.length-a.rows.length);
  const main=peaks.find(p=>Math.abs(p.delay)<=2);
  const side=peaks.find(p=>Math.abs(p.delay)>=4);
  if(main.rows.length<Math.max(20,active*.2)||side.rows.length<Math.max(10,active*.05))return;
  // Alternating speakers and a single moving microphone are not a mix.
  // Require both paths in several of the same short intervals.
  const blocks=new Set(main.rows.map(v=>Math.floor(v.i/12)));
  const mixed=new Set(side.rows.map(v=>Math.floor(v.i/12)).filter(k=>blocks.has(k)));
  if(mixed.size<Math.max(3,blocks.size*.25))return;
  // Check actual overlap inside the 20 ms windows. A series of
  // independent turns can have votes for both peaks but not both at once.
  const simultaneous=correlations.filter(({path,halves})=>{
    const x=radius+main.delay,y=radius+side.delay;
    const a=path[x],b=path[y];
    return Math.min(a,b)>.22&&Math.max(a,b)<.93&&
      Math.min(halves[2*x],halves[2*x+1],halves[2*y],halves[2*y+1])>.12;
  });
  if(simultaneous.length<Math.max(6,active*.045))return;
  const gains=main.rows.filter(v=>v.best>=.8).map(v=>v.gain).sort((a,b)=>a-b);
  const gain=gains[Math.floor(gains.length/2)];
  if(gains.length<12||gain<.72||gain>1.38||gains[Math.floor(.8*gains.length)]>gains[Math.floor(.2*gains.length)]*1.35)return;
  return {delay:main.delay,gain};
}

const size=taper.length,hop=size/2;
export function focusVoice(stereo){
  const n=Math.floor(stereo.length/4);
  const aim=directions(stereo,n);
  if(!aim)return;
  // Align the two copies of the main voice. It cancels in the difference
  // channel, which is then a reference for off-axis interference.
  const vector=()=>new Float64Array(size);
  const mr=vector(),mi=vector(),sr=vector(),si=vector();
  function analyze(start){
    for(let j=0;j<size;j++){
      const i=start+j,k=i+aim.delay;
      const l=i>=0&&i<n?stereo.readInt16LE(i*4):0;
      const r=k>=0&&k<n?stereo.readInt16LE(k*4+2)*aim.gain:0;
      mr[j]=.5*taper[j]*(l+r);sr[j]=.5*taper[j]*(l-r);
    }
    mi.fill(0);si.fill(0);transform(mr,mi);transform(sr,si);
  }
  // Fit a complex cancellation coefficient per bin, including phase.
  // Regularize weak bins so a near-null cannot amplify a quiet consonant.
  const real=vector(),imag=vector(),diff=vector(),mid=vector();
  const count=Math.min(480,Math.floor(n/size));
  for(let i=0;i<count;i++){
    analyze(Math.round((n-size)*i/(count-1)));
    for(let k=0;k<=hop;k++){
      real[k]+=mr[k]*sr[k]+mi[k]*si[k];
      imag[k]+=mi[k]*sr[k]-mr[k]*si[k];
      diff[k]+=sr[k]**2+si[k]**2;
      mid[k]+=mr[k]**2+mi[k]**2;
    }
  }
  for(let k=0;k<=hop;k++){
    const denom=Math.max(1+diff[k]+.004*mid[k],Math.hypot(real[k],imag[k])/5);
    real[k]/=denom;imag[k]/=denom;
  }
  const out=Buffer.alloc(n*2),tail=vector();
  let before=0,after=0;
  for(let start=-hop;start<n;start+=hop){
    analyze(start);
    for(let k=0;k<=hop;k++){
      const x=mr[k]-real[k]*sr[k]+imag[k]*si[k],y=mi[k]-real[k]*si[k]-imag[k]*sr[k];
      const power=x*x+y*y;
      before+=mr[k]**2+mi[k]**2;
      after+=power;
      const gain=.15+.85*power/(1+power+.38*(sr[k]**2+si[k]**2));
      mr[k]=x*gain;mi[k]=y*gain;
      if(k&&k<hop){mr[size-k]=mr[k];mi[size-k]=-mi[k];}
    }
    transform(mr,mi,true);
    for(let j=0;j<hop;j++){
      if(start>=0&&start+j<n){
        const x=Math.round(tail[j]+mr[j]*taper[j]/size);
        out.writeInt16LE(Math.min(32767,Math.max(-32768,x)),2*(start+j));
      }
      tail[j]=mr[j+hop]*taper[j+hop]/size;
    }
  }
  if(after>=before*.09&&after<before*.96)return out;
}
