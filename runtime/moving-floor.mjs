import {analysisWindow as window,transform} from './voice-floor.mjs';
import {cleanRoomTone} from './room-tone.mjs';

// Alternate analysis stream for a moving background. Estimate the noise
// in each band every 320 ms, using ~0.9 s either side. Interpolate these
// estimates and keep the phase and sample positions of the original.
const size=window.length,hop=size/2,bins=hop+1;
const step=20,radius=55;
const vector=(length=bins)=>new Float64Array(length);
const highpass=vector().map((_,k)=>1/Math.sqrt(1+(190/Math.max(31.25*k,10))**4));

function localFloors(power,frames){
  const floors=[];
  // For Gaussian noise the 22nd percentile is -ln(1-.22) times the
  // mean power. Avoid partial windows at the edges of the recording.
  const scale=-Math.log(.78);
  for(let t=0;t<frames+step;t+=step){
    const a=Math.max(1,t-radius),b=Math.min(frames-1,t+radius);
    const values=vector(b-a),floor=vector();
    for(let k=0;k<bins;k++){
      for(let i=a;i<b;i++)values[i-a]=power[i*bins+k];
      floor[k]=1+values.sort()[Math.floor(values.length*.22)]/scale;
    }
    floors.push(floor);
  }
  return floors;
}

export function movingFloor(samples){
  const n=samples.length/2;
  // Limited to the single retry on short takes. The caller owns this copy.
  if(n<16000||n>16000*60)return;
  cleanRoomTone(samples);
  const frames=Math.ceil(n/hop)+1,re=vector(size),im=vector(size);
  const power=new Float32Array(frames*bins);
  function analyze(start){
    for(let i=0;i<size;i++){
      const p=start+i;
      re[i]=p<0||p>=n?0:window[i]*samples.readInt16LE(2*p);
    }
    im.fill(0);transform(re,im);
  }
  for(let t=0;t<frames;t++){
    analyze((t-1)*hop);
    for(let k=0;k<bins;k++)power[t*bins+k]=re[k]**2+im[k]**2;
  }
  const floors=localFloors(power,frames);
  const previous=vector(),gain=vector(),tail=vector(hop),output=vector(n);
  let peak=1;
  for(let t=0;t<frames;t++){
    const start=(t-1)*hop,a=Math.floor(t/step),mix=t/step-a;
    const left=Math.max(0,t-1)*bins,right=Math.min(frames-1,t+1)*bins;
    analyze(start);
    for(let k=0;k<bins;k++){
      const noise=floors[a][k]*(1-mix)+floors[a+1][k]*mix;
      const ratio=power[t*bins+k]/noise;
      const adjacent=(power[left+k]+power[right+k])/(2*noise);
      const snr=.37*previous[k]+.63*Math.max(0,.55*ratio+.45*adjacent-1);
      gain[k]=Math.max(.06,snr/(snr+1.1));
      previous[k]=gain[k]**2*ratio;
    }
    // Smooth across adjacent bands as well, so isolated peaks in traffic
    // do not become tonal whistles. Roll off low road rumble gradually.
    for(let i=0;i<size;i++){
      const k=i<=hop?i:size-i;
      const g=(.58*gain[k]+.21*(gain[k-1]??gain[k])+.21*(gain[k+1]??gain[k]))*highpass[k];
      re[i]*=g;im[i]*=g;
    }
    transform(re,im,true);
    for(let i=0;i<hop;i++){
      const p=start+i;
      if(p>=0&&p<n){
        output[p]=tail[i]+re[i]*window[i]/size;
        peak=Math.max(peak,Math.abs(output[p]));
      }
      tail[i]=re[hop+i]*window[hop+i]/size;
    }
  }
  const scale=Math.min(27000/peak,12);
  for(let i=0;i<n;i++)samples.writeInt16LE(Math.round(output[i]*scale),i*2);
}
