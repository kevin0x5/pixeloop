import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {readTimeline} from '../runtime/composition-render.mjs';
import {exportCommunityTemplate} from '../runtime/composition-interop.mjs';
import {kitClientScript} from '../runtime/composition-kit.mjs';

async function library(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-batch-'));
  const backend=new NativeComposition({root});
  t.after(async()=>{await backend.close();await rm(root,{recursive:true,force:true});});
  const first=await backend.create({title:'Field notes',brief:'Glass and light'});
  return {backend,root,first};
}

// Exit in the actual filesystem call. A thrown exception alone would give
// the writer a chance to clean up and never exercise restart recovery.
for(const stop of [1,3,'commit','io']){
  test('publication interruption at '+stop+' exposes complete batches only',async t=>{
    const {backend,root,first}=await library(t);
    const moduleURL=new URL('../runtime/native-composition.mjs',import.meta.url).href;
    const child=spawnSync(process.execPath,['--input-type=module','-e',`
      import fs from 'node:fs/promises';
      import {syncBuiltinESMExports} from 'node:module';
      import {dirname,basename} from 'node:path';
      const {NativeComposition}=await import(${JSON.stringify(moduleURL)});
      const {root,first,stop}=JSON.parse(process.argv[1]);
      const backend=new NativeComposition({root});
      const {rename,rm}=fs;
      let n=0;
      fs.rename=async(a,b)=>{
        if(dirname(b)!==root)return rename(a,b);
        if(stop==='io'&&n===1)throw Object.assign(Error('storage full'),{code:'ENOSPC'});
        await rename(a,b);
        if(++n===stop)process.exit(47);
      };
      fs.rm=async(a,opts)=>{
        await rm(a,opts);
        if(stop==='commit'&&basename(a)==='pending.json')process.exit(47);
      };
      syncBuiltinESMExports();
      try{await backend.batchVariants({...first,rows:[{title:'a'},{title:'b'},{title:'c'}]});}
      catch(e){if(e.code!=='ENOSPC')throw e;process.exit(47);}
    `,JSON.stringify({root,first,stop})],{encoding:'utf8',timeout:20000});
    assert.equal(child.status,47,child.stderr);
    const other=new NativeComposition({root});
    t.after(()=>other.close());
    const expected=stop==='commit'?4:1;
    const snapshots=await Promise.all([other.list(),backend.list()]);
    for(const list of snapshots)assert.equal(list.length,expected);
    assert.equal((await other.state(first.projectId)).revision,first.revision);
    assert.equal((await readdir(root)).some(s=>s.startsWith('.copies-')),false);
    await other.batchVariants({...first,rows:[{title:'recovered'}]});
    assert.equal((await backend.list()).length,expected+1);
  });
}

test('an invalid journal is left alone without blocking unrelated works',async t=>{
  const {backend,root,first}=await library(t);
  const batch=randomUUID(),dir=join(root,'.copies-'+batch);
  await mkdir(dir);
  await writeFile(join(dir,'owner'),JSON.stringify(batch));
  await writeFile(join(dir,'pending.json'),'[{');
  const list=await backend.list();
  assert.equal(list.length,1);
  assert.equal(list[0].projectId,first.projectId);
  assert.equal(await readFile(join(dir,'pending.json'),'utf8'),'[{');
});

test('seeded brushes have a stable identity and portable copies retain it',async t=>{
  for(const [version,expected] of [[1,'a2efa72a548187fa'],[2,'fcb2f45ed177a26d']]){
    const win={};
    new Function('window',kitClientScript(720,1280,null,'master',[],30,undefined,version))(win);
    const marks=[1,25,93,1000].map(seed=>win.pixeloopKit.sketch.rect(10,30,280,50,{seed})).join('');
    assert.equal(createHash('sha256').update(marks).digest('hex').slice(0,16),expected);
  }
  const {backend,first}=await library(t);
  const root=backend.version(first.projectId,first.versionId);
  const file=join(root,'composition.json');
  const raw=JSON.parse(await readFile(file,'utf8'));
  assert.equal(raw.sketchVersion,2);
  await writeFile(file,JSON.stringify({...raw,sketchVersion:1}));
  const pkg=await exportCommunityTemplate(root,first);
  assert.equal(pkg.sketchVersion,1);
  const copy=await backend.duplicateProject(first);
  assert.equal((await readTimeline(backend.version(copy.projectId,copy.versionId))).sketchVersion,1);
  delete raw.sketchVersion;
  await writeFile(file,JSON.stringify(raw));
  const original=(await readTimeline(root)).sketchVersion;
  const legacy=await backend.duplicateProject(first);
  const encoded=await readFile(join(backend.version(legacy.projectId,legacy.versionId),'composition.json'),'utf8');
  assert.equal(JSON.parse(encoded).sketchVersion,original);
  await writeFile(file,JSON.stringify({...raw,sketchVersion:9}));
  await assert.rejects(readTimeline(root),/手绘/);
});
