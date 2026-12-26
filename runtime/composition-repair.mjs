import { hash, Invalid } from './domain.mjs';
import { sceneImpact } from './composition-scenes.mjs';
import { validTasteTarget } from './composition-taste.mjs';

export const repairLimits = Object.freeze({ attempts: 2 });
export const repairAudio = Object.freeze({rate:48000,channels:2});
export const repairEvidencePolicy=8;
const modalities = new Set(['picture','sound','both']);
const categories = new Set(['opening','composition','transition','rhythm','sound','ending','facts','structure']);
const inRanges = (frame,ranges) => ranges.some(({start,end})=>frame>=start&&frame<end);

function mergeRanges(ranges) {
  const result=[];
  for(const item of [...ranges].sort((a,b)=>a.start-b.start)){
    const latest=result.at(-1);
    if(latest&&latest.end>=item.start)latest.end=Math.max(latest.end,item.end);
    else result.push({...item});
  }
  return result;
}

export function tasteProofFrames({frame,start,end},fps){
  const offset=Math.max(1,Math.round(.22*fps));
  return [...new Set([Math.max(start,frame-offset),frame,Math.min(end-1,frame+offset)])];
}

export function repairScope(film,findings){
  const total=Math.round(film.duration*film.fps);
  const targets=[];
  for(const finding of findings){
    if(!finding||!modalities.has(finding.channel)||!Number.isFinite(finding.at)||finding.at<0||finding.at>=film.duration||
       typeof finding.criterion!=='string'||!finding.criterion.trim())
      throw new Invalid('返工项须包含片内时间、画面或声音范围，以及可复验的目标。');
    const frame=Math.floor(finding.at*film.fps+1e-8);
    const scene=film.scenePlan?.scenes.find(item=>frame>=item.startFrame&&frame<item.endFrame);
    const explicit=finding.from!==undefined||finding.to!==undefined;
    if(explicit&&(!Number.isFinite(finding.from)||!Number.isFinite(finding.to)||
      finding.from<0||finding.to>film.duration||finding.from>finding.at||finding.to<=finding.at))
      throw new Invalid('返工区间必须包含问题时间点，并处于影片内。');
    const radius=Math.ceil(film.fps);
    const start=explicit?Math.floor(finding.from*film.fps+1e-8):scene?.startFrame??Math.max(0,frame-radius);
    const end=explicit?Math.ceil(finding.to*film.fps-1e-8):scene?.endFrame??Math.min(total,frame+radius+1);
    const requiredChange=finding.requiredChange??finding.channel;
    if(requiredChange!==finding.channel&&!(finding.channel==='both'&&['picture','sound','either'].includes(requiredChange)))
      throw new Invalid('修订须发生在允许的画面或声音范围内。');
    const observe=finding.observe??(finding.channel==='picture'?(finding.factCorrection||finding.expectedText?'text':'frames'):'playback');
    if(!['frames','text','playback'].includes(observe)||finding.channel==='sound'&&observe!=='playback')
      throw new Invalid('请为声音修订选择带声播放核验。');
    if(finding.expectedText!==undefined&&(finding.channel==='sound'||typeof finding.expectedText!=='string'||
        !finding.expectedText.trim()||finding.expectedText.length>240))
      throw new Invalid('要核对的屏幕原文须在 240 字以内，并指定画面时窗。');
    if(finding.lockOutsideAt!==undefined&&(typeof finding.lockOutsideAt!=='boolean'||!finding.region))
      throw new Invalid('保护框外画面需要先指定选区。');
    let region;
    if(finding.region!==undefined){
      const {x,y,width,height}=finding.region??{};
      if(!['picture','both'].includes(requiredChange)||![x,y,width,height].every(Number.isFinite)||
         x<0||y<0||width<=0||height<=0||x+width>1+1e-10||y+height>1+1e-10||
         width*film.width<1||height*film.height<1)
        throw new Invalid('选区须在画面内，宽高至少为一个像素，并且要求画面发生变化。');
      region={x,y,width,height};
    }
    const correction=finding.factCorrection;
    if(correction&&(finding.category!=='facts'||!Object.hasOwn(film.facts??{},correction.key)||
        !(typeof correction.value==='number'&&Number.isFinite(correction.value)||typeof correction.value==='string'&&correction.value.length<=200)))
      throw new Invalid('事实订正须指定现有事实字段和用户确认的新值。');
    if(finding.taste!==undefined&&(!validTasteTarget(finding.taste)||
        (finding.taste.kind==='spoken-copy'?finding.channel!=='both':finding.channel!=='picture')))
      throw new Invalid('构图或文案改进须绑定上一版本审片的画面证据。');
    targets.push({start,end,frame,channel:finding.channel,requiredChange,observe,category:categories.has(finding.category)?finding.category:'other',
      ...(observe==='playback'&&['silent','sound'].includes(finding.viewerMode)&&{viewerMode:finding.viewerMode}),
      ...(correction&&{factCorrection:{key:correction.key,value:correction.value}}),
      ...(finding.expectedText!==undefined&&{expectedText:finding.expectedText.trim()}),
      ...(region&&{region,...(finding.lockOutsideAt&&{lockOutsideAt:true})}),
      ...(finding.taste&&{taste:finding.taste}),
      ...(['pace','pause','sync','mix'].includes(finding.speechKind)&&{speechKind:finding.speechKind}),
      criterion:finding.criterion.trim().slice(0,420)});
  }
  const picture=mergeRanges(targets.filter(item=>item.channel!=='sound').map(({start,end})=>({start,end})));
  const sound=mergeRanges(targets.filter(item=>item.channel!=='picture').map(({start,end})=>({start,end})));
  const probes=Array.from({length:total},(_,frame)=>frame);
  const required=targets.filter(t=>t.taste&&t.taste.kind!=='spoken-copy').flatMap(t=>tasteProofFrames(t,film.fps));
  const illustration=[...new Set([...targets.map(t=>t.frame),...required,...targets.map(t=>t.start),...targets.map(t=>t.end-1)])];
  illustration.length=Math.min(illustration.length,Math.max(12,new Set([...targets.map(t=>t.frame),...required]).size));
  return {total,fps:film.fps,targets,picture,sound,probes,illustration,fullResolution:true,coverage:'every_frame'};
}

export function repairCandidateProbes(scope,before,after,{everyFrame=false}={}){
  if(everyFrame||!before.scenePlan||!after.scenePlan||
    before.soundBindings?.length||after.soundBindings?.length)return scope.probes;
  const {scenes:original,...beforePlan}=before.scenePlan;
  const {scenes:candidate,...afterPlan}=after.scenePlan;
  if([...original,...candidate].some(scene=>scene.asset||scene.operation?.resultAsset)||hash(beforePlan)!==hash(afterPlan)||
    before.captionPunctuation!==after.captionPunctuation||hash(before.facts??null)!==hash(after.facts??null)||
    hash(before.palette??null)!==hash(after.palette??null))return scope.probes;
  const affected=sceneImpact(before.scenePlan,after.scenePlan);
  if(!affected)return scope.probes;
  for(const range of affected){
    for(const [index,scene] of candidate.entries()){
      if(scene.startFrame<range[0]||scene.startFrame>range[1])continue;
      const prior=original[index];
      const linked=scene.link.type!=='cut'||prior?.link.type!=='cut'||scene.layout==='receiver'||prior?.layout==='receiver';
      if(linked)range[1]=Math.max(range[1],scene.endFrame);
    }
  }
  const guards=new Set([0,scope.total-1,...scope.illustration]);
  for(const {startFrame,endFrame,fade,link} of [...original,...candidate]){
    for(const frame of [startFrame-1,startFrame,startFrame+Math.max(fade,link.frames)-1,endFrame-1,endFrame])guards.add(frame);
  }
  return scope.probes.filter(frame=>guards.has(frame)||affected.some(([start,end])=>frame>=start&&frame<end));
}

// Check every disputed guard, including those beyond the 16-item UI summary.
// A crop lock can lie inside an otherwise editable frame.
export function disputedFrames(scope,before,after){
  const locked=new Set(scope.targets.filter(t=>t.lockOutsideAt).map(t=>t.frame));
  return scope.probes.filter((frame,i)=>{
    const a=before[i],b=after[i];
    if(!inRanges(frame,scope.picture)&&a.digest!==b.digest)return true;
    return locked.has(frame)&&(!a.regions?.outside||a.regions.outside!==b.regions?.outside);
  });
}

export function compareRepair(scope,before,after){
  const outside=[];
  const changedPicture=new Set();
  for(let index=0;index<scope.probes.length;index++){
    const frame=scope.probes[index];
    if(before.frames[index].digest===after.frames[index].digest)continue;
    changedPicture.add(frame);
    if(!inRanges(frame,scope.picture))outside.push({channel:'picture',frame});
  }
  const changedSound=new Set();
  const sampleCount=before.pcm===after.pcm?0:Math.max(before.pcm.length,after.pcm.length)/4;
  for(let sample=0;sample<sampleCount;sample++){
    const at=sample*4;
    const left=at<before.pcm.length?before.pcm.readFloatLE(at):0;
    const right=at<after.pcm.length?after.pcm.readFloatLE(at):0;
    const frame=Math.min(scope.total-1,Math.floor(sample*scope.fps/(repairAudio.rate*repairAudio.channels)));
    if(Math.abs(left-right)<=.00001||changedSound.has(frame))continue;
    changedSound.add(frame);
    if(!inRanges(frame,scope.sound))outside.push({channel:'sound',frame});
  }
  const proof=new Map(after.frames.filter(f=>f.matched).map(f=>[f.frame,f.matched]));
  const regionChecks=[];
  const regionsPerFrame=new Map();
  const protectedFrames=new Set();
  const missing=scope.targets.filter(({start,end,channel,requiredChange,expectedText,frame,region,lockOutsideAt},target)=>{
    if(region){
      const index=scope.probes.indexOf(frame);
      const a=before.frames[index]?.regions,b=after.frames[index]?.regions;
      const slot=regionsPerFrame.get(frame)??0;
      regionsPerFrame.set(frame,slot+1);
      const changed=!!(a?.inside?.[slot]&&b?.inside?.[slot]&&a.inside[slot]!==b.inside[slot]);
      const preserved=!!(a?.outside&&a.outside===b?.outside);
      regionChecks.push({target,frame,region,changed,...(lockOutsideAt&&{preserved})});
      if(lockOutsideAt&&!preserved&&!protectedFrames.has(frame)){
        protectedFrames.add(frame);
        outside.push({channel:'picture',frame,reason:'指定帧的选区外画面发生变化或缺少证据'});
      }
      if(!changed)return true;
    }
    if(expectedText&&!proof.get(frame)?.includes(expectedText))return true;
    const range=[{start,end}];
    const visual=channel!=='sound'&&[...changedPicture].some(frame=>inRanges(frame,range));
    const audible=channel!=='picture'&&[...changedSound].some(frame=>inRanges(frame,range));
    switch(requiredChange??(channel==='both'?'either':channel)){
      case 'picture':return !visual;
      case 'sound':return !audible;
      case 'both':return !visual||!audible;
      default:return !visual&&!audible;
    }
  });
  return {outside:outside.slice(0,16),outsideCount:outside.length,missing,...(regionChecks.length&&{regionChecks}),
    changes:{picture:changedPicture.size,sound:changedSound.size},
    signature:hash([scope.probes,after.frames.map(frame=>frame.digest),after.audioDigest])};
}

export function protectedReviewData(before,after,scope){
  const issues=[];
  const floor=time=>Math.floor(time*scope.fps+1e-8);
  const end=time=>Math.ceil(time*scope.fps-1e-8);
  const allowed=new Map(scope.targets.filter(t=>t.factCorrection).map(t=>[t.factCorrection.key,t.factCorrection.value]));
  const expected={...before.facts,...Object.fromEntries(allowed)};
  if(Object.keys(expected).length!==Object.keys(after.facts).length||
     Object.entries(expected).some(([key,value])=>after.facts[key]!==value))
    issues.push(allowed.size?'工程事实与已确认的订正不符，或包含其他字段改动。':'工程事实被改写。如需订正，请在返工项中指定事实字段及用户确认的新值。');
  const checks=film=>film.factChecks.filter(item=>!inRanges(floor(item.at),scope.picture));
  if(hash(checks(before))!==hash(checks(after)))issues.push('范围外的事实检查点被改写。');
  const captions=film=>(film.captionChecks?.cues??[]).filter(cue=>
    !scope.picture.some(range=>range.start<=floor(cue.start)&&range.end>=end(cue.end)));
  if(hash(captions(before))!==hash(captions(after)))issues.push('范围外或跨边界的字幕被改写。');
  if(before.captionChecks&&!after.captionChecks)issues.push('原版本的整片字幕验收被移除。');
  if(before.captionChecks&&after.captionChecks&&before.captionChecks.minFontSize>after.captionChecks.minFontSize)
    issues.push('原版本的字幕字号门槛被降低。');
  for(const range of scope.picture){
    const within=cue=>range.start<=floor(cue.start)&&range.end>=end(cue.end);
    const previous=(before.captionChecks?.cues??[]).filter(within);
    const current=(after.captionChecks?.cues??[]).filter(within);
    const protectedCue=cue=>cue.minReadableSeconds!==undefined||cue.visualSubject!==undefined;
    if(previous.filter(protectedCue).some(cue=>!current.some(item=>item.start<cue.end&&item.end>cue.start&&
      (cue.minReadableSeconds===undefined||item.minReadableSeconds>=cue.minReadableSeconds)&&
      (cue.visualSubject===undefined||item.visualSubject===cue.visualSubject&&item.visualPhrase===cue.visualPhrase)))){
      issues.push('返工范围内的字幕完整阅读时长或画面主体关联被削弱。');
    }
    if(previous.some(cue=>!current.some(item=>item.start<cue.end&&item.end>cue.start))){
      issues.push('返工范围内有原字幕失去对应的验收点。');break;
    }
  }
  if(before.factChecks.some(check=>!after.factChecks.some(item=>item.key===check.key&&item.marker===check.marker)))
    issues.push('原版本的事实检查标记被移除。');
  return issues;
}
