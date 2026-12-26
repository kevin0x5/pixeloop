import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {after,test} from 'node:test';
import {
  availableChromium,closeCompositionBrowsers,enableTransparentCapture,mediaFrame,motionBlurFilter,
  normalizeMotionBlur,readTimeline,renderComposition,renderTransparentVideo,serveComposition,withCompositionPage,
} from '../runtime/composition-render.mjs';
import {lintComposition} from '../runtime/composition-lint.mjs';

const ffmpeg=process.env.PIXELOOP_FFMPEG??'ffmpeg';
const ffprobe=process.env.PIXELOOP_FFPROBE??'ffprobe';
const media={skip:spawnSync(ffmpeg,['-version'],{stdio:'ignore'}).status!==0};
const native={skip:media.skip||process.env.PIXELOOP_TEST_NATIVE!=='1'};
const defaults={width:128,height:72,fps:24,duration:3};
const render=(root,output,options)=>renderComposition({
  root,output,chromium:availableChromium(),ffmpeg,ffprobe,workers:1,audio:'silent',...options,
});
const alpha=(root,output,options)=>renderTransparentVideo({root,output,chromium:availableChromium(),ffmpeg,ffprobe,audio:'silent',...options});
const ff=(args,options={})=>execFileSync(ffmpeg,['-nostdin','-v','error',...args],{maxBuffer:2**22,...options});

after(()=>closeCompositionBrowsers());

async function project(run) {
  const root=await mkdtemp(join(tmpdir(),'pixeloop-review-renderer-'));
  try {
    await run(root,async (film,html)=>{
      await writeFile(join(root,'composition.json'),JSON.stringify({...defaults,...film}));
      if(html!==undefined)await writeFile(join(root,'index.html'),html);
    });
  }finally{await rm(root,{recursive:true,force:true});}
}

function frameHashes(path) {
  const raw=ff(['-i',path,'-map','0:v:0','-f','framemd5','pipe:1'],{encoding:'utf8'});
  return raw.split('\n').filter(line=>line&&!line.startsWith('#')).map(line=>line.split(',').at(-1).trim());
}

function pictureClock(path) {
  const {frames,streams:[format]}=JSON.parse(execFileSync(ffprobe,['-v','error','-select_streams','v:0',
    '-show_frames','-show_streams','-show_entries','frame=best_effort_timestamp:stream=time_base,pix_fmt,color_range,color_space',
    '-of','json',path],{encoding:'utf8'}));
  return {format,timestamps:frames.map(frame=>frame.best_effort_timestamp)};
}

function integratedLoudness(path) {
  const r=spawnSync(ffmpeg,['-nostdin','-hide_banner','-i',path,'-map','0:a:0','-af','ebur128','-f','null','-'],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  return Number(/\bI:\s*(-?[\d.]+)\s+LUFS/.exec(r.stderr.slice(r.stderr.lastIndexOf('Integrated loudness:')))?.[1]);
}

test('normalizes motion blur inputs and exports the offline media seeker',()=>{
  const standard={samples:4,shutterAngle:180};
  assert.deepEqual(normalizeMotionBlur(true),standard);
  assert.deepEqual(normalizeMotionBlur('on'),standard);
  for(const off of [false,null,undefined,'off'])assert.equal(normalizeMotionBlur(off),null);
  assert.deepEqual(normalizeMotionBlur({samples:9,shutterAngle:25}),{samples:8,shutterAngle:45});
  assert.match(mediaFrame,/pixeloopCue/);
});

test('tmix selects the end of each isolated two-sample group',media,()=>{
  const input=Buffer.concat([28,84,148,212].map(value=>Buffer.alloc(16,value)));
  const frames=ff(['-f','rawvideo','-pixel_format','gray','-video_size','4x4','-framerate','4','-i','pipe:0',
    '-vf',motionBlurFilter(2,2),'-r','2','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],{input});
  assert.deepEqual(frames,Buffer.concat([Buffer.alloc(16,56),Buffer.alloc(16,180)]));
});

test('JPEG and PNG capture produce video-range H.264 without crushing warm paper or deep shadows',native,()=>project(async(root,save)=>{
  const colors=[[246,243,238],[18,22,29],[46,140,120],[223,108,61]];
  await save({duration:1,fps:4},`<!doctype html><style>body{margin:0;display:flex}i{width:25vw;height:100vh}</style>
    ${colors.map(rgb=>`<i style="background:rgb(${rgb})"></i>`).join('')}
    <script>window.pixeloopFrame=()=>{}</script>`);
  for(const quality of ['draft','standard','high']){
    const output=join(root,quality+'.mp4');
    await render(root,output,{quality});
    const {format}=pictureClock(output);
    assert.equal(format.color_range,'tv');
    assert.equal(format.color_space,'bt709');
    const rgb=ff(['-i',output,'-frames:v','1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
    for(const [i,expected] of colors.entries()){
      const at=(36*128+i*32+16)*3;
      const actual=rgb.subarray(at,at+3);
      assert.ok(expected.every((v,k)=>Math.abs(actual[k]-v)<=8),`${quality}: ${expected} → ${[...actual]}`);
    }
  }
}));

test('the live preview scrubs CSS animations without an authored frame callback',native,()=>project(async(root,save)=>{
  await save({},`<!doctype html><style>
    #moving{width:24px;height:24px;background:#d65;animation:travel 3s linear both}
    @keyframes travel{to{transform:translateX(60px)}}
  </style><div id="moving"></div>`);
  assert.equal((await lintComposition(root)).ok,true);
  const film=await readTimeline(root),preview=await serveComposition(root,{timeline:film,preview:true});
  try{
    await withCompositionPage({root,film,signal:AbortSignal.timeout(20_000)},async({call,evaluate})=>{
      await call('Fetch.disable');
      await call('Page.navigate',{url:preview.url});
      const positions=await evaluate(`(async()=>{
        const raf=()=>new Promise(requestAnimationFrame);
        for(let i=0;i<60&&(!document.querySelector('[aria-label="播放位置"]')||typeof window.pixeloopFrame!=='function');i++)await raf();
        const slider=document.querySelector('[aria-label="播放位置"]'),item=document.getElementById('moving');
        const x=()=>new DOMMatrix(getComputedStyle(item).transform).m41;
        const start=x();
        slider.value='1.5';slider.dispatchEvent(new Event('input'));
        for(let i=0;i<60&&x()<29;i++)await raf();
        const middle=x();
        slider.value='0';slider.dispatchEvent(new Event('input'));
        for(let i=0;i<60&&x()>=1;i++)await raf();
        return [start,middle,x()];
      })()`);
      assert.deepEqual(positions,[0,30,0]);
    });
  }finally{preview.close();}
}));

test('remuxing a prior picture applies the same broadcast loudness as a fresh encode',native,()=>project(async(root,save)=>{
  ff(['-f','lavfi','-i','sine=frequency=700:sample_rate=48000:duration=3','-c:a','pcm_s16le',join(root,'tone.wav')]);
  await save({fps:6,audio:[{src:'tone.wav',gain:.14}]},
    '<!doctype html><style>body{background:#304060}i{display:block;width:40px;height:40px;background:#eda}</style><i></i>'+
    '<script>window.pixeloopFrame=t=>document.querySelector("i").style.transform="translateX("+t*12+"px)"</script>');
  const off=join(root,'off.mp4'),remux=join(root,'remux.mp4'),fresh=join(root,'fresh.mp4');
  await render(root,off,{audio:'required'});
  const reused=await render(root,remux,{videoSource:off,audio:'required',loudness:'broadcast'});
  await render(root,fresh,{audio:'required',loudness:'broadcast'});
  assert.equal(reused.videoReused,true);
  assert.equal(reused.encoder,'libx264');
  assert.deepEqual(frameHashes(remux),frameHashes(off));
  const broadcast=integratedLoudness(remux);
  assert.ok(broadcast>integratedLoudness(off)+8);
  assert.ok(Math.abs(broadcast+14)<=1);
  assert.ok(Math.abs(broadcast-integratedLoudness(fresh))<=.1);
}));

test('CSS-only full and dirty shards share capture setup; reused YUV pixels are exact',native,()=>project(async(root,save)=>{
  // The animation is absolute and the color edit is wholly inside non-keyframe
  // boundaries. Checking both sides detects lossy or off-by-one "reuse".
  const first=11,end=60,frames=72;
  const html=color=>`<!doctype html><head><style>
    body{margin:0;background:linear-gradient(137deg,#223058,#812652)}
    img{position:absolute;top:3px;left:2px}
    .move{position:absolute;left:8px;top:12px;width:40px;height:42px;background:repeating-linear-gradient(45deg,#161716 0 2px,#e6a10f 2px 6px);
      animation:move 3s linear both}
    @keyframes move{to{transform:translate(72px,14px) rotate(106deg)}}
    .edit{position:absolute;left:66px;top:21px;width:50px;height:32px;background:${color};animation:edit 3s steps(1,end) both}
    @keyframes edit{0%{opacity:0}${(first-.25)/frames*100}%{opacity:1}${(end-.25)/frames*100}%,100%{opacity:0}}
    </style></head><body><img src="pin.svg"><div class="move"></div><div class="edit"></div></body>`;
  await writeFile(join(root,'pin.svg'),'<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="6" fill="cyan"/></svg>');
  await save({},html('#f4ba24'));
  const source=join(root,'baseline.mp4');
  const baseline=await render(root,source,{workers:2});
  assert.equal(baseline.workers,2);
  const original=frameHashes(source);
  assert.equal(original.length,frames);
  assert.ok(new Set(original).size>60);
  const clock=pictureClock(source);
  assert.equal(clock.format.time_base,'1/24000');
  assert.deepEqual(clock.timestamps,Array.from({length:frames},(_,i)=>i*1000));
  const editedPixel=path=>ff(['-i',path,'-vf',"select='eq(n,36)',crop=4:4:100:28,scale=2:2:flags=area,format=rgb24",
    '-frames:v','1','-threads','1','-f','rawvideo','pipe:1']);
  const [,beforeGreen,beforeBlue]=editedPixel(source);
  assert.ok(beforeGreen>beforeBlue+90,'baseline patch is yellow');
  await save({},html('#d620ba'));
  for(const workers of [1,2]){
    const output=join(root,`incremental-${workers}.mp4`);
    const checks=await render(root,output,{workers,incremental:{source,dirtyRanges:[[first,end]]}});
    assert.deepEqual(checks.incremental,{reusedFrames:frames-(end-first),renderedFrames:end-first,workers});
    assert.equal(checks.workers,workers);
    assert.equal(checks.codec,'h264');
    const pixels=frameHashes(output);
    assert.equal(pixels.length,frames);
    assert.deepEqual(pictureClock(output),clock);
    assert.deepEqual(pixels.slice(0,first),original.slice(0,first));
    assert.deepEqual(pixels.slice(end),original.slice(end));
    assert.ok(pixels.slice(first,end).every((hash,i)=>hash!==original[first+i]));
    const [,afterGreen,afterBlue]=editedPixel(output);
    assert.ok(afterBlue>afterGreen+90,'redrawn patch is magenta');
  }
}));

test('a failed parallel shard unwinds and a later capture can reuse the browser',native,()=>project(async(root,save)=>{
  await save({},`<!doctype html><body style="background:#351"><script>window.pixeloopFrame=t=>{
    if(t===0)throw new Error('ordinary frame callback failed');
    document.body.style.opacity=String(1-t*.1);
  }</script></body>`);
  const range={first:0,end:60};
  await assert.rejects(render(root,join(root,'failed.mp4'),{workers:2,reviewRange:range}),/ordinary frame callback failed/);
  await save({},'<!doctype html><body><script>window.pixeloopFrame=()=>{}</script></body>');
  assert.equal((await render(root,join(root,'retry.mp4'),{reviewRange:{first:0,end:2}})).frames,2);
}));

test('video blur uses within-frame subframes, preserves the off clock, and rejects integer replay',native,()=>project(async(root,save)=>{
  const film={width:64,height:32,fps:4,duration:1};
  const html=`<!doctype html><body><script>window.pixeloopFrame=t=>{
    const frame=Math.floor(t*4), high=window.__pixeloopSubframeCapture&&t*4-frame>.5;
    const val=(frame%2?145:25)+(high?70:0);
    document.body.style.background='rgb('+val+','+val+','+val+')';
  }</script></body>`;
  await save(film,html);
  const range={first:0,end:2},plain=join(root,'plain.mp4'),blur=join(root,'blur.mp4');
  await render(root,plain,{reviewRange:range,motionBlur:'off'});
  assert.equal((await render(root,blur,{reviewRange:range,motionBlur:{samples:2,shutterAngle:360}})).frames,2);
  const light=path=>ff(['-i',path,'-vf','scale=2:2:flags=area,format=rgb24','-threads','1','-f','rawvideo','pipe:1']).filter((_,i)=>i%12===0);
  for(const [path,expected] of [[plain,[25,145]],[blur,[60,180]]]){
    const values=light(path);
    assert.equal(values.length,2);
    expected.forEach((value,i)=>assert.ok(Math.abs(values[i]-value)<=8,`${path}: ${values[i]} != ${value}`));
  }
  await save({...film,frameMode:'replay'},html);
  await assert.rejects(render(root,join(root,'replay.mp4'),{motionBlur:true}),/replay.*运动模糊/);
}));

test('generated stage backdrops are cleared and both video codecs carry decoded alpha',native,()=>project(async(root,save)=>{
  await save({width:320,height:180,fps:4,duration:1,scenes:[{id:'brand',title:'ALPHA',frames:4,layout:'title'}]});
  const film=await readTimeline(root);
  await withCompositionPage({root,film},async page=>{
    const article=`getComputedStyle(document.querySelector('article')).backgroundImage`;
    const original=await page.evaluate(article);
    assert.notEqual(original,'none');
    const restore=await enableTransparentCapture(page);
    try {
      await page.evaluate('window.pixeloopCapture(0)');
      assert.equal(await page.evaluate(article),'none');
      assert.equal(await page.evaluate(`getComputedStyle(document.querySelector('#stage'),'::after').content`),'none');
      assert.equal(await page.evaluate(`document.querySelector('h1').textContent`),'ALPHA');
    } finally {await restore();}
    assert.equal(await page.evaluate(article),original);
    assert.notEqual(await page.evaluate(`getComputedStyle(document.querySelector('#stage'),'::after').content`),'none');
  });
  for(const [codec,ext,decoder] of [['webm-alpha','webm',['-c:v','libvpx-vp9']],['prores4444','mov',[]]]){
    const output=join(root,'alpha.'+ext);
    const checks=await alpha(root,output,{codec});
    assert.equal(checks.hasAlpha,true);
    assert.equal(checks.frames,4);
    assert.match(checks.pixFmt,/^yuva/);
    const rgba=ff([...decoder,'-i',output,'-frames:v','1','-pix_fmt','rgba','-threads','1','-f','rawvideo','pipe:1']);
    assert.equal(rgba[3],0,'the corner must be transparent');
    assert.ok(rgba.filter((value,i)=>i%4===3&&value>128).length>=20,`${codec}: the title must remain in the alpha matte`);
  }
}));

test('alpha export examines later frames and rejects fully opaque or hardware-required WebM',native,()=>project(async(root,save)=>{
  const html=late=>`<!doctype html><body style="margin:0"><canvas width="128" height="72"></canvas>
    <script>window.pixeloopFrame=t=>{const c=document.querySelector('canvas').getContext('2d');
      c.clearRect(0,0,128,72);
      if(${late}&&t>=.75)c.fillRect(20,20,20,20);else c.fillRect(0,0,128,72);
    }</script>`;
  await save({fps:4,duration:1},html(false));
  const file=join(root,'opaque.webm');
  await assert.rejects(alpha(root,file,{codec:'webm-alpha'}),/全不透明/);
  await assert.rejects(stat(file),{code:'ENOENT'});
  await assert.rejects(alpha(root,file,{codec:'webm-alpha',hardwareAcceleration:'required'}),/硬件编码器/);

  await save({fps:4,duration:1},html(true));
  const late=join(root,'late.webm');
  assert.equal((await alpha(root,late,{codec:'webm-alpha'})).frames,4);
  const matte=ff(['-c:v','libvpx-vp9','-i',late,'-vf','alphaextract','-threads','1','-f','rawvideo','pipe:1']);
  assert.equal(matte[0],255);
  assert.equal(matte[3*128*72],0);
}));

test('ProRes if-possible falls back on a failed hardware encoder but required does not',
  {skip:native.skip||process.platform!=='darwin'},()=>project(async(root,save)=>{
    await save({fps:3,duration:1},'<!doctype html><body style="background:#123"><b>Overlay</b><script>window.pixeloopFrame=()=>{}</script>');
    const wrapper=join(root,'test-ffmpeg');
    await writeFile(wrapper,`#!/usr/bin/env node
      const {spawnSync}=require('node:child_process'),args=process.argv.slice(2);
      if(args.includes('-encoders')){console.log(' V..... prores_videotoolbox');process.exit(0);}
      if(args.includes('prores_videotoolbox')){console.error('test hardware encoder unavailable');process.exit(2);}
      process.exit(spawnSync(${JSON.stringify(ffmpeg)},args,{stdio:'inherit'}).status??1);
    `,{mode:0o700});
    const file=join(root,'fallback.mov'),must=join(root,'required.mov');
    const actual=await alpha(root,file,{ffmpeg:wrapper,hardwareAcceleration:'if-possible'});
    assert.equal(actual.encoder,'prores_ks');
    assert.equal(actual.hasAlpha,true);
    await assert.rejects(alpha(root,must,{ffmpeg:wrapper,hardwareAcceleration:'required'}),/test hardware encoder unavailable/);
    await assert.rejects(stat(must),{code:'ENOENT'});
  }));
