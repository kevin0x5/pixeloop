import { writeZip } from './zip-export.mjs';
import { randomUUID } from 'node:crypto';
import { copyFile, link, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { hash, Invalid } from './domain.mjs';
import { shaFile } from './render.mjs';
import { readSoundScore } from './composition-render.mjs';
import { demoSlots, demoSounds } from './studio-demo.mjs';
import { surfaceMotion } from './studio-surface.mjs';
import { measureAttacks } from './studio-balance.mjs';
import { voiceActivity } from './composition-ducking.mjs';
import { musicBrief, requestedMood, tempoRequest } from './studio-music-brief.mjs';
import { resolvePassages } from './studio-passages.mjs';
import { performanceIntent, atmosphereIntent, soundtrackIntent, selectEffects } from './studio-intent.mjs';
import { planAtmosphere, blendLocations, listeningMix } from './studio-atmosphere.mjs';
import { renderStem } from './studio-stems.mjs';
import { scoreCues } from './composition-score.mjs';
import { contactRig } from './contact-rig.mjs';
import { getRigidStudy } from './rigid-study.mjs';
import { transferRig } from './transfer-study.mjs';
import { followContinuousSound } from './continuous-direction.mjs';
import { pictureDirection, fitTempo } from "./picture-direction.mjs";
import { synthMoods, motionCueFrame, operationSounds, planAutoSfxFromScenes, synthesizeSfxTrack, synthesizeStudioBundle } from './synth-engine.mjs';

const parts = ['melody', 'arp', 'pad', 'bass', 'drums'];
const cueNames = {
  focus:'界面推近', press:'按下按钮',result:'操作完成',branch:'分开',merge:'汇合',baseline:'原始数据',reading:'结果揭晓',drop:'放入',extract:'提取',flag:'发现重复',deduplicate:'移除重复',export:'完成导出',
  contact:'接触', hero:'主角出场', return:'片尾', handoff:'切换镜头', click:'点击', item:'要点出现',
  explode:'部件展开', output:'显示结果', highlight:'高亮', reveal:'内容出现', resolve:'收尾',
};
const soundNames = {
  knock:'碰撞声', droplet:'水滴声', pour:'水流声', impact:'重音', tick:'短音', click:'点击声', pop:'弹出声', riser:'渐强', resolve:'结束和弦',
  shimmer:'泛音', bassdrop:'低音下滑', chime:'钟声', whoosh:'掠过声', 'swoosh-down':'下落声',
};
const invalidScore = () => new Invalid('此版本的配乐文件缺失或校验失败，请重新生成配乐。', 409);

function clock(raw) {
  const { fps } = raw;
  let frames = 0;
  const scenes = (raw.scenes ?? []).map(scene => {
    const startFrame = frames;
    frames += scene.frames;
    return { ...scene, startFrame };
  });
  if (!scenes.length) frames = Math.round(raw.duration * fps);
  const duration = frames / fps;
  if (!Number.isInteger(fps) || fps < 1 || fps > 120 || !Number.isInteger(frames) || duration < 1 || duration > 180 ||
      scenes.some(scene => !Number.isInteger(scene.frames) || scene.frames < 1))
    throw new Invalid('配乐需要有效的整数帧时间线，片长 1–180 秒。');
  // Frame-rate conversion may change the edit by a fraction of a second.
  // Only actual changes to the cut require new instrumental parts.
  const cut = hash([duration, scenes.map(scene => [scene.id, scene.frames / fps])]);
  return { fps, duration, frames, scenes, cut };
}

function normalizeEvents(cues, timeline, frameLocked = true) {
  if (!Array.isArray(cues) || cues.length > 512) throw new Invalid('拟音事件最多 512 个。');
  const { fps, frames, scenes, duration } = timeline;
  const events = [];
  for (const cue of cues) {
    if (!cue) continue;
    const at = Number(cue.frame != null ? cue.frame / fps : cue.at ?? cue.time ?? 0);
    if (!Number.isFinite(at) || at < 0 || at >= duration || (cue.level ?? .38) <= 0) continue;
    const frame = Math.min(frames - 1, Math.round(at * fps));
    const scene = scenes.findLast(s => s.startFrame <= frame);
    const { kind = 'chime', semantic, level, pitch, duration: span } = cue;
    events.push({ sceneId: cue.sceneId ?? scene?.id, frame, at: frameLocked ? frame / fps : at,
      kind, semantic, level, pitch, duration: span, cueId: cue.cueId,
      ...(cue.demoAnchor && {demoAnchor: cue.demoAnchor}),
      ...(kind==='knock'&&Number.isFinite(cue.impulse)&&cue.impulse>0&&{impulse:cue.impulse}),
      ...(kind==='knock'&&['wood','metal'].includes(cue.material)&&{material:cue.material}),
      ...(Number.isFinite(cue.distance)&&{distance:Math.min(1,Math.max(0,cue.distance))}),
      ...(Number.isFinite(cue.pan)&&{pan:cue.pan}),...(Number.isFinite(cue.velocity)&&{velocity:cue.velocity}),
      ...(frameLocked&&scene&&motionCueFrame(scene,cue.motionAnchor)===frame-scene.startFrame&&{motionAnchor:cue.motionAnchor}),
      ...(frameLocked&&scene?.continuous&&Number.isFinite(cue.phase)&&{phase:cue.phase,
        ...(Number.isFinite(cue.untilPhase)&&{untilPhase:cue.untilPhase})}) });
  }
  return events;
}

// Keep stable, short IDs even when several identical sounds occur in one shot.
// The timeline allows 120 named anchors; extra sounds still play in the WAV.
function publishCues(raw, timeline, events, external) {
  const old = new Set(raw.studioScore?.events?.map(e => e.cueId).filter(Boolean));
  const cues = (raw.avCues ?? []).filter(c => !old.has(c.id));
  const ids = new Set([...cues, ...external].map(c => c.id));
  const reserved = new Set(events.map(event => event.cueId).filter(Boolean));
  for (const event of events) {
    if (ids.size >= 120 || !event.cueId && ids.size + reserved.size >= 120) {
      delete event.cueId;
      continue;
    }
    let id = event.cueId;
    if (!id || ids.has(id)) {
      let n = 0;
      do {
        id = 'studio-' + hash([event.sceneId, event.semantic, event.kind, n++]).slice(0, 20);
      } while (ids.has(id) || reserved.has(id));
    }
    ids.add(id);
    reserved.delete(event.cueId);
    event.cueId = id;
    const scene = timeline.scenes.findIndex(s => s.id === event.sceneId);
    const label = [scene>=0?`镜头 ${scene+1}`:null,
      cueNames[event.semantic] || event.semantic, soundNames[event.kind] || event.kind].filter(Boolean).join(' · ').slice(0,80);
    const kind = ['handoff', 'return'].includes(event.semantic) ? 'transition' : 'action';
    cues.push({ id, frame: event.frame, lengthFrames: 1, kind, label: label || '拟音' });
  }
  scoreCues([...cues, ...external], timeline.frames);
  return cues;
}

function retime(events, before, after, automatic) {
  const old = new Map(before.scenes.map(s => [s.id, s]));
  const next = new Map(after.scenes.map(s => [s.id, s]));
  const result = [];
  for (const event of events) {
    const a = old.get(event.sceneId), b = next.get(event.sceneId);
    if (automatic && a && b && event.demoAnchor && !event.pinned) {
      const target = demoSounds(b, b.startFrame, after.fps).find(c => c.demoAnchor === event.demoAnchor);
      if (target) result.push({ ...event, ...target });
      continue;
    }
    if (a && !b) continue;
    let local = event.at * after.fps;
    if(a&&b){
      const source=event.frame-a.startFrame;
      const active=a.frames-(a.holdFrames??0), target=b.frames-(b.holdFrames??0);
      // A reveal follows the moving part. A tail cue stays in the reading hold.
      local=source<active ? source*target/active :
        target+(source-active)*(b.holdFrames??0)/Math.max(1,a.holdFrames??0);
      if(event.semantic==='click'&&a.screencast&&b.screencast)
        local=source*after.fps/before.fps;
      if(event.semantic==='item'&&a.entry?.intervalFrames&&b.entry?.intervalFrames&&
         a.entry.enterFrames&&b.entry.enterFrames){
        const item=(source-a.entry.enterFrames)/a.entry.intervalFrames;
        if(Number.isInteger(item)&&item>=0)local=b.entry.enterFrames+item*b.entry.intervalFrames;
      }
      local=motionCueFrame(b,event.motionAnchor)??local;
    }
    const frame = (b?.startFrame ?? 0) + Math.max(0, Math.min((b?.frames ?? after.frames) - 1, Math.round(local)));
    const updated={...event,frame,at:frame/after.fps};
    if(updated.motionAnchor&&motionCueFrame(b,updated.motionAnchor)===undefined)delete updated.motionAnchor;
    result.push(followContinuousSound(updated,after.scenes,after.fps));
  }
  // An inserted shot has no director history: derive its own transition and
  // action sounds without replacing custom timing on the surviving shots.
  const added = automatic ? normalizeEvents(planAutoSfxFromScenes(after.scenes, after.fps), after) : [];
  for (const event of added) {
    if (result.length >= 512) break;
    if (!old.has(event.sceneId)) result.push(event);
  }
  return result.sort((a, b) => a.frame - b.frame);
}

// Reconcile the action itself before retiming. A static before/after shot
// does not contain a tap. A manually dragged sound has lost its anchor and
// must neither be discarded nor doubled when a region changes.
function syncOperations(events, timeline, anchors, before) {
  const prior = new Map((before?.scenes ?? []).map(scene => [scene.id, scene]));
  const changed = new Map();
  const key = s => [s.layout,s.frames,s.operation?.phase,s.operation?.region];
  for (const scene of timeline.scenes) {
    const old = prior.get(scene.id);
    if (!old || old.layout !== 'operation' && scene.layout !== 'operation') continue;
    if (timeline.fps === before.fps && hash(key(old)) === hash(key(scene))) continue;
    changed.set(scene.id, normalizeEvents(operationSounds(scene, scene.startFrame, timeline.fps), timeline));
  }
  if (!changed.size) return;
  const kept = events.filter(event => {
    if (!changed.has(event.sceneId) || !['press','result'].includes(event.motionAnchor)) return true;
    if (anchors.has(event.cueId) && anchors.get(event.cueId) !== event.frame) return true;
    const next = changed.get(event.sceneId).find(c => c.motionAnchor === event.motionAnchor);
    if (!next) return false;
    event.pan = next.pan;
    return true;
  });
  const added = [];
  for (const cues of changed.values()) for (const cue of cues) {
    if (kept.length + added.length >= 512) break;
    if (!kept.some(e => e.sceneId === cue.sceneId && e.semantic === cue.semantic)) added.push(cue);
  }
  return { kept, added };
}

// Rebuild only the automatic slots affected by a cursor or chart edit.
// Keep IDs on surviving steps so linked captions and hand-timed cues survive.
function syncDemos(events, timeline, anchors, previous) {
  const old = new Map(previous.scenes?.map(scene => [scene.id, scene]));
  const key = scene => [scene.layout, scene.frames, scene.holdFrames, scene.motion, scene.entry,
    scene.chart?.transitionFrames, scene.values?.map(row => row?.id ?? row?.label), scene.lines?.length, scene.screencast?.steps];
  const edits = new Map();
  for (const scene of timeline.scenes) {
    const prior = old.get(scene.id);
    if (!prior || ![scene.layout,prior.layout].some(layout => ['screencast','chart'].includes(layout))) continue;
    if (previous.fps === timeline.fps && hash(key(prior)) === hash(key(scene))) continue;
    const next = normalizeEvents(demoSounds(scene, scene.startFrame, timeline.fps), timeline);
    edits.set(scene.id, { slots:demoSlots(prior,scene), next:new Map(next.map(cue => [cue.demoAnchor, cue])) });
  }
  if (!edits.size) return;
  const kept = events.filter(event => {
    const edit = edits.get(event.sceneId);
    if (!edit) return true;
    const { next, slots } = edit;
    if (typeof event.demoAnchor !== 'string') {
      if (event.pinned) return true;
      // Old projects may have unlabelled, already edited clicks. Do not
      // layer a new set on top of them.
      if (event.kind === 'click' || event.kind === 'tick' && !event.semantic) {
        const match = [...next.values()].find(cue => cue.kind === event.kind);
        if (match) next.delete(match.demoAnchor);
      }
      return true;
    }
    const pinned = event.pinned || anchors.has(event.cueId) && anchors.get(event.cueId) !== event.frame;
    const mapped = slots?.[Number(event.demoAnchor.split('-').at(-1))];
    if (mapped === -1) {
      delete event.demoAnchor;
      return pinned;
    }
    if (mapped !== undefined) event.demoAnchor = event.semantic + '-' + mapped;
    const replacement = next.get(event.demoAnchor);
    next.delete(event.demoAnchor);
    if (pinned) return true;
    if (!replacement) return false;
    // The old marker still names the original frame. It is not a user
    // override of the new visual timing.
    anchors.delete(event.cueId);
    Object.assign(event, replacement, { cueId: event.cueId });
    return true;
  });
  return { kept, added: [...edits.values()].flatMap(({next}) => [...next.values()]) };
}

function updateDirector(director, timeline, events) {
  const { fps, frames: totalFrames, duration, scenes } = timeline;
  const output = { ...director, fps, totalFrames, duration, events };
  if (director.shots) {
    const prior = new Map(director.shots.map(s => [s.sceneId, s]));
    output.shots = scenes.map(({ id, startFrame, frames, layout, transition, holdFrames = 0 }, i) => ({
      ...prior.get(id), sceneId: id, layout, transition, startFrame, frames, endFrame: startFrame + frames,
      holdFrames, holdStartFrame: startFrame + frames - holdFrames,
      previousSceneId: scenes[i - 1]?.id ?? null, nextSceneId: scenes[i + 1]?.id ?? null,
      sound: events.filter(e => e.sceneId === id).map(e => e.kind),
    }));
  }
  return output;
}

async function verified(dir, path, sha256, expected) {
  if (!/^[a-f0-9]{64}$/.test(sha256) || path !== (expected ?? `assets/${sha256.slice(0, 24)}.wav`))
    throw invalidScore();
  const file = join(dir, path);
  try {
    if (!(await lstat(join(dir, path.split('/')[0]))).isDirectory() ||
        !(await lstat(file)).isFile() || await shaFile(file) !== sha256) throw invalidScore();
  } catch (error) {
    if (error.code === 'ENOENT') throw invalidScore();
    throw error;
  }
  return file;
}

async function installWav(dir, file) {
  if (!file) return { path: null, sha256: null };
  const sha256 = await shaFile(file);
  const path = `assets/${sha256.slice(0, 24)}.wav`;
  try {
    await link(file, join(dir, path));
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    await verified(dir, path, sha256);
  }
  return { path, sha256 };
}

async function installPart(dir, file, name) {
  const path = `studio-score/${name}`;
  const sha256 = await shaFile(file);
  // Replace the entry, never write through an existing version's inode.
  await rename(file, join(dir, path));
  return { path, sha256 };
}

function environmentFor(timeline,score) {
  if (!score.automatic || !score.location) return [];
  return planAtmosphere(timeline,score.location,score.sampleRate,resolvePassages(score.rules,timeline.duration).ambience);
}

async function installAtmosphere(dir,scratch,timeline,score,signal) {
  const output=join(scratch,'ambience.wav');
  const rate=score.sampleRate, samples=Math.round(timeline.duration*rate);
  const rests=resolvePassages(score.rules,timeline.duration).ambience;
  await renderStem({ output,role:'ambience',events:blendLocations(score.atmosphere,rate),samples,rate,signal,rests });
  const stem=await installWav(dir,output);
  Object.assign(score,{ambiencePath:stem.path,ambienceSha256:stem.sha256});
}

function registerAsset(assets,path,sha256,name) {
  const existing=assets.find(a=>a.path===path);
  if(existing?.sha256 && existing.sha256!==sha256) throw invalidScore();
  if(!existing)assets.push({id:randomUUID(),path,name,sha256});
}

// A request such as “waves without music” needs no arranger, MIDI or
// instrument downloads. Keep a standalone bed on the same edit clock.
export async function stageLocation({dir,raw,assets,signal}) {
  const previous=raw.studioAmbience;
  const location=previous?.location ?? atmosphereIntent(raw.creative?.brief).map(e=>({...e,level:.84}));
  if(!location.length && !previous && !raw.scenes?.some(s=>s.ambience)) return false;
  const timeline=clock(raw), rate=48000;
  const rules=previous?.rules??soundtrackIntent(raw.creative?.brief).rules;
  const atmosphere=planAtmosphere(timeline,location,rate,resolvePassages(rules,timeline.duration).ambience);
  const key=hash([atmosphere,timeline.duration]);
  if(previous?.key===key)return false;
  const tracks=raw.audio ?? [];
  const current=tracks.find(t=>t.role==='ambience' && t.studioGenerated && t.src===previous?.ambiencePath);
  if(!current && (previous?.ambiencePath || tracks.some(t=>t.role==='ambience')))return false;
  const score={key,location,atmosphere,sampleRate:rate,...(rules&&{rules})};
  if(atmosphere.length){
    const folder=join(dir,'assets');
    await mkdir(folder,{recursive:true,mode:0o700});
    if(!(await lstat(folder)).isDirectory())throw invalidScore();
    const scratch=await mkdtemp(join(dir,'location-'));
    try { await installAtmosphere(dir,scratch,timeline,score,signal); }
    finally { await rm(scratch,{recursive:true,force:true}); }
    registerAsset(assets,score.ambiencePath,score.ambienceSha256,'ambience.wav');
    if(current)current.src=score.ambiencePath;
    else raw.audio=[...tracks,{role:'ambience',src:score.ambiencePath,start:0,gain:1,studioGenerated:true}];
  }else if(current)raw.audio=tracks.filter(t=>t!==current);
  raw.studioAmbience=score;
  return true;
}

// Only scoring decisions use these ranges. A mix-only edit updates ducking
// immediately and leaves the authored MIDI, stems and melody untouched.
async function scoringContext(dir,timeline,raw,options,ffmpeg,signal,cues) {
  const {scenes,frames,fps,duration}=timeline;
  if(!options.automatic || options.effectsOnly || raw.narrationPriority===false)return {scenes};
  const voices=[];
  for(const t of raw.audio??[]){
    if(!(t.role==='narration'||(!t.role&&(t.spoken||t.text))) || (t.gain??1)<=0)continue;
    const start=t.cue?(cues.find(c=>c.id===t.cue)?.frame+(t.offsetFrames??0))/fps:t.start??0;
    const length=t.duration??duration-start, offset=t.offset??0;
    if(![start,length,offset].every(Number.isFinite)||start<0||length<=0||start+length>duration+.00001||offset<0)continue;
    voices.push({start,duration:length,offset,src:t.src,gain:t.gain??1});
  }
  for(const scene of scenes){
    const src=scene.voiceover?.path??scene.voice;
    if(!src || !scene.voiceover && scene.captionsOnly && scene.cues?.length)continue;
    voices.push({src,start:scene.startFrame/fps,duration:scene.frames/fps,offset:scene.voiceover?.offset??0,gain:1});
  }
  if(!voices.length)return {scenes};
  const {phrases}=await voiceActivity(dir,voices,ffmpeg,{signal,planning:true});
  const dialogue=phrases.map(p=>[+p.from.toFixed(3),+p.to.toFixed(3)]).filter(([a,b])=>a<b);
  // Bound the score input without truncating speech near the end of a film.
  while(dialogue.length>60){
    let next=1;
    for(let j=2;j<dialogue.length;j++)
      if(dialogue[j][0]-dialogue[j-1][1]<dialogue[next][0]-dialogue[next-1][1])next=j;
    dialogue[next-1][1]=dialogue[next][1];
    dialogue.splice(next,1);
  }
  const arranged=(scenes.length?scenes:[{startFrame:0,frames}]).map(scene=>{
    if(scene.narration&&!scene.voice&&!scene.voiceover)return scene;
    const a=scene.startFrame/fps,b=(scene.startFrame+scene.frames)/fps;
    const occupied=dialogue.reduce((n,[s,e])=>n+Math.max(0,Math.min(b,e)-Math.max(a,s)),0);
    if(occupied>=(b-a)*.72)return {...scene,voice:true};
    if(!scene.voice&&!scene.voiceover)return scene;
    return {...scene,voice:undefined,voiceover:undefined,narration:undefined};
  });
  const full=arranged.some(s=>s.voice);
  return {scenes:scenes.length||full?arranged:[],...(dialogue.length&&{dialogue})};
}

async function render(dir, score, previous, timeline, signal, raw, context) {
  const { duration, fps } = timeline;
  const { events, mood, bpm, chords, brandName } = score;
  for (const folder of ['assets', 'studio-score']) {
    const path = join(dir, folder);
    await mkdir(path, { recursive: true, mode: 0o700 });
    if (!(await lstat(path)).isDirectory()) throw invalidScore();
  }
  const scratch = await mkdtemp(join(dir, 'score-'));
  try {
    let plan;
    const motion = score.automatic && score.source === 'director' && events.some(e=>e.semantic==='contact'&&e.kind==='knock')
      ? surfaceMotion(timeline,raw.width,raw.height) : undefined;
    if (score.effectsOnly) {
      // No silent placeholder music, MIDI, or hidden instrumental assets.
      const output=join(scratch,'foley.wav');
      const result=events.length&&await synthesizeSfxTrack({output,events,duration,fps,motion,rules:score.rules,signal});
      const foley=await installWav(dir,result?.eventCount?output:null);
      Object.assign(score,{sampleRate:48000,foleyPath:foley.path,foleySha256:foley.sha256});
      if(score.atmosphere?.length)await installAtmosphere(dir,scratch,timeline,score,signal);
      return;
    }
    if (!previous) {
      const bundle = await synthesizeStudioBundle({ outDir: scratch, duration, fps, ...context, music:score.music, take:score.take, rules:score.rules, mood, bpm, chords,
        brandName, performance:score.performance, cues: events, motion, signal });
      plan = bundle.plan;
      const music = await installWav(dir, bundle.musicPath);
      const foley = await installWav(dir, bundle.foleyPath);
      const midi = await installPart(dir, bundle.midiPath, 'music.mid');
      const stems = [];
      for (const { name, path } of bundle.stems) {
        signal?.throwIfAborted();
        stems.push({ name, ...await installPart(dir, path, `${name}.wav`) });
      }
      Object.assign(score, { mixVersion: 1, take:plan.selection.variant, mood: plan.mood, bpm: plan.bpm, chords: plan.chords, sampleRate: plan.sampleRate,
        musicPath: music.path, musicSha256: music.sha256, foleyPath: foley.path, foleySha256: foley.sha256,
        midiPath: midi.path, midiSha256: midi.sha256, stems });
    } else {
      const file = await verified(dir, previous.planPath, previous.planSha256, 'studio-score/plan.json');
      plan = JSON.parse(await readFile(file, { encoding: 'utf8', signal }));
      const soundKey = list => hash(list.map(({ at, kind, semantic, level, pitch, duration, pan, velocity, material, impulse, phase, distance }) =>
        [at, kind, semantic, level, pitch, duration, pan, velocity, material, impulse, phase, distance]));
      if (soundKey(events) !== soundKey(previous.events)) {
        const output = join(scratch, 'foley.wav');
        const result = events.length && await synthesizeSfxTrack({ output, events, duration, fps, sampleRate: score.sampleRate, motion, rules:score.rules, signal });
        const foley = await installWav(dir, result?.eventCount ? output : null);
        Object.assign(score, { foleyPath: foley.path, foleySha256: foley.sha256 });
      }
    }
    if (score.atmosphere?.length) {
      if(previous?.ambiencePath && previous.duration===duration && hash(previous.atmosphere)===hash(score.atmosphere)){
        await verified(dir,previous.ambiencePath,previous.ambienceSha256);
      } else {
        await installAtmosphere(dir,scratch,timeline,score,signal);
      }
      if(raw.creative?.kind==='music'){
        const output=join(scratch,'listening.wav');
        await listeningMix(join(dir,score.musicPath),join(dir,score.ambiencePath),output,
          Math.round(duration*score.sampleRate),score.sampleRate,signal);
        const mix=await installWav(dir,output);
        Object.assign(score,{listeningPath:mix.path,listeningSha256:mix.sha256});
      }
    }
    if (score.mixVersion === 1) {
      score.attacks = score.foleyPath && score.automatic && ['director','auto'].includes(score.source)
        ? await measureAttacks(join(dir, score.musicPath), await verified(dir, score.foleyPath, score.foleySha256), score, signal,
          score.ambiencePath && join(dir,score.ambiencePath))
        : [];
    }
    if (score.atmosphere?.length) plan.atmosphere=score.atmosphere;
    else delete plan.atmosphere;
    const file = join(scratch, 'plan.json');
    await writeFile(file, JSON.stringify({ ...plan, fps, events }, null, 2) + '\n', { mode: 0o600, signal });
    const saved = await installPart(dir, file, 'plan.json');
    Object.assign(score, { planPath: saved.path, planSha256: saved.sha256 });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

function attachTracks(audio, score, refreshing, previous) {
  const tracks = [];
  const roles = new Set();
  for (const track of audio) {
    if (!track.studioGenerated || !['music', 'foley', 'ambience'].includes(track.role)) {
      if (refreshing || score.effectsOnly || track.role !== 'music') tracks.push(track);
      continue;
    }
    const src = score[track.role+'Path'];
    if (src && !roles.has(track.role)) {
      tracks.push(src === track.src ? track : { ...track, src });
      roles.add(track.role);
    }
  }
  for (const [role, src, gain] of [['music', score.musicPath, .9], ['foley', score.foleyPath, 1], ['ambience', score.ambiencePath, 1]]) {
    // A manually removed or replaced stem must not reappear during a recut.
    if (!src || roles.has(role) || (refreshing && previous[role+'Path'])) continue;
    if (role==='ambience' && tracks.some(t=>t.role===role)) continue;
    // Implicit full length also remains valid while the editor shortens a cut.
    tracks.push({ role, src, start: 0, gain, studioGenerated: true });
  }
  return tracks;
}

async function stage({ dir, raw, assets, timeline, picture, source, events, options, attach, refreshing, signal, musicAnchor, ffmpeg }) {
  const { fps, duration, cut } = timeline;
  const previous = raw.studioScore;
  const rests=resolvePassages(options.rules,duration).foley;
  const visual=events;
  events=selectEffects(events,options.effects,rests);
  // Preserve the director's picture timing independently of audible cues.
  // A disabled hit contributes no WAV, timeline marker or automatic dip.
  const active=new Set(events);
  const deferred=visual.filter(e=>!active.has(e));
  const external=raw.soundScore ? (await readSoundScore(dir,raw.soundScore,fps)).cues??[] : [];
  const avCues=publishCues(raw,timeline,events,external);
  const context=refreshing && previous.cut===cut ? {dialogue:previous.dialogue}
    : await scoringContext(dir,picture?{...timeline,scenes:picture.scenes}:timeline,raw,options,ffmpeg,signal,[...avCues,...external]);
  if(picture){
    // Landmarks shape the instrumental parts only. Do not publish a click,
    // manufacture a sound effect or move a hand-authored sync point.
    const reserved=[...visual,...avCues,...external].map(e=>e.frame??e.at*fps);
    const landmarks=picture.cues.filter(c=>!reserved.some(f=>Math.abs(c.frame-f)<fps*.1));
    context.pictureCues=[...visual,...landmarks.slice(0,512-visual.length)].sort((a,b)=>a.at-b.at);
    options.pictureKey=hash([picture.scenes,context.pictureCues]);
    if(options.bpm==null&&!options.music.loop&&!options.music.endBpm&&!options.music.meter){
      options.bpm=fitTempo(synthMoods[options.mood]?.bpm??120,landmarks);
    }
  }else if(deferred.length)context.pictureCues=visual;
  // When the edit follows an existing track, changing the cut must not
  // compose a different track underneath the measured accents.
  const anchored = refreshing && musicAnchor && previous?.musicPath === musicAnchor &&
    previous.fps === fps && previous.duration === duration;
  // The arranger follows all picture cues, including muted ones. Changing
  // which hits are audible only changes the foley bus, not the performance.
  const {location,effects,...musicOptions}=options;
  // A tempo-only edit spells out defaults that may have been inferred
  // when the score was composed. Compare the resolved options as well.
  const keys=['mood','bpm','chords','take','music','performance','rules','brandName','effectsOnly','automatic','customChords','pictureKey'];
  const sameSettings=previous && keys.every(key=>hash([previous[key]])===hash([musicOptions[key]]));
  const reuse = anchored || previous && previous.cut === cut && (refreshing ||
    (sameSettings||previous.request===hash(musicOptions)) && hash(previous.dialogue??[])===hash(context.dialogue??[]));
  const score = { ...(reuse ? previous : options), request: reuse ? previous.request : hash(musicOptions),
    duration, fps, cut, channels: 2, events, source, attached: attach };
  if(!anchored){
    if(context.dialogue)score.dialogue=context.dialogue;
    else delete score.dialogue;
  }
  if(deferred.length)score.deferred=deferred;
  else delete score.deferred;
  if(effects)score.effects=effects;
  else delete score.effects;
  if(location)score.location=location;
  else delete score.location;
  const atmosphere=environmentFor(timeline,score);
  const changed=hash(atmosphere)!==hash(previous?.atmosphere??[]);
  if(atmosphere.length)score.atmosphere=atmosphere;
  else {
    delete score.atmosphere;
    delete score.ambiencePath;
    delete score.ambienceSha256;
    delete score.listeningPath;
    delete score.listeningSha256;
  }
  if (reuse && !score.effectsOnly) await verified(dir, score.musicPath, score.musicSha256);
  if (!reuse || changed || previous.fps !== fps || hash(previous.events) !== hash(events))
    await render(dir, score, reuse && previous, timeline, signal, raw, context);
  else {
    for (const role of ['foley','ambience','listening']) if(score[role+'Path'])
      await verified(dir,score[role+'Path'],score[role+'Sha256']);
  }
  signal?.throwIfAborted();
  const { musicPath: path, foleyPath, mood, bpm, chords, channels, sampleRate, attached } = score;
  const added = [];
  for (const [src, sha256, name] of [[path, score.musicSha256, `synth-${mood}.wav`], [foleyPath, score.foleySha256, 'foley.wav'],
    [score.ambiencePath,score.ambienceSha256,'ambience.wav'], [score.listeningPath,score.listeningSha256,'listening.wav']]) {
    if (!src) continue;
    const existing = assets.find(a => a.path === src);
    if (existing?.sha256 && existing.sha256 !== sha256) throw invalidScore();
    if (!existing) added.push({ id: randomUUID(), path: src, name, sha256 });
  }
  if (source === 'director' && raw.director) raw.director = updateDirector(raw.director, timeline, events);
  if (attached) {
    raw.audio = attachTracks(raw.audio ?? [], score, refreshing, previous);
    delete raw.studioAmbience;
  }
  raw.duration = duration;
  if (avCues.length || raw.avCues) raw.avCues = avCues;
  raw.studioScore = score;
  assets.push(...added);
  return { path, foleyPath, mood, bpm, chords, duration, channels, sampleRate, attached,
    ...(score.ambiencePath && {ambiencePath:score.ambiencePath}) };
}

function mergeRules(original,changes){
  if(!changes)return original;
  const seen=new Map();
  for(const rule of [...(original??[]),...changes])seen.set(hash(rule),rule);
  return [...seen.values()];
}

// The caller owns the staged directory and persists composition.json and the
// asset inventory together only after this function succeeds.
export async function stageScore({ dir, raw, assets, shotPlan, mood, bpm, chords, cues, brandName, brief, revisionBrief, revise=false, attach = true, effectsOnly=false, ffmpeg, signal }) {
  signal?.throwIfAborted();
  const timeline = clock(raw);
  const director = raw.director;
  const prior=revise ? raw.studioScore : undefined;
  // A music revision on the same cut must keep the edited cue sheet,
  // including pinned automatic clicks and hits currently muted by the mix.
  const automatic = cues == null && prior?.automatic !== false;
  const keepCues = cues == null && prior && (!automatic || prior.cut === timeline.cut && prior.fps === timeline.fps);
  const semantic = Array.isArray(cues) && cues.some(cue => cue?.sceneId);
  const source = keepCues ? prior.source : director?.events && (cues == null || cues === director.events || semantic) ? 'director'
    : semantic ? 'scene' : cues != null ? 'custom' : 'auto';
  let planned = cues ?? director?.events;
  if (keepCues) {
    planned = prior.deferred?.length
      ? [...prior.events, ...prior.deferred].sort((a,b) => a.at-b.at) : prior.events;
  } else if(cues==null && director?.events && raw.studioScore?.deferred?.length){
    planned=[...planned,...raw.studioScore.deferred].sort((a,b)=>a.frame-b.frame);
  }
  if (!keepCues && cues == null && Array.isArray(planned)) {
    planned = [...planned];
    for (const scene of timeline.scenes) {
      for (const sound of operationSounds(scene, scene.startFrame, timeline.fps)) {
        if (planned.length >= 512) break;
        if (!planned.some(e => e && Math.abs((e.frame ?? (e.at ?? e.time) * timeline.fps) - sound.at * timeline.fps) < 1))
          planned.push(sound);
      }
    }
  }
  const events = keepCues ? planned.map(c=>({...c})) : normalizeEvents(planned ?? planAutoSfxFromScenes(timeline.scenes, timeline.fps),
    timeline, source !== 'custom');
  const text=raw.creative?.brief ?? brief;
  const intent=automatic?soundtrackIntent(text):{};
  const delta=revisionBrief?musicBrief(revisionBrief):{};
  const change=revisionBrief?soundtrackIntent(revisionBrief):{};
  const previous=prior?.music??(effectsOnly?{}:musicBrief(text));
  const music={...previous,...delta};
  // Later touch edits take precedence even when an earlier change
  // started further into the cue. Retain other instruments and spans.
  if(delta.techniques){
    const edits=[...(previous.techniques??[]),...delta.techniques];
    music.techniques=edits.filter((rule,i)=>!edits.slice(i+1).some(next=>hash(next)===hash(rule))).slice(-24);
  }
  if(delta.fade&&!delta.loop)music.loop=false;
  if(delta.meter===3||delta.meter===6)delete music.march;
  if(delta.pick)delete music.strum;
  if(delta.strum)delete music.pick;
  const newTempo=tempoRequest(revisionBrief).bpm;
  mood??=requestedMood(revisionBrief);
  const restyle=mood!=null&&prior&&mood!==prior.mood;
  if((bpm!=null&&prior&&bpm!==prior.bpm||newTempo||restyle)&&!delta.endBpm)delete music.endBpm;
  const performance=prior?.performance??performanceIntent(text);
  const next=performanceIntent(revisionBrief);
  let players=performance;
  if(next?.names.length){
    const isolated=prior&&delta.moves?.every(m=>m.mode==='only'&&m.from!==undefined);
    const articulation=delta.techniques||delta.strum||delta.pick;
    if(articulation&&!delta.moves&&!next.solo&&!next.omitted&&next.names.every(n=>performance?.names?.includes(n))){
      // A change in touch must not remove the other players.
      players=performance;
    }else if(isolated){
      // Keep the existing arrangement, even for an unnamed house band.
      // Only mute the other players inside the requested range.
      music.solos=mergeRules(previous.solos,delta.moves);
      if(previous.moves)music.moves=previous.moves;
      else delete music.moves;
    }else if(delta.moves&&performance?.names.length){
      const names=[...performance.names,...next.names.filter(n=>!performance.names.includes(n))];
      if(names.length>4)throw new Invalid('一首配乐最多安排四种指定乐器。');
      players={...performance,names,solo:names.length===1&&performance.solo};
      music.moves=mergeRules(previous.moves,delta.moves);
    }else{
      players=next;
      if(!delta.moves)delete music.moves;
    }
  }else if(next){
    const omitted=next.omitted??[];
    const names=(performance?.names??[]).filter(name=>!omitted.includes(name));
    players={...performance,names,...(next.noDrums||next.drums?
      {noDrums:next.noDrums,drums:next.drums,strongBeat:next.strongBeat,solo:performance?.solo&&!next.drums}:{}),
      ...(omitted.length&&{omitted:[...new Set([...(performance?.omitted??[]),...omitted])]})};
    if(!names.length){delete music.moves;delete players.solo;}
  }
  const location=cues==null && !raw.audio?.some(t=>t.role==='ambience' && !t.studioGenerated)
    ? (prior?.location??atmosphereIntent(text)) : undefined;
  const effects=cues==null?(change.effects??prior?.effects??intent.effects):undefined;
  const rules=mergeRules(prior?.rules??intent.rules,change.rules);
  const custom=chords!=null||!!prior?.customChords;
  const options = { automatic, ...(effectsOnly&&{effectsOnly}), music,
    ...(!restyle && prior && !delta.feel && {take:prior.take}),
    ...(effects&&{effects}),...(rules&&{rules}), ...(players && {performance:players}), ...(location && {location}),
    mood:mood??prior?.mood??director?.mood??'keynote',
    bpm:bpm??newTempo??(restyle?undefined:prior?.bpm??(effectsOnly?undefined:tempoRequest(text).bpm)??director?.bpm),
    chords:chords??(prior && (custom||!restyle&&!delta.feel)?prior.chords:undefined),
    ...(custom&&{customChords:true}),brandName: brandName ?? raw.brand?.name ?? '' };
  const picture=automatic&&!effectsOnly&&!timeline.scenes.length&&shotPlan?.review?.verdict==='proceed'&&
    shotPlan.fps===timeline.fps&&shotPlan.shots?.length<=256&&Math.round(shotPlan.duration*timeline.fps)===timeline.frames
    ?pictureDirection(shotPlan):undefined;
  return stage({ dir, raw, assets, timeline, picture, source, events, options, attach, refreshing: false, signal, ffmpeg });
}

export async function refreshScore({ dir, raw, previous, assets, signal, musicAnchor, splitSceneId }) {
  signal?.throwIfAborted();
  const score = raw.studioScore;
  if (!score) return raw.studioAmbience ? stageLocation({dir,raw,assets,signal}) : false;
  const timeline = clock(raw);
  const locationChanged=hash(environmentFor(timeline,score))!==hash(score.atmosphere??[]);
  const recut = timeline.cut !== score.cut || timeline.fps !== score.fps;
  const anchors = new Map(raw.avCues?.map(cue => [cue.id, cue.frame]));
  let events = [...score.events,...(score.deferred??[])].map(event => ({ ...event }));
  // The same cut may now run along a different screen axis. Only automatic
  // hits follow the new placement. A hand-timed cue no longer has a phase.
  let repanned=false;
  const table=new Map();
  if(score.source==='director'&&raw.width>0&&raw.height>0){
    for(const e of events){
      if(e.kind!=='knock'||e.semantic!=='contact'||!Number.isFinite(e.phase))continue;
      const c=timeline.scenes.find(s=>s.id===e.sceneId)?.continuous;
      if(!['transfer','rigid'].includes(c?.motif)||!c[c.motif])continue;
      if(!table.has(c)){
        const stage=c.motif==='transfer'?transferRig(c.transfer,contactRig):getRigidStudy(c.rigid);
        table.set(c,stage.sounds(raw.width+':'+raw.height,c.clean));
      }
      const location=table.get(c).find(([t])=>Math.abs(t-e.phase)<1e-8)?.[4];
      if(location&&(Math.abs(e.pan-location.pan)>1e-6 || Math.abs((e.distance??0)-(location.distance??0))>1e-6)){
        e.pan=location.pan;
        e.distance=location.distance;
        repanned=true;
      }
    }
  }
  const operations = score.automatic && !splitSceneId && syncOperations(events, timeline, anchors, previous);
  if (operations) events = operations.kept;
  const demos = score.automatic && !splitSceneId && syncDemos(events, timeline, anchors, previous);
  if (demos) events = demos.kept;
  if(splitSceneId){
    // A split only creates an edit point. Keep samples and cue IDs on the
    // film clock, including cues at the cut. Never synthesize a new accent.
    const at=timeline.scenes.findIndex(s=>s.id===splitSceneId);
    const left=timeline.scenes[at],right=timeline.scenes[at+1];
    const prior=previous.scenes[at];
    if(!left||!right||prior?.id!==splitSceneId||left.frames+right.frames!==prior.frames||
       score.fps!==timeline.fps||score.duration!==timeline.duration)
      throw new Invalid('拆分镜头时需要保留原片时长和帧率。');
    musicAnchor=score.musicPath;
    for(const event of events){
      if(event.sceneId!==splitSceneId)continue;
      event.sceneId=event.frame>=right.startFrame?right.id:left.id;
      delete event.demoAnchor;
      // The original reveal or landing belongs to the unsplit motion.
      delete event.motionAnchor;
    }
  }else if (recut) {
    const before = clock(previous);
    if (score.source === 'custom') {
      events = events.filter(e => e.at < timeline.duration).map(e => ({
        ...e, frame: Math.min(timeline.frames - 1, Math.round(e.at * timeline.fps)),
        sceneId: timeline.scenes.findLast(s => s.startFrame <= e.at * timeline.fps)?.id,
      }));
    } else events = retime(events, before, timeline, score.automatic ?? true);
  } else {
    let moved = false;
    for (const event of events) {
      const frame = anchors.get(event.cueId);
      if (frame === undefined || frame === event.frame) {
        if(event.motionAnchor){
          const scene=timeline.scenes.find(s=>s.id===event.sceneId);
          const at=motionCueFrame(scene,event.motionAnchor);
          if(at===undefined){
            delete event.motionAnchor;
            moved=true;
          }else if(scene.startFrame+at!==event.frame){
            event.frame=scene.startFrame+at;
            event.at=event.frame/timeline.fps;
            moved=true;
          }
        }
        if(Number.isFinite(event.phase)){
          const locked=followContinuousSound(event,timeline.scenes,timeline.fps);
          if(locked.frame!==event.frame||locked.duration!==event.duration){
            Object.assign(event,locked);
            moved=true;
          }
        }
        continue;
      }
      // Explicit timeline edits override automatic contact synchronization.
      delete event.motionAnchor;
      if (event.demoAnchor) event.pinned = true;
      delete event.phase;
      delete event.untilPhase;
      moved = true;
      Object.assign(event, { frame, at: frame / timeline.fps,
        sceneId: timeline.scenes.findLast(s => s.startFrame <= frame)?.id });
    }
    if (!locationChanged && !moved && !repanned && !operations && !demos) return false;
  }
  if (demos) events.push(...demos.added.slice(0, Math.max(0, 512 - events.length)));
  if (operations) events.push(...operations.added.slice(0, Math.max(0, 512 - events.length)));
  events.sort((a,b)=>a.frame-b.frame);
  if (!recut && !locationChanged && !repanned &&
      hash(events) === hash([...score.events,...(score.deferred??[])].sort((a,b)=>a.frame-b.frame))) return false;
  const { mood, bpm, chords, brandName, attached, source, automatic } = score;
  await stage({ dir, raw, assets, timeline, source, events, options: { mood, bpm, chords, brandName, automatic,
    music:score.music,take:score.take,customChords:score.customChords,performance:score.performance,location:score.location,effectsOnly:score.effectsOnly,effects:score.effects,rules:score.rules },
    attach: attached, refreshing: true, signal, musicAnchor });
  return true;
}

export async function scoreDelivery({ dir, kind, packageDir, signal }) {
  signal?.throwIfAborted();
  if (!['music-wav', 'stems-zip'].includes(kind)) throw new Invalid('未知的配乐交付格式。');
  const raw = JSON.parse(await readFile(join(dir, 'composition.json'), { encoding: 'utf8', signal }));
  const { studioScore: score, studioAmbience: bed } = raw;
  if (!score && raw.creative?.kind==='music' && bed?.ambiencePath &&
      raw.audio?.some(t=>t.role==='ambience' && t.studioGenerated && t.src===bed.ambiencePath)) {
    if(kind!=='music-wav')throw new Invalid('环境声作品仅提供 WAV 文件。',404);
    return {path:await verified(dir,bed.ambiencePath,bed.ambienceSha256),type:'audio/wav'};
  }
  if (!score || score.effectsOnly) throw new Invalid('此版本尚未生成配乐。', 404);
  const music = await verified(dir, score.musicPath, score.musicSha256);
  signal?.throwIfAborted();
  if (kind === 'music-wav') return { path: score.listeningPath
    ? await verified(dir,score.listeningPath,score.listeningSha256) : music, type: 'audio/wav' };
  const inputs = [];
  for (const name of parts) {
    signal?.throwIfAborted();
    const stem = score.stems?.find(item => item.name === name);
    if (!stem) throw invalidScore();
    inputs.push(await verified(dir, stem.path, stem.sha256, `studio-score/${name}.wav`));
  }
  inputs.push(await verified(dir, score.midiPath, score.midiSha256, 'studio-score/music.mid'),
    await verified(dir, score.planPath, score.planSha256, 'studio-score/plan.json'));
  const ambience=score.ambiencePath && await verified(dir,score.ambiencePath,score.ambienceSha256);
  const foley = score.foleyPath && await verified(dir, score.foleyPath, score.foleySha256);
  await mkdir(packageDir, { recursive: true, mode: 0o700 });
  const scratch = await mkdtemp(join(resolve(packageDir), 'stems-'));
  try {
    for (const [src, name] of [[music, 'music.wav'], [foley, 'foley.wav'], [ambience,'ambience.wav']]) {
      if (!src) continue;
      await copyFile(src, join(scratch, name));
      inputs.push(join(scratch, name));
    }
    const archive = join(scratch, 'stems.zip');
    await writeZip(archive, inputs.map(file => resolve(file)), { signal, store: true });
    signal?.throwIfAborted();
    const path = join(packageDir, `${hash(score).slice(0, 24)}-stems.zip`);
    await rename(archive, path);
    return { path, type: 'application/zip' };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
