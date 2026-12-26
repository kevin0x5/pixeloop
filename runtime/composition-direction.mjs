import { actionProbes } from './action-evidence.mjs';
import {focusHandoffs,normalizeFocusHandoff} from './composition-focus.mjs';
import {passedPlaybackReview} from './composition-timing-review.mjs';
import { Invalid } from './domain.mjs';
import { actionCheckpoints, shotHandoffs, shotPlanCheckpoints } from './composition-production.mjs';

const subjectId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;
const text = value => typeof value === 'string' && value.trim() && value.length <= 300;

export function validateDirection({duration, from, to, goal, beats, cuts, alternatives, contacts}) {
  const within = at => Number.isFinite(at) && at >= 0 && at < duration;
  if (!Number.isFinite(duration) || duration < 1 || duration > 180 || !within(from) ||
      !Number.isFinite(to) || to > duration || to - from < 1-1e-8 || to - from > 8+1e-8 || !text(goal))
    throw new Invalid('请指定片内 1–8 秒的动作原型，以及观众应该看懂的变化。');
  if (!Array.isArray(beats) || !beats.length || beats.length > 5 || beats.some(beat => !beat ||
    !within(beat.at) || (beat.subject !== undefined && (typeof beat.subject !== 'string' || !subjectId.test(beat.subject))) ||
    !text(beat.intent)) || !beats.some(({at})=>at>=from&&at<to))
    throw new Invalid(`请提供 1–5 个片内动作时标和对应的表达目的。（提示：beats 每项为 { at: 0..${duration} 绝对秒数且至少一项在 [${from}, ${to}) 内, intent: "可见变化", subject?: "英文字母开头的编号" }）`);
  if (!Array.isArray(cuts) || cuts.length > 6 || cuts.some(cut => {
    if(!cut||!within(cut.at)||cut.at<=0||!['carry','cut'].includes(cut.kind)||!text(cut.intent))return true;
    if(cut.kind==='cut')return cut.subjects!==undefined;
    const ids=cut.subjects??[cut.subject];
    return cut.subjects!==undefined&&cut.subject!==undefined||!Array.isArray(ids)||ids.length<1||ids.length>3||
      new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!subjectId.test(id));
  }))
    throw new Invalid('切点必须大于 0 且在成片内；无切点请传空数组。接续主体使用字母或数字开头的英文编号。');
  if(alternatives!==undefined&&(!Array.isArray(alternatives)||alternatives.length<2||alternatives.length>3||
      alternatives.some(item=>typeof item?.id!=='string'||!subjectId.test(item.id)||!text(item.title)||!text(item.approach))||
      new Set(alternatives.map(item=>item.id)).size!==alternatives.length||
      new Set(alternatives.map(item=>item.approach.trim())).size!==alternatives.length))
    throw new Invalid('请提供两到三种不同拍法，每种有唯一编号、名称和镜头或动作设计。');
  if(contacts!==undefined&&(!Array.isArray(contacts)||contacts.length>5||contacts.some(item=>!item||!within(item.at)||
    item.at<from||item.at>=to||typeof item.first!=='string'||!subjectId.test(item.first)||
    typeof item.second!=='string'||!subjectId.test(item.second)||item.first===item.second||
    !['near','apart'].includes(item.relation)||!Number.isFinite(item.distance)||item.distance<0||item.distance>.5)))
    throw new Invalid('动作接触点须位于试拍时段内，使用两个不同的主体编号及 0–0.5 的画面短边距离。');
  return {duration, from, to, goal:goal.trim(), beats, cuts:cuts.map(c=>c.focusHandoff===undefined?c:{...c,focusHandoff:normalizeFocusHandoff(c.focusHandoff)}),
    ...(contacts?.length&&{contacts:contacts.map(({at,first,second,relation,distance})=>({at,first,second,relation,distance}))}),
    ...(alternatives&&{alternatives:alternatives.map(({id,title,approach})=>({id,title:title.trim(),approach:approach.trim()}))})};
}

export function directionProbes(plan, film, prototype) {
  if (!plan) return [];
  if (Math.abs(film.duration-plan.duration)>0.5/film.fps)
    throw new Invalid('原型和完整时间线需要沿用制作计划中的影片时长。');
  const inside = at => !prototype || (at >= plan.from && at < plan.to);
  const probes = [];
  for(const [index,{at,first,second}] of (plan.contacts??[]).entries()){
    for(const subject of [first,second])probes.push({at,subject,check:'contact',contact:index});
  }
  for (const {subject, at} of plan.beats) {
    if (subject && inside(at)) probes.push({subject, at, check:'beat'});
  }
  for (const {subject,subjects,at,kind} of plan.cuts) {
    if (kind !== 'carry') continue;
    const frame = Math.round(at*film.fps);
    for (const [offset, side] of [[-1,'before'],[0,'after']]) {
      const time = Math.max(0,Math.min(film.duration-1/film.fps,(frame+offset)/film.fps));
      if (inside(time)) for(const id of subjects??[subject])probes.push({subject:id, at:time, check:'carry', edge:at, side});
    }
  }
  return probes;
}

export const qualityPolicy=6;

// Reuse carry samples and measure adjacent movement without sending
// additional pictures to the independent reviewer.
export function continuityProbes(plan,outline,film,range,probes){
  const {fps,duration}=film;
  const lower=Math.ceil((range?.from??0)*fps-1e-8),upper=Math.ceil((range?.to??duration)*fps-1e-8);
  const edges=new Map(),boundaries=new Set([0,Math.round(duration*fps)]);
  const add=(edge,id)=>{
    boundaries.add(edge);
    if(id&&edge>lower&&edge<upper)edges.set(edge+'/'+id,{edge,id});
  };
  for(const cut of plan?.cuts??[]){
    const frame=Math.round(cut.at*fps);
    add(frame);
    if(cut.kind==='carry')for(const id of cut.subjects??[cut.subject])add(frame,id);
  }
  if(outline?.goals&&outline.fps===fps&&outline.duration===duration){
    const joins=shotHandoffs(outline);
    for(const j of joins)add(j.cutFrame);
    for(const j of joins.sort((a,b)=>Number(!!b.focus)-Number(!!a.focus))){
      if(edges.size>=18)break;
      add(j.cutFrame,j.subject);
    }
  }
  const extra=[];
  for(const {edge,id} of edges.values()){
    for(const delta of [-2,-1,0,1]){
      const frame=edge+delta;
      if(frame<lower||frame>=upper||delta===-2&&boundaries.has(edge-1)||delta===1&&boundaries.has(edge+1))continue;
      if(probes.some(p=>p.check==='carry'&&p.subject===id&&Math.round(p.edge*fps)===edge&&Math.round(p.at*fps)===frame))continue;
      extra.push({subject:id,at:frame/fps,check:'motionEdge',edge:edge/fps});
    }
  }
  return extra;
}

// Screen-space changes describe the edit. Skip ambiguous or clipped bounds.
export function continuityReadings(subjects,{width,height,fps}){
  const byEdge=new Map();
  for(const p of subjects??[]){
    if(!['motionEdge','carry'].includes(p.check))continue;
    const edge=Math.round(p.edge*fps),key=edge+'/'+p.subject;
    if(!byEdge.has(key))byEdge.set(key,{at:edge/fps,subject:p.subject,points:new Map()});
    const delta=Math.round((p.sampledAt??p.at)*fps)-edge;
    if(p.boxes?.length!==1||p.inFrame?.[0]<.6)continue;
    const [x,y,w,h]=p.boxes[0];
    if(!(w>0&&h>0))continue;
    byEdge.get(key).points.set(delta,{x:(x+w/2)*width,y:(y+h/2)*height,area:w*h*width*height});
  }
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const short=Math.min(width,height);
  return [...byEdge.values()].flatMap(({at,subject,points})=>{
    const [prev,a,b,next]=[-2,-1,0,1].map(i=>points.get(i));
    if(!a||!b)return [];
    const jump=distance(a,b),scale=Math.sqrt(b.area/a.area);
    const nearby=prev&&next?Math.max(distance(prev,a),distance(b,next)):null;
    const size=Math.sqrt(Math.min(a.area,b.area));
    const jumpRisk=jump>Math.max(short*.06,size*.7,nearby===null?short*.18:nearby*2.5);
    if(!jumpRisk&&scale>.55&&scale<1.8)return [];
    return [{at,subject,shiftPct:Math.round(jump/short*100),sizeRatio:Number(scale.toFixed(2)),
      ...(nearby!==null&&{adjacentPct:Math.round(nearby/short*100)})}];
  });
}

export const continuityGuide='continuity 标出同一主体在切点两侧的明显变化。shiftPct 和 adjacentPct 是切点位移和附近单帧位移占画面短边的百分比，sizeRatio 是大小倍率。对照实际帧和盲看反馈判断能否认出同一主体。有意切近、切远或匹配动作可以成立。不得仅凭数值要求返工。';

export function contactEvidence(plan,film,subjects){
  const short=Math.min(film.width,film.height);
  return (plan?.contacts??[]).map((contact,index)=>{
    const probes=subjects.filter(item=>item.contact===index);
    const [first,second]=[contact.first,contact.second].map(id=>probes.find(item=>item.subject===id));
    let gap=Infinity;
    for(const a of first?.boxes??[])for(const b of second?.boxes??[]){
      const x=Math.max(0,a[0]-b[0]-b[2],b[0]-a[0]-a[2])*film.width;
      const y=Math.max(0,a[1]-b[1]-b[3],b[1]-a[1]-a[3])*film.height;
      gap=Math.min(gap,Math.hypot(x,y)/short);
    }
    const measured=Number.isFinite(gap)?Math.round(gap*1000)/1000:null;
    const passed=measured!==null&&(contact.relation==='near'?measured<=contact.distance:measured>=contact.distance);
    return {...contact,at:first?.sampledAt??contact.at,measured,passed};
  });
}

export function directionTimes(plan, film, {prototype=false,outline,focus=[]}={}) {
  const {fps,duration}=film;
  const last=Math.round(duration*fps)-1;
  const checkpoints=shotPlanCheckpoints(outline,film);
  const budget=Math.min(last+1,96);
  const frames=new Set();
  const add=at=>{if(frames.size<budget&&Number.isFinite(at))frames.add(Math.max(0,Math.min(last,Math.floor(at*fps+1e-8))));};
  // Every shot gets its result first. On a dense timeline optional
  // readings must not displace later shots or the ends of the film.
  const inRange=t=>!prototype||t>=plan.from&&t<plan.to;
  if(!prototype){add(0);add(last/fps);}
  for(const {at} of checkpoints)if(inRange(at))add(at);
  if(outline?.fps===fps&&outline.duration===duration){
    for(const picture of outline.pictures??[])if(inRange(picture.frame/fps))add(picture.frame/fps);
  }
  for(const scene of film.scenePlan?.scenes??[]){
    const {story,picture}=scene.flow??{};
    if(!story||!picture)continue;
    for(const progress of [...picture.beats,...picture.segments.map(e=>(e.start+e.end)/2)]){
      if(progress<story.from||progress>=story.to)continue;
      const span=scene.frames-(scene.holdFrames??0);
      const t=(scene.startFrame+Math.round((progress-story.from)/(story.to-story.from)*span))/fps;
      if(inRange(t))add(t);
    }
  }
  function addReadings(){
    for(const {through} of checkpoints)if(inRange(through))add(through);
    for(const {at,through} of checkpoints){
      if(through===undefined||through-at<.6)continue;
      const middle=(at+through)/2;
      if(inRange(middle))add(middle);
    }
  }
  function finish(){
    for(const q of focusHandoffs(outline,plan,film,prototype?plan:undefined)){
      for(const time of q.sampleTimes)frames.add(Math.round(time*fps));
    }
    for(const {beforeAt,actionAt,contactAt,resultAt} of actionCheckpoints(outline,film)){
      for(const at of [beforeAt,actionAt,contactAt,resultAt]){
        if(Number.isFinite(at)&&(!prototype||at>=plan.from&&at<plan.to))frames.add(Math.round(at*fps));
      }
    }
    for(const p of actionProbes(outline,film,prototype?plan:undefined))frames.add(Math.round(p.at*fps));
    return [...frames].sort((a,b)=>a-b).map(frame=>frame/fps);
  }
  for(const {at} of plan?.contacts??[])for(const offset of [-1,0,1]){
    const time=at+offset/fps;
    if(!prototype||time>=plan.from&&time<plan.to)add(time);
  }
  if(prototype){
    addReadings();
    for(let index=0;index<12;index++)add(plan.from+(plan.to-plan.from)*index/12);
    return finish();
  }
  const shots=film.scenePlan?.scenes??(outline?.fps===fps&&outline.duration===duration?outline.shots:[]);
  for(const {at} of plan?.beats??[])add(at);
  for(const {at} of plan?.cuts??[]){
    const cut=Math.round(at*fps);
    add((cut-1)/fps);add(cut/fps);
  }
  for(const at of focus.slice(0,6))add(at);
  addReadings();
  for(const shot of shots)add((shot.startFrame+shot.endFrame-1)/(2*fps));
  const maxGap=Math.max(3,duration/18)*fps;
  while(frames.size<budget){
    const sorted=[...frames].sort((left,right)=>left-right);
    let first=0,gap=0;
    for(let index=1;index<sorted.length;index++){
      const distance=sorted[index]-sorted[index-1];
      if(distance>gap){gap=distance;first=sorted[index-1];}
    }
    if(gap<2||frames.size>=16&&gap<=maxGap)break;
    frames.add(first+Math.floor(gap/2));
  }
  return finish();
}

export function reviewCoverage(frames,film,outline,range={from:0,to:film.duration}){
  const times=frames.map(frame=>frame.time);
  const gaps=[...times,range.to].map((at,index)=>at-(times[index-1]??range.from));
  const shots=(film.scenePlan?.scenes??(outline?.fps===film.fps&&outline.duration===film.duration?outline.shots:[]))
    .filter(shot=>shot.startFrame/film.fps<range.to&&shot.endFrame/film.fps>range.from);
  return {samples:times.length,maxGap:Number(Math.max(...gaps).toFixed(2)),
    ...(shots.length&&{shots:shots.length,covered:shots.filter(shot=>times.some(at=>
      at*film.fps>=shot.startFrame-1e-8&&at*film.fps<shot.endFrame-1e-8)).length})};
}

export function framingRisks(subjects){
  const groups=Object.groupBy(subjects.filter(item=>item.inFrame?.length),item=>item.subject);
  return Object.values(groups).flatMap(probes=>{
    const cropped=probes.filter(probe=>Math.max(...probe.inFrame)<.38);
    return cropped.length<2?[]:[{subject:probes[0].subject,probes:cropped.map(({at,inFrame})=>({at,inFrame:Math.max(...inFrame)}))}];
  });
}

export function unresolvedPlayback(evidence) {
  const quality = evidence?.qualityReview;
  if(quality?.verdict==='needs_playback'&&quality.policy>=2){
    return (quality.windows??[]).some((_,index)=>!passedPlaybackReview(evidence,index));
  }
  const art = evidence?.artReview;
  return quality?.verdict==='needs_playback' &&
    !(art?.scope==='playback' && art.verdict==='pass' && art.reviewedAt>=quality.recordedAt);
}

export function reviewWindows(issues,duration){
  const windows=[];
  for(const item of issues.filter(item=>item.action==='watch'&&item.critical)){
    const {at,observation}=item;
    const from=Math.max(0,at-6,Math.min(at-.5,item.from??at-1));
    const to=Math.min(duration,at+6,Math.max(at+.5,item.to??at+1.5));
    windows.push({at,from,to,observation,...(item.speechKind&&{speechKind:item.speechKind}),
      ...(item.dimension==='sound'||item.speechKind?{viewerMode:'sound'}:{})});
  }
  return windows.sort((left,right)=>left.from-right.from).reduce((merged,window)=>{
    const previous=merged.at(-1);
    if(previous&&window.from<=previous.to&&Math.max(previous.to,window.to)-previous.from<=12){
      previous.to=Math.max(previous.to,window.to);
      previous.speechKind??=window.speechKind;
      if(window.viewerMode==='sound')previous.viewerMode='sound';
      if(!previous.observation.includes(window.observation))previous.observation+=' '+window.observation;
    }else merged.push({...window});
    return merged;
  },[]);
}
