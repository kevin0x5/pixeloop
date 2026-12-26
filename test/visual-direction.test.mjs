import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import { comparePngSamples } from '../runtime/composition-pixels.mjs';
import { openSvgStory } from './fixtures/open-svg-story.mjs';
import {makeSvgStory} from '../runtime/composition-svg-story.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {reliefCamera} from '../runtime/relief.mjs';
import {directFilm} from '../runtime/film-director.mjs';
import {materialProgram,storyFlow,readStory} from '../runtime/story-flow.mjs';
import {designShots} from '../runtime/shot-design.mjs';
import {stageFiles,checkStageClock} from '../runtime/story-stage.mjs';
import {kitClientScript,frameSubject} from '../runtime/composition-kit.mjs';
import {focusReadings,layoutFingerprint} from '../runtime/composition-taste.mjs';
import {reviewSize,rhythmProbe,localChange} from '../runtime/film-rhythm.mjs';
import {readScenes} from '../runtime/composition-scenes.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {readTimeline,withCompositionPage,availableChromium,closeCompositionBrowsers} from '../runtime/composition-render.mjs';

test('自动取景按整段运动留白，横竖屏推进过程中标题不盖住参照物',()=>{
  for(const [w,h] of [[1280,720],[720,1280],[960,960],[864,1080]]){
    const win={};
    Function('window',kitClientScript(w,h))(win);
    const boxes=[[w*.54,h*.5,w*.08,h*.08],[w*.61,h*.48,w*.12,h*.12]];
    for(const scale of ['wide','medium','detail']){
      let lock;
      for(const progress of [1,0,.7,.1,.9]){
        const options={scale,space:'auto',direction:'right',progress};
        const view=win.pixeloopKit.frameSubject(boxes,options);
        assert.deepEqual(view.copy,frameSubject(w,h,boxes,options).copy);
        assert.ok(view.copy);
        lock??=view.copy;
        assert.deepEqual(view.copy,lock);
        const [x,y,width,height]=lock.box;
        assert.ok(x>=0&&y>=0&&x+width<=w&&y+height<=.8*h);
        for(const b of boxes){
          const [a,t,c,d]=view.rect(b);
          assert.ok(a>=0&&t>=0&&a+c<=w&&t+d<=h);
          assert.ok(a>x+width||a+c<x||t>y+height||t+d<y);
        }
      }
    }
    assert.equal(frameSubject(w,h,[0,0,w,h],{space:'auto'}).copy,null);
    assert.equal(frameSubject(w,h,boxes).copy,undefined);
    assert.throws(()=>win.pixeloopKit.light.round(null,1,1,1,'red'),/颜色/u);
  }
});

test('动作近景与关系全景遵循已选拍法，新镜头绑定到取景，旧镜头保持原计时',()=>{
  const shots=['接触','分流','移动'].map((action,i)=>({id:'s'+i,title:action,action,outcome:action,
    startFrame:i*30,endFrame:i*30+30,check:{frame:20}}));
  const plan={duration:3,fps:30,shots,goals:['g'],review:{verdict:'proceed'}};
  plan.pictures=designShots(plan);
  assert.deepEqual(plan.pictures.map(p=>p.scale),['detail','wide','medium']);
  const files=p=>stageFiles(p,{...plan,width:640,height:360},'p.compose([210,130,40,100],()=>{});')[0].content;
  const html=files(plan);
  const legacy=files({...plan,pictures:[]}).replace('data-story-pictures="1" ','');
  checkStageClock(html,plan);
  checkStageClock(legacy,plan);
  plan.pictures[0].scale='wide';
  assert.throws(()=>checkStageClock(html,plan),/取景/);
  checkStageClock(legacy,plan);
});

test('在同样的像素预算下保留原画幅和弱动作的真实位置',()=>{
  for(const [width,height] of [[1920,1080],[1080,1920],[1080,1080],[1080,1350]]){
    const [w,h]=reviewSize({width,height});
    assert.ok(Math.abs(w/h-width/height)<.015);
    assert.ok(Math.abs(w*h-5184)<100);
    const a=Buffer.alloc(w*h,85),b=Buffer.from(a);
    const x=Math.floor(w*.3),y=Math.floor(h*.79);
    for(const j of [0,1,w,w+1])b[y*w+x+j]=167;
    const at=localChange(a,b,w,h);
    assert.ok(Math.abs(at[0]-.3)<.02&&Math.abs(at[1]-.79)<.02);
    const probe=rhythmProbe({fps:30,format:{width,height}});
    for(let i=0;i<60;i++)probe.push(i>=30?b:a);
    assert.deepEqual(probe.finish().review[0].detail.point,at);
    assert.equal(layoutFingerprint(a,w,h),null);
  }
});

test('同一主体跨镜头推进时没有姿态跳变，停留后接续运动',()=>{
  const shots=['lead','detail','detail','sign'].map((relief,i)=>({relief,frames:70,startFrame:i*70,holdFrames:10,fade:9}));
  const pose=frame=>reliefCamera(shots,Math.floor(frame/70),frame,30);
  for(const cut of [70,140,210]){
    assert.deepEqual(pose(cut-1),pose(cut));
    assert.deepEqual(pose(cut-10),pose(cut));
  }
  assert.equal(pose(0).t,0);
  assert.equal(pose(279).t,1);
  assert.ok(pose(79).push>0&&pose(79).push<1);
  assert.equal(pose(141).push,1);
  assert.equal(pose(278).push,0);
});

test('接触对象属于同一视觉焦点，其他时刻的对象不抵消远处的干扰',()=>{
  const layout=Array(24).fill(.02);layout[10]=.54;
  const body={check:'action',at:1,stage:1,shotId:'s',boxes:[[.06,.16,.14,.21]]};
  const partner={...body,stage:-1,partner:true,boxes:[[.66,.3,.14,.21]]};
  const review=at=>focusReadings({width:1080,height:1920,subjects:[body,{...partner,at}],shots:[{id:'s'}],
    frames:[{time:1,layout}],fps:30});
  assert.deepEqual(review(1),[]);
  assert.ok(review(1.1)[0].flags.some(v=>v.includes('对比')));
});

test('材料动作逐步匹配，缺步骤、重复动作与旧时间线不会套用新动画',()=>{
  assert.equal(materialProgram(['收集旧报纸','粉碎','筛出杂质','压制成型']).material,'fiber');
  assert.equal(materialProgram(['收集滚珠','冲洗','按直径分选','包装']).bySize,true);
  assert.equal(materialProgram(['清洗','分拣','再次清洗']),undefined);
  assert.equal(materialProgram(['检查','分选','包装']),undefined);
  assert.equal(materialProgram(['收集数据','清洗','分类','打包']),undefined);
  assert.equal(materialProgram(['collect files','sort','pack']),undefined);
  assert.equal(storyFlow('流程，采摘橙子，清洗，分拣，装箱').story.art,'objects');
  assert.deepEqual(readStory({intent:'sequence'},[]),{intent:'sequence',from:0,to:1});
});

test('去掉制作指令、片名重复与空列表，保留用户的具体文案和明确风格',async()=>{
  const args={title:'节律',brief:'为工作室制作一支短片，标题要醒目，年度展览，七月开幕',duration:10,fps:30};
  const plan=directFilm(args);
  assert.equal(plan.scenes[0].relief,'lead');
  assert.doesNotMatch(JSON.stringify(plan.scenes),/标题要醒目|为工作室制作/);
  assert.ok(plan.scenes.some(s=>s.lines?.includes('七月开幕')));
  for(const scene of plan.scenes)assert.ok(!scene.lines?.includes(scene.title));
  assert.ok(!directFilm({...args,brief:'只用文字，季度回顾'}).scenes.some(s=>s.relief));
  const sparse=directFilm({...args,brief:'品牌名：节律，节律'});
  await readScenes('.',{...sparse,width:1920,height:1080,duration:10},30);
});

test('真实浏览器验证首秒运动、读字、时间线跳播和片头的画幅安全区',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
    const dir=await mkdtemp(join(tmpdir(),'pl-direction-'));
    t.after(async()=>{await closeCompositionBrowsers();await rm(dir,{recursive:true,force:true});});
    const chromium=availableChromium(),backend=new NativeComposition({root:dir,chromium});
    for(const [title,brief,aspectRatio] of [
      ['混音','信号拆成两路，一路提取人声，一路分离伴奏，混合输出，保存','9:16'],
      ['滚珠','流程，收集滚珠，冲洗，按直径分选，装箱','16:9'],
      ['织造与光','一年四季，一场展览，十月开启','9:16'],
    ]){
      const meta=await backend.createCreative({kind:'film',title,brief,aspectRatio,duration:8,fps:30,withMusic:false});
      const root=backend.version(meta.projectId,meta.versionId),film=await readTimeline(root);
      await withCompositionPage({root,film,chromium,signal:AbortSignal.timeout(60000)},async({evaluate,call})=>{
        const read=async t=>{
          await evaluate('window.pixeloopCapture('+t+')');
          const bounds=await evaluate('('+function(){
            const el=Array.from(document.querySelectorAll('article')).find(el=>getComputedStyle(el).visibility==='visible');
            const labels=[...el.querySelectorAll('h1,.px-flow-node.active,.lines p')];
            return !!el.querySelector('canvas')&&labels.every(node=>{
              const r=node.getBoundingClientRect();
              return r.x>=-1&&r.y>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;
            });
          }.toString()+')()');
          assert.equal(bounds,true);
          // Allow the compositor to present the drawn frame before readback.
          await evaluate('new Promise(resolve=>requestAnimationFrame(()=>resolve()))');
          // Compare the whole frame. A fractional thumbnail can introduce
          // edge coverage differences on an otherwise identical scene.
          return (await call('Page.captureScreenshot',{format:'png',fromSurface:true,
            clip:{x:0,y:0,width:film.width,height:film.height,scale:1}})).data;
        };
        const first=await read(0),moving=await read(.7);
        for(const cut of film.scenePlan.scenes.filter(s=>s.relief&&s.fade)){
          await read((cut.startFrame+Math.floor(cut.fade/2))/film.fps);
          const layers=await evaluate('('+function(){
            const group=[...document.querySelectorAll('article.px-relief')].filter(a=>getComputedStyle(a).visibility==='visible');
            const art=group.map(a=>a.querySelector('canvas').toDataURL());
            const lines=group.map(a=>a.querySelector('.lines')).filter(el=>el&&Number(getComputedStyle(el).opacity)>0);
            return {count:art.length,same:art[0]===art[1],visible:lines.length};
          }.toString()+')()');
          assert.equal(layers.count,2);
          assert.ok(layers.same);
          assert.ok(layers.visible<=1);
        }
        assert.ok((await comparePngSamples(call,first,moving)).changed>0);
        await read(6.8);
        const replayed=await comparePngSamples(call,moving,await read(.7));
        assert.equal(replayed.changed,0,title+' 重访同一帧时画面应逐像素相同');
        if(film.scenePlan.scenes.some(s=>s.relief)){
          const story=await makeSvgStory(root,film,title,{embedSpectralAudio:false,proceduralAudio:false});
          await writeFile(join(root,'story.svg'),story.content);
          await openSvgStory({ call, evaluate }, 'story.svg');
          const replay=await evaluate('('+async function(){
            const pixels=async t=>{
              await window.pixeloopSvgSeek(t);
              const canvas=[...document.querySelectorAll('article')]
                .find(el=>getComputedStyle(el).visibility==='visible').querySelector('canvas');
              return canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
            };
            const initial=await pixels(.4);
            await pixels(2);await pixels(3.8);
            const again=await pixels(.4);
            return initial.every((value,i)=>value===again[i]);
          }.toString()+')()');
          assert.ok(replay,'独立播放文件读取画布后应保持相同的材质细节');
        }
      });
    }
  });
