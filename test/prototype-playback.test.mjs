import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import test from 'node:test';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {ClipPlaybackReceipts} from '../runtime/composition-playback.mjs';
import {reviewWindows} from '../runtime/composition-direction.mjs';

test('关键画面与听辨项重叠时保留听辨要求，播放记录可单次使用',async()=>{
  const issues=['ending','sound'].map(dimension=>({dimension,at:1,from:.5,to:1.5,action:'watch',critical:true,observation:dimension}));
  const [window]=reviewWindows(issues,2);
  assert.equal(window.viewerMode,'sound');
  const views=new ClipPlaybackReceipts(),binding={projectId:'film',window:0};
  const token=views.issue(binding,{versionId:'first',filename:'a.mp4',checks:{decode:true,from:.5,to:1.5,frames:12,fps:12}});
  const proof={ended:true,position:1,duration:1,ranges:[[0,1]]};
  await delay(75);
  assert.throws(()=>views.check(token,binding,null),/从头到尾/);
  assert.throws(()=>views.check(token,binding,{...proof,viewerMode:'silent'},window.viewerMode),/开启声音/);
  assert.equal(views.check(token,binding,{...proof,viewerMode:'sound'},window.viewerMode).viewerMode,'sound');
  views.complete(token);
  assert.throws(()=>views.check(token,binding,proof),/重新打开/);
});

const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};
test('同一试拍的焦点交接和旁白对位需要各自的原速播放凭据',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-dual-playback-'));
  const backend=new NativeComposition({root});
  try{
    const project=await backend.create({title:'交接',brief:'看清传球，听到接球人的名字'});
    const direction=await backend.planDirection({...project,duration:2,from:0,to:1,
      goal:'让接球人和旁白对上',beats:[{at:.5,intent:'接球'}],cuts:[]});
    const reviewKey='run-dual';
    await mkdir(backend.evidenceDir(project.projectId,project.versionId),{recursive:true});
    await backend.recordPrototype({...project,run:reviewKey},direction,{verdict:'needs_playback',normalSpeed:true,requiredPlaybackModes:['silent','sound']});
    backend.renderReviewClip=async(_project,versionId,from,to)=>({versionId,filename:'clip.mp4',checks:{decode:true,frames:10,fps:10,from,to}});
    const open={...project,from:0,to:1,reviewKey};
    const decision={...project,reviewKey,verdict:'proceed',note:'静音看清落点，原声姓名与接球同时出现'};
    await assert.rejects(backend.openPrototypePlayback(open),/播放方式/);
    const play=async(clip,viewerMode,normalSpeed)=>backend.recordPrototypePlayed({...project,reviewKey,
      token:clip.playbackToken,ended:true,position:1,duration:1,ranges:[[0,1]],viewerMode,normalSpeed});
    const sound=await backend.openPrototypePlayback({...open,viewerMode:'sound'});
    assert.equal(sound.viewerMode,'sound');
    await assert.rejects(play(sound,'silent',true),/重新打开/);
    await assert.rejects(play(sound,'sound',true),/从头/);
    await delay(1000);
    await assert.rejects(play(sound,'sound',false),/正常速度/);
    await play(sound,'sound',true);
    await assert.rejects(backend.decidePrototypePlayback(decision),/完整播放/);
    const silent=await backend.openPrototypePlayback({...open,viewerMode:'silent'});
    await delay(1000);
    await play(silent,'silent',true);
    const accepted=await backend.decidePrototypePlayback(decision);
    assert.deepEqual(Object.keys(accepted.playback.played.byMode).sort(),['silent','sound']);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('试拍播放凭据绑定工程、候选与实际时段；普通美感结论不能代替试拍复验',native,async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-prototype-playback-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  const tools=new Map();
  const setup=async(st,color)=>backend.save({...st,summary:'更新球的构图',files:[
    {path:'composition.json',content:JSON.stringify({width:320,height:180,duration:2,fps:12,audio:[]})},
    {path:'index.html',content:'<body style="background:'+color+';color:white"><b>球</b><script>window.pixeloopFrame=t=>document.body.style.paddingLeft=t*25+"px"</script>'}]});
  registerCompositionTools({backend,install:(name,_label,_schema,handler)=>tools.set(name,handler),
    attachEvidence:async path=>({evidenceImage:path}),agents:{
      root:async()=>({agent:{id:'reviewer'},dispose:async()=>{}}),main:async(_agent,prompt)=>{
        if(prompt.includes('匿名试拍'))return {session:'director',value:{verdict:'needs_playback',reason:'需要连续看两种拍法',winner:'none',
          assessments:['A','B'].map(candidate=>({candidate,at:.5,observation:'来球靠近目标'}))}};
        if(prompt.includes('独立影片导演'))return {session:'director',value:{verdict:'needs_playback',reason:'播放核实行进方向'}};
        return {session:'editor',value:{reason:'需连续确认',issues:[{at:1,from:.5,to:1.5,action:'watch',critical:true,
          dimension:'ending',observation:'能否看见球落地',revision:'检查落点'}]}};
      }
    }});
  const call=(name,args)=>tools.get('pixeloop_'+name)(args,{agent:{id:'author',session:{header:{cwd:root}}}});
  const make=async label=>setup(await backend.create({title:label,brief:'看球落在哪里'}),'#203040');
  const plan={from:0,to:1.5,duration:2,goal:'看出球如何落下',beats:[{at:.5,intent:'接近目标'}],cuts:[]};
  const viewed=async(input,clip)=>{
    await delay(110);
    return backend.recordPrototypePlayed({...input,token:clip.playbackToken,
      ended:true,position:1.5,duration:1.5,ranges:[[0,1.5]]});
  };
  try {
    const single=await make('单一试拍');
    await call('plan_direction',{...single,...plan});
    await call('test_prototype',single);
    const result=await call('verify_prototype',single);
    assert.equal((await call('test_prototype',single)).verdict,'needs_playback');
    const key={...single,reviewKey:result.evidenceRun};
    const decision={...key,verdict:'proceed',note:'接触后落地'};
    const evidence=(await backend.read(single)).evidence;
    await backend.recordArtReview({...single,run:evidence.run,verdict:'pass',scope:'playback',note:'构图清楚'});
    assert.equal((await backend.read(single)).direction.prototype.verdict,'needs_playback');
    await assert.rejects(backend.decidePrototypePlayback(decision),/播放/);
    await assert.rejects(backend.openPrototypePlayback({...key,from:.1,to:1.5}),/区间/);
    const clip=await backend.openPrototypePlayback({...key,from:0,to:1.5});
    await assert.rejects(backend.recordPrototypePlayed({...key,token:clip.playbackToken,ended:true,
      position:1.5,duration:1.5,ranges:[[0,.4],[1.3,1.5]]}),/从头到尾/);
    await viewed(key,clip);
    assert.equal((await backend.decidePrototypePlayback(decision)).verdict,'proceed');
    assert.equal((await call('test_prototype',single)).verdict,'proceed');
    await assert.rejects(backend.decidePrototypePlayback(decision),/更新/);
    const a=await make('两种试拍');
    await call('plan_direction',{...a,...plan,alternatives:[{id:'near',title:'近景',approach:'近看球接触'},{id:'wide',title:'全景',approach:'追踪运动'}]});
    await call('test_prototype',{...a,candidateId:'near'});
    const b=await setup(a,'#945622');await call('test_prototype',{...b,candidateId:'wide'});
    await call('select_prototype',b);
    const input={...b,reviewKey:(await backend.read(b)).direction.comparison.key};
    const select={...input,verdict:'select',winner:'near',note:'近景清楚交代触点'};
    const first=await backend.openPrototypePlayback({...input,from:0,to:1.5,candidateId:'near'});
    await assert.rejects(viewed({...input,candidateId:'wide'},first),/当前/);
    await viewed({...input,candidateId:'near'},first);
    await assert.rejects(backend.decidePrototypePlayback(select),/全部/);
    const second=await backend.openPrototypePlayback({...input,from:0,to:1.5,candidateId:'wide'});
    await viewed({...input,candidateId:'wide'},second);
    const selected=await backend.decidePrototypePlayback(select);
    assert.equal(selected.selection.winner,'near');
    assert.match(await readFile(join(backend.version(b.projectId,selected.versionId),'index.html'),'utf8'),/#203040/);
    await assert.rejects(backend.decidePrototypePlayback(select),/VERSION_CONFLICT/);
    const free=await make('无导演规划');
    const review=await call('quality_review',free);
    assert.equal(review.verdict,'needs_playback');assert.equal(review.windows.length,1);
    await assert.rejects(backend.render({...free,audio:'optional'}),/待连续播放/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});
