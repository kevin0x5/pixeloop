import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {directMaterials,wantsPictures,includeClips} from '../runtime/material-direction.mjs';
import {bestWindow,measureMaterials} from '../runtime/material-input.mjs';
import {materialView,readMaterial} from '../runtime/material-stage.mjs';
import {reviewMaterials} from '../runtime/material-review.mjs';
import {Renderer} from '../runtime/render.mjs';
import {kitClientScript} from '../runtime/composition-kit.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {steadyPages,screenWidth,screenHeight} from '../runtime/material-screen.mjs';
import {readTimeline,renderComposition,closeCompositionBrowsers,withCompositionPage} from '../runtime/composition-render.mjs';

const work=(requirements='',duration=8)=>({requirements,title:'在运动中看细节',format:{fps:24,duration}});
const image=(name,fields={})=>({name:name+'.png',path:'assets/'+name+'.png',background:[18,42,32],
  size:[1440,900],sharpness:3,contrast:48,exposure:122,focus:[.22,.25,.5,.4],groups:[],...fields});
const speech=(...text)=>({kind:'subtitles',rows:text.map((s,i)=>({text:s,start:i*4+.1,end:i*4+3.8}))});
const text=(s,x)=>({text:s,box:[x,.28,.09,.07]});
const cluster=(n,rgb=[240,140,50])=>({rgb,boxes:Array.from({length:n},(_,i)=>[.1+i*.1,.34,.08,.08])});
const compile=({plan,scenes})=>({width:720,height:1280,fps:24,materialPlan:plan,
  scenePlan:{scenes:scenes.map((s,i)=>({...s,cues:s.cues??[],startFrame:plan.shots[i].first,
    endFrame:plan.shots[i].first+s.frames}))}});

test('a global match reserves rare evidence, keeps direct orders and leaves ambiguous shots undecorated',()=>{
  const a=image('2',{words:[text('叶脉',.1),text('水分',.5)]}),b=image('1',{words:[text('叶脉',.2)]});
  const material={media:[a,b],speech:speech('叶脉在哪里？','水分从哪里来？')};
  const cut=directMaterials(work(),material);
  assert.deepEqual(cut.scenes.map(s=>s.asset),[b.path,a.path]);
  assert.equal(cut.scenes[0].material.effect,undefined);
  assert.equal(cut.scenes[1].material.effect,'underline');
  const ordered=directMaterials(work('按上传顺序，不要放大'),material);
  assert.equal(ordered.scenes[0].asset,a.path);
  assert.equal(ordered.scenes[0].material.motion,'hold');
  assert.ok(reviewMaterials(compile(ordered)).issues.some(i=>i.code==='check-order'));
  const exact=directMaterials(work('按文件名顺序'),material);
  assert.equal(exact.scenes[0].asset,b.path);
  const without=directMaterials(work('纯画面'),material);
  assert.ok(without.scenes.every(s=>!s.cues&&!s.material.effect&&!s.material.showTitle));
});

test('count and path animation use the source, not just a number or nearby labels',()=>{
  const media=[image('P1',{groups:[cluster(3,[15,46,225]),cluster(4)]})];
  const one=phrase=>directMaterials(work('',4),{media,speech:speech(phrase)}).scenes[0].material;
  assert.equal(one('三年前发现了一颗星').effect,undefined);
  assert.equal(one('四个红色方块').effect,undefined);
  assert.equal(one('四个橙色方块').markers.length,4);
  assert.equal(one('三个蓝色方块').markers.length,3);
  assert.equal(one('三个加上四个').effect,undefined);
  media[0].words=[text('入水口',.6),text('出水口',.18)];
  assert.equal(one('从入水口到出水口').effect,'trace');
  assert.ok(one('从入水口到出水口').markers[0][0]>.6);
  assert.notEqual(one('入水口、出水口').effect,'trace');
  assert.equal(one('箭头指向出水口').effect,'arrow');
  assert.equal(one('圈出入水口').effect,'outline');
  assert.notEqual(one('从入水口经过滤网到出水口').effect,'trace');
  media[0].words.push({...text('滤网',.4),confidence:.5});
  assert.equal(one('从入水口经过滤网到出水口').markers.length,3);
  assert.equal(one('看滤芯的网格').effect,undefined);
  const tentative=directMaterials(work('',4),{media,speech:{...speech('从入水口到出水口'),kind:'local-asr'}});
  assert.equal(tentative.scenes[0].material.effect,undefined);
  assert.equal(tentative.scenes[0].cues,undefined);
  assert.deepEqual(reviewMaterials(compile(tentative)).unverified,['material1']);
});

test('cut on sentence boundaries, keep source milliseconds and anchor the detail inside a long take',()=>{
  const media=[image('a',{groups:[cluster(3)]}),image('b',{words:[text('反光',.3)]})];
  const input={kind:'subtitles',rows:[{start:.2,end:1.81,text:'三个点。'},{start:1.94,end:4.9,text:'观察形状。'},
    {start:5.2,end:7.85,text:'看反光。'}]};
  const {scenes}=directMaterials(work(),{media,speech:input});
  assert.ok(scenes[0].frames>=118&&scenes[0].frames<=125);
  assert.deepEqual(scenes[0].material.window,[4,44]);
  assert.deepEqual(scenes[0].cues[0].sourceMs,[200,1810]);
  assert.equal(scenes[0].frames+scenes[1].frames,192);
  assert.ok(scenes.every(s=>s.captionsOnly));
});

test('silence alone does not provide words and duplicate culling retains the better original',()=>{
  const media=[image('a',{fingerprint:'1919'}),image('b',{fingerprint:'1919',sharpness:7}),image('c',{fingerprint:'cccc'})];
  const cut=directMaterials({...work(),recordings:[{placed:true,start:0,duration:8,pauses:[3.6],emphasis:[1,2,5]}]},
    {media,speech:{kind:'pauses'}});
  assert.deepEqual(cut.scenes.map(s=>s.asset),[media[1].path,media[2].path]);
  assert.deepEqual(cut.plan.unused,[media[0].path]);
  assert.deepEqual(cut.scenes[0].material.emphasis,[24,48]);
  assert.ok(cut.scenes.every(s=>!s.cues&&!s.narration));
  assert.equal(reviewMaterials(compile(cut)).unverified.length,2);
});

test('seek is deterministic and keeps the region in frame at different aspect ratios',()=>{
  const m=directMaterials(work('',4),{media:[image('a',{words:[text('标签',.82)]})],speech:speech('放大标签')}).scenes[0];
  assert.deepEqual(readMaterial(m,m.asset),m.material);
  assert.equal(readMaterial(m,'assets/replaced.png'),undefined);
  assert.throws(()=>readMaterial({...m,material:{...m.material,focus:[.9,0,.3,.4]}},m.asset));
  for(const [w,h] of [[720,1280],[720,900],[1280,720]]){
    const view=f=>materialView(w,h,m,f,24),pose=view(48);
    assert.ok(pose.factor>1.2);
    for(let f=95;f>=0;f--){
      const v=view(f),[x,y,sw,sh]=m.material.focus;
      assert.ok(v.ox+x*v.width>=-.5&&v.oy+y*v.height>=-.5);
      assert.ok(v.ox+(x+sw)*v.width<=v.bw+.5&&v.oy+(y+sh)*v.height<=v.bh+.5);
    }
    assert.deepEqual(view(48),pose);
  }
});

test('review catches changed media, tiny details, timing, dense captions and stalled rendered frames',()=>{
  const cut=directMaterials(work(),{media:[image('气孔'),image('叶片')],speech:speech('叶片','气孔')});
  const film=compile(cut);
  assert.deepEqual(reviewMaterials(film).issues,[]);
  const [s,take]=film.scenePlan.scenes;
  s.asset='elsewhere.png';s.material=null;
  take.material.focus=[.1,.2,.01,.01];
  take.startFrame+=6;
  take.cues[0].text='文字'.repeat(40);
  const frames=Array.from({length:10},(_,i)=>({time:4.25+i*.405,difference:0,contrast:0}));
  const issues=reviewMaterials(film,frames).issues.map(i=>i.code);
  for(const key of ['changed-image','shifted-speech','changed-caption','small-subject','caption-area','flat-picture','long-hold'])
    assert.ok(issues.includes(key),key);
});

test('clip selection avoids dark leaders and abrupt jumps',()=>{
  const frames=Array.from({length:14},(_,i)=>({at:i+.1,sharpness:9,contrast:65,exposure:i<4?0:121,
    fingerprint:(i<4?0:100+i*4).toString(16).padStart(2,'0')}));
  const {offset}=bestWindow(frames,14,3);
  assert.ok(offset>=4&&offset<=11);
});

async function setup(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-material-test-'));
  const renderer=new Renderer(root);
  const {python,ffmpeg,ffprobe}=renderer;
  const backend=new NativeComposition({root,python,ffmpeg,ffprobe,prepareNarration:()=>assert.fail('unexpected TTS')});
  t.after(async()=>{await backend.close();await rm(root,{recursive:true,force:true});});
  const calls=new Map();
  registerCompositionTools({backend,root,renderer,install:(name,_,schema,fn)=>calls.set(name,fn)});
  const create=(id,brief,more={})=>calls.get('pixeloop_create_creative')({kind:'film',title:'观察',brief,fps:24,...more},
    {agent:{session:{id}},signal:new AbortController().signal});
  const put=async(session,name,...args)=>{
    const path=join(root,name);
    if(typeof args[0]==='string'&&args[0].startsWith('-'))
      execFileSync(ffmpeg,['-nostdin','-v','error','-y',...args,path]);
    else await writeFile(path,args[0]);
    return backend.stageSource(session,name,path);
  };
  return {backend,ffmpeg,ffprobe,root,create,put};
}

test('actual plugin inputs persist an editable, repeatable cut with original SRT timing',async t=>{
  const {backend,put,create}=await setup(t);
  for(const [name,color] of [['太阳','red'],['地球','blue']])
    await put('day',name+'.png','-f','lavfi','-i','color='+color+':s=360x360','-frames:v','1');
  await put('day','讲解.srt','1\n00:00:00,055 --> 00:00:02,220\n地球\n\n2\n00:00:02,460 --> 00:00:05,120\n太阳\n');
  const make=()=>create('day','用这两张图片和字幕做科普短视频');
  const p=await make(),again=await make();
  assert.equal(p.versionId,again.versionId);
  assert.equal(p.settings.duration,123/24);
  const state=await backend.read(p);
  assert.equal(state.scenes[0].asset,p.imageAssets[1].path);
  assert.equal(state.materialPlan.basis,'subtitles');
  assert.equal(state.hasAudio,false);
  const dir=backend.version(p.projectId,p.versionId);
  const raw=JSON.parse(await readFile(join(dir,'composition.json'),'utf8'));
  assert.deepEqual(raw.scenes[0].cues[0].sourceMs,[55,2220]);
  raw.scenes[0].asset=raw.scenes[1].asset;
  const next=await backend.saveScenes({...p,scenes:raw.scenes});
  const edited=await backend.read(next);
  assert.equal(edited.scenes[0].material,undefined);
  assert.ok(edited.materialReview.issues.some(i=>i.code==='changed-image'));
});

test('the local chapter index survives the desktop source path without starting a disabled reader',async t=>{
  const {root,put,create}=await setup(t);
  const file=join(root,'chapters.txt'),reader=join(root,'reader'),marker=join(root,'called');
  await writeFile(file,';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=2200\ntitle=日出\n'+
    '[CHAPTER]\nTIMEBASE=1/1000\nSTART=2200\nEND=6000\ntitle=海浪\n');
  await put('chapters','原声.m4a','-f','lavfi','-i','sine=d=6:f=193','-f','ffmetadata','-i',file,
    '-map','0:a:0','-map_chapters','1','-c:a','aac');
  for(const [name,color] of [['海浪','blue'],['日出','orange']])
    await put('chapters',name+'.png','-f','lavfi','-i','color='+color+':s=320x240','-frames:v','1');
  await writeFile(reader,'#!/bin/sh\ntouch "$(dirname "$0")/called"\nexit 1\n',{mode:0o700});
  const env={PIXELOOP_ASR_BIN:reader,PIXELOOP_ASR_MODEL:reader};
  const prior=Object.keys(env).map(k=>[k,process.env[k]]);
  try{
    Object.assign(process.env,env);
    const result=await create('chapters','用图片和原声做科普短视频，关闭本地转写');
    const plan=result.materialPlan;
    assert.equal(plan.basis,'pauses');
    assert.equal(plan.orderSource,'chapters');
    assert.deepEqual(plan.shots.map(s=>s.asset),result.imageAssets.map(a=>a.path).reverse());
    assert.deepEqual(plan.shots.map(s=>s.first),[0,53]);
    assert.doesNotMatch(JSON.stringify(plan),/日出|海浪/);
    await assert.rejects(readFile(marker),{code:'ENOENT'});
  }finally{
    for(const [key,old] of prior)if(old===undefined)delete process.env[key];else process.env[key]=old;
  }
});

test('explicit local speech adapter aligns takes, fails closed and accepts an already prepared script',async t=>{
  const {backend,root,put,create}=await setup(t);
  await put('speech','原声.wav','-f','lavfi','-i','sine=d=3:f=220');
  const p=await create('speech','用录音做一条短视频');
  const state=await backend.read(p);
  const fake=join(root,'reader');
  await writeFile(fake,'#!/bin/sh\nwhile [ "$1" != "-of" ];do shift;done\nprintf "1\\n00:00:00,100 --> 00:00:02,000\\n本机校对\\n" > "$2.srt"\n',{mode:0o700});
  const old=[process.env.PIXELOOP_ASR_MODEL,process.env.PIXELOOP_ASR_BIN];
  try{
    process.env.PIXELOOP_ASR_MODEL=fake;
    process.env.PIXELOOP_ASR_BIN=fake;
    const {speech}=await measureMaterials(state,backend,[]);
    assert.deepEqual(speech.rows,[{start:.1,end:2,text:'本机校对'}]);
    process.env.PIXELOOP_ASR_BIN=join(root,'missing');
    assert.equal((await measureMaterials(state,backend,[])).speech.kind,'pauses');
    await put('script','口播稿.txt','先看太阳。再看地球。');
    await put('script','地球.png','-f','lavfi','-i','color=red:s=320x240','-frames:v','1');
    const cut=await create('script','按口播稿和图片做科普短视频');
    assert.equal(cut.materialPlan.basis,'script');
    assert.ok(cut.materialPlan.shots[0].phrase.includes('地球'));
  }finally{
    for(const [i,key] of ['PIXELOOP_ASR_MODEL','PIXELOOP_ASR_BIN'].entries()){
      if(old[i]===undefined)delete process.env[key];else process.env[key]=old[i];
    }
  }
});

test('actual footage is opt-in, survives seek and local MP4 render, and a reference stays out',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
    const {backend,ffmpeg,ffprobe,root,put,create}=await setup(t);
    const src=['-f','lavfi','-i','color=black:s=480x270:r=24:d=2','-f','lavfi','-i','testsrc2=size=480x270:rate=24:d=5',
      '-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0','-c:v','libx264','-pix_fmt','yuv420p'];
    await put('ref','reference.mp4',...src);
    const ref=await create('ref','这段视频仅作参考，做一条科普短视频');
    assert.equal((await backend.read(ref)).scenes,undefined);
    await put('clip','raw.mp4',...src);
    const cut=await create('clip','从这段视频素材中截一段科普短视频',{duration:2});
    const dir=backend.version(cut.projectId,cut.versionId);
    const film=await readTimeline(dir);
    assert.ok(film.scenePlan.scenes[0].excerpt.offset>=1.8);
    assert.equal(film.duration,2);
    t.after(closeCompositionBrowsers);
    const output=join(root,'film.mp4');
    await renderComposition({root:dir,ffmpeg,ffprobe,chromium:process.env.PIXELOOP_CHROMIUM,output,audio:'off',workers:1});
    const bytes=execFileSync(ffmpeg,['-v','error','-i',output,'-vf','fps=4,scale=16:16,format=gray','-f','rawvideo','pipe:1']);
    assert.ok(bytes.length>=7*256);
    assert.ok(bytes.subarray(0,256).some(v=>v>100));
    assert.notDeepEqual(bytes.subarray(0,256),bytes.subarray(256,512));
  });

test('a continuous 30 second take can carry many caption cues and a retimed annotation without a second voice',async t=>{
  const {backend,put,create}=await setup(t);
  const rows=Array.from({length:10},(_,i)=>{
    const ss=n=>String(n).padStart(2,'0');
    return (i+1)+'\n00:00:'+ss(i*3)+',050 --> 00:00:'+ss(i*3+2)+',550\n第'+(i+1)+'句话';
  });
  await put('long','IMG_4321.png','-f','lavfi','-i','color=navy:s=320x240','-frames:v','1');
  await put('long','字幕.srt',rows.join('\n\n'));
  await put('long','原声.wav','-f','lavfi','-i','sine=d=30:f=220');
  const p=await create('long','用一张图片和录音做科普短视频');
  const before=await backend.read(p);
  assert.equal(before.scenes[0].cues.length,10);
  const raw=JSON.parse(await readFile(join(backend.version(p.projectId,p.versionId),'composition.json'),'utf8'));
  Object.assign(raw.scenes[0].material,{effect:'arrow',window:[72,144],emphasis:[96]});
  const saved=await backend.saveScenes({...p,scenes:raw.scenes});
  const changed=await backend.reformat({...saved,aspectRatio:'4:5',fps:30});
  const current=await backend.read(changed);
  assert.equal(current.recordings[0].path,before.recordings[0].path);
  assert.equal(current.recordings[0].duration,30);
  assert.equal(current.captionCount,10);
  assert.deepEqual(current.scenes[0].material.window,[90,180]);
  assert.deepEqual(current.scenes[0].material.emphasis,[120]);
  assert.deepEqual(current.scenes[0].cues.at(-1).sourceMs,[27050,29550]);
  assert.ok(!current.materialReview.issues.some(i=>i.code==='shifted-speech'));
});

test('ordinary attachment requests and reference-only material stay separate',()=>{
  for(const brief of ['发视频号','按上传顺序剪成短片','把这些做成视频','make these into a slideshow'])
    assert.equal(wantsPictures(brief),true,brief);
  for(const brief of ['照片仅用于风格参考，做一条视频号短片','这些图不要入镜','图片只是参考','photos for reference only'])
    assert.equal(wantsPictures(brief,true),false,brief);
  for(const brief of ['保留这张图和原字幕','用我上传的图','这几张图配字幕','一张图，配一段音乐','用这张图，不要用图片里的文字'])
    assert.equal(wantsPictures(brief),true,brief);
  for(const brief of ['不要用图片','不要用这张图','不用这几张图','不要使用我的照片','别用我上传的图','配录音，照片只作参考','do not use this image'])
    assert.equal(wantsPictures(brief,true),false,brief);
  for(const brief of ['混剪照片，不要用这些视频','不要使用这段视频素材','use my photos, do not use clips'])
    assert.equal(includeClips(brief),false,brief);
  const a='图片仅作参考，用视频素材混剪',b='用我的照片，视频只作参考';
  assert.ok(!wantsPictures(a,true)&&includeClips(a));
  assert.ok(wantsPictures(b)&&!includeClips(b));
});

test('a narrated chart follows real regions, keeps the illustration and returns to an earlier source',()=>{
  const stages=[{...text('光源',.06),subject:[.035,.03,.18,.24]},text('透镜',.43),text('光屏',.82)];
  const subtitles=speech('先打开光源','再看透镜','观察光屏');
  const card=image('capture',{words:stages});
  const run=(media,requirements='',source=subtitles)=>directMaterials(work(requirements,12),{media,speech:source});
  const {scenes,plan}=run([card]);
  assert.deepEqual(plan.shots.map(s=>s.matchedLabel),['光源','透镜','光屏']);
  assert.deepEqual(scenes.flatMap(s=>s.cues.map(c=>c.sourceMs)),[[100,3800],[4100,7800],[8100,11800]]);
  assert.equal(scenes.reduce((n,s)=>n+s.frames,0),288);
  const m=readMaterial(scenes[0],card.path);
  assert.ok(m.context);
  for(const [w,h] of [[720,1280],[1280,720],[720,900]]){
    const pose=materialView(w,h,scenes[0],48,24);
    const [x,y,width,height]=m.context;
    assert.ok(pose.ox+x*pose.width>=-.01&&pose.ox+(x+width)*pose.width<=pose.bw+.01);
    assert.ok(pose.oy+y*pose.height>=-.01&&pose.oy+(y+height)*pose.height<=pose.bh+.01);
    const last=materialView(w,h,scenes[0],scenes[0].frames-1,24);
    assert.deepEqual(last,materialView(w,h,scenes[1],0,24));
  }
  const a=image('A',{words:[stages[0],stages[2]]}),b=image('B',{words:[stages[1]]});
  assert.deepEqual(run([b,a]).scenes.map(s=>s.asset),[a.path,b.path,a.path]);
  assert.deepEqual(run([b,a],'按上传顺序').scenes.map(s=>s.asset),[b.path,a.path]);
  assert.equal(run([card],'不要放大').scenes.length,1);
  assert.equal(run([card],'',speech('从光源经过透镜到光屏','看光源','看光屏')).scenes.length,1);
  assert.equal(run([card],'',speech('先看光源','再看光源','光源')).scenes.length,1);
  assert.equal(run([card],'',{kind:'local-asr',rows:subtitles.rows.map(r=>({...r,confidence:.36}))}).scenes.length,1);
  assert.equal(run([a,b,image('unused')]).plan.unused.length,0);
});

test('a near reading can suggest a picture in context but cannot label, annotate or invent a caption',()=>{
  const a=image('A',{words:[text('光源',.1),text('水滴',.7)]});
  const b=image('B',{words:[text('滤网',.2)]});
  const keys=new Map([['水滴',['水滴','shui di']],['水低',['水低','shui di']]]);
  const rows=speech('光源','滤网','水低').rows.map(r=>({...r,confidence:.82}));
  const directed=()=>directMaterials(work('',12),{media:[b,a],speech:{kind:'local-asr',keys,rows}});
  const {plan,scenes}=directed();
  assert.deepEqual(scenes.map(s=>s.asset),[a.path,b.path,a.path]);
  assert.equal(plan.shots.at(-1).why,'sound');
  assert.deepEqual(plan.shots.at(-1).risk,['unconfirmed']);
  assert.ok(!plan.shots.at(-1).matchedLabel&&!scenes.at(-1).material.effect);
  assert.ok(scenes.every(s=>!s.cues));
  assert.ok(!JSON.stringify(plan).includes('水低'));
  rows[2].confidence=.43;
  assert.ok(!directed().plan.shots.some(s=>s.why==='sound'));
});

test('short clips give unused time to other pictures without losing a take or splitting a timed clause',()=>{
  const still=image('表格'),clip={...image('实拍'),path:'assets/a.mp4',video:true,duration:2,
    samples:[{at:1,contrast:80,sharpness:6,exposure:80}]};
  const project={...work('按上传顺序',8),recordings:[{placed:true,start:0,duration:8,pauses:[3.9,6.1]}]};
  for(const media of [[still,clip],[clip,still]]){
    const {scenes}=directMaterials(project,{media,speech:{kind:'pauses'}});
    assert.deepEqual(scenes.map(s=>s.asset),media.map(m=>m.path));
    assert.equal(scenes.reduce((n,s)=>n+s.frames,0),192);
    const raw=scenes.find(s=>s.excerpt);
    assert.ok(raw.frames<=48&&!raw.excerpt.holdFrames);
  }
  const script={kind:'subtitles',rows:[{text:'表格',start:0,end:3.8},{text:'实拍',start:6.5,end:8}]};
  const cut=directMaterials(project,{media:[still,clip],speech:script});
  assert.deepEqual(cut.scenes.map(s=>s.cues[0].sourceMs),[[0,3800],[6500,8000]]);
  assert.equal(cut.scenes[0].frames,146);
  assert.equal(directMaterials(project,{media:[clip],speech:{kind:'pauses'}}).scenes.length,0);
});

test('mixed uploads commit once, reject a malformed subtitle early and preserve the full tail',async t=>{
  const {backend,put,create}=await setup(t);
  const add=async id=>{
    await put(id,'开场.png','-f','lavfi','-i','color=orange:s=320x240','-frames:v','1');
    await put(id,'原声.wav','-f','lavfi','-i','sine=d=4:f=440');
    await put(id,'结尾.png','-f','lavfi','-i','color=blue:s=320x240','-frames:v','1');
    await assert.rejects(put(id,'bad.srt','invalid cue'),/第 1 条字幕/);
    assert.equal((await backend.pendingSources(id)).length,3);
    await put(id,'字幕.srt','1\n00:00:00,100 --> 00:00:02,000\n开场\n\n2\n00:00:02,200 --> 00:00:04,515\n结尾\n');
  };
  const brief='按上传顺序用图片、字幕和录音做短视频';
  await add('tail');
  const made=await create('tail',brief),state=await backend.state(made.projectId);
  assert.equal(state.history.length,2);
  assert.equal(made.settings.duration,109/24);
  assert.equal(made.materialPlan.basis,'subtitles');
  assert.ok(made.recordings[0].placed);
  assert.equal(made.materialPlan.shots.at(-1).subtitled,true);
  assert.equal((await backend.pendingSources('tail')).length,0);
  const again=await create('tail',brief);
  assert.equal(made.versionId,again.versionId);
  await add('fixed');
  const fixed=await create('fixed',brief,{duration:4});
  assert.equal(fixed.settings.duration,4);
  assert.ok(fixed.recordings[0].placed);
  assert.ok(fixed.materialPlan.notes.some(n=>n.includes('字幕超出片长')));
});

test('an unreadable document or changed selection cannot consume a partial inbox or place duplicate speech',async t=>{
  const {backend,put}=await setup(t);
  const id='retry';
  const proj=await backend.create({title:'样片',brief:'按录音做短视频',session:id,options:{duration:6}});
  const img=await put(id,'图片.png','-f','lavfi','-i','color=red:s=320x240','-frames:v','1');
  await put(id,'讲解.wav','-f','lavfi','-i','sine=d=3:f=220');
  const bad=await put(id,'空白.txt','   ');
  const attach=()=>backend.attachSources(id,proj.projectId);
  await assert.rejects(backend.attachSources(id,proj.projectId,undefined,{expectedIds:[img.id]}),/已变化/);
  await assert.rejects(attach(),/没有可读取/);
  assert.equal((await backend.pendingSources(id)).length,3);
  assert.equal((await backend.state(proj.projectId)).versionId,proj.versionId);
  await backend.removeSourceFromInbox(id,bad.id);
  const take=await put(id,'讲解2.wav','-f','lavfi','-i','sine=d=2:f=330');
  const remove=backend.removeSourceFromInbox.bind(backend);
  backend.removeSourceFromInbox=async(...args)=>{
    if(args[1]===take.id)throw Error('interruption');
    return remove(...args);
  };
  await assert.rejects(attach(),/interruption/);
  backend.removeSourceFromInbox=remove;
  await attach();
  const state=await backend.state(proj.projectId);
  assert.equal(state.history.length,1);
  const {audio}=await readTimeline(backend.version(proj.projectId,state.versionId));
  assert.deepEqual(audio.map(t=>t.start),[0,3]);
  assert.ok(audio.every(t=>t.role==='narration'));
  assert.ok(!JSON.stringify(state).includes('thumbnail'));
});

test('macOS phone photos are upright, metadata-free JPEGs only in the private copy', {skip:process.platform!=='darwin'||process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const {root,backend}=await setup(t);
  const photo=join(root,'IMG_8231.HEIC'),source=join(root,'camera.jpg');
  execFileSync(backend.python,['-c','from PIL import Image\nimport sys\nex=Image.Exif()\nex[274]=6\nex[270]="private description"\nImage.new("RGB",(400,300),"#b35827").save(sys.argv[1],exif=ex)',source]);
  execFileSync('/usr/bin/sips',['-s','format','heic',source,'--out',photo]);
  const before=await readFile(photo);
  await assert.rejects(backend.stageSource('phone','bad.heic',source),/图片/);
  const pic=await backend.stageSource('phone','IMG_8231.HEIC',photo);
  assert.deepEqual([pic.name,pic.originalName,pic.width,pic.height],['IMG_8231.jpg','IMG_8231.HEIC',300,400]);
  const [tile]=await backend.pendingSources('phone',{previews:true});
  assert.ok(tile.thumbnail.length>64);
  assert.ok(!pic.thumbnail&&!(await backend.pendingSources('phone'))[0].thumbnail);
  const bytes=await readFile(join(backend.inbox('phone'),pic.id+'.upload'));
  assert.equal(bytes.readUInt16BE(0),0xffd8);
  assert.equal(bytes.includes('private description'),false);
  assert.deepEqual(await readFile(photo),before);
});

test('one long illustration visits the two actual subjects and returns to the whole on reverse seeks',()=>{
  const panels=[[.07,.18,.27,.51],[.57,.24,.3,.3]];
  const still=image('IMG_01',{panels,size:[900,900]});
  const cut=(brief='',say=speech('先看右边','再看左边','回到右边'))=>
    directMaterials(work(brief,12),{media:[still],speech:say});
  const first=cut(),s=first.scenes[0],m=readMaterial(s,s.asset);
  assert.deepEqual(m.visits.map(v=>v.slice(1)),[panels[1],panels[0],panels[1]]);
  assert.deepEqual(reviewMaterials(compile(first)).issues,[]);
  assert.equal(cut('保留全图').scenes[0].material.visits,undefined);
  assert.equal(cut('不放大').scenes[0].material.motion,'hold');
  assert.equal(cut('',speech('先看右边','暂停一下','接着看')).scenes[0].material.visits,undefined);
  assert.throws(()=>readMaterial({...s,material:{...m,visits:m.visits.slice().reverse()}},s.asset));
  assert.throws(()=>readMaterial({...s,material:{...m,visits:[[.25,.6,0,.7,1],m.visits[1]]}},s.asset));
  for(const [w,h] of [[720,1280],[1280,720],[720,720]]){
    const pose=f=>materialView(w,h,s,f,24);
    assert.deepEqual(pose(0),pose(s.frames-1));
    for(let f=0;f<s.frames;f++){
      const v=pose(f);
      for(const [x,y,a,b] of panels){
        assert.ok(v.ox+v.width*x>=-.01&&v.oy+v.height*y>=-.01);
        assert.ok(v.ox+v.width*(x+a)<=v.bw+.01&&v.oy+v.height*(y+b)<=v.bh+.01);
      }
    }
    for(const [t,x,y,a,b] of m.visits.slice().reverse()){
      const f=Math.round((s.frames-1)*t),v=pose(f);
      assert.ok(v.factor>1&&v.ox+v.width*x>=-.01&&v.oy+v.height*y>=-.01);
      assert.ok(v.ox+v.width*(x+a)<=v.bw+.01&&v.oy+v.height*(y+b)<=v.bh+.01);
      pose(0);assert.deepEqual(v,pose(f));
    }
  }
});

test('small changes survive duplicate selection. Order depends on a grounded request, not the file name',()=>{
  function frame(name,x,y,w,h,color=[48,138,218]){
    const bytes=Buffer.alloc(40*40*3,235);
    for(let j=0;j<40;j++)for(let i=0;i<40;i++){
      if(i===4&&j>=3&&j<=35)bytes.set([35,45,55],3*(i+j*40));
      if(i>=x&&i<x+w&&j>=y&&j<y+h)bytes.set(color,3*(i+j*40));
    }
    return image(name,{grid:bytes.toString('hex'),background:[235,235,235],fingerprint:'ababab'});
  }
  const levels=[frame('03',10,6,16,26),frame('01',10,23,16,9),frame('02',10,15,16,17)];
  const testCut=(media,brief='',say={kind:'visual'})=>directMaterials(work(brief,12),{media,speech:say});
  const order=(...args)=>testCut(...args).scenes.map(s=>s.title&&s.asset.slice(7,-4));
  for(const brief of ['','按上传顺序，从低到高','从少到多再从多到少','并非越来越多'])
    assert.deepEqual(order(levels,brief),['03','01','02']);
  assert.deepEqual(order(levels,'水位从低到高'),['01','02','03']);
  assert.deepEqual(order(levels,'从高到低'),['03','02','01']);
  assert.deepEqual(order(levels,'',speech('液面逐渐上升','继续','最后')),['01','02','03']);
  assert.deepEqual(order(levels,'',{kind:'local-asr',rows:[{start:0,end:4,text:'逐渐增加',confidence:.44}]}),['03','01','02']);
  const moving=[frame('02',17,10,5,6),frame('03',28,10,5,6),frame('01',7,10,5,6)];
  assert.deepEqual(order(moving,'从小到大'),['02','03','01']);
  assert.deepEqual(order(moving,'由左向右'),['01','02','03']);
  assert.deepEqual(order(moving,'从右到左'),['03','02','01']);
  assert.deepEqual(order([levels[1],levels[1],levels[0]],''),['01','03']);
  assert.deepEqual(order([frame('01',8,12,3,3),frame('02',9,12,3,3)]),['01','02']);
  const cut=testCut(levels,'从少到多');
  assert.ok(cut.scenes.every(s=>s.material.motion==='hold'));
  assert.ok(cut.plan.shots.every(s=>s.why==='progression'&&s.risk.includes('unconfirmed')));
  assert.ok(!JSON.stringify(cut).includes('grid'));
  assert.deepEqual(materialView(720,1280,cut.scenes[0],32,24),materialView(720,1280,cut.scenes[2],0,24));
});

test('only stable screen changes become candidates and a moving pointer alone does not',()=>{
  const bytes=Buffer.alloc(5*6*screenWidth*screenHeight);
  for(let i=0;i<30;i++){
    const start=i*screenWidth*screenHeight;
    bytes[start+i]=255;
    if(i>=10)bytes.fill(95,start+90,start+360);
    if(i>=20)bytes.fill(220,start+300,start+540);
  }
  assert.deepEqual(steadyPages(bytes,6,4).map(p=>p.at),[0,2,4]);
  assert.deepEqual(steadyPages(bytes,6,2),[]);
  assert.deepEqual(steadyPages(bytes.subarray(0,125),6,4),[]);
});

test('screen cuts match unique step changes, preserve subtitle text, ignore abandoned phrases and conflicting clocks',()=>{
  for(const brief of ['用我的录屏和讲解做教程','把屏幕录制剪成短片','edit my screen recording'])assert.ok(includeClips(brief));
  for(const brief of ['录屏仅供参考，剪辑原图','不要用这段录屏','screen recording for reference only'])assert.ok(!includeClips(brief));
  const pages=['欢迎使用','选择文件','调整尺寸','完成导出','返回主页'].map((word,i)=>({
    at:4*i,end:4*i+4,words:[text(word,.2),text('公共菜单',.8)]}));
  const clip=image('演示',{video:true,path:'assets/movie.mp4',pages,duration:20,
    samples:[{at:7,contrast:60,sharpness:13,exposure:120}]});
  const cut=say=>directMaterials(work('用录屏做讲解',12),{media:[clip],speech:say});
  const lines=speech('选择文件','调整尺寸','完成导出');
  const stable=cut(lines);
  assert.equal(stable.plan.shots[0].aligned,3);
  assert.equal(stable.scenes[0].excerpt.offset,4);
  assert.deepEqual(stable.scenes[0].cues.map(c=>c.text),lines.rows.map(r=>r.text));
  const edited=compile(stable);edited.scenePlan.scenes[0].excerpt.offset=1;
  assert.ok(reviewMaterials(edited).issues.some(i=>i.code==='shifted-screen'));
  const spoken={kind:'local-asr',rows:speech('公共菜单，我说错了，选择文件','调整尺寸','完成倒出').rows.map(r=>({...r,confidence:.89})),
    keys:new Map([['完成倒出',['完成倒出','wan cheng dao chu']],['完成导出',['完成导出','wan cheng dao chu']]])};
  const proof=cut(spoken);
  assert.equal(proof.plan.shots[0].aligned,3);
  assert.equal(proof.scenes[0].cues,undefined);
  assert.doesNotMatch(JSON.stringify(proof),/公共菜单|说错了|倒出/);
  for(const say of [speech('完成导出','选择文件','调整尺寸'),speech('不要选择文件','公共菜单','继续'),
    speech('选择文件','选择文件','公共菜单'),speech('选择文件','继续','调整尺寸')])
    assert.equal(cut(say).plan.shots[0].aligned,undefined);
  const mistaken={kind:'local-asr',rows:[{start:0,end:3,text:'调整尺寸，我说错了，选择文件',confidence:.89}]};
  const stills=[image('甲',{words:[text('调整尺寸',.1)]}),image('乙',{words:[text('选择文件',.2)]})];
  const photo=directMaterials(work(),{media:stills,speech:mistaken});
  assert.equal(photo.scenes[0].asset,stills[1].path);
  assert.equal(mistaken.rows[0].text,'调整尺寸，我说错了，选择文件');
});

test('the motion title helper scales by script and line length and keeps optional fields safe',()=>{
  const win={};
  new Function('window',kitClientScript(720,1280))(win);
  const title=headline=>win.pixeloopKit.ui.kineticLockup({headline});
  const size=value=>Number(title(value).match(/font-size:calc\([^*]+\*(\d+)px/)[1]);
  assert.ok(size('同样长的绳子，用来围成不同的长方形，面积是不是一样大？')<size('观察面积'));
  assert.match(title('相同的周长'),/font-weight:600/);
  assert.match(title('Velocity'),/font-weight:700/);
  assert.match(title(2026),/>2026</);
  assert.doesNotMatch(title(null),/NaN|null|undefined/);
  assert.match(title('x < y'),/x &lt; y/);
});

test('native illustration detection, mixed-script typesetting and reverse seeks share the same frame',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
    const {backend,put,create,ffmpeg}=await setup(t);
    await put('layout','IMG_56.png','-f','lavfi','-i','color=white:s=720x720',
      '-vf','drawbox=x=80:y=150:w=165:h=360:color=navy:t=fill,drawbox=x=414:y=176:w=207:h=297:color=teal:t=fill',
      '-frames:v','1');
    const copy='把小球的初速度提高到 3.5 cm/s，落点也会改变';
    await put('layout','讲解.srt','1\n00:00:00,000 --> 00:00:09,000\n'+copy+'\n');
    const p=await create('layout','用这张图和字幕做竖屏科普短视频',{aspectRatio:'9:16',resolution:'720p'});
    const root=backend.version(p.projectId,p.versionId);
    const film=await readTimeline(root);
    assert.equal(film.scenePlan.scenes[0].material.visits.length,2);
    assert.doesNotMatch(await readFile(join(root,'composition.json'),'utf8'),/"grid":|"panels":/);
    t.after(closeCompositionBrowsers);
    await withCompositionPage({root,film,ffmpeg,chromium:process.env.PIXELOOP_CHROMIUM},async({evaluate})=>{
      async function read(time){
        await evaluate('window.pixeloopCapture('+time+')');
        return evaluate('('+function(){
          const source=document.querySelector('.pl-source'),title=source.querySelector('h1');
          const label=document.getElementById('caption'),image=source.querySelector('img');
          const zone=source.querySelector('figure').getBoundingClientRect();
          return [label.textContent,label.scrollWidth-label.clientWidth,
            title.getBoundingClientRect().bottom<=zone.top,label.getBoundingClientRect().top>=zone.bottom,
            parseFloat(getComputedStyle(title).fontSize)>parseFloat(getComputedStyle(label).fontSize),
            Array.from(label.querySelectorAll('span')).some(s=>s.textContent.includes('3.5 cm/s')),
            image.style.left,image.style.width,image.style.maskImage];
        }.toString()+')()');
      }
      const after=await read(6.7);
      assert.deepEqual(after.slice(0,6),[copy,0,true,true,true,true]);
      assert.match(after.at(-1),/^linear-gradient/);
      assert.notEqual(after.at(-1),(await read(2.2)).at(-1));
      assert.deepEqual(after,await read(6.7));
    });
  });

test('long material subtitles leave the entire picture visible at stable height when seeking',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
    const {backend,put,create,ffmpeg}=await setup(t);
    const long='蓝光的波长比红光更短，所以光线穿过大气时，蓝光更容易向周围散射。'.repeat(3);
    await put('long','sky.png','-f','lavfi','-i','color=navy:s=450x520','-frames:v','1');
    await put('long','color.srt','1\n00:00:00,000 --> 00:00:03,000\n天空的颜色\n\n2\n00:00:03,000 --> 00:00:23,000\n'+long);
    const p=await create('long','保留这张图和原字幕，字幕用宋体',{aspectRatio:'9:16',resolution:'720p'});
    const root=backend.version(p.projectId,p.versionId),film=await readTimeline(root);
    t.after(closeCompositionBrowsers);
    await withCompositionPage({root,film,ffmpeg,chromium:process.env.PIXELOOP_CHROMIUM},async({evaluate})=>{
      const read=async time=>{
        await evaluate('window.pixeloopCapture('+time+')');
        return evaluate('('+function(){
          const picture=document.querySelector('.pl-source[data-current] figure').getBoundingClientRect();
          const label=document.querySelector('#caption');
          return [label.textContent,picture.height,label.getBoundingClientRect().top-picture.bottom];
        }.toString()+')()');
      };
      const later=await read(14);
      assert.equal(later[0],long);
      assert.ok(later[1]>0&&later[2]>0);
      const early=await read(1);
      assert.equal(early[0],'天空的颜色');
      assert.equal(early[1],later[1]);
      assert.deepEqual(await read(14),later);
    });
  });

test('narrated pages keep embedded headings and every edge through reverse seeks',()=>{
  const page=image('chart',{size:[1080,1920],words:[text('两个音高',.1),text('示意',.4),
    text('频率',.6),{text:'第二步',box:[.3,.83,.1,.06]}]});
  const cut=brief=>directMaterials({...work(brief),recordings:[{placed:true,start:0,duration:8,emphasis:[6]}]},
    {media:[page],speech:{kind:'pauses',rows:[]}}).scenes[0];
  const scene=cut('用原声讲解'),m=readMaterial(scene,scene.asset);
  assert.equal(m.showTitle,false);
  assert.equal(m.framing,'page');
  const view=f=>materialView(1080,1920,scene,f,24);
  assert.ok(view(0).factor<view(90).factor);
  for(const frame of [191,1,90,144,0]){
    const v=view(frame);
    assert.ok(v.ox>=0&&v.oy>=0&&v.ox+v.width<=v.bw&&v.oy+v.height<=v.bh);
  }
  assert.equal(cut('不要运镜').material.motion,'hold');
  assert.equal(cut('显示片名').material.showTitle,true);
});

test('uncertain spoken picture assignments are grouped for review without guessing captions',()=>{
  const cut=directMaterials(work(),{media:[image('a'),image('b',{size:[800,800]})],
    speech:{kind:'local-asr',rows:[{start:0,end:2,text:'接下来看看',confidence:.5}]}});
  assert.ok(cut.plan.notes.some(s=>s.includes('仅按素材顺序')));
  assert.ok(cut.scenes.every(s=>!s.cues&&!s.material.effect));
});
