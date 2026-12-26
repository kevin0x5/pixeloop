export const needsNormalPlayback=range=>Boolean(range.viewerMode||range.focusHandoff||range.timingKeys?.length);

export function passedPlaybackReview(evidence,index){
  const quality=evidence?.qualityReview,range=quality?.windows?.[index];
  if(!range)return;
  return evidence.playbackReviews?.find(record=>record.window===index&&record.evidenceRun===quality.evidenceRun&&record.verdict==='pass'&&
    (!needsNormalPlayback(range)||record.played?.normalSpeed===true&&
      (!range.viewerMode||record.played.viewerMode===range.viewerMode)));
}

export function timingFindings(captions,range){
  return (captions?.timing?.findings??[]).filter(f=>Number.isFinite(f.from)&&Number.isFinite(f.to)&&f.to>f.from&&
    (!range||f.from<range.to&&f.to>range.from)).map(f=>range?{...f,from:Math.max(f.from,range.from),to:Math.min(f.to,range.to)}:f);
}

export function timingWindowKey(f){
  return [f.index,f.kind,f.from,f.to].join('/');
}

export function timingFailureIssues(findings){
  return findings.filter(f=>f.level==='fail').map(f=>({at:f.from,from:f.from,to:f.to,dimension:'composition',
    action:'revise',timingKind:f.kind,observation:f.observation,revision:'修正字幕或画面时点，再核对这段实际成片。'}));
}

const needsSound=kind=>kind?.startsWith('spoken-')||kind==='speech-picture-gap';

export function timingRepairFinding({at,from,to,kind,viewerMode,observation}){
  const sound=viewerMode==='sound'||needsSound(kind);
  return {at:at??from,from,to,channel:sound?'both':'picture',...(sound&&{requiredChange:'either'}),
    viewerMode:sound?'sound':'silent',observe:'playback',category:'rhythm',criterion:observation};
}

// Reuse compatible viewing time, retain every question covered by a shared clip, and never combine silent and audio-required reviews.
export function includeTimingWindows(windows,findings){
  const out=windows.map(w=>({...w}));
  for(const f of findings.filter(f=>f.level==='review')){
    const sound=needsSound(f.kind);
    for(let from=f.from;from<f.to;from+=12){
      const to=Math.min(f.to,from+12);
      const compatible=out.filter(w=>(!sound||w.viewerMode!=='silent')&&w.from<=to&&w.to>=from&&
        Math.max(w.to,to)-Math.min(w.from,from)<=12);
      const extra=w=>Math.max(0,w.from-from)+Math.max(0,to-w.to);
      const existing=compatible.reduce((best,w)=>!best||extra(w)<extra(best)?w:best,null);
      const window=existing??{at:from,from,to,observation:''};
      window.from=Math.min(window.from,from);
      window.to=Math.max(window.to,to);
      if(sound)window.viewerMode='sound';
      if(!window.observation.includes(f.observation))window.observation=[window.observation,f.observation].filter(Boolean).join(' ');
      window.timingKeys=[...new Set([...(window.timingKeys??[]),timingWindowKey(f)])];
      if(!existing)out.push(window);
    }
  }
  return out;
}

export function prototypePlaybackModes(handoffs,timing,listen=false){
  const modes=[];
  const sound=listen||timing.some(f=>needsSound(f.kind));
  if(handoffs.length||timing.length&&!sound)modes.push('silent');
  if(sound)modes.push('sound');
  return modes;
}
