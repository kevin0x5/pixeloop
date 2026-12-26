import {exportDirectory,isPlate,isMovie,isPreview,visibleMovies,retainedExports,maxExportWaitSeconds,
  activeExportJob,followExport,availableExport,exportIds,exportRecords} from './composition-exports.mjs';
import {captureRecovery} from './capture-connection.mjs';
import {currentSketch,sketchVersion} from './sketch-version.mjs';
import { randomUUID } from 'node:crypto';
import { shortDirectionFor,shortProbes,shortObservations } from './short-direction.mjs';
import { matchesMedia, mediaIdentity } from './export-integrity.mjs';
import {atomic,dirEntries,inventoryFile,isFile,json,mediaTypes,optionalJson} from './project-files.mjs';
import {commitVersion,restoredInventory} from './composition-versions.mjs';
import {copyCuts,libraryEntries,waitForBatch} from './composition-batches.mjs';
import { copyFile, cp, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { hash, Invalid, isId } from './domain.mjs';
import {reviewMaterials} from './material-review.mjs';
import { quietWindows } from './film-rhythm.mjs';
import { requestedTypefaces } from './film-fonts.mjs';
import { demonstration, demonstrationNotes } from './brief-structure.mjs';
import { requestsAction, requestsIllustration } from './creative-intent.mjs';
import { storyViewport } from './composition-fit.mjs';
import { checkStageClock, stageFiles, stageTimes, syncStageCues } from './story-stage.mjs';
import { makeModelViewer } from './composition-model-view.mjs';
import { patchFiles, projectPath } from './composition-files.mjs';
import { ClipPlaybackReceipts } from './composition-playback.mjs';
import { captionPolicy, captionReviewSummary, readingSamples } from './composition-captions.mjs';
import { availableChromium, buildPreviewDocument, captureAudienceAction, capturePolicy, closeCompositionBrowsers, inspectComposition, normalizeMotionBlur, readSoundScore, readTimeline, renderComposition, renderTimeoutMs, renderTransparentVideo, serveComposition } from './composition-render.mjs';
import { shaFile } from './render.mjs';
import { reactsToMix } from './sound-motion.mjs';
import {stageStamp,copyRenderPlan} from './composition-copy-render.mjs';
import {annotationKey,revisionTitle,revisedBoard,commentTargets} from './composition-revisions.mjs';
import { pictureEnvironmentIdentity, pictureIdentity, findPicture } from './composition-picture-cache.mjs';
import { expandNarration, verifySpokenFacts } from './composition-facts.mjs';
import { explainShort } from './short-explainer.mjs';
import { readRecording, audition, voiceDuration, placedRecordings, takeTracks, preserveTakes, originalCaptions } from './recorded-voice.mjs';
import { snapshotSource,sourcePage,inboxKind,staticImage,readStaticImage,preparePhoneCopy,sourceLimit } from './composition-sources.mjs';
import { fitsSceneSpeech, sceneCaptions, sceneImpact, sceneSpeech, timeNewScenes, verifySceneVoices } from './composition-scenes.mjs';
import { cuesForAsset, makeNarration, narrationLanguages, projectNarration, publicNarration, narrationSources } from './narration.mjs';
import { analyzeAudio,compareSourceAudio } from './composition-audio-analysis.mjs';
import { projectArchive } from './project-archive.mjs';
import { makeAnimatedWebp, makeAudioDelivery, makeDelivery, makeGif, makePoster, posterTime } from './composition-delivery.mjs';
import { lintComposition } from './composition-lint.mjs';
import { accentMap, alignScenesToBeats, musicMarks, timingLocks } from './composition-beat-sync.mjs';
import {inferCanvasFormat,canvasDimensions,retimeSound,scaleSceneFps} from './composition-retime.mjs';
import { reframeSections } from './composition-template-music.mjs';
import { normalizeVibe } from './composition-kit.mjs';
import { adaptHtmlTimeline, identifyImport, exportCommunityTemplate, loadCommunityTemplates, makeOtio, parseMarkdownScript, saveCommunityTemplate } from './composition-interop.mjs';
import { BrandKitStore } from './brand-kits.mjs';
import { computeWaveform, generateFilmstrip } from './composition-waveform.mjs';
import { auditStillImage, render3dContactSheet, renderCarouselImages, renderDesignPack, renderStillImage, renderVectorPdf, stillFormats } from './composition-image.mjs';
import { makeExplainerPlayer, makeMicrosite } from './composition-microsite.mjs';
import { makeSvgStory } from './composition-svg-story.mjs';
import { isOpeningIllustration, restoreIllustration } from './opening-art.mjs';
import { supportsSvgStory } from './svg-story-picture.mjs';
import { actionProbes, performanceEvidence, comparePerformances } from './action-evidence.mjs';
import { assertRehearsed, planRehearsal } from './action-director.mjs';
import { makeStoryboardWall } from './composition-storyboard.mjs';
import { exportJianYingDraftZip } from './jianying-export.mjs';
import { acceptedPatterns, designShots, findShots, safePatterns } from './shot-design.mjs';
import { readSrt, timedScript, subtitleClock } from './timed-script.mjs';
import { instantiateShotRecipe, listShotRecipes, shotCategories } from './shot-recipes.mjs';
import { synthMoods } from './synth-engine.mjs';
import { stageScore, stageLocation, refreshScore, scoreDelivery } from './creative-score.mjs';
import { creativeView, planCreative, presentationDraft, posterDelivery, splitScene } from './creative-project.mjs';
import { styles } from './scene-catalog.mjs';
import { compileMeshSpec } from './mesh-builder.mjs';
import { parseDiagramDsl, renderDiagramSvg } from './diagram-dsl.mjs';
import { auditPlatformSafeZone, planAdMatrix, platformSafeZones } from './ad-studio.mjs';
import { instantiateIndustryPack, listIndustryPacks } from './industry-packs.mjs';
import { alignKineticCaptions } from './kinetic-captions.mjs';
import { BlockPluginStore } from './block-plugins.mjs';
import { analyzeReferenceForRemake } from './reference-remake.mjs';
import { cutoutImage, generateExternalImage, replaceAssetReferences } from './media-slot.mjs';
import { jumpCutSilence } from './footage-enhance.mjs';
import { planJumpCutSwap } from './composition-jumpcut-swap.mjs';
import { measureFrames, measureMaster, measureMix, sliceAudio } from './composition-quality.mjs';
import { measureSpeech, speechPolicy } from './composition-speech.mjs';
import { composeStems, scoreAssets } from './composition-sound.mjs';
import { avWindows } from './composition-av.mjs';
import { buildSoundBinding,soundBindingView } from './composition-sound-binding.mjs';
import { RepairLedger } from './repair-ledger.mjs';
import { contactEvidence, continuityProbes, continuityReadings, directionProbes, directionTimes, framingRisks, qualityPolicy, reviewCoverage, unresolvedPlayback, validateDirection } from './composition-direction.mjs';
import { canRecheckActions, groupReviewWindows } from './action-recheck.mjs';
import {needsNormalPlayback,passedPlaybackReview,prototypePlaybackModes,timingFindings,timingWindowKey} from './composition-timing-review.mjs';
import {focusReadings,tasteSignals} from './composition-taste.mjs';
import { SharedWork } from './shared-work.mjs';
import {focusHandoffs,verifiedHandoff} from './composition-focus.mjs';
import {handoffSheet} from './continuity-trace.mjs';
import { actionCheckpoints, cameraBeats, normalizeShotPlan, productionView, revisionWindows, shotIds, shotPlanCheckpoints } from './composition-production.mjs';

import { actionRegion, commentSheet, evidenceSheet, stageSheet, motionStrip, makeComparison, referenceSheet, scanReferenceCuts, trimReference } from './composition-compare.mjs';
import { instantiateBlock } from './composition-blocks.mjs';
import { inheritReceiverFields } from './composition-route.mjs';
import { referenceVideo, normalizeReferencePlan, readReferencePlan, referencePlanFile, referencePlanView } from './composition-reference.mjs';
import { brandPalette } from './composition-brand.mjs';
import {plannedTemplateDraft,stageNativeTemplate,stagePlannedTemplates} from './native-template-application.mjs';
import { withCompositionWriteLock } from './composition-write-lock.mjs';

const textTypes=/\.(html|css|js|json|svg|txt)$/i;
const sessionKey=/^[a-z0-9_-]{1,128}$/i;
// Old plates could include automatically paged captions. Invalidate only
// affected plates, not ordinary MP4s, unrelated evidence or user projects.
const plateCaptionPolicy=2;
function usablePlate(job,versionId,film){
  return isPlate(job)&&job.state==='completed'&&job.versionId===versionId&&job.checks?.decode&&!job.checks.audio&&
    (job.renderRecipe.picture?.plateCaptionPolicy===plateCaptionPolicy||
      !film.scenePlan?.scenes.some(scene=>scene.captionPages?.length));
}

async function replaceInStage(dir,from,to){
  if(from===to)throw new Invalid('源素材与目标素材路径相同。');
  const {changes,replacedCount}=await replaceAssetReferences(dir,from,to);
  if(!replacedCount)throw new Invalid('当前版本中未找到该源素材的引用。',404);
  return {changes:changes.map(([key,value])=>[key,hash(value)]),replacedCount};
}
function creationId(title,brief,session){
  const h=hash([title,brief,session??randomUUID()]);
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
}
// Only editorial requirements can yield a preview. Technical errors, broken
// media and version conflicts still stop the export.
class ReviewRequired extends Invalid {}
function syncActionBeats(timeline,plan){
  const beats=cameraBeats(plan,timeline);
  if(hash(timeline.actionBeats??[])===hash(beats))return false;
  if(beats.length)timeline.actionBeats=beats;
  else delete timeline.actionBeats;
  return true;
}

const clipFilename=(from,to,fps)=>`review-${Math.floor(from*fps+1e-8)}-${Math.ceil(to*fps-1e-8)}.mp4`;
const repairViewerMode=target=>target.viewerMode??(target.channel==='sound'||['both','sound'].includes(target.requiredChange)||target.speechKind?'sound':'picture');
const reviewClipPolicy=6;
function repairPlaybackSegments(scope,target){
  const {fps,total}=scope;
  const start=Math.max(0,target.start-Math.ceil(fps/2));
  const end=Math.min(total,target.end+Math.ceil(fps/2));
  const segments=[];
  for(let frame=start;frame<end;frame+=12*fps)
    segments.push({from:frame/fps,to:Math.min(end,frame+12*fps)/fps});
  return segments;
}
function shortForTimeline(state,film){
  const recordings=placedRecordings(state.assets??[],film.audio);
  return shortDirectionFor({...state,format:film,recordings,scenes:film.scenePlan?.scenes});
}
const captureContext=state=>hash([state.requirements,state.direction?.id,state.shotPlan?.id,
  ...(state.preproduction&&state.direction?['action-camera-2']:[])]);
// Spot checks have their own pixels. Decisions still belong to the exact
// whole-film capture that was reviewed, even when a spot check uses 2x.
function filmDecisions(latest,run,context){
  if(!run||latest?.capturePolicy!==capturePolicy||latest.context!==context)return {};
  const {verify,qualityReview,playbackReviews}=latest;
  const reviewed=qualityReview?.evidenceRun===run&&qualityReview.capturePolicy===capturePolicy;
  return {
    ...(verify?.evidenceRun===run&&(!verify.context||verify.context===context)&&{verify}),
    ...(reviewed&&{qualityReview,playbackReviews:(playbackReviews??[]).filter(row=>row.evidenceRun===run)}),
  };
}
const prototypeComparisonKey=(directionId,trials)=>hash(['prototype-comparison-v1',directionId,trials]);

function directionAfterTemplate(state,old,film,insertedId){
  const previous=state.direction;
  if(!previous)return;
  let plan=validateDirection(previous);
  if(plan.duration!==film.duration){
    const inserted=insertedId&&film.scenePlan.scenes.find(scene=>scene.id===insertedId);
    if(!old.scenePlan||!inserted||plan.duration!==old.duration)
      throw new Invalid('模板片长与当前导演计划不符，请先对齐时长或重新制定导演计划。',409);
    const start=inserted.startFrame/film.fps, length=inserted.frames/film.fps;
    if(plan.cuts.some(cut=>cut.kind==='carry'&&Math.round(cut.at*film.fps)===inserted.startFrame))
      throw new Invalid('插入位置有导演约定的主体接续。请先重新制定该切点，或原位替换镜头。',409);
    // A point at the splice belongs to the following shot. A window ending there stays put.
    const move=at=>at>=start?at+length:at;
    const from=move(plan.from),to=plan.to>start?plan.to+length:plan.to;
    if(to-from>8)
      throw new Invalid('插镜会使原型审看窗口超过 8 秒。请先把导演试拍窗口移到插入点一侧，或原位替换镜头。',409);
    const timed=items=>items.map(item=>({...item,at:move(item.at)}));
    plan=validateDirection({...plan,duration:film.duration,from,to,beats:timed(plan.beats),cuts:timed(plan.cuts),
      ...(plan.contacts&&{contacts:timed(plan.contacts)})});
  }
  const id=hash(plan);
  return {...plan,id,plannedAtVersion:id===previous.id?previous.plannedAtVersion:state.versionId};
}

// Retry just the local renderer, at most once. Only the renderer may decide
// which completed segments are safe to reuse with the same recipe.
export async function renderWithRecovery(render,{signal,canRetry,onRetry}){
  try{return await render();}
  catch(error){
    if(signal.aborted||error instanceof Invalid||
       !/^Chromium 渲染(?:连接已关闭|连接失败|进程提前退出)。$/.test(error.message)||!await canRetry())throw error;
    signal.throwIfAborted();
    await onRetry();
    signal.throwIfAborted();
    return render();
  }
}

async function dirStats(root) {
  let bytes = 0, files = 0;
  const entries = await readdir(root, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const entry of entries) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) {
      const sub = await dirStats(full);
      bytes += sub.bytes; files += sub.files;
    } else if (entry.isFile()) {
      const info = await stat(full).catch(() => null);
      if (info) { bytes += info.size; files++; }
    }
  }
  return { bytes, files };
}

const starter=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>Pixeloop</title>
<style>html,body{margin:0;overflow:hidden;width:100%;height:100%;}body{display:grid;place-items:center;background:#191e2c;color:white;font:60px system-ui}</style></head>
<body><div id="title">Pixeloop</div><script>
window.pixeloopFrame = time => { document.getElementById('title').style.transform = 'translateY('+(Math.sin(time)*24)+'px)'; };
</script></body></html>`;

// A library badge describes the current timeline, not the requested file format.
async function hasModelAnimation(root,raw) {
  if(!raw||['poster','music'].includes(raw.creative?.kind))return false;
  if(raw.scenes?.length){
    let total=0,spatial=0;
    for(const scene of raw.scenes){
      const frames=Number(scene?.frames)||0;
      total+=frames;
      if(['model3d','stage3d'].includes(scene?.layout))spatial+=frames;
    }
    return spatial>total/2;
  }
  // Legacy custom projects do not record their renderer. Read inline scripts
  // without executing them. Cover text, attached files and comments do not count.
  const file=join(root,'index.html');
  const info=await stat(file).catch(()=>null);
  if(!info?.isFile()||info.size>2*1024*1024)return false;
  const html=await readFile(file,'utf8').catch(()=>'');
  const code=Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi),match=>match[1])
    .join('\n').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g,' ');
  return (/\bglbStage\s*\(/.test(code)||(/\bshaderStage\s*\(/.test(code)&&/\bsculptureShader\b/.test(code)))&&
    /\.\s*render\s*\(/.test(code);
}

// Reuse captured frames. Avoid a transition or a reported defect when a
// representative frame is available, without starting a renderer in the list.
export function coverSample(evidence,state,raw){
  if(!evidence||evidence.versionId!==state.versionId)return null;
  const {duration,fps}=raw??{};
  if(!(duration>0&&fps>0))return null;
  const cuts=[0,duration,...(state.direction?.cuts??[]).map(c=>c.at)];
  if(state.shotPlan?.fps===fps&&state.shotPlan.duration===duration)
    for(const shot of state.shotPlan.shots??[])cuts.push(shot.startFrame/fps);
  if(Array.isArray(raw.scenes)){
    let frame=0;
    for(const scene of raw.scenes){cuts.push(frame/fps);frame+=scene.frames??0;}
  }
  const problems=[...(evidence.issues??[]),...(evidence.qualityReview?.issues??[]).filter(i=>i.action==='revise')];
  let best=null,score=-Infinity;
  for(const sample of [...(evidence.samples??[]),...(evidence.productionSamples??[])]){
    const t=sample.time;
    if(!sample.image||!Number.isFinite(t)||t<0||t>=duration)continue;
    const distance=cuts.reduce((d,cut)=>Number.isFinite(cut)?Math.min(d,Math.abs(t-cut)):d,duration);
    const issue=problems.some(i=>Math.abs(t-i.at)<.2||t>=i.from&&t<i.to);
    const value=Math.min(1,distance/.5)-Math.abs(t/duration-.4)*.6-(issue?2:0);
    if(value>score){score=value;best={time:t,image:sample.image,versionId:state.versionId};}
  }
  return best;
}

export class NativeComposition {
  constructor({ root, ffmpeg, ffprobe, python, chromium=availableChromium(), prepareNarration }) {
    this.root=root;this.ffmpeg=ffmpeg;this.ffprobe=ffprobe;this.python=python;this.chromium=chromium;
    this.prepareNarration=prepareNarration;
    this.writes=new Map();this.renders=new Map();this.previews=new Map();this.repairPreviews=new Map();
    this.previewStarts=new Map();this.closing=false;
    this.productionActivities=new Map();this.comparisons=new Map();this.reviewRenders=new Map();
    this.playbackReceipts=new ClipPlaybackReceipts();
    this.repairs=new RepairLedger(this);
    this.inspections=new SharedWork();
    this.brandKits=new BrandKitStore(root);
    this.blockPlugins=new BlockPluginStore(root);
    this.waveforms=new Map();
    this.filmstrips=new Map();
  }

  project(projectId){
    if(!isId(projectId))throw new Invalid('工程编号无效。');
    return join(this.root,projectId);
  }

  async state(projectId){
    try{
      const file=join(this.project(projectId),'head.json');
      let state=await json(file);
      if(state?.copyBatch&&await waitForBatch(this.root,state.copyBatch))state=await json(file);
      if(state?.projectId!==projectId||!isId(state.versionId)||typeof state.title!=='string'||typeof state.revision!=='string')
        throw new Invalid('作品记录不完整，原文件已保留。',409);
      return state;
    }
    catch(error){if(error.code==='ENOENT')throw new Invalid('找不到 Pixeloop 工程。',404);throw error;}
  }

  async ownWrite(projectId,task,signal){
    signal?.throwIfAborted();
    const previous=this.writes.get(projectId);
    // A cancelled waiter may leave immediately. Keep its queue slot until the
    // predecessor finishes so a later writer cannot pass the current owner.
    let cancel;
    const waiting=previous&&signal&&new Promise((_,reject)=>{
      cancel=()=>reject(signal.reason);
      signal.addEventListener('abort',cancel,{once:true});
    });
    const turn=previous?.catch(()=>{})??Promise.resolve();
    const pending=turn.then(()=>{
      if(cancel)signal.removeEventListener('abort',cancel);
      return withCompositionWriteLock(this.root,projectId,task,signal);
    }).finally(()=>{
      if(this.writes.get(projectId)===pending)this.writes.delete(projectId);
    });
    this.writes.set(projectId,pending);
    return waiting?Promise.race([pending,waiting]):pending;
  }

  create(request){return this.#createInitial(request);}

  async createPresentation(request,signal){
    const draft=presentationDraft(request);
    if(!draft)return;
    if(draft.brand.palette)draft.brand.palette=brandPalette(draft.brand.palette);
    const options={...request.options,fps:draft.creative.fps,duration:draft.creative.duration};
    return this.#createInitial({...request,options},undefined,draft,signal);
  }

  async createCreative(input,signal){
    signal?.throwIfAborted();
    const plan=planCreative(input);
    const {title,brief,aspectRatio,fps,duration,kind}=plan.creative;
    const created=await this.#createInitial({title,brief:brief||title,session:input.session,
      options:{aspectRatio,fps,duration,mode:'fast',requestTitle:hash([kind,plan.creative])}},
      plan.html?plan:undefined,plan,signal);
    const needsArtwork = kind==='film' && requestsIllustration(brief) &&
      !plan.scenes?.some(scene=>scene.continuous || scene.stage3d);
    const kindOfDemo=kind==='film'&&demonstration(brief);
    if(kindOfDemo&&!plan.scenes?.some(s=>s.continuous?.presentation))
      return {...created,draftOnly:true,next:demonstrationNotes(kindOfDemo)};
    return kind==='film'&&(requestsAction(brief)||needsArtwork)?{...created,draftOnly:true,
      next:'已生成排版草稿。连续动作仍需在当前工程内编写并实拍核对，不能用字幕代替。'}:created;
  }

  updateCreative({projectId,revision,versionId,...input},signal){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const next=await this.commit(state,'调整海报设计',async dir=>{
        signal?.throwIfAborted();
        const raw=await json(join(dir,'composition.json'));
        if(raw.creative?.kind!=='poster'||input.kind&&input.kind!=='poster')
          throw new Invalid('请在海报工程中修改海报。');
        const {creative,html,width,height}=planCreative({...raw.creative,...input});
        if(hash(creative)===hash(raw.creative))return {changes:[]};
        Object.assign(raw,{creative,width,height});
        await writeFile(join(dir,'index.html'),html);
        await atomic(join(dir,'composition.json'),raw);
        return {changes:[['index.html',hash(html)],['composition.json',hash(raw)]],
          title:creative.title,requirements:creative.brief||creative.title};
      });
      return {projectId,revision:next.revision,versionId:next.versionId};
    });
  }

  async setStyle({projectId,revision,versionId,style},signal){
    if(typeof style!=='string'||!Object.hasOwn(styles,style))throw new Invalid('请选择有效的画面风格。');
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const raw=await json(join(this.version(projectId,versionId),'composition.json'));
    if(raw.creative?.kind==='poster')return this.updateCreative({projectId,revision,versionId,style},signal);
    if(!raw.scenes?.length)throw new Invalid('此工程使用自定义画面，请在画面源码中调整主题。');
    return this.saveScenes({projectId,revision,versionId,scenes:raw.scenes,brand:{...raw.brand,style},
      summary:`切换风格：${styles[style].label}`},signal);
  }

  // A retry arrives after the inbox has been cleared. Match the exact
  // creation request rather than whichever project was last opened.
  async hasMaterialCut({title,brief=title,session}){
    if(typeof session!=='string'||!sessionKey.test(session))return false;
    const id=creationId(title,brief,session);
    const state=await optionalJson(join(this.project(id),'head.json'));
    return !!(state?.materialCut||state?.assets?.some(a=>a.recording||staticImage(a.path)||referenceVideo(a.path)));
  }

  #createInitial({title,brief,session,options={}},htmlImport,plan,signal){
    const projectId=creationId(options.requestTitle??title,brief,session);
    return this.ownWrite(projectId,async()=>{
      if(typeof title!=='string'||!title.trim()||title.length>100||typeof brief!=='string'||!brief.trim()||brief.length>8000)
        throw new Invalid('请填写工程片名和创作要求。');
      const project=this.project(projectId);
      await mkdir(join(project,'versions'),{recursive:true,mode:0o700});
      let state=await json(join(project,'head.json')).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
      const created=!state;
      if(!state){
        const versionId=randomUUID();
        const version=this.version(projectId,versionId);
        const small=options.resolution==='720p';
        const shortSide=small?720:1080;
        const longSide=small?1280:1920;
        const portrait=options.aspectRatio==='4:5'||options.aspectRatio==='9:16';
        const height=options.aspectRatio==='4:5'?shortSide*5/4:portrait?longSide:shortSide;
        const raw={sketchVersion:options.sketchVersion??currentSketch,width:htmlImport?.width??(portrait?shortSide:longSide),height:htmlImport?.height??height,
          fps:htmlImport?.fps??options.fps??30,duration:htmlImport?.duration??options.duration??5,audio:[],narrationPriority:true,
          domain:options.nativeDomain,brand:options.nativeStyle||options.brandPalette?{style:options.nativeStyle,palette:brandPalette(options.brandPalette)??undefined}:undefined};
        if(plan?.scenes||plan?.creative)Object.assign(raw,{creative:plan.creative,brand:plan.brand,scenes:plan.scenes,director:plan.director});
        if(!htmlImport&&(!plan?.creative||plan.creative.kind==='film')){
          const typefaces=requestedTypefaces(brief,undefined,{create:true});
          if(typefaces)raw.typefaces=typefaces;
        }
        const html=htmlImport?.html??starter;
        const preferences=options.desktopPreferences;
        const requirements=preferences&&Object.keys(preferences).length?brief+'\n桌面创作设置 '+JSON.stringify(preferences):brief;
        const mode=options.mode==='fast'?'fast':'verified';
        state={projectId,title,requirements,...(options.materialCut&&{materialCut:true}),...(options.preproduction&&{preproduction:options.preproduction}),...(mode==='fast'&&{mode}),...(options.trackSource&&{trackSource:options.trackSource}),
          ...(options.illustrated && {illustrated:true}),
          ...(options.templateChoice&&{templateChoice:options.templateChoice}),...(options.soundtrack&&{templateSoundtrack:options.soundtrack}),
          ...(options.creativeNotes?.length&&{creativeNotes:options.creativeNotes}),versionId,assets:[],updated:Date.now(),
          summary:plan?.creative?({poster:'海报设计',music:'原创配乐',film:'导演分镜'})[plan.creative.kind]:plan?.scenes?'导入分镜':htmlImport?'导入外部 HTML 动画工程':'正在编排镜头'};
        const staged=await mkdtemp(join(project,'versions','staged-'));
        try{
          if(plan?.openingArt)raw.scenes[0].asset=plan.openingArt.path;
          const art=plan?.openingArt?[plan.openingArt]:plan?.illustrations??[];
          for(const {path,name,svg} of art){
            const file=join(staged,path);
            await mkdir(dirname(file),{recursive:true});
            await writeFile(file,svg);
            state.assets.push({id:randomUUID(),path,name,sha256:await shaFile(file)});
          }
          if(plan?.creative?.withMusic||plan?.creative?.withEffects)await stageScore({dir:staged,raw,assets:state.assets,
            effectsOnly:!plan.creative.withMusic,ffmpeg:this.ffmpeg,
            mood:plan.creative.mood,bpm:plan.creative.bpm,brandName:plan.creative.brandName||raw.brand?.name||'',signal});
          else if(['film','music'].includes(plan?.creative?.kind)){
            await stageLocation({dir:staged,raw,assets:state.assets,signal});
            if(plan.creative.kind==='music' && !raw.studioAmbience?.ambiencePath)
              throw new Invalid('这段时间内没有可听的环境声，请缩短静音时长。');
          }
          const timeline=JSON.stringify(raw,null,2)+'\n';
          state.revision=hash([html,timeline]);
          await writeFile(join(staged,'index.html'),html);
          await writeFile(join(staged,'composition.json'),timeline);
          await readTimeline(staged);
          signal?.throwIfAborted();
          await rename(staged,version);
          try{await atomic(join(project,'head.json'),state);}
          catch(error){await rm(version,{recursive:true,force:true});throw error;}
        }finally{await rm(staged,{recursive:true,force:true});}
      }
      if(typeof session==='string' && sessionKey.test(session))await this.bindSession(session,projectId);
      return {projectId,title,revision:state.revision,versionId:state.versionId,starter:'index.html',timeline:'composition.json',...(htmlImport&&{created})};
    });
  }

  version(projectId,versionId){
    if(!isId(versionId))throw new Invalid('版本编号无效。');
    return join(this.project(projectId),'versions',versionId);
  }

  async commit(state,summary,change,{baseVersionId=state.versionId}={}){
    return commitVersion(this,this.project(state.projectId),state,summary,change,baseVersionId);
  }

  same(state,revision,versionId){
    if(state.revision!==revision||state.versionId!==versionId)throw new Invalid('VERSION_CONFLICT: 工程已经更新。',409);
  }

  save({projectId,revision,versionId,files,summary,batchFeedback,removeCaptions=false,replaceRecording=false,shots=[],stage}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      if (stage) {
        const plan = state.shotPlan;
        const root = this.version(projectId, versionId);
        if (!state.illustrated || !plan || plan.id !== stage.planId || plan.review?.briefHash !== hash(state.requirements) ||
            plan.review.referenceHash !== hash(await readReferencePlan(root)))
          throw new Invalid('请读取当前工程并使用最新已审分镜。', 409);
        const html = await readFile(join(root,'index.html'),'utf8');
        const timeline = await readTimeline(root);
        if (timeline.scenePlan || html !== starter && !html.includes('data-story-clock="'))
          throw new Invalid('当前工程已有自定义画面，请直接修改现有源码。', 409);
        files = stageFiles(plan, timeline, stage.paint);
        shots = plan.shots.map(shot => shot.id);
      }
      const ids=shotIds(shots,state.shotPlan);
      const changedFiles=[];
      const plan=state.shotPlan;
      const directed=state.preproduction&&plan?.review?.verdict==='proceed'&&
        plan.review.briefHash===hash(state.requirements)&&state.direction?.risk?.shotPlanId===plan.id;
      const next=await this.commit(state,summary,async dir=>{
        const changes=[];
        let amended;
        for(const item of files){
          let {path,content}=item;
          const key=projectPath(path);
          if(key===referencePlanFile)throw new Invalid('请通过参考重制计划保存对应镜头。');
          if(!textTypes.test(key)||typeof content!=='string'||Buffer.byteLength(content)>2_097_152)throw new Invalid('工程源码类型或大小不受支持。');
          const file=join(dir,key);
          const before=await readFile(file,'utf8').catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
          if(before===content)continue;
          if(key==='paint.js'&&files.length===1&&!stage){
            amended=revisedBoard(state,before,content);
          }
          if(key==='composition.json'&&before){
            const current=JSON.parse(before),candidate=JSON.parse(content);
            if(directed){
              syncActionBeats(candidate,plan);
              if(current.actionCamera&&current.actionCamera===state.direction.selection?.winner&&candidate.actionCamera===undefined)
                candidate.actionCamera=current.actionCamera;
              content=JSON.stringify(candidate,null,2)+'\n';
            }
            // A new drawing script frequently supplies a fresh clock without
            // repeating the brief. Keep its type direction unless explicitly reset.
            if(candidate.sketchVersion===undefined){
              candidate.sketchVersion=sketchVersion(current.sketchVersion);
              content=JSON.stringify(candidate,null,2)+'\n';
            }
            if(current.typefaces&&candidate.typefaces===undefined){
              candidate.typefaces=current.typefaces;
              content=JSON.stringify(candidate,null,2)+'\n';
            }
            if(current.soundBindings?.length && candidate.soundBindings===undefined){
              candidate.soundBindings=current.soundBindings;
              content=JSON.stringify(candidate,null,2)+'\n';
            }
            if(preserveTakes(current,candidate,state.assets,replaceRecording===true))
              content=JSON.stringify(candidate,null,2)+'\n';
            if(current.narrationPriority!==undefined&&candidate.narrationPriority===undefined){
              candidate.narrationPriority=current.narrationPriority;
              content=JSON.stringify(candidate,null,2)+'\n';
            }
            if(current.scenes||JSON.parse(content).scenes){
              throw new Invalid('请通过镜头时间线保存镜头与同步旁白。',409);
            }
            if(current.brand?.palette&&hash(brandPalette(current.brand.palette))!==hash(brandPalette(JSON.parse(content).brand?.palette)))
              throw new Invalid('全片品牌色已经设置，请保留色板或在品牌设置里修改。',409);
            if(!removeCaptions&&current.captionChecks&&!JSON.parse(content).captionChecks){
              throw new Invalid('当前工程启用了字幕验收。保留字幕时请同时保留验收配置。',409);
            }
          }
          if(before===content)continue;
          await mkdir(dirname(file),{recursive:true});await writeFile(file,content);
          changes.push([key,hash(content)]);changedFiles.push(key);
        }
        if(!stage&&state.illustrated&&plan?.goals&&plan.review?.verdict==='proceed'&&
           plan.review.briefHash===hash(state.requirements)&&files.some(item=>item.path==='paint.js')&&
           !files.some(item=>item.path==='index.html')&&plan.review.referenceHash===hash(await readReferencePlan(dir))){
          const file=join(dir,'index.html');
          const bound=syncStageCues(await readFile(file,'utf8'),amended??plan,await readTimeline(dir));
          if(bound){
            await writeFile(file,bound);
            changes.push(['index.html',hash(bound)]);changedFiles.push('index.html');
          }
        }
        if(directed&&changes.length&&!changedFiles.includes('composition.json')){
          const key='composition.json',file=join(dir,key),raw=await json(file);
          if(syncActionBeats(raw,plan)){
            const content=JSON.stringify(raw,null,2)+'\n';
            await writeFile(file,content);
            changes.push([key,hash(content)]);changedFiles.push(key);
          }
        }
        const shotPlan=amended??(ids.length?{...state.shotPlan,authored:[...new Set([...state.shotPlan.authored,...ids])],
          working:state.shotPlan.working.filter(id=>!ids.includes(id))}:undefined);
        // The desktop binds a session batch to one version only.
        // Commit the user's exact notes together with the literal copy edit.
        // A separate requirements tool call already advanced the version.
        let revisionBrief;
        if(amended&&typeof batchFeedback==='string'&&batchFeedback.length<=12000){
          const requirements=state.requirements+'\n\n最新用户修订要求，覆盖与之冲突的早期要求。原时间和镜头名仅用于定位，冒号后为修改意见。\n'+batchFeedback;
          await atomic(join(dir,'brief-revision.json'),{previous:state.requirements,current:requirements});
          changes.push(['brief-revision.json',hash(requirements)]);
          revisionBrief={requirements,title:revisionTitle(state,batchFeedback)};
        }
        return {changes,shotPlan,...revisionBrief,releaseRecordings:replaceRecording===true};
      });
      const {direction:d}=next;
      const pending=next.preproduction&&d?.alternatives?.length&&!d.selection&&
        d.risk?.shotPlanId===next.shotPlan?.id&&d.alternatives.every(a=>['master','follow','orbit'].includes(a.id));
      return {projectId,revision:next.revision,versionId:next.versionId,changedFiles,
        ...(next.shotPlan?.id!==plan?.id&&{updatedPlanId:next.shotPlan?.id,
          next:'分镜文字已同步。调用 pixeloop_quality_review 时会先核对当前分镜。'}),
        ...(pending&&{next:'关键镜头 '+d.risk.shotId+' 尚未选定。共用画面就绪后立即用本次版本调用 pixeloop_shoot。它会自动渲染不同机位并独立选片。'})};
    });
  }

  patch(args,signal){return patchFiles(this,args,signal);}

  updateRequirements({projectId,revision,versionId,feedback,projectTitle}){
    if(typeof feedback!=='string'||!feedback.trim()||feedback.length>3000)throw new Invalid('请提供明确的用户修订要求。');
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const addition=`\n\n最新用户修订要求，覆盖与之冲突的早期要求。\n${feedback.trim()}`;
      const title=revisionTitle(state,feedback,projectTitle);
      const repeated=state.requirements.endsWith(addition);
      if(repeated&&(!title||title===state.title))return {projectId,revision,versionId,title:state.title,requirements:state.requirements};
      const requirements=repeated?state.requirements:state.requirements+addition;
      const prior=await json(join(this.version(projectId,versionId),'composition.json'));
      const typefaces=prior.creative&&prior.creative.kind!=='film'?prior.typefaces:requestedTypefaces(feedback,prior.typefaces);
      const changed=hash(typefaces??{})!==hash(prior.typefaces??{});
      const next=await this.commit(state,changed?'更新影片字体':'已记录用户修订要求',async dir=>{
        const content=JSON.stringify({previous:state.requirements,current:requirements},null,2);
        const path='brief-revision.json';
        await writeFile(join(dir,path),content);
        const direction=state.preproduction&&state.direction?{...state.direction,selection:undefined,prototype:undefined,trials:undefined,comparison:undefined}:
          state.direction?.alternatives&&!state.direction.selection?{
          ...state.direction,trials:undefined,comparison:undefined,
        }:undefined;
        const changes=[[path,hash(content)]];
        if(title&&title!==state.title)changes.push(['title',hash(title)]);
        if(!changed)return {changes,requirements,direction,title};
        const raw={...prior};
        if(typefaces)raw.typefaces=typefaces;else delete raw.typefaces;
        await atomic(join(dir,'composition.json'),raw);
        changes.push(['composition.json',hash(raw)]);
        return {changes,requirements,direction,title,impact:[[0,Math.round(raw.duration*raw.fps)]]};
      });
      return {projectId,revision:next.revision,versionId:next.versionId,title:next.title,requirements,
        ...(changed&&{typefaces:typefaces??{},typefacesChanged:true})};
    });
  }

  inbox(session){
    if(typeof session!=='string'||!sessionKey.test(session))throw new Invalid('会话编号无效。');
    return join(this.root,'source-inbox',session);
  }

  async pendingSources(session,{previews=false}={}){
    const dir=this.inbox(session);
    const files=await readdir(dir).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
    const items=await Promise.all(files.filter(file=>/^[a-f0-9-]{36}\.json$/.test(file)).map(file=>optionalJson(join(dir,file))));
    const sorted=items.filter(Boolean).sort((a,b)=>(a.addedAt??0)-(b.addedAt??0));
    if(!previews)for(const item of sorted)delete item.thumbnail;
    const order=await optionalJson(join(dir,'recording-order.json'));
    if(!Array.isArray(order))return sorted;
    const rank=new Map(order.map((id,i)=>[id,i]));
    const takes=sorted.filter(item=>item.kind==='recording')
      .sort((a,b)=>(rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity));
    let i=0;
    return sorted.map(item=>item.kind==='recording'?takes[i++]:item);
  }

  orderRecordings(session,ids){
    const dir=this.inbox(session);
    return this.ownWrite(dir,async()=>{
      const items=await this.pendingSources(session);
      const valid=new Set(items.filter(i=>i.kind==='recording').map(i=>i.id));
      if(!Array.isArray(ids)||!ids.length||ids.length!==valid.size||new Set(ids).size!==ids.length||ids.some(id=>!valid.has(id)))
        throw new Invalid('录音列表已更新，请重新选择顺序。',409);
      await atomic(join(dir,'recording-order.json'),ids);
      return this.pendingSources(session,{previews:true});
    });
  }

  async previewRecording(session,id,signal){
    const dir=this.inbox(session);
    if(!isId(id))throw new Invalid('录音编号无效。');
    const item=await optionalJson(join(dir,id+'.json'));
    if(item?.kind!=='recording'||item.id!==id)throw new Invalid('录音已移除或已用于创作。',404);
    return audition(join(dir,id+'.upload'),item,this.ffmpeg,signal);
  }

  async stageSource(session,name,path){
    return this.ownWrite(this.inbox(session),()=>this.snapshotInboxItem(session,name,path));
  }

  stageRecordings(session,files,signal){
    return this.ownWrite(this.inbox(session),async()=>{
      const existing=new Set((await this.pendingSources(session)).map(item=>item.id));
      const added=new Set();
      try{
        for(const {name,path} of files){
          signal?.throwIfAborted();
          if(inboxKind(name)!=='recording')throw new Invalid('请选择讲解录音。');
          const item=await this.snapshotInboxItem(session,name,path);
          if(!existing.has(item.id))added.add(item.id);
        }
        signal?.throwIfAborted();
      }catch(error){
        for(const id of added)await this.removeSourceFromInbox(session,id,true);
        throw error;
      }
    });
  }

  async snapshotInboxItem(session,name,path){
    const kind=inboxKind(name);
    if(!kind)throw new Invalid('资料文件类型不支持。');
    const dir=this.inbox(session), id=randomUUID();
    await mkdir(dir,{recursive:true,mode:0o700});
    const snapshot=join(dir,id+'.upload');
    const file=await stat(path);
    if(!file.isFile()||!file.size||file.size>sourceLimit)throw new Invalid('请选择 50 MB 以内的非空文件。');
    try{
      await copyFile(path,snapshot);
      const originalName=name;
      if(kind==='image')name=await preparePhoneCopy(snapshot,name,this.python);
      const dimensions=kind==='image'?await readStaticImage(snapshot,name,{python:this.python,thumbnail:true}):null;
      // A retried upload must not reserve twice the time of a single take.
      if(kind==='recording'){
        const digest=await shaFile(snapshot);
        for(const prior of await this.pendingSources(session)){
          if(prior.kind==='recording'&&await shaFile(join(dir,prior.id+'.upload'))===digest){
            await rm(snapshot,{force:true});
            return prior;
          }
        }
      }
      const recording=kind==='recording'?await readRecording(snapshot,name,this):null;
      if(recording)voiceDuration([...await this.pendingSources(session),{kind,duration:recording.duration}]);
      const item={id,name,...(originalName!==name&&{originalName}),addedAt:Date.now(),...(kind!=='document'&&{kind}),...dimensions,...recording};
      if(kind==='document'&&/\.srt$/i.test(name)){
        if(file.size>256000)throw new Invalid('字幕文件过长，请分段导入。');
        item.subtitleEnd=readSrt(await readFile(snapshot,'utf8')).at(-1).endMs/1000;
      }
      await atomic(join(dir,id+'.json'),item);
      const {thumbnail,...summary}=item;
      return summary;
    }catch(error){await rm(snapshot,{force:true});throw error;}
  }

  async removeSourceFromInbox(session,id,locked=false){
    if(!locked)return this.ownWrite(this.inbox(session),()=>this.removeSourceFromInbox(session,id,true));
    if(!isId(id))throw new Invalid('资料编号无效。');
    const dir=this.inbox(session);
    await rm(join(dir,id+'.json'),{force:true});
    await rm(join(dir,id+'.upload'),{force:true});
  }

  async attachSources(session,projectId,signal,{useVoice=true,expectedIds}={}){
    const inbox=this.inbox(session);
    return this.ownWrite(inbox,async()=>{
      const pending=await this.pendingSources(session);
      if(!pending.length)return [];
      if(expectedIds&&(pending.length!==expectedIds.length||pending.some((item,i)=>item.id!==expectedIds[i])))
        throw new Invalid('待用素材已变化，请按最新列表重新创建。',409);
      const files=[],documents=[];
      for(const {id,name,kind,duration,pauses,pauseLengths,gain,activeStart,activeEnd,emphasis} of pending){
        const file={id,name,source:join(inbox,id+'.upload')};
        if(kind==='recording')file.recording={duration,pauses,pauseLengths,gain,activeStart,activeEnd,emphasis,...(!useVoice&&{disabled:true})};
        if(file.recording||kind==='reference'||kind==='image')files.push(file);
        else documents.push(file);
      }
      // Commit the entire selection before acknowledging any upload. Retrying
      // after interrupted cleanup reuses the same assets, tracks and sources.
      const {paths,sources}=await this.importMediaBatch(projectId,files,signal,null,null,{placeVoice:useVoice,documents});
      for(const item of pending)await this.removeSourceFromInbox(session,item.id,true);
      if(files.some(f=>f.recording))await rm(join(inbox,'recording-order.json'),{force:true});
      return [
        ...files.map(({name},i)=>({name,kind:'media',path:paths[i]})),
        ...documents.map(({name},i)=>({name,kind:'source',...(sources?.[i]?.id&&{sourceId:sources[i].id})})),
      ];
    });
  }

  async importSource(projectId,path,name,signal){
    const {projectId:id,revision,versionId,sources}=await this.importMediaBatch(projectId,[],signal,null,null,
      {documents:[{source:path,name}]});
    return {projectId:id,revision,versionId,source:sources[0]};
  }

  async source({projectId,sourceId,start=1,limit=4}){
    const state=await this.state(projectId);
    return sourcePage(this.version(projectId,state.versionId),sourceId,start,limit);
  }

  setNarrationPriority({projectId,revision,versionId,enabled}){
    if(typeof enabled!=='boolean')throw new Invalid('请选择是否启用旁白优先。');
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const next=await this.commit(state,'调整旁白与配乐',async dir=>{
        const file=join(dir,'composition.json'),raw=await json(file);
        if(raw.narrationPriority===enabled)return {changes:[]};
        const content=JSON.stringify({...raw,narrationPriority:enabled},null,2)+'\n';
        await writeFile(file,content);
        return {changes:[['composition.json',hash(content)]],impact:[[0,Math.round(raw.duration*raw.fps)]]};
      });
      return {projectId,revision:next.revision,versionId:next.versionId};
    });
  }

  applyBrandKit({projectId,revision,versionId,kitId}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const kit=await this.brandKits.get(kitId);
      const next=await this.commit(state,`套用品牌包：${kit.name}`,async dir=>{
        const file=join(dir,'composition.json'),raw=await json(file);
        raw.brand={...(raw.brand??{}),...(kit.brandName&&{name:kit.brandName}),...(kit.style&&{style:kit.style}),...(kit.palette&&{palette:kit.palette})};
        if(kit.vibe)raw.vibe=kit.vibe;
        const content=JSON.stringify(raw,null,2)+'\n';
        await writeFile(file,content);
        return {changes:[['composition.json',hash(content)]],impact:[[0,Math.round(raw.duration*raw.fps)]]};
      });
      return {projectId,revision:next.revision,versionId:next.versionId,kit};
    });
  }

  async waveform({projectId,versionId,bins=160},signal){
    const state=await this.state(projectId);
    const target=versionId??state.versionId;
    const key=`${projectId}:${target}:${bins}`;
    if(this.waveforms.has(key))return this.waveforms.get(key);
    const root=this.version(projectId,target);
    const film=await readTimeline(root);
    const result=await computeWaveform({root,film,ffmpeg:this.ffmpeg,bins,signal});
    if(this.waveforms.size>64)this.waveforms.clear();
    this.waveforms.set(key,result);
    return result;
  }

  async filmstrip({projectId,deliveryId,count=12,thumbWidth=160},signal){
    // Keep the strip tied to the playing MP4, including during concurrent edits.
    const directory=exportDirectory(this.project(projectId));
    let item;
    if(deliveryId!==undefined){
      if(!isId(deliveryId))throw new Invalid('导出编号无效。');
      const record=await optionalJson(join(directory,deliveryId,'job.json'));
      item=await availableExport(this.project(projectId),deliveryId,record,{access:true});
    }else{
      const {versionId}=await this.state(projectId);
      item=(await exportRecords(this.project(projectId))).find(job=>isMovie(job)&&job.versionId===versionId);
    }
    if(!isMovie(item))return null;
    const exp={...item,path:join(directory,item.id,'film.mp4')};
    const key=`${projectId}:${exp.id}:${count}:${thumbWidth}`;
    if(this.filmstrips.has(key))return this.filmstrips.get(key);
    const strip=await generateFilmstrip({
      videoSource:exp.path,
      duration:exp.checks?.duration??(await readTimeline(this.version(projectId,exp.versionId))).duration,
      ffmpeg:this.ffmpeg,
      count,
      thumbWidth,
      signal,
    });
    if(this.filmstrips.size>32)this.filmstrips.clear();
    this.filmstrips.set(key,strip);
    return strip;
  }

  async kineticCaptions({projectId,versionId,cues,style='karaoke',emphasis=[]},signal){
    const state=await this.state(projectId);
    const target=versionId??state.versionId;
    const root=this.version(projectId,target);
    const film=await readTimeline(root);
    return alignKineticCaptions({root,film,cues,style,emphasis,ffmpeg:this.ffmpeg,signal});
  }

  async renderImage({projectId,revision,versionId,at,format='png',scale=2,quality=94,transparent=false,aspectRatio,width,height},signal){
    const state=await this.state(projectId);
    const targetVersion=versionId??state.versionId;
    if(revision!==undefined)this.same(state,revision,targetVersion);
    const root=this.version(projectId,targetVersion);
    const id=randomUUID();
    const dir=join(this.project(projectId),'images',id);
    await mkdir(dir,{recursive:true,mode:0o700});
    const ext=stillFormats[String(format).toLowerCase()]?.ext??'png';
    const filename=`still.${ext}`;
    const result=await renderStillImage({
      root,output:join(dir,filename),chromium:this.chromium,at,format,scale,quality,transparent,aspectRatio,width,height,signal,
    }).catch(async error=>{
      await rm(dir,{recursive:true,force:true}).catch(()=>{});
      throw error;
    });
    const mediaPath=`/api/compositions/${projectId}/images/${id}/${filename}`;
    return {id,projectId,versionId:targetVersion,filename,mediaPath,...result};
  }

  async renderCarousel({projectId,revision,versionId,format='png',scale=2,quality=94,transparent=false,aspectRatio,width,height,times,maxSlides=12},signal){
    const state=await this.state(projectId);
    const targetVersion=versionId??state.versionId;
    if(revision!==undefined)this.same(state,revision,targetVersion);
    const root=this.version(projectId,targetVersion);
    const id=randomUUID();
    const dir=join(this.project(projectId),'images',id);
    const result=await renderCarouselImages({
      root,outDir:dir,chromium:this.chromium,format,scale,quality,transparent,aspectRatio,width,height,times,maxSlides,signal,
    });
    return {
      id,projectId,versionId:targetVersion,
      ...result,
      slides:result.slides.map(s=>({...s,mediaPath:`/api/compositions/${projectId}/images/${id}/${s.filename}`})),
      ...(result.zipFilename&&{zipMediaPath:`/api/compositions/${projectId}/images/${id}/${result.zipFilename}`}),
    };
  }

  imageFile(projectId,imageId,filename){
    if(!isId(projectId)||!isId(imageId)||!/^(?:still|slide-\d{2}|channel-(?:\d+x\d+|A4|transparent))\.(?:png|jpg|webp)$|^(?:carousel|design-pack)\.zip$|^poster\.pdf$/.test(filename))
      throw new Invalid('找不到所请求的静图文件。',404);
    const ext=extname(filename).slice(1).toLowerCase();
    const mime=ext==='png'?'image/png':ext==='webp'?'image/webp':ext==='jpg'?'image/jpeg':ext==='pdf'?'application/pdf':'application/zip';
    return {path:join(this.project(projectId),'images',imageId,filename),mime};
  }

  async renderPdf({projectId,revision,versionId,at,aspectRatio,width,height},signal){
    const state=await this.state(projectId);
    const targetVersion=versionId??state.versionId;
    if(revision!==undefined)this.same(state,revision,targetVersion);
    const root=this.version(projectId,targetVersion);
    if((!aspectRatio||aspectRatio==='source')&&!width&&!height){
      const {creative}=await json(join(root,'composition.json'));
      if(creative?.kind==='poster'&&creative.aspectRatio==='A4')aspectRatio='A4';
    }
    const id=randomUUID();
    const dir=join(this.project(projectId),'images',id);
    await mkdir(dir,{recursive:true,mode:0o700});
    const filename='poster.pdf';
    const result=await renderVectorPdf({root,output:join(dir,filename),chromium:this.chromium,at,aspectRatio,width,height,signal});
    return {id,projectId,versionId:targetVersion,filename,mediaPath:`/api/compositions/${projectId}/images/${id}/${filename}`,...result};
  }

  async renderDesignPack({projectId,revision,versionId,at,channels,format='png',scale=2,quality=94,includePdf=true,includeTransparent=false},signal){
    const state=await this.state(projectId);
    const targetVersion=versionId??state.versionId;
    if(revision!==undefined)this.same(state,revision,targetVersion);
    const root=this.version(projectId,targetVersion);
    const id=randomUUID();
    const dir=join(this.project(projectId),'images',id);
    const result=await renderDesignPack({root,outDir:dir,chromium:this.chromium,at,channels,format,scale,quality,includePdf,includeTransparent,signal});
    return {
      id,projectId,versionId:targetVersion,
      ...result,
      assets:result.assets.map(a=>({...a,mediaPath:`/api/compositions/${projectId}/images/${id}/${a.filename}`})),
      ...(result.pdf&&{pdf:{...result.pdf,mediaPath:`/api/compositions/${projectId}/images/${id}/${result.pdf.filename}`}}),
      ...(result.zipFilename&&{zipMediaPath:`/api/compositions/${projectId}/images/${id}/${result.zipFilename}`}),
    };
  }

  async auditImage({projectId,versionId,at,aspectRatio,width,height},signal){
    const state=await this.state(projectId);
    const targetVersion=versionId??state.versionId;
    const root=this.version(projectId,targetVersion);
    return auditStillImage({root,chromium:this.chromium,at,aspectRatio,width,height,signal});
  }

  async synthesizeMusic({projectId,revision,versionId,mood,bpm,chords,cues,attach=true,brief},signal){
    if(brief!==undefined&&(typeof brief!=='string'||brief.length>8000))throw new Invalid('配乐要求须为 8000 字以内的文本。');
    if(bpm!==undefined&&(!Number.isFinite(bpm)||bpm<55||bpm>180))throw new Invalid('配乐速度须在 55–180 BPM 之间。');
    if(mood!==undefined&&!Object.hasOwn(synthMoods,mood))throw new Invalid('未知的配乐氛围。');
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision??state.revision,versionId??state.versionId);
      let result;
      const next=await this.commit(state,attach?(mood?`配乐：${synthMoods[mood].label}`:'调整配乐'):'生成配乐素材',async dir=>{
        const file=join(dir,'composition.json'),raw=await json(file),assets=[...state.assets];
        const before=hash(raw);
        const board=state.illustrated&&state.shotPlan;
        const shotPlan=board?.review?.briefHash===hash(state.requirements)&&
          board.review.referenceHash===hash(await readReferencePlan(dir))?board:undefined;
        result=await stageScore({dir,raw,assets,shotPlan,mood,bpm,chords,cues,attach,signal,ffmpeg:this.ffmpeg,
          brief:state.requirements,revisionBrief:brief,revise:true,
          brandName:raw.studioScore?.brandName??(raw.brand?.name||raw.creative?.brandName||'')});
        if(before===hash(raw))return {changes:[]};
        await atomic(file,raw);
        return {changes:[['composition.json',hash(raw)]],assets};
      });
      const tracks=result.attached?(await readTimeline(this.version(projectId,next.versionId))).gainTracks:undefined;
      return {...result,projectId,revision:next.revision,versionId:next.versionId,...(tracks&&{mixTracks:tracks})};
    });
  }

  async build3dModel({projectId,revision,versionId,name='parametric-model',parts,renderSheet=false},signal){
    const state=await this.state(projectId);
    const targetVersion=versionId??state.versionId;
    if(revision!==undefined)this.same(state,revision,targetVersion);
    const builder=compileMeshSpec({parts});
    const tmpDir=await mkdtemp(join(tmpdir(),'pixeloop-glb-'));
    try{
      const safeName=String(name).replace(/[^a-z0-9_-]/gi,'-').slice(0,40)||'model';
      const glbPath=join(tmpDir,`${safeName}.glb`);
      const built=await builder.saveGlb(glbPath);
      const imported=await this.importMedia(projectId,randomUUID(),glbPath,`${safeName}.glb`,signal);
      let sheet=null;
      if(renderSheet){
        const imgId=randomUUID();
        const imgDir=join(this.project(projectId),'images',imgId);
        await mkdir(imgDir,{recursive:true,mode:0o700});
        const outPng=join(imgDir,'still.png');
        const res=await render3dContactSheet({glbPath,output:outPng,chromium:this.chromium,title:`${safeName.toUpperCase()} · 4-UP`,signal});
        sheet={id:imgId,mediaPath:`/api/compositions/${projectId}/images/${imgId}/still.png`,...res};
      }
      return {...imported,parts:built.parts,bytes:built.bytes,...(sheet&&{sheet})};
    }finally{
      await rm(tmpDir,{recursive:true,force:true});
    }
  }

  async renderDiagram({projectId,dsl,title,surface,text,accent,width=1280,height=680},signal){
    const graph=parseDiagramDsl(dsl);
    let palette={};
    if(projectId){
      const state=await this.state(projectId);
      const film=await readTimeline(this.version(projectId,state.versionId));
      palette=film.palette??{};
    }
    const svg=renderDiagramSvg(graph,{
      title:title??'',
      surface:surface??palette.surface??'#040915',
      text:text??palette.text??'#f8fafc',
      accent:accent??palette.accent??'#38bdf8',
      width,height,
    });
    return {svg,mime:'image/svg+xml',nodes:graph.nodes,edges:graph.edges};
  }

  industryPacks(){
    return {packs:listIndustryPacks(),platforms:Object.values(platformSafeZones)};
  }

  async createFromIndustryPack({packId,title,overrides={},withMusic=true,mode='fast',session},signal){
    const built=instantiateIndustryPack(packId,overrides);
    const created=await this.create({
      title:title||built.name,
      brief:`基于行业场景包「${built.name}」创作`,
      session,
      options:{
        duration:built.duration,fps:built.fps,aspectRatio:built.aspectRatio,resolution:'1080p',mode,
        ...(built.brand?.palette&&{brandPalette:built.brand.palette}),
      },
    });
    const saved=await this.saveScenes({
      projectId:created.projectId,revision:created.revision,versionId:created.versionId,
      scenes:built.scenes,brand:built.brand,summary:`套用行业场景包「${built.name}」`,
    },signal);
    let music=null;
    if(withMusic){
      music=await this.synthesizeMusic({
        projectId:created.projectId,revision:saved.revision,versionId:saved.versionId,
        mood:built.synthMood,attach:true,
      },signal);
    }
    return {
      projectId:created.projectId,
      revision:music?.revision??saved.revision,
      versionId:music?.versionId??saved.versionId,
      packId:built.packId,
      platform:built.platform,
      aspectRatio:built.aspectRatio,
      sceneCount:built.scenes.length,
      ...(music&&{musicPath:music.path,synthMood:built.synthMood}),
    };
  }

  async auditPlatform({projectId,versionId,platform='douyin-9x16',at},signal){
    const state=await this.state(projectId);
    const targetVersion=versionId??state.versionId;
    const root=this.version(projectId,targetVersion);
    return auditPlatformSafeZone({root,platform,at,chromium:this.chromium,signal});
  }

  async createAdMatrix({projectId,revision,versionId,hooks,offers,ctas}){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const rows=planAdMatrix({hooks,offers,ctas,baseTitle:state.title});
    if(!rows.length)throw new Invalid('请至少提供一个 Hook、Offer 或 CTA 参数以生成广告 A/B 矩阵。');
    const result=await this.batchVariants({projectId,revision,versionId,rows});
    return {
      ...result,
      variants:result.variants.map((v,i)=>({...v,variantCode:rows[i]?.variantCode})),
    };
  }

  async renderAlpha({projectId,revision,versionId,codec='prores4444',audio='optional',hardwareAcceleration='off'},signal){
    const state=await this.state(projectId);
    const targetVersion=versionId??state.versionId;
    if(revision!==undefined)this.same(state,revision,targetVersion);
    const root=this.version(projectId,targetVersion);
    const id=randomUUID();
    const dir=join(this.project(projectId),'alpha',id);
    await mkdir(dir,{recursive:true,mode:0o700});
    const ext=codec==='webm-alpha'?'webm':'mov';
    const filename=`overlay.${ext}`;
    const result=await renderTransparentVideo({
      root,output:join(dir,filename),chromium:this.chromium,ffmpeg:this.ffmpeg,ffprobe:this.ffprobe,codec,audio,hardwareAcceleration,signal,
    });
    const mediaPath=`/api/compositions/${projectId}/alpha/${id}/${filename}`;
    return {id,projectId,versionId:targetVersion,filename,mediaPath,...result};
  }

  alphaFile(projectId,alphaId,filename){
    if(!isId(projectId)||!isId(alphaId)||!/^overlay\.(?:mov|webm)$/.test(filename))
      throw new Invalid('找不到所请求的透明通道视频。',404);
    return {path:join(this.project(projectId),'alpha',alphaId,filename),mime:filename.endsWith('.webm')?'video/webm':'video/quicktime'};
  }

  async jumpCutAsset({projectId,revision,versionId,asset,noiseDb=-32,minSilence=0.45,pad=0.08,normalizeLoudness=true,targetLufs=-14,swap=true},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const assetPath=projectPath(asset);
    if(!state.assets.some(a=>a.path===assetPath)||!/\.(mp4|mov|webm|m4a|wav|mp3)$/i.test(assetPath))
      throw new Invalid('请选择工程中已导入的口播视频或音频素材。');
    const root=this.version(projectId,versionId);
    const tmpDir=await mkdtemp(join(tmpdir(),'pixeloop-jumpcut-'));
    try{
      const isAudio=/\.(m4a|wav|mp3)$/i.test(assetPath);
      const outName=assetPath.split('/').pop().replace(/\.[^.]+$/,'')+'-jumpcut.'+(isAudio?'m4a':'mp4');
      const outPath=join(tmpDir,outName);
      const result=await jumpCutSilence({
        ffmpeg:this.ffmpeg,ffprobe:this.ffprobe,input:join(root,assetPath),output:outPath,
        noiseDb,minSilence,pad,normalizeLoudness,targetLufs,signal,
      });
      const file='composition.json';
      const plan=swap?planJumpCutSwap({
        raw:await json(join(root,file)),film:await readTimeline(root),asset:assetPath,analysis:result,
      }):null;
      let swapped=false;
      const {paths:[path],...imported}=await this.importMediaBatch(projectId,[{id:randomUUID(),source:outPath,name:outName}],signal,undefined,{
        revision,versionId,summary:plan?.replace?'剪除静音并换用已重映射的素材':'导入静音剪辑副本',
        apply:async(dir,_score,[newPath])=>{
          if(!plan?.replace||newPath===assetPath)return {changes:[]};
          const content=JSON.stringify(plan.replace(newPath),null,2)+'\n';
          await writeFile(join(dir,file),content);
          swapped=true;
          return {changes:[[file,hash(content)]]};
        },
      });
      return {...imported,path,
        ...(swapped&&{swappedFrom:assetPath}),
        ...(swap&&!swapped&&{swapSkipped:plan?.reason??'剪辑副本与原素材相同，不需要替换。'}),
        removedSeconds:result.removedSeconds,keptDuration:result.keptDuration,
        segments:result.keepSegments.length,normalizedLoudness:result.normalizedLoudness};
    }finally{
      await rm(tmpDir,{recursive:true,force:true});
    }
  }

  async remakeReference({projectId,revision,versionId,asset,brandKitId,maxShots=6},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const root=this.version(projectId,versionId);
    const assetPath=projectPath(asset);
    if(!state.assets.some(a=>a.path===assetPath)||!/\.(mp4|mov|webm)$/i.test(assetPath))
      throw new Invalid('请选择工程中已导入的参考视频素材。');
    const kit=brandKitId?await this.brandKits.get(brandKitId):null;
    const analysis=await analyzeReferenceForRemake({
      root,assetPath,ffmpeg:this.ffmpeg,ffprobe:this.ffprobe,python:this.python,maxShots,signal,
      targetFps:(await json(join(root,'composition.json'))).fps,
    });
    const palette=kit?.palette??analysis.palette;
    const style=kit?.style??'keynote';
    const scenes=analysis.shots.map(shot=>({
      id:shot.id,title:shot.title,frames:shot.frames,layout:shot.layout,
      motion:shot.motion,transition:shot.transition,...(shot.cadence&&{cadence:shot.cadence}),
    }));
    const saved=await this.saveScenes({
      projectId,revision,versionId,scenes,
      brand:{...(kit?.brandName&&{name:kit.brandName}),style,palette},
      summary:`根据导入素材建立 ${scenes.length} 镜分镜草稿`,
    },signal);
    const planned=await this.saveReferencePlan({
      projectId,revision:saved.revision,versionId:saved.versionId,plan:analysis.referencePlan,
    });
    return {
      projectId,revision:planned.revision,versionId:planned.versionId,
      shots:analysis.shots,shotSource:analysis.shotSource,palette,audio:analysis.audio,referencePlan:planned.referencePlan,
    };
  }

  async #importImageResult(expected,source,name,from,signal){
    // Processing happens outside the write lock. Recheck the original version
    // inside it, and publish the asset and all references as a single edit.
    let replacedCount;
    const edit=from?{...expected,summary:`导入并替换素材：${name}`,
      apply:async(dir,_score,[to])=>{
        const result=await replaceInStage(dir,from,to);
        replacedCount=result.replacedCount;
        return result;
      }}:undefined;
    const {projectId,revision,versionId,paths:[path]}=await this.importMediaBatch(expected.projectId,
      [{id:randomUUID(),source,name}],signal,undefined,edit,{expected:edit?undefined:expected});
    return {projectId,revision,versionId,path,...(from&&{oldPath:from,newPath:path,replacedCount})};
  }

  async cutoutAsset({projectId,revision,versionId,asset,tolerance=34,feather=12,swap=false},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const assetPath=projectPath(asset);
    if(!state.assets.some(a=>a.path===assetPath)||!/\.(png|jpe?g|webp)$/i.test(assetPath))
      throw new Invalid('请选择工程中已导入的 PNG/JPEG/WebP 静态图片素材。');
    const root=this.version(projectId,versionId);
    const scratch=await mkdtemp(join(tmpdir(),'pixeloop-cutout-'));
    try{
      const outPath=join(scratch,'cutout.png');
      await cutoutImage({python:this.python,input:join(root,assetPath),output:outPath,tolerance,feather,signal});
      const baseName=(state.assets.find(a=>a.path===assetPath)?.name??'image').replace(/\.[^.]+$/,'');
      const result=await this.#importImageResult({projectId,revision,versionId},outPath,`${baseName}-透明抠图.png`,swap?assetPath:null,signal);
      return {...result,sourceAsset:assetPath,...(swap&&{swapped:true})};
    }finally{await rm(scratch,{recursive:true,force:true});}
  }

  async generateImageAsset({projectId,revision,versionId,prompt,width=1024,height=1024,swapFrom},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const from=swapFrom?projectPath(swapFrom):null;
    const scratch=await mkdtemp(join(tmpdir(),'pixeloop-genimg-'));
    try{
      const gen=await generateExternalImage({prompt,width,height,outputBase:join(scratch,'generated'),signal});
      const result=await this.#importImageResult({projectId,revision,versionId},gen.path,`生成素材${gen.ext}`,from,signal);
      return {...result,bytes:gen.bytes,...(from&&{swappedFrom:from})};
    }finally{await rm(scratch,{recursive:true,force:true});}
  }

  swapAsset({projectId,revision,versionId,oldPath,newPath}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const from=projectPath(oldPath),to=projectPath(newPath);
      if(from===to)throw new Invalid('源素材与目标素材路径相同。');
      if(!state.assets.some(a=>a.path===to))throw new Invalid('目标素材须先导入到当前工程。');
      let count=0;
      const next=await this.commit(state,`保时序替换素材：${to.split('/').at(-1)}`,async dir=>{
        const {changes,replacedCount}=await replaceInStage(dir,from,to);
        count=replacedCount;
        return {changes};
      });
      return {projectId,revision:next.revision,versionId:next.versionId,oldPath:from,newPath:to,replacedCount:count};
    });
  }

  setVibe({projectId,revision,versionId,vibe}){
    const value=vibe===null?null:normalizeVibe(vibe);
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const next=await this.commit(state,value?'更新 Vibe 实时参数':'恢复默认 Vibe 参数',async dir=>{
        const file=join(dir,'composition.json'),raw=await json(file);
        if(hash(raw.vibe??null)===hash(value))return {changes:[]};
        if(value)raw.vibe=value;else delete raw.vibe;
        const content=JSON.stringify(raw,null,2)+'\n';
        await writeFile(file,content);
        return {changes:[['composition.json',hash(content)]],impact:[[0,Math.round(raw.duration*raw.fps)]]};
      });
      return {projectId,revision:next.revision,versionId:next.versionId,vibe:value};
    });
  }

  attachAudioTracks({projectId,revision,versionId,tracks,soundScore,replaceRoles=[]}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const next=await this.commit(state,'自动挂载音轨到时间线',
        dir=>writeAudioTracks(dir,tracks,soundScore,replaceRoles));
      return {projectId,revision:next.revision,versionId:next.versionId};
    });
  }

  setPalette({projectId,revision,versionId,palette}){
    const value=brandPalette(palette);
    if(palette===undefined)throw new Invalid('请选择品牌色板。');
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const next=await this.commit(state,'更新全片品牌色',async dir=>{
        const file=join(dir,'composition.json'),raw=await json(file);
        if(hash(brandPalette(raw.brand?.palette))===hash(value))return {changes:[]};
        raw.brand={...raw.brand};
        if(value)raw.brand.palette=value;else delete raw.brand.palette;
        const content=JSON.stringify(raw,null,2)+'\n';
        await writeFile(file,content);
        return {changes:[['composition.json',hash(content)]],impact:[[0,Math.round(raw.duration*raw.fps)]]};
      });
      return {projectId,revision:next.revision,versionId:next.versionId,palette:value};
    });
  }

  async bindAudioVisual(args,signal){
    const {projectId,versionId,revision,id,remove}=args;
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const root=this.version(projectId,versionId);
    const binding=remove?null:await buildSoundBinding(args,await readTimeline(root,{replacingBinding:id}),state.assets,root,this,signal);
    return this.ownWrite(projectId,async()=>{
      this.same(await this.state(projectId),revision,versionId);
      signal?.throwIfAborted();
      const next=await this.commit(state,remove?'解除声画绑定':'连接声轨与画面',async dir=>{
        const file=join(dir,'composition.json'),raw=await json(file);
        const old=raw.soundBindings??[], updated=old.filter(item=>item.id!==id);
        if(binding)updated.push(binding);
        if(hash(old)===hash(updated))return {changes:[]};
        raw.soundBindings=updated;
        const content=JSON.stringify(raw,null,2)+'\n';await writeFile(file,content);
        return {changes:[['composition.json',hash(content)]]};
      });
      const timeline=await readTimeline(this.version(projectId,next.versionId));
      return {projectId,versionId:next.versionId,revision:next.revision,
        binding:soundBindingView(timeline.soundBindings?.find(item=>item.id===id))};
    });
  }

  async setTrackGain({projectId,revision,versionId,path,trackId,gain}){
    if(!Number.isFinite(gain)||gain<0||gain>4)throw new Invalid('音轨增益须为 0–4。');
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);this.same(state,revision,versionId);
      const next=await this.commit(state,'调整音轨音量',async dir=>{
        const file=join(dir,'composition.json'),raw=await json(file);
        const matches=(raw.audio??[]).filter(track=>track.src===path&&(trackId===undefined||track.id===trackId));
        if(matches.length!==1){
          const tracks=(raw.audio??[]).map(t=>({path:t.src,trackId:t.id,role:t.role})).slice(0,16);
          throw new Invalid('请选择唯一音轨，使用对应的 path 和 trackId。'+JSON.stringify(tracks));
        }
        if((matches[0].gain??1)===gain)return {changes:[]};
        matches[0].gain=gain;
        const content=JSON.stringify(raw,null,2)+'\n';await writeFile(file,content);
        return {changes:[['composition.json',hash(content)]]};
      });
      return {projectId,versionId:next.versionId,revision:next.revision,path,gain};
    });
  }

  async audioAnchors({projectId,path,comparison},signal){
    const state=await this.state(projectId);
    const allowed=p=>typeof p==='string'&&state.assets.some(asset=>asset.path===p)&&/\.(mp3|wav|m4a|aac|ogg|opus|flac|mp4|mov|webm)$/i.test(p);
    if(!allowed(path)||comparison!==undefined&&!allowed(comparison?.path)){
      throw new Invalid('请选择工程里已导入的音频或视频素材。');
    }
    try{
      const root=this.version(projectId,state.versionId);
      if(comparison)return {comparison:await compareSourceAudio(root,path,comparison,this.ffmpeg,signal)};
      return await analyzeAudio(root,path,this.ffmpeg,signal,this.python);
    }
    catch(error){
      signal?.throwIfAborted();
      if(error instanceof Invalid)throw error;
      throw new Invalid('无法分析该素材的音轨。');
    }
  }

  async delivery(projectId,versionId,kind,{at,signal}={}){
    signal?.throwIfAborted();
    const state=await this.state(projectId);
    const root=this.version(projectId,versionId);
    if(kind==='music-wav'||kind==='stems-zip')
      return scoreDelivery({dir:root,kind,packageDir:join(this.project(projectId),'packages'),signal});
    if(kind==='poster-svg'||kind==='poster-outline')
      return posterDelivery(await json(join(root,'composition.json')),state.title,kind,signal);
    const film=await readTimeline(root);
    if(kind==='model-html')return makeModelViewer(root,film,at);
    if(kind==='otio'){
      return {content:makeOtio(film,state.title),type:'application/json; charset=utf-8'};
    }
    if(kind==='microsite'){
      return makeMicrosite(root,film,state.title,{signal});
    }
    if(kind==='explainer-html'){
      return makeExplainerPlayer(root,film,state.title,{signal});
    }
    if(kind==='svg-story'){
      return makeSvgStory(root,film,state.title,{ffmpeg:this.ffmpeg,signal});
    }
    if(kind==='storyboard-html'){
      return makeStoryboardWall({root,film,chromium:this.chromium,title:state.title,signal});
    }
    if(kind==='jianying-zip'){
      const project=this.project(projectId),out=exportDirectory(project);
      const completed=(await exportRecords(project)).find(item=>usablePlate(item,versionId,film));
      const videoPath=completed?join(out,completed.id,'film.mp4'):null;
      if(videoPath&&(!completed.mediaDigest||!await matchesMedia(videoPath,completed,{access:true}).catch(()=>false)))
        throw new Invalid('底片文件缺失或校验失败，请重新导出无字幕底片。',409);
      return this.ownWrite(projectId,async()=>{
        const directory=join(project,'packages');
        await mkdir(directory,{recursive:true,mode:0o700});
        const dest=join(directory,`${versionId}-jianying.zip`);
        const temporary=join(directory,`${randomUUID()}-jy.zip`);
        try{
          await exportJianYingDraftZip({root,film,title:state.title,videoPath,destination:temporary,signal});
          signal?.throwIfAborted();
          await rename(temporary,dest);
          return {path:dest,type:'application/zip'};
        }finally{await rm(temporary,{force:true});}
      },signal);
    }
    if(kind==='template'){
      const pkg=await exportCommunityTemplate(root,state);
      return {content:JSON.stringify(pkg,null,2)+'\n',type:'application/json; charset=utf-8'};
    }
    if(['poster','gif','webp','audio'].includes(kind)){
      const project=this.project(projectId),out=exportDirectory(project);
      const completed=(await exportRecords(project)).find(item=>isMovie(item)&&item.versionId===versionId);
      if(!completed)throw new Invalid('此版本尚未导出成片。请先导出这个版本，再生成封面图、动图或独立音轨。',404);
      const videoPath=join(out,completed.id,'film.mp4');
      if(!await matchesMedia(videoPath,completed,{access:true}))
        throw new Invalid('这个版本的成片缺失或校验失败，请重新导出。',409);
      if(kind==='audio'&&!completed.checks?.audio)throw new Invalid('当前成片没有可提取的音轨。',404);
      return this.ownWrite(projectId,async()=>{
        const directory=join(this.project(projectId),'packages');
        await mkdir(directory,{recursive:true,mode:0o700});
        const ext=kind==='poster'?'jpg':kind==='gif'?'gif':kind==='webp'?'webp':'m4a';
        const seek=kind==='poster'?posterTime(film,at):null;
        const suffix=kind==='poster'?`-at-${Math.round(seek*1000)}`:kind==='webp'?'-2':'';
        const dest=join(directory,`${completed.id}-${kind}${suffix}.${ext}`);
        // A machine without a WebP encoder can produce APNG instead. Keep
        // that fallback distinct, including on a later cache hit.
        const fallback=kind==='webp'?dest.slice(0,-4)+'apng':null;
        if(fallback&&await isFile(fallback))return {path:fallback,type:'image/apng'};
        if(await isFile(dest))return {path:dest,type:kind==='poster'?'image/jpeg':kind==='gif'?'image/gif':kind==='webp'?'image/webp':'audio/mp4'};
        const temporary=join(directory,`${randomUUID()}.${ext}`);
        try{
          const result=kind==='poster'
            ?await makePoster({ffmpeg:this.ffmpeg,videoPath,destination:temporary,at:seek,signal})
            :kind==='gif'
              ?await makeGif({ffmpeg:this.ffmpeg,videoPath,destination:temporary,signal})
              :kind==='webp'
                ?await makeAnimatedWebp({ffmpeg:this.ffmpeg,videoPath,destination:temporary,signal})
                :await makeAudioDelivery({ffmpeg:this.ffmpeg,videoPath,destination:temporary,signal});
          const path=result.type==='image/apng'?fallback:dest;
          signal?.throwIfAborted();
          await rename(temporary,path);
          return {path,type:result.type};
        }finally{await rm(temporary,{force:true});}
      },signal);
    }
    if(kind!=='zip')return makeDelivery(root,film,kind,undefined,{signal});
    return this.ownWrite(projectId,()=>projectArchive({
      directory:join(this.project(projectId),'packages'),root,film,versionId,signal,
    }),signal);
  }

  applyTemplate({projectId,revision,versionId,...request},signal){
    return this.saveScenes({projectId,revision,versionId,summary:request.role?'采用模板镜头':'采用整片模板',
      redesignContinuity:!request.role&&request.replaceExisting===true},signal,request);
  }

  saveScenes({projectId,revision,versionId,scenes,templateShots,brand,domain,summary,language,voice,replaceRecording=false,redesignContinuity=false},signal,templateRequest,{musicAnchor,splitSceneId,materialPlan,editedNarration}={}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      if(!templateRequest&&!Array.isArray(scenes))throw new Invalid('请提供可编辑镜头。');
      const original=this.version(projectId,versionId);
      const timeline=await json(join(original,'composition.json'));
      if(materialPlan&&(timeline.scenes||(await readFile(join(original,'index.html'),'utf8'))!==starter))
        throw new Invalid('工程已有画面，未自动替换。',409);
      if((templateRequest||templateShots)&&!timeline.scenes&&(await readFile(join(original,'index.html'),'utf8'))!==starter)
        throw new Invalid('这个工程已有自定义画面，请在原画面修改，或将模板应用到新工程。',409);
      const speechLanguage=language??timeline.sceneLanguage??'zh';
      const speechVoice=voice??(speechLanguage===(timeline.sceneLanguage??'zh')?timeline.sceneVoice:undefined);
      if(!narrationLanguages.includes(speechLanguage))throw new Invalid('请选择普通话、粤语或英语旁白。');
      if(!timeline.scenes && (timeline.factChecks?.length||timeline.captionChecks))
        throw new Invalid('已有自定义动效，请在原工程继续修改，或新建镜头工程。',409);
      if(templateRequest){
        const proposal=plannedTemplateDraft(timeline,state,templateRequest);
        if(proposal)return {projectId,revision,versionId,...proposal};
      }
      const old=await readTimeline(original);
      let impact,staged;
      const next=await this.commit(state,summary??'编辑镜头时间线',async dir=>{
        const selectedBrand={...timeline.brand,...brand,
          ...(!old.scenePlan&&timeline.brand?.style&&{style:timeline.brand.style}),
          ...(timeline.brand?.palette&&{palette:timeline.brand.palette})};
        const selectedDomain=!old.scenePlan&&timeline.domain?timeline.domain:domain??timeline.domain;
        if(templateRequest)staged=await stageNativeTemplate({dir,timeline,state,request:templateRequest,backend:this,signal});
        if(templateShots)staged=await stagePlannedTemplates({dir,timeline:{...timeline,brand:selectedBrand,domain:selectedDomain},
          state,scenes,templateShots,backend:this,signal});
        if(staged)scenes=staged.composition.scenes;
        scenes=timeNewScenes(scenes,timeline.fps,timeline.scenes);
        const assets=[...state.assets,...(staged?.addedAssets??[])];
        const normalized=[];
        const total=scenes.reduce((sum,scene)=>sum+Number(scene?.frames),0);
        const draft={...timeline,brand:selectedBrand,domain:selectedDomain,duration:total/timeline.fps,...staged?.composition,scenes,
          sceneLanguage:speechLanguage,sceneVoice:speechVoice,...(materialPlan&&{materialPlan})};
        if(draft.materialPlan&&!scenes.some(s=>s?.material||draft.materialPlan.shots?.some?.(a=>a.id===s?.id)))delete draft.materialPlan;
        preserveTakes(timeline,draft,assets,replaceRecording===true);
        scenes=draft.scenes=originalCaptions(scenes,draft.audio,assets,editedNarration);
        if(draft.director)draft.director={...draft.director,style:selectedBrand.style};
        await refreshScore({dir,raw:draft,previous:timeline,assets,signal,musicAnchor,splitSceneId});
        const file=join(dir,'composition.json');
        await writeFile(file,JSON.stringify(draft,null,2));
        const validated=await readTimeline(dir);
        if(templateShots&&validated.musicIssues?.length)
          throw new Invalid(validated.musicIssues[0].reason+' 请将受影响的音乐镜头草稿一并提交。',409);
        const direction=staged&&directionAfterTemplate(state,old,validated,
          templateRequest?.role&&!templateRequest.applyTo?staged.sceneIds[0]:undefined);
        if(old.scenePlan&&!redesignContinuity){
          const attempted=new Map(validated.scenePlan.scenes.map(scene=>[scene.id,scene.link]));
          for(const scene of old.scenePlan.scenes.filter(item=>item.link.type==='match')){
            const link=attempted.get(scene.id);
            const sourceFor=(link,id)=>link.mapped?.find(pair=>pair.to===id)?.from??id;
            if(link?.type!=='match'||scene.link.carry.some(id=>!link.carry.includes(id)||sourceFor(link,id)!==sourceFor(scene.link,id))){
              throw new Invalid(`请保留「${scene.title}」的已约定接续主体。改导演方案时需明确重定义衔接。`,409);
            }
          }
        }
        const cueGroups=new Map();
        const published=publicNarration(state.requirements);
        const findSpeech=check=>assets.find(item=>fitsSceneSpeech(item,check,draft.fps)&&
          !(published&&item.narration?.some(line=>line.provider==='macos')));
        const speechCues=[];
        for(const scene of validated.scenePlan.scenes){
          if(scene.voiceover&&!assets.some(asset=>asset.path===scene.voiceover.path))
            throw new Invalid('录音旁白必须是此工程已导入的素材。');
          const check=sceneSpeech(scene,speechLanguage,speechVoice);
          if(!check||findSpeech(check))continue;
          const seconds=scene.frames/draft.fps;
          const cues=check.cues?.map(cue=>({start:cue.startFrame/draft.fps,end:cue.endFrame/draft.fps,text:cue.text}))
            ??[{start:.15,end:seconds-.1,text:check.text}];
          const start=speechCues.length;
          speechCues.push(...cues);
          cueGroups.set(scene.id,{start,end:speechCues.length});
        }
        const speech=speechCues.length?projectNarration({language:speechLanguage,voice:speechVoice,
          requirements:state.requirements,explain:explainShort(state.requirements)}):undefined;
        const preparation=speechCues.length&&this.prepareNarration?await this.prepareNarration({
          cues:speechCues,language:speechLanguage,signal,
          context:{brief:state.requirements,scenes:validated.scenePlan.scenes.map(({title,cues,narration})=>({
            title,lines:cues.length?cues.map(cue=>cue.text):[narration],
          }))},
        }):{cues:speechCues};
        for(const [index,scene] of validated.scenePlan.scenes.entries()){
          const {voice:unused,...fields}=scenes[index];
          const check=sceneSpeech(scene,speechLanguage,speechVoice);
          if(!check){normalized.push(fields);continue;}
          let asset=findSpeech(check);
          if(!asset){
            const seconds=scene.frames/draft.fps;
            const {start,end}=cueGroups.get(scene.id);
            const made=await makeNarration({root:join(this.root,'scene-voices'),ffmpeg:this.ffmpeg,ffprobe:this.ffprobe,
              duration:seconds,cues:preparation.cues.slice(start,end),...speech,signal});
            const hashOfAudio=await shaFile(made.path);
            asset={id:made.id,name:'镜头旁白.m4a',path:'assets/'+hash([hashOfAudio,check]).slice(0,24)+'.m4a',
              sha256:hashOfAudio,sceneSpeech:check,sceneSpeechFps:draft.fps,narration:cuesForAsset(made,speechLanguage)};
            await mkdir(join(dir,'assets'),{recursive:true,mode:0o700});
            await copyFile(made.path,join(dir,asset.path));
            assets.push(asset);
          }
          normalized.push({...fields,voice:asset.path});
        }
        const value={...draft,scenes:normalized};
        const content=JSON.stringify(value,null,2);
        if(content===JSON.stringify(timeline,null,2))return {changes:[]};
        await writeFile(file,content);
        const compiled=await readTimeline(dir);
        impact=sceneImpact(old.scenePlan,compiled.scenePlan);
        return {changes:[['composition.json',hash(content)]],assets,releaseRecordings:replaceRecording===true,impact:impact??[[0,total]],
          ...(staged&&{shotPlan:staged.shotPlan,direction})};
      });
      return {projectId,revision:next.revision,versionId:next.versionId,impact:next.impact,
        ...(staged&&{template:staged.template,sceneIds:staged.sceneIds,timing:staged.timing,needsPlanReview:!next.shotPlan?.review})};
    });
  }

  async learnedShots(){
    // The record lives with its project, so deleting a project also
    // forgets its choices. An unavailable record never delays a review.
    const projects=(await libraryEntries(this.root)).slice(-64);
    const rows=[];
    for(let i=0;i<projects.length;i+=8){
      const batch=await Promise.all(projects.slice(i,i+8).map(async entry=>{
        const file=join(this.project(entry.name),'shot-patterns.json');
        try{
          const info=await lstat(file);
          if(info.isFile()&&info.size<=32768)return safePatterns(await json(file));
        }catch(error){
          // Old, corrupt or concurrently removed files are optional. Surface programming errors.
          if(!(error instanceof SyntaxError)&&!error.code)throw error;
        }
        return [];
      }));
      rows.push(...batch.flat());
    }
    return rows;
  }

  shotRecipeCatalog({intent,energy}={}){
    if(intent)return this.learnedShots().then(rows=>({recipes:findShots(intent,rows,energy)}));
    return {categories:shotCategories,recipes:listShotRecipes()};
  }

  async insertShotRecipe({projectId,revision,versionId,recipeId,params={},after,sequence},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const raw=await json(join(this.version(projectId,versionId),'composition.json'));
    const fps=raw.fps??30;
    const requests=sequence??[{recipeId,params}];
    if(!Array.isArray(requests)||!requests.length||requests.length>12)throw new Invalid('一次可组合 1–12 个镜头。');
    const learned=requests.some(r=>r?.intent)?await this.learnedShots():[];
    const parts=requests.map(r=>{
      const id=r?.recipeId??(r?.intent&&findShots(r.intent,learned,r.energy)[0].id);
      const built=instantiateShotRecipe(id,r?.params??{},fps);
      if(!built)throw new Invalid('未找到镜头配方卡：'+String(id));
      return built;
    });
    const scenes=[...(raw.scenes??[])];
    const at=after?scenes.findIndex(s=>s.id===after):-1;
    if(after&&at<0)throw new Invalid('插入位置对应的镜头已不存在。',409);
    if(!raw.scenes&&(await readFile(join(this.version(projectId,versionId),'index.html'),'utf8'))!==starter)
      throw new Invalid('此工程已有自定义画面，请新建分镜项目。',409);
    scenes.splice(at>=0?at+1:scenes.length,0,...parts.map(p=>p.scene));
    return this.saveScenes({projectId,revision,versionId,scenes,brand:raw.brand,language:raw.sceneLanguage,summary:'插入镜头配方「'+parts.map(p=>p.recipe.name).join('、').slice(0,90)+'」'},signal);
  }

  async editScene({projectId,revision,versionId,sceneId,patch={},move,action,splitFrame},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const raw=await json(join(this.version(projectId,versionId),'composition.json'));
    const scenes=[...(raw.scenes??[])];
    const at=scenes.findIndex(scene=>scene.id===sceneId);
    if(at<0)throw new Invalid('找不到这个可编辑镜头。',404);
    if(action==='duplicate'){
      const copy={...structuredClone(scenes[at]),id:`copy-${randomUUID()}`};
      scenes.splice(at+1,0,copy);
      return this.saveScenes({projectId,revision,versionId,scenes,brand:raw.brand,language:raw.sceneLanguage,summary:'复制镜头'},signal);
    }
    if(action==='delete'){
      if(scenes.length<=1)throw new Invalid('工程至少保留一个镜头。',409);
      scenes.splice(at,1);
      return this.saveScenes({projectId,revision,versionId,scenes,brand:raw.brand,language:raw.sceneLanguage,summary:'删除镜头'},signal);
    }
    if(action==='split'){
      scenes.splice(at,1,...splitScene(scenes[at],splitFrame,raw.fps,`split-${randomUUID()}`));
      return this.saveScenes({projectId,revision,versionId,scenes,brand:raw.brand,language:raw.sceneLanguage,summary:'拆分镜头'},signal,undefined,{splitSceneId:sceneId});
    }
    const allowed=new Set(['title','lines','asset','frames','holdFrames','adjustments','cadence','caption','narration','motion','transition','carry','objects','cues','captionsOnly','voiceover','detail','excerpt','entry','values','chart','blendTail','lanes','receiverFixture','receiverStandalone','operation','displayText']);
    if(!patch||Array.isArray(patch)||typeof patch!=='object'||Object.keys(patch).some(key=>!allowed.has(key)))
      throw new Invalid('请选择镜头标题、配图、时长、字幕或旁白进行修改。');
    const {displayText,...fields}=patch;
    const scene=scenes[at];
    const key=scene.layout;
    if(displayText!==undefined){
      const prop={logoreveal:'tagline',adproof:'quote',adcta:'button',terminal:'command',code:'source'}[key]||
        (typeof scene[key]?.subtitle==='string'?'subtitle':null);
      const max=({tagline:96,button:40,quote:140,command:120,source:2400})[prop]??120;
      if(!prop||typeof displayText!=='string'||displayText.length>max||!displayText.trim())
        throw new Invalid(`请输入 1–${max} 个字符。`);
      fields[key]={...scene[key],[prop]:displayText.trim()};
    }
    if(fields.title&&key==='logoreveal')fields.logoreveal={...(fields.logoreveal??scene.logoreveal),brandName:fields.title};
    if(fields.frames!==undefined&&fields.frames!==scene.frames){
      if(!Number.isInteger(fields.frames)||fields.frames<raw.fps||fields.frames>raw.fps*180)
        throw new Invalid('镜头时长须为 1–180 秒，且对应完整帧。');
      const ratio=fields.frames/scene.frames;
      const scale=value=>Math.max(1,Math.round(value*ratio));
      if(scene.holdFrames&&fields.holdFrames===undefined)fields.holdFrames=Math.min(fields.frames-1,scale(scene.holdFrames));
      if(scene.entry&&!fields.entry&&(!fields.motion||fields.motion==='stagger'))
        fields.entry=Object.fromEntries(Object.entries(scene.entry).map(([key,value])=>[key,scale(value)]));
      if(scene.screencast?.steps)fields.screencast={...scene.screencast,
        steps:scene.screencast.steps.map(step=>({...step,at:step.at*ratio}))};
    }
    if(fields.motion&&fields.motion!=='stagger'&&scene.entry)fields.entry=undefined;
    scenes[at]={...scene,...fields};
    if(fields.motion&&fields.motion!==scene.motion&&fields.cadence===undefined)delete scenes[at].cadence;
    if(move!==undefined){
      const to=at+move;
      if(![-1,1].includes(move)||to<0||to>=scenes.length)throw new Invalid('这个镜头无法继续向该方向移动。');
      [scenes[at],scenes[to]]=[scenes[to],scenes[at]];
    }
    return this.saveScenes({projectId,revision,versionId,scenes,brand:raw.brand,language:raw.sceneLanguage,summary:'修改镜头'},
      signal,undefined,{editedNarration:!!fields.narration});
  }

  async insertBlock({projectId,revision,versionId,blockId,sceneId,after,applyTo,fields},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const raw=await json(join(this.version(projectId,versionId),'composition.json'));
    if(!raw.scenes&&(await readFile(join(this.version(projectId,versionId),'index.html'),'utf8'))!==starter)
      throw new Invalid('当前工程已有自定义画面。请在新的可编辑镜头工程中插入动效片段。',409);
    const scenes=raw.scenes??[];
    if(applyTo!==undefined){
      if(after!==undefined||sceneId!==undefined)throw new Invalid('改现有镜头时仅指定 applyTo。');
      if(fields!==undefined&&(!fields||typeof fields!=='object'||Array.isArray(fields)))throw new Invalid('请提供有效的动作参数。');
      const index=scenes.findIndex(scene=>scene.id===applyTo);
      if(index<0)throw new Invalid('找不到要编排动作的镜头。',404);
      const scene=scenes[index];
      if(blockId==='receive-hold'&&fields?.lines===undefined&&scene.lines?.length)fields={...fields,lines:scene.lines};
      fields=inheritReceiverFields(blockId,fields,scenes[index-1]);
      if(!['title','list','junction','receiver'].includes(scene.layout??'list')||scene.asset||scene.entry||scene.values?.length)
        throw new Invalid('这个镜头已有专用画面，请在镜头编辑器中修改，或把动作插入相邻位置。');
      if(fields?.frames!==undefined&&fields.frames!==scene.frames)throw new Invalid('应用动作须保留现有镜头时长。');
      const block=instantiateBlock(blockId,applyTo,raw.fps,{...fields,frames:scene.frames,title:fields?.title??scene.title,
        ...(scene.receiverFixture&&['trigger-route','receive-hold'].includes(blockId)&&{route:{fixture:scene.receiverFixture,...fields?.route}}),
        ...(fields?.lines===undefined&&scene.lines?.length&&{lines:scene.lines})});
      if(!block.objects?.length)throw new Invalid('请选择含有可编排主体的动效片段。');
      const animated=new Set(block.objects.map(object=>object.id));
      const objects=[...block.objects,...(scene.objects??[]).filter(object=>!animated.has(object.id))];
      const handoff=block.transition==='match'?{transition:block.transition,carry:block.carry}:{};
      const {receiverFixture,receiverStandalone,cadence,...original}=scene;
      scenes[index]={...original,...block,transition:scene.transition??'cut',carry:scene.carry,...handoff,objects};
      return {...await this.saveScenes({projectId,revision,versionId,scenes,summary:'更新镜头动作'},signal),sceneId:applyTo};
    }
    const id=sceneId??randomUUID();
    if(scenes.some(scene=>scene.id===id))throw new Invalid('镜头编号已使用。');
    const anchor=after===undefined?scenes.length-1:scenes.findIndex(scene=>scene.id===after);
    if(after!==undefined&&anchor<0)throw new Invalid('找不到插入位置。');
    const customBlock=await this.blockPlugins.instantiatePlugin(blockId,id,raw.fps,fields??{});
    const inserted=customBlock??instantiateBlock(blockId,id,raw.fps,inheritReceiverFields(blockId,fields,scenes[anchor]));
    scenes.splice(anchor+1,0,inserted);
    return {...await this.saveScenes({projectId,revision,versionId,scenes,summary:customBlock?`插入本地动效插件「${inserted.title}」`:'插入原生动效片段'},signal),sceneId:id};
  }

  saveReferencePlan({projectId,revision,versionId,plan}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const root=this.version(projectId,versionId);
      const normalized=normalizeReferencePlan(plan);
      const timeline=await readTimeline(root);
      const outline=state.shotPlan;
      const pendingClock=outline&&!timeline.scenePlan&&(outline.fps!==timeline.fps||outline.duration!==timeline.duration)&&
        await readFile(join(root,'index.html'),'utf8')===starter;
      const clock=pendingClock?{...timeline,fps:outline.fps,duration:outline.duration}:timeline;
      const view=referencePlanView(normalized,clock,state.assets,outline);
      const failed=view.beats.find(beat=>beat.issue);
      if(failed)throw new Invalid(`「${failed.title}」：${failed.issue}。`);
      const previous=await readReferencePlan(root);
      if(hash(previous)===hash(normalized))return {projectId,revision,versionId,referencePlan:view};
      const next=await this.commit(state,'记录参考重制计划',async dir=>{
        await writeFile(join(dir,referencePlanFile),JSON.stringify(normalized,null,2)+'\n');
        return {changes:[[referencePlanFile,hash(normalized)]],impact:[]};
      });
      return {projectId,revision:next.revision,versionId:next.versionId,referencePlan:view};
    });
  }

  async importMedia(projectId,id,source,name,signal,spokenFacts){
    const {paths,...version}=await this.importMediaBatch(projectId,[{id,source,name,spokenFacts}],signal);
    return {...version,path:paths[0]};
  }

  importMediaBatch(projectId,files,signal,score,edit,{placeMusic=false,expected,attachStems=false,placeVoice=false,documents=[]}={}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      if(edit)this.same(state,edit.revision,edit.versionId);
      if(expected)this.same(state,expected.revision,expected.versionId);
      const items=[];
      for(const {id,source,name,spokenFacts,narration,recording} of files){
        signal?.throwIfAborted();
        const info=await stat(source);
        if(!info.isFile()||info.size===0||!mediaTypes.test(name))throw new Invalid('素材格式不受支持。');
        const sha256=await shaFile(source);
        const script=narration?.map(({tempo,...line})=>line);
        const key=script?.length?hash([sha256,spokenFacts??[],script]):spokenFacts?.length?hash([sha256,spokenFacts]):sha256;
        const path=`assets/${key.slice(0,24)}${extname(name).toLowerCase()}`;
        items.push({key,source,asset:{id,path,name,sha256,...(recording&&{recording}),...(spokenFacts?.length&&{spokenFacts}),...(script?.length&&{narration})}});
      }
      const currentFolder=this.version(projectId,state.versionId);
      const sources=new Map((state.sources??[]).map(s=>[s.id,s]));
      const incoming=new Map(),docIds=[];
      for(const {source,name} of documents){
        signal?.throwIfAborted();
        const digest=await shaFile(source);
        docIds.push(digest);
        if(incoming.has(digest)||sources.has(digest)&&await isFile(join(currentFolder,'sources',digest,'index.json')))continue;
        incoming.set(digest,{source,name});
      }
      const registered=new Map((state.assets??[]).map(asset=>[asset.path,asset]));
      const known=new Set();
      for(const {asset} of items){
        if(known.has(asset.path)||!registered.has(asset.path))continue;
        const file=join(currentFolder,asset.path);
        if(await isFile(file)&&await shaFile(file)===asset.sha256)known.add(asset.path);
      }
      const added=items.filter(({asset})=>{
        if(known.has(asset.path))return false;
        known.add(asset.path);
        return true;
      });
      const assets=new Map(registered);
      for(const {asset} of added){
        // A missing file reported by a legacy inventory should be restored
        // without throwing away its ID, captions, aliases or known name.
        assets.set(asset.path,{...asset,...registered.get(asset.path),sha256:asset.sha256});
      }
      const renamed=new Set();
      for(const {asset:{path,name}} of items){
        const existing=assets.get(path);
        if(!staticImage(path)||existing.name===name||existing.aliases?.includes(name))continue;
        assets.set(path,{...existing,aliases:[...(existing.aliases??[]),name]});
        renamed.add(path);
      }
      const scorePath=score&&projectPath(`sound-design/${score.id}.json`);
      const storedScore=scorePath&&await stat(join(currentFolder,scorePath)).then(file=>file.isFile(),()=>false);
      const next=!incoming.size&&!edit&&!attachStems&&!added.length&&!renamed.size&&(!scorePath||storedScore)?state:await this.commit(state,edit?.summary??(edit?'移动声画事件':score?'导入可编辑的声音分轨':files.length?'导入素材':'已导入资料'),async dir=>{
        const changes=[...renamed].map(path=>['asset-names',path,assets.get(path).aliases]);
        for(const [digest,{source,name}] of incoming){
          signal?.throwIfAborted();
          sources.set(digest,await snapshotSource(dir,digest,source,name,{python:this.python,signal}));
          changes.push(['source',digest]);
        }
        for(const {asset,source,key} of added){
          signal?.throwIfAborted();
          const destination=join(dir,asset.path);
          await mkdir(dirname(destination),{recursive:true});await copyFile(source,destination);
          if(await shaFile(destination)!==asset.sha256)throw new Invalid('素材读取期间发生变化。');
          changes.push([asset.path,key]);
        }
        const takes=placeVoice?added.filter(({asset})=>asset.recording):[];
        if(takes.length){
          const timeline=await json(join(dir,'composition.json'));
          const occupied=timeline.audio?.some(t=>t.role==='narration')||timeline.scenes?.some(s=>s.voice||s.voiceover);
          const tracks=takeTracks(takes.map(item=>item.asset));
          const end=tracks.at(-1).start+tracks.at(-1).duration;
          if(!occupied&&tracks.length+(timeline.audio?.length??0)<=60){
            if(end<=timeline.duration+1e-8)changes.push(...(await writeAudioTracks(dir,tracks)).changes);
            else for(const {asset} of takes)assets.get(asset.path).recording.deferred=true;
          }
        }
        if(placeMusic&&added.length){
          const timelineFile=join(dir,'composition.json');
          const timeline=await json(timelineFile);
          timeline.audio=[...(timeline.audio??[]),{src:items[0].asset.path,start:0,gain:1,role:'music'}];
          if(state.trackSource)timeline.trackSource=state.trackSource;
          const content=JSON.stringify(timeline,null,2)+'\n';
          await writeFile(timelineFile,content);
          changes.push(['composition.json',hash(content)]);
        }
        if(scorePath&&!storedScore){
          const layout={...score.plan,tracks:items.map(({asset},i)=>({role:score.roles[i],src:asset.path}))};
          const content=JSON.stringify(layout,null,2);
          await mkdir(dirname(join(dir,scorePath)),{recursive:true});
          await writeFile(join(dir,scorePath),content);
          changes.push([scorePath,hash(content)]);
        }
        if(attachStems){
          const linked=new Set(score.plan.authoring?.actionLinks?.map(l=>l.role));
          const tracks=items.map(({asset},i)=>({src:asset.path,start:0,duration:score.plan.frames/score.plan.fps,
            role:score.roles[i],...(linked.has(score.roles[i])&&{actionScore:scorePath})}));
          changes.push(...(await writeAudioTracks(dir,tracks,scorePath,score.roles)).changes);
        }
        let details;
        if(edit){
          const layout=await edit.apply(dir,scorePath,items.map(({asset})=>asset.path));
          changes.push(...layout.changes);
          details=layout.avChange;
        }
        signal?.throwIfAborted();
        return {changes,assets:[...assets.values()],...(incoming.size&&{sources:[...sources.values()]}),avChange:details};
      });
      return {paths:items.map(item=>item.asset.path),...(docIds.length&&{sources:docIds.map(id=>sources.get(id))}),projectId,revision:next.revision,versionId:next.versionId,
        ...(scorePath&&{scorePath}),...(edit&&{avChange:next.avChange})};
    });
  }

  async moveAVCue({projectId,revision,versionId,cueId,frame},signal){
    this.same(await this.state(projectId),revision,versionId);
    const root=this.version(projectId,versionId);
    const raw=await json(join(root,'composition.json'));
    const before=await readTimeline(root);
    const cue=Object.hasOwn(before.avCues,cueId)?before.avCues[cueId]:null;
    if(!cue||!Number.isInteger(frame)||frame<0||frame+cue.lengthFrames>Math.round(before.duration*before.fps))
      throw new Invalid('请选择有效的片内声画事件帧。');
    if(frame===cue.frame)return {projectId,revision,versionId};
    const move=item=>item.id===cueId?{...item,frame}:item;
    const local=raw.avCues?.some(item=>item.id===cueId);
    if(local&&raw.studioScore?.events?.some(event=>event.cueId===cueId)){
      return this.ownWrite(projectId,async()=>{
        const state=await this.state(projectId);
        this.same(state,revision,versionId);
        const next=await this.commit(state,'调整拟音时间',async dir=>{
          const updated={...raw,avCues:raw.avCues.map(move)},assets=[...state.assets];
          await refreshScore({dir,raw:updated,previous:raw,assets,signal});
          await atomic(join(dir,'composition.json'),updated);
          const after=await readTimeline(dir);
          return {changes:[['composition.json',hash(updated)]],assets,
            avChange:{fromVersionId:versionId,cueId,fromFrame:cue.frame,frame,windows:avWindows(cueId,before,after,updated)}};
        });
        return {projectId,revision:next.revision,versionId:next.versionId,avChange:next.avChange};
      });
    }
    let nextScore,original,assets=[],roles=[];
    if(local)raw.avCues=raw.avCues.map(move);
    else{
      original=await readSoundScore(root,raw.soundScore,before.fps);
      nextScore=await composeStems({root:join(this.root,'sound-design'),python:this.python,duration:before.duration,
        score:{fps:before.fps,seed:original.seed,...original.authoring,cues:original.cues.map(move)},signal});
      assets=scoreAssets(nextScore.tracks);
      roles=nextScore.tracks.map(track=>track.role);
    }
    return this.importMediaBatch(projectId,assets,signal,nextScore&&{id:nextScore.id,plan:nextScore.plan,roles},{
      revision,versionId,apply:async(dir,scorePath,paths)=>{
        if(original){
          const byRole=new Map(roles.map((role,index)=>[role,paths[index]]));
          const replacements=new Map(original.tracks.filter(track=>byRole.has(track.role)).map(track=>[track.src,byRole.get(track.role)]));
          const originalPath=raw.soundScore;
          raw.soundScore=scorePath;
          raw.audio=(raw.audio??[]).map(item=>replacements.has(item.src)?
            {...item,src:replacements.get(item.src),...(item.actionScore===originalPath&&{actionScore:scorePath})}:item);
        }
        const content=JSON.stringify(raw,null,2);
        await writeFile(join(dir,'composition.json'),content);
        const after=await readTimeline(dir);
        return {changes:[['composition.json',hash(content)]],avChange:{fromVersionId:versionId,cueId,fromFrame:cue.frame,
          frame,windows:avWindows(cueId,before,after,raw)}};
      },
    });
  }

  async testMix({projectId,revision,versionId},signal){
    this.same(await this.state(projectId),revision,versionId);
    const root=this.version(projectId,versionId);
    const film=await readTimeline(root);
    const master=await measureMaster({root,tracks:film.audio,duration:film.duration,ffmpeg:this.ffmpeg,signal});
    this.same(await this.state(projectId),revision,versionId);
    return {versionId,duration:film.duration,tracks:film.audio.length,master};
  }

  async narrationCues(projectId,cues){
    const state=await this.state(projectId);
    const timeline=await readTimeline(this.version(projectId,state.versionId));
    return expandNarration(cues,timeline.facts);
  }

  async exportJob(projectId,exportJobId){
    if(!isId(exportJobId))throw new Invalid('导出编号无效。');
    const project=this.project(projectId);
    const record=await optionalJson(join(exportDirectory(project),exportJobId,'job.json'));
    const job=await availableExport(project,exportJobId,record,{access:true});
    if(!job)throw new Invalid('找不到该次导出。',404);
    if(job.state==='running'){
      const live=this.renders.get(projectId)?.job;
      if(live?.id===exportJobId)return {...live};
      if(!activeExportJob(job))return {...job,state:'failed',stage:'failed',error:'上一次导出中断，可以从当前版本重新导出。'};
    }
    return job;
  }

  async waitForExport(job,signal){
    const result=await followExport(job,(project,id)=>this.exportJob(project,id),{signal});
    const current=(await this.state(job.projectId)).versionId===result.versionId;
    return {...result,current};
  }

  // A saved movie can be downloaded even while another version is being edited.
  async exportFile(projectId,exportJobId){
    const job=await this.exportJob(projectId,exportJobId);
    if(job.state!=='completed')throw new Invalid('视频文件尚不可用。',404);
    return join(exportDirectory(this.project(projectId)),exportJobId,'film.mp4');
  }

  async read({projectId,path,exportJobId,length=262144}){
    const state=await this.state(projectId);
    const {projectId:id,revision,versionId,requirements,assets,title,summary,sources=[],impact,artExperience,direction,avChange}=state;
    let file;
    if(path){
      const name=projectPath(path);
      if(!textTypes.test(name))throw new Invalid('只能读取文本工程源码。');
      const bytes=await readFile(join(this.version(projectId,versionId),name));
      const limit=Math.min(length,bytes.length);
      file={path:name,content:bytes.subarray(0,limit).toString('utf8'),nextOffset:limit<bytes.length?limit:null};
    }
    let job=null, deliveries=[],ordered=[],previewFile=null;
    if(exportJobId){
      job=await this.exportJob(projectId,exportJobId);
    }else{
      ordered=await exportRecords(this.project(projectId));
      job=ordered.find(item=>item.versionId===versionId&&!isPlate(item))??ordered[0]??null;
      const [current,prior]=visibleMovies(ordered,versionId);
      const local=!current&&ordered.find(item=>item.versionId===versionId&&isPreview(item));
      if(local)previewFile={id:local.id,versionId,checks:local.checks,previewOnly:true,edition:local.edition};
      deliveries=[current,prior].filter(Boolean).map(({id,versionId,checks,renderRecipe,edition})=>({id,versionId,checks,...(edition&&{edition}),
        audioMixMode:renderRecipe?.audioMixMode??'full'}));
    }
    const live=this.renders.get(projectId)?.job;
    // A background plate must not replace the selected movie. Only report
    // progress for this version and never expose the output path here.
    const plateJob=ordered.find(item=>item.versionId===versionId&&isPlate(item));
    const activePlate=plateJob?.state==='running'&&activeExportJob(plateJob)
      ? (live?.id===plateJob.id?live:plateJob) : null;
    if(live&&live.id===job?.id)job=live;
    else if(job?.state==='running'&&!activeExportJob(job))
      job={...job,state:'failed',error:'上一次导出中断，可以从当前版本重新导出。'};
    if(job?.state==='completed')job={...job,path:join(this.project(projectId),'exports',job.id,'film.mp4')};
    const storedEvidence=await this.readEvidence(projectId,versionId);
    const captureOutdated=!!storedEvidence&&storedEvidence.capturePolicy!==capturePolicy;
    const qualityOutdated=!!storedEvidence?.qualityReview&&storedEvidence.qualityReview.policy!==qualityPolicy;
    const evidence=captureOutdated?null:qualityOutdated?{...storedEvidence,qualityReview:undefined,playbackReviews:[]}:storedEvidence;
    const preview=this.previews.get(projectId);
    const root=this.version(projectId,versionId);
    const [timeline,repair,reference,raw]=await Promise.all([
      readTimeline(root),this.repairs.status(projectId),readReferencePlan(root),json(join(root,'composition.json')),
    ]);
    const plate=ordered.find(item=>usablePlate(item,versionId,timeline));
    const review=state.shotPlan?.review;
    const shotPlanReview=review?.briefHash===hash(requirements)&&review.referenceHash===hash(reference)?review:undefined;
    const movie=deliveries.find(d=>d.versionId===versionId);
    const production=productionView({timeline,state,evidence,job:movie?{state:'completed',versionId}:job,repair:repair.active,shotPlanReview,
      activities:[...(this.productionActivities.get(id)?.values()??[])]});
    if(!repair.active&&production.aligned){
      const changes=revisionWindows({state,repair,fps:timeline.fps,duration:timeline.duration,
        previousVersionId:deliveries.find(d=>d.versionId!==versionId)?.versionId});
      if(changes.length)production.changes=changes;
    }
    const format=inferCanvasFormat(timeline.width,timeline.height);
    const canvas=state.illustrated?storyViewport(await readFile(join(root,'index.html'),'utf8')):null;
    const history=[
      {versionId,revision,summary,at:state.updated??Date.now(),current:true},
      ...(Array.isArray(state.history)?state.history.filter(item=>item?.versionId&&item.versionId!==versionId):[]),
    ];
    const missingStageView=!repair.active&&shotPlanReview?.verdict==='proceed'&&canRecheckActions(state,evidence)&&
      (await this.readFilmEvidence(state,evidence))?.run===evidence.run;
    return {projectId:id,title,revision,versionId,requirements,assets,summary,deliveries,sources,impact,artExperience,direction,production,
      pictureKey:annotationKey(state,timeline),edition:movie?.edition??previewFile?.edition,
      ...narrationSources(assets,timeline.audio),
      ...(raw.materialPlan&&{materialPlan:raw.materialPlan,materialReview:reviewMaterials(timeline)}),
      thumbnail:coverSample(evidence,state,raw),
      ...(previewFile&&{previewFile}),
      updated:state.updated,mode:state.mode??'verified',...(state.preproduction&&{preproduction:state.preproduction}),
      ...(state.illustrated && {illustrated:true}),
      ...(missingStageView&&{missingStageView:true}),
      ...(await hasModelAnimation(root,raw)&&{is3D:true}),
      ...(raw.creative&&{creative:creativeView(raw)}),hasAudio:timeline.audio.length>0,hasStems:!!raw.studioScore?.stems?.length,
      ...(raw.creative?.kind==='music' && raw.studioAmbience?.ambiencePath && !raw.studioScore &&
        timeline.audio.some(t=>t.role==='ambience'&&t.src===raw.studioAmbience.ambiencePath) && {ambienceOnly:true}),
      ...(raw.studioScore?.musicPath&&{scoreMood:raw.studioScore.mood,tempo:raw.studioScore.bpm}),
      hasPlate:!!plate,...(plate&&{plateId:plate.id}),
      ...(activePlate&&{plateExport:{id:activePlate.id,state:'running',versionId,progress:activePlate.progress}}),
      ...(raw.director&&{director:raw.director}),
      ...(timeline.vibe&&{vibe:timeline.vibe}),
      ...(timeline.typefaces&&{typefaces:timeline.typefaces}),
      format:{width:timeline.width,height:timeline.height,fps:timeline.fps,duration:timeline.duration,...format,
        ...(canvas&&{canvas}),
        ...(raw.creative?.kind==='poster'&&{aspectRatio:raw.creative.aspectRatio})},
      history,
      ...(state.templateChoice&&{templateChoice:state.templateChoice}),...(timeline.template&&{template:timeline.template}),
      ...(timeline.templateUses&&{templateUses:timeline.templateUses}),
      ...(state.shotPlan?.goals&&{shotPlan:{...state.shotPlan,review:shotPlanReview}}),
      ...(reference&&{referencePlan:referencePlanView(reference,timeline,assets,state.shotPlan)}),
      ...(assets.some(a=>a.recording)&&{recordings:placedRecordings(assets,timeline.audio)}),
      hasScoreAndVoice:timeline.audio.some(t=>t.role==='music')&&timeline.audio.some(t=>t.role==='narration'),
      narrationPriority:timeline.narrationPriority,musicDucking:timeline.audio.some(track=>track.duck),palette:timeline.palette,captionCount:timeline.captionChecks?.cues.length??0,
      ...(state.trackSource&&{trackSource:state.trackSource}),...(state.creativeNotes&&{creativeNotes:state.creativeNotes}),
      ...(repair.active||repair.last?{repair}:{}),
      ...(Object.keys(timeline.avCues).length?{av:{fps:timeline.fps,frames:Math.round(timeline.duration*timeline.fps),
        cues:Object.values(timeline.avCues).sort((left,right)=>left.frame-right.frame),change:avChange}}:{}),
      ...(supportsSvgStory(timeline)&&{canExportSvg:true}),
      ...(timeline.scenePlan?.scenes?.some(scene=>scene.refs?.length||scene.voiceover||
        [scene.asset,scene.operation?.resultAsset].some(path=>path&&!isOpeningIllustration(path)))&&{templateNeedsAssets:true}),
      ...(timeline.scenePlan&&{scenes:timeline.scenePlan.scenes,brand:timeline.scenePlan.brand,
        domain:timeline.scenePlan.domain,fps:timeline.fps}),
      ...(preview?.versionId===versionId&&{previewUrl:preview.url}),
      mixTracks:timeline.gainTracks.map(track=>({...track,
        name:assets.find(item=>item.path===track.path)?.name??track.path.split('/').at(-1)})),
      ...(timeline.soundBindings?.length&&{soundBindings:timeline.soundBindings.map(soundBindingView)}),
      ...(evidence&&{evidence:{...evidence,actionPixels:undefined,...(evidence.qualityReview?.windows&&{
        confirmedWindows:evidence.qualityReview.windows.map((_,index)=>{
          const passed=passedPlaybackReview(evidence,index);
          return passed?(passed.note||true):null;
        }),
      })}}),...(captureOutdated&&{captureOutdated}),...(qualityOutdated&&{qualityOutdated}),
      ...(file&&{file}),export:job&&{...job,current:job.versionId===versionId}};
  }

  // Keep the editor reference separate from the active conversation until the
  // user actually sends the corresponding draft. Never persist what they type.
  async prepareRevision({session,projectId,versionId,revision,time,resume=false,inProgress=false}){
    if(typeof session!=='string'||!sessionKey.test(session))throw new Invalid('会话编号无效。');
    if(typeof resume!=='boolean')throw new Invalid('请重新选择要修改的作品。');
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const raw=await json(join(this.version(projectId,versionId),'composition.json'));
    const kind=raw.creative?.kind??'film';
    const local=kind!=='poster'&&!resume&&time!=null;
    if(local&&(!Number.isFinite(time)||time<0||!(time<=raw.duration)))
      throw new Invalid('播放位置已变化，请重新选择。');
    const title=String(state.title).replace(/[《》\r\n\t]/g,' ').trim().slice(0,100);
    const at=local?Math.min(time,Math.max(0,raw.duration-1/(raw.fps||30))):null;
    const whole=resume?`用 Pixeloop 继续完成《${title}》并导出视频`:`用 Pixeloop 修改《${title}》，`;
    const part=local?`用 Pixeloop 修改《${title}》第 ${Number(at.toFixed(3))} 秒附近，`:null;
    const directory=join(this.root,'sessions','drafts');
    await mkdir(directory,{recursive:true,mode:0o700});
    const fingerprint=value=>value&&{length:value.length,digest:hash(value)};
    // A draft begun during production may outlive the music pass. Only
    // retarget when the same session, brief, board and picture are intact.
    const early=inProgress&&!resume&&state.illustrated&&state.shotPlan?.id&&
      (await optionalJson(join(this.root,'sessions',session+'.json')))?.projectId===projectId;
    const snapshot=early?await this.feedbackPicture(state):null;
    await atomic(join(directory,session+'.json'),{projectId,versionId,revision,kind,at,resume,...(snapshot&&{snapshot}),
      whole:fingerprint(whole),part:fingerprint(part),created:Date.now()});
    return {whole,part,kind};
  }

  async feedbackPicture(state){
    const root=this.version(state.projectId,state.versionId);
    const raw=await json(join(root,'composition.json'));
    const paint=await Promise.all(['index.html','paint.js'].map(file=>shaFile(join(root,file)).catch(e=>{
      if(e.code==='ENOENT')return null;
      throw e;
    })));
    if(paint.some(s=>!s))return null;
    return hash([annotationKey(state,raw),state.requirements,state.shotPlan?.id,paint,raw.width,raw.height]);
  }

  async revisionContext(session,text,onRevision){
    if(typeof session!=='string'||!sessionKey.test(session)||typeof text!=='string')return null;
    const legacy=/^请用 Pixeloop 继续修改《[^\n]+》（工程 ([a-f0-9-]{36})）(?:，定位到 (\d+(?:\.\d+)?) 秒)?，/.exec(text);
    if(!legacy&&!/^用 Pixeloop (?:修改|继续完成)《/.test(text))return null;
    const draft=legacy?{projectId:legacy[1],at:Number(legacy[2])}:
      await optionalJson(join(this.root,'sessions','drafts',session+'.json'));
    const matches=ref=>!!ref&&Number.isInteger(ref.length)&&ref.length>0&&ref.length<=text.length&&
      hash(text.slice(0,ref.length))===ref.digest;
    const partial=legacy?!!legacy[2]:matches(draft?.part);
    if(!legacy&&!partial&&!matches(draft?.whole))return null;
    const {projectId,versionId,revision,at,kind,resume}=draft;
    const stale='修改位置已经失效。请让用户打开最新版作品，重新选择修改位置。不要搜索本机文件、猜测同名作品或写入工程。';
    if(!legacy&&(!Number.isFinite(draft.created)||Date.now()-draft.created>86400000))return stale;
    const state=await this.state(projectId).catch(error=>{if(error.status===404)return null;throw error;});
    if(!state)return stale;
    if(!legacy&&(state.versionId!==versionId||state.revision!==revision)){
      if(!draft.snapshot||!state.illustrated||!state.history?.some(v=>v.versionId===versionId)||
         (await optionalJson(join(this.root,'sessions',session+'.json')))?.projectId!==projectId||
         draft.snapshot!==await this.feedbackPicture(state))return stale;
    }
    const instruction=text.slice(legacy?legacy[0].length:(partial?draft.part:draft.whole).length).trim();
    if(!resume&&!instruction.replace(/[\s，。！？,!.?…]/gu,'')){
      const where=partial?`，定位到 ${at} 秒`:'';
      return `用户仅选定 Pixeloop 作品 projectId=${projectId}，versionId=${state.versionId}${where}。这轮只问一句想怎样修改，不使用工具，不搜索 CLI，不导出。等用户补充要求后再用 pixeloop_read_editable 核对版本。不要在回复中展示编号。`;
    }
    await this.bindSession(session,projectId);
    if(!resume)onRevision?.({projectId,versionId:state.versionId},!partial&&/^请一次修改以下 \d+ 处/.test(instruction)?instruction:undefined);
    const task=resume?'根据 resumeAt 接续未完成的工作，保留已有内容和已通过的检查，通过正常验收后导出。':
      partial?`定位到 ${at} 秒附近的${kind==='music'?'音乐':'镜头'}。优先局部修改，保留无关画面、节奏和声音。用户明确指定的范围优先。`:
      /^请一次修改以下 \d+ 处/.test(instruction)?
      '先看 commentTargets 和随附的成片拼图，按行从左到右对应。frame 从 0 计，第 N 帧为 (N-1)/fps 秒。缺图才用 times 一次取齐目标秒数。合并同一镜头的要求，集中修改一次，核对标记位置和相邻转场，统一交付。保留未涉及的内容。':
      '根据用户要求修改作品，保留未要求改动的部分。';
    return `已从 Pixeloop 选定作品。直接使用 pixeloop_read_editable，projectId=${projectId}，view=progress，确认 versionId=${state.versionId} 后再操作。若版本不一致，先告知用户。不要新建工程或搜索 CLI。${task}仅改画面文字时，读取 paint.js 后用一次 pixeloop_patch_editable 精确替换，保留时钟和配乐。需要交付时用 pixeloop_quality_review 配合 exportAudio，已交付后直接回复返回的卡片和路径。`;
  }

  async readSession(session){
    if(typeof session!=='string'||!sessionKey.test(session))throw new Invalid('会话编号无效。');
    const binding=await json(join(this.root,'sessions',session+'.json')).catch(error=>{
      if(error.code==='ENOENT')return null;
      throw error;
    });
    return binding ? this.read(binding) : null;
  }

  async bindSession(session,projectId){
    if(typeof session!=='string'||!sessionKey.test(session))throw new Invalid('会话编号无效。');
    await this.state(projectId);
    const directory=join(this.root,'sessions');
    await mkdir(directory,{recursive:true,mode:0o700});
    await atomic(join(directory,session+'.json'),{projectId});
  }

  evidenceDir(projectId,versionId){
    if(!isId(versionId))throw new Invalid('版本编号无效。');
    return join(this.project(projectId),'evidence',versionId);
  }

  async readEvidence(projectId,versionId){
    const evidence=await optionalJson(join(this.evidenceDir(projectId,versionId),'latest.json'));
    if(!evidence?.qualityReview||evidence.playbackReviews?.length||evidence.artReview)return evidence;
    const qualityReview=groupReviewWindows(evidence.qualityReview);
    return qualityReview===evidence.qualityReview?evidence:{...evidence,qualityReview};
  }

  async filmCapture(state){
    const {projectId,versionId}=state;
    const pointer=await optionalJson(join(this.evidenceDir(projectId,versionId),'film-capture.json'));
    if(pointer?.policy!==capturePolicy||pointer.context!==captureContext(state)||!isId(pointer.run))return null;
    return pointer;
  }

  async readFilmEvidence(state,latest){
    const {projectId,versionId}=state;
    const pointer=await this.filmCapture(state);
    if(!pointer)return null;
    const evidence=latest?.run===pointer.run?latest:await optionalJson(join(this.evidenceDir(projectId,versionId),pointer.run+'.json'));
    if(evidence?.scope!=='film'||evidence.capturePolicy!==capturePolicy||evidence.context!==pointer.context||
       evidence.run!==pointer.run||evidence.versionId!==versionId||evidence.projectId!==projectId)return null;
    return {...evidence,...filmDecisions(latest,pointer.run,pointer.context)};
  }

  async wholeFilmEvidence(input,signal){
    const {projectId,revision,versionId}=input;
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const cached=await this.readFilmEvidence(state,await this.readEvidence(projectId,versionId));
    if(cached){
      const current=await this.state(projectId);
      this.same(current,revision,versionId);
      if(cached.context===captureContext(current)&&(cached.scale??1)===(input.scale??1))return cached;
    }
    return this.inspect(input,signal);
  }

  async readEvidenceRun(projectId,versionId,run){
    if(!isId(run))throw new Invalid('取证编号无效。');
    return json(join(this.evidenceDir(projectId,versionId),run+'.json'));
  }

  evidenceImage(projectId,versionId,imageId){
    if(!/^[a-f0-9-]{36}-\d{1,3}\.jpg$/.test(imageId))throw new Invalid('取证画面不可用。',404);
    return join(this.evidenceDir(projectId,versionId),imageId);
  }

  reviewClipPath(projectId,versionId,filename){
    if(!/^(?:review-\d{1,5}-\d{1,5}|pair-[0-9a-f]{64}-(?:before|after))\.mp4$/.test(filename))throw new Invalid('审看片段不可用。',404);
    return join(this.evidenceDir(projectId,versionId),filename);
  }

  async inspect(input,signal){
    const scope=input.range??(Array.isArray(input.times)&&input.times.length?{times:input.times}:undefined);
    const finish=this.startProductionActivity(input,'testing',scope);
    try{return await this.inspectVersion(input,signal);}
    finally{finish();}
  }

  async speechEvidence({projectId,versionId,assets},timeline,signal){
    const directory=this.evidenceDir(projectId,versionId);
    const file=join(directory,'speech.json');
    const existing=await json(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(existing?.policy===speechPolicy)return existing;
    const speech=await measureSpeech({root:this.version(projectId,versionId),timeline,assets,ffmpeg:this.ffmpeg,signal});
    await mkdir(directory,{recursive:true,mode:0o700});
    await atomic(file,speech);
    return speech;
  }

  async inspectVersion({projectId,revision,versionId,times,probes,sampleBudget,scale=1,wholeFilm=false,refresh=false},signal){
    if(![1,2].includes(scale))throw new Invalid('取证倍率仅支持 1 或 2。');
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const root=this.version(projectId,versionId);
    const directory=this.evidenceDir(projectId,versionId);
    const run=randomUUID();
    await mkdir(directory,{recursive:true,mode:0o700});
    const film=await readTimeline(root);
    const speech=await this.speechEvidence(state,film,signal);
    const storyPlan = state.illustrated && state.shotPlan?.goals && state.shotPlan.shots.length <= 12 &&
      state.shotPlan.fps === film.fps && state.shotPlan.duration === film.duration ? state.shotPlan : null;
    const baseTimes = times ?? directionTimes(state.direction,film,{outline:state.shotPlan,focus:speech.findings.map(item=>item.at)});
    const shortFilm=!times||wholeFilm?shortForTimeline(state,film):undefined;
    const focusTimes=shortFilm?[...new Set([...baseTimes,...shortProbes(shortFilm,state.shotPlan,speech)])].sort((a,b)=>a-b):baseTimes;
    const clockTimes = storyPlan && (wholeFilm || !times) ? stageTimes(focusTimes, storyPlan) : focusTimes;
    const targets=wholeFilm?commentTargets(state.requirements,film,state.shotPlan?.shots).slice(0,12):[];
    const requested=targets.length?[...new Set([...clockTimes,...targets.map(t=>t.seconds)])].sort((a,b)=>a-b):clockTimes;
    const budget=times && !wholeFilm ? sampleBudget : Math.max(96,requested.length,sampleBudget??0);
    const scope=wholeFilm||!times?'film':'targeted';
    const context=captureContext(state);
    const spatialTrial=state.preproduction?.kind==='spatial'&&scope==='targeted'&&probes?.some(p=>p.check==='action');
    const inkPolicy=film.captionChecks?.frames?.length||film.factChecks?.length?[captionPolicy]:[];
    const captureKey=hash([capturePolicy,context,scope,...inkPolicy,...(storyPlan?['readouts-1']:[]),...(probes?.some(p=>p.check==='action')?['swept-contrast-v1']:[]),requested,budget??null,probes??[],scale,...(spatialTrial?['model-view-1']:[])]);
    const latest=refresh?null:await this.readEvidence(projectId,versionId);
    const cached=scope==='film'&&!refresh?await this.readFilmEvidence(state,latest):latest;
    const current=await this.state(projectId);
    this.same(current,revision,versionId);
    if(captureContext(current)!==context)throw new Invalid('制作计划已更新，请重新取证。',409);
    if(cached?.captureKey===captureKey)return cached;
    const key=hash([projectId,revision,versionId,captureKey,...(refresh?[run]:[])]);
    return this.inspections.run(key,signal,async sharedSignal=>{
      const result=await inspectComposition({root,chromium:this.chromium,ffmpeg:this.ffmpeg,scale,times:requested,sampleBudget:budget,signal:sharedSignal,directionProbes:probes,speech,storyPlan,
        saveImage:async(data,index)=>{
          const image=run+'-'+index+'.jpg';
          await writeFile(this.evidenceImage(projectId,versionId,image),data,{mode:0o600});
          return image;
        }});
      try{
        verifySpokenFacts(film,state.assets);
        verifySceneVoices(film.scenePlan,state.assets,film.fps);
      }
      catch(error){
        if(!(error instanceof Invalid))throw error;
        result.issues.push({kind:'boundNarration',reason:error.message});
      }
      return this.ownWrite(projectId,async()=>{
        const current=await this.state(projectId);
        this.same(current,revision,versionId);
        if(captureContext(current)!==context)throw new Invalid('制作计划已更新，请重新取证。',409);
        const existing=await this.readEvidence(projectId,versionId);
        const recorded={projectId,revision,versionId,run,captureKey,capturePolicy,scope,context,scale,...result,speech};
        await atomic(join(directory,run+'.json'),recorded);
        const previous=existing?.capturePolicy===capturePolicy&&existing.context===context&&(existing.scale??1)===scale?existing:null;
        const pointer=scope==='targeted'&&existing?await this.filmCapture(current):null;
        const evidence={...recorded,...filmDecisions(existing,pointer?.run,context),
          ...(existing?.artReview&&{artReview:existing.artReview})};
        const past=previous?.productionSamples??previous?.samples??[];
        const observed=new Map(past.map(sample=>[sample.time,sample]));
        for(const {time,image} of result.samples){
          observed.delete(time);
          observed.set(time,{time,image});
        }
        const keep=Math.max(180,past.length,result.samples.length);
        await atomic(join(directory,'latest.json'),{...evidence,productionSamples:[...observed.values()].slice(-keep)});
        if(scope==='film')await atomic(join(directory,'film-capture.json'),{run,context,policy:capturePolicy});
        return evidence;
      });
    });
  }

  async recordVerify(evidence,verify){
    const {projectId,versionId,revision}=evidence;
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const latest=await this.readEvidence(projectId,versionId);
      await this.checkReviewEvidence(state,latest,evidence);
      const verified={...latest,verify:{...verify,evidenceRun:evidence.run,...(evidence.context&&{context:evidence.context})}};
      await atomic(join(this.evidenceDir(projectId,versionId),'latest.json'),verified);
      if(state.shotPlan?.pictures)await this.observeShots(state,verified).catch(()=>{});
      return verified.verify;
    });
  }

  // Remember only staging from the approved cut. A spot check never teaches a
  // style. The optional record cannot fail an otherwise successful review.
  async observeShots(state,evidence){
    const {projectId,versionId}=state;
    if(!state.shotPlan?.pictures||evidence.scope!=='film'||!evidence.run)return;
    const file=join(this.project(projectId),'shot-patterns.json');
    const rejected=evidence.artReview?.verdict==='revise'||evidence.qualityReview?.verdict==='revise'||evidence.verify?.verdict==='fail';
    if(rejected){
      await atomic(file,[]);
      return;
    }
    if(evidence.verify?.verdict!=='pass'||unresolvedPlayback(evidence))return;
    if(!evidence.qualityReview)return;
    const film=await readTimeline(this.version(projectId,versionId));
    const rows=acceptedPatterns(state,evidence,film.scenePlan?.scenes);
    if(rows.length)await atomic(file,rows);
  }

  async checkReviewEvidence(state,latest,evidence){
    const active=evidence.scope==='film'&&evidence.context?await this.readFilmEvidence(state,latest):latest;
    if(active?.run!==evidence.run||(evidence.context&&evidence.context!==captureContext(state)))
      throw new Invalid('取证已经更新，请重新验收。',409);
  }

  planDirection({projectId,revision,versionId,expectedPlan,...input}) {
    const validated = validateDirection(input);
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      if(expectedPlan!==undefined&&expectedPlan!==state.shotPlan?.id)throw new Invalid('分镜已更新，请读取当前计划。',409);
      const risk=state.shotPlan?.prototypeRisk;
      if(state.preproduction&&!risk)throw new Invalid('请先提交关键动作的分镜。',409);
      if(risk&&(state.shotPlan.review?.verdict!=='proceed'||state.shotPlan.review.briefHash!==hash(state.requirements)||
        state.shotPlan.review.referenceHash!==hash(await readReferencePlan(this.version(projectId,versionId)))))
        throw new Invalid('请先独立确认分镜和试拍问题，再制作候选。',409);
      if(risk&&(Math.abs(validated.from-risk.fromFrame/state.shotPlan.fps)>1e-7||
        Math.abs(validated.to-risk.toFrame/state.shotPlan.fps)>1e-7||!validated.alternatives))
        throw new Invalid('按已约定的试拍区间提交两种拍法。若任务有变，先更新分镜和验收。',409);
      const plan=risk?{...validated,risk:{...risk,shotPlanId:state.shotPlan.id}}:validated;
      if(state.shotPlan&&state.shotPlan.duration!==plan.duration)
        throw new Invalid(`duration 是成片总时长，请使用分镜的 ${state.shotPlan.duration} 秒。from 与 to 为整片时间线上的原型起止秒数。`);
      const id=hash(plan);
      if(state.direction?.id===id)return state.direction;
      const direction={...plan,id,plannedAtVersion:versionId};
      await atomic(join(this.project(projectId),'head.json'),{...state,direction});
      return direction;
    });
  }

  planShots({projectId,revision,versionId,duration,fps,shots,goals,working,prototypeRisk,expectedPlan,planner,amendedBy}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      let plan=state.shotPlan;
      if(expectedPlan!==undefined&&(plan?.id??null)!==expectedPlan)
        throw new Invalid('分镜已更新，请读取当前计划。',409);
      if(shots!==undefined){
        const prior=plan;
        const clock=prior??await readTimeline(this.version(projectId,versionId));
        const input={duration:duration??clock.duration,fps:fps??clock.fps,shots,goals:goals??prior?.goals,
          prototypeRisk:prototypeRisk===null?undefined:prototypeRisk??(state.preproduction?undefined:prior?.prototypeRisk)};
        const outline=state.preproduction?planRehearsal(input):normalizeShotPlan(input);
        if(!prior||prior.id!==hash(outline)){
          const authored=outline.shots.filter(shot=>prior?.fps===outline.fps&&prior.authored.includes(shot.id)&&
            prior.shots.some(old=>old.id===shot.id&&old.startFrame===shot.startFrame&&old.endFrame===shot.endFrame&&
              (!outline.goals||hash(old)===hash(shot)))).map(shot=>shot.id);
          const pictures=outline.goals?designShots(outline,await this.learnedShots()):undefined;
          plan={...outline,id:hash(outline),authored,working:[],...(pictures&&{pictures}),...(planner&&{planner}),...(amendedBy&&{amendedBy})};
        }
      }
      else if(goals!==undefined||prototypeRisk!==undefined)throw new Invalid('请同时提交影片目标及负责这些目标的分镜。');
      if(!plan)throw new Invalid('请先提交覆盖完整片长的分镜。');
      if(working!==undefined)plan={...plan,working:shotIds(working,plan)};
      if(plan!==state.shotPlan){
        const direction=state.direction;
        const invalidate=plan.goals&&plan.id!==state.shotPlan?.id&&direction;
        await atomic(join(this.project(projectId),'head.json'),{...state,shotPlan:plan,
          ...(invalidate&&{direction:{...direction,prototype:undefined,trials:undefined,comparison:undefined,selection:undefined}})});
      }
      return plan;
    });
  }

  recordShotPlanReview({projectId,revision,versionId},planId,review){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      if(state.shotPlan?.id!==planId)throw new Invalid('分镜已更新，请重新审查当前计划。',409);
      const reference=await readReferencePlan(this.version(projectId,versionId));
      const receipt={...review,briefHash:hash(state.requirements),referenceHash:hash(reference)};
      await atomic(join(this.project(projectId),'head.json'),{...state,shotPlan:{...state.shotPlan,review:receipt}});
      return receipt;
    });
  }

  startProductionActivity({projectId,versionId},stage,range){
    const activities=this.productionActivities.get(projectId)??new Map();
    const ticket=Symbol();
    activities.set(ticket,{versionId,stage,range});
    this.productionActivities.set(projectId,activities);
    return ()=>{
      activities.delete(ticket);
      if(!activities.size)this.productionActivities.delete(projectId);
    };
  }

  recordPrototype(evidence, direction, review, fromTest=false) {
    const {projectId,revision,versionId}=evidence;
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      if(state.direction?.id!==direction.id || (state.shotPlan?.goals?state.shotPlan.id:undefined)!==review.shotPlanId ||
          (fromTest&&(state.direction.prototype?.evidenceRun!==evidence.run||state.direction.prototype.verdict!=='tested')))
        throw new Invalid('动作原型或其审片证据已更新，请重新检查。',409);
      const prior=state.direction.prototype;
      if(!fromTest&&prior?.versionId===versionId&&prior.evidenceRun===evidence.run&&prior.verdict!=='tested')return prior;
      const prototype={...review,evidenceRun:evidence.run,versionId};
      await atomic(join(this.evidenceDir(projectId,versionId),'prototype-'+evidence.run+'.json'),prototype);
      await atomic(join(this.project(projectId),'head.json'),{...state,direction:{...state.direction,prototype}});
      return prototype;
    });
  }

  async rehearsalSource(state,root=this.version(state.projectId,state.versionId),{prepare=false}={}){
    const {actionCamera,...timeline}=await json(join(root,'composition.json'));
    if(timeline.scenes){
      if(root!==this.version(state.projectId,state.versionId))return null;
      throw new Invalid('结构化镜头请按候选分别保存、试拍。');
    }
    // Before the first take, hash the same schedule setTrialCamera will save.
    // Comparison and invalidation always fingerprint the actual saved file.
    if(prepare)syncActionBeats(timeline,state.shotPlan);
    const parts=[state.preproduction?.kind==='spatial'?'spatial-4':'rehearsal-3',capturePolicy,state.direction.id,state.shotPlan.id,state.requirements,timeline,state.assets];
    for(const path of (await readdir(root,{recursive:true})).sort()){
      if(path==='composition.json'||!textTypes.test(path))continue;
      const file=join(root,path);
      if((await stat(file)).isFile())parts.push([path,await shaFile(file)]);
    }
    return hash(parts);
  }

  setTrialCamera({projectId,revision,versionId},directionId,id){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const direction=state.direction;
      const camera=direction?.alternatives?.find(item=>item.id===id);
      if(!camera||direction.id!==directionId||direction.selection||!state.shotPlan||
         direction.risk?.shotPlanId!==state.shotPlan.id||state.shotPlan.review?.verdict!=='proceed'||
         state.shotPlan.review.briefHash!==hash(state.requirements))
        throw new Invalid('试拍计划已改变，请重新读取。',409);
      const next=await this.commit(state,'试拍 · '+camera.title,async dir=>{
        const file=join(dir,'composition.json');
        const raw=await json(file);
        const changed=syncActionBeats(raw,state.shotPlan);
        if(raw.actionCamera===id&&!changed)return {changes:[]};
        raw.actionCamera=id;
        await writeFile(file,JSON.stringify(raw,null,2)+'\n');
        return {changes:[['camera',id,hash(raw.actionBeats??[])]]};
      });
      return {projectId,revision:next.revision,versionId:next.versionId};
    });
  }


  async trialView(projectId,shotId,trial,evidence){
    const proof=evidence??await this.readEvidenceRun(projectId,trial.versionId,trial.evidenceRun);
    const pixels=proof.actionPixels?.find(p=>p.shotId===shotId);
    return {...trial,edges:pixels?.edges.join(''),details:pixels?.details,axes:pixels?.axes};
  }

  async recordPrototypeTrial(evidence,direction,candidateId,review){
    const {projectId,revision,versionId}=evidence;
    const root=this.version(projectId,versionId);
    const film=await readTimeline(root);
    const clock=[film.width,film.height,film.duration,film.fps];
    const fingerprint=hash(await Promise.all(evidence.samples.map(sample=>shaFile(this.evidenceImage(projectId,versionId,sample.image)))));
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const active=state.direction;
      if(active?.id!==direction.id||active.selection||!active.alternatives?.some(item=>item.id===candidateId)||
          (state.shotPlan?.goals?state.shotPlan.id:undefined)!==review.shotPlanId)
        throw new Invalid('试拍计划已变更，请使用当前候选。',409);
      // A pair can fail even when both clips play. Remember that as an author
      // correction so resuming cannot loop on selection or ask a viewer to fix it.
      if(state.preproduction&&review.source&&review.verdict==='tested'){
        const others=active.alternatives.filter(a=>a.id!==candidateId).map(a=>active.trials?.[a.id])
          .filter(t=>t?.verdict==='tested'&&t.source===review.source);
        if(others.length){
          const shotId=active.risk?.shotId;
          const previous=await Promise.all(others.map(t=>this.trialView(projectId,shotId,t)));
          const next=await this.trialView(projectId,shotId,{performance:review.candidate.performance},evidence);
          try{comparePerformances([...previous,next],shotId,state.preproduction.kind==='spatial');}
          catch(error){
            if(!(error instanceof Invalid))throw error;
            review={...review,verdict:'self_test_failed',issues:[...review.issues,{at:active.from,reason:error.message}]};
          }
        }
      }
      const {verdict,shotPlanId}=review;
      const timingReview=timingFindings(review.candidate?.captions,direction).filter(f=>f.level==='review');
      const modes=prototypePlaybackModes(review.candidate?.focusHandoffs??[],timingReview,active.risk?.listen);
      const trial={...(review.source&&{source:review.source}),...(modes.length&&{requiredPlaybackModes:modes}),...(timingReview.length&&{timingReview}),id:candidateId,versionId,revision,clock,fingerprint,verdict,shotPlanId,
        ...(review.candidate?.performance?.length&&{performance:review.candidate.performance}),
        ...(review.candidate?.taste?.length&&{taste:review.candidate.taste.map(({anchors,...item})=>item)}),
        ...(review.candidate?.focusHandoffs?.length&&{focusHandoffs:review.candidate.focusHandoffs}),evidenceRun:evidence.run,issues:review.issues,
        briefHash:hash(state.requirements),referenceHash:hash(await readReferencePlan(root)),
        assets:state.assets,authored:state.shotPlan?.authored??[]};
      await atomic(join(this.evidenceDir(projectId,versionId),'prototype-'+evidence.run+'.json'),review);
      const trials={...active.trials,[candidateId]:trial};
      const comparison=this.prototypeComparison({...active,trials},active.alternatives.map(item=>trials[item.id]))?active.comparison:undefined;
      await atomic(join(this.project(projectId),'head.json'),{...state,direction:{...active,trials,comparison,needsReshoot:undefined}});
      return {id:candidateId,versionId,verdict,evidenceRun:evidence.run,issues:review.issues};
    });
  }

  async prototypeTrials(state){
    const {projectId,versionId,direction}=state;
    if(direction?.needsReshoot)throw new Invalid('拍摄源码已变化，请以最新版本重新执行 pixeloop_shoot。',409);
    const referenceHash=hash(await readReferencePlan(this.version(projectId,versionId)));
    const briefHash=hash(state.requirements);
    const trials=direction.alternatives.map(({id})=>direction.trials?.[id]);
    if(trials.some(item=>item?.verdict!=='tested'||item.briefHash!==briefHash||item.referenceHash!==referenceHash||
        item.shotPlanId!==(state.shotPlan?.goals?state.shotPlan.id:undefined)))
      throw new Invalid('请对每种拍法在当前简报、分镜和参考计划下分别试拍并通过自测。',409);
    if(new Set(trials.map(item=>item.fingerprint)).size!==trials.length)
      throw new Invalid('有候选的实际画面相同，请换一种拍法再比较。',409);
    if(new Set(trials.map(item=>hash(item.clock))).size!==1)
      throw new Invalid('候选必须使用同一片长、帧率和画幅。',409);
    if(state.preproduction){
      if(trials.some(t=>t.source)){
        const source=await this.rehearsalSource(state);
        if(trials.some(t=>t.source!==source))throw new Invalid('拍摄源码已变化，请以最新版本重新执行 pixeloop_shoot。',409);
      }
      const shotId=direction.risk?.shotId;
      const views=await Promise.all(trials.map(t=>this.trialView(projectId,shotId,t)));
      comparePerformances(views,shotId,state.preproduction.kind==='spatial');
    }
    return trials;
  }

  prototypeComparison(direction,trials){
    const key=prototypeComparisonKey(direction.id,trials);
    return direction.comparison?.key===key?direction.comparison.decision:null;
  }

  selectPrototype({projectId,revision,versionId},directionId,trials,decision){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const active=state.direction;
      if(active?.id!==directionId||active.selection||hash(await this.prototypeTrials(state))!==hash(trials))
        throw new Invalid('候选已更新，请重新独立选片。',409);
      const existing=this.prototypeComparison(active,trials);
      // Missing attachments are recoverable. Never supersede a viewer's work.
      if(existing&&(!existing.missingPictures||decision.missingPictures||Object.keys(active.comparison.played??{}).length))return existing;
      return this.applyPrototypeDecision(state,trials,decision);
    });
  }

  async applyPrototypeDecision(state,trials,decision){
    const {projectId,direction:active}=state;
    if(decision.verdict!=='select'){
      const comparison={key:prototypeComparisonKey(active.id,trials),decision};
      await atomic(join(this.project(projectId),'head.json'),{...state,direction:{...active,comparison}});
      return decision;
    }
    const selected=trials.find(item=>item.id===decision.winner);
    if(!selected)throw new Invalid('选片结果必须对应已通过自测的候选。');
    const shotPlan=state.shotPlan&&{...state.shotPlan,authored:selected.authored,working:[]};
    const direction={...active,selection:decision,prototype:{verdict:'proceed',versionId:selected.versionId,
      reason:decision.reason,reviewer:decision.reviewer,evidenceRun:selected.evidenceRun}};
    const next=await this.commit(state,'采用独立选定的动作原型',async()=>({
      changes:[['prototype-selection',hash(decision)]],assets:selected.assets,shotPlan,direction,
    }),{baseVersionId:selected.versionId});
    return {projectId,revision:next.revision,versionId:next.versionId,selection:decision,
      sourceDirectory:this.version(projectId,next.versionId)};
  }

  async qualitySignals(input, baselineVersionId, signal, {direction, prototype=false}={}) {
    const {projectId,revision,versionId}=input;
    const root=this.version(projectId,versionId);
    const film=await readTimeline(root);
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    if(state.shotPlan?.goals&&(state.shotPlan.duration!==film.duration||state.shotPlan.fps!==film.fps))
      throw new Invalid('实际成片的时长或帧率与目标分镜不一致，请先对齐时间线。',409);
    if(state.illustrated&&state.shotPlan?.goals)
      checkStageClock(await readFile(join(root,'index.html'),'utf8'),state.shotPlan);
    const speech=await this.speechEvidence(state,film,signal);
    const times=directionTimes(direction,film,{prototype,outline:state.shotPlan,focus:speech.findings.map(item=>item.at)});
    const range=prototype?{from:direction.from,to:direction.to}:undefined;
    const probes=[...directionProbes(direction,film,prototype),...actionProbes(state.shotPlan,film,range)];
    probes.push(...continuityProbes(direction,state.shotPlan,film,range,probes));
    const evidence=await this.inspect({...input,times,probes,range,sampleBudget:Math.max(96,times.length),wholeFilm:!prototype},signal);
    const baseline=baselineVersionId&&baselineVersionId!==versionId?await this.readEvidence(projectId,baselineVersionId):null;
    const analyze=async version=>{
      const work=this.version(projectId,version.versionId);
      const timeline=version.versionId===versionId?film:await readTimeline(work);
      const {from,to}=prototype?direction:{from:0,to:timeline.duration};
      const tracks=sliceAudio(timeline.audio,from,to);
      const [frames,audio]=await Promise.all([
        measureFrames(version.samples,id=>this.evidenceImage(projectId,version.versionId,id),this.ffmpeg,signal,timeline.palette?.accent,timeline),
        measureMix({root:work,tracks,duration:to-from,ffmpeg:this.ffmpeg,signal}),
      ]);
      const mix=audio&&{...audio,gaps:audio.gaps.map(gap=>({from:gap.from+from,to:gap.to+from}))};
      const speech=version.speech??await this.speechEvidence({...state,versionId:version.versionId},timeline,signal);
      const inRange=item=>item.from<to&&item.to>from;
      const scopedSpeech=prototype?{findings:speech.findings.filter(inRange),lines:speech.lines.filter(inRange),
        pauses:speech.pauses.filter(inRange)}:speech;
      const shots=timeline.scenePlan?.scenes??(version.versionId===versionId?state.shotPlan?.shots:undefined);
      const shortFilm=!prototype&&version.versionId===versionId?
        shortObservations(shortForTimeline(state,timeline),state.shotPlan,frames,speech):undefined;
      const quiet=quietWindows(frames,shots,timeline.fps);
      const taste=tasteSignals({frames,samples:version.samples,spoken:scopedSpeech.lines,shots,
        fps:timeline.fps,duration:timeline.duration,brief:state.requirements});
      const focus=focusReadings({subjects:version.subjects,frames,shots,
        width:timeline.width,height:timeline.height,fps:timeline.fps});
      for(const {shotId,occlusion} of version.actionPixels??[]){
        if(occlusion)focus.push({shotId,at:occlusion.at,times:occlusion.times,flags:['动作途中主体对比度暂时下降，请对照前后帧核实遮挡']});
      }
      const continuity=continuityReadings(version.subjects,timeline);
      const subjects=(version.subjects??[]).filter(p=>p.check!=='motionEdge');
      return {versionId:version.versionId,duration:timeline.duration,tracks:tracks.length,
        ...(shortFilm&&{shortFilm}),
        ...(!prototype&&timeline.materialPlan&&{materialReview:reviewMaterials(timeline,frames)}),
        ...(focus.length&&{focus}),
        ...(continuity.length&&{continuity}),
        frames:frames.map(({layout,detailPoint,...sample})=>sample),audio:mix,...(quiet.length&&{quiet}),...(taste.length&&{taste}),
        coverage:reviewCoverage(frames,timeline,version.versionId===versionId?state.shotPlan:undefined,{from,to}),
        framing:framingRisks(subjects),
        ...(version.phoneReview&&{phoneReview:version.phoneReview}),
        ...(version.captionReview&&{captions:captionReviewSummary(version.captionReview)}),
        speech:scopedSpeech,
        ...(prototype&&{range:{from,to}}),
        subjects};
    };
    const [candidate,previous]=await Promise.all([analyze(evidence),baseline?analyze(baseline):null]);
    const performance=performanceEvidence(state.shotPlan,film,evidence,range);
    if(performance.length)candidate.performance=performance;
    if(evidence.stageMotion)candidate.stageMotion=evidence.stageMotion;
    if(evidence.readouts?.length)candidate.readouts=evidence.readouts;
    if(direction?.contacts?.length)candidate.contacts=contactEvidence(direction,film,candidate.subjects);
    const sampled=new Set(evidence.samples.map(sample=>sample.time));
    const actionChecks=actionCheckpoints(state.shotPlan,film).filter(({beforeAt,resultAt})=>!prototype||
      beforeAt<direction.to&&resultAt>=direction.from);
    const handoffs=focusHandoffs(state.shotPlan,direction,film,range);
    if(handoffs.length)candidate.focusHandoffs=handoffs;
    if(actionChecks.length)candidate.actionChecks=actionChecks.map(item=>({...item,sampled:{
      before:sampled.has(item.beforeAt),action:sampled.has(item.actionAt),result:sampled.has(item.resultAt),
      ...(item.contactAt!==undefined&&{contact:sampled.has(item.contactAt)}),
    }}));
    candidate.shotChecks=shotPlanCheckpoints(state.shotPlan,film).map(({id,at,through},index)=>{
      const reading=readingSamples(evidence.samples,state.shotPlan.shots[index],film.fps);
      return {id,at,sampled:sampled.has(at),...(reading&&{reading}),
        ...(through!==undefined&&{through,endSampled:sampled.has(through)})};
    });
    return {evidence,candidate,baseline:previous};
  }

  recordQualityReview(evidence, qualityReview, expectedReview) {
    const {projectId,versionId,revision}=evidence;
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      if(qualityReview.directionId!==state.direction?.id||
          (state.shotPlan?.goals?state.shotPlan.id:undefined)!==qualityReview.shotPlanId)
        throw new Invalid('制作计划已更新，请重新独立审片。',409);
      const latest=await this.readEvidence(projectId,versionId);
      await this.checkReviewEvidence(state,latest,evidence);
      if(expectedReview&&(!canRecheckActions(state,latest)||hash(latest.qualityReview)!==hash(expectedReview)||
         (await this.repairs.status(projectId)).active))
        throw new Invalid('这版的审片结果已经变化，请刷新查看。',409);
      const record={...groupReviewWindows(qualityReview),policy:qualityPolicy,evidenceRun:evidence.run,capturePolicy:evidence.capturePolicy,recordedAt:Date.now()};
      await atomic(join(this.evidenceDir(projectId,versionId),'quality-'+evidence.run+'.json'),record);
      const updated={...latest,qualityReview:record,playbackReviews:[]};
      await atomic(join(this.evidenceDir(projectId,versionId),'latest.json'),updated);
      if(record.verdict==='ready_for_playback'&&record.recutId)
        await this.repairs.supersedeRecut(state,record);
      await this.observeShots(state,updated).catch(()=>{});
      return record;
    });
  }

  async qualityPlaybackWindow({projectId,revision,versionId,run,window}){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const evidence=await this.readEvidence(projectId,versionId);
    const quality=evidence?.qualityReview;
    const range=Number.isInteger(window)?quality?.windows?.[window]:null;
    // A viewer may flag several segments in one sitting. A machine rejection
    // without a playback decision is never a new manual review session.
    const flagged=quality?.verdict==='revise'&&evidence.playbackReviews?.some(
      row=>row.evidenceRun===run&&row.verdict==='revise');
    if(quality?.policy!==qualityPolicy||quality.capturePolicy!==capturePolicy||quality.directionId!==state.direction?.id||
        quality.shotPlanId!==(state.shotPlan?.goals?state.shotPlan.id:undefined)||quality.evidenceRun!==run||
        (quality.verdict!=='needs_playback'&&!flagged)||!range)throw new Invalid('审看片段或取证版本已经变化。',409);
    const binding={projectId,versionId,run,window,review:hash([quality.recordedAt,range])};
    return {evidence,quality,range,binding};
  }

  async openQualityPlayback(input,signal){
    const {projectId,versionId,from,to}=input;
    const {range,binding}=await this.qualityPlaybackWindow(input);
    if(range.from!==from||range.to!==to)throw new Invalid('请按当前音画审查指定的区间播放。',409);
    const clip=await this.renderReviewClip(projectId,versionId,from,to,signal);
    if((await this.qualityPlaybackWindow(input)).binding.review!==binding.review)
      throw new Invalid('审片要求已更新，请重新打开当前区间。',409);
    const normalSpeed=needsNormalPlayback(range);
    return {...clip,normalSpeed,viewerMode:range.viewerMode,playbackToken:this.playbackReceipts.issue(binding,clip,normalSpeed)};
  }

  recordQualityPlayback(input){
    const {projectId,versionId,run,window,verdict,note,playback}=input;
    return this.ownWrite(projectId,async()=>{
      const {quality,evidence,range,binding}=await this.qualityPlaybackWindow(input);
      if(!['pass','revise'].includes(verdict))throw new Invalid('请选择保留或调整。');
      if(note!==undefined&&(typeof note!=='string'||note.length>600))throw new Invalid('片段评论最多 600 字。');
      const played=this.playbackReceipts.check(playback?.token,binding,playback,range.viewerMode);
      if(passedPlaybackReview(evidence,window)||evidence.playbackReviews?.some(
          row=>row.window===window&&row.evidenceRun===run&&row.verdict==='revise'))
        throw new Invalid('这段已有选择，请刷新后查看。',409);
      const receipt={window,evidenceRun:run,verdict,note:note?.trim()??'',reviewedAt:Date.now(),played};
      const reason=receipt.note||'已标记这段需要调整';
      const playbackReviews=[...(evidence.playbackReviews??[]).filter(item=>item.window!==window),receipt];
      const taste=range.tasteId?quality.taste?.map(item=>item.id===range.tasteId?{...item,
        verdict:verdict==='pass'?'keep':'edit',...(receipt.note&&{observation:receipt.note})}:item):undefined;
      const decided=taste?{...quality,taste}:quality;
      const qualityReview=verdict==='revise'?{...decided,verdict,reason,issues:[{
        ...range,at:range.at??(range.from+range.to)/2,
        dimension:range.viewerMode==='sound'?'sound':range.focusHandoff?'transition':'composition',action:'revise',observation:reason,
      },...(quality.issues??[]).filter(item=>item.action==='revise')]}:decided;
      await atomic(join(this.evidenceDir(projectId,versionId),'latest.json'),{...evidence,qualityReview,playbackReviews});
      if(qualityReview.recutId&&qualityReview.verdict==='needs_playback'&&verdict==='pass'&&!unresolvedPlayback({qualityReview,playbackReviews}))
        await this.repairs.supersedeRecut(await this.state(projectId),qualityReview);
      this.playbackReceipts.complete(playback.token);
      if(quality.shotPlanId)await this.state(projectId)
        .then(state=>this.observeShots(state,{...evidence,qualityReview,playbackReviews})).catch(()=>{});
      return receipt;
    });
  }

  recordArtReview({projectId,revision,versionId,run,verdict,scope,note,at}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const evidence=await this.readEvidence(projectId,versionId);
      if(!evidence||evidence.run!==run)throw new Invalid('取证已经更新，请打开当前版本重新审看。',409);
      if(!['pass','revise'].includes(verdict)||!['frames','playback'].includes(scope)||
         typeof note!=='string'||!note.trim()||note.length>600||
         at!==undefined&&(!Number.isFinite(at)||at<0||at>=evidence.duration)){
        throw new Invalid('请选择审看范围，并填写一条具体的画面或节奏反馈。');
      }
      const artReview={verdict,scope,note:note.trim(),at,evidenceRun:run,reviewedAt:Date.now()};
      const directory=this.evidenceDir(projectId,versionId);
      await atomic(join(directory,'art-'+randomUUID()+'.json'),artReview);
      await atomic(join(directory,'latest.json'),{...evidence,artReview});
      await this.observeShots(state,{...evidence,artReview}).catch(()=>{});
      if(verdict==='revise'){
        await atomic(join(this.project(projectId),'head.json'),{...state,artReturn:{...artReview,versionId}});
      }else if(state.artReturn&&state.artReturn.versionId!==versionId&&scope==='playback'){
        const artExperience={from:state.artReturn.versionId,to:versionId,at:state.artReturn.at,
          problem:state.artReturn.note,adopted:artReview.note};
        const {artReturn:_closed,...current}=state;
        await atomic(join(this.project(projectId),'head.json'),{...current,artExperience});
      }else if(state.artReturn?.versionId===versionId){
        const {artReturn:_dismissed,...current}=state;
        await atomic(join(this.project(projectId),'head.json'),current);
      }
      return artReview;
    });
  }

  async list(){
    const ids=(await libraryEntries(this.root)).map(entry=>entry.name);
    const projects=[];
    // Limit simultaneous file reads when opening a large library.
    let cursor=0;
    const load=async()=>{
      while(cursor<ids.length){
        const index=cursor++,id=ids[index];
        let state;
        try{
          state=await this.state(id);
          projects[index]=await this.#libraryItem(id,state);
        }catch(error){
          if(error.status===404)continue; // Concurrent creation or deletion.
          if(!(error instanceof SyntaxError||error instanceof Invalid||error instanceof TypeError||
            ['ENOENT','ENOTDIR','EISDIR','EACCES','EPERM','EIO'].includes(error.code)))throw error;
          // One broken manifest should not hide other projects. Only expose
          // a saved movie when its owner and version can still be identified.
          const jobs=state?await exportRecords(this.project(id)).catch(()=>[]):[];
          const movie=jobs.find(job=>isMovie(job)&&job.versionId===state.versionId);
          const preview=!movie&&jobs.find(job=>isPreview(job)&&job.versionId===state.versionId);
          projects[index]={projectId:id,title:state?.title??'未能读取的作品 '+id.slice(0,8),
            updated:state?.updated??0,unavailable:true,status:'blocked',statusLabel:'暂时无法打开',
            ...(movie&&{deliveryId:movie.id,edition:movie.edition}),...(preview&&{previewFileId:preview.id,edition:preview.edition})};
        }
      }
    };
    await Promise.all(Array.from({length:Math.min(8,ids.length)},load));
    return projects.filter(Boolean).sort((a,b)=>(b.updated??0)-(a.updated??0));
  }

  async #libraryItem(id,state){
    const root=this.version(id,state.versionId);
    const [raw,evidence,ordered]=await Promise.all([
      optionalJson(join(root,'composition.json')),
      this.readEvidence(id,state.versionId),
      exportRecords(this.project(id)),
    ]);
    if(!raw||typeof raw!=='object'||!Number.isFinite(raw.fps)||!Number.isFinite(raw.duration))
      throw new Invalid('作品内容不完整。',409);
    // Match the player even when a different version was exported more recently.
    const delivery=ordered.find(job=>isMovie(job)&&job.versionId===state.versionId);
    const previewFile=!delivery&&ordered.find(job=>isPreview(job)&&job.versionId===state.versionId);
    const active=this.renders.get(id)?.job??ordered.find(activeExportJob);
    const live=active?.versionId===state.versionId&&!isPlate(active)?active:null;
    const previous=ordered.find(job=>isMovie(job)&&job.versionId!==state.versionId);
    const recent=ordered.find(job=>job.versionId===state.versionId&&!isPlate(job));
    const failed=!delivery&&!live&&recent&&(recent.state==='failed'||recent.state==='running'&&!activeExportJob(recent));
    const working=[...(this.productionActivities.get(id)?.values()??[])].findLast(a=>a.versionId===state.versionId);
    const direction=state.direction;
    const choose=direction?.alternatives&&!direction.selection&&direction.comparison?.decision?.verdict==='needs_playback';
    const playback=unresolvedPlayback(evidence)||direction?.prototype?.verdict==='needs_playback'&&
      direction.prototype.versionId===state.versionId;
    const blocked=evidence?.artReview?.verdict==='revise'||evidence?.qualityReview?.verdict==='revise'||
      evidence?.verify?.verdict==='fail';
    const status=delivery?'passed':live?.state==='running'||working?'running':failed||blocked?'blocked':
      choose||playback||evidence?'review':'editing';
    const statusLabel=status==='running'?(live?'正在导出':'制作中'):status==='passed'?'可下载':failed?'导出未完成':blocked?'待修改':
      choose?'选择画面':playback?'可回看片段':evidence?'可预览':'可编辑';
    const format=raw&&Number.isInteger(raw.width)&&Number.isInteger(raw.height)?inferCanvasFormat(raw.width,raw.height):null;
    const thumbSample=coverSample(evidence,state,raw);
    return {
      projectId:state.projectId,versionId:state.versionId,title:state.title,summary:state.summary,updated:state.updated??0,
      ...(await hasModelAnimation(root,raw)&&{is3D:true}),
      ...(raw?.creative&&{creative:creativeView(raw)}),
      ...(raw?.scenes?.length&&{cover:{title:raw.scenes[0].title,brand:raw.brand?.name,accent:raw.brand?.palette?.accent??raw.brand?.accent,
        style:raw.brand?.style,count:raw.scenes.length}}),
      status,statusLabel,
      ...(raw&&{duration:raw.duration,fps:raw.fps,width:raw.width,height:raw.height,...format}),
      ...(raw?.template?.name&&{templateName:raw.template.name}),
      ...(status==='review'&&(choose||playback)&&{needsInput:true}),
      hasDelivery:ordered.some(isMovie),
      ...(previous&&{previousDeliveryId:previous.id,previousEdition:previous.edition}),
      ...(live?.progress?.total>0&&{progress:live.progress}),
      ...(delivery&&{deliveryId:delivery.id,edition:delivery.edition}),
      ...(previewFile&&{previewFileId:previewFile.id,edition:previewFile.edition}),
      ...(thumbSample&&{thumbnail:{versionId:state.versionId,image:thumbSample.image,time:thumbSample.time}}),
      versionCount:(Array.isArray(state.history)?state.history.length:0)+1,
    };
  }

  #checkLibraryChange(state,expected){
    if((expected.versionId!==undefined&&state.versionId!==expected.versionId)||
       (expected.expectedTitle!==undefined&&state.title!==expected.expectedTitle))
      throw new Invalid('作品已在其他窗口更新，请刷新后再操作。',409);
  }

  renameProject({projectId,title,...expected}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.#checkLibraryChange(state,expected);
      const clean=typeof title==='string'?title.trim():'';
      if(!clean||clean.length>100)throw new Invalid('片名须在 1–100 个字符内。');
      if(clean===state.title)return {projectId,title:state.title,revision:state.revision,versionId:state.versionId};
      const next={...state,title:clean,titlePinned:true,updated:Date.now()};
      await atomic(join(this.project(projectId),'head.json'),next);
      return {projectId,title:clean,revision:next.revision,versionId:next.versionId};
    });
  }

  duplicateProject({projectId,title,...expected}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.#checkLibraryChange(state,expected);
      const fallback=state.title.slice(0,92)+' · 副本';
      const [copy]=await copyCuts(this,state,[{title:typeof title==='string'&&title.trim()?title.trim():fallback}]);
      return copy;
    });
  }

  deleteProject({projectId,...expected}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.#checkLibraryChange(state,expected);
      const running=this.renders.get(projectId);
      const external=(await exportRecords(this.project(projectId))).find(job=>job.id!==running?.job.id&&activeExportJob(job));
      if(external)throw new Invalid('另一个入口正在导出此工程，请在任务结束后再删除。',409);
      if(running){running.controller.abort();await running.pending.catch(()=>{});}
      for(const [key,clip] of this.reviewRenders.entries()){
        if(key.startsWith(projectId+':')){clip.controller.abort();await clip.pending.catch(()=>{});}
      }
      this.previews.get(projectId)?.close();this.previews.delete(projectId);
      const rp=this.repairPreviews.get(projectId);
      if(rp){for(const server of rp.servers)server.close();this.repairPreviews.delete(projectId);}
      await rm(this.project(projectId),{recursive:true,force:true});
      return {projectId,deleted:true};
    });
  }

  restoreVersion({projectId,revision,versionId,targetVersionId}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      if(!isId(targetVersionId)||targetVersionId===versionId)throw new Invalid('请选择一个历史版本进行恢复。');
      const targetRoot=this.version(projectId,targetVersionId);
      if(!await stat(join(targetRoot,'composition.json')).then(f=>f.isFile(),()=>false))
        throw new Invalid('该历史版本文件已清理或不可用。',404);
      const label=(state.history??[]).find(item=>item.versionId===targetVersionId)?.summary;
      const inventory=await restoredInventory(this.project(projectId),targetRoot,targetVersionId,state.assets);
      const {creative}=await json(join(targetRoot,'composition.json'));
      if(creative?.kind==='poster')Object.assign(inventory,{title:creative.title,requirements:creative.brief||creative.title});
      const next=await this.commit(state,label?`恢复版本：${label}`:'恢复历史版本',async()=>{
        return {changes:[['restore',targetVersionId]],...inventory};
      },{baseVersionId:targetVersionId});
      return {projectId,revision:next.revision,versionId:next.versionId,restoredFrom:targetVersionId};
    });
  }

  reformat({projectId,revision,versionId,aspectRatio,resolution,fps}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      if(aspectRatio!==undefined&&!['16:9','4:5','9:16'].includes(aspectRatio))throw new Invalid('画幅仅支持 16:9、4:5 或 9:16。');
      if(resolution!==undefined&&!['720p','1080p'].includes(resolution))throw new Invalid('分辨率仅支持 720p 或 1080p。');
      if(fps!==undefined&&(!Number.isInteger(fps)||fps<12||fps>60))throw new Invalid('帧率须为 12–60 的整数。');
      const currentRaw=await json(join(this.version(projectId,versionId),'composition.json'));
      if(currentRaw.creative?.kind==='poster')throw new Invalid('请在海报编辑器中调整画幅。');
      const currentFmt=inferCanvasFormat(currentRaw.width,currentRaw.height);
      const nextAspect=aspectRatio??currentFmt.aspectRatio;
      const nextRes=resolution??currentFmt.resolution;
      const nextFps=fps??currentRaw.fps;
      const {width,height}=canvasDimensions(nextAspect,nextRes);
      if(width===currentRaw.width&&height===currentRaw.height&&nextFps===currentRaw.fps){
        return {projectId,revision:state.revision,versionId:state.versionId,width,height,fps:nextFps,
          duration:currentRaw.duration,aspectRatio:nextAspect,resolution:nextRes,unchanged:true};
      }
      const next=await this.commit(state,`调整规格 ${nextAspect} · ${nextRes} · ${nextFps}fps`,async dir=>{
        const file=join(dir,'composition.json');
        const raw=await json(file);
        const oldFps=raw.fps;
        const assets=[...state.assets];
        // Preserve the authoring coordinates across repeated changes of output size.
        // Structured scenes lay out from the target dimensions on every render.
        if(!raw.scenes&&(raw.width!==width||raw.height!==height)){
          const stage=storyViewport(await readFile(join(dir,'index.html'),'utf8'));
          raw.sourceViewport=stage??raw.sourceViewport??{width:raw.width,height:raw.height};
          if(raw.sourceViewport.width===width&&raw.sourceViewport.height===height)delete raw.sourceViewport;
        }
        raw.width=width;raw.height=height;raw.fps=nextFps;
        if(oldFps!==nextFps){
          const film=await readTimeline(dir);
          if(Array.isArray(raw.scenes)){
            const plan=film.scenePlan;
            for(const scene of plan.scenes){
              if(!scene.voice)continue;
              const index=assets.findIndex(a=>a.path===scene.voice);
              const asset=assets[index];
              if(asset?.sceneSpeech&&!asset.sceneSpeechFps&&
                 fitsSceneSpeech(asset,sceneSpeech(scene,plan.language,plan.voice),oldFps))
                assets[index]={...asset,sceneSpeechFps:oldFps};
            }
            const clock=subtitleClock(plan.scenes,oldFps,nextFps,{keepTail:film.audio.length>0});
            raw.scenes=raw.scenes.map((scene,i)=>scaleSceneFps(scene,oldFps,nextFps,plan.scenes[i].startFrame,clock[i]));
            raw.duration=raw.scenes.reduce((sum,s)=>sum+s.frames,0)/nextFps;
          }else{
            raw.duration=Math.max(1,Math.round(raw.duration*nextFps))/nextFps;
          }
          await retimeSound(raw,film,dir);
          reframeSections(raw,film);
        }
        if(raw.creative)raw.creative.aspectRatio=nextAspect;
        if(raw.director)raw.director.aspectRatio=nextAspect;
        await refreshScore({dir,raw,previous:currentRaw,assets});
        const content=JSON.stringify(raw,null,2)+'\n';
        await writeFile(file,content);
        return {changes:[['composition.json',hash(content)]],assets};
      });
      const updatedRaw=await json(join(this.version(projectId,next.versionId),'composition.json'));
      return {projectId,revision:next.revision,versionId:next.versionId,width:updatedRaw.width,height:updatedRaw.height,
        fps:updatedRaw.fps,duration:updatedRaw.duration,aspectRatio:nextAspect,resolution:nextRes};
    });
  }

  async storageSummary(projectId){
    const state=await this.state(projectId);
    const base=this.project(projectId);
    const [versions,exports,evidence,packages,images,repair]=await Promise.all([
      dirStats(join(base,'versions')),
      dirStats(join(base,'exports')),
      dirStats(join(base,'evidence')),
      dirStats(join(base,'packages')),
      dirStats(join(base,'images')),
      this.repairs.status(projectId),
    ]);
    const {versions:protectedVersions,keepExports,exportEntries}=await this.#protectedFiles(projectId,state,repair);
    const allVersions=(await readdir(join(base,'versions')).catch(()=>[])).filter(isId);
    const prunableVersions=allVersions.filter(v=>!protectedVersions.has(v));
    let reclaimableBytes=packages.bytes;
    for(const v of prunableVersions){
      reclaimableBytes+=(await dirStats(join(base,'versions',v))).bytes;
      reclaimableBytes+=(await dirStats(join(base,'evidence',v))).bytes;
    }
    const prunableExports=exportEntries.filter(id=>!keepExports.has(id));
    for(const id of prunableExports)reclaimableBytes+=(await dirStats(join(base,'exports',id))).bytes;
    const imgEntries=(await readdir(join(base,'images')).catch(()=>[])).filter(isId);
    const imgStats=await Promise.all(imgEntries.map(async id=>({id,mtime:(await stat(join(base,'images',id)).catch(()=>null))?.mtimeMs??0})));
    const keepImages=new Set(imgStats.sort((a,b)=>b.mtime-a.mtime).slice(0,4).map(e=>e.id));
    const prunableImages=imgEntries.filter(id=>!keepImages.has(id));
    for(const id of prunableImages)reclaimableBytes+=(await dirStats(join(base,'images',id))).bytes;
    const totalBytes=versions.bytes+exports.bytes+evidence.bytes+packages.bytes+images.bytes;
    return {projectId,totalBytes,reclaimableBytes,versionCount:allVersions.length,prunableVersionCount:prunableVersions.length,
      prunableExportCount:prunableExports.length,prunableImageCount:prunableImages.length,
      breakdown:{versions:versions.bytes,exports:exports.bytes,evidence:evidence.bytes,packages:packages.bytes,images:images.bytes}};
  }

  async #protectedFiles(projectId,state,repair){
    const keep=new Set([state.versionId]);
    if(repair?.active?.baseline?.versionId)keep.add(repair.active.baseline.versionId);
    for(const attempt of repair?.active?.attempts??[])if(attempt?.versionId)keep.add(attempt.versionId);
    for(const trial of Object.values(state.direction?.trials??{}))if(trial?.versionId)keep.add(trial.versionId);
    const project=this.project(projectId);
    const exportEntries=await exportIds(project);
    const jobs=await exportRecords(project,exportEntries);
    const retained=retainedExports(jobs,state.versionId);
    const running=this.renders.get(projectId)?.job;
    if(running?.id)retained.add(running.id);
    for(const job of jobs.filter(job=>retained.has(job.id))){
      if(job.versionId)keep.add(job.versionId);
    }
    return {versions:keep,keepExports:retained,exportEntries};
  }

  pruneProject(projectId,{cacheOnly=false,...expected}={}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.#checkLibraryChange(state,expected);
      const base=this.project(projectId);
      if(this.renders.has(projectId)||(await exportRecords(base)).some(activeExportJob))
        throw new Invalid('正在导出。请等导出完成后再清理，以免丢失渲染进度。',409);
      if(cacheOnly){
        // The studio promises cache cleanup. Preserve source history,
        // render checkpoints, images and every user-visible download.
        const directory=join(base,'packages');
        let removedPackages=0,reclaimedBytes=0;
        for(const file of await dirEntries(directory)){
          if(!file.isFile()||!/^([0-9a-f-]{36})(-[2345]\.zip(?:\.json)?|-(poster-at-\d+\.jpg|gif\.gif|webp(?:-2)?\.(?:webp|apng)|audio\.m4a))$/.test(file.name))continue;
          const path=join(directory,file.name);
          const bytes=(await stat(path)).size;
          await rm(path,{force:true});
          if(!file.name.endsWith('.json'))removedPackages++;
          reclaimedBytes+=bytes;
        }
        return {projectId,reclaimedBytes,removedPackages,removedVersions:0,removedExports:0,removedImages:0};
      }
      const repair=await this.repairs.status(projectId);
      const before=await this.storageSummary(projectId);
      const {versions:keepVersions,keepExports,exportEntries}=await this.#protectedFiles(projectId,state,repair);
      let removedVersions=0,removedExports=0,removedPackages=0;
      const versionEntries=(await readdir(join(base,'versions')).catch(()=>[])).filter(isId);
      for(const v of versionEntries){
        if(keepVersions.has(v))continue;
        await rm(join(base,'versions',v),{recursive:true,force:true});
        await rm(join(base,'evidence',v),{recursive:true,force:true});
        await rm(inventoryFile(base,v),{force:true});
        removedVersions++;
      }
      for(const id of exportEntries){
        if(keepExports.has(id))continue;
        await rm(join(base,'exports',id),{recursive:true,force:true});
        removedExports++;
      }
      const pkgEntries=await readdir(join(base,'packages')).catch(()=>[]);
      for(const file of pkgEntries){
        await rm(join(base,'packages',file),{recursive:true,force:true});
        removedPackages++;
      }
      let removedImages=0;
      const imgEntries=(await readdir(join(base,'images')).catch(()=>[])).filter(isId);
      const imgStats=await Promise.all(imgEntries.map(async id=>({id,mtime:(await stat(join(base,'images',id)).catch(()=>null))?.mtimeMs??0})));
      const keepImages=new Set(imgStats.sort((a,b)=>b.mtime-a.mtime).slice(0,4).map(e=>e.id));
      for(const id of imgEntries){
        if(keepImages.has(id))continue;
        await rm(join(base,'images',id),{recursive:true,force:true});
        removedImages++;
      }
      if(Array.isArray(state.history)){
        const keptHistory=state.history.filter(item=>keepVersions.has(item.versionId));
        if(keptHistory.length!==state.history.length){
          await atomic(join(base,'head.json'),{...state,history:keptHistory});
        }
      }
      const after=await this.storageSummary(projectId);
      return {projectId,reclaimedBytes:Math.max(0,before.totalBytes-after.totalBytes),
        removedVersions,removedExports,removedPackages,removedImages,summary:after};
    });
  }

  async preview({projectId,revision,versionId,from,to}){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const root=this.version(projectId,versionId);
    const timeline=await readTimeline(root);
    const bounded=from!==undefined||to!==undefined;
    if(bounded&&(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to>timeline.duration||to-from<1/timeline.fps))
      throw new Invalid('粗剪预览区间必须位于片内并覆盖至少一帧。');
    const query=bounded?'?'+new URLSearchParams({in:String(from),out:String(to)}):'';
    if(this.closing)throw new Invalid('工作台正在关闭。',503);
    const existing=this.previews.get(projectId);
    if(existing?.versionId===versionId)return {projectId,revision,versionId,editorUrl:existing.url+query};
    // Multiple tabs can request different ranges while the same preview
    // document is being built. Share its listener, not the range parameters.
    const key=projectId+':'+versionId;
    let pending=this.previewStarts.get(key);
    if(!pending){
      pending=(async()=>{
        const preview=await serveComposition(root,{timeline,preview:true,ffmpeg:this.ffmpeg});
        try{
          this.same(await this.state(projectId),revision,versionId);
          if(this.closing)throw new Invalid('工作台正在关闭。',503);
          this.previews.get(projectId)?.close();
          this.previews.set(projectId,{...preview,versionId});
          return preview.url;
        }catch(error){preview.close();throw error;}
      })().finally(()=>this.previewStarts.delete(key));
      this.previewStarts.set(key,pending);
    }
    return {projectId,revision,versionId,editorUrl:(await pending)+query};
  }

  async previewFrameHtml({ projectId, versionId, proxy = false }) {
    await this.state(projectId);
    const root = this.version(projectId, versionId);
    const timeline = await readTimeline(root);
    const assetUrlFor = rel => {
      const clean = projectPath(String(rel ?? '').replace(/^\.\//, ''));
      const route = `/api/compositions/${projectId}/preview-asset/${versionId}/${clean}`;
      return proxy ? `/api/pixeloop/desktop?route=${encodeURIComponent(route)}` : route;
    };
    return buildPreviewDocument(root, { timeline, ffmpeg: this.ffmpeg, assetUrlFor });
  }

  previewAssetInfo(projectId, versionId, relPath) {
    const clean = projectPath(relPath);
    const ext = extname(clean).toLowerCase();
    const mimeMap = {
      '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.mjs':'text/javascript; charset=utf-8',
      '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.json':'application/json; charset=utf-8',
      '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.gif':'image/gif',
      '.mp4':'video/mp4', '.webm':'video/webm', '.mov':'video/quicktime', '.wav':'audio/wav', '.mp3':'audio/mpeg',
      '.m4a':'audio/mp4', '.aac':'audio/aac', '.ogg':'audio/ogg', '.opus':'audio/opus', '.flac':'audio/flac',
      '.woff2':'font/woff2', '.woff':'font/woff', '.ttf':'font/ttf', '.otf':'font/otf', '.glb':'model/gltf-binary',
    };
    const mime = mimeMap[ext];
    if (!mime) throw new Invalid('不支持的预览资源类型。', 404);
    return { path: join(this.version(projectId, versionId), clean), mime };
  }

  async actionReviewSheet(evidence,phaseTimes,signal,{dense=false}={}){
    const {projectId,versionId,run}=evidence;
    const root=this.version(projectId,versionId),directory=this.evidenceDir(projectId,versionId);
    const measuredStage=!!evidence.stageMotion?.length;
    const subject=evidence.subjects?.find(p=>p.check==='action'&&!p.partner&&p.stage===1&&p.at===phaseTimes[1]);
    const allowCanvas=measuredStage||!!subject?.world;
    // Supply contact context without labelling the event or disclosing the
    // expected result to the blind viewer. The three observation slots stay fixed.
    const contactAt=subject&&!measuredStage?evidence.subjects.find(p=>p.check==='action'&&p.partner&&p.shotId===subject.shotId)?.at:undefined;
    const region=measuredStage?actionRegion(evidence.subjects??[],phaseTimes):null;
    if(dense&&!measuredStage)return null;
    const end=phaseTimes[2];
    const later=dense&&region?(evidence.subjects??[]).filter(s=>s.check==='action'&&s.at>end&&s.at<=end+3&&s.stage>0)
      .map(s=>s.at).sort((a,b)=>a-b):[];
    const following=[...new Set(later)].slice(0,2);
    const bridge=measuredStage&&phaseTimes.some((at,i)=>i>0&&at-phaseTimes[i-1]>=.65);
    const key=hash([dense?'blind-action-14':bridge?'blind-action-bridge-1':'blind-action-11',dense,capturePolicy,run,phaseTimes,allowCanvas,measuredStage,region,following,
      ...(contactAt!==undefined&&contactAt!==phaseTimes[1]?[contactAt]:[])]);
    const manifest=join(directory,'audience-'+key+'.json');
    const cached=await optionalJson(manifest);
    if(cached&&/^[a-f0-9]{64}$/.test(cached.digest)){
      const imagePath=join(directory,'audience-'+cached.digest+'.jpg');
      if(await shaFile(imagePath).catch(()=>null)===cached.digest)return {...cached,imagePath};
    }
    await mkdir(directory,{recursive:true});
    const work=await mkdtemp(join(directory,'blind-'));
    try{
      const film=await readTimeline(root);
      const result=await captureAudienceAction({root,film,chromium:this.chromium,phaseTimes,contactAt,signal,allowCanvas,measuredStage,dense,
        saveImage:async(bytes,index)=>{const path=join(work,index+'.png');await writeFile(path,bytes);return path;}});
      if(!result)return null;
      const picture=join(work,'sheet.jpg');
      const indices=measuredStage?phaseTimes.map(t=>result.frames.findIndex(at=>Math.round(t*film.fps)===Math.round(at*film.fps))):result.frames.map((_,i)=>i);
      if(indices.includes(-1))return null;
      const options={output:picture,ffmpeg:this.ffmpeg,signal,region};
      const grid=(dense||bridge&&result.images.length>3)?await motionStrip({...options,images:result.images,anchors:indices,following,aspect:film.width/film.height,interleave:bridge&&dense}):
        await (measuredStage?stageSheet:evidenceSheet)({...options,images:indices.map(i=>result.images[i])});
      if(!grid)return null;
      const {shifts,areas,surface,cells,surround,...layout}=grid;
      const digest=await shaFile(picture);
      const receipt={frames:(cells??indices).map(i=>result.frames[i]),...layout,proof:{...result.proof,...(region&&{region}),
        ...(surround&&{surround}),...(dense&&{sampleTimes:result.frames,strip:digest}),...(surface&&{surface}),
        ...(shifts&&{shifts}),...(areas&&{areas})},digest};
      const imagePath=join(directory,'audience-'+receipt.digest+'.jpg');
      await rename(picture,imagePath);await atomic(manifest,receipt);
      return {...receipt,imagePath};
    }finally{await rm(work,{recursive:true,force:true});}
  }

  async focusReviewSheet({projectId,versionId},question,signal){
    const film=await readTimeline(this.version(projectId,versionId));
    const frames=t=>Math.round(t*film.fps);
    if(frames(question.to)-frames(question.from)>60||frames(question.at)-frames(question.from)<3||
      frames(question.to)-frames(question.at)<3)return;
    const clip=await this.renderReviewClip(projectId,versionId,question.from,question.to,signal);
    return handoffSheet({clip,question,ffmpeg:this.ffmpeg,signal});
  }

  async withCommentSheet(current,targets,signal,attach){
    const {projectId,versionId,revision,deliveries}=current;
    const movie=deliveries.find(d=>d.versionId===versionId);
    if(!movie||targets.length>12||!targets.length)return;
    const job=await this.exportJob(projectId,movie.id);
    if(job.state!=='completed'||job.versionId!==versionId||job.previewOnly)return;
    const path=join(exportDirectory(this.project(projectId)),movie.id,'film.mp4');
    const dir=await mkdtemp(join(this.project(projectId),'comments-'));
    try{
      const sheet=await commentSheet({path,indices:targets.map(t=>t.frame),output:join(dir,'notes.jpg'),ffmpeg:this.ffmpeg,signal});
      if(!sheet)return;
      this.same(await this.state(projectId),revision,versionId);
      const result=await attach(sheet.imagePath);
      if(result?.evidenceImage)return {...result,commentColumns:sheet.columns};
    }finally{await rm(dir,{recursive:true,force:true});}
  }

  async reviewSheet(evidence,signal,priority=[]){
    const {projectId,versionId,samples}=evidence;
    const spread=(rows,count)=>Array.from({length:count},(_,i)=>rows[Math.round(i*(rows.length-1)/(count-1))]);
    let points=samples;
    if(samples.length>9){
      const wanted=new Set(priority);
      const anchors=samples.slice(1,-1).filter(sample=>wanted.has(sample.time));
      const picked=new Set([samples[0],...(anchors.length>7?spread(anchors,7):anchors),samples.at(-1)]);
      const remaining=samples.filter(sample=>!picked.has(sample));
      const fill=9-picked.size;
      if(fill===1)picked.add(remaining[Math.floor(remaining.length/2)]);
      else if(fill>1)for(const sample of spread(remaining,fill))picked.add(sample);
      points=samples.filter(sample=>picked.has(sample));
    }
    if(!points.length)return null;
    const directory=this.evidenceDir(projectId,versionId);
    const manifest=join(directory,'sheet-'+hash(['candidate-sheet-v1',points.map(sample=>sample.image)])+'.json');
    const existing=await json(manifest).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(existing&&await stat(this.evidenceImage(projectId,versionId,existing.image)).then(file=>file.isFile(),()=>false))
      return {...existing,imagePath:this.evidenceImage(projectId,versionId,existing.image)};
    const image=randomUUID()+'-0.jpg';
    const imagePath=this.evidenceImage(projectId,versionId,image);
    const grid=await evidenceSheet({images:points.map(sample=>this.evidenceImage(projectId,versionId,sample.image)),
      output:imagePath,ffmpeg:this.ffmpeg,signal});
    const receipt={image,frames:points.map(sample=>sample.time),...grid};
    await atomic(manifest,receipt);
    return {...receipt,imagePath};
  }

  async reviewClip({projectId,revision,versionId,from,to},signal){
    this.same(await this.state(projectId),revision,versionId);
    const result=await this.renderReviewClip(projectId,versionId,from,to,signal);
    this.same(await this.state(projectId),revision,versionId);
    return result;
  }

  async recordRepairPlayback(input,{run,verdict,reason,played}){
    const {projectId,revision,versionId}=input;
    this.same(await this.state(projectId),revision,versionId);
    const {active}=await this.repairs.read(projectId);
    const last=active?.attempts.at(-1);
    if(active?.status!=='awaiting_verify'||last?.run!==run||last.versionId!==versionId||last.verify?.verdict!=='needs_playback')
      throw new Invalid('返工片段已经更新，请打开当前版本。',409);
    const tokens=[],playback=[];
    if(verdict==='pass'){
      for(const [window,target] of active.scope.targets.entries()){
        for(const [segment] of repairPlaybackSegments(active.scope,target).entries()){
          for(const side of ['before','after']){
            const proof=played?.[[window,segment,side].join('-')];
            const binding={projectId,versionId,run,window,segment,side};
            const receipt=this.playbackReceipts.check(proof?.token,binding,proof,repairViewerMode(target));
            playback.push({window,segment,side,...receipt});
            tokens.push(proof.token);
          }
        }
      }
    }
    const result=await this.repairs.verdict(input,{run,verdict,reason,reviewer:'desktop-playback',playback});
    for(const token of tokens)this.playbackReceipts.complete(token);
    return result;
  }

  async reviewRepairWindow({projectId,revision,versionId,repairRun,window,segment=0},signal){
    const validate=async()=>{
      this.same(await this.state(projectId),revision,versionId);
      const {active,history}=await this.repairs.read(projectId);
      const repair=active??history.at(-1);
      const attempt=repair?.attempts.at(-1);
      if(!attempt||attempt.run!==repairRun||attempt.versionId!==versionId||
        !Number.isInteger(window)||!repair.scope.targets[window])
        throw new Invalid('返工片段已经更新，请重新打开当前版本。',409);
      return repair;
    };
    const repair=await validate();
    const range=repairPlaybackSegments(repair.scope,repair.scope.targets[window])[segment];
    if(!Number.isInteger(segment)||!range)throw new Invalid('请选择当前返工区间中的片段。');
    const clips=await Promise.all([repair.baseline.versionId,versionId].map(id=>
      this.renderReviewClip(projectId,id,range.from,range.to,signal)));
    await validate();
    const target=repair.scope.targets[window],normalSpeed=Boolean(target.viewerMode);
    const opened=(clip,side)=>({...clip,normalSpeed,playbackToken:this.playbackReceipts.issue({projectId,versionId,run:repairRun,window,segment,side},clip,normalSpeed)});
    return {...range,viewerMode:repairViewerMode(target),before:opened(clips[0],'before'),after:opened(clips[1],'after')};
  }

  async reviewPrototypeClip({projectId,revision,versionId,candidateId,from,to},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const direction=state.direction;
    const trial=direction?.trials?.[candidateId];
    if(!trial||trial.id!==candidateId||!direction.alternatives?.some(item=>item.id===candidateId)||
      from<direction.from||to>direction.to)throw new Invalid('请指定已取证的试拍候选及其片内审看范围。',409);
    const result=await this.renderReviewClip(projectId,trial.versionId,from,to,signal);
    const current=await this.state(projectId);
    this.same(current,revision,versionId);
    if(current.direction?.id!==direction.id||current.direction.trials?.[candidateId]?.evidenceRun!==trial.evidenceRun)
      throw new Invalid('试拍已更新，请打开当前候选。',409);
    return {...result,candidateId};
  }

  async pendingPrototype(state,reviewKey){
    const {direction,versionId}=state;
    if(!direction||typeof reviewKey!=='string')throw new Invalid('请打开当前待审的试拍。',409);
    if(direction.alternatives&&!direction.selection){
      const trials=await this.prototypeTrials(state);
      if(direction.comparison?.key===reviewKey&&this.prototypeComparison(direction,trials)?.verdict==='needs_playback')
        return {trials,receipts:direction.comparison.played??{}};
    }else if(direction.prototype?.versionId===versionId&&direction.prototype.evidenceRun===reviewKey&&
        direction.prototype.verdict==='needs_playback')
      return {receipt:direction.prototype.played};
    throw new Invalid('试拍或审查结果已更新，请打开当前版本。',409);
  }

  async openPrototypePlayback(input,signal){
    const {projectId,revision,versionId,reviewKey,candidateId,from,to}=input;
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const pending=await this.pendingPrototype(state,reviewKey);
    const trial=pending.trials?.find(item=>item.id===candidateId);
    if((pending.trials?!trial:candidateId!==undefined)||from!==state.direction.from||to!==state.direction.to)
      throw new Invalid('请完整播放当前审查指定的试拍与时间区间。',409);
    const {normalSpeed,viewerMode}=this.prototypeViewing(pending,state.direction,trial,input.viewerMode);
    const source=trial?.versionId??versionId;
    const clip=await this.renderReviewClip(projectId,source,from,to,signal);
    const current=await this.state(projectId);
    this.same(current,revision,versionId);
    await this.pendingPrototype(current,reviewKey);
    const token=this.playbackReceipts.issue({projectId,versionId,reviewKey,candidateId,viewerMode},clip,normalSpeed);
    return {...clip,normalSpeed,viewerMode,playbackToken:token};
  }

  prototypeViewing(pending,direction,trial,requested){
    const normalSpeed=Boolean(pending.trials?direction.comparison.decision.normalSpeed:direction.prototype.normalSpeed);
    if(!normalSpeed)return {normalSpeed};
    const modes=trial?.requiredPlaybackModes??direction.prototype?.requiredPlaybackModes??[];
    const viewerMode=requested??(modes.length===1?modes[0]:undefined);
    if(modes.length&&!modes.includes(viewerMode))throw new Invalid('请选择当前试拍要求的播放方式，分别完成每种模式的原速审查。',409);
    return {normalSpeed,viewerMode};
  }

  recordPrototypePlayed({projectId,revision,versionId,reviewKey,candidateId,token,ended,position,duration,ranges,normalSpeed,viewerMode}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const pending=await this.pendingPrototype(state,reviewKey);
      const required=this.prototypeViewing(pending,state.direction,pending.trials?.find(t=>t.id===candidateId),viewerMode);
      const observation=this.playbackReceipts.check(token,{projectId,versionId,reviewKey,candidateId,viewerMode:required.viewerMode},
        {ended,position,duration,ranges,normalSpeed,viewerMode},required.viewerMode);
      const receipt={...observation,reviewKey,projectVersion:versionId,...(candidateId!==undefined&&{candidateId})};
      const previous=pending.trials?pending.receipts[candidateId]:pending.receipt;
      const played=required.viewerMode?{...receipt,byMode:{...(previous?.reviewKey===reviewKey&&previous?.projectVersion===versionId?previous.byMode:{}),[required.viewerMode]:receipt}}:receipt;
      const direction={...state.direction};
      if(pending.trials)direction.comparison={...direction.comparison,played:{...pending.receipts,[candidateId]:played}};
      else direction.prototype={...direction.prototype,played};
      await atomic(join(this.project(projectId),'head.json'),{...state,direction});
      this.playbackReceipts.complete(token);
      return receipt;
    });
  }

  decidePrototypePlayback({projectId,revision,versionId,reviewKey,verdict,winner,note}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const pending=await this.pendingPrototype(state,reviewKey);
      if(typeof note!=='string'||!note.trim()||note.length>600)throw new Invalid('请写下一条实际看到的动作或画面差异。');
      const complete=(receipt,source,modes)=>receipt?.versionId===source&&receipt?.projectVersion===versionId&&receipt?.reviewKey===reviewKey&&
        (modes??[]).every(mode=>receipt.byMode?.[mode]?.normalSpeed===true&&receipt.byMode[mode].viewerMode===mode&&
          receipt.byMode[mode].reviewKey===reviewKey&&receipt.byMode[mode].versionId===source);
      const decision={verdict,reason:note.trim(),reviewer:'desktop-playback',reviewedAt:Date.now()};
      if(pending.trials){
        if(!['select','revise'].includes(verdict)||verdict==='select'&&!pending.trials.some(t=>t.id===winner))
          throw new Invalid('请选择实际观看过的候选，或退回这些拍法。');
        if(verdict==='select'&&state.direction.comparison.decision.blockedCandidates?.includes(winner))
          throw new Invalid('该拍法的动作或焦点交接已被独立审查退回。请另选候选，或修改后重新试拍。',409);
        if(pending.trials.some(t=>!complete(pending.receipts[t.id],t.versionId,t.requiredPlaybackModes)))throw new Invalid('请完整播放全部候选后再作比较。',409);
        return this.applyPrototypeDecision(state,pending.trials,{...decision,...(verdict==='select'&&{winner}),
          playback:pending.receipts,independentReview:state.direction.comparison.decision});
      }
      if(!['proceed','revise'].includes(verdict)||winner!==undefined)throw new Invalid('请选择通过或退回。');
      if(!complete(pending.receipt,versionId,state.direction.prototype.requiredPlaybackModes))
        throw new Invalid('请先完整播放当前试拍。',409);
      const prototype={...state.direction.prototype,verdict,playback:{...decision,played:pending.receipt}};
      await atomic(join(this.project(projectId),'head.json'),{...state,direction:{...state.direction,prototype}});
      return prototype;
    });
  }

  async reviewAction({projectId,revision,versionId,cueId,repairRun},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    let prior=state.avChange?.fromVersionId;
    if(repairRun!==undefined){
      const {active,history}=await this.repairs.read(projectId);
      const repair=active??history.at(-1),tested=repair?.attempts.at(-1);
      if(!tested||tested.run!==repairRun||tested.versionId!==versionId)
        throw new Invalid('返工候选已更新，请重新打开审片。',409);
      prior=repair.baseline.versionId;
    }else if(state.avChange?.cueId!==cueId){
      throw new Invalid('请选择本次移动的声画事件。',409);
    }
    if(!prior)throw new Invalid('没有可对照的前一版本。',409);
    const key=hash([projectId,prior,versionId,cueId]);
    const cached=this.comparisons.get(key);
    if(cached)return cached;
    const films=await Promise.all([prior,versionId].map(id=>readTimeline(this.version(projectId,id))));
    const fps=films[0].fps;
    if(fps!==films[1].fps||films.some(film=>!Object.hasOwn(film.avCues,cueId)))
      throw new Invalid('两版须有同一帧率和同一命名事件，才能按动作对齐。');
    const anchors=films.map(film=>film.avCues[cueId].frame);
    const lead=Math.min(2*fps,...anchors);
    const tail=Math.min(3*fps,...films.map((film,i)=>Math.round(film.duration*fps)-anchors[i]));
    const [before,after]=await Promise.all([prior,versionId].map((id,i)=>
      this.renderReviewClip(projectId,id,(anchors[i]-lead)/fps,(anchors[i]+tail)/fps,signal)));
    const paired=await makeComparison({directory:this.evidenceDir(projectId,versionId),before,after,ffmpeg:this.ffmpeg,signal});
    this.same(await this.state(projectId),revision,versionId);
    const result={before,after,paired,cueId,fps,frames:lead+tail,anchor:lead,sourceFrames:anchors};
    this.comparisons.set(key,result);
    if(this.comparisons.size>32)this.comparisons.delete(this.comparisons.keys().next().value);
    return result;
  }

  async findReferenceCuts({projectId,revision,versionId,asset,from,seconds},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const source=state.assets.find(item=>item.path===asset);
    if(!source||!/\.(mp4|mov|webm)$/i.test(source.path))throw new Invalid('请先把参考视频导入当前工程。');
    const result=await scanReferenceCuts({path:join(this.version(projectId,versionId),source.path),from,seconds,
      ffmpeg:this.ffmpeg,signal});
    this.same(await this.state(projectId),revision,versionId);
    return {asset:source.path,...result};
  }

  async inspectImage({projectId,revision,versionId,asset,region},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const source=state.assets.find(item=>item.path===asset&&staticImage(item.path));
    if(!source)throw new Invalid('请选择当前工程已登记的 PNG、JPEG 或 WebP 图片。');
    const directory=this.evidenceDir(projectId,versionId);
    await mkdir(directory,{recursive:true,mode:0o700});
    const manifest=join(directory,'source-image-'+hash([source.path,source.sha256,region??null])+'.json');
    return this.ownWrite(manifest,async()=>{
      this.same(await this.state(projectId),revision,versionId);
      const cached=await optionalJson(manifest);
      if(cached){
        const imagePath=this.evidenceImage(projectId,versionId,cached.image);
        if(await stat(imagePath).then(file=>file.isFile(),()=>false))return {...cached,imagePath};
      }
      const image=randomUUID()+'-0.jpg',imagePath=this.evidenceImage(projectId,versionId,image);
      try{
        const dimensions=await readStaticImage(join(this.version(projectId,versionId),asset),source.name,
          {python:this.python,output:imagePath,region,signal});
        this.same(await this.state(projectId),revision,versionId);
        const receipt={asset,name:source.name,image,...dimensions,...(region&&{region})};
        await atomic(manifest,receipt);
        return {...receipt,imagePath};
      }catch(error){await rm(imagePath,{force:true});throw error;}
    });
  }

  async inspectReference({projectId,revision,versionId,asset,from=0,seconds=30},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const source=state.assets.find(item=>item.path===asset);
    if(!source||!/\.(mp4|mov|webm)$/i.test(source.path))throw new Invalid('请先把参考视频导入当前工程。');
    if(!Number.isFinite(from)||from<0||!Number.isFinite(seconds)||seconds<1||seconds>60)
      throw new Invalid('请指定参考片内 1–60 秒的取证范围。');
    const directory=this.evidenceDir(projectId,versionId);
    await mkdir(directory,{recursive:true,mode:0o700});
    const key=hash(['reference-sheet-v2',source.sha256,from,seconds]);
    const manifest=join(directory,'reference-sheet-'+key+'.json');
    const existing=await json(manifest).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(existing&&await stat(this.evidenceImage(projectId,versionId,existing.image)).then(file=>file.isFile(),()=>false)){
      this.same(await this.state(projectId),revision,versionId);
      return {...existing,imagePath:this.evidenceImage(projectId,versionId,existing.image)};
    }
    const image=randomUUID()+'-0.jpg';
    const imagePath=this.evidenceImage(projectId,versionId,image);
    const result=await referenceSheet({path:join(this.version(projectId,versionId),source.path),output:imagePath,from,seconds,
      ffmpeg:this.ffmpeg,ffprobe:this.ffprobe,signal});
    this.same(await this.state(projectId),revision,versionId);
    const receipt={...result,asset:source.path,image};
    await atomic(manifest,receipt);
    return {...receipt,imagePath};
  }

  async reviewReference({projectId,revision,versionId,asset,referenceIn,cutIn,frames,beatId},signal){
    const root=this.version(projectId,versionId);
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const film=await readTimeline(root);
    if(beatId!==undefined){
      const plan=referencePlanView(await readReferencePlan(root),film,state.assets,state.shotPlan);
      const beat=plan?.beats.find(item=>item.id===beatId);
      if(!beat||beat.issue)throw new Invalid(beat?.issue??'找不到这个参考段落。');
      asset=plan.asset;
      ({referenceIn,cutIn,frames}=beat);
    }
    const source=state.assets.find(item=>item.path===asset);
    if(!source||!/\.(mp4|mov|webm)$/i.test(source.path))throw new Invalid('请先把参考视频导入当前工程。');
    const {fps}=film;
    if(!Number.isFinite(referenceIn)||referenceIn<0||!Number.isInteger(cutIn)||cutIn<0||
        !Number.isInteger(frames)||frames<2||frames>12*fps||cutIn+frames>Math.round(film.duration*fps))
      throw new Invalid('请填写参考片入点秒数、当前版起始帧，以及不超过 12 秒的对照片段。');
    const directory=this.evidenceDir(projectId,versionId);
    await mkdir(directory,{recursive:true,mode:0o700});
    const key=hash(['reference-v1',referenceIn,cutIn,frames,source.path,versionId]);
    const receiptPath=join(directory,'reference-'+key+'.json');
    const cached=await json(receiptPath).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
    if(cached?.filename&&await stat(this.reviewClipPath(projectId,versionId,cached.filename)).then(file=>file.isFile(),()=>false)){
      this.same(await this.state(projectId),revision,versionId);
      return {...cached,path:this.reviewClipPath(projectId,versionId,cached.filename)};
    }
    const scratch=await mkdtemp(join(directory,'reference-'));
    try {
      const before=await trimReference({path:join(root,source.path),output:join(scratch,'reference.mp4'),from:referenceIn,frames,fps,
        ffmpeg:this.ffmpeg,ffprobe:this.ffprobe,signal});
      const after=await this.renderReviewClip(projectId,versionId,cutIn/fps,(cutIn+frames)/fps,signal);
      const paired=await makeComparison({directory,before,after,ffmpeg:this.ffmpeg,signal});
      this.same(await this.state(projectId),revision,versionId);
      const receipt={asset:source.name,referenceIn,cutIn,frames,fps,filename:paired[1]};
      await atomic(receiptPath,receipt);
      return {...receipt,path:this.reviewClipPath(projectId,versionId,paired[1])};
    }finally{await rm(scratch,{recursive:true,force:true});}
  }

  async reviewAVChange({projectId,revision,versionId,window},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const change=state.avChange;
    const span=Number.isInteger(window)?change?.windows[window]:null;
    if(!span)throw new Invalid('请选择当前声画改动的一个待复验区间。');
    const {from,to}=span;
    const [before,after]=await Promise.all([
      this.renderReviewClip(projectId,change.fromVersionId,from,to,signal),
      this.renderReviewClip(projectId,versionId,from,to,signal),
    ]);
    this.same(await this.state(projectId),revision,versionId);
    return {from,to,before,after};
  }

  async renderReviewClip(projectId,versionId,from,to,signal){
    const root=this.version(projectId,versionId);
    const film=await readTimeline(root);
    if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to>film.duration||to-from<1/film.fps-1e-8||to-from>12+1e-8)
      throw new Invalid('请指定片内不超过 12 秒的连续审看范围。');
    const first=Math.floor(from*film.fps+1e-8),end=Math.ceil(to*film.fps-1e-8);
    const directory=this.evidenceDir(projectId,versionId);
    await mkdir(directory,{recursive:true,mode:0o700});
    const filename=clipFilename(from,to,film.fps);
    const output=this.reviewClipPath(projectId,versionId,filename);
    const receiptPath=join(directory,filename+'.json');
    const key=hash([reviewClipPolicy,projectId,versionId,first,end,this.chromium,this.ffmpeg,this.ffprobe]);
    signal?.throwIfAborted();
    let work=this.reviewRenders.get(output);
    if(!work){
      const controller=new AbortController();
      const pending=this.cachedReviewClip({root,output,receiptPath,key,first,end},controller.signal);
      work={controller,pending,users:0};
      this.reviewRenders.set(output,work);
      const forget=()=>{if(this.reviewRenders.get(output)===work)this.reviewRenders.delete(output);};
      void pending.then(forget,forget);
    }
    work.users++;
    let cancel;
    try{
      const checks=signal?await Promise.race([work.pending,new Promise((_,reject)=>{
        cancel=()=>reject(signal.reason);
        signal.addEventListener('abort',cancel,{once:true});
        if(signal.aborted)cancel();
      })]):await work.pending;
      return {projectId,versionId,path:output,filename,checks};
    }finally{
      if(cancel)signal.removeEventListener('abort',cancel);
      if(--work.users===0&&signal?.aborted){
        if(this.reviewRenders.get(output)===work)this.reviewRenders.delete(output);
        work.controller.abort(signal.reason);
      }
    }
  }

  async cachedReviewClip({root,output,receiptPath,key,first,end},signal){
    const receipt=await optionalJson(receiptPath).catch(error=>{if(error instanceof SyntaxError)return null;throw error;});
    if(receipt?.key===key&&receipt.checks?.decode===true&&receipt.checks.frames===end-first){
      const digest=await shaFile(output).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
      signal.throwIfAborted();
      if(digest===receipt.digest)return receipt.checks;
    }
    const temp=join(dirname(output),randomUUID()+'.mp4');
    try {
      const checks=await renderComposition({root,output:temp,chromium:this.chromium,ffmpeg:this.ffmpeg,
        ffprobe:this.ffprobe,audio:'optional',signal,reviewRange:{first,end}});
      const digest=await shaFile(temp);
      signal.throwIfAborted();
      await rename(temp,output);
      await atomic(receiptPath,{key,checks,digest});
      return checks;
    } finally {
      await rm(temp,{force:true});
    }
  }

  async repairPreview({projectId,revision,versionId}){
    return this.ownWrite(projectId,async()=>{
      this.same(await this.state(projectId),revision,versionId);
      const {active,history}=await this.repairs.read(projectId);
      const repair=active??history.at(-1);
      const tested=repair?.attempts.at(-1);
      if(tested?.versionId!==versionId)throw new Invalid('请先对当前候选取证，再打开改前改后片段。',409);
      let preview=this.repairPreviews.get(projectId);
      if(preview?.run!==tested.run){
        for(const server of preview?.servers??[])server.close();
        const servers=[],books=[];
        let actions=[];
        try{
          for(const id of [repair.baseline.versionId,versionId]){
            const root=this.version(projectId,id);
            const timeline=await readTimeline(root);
            books.push(timeline);
            servers.push(await serveComposition(root,{timeline,preview:true}));
          }
          if(books[0].fps===books[1].fps)actions=Object.values(books[1].avCues)
            .filter(cue=>Object.hasOwn(books[0].avCues,cue.id)).map(({id,label})=>({id,label:label??id}));
        }catch(error){for(const server of servers)server.close();throw error;}
        preview={run:tested.run,servers,actions};
        this.repairPreviews.set(projectId,preview);
      }
      const [before,after]=preview.servers;
      const fps=repair.scope.fps;
      const windows=repair.scope.targets.map(({start,end,criterion})=>{
        const from=Math.max(0,(start-1)/fps),to=Math.min(repair.scope.total,end+1)/fps;
        const query='?'+new URLSearchParams({in:String(from),out:String(to)});
        return {from,to,criterion,before:before.url+query,after:after.url+query,
          segments:repairPlaybackSegments(repair.scope,{start,end})};
      });
      return {run:tested.run,versionId,windows,actions:preview.actions};
    });
  }

  async exportPreflight({projectId,revision,versionId,audio,requireQuality=false},signal,readOnly=false){
      const current=await this.state(projectId);
      this.same(current,revision,versionId);
      const {active:repair}=await this.repairs.read(projectId);
      if(repair)throw new ReviewRequired('当前返工尚未通过独立复验。已导出的版本仍可播放。',409);
      const evidence=await this.readEvidence(projectId,versionId);
      try{assertRehearsed(current);}
      catch(error){
        if(error instanceof Invalid&&error.status===409)throw new ReviewRequired(error.message,409);
        throw error;
      }
      if(current.mode==='fast'&&!requireQuality){
        const timeline=await readTimeline(this.version(projectId,versionId));
        return {current,timeline,evidence,filmEvidence:null,requiresFacts:false};
      }
      const direction=current.direction;
      const shotPlanId=current.shotPlan?.goals?current.shotPlan.id:undefined;
      if (current.illustrated) {
        if (!shotPlanId) throw new ReviewRequired('请先完成影片分镜和独立审查。',409);
        const html = await readFile(join(this.version(projectId, versionId),'index.html'),'utf8');
        checkStageClock(html,current.shotPlan);
        if (html === starter) throw new Invalid('请先按已审分镜制作画面。',409);
      }
      if(current.shotPlan?.prototypeRisk&&direction?.risk?.shotPlanId!==shotPlanId)
        throw new ReviewRequired('当前分镜约定的关键拍法还没有试拍，请完成试拍和独立选片。',409);
      const review=evidence?.qualityReview;
      const quality=review?.capturePolicy===capturePolicy&&review.policy===qualityPolicy&&review.shotPlanId===shotPlanId?review:null;
      if(review&&review.policy!==qualityPolicy)throw new ReviewRequired('音画验收规则已更新，请完成当前版本的音画审片。',409);
      if(shotPlanId){
        const planReview=current.shotPlan.review;
        const reference=await readReferencePlan(this.version(projectId,versionId));
        if(planReview?.verdict!=='proceed'||planReview.briefHash!==hash(current.requirements)||planReview.referenceHash!==hash(reference))
          throw new ReviewRequired('请先完成当前目标分镜与简报的独立审查。',409);
      }
      const timeline=await readTimeline(this.version(projectId,versionId));
      if(audio!=='silent'){
        const speech=await this.speechEvidence(current,timeline,signal);
        const reviewed=quality?.policy===qualityPolicy&&quality.directionId===direction?.id?quality.speechReview??[]:[];
        const pendingSpeech=speech.findings.find(item=>item.strong&&!reviewed.some(decision=>decision.id===item.id));
        if(pendingSpeech)throw new ReviewRequired(`${pendingSpeech.from.toFixed(2)}–${pendingSpeech.to.toFixed(2)} 秒：${pendingSpeech.observation} 请交给当前版本的独立音画审查。`,409);
      }
      if(quality?.verdict==='revise'&&quality.directionId===direction?.id){
        throw new ReviewRequired(`音画审片要求返工：${quality.reason}`,409);
      }
      if(direction&&direction.prototype?.verdict!=='proceed')
        throw new ReviewRequired('请先完成动作原型的自测与独立验收。',409);
      if(quality&&unresolvedPlayback(evidence)&&quality.directionId===direction?.id)
        throw new ReviewRequired('关键片段待连续播放审查，请先复验该片段。',409);
      if((requireQuality||direction||shotPlanId)&&(!quality || quality.directionId!==direction?.id ||
          !['ready_for_playback','needs_playback'].includes(quality.verdict))){
        throw new ReviewRequired('请完成当前版本的音画审片，并修订未通过项。',409);
      }
      if(evidence?.artReview?.verdict==='revise'){
        throw new ReviewRequired(`美感审查要求返工：${evidence.artReview.note}`,409);
      }
      const filmEvidence=await this.readFilmEvidence(current,evidence);
      if(timeline.captionChecks?.cues?.length){
        if(!filmEvidence?.captionReview?.timing){
          if(readOnly)throw new ReviewRequired('请用当前字幕时序规则完成整片自测。',409);
          const input={projectId,revision,versionId,audio,requireQuality};
          await this.wholeFilmEvidence({projectId,revision,versionId},signal);
          return this.exportPreflight(input,signal,true);
        }
        const findings=timingFindings(filmEvidence.captionReview);
        const failure=findings.find(f=>f.level==='fail');
        if(failure)throw new Invalid(failure.from.toFixed(2)+'–'+failure.to.toFixed(2)+' 秒，'+failure.observation,409);
        const reviewed=new Set((quality?.windows??[]).flatMap(w=>w.timingKeys??[]));
        if(findings.some(f=>f.level==='review'&&(quality?.evidenceRun!==filmEvidence.run||!reviewed.has(timingWindowKey(f)))))
          throw new ReviewRequired('字幕与声画时点需要独立连续复验，请完成当前版本的音画审片。',409);
      }
      const handoffs=focusHandoffs(current.shotPlan,direction,timeline);
      if(handoffs.some(q=>quality?.directionId!==direction?.id||!filmEvidence||quality?.evidenceRun!==filmEvidence.run||
        !verifiedHandoff(q,quality,evidence,timeline.fps)))
        throw new ReviewRequired('跨镜焦点尚待独立审片，请核对实际成片的交接对象。',409);
      const sourcedScenes=timeline.scenePlan&&current.sources?.length;
      return {current,timeline,evidence,filmEvidence,requiresFacts:Boolean(requireQuality||direction||shotPlanId||sourcedScenes)};
  }

  async lint({projectId,versionId}){
    const state=await this.state(projectId);
    const target=versionId??state.versionId;
    return {projectId,versionId:target,...await lintComposition(this.version(projectId,target))};
  }

  async musicTiming(root,film,path,signal){
    const requested=path==null?null:projectPath(path);
    const music=film.audio.filter(t=>t.gain>0&&(t.role==='music'||requested&&!t.role)&&(!requested||t.src===requested));
    if(!music.length)throw new Invalid('请先把音乐放到时间线上并打开音量。未标注类型的配乐请指定文件。');
    const musicPath=requested??music.reduce((a,b)=>a.gain*a.duration>=b.gain*b.duration?a:b).src;
    const slices=new Map(), marks=[];
    for(const t of music.filter(t=>t.src===musicPath)){
      const key=t.offset+'/'+t.duration;
      if(!slices.has(key)){
        const slice=await analyzeAudio(root,musicPath,this.ffmpeg,signal,this.python,'full',
          {offset:t.offset,duration:t.duration});
        slices.set(key,slice);
      }
      // The decoder has already removed the source offset.
      const slice=slices.get(key);
      if(Math.max(...slice.levels)*t.gain<.002)continue;
      marks.push(...musicMarks(slice,film.fps,{start:t.start,duration:t.duration}));
    }
    const tempos=new Set([...slices.values()].map(a=>a.tempo??null));
    const tempo=tempos.size===1?[...tempos][0]:null;
    return {path:musicPath,tempo,marks};
  }

  async directorAccents({projectId,versionId},signal){
    const root=this.version(projectId,versionId);
    const film=await readTimeline(root);
    if(film.scenePlan||film.actionLinks?.length||film.factChecks?.length||film.captionChecks?.cues?.length||
       Object.keys(film.avCues).length||film.audio.some(t=>t.gain>0&&t.role!=='music'&&t.role!=='ambience'))return [];
    // An energy change can lead an edit but is too coarse for a contact.
    return (await this.musicTiming(root,film,null,signal)).marks.filter(m=>m.kind!=='energy');
  }

  async beatSyncScenes({projectId,revision,versionId,path},signal){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    const root=this.version(projectId,versionId);
    const raw=await json(join(root,'composition.json'));
    const film=await readTimeline(root);
    const {path:musicPath,tempo,marks}=await this.musicTiming(root,film,path,signal);
    const info={path:musicPath,tempo,accents:accentMap(marks,film.fps,film.duration)};
    const unchanged={projectId,revision,versionId,...info,snapped:0,method:'none',unchanged:true};
    if(!film.scenePlan||state.shotPlan?.goals||state.direction){
      return {...unchanged,reason:!marks.length?'没有测到清晰的音乐重音':
        '保留已编排的镜头时间。可用 accents 中的绝对帧安排动作或转场。'};
    }
    const {scenes,...result}=alignScenesToBeats(raw.scenes,{duration:film.duration,marks,tempo},film.fps,{
      locked:timingLocks(film,raw),links:film.scenePlan.scenes.map(s=>s.link),
    });
    if(!result.snapped)return {...unchanged,...result};
    verifySceneVoices(film.scenePlan,state.assets,film.fps);
    const saved=await this.saveScenes({
      projectId,revision,versionId,scenes,brand:raw.brand,domain:raw.domain,
      language:raw.sceneLanguage,voice:raw.sceneVoice,summary:'按音乐重音调整镜头节奏',
    },signal,undefined,{musicAnchor:musicPath});
    return {...saved,...info,...result};
  }

  communityTemplates(){
    return loadCommunityTemplates(this.root);
  }

  async publishCommunityTemplate({projectId,versionId}){
    const state=await this.state(projectId);
    const target=versionId??state.versionId;
    const pkg=await exportCommunityTemplate(this.version(projectId,target),state);
    return saveCommunityTemplate(this.root,pkg);
  }

  async importExternal({kind,title,content,session,saveToCommunity=false,filename,previewOnly=false}){
    if(kind==='auto'){
      const {content:source,...summary}=identifyImport(content,filename);
      if(previewOnly)return summary;
      if(summary.kind==='markdown-script'){
        // Publish the actual shots as version one. Undo must never lead to a blank starter.
        const script=parseMarkdownScript(source);
        const scenes=script.shots.map(shot=>({id:shot.id,title:shot.title,layout:'title',frames:shot.seconds*30}));
        const created=await this.#createInitial({title:summary.title,brief:script.brief,session,
          options:{duration:summary.duration,fps:30}},undefined,{scenes,brand:script.palette?{palette:script.palette}:undefined});
        return {...created,importedKind:summary.kind,shots:scenes.length};
      }
      return this.importExternal({kind:summary.kind,title:summary.title,content:source,session});
    }
    if(previewOnly)throw new Invalid('请先选择要导入的文件。');
    if(kind==='subtitles'){
      const {brief,duration,fps,scenes}=timedScript(content);
      const name=typeof title==='string'&&title.trim()?title.trim().slice(0,100):'字幕分镜';
      const created=await this.#createInitial({title:name,brief,session,
        options:{duration,fps,requestTitle:hash([name,content])}},undefined,{scenes});
      return {...created,importedKind:kind,shots:scenes.length};
    }
    if(!['markdown-script','html-timeline','template'].includes(kind))
      throw new Invalid('请选择 SRT 字幕、分镜脚本、网页动画或模板。');
    if(kind==='markdown-script'){
      const parsed=parseMarkdownScript(content);
      const created=await this.create({
        title:(typeof title==='string'&&title.trim()?title.trim():parsed.title).slice(0,100),
        brief:parsed.brief,session,
        options:{duration:parsed.duration,fps:30,...(parsed.palette&&{brandPalette:parsed.palette})},
      });
      if(parsed.shots.length){
        const saved=await this.saveScenes({
          projectId:created.projectId,revision:created.revision,versionId:created.versionId,
          scenes:parsed.shots.map(s=>({id:s.id,title:s.title,frames:s.seconds*30,layout:s.layout,lines:s.layout==='list'?[s.title]:[]})),
          summary:'从 Markdown 剧本生成初始分镜',
        });
        return {...created,revision:saved.revision,versionId:saved.versionId,importedKind:kind,shots:parsed.shots.length};
      }
      return {...created,importedKind:kind,shots:0};
    }
    if(kind==='html-timeline'){
      const adapted=adaptHtmlTimeline(content);
      if(Buffer.byteLength(adapted.html)>2_097_152)throw new Invalid('导入后的 HTML 源码不能超过 2 MB。');
      if(Math.abs(adapted.duration*adapted.fps-Math.round(adapted.duration*adapted.fps))>1e-7)
        throw new Invalid('HTML 时长须在声明的帧率下对应整数帧。');
      const {created:initialized,...created}=await this.#createInitial({
        title:(typeof title==='string'&&title.trim()?title.trim():'HTML 动画导入工程').slice(0,100),
        brief:'从外部 HTML 动画工程导入并在 Pixeloop 中编辑渲染。',session,
        options:{duration:adapted.duration,fps:adapted.fps},
      },adapted);
      const format={width:adapted.width,height:adapted.height,fps:adapted.fps,duration:adapted.duration};
      if(initialized)return {...created,importedKind:kind,format};
      const root=this.version(created.projectId,created.versionId);
      const baseTimeline=await json(join(root,'composition.json'));
      const saved=await this.save({
        projectId:created.projectId,revision:created.revision,versionId:created.versionId,
        summary:'导入外部 HTML 动画工程',
        files:[
          {path:'index.html',content:adapted.html},
          {path:'composition.json',content:JSON.stringify({...baseTimeline,width:adapted.width,height:adapted.height,fps:adapted.fps,duration:adapted.duration},null,2)+'\n'},
        ],
      });
      return {...created,revision:saved.revision,versionId:saved.versionId,importedKind:kind,format};
    }
    // kind === 'template'
    const pkg=typeof content==='string'?JSON.parse(content):content;
    if(!pkg||pkg.schema!=='pixeloop-template/v1')throw new Invalid('请提供 pixeloop-template/v1 社区模板 JSON。');
    if(typeof pkg.name!=='string'||!pkg.name.trim())throw new Invalid('模板缺少名称，请重新选择文件。');
    if(saveToCommunity)await saveCommunityTemplate(this.root,pkg);
    if(session)return this.#buildTemplate(pkg,title,session);
    // Keep a new file out of the library until all scenes and assets validate.
    // A failed import must never leave a blank starter behind.
    await mkdir(this.root,{recursive:true,mode:0o700});
    const root=await mkdtemp(join(this.root,'.import-'));
    const staged=new NativeComposition({root,ffmpeg:this.ffmpeg,ffprobe:this.ffprobe,python:this.python,
      chromium:this.chromium,prepareNarration:this.prepareNarration});
    try{
      const created=await staged.#buildTemplate(pkg,title);
      await rename(staged.project(created.projectId),this.project(created.projectId));
      return created;
    }finally{
      try{await staged.close();}finally{await rm(root,{recursive:true,force:true});}
    }
  }

  async #buildTemplate(pkg,title,session){
    const kind='template';
    const fmt=pkg.format??{width:1920,height:1080,fps:30,duration:6};
    const scenes=Array.isArray(pkg.scenes)?pkg.scenes:[];
    const paths=new Set(scenes.flatMap(scene=>[scene?.asset,scene?.operation?.resultAsset]).filter(Boolean));
    const illustrations=Array.from(paths,restoreIllustration).filter(Boolean);
    if(!session&&illustrations.length!==paths.size)
      throw new Invalid('这个模板没有附带原图或视频。如果原作品还在，可以在作品库复制它。');
    const created=await this.#createInitial({
      title:(typeof title==='string'&&title.trim()?title.trim():pkg.name).slice(0,100),
      brief:pkg.description||`基于社区模板「${pkg.name}」创作`,session,
      options:{sketchVersion:sketchVersion(pkg.sketchVersion??currentSketch),duration:fmt.duration??6,fps:fmt.fps??30,...(pkg.brand?.palette&&{brandPalette:pkg.brand.palette})},
    },undefined,{illustrations});
    if(scenes.length){
      const saved=await this.saveScenes({
        projectId:created.projectId,revision:created.revision,versionId:created.versionId,
        scenes:pkg.scenes,brand:pkg.brand,domain:pkg.domain,summary:`套用社区模板「${pkg.name}」`,
      });
      return {...created,revision:saved.revision,versionId:saved.versionId,importedKind:kind,templateId:pkg.id};
    }
    const root=this.version(created.projectId,created.versionId);
    const baseTimeline=await json(join(root,'composition.json'));
    const saved=await this.save({
      projectId:created.projectId,revision:created.revision,versionId:created.versionId,
      summary:`套用社区模板「${pkg.name}」`,
      files:[
        {path:'index.html',content:pkg.html},
        {path:'composition.json',content:JSON.stringify({...baseTimeline,...fmt,sketchVersion:baseTimeline.sketchVersion,facts:pkg.facts??{},...(pkg.brand&&{brand:pkg.brand})},null,2)+'\n'},
      ],
    });
    return {...created,revision:saved.revision,versionId:saved.versionId,importedKind:kind,templateId:pkg.id};
  }

  batchVariants({projectId,revision,versionId,rows}){
    return this.ownWrite(projectId,async()=>{
      const state=await this.state(projectId);
      this.same(state,revision,versionId);
      const variants=await copyCuts(this,state,rows);
      return {sourceProjectId:projectId,count:variants.length,variants};
    });
  }

  // The workbench may save an unapproved cut. A production render stays
  // strict even if a caller includes a forged preview flag in its options.
  exportLocal(options,signal){return this.#render(options,signal,true);}
  render(options,signal){return this.#render(options,signal,false);}

  async #exportPlan(input,signal,allowPreview){
    const {projectId,versionId,revision}=input;
    try{
      const plan=await this.exportPreflight(input,signal,true);
      const {current,evidence,filmEvidence,requiresFacts}=plan;
      const review=evidence?.verify;
      if(review?.verdict==='fail')throw new ReviewRequired(`独立验收退回：${review.reason}。请修订后重新取证。`,409);
      const stale=evidence?.capturePolicy!==capturePolicy||review?.context&&review.context!==captureContext(current)||
        !filmEvidence||review?.evidenceRun!==filmEvidence.run;
      if(requiresFacts&&(review?.verdict!=='pass'||stale||evidence.issues?.length||filmEvidence?.issues?.length))
        throw new ReviewRequired('请完成当前版本的作者自测和独立事实验收，再导出成片。',409);
      if((input.requireQuality||current.direction||current.shotPlan?.goals)&&
         evidence?.qualityReview?.evidenceRun!==filmEvidence?.run)
        throw new ReviewRequired('请完成当前版本的音画审片。',409);
      return plan;
    }catch(error){
      if(!allowPreview||!(error instanceof ReviewRequired))throw error;
      signal?.throwIfAborted();
      const current=await this.state(projectId);
      this.same(current,revision,versionId);
      const root=this.version(projectId,versionId);
      const html=await readFile(join(root,'index.html'),'utf8');
      if(current.illustrated&&html===starter)throw new Invalid('画面还未制作完成。',409);
      if(current.illustrated&&current.shotPlan?.goals)checkStageClock(html,current.shotPlan);
      return {current,timeline:await readTimeline(root),previewOnly:true};
    }
  }

  async #render({projectId,revision,versionId,audio='optional',waitSeconds=0,requireQuality=false,quality='standard',workers='auto',hardwareAcceleration='off',loudness='off',motionBlur=null,audioMixMode='full',scale=1},signal,local){
    const state=await this.state(projectId);
    this.same(state,revision,versionId);
    if(!['draft','standard','high','ultra'].includes(quality))throw new Invalid('导出画质仅支持 draft、standard、high 或 ultra。');
    if(!['required','optional','silent'].includes(audio))throw new Invalid('请选择有效的音轨交付要求。');
    if(!['off','auto','if-possible','required'].includes(hardwareAcceleration))throw new Invalid('请选择有效的硬件编码模式。');
    if(!['off','broadcast'].includes(loudness))throw new Invalid('请选择有效的响度模式。');
    if(!['full','sfx-only','plate'].includes(audioMixMode))throw new Invalid('请选择有效的混音交付模式（full / sfx-only / plate）。');
    const outputScale=Number(scale)===2?2:1;
    if(scale!==undefined&&![1,2].includes(Number(scale)))throw new Invalid('视频物理缩放倍率仅支持 1（原分辨率）或 2（真 4K 2× 光栅化）。');
    if(!Number.isFinite(waitSeconds)||waitSeconds<0)throw new Invalid('导出等待时间须为非负数。');
    const blur=normalizeMotionBlur(motionBlur);
    if(motionBlur&&!blur&&motionBlur!=='off')throw new Invalid('请选择有效的运动模糊选项。');
    const pictureOptions={quality,hardwareAcceleration,motionBlur:blur,...(outputScale>1&&{scale:outputScale}),...(audioMixMode==='plate'&&{plate:true,plateCaptionPolicy})};
    const input={projectId,revision,versionId,audio,requireQuality};
    const allowPreview=local&&!requireQuality&&audioMixMode!=='plate';
    // A strict renderer can collect local subtitle timings before taking the
    // write lock. Desktop downloads never start a new review or change evidence.
    if(!allowPreview)await this.exportPreflight(input,signal);
    const tools=[this.chromium,this.ffmpeg??'ffmpeg',this.ffprobe??'ffprobe'];
    const renderEnvironment=await pictureEnvironmentIdentity(tools);
    const { job, pending }=await this.ownWrite(projectId,async()=>{
      signal?.throwIfAborted();
      const {current,timeline,filmEvidence,previewOnly}=await this.#exportPlan(input,signal,allowPreview);
      const renderRecipe={version:1,picture:pictureOptions,audio,loudness,...(audioMixMode!=='full'&&{audioMixMode}),
        ...(previewOnly&&{previewOnly:true})};
      const recipeKey=hash(renderRecipe),pictureOptionsKey=hash(pictureOptions);
      const project=this.project(projectId),outDir=exportDirectory(project);
      const jobs=await exportRecords(project);
      const existing=renderEnvironment&&jobs.find(item=>item.versionId===versionId&&item.state==='completed'&&item.checks?.decode&&
        item.capturePolicy===capturePolicy&&item.renderEnvironment===renderEnvironment&&hash(item.renderRecipe??null)===recipeKey);
      if(this.renders.has(projectId)){
        const running=this.renders.get(projectId);
        if(running.job.versionId!==versionId||hash(running.job.renderRecipe)!==recipeKey)
          throw new Invalid('本工程正在用另一版本或配置导出，请先等待该任务结束。',409);
        return running;
      }
      if(jobs.some(activeExportJob))throw new Invalid('另一个入口正在导出此工程，请等待其任务结束。',409);
      if(existing){
        const path=join(outDir,existing.id,'film.mp4');
        if(existing.mediaDigest&&await matchesMedia(path,existing,{access:true}).catch(()=>false)){
          // A cached full mix requested after a music-free export must also
          // become the film the workbench offers for playback and download.
          if(jobs[0]?.id!==existing.id){
            existing.selectedAt=Date.now();
            await atomic(join(outDir,existing.id,'job.json'),existing);
          }
          return {job:{...existing,path},pending:null};
        }
      }
      if(audio!=='silent'){
        verifySpokenFacts(timeline,current.assets);
        verifySceneVoices(timeline.scenePlan,current.assets,timeline.fps);
      }
      const id=randomUUID();
      const dir=join(outDir,id);
      await mkdir(dir,{recursive:true});
      const record=join(dir,'job.json');
      const output=join(dir,'film.mp4');
      const draft={id,projectId,revision,versionId,audioPolicy:audio,quality,renderRecipe,renderEnvironment,
        ...(previewOnly&&{previewOnly:true}),
        timeoutMs:renderTimeoutMs(timeline,outputScale,blur),
        ownerPid:process.pid,started:Date.now(),state:'running',stage:'rendering'};
      await atomic(record,draft);
      const controller=new AbortController();
      const jobSignal=AbortSignal.any([controller.signal,AbortSignal.timeout(draft.timeoutMs)]);
      const root=this.version(projectId,versionId);
      const pending=(async()=>{
        const mayReuse=Boolean(renderEnvironment)&&!blur&&hardwareAcceleration==='off';
        const key=mayReuse?await pictureIdentity(root,timeline,tools,pictureOptions,renderEnvironment):null;
        const previous=key?await findPicture(project,key,capturePolicy):null;
        const story=mayReuse&&outputScale===1&&!previous?await stageStamp(root,timeline,current).catch(()=>undefined):undefined;
        let incremental;
        if(story){
          const history=new Set(current.history?.map(v=>v.versionId));
          const prior=jobs.find(j=>history.has(j.versionId)&&j.story?.program===story.program&&j.story.clock===story.clock&&
            j.state==='completed'&&j.capturePolicy===capturePolicy&&j.renderEnvironment===renderEnvironment&&
            hash(j.renderRecipe?.picture??null)===pictureOptionsKey&&j.checks?.decode&&j.checks.width===timeline.width&&
            j.checks.height===timeline.height&&j.checks.fps===timeline.fps&&j.checks.duration===timeline.duration);
          if(prior){
            incremental=await copyRenderPlan({stamp:story,prior,root,film:timeline,previousRoot:this.version(projectId,prior.versionId),
              source:join(outDir,prior.id,'film.mp4'),workers,chromium:this.chromium,ffmpeg:this.ffmpeg,signal:jobSignal})
              .catch(()=>{jobSignal.throwIfAborted();return undefined;});
          }
        }
        if(mayReuse&&!previous&&timeline.scenePlan&&!reactsToMix(timeline)&&!timeline.soundBindings?.length&&current.impact?.length&&current.history?.[0]?.versionId){
          const parentVersion=current.history[0].versionId;
          const parentJob=jobs.find(j=>j.state==='completed'&&j.versionId===parentVersion&&j.capturePolicy===capturePolicy&&
            j.renderEnvironment===renderEnvironment&&hash(j.renderRecipe?.picture??null)===pictureOptionsKey&&
            j.checks?.width===timeline.width*outputScale&&j.checks?.height===timeline.height*outputScale&&
            j.checks?.fps===timeline.fps&&j.checks?.duration===timeline.duration&&j.checks?.decode);
          if(parentJob){
            // A sound-driven object may react across cuts outside sceneImpact.
            // If either version has such bindings we need a fresh full picture.
            const before=await readTimeline(this.version(projectId,parentVersion)).catch(()=>null);
            const parentMp4=join(outDir,parentJob.id,'film.mp4');
            if(before?.scenePlan&&!reactsToMix(before)&&!before.soundBindings?.length&&parentJob.mediaDigest&&await matchesMedia(parentMp4,parentJob,{access:true}).catch(()=>false)){
              incremental={source:parentMp4,dirtyRanges:current.impact,fromJob:parentJob.id};
            }
          }
        }
        const resumeDir=join(project,'packages',`shards-${versionId}-${recipeKey}`);
        let progressWrite=Promise.resolve(),reported=0;
        const persist=()=>{
          const snapshot={...draft};
          progressWrite=progressWrite.then(()=>atomic(record,snapshot)).catch(()=>{});
          return progressWrite;
        };
        const progress=(frames,total)=>{
          if(frames<=(draft.progress?.frames??0))return;
          const now=Date.now(),resumed=draft.stage==='recovering';
          draft.stage='rendering';
          draft.firstProgressAt??=now;
          draft.progressAt=now;
          draft.progress={frames,total};
          if(resumed||now-reported>=1200){reported=now;void persist();}
        };
        const canRetry=async()=>!draft.retryAt&&!this.closing&&Date.now()-draft.started<draft.timeoutMs&&
          (await this.state(projectId)).versionId===versionId;
        const onRetry=async part=>{
          draft.retryAt=Date.now();
          draft.stage='recovering';
          if(part)draft.recoveryPart=part;
          await persist();
        };
        const recovery=captureRecovery({canRetry,onRetry});
        const render=()=>renderComposition({root,output,chromium:this.chromium,ffmpeg:this.ffmpeg,
          ffprobe:this.ffprobe,audio,quality,workers,hardwareAcceleration,loudness,motionBlur:blur,audioMixMode,scale:outputScale,resumeDir,renderEnvironment,signal:jobSignal,recovery,
          videoSource:previous?.path,incremental,independentPieces:!!story,reuseTiming:!!filmEvidence?.captionReview?.timing,
          outline:current.shotPlan,progress});
        const checks=await renderWithRecovery(render,{signal:jobSignal,
          canRetry:()=>!recovery.used&&canRetry(),
          onRetry:async()=>{
            await onRetry();
            await rm(output,{force:true});
          },
        }).finally(()=>progressWrite);
        jobSignal.throwIfAborted();
        const identity=await mediaIdentity(output);
        if(!identity)throw new Invalid('未找到完整的本地视频，请重新导出。',409);
        const mediaDigest=await shaFile(output);
        const picture=checks.incremental
          ?{...(key&&{key}),digest:mediaDigest,mode:'incremental',reusedFrames:checks.incremental.reusedFrames,renderedFrames:checks.incremental.renderedFrames,fromJob:incremental.fromJob}
          :key?{key,digest:mediaDigest,mode:checks.videoReused?'reused':'rendered',...(checks.videoReused&&{fromJob:previous.id})}:undefined;
        const issued=jobs.filter(previewOnly?isPreview:isMovie);
        const edition=issued.find(j=>j.versionId===versionId)?.edition??
          1+Math.max(new Set(issued.map(j=>j.versionId)).size,...issued.map(j=>j.edition??0));
        const complete={...draft,finished:Date.now(),...(audioMixMode!=='plate'&&{edition}),state:'completed',stage:'completed',progress:{frames:checks.frames,total:checks.frames},
          path:output,checks,mediaDigest,...identity,capturePolicy,...(story&&{story}),...(picture&&{picture})};
        await atomic(record,complete);
        Object.assign(draft,complete);
        return complete;
      })().catch(async error=>{
        await rm(output,{force:true}).catch(()=>{});
        const failed={...draft,finished:Date.now(),state:'failed',stage:'failed',error:String(error.message).slice(0,2000)};
        await atomic(record,failed);
        Object.assign(draft,failed);
        return failed;
      }).finally(()=>this.renders.delete(projectId));
      const running={job:draft,pending,controller};
      this.renders.set(projectId,running);
      return running;
    });
    if(!pending||!waitSeconds)return {...job,current:job.versionId===state.versionId};
    const timeout=new AbortController();
    const wait=AbortSignal.any([timeout.signal,...(signal?[signal]:[])]);
    try {
      const result=await Promise.race([pending,delay(Math.min(waitSeconds,maxExportWaitSeconds)*1000,job,{signal:wait})]);
      const now=await this.state(projectId);
      return {...result,current:result.versionId===now.versionId};
    }finally{timeout.abort();}
  }

  async close(){
    this.closing=true;
    const work=[...this.renders.values()];
    for(const item of work)item.controller.abort();
    const clips=[...this.reviewRenders.values()];
    for(const clip of clips)clip.controller.abort();
    await Promise.allSettled([...work.map(item=>item.pending),...clips.map(item=>item.pending),...this.previewStarts.values(),this.repairs.close(),this.inspections.close()]);
    for(const preview of this.previews.values())preview.close();
    for(const preview of this.repairPreviews.values())for(const server of preview.servers)server.close();
    this.previews.clear();
    this.repairPreviews.clear();
    await closeCompositionBrowsers(this.root);
  }
}

async function writeAudioTracks(dir,tracks,soundScore,replaceRoles){
  const file=join(dir,'composition.json'),before=await readFile(file,'utf8'),raw=JSON.parse(before);
  const drop=new Set(replaceRoles);
  const kept=(raw.audio??[]).filter(t=>!drop.has(t?.role));
  const appended=tracks.map(t=>({
    src:t.path??t.src,
    start:t.start??0,
    ...(t.duration!==undefined&&{duration:t.duration}),
    ...(t.offset!==undefined&&{offset:t.offset}),
    gain:t.gain??1,
    ...(t.role&&{role:t.role}),
    ...(t.actionScore&&{actionScore:t.actionScore}),
    ...(t.id&&{id:t.id}),
  }));
  raw.audio=[...kept,...appended];
  if(soundScore)raw.soundScore=soundScore;
  const content=JSON.stringify(raw,null,2)+'\n';
  if(content===before)return {changes:[]};
  await writeFile(file,content);
  return {changes:[['composition.json',hash(content)]]};
}
