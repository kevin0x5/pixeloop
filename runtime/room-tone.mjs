// Measure narrow, persistent tones across the whole take. A vowel,
// plosive or short music cue should not decide what to suppress.
const windowSize=1024,rate=16000;
const taper=Float64Array.from({length:windowSize},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/windowSize));
const cosine=Float64Array.from({length:66},(_,i)=>2*Math.cos(2*Math.PI*i/windowSize));

export function steadyTones(mono){
  const samples=mono.length/2;
  if(samples<6*rate)return [];
  const powers=Array.from(cosine,()=>[]);
  const count=64;
  for(let k=0;k<count;k++){
    const start=Math.floor((samples-windowSize)*(k+.5)/count);
    const frame=taper.map((w,i)=>w*mono.readInt16LE(2*(start+i)));
    let total=0;
    for(const s of frame)total+=s*s;
    for(let b=3;b<cosine.length;b++){
      let x=0,y=0;
      const c=cosine[b];
      for(let i=0;i<windowSize;i++){
        const next=frame[i]+c*x-y;
        y=x;x=next;
      }
      powers[b].push((x*x+y*y-c*x*y)*2/(1+total*windowSize));
    }
  }
  const floor=powers.map(p=>p.sort((a,b)=>a-b)[Math.floor(count*.26)]??0);
  const peaks=[];
  for(let i=5;i<floor.length-2;i++){
    const mid=floor[i],lo=floor[i-1],hi=floor[i+1];
    if(mid<.008||mid<=lo||mid<=hi||mid<6*Math.max(floor[i-2],floor[i+2]))continue;
    const shift=(Math.sqrt(hi)-Math.sqrt(lo))/(Math.sqrt(mid)+.5*(Math.sqrt(lo)+Math.sqrt(hi)));
    peaks.push({hz:(i+shift)*rate/windowSize,mid});
  }
  return peaks.sort((a,b)=>b.mid-a.mid).slice(0,4).map(p=>p.hz);
}

// Narrow notches, with the zeros on the unit circle. This runs only on
// the disposable mono copy. No trimming or time stretch.
export function cleanRoomTone(mono){
  for(const hz of steadyTones(mono)){
    const c=2*Math.cos(2*Math.PI*hz/rate),radius=Math.exp(-Math.PI*16/rate);
    let x1=0,x2=0,y1=0,y2=0;
    for(let j=0;j<mono.length;j+=2){
      const x=mono.readInt16LE(j);
      const y=x-c*x1+x2+radius*c*y1-radius*radius*y2;
      x2=x1;x1=x;y2=y1;y1=y;
      mono.writeInt16LE(Math.round(Math.min(32767,Math.max(-32768,y))),j);
    }
  }
}
