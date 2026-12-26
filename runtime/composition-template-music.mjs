import {copyFile,mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Invalid,hash} from './domain.mjs';
import {projectPath} from './composition-files.mjs';
import {analyzeAudio} from './composition-audio-analysis.mjs';
import {alignScenesToBeats, musicMarks} from './composition-beat-sync.mjs';
import {composeSound,composeStems} from './composition-sound.mjs';
import {shaFile} from './render.mjs';

const validId=/^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const sectionTypes=['intro','develop','outro'];
const near=(a,b)=>Math.abs(a-b)<1e-6;
const round=t=>Math.round(t*1e6)/1e6;
const identity=track=>track.id??null;

export function readSceneRhythm(raw,layout){
  if(raw==null&&layout!=='music')return;
  if(layout!=='music'||!raw||!['instrumental','lyric'].includes(raw.style)||!sectionTypes.includes(raw.section)||
    raw.binding!==undefined&&!validId.test(raw.binding))throw new Invalid('音乐画面需要段落、表现方式和有效的响应音轨。');
  if(raw.levels!==undefined&&(!Array.isArray(raw.levels)||raw.levels.length>1802||
    raw.levels.some(n=>!Number.isInteger(n)||n<0||n>100)))throw new Invalid('音乐强弱数据无效。');
  const sync=raw.sync;
  if(sync&&(!/^[0-9a-f]{64}$/.test(sync.sha256)||!Number.isInteger(sync.first)||!Number.isInteger(sync.last)||
    !Number.isInteger(sync.fps)||!Number.isFinite(sync.start)||!Number.isFinite(sync.offset)||typeof sync.src!=='string'||
    !['beat','onset','level'].includes(sync.method)))throw new Invalid('音乐同步记录无效，请重新按音轨排版。');
  return {style:raw.style,section:raw.section,...(raw.binding&&{binding:raw.binding}),
    ...(raw.levels&&{levels:raw.levels}),...(sync&&{sync})};
}

function scoreFor(frames,fps,lyric){
  const events=[],beat=fps*(lyric?.625:.5);
  const roots=lyric?[50,46,53,48]:[45,48,41,43];
  function add(frame,length,kind,pitch,level,pan=0){
    if(frame<frames)events.push({frame,lengthFrames:Math.max(1,Math.min(frames-frame,Math.round(length))),kind,pitch,level,pan});
  }
  for(let i=0;Math.round(i*beat)<frames;i++){
    const f=Math.round(i*beat),root=roots[Math.floor(i/8)%4],strong=i%4===0;
    const inBody=f>frames*.22&&f<frames*.83;
    const fade=Math.min(1,.5+f/Math.max(1,fps*1.8),.3+(frames-f)/Math.max(1,fps*1.1));
    add(f,beat*.64,'kick',36,(strong?.72:.48)*fade);
    if(i%2===0)add(f,beat*1.8,'bass',root,.38*fade);
    if(i%2===1)add(f+Math.round(beat*.48),beat*.4,'note',root+ [12,19,15,22][Math.floor(i/2)%4],.38*fade,i%4===1?-.23:.23);
    if(inBody&&i%4===2)add(f,beat*.6,'snare',55,.26*fade);
    if(inBody&&i%2===0)add(f+Math.round(beat*.5),beat*.38,'hat',62,.18*fade,.25);
  }
  return {fps,seed:lyric?1719:829,events};
}

async function makeTrack(dir,duration,fps,lyric,python,signal){
  const scratch=await mkdtemp(join(tmpdir(),'pixeloop-music-'));
  try{
    const frames=Math.round(duration*fps);
    let source;
    try{
      const score=scoreFor(frames,fps,lyric);
      source=(await composeStems({root:scratch,python,duration,score,signal})).tracks[0].path;
    }catch(error){
      signal?.throwIfAborted();
      if(!error.message.includes('NumPy'))throw error;
      const interval=Math.max(.5,Math.ceil(duration/.5/40)*.5);
      const events=Array.from({length:Math.ceil(duration/interval)},(_,i)=>({time:i*interval,kind:i%4===0?'resolve':'accent'}));
      source=(await composeSound({root:scratch,duration,bed:lyric?'warm':'clear',events})).path;
    }
    signal?.throwIfAborted();
    const sha256=await shaFile(source),path='assets/'+sha256.slice(0,24)+'.wav';
    await mkdir(join(dir,'assets'),{recursive:true});
    await copyFile(source,join(dir,path));
    return {id:'music-'+sha256.slice(0,16),name:'原创配乐.wav',path,sha256};
  }finally{await rm(scratch,{recursive:true,force:true});}
}

function alignSections(scenes,from,fps,analysis,method){
  // This operation regenerates the section envelopes, so only the previous
  // envelope is disposable. Preserve voice and authored animation clocks.
  const source=scenes.map(({rhythm,...scene})=>scene);
  const marks=musicMarks(analysis,fps).filter(m=>m.kind===method||m.kind==='energy');
  const aligned=alignScenesToBeats(source,{duration:analysis.duration,marks},fps,{minSeconds:1});
  let cursor=from;
  return scenes.map((scene,i)=>{
    const start=cursor;
    cursor+=aligned.scenes[i].frames;
    return {scene,from:start,to:cursor};
  });
}

export function clearUnusedTemplateMusic(composition){
  const scenes=composition.scenes??[],tracks=composition.audio??[],bindings=composition.soundBindings??[];
  const ids=new Set(scenes.map(s=>s.rhythm?.binding).filter(Boolean));
  const retained=bindings.filter(b=>!b.templateMusic||ids.has(b.id));
  const audio=tracks.filter(t=>!t.templateGenerated||
    scenes.some(s=>s.rhythm?.sync?.src===t.src&&s.rhythm.sync.trackId===identity(t))||
    retained.some(b=>b.src===t.src&&(!b.trackId||b.trackId===t.id)));
  if(retained.length===bindings.length&&audio.length===tracks.length)return composition;
  return {...composition,...(composition.audio&&{audio}),...(composition.soundBindings&&{soundBindings:retained})};
}

// The caller supplies its staging directory. The committed project is never touched.
export async function prepareTemplateMusic({root,templateId,composition,assets=[],ffmpeg='ffmpeg',python,signal,musicPath,sceneIds}){
  if(!['abstract-mv','lyric-cards'].includes(templateId))return {composition,addedAssets:[]};
  const film=structuredClone(composition),{fps}=film,lyric=templateId==='lyric-cards';
  const ids=new Set(sceneIds??film.scenes.map(s=>s.id));
  const start=film.scenes.findIndex(s=>ids.has(s.id));
  const scenes=film.scenes.filter(s=>ids.has(s.id));
  if(!scenes.length||ids.size!==scenes.length||scenes.some((s,i)=>s.layout!=='music'||s!==film.scenes[start+i]||s.frames<fps))
    throw new Invalid('请选取连续的音乐镜头，每镜至少一秒。');
  const first=film.scenes.slice(0,start).reduce((sum,s)=>sum+s.frames,0);
  const span=scenes.reduce((sum,s)=>sum+s.frames,0)/fps,from=first/fps;
  const generated=[];
  let tracks=film.audio??[];
  if(!musicPath&&film.trackSource?.sha256) {
    musicPath=assets.find(asset=>asset.sha256===film.trackSource.sha256)?.path;
    if(!musicPath)throw new Invalid('所选音乐作品的音频尚未导入本工程。');
  }
  if(musicPath){
    projectPath(musicPath);
    tracks=tracks.filter(t=>!(t.templateMusic===true&&t.src!==musicPath&&t.start>=from-1e-7&&t.start+t.duration<=from+span+1e-7));
  }
  const choices=tracks.filter(t=>musicPath?t.src===musicPath:t.role==='music');
  const named=new Map((film.avCues??[]).map(cue=>[cue.id,cue.frame]));
  if(choices.some(t=>t.cue&&!named.has(t.cue))&&film.soundScore){
    const score=JSON.parse(await readFile(join(root,projectPath(film.soundScore)),'utf8'));
    for(const cue of score.cues??[])named.set(cue.id,cue.frame);
  }
  const beginOf=t=>{
    if(t.cue===undefined)return t.start??0;
    if(!named.has(t.cue))throw new Invalid('所选配乐的起始事件已被移除。');
    return (named.get(t.cue)+(t.offsetFrames??0))/fps;
  };
  const covers=t=>{
    const begin=beginOf(t);
    return begin<=from+1e-7&&begin+(t.duration??film.duration-begin)>=from+span-1e-7;
  };
  const covering=choices.filter(covers);
  if(covering.length>1)throw new Invalid('多个音乐轨覆盖这个区间，请选择用于画面响应的音乐素材。');
  let track=covering[0];
  if(!track&&choices.some(t=>beginOf(t)<from+span&&beginOf(t)+(t.duration??film.duration-beginOf(t))>from))
    throw new Invalid('配乐仅覆盖了部分所选镜头，请调整音轨长度。');
  if(!track){
    let asset=musicPath&&assets.find(a=>a.path===musicPath);
    const synthesize=!musicPath;
    if(musicPath&&!asset)throw new Invalid('请先导入选定的音乐素材。');
    if(!asset){
      asset=await makeTrack(root,span,fps,lyric,python,signal);
      if(!assets.some(a=>a.path===asset.path))generated.push(asset);
    }
    const id='template-'+hash([asset.path,first]).slice(0,16);
    if(tracks.some(t=>t.id===id))throw new Invalid('已有同编号的音乐轨，请先调整其播放范围。');
    track={id,src:asset.path,start:from,offset:0,duration:span,gain:1,role:'music',templateMusic:true,...(synthesize&&{templateGenerated:true})};tracks.push(track);
  }
  if(track.gain!==undefined&&(!Number.isFinite(track.gain)||track.gain<=0))throw new Invalid('音乐模板需要可听的音乐轨。');
  const src=projectPath(track.src),startAt=beginOf(track),offset=track.offset??0,sourceAt=offset+from-startAt;
  const sha256=await shaFile(join(root,src));
  const imported=assets.find(a=>a.path===src);
  if(imported?.sha256&&imported.sha256!==sha256)throw new Invalid('所选音轨已被替换，请重新导入。');
  const analysis=await analyzeAudio(root,src,ffmpeg,signal,python,'full',{offset:sourceAt,duration:span});
  if(analysis.duration+.021<span)throw new Invalid('所选音频实际长度不足，请使用覆盖所有目标镜头的配乐。');
  const levels=analysis.levels,peak=Math.max(...levels);
  if(peak*(track.gain??1)<.002)throw new Invalid('所选音轨没有可辨的声音，请更换音轨或调整音量。');
  const useBeats=analysis.beatConfidence>=.35&&analysis.beats?.length;
  const hits=useBeats?analysis.beats:(analysis.onsets?.length?analysis.onsets:analysis.anchors).map(row=>row.at);
  const method=useBeats?'beat':hits.length?'onset':'level';
  const binding='music-'+hash([src,identity(track),from,span]).slice(0,18);
  const points=[...new Set(hits.filter(at=>at>=0&&at<span).map(at=>round(at+sourceAt)))];
  const cutFrames=hits.map(at=>first+Math.round(at*fps));
  const ranges=alignSections(scenes,first,fps,analysis,method);
  const previousBindings=new Set(scenes.map(s=>s.rhythm?.binding).filter(Boolean));
  const retained=new Set(film.scenes.filter(s=>!ids.has(s.id)).map(s=>s.rhythm?.binding).filter(Boolean));
  film.soundBindings=(film.soundBindings??[]).filter(b=>retained.has(b.id)||
    b.id!==binding&&!previousBindings.has(b.id)&&b.templateMusic!==true);
  if(points.length&&!film.soundBindings.some(b=>b.id===binding)){
    film.soundBindings.push({id:binding,src,templateMusic:true,...(track.id&&{trackId:track.id}),sha256,kind:method,band:'full',
      offsetFrames:0,attackFrames:0,releaseFrames:Math.max(1,Math.round(fps*.28)),floor:0,points});
  }
  for(const [i,r] of ranges.entries()){
    const {scene}=r;
    const bins=Math.ceil((r.to-r.from)/fps*10)+1;
    const energy=Array.from({length:bins},(_,j)=>{
      const index=Math.min(levels.length-1,Math.floor(((r.from-first)/fps+j*.1)*10+1e-8));
      return Math.round(100*Math.sqrt(levels[index]/peak));
    });
    const pulseTimes=points.map(at=>round(at+startAt-offset)).filter(at=>at>=r.from/fps&&at<r.to/fps);
    scene.frames=r.to-r.from;
    scene.rhythm={style:lyric?'lyric':'instrumental',section:scene.rhythm?.section??sectionTypes[Math.min(i,2)],
      ...(points.length&&{binding}),levels:energy,
      sync:{src,trackId:identity(track),sha256,fps,first:r.from,last:r.to,start:startAt,offset,method,pulseDigest:hash(pulseTimes)}};
  }
  film.audio=tracks;
  const timing={method,source:src,sha256,events:points.length,sections:ranges.map((r,i)=>({id:r.scene.id,from:r.from/fps,to:r.to/fps,
      boundary:i===0?'start':cutFrames.includes(r.from)?method:'editorial'})),
    ...(useBeats&&{tempo:analysis.tempo,confidence:analysis.beatConfidence}),...(lyric&&{lyrics:'section_cards'})};
  return {composition:clearUnusedTemplateMusic(film),addedAssets:generated,timing};
}

// Reproject only sections whose source, placement and pulse digest have
// already matched in the old timeline. The new timeline verifies them again.
export function reframeSections(raw,film){
  if(film.musicIssues?.length||!raw.scenes)return;
  let first=0;
  for(const scene of raw.scenes){
    const last=first+scene.frames;
    const rhythm=scene.rhythm,sync=rhythm?.sync;
    if(scene.layout==='music'&&sync){
      const origin=raw.audio?.find(t=>t.src===sync.src&&identity(t)===sync.trackId);
      const binding=film.soundBindings?.find(b=>b.id===rhythm.binding);
      if(origin&&origin.cue===undefined&&near(origin.start??0,sync.start)&&near(origin.offset??0,sync.offset)){
        const pulses=(binding?.points??[]).filter(at=>at>=first/raw.fps&&at<last/raw.fps);
        scene.rhythm={...rhythm,sync:{...sync,first,last,fps:raw.fps,pulseDigest:hash(pulses)}};
      }
    }
    first=last;
  }
}

export async function checkTemplateMusic(plan,tracks,bindings,fps,root){
  const hashes=new Map(),issues=[];
  for(const scene of plan?.scenes??[]){
    if(scene.layout!=='music')continue;
    const r=scene.rhythm,sync=r?.sync;
    const track=sync&&tracks.find(t=>t.src===sync.src&&identity(t)===sync.trackId);
    let valid=track&&track.gain>0&&fps===sync.fps&&sync.first===scene.startFrame&&sync.last===scene.endFrame&&
      near(track.start,sync.start)&&near(track.offset,sync.offset)&&track.start+track.duration>=(scene.endFrame/fps)-1e-6;
    if(valid){
      if(!hashes.has(track.src))hashes.set(track.src,await shaFile(join(root,track.src)));
      const binding=bindings.find(b=>b.id===r.binding&&b.src===track.src&&b.kind===sync.method);
      const pulseTimes=(binding?.points??[]).filter(at=>at>=scene.startFrame/fps&&at<scene.endFrame/fps);
      valid=hashes.get(track.src)===sync.sha256&&(sync.method==='level'||!!binding)&&hash(pulseTimes)===sync.pulseDigest;
    }
    if(!valid)issues.push({kind:'music-sync',at:scene.startFrame/fps,reason:'镜头「'+scene.title+'」的音乐、时钟或段落已变动，请按当前音轨重新同步此模板。'});
  }
  return issues;
}

// The drawing is evaluated at a film frame. Paths persist between frames, including seeks.
export function createRhythmPicture(article,scene,width,height,fps){
  const rhythm=scene.rhythm,lyric=rhythm.style==='lyric',section=rhythm.section;
  const namespace='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(namespace,'svg');
  svg.setAttribute('viewBox','0 0 1000 700');
  svg.setAttribute('preserveAspectRatio','none');
  svg.setAttribute('aria-hidden','true');
  svg.classList.add('music-field');article.prepend(svg);
  article.classList.add(lyric?'lyric-field':'instrumental-field');
  const colors=['#a0b5ff','#68ced2','#eee6a3','#f0a67d'];
  const threads=Array.from({length:19},(_,index)=>{
    const path=document.createElementNS(namespace,'path');
    path.setAttribute('fill','none');
    path.setAttribute('stroke',index%5===0?'var(--accent)':colors[Math.floor(index/5)]);
    path.setAttribute('stroke-width',index%5===0?'2.8':'1.25');
    path.setAttribute('opacity',index%5===0?'.9':'.65');
    svg.append(path);return path;
  });
  const accent=document.createElementNS(namespace,'circle');
  accent.setAttribute('cx','640');accent.setAttribute('fill','var(--accent)');svg.append(accent);
  const phase=section==='intro'?.6:section==='develop'?2.1:3.6;
  return local=>{
    const seconds=(scene.startFrame+Math.max(0,local))/fps;
    const cursor=local/fps*10,bin=Math.max(0,Math.floor(cursor));
    const energy=rhythm.levels??[],left=energy[Math.min(bin,energy.length-1)]??0;
    const right=energy[Math.min(bin+1,energy.length-1)]??left;
    const level=(left+(right-left)*(cursor-bin))/100;
    const pulse=rhythm.binding?window.pixeloopSoundLevel?.(rhythm.binding,seconds)??0:0;
    const center=lyric?510:350,full=section==='develop'?1.17:section==='outro'?.79:.92;
    const yAt=(x,n)=>center+full*(
      Math.sin(x*.006+phase+seconds*.42+n*.085)*(lyric?25:62)+
      Math.sin(x*.013-seconds*.56+phase+n*.115)*(14+level*36+pulse*30)+
      (n-9)*(3.3+level*1.8+pulse*2.1)*(.68+.38*Math.sin(x*.009+seconds*.22)));
    for(let n=0;n<threads.length;n++){
      const points=[];
      for(let x=-40;x<=1040;x+=12)points.push((x===-40?'M':'L')+x+' '+yAt(x,n).toFixed(2));
      threads[n].setAttribute('d',points.join(''));
    }
    accent.setAttribute('cy',yAt(640,9).toFixed(2));accent.setAttribute('r',(2.8+pulse*7).toFixed(2));
  };
}

export const musicSceneStyles=`
#stage article.music{justify-content:flex-start;align-items:flex-start;background:var(--film-surface,#141424);isolation:isolate;padding:9%}
#stage article.music::before,#stage article.music::after{content:none}
.music-field{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
#stage article.music .name{display:none}
#stage article.instrumental-field h1{margin:0;font-weight:500;font-size:var(--body);letter-spacing:.06em;color:var(--film-text,#f5f0eb)}
#stage article.lyric-field h1{margin:0;position:absolute;left:9%;right:9%;top:23%;font-size:calc(var(--headline)*.91);
font-weight:550;letter-spacing:.015em;line-height:1.3;overflow-wrap:anywhere;color:var(--film-text,#f5f0eb)}
#stage.mobile article.lyric-field h1{top:26%;font-size:calc(var(--headline)*1.12)}
`;
