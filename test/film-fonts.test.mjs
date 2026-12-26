import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {filmFontCSS,filmFonts,readTypefaces,requestedTypefaces} from '../runtime/film-fonts.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {kitClientScript} from '../runtime/composition-kit.mjs';
import {scenePage} from '../runtime/composition-scenes.mjs';
import {readTimeline,withCompositionPage,closeCompositionBrowsers,availableChromium} from '../runtime/composition-render.mjs';

const choose=brief=>requestedTypefaces(brief,undefined,{create:true});
const mixed={title:'serif',caption:'sans'};
test('title and subtitle direction is independent of order, script and wording',()=>{
  for(const txt of ['标题用宋体，字幕用黑体','用宋体标题和黑体字幕','标题用思源宋体，字幕换成无衬线体',
    'Use a serif title and sans-serif captions','标题改成宋体字幕用黑体','用宋体做标题，字幕用黑体'])assert.deepEqual(choose(txt),mixed,txt);
  assert.deepEqual(choose('全片用仿宋体，标题用圆黑体'),{title:'rounded',caption:'fangsong',body:'fangsong'});
  assert.deepEqual(requestedTypefaces('把标题从宋体改成“楷体”',mixed),{title:'kai',caption:'sans'});
  assert.deepEqual(requestedTypefaces('只改标题，换成手写体',mixed),{title:'hand',caption:'sans'});
  assert.deepEqual(requestedTypefaces('标题不要黑体，改成楷体',mixed),{title:'kai',caption:'sans'});
  assert.deepEqual(requestedTypefaces('字幕恢复默认字体',mixed),{title:'serif'});
  assert.equal(requestedTypefaces('恢复默认字体',mixed),undefined);
  assert.deepEqual(mixed,{title:'serif',caption:'sans'});
});

test('genre choices are for new work only. Do not style quoted text or guesses about a subject',()=>{
  for(const [brief,title] of [['自然纪录片','serif'],['古诗词赏析','kai'],['旅行日记','hand'],['儿童绘本','rounded'],['软件教程','sans']]){
    assert.deepEqual(choose(brief),{title});
    assert.deepEqual(requestedTypefaces(brief,mixed),mixed);
  }
  assert.deepEqual(choose('儿童绘本，标题用黑体'),{title:'sans'});
  for(const txt of ['片名《宋体和黑体》','解释黑体辐射','介绍仿宋体的历史','讲解宋体和黑体的区别',
    '不要用宋体','字幕不改成楷体','片名写“标题用宋体”','不要手账风','拍一只鸟'])assert.equal(choose(txt),undefined,txt);
});

test('film font IDs are validated before reaching markup or code helpers',()=>{
  for(const spec of ['serif',null,[],{title:['sans']},{caption:'constructor'},{body:'inherit; color:red'},{weight:500}])
    assert.throws(()=>readTypefaces(spec),/字体/);
  assert.equal(filmFontCSS(), '');
  const win={};
  new Function('window',kitClientScript(720,1280,null,'master',[],24,mixed))(win);
  const K=win.pixeloopKit;
  assert.ok(Object.isFrozen(K.fonts));
  assert.match(K.fonts.title,/Songti SC/);
  assert.match(K.fonts.caption,/PingFang SC/);
  assert.match(K.ui.kineticLockup({headline:'在海边'}),/Songti SC/);
  assert.equal(K.craft.typography.stacks.display,K.fonts.title);
  assert.equal(new Set(['sans','serif','kai','fangsong','rounded','hand'].map(title=>filmFonts({title}).title)).size,6);
});

async function project(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-type-'));
  const backend=new NativeComposition({root,prepareNarration:()=>assert.fail('unexpected TTS')});
  t.after(async()=>{await backend.close();await rm(root,{recursive:true,force:true});});
  const first=await backend.create({title:'同一片海',brief:'标题用宋体，字幕用黑体',options:{duration:4,fps:24}});
  const folder=p=>backend.version(p.projectId,p.versionId);
  const source=async p=>JSON.parse(await readFile(join(folder(p),'composition.json'),'utf8'));
  return {backend,first,folder,source};
}

test('one-role revision versions the cut and leaves the source, timing, audio and other roles alone',async t=>{
  const {backend,first,folder,source}=await project(t);
  const saved=await backend.saveScenes({...first,scenes:[{id:'a',title:'月升',frames:96,caption:'海面被月光照亮'}]});
  const base=await source(saved);
  assert.deepEqual(base.typefaces,mixed);
  const change=await backend.updateRequirements({...saved,feedback:'标题换成楷体，其他不变'});
  assert.equal(change.typefacesChanged,true);
  assert.deepEqual(await source(change),{...base,typefaces:{...mixed,title:'kai'}});
  assert.deepEqual(await source(saved),base);
  const film=await readTimeline(folder(change));
  assert.match(scenePage(film),/Kaiti SC/);
  assert.equal((await backend.read(change)).typefaces.title,'kai');
  const repeated=await backend.updateRequirements({...change,feedback:'标题换成楷体，其他不变'});
  assert.equal(repeated.versionId,change.versionId);
  const revert=await backend.updateRequirements({...change,feedback:'恢复默认字体'});
  assert.equal((await source(revert)).typefaces,undefined);
});

test('an authored replacement clock retains role settings and rejects CSS strings',async t=>{
  const {first,backend,source}=await project(t);
  const file=spec=>({path:'composition.json',content:JSON.stringify({width:720,height:1280,duration:4,fps:24,...spec})});
  const changed=await backend.save({...first,summary:'更新时长',files:[file({})]});
  assert.deepEqual((await source(changed)).typefaces,mixed);
  await assert.rejects(backend.save({...changed,summary:'无效',files:[file({typefaces:{title:'url(bad)'}})]}),/字体/);
});

test('native authored films apply type to marked titles and subtitles without changing code samples',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
    const {folder,first}=await project(t);
    const root=folder(first),film=await readTimeline(root);
    await writeFile(join(root,'index.html'),'<!doctype html><html><head></head><body><h1>月升</h1><div data-pixeloop-caption>潮起</div><code>12</code><script>window.pixeloopFrame=()=>{}</script></body></html>');
    t.after(closeCompositionBrowsers);
    await withCompositionPage({root,film,chromium:availableChromium()},async({evaluate})=>{
      const [title,subtitle,code]=await evaluate("['h1','[data-pixeloop-caption]','code'].map(q=>getComputedStyle(document.querySelector(q)).fontFamily)");
      assert.match(title,/Songti SC/);
      assert.match(subtitle,/PingFang SC/);
      assert.match(code,/monospace/);
    });
  });
