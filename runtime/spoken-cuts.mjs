// Local ASR may skip a quiet sentence or return several pieces of one
// thought. Avoid treating its row count as the number of photographs.
// Search a small lattice of breath centres, utterance gaps and safe fallbacks.
export function spokenCuts(rows,takes,base,fps,total,onsets=[]){
  if(takes.length!==1||base.length<2||(!rows.length&&!onsets.length)||takes[0].start!==0)return;
  const take=takes[0],end=Math.ceil(take.duration*fps),ideal=end/base.length;
  const secondsPerShot=ideal/fps;
  if(secondsPerShot<3||end>total+1)return;
  const complete=rows.reduce((sum,r)=>sum+r.end-r.start,0)>=take.duration*.78;
  if(complete&&rows.length===base.length)return;
  const options=new Map();
  function offer(at,penalty){
    const frame=Math.round(at*fps);
    if(frame<fps||frame>end-fps)return;
    const through=rows.find(r=>at>r.start+.12&&at<r.end-.12);
    if(through)penalty+=through.end-through.start>secondsPerShot*1.3?.15:.85;
    options.set(frame,Math.min(options.get(frame)??Infinity,penalty));
  }
  for(const [i,at] of (take.pauses??[]).entries()){
    const length=take.pauseLengths?.[i]??.4;
    if(length>=.30)offer(at,.57-.52*Math.min(1,length/.85));
  }
  for(let j=1;j<rows.length;j++){
    const a=rows[j-1],b=rows[j],gap=b.start-a.end;
    if(gap>secondsPerShot*.6){
      // A long hole is usually missed speech, not one long breath.
      // Consider both edges separately. A short, nearby acoustic gap
      // refines the word boundary without slicing the missing thought.
      const edge=(row,at,sign)=>{
        if(!(row.confidence>=.52)||row.end-row.start<.6)return;
        const pause=(take.pauses??[]).filter((t,i)=>take.pauseLengths?.[i]>=.24&&
          Math.abs(t-at)<=.46).sort((x,y)=>Math.abs(x-at)-Math.abs(y-at))[0];
        if(pause!==undefined)offer(pause,.12);
        else if(row.confidence>=.6)offer(at+sign*.1,.36);
      };
      edge(a,a.end,1);
      edge(b,b.start,-1);
      if(gap>=secondsPerShot*1.5)offer((b.start+a.end)/2,.4);
      continue;
    }
    offer((b.start+a.end)/2,.62-.60*Math.min(1,gap/.85)-
      (/[。！？.!?]$/u.test(a.text)?.16:0));
  }
  // A newly recognized subject can follow a complete sentence inside
  // a single long shot. Prefer its onset to a later pause in that sentence.
  // These are soft candidates: the same duration and spacing limits apply.
  for(const at of onsets)offer(at,-.36);
  for(const b of base.slice(1))offer(b.first/fps,.78);
  let prior=[{frame:0,cost:0}];
  for(let i=1;i<=base.length;i++){
    const aim=ideal*i,next=[];
    const choices=i===base.length?[[end,0]]:[...options].filter(([f])=>Math.abs(f-aim)<=ideal*.58);
    for(const [frame,penalty] of choices){
      let best;
      for(const prev of prior){
        const span=(frame-prev.frame)/ideal;
        if(frame-prev.frame<fps||span<.37||span>1.84)continue;
        const cost=prev.cost+penalty+.67*(span-1)**2+.3*((frame-aim)/ideal)**2;
        if(!best||cost<best.cost)best={frame,cost,prev};
      }
      if(best)next.push(best);
    }
    if(!next.length)return;
    prior=next;
  }
  const beats=[];
  let last=total;
  for(let step=prior[0].prev;step;step=step.prev){
    beats.unshift({first:step.frame,frames:last-step.frame});
    last=step.frame;
  }
  return beats;
}
