import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,rm,symlink} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {designShots} from '../runtime/shot-design.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {read3dScene} from '../runtime/composition-3d-layouts.mjs';
import {planCreative,splitScene} from '../runtime/creative-project.mjs';
import {kitClientScript} from '../runtime/composition-kit.mjs';
import {pulseEnvelope,soundMotionScript} from '../runtime/sound-motion.mjs';
import {pictureIdentity} from '../runtime/composition-picture-cache.mjs';
import {readTimeline,withCompositionPage,availableChromium,closeCompositionBrowsers,captureRepairFrames} from '../runtime/composition-render.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';

const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};
async function workspace(t){
  const dir=await mkdtemp(join(tmpdir(),'pl-boundary-'));
  t.after(async()=>{await closeCompositionBrowsers();await rm(dir,{force:true,recursive:true});});
  return dir;
}
test('按实际配乐的起音驱动画面，静音、持续长音和乱序跳播不反复触发',()=>{
  for(const fps of [12,24,30,60,120]){
    const levels=Array.from({length:fps*3},(_,i)=>i<fps?[0,0,0,0]:[1,.2,.1,.9]);
    const samples=pulseEnvelope(levels,fps);
    assert.equal(samples[fps-1],0);
    assert.ok(samples[fps]>.9&&samples.at(-1)<.01);
    const win={};
    Function('window',soundMotionScript(levels,fps)+kitClientScript(640,360,null,'master',[],fps))(win);
    const {audio}=win.pixeloopKit;
    assert.equal(audio.pulse(.999),0);
    assert.equal(audio.pulse(1),samples[fps]);
    assert.ok(audio.pulse(1.5)<.05);
    assert.equal(audio.pulse(1),samples[fps]);
    audio.spectrum(1)[0]=0;
    assert.equal(audio.spectrum(1)[0],1);
  }
});
test('宣传片里的律动需求直接进入三维场景，普通演示和静音请求不额外律动',()=>{
  const make=(brief,more={})=>planCreative({title:'Pulse',kind:'film',duration:5,brief,...more}).scenes[0];
  for(const brief of ['Make a chrome loop pulse to the beat','让镀铬绳结跟着音乐节拍起伏',
      'A silver loop pulsing to the beat','Music-driven polished loop','让镀铬环跟着音乐节拍跳动',
      '3D animation of a chrome loop pulsing to music']){
    const {stage3d}=make(brief);
    assert.equal(stage3d.pulse,true);
    assert.equal(stage3d.material,'chrome');
    assert.ok(!make(brief,{withMusic:false}).stage3d.pulse);
  }
  assert.ok(!make('三维动画，慢慢旋转的玻璃球').stage3d.pulse);
  assert.ok(!make('介绍三维动画的原理').stage3d);
  assert.throws(()=>make('用3D动画展示GPU芯片跳动'),/建模/);
  assert.throws(()=>make('3D animation of a jumping silver loop'),/建模/);
  assert.equal(make('3D玻璃球，静音').stage3d.shape,'orb');
  assert.ok(!make('3D chrome loop, do not pulse to music').stage3d.pulse);
  for(const brief of ['2D chrome loop pulsing to music','History of 3D animation','文字介绍金属环随音乐变化']){
    assert.ok(!make(brief).stage3d);
  }
  const quiet=brief=>planCreative({title:'A',kind:'film',duration:3,brief}).creative.withMusic;
  assert.equal(quiet('用3D动画展示陶瓷球，不要背景音乐'),false);
  assert.equal(quiet('3D silver loop, no music'),false);
  assert.equal(quiet('不要字幕，金属环随音乐起伏'),true);
});

test('只有真正与混音无关的结构化镜头能在静音后复用原画面',async t=>{
  const root=await workspace(t);
  const key=async (pulse,gain)=>{
    const raw={fps:30,duration:1,scenes:[{stage3d:{pulse}}],audio:[{src:'mix.wav',gain}]};
    await writeFile(join(root,'composition.json'),JSON.stringify(raw));
    const id=await pictureIdentity(root,{scenePlan:{scenes:raw.scenes}},[],null,'fixed');
    assert.ok(id);return id;
  };
  assert.notEqual(await key(true,1),await key(true,0));
  assert.equal(await key(false,1),await key(false,0));
});

test('单帧越界纠正后，其他帧像素不变，祖先剪裁的文字无法冒充完整修复',native,async t=>{
  const root=await workspace(t),chromium=availableChromium();
  await writeFile(join(root,'composition.json'),JSON.stringify({width:640,height:360,duration:1,fps:24}));
  await writeFile(join(root,'index.html'),[
    '<!doctype html><style>body{margin:0}h1{position:absolute;top:50px;margin:0;font:60px sans-serif;white-space:nowrap}</style>',
    '<h1 data-pixeloop-safe-title>HORIZON</h1>',
    '<div style="position:absolute;top:180px;width:56px;overflow:hidden;white-space:nowrap;font:28px sans-serif">Afterglow</div>',
    '<script>window.pixeloopFrame=t=>{document.querySelector("h1").style.left=(Math.round(24*t)===9?-29:48)+"px"}</script>',
  ].join(''));
  const film=await readTimeline(root);
  await withCompositionPage({root,film,chromium},async({call,evaluate})=>{
    async function frame(i){
      await evaluate('window.pixeloopCapture('+i/24+')');
      const {x,checks}=await evaluate('({x:document.querySelector("h1").getBoundingClientRect().left,checks:window.pixeloopTitleChecks})');
      if(i===9){
        assert.equal(checks[0]?.state,'adjusted');assert.ok(x>=0&&x<3);
      }else{
        assert.equal(checks.length,0);assert.equal(x,48);
      }
      return (await call('Page.captureScreenshot',{format:'png',fromSurface:true})).data;
    }
    const before=await frame(8),hit=await frame(9);
    assert.ok(before!==hit&&await frame(10)===before);
    assert.ok(await frame(9)===hit&&await frame(8)===before);
  });
  const [evidence]=await captureRepairFrames({root,film,chromium,scope:{illustration:[9],probes:[9],
    targets:['HORIZON','Afterglow'].map(expectedText=>({frame:9,expectedText}))},saveImage:()=>''});
  assert.deepEqual(evidence.matched,['HORIZON']);
});

test('三种画幅下边界保护保留字幕，并且跳播后沿用本镜头的编辑值',native,async t=>{
  const root=await workspace(t),chromium=availableChromium();
  for(const [width,height] of [[640,360],[360,640],[400,500]]){
    const scenes=[{id:'first',layout:'title',motion:'hold',title:'Letters',caption:'Time',frames:24,adjustments:{title:{x:-10}}}];
    await writeFile(join(root,'composition.json'),JSON.stringify({width,height,duration:1,fps:24,scenes}));
    const film=await readTimeline(root);
    await withCompositionPage({root,film,chromium},async({evaluate})=>{
      const bounds=await evaluate('('+async function(){
        await window.pixeloopCapture(.5);
        const el=document.querySelector('article h1'),r=document.createRange();
        r.selectNodeContents(el);
        return [r.getBoundingClientRect().left,r.getBoundingClientRect().right,el.style.getPropertyValue('--edit-x'),
          document.querySelector('#caption').textContent];
      }.toString()+')()');
      assert.ok(bounds[0]>=-1&&bounds[1]<=width+1,JSON.stringify(bounds));
      assert.equal(bounds[2],-width*.1+'px');
      assert.equal(bounds[3],'Time');
    });
  }
});

test('本地制作的三维镜头对真实音轨有响应，关闭律动只改变当前帧的着色器输出',native,async t=>{
  const dir=await workspace(t),chromium=availableChromium(),backend=new NativeComposition({root:dir,chromium});
  t.after(()=>backend.close());
  const m=await backend.createCreative({kind:'film',title:'Pulse',brief:'Make a chrome loop pulse to the beat',duration:3,fps:24,withMusic:true});
  const root=backend.version(m.projectId,m.versionId),film=await readTimeline(root);
  assert.equal(film.scenePlan.scenes[0].stage3d.pulse,true);
  await withCompositionPage({root,film,chromium},async({evaluate,call})=>{
    const peak=await evaluate('('+function(){
      const values=Array.from({length:72},(_,i)=>window.pixeloopKit.audio.pulse(i/24));
      return {t:values.indexOf(Math.max(...values))/24,value:Math.max(...values)};
    }.toString()+')()');
    assert.ok(peak.value>.3);
    async function capture(mute){
      await evaluate('window.originalPulse??=window.pixeloopAudioPulse;window.pixeloopAudioPulse='+(mute?'()=>0':'window.originalPulse')+';window.pixeloopCapture('+peak.t+')');
      return (await call('Page.captureScreenshot',{format:'png',fromSurface:true,clip:{x:0,y:0,width:film.width,height:film.height,scale:.25}})).data;
    }
    const a=await capture(false);
    assert.ok(a!==await capture(true));
    assert.ok(a===await capture(false));
  });
});

test('任意位置拆分三维律动，原音轨、节拍、前后画面完全相同',native,async t=>{
  const dir=await workspace(t),chromium=availableChromium(),backend=new NativeComposition({root:dir,chromium});
  t.after(()=>backend.close());
  const before=await backend.createCreative({kind:'film',title:'Loop',brief:'镀铬环跟着音乐跳动',duration:5,fps:24});
  const first=await backend.read(before);
  const split=async (meta,scene,frame)=>backend.editScene({...meta,sceneId:scene.id,action:'split',splitFrame:frame});
  const middle=await split(before,first.scenes[0],37);
  const after=await split(middle,(await backend.read(middle)).scenes[1],41);
  const result=await backend.read(after);
  assert.deepEqual(result.mixTracks,first.mixTracks);
  assert.deepEqual(result.scenes.map(s=>s.frames),[37,41,42]);
  async function samples(meta){
    const root=backend.version(meta.projectId,meta.versionId),film=await readTimeline(root);
    return withCompositionPage({root,film,chromium},async({evaluate,call})=>{
      const frames=[];
      for(const k of [0,36,37,38,77,78,79,119]){
        await evaluate('window.pixeloopCapture('+k/24+')');
        const data=await call('Page.captureScreenshot',{format:'png',fromSurface:true,
          clip:{x:0,y:0,width:film.width,height:film.height,scale:.25}});
        frames.push(data.data);
      }
      return frames;
    });
  }
  const a=await samples(before),b=await samples(after);
  assert.ok(new Set(a).size===a.length);
  for(let i=0;i<a.length;i++)assert.ok(a[i]===b[i],'3D pose mismatch at sample '+i);
});

test('拆分模型保留原先的运镜区间和片尾定格，拒绝跨落地时钟或无效区间',()=>{
  const scene={layout:'model3d',model3d:{from:.25,to:1,yawStart:-.1,explode:.5},frames:130,holdFrames:11};
  const [a,b]=splitScene(scene,40,24,'rest');
  assert.ok(!a.holdFrames);
  assert.equal(b.holdFrames,11);
  assert.equal(read3dScene(a).model3d.to,.5);
  assert.equal(read3dScene(b).model3d.from,.5);
  assert.equal(b.model3d.explode,.5);
  assert.throws(()=>read3dScene({...scene,model3d:{from:.6,to:.1}}),/区间/);
  assert.throws(()=>splitScene({...scene,model3d:{bounce:{bpm:60}}},40,24,'rest'),/接续动作/);
});

test('整片通过后重开作品库能复用镜头选择，隔离坏记录并随作品删除',async t=>{
  const root=await workspace(t),backend=new NativeComposition({root});
  const created=await backend.create({title:'私有作品',brief:'测试两组并行展示',options:{fps:12}});
  const ids=['first','second'];
  const version=await backend.saveScenes({...created,scenes:ids.map(id=>({
    id,layout:'compare',title:'私有对照',lines:['早','晚'],frames:24
  }))});
  const shotPlan={id:'plan',goals:['g'],fps:12,shots:ids.map((id,i)=>({
    id,title:'并行',outcome:'合并',startFrame:i*24,endFrame:(i+1)*24,
    check:{frame:12,readText:'私有对照'},staging:{scale:'wide',focus:'私有主题'}
  }))};
  shotPlan.pictures=designShots(shotPlan);
  const best=async b=>(await b.shotRecipeCatalog({intent:'network'})).recipes[0].id;
  assert.equal(await best(backend),'morph-continuity-cut');
  const state={...version,shotPlan,direction:{id:'d'}};
  const evidence={scope:'film',run:'r',samples:[{time:1},{time:3}],verify:{verdict:'pass',evidenceRun:'r'},
    qualityReview:{verdict:'ready_for_playback',evidenceRun:'r',shotPlanId:shotPlan.id,directionId:'d'}};
  await backend.observeShots(state,evidence);
  const project=backend.project(created.projectId),record=join(project,'shot-patterns.json');
  const expected=ids.map(()=>({intent:'network',scale:'wide',motion:'still',recipe:'compare-duel-statement'}));
  assert.deepEqual(JSON.parse(await readFile(record,'utf8')),expected);
  for(const contents of ['{',JSON.stringify(expected).padEnd(32769),null]){
    const folder=backend.project(randomUUID());
    await mkdir(folder);
    const target=join(folder,'shot-patterns.json');
    if(contents!==null)await writeFile(target,contents);
    else if(process.platform!=='win32')await symlink(record,target);
  }
  const reopened=new NativeComposition({root});
  assert.deepEqual(await reopened.learnedShots(),expected);
  assert.equal(await best(reopened),'compare-duel-statement');
  assert.equal(designShots(shotPlan,await reopened.learnedShots())[0].recipe,'compare-duel-statement');
  await backend.observeShots(state,{...evidence,artReview:{verdict:'revise'}});
  assert.deepEqual(await reopened.learnedShots(),[]);
  await backend.observeShots(state,evidence);
  assert.deepEqual(await reopened.learnedShots(),expected);
  await rm(project,{recursive:true});
  assert.equal(await best(reopened),'morph-continuity-cut');
});

test('分镜保留同一句里的触发条件和动作，不跨指令、片尾或显式分隔',()=>{
  const shots=brief=>planCreative({kind:'film',title:'演出',brief,duration:12,fps:24}).scenes;
  const text=brief=>shots(brief).flatMap(s=>s.lines??[]);
  const film=shots('剧场开幕，夜幕降临，灯光亮起。演出结束时，幕布落下。');
  assert.deepEqual(film[1].lines,['剧场开幕','夜幕降临','灯光亮起','演出结束时，幕布落下']);
  assert.equal(film.reduce((n,s)=>n+s.frames,0),288);
  assert.ok(text('A quiet street, When it rains, lights bloom').includes('When it rains, lights bloom'));
  assert.ok(text('风穿过树林，当铃声响起时，门打开，片尾：明天见').includes('当铃声响起时，门打开'));
  assert.equal(shots('风穿过树林，当铃声响起时，门打开，片尾：明天见').at(-1).layout,'adcta');
  assert.doesNotMatch(text('晨雾，升起时，不要加旁白，灯光熄灭').join('|'),/旁白|升起时，灯光/);
  assert.ok(text('灯亮时。幕布升起，明天见').includes('幕布升起'));
  assert.ok(text('剧场开幕，放映两小时，离场').includes('放映两小时'));
  assert.ok(text('剧场开幕，灯亮时，片尾：明天见').includes('灯亮时'));
});
