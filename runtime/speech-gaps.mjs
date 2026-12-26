import {timingLevels} from './recording-evidence.mjs';

// Wind gusts and modulated broadband noise can look exactly like pauses.
// Before submitting a noisy take, look for even brief periodic structure.
// A positive result is only permission to listen. It is not a speech label.
export function possibleVoice(mono){
  const block=320,frames=Math.floor((mono.length-4)/(4*block));
  if(frames<50)return true;
  const x=new Float64Array(block),sum=new Float64Array(block+1);
  let clear=0,run=0,lastLag=0;
  for(let frame=0;frame<frames;frame++){
    const start=4*block*frame;
    let last=mono.readInt16LE(start)+mono.readInt16LE(start+2);
    // Average pairs to 8 kHz, then difference to suppress slow rumble.
    for(let j=0;j<block;j++){
      const i=start+4*(j+1),v=mono.readInt16LE(i)+mono.readInt16LE(i+2);
      x[j]=v-last;last=v;
      sum[j+1]=sum[j]+x[j]*x[j];
    }
    let peak=0,period=0;
    // Normalized autocorrelation in 40 ms windows, about 70–500 Hz.
    for(let lag=16;lag<=114;lag++){
      let cross=0;
      for(let j=lag;j<block;j++)cross+=x[j]*x[j-lag];
      const r=cross/Math.sqrt(1+(sum[block]-sum[lag])*sum[block-lag]);
      if(r>peak){peak=r;period=lag;}
    }
    if(peak>=.48&&++clear>=2)return true;
    run=peak<.4?0:Math.abs(period-lastLag)<=lastLag*.12?run+1:1;
    if(run>=4)return true;
    lastLag=period;
  }
  return false;
}

// The recognition copy and the timing envelope both use 16 kHz mono PCM.
// A steady fan can hide every actual breath from the ordinary pause detector.
// Locate broad valleys between two voiced regions, never a single quiet frame.
// Use these cuts only for a second reading, not as edits to the narration.
const hop=320,second=50;
export function noiseBreaks(pcm,pauses,rows,origin=0){
  // Several clear pauses already give the decoder context. Avoid
  // splitting again in the middle of the speaker's normal cadence.
  if(pauses.length>=2)return pauses;
  const levels=timingLevels(pcm,false);
  const energy=[0];
  for(const volume of levels)energy.push(energy.at(-1)+volume*volume);
  const mean=(i,j)=>(energy[j]-energy[i])/(j-i);
  const edges=[0,...pauses.map(p=>Math.round(p/hop)),levels.length];
  const cuts=[...pauses];
  const strong=rows.filter(r=>r.confidence>=.65);
  // First use known pauses. Subdivide only unresolved long stretches,
  // keeping each new window long enough to supply language context.
  for(let i=1;i<edges.length&&cuts.length<6;i++){
    let from=edges[i-1];
    const to=edges[i];
    while(to-from>12*second&&cuts.length<6){
      const aim=(to-from)/Math.round((to-from)/(8*second));
      let best=0,cost=Infinity;
      for(let t=from+4*second;t<=Math.min(to-4*second,from+Math.ceil(1.5*aim));t++){
        const when=origin+t/second;
        if(strong.some(r=>r.start<when&&r.end>when))continue;
        const sides=Math.min(mean(t-55,t-8),mean(t+8,t+55));
        const bed=mean(t-8,t+8);
        if(sides<32**2||bed>.6*sides)continue;
        const score=bed/sides+((t-from-aim)/aim)**2;
        if(score<cost){cost=score;best=t;}
      }
      if(!best)break;
      cuts.push(best*hop);
      from=best;
    }
  }
  return cuts.sort((a,b)=>a-b);
}
