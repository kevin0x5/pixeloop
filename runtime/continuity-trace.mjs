import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,rename,rm} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {shaFile} from './render.mjs';

const run=promisify(execFile);
const width=320,height=180,size=width*height;
const round=x=>Math.round(x*1000)/1000;
const colourAt=(frame,index)=>[frame[3*index],frame[3*index+1],frame[3*index+2]];
const distance=(a,b)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]),Math.abs(a[2]-b[2]));

// Check for a moving edge that comes level with an independent edge
// outside the crop. Match both sides of the boundary, before and after.
export function alignedEdges(first,last,region,axis,delta){
  if(!Number.isInteger(delta)||Math.abs(delta)<3||first.length!==size*3||last.length!==size*3)return;
  const vertical=axis==='y',extent=vertical?height:width,span=vertical?width:height;
  const [u,v,w,h]=vertical?region:[region[1],region[0],region[3],region[2]];
  const step=vertical?width:1,across=vertical?1:width;
  const local=[],fixed=[];
  const rows=Array.from({length:extent},()=>[]);
  for(let i=2;i<span-2;i++){
    const moving=i>=u*span&&i<=(u+w)*span;
    const offset=moving?delta:0;
    for(let j=Math.max(4,Math.ceil(v*extent));j<=Math.min(extent-5,(v+h)*extent);j++){
      if(j-offset<4||j-offset>extent-5)continue;
      const k=i*across+j*step;
      const a=colourAt(last,k-step*2),b=colourAt(last,k+step);
      if(distance(a,b)<60)continue;
      const origin=k-offset*step;
      const prevA=colourAt(first,origin-2*step),prevB=colourAt(first,origin+step);
      if(distance(prevA,prevB)<60||distance(a,prevA)>40||distance(b,prevB)>40)continue;
      const compare=k-Math.sign(offset)*step;
      if(moving&&distance(colourAt(first,compare),colourAt(last,compare))<40)continue;
      const candidate={i,j,a,b,moving};
      (moving?local:fixed).push(candidate);
      rows[j].push(candidate);
    }
  }
  if(local.length<12||fixed.length<12||local.length+fixed.length>4500)return;
  let best,support;
  for(const p of local){
    const near=new Set(),far=new Set();
    for(let j=p.j-1;j<=p.j+1;j++)for(const q of rows[j]){
      if(distance(p.a,q.a)<35&&distance(p.b,q.b)<35)(q.moving?near:far).add(q.i);
    }
    if(Math.min(near.size,far.size)<Math.max(12,span*.06))continue;
    if(!best||near.size*far.size>best.near*best.far){
      best={axis,extent,near:near.size,far:far.size,before:p.j-delta,after:p.j,tolerance:1};
      support={near:[...near],far:[...far],a:p.a,b:p.b};
    }
  }
  if(!best)return;
  // Keep samples on the observed boundaries, not in empty space between
  // disconnected segments of the same colour.
  function anchor(set){
    let longest=0,center,prev=-2,length=0;
    for(const i of set.sort((a,b)=>a-b)){
      length=prev===i-1?length+1:1;
      if(length>longest){longest=length;center=i-Math.floor(length/2);}
      prev=i;
    }
    if(longest>=8)return center;
  }
  const centers=[anchor(support.near),anchor(support.far)];
  if(centers.some(i=>i==null))return;
  return {...best,centers,support};
}

// Validate intervening frames independently of the endpoint match.
// Reject discontinuities and simultaneous camera movement. The strip
// exposes both patches at the same scale without painting on the image.
export function edgeTravel(frames,edges,trajectory){
  if(!edges?.support||frames.length<5)return;
  const {axis,extent,before,after,support:{near,far,a,b}}=edges;
  const step=axis==='y'?width:1,across=axis==='y'?1:width;
  function level(frame,indices){
    const samples=[];
    for(const i of indices){
      let best=-1,at;
      for(let j=Math.max(3,Math.min(before,after)-3);j<=Math.min(extent-3,Math.max(before,after)+3);j++){
        const k=i*across+j*step;
        if(distance(a,colourAt(frame,k-2*step))>42||distance(b,colourAt(frame,k+step))>42)continue;
        const contrast=distance(colourAt(frame,k-step),colourAt(frame,k));
        if(contrast>best){best=contrast;at=j;}
      }
      if(best>=28)samples.push(at);
    }
    if(samples.length<indices.length*.55)return;
    const median=samples.sort((a,b)=>a-b)[Math.floor(samples.length/2)];
    if(samples.filter(n=>Math.abs(n-median)<=1).length>=indices.length*.5)return median;
  }
  const path=frames.map(f=>[level(f,near),level(f,far)]);
  if(path.some(pair=>pair.includes(undefined)))return;
  const [start,ref]=path[0],[end]=path.at(-1),direction=Math.sign(after-before);
  if(Math.abs(start-before)>2||Math.abs(end-after)>2||(end-start)*direction<3)return;
  let peak=start*direction;
  for(const [i,[hit,fixed]] of path.entries()){
    if(Math.abs(fixed-ref)>1||peak-hit*direction>1||i&&Math.abs(hit-path[i-1][0])>Math.ceil(Math.abs(end-start)*.5))return;
    peak=Math.max(peak,hit*direction);
  }
  const held=path.length-1-path.findLastIndex(([hit,fixed])=>Math.abs(hit-fixed)>1);
  if(held<2||!path.some(([n])=>(n-start)*direction>0&&(end-n)*direction>0))return;
  if(trajectory)trajectory.push(...path.map(([n])=>n));
  const {support,...bounds}=edges;
  return {...bounds,before:start,after:end,held,
    levels:[0,.25,.5,.75,1].map(t=>path[Math.round(t*(path.length-1))])};
}

// A colour component is a landmark, never an identification. Require a
// unique neighbourhood match on every frame, including the handoff.
function components(data){
  const mask=new Uint8Array(size);
  for(let i=0;i<size;i++){
    const r=data[3*i],g=data[3*i+1],b=data[3*i+2];
    const max=Math.max(r,g,b),delta=max-Math.min(r,g,b);
    if(delta<48||max<75)continue;
    const hue=max===r?(g-b)/delta:max===g?2+(b-r)/delta:4+(r-g)/delta;
    mask[i]=1+Math.floor((hue+6)*2)%12;
  }
  const out=[],queue=new Int32Array(size);
  for(let i=0;i<size;i++){
    const colour=mask[i];
    if(!colour)continue;
    let x=0,y=0,n=1;
    mask[i]=0;
    queue[0]=i;
    for(let j=0;j<n;j++){
      const p=queue[j],px=p%width;
      x+=px;y+=Math.floor(p/width);
      for(const next of [p-1,p+1,p-width,p+width]){
        if(mask[next]!==colour||Math.abs(next%width-px)>1)continue;
        mask[next]=0;queue[n++]=next;
      }
    }
    if(n>size*.00085&&n<size*.18)out.push({x:x/n,y:y/n,n,colour});
  }
  return out;
}

export function componentTracks(frames){
  if(frames.length<4||frames.some(f=>f.length!==size*3))return;
  let tracks=components(frames[0]).map(p=>[p]);
  for(const frame of frames.slice(1)){
    const points=components(frame);
    const matches=tracks.map(path=>{
      const p=path.at(-1);
      const near=points.filter(b=>b.colour===p.colour&&Math.hypot(b.x-p.x,b.y-p.y)<=12&&
        Math.abs(Math.log(b.n/p.n))<.48&&Math.abs(Math.log(b.n/path[0].n))<.55);
      return near.length===1?near[0]:null;
    });
    tracks=tracks.filter((path,i)=>{
      const hit=matches[i];
      if(!hit||matches.indexOf(hit)!==matches.lastIndexOf(hit))return false;
      path.push(hit);return true;
    });
    if(!tracks.length)return;
  }
  return tracks;
}

export function traceLandmarks(frames,at){
  const tracks=componentTracks(frames);
  if(!tracks?.length)return;
  const distance=path=>Math.hypot(path[0].x-path.at(-1).x,path[0].y-path.at(-1).y);
  const score=path=>distance(path)*Math.sqrt(path[0].n);
  const moving=tracks.filter(path=>distance(path)>=6).sort((a,b)=>score(b)-score(a));
  const path=moving[0];
  if(!path)return;
  const fixed=tracks.filter(line=>line.every(p=>Math.hypot(p.x-line[0].x,p.y-line[0].y)<2.5));
  const pick=p=>[round(p.x/width),round(p.y/height)];
  const points=[0,at,...[.25,.5,.75,1].map(v=>Math.round(at+(path.length-1-at)*v))].map(i=>pick(path[i]));
  return {fixed:fixed.length,points,path:path.map(pick),colour:path[0].colour,area:round(path[0].n/size),count:path.length};
}

function gray(data,i){
  return .299*data[3*i]+.587*data[3*i+1]+.114*data[3*i+2];
}

// Test the change inside the masked viewer's coordinates against the actual
// composited clip. Returning to the start, flashing, or changing only in the
// next shot must never be counted as a sustained result.
export function persistence(frames,box,sign){
  const [left,top,right,bottom]=box;
  const pixels=[];
  for(let y=Math.max(0,Math.floor(top*height));y<Math.min(height,Math.ceil(bottom*height));y++)
    for(let x=Math.max(0,Math.floor(left*width));x<Math.min(width,Math.ceil(right*width));x++){
      const i=y*width+x,a=gray(frames[0],i),b=gray(frames.at(-1),i);
      if((b-a)*sign>=18)pixels.push({i,a,b});
    }
  if(pixels.length<12)return;
  const counts=frames.map(data=>pixels.reduce((n,{i,a,b})=>n+Number((gray(data,i)-a)/(b-a)>=.5),0));
  const ratio=counts.map(n=>n/pixels.length);
  const start=ratio.findIndex(n=>n>.2);
  const stable=frames.length-1-ratio.findLastIndex(n=>n<.75);
  const settled=frames.length-1-ratio.findLastIndex(n=>n<.95);
  let peak=0,retrace=0;
  for(const value of ratio){peak=Math.max(peak,value);retrace=Math.max(retrace,peak-value);}
  return {pixels:pixels.length,start,stable,settled,retrace:round(retrace),box:box.map(round),
    sampled:[0,.25,.5,.75,1].map(f=>round(ratio[Math.round(f*(ratio.length-1))]))};
}

function changedShape(frames,box,sign){
  const [l,t,r,b]=box,values=[];
  for(let y=Math.floor(t*height);y<Math.ceil(b*height);y++)for(let x=Math.floor(l*width);x<Math.ceil(r*width);x++){
    const i=y*width+x;
    if(sign*(gray(frames.at(-1),i)-gray(frames[0],i))>=18)values.push({x,y,rgb:colourAt(frames.at(-1),i)});
  }
  if(values.length<12)return;
  const mean=fn=>values.reduce((sum,v)=>sum+fn(v),0)/values.length;
  const x=mean(p=>p.x),y=mean(p=>p.y);
  const slope=mean(p=>(p.x-x)*(p.y-y))/Math.sqrt(mean(p=>(p.x-x)**2)*mean(p=>(p.y-y)**2));
  return {colour:[0,1,2].map(i=>Math.round(mean(p=>p.rgb[i]))),
    ...(Math.abs(slope)>.68&&{orientation:slope<0?'右上至左下':'左上至右下'})};
}

export async function decodeMotion({clip,ffmpeg,signal}){
  const {checks}=clip;
  if(!checks?.decode||!Number.isInteger(checks.frames)||checks.frames>300||checks.frames<5)return;
  const {stdout}=await run(ffmpeg,['-nostdin','-v','error','-i',clip.path,'-an','-vf','scale='+width+':'+height,
    '-frames:v',String(checks.frames),'-pix_fmt','rgb24','-f','rawvideo','pipe:1'],
    {signal,encoding:'buffer',timeout:35000,maxBuffer:checks.frames*size*3+1024});
  if(stdout.length!==checks.frames*size*3)return;
  return Array.from({length:checks.frames},(_,i)=>stdout.subarray(i*size*3,(i+1)*size*3));
}

// Preserve every frame and its order around a visual handoff. Sparse stills
// cannot rule out a flash or a dropped transition between two sample times.
export async function handoffSheet({clip,question:q,ffmpeg,signal}){
  const {fps,frames:n,width:w,height:h}=clip.checks??{};
  const first=Math.round(q.from*fps),cut=Math.round(q.at*fps)-first;
  if(!Number.isFinite(fps)||fps<=0||n>60||n!==Math.round(q.to*fps)-first||cut<3||n-cut<3||!(w>0&&h>0))return;
  const frames=await decodeMotion({clip,ffmpeg,signal});
  if(!frames?.length)return;
  // Dark or bright blanks and a sudden one-frame excursion require playback.
  for(let i=0;i<n;i++){
    const pixel=frames[i];
    let low=255,high=0,arrive=0,leave=0,net=0;
    for(let j=0;j<pixel.length;j+=12){
      const value=gray(pixel,j/3);
      low=Math.min(low,value);high=Math.max(high,value);
      if(i>0&&i+1<n){
        const a=gray(frames[i-1],j/3),b=gray(frames[i+1],j/3);
        arrive+=Math.abs(a-value);leave+=Math.abs(b-value);net+=Math.abs(b-a);
      }
    }
    const samples=pixel.length/12;
    if(high-low<12||Math.min(arrive,leave)>Math.max(12*samples,4*net))return;
  }
  const columns=Math.ceil(Math.sqrt(n*h/w)),rows=Math.ceil(n/columns);
  const ratio=Math.min(1,1920/(columns*w),1920/(rows*h),288/Math.max(w,h));
  const tw=Math.floor(w*ratio/2)*2,th=Math.floor(h*ratio/2)*2;
  if(Math.min(tw,th)<96)return;
  const dir=dirname(clip.path),tmp=await mkdtemp(join(dir,'handoff-'));
  try{
    const path=join(tmp,'grid.jpg');
    const graph='scale='+tw+':'+th+',tile='+columns+'x'+rows+':nb_frames='+n+':padding=4';
    await run(ffmpeg,['-nostdin','-v','error','-i',clip.path,'-an','-vf',graph,
      '-frames:v','1','-update','1','-q:v','2',path],{signal,timeout:30000});
    const digest=await shaFile(path),imagePath=join(dir,'handoff-'+digest+'.jpg');
    await rename(path,imagePath);
    return {imagePath,columns,frames:frames.map((_,i)=>(first+i)/fps),sequence:{fps,count:n,digest}};
  }finally{await rm(tmp,{recursive:true,force:true});}
}

export async function readContinuity({clip,question:q,fps,ffmpeg,signal}){
  const {checks}=clip;
  if(!checks?.decode||Math.abs(checks.width/checks.height-width/height)>.01)return;
  const at=Math.round((q.phaseTimes[2]-q.from)*fps);
  if(at<3||at>=checks.frames-1)return;
  const frames=await decodeMotion({clip,ffmpeg,signal});
  if(!frames)return;
  const {surface,region,surround}=q.proof;
  const scope=frames.slice(0,at+1);
  if(!surface){
    const net=q.proof.shifts?.find(s=>s.from===1&&s.to===3);
    if(!net||net.support<6||net.support<net.matched*.65)return;
    const axis=Math.abs(net.dx)>2*Math.abs(net.dy)?'x':Math.abs(net.dy)>2*Math.abs(net.dx)?'y':null;
    if(!axis)return;
    const delta=Math.round(axis==='x'?net.dx*width*region[2]/224:net.dy*height*region[3]/126);
    const endpoints=alignedEdges(scope[0],scope.at(-1),region,axis,delta);
    if(!endpoints)return;
    const edges=edgeTravel(scope,endpoints);
    if(!edges)return {conflict:true,frames:frames.length,fps,digest:await shaFile(clip.path)};
    return {digest:await shaFile(clip.path),frames:frames.length,fps,at,edges};
  }
  const box=surface.box.map((v,i)=>region[i%2]+region[2+i%2]*(v+Number(i>=2))/(i%2?126:224));
  const change=persistence(scope,box,surface.change==='lighter'?1:-1);
  if(!change)return;
  if(change.retrace>.25||change.stable<Math.max(2,Math.ceil(.09*fps))||change.start>=at-1)
    return {conflict:true,change,frames:frames.length,fps,digest:await shaFile(clip.path)};
  const effect=surround.effect;
  const nearby=effect&&persistence(scope,effect.box.map((v,i)=>(v+Number(i>=2))/(i%2?216:384)),effect.change==='lighter'?1:-1);
  if(nearby)nearby.shape=changedShape(scope,nearby.box,effect.change==='lighter'?1:-1);
  const landmark=traceLandmarks(frames,at);
  if(!landmark?.fixed||!landmark.points.slice(2).some(([x,y])=>Math.hypot(x-landmark.points[1][0],y-landmark.points[1][1])>.025))return;
  return {digest:await shaFile(clip.path),frames:frames.length,fps,at,change,nearby,landmark};
}

export function movementProof(trace){
  if(trace.edges){
    const {axis,extent,near,far,before,after,centers,held,levels}=trace.edges;
    if(centers&&levels)return '成片缩至 320×180，以左上为原点，每帧在局部和固定参照两处独立测量同一配色的交界。'+
      '下排每组左侧为局部、右侧为参照，取样中心分别在 '+(axis==='y'?'x':'y')+'='+centers.join('、')+'。'+
      '动作内五个等分取样点的['+(axis==='y'?'局部高度 y,参照高度 y':'局部横坐标 x,参照横坐标 x')+']为 '+JSON.stringify(levels)+
      '，最后连续 '+held+' 帧两处相差不超过 1 像素。判断这两处属于什么，不能把附近另一处轮廓或标签当成参照。';
    return '成片中，按局部位移追踪同色交界，沿'+(axis==='y'?'从上向下':'从左向右')+'的 '+extent+' 像素轴，局部 '+near+
      ' 条扫描线上交界从 '+before+' 移至 '+after+'，局部外另有 '+far+' 条同色交界在起止帧都位于 '+after+
      ' 附近。最后两帧两处交界对齐，误差约 1 像素。仅代表边界，请看全景确认属于什么。';
  }
  const {landmark,change,nearby,frames,fps,at}=trace;
  const {points}=landmark;
  const [x,y]=points[1],[endX,endY]=points.at(-1);
  const [l,t,r,b]=change.box;
  const trail=landmark.path?.slice(at)??[];
  const crossedX=trail.length===frames-at&&Math.min(x,endX)<l&&Math.max(x,endX)>r&&trail.every(p=>p[1]>=t&&p[1]<=b);
  const crossedY=trail.length===frames-at&&Math.min(y,endY)<t&&Math.max(y,endY)>b&&trail.every(p=>p[0]>=l&&p[0]<=r);
  const evidence=['连续解码 '+frames+' 帧，'+fps+' fps。左上为原点，右下为 (1,1)。以 '+landmark.fixed+' 块稳定色块排除整体移动。',
    '动作内到第 '+at+' 帧，主要变化区 '+JSON.stringify(change.box)+'，末尾保持 '+change.stable+' 帧。'];
  if(nearby)evidence.push('旁边 '+JSON.stringify(nearby.box)+' 区域在第 '+nearby.start+' 帧已出现变化，在本段末尾保持 '+nearby.stable+' 帧。');
  if(nearby?.shape)evidence.push('邻近新增区域的平均 RGB 为 '+nearby.shape.colour.join('/')+
    (nearby.shape.orientation?'，呈'+nearby.shape.orientation+'走向。':'。'));
  evidence.push('另一色块每帧持续匹配，起始、动作末及之后四等分的坐标为 '+JSON.stringify(points)+'。');
  if(crossedX||crossedY)evidence.push('该色块随后沿'+(crossedX?'水平':'竖直')+'方向从变化区的一侧完整通过到另一侧。');
  else evidence.push('随后净位移 dx='+round(endX-x)+'，dy='+round(endY-y)+'。');
  return evidence.join('');
}

// The judge also sees the finished composite, including anything covering
// the tracked action. No simulated playback receipt is issued.
export async function continuitySheet({clip,trace,question:q,ffmpeg,signal}){
  const {frames,fps,at,change,nearby}=trace;
  const ids=trace.edges?[0,.25,.5,.75,1].map(t=>Math.round(t*at)):
    [0,Math.floor(at/2),at,Math.round(at+(frames-1-at)*.7),frames-1];
  if(new Set(ids).size<5)return;
  const [x1,y1,x2,y2]=change?.box??[0,0,1,1],[a,b,c,d]=nearby?.box??[x1,y1,x2,y2];
  const left=Math.min(a,x1),right=Math.max(c,x2),top=Math.min(b,y1),bottom=Math.max(d,y2);
  const span=Math.min(1,Math.max(.22,1.35*(right-left),1.35*(bottom-top)));
  const start=t=>Math.min(1-span,Math.max(0,t-span/2));
  const crop='crop=iw*'+span+':ih*'+span+':iw*'+start((left+right)/2)+':ih*'+start((top+bottom)/2);
  const tile='scale=384:216,tile=5x1:padding=6';
  let detail='[r]'+crop+','+tile+'[b]';
  if(trace.edges){
    const {axis,centers,before,after}=trace.edges;
    const side=Math.min(90,Math.max(40,Math.abs(after-before)*3));
    const offset=(p,limit)=>Math.min(limit-side,Math.max(0,Math.round(p-side/2)));
    const panels=centers.map((p,index)=>{
      const [x,y]=axis==='y'?[p,after]:[after,p];
      return '[p'+index+']crop=iw*'+side+'/320:ih*'+side+'/180:iw*'+offset(x,width)+'/320:ih*'+offset(y,height)+'/180,'+
        'scale=190:190,setsar=1,pad=192:192:'+(index?2:0)+':1:color=black[u'+index+']';
    });
    detail='[r]split=2[p0][p1];'+panels.join(';')+';[u0][u1]hstack=inputs=2,tile=5x1:padding=6[b]';
  }
  const graph='select='+ids.map(i=>'eq(n\\,'+i+')').join('+')+',split=2[l][r];[l]'+tile+'[a];'+detail+';[a][b]vstack=inputs=2';
  const dir=dirname(clip.path),temp=await mkdtemp(join(dir,'continuity-'));
  try{
    const path=join(temp,'view.jpg');
    await run(ffmpeg,['-nostdin','-v','error','-i',clip.path,'-an','-filter_complex',graph,
      '-frames:v','1','-update','1','-q:v','2',path],{signal,timeout:30000});
    const digest=await shaFile(path),imagePath=join(dir,'flow-'+digest+'.jpg');
    await rename(path,imagePath);
    return {digest,imagePath,columns:5,frames:ids.map(i=>q.from+i/fps)};
  }finally{await rm(temp,{recursive:true,force:true});}
}

export async function framingSheet(backend,evidence,rows,signal){
  const photos=[];
  for(const row of rows){
    const picture=await backend.actionReviewSheet(evidence,row.phaseTimes,signal);
    if(!picture||picture.columns!==3||picture.frames.length!==3)return;
    photos.push(picture);
  }
  const dir=dirname(photos[0].imagePath),temp=await mkdtemp(join(dir,'framing-'));
  try{
    const path=join(temp,'view.jpg');
    const details=photos.every(p=>p.proof?.region&&p.proof?.legibleContext);
    const graph=photos.map((_,i)=>'['+i+':v]crop=iw:'+(details?518:252)+':0:0,pad=iw:ih+20:0:0[r'+i+']').join(';')+';[r0][r1][r2]vstack=inputs=3';
    await run(backend.ffmpeg,['-nostdin','-v','error',...photos.flatMap(p=>['-i',p.imagePath]),'-filter_complex',graph,
      '-frames:v','1','-update','1','-q:v','2',path],{signal,timeout:30000});
    const digest=await shaFile(path),imagePath=join(dir,'framing-'+digest+'.jpg');
    await rename(path,imagePath);
    return {digest,imagePath,columns:3,details,frames:photos.flatMap(p=>p.frames)};
  }finally{await rm(temp,{recursive:true,force:true});}
}
// Object recognition is deliberately separated from motion inference.
// Each strip contains one masked overview and fixed, unlabelled patches
// sampled from that same frame. All crops are derived from measurements.
export async function identitySheet(items,ffmpeg,signal){
  const dir=dirname(items[0].sheet.imagePath),temp=await mkdtemp(join(dir,'identity-'));
  try{
    const lines=[],frames=[];
    for(const [k,{sheet,measure:m}] of items.entries()){
      const last=m.kind==='front'||m.kind==='aperture'&&m.travel==='apart';
      const id=last?2:0;
      frames.push(sheet.frames[id]);
      const center=([x,y,r,b])=>[(x+r)/2,(y+b)/2];
      const boundary=(level,col)=>m.axis==='y'?[col/320,level/180]:[level/320,col/180];
      let targets;
      if(m.kind==='alignment'){
        const e=m.edges;
        const pos=boundary(e.before,e.centers[0]);
        targets=[pos,boundary(e.after,e.centers[1]),m.actors[0]?.start??pos];
      }else if(m.kind==='parallel'){
        const a=m.actor.start;
        targets=[a,boundary(m.line.before,m.axis==='y'?a[0]*320:a[1]*180),m.actor.start];
      }else if(m.kind==='front')targets=[center(m.box),center(m.effect.box),center(m.effect.box)];
      else targets=[center(m.box),m.actor.atResult??m.actor.start,m.actor.atResult??m.actor.start];
      const source=id*454;
      lines.push('['+k+':v]crop=448:252:'+source+':0,split=4[w'+k+'][a'+k+'][b'+k+'][c'+k+']');
      for(const [j,[x,y]] of targets.entries()){
        const ratio=m.aspect/(448/252),fit=[Math.min(1,ratio),Math.min(1,1/ratio)];
        const side=Math.max(32,Math.round([94,76,154][j]*Math.sqrt(fit[0]*fit[1])));
        const bound=(v,n)=>Math.round(Math.min(n-side,Math.max(0,n*(.5+(v-.5)*fit[n===448?0:1])-side/2)));
        lines.push('['+'abc'[j]+k+']crop='+side+':'+side+':'+bound(x,448)+':'+bound(y,252)+',scale=252:252,setsar=1[d'+k+j+']');
      }
      lines.push('[w'+k+'][d'+k+'0][d'+k+'1][d'+k+'2]xstack=inputs=4:layout=0_0|456_0|716_0|976_0:fill=black,pad=iw:ih+14:0:0[r'+k+']');
    }
    if(items.length>1)lines.push(items.map((_,i)=>'[r'+i+']').join('')+'vstack=inputs='+items.length+'[out]');
    const path=join(temp,'view.jpg');
    await run(ffmpeg,['-nostdin','-v','error',...items.flatMap(s=>['-i',s.sheet.imagePath]),'-filter_complex',lines.join(';'),
      '-map',items.length>1?'[out]':'[r0]','-frames:v','1','-update','1','-q:v','2',path],{signal,timeout:30000});
    const digest=await shaFile(path),imagePath=join(dir,'positions-'+digest+'.jpg');
    await rename(path,imagePath);
    return {digest,imagePath,columns:4,frames};
  }finally{await rm(temp,{recursive:true,force:true});}
}
// A requested fixed view can be evaluated in the unzoomed, masked overview.
// Require persistent textured reference points, significant change in every
// step and spatially distinct regions of change, including the middle shot.
export function fixedFraming(frames,regions){
  if(frames.length!==9||frames.some(f=>f.length!==size*3)||regions.length!==3)return;
  const stableTiles=new Set();
  let stable=0,edges=0;
  const diff=(a,b,k)=>Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]));
  for(let i=0;i<size;i++){
    const k=3*i,x=i%width,y=Math.floor(i/width);
    if(frames.some(f=>diff(f,frames[0],k)>20))continue;
    stable++;
    if(!x||!y||Math.max(Math.abs(gray(frames[0],i)-gray(frames[0],i-1)),
      Math.abs(gray(frames[0],i)-gray(frames[0],i-width)))<42)continue;
    edges++;
    stableTiles.add(Math.floor(x/80)+4*Math.floor(y/60));
  }
  if(stable<size*.78||edges<80||stableTiles.size<4)return;
  const areas=[],changes=[];
  for(let row=0;row<3;row++){
    if(regions[row]?.length!==4)return;
    const [x,y,w,h]=regions[row],a=frames[row*3],m=frames[row*3+1],b=frames[row*3+2];
    if(![x,y,w,h].every(v=>v>=0&&v<=1)||x+w>1.00001||y+h>1.00001)return;
    const area=new Set();
    let first=0,last=0,sx=0,sy=0,contrast=0;
    for(let j=Math.ceil(y*height);j<(y+h)*height;j++)for(let u=Math.ceil(x*width);u<(x+w)*width;u++){
      const i=j*width+u;
      if(diff(a,m,3*i)>48)first++;
      if(diff(m,b,3*i)>48)last++;
      const d=diff(a,b,3*i);
      if(d>48){area.add(i);sx+=u;sy+=j;contrast+=d;}
    }
    if(area.size<Math.max(56,size*w*h*.01)||Math.min(first,last)<16||contrast/area.size<65)return;
    const center=[round(sx/area.size/width),round(sy/area.size/height)];
    if(areas.some((prev,k)=>{
      const common=[...area].filter(i=>prev.has(i)).length;
      const union=area.size+prev.size-common;
      return common/union>.2||common>Math.min(prev.size,area.size)*.5||
        Math.hypot(changes[k].center[0]-center[0],changes[k].center[1]-center[1])<.085;
    }))return;
    areas.push(area);
    changes.push({center,first,last,changed:area.size,contrast:Math.round(contrast/area.size)});
  }
  return {stable:round(stable/size),edges,tiles:stableTiles.size,changes};
}

export async function readFixedFraming({picture,rows,brief,backend,signal}){
  if(!picture.details||!rows.some(r=>r.method==='spatial')||
     !/(?:镜头|机位|视角|构图)(?:保持)?固定|固定(?:镜头|机位|视角|构图)|\b(?:locked.off|fixed camera|static camera)\b/i.test(brief)||
     /(?:不要|不应|禁止|避免|取消|拒绝|不使用|不用|非|无需).{0,8}固定|\b(?:not|no|avoid)\b.{0,18}(?:locked.off|fixed camera|static camera)/i.test(brief))return;
  const aspect=rows.find(r=>r.method==='spatial')?.recheck?.spatial?.measure?.aspect;
  if(!(aspect>0))return;
  const ratio=aspect/(448/252),cw=2*Math.round(224*Math.min(1,ratio)),ch=2*Math.round(126*Math.min(1,1/ratio));
  const graph=Array.from({length:9},(_,k)=>
    '[s'+k+']crop='+cw+':'+ch+':'+(454*(k%3)+(448-cw)/2)+':'+(538*Math.floor(k/3)+(252-ch)/2)+',scale=320:180[o'+k+']');
  const stream=prefix=>graph.map((_,k)=>'['+prefix+k+']').join('');
  const filter='split=9'+stream('s')+';'+graph.join(';')+';'+stream('o')+'vstack=inputs=9';
  const {stdout}=await run(backend.ffmpeg,['-nostdin','-v','error','-i',picture.imagePath,'-filter_complex',filter,
    '-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],{signal,encoding:'buffer',timeout:15000,maxBuffer:27*size+1024});
  if(stdout.length!==27*size)return;
  const frames=graph.map((_,k)=>stdout.subarray(3*size*k,3*size*(k+1)));
  return fixedFraming(frames,rows.map(r=>r.proof.region));
}
