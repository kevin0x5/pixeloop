// Exercise the shipped creative API, rendering, audio and decoding locally.
// The anonymous viewing sheet is intentionally separate from the answer key.
import assert from 'node:assert/strict';
import {randomInt} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {availableChromium,inspectComposition,readTimeline,renderComposition,closeCompositionBrowsers} from '../runtime/composition-render.mjs';
import {Renderer} from '../runtime/render.mjs';

const tasks=[
  ['协同检索','输入「便携电源」，关键词和语义检索同时召回，去重合并，再按相关性排序。片尾：免费试用','16:9','results',15],
  ['整理入库单','上传五张入库单，识别日期、单号和数量，标红重复项，导出四行的汇总表。','9:16','records',16],
  ['访问效率','路由耗时从 94.6 ms 降到 38.4 ms，吞吐从 2,300 QPS 提升至 4,180 QPS，测试环境相同。','4:5','metrics',15],
  ['两种判断','流程：上传素材 → 同时检查尺寸和检查格式 → 汇总异常 → 生成报告。用时从 9 分钟降到 2 分钟。片尾：查看报告','16:9','mixed',21],
  ['再生纸','流程：收集纸料 → 粉碎 → 除杂 → 压制成型','16:9','objects',17],
  ['光与形','三维银色金属绳结缓慢旋转，随音乐脉动','9:16','stage3d',15],
  ['力量的传递','一颗黄铜球沿斜坡滚下，依次撞倒六块多米诺骨牌，无字幕','16:9','rigid',15],
  ['确认排期','打开拍摄单，点击确认排期，进入周五日程','16:9','operation',15],
];
const args=process.argv.slice(2);
if(args.length===0||args[0]==='--catalog'){
  console.log(JSON.stringify(tasks,null,2));
  process.exit(0);
}
if(!['--smoke','--full'].includes(args[0])||args[1]!=='--out'||!args[2]||args.length!==3)
  throw Error('Use --catalog, --smoke --out NEW_DIRECTORY or --full --out NEW_DIRECTORY');
const small=args[0]==='--smoke',fps=small?16:30;
const chromium=availableChromium();
assert.ok(chromium,'Chromium required');
const out=resolve(args[2]);
await mkdir(out,{recursive:false});
const library=await mkdtemp(join(tmpdir(),'pl-commercial-'));
const {ffmpeg,ffprobe,python}=new Renderer(library);
const backend=new NativeComposition({root:library,ffmpeg,ffprobe,chromium,python});
const report=[],files=[];
for(let i=0;i<tasks.length;i++)files.splice(randomInt(i+1),0,'film-'+(i+1)+'.mp4');
function decode(path,film){
  const streams=JSON.parse(execFileSync(ffprobe,['-v','error','-show_streams','-of','json',path])).streams;
  const vid=streams.find(s=>s.codec_type==='video'),audio=streams.find(s=>s.codec_type==='audio');
  assert.equal(vid.codec_name,'h264');assert.equal(audio.codec_name,'aac');
  assert.equal(vid.width,film.width);assert.equal(vid.height,film.height);
  const frames=Math.round(film.duration*film.fps);
  assert.equal(+vid.nb_frames,frames);
  assert.ok(Math.abs(Number(audio.duration)-film.duration)<.09);
  const stream=opts=>execFileSync(ffmpeg,['-nostdin','-xerror','-v','error','-i',path,...opts,'pipe:1'],{maxBuffer:12*1024*1024});
  const pcm=stream(['-vn','-ar','24000','-ac','1','-f','s16le']);
  let energy=0;
  for(let i=0;i<pcm.length;i+=2)energy+=Math.pow(pcm.readInt16LE(i)/32768,2);
  const rms=Math.sqrt(energy*2/pcm.length);
  assert.ok(rms>.0005,'silent track');
  const rgb=stream(['-an','-vf','scale=64:36,format=rgb24','-f','rawvideo']);
  const size=64*36*3;
  assert.equal(rgb.length,frames*size);
  // Compare a constant interval in real time. A slowly growing chart
  // covers fewer pixels per frame when the exact same cut runs at 30 fps.
  const stride=Math.max(1,Math.round(film.fps/4))*size;
  let changes=0;
  for(let i=stride;i<rgb.length;i+=stride){
    let delta=0;
    for(let j=i;j<i+size;j++)delta+=Math.abs(rgb[j]-rgb[j-stride]);
    if(delta>size*.18)changes++;
  }
  assert.ok(changes>=Math.min(10,Math.ceil(rgb.length/stride*.2)),'static picture');
  return {frames,changes,rms,dimensions:[vid.width,vid.height]};
}
try{
  for(const [i,[title,brief,aspectRatio,type,seconds]] of tasks.entries()){
    const start=performance.now();
    const duration=small?(type==='mixed'?9:6):seconds;
    let meta;
    if(type==='operation'){
      const init=await backend.create({title,brief,options:{fps,duration,aspectRatio,resolution:small?'720p':'1080p'}});
      const cut=await backend.saveScenes({...init,scenes:[{id:'confirm',title,frames:duration*fps,layout:'operation',
        transition:'cut',operation:{subject:'拍摄单',before:'等待确认',action:'确认排期',after:'已排入周五'}}]});
      meta=await backend.synthesizeMusic({...cut,mood:'minimal'});
    }else{
      meta=await backend.createCreative({kind:'film',title,brief,aspectRatio,duration,fps,withMusic:true,
        ...(type==='stage3d'&&{visual:'turntable'})});
      assert.ok(!meta.draftOnly,title);
      if(small)meta=await backend.reformat({...meta,resolution:'720p'});
    }
    const root=backend.version(meta.projectId,meta.versionId);
    const film=await readTimeline(root),scenes=film.scenePlan.scenes;
    const kinds=scenes.map(s=>s.continuous?.motif??s.flow?.story?.art??s.layout);
    if(type==='mixed')assert.ok(['metrics','documents','adcta'].every(k=>kinds.includes(k)),kinds.join('/'));
    else assert.ok(kinds.includes(type),title+' '+kinds.join('/'));
    const frames=await inspectComposition({root,chromium,ffmpeg,times:[.1,duration*.44,duration*.9],saveImage:async()=>null});
    assert.deepEqual(frames.issues,[],title+' '+JSON.stringify(frames.issues));
    if(['metrics','mixed','records','results'].includes(type))assert.ok(frames.presentationReview?.some(s=>s.changed>0),title);
    if(type==='operation')assert.ok(frames.operationReview?.[0].samples.press.contact);
    const file=files[i],output=join(out,file);
    const {loudnessReport,soundReview}=await renderComposition({root,output,workers:1,chromium,ffmpeg,ffprobe,audio:'required'});
    assert.equal(loudnessReport?.mode,'studio',title);
    assert.ok(loudnessReport.compliant,title+' '+JSON.stringify(loudnessReport));
    assert.equal(soundReview?.source,'decoded-aac',title);
    if(type==='operation')assert.equal(soundReview.accents.length,2,title);
    const media=decode(output,film);
    const elapsedSeconds=Number(((performance.now()-start)/1000).toFixed(2));
    report.push({file,title,brief,type,kinds,duration,elapsedSeconds,modelCalls:0,media,loudnessReport,soundReview,
      checkpoints:frames.presentationReview??[]});
    console.log(type,media.frames,elapsedSeconds);
    await writeFile(join(out,'key.json'),JSON.stringify(report,null,2)+'\n');
  }
  await writeFile(join(out,'watch.tsv'),['file\tfirst viewing: main point\tmuted: action and result\tsound on: timing\treadability\trevision needed',
    ...[...files].sort().map(f=>f+'\t\t\t\t\t')].join('\n')+'\n');
}finally{
  await backend.close();await closeCompositionBrowsers();
  await rm(library,{recursive:true,force:true});
}
