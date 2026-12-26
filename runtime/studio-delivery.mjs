import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mixPcm } from './composition-quality.mjs';

const run = promisify(execFile);
const rate = 8000;

// Compare the placed foreground with the actual delivery, in stereo. Short
// first differences emphasize consonants and impacts over a sustained bass.
// Low similarity is a diagnostic, never an instruction to repeat a shot.
function compare(reference, decoded, from, to) {
  const start = Math.max(2, Math.round(from * rate) * 2);
  const end = Math.min(reference.length / 4, decoded.length / 4, Math.round(to * rate) * 2);
  let xx = 0, yy = 0, xy = 0;
  for (let i = start; i < end; i++) {
    const x = reference.readFloatLE(4*i) - reference.readFloatLE(4*i-8);
    const y = decoded.readFloatLE(4*i) - decoded.readFloatLE(4*i-8);
    xx += x*x; yy += y*y; xy += x*y;
  }
  if (xx < 1e-8 || yy < 1e-8) return null;
  return +(xy / Math.sqrt(xx * yy)).toFixed(3);
}

export async function reviewSoundDelivery({root,tracks,ffmpeg,output,signal,duration,review}) {
  const summary = { source:'decoded-aac', adjusted:review.adjusted, absent:review.absent, accents:[], speech:[] };
  if (!review.accents.length && !review.speech.length) return summary;
  const { stdout: decoded } = await run(ffmpeg, ['-nostdin','-v','error','-xerror','-i',output,
    '-map','0:a:0','-ar',String(rate),'-ac','2','-f','f32le','pipe:1'],
    { signal, encoding:'buffer', maxBuffer:Math.ceil(duration * rate * 8) + 65536 });
  for (const role of ['foley','narration']) {
    const accents = role === 'foley';
    if (!(accents ? review.accents : review.speech).length) continue;
    const reference = await mixPcm({ root, tracks:tracks.filter(t=>t.role===role), duration, ffmpeg, signal, rate, channels:2 });
    if (accents) summary.accents = review.accents.map(at=>({at, similarity:compare(reference,decoded,at,at+.06)}));
    else {
      const measure=({from,to,marginDb})=>({
        from, to, estimatedMarginDb:marginDb, similarity:compare(reference,decoded,from,to),
      });
      summary.speech=review.speech.map(measure);
      if(review.details?.length)summary.details=review.details.map(measure);
    }
  }
  return summary;
}
