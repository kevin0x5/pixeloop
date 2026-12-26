import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import { listNarrationVoices, measureNarration, makeNarration, spokenText, validateCues } from '../runtime/narration.mjs';
import { applyNarrationReadings, createNarrationPlanner } from '../runtime/narration-plan.mjs';
import { alignNarrationPhrases, validateKeyPhrases } from '../runtime/narration-alignment.mjs';
import { audibleSpan } from '../runtime/composition-audio-analysis.mjs';
import { accentFraction,mixPcm,sliceAudio,signalReport } from '../runtime/composition-quality.mjs';
import { composeSound } from '../runtime/composition-sound.mjs';
import { buildScore } from '../runtime/composition-score.mjs';
import { compositionRecipe } from '../runtime/composition-recipes.mjs';
import { compareRepair, protectedReviewData, repairScope } from '../runtime/composition-repair.mjs';
import { patchFiles, requestId, workspaceAsset } from '../runtime/composition-files.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { cameraCountConflicts, expandNarration, verifySpokenFacts } from '../runtime/composition-facts.mjs';
import { captionTiming, formatCaption, parseCaptionChecks } from '../runtime/composition-captions.mjs';
import { deliveryText } from '../runtime/composition-delivery.mjs';
import { inspectionTimes, readTimeline } from '../runtime/composition-render.mjs';
import { Renderer } from '../runtime/render.mjs';
import { createHttp } from '../runtime/http.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';
import { productionView } from '../runtime/composition-production.mjs';
import { contactEvidence, directionProbes, directionTimes, unresolvedPlayback, validateDirection } from '../runtime/composition-direction.mjs';
import { normalizeShotPlan, shotPlanReviewView } from '../runtime/composition-production.mjs';
import { speechRepairIssues, speechReport } from '../runtime/composition-speech.mjs';

test('原创尾音示例可以交给原生乐谱，失败能定位到单个字段或循环',()=>{
  const index=compositionRecipe().recipes;
  for(const id of ['cue-and-tail','stay-reveal','opposed-lanes','prop-handoff','product-result','narrated-reveal'])
    assert.ok(index.some(item=>item.id===id),id);
  assert.equal(new Set(index.map(item=>item.id)).size,index.length);
  assert.equal(compositionRecipe('constructor'),null);
  const {duration,score}=compositionRecipe('cue-and-tail');
  const legal=buildScore(duration,score);
  assert.deepEqual(legal.events.map(e=>[e.frame,e.lengthFrames]),[[27,6],[84,6]]);
  assert.throws(()=>buildScore(duration,{...score,events:[{...score.events[0],frame:0}]}),/events\[0\].*只能填一个/);
  assert.throws(()=>buildScore(duration,{...score,events:[{...score.events[1],pitch:100}]}),/events\[0\]\.pitch.*24 至 96/);
  assert.throws(()=>buildScore(duration,{...score,events:[{...score.events[1],lengthFrames:7}]}),/events\[0\]\.lengthFrames.*最多 6 帧/);
  const pattern={frame:381,tempo:100,division:4,steps:16,repeats:2,notes:[{kind:'kick',step:14,lengthSteps:2}]};
  assert.throws(()=>buildScore(17,{fps:30,patterns:[pattern]}),/patterns\[0\].*525.*510.*最多完整重复 1 次/);
});

test('分镜接触检查覆盖关键帧两侧，且跨镜承接可跟踪多个独立对象',()=>{
  const plan=validateDirection({duration:4,from:1,to:3,goal:'看清钥匙交给下一人',
    beats:[{at:1.5,intent:'接钥匙'}],contacts:[{at:2,first:'hand',second:'key',relation:'near',distance:.02}],
    cuts:[{at:2.4,kind:'carry',subjects:['hand','key'],intent:'继续跟随钥匙'}]});
  const film={width:400,height:200,fps:20,duration:4};
  const samples=directionTimes(plan,film,{prototype:true});
  for(const time of [1.95,2,2.05])assert.ok(samples.includes(time));
  const probes=directionProbes(plan,film,false);
  assert.equal(probes.filter(item=>item.check==='carry').length,4);
  const subjects=probes.filter(item=>item.check==='contact').map((item,index)=>({...item,sampledAt:2,boxes:[[.2+index*.4,.3,.1,.15]]}));
  assert.equal(contactEvidence(plan,film,subjects)[0].passed,false);
  subjects[1].boxes=[[.305,.31,.1,.1]];
  assert.equal(contactEvidence(plan,film,subjects)[0].passed,true);
});

test('旁白时间变更复用上下文发音审查，文字或语言改动重新审查',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-readings-'));
  let calls=0;
  const agents={
    async root(){return {agent:{},async dispose(){}};},
    async main(){calls++;return {value:{readings:[{cue:0,phrase:'行长',spoken:'航长',reason:'银行职务'}],uncertain:[]}};},
  };
  const request={cues:[{start:0,end:2,text:'银行行长到了'}],language:'zh',context:'采访银行',protectedPhrases:[[]]};
  try{
    const first=await createNarrationPlanner(agents,undefined,root)(request);
    const moved=await createNarrationPlanner(agents,undefined,root)({...request,cues:[{...request.cues[0],start:2,end:4}]});
    assert.equal(moved.reused,true);
    assert.equal(moved.cues[0].start,2);
    assert.deepEqual(moved.cues[0].pronunciations,first.cues[0].pronunciations);
    assert.equal(calls,1);
    await createNarrationPlanner(agents,undefined,root)({...request,language:'yue'});
    assert.equal(calls,2);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('普通话预听复用未变的原声，关键词不唯一时明确拒绝定位',{
  skip:process.platform!=='darwin'||process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-voice-preview-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  const line={start:0,end:3.5,text:'打开安居志，搜索附近的社区中心。',keyPhrases:['社区中心']};
  try{
    assert.throws(()=>validateKeyPhrases([{text:'看看社区，问问社区',keyPhrases:['社区']}]),/唯一出现/);
    const options={root,ffmpeg,ffprobe,language:'zh',duration:6};
    const preview=await measureNarration({...options,cues:[line]});
    const crowded=await measureNarration({...options,cues:[{...line,end:1}]});
    assert.ok(crowded.timing[0].requiredTempo>preview.timing[0].requiredTempo);
    assert.equal(preview.timing[0].naturalSeconds,crowded.timing[0].naturalSeconds);
    assert.equal((await readdir(join(root,'dry'))).length,1);
    const generated=await makeNarration({...options,cues:[line]});
    assert.equal((await readdir(join(root,'dry'))).length,1);
    const audible=await audibleSpan(generated.path,ffmpeg);
    const [anchor]=await alignNarrationPhrases(generated,line,audible,options);
    assert.equal(anchor.phrase,'社区中心');
    if(anchor.status==='candidate')assert.ok(anchor.from>=audible.from&&anchor.to<=audible.to+.04);
    else assert.equal(anchor.status,'unresolved');
  }finally{await rm(root,{recursive:true,force:true});}
});

test('用陌生表述检索动作并运行独立模块，列表只返回摘要',()=>{
  const asks=[
    ['两行信息牌向相反方向滚动，循环时不能闪','opposed-lanes'],
    ['分批出现的地图标签最后都要保留','stay-reveal'],
    ['在两个机器人中间传递钥匙，避免遮挡','prop-handoff'],
    ['功能按钮点击以后显示接收结果','product-result'],
    ['普通话旁白说到词时画面才出现','narrated-reveal'],
    ['片尾拟音和鼓组到点收声','cue-and-tail'],
  ];
  for(const [query,id] of asks){
    const {matches}=compositionRecipe(undefined,query);
    assert.equal(matches[0].id,id);
    assert.equal(matches[0].code,undefined);
  }
  assert.deepEqual(compositionRecipe(undefined,'云电脑计费规则').matches,[]);
  const world={window:{}};
  for(const id of ['stay-reveal','opposed-lanes'])runInNewContext(compositionRecipe(id).code,world);
  const {pixeloopStayReveal:reveal,pixeloopOpposedLanes:lanes}=world.window;
  assert.equal(reveal(.1,2).opacity,0);
  assert.equal(reveal(3,2).translateY,0);
  const settings={period:100,speed:25};
  assert.equal(lanes(1,0,settings)[1],-25);
  assert.equal(lanes(1,1,settings)[1],-75);
  assert.equal(lanes(4,0,settings)[1],lanes(0,0,settings)[1]);
});

test('动效片段各自保留参数，参考计划按镜头 ID 跟随重排和缩短',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-compose-blocks-'));
  const backend=new NativeComposition({root});
  try{
    const project=await backend.create({title:'资料核对',brief:'两个独立片段'});
    const source=join(root,'fixture.mp4');
    await writeFile(source,'fixture metadata only');
    const asset=await backend.importMedia(project.projectId,'fixture',source,'参考.mp4');
    const first=await backend.insertBlock({...asset,blockId:'item-reveal',sceneId:'first',fields:{lines:['早','晚']}});
    const second=await backend.insertBlock({...first,blockId:'item-reveal',sceneId:'second',after:'first',fields:{lines:['内','外']}});
    await assert.rejects(backend.insertBlock({...second,blockId:'item-reveal',sceneId:'first'}),/编号已使用/);
    const anchor={id:'beat',sceneId:'second',title:'内外切换',referenceIn:1,localFrame:24,frames:60,keep:['节拍'],replace:['文案']};
    const saved=await backend.saveReferencePlan({...second,plan:{asset:asset.path,beats:[anchor]}});
    assert.equal(saved.referencePlan.beats[0].cutIn,144);
    const moved=await backend.editScene({...saved,sceneId:'second',move:-1,patch:{lines:['里','外']}});
    const state=await backend.read({projectId:project.projectId});
    assert.deepEqual(state.scenes.map(({lines,blockId})=>[lines,blockId]),[[['里','外'],'item-reveal'],[['早','晚'],'item-reveal']]);
    assert.equal(state.referencePlan.beats[0].cutIn,24);
    const concise=await backend.editScene({...moved,sceneId:'second',patch:{frames:78}});
    assert.equal((await backend.read({projectId:project.projectId})).referencePlan.beats[0].cutIn,null);
    await assert.rejects(backend.reviewReference({...concise,beatId:'beat'}),/时长不足/);
    const raw=await backend.create({title:'自定义镜头',brief:'保留作者源码'});
    const custom=await backend.save({...raw,files:[{path:'index.html',content:'自定义作品'}]});
    await assert.rejects(backend.insertBlock({...custom,blockId:'item-reveal'}),/已有自定义画面/);
  }finally{
    await backend.close();
    await rm(root,{recursive:true,force:true});
  }
});

test('在既有镜头编排动作会保留时钟、字幕、接续主体和相邻镜头',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-stage-action-'));
  const backend=new NativeComposition({root});
  const tools=new Map();
  registerCompositionTools({backend,root,install:(name,description,schema,fn)=>tools.set(name,fn)});
  try{
    const created=await backend.create({title:'交接',brief:'直接修改已有镜头'});
    const prop={id:'lift-prop',kind:'ball',label:'样品',color:'#ecaa55',x:.75,y:.67,size:.075};
    const mark={...prop,id:'mark',label:'标记',x:.12,size:.16};
    const start={id:'one',title:'开始',frames:96,objects:[{...mark,x:.75}]};
    const middle={id:'two',title:'交接',frames:84,caption:'保持字幕',lines:['保留说明'],objects:[prop,mark],
      transition:'match',carry:['mark']};
    const end={id:'three',title:'结束',frames:90};
    const prior=await backend.saveScenes({...created,scenes:[start,middle,end]});
    const stage=opts=>tools.get('pixeloop_insert_block')({...prior,blockId:'lift-release',applyTo:'two',...opts});
    await assert.rejects(stage({after:'one'}),/仅指定/);
    await assert.rejects(stage({fields:{frames:90}}),/保留现有镜头时长/);
    await assert.rejects(stage({blockId:'item-reveal'}),/主体/);
    const next=await stage({});
    const read=async edit=>JSON.parse(await readFile(join(backend.version(edit.projectId,edit.versionId),'composition.json'),'utf8'));
    const oldFilm=await read(prior),film=await read(next);
    const [first,shot,last]=film.scenes;
    // The first save assigns entrance timing. An edit must preserve the stored shots, including that timing.
    assert.deepEqual([first,last],[oldFilm.scenes[0],oldFilm.scenes[2]]);
    assert.deepEqual(first,start);
    const {cadence,...lastContent}=last;
    assert.deepEqual(lastContent,end);
    assert.ok(cadence?.end>cadence?.peak);
    assert.deepEqual(oldFilm.scenes[1],middle);
    assert.deepEqual([shot.title,shot.caption,shot.lines,shot.frames,film.duration],[middle.title,middle.caption,middle.lines,middle.frames,oldFilm.duration]);
    assert.deepEqual([shot.transition,shot.carry],[middle.transition,middle.carry]);
    assert.deepEqual(shot.objects.find(obj=>obj.id==='mark'),mark);
    assert.ok(shot.objects.find(obj=>obj.id==='lift-prop').keyframes.length);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('自定义时间线可用已发布镜头匹配参考，工作区源码按路径原子保存',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-reference-custom-'));
  const backend=new NativeComposition({root});
  try{
    const handlers=new Map();
    registerCompositionTools({backend,install:(name,_text,_args,run)=>handlers.set(name,run)});
    const movie=join(root,'reference.mp4');
    const code=join(root,'working.html');
    const clock=join(root,'working.json');
    await writeFile(movie,'fixture');
    await writeFile(code,'<!doctype html><p>Original scene</p>');
    await writeFile(clock,JSON.stringify({width:1280,height:720,duration:8,fps:30,audio:[]}));
    const created=await backend.create({title:'自定义重制',brief:'以两个镜头验证导入锚点',options:{duration:9}});
    const session='reference-check';
    const staged=await backend.stageSource(session,'参考片.mp4',movie);
    assert.equal(staged.kind,'reference');
    const [attachment]=await backend.attachSources(session,created.projectId);
    assert.deepEqual(await backend.pendingSources(session),[]);
    assert.deepEqual((await backend.read(created)).sources,[]);
    const asset={...await backend.read(created),path:attachment.path};
    await backend.planShots({...asset,duration:8,shots:[{id:'signal',title:'信号',frames:120},{id:'alert',title:'提醒',frames:120}]});
    const entry={id:'arrival',sceneId:'alert',title:'原片节拍',referenceIn:4,localFrame:12,frames:48,keep:['变化顺序'],replace:['品牌']};
    const locked=await backend.saveReferencePlan({...asset,plan:{asset:asset.path,beats:[entry]}});
    assert.equal(locked.referencePlan.beats[0].cutIn,132);
    const save=handlers.get('pixeloop_save_workspace');
    const env={agent:{session:{header:{cwd:root}}}};
    const args={projectId:locked.projectId,revision:locked.revision,versionId:locked.versionId,summary:'工作区源码'};
    await assert.rejects(save({...args,files:[{source:'../foreign.html',path:'index.html'}]},env));
    const saved=await save({...args,files:[{source:'working.html',path:'index.html'},{source:'working.json',path:'composition.json'}]},env);
    const actual=await backend.read({...saved,path:'index.html'});
    assert.match(actual.file.content,/Original scene/);
    assert.equal(actual.referencePlan.beats[0].cutIn,132);
  }finally{
    await backend.close();
    await rm(root,{recursive:true,force:true});
  }
});

test('强调色面积只统计接近已绑定色板的像素',()=>{
  const warm=Uint8Array.of(232,121,43,235,116,48,18,53,42,244,238,223);
  assert.equal(accentFraction(warm,'#e8792b'),.5);
  assert.equal(accentFraction(warm,'#12352a'),.25);
});

test('整片复验保留每镜中点和接缝两侧，不让原型取证挤掉中段',()=>{
  const film={fps:30,duration:40};
  const plan={from:31,to:38,beats:[{at:32},{at:34},{at:35},{at:36},{at:38}],cuts:[{at:10},{at:20},{at:30}]};
  const outline={fps:30,duration:40,shots:Array.from({length:4},(_,index)=>({startFrame:index*300,endFrame:(index+1)*300}))};
  const time=directionTimes(plan,film,{outline});
  const frames=time.map(at=>Math.round(at*30));
  assert.ok([149,449,749,1049,299,300,599,600,899,900].every(frame=>frames.includes(frame)));
  assert.ok(Math.max(...time.slice(1).map((at,index)=>at-time[index]))<=5);
  assert.ok(directionTimes(plan,film,{prototype:true}).every(at=>at>=31&&at<38));
});

test('分镜目标须有镜头承担，镜内验收时标转成整片取证点',()=>{
  const film={fps:30,duration:12};
  const goals=[{id:'arrival',intent:'看出信号到达站点'},{id:'result',intent:'辨认提醒和读数'}];
  const shots=[
    {id:'route',title:'信号行进',frames:120,goalIds:['arrival'],action:'脉冲沿唯一路径移动',
      outcome:'站点接收并点亮',handoff:'亮起的站点触发读数',check:{frame:80,expect:'站点点亮，信号已抵达'}},
    {id:'result',title:'显示提醒',frames:240,goalIds:['result'],action:'读数落定后出现提醒',
      outcome:'提醒与读数同屏可读',handoff:'保留阅读时间后结束',check:{frame:151,throughFrame:239,expect:'提醒和读数稳定可读'}},
  ];
  assert.throws(()=>normalizeShotPlan({...film,goals,shots:[shots[0],{...shots[1],goalIds:['arrival']}]}),/尚未落实到镜头/);
  assert.throws(()=>normalizeShotPlan({...film,goals,shots:[shots[0],{...shots[1],check:{...shots[1].check,throughFrame:240}}]}),/位于该镜头内/);
  const outline=normalizeShotPlan({...film,goals,shots});
  assert.deepEqual(shotPlanReviewView(outline)[1].check,{atSeconds:271/30,throughSeconds:359/30,
    expect:'提醒和读数稳定可读'});
  const times=directionTimes(null,film,{outline});
  assert.ok([80,271,359].every(frame=>times.includes(frame/30)));
  const prototype=directionTimes({from:0,to:4},film,{outline,prototype:true});
  assert.ok(prototype.includes(80/30));
  assert.ok(!prototype.includes(271/30));
  const crowded={fps:30,duration:60};
  const many=normalizeShotPlan({...crowded,goals:[goals[0]],shots:Array.from({length:60},(_,i)=>({
    ...shots[0],id:`shot-${i}`,frames:30,check:{...shots[0].check,frame:15,throughFrame:29},
  }))});
  const limited=directionTimes(null,crowded,{outline:many});
  assert.equal(limited.length,96);
  assert.ok(many.shots.every(shot=>limited.includes((shot.startFrame+15)/30)));
});

test('旁白取证识别前慢后快，返工不能把同类长停顿挪到另一句',()=>{
  const talk=(from,to,units)=>({from,to,units,rate:units/(to-from),unit:'han',language:'yue',audible:true});
  const original=speechReport([talk(0,2,8),talk(2.3,4.3,8),talk(4.6,6.6,9),talk(8.2,10.2,9),
    talk(10.45,12.45,12),talk(12.7,14.7,12)],[],30,16);
  assert.ok(original.findings.some(item=>item.kind==='pace'&&item.from===10.45));
  assert.ok(original.findings.some(item=>item.kind==='pause'&&item.seconds===1.6));
  const moved=speechReport([talk(0,2,8),talk(2.3,4.3,8),talk(4.6,6.6,9),talk(7,9,9),talk(10.6,12.6,9)],[],30,16);
  const scope={fps:30,targets:[{start:195,end:249,speechKind:'pause'}]};
  assert.match(speechRepairIssues(original,moved,scope)[0],/其他位置/);
  const fixed=speechReport([talk(0,2,8),talk(2.3,4.3,8),talk(4.6,6.6,9),talk(7,9,9),talk(9.4,11.4,9)],[],30,16);
  assert.deepEqual(speechRepairIssues(original,fixed,scope),[]);
});

test('播放待验的每个区间都有独立版本回执',()=>{
  const qualityReview={policy:2,verdict:'needs_playback',evidenceRun:'review',windows:[{from:1,to:2},{from:4,to:5}]};
  const receipt={window:0,evidenceRun:'review',verdict:'pass'};
  const evidence={qualityReview,playbackReviews:[receipt],artReview:{scope:'playback',verdict:'pass'}};
  assert.equal(unresolvedPlayback(evidence),true);
  assert.equal(unresolvedPlayback({...evidence,playbackReviews:[receipt,{...receipt,window:1,evidenceRun:'old'}]}),true);
  assert.equal(unresolvedPlayback({...evidence,playbackReviews:[receipt,{...receipt,window:1}]}),false);
});

test('分镜先于画面出现，只有实际保存和当前版本的自测能更新对应镜头',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-storyboard-'));
  const backend=new NativeComposition({root});
  try{
    const start=await backend.create({title:'制作进度',brief:'出发、抵达',options:{duration:8,fps:30}});
    const shots=[{id:'start',title:'出发',frames:90},{id:'arrive',title:'抵达',frames:150}];
    await assert.rejects(backend.planShots({...start,shots:shots.slice(0,1)}),/覆盖 240 帧/);
    await backend.planShots({...start,shots,working:['start']});
    const stages=async version=>(await backend.read(version)).production.shots.map(shot=>shot.status);
    assert.deepEqual(await stages(start),['working','planned']);
    const finish=backend.startProductionActivity(start,'testing',{from:3,to:8});
    assert.deepEqual(await stages(start),['working','testing']);
    const saved=await backend.save({...start,summary:'保存出发镜头',shots:['start'],files:[
      {path:'motion.js',content:'window.pixeloopFrame=()=>{};'},
    ]});
    assert.deepEqual(await stages(saved),['saved','planned']);
    finish();
    await assert.rejects(backend.planShots({...start,working:['arrive']}),/VERSION_CONFLICT/);
    await backend.planShots({...saved,working:['arrive']});
    const revised=await backend.updateRequirements({...saved,feedback:'换成粤语旁白和普鲁士蓝。'});
    assert.notEqual(revised.versionId,saved.versionId);
    assert.match(revised.requirements,/换成粤语旁白和普鲁士蓝/);
    assert.equal((await backend.read(revised)).production.shots[1].title,'抵达');
    await assert.rejects(backend.updateRequirements({...saved,feedback:'过期审核。'}),/VERSION_CONFLICT/);
    const resumed=new NativeComposition({root});
    try{
      assert.deepEqual((await resumed.read(revised)).production.shots.map(({status})=>status),['saved','working']);
    }finally{await resumed.close();}
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('分镜进度区分旧版取证、真实渲染和交付',()=>{
  const timeline={fps:30,duration:2,scenePlan:{scenes:[{id:'a',title:'开场',startFrame:0,endFrame:30},
    {id:'b',title:'落点',startFrame:30,endFrame:60}]}};
  const state={versionId:'new'};
  const evidence={versionId:'old',samples:[{image:'old.jpg',time:.5}],issues:[]};
  const view=job=>productionView({timeline,state,evidence,job});
  assert.equal(view(null).sampled,0);
  assert.equal(productionView({timeline,state,evidence:{versionId:'new',samples:[{time:.5,image:'a.jpg'}],
    productionSamples:[{time:.5,image:'a.jpg'},{time:1.5,image:'b.jpg'}]}}).sampled,2);
  assert.deepEqual(view({versionId:'old',state:'completed'}).shots.map(({status})=>status),['saved','saved']);
  assert.deepEqual(view({versionId:'new',state:'running',progress:{frames:36,total:60}}).shots.map(({status})=>status),['rendered','rendering']);
  assert.deepEqual(view({versionId:'new',state:'completed'}).shots.map(({status})=>status),['delivered','delivered']);
});

test('音轨保留逐句的文字和时标，拒绝空白或重叠的旁白', () => {
  const cues = [{ start: 0.2, end: 2.6, text: ' 第一段。 ' }, { start: 3, end: 5.6, text: '第二段。' }];
  assert.deepEqual(validateCues(6, cues), [{ ...cues[0], text: '第一段。' }, cues[1]]);
  assert.throws(() => validateCues(6, [cues[0], { ...cues[1], start: 2 }]), /互不重叠/);
  assert.throws(() => validateCues(6, [null]), /旁白/);
  assert.notEqual(requestId('narration', cues), requestId('narration', [cues[0], { ...cues[1], text: '已改' }]));
});

test('粤语逐句从本机香港音色生成，返回可用于音画对齐的实际发声范围',{
  skip:process.platform!=='darwin'||process.env.PIXELOOP_TEST_NATIVE!=='1',
},async t=>{
  const catalog=await listNarrationVoices('yue');
  if(!catalog.defaultVoice){t.skip('本机没有粤语音色');return;}
  const root=await mkdtemp(join(tmpdir(),'pixeloop-cantonese-'));
  const renderer=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg:renderer.ffmpeg,ffprobe:renderer.ffprobe});
  const handlers=new Map();
  registerCompositionTools({backend,renderer,root,prepareNarration:async ({cues})=>({cues}),
    agents:{async root(){return {agent:{},async dispose(){}};},
      async main(){return {session:'independent-reviewer',value:{reason:'实际停顿需播放',issues:[]}};}},
    install:(name,_description,_schema,handler)=>handlers.set(name,handler)});
  try{
    const {projectId}=await backend.create({title:'香港廣東話',brief:'本機測聲'});
    const result=await handlers.get('pixeloop_narrate')({projectId,duration:5,language:'yue',separate:true,
      cues:[{start:.5,end:4.5,text:'初到香港，先搵個地方落腳。'}]});
    const [track]=result.tracks;
    assert.equal(track.voice,catalog.defaultVoice);
    assert.ok(track.audible.from>=.5&&track.audible.to<4.5&&track.audible.to-track.audible.from>1,JSON.stringify(track));
    const current=await backend.save({...result,summary:'旁白之间隔着无声段',files:[{path:'composition.json',content:JSON.stringify({
      width:320,height:180,fps:12,duration:10,audio:[{src:track.path,start:.5,duration:3.5},{src:track.path,start:6,duration:3.5}],
    })}]});
    await assert.rejects(backend.render({...current,audio:'required'}),/独立音画审查/);
    const evidence=await backend.inspect({...current,times:[1,7]});
    assert.ok(evidence.speech.findings.some(item=>item.kind==='pause'&&item.seconds>1.35));
    const quality=await handlers.get('pixeloop_quality_review')(current);
    assert.equal(quality.verdict,'needs_playback');
    assert.equal(quality.windows[0].speechKind,'pause');
    await assert.rejects(backend.render({...current,audio:'required'}),/待连续播放/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('普通话旁白把 AI 分成两个字母读，保留其他词和英文旁白', () => {
  assert.equal(spokenText('生成式 AI，和ai、ＡＩ工具。', 'zh'), '生成式 A、I，和A、I、A、I工具。');
  const names = 'NovaAI、AIGC、aid、AI2、AI_模型、cai';
  assert.equal(spokenText(names, 'zh'), names);
  assert.equal(spokenText('Generative AI', 'en'), 'Generative AI');
  assert.equal(spokenText('韵母 ai，和生成式 AI。拼音里的「ai」合起来读。', 'zh'),
    '韵母 ai，和生成式 A、I。拼音里的「ai」合起来读。');
});

test('同一句的多音字可以按短语分别指定读法，原文与时标保持不变', () => {
  const text = '银行行长沿着河岸步行，介绍 AI。';
  const pronunciations = [{ phrase: '银行行长', spoken: '银航航掌' }, { phrase: '步行', spoken: '步形' }];
  const cues = [{ start: 0, end: 4, text, pronunciations }];
  assert.equal(spokenText(text, 'zh', pronunciations), '银航航掌沿着河岸步形，介绍 A、I。');
  assert.equal(spokenText('AI 产品', 'zh', [{ phrase: 'AI', spoken: '人工智能' }]), '人工智能 产品');
  assert.deepEqual(validateCues(4, cues), [{ start: 0, end: 4, text }]);
  assert.throws(() => spokenText(text, 'zh', [{ phrase: '行', spoken: '航' }]), /唯一出现/);
  assert.throws(() => spokenText(text, 'zh', [...pronunciations, { phrase: '行长', spoken: '航掌' }]), /不能重叠/);
});

test('预解读尊重字幕原文、指定读法和绑定事实', () => {
  const text = 'Pixeloop 在重庆招行行长出席，耗时 30 秒。';
  const cues = [{ start: 0, end: 6, text, pronunciations: [{ phrase: '重庆', spoken: '崇庆' }] }];
  const { readings, cues: [prepared] } = applyNarrationReadings(cues, [
    { cue: 0, phrase: 'Pixeloop', spoken: '错误品牌读法' },
    { cue: 0, phrase: '重庆招行', spoken: '覆盖用户选择' },
    { cue: 0, phrase: '30 秒', spoken: '四十秒' },
    { cue: 0, phrase: '行', spoken: '航' },
    { cue: 0, phrase: '招行行长', spoken: '招航航掌' },
    { cue: 0, phrase: '出席', spoken: '出[[rate 500]]席' },
  ], [['30']]);
  assert.deepEqual(readings.map(item => item.phrase), ['招行行长']);
  assert.deepEqual(validateCues(6, [prepared]), [{ start: 0, end: 6, text }]);
  assert.equal(spokenText(prepared.text, 'zh', prepared.pronunciations), 'Pixel Loop 在崇庆招航航掌出席，耗时 30 秒。');
  assert.equal(spokenText('Meet PIXELOOP and PixeloopX.', 'en'), 'Meet Pixel Loop and PixeloopX.');
  assert.equal(spokenText('Pixeloop', 'zh', [{ phrase: 'Pixeloop', spoken: '用户指定' }]), '用户指定');
});

test('音画审片以实际混音采样标记长空档与削波，保留片头取证', () => {
  const pcm = Buffer.alloc(2 * 8000 * 4);
  for(let sample=0;sample<4000;sample++)pcm.writeFloatLE(.15,sample*4);
  pcm.writeFloatLE(1.1,0);
  assert.deepEqual(signalReport(pcm,2),{peak:1.1,clipped:1,gaps:[{from:.5,to:2}]});
  const times=directionTimes(null,{duration:30,fps:30});
  assert.equal(times[0],0);
  assert.equal(times.at(-1),899/30);
  assert.ok(times.length<=18);
});

test('局部复验用独立的声音与画面范围，区间末端仍受保护', () => {
  const film={duration:3,fps:4};
  const scope=repairScope(film,[{at:1.5,from:1,to:2,channel:'picture',criterion:'标题出现'}]);
  const frames=scope.probes.map(frame=>({digest:String(frame)}));
  const changed=frames.map((frame,index)=>index===6?{digest:'new'}:frame);
  const pcm=Buffer.alloc(3*48000*2*4);
  pcm.writeFloatLE(.01,(2*48000*2+1)*4);
  const result=compareRepair(scope,{frames,pcm:Buffer.alloc(0)},{frames:changed,pcm,audioDigest:'different'});
  assert.equal(result.missing.length,0);
  assert.deepEqual(result.outside,[{channel:'sound',frame:8}]);
  const captions={minFontSize:24,cues:[{start:1,end:2,text:'标题'}]};
  const before={...film,facts:{brand:'Pixeloop'},factChecks:[{key:'brand',marker:'brand',at:1.5}],captionChecks:captions};
  const after={...before,factChecks:[],captionChecks:{...captions,minFontSize:12,cues:[]}};
  assert.deepEqual(protectedReviewData(before,after,scope),[
    '原版本的字幕字号门槛被降低。','返工范围内有原字幕失去对应的验收点。','原版本的事实检查标记被移除。',
  ]);
});

test('字幕证据取每句首帧、中间帧和末帧，排除字幕结束时所在帧', () => {
  const format = { fps: 30, duration: 3 };
  const first = { start: 0.1, end: 0.6, text: '第一句' };
  const second = { start: 0.6, end: 0.85, text: '第二句' };
  const checks = { minFontSize: 36, cues: [first, second] };
  assert.deepEqual(parseCaptionChecks(checks, format).frames.map(item => item.frame), [3, 10, 17, 18, 21, 25]);
  assert.throws(() => parseCaptionChecks({ ...checks, cues: [first, { ...second, start: 0.5 }] }, format), /顺序排列/);
  assert.throws(() => parseCaptionChecks({ ...checks, cues: [{ ...first, start: 0.11, end: 0.12 }] }, format), /一个输出帧/);
});

test('字幕省略普通句末停顿标记，保留标点用途和旁白原文',()=>{
  assert.equal(formatCaption('「先找地方住。」'),'「先找地方住」');
  assert.equal(formatCaption('先安顿，再出去。'),'先安顿，再出去');
  assert.equal(formatCaption('先安顿，再出去？'),'先安顿，再出去？');
  assert.equal(formatCaption('先安顿。再出去。'),'先安顿。再出去');
  assert.equal(formatCaption('行吧。。。'),'行吧。。。');
  assert.equal(formatCaption('没有了……'),'没有了……');
  assert.equal(formatCaption('版本 2.0.'),'版本 2.0.');
  assert.equal(formatCaption('行吧。','verbatim'),'行吧。');
  const checks=parseCaptionChecks({minFontSize:18,cues:[{start:0,end:1,text:'你好。'},
    {start:1,end:2,text:'行吧。',punctuation:'verbatim'}]},{fps:30,duration:2});
  assert.deepEqual(checks.cues.map(cue=>cue.text),['你好','行吧。']);
  assert.match(deliveryText({captionChecks:checks},'srt'),/\n你好\n/);
  assert.equal(deliveryText({captionChecks:checks},'script'),'你好。\n行吧。');
  assert.equal(captionTiming([{start:0,end:.4,text:'这是很难看完的一整句'}]).length,1);
});

test('网页字幕沿用工程时码并保留尖括号和换行的字面读法',()=>{
  const cue={start:0.03333333,end:60.123,text:' A < B & C > D\n\n第二行 '};
  assert.equal(deliveryText({captionChecks:{cues:[cue]}},'vtt'),
    'WEBVTT\n\n00:00:00.033 --> 00:01:00.123\nA &lt; B &amp; C &gt; D\n第二行\n');
  assert.equal(deliveryText({},'vtt'),'');
});

test('真实字幕帧和 SRT 共用显示规则，且保留带样式的原文节点',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-caption-style-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  try{
    const current=await backend.create({title:'字幕样式',brief:'同一段原文按镜头用途使用标点'});
    const saved=await backend.save({...current,summary:'核对显示与原文',files:[
      {path:'composition.json',content:JSON.stringify({width:320,height:180,duration:2,fps:12,captionChecks:{minFontSize:18,cues:[
        {start:0,end:1,text:'行吧。'},{start:1,end:2,text:'行吧。',punctuation:'verbatim'},
      ]}})},
      {path:'index.html',content:'<!doctype html><style>body{background:#18202a;color:white}p{position:absolute;bottom:0;margin:0;font-size:24px}</style>'+
        '<p data-pixeloop-caption><strong>行吧</strong><span>。</span></p><script>window.pixeloopFrame=()=>{};</script>'},
    ]});
    const evidence=await backend.inspect({...saved,times:[.5,1.5]});
    assert.deepEqual(evidence.issues,[]);
    assert.deepEqual(evidence.samples.map(sample=>sample.text.join('')),['行吧','行吧。']);
    assert.equal(evidence.captionReview.cleaned,1);
    assert.ok(evidence.captionReview.findings.some(item=>item.kind==='safe-area'));
    const exported=await backend.render({...saved,audio:'silent',waitSeconds:20});
    assert.equal(exported.state,'completed');
    assert.equal(exported.checks.visibleCaptionChecks,6);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('自由影片取证将秒对齐到实际输出帧并拒绝越界时间', () => {
  const format={duration:3,fps:30};
  assert.deepEqual(inspectionTimes(format,[2.29,0,.04,.05]),[0,1/30,68/30]);
  assert.throws(()=>inspectionTimes(format,[3]),/片内/);
  assert.equal(inspectionTimes(format).length,10);
});

test('可编辑工程只导入会话目录内的真实资产', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-assets-'));
  const workspace = join(root, 'workspace');
  try {
    await mkdir(workspace);
    await writeFile(join(workspace, 'image.png'), 'asset');
    const outside = join(root, 'outside.png');
    await writeFile(outside, 'outside');
    await symlink(outside, join(workspace, 'linked.png'));
    assert.match(await workspaceAsset(workspace, 'image.png'), /workspace\/image\.png$/);
    await assert.rejects(workspaceAsset(workspace, '../outside.png'), /会话工作目录内/);
    await assert.rejects(workspaceAsset(workspace, 'linked.png'), /会话工作目录内/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('局部编辑只保存唯一匹配的片段，并保留并发版本的修改', async () => {
  const backend = {};
  let written;
  backend.read = async () => ({ revision: 'r1', versionId: 'v1', file: { nextOffset: null, content: '片头。通知在周六。片尾。' } });
  backend.save = async args => { written = args; };
  const args = { projectId: 'test', revision: 'r1', versionId: 'v1', summary: '修订活动日期',
    replacements: [{ path: 'index.html', before: '在周六', after: '在周日' }] };
  await patchFiles(backend,args);
  assert.equal(written.files[0].content, '片头。通知在周日。片尾。');
  written = null;
  await assert.rejects(patchFiles(backend,{ ...args, revision: 'old' }), /VERSION_CONFLICT/);
  await assert.rejects(patchFiles(backend,{ ...args, replacements: [{ path: 'index.html', before: '。', after: '！' }] }), /命中一次/);
  assert.equal(written, null);
});

test('原生工程保存版本，拒绝过期写入和越界路径', async () => {
  const root=await mkdtemp(join(tmpdir(),'pixeloop-native-'));
  const backend=new NativeComposition({root});
  try{
    const v1=await backend.create({title:'第一版',brief:'测试原生可编辑工程',session:'test',options:{duration:7}});
    const v2=await backend.save({...v1,files:[{path:'notes.txt',content:'新增注释'}],summary:'加注释'});
    assert.notEqual(v1.revision,v2.revision);
    assert.equal((await backend.read({...v2,path:'notes.txt'})).file.content,'新增注释');
    assert.equal((await backend.readSession('test')).versionId,v2.versionId);
    assert.equal(await backend.readSession('another-chat'),null);
    await assert.rejects(backend.readSession('../test'),/会话编号/);
    await assert.rejects(backend.save({...v1,files:[],summary:'过期'}),/VERSION_CONFLICT/);
    await assert.rejects(backend.save({...v2,files:[{path:'../escape.js',content:'外部文件'}],summary:'越界'}),/相对路径/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('修改工程事实会拦住仍在使用旧内容的绑定旁白', () => {
  const plan=expandNarration([{start:1,end:4,text:'学校通知的日期是{{day}}。'}],{day:'周六'});
  assert.equal(plan.cues[0].text,'学校通知的日期是周六。');
  assert.throws(() => expandNarration([{
    start:1,end:4,text:'学校通知的日期是{{day}}。',pronunciations:[{phrase:'周六',spoken:'周日'}],
  }],{day:'周六'}), /不能改写绑定事实/);
  const track={src:'voice.m4a',start:2,offset:0,duration:5};
  const asset={path:'voice.m4a',spokenFacts:plan.references};
  assert.throws(()=>verifySpokenFacts({audio:[track],facts:{day:'周日'}},[asset]),/3\.00 秒.*周六.*周日/);
  assert.doesNotThrow(()=>verifySpokenFacts({audio:[{...track,offset:4}],facts:{day:'周日'}},[asset]));
});

test('跨镜头文案检查能识别相机数量冲突并保留明确限定的特写', () => {
  const brief='展示三颗 4800 万像素融合式摄像头。';
  const samples=[
    {time:9,text:['三颗','4800 万','像素融合式摄像头']},
    {time:12,text:['放大其中一颗镜头的玻璃细节']},
    {time:15,text:['一颗镜头，','三种视野。']},
  ];
  assert.deepEqual(cameraCountConflicts(brief,samples).map(({at,claim})=>({at,claim})),[{at:15,claim:'一颗镜头'}]);
  assert.deepEqual(cameraCountConflicts('展示多种焦段。',samples),[]);
});

test('独立验收退回的版本不能发起导出', async () => {
  const root=await mkdtemp(join(tmpdir(),'pixeloop-review-block-'));
  const backend=new NativeComposition({root});
  try{
    const version=await backend.create({title:'样片',brief:'测试导出退回'});
    backend.readEvidence=async()=>({verify:{verdict:'fail',reason:'相机数量冲突'}});
    await assert.rejects(backend.render({...version,audio:'optional'}),/独立验收退回.*相机数量冲突/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('保留字幕的改片不能删掉已有的字幕验收配置', async () => {
  const root=await mkdtemp(join(tmpdir(),'pixeloop-keep-caption-checks-'));
  const backend=new NativeComposition({root});
  try{
    const version=await backend.create({title:'样片',brief:'测试字幕验收保存'});
    const timeline={width:320,height:180,fps:12,duration:1};
    const source={...timeline,captionChecks:{minFontSize:16,cues:[{start:0,end:1,text:'测试'}]}};
    const saved=await backend.save({...version,summary:'添加字幕验收',files:[{path:'composition.json',content:JSON.stringify(source)}]});
    const remove={...saved,summary:'删除字幕验收',files:[{path:'composition.json',content:JSON.stringify(timeline)}]};
    await assert.rejects(backend.save(remove),/保留验收配置/);
    assert.equal((await backend.state(saved.projectId)).versionId,saved.versionId);
    await backend.save({...remove,removeCaptions:true});
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('资料来源随版本绑定，拒绝伪造摘录并推导本镜及下一镜的叠化范围', async () => {
  const root=await mkdtemp(join(tmpdir(),'pixeloop-source-timeline-'));
  const backend=new NativeComposition({root});
  try{
    const file=join(root,'pilot.txt');
    await writeFile(file,'12 名志愿者做了同步测量。\n\n温度指的是路面温度。');
    const session='test-source-session';
    await backend.stageSource(session,'pilot.txt',file);
    const created=await backend.create({title:'清凉试点',brief:'说明试点方法与结果限制',session,options:{fps:12}});
    await backend.attachSources(session,created.projectId);
    const linked=await backend.readSession(session);
    assert.deepEqual(await backend.pendingSources(session),[]);
    const source=await backend.source({projectId:created.projectId,sourceId:linked.sources[0].id});
    const scenes=[
      {id:'method',title:'测量方法',frames:24,refs:[{source:source.id,unit:1,quote:'12 名志愿者'}]},
      {id:'limit',title:'结论范围',frames:24,refs:[{source:source.id,unit:2,quote:'路面温度'}]},
      {id:'end',title:'片尾',frames:24,transition:'cut'},
    ];
    const saved=await backend.saveScenes({...linked,scenes,domain:'education',brand:{style:'paper'}});
    const typed=await backend.readSession(session);
    assert.equal(typed.domain,'education');
    assert.equal(typed.brand.style,'paper');
    assert.equal(typed.scenes[1].refs[0].name,'pilot.txt');
    await assert.rejects(backend.saveScenes({...saved,scenes:[{...scenes[0],refs:[{source:source.id,unit:1,quote:'20 名志愿者'}]}]}),/摘录/);
    await assert.rejects(backend.save({...saved,files:[{path:'composition.json',content:'{}'}]}),/镜头时间线/);
    const edit=await backend.editScene({...saved,sceneId:'method',patch:{title:'如何测量'}});
    assert.deepEqual(edit.impact,[[0,27]]);
    const current=await backend.readSession(session);
    assert.equal(current.scenes[0].title,'如何测量');
    assert.deepEqual(current.scenes.slice(1),typed.scenes.slice(1));
    await assert.rejects(backend.editScene({...saved,sceneId:'method',patch:{title:'过期改动'}}),/VERSION_CONFLICT/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('文案核对在制作阶段完成，Agent 导出与重试不启动模型',async()=>{
  const handlers=new Map();
  const order=[];
  const version={projectId:'project',revision:'revision',versionId:'version'};
  const film={...version,requirements:'按资料讲解试点',domain:'education',scenes:[{title:'试点'}],sources:[{id:'record'}]};
  const backend={
    async read(){return film;},
    async source(){return {name:'试点资料',units:[{number:1,text:'如实讲解试点。'}]};},
    same(project,revision,versionId){assert.equal(project.revision,revision);assert.equal(project.versionId,versionId);},
    async exportLocal(){order.push('local');return {state:'completed',previewOnly:true};},
    async wholeFilmEvidence(input){
      order.push('test');
      assert.equal(input.versionId,version.versionId);
      assert.equal(input.times,undefined);
      return film.evidence={...version,run:'run',scope:'film',issues:[],samples:[]};
    },
    async recordVerify(evidence,result){
      assert.equal(evidence.run,'run');
      return film.evidence.verify={...result,evidenceRun:evidence.run};
    },
    async render(){
      if(film.evidence?.verify?.verdict!=='pass')throw new Error('尚未通过');
      order.push('export');return {state:'completed'};
    },
  };
  let verdict='fail';
  const agents={
    async root(){return {agent:{id:'reviewer'},dispose:async()=>{}};},
    async main(agent){
      order.push('verify');
      return {session:agent.id,value:{verdict,reason:'独立结论',targets:[]}};
    },
  };
  registerCompositionTools({backend,agents,install:(name,_desc,_schema,handler)=>handlers.set(name,handler)});
  const render=handlers.get('pixeloop_render_editable');
  const author={agent:{id:'author'}};
  const verify=handlers.get('pixeloop_verify_editable');
  await assert.rejects(render({...version,audio:'required'},author),/尚未通过/);
  assert.deepEqual(order,[]);
  assert.equal((await render({...version,allowPreview:true},author)).previewOnly,true);
  assert.deepEqual(order,['local']);
  assert.equal((await verify(version,author)).verdict,'fail');
  await assert.rejects(render(version,author),/尚未通过/);
  assert.deepEqual(order,['local','test','verify']);
  assert.equal(film.evidence.verify.reviewer,'reviewer');
  verdict='pass';
  film.evidence={...version,run:'repair-only',scope:'targeted',issues:[],samples:[{time:8,text:[]}]};
  assert.equal((await verify(version,author)).verdict,'pass');
  assert.equal((await render({...version,audio:'required'},author)).state,'completed');
  assert.deepEqual(order,['local','test','verify','test','verify','export']);
});

test('本机导出预览版保留前版成片、退回意见和技术校验，不触发审片',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-local-movie-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  const handlers=new Map();
  let calls=0;
  registerCompositionTools({backend,install:(name,_desc,_schema,handler)=>handlers.set(name,handler),
    agents:{root:async()=>{calls++;throw new Error('unexpected model call');}}});
  const save=input=>handlers.get('pixeloop_render_editable')({...input,allowPreview:true,audio:'silent',waitSeconds:40});
  try{
    const draft=await backend.create({title:'本机导出',brief:'展示车站名称',options:{duration:2,fps:12}});
    const first=await backend.saveScenes({...draft,scenes:[{id:'stop',title:'车站',frames:24}]});
    const previous=await save(first);
    assert.equal(previous.state,'completed',previous.error);
    assert.ok(!previous.previewOnly);
    const version=await backend.editScene({...first,sceneId:'stop',patch:{title:'车站入口'}});
    const evidence=await backend.inspect(version);
    await backend.recordArtReview({...version,run:evidence.run,verdict:'revise',scope:'frames',note:'请调整标题'});
    const before=(await backend.read(version)).evidence;
    await assert.rejects(save(first),/VERSION_CONFLICT/);
    await assert.rejects(save({...version,requireQuality:true}),/音画审片/);
    await assert.rejects(backend.render({...version,allowPreview:true}),/美感审查/);
    await assert.rejects(backend.exportLocal({...version,quality:'broken'}),/画质/);
    const file=await save(version);
    assert.equal(file.state,'completed',file.error);
    assert.equal(file.previewOnly,true);
    assert.ok(file.checks.decode);
    assert.equal(file.checks.frames,24);
    assert.notEqual(file.id,previous.id);
    assert.equal((await save(version)).id,file.id);
    const view=await backend.read(version);
    assert.deepEqual(view.evidence,before);
    assert.equal(view.previewFile.id,file.id);
    assert.deepEqual(view.deliveries.map(d=>d.id),[previous.id]);
    const [card]=await backend.list();
    assert.equal(card.previewFileId,file.id);
    assert.equal(card.previousDeliveryId,previous.id);
    assert.equal(card.deliveryId,undefined);
    assert.equal((await backend.read({...version,exportJobId:file.id})).export.path,file.path);
    assert.equal((await readFile(file.path)).toString('ascii',4,8),'ftyp');
    // A later approval of the same cut cannot promote the preview job itself.
    await backend.recordArtReview({...version,run:evidence.run,verdict:'pass',scope:'playback',note:'标题可读'});
    const delivery=await save(version);
    assert.equal(delivery.state,'completed',delivery.error);
    assert.ok(!delivery.previewOnly);
    assert.notEqual(delivery.id,file.id);
    assert.equal((await backend.read(version)).deliveries[0].id,delivery.id);
    assert.equal(calls,0);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('整片回执跨局部取证和重启复用，音画门禁先拦导出，损坏的审看片段重新渲染',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-resume-proof-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  let backend=new NativeComposition({root,ffmpeg,ffprobe});
  let calls=0;
  const install=()=>{
    const tools=new Map();
    registerCompositionTools({backend,install:(name,_description,_schema,action)=>tools.set(name,action),agents:{
      async root(){return {agent:{id:'independent'},async dispose(){}};},
      async main(){calls++;return {session:'independent',value:{verdict:'pass',reason:'整片证据相符',targets:[]}};},
    }});
    return (name,args)=>tools.get('pixeloop_'+name)(args,{agent:{id:'author'}});
  };
  try{
    const made=await backend.create({title:'版本对照',brief:'保留测试标题',options:{duration:1,fps:12}});
    let call=install();
    await assert.rejects(call('render_editable',{...made,audio:'silent',requireQuality:true}),/音画审片/);
    assert.equal(calls,0);
    const verified=await call('verify_editable',made);
    const film=await backend.wholeFilmEvidence(made);
    const approved=await backend.recordQualityReview(film,{verdict:'ready_for_playback',issues:[],reviewer:'editor'});
    const normal=await backend.inspect({...made,times:[.25]});
    const targeted=await backend.inspect({...made,times:[.5],scale:2});
    assert.notEqual(normal.run,targeted.run);
    assert.equal(targeted.scope,'targeted');
    assert.equal(targeted.scale,2);
    assert.deepEqual(targeted.verify,verified);
    assert.deepEqual(targeted.qualityReview,approved);
    await backend.close();
    backend=new NativeComposition({root,ffmpeg,ffprobe});
    call=install();
    assert.deepEqual(await call('verify_editable',made),verified);
    assert.equal(calls,1);
    assert.equal((await backend.read(made)).evidence.run,targeted.run);
    const restored=await backend.exportPreflight({...made,audio:'silent',requireQuality:true},undefined,true);
    assert.equal(restored.filmEvidence.run,verified.evidenceRun);
    assert.deepEqual(restored.filmEvidence.qualityReview,approved);
    assert.deepEqual(restored.filmEvidence.verify,verified);
    assert.equal(restored.filmEvidence.scale,1);
    const request={...made,from:0,to:.25};
    const [first,parallel]=await Promise.all([backend.reviewClip(request),backend.reviewClip(request)]);
    assert.equal(first.checks.frames,3);
    assert.deepEqual(parallel,first);
    const saved=await stat(first.path);
    assert.deepEqual(await backend.reviewClip(request),first);
    assert.equal((await stat(first.path)).mtimeMs,saved.mtimeMs);
    await writeFile(first.path,Buffer.alloc(saved.size));
    assert.deepEqual(await backend.reviewClip(request),first);
    assert.ok((await readFile(first.path)).some(byte=>byte!==0));
    const refreshed=await backend.inspect({...made,refresh:true});
    assert.notEqual(refreshed.run,verified.evidenceRun);
    assert.equal(refreshed.verify,undefined);
    assert.equal(refreshed.qualityReview,undefined);
    const changed=await backend.updateRequirements({...made,feedback:'也核对背景标记'});
    assert.notEqual((await call('verify_editable',changed)).evidenceRun,verified.evidenceRun);
    assert.equal(calls,2);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('接续主体是局部修订的保持项，美感审查只在跨版本连续复核通过后提炼经验',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-craft-'));
  const backend=new NativeComposition({root});
  try{
    const created=await backend.create({title:'对照图解',brief:'保留同一条路线以及声音',options:{fps:12}});
    const route={id:'trail',kind:'route',label:'树荫步道',color:'#88ecc3',x:.72,y:.42,size:.4};
    const scenes=[
      {id:'setup',title:'两条路',frames:36,objects:[route]},
      {id:'result',title:'对照结果',frames:36,transition:'match',carry:[route.id],objects:[{...route,y:.54,straight:1}]},
    ];
    const first=await backend.saveScenes({...created,scenes});
    const bounded=await backend.editScene({...first,sceneId:'setup',patch:{title:'两条等长路线'}});
    assert.deepEqual(bounded.impact,[[0,45]]);
    await assert.rejects(backend.editScene({...bounded,sceneId:'result',patch:{transition:'cut'}}),/已约定接续主体/);
    async function evidence(version){
      const dir=backend.evidenceDir(version.projectId,version.versionId);
      await mkdir(dir,{recursive:true});
      await writeFile(join(dir,'latest.json'),JSON.stringify({...version,run:'sample',duration:6,issues:[]}));
      return {...version,run:'sample'};
    }
    await backend.recordArtReview({...await evidence(bounded),verdict:'revise',scope:'frames',at:3,note:'标题和主体争抢焦点'});
    await assert.rejects(backend.render({...bounded,audio:'optional'}),/美感审查要求返工/);
    const repaired=await backend.editScene({...bounded,sceneId:'result',patch:{title:'读数对照'}});
    const review=await evidence(repaired);
    await backend.recordArtReview({...review,verdict:'pass',scope:'frames',note:'标题和主体分开'});
    assert.equal((await backend.read(repaired)).artExperience,undefined);
    await backend.recordArtReview({...review,verdict:'pass',scope:'playback',note:'标题和主体分开，结果揭示有读字时间'});
    assert.equal((await backend.read(repaired)).artExperience.from,bounded.versionId);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('声音分轨沿用整数帧，修订只更新受影响的声轨，并能量测混音余量', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-stems-'));
  const renderer=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg:renderer.ffmpeg,ffprobe:renderer.ffprobe});
  const handlers=new Map();
  registerCompositionTools({backend,root,renderer,install:(name,_desc,_schema,handler)=>handlers.set(name,handler)});
  try{
    const {projectId}=await backend.create({title:'分轨验证',brief:'雨声、鼓点和门锁'});
    const plan={projectId,duration:2,fps:30,seed:37,events:[
      {kind:'rain',frame:0,lengthFrames:60,level:.5},
      {kind:'kick',frame:3,lengthFrames:12,level:.9},
      {kind:'door',frame:22,lengthFrames:13,pan:.5},
    ]};
    const synthesize=handlers.get('pixeloop_synthesize_stems');
    const first=await synthesize(plan);
    assert.equal(first.rate,48000);
    assert.equal(first.samples,96_000);
    assert.equal(first.tracks.length,3);
    const score=JSON.parse((await backend.read({projectId,path:first.scorePath})).file.content);
    assert.equal(score.events[2].frame,22);
    assert.deepEqual(score.tracks.map(track=>track.src),first.tracks.map(track=>track.path));
    const repeated=await synthesize(plan);
    assert.equal(repeated.versionId,first.versionId);
    const moved=await synthesize({...plan,events:plan.events.map(event=>event.kind==='door'?{...event,frame:25}:event)});
    const paths=Object.fromEntries(first.tracks.map(track=>[track.role,track.path]));
    const changed=Object.fromEntries(moved.tracks.map(track=>[track.role,track.path]));
    assert.equal(changed.ambience,paths.ambience);
    assert.equal(changed.music,paths.music);
    assert.notEqual(changed.foley,paths.foley);
    await assert.rejects(synthesize({...plan,events:[{kind:'kick',frame:59,lengthFrames:2}]}),/lengthFrames.*最多 1 帧/);
    const synchronized=await backend.save({...moved,summary:'音画使用同一事件',files:[
      {path:'composition.json',content:JSON.stringify({width:320,height:180,fps:30,duration:2,soundScore:moved.scorePath,
        audio:[{src:changed.foley,start:.2,offset:.1,duration:1.5}]})},
    ]});
    const eventTimeline=await readTimeline(backend.version(projectId,synchronized.versionId));
    assert.deepEqual(eventTimeline.audioEvents.map(({kind,frame})=>[kind,frame]),[['door',28]]);
    const tracks=Array.from({length:3},()=>({src:changed.music,gain:2}));
    const timeline=audio=>JSON.stringify({width:320,height:180,fps:30,duration:2,audio});
    const mix=await backend.save({...synchronized,summary:'对齐音轨',files:[{path:'composition.json',content:timeline(tracks)}]});
    const testMix=handlers.get('pixeloop_test_mix');
    const loud=await testMix(mix);
    assert.ok(loud.master.truePeakDbtp>0,JSON.stringify(loud));
    assert.ok(loud.master.gainMultiplier<1);
    const adjusted=tracks.map(track=>({...track,gain:track.gain*loud.master.gainMultiplier}));
    const fitted=await backend.save({...mix,summary:'等比例降增益',files:[{path:'composition.json',content:timeline(adjusted)}]});
    assert.ok((await testMix(fitted)).master.truePeakDbtp<=-.9);
    await assert.rejects(testMix(mix),/VERSION_CONFLICT/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('原生 Chromium 取证和 MP4 编码使用同一版工程，导出后校验帧数', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-native-export-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  try{
    const created=await backend.create({title:'验收样片',brief:'将同一版工程取证并导出'});
    const score=await composeSound({root,duration:1,bed:'warm',events:[{time:.5,kind:'accent'}]});
    const asset=await backend.importMedia(created.projectId,score.id,score.path,'测试声轨.wav');
    const current=await backend.save({...asset,summary:'测试取证与导出',files:[
      {path:'composition.json',content:JSON.stringify({width:320,height:180,duration:1,fps:12,
        audio:[{src:asset.path,gain:.8},{src:asset.path,start:.25,gain:.2}],
        facts:{title:'Pixeloop'},factChecks:[{key:'title',marker:'title',at:.5}]})},
      {path:'index.html',content:'<!doctype html><style>body{background:#14202d;color:white}</style>'+
        '<svg width="24" height="24" style="position:absolute"><g style="display:none">'+
        '<text data-pixeloop-fact="title" x="1" y="14">隐藏的下一镜</text></g></svg>'+
        '<div data-pixeloop-fact="title">Pixeloop</div><canvas width="320" height="180"></canvas><script>'+
        'window.pixeloopFrame=t=>{if(t>=.5) document.body.style.background="#f00000";const brush=document.querySelector("canvas").getContext("2d");brush.clearRect(0,0,320,180);brush.fillRect(t*20-10,18,20,12);};'+
        'window.pixeloopSubjectBounds=t=>({ball:[20*t-10,18,20,12],outside:[400,10,10,10]});</script>'},
    ]});
    const evidence=await backend.inspect({...current,times:[.5]});
    assert.deepEqual(evidence.samples[0].text,['Pixeloop']);
    assert.match(evidence.samples[0].image,/\.jpg$/u);
    assert.equal((await backend.inspect({...current,times:[.5]})).run,evidence.run);
    const probes=[{subject:'ball',at:.25,check:'beat'},{subject:'outside',at:.25,check:'beat'}];
    const tracked=await backend.inspect({...current,times:[.5],probes});
    assert.notEqual(tracked.run,evidence.run);
    assert.deepEqual(tracked.subjects.map(item=>item.inFrame),[[.75],[]]);
    assert.equal((await backend.inspect({...current,times:[.5],probes})).run,tracked.run);
    assert.notEqual((await backend.inspect({...current,times:[.5],probes,refresh:true})).run,tracked.run);
    const latest=await backend.readEvidence(current.projectId,current.versionId);
    await assert.rejects(backend.render({...current,audio:'optional',requireQuality:true}),/完成当前版本的音画审片/);
    await backend.recordQualityReview(latest,{verdict:'revise',reason:'开场需要调整'});
    await assert.rejects(backend.render({...current,audio:'optional'}),/开场需要调整/);
    await backend.recordQualityReview(latest,{verdict:'ready_for_playback',reason:'可播放审看'});
    await assert.rejects(backend.render({...current,audio:'optional',requireQuality:true}),/独立事实验收/);
    await backend.recordVerify(latest,{verdict:'needs_evidence',reason:'事实证据不足',reviewer:'independent'});
    await assert.rejects(backend.render({...current,audio:'optional',requireQuality:true}),/独立事实验收/);
    await backend.recordVerify(latest,{verdict:'pass',reason:'原始标题与采样相符',reviewer:'independent'});
    await assert.rejects(backend.render({...current,audio:'optional',requireQuality:true}),/独立事实验收/);
    const whole=await backend.wholeFilmEvidence(current);
    await backend.recordVerify(whole,{verdict:'pass',reason:'整片信息相符',reviewer:'independent'});
    await assert.rejects(backend.render({...current,audio:'optional',requireQuality:true}),/当前版本的音画审片/);
    await backend.recordQualityReview(whole,{verdict:'ready_for_playback',reason:'已复核完整版本'});
    const exported=await backend.render({...current,audio:'optional',requireQuality:true,waitSeconds:20});
    assert.equal(exported.state,'completed',JSON.stringify(exported));
    assert.equal(exported.checks.frames,12);
    assert.deepEqual(exported.progress,{frames:12,total:12});
    assert.equal(exported.checks.audio,true);
    assert.equal(exported.checks.audioChannels,2);
    const first=execFileSync(ffmpeg,['-v','error','-i',exported.path,'-vf','scale=1:1',
      '-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
    assert.ok(first[0]<first[2],`验收帧改变了成片的开场背景：${[...first]}`);
    const duplicate=await backend.save({...current,summary:'模拟跨镜头 ID 冲突',files:[
      {path:'index.html',content:'<!doctype html><div id="hero" data-pixeloop-fact="title">Pixeloop</div>'+
        '<div id="hero"></div><script>window.pixeloopFrame=()=>{};</script>'},
    ]});
    assert.match((await backend.inspect({...duplicate,times:[.5]})).issues[0].reason,/ID「hero」重复/);
    const rejected=await backend.render({...duplicate,audio:'optional',waitSeconds:20});
    assert.equal(rejected.state,'failed');
    assert.match(rejected.error,/ID「hero」重复/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('命名事件同时移动拟音、导入片段和字幕，并留下同一时间范围的改前改后片段', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-av-'));
  const renderer=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg:renderer.ffmpeg,ffprobe:renderer.ffprobe,python:renderer.python});
  const handlers=new Map();
  registerCompositionTools({backend,root,renderer,install:(name,_desc,_schema,handler)=>handlers.set(name,handler)});
  try{
    const {projectId}=await backend.create({title:'声画一起动',brief:'开门与拟音同帧'});
    const {scorePath,tracks,...created}=await handlers.get('pixeloop_synthesize_stems')({projectId,duration:6,fps:30,
      cues:[{id:'door',frame:15,lengthFrames:10}],
      events:[{cue:'door',offsetFrames:1,kind:'door',lengthFrames:10,material:'wood',speed:1.4,distance:.4,space:'room'},
        {kind:'door',frame:128,lengthFrames:20,material:'stone',level:.9}],
      patterns:[{frame:0,tempo:120,division:1,steps:1,repeats:12,notes:[{kind:'kick',step:0,lengthSteps:1}]}],
    });
    const music=tracks.find(track=>track.role==='music').path;
    const door=tracks.find(track=>track.role==='foley').path;
    const audioTiming=await backend.audioAnchors({projectId,path:music});
    assert.ok(audioTiming.onsets.length>=9,JSON.stringify(audioTiming));
    assert.ok(Math.abs(audioTiming.tempo-120)<2,JSON.stringify(audioTiming));
    const score=JSON.parse((await backend.read({projectId,path:scorePath})).file.content);
    assert.deepEqual(score.events.filter(event=>event.kind==='kick').map(event=>event.frame),Array.from({length:12},(_,index)=>15*index));
    const before=await backend.save({...created,summary:'开门对齐',files:[
      {path:'index.html',content:`<!doctype html><body style="background:#132030;color:white;font-size:30px">
        <div data-pixeloop-caption></div><script>window.pixeloopFrame=(t)=>{
          const door=window.pixeloopCues.door;
          document.body.style.background=t>=door.time&&t<door.time+door.lengthFrames/30?'#654438':'#132030';
          document.querySelector('div').textContent=window.pixeloopCaptions?.find(c=>t>=c.start&&t<c.end)?.text??'';
        };</script>`},
      {path:'composition.json',content:JSON.stringify({width:320,height:180,fps:30,duration:6,soundScore:scorePath,
        audio:[{src:door},{src:music,gain:.12},{src:music,duration:.2,cue:'door',offsetFrames:3,gain:.2}],
        captionChecks:{minFontSize:18,cues:[{text:'开门',cue:'door',offsetFrames:4,lengthFrames:9}]} })},
    ]});
    const after=await backend.moveAVCue({...before,cueId:'door',frame:35});
    assert.deepEqual(after.avChange.windows,[{from:14/30,to:29/30},{from:34/30,to:49/30}]);
    const timeline=await readTimeline(backend.version(projectId,after.versionId));
    assert.equal(timeline.audioEvents.find(event=>event.cue==='door').frame,36);
    assert.equal(timeline.audio[1].src,music);
    assert.equal(timeline.audio[2].start,38/30);
    assert.equal(timeline.captionChecks.cues[0].start,39/30);
    assert.notEqual(timeline.audio[0].src,door);
    const oldPcm=await readFile(join(backend.version(projectId,before.versionId),door));
    const newPcm=await readFile(join(backend.version(projectId,after.versionId),timeline.audio[0].src));
    const unchangedStart=44+49*(48_000/30)*4;
    assert.ok(oldPcm.subarray(unchangedStart).equals(newPcm.subarray(unchangedStart)));
    const next=await backend.read(after);
    assert.equal(next.av.change.fromVersionId,before.versionId);
    assert.equal(next.av.cues[0].frame,35);
    await assert.rejects(backend.moveAVCue({...after,cueId:'door',frame:177}),/片内/);
    assert.equal((await backend.read(after)).versionId,after.versionId);
    const pair=await backend.reviewAVChange({...after,window:0});
    assert.equal(pair.before.versionId,before.versionId);
    assert.equal(pair.after.versionId,after.versionId);
    assert.equal(pair.before.filename,pair.after.filename);
    const aligned=await backend.reviewAction({...after,cueId:'door'});
    assert.deepEqual(aligned.sourceFrames,[15,35]);
    assert.equal(aligned.anchor,15);
    assert.equal(aligned.before.checks.frames,aligned.after.checks.frames);
    const sample=(path,frame)=>execFileSync(renderer.ffmpeg,['-v','error','-i',path,'-vf',
      'select=eq(n\\,'+frame+'),crop=2:2:0:0','-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
    for(const frame of [aligned.anchor-1,aligned.anchor]){
      const a=sample(aligned.before.path,frame),b=sample(aligned.after.path,frame);
      assert.equal(a.length,12);assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=3));
    }
    assert.notDeepEqual(sample(aligned.before.path,14),sample(aligned.before.path,15));
    for(const file of aligned.paired){
      const path=backend.reviewClipPath(projectId,after.versionId,file);
      const info=JSON.parse(execFileSync(renderer.ffprobe,['-v','error','-show_streams','-of','json',path]));
      const video=info.streams.find(stream=>stream.codec_type==='video');
      assert.deepEqual([video.width,video.height,Number(video.nb_frames)],[640,180,aligned.frames]);
      assert.ok(info.streams.some(stream=>stream.codec_type==='audio'));
    }
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('旁白优先只衰减配乐，截取声画复验区间保留全片的包络',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-duck-'));
  try{
    const {ffmpeg}=new Renderer(root);
    execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','sine=f=330:d=3','-ar','48000',join(root,'tone.wav')]);
    const raw={fps:24,width:320,height:180,duration:3,audio:[
      {src:'tone.wav',role:'music',gain:.6},{src:'tone.wav',role:'foley',gain:.2},
      {src:'tone.wav',role:'narration',start:1,duration:1}]};
    await writeFile(join(root,'composition.json'),JSON.stringify(raw));
    const {audio}=await readTimeline(root);
    assert.deepEqual(audio[0].duck.windows,[[1,2]]);
    assert.equal(audio[1].duck,undefined);assert.equal(audio[2].duck,undefined);
    const sample=(tracks,duration)=>mixPcm({root,tracks,duration,ffmpeg});
    const processed=await sample([audio[0]],3);
    const original=await sample([{...audio[0],duck:null}],3);
    const rms=(buf,from,to)=>{
      let energy=0;
      for(let i=from*8000;i<to*8000;i++)energy+=buf.readFloatLE(i*4)**2;
      return Math.sqrt(energy/(8000*(to-from)));
    };
    assert.ok(Math.abs(rms(processed,1.2,1.8)/rms(original,1.2,1.8)-.32)<.01);
    assert.ok(Math.abs(rms(processed,2.5,3)/rms(original,2.5,3)-1)<.001);
    const clipped=await sample(sliceAudio([audio[0]],1.25,2.75),1.5);
    assert.ok(Math.abs(rms(clipped,.25,.5)-rms(processed,1.5,1.75))<.0001);
    raw.narrationPriority=false;
    await writeFile(join(root,'composition.json'),JSON.stringify(raw));
    assert.equal((await readTimeline(root)).audio[0].duck,undefined);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('品牌色覆盖跨镜头的风格底色和文字，局部修订沿用，同色文字被拒绝',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-brand-'));
  const backend=new NativeComposition({root});
  const palette={surface:'#133951',text:'#f7f7f2',accent:'#e9b471'};
  try{
    const created=await backend.create({brief:'品牌色跨镜头检查',title:'品牌检查',options:{fps:12,brandPalette:palette}});
    const initial=await backend.saveScenes({...created,brand:{style:'paper'},scenes:[
      {id:'opening',layout:'title',title:'起点',frames:24},
      {id:'result',layout:'compare',title:'对照',lines:['之前','之后'],frames:24}]});
    const edited=await backend.editScene({...initial,sceneId:'result',patch:{title:'结果'}});
    const report=await backend.inspect({...edited,times:[1,3]});
    assert.deepEqual(report.brandReview.checks.map(c=>c.actual),[palette,palette]);
    assert.ok(report.brandReview.checks.every(c=>c.matched));
    assert.throws(()=>backend.setPalette({...edited,palette:{...palette,text:palette.surface}}),/对比度/);
    const reset=await backend.setPalette({...edited,palette:null});
    assert.equal((await backend.read(reset)).palette,null);
    await assert.rejects(backend.setPalette({...edited,palette}),/VERSION_CONFLICT/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('动作原型自测和独立审查分开，关键接缝缺失或待播放时禁止导出', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-direction-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  const handlers=new Map();
  registerCompositionTools({backend,install:(name,_desc,_schema,handler)=>handlers.set(name,handler),agents:{
    async root(){return {agent:{},async dispose(){}};},
    async main(_agent,prompt){
      if(prompt.includes('独立分镜审查员')){
        assert.match(prompt,/停稳阅读/);
        const issues=prompt.includes('换成一个新的节点')?[{shotId:'end',briefQuote:'同一个节点',
          planQuote:'换成一个新的节点',reason:'与承接同一节点的简报冲突'}]:[];
        return {session:'planner',value:{reason:'核对计划',issues}};
      }
      if(prompt.includes('独立影片导演')){
        assert.doesNotMatch(prompt,/停稳阅读/);
        return {session:'director',value:{reason:'主体随动作移动',
          prototypeIssues:[{at:3,action:'revise',reason:'原型范围外的镜头尚未制作'}]}};
      }
      if(prompt.startsWith('只验收这份版本'))return {session:'facts',value:{verdict:'pass',reason:'信息一致',targets:[]}};
      assert.match(prompt,/"shotChecks":\[/);
      return {session:'editor',value:{reason:'需要看接缝',issues:[{at:1,from:.45,to:1.3,dimension:'transition',
        action:'watch',critical:true,observation:'动作承接需要连续审看',revision:'核对切换前后视线方向'},
        {at:3.5,from:3,to:3.9,dimension:'ending',action:'watch',critical:true,observation:'片尾需要连续审看',revision:'核对片尾呈现'}]}};
    },
  }});
  const call=(tool,args)=>handlers.get('pixeloop_'+tool)(args);
  try{
    const {projectId,revision,versionId}=await backend.create({title:'衔接实测',brief:'用同一个节点带观众进入下一镜'});
    const first={projectId,revision,versionId};
    const goals=[{id:'carry',intent:'看出同一个节点进入结果区'}];
    const shots=[{id:'start',title:'节点进入',frames:12,goalIds:['carry'],action:'节点往右动',outcome:'节点到达边界',
      handoff:'下一镜看到同一个节点',check:{frame:6,expect:'节点已开始移动'}},
    {id:'end',title:'显示结果',frames:36,goalIds:['carry'],action:'节点延续',outcome:'节点停稳阅读',
      handoff:'停留后结束',check:{frame:24,throughFrame:35,expect:'节点进入结果区',question:'片尾能听到什么？',listen:true}}];
    const outline=await backend.planShots({...first,duration:4,fps:12,goals,shots});
    assert.equal((await call('verify_shot_plan',first)).verdict,'proceed');
    await call('plan_direction',{...first,duration:4,from:0,to:1,goal:'节点引出结果',
      beats:[{at:.3,subject:'node',intent:'节点进入'}],cuts:[{at:1,kind:'carry',subject:'node',intent:'同一节点进入第二镜'}]});
    const source=hide=>`<!doctype html><div data-pixeloop-subject="node" style="width:40px;height:30px;position:absolute;top:165px">节点</div>
      <script>window.pixeloopFrame=time=>{const node=document.querySelector('div');
      node.style.left=(time*45)+'px';node.hidden=${hide}&&time>=1;}</script>`;
    const current=await backend.save({...first,summary:'动作原型',files:[
      {path:'composition.json',content:JSON.stringify({width:320,height:180,duration:4,fps:12,audio:[]})},
      {path:'index.html',content:source(true)},
    ]});
    await assert.rejects(call('verify_prototype',current),/先完成当前动作原型的自测/);
    const prototype=await call('test_prototype',current);
    assert.equal(prototype.verdict,'tested');
    assert.deepEqual(prototype.candidate.subjects[0].inFrame,[.5]);
    assert.equal(prototype.candidate.shotChecks[0].sampled,true);
    assert.equal(prototype.candidate.shotChecks[1].sampled,false);
    await backend.inspect({...current,times:[.75]});
    assert.equal((await call('verify_prototype',current)).reviewer,'director');
    assert.equal((await backend.planShots({...current,working:['start']})).id,outline.id);
    assert.equal((await backend.read(current)).direction.prototype.verdict,'proceed');
    const broken=await call('quality_review',current);
    assert.equal(broken.verdict,'revise');
    assert.equal(broken.issues[0].dimension,'transition');
    await assert.rejects(backend.render({...current,audio:'silent'}),/审片要求返工/);
    const fixed=await backend.save({...current,summary:'恢复镜后节点',files:[{path:'index.html',content:source(false)}]});
    const waiting=await call('quality_review',fixed);
    assert.equal(waiting.verdict,'needs_playback');
    assert.equal(waiting.shotPlanId,outline.id);
    assert.equal(waiting.reviewer,'editor');
    assert.equal(waiting.audience[0].verdict,'playback');
    assert.equal(waiting.windows[2].viewerMode,'sound');
    const updated=await backend.inspect({...fixed,times:[1]});
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/待连续播放/);
    await backend.recordArtReview({...fixed,run:updated.run,scope:'frames',verdict:'pass',note:'单帧主体存在'});
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/待连续播放/);
    const preview=await backend.preview({...fixed,from:waiting.windows[0].from,to:waiting.windows[0].to});
    assert.equal(new URL(preview.editorUrl).searchParams.get('in'),'0.45');
    const clip=await call('render_review_clip',{...fixed,from:.5,to:1.5});
    assert.equal(clip.checks.frames,12);
    assert.equal(clip.checks.from,.5);
    assert.equal(clip.checks.decode,true);
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/待连续播放/);
    await backend.recordArtReview({...fixed,run:updated.run,scope:'playback',verdict:'pass',note:'本测试模拟连续审看片段通过'});
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/待连续播放/);
    const playback={...fixed,run:waiting.evidenceRun,window:0,verdict:'pass',note:'已核对本段动作接续'};
    await assert.rejects(backend.recordQualityPlayback(playback),/播放当前待审片段/);
    async function watchWindow(window,note){
      const {from,to}=waiting.windows[window];
      const clip=await backend.openQualityPlayback({...fixed,run:waiting.evidenceRun,window,from,to});
      const duration=clip.checks.frames/clip.checks.fps;
      const proof={token:clip.playbackToken,ended:true,position:duration,duration,ranges:[[0,duration]],
        viewerMode:waiting.windows[window].viewerMode,...(clip.normalSpeed&&{normalSpeed:true})};
      await new Promise(resolve=>setTimeout(resolve,Math.ceil(duration*1000/(clip.normalSpeed?1:16))));
      return backend.recordQualityPlayback({...playback,window,note,playback:proof});
    }
    await call('render_review_clip',{...fixed,from:waiting.windows[0].from,to:waiting.windows[0].to});
    await assert.rejects(backend.recordQualityPlayback(playback),/播放当前待审片段/);
    await watchWindow(0,'已核对本段动作接续');
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/待连续播放/);
    await watchWindow(1,'已核对片尾画面');
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/待连续播放/);
    await watchWindow(2,'已复听，片尾无声');
    assert.equal(waiting.windows[3].focusHandoff,true);
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/待连续播放/);
    await watchWindow(3,'切前向右移动的节点是下一镜中同一视觉主体');
    assert.equal(waiting.verify,'pass');
    assert.equal((await backend.read(fixed)).evidence.verify.evidenceRun,waiting.evidenceRun);
    await backend.recordVerify(updated,{verdict:'pass',reason:'画面与简报相符',reviewer:'fact-reviewer'});
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/独立事实验收/);
    const whole=await backend.wholeFilmEvidence(fixed);
    assert.equal(whole.run,waiting.evidenceRun);
    await backend.recordVerify(whole,{verdict:'pass',reason:'整片画面与简报相符',reviewer:'fact-reviewer'});
    const detail=await backend.inspect({...fixed,times:[1.5],scale:2});
    assert.equal(detail.playbackReviews.length,4);
    assert.equal((await call('quality_review',fixed)).verdict,'ready_for_playback');
    assert.equal((await backend.wholeFilmEvidence(fixed)).playbackReviews.length,4);
    const exported=await backend.render({...fixed,audio:'silent',waitSeconds:20});
    assert.equal(exported.state,'completed',JSON.stringify(exported));
    await backend.planShots({...fixed,shots:[shots[0],{...shots[1],action:'换成一个新的节点'}]});
    assert.equal((await backend.read(fixed)).direction.prototype,undefined);
    await assert.rejects(backend.render({...fixed,audio:'silent'}),/目标分镜与简报/);
    await assert.rejects(call('test_prototype',fixed),/目标分镜与简报/);
    const conflicting=await call('verify_shot_plan',fixed);
    assert.equal(conflicting.verdict,'revise');
    assert.equal(conflicting.issues[0].shotId,'end');
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('试拍保存复用实际渲染证据，相同证据不重复独立审查，改拍后重审并采用获选版本',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-prototype-choice-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  const tools=new Map();
  let preferredVersion;
  let reviews=0;
  registerCompositionTools({backend,install:(name,_desc,_schema,handler,options)=>tools.set(name,{handler,options}),
    attachEvidence:async path=>({evidenceImage:path}),agents:{
      async root(){return {agent:{id:'independent'},async dispose(){}};},
      async main(_agent,prompt,_schema,_signal,pictures){
        assert.match(prompt,/匿名试拍/);
        assert.doesNotMatch(prompt,/作者的私有评价/);
        assert.equal(pictures.length,2);
        reviews++;
        const winner='AB'[pictures.findIndex(path=>path.includes(preferredVersion))];
        return {session:'independent',value:{verdict:reviews===1?'revise':'select',winner:reviews===1?null:winner,reason:'关键接触和后果',
          assessments:['A','B'].flatMap(candidate=>[.5,1].map(at=>({candidate,at,observation:'实际试拍画面'})))}};
      },
    }});
  const call=(name,args)=>tools.get('pixeloop_'+name).handler(args,{agent:{id:'author',session:{header:{cwd:root}}}});
  const files=(color,label)=>[{path:'composition.json',content:JSON.stringify({width:320,height:180,duration:2,fps:8,audio:[]})},
    {path:'index.html',content:`<!doctype html><body style="background:${color};color:white"><div>${label}</div>
      <span data-pixeloop-subject="hand" style="position:absolute;background:white;left:100px;top:70px;width:24px;height:24px"></span>
      <span data-pixeloop-subject="key" style="position:absolute;background:gold;left:${label==='提早松手'?235:125}px;top:73px;width:16px;height:16px"></span>
      <script>window.pixeloopFrame=t=>document.querySelector('div').style.marginLeft=t*100+'px';</script>`}];
  try{
    const first=await backend.create({title:'替代试拍',brief:'让观众看出动作的原因和结果'});
    const alternatives=[{id:'near',title:'近景',approach:'作者的私有评价是近景最好'},
      {id:'wide',title:'全景',approach:'在同框里揭示两种结果'}];
    const direction={...first,from:0,to:1.5,duration:2,goal:'看出动作如何引出结果',beats:[{at:.5,intent:'动作中段'}],cuts:[],
      contacts:[{at:.5,first:'hand',second:'key',relation:'near',distance:.025}]};
    await assert.rejects(call('plan_direction',{...direction,alternatives:alternatives.slice(0,1)}),/两到三种/);
    await call('plan_direction',{...direction,alternatives});
    const a=await backend.save({...first,files:files('#243085','近景原型'),summary:'第一种拍法'});
    preferredVersion=a.versionId;
    await call('test_prototype',{...a,candidateId:'near'});
    await assert.rejects(call('select_prototype',a),/每种拍法/);
    await call('test_prototype',{...a,candidateId:'wide'});
    await assert.rejects(call('select_prototype',a),/实际画面相同/);
    await assert.rejects(call('verify_prototype',a),/独立比较/);
    await assert.rejects(backend.render({...a,audio:'silent'}),/原型的自测与独立验收/);
    const saveWide=async(previous,color,label,candidateId='wide')=>{
      const source='wide.html';
      await writeFile(join(root,source),files(color,label)[1].content);
      return call('save_workspace',{projectId:previous.projectId,revision:previous.revision,versionId:previous.versionId,
        files:[{source,path:'index.html'}],summary:label,candidateId});
    };
    await assert.rejects(saveWide(a,'#3d3217','全景原型','missing'),/候选编号/);
    assert.equal((await backend.state(a.projectId)).versionId,a.versionId);
    const missed=await saveWide(a,'#3d3217','提早松手');
    assert.equal(missed.prototype.verdict,'self_test_failed');
    assert.match(missed.prototype.issues[0].reason,/间距/);
    await assert.rejects(call('select_prototype',missed),/通过自测/);
    const b=await saveWide(missed,'#3d3217','全景原型');
    assert.deepEqual(b.changedFiles,['index.html']);
    assert.equal(b.prototype.verdict,'tested');
    assert.equal(tools.get('pixeloop_save_workspace').options.visual,true);
    assert.equal(b.evidenceImage,b.contactSheet.imagePath);
    const separate=await call('test_prototype',{...b,candidateId:'wide'});
    assert.equal(separate.evidenceRun,b.prototype.evidenceRun);
    const recorded=await backend.readEvidenceRun(b.projectId,b.versionId,separate.evidenceRun);
    const contactFrames=recorded.subjects.filter(item=>item.check==='contact').map(item=>item.sampledAt);
    assert.deepEqual(b.contactSheet.frames,(await backend.reviewSheet(recorded,undefined,contactFrames)).frames);
    const full=await call('read_editable',{projectId:b.projectId});
    const progress=await call('read_editable',{projectId:b.projectId,view:'progress'});
    assert.deepEqual(progress.production,full.production);
    assert.equal(progress.versionId,b.versionId);
    assert.equal(progress.prototype.alternatives[1].verdict,'tested');
    assert.equal(progress.resumeAt,'prototype_select');
    assert.ok(Buffer.byteLength(JSON.stringify(progress))*2<Buffer.byteLength(JSON.stringify(full)));
    assert.match((await call('read_editable',{projectId:b.projectId,path:'index.html',view:'progress'})).file.content,/全景原型/);
    const firstReview=await call('select_prototype',b);
    assert.equal(firstReview.verdict,'revise');
    assert.deepEqual(await call('select_prototype',b),{...firstReview,reusedReview:true});
    assert.equal(reviews,1);
    const changed=await saveWide(b,'#185c11','重拍全景原型');
    const chosen=await call('select_prototype',changed);
    assert.equal(reviews,2);
    assert.equal(chosen.selection.winner,'near');
    assert.equal(chosen.selection.assessments.length,4);
    assert.notEqual(chosen.versionId,a.versionId);
    assert.notEqual(chosen.versionId,changed.versionId);
    assert.match((await backend.read({...chosen,path:'index.html'})).file.content,/近景原型/);
    assert.match(await readFile(join(backend.version(b.projectId,b.versionId),'index.html'),'utf8'),/全景原型/);
    assert.equal((await backend.read(chosen)).direction.prototype.reviewer,'independent');
    assert.equal((await call('select_prototype',chosen)).selection.winner,'near');
    assert.equal(reviews,2);
    const transport=createHttp(null,null,null,0,null,null,backend);
    try{
      const endpoint=await transport.ready;
      const url=endpoint+'/api/compositions/'+chosen.projectId+'/review-clip';
      const result=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-Pixeloop-Token':transport.token},
        body:JSON.stringify({revision:chosen.revision,versionId:chosen.versionId,candidateId:'wide',from:.5,to:1})});
      assert.equal(result.status,200);
      const clip=await result.json();
      assert.match(clip.mediaPath,new RegExp(changed.versionId));
      const stream=await fetch(endpoint+clip.mediaPath,{headers:{Range:'bytes=0-31'}});
      assert.equal(stream.status,206);
      assert.equal((await stream.arrayBuffer()).byteLength,32);
    }finally{transport.server.closeAllConnections();await new Promise(resolve=>transport.server.close(resolve));}
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('自由工程返工跨重启保留证据，拦住未改与跨镜头假修，并交付通过复验的候选', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-repair-loop-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  let backend=new NativeComposition({root,ffmpeg,ffprobe});
  const page=(inside,outside,comment='')=>'<!doctype html><style>body{background:#18232c;color:#fff;font:36px sans-serif}</style>'+
    `<main></main><!--${comment}--><script>window.pixeloopFrame=t=>{document.querySelector("main").textContent=t>=1&&t<2?${JSON.stringify(inside)}:${JSON.stringify(outside)};};</script>`;
  const findings=[{at:1.5,from:1,to:2,channel:'picture',criterion:'将中间镜头的标题修为 Pixel Loop'}];
  try{
    const starter=await backend.create({title:'局部复验实跑',brief:'仅修中间镜头的品牌名，第一和第三镜头保留。'});
    const initial=await backend.save({...starter,summary:'基线',files:[
      {path:'composition.json',content:JSON.stringify({width:320,height:180,duration:3,fps:8})},
      {path:'index.html',content:page('Pixel Lopp','已验收镜头')},
    ]});
    const plan=await backend.repairs.plan(initial,{findings,everyFrame:true});
    assert.equal(plan.pictureProbes,24);
    await backend.close();
    backend=new NativeComposition({root,ffmpeg,ffprobe});
    assert.equal((await backend.read(initial)).repair.active.id,plan.id);
    const edit=(state,inside,outside,comment)=>backend.save({...state,
      files:[{path:'index.html',content:page(inside,outside,comment)}],summary:'修改品牌'});
    const noChange=await edit(initial,'Pixel Lopp','已验收镜头','只改了源码注释');
    await assert.rejects(backend.repairs.test(noChange,AbortSignal.abort()));
    assert.equal((await backend.read(noChange)).repair.active.attempts,0);
    await backend.close();
    backend=new NativeComposition({root,ffmpeg,ffprobe});
    let tested=await backend.repairs.test(noChange);
    assert.equal(tested.last.missing.length,1);
    assert.equal(tested.attempts,1);
    const same=await edit(noChange,'Pixel Lopp','已验收镜头','另一条注释');
    tested=await backend.repairs.test(same);
    assert.equal(tested.attempts,1);
    assert.equal(tested.last.versionId,same.versionId);
    const falseFix=await edit(same,'Pixel Loop','无关镜头被改动');
    tested=await backend.repairs.test(falseFix);
    assert.equal(tested.status,'blocked');
    assert.equal(tested.last.outsideCount,16);
    await assert.rejects(backend.render({...falseFix,audio:'optional'}),/尚未通过独立复验/);
    await backend.repairs.abandon(falseFix);
    assert.equal((await backend.read(initial)).versionId,initial.versionId);
    await backend.repairs.plan(initial,{findings,everyFrame:true});
    const corrected=await edit(initial,'Pixel Loop','已验收镜头');
    tested=await backend.repairs.test(corrected);
    assert.equal(tested.status,'awaiting_verify');
    assert.equal(tested.last.outsideCount,0);
    assert.equal(tested.last.changes.picture,8);
    assert.ok(tested.last.pairs.some(pair=>pair.before.text.includes('Pixel Lopp')&&pair.after.text.includes('Pixel Loop')));
    await assert.rejects(backend.repairs.verdict(corrected,{run:randomUUID(),verdict:'pass',reason:'旧证据'}),/证据|取证/);
    await backend.repairs.verdict(corrected,{run:tested.last.run,verdict:'needs_playback',reason:'查看同点改前改后',reviewer:'independent'});
    const preview=await backend.repairPreview(corrected);
    assert.match(preview.windows[0].before,/\?in=0.875&out=2.125$/);
    assert.notEqual(preview.windows[0].before,preview.windows[0].after);
    assert.deepEqual(preview.windows[0].segments,[{from:.5,to:2.5}]);
    await assert.rejects(backend.reviewRepairWindow({...corrected,repairRun:randomUUID(),window:0}),/返工片段/);
    await assert.rejects(backend.reviewRepairWindow({...corrected,repairRun:tested.last.run,window:0,segment:1}),/区间/);
    const paired=await backend.reviewRepairWindow({...corrected,repairRun:tested.last.run,window:0});
    assert.equal(paired.before.checks.frames,16);
    assert.equal(paired.after.checks.frames,16);
    assert.notEqual(paired.before.versionId,paired.after.versionId);
    await assert.rejects(backend.recordRepairPlayback(corrected,{run:tested.last.run,verdict:'pass',reason:'只有文件'}),/完整播放/);
    const tools=new Map();
    registerCompositionTools({backend,install:(name,_desc,_schema,handler)=>tools.set(name,handler),
      attachEvidence:async path=>({evidenceImage:path}),agents:{
        async root(){return {agent:{id:'independent'},async dispose(){}};},
        async main(reviewer,prompt,_schema,_signal,pictures){
          assert.match(prompt,/"kind":"before".*"kind":"after"/);
          assert.equal(pictures.length,2);
          assert.notEqual(pictures[0],pictures[1]);
          return {session:reviewer.id,value:{verdict:'pass',reason:'原错误消失，其他镜头一致。',lesson:'同一时点比对原词和输出词。'}};
        },
      }});
    await tools.get('pixeloop_verify_repair')(corrected,{agent:{id:'author'}});
    const accepted=(await backend.read(corrected)).repair.last;
    assert.equal(accepted.status,'accepted');
    assert.equal(accepted.last.state,'verified');
    assert.equal(accepted.last.verify.pictureEvidence,'paired_frames');
    const delivered=await backend.render({...corrected,audio:'optional',waitSeconds:20});
    assert.equal(delivered.state,'completed',JSON.stringify(delivered));
    assert.equal(delivered.checks.frames,24);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('结构化返工复用远离改动的画面，盯住下一镜的转场保护帧',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-structured-repair-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  try{
    const made=await backend.create({title:'双路线说明',brief:'第一镜和片尾原样保留',options:{duration:12,fps:20,resolution:'720p'}});
    const object={id:'switch',kind:'part',label:'分流器',color:'#49b0d5',x:.56,y:.42,size:.2};
    const scenes=Array.from({length:6},(_,index)=>({id:'shot-'+index,title:'步骤 '+index,frames:40,transition:index===3?'blend':'cut',
      ...(index===2&&{objects:[object]})}));
    const baseline=await backend.saveScenes({...made,scenes});
    const planned=await backend.repairs.plan(baseline,{findings:[{at:5,from:4,to:6,channel:'picture',criterion:'改正第三镜标题'}]});
    const bad=await backend.saveScenes({...baseline,scenes:scenes.map((scene,index)=>index===2?{...scene,title:'更正第三步'}:scene)});
    const failed=await backend.repairs.test(bad);
    assert.equal(failed.last.state,'test_failed');
    assert.ok(failed.last.outside.some(item=>item.channel==='picture'&&item.frame>=120&&item.frame<125));
    assert.ok(failed.last.reusedPictureProbes>0);
    assert.equal(failed.last.checkedPictureProbes+failed.last.reusedPictureProbes,planned.totalFrames);
    assert.equal(failed.last.reusedUnchangedMix,true);
    const moved=await backend.saveScenes({...bad,scenes:scenes.map((scene,index)=>index===2?{...scene,objects:[{...object,
      keyframes:[{frame:12,x:.7},{frame:30,x:object.x}]}]}:scene)});
    const genuine=await backend.repairs.test(moved);
    assert.equal(genuine.last.state,'awaiting_verify');
    assert.equal(genuine.last.outsideCount,0);
    assert.ok(genuine.last.changes.picture>0);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('自由工程经验只在独立简报复现并复验后进入全局候选',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-repair-lessons-'));
  const backend=new NativeComposition({root});
  try{
    const record=async(title,brief,session,verdict)=>{
      const project=await backend.create({title,brief,session});
      await writeFile(backend.repairs.file(project.projectId),JSON.stringify({active:null,history:[{
        status:'accepted',lesson:'在接缝前后一帧复查同一主体。',
        scope:{targets:[{category:'composition'}]},baseline:{versionId:project.versionId},
        attempts:[{versionId:project.versionId,run:randomUUID(),verify:{verdict}}],
      }]}));
    };
    await record('片一','同一简报','session-a','pass');
    await record('片一','同一简报','session-b','pass');
    await record('片二','独立简报','session-c','fail');
    assert.deepEqual(await backend.repairs.reflectionCandidates(),[]);
    await record('片三','新的独立简报','session-d','pass');
    const [candidate]=await backend.repairs.reflectionCandidates();
    assert.equal(candidate.projects,2);
    assert.equal(candidate.status,'requires-independent-replay');
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('片尾行动提示单独检查信息量，普通长句和短指令保持原样',()=>{
  const make=(last)=>['香港住宿怎么找','看看住宿条件','公寓有哪些设施','了解交通安排','看清楚再出发',last].map((text,i)=>({
    text,from:i*4,to:i*4+3,units:text.length,rate:text.length/3,unit:'han',language:'zh',audible:true,
  }));
  const dense='应用搜索安居志，住宿攻略慢慢看，从落脚到生活';
  const flag=text=>speechReport(make(text),[],30,24).findings.find(f=>f.observation.includes('片尾行动提示'));
  assert.equal(flag(dense)?.strong,false);
  assert.equal(flag('应用搜索安居志'),undefined);
  assert.equal(flag(dense.replace('搜索','了解')),undefined);
});

test('图像特写只在指定帧放大，手机预检跳过隐藏字和装饰字',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-phone-view-'));
  try{
    const {availableChromium,inspectComposition}=await import('../runtime/composition-render.mjs');
    const chromium=availableChromium();
    const {ffmpeg}=new Renderer(root);
    const scene={id:'image',frames:60,title:'操作结果',layout:'detail',asset:'result.svg',detail:{x:.65,y:.4,width:.1,height:.2,startFrame:8,endFrame:50}};
    const film={width:960,height:540,duration:2,fps:30,scenes:[scene]};
    await writeFile(join(root,'result.svg'),'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"><rect width="600" height="400" fill="white"/><rect x="390" y="160" width="60" height="80" fill="#ff0000"/></svg>');
    const saveFilm=value=>writeFile(join(root,'composition.json'),JSON.stringify(value));
    await saveFilm(film);
    const shots=[];
    const inspect=()=>inspectComposition({root,chromium,times:[0,1,1.9],saveImage:async image=>{
      shots.push(image);return 'sample';}});
    await inspect();
    const redPixels=jpeg=>{
      const raw=execFileSync(ffmpeg,['-v','error','-i','pipe:0','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{input:jpeg});
      let count=0;
      for(let i=0;i<raw.length;i+=3)if(raw[i]>180&&raw[i+1]<75&&raw[i+2]<75)count++;
      return count;
    };
    const [before,hold,after]=shots.map(redPixels);
    assert.ok(before>20&&hold>before*4);
    assert.equal(before,after);
    await saveFilm({...film,scenes:[{...scene,detail:{...scene.detail,width:1}}]});
    await assert.rejects(readTimeline(root),/特写/);
    await saveFilm({...film,scenes:undefined});
    await writeFile(join(root,'index.html'),'<style>body{color:white;background:black}p{font-size:12px}strong{font-size:55px}</style><p data-pixeloop-read>小按钮</p><p hidden data-pixeloop-read>隐藏</p><p>装饰</p><strong data-pixeloop-read>结果</strong><script>window.pixeloopFrame=()=>{}</script>');
    const {phoneReview}=await inspect();
    assert.deepEqual(phoneReview.small.map(item=>item.text),['小按钮']);
    assert.ok(phoneReview.small[0].pixels>0&&phoneReview.small[0].pixels<10);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('社区画幅从创建进入渲染，展映入点选中原视频的对应帧',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-feed-'));
  const {ffmpeg,ffprobe}=new Renderer(root);
  const backend=new NativeComposition({root,ffmpeg,ffprobe});
  try{
    const created=await backend.create({title:'展映画幅',brief:'第二秒的画面和文案',options:{duration:1,fps:12,resolution:'720p',aspectRatio:'4:5'}});
    const file=join(root,'sample.mp4');
    execFileSync(ffmpeg,['-v','error','-f','lavfi','-i','color=red:s=64x64:d=1:r=12','-f','lavfi','-i','color=blue:s=64x64:d=1:r=12','-filter_complex','concat=n=2:v=1:a=0','-c:v','libx264',file]);
    const imported=await backend.importMedia(created.projectId,'example',file,'sample.mp4');
    const scene={id:'view',title:'蓝色画面',frames:12,layout:'showcase',asset:imported.path,excerpt:{offset:1}};
    const saved=await backend.saveScenes({...imported,scenes:[scene]});
    const film=await readTimeline(backend.version(saved.projectId,saved.versionId));
    assert.deepEqual([film.width,film.height,film.scenePlan.scenes[0].excerpt.offset],[720,900,1]);
    const evidence=await backend.inspect({...saved,times:[.25]});
    const thumb=backend.evidenceImage(saved.projectId,saved.versionId,evidence.samples[0].image);
    const pixel=execFileSync(ffmpeg,['-v','error','-i',thumb,'-vf','crop=2:2:320:100,scale=1:1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
    assert.ok(pixel[2]>170&&pixel[0]<70);
    const held=await backend.editScene({...saved,sceneId:'view',patch:{excerpt:{offset:.5,holdFrames:8}}});
    const last=await backend.inspect({...held,times:[11/12]});
    const frozen=backend.evidenceImage(held.projectId,held.versionId,last.samples[0].image);
    const red=execFileSync(ffmpeg,['-v','error','-i',frozen,'-vf','crop=2:2:320:100,scale=1:1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
    assert.ok(red[0]>170&&red[2]<70);
    const invalid=await backend.editScene({...held,sceneId:'view',patch:{excerpt:{offset:2}}});
    await assert.rejects(backend.inspect({...invalid,times:[.25]}),/超过原片时长/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});
