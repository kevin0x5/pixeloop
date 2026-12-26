// Stereo power in 20 ms bins, on the project clock. Separate a sentence's
// steady bed from short conflicts. A single loud syllable should not set the
// level under a quiet price, name or sign-off later in the sentence.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const db8 = 10 ** .4;

function bedGain(ratio) {
  return +clamp(Math.min(ratio / db8, Math.max(.32, ratio / 6)), .05, 1).toFixed(4);
}

function range(from, to, floor, phrase) {
  return { from: Math.max(phrase.from, from / 50), to: Math.min(phrase.to, to / 50), floor };
}

// A broad underlying dip bridges short gaps. When two local dips overlap,
// the deeper one wins. Group similar levels to avoid chasing individual
// consonants and keep the encoder filter short.
function collect(list, next) {
  const prev = list.at(-1);
  if (prev && next.from <= prev.to + .041 && Math.abs(Math.log(next.floor / prev.floor)) < .16) {
    prev.to = Math.max(next.to, prev.to);
    prev.floor = Math.min(prev.floor, next.floor);
  } else list.push(next);
}

export function protectSpeech(phrases, activity, background, effects) {
  const bed = [], fx = [];
  let previous;
  for (const phrase of phrases) {
    const begin = Math.round(phrase.from * 50), end = Math.round(phrase.to * 50);
    let speech = 0, music = 0;
    for (let i = begin; i < end; i++) {
      if (!activity.has(i) || !background.has(i)) continue;
      speech += activity.get(i);
      music += background.get(i);
    }
    if (music > 0) {
      phrase.floor = bedGain(Math.sqrt(speech / music));
      // Avoid a brief swell between neighbouring lines. A long pause
      // or a passage without music still returns to the original level.
      if (previous && phrase.from - previous.to < 1 && previous.floor < .6 && phrase.floor < .6) {
        bed.push({ from: previous.to, to: phrase.from, floor: Math.max(previous.floor, phrase.floor) * 1.45 });
      }
      if (phrase.floor < 1) bed.push(phrase);
    }
    previous = phrase;
    const detail = [];
    // Look at 240 ms of actual speech at a time. Do not duck into a
    // breath or a gap. A sustained soft passage can ask for more space.
    if (music > 0 && end - begin > 12) {
      for (let start = begin; start < end; start += 5) {
        let voice = 0, backing = 0, count = 0;
        for (let i = start; i < Math.min(start + 12, end); i++) {
          if (!activity.has(i) || !background.has(i)) continue;
          voice += activity.get(i);
          backing += background.get(i);
          count++;
        }
        if (count < 4 || !backing) continue;
        const floor = Math.max(phrase.floor * .2, bedGain(Math.sqrt(voice / backing)));
        if (floor < phrase.floor * .84) collect(detail, range(start, start + 12, floor, phrase));
      }
    }
    // Hold the ongoing level between nearby consonants. Leave enough space
    // for a soft word even when a louder neighbour dominates the 240 ms mean.
    const soft=[];
    for(let start=begin;music>0 && start+6<=end;start+=3){
      let v=0,b=0,n=0;
      for(let i=start;i<start+6;i++){
        if(!activity.has(i)||!background.has(i))continue;
        v+=activity.get(i);
        b+=background.get(i);
        n++;
      }
      if(n<5||!b||v>=b*phrase.floor**2*2)continue;
      const floor=+clamp(Math.sqrt(v/b)/db8,.024,1).toFixed(4);
      if(floor<phrase.floor*.8)collect(soft,range(start,start+6,floor,phrase));
    }
    bed.push(...detail,...soft);
    // An effect needs its own control. A quiet tick stays audible, a loud
    // notification yields to the word under it, and a sound in a pause is
    // left alone. Short windows capture the front of a tap or chime.
    if (!effects.size) continue;
    for (let start = begin; start < end; start += 2) {
      let voice = 0, hit = 0, count = 0;
      for (let i = start; i < Math.min(start + 4, end); i++) {
        if (!activity.has(i)) continue;
        voice += activity.get(i);
        hit += effects.get(i) ?? 0;
        count++;
      }
      if (count < 2 || !hit) continue;
      // Reserve a little more headroom when music and the effect coincide.
      const hasBed = music>0 && background.get(start)>0;
      const floor = +clamp(Math.sqrt(voice / hit) / (hasBed ? 3 : db8), .035, 1).toFixed(4);
      if (floor < .95) collect(fx, range(start, start + 4, floor, phrase));
    }
  }
  bed.sort((a,b)=>a.from-b.from);
  return { bed, fx };
}
