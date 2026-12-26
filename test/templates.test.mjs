import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dependents, manifest, normalizeInput, reviseStoryboard, storyboard, templateChecks } from '../runtime/domain.mjs';
import { templateCatalog } from '../runtime/templates.mjs';

const proposal={
  intent:'按照给定模板组织三个镜头',
  shots:Array.from({length:3},()=>({title:'展示给观众',detail:'生成的文案',intent:'衔接前后',motif:'orbit',seconds:1})),
};

function supplied(template) {
  const {title,brief,closingLine}=template.sample;
  return {
    title,brief,closingLine,templateId:template.id,templateVersion:template.version,
    templateFields:template.sample.fields,
    duration:template.duration,shotCount:template.beats.length,fps:24,palette:template.palette,soundtrack:template.soundtrack,
  };
}

test('原创模板用统一的可编辑工程入口，保留分镜职责、图形与版本',()=>{
  const templates=templateCatalog();
  assert.equal(templates.length,10);
  assert.equal(new Set(templates.map(t=>t.id)).size,templates.length);
  for (const template of templates) {
    const input=normalizeInput(supplied(template));
    const plan=storyboard(input,proposal);
    assert.equal(plan.template.version,1);
    assert.deepEqual(plan.shots.map(s=>s.beat.name),template.beats.map(beat=>beat.name));
    assert.deepEqual(plan.shots.map(s=>s.motif),template.beats.map(beat=>beat.motif));
    assert.equal(plan.shots.at(-1).end,input.duration);
    assert.deepEqual(templateChecks(input,manifest(input,plan)),[]);
  }
});

test('片尾原文跨模型草案、修订和门禁检查保持一致',()=>{
  const initial=supplied(templateCatalog().find(t=>t.id==='event-notice'));
  const input=normalizeInput(initial);
  const plan=storyboard(input,proposal);
  assert.equal(plan.shots.at(-1).detail,initial.closingLine);
  const revision=normalizeInput({...initial,edits:[{title:'另一个片头'},{},{}]});
  assert.equal(reviseStoryboard(revision,plan).shots.at(-1).detail,initial.closingLine);
  assert.throws(()=>normalizeInput({...initial,edits:[{},{},{detail:'换一个未经确认的时间'}]}),/片尾/);
  plan.shots.at(-1).detail='换一个未经确认的时间';
  assert.equal(templateChecks(input,manifest(input,plan))[0].id,'template_locked_close');
});

test('校验模板版本、镜头数和音乐短片音轨，自由创作可照常使用',()=>{
  const initial=supplied(templateCatalog().find(t=>t.id==='abstract-mv'));
  assert.throws(()=>normalizeInput({...initial,templateVersion:99}),/版本/);
  assert.throws(()=>normalizeInput({...initial,shotCount:4}),/镜头数/);
  assert.throws(()=>normalizeInput({...initial,soundtrack:'none'}),/配乐/);
  const ordinary=normalizeInput({...initial,templateId:undefined,templateVersion:undefined,soundtrack:'none'});
  assert.equal(ordinary.templateId,undefined);
  assert.deepEqual(templateChecks(ordinary,manifest(ordinary,storyboard(ordinary,proposal))),[]);
});

test('画面风格与分辨率属于全片视觉输入，和分镜模板独立',()=>{
  const initial=supplied(templateCatalog()[0]);
  const original=normalizeInput(initial);
  const display=normalizeInput({...initial,resolution:'1080p',styleId:'minimal-product'});
  const plan=storyboard(display,proposal);
  assert.deepEqual(storyboard(original,proposal),plan);
  const prior=manifest(original,plan);
  assert.deepEqual(dependents(prior,manifest(display,plan)),[[0,initial.duration*initial.fps]]);
  assert.throws(()=>normalizeInput({...initial,resolution:'2160p'}),/分辨率/);
  assert.throws(()=>normalizeInput({...initial,styleId:'unknown'}),/视觉风格/);
});

test('数字和歌词从用户字段确定，修改字段后整片重验',()=>{
  const metric=supplied(templateCatalog().find(t=>t.id==='data-milestone'));
  assert.throws(()=>normalizeInput({...metric,templateFields:{...metric.templateFields,metric:'很多次'}}),/数字与单位/);
  const first=normalizeInput(metric);
  const next=normalizeInput({...metric,templateFields:{...metric.templateFields,metric:'42 次'}});
  assert.equal(storyboard(next,proposal).shots[1].detail,'42 次');
  assert.deepEqual(dependents(manifest(first,storyboard(first,proposal)),manifest(next,storyboard(next,proposal))),[[0,8*24]]);
  const lyrics=normalizeInput(supplied(templateCatalog().find(t=>t.id==='lyric-cards')));
  const plan=storyboard(lyrics,proposal);
  assert.deepEqual(plan.shots.map(s=>s.detail),Object.values(lyrics.templateFields));
  plan.shots[0].detail='另一行';
  assert.equal(templateChecks(lyrics,manifest(lyrics,plan))[0].id,'template_locked_text');
});
