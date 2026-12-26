import { singleLine } from './studio-acoustic.mjs';

const carries=(track,n)=>n.lead||track.name==='melody'&&!n.support;
const stroke=n=>!n.short&&!n.pizzicato&&!n.muted;
const touches=(spans,a,b)=>spans.some(([start,end])=>a<end&&start<b);

// A long bow is a musical duration. Preserve a phrase's structural notes,
// leaving the ornamental subdivisions to the other players. Work before
// fingering, note links and MIDI are derived from the score.
export function longBows(part,{rate,sections,anchors,beat,dialogue,rests,techniques}){
  if(!singleLine(part.instrument)||!part.notes.some(n=>n.longBow))return;
  const marks=anchors.map(a=>Math.round(a.start*rate));
  const edges=[...sections.map(s=>s.end),...techniques
    .filter(t=>!t.names?.length||t.names.includes(part.instrument))
    .flatMap(t=>[t.start,t.end]),...rests.flat(),...dialogue.flat()]
    .map(t=>Math.round(t*rate)).sort((a,b)=>a-b);
  const result=[];
  let held,stop;
  for(const n of part.notes){
    const solo=carries(part,n);
    const sustain=n.longBow&&stroke(n)&&!touches(dialogue,n.start/rate,n.end/rate);
    if(held&&n.start<stop&&sustain&&solo===carries(part,held)){
      const gap=n.start-held.end;
      const keep=marks.includes(n.start)||gap>rate*beat*1.18||
        (solo&&n.start-held.start>=beat*rate*1.78&&stop-n.start>=beat*rate*1.13);
      if(!keep){
        held.end=Math.max(held.end,n.end);
        continue;
      }
    }
    result.push(n);
    held=sustain?n:undefined;
    if(held)stop=edges.find(t=>t>n.start)??n.end;
  }
  for(const [i,n] of result.entries()){
    if(!n.longBow||!stroke(n)||touches(dialogue,n.start/rate,n.end/rate))continue;
    const next=result[i+1];
    const limit=Math.min(next?.start??Infinity,edges.find(t=>t>n.start)??n.end);
    // Do not turn a composed rest into another sustained bar.
    if(!carries(part,n)||limit-n.end<=beat*rate*1.18)n.end=Math.max(n.end,limit);
  }
  part.notes=result;
}

// Keep the original pitch class when a cellist trades the bass for
// the theme. Choose the octave for the whole line to avoid displacing
// an awkward leap by a single note. Do not join across a written rest.
export function celloRegister(part,{beat,rate,rests,anchors}){
  if(part.instrument!=='cello'||!part.notes.length)return;
  let paths=[];
  for(const [i,n] of part.notes.entries()){
    const solo=carries(part,n);
    let written=n.pitch-(solo?12:0);
    while(written<36)written+=12;
    while(written>69)written-=12;
    const previous=part.notes[i-1];
    const linked=previous&&n.start-previous.end<beat*rate*.95&&
      !touches(rests,previous.end/rate,n.start/rate);
    const locked=anchors.some(m=>Math.abs(m.start*rate-n.start)<.015*rate);
    const pool=locked?[written]:[written,written+12,written-12].filter(p=>p>=36&&p<=69);
    paths=pool.map(pitch=>{
      const base=Math.abs(pitch-written)*(solo?.27:.13)+
        Math.max(0,Math.abs(pitch-(solo?54:46))-7)*.18;
      let cost=Infinity,prior;
      for(const p of paths){
        const jump=Math.abs(p.pitch-pitch);
        const price=p.cost+(linked?.085*jump+.45*Math.max(0,jump-6)**2:0);
        if(price<cost){cost=price;prior=p;}
      }
      return {pitch,prior,cost:base+(prior?cost:0)};
    });
  }
  let best=paths.sort((a,b)=>a.cost-b.cost)[0];
  for(let i=part.notes.length-1;i>=0;i--,best=best.prior)part.notes[i].pitch=best.pitch;
}

// Pass the phrase between musicians. Their entrances are locked to the
// picture. Give the new soloist room, and carry the outgoing note up to
// the transfer. A short suspension can bridge an otherwise empty pickup.
export function exchange(tracks,{rate,beat,sections,moves,anchors,dialogue,passages}){
  if(!moves.length)return;
  const points=new Set(moves.flatMap(m=>[m.start,m.end]).map(t=>Math.round(t*rate)));
  const players=tracks.filter(p=>p.name!=='drums'&&p.notes.length);
  if(players.length<2)return;
  // Keep a desk in the same stereo position as it changes roles. A
  // sustained backing voice has more energy between attacks than keys.
  for(const [i,p] of players.entries())for(const n of p.notes){
    n.pan=(i%2?.15:-.15)+.24*(n.pan??0);
    const long=singleLine(p.instrument)&&stroke(n);
    const scale=!long?1:carries(p,n)?(p.instrument==='flute'?.83:.95):
      p.instrument==='flute'?.69:n.longBow?.76:.88;
    n.velocity=Math.max(1,Math.round(n.velocity*scale));
  }
  const stops=[...dialogue,...(passages?.music??[])];
  for(const at of points){
    const time=at/rate;
    if(!at||anchors.some(m=>Math.abs(m.start-time)<.15)||touches(stops,time-.22,time+.22))continue;
    const incoming=players.find(p=>p.notes.some(n=>n.start===at&&carries(p,n)));
    if(!incoming)continue;
    const answer=incoming.notes.find(n=>n.start===at&&carries(incoming,n));
    const outgoing=players.map(p=>({p,n:p.notes.findLast(n=>n.start<at&&carries(p,n))}))
      .filter(({n})=>n&&at-n.end<=rate*beat*.94)
      .sort((a,b)=>b.n.start-a.n.start)[0];
    if(!outgoing||outgoing.p===incoming)continue;
    const {p,n}=outgoing;
    const rests=[...stops,...(p.rests??[])];
    if(touches(rests,n.end/rate,time)||n.end>at)continue;
    const section=sections.find(s=>Math.round(s.end*rate)>n.start);
    const stop=section?Math.round(section.end*rate):at;
    const suspension=at-stop<=rate*.24&&!players.some(player=>
      player.notes.some(m=>m!==n&&m.start>=stop&&m.start<at));
    if(stroke(n)&&n.end<at&&(at<=stop||suspension)&&
      !p.notes.some(m=>m.start>n.start&&m.start<at&&(singleLine(p.instrument)||m.pitch===n.pitch))){
      const breath=Math.round(rate*(p.instrument==='flute'?.047:.018));
      n.end=Math.max(n.end,at-breath);
    }
    // Save the full attack for the new melodic note. The old soloist can
    // answer underneath, but should not strike its accompaniment as loudly.
    for(const a of p.notes){
      if(a.start<at||a.start>at+rate*.26||carries(p,a))continue;
      if(anchors.some(m=>Math.abs(m.start-a.start/rate)<.075))continue;
      const unison=(a.pitch-answer.pitch)%12===0;
      const scale=(unison?.57:.74)+.18*(a.start-at)/(.26*rate);
      a.velocity=Math.max(1,Math.round(a.velocity*scale));
    }
    if(p.rests?.some(([a])=>Math.round(a*rate)===at)){
      // The old player may not ring into a requested solo. Keep their
      // release closer to the beat and let the next bow catch sooner.
      (p.exits??=[]).push(time);
      if(singleLine(incoming.instrument)&&stroke(answer))answer.takeover=true;
    }
  }
}
