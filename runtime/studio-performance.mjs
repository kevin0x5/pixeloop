// Performance instructions change how a note is played, not who is on stage.
const controls=[
  ['felt',/毛毡(?:钢琴)?|柔音踏板|轻触琴键|felt piano|soft pedal|una corda/i],
  ['pedal',/(?<!柔音)(?:延音)?踏板|(?<!soft )\b(?:sustain )?pedal\b/i],
  ['strum',/扫弦|扫奏|\bstrum/i],
  ['pick',/指弹|分解和弦|fingerpick/i],
  ['muted',/闷音|闷奏|掌根制音|palm[- ]mut/i],
  ['brightPick',/拨片|靠琴桥|近琴桥|plectrum|flatpick|near the bridge/i],
  ['lightBow',/轻弓|靠指板|轻拉|light bow|sul tasto/i],
  ['pizzicato',/拨奏|弹拨|拨弦|pizz(?:icato)?\b/i],
  ['vibrato',/揉弦|颤音(?!琴)|vibrato/i],
  ['short',/跳弓|断奏|跳音|staccato|spiccato/i],
  ['pianissimo',/极弱(?:奏|音|地|力度)?|很轻地(?:弹|演奏)|轻轻弹|轻触琴键|\bpianissimo\b|\bppp?\b|\bvery soft(?:ly)?\b/i],
  ['longBow',/长弓|长音|拉长每个音|持续运弓|\blong (?:bows?|notes?|tones?)\b|\bsustained (?:bows?|notes?|tones?|cello|strings|violin|viola)\b/i],
  ['legato',/连弓|连奏|legato/i],
];
const bowed=new Set(['violin','viola','cello','strings']);
export function technique(text){
  const change={};
  for(const [key,pattern] of controls){
    const i=text.search(pattern);
    if(i<0)continue;
    change[key]=!/(?:不想要|不要|不再|去掉|取消|不用|关闭|停止|无|不|without|no|avoid)\s*(?:用|使用|加|踩|带|的)?\s*$/i.test(text.slice(0,i));
  }
  if((change.legato||/弓奏|拉奏|用弓|跳弓|\barco\b/i.test(text))&&change.pizzicato===undefined)change.pizzicato=false;
  if(/普通钢琴|正常触键|normal touch/i.test(text))change.felt=false;
  if(/恢复(?:正常|原来)?力度|正常(?:力度|触键)|\bnormal (?:touch|dynamics)\b/i.test(text))change.pianissimo=false;
  if(/恢复正常(?:节奏|弓法)|短弓|\bshort bows?\b/i.test(text))change.longBow=false;
  if(change.longBow&&change.pizzicato===undefined)change.pizzicato=false;
  if(change.pick){
    change.brightPick=false;
    change.strum=false;
  }else if(change.strum)change.pick=false;
  if(change.legato)change.short=false;
  if(change.short)change.legato=false;
  return change;
}

export function playingStyle(music,rules,instrument,time){
  let style=music;
  for(const r of rules){
    if(time>=r.start&&time<r.end&&(!r.names?.length||r.names.includes(instrument)))
      style={...style,...r.change};
  }
  return style;
}

export function articulate(track,music,rate,rules){
  const {instrument}=track;
  if(!['piano','flute','guitar','harp','rhodes','marimba','vibes'].includes(instrument)&&!bowed.has(instrument))return;
  for(const n of track.notes){
    const style=playingStyle(music,rules,instrument,n.start/rate);
    if(style.pianissimo&&instrument==='piano'){
      // Preserve accents and left hand balance within the quiet register.
      // MIDI and the rendered instrument must agree on the hammer speed.
      n.velocity=Math.min(n.velocity,Math.round(13+.31*n.velocity));
    }
    if(instrument==='piano'){
      if(style.felt)n.felt=true;
      if(style.pedal!==false&&!style.short)n.pedal=style.pedal?1:.6;
    }
    if(instrument==='guitar'){
      if(style.pick)n.pick=true;
      if(style.muted)n.muted=true;
      if(style.brightPick){delete n.pick;n.brightPick=true;}
    }
    if(bowed.has(instrument)){
      if(style.pizzicato)n.pizzicato=true;
      if(style.lightBow)n.lightBow=true;
      if(style.longBow&&!style.short&&!style.pizzicato)n.longBow=true;
    }
    if(bowed.has(instrument)||instrument==='flute'){
      if(style.vibrato!==undefined)n.vibrato=style.vibrato;
      if(style.legato&&!n.pizzicato)n.legato=true;
    }
    if(style.short){
      n.short=true;
      n.end=n.start+Math.max(1,Math.round((n.end-n.start)*.48));
    }
  }
}

// Leave time for the last note to speak before a rest. A plucked chord
// can keep ringing under the next finger, but never across a new harmony,
// an intentional break, speech or a repeated key.
export function linkPerformance(track,{rate,beat,sections,rests,anchors,dialogue}){
  const {instrument,notes}=track;
  const plucked=instrument==='guitar'||instrument==='harp';
  const strings=bowed.has(instrument);
  if(!plucked&&!strings&&!['flute','piano','rhodes'].includes(instrument))return;
  const ends=[...rests,...dialogue].map(([a])=>Math.round(a*rate));
  const changes=sections.filter((s,i)=>s.chord!==sections[i+1]?.chord).map(s=>Math.round(s.end*rate));
  const phraseEnds=rests.map(([a])=>Math.round(a*rate));
  const repeat=new Map();
  let following;
  for(let i=notes.length-1;i>=0;i--){
    const n=notes[i],t=n.start/rate;
    const strong=anchors.some(a=>Math.abs(a.start-t)<.075);
    const gap=following?(following.start-n.end)/rate:Infinity;
    if(!strong){
      const release=phraseEnds.find(stop=>stop>=n.end&&stop-n.end<.32*rate);
      const endWeight=release===undefined?1:.78+.22*Math.min(1,(release-n.end)/(.32*rate));
      const phrase=gap>beat*.46&&!n.slur&&!n.short?.92:1;
      const strength=n.velocity>84?84+.49*(n.velocity-84):n.velocity;
      n.velocity=Math.max(1,Math.round(strength*endWeight*phrase));
    }
    if(plucked&&!n.muted&&!n.short&&gap<beat*.56){
      const ring=Math.round(rate*Math.min(instrument==='harp'?.82:.49,beat*.86));
      const stop=Math.min(changes.find(v=>v>n.start)??n.end,repeat.get(n.pitch)??Infinity,
        ...ends.filter(v=>v>n.start));
      n.end=Math.max(n.end,Math.min(n.end+ring,stop));
    }
    repeat.set(n.pitch,n.start);
    following=n;
  }
}

// Release before harmony changes, a repeated key, rests or the end of the
// cue. Each pedal lane is shared by all notes on the MIDI channel.
export function pedalPart(track,rate,beat,sections,rests){
  if(track.instrument!=='piano')return;
  const cuts=[...sections.filter((s,i)=>s.chord!==sections[i+1]?.chord).map(s=>s.end),
    ...rests.map(r=>r[0])].map(t=>Math.round(t*rate));
  for(const n of track.notes)if(!n.pedal)cuts.push(n.start);
  cuts.sort((a,b)=>a-b);
  const next=new Map(),spans=[];
  // Look ahead from the key being released. An earlier note deleted in a
  // muted passage must not change the pedalling of a later phrase.
  for(let i=track.notes.length-1;i>=0;i--){
    const n=track.notes[i],repeat=next.get(n.pitch)??Infinity;
    next.set(n.pitch,n.start);
    if(!n.pedal)continue;
    const stop=Math.min(repeat,cuts.find(v=>v>n.start)??n.end);
    const limit=stop-Math.round(rate*(n.velocity>95?.036:.022));
    const until=Math.min(limit,n.end+Math.round(rate*n.pedal*Math.min(beat*1.2,.91)));
    delete n.pedal;
    if(until-n.end>=.018*rate)spans.push([n.end,until,limit]);
  }
  if(!spans.length)return;
  const pedals=[];
  let ceiling=0;
  for(const [a,b,limit] of spans.sort((p,q)=>p[0]-q[0])){
    const last=pedals.at(-1);
    if(last&&last[1]>=a){
      ceiling=Math.min(ceiling,limit);
      last[1]=Math.min(ceiling,Math.max(last[1],b));
    }else{
      pedals.push([a,b]);
      ceiling=limit;
    }
  }
  for(const note of track.notes){
    const span=pedals.find(([a,b])=>a<=note.end&&note.end<b);
    if(span)note.pedal=(span[1]-note.end)/rate;
  }
  track.pedals=pedals;
}
