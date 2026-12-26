export function avWindows(id,before,after,raw){
  const ranges=[];
  for(const film of [before,after]){
    const cue=film.avCues[id];
    ranges.push([cue.frame,cue.frame+cue.lengthFrames]);
    // The generated foley is a single WAV. Include the lead-in to a riser
    // and the decay after the hit, not only the one-frame edit marker.
    const sound=raw.studioScore?.events?.find(item=>item.cueId===id);
    if(sound){
      const reach=Math.ceil(film.fps*Math.max(1,Number(sound.duration)||0));
      ranges.push([cue.frame-reach,cue.frame+Math.max(reach,Math.ceil(1.5*film.fps))]);
    }
    for(const event of film.audioEvents.filter(event=>event.cue===id))
      ranges.push([Math.floor(event.time*film.fps+1e-8),Math.ceil(event.time*film.fps-1e-8)+event.lengthFrames]);
    for(const track of film.audio.filter(track=>track.cue===id))
      ranges.push([Math.floor(track.start*film.fps+1e-8),Math.ceil((track.start+track.duration)*film.fps-1e-8)]);
    for(const binding of film.soundBindings??[]){
      if(!film.audio.some(track=>track.cue===id&&track.src===binding.src))continue;
      for(const time of binding.points){
        const start=Math.floor(time*film.fps);
        const end=binding.kind==='phrase'?Math.round(film.duration*film.fps):Math.ceil((time+binding.attack+binding.release)*film.fps);
        ranges.push([start,end]);
      }
    }
    // Moving speech can also change a music bed before and after the edited line.
    for(const track of film.audio.filter(track=>track.duck)){
      for(const [from,to] of track.duck.windows){
        if(!film.audio.some(voice=>voice.cue===id&&voice.role==='narration'&&voice.start<=to&&voice.start+voice.duration>=from))continue;
        ranges.push([Math.floor((from-track.duck.attack)*film.fps),Math.ceil((to+track.duck.release)*film.fps)]);
      }
    }
    for(const caption of (raw.captionChecks?.cues??[]).filter(caption=>caption?.cue===id)){
      const start=cue.frame+(caption.offsetFrames??0);
      ranges.push([start,start+caption.lengthFrames]);
    }
  }
  const fps=before.fps, total=Math.round(before.duration*fps);
  const union=[];
  for(const [first,last] of ranges.sort((left,right)=>left[0]-right[0])){
    const from=Math.max(0,first-1),to=Math.min(total,last+1);
    const previous=union.at(-1);
    if(previous&&from<=previous[1])previous[1]=Math.max(previous[1],to);
    else union.push([from,to]);
  }
  const windows=[];
  for(const [start,end] of union)for(let first=start;first<end;first+=12*fps){
    const last=Math.min(end,first+12*fps);
    windows.push({from:first/fps,to:last/fps});
  }
  return windows;
}
