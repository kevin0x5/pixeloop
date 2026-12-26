// Standard MIDI File format 1. All tracks share absolute sample timestamps with PCM.
const ppq = 960;
function variable(value) {
  const bytes = [value & 127];
  while ((value >>>= 7)) bytes.unshift(128 | (value & 127));
  return bytes;
}

function chunk(tag, data) {
  const head = Buffer.alloc(8);
  head.write(tag);
  head.writeUInt32BE(data.length, 4);
  return Buffer.concat([head, Buffer.from(data)]);
}

function text(type, value) {
  const bytes = Buffer.from(value);
  return [255, type, ...variable(bytes.length), ...bytes];
}

export function studioMidi({ bpm, sampleRate, samples, tracks, sections,tempoMap,meter=4 }) {
  const marks=(tempoMap??[{at:0,bpm}]).map(({at,bpm},i)=>({
    sample:Math.round(at*sampleRate),micros:Math.round(60_000_000/bpm),tick:i*ppq,
  }));
  const tick=sample=>{
    const mark=marks.findLast(m=>sample>=m.sample)??marks[0];
    return mark.tick+Math.round((sample-mark.sample)*ppq*1e6/(sampleRate*mark.micros));
  };
  const end = tick(samples);
  function encode(name, events) {
    const data = [0, ...text(3, name)];
    let last = 0;
    // Off events sort before on events when notes share a boundary.
    events.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [at, , bytes] of events) {
      data.push(...variable(at - last), ...bytes);
      last = at;
    }
    data.push(...variable(end - last), 255, 47, 0);
    return chunk('MTrk', data);
  }
  const conductor = encode('Conductor', [
    ...marks.map(({tick,micros})=>[tick,0,[255,81,3,micros>>>16,(micros>>>8)&255,micros&255]]),
    [0,0,[255,88,4,meter,meter===6?3:2,meter===6?36:24,8]],
    ...sections.map(s => [tick(Math.round(s.start * sampleRate)), 1, text(6, `${s.name} ${s.chord}`)]),
  ]);
  const parts = tracks.map(({ name, program, channel, notes, pedals=[] }) => {
    const events = channel === 9 ? [] : [[0, 0, [192 | channel, program]]];
    for(const [press,lift] of pedals){
      // Sustain is caught before note-off, released before the next attack.
      if(tick(lift)>tick(press))events.push([tick(press),0,[176|channel,64,127]],[tick(lift),0,[176|channel,64,0]]);
    }
    let patch=program;
    for (const note of notes) {
      const target=note.pizzicato?45:program;
      if(target!==patch){
        events.push([tick(note.start),1,[192|channel,target]]);
        patch=target;
      }
      events.push([tick(note.start), 2, [144 | channel, note.pitch, note.velocity]],
        [tick(note.end), 1, [128 | channel, note.pitch, 0]]);
    }
    return encode(name, events);
  });
  return Buffer.concat([chunk('MThd', [0, 1, 0, tracks.length + 1, ppq >>> 8, ppq & 255]), conductor, ...parts]);
}
