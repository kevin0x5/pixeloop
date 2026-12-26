import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readScenes,scenePage } from '../runtime/composition-scenes.mjs';
import { actionCheckpoints,normalizeShotPlan } from '../runtime/composition-production.mjs';
import { nativeTemplateList,nativeTemplateFieldsSchema,materializeNativeTemplate,recommendNativeTemplate,retimeNativeTemplatePlan } from '../runtime/composition-templates.mjs';
import { nativeTemplateExamples } from './fixtures/native-template-examples.mjs';

const make=(id,overrides={})=>{
  const {title,brief,fields}=nativeTemplateExamples[id];
  return materializeNativeTemplate({templateId:id,film:{title,fps:24,width:1280,height:720,duration:8,assets:[]},brief,fields,...overrides});
};

test('短片物理分流把帧数从开场移入真实动作，单镜插入和常规长片保留原时钟',()=>{
  const {title,fields}=nativeTemplateExamples['process-explainer'];
  const at=duration=>make('process-explainer',{film:{title,duration,fps:24,assets:[]},fields});
  const short=at(9),long=at(18);
  assert.deepEqual(short.scenes.map(s=>s.frames),[30,126,60]);
  assert.deepEqual(long.scenes.map(s=>s.frames),[114,204,114]);
  const shot=short.scenes[1];
  assert.equal(short.plan.shots[1].actionContract.actionFrame,shot.objects[0].keyframes[2].frame);
  assert.equal(short.plan.shots[1].check.frame,shot.objects[0].keyframes.at(-1).frame);
  assert.equal(make('process-explainer',{role:'steps'}).scenes[0].frames,192);
});

test('十种模板与三十个单独镜头通过正式的原生场景、分镜和渲染页面编译',async()=>{
  const catalog=nativeTemplateList();
  assert.equal(catalog.length,10);
  const fingerprints=new Set();
  for(const t of catalog){
    assert.ok(t.fields.every(f=>nativeTemplateFieldsSchema.properties[f.key]));
    assert.equal(recommendNativeTemplate(t.name)?.templateId,t.id);
    for(const role of [undefined,...t.roles.map(r=>r.id)]){
      const options=role?{role,sceneId:'inserted-shot'}:{};
      const doc=make(t.id,options);
      const {fps,duration}=doc.plan;
      const compiled=await readScenes('.', {...doc,duration},fps);
      assert.equal(compiled.scenes.at(-1).endFrame,192);
      assert.deepEqual(doc.plan,normalizeShotPlan(doc.plan));
      assert.deepEqual(doc.plan.shots.map(s=>s.id),doc.scenes.map(s=>s.id));
      assert.equal(compiled.scenes.length,role?1:t.roles.length);
      assert.deepEqual(doc.checks.map(c=>c.sceneId),doc.scenes.map(s=>s.id));
      if(role)assert.equal(compiled.scenes[0].id,'inserted-shot');
      else fingerprints.add(createHash('sha256').update(JSON.stringify(doc.scenes.map(s=>[s.layout,s.motion,s.rhythm?.style,s.operation?.phase,s.blockId]))).digest('hex'));
      const page=scenePage({scenePlan:compiled,width:1280,height:720,fps});
      assert.match(page,/window\.pixeloopFrame/);
    }
  }
  assert.equal(fingerprints.size,10);
});

test('参数改动实际改变同一主体、截图或读数，单镜只要求该角色需要的文案',()=>{
  const first=make('feature-workflow');
  const changed=make('feature-workflow',{fields:{...nativeTemplateExamples['feature-workflow'].fields,
    subject:'工单列表',before:'未筛选',action:'只看待处理',after:'仅剩待处理的工单'}});
  assert.ok(changed.scenes.every(s=>s.operation.subject==='工单列表'));
  assert.deepEqual(changed.scenes.map(s=>s.operation.phase),['before','action','after']);
  assert.notDeepEqual(first.scenes,changed.scenes);
  const [c]=actionCheckpoints(changed.plan);
  assert.equal(c.subject,'工单列表');
  assert.equal(c.cause,'未筛选');
  assert.ok(c.beforeAt<c.actionAt&&c.actionAt<c.resultAt);
  const lyric=make('lyric-cards',{role:'line2',fields:{line2:'只此一句'}});
  assert.equal(lyric.scenes[0].title,'只此一句');
  assert.equal(lyric.scenes[0].rhythm.section,'develop');
  assert.equal(make('data-milestone',{fields:{subject:'周访问量',metric:'1,289 人次',context:'仅统计周一至周五'}}).scenes[1].title,'1,289 人次');
  assert.throws(()=>make('data-milestone',{fields:{subject:'周访问量',context:'仅统计周一至周五'}}),e=>e.missingFields.join(',')==='metric');
  assert.throws(()=>make('data-milestone',{fields:{subject:'周访问量',metric:'很多次',context:'周一'}}),/数字和单位/);
  assert.throws(()=>make('product-pitch',{fields:{...nativeTemplateExamples['product-pitch'].fields,resultAsset:'assets/fake.png'}}),/先导入/);
});

test('强名称命中才推荐，同时出现两种格式、普通动作或明确自由创作时交还导演',()=>{
  for(const text of ['一只手拿起箱子','做一条短片','自由创作，里面有一次功能演示','前后对比与活动预告各一段','','一束光慢慢向上']){
    assert.equal(recommendNativeTemplate(text),null);
  }
  assert.equal(recommendNativeTemplate('请以几何动画演示从聚拢到扩散')?.templateId,'geometric-story');
});

test('流程仅在明确提供设备时使用分流，接收单镜不依赖上镜，分流对象有可查的三时点',async()=>{
  const routed=make('process-explainer');
  assert.equal(routed.scenes[2].transition,'match');
  assert.equal(routed.scenes[1].objects[0].id,routed.scenes[2].objects[0].id);
  assert.equal(actionCheckpoints(routed.plan)[0].subject,'待还图书');
  const example=nativeTemplateExamples['process-explainer'].fields;
  const ball=make('process-explainer',{fields:{...example,route:{...example.route,label:'蓝色校准球',kind:'ball',color:'#327cb8'}}});
  assert.deepEqual(ball.scenes.slice(1).map(s=>s.objects[0].color),['#327cb8','#327cb8']);
  assert.equal(make('process-explainer',{role:'result'}).scenes[0].transition,'cut');
  const procedural=make('process-explainer',{fields:{subject:'读书笔记',before:'选好一段文字',steps:['摘录原文','写下观察'],after:'笔记包含摘录和观察'}});
  assert.equal(procedural.scenes[1].blockId,'item-reveal');
  assert.deepEqual(procedural.scenes[1].lines,['摘录原文','写下观察']);
  await readScenes('.', {...procedural,duration:8},24);
});

test('节奏改变镜长后验收点仍在相应分段内，文本目标保留',()=>{
  const lyric=make('lyric-cards');
  const remapped=retimeNativeTemplatePlan(lyric.plan,lyric.scenes.map((s,i)=>({...s,frames:[40,75,77][i]})));
  assert.deepEqual(remapped.shots.map(s=>s.endFrame),[40,115,192]);
  assert.ok(remapped.shots.every(s=>s.check.frame<s.frames&&s.check.throughFrame===s.frames-1));
  assert.equal(remapped.shots[0].check.evidence,'text');
  assert.throws(()=>retimeNativeTemplatePlan(lyric.plan,lyric.scenes.toReversed()),/编号或帧数/);
});
