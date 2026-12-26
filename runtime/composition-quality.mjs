import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { duckFilter } from './composition-ducking.mjs';
import { layoutFingerprint } from './composition-taste.mjs';
import { localChange, reviewSize } from './film-rhythm.mjs';

const run = promisify(execFile);
const round = value => Number(value.toFixed(3));

export function sliceAudio(tracks, from, to) {
  return tracks.filter(track=>track.start<to&&track.start+track.duration>from).map(track=>{
    const start=Math.max(track.start,from);
    return {...track,...(track.duck&&{duck:{...track.duck,origin:track.duck.origin+start-track.start}}),start:start-from,offset:track.offset+start-track.start,
      duration:Math.min(track.start+track.duration,to)-start};
  });
}

export function audioInputs(root, tracks) {
  return tracks.flatMap(track => ['-i', join(root, track.src)]);
}

export function audioMix(tracks, first = 0) {
  const lines = tracks.map((track, index) =>
    `[${index + first}:a]atrim=start=${track.offset}:duration=${track.duration},asetpts=PTS-STARTPTS,aresample=48000:out_chlayout=stereo,${duckFilter(track)},adelay=${Math.round(track.start * 1000)}:all=1[a${index}]`);
  lines.push(`${tracks.map((_, i) => `[a${i}]`).join('')}amix=inputs=${tracks.length}:normalize=0,apad,asetpts=N/SR/TB[a]`);
  return lines.join(';');
}

export function signalReport(pcm, duration, channels=1) {
  const window = 400*channels;
  const rate = 8000;
  const gaps = [];
  const windows = Math.min(Math.floor(pcm.length / 4 / window), Math.ceil(duration * rate*channels / window));
  let quietSince = null, peak = 0, clipped = 0;
  for (let i = 0; i < windows; i++) {
    let power = 0;
    for (let n = 0; n < window; n++) {
      const value = Math.abs(pcm.readFloatLE((i * window + n) * 4));
      peak = Math.max(peak, value);
      clipped += Number(value >= 1);
      power += value * value;
    }
    const at = i * window / (rate*channels);
    if (Math.sqrt(power / window) < 10 ** (-38 / 20)) quietSince ??= at;
    else if (quietSince !== null) {
      if (at - quietSince >= 0.75) gaps.push({ from: round(quietSince), to: round(at) });
      quietSince = null;
    }
  }
  if (quietSince !== null && duration - quietSince >= 0.75) gaps.push({ from: round(quietSince), to: duration });
  return { peak: round(peak), clipped, gaps };
}

export async function mixPcm({ root, tracks, duration, ffmpeg, signal, rate=8000, channels=1 }) {
  if (!tracks.length) return Buffer.alloc(0);
  const { stdout } = await run(ffmpeg, ['-nostdin', '-v', 'error', ...audioInputs(root, tracks),
    '-filter_complex', audioMix(tracks), '-map', '[a]', '-t', String(duration), '-ac', String(channels),
    '-ar', String(rate), '-f', 'f32le', 'pipe:1'], { signal, timeout: 45000,
    maxBuffer: Math.ceil(duration*rate*channels*4)+32768, encoding: 'buffer' });
  return stdout;
}

export async function measureMix(input) {
  return input.tracks.length?signalReport(await mixPcm({...input,channels:2}),input.duration,2):null;
}

export async function measureMaster({root,tracks,duration,ffmpeg,signal}){
  if(!tracks.length)return null;
  const {stderr}=await run(ffmpeg,['-nostdin','-hide_banner','-nostats',...audioInputs(root,tracks),
    '-filter_complex',`${audioMix(tracks)};[a]atrim=duration=${duration},ebur128=peak=true:framelog=verbose[master]`,'-map','[master]',
    '-t',String(duration),'-f','null','-'],{signal,timeout:45_000,maxBuffer:2_097_152});
  return masterLevels(stderr);
}

export function masterLevels(stderr){
  const result=stderr.slice(stderr.lastIndexOf('Integrated loudness:'));
  const lufs=Number(/\bI:\s*(-?[\d.]+) LUFS/.exec(result)?.[1]);
  const truePeak=Number(/\bPeak:\s*(-?[\d.]+) dBFS/.exec(result)?.[1]);
  const peakDb=Number.isFinite(truePeak)?truePeak:null;
  const headroomDb=peakDb===null?0:Math.min(0,-1-peakDb);
  return {lufs:Number.isFinite(lufs)&&lufs> -70?lufs:null,truePeakDbtp:peakDb,
    gainAdjustmentDb:round(headroomDb),gainMultiplier:round(10**(headroomDb/20))};
}

function frameMeasure(pixels) {
  const values = [...pixels].sort((a, b) => a - b);
  return { luminance: round(values.reduce((sum, value) => sum + value, 0) / values.length / 255),
    contrast: round((values[Math.floor(values.length * 0.95)] - values[Math.floor(values.length * 0.05)]) / 255) };
}

export function accentFraction(rgb, accent) {
  const target=accent.slice(1).match(/../g).map(component=>parseInt(component,16));
  let match=0;
  for(let i=0;i<rgb.length;i+=3){
    const dr=rgb[i]-target[0],dg=rgb[i+1]-target[1],db=rgb[i+2]-target[2];
    if(dr*dr+dg*dg+db*db<=45*45)match++;
  }
  return round(match/(rgb.length/3));
}

// Only batch consecutive stills from the same capture. Seeking gaps or
// ordering frames by name could associate measurements with the wrong event.
export function frameBatches(paths){
  const groups=[];
  for(const path of paths){
    const m=typeof path==='string'&&!path.includes('%')&&path.match(/^(.*-)(0|[1-9]\d{0,4})\.jpg$/);
    const last=groups.at(-1);
    if(m&&last?.prefix===m[1]&&last.start+last.count===Number(m[2])&&last.count<128)last.count++;
    else groups.push({path,count:1,...(m&&{prefix:m[1],start:Number(m[2])})});
  }
  return groups;
}

export async function measureFrames(samples, pathFor, ffmpeg, signal, accent, viewport) {
  const report = [];
  let previous;
  const color=typeof accent==='string'&&/^#[0-9a-f]{6}$/i.test(accent);
  const format=color?'rgb24':'gray';
  const [width,height]=reviewSize(viewport);
  const size=width*height*(color?3:1);
  for(const {path,count,start,prefix} of frameBatches(samples.map(s=>pathFor(s.image)))){
    const input=count===1?['-i',path]:['-f','image2','-start_number',String(start),'-start_number_range','1','-i',prefix+'%d.jpg'];
    const {stdout}=await run(ffmpeg,['-nostdin','-v','error','-xerror','-threads','1',...input,
      '-vf','scale='+width+':'+height+',format='+format,'-frames:v',String(count),'-threads','1','-pix_fmt',format,'-f','rawvideo','pipe:1'],
      {signal,timeout:7000+count*120,maxBuffer:size*count+1024,encoding:'buffer'});
    if(stdout.length!==size*count)throw new Error('审片画面无法读取。');
    for(let n=0;n<count;n++){
      const {time}=samples[report.length];
      const bytes=stdout.subarray(n*size,(n+1)*size);
      const pixels=color?Uint8Array.from({length:bytes.length/3},(_,i)=>{
        const j=i*3;
        return Math.round(.299*bytes[j]+.587*bytes[j+1]+.114*bytes[j+2]);
      }):bytes;
      const difference = previous && round(pixels.reduce((sum, pixel, i) => sum + Math.abs(pixel - previous[i]), 0) / (pixels.length * 255));
      const detailPoint=previous&&difference<=.002?localChange(previous,pixels,width,height):null;
      report.push({ time, ...frameMeasure(pixels), layout:layoutFingerprint(pixels,width,height),...(detailPoint&&{detailPoint}),
        ...(previous && { difference }),...(color&&{accentFraction:accentFraction(bytes,accent)}) });
      previous = pixels;
    }
  }
  return report;
}

