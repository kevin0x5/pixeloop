import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { availableChromium, closeCompositionBrowsers, readTimeline, withCompositionPage } from '../runtime/composition-render.mjs';
import { makeExplainerPlayer, makeMicrosite } from '../runtime/composition-microsite.mjs';
import { reviewTimeline } from '../runtime/composition-review-timeline.mjs';
import { makeStoryboardWall } from '../runtime/composition-storyboard.mjs';
import { createMeshBuilder } from '../runtime/mesh-builder.mjs';

const chromium = availableChromium();
const chromeReady = spawnSync(chromium, ['--version'], { stdio: 'ignore' }).status === 0;
const ffmpeg = process.env.PIXELOOP_FFMPEG ?? 'ffmpeg';
const ffmpegReady = spawnSync(ffmpeg, ['-version'], { stdio: 'ignore' }).status === 0;
const exec = promisify(execFile);
const film = { width: 480, height: 270, fps: 24, duration: 121 / 24 };
const svg = (width, color) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="12"><rect width="100%" height="100%" fill="${color}"/></svg>`;
test.after(closeCompositionBrowsers);

async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-offline-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function projectFile(root, key, text) {
  const parts = key.split('/');
  await mkdir(join(root, ...parts.slice(0, -1)), { recursive: true });
  await writeFile(join(root, ...parts), text);
}

async function until(check, timeout = 8_000) {
  const deadline = Date.now() + timeout;
  do {
    const result = await check();
    if (result) return result;
    await delay(25);
  } while (Date.now() < deadline);
  return null;
}

async function openFile(root, path, inspect) {
  // Use the application's own Chromium launcher. Leave the project HTTP
  // origin behind and open only the shared file, with network URLs blocked.
  const probe = join(root, 'browser-probe');
  await projectFile(probe, 'index.html', '<!doctype html><script>window.pixeloopFrame=()=>{}</script>');
  return withCompositionPage({
    root: probe, film: { ...film, facts: {} }, chromium, signal: AbortSignal.timeout(25_000),
  }, async ({ call, evaluate }) => {
    await call('Fetch.disable');
    await call('Network.enable');
    await call('Network.setBlockedURLs', { urls: ['http://*', 'https://*'] });
    const url = pathToFileURL(path).href;
    const navigation = await call('Page.navigate', { url });
    assert.equal(navigation.errorText, undefined);
    assert.ok(await until(() => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`)));
    await inspect({ call, evaluate });
  });
}

async function drawn(evaluate, id, index) {
  const done = await until(() => evaluate(`document.getElementById('${id}').dataset.frame === '${index}'`));
  assert.ok(done, `frame ${index} was not drawn: ${await evaluate("document.getElementById('px-offline-error').textContent")}`);
}

test('raw review groups partition the integer frame clock without inventing cuts', () => {
  const { fps, frames, structured, scenes } = reviewTimeline(film, 8);
  assert.equal(fps, 24);
  assert.equal(frames, 121);
  assert.equal(structured, false);
  assert.deepEqual(scenes.map(({ startFrame, endFrame, frames, transition }) => [startFrame, endFrame, frames, transition]), [
    [0, 61, 61, null], [61, 121, 60, null],
  ]);
  assert.equal(reviewTimeline({ fps: 1, duration: 1 }, 8).scenes.length, 1);
});

test('offline packaging reports missing, external, unsupported, oversized and cancelled inputs', async t => {
  const root = await scratch(t);
  const html = source => projectFile(root, 'index.html', `<!doctype html><body>${source}<script>window.pixeloopFrame=()=>{}</script>`);
  const reject = async (source, message) => {
    await html(source);
    await assert.rejects(makeMicrosite(root, film), message);
  };
  await reject('<img src="missing.png">', /missing\.png.*missing file/);
  await reject('<link rel="stylesheet" href="https://example.invalid/visual.css">', /external or non-portable resource/);
  await reject('<video src="source.unknown">', /unsupported resource type/);
  await reject('<script type="module">import "./motion.js";</script>', /imports are not supported/);
  await projectFile(root, 'visual.css', '@import "visual.css";');
  await reject('<link rel="stylesheet" href="visual.css">', /circular dependency/);
  await projectFile(root, 'original.svg', svg(14, 'green'));
  await symlink('original.svg', join(root, 'image.svg'));
  await reject('<img src="image.svg">', /no symlinks/);
  await projectFile(root, 'oversized.webm', '');
  await truncate(join(root, 'oversized.webm'), 32 * 1024 ** 2 + 1);
  await reject('<video src="oversized.webm">', /32 MiB file limit/);

  const controller = new AbortController();
  const reason = new Error('share cancelled');
  controller.abort(reason);
  await assert.rejects(makeExplainerPlayer(root, film, 'Course', { signal: controller.signal }), error => error === reason);
});

test('plain HTML players run from file with CSS, fonts, scripts, templates and exact frame seeks', { skip: !chromeReady }, async t => {
  const workspace = await scratch(t);
  const root = join(workspace, 'source');
  await projectFile(root, 'index.html', `<!doctype html><html><!-- <head><img src="unused.png"> --><head>
      <link rel="stylesheet" href="css/main.css"><script defer src="scripts/frame.js"></script>
    </head><body><main id="stage">
      <img id="photo" src="assets/photo%20one.svg" style="border-image-source:url('/assets/second.svg')">
      <picture><source srcset="/assets/second.svg 1x, /assets/double.svg 2x"><img id="picture" alt=""></picture>
      <template id="markup"><img id="from-template" src="assets/second.svg"></template>
      <div id="clock"></div><div id="fragment"></div>
    </main></body></html>`);
  await projectFile(root, 'assets/photo one.svg', svg(15, 'red'));
  await projectFile(root, 'assets/second.svg', svg(18, 'blue'));
  await projectFile(root, 'assets/double.svg', svg(36, 'blue'));
  const font = [
    '/System/Library/Fonts/Supplemental/Arial.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf',
  ].find(existsSync);
  if (font) await copyFile(font, join(root, 'assets', 'fixture.ttf'));
  await projectFile(root, 'css/main.css', `@import "./nested/stage.css" screen;
    ${font ? '@font-face{font-family:Fixture;src:url("../assets/fixture.ttf")} #clock{font-family:Fixture,sans-serif}' : ''}`);
  await projectFile(root, 'css/nested/stage.css', `
    body > main {
      color:rgb(5, 120, 25); background-image:url('../../assets/photo%20one.svg');
      --responsive-image:image-set('../../assets/second.svg' 1x, url('../../assets/double.svg') 2x);
    }
  `);
  await projectFile(root, 'templates/panel.html', '<p id="template-text">Local fragment</p><img id="from-fragment" src="assets/second.svg">');
  await projectFile(root, 'scripts/frame.js', `
    const fragment = fetch("templates/panel.html").then(response => response.text());
    window.draws = [];
    window.active = 0;
    window.peak = 0;
    window.pixeloopFrame = async time => {
      const frame = Math.round(time * 24);
      window.draws.push(frame);
      window.peak = Math.max(window.peak, ++window.active);
      if (frame === 10) await new Promise(resolve => setTimeout(resolve, 150));
      const slot = document.getElementById('fragment');
      if (!slot.firstChild) {
        slot.innerHTML = await fragment;
        slot.append(document.getElementById('markup').content.cloneNode(true));
        const scripted = new Image();
        scripted.id = 'from-script';
        scripted.src = 'assets/double.svg';
        slot.append(scripted);
        await Promise.all([...slot.querySelectorAll('img')].map(img => img.decode()));
      }
      document.getElementById('clock').dataset.time = time;
      document.getElementById('clock').textContent = 'frame ' + frame;
      --window.active;
    };
  `);

  const site = join(workspace, 'microsite.html'), course = join(workspace, 'course.html');
  await writeFile(site, (await makeMicrosite(root, film, 'Microsite')).content);
  await writeFile(course, (await makeExplainerPlayer(root, film, 'Course')).content);
  await rm(root, { recursive: true });

  await openFile(workspace, site, async ({ evaluate }) => {
    await drawn(evaluate, 'px-ms-viewport', 0);
    assert.deepEqual(await evaluate(`(()=>{
      const {contentDocument:d,contentWindow:w}=document.getElementById('px-ms-viewport');
      const style=w.getComputedStyle(d.getElementById('stage'));
      return {viewport:[w.innerWidth,w.innerHeight],color:style.color,cssImage:style.backgroundImage.startsWith('url("data:image/'),
        fragment:d.getElementById('template-text').textContent,
        images:['photo','picture','from-fragment','from-template','from-script'].map(id=>d.getElementById(id).naturalWidth),
        cssCandidates:(style.getPropertyValue('--responsive-image').match(/data:image/g)??[]).length,
        font:[...d.fonts].find(face=>face.family==='Fixture')?.status ?? null,
        error:document.getElementById('px-offline-error').hidden};
    })()`), {
      viewport: [480, 270], color: 'rgb(5, 120, 25)', cssImage: true, fragment: 'Local fragment',
      images: [15, 18, 18, 18, 36], cssCandidates: 2, font: font ? 'loaded' : null, error: true,
    });
    await evaluate("document.querySelectorAll('#px-ms-nav button')[1].click()");
    await drawn(evaluate, 'px-ms-viewport', 61);
    assert.equal(await evaluate("document.querySelector('#px-ms-nav button[aria-current=true]').title"), 'Chapter 2');
    await evaluate('scrollTo(0, document.documentElement.scrollHeight)');
    await drawn(evaluate, 'px-ms-viewport', 120);
    assert.equal(await evaluate("Number(document.querySelector('iframe').contentDocument.getElementById('clock').dataset.time)"), 120 / 24);
  });

  await openFile(workspace, course, async ({ evaluate }) => {
    await drawn(evaluate, 'px-ex-vp', 0);
    await evaluate(`(async()=>{
      const scrub=document.getElementById('px-ex-scrub'), w=document.querySelector('iframe').contentWindow;
      const seek=f=>{scrub.value=f;scrub.dispatchEvent(new Event('input'))};
      seek(10);
      while(!w.draws.includes(10)) await new Promise(requestAnimationFrame);
      seek(43);seek(77);
    })()`);
    await drawn(evaluate, 'px-ex-vp', 77);
    assert.deepEqual(await evaluate(`(()=>{
      const w=document.querySelector('iframe').contentWindow;
      return {draws:w.draws.slice(-2),peak:w.peak,time:Number(w.document.getElementById('clock').dataset.time)};
    })()`), { draws: [10, 77], peak: 1, time: 77 / 24 });
    await evaluate(`(()=>{
      const scrub=document.getElementById('px-ex-scrub');scrub.value=118;scrub.dispatchEvent(new Event('input'));
      document.getElementById('px-ex-speed').click();document.getElementById('px-ex-play').click();
    })()`);
    await drawn(evaluate, 'px-ex-vp', 120);
    assert.ok(await until(() => evaluate("document.getElementById('px-ex-play').textContent.includes('重播')")));
    assert.equal(await evaluate("Number(document.getElementById('px-ex-scrub').value)"), 120);
  });
});

test('unsupported computed assets surface a playback error in the shared file', { skip: !chromeReady }, async t => {
  const workspace = await scratch(t);
  const root = join(workspace, 'source');
  await projectFile(root, 'assets/diagram.svg', svg(14, 'green'));
  await projectFile(root, 'index.html', `<!doctype html><body><script>
    const diagram = ['assets', 'diagram.svg'].join('/');
    window.pixeloopFrame = () => {
      const img = new Image();
      img.src = diagram;
      document.body.append(img);
    };
  </script></body>`);
  const path = join(workspace, 'computed.html');
  await writeFile(path, (await makeMicrosite(root, film)).content);
  await rm(root, { recursive: true });
  await openFile(workspace, path, async ({ evaluate }) => {
    const issue = await until(() => evaluate("document.getElementById('px-offline-error').textContent"));
    assert.match(issue ?? '', /素材未离线嵌入|素材加载失败/);
  });
});

test('generated scenes embed images and GLB and seek presenter video at chapter and tail frames', {
  skip: !chromeReady || !ffmpegReady,
}, async t => {
  const workspace = await scratch(t);
  const root = join(workspace, 'source');
  await projectFile(root, 'assets/card.svg', svg(16, 'green'));
  await projectFile(root, 'assets/model.glb', createMeshBuilder().box({ color: '#fc2108', metallic: 0.1 }).toGlb());
  const clip = join(root, 'assets', 'presenter.webm');
  await exec(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x90:rate=24',
    '-t', '3', '-c:v', 'libvpx-vp9', '-threads', '1', '-crf', '38', '-b:v', '0', clip,
  ]);
  await projectFile(root, 'composition.json', JSON.stringify({
    ...film, duration: 78 / 24, scenes: [
      { id: 'card', title: 'Card', layout: 'title', frames: 25, asset: 'assets/card.svg', transition: 'cut' },
      { id: 'speaker', title: 'Speaker', layout: 'presenter', frames: 26, asset: 'assets/presenter.webm', transition: 'cut' },
      { id: 'model', title: 'Model', layout: 'model3d', frames: 27, asset: 'assets/model.glb', transition: 'wipe' },
    ],
  }));
  const timeline = await readTimeline(root);
  assert.deepEqual(reviewTimeline(timeline, 8).scenes.map(scene => scene.transition), [null, 'cut', 'wipe']);
  const path = join(workspace, 'structured.html');
  await writeFile(path, (await makeExplainerPlayer(root, timeline)).content);
  const timed = join(workspace, 'cue-bound.html');
  await projectFile(root, 'index.html', `<!doctype html><body>
    <video data-pixeloop-cue="intro" data-start=".25" data-offset=".5" data-duration="1">
      <source src="assets/presenter.webm" type="video/webm">
    </video><script>window.pixeloopFrame=()=>{}</script></body>`);
  await writeFile(timed, (await makeExplainerPlayer(root, { ...film, avCues: { intro: { time: .25 } } })).content);
  await rm(root, { recursive: true });
  await openFile(workspace, path, async ({ evaluate }) => {
    await drawn(evaluate, 'px-ex-vp', 0);
    assert.equal(await evaluate("document.querySelector('iframe').contentDocument.querySelector('img').naturalWidth"), 16);
    await evaluate("document.querySelectorAll('#px-ex-steps button')[1].click()");
    await drawn(evaluate, 'px-ex-vp', 25);
    assert.deepEqual(await evaluate(`(()=>{
      const v=document.querySelector('iframe').contentDocument.querySelector('video');
      return {embedded:v.src.startsWith('data:video/webm;'),width:v.videoWidth,paused:v.paused,hidden:v.hidden};
    })()`), { embedded: true, width: 160, paused: true, hidden: false });
    await evaluate(`(()=>{const s=document.getElementById('px-ex-scrub');s.value=32;s.dispatchEvent(new Event('input'));})()`);
    await drawn(evaluate, 'px-ex-vp', 32);
    assert.ok(Math.abs(await evaluate("document.querySelector('iframe').contentDocument.querySelector('video').currentTime") - 7 / 24) < .002);
    await evaluate("document.querySelectorAll('#px-ex-steps button')[2].click()");
    await drawn(evaluate, 'px-ex-vp', 51);
    assert.equal(await evaluate("document.querySelector('iframe').contentDocument.querySelector('video').hidden"), false, 'keep outgoing video during wipe');
    await evaluate(`(()=>{const s=document.getElementById('px-ex-scrub');s.value=65;s.dispatchEvent(new Event('input'));})()`);
    await drawn(evaluate, 'px-ex-vp', 65);
    assert.equal(await evaluate("document.querySelector('iframe').contentDocument.querySelector('video').hidden"), true);
    assert.equal(await evaluate(`(()=>{
      const d=document.querySelector('iframe').contentDocument;
      const canvas=d.querySelector('canvas'), gl=canvas.getContext('webgl2');
      const bytes=new Uint8Array(canvas.width*canvas.height*4);
      gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
      for(let i=0;i<bytes.length;i+=4) if(bytes[i]>120&&bytes[i]>2*bytes[i+2])return true;
      return false;
    })()`), true, 'the red embedded model, not the built-in blue fallback, was rendered');
  });
  await openFile(workspace, timed, async ({ evaluate }) => {
    await drawn(evaluate, 'px-ex-vp', 0);
    assert.equal(await evaluate("document.querySelector('iframe').contentDocument.querySelector('video').hidden"), true);
    await evaluate(`(()=>{const s=document.getElementById('px-ex-scrub');s.value=15;s.dispatchEvent(new Event('input'));})()`);
    await drawn(evaluate, 'px-ex-vp', 15);
    assert.ok(Math.abs(await evaluate("document.querySelector('iframe').contentDocument.querySelector('video').currentTime") - .625) < .002);
  });
});

test('storyboard distinguishes absent evidence from a cancelled request', async t => {
  const root = await scratch(t);
  const empty = await makeStoryboardWall({ root, film, chromium });
  assert.deepEqual(empty.summary, { shotCount: 2, avgScore: null, varietyScore: null, measuredCount: 0, thumbnailCount: 0 });
  assert.equal((empty.content.match(/data-thumbnail-status="failed"/g) ?? []).length, 2);
  assert.equal((empty.content.match(/data-audit-status="failed"/g) ?? []).length, 2);
  assert.doesNotMatch(empty.content, /data:image\/jpeg|data-status="approved"|体检通过/);

  const reason = new DOMException('review cancelled', 'AbortError');
  await assert.rejects(makeStoryboardWall({ root, film, chromium, signal: AbortSignal.abort(reason) }), error => error === reason);
  if (!chromeReady) return;
  await projectFile(root, 'composition.json', JSON.stringify(film));
  await projectFile(root, 'index.html', '<!doctype html><script>window.pixeloopFrame=()=>new Promise(()=>{})</script>');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(reason), 300);
  try {
    await assert.rejects(makeStoryboardWall({ root, film, chromium, signal: controller.signal }), error => error === reason);
  } finally { clearTimeout(timer); }
});

test('storyboard averages measured shots and can download/edit decisions locally', { skip: !chromeReady }, async t => {
  const workspace = await scratch(t);
  const root = join(workspace, 'source');
  await projectFile(root, 'composition.json', JSON.stringify(film));
  await projectFile(root, 'index.html', `<!doctype html><html><head><style>
    body{margin:0;background:#111827;color:white}main{margin:48px;padding:20px;background:#233749}
    </style></head><body><main><h1>Review the real frame</h1></main>
    <script>window.pixeloopFrame=time=>{if(time>=61/24)throw new Error('No frame for this shot');}</script></body></html>`);
  const board = await makeStoryboardWall({ root, film: await readTimeline(root), chromium });
  assert.equal(board.summary.measuredCount, 1);
  assert.equal(board.summary.thumbnailCount, 1);
  assert.ok(Number.isFinite(board.summary.avgScore));
  assert.match(board.content, /data:image\/jpeg;base64,\/9j\//);
  assert.match(board.content, /导出审片结论 JSON/);
  const path = join(workspace, 'storyboard.html');
  await writeFile(path, board.content);
  await rm(root, { recursive: true });
  await openFile(workspace, path, async ({ call, evaluate }) => {
    const cards = await evaluate(`[...document.querySelectorAll('.sb-card')].map(c=>({
      status:c.dataset.status,audit:c.dataset.auditStatus,thumbnail:c.dataset.thumbnailStatus,
      from:Number(c.dataset.startFrame),to:Number(c.dataset.endFrame),sample:Number(c.dataset.sampleFrame),
      pressed:c.querySelector('[aria-pressed=true]')!==null,score:c.querySelector('.sb-score').textContent,
    }))`);
    assert.deepEqual(cards.map(({ score, ...card }) => card), [
      { status: 'unreviewed', audit: 'ready', thumbnail: 'ready', from: 0, to: 61, sample: 33, pressed: false },
      { status: 'unreviewed', audit: 'failed', thumbnail: 'failed', from: 61, to: 121, sample: 93, pressed: false },
    ]);
    assert.equal(board.summary.avgScore, parseInt(cards[0].score, 10));
    assert.equal(cards[1].score, '未测量');
    const downloads = join(workspace, 'downloads');
    await mkdir(downloads);
    await call('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    await evaluate("document.querySelector('#card-0 [data-act=revise]').click();document.getElementById('copy-review').click()");
    const decisions = [{ shotId: 'shot-1', status: 'revise' }, { shotId: 'shot-2', status: 'unreviewed' }];
    assert.deepEqual(await evaluate("JSON.parse(document.getElementById('sb-export-json').value)"), decisions);
    assert.equal(await evaluate("document.getElementById('sb-export-panel').hidden"), false);
    const downloaded = await until(() => readFile(join(downloads, 'pixeloop-review.json'), 'utf8').catch(() => null));
    assert.ok(downloaded, 'opened via file://, the review JSON must be downloadable');
    assert.deepEqual(JSON.parse(downloaded), decisions);
  });
});
