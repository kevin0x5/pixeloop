import { acousticPrograms, acousticVoice, singleLine } from './studio-acoustic.mjs';
import { studioRoom } from './studio-room.mjs';
import { open } from 'node:fs/promises';
import { setImmediate as yieldToLoop } from 'node:timers/promises';

import { passageGain } from './studio-passages.mjs';
import { surfaceRenderer } from './studio-surface.mjs';

const block = 16384;
const tau = Math.PI * 2;
const hz = pitch => 440 * 2 ** ((pitch - 69) / 12);

// Electronic and choral layers.
const voices = {
  choir:   [.13, .01, [.997, .46, .16], [1.003, .54, .13], [2, .25, .22], [3, .23, .21], [5, .1, .4]],
  pulse:   [.004, .02, [1, .9, .95], [3, .29, 2], [5, .18, 3], [7, .1, 5]],
  warm:    [.066, 0, [.998, .5, .21], [1.002, .55, .21], [2, .24, .33], [3, .11, .44]],
  electric:[.006, .08, [1, .9, .8], [2, .27, 1.4], [3, .16, 3], [4, .08, 6]],
  sub:     [.009, 0, [1, .92, .55], [2, .18, 1.2], [3, .09, 1.6]],
};

function percussion(pitch, t, noise, high) {
  if (pitch === 36 || pitch === 45) {
    const phase = (pitch === 36 ? 47 : 99) * t + 3.2 * (1 - Math.exp(-29 * t));
    return Math.sin(tau * phase) * Math.exp(-12 * t) + .18 * noise * Math.exp(-160 * t);
  }
  if (pitch === 38)
    return (.52 * Math.sin(tau * 182 * t) + .23 * Math.sin(tau * 323 * t)) * Math.exp(-25 * t)
      + .72 * noise * Math.exp(-16 * t);
  return (high + .3 * Math.sin(tau * 4927 * t)) * Math.exp(-(pitch === 46 ? 21 : 57) * t);
}

export function voice(note, instrument, rate, gain, seed, links) {
  if (Object.hasOwn(acousticPrograms, instrument)) return acousticVoice(note, instrument, rate, gain, seed, links);
  const { start, end, pitch, velocity, pan } = note;
  const [attack, excitation, ...modes] = voices[instrument] ?? [.001, 0];
  const frequency = hz(pitch);
  const partials = modes.filter(([ratio]) => frequency * ratio < rate * .47).map(([ratio, amplitude, decay]) => {
    const angle = tau * frequency * ratio / rate;
    const damping = Math.exp(-decay / rate);
    return { x: amplitude * (ratio < 1.1 ? 1 : velocity / 104), y: 0,
      cos: Math.cos(angle) * damping, sin: Math.sin(angle) * damping };
  });
  let state = (seed ^ (note.origin??start) ^ (pitch << 24)) >>> 0, last = 0;
  const left = Math.sqrt(1 - pan), right = Math.sqrt(1 + pan);
  const rise = Math.min(attack * rate, (end - start) * .25);
  const release = Math.min(rate * (instrument === 'kit' ? .015 : .135), (end - start) * .3);
  const level = gain * velocity / 100;
  return { end, mix(out, base, count) {
    for (let i = Math.max(base, start); i < Math.min(base + count, end); i++) {
      const elapsed = i - start, t = elapsed / rate;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const noise = state / 2147483648 - 1;
      let value = 0;
      if (instrument === 'kit') {
        value = percussion(pitch, t, noise, noise - last);
        last = noise;
      } else {
        for (const p of partials) {
          const x = p.x;
          value += p.y;
          p.x = x * p.cos - p.y * p.sin;
          p.y = x * p.sin + p.y * p.cos;
        }
        if (excitation && t < .12) value += excitation * noise * Math.exp(-85 * t);
      }
      const v = value * level * Math.min(1, elapsed / rise, (end - i - 1) / release);
      const j = (i - base) * 2;
      out[j] += v * left;
      out[j + 1] += v * right;
    }
  } };
}

function partRenderer(track, plan, preset, seed, rests) {
  const { sampleRate: rate } = plan;
  const { name, instrument, notes } = track;
  const gains = plan.direction?.restrained
    ? { pad: Math.max(.061,preset.padGain), bass: .115, melody: .166, arp: preset.arpGain * .79 }
    : { pad: preset.padGain * 1.25, bass: .19, melody: .202, arp: preset.arpGain * .86 };
  if(plan.chamber&&!plan.direction?.restrained){
    // A second player often answers alone. Keep that answer audible
    // without promoting every arpeggio to a new melody.
    gains.arp=Math.max(.113,gains.arp);
    gains.melody=.174;
    gains.bass=.151;
    gains.pad=Math.max(.102,gains.pad);
  }
  const gain = pitch => gains[name] ?? (pitch === 36 ? preset.kickGain : pitch >= 42 && pitch !== 45 ? preset.hatGain * 1.6 : .158);
  const samples = new Float32Array(block * 2);
  const wet = name === 'bass' ? .025 : name === 'drums' ? .066 : .245;
  const spatial=plan.direction?.texture==='spatial';
  const hall=spatial||['strings','harp','violin','viola','cello','flute'].includes(instrument);
  const chamber=plan.chamber&&name!=='drums'&&!plan.direction?.restrained;
  const createRoom=()=>studioRoom(rate,hall||chamber?'hall':'room',
    wet*(spatial?1.32:plan.direction?.texture==='speech'?.62:chamber?1.39:1),chamber);
  let room=createRoom();
  const stops=[...new Set(rests.map(([at])=>Math.round(at*rate)))].sort((a,b)=>a-b);
  let cut=0;
  const alpha = 1 - Math.exp(-tau * preset.brightness / rate);
  let cursor = 0, active = [], lowL = 0, lowR = 0;
  // Only adjacent notes on the same monophonic desk may share an air
  // column or bow. The previous voice writes the state on its final sample,
  // even when both voices were scheduled together in this render block.
  let handoff;
  const mono=singleLine(instrument);
  return { name, samples, render(base, count, duck) {
    samples.fill(0);
    while (cursor < notes.length && notes[cursor].start < base + count) {
      const note = notes[cursor++];
      const from=handoff,next=notes[cursor];
      const stop=stops.find(s=>s>note.start);
      handoff=mono&&note.slur&&next?.connected&&next.start===note.end&&
        (stop===undefined||stop>note.end)&&
        !note.pizzicato&&!next.pizzicato&&!note.short&&!next.short ? {} : undefined;
      const level=note.lead?gains.melody:note.support?gains.arp:gain(note.pitch);
      const sound=voice(note,instrument,rate,level,seed,from||handoff?{from,to:handoff}:undefined);
      // Discard ringing keys at an explicit rest. Muting the output alone
      // lets an old note return after a short silence.
      if(stop!==undefined)sound.end=Math.min(sound.end,stop);
      active.push(sound);
    }
    for (const v of active) v.mix(samples,base,Math.min(v.end-base,count));
    active = active.filter(v => v.end > base + count);
    let first=0;
    while(stops[cut]<base)cut++;
    for (let i = 0; i < count; i++) {
      if(stops[cut]===base+i){
        room(samples,first,i);
        room=createRoom();
        first=i;cut++;
        lowL=lowR=0;
      }
      const j = 2 * i;
      const level = name === 'bass' || name === 'pad' ? duck[i] : 1;
      const l = samples[j] * level, r = samples[j + 1] * level;
      lowL += alpha * (l - lowL);
      lowR += alpha * (r - lowR);
      samples[j] = lowL;
      samples[j + 1] = lowR;
    }
    room(samples,first,count);
  } };
}

export function header(samples, rate) {
  const wav = Buffer.alloc(44);
  wav.write('RIFF'); wav.writeUInt32LE(36 + samples * 4, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(samples * 4, 40);
  return wav;
}

// The lookahead covers the longest SFX tail. Each cue is synthesized only once,
// including sweeps that start before their sync point.
function foleyRenderer(events, rate, seed, mixSfxEvent, samples, signal, motion, rests) {
  const gate=passageGain(rests,rate,.018);
  const surface = motion && surfaceRenderer(motion,rate);
  const pending = events.map(cue => {
    const pre = cue.kind === 'riser' ? cue.duration : cue.kind === 'whoosh' ? cue.duration * .45 : 0;
    return { cue, first: Math.max(0, Math.floor((cue.at - pre) * rate)) };
  }).sort((a, b) => a.first - b.first);
  const lookahead=events.reduce((n,c)=>c.kind==='pour'?Math.max(n,Math.min(8,c.duration??.8)):n,2);
  const N = block + Math.ceil(lookahead * rate) + 4;
  const L = new Float32Array(N), R = new Float32Array(N);
  const stereo=events.some(e=>e.pan||e.distance)?[new Float32Array(N),new Float32Array(N)]:null;
  let index = 0;
  return async (base, count, pcm) => {
    if (base) for (const side of [L, R]) side.copyWithin(0, block).fill(0, N - block);
    while (index < pending.length && pending[index].first < base + count) {
      const { cue } = pending[index++];
      // A previously added sweep cannot reseed all subsequent sounds.
      let state=(seed ^ Math.round(cue.pitch*256))>>>0;
      for(const letter of cue.kind)state=Math.imul(state^letter.codePointAt(0),16777619)>>>0;
      const rand = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2147483648 - 1);
      const at=cue.at-base/rate;
      const [left,right]=cue.pan||cue.distance?stereo:[L,R];
      mixSfxEvent({L:left,R:right,N,sampleRate:rate,duration:N/rate,rand,cue:{...cue,at}});
      if(cue.pan||cue.distance){
        const far=cue.distance??0, pan=cue.pan*(1-.28*far);
        const l=Math.sqrt(1-pan)/(1+.9*far),r=Math.sqrt(1+pan)/(1+.9*far);
        const k=far?1-Math.exp(-tau*18000*2**(-3.1*far)/rate):1;
        let a=0,b=0;
        for(let i=0;i<N;i++){
          a+=k*(left[i]-a);b+=k*(right[i]-b);
          L[i]+=a*l;
          R[i]+=b*r;
          left[i]=right[i]=0;
        }
      }
      if (index % 8 === 0) await yieldToLoop(undefined, { signal });
    }
    surface?.(base,count,L,R);
    for (let i = 0; i < count; i++) {
      const scale = 30000 * (gate?.(base+i)??1) * Math.min(1, (samples - base - i - 1) / (.005 * rate));
      pcm.writeInt16LE(Math.round(scale * Math.tanh(L[i] * 1.15)), i * 4);
      pcm.writeInt16LE(Math.round(scale * Math.tanh(R[i] * 1.15)), i * 4 + 2);
    }
  };
}

// Shared pre-roll, dynamics and acoustic space for both audition windows
// and delivered stems. A window starts rendering at the earliest note
// which can still be heard, including the room and open dampers.
function musicMixer(plan,preset,seed,passages,window){
  const {sampleRate:rate,samples,tracks}=plan;
  // Warm the filters, held notes, compressor and room from the previous
  // cycle. Preserve the attacks' original noise seeds across the seam.
  let start=window?.from??0;
  const parts = tracks.map(track=>{
    let notes=track.notes;
    if(plan.loop){
      const prior=[];
      for(let shift=samples;shift<samples+rate*2;shift+=samples){
        for(const n of notes){
          if(n.end-shift < -rate*3)continue;
          start=Math.min(start,n.start-shift);
          prior.push({...n,origin:n.origin??n.start,start:n.start-shift,end:n.end-shift});
        }
      }
      notes=prior.sort((a,b)=>a.start-b.start).concat(notes);
    }
    if(window){
      let first=notes.findIndex(n=>n.end>window.from-2*rate);
      // Warm up the complete connected phrase for a mid-bow audition.
      while(first>0&&notes[first].connected&&notes[first-1].slur&&notes[first-1].end===notes[first].start)first--;
      notes=first<0?[]:notes.slice(first).filter(n=>n.start<window.to);
      if(notes.length)start=Math.min(notes[0].start,start);
    }
    const rests=[...(track.rests??[]),...(passages?.music??[])];
    if(track.name==='drums')rests.push(...(passages?.drums??[]));
    return {...partRenderer({...track,notes},plan,preset,seed,rests),notes,
      foreground:track.foreground,gate:passageGain(track.rests,rate,.19,.014,track.exits)};
  });
  const kicks=parts.find(t=>t.name==='drums')?.notes.filter(n=>n.pitch===36)??[];
  const duck=new Float32Array(block);
  const recover=Math.exp(-8*plan.bpm/(60*rate));
  const attack=1-Math.exp(-1/(.002*rate));
  let kick=0,depth=0,smoothed=0;
  const gate=passageGain(passages?.music,rate,.29,.018);
  const percussion=passageGain(passages?.drums,rate,.025);
  const kit=parts.find(p=>p.name==='drums');
  function render(base,count){
    for(let i=0;i<count;i++){
      while(kicks[kick]?.start<=base+i){depth=preset.sidechain;kick++;}
      smoothed+=attack*(depth-smoothed);
      duck[i]=1-smoothed;
      depth*=recover;
    }
    for(const part of parts){
      part.render(base,count,duck);
      if(part.gate||part===kit&&percussion)for(let i=Math.max(0,-base);i<count;i++){
        const gain=(part.gate?.(base+i)??1)*(part===kit&&percussion?percussion(base+i):1);
        part.samples[i*2]*=gain;
        part.samples[i*2+1]*=gain;
      }
    }
  }
  function gainAt(i){
    const edge=plan.loop?1:Math.min(1,i/(.012*rate),(samples-i-1)/((plan.fade?1.4:.32)*rate));
    return 1.56*(gate?.(i)??1)*edge;
  }
  return {start,parts,render,gainAt};
}

export function auditionWindow(plan,from,{preset,seed,passages},rate=12000){
  preset={padGain:.05,arpGain:.09,hatGain:.02,kickGain:.2,brightness:5200,sidechain:.2,...preset};
  const scale=n=>Math.round(n*rate/plan.sampleRate);
  const samples=scale(plan.samples);
  const window={from:Math.round(from*rate),to:Math.min(samples,Math.round((from+1.6)*rate))};
  const tracks=[];
  for(const part of plan.tracks){
    const lead=[],other=[],line=[];
    const mono=singleLine(part.instrument);
    for(const n of part.notes){
      const note={...n,origin:n.start,start:scale(n.start),end:scale(n.end)};
      const foreground=n.lead||part.name==='melody'&&!n.support;
      (foreground?lead:other).push(note);
      if(mono)line.push(note);
    }
    if(mono&&lead.length&&other.length){
      // A player can continue a slur from the bass to the lead. Splitting
      // notes into two renderers would restart the bow and its room.
      let i=0;
      const foreground=at=>{
        while(i+1<line.length&&line[i+1].start<=at)i++;
        return line[i].lead||part.name==='melody'&&!line[i].support;
      };
      tracks.push({...part,notes:line,foreground});
      continue;
    }
    if(lead.length)tracks.push({...part,notes:lead,foreground:true});
    if(other.length)tracks.push({...part,notes:other,foreground:false});
  }
  const mix=musicMixer({...plan,tracks,sampleRate:rate,samples},preset,seed,passages,window);
  const count=window.to-window.from;
  const melody=new Float32Array(count*2),backing=new Float32Array(count*2);
  for(let base=mix.start;base<window.to;base+=block){
    const length=Math.min(block,window.to-base);
    mix.render(base,length);
    for(let i=Math.max(0,window.from-base);i<length;i++){
      const gain=mix.gainAt(i+base);
      const j=2*(i+base-window.from);
      for(const part of mix.parts){
        const lead=typeof part.foreground==='function'?part.foreground(i+base):part.foreground;
        const layer=lead?melody:backing;
        layer[j]+=part.samples[2*i]*gain;
        layer[j+1]+=part.samples[2*i+1]*gain;
      }
    }
  }
  return {melody,backing};
}

export async function renderStudioPcm({ plan, preset, seed, events, mixSfxEvent, motion, passages, paths, signal }) {
  const {sampleRate:rate,samples}=plan;
  const {parts,start,render,gainAt}=musicMixer(plan,preset,seed,passages);
  const foley = events.length ? foleyRenderer(events, rate, seed, mixSfxEvent, samples, signal, motion, passages?.foley) : null;
  const pcm = {}, files = [];
  try {
    for (const [name, path] of Object.entries(paths)) {
      signal?.throwIfAborted();
      const file = await open(path, 'wx', 0o600);
      files.push({ name, file });
      await file.writeFile(header(samples, rate));
      pcm[name] = Buffer.alloc(block * 4);
    }
    // Only the legacy single-file export folds cues into the music.
    if (foley) pcm.foley ??= Buffer.alloc(block * 4);
    for (let base = start; base < samples; ) {
      signal?.throwIfAborted();
      const count = Math.min(block, base<0?-base:samples-base);
      if (foley&&base>=0) await foley(base, count, pcm.foley);
      if(pcm.music)render(base,count);
      if(base<0){base+=count;continue;}
      if (pcm.music) for (let i = 0; i < count; i++) {
        const j = i * 2;
        const gain=gainAt(i+base);
        let l = 0, r = 0, peak = 0;
        for (const part of parts) {
          const a = part.samples[j], b = part.samples[j + 1];
          l += a; r += b;
          peak = Math.max(peak, Math.abs(a), Math.abs(b));
        }
        peak = gain * Math.max(peak, Math.abs(l), Math.abs(r));
        if(!Number.isFinite(peak))throw new Error('配乐信号异常，已停止写入。');
        const scaled = gain * 32767 * (peak <= .72 ? 1 : (.72 + .17 * Math.tanh((peak - .72) / .17)) / peak);
        // Apply a single stereo-linked gain before rounding, then sum integers:
        // the five decoded WAV streams reconstruct music.wav bit for bit.
        let sumL = 0, sumR = 0;
        for (const part of parts) {
          const a = Math.round(part.samples[j] * scaled), b = Math.round(part.samples[j + 1] * scaled);
          sumL += a; sumR += b;
          pcm[part.name]?.writeInt16LE(a, 4 * i);
          pcm[part.name]?.writeInt16LE(b, 4 * i + 2);
        }
        if (foley && !paths.foley) {
          sumL = Math.round(30000 * Math.tanh((sumL + pcm.foley.readInt16LE(4 * i)) / 30000));
          sumR = Math.round(30000 * Math.tanh((sumR + pcm.foley.readInt16LE(4 * i + 2)) / 30000));
        }
        pcm.music.writeInt16LE(sumL, 4 * i);
        pcm.music.writeInt16LE(sumR, 4 * i + 2);
      }
      await Promise.all(files.map(({ name, file }) => file.writeFile(pcm[name].subarray(0, count * 4))));
      base+=count;
    }
  } finally {
    await Promise.all(files.map(({ file }) => file.close()));
  }
}
