import { Invalid } from './domain.mjs';
import { isQuartet } from './studio-intent.mjs';
import { singleLine } from './studio-acoustic.mjs';
import { articulate, playingStyle } from './studio-performance.mjs';
import { scoreMoments } from './studio-music-brief.mjs';

const colors={
  tender:  ['Fmaj7','Am7','Bbmaj7','Cadd9','Dm9','Gm7','Bbmaj7','Csus4'],
  bright:  ['Dadd9','Gmaj7','Bm7','A','D','Em7','G','Asus4'],
  wistful: ['Am9','Em7','Fmaj7','Cadd9','Dm9','Am7','Fmaj7','Esus4'],
  tense:   ['Cm','Dbmaj7','Cm9','Gsus4','Fm','Dbmaj7','Ab','G'],
  triumph: ['Eb','Bb','Cm7','Abadd9','Fm7','Ab','Bbsus4','Bb'],
  quiet:   ['Gadd9','D','Em7','Cmaj7','Am7','G','Cmaj7','Dsus2'],
};
export function scoreHarmony(fallback,music){
  if(music.swing)return ['Dm9','G','Cmaj7','Am7','Dm7','G','Em7','A'];
  return Object.hasOwn(colors,music.feel)?colors[music.feel]:fallback;
}

// A quarter note is the unit used by both the sequencer and MIDI. Compound
// time has two dotted-quarter pulses, unlike a waltz with three equal beats.
export function musicClock(bpm,music,duration){
  const meter=music.meter===6?6:music.meter===3?3:4;
  const steps=meter===4?16:12;
  const endBpm=music.endBpm;
  const ramp=Number.isFinite(endBpm)&&endBpm>=55&&endBpm<=180&&bpm!==endBpm;
  const line=[];
  const beat=60/bpm;
  // Solve the integral of the tempo ramp at each quarter. Use the same
  // piecewise clock for PCM samples and the MIDI conductor track.
  const slope=ramp?(endBpm-bpm)/duration:0;
  const time=i=>2*60*i/(bpm+Math.sqrt(Math.max(0,bpm*bpm+120*slope*i)));
  const totalBeats=duration*(bpm+slope*duration/2)/60;
  const whole=Math.max(1,Math.round(totalBeats));
  // Fit the last phrase to the loop. For non-integral lengths distribute
  // the fraction over several beats, never insert a second downbeat at
  // the seam. MIDI and the audio renderer share the adjusted clock.
  const fit=music.loop&&Math.abs(whole-totalBeats)>1e-6;
  const span=Math.min(whole,8);
  function boundary(i){
    const u=fit?Math.max(0,1-(whole-i)/span):0;
    return time(i+(totalBeats-whole)*u*u*(3-2*u));
  }
  if(ramp||fit){
    const count=fit?whole:Math.ceil(totalBeats-1e-8);
    for(let q=0;q<count;q++){
      const start=boundary(q);
      const speed=!fit&&q===count-1 ? bpm+slope*(start+duration)/2 :
        60/((fit&&q===count-1?duration:boundary(q+1))-start);
      line.push({at:start,bpm:speed});
    }
  }
  const at=q=>{
    if(!line.length)return q*beat;
    const i=Math.min(line.length-1,Math.floor(q));
    return line[i].at+(q-i)*60/line[i].bpm;
  };
  function bars(stop){
    const list=[];
    for(let i=0;i<200;i++){
      const q=i*steps/4, from=at(q);
      if(from>=stop-1e-7)break;
      list.push({from,to:Math.min(stop,at(q+steps/4)),time:step=>at(q+step/4)});
    }
    return list;
  }
  return {meter,steps,beat,bars,line};
}

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

// Generate an original interval contour and a subset of a metrical grid.
// Brand identity belongs to the contour. Cuts affect phrasing and dynamics.
export function themeFor(signature,variant,meter,feel){
  const salt=(i)=>signature[(i+variant*9)%signature.length];
  const polarity=['wistful','quiet'].includes(feel)?-1:1;
  let degree=polarity<0?2:salt(0)%2;
  const motif=[degree];
  for(let i=1;i<6;i++){
    const dir=(i<=2?polarity:i===5?-polarity:salt(i)%2?1:-1);
    const stride=1+Number(salt(i+5)%4===0);
    let next=degree+stride*dir;
    if(next<0||next>3)next=degree-dir;
    degree=clamp(next,0,3);
    motif.push(degree);
  }
  const steps=meter===4?16:12;
  const pulse=meter===6?6:4;
  const rhythm=[0];
  for(let i=1;i<6;i++){
    const max=steps-1-(5-i)*2;
    const onBeat=Math.round(i*steps/6);
    const next=clamp(onBeat+(salt(i+10)%3)-1,rhythm[i-1]+2,Math.floor(max));
    rhythm.push(next);
  }
  // Keep one inner pulse as a recognizable answer to the pickup.
  if(meter===4&&rhythm[2]<=6&&rhythm[4]>=10)rhythm[3]=2*pulse;
  return {motif,rhythm};
}

export function contour(music,duration,shots,cues,fps,beat){
  const {colors,moves,hits,techniques}=scoreMoments(music,duration);
  const anchors=hits.map(h=>({...h,amount:1}));
  let last=-1;
  for(const e of cues){
    const at=e.at??e.time??e.frame/fps;
    if(!(at>=0&&at<duration)||at-last<Math.min(.48,beat*.8)||anchors.some(h=>Math.abs(h.start-at)<.35))continue;
    const shot=shots.findLast(s=>s.start<=at);
    const physical=e.semantic==='contact'&&Number.isFinite(e.impulse);
    if(!physical&&!['hero','reveal','return','resolve','result','merge','export'].includes(e.semantic))continue;
    if(!physical&&(!shot||shot.texture==='speech'))continue;
    const amount=physical?clamp(Math.sqrt(Math.max(0,e.impulse))*.42,.1,.6):shot.texture==='theme'?.7:.25;
    anchors.push({start:at,amount,resolve:e.semantic==='resolve'});
    last=at;
  }
  const calm=feel=>['quiet','tender','wistful'].includes(feel);
  function at(t){
    const feel=colors.findLast(p=>p.start<=t&&t<p.end)?.feel??music.feel;
    let gain=feel==='quiet'?.71:feel==='wistful'?.77:feel==='tender'?.87:feel==='triumph'?1.12:feel==='tense'?1.04:1;
    for(const h of anchors){
      const delta=t-h.start;
      if(delta>=-Math.min(1.6,beat*2)&&delta<-.04)
        gain*=1-h.amount*.47*(1+delta/Math.min(1.6,beat*2));
      if(delta>=-.04&&delta<beat*1.5)
        gain*=1+h.amount*.24*(1-Math.max(0,delta)/(beat*1.5));
    }
    return {feel,gain:clamp(gain,.44,1.28),calm:calm(feel)};
  }
  return {moves,hits,anchors,at,techniques};
}

// Named players enter on the requested samples. 'only' and 'lead' assign
// the actual melodic line, even for a player originally seated in harmony.
export function seatPlayers({tracks,performance,moves,rate,samples,harmonyAt,beat,anchors=[]}){
  const names=performance?.names??[];
  if(names.length<2&&!moves.length)return;
  if(!names.length)return;
  const players=tracks.slice(0,names.length);
  if(names.length===1&&moves.length){
    const solo=moves.filter(m=>m.mode==='only');
    const lead=tracks[0];
    const avoid=(part,a,b)=>{
      if(a<b)(part.rests??=[]).push([a,b]);
    };
    if(!solo.length){
      // A guest arriving late leaves the original accompaniment playing.
      avoid(lead,0,moves[0].start);
      if(moves[0].start>0){
        const start=Math.round(moves[0].start*rate);
        const end=Math.min(samples,start+Math.round(.72*beat*rate));
        if(end>start)lead.notes.push({start,end,pitch:harmonyAt(moves[0].start).notes[1]+12,velocity:82,pan:0});
      }
    }
    return;
  }
  const source=tracks.slice(0,4).map(t=>[...t.notes].sort((a,b)=>a.start-b.start||b.velocity-a.velocity));
  const entries=new Map(names.map(name=>[name,moves.filter(e=>e.names.includes(name))]));
  function isPresent(name,t){
    const parts=entries.get(name);
    if(!parts.length||(isQuartet(names)&&parts.every(m=>m.mode==='lead')))return true;
    // Solo/lead instructions on named ensemble members normally only
    // change the foreground. A timed entrance or guest span controls when
    // a musician is on stage, independently of subsequent changes of role.
    const entry=parts.find(m=>!m.keep);
    if(!entry)return true;
    if(parts.some(m=>m.start<=t&&t<m.end&&(!m.keep||m.start>=entry.start)))return true;
    return parts.some(m=>m.keep&&m.start<entry.start&&m.start<=t);
  }
  const boundaries=[...new Set([0,samples,...moves.flatMap(m=>[Math.round(m.start*rate),Math.round(m.end*rate)])])].sort((a,b)=>a-b);
  if(!moves.length&&names.length===2)return;
  for(const track of tracks.slice(0,4))track.notes=[];
  // A change to another player's part is not a note-off. First collect
  // continuous assignments, then play each part across its own boundaries.
  const spans=new Map(players.map(part=>[part,[]]));
  const leftHand=[];
  function assign(list,start,end,role){
    const prev=list.at(-1);
    if(prev&&prev.role===role&&prev.end===start)prev.end=end;
    else list.push({start,end,role});
  }
  for(let i=0;i<boundaries.length-1;i++){
    const start=boundaries[i],end=boundaries[i+1],t=(start+.5)/rate;
    const directions=moves.filter(e=>e.start<=t&&t<e.end);
    const last= directions.findLast(m=>m.mode==='only'||m.mode==='lead');
    const active=players.filter(track=>isPresent(track.instrument,t) &&
      (!last||last.mode!=='only'||last.names.includes(track.instrument)||
       directions.some(e=>e.start>last.start&&e.names.includes(track.instrument))));
    for(const p of players)if(!active.includes(p)){
      (p.rests??=[]).push([start/rate,end/rate]);
    }
    if(!active.length)continue;
    const solo=active.find(p=>last?.names.includes(p.instrument))??active[0];
    const ordered=[solo,...active.filter(p=>p!==solo)];
    const lower=ordered.slice(1).find(p=>p.instrument==='cello');
    const voices=lower?[1,2]:[1,2,3];
    for(const [j,part] of ordered.entries()){
      const role=j===0?0:part===lower?3:voices.shift();
      assign(spans.get(part),start,end,role);
    }
    // If the same pianist is still playing, keep the left hand under
    // the answer. Never double a cellist already playing the bass.
    const poly=ordered.find(p=>!singleLine(p.instrument));
    if(!lower&&poly&&ordered.length<=2)assign(leftHand,start,end,poly);
  }
  const locked=new Set(anchors.map(a=>Math.round(a.start*rate)));
  const leadEnds=new Set([...spans.values()].flat().filter(s=>!s.role).map(s=>s.end));
  for(const [part,list] of spans)for(const {start,end,role} of list){
    const line=source[role],mono=singleLine(part.instrument);
    const notes=line.filter(n=>n.start>=start&&n.start<end).map(n=>({...n}));
    const first=notes[0];
    // At a handoff, take over the sounding pitch. If the same key is
    // due almost immediately, make one attack instead of a double hit.
    if(!first||first.start>start&&(start>0||moves.some(m=>!m.start&&m.names.includes(part.instrument)))){
      const held=line.findLast(n=>n.start<start&&n.end>start);
      const chord=harmonyAt((start+.5)/rate);
      let pitch=held?.pitch??(role===3?chord.bass:chord.notes[(role+1)%3]+12);
      if(!role&&leadEnds.has(start)&&held&&start-held.start<beat*rate*.62&&first&&!locked.has(start)){
        // The outgoing player just struck this key. Approach the next
        // downbeat with a step from the adjacent harmonies if possible.
        const next=harmonyAt(first.start/rate);
        const pool=[...chord.notes,...next.notes,...harmonyAt(Math.max(0,start/rate-beat)).notes];
        const direction=Math.sign(first.pitch-pitch);
        const step=[2,1,3].map(d=>pitch+d*direction).find(p=>direction&&
          direction*(first.pitch-p)>0&&pool.some(q=>(p-q)%12===0));
        if(step!==undefined)pitch=step;
      }
      const near=first&&first.start-start<rate*(first.pitch===pitch?beat*.58:.12);
      if(near&&!locked.has(first.start))first.start=start;
      else {
        const stop=Math.min(end,first?.start??end,start+Math.round(beat*.92*rate));
        if(stop-start>=rate*.014)notes.unshift({start,end:stop,pitch,
          velocity:held?Math.round(.87*held.velocity):role?58:79,pan:role?.19:-.08});
      }
    }
    let last;
    for(const n of notes){
      // A staggered pad chord is still one voicing. A wind or string
      // soloist plays a single note of it, not a row of 12 ms grace notes.
      if(mono&&(last===n.start||role===2&&n.start-last<.09*rate&&!locked.has(n.start)))continue;
      if(n.end>end&&end-n.start<rate*Math.min(.115,beat*.26)&&n.start!==start&&!locked.has(n.start))continue;
      last=n.start;
      part.notes.push({...n,end:Math.min(end,n.end),
        ...(role===0&&part!==tracks[0]&&{lead:true}),...(role!==0&&part===tracks[0]&&{support:true}),
        velocity:role?Math.max(1,Math.round(n.velocity*.86)):n.velocity});
    }
  }
  for(const {start,end,role:part} of leftHand){
    // When a cellist leaves mid-bar the left hand can catch the
    // sounding bass. Do not double it again just before a downbeat.
    const held=source[3].findLast(n=>n.start<start&&n.end>start);
    if(held&&Math.min(held.end,end)-start>=.36*beat*rate){
      part.notes.push({...held,start,support:true,end:Math.min(end,held.end),
        velocity:Math.round(held.velocity*.44)});
    }
    for(const n of source[3])if(n.start>=start&&n.start<end&&Math.min(end,n.end)-n.start>=.08*rate)
      part.notes.push({...n,support:true,end:Math.min(end,n.end),velocity:Math.round(n.velocity*.51)});
  }
}

// Limit a solo to a time range without changing the rest of the score.
export function focusPlayers(tracks,solos,duration){
  if(!solos?.length)return;
  for(const {names,from,to} of solos){
    if(from>=duration||to<=from)continue;
    const chosen=tracks.filter(p=>names.includes(p.instrument)&&p.notes.length);
    if(!chosen.length)throw new Invalid('当前配乐没有这件乐器，无法在这一段单独保留它。');
    for(const track of tracks)if(!chosen.includes(track))(track.rests??=[]).push([from,Math.min(to,duration)]);
  }
  for(const track of tracks)if(track.rests){
    const spans=[];
    for(const [a,b] of track.rests.sort((a,b)=>a[0]-b[0])){
      const p=spans.at(-1);
      if(p&&a<=p[1])p[1]=Math.max(b,p[1]);
      else spans.push([a,b]);
    }
    track.rests=spans;
  }
}

export function playStyle(track,music,rate,beat,samples,harmonyAt,techniques=[],strumPart=track.name==='melody'){
  const {instrument,notes}=track;
  if(!notes.length)return;
  if(instrument==='guitar'&&strumPart){
    const chords=[];
    const attacks=notes.filter(n=>!n.support);
    for(const [i,n] of attacks.entries()){
      const next=attacks[i+1]?.start??samples;
      if(next-n.start<.23*rate||!playingStyle(music,techniques,instrument,n.start/rate).strum)continue;
      // Use the current chord's third and fifth, voiced below the melody.
      const harmony=harmonyAt(n.start/rate);
      const strings=[...new Set(harmony.notes.slice(0,3).map(p=>{
        while(p>=n.pitch)p-=12;
        while(p<n.pitch-15)p+=12;
        return p;
      }).filter(p=>p>=40&&p<n.pitch-1))].sort((a,b)=>a-b);
      strings.push(n.pitch);
      if(i%2||n.lead&&!attacks[i-1]?.lead)strings.reverse();
      const offset=Math.min((.011+.004*(i%3))*rate,(next-n.start)/8,(n.end-n.start)/(strings.length+1));
      for(const [j,pitch] of strings.entries()){
        const start=Math.round(n.start+j*offset);
        if(n.end-start>=rate*.008)chords.push({...n,pitch,start,
          ...(pitch!==n.pitch&&{support:true,...(n.lead&&{lead:false})}),velocity:Math.max(1,Math.round(n.velocity*(pitch===n.pitch ? .91 : .63-.045*j)))});
      }
      n.discard=true;
    }
    track.notes=[...notes.filter(n=>!n.discard),...chords].sort((a,b)=>a.start-b.start);
  }
  articulate(track,music,rate,techniques);
}
