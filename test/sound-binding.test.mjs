import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,writeFile,mkdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { shaFile } from '../runtime/render.mjs';
import { pictureIdentity,findPicture } from '../runtime/composition-picture-cache.mjs';
import { buildSoundBinding,resolveSoundBindings,installSoundBindings } from '../runtime/composition-sound-binding.mjs';

test('a confirmed word follows the same source through trims and track moves, and detects stale audio', async()=>{
  const root=await mkdtemp(join(tmpdir(),'pl-word-'));
  try {
    const src='voice.m4a';await writeFile(join(root,src),'voice sample fixture');
    const track={src,start:0,offset:0,gain:1,duration:3};
    const asset={path:src,sha256:await shaFile(join(root,src)),narration:[{anchors:[
      {phrase:'复检',status:'candidate',from:1.12,to:1.68},{phrase:'完整',status:'unresolved'}]}]};
    const args={id:'recheck',kind:'phrase',path:src,phrase:'复检',confirmedAt:1.12};
    const film={fps:30,audio:[track]};
    const binding=await buildSoundBinding(args,film,[asset],root,{});
    const shifted=await resolveSoundBindings([binding],[{...track,start:2,offset:.8}],root,30,7);
    assert.deepEqual(shifted[0].points,[2.32]);
    assert.equal((await resolveSoundBindings([binding],[{...track,gain:0}],root,30,7))[0].gain,0);
    await assert.rejects(buildSoundBinding({...args,phrase:'完整'},film,[asset],root,{}),/候选/);
    await assert.rejects(buildSoundBinding({...args,confirmedAt:2},film,[asset],root,{}),/候选/);
    await assert.rejects(resolveSoundBindings([binding],[track,track],root,30,7),/多次/);
    await assert.rejects(resolveSoundBindings([binding],[{...track,offset:2}],root,30,7),/裁掉/);
    await writeFile(join(root,src),'new recording');
    await assert.rejects(resolveSoundBindings([binding],[track],root,30,7),/内容已变更/);
    const {readTimeline}=await import('../runtime/composition-render.mjs');
    await writeFile(join(root,'composition.json'),JSON.stringify({width:320,height:180,fps:30,duration:4,audio:[track],soundBindings:[binding]}));
    await assert.rejects(readTimeline(root),/内容已变更/);
    assert.deepEqual((await readTimeline(root,{replacingBinding:binding.id})).audio.map(t=>t.src),[src]);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('draws deterministic sound responses without relying on frame order',async()=>{
  const globals={window:globalThis.window,document:globalThis.document};
  try{
    globalThis.window={pixeloopDrawFrame:async()=>{}};
    globalThis.document={documentElement:{style:{setProperty(){}}}};
    installSoundBindings([{id:'drum',kind:'onset',points:[.5,1],attack:0,release:.25,gain:1,floor:0},
      {id:'word',kind:'phrase',points:[.7],attack:0,release:.1,gain:1,floor:0}]);
    const value=window.pixeloopSoundLevel;
    assert.deepEqual([value('drum',1),value('drum',.625),value('drum',1),value('drum',.25)],[1,.5,1,0]);
    assert.deepEqual([value('word',.5),value('word',.7),value('word',1.9)],[0,1,1]);
  }finally{
    for(const [name,prior] of Object.entries(globals))if(prior===undefined)delete globalThis[name];else globalThis[name]=prior;
  }
});

test('picture reuse ignores only gains while preserving dependencies, renderer and receipt integrity',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pl-picture-'));
  const id='abcdef12-3456-7890-abcd-ef1234567890', project=join(dir,'project'),root=join(dir,'version');
  try {
    await mkdir(root);await mkdir(join(project,'exports',id),{recursive:true});
    const raw={duration:1, width:640,height:360,fps:30,audio:[{src:'music.wav',gain:.4}]};
    const write=()=>writeFile(join(root,'composition.json'),JSON.stringify(raw));
    await write();await writeFile(join(root,'index.html'),'<b>current</b>');await writeFile(join(root,'music.wav'),'music');
    const fp=(film={},tools=[process.execPath])=>pictureIdentity(root,film,tools);
    const key=await fp();assert.ok(key);
    raw.audio[0].gain=.2;await write();assert.equal(await fp(),key);
    raw.audio[0].start=.1;await write();assert.notEqual(await fp(),key);
    delete raw.audio[0].start;await write();
    assert.notEqual(await fp({soundBindings:[{gain:.2}]}),key);
    await writeFile(join(root,'index.html'),'<b>changed</b>');assert.notEqual(await fp(),key);
    assert.equal(await fp({},['/missing/pl-executable']),null);
    await writeFile(join(root,'index.html'),'<script>window.pixeloopFrame=()=>Math.random()</script>');assert.equal(await fp(),null);
    await writeFile(join(root,'index.html'),'<script src="motion.js"></script>');assert.equal(await fp(),null);
    for(const page of ['<img src="motion.gif">','<b style="background:url(animation.webp)"></b>',
      '<div onload="clock()"></div>', '<script>const change = new XMLHttpRequest()</script>']){
      await writeFile(join(root,'index.html'),page);assert.equal(await fp(),null);
    }
    const exp=join(project,'exports',id);const path=join(exp,'film.mp4');
    await writeFile(path,'trusted picture bytes');
    const picture={key,digest:await shaFile(path)};
    await writeFile(join(exp,'job.json'),JSON.stringify({id,picture,state:'completed',capturePolicy:'current',mediaDigest:picture.digest,checks:{decode:true}}));
    assert.equal(await findPicture(project,key,'different-policy'),null);
    assert.equal((await findPicture(project,key,'current')).path,path);
    await writeFile(path,'invalid');assert.equal(await findPicture(project,key,'current'),null);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('native target response preserves the original artwork and exposes unobserved bindings', {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'}, async()=>{
  const {renderComposition,inspectComposition,availableChromium}=await import('../runtime/composition-render.mjs');
  const {execFileSync}=await import('node:child_process');
  const root=await mkdtemp(join(tmpdir(),'pl-target-'));
  try{
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=220:duration=2',join(root,'clip.wav')]);
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','anullsrc=r=8000:cl=mono','-t','1',join(root,'quiet.wav')]);
    const silent={src:'quiet.wav',start:0,offset:0,duration:1,gain:1};
    for(const [kind,reason] of [['beat',/稳定节拍/],['onset',/清晰起音/]]){
      await assert.rejects(buildSoundBinding({id:'silent',kind,path:silent.src},{fps:30,audio:[silent]},
        [{path:silent.src}],root,{ffmpeg:'ffmpeg'}),reason);
    }
    const sha256=await shaFile(join(root,'clip.wav'));
    const binding={id:'lamp',src:'clip.wav',kind:'onset',sha256,band:'full',attackFrames:0,releaseFrames:7,
      floor:0,offsetFrames:0,points:[.5],target:'light'};
    const spec={width:320,height:180,fps:24,duration:2,audio:[{src:'clip.wav'}],soundBindings:[
      binding,{...binding,id:'unused',target:'absent'}]};
    await writeFile(join(root,'composition.json'),JSON.stringify(spec));
    await writeFile(join(root,'index.html'),'<!doctype html><html><head><style>html,body{margin:0;background:black}#light{position:absolute;inset:15%;background:white;opacity:.6}</style></head><body><div id="light"></div><script>window.pixeloopFrame=()=>{}</script></body></html>');
    const chromium=availableChromium();
    const review=await inspectComposition({root,chromium,times:[.5],saveImage:()=>null});
    assert.deepEqual(review.soundBindingReview.map(item=>[item.id,item.observed]),[['lamp',true],['unused',false]]);
    const output=join(root,'test.mp4');
    await renderComposition({root,output,ffmpeg:'ffmpeg',ffprobe:'ffprobe',chromium,audio:'silent',reviewRange:{first:10,end:16}});
    const bytes=execFileSync('ffmpeg',['-v','error','-i',output,'-vf','crop=16:16:144:80,scale=1:1,format=gray','-f','rawvideo','pipe:1']);
    assert.ok(bytes[0]<10,bytes.toString('hex'));
    assert.ok(bytes[2]>130 && bytes[2]<170,bytes.toString('hex'));
    assert.ok(bytes[5]>40 && bytes[5]<bytes[2],bytes.toString('hex'));
  }finally{await rm(root,{recursive:true,force:true});}
});
