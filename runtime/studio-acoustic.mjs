// Sample-clocked instrument voices shared by the arranger and authored scores.
// MIDI note-off starts damping. The renderer owns the remaining resonance.
import {pluckedString,pianoPlayer,quietTouch} from './studio-strings.mjs';
import {sustainedPlayer} from './studio-bow.mjs';

export const acousticPrograms = Object.freeze({
  piano:0, rhodes:4, marimba:12, vibes:11, guitar:24, violin:40, viola:41,
  cello:42, strings:48, harp:46, flute:73,
});
const tau = 2 * Math.PI;
const mono = new Set(['flute','violin','viola','cello']);
export const singleLine = instrument=>mono.has(instrument);
const ranges = { flute:[60,94], violin:[55,95], viola:[48,84], cello:[36,69], guitar:[40,84], marimba:[36,89], vibes:[53,89] };

export function phrasePart(track, rate, seed, beat, meter=4,tempoMap=[],rests=[]) {
  const { instrument, notes } = track;
  if (!Object.hasOwn(acousticPrograms,instrument)) return;
  const single = mono.has(instrument);
  const [lo,hi] = ranges[instrument] ?? [24,96];
  let previous, phraseStart = 0, stroke = -1;
  for (const note of notes) {
    while (note.pitch < lo) note.pitch += 12;
    while (note.pitch > hi) note.pitch -= 12;
    if (single) {
      if (previous && note.start - previous.start < rate * .015) {
        note.omit = true;
        continue;
      }
      if(previous&&rests.some(([a,b])=>previous.start<Math.round(a*rate)&&note.start>=Math.round(b*rate)))previous=undefined;
      const gap = previous && note.start - previous.end;
      const breath = instrument === 'flute' && note.start - phraseStart > rate * 3.6;
      if (!previous || gap > rate * .16 || breath || previous.pizzicato!==note.pizzicato) phraseStart = note.start;
      if (previous) {
        if (breath) previous.end = Math.min(previous.end, note.start - Math.min(
          Math.round(rate * .095), Math.floor((note.start - previous.start) / 3)));
        else if (note.pitch === previous.pitch) {
          // Separate repeated attacks. A slur here swallows the second note.
          const release = Math.min(Math.round(rate*.032), Math.floor((note.start-previous.start)*.2));
          previous.end = Math.min(previous.end,note.start-release);
        } else if (!note.short&&!previous.short&&!note.pizzicato&&!previous.pizzicato&&
          gap < rate * (note.legato?.26:.105) && Math.abs(note.pitch - previous.pitch) < 8) {
          note.connected = true;
          if(instrument!=='flute')note.slide=previous.pitch-note.pitch;
          previous.end = note.start;
          previous.slur = true;
        }
        previous.end = Math.min(previous.end, note.start);
      }
    }
    if(['strings','violin','viola','cello','guitar','harp'].includes(instrument)){
      if(!note.connected&&note.start!==previous?.start)stroke=-stroke;
      note.stroke=stroke;
    }
    // A repeatable variation in touch and phrase weight, without shifting
    // a downbeat or a sync point relative to the picture.
    const touch = Math.sin(note.start / rate * 2.1 + seed * .11 + note.pitch * .7);
    // Shape two bars as a phrase. Derive accents from the grid, so cutting
    // notes under a line of speech cannot rephrase the rest of the piece.
    let weight = 1;
    if ((!note.support&&track.name==='melody'||note.lead) && beat>0) {
      const bar=meter===4?4:3;
      const t=note.start/rate;
      const q=tempoMap.findLastIndex(mark=>mark.at<=t+.5/rate);
      const quarter=q<0?t/beat:q+(t-tempoMap[q].at)*tempoMap[q].bpm/60;
      const position=(quarter+.0002)%(bar*2);
      weight = .93 + .15*Math.sin(position*Math.PI/(bar*2)) - .11*Math.max(0,position-2*bar+1.5);
      if (note.connected)weight*=.94;
      if (note.stroke<0)weight*=.97;
      if (position%bar < .01) weight += .07;
    }
    note.velocity = Math.min(127,Math.max(1,Math.round(note.velocity * weight * (1 + .045*touch))));
    previous = note;
  }
  if (single) track.notes = notes.filter(n => !n.omit);
}

// Struck bars and strings radiate different partials as they decay. On a
// plucked string the excitation point also determines the missing harmonics.
function resonators(kind,hz,rate,touch){
  const modes = [];
  function add(ratio, amplitude, decay, side=0, phase=0) {
    if (hz * ratio >= rate * .47) return;
    const angle = tau * hz * ratio / rate, loss = Math.exp(-decay/rate);
    modes.push({ x:amplitude*Math.cos(phase), y:amplitude*Math.sin(phase), cos:loss*Math.cos(angle), sin:loss*Math.sin(angle), side });
  }
  if (kind === 'marimba' || kind === 'vibes') {
    const wood = kind === 'marimba';
    add(1, .99, wood ? 3.8 : 1.3);
    add(wood ? 3.98 : 4.01, .16+.32*touch, wood ? 15 : 6, .07);
    add(wood ? 9.17 : 10.1, .24*touch, wood ? 39 : 14, -.07);
    add(wood ? 16.2 : 14.8, .12*touch*touch, 53);
  } else if (kind === 'rhodes') {
    add(1, .94, 1.1);
    add(2, .29*touch, 3.1);
    add(2.99, .22*touch, 5);
    add(5.97, .36*touch*touch, 15);
  } else {
    const body=kind==='guitar'?[102,205,370]:kind==='harp'?[139,291,486]:
        kind==='cello'?[108,217,461]:kind==='viola'?[209,367,492]:[278,465,558];
    add(body[0]/hz,.126*touch,22);
    add(body[1]/hz,.091*touch,28,.08);
    add(body[2]/hz,.059*touch,34,-.09);
  }
  return modes;
}

export function acousticVoice(note, instrument, rate, gain, seed, links) {
  const {from,to}=links??{};
  const {start, end:release, pitch, velocity, pan=0, connected, slur} = note;
  let state = (seed ^ Math.imul((note.origin??start)+1,0x85ebca6b) ^ (pitch<<18)) >>> 0;
  const random = () => ((state=(Math.imul(state,1664525)+1013904223)>>>0)/2147483648-1);
  const color = .5 + random()*.5, hz = 440 * 2 ** ((pitch-69)/12);
  const touch = velocity/127, wind = instrument==='flute';
  const section = instrument==='strings', piano=instrument==='piano';
  const pluck=instrument==='harp'||instrument==='guitar'||note.pizzicato;
  const sustained = !pluck&&(section || mono.has(instrument));
  const mallet = instrument==='marimba' || instrument==='vibes';
  const vibrato = tau*(4.65+color*1.15)/rate;
  const rise = connected ? .014 : wind ? .043 : sustained ? (note.short?.021:section?.121:.076)*(1.34-.59*touch)
    : mallet ? .0015 : pluck ? .0021 : piano ? (note.felt?.003:.0016)*(1.45-touch) : .0035;
  const attack = Math.max(1,Math.min(rise*rate*(note.takeover?.56:1),(release-start)*.43));
  const tail = note.muted?.054:slur?.038:note.short?.082:wind?.117:section&&!pluck?.36:sustained?.18:
    instrument==='harp'?.75:mallet?.45:piano?.22+.14*(1-touch)+(note.pedal?.14:0):.33;
  const pedal=piano?Math.max(0,note.pedal??0):0;
  const dampAt=release+Math.round(pedal*rate);
  const end=to?release:dampAt+Math.max(1,Math.round(tail*rate));
  const decay=to?1:Math.exp(-(slur?3:6)/(end-dampAt));
  const left = Math.sqrt(1-pan), right = Math.sqrt(1+pan);
  // A bowed note keeps radiating after the attack. Match its sustained
  // energy to the quicker decay of a pluck before summing the desks.
  const balance=wind?.88:note.pizzicato?1.07:section?.69:sustained?.563:piano?.9:1;
  const strength=sustained&&velocity>91?91+.63*(velocity-91):velocity;
  const level=gain*strength/100*balance;
  const keys=piano&&pianoPlayer(hz,rate,touch,color,note.felt,note.pedal);
  const modes=sustained||piano?[]:resonators(instrument,hz,rate,touch);
  const string=pluck&&hz<.45*rate&&pluckedString(hz,rate,{
    position:(note.pick?.245:note.brightPick?.108:instrument==='harp'?.155:.2)+.032*color+.009*(note.stroke??0),
    touch,muted:note.muted,pick:note.brightPick,harp:instrument==='harp',bowed:note.pizzicato,
  });
  const player=sustained&&sustainedPlayer(note,instrument,hz,rate,touch,color,links);
  let slow=0,fast=0,damp=1,onset=from?0:1;
  const transition=Math.min(.042*rate,(release-start)*.66);
  const leftGain=level*left,rightGain=level*right;
  const high = 1-Math.exp(-tau*(wind?6600:sustained?4500:1800+4500*touch)/rate);
  const low = 1-Math.exp(-tau*(wind?1450:sustained?830:410)/rate);
  const hardness=note.felt?.19:note.pick?.39:note.brightPick?1.42:1;
  const onsetLoss = Math.exp(-(sustained ? 23 : mallet ? 195 : piano ? 63 : 112)/rate);
  // The broad impact and quieter vibration of the key bed have separate
  // time scales. Band-limit both and let a felt hammer absorb the edge.
  const woodLoss=Math.exp(-13/rate),woodFilter=1-Math.exp(-tau*135/rate);
  const soft=piano?quietTouch(touch):0;
  const feltFilter=1-Math.exp(-tau*(690+touch*1530)*(1-.43*soft)/rate);
  const hammer=(.38+.44*touch)*hardness*(1-.48*soft);
  const keyNoise=(.39+.23*touch)*(1-.32*soft);
  const bedLoss=Math.exp(-(note.pedal?2.6:3.8)/rate);
  let wood=0,fibre=0,contact=1,bed=1;
  return {end, mix(out,offset,count) {
    for(let i=Math.max(start,offset);i<Math.min(end,offset+count);i++){
      const elapsed=i-start;
      if(from&&elapsed===0){slow=from.slow;fast=from.fast;}
      const noise = random();
      fast += high*(noise-fast);
      slow += low*(noise-slow);
      let value=0, side=0;
      if (sustained) {
        const tone=player(elapsed,noise,fast-slow,onset);
        value=tone.value;
        side=tone.side;
      }else if(piano){
        const tone=keys(elapsed);
        wood+=woodFilter*(slow-wood);
        fibre+=feltFilter*(fast-fibre);
        const impact=(fibre-slow)*hammer*onset;
        const key=(slow-wood)*(keyNoise*contact+.067*bed);
        value=tone.value+impact+key;
        side=tone.side+.18*(impact-key);
        contact*=woodLoss;
        bed*=bedLoss;
        if(i>=dampAt)value+=(slow-wood)*.058*(1-damp);
      }else{
        for(const p of modes){
          const x=p.x;
          value+=p.y;
          side+=p.y*p.side;
          p.x = x*p.cos-p.y*p.sin;
          p.y = x*p.sin+p.y*p.cos;
        }
        if(string)value+=string();
        value+=(fast-slow)*(.033+.19*touch)*onset*hardness;
        if(instrument==='vibes') value*=.92+.08*Math.cos(elapsed*vibrato);
      }
      onset *= onsetLoss;
      if(i>=dampAt)damp*=decay;
      const progress=from?1:Math.min(1,elapsed/attack);
      const v=damp*(progress*(2-progress))*(to?1:Math.min(1,(end-i-1)/(.006*rate)));
      let l=leftGain,r=rightGain;
      if(from&&elapsed<transition){
        const u=elapsed/transition,w=u*u*(3-2*u);
        l=from.left+(l-from.left)*w;
        r=from.right+(r-from.right)*w;
      }
      if(to&&i===end-1)Object.assign(to,{slow,fast,left:l,right:r});
      const j=(i-offset)*2;
      out[j]+=(value+side)*v*l;
      out[j+1]+=(value-side)*v*r;
    }
  }};
}
