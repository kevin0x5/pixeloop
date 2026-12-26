import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { exportJianYingDraftZip } from '../runtime/jianying-export.mjs';
import { startStandaloneStudio } from '../runtime/standalone-studio.mjs';

const exec = promisify(execFile);
const ffmpeg = (...args) => exec(process.env.PIXELOOP_FFMPEG ?? 'ffmpeg', ['-nostdin', '-v', 'error', ...args]);

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'px-jy-media-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const videoPath = join(root, 'clear.mp4');
  const destination = join(root, 'output.zip');
  await ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=12:d=1', '-an', '-c:v', 'libx264', videoPath);
  return { root, videoPath, destination, film: { width: 160, height: 90, fps: 12, duration: 1 } };
}

test('HTTP 下载的底片与当前版本的真实 plate 渲染逐字节一致', { skip: !process.env.PIXELOOP_TEST_NATIVE }, async t => {
  const dataRoot = await mkdtemp(join(tmpdir(), 'px-jy-http-'));
  const studio = await startStandaloneStudio({ dataRoot, port: 0 });
  t.after(async () => {
    await studio.close();
    await rm(dataRoot, { recursive: true, force: true });
  });
  const backend = studio.compositions;
  const project = await backend.create({ title: '草稿测试', brief: '无字幕底片', options: { mode: 'fast', duration: 1, fps: 12 } });
  const version = await backend.save({ ...project, summary: '无字幕短片', files: [
    { path: 'composition.json', content: JSON.stringify({ width: 320, height: 180, fps: 12, duration: 1 }) },
    { path: 'index.html', content: '<!doctype html><body style="background:#1e293b"><script>window.pixeloopFrame=()=>{}</script>' },
  ] });
  const plate = await backend.render({ ...version, audioMixMode: 'plate', audio: 'silent', quality: 'draft', workers: 1, waitSeconds: 35 });
  assert.equal(plate.state, 'completed', plate.error);
  const url = new URL(`/api/compositions/${version.projectId}/delivery/${version.versionId}/jianying-zip`, studio.url);
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/zip/);
  const path = join(dataRoot, 'download.zip');
  await writeFile(path, Buffer.from(await response.arrayBuffer()));
  const { stdout } = await exec('unzip', ['-p', path, '*/Resources/plate.mp4'], { encoding: 'buffer' });
  assert.deepEqual(stdout, await readFile(plate.path));
});

test('分页字幕只放在可编辑轨，拒绝使用旧渲染器留下的底片', {skip:!process.env.PIXELOOP_TEST_NATIVE}, async t=>{
  const dataRoot=await mkdtemp(join(tmpdir(),'px-jy-pages-'));
  const studio=await startStandaloneStudio({dataRoot,port:0});
  t.after(async()=>{await studio.close();await rm(dataRoot,{recursive:true,force:true});});
  const b=studio.compositions;
  const initial=await b.create({title:'温度',brief:'科普',options:{mode:'fast',duration:12,fps:24}});
  const caption='第一杯水的温度是 3.5 ℃，第二杯水的温度是 8.5 ℃。两杯水放在同一个房间，最后会接近同一个温度。';
  const format=await b.save({...initial,summary:'竖屏',files:[{path:'composition.json',content:JSON.stringify({
    width:360,height:640,duration:12,fps:24,audio:[],
  })}]});
  const version=await b.saveScenes({...format,scenes:[{id:'a',layout:'title',motion:'hold',title:'温度',frames:288,caption}]});
  const args={...version,audioMixMode:'plate',audio:'silent',quality:'draft',workers:1,waitSeconds:60};
  const plate=await b.render(args);
  assert.equal(plate.state,'completed',plate.error);
  const zip=()=>b.delivery(version.projectId,version.versionId,'jianying-zip');
  const {stdout}=await exec('unzip',['-p',(await zip()).path,'*/draft_content.json']);
  assert.equal(JSON.parse(stdout).materials.texts.length,3);
  const record=join(b.project(version.projectId),'exports',plate.id,'job.json');
  const stale=JSON.parse(await readFile(record,'utf8'));
  delete stale.renderRecipe.picture.plateCaptionPolicy;
  await writeFile(record,JSON.stringify(stale));
  assert.equal((await b.read(version)).hasPlate,false);
  await assert.rejects(zip(),{status:409});
  const fresh=await b.render(args);
  assert.equal(fresh.state,'completed',fresh.error);
  assert.notEqual(fresh.id,plate.id);
  assert.equal((await b.read(version)).plateId,fresh.id);
});

test('真实无字幕短片：解压后可独立解码，全部分镜、字幕和重叠音轨都有匹配素材', async t => {
  const options = await fixture(t);
  const { root, videoPath, destination, film } = options;
  const music = '音乐.wav', voice = '旁白.wav';
  await ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5', join(root, music));
  await ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=880:duration=0.5', join(root, voice));
  film.scenePlan = { scenes: [
    { startFrame: 0, endFrame: 6, caption: '未规范化的字幕。' },
    { startFrame: 6, endFrame: 12, caption: '未规范化的字幕。' },
  ] };
  film.captionChecks = { cues: [{ start: 0, end: 0.5, text: '仅一条' }, { start: 0.5, end: 1, text: '仅一条' }] };
  film.audio = [
    { src: music, role: 'music', gain: 0.7, offset: 0.123, duration: 1 },
    { src: music, role: 'bgm', start: 0.375, duration: 0.625 },
    { src: voice, role: 'narration', start: 0.125, duration: 0.75, offset: 0.025 },
    { src: voice, role: 'foley', start: 0.25, duration: 0.25, gain: 0.5 },
  ];
  await exportJianYingDraftZip({ ...options, title: '../产品 / Test : ?' });
  const unpacked = join(root, 'unpacked');
  await exec('unzip', ['-q', destination, '-d', unpacked]);
  const folders = await readdir(unpacked);
  assert.equal(folders.length, 1);
  const draft = join(unpacked, folders[0]);
  const text = name => readFile(join(draft, name), 'utf8');
  const content = JSON.parse(await text('draft_content.json'));
  const meta = JSON.parse(await text('draft_meta_info.json'));
  assert.deepEqual(JSON.parse(await text('draft_info.json')), content);
  assert.equal(meta.draft_id, content.id);
  assert.equal(content.canvas_config.width, 320);
  assert.equal(content.canvas_config.height, 180);
  assert.equal(content.duration, 1_000_000);
  const { videos, audios, texts } = content.materials;
  const media = [...videos, ...audios];
  assert.deepEqual(meta.draft_materials[0].value.map(m => m.file_Path), media.map(m => m.path));
  for (const m of media) assert.match(m.path, /^Resources\/[\w-]+\.(mp4|wav)$/);
  const paths = [...new Set(media.map(m => m.path))];
  assert.equal(paths.length, 3);
  for (const path of paths) await ffmpeg('-xerror', '-i', join(draft, path), '-f', 'null', '-');
  assert.deepEqual(await readFile(join(draft, videos[0].path)), await readFile(videoPath));
  assert.deepEqual(await readFile(join(draft, audios[0].path)), await readFile(join(root, music)));
  assert.deepEqual(await readFile(join(draft, audios[2].path)), await readFile(join(root, voice)));
  const tracks = type => content.tracks.filter(track => track.type === type);
  assert.deepEqual(tracks('video')[0].segments.map(s => s.source_timerange),
    [{ start: 0, duration: 500_000 }, { start: 500_000, duration: 500_000 }]);
  assert.equal(tracks('text').length, 1);
  assert.equal(tracks('text')[0].segments.length, 1);
  assert.equal(texts.length, 1);
  assert.equal(JSON.parse(texts[0].content).text, '仅一条');
  assert.equal((await text('captions.srt')).trim(), '1\n00:00:00,000 --> 00:00:01,000\n仅一条');
  assert.match(await text('README.txt'), /实验性/);
  assert.match(await text('README.txt'), /重新链接/);
  assert.equal(tracks('audio').length, 4);
  const segments = tracks('audio').flatMap(track => track.segments);
  assert.deepEqual(segments.map(s => s.material_id), audios.map(m => m.id));
  assert.deepEqual(segments.map(s => s.volume), [0.7, 1, 1, 0.5]);
  assert.deepEqual(segments[0].source_timerange, { start: 123_000, duration: 1_000_000 });
  assert.deepEqual(segments[2].target_timerange, { start: 125_000, duration: 475_000 });
  for (const [i, segment] of segments.entries()) {
    const { start, duration } = segment.source_timerange;
    assert.ok(start + duration <= audios[i].duration);
  }
});

test('拒绝缺失、损坏、时长不符或带混音的底片和不可用音轨，不发布半成品', async t => {
  const options = await fixture(t);
  const { root, videoPath, destination, film } = options;
  const invalid = join(root, 'broken.mp4'), mixed = join(root, 'mixed.mp4');
  await writeFile(invalid, 'not a movie');
  await ffmpeg('-i', videoPath, '-f', 'lavfi', '-i', 'sine=duration=1', '-c:v', 'copy', '-c:a', 'aac', mixed);
  for (const path of [null, join(root, 'missing.mp4'), invalid, mixed]) {
    await assert.rejects(exportJianYingDraftZip({ ...options, videoPath: path }), { status: 409, message: /请先导出无字幕底片/ });
  }
  await assert.rejects(exportJianYingDraftZip({ ...options, film: { ...film, duration: 2 } }), /无字幕底片/);
  assert.ok(!(await readdir(root)).includes('output.zip'));
  await writeFile(destination, 'previous package');
  for (const source of ['missing.wav', 'broken.mp4', 'clear.mp4']) {
    film.audio = [{ src: source, role: 'narration' }];
    await assert.rejects(exportJianYingDraftZip(options), { status: 409, message: /音轨/ });
  }
  film.audio = [{ src: 'mixed.mp4', offset: 2 }];
  await assert.rejects(exportJianYingDraftZip(options), /音轨/);
  assert.equal(await readFile(destination, 'utf8'), 'previous package');
  assert.ok(!(await readdir(root)).some(path => path.startsWith('.px-jy-')));
});
