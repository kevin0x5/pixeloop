import {sampleReadouts,readoutChanges} from './review-cues.mjs';
import {sketchVersion} from './sketch-version.mjs';
import { storyViewport, installArtworkFit } from './composition-fit.mjs';
import { decodeAndMeasure } from './film-rhythm.mjs';
import { sampleStoryCanvas, storySignals } from './story-stage.mjs';
import { measureActionPixels, readPositions } from './action-evidence.mjs';
import { activeActionLinks, verifyActionSounds } from './action-sound.mjs';
import {checkTemplateMusic} from './composition-template-music.mjs';
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { captureScheduler } from './capture-scheduler.mjs';
import { CaptureConnectionError, captureRecovery, captureCall, connectSocket, stopBrowser } from './capture-connection.mjs';
import { accessSync, constants, createReadStream, existsSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { availableParallelism, totalmem, homedir, tmpdir } from 'node:os';
import { delimiter, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { projectPath } from './composition-files.mjs';
import { readTypefaces, filmFontCSS } from './film-fonts.mjs';
import { kitClientScript, normalizeVibe, vibeStyle } from './composition-kit.mjs';
import { lintComposition } from './composition-lint.mjs';
import { parseFacts } from './composition-facts.mjs';
import { captionModes, captionPolicy, captionRenderer, captionTiming, formatCaption, inspectCaption, parseCaptionChecks } from './composition-captions.mjs';
import { captionTimelinePlan, linkAdjacentFacts, summarizeCaptionTimeline, timelineVisuals } from './composition-caption-timeline.mjs';
import { verifyObjectMotion } from './object-inspection.mjs';
import { receiptContinuity } from './composition-route.mjs';
import { verifyPresentations } from './presentation-review.mjs';
import { verifyOperationScenes } from './composition-operation.mjs';
import { solveJoint } from './object-motion.mjs';
import { measureCaptionInk, verifyCharts, verifyMediaBlend } from './composition-picture.mjs';
import { openPictureCheckpoint } from './composition-picture-cache.mjs';
import { planWorkers, renderPieces, stillRanges } from './composition-render-plan.mjs';
import { readScenes, sceneCaptions, scenePage } from './composition-scenes.mjs';
import { Invalid } from './domain.mjs';
import { audioInputs, audioMix, sliceAudio, measureMaster, masterLevels } from './composition-quality.mjs';
import { scoreCues } from './composition-score.mjs';
import { decodedFrameDigest, installFixedStep, verifyFrameSeeking, regionEvidence } from './composition-pixels.mjs';

import { brandPalette,brandStyle } from './composition-brand.mjs';

import { reviewSoundDelivery } from './studio-delivery.mjs';
import { autoBalance } from './studio-balance.mjs';
import { prepareDucking, duckGain, audioDecoder } from './composition-ducking.mjs';
import { resolveSoundBindings,installSoundBindings } from './composition-sound-binding.mjs';
import { soundMotionScript } from './sound-motion.mjs';
import { computeAudioSpectrum } from './synth-engine.mjs';

const exec = promisify(execFile);
const types = { '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.js':'text/javascript',
  '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.gif':'image/gif',
  '.mp4':'video/mp4', '.mov':'video/quicktime', '.webm':'video/webm', '.m4a':'audio/mp4', '.wav':'audio/wav',
  '.mp3':'audio/mpeg', '.aac':'audio/aac', '.ogg':'audio/ogg', '.flac':'audio/flac', '.woff2':'font/woff2', '.woff':'font/woff',
  '.glb':'model/gltf-binary', '.gltf':'model/gltf+json' };
export const capturePolicy=17;

function executable(path) {
  try {
    accessSync(path, process.platform === 'win32' ? constants.F_OK : constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function missingToolError(kind, error) {
  if (!['ENOENT', 'EACCES', 'EPERM'].includes(error?.code)) return error;
  const message = kind === 'chromium'
    ? '导出画面需要 Chrome、Edge 或 Chromium。请安装浏览器，或设置 PIXELOOP_CHROMIUM 后重试。'
    : '处理音视频需要 FFmpeg（含 ffprobe）。请安装 FFmpeg 后重试。';
  return new Invalid(message, 503);
}

export function availableChromium() {
  if (process.env.PIXELOOP_CHROMIUM) return process.env.PIXELOOP_CHROMIUM;
  if (process.platform === 'darwin') {
    for (const root of ['/Applications', join(homedir(), 'Applications')]) {
      for (const name of ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser']) {
        const app = join(root, name + '.app', 'Contents/MacOS', name);
        if (executable(app)) return app;
      }
    }
  }
  if (process.platform === 'win32') {
    const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    const binaries = [
      'Google\\Chrome\\Application\\chrome.exe',
      'Microsoft\\Edge\\Application\\msedge.exe',
      'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    ];
    for (const root of roots) {
      for (const rel of binaries) {
        const app = join(root, rel);
        if (executable(app)) return app;
      }
    }
  }
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute);
  const candidates = process.platform === 'win32'
    ? ['chrome.exe', 'msedge.exe', 'chromium.exe', 'brave.exe']
    : ['chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome', 'microsoft-edge', 'brave-browser'];
  for (const name of candidates) {
    for (const dir of dirs) {
      const path = join(dir, name);
      if (executable(path)) return path;
    }
  }
  return 'chromium';
}

export async function readTimeline(root,{replacingBinding}={}) {
  const data = JSON.parse(await readFile(join(root, 'composition.json'), 'utf8'));
  const { width, height, fps, duration, audio = [] } = data;
  if (![width, height, fps].every(Number.isInteger) || width < 2 || height < 2 || width > 4096 || height > 4096 ||
      width % 2 || height % 2 || fps < 1 || fps > 120 || !Number.isFinite(duration) || duration < 1 || duration > 180 ||
      Math.abs(duration*fps-Math.round(duration*fps))>1e-7 || !Array.isArray(audio) || audio.length > 60)
    throw new Invalid('时间线需要有效的宽高、帧率和时长，时长须对应整数帧。');
  if(data.actionCamera!==undefined&&!['master','follow','orbit'].includes(data.actionCamera))
    throw new Invalid('请使用有效的拍摄机位。');
  const actionBeats=data.actionBeats;
  if(actionBeats!==undefined&&(!Array.isArray(actionBeats)||actionBeats.length>60||JSON.stringify(actionBeats).length>24000))
    throw new Invalid('请核对跟拍分镜。');
  const score=data.soundScore?await readSoundScore(root,data.soundScore,fps):null;
  const frames=Math.round(fps*duration);
  const cues=scoreCues(data.avCues??[],frames);
  const named=Object.fromEntries(scoreCues([...cues,...(score?.cues??[])],frames).map(cue=>[cue.id,{...cue,time:cue.frame/fps}]));
  const position=item=>{
    const offset=item.offsetFrames??0;
    if(!Object.hasOwn(named,item.cue)||!Number.isInteger(offset)||item.start!==undefined)
      throw new Invalid('绑定的音轨或字幕须指定已存在的事件，且不能另填起始秒数。');
    return (named[item.cue].frame+offset)/fps;
  };
  const typefaces=readTypefaces(data.typefaces);
  const scenePlan=await readScenes(root,data,fps);
  const sourceViewport=data.sourceViewport;
  if(sourceViewport!==undefined&&![sourceViewport?.width,sourceViewport?.height].every(n=>Number.isInteger(n)&&n>=2&&n<=4096))
    throw new Invalid('原始画布尺寸无效。');
  if(data.frameMode!==undefined&&(!['absolute','replay'].includes(data.frameMode)||scenePlan&&data.frameMode==='replay'))
    throw new Invalid('自由画面的 frameMode 可选 absolute 或 replay。结构化镜头按绝对帧绘制。');
  const sceneAudio=(scenePlan?.scenes??[]).filter(scene=>scene.voice||scene.voiceover).map(scene=>({
    id:'scene-'+scene.id,src:scene.voiceover?.path??scene.voice,offset:scene.voiceover?.offset,start:scene.startFrame/fps,duration:scene.frames/fps,
    role:'narration',text:scene.cues.length?undefined:scene.narration,language:scenePlan.language,
  }));
  const tracks = [];
  for (const item of [...audio,...sceneAudio]) {
    if(!item||typeof item!=='object')throw new Invalid('音轨描述无效。');
    const start=item.cue===undefined?item.start??0:position(item);
    const { duration: length = duration - start, offset = 0, gain = 1 } = item;
    if (![start, length, offset, gain].every(Number.isFinite) || start < 0 || length <= 0 ||
        start + length > duration + .00001 || offset < 0 || gain < 0 || gain > 4)
      throw new Invalid('音频片段的时间或音量超出范围。');
    const src = projectPath(item.src);
    if (!(await stat(join(root, src))).isFile()) throw new Invalid('找不到对应的音频素材。');
    const text=[item.spoken,item.text].find(value=>typeof value==='string'&&value.trim()&&value.length<=600);
    tracks.push({ src, start, duration:length, offset, gain,...(item.id&&{id:item.id}),...(item.cue!==undefined&&{cue:item.cue}),
      ...(['music','narration','foley','ambience'].includes(item.role)&&{role:item.role}),...(text&&{narrationText:text.trim()}),
      ...(['zh','yue','en'].includes(item.language)&&{narrationLanguage:item.language}) });
  }
  if(data.narrationPriority!==undefined&&typeof data.narrationPriority!=='boolean')throw new Invalid('旁白优先必须为开或关。');
  for(const track of tracks){
    const stem=score?.tracks.find(item=>item.src===track.src);
    if(!track.role&&track.narrationText)track.role='narration';
    if(!track.role&&stem)track.role=stem.role;
    if(!track.role&&/^[0-9a-f]{64}$/.test(data.trackSource?.sha256??'')&&
        track.src.startsWith('assets/'+data.trackSource.sha256.slice(0,24)+'.'))track.role='music';
  }
  const location=data.studioAmbience?.ambiencePath && tracks.every(t=>['ambience','narration'].includes(t.role)) &&
    tracks.filter(t=>t.role==='ambience').length===1 && tracks.find((t,i)=>t.role==='ambience' &&
    audio[i]?.studioGenerated && !t.start && !t.offset && t.duration===duration &&
    t.src===data.studioAmbience.ambiencePath && t.gain===1);
  // Local sound-design stems can coexist with an earlier music pass.
  // Never infer ownership from a filename or a role on an imported clip.
  const stems=tracks.filter((track,i)=>{
    const {role,src}=track;
    if(!['foley','ambience'].includes(role)||track.gain<=0||track.start||track.offset||
        track.duration!==duration||tracks.filter(t=>t.role===role).length!==1)return false;
    const generated=data.studioScore;
    if(audio[i]?.studioGenerated && generated?.automatic && generated.attached &&
        generated.duration===duration && generated[role+'Path']===src) return true;
    if(role==='ambience' && audio[i]?.studioGenerated && data.studioAmbience?.ambiencePath===src)return true;
    return score?.authoring && score.sampleRate===48000 && score.frames===Math.round(duration*fps) &&
      score.tracks.some(s=>s.role===role&&s.src===src) && score.events.some(e=>e?.role===role);
  });
  const priority=data.narrationPriority??(!!location||!!stems.length||tracks.some(track=>track.role==='music'));
  const balance=autoBalance(data.studioScore,audio,tracks,duration);
  const soundReview=await prepareDucking(root,tracks,
    audioDecoder(), { priority,balance,location,stems });
  const facts=parseFacts(data.facts);
  const factChecks=data.factChecks??[];
  if(!Array.isArray(factChecks)||factChecks.length>100||factChecks.some(check=>!check||
      !Object.hasOwn(facts,check.key)||typeof check.marker!=='string'||!check.marker||check.marker.length>64||
      !Number.isFinite(check.at)||check.at<0||check.at>=duration))throw new Invalid('事实验证点须指定事实、可见元素标记和片内时间。');
  const defaultPunctuation=data.captionPunctuation??'clean';
  if(!captionModes.includes(defaultPunctuation))throw new Invalid('请选择有效的字幕标点样式。');
  const sceneText=scenePlan?sceneCaptions(scenePlan,fps):[];
  let visualCaptions=scenePlan?sceneText.length?{minFontSize:Math.max(16,Math.round(Math.min(width,height)*.032)),cues:sceneText}:undefined:data.captionChecks;
  if(!scenePlan&&Array.isArray(visualCaptions?.cues)&&visualCaptions.cues.some(cue=>cue?.cue!==undefined)){
    const resolved=visualCaptions.cues.map(cue=>{
      if(cue?.cue===undefined)return cue;
      const start=position(cue);
      if(cue.end!==undefined||!Number.isInteger(cue.lengthFrames)||cue.lengthFrames<1)
        throw new Invalid('使用命名事件的字幕须设定有效的持续帧数。');
      return {...cue,start,end:(Math.round(start*fps)+cue.lengthFrames)/fps};
    });
    if(resolved.every(Boolean))resolved.sort((left,right)=>left.start-right.start);
    visualCaptions={...visualCaptions,cues:resolved};
  }
  const captionChecks=parseCaptionChecks(visualCaptions===undefined?undefined:{punctuation:defaultPunctuation,...visualCaptions},{fps,duration});
  const audioEvents=score?readAudioEvents(score,tracks,fps):[];
  const placedTracks=tracks.slice(0,audio.length);
  const gainTracks=placedTracks.filter(t=>t.role!=='narration' &&
    placedTracks.filter(other=>other.src===t.src && (!t.id || other.id===t.id)).length===1)
    .map(t=>({path:t.src,trackId:t.id,gain:t.gain,role:t.role}));
  const bindings=replacingBinding && Array.isArray(data.soundBindings) ? data.soundBindings.filter(item=>item?.id!==replacingBinding) : data.soundBindings;
  const soundBindings=await resolveSoundBindings(bindings,tracks,root,fps,duration);
  const musicIssues=await checkTemplateMusic(scenePlan,tracks,soundBindings,fps,root);
  // A new music-only score must not detach an existing action cue from
  // its foley stem. Resolve retained scores only while the stem is placed.
  const actionLinks=score?.authoring?.actionLinks?.length?activeActionLinks(score,tracks,fps):[];
  for(const path of new Set(audio.map(t=>t.actionScore).filter(p=>p&&p!==data.soundScore))){
    const retained=await readSoundScore(root,path,fps);
    const bound=placedTracks.filter((_,i)=>audio[i].actionScore===path);
    if(retained.authoring?.actionLinks?.length){
      actionLinks.push(...activeActionLinks(retained,bound,fps));
      audioEvents.push(...readAudioEvents(retained,bound,fps));
    }
  }
  audioEvents.sort((a,b)=>a.time-b.time);
  return {width,height,fps,duration,sketchVersion:sketchVersion(data.sketchVersion),...(!scenePlan&&sourceViewport&&{sourceViewport}),...(data.actionCamera&&{actionCamera:data.actionCamera}),...(musicIssues.length&&{musicIssues}),...(data.frameMode==='replay'&&{frameMode:'replay'}),gainTracks,...(soundBindings.length&&{soundBindings}),palette:brandPalette(data.brand?.palette),...(data.vibe&&{vibe:normalizeVibe(data.vibe)}),audio:tracks,narrationPriority:priority,...(soundReview&&{soundReview}),audioEvents,avCues:named,facts,factChecks,captionChecks,
    ...(actionBeats?.length&&{actionBeats}),...(actionLinks.length&&{actionLinks}),
    captionPunctuation:captionChecks?.punctuation??defaultPunctuation,scenePlan,
    ...(typefaces&&{typefaces}),
    ...(Array.isArray(data.materialPlan?.shots)&&scenePlan&&{materialPlan:data.materialPlan}),
    ...(scenePlan&&data.template&&{template:data.template}),...(scenePlan&&data.templateUses&&{templateUses:data.templateUses})};
}

export async function readSoundScore(root,file,fps){
  const path=projectPath(file);
  if(!/^sound-design\/[a-zA-Z0-9-]{1,80}\.json$/.test(path))throw new Invalid('请选择工程里的声音事件文件。');
  const score=JSON.parse(await readFile(join(root,path),'utf8'));
  if(score.fps!==fps||!Number.isInteger(score.frames)||!Array.isArray(score.tracks)||!Array.isArray(score.events)||
      score.tracks.some(track=>!track||typeof track.role!=='string'||typeof track.src!=='string')||score.events.length>1024)
    throw new Invalid('声音事件文件的帧率和时间线必须一致。');
  return score;
}

function readAudioEvents(score,tracks,fps){
  const stems=new Map(score.tracks.map(track=>[track.role,track.src]));
  const events=[];
  for(const event of score.events){
    if(!event||!Number.isInteger(event.frame)||event.frame<0||event.frame>=score.frames||!stems.has(event.role))
      throw new Invalid('声音事件文件包含无效的帧或声轨。');
    for(const track of tracks){
      if(track.src!==stems.get(event.role))continue;
      const sourceTime=Number.isInteger(event.startSample)&&event.startSample>=0&&score.sampleRate>0
        ? event.startSample/score.sampleRate : event.frame/fps;
      const elapsed=sourceTime-track.offset;
      if(elapsed<0||elapsed>=track.duration)continue;
      const time=elapsed+track.start;
      const last=Math.max(0,Math.ceil((track.start+track.duration)*fps-1e-8)-1);
      events.push({role:event.role,kind:event.kind,time,frame:Math.min(last,Math.round(time*fps)),pitch:event.pitch,
        lengthFrames:Math.min(event.lengthFrames,Math.ceil((track.duration-elapsed)*fps-1e-8)),
        ...(event.cue&&{cue:event.cue})});
    }
  }
  return events.sort((left,right)=>left.time-right.time);
}

export const mediaFrame = `(async time=>{
  const ready=(el,event)=>new Promise((resolve,reject)=>{
    const clear=()=>{el.removeEventListener(event,done);el.removeEventListener('error',failed);};
    const done=()=>{clear();resolve();},failed=()=>{clear();reject(new Error('影片素材解码失败。'));};
    if(el.error){failed();return;}
    el.addEventListener(event,done);el.addEventListener('error',failed);
  });
  for(const el of document.querySelectorAll('video[data-start],video[data-pixeloop-cue]')){
    const cue=el.dataset.pixeloopCue;
    const anchor=window.pixeloopCues?.[cue];
    if(cue&&!anchor)throw new Error('影片素材绑定了未知的声画事件。');
    const start=cue?anchor.time+Number(el.dataset.start||0):Number(el.dataset.start);el.muted=true;el.pause();
    if(el.readyState===0){el.preload='auto';await ready(el,'loadedmetadata');}
    const offset=Number(el.dataset.offset||0), duration=Number(el.dataset.duration||el.duration-offset);
    if(el.dataset.requireSpan==='true'&&offset+Number(el.dataset.span??duration)>el.duration+1/120)
      throw new Error('作品展映的截取范围超过原片时长，请缩短镜头或提前入点。');
    const tail=Number(el.dataset.tail||0);
    el.hidden=time+1e-8<start||time+1e-8>=start+duration+tail;
    if(el.hidden)continue;
    if(el.error)throw new Error('影片素材解码失败。');
    const last=Number(el.dataset.lastFrame??Infinity);
    if(tail&&el.dataset.tailMode==='source'&&(Number.isFinite(last)||offset+duration+tail>el.duration+1e-7))
      throw new Error('叠化需要的出镜素材余量不足，请缩短素材使用区间，或选择停帧或硬切。');
    const limit=el.dataset.tailMode==='hold'?Math.min(last,Number(el.dataset.lastSceneFrame)):last;
    const position=Math.max(0,Math.min(el.duration-.001,offset+Math.min(time-start,limit)));
    if(Math.abs(el.currentTime-position)>.001){el.currentTime=position;await ready(el,'seeked');}
    if(el.readyState<2)await ready(el,'loadeddata');
  }})`;

// Shared by preview, inspection and every capture worker. The caller seeks
// the registered animations before drawing captions or authored frame code.
function ensureFrameAuthoring() {
  if(typeof window.pixeloopFrame==='function')return;
  const animations=typeof document.getAnimations==='function'&&document.getAnimations().length>0;
  if(!animations&&!window.gsap?.globalTimeline&&!window.__timelines&&!window.lottie?.getRegisteredAnimations?.()?.length)
    throw new Error('缺少 window.pixeloopFrame(seconds)。');
  window.pixeloopFrame=()=>{};
}

export function isPreviewParent(value, frameOrigin, proxy) {
  // The native desktop bridge uses its own protocol. Only its own embedded
  // preview may receive controls from that exact app origin.
  if (value === 'dsh-app://app') return proxy && frameOrigin === value;
  try {
    const {protocol, hostname} = new URL(value);
    return ['http:', 'https:'].includes(protocol) && ['127.0.0.1', 'localhost', 'dsh.internal'].includes(hostname);
  } catch { return false; }
}

function player({width,height,fps,duration,audio=[]}) {
  const data = JSON.stringify({width,height,fps,duration,audio}).replace(/</g, '\\u003c');
  return `<script>(()=>{function init(){const film=${data};
  const query=new URLSearchParams(location.search);
  const embedded=window.parent!==window;
  const externalControls=embedded&&(query.get('proxy')==='1'||query.get('embed')==='1');
  const post=message=>{if(embedded)window.parent.postMessage(message,'*');};
  const bounds=['in','out'].map(key=>query.has(key)?Number(query.get(key)):NaN);
  const bounded=bounds.every(Number.isFinite)&&bounds[0]>=0&&bounds[1]<=film.duration&&bounds[1]-bounds[0]>=1/film.fps;
  const lower=bounded?Math.floor(bounds[0]*film.fps+1e-8)/film.fps:0;
  const end=bounded?Math.ceil(bounds[1]*film.fps-1e-8):Math.round(film.duration*film.fps);
  const upper=(end-1)/film.fps;
  let playing=false,time=lower,ref,audioContext,raf,unlockTimer;
  const tracks=film.audio.map(t=>{
    const el=new Audio();
    // Set CORS before starting the request: sandboxed frames have an opaque
    // origin, even when their assets use the studio's own HTTP endpoint.
    el.crossOrigin='anonymous';
    el.src=t.src;
    return {t,el};
  });
  function prepareAudio(){
    if(!tracks.length||typeof AudioContext!=='function')return;
    if(!audioContext){
      audioContext=new AudioContext({latencyHint:'interactive'});
      for(const track of tracks){
        const {t,el}=track,gain=audioContext.createGain();track.node=gain;gain.gain.value=t.gain;el.volume=1;
        audioContext.createMediaElementSource(el).connect(gain).connect(audioContext.destination);
      }
    }
    if(audioContext.state==='suspended'){
      audioContext.resume().catch(audioError);
      unlockTimer=setTimeout(()=>{if(audioContext.state==='suspended')requireGesture();},750);
    }
  }
  let fitHost=document.getElementById('stage');
  // A custom document may use #stage for a full-size absolute layout.
  // Only the managed zoom contract makes it safe to skip the logical canvas.
  const authoredStage=!!fitHost?.style.getPropertyValue('--zoom');
  if(!authoredStage){
    fitHost=document.createElement('div');
    fitHost.style.cssText='position:fixed;left:50%;top:50%;width:'+film.width+'px;height:'+film.height+'px;overflow:hidden;transform-origin:center center;';
    for(const child of [...document.body.children]){if(child.tagName!=='SCRIPT'&&child.tagName!=='STYLE')fitHost.appendChild(child);}
    document.documentElement.style.cssText='margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#08090e;';
    document.body.style.cssText='margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#08090e;';
    document.body.appendChild(fitHost);
  }
  const stage=document.createElement('div');stage.style.cssText='position:fixed;z-index:2147483647;left:4px;right:4px;bottom:4px;display:flex;gap:4px;align-items:center;padding:4px;background:#0f121c;color:#f4f5f8;border:1px solid rgba(255,255,255,.14);border-radius:8px;font:12px/1.2 -apple-system,system-ui,sans-serif;';
  const btnStyle='background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:6px;padding:5px 9px;cursor:pointer;font:inherit;';
  const button=document.createElement('button'), prevBtn=document.createElement('button'), nextBtn=document.createElement('button'),
    loopBtn=document.createElement('button'), rateSel=document.createElement('select'), slider=document.createElement('input'), status=document.createElement('span');
  for(const b of [button,prevBtn,nextBtn,loopBtn]){b.type='button';b.style.cssText=btnStyle;}
  rateSel.style.cssText=btnStyle+'background:#1f2338;';rateSel.setAttribute('aria-label','播放倍速');
  for(const r of [0.5,1,1.25,1.5,2]){const o=document.createElement('option');o.value=String(r);o.textContent=r+'×';if(r===1)o.selected=true;rateSel.append(o);}
  slider.type='range';slider.min=lower;slider.max=upper;slider.step=1/film.fps;slider.value=lower;slider.style.cssText='flex:1;min-width:0;accent-color:#8cb8ff;';slider.setAttribute('aria-label','播放位置');
  status.style.cssText='font-variant-numeric:tabular-nums;white-space:nowrap;opacity:.9;';
  button.textContent='播放';prevBtn.textContent='‹ 1帧';nextBtn.textContent='1帧 ›';loopBtn.textContent='循环';
  let rate=1, loop=false;
  stage.append(button,prevBtn,nextBtn,slider,status,rateSel,loopBtn);
  if(!externalControls)document.body.append(stage);
  function fit(){
    const compact=innerWidth<600;
    status.hidden=compact;
    for(const b of [prevBtn,nextBtn,loopBtn])b.hidden=innerWidth<370;
    rateSel.hidden=innerWidth<220;
    const height=Math.max(1,innerHeight-(externalControls?0:stage.offsetHeight+8));
    const scale=Math.min(innerWidth/film.width,height/film.height);
    fitHost.style.top=height/2+'px';
    if(authoredStage)fitHost.style.setProperty('--zoom',scale);
    else fitHost.style.transform='translate(-50%,-50%) scale('+scale+')';
  }
  // A new sandbox may initially report 0×0 without dispatching a subsequent
  // window resize. Do not announce a ready frame until it has a real viewport.
  const viewportReady=new Promise(resolve=>{
    const resize=()=>{if(innerWidth&&innerHeight){fit();resolve();}};
    window.addEventListener('resize',resize);
    new ResizeObserver(resize).observe(document.documentElement);
    resize();
  });
  const videoFrame=${mediaFrame};
  const envelope=${duckGain.toString()};
  const totalFrames=Math.round(film.duration*film.fps);
  const pageLoaded=document.readyState==='complete'?Promise.resolve():new Promise(resolve=>window.addEventListener('load',resolve,{once:true}));
  const ready=Promise.all([viewportReady,pageLoaded]).then(async()=>{
    await document.fonts.ready;
    const missing=[...document.images].some(img=>img.currentSrc&&img.complete&&!img.naturalWidth);
    if(missing)throw new Error('预览图片加载失败，请检查素材路径。');
  }).then(${ensureFrameAuthoring.toString()});
  const report=t=>post({type:'pixeloop:time',time:t,duration:film.duration,playing,rate,
    ...(unlock.isConnected&&{needsGesture:true})});
  const snap=t=>Math.max(lower,Math.min(upper,Math.floor(t*film.fps+1e-8)/film.fps));
  function stop(){
    playing=false;cancelAnimationFrame(raf);clearTimeout(unlockTimer);
    button.textContent='播放';
    for(const {el} of tracks)el.pause();
  }
  function fail(error){
    stop();
    const message=String(error?.message||error||'预览绘制失败。').slice(0,180);
    status.textContent=message;status.hidden=false;status.setAttribute('role','alert');
    post({type:'pixeloop:error',message});
  }
  // A parent click is not a user gesture in every browser. Let the user
  // activate the child directly when autoplay delegation is unavailable.
  const unlock=document.createElement('button');
  unlock.type='button';unlock.textContent='点按启用声音并播放';
  unlock.style.cssText=btnStyle+'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);background:#204986;z-index:2147483647;';
  // The desktop host scales the whole film viewport down to a chat card.
  if(embedded&&query.get('proxy')==='1'){
    unlock.style.fontSize='clamp(16px, 6.5vmin, 7vw)';
    unlock.style.padding='.65em 1em';
    unlock.style.whiteSpace='nowrap';
  }
  function requireGesture(){
    if(!playing)return;
    stop();document.body.append(unlock);report(time);
  }
  function audioError(error){
    if(!playing||error?.name==='AbortError')return;
    if(error?.name==='NotAllowedError')requireGesture();
    else fail(new Error('预览音频无法播放，请检查素材格式或重新加载。'));
  }
  function syncAudio(t,force=false){
    for(const {t:clip,el,node} of tracks){
      const local=t-clip.start+clip.offset;
      if(t<clip.start||t>=clip.start+clip.duration||local>=el.duration){
        if(!el.paused)el.pause();
        continue;
      }
      if(el.error)throw new Error('预览音频加载失败。');
      if(force||el.paused||(!el.seeking&&el.readyState>=2&&Math.abs(el.currentTime-local)>.09))el.currentTime=local;
      const gain=clip.gain*envelope(clip.duck,t);
      if(node)node.gain.value=gain;else el.volume=Math.min(gain,1);
      if(el.paused)el.play().catch(audioError);
    }
  }
  // Only one asynchronous seek may touch the scene at once. Coalesce large
  // scrubs and slow video seeks, while audio follows the continuous clock.
  let drawing=false,pending=null;
  async function draw(t){
    time=pending=snap(t);
    if(drawing)return;
    drawing=true;
    try{
      await ready;
      while(pending!==null){
        const frame=pending;pending=null;
        window.__pixeloopSeekAnimations?.(frame);
        await window.pixeloopDrawFrame(frame);await videoFrame(frame);window.__pixeloopFlushGL?.();
        if(!playing&&pending!==null)continue;
        slider.value=frame;
        status.textContent=frame.toFixed(2)+' / '+film.duration+'s · '+Math.round(frame*film.fps)+'/'+totalFrames+' 帧';
        report(frame);
      }
    }catch(error){pending=null;fail(error);}
    finally{drawing=false;}
  }
  const clock=()=>Math.max(lower,(performance.now()-ref)*rate/1000);
  function position(t){
    ref=performance.now()-t*1000/rate;
    if(playing)syncAudio(t,true);
    void draw(t);
  }
  function tick(){
    if(!playing)return;
    try{
      const t=clock();
      if(t>=end/film.fps){
        if(!loop){stop();void draw(upper);return;}
        position(lower);
      }else{
        syncAudio(t);
        if(snap(t)!==time)void draw(t);
      }
      raf=requestAnimationFrame(tick);
    }catch(error){fail(error);}
  }
  // Show the opening once it is legible, but never skip its audio or entrance.
  let showingPoster=false;
  function toggle(){
    if(playing){stop();report(time);return;}
    try{
      unlock.remove();playing=true;button.textContent='暂停';
      prepareAudio();
      const start=showingPoster||time>=upper?lower:time;
      showingPoster=false;
      position(start);
      raf=requestAnimationFrame(tick);
    }catch(error){fail(error);}
  }
  function setRate(value){
    if(!Number.isFinite(value)||value<.25||value>4)return;
    const current=playing?clock():time;
    rate=value;rateSel.value=String(rate);
    ref=performance.now()-current*1000/rate;
    for(const {el} of tracks)el.playbackRate=rate;
    if(!drawing)report(time);
  }
  const seek=(t,poster=false)=>{showingPoster=poster;stop();void draw(t);};
  const step=delta=>seek(time+delta/film.fps);
  unlock.onclick=toggle;
  unlock.onkeydown=event=>event.stopPropagation();
  button.onclick=toggle;
  prevBtn.onclick=()=>step(-1);
  nextBtn.onclick=()=>step(1);
  loopBtn.onclick=()=>{loop=!loop;loopBtn.style.background=loop?'#2d5da8':'rgba(255,255,255,.12)';};
  rateSel.onchange=()=>setRate(Number(rateSel.value));
  slider.oninput=()=>{try{position(snap(Number(slider.value)));}catch(error){fail(error);}};
  if(embedded){
    const editStyle=document.createElement('style');
    editStyle.textContent='[data-pixeloop-scene] [data-pixeloop-edit]{cursor:pointer;pointer-events:auto}';
    document.head.append(editStyle);
    document.addEventListener('click',event=>{
      const node=event.target.closest?.('[data-pixeloop-edit]');
      const part=node?.dataset.pixeloopEdit,sceneId=node?.closest('[data-pixeloop-scene]')?.dataset.pixeloopScene;
      if(!sceneId||!['title','lines','asset'].includes(part)){
        if(externalControls&&!event.defaultPrevented&&!event.target.closest?.('a,button,input,select,textarea,video,audio,[contenteditable],[role="button"]')&&
            !window.getSelection()?.toString())toggle();
        return;
      }
      event.preventDefault();
      if(playing){stop();report(time);}
      post({type:'pixeloop:select',sceneId,part});
    },true);
  }
  let parentOrigin;
  window.addEventListener('message',ev=>{
    if(!embedded||ev.source!==window.parent)return;
    if(!parentOrigin){
      if(!(${isPreviewParent.toString()})(ev.origin,location.origin,query.get('proxy')==='1'))return;
      parentOrigin=ev.origin;
    }
    if(ev.origin!==parentOrigin)return;
    const msg=ev.data;if(!msg||typeof msg!=='object')return;
    if(msg.type==='pixeloop:seek'&&Number.isFinite(Number(msg.time))){
      seek(Number(msg.time),msg.poster===true);
    }else if(msg.type==='pixeloop:toggle'){toggle();}
    else if(msg.type==='pixeloop:rate'){setRate(Number(msg.rate));}
    else if(msg.type==='pixeloop:vibe'){
      const root=document.documentElement;
      if(Number.isFinite(Number(msg.energy)))root.style.setProperty('--pl-energy',String(Math.max(0.5,Math.min(2,Number(msg.energy)))));
      if(Number.isFinite(Number(msg.typeScale)))root.style.setProperty('--pl-type-scale',String(Math.max(0.75,Math.min(1.5,Number(msg.typeScale)))));
      if(Number.isFinite(Number(msg.glow)))root.style.setProperty('--pl-glow',String(Math.max(0,Math.min(2,Number(msg.glow)))));
      void draw(time);
    }
  });
  window.addEventListener('keydown',e=>{if(['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName))return;
    if(e.code==='Space'){e.preventDefault();toggle();}
    else if(e.key==='ArrowLeft'){e.preventDefault();step(e.shiftKey?-film.fps:-1);}
    else if(e.key==='ArrowRight'){e.preventDefault();step(e.shiftKey?film.fps:1);}
    else if(e.key==='l'||e.key==='L'){loopBtn.click();}});
  const initialTime=!embedded&&!bounded&&typeof window.pixeloopFrame==='function'&&upper>0.8?0.8:lower;
  void draw(initialTime);}
  if(document.body)init();else document.addEventListener('DOMContentLoaded',init,{once:true});
  })();</script>`;
}

async function spectrumScript(root,timeline,ffmpeg,signal){
  signal?.throwIfAborted();
  const fps=timeline?.fps??30;
  const spectrum=timeline?.audio?.length?await computeAudioSpectrum({
    ffmpeg,root,tracks:timeline.audio,fps,duration:timeline.duration,signal,
  }):null;
  return soundMotionScript(spectrum?.frames??[],fps);
}

export async function buildPreviewDocument(root, { timeline, ffmpeg = 'ffmpeg', assetUrlFor = null, signal, preview = true } = {}) {
  const spectrumHelper=await spectrumScript(root,timeline,ffmpeg,signal);
  const facts = JSON.stringify(timeline.facts).replace(/</g, '\\u003c');
  const audioEvents = JSON.stringify(timeline.audioEvents ?? []).replace(/</g, '\\u003c');
  const cues = JSON.stringify(timeline.avCues ?? {}).replace(/</g, '\\u003c');
  const captions = JSON.stringify(timeline.captionChecks?.cues ?? []).replace(/</g, '\\u003c');
  const responses = JSON.stringify(timeline.soundBindings ?? []).replace(/</g, '\\u003c');
  const replay = timeline.frameMode === 'replay' ? '(' + installFixedStep.toString() + ')(' + timeline.fps + ',' + Math.round(timeline.duration * timeline.fps) + ');' : '';
  let raw = timeline.scenePlan ? scenePage(timeline) : await readFile(join(root, 'index.html'), 'utf8');
  const story=timeline.scenePlan?null:storyViewport(raw);
  const source=story??timeline.sourceViewport;
  const kit = kitClientScript(story?.width??timeline.width, story?.height??timeline.height, timeline.vibe,timeline.actionCamera,timeline.actionBeats,timeline.fps,timeline.typefaces,timeline.sketchVersion);
  const webglGuard = `(()=>{const orig=HTMLCanvasElement.prototype.getContext;const list=[];window.__pixeloopGLContexts=list;HTMLCanvasElement.prototype.getContext=function(type,opts){if(type==='webgl'||type==='webgl2'||type==='experimental-webgl'){const ctx=orig.call(this,type,{preserveDrawingBuffer:true,...(opts||{})});if(ctx&&!list.includes(ctx))list.push(ctx);return ctx;}return orig.call(this,type,opts);};window.__pixeloopFlushGL=()=>{for(const ctx of list){try{if(ctx&&!ctx.isContextLost?.())ctx.finish();}catch{}}};})();`;
  const animAdapter = `(()=>{window.__pixeloopSeekAnimations=t=>{const ms=Math.max(0,Number(t)||0)*1000;if(typeof document!=='undefined'&&typeof document.getAnimations==='function'){for(const anim of document.getAnimations()){try{anim.pause();anim.currentTime=ms;}catch{}}}if(window.gsap?.globalTimeline){try{window.gsap.globalTimeline.pause().time(t);}catch{}}if(window.__timelines&&typeof window.__timelines==='object'){for(const tl of Object.values(window.__timelines)){try{tl?.pause?.();if(typeof tl?.time==='function')tl.time(t);else if(typeof tl?.seek==='function')tl.seek(t);}catch{}}}if(window.lottie&&typeof window.lottie.getRegisteredAnimations==='function'){for(const anim of window.lottie.getRegisteredAnimations()){try{const fr=anim.frameRate||30;anim.goToAndStop(Math.max(0,t*fr),true);}catch{}}}};})();`;

  let assetShim = '';
  if (assetUrlFor) {
    // A query-based desktop route cannot act as a <base>. Use the same relative
    // path rules for parsed markup, dynamically constructed media and fetch().
    function relativeAsset(value, resolve) {
      if (typeof value !== 'string' || !value || /^(?:[a-z][\w+.-]*:|[/?#])/i.test(value)) return value;
      const [, path, query, hash] = /^([^?#]*)(\?[^#]*)?(#.*)?$/.exec(value) ?? [];
      if (!path) return value;
      try {
        const mapped = resolve(decodeURIComponent(path).replace(/^(?:\.\/)+/, ''));
        return mapped + (query ? (mapped.includes('?') ? '&' : '?') + query.slice(1) : '') + (hash ?? '');
      } catch { return value; }
    }
    function installAssetProxy(template, encodeSlashes, relativeAsset) {
      const map = value => relativeAsset(value, path => {
        const encoded = encodeURIComponent(path);
        return template.replace('__PIXEL_ASSET__', encodeSlashes ? encoded : encoded.replace(/%2F/g, '/'));
      });
      const fetch = window.fetch.bind(window);
      window.fetch = (input, init) => fetch(map(input), init);
      function source(el, value) {
        const url = map(value);
        // Opaque-origin images must also remain usable as canvas/WebGL textures.
        if (url !== value && (el instanceof HTMLImageElement || el instanceof HTMLMediaElement)) el.crossOrigin = 'anonymous';
        return url;
      }
      for (const proto of [HTMLImageElement.prototype, HTMLMediaElement.prototype, HTMLSourceElement.prototype, HTMLScriptElement.prototype]) {
        const descriptor = Object.getOwnPropertyDescriptor(proto, 'src');
        if (descriptor?.set) Object.defineProperty(proto, 'src', {
          ...descriptor, set(value) { descriptor.set.call(this, source(this, value)); }
        });
      }
      const set = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function(name, value) {
        return set.call(this, name, /^(?:src|poster|href|xlink:href)$/i.test(name) ? source(this, value) : value);
      };
    }
    const template = assetUrlFor('__PIXEL_ASSET__');
    const encodeSlashes = template.includes('?') && template.indexOf('?') < template.indexOf('__PIXEL_ASSET__');
    assetShim = `(${installAssetProxy.toString()})(${JSON.stringify(template).replace(/</g,'\\u003c')},${encodeSlashes},${relativeAsset.toString()});`;
    const map = value => relativeAsset(value, assetUrlFor);
    const css = text => text.replace(/url\(\s*(["']?)([^'")]+)\1\s*\)/gi,
      (full, q, url) => `url(${q}${map(url.trim())}${q})`);
    // Only rewrite markup, never JS strings, template expressions or setup code.
    const tag = text => text.replace(/(\s)(src|href|xlink:href|poster|style|srcset)\s*=\s*(?:(["'])(.*?)\3|([^\s>]+))/gis,
      (full, space, key, quote, quoted, bare) => {
        const value = quoted ?? bare, name = key.toLowerCase();
        const url = name === 'style' ? css(value) : name === 'srcset'
          ? value.replace(/(^|,\s*)(data:\S+|[^\s,]+)/gi, (_, prefix, src) => prefix + map(src)) : map(value);
        return url === value ? full : `${space}${key}=${quote || '"'}${url}${quote || '"'}`;
      });
    raw = raw.replace(/<!--[\s\S]*?-->|(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)|<[a-z][^>]*>/gi,
      (full, open, name, body, close) => open ? tag(open) + (name.toLowerCase() === 'style' ? css(body) : body) + close
        : full.startsWith('<!--') ? full : tag(full));
  }
  const fonts=!timeline.scenePlan&&timeline.typefaces?'<style>'+filmFontCSS(timeline.typefaces)+'</style>':'';
  const setup = fonts + brandStyle(timeline.palette) + (timeline.vibe ? vibeStyle(timeline.vibe) : '') + `<script>${assetShim}${webglGuard}${animAdapter}${spectrumHelper}${kit}window.pixeloopJoint=${solveJoint.toString()};window.pixeloopBrand=Object.freeze(${JSON.stringify(timeline.palette ?? {})});window.pixeloopFacts=Object.freeze(${facts});window.pixeloopAudioEvents=Object.freeze(${audioEvents});window.pixeloopCues=Object.freeze(${cues});window.pixeloopCaptions=Object.freeze(${captions});window.pixeloopDrawFrame=(${captionRenderer.toString()})((${formatCaption.toString()}),window.pixeloopCaptions,${JSON.stringify(timeline.captionPunctuation ?? 'clean')});(${installSoundBindings.toString()})(${responses});${replay}</script>`;
  const anchor = /<head\b[^>]*>/i.test(raw) ? /<head\b[^>]*>/i : /<html\b[^>]*>/i.test(raw) ? /<html\b[^>]*>/i : /<!doctype\b[^>]*>/i;
  let html = anchor.test(raw) ? raw.replace(anchor, match => match + setup) : setup + raw;
  const fit=source&&(source.width!==timeline.width||source.height!==timeline.height)
    ? `<script>(${installArtworkFit.toString()})(${timeline.width},${timeline.height},${JSON.stringify({width:source.width,height:source.height})},${timeline.captionChecks?.minFontSize??0});</script>` : '';
  const tail=fit+(preview?player(timeline):'');
  if(tail)html=/<\/body>/i.test(html)?html.replace(/<\/body>/i,match=>tail+match):html+tail;
  return html;
}

export async function serveComposition(root, { timeline, preview = false, ffmpeg = 'ffmpeg', signal } = {}) {
  const html = timeline && await buildPreviewDocument(root, { timeline, preview, ffmpeg, signal });
  const server = createServer(async (req,res) => {
    try {
      if (!['GET','HEAD'].includes(req.method) || req.headers.host !== `127.0.0.1:${server.address().port}`) {
        res.writeHead(403).end(); return;
      }
      const parsed = new URL(req.url, 'http://127.0.0.1');
      const path = parsed.pathname === '/' ? 'index.html' : projectPath(decodeURIComponent(parsed.pathname.slice(1)));
      const type = types[extname(path).toLowerCase()];
      if (!type) { res.writeHead(404).end(); return; }
      const source = join(root,path);
      res.setHeader('Content-Type', type);
      res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Content-Security-Policy', `default-src 'none'; connect-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors ${preview?"'self' http://127.0.0.1:* http://localhost:* http://dsh.internal https://dsh.internal":"'none'"}`);
      if (timeline && path === 'index.html') {
        res.writeHead(200).end(req.method==='HEAD' ? undefined : html); return;
      }
      const size = (await stat(source)).size;
      res.setHeader('Accept-Ranges','bytes');
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      const start = range ? Number(range[1]) : 0;
      const end = range?.[2] ? Math.min(Number(range[2]),size-1) : size-1;
      if (range && (start > end || start >= size)) { res.writeHead(416,{'Content-Range':`bytes */${size}`}).end(); return; }
      const headers={'Content-Length':size ? end-start+1 : 0};
      if (range) headers['Content-Range']=`bytes ${start}-${end}/${size}`;
      res.writeHead(range?206:200,headers);
      if (req.method==='HEAD' || !size) res.end();
      else pipeline(createReadStream(source,{start,end}),res,()=>{});
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return { url:`http://127.0.0.1:${server.address().port}/`, close(){server.close();server.closeAllConnections();} };
}

async function browserPort(browser, directory, signal) {
  for (let attempt=0; attempt<200; attempt++) {
    signal.throwIfAborted();
    if (browser.exitCode !== null || browser.signalCode) throw new Error('Chromium 渲染进程提前退出。');
    const header = await readFile(join(directory,'DevToolsActivePort'),'utf8').catch(()=>null);
    if (header) return Number(header.split('\n')[0]);
    await delay(50,undefined,{signal});
  }
  throw new Error('Chromium 在时限内未启动。');
}

async function attach(port, signal) {
  let debuggerUrl;
  for(let attempt=0;attempt<60;attempt++){
    const tabs=await fetch(`http://127.0.0.1:${port}/json/list`,{signal}).then(response=>response.json());
    debuggerUrl=tabs.find(tab=>tab.type==='page'&&tab.webSocketDebuggerUrl)?.webSocketDebuggerUrl;
    if(debuggerUrl)break;
    await delay(50,undefined,{signal});
  }
  if(!debuggerUrl)throw new Error('Chromium 没有提供渲染页面。');
  return connectSocket(debuggerUrl, signal);
}

function glFlags() {
  const mode = String(process.env.PIXELOOP_GL ?? 'auto').toLowerCase();
  if (mode === 'swiftshader' || (mode === 'auto' && process.platform === 'linux' && !existsSync('/dev/dri'))) {
    return ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  }
  return [];
}

const chromeArgs = work => ['--headless=new','--no-first-run','--disable-crash-reporter', ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),'--no-default-browser-check','--disable-background-networking',
  '--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows',
  // Keep CSS gradients and text on the same raster path under GPU pressure.
  // Canvas WebGL and the video encoder retain their own acceleration settings.
  '--disable-gpu-rasterization','--hide-scrollbars','--mute-audio',...glFlags(),'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',`--user-data-dir=${work}`,'about:blank'];

async function startCompositionBrowser(chromium,signal){
  for(let attempt=0;;attempt++){
    signal.throwIfAborted();
    const work=await mkdtemp(join(tmpdir(),'pixeloop-chrome-'));
    let browser,desktop;
    const close=async()=>{
      desktop?.close();
      await stopBrowser(browser);
      await rm(work,{recursive:true,force:true,maxRetries:3});
    };
    try{
      browser=spawn(chromium,chromeArgs(work),{stdio:'ignore',signal});
      browser.on('error',()=>{});
      await once(browser,'spawn',{signal});
      desktop=await attach(await browserPort(browser,work,signal),signal);
      return {desktop,close};
    }catch(error){
      await close();
      signal.throwIfAborted();
      if(['ENOENT','EACCES','EPERM'].includes(error.code))throw missingToolError('chromium',error);
      if(attempt)throw error;
    }
  }
}

// Warm Chromium browser pool: amortizes cold Chrome startup (~1.5s) across
// inspections, blind captures, repair probes, and exports while isolating every
// run in its own disposable CDP BrowserContext and Page target. Each pooled
// browser serves at most one active page at a time so foreground rAF never
// throttles under concurrent Promise.all captures.
const browserPool = new Map();
const MAX_POOLED_BROWSERS = 6;
const BROWSER_IDLE_MS = 30_000;
let poolExitHooked = false;

function hookPoolExit(){
  if(poolExitHooked)return;
  poolExitHooked=true;
  process.once('exit',()=>{
    for(const entries of browserPool.values()){
      for(const entry of entries){
        try{if(entry.browser?.pid&&entry.browser.exitCode===null&&!entry.browser.signalCode)entry.browser.kill();}catch{}
      }
    }
    browserPool.clear();
  });
}

function poolList(chromium){
  let list=browserPool.get(chromium);
  if(!list){list=[];browserPool.set(chromium,list);}
  return list;
}

function removeFromPool(entry){
  const list=browserPool.get(entry.chromium);
  if(!list)return;
  const idx=list.indexOf(entry);
  if(idx>=0)list.splice(idx,1);
  if(!list.length)browserPool.delete(entry.chromium);
}

async function launchPooledBrowser(chromium, signal){
  hookPoolExit();
  const work=await mkdtemp(join(tmpdir(),'pixeloop-chrome-pool-'));
  let browser, control;
  const destroy=async()=>{
    try{control?.close();}catch{}
    browser?.ref?.();
    await stopBrowser(browser);
    await rm(work,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
  };
  try{
    browser=spawn(chromium,chromeArgs(work),{stdio:'ignore'});
    browser.on('error',()=>{});
    await once(browser,'spawn',{signal});
    browser.unref();
    const port=await browserPort(browser,work,signal);
    let versionUrl;
    for(let attempt=0;attempt<40;attempt++){
      const info=await fetch(`http://127.0.0.1:${port}/json/version`,{signal}).then(r=>r.json()).catch(()=>null);
      if(info?.webSocketDebuggerUrl){versionUrl=info.webSocketDebuggerUrl;break;}
      await delay(50,undefined,{signal});
    }
    if(!versionUrl)throw new Error('Chromium 未返回浏览器调试地址。');
    control=await connectSocket(versionUrl,signal,{shared:true});
    const entry={
      chromium, port, browser, control, work, inUse:false, timer:null, dead:false,
      async destroy(){
        if(entry.dead)return;
        entry.dead=true;
        clearTimeout(entry.timer);
        removeFromPool(entry);
        await destroy();
      },
      scheduleIdle(){
        clearTimeout(entry.timer);
        if(entry.inUse||entry.dead)return;
        entry.timer=setTimeout(()=>{void entry.destroy();},BROWSER_IDLE_MS);
        entry.timer.unref?.();
      },
    };
    browser.once('exit',()=>{
      entry.dead=true;
      clearTimeout(entry.timer);
      removeFromPool(entry);
      void rm(work,{recursive:true,force:true,maxRetries:3}).catch(()=>{});
    });
    return entry;
  }catch(error){
    await destroy();
    throw error;
  }
}

async function acquirePooledPage(chromium, signal, root){
  if(process.env.PIXELOOP_DISABLE_BROWSER_POOL==='1')return startCompositionBrowser(chromium,signal);
  for(let attempt=0;attempt<2;attempt++){
    signal.throwIfAborted();
    const list=poolList(chromium);
    let entry=list.find(item=>!item.inUse&&!item.dead&&item.browser.exitCode===null&&!item.browser.signalCode);
    if(!entry){
      if(list.length>=MAX_POOLED_BROWSERS)return startCompositionBrowser(chromium,signal);
      try{
        entry=await launchPooledBrowser(chromium,signal);
        // While launching, another lease may have removed the last idle entry.
        poolList(chromium).push(entry);
      }catch(error){
        if(['ENOENT','EACCES','EPERM'].includes(error.code))throw missingToolError('chromium',error);
        if(signal.aborted)throw error;
        if(attempt===1)return startCompositionBrowser(chromium,signal);
        continue;
      }
    }
    clearTimeout(entry.timer);
    entry.inUse=true;
    entry.owner=resolve(root);
    let browserContextId, targetId, desktop;
    try{
      ({browserContextId}=await entry.control.call('Target.createBrowserContext',{disposeOnDetach:false},{signal}));
      ({targetId}=await entry.control.call('Target.createTarget',{url:'about:blank',browserContextId},{signal}));
      desktop=await connectSocket(`ws://127.0.0.1:${entry.port}/devtools/page/${targetId}`,signal);
      let closed=false;
      const close=async(discard=false)=>{
        if(closed)return;
        closed=true;
        try{desktop?.close();}catch{}
        if(discard)await entry.destroy();
        if(!entry.dead){
          try{
            // Disposing a context also closes its pages. An unresponsive browser
            // must not be offered to the next export.
            await entry.control.call('Target.disposeBrowserContext',{browserContextId},{signal,timeout:3000});
          }catch{await entry.destroy();}
        }
        entry.inUse=false;
        if(entry.retire)await entry.destroy();
        else entry.scheduleIdle();
      };
      return {desktop,close};
    }catch(error){
      try{desktop?.close();}catch{}
      entry.inUse=false;
      await entry.destroy();
      signal.throwIfAborted();
      if(attempt===1)return startCompositionBrowser(chromium,signal);
    }
  }
}

export async function closeCompositionBrowsers(root){
  const owner=typeof root==='string'?resolve(root):null;
  const items=[...browserPool.values()].flat().filter(entry=>
    !owner||entry.owner===owner||entry.owner?.startsWith(owner+sep));
  await Promise.allSettled(items.map(entry=>{
    // Another backend can be using the same directory. Never terminate a lease.
    if(entry.inUse){entry.retire=true;return;}
    return entry.destroy();
  }));
}

async function withCapturePage(options,run){
  const {film,deviceScaleFactor=1,signal,service}=options;
  const pixels=film.width*film.height*deviceScaleFactor**2;
  const weight=Math.max(options.blur?2:1,Math.ceil(pixels/(4096*1080)));
  return captureScheduler.run({group:service,signal,weight,usage:options.usage},()=>runCapturePage(options,run));
}

async function runCapturePage(options, run) {
  const {chromium=availableChromium(),signal}=options;
  for (let attempt=0; ; attempt++) {
    const renderer=attempt===0 ? await acquirePooledPage(chromium,signal,options.root) : await startCompositionBrowser(chromium,signal);
    let started=false,discard=false;
    try {
      const page=await preparePage(renderer.desktop,options);
      started=true;
      return await run(page);
    } catch (error) {
      discard=error instanceof CaptureConnectionError;
      signal.throwIfAborted();
      if(!discard||attempt)throw error;
      if(options.recovery){
        if(!await options.recovery.claim(error,signal,options.part))throw error;
      }else if(started)throw error;
    } finally {
      await renderer.close(discard);
    }
  }
}

async function preparePage(desktop,{service,film,deviceScaleFactor=1,signal,recovery}) {
  const { call }=desktop;
  const origin=new URL(service.url).origin;
  desktop.onEvent(({method,params})=>{
    if (method!=='Fetch.requestPaused') return;
    const requestId=params.requestId;
    const allowed=params.request.url.startsWith(origin+'/') || /^(data|blob):/.test(params.request.url);
    void call(allowed?'Fetch.continueRequest':'Fetch.failRequest',allowed?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(()=>{});
  });
  await call('Fetch.enable',{},{timeout:15000});
  await call('Emulation.setDeviceMetricsOverride',{width:film.width,height:film.height,deviceScaleFactor,mobile:false},{timeout:15000});
  const evaluate=async expression=>{
    // Reserve time for a fresh page within the original inspection deadline.
    // Do not shorten arbitrary user evaluations on non-replayable pages.
    const draw=recovery&&expression.includes('window.pixeloopCapture(');
    const reply=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true},
      draw?{timeout:recovery.used?30000:15000}:undefined);
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? '工程脚本未能执行。');
    return reply.result.value;
  };
  let load=0;
  async function reset(){
    const url=service.url+'?capture='+(++load);
    const {errorText}=await call('Page.navigate',{url},{timeout:30000});
    if(errorText)throw new Error('工程页面加载失败：'+errorText);
    for(let i=0;i<100;i++){
      if(await evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`)) break;
      if(i===99) throw new Error('工程页面加载超时。');
      await delay(50,undefined,{signal});
    }
    await evaluate(`(async()=>{if(Math.abs(devicePixelRatio-${Number(deviceScaleFactor)})>1e-5||innerWidth!==${film.width}||innerHeight!==${film.height})throw new Error('画面视口或像素倍率与导出规格不匹配。');
      await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()));
      (${ensureFrameAuthoring.toString()})();
      const videoFrame=${mediaFrame};
      window.pixeloopCapture=async (t,{subframe=false}={})=>{
        const previous=window.__pixeloopSubframeCapture;
        if(subframe)window.__pixeloopSubframeCapture=true;
        try{window.__pixeloopSeekAnimations?.(t);await window.pixeloopDrawFrame(t);await videoFrame(t);window.__pixeloopFlushGL?.();await new Promise(requestAnimationFrame);}
        finally{if(subframe){if(previous===undefined)delete window.__pixeloopSubframeCapture;else window.__pixeloopSubframeCapture=previous;}}
      };})()`);
  }
  await reset();
  return { call:captureCall(call,signal), evaluate, reset };
}

export async function withCompositionPage({ root, film, chromium, deviceScaleFactor, ffmpeg, recovery, signal=new AbortController().signal }, run) {
  const service=await serveComposition(root,{timeline:film,ffmpeg,signal});
  try {
    return await withCapturePage({root,service,film,chromium,deviceScaleFactor,signal,recovery},run);
  } finally {
    service.close();
  }
}

function installTransparentBackdrops() {
  const attr='data-pixeloop-alpha-backdrop';
  const marked=new Map(), inline=new Map();
  const originalCapture=window.pixeloopCapture;
  const style=document.createElement('style');
  // The attribute scopes the override to structural backdrops, not nested
  // panels, text, canvases, images or other authored foregrounds.
  const selector=value=>`:is(#pixeloop-alpha-override, [${attr}${value?`~="${value}"`:''}]):not(#pixeloop-alpha-override)`;
  style.textContent=`${selector()}{background:none !important}
    ${selector('before')}::before, ${selector('after')}::after {content:none !important}`;
  document.head.append(style);

  function fullFrame(node) {
    const r=node.getBoundingClientRect();
    return r.left<=1&&r.top<=1&&r.right>=innerWidth-1&&r.bottom>=innerHeight-1;
  }
  function mark(node, generated) {
    if(!marked.has(node)){
      marked.set(node,node.getAttribute(attr));
      const parts=['background'];
      for(const part of ['before','after']){
        const pseudo=getComputedStyle(node,'::'+part);
        if(generated||pseudo.content==='""'&&['absolute','fixed'].includes(pseudo.position)&&
            parseFloat(pseudo.width)>=innerWidth-1&&parseFloat(pseudo.height)>=innerHeight-1)parts.push(part);
      }
      node.setAttribute(attr,parts.join(' '));
    }
    // An authored inline !important has priority over the stylesheet.
    for(const [property, value] of [['background-color','transparent'],['background-image','none']]){
      if(node.style.getPropertyPriority(property)!=='important')continue;
      const previous=node.style.getPropertyValue(property);
      if(previous===value)continue;
      if(!inline.has(node))inline.set(node,[]);
      inline.get(node).push([property,previous]);
      node.style.setProperty(property,value,'important');
    }
  }
  function restoreInline() {
    for(const [node,properties] of inline)
      for(const [property,value] of properties)node.style.setProperty(property,value,'important');
    inline.clear();
  }
  function mask() {
    mark(document.documentElement,false);
    mark(document.body,false);
    const stage=document.getElementById('stage');
    if(!stage)return;
    const articles=[...stage.children].filter(node=>node.matches('article'));
    const generated=articles.some(node=>node.hasAttribute('data-pixeloop-scene'));
    if(generated||fullFrame(stage))mark(stage,generated);
    for(const article of articles)
      if(article.hasAttribute('data-pixeloop-scene')||fullFrame(article))mark(article,article.hasAttribute('data-pixeloop-scene'));
  }
  const capture=async (...args)=>{
    restoreInline();
    await originalCapture(...args);
    mask();
  };
  window.__pixeloopRestoreTransparentCapture=()=>{
    restoreInline();
    for(const [node,value] of marked)value===null?node.removeAttribute(attr):node.setAttribute(attr,value);
    style.remove();
    if(window.pixeloopCapture===capture)window.pixeloopCapture=originalCapture;
    delete window.__pixeloopRestoreTransparentCapture;
  };
  window.pixeloopCapture=capture;
  mask();
}

// Each capture owns its override. Restore it even when the frame or encode fails.
export async function enableTransparentCapture({ call, evaluate }) {
  const restore=async()=>{
    try { await evaluate('window.__pixeloopRestoreTransparentCapture?.()').catch(()=>{}); }
    finally { await call('Emulation.setDefaultBackgroundColorOverride',{}).catch(()=>{}); }
  };
  try {
    await evaluate(`(${installTransparentBackdrops.toString()})()`);
    await call('Emulation.setDefaultBackgroundColorOverride',{color:{r:0,g:0,b:0,a:0}});
    return restore;
  } catch(error) {
    await restore();
    throw error;
  }
}

function overlapsRanges(start, end, ranges) {
  if (!ranges?.length) return true;
  return ranges.some(([a, b]) => start < b && end > a);
}

async function verifyBrand(film,evaluate,report,dirtyRanges=null){
  if(!film.palette)return null;
  const checks=[];
  for(const scene of film.scenePlan?.scenes??[]){
    if(dirtyRanges && !overlapsRanges(scene.startFrame,scene.endFrame,dirtyRanges))continue;
    const frame=Math.floor((scene.startFrame+scene.endFrame-1)/2),at=frame/film.fps;
    const actual=await evaluate(`(async()=>{
      await window.pixeloopCapture(${at});
      const node=document.querySelector('[data-pixeloop-scene="'+${JSON.stringify(scene.id)}+'"]');
      const style=getComputedStyle(node);
      const hex=value=>'#'+value.match(/\\d+/g).slice(0,3).map(x=>Number(x).toString(16).padStart(2,'0')).join('');
      return {surface:hex(style.backgroundColor),text:hex(getComputedStyle(node.querySelector('h1')).color),
        accent:style.getPropertyValue('--accent').trim().toLowerCase()};
    })()`);
    const matched=Object.keys(film.palette).every(key=>film.palette[key]===actual[key]);
    checks.push({scene:scene.id,frame,actual,matched});
    if(!matched)report({at,kind:'brand',reason:'镜头「'+scene.title+'」的画面样式与全片品牌色不一致。'});
  }
  return {checks,scope:checks.length?'scene_styles':'authored_picture'};
}

async function verifyVisible(film, evaluate, report, call, speech, reuseTiming=false) {
  const layout=new Map();
  const inkSamples=[];
  const factInk=[];
  const normalize = value=>String(value).replace(/\s+/gu,' ').trim();
  for(const point of film.factChecks){
    const seen=await evaluate(`(async()=>{await window.pixeloopCapture(${point.at});const node=[...document.querySelectorAll('[data-pixeloop-fact]')].find(el=>{
      if(el.dataset.pixeloopFact!==${JSON.stringify(point.marker)})return false;const r=el.getBoundingClientRect(), s=getComputedStyle(el);
      if(r.width<=0||r.height<=0||r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight||s.visibility!=='visible')return false;
      for(let node=el;node;node=node.parentElement){
        const css=getComputedStyle(node);
        if(css.display==='none'||css.contentVisibility==='hidden'||Number(css.opacity)===0)return false;
      }
      return true;
    });
      if(!node)return null;
      const range=document.createRange();range.selectNodeContents(node);
      const rect=range.getBoundingClientRect(),x=Math.max(0,Math.floor(rect.x)),y=Math.max(0,Math.floor(rect.y));
      return {text:node.textContent.trim(),bounds:{x,y,width:Math.min(innerWidth,Math.ceil(rect.right))-x,height:Math.min(innerHeight,Math.ceil(rect.bottom))-y}};
    })()`);
    const visible=seen?.text??null;
    if(visible===null||normalize(visible)!==normalize(film.facts[point.key])) report({
      at:point.at, kind:'fact',
      reason:`${point.at} 秒的「${point.marker}」应显示「${film.facts[point.key]}」，实际为「${visible??'没有可见证据'}」。`,
    });
    else if(seen.bounds.width>=1&&seen.bounds.height>=1){
      const ink=await measureCaptionInk(call,evaluate,seen.bounds,!film.scenePlan,point.marker);
      factInk.push({at:point.at,key:point.key,marker:point.marker,visible:ink.visible});
      if(ink.visible===false)report({at:point.at,kind:'fact',from:Math.max(0,point.at-.5),to:Math.min(film.duration,point.at+.5),
        reason:`${point.at.toFixed(2)} 秒，工程标记「${visible}」在实际合成画面中不可见。`});
    }
  }
  for (const {frame,text,index} of film.captionChecks?.frames??[]) {
    const time = frame / film.fps;
    const cue=film.captionChecks.cues[index];
    const captionIssue=detail=>report({at:time,from:cue.start,to:cue.end,kind:'caption',detail,
      reason:`${time.toFixed(2)} 秒：${detail}`});
    const check=await evaluate(`(async()=>{await window.pixeloopCapture(${time});
      return (${inspectCaption.toString()})(${JSON.stringify(text)},${film.captionChecks.minFontSize});})()`);
    if(check.issue){
      const partial=check.issue==='可见字幕与时间线文字不一致'||check.issue==='字幕中有文字未完整显示';
      if(cue.minReadableSeconds===undefined||!partial)captionIssue(check.issue+'。');
      continue;
    }
    const note=(kind,observation)=>layout.set(`${index}-${kind}`,{at:time,from:cue.start,to:cue.end,kind,text,observation});
    const ink=await measureCaptionInk(call,evaluate,check.bounds,!film.scenePlan);
    inkSamples.push({frame,index,...ink});
    if(ink.visible===false)captionIssue(`实际画面几乎看不见字幕「${text}」，请检查字色、背景和遮挡。`);
    else if(ink.visible===null)note('contrast-playback','取样时背景仍有变化，请播放这段核实字幕是否清晰。');
    else if(ink.weak)note('contrast','字幕与当前画面的色差较低，请在正常播放尺寸核对。');
    if(check.rows>2)note('line-break',`实际画面字幕显示了 ${check.rows} 行。可按短语和真实发声区间重新安排。`);
    if(check.edge<.035)note('safe-area','实际字幕字形靠近画面边缘。请检查在手机和竖屏上的阅读空间。');
  }
  const cues=film.captionChecks?.cues??[];
  let timing;
  if(cues.length&&!reuseTiming){
    const plan=captionTimelinePlan(film,speech);
    const samples=[];
    for(const line of plan){
      // Reuse the renderer clock and media seek. Only the three original ink
      // probes incur screenshot overhead. Ordinary DOM samples need no raster copy.
      const observations=await evaluate(`(async()=>{
        const inspect=${inspectCaption.toString()},visuals=${timelineVisuals.toString()},measure=${measureSubjects.toString()};
        const result=[];
        for(const frame of ${JSON.stringify(line.frames)}){
          const time=frame/${film.fps};await window.pixeloopCapture(time);
          const check=inspect(${JSON.stringify(line.cue.text)},${film.captionChecks.minFontSize});
          result.push({frame,complete:!check.issue,absent:check.absent===true,visuals:visuals(${JSON.stringify(line.visuals)},time,measure)});
        }
        return result;
      })()`);
      for(const probe of inkSamples.filter(p=>p.index===line.index&&p.visible!==true)){
        const point=observations.find(p=>p.frame===probe.frame);
        if(point){point.complete=probe.visible===false?false:null;point.absent=probe.visible===false;}
      }
      for(const probe of factInk.filter(p=>p.at>=line.cue.start&&p.at<line.cue.end)){
        const slot=line.visuals.findIndex(v=>v.kind==='fact'&&v.key===probe.key&&v.marker===probe.marker);
        if(slot<0)continue;
        const visual=line.visuals[slot];
        (visual.ink??=[]).push({at:probe.at,visible:probe.visible});
        if(probe.visible===false){
          const frame=Math.max(line.first,Math.min(line.last,Math.floor(probe.at*film.fps+1e-8)));
          const point=observations.find(p=>p.frame===frame);
          if(point)point.visuals=point.visuals.filter(index=>index!==slot);
        }
      }
      samples.push(observations);
    }
    timing=summarizeCaptionTimeline(plan,samples,film.fps);
    timing.duration=film.duration;
    timing.fps=film.fps;
    linkAdjacentFacts(timing,factInk,film.facts);
    for(const finding of timing.findings)if(finding.level==='fail'&&finding.kind!=='visual-occlusion')report({
      at:finding.from,from:finding.from,to:finding.to,kind:'captionTiming',reason:finding.observation});
  }
  return {policy:captionPolicy,count:cues.length,...(timing&&{timing}),cleaned:cues.filter(cue=>cue.sourceText!==undefined).length,
    findings:[...captionTiming(cues),...layout.values()],inkSamples};
}

function objectVisibility(ids){
  const visible=[];
  for(const id of ids){
    const node=[...document.querySelectorAll('[data-object-id]')].find(item=>item.dataset.objectId===id&&!item.hidden);
    if(!node){visible.push({id,coverage:0});continue;}
    const {x,y,width,height}=node.getBoundingClientRect();
    const path=node.querySelector('.px-joint-object polyline');
    if(path){
      const samples=[0,.25,.5,.75,1].map(position=>{
        const tip=path.getPointAtLength(position*path.getTotalLength()).matrixTransform(path.getScreenCTM());
        return document.elementFromPoint(tip.x,tip.y)?.closest('[data-object-id]')===node;
      });
      visible.push({id,coverage:samples.filter(Boolean).length/samples.length,x:x+width/2,y:y+height/2,width,height});
      continue;
    }
    let hits=0;
    for(const horizontal of [.16,.5,.84]){
      for(const vertical of [.2,.5,.8]){
        const top=document.elementFromPoint(x+width*horizontal,y+height*vertical);
        if(top?.closest('[data-object-id]')===node)hits++;
      }
    }
    const area=Math.max(0,Math.min(x+width,innerWidth)-Math.max(x,0))*
      Math.max(0,Math.min(y+height,innerHeight)-Math.max(y,0));
    const coverage=width&&height?Math.min(hits/9,area/(width*height)):0;
    visible.push({id,coverage,x:x+width/2,y:y+height/2,width,height});
  }
  return visible;
}

async function verifyBoundaries(film,evaluate,report,dirtyRanges=null){
  const links=[];
  for(const scene of film.scenePlan?.scenes??[]){
    if(dirtyRanges && !overlapsRanges(Math.max(0,scene.startFrame-1),scene.endFrame+1,dirtyRanges))continue;
    const previousScene=film.scenePlan.scenes[film.scenePlan.scenes.indexOf(scene)-1];
    const first=previousScene?.continuous,next=scene.continuous;
    if(first&&next&&first.motif===next.motif&&first.to===next.from&&scene.link.type==='cut'){
      const frame=scene.startFrame,at=frame/film.fps;
      // The state at a shared boundary must be identical in both canvases.
      // Exclude DOM copy: headlines can legitimately change here.
      const difference=await evaluate(`(async()=>{
        const plane=document.createElement('canvas');
        plane.width=160;plane.height=90;
        const ctx=plane.getContext('2d',{willReadFrequently:true});
        async function pixels(at){
          await window.pixeloopCapture(at);
          const active=[...document.querySelectorAll('#stage article.continuous')].find(el=>el.style.visibility==='visible');
          const canvas=active?.querySelector('canvas.study-canvas');
          if(!canvas)return;
          ctx.drawImage(canvas,0,0,160,90);
          return ctx.getImageData(0,0,160,90).data;
        }
        const a=await pixels(${(frame-1)/film.fps}),b=await pixels(${at});
        if(!a||!b)return null;
        let count=0;
        for(let i=0;i<a.length;i+=4)
          if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>12)count++;
        return count/(160*90);
      })()`);
      if(difference===null||difference>.004)report({kind:'continuity',at,
        reason:'连续演示在「'+scene.title+'」的开头出现跳变。请核对前后镜头的主体和进度。'});
      links.push({sceneId:scene.id,at,frames:[frame-1,frame],pictureChange:difference});
    }
    const receipt=receiptContinuity(previousScene,scene);
    for(const issue of receipt?.issues??[])report({kind:'continuity',at:scene.startFrame/film.fps,
      reason:'接收镜头「'+scene.title+'」与分流镜头「'+previousScene.title+'」中的同一物件 '+receipt.subject+' 不一致：'+issue+'。'});
    if(scene.link.type==='blend'&&scene.fade){
      const previous=film.scenePlan.scenes[film.scenePlan.scenes.indexOf(scene)-1];
      const blend=await verifyMediaBlend(film,previous,scene,evaluate,report);
      if(blend)links.push(blend);
    }
    if(scene.link.type!=='match')continue;
    const start=scene.startFrame, end=start+scene.link.frames;
    const frames=[...new Set([start-1,start,start+Math.floor((end-start)/3),start+Math.floor((end-start)*2/3),end])];
    const samples=[];
    for(const frame of frames){
      const ids=scene.link.carry.map(id=>frame<start?(scene.link.mapped?.find(pair=>pair.to===id)?.from??id):id);
      const objects=await evaluate(`(async()=>{await window.pixeloopCapture(${frame/film.fps});
        return (${objectVisibility.toString()})(${JSON.stringify(ids)});})()`);
      samples.push({frame,objects});
    }
    for(const [index,id] of scene.link.carry.entries()){
      const previous=samples[0].objects[index], first=samples[1].objects[index];
      const jump=Math.hypot(previous.x-first.x,previous.y-first.y,previous.width-first.width);
      if(samples.some(sample=>sample.objects[index].coverage<2/3)||!Number.isFinite(jump)||jump>2){
        report({kind:'continuity',at:start/film.fps,reason:`${(start/film.fps).toFixed(2)} 秒的接续主体「${id}」被遮挡、离开画面或在切点跳变。`});
      }
    }
    links.push({sceneId:scene.id,at:start/film.fps,objects:scene.link.carry,frames:samples.map(sample=>sample.frame),
      minVisibility:Math.min(...samples.flatMap(sample=>sample.objects.map(object=>object.coverage)))});
  }
  return links;
}

function visibleCopy(limit=45,maxChars=160,full=false) {
  const copy = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode() && copy.length < limit) {
    const text = walker.currentNode.textContent.trim();
    const node = walker.currentNode.parentElement;
    if (!text || !node || node.closest('script, style, template, noscript')) continue;
    let opacity = 1,left=0,top=0,right=innerWidth,bottom=innerHeight;
    for (let parent = node; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if(full&&(style.overflowX!=='visible'||style.overflowY!=='visible')){
        const box=parent.getBoundingClientRect();
        if(style.overflowX!=='visible'){left=Math.max(left,box.left);right=Math.min(right,box.right);}
        if(style.overflowY!=='visible'){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);}
      }
      opacity *= style.display!=='none'&&style.contentVisibility!=='hidden'&&style.visibility==='visible'?Number(style.opacity):0;
      if (opacity < .35) break;
    }
    if (opacity < .35) continue;
    range.selectNodeContents(walker.currentNode);
    const lines=[...range.getClientRects()].filter(r=>r.width>1&&r.height>1);
    if(full&&lines.some(r=>r.left<left-1||r.right>right+1||r.top<top-1||r.bottom>bottom+1))continue;
    if (lines.some(r=>r.left<innerWidth&&r.right>0&&r.top<innerHeight&&r.bottom>0)) {
      copy.push(text.replace(/\s+/gu,' ').slice(0,maxChars));
    }
  }
  return copy;
}

// Project visible line boxes onto a 390 CSS-pixel-wide playback surface.
function phoneType(){
  const seen=new Map();
  const selector='[data-pixeloop-read],[data-pixeloop-caption],[data-pixeloop-fact],article h1,.chart-row strong';
  const range=document.createRange();
  for(const el of document.querySelectorAll(selector)){
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while(walker.nextNode()){
      const leaf=walker.currentNode,text=leaf.data.trim();
      if(!text||leaf.parentElement.closest(selector)!==el)continue;
      let opacity=1,left=0,top=0,right=innerWidth,bottom=innerHeight;
      for(let node=leaf.parentElement;node;node=node.parentElement){
        const css=getComputedStyle(node);
        opacity*=css.display!=='none'&&css.contentVisibility!=='hidden'&&css.visibility==='visible'?Number(css.opacity):0;
        if(opacity<.65)break;
        if(css.overflowX==='visible'&&css.overflowY==='visible')continue;
        const box=node.getBoundingClientRect();
        if(css.overflowX!=='visible'){left=Math.max(left,box.left);right=Math.min(right,box.right);}
        if(css.overflowY!=='visible'){top=Math.max(top,box.top);bottom=Math.min(bottom,box.bottom);}
      }
      if(opacity<.65)continue;
      range.selectNodeContents(leaf);
      const boxes=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0&&r.right>left&&r.left<right&&r.top<bottom&&r.bottom>top);
      if(!boxes.length)continue;
      const pixels=Math.round(3900*Math.min(...boxes.map(r=>r.height))/innerWidth)/10;
      const role=el.hasAttribute('data-pixeloop-caption')?'字幕':'关键信息';
      const key=role+' '+text;
      if(!seen.has(key)||pixels>seen.get(key).pixels)seen.set(key,{text:text.slice(0,100),role,pixels});
    }
  }
  return [...seen.values()].filter(item=>item.pixels<10).sort((a,b)=>a.pixels-b.pixels).slice(0,8);
}

function obscuredCopy(){
  const foreground=[...document.querySelectorAll('[data-object-id]:not([hidden])')].map(node=>node.getBoundingClientRect());
  if(!foreground.length)return [];
  const range=document.createRange(), blocked=[];
  const active=[...document.querySelectorAll('article')].findLast(node=>getComputedStyle(node).visibility==='visible'&&Number(getComputedStyle(node).opacity)>.85);
  for(const text of active?.querySelectorAll('h1, .lines p, .chart-row span, .chart-row strong')??[]){
    range.selectNodeContents(text);
    if([...range.getClientRects()].some(box=>box.width>1&&box.height>1&&foreground.some(object=>{
      const dx=Math.max(0,Math.min(box.right,object.right)-Math.max(box.left,object.left));
      const dy=Math.max(0,Math.min(box.bottom,object.bottom)-Math.max(box.top,object.top));
      return dx*dy>box.width*box.height*.14;
    })))blocked.push(text.textContent.trim().slice(0,72));
  }
  for(const text of document.querySelectorAll('[data-object-id]:not([hidden]) :is(.px-object-label,.px-object-value):not([hidden])')){
    const {x,y,width,height}=text.getBoundingClientRect();
    if(!width||!height)continue;
    const top=document.elementFromPoint(x+width/2,y+height/2);
    if(top?.closest('[data-object-id]')!==text.closest('[data-object-id]')){
      blocked.push(text.textContent.trim().slice(0,72));
    }
  }
  return blocked;
}

async function verifyObjectLayout(film,evaluate,report){
  for(const scene of film.scenePlan?.scenes??[]){
    if(!scene.objects.length)continue;
    const checks=new Set([scene.link.frames,Math.floor(scene.frames/2),scene.frames-1,
      ...scene.objects.flatMap(object=>[object.cueFrame,...object.keyframes.map(pose=>pose.frame)])]);
    const blocked=new Set();
    for(const frame of checks){
      const time=(scene.startFrame+frame)/film.fps;
      const covered=await evaluate(`(async()=>{await window.pixeloopCapture(${time});return (${obscuredCopy.toString()})();})()`);
      for(const text of covered){
        if(blocked.has(text))continue;
        blocked.add(text);
        report({kind:'layout',at:time,reason:`${time.toFixed(2)} 秒：画面对象遮挡「${text}」。`});
      }
    }
  }
}

async function sourcePageSamples(film,evaluate){
  const pages=[];
  for(const scene of film.scenePlan?.scenes??[]){
    if(scene.layout!=='page')continue;
    const frames=[...new Set([scene.startFrame+scene.fade,scene.startFrame+Math.floor(scene.frames/2),scene.endFrame-1])];
    const samples=[];
    for(const frame of frames){
      const time=frame/film.fps;
      const result=await evaluate(`(async()=>{
        await window.pixeloopCapture(${time});
        const scene=[...document.querySelectorAll('[data-pixeloop-scene]')].find(item=>item.dataset.pixeloopScene===${JSON.stringify(scene.id)});
        const image=scene?.querySelector('img');
        if(!image?.naturalWidth||!image.naturalHeight)return null;
        const r=image.getBoundingClientRect();
        const scale=Math.min(r.width/image.naturalWidth,r.height/image.naturalHeight);
        const width=image.naturalWidth*scale,height=image.naturalHeight*scale;
        const left=r.left+(r.width-width)/2,top=r.top+(r.height-height)/2;
        const subtitle=document.querySelector('[data-pixeloop-caption]:not([hidden])')?.getBoundingClientRect();
        const covered=!!subtitle&&subtitle.left<left+width&&subtitle.right>left&&subtitle.top<top+height&&subtitle.bottom>top;
        return {width:Math.round(width),height:Math.round(height),covered,visible:
          getComputedStyle(scene).visibility==='visible'&&Number(getComputedStyle(scene).opacity)>.85&&
          left>=0&&top>=0&&left+width<=innerWidth+.1&&top+height<=innerHeight+.1};
      })()`);
      samples.push({time,...result});
    }
    pages.push({sceneId:scene.id,unit:scene.refs[0]?.unit,title:scene.title,start:scene.startFrame/film.fps,
      end:scene.endFrame/film.fps,samples});
  }
  return pages;
}

export function inspectionTimes(film, requested, budget=12) {
  const count = film.duration * film.fps;
  const automatic = Array.from({length:Math.min(10, count)},(_,i)=>(i+.5)*film.duration/Math.min(10,count));
  const times = requested ?? automatic;
  if (!Array.isArray(times) || !times.length || times.length>budget ||
      times.some(time=>!Number.isFinite(time)||time<0||time>=film.duration)) {
    throw new Invalid(`请指定片内的 1–${budget} 个取证时间点。`);
  }
  return [...new Set(times.map(time=>Math.floor(time*film.fps + 1e-8)))].sort((a,b)=>a-b).map(frame=>frame/film.fps);
}

async function verifyElementIds(evaluate, report) {
  const duplicates=await evaluate(`(()=>{const seen=new Set(), duplicate=new Set();
    for(const el of document.querySelectorAll('[id]')){
      if(!el.id)continue;
      if(seen.has(el.id))duplicate.add(el.id);
      seen.add(el.id);
    }
    return [...duplicate].slice(0,12);
  })()`);
  for(const id of duplicates)report({kind:'structure',reason:`元素 ID「${id}」重复，可能让一个镜头的动画修改另一个镜头。请为它们使用不同 ID。`});
}

function measureSubjects(ids, time, width, height, action=false) {
  const viewAxis=window.pixeloopKit?.threeD?.modelViewAxis;
  const views=[];
  if(action&&typeof viewAxis==='function')for(const canvas of document.querySelectorAll('canvas')){
    const axis=viewAxis(canvas);
    if(!axis||!canvas.checkVisibility?.({opacityProperty:true,visibilityProperty:true}))continue;
    views.push({axis,rect:canvas.getBoundingClientRect()});
  }
  const visible = new Map();
  for (const element of document.querySelectorAll('[data-pixeloop-subject],[data-object-id]')) {
    const id = element.dataset.pixeloopSubject ?? element.dataset.objectId;
    if (!ids.includes(id)) continue;
    const {left, top, right, bottom, width, height} = element.getBoundingClientRect();
    if (width < 2 || height < 2 || right <= 0 || bottom <= 0 || left >= innerWidth || top >= innerHeight) continue;
    const clip = {left:Math.max(0,left),top:Math.max(0,top),right:Math.min(innerWidth,right),bottom:Math.min(innerHeight,bottom)};
    let opacity = 1;
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      opacity *= style.display!=='none'&&style.contentVisibility!=='hidden'&&style.visibility==='visible'?Number(style.opacity):0;
      if(node===element||style.overflowX==='visible'&&style.overflowY==='visible')continue;
      const parent=node.getBoundingClientRect();
      if(style.overflowX!=='visible'){
        clip.left=Math.max(clip.left,parent.left);clip.right=Math.min(clip.right,parent.right);
      }
      if(style.overflowY!=='visible'){
        clip.top=Math.max(clip.top,parent.top);clip.bottom=Math.min(clip.bottom,parent.bottom);
      }
    }
    const visibleWidth=clip.right-clip.left,visibleHeight=clip.bottom-clip.top;
    if (opacity < .35 || visibleWidth < 2 || visibleHeight < 2) continue;
    add(id,[clip.left,clip.top,visibleWidth,visibleHeight],width*height,innerWidth,innerHeight);
  }
  if(typeof window.pixeloopSubjectBounds==='function'){
    const painted=window.pixeloopSubjectBounds(time);
    const plane=document.querySelector('[data-pixeloop-plane]');
    const rect=plane?.getBoundingClientRect();
    for(const id of ids){
      if(visible.has(id)||!painted||!Object.hasOwn(painted,id))continue;
      const bounds=painted[id];
      if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite))continue;
      let [x,y,w,h]=bounds;
      if(rect){
        const scale=rect.width/plane.offsetWidth;
        x=rect.left+x*scale;y=rect.top+y*scale;w*=scale;h*=scale;
      }
      if(w<2||h<2)continue;
      const left=Math.max(x,rect?.left??0),top=Math.max(y,rect?.top??0);
      const clippedW=Math.min(x+w,rect?.right??width)-left,clippedH=Math.min(y+h,rect?.bottom??height)-top;
      if(clippedW<2||clippedH<2)continue;
      add(id,[left,top,clippedW,clippedH],w*h,width,height);
    }
  }
  function add(id,[left,top,w,h],area,viewportWidth,viewportHeight){
    const round=value=>Math.round(value*1000)/1000;
    const box=[left/viewportWidth,top/viewportHeight,w/viewportWidth,h/viewportHeight].map(round);
    if(!visible.has(id))visible.set(id,[]);
    const x=(box[0]+box[2]/2)*innerWidth,y=(box[1]+box[3]/2)*innerHeight;
    const matching=views.filter(({rect:r})=>x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom);
    visible.get(id).push({box,inFrame:round(w*h/area),...(matching.length===1&&{viewAxis:matching[0].axis})});
  }
  return Object.fromEntries(visible);
}

// Measures mid-motion text collisions and foreground visual occupancy ("Safe means Flat").
function frameCraftAudit() {
  const boxes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode() && boxes.length < 40) {
    const text = walker.currentNode.textContent.trim();
    const el = walker.currentNode.parentElement;
    if (!text || !el || el.closest('script,style,template,noscript')) continue;
    let opacity = 1;
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      opacity *= s.display !== 'none' && s.contentVisibility !== 'hidden' && s.visibility === 'visible' ? Number(s.opacity) : 0;
      if (opacity < 0.35) break;
    }
    if (opacity < 0.35) continue;
    range.selectNodeContents(walker.currentNode);
    const rect = range.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2 || rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) continue;
    boxes.push({ el, text: text.slice(0, 48), left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, area: rect.width * rect.height });
  }
  const collisions = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const dx = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
      const dy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      const overlap = dx * dy;
      if (overlap > Math.min(a.area, b.area) * 0.22) {
        collisions.push({ first: a.text, second: b.text });
        if (collisions.length >= 6) break;
      }
    }
    if (collisions.length >= 6) break;
  }
  // Visual occupancy: union bounding area of visible text + media + graphic elements.
  const vw = Math.max(1, innerWidth), vh = Math.max(1, innerHeight);
  let fgArea = 0;
  for (const b of boxes) {
    const cw = Math.max(0, Math.min(vw, b.right) - Math.max(0, b.left));
    const ch = Math.max(0, Math.min(vh, b.bottom) - Math.max(0, b.top));
    fgArea += cw * ch;
  }
  for (const el of document.querySelectorAll('img,video,canvas,svg,.px-window,.px-film-object,.bar,.lane-card')) {
    let opacity = 1;
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      opacity *= s.display !== 'none' && s.contentVisibility !== 'hidden' && s.visibility === 'visible' ? Number(s.opacity) : 0;
      if (opacity < 0.35) break;
    }
    if (opacity < 0.35) continue;
    const r = el.getBoundingClientRect();
    const cw = Math.max(0, Math.min(vw, r.right) - Math.max(0, r.left));
    const ch = Math.max(0, Math.min(vh, r.bottom) - Math.max(0, r.top));
    if (cw > 2 && ch > 2 && cw * ch < vw * vh * 0.96) fgArea += cw * ch;
  }
  return { collisions, occupancy: Math.min(1, Number((fgArea / (vw * vh)).toFixed(3))) };
}

function buildQualityScorecard({ issues, phoneSmall, collisions, avgOccupancy, captionFindings, lint }) {
  const clampScore = n => Math.max(0, Math.min(100, Math.round(n)));
  const readability = clampScore(100 - phoneSmall.length * 14 - (captionFindings?.length ?? 0) * 8);
  const layoutIssues = issues.filter(i => ['layout', 'continuity', 'structure'].includes(i.kind)).length;
  const layout = clampScore(100 - layoutIssues * 18 - collisions.length * 15);
  const presence = avgOccupancy < 0.08 ? 55 : avgOccupancy < 0.14 ? 76 : avgOccupancy > 0.92 ? 84 : 96;
  const timingIssues = issues.filter(i => ['captionTiming', 'seek', 'caption'].includes(i.kind)).length;
  const timing = clampScore(100 - timingIssues * 20);
  const craft = clampScore(100 - (lint?.errors?.length ?? 0) * 25 - (lint?.warnings?.length ?? 0) * 8 - (lint?.performanceHints?.length ?? 0) * 6);
  const overall = clampScore(readability * 0.22 + layout * 0.24 + presence * 0.18 + timing * 0.18 + craft * 0.18);
  return {
    overall,
    axes: { readability, layout, presence, timing, craft },
    avgOccupancy: Number(avgOccupancy.toFixed(3)),
    flatWarning: avgOccupancy < 0.12,
    midMotionCollisions: collisions.slice(0, 8),
    lintSummary: {
      errors: lint?.errors?.length ?? 0,
      warnings: lint?.warnings?.length ?? 0,
      performanceHints: lint?.performanceHints?.length ?? 0,
    },
  };
}

// A whole-film review may include several dozen proof frames. Keep the
// usual interactive deadline for a few samples, and bound batch work too.
export function inspectionTimeoutMs(samples,scale=1){
  const extra=Number.isInteger(samples)?Math.max(0,samples-12):0;
  return Math.min(180_000,45_000+extra*(Number(scale)===2?1250:650));
}

export async function inspectComposition({ root, chromium, ffmpeg, scale=1, times, sampleBudget, signal, saveImage, directionProbes = [], speech, storyPlan }) {
  signal = AbortSignal.any([AbortSignal.timeout(inspectionTimeoutMs(times?.length,scale)), ...(signal?[signal]:[])]);
  if(![1,2].includes(Number(scale)))throw new Invalid('取证倍率仅支持 1 或 2。');
  const [film, lint] = await Promise.all([readTimeline(root), lintComposition(root)]);
  const points = inspectionTimes(film, times, sampleBudget);
  const result=await withCompositionPage({ root, chromium, ffmpeg, signal, film, recovery:captureRecovery(), deviceScaleFactor:Number(scale) }, async ({ call, evaluate, reset }) => {
    const issues = [...(film.musicIssues??[])];
    await verifyActionSounds(film,evaluate,issue=>issues.push(issue));
    const seekChecks=await verifyFrameSeeking({call,evaluate,reset},film,
      directionProbes.length?directionProbes.map(item=>item.at):points,issue=>issues.push(issue));
    await verifyElementIds(evaluate, issue=>issues.push(issue));
    const brandReview=await verifyBrand(film,evaluate,issue=>issues.push(issue));
    const captionReview=await verifyVisible(film,evaluate,issue=>issues.push(issue),call,speech);
    const chartReview=await verifyCharts(film,evaluate,issue=>issues.push(issue));
    const continuity=await verifyBoundaries(film,evaluate,issue=>issues.push(issue));
    const presentationReview=await verifyPresentations(film,evaluate,issue=>issues.push(issue));
    const operationReview=await verifyOperationScenes(film,evaluate,issue=>issues.push(issue));
    await verifyObjectLayout(film,evaluate,issue=>issues.push(issue));
    const motionChecks=await verifyObjectMotion(film,evaluate,issue=>issues.push(issue));
    const sourcePages=await sourcePageSamples(film,evaluate);
    const samples = [];
    const artwork=[],labels=[];
    const photos=new Map(),subjects=[];
    const groups = Object.groupBy(directionProbes, probe=>Math.min(Math.round(film.duration*film.fps)-1,
      Math.floor(probe.at*film.fps+1e-8)));
    async function observe(frame,seek){
      const probes=groups[frame];
      if(!probes)return;
      const at=Number(frame)/film.fps;
      const ids=JSON.stringify([...new Set(probes.map(probe=>probe.subject))]);
      const action=probes.some(p=>p.check==='action');
      const {boxes,positions}=await evaluate(`(async()=>{
        if(${seek})await window.pixeloopCapture(${at});
        return {boxes:(${measureSubjects.toString()})(${ids},${at},${film.width},${film.height},${action}),
          positions:${action}?(${readPositions.toString()})(${ids},${at}):{}};
      })()`);
      for(const probe of probes){
        const observations=Object.hasOwn(boxes,probe.subject)?boxes[probe.subject]:[];
        subjects.push({...probe,sampledAt:at,boxes:observations.map(item=>item.box),inFrame:observations.map(item=>item.inFrame),
          ...(probe.check==='action'&&observations[0]?.viewAxis&&{viewAxis:observations[0].viewAxis}),
          ...(probe.check==='action'&&Object.hasOwn(positions,probe.subject)&&positions[probe.subject])});
      }
      delete groups[frame];
    }
    const phoneReadings=new Map(),titleChecks=[];
    const midMotionCollisions=[];
    const occupancies=[];
    for (const time of points) {
      const stageFrame=Math.round(time*film.fps);
      const subject=storyPlan?.shots.find(s=>s.startFrame<=stageFrame&&s.endFrame>stageFrame)?.actionContract?.track?.id;
      const seek=storyPlan?'('+sampleReadouts.toString()+')('+time+')':'window.pixeloopCapture('+time+')';
      const {text,small,craft,picture,titles,marks}=await evaluate(`(async()=>{const marks=await ${seek};return {marks:${storyPlan?'marks':'null'},titles:window.pixeloopTitleChecks??[],text:(${visibleCopy.toString()})(),small:(${phoneType.toString()})(),craft:(${frameCraftAudit.toString()})(),picture:${storyPlan ? '(' + sampleStoryCanvas.toString() + ')('+JSON.stringify(subject??null)+')' : 'null'}};})()`);
      if(Array.isArray(titles))for(const check of titles.slice(0,12))titleChecks.push({...check,at:time});
      if(picture)artwork.push({time,...picture});
      if(storyPlan)labels.push({time,marks});
      for(const item of small){
        const key=item.role+' '+item.text;
        if(!phoneReadings.has(key)||item.pixels<phoneReadings.get(key).pixels)phoneReadings.set(key,{...item,at:time});
      }
      if(craft?.collisions?.length){
        for(const c of craft.collisions)midMotionCollisions.push({at:time,...c});
      }
      if(Number.isFinite(craft?.occupancy))occupancies.push(craft.occupancy);
      const image = await call('Page.captureScreenshot',{format:'jpeg',quality:72,fromSurface:true,clip:{
        x:0,y:0,width:film.width,height:film.height,scale:Math.min(1,640/film.width),
      }});
      const frame=Math.round(time*film.fps);
      if(groups[frame]?.some(p=>p.check==='action'))photos.set(time,image.data);
      if(groups[frame])await observe(frame,false);
      samples.push({time,text,image:Buffer.from(image.data,'base64')});
    }
    const readouts=readoutChanges(labels);
    const stageMotion=artwork.length ? storySignals(artwork,storyPlan) : null;
    // A held reaction or a deliberate still ending can be legitimate. Only
    // flag a fully sampled film in which every shot is a succession of stills.
    if (stageMotion?.length === storyPlan?.shots.length && stageMotion?.length &&
        stageMotion.every(row=>row.samples>=4 && row.moving===0)) {
      issues.push({kind:'staticArtwork',reason:'遮掉文字后，整片各镜头内的抽样画面都没变化。请让主体演出过程和结果，再检查整片。'});
    }
    const avgOccupancy=occupancies.length?occupancies.reduce((a,b)=>a+b,0)/occupancies.length:0.35;
    const scorecard=buildQualityScorecard({
      issues,phoneSmall:[...phoneReadings.values()],collisions:midMotionCollisions,avgOccupancy,
      captionFindings:captionReview?.findings,lint,
    });
    for(const frame of Object.keys(groups))await observe(frame,true);
    subjects.sort((a,b)=>a.sampledAt-b.sampledAt);
    const actionPixels=await measureActionPixels(call,photos,subjects,film.fps);
    return {
      ...(actionPixels.length&&{actionPixels}),
      ...(readouts.length&&{readouts}),
      ...(stageMotion?.length&&{stageMotion}),
      scale:Number(scale),...(film.soundBindings?.length&&{soundBindingReview:await evaluate('window.pixeloopSoundUsage()')}),
      duration:film.duration,issues,samples,seekChecks,phoneReview:{width:390,small:[...phoneReadings.values()],...(titleChecks.length&&{titleChecks})},scorecard,lint,...(brandReview&&{brandReview}),facts:film.facts,continuity,sourcePages,captionReview,...(chartReview.length&&{chartReview}),
      ...(subjects.length&&{subjects}),...(operationReview.length&&{operationReview}),...(presentationReview.length&&{presentationReview}),
      audio:film.audio.map(({start,duration})=>({start,duration})),
      expectedCaptions:film.captionChecks?.cues??[],...(motionChecks.length&&{motionChecks}),
    };
  });
  // Publish only after the full page succeeds, including all motion checks.
  for(const [index,sample] of result.samples.entries()){
    signal.throwIfAborted();
    sample.image=await saveImage(sample.image,index);
  }
  return result;
}

// Runs only on a disposable audience-review page. Keep text boxes in layout so
// their removal cannot move the object whose action the viewer must identify.
function maskAudienceText(allowCanvas){
  const style=document.createElement('style'),changed=[];
  style.textContent='*,*::before,*::after,*::placeholder,*::first-letter,*::first-line,*::marker{-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important}svg text,svg tspan,svg textPath{opacity:0!important}';
  document.head.append(style);
  function set(node,property,value){
    const old=node.style.getPropertyValue(property),priority=node.style.getPropertyPriority(property);
    changed.push(()=>old?node.style.setProperty(property,old,priority):node.style.removeProperty(property));
    node.style.setProperty(property,value,'important');
  }
  window.pixeloopRestoreAudiencePicture=()=>{for(const restore of changed)restore();style.remove();delete window.pixeloopRestoreAudiencePicture;};
  let geometry=false,opaque=false,raster=false;
  for(const node of document.querySelectorAll('body,body *')){
    const tag=node.localName.toLowerCase();
    if(['script','style','defs','title'].includes(tag))continue;
    if(node.ownerSVGElement&&['text','tspan','textpath'].includes(tag)){set(node,'opacity','0');continue;}
    if(Array.from(node.childNodes).some(child=>child.nodeType===3&&child.textContent.trim())){
      set(node,'-webkit-text-fill-color','transparent');set(node,'-webkit-text-stroke-color','transparent');set(node,'text-shadow','none');
    }
    const r=node.getBoundingClientRect();
    if(r.width<1||r.height<1||r.right<=0||r.bottom<=0||r.left>=innerWidth||r.top>=innerHeight)continue;
    let visible=true;
    for(let el=node;el;el=el.parentElement){
      const computed=getComputedStyle(el);
      if(computed.visibility==='hidden'||computed.opacity==='0'||computed.display==='none'){visible=false;break;}
    }
    if(!visible)continue;
    const paint=getComputedStyle(node);
    if(paint.backgroundClip.includes('text')){set(node,'background-image','none');set(node,'background-color','transparent');}
    if(allowCanvas&&tag==='canvas'){geometry=true;raster=true;continue;}
    if(['img','canvas','video','object','embed','iframe','image','input','textarea','select','use','foreignobject'].includes(tag)||
       node.shadowRoot||[paint,getComputedStyle(node,'::after'),getComputedStyle(node,'::before')].some(p=>p.backgroundImage.includes('url(')||p.content.startsWith('url('))){
      opaque=true;continue;
    }
    if(node.ownerSVGElement&&['path','rect','circle','ellipse','polyline','polygon','line'].includes(tag)||
       r.width>=4&&r.height>=4&&r.width*r.height<innerWidth*innerHeight*.85&&
       (paint.backgroundColor!=='rgba(0, 0, 0, 0)'||parseFloat(paint.borderTopWidth)>0))geometry=true;
  }
  return {geometry,opaque,raster};
}

// Only called in a separate viewer page. Labels remain at their measured
// positions. Text painted into the bitmap must not give away the answer.
function maskStageLettering(){
  const surface=document.querySelector('[data-story-clock] canvas');
  const context=surface?.getContext('2d');
  if(!context)return false;
  context.fillText=context.strokeText=()=>{};
  return true;
}

export async function captureAudienceAction({root,film,chromium,phaseTimes,contactAt,signal,saveImage,allowCanvas=false,measuredStage=false,dense=false}){
  const stages=phaseTimes.map(at=>Math.round(at*film.fps));
  if(stages.length!==3||stages.some((frame,i)=>!Number.isInteger(frame)||frame<0||frame>=Math.round(film.duration*film.fps)||i>0&&frame<=stages[i-1]))
    throw new Invalid('动作盲看需要三个递增的片内时点。');
  const [first,action,last]=stages;
  const steps=dense?4:2;
  const between=(a,b)=>Array.from({length:steps},(_,i)=>Math.round(a+i*(b-a)/steps));
  const contact=Math.round(contactAt*film.fps);
  const context=!measuredStage&&contact!==action&&contact>=first&&contact<=last?
    [contact-1,contact,contact+1].filter(f=>f>=first&&f<=last):[];
  const frames=[...new Set([...between(first,action),...between(action,last),last,...context])].sort((a,b)=>a-b);
  const timer=AbortSignal.any([AbortSignal.timeout(45000),...(signal?[signal]:[])]);
  return withCompositionPage({root,film,chromium,signal:timer},async({call,evaluate,reset})=>{
    let geometry=false,opaque=false,raster=false;
    // The page is discarded (or reset before the full sweep). Restore the
    // previous mask before seeking, then apply the next mask in one round trip.
    const mask='('+maskAudienceText.toString()+')('+Boolean(allowCanvas)+')';
    const hide=measuredStage?'if(!('+maskStageLettering.toString()+')())return null;':'';
    let masked=false;
    async function snapshot(frame){
      const restore=masked?'window.pixeloopRestoreAudiencePicture();':'';
      const result=await evaluate(`(async()=>{${restore}${hide}await window.pixeloopCapture(${frame/film.fps});return ${mask};})()`);
      if(!result)return null;
      masked=true;
      geometry||=result.geometry;opaque||=result.opaque;raster||=result.raster;
      if(opaque)return null;
      const capture=await call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
      return Buffer.from(capture.data,'base64');
    }
    const hashes=new Map(),images=[];
    for(const frame of frames){
      const image=await snapshot(frame);
      if(!image)return null;
      hashes.set(frame,createHash('sha256').update(image).digest('hex'));
      images.push(await saveImage(image,images.length));
    }
    if(!geometry)return null;
    const stageFramesDiffer=new Set(stages.map(f=>hashes.get(f))).size>1;
    let staticInterval=false,continuousFrames=0;
    if(new Set(hashes.values()).size===1&&last-first<120){
      await reset();
      masked=false;
      const expected=hashes.get(first);
      for(let frame=first;frame<=last;frame++){
        const image=await snapshot(frame);
        if(!image)return null;
        continuousFrames++;
        if(createHash('sha256').update(image).digest('hex')!==expected)break;
        if(frame===last)staticInterval=true;
      }
    }
    return {frames:frames.map(f=>f/film.fps),images,proof:{textMasked:!raster,...(raster&&{raster:true}),legibleContext:true,stageFramesDiffer,
      staticInterval,continuousFrames,from:first/film.fps,to:(last+1)/film.fps}};
  });
}

// Keep room for both sides of a comparison and interactive playback.
let splitCaptures=0;
export async function captureRepairFrames(options){
  const {film,scope,signal,onFrame}=options;
  const timer=AbortSignal.any([AbortSignal.timeout(240_000),...(signal?[signal]:[])]);
  const probes=scope.probes;
  const recovery=captureRecovery();
  const serial=()=>captureRepairSlice({...options,timer,recovery});
  if(scope.confirmFrames||!scope.fullResolution||probes.length<72||splitCaptures>=2||
      availableParallelism()<8||totalmem()<15*1024**3||film.width*film.height>2560*1440)return serial();
  const mid=Math.floor(probes.length/2);
  const cancel=new AbortController();
  const joined=AbortSignal.any([timer,cancel.signal]);
  const counts=[0,0];
  // Sample the seam twice, once after playback and once on a clean page.
  // On state-dependent artwork discard the split and replay in order.
  const split=(part,index)=>captureRepairSlice({...options,recovery,timer:joined,
    scope:{...scope,probes:part,illustration:index?scope.illustration.filter(f=>f!==probes[mid]):scope.illustration},
    onFrame:n=>{counts[index]=n-index;if(n>index)onFrame?.(counts[0]+counts[1]);}});
  splitCaptures++;
  try{
    const jobs=[split(probes.slice(0,mid+1),0),split(probes.slice(mid),1)];
    let parts;
    try{parts=await Promise.all(jobs);}
    catch(error){cancel.abort();await Promise.allSettled(jobs);throw error;}
    const [left,right]=parts;
    if(left.at(-1).digest!==right[0].digest)return await serial();
    return left.concat(right.slice(1));
  }finally{splitCaptures--;}
}

async function captureRepairSlice({root,film,chromium,scope,timer,saveImage,onFrame,recovery}){
  const illustrated=new Set(scope.illustration);
  let reported=0;
  const batch=await withCompositionPage({root,film,chromium,signal:timer,recovery},async({call,evaluate})=>{
    const results=[];
    const clip={x:0,y:0,width:film.width,height:film.height,scale:scope.fullResolution?1:Math.min(1,480/film.width)};
    for(const frame of scope.probes){
      timer.throwIfAborted();
      await evaluate(`window.pixeloopCapture(${frame/film.fps})`);
      const capture=scope.fullResolution?{format:'png',optimizeForSpeed:true}:{format:'jpeg',quality:88};
      const snap=async()=>Buffer.from((await call('Page.captureScreenshot',{...capture,fromSurface:true,clip})).data,'base64');
      let bytes=await snap();
      if(!results.length){
        // A new surface can still contain the pre-seek compositor frame.
        const confirmed=await snap();
        if(!confirmed.equals(bytes)){
          bytes=await snap();
          if(!confirmed.equals(bytes))throw new Invalid('同一时刻的画面仍在变化，请检查动画是否按影片时间绘制。');
        }
      }
      const digest=createHash('sha256').update(bytes).digest('hex');
      if(illustrated.has(frame)){
        const expected=(scope.targets??[]).filter(t=>t.frame===frame&&t.expectedText).map(t=>t.expectedText);
        const {text,matched}=await evaluate(`(()=>{
          const read=(${visibleCopy.toString()}),expected=${JSON.stringify(expected)};
          if(!expected.length)return {text:read()};
          const lines=read(Infinity,Infinity,true),compact=s=>s.normalize('NFKC').replace(/\\s+/gu,'');
          const content=compact(lines.join(' '));
          return {text:lines.slice(0,45).map(s=>s.slice(0,160)),matched:expected.filter(s=>content.includes(compact(s)))};
        })()`);
        const illustration=scope.fullResolution?Buffer.from((await call('Page.captureScreenshot',{
          format:'jpeg',quality:88,fromSurface:true,clip:{...clip,scale:Math.min(1,480/film.width)},
        })).data,'base64'):bytes;
        const selected=(scope.targets??[]).filter(t=>t.frame===frame&&t.region);
        const regions=selected.length?await regionEvidence(call,bytes.toString('base64'),selected):undefined;
        results.push({frame,digest,text,...(regions&&{regions}),...(matched&&{matched}),image:illustration});
      }else results.push({frame,digest});
      if(scope.confirmFrames?.has(frame))results.at(-1).pixels=await decodedFrameDigest(call,bytes,film);
      if(results.length>reported){reported=results.length;onFrame?.(reported);}
    }
    return results;
  });
  for(const item of batch)if(item.image){
    timer.throwIfAborted();
    item.image=await saveImage(item.image);
  }
  return batch;
}

const qualityProfiles = Object.freeze({
  draft: { jpegQuality: 78, crf: '24', preset: 'ultrafast', bitrate: '4M' },
  standard: { jpegQuality: 92, crf: '18', preset: 'fast', bitrate: '10M' },
  high: { png: true, crf: '15', preset: 'medium', bitrate: '18M' },
  ultra: { png: true, crf: '13', preset: 'slow', bitrate: '35M' },
});

const hwEncoderCache = new Map();

export async function detectHardwareEncoders(ffmpeg = 'ffmpeg') {
  if (hwEncoderCache.has(ffmpeg)) return hwEncoderCache.get(ffmpeg);
  const found = { h264: null, prores: null, encoders: [] };
  try {
    const { stdout } = await exec(ffmpeg, ['-hide_banner', '-encoders'], { timeout: 8000, maxBuffer: 2 * 1024 * 1024 });
    const has = name => new RegExp(`\\b${name}\\b`).test(stdout);
    const candidates = process.platform === 'darwin'
      ? ['h264_videotoolbox', 'hevc_videotoolbox', 'prores_videotoolbox']
      : ['h264_nvenc', 'h264_qsv', 'h264_vaapi'];
    for (const c of candidates) if (has(c)) found.encoders.push(c);
    if (process.platform === 'darwin') {
      if (has('h264_videotoolbox')) found.h264 = 'h264_videotoolbox';
      if (has('prores_videotoolbox')) found.prores = 'prores_videotoolbox';
    } else if (has('h264_nvenc')) {
      found.h264 = 'h264_nvenc';
    } else if (has('h264_qsv')) {
      found.h264 = 'h264_qsv';
    }
  } catch {}
  hwEncoderCache.set(ffmpeg, found);
  return found;
}

async function resolveVideoCodecArgs({ ffmpeg, profile, width, height, fps, signal, quality = 'standard', hardwareAcceleration = 'off' }) {
  const mode = String(hardwareAcceleration ?? process.env.PIXELOOP_HWACCEL ?? 'off').toLowerCase();
  const useHw = mode === 'if-possible' || mode === 'required' || (mode === 'auto' && quality === 'draft');
  if (useHw) {
    const hw = await detectHardwareEncoders(ffmpeg);
    if (hw.h264) {
      const args=['-c:v', hw.h264,'-b:v',profile.bitrate,'-pix_fmt','yuv420p'];
      // An encoder listed by a build may not run on this device or at the
      // requested resolution. Probe one frame before committing the job.
      try{
        await exec(ffmpeg,['-nostdin','-v','error','-f','lavfi','-i',`color=size=${width}x${height}:rate=${fps}`,
          '-frames:v','1',...args,'-f','null','-'],{timeout:8000,signal});
        return {encoder:hw.h264,args};
      }catch{
        signal.throwIfAborted();
        if(mode==='required')throw new Invalid(`${hw.h264} 无法编码 ${width}×${height}，请降低输出尺寸或改用软件编码。`);
      }
    }
    if (mode === 'required') throw new Invalid('当前环境未检测到可用的硬件视频编码器（VideoToolbox / NVENC / QSV）。');
  }
  return {
    encoder: 'libx264',
    args: ['-c:v', 'libx264', '-crf', profile.crf, '-preset', profile.preset, '-threads:v','4','-pix_fmt', 'yuv420p'],
  };
}

const ceilingDbtp=-1.5;
const studioMaster={target:-17, maxGain:12, limit:-2.3};
const loudnorm=`loudnorm=I=-14:TP=${ceilingDbtp}:LRA=11`;

function buildAudioMixArgs(tracks, loudness, duration, gainDb=0, limitDb=ceilingDbtp) {
  if (!tracks.length) return [];
  const base = audioMix(tracks, 1);
  if (loudness === 'broadcast' || loudness === 'studio') {
    // Keep the dynamics of an original score. A delivery trim uses one
    // constant gain for the entire film, after speech and action rides.
    const normalization=loudness==='broadcast'?`,highpass=f=28,${loudnorm}`:'';
    // audioMix pads indefinitely. End it before loudnorm's analysis window,
    // and keep limiter look-ahead from shifting the AAC track.
    const filter=`${base};[a]atrim=duration=${duration}${normalization},volume=${gainDb}dB,`+
      `alimiter=limit=${limitDb}dB:attack=5:release=50:level=0:latency=1,aresample=48000[anorm]`;
    return ['-filter_complex',filter,'-map','[anorm]','-c:a','aac','-b:a','192k'];
  }
  return ['-filter_complex', base, '-map', '[a]', '-c:a', 'aac', '-b:a', '160k'];
}

async function measureAac(ffmpeg,path,signal,studio){
  if(studio){
    const {stderr}=await exec(ffmpeg,['-nostdin','-hide_banner','-nostats','-xerror','-i',path,
      '-map','0:a:0','-af','ebur128=peak=true:framelog=verbose','-f','null','-'],{signal});
    const {lufs,truePeakDbtp}=masterLevels(stderr);
    return {lufs,truePeakDbtp};
  }
  // input_* measures the decoded delivery bitstream, not the filter's
  // predicted output. JSON retains hundredths and distinguishes silence.
  const {stderr}=await exec(ffmpeg,['-nostdin','-hide_banner','-nostats','-xerror','-i',path,
    '-map','0:a:0','-af',`${loudnorm}:print_format=json`,'-f','null','-'],{signal});
  const report=JSON.parse(stderr.match(/\{\s*"input_i"\s*:[^}]*\}/)?.[0]??'{}');
  const metric=value=>{
    if(value==='-inf')return null;
    if(!Number.isFinite(Number(value)))throw new Error('无法测量 AAC 输出响度。');
    return Number(value);
  };
  return {lufs:metric(report.input_i),truePeakDbtp:metric(report.input_tp)};
}

async function verifyAac({ffmpeg,output,signal,tracks,sources,film,duration,mode,initialGain}){
  const studio=mode==='studio',targetLufs=studio?studioMaster.target:-14;
  const gainLimit=studio?studioMaster.maxGain:24;
  const initial=await measureAac(ffmpeg,output,signal,studio);
  let measured=initial,corrections=0,gainDb=initialGain,limitDb=studio?studioMaster.limit:ceilingDbtp;
  const overPeak=()=>measured.truePeakDbtp!==null&&measured.truePeakDbtp>ceilingDbtp;
  const offTarget=()=>measured.lufs!==null&&Math.abs(measured.lufs-targetLufs)>.5;
  while(corrections<3&&(overPeak()||offTarget())){
    if(overPeak())limitDb=Math.max(-20,limitDb+ceilingDbtp-measured.truePeakDbtp-.35);
    if(offTarget()){
      const nextGain=Math.max(-24,Math.min(gainLimit,gainDb+targetLufs-measured.lufs));
      if(nextGain===gainDb&&!overPeak())break;
      gainDb=nextGain;
    }
    const work=await mkdtemp(join(dirname(output),'.pixeloop-aac-'));
    try{
      const corrected=join(work,'corrected.mp4');
      // Always remix the original audio and copy H.264; never cascade AAC.
      const mix=buildAudioMixArgs(tracks,mode,duration,gainDb.toFixed(2),limitDb.toFixed(2));
      await muxPicture({ffmpeg,inputs:['-i',output],sources,mix,film,duration,output:corrected,signal});
      measured=await measureAac(ffmpeg,corrected,signal,studio);
      signal.throwIfAborted();
      await rename(corrected,output);
      corrections++;
    }finally{await rm(work,{recursive:true,force:true});}
  }
  if(overPeak())throw new Invalid(`AAC 成片真峰值 ${measured.truePeakDbtp} dBTP 超出 ${ceilingDbtp} dBTP。`,409);
  const compliant=measured.lufs!==null&&!offTarget()&&measured.truePeakDbtp!==null;
  return {source:'decoded-aac',...(studio&&{mode,gainDb:+gainDb.toFixed(2)}),targetLufs,ceilingDbtp,toleranceLu:.5,...measured,corrections,compliant,
    ...(corrections&&{initial}),...(!compliant&&{reason:measured.lufs===null?'below-gate-or-too-short':'peak-limited'})};
}

export function normalizeMotionBlur(mb) {
  if (!mb || mb === 'off') return null;
  if (mb === true || mb === 'on') return { samples: 4, shutterAngle: 180 };
  if (typeof mb === 'object' && !Array.isArray(mb)) {
    const samples = Math.max(2, Math.min(8, Math.round(Number(mb.samples) || 4)));
    const shutterAngle = Math.max(45, Math.min(360, Number(mb.shutterAngle) || 180));
    return { samples, shutterAngle };
  }
  return null;
}

export function motionBlurFilter(samples, fps) {
  const weights=Array.from({length:samples},(_,i)=>(0.5+0.5*Math.sin(Math.PI*(i+0.5)/samples)).toFixed(3)).join(' ');
  // tmix looks backwards. Only the last subframe of each group has exactly
  // that exposure's samples in its history (including at the first frame).
  return `tmix=frames=${samples}:weights='${weights}',select='eq(mod(n,${samples}),${samples-1})',settb=1/${fps},setpts=N`;
}

async function writeVideo({ffmpeg,args,signal,produce}) {
  const encoder=spawn(ffmpeg,args,{signal,stdio:[produce?'pipe':'ignore','ignore','pipe']});
  const finished=new Promise(resolve=>encoder.once('close',resolve));
  let stderr='';
  encoder.stderr.on('data',data=>{stderr=(stderr+data).slice(-2000);});
  encoder.on('error',()=>{});
  encoder.stdin?.on('error',()=>{});
  try {
    await once(encoder,'spawn',{signal}).catch(error=>{throw missingToolError('ffmpeg',error);});
    if(produce){
      await produce(data=>{
        signal.throwIfAborted();
        if(encoder.exitCode!==null||encoder.stdin.destroyed)throw new Error(stderr||'视频编码提前结束。');
        return new Promise((resolve,reject)=>encoder.stdin.write(Buffer.isBuffer(data)?data:Buffer.from(data,'base64'),error=>
          error?reject(new Error(stderr||'视频编码提前结束。',{cause:error})):resolve()));
      });
      encoder.stdin.end();
    }
    const code=await finished;
    signal.throwIfAborted();
    if(code!==0)throw new Error(stderr||'视频编码失败。');
  } finally {
    // FFmpeg can still be blocked reading image2pipe after SIGTERM; close our
    // side of that pipe before waiting for a failed or aborted encode to exit.
    encoder.stdin?.destroy();
    if(encoder.exitCode===null&&!encoder.signalCode)encoder.kill();
    await finished;
  }
}

const videoFlags=['-nostdin','-y','-hide_banner','-v','error'];
const trackClock=fps=>['-video_track_timescale',String(fps*1000)];

async function encodeFrameRange({ call, evaluate, film, ffmpeg, startFrame, count, output, sources=[], mix=[], duration, profile, videoCodecArgs, motionBlur, squarePixels=false, signal, onFrame, onStill }) {
  const subSamples=motionBlur?.samples??1;
  const holds=motionBlur?[]:stillRanges(film);
  const capture=profile.png?{format:'png',optimizeForSpeed:true}:{format:'jpeg',quality:profile.jpegQuality};
  // Chromium screenshots are full-range RGB or JPEG (601 coefficients).
  // Convert samples as well as tagging the stream: some hardware players
  // expand full-range AVC a second time, clipping light and dark colors.
  const filters=[`scale=in_range=full:out_range=tv:${profile.png?'':'in_color_matrix=bt601:'}out_color_matrix=bt709`,'format=yuv420p'];
  if(motionBlur)filters.push(motionBlurFilter(subSamples,film.fps));
  if(squarePixels)filters.push('setsar=1');
  const args=[...videoFlags,'-f','image2pipe','-framerate',String(film.fps*subSamples),'-threads:v','2','-vcodec',profile.png?'png':'mjpeg','-i','pipe:0',
    ...sources,'-map','0:v:0','-vf',filters.join(','),...(motionBlur?['-r',String(film.fps)]:[]),
    ...mix,...videoCodecArgs,'-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
    ...trackClock(film.fps),'-movflags','+faststart',
    ...(duration===undefined?[]:['-t',String(duration)]),output];
  await writeVideo({ffmpeg,args,signal,produce:async write=>{
    let held,holdEnd=-1;
    for(let i=0;i<count;i++){
      if(startFrame+i<holdEnd){
        await write(held);
        onStill?.();
        onFrame?.();
        continue;
      }
      for(let s=0;s<subSamples;s++){
        // A half-open exposure within the current frame cannot sample either
        // side of a hard cut. With blur off, keep the exact integer frame clock.
        const offset=motionBlur?(s+.5)/subSamples*(motionBlur.shutterAngle/360):0;
        const t=(startFrame+i+offset)/film.fps;
        await evaluate(`window.pixeloopCapture(${t}${motionBlur?',{subframe:true}':''})`);
        const shot=await call('Page.captureScreenshot',{...capture,fromSurface:true,captureBeyondViewport:false});
        holdEnd=holds.find(r=>r.start<=startFrame+i&&startFrame+i<r.end)?.end??-1;
        held=holdEnd>0?Buffer.from(shot.data,'base64'):null;
        await write(held??shot.data);
      }
      onFrame?.();
    }
  }});
}

export function planIncrementalSegments(first, end, dirtyRanges) {
  if (!Array.isArray(dirtyRanges) || !dirtyRanges.length) return null;
  const clamped = dirtyRanges
    .map(r => Array.isArray(r) ? [Math.max(first, Math.floor(r[0])), Math.min(end, Math.ceil(r[1]))] : null)
    .filter(r => r && r[1] > r[0])
    .sort((a, b) => a[0] - b[0]);
  if (!clamped.length) return null;
  const merged = [];
  for (const [s, e] of clamped) {
    if (merged.length && s <= merged.at(-1)[1]) merged.at(-1)[1] = Math.max(merged.at(-1)[1], e);
    else merged.push([s, e]);
  }
  const segments = [];
  let cursor = first;
  let dirtyFrames = 0;
  let reusedFrames = 0;
  for (const [s, e] of merged) {
    if (s > cursor) {
      segments.push({ kind: 'reuse', start: cursor, end: s, count: s - cursor });
      reusedFrames += s - cursor;
    }
    segments.push({ kind: 'render', start: s, end: e, count: e - s });
    dirtyFrames += e - s;
    cursor = e;
  }
  if (cursor < end) {
    segments.push({ kind: 'reuse', start: cursor, end, count: end - cursor });
    reusedFrames += end - cursor;
  }
  const total = end - first;
  if (!dirtyFrames || reusedFrames < Math.max(12, Math.floor(total * 0.2))) return null;
  return { segments, dirtyFrames, reusedFrames };
}

async function probeVideo(ffprobe,path,signal,hash=false) {
  const {stdout}=await exec(ffprobe,['-v','error','-select_streams','v:0','-show_streams',
    ...(hash?['-show_data_hash','sha256']:[]),'-of','json',path],{signal})
    .catch(error=>{throw missingToolError('ffprobe',error);});
  return JSON.parse(stdout).streams[0];
}

function matchesPicture(video,film,frames) {
  return video?.codec_name==='h264'&&['yuv420p','yuvj420p'].includes(video.pix_fmt)&&
    video.width===film.width&&video.height===film.height&&
    video.avg_frame_rate===`${film.fps}/1`&&Number(video.nb_frames)===frames&&Number(video.start_pts)===0&&
    [undefined,'N/A','0:1','1:1'].includes(video.sample_aspect_ratio)&&
    !video.side_data_list?.some(data=>data.side_data_type==='Display Matrix');
}

async function usableSource(ffprobe,path,film,frames,signal) {
  if(typeof path!=='string'||!existsSync(path))return null;
  try {
    const stream=await probeVideo(ffprobe,path,signal);
    if(matchesPicture(stream,film,frames))return {path,stream};
  } catch {
    signal.throwIfAborted();
  }
  return null;
}

function losslessSegmentArgs(stream) {
  const fullRange=stream.pix_fmt==='yuvj420p'||stream.color_range==='pc';
  const chroma={left:0,center:1,topleft:2,top:3,bottomleft:4,bottom:5}[stream.chroma_location]??0;
  const colorArgs=[['color_space','colorspace'],['color_transfer','color_trc'],['color_primaries','color_primaries'],
    ['chroma_location','chroma_sample_location']].flatMap(([field,flag])=>
    stream[field]&&!['unknown','unspecified'].includes(stream[field])?['-'+flag,stream[field]]:[]);
  // Keep the source's native YUV range: newer FFmpeg builds can preserve the
  // full-range JPEG samples in H.264, converting those to TV range loses values.
  // Pin H.264's chroma siting in the SPS: libx264 otherwise takes it from the
  // frame on newer FFmpeg, and JPEG vs decoded H.264 can advertise different siting.
  return ['-c:v','libx264','-threads:v','4','-preset','ultrafast','-qp','0','-bf','0','-pix_fmt',fullRange?'yuvj420p':'yuv420p',
    '-color_range',fullRange?'pc':'tv',...colorArgs,'-x264-params',`chromaloc=${chroma}`];
}

class IncompatibleReuse extends Error {}

function renderQueue(items,workers,run) {
  let next=0;
  return Array.from({length:Math.min(items.length,workers)},()=>async signal=>{
    while(next<items.length){
      signal.throwIfAborted();
      await run(items[next++],signal);
    }
  });
}

async function runRenderGroup(tasks,outerSignal) {
  const controller=new AbortController();
  const signal=AbortSignal.any([outerSignal,controller.signal]);
  // A failed worker stops its siblings, but let subprocesses and pages finish
  // cleanup before closing the shared server or removing their working files.
  await Promise.allSettled(tasks.map(async task=>{
    try { await task(signal); }
    catch(error) { controller.abort(error); }
  }));
  outerSignal.throwIfAborted();
  controller.signal.throwIfAborted();
}

async function muxPicture({ffmpeg,inputs,sources,mix,film,duration,output,signal}) {
  await writeVideo({ffmpeg,signal,args:[...videoFlags,...inputs,...sources,'-map','0:v:0',...mix,'-c:v','copy',
    ...trackClock(film.fps),'-movflags','+faststart','-t',String(duration),output]});
}

async function verifyShard({ffmpeg,ffprobe,seg,film,signal}){
  const stream=await probeVideo(ffprobe,seg.file,signal,true);
  if(!matchesPicture(stream,film,seg.count)||!stream.extradata_hash||
      stream.time_base!==`1/${film.fps*1000}`||Number(stream.duration_ts)!==seg.count*1000)return false;
  const {stdout}=await exec(ffmpeg,['-nostdin','-v','error','-xerror','-err_detect','explode',
    '-nostats','-progress','pipe:1','-threads:v','2','-i',seg.file,'-map','0:v:0','-fps_mode','passthrough','-f','null','-'],{signal});
  return Number([...stdout.matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1])===seg.count;
}

async function writeSegmentedPicture({
  pieces, reuse, workers, pageOptions, expectedFilm, checkpoint, ffmpeg, ffprobe, sources, mix, duration, output,
  profile, videoCodecArgs, motionBlur, signal, onProgress,
}) {
  const {film}=pageOptions;
  const checkFilm=expectedFilm??film;
  const work=await mkdtemp(join(tmpdir(),'pixeloop-segments-'));
  let resumedFrames=0,stillFrames=0;
  const usage={active:0,peak:0};
  try {
    const segments=pieces.map((piece,i)=>{
      const name=`segment-${i}.mp4`;
      return {...piece,name,file:join(work,name)};
    });
    const codec=reuse&&!reuse.copyGops?losslessSegmentArgs(reuse.stream):videoCodecArgs;
    if(reuse?.copyGops){
      // Recover independent packets by frame number. Preflight every piece
      // before opening render workers. Encodes without the expected IDR grid
      // (including older exports) fall back to the ordinary full export.
      try{
        await writeVideo({ffmpeg,signal,args:[...videoFlags,'-xerror','-i',reuse.path,'-map','0:v:0','-an','-c:v','copy',
          '-f','segment','-segment_frames',segments.slice(1).map(s=>s.start).join(','),
          '-reset_timestamps','1','-avoid_negative_ts','disabled',join(work,'original-%d.mp4')]});
        for(const [i,seg] of segments.entries()){
          const name='original-'+i+'.mp4',file=join(work,name);
          const video=await probeVideo(ffprobe,file,signal);
          if(!matchesPicture(video,checkFilm,seg.count))return {workersUsed:0,resumedFrames};
          if(seg.kind==='reuse')Object.assign(seg,{file,name});
        }
      }catch(error){
        signal.throwIfAborted();
        throw new IncompatibleReuse('无法按原编码分段。',{cause:error});
      }
    }
    const toRender=segments.filter(seg=>seg.kind==='render');
    let done=0;
    const bump=(amount=1)=>onProgress(done+=amount);
    const queue=[...toRender,...segments.filter(seg=>seg.kind==='reuse')];
    await runRenderGroup(renderQueue(queue,workers,async (seg,workerSignal)=>{
      if(seg.kind==='reuse'){
        if(reuse.copyGops){bump(seg.count);return;}
        try {
          await writeVideo({ffmpeg,signal:workerSignal,args:[...videoFlags,'-xerror','-noautorotate','-i',reuse.path,
            '-map','0:v:0','-an','-vf',`trim=start_frame=${seg.start}:end_frame=${seg.end},settb=1/${film.fps},setpts=N,setsar=1`,
            '-r',String(film.fps),...codec,...trackClock(film.fps),seg.file]});
        } catch(error) {
          workerSignal.throwIfAborted();
          throw new IncompatibleReuse('无法读取可复用的帧段。',{cause:error});
        }
        bump(seg.count);
        return;
      }
      if(await checkpoint?.restore(seg,()=>verifyShard({ffmpeg,ffprobe,seg,film:checkFilm,signal:workerSignal}),workerSignal)){
        resumedFrames+=seg.count;
        bump(seg.count);
        return;
      }
      workerSignal.throwIfAborted();
      // Each attempt owns a private, uncommitted segment. FFmpeg closes
      // before a retry truncates the file. Count the same frames only once.
      let credited=0;
      await withCapturePage({...pageOptions,usage,signal:workerSignal,part:{start:seg.start,count:seg.count}},async page=>{
        let written=0,held=0;
        await encodeFrameRange({...page,film,ffmpeg,startFrame:seg.start,count:seg.count,output:seg.file,profile,
          videoCodecArgs:codec,motionBlur,squarePixels:!!reuse&&!reuse.copyGops,signal:workerSignal,
          onFrame:()=>{if(++written>credited){credited=written;bump();}},onStill:()=>held++});
        stillFrames+=held;
      });
      workerSignal.throwIfAborted();
      await checkpoint?.publish(seg);
    }),signal);

    // The concat demuxer cannot safely splice different H.264 parameter sets
    // into an MP4. Check extradata, color/geometry and packet duration first.
    // Probe independent files concurrently but compare signatures in timeline
    // order. A failed probe must settle its siblings before file removal.
    const probes=new Map();
    await runRenderGroup(renderQueue(segments,Math.min(3,workers),async (seg,workerSignal)=>{
      probes.set(seg,await probeVideo(ffprobe,seg.file,workerSignal,true));
    }),signal);
    let signature;
    for(const seg of segments){
      const v=probes.get(seg);
      if(!matchesPicture(v,checkFilm,seg.count)||!v.extradata_hash||v.time_base!==`1/${film.fps*1000}`||
          Number(v.duration_ts)!==seg.count*1000)return {workersUsed:0,resumedFrames};
      const current=JSON.stringify([v.extradata_hash,v.pix_fmt,v.sample_aspect_ratio,v.has_b_frames,v.color_range,
        v.color_space,v.color_primaries,v.color_transfer,v.chroma_location]);
      if(signature!==undefined&&signature!==current)return {workersUsed:0,resumedFrames};
      signature=current;
    }
    const manifest=join(work,'concat.txt');
    // Use differences of absolute, rounded boundaries to avoid accumulating
    // MP4 millisecond duration rounding (notably at 24, 30 and 120 fps).
    const micros=frame=>Math.round((frame-segments[0].start)*1e6/film.fps);
    await writeFile(manifest,segments.map(seg=>
      `file ${seg.name}\nduration ${((micros(seg.end)-micros(seg.start))/1e6).toFixed(6)}\n`).join(''));
    await muxPicture({ffmpeg,inputs:['-f','concat','-i',manifest],sources,mix,film,duration,output,signal});
    return {workersUsed:Math.max(1,usage.peak),resumedFrames,stillFrames};
  } catch(error) {
    if(error instanceof IncompatibleReuse)return {workersUsed:0,resumedFrames};
    throw error;
  } finally {
    await rm(work,{recursive:true,force:true}).catch(()=>{});
  }
}

// Independent from a caller's synchronous wait: a UHD render must be allowed
// to finish in the background after a short CLI or desktop request returns.
export function renderTimeoutMs({width,height,fps,duration},scale=1,blur=null){
  const pixels=width*height*scale**2;
  const frameBudget=100+Math.min(1200,Math.ceil(100*pixels/(1920*1080)));
  return Math.min(7200000,Math.max(300000,60000+Math.ceil(duration*fps)*frameBudget*(blur?.samples??1)));
}

export async function renderComposition({
  root,output,chromium=availableChromium(),ffmpeg='ffmpeg',ffprobe='ffprobe',audio,signal,progress,reviewRange,videoSource,outline,recovery=captureRecovery(),
  incremental,independentPieces=false,reuseTiming=false,quality='standard',workers='auto',hardwareAcceleration='off',loudness='off',motionBlur=null,audioMixMode='full',scale=1,resumeDir=null,renderEnvironment,
}) {
  signal?.throwIfAborted();
  const rawFilm=await readTimeline(root);
  const outputScale=Number(scale);
  if(![1,2].includes(outputScale))throw new Invalid('视频物理缩放倍率仅支持 1 或 2。');
  const outWidth=rawFilm.width*outputScale,outHeight=rawFilm.height*outputScale;
  const mixMode=String(audioMixMode??'full').toLowerCase();
  const film=mixMode==='plate'
    ?{...rawFilm,captionChecks:undefined,...(rawFilm.scenePlan&&{scenePlan:{...rawFilm.scenePlan,
      scenes:rawFilm.scenePlan.scenes.map(s=>({...s,caption:'',cues:[],captionPages:undefined}))}})}
    :rawFilm;
  const expectedFilm={...film,width:outWidth,height:outHeight};
  if(!reviewRange&&film.musicIssues?.length)throw new Invalid(film.musicIssues[0].reason,409);
  const blur=normalizeMotionBlur(motionBlur);
  if(blur&&film.frameMode==='replay')throw new Invalid('固定步进（replay）画面不支持运动模糊，请关闭运动模糊。');
  const profile=qualityProfiles[quality]??qualityProfiles.standard;
  const hardwareMode=String(hardwareAcceleration??'off').toLowerCase();
  const totalFrames=Math.round(film.duration*film.fps);
  const first=reviewRange?.first??0,end=reviewRange?.end??totalFrames;
  const frames=end-first;
  if(!Number.isInteger(first)||!Number.isInteger(end)||first<0||frames<1||end>totalFrames)
    throw new Invalid('审看片段的帧范围超出时间线。');
  const duration=frames/film.fps;
  signal=AbortSignal.any([AbortSignal.timeout(renderTimeoutMs({...film,duration},outputScale,blur)),...(signal?[signal]:[])]);
  const videoCodec=await resolveVideoCodecArgs({ffmpeg,profile,quality,hardwareAcceleration:hardwareMode,
    width:outWidth,height:outHeight,fps:film.fps,signal});
  const baseTracks=(audio==='silent'||mixMode==='plate')?[]:reviewRange?sliceAudio(film.audio,first/film.fps,end/film.fps):film.audio;
  const tracks=mixMode==='sfx-only'?baseTracks.filter(t=>!['music','bgm'].includes(String(t.role??'').toLowerCase())):baseTracks;
  if(audio==='required'&&!tracks.length)throw new Invalid('交付需要音轨，但工程没有安排音频片段。');
  // A review excerpt or a stem export must not be normalized independently.
  const autoMix=!reviewRange&&mixMode==='full'&&tracks.length&&film.soundReview?.studio;
  const delivery=autoMix&&loudness==='off'?'studio':loudness;
  const levels=delivery==='studio'?await measureMaster({root,tracks,duration,ffmpeg,signal}):null;
  const initialGain=levels?.lufs!=null?Math.max(-24,Math.min(studioMaster.maxGain,studioMaster.target-levels.lufs)):0;
  const sources=audioInputs(root,tracks),mix=buildAudioMixArgs(tracks,delivery,duration,initialGain,levels?studioMaster.limit:ceilingDbtp);

  const capacity=await planWorkers({workers,limit:MAX_POOLED_BROWSERS,width:outWidth,height:outHeight,lossless:profile.png,blur});
  const cpu=videoCodec.encoder==='libx264';
  const canReuse=!reviewRange&&!blur&&cpu;
  // The caller supplies verified content/quality provenance for this prior
  // export. A naked video path must not bypass a requested hardware/blur mode.
  const previous=canReuse&&hardwareMode==='off'?await usableSource(ffprobe,videoSource,expectedFilm,frames,signal):null;
  const direct=previous&&/\blibx264\b/.test(previous.stream.tags?.encoder??'')?previous:null;
  const planned=!direct&&canReuse&&film.frameMode!=='replay'
    ?planIncrementalSegments(first,end,incremental?.dirtyRanges):null;
  const prior=planned?await usableSource(ffprobe,incremental?.source,expectedFilm,frames,signal):null;
  // Never splice an older full-range export together with video-range edits.
  const incPlan=prior?.stream.color_range==='tv'&&prior.stream.color_space==='bt709'?planned:null;

  let actualWorkers=1,incrementalSummary,resumedFrames=0,stillFrames=0,checkpoint,replayedFromStart=false,lastReported=0;
  const onProgress=done=>{
    if(done<frames&&(lastReported===0||done-lastReported>=Math.max(4,Math.floor(film.fps/2)))){
      lastReported=done;
      progress?.(done,frames);
    }
  };
  const service=await serveComposition(root,{timeline:film,ffmpeg,signal});
  const pageOptions={root,service,film,chromium,deviceScaleFactor:outputScale,signal,blur,recovery};
  async function verifyPicture(dirty=null) {
    await withCapturePage({...pageOptions,part:{checking:true}},async ({call,evaluate,reset})=>{
      replayedFromStart=false;
      const reject=issue=>{throw new Invalid(issue.reason,409);};
      if(!reviewRange||first>0){
        const samples=reviewRange?[Math.floor((first+end-1)/2)/film.fps]
          :dirty?dirty.map(([start,end])=>Math.floor((start+end-1)/2)/film.fps):inspectionTimes(film);
        await verifyFrameSeeking({call,evaluate,reset},film,samples,reviewRange?()=>{replayedFromStart=true;}:reject);
      }
      if(!reviewRange){
        if(audio!=='silent'&&mixMode!=='plate')await verifyActionSounds(film,evaluate,reject);
        await verifyElementIds(evaluate,reject);
        await verifyBrand(film,evaluate,reject,dirty);
        await verifyVisible(film,evaluate,reject,call,undefined,reuseTiming&&outputScale===1);
        await verifyCharts(film,evaluate,reject);
        await verifyBoundaries(film,evaluate,reject,dirty);
        await verifyObjectLayout(film,evaluate,reject);
        await verifyObjectMotion(film,evaluate,reject);
      }
    });
  }
  const encodeOptions={film,expectedFilm,ffmpeg,ffprobe,output,sources,mix,duration,profile,videoCodecArgs:videoCodec.args,motionBlur:blur,signal};
  try {
    await verifyPicture(incPlan?.segments.filter(seg=>seg.kind==='render').map(seg=>[seg.start,seg.end]));
    if(blur&&replayedFromStart)throw new Invalid('必须逐帧重放的画面不支持运动模糊，请关闭运动模糊。');
    if(direct){
      await muxPicture({...encodeOptions,inputs:['-i',direct.path]});
    }else{
      if(incPlan){
        const pieces=incPlan.segments.flatMap(seg=>seg.kind==='render'?renderPieces(seg):[seg]);
        const segOut=await writeSegmentedPicture({...encodeOptions,pieces,reuse:{...prior,copyGops:incremental.copyGops},workers:capacity,pageOptions,onProgress});
        if(segOut.workersUsed){
          actualWorkers=segOut.workersUsed;
          stillFrames=segOut.stillFrames;
          incrementalSummary={reusedFrames:incPlan.reusedFrames,renderedFrames:incPlan.dirtyFrames,workers:segOut.workersUsed};
        }else await verifyPicture();
      }
      if(!incrementalSummary){
        const canSplit=cpu&&!replayedFromStart&&film.frameMode!=='replay';
        if(canSplit&&resumeDir)checkpoint=await openPictureCheckpoint({
          root,output,resumeDir,film,tools:[chromium,ffmpeg,ffprobe],environment:renderEnvironment,
          options:{capturePolicy,quality,outputScale,hardwareMode,videoCodec,profile,blur,first,end,audio,mixMode,loudness,gl:glFlags()},
        });
        const pieces=renderPieces({start:first,end});
        // A later copy edit needs the same independently decodable pieces
        // even when this export only has one page available.
        const segOut=canSplit&&(checkpoint||(independentPieces||capacity>1)&&pieces.length>1)?await writeSegmentedPicture({
          ...encodeOptions,pieces,workers:capacity,pageOptions,checkpoint,onProgress,
        }):{workersUsed:0,resumedFrames:0};
        if(segOut.workersUsed){
          actualWorkers=segOut.workersUsed;
          resumedFrames=segOut.resumedFrames;
          stillFrames=segOut.stillFrames;
        }
        else await withCapturePage(pageOptions,async page=>{
          if(replayedFromStart){
            for(let frame=0;frame<first;frame++)await page.evaluate(`window.pixeloopCapture(${frame/film.fps})`);
          }
          let done=0;
          stillFrames=0;
          await encodeFrameRange({...encodeOptions,...page,startFrame:first,count:frames,onFrame:()=>onProgress(++done),onStill:()=>stillFrames++});
        });
      }
    }
  } finally {
    service.close();
  }

  const loudnessReport=tracks.length&&['broadcast','studio'].includes(delivery)
    ?await verifyAac({ffmpeg,output,signal,tracks,sources,film,duration,mode:delivery,initialGain}):null;
  // Checking dialogue in the encoded output is independent of automatic
  // mastering. A user-set gain must survive the delivery unchanged.
  const checkSpeech=!reviewRange&&mixMode==='full'&&tracks.length&&film.soundReview?.speech.length;
  const soundReview=autoMix||checkSpeech ? await reviewSoundDelivery({root,tracks,ffmpeg,output,signal,duration,review:film.soundReview}) : null;
  // MP4 stores the packet count in the stream header. decodeAndMeasure
  // below verifies every decoded frame and audio sample with -xerror.
  const {stdout}=await exec(ffprobe,['-v','error','-show_streams','-show_format','-of','json',output],{signal})
    .catch(error=>{throw missingToolError('ffprobe',error);});
  const media=JSON.parse(stdout);
  const video=media.streams.find(track=>track.codec_type==='video');
  const sound=media.streams.find(track=>track.codec_type==='audio');
  if(video?.codec_name!=='h264'||video.width!==outWidth||video.height!==outHeight||Number(video.nb_frames)!==frames||
      video.avg_frame_rate!==`${film.fps}/1`||!(Math.abs(Number(media.format.duration)-duration)<=1/film.fps)||
      Boolean(sound)!==Boolean(tracks.length)||sound&&(sound.codec_name!=='aac'||sound.channels!==2||
        Number(sound.sample_rate)!==48000||!(Math.abs(Number(sound.duration)-duration)<=.025)))throw new Error('成片规格验收失败。');
  const scenes=film.scenePlan?.scenes??(outline?.fps===film.fps&&outline.duration===film.duration?outline.shots:undefined);
  const rhythm=await decodeAndMeasure({ffmpeg,output,signal,first,frames,fps:film.fps,scenes,audio:!!sound,format:video});
  signal.throwIfAborted();
  progress?.(frames,frames);
  signal.throwIfAborted();
  await checkpoint?.accepted();
  const mediaChecks={rhythm,width:outWidth,height:outHeight,logicalWidth:film.width,logicalHeight:film.height,scale:outputScale,duration,fps:film.fps,frames,audio:!!sound,decode:true,
    captureFormat:profile.png?'png':'jpeg',...(stillFrames>0&&{stillFrames}),
    quality,codec:video.codec_name,encoder:videoCodec.encoder,loudness,...(loudnessReport&&{loudnessReport}),...(soundReview&&{soundReview}),workers:actualWorkers,...(direct&&{videoReused:true}),
    ...(resumedFrames>0&&{resumedFrames}),...(incrementalSummary&&{incremental:incrementalSummary}),...(sound&&{audioChannels:sound.channels})};
  return reviewRange?{...mediaChecks,from:first/film.fps,to:end/film.fps,...(replayedFromStart&&{replayedFromStart})}:{...mediaChecks,
    visibleFactChecks:film.factChecks.length,...(film.captionChecks&&{visibleCaptionChecks:film.captionChecks.frames.length})};
}

// Check the frame count and alpha format for ProRes 4444 in MOV or VP9 in WebM.
async function verifyTransparentVideo({ffmpeg,ffprobe,path,codec,film,frames,signal}) {
  const {stdout:probe}=await exec(ffprobe,['-v','error','-count_frames','-select_streams','v:0','-show_streams','-of','json',path],{signal})
    .catch(error=>{throw missingToolError('ffprobe',error);});
  const video=JSON.parse(probe).streams[0];
  const webm=codec==='webm-alpha';
  if(video?.codec_name!==(webm?'vp9':'prores')||!webm&&!/^4444\b/.test(video.profile)||
      video.width!==film.width||video.height!==film.height||video.avg_frame_rate!==`${film.fps}/1`||
      Number(video.nb_read_frames)!==frames)throw new Error('透明通道视频规格校验失败。');

  // The native VP9 decoder exposes only the color payload. libvpx decodes the
  // actual VP9 alpha plane. Count frames with decoded alpha below ~97% coverage
  // so an alpha tag or an opaque plane (including near-opaque rounding) cannot pass.
  const {stdout}=await exec(ffmpeg,['-nostdin','-v','error','-xerror','-nostats','-progress','pipe:1',
    ...(webm?['-c:v','libvpx-vp9']:[]),'-i',path,'-map','0:v:0',
    '-vf','alphaextract,scale=in_range=full:out_range=full,format=gray,negate,bbox=min_val=7,metadata=mode=select:key=lavfi.bbox.w',
    '-fps_mode','passthrough','-f','null','-'],{signal});
  const measured=Number([...stdout.matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1]);
  if(!(measured>0))throw new Invalid('输出的透明通道全不透明，没有可用的透明像素。');
  return {pixFmt:webm?'yuva420p':video.pix_fmt,frames:Number(video.nb_read_frames)};
}

export async function renderTransparentVideo({
  root,
  output,
  chromium = availableChromium(),
  ffmpeg = 'ffmpeg',
  ffprobe = 'ffprobe',
  codec = 'prores4444',
  audio = 'optional',
  hardwareAcceleration = 'off',
  signal,
  progress,
}) {
  if (!['prores4444', 'webm-alpha'].includes(codec)) {
    throw new Invalid('透明通道视频仅支持 prores4444（.mov）或 webm-alpha（.webm）。');
  }
  signal = AbortSignal.any([AbortSignal.timeout(300_000), ...(signal ? [signal] : [])]);
  const film = await readTimeline(root);
  const frames = Math.round(film.duration * film.fps);
  const tracks = audio === 'silent' ? [] : film.audio;
  if(audio==='required'&&!tracks.length)throw new Invalid('交付需要音轨，但工程没有安排音频片段。');
  const webm=codec==='webm-alpha';
  const mode=String(hardwareAcceleration??'off').toLowerCase();
  const hardware=!webm&&['if-possible','required'].includes(mode)?(await detectHardwareEncoders(ffmpeg)).prores:null;
  if(mode==='required'&&!hardware)throw new Invalid('当前格式或环境没有可用的透明通道硬件编码器。');
  const encoders=[];
  if(hardware)encoders.push({encoder:hardware,args:['-profile:v','4','-pix_fmt','bgra','-allow_sw','0']});
  if(mode!=='required')encoders.push(webm?{
    encoder:'libvpx-vp9',args:['-pix_fmt','yuva420p','-b:v','0','-crf','24','-auto-alt-ref','0','-deadline','realtime','-cpu-used','4'],
  }:{
    encoder:'prores_ks',args:['-profile:v','4','-vendor','apl0','-bits_per_mb','8000','-pix_fmt','yuva444p10le'],
  });
  const audioCodec=webm?['-c:a','libopus','-b:a','128k']:['-c:a','aac','-b:a','160k'];
  const sources=audioInputs(root,tracks);
  const mix=tracks.length?['-filter_complex',audioMix(tracks,1),'-map','[a]',...audioCodec]:[];
  const work=await mkdtemp(join(dirname(output),'.pixeloop-alpha-'));
  let service,reported=0;
  try {
    service=await serveComposition(root,{timeline:film,ffmpeg,signal});
    for(const [index,{encoder,args:codecArgs}] of encoders.entries()){
      const path=join(work,`overlay-${index}.${webm?'webm':'mov'}`);
      try {
        await withCapturePage({root,service,film,chromium,signal,recovery:captureRecovery()},async page=>{
          const restore=await enableTransparentCapture(page);
          try {
            const args=[...videoFlags,'-f','image2pipe','-framerate',String(film.fps),'-vcodec','png','-i','pipe:0',
              ...sources,'-map','0:v:0',...mix,'-c:v',encoder,...codecArgs,'-t',String(film.duration),path];
            await writeVideo({ffmpeg,args,signal,produce:async write=>{
              for(let i=0;i<frames;i++){
                await page.evaluate(`window.pixeloopCapture(${i/film.fps})`);
                const shot=await page.call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
                await write(shot.data);
                if(i+1>reported&&i+1<frames&&i%Math.max(4,Math.floor(film.fps/2))===0){
                  reported=i+1;
                  progress?.(reported,frames);
                }
              }
            }});
          } finally {
            await restore();
          }
        });
        const verified=await verifyTransparentVideo({ffmpeg,ffprobe,path,codec,film,frames,signal});
        signal.throwIfAborted();
        await rename(path,output);
        progress?.(frames,frames);
        return {output,codec,encoder,...verified,hasAlpha:true,width:film.width,height:film.height,fps:film.fps,duration:film.duration};
      } catch(error) {
        signal.throwIfAborted();
        if(index===encoders.length-1)throw error;
      }
    }
  } finally {
    service?.close();
    await rm(work,{recursive:true,force:true});
  }
}
