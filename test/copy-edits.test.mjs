import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {annotationKey,revisionTitle,soundOnlyRevision,revisedBoard} from '../runtime/composition-revisions.mjs';
import {chatProduction} from '../runtime/composition-production.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';

async function directory(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-edit-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}

test('library names follow explicit, unambiguous changes without overwriting personal names',()=>{
  const film={title:'春日 · 邀请函',requirements:'春日的活动短片'};
  assert.equal(revisionTitle(film,'活动名改为“夏夜”'),'夏夜 · 邀请函');
  assert.equal(revisionTitle({...film,titlePinned:true},'活动名改为“夏夜”'),undefined);
  assert.equal(revisionTitle(film,'字幕改成“夏夜”'),undefined);
  assert.equal(revisionTitle(film,'片名改成“夏夜”，片名改成“晴日”'),undefined);
  assert.equal(revisionTitle(film,'',' 夏夜 '),'夏夜');
  assert.throws(()=>revisionTitle(film,'','  '));
});

test('progress distinguishes the previous film from newly edited frames and ignores late results',()=>{
  const q=chatProduction(),ref={projectId:'p',versionId:'v1'};
  const first=q.begin('thread','pixeloop_update_requirements',ref);
  assert.equal(q.read('thread',ref).previous,true);
  const second=q.begin('thread','pixeloop_quality_review',ref);
  first({error:true});
  second({verdict:'revise'});
  assert.equal(q.read('thread',ref).stage,'revision');
  assert.equal(q.read('thread',{...ref,versionId:'v2'}).previous,undefined);
  assert.equal(q.read('thread',{...ref,projectId:'different'}).bound,false);
});

test('annotation identity survives a mix change but not timing or picture changes',async t=>{
  const root=await directory(t),before=await directory(t);
  const state={versionId:'p1',illustrated:true};
  const timeline={fps:30,duration:20};
  await writeFile(join(before,'composition.json'),JSON.stringify(timeline));
  await writeFile(join(root,'composition.json'),JSON.stringify({...timeline,audio:[{gain:.5}]}));
  const opts={before,after:root,baseVersionId:'p1',state,checked:timeline,details:{changes:[['composition.json']]}};
  await writeFile(join(root,'paint.js'),'label("day",0,0)');
  assert.equal(await soundOnlyRevision(opts),true);
  const next={versionId:'p2',pictureVersion:'p1'};
  assert.equal(annotationKey(state,timeline),annotationKey(next,timeline));
  assert.notEqual(annotationKey(state,timeline),annotationKey(next,{...timeline,fps:24}));
  assert.notEqual(annotationKey(state,timeline),annotationKey({versionId:'p2'},timeline));
  await writeFile(join(root,'paint.js'),'let a=window.pixeloopAudio()');
  assert.equal(await soundOnlyRevision(opts),false);
  assert.equal(await soundOnlyRevision({...opts,checked:{...timeline,soundBindings:[{}]}}),false);
});

test('successive literal edits synchronize evidence and invalidate only stale review receipts',async t=>{
  const b=new NativeComposition({root:await directory(t)});
  const ref=({projectId,revision,versionId})=>({projectId,revision,versionId});
  const fps=30,duration=6;
  let r=ref(await b.create({title:'Invitation',brief:'An invitation',options:{illustrated:true,fps,duration}}));
  const titles=['Sunday','West pier'];
  const plan=await b.planShots({...r,fps,duration,goals:[{id:'g1',intent:'read Sunday and West pier'}],
    shots:titles.map((title,i)=>({id:'s'+i,title,frames:90,goalIds:['g1'],action:'display '+title,outcome:'show '+title,
      handoff:'hold then cut',check:{frame:10,throughFrame:85,expect:'read '+title,readText:title}}))});
  const approve=id=>b.recordShotPlanReview(r,id,{verdict:'proceed',reviewer:'fixture',issues:[],reason:'verified text'});
  await approve(plan.id);
  const paint='label(t<3?"Sunday":"West pier",W*.5,H*.5,42,"#fff");';
  r=ref(await b.save({...r,summary:'Draw',stage:{paint,planId:plan.id}}));
  for(const [before,after] of [['Sunday','Monday'],['Monday','Tuesday'],['West pier','North pier']]){
    const old=(await b.read(r)).shotPlan;
    assert.ok(old.review);
    r=ref(await b.updateRequirements({...r,feedback:'Change '+before+' to '+after}));
    r=ref(await b.patch({...r,summary:'Update invitation',replacements:[{path:'paint.js',before,after}]}));
    const next=await b.read(r),board=next.shotPlan;
    assert.equal(board.review,undefined);
    assert.notEqual(board.id,old.id);
    assert.deepEqual(board.pictures.map(p=>[p.subject,p.result]),board.shots.map(s=>[s.title,s.outcome]));
    assert.deepEqual(board.pictures.map(p=>[p.recipe,p.scale,p.frame]),old.pictures.map(p=>[p.recipe,p.scale,p.frame]));
    assert.ok(!JSON.stringify(board.pictures).includes(before));
    assert.equal(revisedBoard(next,paint,paint.replace('W*.5','W*.7')),undefined);
    await approve(board.id);
  }
});

test('quota exhaustion keeps the draft available without retaining provider details',()=>{
  const q=chatProduction(),ref={projectId:'project',versionId:'v2'};
  q.begin('s','pixeloop_quality_review',ref)({status:'quota_exhausted',message:'private'});
  assert.equal(q.read('s',ref).stage,'quota');
  assert.ok(!JSON.stringify(q.read('s',ref)).includes('private'));
  q.amended('s',ref);
  assert.equal(q.read('s',ref).stage,'revision');
  q.reset('s');
  assert.equal(q.read('s',ref),undefined);
});

test('native copy editing checks every frame, including a change outside the sample points',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const {availableChromium}=await import('../runtime/composition-render.mjs');
  const {execFileSync}=await import('node:child_process');
  const b=new NativeComposition({root:await directory(t),chromium:availableChromium(),ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  t.after(()=>b.close());
  const ref=({projectId,revision,versionId})=>({projectId,revision,versionId});
  const duration=6,fps=30;
  let r=ref(await b.create({title:'Day',brief:'Two dates',options:{illustrated:true,fps,duration}}));
  const plan=await b.planShots({...r,fps,duration,goals:[{id:'g1',intent:'Sunday then Monday'}],
    shots:['Sunday','Monday'].map((title,i)=>({id:'s'+i,title,frames:90,goalIds:['g1'],action:'display '+title,
      outcome:'show '+title,handoff:'cut',check:{frame:10,throughFrame:80,expect:'read '+title,readText:title}}))});
  const approve=id=>b.recordShotPlanReview(r,id,{verdict:'proceed',reviewer:'fixture',issues:[],reason:'test'});
  await approve(plan.id);
  const paint='ctx.fillStyle="#213448";ctx.fillRect(0,0,W,H);label(t<3||Math.round(t*30)===121?"Sunday":"Monday",W*.5,H*.5,96,"#fff");';
  r=ref(await b.save({...r,summary:'Paint',stage:{planId:plan.id,paint}}));
  const render=async()=>{
    let j=await b.exportLocal({...r,audio:'silent',waitSeconds:120});
    while(j.state==='running'){
      await new Promise(resolve=>setTimeout(resolve,200));
      j=await b.exportJob(r.projectId,j.id);
    }
    assert.equal(j.state,'completed',j.error);
    return j;
  };
  const first=await render();
  assert.equal(first.edition,1);
  r=ref(await b.updateRequirements({...r,feedback:'Show Tuesday instead of Sunday'}));
  r=ref(await b.patch({...r,summary:'Change date',replacements:[{path:'paint.js',before:'Sunday',after:'Tuesday'}]}));
  await approve((await b.read(r)).shotPlan.id);
  const second=await render();
  assert.equal(second.edition,2);
  assert.equal(second.checks.incremental?.renderedFrames,120);
  assert.equal(second.checks.incremental?.reusedFrames,60);
  const stamps=file=>execFileSync('ffmpeg',['-v','error','-i',file,'-map','0:v:0','-f','framemd5','-'],{encoding:'utf8'})
    .split('\n').filter(line=>line&&!line.startsWith('#')).map(line=>line.split(',').at(-1));
  const a=stamps(first.path),z=stamps(second.path);
  assert.equal(a.length,180);
  assert.equal(z.length,180);
  assert.notEqual(a[121],z[121]);
  assert.deepEqual(a.slice(90,120),z.slice(90,120));
  assert.deepEqual(a.slice(150),z.slice(150));
});
