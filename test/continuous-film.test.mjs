import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { directFilm } from '../runtime/film-director.mjs';
import { stageScore, refreshScore } from '../runtime/creative-score.mjs';
import { readContinuous, impacts } from '../runtime/continuous-direction.mjs';
import { readScenes } from '../runtime/composition-scenes.mjs';
import { auditSceneVariety } from '../runtime/composition-lint.mjs';
import { dispersion } from '../runtime/light-study.mjs';
import { rhythmProbe, quietWindows, localChange } from '../runtime/film-rhythm.mjs';
import { actionProbes, performanceEvidence } from '../runtime/action-evidence.mjs';
import { inspectComposition, closeCompositionBrowsers } from '../runtime/composition-render.mjs';

const brew={title:'山间咖啡',brief:'手冲咖啡，热水注入滤杯，咖啡一滴滴落入杯中，片尾：慢一点，刚刚好'};
const light={title:'光的色散',brief:'白光通过三棱镜'};
const voice={title:'语音转文字',brief:'科普，声音采集，提取特征，识别语音，输出文字'};
const rain={title:'雨水花园',brief:'流程，屋顶集水，滤网拦叶，沉淀，蓄水，花园灌溉'};
const sort={title:'颗粒分选',brief:'流程，物料进料，筛分除杂，颗粒分选'};
test('导演按整数帧衔接区间，镜尾停留不挤占动作，声音落在对应帧',async()=>{
  for(const fps of [12,24,30,60,120])for(const duration of [5,5.13,10,19.8])for(const args of [brew,light,voice,rain,sort]){
    if(args===rain&&duration<7)continue;
    const {scenes,plan,brand}=directFilm({...args,duration,fps});
    const timeline=await readScenes('.',{scenes,duration,brand},fps);
    assert.equal(timeline.scenes.at(-1).endFrame,Math.round(duration*fps));
    assert.deepEqual(auditSceneVariety(scenes,fps).issues,[]);
    let end=0;
    for(const s of timeline.scenes){
      assert.equal(s.continuous.from,end);
      assert.equal(s.link.type,'cut');
      end=s.continuous.to;
      if(end!==1)assert.equal(s.holdFrames??0,0);
    }
    assert.equal(end,1);
    if(args!==brew)continue;
    assert.equal(scenes.at(-1).title,'慢一点，刚刚好');
    const drops=plan.events.filter(e=>e.kind==='droplet');
    assert.equal(drops.length,impacts.length);
    drops.forEach(({frame,sceneId},i)=>{
      const s=timeline.scenes.find(item=>item.id===sceneId);
      const {from,to}=s.continuous;
      const contact=s.startFrame+(s.frames-Math.max(s.holdFrames??0,1))*(impacts[i]-from)/(to-from);
      assert.ok(Math.abs(contact-frame)<=.500001);
    });
  }
});

test('脚本关键词不覆盖指定画风、反向演示、数值、3D 需求或未识别流程',()=>{
  for(const args of [{...brew,style:'watercolor'},{...light,brief:'白光穿过三棱镜的 3D 模型'},
    {...light,brief:'两个三棱镜，彩色光谱合成白光'}, {...brew,brief:brew.brief+'，价格 32 元'},
    {...voice,brief:'语音识别，不要使用频谱图'}, {...rain,brief:'流程，屋顶集水，紫外消毒，蓄水'}]){
    assert.ok(!directFilm(args).scenes.some(s=>s.continuous));
  }
  assert.ok(directFilm({...brew,brief:'无文字，手冲咖啡，咖啡滴入杯中'}).scenes.every(s=>s.continuous?.clean));
  const example=directFilm({...voice,brief:voice.brief+'，示例“春天来了”'});
  assert.ok(example.scenes.every(s=>s.continuous.example==='春天来了'));
  assert.equal(example.scenes.at(-1).title,'输出文字');
  const steps=directFilm(sort).scenes;
  assert.deepEqual(steps.map(s=>s.title),['物料进料','筛分除杂','颗粒分选']);
  assert.deepEqual(steps.at(-1).lines,[]);
  assert.deepEqual(steps[0].continuous.steps,['collect','filter','sort']);
  const flow=directFilm({title:'原料采购',brief:'流程，需求提出，复核，订购，签收，入账，归档',duration:10});
  assert.deepEqual(flow.scenes.find(s=>s.flow).flow.nodes.map(n=>n.label),['需求提出','复核','订购','签收','入账','归档']);
});

test('拒绝无效区间、未知步骤与混用素材',()=>{
  for(const c of [{motif:'unknown'},{motif:'pour',to:1.1},{motif:'pour',from:.8,to:.2},
    {motif:'spectrum',example:'hello'},{motif:'process',steps:['grow','store']},
    {motif:'process',steps:['store','unknown']},{motif:'transcription',clean:1}]){
    assert.throws(()=>readContinuous({layout:'continuous',continuous:c}));
  }
  assert.throws(()=>readContinuous({layout:'continuous',continuous:{motif:'pour'},asset:'a.png'}));
});

test('棱镜在两个界面均满足折射关系，出射点落在右斜面上',()=>{
  const tilt=Math.PI/6;
  let previous=-Infinity;
  for(let i=0;i<=30;i++){
    const {n,internal,incidence,emergent,exit:[x,y]}=dispersion(i/30);
    assert.ok(Math.abs(Math.sin(incidence-tilt)-n*Math.sin(internal-tilt))<1e-8);
    assert.ok(Math.abs(n*Math.sin(internal+tilt)-Math.sin(emergent+tilt))<1e-8);
    assert.ok(Math.abs(y-(x-154)*Math.sqrt(3))<1e-7);
    assert.ok(emergent>previous);previous=emergent;
  }
});

test('复验定位单帧闪回、持续黑场和停滞，保留片内绝对时间，排除声明的镜尾停顿',()=>{
  const probe=rhythmProbe({first:60,fps:30});
  for(const level of [160,0,160,...Array(60).fill(160),...Array(15).fill(0)])probe.push(Buffer.alloc(96*54,level));
  const result=probe.finish();
  assert.equal(result.blinks,1);assert.equal(result.darkFrames,15);
  assert.equal(result.review.find(r=>r.kind==='blink').frame,61);
  assert.equal(result.review.find(r=>r.kind==='still').from,2.067);
  const shots=[{id:'hero',startFrame:0,endFrame:90,holdFrames:75}];
  const ending=rhythmProbe({fps:30,scenes:shots});
  for(let i=0;i<90;i++)ending.push(Buffer.alloc(96*54,123));
  assert.deepEqual(ending.finish().review,[]);
  const samples=[0,.7,1.4,2.3].map(time=>({time,difference:.001}));
  assert.deepEqual(quietWindows(samples,shots,30),[]);
  assert.equal(quietWindows(samples,[],30).length,1);
  assert.equal(quietWindows([{time:0},{time:2,difference:0},{time:4,difference:0}],[],30).length,0);
});

test('静止提示排除镜内阅读区间，区分局部变化和零散噪声',()=>{
  const shots=[{id:'a',startFrame:0,endFrame:120,check:{frame:30,throughFrame:89}}];
  const times=[0,.7,1.4,2.1,2.8,3.5,3.9];
  assert.deepEqual(quietWindows(times.map(time=>({time,difference:0})),shots,30),[]);
  const hold=rhythmProbe({fps:30,scenes:shots});
  const base=Buffer.alloc(96*54,120);
  for(let i=0;i<120;i++)hold.push(base);
  assert.deepEqual(hold.finish().review,[]);
  const grain=Buffer.from(base);
  for(let i=0;i<12;i++)grain[30+12*i]=230;
  assert.equal(localChange(base,grain),undefined);
  const move=Buffer.from(base);
  for(const i of [10,11,106,107])move[i]=220;
  const point=localChange(base,move);
  assert.ok(point[0]<.15&&point[1]<.05);
  const still=rhythmProbe({fps:30});
  for(let i=0;i<60;i++)still.push(i<30?base:move);
  assert.deepEqual(still.finish().review[0].detail,{at:1,point});
});

test('重剪后水声跨镜跟随落点，拖动拟音后尊重手动位置',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'px-pour-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {scenes,plan,brand}=directFilm({...brew,fps:24,duration:6});
  const raw={scenes,director:plan,brand,fps:24,duration:6,width:1280,height:720};
  const context={dir,raw,assets:[]};
  await stageScore(context);
  const previous=structuredClone(raw);
  scenes[1].frames+=21;
  scenes[2].holdFrames=7;
  assert.ok(await refreshScore({...context,previous}));
  const water=raw.studioScore.events.filter(e=>e.kind==='pour');
  const end=scenes[0].frames+Math.round((scenes[1].frames-1)*(.461-.265)/(.55-.265));
  assert.equal(water[0].frame+Math.round(water[0].duration*24),end);
  const drops=raw.studioScore.events.filter(e=>e.kind==='droplet');
  assert.equal(drops[2].frame,scenes[0].frames+scenes[1].frames+Math.round((scenes[2].frames-7)*(.723-.55)/.25));
  const before=structuredClone(raw);
  raw.avCues.find(c=>c.id===drops[0].cueId).frame=4;
  await refreshScore({...context,previous:before});
  const manual=raw.studioScore.events.find(e=>e.cueId===drops[0].cueId);
  assert.equal(manual.frame,4);
  assert.equal(manual.phase,undefined);
});

const native={skip:!process.env.PIXELOOP_TEST_NATIVE};
async function project(t){
  const root=await mkdtemp(join(tmpdir(),'px-film-'));
  t.after(async()=>{await closeCompositionBrowsers();await rm(root,{force:true,recursive:true});});
  return root;
}
test('实际画面检出三帧摆拍，即使上报坐标连续，正常运动仍通过',native,async t=>{
  const root=await project(t);
  const film={width:640,height:360,duration:2,fps:30};
  const plan={...film,goals:[],shots:[{id:'motion',startFrame:0,actionContract:{
    beforeFrame:0,actionFrame:30,resultFrame:59,track:{id:'ball',motion:'move'}}}]};
  const probes=actionProbes(plan,film);
  assert.equal(probes.length,7);
  await writeFile(join(root,'composition.json'),JSON.stringify(film));
  for(const jump of [false,true]){
    await writeFile(join(root,'index.html'),`<!doctype html><style>body{margin:0}</style>
      <canvas width="640" height="360"></canvas><script>
      const brush=document.querySelector("canvas").getContext("2d");
      const x=t=>Math.round(30+420*t/2);
      window.pixeloopFrame=t=>{
        const u=${jump}?(t<1?0:t===1?1:59/30):t;
        brush.fillStyle='#213342';brush.fillRect(0,0,640,360);
        brush.fillStyle='#fdf7cc';brush.fillRect(x(u),120,110,100);
      };
      window.pixeloopSubjectBounds=t=>({ball:[x(t),120,110,100]});
      window.pixeloopWorldAt=t=>({ball:{x:x(t),y:120}});
      </script>`);
    const evidence=await inspectComposition({root,times:probes.map(p=>p.at),directionProbes:probes,saveImage:async()=>''});
    const [result]=performanceEvidence(plan,film,evidence);
    assert.ok(result.neighbours);
    if(jump)assert.match(result.issues[0].reason,/连续轨迹/);
    else assert.deepEqual(result.issues,[]);
  }
});

test('顺序渲染、回跳和接缝取像一致，主体突变可以在导出前定位',native,async t=>{
  const root=await project(t);
  const {scenes,brand}=directFilm({...rain,duration:8,fps:24});
  for(const broken of [false,true]){
    if(broken)scenes[1].continuous={...scenes[1].continuous,steps:['store','store','settle','store','grow']};
    await writeFile(join(root,'composition.json'),JSON.stringify({width:640,height:360,duration:8,fps:24,scenes,brand}));
    await writeFile(join(root,'index.html'),'<!doctype html>');
    const r=await inspectComposition({root,times:[1.2,2.3,5.6],saveImage:async()=>''});
    assert.equal(r.continuity.length,4);
    assert.equal(r.seekChecks.length,2);
    assert.ok(r.seekChecks.every(c=>c.consistent));
    if(broken)assert.ok(r.issues.some(item=>item.kind==='continuity'));
    else assert.deepEqual(r.issues,[]);
  }
});
