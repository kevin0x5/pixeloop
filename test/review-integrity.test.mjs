import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { audienceQuestions, audienceDecisions, observeAudience } from '../runtime/composition-audience.mjs';
import { normalizeShotPlan } from '../runtime/composition-production.mjs';
import { inspectComposition,renderComposition } from '../runtime/composition-render.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { checkFrameSeek } from '../runtime/composition-pixels.mjs';

test('出现差异时复测冷启动与顺放，区分偶发微小噪声和每次重现的位移',async()=>{
  async function check(samples){
    const page={reset:async()=>{},evaluate:async()=>{},call:async(method,args)=>{
      if(method==='Page.captureScreenshot')return {data:samples.shift()};
      if(method==='Page.getFrameTree')return {frameTree:{frame:{id:'film'}}};
      if(method==='Page.createIsolatedWorld')return {executionContextId:1};
      const [,a,b]=args.expression.match(/\("([ab])","([ab])"\)$/);
      const count=a===b?0:8;
      return {result:{value:{pixels:230400,above2:count,above8:count,above24:count}}};
    }};
    return checkFrameSeek(page,{fps:24,width:640,height:360},1);
  }
  const noise=await check(['a','b','b','b','b','b']);
  assert.equal(noise.classification,'intermittent_capture');
  assert.equal(noise.consistent,true);
  const repeatable=await check(['a','b','a','b','a','b']);
  assert.equal(repeatable.classification,'frame-seek');
  assert.equal(repeatable.consistent,false);
});

test('旧规则的事实与音画通过记录不能替新版本跳过取证',async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-previous-evidence-'));
  const backend=new NativeComposition({root});
  try{
    const state=await backend.create({title:'历史工程',brief:'重验一次原来的画面'});
    const dir=backend.evidenceDir(state.projectId,state.versionId);
    await mkdir(dir,{recursive:true});
    await writeFile(join(dir,'latest.json'),JSON.stringify({...state,run:'prior',capturePolicy:1,issues:[],
      verify:{verdict:'pass'},qualityReview:{policy:2,capturePolicy:1,verdict:'ready_for_playback'}}));
    const view=await backend.read(state);
    assert.equal(view.captureOutdated,true);
    assert.equal(view.evidence,undefined);
    await assert.rejects(backend.render({...state,audio:'silent',requireQuality:true}),/当前版本的音画审片/);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('观众先独立看无答案的画面，带声和证据不足的问题留给连续播放',async()=>{
  const plan=normalizeShotPlan({duration:2,fps:24,goals:[{id:'g',intent:'观众理解分流'}],shots:[
    {id:'s',title:'成因',frames:48,goalIds:['g'],action:'零件改变位置',outcome:'机械杆压下按钮',handoff:'揭晓去向',
      check:{frame:24,expect:'机械杆压下按钮',question:'什么导致了变化？'}}]});
  const qs=audienceQuestions(plan);
  let disposed=0;
  const result=await observeAudience({questions:qs,evidence:{samples:[{time:1,image:'sample'}]},
    execution:{agent:{id:'author'}},backend:{reviewSheet:async()=>({})},
    agents:{root:async()=>({agent:{id:'viewer'},dispose:async()=>disposed++}),
      main:async(agent,prompt,schema,signal,attachments)=>{
        assert.equal(agent.id,'viewer');assert.doesNotMatch(prompt,/机械杆|按钮|分流/);
        assert.match(prompt,/什么导致了变化/);assert.equal(attachments.length,1);
        return {session:'viewer',value:{answers:[{id:'Q1',answer:'杠杆下压',basis:'action'}]}};
      }},attach:async()=>[{kind:'Q1',frames:[0,1],columns:2,attachment:{}}]});
  assert.equal(disposed,1);
  assert.equal(audienceDecisions(qs,result,[{id:'Q1',verdict:'clear'}])[0].verdict,'clear');
  assert.equal(audienceDecisions(qs,result.map(r=>({...r,basis:'text'})),[{id:'Q1',verdict:'clear'}])[0].verdict,'playback');
  assert.equal(audienceDecisions(qs,[])[0].verdict,'playback');
  assert.deepEqual(await observeAudience({questions:qs.map(q=>({...q,listen:true}))}),[]);
});

test('自测与直接导出拦住依赖绘制次数的画面，并接受按时刻绘制的同一动作',
  {skip:!process.env.PIXELOOP_TEST_NATIVE,timeout:90000},async()=>{
    const root=await mkdtemp(join(tmpdir(),'pixeloop-seek-test-'));
    const chromium=process.env.PIXELOOP_CHROMIUM;
    const options={root,chromium,times:[1],saveImage:async()=>''};
    const draw=body=>writeFile(join(root,'index.html'),'<html><head></head><body style="margin:0;background:black"><i style="display:block;background:white;width:30px;height:30px"></i><script>let x=0;window.pixeloopFrame=t=>{'+body+';document.querySelector("i").style.transform="translateX("+x+"px)"};</script></body></html>');
    try{
      await writeFile(join(root,'composition.json'),JSON.stringify({width:320,height:180,duration:2,fps:24}));
      await draw('x+=5');
      const bad=await inspectComposition(options);
      assert.ok(bad.issues.some(item=>item.kind==='frame-seek'));
      const encode={...options,output:join(root,'out.mp4'),ffmpeg:'ffmpeg',ffprobe:'ffprobe'};
      const excerpt={...encode,output:join(root,'excerpt.mp4'),reviewRange:{first:24,end:27}};
      await assert.rejects(renderComposition(encode),/连续渲染/);
      const diagnostic=await renderComposition(excerpt);
      assert.equal(diagnostic.replayedFromStart,true);
      const firstPixel=execFileSync('ffmpeg',['-v','error','-i',excerpt.output,'-frames:v','1','-f','rawvideo','-pix_fmt','gray','pipe:1']);
      assert.equal(firstPixel.subarray(320*15,320*16).findIndex(value=>value>180),125);
      await draw('x=Math.round(t*24)*5');
      const good=await inspectComposition(options);
      assert.deepEqual(good.issues,[]);
      assert.ok(good.seekChecks.length&&good.seekChecks.every(item=>item.consistent));
      await draw('x+=5');
      const timeline={width:320,height:180,duration:2,fps:24,frameMode:'replay'};
      await writeFile(join(root,'composition.json'),JSON.stringify(timeline));
      await assert.rejects(inspectComposition(options),/pixeloopReset/);
      await draw('x+=5');
      await appendFile(join(root,'index.html'),'<script>window.pixeloopReset=()=>{x=0}</script>');
      const replayed=await inspectComposition(options);
      assert.deepEqual(replayed.issues,[]);
      assert.ok(replayed.seekChecks[0].consistent);
      await renderComposition(encode);
      await renderComposition(excerpt);
      const position=(file,at)=>{
        const pixels=execFileSync('ffmpeg',['-v','error','-i',file,'-ss',String(at),'-frames:v','1','-f','rawvideo','-pix_fmt','gray','pipe:1']);
        const x=pixels.subarray(320*15,320*16).findIndex(value=>value>180);
        assert.ok(x>=0);return x;
      };
      assert.equal(position(encode.output,1),125);
      assert.equal(position(excerpt.output,0),125);
    }finally{await rm(root,{recursive:true,force:true});}
  });
