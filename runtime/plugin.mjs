import { readFile } from 'node:fs/promises';
import { resolve,join } from 'node:path';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { Store } from './store.mjs';
import { Renderer } from './render.mjs';
import { Agents, S } from './agents.mjs';
import { Queue } from './loop.mjs';
import { createHttp } from './http.mjs';
import { attachDesktopBridge } from './desktop-bridge.mjs';
import { createDesktopActions } from './desktop-actions.mjs';
import {productionFeedback} from './production-feedback.mjs';
import {chatProduction} from './composition-production.mjs';
import { NativeComposition } from './native-composition.mjs';
import { registerCompositionTools, singleSceneBrief } from './composition-tools.mjs';
import { createNarrationPlanner } from './narration-plan.mjs';
import { isId } from './domain.mjs';

export const name='pixeloop';

// Keep the desktop wire value numeric. Project files and older callers
// continue to use a suffixed resolution string.
export function desktopVideoArgs(args){
  return [720,1080].includes(args.resolution)?{...args,resolution:args.resolution+'p'}:args;
}

export function illustratedStart(text){
  return /pixeloop/i.test(text)&&
    /(?:做|制作|生成|创作|新建|create|make|animate|produce)/i.test(text)&&
    /动画|动效|视频|短片|animation|video|film/i.test(text)&&
    /科普|讲解|多镜|分镜|转场|切镜|[两二三四五六七八九十\d]+\s*个?\s*(?:连续)?镜头|explainer|multiple shots|\b(?:two|three|four|five|\d+)\s+(?:continuous\s+)?shots\b|multi[- ]shot|storyboard/i.test(text)&&
    !/修改|继续|工程|已有|上一版|重做|模板|附件|录音|照片|图片|素材文件|3D|三维|配音文件|[.](?:mp3|mp4|wav|m4a|png|jpg|jpeg)\b|edit\b|revise|template|attachment|recording|existing/i.test(text);
}
export const inject=['agents','tools','subagents','llm','attachments'];

// Only report installed integrations. Opening video settings must never
// read private memories or enumerate tracks in the background.
export async function desktopIntegrations(home=process.env.DSH_HOME??join(homedir(),'.dsh')){
  try {
    const manifest=JSON.parse(await readFile(join(home,'profiles','desktop','package.json'),'utf8'));
    const bundles=new Set(manifest.dsh?.profile?.bundles??[]);
    return {music:bundles.has('dsh-songstudio'),memory:bundles.has('dsh-knowu')};
  } catch {return {music:false,memory:false};}
}

export function apply(ctx) {
  const root=resolve(process.env.PIXELOOP_DATA ?? join(process.env.DSH_HOME ?? join(homedir(),'.dsh'),'data','pixeloop'));
  const port=Number(process.env.PIXELOOP_PORT ?? 0);
  if(!Number.isInteger(port)||(port!==0&&port<1024)||port>65535)throw new Error('PIXELOOP_PORT 无效。');
  const logger=ctx.logger('pixeloop');
  const store=new Store(root);
  const renderer=new Renderer(root);
  const agents=new Agents(ctx,join(root,'agent-workspace'));
  const queue=new Queue(store,renderer,agents);
  const progress=chatProduction();
  const batches=new WeakMap();
  const actions={...createDesktopActions(store,queue),integrations:desktopIntegrations,chatActivity:progress.read};
  const prepareNarration=createNarrationPlanner(agents,logger,join(root,'pronunciation'));
  const compositions=new NativeComposition({root:join(root,'native-compositions'),ffmpeg:renderer.ffmpeg,ffprobe:renderer.ffprobe,python:renderer.python,prepareNarration});
  const transport=createHttp(store,renderer,queue,port,logger,actions,compositions);
  const {server}=transport;
  transport.ready.then(base=>{
    console.info(`Pixeloop Studio ready at ${base}`);
    queue.kick();
  }).catch(error=>{
    console.error(`Pixeloop HTTP 启动失败: ${error.message}`);
    logger.error('Pixeloop API error %s',error.message);
  });
  const feedback=productionFeedback();
  attachDesktopBridge(ctx,{...transport,feedback:{
    describe:feedback.describe,
    async submit(input){
      const project=await compositions.readSession(input.session);
      const live=feedback.describe(input.session,project,progress.read(input.session,project));
      const receipt=feedback.deliver(input,live,project);
      if(receipt?.accepted)progress.amended(input.session,project);
      return receipt;
    },
  }});
  ctx.on('agent/status',({agent,status})=>{if(status==='idle'){feedback.leave(agent);batches.delete(agent);}});
  ctx.on('agent/disposed',({agent})=>feedback.leave(agent));
  ctx.on('agent/pre-step',async ({agent,messages,step,turn,signal},next)=>{
    const decision=await next();
    if(decision.kind==='enter')feedback.enter(agent,turn,signal,messages);
    if(decision.kind!=='enter'||step!==1||!messages.some(message=>message.source?.kind==='user'))return decision;
    progress.reset(agent.session.id);
    batches.delete(agent);
    const sources=await compositions.pendingSources(agent.session.id).catch(error=>{
      logger.warn('Pixeloop source inbox: %s',error.message);
      return [];
    });
    const user=messages.findLast(message=>message.source?.kind==='user');
    const text=typeof user?.content==='string'?user.content:
      Array.isArray(user?.content)?user.content.filter(part=>part?.type==='text').map(part=>part.text).join('\n'):'';
    if(/pixeloop/i.test(text)&&/视频|动画|短片|宣传片|video|animation|film/i.test(text)&&/做|生成|制作|修改|导出|create|make|render|export/i.test(text))
      progress.begin(agent.session.id,'prepare_film',{});
    const reference=await compositions.revisionContext(agent.session.id,text?.trimStart(),
      (target,batch)=>{
        progress.begin(agent.session.id,'revise_film',target);
        if(batch)batches.set(agent,{...target,batch});
      }).catch(error=>{
      logger.warn('Pixeloop revision: %s',error.message);
      return '暂时无法读取选定的作品，请用户重新打开作品。不要猜测或搜索工程。';
    });
    if(!sources.length&&!reference){
      if(illustratedStart(text))return {...decision,messages:[...decision.messages,{
        id:randomUUID(),role:'user',source:{kind:'context',name:'pixeloop'},content:[{type:'text',text:
          '若要新建多镜头动画或科普动画，第一步直接调用 pixeloop_create_editable，只传 title、原始 brief 和 illustrated=true。画幅、时长和清晰度从需求读取，不必填写其他参数、预写分镜或查询工具目录。使用返回的 director 按镜头时钟绘制。画面与声音都已完成且要求成片时，pixeloop_save_stage 传 finish=true，交付后直接回复卡片与路径。'}],
      }]};
      if(!/pixeloop/i.test(text)||!singleSceneBrief(text)||!/(?:^|[^\d.])(?:[1-9]|1[0-5])\s*(?:秒|seconds?\b|s\b)/i.test(text))return decision;
      return {...decision,messages:[...decision.messages,{
        id:randomUUID(),role:'user',source:{kind:'context',name:'pixeloop'},content:[{type:'text',text:
          '若是新建单镜无声二维短动画，第一步直接用 pixeloop_animate，一次提交原始 brief、标题、时长、动作、结果和完整 paint 函数体。无需先建工程、写文件或调用其他工具。按 W,H 构图，u 为 0 到 1 的整片进度，ctx 是 Canvas 2D，rand(数字) 固定随机值，文字只用 label(文字,x,y,字号,颜色,对齐)。用层次、光影和自然缓动体现变化。工具内置独立审片和导出，delivered 后仅回复卡片和路径。已有作品、复杂动作和多镜头仍按完整流程制作。'}],
      }]};
    }
    const inbox=sources.length?
      `Pixeloop 资料入口有 ${sources.length} 份附件。新建使用附件的自定义影片可用 pixeloop_create_editable；已有工程请先用 pixeloop_attach_sources 导入附件再继续编辑。用 pixeloop_read_source 读文档，pixeloop_inspect_image 看图片，pixeloop_inspect_reference 检查参考视频。${sources.some(s=>s.kind==='recording')?`已添加 ${sources.filter(s=>s.kind==='recording').length} 段讲解录音。用 pixeloop_create_editable 自动导入，无需重复传路径。未指定片长时按原声编排，保留停顿，不另配旁白。`:''}`:null;
    return {...decision,messages:[...decision.messages,{
      id:randomUUID(),role:'user',source:{kind:'context',name:'pixeloop'},content:[{type:'text',text:[inbox,reference].filter(Boolean).join('\n')}],
    }]};
  });
  const output={schema:{type:'object',additionalProperties:true},
    render(_args, result){return [{type:'text',text:JSON.stringify(result)}];}};
  const card=id=>'```pixeloop\n'+JSON.stringify(id?{id}:{})+'\n```';
  const pictureRoutes=new WeakMap();
  async function pictureRoute(agent,signal){
    const route=agent?.session.requestHeader()?.config;
    const provider=route?.provider??agent?.options.provider;
    const model=route?.model??agent?.options.model;
    const llm=ctx.get('llm'),attachments=ctx.get('attachments');
    if(!provider||!model||!llm||!attachments)return 'missing_route_or_attachment_service';
    const cached=pictureRoutes.get(agent);
    if(cached?.provider===provider&&cached.model===model)return cached.reason;
    try{
      const info=await llm.resolveModelInfo(provider,model,signal);
      const reason=info.inputModalities?.includes('image')?null:'route_has_no_vision';
      pictureRoutes.set(agent,{provider,model,reason});
      return reason;
    }catch(error){
      signal?.throwIfAborted();
      logger.warn('Pixeloop picture route: %s',error.message);
      return 'route_unavailable';
    }
  }
  const attachEvidence=async(path,execution,{name='参考片取证.jpg'}={})=>{
    const reason=await pictureRoute(execution?.agent,execution?.signal);
    if(reason)return {visualInput:'path_only',visualReason:reason};
    try{
      const evidenceImage=await ctx.get('attachments').saveImage({data:await readFile(path),mediaType:'image/jpeg',name});
      return {visualInput:'attached',evidenceImage};
    }catch(error){
      execution.signal?.throwIfAborted();
      logger.warn('Pixeloop reference image: %s',error.message);
      return {visualInput:'path_only',visualReason:'attachment_failed',failureCode:error.code??error.name};
    }
  };
  const visualOutput={...output,render(_args,{evidenceImage,...result}){
    return [...output.render(_args,result),...(evidenceImage?[{type:'image',attachment:evidenceImage}]:[])];
  }};
  const install=(name,description,parameters,execute,{visual=false}={})=>ctx.effect(()=>ctx.tools.register({
    name,description,parameters,output:visual?visualOutput:output,
    ...(['pixeloop_animate','pixeloop_save_stage','pixeloop_create_editable','pixeloop_create_creative','pixeloop_shoot','pixeloop_direct','pixeloop_select_prototype',
      'pixeloop_inspect_editable','pixeloop_quality_review'].includes(name)&&{timeoutMs:600000}),
    async execute(args,execution){
      // A tool that already started keeps its own result. A later call proposed
      // against the old brief must yield to the host's next-step inbox first.
      if(feedback.defer(execution?.agent))return {status:'feedback_pending',
        next:'用户刚补充了要求。先结合新意见调整下一步，沿用当前工程和已完成的部分。'};
      const finish=progress.begin(execution?.agent?.session?.id,name,args);
      let value;
      try{
        const draft=batches.get(execution?.agent);
        const apply=draft&&name==='pixeloop_patch_editable'&&draft.projectId===args.projectId&&draft.versionId===args.versionId;
        const input=apply?{...args,batchFeedback:draft.batch}:parameters.properties?.resolution===S.resolution?desktopVideoArgs(args):args;
        value=await execute(input,execution);
        return JSON.parse(JSON.stringify(value));
      }catch(error){
        // Publish just a safe status. Never surface provider payloads or prompts.
        if(error?.code==='QUOTA'||error?.status===402||/模型额度不足/.test(error?.message??''))
          value={status:'quota_exhausted'};
        throw error;
      }finally{finish?.(value);}
    },
  }),`pixeloop: ${name}`);
  registerCompositionTools({install,backend:compositions,root,store,renderer,agents,logger,prepareNarration,attachEvidence,
    getBatch:agent=>batches.get(agent),
    canAttachEvidence:async(agent,signal)=>!(await pictureRoute(agent,signal))});
  install('pixeloop_open','Show the Pixeloop workbench for video, poster and instrumental music projects.',
    S.obj({}),async()=>({url:await transport.ready,card:card(queue.current?.id)}));
  install('pixeloop_draft','Start a motion-film storyboard from a user-approved brief. It stops after the reviewed rough cut until the user confirms in the card.',
    {type:'object',properties:{brief:S.text,title:S.text,duration:{type:'integer',minimum:4,maximum:60},
      fps:{type:'integer',minimum:12,maximum:60},shotCount:{type:'integer',minimum:2,maximum:8},
      resolution:S.resolution,soundtrack:{enum:['none','pulse']},styleId:{enum:['minimal-product','classic']}},
      required:['brief'],additionalProperties:false},
    (args,execution)=>{const result=actions.draft(args,execution?.agent?.session.id);return {...result,card:card(result.id)};});
  install('pixeloop_status','Read a pixeloop_draft job by its draft id only. For editable films use pixeloop_read_editable with projectId and optional exportJobId, never pass an export id here.',
    S.obj({id:S.text}),({id})=>{
      if(!isId(id))throw new Error('作品编号无效。');
      const {job,events,checkpoints}=store.progress(id);
      return {id,state:job.state,latest:events.at(-1)?.text??null,ready:!!checkpoints.delivery,card:card(id)};
    });
  install('pixeloop_revise_shot','Draft a new revision of one selected shot. Requires explicit user intent to change it. The source version remains playable.',
    S.obj({id:S.text,shotId:S.text,direction:S.text}),({id,...args})=>{
      const result=actions.revise(id,args);return {...result,card:card(result.id)};
    });
  ctx.inject(['systemPrompt'],child=>{
    const prompt=child.get('systemPrompt');
    if(!prompt?.section)return;
    child.effect(()=>prompt.section({name:'pixeloop:director',order:5210,text:[
      'Use Pixeloop for requested films, still graphics and instrumental music. For a new short silent single-scene 2D animation start directly with pixeloop_animate. For custom films start with pixeloop_create_editable. Preserve the brief. Use illustrated=true for original 2D artwork. Follow director.next. Use pixeloop_create_creative for posters, music and simple text-led films.',
      'Paint illustrated plans with pixeloop_save_stage using reviewed shot IDs, one clock and one coordinate system. Show the cause, response and sustained result. Sync sound to the plan and test the mix.',
      'Stage the focus beside its anchor. Use p.beat for timing. Show both cause and effect. Keep the camera fixed for position comparisons.',
      'Use the final verdict and active issues only. Historical observations in recheck and firstReview are an audit trail. Resolve missingStageView with quality_review before editing. A needs_playback decision requests evidence. Show the current preview with pending times and stop when viewer input is required. Do not resave, replan or alter the picture merely to reroll a review. Correct confirmed defects in place, then verify the affected motion and its handoff again.',
      'For action trials keep stable subject IDs and call pixeloop_shoot after saving shared staging. Read pixeloop_workflow_guide prototype for exact camera and motion APIs. Resume with pixeloop_direct. Never deliver trial footage as the film.',
      'For 3D action use genuine geometry and move the subject in world space. For jumps use model3d with a GLB asset and bounce (bpm, firstImpact in seconds, rebound). Keep the object legible, avoid unrequested titles or HUDs, and check takeoff, silhouette, contact, audio timing and the final hold independently before delivery.',
      'For storyboard edits, use the current project and the named shot IDs. Apply all notes in one pass. Keep other shots and audio unchanged unless the viewer also requests a global change. Update the plan first for shots that have not been drawn yet.',
      'Apply new feedback before proceeding or retrying feedback_pending. For timecoded edits read view=progress once. Check commentTargets and attached frames. Inspect missing times in one batch. Group changes by shot, patch and deliver once.',
      'Reuse the project and latest revision/versionId for edits. For a selected box copy its time and region into pixeloop_plan_repair. When only that area may change use lockOutsideAt=true. Check pixeloop_read_creative or pixeloop_read_editable; use pixeloop_update_creative for poster changes, pixeloop_set_style for restyling and pixeloop_edit_scene for individual shots. Preserve approved work and sourced facts.',
      'Keep supplied audio. Quick films already include music. Unless silent, score originals with pixeloop_synth_music, sync effects with pixeloop_synthesize_stems. Call pixeloop_narrate once with all cues or planId. For new unlocked scripts use fitToSpeech=true with 2+ provisional cues and time picture to returned lines. Respect supplied timing. Use separate=true for stems.',
      'Export stills with pixeloop_render_image or pixeloop_render_pdf. Use pixeloop_export_asset for poster-svg, poster-outline, music-wav or stems-zip. For new MP4 delivery after picture and mix use pixeloop_save_stage finish=true on final save or pixeloop_quality_review with exportAudio=silent|required|optional. Both review then export on approval. Reuse the returned job or file. For download alone reuse the MP4 or render locally with allowPreview=true. Never run reviewers. Label previewOnly as a preview.',
      'Maintain continuity. Check checks.rhythm.review for unintended freezes, black frames or flashes. On review_export inspect the attached frame triplets before delivery. Allow intentional rests.',
      'Report only confirmed results and pending checks. Include the exact returned Markdown card once per project, using the latest result.',
    ].join('\n')}),'pixeloop: director prompt');
  });
  ctx.effect(()=>async()=>{
    await new Promise(done=>{server.close(done);server.closeAllConnections?.();});
    await queue.shutdown();
    await compositions.close();
    store.close();
  },'pixeloop: shutdown');
}
