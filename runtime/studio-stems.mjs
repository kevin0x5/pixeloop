import { open } from 'node:fs/promises';
import { voice, header } from './studio-pcm.mjs';
import { studioRoom } from './studio-room.mjs';
import { passageGain } from './studio-passages.mjs';
import { environmentVoice } from './studio-environment.mjs';

function keyedVoice(event,rate,seed) {
  const { kind, distance, speed, space, level, lengthSamples } = event;
  const kit = {kick:36,snare:38,hat:42};
  const tone = {note:'piano',bass:'electric'};
  const instrument = kit[kind] ? 'kit' : tone[kind] ?? kind;
  const velocity = Math.round(55+level*65);
  const pitch = kit[kind] ?? event.pitch+12*Math.log2(speed);
  // On an authored grid the duration includes the release. Never let the
  // resonance bleed into a rest or past the next locked cue.
  const gate = Math.min(Math.round(rate*.18),Math.floor(lengthSamples*.21));
  const sound = voice({pitch, pan:0, velocity, start:0,
    end:instrument==='kit' ? lengthSamples : lengthSamples-gate},instrument,rate,
    39/(velocity*(1+2.4*distance)),seed);
  const room = studioRoom(rate,space,.29);
  const k=1-Math.exp(-2*Math.PI*15500*2**(-3.5*distance)/rate);
  let l=0,r=0;
  return (out,from,to,elapsed) => {
    out.fill(0,from*2,to*2);
    sound.mix(out,elapsed-from,to);
    if(distance) for(let j=from*2;j<2*to;j+=2){
      out[j]=l+=k*(out[j]-l);
      out[j+1]=r+=k*(out[j+1]-r);
    }
    room?.(out,from,to);
  };
}

// Keep long scenes bounded in memory, including cancellation and overlap.
// Render only the intersection of each event with the current PCM block.
export async function renderStem({ output, role, events, seed=2026, samples, rate, signal, rests }) {
  const block=16384;
  const scratch=new Float32Array(block*2), mix=new Float32Array(block*2);
  const data=Buffer.alloc(block*4);
  const landscape=role==='ambience';
  const gate=passageGain(rests,rate,.025);
  const pending=events.map(event=>({
    event,start:event.startSample,end:event.startSample+event.lengthSamples,
    left:event.level*Math.sqrt(1-event.pan),right:event.level*Math.sqrt(1+event.pan),
    rise:Math.min(rate*(landscape ? .16:.004),event.lengthSamples*.25),
    fall:event.blend??Math.min(rate*(landscape ? .24:.025),event.lengthSamples*.3),
  }));
  let peak=0,limitedSamples=0;
  signal?.throwIfAborted();
  const file=await open(output,'wx',0o600);
  try {
    await file.writeFile(header(samples,rate));
    for(let base=0;base<samples;base+=block) {
      signal?.throwIfAborted();
      const count=Math.min(block,samples-base);
      mix.fill(0);
      for(const part of pending) {
        const {start,end,event,left,right,rise,fall}=part;
        const from=Math.max(0,start-base),to=Math.min(count,end-base);
        if(from>=to) continue;
        part.render ??= landscape ? environmentVoice(event,rate,rests ? seed^Math.imul(start,0x9e3779b1) : seed) : keyedVoice(event,rate,seed);
        part.render(scratch,from,to,base+from-start);
        for(let i=from;i<to;i++) {
          const fade=Math.min(1,(i+base-start)/rise,(end-i-base-1)/fall);
          const gain=landscape ? Math.sin(fade*Math.PI/2) : fade;
          mix[i*2]+=scratch[i*2]*left*gain;
          mix[i*2+1]+=scratch[i*2+1]*right*gain;
        }
        if(end<=base+count) part.render=null;
      }
      for(let j=0;j<count*2;j+=2) {
        if(gate){
          const level=gate(base+j/2);
          mix[j]*=level;
          mix[j+1]*=level;
        }
        const p=Math.max(Math.abs(mix[j]),Math.abs(mix[j+1]));
        if(p>.30) limitedSamples++;
        peak=Math.max(peak,p);
        const scale=32767*(p>.30 ? (.30+.15*Math.tanh((p-.30)/.15))/p : 1);
        data.writeInt16LE(Math.round(mix[j]*scale),j*2);
        data.writeInt16LE(Math.round(mix[j+1]*scale),j*2+2);
      }
      await file.writeFile(data.subarray(0,count*4));
    }
    signal?.throwIfAborted();
  } finally { await file.close(); }
  const result=peak>.30 ? .30+.15*Math.tanh((peak-.30)/.15) : peak;
  return {role,events:events.length,peak:+result.toFixed(4),trim:peak?+(result/peak).toFixed(4):1,limitedSamples};
}
