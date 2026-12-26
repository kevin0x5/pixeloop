import { sceneBlocks } from './composition-blocks.mjs';
import { createServer } from 'node:http';
import { createReadStream, createWriteStream, statSync } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Invalid, isId, normalizeInput } from './domain.mjs';
import { getTemplate, templateCatalog } from './templates.mjs';
import {nativeTemplateList,recommendNativeTemplate} from './composition-templates.mjs';
import { rendererTools, shaFile } from './render.mjs';
import { availableChromium } from './composition-render.mjs';
import { checkRequiredTools } from './doctor.mjs';
import { sourceLimit,inboxKind } from './composition-sources.mjs';
import { domains, layouts, motions, styles } from './scene-catalog.mjs';
import { buildLogoVariants, logoArchetypes } from './logo-studio.mjs';
import { listPromptGallery } from './prompt-gallery.mjs';
import { compositionAction, deliveryPath, imagePath, previewAssetRoute } from './desktop-bridge.mjs';

const exec=promisify(execFile);
const webRoot=fileURLToPath(new URL('../web/',import.meta.url));
const templatePreviews=fileURLToPath(new URL('../acceptance/templates/',import.meta.url));
const nativePreviews=fileURLToPath(new URL('../acceptance/native-templates/',import.meta.url));
const TYPES={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
const ASSETS=new Map(['/app.js','/app.css'].map(file=>[file,file.slice(1)]));
const AUDIO_LIMIT=25*1024*1024;
const jobCommand=/^\/api\/jobs\/([0-9a-f-]{36})\/(pause|resume|cancel)$/;
const jobReview=/^\/api\/jobs\/([0-9a-f-]{36})\/(approve|revise)$/;
const queueWrites=new Set(['/api/jobs','/api/draft','/api/assets']);

function json(res,status,data) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}

function requestSignal(res){
  const controller=new AbortController();
  res.once('close',()=>{if(!res.writableEnded)controller.abort();});
  return controller.signal;
}

async function body(req) {
  if(!(req.headers['content-type']??'').startsWith('application/json')) throw new Invalid('预期 JSON 请求。',415);
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>256*1024) throw new Invalid('工程数据过大。',413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new Invalid('无法解析工程 JSON。'); }
}

function media(res,req,file,type){
  let size;
  try{size=statSync(file).size;}catch{throw new Invalid('媒体尚不可用。',404);}
  const range=req.headers.range;
  let start=0,end=size-1;
  const h={'Content-Type':type,'Accept-Ranges':'bytes','Cache-Control':'private, max-age=3600'};
  if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(!m || !m[1]&&!m[2]){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return;}
    if(!m[1]) start=Math.max(0,size-Number(m[2]));
    else {
      start=Number(m[1]);
      if(m[2]) end=Math.min(end,Number(m[2]));
    }
    if(start<0 || start>end || start>=size){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return;}
    h['Content-Range']=`bytes ${start}-${end}/${size}`;
  }
  h['Content-Length']=end-start+1;
  res.writeHead(range?206:200,h);
  if(req.method==='HEAD'){res.end();return;}
  pipeline(createReadStream(file,{start,end}),res).catch(()=>res.destroy());
}

async function upload(req,store,renderer,url){
  const inputName=(url.searchParams.get('name')??'配乐').slice(0,120);
  if(!/\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(inputName))
    throw new Invalid('支持 MP3、WAV、M4A、AAC、FLAC、OGG 或 Opus。',415);
  if(Number(req.headers['content-length'])>AUDIO_LIMIT) throw new Invalid('配乐大小上限 25 MB。',413);
  const id=randomUUID();
  const path=renderer.asset(id);
  const tmp=path+'.partial';
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  let size=0;
  try{
    const limit=new Transform({transform(chunk,_enc,done){
      size+=chunk.length;
      done(size>AUDIO_LIMIT?new Invalid('配乐大小上限 25 MB。',413):null,chunk);
    }});
    await pipeline(req,limit,createWriteStream(tmp,{flags:'wx',mode:0o600}));
    const {stdout}=await exec(renderer.ffprobe,['-v','error','-protocol_whitelist','file,pipe',
      '-show_streams','-show_format','-of','json',tmp],{timeout:12000,maxBuffer:96*1024}).catch(()=>{throw new Invalid('无法解码此配乐。');});
    const p=JSON.parse(stdout);
    const formats=String(p.format?.format_name??'').split(',');
    if(!formats.some(f=>['mp3','wav','mov','m4a','aac','flac','ogg'].includes(f)) ||
       !p.streams.some(s=>s.codec_type==='audio') || !(Number(p.format?.duration)>=0.1 && Number(p.format.duration)<=7200))
      throw new Invalid('文件不含有效配乐。');
    const sha=await shaFile(tmp);
    await rename(tmp,path);
    try{store.registerAsset({id,name:inputName,sha});}
    catch(error){await rm(path,{force:true});throw error;}
    return {id,name:inputName,seconds:Number(p.format.duration)};
  }finally{await rm(tmp,{force:true});}
}

export function createHttp(store,renderer,queue,port,logger,actions,compositions) {
  const token=randomBytes(32).toString('base64url');
  const queuedJobs=Boolean(queue);
  const server=createServer(async(req,res)=>{
    const authority=`127.0.0.1:${server.address()?.port}`;
    const base=`http://${authority}`;
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; frame-src 'self' http://127.0.0.1:* http://localhost:*; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    if(req.headers.host!==authority){json(res,403,{error:'仅接受本机 Pixeloop 地址。'});return;}
    try {
      const url=new URL(req.url,base);
      const path=url.pathname;
      const method=req.method;
      if(method==='POST'){
        if(req.headers['x-pixeloop-token']!==token || req.headers.origin && req.headers.origin!==base)
          throw new Invalid('工作台安全凭据无效，请刷新页面。',403);
        const command=jobCommand.exec(path);
        const edit=jobReview.exec(path);
        if(!queuedJobs&&(command||edit||queueWrites.has(path)))
          throw new Invalid('独立工作台没有制作队列，请使用「新建可编辑工程」。',503);
        if(path==='/api/assets'){json(res,201,await upload(req,store,renderer,url));return;}
        if(path==='/api/source-inbox'&&compositions){
          const session=url.searchParams.get('session'), name=url.searchParams.get('name')??'';
          if(!inboxKind(name))throw new Invalid('请选择文档、图片、讲解录音或参考视频。');
          if(Number(req.headers['content-length'])>sourceLimit)throw new Invalid('资料大小上限为 50 MB。',413);
          const folder=compositions.inbox(session);
          await mkdir(folder,{recursive:true,mode:0o700});
          const temporary=join(folder,randomUUID()+'.incoming');
          let size=0;
          const limit=new Transform({transform(chunk,encoding,done){
            size+=chunk.length;
            done(size>sourceLimit?new Invalid('资料大小上限为 50 MB。',413):null,chunk);
          }});
          try{
            await pipeline(req,limit,createWriteStream(temporary,{flags:'wx',mode:0o600}));
            if(!size)throw new Invalid('资料文件为空。');
            json(res,201,await compositions.stageSource(session,name,temporary));return;
          }finally{await rm(temporary,{force:true});}
        }
        if(path==='/api/source-inbox/preview'&&compositions){
          const {session,id}=await body(req);
          const wave=await compositions.previewRecording(session,id,requestSignal(res));
          res.writeHead(200,{'Content-Type':'audio/wav','Cache-Control':'private, no-store','Content-Length':wave.length});
          res.end(wave);return;
        }
        if(path==='/api/source-inbox/order'&&compositions){
          const {session,ids}=await body(req);
          res.setHeader('Cache-Control','private, no-store');
          json(res,200,{sources:await compositions.orderRecordings(session,ids)});return;
        }
        if(path==='/api/source-inbox/remove'&&compositions){
          const {session,id}=await body(req);
          await compositions.removeSourceFromInbox(session,id);
          json(res,200,{ok:true});return;
        }
        if(path==='/api/draft' && actions){json(res,201,actions.draft(await body(req)));return;}
        if(path==='/api/brand-kits'&&compositions){
          json(res,201,await compositions.brandKits.save(await body(req)));return;
        }
        if(path==='/api/brand-kits/delete'&&compositions){
          const {id}=await body(req)??{};
          json(res,200,await compositions.brandKits.remove(id));return;
        }
        if(path==='/api/blocks'&&compositions){
          json(res,201,await compositions.blockPlugins.install(await body(req)));return;
        }
        if(path==='/api/blocks/delete'&&compositions){
          const {id}=await body(req)??{};
          json(res,200,await compositions.blockPlugins.remove(id));return;
        }
        if(path==='/api/compositions'&&compositions){
          const args=await body(req)??{};
          json(res,201,await compositions.create({title:args.title,brief:args.brief,options:args.options,session:args.session}));return;
        }
        if(path==='/api/creative-project'&&compositions){
          const args=await body(req);
          if(!['poster','film','music'].includes(args?.kind))throw new Invalid('请选择海报、影片或配乐。');
          json(res,201,await compositions.createCreative(args,requestSignal(res)));return;
        }
        if(path==='/api/compositions/import'&&compositions){
          const args=await body(req)??{};
          json(res,201,await compositions.importExternal(args));return;
        }
        if(path==='/api/industry-packs/create'&&compositions){
          const args=await body(req)??{};
          json(res,201,await compositions.createFromIndustryPack(args));return;
        }
        if(path==='/api/logo/preview'){
          const args=await body(req)??{};
          const variants=buildLogoVariants({
            brandName: args.brandName || 'PIXELOOP',
            tagline: args.tagline || '',
            archetype: args.archetype || 'loop',
            accent: /^#[0-9a-f]{6}$/i.test(args.accent ?? '') ? args.accent : '#d97706',
            darkSurface: /^#[0-9a-f]{6}$/i.test(args.darkSurface ?? '') ? args.darkSurface : '#121214',
            surface: /^#[0-9a-f]{6}$/i.test(args.surface ?? '') ? args.surface : '#f5f3ee',
          });
          json(res,200,{ archetypes: logoArchetypes, ...variants });return;
        }
        const nativeAction=compositionAction.exec(path);
        if(nativeAction&&compositions){
          const [,projectId,action]=nativeAction;
          const args=await body(req)??{};
          const {revision,versionId}=args;
          const input={projectId,revision,versionId};
          const signal=requestSignal(res);
          if(action==='revision-draft'){
            const {session,time,resume}=args;
            json(res,200,await compositions.prepareRevision({...input,session,time,resume,inProgress:args.inProgress===true}));return;
          }
          if(action==='render'){
            const options={...args,projectId,audio:args.audio??'optional'};
            const result=args.allowPreview===true?await compositions.exportLocal(options,signal):
              await compositions.render(options,signal);
            json(res,200,result);return;
          }
          if(action==='creative'){json(res,200,await compositions.updateCreative({...args,projectId},signal));return;}
          if(action==='style'){json(res,200,await compositions.setStyle({...args,projectId},signal));return;}
          if(action==='vibe'){json(res,200,await compositions.setVibe({...input,vibe:args.vibe}));return;}
          if(action==='apply-brand-kit'){json(res,200,await compositions.applyBrandKit({...input,kitId:args.kitId}));return;}
          if(action==='remake-reference'){json(res,200,await compositions.remakeReference({...input,asset:args.asset,brandKitId:args.brandKitId,maxShots:args.maxShots}));return;}
          if(action==='cutout'){json(res,200,await compositions.cutoutAsset({...input,asset:args.asset,tolerance:args.tolerance,feather:args.feather,swap:args.swap}));return;}
          if(action==='generate-image'){json(res,201,await compositions.generateImageAsset({...input,prompt:args.prompt,width:args.width,height:args.height,swapFrom:args.swapFrom}));return;}
          if(action==='swap-asset'){json(res,200,await compositions.swapAsset({...input,oldPath:args.oldPath,newPath:args.newPath}));return;}
          if(action==='kinetic-captions'){json(res,200,await compositions.kineticCaptions({projectId,versionId,cues:args.cues,style:args.style,emphasis:args.emphasis}));return;}
          if(action==='render-image'){json(res,201,await compositions.renderImage({...args,projectId},signal));return;}
          if(action==='render-carousel'){json(res,201,await compositions.renderCarousel({...args,projectId},signal));return;}
          if(action==='render-pdf'){json(res,201,await compositions.renderPdf({...args,projectId},signal));return;}
          if(action==='render-design-pack'){json(res,201,await compositions.renderDesignPack({...args,projectId},signal));return;}
          if(action==='audit-image'){json(res,200,await compositions.auditImage({...args,projectId},signal));return;}
          if(action==='render-alpha'){json(res,201,await compositions.renderAlpha({projectId,revision,versionId,codec:args.codec,audio:args.audio,hardwareAcceleration:args.hardwareAcceleration}));return;}
          if(action==='jump-cut'){json(res,200,await compositions.jumpCutAsset({...input,asset:args.asset,noiseDb:args.noiseDb,minSilence:args.minSilence,pad:args.pad,normalizeLoudness:args.normalizeLoudness,targetLufs:args.targetLufs,swap:args.swap}));return;}
          if(action==='synth-music'){json(res,201,await compositions.synthesizeMusic({...args,projectId},signal));return;}
          if(action==='build-3d'){json(res,201,await compositions.build3dModel({projectId,revision,versionId,name:args.name,parts:args.parts,renderSheet:args.renderSheet}));return;}
          if(action==='diagram-svg'){json(res,200,await compositions.renderDiagram({projectId,dsl:args.dsl,title:args.title,surface:args.surface,text:args.text,accent:args.accent,width:args.width,height:args.height}));return;}
          if(action==='audit-platform'){json(res,200,await compositions.auditPlatform({projectId,versionId,platform:args.platform,at:args.at}));return;}
          if(action==='ad-matrix'){json(res,201,await compositions.createAdMatrix({...input,hooks:args.hooks,offers:args.offers,ctas:args.ctas}));return;}
          if(action==='lint'){json(res,200,await compositions.lint({projectId,versionId}));return;}
          if(action==='beat-sync'){json(res,200,await compositions.beatSyncScenes({...input,path:args.path}));return;}
          if(action==='publish-template'){json(res,201,await compositions.publishCommunityTemplate({projectId,versionId}));return;}
          if(action==='batch'){json(res,201,await compositions.batchVariants({...input,rows:args.rows}));return;}
          if((action==='delete'||action==='rename')&&!versionId)
            throw new Invalid('请刷新作品列表后再操作。',409);
          if(action==='rename'){json(res,200,await compositions.renameProject({projectId,title:args.title,versionId,expectedTitle:args.expectedTitle}));return;}
          if(action==='duplicate'){json(res,201,await compositions.duplicateProject({projectId,title:args.title,versionId,expectedTitle:args.expectedTitle}));return;}
          if(action==='delete'){json(res,200,await compositions.deleteProject({projectId,versionId,expectedTitle:args.expectedTitle}));return;}
          if(action==='restore'){json(res,200,await compositions.restoreVersion({...input,targetVersionId:args.targetVersionId}));return;}
          if(action==='reformat'){json(res,200,await compositions.reformat({...input,aspectRatio:args.aspectRatio,resolution:args.resolution,fps:args.fps}));return;}
          if(action==='prune'){json(res,200,await compositions.pruneProject(projectId,{cacheOnly:true,versionId}));return;}
          if(action==='track-gain'){json(res,200,await compositions.setTrackGain({...input,path:args.path,trackId:args.trackId,gain:args.gain}));return;}
          if(action==='mix-priority'){json(res,200,await compositions.setNarrationPriority({...input,enabled:args.enabled}));return;}
          if(action==='brand'){json(res,200,await compositions.setPalette({...input,palette:args.palette}));return;}
          if(action==='reference-plan'){json(res,200,await compositions.saveReferencePlan({...input,plan:args.plan}));return;}
          if(action==='insert-block'){
            const {blockId,sceneId,after,applyTo,fields}=args;
            json(res,200,await compositions.insertBlock({...input,blockId,sceneId,after,applyTo,fields}));return;
          }
          if(action==='insert-recipe'){
            const {recipeId,params,after}=args;
            json(res,200,await compositions.insertShotRecipe({...input,recipeId,params,after}));return;
          }
          if(action==='inspect'){
            json(res,200,await compositions.inspect({...args,projectId},signal));return;
          }
          if(['av-cue','av-review','action-review','reference-review','reference-cuts','review-clip'].includes(action)){
            const clipView=clip=>({checks:clip.checks,...(clip.normalSpeed&&{normalSpeed:true}),...(clip.viewerMode&&{viewerMode:clip.viewerMode}),
              mediaPath:`/api/compositions/${projectId}/review-clips/${clip.versionId}/${clip.filename}`});
            if(action==='av-cue'){
              json(res,200,await compositions.moveAVCue({...input,cueId:args.cueId,frame:args.frame},signal));
            }else if(action==='action-review'){
              const {before,after,paired,...timing}=await compositions.reviewAction({...input,cueId:args.cueId,repairRun:args.repairRun},signal);
              json(res,200,{...timing,paired:paired.map(file=>'/api/compositions/'+projectId+'/review-clips/'+versionId+'/'+file),before:clipView(before),after:clipView(after)});
            }else if(action==='reference-cuts'){
              const {asset,from,seconds}=args;
              json(res,200,await compositions.findReferenceCuts({...input,asset,from,seconds},signal));
            }else if(action==='reference-review'){
              const {asset,referenceIn,cutIn,frames,beatId}=args;
              const paired=await compositions.reviewReference({...input,asset,referenceIn,cutIn,frames,beatId},signal);
              json(res,200,{asset:paired.asset,referenceIn:paired.referenceIn,cutIn:paired.cutIn,frames:paired.frames,fps:paired.fps,
                mediaPath:`/api/compositions/${projectId}/review-clips/${versionId}/${paired.filename}`});
            }else if(action==='av-review'){
              const {from,to,before,after}=await compositions.reviewAVChange({...input,window:args.window},signal);
              json(res,200,{from,to,before:clipView(before),after:clipView(after)});
            }else if(action==='review-clip'&&args.qualityRun!==undefined){
              const {from,to,window,qualityRun:run}=args;
              const clip=await compositions.openQualityPlayback({...input,run,window,from,to},signal);
              json(res,200,{...clipView(clip),playbackToken:clip.playbackToken});
            }else if(action==='review-clip'&&args.prototypeReview!==undefined){
              const {from,to,candidateId,prototypeReview:reviewKey,viewerMode}=args;
              const clip=await compositions.openPrototypePlayback({...input,reviewKey,from,to,candidateId,viewerMode},signal);
              json(res,200,{...clipView(clip),playbackToken:clip.playbackToken});
            }else if(action==='review-clip'&&args.repairRun!==undefined){
              const {from,to,viewerMode,before,after}=await compositions.reviewRepairWindow({...input,repairRun:args.repairRun,window:args.window,segment:args.segment},signal);
              json(res,200,{from,to,viewerMode,before:{...clipView(before),playbackToken:before.playbackToken},after:{...clipView(after),playbackToken:after.playbackToken}});
            }else{
              const {from,to,candidateId}=args;
              const clip=candidateId===undefined?await compositions.reviewClip({...input,from,to},signal):
                await compositions.reviewPrototypeClip({...input,from,to,candidateId},signal);
              json(res,200,clipView(clip));
            }
            return;
          }
          if(action==='prototype-played'){
            const {reviewKey,candidateId,token,ended,position,duration,ranges,normalSpeed,viewerMode}=args;
            json(res,200,await compositions.recordPrototypePlayed({...input,reviewKey,candidateId,token,ended,position,duration,ranges,normalSpeed,viewerMode}));return;
          }
          if(action==='prototype-decision'){
            const {reviewKey,verdict,winner,note}=args;
            json(res,200,await compositions.decidePrototypePlayback({...input,reviewKey,verdict,winner,note}));return;
          }
          if(action==='art-review'){
            const {run,verdict,scope,note,at}=args;
            json(res,200,await compositions.recordArtReview({...input,run,verdict,scope,note,at}));return;
          }
          if(action==='quality-playback'){
            const {run,window,verdict,note,playback}=args;
            json(res,200,await compositions.recordQualityPlayback({...input,run,window,verdict,note,playback}));return;
          }
          if(action==='repair-preview'){json(res,200,await compositions.repairPreview(input));return;}
          if(action==='repair-restore'){json(res,200,await compositions.repairs.abandon(input));return;}
          if(action==='repair-playback'){
            const {run,verdict,reason}=args;
            if(!['pass','fail'].includes(verdict))throw new Invalid('请选择通过或退回。');
            json(res,200,await compositions.recordRepairPlayback(input,{run,verdict,reason,played:args.played}));return;
          }
          if(action==='scene'){
            json(res,200,await compositions.editScene({...args,projectId},signal));return;
          }
          if(action==='preview'){
            json(res,200,await compositions.preview({...input,from:args.from,to:args.to}));return;
          }
          throw new Invalid('不支持的作品操作。',404);
        }
        if(path==='/api/template-match'){
          const {brief}=await body(req);
          if(typeof brief!=='string'||brief.length>8000)throw new Invalid('创作简报过长或无效。');
          json(res,200,{match:recommendNativeTemplate(brief)});return;
        }
        if(path==='/api/creation-settings' && actions){
          const input=await body(req);
          if(input?.settings===undefined)throw new Invalid('缺少视频设置。');
          json(res,200,{settings:actions.settings(input.session,input.settings)});return;
        }
        if(path==='/api/jobs'){
          const submitted=await body(req);
          if(!submitted || typeof submitted!=='object' || Array.isArray(submitted)) throw new Invalid('需要工程 JSON 对象。');
          const {parentId,...rest}=submitted;
          if(parentId!==undefined && !isId(parentId)) throw new Invalid('修订来源无效。');
          if(rest.direction!==undefined || rest.shotId!==undefined) throw new Invalid('请使用镜头修订入口。');
          const input=normalizeInput(rest);
          if(parentId){
            const parent=store.get(parentId);
            if(!store.checkpoint(parentId,'plan') ||
               ['duration','fps','resolution','styleId','palette','shotCount','language','title','brief','soundtrack','audioId',
                 'templateId','templateVersion','closingLine']
                 .some(key=>parent.input[key]!==input[key]) ||
               JSON.stringify(parent.input.templateFields)!==JSON.stringify(input.templateFields) || !input.edits)
              throw new Invalid('修订需要保留原作品的制作规格。');
          }
          const job=store.create(input,parentId??null);
          queue.kick();
          json(res,201,{id:job.id});return;
        }
        if(command){
          const [,id,action]=command;
          if(action==='resume')queue.resume(id);
          else queue.stop(id,action==='pause'?'paused':'cancelled');
          json(res,200,{ok:true});return;
        }
        if(edit && actions){
          const [,id,action]=edit;
          const input=await body(req);
          if(action==='revise') {json(res,201,actions.revise(id,input));return;}
          queue.approve(id,input?.version);
          json(res,200,{ok:true});return;
        }
      }
      if(method==='GET'||method==='HEAD'){
        if(path==='/'){
          const page=(await readFile(join(webRoot,'index.html'),'utf8'))
            .replace('%%TOKEN%%',token).replace('%%QUEUED_JOBS%%',String(queuedJobs));
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(page);return;
        }
        if(ASSETS.has(path)){
          const contents=await readFile(join(webRoot,ASSETS.get(path)));
          res.writeHead(200,{'Content-Type':TYPES[path.slice(path.lastIndexOf('.'))]});
          res.end(contents);return;
        }
        if(path==='/api/health'){
          json(res,200,{ok:true,harness:queuedJobs?'DeepSeek Harness / native spawn':'Standalone Studio',
            queuedJobs,active:queue?.current?.id??null});return;
        }
        if(path==='/api/environment'){
          if(url.searchParams.get('recheck')==='1'){
            const fresh=rendererTools(),browser=availableChromium();
            if(compositions?.chromium==='chromium'&&browser!=='chromium')compositions.chromium=browser;
            for(const target of [compositions,renderer]){
              if(!target)continue;
              if(target.ffmpeg==='ffmpeg'&&fresh.ffmpeg!=='ffmpeg')target.ffmpeg=fresh.ffmpeg;
              if(target.ffprobe==='ffprobe'&&fresh.ffprobe!=='ffprobe')target.ffprobe=fresh.ffprobe;
            }
          }
          json(res,200,checkRequiredTools({
            chromium:compositions?.chromium,
            ffmpeg:compositions?.ffmpeg??renderer?.ffmpeg,
            ffprobe:compositions?.ffprobe??renderer?.ffprobe,
          }));return;
        }
        if(path==='/api/jobs'){json(res,200,{jobs:store?.list()??[]});return;}
        if(path==='/api/scene-catalog'){json(res,200,{domains,layouts,motions,styles,blocks:sceneBlocks});return;}
        if(path==='/api/compositions'&&compositions){json(res,200,{projects:await compositions.list()});return;}
        const creative=/^\/api\/compositions\/([0-9a-f-]{36})\/creative$/.exec(path);
        if(creative&&compositions){
          json(res,200,(await compositions.read({projectId:creative[1]})).creative??{});return;
        }
        if(path==='/api/source-inbox'&&compositions){
          res.setHeader('Cache-Control','private, no-store');
          json(res,200,{sources:await compositions.pendingSources(url.searchParams.get('session'),{previews:true})});return;
        }
        if(path==='/api/composition-session'&&compositions){
          const session=url.searchParams.get('session');
          const project=await compositions.readSession(session);
          res.setHeader('Cache-Control','private, no-store');
          const activity=actions?.chatActivity?.(session,project);
          if(activity?.bound)activity.comparison=compositions.repairs?.progress?.(project);
          json(res,200,{project,activity});return;
        }
        const evidenceImage=/^\/api\/compositions\/([0-9a-f-]{36})\/evidence\/([0-9a-f-]{36})\/([0-9a-f-]{36}-\d{1,3}\.jpg)$/.exec(path);
        if(evidenceImage&&compositions){
          media(res,req,compositions.evidenceImage(...evidenceImage.slice(1)),'image/jpeg');return;
        }
        const reviewClip=/^\/api\/compositions\/([0-9a-f-]{36})\/review-clips\/([0-9a-f-]{36})\/((?:review-\d{1,5}-\d{1,5}|pair-[0-9a-f]{64}-(?:before|after))\.mp4)$/.exec(path);
        if(reviewClip&&compositions){
          media(res,req,compositions.reviewClipPath(...reviewClip.slice(1)),'video/mp4');return;
        }
        const previewFrame=/^\/api\/compositions\/([0-9a-f-]{36})\/preview-frame\/([0-9a-f-]{36})$/.exec(path);
        if(previewFrame&&compositions){
          const html=await compositions.previewFrameHtml({projectId:previewFrame[1],versionId:previewFrame[2],proxy:url.searchParams.get('proxy')==='1'});
          // Enforce an opaque origin even if an embedding client omits its sandbox.
          res.removeHeader('X-Frame-Options');
          res.setHeader('Content-Security-Policy',"sandbox allow-scripts; default-src 'none'; connect-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'self' http://127.0.0.1:* http://localhost:* http://dsh.internal https://dsh.internal");
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store'});
          res.end(html);return;
        }
        const previewAsset=previewAssetRoute(path);
        if(previewAsset&&compositions){
          const info=compositions.previewAssetInfo(...previewAsset);
          res.setHeader('Access-Control-Allow-Origin','null');
          res.setHeader('Cross-Origin-Resource-Policy','cross-origin');
          res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
          media(res,req,info.path,info.mime);return;
        }
        const delivery=deliveryPath.exec(path);
        if(delivery&&compositions){
          const atParam=url.searchParams.has('at')?Number(url.searchParams.get('at')):undefined;
          if(delivery[3]==='model-html'&&atParam!==undefined&&!Number.isFinite(atParam))throw new Invalid('请指定有效的镜头时间。');
          const file=await compositions.delivery(delivery[1],delivery[2],delivery[3],{at:Number.isFinite(atParam)?atParam:undefined,signal:requestSignal(res)});
          if(res.destroyed)return;
          const download={'model-html':'model.html','stems-zip':'stems.zip','poster-svg':'poster.svg','poster-outline':'poster-outline.svg','music-wav':'music.wav'}[delivery[3]];
          if(download)res.setHeader('Content-Disposition',`attachment; filename="${download}"`);
          if(file.path){media(res,req,file.path,file.type);return;}
          res.writeHead(200,{'Content-Type':file.type,'Cache-Control':'private, no-store'});
          res.end(file.content);return;
        }
        if(path==='/api/brand-kits'&&compositions){
          json(res,200,{kits:await compositions.brandKits.list()});return;
        }
        if(path==='/api/blocks'&&compositions){
          json(res,200,{blocks:await compositions.blockPlugins.list()});return;
        }
        if(path==='/api/industry-packs'&&compositions){
          json(res,200,compositions.industryPacks());return;
        }
        if(path==='/api/shot-recipes'&&compositions){
          json(res,200,compositions.shotRecipeCatalog());return;
        }
        if(path==='/api/prompt-gallery'){
          json(res,200,{prompts:listPromptGallery({category:url.searchParams.get('category')||undefined})});return;
        }
        if(path==='/api/community-templates'&&compositions){
          json(res,200,{templates:await compositions.communityTemplates()});return;
        }
        const waveform=/^\/api\/compositions\/([0-9a-f-]{36})\/waveform$/.exec(path);
        if(waveform&&compositions){
          json(res,200,await compositions.waveform({projectId:waveform[1],versionId:url.searchParams.get('versionId')??undefined,bins:Number(url.searchParams.get('bins'))||160}));return;
        }
        const filmstrip=/^\/api\/compositions\/([0-9a-f-]{36})\/filmstrip$/.exec(path);
        if(filmstrip&&compositions){
          const strip=await compositions.filmstrip({projectId:filmstrip[1],deliveryId:url.searchParams.get('deliveryId')??undefined,count:Number(url.searchParams.get('count'))||12});
          if(!strip){json(res,404,{error:'当前尚无可用成片缩略图条带。'});return;}
          res.writeHead(200,{'Content-Type':strip.mime,'Cache-Control':'private, max-age=60','X-Filmstrip-Count':String(strip.count)});
          res.end(strip.bytes);return;
        }
        const kinetic=/^\/api\/compositions\/([0-9a-f-]{36})\/kinetic-captions$/.exec(path);
        if(kinetic&&compositions){
          json(res,200,await compositions.kineticCaptions({projectId:kinetic[1],style:url.searchParams.get('style')||'karaoke'}));return;
        }
        const stillImg=imagePath.exec(path);
        if(stillImg&&compositions){
          const info=compositions.imageFile(stillImg[1],stillImg[2],stillImg[3]);
          media(res,req,info.path,info.mime);return;
        }
        const alphaVid=/^\/api\/compositions\/([0-9a-f-]{36})\/alpha\/([0-9a-f-]{36})\/(overlay\.(?:mov|webm))$/.exec(path);
        if(alphaVid&&compositions){
          const info=compositions.alphaFile(alphaVid[1],alphaVid[2],alphaVid[3]);
          media(res,req,info.path,info.mime);return;
        }
        const storage=/^\/api\/compositions\/([0-9a-f-]{36})\/storage$/.exec(path);
        if(storage&&compositions){
          json(res,200,await compositions.storageSummary(storage[1]));return;
        }
        const native=/^\/api\/compositions\/([0-9a-f-]{36})(?:\/exports\/([0-9a-f-]{36}))?$/.exec(path);
        if(native&&compositions){
          const [,projectId,exportJobId]=native;
          if(exportJobId){
            media(res,req,await compositions.exportFile(projectId,exportJobId),'video/mp4');
          }else json(res,200,await compositions.read({projectId}));
          return;
        }
        if(path==='/api/creation-settings' && actions){
          json(res,200,{settings:actions.settings(url.searchParams.get('session')),integrations:await actions.integrations?.()});return;
        }
        if(path==='/api/templates'){
          const templates=templateCatalog().map(t=>({...t,preview:statSync(join(templatePreviews,`${t.id}-v${t.version}.mp4`),{throwIfNoEntry:false})?.isFile()?
            `/templates/${t.id}/${t.version}.mp4`:undefined}));
          json(res,200,{templates});return;
        }
        if(path==='/api/native-templates'){
          const native=new Map(nativeTemplateList().map(item=>[item.id,item]));
          const examples=JSON.parse(await readFile(new URL('./template-examples.json',import.meta.url),'utf8'));
          const samples=new Map(examples.templates.map(item=>[item.id,item.sample]));
          const templates=templateCatalog().map(template=>{
            const filename=`${template.id}-v${template.version}.mp4`;
            const entry=native.get(template.id);
            return {...template,roles:entry.roles,nativeFields:entry.fields,duration:entry.duration,
              description:entry.description,sample:samples.get(template.id)??template.sample,
              preview:statSync(join(nativePreviews,filename),{throwIfNoEntry:false})?.isFile()?
              `/native-templates/${template.id}/${template.version}.mp4`:undefined};
          });
          json(res,200,{templates});return;
        }
        const templatePreview=/^\/(native-templates|templates)\/([a-z-]+)\/(\d+)\.mp4$/.exec(path);
        if(templatePreview){
          const [,library,id,version]=templatePreview;
          if(!getTemplate(id,Number(version))) throw new Invalid('模板预览不可用。',404);
          media(res,req,join(library==='native-templates'?nativePreviews:templatePreviews,`${id}-v${version}.mp4`),'video/mp4');return;
        }
        if(path==='/api/reflections'){
          const native=compositions?await compositions.repairs.reflectionCandidates():[];
          json(res,200,{candidates:store?.globalReflections()??[],nativeCandidates:native});return;
        }
        const match=/^\/api\/jobs\/([0-9a-f-]{36})$/.exec(path);
        if(match&&store){
          const shot=url.searchParams.get('shot');
          if(shot!==null){
            if(!/^shot-\d{2}$/.test(shot))throw new Invalid('镜头编号无效。');
            json(res,200,{events:store.shotEvents(match[1],shot)});return;
          }
          const after=Math.max(0,Number(url.searchParams.get('after'))||0);
          json(res,200,store.progress(match[1],after,url.searchParams.get('tail')==='1'));return;
        }
        const file=/^\/media\/([0-9a-f-]{36})\/([a-z0-9-]+)\.(mp4|png)$/.exec(path);
        if(file&&store&&renderer){
          const [,id,key,ext]=file;
          store.get(id);
          if(ext==='mp4' && !['rough','delivery'].some(which=>store.checkpoint(id,which)?.key===key))
            throw new Invalid('成片尚未通过对应验收。',404);
          media(res,req,renderer.path(id,key,ext),ext==='png'?'image/png':'video/mp4');return;
        }
      }
      throw new Invalid('找不到资源。',404);
    }catch(error){
      if(res.headersSent){res.destroy();return;}
      if(!error.status)logger?.warn('Pixeloop request failed: %s',error.message);
      json(res,error.status??500,{error:error.message});
    }
  });
  server.requestTimeout=180000;
  const ready=new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.once('listening',()=>{
      server.off('error',reject);
      resolve(`http://127.0.0.1:${server.address().port}`);
    });
  });
  server.listen(port,'127.0.0.1');
  return {server,ready,token};
}
