#!/usr/bin/env node
// node scripts/web-acceptance.mjs [--screenshots] [--forward-http] [--skip-video]
// Real standalone server and browser. No fixtures or pre-seeded projects.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { availableChromium } from '../runtime/composition-render.mjs';
import { startStandaloneStudio } from '../runtime/standalone-studio.mjs';

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
const modules = [
  process.env.PIXELOOP_PLAYWRIGHT_MODULES,
  ...require.resolve.paths('playwright'),
].find(dir => dir && existsSync(join(dir, 'playwright/package.json')) &&
  !require(join(dir, 'playwright/package.json')).version.includes('-'));
assert(modules, 'Set PIXELOOP_PLAYWRIGHT_MODULES to a node_modules directory containing stable Playwright.');
const { chromium } = require(join(modules, 'playwright'));
const root = await mkdtemp(join(tmpdir(), 'pixeloop-web-test-'));
const shots = process.argv.includes('--screenshots') && await mkdtemp(join(tmpdir(), 'pixeloop-web-review-'));
const errors = [];
let studio, browser, page;
const $ = selector => page.locator(selector);
const form = name => $(`#native-create-form [name="${name}"]`);
const audio = () => $('#audition-player');
const screenshot = async name => {
  if (!shots) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path:join(shots, `${name}.png`),animations:'disabled'});
};
async function noOverflow() {
  const overflow = await page.evaluate(() => Array.from(document.querySelectorAll(
    '.topbar,.workspace,.workspace-main,#timeline,#transport,#audition,.inspection,.studio-card,dialog[open]',
  )).filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => [el.id || el.className, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflow, []);
}
async function submit(route, click) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(route),{timeout:90000}),
    click(),
  ]);
  const data = await response.json();
  assert(response.ok(), `${route}: ${data.error}`);
  if (data.versionId) {
    await page.waitForFunction(id => document.querySelector('#export-version')?.textContent.includes(id) &&
      !document.querySelector('#native-studio-dock').inert, data.versionId.slice(0,8));
  }
  return data;
}
async function create(kind, title, brief, options = {}) {
  await $('#home').click();
  await $(`.launch-grid [data-start="${kind}"]`).click();
  await form('title').fill(title);
  if (brief) await form('brief').fill(brief);
  for (const [name,value] of Object.entries(options)) {
    const field = form(name);
    if (!await field.isVisible()) await $('#more-create-options summary').click();
    if (typeof value === 'boolean') await field.setChecked(value);
    else if (['mood','aspectRatio','style'].includes(name)) await field.selectOption(value);
    else await field.fill(String(value));
  }
  await noOverflow();
  const result = await submit('/creative-project', () => $('#native-create-form button').click());
  await $(`.workspace[data-kind="${kind}"]`).waitFor();
  await noOverflow();
  console.log('Created', kind, title, page.viewportSize().width);
  return result;
}
async function download(locator) {
  const [file] = await Promise.all([page.waitForEvent('download',{timeout:60000}),locator.click()]);
  const path = await file.path();
  assert(path, await file.failure() || 'Download missing');
  const bytes = await readFile(path);
  console.log('Downloaded', file.suggestedFilename(), bytes.length);
  assert(bytes.length > 100);
  return {bytes,path};
}
async function svg(kind, expected) {
  const {bytes} = await download($(`#export-content a[href$="/${kind}"]`));
  const text = bytes.toString();
  assert.match(text, /<svg\b/);
  if (expected) {
    assert.match(text, /<text\b/);
    assert(text.includes(expected), 'SVG does not reflect current text');
  } else {
    assert.doesNotMatch(text, /<text\b/);
    assert.match(text, /<path data-role=/);
  }
}
async function listen() {
  await audio().evaluate(el => el.play());
  await page.waitForFunction(() => {
    const player = document.querySelector('#audition-player');
    return !player.paused && player.currentTime > 0.1 && player.readyState >= 2;
  });
}
async function creationDraft() {
  await $('#empty-blank-btn').click();
  await form('brief').fill('还没起标题的简报');
  await $('#more-create-options summary').click();
  await form('resolution').selectOption('720p');
  await page.keyboard.press('Escape');
  await page.reload();
  await $('#connection.ok').waitFor();
  await $('.pack-card').first().waitFor();
  await $('#empty-blank-btn').click();
  assert.equal(await form('brief').inputValue(),'还没起标题的简报');
  await $('#more-create-options summary').click();
  assert.equal(await form('resolution').inputValue(),'720p');
  await $('#creation-modes [data-kind="film"]').click();
  assert.equal(await form('brief').inputValue(),'');
  // Hold the real request so the user can start a second draft before it returns.
  const pending = Promise.withResolvers();
  await page.route('**/api/creative-project',async route => {
    await pending.promise;
    await route.fallback();
  },{times:1});
  await $('#creation-modes [data-kind="poster"]').click();
  await form('title').fill('后台创建的海报');
  const created = page.waitForResponse(r=>r.url().endsWith('/creative-project'));
  await $('#native-create-form button').click();
  try {
    assert(await $('#native-create-form').evaluate(form=>form.inert));
    await $('#native-dialog-close').click();
    await $('#empty-blank-btn').click();
    await form('title').fill('第二份草稿');
  } finally { pending.resolve(); }
  assert((await created).ok());
  await $('#toast').filter({hasText:'后台创建的海报'}).waitFor();
  assert(await $('#native-dialog').isVisible());
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('pixeloop:create:v1:poster')),null);
  assert.equal(await form('title').inputValue(),'第二份草稿');
  await $('#more-create-options summary').click();
  assert.equal(await form('resolution').inputValue(),'720p');
  await $('#native-dialog-close').click();
  console.log('PASS: untitled draft retained and late creation leaves the next draft intact');
}
async function cancelUnsaved(click) {
  const messages = [];
  const dismiss = dialog => { messages.push(dialog.message()); return dialog.dismiss(); };
  page.on('dialog',dismiss);
  try { await click(); } finally { page.off('dialog',dismiss); }
  assert.equal(messages.length,1,'Expected one warning about unsaved changes');
  assert.match(messages[0],/未保存/);
}
async function studioEdits(projectId) {
  const dock = $('#native-studio-dock');
  await dock.getByText('画面风格与节奏',{exact:true}).click();
  const energy = dock.locator('[name="energy"]');
  await energy.press('End');
  await cancelUnsaved(()=>$('#native-export').click());
  assert.equal(await $('#export-dialog').isVisible(),false);
  await cancelUnsaved(()=>$('#home').click());
  assert.equal(await energy.inputValue(),'2');
  await submit('/vibe',()=>dock.getByText('保存微调').click());
  assert.equal((await studio.compositions.read({projectId})).vibe.energy,2);
  await $('#play-live:enabled').waitFor();

  await dock.getByText('配乐与音轨',{exact:true}).click();
  const gain = dock.locator('input[type="range"]:not([name])').first();
  await gain.press('End');
  await cancelUnsaved(()=>$('#native-undo').click());
  assert.equal(await gain.inputValue(),'4');
  await submit('/track-gain',()=>dock.getByText('保存音量').first().click());
  assert.equal((await studio.compositions.read({projectId})).mixTracks[0].gain,4);
  await $('#play-live:enabled').waitFor();
  await submit('/restore',()=>$('#native-undo').click());
  await $('#play-live:enabled').waitFor();
  await submit('/restore',()=>$('#native-undo').click());
  await $('#play-live:enabled').waitFor();
  console.log('PASS: unsaved picture and volume controls protected; own saves and undo work');
}
async function fixture() {
  let missingOnce = true;
  const envRoute = '**/api/environment*';
  await page.route(envRoute, route => {
    if (missingOnce && !route.request().url().includes('recheck=1')) {
      return route.fulfill({ json: { ready: false, missing: [{ id: 'ffmpeg', label: 'FFmpeg（含 ffprobe）', fix: '安装 FFmpeg' }] } });
    }
    missingOnce = false;
    return route.fallback();
  });
  await page.goto(studio.url,{waitUntil:'domcontentloaded'});
  await $('#connection.ok').waitFor();
  await $('#env-alert').waitFor({state:'visible'});
  await $('#retry-env').click();
  await $('#env-alert').waitFor({state:'hidden'});
  await page.unroute(envRoute);
  await $('.pack-card').first().waitFor();
  assert.equal(await $('.project').count(),0);
  await screenshot('start');
  await creationDraft();
  const film = await create('film','清晨咖啡','山地直采，低温慢烘。周末来店品尝。',{brandName:'山野',duration:6,fps:12});
  await $('#play-live:enabled').waitFor();
  const count = await $('.shot').count();
  assert(count >= 2);
  const p = await studio.compositions.read({projectId:film.projectId});
  const frame = page.frameLocator('#live-stage');
  for (const [i, scene] of p.scenes.entries()) {
    await $('.shot').nth(i).click();
    const at = Number(await $('#seek').inputValue());
    assert(at > scene.startFrame + scene.fade && at < scene.endFrame - 1);
    const active = frame.locator(`[data-pixeloop-scene="${scene.id}"]`);
    await active.waitFor();
    assert(await active.evaluate(el => el.getBoundingClientRect().width > 0 && el.innerText.trim().length > 0));
  }
  await $('.shot').first().click();
  await $('#play-live').click();
  await page.waitForFunction(()=>document.querySelector('#play-live').textContent==='暂停');
  await $('#play-live').click();
  await listen();
  // Switch directly from live playback to a solo track while frame updates
  // are still in flight. Check both players, not only the button label.
  for (let i=0; i<3; i++) {
    await page.waitForFunction(()=>document.querySelector('#play-live').textContent==='播放');
    await $('#play-live').click();
    await page.waitForFunction(()=>document.querySelector('#play-live').textContent==='暂停' &&
      document.querySelector('#audition-player').paused);
    await audio().evaluate(el=>{ el.currentTime=0; return el.play(); });
    await page.waitForFunction(()=>{
      const player=document.querySelector('#audition-player');
      return document.querySelector('#play-live').textContent==='播放' && !player.paused && player.currentTime>.15;
    });
  }
  const src = await audio().getAttribute('src');
  await $('#audition-track').selectOption('1');
  await page.waitForFunction(previous => {
    const el=document.querySelector('#audition-player');
    return el.getAttribute('src') !== previous && el.readyState >= 2 && !el.paused;
  }, src);
  await audio().evaluate(el=>el.pause());
  await $('#shot-editor input').first().fill('山野手冲');
  await submit('/scene',()=>$('#shot-editor .primary').click());
  await $('#play-live:enabled').waitFor();
  await screenshot('film');
  await $('#native-export').click();
  await noOverflow();
  await $('#export-content').getByText('更多导出（静图、PDF 与封面海报）').click();
  await svg('poster-svg','山野手冲');
  await $('#export-close').click();
  await studioEdits(film.projectId);
  await page.setViewportSize({width:375,height:812});
  await noOverflow();
  await create('poster','晴日茶会','周六下午三点',{style:'linen',brandName:'山野',aspectRatio:'3:4'});
  await $('#native-studio-dock').getByText('编辑海报文案与配色').click();
  await form('title').fill('春日茶会');
  await form('style').selectOption('watercolor');
  await form('aspectRatio').selectOption('4:5');
  await submit('/creative',()=>$('#native-create-form button').click());
  await page.waitForFunction(()=>document.querySelector('#stage-thumb').naturalHeight === 1350);
  await noOverflow();
  await screenshot('poster-mobile');
  await $('#native-export').click();
  await noOverflow();
  assert.equal(await $('a[href$="/stems-zip"]').count(),0);
  await svg('poster-svg','春日茶会');
  if (process.platform === 'darwin') await svg('poster-outline');
  await $('#export-close').click();
  await create('music','雨后散步','',{mood:'lofi',duration:6});
  await listen();
  const first = await audio().getAttribute('src');
  await $('#replace-mood').selectOption('ambient');
  await submit('/synth-music',()=>$('#replace-music').click());
  assert.notEqual(await audio().getAttribute('src'),first);
  assert.equal(await $('#replace-mood').inputValue(),'ambient');
  await listen();
  await noOverflow();
  await screenshot('music-mobile');
  await $('#native-export').click();
  await noOverflow();
  const wav = await download($('#export-content a[href$="/music-wav"]'));
  assert.equal(wav.bytes.toString('ascii',0,4),'RIFF');
  assert.equal(wav.bytes.toString('ascii',8,12),'WAVE');
  const zip = await download($('#export-content a[href$="/stems-zip"]'));
  const list = (await exec('unzip',['-Z1',zip.path])).stdout.trim().split('\n');
  console.log('Stems',list);
  assert(list.includes('music.mid') && list.includes('plan.json') && list.filter(file=>file.endsWith('.wav')).length > 2);
  await exec('unzip',['-t',zip.path]);
  await $('#export-close').click();
  await listen();
  await $('#project-toggle').click();
  await $('#projects .project').filter({hasText:'清晨咖啡'}).click();
  await $('#play-live:enabled').waitFor();
  assert(await audio().evaluate(el=>el.paused));
  await noOverflow();
  await create('film','无配乐短片','一杯香茶。',{duration:4,withMusic:false,aspectRatio:'9:16'});
  await $('#play-live:enabled').waitFor();
  await $('.shot').last().click();
  await noOverflow();
  await $('#native-export').click();
  await noOverflow();
  assert.equal(await $('a[href$="/stems-zip"]').count(),0);
  await $('#export-close').click();
  await $('#native-studio-dock').getByText('配乐与音轨',{exact:true}).click();
  await $('#replace-mood').selectOption('upbeat');
  await submit('/synth-music',()=>$('#replace-music').click());
  assert.equal(await $('#native-studio-dock a[href$="/stems-zip"]').count(),1);
  await submit('/restore',()=>$('#native-undo').click());
  assert.equal(await $('a[href$="/stems-zip"]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS: project creation, editing, playback, SVG, WAV, stems, undo, desktop and mobile layouts');
  await renderPoster();
  await $('#export-close').click();
  assert.deepEqual(errors,[]);
  console.log('PASS: poster rasterized to 2160×2700 PNG');
  await soundPassages();
  assert.deepEqual(errors,[]);
  await recordedVoice();
  assert.deepEqual(errors,[]);
  if (process.argv.includes('--skip-video')) return;
  await renderVideo();
  assert.deepEqual(errors,[]);
  console.log('PASS: MP4 download and playback');
}

async function recordedVoice(){
  // Each direct backend edit changes the version. Wait for the current frame
  // before advancing so an in-flight preview cannot race the next fixture edit.
  const {projectId}=await create('film','原声校对','山顶日出，云雾散开',{duration:6,withMusic:false});
  await $('#play-live:enabled').waitFor();
  const source=join(root,'sample.wav');
  await exec('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=3',source]);
  await studio.compositions.importMediaBatch(projectId,[{id:'take',source,name:'原声.wav',recording:{duration:3}}],
    undefined,undefined,undefined,{placeVoice:true});
  await page.reload();
  const editor=$('#shot-editor');
  await editor.getByText('旁白 · 使用原声录音',{exact:true}).waitFor({state:'attached'});
  assert.equal(await editor.getByLabel('旁白文案').count(),0);
  await $('#play-live:enabled').waitFor();
  await editor.getByLabel('屏幕字幕').fill('山顶的第一缕阳光');
  await submit('/scene',()=>$('#shot-editor .primary').click());
  await $('#play-live:enabled').waitFor();
  const updated=await studio.compositions.read({projectId});
  assert.equal(updated.scenes[0].caption,'山顶的第一缕阳光');
  assert.ok(updated.recordings.some(t=>t.placed));
  // Recorded takes are managed by the project, not the music gain sliders.
  await studio.compositions.setTrackGain({projectId,revision:updated.revision,versionId:updated.versionId,
    path:updated.recordings.find(t=>t.placed).path,gain:0});
  await page.reload();
  await editor.getByLabel('旁白文案').waitFor({state:'attached'});
  await $('#play-live:enabled').waitFor();
  console.log('PASS: original voice protects copy, allows captions and unlocks narration after mute');
}

async function soundPassages() {
  await create('music','雨声','只要雨声，最后一秒静音',{duration:4});
  await listen();
  await $('#native-export').click();
  assert.equal(await $('#export-content a[href$="/stems-zip"]').count(),0);
  const rain=await download($('#export-content a[href$="/music-wav"]'));
  assert(rain.bytes.subarray(44,44+48000*4).some(Boolean));
  assert(!rain.bytes.subarray(44+3*48000*4).some(Boolean));
  await $('#export-close').click();
  await create('music','雨中钢琴','前半段只有雨声，后半段加入钢琴独奏',{duration:6});
  await listen();
  const url=await audio().getAttribute('src');
  assert.match(url,/\/music-wav$/);
  await $('#native-export').click();
  const link=$('#export-content a[href$="/music-wav"]');
  assert.equal(url,await link.getAttribute('href'));
  const mix=await download(link);
  assert.equal(mix.bytes.length,44+6*48000*4);
  await $('#export-close').click();
  await create('film','确认排期','打开拍摄单，点击确认排期，进入周五日程，不要配乐，只保留点击声',{duration:8});
  await $('#play-live:enabled').waitFor();
  assert.equal(await $('#audition-track option').count(),1);
  assert.match(await $('#audition-track option').first().textContent(),/音效|拟音/);
  await noOverflow();
  console.log('PASS: ambience-only WAV, full mix playback, film with one effects stem');
}

async function renderPoster() {
  await $('#project-toggle').click();
  await $('#projects .project').filter({hasText:'春日茶会'}).click();
  await $('#native-export').click();
  await $('#export-content').getByText('海报 · 2× PNG').click();
  const png = await download($('#export-content a[download$="still.png"]'));
  assert.deepEqual([png.bytes.readUInt32BE(16),png.bytes.readUInt32BE(20)],[2160,2700]);
  assert(png.bytes.length > 50000,'Unexpectedly small PNG, check artwork');
}

async function renderVideo() {
  await $('#project-toggle').click();
  await $('#projects .project').filter({hasText:'清晨咖啡'}).click();
  await $('#native-export').click();
  await submit('/render',()=>$('#render-video').click());
  await page.waitForFunction(()=>!document.querySelector('#download').hidden || !document.querySelector('#run-error').hidden, null, {timeout:240000});
  assert(await $('#run-error').isHidden(),await $('#run-error').textContent());
  const mp4 = await download($('#download'));
  const streams = JSON.parse((await exec('ffprobe',['-v','error','-show_entries','stream=codec_type,width,height,duration','-of','json',mp4.path])).stdout).streams;
  console.log('MP4',streams);
  assert(streams.some(s=>s.codec_type==='video' && s.width===1920 && s.height===1080 && Number(s.duration)===6));
  assert(streams.some(s=>s.codec_type==='audio'));
  await $('#mode-video').click();
  await page.waitForFunction(()=>document.querySelector('#video').readyState >= 2);
  const movie = await $('#download').getAttribute('href');
  await $('#native-export').click();
  await $('#export-content [name="audioMixMode"]').selectOption('plate');
  const plate = await submit('/render',()=>$('#render-video').click());
  await $('#status').filter({hasText:'正在生成无声底片'}).waitFor();
  assert.equal(await $('#video').getAttribute('src'),movie);
  assert.equal(await $('#download').getAttribute('href'),movie);
  await $('#native-export').click();
  await $('#render-video:disabled').filter({hasText:'正在生成无声底片'}).waitFor();
  await $('#export-content [name="audioMixMode"]').selectOption('sfx-only');
  const plateLink = $(`#export-content a[href$="/exports/${plate.id}"]`);
  await plateLink.waitFor({timeout:120000});
  assert(await $('#render-video').isEnabled());
  assert.equal(await $('#export-content [name="audioMixMode"]').inputValue(),'sfx-only');
  assert.equal(await $('#download').getAttribute('href'),movie);
  assert.equal(await $('#video').getAttribute('src'),movie);
  assert.equal(await $('#export-content a[href$="/jianying-zip"]').count(),1);
  const silent = await download(plateLink);
  const tracks = await exec('ffprobe',['-v','error','-show_entries','stream=codec_type','-of','json',silent.path]);
  assert.deepEqual(JSON.parse(tracks.stdout).streams.map(s=>s.codec_type),['video']);
  await noOverflow();
  console.log('PASS: background plate export updates downloads without replacing film or export settings');
}

try {
  studio = await startStandaloneStudio({dataRoot:root,port:0});
  const browserPath = process.env.PIXELOOP_CHROMIUM || (existsSync(chromium.executablePath()) ? undefined : availableChromium());
  browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--disable-crash-reporter'] });
  page = await browser.newPage({viewport:{width:1366,height:900},acceptDownloads:true});
  // Optional fallback for local Chromium network-service outages. Forward the
  // original method, URL, body and headers; never supply a synthetic response.
  if (process.argv.includes('--forward-http')) {
    await page.route(/^http:\/\/127\.0\.0\.1:\d+\//, async route => {
      try {
        const response = await route.fetch({timeout:120000,maxRedirects:0});
        await route.fulfill({response});
      } catch {
        if (!page.isClosed()) await route.abort().catch(()=>{});
      }
    });
  }
  page.setDefaultTimeout(25000);
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',r=>{ if (r.status()>=400 && r.url().includes('/api/')) errors.push(`${r.status()} ${r.url()}`); });
  await fixture();
} catch (error) {
  console.error(errors, await page?.locator('.error:visible, #preview-alert:visible, #sync-alert:visible').allTextContents().catch(()=>[]));
  throw error;
} finally {
  if (shots) console.log('Screenshots:',shots);
  await browser?.close();
  await studio?.close();
  await rm(root,{recursive:true,force:true});
}
