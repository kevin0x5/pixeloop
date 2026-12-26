// Use an identical, independently verified video stream for every test mix.
// Only the audio and final mux should change between arrangements.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { synthesizeStudioBundle, synthMoods } from '../runtime/synth-engine.mjs';
import { renderComposition, closeCompositionBrowsers } from '../runtime/composition-render.mjs';

const root=await mkdtemp(join(tmpdir(),'pixeloop-aac-matrix-'));
const rows=[];
try {
  const duration=15, fps=12;
  const scene={width:320,height:180,duration,fps,scenes:[
    {id:'still',layout:'title',motion:'hold',title:'AAC',frames:duration*fps},
  ]};
  const write=audio=>writeFile(join(root,'composition.json'),JSON.stringify({...scene,audio}));
  await write([]);
  const videoSource=join(root,'reference.mp4');
  const params={root,workers:1,quality:'draft'};
  await renderComposition({...params,output:videoSource,audio:'silent'});
  for(const mood of Object.keys(synthMoods)){
    const bundle=await synthesizeStudioBundle({outDir:root,duration,mood,fps,brandName:'Studio',
      cues:[{kind:'whoosh',at:5},{kind:'click',at:7.5},{kind:'resolve',at:13}]});
    await write([{src:relative(root,bundle.musicPath),role:'music',gain:.9},
      {src:relative(root,bundle.foleyPath),role:'foley',gain:1}]);
    const checks=await renderComposition({...params,videoSource,output:join(root,mood+'.mp4'),
      audio:'required',loudness:'broadcast'});
    const {lufs,truePeakDbtp,corrections,compliant}=checks.loudnessReport;
    if(!checks.videoReused||!checks.decode||checks.audioChannels!==2)throw new Error(`Invalid stream: ${mood}`);
    rows.push({mood,lufs,truePeakDbtp,corrections,compliant});
    console.log(`${mood}: ${lufs} LUFS, ${truePeakDbtp} dBTP (${corrections} corrections)`);
  }
  const failed=rows.filter(row=>!row.compliant);
  console.log(`${rows.length-failed.length}/${rows.length} decoded AAC mixes within −14 ±0.5 LUFS, ≤ −1.5 dBTP`);
  if(failed.length)process.exitCode=1;
} finally {
  await closeCompositionBrowsers();
  await rm(root,{recursive:true,force:true,maxRetries:3});
}
