import {filledGaps,reduceFloor} from './voice-floor.mjs';
import {cleanRoomTone} from './room-tone.mjs';

// Private analysis of interleaved 16 kHz signed samples. Measure both
// microphones before downmixing. A quiet side is useful only when it
// contains the same foreground and has a materially lower noise floor.
const frame=320;
const quantile=(sorted,q)=>sorted[Math.floor(q*sorted.length)]??0;
const ordered=values=>[...values].sort((a,b)=>a-b);

export function microphone(pcm){
  const bands=[[],[]];
  let left=0,right=0,cross=0,common=0,active=0;
  for(let i=0;i<pcm.length;i+=4*frame){
    let a=0,b=0,c=0;
    const end=Math.min(i+4*frame,pcm.length);
    for(let j=i;j+3<end;j+=4){
      const l=pcm.readInt16LE(j),r=pcm.readInt16LE(j+2);
      a+=l*l;b+=r*r;c+=l*r;
    }
    left+=a;right+=b;cross+=c;
    bands[0].push(a);bands[1].push(b);
    if(Math.min(a,b)>24*24*frame){
      active++;
      if(Math.abs(c)>.64*Math.sqrt(a*b))common++;
    }
  }
  if(!left&&!right)return null;
  const loud=left>=right?0:2,similarity=cross/Math.sqrt(left*right);
  if(Math.min(left,right)<.08*Math.max(left,right))return loud;
  if(Math.abs(similarity)>.48&&common>=Math.max(12,active*.12)){
    const floor=bands.map(values=>{
      const sorted=ordered(values);
      return (quantile(sorted,.22)+frame)/(quantile(sorted,.94)+frame);
    });
    if(Math.min(...floor)<.05&&Math.max(...floor)>.002&&Math.min(...floor)*5<Math.max(...floor))
      return floor[0]<floor[1]?0:2;
  }
  return similarity<-.3?loud:undefined;
}

export function analysisCopy(stereo){
  const channel=microphone(stereo);
  if(channel===null)return;
  const mono=Buffer.alloc(Math.floor(stereo.length/4)*2);
  for(let j=0;j<mono.length;j+=2){
    const sample=channel===undefined?
      Math.round((stereo.readInt16LE(2*j)+stereo.readInt16LE(2*j+2))/2):
      stereo.readInt16LE(2*j+channel);
    mono.writeInt16LE(sample,j);
  }
  return mono;
}

// When a fixed hum masks the gaps, use its filtered envelope for timing
// as well. Never substitute the filtered samples for the user's track.
export function timingLevels(mono,filter=true){
  if(filter){
    cleanRoomTone(mono);
    if(filledGaps(timingLevels(mono,false))){
      reduceFloor(mono);
      const levels=timingLevels(mono,false);
      // Gate a residual bed by local contrast. The original waveform is
      // still used for the playback gain and source duration.
      const floor=quantile(ordered(levels),.16);
      return levels.map(v=>Math.max(0,v-floor*1.06));
    }
  }
  const levels=[];
  for(let i=0;i<mono.length;i+=2*frame){
    let energy=0;
    const end=Math.min(i+2*frame,mono.length);
    for(let j=i;j<end;j+=2)energy+=mono.readInt16LE(j)**2;
    levels.push(Math.sqrt(2*energy/(end-i)));
  }
  return levels;
}

// Follow sustained changes in microphone distance, not each syllable.
// Work in 400 ms steps with ~3 s of context and interpolate the envelope.
export function localLevels(levels){
  const overall=ordered(levels),high=quantile(overall,.96);
  const gate=(quiet,loud)=>Math.max(12,Math.min(loud*.22,Math.max(loud*.065,quiet*1.8)));
  const base=gate(quantile(overall,.08),high);
  const steps=[];
  for(let at=0;at<levels.length+20;at+=20){
    const window=ordered(levels.slice(Math.max(0,at-70),at+70));
    const quiet=quantile(window,.1),loud=quantile(window,.94);
    const speech=loud>Math.max(32,high*.027,quiet*1.85);
    // Do not open the gate on sustained background noise or room tone.
    const threshold=speech?Math.max(high*.012,Math.min(base,gate(quiet,loud)),
      Math.min(quiet*1.32,loud*.62)):base;
    steps.push({threshold,boost:speech&&loud<high*.45?Math.min(8,.45*high/loud):1});
  }
  return levels.map((_,i)=>{
    const k=Math.floor(i/20),t=i%20/20;
    const blend=field=>steps[k][field]*(1-t)+steps[k+1][field]*t;
    return {gate:blend('threshold'),boost:blend('boost')};
  });
}

// Keep the duration and sample positions identical. Only the private
// analysis stream reaches this function, never the playback mix.
export function liftQuietSpeech(mono,filter=true){
  if(mono.length<2*16000*6)return;
  const shape=localLevels(timingLevels(mono,filter));
  for(const [i,{boost}] of shape.entries()){
    const next=shape[i+1]?.boost??boost;
    if(boost===1&&next===1)continue;
    const start=i*frame*2,end=Math.min(start+2*frame,mono.length);
    for(let j=start;j<end;j+=2){
      const sample=mono.readInt16LE(j);
      const value=sample*(boost+(next-boost)*(j-start)/(frame*2));
      mono.writeInt16LE(Math.round(Math.max(-32768,Math.min(32767,value))),j);
    }
  }
}
