import { NativeComposition } from '../runtime/native-composition.mjs';
import { readTimeline } from '../runtime/composition-render.mjs';
import { blendLocations } from '../runtime/studio-atmosphere.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acousticVoice, acousticPrograms, phrasePart } from '../runtime/studio-acoustic.mjs';
import { studioRoom } from '../runtime/studio-room.mjs';
import { atmosphereIntent, performanceIntent } from '../runtime/studio-intent.mjs';
import { environmentVoice, environments } from '../runtime/studio-environment.mjs';
import { composeStems } from '../runtime/composition-sound.mjs';
import { buildScore } from '../runtime/composition-score.mjs';
import { stageScore, stageLocation, refreshScore, scoreDelivery } from '../runtime/creative-score.mjs';
import { synthesizeStudioBundle } from '../runtime/synth-engine.mjs';
import { autoBalance } from '../runtime/studio-balance.mjs';
import { renderStem } from '../runtime/studio-stems.mjs';

async function context(t) {
  const dir=await mkdtemp(join(tmpdir(),'studio-acoustics-'));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  return {dir,assets:[],packageDir:join(dir,'deliver'),raw:{duration:3,fps:30}};
}

function rms(data) {
  let sum=0;
  for(const v of data)sum+=v*v;
  return Math.sqrt(sum/data.length);
}

function channels(data) {
  const l=data.filter((_,i)=>i%2===0), r=data.filter((_,i)=>i%2===1);
  const width=rms(l.map((v,i)=>v-r[i]));
  const mono=rms(l.map((v,i)=>(v+r[i])/2));
  return {l,r,width,mono};
}

test('sound intent is explicit, respects negation and keeps the instrument names distinct',()=>{
  assert.deepEqual(atmosphereIntent('蓝天和雨天两组数据，做一张海报'),[]);
  assert.deepEqual(atmosphereIntent('不要风声和雨声，保留溪流声').map(e=>e.kind),['stream']);
  assert.deepEqual(atmosphereIntent('静音视频，林间鸟鸣'),[]);
  assert.deepEqual(atmosphereIntent('no audio, light rain outside'),[]);
  assert.deepEqual(atmosphereIntent('wind through leaves, firewood, ocean waves').map(e=>e.kind),['wind','surf']);
  assert.equal(atmosphereIntent('隔着玻璃听窗外的雨声')[0].occlusion,.6);
  assert.deepEqual(performanceIntent('soft electric piano and cello').names,['rhodes','cello']);
  assert.deepEqual(performanceIntent('小提琴与大提琴重奏，去掉吉他').names,['violin','cello']);
  assert.equal(performanceIntent('钢琴独奏').solo,true);
  assert.equal(performanceIntent('夏天的风景'),undefined);
});

test('all environments are stereo, mono compatible, seed stable and block independent',()=>{
  const size=24000, rate=24000;
  const signatures=new Set();
  for(const kind of environments){
    const render=(seed,cut)=>{
      const sound=environmentVoice({kind,space:'room'},rate,seed);
      const out=new Float32Array(size*2);
      sound(out,0,cut); sound(out,cut,size);
      return out;
    };
    const a=render(14,17);
    assert.deepEqual(a,render(14,14899),kind);
    assert.notDeepEqual(a,render(19,17),kind);
    const {width,mono,l}=channels(a);
    assert.ok(width>.01 && mono>rms(l)*.52 && mono<.3,kind);
    signatures.add(a[13117]);
  }
  assert.equal(signatures.size,environments.length);
});

test('a window attenuates high frequencies and rain responds to surface and motion',()=>{
  function sound(params) {
    const out=new Float32Array(96000);
    environmentVoice({kind:'rain',...params},48000,4)(out,0,48000);
    return channels(out).l;
  }
  const open=sound({material:'glass'}), covered=sound({material:'glass',occlusion:.9});
  const brightness=part=>rms(part.map((x,i)=>x-(part[i-1]??x)))/rms(part);
  assert.ok(brightness(covered)<.65*brightness(open));
  assert.ok(rms(covered)<rms(open));
  for(const p of [{material:'wood'},{material:'glass',speed:1.7}])assert.notDeepEqual(open,sound(p));
  const impulse=new Float32Array(96000);
  impulse[0]=impulse[1]=1;
  studioRoom(24000,'hall',.22)(impulse,0,48000);
  assert.equal(rms(impulse.subarray(2,720)),0);
  assert.ok(rms(impulse.subarray(750,16000))>.001);
  assert.ok(rms(impulse.subarray(-12000))<.0001);
});

test('key release has real decay, a legato handoff is monophonic and a wind phrase has breathing space',()=>{
  for(const instrument of Object.keys(acousticPrograms)){
    const note={pitch:64,velocity:93,start:127,end:6900};
    const rate=16000,voice=acousticVoice(note,instrument,rate,.25,77);
    const pcm=new Float32Array(2*(voice.end+64));
    voice.mix(pcm,0,voice.end+64);
    assert.equal(rms(pcm.subarray(0,254)),0);
    assert.ok(rms(pcm.subarray(note.end*2,note.end*2+350))>.002,instrument);
    assert.equal(rms(pcm.subarray(voice.end*2-2)),0);
    assert.ok(pcm.every(x=>Number.isFinite(x)&&Math.abs(x)<1),instrument);
  }
  const track={name:'melody',instrument:'flute',notes:Array.from({length:6},(_,i)=>({
    start:i*1000,end:(i+1)*1000-25,pitch:48+i,velocity:76,
  }))};
  phrasePart(track,1000,3);
  assert.ok(track.notes.every(n=>n.pitch>=60));
  assert.ok(track.notes[1].connected);
  assert.ok(track.notes[3].end<=track.notes[4].start-90);
  assert.ok(!track.notes[4].connected);
});

test('requested performers survive orchestration and MIDI, without altering the next score',async t=>{
  const {dir}=await context(t);
  const options={duration:4,sampleRate:16000,mood:'minimal',outDir:dir,scenes:[{frames:120,layout:'chart'}]};
  const original=await synthesizeStudioBundle(options);
  const flute=await synthesizeStudioBundle({...options,brief:'长笛独奏'});
  const first=flute.plan.tracks[0];
  assert.equal(first.program,73);
  assert.ok(first.notes.length);
  assert.ok(flute.plan.tracks.slice(1).every(t=>t.notes.length===0));
  assert.ok((await readFile(flute.midiPath)).includes(Buffer.from([0xc0,73])));
  const duo=await synthesizeStudioBundle({...options,brief:'大提琴和钢琴二重奏'});
  assert.deepEqual([...new Set(duo.plan.tracks.filter(p=>p.notes.length).map(p=>p.instrument))],['cello','piano']);
  assert.deepEqual(original.plan,(await synthesizeStudioBundle(options)).plan);
});

test('authored notes and environmental beds follow frame bounds, pan and per-role cache keys',async t=>{
  const {dir}=await context(t);
  const events=[{kind:'rain',frame:15,lengthFrames:24,pan:-1,level:.6,material:'glass',space:'hall'},
    {kind:'cello',frame:7,lengthFrames:50,pitch:49,space:'room'}];
  const options={root:dir,duration:3,score:{fps:30,events}};
  const pack=await composeStems(options);
  for(const {role,path,peak} of pack.tracks){
    const data=await readFile(path);
    assert.equal(data.length,44+48000*3*4);
    const pcm=new Int16Array(data.buffer,data.byteOffset+44,288000);
    const e=pack.plan.events.find(e=>e.role===role);
    assert.equal(rms(pcm.subarray(0,e.startSample*2)),0);
    assert.equal(rms(pcm.subarray((e.startSample+e.lengthSamples)*2)),0);
    assert.ok(peak>0 && peak<=.45);
    if(role==='ambience')assert.equal(rms(channels(pcm).r),0);
  }
  events[0].frame+=3;
  const moved=await composeStems(options);
  assert.equal(pack.tracks[1].id,moved.tracks[1].id);
  const a=await readFile(pack.tracks[0].path), b=await readFile(moved.tracks[0].path);
  assert.deepEqual(a.subarray(44+15*6400,44+39*6400),b.subarray(44+18*6400,44+42*6400));
  assert.throws(()=>buildScore(3,{fps:30,events:[{...events[0],occlusion:2}]}),/occlusion/);
  assert.throws(()=>buildScore(3,{fps:30,events:[{...events[1],occlusion:.8}]}),/occlusion/);
  const abort=new AbortController();
  const work=renderStem({output:join(dir,'cancel.wav'),role:'ambience',events:pack.plan.events.slice(0,1),
    rate:48000,samples:48000*3,signal:abort.signal});
  abort.abort();
  await assert.rejects(work,{name:'AbortError'});
  assert.ok(!(await readdir(dir)).some(s=>s.startsWith('stems-')));
});

test('location-only edits reuse the music, persist through recuts and respect a deleted track',async t=>{
  const ctx=await context(t);
  const {raw,dir}=ctx;
  raw.scenes=[{id:'a',frames:30,ambience:'forest'},{id:'b',frames:30,ambience:'forest'},{id:'c',frames:30,ambience:[]}];
  await stageScore({...ctx,brief:'木吉他独奏，背景有雨声'});
  const original=structuredClone(raw);
  const first=raw.studioScore;
  assert.equal(first.atmosphere.length,1);
  assert.equal(first.atmosphere[0].lengthSamples,96000);
  const tracks=raw.audio.map(t=>({...t,duration:3}));
  assert.equal(autoBalance(first,raw.audio,tracks,3).ambience.src,first.ambiencePath);
  const at=tracks.find(t=>t.role==='ambience');
  at.gain=.42;
  assert.equal(autoBalance(first,raw.audio,tracks,3),undefined);
  const before=(await readFile(join(dir,first.musicPath)));
  raw.scenes[1].ambience='fire';
  assert.equal(await refreshScore({...ctx,previous:original}),true);
  const next=raw.studioScore;
  assert.equal(first.musicPath,next.musicPath);
  assert.deepEqual(before,await readFile(join(dir,next.musicPath)));
  assert.notEqual(first.ambiencePath,next.ambiencePath);
  assert.equal(next.atmosphere.length,2);
  const previous=structuredClone(raw);
  raw.audio=raw.audio.filter(t=>t.role!=='ambience');
  raw.scenes[1].frames=40;
  await refreshScore({...ctx,previous});
  const plan=JSON.parse(await readFile(join(dir,raw.studioScore.planPath)));
  assert.equal(plan.tracks[0].instrument,'guitar');
  assert.equal(raw.studioScore.atmosphere[1].lengthFrames,40);
  assert.ok(!raw.audio.some(t=>t.role==='ambience'));
});

test('music download includes requested ambience and the verified zip still has clean stems',async t=>{
  const ctx=await context(t);
  const {raw,dir}=ctx;
  raw.creative={kind:'music',brief:'钢琴独奏，窗外有雨声'};
  const result=await stageScore(ctx);
  assert.ok(result.ambiencePath);
  await writeFile(join(dir,'composition.json'),JSON.stringify(raw));
  const mix=await scoreDelivery({...ctx,kind:'music-wav'});
  assert.notEqual(mix.path,join(dir,result.path));
  assert.equal((await readFile(mix.path)).length,44+48000*3*4);
  const zip=await scoreDelivery({...ctx,kind:'stems-zip'});
  for(const [name,path] of [['music.wav',result.path],['ambience.wav',result.ambiencePath]]){
    assert.deepEqual(execFileSync('unzip',['-p',zip.path,name]),await readFile(join(dir,path)));
  }
  await writeFile(join(dir,result.ambiencePath),'bad');
  await assert.rejects(scoreDelivery({...ctx,kind:'stems-zip'}),{status:409});
});

test('an explicit silent passage, external ambience, and cues:[] stay under the author’s control',async t=>{
  const ctx=await context(t), {raw}=ctx;
  raw.creative={kind:'film',brief:'只要海浪声，不要配乐',withMusic:false};
  await stageLocation(ctx);
  assert.deepEqual(raw.audio.map(t=>t.role),['ambience']);
  assert.equal(raw.studioScore,undefined);
  raw.audio[0].gain=.4;
  const previous=structuredClone(raw);
  raw.duration=2;
  await refreshScore({...ctx,previous});
  assert.equal(raw.audio[0].gain,.4);
  assert.notEqual(raw.audio[0].src,previous.audio[0].src);
  raw.audio=[{role:'ambience',src:'user.wav',gain:.31}];
  await stageScore(ctx);
  assert.equal(raw.studioScore.ambiencePath,undefined);
  assert.equal(raw.audio[0].src,'user.wav');
  raw.audio=[];
  await stageScore({...ctx,cues:[]});
  assert.equal(raw.studioScore.ambiencePath,undefined);
  assert.ok(!raw.audio.some(t=>t.role==='ambience'));
});

test('native creation carries timed ambience through playback and leaves an intentional rest silent',async t=>{
  const {dir}=await context(t);
  const b=new NativeComposition({root:dir,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  t.after(()=>b.close());
  const film=await b.createCreative({kind:'film',title:'静海',visual:'turntable',duration:4,fps:24,
    brief:'蓝色绳结缓慢旋转，前半段有海浪声，后半段安静，不要音乐'});
  const root=b.version(film.projectId,film.versionId);
  const raw=JSON.parse(await readFile(join(root,'composition.json')));
  const timeline=await readTimeline(root);
  assert.deepEqual(timeline.audio.map(t=>t.role),['ambience']);
  assert.equal(timeline.soundReview.studio,true);
  const data=await readFile(join(root,timeline.audio[0].src));
  const samples=new Int16Array(data.buffer,data.byteOffset+44,48000*2*4);
  assert.ok(rms(samples.subarray(0,192000))>1000);
  assert.equal(rms(samples.subarray(192000)),0);
  assert.equal(raw.studioAmbience.atmosphere[0].lengthFrames,48);
  const music=await b.createCreative({kind:'music',title:'窗前',duration:4,brief:'长笛独奏，窗外有雨声'});
  const album=b.version(music.projectId,music.versionId);
  const sheet=JSON.parse(await readFile(join(album,'composition.json')));
  const wav=await b.delivery(music.projectId,music.versionId,'music-wav');
  assert.equal(wav.path,join(album,sheet.studioScore.listeningPath));
});

test('automatic transitions overlap without restarting a sustained layer or extending an authored rest',async t=>{
  const ctx=await context(t);
  ctx.raw.creative={kind:'music',brief:'前半段有风声和雨声，后半段有海浪声和雨声，钢琴独奏'};
  await stageScore(ctx);
  const {atmosphere}=ctx.raw.studioScore;
  const layers=blendLocations(atmosphere,48000);
  assert.equal(layers.length,3);
  const rain=layers.find(e=>e.kind==='rain'),wind=layers.find(e=>e.kind==='wind');
  assert.equal(rain.lengthSamples,144000);
  assert.equal(wind.lengthSamples,72000+7680);
  assert.equal(layers.find(e=>e.kind==='surf').startSample,72000);
  assert.equal(atmosphere.find(e=>e.kind==='wind').lengthSamples,72000);
});

test('speech priority measures the whole automatic bed and never writes back a manual level', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async t=>{
  const ctx=await context(t);
  const {dir,raw}=ctx;
  raw.width=320; raw.height=180;
  raw.creative={kind:'film',brief:'雨声和车流声，钢琴独奏'};
  await stageScore(ctx);
  const voice='voice.wav';
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=f=360:d=1','-af','volume=0.12',join(dir,voice)]);
  raw.audio.push({role:'narration',src:voice,start:.7,duration:1,gain:1});
  const check=async()=>{
    await writeFile(join(dir,'composition.json'),JSON.stringify(raw));
    return readTimeline(dir);
  };
  const film=await check();
  const bed=film.audio.find(t=>t.role==='ambience');
  assert.ok(bed.duck.floor<1);
  assert.equal(bed.duck.floor,film.audio.find(t=>t.role==='music').duck.floor);
  raw.audio.find(t=>t.role==='ambience').gain=.31;
  const revised=(await check()).audio.find(t=>t.role==='ambience');
  assert.equal(revised.gain,.31);
  assert.ok(revised.duck.floor<1);
  raw.narrationPriority=false;
  assert.equal((await check()).audio.find(t=>t.role==='ambience').duck,undefined);
});
