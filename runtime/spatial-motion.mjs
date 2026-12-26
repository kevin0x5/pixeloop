import {alignedEdges,componentTracks,decodeMotion,edgeTravel,persistence} from './continuity-trace.mjs';
import {shaFile} from './render.mjs';

const W=320,H=180;
const round=n=>Math.round(n*1000)/1000;
const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
const point=p=>[round(p.x/W),round(p.y/H)];
const extent=axis=>axis==='x'?W:H;
const perpendicular=axis=>axis==='x'?'y':'x';
const direction=(axis,d)=>axis==='x'?(d<0?'left':'right'):(d<0?'up':'down');
const fixed=path=>path.every(p=>Math.hypot(p.x-path[0].x,p.y-path[0].y)<2.5);
const inBox=(p,[x,y,u,v])=>p.x>=x*W&&p.x<=u*W&&p.y>=y*H&&p.y<=v*H;
const luma=(frame,i)=>.299*frame[i*3]+.587*frame[i*3+1]+.114*frame[i*3+2];

function landmark(path){
  return {start:point(path[0]),end:point(path.at(-1)),colour:path[0].colour,area:path[0].n,count:path.length};
}

// Follow a single component continuously. Two points on opposite sides do not
// prove passage: the track has to enter the opening after it exists and stay
// within its lane while crossing. Times are frame offsets, inclusive.
export function transit(path,axis,box,ready){
  const cross=perpendicular(axis),i=axis==='x'?0:1,j=1-i;
  const [lo,hi]=[box[i],box[i+2]].map(v=>v*extent(axis));
  const [a,b]=[box[j],box[j+2]].map(v=>v*extent(cross));
  const sign=Math.sign(path.at(-1)[axis]-path[0][axis]);
  if(!sign||!(ready>=1&&ready<path.length-3))return;
  const entry=sign>0?lo:-hi,exit=sign>0?hi:-lo;
  let peak=sign*path[0][axis],enter,leave,inside=0;
  if(peak>=entry-1||sign*path.at(-1)[axis]<=exit+1)return;
  for(const [k,p] of path.entries()){
    const v=p[axis]*sign;
    if(peak-v>2||k&&Math.abs(v-sign*path[k-1][axis])>Math.min(10,(hi-lo)*.5))return;
    peak=Math.max(peak,v);
    if(v>=entry&&v<=exit){
      if(k<=ready||p[cross]<a||p[cross]>b||leave!==undefined)return;
      enter??=k;
      inside++;
    }
    if(v>exit)leave??=k;
  }
  if(inside<2||!leave||leave>=path.length-1)return;
  return {...landmark(path),direction:direction(axis,sign),enter,leave,inside,path:path.map(point)};
}

function pixels(box){
  return box.map((v,i)=>Math.min(i%2?H:W,Math.max(0,Math.round(v*(i%2?H:W)))));
}

// Recover a front from the *composite*, independently of the masked strip.
// Inward and outward travel have opposite arrival orders. The two ends of
// an opening must both participate. A simultaneous fade has no front.
function front(frames,box,axis,sign){
  const [x,y,r,b]=pixels(box);
  const n=axis==='x'?r-x:b-y,cross=axis==='x'?b-y:r-x;
  if(n<6||cross<4)return;
  const bins=Array.from({length:5},()=>[]),activity=new Uint32Array(frames.length);
  let support=0;
  for(let j=y;j<b;j++)for(let i=x;i<r;i++){
    const k=j*W+i,base=luma(frames[0],k),delta=(luma(frames.at(-1),k)-base)*sign;
    if(delta<18)continue;
    let hit,back=false;
    for(let t=1;t<frames.length;t++){
      const d=(luma(frames[t],k)-base)*sign;
      if(d>=Math.max(10,delta*.10))activity[t]++;
      if(d>=delta*.5)hit??=t;
      if(hit&&d<delta*.25)back=true;
    }
    if(!hit||back)continue;
    bins[Math.floor((axis==='x'?i-x:j-y)*5/n)].push(hit);
    support++;
  }
  if(support<n*cross*.53||bins.some(v=>v.length<n*cross*.046))return;
  const times=bins.map(median),[l,a,m,c,rgt]=times;
  const duration=Math.max(...times)-Math.min(...times);
  if(duration<Math.max(3,(frames.length-1)*.18))return;
  const outward=l>m&&rgt>m&&l>=a&&rgt>=c&&a>=m&&c>=m;
  const inward=l<m&&rgt<m&&l<=a&&rgt<=c&&a<=m&&c<=m;
  const twoSides=(outward||inward)&&Math.abs(l-rgt)<=duration*.45&&Math.min(Math.abs(l-m),Math.abs(rgt-m))>=3;
  const ordered=times.every((t,i)=>!i||(t-times[i-1])*Math.sign(rgt-l)>=0)&&new Set(times).size>=4;
  if(!twoSides&&!ordered)return;
  const onset=activity.findIndex((v,t)=>v>=Math.max(3,support*.04)&&activity[t+1]>=v*.8);
  if(onset<1)return;
  return {axis,times,onset,support,travel:twoSides?(outward?'apart':'together'):direction(axis,rgt-l)};
}

function surfaceMotion(frames,at,proof,tracks,fps){
  const {surface,region,surround}=proof;
  if(!surface?.box||!['x','y'].includes(surface.axis))return;
  const {axis}=surface;
  const box=surface.box.map((v,i)=>region[i%2]+region[2+i%2]*(v+Number(i>=2))/(i%2?126:224));
  if(box.some(v=>!Number.isFinite(v)||v<0||v>1))return;
  const scope=frames.slice(0,at+1),sign=surface.change==='lighter'?1:-1;
  const change=persistence(scope,box,sign);
  const move=front(scope,box,axis,sign);
  if(!move||!change)return;
  const result={...move,box:box.map(round),held:change.settled,retrace:change.retrace};
  if(change.retrace>.15||change.settled<Math.max(3,Math.ceil(fps*.09)))return {...result,conflict:'unstable'};
  const available=at+1-change.settled;
  if(['together','apart'].includes(move.travel)){
    const i=axis==='x'?0:1;
    const lines=tracks.map(p=>transit(p,axis,box,available)).filter(Boolean);
    const stable=tracks.filter(p=>fixed(p)&&!inBox(p[0],box)).map(landmark)
      .filter(({start:s})=>s[i]<box[i]||s[i]>box[i+2]);
    // The status must survive until a passing object could occlude it.
    const until=lines.length?Math.min(...lines.map(p=>p.enter)):frames.length;
    const check=persistence(frames.slice(0,until),box,sign);
    if(!check||check.retrace>.18||check.stable<Math.max(2,until-available-2))
      return {...result,conflict:'lost_state'};
    return {...result,kind:'aperture',available,passage:lines,stationary:stable};
  }
  const effect=surround?.effect;
  if(!effect?.box)return;
  const area=effect.box.map((n,i)=>(n+Number(i>=2))/(i%2?216:384));
  const dx=Math.max(0,box[0]-area[2],area[0]-box[2]),dy=Math.max(0,box[1]-area[3],area[1]-box[3]);
  if(!dx&&!dy||Math.hypot(dx,dy)>.22)return;
  const effectChange=persistence(scope,area,effect.change==='lighter'?1:-1);
  if(!effectChange||effectChange.stable<Math.max(3,.1*fps)||effectChange.retrace>.25)return;
  // A moving rim can precede visible exposure. Only accept a connected
  // start in its own narrow band, sustained up to the measured front.
  const rim=rimOnset(scope,box,axis,move.travel,move.onset);
  if(effectChange.start<rim)return {...result,conflict:'early_effect',rim,effect:effectChange};
  return {...result,kind:'front',rim,effect:effectChange};
}

function rimOnset(frames,box,axis,travel,onset){
  const [x,y,r,b]=pixels(box),horizontal=axis==='x',span=horizontal?b-y:r-x;
  const edge=horizontal?(travel==='left'?x:r):(travel==='up'?y:b);
  const band=Math.max(1,Math.min(3,Math.ceil((horizontal?r-x:b-y)*.15)));
  const strength=frames.slice(0,onset+1).map(frame=>{
    let run=0,longest=0;
    for(let c=0;c<span;c++){
      let d=0;
      for(let k=Math.max(0,edge-band);k<Math.min(extent(axis),edge+band);k++){
        const p=3*(horizontal?(y+c)*W+k:k*W+x+c);
        for(let i=p;i<p+3;i++)d=Math.max(d,Math.abs(frame[i]-frames[0][i]));
      }
      run=d>=16?run+1:0;
      longest=Math.max(longest,run);
    }
    return longest;
  });
  return Math.min(onset,1+strength.findLastIndex(n=>n<Math.max(4,span*.45)));
}
// A compact coloured object and an extended boundary need two independent
// tracks. Look away from the object on both sides, and require a sustained
// line whose displacement agrees with the object at every instant.
function companion(frames,region,axis,path){
  const cross=perpendicular(axis),vertical=axis==='y',step=vertical?W:1,across=vertical?1:W;
  const i=vertical?0:1,span=extent(cross),n=extent(axis);
  const first=path[0],pad=Math.sqrt(first.n)*1.4;
  const columns=[];
  for(let col=Math.ceil(region[i]*span);col<(region[i]+region[i+2])*span;col++)
    if(Math.abs(col-first[cross])>pad)columns.push(col);
  if(columns.length<12)return;
  const levels=[];
  for(const [k,frame] of frames.entries()){
    const origin=path[k][axis],candidates=[];
    for(let row=Math.max(3,Math.round(origin-n*.09));row<=Math.min(n-4,origin+n*.09);row++){
      const hits=[];
      for(const col of columns){
        const index=row*step+col*across;
        const a=luma(frame,index-step*2),b=luma(frame,index+step);
        if(Math.abs(a-b)>32)hits.push({a,b,col});
      }
      if(hits.length<12)continue;
      const a=median(hits.map(p=>p.a)),b=median(hits.map(p=>p.b));
      const group=hits.filter(p=>Math.max(Math.abs(p.a-a),Math.abs(p.b-b))<28);
      if(group.length<Math.max(12,span*.05)||group[0].col>=first[cross]||group.at(-1).col<=first[cross])continue;
      if(k&&Math.max(Math.abs(levels[0].a-a),Math.abs(levels[0].b-b))>32)continue;
      candidates.push({row,a,b,count:group.length});
    }
    if(!candidates.length)return;
    const level=candidates.sort((a,b)=>b.count-a.count)[0];
    levels.push(level);
  }
  const gap=levels.map((p,k)=>p.row-path[k][axis]),center=median([...gap]);
  if(gap.some(v=>Math.abs(v-center)>2)||Math.abs(levels[0].row-levels.at(-1).row)<3)return;
  return {before:levels[0].row,after:levels.at(-1).row,offset:round(center),
    maxError:round(Math.max(...gap.map(v=>Math.abs(v-center)))),support:Math.min(...levels.map(p=>p.count))};
}

function shiftMotion(frames,at,proof,tracks,fit,fps){
  const net=proof.shifts?.find(s=>s.from===1&&s.to===3);
  if(!net||net.support<6||net.support<net.matched*.65)return;
  const axis=Math.abs(net.dx)>2*Math.abs(net.dy)?'x':Math.abs(net.dy)>2*Math.abs(net.dx)?'y':null;
  if(!axis)return;
  const region=proof.region;
  const delta=Math.round(axis==='x'?net.dx*W*region[2]/(224*fit[0]):net.dy*H*region[3]/(126*fit[1]));
  if(Math.abs(delta)<3)return;
  const scope=frames.slice(0,at+1),cross=perpendicular(axis),dir=Math.sign(delta);
  const [x,y,w,h]=region,box=[x,y,x+w,y+h];
  const paths=tracks.filter(path=>{
    const p=path[0];
    if(!inBox(p,box)||Math.abs(path[at][axis]-p[axis]-delta)>2)return false;
    let peak=p[axis]*dir;
    for(let k=1;k<=at;k++){
      const v=path[k][axis]*dir;
      if(Math.abs(path[k][cross]-p[cross])>2.5||peak-v>1.6||v-peak>Math.max(2,Math.abs(delta)*.33))return false;
      peak=Math.max(peak,v);
    }
    return true;
  }).sort((a,b)=>b[0].n-a[0].n);
  const travel=direction(axis,delta);
  const endpoints=alignedEdges(scope[0],scope.at(-1),region,axis,delta);
  if(endpoints){
    const levels=[];
    const edges=edgeTravel(scope,endpoints,levels);
    const tail=frames.slice(0,at+1+Math.ceil(.15*fps));
    if(!edges||!edgeTravel(tail,endpoints))return {conflict:'interrupted_alignment'};
    const actors=paths.filter(p=>Math.abs(p[0][axis]-edges.before)<extent(axis)*.14&&
      levels.every((level,k)=>Math.abs(p[k][axis]-level-(p[0][axis]-edges.before))<=2));
    return {kind:'alignment',axis,travel,edges,actors:actors.map(p=>landmark(p.slice(0,at+1)))};
  }
  for(const path of paths.slice(0,3)){
    const line=companion(scope,region,axis,path);
    if(line)return {kind:'parallel',axis,travel,line,actor:landmark(path.slice(0,at+1))};
  }
}

// Undo the padding of the masked 16:9 sample, not the aspect of the film.
// All stored coordinates refer to the actual image, normalised by its axes.
function undoPadding(box,dims,fit){
  if(!box)return;
  return box.map((v,i)=>{
    const n=dims[i%2],f=fit[i%2];
    return ((v+Number(i>=2))/n-(1-f)/2)*n/f-Number(i>=2);
  });
}

export function measureSpatial(frames,at,proof,fps,aspect=16/9){
  const region=proof?.region;
  if(!(fps>0&&aspect>0)||!Number.isInteger(at)||at<4||at>=frames.length||frames.length>300||
    !Array.isArray(region)||region.length!==4||region.some(v=>!(v>=0&&v<=1))||
    region[0]+region[2]>1.00001||region[1]+region[3]>1.00001||frames.some(f=>f.length!==W*H*3))return;
  const ratio=aspect/(W/H),fit=[Math.min(1,ratio),Math.min(1,1/ratio)];
  const tracks=componentTracks(frames);
  const [x,y,w,h]=region;
  const anchors=tracks?.filter(p=>fixed(p)&&!inBox(p[0],[x,y,x+w,y+h]));
  if(!anchors?.length)return;
  const surface=proof.surface&&{...proof.surface,box:undoPadding(proof.surface.box,[224,126],fit)};
  const nearby=proof.surround?.effect;
  const effect=nearby&&{...nearby,box:undoPadding(nearby.box,[384,216],fit)};
  const measure=shiftMotion(frames,at,proof,tracks,fit,fps)??
    surfaceMotion(frames,at,{region,surface,surround:{effect}},tracks,fps);
  if(measure)return {...measure,frames:frames.length,fps,at,fixed:anchors.length};
}

// Cross-check the localised geometry against decoded pixels. Object boxes
// can select a candidate, but cannot establish its direction or continuity.
export function bindSpatial(m,subjects,q,lead){
  if(!m||m.conflict)return m;
  const boxes=q.phaseTimes.map((at,k)=>{
    const matches=subjects.filter(s=>s.shotId===q.shotId&&s.check==='action'&&s.stage===k&&s.at===at);
    if(matches.length===1&&matches[0].boxes?.length===1)return matches[0].boxes[0];
  });
  if(boxes.some(b=>!Array.isArray(b)||b.length!==4||b.some(v=>!Number.isFinite(v))))return;
  const center=(b,i)=>b[i]+b[i+2]/2;
  const contains=(p,[x,y,w,h])=>p[0]>=x-.01&&p[0]<=x+w+.01&&p[1]>=y-.01&&p[1]<=y+h+.01;
  const i=m.axis==='x'?0:1,j=1-i;
  const move=boxes.map(b=>center(b,i)),delta=move[2]-move[0];
  const linked={...m,positions:move.map(round)};
  if(m.kind==='aperture'){
    const mid=(m.box[i]+m.box[i+2])/2;
    if(!boxes.every(b=>b[j]<m.box[j+2]&&b[j]+b[j+2]>m.box[j])||
      !move.every(x=>Math.abs(x-mid)<(m.box[i+2]-m.box[i])*.85))return;
    const radius=move.map(x=>Math.abs(x-mid)),change=radius[2]-radius[0];
    if(Math.abs(change)*extent(m.axis)<2||Math.sign(change)!==(m.travel==='apart'?1:-1)||
      (radius[1]-radius[0])*Math.sign(change)<-1/extent(m.axis)||(radius[2]-radius[1])*Math.sign(change)<-1/extent(m.axis))
      return {conflict:'edge_direction'};
    const {stationary,passage,...base}=linked;
    if(m.travel==='apart'){
      if(passage.length!==1)return {conflict:'unproven_passage'};
      return {...base,actor:{...passage[0],atResult:passage[0].path[m.at]}};
    }
    if(!lead||passage.length)return {conflict:'unproven_stop'};
    const tracks=componentTracks(lead)??[];
    const candidates=[];
    for(const path of tracks){
      const before=point(path[0]),end=point(path.at(-1));
      if(Math.min(before[i],end[i])>=m.box[i]||Math.max(before[i],end[i])<=m.box[i+2])continue;
      const dir=Math.sign(end[i]-before[i]);
      let peak=-Infinity;
      if(path.some(p=>{
        const a=point(p),pos=a[i]*dir;
        peak=Math.max(pos,peak);
        return peak-pos>.012||a[j]<m.box[j]-.08||a[j]>m.box[j+2]+.08;
      }))continue;
      const matches=stationary.filter(s=>s.colour===path.at(-1).colour&&Math.hypot(s.start[0]-end[0],s.start[1]-end[1])<.012);
      if(matches.length===1)candidates.push({...matches[0],approach:{...landmark(path),path:path.map(point)}});
    }
    if(candidates.length!==1)return {conflict:'unproven_stop'};
    return {...base,actor:candidates[0]};
  }
  if(!delta||direction(m.axis,delta)!==m.travel||move.some((v,k)=>k&&(v-move[k-1])*Math.sign(delta)<-.008))
    return {conflict:'motion_direction'};
  if(m.kind==='parallel'){
    if(!contains(m.actor.start,boxes[0])||!contains(m.actor.end,boxes[2]))return;
  }else if(m.kind==='alignment'){
    const {extent:n,before,after}=m.edges;
    if(Math.abs(move[0]*n-before)>3||Math.abs(move[2]*n-after)>3)return;
  }else if(m.kind==='front'){
    if(!contains([(m.box[0]+m.box[2])/2,(m.box[1]+m.box[3])/2],boxes[0]))return;
  }
  return linked;
}

// A neighbouring, independently recognised subject can establish the
// approach side even when the script never names screen left or right.
// Require the same landmark inside the moving silhouette at every checkpoint.
export function adjacentTrack(m,subjects,neighbour){
  if(m.kind!=='aperture'||neighbour?.verdict!=='clear'||neighbour.mode!=='action'||!neighbour.observer||
     neighbour.basis!=='action'||!neighbour.proof?.stageFramesDiffer||neighbour.phaseTimes?.length!==3)return;
  const entering=m.travel==='together',i=m.axis==='x'?0:1,j=1-i;
  const path=entering?m.actor.approach?.path:m.actor.path;
  if(!path?.length)return;
  const origin=entering?m.first:m.start;
  const samples=[];
  for(const [stage,at] of neighbour.phaseTimes.entries()){
    const frame=Math.round(at*m.fps),p=path[frame-origin];
    const found=subjects.filter(s=>s.shotId===neighbour.shotId&&s.at===at&&s.stage===stage&&s.check==='action');
    if(!p||found.length!==1||found[0].boxes?.length!==1)return;
    const box=found[0].boxes[0];
    if(!box||box.length!==4||box.some(x=>!Number.isFinite(x)||x<0||x>1)||box[2]*box[3]>.22||
       box[j]>=m.box[j+2]||box[j]+box[j+2]<=m.box[j]||
       [0,1].some(k=>p[k]<box[k]||p[k]>box[k]+box[k+2]))return;
    samples.push({frame,point:p,center:round(box[i]+box[i+2]/2)});
  }
  const dir=Math.sign(path.at(-1)[i]-path[0][i]);
  const travel=direction(m.axis,dir);
  if(!dir||neighbour.travel&&neighbour.travel!==travel||
    !(samples[0].frame<samples[1].frame&&samples[1].frame<samples[2].frame)||
    (samples[2].center-samples[0].center)*dir<.025||
    samples.some((s,k)=>k&&(s.center-samples[k-1].center)*dir<-.01)||
    samples.some(s=>Math.abs((s.point[i]-s.center)-(samples[0].point[i]-samples[0].center))>.035))return;
  return {shotId:neighbour.shotId,observer:neighbour.observer,samples,travel};
}

export async function measureClip({backend,evidence,q,proof,fps,signal,neighbours,review}){
  const start=Math.round(q.from*fps),at=Math.round(q.phaseTimes[2]*fps)-start;
  const end=Math.min(Math.round(evidence.duration*fps),
    Math.ceil(((proof.surround?.following?.at(-1)??q.phaseTimes[2])+.2)*fps-1e-8));
  if(start<0||!Number.isInteger(end)||end-start>Math.min(300,12*fps)||end<=start+at)return;
  const subjects=evidence.subjects??[];
  const previous=subjects.filter(s=>s.check==='action'&&s.stage===0&&s.at<q.from)
    .sort((a,b)=>b.at-a.at)[0];
  const earlier=Math.round(previous?.at*fps);
  const first=proof.surface&&!proof.shifts?.length&&earlier>=0&&end-earlier<=Math.min(300,12*fps)?earlier:start;
  const clip=await backend.renderReviewClip(evidence.projectId,evidence.versionId,first/fps,end/fps,signal);
  if(clip?.versionId!==evidence.versionId||clip.projectId!==evidence.projectId||clip.checks?.frames!==end-first)return;
  const frames=await decodeMotion({clip,ffmpeg:backend.ffmpeg,signal});
  if(!frames)return;
  const measure=measureSpatial(frames.slice(start-first),at,proof,fps,clip.checks.width/clip.checks.height);
  const bound=bindSpatial(measure,subjects,q,first<start?frames.slice(0,start-first+1):null);
  if(!bound)return;
  const result={...bound,first,start,aspect:clip.checks.width/clip.checks.height,digest:await shaFile(clip.path)};
  if(result.kind==='aperture'){
    const id=result.travel==='together'?neighbours?.before:neighbours?.after;
    const row=review?.audience.find(r=>r.shotId===id&&r.mode==='action');
    result.link=adjacentTrack(result,subjects,row);
  }
  return result;
}
