import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {createDesktopActions} from '../runtime/desktop-actions.mjs';
import {creationFormat} from '../runtime/native-template-application.mjs';
import {Store} from '../runtime/store.mjs';
import {availableChromium,inspectComposition} from '../runtime/composition-render.mjs';

const product={subject:'候补申请',before:'未提交',action:'加入候补',after:'已登记候补'};
async function studio(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-template-entry-'));
  const backend=new NativeComposition({root:join(root,'compositions')});
  const store=new Store(root),actions=createDesktopActions(store,{kick(){}});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  const tools=new Map();
  registerCompositionTools({root,store,backend,install:(id,description,schema,fn)=>tools.set(id,fn)});
  const call=(name,args,session)=>tools.get('pixeloop_'+name)(args,session?{agent:{session:{id:session}}}:{});
  const readJson=async id=>JSON.parse((await backend.read({projectId:id,path:'composition.json'})).file.content);
  return {root,backend,actions,call,readJson};
}
const ref=({projectId,revision,versionId})=>({projectId,revision,versionId});

test('真实新创作使用简报和选择；缺少的结果向同一工程补交，重复请求沿用现有版本',async t=>{
  const {call,actions,readJson,backend}=await studio(t);
  actions.settings('work',{title:'我的排练室',aspectRatio:'4:5',nativeStyle:'ink',nativeDomain:'training',templateMode:'auto'});
  const request={title:'候补',brief:'做一个10秒短片，点击界面上的按钮加入候补，横轴为时间。720p，24 fps。'};
  const first=await call('create_editable',request,'work');
  assert.equal(first.status,'needs_fields');assert.equal(first.template.id,'feature-workflow');
  assert.ok(first.missingFields.includes('after'));
  const attempt=await call('apply_template',{...ref(first),fields:{...product,after:'未提交'}},'work').then(()=>null,e=>e);
  assert.match(attempt.message,/不同状态/);
  assert.equal((await backend.state(first.projectId)).versionId,first.versionId);
  const applied=await call('apply_template',{...ref(first),fields:product},'work');
  assert.equal(applied.needsPlanReview,true);
  const value=await readJson(first.projectId);
  assert.deepEqual([value.width,value.height,value.fps,value.duration],[720,900,24,10]);
  assert.deepEqual([value.domain,value.brand.style],['training','ink']);
  assert.equal(value.scenes[1].operation.after,product.after);
  const replay=await call('create_editable',request,'work');
  assert.equal(replay.projectId,first.projectId);assert.equal(replay.versionId,applied.versionId);
  assert.equal(replay.status,'existing_cut');
  actions.settings('other',{templateMode:'free'});
  const free=await call('create_editable',{...request,fields:product},'other');
  assert.equal((await readJson(free.projectId)).scenes,undefined);
});

test('有附件的手选模板先读来源；自由与模糊简报均能正常建档',async t=>{
  const {root,backend,actions,call,readJson}=await studio(t);
  const source=join(root,'门厅.md');
  await writeFile(source,'展览：纸的折痕。凭预约号入场。');
  await backend.stageSource('session','门厅.md',source);
  actions.settings('session',{templateId:'event-notice',templateVersion:1});
  const request={title:'展览',brief:'依资料制作介绍，保留进场条件。',fields:{subject:'纸的折痕',highlight:'纸艺交流',closingLine:'凭预约号入场'}};
  const pending=await call('create_editable',request,'session');
  assert.equal(pending.status,'bind_sources');assert.equal(pending.sources.length,1);
  assert.equal((await readJson(pending.projectId)).scenes,undefined);
  const sourceId=pending.sources[0].id;
  const material=await call('read_source',{projectId:pending.projectId,sourceId});
  assert.match(material.units[0].text,/凭预约号入场/);
  const sourced=quote=>({...ref(pending),fields:{...request.fields,refs:[{source:sourceId,unit:1,quote}]}});
  await assert.rejects(call('apply_template',sourced('免费入场')),/摘录/);
  const applied=await call('apply_template',sourced('凭预约号入场'));
  assert.equal((await readJson(applied.projectId)).scenes.at(-1).refs[0].quote,'凭预约号入场');
  const free=await call('create_editable',{title:'落叶',brief:'一片叶子慢慢落下，停在湖边。'});
  assert.equal((await readJson(free.projectId)).scenes,undefined);
  const option=await call('templates',{templateId:'process-explainer'});
  assert.ok(option.template.fields.find(f=>f.key==='route').schema.properties.fixture.enum.includes('shelf'));
});

test('单镜复用保留原位时钟、其他镜头及工程历史；独立证据不能随模板继承',async t=>{
  const {call,readJson,backend}=await studio(t);
  const made=await call('create_editable',{title:'候补',brief:'做一个9秒的功能演示。',fields:product});
  const original=await readJson(made.projectId);
  const replace={...ref(made),templateId:'brand-title',role:'name',applyTo:original.scenes[0].id,fields:{brandName:'夜间排练室'}};
  const updated=await call('apply_template',replace);
  const after=await readJson(made.projectId);
  assert.deepEqual(after.scenes.slice(1),original.scenes.slice(1));
  assert.equal(after.scenes[0].frames,original.scenes[0].frames);
  assert.equal(after.scenes[0].id,original.scenes[0].id);
  assert.equal(after.templateUses[after.scenes[0].id].role,'name');
  await assert.rejects(call('apply_template',replace),/VERSION_CONFLICT/);
  const insert={templateId:'brand-title',role:'name',fields:{brandName:'尾标'}};
  const one=await call('apply_template',{...ref(updated),...insert});
  const two=await call('apply_template',{...ref(one),...insert});
  assert.notEqual(one.sceneIds[0],two.sceneIds[0]);
  const last=await backend.read({projectId:made.projectId});
  assert.ok(last.shotPlan.shots.filter(s=>s.check.question).length<=2);
  assert.equal(last.shotPlan.review,undefined);
  await assert.rejects(call('apply_template',{...ref(two),templateId:'feature-workflow',fields:product}),/替换整套/);
});

test('分镜时间点不冒充交付时长',()=>{
  assert.equal(creationFormat('做一支10秒短片，第2秒出现标志，片尾保持3秒。').duration,10);
  assert.equal(creationFormat('第2秒出现标志。').duration,undefined);
  assert.deepEqual(creationFormat('片长 12 秒。第 3 秒出现标志。1080p24，手机 9：16'),{duration:12,fps:24,resolution:'1080p',aspectRatio:'9:16'});
});

test('歌词与明确的物理动作并存时只建议复用一镜；创作意图优先于导演推荐',async t=>{
  const {call,readJson}=await studio(t);
  const guide=await call('create_editable',{title:'机械短片',brief:'做一支歌词视频。一个机器人转身接住来件，歌词随拍切换。',
    fields:{line1:'向左',line2:'向右',line3:'站稳'}});
  assert.equal(guide.status,'shot_suggestion');
  assert.match(guide.template.pictureRequirement,/机器人转身接住/);
  assert.equal((await readJson(guide.projectId)).scenes,undefined);
  const explicit=await call('create_editable',{title:'轻舟',brief:'不用模板，写一个轻舟渡河的故事。',
    templateId:'feature-workflow',fields:product});
  assert.equal((await readJson(explicit.projectId)).scenes,undefined);
});

test('手机全屏模板使用真实的竖幅画布，读数和单位在手机上可读',{skip:!process.env.PIXELOOP_TEST_NATIVE},async t=>{
  const {backend,call,readJson}=await studio(t);
  const made=await call('create_editable',{title:'借阅',brief:'做一个9:16的单指标数据故事，720p24。',
    fields:{subject:'本周借阅',metric:'128 人次',context:'本周馆内登记'}});
  assert.equal(made.status,'template_applied');
  const raw=await readJson(made.projectId);
  assert.deepEqual([raw.width,raw.height,raw.fps],[720,1280,24]);
  const middle=(raw.scenes[0].frames+Math.floor(raw.scenes[1].frames/2))/24;
  const proof=await inspectComposition({root:backend.version(made.projectId,made.versionId),chromium:availableChromium(),
    times:[middle],saveImage:async()=>null});
  assert.ok(proof.samples.some(sample=>sample.text.some(line=>line.includes('128'))));
  assert.deepEqual(proof.phoneReview.small,[]);
});

test('动作型简报即使从快速工具进入也保留用户格式并交给可编辑工程，不自动完成文字片',async t=>{
  const {call,readJson}=await studio(t);
  for(const brief of ['零件从滑轨滚过，探头亮起，拨杆转向，小零件落入收集盒。',
    '清晨的厨房，热水注入茶壶，茶汤流入玻璃杯。','学生调头穿过大厅，赶上下一班车。','做一段 3D 动画，精密仪表的表针转动。']){
    const job=await call('create_creative',{kind:'film',title:'过程',brief,duration:10,fps:24,aspectRatio:'9:16',withMusic:false});
    assert.equal(job.route,'editable');
    assert.match(job.next,/actionContract|GLB/);
    assert.equal(job.creativePreferences.withMusic,false);
    assert.equal(job.settings.duration,10);
    assert.equal(job.settings.fps,24);
    assert.equal(job.settings.aspectRatio,'9:16');
    assert.equal(job.settings.mode,'verified');
    assert.equal((await readJson(job.projectId)).scenes,undefined);
  }
  const simple=await call('create_creative',{kind:'film',title:'开幕式',brief:'纯文字排版，介绍这次扣篮比赛的时间与地点。',withMusic:false});
  assert.ok((await readJson(simple.projectId)).scenes.length);
});
