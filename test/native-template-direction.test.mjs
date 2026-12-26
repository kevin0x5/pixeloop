import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {directionProbes} from '../runtime/composition-direction.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {nativeTemplateExamples} from './fixtures/native-template-examples.mjs';

async function project(t,templateId='brand-title'){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-direction-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const backend=new NativeComposition({root});
  const tools=new Map();
  registerCompositionTools({root,backend,install:(id,description,schema,run)=>tools.set(id,run)});
  const call=(name,args)=>tools.get('pixeloop_'+name)(args,{});
  const {title,brief,fields}=nativeTemplateExamples[templateId];
  const made=await call('create_editable',{title,brief,templateId,fields,duration:8,fps:24});
  assert.equal(made.status,'template_applied');
  return {backend,call,made};
}

const opening={templateId:'event-notice',role:'opening',fields:{subject:'展览开幕'},frames:48};
const planReview={verdict:'proceed',reason:'本次分镜符合简报',reviewer:'plan-review',issues:[]};
const alternatives=[{id:'a',title:'远景',approach:'保持全景'},{id:'b',title:'特写',approach:'跟随文字'}];

test('明确替换整片可以重写旧的主体接续，局部套用仍须保留它',async t=>{
  const {backend,call,made}=await project(t,'process-explainer');
  const before=await backend.read(made);
  const receiver=before.scenes.find(scene=>scene.link.type==='match');
  assert.ok(receiver);
  const brand={templateId:'brand-title',fields:nativeTemplateExamples['brand-title'].fields};
  await assert.rejects(call('apply_template',{...made,...brand}),/替换整套/);
  await assert.rejects(call('apply_template',{...made,...brand,role:'name',applyTo:receiver.id,replaceExisting:true}),/已约定接续主体/);
  assert.equal((await backend.state(made.projectId)).versionId,made.versionId);
  const saved=await call('apply_template',{...made,...brand,replaceExisting:true});
  const current=await backend.read(saved);
  assert.deepEqual(current.scenes.map(s=>s.id),saved.sceneIds);
  assert.ok(current.scenes.every(s=>s.id.startsWith('brand-title-')));
  assert.equal(current.shotPlan.review,undefined);
});

test('已定导演方案在末尾追加后沿用原窗口，旧计划和原型回执均需重验',async t=>{
  const {backend,call,made}=await project(t);
  const dir=await backend.planDirection({...made,duration:8,from:0,to:2,goal:'读到品牌名',
    beats:[{at:1,intent:'看清品牌字标'}],cuts:[]});
  const plan=(await backend.read(made)).shotPlan;
  await backend.recordShotPlanReview(made,plan.id,planReview);
  await mkdir(backend.evidenceDir(made.projectId,made.versionId),{recursive:true});
  const prior={...made,run:'prior-sample'};
  await backend.recordPrototype(prior,dir,{verdict:'tested',shotPlanId:plan.id});
  await backend.recordPrototype(prior,dir,{verdict:'proceed',shotPlanId:plan.id},true);
  const saved=await call('apply_template',{...made,...opening});
  const current=await backend.read(saved);
  assert.deepEqual([current.direction.duration,current.shotPlan.duration,current.direction.from,current.direction.to],[10,10,0,2]);
  assert.notEqual(current.direction.id,dir.id);
  assert.equal(current.direction.prototype,undefined);
  assert.deepEqual(directionProbes(current.direction,{duration:10,fps:24},true),[]);
  await assert.rejects(backend.exportPreflight({...saved,audio:'silent'}),/分镜与简报的独立审查/);
  await backend.recordShotPlanReview(saved,current.shotPlan.id,planReview);
  await assert.rejects(backend.exportPreflight({...saved,audio:'silent'}),/动作原型的自测与独立验收/);
});

test('中间插镜重映射原镜的节拍、切点、接触与试拍窗口，保留候选拍法',async t=>{
  const {backend,call,made}=await project(t);
  const [first]=(await backend.read(made)).scenes;
  const start=first.endFrame/24;
  const dir=await backend.planDirection({...made,duration:8,from:start,to:start+2,goal:'紧随品牌字标',
    beats:[{at:0,intent:'建立'},{at:start,intent:'显露'}],cuts:[{at:start,kind:'cut',intent:'看到文字'}],
    contacts:[{at:start+.25,first:'mark',second:'word',relation:'near',distance:.1}],alternatives});
  const saved=await call('apply_template',{...made,...opening,after:first.id});
  const {direction}=await backend.read(saved);
  assert.deepEqual([direction.duration,direction.from,direction.to],[10,start+2,dir.to+2]);
  assert.deepEqual(direction.beats.map(b=>b.at),[0,start+2]);
  assert.equal(direction.cuts[0].at,start+2);
  assert.equal(direction.contacts[0].at,dir.contacts[0].at+2);
  assert.deepEqual(direction.alternatives,alternatives);
  assert.equal(direction.trials,undefined);
  assert.equal(direction.selection,undefined);
  assert.equal(directionProbes(direction,{duration:10,fps:24},true).length,2);
});

test('插在接续切点或会撑开过长的试拍窗口时原子返回，重订方案后可继续',async t=>{
  const {backend,call,made}=await project(t);
  const [first]=(await backend.read(made)).scenes;
  const start=first.endFrame/24;
  const input={...made,duration:8,from:0,to:8,goal:'看到片头到结尾',beats:[{at:1,intent:'看到起笔'}],cuts:[]};
  const insert={...made,...opening,after:first.id};
  await backend.planDirection({...input,cuts:[{at:start,kind:'carry',subject:'logo',intent:'标志位置接续'}]});
  await assert.rejects(call('apply_template',insert),/导演约定的主体接续/);
  await backend.planDirection(input);
  await assert.rejects(call('apply_template',insert),/原型审看窗口超过 8 秒/);
  assert.equal((await backend.state(made.projectId)).versionId,made.versionId);
  await backend.planDirection({...input,to:start});
  const saved=await call('apply_template',insert);
  assert.equal((await backend.read(saved)).direction.to,start);
});
