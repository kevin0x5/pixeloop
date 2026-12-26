import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {desktopFetch} from '../runtime/desktop-bridge.mjs';
import {createHttp} from '../runtime/http.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {Renderer} from '../runtime/render.mjs';
import {creationFormat} from '../runtime/native-template-application.mjs';
import {voiceDuration,useOriginal,placedRecordings,originalCaptions} from '../runtime/recorded-voice.mjs';
import {renderComposition} from '../runtime/composition-render.mjs';
import {pictureBeats} from '../runtime/short-explainer.mjs';

test('short explanation settings respect the explicit format and frame grid',()=>{
  assert.equal(creationFormat('做一条科普短视频，发视频号').aspectRatio,'9:16');
  assert.equal(creationFormat('科普短视频，发抖音，横屏').aspectRatio,'16:9');
  assert.equal(creationFormat('科普短视频',{aspectRatio:'4:5'}).aspectRatio,'4:5');
  assert.equal(creationFormat('竖屏讲解').aspectRatio,'9:16');
  assert.equal(creationFormat('不发抖音').aspectRatio,undefined);
  assert.equal(creationFormat('对比抖音和视频号的用户').aspectRatio,undefined);
  assert.equal(voiceDuration([{kind:'recording',duration:3.005}],30),91/30);
  assert.throws(()=>voiceDuration([95,88].map(duration=>({kind:'recording',duration}))),/3 分钟/);
  const tracks=[{start:0,duration:4,pauses:[1.9],placed:true},{start:4,duration:5,pauses:[2.88],placed:true}];
  const beats=pictureBeats(tracks,4,30);
  assert.deepEqual(beats.map(b=>b.first),[0,57,120,206]);
  assert.equal(beats.reduce((n,b)=>n+b.frames,0),270);
  const spoken={start:0,duration:24,placed:true,pauses:[3.4,5.2,7.1,9.9,11.5,13,14.5,16.5,19.7,22],
    pauseLengths:[.38,.64,.32,1.06,.32,.68,.30,.50,.82,.32]};
  const timed=pictureBeats([spoken],4,30);
  assert.deepEqual(timed.map(b=>b.first),[0,156,297,495]);
  assert.ok(timed.every(b=>b.frames>0));
  const pace={start:0,duration:12,placed:true,pauses:[1.63,3.58,5.85,7.4],pauseLengths:[.3,.96,.3,.36]};
  assert.deepEqual(pictureBeats([pace],3,24).map(b=>b.first),[0,86,178]);
});

test('desktop takes stills and speech together, without losing or duplicating a take',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-voice-'));
  const {python,ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,python,ffmpeg,ffprobe});
  const transport=createHttp(null,null,null,0,null,null,backend);
  t.after(async()=>{
    transport.server.closeAllConnections();await new Promise(done=>transport.server.close(done));
    await backend.close();await rm(root,{recursive:true,force:true});
  });
  await transport.ready;
  const gateway=desktopFetch(transport);
  const post=(session,name,bytes)=>gateway(new Request('http://desktop/api/pixeloop/desktop?'+
    new URLSearchParams({route:'/api/source-inbox',session,name}),{method:'POST',headers:{'x-pixeloop-intent':'studio'},body:bytes}));
  const action=(name,session,data)=>gateway(new Request('http://desktop/api/pixeloop/desktop?'+
    new URLSearchParams({route:'/api/source-inbox/'+name}),{method:'POST',headers:{'x-pixeloop-intent':'studio','Content-Type':'application/json'},
      body:JSON.stringify({session,...data})}));
  const call=new Map();
  registerCompositionTools({backend,install:(name,description,schema,fn)=>call.set(name,fn)});
  const create=(id,args)=>call.get('pixeloop_create_'+(args.kind?'creative':'editable'))(
    {title:'看见声音',brief:'用图和录音做科普短视频，发抖音。',...args},{agent:{session:{id}}});
  const input=['-v','error','-f','lavfi','-i',"aevalsrc=0.18*sin(2*PI*220*t)*not(between(t\\,1.6\\,2.2)):s=16000:d=4"];
  const wav=join(root,'voice.wav');
  execFileSync(ffmpeg,[...input,'-metadata','comment=personal-take-note',wav]);
  const bytes=await readFile(wav);
  assert.equal((await post('first','坏录音.m4a',bytes)).status,400);
  assert.equal((await post('first','坏录音.wav',Buffer.from('no audio'))).status,400);
  const upload=await post('first','第一段.WAV',bytes);
  assert.equal(upload.status,201);
  const item=await upload.json();
  assert.equal(item.kind,'recording');
  const again=await post('first','重试.wav',bytes);
  assert.equal((await again.json()).id,item.id);
  assert.equal(item.duration,4);
  assert.deepEqual(item.pauses,[1.9]);
  const photos=['red','blue'].map(c=>execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','color='+c+':s=320x240','-frames:v','1','-vcodec','png','-f','image2pipe','pipe:1']));
  for(const [i,pic] of photos.entries())assert.equal((await post('first',i+'.png',pic)).status,201);
  const created=await create('first',{kind:'film'});
  assert.equal(created.route,'editable');
  assert.equal(created.settings.aspectRatio,'9:16');
  assert.equal(created.settings.duration,4);
  assert.equal(created.recordings[0].placed,true);
  assert.deepEqual(created.pictureBeats,[{first:0,frames:57},{first:57,frames:63}]);
  const retry=await create('first',{kind:'film'});
  assert.equal(retry.versionId,created.versionId);
  assert.equal(retry.recordings.length,1);
  const folder=backend.version(created.projectId,created.versionId);
  const raw=JSON.parse(await readFile(join(folder,'composition.json')));
  assert.equal(raw.audio.length,1);
  assert.equal(raw.audio[0].role,'narration');
  assert.deepEqual(await readFile(join(folder,raw.audio[0].src)),bytes);
  const mp4=join(root,'voice.m4a');
  execFileSync(ffmpeg,[...input,'-c:a','aac',mp4]);
  const m4a=await readFile(mp4);
  assert.equal((await post('both','first.m4a',m4a)).status,201);
  assert.equal((await post('both','second.wav',bytes)).status,201);
  const ids=(await backend.pendingSources('both')).map(t=>t.id);
  const preview=await action('preview','both',{id:ids[0]});
  assert.equal(preview.headers.get('content-type'),'audio/wav');
  assert.match(preview.headers.get('cache-control'),/no-store/);
  const pcm=Buffer.from(await preview.arrayBuffer());
  assert.equal(pcm.readUInt32LE(40),pcm.length-44);
  assert.equal(pcm.includes(Buffer.from('personal-take-note')),false);
  assert.equal(pcm.readUInt16LE(22),2);
  assert.equal(pcm.readUInt32LE(24),24000);
  assert.ok((await action('preview','first',{id:ids[0]})).status===404);
  assert.equal((await action('order','both',{ids:[ids[0],ids[0]]})).status,409);
  assert.equal((await action('order','both',{ids:[...ids].reverse()})).status,200);
  assert.deepEqual((await backend.pendingSources('both')).map(t=>t.id),[...ids].reverse());
  const both=await create('both',{});
  const [a,b]=both.recordings;
  assert.equal(a.name,'second.wav');assert.equal(b.start,a.duration);
  assert.equal((await action('preview','both',{id:ids[0]})).status,404);
  assert.ok(both.settings.duration>=b.start+b.duration);
  for(const [id,brief] of [['limit','做两秒的科普短视频'],['silent','视频不要旁白']]){
    await post(id,'原声.wav',bytes);
    const short=await create(id,{brief,...(id==='limit'&&{duration:2})});
    assert.equal(short.recordings[0].placed,false);
    assert.equal(short.pictureBeats,undefined);
    assert.equal((await backend.read({projectId:short.projectId})).hasAudio,false);
    if(id==='limit')assert.equal(short.recordingDuration,4);
    const grown=await backend.saveScenes({...short,scenes:[{id:'now',title:'声音',frames:120}]});
    assert.equal((await backend.read({projectId:short.projectId})).hasAudio,id==='limit');
    if(id==='limit'){
      await backend.saveScenes({...grown,scenes:[{id:'now',title:'去掉原声',frames:120}],replaceRecording:true});
      const removed=await backend.read({projectId:short.projectId});
      assert.ok(!removed.hasAudio&&!removed.recordings.some(r=>r.deferred||r.placed));
    }
  }
});

test('original audio follows intent and the actual take boundaries',()=>{
  for(const text of ['给视频号讲解','按我的录音，不要旁白','不要生成配音','不要另加旁白','keep my voice, no voiceover'])
    assert.equal(useOriginal(text),true,text);
  for(const text of ['不要用我的录音','去掉原声','全片静音','视频不要旁白','without my recording'])
    assert.equal(useOriginal(text),false,text);
  const takes=[{start:0,duration:2,placed:true},{start:2,duration:9,placed:true}];
  assert.deepEqual(pictureBeats(takes,2,30,360),[{first:0,frames:60},{first:60,frames:300}]);
  const list=[{name:'take',path:'a.wav',recording:{duration:10,pauses:[1,3,8],pauseLengths:[.7,.8,.9]}}];
  const track={src:'a.wav',start:3,offset:2,duration:4,role:'narration'};
  const [excerpt]=placedRecordings(list,[track]);
  assert.deepEqual([excerpt.start,excerpt.duration,excerpt.pauses,excerpt.pauseLengths],[3,4,[1],[.8]]);
  assert.equal(placedRecordings(list,[{...track,gain:0}])[0].placed,false);
});

async function setup(t){
  const root=await mkdtemp(join(tmpdir(),'recordings-'));
  const {ffmpeg,ffprobe,python}=new Renderer(root);
  const backend=new NativeComposition({root,python,ffmpeg,ffprobe,prepareNarration:async()=>assert.fail('unexpected synthesis')});
  t.after(async()=>{await backend.close();await rm(root,{force:true,recursive:true});});
  const tools=new Map();
  registerCompositionTools({backend,install:(name,d,schema,fn)=>tools.set(name,fn),
    prepareNarration:async()=>assert.fail('unexpected pronunciation request')});
  const run=(name,args)=>tools.get('pixeloop_'+name)(args,{agent:{session:{id:'one',header:{cwd:root}}}});
  const sound=(name,amp,hz,seconds)=>{
    const path=join(root,name);
    execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','aevalsrc='+amp+'*sin(2*PI*'+hz+'*t):s=24000:d='+seconds,path]);
    return path;
  };
  const source=sound('first.wav',.04,260,1.25);
  const other=sound('second.wav',.19,520,2.75);
  const upload=path=>backend.stageSource('one',path.split('/').at(-1),path);
  const read=v=>readFile(join(backend.version(v.projectId,v.versionId),'composition.json'),'utf8').then(JSON.parse);
  return {root,backend,ffmpeg,ffprobe,source,other,sound,run,upload,read};
}

test('workspace speech uses the same import, preserves existing takes on errors and deduplicates retries',async t=>{
  const {run,backend,sound,other,upload,read}=await setup(t);
  const args={title:'两段口播',brief:'用我给的录音做科普短视频',recordingPaths:['second.wav','first.wav']};
  const take=await upload(other);
  sound('quiet.wav',0,100,2);
  await assert.rejects(run('create_editable',{...args,recordingPaths:['other.mp4']}),/讲解录音/);
  await assert.rejects(run('create_editable',{...args,recordingPaths:['second.wav','first.wav','quiet.wav']}),/声音/);
  assert.deepEqual((await backend.pendingSources('one')).map(t=>t.id),[take.id]);
  const created=await run('create_editable',args);
  assert.equal(created.settings.duration,4);
  assert.deepEqual(created.recordings.map(t=>[t.name,t.start]),[['second.wav',0],['first.wav',2.75]]);
  const again=await run('create_editable',args);
  assert.equal(again.projectId,created.projectId);
  assert.deepEqual((await read(again)).audio,(await read(created)).audio);
  assert.equal((await backend.pendingSources('one')).length,0);
  const quick={kind:'film',title:'第一段讲解',recordingPaths:['first.wav']};
  await assert.rejects(run('create_creative',{...quick,kind:'music'}),/仅用于视频/);
  const film=await run('create_creative',quick);
  assert.equal(film.route,'editable');
  assert.equal(film.recordings[0].placed,true);
  assert.equal(film.settings.duration,voiceDuration([{kind:'recording',duration:1.25}]));
  assert.equal((await read(film)).audio.length,1);
});

test('a picture or score edit retains original recordings without requesting a second voice',async t=>{
  const {run,backend,sound,source,upload,read}=await setup(t);
  await assert.rejects(upload(sound('silent.wav',0,100,2)),/声音/);
  const take=await upload(source);
  assert.ok(take.gain>1&&take.gain<=4);
  const result=await run('create_editable',{title:'听见',brief:'用我的录音做科普短视频，保留原声，不要另加旁白。'});
  const {projectId}=result;
  assert.equal(result.shortFilm.preserveSpeech,true);
  assert.equal(result.shortFilm.mute,undefined);
  await assert.rejects(run('narrate',{projectId,language:'zh',duration:2,cues:[{start:0,end:1,text:'你好'}]}),/录音/);
  const raw=await read(result);
  const save=(v,audio,replaceRecording=false)=>backend.save({...v,summary:'画面修订',replaceRecording,
    files:[{path:'composition.json',content:JSON.stringify({...raw,width:720,height:1280,audio})}]});
  let current=await save(result,[]);
  assert.deepEqual((await read(current)).audio,raw.audio);
  const bed=await backend.importMedia(projectId,'bed',sound('bed.wav',.05,660,2),'bed.wav');
  const music={src:bed.path,role:'music',gain:.5};
  current=await save(bed,[music]);
  assert.deepEqual((await read(current)).audio,[music,...raw.audio]);
  await assert.rejects(save(current,[{...music,role:'narration'}]),/录音/);
  current=await save(current,[music],true);
  assert.deepEqual((await read(current)).audio,[music]);
});

test('explicit narration edits never report success when a supplied take would discard the copy',async t=>{
  const {run,backend,source,upload,read}=await setup(t);
  await upload(source);
  const made=await run('create_editable',{title:'山谷',brief:'保留原声的短视频',fps:24});
  const saved=await backend.saveScenes({...made,scenes:[{id:'a',title:'晨雾',frames:48,narration:'自动起草的旁白'}]});
  const raw=await read(saved);
  assert.ok(!raw.scenes[0].narration);
  const edit=patch=>backend.editScene({...saved,sceneId:'a',patch});
  for(const patch of [{narration:'新旁白'},{title:'新标题',narration:'新旁白'}]){
    await assert.rejects(edit(patch),err=>err.status===409&&err.message.includes('原声录音'));
    assert.equal((await backend.state(saved.projectId)).versionId,saved.versionId);
  }
  const changed=await edit({title:'新标题',caption:'新字幕',narration:''});
  assert.equal((await read(changed)).scenes[0].caption,'新字幕');
  const scenes=[{id:'a',title:'晨雾',frames:48,narration:'新旁白'}];
  const assets=(await backend.state(saved.projectId)).assets;
  assert.equal(originalCaptions(scenes,raw.audio.map(track=>({...track,gain:0})),assets,true),scenes);
  const replaced=await backend.saveScenes({...changed,replaceRecording:true,scenes:[{id:'a',title:'晨雾',frames:48}]});
  assert.ok(!(await backend.read(replaced)).recordings.some(take=>take.placed));
  assert.equal(originalCaptions(scenes,(await read(replaced)).audio,assets,true),scenes);
});

test('the MP4 preserves take order, level, timing and verified captions after a picture edit',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
    const {root,backend,ffmpeg,ffprobe,run,source,other,upload,read,sound}=await setup(t);
    await upload(source);await upload(other);
    const made=await run('create_editable',{title:'声音',brief:'保留原声的短视频',fps:24,resolution:'720p'});
    const take=(id,title,frames)=>({id,title,frames,cues:[{startFrame:0,endFrame:frames,text:title}]});
    const scenes=[{...take('a','低音',30),narration:'省略这句自动生成的旁白'},take('b','高音',66)];
    const version=await backend.saveScenes({...made,scenes});
    const raw=await read(version);
    assert.equal(raw.audio.length,2);
    assert.ok(raw.scenes.every(s=>s.captionsOnly&&!s.voice&&!s.narration));
    const bed=await backend.importMedia(made.projectId,'score',sound('score.wav',.015,880,4),'score.wav');
    const scored=await backend.attachAudioTracks({...bed,tracks:[{role:'music',path:bed.path,duration:4}]});
    const after=await backend.saveScenes({...scored,scenes:[{...scenes[0],title:'低音区'},scenes[1]]});
    assert.deepEqual((await read(after)).audio.filter(t=>t.role==='narration'),raw.audio);
    const folder=backend.version(after.projectId,after.versionId);
    const output=join(root,'speech.mp4');
    await renderComposition({root:folder,ffmpeg,ffprobe,audio:'required',output});
    const pcm=execFileSync(ffmpeg,['-v','error','-i',output,'-map','0:a','-ac','1','-ar','16000','-f','s16le','pipe:1']);
    assert.ok(Math.abs(pcm.length/32000-4)<.05);
    function amplitude(at,hz){
      let x=0,y=0;
      for(let n=0;n<1600;n++){
        const v=pcm.readInt16LE(2*(Math.round(at*16000)+n))/32768;
        x+=v*Math.cos(2*Math.PI*hz*n/16000);y+=v*Math.sin(2*Math.PI*hz*n/16000);
      }
      return Math.hypot(x,y)/800;
    }
    for(const [at,a,b] of [[.06,260,520],[1.13,260,520],[1.28,520,260],[3.86,520,260]]){
      assert.ok(amplitude(at,a)>.05&&amplitude(at,a)>amplitude(at,b)*12,'check voice at '+at);
      assert.ok(amplitude(at,880)>.0002&&amplitude(at,880)<amplitude(at,a)/3,'music at '+at);
    }
  });
