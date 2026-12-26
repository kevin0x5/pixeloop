// Three inner voices over a separate bass. Keep thirds/suspensions and
// extensions, even when the root is already present in the left hand.
const abs=Math.abs;
const mod=n=>((n%12)+12)%12;
function positions(chord,open){
  const tones=chord.notes;
  const core=tones.length>3?[tones[1],tones[2],tones[3]]:tones;
  const groups=[core];
  if(tones.length>4)groups.push([tones[1],tones[3],tones[4]]);
  const choices=[];
  for(const group of groups){
    const [a,b,c]=group.map(p=>Array.from({length:24},(_,i)=>i+46).filter(v=>mod(p-v)===0));
    for(const x of a)for(const y of b)for(const z of c){
      const pitch=[x,y,z].sort((l,r)=>l-r);
      const [low,mid,high]=pitch;
      const spread=high-low;
      if(spread>18||low===mid||mid===high)continue;
      const cost=abs(spread-(open?13:9))*.3+abs(mid-57)*.41+
        Math.max(0,8+chord.bass-low)*2.3+Math.max(0,high-65)*1.28+
        Math.max(0,(low<53?4:3)-(mid-low))*3+Math.max(0,2-(high-mid))*3;
      choices.push({pitch,cost});
    }
  }
  return choices;
}

function movement(a,b){
  let cost=0;
  for(let i=0;i<3;i++){
    const distance=abs(a[i]-b[i]);
    cost+=distance*.8+Math.max(0,distance-4)**2-(distance===0?.7:0);
  }
  return cost;
}

// Minimise travel over the whole phrase. A locally easy inversion can
// otherwise strand the next chord an octave above the previous one.
export function voiceChords(chords,open=false,loop=false){
  let previous=[],first;
  for(const chord of chords){
    const choices=positions(chord,open);
    if(!previous.length){
      if(loop)first=choices.sort((a,b)=>a.cost-b.cost)[0];
      previous=first?[first]:choices;
      continue;
    }
    for(const choice of choices){
      let best=Infinity;
      for(const prev of previous){
        const cost=prev.cost+movement(prev.pitch,choice.pitch);
        if(cost>=best)continue;
        best=cost;
        choice.prev=prev;
      }
      choice.cost+=best;
    }
    previous=choices;
  }
  if(first)for(const last of previous)last.cost+=movement(last.pitch,first.pitch);
  const path=[];
  let winner=previous.sort((a,b)=>a.cost-b.cost)[0];
  for(;winner;winner=winner.prev)path.push(winner.pitch);
  return path.reverse();
}

// Follow the contour but avoid a high accompaniment doubling the lead.
// A returning answer reverses direction and keeps jumps within a hand span.
export function answerPitch(voices,lead,prev,index,descending){
  const degree=[0,1,2,1,0,2,1,2][index%8];
  const desired=voices[descending?2-degree:degree]+(lead>74?5:2);
  const choices=[];
  for(const p of voices)for(const n of [p-12,p,p+12]){
    if(n<50||n>75)continue;
    const interval=lead-n;
    const dist=abs(n-prev);
    const crowd=lead?(abs(interval)<2?10:interval<0?3:0):0;
    const cost=crowd+abs(n-desired)*.83+Math.max(0,dist-5)*1.35+(dist===0?5:0);
    choices.push({n,cost});
  }
  return choices.sort((a,b)=>a.cost-b.cost)[0].n;
}

// An answering phrase can step through the next harmony instead of
// arpeggiating the same triad again. Keep accents and the first call.
export function answerStep(pitch,previous,target,chord,next){
  const direction=Math.sign(target-previous);
  if(!direction||abs(target-previous)>7)return pitch;
  const pool=[...chord.notes,...next.notes].map(mod);
  for(const delta of [2,1,3]){
    const candidate=previous+delta*direction;
    if(candidate>=59&&candidate<=81&&candidate!==target&&pool.includes(mod(candidate))&&
        abs(target-candidate)<=3)return candidate;
  }
  return pitch;
}

// Preserve the opening call when the theme returns. Vary the answer,
// leaving the primary pulses of simple and compound time distinct.
const phrasing={
  3:[[0,4,6,8],[0,3,4,8],[0,2,4,8],[0,6,8],[0,4,8,10],[0,4,6,8,10]],
  6:[[0,2,4,6,10],[0,4,6,8,10],[0,2,6,8],[0,4,6],[0,3,6,10],[0,2,4,6,8,10]],
  4:[[0,8,14],[0,6,8,12],[0,4,10,14],[0,8,12],[0,4,8,14],[0,4,6,10,12]],
};
export function phraseRhythm(meter,bar,variant,section){
  const patterns=phrasing[meter];
  if(!bar||section==='reprise')return patterns[0];
  if(section==='bridge')return patterns[bar%2?4:5];
  if(section==='break'||bar%4===3)return patterns[3];
  if(bar%4===0)return patterns[0];
  return patterns[[1,2,4][(bar+variant)%3]];
}

// Consider both neighbours before stepping through a change of register.
// The original line is always a candidate. Moving an anchor, a non-chord
// passing tone or the head of a returning theme is never a candidate.
export function connectLine(notes,sections,harmonyAt,rate,beat,anchors,loop){
  const line=[...notes].sort((a,b)=>a.start-b.start);
  let paths=[];
  for(const [i,n] of line.entries()){
    const at=n.start/rate;
    const part=sections.findLast(s=>s.start<=at+.5/rate);
    const chord=harmonyAt(at);
    const fixed=!i||part?.name==='resolve'||part?.name==='reprise'||part?.feel==='tense'||
      anchors.some(h=>abs(h.start-at)<.09)||!chord.notes.some(p=>mod(p-n.pitch)===0);
    const pool=new Set([n.pitch]);
    if(!fixed)for(const p of chord.notes){
      for(const q of [p,p+12,p+24])if(q>=59&&q<=79&&abs(q-n.pitch)<=12)pool.add(q);
    }
    const distance=(a,b)=>{
      const gap=abs(a-b);
      return gap===0?3.7:Math.max(0,gap-5)**2*.32;
    };
    const pause=i?(n.start-line[i-1].end)/rate:0;
    paths=[...pool].map(pitch=>{
      const deviation=abs(pitch-n.pitch);
      const edit=deviation?(.85+.17*deviation+(mod(deviation)?1.05:0)):0;
      let best=Infinity,prev;
      for(const p of paths){
        const cost=p.cost+distance(p.pitch,pitch)*(pause>beat?.18:1);
        if(cost<best){best=cost;prev=p;}
      }
      const seam=loop&&i===line.length-1?distance(pitch,line[0].pitch):0;
      return {pitch,prev,cost:edit+seam+(prev?best:0)};
    });
  }
  let path=paths.sort((a,b)=>a.cost-b.cost)[0];
  for(let i=line.length-1;i>=0;i--,path=path.prev)line[i].pitch=path.pitch;
}

// Keep a picture accent fixed. If it would land more than an octave
// from the pickup, look for an intermediate chord tone that softens both
// sides of the jump. Never simply move the leap one note earlier.
export function leadIntoHit(notes,at,rate,beat,pitch,harmonyAt,anchors){
  const before=notes.filter(n=>n.start<at*rate).sort((a,b)=>b.start-a.start);
  const [n,previous]=before;
  if(!previous||abs(n.pitch-pitch)<10||at-n.start/rate>beat*2||
      anchors.some(h=>abs(h.start-n.start/rate)<.12))return;
  const chord=harmonyAt(n.start/rate);
  const cost=p=>Math.max(abs(p-previous.pitch),abs(pitch-p))+.13*abs(p-n.pitch);
  const targets=chord.notes.flatMap(p=>[p,p+12,p+24]).filter(p=>p>=58&&p<=80&&
    p!==previous.pitch&&p!==pitch&&abs(p-previous.pitch)<=8&&abs(pitch-p)<=8);
  const best=targets.sort((a,b)=>cost(a)-cost(b))[0];
  if(best!==undefined&&cost(best)<cost(n.pitch))n.pitch=best;
}
