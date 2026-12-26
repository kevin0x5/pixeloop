import { acousticPrograms, phrasePart, singleLine } from './studio-acoustic.mjs';
import { createHash } from 'node:crypto';
import { musicClock, contour, themeFor, seatPlayers, focusPlayers, playStyle } from './studio-composer.mjs';
import { isQuartet } from './studio-intent.mjs';
import { linkPerformance, pedalPart } from './studio-performance.mjs';
import { connectLine,voiceChords,answerPitch,answerStep,phraseRhythm,leadIntoHit } from './studio-voicing.mjs';
import { chooseScore } from './studio-score-review.mjs';
import { celloRegister, exchange, longBows } from './studio-phrasing.mjs';
import { fitNotes } from './studio-passages.mjs';
import { shotTexture, directScore, closeScore, featureCues, shapePhrases } from './studio-direction.mjs';

// Instruments are shared by the synthesis voices and the GM program changes.
const programs = { ...acousticPrograms, choir: 52, pulse: 80, warm: 89, electric: 33, sub: 38, kit: 0 };
// Lead, counterpoint, sustained harmony, bass, kick pattern (sixteenths), swing.
const styles = {
  keynote:   ['piano', 'vibes', 'warm', 'electric', [0, 8, 11], 0],
  cyber:     ['pulse', 'rhodes', 'warm', 'sub', [0, 4, 8, 12], 0],
  cinematic: ['flute', 'harp', 'strings', 'electric', [0, 10], 0],
  lofi:      ['rhodes', 'piano', 'warm', 'electric', [0, 7, 10], .14],
  minimal:   ['marimba', 'vibes', 'warm', 'electric', [0, 6], .04],
  ambient:   ['vibes', 'harp', 'choir', 'sub', [], 0],
  luxury:    ['piano', 'harp', 'strings', 'electric', [0, 10], .05],
  tech:      ['marimba', 'pulse', 'warm', 'sub', [0, 4, 8, 11, 14], 0],
  upbeat:    ['rhodes', 'marimba', 'strings', 'electric', [0, 6, 8, 14], .07],
  dramatic:  ['strings', 'piano', 'choir', 'sub', [0, 3, 8, 12], 0],
};
const parts = ['melody', 'arp', 'pad', 'bass', 'drums'];
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

export function arrangeStudio(request){
  return chooseScore(request,variant=>writeScore(request,variant));
}

function writeScore({ duration, sampleRate, music={}, mood, preset, bpm, chords, harmony, scenes, fps, brandName, seed, performance, passages, dialogue = [], cues = [] },variant) {
  const style = styles[mood];
  const clock=musicClock(bpm,music,duration);
  const {meter,steps:units}=clock;
  const kicks=music.march?[0,8]:style[4];
  const swing=meter===6 ? 0 : music.swing ? .16 : style[5];
  const tracks = parts.map((name, i) => {
    const instrument = i === 4 ? 'kit' : style[i];
    return { name, instrument, program: programs[instrument], channel: i === 4 ? 9 : i, notes: [] };
  });
  const [lead, arp, pad, bass, drums] = tracks;
  const beat = clock.beat;
  const samples = Math.round(duration * sampleRate);
  let cursor = 0;
  const shots = scenes.map(scene => {
    const start = (scene.startFrame ?? cursor) / fps;
    const frames = scene.frames ?? fps * (scene.duration ?? 3);
    cursor = start * fps + frames;
    const layout = scene.layout ?? '';
    const focus = /cta|offer|hook|proof|title|logo|stage3d/.test(layout);
    const study = scene.continuous?.presentation ? scene.continuous :
      ['results','documents'].includes(scene.flow?.story?.art) ? scene.flow.story : null;
    const quiet = !!(study || scene.operation || scene.voice || scene.voiceover || scene.narration || /screencast|quote/.test(layout));
    const energy = (quiet ? .68 : focus ? 1.11 : 1) * (frames < fps * 2 ? 1.06 : 1);
    return { start, layout, texture: shotTexture(scene), focus, quiet, energy, ...(study && { continuation: study.from > 0 }), cut: scene.transition === 'cut' };
  }).filter(s => s.start < duration).sort((a, b) => a.start - b.start);
  // Keep the brand's melodic signature across recuts. Only phrasing, dynamics
  // and hit points follow the picture when a brand is specified.
  const signature = createHash('sha256').update(JSON.stringify([brandName || mood,seed,brandName?'theme':music.feel??''])).digest();
  const hash = createHash('sha256').update(signature).update(JSON.stringify(shots)).digest();
  // Keep a named brand's opening contour even if the winning backing
  // arrangement changes with a new cut or tempo.
  const {motif,rhythm}=themeFor(signature,brandName?0:variant,meter,brandName?undefined:music.feel);
  const arc=contour(music,duration,shots,cues,fps,beat);
  const sparse = ['cinematic', 'ambient', 'luxury'].includes(mood);
  const drive = ['tech', 'cyber', 'upbeat'].includes(mood);
  const direction = directScore({ shots, mood, duration, cues, beat, fps, signature, style });
  const features=featureCues(cues,fps,duration,beat,shots);
  const logo=features.find(p=>p.semantic==='resolve'&&p.at>=duration*.6&&p.at<=duration-.32);
  if(logo)direction.resolve=logo.at;
  if(passages?.close)direction.resolve=passages.close;
  for(const hit of arc.hits)if(hit.resolve&&hit.start>duration*.5)direction.resolve=hit.start;
  if(music.loop)direction.resolve=duration;
  const ending = direction.resolve;
  const bars=clock.bars(ending);
  // Keep embellishments, handoffs and pedal lifts on the same harmonic map
  // as the actual bridge, reprise and cadence, including rounded samples.
  const repriseBar=bars.findIndex((b,i)=>(music.reprise||duration>=36)&&i>1&&b.from>=ending*.78);
  const changes=bars.map(({from},bar)=>{
    const reprise=repriseBar>=0&&bar>=repriseBar;
    const bridge=!reprise&&duration>=25&&from>ending*.43&&from<ending*.59;
    const index=(reprise?bar-repriseBar:bar+(bridge?2:0))%harmony.length;
    return {from,reprise,bridge,index,chord:harmony[index]};
  });
  const sequence=changes.map(c=>c.chord);
  if(!music.loop)sequence.push(harmony[0]);
  const voices=voiceChords(sequence,variant===2,music.loop);
  const harmonyAt=t=>t>=ending-.5/sampleRate?harmony[0]:
    changes.findLast(c=>c.from<=t+.5/sampleRate)?.chord??harmony[0];
  if (Array.isArray(performance?.names) && performance.names.length) {
    const named = performance.names.filter(name => Object.hasOwn(acousticPrograms,name)).slice(0,4);
    if (named.length) {
      const [first,second]=named;
      if (performance.solo || named.length>1) {
        // A named duet should not quietly acquire a synth pad and a kit.
        const harmony=named.find(name=>!singleLine(name));
        direction.instruments=[first,second??first,named[2]??harmony??first,named[3]??harmony??first];
      } else {
        direction.instruments[0]=first;
      }
    }
  }
  if(performance?.omitted?.length){
    const other=performance.names[0]??['piano','rhodes','harp','warm'].find(name=>!performance.omitted.includes(name));
    direction.instruments=direction.instruments.map(name=>performance.omitted.includes(name)?other:name);
  }
  for (const [i, instrument] of direction.instruments.entries()) {
    Object.assign(tracks[i], { instrument, program: programs[instrument] });
  }
  const quartet=isQuartet(performance?.names);
  const sections = [];
  function add(track, pitch, at, length, velocity, pan = 0) {
    // A single non-finite velocity can poison a room's feedback buffer.
    if (![at,length,pitch,velocity,pan].every(Number.isFinite))throw new Error('编曲音符参数无效。');
    const start = Math.round(at * sampleRate);
    const end = Math.min(samples, Math.round((at + length) * sampleRate));
    if (start<0||end - start < sampleRate * .014) return;
    track.notes.push({ start, end, pitch, velocity: clamp(Math.round(velocity), 1, 127), pan });
  }

  // Musical boundaries stay on the beat; shot accents below use the exact picture clock.
  let shotIndex = -1, previousLead = 65, previousAnswer=57;
  for(const [bar,{from,to,time}] of bars.entries()){
    while (shots[shotIndex + 1]?.start <= from) shotIndex++;
    const shot = shots[shotIndex];
    const speech = shot?.texture === 'speech';
    const background = speech || shot && shot.texture !== 'theme';
    const physical = shot?.texture === 'physical';
    const open = shot?.texture === 'spatial';
    const breakdown = bar % 8 === 7 && bar < bars.length - 2 && !shot?.focus;
    const phrase=arc.at(from);
    const {reprise,bridge,index:harmonicIndex,chord}=changes[bar];
    const nextChord=changes[bar+1]?.chord??harmony[0];
    const section=bar===0?'intro':breakdown?'break':reprise?'reprise':bridge?'bridge':from/ending<.58?'develop':'lift';
    const intensity = (breakdown ? .71 : section === 'intro' ? .83 : section === 'develop' ? .95 : 1.04) *
      (background ? speech ? .73 : open ? .85 : .95 : shot?.energy ?? 1);
    if(reprise && sections.at(-1)?.name!=='reprise')previousLead=65;
    const variation = reprise?0:(bar + Math.floor(bar / 4)) % 4;
    const inner=voices[bar];
    const breathing=!background&&!music.march&&!music.pick&&!drive&&
      (phrase.calm||sparse||bridge||variant===1);
    const [root, third, fifth] = chord.notes;
    const pool = [root, third, fifth, root + 12, third + 12, fifth + 12];
    const at = step => step>=units?to:time(step+(step%4===2?swing*4:0));
    const touch = i => (hash[(bar+Math.round(i*4))%hash.length] / 255 - .5) * 10;
    sections.push({ name: section, start: from, end: to, chord:chords[harmonicIndex],variation,...(phrase.feel&&{feel:phrase.feel}) });
    // Retain a shared pitch on the same desk across a harmony change.
    inner.forEach((pitch,i)=>{
      if(quartet&&i!==1)return;
      const delay=background?.029*i:breathing?.012*i:0;
      const hold=breathing&&variation===3?.84:1;
      add(pad,pitch,from+delay,(to-from)*hold-delay,
        (background?86:breathing&&i===1?63:75)*intensity+touch(i),(i-1)*.39);
    });
    const line = variation === 1 ? [...motif].reverse() : variation === 2 ? motif.map(d => 3 - d) : motif;
    const steps = speech ? [2] : physical ? (bar % 2 ? [6] : [0, 10]) : open ? [1, 10] :
      meter!==4?phraseRhythm(meter,bar,variant,section):music.march?[0,4,8,12]:
      bridge?[2,5,8,14]:phrase.feel==='tense'?[0,3,4,7,8,11]:phrase.calm?phraseRhythm(meter,bar,variant,section):
      phrase.feel==='bright'?rhythm:reprise?[0,4,7,12]:
      background ? (variation % 2 ? [0, 6, 12] : [0, 10]) : breakdown ? [0, 8] : sparse || shot?.quiet ? [0, 6, 12] :
      section === 'intro' ? [0, 4, 7, 12] : bar % 4 === 3 ? [0, 3, 6, 8, 12] : rhythm;
    const leadStart=lead.notes.length;
    const leaveRoom=breathing&&!reprise&&bar%2===1&&steps.length>=3;
    const lineSteps=leaveRoom?steps.slice(0,-1):steps;
    for (const [i, step] of lineSteps.entries()) {
      const grid=at(step);
      // Allow a relaxed response between beats. The first note, metric
      // accents, cuts, shot cues and named entrances stay sample-locked.
      const elastic=i>0&&step%(meter===6?6:4)&&!music.march&&!drive&&!background&&
        Object.hasOwn(acousticPrograms,lead.instrument)&&
        !arc.anchors.some(h=>Math.abs(h.start-grid)<.12)&&
        !arc.moves.some(m=>Math.abs(m.start-grid)<.12||Math.abs(m.end-grid)<.12)&&
        !shots.some(s=>Math.abs(s.start-grid)<.12);
      const relax=elastic?Math.min(.016,beat*.024)*(.5+.5*Math.sin(Math.PI*step/units)):0;
      const start=grid+relax;
      if (start >= to) break;
      const degree = variation === 3 && i === lineSteps.length - 1 ? 0 : line[i];
      // The upper chord extension colors the returning phrase. Weak beats can
      // approach the next chord tone by a diatonic step rather than retrigger it.
      let pitch = degree === 3 ? chord.notes[3] ?? root + 12 : pool[degree];
      if (i && step % 4 && variation === 2 && degree === 0 && third > root + 2) pitch += 2;
      if(!background && (section==='lift'||phrase.feel==='triumph') && degree<3)pitch+=12;
      if(!background&&phrase.feel==='tense'&&i%2)pitch-=1;
      while (pitch < (background ? 55 : 60) || (pitch < previousLead - 7 && pitch < 68)) pitch += 12;
      while (pitch > (background ? 72 : 81) || (pitch > previousLead + 8 && pitch >= 72)) pitch -= 12;
      if(i&&bar&&!brandName&&!reprise&&!background&&phrase.feel!=='tense'&&
          step%4&&i===lineSteps.length-1&&step>=units-4){
        const target=nextChord.notes.reduce((best,p)=>{
          const note=p+12*Math.round((pitch-p)/12);
          return Math.abs(note-pitch)<Math.abs(best-pitch)?note:best;
        },Infinity);
        pitch=answerStep(pitch,previousLead,target,chord,nextChord);
      }
      previousLead = pitch;
      const next = Math.min(to, at(steps[i + 1] ?? units));
      const hold=leaveRoom&&i===lineSteps.length-1?.83:i%2?.77:.94;
      add(lead, pitch, start, (next - start) * hold, (background ? open || speech ? 29 : 43 : i ? 88 : 103) * intensity + touch(i), -.08);
    }
    const arpeggio = speech || physical ? [] : open ? [6, 14] :
      meter===3?[4,8]:meter===6?[2,4,8,10]:music.pick?[0,2,4,6,8,10,12,14]:
      background ? (shot.texture === 'parallel' && bar && !breakdown ? [3, 8, 11, 14] : bar % 2 ? [3, 10] : [6]) :
      breakdown ? [6, 10, 14, 15] : sparse || shot?.quiet ? [2, 10] : section === 'intro' ? [2, 6, 10, 14] :
      drive || section === 'lift' ? [0, 2, 4, 6, 8, 10, 12, 14] : [2, 5, 8, 10, 14];
    const foreground=lead.notes.slice(leadStart);
    arpeggio.forEach((step,i)=>{
      const t=at(step);
      if(t>=to||music.loop&&duration-t<.17)return;
      const sample=Math.round(t*sampleRate);
      const playing=foreground.find(n=>n.start<=sample&&sample<n.end);
      const together=playing?.start===sample;
      const reply=leaveRoom&&t>=at(steps.at(-1));
      if(breathing&&together&&i>0&&!reply&&variant!==2)return;
      const lag=!step||background||music.march||drive?0:Math.min(.015,beat*.021)*(i%2?.6:1);
      const start=t+lag;
      const pitch=answerPitch(inner,playing?.pitch,previousAnswer,i+variant,variation%2);
      previousAnswer=pitch;
      const pan=open?.46*Math.sin(Math.PI*2*(start-shot.start)/(beat*8)):.21+.008*(pitch-60);
      const weight=reply?85:background?39:together?51:playing?64:74;
      const sustain=reply?1.17:breathing?.94:drive?.58:.81;
      add(arp,pitch,start,Math.min(to-start,beat*sustain),(weight+touch(i))*intensity,pan);
    });
    const bassSteps = background || meter===3 ? [0] : meter===6?[0,6]:sparse || breakdown ? [0] : drive && bar ? [0, 3, 6, 8, 11, 14] : [0, 8, 14];
    bassSteps.forEach((step, i) => {
      const start = at(step);
      add(bass, chord.bass + (step === 14 ? 7 : step === 11 ? 12 : 0), start,
        (Math.min(to, at(bassSteps[i + 1] ?? 16)) - start) * .91, (background ? physical ? 55 : 66 : step ? 83 : 99) * intensity);
    });
    function hit(step, pitch, velocity, seconds, pan = 0) {
      const start = at(step);
      const touchGain = background ? (pitch === 36 ? .69 : .35) :
        performance?.strongBeat && (pitch === 36 || pitch === 38) ? 1.18 : 1;
      add(drums, pitch, start, Math.min(seconds, to - start), (velocity + touch(step)) * intensity * touchGain, pan);
    }
    const heartbeat=music.heartbeat && bar===0;
    if(heartbeat){
      for(let step=0;step<units;step+=8){
        hit(step,36,118,.27);
        hit(step+1.6,45,85,.18);
      }
    }else if(!breakdown&&!physical&&!speech){
      const pulse=meter===3?[0]:meter===6?[0,6]:background?[0,8]:kicks;
      for(const step of kicks.length?pulse:[])hit(step,36,step?91:111,.31);
    }
    if (preset.hatGain && !physical && !speech && !open && !shot?.quiet && !breakdown&&!heartbeat) {
      for (const step of bar && drive ? [0, 2, 4, 6, 8, 10, 12, 14] : [2, 6, 10, 14])
        hit(step, step === 14 && variation === 3 ? 46 : 42, step % 4 ? 80 : 52, .14, .26);
      if (!sparse) for (const step of meter===3?[8]:meter===6?[6]:[4, 12]) hit(step, 38, bar ? 87 : 57, .23, -.16);
      // An occasional pickup, leaving picture accents and narration clear.
      const fill=!background&&!sparse&&!phrase.calm && !arc.anchors.some(h=>Math.abs(h.start-to)<beat);
      if(fill&&variation===3) {
        const pickup=hash[bar%hash.length]%2;
        hit(units-3,38,42,.10,-.16);
        if(pickup)hit(units-2,45,63,.14,.12);
        hit(units-1,pickup?45:38,77,.11,-.24);
      }else if(fill&&drive&&variation===2)hit(3.25,38,29,.078,-.13);
    }
  }
  let lastAccent = -1;
  for (const shot of shots) {
    if (shot.texture !== 'theme' || shot.continuation || shot.start >= ending || shot.start - lastAccent < .18) continue;
    const chord=harmonyAt(shot.start);
    add(arp, chord.notes[shot.focus ? 2 : 1] + 24, shot.start, Math.min(ending - shot.start, .39),
      shot.quiet ? 45 : shot.focus ? 99 : 74, .25);
    if (shot.cut && kicks.length) add(drums, 45, shot.start, Math.min(.35, ending - shot.start), 92, -.13);
    lastAccent = shot.start;
  }
  for(const feature of features){
    if(!['hero','reveal'].includes(feature.semantic)||feature.at>=ending-.18)continue;
    const chord=harmonyAt(feature.at);
    const note=lead.notes.find(n=>Math.abs(n.start/sampleRate-feature.at)<.075);
    if(!note)add(lead,chord.notes[2]+12,feature.at,Math.min(.64*beat,ending-feature.at),80);
  }
  if(!music.loop){
    sections.push({name:'resolve',start:ending,end:duration,chord:chords[0]});
    closeScore({direction,tonic:harmony[0],inner:quartet?[voices.at(-1)[1]]:voices.at(-1),previousLead,duration,tracks,add});
  }
  for(const hit of arc.hits){
    if(hit.resolve&&hit.start===ending)continue;
    const at=hit.start, chord=harmonyAt(at);
    // Clear just the immediate pickup so a near miss cannot mask the hit.
    for(const track of [lead,arp,bass,drums])track.notes=track.notes.filter(n=>Math.abs(n.start/sampleRate-at)>.115);
    if(!brandName&&arc.at(at).feel!=='tense'){
      leadIntoHit(lead.notes,at,sampleRate,beat,chord.notes[2]+12,harmonyAt,arc.anchors);
    }
    add(lead,chord.notes[2]+12,at,beat*.92,108);
    add(bass,chord.bass,at,.75*beat,111);
    if(kicks.length)add(drums,36,at,.29,112);
    if(!performance?.solo)add(arp,chord.notes[1]+24,at+.04,beat*.56,76,.22);
  }
  // Leave the foreground transient audible without moving the beat grid.
  // Work in samples and only change the score on a featured passage.
  const reveals = cues.filter(c => c && /^(reading|merge|branch|export|deduplicate|flag|drop|extract|click|press|result|contact)$/.test(c.semantic))
    .map(c => c.at ?? c.time ?? c.frame / fps).filter(t => {
      const shot = shots.findLast(s => s.start <= t);
      return shot && shot.texture !== 'theme';
    });
  if (reveals.length) for (const track of [lead, arp, drums]) {
    for (const note of track.notes) {
      const at = note.start / sampleRate;
      if (at < ending && reveals.some(t => at >= t - .14 && at <= t + .09))
        note.velocity = Math.max(1, Math.round(note.velocity * (track === drums ? .63 : .46)));
    }
  }
  // Keep the bed continuous through a reading hold. Ease new attacks
  // down and back up without pumping the mix or cutting sustained notes.
  if(!music.loop){
    const holds=cues.filter(c=>c?.semantic==='reading'&&Number.isFinite(c.holdTo)&&c.at<c.holdTo);
    for(const track of [lead,arp,drums])for(const note of track.notes){
      const t=note.start/sampleRate;
      let depth=0;
      for(const {at,holdTo} of holds){
        depth=Math.max(depth,Math.min(1,(t-at+.14)/.14,(holdTo+.18-t)/.18));
      }
      if(depth>0)note.velocity=Math.max(1,Math.round(note.velocity*(1-depth*(track===lead?.42:.27))));
    }
    // One low answer on the central impact. Preserve written hits, rests
    // and speech, and leave the high frequencies for the contact itself.
    const impact=cues.find(c=>c?.featured&&c.semantic==='contact')?.at;
    if(impact>.22&&impact<ending-.25&&!performance?.solo&&!arc.moves.length&&
       !dialogue?.some(([a,b])=>a-.1<=impact&&b+.1>=impact)&&
       !arc.hits.some(h=>Math.abs(h.start-impact)<.25)){
      bass.notes=bass.notes.filter(n=>Math.abs(n.start/sampleRate-impact)>.14);
      add(bass,harmonyAt(impact).bass,impact,Math.min(.68*beat,ending-impact),93);
    }
  }
  const ensemble=performance?.names?.length>1;
  if (performance?.noDrums || performance?.solo || (ensemble && !performance.drums)) drums.notes = [];
  if (ensemble && performance.names.length===2 && !arc.moves.length) {
    const named=performance.names;
    if (named.length<3 || singleLine(pad.instrument)) pad.notes=[];
    if (named.length<4 && singleLine(bass.instrument)) bass.notes=[];
    else for (const note of bass.notes) note.velocity=Math.max(1,Math.round(note.velocity*.61));
    // A sparse cue sheet can omit the entire arpeggio. Let the second
    // player answer the lead, without adding hits over narration.
    if (arp.notes.length<2 && !shots.some(s=>s.texture==='speech')) {
      for (const section of sections) {
        if(section.name==='resolve')continue;
        const chord=harmony[chords.indexOf(section.chord)]??harmony[0];
        const start=section.start+(section.end-section.start)*.49;
        add(arp,chord.notes[1]+12,start,(section.end-start)*.92,52,.18);
      }
    }
  }
  if (performance?.solo) {
    pad.notes = [];
    if (singleLine(lead.instrument)) {
      bass.notes = [];
      arp.notes = [];
    } else {
      for (const note of bass.notes) note.velocity = Math.max(1,Math.round(note.velocity*.62));
    }
  }
  if(!brandName&&!music.march&&music.feel!=='tense'&&Object.hasOwn(acousticPrograms,lead.instrument)){
    connectLine(lead.notes,sections,harmonyAt,sampleRate,beat,arc.anchors,music.loop);
  }
  seatPlayers({tracks,performance,moves:arc.moves,rate:sampleRate,samples,harmonyAt,beat,anchors:arc.anchors});
  if(quartet){
    for(const [i,part] of tracks.slice(0,4).entries()){
      for(const n of part.notes){
        n.pan=[-.32,-.13,.32,.16][i];
        if(i===1)n.velocity=Math.min(127,Math.round(n.velocity*1.14));
      }
    }
  }
  focusPlayers(tracks,music.solos,duration);
  const guitar=tracks.find(t=>t.instrument==='guitar'&&t.notes.length);
  const phrasing={rate:sampleRate,beat,sections,anchors:arc.anchors,dialogue,moves:arc.moves,techniques:arc.techniques,passages};
  const restsOf=track=>[...(track.rests??[]),...(passages?.music??[])];
  for (const track of tracks) {
    for(const n of track.notes){
      const t=n.start/sampleRate;
      const pulse=music.heartbeat&&t<Math.min(4*beat,duration*.4)&&track!==drums ? .16 : 1;
      const weight=track===drums&&n.pitch===36&&music.heartbeat&&t<4*beat?1:
        arc.at(t).gain*pulse;
      n.velocity=clamp(Math.round(n.velocity*weight),1,127);
    }
    track.notes.sort((a, b) => a.start - b.start || b.velocity - a.velocity);
    shapePhrases(track,sampleRate,dialogue,features);
    if(passages)fitNotes(track,passages,sampleRate);
    playStyle(track,music,sampleRate,beat,samples,harmonyAt,arc.techniques,track===guitar);
    if(track.rests)fitNotes(track,{music:track.rests,drums:[]},sampleRate);
    const context={...phrasing,rests:restsOf(track)};
    longBows(track,context);
    celloRegister(track,context);
  }
  exchange(tracks,phrasing);
  for(const track of tracks){
    const rests=restsOf(track);
    phrasePart(track,sampleRate,seed,beat,meter,clock.line,rests);
    linkPerformance(track,{rate:sampleRate,beat,sections,rests,anchors:arc.anchors,dialogue});
    // Articulation can lengthen a note. Respect the rest again after slurs.
    if(passages)fitNotes(track,{...passages,build:undefined},sampleRate);
    if(track.rests)fitNotes(track,{music:track.rests,drums:[]},sampleRate);
    // Prevent a prior note-off from silencing a retrigger of the same MIDI key.
    const last = new Map();
    track.notes = track.notes.filter(note => {
      const previous = last.get(note.pitch);
      if (previous && note.start - previous.start < sampleRate * .008) return false;
      if (previous) previous.end = Math.min(previous.end, note.start);
      last.set(note.pitch, note);
      return true;
    });
    pedalPart(track,sampleRate,beat,sections,rests);
  }
  return { mood, bpm, chords, duration, sampleRate, samples, motif, rhythm, sections, tracks, direction,
    meter, ...((ensemble||performance?.solo)&&{chamber:true}), ...(clock.line.length&&{tempoMap:clock.line}),...(music.loop&&{loop:true}),...(music.fade&&{fade:true}),
    accents:arc.anchors.map(h=>h.start),...(music.feel&&{feel:music.feel}) };
}
