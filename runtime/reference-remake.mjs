import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { readReferenceMotion, referenceMotionProfile, sampleReferenceColors } from './composition-compare.mjs';
import { analyzeAudio } from './composition-audio-analysis.mjs';
import { contrastRatio, TEXT_CONTRAST_MIN } from './design-tokens.mjs';
import { Invalid } from './domain.mjs';

const exec = promisify(execFile);

function suggestedPalette(scan,shots){
  const colors=new Map();
  const indices=shots.length<=6?shots.map((_,i)=>i):Array.from({length:6},(_,i)=>Math.round(i*(shots.length-1)/5));
  for(const i of indices){
    const shot=shots[i];
    const at=shot.referenceIn+(shot.sourceEnd-shot.referenceIn)*.6;
    const sample=scan.samples.find(f=>f.at>=at&&f.at<shot.sourceEnd)??scan.samples.find(f=>f.at>=shot.referenceIn);
    if(!sample)continue;
    sampleReferenceColors(sample,(rgb,edge)=>{
      const key=rgb.reduce((n,value)=>n*16+(value>>4),0);
      const bin=colors.get(key)??{sum:[0,0,0],count:0,edge:0};
      for(let c=0;c<3;c++)bin.sum[c]+=rgb[c];
      bin.count++;
      if(edge)bin.edge++;
      colors.set(key,bin);
    });
  }
  const swatches=[...colors.values()].map(({sum,count,edge})=>{
    const rgb=sum.map(v=>Math.round(v/count));
    const hex='#'+rgb.map(x=>x.toString(16).padStart(2,'0')).join('');
    return {hex,count,weight:count+edge*4,chroma:(Math.max(...rgb)-Math.min(...rgb))/255};
  });
  const surface=swatches.sort((a,b)=>b.weight-a.weight)[0]?.hex??'#0b1224';
  const dark=contrastRatio(surface,'#ffffff')>=contrastRatio(surface,'#000000');
  const ink=dark?'#f4f7fb':'#12161c';
  const text=contrastRatio(surface,ink)>=TEXT_CONTRAST_MIN?ink:dark?'#ffffff':'#000000';
  const best=swatches.filter(s=>s.count>=8&&s.chroma>.18&&contrastRatio(surface,s.hex)>=2)
    .sort((a,b)=>b.chroma*Math.sqrt(b.count)-a.chroma*Math.sqrt(a.count))[0];
  return {surface,text,accent:best?.hex??(dark?'#38bdf8':'#1656a5')};
}

// Space the available shot slots across the whole clip. Preserve the original
// timestamps for evidence and quantize each editable boundary exactly once.
export function referenceBoundaries(cuts,duration,fps,maxShots){
  const total=Math.round(duration*fps),minFrames=Math.max(2,fps);
  const edges=[{frame:0,at:0},{frame:total,at:duration}];
  const candidates=cuts.map(c=>({...c,frame:Math.round(c.at*fps)})).filter(c=>c.frame>=minFrames&&c.frame<=total-minFrames);
  while(edges.length<=maxShots){
    let best,rank=-1;
    for(const cut of candidates){
      const room=Math.min(...edges.map(e=>Math.abs(cut.frame-e.frame)));
      if(room<minFrames)continue;
      const value=Math.sqrt(room)*(.5+cut.score);
      if(value>rank){rank=value;best=cut;}
    }
    if(!best)break;
    edges.push(best);
  }
  return edges.sort((a,b)=>a.frame-b.frame);
}

export function referenceShots(scan,fps,maxShots){
  const edges=referenceBoundaries(scan.cuts,scan.seconds,fps,maxShots);
  return edges.slice(0,-1).map(({at,frame},i)=>{
    const next=edges[i+1],frames=next.frame-frame;
    const {points,...profile}=referenceMotionProfile(scan,at,next.at);
    const shot={id:`shot-${String(i+1).padStart(2,'0')}`,title:`镜头 ${i+1}`,
      start:frame/fps,end:next.frame/fps,seconds:+(frames/fps).toFixed(3),frames,
      referenceIn:at,sourceEnd:next.at,layout:'title',motion:'hold',transition:'cut',profile};
    if(profile.kind==='motion'&&frames>2){
      const fraction=t=>Math.min(1,Math.max(0,(t-at)*fps/(frames-1)));
      const start=fraction(profile.onset),peak=fraction(profile.peak),end=fraction(profile.settle);
      if(start<peak&&peak<end&&(end-start)*(frames-1)>=2-1e-6){
        const {direction}=profile;
        shot.motion=direction?'slide':'push';
        shot.cadence={start,peak,end,...(direction&&{direction})};
      }
    }
    return shot;
  });
}

function comparisonBeats(shots,fps){
  const limit=12*fps;
  const intervals=shots.map(shot=>({shot,localFrame:0,frames:shot.frames}));
  // Cover long continuous shots without introducing editorial cuts. When
  // the mapping is full, keep one interval for every scene before adding any.
  while(intervals.length<16){
    const longest=intervals.reduce((a,b)=>a.frames>=b.frames?a:b);
    if(longest.frames<=limit)break;
    const size=Math.ceil(longest.frames/Math.ceil(longest.frames/limit));
    intervals.splice(intervals.indexOf(longest)+1,0,{...longest,localFrame:longest.localFrame+size,frames:longest.frames-size});
    longest.frames=size;
  }
  return intervals.map(({shot,localFrame,frames})=>{
    const {profile}=shot;
    const keep=[localFrame||!shot.start?'保留此段画面节奏':`在参考片 ${shot.referenceIn} 秒处切入`];
    const referenceIn=shot.referenceIn+localFrame/fps;
    const span=Math.min(frames,limit);
    const moves=profile.kind==='motion'?[profile]:profile.moves??[];
    for(const move of moves){
      if(move.peak>=referenceIn&&move.peak<referenceIn+span/fps)
        keep.push(`参考片约 ${move.onset} 秒起动，${move.peak} 秒变化最明显，${move.settle} 秒停稳`);
    }
    if(profile.kind==='still')keep.push('保留稳定构图');
    if(profile.kind==='multiple')keep.push('此段包含多个切点，逐个对照原片');
    return {id:'beat-'+shot.id+(localFrame?'-'+localFrame:''),sceneId:shot.id,title:shot.title,
      referenceIn,localFrame,frames:span,keep,replace:['替换为本项目的主体和文案']};
  });
}

// Map imported footage to editable scene placeholders and a comparison plan.
export async function analyzeReferenceForRemake({
  root,
  assetPath,
  ffmpeg,
  ffprobe,
  python,
  maxShots = 8,
  targetFps = 30,
  signal,
}) {
  const source = join(root, assetPath);
  const { stdout } = await exec(ffprobe, [
    '-v', 'error', '-show_streams', '-show_format', '-of', 'json', source,
  ], { signal, timeout: 20_000 });
  const info = JSON.parse(stdout);
  const video = info.streams?.find(s => s.codec_type === 'video');
  if (!video) throw new Invalid('所选参考素材不包含有效视频轨。');

  const rawDuration = Number(video.duration ?? info.format?.duration);
  if (!Number.isFinite(rawDuration) || rawDuration < 1) throw new Invalid('参考视频时长无效。');
  if (!Number.isInteger(targetFps) || targetFps < 1 || targetFps > 120) throw new Invalid('请检查工程帧率。');
  if (!Number.isInteger(maxShots) || maxShots < 1 || maxShots > 16) throw new Invalid('请设置 1 到 16 个镜头。');
  const fps = targetFps;
  const duration = Math.min(60, rawDuration);
  const total = Math.round(duration * fps);
  const minFrames = Math.max(fps, 2);
  if (total < minFrames) throw new Invalid('对照视频至少需要两帧。');
  const scan=await readReferenceMotion({path:source,ffmpeg,from:0,seconds:duration,signal});
  const rawShots=referenceShots(scan,fps,maxShots);
  const shotSource=rawShots.length>1?'detected':'single';
  const palette=suggestedPalette(scan,rawShots);
  let audio=null;
  if(info.streams?.some(s=>s.codec_type==='audio')){
    try{audio=await analyzeAudio(root,assetPath,ffmpeg,signal,python);}
    catch(error){if(signal?.aborted||error.name==='AbortError')throw error;}
  }
  signal?.throwIfAborted();
  const referencePlan={asset:assetPath,beats:comparisonBeats(rawShots,fps)};

  return {
    duration: rawShots.reduce((s, x) => s + x.frames, 0) / fps,
    fps,
    width: Number(video.width) || 1920,
    height: Number(video.height) || 1080,
    palette,
    audio: audio ? { tempo: audio.tempo ?? null, beats: (audio.beats ?? []).length, onsets: (audio.onsets ?? []).length } : null,
    shots: rawShots, shotSource,
    referencePlan,
  };
}
