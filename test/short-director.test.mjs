import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {explainShort} from '../runtime/short-explainer.mjs';
import {
  shortDirectionFor, shortProbes, shortObservations, shortReviewGroups, timeExplanation, pickOpening, scienceSchema,
} from '../runtime/short-direction.mjs';
import {creationFormat} from '../runtime/native-template-application.mjs';
import {observationTrack,photoView} from '../runtime/observations.mjs';
import {planCreative} from '../runtime/creative-project.mjs';
import {readScenes,sceneImpact} from '../runtime/composition-scenes.mjs';
import {directorSchema,compileStoryboard} from '../runtime/action-director.mjs';
import {stageFiles,checkStageClock} from '../runtime/story-stage.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';

const brief='给视频号做科普短视频，两个纸盒哪个装得多？';
const fmt={duration:24,fps:30,width:1080,height:1920};
const guideFor=(requirements=brief,more={})=>shortDirectionFor({requirements,format:fmt,...more});
const valid={device:'predict',frame:'两个纸盒并排，底边对齐',line:'哪个装得多？'};
const alt={device:'compare',frame:'从上方看两个盒口',line:'宽和高'};
const draft={goal:'让观众看到底面积和高度的作用',firstLooks:[alt,valid],
  shots:['并排','加水','量高度','复验'].map((title,i)=>({
    title,weight:i?1:10,beat:['setup','other','mechanism','other'][i],risk:0,
    action:'给两个盒子注水',outcome:'水线清楚',check:'看到液面位置',handoff:'沿用同一量杯',
  }))};

test('platform requests, questions and running times distinguish delivery from measured quantities',()=>{
  for(const b of [brief,'发抖音，为什么玻璃会起雾？','做条短片，谁先到终点？',
    '讲清楚云的形成，做成短视频','20-second science explainer for YouTube Shorts'])assert.ok(explainShort(b),b);
  for(const b of ['一条手表广告，为什么选择我们？发抖音','做个科普长片','不要做科普，做一个品牌短视频',
    '给视频号做片头','产品教程，如何使用短视频工具','音乐短片，城市夜景'])assert.equal(explainShort(b),false,b);
  assert.equal(creationFormat('做一条20秒科普短视频，摆动周期为 2 秒').duration,20);
  assert.equal(creationFormat('做一条科普短视频，摆动周期为 2 秒').duration,undefined);
  assert.equal(creationFormat('发抖音的科普短视频，甲球：1秒，乙球：1秒').duration,undefined);
  assert.equal(creationFormat('做一条科普短视频，时长：12秒，1秒飞多远？').duration,12);
  assert.equal(creationFormat('做一分钟科普短片').duration,60);
  assert.equal(creationFormat('Explain why shortening a vibrating string raises its pitch in a 20-second vertical video.').duration,20);
  assert.equal(creationFormat('20-second science explainer for YouTube Shorts').duration,20);
  assert.equal(creationFormat(brief+'，横屏').aspectRatio,'16:9');
  assert.equal(creationFormat(brief,{aspectRatio:'4:5'}).aspectRatio,'4:5');
  assert.equal(creationFormat('介绍两种平台，不发抖音').aspectRatio,undefined);
});

test('one film clock adapts to short cuts, recording pauses and source order',()=>{
  for (const fps of [1,12,25,30,60,120])for (const duration of [1,2,3,5,8,10,18,24,89,180]){
    const guide=guideFor(brief,{format:{...fmt,fps,duration}});
    assert.equal(guide.cues[0].frame,0);
    for(const [i,c] of guide.cues.entries()){
      assert.ok(Number.isInteger(c.frame)&&c.frame<duration*fps&&(!i||c.frame>guide.cues[i-1].frame));
    }
    const probes=shortProbes(guide);
    assert.ok(probes.length<=10&&probes.every(s=>s>=0&&s<duration));
    assert.equal(probes.at(-1),(duration*fps-1)/fps);
  }
  const guide=guideFor(brief,{recordings:[{placed:true,start:0,duration:24,pauses:[3.02,6.32,13.1]}],
    assets:[{path:'a.jpg'},{path:'a.jpg'}]});
  assert.equal(guide.photos,1);
  assert.deepEqual(guide.cues[1],{beat:'test',frame:91,pause:true});
  assert.ok(guide.fixedTiming&&guide.preserveSpeech);
  assert.equal(guide.try,undefined);
  assert.equal(guideFor(brief,{recordings:[{placed:false}]}).checkPlacement,true);
  assert.ok(guideFor(brief+'按脚本顺序').fixedTiming);
  assert.equal(guideFor('给抖音解释工作原理').device,'trace');
  assert.equal(guideFor(brief+'，先说答案').device,'reveal');
  assert.ok(shortProbes(guideFor()).includes(59/30));
  assert.equal(guideFor('视频号科普短视频，比较两个房间的温度').device,'compare');
  assert.equal(guideFor('横屏产品演示'),undefined);
});

test('select a legible opening, preserve authored holds and use the remaining time for the mechanism',()=>{
  const guide=guideFor();
  assert.deepEqual(pickOpening(draft.firstLooks,guide,100),valid);
  assert.equal(pickOpening(draft.firstLooks,guide,5),undefined);
  assert.equal(pickOpening(draft.firstLooks,guideFor(brief+'不要字幕'),120),undefined);
  assert.equal(pickOpening([{...valid,line:'99%的人都猜错了'}],guide,99),undefined);
  assert.equal(pickOpening([valid],guideFor(brief+'先说结论'),120),undefined);
  const auto=compileStoryboard(draft,fmt,{balance:true,rehearse:false,shortFilm:guide});
  const base=compileStoryboard(draft,fmt,{balance:true,rehearse:false});
  assert.equal(auto.shots[0].frames,84);
  assert.equal(auto.shots.at(-1).endFrame,720);
  assert.ok(auto.shots[2].frames>base.shots[2].frames);
  assert.deepEqual(auto.shots[0].opening,valid);
  const supplied=compileStoryboard(draft,fmt,{balance:false,rehearse:false,shortFilm:guide});
  assert.ok(supplied.shots[0].frames>84);
  const counts=[300,90,120,210];
  for(const change of [{readText:'先读完这里的条件'},{performance:{id:'ball'}},{beat:'other'}]){
    assert.equal(timeExplanation(counts,[{...draft.shots[0],...change},...draft.shots.slice(1)],guide),counts);
  }
  assert.equal(timeExplanation(counts,draft.shots,guideFor(brief+'第一帧有片名')),counts);
  assert.equal(scienceSchema(directorSchema,undefined),directorSchema);
  assert.equal(scienceSchema(directorSchema,guideFor(brief+'按脚本顺序')),directorSchema);
  assert.ok(!directorSchema.properties.firstLooks);
  assert.deepEqual(scienceSchema(directorSchema,guide).required,directorSchema.required);
  const reveal=guideFor(brief+'，先给出答案');
  assert.ok(reveal.answerFirst);
  assert.equal(pickOpening([{...valid,device:'reveal'}],reveal,110),undefined);
  assert.equal(pickOpening([{...valid,device:'reveal',line:'一样多'}],reveal,110).line,'一样多');
});

test('opening copy stays data when read by the paint code',()=>{
  const firstLooks=[{...valid,line:'</script><b>'}];
  const plan=compileStoryboard({...draft,firstLooks},fmt,{rehearse:false,shortFilm:guideFor()});
  assert.ok(plan.shots[0].opening);
  const [html]=stageFiles({...plan,review:{verdict:'proceed'}},fmt,'label(p.opening,300,200);');
  assert.ok(!html.content.includes('</script><b>'));
  assert.doesNotThrow(()=>checkStageClock(html.content,plan));
});

test('equal-time observations do not invent alignments, leak future samples or drift after seeks',()=>{
  const options={from:3,to:8,seconds:1,steps:5,axis:'y',paths:[v=>[0,v*v],v=>[v,v*v]]};
  const normal={...options,from:0,to:1};
  for(let i=0;i<=30;i++){
    const fast=observationTrack(i/30,normal),slow=observationTrack(3+i/6,options);
    assert.ok(slow.aligned&&fast.aligned&&Math.abs(fast.points[0][1]-slow.points[0][1])<1e-9);
    assert.equal(fast.history.length,slow.history.length);
    assert.ok(slow.history.every(p=>p.elapsed<slow.elapsed&&p.aligned));
    assert.equal(slow.slowdown,5);
  }
  assert.deepEqual(observationTrack(12,options).points,[[0,1],[1,1]]);
  assert.equal(observationTrack(0,options).history.length,0);
  assert.ok(!observationTrack(5,{...options,axis:'x'}).aligned);
  assert.throws(()=>observationTrack(0,{...options,to:2}));
  assert.throws(()=>observationTrack(4,{...options,paths:[()=>[Infinity,12]]}));
});

test('brief or quiet images give timestamped leads, not automated rejections',()=>{
  const guide=guideFor();
  const measured=shortProbes(guide).map(time=>({time,contrast:time>=3?.24:0,difference:time>=3?.25:0}));
  const obs=shortObservations(guide,null,measured);
  assert.equal(obs.hints[0].at,0);
  assert.equal(obs.hints.length,2);
  assert.ok(!obs.verdict);
  assert.equal(shortObservations(undefined,null,measured),undefined);
  assert.equal(shortObservations(guide,null,measured.slice(-2)).hints,undefined);
  assert.equal(shortObservations(guide,null,measured.map(s=>({...s,contrast:.16,detailPoint:[12,12]}))).hints,undefined);
});

test('same-unit short draft poses the question before showing values with the original conclusion',async()=>{
  const make=brief=>planCreative({kind:'film',title:'围栏',brief});
  const prefix='做一条9秒科普短视频，哪个面积大？';
  const p=make(prefix+'甲：5平方米，乙：9平方米。乙多4平方米。');
  assert.equal(p.creative.aspectRatio,'9:16');
  assert.equal(p.creative.duration,9);
  assert.deepEqual(p.scenes.map(s=>s.layout),['compare','chart','title']);
  assert.equal(p.scenes[0].title,'哪个面积大？');
  assert.equal(p.scenes[1].chart.unit,'平方米');
  assert.equal(p.scenes[2].title,'乙多4平方米');
  await readScenes('.',{duration:9,scenes:p.scenes},30);
  for(const body of ['甲：5米，乙：9平方米','甲：5米，甲：9米','甲：1.20米，乙：4米']){
    assert.ok(!make(prefix+body).scenes.some(s=>s.layout==='chart'));
  }
  assert.ok(!make('横屏广告，甲：5米，乙：9米').director.shortFilm);
});

test('editable tool sends two ideas through the existing planner, persists one and resumes without extra model turns',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-short-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  t.after(async()=>{await backend.close();await rm(root,{recursive:true,force:true});});
  const tools=new Map(),calls=[];
  let id=0;
  const agents={root:async()=>({agent:{id:'session'+(++id)},dispose:async()=>{}}),
    main:async(agent,prompt,schema)=>{
      const payload=JSON.parse(prompt.split('\n').at(-1));
      calls.push(payload);
      if(prompt.includes('独立分镜审查员'))return {session:agent.id,value:{reason:'同一参照',issues:[]}};
      assert.ok(schema.properties.firstLooks);
      return {session:agent.id,value:draft};
    }};
  registerCompositionTools({backend,root,agents,install:(name,d,schema,fn)=>tools.set(name,fn)});
  const run=(name,args)=>tools.get('pixeloop_'+name)(args,{agent:{id:'author',session:{id:'science'}},signal:new AbortController().signal});
  const project=await run('create_creative',{title:'两个纸盒',kind:'film',brief});
  assert.equal(project.director.status,'author',project.director.reason);
  assert.equal(calls.length,2);
  assert.equal(calls[0].shortFilm.device,'predict');
  assert.deepEqual(calls[1].shots[0].opening,valid);
  for(const view of ['progress','full']){
    const read=await run('read_editable',{projectId:project.projectId,view});
    assert.deepEqual(read.shortFilm.opening,valid);
  }
  assert.equal(project.director.shortFilm.totalFrames,720);
  assert.equal(calls.length,2);
});

test('narrated photos use one clock and do not turn a short hesitation into a new image',()=>{
  const breath=guideFor(brief,{recordings:[{start:0,duration:24,placed:true,pauses:[11.6],pauseLengths:[.32]}],
    assets:[{path:'a.jpg'},{path:'b.jpg'}]});
  assert.deepEqual(breath.photoFrames,[0,360]);
  const take={start:0,duration:18,placed:true,pauses:[1.86,3.9,5.26,7.26,8.6,12.73,14.3],
    pauseLengths:[.32,1.32,.4,.32,.72,1.28,.48]};
  const guide=guideFor('用原声发视频号的科普短片，哪边面积更大？',{recordings:[take],format:{...fmt,duration:18},
    assets:[0,1,2,3,3].map(i=>({path:i+'.jpg'}))});
  assert.equal(guide.device,'predict');
  assert.deepEqual(guide.photoFrames,[0,117,258,382]);
  assert.deepEqual(guide.cues.map(c=>c.frame),guide.photoFrames);
  assert.ok(guide.cues.slice(1).every(c=>c.pause));
  const probes=shortProbes(guide);
  for(const edge of guide.photoFrames.slice(1))assert.ok(probes.includes(edge/30)&&probes.includes((edge-1)/30));
  assert.ok(!shortObservations(guide,null,probes.map(time=>({time,contrast:.25,difference:0}))).hints);
});

test('photo detail moves in and back on the same clock with a visible reference even near the edge',()=>{
  const size=[2000,1200],box=[45,200,900,1000],focus=[[1740,4,260,150],[1310,330,40,10]];
  const options={size,box,from:1,to:6,focus};
  const original=photoView(1,options);
  assert.deepEqual(original.rect([0,0,...size]),[45,430,900,540]);
  const mid=photoView(3,options);
  assert.ok(mid.rect(focus[0])[2]>original.rect(focus[0])[2]);
  for(let f=30;f<180;f++){
    const v=photoView(f/30,options);
    for(const region of focus){
      const [x,y,w,h]=v.rect(region);
      assert.ok(x>=45-1e-6&&y>=200-1e-6&&x+w<=945+1e-6&&y+h<=1200+1e-6);
    }
  }
  assert.deepEqual(photoView(5.9,options).rect(focus[0]),original.rect(focus[0]));
  assert.deepEqual(photoView(3,options).rect(focus[1]),mid.rect(focus[1]));
  assert.equal(photoView(6,options).active,false);
  assert.equal(photoView(1.2,{...options,to:2}).progress,0);
  assert.throws(()=>photoView(2,{...options,focus:[-5,0,10,10]}));
  const calls=[];
  const ctx=Object.fromEntries(['save','restore','rect','beginPath','clip','drawImage'].map(k=>[k,()=>calls.push(k)]));
  mid.draw(ctx,{});
  photoView(6,options).draw(ctx,{});
  assert.deepEqual(calls,['save','beginPath','rect','clip','drawImage','restore']);
});

test('long narrated albums use actual cuts for evidence and the final answer',()=>{
  const edges=[0,51,96,156,290,399,505,636];
  const scenes=edges.map((startFrame,i)=>({startFrame,frames:(edges[i+1]??720)-startFrame,material:{}}));
  const {cues}=guideFor(brief,{scenes});
  assert.equal(cues.at(-1).frame,636);
  assert.ok(cues.every(({frame},i)=>edges.includes(frame)&&(!i||frame>cues[i-1].frame)));
});

test('an automatic opening cannot shift the next action, voice cue or reading hold',()=>{
  const guide=guideFor(),counts=[300,90,120,210];
  for(const change of [{performance:{}},{readText:'看清这行字'},{lesson:{spoken:'观测结果'}}]){
    const locked=i=>draft.shots.map((s,k)=>i===k?{...s,...change}:s);
    assert.equal(timeExplanation(counts,locked(1),guide),counts);
    assert.deepEqual(timeExplanation(counts,locked(2),guide),[84,306,120,210]);
  }
  assert.deepEqual(pickOpening([{...alt,frame:valid.frame},valid],guide,100),valid);
});

test('review sheets favour actual paired measurements and the unlinked conclusion on a rounded clock',()=>{
  const fps=30,duration=18;
  const shots=Array.from({length:6},(_,i)=>({startFrame:i*90,endFrame:(i+1)*90,
    lesson:{visible:'第'+(i+1)+'步',moment:.35,...(i===3&&{after:[2,3]})}}));
  const plan={fps,duration,shots};
  const guide=guideFor(brief,{format:{...fmt,fps,duration},shotPlan:plan});
  const times=shortProbes(guide,plan);
  const frames=times.map(time=>({time:+time.toFixed(3)})).reverse();
  const obs=shortObservations(guide,plan,frames);
  assert.deepEqual(obs.evidence.map(r=>r.shot),[1,2,3,4,5,6]);
  assert.deepEqual(obs.sampled,frames.map(f=>f.time).reverse());
  assert.deepEqual(shortReviewGroups(obs)[0],obs.evidence.slice(1,4).map(x=>x.time));
  const missed=shortObservations(guide,plan,[{time:(guide.proof.at(-1).frame+1)/fps}]);
  assert.equal(missed.evidence,undefined);
  shots.forEach(s=>delete s.lesson.after);
  const free=guideFor(brief,{format:{...fmt,fps,duration},shotPlan:plan});
  assert.ok(shortProbes(free,plan).includes(free.proof.at(-1).frame/fps));
});

test('a shared comparison uses the actual chart and audio clock across edits',async()=>{
  const text='做一条10秒科普短视频，哪条路线更短？甲：2公里，乙：5公里。甲少3公里。';
  const {scenes,director}=planCreative({title:'距离',brief:text,kind:'film'});
  const read=()=>readScenes('.',{duration:10,scenes},30);
  const first=await read();
  assert.deepEqual(first.scenes.map(s=>s.study.phase),['question','measure','answer']);
  const guide=guideFor(text,{format:{...fmt,duration:10},scenes:first.scenes});
  assert.deepEqual(guide.landings,director.events.filter(e=>e.semantic==='reading').map(e=>e.frame));
  assert.equal(guide.proof.at(-1).visible,'甲少3公里');
  assert.ok(guide.landings.every(f=>shortProbes(guide).includes(f/30)));
  const next=structuredClone(scenes[1].values);
  next[0].value=1;
  scenes[1].values=next;
  const edited=await read();
  assert.equal(edited.scenes[2].study.rows[0].value,1);
  assert.ok(sceneImpact(first,edited).some(([,end])=>end===300));
  scenes[2].lines=['加入一条说明'];
  assert.ok((await read()).scenes.every(s=>!s.study));
});
