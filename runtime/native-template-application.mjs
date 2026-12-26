export {creationFormat} from './creation-format.mjs';
import {hash,Invalid} from './domain.mjs';
import {randomUUID} from 'node:crypto';
import {normalizeShotPlan,retimeAction} from './composition-production.mjs';
import {materializeNativeTemplate,nativeTemplateList,recommendNativeTemplate,retimeNativeTemplatePlan,templateReuseScope} from './composition-templates.mjs';
import {clearUnusedTemplateMusic,prepareTemplateMusic} from './composition-template-music.mjs';

export function chooseNativeTemplate(brief,settings,requested){
  if(settings.templateMode==='free'||/(?:自由创作|不要用模板|不用模板|无模板|no template|without a template)/iu.test(brief))return null;
  const selected=settings.templateId??requested;
  const choice=selected?{templateId:selected,reason:settings.templateId?'已选模板':'导演选择'}:recommendNativeTemplate(brief);
  if(!choice)return null;
  const descriptor=nativeTemplateList().find(item=>item.id===choice.templateId);
  if(!descriptor)throw new Invalid('找不到已选制作模板。');
  return {id:descriptor.id,name:descriptor.name,version:descriptor.version,reason:choice.reason,
    ...(!settings.templateId&&templateReuseScope(descriptor.id,brief)),
    fields:{...settings.templateFields,...(settings.closingLine&&{closingLine:settings.closingLine})}};
}

function fitPlanShot(shot,frames){
  if(shot.frames===frames)return shot;
  const at=n=>Math.max(0,Math.min(frames-1,Math.round(n*(frames-1)/Math.max(1,shot.frames-1))));
  return {...shot,frames,check:{...shot.check,frame:at(shot.check.frame),
    ...(shot.check.throughFrame!==undefined&&{throughFrame:at(shot.check.throughFrame)})},
    ...(shot.actionContract&&{actionContract:retimeAction(shot.actionContract,shot.frames,frames)})};
}

function combinedPlan(compiled,composition,state,partial){
  const previous=state.shotPlan;
  const compiledIds=new Set(compiled.scenes.map(s=>s.id));
  const materialized=retimeNativeTemplatePlan(compiled.plan,composition.scenes.filter(s=>compiledIds.has(s.id)));
  const current=new Map(materialized.shots.map(s=>[s.id,s]));
  const original=new Map(previous?.shots.map(s=>[s.id,s]));
  const goals=partial&&previous?.goals?[...previous.goals]:[];
  // A full-film template owns its goals. A reused shot joins the existing film's goals.
  if(!goals.length)goals.push(...compiled.plan.goals);
  const fallback=goals[0].id;
  let questionSlots=2-(partial?composition.scenes.filter(s=>!current.has(s.id)&&original.get(s.id)?.check?.question).length:0);
  const shots=composition.scenes.map((scene,i)=>{
    const added=current.get(scene.id);
    if(added){
      const match=partial&&previous?.goals?original.get(scene.id)?.goalIds??[fallback]:added.goalIds;
      const check={...added.check};
      if(check.question&&questionSlots--<=0){
        delete check.question;delete check.listen;delete check.evidence;
      }
      return {...added,check,goalIds:match};
    }
    const old=original.get(scene.id);
    if(old?.check)return fitPlanShot(old,scene.frames);
    const outcome=scene.caption||scene.lines?.[0]||scene.title;
    return {id:scene.id,title:scene.title.slice(0,100),frames:scene.frames,goalIds:[fallback],action:scene.title,
      outcome:outcome.slice(0,240),handoff:composition.scenes[i+1]?.title??'停留展示结果',
      check:{frame:scene.frames-1,expect:outcome.slice(0,240)}};
  });
  const used=new Set(shots.flatMap(s=>s.goalIds));
  const outline=normalizeShotPlan({duration:composition.duration,fps:composition.fps,shots,goals:goals.filter(g=>used.has(g.id))});
  const unchanged=id=>partial&&!current.has(id)&&shots.some(s=>s.id===id);
  return {...outline,id:hash(outline),working:(previous?.working??[]).filter(unchanged),
    authored:[...(previous?.authored??[]).filter(unchanged),...current.keys()]};
}

function compileSelection(timeline,state,request,sceneId,duration){
  const templateId=request.templateId??state.templateChoice?.id;
  const fields={...(state.templateChoice?.id===templateId&&state.templateChoice.fields),...request.fields};
  return materializeNativeTemplate({templateId,role:request.role,sceneId,
    film:{...timeline,title:state.title,assets:state.assets,duration},brief:state.requirements,fields});
}

export function plannedTemplateDraft(timeline,state,request){
  const plan=state.shotPlan,existing=timeline.scenes??[];
  if(!request.role||!plan?.shots.some(shot=>!existing.some(scene=>scene.id===shot.id)))return;
  const shot=plan.shots.find(shot=>shot.id===request.applyTo);
  if(!shot||request.after!==undefined||request.sceneId!==undefined&&request.sceneId!==shot.id||
      request.frames!==undefined&&request.frames!==shot.frames)
    throw new Invalid('请用 applyTo 指定当前分镜计划中的镜头，保留其编号与帧数。',409);
  const compiled=compileSelection({...timeline,fps:plan.fps},state,request,shot.id,shot.frames/plan.fps);
  const templateShot={planId:plan.id,applyTo:shot.id,templateId:compiled.templateId,role:request.role,
    fields:request.fields??{},...(request.musicPath&&{musicPath:request.musicPath})};
  return {status:'planned_shot_draft',scene:compiled.scenes[0],templateShot,
    slot:{startFrame:shot.startFrame,endFrame:shot.endFrame,fps:plan.fps},
    next:'Submit templateShot in pixeloop_save_scenes.templateShots and other newly authored scenes in scenes. Previously saved scenes are reused. Cover every planned slot. Music is bound to the assembled timeline when saved.'};
}

export async function stagePlannedTemplates({dir,timeline,state,scenes,templateShots,backend,signal}){
  const plan=state.shotPlan;
  if(!Array.isArray(templateShots)||!templateShots.length||!plan||templateShots.some(slot=>slot?.planId!==plan.id))
    throw new Invalid('分镜计划已变动，请为当前计划重新取得模板镜头草稿。',409);
  const slots=new Map(templateShots.map(slot=>[slot.applyTo,slot]));
  const supplied=new Map(scenes.map(scene=>[scene?.id,scene]));
  const existing=new Map((timeline.scenes??[]).map(scene=>[scene.id,scene]));
  const planned=new Set(plan.shots.map(s=>s.id));
  if(slots.size!==templateShots.length||supplied.size!==scenes.length||
      [...slots].some(([id,value])=>!value.role||!value.templateId||supplied.has(id))||
      [...slots.keys(),...supplied.keys(),...existing.keys()].some(id=>!planned.has(id)))
    throw new Invalid('请为计划中的每个编号提交一个镜头或模板草稿，并保留已保存镜头。');
  if(plan.fps!==timeline.fps&&(existing.size||timeline.avCues?.length||timeline.soundScore||timeline.soundBindings?.length||
      timeline.audio?.some(t=>t.cue!==undefined)))
    throw new Invalid('已有按帧放置的镜头或音画，请先对齐工程和分镜计划的帧率。',409);
  const ordered=plan.shots.map(shot=>{
    const scene=supplied.get(shot.id)??existing.get(shot.id)??(slots.has(shot.id)?{id:shot.id,title:shot.title,frames:shot.frames}:null);
    if(!scene)throw new Invalid('尚缺计划镜头「'+shot.title+'」（'+shot.id+'）。请补齐后一起保存。',409);
    if(scene.frames!==shot.frames)throw new Invalid('请保留计划镜头「'+shot.title+'」的 '+shot.frames+' 帧。',409);
    return scene;
  });
  let composition={...timeline,scenes:ordered,fps:plan.fps,duration:plan.duration},shotPlan=plan;
  const sceneIds=[],addedAssets=[],timings=[];
  for(const shot of plan.shots.filter(shot=>slots.has(shot.id))){
    const {templateId,role,fields,musicPath}=slots.get(shot.id);
    const staged=await stageNativeTemplate({dir,timeline:composition,state:{...state,shotPlan,assets:[...state.assets,...addedAssets]},
      request:{templateId,role,fields,musicPath,applyTo:shot.id},backend,signal});
    composition=staged.composition;shotPlan=staged.shotPlan;
    addedAssets.push(...staged.addedAssets);sceneIds.push(shot.id);
    if(staged.timing)timings.push(staged.timing);
  }
  return {composition,sceneIds,addedAssets,shotPlan:{...shotPlan,working:[],authored:ordered.map(scene=>scene.id)},
    ...(timings.length&&{timing:timings})};
}

export async function stageNativeTemplate({dir,timeline,state,request,backend,signal}){
  const templateId=request.templateId??state.templateChoice?.id;
  const descriptor=nativeTemplateList().find(t=>t.id===templateId);
  if(!descriptor)throw new Invalid('请选择一个有效的制作模板。');
  const existing=timeline.scenes??[],partial=!!request.role;
  if(!partial&&(request.after!==undefined||request.applyTo!==undefined||request.sceneId!==undefined||request.frames!==undefined))
    throw new Invalid('使用镜头位置或局部帧数时，请指定模板镜头角色。');
  if(!partial&&(existing.length||state.shotPlan?.shots?.length)&&request.replaceExisting!==true)
    throw new Invalid('当前已有分镜。可仅使用一个模板镜头，或明确替换整套分镜。',409);
  if(request.after!==undefined&&request.applyTo!==undefined)throw new Invalid('请只选择插入位置或要替换的镜头。');
  const target=request.applyTo??request.after;
  const index=target!==undefined?existing.findIndex(s=>s.id===target):existing.length-1;
  if(target!==undefined&&index<0)throw new Invalid('找不到目标镜头。',404);
  if(request.applyTo&&(request.sceneId&&request.sceneId!==request.applyTo||request.frames&&request.frames!==existing[index].frames))
    throw new Invalid('原位应用须保留镜头编号和时长。');
  if(partial&&!request.applyTo&&index<existing.length-1&&(timeline.audio?.length||timeline.avCues?.length||timeline.soundScore))
    throw new Invalid('此位置之后有按时间放置的音画。请原位替换目标镜头，或在末尾追加。');
  const id=request.applyTo??request.sceneId??(partial?randomUUID():undefined);
  if(partial&&!request.applyTo&&id&&existing.some(s=>s.id===id))throw new Invalid('镜头编号已使用。');
  const frames=request.applyTo?existing[index].frames:request.frames??Math.max(timeline.fps,Math.round(timeline.fps*descriptor.duration/descriptor.roles.length));
  if(partial&&(!Number.isInteger(frames)||frames<timeline.fps))throw new Invalid('模板镜头至少需要一秒，请填写整数帧。');
  const compiled=compileSelection(timeline,state,request,id,partial?frames/timeline.fps:timeline.duration);
  if(!compiled.scenes?.length)throw new Invalid('模板未生成镜头。');
  const scenes=partial?[...existing]:[...compiled.scenes];
  if(partial){
    if(request.applyTo){
      const old=existing[index];
      scenes[index]={...Object.fromEntries(['caption','narration','voiceover','voice','cues','refs'].filter(k=>old[k]!==undefined).map(k=>[k,old[k]])),...compiled.scenes[0]};
    }else scenes.splice(index+1,0,...compiled.scenes);
  }
  const template={id:templateId,version:descriptor.version,name:descriptor.name,roles:compiled.scenes.map(s=>s.id)};
  const produced={...timeline,scenes,duration:scenes.reduce((n,s)=>n+s.frames,0)/timeline.fps,
    brand:{...compiled.brand,...timeline.brand},domain:timeline.domain??compiled.domain,
    ...(!partial?{template,templateUses:undefined}:{}),
    ...(partial&&{templateUses:{...timeline.templateUses,[compiled.scenes[0].id]:{id:templateId,role:request.role,version:descriptor.version}}})};
  const musical=templateId==='abstract-mv'||templateId==='lyric-cards';
  if(musical&&state.templateSoundtrack==='none'&&!timeline.audio?.some(t=>t.role==='music')&&!request.musicPath)
    throw new Invalid('音乐模板需要音轨。可选择本机合成配乐或已导入的音乐。');
  const music=musical?await prepareTemplateMusic({root:dir,templateId,composition:produced,assets:state.assets,
    ffmpeg:backend.ffmpeg,python:backend.python,signal,musicPath:request.musicPath,...(partial&&{sceneIds:compiled.scenes.map(s=>s.id)})}):null;
  const composition=music?.composition??clearUnusedTemplateMusic(produced);
  return {composition,addedAssets:music?.addedAssets??[],shotPlan:combinedPlan(compiled,composition,state,partial),
    template,sceneIds:compiled.scenes.map(s=>s.id),timing:music?.timing};
}
