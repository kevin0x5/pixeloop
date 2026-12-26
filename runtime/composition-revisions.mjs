import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {hash,Invalid} from './domain.mjs';
import {reactsToMix} from './sound-motion.mjs';
import {normalizeShotPlan} from './composition-production.mjs';

// The player displays one-based frame numbers. Only use desktop anchors
// when seconds and frame number still agree on the current time base.
export function commentTargets(text,{fps,duration},shots=[]){
  if(!(fps>0&&duration>0)||typeof text!=='string')return [];
  const begin=text.lastIndexOf('请一次修改以下 ');
  if(begin<0)return [];
  const notes=text.slice(begin);
  const targets=new Map();
  for(const match of notes.matchAll(/^• (\d+(?:\.\d+)?) 秒（第 (\d+) 帧）/gmu)){
    const frame=Number(match[2])-1;
    if(frame<0||frame>=Math.round(fps*duration)||Math.abs(+match[1]-frame/fps)>.000051)continue;
    const shot=shots.find(s=>frame>=s.startFrame&&frame<s.endFrame);
    targets.set(frame,{frame,seconds:frame/fps,...(shot&&{shotId:shot.id})});
  }
  return [...targets.values()].sort((a,b)=>a.frame-b.frame);
}

// A saved library name is independent of the text on screen. Only follow an
// unambiguous naming instruction when the existing name belongs to the subject.
export function revisionTitle(state,feedback,explicit){
  if(explicit!==undefined){
    if(typeof explicit!=='string'||!explicit.trim()||explicit.trim().length>100||/[\x00-\x1f]/.test(explicit))
      throw new Invalid('请提供 1–100 个字符的作品名。');
    return explicit.trim();
  }
  const requests=[];
  const named=/(?:^|[\s，,。；;！!：:])(?:请)?(?:把|将)?(作品名(?:称)?|工程名(?:称)?|片名|影片名称|活动名(?:称)?|品牌名(?:称)?|产品名(?:称)?)\s*(?:(?:从|由)\s*[「《“"]([^」》”"\n]{1,80})[」》”"]\s*)?(?:改为|改成|改叫|换成|更名为|定为|调整为)\s*(?:[「《“"]([^」》”"\n]{1,80})[」》”"]|([\p{L}\p{N}·-]{2,32})(?=$|[，,。；;！!\n]))/gu;
  for(const [,kind,from,quoted,plain] of feedback.matchAll(named))
    requests.push({project:/^(作品|工程|片名|影片)/.test(kind),from,name:(quoted??plain).trim()});
  for(const [,kind,from,name] of feedback.matchAll(/(?:^|[.!?\n]\s*)rename (?:the )?(project|film|event|brand|product) (?:from "([^"\n]{1,80})" )?to "([^"\n]{1,80})"/giu))
    requests.push({project:/project|film/i.test(kind),from,name:name.trim()});
  if(requests.length!==1)return;
  const [{project,from,name}]=requests;
  if(!name||/[\x00-\x1f]/.test(name))return;
  if(project)return !from||state.title===from?name:undefined;
  if(state.titlePinned)return;
  const prefix=state.title.split(/\s*[·｜|：:—]\s*/u)[0].trim();
  if(!prefix||(from&&from!==prefix)||!state.requirements.includes(prefix))return;
  const next=name+state.title.slice(prefix.length);
  if(next.length<=100)return next;
}

// Only share annotations across versions whose edits are confined to sound.
// A new cut, a restoration or a motion driver always starts a new lineage.
export async function soundOnlyRevision({state,baseVersionId,details,checked,before,after}){
  if(baseVersionId!==state.versionId||details.restoredContext||details.shotPlan||details.requirements||
      checked.soundBindings?.length||reactsToMix(checked)||checked.frameMode==='replay'||
      !details.changes.every(([key])=>key==='composition.json'||/^assets\/[^/]+\.(?:wav|mp3|m4a|aac|flac|ogg)$/iu.test(key)))return false;
  const raw=async root=>JSON.parse(await readFile(join(root,'composition.json'),'utf8'));
  const [prev,next]=await Promise.all([raw(before),raw(after)]);
  const visual=({audio,studioScore,studioAmbience,narrationPriority,...rest})=>rest;
  if(hash(visual(prev))!==hash(visual(next)))return false;
  if(checked.scenePlan)return true;
  if(!state.illustrated)return false;
  const paint=await readFile(join(after,'paint.js'),'utf8').catch(()=>null);
  // The stage host exposes audio cues and analysis on window. Custom code can
  // use these to drive pixels even when the timeline has no declared binding.
  return !!paint&&!/pixeloop(?:Audio|Sound|Cues|Captions)|\b(?:window|globalThis|self|document|fetch|eval|Function|import)\b/.test(paint);
}

export function annotationKey(state,timeline){
  const shots=state.shotPlan?.shots?.map(s=>[s.id,s.startFrame,s.endFrame]);
  return hash([state.pictureVersion??state.versionId,timeline.fps,timeline.duration,shots]);
}

// Match only literal copy that the previous board actually identified. Changes
// to code, identifiers, timing, movement or rehearsal contracts are never inferred.
export function revisedBoard(state,before,after){
  const plan=state.shotPlan;
  if(!state.illustrated||!plan?.goals||plan.prototypeRisk||state.direction||state.preproduction||
      !plan.review||plan.shots.some(s=>s.actionContract)||!before||!after)return;
  const strings=source=>{
    const values=[];
    const pattern=source.replace(/(["'])([^"'\n\\]{1,200})\1/gu,(_,quote,text)=>{
      values.push(text);return quote+'\0'+quote;
    });
    return {pattern,values};
  };
  const a=strings(before),b=strings(after);
  if(a.pattern!==b.pattern||a.values.length!==b.values.length)return;
  const replacements=new Map();
  for(let i=0;i<a.values.length;i++){
    const from=a.values[i],to=b.values[i];
    if(from===to)continue;
    if(!to.trim()||!plan.shots.some(s=>s.check?.readText?.includes(from)||s.opening?.line===from)||
       replacements.has(from)&&replacements.get(from)!==to)return;
    replacements.set(from,to);
  }
  if(!replacements.size||replacements.size>40)return;
  for(const [key] of replacements)if(a.values.some((v,i)=>v===key&&b.values[i]===v))return;
  const needles=[...replacements.keys()].sort((x,y)=>y.length-x.length);
  const swap=text=>{
    if(typeof text!=='string')return text;
    let s='';
    for(let i=0;i<text.length;){
      const key=needles.find(k=>text.startsWith(k,i));
      if(!key){s+=text[i++];continue;}
      s+=replacements.get(key);i+=key.length;
    }
    return s;
  };
  const update=(node,fields)=>node&&Object.fromEntries(Object.entries(node).map(([k,v])=>[k,fields.includes(k)?swap(v):v]));
  const goals=plan.goals.map(g=>({...g,intent:swap(g.intent)}));
  const shots=plan.shots.map(s=>({...update(s,['title','action','outcome','handoff']),
    staging:update(s.staging,['focus']),opening:update(s.opening,['line','frame']),check:update(s.check,['readText','expect','question'])}));
  try{
    const outline=normalizeShotPlan({fps:plan.fps,duration:plan.duration,goals,shots});
    if(hash(outline)===plan.id)return;
    // Review receives both representations. Rebuild the copy from the same
    // normalized shots, retaining chosen lenses, framing and learned recipes.
    const updated=new Map(outline.shots.map(s=>[s.id,s]));
    const pictures=plan.pictures?.map(p=>{
      const shot=updated.get(p.shotId);
      return shot?{...p,subject:shot.staging?.focus??shot.title,result:shot.outcome}:p;
    });
    return {...plan,...outline,pictures,id:hash(outline),review:undefined};
  }catch(error){
    if(!(error instanceof Invalid))throw error;
    // Longer text can require a new reading window. Keep formal review pending.
  }
}
