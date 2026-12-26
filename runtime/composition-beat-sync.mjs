import { Invalid } from './domain.mjs';

// Energy is measured in 100 ms bins. Look for a sustained change of section
// on either side, ignoring single transients and gradual fades.
function energyChanges(levels, peak) {
  if (levels.length < 10 || peak < .002) return [];
  const median = row => row.sort((a,b)=>a-b)[2];
  const changes=[];
  for(let i=5;i<=levels.length-5;i++){
    const before=median(levels.slice(i-5,i)),after=median(levels.slice(i,i+5));
    const delta=after-before;
    if(Math.abs(delta)<peak*.16 || Math.max(before,after)<1.8*Math.min(before,after))continue;
    if((levels[i]-levels[i-1])/delta<.35)continue;
    const weight=.4+.22*Math.abs(delta)/peak;
    const last=changes.at(-1);
    if(last&&i-last.index<8){
      if(last.weight>=weight)continue;
      changes.pop();
    }
    changes.push({index:i,weight});
  }
  return changes;
}

// Input times are local to the decoded slice. Quantize only after placement.
export function musicMarks(analysis, fps, { start = 0, duration = analysis.duration, offset = 0 } = {}) {
  const marks = new Map();
  const levels=analysis.levels??[], peakLevel=levels.reduce((a,b)=>Math.max(a,b),0);
  const add = (item, kind, weight) => {
    const t = typeof item === 'number' ? item : item?.at ?? item?.time;
    if (!Number.isFinite(t) || t < offset || t >= analysis.duration || t - offset >= duration) return;
    if(levels.length&&kind!=='energy'){
      const i=Math.floor(t*10);
      if(Math.max(levels[i-1]??0,levels[i]??0,levels[i+1]??0)<Math.max(.0005,peakLevel*.05))return;
    }
    const frame = Math.round((start + (t - offset)) * fps);
    if (frame < Math.ceil(start * fps - 1e-7) || frame >= Math.ceil((start + duration) * fps - 1e-7)) return;
    if (!marks.has(frame) || weight > marks.get(frame).weight) marks.set(frame, { frame, kind, weight });
  };
  const confidence = analysis.beatConfidence ?? 1;
  if (confidence >= .35) {
    const beats=analysis.beats??[];
    const period=analysis.tempo>0?60/analysis.tempo:0;
    for (const [i,beat] of beats.entries()) {
      if(period&&typeof beat==='number'&&levels.length){
        const nearby=[beats[i-1],beats[i+1]].some(n=>Math.abs(Math.abs(n-beat)-period)<period*.2);
        if(!nearby)continue;
      }
      add(beat, 'beat', .78 + .22 * Math.min(1, confidence));
    }
  }
  const peaks = analysis.onsets?.length ? analysis.onsets : analysis.anchors ?? [];
  const level = item => Math.max(0, item?.strength ?? item?.level ?? 1);
  const max = peaks.reduce((peak, item) => Math.max(peak, level(item)), 0);
  for (const peak of peaks) {
    if (level(peak) > 0) add(peak, 'onset', .36 + .46 * Math.sqrt(level(peak) / max));
  }
  for(const {index,weight} of energyChanges(levels,peakLevel))add(index/10,'energy',weight);
  return [...marks.values()].sort((a,b) => a.frame - b.frame);
}

// Give the director a bounded set of strong accents spanning the whole piece.
export function accentMap(marks, fps, duration, limit = 32) {
  const groups = new Map();
  for (const mark of marks) {
    const bucket = Math.floor(mark.frame * limit / (duration * fps));
    if (!groups.has(bucket) || groups.get(bucket).weight < mark.weight) groups.set(bucket, mark);
  }
  return [...groups.values()].sort((a,b) => a.frame - b.frame)
    .map(({frame,kind}) => ({frame, at: Number((frame / fps).toFixed(4)), kind}));
}

// Compare the perceived landing of a transition to the music. A wipe or
// moving match reaches its destination later than the first frame of the cut.
function landingOffset(link) {
  if (!link?.frames) return 0;
  if (link.type === 'blend') return Math.round(link.frames / 2);
  if (['zoom','wipe','morph'].includes(link.type)) return Math.round(link.frames * .55);
  return link.frames;
}

function fixed(scene) {
  return !!(scene.narration?.trim() || scene.cues?.length || scene.voice || scene.voiceover ||
    scene.rhythm?.sync || scene.rhythm?.levels?.length || scene.excerpt || scene.detail ||
    scene.entry || scene.screencast || scene.continuous || scene.chart?.transitionFrames || scene.model3d?.bounce ||
    scene.objects?.some(o => o.keyframes?.length || o.holds?.length || o.joint));
}

export function timingLocks(film,raw={}) {
  // Generated scene effects follow the cut in refreshScore. Imported
  // stems, explicit cue bindings and custom events retain absolute timing.
  const score=raw.studioScore;
  const follows=score?.attached&&['auto','director','scene'].includes(score.source);
  const floating=new Set(follows?(score.events??[]).map(e=>e.cueId).filter(Boolean):[]);
  for(const t of raw.audio??[])floating.delete(t.cue);
  const points = [
    ...Object.values(film.avCues ?? {}).filter(c=>!floating.has(c.id)).map(c => [c.frame, c.frame + c.lengthFrames]),
    ...(film.actionLinks ?? []).flatMap(link => link.frames.map(f => [f, f + 1])),
    ...(film.factChecks ?? []).map(c => [Math.round(c.at * film.fps), Math.round(c.at * film.fps) + 1]),
    ...film.audio.filter((t,i) => t.gain > 0 && ['narration','foley'].includes(t.role) &&
      !(follows&&raw.audio?.[i]?.studioGenerated&&t.role==='foley'&&score.foleyPath===t.src&&!t.offset&&!t.start))
      .map(t => [Math.round(t.start * film.fps), Math.round((t.start + t.duration) * film.fps)]),
  ];
  return film.scenePlan.scenes.map(s => fixed(s) ||
    points.some(([start,end]) => start < s.endFrame && end > s.startFrame));
}

// A cut always has a zero-cost "stay" option. Solve the whole sequence to
// avoid borrowing reading time twice from the shot between two strong hits.
export function alignScenesToBeats(scenes, analysis, fps, { minSeconds = 1.5, locked = [], links = [] } = {}) {
  if (!Array.isArray(scenes) || !scenes.length || !Number.isInteger(fps) || fps < 1 ||
      scenes.some(s => !Number.isInteger(s.frames) || s.frames <= 0)) throw new Invalid('请核对镜头时长与帧率。');
  if (!analysis || !Number.isFinite(analysis.duration) || analysis.duration <= 0) {
    throw new Invalid('请先分析一条有效的工程配乐。');
  }
  const marks = analysis.marks ?? musicMarks(analysis, fps);
  const bounds = [0];
  for (const s of scenes) bounds.push(bounds.at(-1) + s.frames);
  const pinned = scenes.map((s,i) => locked[i] || fixed(s));
  const minFrames = Math.max(fps, Math.round(minSeconds * fps));
  let paths = [{frame:0, score:0}];
  for (let i = 1; i < bounds.length; i++) {
    const original = bounds[i], length = scenes[i-1].frames;
    const hold = scenes[i-1].holdFrames ?? 0;
    const active = Math.max(1,length - hold);
    const minActive = Math.max(Math.ceil(.75*fps), (links[i-1]?.frames??0)+1, Math.ceil(active*.82));
    const minimum = Math.min(length, Math.max(minFrames, hold+minActive));
    const choices = new Map([[original, {frame:original, reward:0}]]);
    if (i < scenes.length && !pinned[i-1] && !pinned[i]) {
      const offset = landingOffset(links[i] ?? scenes[i].link);
      const radius = Math.max(1, Math.round(Math.min(.36 * fps, .14 * Math.min(length, scenes[i].frames))));
      for (const hit of marks) {
        const frame = hit.frame - offset, shift = Math.abs(frame - original);
        if (shift > radius) continue;
        const reward = hit.weight - (shift / radius) ** 2;
        if (reward > (choices.get(frame)?.reward ?? 0)) choices.set(frame, {frame,reward,hit});
      }
    }
    const next = [];
    for (const {frame,reward,hit} of choices.values()) {
      let best;
      for (const prev of paths) {
        const span = frame - prev.frame;
        if (span < minimum || span > length + active * .18) continue;
        const score = prev.score + reward - 6 * ((span-length) / active) ** 2;
        if (!best || score > best.score) best = {frame,score,prev,hit};
      }
      if (best) next.push(best);
    }
    paths = next;
  }
  const cuts = [];
  for (let step = paths[0]; step; step = step.prev) cuts.push(step);
  cuts.reverse();
  const matches = cuts.flatMap(({hit,frame},i) => hit ? [{
    scene:scenes[i].id, cutFrame:frame, accentFrame:hit.frame, shiftFrames:frame-bounds[i], kind:hit.kind,
  }] : []);
  const snapped = matches.filter(m => m.shiftFrames !== 0).length;
  const kinds = new Set(matches.map(m => m.kind));
  return {
    scenes:scenes.map((s,i) => {
      const frames = cuts[i+1].frame - cuts[i].frame;
      return frames === s.frames ? s : {...s,frames};
    }),
    snapped, matches, boundaries:cuts.slice(1,-1).map(c => Number((c.frame / fps).toFixed(3))),
    method:kinds.size > 1 ? 'mixed' : matches[0]?.kind ?? 'none', tempo:analysis.tempo ?? null,
    ...(!snapped && {reason:!marks.length ? '没有测到清晰的音乐重音' :
      scenes.length < 2 ? '单镜头无需调整切点' :
      pinned.slice(1).every((v,i) => v || pinned[i]) ? '保留已定时的旁白、动作或画面' :
      matches.length ? '切点已经对齐' : '附近没有合适的重音，保留原节奏'}),
  };
}
