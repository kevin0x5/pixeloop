// Plan from the edit, never from the spelling of the on-screen text.
// A long shot counts by time, not by the number of edits inside the same action.
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
export function shotTexture(scene) {
  const layout = scene.layout, motif = scene.continuous?.motif;
  if (scene.voice || scene.voiceover || scene.narration) return 'speech';
  if (scene.pictureTexture==='physical'||['rigid', 'transfer', 'pour'].includes(motif)) return 'physical';
  if (['stage3d', 'model3d', 'iso3d'].includes(layout)) return 'spatial';
  if (scene.operation || ['screencast', 'terminal', 'code', 'operation'].includes(layout)) return 'demo';
  if (scene.flow) return scene.flow.story?.intent === 'parallel' ? 'parallel' : 'process';
  if (motif === 'metrics' || ['chart', 'infographic', 'compare'].includes(layout)) return 'data';
  if (motif === 'records' || scene.continuous?.presentation) return 'demo';
  return 'theme';
}

const palettes = {
  speech: ['rhodes','harp','warm','electric'],
  physical: ['piano','strings','strings','electric'],
  spatial: ['flute','harp','choir','sub'],
  demo: ['rhodes','piano','warm','electric'],
  parallel: ['rhodes','pulse','warm','sub'],
  process: ['piano','rhodes','strings','electric'],
  data: ['harp','rhodes','warm','sub'],
};

export function directScore({ shots, mood, duration, cues, beat, fps, signature, style }) {
  const lengths = new Map();
  for (const [index, shot] of shots.entries()) {
    const span = (shots[index + 1]?.start ?? duration) - shot.start;
    lengths.set(shot.texture, (lengths.get(shot.texture) ?? 0) + span);
  }
  const texture = [...lengths].sort((a,b) => b[1]-a[1])[0]?.[0] ?? 'theme';
  // For strongly specified styles retain their lead and harmonic color.
  const orchestration = ['minimal','tech','keynote','lofi'].includes(mood) && palettes[texture];
  const instruments = (orchestration || style).slice(0,4);
  const restrained = texture !== 'theme';
  const last = cues.reduce((latest, cue) => {
    if (!cue || !['result','merge','resolve','reading','contact','export'].includes(cue.semantic) ||
        (!cue.motionAnchor && !Number.isFinite(cue.phase) && !cue.sceneId)) return latest;
    const t = cue.at ?? cue.time ?? cue.frame / fps;
    return Number.isFinite(t) && t < duration ? Math.max(t, latest) : latest;
  }, -1);
  const close = last >= Math.max(duration * .58, duration - 4 * beat);
  const ending = close ? last + (texture === 'physical' ? .30 : .12) :
    Math.floor(duration / beat - (restrained ? 1.65 + (signature[4] % 3) * .33 : 1.25)) * beat;
  const resolve = clamp(ending, duration * .58, duration - Math.min(.7, .35 * duration));
  return { texture, instruments, restrained, resolve, response: close, cadence: signature[5] % 3 };
}

// The closing voicing is an answer to the last phrase. Keep a sustained bed
// under the last action instead of doubling it with a second full-band hit.
export function closeScore({ direction, tonic, inner, previousLead, duration, tracks, add }) {
  const [lead, arp, pad, bass] = tracks;
  const { texture, resolve, cadence, response, restrained } = direction;
  const length = duration - resolve;
  const quiet = texture === 'speech' || texture === 'physical';
  const level = quiet ? .67 : restrained ? .82 : 1;
  const notes = tonic.notes;
  const scale = pitch => 50 + (pitch - 50 + 24) % 12;
  add(bass, tonic.bass, resolve, length, 66 * level);
  (inner??notes.slice(0,4).map(scale)).forEach((pitch, i) => {
    const delay = i * (.019 + .008 * cadence);
    add(pad, pitch, resolve + delay, length - delay, (72 - i * 4) * level, i % 2 ? .48 : -.48);
  });
  const degree=quiet||!response?0:(cadence+1)%3;
  let answer = notes[degree];
  while (answer < Math.max(57, previousLead - 7)) answer += 12;
  while (answer > 74) answer -= 12;
  const delay = length * (quiet ? .21 : .047);
  add(lead, answer, resolve + delay, length - delay, quiet ? 22 : restrained ? 41 : 66, -.09);
  if (!quiet && (!response || !restrained)) {
    const at = Math.min(.26, length * .32);
    add(arp, scale(notes[(degree + 2) % 3]) + 12, resolve + at, length - at, 37 * level, .26);
  }
}

// Keep musical time continuous through a product reveal. Make room before
// the hit, and answer on the tonic when the brand returns to the screen.
export function featureCues(cues, fps, duration, beat, shots) {
  const seen=new Set(),points=[];
  for(const e of cues){
    if(!e||!['hero','reveal','return','resolve'].includes(e.semantic))continue;
    const at=e.at??e.time??e.frame/fps;
    if(!Number.isFinite(at)||at<0||at>=duration||seen.has(e.semantic))continue;
    const shot=shots.findLast(s=>s.start<=at);
    if(!shot||shot.texture!=='theme')continue;
    seen.add(e.semantic);
    points.push({at,semantic:e.semantic,lead:Math.min(beat*.7,.38)});
  }
  return points;
}

// A short line should leave later pitches and the brand cadence intact.
// Apply local orchestration only after writing the complete theme.
export function shapePhrases(track,rate,dialogue,features) {
  const {name}=track;
  const backing=name==='drums'||name==='arp';
  if(!backing&&name!=='melody'&&!track.notes.some(n=>n.lead))return;
  track.notes=track.notes.filter(note=>{
    const busy=(backing&&!note.lead)||note.support;
    if(!busy&&name!=='melody'&&!note.lead)return true;
    const at=note.start/rate;
    const voice=dialogue.find(([a,b])=>a<note.end/rate+.045&&b>at-.06);
    if(voice){
      if(busy){
        if(at>=voice[0]-.07)return false;
        note.end=Math.min(note.end,Math.round((voice[0]-.035)*rate));
        return note.end-note.start>=rate*.02;
      }
      note.velocity=Math.max(1,Math.round(note.velocity*.38));
      return true;
    }
    for(const {at:hit,lead,semantic} of features){
      const delta=at-hit;
      if(delta>=-lead&&delta<-.04){
        if(busy&&delta>-.17)return false;
        note.velocity=Math.max(1,Math.round(note.velocity*(.54-.44*delta/lead)));
      }else if(delta>=-.04&&delta<.10){
        const strength=semantic==='hero'||semantic==='reveal'?1.09:.91;
        note.velocity=Math.max(1,Math.min(127,Math.round(note.velocity*(busy?.55:strength))));
      }
    }
    return true;
  });
}
