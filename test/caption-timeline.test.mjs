import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captionTimelinePlan,linkAdjacentFacts,summarizeCaptionTimeline } from '../runtime/composition-caption-timeline.mjs';
import { availableChromium,inspectComposition } from '../runtime/composition-render.mjs';
import { parseCaptionChecks } from '../runtime/composition-captions.mjs';

const text='河岸下一站';
const cue={start:0,end:2,text};
const speech={lines:[{text,from:0,to:2,audible:true,basis:'track'}]};
const makeFilm=(extra={})=>({fps:24,captionChecks:{cues:[{...cue,...extra}]},
  facts:{place:'河岸'},factChecks:[{key:'place',marker:'place',at:.5}]});

test('字幕、实测语音和画面按句对齐，并保留完整可读区间的取样边界',()=>{
  const film=makeFilm({minReadableSeconds:1.25});
  const plan=captionTimelinePlan(film,speech);
  const frames=plan[0].frames.map(frame=>({frame,complete:frame>=15&&frame<=24,absent:false,visuals:[0]}));
  const {lines,findings,samplingFps}=summarizeCaptionTimeline(plan,[frames],film.fps);
  assert.equal(samplingFps,8);
  assert.deepEqual(lines[0].speech,{from:0,to:2});
  assert.equal(lines[0].visuals[0].label,'河岸');
  assert.deepEqual(findings.map(f=>[f.kind,f.level]),[['reading-window','fail']]);
  const declared=parseCaptionChecks({minFontSize:12,cues:[{...cue,minReadableSeconds:1.25,visualSubject:'ferry',visualPhrase:'下一站'}]}, {fps:24,duration:2});
  assert.equal(declared.cues[0].visualSubject,'ferry');
  assert.throws(()=>parseCaptionChecks({minFontSize:12,cues:[{...cue,visualPhrase:'不存在'}]},{fps:24,duration:2}));
});

test('无独立声轨证据或人声句内停顿不误报发声与字幕冲突',()=>{
  const film=makeFilm();
  for(const lines of [[{...speech.lines[0],basis:'captions'}],[{...speech.lines[0],quiet:[{from:.25,to:.875}]}]]){
    const plan=captionTimelinePlan(film,{lines});
    const frames=plan[0].frames.map(frame=>({frame,complete:frame<6||frame>=21,absent:frame>=6&&frame<21,visuals:[0]}));
    assert.deepEqual(summarizeCaptionTimeline(plan,[frames],film.fps).findings,[]);
  }
});

test('画面有主体但没有可定位的分轨时，明确要求同步的关键词仍待试听',()=>{
  const film=makeFilm({visualSubject:'ferry',visualPhrase:'下一站'});
  const plan=captionTimelinePlan(film);
  const seen=plan[0].frames.map(frame=>({frame,complete:true,absent:false,visuals:[0,1]}));
  const result=summarizeCaptionTimeline(plan,[seen],film.fps);
  assert.deepEqual(result.findings.map(f=>[f.kind,f.level]),[['spoken-anchor','review']]);
});

test('明示的阅读时长逐帧查，词位和几何存在仍要连续听看动作',()=>{
  const film=makeFilm({minReadableSeconds:1.4,visualPhrase:'下一站',visualSubject:'ferry'});
  const voice={...speech.lines[0],anchors:[{status:'candidate',phrase:'下一站',from:.6,to:.65}]};
  const plan=captionTimelinePlan(film,{lines:[voice]});
  assert.equal(plan[0].frames.length,48);
  const frames=plan[0].frames.map(frame=>({frame,complete:frame%3===0,absent:false,visuals:[0,1]}));
  const result=summarizeCaptionTimeline(plan,[frames],film.fps);
  assert.equal(result.lines[0].samplingFps,24);
  assert.equal(result.findings.find(f=>f.kind==='reading-window').level,'fail');
  const word=result.findings.find(f=>f.kind==='spoken-anchor');
  assert.ok(word.level==='review'&&word.from<.6&&word.to>.65);
});

test('同句分成两条字幕时保留共用旁白边界，句内静音从实际发声段扣除',()=>{
  const film=makeFilm();
  film.captionChecks.cues=[{start:0,end:1,text:'河岸'},{start:1,end:2,text:'下一站'}];
  const plan=captionTimelinePlan(film,{lines:[{...speech.lines[0],quiet:[{from:.3,to:1.7}]}]});
  const frames=plan.map(l=>l.frames.map(frame=>({frame,complete:true,absent:false,visuals:[0]})));
  for(const line of summarizeCaptionTimeline(plan,frames,film.fps).lines){
    assert.deepEqual(line.speech,{from:0,to:2,shared:true,activity:[{from:0,to:.3},{from:1.7,to:2}]});
  }
});

test('句外邻近事实保留实际时间，重复文案的同距离检查不自动归句',()=>{
  const line={text:'准备、安顿',from:0,to:2};
  const ink=[{at:2.1,key:'arrive',visible:true}];
  linkAdjacentFacts({lines:[line]},ink,{arrive:'安顿'});
  assert.deepEqual(line.nearbyFacts,[{at:2.1,label:'安顿',visible:true}]);
  const other={text:'安顿',from:2.2,to:4},earlier={...line,nearbyFacts:undefined};
  linkAdjacentFacts({lines:[earlier,other]},ink,{arrive:'安顿'});
  assert.equal(earlier.nearbyFacts,undefined);
  assert.equal(other.nearbyFacts,undefined);
});

test('实际覆盖层和刻意避开三处旧检查帧的字幕早退，都进入版本自测', {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'}, async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-caption-timing-'));
  try{
    const {fps,facts,factChecks,captionChecks}=makeFilm();
    await writeFile(join(root,'composition.json'),JSON.stringify({fps,width:400,height:220,duration:2,
      captionChecks:{...captionChecks,minFontSize:20},facts,factChecks}));
    const save=async(fault)=>writeFile(join(root,'index.html'),`<!doctype html><style>body{background:#111;color:white}
      h1,p{position:absolute;background:#111;font:32px sans-serif;top:12px;left:20px}p{top:130px}
      #cover{position:absolute;background:#777;inset:0 0 55%;z-index:3}</style>
      <h1 data-pixeloop-fact="place">河岸</h1><p data-pixeloop-caption id="caption">${text}</p><i id="cover"></i>
      <script>window.pixeloopFrame=t=>{caption.hidden=${fault}&&t>=.25&&t<.8;cover.hidden=!${fault};}</script>`);
    const inspect=()=>inspectComposition({root,chromium:availableChromium(),times:[1],speech,saveImage:async()=>null});
    await save(false);
    const clean=await inspect();assert.deepEqual(clean.issues,[]);
    await save(true);
    const changed=await inspect();
    assert.ok(changed.issues.some(i=>i.kind==='fact'));
    assert.ok(changed.issues.some(i=>i.kind==='captionTiming'));
    assert.ok(changed.captionReview.timing.findings.some(i=>i.kind==='visual-occlusion'));
    assert.ok(changed.captionReview.timing.findings.some(i=>i.kind==='speech-picture-gap'));
  }finally{await rm(root,{recursive:true,force:true});}
});
