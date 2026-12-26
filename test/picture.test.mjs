import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {availableChromium,inspectComposition,readTimeline,renderComposition} from '../runtime/composition-render.mjs';
import {verifyCharts} from '../runtime/composition-picture.mjs';
import {systemFontAssets} from '../runtime/composition-picture-cache.mjs';

test('optional fonts invalidate old pictures on install, replacement and removal',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-fonts-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const folder=join(root,'com_apple_MobileAsset_Font7','example.asset','AssetData');
  const empty=await systemFontAssets(root);
  await mkdir(folder,{recursive:true});
  await writeFile(join(folder,'Info.plist'),'changed');
  assert.equal(await systemFontAssets(root),empty);
  const font=join(folder,'Demo.ttc');
  await writeFile(font,'first');
  const first=await systemFontAssets(root);
  assert.notEqual(first,empty);
  assert.equal(await systemFontAssets(root),first);
  await writeFile(font,'second');
  assert.notEqual(await systemFontAssets(root),first);
  await rm(font);
  assert.equal(await systemFontAssets(root),empty);
});

const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};
const clock={width:640,height:360,duration:2,fps:24};

async function withProject(run) {
  const root=await mkdtemp(join(tmpdir(),'pixeloop-picture-test-'));
  try {
    await run(root,async(composition,html)=>{
      await writeFile(join(root,'composition.json'),JSON.stringify({...clock,...composition}));
      if(html)await writeFile(join(root,'index.html'),html);
    });
  } finally {
    await rm(root,{recursive:true,force:true});
  }
}

const inspect=root=>inspectComposition({root,chromium:availableChromium(),times:[1],saveImage:async()=>null});

test('图表使用共用零点、尺度和单位，自测能拒绝跑到零线另一侧的数值',native,()=>withProject(async(root,save)=>{
  const values=[{label:'北站',value:-20},{label:'南站',value:20},{label:'西站',value:0}];
  const scene={id:'net',title:'各站净变化',frames:48,layout:'chart',values,chart:{unit:'辆',domain:[-40,40]}};
  await save({scenes:[scene]});
  const film=await readTimeline(root);
  const report=await inspect(root);
  assert.deepEqual(report.issues,[]);
  const [decrease,increase,zero]=report.chartReview[0].rows;
  // Separate DOM boxes can round the shared coordinate by a Blink layout
  // unit (1/64 CSS px). Allow at most two units, well below a visible shift.
  const sameCoordinate=(a,b)=>assert.ok(Math.abs(a-b)<=1/32,`${a} and ${b} must share the same chart coordinate`);
  sameCoordinate(decrease.end,decrease.zero);
  sameCoordinate(increase.start,increase.zero);
  sameCoordinate(zero.start,zero.end);
  assert.ok(Math.abs(decrease.zero-decrease.start-(increase.end-increase.zero))<.1);
  assert.ok(increase.end-increase.zero>50);
  const falseReading=values.map(({label,value})=>({left:0,width:100,start:50,end:50+Math.abs(value)*1.25,
    zero:50,label,shown:String(value)+' 辆'}));
  const issues=[];
  await verifyCharts(film,async()=>falseReading,issue=>issues.push(issue));
  assert.equal(issues[0].kind,'chart');
  await save({scenes:[{...scene,chart:{domain:[0,40]}}]});
  await assert.rejects(readTimeline(root),/坐标范围/);
  const start={...scene,frames:24,values:values.map((row,i)=>({...row,id:'station-'+i}))};
  const end={...start,id:'later',title:'归还后',chart:{unit:'辆',transitionFrames:12},
    values:[{...start.values[1],value:-5},{...start.values[0],value:30},start.values[2]]};
  await save({scenes:[start,end]});
  const sorted=await inspect(root);
  assert.deepEqual(sorted.issues,[]);
  assert.deepEqual(sorted.chartReview[1].domain,[-40,40]);
  assert.deepEqual(sorted.chartReview[1].movement,[{id:'station-1',matched:true},{id:'station-0',matched:true},{id:'station-2',matched:true}]);
  const skewed={...start,values:[{id:'a',label:'港岛',value:-8},{id:'b',label:'九龙',value:17}]};
  await save({width:1280,height:720,scenes:[skewed,{...skewed,id:'next',chart:{unit:'辆',transitionFrames:9},
    values:[{id:'b',label:'九龙',value:6},{id:'a',label:'港岛',value:11}]}]});
  assert.deepEqual((await inspect(root)).issues,[]);
}));

test('字幕在实际背景上显示字形，字幕底板、描边与遮挡都参与取证',native,()=>withProject(async(root,save)=>{
  const text='下一站在前面';
  const composition={captionChecks:{minFontSize:20,cues:[{start:0,end:2,text}]}};
  const html=(ink,extra='')=>'<!doctype html><html><head><style>body{background:#101010}p{position:absolute;bottom:22px;left:55px;background:#121212;color:'+ink+';font:36px system-ui;'+extra+'}</style></head>'+
    '<body><p data-pixeloop-caption>'+text+'</p><script>window.pixeloopFrame=()=>{}</script></body></html>';
  await save(composition,html('#121212'));
  const bad=await inspect(root);
  assert.equal(bad.issues.filter(item=>item.kind==='caption').length,3);
  assert.ok(bad.captionReview.inkSamples.every(sample=>!sample.visible));
  await assert.rejects(renderComposition({root,chromium:availableChromium(),ffmpeg:'ffmpeg',ffprobe:'ffprobe',
    audio:'silent',output:join(root,'blocked.mp4')}),/看不见字幕/);
  await save(composition,html('#121212','-webkit-text-stroke:1.6px white'));
  const outlined=await inspect(root);
  assert.deepEqual(outlined.issues,[]);
  assert.ok(outlined.captionReview.inkSamples.every(sample=>sample.contrast3>10));
  await save(composition,html('white','}p:after{content:"";position:absolute;inset:0;background:#121212'));
  const covered=await inspect(root);
  assert.ok(covered.issues.some(issue=>issue.kind==='caption'));
}));

test('视频叠化使用双路解码画面并检查出镜余量；停帧复用出镜最后时刻',native,()=>withProject(async(root,save)=>{
  await mkdir(join(root,'assets'));
  for(const [name,duration] of [['red',2],['blue',1],['green',1]])
    execFileSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=c='+name+':s=80x80:r=24:d='+duration,
      '-c:v','libvpx-vp9','-pix_fmt','yuv420p',join(root,'assets',name+'.webm')]);
  const first={id:'opening',title:'开头',frames:24,layout:'presenter',asset:'assets/red.webm'};
  const second={id:'arrival',title:'终点',frames:24,layout:'presenter',asset:'assets/blue.webm',transition:'blend'};
  const saveScenes=(a,b)=>save({width:320,height:180,scenes:[a,b]});
  await saveScenes(first,second);
  const report=await inspect(root);
  const seam=report.continuity.find(item=>item.type==='blend');
  assert.deepEqual(report.issues,[]);
  assert.ok(seam.samples.every(item=>item.matched));
  assert.ok(seam.samples[2].outgoing.media.sourceTime>1);
  const output=join(root,'review.mp4');
  await renderComposition({root,chromium:availableChromium(),ffmpeg:'ffmpeg',ffprobe:'ffprobe',audio:'silent',output});
  const samples=execFileSync('ffmpeg',['-v','error','-i',output,'-vf','crop=8:8:228:86,scale=1:1:flags=area,format=rgb24','-f','rawvideo','pipe:1']);
  assert.ok(samples[24*3]>240 && samples[24*3+2]<10);
  assert.ok(Math.abs(samples[27*3]-127)<12 && Math.abs(samples[27*3+2]-127)<12);
  await saveScenes({...first,asset:'assets/green.webm'},{...second,blendTail:'source'});
  await assert.rejects(inspect(root),/余量不足/);
  await saveScenes({...first,asset:'assets/green.webm'},{...second,blendTail:'hold'});
  const held=await inspect(root);
  assert.deepEqual(held.issues,[]);
  assert.equal(held.continuity[0].samples[1].outgoing.media.sourceTime,held.continuity[0].samples[2].outgoing.media.sourceTime);
}));
