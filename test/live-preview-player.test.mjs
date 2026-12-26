import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  buildPreviewDocument, closeCompositionBrowsers, readTimeline, serveComposition, withCompositionPage,
} from '../runtime/composition-render.mjs';

const ffmpeg = process.env.PIXELOOP_FFMPEG ?? 'ffmpeg';
const assetUrlFor = path => '/desktop?route=' + encodeURIComponent('/preview-asset/' + path);
async function fixture(t, html, audio = []) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-player-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'index.html'), html);
  await writeFile(join(root, 'composition.json'), JSON.stringify({width:640,height:360,duration:4,fps:30,audio}));
  if (audio.length) execFileSync(ffmpeg, ['-nostdin','-v','error','-f','lavfi','-i','sine=frequency=620:duration=5',join(root,audio[0].src)]);
  return {root, timeline:await readTimeline(root)};
}

test('direct and hosted preview share setup, capture omits controls, desktop maps resources once', async t => {
  const {root,timeline} = await fixture(t, `<!doctype html><head>
    <style>.texture{background:url("./assets/条 纹.png")}</style></head>
    <body><img src="./assets/%E6%9D%A1%20%E7%BA%B9.png"><video poster="assets/cover.jpg"></video>
    <img src="/already/absolute"><svg><use href="#icon"/></svg>
    <script>const example='src="assets/untouched.js"';window.pixeloopFrame=()=>{};</script></body>`);
  const preview = await serveComposition(root, {timeline,preview:true});
  const capture = await serveComposition(root, {timeline});
  t.after(() => {preview.close();capture.close();});
  assert.equal(await (await fetch(preview.url)).text(), await buildPreviewDocument(root,{timeline}));
  const captureHtml = await (await fetch(capture.url)).text();
  assert.match(captureHtml, /pixeloopDrawFrame/);
  assert.doesNotMatch(captureHtml, /pixeloop:time/);
  const proxy = await buildPreviewDocument(root, {timeline,assetUrlFor});
  assert.equal(proxy.split(assetUrlFor('assets/条 纹.png')).length - 1, 2);
  assert.ok(proxy.includes(`poster="${assetUrlFor('assets/cover.jpg')}"`));
  for (const literal of ['src="assets/untouched.js"', 'src="/already/absolute"', 'href="#icon"']) assert.ok(proxy.includes(literal));
});

// Measure samples after the real media element source and gain, not just the
// audio element's paused flag (a CORS-muted source still advances normally).
const child = `<!doctype html><body style="margin:0">
  <article data-pixeloop-scene="hero">
    <div data-pixeloop-edit="title"><span>title</span></div>
    <div data-pixeloop-edit="lines"><span>lines</span></div>
    <div data-pixeloop-edit="asset"><span>asset</span></div>
  </article>
  <style>article{display:flex}span{display:block;width:200px;height:120px}</style>
  <script>
    let audio, analyser, frame, busy;
    const gain = AudioContext.prototype.createGain, source = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createGain = function(){
      const node = gain.call(this);analyser = this.createAnalyser();node.connect(analyser);return node;
    };
    AudioContext.prototype.createMediaElementSource = function(el){audio = el;return source.call(this,el);};
    window.pixeloopFrame = async t => {
      if (busy) throw Error('overlapping draws');
      if (t === 3.5) throw Error('draw failed');
      busy = true;
      if (t === 2) await new Promise(r=>setTimeout(r,60));
      frame = t;
      busy = false;
    };
    if (parent !== window) {
      const image = new Image();image.src='./assets/dot.svg';
      Promise.all([image.decode(),fetch('assets/data.json').then(r=>r.json())]).then(([,json])=>{
        parent.postMessage({type:'assets',json,width:image.naturalWidth,controls:!!document.querySelector('[aria-label="播放位置"]')},'*');
      });
      function probe(){
        if (analyser && frame >= .5 && audio?.playbackRate === 1.5 && !audio.seeking) {
          const samples = new Float32Array(analyser.fftSize);
          analyser.getFloatTimeDomainData(samples);
          const peak = Math.max(...samples);
          if (peak > .01) {
            parent.postMessage({type:'audible',peak,frame,time:audio.currentTime,cors:audio.crossOrigin},'*');
            return;
          }
        }
        requestAnimationFrame(probe);
      }
      probe();
    }
  </script></body>`;

test('opaque iframe: real audio output, host-only controls, selection, seeks and error feedback',
  {skip:process.env.PIXELOOP_TEST_NATIVE !== '1'}, async t => {
    const src = 'assets/音 频.wav';
    const {root,timeline} = await fixture(t, child, [{src,start:.1,offset:.4,gain:.5}]);
    const document = await buildPreviewDocument(root,{timeline,ffmpeg,assetUrlFor});
    const wave = await readFile(join(root,src));
    const requests = [];
    const host = createServer((req,res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname === '/') return res.writeHead(200,{'Content-Type':'text/html'}).end(`<!doctype html>
        <style>*{margin:0;border:0;padding:0}iframe{display:block}button{width:100px;height:40px}</style>
        <script>const events=[];
          addEventListener('message',ev=>{if(ev.source===frames[0]) events.push({...ev.data,origin:ev.origin})});
          function send(type,data={}){frames[0].postMessage({type:'pixeloop:'+type,...data},'*');}
        </script>
        <button onclick="send('toggle')">play</button>
        <iframe sandbox="allow-scripts" allow="autoplay" width="320" height="180" src="/frame?proxy=1"></iframe>
        <iframe srcdoc="<script>function spoof(){parent.frames[0].postMessage({type:'pixeloop:seek',time:3},'*')}</script>"></iframe>`);
      if (url.pathname === '/frame') return res.writeHead(200,{
        'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':"sandbox allow-scripts; default-src 'none'; connect-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; media-src 'self'; img-src 'self'; base-uri 'none'",
      }).end(document);
      const path = url.searchParams.get('route');
      requests.push([path,req.headers.origin]);
      res.setHeader('Access-Control-Allow-Origin','null');
      if (path === '/preview-asset/'+src) {
        const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
        const from = Number(range?.[1] || 0), to = Number(range?.[2] || wave.length-1);
        if (range) res.setHeader('Content-Range',`bytes ${from}-${to}/${wave.length}`);
        return res.writeHead(range?206:200,{'Content-Type':'audio/wav','Accept-Ranges':'bytes','Content-Length':to-from+1}).end(wave.subarray(from,to+1));
      }
      if (path === '/preview-asset/assets/dot.svg') return res.writeHead(200,{'Content-Type':'image/svg+xml'}).end('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"/>');
      if (path === '/preview-asset/assets/data.json') return res.writeHead(200,{'Content-Type':'application/json'}).end('42');
      res.writeHead(404).end();
    });
    host.listen(0,'127.0.0.1');
    await once(host,'listening');
    t.after(() => {host.close();host.closeAllConnections();});
    t.after(closeCompositionBrowsers);
    await withCompositionPage({root,film:timeline,ffmpeg,signal:AbortSignal.timeout(25_000)}, async ({call,evaluate}) => {
      await call('Fetch.disable');
      await call('Page.navigate',{url:`http://127.0.0.1:${host.address().port}/`});
      const wait = predicate => evaluate(`(async()=>{
        for(let i=0;i<140;i++){
          if(typeof events!=='undefined' && (${predicate}))return events;
          await new Promise(r=>setTimeout(r,16));
        }
        throw Error(JSON.stringify([events.filter(e=>e.type!=='pixeloop:time'),events.slice(-2)]));
      })()`);
      const click = async (x,y) => {
        for(const type of ['mousePressed','mouseReleased']) await call('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
      };
      const initial = await wait(`document.readyState==='complete' && events.some(e=>e.type==='assets') && events.some(e=>e.type==='pixeloop:time')`);
      assert.deepEqual(initial.find(e=>e.type==='assets'),{type:'assets',json:42,width:12,controls:false,origin:'null'});
      assert.deepEqual(initial.find(e=>e.type==='pixeloop:time'),{type:'pixeloop:time',time:0,duration:4,playing:false,rate:1,origin:'null'});
      await evaluate(`frames[1].spoof();send('rate',{rate:1.5})`);
      const ready = await wait(`events.some(e=>e.rate===1.5)`);
      assert.equal(ready.at(-1).time,0);
      await click(25,20);
      const audible = (await wait(`events.some(e=>e.type==='audible')`)).find(e=>e.type==='audible');
      t.diagnostic(JSON.stringify(audible));
      assert.equal(audible.cors,'anonymous');
      assert.ok(Math.abs(audible.time - audible.frame - .3)<.15);
      assert.ok(requests.some(([path,origin])=>path==='/preview-asset/'+src && origin==='null'));
      for (const x of [50,150,250]) await click(x,65);
      const selected = await wait(`events.filter(e=>e.type==='pixeloop:select').length===3`);
      assert.deepEqual(selected.filter(e=>e.type==='pixeloop:select').map(e=>[e.sceneId,e.part]),[['hero','title'],['hero','lines'],['hero','asset']]);
      assert.equal(selected.filter(e=>e.type==='pixeloop:time').at(-1).playing,false);
      await evaluate(`send('seek',{time:2});send('seek',{time:1});send('seek',{time:2.5})`);
      const scrub = await wait(`events.at(-1)?.time===2.5`);
      assert.ok(!scrub.some(e=>e.type==='pixeloop:error'||e.time===2));
      await evaluate(`send('seek',{time:3.8});send('toggle');send('rate',{rate:1.25})`);
      const ended = await wait(`events.at(-1)?.time===119/30 && events.at(-1)?.playing===false`);
      assert.ok(ended.some(e=>e.playing && e.rate===1.25));
      await evaluate(`send('seek',{time:3.5})`);
      const failed = await wait(`events.at(-1)?.type==='pixeloop:error'`);
      assert.equal(failed.at(-1).message,'draw failed');
    });
  });

test('standalone bounded preview keeps narrow controls below the structured scene',
  {skip:process.env.PIXELOOP_TEST_NATIVE !== '1'}, async t => {
    const {root} = await fixture(t, '');
    await writeFile(join(root,'composition.json'), JSON.stringify({width:320,height:180,fps:30,duration:4,
      scenes:[{id:'intro',title:'Preview',layout:'title',motion:'hold',frames:120}]}));
    const film = await readTimeline(root);
    const preview = await serveComposition(root,{timeline:film,preview:true});
    t.after(()=>preview.close());
    t.after(closeCompositionBrowsers);
    await withCompositionPage({root,film,signal:AbortSignal.timeout(20_000)}, async ({call,evaluate})=>{
      await call('Fetch.disable');
      await call('Page.navigate',{url:preview.url+'?in=1&out=2'});
      const layout = await evaluate(`(async()=>{
        for(let i=0;i<120;i++){
          const slider=document.querySelector('[aria-label="播放位置"]');
          if(slider && document.readyState==='complete'){
            const frame=document.getElementById('stage').getBoundingClientRect();
            const controls=slider.parentElement.getBoundingClientRect();
            return {start:+slider.value,end:+slider.max,visible:slider.offsetWidth>0,
              fits:frame.width>0 && frame.bottom<=controls.top && controls.right<=innerWidth};
          }
          await new Promise(requestAnimationFrame);
        }
      })()`);
      assert.deepEqual(layout,{start:1,end:59/30,visible:true,fits:true});
    });
  });

test('自定义的 stage 使用工程分辨率，标题随预览宽度等比缩放',
  {skip:process.env.PIXELOOP_TEST_NATIVE !== '1'}, async t=>{
    const {root,timeline:film}=await fixture(t,'<!doctype html><body><div id="stage" style="position:absolute;inset:0"><span style="display:block;width:160px">产品</span></div><script>window.pixeloopFrame=()=>{};</script></body>');
    const preview=await serveComposition(root,{timeline:film,preview:true});
    t.after(()=>preview.close());
    t.after(closeCompositionBrowsers);
    await withCompositionPage({root,film,signal:AbortSignal.timeout(20_000)},async({call,evaluate})=>{
      await call('Fetch.disable');
      await call('Emulation.setDeviceMetricsOverride',{width:320,height:240,deviceScaleFactor:1,mobile:false});
      await call('Page.navigate',{url:preview.url});
      const ready=await evaluate(`(async()=>{
        for(let i=0;i<120;i++){
          const el=document.querySelector('#stage');
          if(el&&document.querySelector('[aria-label="播放位置"]')){
            const shown=el.getBoundingClientRect().width;
            return el.offsetWidth===640&&shown>0&&shown<=320&&Math.abs(el.firstChild.getBoundingClientRect().width/shown-.25)<.001;
          }
          await new Promise(requestAnimationFrame);
        }
      })()`);
      assert.equal(ready,true);
    });
  });
