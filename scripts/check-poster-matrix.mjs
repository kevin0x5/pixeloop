// node scripts/check-poster-matrix.mjs [--render | --pack] [--json]
// Default: SVG checks only. --render: real Chromium screenshots, one warm page,
// no PNGs on disk. --pack: exercise the full file/ZIP exporter as well.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promptGallery } from '../runtime/prompt-gallery.mjs';
import { createPosterDesign } from '../runtime/poster-studio.mjs';
import { stillAspectPresets } from '../runtime/still-presets.mjs';
import { composeStillLayout } from '../runtime/still-layout.mjs';
import { stillEvidenceEvaluator } from '../runtime/composition-still-evidence.mjs';

const channels = Object.keys(stillAspectPresets);
const hash = data => createHash('sha256').update(data).digest('hex');
const decode = str => str.replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','"')
  .replaceAll('&apos;',"'").replaceAll('&amp;','&');
const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
const compact = str => str.replace(/\s+/gu,'');

// Only reads the known, locally generated SVG dialect; not an XML parser.
function inspectSvg(svg) {
  const root = attrs(svg.slice(0,svg.indexOf('>')));
  const hero = /<g transform="([^"]+)" data-pixeloop-hero="">([\s\S]*?)<\/g>\s*(?:<rect x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" fill="[^"]+"\/>\s*)?<g fill="[^"]+"><text /.exec(svg);
  if (!hero) throw new Error('Cannot locate poster hero');
  const lines = [...svg.matchAll(/<text ([^>]+)>([^<]*)<\/text>/g)].map(([,tag,text])=>{
    const a = attrs(tag);
    return { role:a['data-role'], text:decode(text), size:Number(a['font-size']), x:Number(a.x), y:Number(a.y) };
  });
  return { lines, viewBox:root.viewBox, layout:root['data-layout'], heroTransform:hero[1], artwork:hash(hero[2]) };
}

export function checkPosterLines(input, lines) {
  const problems = new Set();
  for (const [role,copy] of Object.entries({ title:input.title, subtitle:input.subtitle, brand:input.brandName })) {
    const text = lines.filter(l=>l.role===role).map(l=>l.text);
    if (compact(text.join(''))!==compact(copy)) problems.add(`changed-${role}`);
    const breaks = new Set();
    for (const match of copy.matchAll(/[a-z0-9]+(?:[./:–-][a-z0-9]+)*/gi)) {
      const start = compact(copy.slice(0,match.index)).length;
      for (let i=1; i<match[0].length; i++) breaks.add(start+i);
    }
    let index = 0;
    for (const line of text) {
      if (!line.trim() || /^[，。！？：；、）》」』】…”’.,!?;:%)/-]|[（《「『【“‘(/-]$/u.test(line)) problems.add('punctuation');
      if (/^(?:[&+—]|[\p{Script=Han}。，、！？])$/u.test(line.trim()) && text.length>1) problems.add('orphan');
      index += compact(line).length;
      if (breaks.has(index)) problems.add('split-word-or-number');
    }
  }
  return [...problems];
}

// Decoded pixels, not header checks. Reuse a single independent Chromium
// context, release each bitmap before moving on to the next asset.
async function pixelEvidence(encoded, hero, lines) {
  const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(encoded) : Uint8Array.from(atob(encoded), c=>c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes],{ type:'image/png' }));
  try {
    const {width:w,height:h} = bitmap;
    const ctx = new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    const { data } = ctx.getImageData(0,0,w,h);
    const ink = i => Math.abs(data[i]-data[0])+Math.abs(data[i+1]-data[1])+Math.abs(data[i+2]-data[2])>24;
    let left=w, right=-1, top=h, bottom=-1, heroInk=0;
    const [hx,hy,hw,hh] = hero;
    for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
      if (!ink(4*(y*w+x))) continue;
      left=Math.min(x,left); right=Math.max(right,x); top=Math.min(y,top); bottom=Math.max(bottom,y);
      if (x>=hx && x<hx+hw && y>=hy && y<hy+hh) heroInk++;
    }
    const emptyLines = lines.filter(({box:[l,t,width,height]})=>{
      for (let y=Math.max(0,t);y<Math.min(h,t+height);y++) for (let x=Math.max(0,l);x<Math.min(w,l+width);x++)
        if (ink(4*(y*w+x))) return false;
      return true;
    }).length;
    return { width:w,height:h,heroInk,emptyLines,margin:Math.min(left/w,(w-1-right)/w,top/h,(h-1-bottom)/h) };
  } finally { bitmap.close(); }
}

async function measurePng(evaluate,encoded,report) {
  const args = [encoded,report.heroBoxes[0] ?? [0,0,0,0],report.poster?.lines ?? []];
  const pixels = await evaluate(`(${pixelEvidence.toString()})(...${JSON.stringify(args)})`);
  return {report,pixels,png:hash(Buffer.from(encoded,'base64'))};
}

async function renderSource(source,{call,evaluate}) {
  const {frameTree} = await call('Page.getFrameTree');
  await call('Page.setDocumentContent',{frameId:frameTree.frame.id,html:source.html});
  const inspect = await stillEvidenceEvaluator(call);
  const evidence = new Map();
  for (const channel of channels) {
    const {width,height} = stillAspectPresets[channel];
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await evaluate('(async()=>{await window.pixeloopFrame(0);await document.fonts.ready;await new Promise(requestAnimationFrame)})()');
    const report = await inspect(`(${composeStillLayout.toString()})(true)`);
    const {data} = await call('Page.captureScreenshot',{format:'png',fromSurface:true,captureBeyondViewport:false});
    evidence.set(channel,await measurePng(inspect,data,report));
  }
  return evidence;
}

async function renderPack(source,{evaluate}) {
  const { renderDesignPack } = await import('../runtime/composition-image.mjs');
  const root = await mkdtemp(join(tmpdir(),'pixeloop-matrix-'));
  try {
    const { html,width,height } = source;
    await writeFile(join(root,'index.html'),html);
    await writeFile(join(root,'composition.json'),JSON.stringify({width,height,fps:24,duration:1}));
    const pack = await renderDesignPack({root,outDir:join(root,'pack'),channels,includePdf:false,format:'png',scale:1});
    if (pack.assets.length!==channels.length || !pack.zipPath) throw new Error('Incomplete pack or ZIP unavailable');
    const zip = await readFile(pack.zipPath);
    for (const name of [...pack.assets.map(asset=>asset.filename),'layout-report.json']) {
      if (!zip.includes(name)) throw new Error(`Missing ZIP entry: ${name}`);
    }
    const evidence = new Map();
    for (const {channel,path,report} of pack.assets) {
      const png = await readFile(path);
      evidence.set(channel,await measurePng(evaluate,png.toString('base64'),report));
    }
    return evidence;
  } finally { await rm(root,{recursive:true,force:true}); }
}

async function matrix(capture,onProgress) {
  const rows = [];
  for (const prompt of promptGallery) for (const lang of ['zh','en']) {
    const suffix = lang==='en'?'En':'';
    const input = { title:prompt[`title${suffix}`], subtitle:prompt[`brief${suffix}`], brandName:prompt[`category${suffix}`],
      style:prompt.style, aspectRatio:prompt.aspectRatio };
    const design = createPosterDesign(input);
    const source = design.render();
    const original = inspectSvg(source.svg);
    const change = {subtitle:`${input.subtitle} · 2`};
    const revision = design.edit(change);
    const edited = inspectSvg(revision.render().svg);
    const reused = revision.asset===design.asset && edited.artwork===original.artwork &&
      !checkPosterLines({...input,...change},edited.lines).some(issue=>issue.startsWith('changed-'));
    function verify(evidence) {
      const layouts = new Set(), outputs = new Set();
      for (const channel of channels) {
        const {width,height} = stillAspectPresets[channel];
        const expected = inspectSvg(design.render(channel).svg);
        const actual = evidence?.get(channel);
        const lines = actual?.report.poster?.lines ?? expected.lines;
        const problems = new Set(checkPosterLines(input,lines));
        if (!reused || original.artwork!==expected.artwork) problems.add('different-artwork');
        const viewBox = `0 0 ${width} ${height}`;
        const mode = width>height?'split':'stack';
        if (expected.viewBox!==viewBox || expected.layout!==mode) problems.add('wrong-svg-size');
        if (expected.lines.some(l=>l.x<width*.045 || l.y-l.size<height*.045 || l.y>height*.955)) problems.add('unsafe-anchor');
        if (layouts.has(expected.heroTransform)) problems.add('duplicate-layout');
        layouts.add(expected.heroTransform);
        if (capture && !actual) problems.add('missing-png');
        if (actual) {
          const {report,pixels,png} = actual;
          if (!report.passed) problems.add('geometry');
          if (report.poster?.viewBox!==viewBox || report.layout!==mode || report.poster.heroTransform!==expected.heroTransform ||
            lines.length!==expected.lines.length || lines.some((l,i)=>['text','role','size','x','y'].some(key=>l[key]!==expected.lines[i][key])))
            problems.add('reflow-mismatch');
          if (pixels.width!==width || pixels.height!==height) problems.add('wrong-png-size');
          if (pixels.margin<.045) problems.add('unsafe-ink');
          if (pixels.emptyLines || pixels.heroInk<100) problems.add('missing-ink');
          if (outputs.has(png)) problems.add('duplicate-png');
          outputs.add(png);
        }
        const unit = Math.min(width,height);
        const title = lines.filter(l=>l.role==='title'), body = lines.filter(l=>l.role==='subtitle');
        const bodyRatio = body[0]?.size/unit;
        if (!bodyRatio || bodyRatio<.018) problems.add('small-body');
        if (title[0]?.size/body[0]?.size<1.45) problems.add('weak-hierarchy');
        rows.push({ id:prompt.id,lang,channel,reused,problems:[...problems],titleLines:title.length,bodyLines:body.length,
          titleSize:title[0]?.size,bodySize:body[0]?.size,bodyRatio,
          ...(actual && { pixels:actual.pixels,sha256:actual.png,geometry:actual.report.after }),
          ...(problems.size && { copy:lines.map(l=>l.text) }) });
      }
    }
    verify(capture ? await capture(source) : null);
    onProgress?.({id:prompt.id,lang,checked:rows.length,failed:rows.slice(-channels.length).filter(r=>r.problems.length)});
  }
  return rows;
}

// The standalone SVG/HTML never needs HTTP. Keep one private about:blank
// tab for all PNG probes, with a bounded command timeout and no listening port.
async function withMatrixPage(chromium,root,run) {
  const chrome = spawn(chromium,['--headless=new','--no-first-run', ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),'--disable-background-networking',
    '--disable-gpu','--hide-scrollbars','--remote-debugging-pipe',`--user-data-dir=${root}`,'about:blank'],
    {stdio:['ignore','ignore','ignore','pipe','pipe']});
  await once(chrome,'spawn');
  const closed = once(chrome,'close');
  let sessionId, sequence=0, pending, buffer='';
  const [, , , input, output] = chrome.stdio;
  input.on('error',err=>pending?.reject(err));
  output.setEncoding('utf8');
  output.on('data',chunk=>{
    const messages=(buffer+chunk).split('\0');
    buffer=messages.pop();
    for (const message of messages) {
      const {id,result,error}=JSON.parse(message);
      if (!id || id!==pending?.id) continue;
      if (error) pending.reject(new Error(error.message)); else pending.resolve(result);
    }
  });
  chrome.once('exit',()=>pending?.reject(new Error('Matrix browser exited early')));
  async function call(method,params={}) {
    if (pending) throw new Error('Matrix page only supports serial commands');
    const id=++sequence;
    const {promise,resolve,reject}=Promise.withResolvers();
    pending={id,resolve,reject};
    const timer=setTimeout(()=>reject(new Error(`Chromium timed out: ${method}`)),30000);
    try {
      input.write(JSON.stringify({id,method,params,sessionId})+'\0');
      return await promise;
    } finally { clearTimeout(timer); pending=null; }
  }
  try {
    const {targetInfos}=await call('Target.getTargets');
    const target=targetInfos.find(t=>t.type==='page') ?? await call('Target.createTarget',{url:'about:blank'});
    ({sessionId}=await call('Target.attachToTarget',{targetId:target.targetId,flatten:true}));
    const evaluate=async expression=>{
      const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    };
    return await run({call,evaluate});
  } finally {
    chrome.kill();
    const timer=setTimeout(()=>chrome.kill('SIGKILL'),3000);
    try { await closed; } finally { clearTimeout(timer); }
  }
}

export async function runPosterMatrix({pack=false,render=pack,onProgress}={}) {
  if (promptGallery.length!==12 || channels.length!==8) throw new Error('Gallery or aspect count changed; review the matrix.');
  let rows;
  if (render) {
    const {availableChromium,closeCompositionBrowsers} = await import('../runtime/composition-render.mjs');
    const root = await mkdtemp(join(tmpdir(),'pixeloop-matrix-reader-'));
    try {
      const capture = pack ? renderPack : renderSource;
      rows = await withMatrixPage(availableChromium(),root,page=>matrix(source=>capture(source,page),onProgress));
    } finally {
      if (pack) await closeCompositionBrowsers();
      // Chromium's helpers may flush profile files just after the parent exits.
      await rm(root,{recursive:true,force:true,maxRetries:5});
    }
  } else rows = await matrix(null,onProgress);
  const count = list => ({ total:list.length, passed:list.filter(r=>!r.problems.length).length,
    minBodyPx:Math.min(...list.map(r=>r.bodySize)), maxBodyLines:Math.max(...list.map(r=>r.bodyLines)),
    minBodyPercent:+(Math.min(...list.map(r=>r.bodyRatio))*100).toFixed(2),
    ...(render && { minMarginPercent:+(Math.min(...list.map(r=>r.pixels?.margin ?? 0))*100).toFixed(2) }) });
  const problems = {};
  for (const r of rows) for (const issue of r.problems) problems[issue]=(problems[issue]??0)+1;
  const summary = { mode:pack?'Design pack PNG + DOM':render?'Chromium PNG + DOM':'SVG only (no rendering)',...count(rows),
    pngCount:rows.filter(r=>r.sha256).length, editsReusingArt:new Set(rows.filter(r=>r.reused).map(r=>r.id+r.lang)).size,
    problems, breakdown:Object.fromEntries([...channels,'zh','en'].map(k=>[k,count(rows.filter(r=>r.channel===k||r.lang===k))])) };
  return {summary,rows};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const pack = process.argv.includes('--pack');
  const render = pack || process.argv.includes('--render');
  const {summary,rows} = await runPosterMatrix({render,pack,onProgress:render ?
    ({checked,id,lang,failed})=>console.error(`${checked}/192 · ${id} · ${lang} · ${failed.length} failed`) : undefined});
  if (process.argv.includes('--json')) console.log(JSON.stringify({summary,rows},null,2));
  else {
    console.log(`${summary.mode}: ${summary.passed}/${summary.total} passed, ${summary.pngCount} PNG decoded, ${summary.editsReusingArt}/24 edits reused art`);
    for (const [key,s] of Object.entries(summary.breakdown))
      console.log(`${key.padEnd(6)} ${s.passed}/${s.total} · min body ${s.minBodyPx}px (${s.minBodyPercent}% of short edge)${s.minMarginPercent==null?'':` · min ink margin ${s.minMarginPercent}%`}`);
    if (summary.passed!==summary.total) console.log('Failed checks:',summary.problems,'(use --json for affected layouts)');
  }
  if (summary.passed!==192) process.exitCode=1;
}
