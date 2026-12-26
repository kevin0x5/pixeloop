import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {dryNarration} from '../runtime/narration.mjs';

function audio(){
  const wav=Buffer.alloc(16044);
  wav.write('RIFF');wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);
  wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(16000,40);
  for(let i=0;i<8000;i++)wav.writeInt16LE(Math.round(3200*Math.sin(2*Math.PI*300*i/8000)),44+2*i);
  return wav;
}

test('并发旁白只生成一次，坏文件不入缓存，取消一位请求者不影响其他请求',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-lines-'));
  const model=process.env.PIXELOOP_KOKORO_MODEL;
  t.after(async()=>{
    if(model===undefined)delete process.env.PIXELOOP_KOKORO_MODEL;
    else process.env.PIXELOOP_KOKORO_MODEL=model;
    await rm(root,{recursive:true,force:true});
  });
  const options={root,language:'zh',text:'时钟走了三格',voice:'test',provider:'kokoro',ffprobe:process.env.PIXELOOP_FFPROBE??'ffprobe'};
  let calls=0;
  const waiter=new AbortController();
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    if(calls===2)setTimeout(()=>waiter.abort(),3);
    return new Response(calls===1?Buffer.alloc(600):audio());
  });
  await assert.rejects(dryNarration(options),/有效音频/);
  assert.deepEqual(await readdir(join(root,'dry')),[]);
  const [left,...kept]=await Promise.allSettled([dryNarration({...options,signal:waiter.signal}),
    ...Array.from({length:5},()=>dryNarration(options))]);
  assert.equal(left.reason.name,'AbortError');
  assert.ok(kept.every(row=>row.status==='fulfilled'&&row.value.seconds===1));
  const original=await dryNarration(options);
  assert.equal(calls,2);
  await writeFile(original.path,Buffer.alloc(0));
  assert.deepEqual(await dryNarration(options),original);
  assert.equal(calls,3);
  process.env.PIXELOOP_KOKORO_MODEL='changed-model-for-test';
  assert.notEqual((await dryNarration(options)).path,original.path);
  assert.equal(calls,4);
});

