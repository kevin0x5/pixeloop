import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {readTimeline} from '../runtime/composition-render.mjs';

const keys=({projectId,versionId,revision})=>({projectId,versionId,revision});
async function studio(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-planned-template-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const python=process.env.PIXELOOP_NUMPY_PYTHON??(existsSync('/opt/anaconda3/bin/python3')?'/opt/anaconda3/bin/python3':'python3');
  const backend=new NativeComposition({root:join(root,'films'),ffmpeg:'ffmpeg',ffprobe:'ffprobe',python});
  const tools=new Map();
  registerCompositionTools({root,backend,install:(id,description,schema,run)=>tools.set(id,run)});
  const call=(name,args)=>tools.get('pixeloop_'+name)(args,{agent:{session:{id:'draft-test',header:{cwd:root}}}});
  const created=await call('create_editable',{title:'窗前的光',brief:'先有路灯，接着出现一个名字，最后天亮。',duration:6,fps:30});
  return {root,backend,call,created};
}
const ids=['opening','middle','closing'];
const titles=['看到路灯','出现名字','天亮'];
const shots=ids.map((id,i)=>({id,title:titles[i],frames:48,goalIds:['story'],action:titles[i],outcome:titles[i],
  handoff:titles[i+1]??'停住',check:{frame:42,expect:titles[i]}}));
const plan={duration:6,fps:24,goals:[{id:'story',intent:'从夜里讲到天亮'}],shots};
const manual=i=>({id:ids[i],title:titles[i],layout:'title',frames:48});
const name={templateId:'brand-title',role:'name',applyTo:'middle',fields:{brandName:'灯下工作室'}};

test('未落盘分镜可读出槽位草稿，与自编镜一次成片；草稿、失败与过期提交不改审查状态',async t=>{
  const {backend,call,created}=await studio(t),ref=keys(created);
  const planned=await call('plan_shots',{...ref,...plan,working:['opening']});
  await backend.recordShotPlanReview(ref,planned.id,{verdict:'proceed',reason:'符合简报',issues:[],reviewer:'reviewer'});
  const original=await backend.state(ref.projectId);
  await assert.rejects(call('apply_template',{...ref,templateId:'brand-title',fields:{brandName:'灯下工作室',closingLine:'再见'}}),/明确替换整套分镜/);
  const draft=await call('apply_template',{...ref,...name});
  assert.equal(draft.status,'planned_shot_draft');
  assert.deepEqual(draft.slot,{startFrame:48,endFrame:96,fps:24});
  assert.deepEqual([draft.scene.id,draft.scene.frames,draft.scene.title],['middle',48,'灯下工作室']);
  assert.deepEqual(await backend.state(ref.projectId),original);
  await assert.rejects(call('save_scenes',{...ref,scenes:[manual(2)],templateShots:[draft.templateShot]}),/尚缺计划镜头/);
  await assert.rejects(call('save_scenes',{...ref,scenes:[{...manual(0),frames:47},manual(2)],templateShots:[draft.templateShot]}),/48 帧/);
  assert.deepEqual(await backend.state(ref.projectId),original);
  await call('plan_shots',{...ref,...plan,shots:shots.map((s,i)=>i===0?{...s,outcome:'路灯亮起'}:s)});
  const other=[manual(2),manual(0)];
  await assert.rejects(call('save_scenes',{...ref,scenes:other,templateShots:[draft.templateShot]}),/重新取得模板镜头草稿/);
  const updated=await call('apply_template',{...ref,...name});
  const saved=await call('save_scenes',{...ref,scenes:other,templateShots:[updated.templateShot]});
  const current=await backend.read(saved);
  assert.deepEqual(current.scenes.map(s=>[s.id,s.startFrame,s.endFrame]),[['opening',0,48],['middle',48,96],['closing',96,144]]);
  assert.equal(current.scenes[1].title,draft.scene.title);
  assert.equal(current.shotPlan.shots[0].outcome,'路灯亮起');
  assert.equal(current.templateUses.middle.role,'name');
  assert.deepEqual(current.shotPlan.authored,ids);
  assert.equal(current.shotPlan.review,undefined);
  assert.equal(current.fps,24);
  await assert.rejects(backend.exportPreflight({...saved,audio:'silent'}),/分镜与简报的独立审查/);
});

test('保留已落盘首镜和整片音轨，在最终第二镜的位置分析真实配乐',async t=>{
  const {backend,call,created,root}=await studio(t);
  // The first two seconds are silent. Analysis at zero instead of the actual slot must fail.
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=f=320:d=4','-af','adelay=2000:all=1',join(root,'theme.wav')]);
  const imported=await call('import_media',{projectId:created.projectId,path:'theme.wav'});
  const ref=keys({...created,...imported});
  const raw=JSON.parse((await call('read_editable',{projectId:ref.projectId,path:'composition.json'})).file.content);
  raw.fps=24;raw.audio=[{id:'original',src:imported.path,role:'music',start:0,gain:1}];
  const soundtrack=await call('save_editable',{...ref,files:[{path:'composition.json',content:JSON.stringify(raw)}],summary:'放置整片音乐'});
  const started=await call('save_scenes',{...keys(soundtrack),scenes:[manual(0)]});
  const first=(await backend.read(started)).scenes[0];
  await call('plan_shots',{...keys(started),...plan});
  const draft=await call('apply_template',{...keys(started),templateId:'lyric-cards',role:'line2',applyTo:'middle',
    fields:{line2:'街灯照亮路口'},musicPath:imported.path});
  assert.equal(draft.status,'planned_shot_draft');
  assert.equal(draft.scene.rhythm.sync,undefined);
  const closed=await call('save_scenes',{...keys(started),templateShots:[draft.templateShot],scenes:[manual(2)]});
  const film=await readTimeline(backend.version(closed.projectId,closed.versionId));
  assert.deepEqual(film.scenePlan.scenes[0],first);
  const sync=film.scenePlan.scenes[1].rhythm.sync;
  assert.deepEqual([sync.first,sync.last,sync.trackId,sync.start,sync.src],[48,96,'original',0,imported.path]);
  assert.deepEqual(film.audio.map(t=>t.src),[imported.path]);
  assert.equal(film.musicIssues,undefined);
  assert.equal(closed.timing[0].sections[0].from,2);
});
