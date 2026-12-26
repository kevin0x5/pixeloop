import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import { availableChromium, closeCompositionBrowsers } from '../runtime/composition-render.mjs';
import { renderCarouselImages, renderDesignPack, renderVectorPdf, stillAspectPresets } from '../runtime/composition-image.mjs';
import { buildOutlinedPoster, buildPoster, createPosterDesign, posterStyles } from '../runtime/poster-studio.mjs';
import { checkPosterLines, runPosterMatrix } from '../scripts/check-poster-matrix.mjs';
import { inspectStillPdf } from '../runtime/still-pdf.mjs';

const chromium = availableChromium();
const native = { skip: spawnSync(chromium, ['--version'], { stdio: 'ignore' }).status !== 0 && 'Chromium unavailable' };
const macTools = process.platform==='darwin' && spawnSync('/usr/bin/clang',['--version']).status===0;
const brief = { title: '山川与海洋，四季的回响', subtitle: '在云水交汇之处，听见风的声音。', brandName: '风物研究所' };
after(closeCompositionBrowsers);

async function project(t, html = buildPoster(brief).html) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-poster-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'composition.json'), JSON.stringify({ width: 1080, height: 1440, duration: 1, fps: 24 }));
  await writeFile(join(root, 'index.html'), html);
  return root;
}

test('standalone posters: all twelve styles recompose for all eight sizes with punctuation-safe Chinese lines', () => {
  assert.equal(Object.keys(stillAspectPresets).length, 8);
  assert.equal(posterStyles.length, 12);
  const motifs = new Set();
  for (const style of posterStyles) {
    for (const [aspectRatio, { width, height }] of Object.entries(stillAspectPresets)) {
      const poster = buildPoster({ ...brief, style, aspectRatio, accent: '#bb413f' });
      assert.deepEqual([poster.width, poster.height], [width, height]);
      assert.ok(poster.svg.includes(`viewBox="0 0 ${width} ${height}"`));
      assert.ok(poster.svg.includes(`data-layout="${width>height?'split':'stack'}"`));
      assert.match(poster.html, /window\.pixeloopFrame/);
      assert.doesNotMatch(poster.svg, /<script|<image|foreignObject|href=/i);
      assert.match(poster.svg, /#bb413f/);
      const lines = Array.from(poster.svg.matchAll(/<text data-role="title"[^>]*>([^<]*)</g), m => m[1]);
      assert.equal(lines.join(''), brief.title);
      assert.ok(lines.every(line => !/^[，。：；！？）》]/u.test(line)));
      if (aspectRatio==='A4') motifs.add(poster.svg.split('data-pixeloop-hero="">')[1].split('</g>')[0]);
    }
  }
  assert.equal(motifs.size, posterStyles.length);
  assert.throws(() => buildPoster({ style: '__proto__' }));
  assert.throws(() => buildPoster({ aspectRatio: 'toString' }));
  assert.throws(() => buildPoster({ accent: 'url(https://example.org)' }));
  const untrusted = buildPoster({ title: '</script><script>alert(1)</script>' });
  assert.doesNotMatch(untrusted.svg, /<script/);
  assert.equal(untrusted.html.match(/<\/script>/g).length, 1);
});

test('poster lines keep currency, grouped digits and measurement units together across all sizes', () => {
  for (const aspectRatio of Object.keys(stillAspectPresets)) {
    for (const [title, amount] of [
      ['原价 ¥1,299 限时优惠', '¥1,299'],
      ['Early Bird $1,299.50 Only', '$1,299.50'],
      ['限时特惠￥1299元起', '￥1299元'],
      ['新品发布 500 mL 随行杯', '500 mL'],
      ['Yearly revenue 1,250,000 USD', '1,250,000 USD'],
    ]) {
      const { svg } = buildPoster({ title, aspectRatio });
      const lines = Array.from(svg.matchAll(/<text data-role="title"[^>]*>([^<]*)</g), m => m[1]);
      assert.equal(lines.join('').replaceAll(' ', ''), title.replaceAll(' ', ''));
      assert.ok(lines.some(line => line.includes(amount)), `${aspectRatio}: ${lines.join(' | ')}`);
    }
  }
});

test('all bilingual gallery prompts fit the SVG matrix; lightweight checks never claim PNG evidence', async () => {
  const { summary, rows } = await runPosterMatrix();
  assert.equal(summary.total,192);
  assert.equal(summary.passed,192,JSON.stringify(rows.find(r=>r.problems.length)));
  assert.equal(summary.pngCount,0);
  assert.equal(summary.editsReusingArt,24);
  assert.equal(summary.breakdown.zh.passed,96);
  assert.equal(summary.breakdown.en.passed,96);
  for (const channel of Object.keys(stillAspectPresets)) assert.equal(summary.breakdown[channel].passed,24);
});

test('matrix checker catches clipped copy, split words, broken ratios and stranded punctuation', () => {
  const problems = checkPosterLines({title:'Watercolor 3:4',subtitle:'“海风”，',brandName:'Studio'},[
    {role:'title',text:'Waterco'},{role:'title',text:'lor 3:'},{role:'title',text:'4'},
    {role:'subtitle',text:'“海风'},{role:'subtitle',text:'”，'},{role:'brand',text:'Studi'},
  ]);
  assert.deepEqual(new Set(problems),new Set(['split-word-or-number','punctuation','changed-brand']));
});

test('editing one field preserves the immutable hero and other copy across aspect ratios', () => {
  const source = createPosterDesign({...brief,style:'luxury'});
  const revised = source.edit({subtitle:'仅替换这一行副标题'});
  assert.ok(Object.isFrozen(source.asset));
  assert.equal(revised.asset,source.asset);
  assert.notEqual(revised.edit({accent:'#ffccee'}).asset,source.asset);
  assert.notEqual(revised.edit({style:'keynote'}).asset,source.asset);
  for (const aspectRatio of Object.keys(stillAspectPresets)) {
    const {svg} = revised.render(aspectRatio);
    assert.ok(svg.includes(source.asset.svg));
    assert.equal(svg,buildPoster({...brief,style:'luxury',subtitle:'仅替换这一行副标题',aspectRatio}).svg);
  }
  assert.equal(source.render().svg,buildPoster({...brief,style:'luxury'}).svg);
});

test('CoreText creates native glyph contours, not text or a raster placeholder',
  { skip:!macTools }, async () => {
    const input = { ...brief, title:'山海之间 2026' };
    const result = await buildOutlinedPoster(input);
    assert.ok(result.outlined && result.fonts.length>=2);
    assert.doesNotMatch(result.svg, /<text|<image|font-family/);
    const paths = [...result.svg.matchAll(/<path data-role="[^"]+" d="([^"]+)"/g)];
    assert.equal(paths.length, buildPoster(input).svg.match(/<text /g).length);
    assert.ok(paths.every(([,d])=>/^M/.test(d) && d.includes('Z') && /[CQ]/.test(d)));
  });

test('A4 PDF has one real 210 × 297 mm page, independent of logical pixels', native, async t => {
  const root = await project(t);
  const reader = join(root,'read-pdf');
  if (macTools) {
    const build = spawnSync('/usr/bin/clang',['-fobjc-arc','-framework','Foundation','-framework','AppKit','-framework','PDFKit',
      fileURLToPath(new URL('../runtime/source-pdf.m',import.meta.url)),'-o',reader], { encoding:'utf8', timeout:30000 });
    assert.equal(build.status,0,build.stderr);
  }
  for (const custom of [undefined, { width: 2480, height: 3508 }, { width:320, height:452 }]) {
    const output = join(root, 'paper.pdf');
    const pdf = await renderVectorPdf({ root, output, chromium, aspectRatio: 'A4', ...custom });
    assert.equal(pdf.width, custom?.width ?? 1240);
    assert.equal(pdf.height, custom?.height ?? 1754);
    assert.deepEqual(pdf.paper, { widthMm: 210, heightMm: 297 });
    const bytes = await readFile(output);
    assert.deepEqual(inspectStillPdf(bytes), pdf.verification);
    const raw = bytes.toString('latin1');
    assert.equal(raw.match(/\/Type\s*\/Page\b/g)?.length, 1);
    const [, w, h] = raw.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
    t.diagnostic(`${pdf.width} × ${pdf.height} px: ${pdf.verification.widthMm} × ${pdf.verification.heightMm} mm`);
    assert.ok(Math.abs(w*25.4/72-210)<.001 && Math.abs(h*25.4/72-297)<.001);
    assert.match(raw, /\/Type\s*\/Font\b/);
    assert.throws(() => inspectStillPdf(bytes.subarray(0, 400)));
    if (macTools) {
      const decoded = spawnSync(reader,[output,root],{ encoding:'utf8', timeout:15000 });
      assert.equal(decoded.status,0,decoded.stderr);
      const { pageCount, units } = JSON.parse(decoded.stdout);
      assert.equal(pageCount,1);
      const text = units[0].text.replace(/\s+/g,'');
      assert.ok(text.includes(brief.title) && text.includes(brief.subtitle),text);
    }
  }
});

test('duplicate slide times reuse only verified image bytes within one request', native, async t => {
  const root = await project(t,`<!doctype html><body><div style="position:fixed;inset:25%;background:#339"></div>
    <script>const seen=new Set();window.pixeloopFrame=t=>{
      if(seen.has(t))throw Error('duplicate draw'); seen.add(t);
    }</script></body>`);
  const args = { root, chromium, times:[.4,.6,.4], outDir:join(root,'slides'), transparent:true, scale:1 };
  const result = await renderCarouselImages(args);
  const [first, , last] = result.slides;
  assert.deepEqual(await readFile(first.path), await readFile(last.path));
  assert.notEqual(first.path,last.path);
  await writeFile(join(root,'index.html'),`<!doctype html><body><div style="position:fixed;inset:0;background:red"></div>
    <script>window.pixeloopFrame=()=>{}</script></body>`);
  await assert.rejects(renderCarouselImages(args), /未检测到透明像素/);
});

test('one custom project recomposes all channels and reuses the A4 layout for print', native, async t => {
  const root = await project(t);
  const channels = Object.keys(stillAspectPresets);
  const pack = await renderDesignPack({ root, outDir:join(root,'pack'), chromium, channels:[...channels,'A4'],
    includeTransparent:true, scale:1 });
  assert.deepEqual(pack.assets.map(a=>a.channel), [...channels,'transparent']);
  assert.ok((await readFile(pack.zipPath)).includes('layout-report.json'));
  for (const asset of pack.assets) {
    const { report } = asset;
    assert.equal(report.layout, asset.width>asset.height ? 'split' : 'stack');
    assert.equal(report.heroBoxes.length, 1, asset.channel);
    assert.ok(report.typography.cjkCount>1);
    assert.ok(report.passed, JSON.stringify(report));
    assert.deepEqual(report.after, []);
    assert.equal(report.attempts, 0);
    const png = await readFile(asset.path);
    assert.equal(png.readUInt32BE(16), asset.width);
    assert.equal(png.readUInt32BE(20), asset.height);
  }
  assert.equal(pack.pdf.channel,'A4');
  assert.deepEqual(pack.pdf.report, pack.assets.find(a=>a.channel==='A4').report);
  assert.ok(Math.abs(pack.pdf.verification.widthMm-210)<.5);
});

test('local repair wraps Chinese, probes a missing face, separates overlapping labels and brings the hero inside', native, async t => {
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{margin:0;font-family:"Missing-Face-For-Test"}
    h1,p,figure{position:absolute;margin:0}
    h1{top:120px;left:12px;font-size:65px;width:650px;white-space:nowrap}
    p{top:340px;left:100px;font-size:38px}
    figure{left:930px;bottom:0;width:460px;height:430px;background:red}
    </style><body><h1>时光如水，风物长宜放眼量</h1><p>旧时光</p><p>飞鸟与鱼</p><figure data-pixeloop-hero></figure>
    <script>window.pixeloopFrame=()=>{}</script></body>`;
  const root = await project(t,html);
  const pack = await renderDesignPack({ root, outDir:join(root,'pack'), chromium, channels:['1:1','16:9'], scale:1, includePdf:false });
  for (const { report } of pack.assets) {
    assert.ok(report.before.some(i=>i.kind==='collision'));
    assert.ok(report.before.some(i=>i.kind==='hero-safe-zone'));
    assert.ok(report.typography.fontFallbacks.some(f=>f.missing==='Missing-Face-For-Test'));
    assert.ok(report.attempts>0 && report.attempts<=3);
    assert.ok(report.repairs.length>=2);
    assert.ok(report.passed,JSON.stringify(report));
  }
  assert.equal(await readFile(join(root,'index.html'),'utf8'),html);
});

test('locked artwork keeps unresolved findings and a failed batch drains before cleaning scratch', native, async t => {
  const root = await project(t,`<!doctype html><body data-still-lock>
    <p style="position:absolute;top:10%;left:10%">alpha</p><p style="position:absolute;top:10%;left:10%">beta</p>
    <script>window.pixeloopFrame=()=>{if(innerWidth>1600)throw Error('intentional failure')}</script>`);
  const args = { root, chromium, scale:1, includePdf:false };
  const pack = await renderDesignPack({ ...args, outDir:join(root,'locked'), channels:['1:1'] });
  const { report } = pack.assets[0];
  assert.equal(report.passed,false);
  assert.ok(report.after.some(i=>i.kind==='collision'));
  assert.equal(report.repairs.length,0);
  const outDir = join(root,'fail');
  await assert.rejects(renderDesignPack({ ...args, outDir, channels:['16:9','3:4','4:5'] }), /intentional failure/);
  assert.deepEqual(await readdir(outDir),[]);
});
