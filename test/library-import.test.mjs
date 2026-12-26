import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { exportCommunityTemplate, identifyImport } from '../runtime/composition-interop.mjs';
import { supportsSvgStory } from '../runtime/svg-story-picture.mjs';

test('作品库识别剧本不落库，导入第一版就是可编辑镜头',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-import-'));
  const library=new NativeComposition({root});
  t.after(async()=>{await library.close();await rm(root,{recursive:true,force:true});});
  const text={kind:'auto',filename:'山里的清晨.TXT',content:'\uFEFF风从松林穿过\r\n\r\n开窗，听第一声鸟鸣\r\n雾气散开了'};
  const summary=await library.importExternal({...text,previewOnly:true});
  assert.equal(summary.title,'山里的清晨');
  assert.equal(summary.shots,3);
  assert.equal(summary.duration,9);
  assert.equal(summary.content,undefined);
  assert.deepEqual(await library.list(),[]);
  const project=await library.read(await library.importExternal(text));
  assert.equal(project.history.length,1);
  assert.equal(project.format.duration,summary.duration);
  assert.deepEqual(project.scenes.map(s=>[s.title,s.frames]),[['风从松林穿过',90],['开窗，听第一声鸟鸣',90],['雾气散开了',90]]);
  assert.equal(project.canExportSvg,true);
  const md=await library.read(await library.importExternal({kind:'auto',filename:'draft.md',
    content:'# 窗外的雨\n### Shot 1 (0-2s): 看雨\n### Shot 2 (2-6s): 听雨'}));
  assert.equal(md.title,'窗外的雨');
  assert.deepEqual(md.scenes.map(s=>s.frames),[60,120]);
  assert.equal(md.format.duration,6);
  for(const [filename,content] of [['空白.txt',' '],['只有标题.md','# 旅途'],['错误.json','{}'],['剧本.txt','\0内容'],['画面.txt','<html>'],['太长.txt','一行\n'.repeat(61)]]){
    await assert.rejects(library.importExternal({kind:'auto',filename,content}));
  }
  assert.equal((await library.list()).length,2);
});

test('区分纯文字和含网页代码的文件，空模板及错误内容不得静默导入',()=>{
  const html='<html><title>海风</title><body data-duration="4">白帆</body></html>';
  const movie=identifyImport(html,'海.html');
  assert.equal(movie.executable,true);
  assert.equal(movie.title,'海风');
  const template={schema:'pixeloop-template/v1',name:'海边',html};
  for(const scenes of [undefined,[],{length:1}]){
    assert.equal(identifyImport(JSON.stringify({...template,scenes}),'模板.json').executable,true);
  }
  assert.equal(identifyImport(JSON.stringify({...template,scenes:[{title:'天光'}]}),'模板.json').executable,false);
  assert.throws(()=>identifyImport('{','模板.json'),/不完整/);
  assert.throws(()=>identifyImport('x'.repeat(81),'稿件.txt'),/80/);
  assert.throws(()=>identifyImport('没有画面','空白.html'),/网页/);
});

test('不在作品详情提供无法输出的矢量格式',()=>{
  const film={scenePlan:{scenes:[{title:'船',layout:'title'}]}};
  assert.equal(supportsSvgStory(film),true);
  assert.equal(supportsSvgStory({...film,frameMode:'replay'}),false);
  assert.equal(supportsSvgStory({...film,soundBindings:[{}]}),false);
  for(const scene of [null,{layout:'model3d'},{objects:[{kind:'custom'}]},{asset:'movie.mp4'}]){
    assert.equal(supportsSvgStory({scenePlan:{scenes:[scene]}}),false);
  }
  assert.equal(supportsSvgStory({}),false);
});

test('本地模板再次导入还原开场插画，失败不会增加空白作品',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-template-'));
  const library=new NativeComposition({root});
  t.after(async()=>{await library.close();await rm(root,{recursive:true,force:true});});
  const film=await library.createCreative({kind:'film',title:'山间咖啡',brief:'清晨手冲，从研磨到第一滴咖啡',duration:8,withMusic:false});
  const dir=library.version(film.projectId,film.versionId);
  const template=await exportCommunityTemplate(dir,await library.state(film.projectId));
  const asset=template.scenes[0].asset;
  assert.equal(asset,'assets/opening-coffee.svg');
  const open=source=>library.importExternal({kind:'auto',filename:'咖啡.json',content:JSON.stringify(source)});
  const restored=await open(template);
  const view=await library.read(restored);
  assert.equal(view.scenes[0].asset,asset);
  assert.ok(!view.templateNeedsAssets);
  assert.deepEqual(await readFile(join(dir,asset)),await readFile(join(library.version(restored.projectId,restored.versionId),asset)));
  await assert.rejects(open({...template,scenes:[{...template.scenes[0],asset:'assets/missing.png'}]}),/没有附带/);
  await assert.rejects(open({...template,scenes:[{...template.scenes[0],frames:-1}]}));
  assert.equal((await library.list()).length,2);
  assert.equal((await readdir(root)).some(name=>name.startsWith('.import-')),false);
});
