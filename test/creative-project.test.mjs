import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { planCreative } from '../runtime/creative-project.mjs';
import { listPromptGallery } from '../runtime/prompt-gallery.mjs';
import { readScenes } from '../runtime/composition-scenes.mjs';
import { inspectStillPdf } from '../runtime/still-pdf.mjs';

async function setup(t) {
  const root=await mkdtemp(join(tmpdir(),'px-creative-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  t.after(async()=>{await backend.close();await rm(root,{force:true,recursive:true});});
  return backend;
}
const input={title:'山野音乐节',brief:'草地舞台，日落时分，片尾：周六见',brandName:'听风',duration:9,fps:24};

test('并发预览共享同一个服务，各自保留区间，退出后不再监听',async t=>{
  const b=await setup(t);
  const film=await b.createCreative({...input,kind:'film',withMusic:false});
  const urls=await Promise.all(Array.from({length:6},async(_,index)=>{
    const result=await b.preview({...film,from:index,to:index+1});
    return new URL(result.editorUrl);
  }));
  assert.equal(new Set(urls.map(url=>url.origin)).size,1);
  for(const [i,url] of urls.entries()){
    assert.equal(url.searchParams.get('in'),String(i));
    assert.equal(url.searchParams.get('out'),String(i+1));
  }
  const response=await fetch(urls[0]);
  assert.equal(response.status,200);
  await response.text();
  await b.close();
  await assert.rejects(fetch(urls[0]),{name:'TypeError'});
  await assert.rejects(b.preview(film),{status:503});
});

test('all bilingual gallery briefs produce valid, frame-exact timelines at three frame rates and formats',async()=>{
  for(const row of listPromptGallery())for(const brief of [row.brief,row.briefEn]){
    for(const fps of [24,30,60])for(const aspectRatio of ['16:9','9:16','4:5']){
      const {scenes,brand,director}=planCreative({...row,kind:'film',brief,fps,aspectRatio});
      const plan=await readScenes('.', {scenes,brand,duration:row.duration},fps);
      assert.equal(plan.scenes.at(-1).endFrame,row.duration*fps);
      assert.equal(director.style,row.style);
      assert.equal(director.mood,row.mood);
    }
  }
});

test('poster edits, downloads and undo read the exact version; all design-pack routes resolve',async t=>{
  const b=await setup(t);
  const p=await b.createCreative({...input,kind:'poster',aspectRatio:'A4',style:'linen'});
  const next=await b.updateCreative({...p,title:'晚风音乐节',brief:'落日晚场',style:'woodblock'});
  assert.match((await b.delivery(p.projectId,p.versionId,'poster-svg')).content,/山野音乐节/);
  assert.match((await b.delivery(next.projectId,next.versionId,'poster-svg')).content,/晚风音乐节/);
  await assert.rejects(b.updateCreative({...p,style:'radar'}),/VERSION_CONFLICT/);
  const undo=await b.restoreVersion({...next,targetVersionId:p.versionId});
  const view=await b.read(undo);
  assert.equal(view.format.aspectRatio,'A4');
  assert.equal(view.title,input.title);
  assert.equal(view.creative.style,'linen');
  for(const ch of ['A4','3x4','1x1','16x9','9x16','4x5','2x1','16x10'])
    assert.equal(b.imageFile(p.projectId,p.versionId,`channel-${ch}.png`).mime,'image/png');
});

test('主题片头使用可替换的本地矢量素材，遵守纯文字要求和指定风格',async t=>{
  const b=await setup(t);
  for(const [title,expected] of [['山间咖啡','coffee'],['黑胶音乐节','vinyl'],['Star party','telescope']]){
    const p=await b.createCreative({kind:'film',title,brief:'清晨，山间',duration:6,withMusic:false});
    const detail=await b.read(p);
    const first=detail.scenes[0];
    assert.equal(first.asset,`assets/opening-${expected}.svg`);
    const source=await readFile(join(b.version(p.projectId,p.versionId),first.asset),'utf8');
    assert.match(source,/^<svg /);
    assert.doesNotMatch(source,/<script|<foreignObject|href=|<text/);
    assert.ok(!detail.scenes[1].asset);
    const next=await b.editScene({...p,sceneId:first.id,patch:{title:'新的标题'}});
    assert.equal((await b.read(next)).scenes[0].asset,first.asset);
    assert.equal(await readFile(join(b.version(p.projectId,next.versionId),first.asset),'utf8'),source);
  }
  const opts={kind:'film',title:'手冲咖啡',duration:8,style:'woodblock'};
  assert.equal(planCreative(opts).brand.style,'woodblock');
  assert.ok(!planCreative({...opts,brief:'片头只用文字，不要插画'}).openingArt);
  assert.ok(!planCreative({...opts,title:'产品发布会',brief:'不要咖啡元素'}).openingArt);
  assert.ok(!planCreative({...opts,title:'数据看板',brief:'咖啡销量，订单：20，收入：200'}).openingArt);
});

test('a film edit refreshes the companion poster without moving music; moving an anchor changes only foley',async t=>{
  const b=await setup(t);
  const p=await b.createCreative({...input,kind:'film',style:'watercolor',mood:'lofi'});
  const before=await b.read(p);
  assert.deepEqual(before.mixTracks.map(t=>t.role),['music','foley']);
  assert.ok(before.hasStems&&before.hasAudio);
  const edited=await b.editScene({...p,sceneId:before.scenes[0].id,
    patch:{title:'夜风',adjustments:{title:{color:'#203050',x:3,scale:1.15}}}});
  const after=await b.read(edited);
  assert.deepEqual(before.mixTracks,after.mixTracks);
  assert.equal(after.scenes[0].adjustments.title.scale,1.15);
  assert.match((await b.delivery(p.projectId,edited.versionId,'poster-svg')).content,/夜风/);
  const cue=after.av.cues[0];
  const moved=await b.moveAVCue({...edited,cueId:cue.id,frame:cue.frame+6});
  const synced=await b.read(moved);
  assert.equal(synced.mixTracks[0].path,before.mixTracks[0].path);
  assert.notEqual(synced.mixTracks[1].path,before.mixTracks[1].path);
  assert.equal(synced.av.cues.find(c=>c.id===cue.id).frame,cue.frame+6);
  const styled=await b.setStyle({...moved,style:'graphite'});
  assert.equal((await b.read(styled)).brand.style,'graphite');
  const split=await b.editScene({...styled,sceneId:before.scenes[0].id,action:'split',splitFrame:25});
  const recut=await b.read(split);
  assert.equal(recut.scenes[0].frames,25);
  const original=await b.read(styled);
  assert.deepEqual(recut.mixTracks,original.mixTracks);
  const anchors=p=>p.av.cues.map(({id,frame})=>[id,frame]);
  assert.deepEqual(anchors(recut),anchors(original));
  assert.equal(recut.format.duration,9);
  assert.equal(recut.director.shots.length,recut.scenes.length);
  const format=await b.reformat({...split,fps:60});
  assert.equal((await b.read(format)).director.fps,60);
  await assert.rejects(b.editScene({...format,sceneId:before.scenes[0].id,action:'split',splitFrame:1}),/1 秒/);
});

test('music-only projects deliver playable WAV and a versioned archive including MIDI',async t=>{
  const b=await setup(t);
  const p=await b.createCreative({...input,kind:'music',mood:'tech',duration:4});
  const wav=await b.delivery(p.projectId,p.versionId,'music-wav');
  assert.equal((await readFile(wav.path)).toString('ascii',0,4),'RIFF');
  const zip=await b.delivery(p.projectId,p.versionId,'stems-zip');
  const midi=execFileSync('unzip',['-p',zip.path,'music.mid']);
  assert.equal(midi.toString('ascii',0,4),'MThd');
  const next=await b.synthesizeMusic({...p,mood:'ambient'});
  assert.notEqual(next.versionId,p.versionId);
  assert.equal((await b.read({projectId:next.projectId})).creative.mood,'ambient');
  assert.equal((await b.delivery(p.projectId,p.versionId,'music-wav')).path,wav.path);
});

test('A4 source exports as physical paper; alternate MP4 mix has independent audible foley', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async t=>{
  const b=await setup(t);
  const poster=await b.createCreative({...input,kind:'poster',aspectRatio:'A4'});
  const pdf=await b.renderPdf({...poster,aspectRatio:'source'});
  const paper=inspectStillPdf(await readFile(pdf.path));
  assert.ok(Math.abs(paper.widthMm-210)<.1&&Math.abs(paper.heightMm-297)<.1);
  const film=await b.createCreative({...input,kind:'film',duration:4,fps:12});
  const opts={...film,quality:'draft',waitSeconds:120,workers:2};
  const original=await b.render(opts);
  assert.equal(original.state,'completed',original.error);
  const mix=await b.render({...opts,audioMixMode:'sfx-only'});
  assert.equal(mix.state,'completed',mix.error);
  assert.ok(mix.checks.audio);
  assert.ok(mix.checks.videoReused);
  const pcm=execFileSync('ffmpeg',['-v','error','-i',mix.path,'-vn','-ar','8000','-ac','1','-f','s16le','pipe:1']);
  assert.ok(pcm.some((x,i)=>i%2===0&&Math.abs(pcm.readInt16LE(i))>32));
  const plate=await b.render({...opts,audioMixMode:'plate'});
  assert.equal(plate.state,'completed',plate.error);
  const view=await b.read(film);
  assert.equal(view.hasPlate,true);
  assert.equal(view.deliveries[0].id,mix.id);
  assert.equal(plate.checks.audio,false);
  const restored=await b.render(opts);
  assert.equal(restored.id,original.id);
  assert.equal((await b.read(film)).deliveries[0].id,original.id);
  await b.pruneProject(film.projectId);
  const kept=await b.read(film);
  assert.equal(kept.hasPlate,true);
  assert.equal(kept.deliveries[0].id,original.id);
});
