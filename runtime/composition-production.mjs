import {normalizeLesson} from './science-story.mjs';
import {validOpening} from './short-direction.mjs';
import {normalizeFocusHandoff} from './composition-focus.mjs';
import {readingFrames} from './composition-captions.mjs';
import {passedPlaybackReview} from './composition-timing-review.mjs';
import { Invalid } from './domain.mjs';

const planId=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;
const line=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max;

function normalizeStaging({scale,focus,anchor,contrast}={}){
  if(!['wide','medium','detail'].includes(scale)||![focus,anchor,contrast].every(s=>line(s,180)))
    throw new Invalid('镜头拍法须说明景别、视觉焦点、空间参照和明暗或轮廓的处理。');
  return {scale,focus:focus.trim(),anchor:anchor.trim(),contrast:contrast.trim()};
}

export const movements=['move','rise','fall','turnX','bounce','jump','transform'];
// Name what the same object does on either side of the key pose. Contacts
// with another object are independent of this geometry.
const directions=new Map([
  ['up',[1,-1]],['down',[1,1]],['left',[0,-1]],['right',[0,1]],['toward',[2,1]],['away',[2,-1]],
]);
export const travelDirections=[...directions.keys()];
export const travelAxis=direction=>directions.get(direction);
export function motionFromTravel(travel){
  const {into,out}=travel??{};
  const axis=travelAxis(into)?.[0];
  if(axis===undefined||axis!==travelAxis(out)?.[0])
    throw new Invalid('请沿同一主轴填写转折前后的方向。复杂轨迹可拆镜，原地旋转用 transform。');
  if(axis===1)return {motion:into===out?(into==='up'?'rise':'fall'):(into==='up'?'jump':'bounce')};
  if(axis===0&&into!==out)return {motion:'turnX',reversal:into==='left'?'leftThenRight':'rightThenLeft'};
  return {motion:'move'};
}

export function normalizeTrack(track){
  const valid=s=>typeof s==='string'&&/^[a-zA-Z][a-zA-Z0-9_-]{0,46}$/.test(s);
  const inferred=track?.travel===undefined?null:motionFromTravel(track.travel);
  const motion=track?.motion===undefined?inferred?.motion:track.motion;
  if(!valid(track?.id)||!movements.includes(motion)||
    (track.partner!==undefined&&(!valid(track.partner)||track.partner===track.id)))
    throw new Invalid('动作跟踪需要一个英文主体编号、运动方式和可选的接触对象编号。');
  if(inferred&&(motion!==inferred.motion||track.reversal!==undefined&&track.reversal!==inferred.reversal))
    throw new Invalid(track.id+' 的两段方向与运动类型矛盾。请只写该主体的 travel，或核对 '+inferred.motion+' 的实际转折。');
  const reversal=motion==='turnX'?track.reversal??inferred?.reversal:undefined;
  if(reversal!==undefined&&!['leftThenRight','rightThenLeft'].includes(reversal))
    throw new Invalid('水平折返方向应为 leftThenRight 或 rightThenLeft。');
  const {exitEdge}=track;
  if(exitEdge!==undefined&&(!['left','right','top','bottom'].includes(exitEdge)||!['move','rise','fall'].includes(motion)))
    throw new Invalid('只有明确离开画面的位移可设置 exitEdge 为 left、right、top 或 bottom。');
  return {id:track.id,motion,...(inferred&&{travel:{into:track.travel.into,out:track.travel.out}}),
    ...(exitEdge&&{exitEdge}),...(reversal&&{reversal}),...(track.partner&&{partner:track.partner})};
}

// Equal phase times share a frame. Distinct events retain their order, even
// when two fractions round to the same frame or a cut changes duration.
export function actionFrames({before,peak,result,contact},frames,tail=0,minGap=1){
  const marks=[...new Set([before,peak,result,...(contact===undefined?[]:[contact])])].sort((a,b)=>a-b);
  if(frames<marks.length)throw new Invalid('镜头过短，无法区分动作与接触。请增加时长。');
  const last=frames-1-Math.min(tail,frames-marks.length);
  const gap=Math.min(minGap,Math.floor(last/(marks.length-1)));
  const placed=new Map();
  let previous=-gap;
  for(const [i,u] of marks.entries()){
    previous=Math.max(previous+gap,Math.min(last-(marks.length-1-i)*gap,Math.round(u*(frames-1))));
    placed.set(u,previous);
  }
  return {beforeFrame:placed.get(before),actionFrame:placed.get(peak),resultFrame:placed.get(result),
    ...(contact!==undefined&&contact!==peak&&{contactFrame:placed.get(contact)})};
}

export function retimeAction(contract,original,frames){
  const fraction=f=>f/(original-1);
  const {beforeFrame,actionFrame,resultFrame,contactFrame}=contract;
  const timing=actionFrames({before:fraction(beforeFrame),peak:fraction(actionFrame),result:fraction(resultFrame),
    ...(contactFrame!==undefined&&{contact:fraction(contactFrame)})},frames,contract.track?.exitEdge?1:0);
  return {...contract,...timing};
}

function normalizeActionContract(contract,count,title){
  const {subject,cause,beforeFrame,actionFrame,resultFrame,contactFrame}=contract??{};
  if(!line(subject,100)||!line(cause,250)||![beforeFrame,actionFrame,resultFrame].every(Number.isInteger)||
      beforeFrame<0||beforeFrame>=actionFrame||actionFrame>=resultFrame||resultFrame>=count)
    throw new Invalid(`镜头「${title}」的关键动作须说明主体和起因，并提供依次递增的镜内动作前、动作中、结果帧。`);
  if(contract.track?.exitEdge&&resultFrame>=count-1)throw new Invalid('出画镜头须在主体穿越边缘后留出至少一帧，确认离场。');
  if(contactFrame!==undefined&&(!contract.track?.partner||!Number.isInteger(contactFrame)||
     contactFrame<beforeFrame||contactFrame>resultFrame||contract.track.exitEdge&&contactFrame===resultFrame))
    throw new Invalid('接触帧需对应两个实际接触的部件，位于动作前后帧之间，并早于出画。');
  return {subject:subject.trim(),cause:cause.trim(),beforeFrame,actionFrame,resultFrame,
    ...(contactFrame!==undefined&&contactFrame!==actionFrame&&{contactFrame}),
    ...(contract.track!==undefined&&{track:normalizeTrack(contract.track)})};
}

export function normalizeShotPlan({duration,fps,shots,goals,prototypeRisk}){
  const frames=Math.round(duration*fps);
  if(!Number.isFinite(duration)||duration<1||duration>180||!Number.isInteger(fps)||fps<1||fps>120||
      Math.abs(duration*fps-frames)>1e-7||!Array.isArray(shots)||!shots.length||shots.length>60)
    throw new Invalid('分镜须在同一个帧率下覆盖完整片长，最多 60 镜。');
  const goalIds=new Set();
  const covered=new Set();
  if(goals!==undefined&&(!Array.isArray(goals)||!goals.length||goals.length>8||goals.some(goal=>{
    if(typeof goal?.id!=='string'||!planId.test(goal.id)||goalIds.has(goal.id)||!line(goal.intent,250))return true;
    goalIds.add(goal.id);
    return false;
  })))throw new Invalid('请为影片的 1–8 个核心目标填写唯一编号和观众应看懂的结果。');
  let cursor=0;
  let viewerQuestions=0;
  const seen=new Set();
  const ordered=shots.map((shot,index)=>{
    const {id,title,frames:count}=shot??{};
    if(typeof id!=='string'||!planId.test(id)||seen.has(id)||!line(title,100)||!Number.isInteger(count)||count<1)
      throw new Invalid('请为每个镜头填写唯一编号、标题及持续帧数。');
    seen.add(id);
    const startFrame=cursor;
    cursor+=count;
    const {goalIds:assigned,action,outcome,handoff,check,actionContract,focusHandoff}=shot;
    const base={id,title:title.trim(),frames:count,startFrame,endFrame:cursor};
    if(!goals){
      if([assigned,action,outcome,handoff,check,actionContract,focusHandoff].some(item=>item!==undefined))throw new Invalid('请先给分镜计划填写影片目标。');
      return base;
    }
    if(!Array.isArray(assigned)||!assigned.length||new Set(assigned).size!==assigned.length||assigned.some(id=>!goalIds.has(id))||
        !line(action,250)||!line(outcome,250)||!line(handoff,250)||!line(check?.expect,250))
      throw new Invalid(`镜头「${base.title}」须说明它服务的目标、可见动作、结果、接续和验收画面。`);
    if(focusHandoff!==undefined&&index===shots.length-1)throw new Invalid('请将焦点交接填在有下一镜的出镜镜头上。');
    const {frame,throughFrame,expect,readText}=check;
    if(readText!==undefined&&(!line(readText,160)||throughFrame===undefined))
      throw new Invalid('需要读完的原文请写在 check.readText（最多 160 字），并给出保持到的 throughFrame。');
    const {question,listen,evidence}=check;
    if(question!==undefined&&(!line(question,150)||++viewerQuestions>2)||
        listen!==undefined&&(typeof listen!=='boolean'||question===undefined))
      throw new Invalid('每部片最多设置两个观众问题，每题应简短且不透露答案。（提示：仅在最多 2 个关键镜头设 check.question，其余镜头不填 question）');
    if(evidence!==undefined&&(evidence!=='text'||question===undefined||listen===true))
      throw new Invalid('读字题须填写观众问题，且不能同时要求带声作答。');
    if(!Number.isInteger(frame)||frame<0||frame>=count||
        (throughFrame!==undefined&&(!Number.isInteger(throughFrame)||throughFrame<frame||throughFrame>=count)))
      throw new Invalid(`镜头「${base.title}」的验收帧和阅读保持结束帧须位于该镜头内。（提示：check.frame 与 throughFrame 均为本镜局部帧 0..${count-1}，非全片帧号）`);
    for(const goal of assigned)covered.add(goal);
    const opening=index===0&&validOpening(shot.opening)?shot.opening:null;
    const lesson=normalizeLesson(shot.lesson,index);
    return {...base,...(lesson&&{lesson}),...(opening&&{opening:{device:opening.device,frame:opening.frame,line:opening.line}}),
      goalIds:assigned,action:action.trim(),outcome:outcome.trim(),handoff:handoff.trim(),
      ...(shot.staging!=null&&{staging:normalizeStaging(shot.staging)}),
      ...(focusHandoff!==undefined&&{focusHandoff:normalizeFocusHandoff(focusHandoff)}),
      ...(actionContract!==undefined&&{actionContract:normalizeActionContract(actionContract,count,base.title)}),
      check:{frame,expect:expect.trim(),...(throughFrame!==undefined&&{throughFrame}),
        ...(readText!==undefined&&{readText:readText.trim()}),
        ...(question!==undefined&&{question:question.trim(),listen:listen===true}),...(evidence&&{evidence})}};
  });
  if(cursor!==frames)throw new Invalid(`所有镜头须覆盖 ${frames} 帧，当前共 ${cursor} 帧。`);
  const unassigned=goals?.filter(goal=>!covered.has(goal.id))??[];
  if(unassigned.length)throw new Invalid(`以下影片目标尚未落实到镜头：${unassigned.map(goal=>goal.intent.trim()).join('、')}。`);
  let risk;
  if(prototypeRisk!==undefined){
    const {shotId,fromFrame,toFrame,failure}=prototypeRisk??{};
    const shot=ordered.find(shot=>shot.id===shotId);
    const checkpoint=shot?.startFrame+shot?.check?.frame;
    if(!shot?.check?.question||!line(failure,240)||!Number.isInteger(fromFrame)||!Number.isInteger(toFrame)||
      fromFrame<0||toFrame>frames||toFrame-fromFrame<fps||toFrame-fromFrame>8*fps||
      checkpoint<fromFrame||checkpoint>=toFrame)
      throw new Invalid(`试拍须指定 1–8 秒的整片帧区间、区间内的观众验收点，以及拍错后会引起的返工。（提示：fromFrame/toFrame 为全片绝对帧且需包含 shotId 对应镜头的 check.frame，该镜头须填写 check.question）`);
    const contract=shot.actionContract;
    if(contract&&(fromFrame>shot.startFrame+contract.beforeFrame||toFrame<=shot.startFrame+contract.resultFrame))
      throw new Invalid('试拍区间须覆盖关键动作的前因、动作和结果。');
    risk={shotId,fromFrame,toFrame,failure:failure.trim(),question:shot.check.question,
      listen:shot.check.listen,expected:shot.check.expect};
  }
  return {fps,duration,shots:ordered,...(goals&&{goals:goals.map(({id,intent})=>({id,intent:intent.trim()}))}),
    ...(risk&&{prototypeRisk:risk})};
}

export function actionCheckpoints(plan,film=plan){
  if(!plan?.goals||plan.fps!==film.fps||plan.duration!==film.duration)return [];
  return plan.shots.filter(shot=>shot.actionContract).map(({id,startFrame,endFrame,action,outcome,actionContract:c})=>({
    ...(c.track?.exitEdge&&{exitAt:(endFrame-1)/film.fps}),
    ...(c.track?.partner&&{contactAt:(startFrame+(c.contactFrame??c.actionFrame))/film.fps}),
    shotId:id,subject:c.subject,cause:c.cause,action,outcome,...(c.track&&{track:c.track}),beforeAt:(startFrame+c.beforeFrame)/film.fps,
    actionAt:(startFrame+c.actionFrame)/film.fps,resultAt:(startFrame+c.resultFrame)/film.fps,
  }));
}

// Persist only the framing instructions. Blind viewing, previews and exports
// must not need the director's text or a mutable project head to draw a frame.
export function cameraBeats(plan,film=plan){
  const actions=new Map(actionCheckpoints(plan,film).map(c=>[c.shotId,c]));
  if(!actions.size)return [];
  return plan.shots.flatMap(s=>{
    const c=actions.get(s.id);
    if(!c?.track)return [];
    const {id,partner,exitEdge}=c.track;
    const restFrom=Math.max(c.resultAt,(s.startFrame+(s.check?.frame??0))/film.fps);
    const restUntil=s.check?.throughFrame===undefined?restFrom:(s.startFrame+s.check.throughFrame+1)/film.fps;
    return [{shotId:s.id,from:s.startFrame/film.fps,to:s.endFrame/film.fps,impact:c.contactAt??c.actionAt,
      beforeAt:c.beforeAt,actionAt:c.actionAt,resultAt:c.resultAt,
      ...(!exitEdge&&restUntil-restFrom>=.2-1e-8&&{restFrom,restUntil}),
      ...(c.contactAt!==undefined&&{contactAt:c.contactAt}),...(c.exitAt!==undefined&&{exitAt:c.exitAt}),
      subject:id,scale:s.staging?.scale??plan.pictures?.find(p=>p.shotId===s.id)?.scale??'medium',...(partner&&{partner}),...(exitEdge&&{exitEdge})}];
  });
}

// Reserve the outgoing result and reading hold, plus the incoming setup.
// The zero-length window is an intentional cut, with no implied animation.
export function shotHandoffs(plan){
  const {shots,fps}=plan;
  return shots.slice(0,-1).map((s,i)=>{
    const next=shots[i+1], cut=s.endFrame;
    const a=s.actionContract,b=next.actionContract,subject=a?.track?.id;
    const limit=shot=>Math.floor((shot.endFrame-shot.startFrame)*.3);
    const last=Math.max(a?.resultFrame??0,s.check?.throughFrame??s.check?.frame??0);
    const first=Math.min(b?.beforeFrame??Infinity,next.check?.frame??Infinity);
    const lead=a?.track?.exitEdge?0:Math.max(0,Math.min(Math.round(.32*fps),limit(s),cut-s.startFrame-last-1));
    const trail=Math.max(0,Math.min(Math.round(.4*fps),limit(next),first));
    const carry=subject&&!a.track.exitEdge&&subject===b?.track?.id;
    return {shotId:s.id,nextShotId:next.id,cutFrame:cut,fromFrame:cut-lead,toFrame:cut+trail,
      ...(carry&&{subject}),...(s.focusHandoff&&{focus:true})};
  });
}

export function shotPlanCheckpoints(outline,film=outline){
  if(!outline?.goals||outline.fps!==film.fps||outline.duration!==film.duration)return [];
  return outline.shots.map(({id,startFrame,check})=>({id,at:(startFrame+check.frame)/film.fps,
    ...(check.throughFrame!==undefined&&{through:(startFrame+check.throughFrame)/film.fps})}));
}

export function shotPlanReviewView(plan){
  const checkpoints=shotPlanCheckpoints(plan);
  const contracts=new Map(actionCheckpoints(plan).map(({shotId,action,outcome,...contract})=>[shotId,contract]));
  return plan.shots.map(({id,title,goalIds,action,outcome,handoff,staging,opening,lesson,focusHandoff,startFrame,endFrame,check},index)=>{
    const {at,through}=checkpoints[index];
    const need=readingFrames(check.readText,plan.fps);
    const short=need-((check.throughFrame??check.frame)-check.frame+1);
    return {id,title,goalIds,action,outcome,handoff,...(opening&&{opening}),...(lesson&&{lesson}),fromSeconds:startFrame/plan.fps,toSeconds:endFrame/plan.fps,
      ...(staging&&{staging}),...(focusHandoff&&{focusHandoff}),
      ...(contracts.has(id)&&{actionContract:contracts.get(id)}),
      check:{atSeconds:at,expect:check.expect,...(through!==undefined&&{throughSeconds:through}),
        ...(need>0&&{readText:check.readText,...(short>0&&{suggestEarlierBySeconds:+(short/plan.fps).toFixed(3)})}),
        ...(check.question&&{question:check.question,listen:check.listen}),...(check.evidence&&{evidence:check.evidence})}};
  });
}

export function shotIds(ids,plan){
  const known=new Set(plan?.shots.map(shot=>shot.id));
  if(!Array.isArray(ids)||new Set(ids).size!==ids.length||ids.some(id=>!known.has(id)))
    throw new Invalid('请选择当前分镜计划中的镜头。');
  return ids;
}

function rehearsalStatus(state,review,activities){
  if(!state.preproduction)return;
  const plan=state.shotPlan,d=state.direction;
  const shots=plan?.shots??[];
  const shot=shots.find(s=>s.id===plan?.prototypeRisk?.shotId);
  const options=d?.alternatives??[];
  const tested=options.filter(a=>d.trials?.[a.id]?.verdict==='tested').length;
  const winner=options.find(a=>a.id===d?.selection?.winner);
  const retry=options.find(a=>d.trials?.[a.id]?.verdict==='self_test_failed');
  const decision=d?.comparison?.decision;
  const reason=retry?d.trials[retry.id].issues?.[0]?.reason:decision?.reason;
  const active=activities.at(-1)?.stage;
  const label=!shot?'安排关键镜头':review?.verdict==='revise'?'修改分镜':
    review?.verdict!=='proceed'?'核对分镜':d?.risk?.shotPlanId!==plan.id?'准备试拍':
    winner?'已选'+winner.title:decision?.verdict==='needs_playback'?'请看片选一版':
    decision?.verdict==='revise'?'需要改拍':active==='testing'?'正在试拍':
    retry?'检查未通过':active==='verifying'?'独立选片':tested===options.length?'待选片':'准备试拍';
  return {label,shotId:shot?.id,title:shot?.title,tested,total:options.length,
    ...(winner&&{winner:winner.title}),...(shot&&{outcome:shot.outcome}),
    ...(!winner&&decision?.verdict==='needs_playback'&&{needsChoice:true}),
    ...(reason&&{reason})};
}

// Compare only changes tied to this exact pair. An edit can span several
// intermediate versions; never highlight the last save as the whole edit.
export function revisionWindows({state,repair,fps,duration,previousVersionId}){
  if(!(fps>0&&duration>0))return [];
  const accepted=repair?.last;
  const reviewed=accepted?.status==='accepted'&&accepted.last?.versionId===state.versionId;
  const base=reviewed?accepted.baseline?.versionId:state.history?.[0]?.versionId;
  if(!base||previousVersionId&&previousVersionId!==base)return [];
  const times=reviewed?accepted.windows:(state.impact??[]).map(([a,b])=>({from:a/fps,to:b/fps}));
  const sorted=(times??[]).filter(r=>Number.isFinite(r?.from)&&Number.isFinite(r.to))
    .map(({from,to})=>({from:Math.max(0,from),to:Math.min(duration,to)}))
    .filter(r=>r.from<r.to).sort((a,b)=>a.from-b.from);
  const ranges=[];
  for(const range of sorted){
    const last=ranges.at(-1);
    if(last&&range.from<=last.to)last.to=Math.max(last.to,range.to);
    else ranges.push(range);
  }
  return ranges.length===1&&ranges[0].from===0&&ranges[0].to>=duration-1e-6?[]:ranges;
}

export function productionView({timeline,state,evidence,job,repair,shotPlanReview,activities=[]}){
  const {fps:timelineFps,duration:timelineDuration}=timeline;
  const typed=timeline.scenePlan?.scenes;
  const outline=typed?.length?{fps:timelineFps,duration:timelineDuration,shots:typed}:state.shotPlan;
  const fps=outline?.fps??timelineFps,duration=outline?.duration??timelineDuration;
  const aligned=duration===timelineDuration&&fps===timelineFps;
  const frames=Math.round(duration*fps);
  const cuts=(state.direction?.cuts??[]).map(cut=>Math.round(cut.at*fps)).filter(frame=>frame>0&&frame<frames);
  const boundaries=[...new Set([0,...cuts,frames])].sort((left,right)=>left-right);
  const planned=outline?.shots??(cuts.length?boundaries.slice(0,-1).map((startFrame,index)=>({
    id:`cut-${startFrame}`,title:`镜头 ${index+1}`,startFrame,endFrame:boundaries[index+1],
  })):[]);
  const authored=new Set(state.shotPlan?.authored), working=new Set(state.shotPlan?.working);
  const currentJob=aligned&&job?.versionId===state.versionId&&job?.renderRecipe?.audioMixMode!=='plate'&&
    !(job.previewOnly&&job.state==='completed')?job:null;
  const currentEvidence=aligned&&evidence?.versionId===state.versionId?evidence:null;
  const review=currentEvidence?.qualityReview;
  const outlineId=state.shotPlan?.goals?state.shotPlan.id:undefined;
  const quality=review?.directionId===state.direction?.id&&review?.shotPlanId===outlineId?review:null;
  const prototype=state.direction?.prototype?.versionId===state.versionId?state.direction.prototype:null;
  const work=activities.filter(item=>item.versionId===state.versionId);
  const rehearsal=rehearsalStatus(state,shotPlanReview,work);
  const shots=planned.map(({id,title,startFrame,endFrame})=>{
    const from=startFrame/fps,to=endFrame/fps;
    const inside=at=>Number.isFinite(at)&&at>=from&&at<to;
    const overlaps=(left,right)=>left<to&&right>from;
    const samples=(currentEvidence?.productionSamples??currentEvidence?.samples??[]).filter(sample=>inside(sample.time));
    const sample=samples.reduce((best,item)=>Math.abs(item.time-(from+to)/2)<Math.abs(best.time-(from+to)/2)?item:best,samples[0]);
    const issue=shotPlanReview?.issues?.find(item=>item.shotId===id)?.reason??
      quality?.issues?.find(item=>item.action==='revise'&&(inside(item.at)||item.focusHandoff&&overlaps(item.from,item.to)))?.observation??
      currentEvidence?.issues?.find(item=>inside(item.at))?.reason??
      (currentEvidence?.verify?.verdict==='fail'?currentEvidence.verify.targets?.find(item=>inside(item.at))?.reason:null);
    const playback=quality?.verdict==='needs_playback'&&quality.windows?.some((item,index)=>overlaps(item.from,item.to)&&
      (quality.policy>=2?!passedPlaybackReview(currentEvidence,index):
        !(currentEvidence.artReview?.scope==='playback'&&currentEvidence.artReview.verdict==='pass'&&currentEvidence.artReview.reviewedAt>=quality.recordedAt)));
    const repairing=repair?.windows?.some(item=>!['accepted','abandoned'].includes(repair.status)&&overlaps(item.from,item.to));
    const active=work.findLast(({range})=>!range||(range.times?range.times.some(inside):overlaps(range.from,range.to)));
    let status='planned';
    if(currentJob?.state==='completed')status='delivered';
    else if(currentJob?.state==='running'){
      const rendered=currentJob.progress?.frames??0;
      status=rendered>=endFrame?'rendered':rendered>=startFrame?'rendering':sample?'sampled':'queued';
    }else if(repairing&&repair.status==='blocked')status='blocked';
    else if(repairing||issue||['self_test_failed','revise'].includes(prototype?.verdict)&&overlaps(state.direction.from,state.direction.to))status='rework';
    else if(playback||prototype?.verdict==='needs_playback'&&overlaps(state.direction.from,state.direction.to))status='playback';
    else if(active)status=active.stage;
    else if(id===rehearsal?.shotId&&state.direction?.comparison?.decision?.verdict==='needs_playback')status='playback';
    else if(id===rehearsal?.shotId&&state.direction?.comparison?.decision?.verdict==='revise')status='rework';
    else if(working.has(id))status='working';
    else if(sample)status='sampled';
    else if(typed?.length||authored.has(id))status='saved';
    const action=state.shotPlan?.shots.find(shot=>shot.id===id&&shot.startFrame===startFrame&&shot.endFrame===endFrame)?.action;
    return {id,title,from,to,status,...(action&&{action}),...(sample&&{sample:{image:sample.image,time:sample.time}}),...(issue&&{issue})};
  });
  return {duration,fps,aligned,shots,...(rehearsal&&{rehearsal}),sampled:shots.filter(shot=>shot.sample).length,
    ...(work.length&&{active:work.at(-1).stage}),
    ...(quality?.verdict&&{quality:quality.verdict}),...(currentEvidence?.verify?.verdict&&{verify:currentEvidence.verify.verdict})};
}

// Transient chat hints. Never persist prompts, source paths or tool output.
const toolStages=new Map(Object.entries({
  revise_film:'revision',update_requirements:'saving',prepare_film:'preparing',create_editable:'planning',animate:'drawing',direct:'planning',plan_shots:'planning',verify_shot_plan:'planning',
  save_stage:'saving',save_editable:'saving',patch_editable:'saving',edit_scene:'saving',
  inspect_editable:'sampling',quality_review:'review',verify_editable:'review',render_review_clip:'sampling',
  plan_repair:'locating',test_repair:'comparing',verify_repair:'checking',preview_repair:'comparing',
  narrate:'voice',synth_music:'music',synthesize_stems:'music',test_mix:'mix',render_editable:'export',
  attach_sources:'sources',inspect_image:'sources',inspect_reference:'sources',read_source:'sources',
}));
export function chatProduction(){
  const rows=new Map();
  function reset(session){
    rows.delete(session);
  }
  function begin(session,name,args){
    const stage=toolStages.get(name.replace(/^pixeloop_/,''));
    if(!session||!stage)return;
    const prev=rows.get(session);
    const projectId=args?.projectId;
    const same=projectId&&prev?.projectId===projectId;
    const initial=stage==='revision'||((!same||!prev.baseline)&&name.endsWith('update_requirements'));
    const baseline=initial?args?.versionId:same?prev.baseline:undefined;
    const row={stage,projectId,baseline,started:Date.now(),last:same&&!initial?prev.last:undefined};
    rows.delete(session);
    rows.set(session,row);
    if(rows.size>64)rows.delete(rows.keys().next().value);
    return result=>{
      if(rows.get(session)!==row)return;
      row.projectId=result?.projectId??projectId;
      row.finished=Date.now();
      if(result?.status==='quota_exhausted'){
        row.stage='quota';
        return;
      }
      if(!result||result.error||['failed','incomplete','export_failed','superseded'].includes(result.status)){
        row.stage='interrupted';
        return;
      }
      row.last=stage;
      row.stage=result.status==='delivered'?'done':result.status==='revise'||result.verdict==='revise'?'revision':'waiting';
    };
  }
  function read(session,project){
    const row=rows.get(session);
    if(!row||Date.now()-(row.finished??row.started)>30*60*1000)return;
    const bound=!!row.projectId&&row.projectId===project?.projectId;
    const previous=bound&&row.baseline&&row.baseline===project.versionId;
    return {stage:row.stage,last:row.last,bound,...(previous&&{previous:true}),updated:row.finished??row.started};
  }
  function amended(session,project){
    const row=rows.get(session);
    if(row&&project?.projectId&&row.projectId===project.projectId){
      row.baseline=project.versionId;
      if(['waiting','done','interrupted','quota'].includes(row.stage))row.stage='revision';
    }
  }
  return {begin,read,reset,amended};
}
