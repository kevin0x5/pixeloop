import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { openSvgStory } from './fixtures/open-svg-story.mjs';
import { availableChromium, buildPreviewDocument, closeCompositionBrowsers, inspectComposition,
  readTimeline, renderComposition, withCompositionPage } from '../runtime/composition-render.mjs';
import { pictureEnvironmentIdentity, pictureIdentity } from '../runtime/composition-picture-cache.mjs';
import { planWorkers, renderPieces, stillRanges } from '../runtime/composition-render-plan.mjs';
import { shaFile } from '../runtime/render.mjs';
import { buildJianYingDraft } from '../runtime/jianying-export.mjs';

const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};
const ffmpeg=process.env.PIXELOOP_FFMPEG??'ffmpeg';
const ffprobe=process.env.PIXELOOP_FFPROBE??'ffprobe';
const ff=args=>execFileSync(ffmpeg,['-nostdin','-v','error',...args]);
after(()=>closeCompositionBrowsers());

async function fixture(t,film,html){
  const dir=await mkdtemp(join(tmpdir(),'pl-core-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const root=join(dir,'project'),output=join(dir,'film.mp4'),resumeDir=join(dir,'checkpoint');
  await mkdir(root);
  await writeFile(join(root,'composition.json'),JSON.stringify({width:320,height:180,...film}));
  if(html)await writeFile(join(root,'index.html'),html);
  const render=options=>renderComposition({root,output,ffmpeg,ffprobe,audio:'silent',workers:1,...options});
  return {dir,root,output,resumeDir,render};
}

const title=frames=>[{id:'intro',title:'Pixel 4K',layout:'title',motion:'hold',frames}];

test('timed captions and headings land before a reusable hold and seek identically',native,async t=>{
  const scenes=[{...title(90)[0],motion:'slide',lines:['One continuous movement'],holdFrames:10,
    cadence:{start:.1,peak:.3,end:.75,direction:'left'}}];
  const {root}=await fixture(t,{fps:30,duration:3,scenes});
  const film=await readTimeline(root);
  assert.deepEqual(stillRanges(film),[{start:60,end:90}]);
  await withCompositionPage({root,film,ffmpeg},async({evaluate})=>{
    const samples=await evaluate(`(async()=>{
      const values=[];
      for(const f of [0,24,60,89,24]){
        await window.pixeloopCapture(f/30);
        values.push(['h1','.lines'].map(key=>parseFloat(document.querySelector(key).style.getPropertyValue('--motion-x'))));
      }
      return values;
    })()`);
    assert.ok(samples[0].every(n=>n>0));
    assert.ok(samples[1].every((n,i)=>n>0&&n<samples[0][i]));
    assert.deepEqual(samples[2],[0,0]);
    assert.deepEqual(samples[2],samples[3]);
    assert.deepEqual(samples[1],samples[4]);
  });
});

test('memory caps, absolute boundaries and conservative holds',async()=>{
  const config={workers:6,limit:6,cores:12,budget:2*1024**3,width:3840,height:2160,lossless:true};
  assert.equal(await planWorkers(config),1);
  assert.equal(await planWorkers({...config,width:640,height:360}),6);
  assert.deepEqual(renderPieces({start:13,end:75}).map(s=>[s.start,s.end]),[[13,43],[43,75]]);
  assert.deepEqual(stillRanges({}),[]);
  const scene={...title(60)[0],objects:[],values:[],startFrame:0,endFrame:60,fade:6,cues:[{startFrame:20,endFrame:21}]};
  const ranges=overrides=>stillRanges({scenePlan:{scenes:[{...scene,...overrides}]}});
  assert.deepEqual(ranges({}),[{start:6,end:20},{start:21,end:60}]);
  assert.deepEqual(ranges({motion:'push',holdFrames:8}),[{start:52,end:60}]);
  assert.deepEqual(ranges({cues:[],captionPages:[{startFrame:0,endFrame:33},{startFrame:33,endFrame:60}]}),
    [{start:6,end:33},{start:33,end:60}]);
  assert.deepEqual(ranges({study:{},holdFrames:9}),[{start:51,end:60}]);
  for(const unsafe of [{relief:'lead'},{study:{}},{objects:[{}]},{asset:'a.gif'},{layout:'code'},{motion:'push'},{motion:'stagger'},{rhythm:{}}])
    assert.deepEqual(ranges(unsafe),[]);
});

test('tool content and spectrum-sensitive gains change picture identity',async t=>{
  const data={fps:30,duration:1,audio:[{src:'tone.wav',gain:1}]};
  const {root,dir}=await fixture(t,data,'<script>window.pixeloopFrame=t=>window.pixeloopAudioSpectrum(t)</script>');
  const tool=join(dir,'tool');
  await writeFile(tool,'v1');
  const environment=await pictureEnvironmentIdentity([tool]);
  assert.ok(environment);
  await writeFile(tool,'v2');
  assert.notEqual(await pictureEnvironmentIdentity([tool]),environment);
  const key=()=>pictureIdentity(root,{},[tool],null,environment);
  const original=await key();
  assert.ok(original);
  data.audio[0].gain=.2;
  await writeFile(join(root,'composition.json'),JSON.stringify({width:320,height:180,...data}));
  assert.notEqual(await key(),original);
});

test('abort, repair digest and decode failures, resume with a new worker count',native,async t=>{
  const {render,resumeDir}=await fixture(t,{fps:30,duration:4,scenes:title(120)});
  await mkdir(resumeDir);
  await writeFile(join(resumeDir,'keep.txt'),'untouched');
  const renderEnvironment=await pictureEnvironmentIdentity([availableChromium(),ffmpeg,ffprobe]);
  assert.ok(renderEnvironment);
  const controller=new AbortController();
  await assert.rejects(render({resumeDir,renderEnvironment,signal:controller.signal,progress:done=>{
    if(done>90)controller.abort();
  }}),{name:'AbortError'});
  const files=(await readdir(resumeDir)).filter(n=>n.endsWith('.mp4'));
  assert.equal(files.length,3);
  const shard=start=>join(resumeDir,files.find(n=>n.endsWith(`-${start}-${start+30}.mp4`)));
  // Remains a playable MP4, but no longer matches the stored SHA-256.
  await appendFile(shard(30),'altered');
  // Intact moov and updated digest: only decoding can catch the broken slices.
  const damaged=shard(60),bytes=await readFile(damaged);
  const mdat=bytes.indexOf('mdat');
  assert.ok(mdat>0);
  bytes.fill(0,mdat+4);
  await writeFile(damaged,bytes);
  const record=damaged.replace(/\.mp4$/,'.json');
  const meta=JSON.parse(await readFile(record,'utf8'));
  await writeFile(record,JSON.stringify({...meta,digest:await shaFile(damaged)}));
  const checks=await render({resumeDir,renderEnvironment,workers:2});
  assert.equal(checks.resumedFrames,30);
  assert.equal(checks.frames,120);
  assert.equal(checks.decode,true);
  assert.deepEqual(await readdir(resumeDir),['keep.txt']);
  assert.equal(await readFile(join(resumeDir,'keep.txt'),'utf8'),'untouched');
  t.diagnostic(JSON.stringify(checks));
});

test('final acceptance failure preserves checkpoints; input bytes and quality isolate them',native,async t=>{
  const {dir,root,render,resumeDir}=await fixture(t,{fps:30,duration:2,scenes:title(60)});
  const asset=join(root,'extra.txt'),flag=join(dir,'fail'),probe=join(dir,'probe');
  await writeFile(asset,'A');
  await writeFile(flag,'stop');
  await writeFile(probe,`#!/usr/bin/env node
    const args=process.argv.slice(2);
    if(args.includes('-show_format')&&require('node:fs').existsSync(${JSON.stringify(flag)})){
      console.log('{"streams":[]}');process.exit(0);
    }
    process.exit(require('node:child_process').spawnSync(${JSON.stringify(ffprobe)},args,{stdio:'inherit'}).status??1);
  `,{mode:0o700});
  const renderEnvironment=await pictureEnvironmentIdentity([availableChromium(),ffmpeg,probe]);
  const run=options=>render({resumeDir,ffprobe:probe,renderEnvironment,...options});
  await assert.rejects(run(),/成片规格验收失败/);
  const cache=await readdir(resumeDir);
  assert.equal(cache.filter(n=>n.endsWith('.mp4')).length,2);
  await rm(flag);
  await writeFile(asset,'B');
  assert.equal((await run()).resumedFrames,undefined);
  await writeFile(asset,'A');
  assert.equal((await run({quality:'draft'})).resumedFrames,undefined);
  assert.deepEqual((await readdir(resumeDir)).sort(),cache.sort());
  assert.equal((await run()).resumedFrames,60);
  assert.deepEqual(await readdir(resumeDir),[]);
});

test('4K60 lossless capture preserves text at physical DPR and a full second of decoded timestamps',native,async t=>{
  const {render,output}=await fixture(t,{width:1920,height:1080,fps:60,duration:1,scenes:title(60)});
  const start=Date.now();
  const checks=await render({scale:2,quality:'high',workers:'auto'});
  assert.deepEqual([checks.width,checks.height,checks.fps,checks.frames,checks.captureFormat],[3840,2160,60,60,'png']);
  assert.ok(checks.stillFrames>=58);
  const probe=JSON.parse(execFileSync(ffprobe,['-v','error','-show_frames','-select_streams','v:0','-of','json',
    '-show_entries','frame=best_effort_timestamp',output]));
  assert.deepEqual(probe.frames.map(f=>f.best_effort_timestamp),Array.from({length:60},(_,i)=>i*1000));
  t.diagnostic(JSON.stringify({...checks,elapsedMs:Date.now()-start}));
});

test('4K60 motion yields 60 distinct decoded images without freezing authored frames',native,async t=>{
  const {render,output}=await fixture(t,{width:1920,height:1080,fps:60,duration:1},
    `<!doctype html><style>body{background:#111;margin:0}b{display:block;color:white;font:48px monospace}</style>
    <b>4K60</b><script>window.pixeloopFrame=t=>document.querySelector("b").style.transform="translateX("+t*1600+"px)"</script>`);
  const start=Date.now();
  const checks=await render({scale:2,quality:'high',workers:'auto'});
  const elapsedMs=Date.now()-start;
  assert.equal(checks.stillFrames,undefined);
  assert.equal(checks.frames,60);
  const outputHashes=ff(['-i',output,'-vf','crop=3840:128:0:0','-f','framemd5','pipe:1']).toString();
  const hashes=outputHashes.split('\n').filter(line=>line&&!line.startsWith('#')).map(line=>line.split(',').at(-1).trim());
  assert.equal(new Set(hashes).size,60);
  t.diagnostic(JSON.stringify({...checks,elapsedMs,distinctFrames:new Set(hashes).size}));
});

test('inspection and delivery both reject facts hidden only at DPR 2',native,async t=>{
  const {root,render}=await fixture(t,{fps:4,duration:1,facts:{name:'visible'},factChecks:[{at:0,key:'name',marker:'name'}]},
    `<!doctype html><style>@media(min-resolution:2dppx){b{display:none}}</style>
    <b data-pixeloop-fact="name">visible</b><script>window.pixeloopFrame=()=>{}</script>`);
  const inspect=scale=>inspectComposition({root,scale,times:[0],saveImage:async()=>''});
  assert.equal((await inspect(1)).issues.some(i=>i.kind==='fact'),false);
  assert.equal((await inspect(2)).issues.some(i=>i.kind==='fact'),true);
  await assert.rejects(render({scale:2}),/没有可见证据/);
});

test('high quality retains more fine text detail than the standard JPEG path',native,async t=>{
  const {root,dir,output,render}=await fixture(t,{fps:5,duration:1},
    `<!doctype html><style>body{margin:0;font:13px/16px monospace;color:white;background:black}</style>
    ${'Q1 | Film 4K60 • 标题字幕 0123456789<br>'.repeat(10)}<script>window.pixeloopFrame=()=>{}</script>`);
  const reference=join(dir,'text.png');
  await withCompositionPage({root,film:await readTimeline(root),ffmpeg},async({call,evaluate})=>{
    await evaluate('window.pixeloopCapture(0)');
    const {data}=await call('Page.captureScreenshot',{format:'png',fromSurface:true});
    await writeFile(reference,Buffer.from(data,'base64'));
  });
  const gray=path=>ff(['-i',path,'-frames:v','1','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1']);
  const baseline=gray(reference);
  const errors={};
  for(const quality of ['standard','high']){
    await render({quality,reviewRange:{first:0,end:1}});
    const pixels=gray(output);
    assert.equal(pixels.length,baseline.length);
    errors[quality]=Math.sqrt(pixels.reduce((sum,p,i)=>sum+(p-baseline[i])**2,0)/pixels.length);
  }
  t.diagnostic(JSON.stringify({textLumaRMSE:errors}));
  assert.ok(errors.high<errors.standard);
});

test('spectrum uses placed, trimmed tracks; broadcast measures decoded AAC and corrects transient peaks',native,async t=>{
  const audio=[{src:'tone.wav',gain:0},{src:'tone.wav',start:.5,offset:.5,duration:1,gain:1}];
  const {root,render,output}=await fixture(t,{fps:10,duration:2,audio,scenes:title(20)});
  ff(['-f','lavfi','-i',`aevalsrc='if(lt(t,0.5),0,0.04*sin(2*PI*440*t)+if(between(t,0.9,0.904),0.8*sin(2*PI*9000*t),0))':s=48000:d=2`,join(root,'tone.wav')]);
  const film=await readTimeline(root);
  const html=await buildPreviewDocument(root,{timeline:film,ffmpeg});
  const spectrum=JSON.parse(/const _sp=(\[.*?\]),_fps=/.exec(html)[1]);
  assert.equal(spectrum[0][3],0);
  assert.ok(spectrum[5][3]>.01);
  assert.equal(spectrum[16][3],0);
  await withCompositionPage({root,film,ffmpeg},async({evaluate})=>{
    assert.deepEqual(await evaluate('[0,.5,1.6].map(t=>window.pixeloopAudioSpectrum(t))'),[spectrum[0],spectrum[5],spectrum[16]]);
  });
  const {loudnessReport:report}=await render({audio:'required',loudness:'broadcast'});
  t.diagnostic(JSON.stringify(report));
  assert.ok(report.corrections>0);
  assert.ok(report.truePeakDbtp<=-1.5);
  assert.ok(Math.abs(report.lufs+14)<=.5);
  const {stderr,status}=spawnSync(ffmpeg,['-hide_banner','-nostats','-i',output,'-map','0:a:0',
    '-af','ebur128=peak=true:framelog=verbose','-f','null','-'],{encoding:'utf8'});
  assert.equal(status,0,stderr);
  const summary=stderr.slice(stderr.lastIndexOf('Integrated loudness:'));
  const measured=[Number(/\bI:\s*(-?[\d.]+) LUFS/.exec(summary)?.[1]),Number(/Peak:\s*(-?[\d.]+) dBFS/.exec(summary)?.[1])];
  assert.ok(Math.abs(measured[0]-report.lufs)<.2&&Math.abs(measured[1]-report.truePeakDbtp)<.2,summary);
});

test('the encoded hold advances each automatically composed caption page',native,async t=>{
  const caption='第一杯水的温度是 3.5 ℃，第二杯水的温度是 8.5 ℃。两杯水放在同一个房间，最后会接近同一个温度。';
  const scenes=[{...title(288)[0],caption}];
  const {root,output,render}=await fixture(t,{fps:24,duration:12,width:360,height:640,scenes});
  const film=await readTimeline(root);
  const pages=film.scenePlan.scenes[0].captionPages;
  assert.equal(pages.length,3);
  assert.deepEqual(stillRanges(film),pages.map(p=>({start:p.startFrame,end:p.endFrame})));
  const result=await render();
  assert.equal(result.stillFrames,288-pages.length);
  const read=frame=>ff(['-ss',String(frame/24),'-i',output,'-frames:v','1','-vf','crop=360:160:0:480','-pix_fmt','gray','-f','rawvideo','pipe:1']);
  const difference=(a,b)=>a.reduce((sum,v,i)=>sum+Number(Math.abs(v-b[i])>40),0);
  for(const {startFrame:f} of pages.slice(1)){
    const next=read(f);
    assert.equal(next.length,360*160);
    assert.ok(difference(read(f-1),next)>100);
    assert.ok(difference(read(f+1),next)<50);
  }
  assert.equal(buildJianYingDraft({film}).captionCount,3);
  const clean=await fixture(t,{fps:24,duration:12,width:360,height:640,scenes:title(288)});
  await clean.render();
  const plate=await render({audioMixMode:'plate'});
  assert.equal(plate.audio,false);
  const pixels=path=>ff(['-i',path,'-vf',`select='${pages.map(p=>`eq(n,${p.startFrame})`).join('+')}'`,
    '-fps_mode','passthrough','-pix_fmt','gray','-f','rawvideo','pipe:1']);
  const actual=pixels(output);
  assert.equal(actual.length,3*360*640);
  assert.ok(actual.equals(pixels(clean.output)),'底片的每个分页起点都应与无字幕对照逐像素相同');
});

test('a measured short keeps its geometry, unit and answer across backward seeks',native,async t=>{
  const {planCreative}=await import('../runtime/creative-project.mjs');
  const {verifyCharts}=await import('../runtime/composition-picture.mjs');
  for(const [width,height,aspectRatio] of [[360,640,'9:16'],[640,360,'16:9'],[360,450,'4:5']]){
    const {scenes,brand}=planCreative({kind:'film',title:'测量',aspectRatio,
      brief:'做一条12秒科普短视频，哪条更长？甲：0厘米，乙：6厘米，丙：9厘米。丙比乙长3厘米。'});
    const {root}=await fixture(t,{scenes,brand,width,height,fps:30,duration:12});
    const film=await readTimeline(root);
    const [question,chart]=film.scenePlan.scenes;
    assert.equal(question.study.phase,'question');
    await withCompositionPage({root,film,ffmpeg},async({evaluate,call})=>{
      const errors=[];
      const rows=await verifyCharts(film,evaluate,i=>errors.push(i));
      assert.deepEqual(errors,[]);
      assert.deepEqual(rows.map(chart=>chart.rows.map(r=>r.value)),[[0,6,9],[0,6,9]]);
      const seek=frame=>evaluate('(async()=>{await window.pixeloopCapture('+frame+'/30);'+
        'const active=[...document.querySelectorAll("article")].find(a=>getComputedStyle(a).visibility==="visible");'+
        'return [...active.querySelectorAll(".pl-value")].filter(e=>Number(getComputedStyle(e).opacity)>.95).map(e=>e.textContent)})()');
      const show=chart.startFrame+chart.entry.enterFrames;
      assert.deepEqual(await seek(show),['0 厘米']);
      assert.deepEqual(await seek(0),[]);
      assert.deepEqual(await seek(359),['0 厘米','6 厘米','9 厘米']);
      assert.deepEqual(await seek(show),['0 厘米']);
      await evaluate('const style=document.createElement("style");style.textContent="article.chart .pl-glass {height:30% !important}";document.head.append(style);true');
      await verifyCharts(film,evaluate,i=>errors.push(i));
      assert.ok(errors.some(issue=>issue.kind==='chart'),'distorted chart bars should fail verification');
      if(aspectRatio==='9:16'){
        // The standalone player installs the same renderer on an XHTML adapter.
        const {makeSvgStory}=await import('../runtime/composition-svg-story.mjs');
        const story=await makeSvgStory(root,film,'Measurements',{proceduralAudio:false,ffmpeg});
        await writeFile(join(root,'study.svg'),story.content);
        await openSvgStory({ call, evaluate }, 'study.svg');
        assert.deepEqual(await evaluate(`(async()=>{
          await window.pixeloopSvgSeek(11.9);
          return [...document.querySelectorAll('.pl-study:last-of-type .pl-value')].map(e=>e.textContent);
        })()`),['0 厘米','6 厘米','9 厘米']);
      }
    });
  }
});

test('caption visibility is remeasured after a stale compositor read and the original styling is restored',native,async t=>{
  const {measureCaptionInk}=await import('../runtime/composition-picture.mjs');
  const html='<!doctype html><body style="margin:0;background:black"><div style="color:white;font:40px sans-serif" data-pixeloop-caption>Visible</div><script>window.pixeloopFrame=()=>{}</script>';
  const {root}=await fixture(t,{fps:24,duration:2},html);
  const film=await readTimeline(root);
  await withCompositionPage({root,film,chromium:availableChromium()},async({call,evaluate})=>{
    const style="document.querySelector('[data-pixeloop-caption]').getAttribute('style')";
    const before=await evaluate(style);
    let first,shots=0;
    const stale=async(method,params)=>{
      if(method!=='Page.captureScreenshot')return call(method,params);
      shots++;
      if(shots===2)return first;
      const value=await call(method,params);
      first??=value;
      return value;
    };
    const bounds={x:0,y:0,width:240,height:70};
    assert.equal((await measureCaptionInk(stale,evaluate,bounds,true)).visible,true);
    assert.equal(shots,4);
    assert.equal(await evaluate(style),before);
    await evaluate("document.querySelector('[data-pixeloop-caption]').style.color='black'");
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))');
    assert.equal((await measureCaptionInk(call,evaluate,bounds,true)).visible,false);
  });
});
