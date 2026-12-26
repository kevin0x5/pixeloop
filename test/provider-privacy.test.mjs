import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { automaticVoiceProvider, resolveTtsProvider } from '../runtime/narration.mjs';
import { instantiateBlock } from '../runtime/composition-blocks.mjs';
import { listIndustryPacks, instantiateIndustryPack } from '../runtime/industry-packs.mjs';
import { qrSvg } from '../runtime/qr-code.mjs';
import { openStudio } from '../runtime/sdk.mjs';
import { rendererTools } from '../runtime/render.mjs';
import { createMcpBackend } from '../runtime/mcp.mjs';
import { generateExternalImage } from '../runtime/media-slot.mjs';

const base = fileURLToPath(new URL('../', import.meta.url));

test('automatic narration stays local on macOS and other platforms', () => {
  const env = {
    PIXELOOP_TTS_ENDPOINT: 'https://example.invalid/speech',
    PIXELOOP_TTS_API_KEY: 'fixture',
    PIXELOOP_KOKORO_URL: 'https://example.invalid/voice',
    PIXELOOP_COSYVOICE_URL: 'https://localhost.example.invalid/',
  };
  assert.equal(automaticVoiceProvider(env, 'linux'), 'unavailable');
  assert.equal(automaticVoiceProvider(env, 'darwin'), 'macos');
  assert.equal(automaticVoiceProvider({ ...env, PIXELOOP_PIPER_MODEL: 'voice.onnx' }, 'win32'), 'piper');
  assert.equal(automaticVoiceProvider({ ...env, PIXELOOP_KOKORO_URL: 'http://127.0.0.1:8880/' }, 'linux'), 'kokoro');
  assert.equal(automaticVoiceProvider({ PIXELOOP_COSYVOICE_URL: 'http://[::1]/' }, 'linux'), 'cosyvoice');
  assert.equal(resolveTtsProvider('edge'), 'edge');
  assert.throws(() => resolveTtsProvider('typo'), /PIXELOOP_TTS_PROVIDER/);
});

test('doctor reports capabilities without printing service URLs, custom names or paths', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-private-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = { ...process.env, PIXELOOP_KOKORO_URL: 'https://example.invalid/hidden-endpoint?q=hidden-query',
    PIXELOOP_KOKORO_API_KEY: 'hidden-value', PIXELOOP_MODEL: 'hidden-model', PIXELOOP_PROVIDER: 'hidden-provider',
    PIXELOOP_CHROMIUM: join(root, 'hidden-browser') };
  const result = await promisify(execFile)(process.execPath, [join(base, 'bin/pixeloop-cli.mjs'), 'doctor', '--data', root], { env })
    .catch(error => { if (error.code === 1 && error.stdout) return error; throw error; });
  const report = JSON.parse(result.stdout);
  assert.equal(report.ttsCapabilities.providers.kokoro.configured, true);
  assert.equal(report.modelProfile.profile, 'custom');
  assert.equal(report.checks.find(c => c.id === 'data').ok, true);
  for (const s of [root, base, 'hidden-', 'example.invalid']) assert.ok(!result.stdout.includes(s));
});

test('the CLI checks the renderer tools and honors explicit environment settings', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-tools-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const selected = rendererTools();
  const { backend } = createMcpBackend(join(root, 'mcp'));
  const studio = openStudio({ dataDir: join(root, 'sdk') });
  try {
    for (const name of ['python', 'ffmpeg', 'ffprobe']) {
      assert.equal(backend[name], selected[name]);
      assert.equal(studio.backend[name], selected[name]);
    }
    const envReport = await studio.doctor();
    const cli = await promisify(execFile)(process.execPath, [join(base, 'bin/pixeloop-cli.mjs'), 'doctor', '--data', root])
      .catch(error => { if (error.code === 1 && error.stdout) return error; throw error; });
    assert.deepEqual(JSON.parse(cli.stdout).checks, envReport.checks);
  } finally {
    await Promise.all([studio.close(), backend.close()]);
  }

  const env = { ...process.env, PIXELOOP_PYTHON: join(root, 'hidden-python'), PIXELOOP_FFPROBE: join(root, 'hidden-probe') };
  const result = await promisify(execFile)(process.execPath, [join(base, 'bin/pixeloop-cli.mjs'), 'doctor', '--data', root], { env })
    .catch(error => { if (error.code === 1 && error.stdout) return error; throw error; });
  const report = JSON.parse(result.stdout);
  assert.equal(report.ready, false);
  for (const key of ['python', 'pillow', 'ffprobe']) assert.equal(report.checks.find(c => c.id === key).ok, false);
  assert.ok(!result.stdout.includes(root));
});

test('SDK diagnostics check the tools configured for the current session', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-sdk-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const hidden = join(root, 'missing');
  const studio = openStudio({ dataDir: root, python: hidden, ffmpeg: hidden, ffprobe: hidden, chromium: hidden });
  try {
    const report = await studio.doctor();
    for (const key of ['chromium', 'python', 'pillow', 'ffmpeg', 'ffprobe']) {
      assert.equal(report.checks.find(c => c.id === key).ok, false, key);
    }
    assert.equal(report.ready, false);
    assert.ok(!JSON.stringify(report).includes(hidden));
  } finally {
    await studio.close();
  }
});

test('templates never create a destination without an explicit URL', () => {
  assert.equal(qrSvg(), '');
  assert.ok(!instantiateBlock('ad-cta', 'end', 30).adcta.url);
  for (const { id } of listIndustryPacks()) {
    const findCTA = config => instantiateIndustryPack(id, config).scenes.find(s => s.adcta).adcta;
    assert.ok(!findCTA({}).url, id);
    const url = 'https://example.org/exhibition';
    assert.equal(findCTA({ url }).url, url);
  }
});

test('a generation request does not follow redirects with the user prompt', async t => {
  const env = { PIXELOOP_IMAGE_ENDPOINT: 'https://example.invalid/generate', PIXELOOP_IMAGE_API_KEY: 'fixture' };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = value;
  }
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 307 }));
  await assert.rejects(generateExternalImage({ prompt: 'waves' }), /307/);
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(mock.mock.calls[0].arguments[1].redirect, 'error');
});

import { publicNarration, projectNarration, narrationSources, cuesForAsset } from '../runtime/narration.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';

test('the delivery brief distinguishes public requests from private listening',()=>{
  for(const intent of ['给视频号做一条科普','发到抖音','公开分享，不商用','商业推广','不打算发抖音，还要发视频号',
      'A short for TikTok','Commercial campaign','Upload to YouTube']){
    assert.equal(publicNarration(intent),true,intent);
    assert.throws(()=>projectNarration({provider:'macos',language:'zh',requirements:intent}),/macOS.*个人/);
    assert.equal(projectNarration({provider:'kokoro',language:'zh',requirements:intent}).provider,'kokoro');
  }
  for(const intent of ['个人试听，不发抖音短视频','不在抖音发布','请勿公开发布','不商用','讲解抖音算法',
      '九比十六竖屏','do not post it on TikTok','non-commercial use','个人试听\n桌面创作设置 发到抖音']){
    assert.equal(publicNarration(intent),false,intent);
    assert.equal(projectNarration({provider:'macos',language:'zh',requirements:intent}).provider,'macos');
  }
});

test('only active narration tracks carry provider notes, including unattributed older takes',()=>{
  const cues=[{start:0,end:1,text:'声音'}];
  const recorded=cuesForAsset({cues,provider:'macos',voice:'private'},'zh');
  assert.equal(recorded[0].provider,'macos');
  assert.equal(recorded[0].voice,undefined);
  const assets=[{path:'a',narration:recorded},{path:'b',narration:cues},{path:'c',sceneSpeech:{}},
    {path:'d',narration:[{provider:'edge'}]},{path:'e',narration:[{provider:'piper'}]},{path:'user'}];
  const audio=[{src:'a'},{src:'b'},{src:'c'},{src:'a'},{src:'d',gain:0},{src:'user'}];
  const notes=narrationSources(assets,audio).narrationSources;
  assert.deepEqual(notes.map(n=>n.provider),['macos','unknown']);
  assert.match(notes[0].usageNote,/个人/);
  assert.match(notes[1].usageNote,/核实/);
  assert.deepEqual(narrationSources(assets,[{src:'user'}]),{});
});

test('both narration paths stop before preparation, while captions still work',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-usage-'));
  const previous=process.env.PIXELOOP_TTS_PROVIDER;
  process.env.PIXELOOP_TTS_PROVIDER='macos';
  let count=0;
  const prepareNarration=async()=>{count++;throw Error('unexpected voice request');};
  const backend=new NativeComposition({root,prepareNarration});
  t.after(async()=>{
    if(previous===undefined)delete process.env.PIXELOOP_TTS_PROVIDER;
    else process.env.PIXELOOP_TTS_PROVIDER=previous;
    await backend.close();await rm(root,{recursive:true,force:true});
  });
  const {projectId,revision,versionId}=await backend.create({title:'试片',brief:'发布到抖音的短视频'});
  const tools=new Map();
  registerCompositionTools({backend,root,renderer:{},prepareNarration,install:(name,d,schema,fn)=>tools.set(name,fn)});
  const request={projectId,duration:5,language:'zh',cues:[{text:'这是第一句。',start:0,end:4}]};
  for(const extra of [{},{timingOnly:true},{separate:true}])
    await assert.rejects(tools.get('pixeloop_narrate')({...request,...extra}),/macOS.*个人/);
  const scene={id:'start',title:'清晨',frames:75};
  const save=extra=>backend.saveScenes({projectId,revision,versionId,scenes:[{...scene,...extra}]});
  await assert.rejects(save({narration:'这是第一句。'}),/macOS.*个人/);
  assert.equal((await backend.read({projectId})).versionId,versionId);
  await save({captionsOnly:true,cues:[{startFrame:0,endFrame:60,text:'这是字幕。'}]});
  assert.equal(count,0);
});
