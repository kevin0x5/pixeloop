import {connectStudy,measurementStage,studyStyles} from './comparison-study.mjs';
import {preparePages} from './reading-layout.mjs';
import {filmFontCSS} from './film-fonts.mjs';
import {displayFace,textFace,filmType} from './film-type.mjs';
import { readMaterial, materialStyles, createMaterial, materialView, materialCaptions } from './material-stage.mjs';
import { titleSafety } from './title-safety.mjs';
import { readContinuous } from './continuous-direction.mjs';
import { motionPhase } from './composition-kit.mjs';
import { continuousScript, continuousStyles } from './continuous-stage.mjs';
import { prepareTypeLayout, typeLayoutStyles } from './composition-type-layouts.mjs';
import { reliefStyles, reliefScript } from './relief.mjs';
import { flowStageStyles, flowStageScript } from './flow-stage.mjs';
import { processPicture, forkPicture } from './flow-performance.mjs';
import { flowPicture } from './flow-picture.mjs';
import { createDevGuide, devLayoutStyles, readDevScene } from './composition-dev-layouts.mjs';
import { create3dGuide, read3dScene, threeDLayoutStyles } from './composition-3d-layouts.mjs';
import { compileLanes, sceneBlocks } from './composition-blocks.mjs';
import { readOperation, operationCheckpoints, operationStyle, createOperation, resultFocus } from './composition-operation.mjs';
import { createRouteGuide, createReceivingGuide, makeReceivingTray, validateRouteScene } from './composition-route.mjs';
import { motionBlocks } from './composition-motion-blocks.mjs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalid, hash } from './domain.mjs';
import { projectPath } from './composition-files.mjs';
import { normalizeQuote, sourceFile } from './composition-sources.mjs';
import { domains, layouts, motions, styles } from './scene-catalog.mjs';
import { compileObjects, compileTransition, createObjectStage } from './composition-objects.mjs';
import { createObjectSampler, solveJoint } from './object-motion.mjs';
import { captionModes, formatCaption } from './composition-captions.mjs';

import {createRhythmPicture,musicSceneStyles,readSceneRhythm} from './composition-template-music.mjs';
import { brandPalette } from './composition-brand.mjs';
import { deriveStyleTonalSystem, isTonalStyle, renderTokensCss } from './design-tokens.mjs';
import { adjustmentStyles, installSceneEdits, readAdjustments } from './scene-adjustments.mjs';

const identifier=/^[a-z0-9][a-z0-9_-]{0,55}$/iu;
const colorPattern=/^#[0-9a-f]{6}$/iu;
const images=/\.(png|jpe?g|webp|gif|svg)$/iu;
const videos=/\.(mp4|mov|webm)$/iu;
const models=/\.(glb|gltf)$/iu;
const recording=/\.(m4a|wav|mp3|aac|ogg|opus|flac|mp4|mov|webm)$/iu;
const safeText=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max;

function compileCues(input=[],frames,sourceSubtitles=false){
  if(!Array.isArray(input)||input.length>(sourceSubtitles?120:8))
    throw new Invalid(sourceSubtitles?'一次最多导入 120 条字幕。':'每镜最多安排八句定时旁白。');
  let end=0;
  return input.map(cue=>{
    const {startFrame,endFrame,text,punctuation}=cue??{};
    if(!Number.isInteger(startFrame)||!Number.isInteger(endFrame)||startFrame<end||endFrame>frames||
       endFrame<=startFrame||!safeText(text,160)||punctuation!==undefined&&!captionModes.includes(punctuation)){
      throw new Invalid('旁白时标需要按顺序排列、不重叠，并且都位于当前镜头内。');
    }
    end=endFrame;
    const ms=cue.sourceMs;
    return {startFrame,endFrame,text:text.trim(),...(punctuation&&{punctuation}),
      ...(Array.isArray(ms)&&ms.length===2&&ms.every(t=>Number.isInteger(t)&&t>=0&&t<=180000)&&ms[1]>ms[0]&&{sourceMs:ms}),
      ...Object.fromEntries(['minReadableSeconds','visualSubject','visualPhrase'].filter(key=>cue[key]!==undefined).map(key=>[key,cue[key]]))};
  });
}

// Coordinates refer to the original image, independently of its letterboxing.
function readDetail(value,frames,fps){
  if(value==null)return undefined;
  const {x,y,width,height,startFrame,endFrame}=value;
  if(![x,y,width,height].every(Number.isFinite)||width<=0||height<=0||x<0||y<0||
      x+width>1||y+height>1||!Number.isInteger(startFrame)||!Number.isInteger(endFrame)||
      startFrame<0||endFrame>frames||endFrame-startFrame<Math.max(3,Math.ceil(fps*.8)))
    throw new Invalid('特写需要图片内的归一化区域，起止帧之间至少保留 0.8 秒。');
  return {x,y,width,height,startFrame,endFrame};
}

const typeScenes=new Set(['title','list','compare','poster','readout','wordmark']);
const timedMoves=new Set(['slide','reveal','push']);

// Store the entrance with a new shot. Reopening an existing composition
// must not retime its graphics or change a previously rendered version.
export function timeNewScenes(scenes,fps,previous=[],pace='steady'){
  const existing=new Map(previous.map(scene=>[scene.id,scene]));
  return scenes.map((scene,index)=>{
    if(!scene||scene.cadence!==undefined||!typeScenes.has(scene.layout??'list')||
      !timedMoves.has(scene.motion??'reveal')||scene.blockId||scene.continuous||scene.objects?.length||
      scene.operation||scene.rhythm||scene.detail||['match','morph'].includes(scene.transition))return scene;
    const prior=existing.get(scene.id);
    if(prior&&(prior.layout??'list')===(scene.layout??'list')&&(prior.motion??'reveal')===(scene.motion??'reveal'))
      return prior.cadence?{...scene,cadence:prior.cadence}:scene;
    const span=scene.frames-Math.max(1,scene.holdFrames??0);
    if(!(span>=3))return scene;
    const push=scene.motion==='push';
    const overlap=(scene.transition??(index?'blend':'cut'))==='blend';
    const weight=pace==='measured'?1.18:pace==='punchy' ? .78 : 1;
    const seconds=push?2.1:scene.motion==='slide' ? .56 : .44;
    const flight=Math.min(span*(push ? .84 : .48),fps*(seconds*weight+(overlap ? .12 : 0)));
    const end=Math.min(1,Math.max(2,Math.round(flight))/span);
    return {...scene,cadence:{start:0,peak:end*(push||overlap ? .41 : .29),end}};
  });
}

export async function readScenes(root, data, fps) {
  if(data.scenes===undefined)return null;
  if(!Array.isArray(data.scenes)||!data.scenes.length||data.scenes.length>60)throw new Invalid('工程需要 1–60 个镜头。');
  const brand=data.brand??{};
  const palette=brandPalette(brand.palette);
  const domain=data.domain??'general';
  if(!Object.hasOwn(domains,domain))throw new Invalid('请选择有效的创作领域。');
  if(!brand||typeof brand!=='object'||Array.isArray(brand)||
      brand.name!==undefined&&brand.name!==''&&!safeText(brand.name,70)||
      brand.style!==undefined&&!Object.hasOwn(styles,brand.style)||
      brand.accent!==undefined&&!colorPattern.test(brand.accent))throw new Invalid('请填写有效的品牌名称和强调色。');
  const sources=new Map(), ids=new Set(), result=[];
  let startFrame=0;
  for(const scene of data.scenes){
    const {id,layout='list',motion='reveal',title,frames,lines=[],values=[],refs=[],asset,caption='',narration='',voice}=scene??{};
    if(typeof id!=='string'||!identifier.test(id)||ids.has(id)||!Object.hasOwn(layouts,layout)||!Object.hasOwn(motions,motion)||
       !Number.isInteger(frames)||frames<fps||frames>fps*180||!safeText(title,140)||
       !Array.isArray(lines)||lines.length>5||lines.some(line=>!safeText(line,175))||
       !Array.isArray(values)||values.length>6||values.some(item=>!safeText(item?.label,40)||!Number.isFinite(item?.value))||
       !Array.isArray(refs)||refs.length>8||
       typeof caption!=='string'||caption.length>160||typeof narration!=='string'||narration.length>600){
      throw new Invalid('请检查镜头的编号、布局、时长、标题或文字。');
    }
    const {blockId,holdFrames=0}=scene;
    const relief=['lead','detail','sign'].includes(scene.relief)&&['title','list','wordmark'].includes(layout)
      &&!scene.asset&&!scene.objects?.length&&!scene.operation&&!scene.rhythm?scene.relief:null;
    if(!Number.isInteger(holdFrames)||holdFrames<0||holdFrames>=frames)
      throw new Invalid('holdFrames 须为非负整数，且小于镜头帧数。');
    const adjustments=readAdjustments(scene.adjustments);
    const actionFrames=frames-Math.max(0,holdFrames-1);
    const cadence=scene.cadence;
    if(cadence!==undefined&&(!cadence||typeof cadence!=='object'||Array.isArray(cadence)||
        !typeScenes.has(layout)||!timedMoves.has(motion)||
        ![cadence.start,cadence.peak,cadence.end].every(Number.isFinite)||
        !(cadence.start>=0&&cadence.start<cadence.peak&&cadence.peak<cadence.end&&cadence.end<=1)||
        cadence.direction!==undefined&&(motion==='push'||!['left','right','up','down'].includes(cadence.direction))))
      throw new Invalid('请为标题的滑入、揭示或推近设置 0 到 1 之间递增的开始、最快和停稳时间。');
    if(blockId!==undefined&&(!Object.hasOwn(sceneBlocks,blockId)||sceneBlocks[blockId].kind!==layout))
      throw new Invalid('镜头的动效片段与布局不匹配。');
    const rhythm=readSceneRhythm(scene.rhythm,layout);
    const lanes=layout==='lanes'?compileLanes(scene.lanes):undefined;
    if(lanes&&(lines.length||values.length||asset||scene.objects?.length)||!lanes&&scene.lanes!==undefined)
      throw new Invalid('双轨片段请在两个轨道中填写卡片。');
    const entry=scene.entry??undefined;
    if(entry!==undefined&&(motion!=='stagger'||!entry||typeof entry!=='object'||Array.isArray(entry)||
        Object.keys(entry).some(key=>!['intervalFrames','enterFrames'].includes(key))||
        Object.values(entry).some(value=>!Number.isInteger(value)||value<1||value>frames)))
      throw new Invalid('逐项入场的间隔及单项时长须为片内正整数帧。');
    if(motion==='stagger'){
      const count=Math.max(lines.length,values.length);
      const interval=entry?.intervalFrames??Math.max(1,Math.floor(actionFrames/Math.max(4,count*2)));
      const enter=entry?.enterFrames??Math.max(1,Math.floor(actionFrames/5));
      if(!count||(count-1)*interval+enter>=actionFrames)
        throw new Invalid(`镜头「${title}」的逐项入场超出时长，请在镜头结束前为最后一项留出阅读帧。`);
    }
    if(layout==='compare'&&lines.length!==2)throw new Invalid('对比镜头需要两条说明。');
    if(layout==='chart'&&values.length<2)throw new Invalid('图表镜头需要至少两个数值。');
    const rowIds=values.filter(row=>row.id!==undefined).map(row=>row.id);
    if(rowIds.some(id=>typeof id!=='string'||!identifier.test(id))||new Set(rowIds).size!==rowIds.length)
      throw new Invalid('每个数据对象需要唯一的稳定编号。');
    let chart;
    if(scene.chart!=null){
      const config=scene.chart,{unit='',domain,transitionFrames}=config;
      if(!values.length||typeof config!=='object'||Array.isArray(config)||typeof unit!=='string'||unit.length>24||
          (domain!==undefined&&(!Array.isArray(domain)||domain.length!==2||!domain.every(Number.isFinite)||
            domain[0]>0||domain[1]<0||domain[0]>=domain[1]||values.some(item=>item.value<domain[0]||item.value>domain[1]))))
        throw new Invalid('图表单位最多 24 个字，指定的坐标范围须含零点和所有数值。');
      if(transitionFrames!=null){
        const previous=result.at(-1);
        const priorIds=new Set(previous?.values.map(row=>row.id));
        if(layout!=='chart'||previous?.layout!=='chart'||!Number.isInteger(transitionFrames)||transitionFrames<1||
            transitionFrames>=frames||motion==='stagger'||scene.transition&&scene.transition!=='cut'||
            unit!==(previous.chart?.unit??'')||rowIds.length!==values.length||priorIds.size!==rowIds.length||
            rowIds.some(id=>!priorIds.has(id)))
          throw new Invalid('连续图表需要相邻两镜使用同一组数据编号和单位，并在本镜内留出完整的换位时长。');
      }
      chart={unit,...(['values','answer'].includes(config.study)&&{study:config.study}),...(domain&&{domain}),...(transitionFrames&&{transitionFrames})};
    }
    const blendTail=scene.blendTail;
    if(blendTail!=null&&(!['auto','source','hold'].includes(blendTail)||(scene.transition??'blend')!=='blend'||chart?.transitionFrames))
      throw new Invalid('叠化的出镜余量可设为自动、延续原片或停帧。');
    ids.add(id);
    const citations=[];
    for(const ref of refs){
      const {source,unit,quote}=ref??{};
      if(!Number.isInteger(unit)||unit<1||!safeText(quote,800)||!normalizeQuote(quote))throw new Invalid('请为镜头提供准确的来源编号及原文摘录。');
      if(!sources.has(source))sources.set(source,await sourceFile(root,source));
      const input=sources.get(source);
      const page=input.units.find(item=>item.number===unit);
      if(!page||!normalizeQuote(page.text).includes(normalizeQuote(quote))){
        throw new Invalid(`镜头「${title}」的摘录与 ${input.name} 第 ${unit} 个来源片段不一致。`);
      }
      citations.push({source,unit,quote, name:input.name,label:page.label,page:page.page});
    }
    let path;
    if(layout==='page'){
      path=citations[0]?.page;
      if(!path)throw new Invalid(`镜头「${title}」需要引用带原页图像的 PDF 页面。`);
    }else if(asset!==undefined&&asset!==''){
      path=projectPath(asset);
      if(!(layout==='model3d'?models:['presenter','showcase'].includes(layout)?videos:images).test(path))throw new Invalid('请选择与这个镜头布局匹配的已导入素材。');
    }
    let excerpt;
    if(layout==='showcase'){
      const {offset=0,x=0,y=0,width=1,height=1,holdFrames=0}=scene.excerpt??{};
      if(!path||!Number.isInteger(holdFrames)||holdFrames<0||holdFrames>=frames||![offset,x,y,width,height].every(Number.isFinite)||offset<0||offset>7200||
          x<0||y<0||width<=0||height<=0||x+width>1.000001||y+height>1.000001||
          lines.length>1||values.length||scene.objects?.length||scene.detail)
        throw new Invalid('作品展映需要视频、有效的原片范围和至多一行说明。');
      excerpt={offset,x,y,width,height,...(holdFrames&&{holdFrames})};
    }else if(scene.excerpt!=null)throw new Invalid('视频截取范围仅用于作品展映。');
    if(layout==='presenter'&&!path)throw new Invalid('真人讲解镜头需要先导入出镜素材。');
    if(path&&!await stat(join(root,projectPath(path))).then(file=>file.isFile(),()=>false)){
      throw new Invalid(`镜头「${title}」的图片不可用。`);
    }
    const material=readMaterial(scene,path);
    const detail=readDetail(scene.detail,frames,fps);
    if(layout==='detail'&&(!detail||!path||lines.length||values.length))
      throw new Invalid('画面特写需要一张图片和特写区域；说明文字请放入字幕。');
    if(detail&&(!path||layout==='presenter'||scene.objects?.length))
      throw new Invalid('请在有静态图片或原页、没有叠加物件的镜头上使用特写。');
    const cues=compileCues(scene.cues,frames,!!material&&scene.captionsOnly===true);
    if(scene.captionsOnly!==undefined&&typeof scene.captionsOnly!=='boolean')
      throw new Invalid('请确认逐句时标是否只用于字幕。');
    const captionsOnly=scene.captionsOnly===true&&cues.length>0;
    if(cues.length&&(narration.trim()||caption.trim()))throw new Invalid('定时口播的台词和字幕请统一填写在逐句时标中。');
    let voiceover;
    if(scene.voiceover!==undefined){
      const {path:source,offset=0}=scene.voiceover??{};
      if(typeof source!=='string'||!recording.test(source)||!Number.isFinite(offset)||offset<0||offset>7200){
        throw new Invalid('录音旁白需要有效的本地素材路径和起始秒数。');
      }
      voiceover={path:projectPath(source),offset};
    }
    const objects=compileObjects(scene.objects,cues,frames);
    const continuous=readContinuous(scene);
    const operation=await readOperation(root,scene);
    const devLayout=readDevScene(scene,data.height>data.width);
    const threeDLayout=read3dScene(scene);
    if(threeDLayout.model3d?.bounce?.firstImpact>=(frames-(scene.holdFrames??0))/fps)
      throw new Invalid('第一次落地必须在镜头定格或结束前。');
    const receiverFixture=scene.receiverFixture;
    if(scene.receiverStandalone!==undefined&&(layout!=='receiver'||typeof scene.receiverStandalone!=='boolean'||scene.receiverStandalone&&scene.transition==='match'))
      throw new Invalid('独立开场只适用于没有主体接续的接收镜头。');
    if(receiverFixture!==undefined&&(!['junction','receiver'].includes(layout)||!['shelf','tray'].includes(receiverFixture)))
      throw new Invalid('接收装置适用于分流和接收镜头，可选托盘或双层架格。');
    if(layout==='junction')validateRouteScene(scene,objects);
    if(layout==='receiver'&&(!['book','ball','parcel'].includes(objects[0]?.kind)||objects[0].holds||objects[0].cue!==undefined||
        lines.length>1||lines.some(line=>[...line].length>14)||path||values.length||motion==='stagger'))
      throw new Invalid('托盘特写需要一个可见的书、包裹或球，以及最多一个简短结果名称。');
    const link=chart?.transitionFrames?{type:'chart',frames:chart.transitionFrames,carry:[]}:
      compileTransition(scene,result.at(-1),objects,fps);
    result.push({id,layout,motion,title,frames,lines,values,...(relief&&{relief}),...(continuous&&{continuous}),...(operation&&{operation}),...devLayout,...threeDLayout,...(chart&&{chart}),narration,caption,voice:captionsOnly?undefined:voice,voiceover,...(captionsOnly&&{captionsOnly}),asset:path,...(material&&{material}),...(excerpt&&{excerpt}),...(detail&&{detail}),...(entry&&{entry}),...(blockId&&{blockId}),...(receiverFixture&&{receiverFixture}),...(lanes&&{lanes}),...(rhythm&&{rhythm}),...(blendTail&&{blendTail}),refs:citations,cues,objects,link,
      ...(adjustments&&{adjustments}),...(holdFrames&&{holdFrames}),
      ...(cadence&&{cadence:{start:cadence.start,peak:cadence.peak,end:cadence.end,...(cadence.direction&&{direction:cadence.direction})}}),
      ...(scene.receiverStandalone&&{receiverStandalone:true}),startFrame,endFrame:startFrame+frames,fade:['blend','wipe','zoom','morph'].includes(link.type)?link.frames:0});
    startFrame+=frames;
  }
  if(startFrame!==Math.round(data.duration*fps))throw new Invalid('镜头总帧数与工程时长不一致。');
  for(let i=0;i<result.length-1;){
    if(!result[i+1].chart?.transitionFrames){i++;continue;}
    const chain=[result[i]];
    while(result[i+1]?.chart?.transitionFrames)chain.push(result[++i]);
    const numbers=chain.flatMap(scene=>scene.values.map(row=>row.value));
    const declared=chain.map(scene=>scene.chart?.domain).filter(Boolean);
    const axis=declared[0]??[Math.min(0,...numbers),Math.max(0,...numbers)];
    if(declared.some(([lo,hi])=>lo!==axis[0]||hi!==axis[1])||numbers.some(value=>value<axis[0]||value>axis[1]))
      throw new Invalid('连续图表的各镜需要共用能容纳全部数据的坐标范围。');
    let numericWidth=Math.max(...numbers.map(value=>String(value).length));
    for(let i=1;i<chain.length;i++){
      const previous=new Map(chain[i-1].values.map(row=>[row.id,row.value]));
      const frames=chain[i].chart.transitionFrames;
      for(const {id,value} of chain[i].values){
        for(let frame=1;frame<frames;frame++){
          const t=frame/frames,p=t*t*(3-2*t);
          const shown=Number(((1-p)*previous.get(id)+p*value).toPrecision(4));
          numericWidth=Math.max(numericWidth,String(shown).length);
        }
      }
    }
    for(const scene of chain){
      scene.chartAxis=axis;
      scene.chartNumberWidth=numericWidth;
    }
  }
  const style=brand.style??'studio';
  if(!brand.name)connectStudy(result);
  preparePages(result,fps,data.height>data.width,data.captionPunctuation);
  return {domain,language:data.sceneLanguage??'zh',...(data.sceneVoice&&{voice:data.sceneVoice}),
    brand:{name:brand.name??'',style,accent:palette?.accent??brand.accent??styles[style].accent,
      ...(palette&&{palette}),...(!palette&&brand.accent!==undefined&&isTonalStyle(style)&&{accentExplicit:true})},scenes:result};
}

export function sceneCaptions(plan,fps){
  const cues=plan.scenes.flatMap(scene=>scene.captionPages||scene.cues.length
    ? (scene.captionPages??scene.cues).map(({startFrame,endFrame,sourceMs,...cue})=>{
      const start=scene.startFrame+startFrame,end=scene.startFrame+endFrame;
      const original=sourceMs&&Math.ceil(sourceMs[0]*fps/1000)===start&&Math.ceil(sourceMs[1]*fps/1000)===end;
      return {...cue,start:original?sourceMs[0]/1000:start/fps,end:original?sourceMs[1]/1000:end/fps};
    })
    : scene.caption.trim()?[{start:scene.startFrame/fps,end:scene.endFrame/fps,text:scene.caption.trim()}]:[]);
  // Moving one scene can put its frame boundary just after the original
  // millisecond onset of the next cue. Preserve the untouched onset.
  for(let i=1;i<cues.length;i++)if(cues[i-1].end>cues[i].start)cues[i-1].end=cues[i].start;
  return cues;
}

export function sceneSpeech(scene,language,voice){
  if(scene.voiceover||scene.captionsOnly&&scene.cues.length)return null;
  const format={frames:scene.frames,language,...(voice&&{voice})};
  if(scene.cues.length)return {...format,cues:scene.cues.map(({startFrame,endFrame,text})=>({startFrame,endFrame,text}))};
  const text=scene.narration.trim();
  if(text)return {text,...format};
  return null;
}

// A voice belongs to the text and its time in seconds. Only tolerate the
// rounding of the two boundaries when converting between frame rates.
export function fitsSceneSpeech(asset,check,fps){
  const source=asset?.sceneSpeech, rate=asset?.sceneSpeechFps;
  if(!source||!check)return false;
  if(!rate||!fps||rate===fps)return hash(source)===hash(check);
  const near=(a,b)=>Math.abs(a*fps/rate-b)<1+1e-7;
  if(!near(source.frames,check.frames)||source.cues?.length!==check.cues?.length)return false;
  if(source.cues?.some((c,i)=>!near(c.startFrame,check.cues[i].startFrame)||
      !near(c.endFrame,check.cues[i].endFrame)))return false;
  const textOnly=({frames,cues,...rest})=>({...rest,...(cues&&{lines:cues.map(c=>c.text)})});
  return hash(textOnly(source))===hash(textOnly(check));
}

export function verifySceneVoices(plan,assets,fps){
  if(!plan)return;
  for(const scene of plan.scenes){
    if(scene.voiceover&&!assets.some(item=>item.path===scene.voiceover.path))
      throw new Invalid(`镜头「${scene.title}」需要已导入的录音素材。`,409);
    const asset=assets.find(item=>item.path===scene.voice);
    const speech=sceneSpeech(scene,plan.language,plan.voice);
    if(speech&&!fitsSceneSpeech(asset,speech,fps)){
      throw new Invalid(`镜头「${scene.title}」的旁白需要重新合成。`,409);
    }
  }
}

export function sceneImpact(before,after){
  if(!before||!after)return null;
  if(hash(before.brand)!==hash(after.brand))return [[0,after.scenes.at(-1).endFrame]];
  const old=new Map(before.scenes.map(scene=>[scene.id,scene]));
  const ranges=[];
  for(const [index,scene] of after.scenes.entries()){
    const prior=old.get(scene.id);
    if(!prior||prior.startFrame!==scene.startFrame||prior.endFrame!==scene.endFrame){
      ranges.push([Math.min(scene.startFrame,prior?.startFrame??scene.startFrame),after.scenes.at(-1).endFrame]);
      break;
    }
    if(hash(prior)!==hash(scene))ranges.push([scene.startFrame,
      scene.endFrame+Math.max(before.scenes[index+1]?.link.frames??0,after.scenes[index+1]?.link.frames??0)]);
  }
  if(old.size!==after.scenes.length)return [[0,after.scenes.at(-1).endFrame]];
  return ranges.sort((left,right)=>left[0]-right[0]).reduce((result,range)=>{
    const last=result.at(-1);
    if(last&&range[0]<=last[1])last[1]=Math.max(last[1],range[1]);
    else result.push(range);
    return result;
  },[]);
}

export function scenePage(film){
  const {brand}=film.scenePlan;
  const hasStudy=film.scenePlan.scenes.some(s=>s.study);
  const seed=brand.accent??styles[brand.style]?.accent;
  const tonal=isTonalStyle(brand.style)?deriveStyleTonalSystem({style:brand.style,seed,brandName:brand.name,
    palette:brand.palette??(brand.accentExplicit||seed!==styles[brand.style].accent?{accent:seed}:undefined)}):null;
  const safe=JSON.stringify({plan:film.scenePlan,width:film.width,height:film.height,fps:film.fps,tonal:!!tonal,
    preset:!!film.vibe?.preset,
    captionPunctuation:film.captionPunctuation??'clean'}).replace(/</gu,'\\u003c');
  const language={zh:'zh-CN',yue:'yue-HK',en:'en'}[film.scenePlan.language]??'zh-CN';
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><title>Pixeloop</title>
  <style>
  ${tonal ? renderTokensCss(tonal, { selector: '#stage' }) : ''}
  *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#0b101c}
  body{font-family:${textFace};font-optical-sizing:auto;line-break:strict;color:#f7f8fd;font-kerning:normal;font-feature-settings:"kern" 1,"liga" 1,"calt" 1;text-rendering:optimizeLegibility;-webkit-font-smoothing:antialiased}
  #stage{position:absolute;left:50%;top:50%;overflow:hidden;transform:translate(-50%,-50%) scale(var(--zoom));isolation:isolate}
  article{position:absolute;inset:0;padding:8% 9% 10%;display:flex;flex-direction:column;justify-content:center;overflow:hidden;
    background:radial-gradient(ellipse at 79% 21%,color-mix(in srgb,var(--accent) 21%,#10192a),#101b2f 44%,#0a0e1c 85%)}
  article::before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.19;
    background:linear-gradient(90deg,#b4ceff30 1px,transparent 1px),linear-gradient(#b4ceff30 1px,transparent 1px);background-size:70px 70px;
    mask-image:radial-gradient(ellipse at 89% 42%,black,transparent 75%)}
  /* Full-bleed canvases paint their own texture. A second transparent grid
     can round differently across tile boundaries after a backward seek. */
  #stage:has(article.current-study,article.px-relief)::after{display:none}
  #stage::after{content:"";position:absolute;inset:0;pointer-events:none;z-index:90;
    background-image:radial-gradient(ellipse 92% 88% at 50% 48%,transparent 58%,rgba(0,0,0,.22) 100%),radial-gradient(rgba(255,255,255,.04) 1px,transparent 1px);
    background-size:100% 100%,24px 24px}
  h1,p,figure{margin:0}article>*{position:relative}h1{font-family:${displayFace};font-weight:700;line-height:1.12;letter-spacing:-.038em;font-size:var(--headline);text-wrap:balance;color:#f8f8ff}
  .title h1{font-size:calc(var(--headline)*1.16);line-height:1.06;letter-spacing:-.044em}
  article h1.pl-cjk{letter-spacing:-.008em;line-height:1.2;font-weight:600}
  article.title h1.pl-cjk{letter-spacing:-.014em;line-height:1.18}
  article .name.pl-cjk{letter-spacing:.065em;text-transform:none;font-weight:500}
  .title .name::after{content:"";display:block;width:44px;height:2.5px;margin-top:12px;border-radius:99px;background:linear-gradient(90deg,var(--accent),transparent)}
  #stage .title .lines p{border:0;border-left:0;background:none;box-shadow:none;backdrop-filter:none;padding:0;font-size:1.05em;opacity:.88;letter-spacing:.03em}
  .name{color:var(--accent);font-size:var(--small);margin-bottom:1.15em;letter-spacing:.18em;font-weight:700;text-transform:uppercase}
  .source{position:absolute;bottom:11%;left:9%;color:#a3b2c8;font-size:var(--micro)}
  .lines{margin-top:4%;display:grid;gap:.8em;font-size:var(--body);line-height:1.42;color:#dbe4f5;counter-reset:pxline}
  .lines p{position:relative;border-left:.13em solid var(--accent);padding:.52em .88em;border-radius:.48em;
    background:linear-gradient(90deg,color-mix(in srgb,var(--accent) 11%,rgba(255,255,255,.03)),rgba(255,255,255,.015));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}
  .compare .lines{grid-template-columns:1fr 1fr;gap:1.15em}
  #stage .compare .lines p{padding:1.25em 1.35em;border-left:0;border:1px solid rgba(255,255,255,.14);border-radius:.85em;
    background:linear-gradient(155deg,rgba(255,255,255,.07),rgba(255,255,255,.02));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 18px 44px rgba(0,0,0,.32)}
  #stage .compare .lines p:last-child{border-color:color-mix(in srgb,var(--accent) 62%,rgba(255,255,255,.2));
    background:linear-gradient(155deg,color-mix(in srgb,var(--accent) 22%,rgba(255,255,255,.06)),color-mix(in srgb,var(--accent) 7%,rgba(0,0,0,.22)));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 22px 52px color-mix(in srgb,var(--accent) 18%,rgba(0,0,0,.38))}
  #stage:is(.editorial,.paper,.ink,.swiss,.gallery,.linen,.watercolor,.woodblock) article:not(.title) .lines p{background:rgba(255,255,255,.78);box-shadow:inset 0 1px 0 #fff,0 6px 20px rgba(24,24,27,.05)}
  #stage:is(.editorial,.paper,.ink,.swiss,.gallery,.linen,.watercolor,.woodblock) .compare .lines p{border-color:rgba(24,24,27,.10);background:#ffffff;box-shadow:0 2px 10px rgba(24,24,27,.04)}
  #stage:is(.editorial,.paper,.ink,.swiss,.gallery,.linen,.watercolor,.woodblock) .compare .lines p:last-child{border-color:color-mix(in srgb,var(--accent) 45%,rgba(24,24,27,.12));background:color-mix(in srgb,var(--accent) 5%,#ffffff)}
  .mobile .compare .lines{grid-template-columns:1fr}
  .chart .lines{font-size:var(--small);color:#becce4}
  .lanes .lane-band{position:relative;height:calc(var(--body)*3.1);width:100%;overflow:hidden;margin-top:calc(var(--body)*.48)}
  .lanes .lane-band:first-of-type{margin-top:calc(var(--body)*1.2)}
  .lane-repeat{width:100%;height:100%;position:absolute;inset:0;display:grid;gap:2.5%;padding-right:2.5%}
  .lane-card{display:grid;place-items:center;text-align:center;padding:0 5%;font-size:var(--body);line-height:1.15;overflow-wrap:anywhere;
    color:var(--film-text,#edf5fb);border:1px solid color-mix(in srgb,var(--accent) 52%,rgba(255,255,255,.12));
    background:linear-gradient(145deg,color-mix(in srgb,var(--accent) 16%,rgba(255,255,255,.04)),color-mix(in srgb,var(--accent) 6%,transparent));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.16);border-radius:.55em}
  .chart-rows{display:grid;grid-template-columns:minmax(0,25%) minmax(0,1fr) auto;gap:.95em .75em;margin-top:4%;font-size:var(--body)}
  .chart-row{display:grid;grid-column:1/-1;grid-template-columns:subgrid;align-items:center}
  .chart-row strong{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap;font-weight:750}
  .chart-track{position:relative;height:1.05em;border-radius:99px;background:color-mix(in srgb,currentColor 7%,transparent)}
  .chart-zero{position:absolute;inset-block:0;width:1px;background:currentColor;opacity:.48}
  .bar{position:absolute;top:50%;transform:translateY(-50%);height:.52em;border-radius:99px;
    background:linear-gradient(90deg,color-mix(in srgb,var(--accent) 72%,#0ea5e9),var(--accent));
    box-shadow:0 0 16px color-mix(in srgb,var(--accent) 38%,transparent)}
  .has-image h1,.has-image .lines{max-width:52%}
  figure{position:absolute;right:8%;top:19%;width:37%;height:60%;display:grid;place-items:center}
  figure :is(img,video){position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
  .presenter figure{top:12%;height:72%;border-radius:1.2em;overflow:hidden;background:#000}
  .presenter figure video{object-fit:cover}
  .page{padding-right:54%;justify-content:center}
  .page h1{font-size:var(--body)}
  .page h1,.page .lines{max-width:none}
  .page .lines{font-size:var(--small);gap:.45em}
  .page figure{right:7%;top:12%;width:43%;height:65%}
  .mobile .has-image{justify-content:flex-start}
  .mobile .has-image h1,.mobile .has-image .lines{max-width:none}
  .mobile figure{width:78%;height:33%;top:auto;bottom:16%;right:11%}
  #stage article.detail figure{inset:0;width:100%;height:100%;outline:0;transform:none;filter:none}
  article.detail :is(h1,.name){display:none}
  article.detail .source{z-index:2}
  .mobile .page figure{top:8%;height:48%;bottom:auto}
  .mobile .page{padding:8% 9% 16%;justify-content:end}
  #caption{position:absolute;z-index:100;bottom:4.2%;left:50%;transform:translateX(-50%);max-width:85%;width:max-content;
    text-align:center;background:#060a15eb;color:#fff;border-radius:.48em;padding:.22em .6em;
    font-size:var(--subtitle);line-height:1.28;font-weight:550;text-wrap:balance;overflow-wrap:anywhere;letter-spacing:-.008em;}
  #caption.pl-cjk{font-weight:500;letter-spacing:0}
  .editorial article,.paper article,.ink article{background:#fff7ee;color:#1b1c26}
  .editorial h1,.paper h1,.ink h1{color:#151e2a}
  .editorial .lines,.paper .lines,.ink .lines,.editorial .source,.paper .source,.ink .source{color:#343a49}
  .editorial h1{font-family:Georgia,"Songti SC",serif;letter-spacing:-.06em}
  .editorial article::after{content:"";position:absolute;left:9%;right:9%;top:9%;height:2px;background:var(--accent)}
  .paper article{background:repeating-linear-gradient(2deg,#eebf8b25 0 1px,transparent 1px 9px),#f8e9d4}
  .paper .lines p{padding:.4em .65em;box-shadow:.17em .21em #24120e50;background:#fff7e9;transform:rotate(-.8deg)}
  .paper figure{transform:rotate(2.5deg);filter:drop-shadow(.75em .85em #3a252329)}
  .paper .page figure{transform:none;filter:drop-shadow(.45em .55em #3a252329)}
  .blueprint article{background:radial-gradient(ellipse at 75% 35%,#123d62,#061e38)}
  .blueprint article::before{opacity:.58;mask-image:none;background-size:38px 38px}
  .blueprint .bar{border:1px solid #d4fffe;background:linear-gradient(90deg,var(--accent),#c1fcff)}
  .pixel article{background:#1b143c}
  .pixel h1,.pixel .name{font-family:monospace,"PingFang SC",sans-serif}
  .pixel article::before{opacity:.40;mask-image:none;background-size:30px 30px}
  .pixel figure{image-rendering:pixelated}
  .pixel .bar{border-radius:0;background:repeating-linear-gradient(90deg,var(--accent) 0 12px,#201747 12px 15px)}
  .ink article{background:#fafaf2}
  .ink figure{outline:3px solid #212c38;outline-offset:6px;border-radius:55% 42% 44% 51% / 3% 6% 7% 3%}
  .atlas article{background:radial-gradient(ellipse at 76% 46%,#234e41,#112d27 54%,#0a221c 100%)}
  .atlas article::before{opacity:.56;background-size:46px 46px;background-image:linear-gradient(90deg,#b9e1c429 1px,transparent 1px),linear-gradient(#b9e1c429 1px,transparent 1px)}
  .atlas h1{color:#faf4de}
  .atlas .lines{color:#d9eadd}
  .atlas .source{color:#bdd8c7}
  .atlas .px-film-object{background:#12372fc9;border-color:#bce0cc42;box-shadow:0 .45em 1.8em #071d1764}
  .atlas .px-object-value{font-size:1.34em}
  .keynote article{background-color:#060913;background-image:radial-gradient(ellipse 85% 65% at 78% 18%,color-mix(in srgb,var(--accent) 26%,transparent),transparent 66%),radial-gradient(ellipse 65% 55% at 14% 84%,rgba(37,99,235,.22),transparent 65%),linear-gradient(160deg,#081022 0%,#050914 55%,#03050b 100%);color:#f8fafc}
  .keynote h1{color:#ffffff;letter-spacing:-.045em;font-weight:800;text-shadow:0 8px 34px rgba(0,0,0,.45)}
  .keynote .lines{color:#cbd5e1}
  .keynote .lines p{border-left:2.5px solid var(--accent);background:linear-gradient(90deg,color-mix(in srgb,var(--accent) 12%,rgba(255,255,255,.03)),rgba(255,255,255,.015));padding:.48em .85em;border-radius:.45em;box-shadow:inset 0 1px 0 rgba(255,255,255,.09)}
  .keynote .bar{background:linear-gradient(90deg,var(--accent),#bae6fd);box-shadow:0 0 18px color-mix(in srgb,var(--accent) 45%,transparent)}
  .luxury article{background-color:#090807;background-image:radial-gradient(ellipse 75% 58% at 76% 20%,rgba(230,194,122,.22),transparent 64%),radial-gradient(ellipse 60% 50% at 18% 88%,rgba(161,118,52,.14),transparent 65%),linear-gradient(165deg,#120f0b 0%,#090807 60%,#050404 100%);color:#f7f1e6}
  .luxury article::after{content:"";position:absolute;inset:3.8%;border:1px solid rgba(230,194,122,.24);pointer-events:none;border-radius:4px}
  .luxury h1{font-family:Didot,"Bodoni MT",Georgia,"Songti SC",serif;font-weight:700;letter-spacing:-.025em;color:#fbf6ec}
  .luxury .name{color:#e6c27a;letter-spacing:.26em;text-transform:uppercase}
  .luxury .lines p{border-left:1.5px solid #e6c27a;padding:.45em .85em;background:rgba(230,194,122,.05)}
  .aurora article{background-color:#040814;background-image:radial-gradient(ellipse 80% 56% at 80% 18%,color-mix(in srgb,var(--accent) 34%,transparent),transparent 64%),radial-gradient(ellipse 70% 55% at 18% 82%,rgba(168,85,247,.20),transparent 64%),radial-gradient(ellipse 50% 45% at 52% 48%,rgba(14,165,233,.12),transparent 70%);color:#f4f8ff}
  .aurora h1{font-weight:850;letter-spacing:-.045em;background:linear-gradient(135deg,#ffffff 0%,#e0f2fe 58%,color-mix(in srgb,var(--accent) 75%,#ffffff) 100%);-webkit-background-clip:text;-webkit-text-fill-color:transparent}
  .aurora .lines p{border-left:2px solid var(--accent);background:rgba(255,255,255,.045);backdrop-filter:blur(10px);padding:.5em .85em;border-radius:.55em;box-shadow:inset 0 1px 0 rgba(255,255,255,.16)}
  .gallery article{background-color:#f4f1ea;background-image:radial-gradient(ellipse 80% 60% at 85% 15%,rgba(217,56,30,.08),transparent 65%),linear-gradient(180deg,#f7f4ee 0%,#efeae0 100%);color:#141413}
  .gallery article::after{content:"";position:absolute;inset:4.2%;border:1px solid rgba(20,20,19,.14);pointer-events:none}
  .gallery h1{font-family:Georgia,"Songti SC",serif;color:#111110;font-weight:700;letter-spacing:-.035em}
  .gallery .lines{color:#2e2d2a}.gallery .lines p{border-left:2.5px solid var(--accent);padding-left:.8em}
  /* 4 Iconic Artistic Film Styles: Watercolor, Woodblock, Radar, Cinema35 */
  .watercolor article{background-color:#f6f1e6;background-image:radial-gradient(ellipse 68% 54% at 18% 22%,rgba(43,91,132,.14),transparent 62%),radial-gradient(ellipse 64% 52% at 84% 78%,rgba(196,120,76,.13),transparent 64%),linear-gradient(180deg,#f8f4ea 0%,#f0e8d7 100%);color:#231f1b}
  .watercolor h1{font-family:Georgia,"Songti SC","Kaiti SC",serif;color:#1d1a16;font-weight:700;letter-spacing:-.02em}
  .watercolor .name{color:#2b5b84;letter-spacing:.12em}
  .watercolor .lines{color:#352f29}.watercolor .lines p{border:1.5px dashed color-mix(in srgb,var(--accent) 42%,rgba(35,31,27,.22));background:rgba(255,253,247,.76);border-radius:14px}
  .woodblock article{background-color:#efe6d3;background-image:radial-gradient(ellipse 85% 65% at 82% 16%,rgba(200,75,49,.11),transparent 62%),linear-gradient(180deg,#f2ead8 0%,#e7dcc5 100%);color:#1b2430}
  .woodblock article::after{content:"";position:absolute;inset:3.2%;border:3px solid #1b2430;pointer-events:none}
  .woodblock h1{font-family:Georgia,"Songti SC",serif;color:#141b24;font-weight:800;letter-spacing:-.02em}
  .woodblock .name{color:#c84b31;font-weight:750;letter-spacing:.18em}
  .woodblock .lines p{border:2px solid #1b2430;border-left:6px solid var(--accent);background:#f7f1e3;border-radius:3px;box-shadow:4px 4px 0 rgba(27,36,48,.16)}
  .radar article{background-color:#061116;background-image:radial-gradient(circle at 74% 38%,rgba(45,212,191,.16),transparent 48%),repeating-linear-gradient(0deg,rgba(45,212,191,.06) 0 1px,transparent 1px 48px),repeating-linear-gradient(90deg,rgba(45,212,191,.06) 0 1px,transparent 1px 48px);color:#e6fffa}
  .radar h1{font-family:"SF Mono",ui-monospace,Menlo,monospace;color:#f0fdfa;font-weight:700;letter-spacing:-.03em}
  .radar .name{font-family:"SF Mono",ui-monospace,Menlo,monospace;color:#2dd4bf;letter-spacing:.16em;text-transform:uppercase}
  .radar .lines p{font-family:"SF Mono",ui-monospace,Menlo,monospace;border:1px solid rgba(45,212,191,.32);border-left:3px solid var(--accent);background:rgba(6,24,32,.78);border-radius:4px}
  .cinema35 article{background-color:#131110;background-image:radial-gradient(ellipse 80% 65% at 50% 44%,rgba(226,168,86,.12),transparent 65%),radial-gradient(ellipse 100% 100% at 50% 50%,transparent 52%,rgba(0,0,0,.62) 100%);color:#f5ede0}
  .cinema35 h1{font-family:Didot,"Bodoni MT",Georgia,"Songti SC",serif;color:#fbf4e8;font-weight:650;letter-spacing:-.02em}
  .cinema35 .name{color:#e2a856;letter-spacing:.22em;text-transform:uppercase}
  .cinema35 .lines{color:#d8cfc2}.cinema35 .lines p{border-left:2px solid #e2a856;background:rgba(255,245,230,.05);border-radius:4px}
  /* Quiet-chrome & Tonal Design System themes */
  #stage:is(.graphite,.linen,.expressive,.precision)::after{display:none}
  #stage:is(.graphite,.linen,.expressive,.precision) article::before{display:none}
  #stage.branded:is(.graphite,.linen) article{background-color:var(--film-surface);background-image:none}
  .graphite article{background-color:#121214;background-image:linear-gradient(180deg,#151518 0%,#111113 100%);color:#f4f4f5}
  .graphite h1{color:#fafafa;font-weight:580;letter-spacing:-.034em;text-shadow:none}
  .graphite .name{color:#a1a1aa;text-transform:none;letter-spacing:.02em;font-weight:500}
  .graphite .title .name::after{width:28px;height:1.5px;background:var(--accent)}
  .graphite .lines{color:#d4d4d8}
  .graphite .lines p{border-left:1.5px solid rgba(255,255,255,.14);background:#18181b;border-radius:10px;box-shadow:none;padding:.58em .92em}
  #stage.graphite .compare .lines p{border:1px solid rgba(255,255,255,.08);background:#18181b;box-shadow:none;border-radius:12px}
  #stage.graphite .compare .lines p:last-child{border-color:color-mix(in srgb,var(--accent) 42%,rgba(255,255,255,.12));background:#1c1c20;box-shadow:none}
  .graphite .chart-track{background:rgba(255,255,255,.06)}
  #stage.graphite .bar{background:#3f3f46;box-shadow:none}
  #stage.graphite .chart-row:nth-child(2) .bar{background:var(--accent);box-shadow:none}
  .linen article{background-color:#f5f3ee;background-image:linear-gradient(180deg,#f7f5f0 0%,#f2efe8 100%);color:#18181b}
  .linen h1{color:#18181b;font-weight:580;letter-spacing:-.032em;text-shadow:none}
  .linen .name{color:#52525b;text-transform:none;letter-spacing:.02em;font-weight:500}
  .linen .title .name::after{width:28px;height:1.5px;background:var(--accent)}
  .linen .lines{color:#3f3f46}
  .linen .lines p{border-left:1.5px solid rgba(24,24,27,.16);background:#ffffff;border-radius:10px;box-shadow:0 1px 2px rgba(24,24,27,.04);padding:.58em .92em}
  .linen .chart-track{background:rgba(24,24,27,.07)}
  #stage.linen .bar{background:#a1a1aa;box-shadow:none}
  #stage.linen .chart-row:nth-child(2) .bar{background:var(--accent);box-shadow:none}
  .swiss article{background-color:#f7f5f0;background-image:radial-gradient(ellipse 65% 55% at 88% 12%,color-mix(in srgb,var(--accent) 9%,transparent),transparent 65%);color:#111317}
  .swiss h1{color:#0b0c0e;font-weight:820;letter-spacing:-.055em}
  .swiss article::after{content:"";position:absolute;left:9%;right:9%;top:8.5%;height:4px;background:#111317}
  .swiss .lines{color:#262930}
  .swiss .lines p{border-left:4px solid var(--accent);padding-left:.7em}
  .cyber article{background:radial-gradient(ellipse at 80% 20%,#112942 0%,#07111e 60%,#03070e 100%);color:#e2f1ff}
  .cyber article::before{opacity:.48;background-size:44px 44px;background-image:linear-gradient(90deg,rgba(56,189,248,.16) 1px,transparent 1px),linear-gradient(rgba(56,189,248,.16) 1px,transparent 1px)}
  .cyber h1{color:#f0f9ff;font-family:"SF Mono",Menlo,"PingFang SC",sans-serif;letter-spacing:-.04em}
  .cyber .lines{color:#bae6fd}
  .cyber .bar{background:linear-gradient(90deg,var(--accent),#22d3ee);box-shadow:0 0 18px rgba(56,189,248,.35)}
  .stage-objects{padding-right:59%}
  .stage-objects h1{font-size:calc(var(--headline)*.81)}
  .stage-objects .lines{font-size:calc(var(--body)*.83)}
  .atlas .stage-objects .lines p{border-left:0;padding-left:0}
  .stage-objects figure{right:6%;width:40%;top:10%;height:37%}
  .stage-objects.has-image h1,.stage-objects.has-image .lines{max-width:none}
  .stage-objects.page{padding-right:58%;justify-content:center}
  .mobile .stage-objects{justify-content:start;padding:8% 9% 16%}
  .mobile .stage-objects figure{right:8%;width:84%;top:26%;height:28%;bottom:auto}
  .px-object-stage{position:absolute;inset:0;z-index:4;pointer-events:none}
  .px-film-object{position:absolute;transform:translate(-50%,-50%);border:.065em solid #c7efdc65;border-radius:.48em;background:#102d24;
    box-shadow:0 .45em 1em #04120c70;pointer-events:auto}
  .px-film-object[hidden]{display:none}
  #stage .px-joint-object{transform:none;border:0;background:transparent;box-shadow:none;pointer-events:none}
  .px-joint-object svg{display:block;width:100%;height:100%}
  .px-joint-object :is(polyline,circle){pointer-events:visiblePainted}
  #stage .px-ball-object{border-radius:50%;background:transparent;border:0;box-shadow:none}
  .px-ball-object :is(.px-object-label,.px-object-value){display:none}
  #stage .px-loose-prop{background:transparent;border:0;box-shadow:none}
  .px-loose-prop :is(.px-object-label,.px-object-value){display:none}
  #stage :is(.junction,.receiver){--route-bed:var(--film-surface,#23303c);justify-content:flex-start;padding:8% 8% 0}
  #stage :is(.junction,.receiver) h1{max-width:86%;font-size:calc(var(--headline)*.78);position:relative;z-index:1}
  #stage.mobile :is(.junction,.receiver) h1{max-width:100%;font-size:var(--headline)}
  #stage:is(.editorial,.paper,.ink) :is(.junction,.receiver){--route-bed:var(--film-surface,#e4dccd)}
  .route-guide{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .route-name{position:absolute;z-index:1;width:max-content;max-width:23%;font-size:var(--route-label);line-height:1.25;text-align:center;
    overflow-wrap:anywhere;color:inherit;font-weight:540}
  .route-name.route-arrived{font-weight:750}
  .px-film-object :is(canvas,.px-prop-art){position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
  .px-object-label,.px-object-value{position:absolute;font-weight:680;line-height:1;pointer-events:none}
  .px-object-label{left:.7em;top:.42em;color:#eff7eb;font-size:.74em}
  .px-object-value{right:.46em;bottom:.4em;font-variant-numeric:tabular-nums}
  #stage.branded article{background-color:var(--film-surface);
    background-image:
      radial-gradient(ellipse 78% 58% at 82% 16%,color-mix(in srgb,var(--accent) 26%,transparent),transparent 66%),
      radial-gradient(ellipse 68% 54% at 14% 88%,color-mix(in srgb,var(--accent) 14%,transparent),transparent 68%),
      linear-gradient(158deg,rgba(255,255,255,.04) 0%,transparent 42%,rgba(0,0,0,.22) 100%);
    color:var(--film-text)}
  #stage.branded article::before{opacity:.22}
  #stage.branded :is(h1,.lines,.source,.px-object-label){color:var(--film-text)}
  #stage.branded .lines p{background:transparent}
  #stage.branded .bar{background:var(--accent)}
  #stage.branded .px-film-object{background:var(--film-surface);border-color:var(--accent)}
  #stage.branded .px-loose-prop:has(>.px-prop-art){background:transparent;border:0}
  #stage.branded #caption{background:var(--film-surface);color:var(--film-text)}
  /* Shared tonal roles. Branded scenes retain the author canvas, headline and accent. */
  #stage:is(.expressive,.precision){
    --film-surface:var(--px-canvas);--film-text:var(--px-ink-primary);
    font-family:var(--px-font-body);font-feature-settings:var(--px-font-features)}
  #stage:is(.expressive,.precision) article{background:var(--px-canvas);color:var(--px-ink-primary)}
  #stage:is(.expressive,.precision) h1{color:var(--px-ink-primary);font-family:var(--px-font-display);
    font-weight:var(--px-weight-display);letter-spacing:var(--px-tracking-display);line-height:var(--px-line-height-display);text-shadow:none}
  #stage:is(.expressive,.precision) .source{color:var(--px-ink-tertiary)}
  #stage:is(.expressive,.precision) .lines{color:var(--px-ink-secondary);font-weight:var(--px-weight-body)}
  #stage:is(.expressive,.precision) :is(.lines p,.lane-card){background:var(--px-surface-card);
    border:1px solid var(--px-outline-subtle);border-radius:var(--px-radius-card);box-shadow:none}
  #stage:is(.expressive,.precision) .lane-card{color:var(--px-ink-secondary)}
  #stage:is(.expressive,.precision) .compare .lines p{background:var(--px-surface-card);
    border:1px solid var(--px-outline);border-radius:var(--px-radius-card);box-shadow:none}
  #stage:is(.expressive,.precision) .compare .lines p:last-child{background:var(--px-primary-container);
    color:var(--px-on-primary-container);border-color:var(--px-outline-strong);box-shadow:none}
  #stage:is(.expressive,.precision) .title .lines p{background:none;border:0}
  #stage:is(.expressive,.precision) .chart-track{background:var(--px-surface-low);border-radius:var(--px-radius-pill);border:1px solid var(--px-outline-subtle)}
  #stage:is(.expressive,.precision) .bar{background:var(--px-secondary);border-radius:var(--px-radius-pill);box-shadow:none}
  #stage:is(.expressive,.precision) .chart-row:nth-child(2) .bar{background:var(--accent)}
  #stage:is(.expressive,.precision) #caption{background:var(--px-canvas);color:var(--px-ink-primary);border-radius:var(--px-radius-control)}
  .expressive .name{display:inline-flex;align-items:center;width:fit-content;padding:7px 14px;border-radius:var(--px-radius-chip);
    background:var(--px-primary-container);color:var(--px-on-primary-container);text-transform:none;letter-spacing:.01em;font-weight:600;margin-bottom:1.1em}
  .expressive .title .name::after{display:none}
  #stage.expressive .lines p{padding:.95em 1.25em}
  #stage.expressive .compare .lines p{padding:1.45em 1.55em;border-radius:var(--px-radius-panel)}
  #stage.expressive .title .lines p,#stage.precision .title .lines p{padding:0}
  #stage.expressive :is(.chart-track,.bar){height:1.45em}
  .precision .name{color:var(--px-ink-tertiary);text-transform:none;letter-spacing:.01em;font-weight:var(--px-weight-display)}
  .precision .title .name::after{width:32px;height:1.5px;background:var(--accent)}
  #stage.precision .lines p{padding:.7em 1.05em}
  #stage .showcase{padding:0;background:var(--film-surface,#f4f1e9);color:var(--film-text,#162c30)}
  .showcase::before,.showcase::after{display:none}
  #stage .showcase figure{inset:0 0 auto;width:100%;height:58%;overflow:hidden;transform:none;filter:none;outline:0}
  .showcase figure video{object-fit:fill;max-width:none}
  #stage .showcase .name{position:absolute;top:61%;left:7%;margin:0;color:var(--film-text,#162c30);font-size:calc(var(--headline)*.32);letter-spacing:.035em;font-weight:650}
  .showcase .name::before{content:"";display:inline-block;vertical-align:.08em;width:.58em;height:.58em;border-radius:50%;background:var(--accent);margin-right:.4em}
  #stage .showcase h1{position:absolute;top:66%;left:7%;right:6%;max-width:none;font-size:var(--headline);line-height:1.12;white-space:pre-line;letter-spacing:-.055em;color:var(--film-text,#162c30)}
  #stage .showcase .lines{position:absolute;right:7%;top:61.5%;margin:0;max-width:50%;font-size:calc(var(--headline)*.26);color:var(--film-text,#162c30)}
  #stage .showcase .lines p{border:0;padding:0;background:none}
  #stage .showcase figure::after{content:"";position:absolute;left:0;bottom:0;height:4px;width:var(--elapsed);background:var(--accent)}
  #stage:has(.showcase[data-current]) #caption{bottom:4%;left:7%;transform:none;max-width:86%;text-align:left;padding:0;border-radius:0;background:transparent;color:var(--film-text,#162c30);font-size:var(--reel-caption);line-height:1.35}
  ${typeLayoutStyles}
  ${devLayoutStyles}
  ${threeDLayoutStyles}
  ${operationStyle}
  ${musicSceneStyles}
  ${adjustmentStyles}
  #stage h1,#stage .lines p{overflow-wrap:anywhere}
  #stage.mobile:not(.branded) .title h1{font-size:calc(var(--headline)*1.04)}
  #stage .title[data-push]::before{opacity:var(--focus);mask-image:none;background:
    radial-gradient(ellipse 42% 56% at 32% 47%,color-mix(in srgb,var(--accent) 20%,transparent),transparent)}
  #stage:not(.branded):is(.watercolor,.woodblock,.cinema35,.radar) :is(.wordmark,.poster,.readout){
    --ink:var(--art-text);background:var(--art-stock);color:var(--art-text)}
  #stage.watercolor{--art-stock:#f6efdc;--art-text:#29221e}
  #stage.woodblock{--art-stock:#efe6d3;--art-text:#1b2430}
  #stage.radar{--art-stock:#07171b;--art-text:#d9fffa}
  #stage.cinema35{--art-stock:#131110;--art-text:#fff1df}
  #stage.watercolor:not(.branded) article:not(.wordmark,.poster,.readout)::before{
    opacity:.75;mask-image:none;background:
    radial-gradient(ellipse 43% 51% at 4% 0%,#487d9042,transparent 72%),
    radial-gradient(ellipse 31% 54% at 94% 84%,#d4956854,transparent 73%),
    repeating-linear-gradient(67deg,#65432109 0 1px,transparent 1px 4px)}
  #stage.woodblock:not(.branded) article:not(.wordmark,.poster,.readout)::before{opacity:.8;mask-image:none;
    background:radial-gradient(circle at 82% 21%,#c84b312b 0 8%,transparent 8.1%),
    repeating-radial-gradient(ellipse 38% 13% at 85% 115%,transparent 0 14px,#14283d18 15px 17px,transparent 18px 23px);
    clip-path:polygon(0 87%,68% 71%,70% 0,100% 0,100% 100%,0 100%)}
  #stage.radar:not(.branded) article:not(.wordmark,.poster,.readout)::before{opacity:.5;mask-image:none;
    background:repeating-radial-gradient(circle at 78% 47%,transparent 0 8%,#46ddcd55 8.05% 8.16%,transparent 8.25% 12%),
    conic-gradient(from 30deg at 78% 47%,#2dd4bf55,transparent 48deg)}
  #stage.cinema35::after{background:
    radial-gradient(ellipse at center,transparent 58%,#130c0780),
    repeating-linear-gradient(93deg,#fee9c006 0 1px,transparent 1px 3px),
    repeating-linear-gradient(2deg,#ffe6d109 0 1px,transparent 1px 4px)}
  #stage.has-preset:not(.branded) article{background:var(--pl-vibe-surface);color:var(--pl-vibe-text)}
  #stage.has-preset:not(.branded) :is(h1,.lines,.name,.source){
    color:var(--pl-vibe-text);-webkit-text-fill-color:currentColor;background-image:none}
  #stage.has-preset:not(.branded) .lines p{background:color-mix(in srgb,var(--pl-vibe-text) 8%,var(--pl-vibe-surface))}
  #stage.has-preset:not(.branded) .name{color:var(--pl-vibe-accent)}
  article::before{opacity:calc(.19 * var(--pl-glow,1))}
  #stage article[data-push] h1{transform-origin:left center}
  #stage [data-pixeloop-edit="title"]{text-wrap:balance}
  #stage [data-pixeloop-edit="lines"]{text-wrap:pretty}
  ${film.scenePlan.scenes.some(s=>s.continuous)?continuousStyles:''}
  ${film.scenePlan.scenes.some(s=>s.flow?.story?.art)?flowStageStyles:''}
  ${film.scenePlan.scenes.some(s=>s.relief)?reliefStyles:''}
  ${film.scenePlan.scenes.some(s=>s.material)?materialStyles:''}
  ${hasStudy?studyStyles:''}
  ${filmFontCSS(film.typefaces,true)}
  </style></head><body><main id="stage"></main><script>
  const book=${safe}, stage=document.getElementById('stage');
  ${continuousScript(film.scenePlan.scenes)}
  ${flowStageScript(film.scenePlan.scenes)}
  ${reliefScript(film.scenePlan.scenes)}
  const width=book.width,height=book.height, size=Math.min(width,height);
  stage.style.width=width+'px';stage.style.height=height+'px';
  stage.style.setProperty('--accent',book.tonal?'var(--px-primary)':book.plan.brand.accent);
  stage.classList.add(book.plan.brand.style);
  const palette=book.plan.brand.palette;
  if(palette){
    stage.classList.add('branded');
    stage.style.setProperty('--film-surface',palette.surface);
    stage.style.setProperty('--film-text',palette.text);
  }
  if(book.preset&&!palette){
    stage.classList.add('has-preset');
    stage.style.setProperty('--accent','var(--pl-vibe-accent)');
  }
  for(const [key,factor] of [['headline',.088],['body',.038],['small',.027],['micro',.021]])
    stage.style.setProperty('--'+key,'calc('+Math.round(size*factor)+'px * var(--pl-type-scale,1))');
  stage.style.setProperty('--reel-caption',Math.round(width*.033)+'px');
  stage.style.setProperty('--route-label',Math.round(Math.max(size*.035,width*.031))+'px');
  stage.style.setProperty('--subtitle',Math.max(18,Math.round(size*(height>width*1.15?.043:.035)))+'px');
  if(width<height)stage.classList.add('mobile');
  const resize=()=>stage.style.setProperty('--zoom',Math.min(innerWidth/width,innerHeight/height));
  window.addEventListener('resize',resize);resize();
  function add(parent,tag,value,style){
    const node=document.createElement(tag);if(value)node.textContent=value;if(style)node.className=style;parent.append(node);return node;
  }
  const type=(${filmType.toString()})(width,height);
  const sceneSampler=(${createObjectSampler.toString()})(width,height,${solveJoint.toString()});
  const makeTray=${makeReceivingTray.toString()};
  const guides=new Map();
  const installEdits=${installSceneEdits.toString()};
  const activeFrames=scene=>scene.frames-Math.max(0,(scene.holdFrames??0)-1);
  const motionPhase=${motionPhase.toString()};
  ${film.scenePlan.scenes.some(s=>s.material)?'const materialView='+materialView.toString()+';const createMaterial='+createMaterial.toString()+';':''}
  ${hasStudy?'const measurementStage='+measurementStage.toString()+';':''}
  const cuts=book.plan.scenes.map((scene,index)=>{
    const article=add(stage,'article','',scene.layout+(scene.asset?' has-image':'')+(scene.objects.length?' stage-objects':''));
    article.dataset.pixeloopScene=scene.id;
    if(scene.motion==='push')article.dataset.push='';
    const action=scene.holdFrames?{...scene,frames:activeFrames(scene)}:scene;
    if(book.plan.brand.name&&book.plan.brand.name!==scene.title) add(article,'span',book.plan.brand.name,'name');
    if(!scene.flow?.story || !scene.flow.nodes.some(n=>n.label===scene.title))
      add(article,'h1',scene.title);
    for(const el of article.querySelectorAll('h1,.name')){
      if(/[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}]/u.test(el.textContent))el.classList.add('pl-cjk');
    }
    if(scene.study){
      guides.set(scene.id,measurementStage(article,scene,book,add));
      installEdits(article,scene,width,height);
      return article;
    }
    if(scene.continuous)guides.set(scene.id,buildStudy(article,action,width,height,book.plan.brand,mediaStudies[scene.continuous.motif],impactTimes));
    if(scene.rhythm)guides.set(scene.id,(${createRhythmPicture.toString()})(article,scene,width,height,book.fps));
    if(scene.layout==='junction')guides.set(scene.id,(${createRouteGuide.toString()})(article,scene,width,height,makeTray));
    if(scene.layout==='receiver')guides.set(scene.id,(${createReceivingGuide.toString()})(article,scene,book.plan.scenes[index-1],width,height,sceneSampler,makeTray));
    if(scene.operation)guides.set(scene.id,(${createOperation.toString()})(article,scene,${operationCheckpoints.toString()},${resultFocus.toString()}));
    if(scene.code||scene.terminal||scene.flow){
      const intent=scene.flow?.story?.intent;
      const performance=(scene.flow&&paintFlow(article,action,book,index))??(intent==='parallel'?(${forkPicture.toString()})(article,action):
        intent==='sequence'?(${processPicture.toString()})(article,action):null);
      const devGuide=performance??(scene.flow?.picture?(${flowPicture.toString()})(article,action):(${createDevGuide.toString()})(article,action,width,height,book.fps));
      if(devGuide)guides.set(scene.id,devGuide);
    }
    if(scene.stage3d||scene.model3d||scene.device3d||scene.screencast||scene.redline||scene.infographic||scene.logoreveal||scene.barrace||scene.iso3d||scene.stack3d||scene.parallax25d||scene.explainer||scene.adhook||scene.adoffer||scene.adproof||scene.adcta){
      const guide3d=(${create3dGuide.toString()})(article,action,width,height,book.fps);
      if(guide3d)guides.set(scene.id,guide3d);
    }
    if(scene.asset&&!scene.operation&&!scene.device3d&&!scene.model3d&&!scene.screencast){
      const figure=add(article,'figure');
      if(scene.layout==='presenter'||scene.layout==='showcase'){
        const video=add(figure,'video');
        video.src=scene.asset;video.muted=true;video.playsInline=true;
        video.dataset.start=scene.startFrame/book.fps;video.dataset.duration=scene.frames/book.fps;
        const next=book.plan.scenes[index+1];
        if(next?.fade){
          video.dataset.tail=next.fade/book.fps;
          video.dataset.tailMode=next.blendTail??'auto';
          video.dataset.lastSceneFrame=(scene.frames-1)/book.fps;
        }
        if(scene.excerpt){
          const crop=scene.excerpt;
          video.dataset.offset=crop.offset;
          video.dataset.span=(scene.frames-(crop.holdFrames??0))/book.fps;
          if(crop.holdFrames||!next?.fade)video.dataset.lastFrame=(scene.frames-(crop.holdFrames??0)-1)/book.fps;
          video.dataset.requireSpan='true';
          const reframe=()=>{
            if(scene.material)return;
            const w=figure.clientWidth,h=figure.clientHeight;
            if(!w||!h||!video.videoWidth)return;
            const scale=Math.max(w/(crop.width*video.videoWidth),h/(crop.height*video.videoHeight));
            const vw=video.videoWidth*scale,vh=video.videoHeight*scale;
            video.style.width=vw+'px';video.style.height=vh+'px';
            video.style.left=Math.max(w-vw,Math.min(0,w/2-(crop.x+crop.width/2)*vw))+'px';
            video.style.top=Math.max(h-vh,Math.min(0,h/2-(crop.y+crop.height/2)*vh))+'px';
          };
          video.addEventListener('loadedmetadata',reframe);
          new ResizeObserver(reframe).observe(figure);
        }
      }else{
        const img=add(figure,'img');img.src=scene.asset;img.alt=scene.title;
      }
      if(scene.material)article.classList.add('pl-source');
    }
    if(scene.lanes){
      for(const row of [scene.lanes.top,scene.lanes.bottom]){
        const band=add(article,'div','','lane-band');
        for(let i=0;i<2;i++){
          const repeat=add(band,'div','','lane-repeat');
          repeat.style.gridTemplateColumns='repeat('+row.length+',minmax(0,1fr))';
          if(i)repeat.setAttribute('aria-hidden','true');
          for(const text of row)add(repeat,'span',text,'lane-card');
        }
      }
    }
    if(scene.values.length&&!scene.iso3d){
      const rows=add(article,'div','','chart-rows');
      if(scene.chartNumberWidth){
        const measure=document.createElement('canvas').getContext('2d');
        measure.font='bold '+getComputedStyle(rows).fontSize+' '+getComputedStyle(rows).fontFamily;
        const width=measure.measureText('8'.repeat(scene.chartNumberWidth)+(scene.chart?.unit?' '+scene.chart.unit:'')).width+2;
        rows.style.gridTemplateColumns='minmax(0,25%) minmax(0,1fr) '+width+'px';
      }
      const values=scene.values.map(item=>item.value);
      const [low,high]=scene.chartAxis??scene.chart?.domain??[Math.min(0,...values),Math.max(0,...values)];
      const magnitude=Math.max(-low,high)||1;
      const span=(high/magnitude-low/magnitude)||1;
      const zero=-low/magnitude/span;
      for(const item of scene.values){
        const row=add(rows,'div','','chart-row');
        if(item.id)row.dataset.chartId=item.id;
        add(row,'span',item.label);
        const track=add(row,'div','','chart-track');
        add(track,'i','','chart-zero').style.left=(100*zero)+'%';
        const bar=add(track,'div','','bar');
        const length=item.value/magnitude/span;
        bar.style.left=(100*(zero+Math.min(0,length)))+'%';
        bar.style.width=(100*Math.abs(length))+'%';
        if(!item.value)bar.style.border='0';
        add(row,'strong',String(item.value)+(scene.chart?.unit?' '+scene.chart.unit:''));
      }
    }
    if(scene.lines.length&&!guides.has(scene.id)){
      const lines=add(article,'div','','lines');
      for(const text of scene.lines) add(lines,'p',text);
    }
    if(scene.refs.length)add(article,'small',scene.refs[0].name+' · '+scene.refs[0].label,'source');
    const typeLayout=(${prepareTypeLayout.toString()})(article,action);
    if(typeLayout)guides.set(scene.id,typeLayout);
    if(scene.relief&&!book.preset&&!palette&&!scene.asset&&!scene.objects.length)
      guides.set(scene.id,relief(article,action,book,index));
    installEdits(article,scene,width,height);
    return article;
  });
  // The detail view shares the original image. Clip to its own panel, leaving captions and source labels in place.
  for(const [i,el] of cuts.entries()){
    if(!book.plan.scenes[i].detail)continue;
    const panel=el.querySelector('figure');
    panel.style.overflow='hidden';
  }
  function drawDetail(art,detail,local){
    const img=art.querySelector('img');
    if(!img.naturalWidth||!art.clientWidth||!art.clientHeight)return;
    const ramp=Math.min(Math.max(1,Math.round(book.fps*.24)),Math.floor((detail.endFrame-detail.startFrame)/3));
    const phase=Math.max(0,Math.min(1,(local-detail.startFrame)/ramp,(detail.endFrame-1-local)/ramp));
    const t=phase*phase*(3-2*phase);
    const w=art.clientWidth,h=art.clientHeight;
    const fit=Math.min(w/img.naturalWidth,h/img.naturalHeight);
    const iw=img.naturalWidth*fit,ih=img.naturalHeight*fit;
    const zoom=Math.max(1,Math.min(8,.88*w/(iw*detail.width),.88*h/(ih*detail.height)));
    const bound=(shift,span)=>Math.max(-span,Math.min(span,shift));
    const dx=bound((.5-detail.x-detail.width/2)*iw*zoom,Math.max(0,(iw*zoom-w)/2));
    const dy=bound((.5-detail.y-detail.height/2)*ih*zoom,Math.max(0,(ih*zoom-h)/2));
    img.style.transform='translate('+dx*t+'px,'+dy*t+'px) scale('+(1+(zoom-1)*t)+')';
  }
  function drawChartChange(el,scene,previousEl,previous,local){
    const t=Math.max(0,Math.min(1,local/scene.chart.transitionFrames));
    const phase=t*t*(3-2*t);
    const rows=el.querySelectorAll('.chart-row'),oldRows=previousEl.querySelectorAll('.chart-row');
    const [low,high]=scene.chartAxis;
    const magnitude=Math.max(-low,high)||1, span=(high/magnitude-low/magnitude)||1;
    const base=-low/magnitude/span;
    const shift=previousEl.querySelector('.chart-rows').getBoundingClientRect().top-el.querySelector('.chart-rows').getBoundingClientRect().top;
    const zoom=el.getBoundingClientRect().width/book.width||1;
    rows.forEach((row,i)=>{
      const target=scene.values[i],index=previous.values.findIndex(item=>item.id===target.id);
      const from=previous.values[index].value;
      const value=t===1?target.value:t===0?from:(1-phase)*from+phase*target.value;
      const signed=value/magnitude/span;
      const bar=row.querySelector('.bar');
      bar.style.left=(100*(base+Math.min(0,signed)))+'%';
      bar.style.width=(100*Math.abs(signed))+'%';
      bar.style.borderWidth=value?'':'0';
      row.style.translate='0 '+(1-phase)*(shift/zoom+oldRows[index].offsetTop-row.offsetTop)+'px';
      const displayed=t===0||t===1?value:Number(value.toPrecision(4));
      row.querySelector('strong').textContent=String(displayed)+(scene.chart.unit?' '+scene.chart.unit:'');
    });
  }
  const drawObjects=(${createObjectStage.toString()})(stage,width,height,sceneSampler);
  const formatCaption=${formatCaption.toString()};
  ${motionBlocks['stay-reveal'].code}
  ${motionBlocks['opposed-lanes'].code}
  const caption=add(stage,'div');caption.id='caption';caption.dataset.pixeloopCaption='';
  ${film.scenePlan.scenes.some(s=>s.material)?`
  (${materialCaptions.toString()})(book.plan.scenes,cuts,caption,type,formatCaption,book.captionPunctuation,width,height);
  book.plan.scenes.forEach((scene,i)=>{
    if(scene.material)guides.set(scene.id,createMaterial(cuts[i],scene,width,height,book.fps,materialView,type));
  });`:''}
  const protectTitle=(${titleSafety.toString()})();
  window.pixeloopFrame=async t=>{
    protectTitle.reset();
    window.pixeloopTitleChecks=[];
    const last=book.plan.scenes.at(-1).endFrame-1;
    const energy=Number(document.documentElement.style.getPropertyValue('--pl-energy'))||1;
    const frame=Math.min(last,Math.max(0,Math.floor(t*book.fps+1e-7)));
    const index=book.plan.scenes.findIndex(scene=>scene.endFrame>frame), scene=book.plan.scenes[index];
    // Keep scene selection, text cues and output verification on the integer
    // clock. The shutter can sample continuous motion inside that frame.
    const poseFrame=window.__pixeloopSubframeCapture?Math.max(frame,Math.min(scene.endFrame-1,t*book.fps)):frame;
    const progress=scene.fade?Math.min(1,(poseFrame-scene.startFrame)/scene.fade):1;
    const tType=scene.link?.type;
    const sharedView=scene.relief&&relief?reliefCamera(book.plan.scenes,index,poseFrame,book.fps):null;
    const joint=progress<1&&['morph','blend'].includes(tType)&&cuts[index].classList.contains('px-relief')&&
      cuts[index-1]?.classList.contains('px-relief');
    const pendingGuides=[];
    cuts.forEach((el,i)=>{
      const visible=i===index || (i===index-1&&progress<1);
      el.style.visibility=visible?'visible':'hidden';
      if(i===index&&progress<1&&tType==='wipe'){
        const eased=1-Math.pow(1-progress,3);
        el.style.opacity='1';
        el.style.clipPath='inset(0 '+((1-eased)*100).toFixed(2)+'% 0 0)';
        el.style.transform='';
      }else if(i===index&&progress<1&&tType==='zoom'){
        const eased=1-Math.pow(1-progress,3);
        el.style.opacity=String(eased);
        el.style.clipPath='';
        el.style.transform='scale('+(1.08-0.08*eased).toFixed(4)+')';
      }else if(i===index&&progress<1&&tType==='morph'){
        const eased=1-Math.pow(1-progress,3);
        el.style.opacity=String(eased);
        el.style.clipPath='';
        el.style.transform='';
      }else{
        el.style.opacity=String(i===index?progress:1);
        el.style.clipPath='';
        el.style.transform='';
      }
      el.querySelectorAll('[data-morph-id],h1,.name').forEach(n=>{n.style.transform='';n.style.opacity='';n.style.transformOrigin='';});
      if(el.classList.contains('showcase')||el.classList.contains('pl-source')){
        el.toggleAttribute('data-current',i===index);
        if(visible)el.style.setProperty('--elapsed',(100*frame/book.plan.scenes.at(-1).endFrame)+'%');
      }
      if(!visible)return;
      const current=book.plan.scenes[i], frames=activeFrames(current);
      const localPose=Math.min(frames-1,poseFrame-current.startFrame), span=localPose/Math.max(1,frames-1);
      const timing=current.cadence;
      const travel=timing?motionPhase(span,timing):span;
      const guide=guides.get(current.id);
      const gOut=current.relief&&el.classList.contains('px-relief')
        ?guide(localPose,sharedView??reliefCamera(book.plan.scenes,i,poseFrame,book.fps))
        :guide?.(localPose);
      if(timing&&['poster','readout','wordmark'].includes(current.layout)){
        const readable=current.layout==='wordmark'&&(timing.start>0||!current.fade);
        el.style.setProperty('--type-in',readable?1:travel);
      }
      if(gOut&&typeof gOut.then==='function')pendingGuides.push(gOut);
      if(current.chart?.transitionFrames)drawChartChange(el,current,cuts[i-1],book.plan.scenes[i-1],localPose);
      const art=el.querySelector('figure');
      if(art&&current.detail)drawDetail(art,current.detail,localPose);
      else if(art)art.style.setProperty('--motion-scale',current.motion==='push'?1+.075*travel*energy:1);
      if(current.lanes){
        Array.from(el.querySelectorAll('.lane-band')).forEach((band,i)=>{
          const [,first,second]=window.pixeloopOpposedLanes(Math.max(0,span),i,{period:100,speed:100*current.lanes.cycles});
          band.children[0].style.translate=first+'% 0';
          band.children[1].style.translate=second+'% 0';
        });
      }
      if(current.motion==='stagger'&&!current.study){
        const local=Math.max(0,localPose)/book.fps;
        const count=Math.max(current.lines.length,current.values.length);
        const interval=(current.entry?.intervalFrames??Math.max(1,Math.floor(frames/Math.max(4,count*2))))/book.fps;
        const enter=(current.entry?.enterFrames??Math.max(1,Math.floor(frames/5)))/book.fps;
        for(const group of el.querySelectorAll('.chart-rows,.lines')){
          Array.from(group.children).forEach((node,index)=>{
            const pose=window.pixeloopStayReveal(local,index,{interval,enter,travel:height*.028*energy});
            node.style.opacity=pose.opacity;
            node.style.translate='0 '+pose.translateY+'px';
          });
        }
      }
      if(el.classList.contains('px-relief')){
        // A line can move from subtitle to list item in the next layout.
        // Give the old and new text separate intervals over one camera.
        const notes=el.querySelector('.lines');
        if(notes)notes.style.opacity=joint?String(Math.max(0,(i===index?progress:1-progress)*2-1)):'';
      }
      const copy=el.querySelector('[data-pixeloop-edit="title"]')??el.querySelector('h1');
      if(!copy)return;
      if(timing&&current.motion!=='push'){
        const direction=timing.direction??(current.motion==='slide'?'right':'up');
        const horizontal=direction==='left'||direction==='right';
        const offset=(direction==='right'||direction==='down'?-1:1)*size*(horizontal ? .047 : .029)*energy;
        const axis=horizontal?'--motion-x':'--motion-y';
        copy.style.setProperty(axis,offset*(1-travel)+'px');
        const support=el.querySelector('.lines');
        if(support){
          // Secondary copy follows the headline but lands before the same hold.
          const delayed=timing.end-(timing.end-span)/.82;
          support.style.setProperty(axis,offset*.76*(1-motionPhase(delayed,timing))+'px');
        }
      }else if(!timing){
        const entry=Math.max(0,1-Math.min(1,span*7));
        if(current.motion==='slide')copy.style.setProperty('--motion-x',-45*entry*energy+'px');
        if(current.motion==='reveal')copy.style.setProperty('--motion-y',20*entry*energy+'px');
      }
      if(current.motion==='push'&&(current.layout==='title'||timing)){
        const ease=timing?travel:1-(1-span)**3;
        if(current.layout==='title')el.style.setProperty('--focus',.25+.75*ease);
        if(!art)copy.style.setProperty('--motion-scale',1-.06*(1-ease)*energy);
      }
    });
    drawObjects(scene,book.plan.scenes[index-1],poseFrame);
    if(pendingGuides.length)await Promise.all(pendingGuides);
    const match=joint&&scene.title===book.plan.scenes[index-1].title;
    if(index&&(tType==='morph'||match)&&progress<1)window.pixeloopKit?.morph?.applyMagicMove(cuts[index-1],cuts[index],progress);
    const local=frame-scene.startFrame;
    const cue=(scene.captionPages??scene.cues).find(item=>local>=item.startFrame&&local<item.endFrame);
    type.caption(caption,formatCaption(cue?.text??scene.caption.trim(),cue?.punctuation??book.captionPunctuation),scene);
    if(progress===1){
      const heading=cuts[index].querySelector('[data-pixeloop-edit="title"]');
      const result=protectTitle.fit(heading,stage);
      if(result)window.pixeloopTitleChecks.push({...result,sceneId:scene.id,frame});
    }
  };
  window.pixeloopFrame(0);
  </script></body></html>`;
}
