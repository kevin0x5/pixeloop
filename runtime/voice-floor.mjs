// Private 16 kHz mono analysis copy. Estimate the steady noise in each
// frequency band using quiet frames from across the recording. Leave an
// audible floor so short consonants in a quiet voice aren't cut to silence.
const size=512,hop=size/2;
const window=Float64Array.from({length:size},(_,i)=>Math.sin(Math.PI*(i+.5)/size));
const cosine=Float64Array.from({length:hop},(_,i)=>Math.cos(2*Math.PI*i/size));
const sine=Float64Array.from({length:hop},(_,i)=>Math.sin(2*Math.PI*i/size));

export {window as analysisWindow,transform};

function transform(re,im,inverse=false){
  for(let i=1,j=0;i<size;i++){
    let bit=hop;
    while(j&bit){j^=bit;bit>>=1;}
    j^=bit;
    if(j>i){
      const x=re[i],y=im[i];
      re[i]=re[j];im[i]=im[j];re[j]=x;im[j]=y;
    }
  }
  for(let m=1;m<size;m*=2){
    const step=hop/m;
    for(let start=0;start<size;start+=m*2){
      for(let j=0;j<m;j++){
        const a=start+j,b=a+m,c=cosine[j*step],s=(inverse?1:-1)*sine[j*step];
        const x=re[b]*c-im[b]*s,y=re[b]*s+im[b]*c;
        re[b]=re[a]-x;im[b]=im[a]-y;
        re[a]+=x;im[a]+=y;
      }
    }
  }
}

export function filledGaps(levels){
  if(levels.length<100)return false;
  const sorted=[...levels].sort((a,b)=>a-b);
  const low=sorted[Math.floor(levels.length*.1)],high=sorted[Math.floor(levels.length*.95)];
  return low>=24&&low>=high*.135&&low<high*.88;
}

export function reduceFloor(samples){
  const n=samples.length/2;
  if(n<size*2)return;
  const re=new Float64Array(size),im=new Float64Array(size),power=new Float64Array(hop+1);
  function analyze(start){
    for(let j=0;j<size;j++){
      const p=start+j;
      re[j]=p<0||p>=n?0:samples.readInt16LE(p*2)*window[j];
    }
    im.fill(0);
    transform(re,im);
    for(let k=0;k<=hop;k++)power[k]=re[k]*re[k]+im[k]*im[k];
  }
  // Bound the analysis pass on long takes. For stationary Gaussian
  // noise the lower 16th percentile of bin power is ~0.174 of the mean.
  const count=Math.min(144,Math.floor(n/hop)-1);
  const bins=Array.from({length:hop+1},()=>new Float64Array(count));
  for(let j=0;j<count;j++){
    analyze(Math.round((n-size)*j/(count-1)));
    for(let k=0;k<=hop;k++)bins[k][j]=power[k];
  }
  const floor=bins.map(v=>v.sort()[Math.floor(count*.16)]/.174+1);
  const prev=new Float64Array(hop+1),gain=new Float64Array(hop+1),tail=new Float64Array(hop);
  for(let start=-hop;start<n;start+=hop){
    analyze(start);
    for(let k=0;k<=hop;k++){
      const ratio=power[k]/floor[k];
      const snr=.72*prev[k]+.28*Math.max(0,ratio-1.25);
      gain[k]=Math.max(.09,snr/(snr+1));
      prev[k]=gain[k]*gain[k]*ratio;
    }
    for(let j=0;j<size;j++){
      const k=j<=hop?j:size-j;
      const g=.6*gain[k]+.2*(gain[k-1]??gain[k])+.2*(gain[k+1]??gain[k]);
      re[j]*=g;im[j]*=g;
    }
    transform(re,im,true);
    for(let i=0;i<hop;i++){
      if(start>=0&&start+i<n){
        const sample=Math.round(tail[i]+re[i]*window[i]/size);
        samples.writeInt16LE(Math.max(-32768,Math.min(32767,sample)),(start+i)*2);
      }
      tail[i]=re[i+hop]*window[i+hop]/size;
    }
  }
}
