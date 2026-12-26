import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDesktopActions } from '../runtime/desktop-actions.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { Invalid, reviseShot } from '../runtime/domain.mjs';
import { NativeComposition, coverSample, renderWithRecovery } from '../runtime/native-composition.mjs';
import { revisionWindows } from '../runtime/composition-production.mjs';
import { Store } from '../runtime/store.mjs';

test('桌面简报可直接起稿，粗剪确认绑定版本且不修改来源工程',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-desktop-'));
  const store=new Store(root);
  try{
    const queue={kick(){}};
    const actions=createDesktopActions(store,queue);
    const {id}=actions.draft({brief:'请做一条 8 秒短片，介绍活动报名。'});
    const created=store.get(id);
    assert.equal(created.input.duration,8);
    assert.equal(created.input.reviewStoryboard,true);
    const gen=store.start(id);
    const original={shots:[{id:'shot-01',start:0,end:2,title:'起点'},{id:'shot-02',start:2,end:8,title:'报名'}]};
    store.save(id,gen,'plan',original);
    store.save(id,gen,'rough',{digest:'draft-v1'});
    store.move(id,gen,'review');
    assert.throws(()=>store.approveStoryboard(id,'draft-v2'),/版本/);
    store.approveStoryboard(id,'draft-v1');
    assert.equal(store.get(id).state,'queued');
    assert.equal(store.checkpoint(id,'storyboardApproval').digest,'draft-v1');
    assert.throws(()=>store.approveStoryboard(id,'draft-v1'),/版本/);
    const next=store.get(actions.revise(id,{shotId:'shot-02',direction:'把行动提示缩短'}).id);
    assert.equal(next.parent_id,id);
    assert.equal(next.input.shotId,'shot-02');
    assert.equal(next.input.reviewStoryboard,true);
    const revised=reviseShot(original,{shots:[{id:'shot-01',start:0,end:4,title:'不在范围'},
      {id:'shot-02',start:4,end:8,title:'短提示'}]},'shot-02');
    assert.deepEqual(revised.shots,[original.shots[0],{id:'shot-02',start:2,end:8,title:'短提示'}]);
    assert.deepEqual(store.checkpoint(id,'plan'),original);
  }finally{store.close();await rm(root,{recursive:true,force:true});}
});

test('自由创作的品牌三色能保存并重开，模板继续使用自己的命名色板',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-settings-colors-'));
  const store=new Store(root),actions=createDesktopActions(store,{kick(){}});
  try{
    const palette={surface:'#153955',text:'#f5f5ef',accent:'#ebad72'};
    actions.settings('session-brand',{brandPalette:palette});
    assert.deepEqual(actions.settings('session-brand').brandPalette,palette);
    const job=actions.draft({brief:'制作 4 秒的活动说明',session:'session-brand'});
    assert.equal(store.get(job.id).input.palette,'cobalt');
  }finally{store.close();await rm(root,{recursive:true,force:true});}
});

test('桌面网关限定路径、拒绝跨站和无意图写入',async()=>{
  const gateway=desktopFetch({ready:Promise.resolve('http://127.0.0.1:1'),token:'mock-only'});
  function call(route,options){
    return gateway(new Request('http://dsh.internal/api/pixeloop/desktop?'+new URLSearchParams({route}),options));
  }
  assert.equal((await call('/api/draft',{method:'POST',body:'{}'})).status,403);
  assert.equal((await call('/api/jobs',{headers:{'sec-fetch-site':'cross-site'}})).status,403);
  assert.equal((await call('//outside.example/api/jobs')).status,404);
  assert.equal((await call('/api/jobs',{method:'POST',headers:{'x-pixeloop-intent':'studio'},body:'{}'})).status,404);
  const composition='/api/compositions/83d29a6f-16e5-4df1-9683-7a0e095c465f';
  assert.equal((await call(composition+'/continue-review',{method:'POST',headers:{'x-pixeloop-intent':'studio'},body:'{}'})).status,404);
  for(const action of ['render','av-cue','av-review','track-gain','prototype-played','prototype-decision']){
    const route=`${composition}/${action}`;
    assert.equal((await call(route,{method:'POST',body:'{}'})).status,403);
    assert.equal((await call(route,{method:'POST',headers:{'sec-fetch-site':'cross-site','x-pixeloop-intent':'studio'},body:'{}'})).status,403);
    assert.equal((await call(route)).status,404);
    assert.equal((await call(route,{method:'POST',headers:{'x-pixeloop-intent':'studio'},body:'{}'})).status,503);
  }
  assert.equal((await call('/api/jobs')).status,503);
});

test('早期镜头的自测和独立验收可在全片事件窗口之外读取',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-shot-events-'));
  const store=new Store(root);
  try{
    const actions=createDesktopActions(store,{kick(){}});
    const {id}=actions.draft({brief:'做一条从第一幕走到第二幕的短片。'});
    const gen=store.start(id);
    store.event(id,gen,{phase:'test-pass',scope:'shot-01/0',text:'作者自测通过'});
    store.event(id,gen,{phase:'verify-pass',scope:'shot-01',text:'整镜独立验收通过'});
    for(let i=0;i<121;i++)store.event(id,gen,{phase:'test-pass',scope:'shot-02',text:'其他镜头的事件'});
    assert.ok(!store.progress(id,0,true).events.some(event=>event.scope.startsWith('shot-01')));
    assert.deepEqual(store.shotEvents(id,'shot-01').map(event=>event.phase),['test-pass','verify-pass']);
  }finally{store.close();await rm(root,{recursive:true,force:true});}
});

test('新创作设置跟随当前会话的第一支影片，并在成功建档后清除',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-creation-session-'));
  const store=new Store(root);
  try{
    const actions=createDesktopActions(store,{kick(){}});
    const asset='83d29a6f-16e5-4df1-9683-7a0e095c465f';
    store.registerAsset({id:asset,name:'SongStudio · 测试选择.wav',sha:'1'.repeat(64)});
    const source={workId:'test-work',version:'A',role:'karaoke',title:'测试选择',sha256:'1'.repeat(64)};
    const notes=[{id:'note-a',text:'暖白色字幕',scope:'project'}];
    const options={trackSource:source,creativeNotes:notes,templateId:'abstract-mv',duration:22,fps:48,resolution:'720p',audioId:asset};
    actions.settings('creative-one',{...options,trackSource:{...source,sha256:'untrusted'}});
    assert.equal(store.list().length,0);
    assert.throws(()=>actions.draft({brief:'短'},'creative-one'),/创作简报/);
    assert.deepEqual(actions.settings('creative-one'),options);
    const brief='做一个 12 秒短片，介绍社区活动的流程。';
    const other=store.get(actions.draft({brief},'creative-two').id);
    assert.equal(other.input.duration,12);
    assert.equal(other.input.audioId,undefined);
    const next=store.get(actions.draft({brief,shotCount:8,duration:43},'creative-one').id);
    assert.equal(next.input.duration,22);
    assert.equal(next.input.resolution,'720p');
    assert.equal(next.input.fps,48);
    assert.equal(next.input.audioId,asset);
    assert.deepEqual(next.input.trackSource,source);
    assert.deepEqual(next.input.creativeNotes,notes);
    assert.equal(other.input.creativeNotes,undefined);
    assert.equal(next.input.templateId,'abstract-mv');
    assert.equal(actions.settings('creative-one'),null);
  }finally{store.close();await rm(root,{recursive:true,force:true});}
});

test('已连接但依赖或界面脚本有语法错误时，桌面安装检查要失败',async()=>{
  const home=await mkdtemp(join(tmpdir(),'pixeloop-check-'));
  try{
    const root=join(home,'plugin'),profile=join(home,'profiles','desktop'),name='dsh-pixeloop';
    for(const dir of ['scripts','client','runtime'])await mkdir(join(root,dir),{recursive:true});
    await mkdir(join(profile,'node_modules'),{recursive:true});
    await symlink(root,join(profile,'node_modules',name),'junction');
    await writeFile(join(profile,'package.json'),JSON.stringify({
      dsh:{profile:{bundles:[name]}},dependencies:{[name]:'link:'+root},
    }));
    const script=join(root,'scripts','dsh-desktop.mjs');
    await copyFile(new URL('../scripts/dsh-desktop.mjs',import.meta.url),script);
    const check=()=>spawnSync(process.execPath,[script,'check'],{
      env:{...process.env,DSH_HOME:home},encoding:'utf8',
    });
    const dependency=join(root,'runtime','schema.mjs'),client=join(root,'client','desktop.js');
    await writeFile(join(root,'runtime','plugin.mjs'),"import './schema.mjs';export function apply(){}");
    await writeFile(client,'void 0;');
    await writeFile(dependency,'export const schema={duration:1 fps:30};');
    const invalid=check();
    assert.notEqual(invalid.status,0);
    assert.match(invalid.stderr,/schema\.mjs/);
    await writeFile(dependency,'export const schema={duration:1,fps:30};');
    await writeFile(client,'function (');
    const brokenUI=check();
    assert.notEqual(brokenUI.status,0);
    assert.match(brokenUI.stderr,/desktop\.js/);
    await writeFile(client,'void 0;');
    assert.equal(check().status,0);
  }finally{await rm(home,{recursive:true,force:true});}
});

test('定位作品时不切换绑定，只有明确发送修改要求后才关联当前版本',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-revise-'));
  try{
    const backend=new NativeComposition({root});
    const film=await backend.create({title:'山间清晨',brief:'清晨开往山里的列车'});
    const input={...film,session:'edit-1',time:.767};
    const {part,whole}=await backend.prepareRevision(input);
    assert.match(part,/0\.767 秒/);
    assert.ok(!part.includes(film.projectId)&&!whole.includes(film.projectId));
    assert.equal(await backend.revisionContext('edit-2',part+'慢一点'),null);
    assert.equal(await backend.revisionContext('edit-1','开始另一个作品'),null);
    assert.match(await backend.revisionContext('edit-1',part+'  '),/想怎样修改/);
    const legacy=`请用 Pixeloop 继续修改《山间清晨》（工程 ${film.projectId}），定位到 0.767 秒，`;
    assert.match(await backend.revisionContext('edit-1',legacy),/不使用工具/);
    assert.equal(await backend.readSession('edit-1'),null);
    const target=await backend.revisionContext('edit-1',part+'放慢这一镜');
    assert.ok(target.includes(film.projectId)&&target.includes(film.versionId)&&target.includes('0.767 秒'));
    assert.equal((await backend.readSession('edit-1')).projectId,film.projectId);
    assert.doesNotMatch(await backend.revisionContext('edit-1',whole+'改成竖屏'),/定位到/);
    assert.match(await backend.revisionContext('edit-1',whole+'\n请一次修改以下 2 处，其他画面和声音保持不变。\n• 1 秒 标题\n• 2 秒 颜色'),/集中修改一次/);
    await assert.rejects(backend.prepareRevision({...input,time:-.1}),/播放位置/);
    await assert.rejects(backend.prepareRevision({...input,resume:'false'}),Invalid);
    await backend.save({...film,files:[{path:'index.html',content:'<html><body>清晨</body></html>'}],summary:'修改开场'});
    assert.match(await backend.revisionContext('edit-1',part+'再慢一点'),/失效/);
    await assert.rejects(backend.prepareRevision(input),/VERSION_CONFLICT/);
  }finally{await rm(root,{recursive:true,force:true});}
});

test('改动范围限定到同一对版本，封面避开切点和有问题的画面',()=>{
  const state={versionId:'v2',history:[{versionId:'v1'}],impact:[[60,90],[30,65],[300,330]],direction:{cuts:[{at:4}]}};
  const input={state,fps:30,duration:10,previousVersionId:'v1'};
  assert.deepEqual(revisionWindows(input),[{from:1,to:3}]);
  assert.deepEqual(revisionWindows({...input,previousVersionId:'older'}),[]);
  assert.deepEqual(revisionWindows({...input,state:{...state,impact:[[0,300]]}}),[]);
  const last={status:'accepted',last:{versionId:'v2'},baseline:{versionId:'v1'},windows:[{from:7,to:8}]};
  assert.deepEqual(revisionWindows({...input,repair:{last}}),last.windows);
  const evidence={versionId:'v2',samples:[3,4,5].map(time=>({time,image:time+'.jpg'})),issues:[{at:3}]};
  assert.equal(coverSample(evidence,state,input).time,5);
  assert.equal(coverSample({...evidence,versionId:'v1'},state,input),null);
});

test('本机渲染掉线只重试一次，取消、版本变化和输入错误时停止',async()=>{
  const controller=new AbortController();
  let renders=0,retries=0;
  const options={signal:controller.signal,canRetry:async()=>true,onRetry:async()=>{retries++;}};
  const drop=async()=>{renders++;throw new Error('Chromium 渲染连接已关闭。');};
  assert.equal(await renderWithRecovery(()=>renders?'done':drop(),options),'done');
  assert.equal(retries,1);
  await assert.rejects(renderWithRecovery(drop,options),/连接已关闭/);
  assert.equal(renders,3);
  await assert.rejects(renderWithRecovery(drop,{...options,canRetry:async()=>false}),/连接已关闭/);
  await assert.rejects(renderWithRecovery(async()=>{throw new Invalid('Chromium 渲染连接已关闭。');},options),Invalid);
  controller.abort();
  await assert.rejects(renderWithRecovery(drop,options));
  assert.equal(retries,2);
});
