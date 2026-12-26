// Read the actual mix. A sustained pad holds its level without generating
// a row of false attacks. Use seconds for decay so 24 and 60 fps agree.
export function pulseEnvelope(frames,fps){
  let bass=0,level=0,body=0,last=-Infinity;
  const decay=Math.exp(-1/(.145*fps)),adapt=Math.exp(-1/(.086*fps));
  return frames.map(([low,,high,rms],index)=>{
    const rise=Math.max(0,low-bass)*.78+Math.max(0,rms-level)*.52;
    const attack=Math.min(1,Math.max(0,(rise-.056)*1.85));
    bass=Math.max(low,low+(bass-low)*adapt);
    level=Math.max(rms,rms+(level-rms)*adapt);
    body*=decay;
    if(rms>.012&&attack>body&&((index-last)/fps>=.105||attack>body+.32)){
      last=index;body=attack;
    }
    return Math.round(1000*Math.min(1,body*(.95+.05*high)))/1000;
  });
}

export const reactsToMix=film=>!!film.scenePlan?.scenes?.some(s=>s.stage3d?.pulse);

// The clip and the caller must use the same absolute time. A composition
// may seek out of order or render neighbouring frames in separate workers.
export function soundMotionScript(frames,fps){
  const pulses=pulseEnvelope(frames,fps);
  return '(()=>{const _sp='+JSON.stringify(frames)+',_fps='+fps+';('+function(levels,pulses,fps){
    const sample=t=>Math.max(0,Math.min(levels.length-1,(Number(t)||0)*fps+1e-8));
    window.pixeloopAudioSpectrum=t=>(levels[Math.floor(sample(t))]??[0,0,0,0]).slice();
    window.pixeloopAudioPulse=t=>{
      if(!pulses.length)return 0;
      const f=sample(t),i=Math.floor(f),a=pulses[i],b=pulses[i+1]??a;
      if(f-i<1e-7)return a;
      // Keep sharp attacks on their own frame when using sub-frame blur.
      return a+(Math.min(a,b)-a)*(f-i);
    };
  }.toString()+')(_sp,'+JSON.stringify(pulses)+',_fps);})();';
}
