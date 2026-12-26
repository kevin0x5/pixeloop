import {scoreMoments} from './studio-music-brief.mjs';
import {auditionWindow} from './studio-pcm.mjs';

const round=x=>+x.toFixed(5);
// Assess the mix in short listening blocks. Quiet space, rests and
// accompaniment-only bars are intentional, so do not reward loudness.
function listen(plan,from,request,at){
  const {melody,backing}=auditionWindow(plan,from,request);
  let peak=0,energy=0,edges=0,previous=0,mask=0,active=0;
  const count=melody.length/2;
  for(let base=0;base<count;base+=720){
    let fg=0,bg=0;
    const end=Math.min(count,base+720);
    for(let i=base;i<end;i++){
      const j=i*2;
      const left=melody[j]+backing[j],right=melody[j+1]+backing[j+1];
      const mid=(left+right)*.5;
      peak=Math.max(peak,Math.abs(left),Math.abs(right));
      energy+=mid*mid;
      if(i)edges+=(mid-previous)**2;
      previous=mid;
      fg+=melody[j]**2+melody[j+1]**2;
      bg+=backing[j]**2+backing[j+1]**2;
    }
    if(fg>(end-base)*.00032){
      active++;
      mask+=Math.max(0,(bg-2*fg)/(bg+fg));
    }
  }
  if(!Number.isFinite(energy+edges+peak))throw new Error('配乐试听信号异常。');
  let join;
  if(at!==undefined){
    // Compare the middle of the handoff with its two shoulders. A single
    // attack should not outweigh a whole missing answer.
    const mid=Math.round((at-from)*12000);
    const level=(a,b)=>{
      let sum=0;
      for(let i=2*a;i<2*b;i++)sum+=(melody[i]+backing[i])**2;
      return Math.sqrt(sum/(2*(b-a)));
    };
    const width=Math.min(Math.round(.18*12000),Math.floor(mid/3),Math.floor((count-mid)/3));
    if(width>0){
      const before=level(mid-3*width,mid-width),after=level(mid+width,mid+3*width);
      const centre=level(mid-width,mid+width);
      const db=(a,b)=>20*Math.log10((a+.001)/(b+.001));
      const dip=Math.max(0,db(Math.min(before,after),centre));
      const jump=Math.abs(db(before,after));
      // A 50–100 ms hole between releases can disappear in a wider
      // average. Measure a short trough, not individual oscillations.
      const size=Math.max(1,Math.round(width/3));
      let floor=centre;
      for(let w=-2;w<=1;w++)floor=Math.min(floor,level(mid+w*size,mid+(w+1)*size));
      const gap=Math.max(0,db(Math.min(before,after),floor));
      join={at:round(at),dipDb:round(dip),stepDb:round(jump),gapDb:round(gap)};
    }
  }
  return {from:round(from),...(join&&{join}),rms:round(Math.sqrt(energy/count)),peak:round(peak),
    brightness:round(Math.sqrt(edges/Math.max(1e-9,energy))),masking:round(mask/Math.max(1,active))};
}

// Score the length and prominence of close collisions. Exclude passing
// notes, intentional tension and a short doubling at an edit point.
function interplay(plan,melody,music){
  const {tracks,sampleRate:rate}=plan;
  const other=tracks.slice(0,3).flatMap((part,i)=>part.notes.filter(n=>!n.lead&&(i!==0||n.support)))
    .sort((a,b)=>a.start-b.start);
  let start=0,weight=0,conflict=0,rigid=0,total=0;
  const threshold=.12*rate;
  const pulse=rate*60/plan.bpm;
  for(const n of melody){
    const length=n.end-n.start;
    if(length<threshold)continue;
    while(other[start]?.end<=n.start)start++;
    const beat=plan.tempoMap?.findLast(m=>m.at*rate<=n.start);
    const unit=beat?rate*60/beat.bpm:pulse;
    const strong=Math.abs((n.start-(beat?.at??0)*rate)/unit%1-.5)>.42;
    const salience=(strong?1:.54)*n.velocity/100;
    const feel=plan.sections.findLast(s=>s.start*rate<=n.start)?.feel??music?.feel;
    weight+=length*salience;
    let worst=0;
    for(let j=start;j<other.length&&other[j].start<n.end;j++){
      const p=other[j];
      const overlap=Math.min(n.end,p.end)-Math.max(n.start,p.start);
      if(overlap<threshold||overlap<.43*length)continue;
      const distance=Math.abs(n.pitch-p.pitch);
      const severity=distance===1?1:distance===0?.61:(distance===11||distance===13)?.28:0;
      worst=Math.max(worst,overlap*severity*(p.velocity/100));
    }
    conflict+=worst*salience*(feel==='tense'||music?.swing?.2:1);
  }
  for(let i=3;i<melody.length;i++){
    const [a,b,c,d]=melody.slice(i-3,i+1);
    if(d.start-a.start>pulse*5)continue;
    total++;
    const delta=c.start-b.start;
    if(Math.abs(b.start-a.start-delta)<.02*rate&&Math.abs(d.start-c.start-delta)<.02*rate&&
      Math.abs(d.velocity-b.velocity)<9&&Math.abs(c.velocity-a.velocity)<9)rigid++;
  }
  return {collision:round(conflict/Math.max(1,weight)),uniformity:round(rigid/Math.max(1,total))};
}

function assess(plan,request,variant){
  const {dialogue=[],music}=request;
  const {sampleRate:rate,tracks,duration}=plan;
  // A handoff moves the melody to another channel. Do not count a
  // piano's left hand or a guitar's inner strings as melodic jumps.
  const melody=tracks.flatMap((track,i)=>track.notes.filter(n=>!n.support&&(i===0||n.lead)))
    .sort((a,b)=>a.start-b.start);
  const first=Math.min(...tracks.map(t=>t.notes.length?t.notes[0].start/rate:duration));
  const focus=plan.accents.find(t=>t>1.6)??dialogue[0]?.[0]??(duration*.6);
  const windows=[Math.min(Math.max(0,duration-1.6),first)];
  const start=Math.max(0,Math.min(focus-.4,duration-1.6));
  if(Math.abs(start-windows[0])>1.1)windows.push(start);
  const ending=Math.max(0,duration-1.6);
  if(windows.every(t=>Math.abs(t-ending)>1.2))windows.push(ending);
  // A fixed middle window misses most instrument entries and exits.
  // Sample across the cue, including the last handoff. Explicit
  // silence, a picture hit and speech are not unintentional dropouts.
  const {moves,techniques}=scoreMoments(music??{},duration);
  const transitions=new Set([...moves,...techniques].flatMap(r=>[r.start,r.end])
    .concat(tracks.flatMap(p=>(p.rests??[]).flat())));
  const preview=windows.map(t=>listen(plan,t,request));
  const joins=[];
  for(const t of [...transitions].sort((a,b)=>a-b)){
    if(t<.32||t>duration-.32||t-joins.at(-1)<.48||
      plan.accents.some(s=>Math.abs(t-s)<.55)||
      [...dialogue,...(request.passages?.music??[])].some(([a,b])=>a<t+.55&&b>t-.55))continue;
    joins.push(t);
  }
  const selected=joins.length<=8?joins:
    Array.from({length:8},(_,i)=>joins[Math.round(i*(joins.length-1)/7)]);
  for(const t of selected){
    const from=Math.max(0,Math.min(duration-1.6,t-.8));
    const window=listen(plan,from,request,t);
    const same=preview.findIndex(w=>w.from===window.from&&!w.join);
    if(same<0)preview.push(window);
    else preview[same]=window;
  }
  preview.sort((a,b)=>a.from-b.from);
  const transitionCost=preview.reduce((worst,{join})=>join?Math.max(worst,
    Math.max(0,join.dipDb-6)*.018+Math.max(0,join.stepDb-9)*.009+
    Math.max(0,join.gapDb-11)*.012):worst,0);
  const {collision,uniformity}=interplay(plan,melody,music);
  const soft=['quiet','tender','wistful'].includes(music?.feel);
  let leaps=0,repeats=0,clutter=0,ascending=0;
  const onset=new Set();
  for(const [i,note] of melody.entries()){
    const t=note.start/rate;
    if(dialogue.some(([a,b])=>a<=t&&t<b))clutter+=note.velocity/127;
    onset.add(Math.round(t*20));
    if(!i)continue;
    const distance=note.pitch-melody[i-1].pitch;
    if(!distance)repeats++;
    if(distance>0)ascending++;
    if(Math.abs(distance)>(soft?6:9))leaps++;
  }
  let misses=0;
  for(const t of plan.accents){
    if(![-1,0,1].some(d=>onset.has(Math.round(t*20)+d)))misses++;
  }
  const count=Math.max(1,melody.length-1);
  const shape=Math.abs(ascending/count-(music?.feel==='bright'?.62:music?.feel==='wistful'?.37:.5));
  const target=soft?.22:.33;
  const heard=preview.filter(v=>v.rms>.001);
  const color=heard.reduce((s,v)=>s+Math.abs(v.brightness-target)+Math.max(0,v.peak-.92)*2+
    v.masking*(plan.direction.restrained?.46:1.25),0)/Math.max(1,heard.length);
  const space=collision*(soft?1.7:1.2)+uniformity*(music?.march||music?.heartbeat?0:.08);
  const penalty=(leaps*.8+repeats+clutter*.6)/count+shape*.4+color*.28+
    misses*.18/Math.max(1,plan.accents.length)+space+Math.min(.28,transitionCost);
  return {variant,melodyNotes:melody.length,leaps,repeats,misses,collision,uniformity,preview,penalty:round(penalty)};
}

// Fix only persistent, unintentional repetitions. Leave the timing grid,
// accented notes, rests, and synchronized picture cues intact.
function refine(plan,request){
  const notes=plan.tracks[0].notes;
  let repairs=0;
  for(let i=2;i<notes.length;i++){
    const n=notes[i],t=n.start/plan.sampleRate;
    if(n.support||n.connected||n.slur||n.pedal||n.pitch!==notes[i-1].pitch||n.pitch!==notes[i-2].pitch||
        plan.accents.some(a=>Math.abs(a-t)<.15))continue;
    const section=plan.sections.find(p=>t>=p.start&&t<p.end);
    if(!section||section.name==='resolve')continue;
    const chord=request.harmony[request.chords.indexOf(section.chord)];
    if(!chord)continue;
    const target=chord.notes.flatMap(p=>[p,p+12,p+24]).filter(p=>p>=55&&p<=81&&p!==n.pitch&&Math.abs(p-n.pitch)<=5)
      .sort((a,b)=>Math.abs(a-n.pitch)-Math.abs(b-n.pitch))
      .find(p=>!notes.some(m=>m.pitch===p&&m.start<n.end&&m.end>n.start));
    if(target!==undefined){n.pitch=target;repairs++;}
  }
  return repairs;
}

export function chooseScore(request,compose){
  const fixed=Number.isInteger(request.take)&&request.take>=0&&request.take<3;
  const choices=fixed?[request.take]:[0,1,2];
  const candidates=choices.map(variant=>{
    const plan=compose(variant);
    return {plan,review:assess(plan,request,variant)};
  });
  const best=candidates.reduce((a,b)=>b.review.penalty<a.review.penalty?b:a);
  const {plan,review}=best;
  let repairs=0,final=review;
  if(!request.performance?.names?.length&&!request.brandName&&review.repeats>=2){
    const lead=plan.tracks[0];
    const original=lead.notes;
    lead.notes=original.map(note=>({...note}));
    const changed=refine(plan,request);
    const after=changed?assess(plan,request,review.variant):review;
    if(after.penalty<review.penalty){
      repairs=changed;
      final=after;
    }else lead.notes=original;
  }
  plan.selection={variant:review.variant,reason:fixed?'retained':request.brandName?'brand':'audition',
    candidates:candidates.map(c=>c.review),repairs,final};
  return plan;
}
