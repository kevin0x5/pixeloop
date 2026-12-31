#!/usr/bin/env node
// node scripts/desktop-acceptance.mjs [--export] [--shots]
// Offline Chromium smoke test, NOT the native DSH application. No install or persistent profile.
// Optional overrides: PIXELOOP_REACT_MODULES, PIXELOOP_PLAYWRIGHT_MODULES (node_modules dirs),
// PIXELOOP_CHROMIUM (executable). By default use local packages or the existing npm execution cache.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { runStudioTool } from '../runtime/composition-tools.mjs';
import { startStandaloneStudio } from '../runtime/standalone-studio.mjs';
import { desktopFetch, desktopRoute } from '../runtime/desktop-bridge.mjs';

const output = process.env.PIXELOOP_DESKTOP_PROOF || await mkdtemp(join(tmpdir(), 'pixeloop-dsh-review-'));
const origin = 'http://dsh.internal';
const title = 'Pixeloop · 产品发布会';
const report = { host: 'simulated DSH slots', started: new Date().toISOString(), screenshots: [], checks: {}, errors: [] };
const require = createRequire(import.meta.url);
const modules = [
  ...require.resolve.paths('react'),
];
function installed(override, matches, description) {
  const found = (override ? [resolve(override)] : modules).find(matches);
  if (!found) throw new Error(`Missing ${description}; point the corresponding *_MODULES variable at an existing node_modules directory.`);
  return found;
}
const react = installed(process.env.PIXELOOP_REACT_MODULES, dir =>
  ['react', 'react-dom'].every(name => existsSync(join(dir, `${name}/umd/${name}.production.min.js`))), 'React 18 + ReactDOM UMD');
const playwright = installed(process.env.PIXELOOP_PLAYWRIGHT_MODULES, dir => {
  const pkg = join(dir, 'playwright/package.json');
  return existsSync(pkg) && !JSON.parse(readFileSync(pkg)).version.includes('-');
}, 'stable Playwright');
const { chromium } = require(join(playwright, 'playwright'));

// Only emulate registration, mounting and panel selection. The CSS, components,
// hooks, requests, iframe, and event handlers are all from the unmodified client.
const host = `<!doctype html><html lang="zh"><meta charset="utf-8">
<style>html,body,#root{height:100%;margin:0;color-scheme:light dark}#root.card{width:390px;height:auto;display:flow-root}</style>
<div id="root"></div><script src="/react.js"></script><script src="/react-dom.js"></script>
<script>
const mount = document.getElementById('root');
const root = ReactDOM.createRoot(mount);
const slots = new Map();
function show(name, props) {
  mount.className = name === 'main' ? '' : 'card';
  root.render(React.createElement(slots.get(name), props));
}
window.__ModuleLoader__ = {load({factory}) {
  factory(name => { if (name === 'react') return React; throw Error(name); }).apply({
    effect: run => run(),
    slots: {inject: (_, run) => run(), register: ({name}, component) => slots.set(name, component)},
    layout: {selectPanel: () => show('main')}
  });
  const projectId = new URLSearchParams(location.search).get('card');
  if(location.search==='?early=1'){
    const props={sessionId:'early',useSession:s=>s({running:true}),useInput:s=>s({phase:'plain',draft:'留着这段输入'})};
    root.render(React.createElement('div',{'data-composer-seat':''},
      React.createElement(slots.get('conversation.session.header.utilities'),props),
      React.createElement(slots.get('conversation.input.dock'),props)));
  }else if(location.search==='?recordings=1'){
    mount.style.cssText='box-sizing:border-box;padding:12px;display:flex;align-items:flex-end;justify-content:center;background:Canvas';
    show('conversation.input.left',{sessionId:'test-voice',useInput:select=>select({draft:'用我的录音做科普'})});
  }else if(location.search==='?revise=1'){
    mount.style.cssText='box-sizing:border-box;padding:12px;display:flex;align-items:flex-end;justify-content:center;background:Canvas';
    show('conversation.input.left',{sessionId:'test-revise',useInput:select=>select({draft:'用 Pixeloop 修改《山间咖啡》第 2 秒附近，'})});
  }else if(location.search==='?onboarding=1'){
    const NewLabel=slots.get('sidebar.session.action'),Main=slots.get('main'),Starters=slots.get('conversation.input.dock');
    function OnboardingHost(){
      const [view,setView]=React.useState('library');
      const [draft,setDraft]=React.useState('');
      const [rev,setRev]=React.useState(0);
      const set=value=>{setDraft(value);setRev(n=>n+1);};
      return React.createElement('div',{style:{display:'grid',gridTemplateColumns:'180px 1fr',height:'100%'}},
        React.createElement('aside',{style:{padding:'16px',borderRight:'1px solid #ffffff1a'}},
          React.createElement(NewLabel,null,
            React.createElement('button',{type:'button','aria-label':'新会话',onClick:()=>setView('composer')},'新会话'))),
        view==='library'?React.createElement(Main):
          React.createElement('div',{'data-composer-seat':'',style:{display:'grid',alignContent:'center',justifyItems:'center',gap:'12px',padding:'32px'}},
            React.createElement('textarea',{'aria-label':'创作输入',rows:3,style:{width:'min(680px,90%)',padding:'12px',fontSize:'14px'},
              value:draft,onChange:e=>set(e.target.value)}),
            React.createElement(Starters,{
              sessionId:'first-run',
              useSession:select=>select({blank:true,running:false,promptAttempted:false,subagent:false}),
              useInput:select=>select({draft,draftRev:rev,phase:'plain',occurrences:[]}),
              inputActions:{setDraft:set},
            })));
    }
    mount.className='';
    root.render(React.createElement(OnboardingHost));
  }else if (projectId) show('conversation.chat.markdown.fence', {code: JSON.stringify({projectId})});
  else show('main');
}};
addEventListener('message', e => {
  if (e.source === document.querySelector('iframe')?.contentWindow && e.data?.type === 'pixeloop:time')
    window.lastDraw = e.data.time;
});
</script><script src="/desktop.js"></script></html>`;
const assets = new Map([
  ['/react.js', readFileSync(join(react, 'react/umd/react.production.min.js'))],
  ['/react-dom.js', readFileSync(join(react, 'react-dom/umd/react-dom.production.min.js'))],
  ['/desktop.js', readFileSync(new URL('../client/desktop.js', import.meta.url))],
]);
report.clientSha256 = createHash('sha256').update(assets.get('/desktop.js')).digest('hex');

let beforeLibraryRead;
async function routeHost(route, gateway) {
  const req = route.request();
  const url = new URL(req.url());
  if (url.origin !== origin) return route.abort();
  if (url.pathname === '/') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: host });
  if (assets.has(url.pathname)) return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: assets.get(url.pathname) });
  if (url.pathname !== desktopRoute) return route.fulfill({ status: 404 });
  if(['/api/compositions','/api/jobs'].includes(url.searchParams.get('route')))await beforeLibraryRead?.();
  const response = await gateway(new Request(url, {
    method: req.method(), headers: await req.allHeaders(), body: req.postDataBuffer(),
  }));
  const headers = new Headers(response.headers);
  // fetch decodes the body. Retain the backend's real CSP, MIME, and range headers.
  for (const key of ['content-length', 'transfer-encoding', 'content-encoding', 'connection']) headers.delete(key);
  const body = Buffer.from(await response.arrayBuffer());
  if (!response.ok) report.errors.push(`${url.searchParams.get('route')}: ${response.status} ${body.toString('utf8', 0, 200)}`);
  await route.fulfill({ status: response.status, headers: Object.fromEntries(headers), body });
}

async function seed(gateway) {
  async function api(route, data) {
    const res = await gateway(new Request(`${origin}${desktopRoute}?${new URLSearchParams({ route })}`, data && {
      method: 'POST', headers: { 'x-pixeloop-intent': 'studio', 'content-type': 'application/json' }, body: JSON.stringify(data),
    }));
    if (!res.ok) throw new Error(`${route}: ${res.status} ${await res.text()}`);
    return res.json();
  }
  for (const [packId, name] of [['brand-film', '品牌故事'], ['edu-course', '数学可视化'], ['saas-launch', title]]) {
    const project = await api('/api/industry-packs/create', { packId, title: name, withMusic: name === title, mode: 'fast' });
    if (name === title) return api(`/api/compositions/${project.projectId}`);
  }
}

async function capture(page, name, options = {}) {
  const path = join(output, `${name}.png`);
  await page.screenshot({ path, ...options });
  report.screenshots.push(path);
}

// Inspect the composited screenshot, not a WebGL readback or simply iframe presence.
// Exclude the controls: they can wrap onto two rows on narrow cards.
async function checkCanvas(page) {
  const frame = page.locator('iframe.px-live-frame');
  await frame.waitFor();
  await page.waitForFunction(() => Number.isFinite(window.lastDraw), null, { timeout: 8000 }).catch(() => {});
  const stage = frame.contentFrame().locator('#stage');
  const controlsTop = await stage.count() ? await stage.evaluate(() => {
    const controls = document.querySelector('input[aria-label="播放位置"]')?.parentElement;
    return controls?.offsetHeight ? controls.getBoundingClientRect().top / innerHeight : 1;
  }) : 1;
  const png = await frame.screenshot();
  const stats = await page.evaluate(async ({ base64, controlsTop }) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], {type:'image/png'}));
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = Math.max(1, Math.floor(image.height * Math.min(controlsTop, 0.8)) - 2);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let bright = 0;
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i] + rgba[i+1] + rgba[i+2] > 480) bright++;
    }
    return { width: image.width, height: image.height, controlsTop, brightRatio: bright / (rgba.length / 4), time: window.lastDraw ?? null };
  }, { base64: png.toString('base64'), controlsTop });
  stats.text = await stage.count() ? (await stage.innerText()).trim().slice(0, 100) : '';
  if (stats.time === null || stats.brightRatio < 0.001 || stats.brightRatio > 0.99 || !stats.text)
    report.errors.push(`实时画布未确认有效内容：${JSON.stringify(stats)}`);
  return stats;
}

async function checkLayout(page, narrow) {
  const layout = await page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    const stage = rect('.px-studio-stage'), host = rect('#root');
    const overflow = [...document.querySelectorAll('#root,.px-root,.px-scroll,.px-studio-shell,.px-studio-stage,.px-transport-bar,.px-fine-controls')]
      .filter(el => el.scrollWidth > el.clientWidth + 2)
      .map(el => [el.className || el.id, el.scrollWidth - el.clientWidth]);
    const unwanted=document.querySelectorAll('.px-studio-dock,.px-object-editor,.px-cue-row,.px-trim-handle').length;
    return {width:host.width,stage:stage.width,overflow,unwanted};
  });
  if(layout.unwanted||layout.overflow.length||!layout.stage||(!narrow&&layout.stage<layout.width*.65))
    report.errors.push('预览布局异常 '+JSON.stringify(layout));
  return layout;
}

async function still(page, movie) {
  const [result]=await Promise.all([page.waitForEvent('download',{timeout:35000}),
    page.getByRole('button',{name:'保存当前画面'}).click()]);
  const data=readFileSync(await result.path());
  if(data.toString('ascii',1,4)!=='PNG'||data.readUInt32BE(16)<320||data.readUInt32BE(20)<180)
    throw new Error('未保存有效的当前画面');
  if(movie){
    const pixels=(file,at=[])=>execFileSync('ffmpeg',['-v','error',...at,'-i',file,'-frames:v','1',
      '-vf','scale=320:180','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
    const expected=pixels(movie,['-ss','4']);
    const actual=pixels(await result.path());
    let changed=0;
    for(let i=0;i<actual.length;i++)if(Math.abs(expected[i]-actual[i])>28)changed++;
    if(actual.length!==expected.length||!actual.length||changed/actual.length>.006)
      throw new Error('刚跳转后保存的画面与视频第 4 秒不一致');
    report.checks.stillPixelDifference=changed/actual.length;
  }
  return [data.readUInt32BE(16),data.readUInt32BE(20)];
}

async function checkSeek(page, target, expected, { fps, duration }, label) {
  await target.click();
  // One frame of quantization plus a CSS pixel of click rounding on the waveform.
  const tolerance = 1 / fps + duration / (await page.locator('.px-multitrack').boundingBox()).width;
  await page.waitForFunction(({ expected, duration, tolerance }) => {
    const left = parseFloat(document.querySelector('.px-playhead')?.style.left);
    return Math.abs(window.lastDraw - expected) <= tolerance && Math.abs(left * duration / 100 - expected) <= tolerance;
  }, { expected, duration, tolerance }, { timeout: 3500 })
    .catch(() => report.errors.push(`点击${label}后，实时画布时码或时间线播放头未到达 ${expected}s`));
  return { expected, time: await page.evaluate(() => window.lastDraw ?? null),
    playhead: await page.locator('.px-playhead').evaluate(el => el.style.left) };
}

async function exerciseShotNames(page) {
  const title='素材核对';
  await studio.compositions.createCreative({kind:'film',title,duration:15,fps:24,withMusic:false,
    brief:'流程：上传素材 → 同时检查尺寸和检查格式 → 汇总异常 → 生成报告。用时从 9 分钟降到 2 分钟。片尾：查看报告'});
  await page.goto(origin);
  await page.locator('.px-media-open').filter({hasText:title}).click();
  await page.getByRole('button',{name:'时间线',exact:true}).click();
  const clips=page.locator('.px-mt-clip strong');
  await clips.nth(5).waitFor();
  const names=await clips.allTextContents();
  const expected=['上传素材','检查尺寸','汇总异常','生成报告','用时','查看报告'];
  if(names.length!==expected.length||expected.some((v,i)=>!names[i].includes(v)))
    throw new Error('时间线没有显示对应的操作或结果 '+names.join('/'));
  report.checks.shotNames=names;
}

async function exerciseRecordings(page) {
  // The standalone server has no desktop preferences. Only that host
  // endpoint is stubbed here. All recording requests use the live bridge.
  let settings={duration:10};
  const prefs=url=>url.searchParams.get('route')==='/api/creation-settings';
  await page.route(prefs,route=>{
    if(route.request().method()==='POST')settings=route.request().postDataJSON().settings;
    return route.fulfill({json:{settings}});
  });
  const take=(name,freq,seconds)=>{
    const file=join(dataRoot,name);
    execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency='+freq+':duration='+seconds+':sample_rate=16000',file]);
    return {name,mimeType:'audio/wav',buffer:readFileSync(file)};
  };
  const button=name=>page.getByRole('button',{name,exact:true});
  const open=()=>page.locator('.px-source-count').click();
  try{
    await page.setViewportSize({width:510,height:476});
    await page.emulateMedia({colorScheme:'light'});
    await page.goto(origin+'/?recordings=1');
    await page.getByLabel('添加创作资料').setInputFiles([take('开场.wav',350,5),take('第二段.wav',520,7)]);
    await page.getByText('原声 0:12',{exact:false}).first().waitFor();
    await open();
    await button('按原声时长').click();
    await button('按原声时长').waitFor({state:'detached'});
    if(settings!==null)throw Error('A fixed duration is still set');
    await button('试听 开场.wav').click();
    await button('暂停 开场.wav').waitFor();
    await page.getByText('0:01 / 0:05',{exact:true}).waitFor();
    await button('暂停 开场.wav').click();
    await button('上移 第二段.wav').click();
    await page.waitForFunction(()=>document.querySelector('.px-source-chip span')?.textContent==='第二段.wav');
    await page.reload();await open();
    if(await page.locator('.px-source-chip span').first().textContent()!=='第二段.wav')throw Error('Original take order lost');
    await capture(page,'original-takes');
    await page.emulateMedia({colorScheme:'dark'});
    await page.setViewportSize({width:320,height:400});
    await button('试听 第二段.wav').click();
    await page.getByText('0:01 / 0:07',{exact:true}).waitFor();
    await capture(page,'original-takes-dark');
    await page.keyboard.press('Escape');
    await page.locator('.px-source-list').waitFor({state:'detached'});
    await open();
    await button('试听 第二段.wav').waitFor();
    await button('移除 第二段.wav').click();
    await page.getByText('原声 0:05',{exact:true}).waitFor();
    const photo={name:'IMG_4815.png',mimeType:'image/png',buffer:execFileSync('ffmpeg',
      ['-v','error','-f','lavfi','-i','testsrc=size=320x180:rate=1','-frames:v','1','-c:v','png','-f','image2pipe','-'])};
    await page.getByLabel('添加创作资料').setInputFiles([photo]);
    await page.getByText('原声 0:05 · 1 张图',{exact:true}).waitFor();
    await page.reload();await open();
    const tile=page.locator('.px-source-chip img');
    await tile.evaluate(img=>img.decode());
    if(await tile.evaluate(img=>img.naturalWidth>96||!img.naturalHeight))throw Error('Missing compact image preview');
    await capture(page,'original-photo');
    await button('移除 IMG_4815.png').click();
    await page.getByText('原声 0:05',{exact:true}).waitFor();
    await button('移除 开场.wav').click();
    await page.locator('.px-source-count').waitFor({state:'detached'});
    await page.goto(origin+'/?revise=1');
    await page.getByLabel('添加创作资料').waitFor({state:'attached'});
    if(!await page.locator('.px-source-input').isVisible()||await button('视频设置').isVisible())
      throw new Error('修改已有作品时应保留添加素材入口并隐藏视频设置');
    report.checks.reviseAttachment=true;
    report.checks.recordedNarration=true;
  }finally{
    await page.unroute(prefs);
    await page.setViewportSize({width:1440,height:960});
    await page.emulateMedia({colorScheme:'dark'});
  }
}


async function exerciseOnboarding(page) {
  const emptyList = url => ['/api/compositions', '/api/jobs'].includes(url.searchParams.get('route'));
  await page.route(emptyList, route => {
    const r = new URL(route.request().url()).searchParams.get('route');
    return route.fulfill({ json: r === '/api/jobs' ? { jobs: [] } : { projects: [] } });
  });
  try {
    await page.goto(origin + '/?onboarding=1');
    const group = page.getByRole('group', { name: '快速开始创作' });
    await group.waitFor();
    if (await page.locator('main.px-library textarea:visible, main.px-library [contenteditable=true], main.px-library button[type=submit]:visible').count())
      throw new Error('空作品库不应包含输入框或提交按钮');
    await capture(page, '00-empty-onboarding');
    await group.getByRole('button', { name: /图片/ }).click();
    const editor = page.getByLabel('创作输入');
    await editor.waitFor();
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="创作输入"]')?.value === '用 Pixeloop 设计一张海报，');
    const example = page.getByRole('button', { name: '试试示例', exact: true });
    await example.waitFor();
    await capture(page, '00b-starter-example');
    await example.click();
    await page.waitForFunction(() => document.querySelector('textarea[aria-label="创作输入"]')?.value.includes('山野音乐节'));
    report.checks.firstRunOnboarding = true;
  } finally {
    await page.unroute(emptyList);
  }
}

async function exerciseDesktop(page, project) {
  const checks = report.checks;
  let simulateMissing = true;
  const envRoute = url => url.searchParams.get('route') === '/api/environment';
  await page.route(envRoute, route => {
    const reqUrl = new URL(route.request().url());
    if (simulateMissing && reqUrl.searchParams.get('recheck') !== '1') {
      return route.fulfill({ json: { ready: false, missing: [{ id: 'ffmpeg', label: 'FFmpeg（含 ffprobe）', fix: '安装 FFmpeg' }] } });
    }
    simulateMissing = false;
    return route.fallback();
  });
  try {
    await page.goto(origin);
    const notice = page.getByRole('status', { name: '本地导出工具提示' });
    await notice.waitFor();
    await notice.getByRole('button', { name: '重新检查', exact: true }).click();
    await notice.waitFor({ state: 'detached' });
    checks.envRecheck = true;
  } finally {
    await page.unroute(envRoute);
  }
  const open = page.locator('.px-media-card').getByRole('button').filter({ hasText: title });
  await open.waitFor();
  checks.library = await page.locator('.px-media-card').count();
  if (checks.library !== 3) report.errors.push(`作品库应有 3 件作品，实际 ${checks.library}`);
  if(await page.locator('main.px-library textarea:visible,main.px-library [contenteditable=true],main.px-library button[type=submit]:visible').count())
    throw new Error('作品库不应包含创作输入框或提交按钮');
  checks.libraryOnly=true;
  await capture(page, '01-library');
  const cover=open.locator('.px-draft-cover strong');
  if(await cover.innerText()!==project.scenes[0].title)throw new Error('未导出作品的封面与第一镜不符');
  const search=page.getByRole('searchbox');
  await page.getByRole('button',{name:'搜索作品'}).click();
  await search.fill(project.scenes[0].title);
  if(await page.locator('.px-media-card').count()!==1||!await open.isVisible())throw new Error('按封面文案未找到对应作品');
  await search.press('Escape');
  checks.searchByOpening=true;
  await open.click();
  await page.locator('.px-studio-shell').getByText(title, { exact: true }).first().waitFor();
  checks.wide = await checkCanvas(page);
  if(await page.locator('.px-studio-dock:visible').count())throw new Error('普通作品默认应只展示预览');
  await capture(page,'02-playback');
  if(await page.locator('.px-dock-tabs,.px-mt-clip').count())throw new Error('预览时不应展示编辑工具或时间线');
  checks.wideLayout=await checkLayout(page,false);
  const { format, scenes } = project;
  await page.getByRole('button',{name:'时间线',exact:true}).click();
  const second=scenes[1];
  checks.timeline = await checkSeek(page, page.locator('.px-mt-clip button').nth(1),
    (second.startFrame + Math.round(Math.min(.8*format.fps,second.frames*.35))) / format.fps, format, '第二镜');
  const visible=await page.frameLocator('iframe.px-live-frame').locator(`[data-pixeloop-scene="${second.id}"] h1:visible`).first().innerText();
  if (visible!==second.title) report.errors.push(`第二镜标题不符：${visible}`);
  await capture(page, '05-timeline');
  checks.waveform = await checkSeek(page, page.locator('.px-waveform'), format.duration / 2, format, '波形中点');
  await capture(page, '05b-waveform');
  const button=name=>page.getByRole('button',{name,exact:true});
  const scrub=page.locator('.px-transport-bar input');
  const point=Number(await scrub.inputValue());
  await button('上一帧').click();
  await page.waitForFunction(n=>Number(document.querySelector('.px-transport-bar input').value)===n,point-1);
  await button('下一帧').click();
  await page.waitForFunction(n=>Number(document.querySelector('.px-transport-bar input').value)===n,point);
  if(await button('标记').count())throw new Error('出现不可保存的标记');
  await page.getByLabel('播放倍速').selectOption('1.5');
  checks.liveStill=await still(page);
  await page.setViewportSize({width:420,height:780});
  checks.smallLayout=await checkLayout(page,true);
  await capture(page,'05c-compact');
  await button('时间线').click();
  if(await page.locator('.px-mt-clip').count())throw new Error('时间线未收起');
  await page.setViewportSize({width:1440,height:960});
}

async function exerciseCard(page, project) {
  const checks = report.checks;
  // Narrow conversation cards are embedded in a desktop viewport, not a mobile browser.
  await page.goto(`${origin}/?card=${project.projectId}`);
  const card = page.getByRole('region', { name: 'Pixeloop 作品卡' });
  await card.getByRole('button', { name: /预览视频|查看成片/ }).click();
  checks.card = await checkCanvas(page);
  checks.cardLayout = await checkLayout(page, true);
  if(await page.locator('.px-object-editor').count())report.errors.push('聊天卡默认展开了编辑器');
  await capture(page, '06-card', { fullPage: true, clip: await page.locator('#root').boundingBox() });
  const toggle=page.getByRole('button',{name:'时间线',exact:true});
  await toggle.click();
  await page.locator('.px-mt-clip button').nth(1).click();
  await page.waitForFunction(()=>document.querySelector('.px-mt-clip:nth-child(2) button')?.getAttribute('aria-pressed')==='true');
  await toggle.click();
  await page.locator('#root').evaluate(el=>el.style.width='650px');
  await checkLayout(page,true);
  await capture(page,'06b-chat',{clip:await page.locator('#root').boundingBox()});
  await card.getByRole('button',{name:'收起预览'}).click();
  await card.locator('.px-result').waitFor();
  if(await card.locator('iframe,video').count())throw Error('收起后仍有播放器');
  await card.locator('.px-result').click();
  await card.locator('iframe').waitFor();
  await card.getByRole('button',{name:'收起预览'}).click();
  await card.locator('.px-result').waitFor();
  checks.collapse=true;
}

async function assertCommentVisible(page,where){
  const rects=await page.locator('.px-note-compose').evaluate(el=>{
    const modal=el.closest('dialog');
    const box=modal?.getBoundingClientRect();
    const bounds={top:Math.max(0,box?.top??0),bottom:Math.min(innerHeight,box?.bottom??innerHeight),
      left:Math.max(0,box?.left??0),right:Math.min(innerWidth,box?.right??innerWidth)};
    const controls=[...el.querySelectorAll('button,textarea,time')].map(c=>{
      const r=c.getBoundingClientRect();
      return [c.tagName,r.left,r.top,r.right,r.bottom];
    });
    return {bounds,controls,focused:el.querySelector('textarea')===document.activeElement};
  });
  const {top,bottom,left,right}=rects.bounds;
  if(!rects.focused||rects.controls.length<5||rects.controls.some(([,x,y,r,b])=>
    x<left||y<top||r>right||b>bottom-2||r<=x||b<=y))
    throw Error(where+' 评论或按钮不可见 '+JSON.stringify(rects));
}

async function exerciseShotEdits(page,project){
  const button=name=>page.getByRole('button',{name,exact:true});
  const field=i=>page.getByRole('textbox',{name:'第 '+i+' 镜修改意见',exact:true});
  const sent=[],viewport=page.viewportSize();
  const shots=Array.from({length:8},(_,i)=>({id:'s'+(i+1),title:'镜头 '+(i+1),
    from:3*i,to:3*(i+1),status:'planned',action:'展示第 '+(i+1)+' 步'}));
  const plan={...project,scenes:[],shotPlan:{authored:[]},previewUrl:null,evidence:null,deliveries:[],export:null,
    production:{aligned:true,shots,duration:24}};
  const target=url=>['/api/composition-session','/api/production-feedback'].includes(url.searchParams.get('route'));
  let refuse=false,live=true;
  await page.route(target,async r=>{
    if(r.request().method()==='POST'){
      sent.push(r.request().postDataJSON());
      return r.fulfill({json:{accepted:!refuse}});
    }
    return r.fulfill({json:{project:plan,feedback:live?{projectId:plan.projectId,versionId:plan.versionId,key:'turn'}:null,
      activity:{bound:true,stage:'planning',updated:Date.now()}}});
  });
  const receipt=n=>page.getByText('已发送 '+n+' 处修改',{exact:true}).waitFor();
  try{
    await page.goto(origin+'/?early=1');
    await button('看分镜').click();
    await button('修改第 3 镜').click();
    await field(3).fill('标题移到上方');
    await field(3).dispatchEvent('keydown',{key:'Enter',ctrlKey:true,isComposing:true});
    if(sent.length||!await field(3).evaluate(el=>el===document.activeElement))throw Error('输入法意外发送或焦点丢失');
    await capture(page,'single-shot-edit');
    await button('发送 1 处修改').click();
    await receipt(1);
    if(sent.length!==1||sent[0].shotRefs?.length!==1||sent[0].shotRefs[0].id!=='s3'||
      !sent[0].text.includes('第 3 镜「镜头 3」（6–9 秒，镜头 ID s3）：标题移到上方')||
      !sent[0].text.includes('其他镜头'))throw Error('未正确指定单个镜头');
    await button('修改第 8 镜').click();
    await field(8).fill('片尾留白');
    await button('修改第 2 镜').click();
    await field(2).fill('旧文案');
    await button('清除第 2 镜意见').click();
    await field(2).fill('加大字号');
    await button('关闭分镜').click();
    await button('继续修改').click();
    if(await field(2).inputValue()!=='加大字号')throw Error('关闭后草稿丢失');
    await button('编辑第 8 镜意见').click();
    await page.setViewportSize({width:390,height:560});
    await field(8).fill('片尾留白两秒');
    await button('定位到第 2 镜').click();
    if(await field(2).inputValue()!=='加大字号')throw Error('无法跳回第二镜');
    await button('定位到第 8 镜').click();
    await field(8).waitFor();
    for(const el of [field(8),button('发送 2 处修改')]){
      if(!await el.evaluate(e=>{const {top,left,right,bottom}=e.getBoundingClientRect();
        return top>=0&&left>=0&&right<=innerWidth&&bottom<=innerHeight&&e.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2));
      }))throw Error('窄窗口遮挡修改区域');
    }
    await capture(page,'multi-shot-edit');
    refuse=true;
    await field(8).press('Control+Enter');
    await page.locator('.px-shot-submit [role=alert]').waitFor();
    if(await field(8).inputValue()!=='片尾留白两秒')throw Error('发送失败丢失意见');
    refuse=false;
    await button('发送 2 处修改').evaluate(el=>{el.click();el.click();});
    await receipt(2);
    if(sent.length!==3||sent[1].requestId!==sent[2].requestId||sent[2].shotRefs.map(r=>r.id).join(',')!=='s2,s8'||
      !sent[2].text.includes('加大字号')||!sent[2].text.includes('片尾留白两秒')||sent[2].text.includes('标题移到上方'))
      throw Error('批量提交、排序或重试错误');
    await button('修改第 2 镜').click();
    await field(2).fill('背景改为浅色');
    shots[1].title='第二步';
    await button('沿用到第 2 镜').waitFor();
    if(await button('发送 1 处修改').isEnabled())throw Error('分镜变化时仍可发送');
    await button('沿用到第 2 镜').click();
    await button('整体调整').click();
    await page.getByRole('textbox',{name:'整体修改意见'}).fill('配乐轻一点');
    await button('发送 2 处修改').click();
    await receipt(2);
    if(sent.length!==4||sent[3].shotRefs[0].title!=='第二步'||!sent[3].text.includes('背景改为浅色')||
      !sent[3].text.includes('配乐轻一点'))throw Error('核对后合并意见错误');
    await button('关闭分镜').click();
    plan.shotPlan.authored=['s2'];
    shots[1].status='saved';
    await button('改分镜').click();
    await page.getByRole('button',{name:/^查看第二步/}).waitFor();
    await button('修改第 2 镜').click();
    await field(2).fill('沿用原画面');
    live=false;
    await button('带到对话').waitFor();
    if(sent.length!==4||await field(2).inputValue()!=='沿用原画面')throw Error('停止制作后自动发送或丢失意见');
    report.checks.shotEdits=true;
  } finally {
    await page.setViewportSize(viewport);
    await page.unroute(target);
  }
}


async function exerciseComments(page,project){
  const button=name=>page.getByRole('button',{name,exact:true});
  const sent=[];
  let planning=true;
  let current={...project,format:{...project.format,width:1080,height:1920}};
  const target=url=>['/api/composition-session','/api/production-feedback'].includes(url.searchParams.get('route'));
  await page.route(target,r=>{
    if(r.request().method()==='POST'){
      sent.push(r.request().postDataJSON());
      return r.fulfill({json:{accepted:true}});
    }
    // Before a storyboard exists, the compact general feedback path is still available.
    const view=planning?{...current,production:{...current.production,shots:[]}}:current;
    return r.fulfill({json:{project:view,feedback:{projectId:current.projectId,versionId:current.versionId,key:'turn'},
      activity:{bound:true,stage:'review',updated:Date.now()}}});
  });
  try{
    await page.goto(origin+'/?early=1');
    for(const line of ['换成蓝色','保留原声']){
      await button('补充要求').click();
      await page.getByRole('textbox',{name:'补充要求'}).fill(line);
      await button('发送').click();
    }
    await button('补充要求').waitFor();
    planning=false;
    if(sent.map(s=>s.text).join('/')!=='换成蓝色/保留原声')throw Error('连续补充要求丢失');
    await page.setViewportSize({width:1024,height:720});
    await button('看初版').click();
    const slider=page.getByRole('slider',{name:'播放位置'});
    await slider.waitFor();
    await page.waitForFunction(()=>!document.querySelector('input[aria-label="播放位置"]')?.disabled);
    const fps=project.format.fps;
    for(const [time,line] of [[3,'标题左移'],[1,'节奏慢点'],[2,'音乐轻一点']]){
      await slider.fill(String(time*fps));
      await page.waitForFunction(t=>Math.abs(window.lastDraw-t)<.01,time);
      const field=page.getByRole('textbox',{name:'这一帧的评论'});
      if(time===3){
        await page.locator('.px-studio-shell:visible').last().focus();
        await page.keyboard.down('c');
        try{
          await field.waitFor({timeout:3000});
          await field.focus();
          await page.keyboard.down('c');
          if(await field.inputValue())throw Error('长按定格快捷键留下多余字符');
        }finally{await page.keyboard.up('c');}
        await field.press('c');
        if(await field.inputValue()!=='c')throw Error('定格后不能正常输入');
        report.checks.commentShortcut=true;
      }else await button('加评论').click();
      await assertCommentVisible(page,'竖屏预览 '+time);
      if(time===1){
        await button('时间线').click();
        await field.fill('请放大窗边的标记，先让观众看清位置，再圈出需要留意的地方。其他镜头和配乐保持不变。');
        await button('回到评论').click();
        await assertCommentVisible(page,'展开时间线后返回评论');
        const fits=await page.locator('.px-fine-controls').evaluate(el=>
          el.getBoundingClientRect().bottom<=el.closest('dialog').getBoundingClientRect().bottom);
        if(!fits)throw Error('时间线逐帧操作被评论挤出窗口');
        await button('时间线').click();
      }
      if(time===2){
        await page.setViewportSize({width:420,height:520});
        await field.fill('请保留原来的画面和配乐，只修改当前这处文字。'.repeat(8));
        await page.waitForFunction(()=>document.querySelector('.px-note-entry textarea').scrollHeight>
          document.querySelector('.px-note-entry textarea').clientHeight);
        await button('回到评论').click();
        await assertCommentVisible(page,'小窗口长评论');
        await capture(page,'note-small');
        await page.setViewportSize({width:1024,height:720});
      }
      await field.fill(line);
      if(time===3)await capture(page,'note-entry');
      await field.dispatchEvent('keydown',{key:'Enter',isComposing:true});
      if(await field.inputValue()!==line)throw Error('输入法误发');
      await field.press('Enter');
    }
    await button('编辑 0:02.00').click();
    await assertCommentVisible(page,'修改已有评论');
    report.checks.commentViewport=true;
    await page.getByRole('textbox',{name:'这一帧的评论'}).fill('音乐轻些');
    await button('保存修改').click();
    await button('关闭预览').click();
    await page.setViewportSize({width:1440,height:960});
    await button('看初版').click();
    await button('发送到当前制作 · 3 条').waitFor();
    await page.waitForFunction(()=>document.querySelector('input[aria-label="播放位置"]')?.disabled===false);
    await capture(page,'notes');
    await page.locator('.px-note-link').last().click();
    await page.waitForFunction(()=>Math.abs(window.lastDraw-3)<.01);
    await button('发送到当前制作 · 3 条').click();
    await page.getByText('已发送 3 条意见，下一步处理').waitFor();
    if(sent.length!==3||!/1 秒.*节奏慢点[\s\S]*2 秒.*音乐轻些[\s\S]*3 秒.*标题左移/.test(sent[2].text))throw Error('批量意见错误 '+JSON.stringify(sent));
    report.checks.batchNotes=true;
    await button('加评论').click();
    await page.getByLabel('这一帧的评论').fill('保留落日');
    await button('记下这条').click();
    const newVersion='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const mixVersion='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const reload=url=>[newVersion,mixVersion].some(v=>url.searchParams.get('route')?.endsWith('/preview-frame/'+v));
    await page.route(reload,r=>r.fallback({url:r.request().url().replace(newVersion,project.versionId).replace(mixVersion,project.versionId)}));
    try{
      current={...project,versionId:mixVersion,pictureKey:project.pictureKey??project.versionId};
      await page.locator('iframe.px-live-frame[src*="'+mixVersion+'"]').waitFor();
      if(await button('沿用原时间').count()||await button('发送到当前制作 · 1 条').isDisabled())
        throw Error('只改声音不应要求重新定位');
      report.checks.samePictureNotes=true;
      current={...project,versionId:newVersion,pictureKey:'new-picture'};
      await button('沿用原时间').waitFor();
      if(!await button('发送到当前制作 · 1 条').isDisabled())throw Error('新版沿用旧时间前应先核对');
      await button('沿用原时间').click();
      await button('发送到当前制作 · 1 条').click();
      await page.getByText('已发送 1 条意见，下一步处理').waitFor();
      if(sent[3].versionId!==newVersion||!sent[3].text.includes('保留落日'))throw Error('换版评论错位');
      report.checks.rebasedNote=true;
    }finally{await page.unroute(reload);}
  }finally{await page.setViewportSize({width:1440,height:960});await page.unroute(target);}
}
async function exerciseBatchDraft(page,project){
  const button=name=>page.getByRole('button',{name,exact:true});
  await page.goto(origin+'/?onboarding=1');
  await page.locator('.px-media-open').filter({hasText:title}).first().click();
  await page.waitForFunction(()=>document.querySelector('input[aria-label="播放位置"]')?.disabled===false);
  for(const at of [4,7,10]){
    await page.getByRole('slider',{name:'播放位置'}).fill(String(at*project.format.fps));
    await page.waitForFunction(t=>Math.abs(window.lastDraw-t)<.01,at);
    await button('加评论').click();
    await page.getByLabel('这一帧的评论').fill('意见'+at);
    await button('记下这条').click();
  }
  await button('移除 0:07.00').click();
  // Hidden desktop windows can stop painting during the transition to a new chat.
  const returnToChat=button('带到对话 · 2 条');
  await returnToChat.evaluate(el=>el.addEventListener('click',()=>{
    const next=window.requestAnimationFrame;
    window.requestAnimationFrame=()=>0;
    setTimeout(()=>{window.requestAnimationFrame=next;},1200);
  },{once:true,capture:true}));
  await returnToChat.click();
  await page.waitForFunction(()=>document.querySelector('[aria-label="创作输入"]')?.value.includes('意见10'),null,{polling:50});
  const value=await page.getByLabel('创作输入').inputValue();
  if(value.split('意见4').length!==2||value.split('意见10').length!==2||value.includes('意见7')||value.includes(project.projectId))
    throw Error('合并草稿错误');
  report.checks.batchDraft=true;
}

async function exerciseSegments(page,project){
  const path='/api/compositions/'+project.projectId;
  const match=url=>{
    const name=url.searchParams.get('route');
    return [path,path+'/review-clip',path+'/quality-playback','/api/segment-fixture'].includes(name)||
      name?.startsWith(path+'/evidence/');
  };
  const clip=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=0x17344c:s=640x360:r=24:d=1',
    '-c:v','libx264','-bf','0','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1']);
  const shots=['启程','过桥','灯光','到站','晚风','远山'].map((title,i)=>({title,id:'s'+i,from:i*2,to:i*2+2,status:'playback'}));
  const windows=[2,0,5,4,1,3].map(i=>({from:i*2,to:i*2+1,at:i*2+.5,viewerMode:'silent',observation:shots[i].title}));
  const evidence={samples:shots.map(({from},i)=>({time:from+.5,image:'scene'+i+'.jpg'})),
    confirmedWindows:[],playbackReviews:[],qualityReview:{policy:2,shotPlanId:'one',evidenceRun:'clip-test',verdict:'needs_playback',
      recordedAt:10,windows}};
  const button=name=>page.getByRole('button',{name,exact:true});
  const rail=page.getByRole('navigation',{name:'片段时间线'});
  const jump=n=>rail.getByRole('button',{name:new RegExp('^播放第 '+n+' 段，')});
  const feedback=page.getByRole('textbox',{name:'片段反馈'});
  const finished=()=>page.waitForFunction(()=>document.querySelector('.px-review-stage video')?.ended&&
    document.querySelector('.px-segment-notes .primary:enabled'));
  const requests=[],saved=[];
  let unblock;
  const delayed=new Promise(done=>{unblock=done;});
  await page.route(match,async r=>{
    const req=r.request(),target=new URL(req.url()).searchParams.get('route');
    if(target===path)return r.fulfill({json:{...project,title:'夜色中的旅程',shotPlan:{id:'one'},direction:null,evidence,
      production:{aligned:true,quality:evidence.qualityReview.verdict,duration:12,shots}}});
    if(target.startsWith(path+'/evidence/')){
      const n=Number(target.match(/scene([0-5])/)[1]);
      return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">'+
        '<rect width="640" height="360" fill="hsl('+(190+n*9)+',45%,20%)"/><circle cx="'+(190+50*n)+'" cy="170" r="56" fill="#eec292"/></svg>'});
    }
    if(target==='/api/segment-fixture')return r.fulfill({contentType:'video/mp4',body:clip});
    const data=req.postDataJSON(),i=data.window;
    if(target===path+'/quality-playback'){
      saved.push(data);
      if(data.verdict==='pass')evidence.confirmedWindows[i]=data.note||true;
      else Object.assign(evidence.qualityReview,{verdict:'revise',issues:[{...windows[i],action:'revise'}]});
      const receipt={window:i,evidenceRun:data.run,verdict:data.verdict,note:data.note};
      evidence.playbackReviews.push(receipt);
      return r.fulfill({json:receipt});
    }
    requests.push(i);
    if(i===4)await delayed;
    return r.fulfill({json:{mediaPath:'/api/segment-fixture',checks:{audio:false},playbackToken:'token-'+i,
      normalSpeed:true,viewerMode:'silent'}}).catch(()=>{});
  });
  try{
    await page.setViewportSize({width:1000,height:795});
    await page.emulateMedia({colorScheme:'light'});
    await page.goto(origin);
    await page.locator('.px-media-open').filter({hasText:title}).first().click();
    await button('回看片段').click();
    await rail.waitFor();
    if(await rail.locator('button').count()!==6||await jump(1).getAttribute('aria-pressed')!=='true')
      throw Error('没有从时间最早的片段开始');
    await feedback.fill('镜头稍慢一点');
    await button('返回整片').click();
    await page.getByRole('slider',{name:'播放位置'}).waitFor();
    await button('回看片段').click();
    if(await feedback.inputValue()!=='镜头稍慢一点'||saved.length)throw Error('返回整片后草稿丢失或被误提交');
    const loading=page.waitForRequest(req=>new URL(req.url()).searchParams.get('route')===path+'/review-clip');
    await jump(2).click();
    await loading;
    await jump(5).click();
    unblock();
    await finished();
    if((await feedback.inputValue())||saved.length||requests.at(-1)!==3)throw Error('跳转串段或自动提交了结论');
    const rendered=requests.length;
    await jump(5).click();
    await page.waitForFunction(()=>{
      const video=document.querySelector('.px-review-stage video');
      return video&&!video.paused&&!video.ended;
    });
    await finished();
    if(requests.length!==rendered||saved.length)throw Error('重播当前片段时重复渲染或误提交');
    await jump(5).press('Home');
    if((await feedback.inputValue())!=='镜头稍慢一点'||await button('保留这段').isEnabled())throw Error('草稿丢失或跨片段复用观看记录');
    await button('下一段').click();
    await jump(5).click();
    await finished();
    await button('保留这段').click();
    await page.locator('.px-mt-clip button[aria-pressed=true]').filter({hasText:'远山'}).waitFor();
    if(saved.length!==1||saved[0].window!==3||saved[0].note||saved[0].playback.token!=='token-3')
      throw Error('空评论保留的窗口或播放记录不一致');
    await jump(5).click();
    await page.getByText('已保留',{exact:true}).last().waitFor();
    if(await feedback.count())throw Error('已决定的片段重复要求提交');
    await jump(6).click();
    await finished();
    await button('需要调整').click();
    await jump(1).waitFor();
    await page.locator('.px-mt-clip button[aria-pressed=true]').filter({hasText:'有草稿'}).waitFor();
    if(saved[1]?.window!==2||saved[1]?.verdict!=='revise'||saved[1]?.note||await feedback.inputValue()!=='镜头稍慢一点')
      throw Error('空评论调整后未能继续查看其他片段');
    await page.waitForFunction(()=>[...document.querySelectorAll('.px-mt-clip img')].some(i=>i.naturalWidth>0));
    await capture(page,'segment-timeline');
    await page.setViewportSize({width:385,height:730});
    await jump(1).press('End');
    await page.locator('.px-segment-receipt').waitFor();
    const visible=await rail.evaluate(el=>{
      const box=el.querySelector('[aria-pressed=true]').getBoundingClientRect(),track=el.getBoundingClientRect();
      return box.left>=track.left-1&&box.right<=track.right+1&&document.documentElement.scrollWidth<=window.innerWidth;
    });
    const back=await button('返回整片').boundingBox();
    if(!visible||!back||back.height>44||back.width<68)throw Error('窄窗口的片段或返回按钮显示不完整');
    await button('上一段').click();
    await jump(1).click();
    await finished();
    await capture(page,'segment-narrow');
    await button('保留这段').click();
    await button('保留这段').filter({visible:true}).waitFor();
    await page.locator('.px-mt-clip button[aria-pressed=true]').filter({hasText:'过桥'}).waitFor();
    await button('返回整片').click();
    await page.getByRole('slider',{name:'播放位置'}).waitFor();
    if(saved.length!==3||saved[2].window!==1||saved[2].note!=='镜头稍慢一点')throw Error('原片段的草稿没有一并提交');
    report.checks.segmentTimeline=true;
  }finally{
    unblock();
    await page.unroute(match);
    await page.setViewportSize({width:1440,height:960});
    await page.emulateMedia({colorScheme:'dark'});
  }
}

async function exerciseSound(page,project){
  const path='/api/compositions/'+project.projectId;
  const match=url=>[path,path+'/review-clip','/api/sound-fixture','/api/composition-session'].includes(url.searchParams.get('route'));
  const button=name=>page.getByRole('button',{name,exact:true});
  const clip=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=s=640x360:r=24:d=2',
    '-f','lavfi','-i','sine=440:d=2','-c:v','libx264','-c:a','aac','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1']);
  const evidence={samples:[],qualityReview:{policy:2,shotPlanId:'one',evidenceRun:'attempt',
    verdict:'needs_playback',recordedAt:10,windows:[{from:0,to:2,at:.8,viewerMode:'silent',observation:'观察画面'}]}};
  const shots=['playback','playback','rework','sampled'].map((status,i)=>({
    id:'s'+i,title:['光线','观察','测量','总结'][i],from:i*2,to:i*2+2,status,...(i===2&&{issue:'读数发生变化'})}));
  const session={...project,shotPlan:{id:'one',authored:shots.slice(0,3).map(s=>s.id)},direction:null,
    evidence:{...evidence,qualityReview:{...evidence.qualityReview,windows:[...evidence.qualityReview.windows,
      {from:2,to:4,at:3,viewerMode:'silent',observation:'查看光线变化'}]}},
    production:{aligned:true,quality:'needs_playback',duration:8,shots}};
  let requested;
  await page.route(match,r=>{
    const target=new URL(r.request().url()).searchParams.get('route');
    if(target===path)return r.fulfill({json:{...project,shotPlan:{id:'one'},direction:null,evidence}});
    if(target==='/api/composition-session')return r.fulfill({json:{project:session,activity:{bound:true,stage:'review',updated:Date.now()}}});
    if(target===path+'/review-clip')requested=r.request().postDataJSON();
    if(target==='/api/sound-fixture')return r.fulfill({contentType:'video/mp4',body:clip});
    return r.fulfill({json:{mediaPath:'/api/sound-fixture',checks:{audio:true},normalSpeed:true,viewerMode:'silent'}});
  });
  try{
    await page.goto(origin);
    await page.locator('.px-media-open').filter({hasText:title}).first().click();
    await button('回看片段').click();
    await button('静音播放').click();
    const video=page.locator('.px-review-stage video');
    await page.waitForFunction(()=>document.querySelector('.px-review-stage video')?.currentTime>.05);
    // Use Chromium's actual speaker control, including native volume events.
    await video.hover();
    const box=await video.boundingBox();
    await page.mouse.click(box.x+box.width-120,box.y+box.height-48);
    await button('静音重播').waitFor();
    await page.waitForFunction(()=>document.querySelector('.px-review-stage video')?.ended);
    if(await video.evaluate(v=>v.muted)||await button('保留这段').isEnabled())throw Error('静音状态或验收记录异常');
    await button('静音重播').click();
    await page.locator('.px-segment-notes .primary:enabled').waitFor();
    await page.getByRole('textbox',{name:'片段反馈'}).fill('动作前后的变化看得清。');
    if(!await button('保留这段').isEnabled()||!await button('需要调整').isEnabled())throw Error('片段操作不可用');
    await button('返回整片').click();
    await page.getByRole('slider',{name:'播放位置'}).waitFor();
    report.checks.unmute=true;
    // A shot with no thumbnail can still have a playable draft.
    await page.goto(origin+'/?early=1');
    await page.locator('.px-session-video').click();
    const menu=page.locator('.px-production-popover');
    await button('回看片段，观察').waitFor();
    const copy=await menu.innerText();
    if(!copy.includes('可预览 4/4 镜')||!copy.includes('待调整')||copy.includes('等你确认')||
      await menu.locator('.px-production-shots button').count()!==4)throw Error('可预览数量与可播放镜头不一致');
    await button('全部回看（2 段）').waitFor();
    await button('预览整片').waitFor();
    await button('回看片段，观察').click();
    await button('静音播放').click();
    await video.waitFor();
    if(requested?.window!==1||requested.from!==2)throw Error('点击分镜后未打开对应片段');
    const rail=page.getByRole('navigation',{name:'片段时间线'});
    await rail.getByRole('button',{name:/^播放第 1 段/}).click();
    await video.waitFor();
    if(requested?.window!==0||requested.from!==0)throw Error('从单镜头进入后无法切换片段');
    await button('返回整片').click();
    await page.getByRole('slider',{name:'播放位置'}).waitFor();
    report.checks.reviewFromShot=true;
  }finally{await page.unroute(match);}
}

async function exerciseGesture(page,project){
  await page.goto(`${origin}/?card=${project.projectId}`);
  await page.getByRole('button',{name:/预览视频|查看成片/}).click();
  await page.waitForFunction(()=>window.lastDraw>0);
  const stage=page.frameLocator('iframe.px-live-frame');
  // Model a host that only permits play after a click inside its sandbox.
  await stage.locator('body').evaluate(()=>{
    const play=HTMLMediaElement.prototype.play;
    let allowed=false;
    document.addEventListener('click',event=>{
      if(event.isTrusted&&event.target.closest('button'))allowed=true;
    },true);
    HTMLMediaElement.prototype.play=function(){
      if(!allowed)return Promise.reject(new DOMException('Please click inside the frame','NotAllowedError'));
      return play.call(this);
    };
  });
  await page.getByRole('button',{name:'播放',exact:true}).click();
  const enable=stage.getByRole('button',{name:'点按启用声音并播放'});
  await enable.waitFor({timeout:4000});
  // The host scales the iframe. A child locator can report unscaled page
  // coordinates, so map the visible button center into the host viewport.
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('iframe.px-live-frame')).pointerEvents==='auto');
  const target=await enable.evaluate(button=>{
    const rect=button.getBoundingClientRect();
    return {x:(rect.left+rect.width/2)/innerWidth,y:(rect.top+rect.height/2)/innerHeight};
  });
  const frame=await page.locator('iframe.px-live-frame').boundingBox();
  if (!frame || !(target.x>0 && target.x<1 && target.y>0 && target.y<1))
    throw new Error('声音恢复按钮不在预览画面内');
  await page.mouse.click(frame.x+frame.width*target.x,frame.y+frame.height*target.y);
  await page.waitForFunction(()=>window.lastDraw>.45&&document.querySelector('.px-frame-clock[data-playing=true]'));
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('iframe.px-live-frame')).pointerEvents==='none');
  report.checks.blockedAudioRecovery=true;
}

// Sample a flat, unlettered area of the opening. Browser playback can clip
// highlights even when probing the file reports a valid codec and frame count.
async function backgroundSample(locator){
  const png=await locator.screenshot();
  return locator.page().evaluate(async base64=>{
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
    const image=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,Math.floor(image.width*.24),Math.floor(image.height*.22),12,12,0,0,1,1);
    image.close();
    return Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3));
  },png.toString('base64'));
}

function audibleSeconds(path){
  const pcm=execFileSync('ffmpeg',['-v','error','-xerror','-i',path,'-map','0:a:0','-ac','1','-ar','8000','-f','s16le','pipe:1']);
  let active=0;
  for(let offset=0;offset<pcm.length;offset+=1600){
    const block=pcm.subarray(offset,offset+1600);
    let sum=0;
    for(let i=0;i<block.length;i+=2)sum+=block.readInt16LE(i)**2;
    if(Math.sqrt(sum/(block.length/2))>100)active+=block.length/2;
  }
  if(active<4*8000)throw new Error('下载的样片解码后，有效声音不足 4 秒。');
  return active/8000;
}

// Exercise the same tool handoff as a conversation, without sending a paid request.
async function exerciseWorks(page){
  const open=async (kind,title,brief,extra={})=>{
    const work=await runStudioTool('pixeloop_create_creative',studio.compositions,
      {kind,title,brief,session:'acceptance',duration:8,withMusic:true,...extra});
    await page.goto(origin);
    await page.locator('.px-media-open').filter({hasText:title}).first().click();
    await page.locator('.px-project-header').waitFor();
    return work.projectId;
  };
  const back=()=>page.getByRole('button',{name:'返回作品列表'}).click();
  const button=name=>page.getByRole('button',{name,exact:true});
  const download=async name=>{
    const [file]=await Promise.all([page.waitForEvent('download',{timeout:60000}),button(name).click()]);
    return file.path();
  };
  const posterId=await open('poster','山野音乐节','周六 16:00 · 湖畔草坪\n带上野餐垫，一起听日落。',{aspectRatio:'3:4'});
  await page.locator('.px-poster-proof').evaluate(img=>img.decode());
  await capture(page,'07-poster');
  const png=page.getByRole('button',{name:'下载图片',exact:true});
  const [posterFile]=await Promise.all([page.waitForEvent('download',{timeout:60000}),png.click()]);
  const bytes=readFileSync(await posterFile.path());
  if(bytes.toString('ascii',1,4)!=='PNG'||bytes.readUInt32BE(16)!==2160||bytes.readUInt32BE(20)!==2880||
    !posterFile.suggestedFilename().includes('山野音乐节'))throw new Error('海报快捷下载的 PNG 尺寸或名称错误');
  report.checks.png=[bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  if(process.argv.includes('--export')){
    await posterFile.saveAs(join(output,'festival.png'));
    await button('更多格式').click();
    const svg=readFileSync(await download('下载 SVG'),'utf8');
    if(!svg.includes('山野音乐节')||!svg.includes('<text'))throw new Error('SVG 文字或标题缺失');
    const pdf=readFileSync(await download('下载 PDF'));
    if(!pdf.toString('ascii',0,5).startsWith('%PDF-'))throw new Error('下载的文件不是 PDF');
    await button('关闭').click();
    report.checks.otherFormats=true;
  }
  report.checks.poster=true;
  await back();
  await page.locator('.px-media-open').filter({hasText:'山野音乐节'}).first().click();
  await page.locator('.px-poster-proof').waitFor();
  await back();
  await page.goto(`${origin}/?card=${posterId}`);
  const collapsed=page.locator('.px-result');
  await collapsed.waitFor();
  await button('下载图片').waitFor();
  const original=await studio.compositions.read({projectId:posterId});
  await studio.compositions.updateCreative({projectId:posterId,revision:original.revision,
    versionId:original.versionId,title:'山野音乐节 · 周日场',brief:'周日见'});
  await button('下载图片').click();
  await page.getByText('作品已更新，请先查看最新版本。',{exact:true}).waitFor();
  await page.getByText('山野音乐节 · 周日场',{exact:true}).waitFor();
  if(process.argv.includes('--export')){
    const cardPng=readFileSync(await download('下载图片'));
    if(cardPng.toString('ascii',1,4)!=='PNG'||cardPng.readUInt32BE(16)!==2160)
      throw new Error('折叠海报卡直接下载的 PNG 无效');
    report.checks.cardPosterDownload=true;
  }
  await collapsed.click();
  await page.getByRole('heading',{name:'山野音乐节 · 周日场',exact:true}).waitFor({timeout:5000});
  const posterText=()=>page.locator('.px-poster-proof').evaluate(img=>fetch(img.src).then(r=>r.text()));
  if(!(await posterText()).includes('周日见'))throw new Error('已收起的卡片仍显示改稿前的图片');
  await button('在作品库打开').click();
  await button('查看上一版').click();
  if(!(await posterText()).includes('湖畔草坪')||await button('下载图片').count())throw new Error('历史海报内容或下载状态不正确');
  await button('返回当前作品').click();
  if(!(await posterText()).includes('周日见'))throw new Error('未返回已修改的海报');
  report.checks.cardRevalidated=true;
  const musicId=await open('music','日落时的琴声','日落时的琴声，轻快的鼓点');
  const audio=page.getByLabel('配乐试听');
  await audio.evaluate(async el=>{await el.play();});
  await page.waitForFunction(()=>document.querySelector('[aria-label="配乐试听"]').currentTime>.15);
  report.checks.music=await audio.evaluate(el=>{el.pause();return el.duration;});
  await page.locator('.px-waveform').click();
  await page.waitForFunction(()=>Math.abs(document.querySelector('audio').currentTime-4)<.25);
  await capture(page,'08-music');
  if(process.argv.includes('--export')){
    const [wav]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'下载音乐',exact:true}).click()]);
    report.checks.wavAudibleSeconds=audibleSeconds(await wav.path());
    await wav.saveAs(join(output,'sunset.wav'));
    const archive=await download('下载分轨和 MIDI');
    const midi=execFileSync('unzip',['-p',archive,'music.mid']);
    if(midi.toString('ascii',0,4)!=='MThd')throw new Error('分轨包缺少有效的 MIDI');
    report.checks.stems=true;
  }
  await back();
  if(process.argv.includes('--export')){
    await page.locator('.px-media-card').filter({hasText:'日落时的琴声'}).first().locator('.px-card-options').click();
    const [file]=await Promise.all([page.waitForEvent('download',{timeout:20000}),
      page.getByRole('button',{name:'下载音乐',exact:true}).click()]);
    if(!readFileSync(await file.path()).equals(readFileSync(join(output,'sunset.wav'))))throw new Error('列表下载与试听版本不一致');
    report.checks.libraryMusic=true;
    await page.goto(`${origin}/?card=${musicId}`);
    const cardWav=readFileSync(await download('下载音乐'));
    if(!cardWav.equals(readFileSync(join(output,'sunset.wav'))))throw new Error('折叠音乐卡直接下载与试听版本不一致');
    report.checks.cardMusicDownload=true;
  }
  const music=await studio.compositions.read({projectId:musicId});
  await studio.compositions.synthesizeMusic({projectId:musicId,versionId:music.versionId,revision:music.revision,mood:'ambient',attach:true});
  await page.goto(origin);
  await page.locator('.px-media-open').filter({hasText:'日落时的琴声'}).first().click();
  await page.locator('.px-waveform').click();
  for(const name of ['试听上一版','返回当前作品']){
    await button(name).click();
    await page.waitForFunction(()=>Math.abs((document.querySelector('audio')?.currentTime??0)-4)<.25);
    if((await button('下载音乐').count()>0)!==(name==='返回当前作品'))throw new Error('试听时下载按钮指向错误的版本');
  }
  report.checks.musicComparison=true;
  await open('film','琥珀棱镜','玻璃棱镜缓慢旋转，暖橙色的光',{visual:'turntable',withMusic:false});
  await page.waitForFunction(()=>window.lastDraw>0);
  await page.getByRole('button',{name:'查看模型'}).click();
  const model=page.frameLocator('iframe[title="交互式三维模型"]');
  const object=model.locator('canvas[data-ready="true"]');
  await object.waitFor({timeout:9500});
  const pose=()=>object.evaluate(async c=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return c.toDataURL();
  });
  // Wait for the model dialog's first resize before recording its reference image.
  await object.evaluate(async canvas=>{
    await document.fonts.ready;
    await Promise.all(canvas.ownerDocument.getAnimations().map(motion=>motion.finished));
  });
  const initial=await pose();
  await object.press('ArrowRight');
  if(initial===await pose())throw new Error('转动后模型画面没有变化');
  await model.getByRole('button',{name:'复位'}).click();
  if(initial!==await pose())throw new Error('复位后的模型视角不一致');
  const [viewer]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'下载交互页'}).click()]);
  if(!readFileSync(await viewer.path(),'utf8').includes('uInspect'))throw new Error('缺少交互模型');
  await page.evaluate(()=>window.postMessage('pixeloop:model:close','*'));
  await object.press('Escape',{timeout:3000});
  await page.getByRole('dialog',{name:'查看模型'}).waitFor({state:'hidden',timeout:3000});
  await page.getByRole('button',{name:'查看模型'}).click();
  await object.waitFor({timeout:9500});
  await page.getByRole('button',{name:'返回影片'}).click();
  await page.getByRole('dialog',{name:'查看模型'}).waitFor({state:'hidden'});
  report.checks.interactiveModel=true;
  await back();
  await page.getByLabel('筛选作品').selectOption('sculpture');
  await page.locator('.px-media-open').filter({hasText:'琥珀棱镜'}).waitFor();
  if(await page.locator('.px-media-card').count()!==1)throw new Error('3D 动画未正确归类');
  report.checks.sculpture=true;
  await page.getByRole('button',{name:'搜索作品'}).click();
  await page.getByRole('searchbox').fill('琥珀');
  await page.locator('.px-media-open').filter({hasText:'琥珀棱镜'}).click();
  await page.locator('.px-project-header').waitFor();
  await back();
  await page.locator('.px-media-open').first().waitFor();
  if(await page.getByLabel('筛选作品').inputValue()!=='sculpture'||!await page.getByRole('searchbox').isVisible()||
     await page.getByRole('searchbox').inputValue()!=='琥珀'||await page.locator('.px-media-card').count()!==1)
    throw new Error('从详情返回丢失了筛选或搜索词');
  report.checks.libraryReturn=true;
  const projectId=await open('film','山间咖啡','山间咖啡，清晨手冲，从研磨到第一滴咖啡，片尾：慢一点。');
  await page.waitForFunction(()=>window.lastDraw>0);
  await page.locator('.px-monitor').click();
  await page.getByRole('button',{name:'暂停',exact:true}).click();
  if(await page.locator('.px-dock-tabs,.px-studio-dock').count())throw new Error('点预览画面不应进入编辑');
  await page.getByRole('button',{name:'播放',exact:true}).first().click();
  await page.waitForFunction(()=>window.lastDraw>1.2);
  await page.getByRole('button',{name:'暂停',exact:true}).first().click();
  report.checks.playback=true;
  if(process.argv.includes('--export')){
    const canvas=await backgroundSample(page.locator('iframe.px-live-frame'));
    let downloads=0;
    page.on('download',()=>{downloads++;});
    let transfers=0;
    const countMovie=request=>{
      if(new URL(request.url()).searchParams.get('route')?.startsWith('/api/compositions/'+projectId+'/exports/'))transfers++;
    };
    page.on('request',countMovie);
    const exportBtn=page.getByRole('button',{name:'导出视频',exact:true});
    if(await exportBtn.getAttribute('aria-haspopup')||await page.getByText(/模型额度|本机处理/).count())
      throw new Error('本机导出不应要求确认模型用量或显示多余本机处理字样');
    const [file]=await Promise.all([page.waitForEvent('download',{timeout:240000}),
      exportBtn.click()]);
    const path=await file.path();
    const probe=JSON.parse(execFileSync('ffprobe',['-v','error','-of','json','-show_entries',
      'stream=codec_type,codec_name,width,height,channels,nb_frames,color_range,color_space',path],{encoding:'utf8'}));
    if(!probe.streams.some(v=>v.codec_name==='h264'&&v.width===1920&&Number(v.nb_frames)===240)||
        !probe.streams.some(a=>a.codec_name==='aac'&&a.channels===2))
      throw new Error(`下载的 MP4 规格异常：${JSON.stringify(probe)}`);
    report.checks.mp4=probe.streams;
    report.checks.mp4AudibleSeconds=audibleSeconds(path);
    await file.saveAs(join(output,'coffee.mp4'));
    await page.waitForFunction(()=>document.querySelector('.px-monitor video')?.readyState>=2);
    const playback=await backgroundSample(page.locator('.px-monitor video'));
    page.off('request',countMovie);
    if(transfers!==1)throw new Error('播放和保存同一个导出文件却读取了 '+transfers+' 次');
    report.checks.firstMovieTransfers=transfers;
    report.checks.paper={canvas,playback};
    await capture(page,'10-export');
    // Delay the updated list. No previous version may be mounted during this gap.
    let release,started;
    const hold=new Promise(resolve=>{release=resolve;});
    const seen=new Promise(resolve=>{started=resolve;});
    beforeLibraryRead=()=>{started();return hold;};
    const coffee=page.locator('.px-media-open').filter({hasText:'山间咖啡'}).first();
    try{
      await back();
      let timer;
      try{
        await Promise.race([seen,new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(new Error('作品库没有重新读取版本')),5000);
        })]);
      }finally{clearTimeout(timer);}
      if(await coffee.count())throw new Error('收到最新列表前展示了旧版作品');
    }finally{
      beforeLibraryRead=undefined;
      release();
    }
    await coffee.getByText(/可下载/).waitFor();
    const coverImage=coffee.locator('img').first();
    await coverImage.scrollIntoViewIfNeeded();
    await coverImage.evaluate(img=>img.decode());
    report.checks.freshLibrary=true;
    report.checks.exportCover=true;
    await page.locator('.px-media-open').filter({hasText:'山间咖啡'}).first().click();
    const action=name=>page.getByRole('button',{name,exact:true});
    if(downloads!==1)throw new Error('一次保存应只下载一份视频');
    report.checks.oneClickSave=downloads;
    const writes=[];
    page.on('request',r=>{if(r.method()==='POST')writes.push(new URL(r.url()).searchParams.get('route'));});
    const direct=async()=>{
      const [again]=await Promise.all([page.waitForEvent('download'),action('下载视频').click()]);
      if(!readFileSync(await again.path()).equals(readFileSync(path)))throw new Error('已完成的视频被重新生成');
    };
    await direct();
    await page.waitForFunction(()=>document.querySelector('.px-monitor video')?.readyState>=2);
    await action('时间线').click();
    await page.locator('.px-filmstrip').click();
    await page.waitForFunction(()=>Math.abs(document.querySelector('.px-monitor video').currentTime-4)<.3);
    report.checks.movieStill=await still(page,path);
    await back();
    const card=text=>page.locator('.px-media-card').filter({hasText:text}).first();
    const menu=text=>card(text).locator('.px-card-options').click();
    await menu('山间咖啡');
    await direct();
    if(writes.length)throw new Error('下载现有成片或保存画面意外提交了任务 '+writes);
    report.checks.directDownload=true;
    await page.keyboard.press('Escape');
    await menu('山间咖啡');
    await action('复制').click();
    const heading=page.locator('.px-project-header h1');
    const copy=await heading.innerText();
    if(copy==='山间咖啡')throw new Error('未打开独立副本');
    await back();
    await menu(copy);
    await action('改名').click();
    await page.getByLabel('新的作品名称').fill('临时副本');
    await action('保存').click();
    for(const choice of ['取消','确认删除']){
      await menu('临时副本');
      await action('删除').click();
      await action(choice).click();
    }
    await card('临时副本').waitFor({state:'detached'});
    await coffee.waitFor();
    report.checks.manage=true;
    // Simulate a new version authored from the conversation.
    await page.goto(`${origin}/?card=${projectId}`);
    await action('下载视频').waitFor();
    const beforeEdit=downloads;
    const state=await studio.compositions.state(projectId);
    const raw=JSON.parse(readFileSync(join(studio.compositions.version(projectId,state.versionId),'composition.json'),'utf8'));
    await studio.compositions.editScene({projectId,versionId:state.versionId,revision:state.revision,
      sceneId:raw.scenes[0].id,patch:{title:'清晨的山谷'}});
    await action('下载视频').click();
    await page.getByText('作品已更新，请先查看最新版本。',{exact:true}).waitFor();
    await action('下载视频').waitFor({state:'detached'});
    if(downloads!==beforeEdit)throw new Error('聊天卡下载了旧成片');
    report.checks.staleDownloadPrevented=true;
    await page.goto(origin);
    await menu('山间咖啡');
    if(await action('下载视频').count()||await coffee.getByText('可下载').count())
      throw new Error('新版本误用了旧成片');
    await action('历史版本').click();
    await action('恢复此版').first().click();
    await heading.waitFor();
    report.checks.history=true;
    if(canvas.some((channel,i)=>Math.abs(channel-playback[i])>7))
      throw new Error(`浅色背景与成片播放颜色偏差过大：${canvas} → ${playback}`);
  }
}

// Exercise both parts of the download request without creating a model session.
async function exercisePreparation(page,project) {
  const path='/api/compositions/'+project.projectId;
  const source={...project,illustrated:true,mode:'verified',direction:null,export:null,deliveries:[],evidence:null,
    shotPlan:{id:'one',goals:[{}],authored:['start'],review:{verdict:'proceed'}}};
  const sample={id:'local-preview',versionId:project.versionId,previewOnly:true};
  const requested=[];
  let view,fail=false,downloads=0,holdDownload,replaced=false,slowRender;
  const match=url=>[path,path+'/continue-review',path+'/render',path+'/exports/'+sample.id].includes(url.searchParams.get('route'));
  const reply=async route=>{
    const request=route.request();
    const action=new URL(request.url()).searchParams.get('route').slice(path.length);
    if(!action)return route.fulfill({json:view});
    if(action==='/exports/'+sample.id){
      downloads++;
      if(holdDownload)await holdDownload();
      return route.fulfill({contentType:'video/mp4',body:Buffer.from('isolated-preview')});
    }
    requested.push({action,...request.postDataJSON()});
    if(action!=='/render')return route.fulfill({status:409,json:{error:'不应启动审片'}});
    if(slowRender){
      await slowRender;
      return route.fulfill({json:{...sample,current:true,state:'completed'}});
    }
    await new Promise(resolve=>setTimeout(resolve,250));
    if(fail)return route.fulfill({json:{state:'failed',error:'视频暂时无法写入'}});
    if(replaced){
      view={...view,previewFile:sample,export:{...sample,current:true,state:'completed',started:2}};
      return route.fulfill({json:{...sample,id:'earlier-job',current:true,state:'running',started:1}});
    }
    view={...view,previewFile:sample,export:{...sample,current:true,state:'completed'}};
    return route.fulfill({json:view.export});
  };
  await page.route(match,reply);
  try{
    const prepare=page.getByRole('button',{name:'导出视频',exact:true});
    const download=page.getByRole('button',{name:'下载预览版',exact:true});
    const open=async()=>{
      await page.goto(origin);
      await page.locator('.px-media-open').filter({hasText:title}).first().click();
    };
    const qualityReview={policy:2,shotPlanId:'one',evidenceRun:'film',verdict:'ready_for_playback'};
    let count=0;
    for(const evidence of [
      null,
      {verify:{verdict:'pass',evidenceRun:'film'}},
      {qualityReview,verify:{verdict:'pass',evidenceRun:'film'},artReview:{verdict:'revise'}},
      {qualityReview,verify:{verdict:'fail',evidenceRun:'film'}},
      {qualityReview,verify:{verdict:'needs_evidence',problem:'quota'}},
      {qualityReview:{...qualityReview,verdict:'revise'}},
      {qualityReview:{...qualityReview,verdict:'needs_playback',windows:[{at:.5,from:0,to:1,observation:'看清了标题吗？'}]}}
    ]){
      view={...source,evidence};
      await open();
      await prepare.waitFor();
      if(await prepare.getAttribute('aria-haspopup')||await page.getByText(/模型额度|本机处理/).count())
        throw new Error('本机导出不应出现模型确认或多余本机处理字样');
      if(!count){
        fail=true;
        await prepare.click();
        await page.getByText('视频暂时无法写入',{exact:true}).waitFor();
        fail=false;
      }
      const pending=page.waitForEvent('download');
      await prepare.click();
      await page.getByRole('progressbar',{name:'视频导出进度'}).waitFor();
      const file=await pending;
      if(!file.suggestedFilename().endsWith('-预览版.mp4'))throw new Error('缺少预览版标识');
      await open();
      const [again]=await Promise.all([page.waitForEvent('download'),download.click()]);
      if(again.suggestedFilename()!==file.suggestedFilename())throw new Error('下载的版本不一致');
      count++;
      if(downloads!==count*2||requested.length!==count+1||
         requested.some(r=>r.action!=='/render'||!r.allowPreview||r.versionId!==project.versionId||r.revision!==project.revision))
        throw new Error('预览版导出或重复下载发起了多余请求 '+JSON.stringify(requested));
    }
    report.checks.preparationOutcomes=count;
    report.checks.previewDownloads=downloads;
    // The render can finish in the background. Leaving before the transfer
    // ends must not start a download against a different work or version.
    view={...source};
    await open();
    let started,release;
    const seen=new Promise(resolve=>{started=resolve;});
    const wait=new Promise(resolve=>{release=resolve;});
    holdDownload=()=>{started();return wait;};
    const unexpected=[];
    const watch=file=>unexpected.push(file.suggestedFilename());
    page.on('download',watch);
    try{
      await prepare.click();
      let timer;
      try{
        await Promise.race([seen,new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(new Error('未开始读取导出文件')),8000);
        })]);
      }finally{clearTimeout(timer);}
      await page.getByRole('button',{name:'返回作品列表'}).click();
      await page.locator('.px-project-header').waitFor({state:'detached'});
      release();
      holdDownload=null;
      await page.locator('.px-media-open').filter({hasText:title}).first().click();
      await download.waitFor();
      if(unexpected.length)throw new Error('离开作品后仍自动下载 '+unexpected);
    }finally{release();page.off('download',watch);}
    const before=requested.length;
    await Promise.all([page.waitForEvent('download'),download.click()]);
    if(before!==requested.length)throw new Error('返回作品后重复导出');
    report.checks.cancelledDownload=true;
    view={...source};
    replaced=true;
    await open();
    const reads=downloads;
    await prepare.evaluate(button=>{button.click();button.click();});
    await download.waitFor({timeout:8000});
    if(requested.length!==before+1||downloads!==reads)
      throw new Error('快速点击重复导出，或自动下载了另一窗口选中的文件');
    report.checks.supersededExport=true;
    replaced=false;
    view={...source};
    await open();
    const next=await studio.compositions.updateRequirements({...project,feedback:'片尾标题居中'});
    let finishRender;
    slowRender=new Promise(resolve=>{finishRender=resolve;});
    try{
      await prepare.click();
      await page.getByRole('progressbar',{name:'视频导出进度'}).waitFor();
      view={...source,...next,title:'新版作品'};
      await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      await page.locator('.px-project-header h1').filter({hasText:'新版作品'}).waitFor({timeout:8000});
    }finally{finishRender();}
    await prepare.waitFor();
    if(downloads!==reads)throw new Error('切换版本后仍请求了旧版文件');
    report.checks.switchedVersion=true;
  }finally{await page.unroute(match,reply);}
}

process.env.PYTHONDONTWRITEBYTECODE = '1';
await mkdir(output, { recursive: true });
const dataRoot = await mkdtemp(join(tmpdir(), 'pixeloop-desktop-acceptance-'));
let browser, studio, page, interrupted;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    interrupted = new Error(signal);
    void browser?.close();
  });
}
try {
  studio = await startStandaloneStudio({ dataRoot, port: 0 });
  const gateway = desktopFetch({ ready: Promise.resolve(studio.url), token: studio.token });
  const onlyVoice=process.argv.includes('--recordings');
  const project = onlyVoice?null:await seed(gateway);
  if (interrupted) throw interrupted;
  browser = await chromium.launch({ executablePath: process.env.PIXELOOP_CHROMIUM,
    handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
  if (interrupted) throw interrupted;
  report.chromium = browser.version();
  page = await browser.newPage({ viewport: { width: 1440, height: 960 }, colorScheme:'dark',locale: 'zh-CN', serviceWorkers: 'block' });
  page.setDefaultTimeout(18000);
  page.on('pageerror', error => report.errors.push(error.message));
  let step;
  page.on('console', msg => {
    if (msg.type() === 'error') report.errors.push(`${step}: ${msg.text()} (${msg.location().url})`);
  });
  await page.route('**/*', async route => {
    try { await routeHost(route, gateway); }
    catch (error) {
      report.errors.push(error.message);
      await route.abort().catch(() => {});
    }
  });
  for (const exercise of onlyVoice?[exerciseRecordings]:process.argv.includes('--shots')?[exerciseShotEdits,exerciseComments]:process.argv.includes('--segments')?[exerciseSegments,exerciseSound]:[exerciseOnboarding,exerciseRecordings,exerciseDesktop, exerciseCard, exerciseShotEdits, exerciseComments, exerciseBatchDraft, exerciseSegments, exerciseSound, exerciseGesture, exerciseWorks, exercisePreparation, exerciseShotNames]) {
    if (interrupted) throw interrupted;
    step=exercise.name;
    try { await exercise(page, project); }
    catch (error) {
      report.errors.push(error.stack);
      await capture(page, `failure-${exercise.name}`).catch(() => {});
    }
  }
} catch (error) {
  report.errors.push(error.stack);
} finally {
  for (const cleanup of [
    // All UI assertions have finished. Background media requests can be abandoned by the browser
    // on unmount. Waiting on their route handlers before closing the page can deadlock shutdown.
    () => page && !page.isClosed() && page.unrouteAll({behavior:'ignoreErrors'}),
    () => page && !page.isClosed() && page.close(),
    () => browser?.close(),
    () => studio?.close(),
    () => rm(dataRoot, { recursive: true, force: true }),
  ]) {
    try { await cleanup(); }
    catch (error) { report.errors.push(`Cleanup: ${error.message}`); }
  }
}
report.errors = [...new Set(report.errors)];
const json = JSON.stringify(report, null, 2);
await writeFile(join(output, 'report.json'), json + '\n');
console.log(json);
if (report.errors.length) process.exitCode = 1;
