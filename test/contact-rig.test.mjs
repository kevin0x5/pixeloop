import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {contactRig,contactClock} from '../runtime/contact-rig.mjs';
import {kitClientScript} from '../runtime/composition-kit.mjs';
import {motionTake} from '../runtime/motion-take.mjs';
import {bindActionSounds,readActionEvents} from '../runtime/action-sound.mjs';
import {directFilm} from '../runtime/film-director.mjs';
import {readContinuous,phaseFrame} from '../runtime/continuous-direction.mjs';
import {transferRig} from '../runtime/transfer-study.mjs';
import {readScenes} from '../runtime/composition-scenes.mjs';
import {stageScore,refreshScore} from '../runtime/creative-score.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {readTimeline,withCompositionPage,availableChromium,closeCompositionBrowsers} from '../runtime/composition-render.mjs';

const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const disk=(x,y,vx=0,vy=0)=>({x,y,radius:1,vx,vy});
const split={a:disk(0,0,8),b:disk(5,1.2),c:disk(5,-1.2)};
const line='五枚圆片排成一排，依次碰撞，最后一枚滑出，无文字';
const fork='一颗小球同时撞开两颗白球，对称分开，无字幕';

test('高速掠过、擦边与偏心碰撞按解析解区分，质量、能量和动量守恒',()=>{
  const shoot=(y,settings={})=>contactRig({duration:1,restitution:1,
    bodies:{a:disk(0,0,1e5),b:{...disk(41754,y),...settings}}});
  for(const y of [2,2.00001])assert.equal(shoot(y).events.length,0);
  const fast=shoot(0,{mass:3});
  near(fast.events[0].time,.41752);
  near(fast.events[0].x,41753);
  near(fast.at(.5).a.vx,-5e4);near(fast.at(.5).b.vx,5e4);
  const moving=shoot(1.997),{a,b}=moving.at(.68);
  assert.ok(b.vy>0&&b.vx>0);
  near(a.vx+b.vx,1e5);near(a.vy+b.vy,0);
  near(Math.hypot(a.vx,a.vy,b.vx,b.vy),1e5);
  assert.deepEqual(moving.at(.68),{a,b});
  near(shoot(0,{fixed:true}).at(1).a.vx,-1e5);
});

test('匀阻力和连续边界反射可任意跳帧，停止、固定物与非法初值有边界',()=>{
  const rig=contactRig({duration:2,drag:1,restitution:1,bounds:[0,0,10,10],bodies:{a:disk(5,5,10,10)}});
  assert.deepEqual(rig.events.map(e=>e.edge).sort(),['bottom','right']);
  near(rig.events[0].time,-Math.log(.6));near(rig.events[0].normalSpeed,6);
  near(rig.at(2).a.x,13-10*(1-Math.exp(-2)));
  near(rig.at(.1).a.y,5+10*(1-Math.exp(-.1)));
  const stopped=contactRig({duration:2,restitution:0,bodies:{a:disk(0,0,20),b:{...disk(6,0),fixed:true}}});
  near(stopped.at(2).a.x,4);
  for(const bodies of [{},{a:disk(1,1),b:disk(1,2)},{a:{...disk(0,0),mass:0}},{a:disk(0,NaN)}])
    assert.throws(()=>contactRig({duration:1,bodies}));
  assert.throws(()=>contactRig({duration:1,bounds:[0,0,10,10],bodies:{a:disk(4,4,1e6)},restitution:1}),/1024/);
});

test('同时接触不依赖列举顺序，变速倒放保留两条轨迹，冻结段不会重复发声',()=>{
  const a=contactRig({duration:1,bodies:split,restitution:1});
  const b=contactRig({duration:1,bodies:{c:split.c,a:split.a,b:split.b},restitution:1});
  assert.deepEqual(a.events,b.events);assert.equal(a.events.length,2);
  const t=a.events[0].time;
  near(t,a.events[1].time);near(t,.425);
  for(const s of [.99,.43,.05,1,.76]){
    const q=a.at(s);near(q.b.x,q.c.x);near(q.c.y,-q.b.y);near(q.a.y,0);
  }
  const take=motionTake({rig:a,edits:[{from:1,to:0,seconds:2},{from:t,to:t,seconds:.25}]});
  assert.equal(take.events.length,2);
  near(take.events[0].time,1.15);
  near(take.events[1].normalSpeed,a.events[1].normalSpeed/2);
  near(take.at(1.15).a.travel,3.4);
  near(take.at(2.2).a.x,3.4);
});

test('低帧率下绘制接触瞬间，相机保护两个接收者，同一帧只混一次声音',async()=>{
  const win={};
  Function('window',kitClientScript(240,400,null,'follow',[],12))(win);
  const K=win.pixeloopKit,bodies={};
  for(const [id,q] of Object.entries(split))bodies[id]={x:q.x*45-60,y:q.y*45+200,radius:45,vx:q.vx*45};
  const rig=K.contactRig({duration:1,bodies});
  const camera=K.actionStage({rig,subject:'a',draw(){}});
  const frame=Math.round(12*rig.events[0].time);
  const {world,bounds}=camera.at(frame/12);
  for(const q of [world.b,world.c])near(Math.hypot(q.x-world.a.x,q.y-world.a.y),90);
  for(const [x,y,w,h] of Object.values(bounds))assert.ok(x>=0&&y>=0&&x+w<=240&&y+h<=400);
  const hits=await readActionEvents(()=>win.pixeloopActionEvents(),{fps:12,duration:1});
  assert.equal(hits.length,2);assert.ok(hits.every(e=>e.frame===frame&&e.velocity>0));
  const sound=bindActionSounds({fps:12,events:[{kind:'click',action:{subject:'a',event:'impact'},lengthFrames:1}]},hits,1);
  assert.equal(sound.events.length,1);
  near(sound.events[0].pan,(hits[0].pan+hits[1].pan)/2);
  const sample=contactClock([{time:.341,impulse:1},{time:.352,impulse:3}],0,1,12);
  near(sample(4/12),.352);
  for(let i=1;i<=300;i++)assert.ok(sample(i/300)>=sample((i-1)/300));
});

test('镜头进度、拟音和实际相切帧一致，所有参与者在不同画幅内完整保留',async()=>{
  for(const aspectRatio of ['16:9','9:16','4:5'])for(const fps of [12,24,30,60,120])for(const brief of [line,fork,'A ball hits two balls at once','Two discs collide']){
    const duration=5.5;
    const {scenes,brand,plan}=directFilm({title:'接力',brief,duration,fps,aspectRatio});
    const {scenes:shots}=await readScenes('.',{scenes,duration,brand},fps);
    const c=shots[1].continuous;
    assert.equal(c.motif,'transfer');
    const table=transferRig(c.transfer,contactRig);
    assert.equal(plan.events.length,brief===line?4:1);
    const span=shots[1].frames-1;
    const clock=contactClock(table.rig.events,c.from,c.to,span);
    for(const cue of plan.events){
      assert.equal(cue.frame,phaseFrame(shots[1],cue.phase));
      const at=clock(c.from+(cue.frame-shots[1].startFrame)/span*(c.to-c.from));
      near(at,cue.phase);
      const {subject,other}=table.rig.events.find(e=>e.time===at);
      const q=table.rig.at(at);
      near(Math.hypot(q[subject].x-q[other].x,q[subject].y-q[other].y),2*table.radius);
    }
    if(fps!==12)continue;
    const [w,h]=aspectRatio.split(':').map(Number);
    for(let i=0;i<=120;i++){
      const {world,project,scale}=table.view(i/120,w,h);
      for(const q of Object.values(world)){
        const {x,y}=project(q.x,q.y),r=q.radius*scale;
        assert.ok(x-r>=0&&x+r<=w&&y-r>=0&&y+r<=h);
      }
    }
  }
});

test('不接管立体、非圆形、否定和未支持的动作要求，拒绝不完整的参数',()=>{
  for(const brief of ['三个小球依次碰撞，3D 动画','两颗小球不要碰撞','两颗小球撞向方块','三枚圆片撞上墙','八枚圆片依次碰撞','Three balls bounce and collide','两颗小球碰撞后破裂','两枚圆片撞上后反向弹开','Two balls collide and merge']){
    assert.ok(!directFilm({title:'小球',brief}).scenes[0].continuous?.transfer);
  }
  const transfer={count:4,arrangement:'fork',shape:'ball'};
  for(const c of [{motif:'transfer'}, {motif:'transfer',transfer},{motif:'pour',transfer},
    {motif:'transfer',transfer:{...transfer,count:3,unknown:true}}])
    assert.throws(()=>readContinuous({layout:'continuous',continuous:c}));
});

test('短动作保持单镜头，最后一次接触不落进停帧',async()=>{
  for(const fps of [12,24,30,60])for(const seconds of [2,3,4,4.5]){
    const duration=Math.round(seconds*fps)/fps;
    const {scenes,brand,plan}=directFilm({title:'接力',brief:'七枚圆片依次碰撞',duration,fps});
    const {scenes:[scene]}=await readScenes('.',{scenes,duration,brand},fps);
    assert.equal(scenes.length,1);
    assert.equal(scene.continuous.motif,'transfer');
    assert.equal(plan.events.length,6);
    assert.equal(new Set(plan.events.map(e=>e.frame)).size,6);
    assert.ok(plan.events.every(e=>e.frame===phaseFrame(scene,e.phase)&&e.frame<scene.frames-scene.holdFrames));
  }
});

test('横转竖只重混拟音，命中位置保留，手动移动后的拟音不被覆盖',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pl-pan-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const {scenes,plan,brand}=directFilm({title:'接力',brief:line,fps:24,duration:5});
  const raw={scenes,director:plan,brand,fps:24,duration:5,width:1280,height:720};
  const context={dir,raw,assets:[]};
  await stageScore(context);
  const previous=structuredClone(raw);
  assert.ok(previous.studioScore.events[0].pan<0);
  raw.width=720;raw.height=1280;
  assert.ok(await refreshScore({...context,previous}));
  const current=raw.studioScore;
  assert.equal(current.musicSha256,previous.studioScore.musicSha256);
  assert.notEqual(current.foleySha256,previous.studioScore.foleySha256);
  assert.ok(current.events.every(e=>e.pan===0));
  const before=structuredClone(raw);
  raw.avCues.find(c=>c.id===current.events[0].cueId).frame=4;
  await refreshScore({...context,previous:before});
  const switched=structuredClone(raw);
  raw.width=1280;raw.height=720;
  await refreshScore({...context,previous:switched});
  const manual=raw.studioScore.events.find(e=>e.cueId===current.events[0].cueId);
  assert.equal(manual.frame,4);assert.equal(manual.pan,0);
});

test('浏览器乱序取帧、跨镜切点和首尾画面一致',{skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pl-table-'));
  t.after(async()=>{await closeCompositionBrowsers();await rm(dir,{recursive:true,force:true});});
  const chromium=availableChromium(),backend=new NativeComposition({root:dir,chromium});
  t.after(()=>backend.close());
  for(const [brief,aspectRatio] of [[line,'16:9'],[fork,'9:16']]){
    const meta=await backend.createCreative({kind:'film',title:'回声',brief,aspectRatio,duration:5,fps:24,withMusic:false});
    const root=backend.version(meta.projectId,meta.versionId),film=await readTimeline(root);
    await withCompositionPage({root,film,chromium,signal:AbortSignal.timeout(60000)},async({evaluate})=>{
      async function sample(n){
        await evaluate('window.pixeloopCapture('+n/24+')');
        return evaluate('('+function(){
          const el=[...document.querySelectorAll('article')].find(a=>getComputedStyle(a).visibility==='visible');
          return el.querySelector('canvas').toDataURL();
        }.toString()+')()');
      }
      const first=await sample(0),middle=await sample(60);
      assert.ok(first.length>10000&&middle!==first);
      for(const s of film.scenePlan.scenes.slice(1))assert.ok(await sample(s.startFrame-1)===await sample(s.startFrame));
      assert.ok(await sample(119)!==first);
      assert.ok(await sample(0)===first&&await sample(60)===middle);
    });
  }
});
