import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { availableChromium, buildPreviewDocument, closeCompositionBrowsers, readTimeline, withCompositionPage } from '../runtime/composition-render.mjs';
import { readScenes, sceneImpact, scenePage, timeNewScenes } from '../runtime/composition-scenes.mjs';
import { visualSceneFields } from '../runtime/composition-scene-schema.mjs';
import { directFilm } from '../runtime/film-director.mjs';
import { instantiateShotRecipe, shotRecipes } from '../runtime/shot-recipes.mjs';
import { synthMoods } from '../runtime/synth-engine.mjs';

test('新镜按画面节奏入场，不重排原有镜头，字幕停留段不参与推近',async()=>{
  const original={id:'intro',title:'天光',layout:'title',frames:120,motion:'push',holdFrames:15};
  const [timed]=timeNewScenes([original],30);
  assert.ok(!original.cadence&&timed.cadence.peak<timed.cadence.end&&timed.cadence.end<1);
  assert.deepEqual(timeNewScenes([original],30,[original]),[original]);
  assert.deepEqual(timeNewScenes([{...original,title:'暮光'}],30,[timed])[0].cadence,timed.cadence);
  assert.deepEqual(timeNewScenes([timed],30),[timed]);
  const compile=scene=>readScenes('.',{duration:4,scenes:[scene]},30);
  const ready=await compile(timed);
  assert.deepEqual(ready.scenes[0].cadence,timed.cadence);
  assert.deepEqual(sceneImpact(await compile(original),ready),[[0,120]]);
  for(const cadence of [null,{start:.5,peak:.3,end:1},{start:0,peak:.5,end:2},
      {start:0,peak:.2,end:.3,direction:'left'}]){
    await assert.rejects(compile({...timed,cadence}),/推近/);
  }
});

test('快剪对齐邻近音乐拍点，不改总帧数和连续动作',()=>{
  const args={title:'展览',brief:'快节奏，色彩，灯光，材质，声音，空间',duration:17.37,fps:30};
  const {plan,scenes}=directFilm(args);
  const silent=directFilm({...args,withMusic:false}).plan;
  const halfBeat=30*args.fps/plan.bpm;
  assert.equal(plan.totalFrames,Math.round(args.duration*args.fps));
  assert.equal(plan.shots.at(-1).endFrame,plan.totalFrames);
  for(const [i,shot] of plan.shots.entries()){
    const shift=Math.abs(shot.endFrame-silent.shots[i].endFrame);
    assert.ok(shift<=Math.round(.11*args.fps));
    if(shift)assert.equal(shot.endFrame,Math.round(Math.round(shot.endFrame/halfBeat)*halfBeat));
    assert.ok(scenes[i].frames>=args.fps);
  }
});
import { instantiateBlock } from '../runtime/composition-blocks.mjs';
import { instantiateIndustryPack } from '../runtime/industry-packs.mjs';
import { promptGallery } from '../runtime/prompt-gallery.mjs';

const temp = async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-direction-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
};
const adjustments = {
  title: { x: 10, y: -5, color: '#ABCDEF', scale: 1.2 },
  lines: { x: -3.5, y: 8, scale: 0.75, color: '#012345' },
  asset: { x: 2, y: 3, scale: 0.8, color: '#ff0066' },
};
const build = (id, params, fps = 30) => instantiateShotRecipe(id, params, fps).scene;

for (const fps of [24, 30, 60]) {
  test(`all 16 cards and directed scenes survive native saveScenes at ${fps} fps`, async t => {
    const backend = new NativeComposition({ root: await temp(t), chromium: null });
    t.after(() => backend.close());
    const project = await backend.create({ title: '镜头卡', brief: '一组可编辑的镜头', options: { fps, resolution: '720p' } });
    const scenes = shotRecipes.map(r => r.buildScene({ adjustments }, fps));
    assert.equal(scenes.length, 16);
    const saved = await backend.saveScenes({ ...project, scenes });
    const film = await readTimeline(backend.version(saved.projectId, saved.versionId));
    const byLayout = Object.fromEntries(film.scenePlan.scenes.map(s => [s.layout, s]));
    for (const [index, scene] of film.scenePlan.scenes.entries()) {
      assert.equal(scene.frames, Math.round(shotRecipes[index].seconds * fps));
      assert.ok(scene.holdFrames >= fps * shotRecipes[index].minHoldSec);
      assert.deepEqual(scene.adjustments, adjustments);
      assert.equal(scene.title, scenes[index].title);
    }
    assert.equal(Object.keys(byLayout).length, 16);
    assert.equal(byLayout.flow.flow.edges.length, 3);
    assert.ok(byLayout.code.code.lines[0].includes(String(fps)));
    assert.deepEqual(byLayout.terminal.terminal.output, [String(fps * 4)]);
    assert.ok(byLayout.model3d.model3d.explode > 0);
    assert.ok(byLayout.model3d.model3d.callouts[0].label);
    assert.ok(byLayout.screencast.screencast.steps.some(step => step.click && step.callout));
    assert.equal(byLayout.infographic.infographic.kind, 'kpis');
    assert.equal(byLayout.infographic.infographic.items[2].value, String(4 * fps));
    assert.match(byLayout.barrace.barrace.kicker, /示例/);
    assert.ok(byLayout.barrace.barrace.periods.length >= 2);
    assert.deepEqual(Object.keys(byLayout.adproof.adproof), ['quote']);
    assert.ok(!byLayout.adhook.adhook.metric && !byLayout.adcta.adcta.url);
    const directed = directFilm({ title: '风铃', brandName: '折光', brief: '主角：风铃，零件拆解，悬挂，预约体验', duration: 13.37, fps });
    const next = await backend.saveScenes({ ...saved, ...directed });
    const reread = await readTimeline(backend.version(next.projectId, next.versionId));
    assert.equal(reread.scenePlan.scenes.at(-1).endFrame, Math.round(13.37 * fps));
    assert.equal(reread.scenePlan.brand.name, '折光');
    assert.ok(reread.scenePlan.scenes.some(s => s.layout === 'model3d'));
  });
}

test('card parameters are isolated, nested config wins, and synchronous insertion cannot collide', async () => {
  const ids = Array.from({ length: 2000 }, () => build('hero-single-focus').id);
  assert.equal(new Set(ids).size, ids.length);
  const scenes = [
    build('morph-continuity-cut', { nodes: ['甲', '乙'] }),
    build('code-spotlight-walkthrough', { source: 'a', code: { source: 'b', before: 'c', highlights: [1] } }),
    build('terminal-live-command', { command: 'echo hello', output: ['hello'] }),
    build('spotlight-proof-quote', { adproof: { author: 'A', quote: 'B', rating: 4 } }),
    build('logo-kinetic-reveal', { title: 'Pine', subtitle: 'Dusk' }),
    build('keynote-finale-cta', { cta: '预约', url: 'https://example.org' }),
  ];
  const { scenes: ready } = await readScenes('.', { scenes, duration: scenes.reduce((n,s) => n + s.frames, 0) / 30 }, 30);
  assert.deepEqual(ready[0].flow.edges, [{ from: 'step-1', to: 'step-2' }]);
  assert.deepEqual(ready[1].code.lines, ['b']);
  assert.deepEqual(ready[1].code.beforeLines, ['c']);
  assert.deepEqual(ready[2].terminal.output, ['hello']);
  assert.deepEqual(ready[3].adproof, { author: 'A', quote: 'B', rating: 4 });
  assert.equal(ready[4].logoreveal.brandName, 'Pine');
  assert.equal(ready[5].adcta.button, '预约');
});

test('director assigns exact integer boundaries, matching events, hold and continuity even for short films', async () => {
  for (const fps of [24,30,60]) for (const duration of [1, 3.75, 4, 7, 12.345, 30, 180]) {
    const args = { title: '云镜', brandName: '青空', brief: 'SaaS 软件，选择素材，预览，立即体验', aspectRatio: '9:16', duration, fps };
    const { scenes, brand, plan } = directFilm(args);
    assert.deepEqual(directFilm(args), { scenes, brand, plan });
    const compiled = await readScenes('.', { scenes, brand, duration }, fps);
    assert.equal(plan.totalFrames, Math.round(duration * fps));
    assert.equal(plan.shots.length, scenes.length);
    assert.ok(plan.events.length && Object.hasOwn(synthMoods, plan.mood));
    for (const [i, shot] of plan.shots.entries()) {
      assert.equal(shot.startFrame, compiled.scenes[i].startFrame);
      assert.equal(shot.endFrame, compiled.scenes[i].endFrame);
      assert.equal(shot.previousSceneId, scenes[i - 1]?.id ?? null);
      assert.equal(shot.nextSceneId, scenes[i + 1]?.id ?? null);
      assert.ok(shot.holdFrames > 0 && shot.holdStartFrame > shot.startFrame);
      assert.ok(shot.subject && shot.action && shot.sound.length);
    }
    assert.equal(plan.shots.at(-1).endFrame, plan.totalFrames);
    for (const [i, event] of plan.events.entries()) {
      assert.ok(event.semantic && event.kind && Number.isInteger(event.frame));
      assert.equal(event.at, event.frame / fps);
      assert.ok(event.frame >= (plan.events[i-1]?.frame ?? 0));
      const shot = plan.shots.find(s => s.sceneId === event.sceneId);
      assert.ok(shot.startFrame <= event.frame && event.frame <= shot.holdStartFrame);
    }
    if (scenes.length >= 3) {
      const click = plan.events.find(e => e.semantic === 'click');
      assert.equal(click.frame, plan.shots[1].startFrame + Math.round(fps * scenes[1].screencast.steps.find(step => step.click).at));
    }
  }
  for (const invalid of [{ fps: 0 }, { duration: .2 }, { duration: 181 }, { fps: NaN }]) assert.throws(() => directFilm(invalid));
});

test('brief, style and supplied data affect the actual scenes, without fabricated performance or testimonials', () => {
  const args = { title: '项目展示', brandName: '复调', duration: 20 };
  const art = directFilm({ ...args, brief: '水彩绘本，主角：小鹿，穿过山谷' });
  const technical = directFilm({ ...args, brief: '快切，终端代码演示', style: 'cyber' });
  assert.equal(art.plan.hero, '小鹿');
  assert.equal(art.brand.style, 'watercolor');
  assert.ok(art.scenes.some(s => s.parallax25d));
  assert.ok(technical.scenes.some(s => s.terminal) && technical.scenes.some(s => s.code));
  assert.ok(technical.scenes.length > art.scenes.length && technical.plan.bpm > art.plan.bpm);
  const data = directFilm({ ...args, brief: '数据汇总，项目数：12，完成率：70%' });
  assert.deepEqual(data.scenes[1].infographic.items, [{ label: '项目数', value: '12' }, { label: '完成率', value: '70%' }]);
  assert.doesNotMatch(JSON.stringify([art, technical, data]), /PIXELOOP|好评率|五星|真实口碑|实测领先/u);
});

test('English sentence boundaries keep gallery brands, facts and calls to action separate', () => {
  for (const prompt of promptGallery.filter(p => p.briefEn.includes('CTA:'))) {
    const { scenes, brand } = directFilm({ ...prompt, title: prompt.titleEn, brief: prompt.briefEn });
    const closing = prompt.briefEn.split('CTA: ')[1].replace(/\.$/u, '');
    assert.equal(scenes.at(-1).adcta?.button, closing.length > 32 ? closing.slice(0, 31) + '…' : closing, prompt.id);
    assert.doesNotMatch(JSON.stringify(scenes), /CTA:|A vertical ad|Make a kinetic lyric video/iu);
    if (prompt.id === 'watercolor-story') assert.equal(brand.name, 'Creekside Pottery');
    if (prompt.id === 'data-barrace') assert.deepEqual(scenes[1].infographic.items, [
      { label: 'Fiction', value: '320 books' }, { label: 'History', value: '240 books' },
      { label: 'Science', value: '180 books' },
    ]);
  }
});

test('English brief metadata stays off cards without splitting decimals, domains or quoted copy', () => {
  const brief = 'Brand: Dr. Lin. Product: Fresh 2.0. Style: watercolor. Duration: 12s. No subtitles. ' +
    'No sugar. 1.5 L. fresh.example.com. CTA: "Sip. Enjoy."';
  const { brand, scenes, plan } = directFilm({ title: 'Launch', brief, duration: 12 });
  assert.deepEqual(brand, { name: 'Dr. Lin', style: 'watercolor' });
  assert.equal(plan.hero, 'Fresh 2.0');
  assert.deepEqual(scenes[1].lines, ['No sugar', '1.5 L', 'fresh.example.com']);
  assert.equal(scenes.at(-1).adcta.button, 'Sip. Enjoy.');
  assert.doesNotMatch(JSON.stringify(scenes), /Style:|Duration:|Product:|No subtitles/iu);
  const plain = directFilm({ brief: 'Make a 15-second video about cold brew coffee. Slow steep. Smooth taste. No subtitles.' });
  assert.equal(plain.plan.hero, 'cold brew coffee');
  assert.deepEqual(plain.scenes[1].lines, ['Slow steep', 'Smooth taste']);
});

test('ad directions and stock material do not become endorsements; custom attributions survive', async () => {
  const prompt = promptGallery.find(p => p.id === 'ecommerce-9x16-hook');
  for (const brief of [prompt.brief, prompt.briefEn, '产品：夏日茶，加入客户证言，五星好评，预约体验', 'Fresh tea. CTA: 5-star reviews.']) {
    const directed = directFilm({ ...prompt, brief });
    assert.doesNotMatch(JSON.stringify(directed), /证言|五星好评|social proof|adproof|5-star|钩子|价格锚点|权益收口/i);
  }
  const stock = [
    instantiateBlock('ad-proof', 'demo', 30),
    ...['saas-launch','social-growth'].flatMap(id => instantiateIndustryPack(id).scenes.filter(s => s.layout === 'adproof')),
    { id: 'legacy', layout: 'adproof', title: '真实投放数据反馈', frames: 90,
      adproof: { rating: 5, metric: '+186%', metricLabel: '完播率提升', author: '资深新媒体主理人',
        quote: '按照安全区与对比度体检改完封面后，自然流量直接起飞。' } },
  ];
  const custom = { quote: '这是自填的文案。', author: '作者', rating: 4.5, metric: '40', metricLabel: '份问卷' };
  const scenes = [...stock, build('spotlight-proof-quote', { author: '不应绑定到示例文案' }),
    instantiateBlock('ad-proof', 'custom', 30, { adproof: custom })];
  const ready = await readScenes('.', { scenes, duration: scenes.reduce((n,s) => n + s.frames, 0) / 30 }, 30);
  for (const s of ready.scenes.slice(0, -1)) {
    assert.doesNotMatch(s.title, /证言|好评|真实投放/u);
    assert.ok(!s.adproof.rating && !s.adproof.metric && !s.adproof.author);
    assert.ok(!stock.some(item => item.adproof.author && item.adproof.quote === s.adproof.quote));
    assert.doesNotMatch(s.adproof.quote ?? '', /自然流量直接起飞|零文字遮挡返工|交付效率直接提升/u);
  }
  assert.deepEqual(ready.scenes.at(-1).adproof, custom);
});

test('adjustment schema, validation and impact keep offsets in author canvas units', async () => {
  const scene = { id: 'solo', title: '主角', layout: 'title', frames: 60, lines: ['一行说明'] };
  const compile = adjustments => readScenes('.', { duration: 2, scenes: [{ ...scene, adjustments }] }, 30);
  const plain = await compile(undefined);
  assert.ok(!('adjustments' in plain.scenes[0]));
  assert.deepEqual(sceneImpact(plain, await compile(adjustments)), [[0,60]]);
  assert.deepEqual(Object.keys(visualSceneFields.adjustments.properties), ['title','lines','asset']);
  await compile({ title: { x: -100, y: 100, scale: .25 }, asset: { scale: 4, color: '#1122aa' } });
  for (const bad of [null, [], 'red', { caption: {} }, { lines: null }, { title: { x: Infinity } },
    { title: { y: '5' } }, { title: { x: -101 } }, { lines: { y: 100.1 } }, { lines: { opacity: 0 } },
    { asset: { color: '#fff' } }, { asset: { color: 'red' } }, { asset: { scale: .24 } }, { title: { scale: 4.1 } }])
    await assert.rejects(compile(bad), /adjustments/u);
});

const chromium = availableChromium();

// Runs inside the same Chromium document as export. Checking textContent alone
// would count invisible layers, including the hidden h1 in a logo scene.
async function probeCards() {
  const results = {};
  const visible = node => {
    if (!node?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const box = node.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.left >= -1 && box.top >= -1 &&
      box.right <= book.width + 1 && box.bottom <= book.height + 1;
  };
  const orphanLines = el => {
    const bad = [];
    for (const node of el.querySelectorAll('h1,.px-3d-sub,.px-quote,.px-3d-kicker,.px-3d-callout strong,.px-3d-callout span')) {
      if (!visible(node) || !node.firstChild || node.firstChild.nodeType !== 3) continue;
      const lines = new Map(), range = document.createRange();
      for (let i = 0; i < node.textContent.length; i++) {
        range.setStart(node.firstChild, i);
        range.setEnd(node.firstChild, i + 1);
        const row = Math.round(range.getBoundingClientRect().top);
        lines.set(row, (lines.get(row) || '') + node.textContent[i]);
      }
      const last = [...lines.values()].at(-1)?.replace(/[\p{P}\s]/gu, '');
      if (lines.size > 1 && /^\p{Script=Han}$/u.test(last)) bad.push(node.textContent);
    }
    return bad;
  };
  for (const [i, scene] of book.plan.scenes.entries()) {
    const el = cuts[i];
    // These cards contain no video. Seek the export sampler directly; DOM
    // layout and readPixels are synchronous barriers even in background tabs.
    const sample = frame => window.pixeloopDrawFrame(frame / book.fps);
    const result = results[scene.layout] = {};
    if (scene.model3d) {
      const gl = el.querySelector('canvas')?.getContext('webgl2');
      if (!gl || gl.isContextLost()) throw new Error('GLB card requires a working WebGL2 canvas');
      const draw = gl.drawArrays.bind(gl), vaos = new Set(), calls = [];
      gl.drawArrays = (mode, first, count) => {
        vaos.add(gl.getParameter(gl.VERTEX_ARRAY_BINDING));
        calls.push([first, count]);
        draw(mode, first, count);
      };
      result.draws = [];
      for (const frame of [scene.startFrame, scene.endFrame - 1, scene.startFrame]) {
        await sample(frame);
        result.draws.push(calls.splice(0));
      }
      result.vaos = vaos.size;
      gl.drawArrays = draw;
      await sample(scene.endFrame - 1);
      const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let opaque = 0, lit = 0;
      for (let k = 0; k < pixels.length; k += 4) {
        if (pixels[k+3] === 0) continue;
        opaque++;
        if (pixels[k] + pixels[k+1] + pixels[k+2] > 100) lit++;
      }
      result.fraction = opaque * 4 / pixels.length;
      result.lit = lit;
      result.error = gl.getError();
    } else {
      if (scene.screencast) {
        const step = scene.screencast.steps.find(s => s.click);
        await sample(scene.startFrame + Math.ceil(step.at * book.fps) + 1);
        result.click = el.querySelector('.px-sc-callout').innerText;
        result.ripple = el.querySelector('.px-sc-ripple').style.opacity;
      }
      await sample(scene.endFrame - 1);
    }
    const title = el.querySelector('[data-pixeloop-edit=title]');
    result.title = visible(title) && title.textContent;
    result.orphans = orphanLines(el);
    result.content = [...el.querySelectorAll('.lines p,.px-lr-tag,.px-3d-sub,.px-3d-callout strong,.px-3d-callout span,' +
      '.px-sc-callout,.px-flow-node text,.px-rl-card>div,.px-term-cmd,.px-term-out,.px-code-line code,.px-br-label,' +
      '.px-br-val,.px-br-period,.px-3d-svg-wrap text,.px-quote,.px-cta-btn')].filter(visible).map(n => n.textContent);
    if (scene.logoreveal) result.mark = visible(el.querySelector('.px-lr-mark svg path'));
    if (scene.flow) result.edges = el.querySelectorAll('.px-flow-stage path').length;
    if (scene.code) result.highlight = el.querySelector('.px-code-line.hi code')?.textContent;
  }
  return results;
}

for (const [fps, width, height] of [[24,720,1280], [30,1280,720], [60,720,900]]) {
  test(`Chromium shows the expected content of every recipe at ${fps} fps (${width}×${height})`, { skip: !chromium }, async t => {
    const root = await temp(t);
    t.after(closeCompositionBrowsers);
    const scenes = shotRecipes.map(r => r.buildScene({}, fps));
    const duration = scenes.reduce((n,s) => n + s.frames, 0) / fps;
    await writeFile(join(root, 'composition.json'), JSON.stringify({ width, height, fps, duration, scenes }));
    const film = await readTimeline(root);
    const actual = await withCompositionPage({ root, film, chromium, signal: AbortSignal.timeout(90000) },
      ({ evaluate }) => evaluate(`(${probeCards.toString()})()`));
    assert.equal(Object.keys(actual).length, 16);
    for (const scene of scenes) {
      const result = actual[scene.layout];
      assert.equal(result.title, scene.title, scene.layout);
      assert.deepEqual(result.orphans, [], scene.layout);
      for (const line of scene.lines ?? []) assert.ok(result.content.includes(line), `${scene.layout}: ${line}`);
    }
    assert.ok(actual.logoreveal.mark && actual.logoreveal.content.includes('视觉设计工作室'));
    assert.deepEqual(actual.model3d.draws, [[[0,24]], Array.from({length:8}, (_,i) => [3*i,3]), [[0,24]]]);
    assert.equal(actual.model3d.vaos, 1);
    assert.equal(actual.model3d.error, 0);
    assert.ok(actual.model3d.fraction > .015 && actual.model3d.fraction < .7 && actual.model3d.lit > 1000);
    assert.deepEqual(actual.model3d.content.sort(), ['切面展开', '几何示意', '旋转视角，观察各部分的相对位置'].sort());
    assert.equal(actual.screencast.click, '选择画幅');
    assert.ok(Number(actual.screencast.ripple) > 0 && actual.screencast.content.includes('回到全景'));
    assert.deepEqual(actual.flow.content, ['创意简报', '镜头编排', '画面精修', '交付']);
    assert.equal(actual.flow.edges, 3);
    for (const val of ['32 px', '24 px', '16 px']) assert.ok(actual.redline.content.includes(val));
    assert.ok(actual.terminal.content.includes(String(4 * fps)));
    assert.ok(actual.terminal.content.some(s => s.includes(`node -p "4 * ${fps}"`)));
    assert.equal(actual.code.highlight, 'const frames = seconds * fps;');
    assert.ok(actual.code.content.includes(`const fps = ${fps};`));
    assert.deepEqual(actual.barrace.content, ['03','A','13','B','14','C','16']);
    assert.deepEqual(actual.infographic.content, ['帧率',String(fps),'帧 / 秒','时长','4','秒','总帧数',String(4*fps),'帧']);
    assert.deepEqual(actual.adproof.content, ['把最重要的一句话留在光里。']);
    assert.deepEqual(actual.adhook.content, ['拆开文字、配图和动作，让每一层都能单独调整。']);
    assert.deepEqual(actual.adcta.content, ['从一句简报开始', '开始创作 →']);
  });
}

test('Chromium: card content, adjusted objects, hold, preview zoom and deterministic seeking', { skip: !chromium }, async t => {
  const root = await temp(t);
  t.after(closeCompositionBrowsers);
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'assets', 'dot.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="40"/></svg>');
  const scenes = shotRecipes.map(r => r.buildScene({}, 30));
  Object.assign(scenes[0], { asset: 'assets/dot.svg', adjustments });
  scenes.push({ ...scenes[0], id: 'offset-slide', motion: 'slide', transition: 'cut' });
  const duration = scenes.reduce((n, s) => n + s.frames, 0) / 30;
  await writeFile(join(root, 'composition.json'), JSON.stringify({ fps: 30, width: 1280, height: 720, duration, scenes, brand: { style: 'aurora' } }));
  const film = await readTimeline(root);
  const preview = await buildPreviewDocument(root, { timeline: film });
  assert.ok(preview.includes(scenePage(film).split('<main id="stage"></main>')[1].split('</body>')[0]));
  await withCompositionPage({ root, film, chromium, signal: AbortSignal.timeout(30000) }, async ({ evaluate }) => {
    const inspected = await evaluate(`(async()=>{
      const scenes=book.plan.scenes, all=[];
      for(const [i,scene] of scenes.entries()){
        await window.pixeloopCapture((scene.endFrame-1)/book.fps);
        const el=cuts[i];
        all.push([scene.layout,el.querySelector('[data-pixeloop-edit=title]')?.getBoundingClientRect().width>0,el.innerText]);
      }
      return all;
    })()`);
    assert.equal(inspected.length, scenes.length);
    assert.ok(inspected.every(([,visible]) => visible));
    assert.match(inspected.find(([layout]) => layout === 'terminal')[2], /120/);
    assert.doesNotMatch(inspected.find(([layout]) => layout === 'adproof')[2], /★|undefined|好评/);
    const pose = frame => evaluate(`(async()=>{
      await window.pixeloopCapture(${frame}/30);
      const el=cuts[book.plan.scenes.findIndex(s=>s.endFrame>${frame})];
      return Object.fromEntries([...el.querySelectorAll('[data-pixeloop-edit]')].map(node=>{
        const s=getComputedStyle(node);
        return [node.dataset.pixeloopEdit,[s.translate,s.scale,s.color,s.webkitTextFillColor,node.style.transform]];
      }));
    })()`);
    const first = await pose(0), hold = await pose(scenes[0].frames - scenes[0].holdFrames);
    assert.equal(first.title[0], '128px -36px');
    assert.equal(first.title[1], '1.2');
    assert.equal(first.title[3], 'rgb(171, 205, 239)');
    assert.equal(first.lines[0], '-44.8px 57.6px');
    assert.equal(first.asset[0], '25.6px 21.6px');
    assert.ok(Number(hold.asset[1]) > Number(first.asset[1]));
    assert.deepEqual(hold, await pose(scenes[0].frames - 1));
    const last = film.scenePlan.scenes.at(-1);
    assert.notEqual((await pose(last.startFrame)).title[0], (await pose(last.endFrame-1)).title[0]);
    const morph = film.scenePlan.scenes.find(s => s.layout === 'flow').startFrame + 4;
    const before = await pose(morph);
    await pose(morph + 5);
    assert.deepEqual(await pose(morph), before);
    const sc = film.scenePlan.scenes.find(s => s.layout === 'screencast').startFrame + 48;
    const cam = () => evaluate(`document.querySelector('.px-sc-cam').style.transform`);
    await pose(sc);
    const full = await cam();
    await evaluate(`stage.style.setProperty('--zoom','0.35')`);
    await pose(sc);
    assert.equal(await cam(), full);
    assert.deepEqual(await pose(morph), before);
  });
});
