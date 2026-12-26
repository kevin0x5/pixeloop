import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { promisify } from 'node:util';
import test from 'node:test';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { availableChromium, readTimeline } from '../runtime/composition-render.mjs';
import { shaFile } from '../runtime/render.mjs';

const exec = promisify(execFile);
const original = '<!doctype html><body>First draft<script>window.pixeloopFrame=()=>{};</script>';
const fixture = { title: 'Review state', brief: 'A controlled local test project', options: { mode: 'fast', duration: 1, fps: 12 } };
async function project(run) {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-review-state-'));
  const backend = new NativeComposition({ root: dir, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  try { await run(backend, dir); }
  finally { await backend.close(); await rm(dir, { recursive: true, force: true }); }
}

test('separate processes cannot both publish a revision against the same head', {timeout:25_000}, () => project(async (backend, dir) => {
  const initial = await backend.create(fixture);
  const worker=`
    import { NativeComposition } from ${JSON.stringify(new URL('../runtime/native-composition.mjs',import.meta.url).href)};
    process.once('message',async ({dir,initial,script})=>{
      const backend=new NativeComposition({root:dir});
      let outcome;
      try{
        const saved=await backend.save({...initial,summary:'Concurrent edit',files:[{path:'index.html',content:script}]});
        outcome={status:'saved',versionId:saved.versionId};
      }catch(error){outcome={status:'failed',code:error.status,message:error.message};}
      await backend.close();
      if(process.connected)process.send(outcome);
    });
    process.send('ready');
  `;
  const start = () => {
    // Both clients are started before either is allowed to submit its edit.
    const child=spawn(process.execPath,['--input-type=module','-e',worker],{
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    const exited=once(child,'exit');
    const reply=()=>Promise.race([once(child,'message').then(([message])=>message),exited.then(([code])=>{
      throw new Error(`Concurrent writer exited before replying (${code})`);
    })]);
    return {child,exited,reply,ready:reply()};
  };
  const a = start(), b = start();
  try {
    assert.deepEqual(await Promise.all([a.ready,b.ready]), ['ready','ready']);
    const results = Promise.all([a.reply(),b.reply()]);
    a.child.send({dir,initial,script:original.replace('First draft','Candidate A')});
    b.child.send({dir,initial,script:original.replace('First draft','Candidate B')});
    const values = await results;
    assert.equal(values.filter(value=>value.status==='saved').length,1);
    assert.equal(values.find(value=>value.status!=='saved').code,409);
    const state=await backend.state(initial.projectId);
    assert.equal(state.versionId,values.find(value=>value.status==='saved').versionId);
    assert.deepEqual(state.history.map(item=>item.versionId),[initial.versionId]);
  }finally{
    for (const {child} of [a,b]) if(child.connected)child.disconnect();
    await Promise.all([a.exited,b.exited]);
  }
}));

test('rollback restores the asset and source inventories, then permits re-import', () => project(async (backend, dir) => {
  const initial=await backend.create(fixture);
  const png=join(dir,'fixture.png'),text=join(dir,'fixture.txt');
  await writeFile(png,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=','base64'));
  await writeFile(text,'A versioned source document.\n');
  const media=await backend.importMedia(initial.projectId,'fixture-id',png,'fixture.png');
  const source=await backend.importSource(initial.projectId,text,'fixture.txt');
  const empty=await backend.restoreVersion({...source,targetVersionId:initial.versionId});
  const faded=await backend.state(initial.projectId);
  assert.deepEqual(faded.assets,[]);
  assert.deepEqual(faded.sources,[]);
  const reimported=await backend.importMedia(initial.projectId,'restored-id',png,'fixture.png');
  assert.notEqual(reimported.versionId,empty.versionId);
  assert.equal(await shaFile(join(backend.version(initial.projectId,reimported.versionId),media.path)),await shaFile(png));
  const again=await backend.restoreVersion({...reimported,targetVersionId:source.versionId});
  const restored=await backend.state(initial.projectId);
  assert.equal(restored.assets[0].id,'fixture-id');
  assert.deepEqual(restored.sources,[source.source]);
  assert.match((await backend.source({projectId:again.projectId,sourceId:source.source.id})).units[0].text,/versioned source/);

  // Old heads could still list a media asset after its file was lost during
  // restore. Re-import must heal the bytes even in an already affected project.
  await rm(join(backend.version(again.projectId,again.versionId),media.path));
  const healed=await backend.importMedia(again.projectId,'retry-id',png,'fixture.png');
  assert.notEqual(healed.versionId,again.versionId);
  assert.equal(await shaFile(join(backend.version(again.projectId,healed.versionId),media.path)),await shaFile(png));
  assert.equal((await backend.state(again.projectId)).assets[0].id,'fixture-id');
}));

test('failed HTML import does not publish a project or bind a session', () => project(async backend => {
  const session='html-import-regression';
  const importHtml=duration=>backend.importExternal({kind:'html-timeline',title:'HTML test',session,
    content:`<html data-width="640" data-height="360" data-fps="24" data-duration="${duration}">${original}</html>`});
  await assert.rejects(importHtml('2.1'), /整数帧/);
  assert.deepEqual(await backend.list(),[]);
  const imported=await importHtml('2.125'); // 51 whole frames at 24 fps.
  const root=backend.version(imported.projectId,imported.versionId);
  assert.match(await readFile(join(root,'index.html'),'utf8'),/First draft/);
  assert.equal((await readTimeline(root)).duration,2.125);
}));

const chromium=availableChromium();
const native=Boolean(process.env.PIXELOOP_TEST_NATIVE)&&
  ['ffmpeg','ffprobe',chromium].every(cmd=>spawnSync(cmd,[cmd===chromium?'--version':'-version'],{stdio:'ignore'}).status===0);

test('delivery and render caches match the requested version and recipe', {skip:!native,timeout:80_000}, () => project(async backend=>{
  const initial=await backend.create(fixture);
  const markup=color=>`<!doctype html><body style="margin:0;background:${color}"><div id="x" style="width:28px;height:40px;background:#fff"></div><script>window.pixeloopFrame=t=>document.getElementById('x').style.transform='translateX('+(t*300)+'px)'</script>`;
  const first=await backend.save({...initial,summary:'Red version',files:[
    {path:'composition.json',content:JSON.stringify({width:320,height:180,fps:12,duration:1})},
    {path:'index.html',content:markup('#dc2020')},
  ]});
  const options={...first,audio:'silent',quality:'draft',workers:1,waitSeconds:35};
  const pending=await backend.render({...options,waitSeconds:0});
  const other=new NativeComposition({root:backend.root});
  const observed=(await other.read({projectId:first.projectId,exportJobId:pending.id})).export;
  assert.notEqual(observed.state,'failed','a live export owned by another entry is not an interrupted export');
  const normal=await backend.render(options);
  assert.equal(normal.state,'completed',normal.error);
  const blur=await backend.render({...options,motionBlur:{samples:2,shutterAngle:180}});
  assert.equal(blur.state,'completed',blur.error);
  assert.notEqual(blur.id,normal.id);
  assert.notEqual(blur.mediaDigest,normal.mediaDigest);
  assert.equal((await backend.render(options)).id,normal.id);
  const changed=await backend.save({...first,summary:'Blue version',files:[{path:'index.html',content:markup('#2057dc')}]});
  for(const kind of ['poster','gif','webp','audio'])
    await assert.rejects(backend.delivery(changed.projectId,changed.versionId,kind),error=>error.status===404&&/此版本/.test(error.message));
  const {path}=await backend.delivery(first.projectId,first.versionId,'poster');
  await access(path);
}));

test('jump cut publishes a remapped placement and its asset in one version', {skip:!native,timeout:50_000}, () => project(async (backend,dir)=>{
  const initial=await backend.create({...fixture,options:{...fixture.options,duration:3}});
  const src=join(dir,'recording.wav');
  await exec('ffmpeg',['-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=mono:d=1',
    '-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=2',
    '-filter_complex','[0:a][1:a]concat=n=2:v=0:a=1[a]','-map','[a]',src]);
  const asset=await backend.importMedia(initial.projectId,'recording-id',src,'recording.wav');
  const saved=await backend.saveScenes({...asset,scenes:[{id:'one',title:'First draft',layout:'title',motion:'hold',frames:36}]});
  const sound=await backend.attachAudioTracks({...saved,tracks:[{src:asset.path,offset:1.5,start:0,duration:1,role:'narration'}]});
  const clip=await backend.jumpCutAsset({...sound,asset:asset.path,minSilence:.4,pad:0,normalizeLoudness:false});
  assert.equal(clip.swappedFrom,asset.path,clip.swapSkipped);
  const state=await backend.state(initial.projectId);
  assert.equal(state.history[0].versionId,sound.versionId);
  const track=(await readTimeline(backend.version(state.projectId,state.versionId))).audio[0];
  assert.equal(track.src,clip.path);
  assert.ok(Math.abs(track.offset-.5)<.02);
  assert.equal(track.start,0);
  assert.equal(track.duration,1);
}));
