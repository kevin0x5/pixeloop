import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {briefStructure,comparison,demonstration} from '../runtime/brief-structure.mjs';
import {planCreative,presentationDraft} from '../runtime/creative-project.mjs';
import {readContinuous} from '../runtime/continuous-direction.mjs';
import {creationFormat} from '../runtime/native-template-application.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {inspectComposition,availableChromium} from '../runtime/composition-render.mjs';
import {verifyPresentations} from '../runtime/presentation-review.mjs';
import {arrangeStudio} from '../runtime/studio-arrangement.mjs';
import {preproductionPolicy} from '../runtime/action-director.mjs';
import {readScenes} from '../runtime/composition-scenes.mjs';

const data='延迟从 320 ms 降到 80 ms，吞吐量从 2,000 QPS 提高到 3,600 QPS';
const query='输入「露营灯」，全文检索和向量检索同时召回，合并去重，结果排序';
const records='把四张收据拖入应用，自动提取日期和金额，重复的那一张标红，最后导出只有三行的费用表。';
const plan=(brief,extra={})=>planCreative({kind:'film',title:'演示',duration:12,brief,...extra});

test('数值和单位按原文成对，标点、时间与演示数据互不污染',()=>{
  assert.deepEqual(briefStructure(data).changes[1],{label:'吞吐量',before:'2,000',after:'3,600',unit:'QPS'});
  assert.deepEqual(briefStructure('订单：1,000,000,延迟：12.5ms,转化：3.5% → 8%').facts,
    [{label:'订单',value:'1,000,000'},{label:'延迟',value:'12.5ms'}]);
  assert.deepEqual(briefStructure('转化：3.5% → 8%').changes[0],{label:'转化',before:'3.5',after:'8',unit:'%'});
  assert.equal(comparison('Latency from 1,200.00 ms to 480.0 ms').before,'1,200.00');
  assert.equal(creationFormat('延迟从 3 秒降至 1 秒，片长 9 秒').duration,9);
  for(const s of ['延迟从 1 s 到 60 ms','片长从 8 秒到 10 秒','总量从 1,3 到 4','数值从 8 到 9 左右','镜头从 2 到 4'])
    assert.equal(comparison(s),undefined,s);
  assert.equal(plan(data).scenes[0].continuous.motif,'metrics');
  assert.equal(plan('价格从 32 元到 41 美元').scenes[0].continuous?.motif,undefined);
  assert.equal(plan(data,{duration:1}).scenes.length,1);
});

test('并行检索、去重、指标与结尾共存。画幅与奇数帧率变化后保留声画事件',async()=>{
  for(const fps of [23,30,59])for(const aspectRatio of ['16:9','9:16','4:5']){
    const draft=plan(query+'。'+data+'。成功率：98.2%。片尾：立即体验',{fps,aspectRatio,duration:16.2});
    const {scenes,director}=draft;
    assert.equal(scenes[0].flow.story.art,'results');
    assert.deepEqual(scenes[0].flow.nodes.slice(1,3).map(n=>n.label),['全文检索召回','向量检索召回']);
    assert.equal(scenes.filter(s=>s.continuous?.motif==='metrics').length,2);
    assert.equal(scenes.at(-1).adcta.button,'立即体验');
    assert.match(scenes.at(-2).lines[0],/98.2%/u);
    assert.equal(new Set(scenes.map(s=>s.id)).size,scenes.length);
    assert.equal(scenes.reduce((n,s)=>n+s.frames,0),Math.round(16.2*fps));
    for(const [i,s] of director.shots.entries()){
      assert.equal(s.startFrame,director.shots[i-1]?.endFrame??0);
      assert.equal(s.nextSceneId,scenes[i+1]?.id??null);
      assert.equal(s.previousSceneId,scenes[i-1]?.id??null);
    }
    for(const e of director.events){
      const s=director.shots.find(s=>s.sceneId===e.sceneId);
      assert.ok(s.startFrame<=e.frame&&e.frame<s.endFrame);
      assert.equal(e.at,e.frame/fps);
    }
    await readScenes('.',{...draft,duration:draft.creative.duration,width:1920,height:1080},fps);
  }
  const short=plan('流程：上传素材 → 同时检查尺寸和检查格式 → 汇总异常 → 生成报告。用时从 9 分钟降到 2 分钟。片尾：查看报告',{fps:16,duration:9});
  assert.equal(short.scenes.at(-2).continuous.motif,'metrics');
  assert.equal(short.scenes[0].flow.nodes.length,5);
  assert.equal(short.scenes[0].flow.story.art,'documents');
  assert.equal(short.scenes.at(-1).adcta.finish,'documents');
  assert.equal(plan(query+'，立即体验').scenes[0].flow.nodes.length,5);
  assert.equal(plan(query.replace('合并去重','不去重')).scenes[0].flow.story.art,'current');
});

test('导入、识别、去重与输出保持同一份数据，数量不符不猜测',()=>{
  for(let n=2;n<=6;n++){
    const draft=plan('导入'+n+'份表单，识别日期、类别和编号，标红重复项，导出'+(n-1)+'行的归档表。');
    const c=draft.scenes.map(readContinuous);
    assert.deepEqual(c.map(s=>s.motif),Array(4).fill('records'));
    assert.equal(c.at(-1).presentation.keep,n-1);
    assert.equal(c[0].presentation.source,'表单');
    assert.deepEqual(c[0].presentation.fields,['日期','类别','编号']);
    assert.deepEqual(c[0].presentation,c[3].presentation);
    assert.deepEqual(draft.director.events.map(e=>e.semantic),['drop','extract','flag','deduplicate','export']);
    c[0].presentation.keep=n;
    assert.throws(()=>readContinuous({...draft.scenes[0],continuous:c[0]}));
  }
  for(const brief of [records.replace('三行','两行'),records+'请使用截图',records+'使用配音',records+'按原文排版']){
    assert.equal(presentationDraft({title:'演示',brief}),undefined);
  }
  assert.equal(presentationDraft({title:'演示',brief:records,options:{templateId:'custom'}}),undefined);
  const m=plan(data).scenes[0];
  m.continuous.presentation.rows[0].after='100+';
  assert.throws(()=>readContinuous(m));
});

test('有声对照与复杂空间演示不会被降成普通文案',()=>{
  assert.equal(demonstration('先听空调噪声，按下去噪，保留人声，再听一次'),'audio');
  for(const [brief,kind] of [['银色耳机从盒里升起，旋转后落回磁吸归位','assembly'],
    ['包裹在岔口分拣，红色走左侧滑槽，蓝色直行','routing']]){
    assert.equal(demonstration(brief),kind);
    assert.equal(preproductionPolicy(brief,{}).physical,true);
    assert.equal(preproductionPolicy(brief,{mode:'fast'}),undefined);
  }
  assert.equal(demonstration('只用文字介绍导入后去重'),undefined);
});

test('配乐给关键事件留出空间，音高、时间和收尾保持不变',()=>{
  const {scenes}=plan(records);
  const input={duration:12,sampleRate:24000,mood:'minimal',preset:{hatGain:.1},bpm:100,
    chords:['C'],harmony:[{notes:[60,64,67,72],bass:36}],scenes,fps:30,seed:15};
  const a=arrangeStudio(input);
  const at=a.tracks[0].notes.find(n=>n.start>24000).start/24000;
  const b=arrangeStudio({...input,cues:[{at,semantic:'deduplicate'}]});
  const notes=x=>x.tracks.flatMap(t=>t.notes);
  assert.deepEqual(notes(a).map(({start,pitch})=>[start,pitch]),notes(b).map(({start,pitch})=>[start,pitch]));
  assert.ok(notes(b).some((n,i)=>n.velocity<notes(a)[i].velocity));
  assert.deepEqual(a.sections,b.sections);
});

test('实拍核对发现画面冻结或少画的输出，缺少旧版记录时不误判数值',async()=>{
  const scenes=plan(data).scenes.map(s=>({...s,startFrame:0}));
  const film={fps:30,scenePlan:{scenes}};
  const issues=[];
  await verifyPresentations(film,async()=>({values:[1,2],readings:[]}),i=>issues.push(i));
  assert.ok(issues.some(i=>i.reason.includes('相同')));
  assert.ok(issues.some(i=>i.reason.includes('不符')));
  let v=1;
  await verifyPresentations(film,async()=>({values:[0,v++]}),()=>assert.fail('没有读数不应判为缺失'));
});

const chromium=process.env.PIXELOOP_TEST_NATIVE&&(process.env.PIXELOOP_CHROMIUM||availableChromium());
test('在桌面创建和快速入口用同一套场景，实拍读取结果，尊重静音与品牌色',{skip:!chromium},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pl-study-'));
  const backend=new NativeComposition({root,chromium,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  try{
    const tools=new Map();
    registerCompositionTools({backend,install:(name,d,s,fn)=>tools.set(name,fn)});
    for(const [i,brief] of [records,query+'。片尾：立即体验',data].entries()){
      const call=tools.get(i===0?'pixeloop_create_creative':'pixeloop_create_editable');
      const made=await call({...(i===0?{kind:'film',withMusic:false,accent:'#176051'}:{}),title:'演示 '+i,brief,duration:9,fps:24});
      const path=backend.version(made.projectId,made.versionId);
      const view=await backend.read({projectId:made.projectId});
      assert.ok(view.scenes.length>0);
      if(i===0){
        assert.equal(view.creative.withMusic,false);
        assert.equal(view.creative.accent,'#176051');
      }
      const r=await inspectComposition({root:path,chromium,times:[.2,3,7.8],saveImage:async()=>null});
      assert.deepEqual(r.issues,[]);
      assert.ok(r.presentationReview?.length>=2);
      assert.ok(r.presentationReview.some(e=>e.changed>0));
    }
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});
