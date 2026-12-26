import { execFile } from 'node:child_process';
import { mkdtemp,rename,rm,stat,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { shaFile } from './render.mjs';
import { Invalid, hash } from './domain.mjs';
import { surfaceTrace } from './visual-trace.mjs';

const run=promisify(execFile);

// Read the downloaded version by decoded frame ordinal. Avoid a seek
// per note, approximate timestamps and a second render of the source.
export async function commentSheet({path,indices,output,ffmpeg,signal}){
  if(!Array.isArray(indices)||!indices.length||indices.length>12||
     indices.some((f,i)=>!Number.isSafeInteger(f)||f<0||i>0&&f<=indices[i-1]))return;
  const columns=Math.min(3,indices.length);
  const select=indices.map(frame=>'eq(n\\,'+frame+')').join('+');
  const filter='select='+select+',scale=600:720:force_original_aspect_ratio=decrease:flags=lanczos,'+
    'showinfo=checksum=0,tile='+columns+'x'+Math.ceil(indices.length/columns)+
    ':nb_frames='+indices.length+':padding=4:color=0x222222';
  const {stderr}=await run(ffmpeg,['-nostdin','-hide_banner','-nostats','-loglevel','info','-protocol_whitelist','file,pipe',
    '-threads','2','-i',path,'-an','-sn','-filter_threads','1','-vf',filter,'-frames:v','1','-q:v','2','-threads','1',output],
    {signal,timeout:20000,maxBuffer:1024*1024});
  // tile can flush a partially blank page when the file is truncated.
  if((stderr.match(/showinfo[^\]]*\]\s+n:\s*\d+\s+pts:/gu)??[]).length!==indices.length)return;
  return {columns,imagePath:output};
}

// One encoded picture clock keeps both frames together during playback and seeking.
export async function makeComparison({directory,before,after,ffmpeg,signal}){
  const key=hash([1,...await Promise.all([before,after].map(clip=>shaFile(clip.path)))]);
  const names=['before','after'].map(side=>'pair-'+key+'-'+side+'.mp4');
  const targets=names.map(name=>join(directory,name));
  if((await Promise.all(targets.map(path=>stat(path).then(s=>s.isFile(),()=>false)))).every(Boolean))return names;
  const scratch=await mkdtemp(join(directory,'pair-'));
  try{
    const height=Math.min(540,before.checks.height,after.checks.height);
    const width=Math.max(2,Math.min(960,2*Math.round(after.checks.width*height/after.checks.height/2)));
    const fit='scale='+width+':'+height+':force_original_aspect_ratio=decrease:force_divisible_by=2,pad='+width+':'+height+':(ow-iw)/2:(oh-ih)/2,setsar=1';
    const picture=join(scratch,'picture.mp4');
    const options={timeout:90000,signal,maxBuffer:1024*1024};
    await run(ffmpeg,['-nostdin','-v','error','-i',before.path,'-i',after.path,'-filter_complex',
      '[0:v]'+fit+'[l];[1:v]'+fit+'[r];[l][r]hstack=inputs=2[v]','-map','[v]','-an','-c:v','libx264',
      '-preset','veryfast','-crf','18','-pix_fmt','yuv420p',picture],options);
    for(const [i,clip] of [before,after].entries()){
      await run(ffmpeg,['-nostdin','-v','error','-i',picture,'-i',clip.path,'-map','0:v','-map','1:a?',
        '-c','copy','-movflags','+faststart',join(scratch,names[i])],options);
    }
    for(const [i,name] of names.entries())await rename(join(scratch,name),targets[i]);
    return names;
  }finally{await rm(scratch,{recursive:true,force:true});}
}

export async function trimReference({path,output,from,frames,fps,ffmpeg,ffprobe,signal}){
  const demuxer=/\.webm$/i.test(path)?'matroska':'mov';
  const options={timeout:90000,signal,maxBuffer:1024*1024};
  await run(ffmpeg,['-nostdin','-v','error','-protocol_whitelist','file','-f',demuxer,'-ss',String(from),'-i',path,
    '-map','0:v:0','-an','-vf',`fps=${fps},scale=w='min(960,iw)':h='min(540,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1`,
    '-frames:v',String(frames),'-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p',output],options);
  const {stdout}=await run(ffprobe,['-v','error','-count_frames','-select_streams','v:0',
    '-show_entries','stream=width,height,nb_read_frames','-of','json',output],options);
  const {width,height,nb_read_frames}=JSON.parse(stdout).streams?.[0]??{};
  if(Number(nb_read_frames)!==frames)
    throw new Invalid('参考片从指定位置起没有足够帧数，请缩短对照区间。');
  return {path:output,checks:{width,height}};
}

// Keep the source clock and a bounded thumbnail strip together. Decoding to
// a fixed frame rate first would merge short holds and move cut boundaries.
const scanWidth=80,scanHeight=46,plane=scanWidth*scanHeight;
const frameBytes=plane*3/2,maxSamples=7200;
const ms=n=>Math.round(n*1000)/1000;

function pixelChange(a,b){
  let sum=0;
  for(let i=0;i<a.length;i++)sum+=Math.max(0,Math.abs(a[i]-b[i])-3);
  return sum/a.length;
}

export function referenceEvents(samples){
  const cuts=[],flashes=[];
  for(let i=1;i<samples.length;i++){
    const current=samples[i],before=samples[i-1];
    // Some cuts replace a saturated color with one of similar luminance.
    // Require quiet neighbors before promoting a chroma-only jump.
    const isolated=current.change>=18&&before.change<current.change*.15&&
      samples[i+1]?.change<current.change*.15;
    if(current.score<.30&&!isolated)continue;
    // A one- or two-frame flash can have the same scene score as a cut.
    // Check the return image independently of the second scene score.
    let returned=0;
    for(let j=i+1;j<=i+3&&j<samples.length&&samples[j].at-current.at<=.121;j++){
      if(pixelChange(before.pixels,samples[j].pixels)<=Math.min(6,current.change*.10)){
        returned=j;break;
      }
    }
    if(returned){
      flashes.push({at:current.at,until:samples[returned].at});
      i=returned;continue;
    }
    cuts.push({at:current.at,score:ms(current.score),...(current.score<.3&&{colorJump:true})});
  }
  return {cuts,flashes};
}

export async function readReferenceMotion({path,from=0,seconds=30,ffmpeg,signal}){
  if(!Number.isFinite(from)||from<0||!Number.isFinite(seconds)||seconds<1||seconds>60)
    throw new Invalid('请指定参考片内 1–60 秒的切点扫描区间。');
  const demuxer=/\.webm$/i.test(path)?'matroska':'mov';
  const {stdout,stderr}=await run(ffmpeg,['-nostdin','-nostats','-v','info','-filter_threads','1',
    '-protocol_whitelist','file','-f',demuxer,'-ss',String(from),'-t',String(seconds),'-i',path,
    '-map','0:v:0','-an','-vf',`scale=${scanWidth}:${scanHeight}:flags=area,format=yuv420p,`+
      "select='gte(scene,0)',metadata=mode=print:key=lavfi.scene_score",
    '-frames:v',String(maxSamples+1),'-threads:v','1','-fps_mode','passthrough','-f','rawvideo','pipe:1'],
    {timeout:45_000,signal,encoding:'buffer',maxBuffer:frameBytes*(maxSamples+2)});
  if(stdout.length>maxSamples*frameBytes)throw new Invalid('参考片帧数过多，请缩短分析区间。');
  const samples=[];
  const report=stderr.toString().matchAll(/\bframe:\s*(\d+)\s+pts:\s*\S+\s+pts_time:\s*([0-9.e+-]+)[^\n]*\n[^\n]*lavfi\.scene_score=([0-9.e+-]+)/gi);
  for(const [,index,time,score] of report){
    const n=Number(index),at=from+Number(time);
    if(n!==samples.length||!Number.isFinite(at)||!Number.isFinite(Number(score))||n&&at<samples[n-1].at)
      throw new Invalid('参考片的画面时间不连续，请换用时间戳完整的片段。');
    const pixels=stdout.subarray(n*frameBytes,(n+1)*frameBytes);
    samples.push({n,at,score:+score,pixels,change:n?pixelChange(samples[n-1].pixels,pixels):0});
  }
  if(!samples.length||samples.length*frameBytes!==stdout.length)
    throw new Invalid('没有读到完整的参考画面和时间，无法判断运动节奏。');
  return {from,seconds,samples,...referenceEvents(samples)};
}

export async function scanReferenceCuts(options){
  const {from,seconds,cuts,flashes}=await readReferenceMotion(options);
  return {from,seconds,cuts:cuts.slice(0,50),flashes:flashes.slice(0,24)};
}

// Reuse the analysis thumbnails instead of seeking and decoding the source
// again for each swatch. The YUV conversion is for approximate colors only.
export function sampleReferenceColors(sample,visit){
  const data=sample.pixels;
  const byte=v=>Math.max(0,Math.min(255,Math.round(v)));
  for(let y=0;y<scanHeight;y++)for(let x=0;x<scanWidth;x++){
    const offset=plane+(y>>1)*(scanWidth/2)+(x>>1);
    const l=1.164*(data[y*scanWidth+x]-16),u=data[offset]-128,v=data[offset+plane/4]-128;
    visit([byte(l+1.596*v),byte(l-.392*u-.813*v),byte(l+2.017*u)],
      x<2||y<2||x>=scanWidth-2||y>=scanHeight-2);
  }
}

// Estimate the dominant burst within one unbroken shot. The profile is
// timing guidance, never a claim about the identity or intent of an object.
export function referenceMotionProfile({samples,flashes=[],cuts=[]},start,end){
  const frames=samples.filter(f=>f.at>=start&&f.at<end);
  if(!frames.length)return {kind:'unknown'};
  const last=frames.length-1;
  const at=i=>frames[i].at;
  const points=[frames[0].n,frames[Math.floor(last/2)].n,frames[last].n];
  if(cuts.some(c=>c.at>start&&c.at<end))return {kind:'multiple',points};
  if(last<3)return {kind:'unknown',points};
  const changes=[];
  for(let i=1;i<=last;i++){
    const dt=at(i)-at(i-1);
    if(dt<=0||flashes.some(f=>at(i)>=f.at&&at(i)<=f.until))continue;
    changes.push({i,rate:frames[i].change/Math.max(dt,1/120)});
  }
  if(changes.length<3)return {kind:'unknown',points};
  const rates=changes.map(c=>c.rate).sort((a,b)=>a-b);
  const noise=rates[Math.floor(rates.length*.15)];
  const high=rates[rates.length-1];
  if(high<2.4)return {kind:'still',points};
  const floor=Math.min(high*.5,noise+.8);
  const active=changes.filter(c=>c.rate>=Math.max(2.4,floor,high*.12));
  if(active.length<2)return {kind:'brief',points:[frames[0].n,frames[active[0].i].n,frames[last].n]};
  // Keep secondary gestures visible to the author. A quiet gap between
  // actions must not be interpreted as part of one continuous pan.
  const runs=[];
  for(const change of active){
    if(!runs.length||at(change.i-1)-at(runs.at(-1).at(-1).i)>=.14)runs.push([]);
    runs.at(-1).push(change);
  }
  const gestures=runs.map(run=>{
    const first=run[0].i-1,stop=run.at(-1).i;
    const strength=run.reduce((sum,c)=>sum+frames[c.i].change,0);
    const middle=(at(first)+at(stop))/2;
    const peak=run.reduce((a,b)=>b.rate>a.rate||b.rate===a.rate&&
      Math.abs(at(b.i)-middle)<Math.abs(at(a.i)-middle)?b:a).i;
    const timing={onset:ms(at(first)),peak:ms((at(peak-1)+at(peak))/2),settle:ms(at(stop))};
    return {first,peak,stop,strength,timing};
  }).sort((a,b)=>b.strength-a.strength);
  const {first,peak,stop,timing}=gestures[0];
  const keyframes=[frames[first].n,frames[peak].n,frames[stop].n];
  if(gestures.length>1){
    const prominent=gestures.slice(0,4).sort((a,b)=>a.first-b.first);
    return {kind:'bursts',points:keyframes,moves:prominent.map(g=>g.timing)};
  }
  if(at(stop)-at(first)<.05)return {kind:'brief',points:keyframes,...timing};
  const around=frames.slice(first,stop+1);
  const before=around.findLast(f=>f.at<=at(peak)-.04)??frames[first];
  const after=around.find(f=>f.at>=at(peak)+.035)??frames[stop];
  const vector=patchMotion(before.pixels.subarray(0,plane),after.pixels.subarray(0,plane),scanWidth,scanHeight,true);
  const direction=vector?(Math.abs(vector.dx)>=Math.abs(vector.dy)?
    vector.dx>0?'right':'left':vector.dy>0?'down':'up'):null;
  return {kind:'motion',points:keyframes,...timing,
    ...(direction&&{direction,displacement:{from:ms(before.at),to:ms(after.at),center:vector.anchor.map(ms),
      dx:ms(vector.dx/scanWidth),dy:ms(vector.dy/scanHeight),support:vector.support,matched:vector.matched}}),
    hold:ms(Math.max(0,end-at(stop)))};
}

export function referenceSheetSelection(scan){
  const {samples,from,seconds,cuts}=scan;
  const zones=[from,...cuts.map(c=>c.at).filter(t=>t>from&&t<from+seconds),from+seconds];
  const rows=zones.slice(0,-1).map((start,i)=>({start,end:zones[i+1]}));
  const covered=rows.length<=6?rows:Array.from({length:6},(_,i)=>rows[Math.round(i*(rows.length-1)/5)]);
  const ticks=new Set(),motion=[];
  for(const {start,end} of covered){
    const frames=samples.filter(f=>f.at>=start&&f.at<end);
    if(!frames.length)continue;
    const {points=[],...profile}=referenceMotionProfile(scan,start,end);
    motion.push({start:ms(start),end:ms(end),...profile});
    // Bracket real edits, then fill the row with the most informative movement.
    const first=frames[0].n,last=frames.at(-1).n;
    const target=covered.length<=3?6:4;
    const row=new Set([first,last]);
    const flash=scan.flashes?.find(f=>f.at>=start&&f.until<end);
    if(flash){
      const n=frames.find(f=>f.at===flash.at)?.n;
      if(n>first)row.add(n-1);
      if(n!==undefined)row.add(n);
    }
    for(const move of profile.moves??[]){
      if(row.size>=target)break;
      const near=frames.find(f=>f.at>=move.peak);
      if(near)row.add(near.n);
    }
    if(points.length){
      const peak=points[1];
      for(const index of [peak,peak-1,points[2],points[0],peak+1]){
        if(row.size>=target)break;
        if(index>=first&&index<=last)row.add(index);
      }
    }
    for(const n of row)ticks.add(n);
  }
  const ordered=[...ticks].sort((a,b)=>a-b);
  return {ticks:ordered,motion,frames:ordered.map(n=>ms(samples[n].at)),segments:rows.slice(0,51)};
}

export async function referenceSheet({path,output,from=0,seconds=30,ffmpeg,ffprobe,signal}){
  const options={timeout:45_000,signal,maxBuffer:256*1024};
  const demuxer=/\.webm$/i.test(path)?'matroska':'mov';
  const {stdout}=await run(ffprobe,['-v','error','-protocol_whitelist','file','-f',demuxer,
    '-show_entries','format=duration','-of','json',path],options);
  const duration=Number(JSON.parse(stdout).format.duration);
  if(!Number.isFinite(duration)||duration-from<1||!Number.isFinite(seconds)||seconds<1||seconds>60)
    throw new Invalid('参考片须在指定位置后至少有 1 秒可取证画面。');
  const span=Math.min(seconds,duration-from);
  const scan=await readReferenceMotion({path,from,seconds:span,ffmpeg,signal});
  const {ticks,...selection}=referenceSheetSelection(scan);
  if(!ticks.length)throw new Invalid('指定区间没有可对照的画面。');
  const select=ticks.map(tick=>`eq(n,${tick})`).join('+');
  const columns=Math.min(4,ticks.length);
  await run(ffmpeg,['-y','-nostdin','-v','error','-protocol_whitelist','file','-f',demuxer,'-ss',String(from),'-i',path,
    '-map','0:v:0','-an','-vf',`select='${select}',scale=340:190:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=340:190:(ow-iw)/2:(oh-ih)/2,setsar=1,tile=${columns}x${Math.ceil(ticks.length/columns)}:nb_frames=${ticks.length}:margin=5:padding=4`,
    '-frames:v','1','-update','1','-q:v','3',output],options);
  return {duration,from,to:from+span,cuts:scan.cuts.slice(0,50),flashes:scan.flashes.slice(0,24),
    sourceFrames:scan.samples.length,...selection,columns};
}

// Take one fixed region across the whole action. Following the subject with
// the crop would make travel look like a stationary close-up.
export function actionRegion(subjects,phaseTimes){
  const points=phaseTimes.map((at,i)=>subjects.find(p=>p.check==='action'&&p.at===at&&p.stage===i));
  if(points.some(p=>!p?.boxes?.length||p.shotId!==points[0]?.shotId))return null;
  const boxes=subjects.filter(p=>p.check==='action'&&p.shotId===points[0].shotId&&p.at>=phaseTimes[0]&&p.at<=phaseTimes[2])
    .flatMap(p=>p.boxes??[]);
  if(!boxes.length||boxes.some(b=>!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)||b[2]<=0||b[3]<=0))return null;
  const left=Math.min(...boxes.map(b=>b[0])),right=Math.max(...boxes.map(b=>b[0]+b[2]));
  const top=Math.min(...boxes.map(b=>b[1])),bottom=Math.max(...boxes.map(b=>b[1]+b[3]));
  const span=Math.max(.22,1.48*(right-left),1.48*(bottom-top));
  if(span>.85)return null;
  const offset=mid=>Math.min(1-span,Math.max(0,mid-span/2));
  return [offset((left+right)/2),offset((top+bottom)/2),span,span].map(v=>+v.toFixed(5));
}

// Estimate displacement from moving, textured patches in the masked pixels.
// Inputs contain no author coordinates or expected direction. Keep ambiguous
// matches, exposure changes and repetitive detail out of the vote.
export function patchMotion(a,b,w,h,locate=false){
  if(a.length!==w*h||b.length!==a.length)return null;
  const votes=[];
  const offsets=[];
  for(let y=-4;y<=4;y+=2)for(let x=-4;x<=4;x+=2)offsets.push(y*w+x);
  for(let y=6;y<h-5;y+=7)for(let x=6;x<w-5;x+=7){
    const p=y*w+x;
    let lo=255,hi=0,still=0;
    for(const offset of offsets){
      const v=a[p+offset];lo=Math.min(v,lo);hi=Math.max(v,hi);
      still+=Math.abs(v-b[p+offset]);
    }
    if(hi-lo<45||still<offsets.length*17)continue;
    let best=Math.min(still*.6,offsets.length*14),match=null;
    function search(skip){
      for(let j=4;j<h-4;j++)for(let i=4;i<w-4;i++){
        if(skip&&Math.max(Math.abs(i-skip.x),Math.abs(j-skip.y))<=3)continue;
        const q=j*w+i;
        if(Math.abs(a[p]-b[q])>32)continue;
        let cost=0;
        for(let n=0;n<offsets.length&&cost<best;n++){
          const offset=offsets[n];cost+=Math.abs(a[p+offset]-b[q+offset]);
        }
        if(cost<best){
          if(skip)return false;
          best=cost;match={x:i,y:j};
        }
      }
      return true;
    }
    search(null);
    if(!match)continue;
    best=best*1.25+offsets.length*1.5;
    if(search(match))votes.push([match.x-x,match.y-y,x,y]);
  }
  let cluster=[];
  for(const [x,y] of votes){
    const near=votes.filter(([u,v])=>Math.hypot(u-x,v-y)<=2);
    if(near.length>cluster.length)cluster=near;
  }
  if(cluster.length<4||cluster.length<votes.length*.55)return null;
  const median=k=>cluster.map(v=>v[k]).sort((a,b)=>a-b)[Math.floor(cluster.length/2)];
  const dx=median(0),dy=median(1);
  if(Math.hypot(dx,dy)<2)return null;
  const vote={dx,dy,support:cluster.length,matched:votes.length};
  if(locate){
    const cx=median(2),cy=median(3);
    const score=p=>Math.hypot(p[2]-cx,p[3]-cy);
    const anchor=cluster.reduce((a,b)=>score(a)<=score(b)?a:b);
    vote.anchor=[(anchor[2]+dx/2)/w,(anchor[3]+dy/2)/h];
  }
  return vote;
}

// Locate a small, coherent displacement on a real matched patch. The
// magnifier must not follow the moving subject or exaggerate camera travel.
export function detailCrop(region,shift,aspect){
  if(!region||!shift?.anchor||!Number.isFinite(aspect)||aspect<=0||
    shift.support<6||shift.support<shift.matched*.65)return;
  const delta=Math.max(Math.abs(shift.dx),Math.abs(shift.dy));
  if(delta<4||delta>12)return;
  const [x,y,w,h]=region;
  const ratio=aspect*w/h/(16/9);
  const [u,v]=shift.anchor.map((p,i)=>(p-.5)/Math.min(1,i?1/ratio:ratio)+.5);
  if(!(u>=0&&u<=1&&v>=0&&v<=1))return;
  const span=Math.max(.24,delta/34);
  const offset=t=>Math.max(0,Math.min(1-span,t-span/2));
  return [x+offset(u)*w,y+offset(v)*h,w*span,h*span];
}

// When a surface is being uncovered there may be no texture to follow.
// Report the changing patch in screen coordinates, without naming an object.
export function revealBounds(a,b,w,h,threshold=35){
  if(a.length!==w*h||b.length!==a.length)return null;
  const visited=new Uint8Array(a.length),queue=new Int32Array(a.length);
  let best=null;
  for(let i=0;i<a.length;i++){
    if(visited[i]||Math.abs(b[i]-a[i])<threshold)continue;
    let left=w,right=0,top=h,bottom=0,n=1;
    const sign=Math.sign(b[i]-a[i]);
    visited[i]=1;queue[0]=i;
    for(let at=0;at<n;at++){
      const p=queue[at],x=p%w,y=Math.floor(p/w);
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(const next of [p-1,p+1,p-w,p+w]){
        if(next<0||next>=a.length||visited[next]||Math.abs(next%w-x)>1||sign*(b[next]-a[next])<threshold)continue;
        visited[next]=1;queue[n++]=next;
      }
    }
    if(n>=Math.max(16,a.length*.002)&&(!best||n>best.count))best={left,right,top,bottom,count:n,change:sign===1?'lighter':'darker'};
  }
  return best;
}

export async function stageSheet({images,output,ffmpeg,signal,region}){
  if(images.length!==3)throw new Invalid('动作审查需要依次提供前、中、后三张画面。');
  const fit='scale=448:252:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=448:252:(ow-iw)/2:(oh-ih)/2,setsar=1';
  const filters=[];
  for(let i=0;i<3;i++){
    if(!region){filters.push(`[${i}:v]${fit}[v${i}]`);continue;}
    const [x,y,w,h]=region;
    filters.push(`[${i}:v]split=2[wide${i}][part${i}]`,
      `[wide${i}]${fit}[v${i}]`,
      `[part${i}]crop=iw*${w}:ih*${h}:iw*${x}:ih*${y},${fit}[d${i}]`);
  }
  const cells=region?'[v0][v1][v2][d0][d1][d2]':'[v0][v1][v2]';
  filters.push(cells+'xstack=inputs='+(region?6:3)+':layout=0_0|454_0|908_0'+(region?'|0_266|454_266|908_266':'')+':fill=black,split=2[out][grid]',
    ' [grid]crop=1356:252:0:'+(region?266:0)+',scale=678:126,format=gray[gray]');
  const {stdout}=await run(ffmpeg,['-y','-nostdin','-v','error',...images.flatMap(path=>['-i',path]),
    '-filter_complex',filters.join(';'),'-map','[out]','-frames:v','1','-update','1','-q:v','2',output,
    '-map','[gray]','-frames:v','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],
    {timeout:25000,signal,maxBuffer:256*1024,encoding:'buffer'});
  const parts=[0,227,454].map(x=>{
    const frame=Buffer.alloc(224*126);
    for(let line=0;line<126;line++)stdout.copy(frame,line*224,line*678+x,line*678+x+224);
    return frame;
  });
  const shifts=[[0,1],[1,2],[0,2]].flatMap(([a,b])=>{
    const motion=patchMotion(parts[a],parts[b],224,126);
    return motion?[{from:a+1,to:b+1,...motion}]:[];
  });
  const areas=shifts.length?[]:[1,2].map(i=>revealBounds(parts[0],parts[i],224,126));
  const surface=region&&!shifts.length&&surfaceTrace(parts,224,126,areas[1]);
  return {columns:3,rows:region?2:1,...(shifts.length&&{shifts}),...(surface&&{surface}),
    ...(areas.length&&areas.some(Boolean)&&{areas})};
}

// Look for a second visible event near the main change. Remove the moving
// patch itself before measuring so a tiny trigger cannot hide its effect.
export function nearbyChange(scan,n,region,surface){
  if(!surface||scan.length!==(390*n-6)*216)return;
  const [x,y,w,h]=region;
  const [l,t,r,b]=surface.box;
  const cx=Math.round(384*(x+w*(l+r)/448)),cy=Math.round(216*(y+h*(t+b)/252));
  const u=Math.max(0,cx-96),v=Math.max(0,cy-70);
  const width=Math.min(384-u,192),height=Math.min(216-v,140);
  const tx=Math.ceil(w*(r-l+1)*384/448)+3,ty=Math.ceil(h*(b-t+1)*216/252)+3;
  const cropped=Array.from({length:n},(_,index)=>{
    const part=new Uint8Array(width*height);
    for(let j=0;j<height;j++)for(let i=0;i<width;i++){
      if(Math.abs(u+i-cx)>tx||Math.abs(v+j-cy)>ty)part[j*width+i]=scan[(v+j)*(390*n-6)+390*index+u+i];
    }
    return part;
  });
  const area=revealBounds(cropped[0],cropped.at(-1),width,height,18);
  if(!area||area.count>width*height*.28)return;
  const {left,right,top,bottom,change}=area;
  const amounts=cropped.map(frame=>{
    let count=0;
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      const p=j*width+i;
      if((change==='lighter'?1:-1)*(frame[p]-cropped[0][p])>=18)count++;
    }
    return count;
  });
  if(!amounts.slice(1,-1).some(value=>value>=area.count*.3))return;
  return {box:[u+left,v+top,u+right,v+bottom],change,amounts,
    dx:Math.round(u+(left+right)/2)-cx,dy:Math.round(v+(top+bottom)/2)-cy};
}

// The second reading sees intermediate states in a new strip. Sample up
// to nine positions for measurements, keeping exact start, beat and end.
export async function motionStrip({images,anchors,output,ffmpeg,signal,region,following=[],aspect,interleave=false}){
  const [a,m,b]=anchors;
  // On the second look show previously unseen phases on either side of
  // the central pose. Keep all three authored landmarks for attribution.
  const interior=(left,right)=>!interleave||right-left<4?[Math.round((left+right)/2)]:[left+1,right-1];
  const cells=[...new Set([a,...interior(a,m),m,...interior(m,b),b])];
  if(a!==0||b!==images.length-1||!(a<m&&m<b)||cells.length<4||images.length>9)return null;
  const [x,y,w,h]=region??[0,0,1,1];
  const span=Math.min(1,Math.max(.48,w*2.3));
  const ox=Math.max(0,Math.min(1-span,x+w/2-span/2));
  const oy=Math.max(0,Math.min(1-span,y+h/2-span/2));
  // One row per instant. Never put a later shot into the viewer's strip.
  // The separate full-clip measurement can still examine the handoff.
  const context=region&&span<.85?cells:[];
  const fit='scale=384:216:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=384:216:(ow-iw)/2:(oh-ih)/2,setsar=1';
  const filters=[],views=[],samples=[],scans=[];
  for(let i=0;i<images.length;i++){
    const visible=cells.includes(i);
    if(visible){
      const split=context.includes(i)?'split=3[around'+i+']':'split=2';
      const portrait=!region&&aspect<.95;
      const outputs=portrait?'[wide'+i+']split=2[left'+i+'][right'+i+'];[left'+i+']scale=216:384:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=216:384:(ow-iw)/2:(oh-ih)/2,setsar=1[w'+i+'];[right'+i+']'+fit+'[s'+i+']':
        '[wide'+i+']'+fit+',split=2[w'+i+'][s'+i+']';
      filters.push('['+i+':v]'+split+'[wide'+i+'][crop'+i+']',outputs);
      scans.push('[s'+i+']');
      views.push('[w'+i+']');
    }
    const source=visible?'[crop'+i+']':'['+i+':v]';
    const crop=source+'crop=iw*'+w+':ih*'+h+':iw*'+x+':ih*'+y+','+fit;
    if(visible&&region)filters.push(crop+',split=2[d'+i+'][raw'+i+']');
    else filters.push(crop+'[raw'+i+']');
    filters.push('[raw'+i+']scale=224:126,format=gray[r'+i+']');
    samples.push('[r'+i+']');
  }
  if(region)views.push(...cells.map(i=>'[d'+i+']'));
  for(const i of context){
    const src='[around'+i+']';
    filters.push(src+'crop=iw*'+span+':ih*'+span+':iw*'+ox+':ih*'+oy+','+fit+'[c'+i+']');
    views.push('[c'+i+']');
  }
  const scan=output+'.gray';
  filters.push(views.join('')+'xstack=inputs='+views.length+':layout='+
    views.map((_,i)=>region?Math.floor(i/cells.length)*394+'_'+(i%cells.length)*228:i*(aspect<.95?222:390)+'_0').join('|')+':fill=black,format=yuv444p[out]',
    scans.join('')+'xstack=inputs='+cells.length+':layout='+scans.map((_,i)=>i*390+'_0').join('|')+':fill=black,format=gray[scan]',
    samples.join('')+'vstack=inputs='+images.length+'[gray]');
  const {stdout}=await run(ffmpeg,['-y','-nostdin','-v','error','-filter_complex_threads','2',...images.flatMap(path=>['-i',path]),
    '-filter_complex',filters.join(';'),'-map','[out]','-frames:v','1','-update','1','-q:v','2',output,
    '-map','[scan]','-frames:v','1','-pix_fmt','gray','-f','rawvideo',scan,
    '-map','[gray]','-frames:v','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],
    {timeout:25000,signal,maxBuffer:512*1024,encoding:'buffer'});
  const size=224*126;
  if(stdout.length!==images.length*size)return null;
  const parts=images.map((_,i)=>stdout.subarray(i*size,(i+1)*size));
  const shifts=[[0,1],[1,2],[0,2]].flatMap(([from,to])=>{
    const delta=patchMotion(parts[anchors[from]],parts[anchors[to]],224,126,from===0&&to===2);
    return delta?[{from:from+1,to:to+1,...delta}]:[];
  });
  const areas=[m,b].map(i=>revealBounds(parts[0],parts[i],224,126));
  const surface=region&&surfaceTrace(parts,224,126,areas[1]);
  const effect=region&&nearbyChange(await readFile(scan),cells.length,region,surface);
  const detail=!context.length&&detailCrop(region,shifts.find(s=>s.from===1&&s.to===3),aspect);
  if(detail){
    const [l,t,cw,ch]=detail;
    const temp=output+'.detail.jpg';
    const graph=cells.map((_,i)=>'['+(i+1)+':v]crop=iw*'+cw+':ih*'+ch+':iw*'+l+':ih*'+t+','+fit+'[f'+i+']');
    graph.push(cells.map((_,i)=>'[f'+i+']').join('')+'xstack=inputs='+cells.length+':layout='+
      cells.map((_,i)=>'0_'+i*228).join('|')+':fill=black[r]','[0:v][r]xstack=inputs=2:layout=0_0|788_0:fill=black');
    await run(ffmpeg,['-nostdin','-v','error','-filter_complex_threads','2','-i',output,...cells.flatMap(i=>['-i',images[i]]),
      '-filter_complex',graph.join(';'),'-frames:v','1','-update','1','-q:v','2',temp],{timeout:25000,signal});
    await rename(temp,output);
  }
  const surround=region&&{following,order:'rows',context:!!context.length,...(detail&&{detail}),...(effect&&{effect})};
  return {columns:detail?3:region?views.length/cells.length:cells.length,rows:region?cells.length:1,cells,surround,...(shifts.length&&{shifts}),
    ...(surface&&{surface}),...(areas.some(Boolean)&&{areas})};
}

export async function evidenceSheet({images,output,ffmpeg,signal}){
  const columns=Math.min(3,images.length);
  const rows=Math.ceil(images.length/columns);
  const filters=images.map((_,i)=>
    `[${i}:v]scale=300:168:force_original_aspect_ratio=decrease,pad=300:168:(ow-iw)/2:(oh-ih)/2,setsar=1[v${i}]`);
  const labels=images.map((_,i)=>`[v${i}]`).join('');
  const positions=images.map((_,i)=>`${i%columns*306}_${Math.floor(i/columns)*174}`).join('|');
  filters.push(images.length===1?'[v0]null[out]':`${labels}xstack=inputs=${images.length}:layout=${positions}:fill=black[out]`);
  await run(ffmpeg,['-y','-nostdin','-v','error',...images.flatMap(path=>['-i',path]),
    '-filter_complex',filters.join(';'),'-map','[out]','-frames:v','1','-update','1','-q:v','3',output],
    {timeout:25000,signal,maxBuffer:256*1024});
  return {columns,rows};
}
