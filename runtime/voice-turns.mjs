// Temporary handoff cues. No voice profile is stored. A change of pitch
// does not imply silence and never alters the recording.
const rate=16000,step=320;

// A continuous interview can exceed the decoder's context. Reset only
// near a pause or a likely handoff. Cuts are sample offsets into one
// private PCM stream, so the next window starts exactly where this ends.
export function interviewWindows(take,turns=[]){
  if(take.duration<=60)return [];
  const candidates=turns.map(time=>({time,cost:.25}));
  for(const [i,time] of (take.pauses??[]).entries()){
    const length=take.pauseLengths?.[i]??0;
    if(length>=.28)candidates.push({time,cost:Math.max(0,.55-length*.7)});
  }
  const cuts=[];
  let from=0;
  const target=Math.max(14,take.duration/10);
  while(take.duration-from>19&&cuts.length<9){
    const aim=(take.duration-from)/Math.ceil((take.duration-from)/target);
    let best,score=Infinity;
    for(const {time,cost} of candidates){
      if(time-from<8||time-from>23||take.duration-time<8)continue;
      const value=cost+((time-from-aim)/8)**2;
      if(value<score){best=time;score=value;}
    }
    if(!best)break;
    cuts.push(Math.round(best*rate));
    from=best;
  }
  return cuts;
}

function voicedFrames(mono){
  const frames=[],x=new Float64Array(320),sums=new Float64Array(321);
  const score=new Float64Array(106);
  for(let p=0;p+1284<=mono.length;p+=step*2){
    let prev=mono.readInt16LE(p)+mono.readInt16LE(p+2);
    for(let i=0;i<x.length;i++){
      const j=p+i*4+4,v=mono.readInt16LE(j)+mono.readInt16LE(j+2);
      x[i]=v-.82*prev;prev=v;
      sums[i+1]=sums[i]+x[i]*x[i];
    }
    let peak=0;
    for(let lag=18;lag<score.length;lag++){
      let a=0;
      for(let i=lag;i<x.length;i++)a+=x[i]*x[i-lag];
      score[lag]=2*a/(1+sums[320]-sums[lag]+sums[320-lag]);
      if(score[lag]>peak)peak=score[lag];
    }
    if(peak<.33||sums[320]<320*24**2)continue;
    for(let i=19;i<=104;i++){
      if(score[i]<peak*.91||score[i]<score[i-1]||score[i]<score[i+1])continue;
      frames.push({at:1+p/(2*step),pitch:8000/i});
      break;
    }
  }
  return frames;
}

function median(f,q=.5){
  return f[Math.floor(f.length*q)];
}

export function voiceTurns(mono){
  if(mono.length<rate*2*3)return [];
  const f=voicedFrames(mono),points=[];
  for(let i=9;i+9<=f.length;i++){
    const a=f[i-1].at,b=f[i].at;
    if(b-a>128)continue;
    const left=[],right=[];
    for(let k=i-1;k>=0&&f[k].at>=a-156;k--)left.push(f[k].pitch);
    for(let k=i;k<f.length&&f[k].at<=b+156;k++)right.push(f[k].pitch);
    if(Math.min(left.length,right.length)<12)continue;
    left.sort((x,y)=>x-y);right.sort((x,y)=>x-y);
    // A fixed hum or two successive pure tones are not two voices.
    if([left,right].some(v=>median(v,.9)<median(v,.1)*1.06))continue;
    const [low,high]=median(left)<median(right)?[left,right]:[right,left];
    const jump=median(high)/median(low);
    const gap=median(high,.25)/median(low,.75);
    if(jump<1.38||gap<1.13)continue;
    const weight=Math.log(jump*gap)+Math.min(.35,(b-a)/45);
    points.push({time:(a+b)/100,weight});
  }
  const result=[];
  for(const p of points.sort((a,b)=>b.weight-a.weight)){
    if(result.every(x=>Math.abs(x-p.time)>=2.5))result.push(p.time);
    if(result.length>=40)break;
  }
  return result.sort((a,b)=>a-b);
}
