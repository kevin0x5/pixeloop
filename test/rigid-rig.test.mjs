import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {rigidRig} from '../runtime/rigid-rig.mjs';
import {motionTake} from '../runtime/motion-take.mjs';
import {planarSeparation,readPositions} from '../runtime/action-evidence.mjs';
import {getRigidStudy} from '../runtime/rigid-study.mjs';
import {contactClock} from '../runtime/contact-rig.mjs';
import {kitClientScript} from '../runtime/composition-kit.mjs';
import {directFilm} from '../runtime/film-director.mjs';
import {readContinuous,phaseFrame} from '../runtime/continuous-direction.mjs';
import {readScenes} from '../runtime/composition-scenes.mjs';
import {stageScore,refreshScore} from '../runtime/creative-score.mjs';
import {synthesizeSfxTrack} from '../runtime/synth-engine.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {readTimeline,withCompositionPage,availableChromium,closeCompositionBrowsers} from '../runtime/composition-render.mjs';

const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const floor={x:0,y:.5,width:40,height:1,fixed:true};
const ball={x:0,y:-.5,radius:.5};
const row='一颗黄铜球沿斜坡滚下，依次撞倒六块多米诺骨牌，无字幕';
const tower='小球从右向左沿斜坡滚下，撞倒五层积木塔，无字幕';
const scratch=async t=>{
  const dir=await mkdtemp(join(tmpdir(),'pl-rigid-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
};

test('下落与反弹在接触前后分别服从重力和恢复系数',()=>{
  const r=rigidRig({duration:2,gravity:10,restitution:.5,bodies:{floor,ball:{...ball,y:-1.75}}});
  const hit=r.events[0];
  near(hit.time,.5);near(hit.normalSpeed,5);near(hit.impulse,7.5);
  near(r.at(.25).ball.y,-1.4375);near(r.at(hit.time).ball.y,-.5);
  near(r.at(hit.time-.000001).ball.vy,5,.0001);near(r.at(hit.time).ball.vy,-2.5);
  assert.ok(r.events.length>=4&&r.events.length<=8);
  assert.ok(r.events.every(e=>e.other==='floor'&&e.subject==='ball'));
  near(r.at(2).ball.y,-.5,.0001);near(r.at(2).ball.vy,0);
  assert.deepEqual(r.at(-1),r.at(0));assert.deepEqual(r.at(6),r.at(2));
  assert.throws(()=>r.at(NaN));
});

test('高速穿越薄板会反弹，偏心碰撞有角动量，正中碰撞不自旋',()=>{
  const wall={x:1,y:0,width:.02,height:2,fixed:true};
  const a={x:0,y:0,radius:.04,vx:480};
  const rig=rigidRig({duration:.01,bodies:{a,wall},restitution:1,gravity:0,rate:120});
  near(rig.events[0].time,.95/480);near(rig.at(.01).a.vx,-480);
  assert.ok(rig.at(.01).a.x<0);
  function thrust(y){
    const bodies={ball:{x:-1,y,radius:.1,vx:4},box:{x:0,y:0,width:.35,height:1}};
    return rigidRig({duration:.25,bodies,friction:0,rolling:0,gravity:0,restitution:.5}).at(.25);
  }
  const high=thrust(-.31),low=thrust(.31);
  near(high.box.vx+high.ball.vx,4);near(high.box.spin,-low.box.spin);
  assert.ok(high.box.spin>1);near(thrust(0).box.spin,0);
});

test('相邻支撑不会滑移、抖动或在静止时持续触发拟音',()=>{
  const bodies={floor};
  for(let i=0;i<12;i++)bodies['cube'+i]={x:0,y:-.5-i,width:1,height:1};
  const r=rigidRig({bodies,duration:3,impactSpeed:0});
  assert.equal(r.events.length,0);
  for(const t of [.4,1,2.9,3]){
    const p=r.at(t).cube11;
    near(p.x,0,.001);near(p.y,-11.5,.002);near(p.angle,0,.001);
  }
});

test('无滑动滚动、滚阻、动摩擦和离地自旋分别生效',()=>{
  const track=(rolling,spin=2,friction=.58)=>rigidRig({duration:3,rolling,friction,
    bodies:{floor,ball:{...ball,vx:1,spin}}}).at(3).ball;
  near(track(0).x,3);near(track(0).angle,6);
  near(track(.09).vx,0);near(track(.09).spin,0);
  near(track(0,0,0).x,3);near(track(0,0,0).spin,0);
  const slip=track(0,0);
  near(slip.vx,2/3,.001);near(slip.spin*slip.radius,slip.vx);
  const free=rigidRig({gravity:[-1,0],rolling:1,duration:1,bodies:{ball:{...ball,spin:10}}});
  near(free.at(1).ball.spin,10);near(free.at(1).ball.x,-.5);
});

test('拒绝重叠、含混形状、非有限值和失控计算',()=>{
  const bad=[{bodies:{floor}},{bodies:{ball,b:ball}},{bodies:{ball:{...ball,width:1}}},
    {bodies:{ball:{...ball,mass:0}}},{bodies:{ball:{...ball,spin:Infinity}}},
    {bodies:{ball,floor:{...floor,vx:1}}},{bodies:{ball:{...ball,radius:.001,vx:1e6}}},
    {bodies:{a:{...ball,x:0},b:{width:2,height:2,x:0,y:0,angle:.7}}},
    {rate:0},{gravity:[1]},{duration:31},{rolling:-1},{friction:2},{restitution:1.4}];
  for(const input of bad)assert.throws(()=>rigidRig({duration:1,bodies:{ball},...input}),/刚体运动/);
});

test('剪辑后保留旋转边界，反放时间戳镜像，冻结不会重放撞击',()=>{
  const bodies={a:{...ball,y:-1.7},b:{x:2,y:-1,width:.6,height:1,angle:.25},floor};
  const rig=rigidRig({bodies,duration:1});
  const other=rigidRig({duration:1,bodies:Object.fromEntries(Object.entries(bodies).reverse())});
  assert.deepEqual(rig.events,other.events);
  for(const t of [.9,.2,.55,1,0,.9])assert.deepEqual(rig.at(t),other.at(t));
  const take=motionTake({rig,edits:[{from:1,to:0,seconds:2},{from:0,to:0,seconds:.3}]});
  assert.equal(take.events.length,rig.events.length);
  for(const [i,e] of take.events.entries()){
    const src=rig.events.at(-1-i);
    near(e.time,(1-src.time)*2);near(e.normalSpeed,src.normalSpeed/2);
    near(take.at(e.time).b.angle,rig.at(src.time).b.angle);
  }
  for(const t of [.13,.65,1.78,2.2]){
    const p=take.at(t).b;
    assert.equal(p.shape,'box');near(p.halfWidth,.3*Math.abs(Math.cos(p.angle))+.5*Math.abs(Math.sin(p.angle)));
    assert.equal(take.at(t).floor.fixed,true);
  }
});

test('渲染工具的跟拍不被整块地面拉远，审片能区分斜边缝隙和穿透',()=>{
  const win={};
  Function('window',kitClientScript(400,400,null,'follow',[],24))(win);
  const K=win.pixeloopKit;
  const rig=K.rigidRig({duration:1,gravity:700,bodies:{
    floor:{...floor,width:8000,x:200,y:310,height:20},a:{x:200,y:165,width:70,height:40,material:'wood'}}});
  const cam=K.actionStage({rig,subject:'a',draw(){}});
  const hit=win.pixeloopActionEvents()[0];
  assert.equal(hit.material,'wood');assert.ok(hit.velocity>0);
  const {bounds,zoom}=cam.at(hit.time);
  assert.ok(zoom>.9);near(bounds.a[2]/bounds.a[3],1.75);
  const sample=Function('window','return ('+readPositions.toString()+')')(win)(['a','floor'],hit.time);
  near(planarSeparation(sample.a,sample.floor),0,.001);
  const a={world:[0,0,0],worldShape:[1,.1,Math.PI/4]};
  const over=d=>({world:[-d/Math.SQRT2,d/Math.SQRT2,0],worldShape:[.1]});
  near(planarSeparation(a,over(.2)),0);near(planarSeparation(over(.27),a),.7);
  near(planarSeparation(a,{...over(.15),worldShape:a.worldShape}),-.5);
  assert.equal(planarSeparation(a,{world:[0,0,0]}),undefined);
});

test('每个数量都实际完成倾倒、落地和停稳，跟拍时不丢小球或撞击对象',()=>{
  for(const arrangement of ['row','tower'])for(let count=3;count<=(arrangement==='row'?9:5);count++){
    const options={arrangement,count};
    const s=getRigidStudy(options),last=s.rig.at(s.stop);
    const first=s.rig.events.find(e=>e.other==='block1'&&e.subject==='ball');
    assert.ok(first);
    for(const id of s.ids){
      const p=last[id],before=s.rig.at(first.time-.01)[id];
      near(before.x,s.bodies[id].x,.002);near(before.angle,0,.002);
      assert.ok(Math.hypot(p.vx,p.vy,p.spin*p.radius)<.08);
      assert.ok(p.y+p.halfHeight<.003);
      if(arrangement==='row')assert.ok(p.angle>1);
    }
    if(arrangement==='tower')assert.ok(last[s.ids.at(-1)].y>-.75);
    // A resting end pose does not rule out tunnelling during impact.
    // Audit the whole take against independently projected world shapes.
    for(let i=0;i<=Math.ceil(s.stop*240);i++){
      const t=Math.min(i/240,s.stop);
      const parts=Object.values(s.rig.at(t)).map(p=>({
        fixed:p.fixed,world:[p.x,p.y,0],worldShape:p.width?[p.width/2,p.height/2,p.angle]:[p.radius]
      }));
      for(let j=0;j<parts.length;j++)for(let k=0;k<j;k++){
        if(parts[j].fixed&&parts[k].fixed)continue;
        const gap=planarSeparation(parts[j],parts[k]);
        assert.ok(gap>-.01,'overlap at '+arrangement+' '+count+' / '+t+'s');
      }
    }
    for(const [w,h] of [[16,9],[9,16],[4,5]])for(let i=0;i<=90;i++){
      const {world,project,scale}=s.view(i/90,w,h);
      for(const id of ['ball',...s.ids]){
        const p=world[id],{x,y}=project(p.x,p.y);
        if(w<h&&i*s.stop/90<first.time-.02&&id!=='ball')continue;
        const rx=((p.halfWidth??p.radius)+(p.width?.06:0))*scale;
        const ry=((p.halfHeight??p.radius)+(p.width?.06:0))*scale;
        assert.ok(x>=rx&&x+rx<=w&&y>=ry&&y+ry<=h,[arrangement,count,w,i,id,x,y,rx,ry].join('/'));
      }
    }
  }
});

test('导演识别两种明确请求，拒绝不支持的材质、动作、数量与混合参数',()=>{
  const direct=brief=>directFilm({title:'惯性',brief,duration:6}).scenes[0].continuous?.rigid;
  assert.deepEqual(direct(row),{arrangement:'row',count:6,direction:'right'});
  assert.deepEqual(direct(tower),{arrangement:'tower',count:5,direction:'left'});
  assert.equal(direct('A brass ball rolls down a ramp and knocks over a stack of four wooden blocks').count,4);
  for(const brief of ['3D 动画，'+row,row.replace('六块','十块'),row.replace('一颗','两颗'),
    row.replace('撞倒','不要撞倒'),tower.replace('五层','六层'),'玻璃球沿斜坡滚下撞倒一排骨牌',
    '小球滚下斜坡撞碎玻璃','A ball rolls down a ramp without hitting the dominoes'])assert.equal(direct(brief),undefined,brief);
  for(const rigid of [null,{}, {arrangement:'tower',count:6},{...direct(row),foo:true},{...direct(tower),direction:'up'}])
    assert.throws(()=>readContinuous({layout:'continuous',continuous:{motif:'rigid',rigid}}));
  assert.throws(()=>readContinuous({layout:'continuous',continuous:{motif:'pour',rigid:direct(row)}}));
});

test('低帧率、慢镜头与镜头边界共用接触时刻，声像随左右反转',async()=>{
  for(const brief of [row,tower])for(const fps of [12,24,30,60,120])for(const duration of [2,5,7.5]){
    const {scenes,brand,plan}=directFilm({title:'传递',brief,duration,fps});
    const {scenes:shots}=await readScenes('.',{scenes,duration,brand},fps);
    const cfg=shots[0].continuous.rigid;
    const stage=getRigidStudy(cfg);
    const reverse=getRigidStudy({...cfg,direction:cfg.direction==='left'?'right':'left'}).sounds('16:9');
    assert.equal(plan.events.length,stage.events.length);
    for(const [i,cue] of plan.events.entries()){
      const shot=shots.find(s=>s.id===cue.sceneId);
      const {from,to}=shot.continuous,span=shot.frames-Math.max(1,shot.holdFrames??0);
      const strongest=plan.events.filter(e=>e.frame===cue.frame).sort((a,b)=>b.impulse-a.impulse)[0];
      const clock=contactClock(stage.events,from,to,span);
      near(clock(from+(cue.frame-shot.startFrame)*(to-from)/span),strongest.phase);
      assert.equal(cue.frame,phaseFrame(shot,cue.phase));
      near(cue.pan,-reverse[i][4].pan);
      assert.ok(cue.velocity>0&&['wood','metal'].includes(cue.material));
    }
  }
});

test('同帧自动撞击只混一次，手动拟音仍独立播放，木材和金属音色不同',async t=>{
  const dir=await scratch(t);
  const cue={kind:'knock',semantic:'contact',material:'wood',frame:9,at:.3,phase:.3,impulse:.5};
  const mix=async(name,events)=>{
    const output=join(dir,name+'.wav');
    const {eventCount}=await synthesizeSfxTrack({duration:1,output,events});
    return {eventCount,data:await readFile(output)};
  };
  const wood=await mix('wood',[cue]);
  const mixed=await mix('double',[{...cue,material:'metal',impulse:.2},cue]);
  assert.equal(mixed.eventCount,1);assert.ok(wood.data.equals(mixed.data));
  assert.ok(!wood.data.equals((await mix('metal',[{...cue,material:'metal'}])).data));
  assert.equal((await mix('manual',[cue,{...cue,phase:undefined}])).eventCount,2);
});

test('改变画幅重算拟音位置，手调时刻优先，保持原配乐',async t=>{
  const dir=await scratch(t);
  const {scenes,plan,brand}=directFilm({title:'连锁',brief:row,fps:24,duration:5});
  const raw={scenes,director:plan,brand,fps:24,duration:5,width:1280,height:720};
  const context={dir,raw,assets:[]};
  await stageScore(context);
  const previous=structuredClone(raw);
  raw.width=720;raw.height=1280;
  assert.ok(await refreshScore({...context,previous}));
  const current=raw.studioScore;
  assert.equal(current.musicSha256,previous.studioScore.musicSha256);
  assert.notEqual(current.foleySha256,previous.studioScore.foleySha256);
  const sounds=getRigidStudy(scenes[0].continuous.rigid).sounds('9:16');
  for(const [i,e] of current.events.entries()){
    near(e.pan,sounds[i][4].pan);assert.equal(e.material,sounds[i][4].material);
  }
  const before=structuredClone(raw),id=current.events[0].cueId,pan=current.events[0].pan;
  raw.avCues.find(c=>c.id===id).frame=4;
  await refreshScore({...context,previous:before});
  const switched=structuredClone(raw);
  raw.width=1280;raw.height=720;
  await refreshScore({...context,previous:switched});
  const manual=raw.studioScore.events.find(e=>e.cueId===id);
  assert.equal(manual.frame,4);near(manual.pan,pan);
});

test('真实画布乱序跳播与切镜连续，绘制、审片坐标和声音使用同一时钟',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const dir=await scratch(t);
  const chromium=availableChromium(),backend=new NativeComposition({root:dir,chromium});
  t.after(async()=>{await backend.close();await closeCompositionBrowsers();});
  for(const [brief,aspectRatio] of [[row,'16:9'],[tower,'9:16']]){
    const meta=await backend.createCreative({kind:'film',title:'运动',brief,aspectRatio,duration:5,fps:24,withMusic:false});
    const root=backend.version(meta.projectId,meta.versionId),film=await readTimeline(root);
    const scenes=film.scenePlan.scenes;
    const stage=getRigidStudy(scenes[0].continuous.rigid);
    const {plan}=directFilm({title:'运动',brief,aspectRatio,duration:5,fps:24});
    await withCompositionPage({root,film,chromium,signal:AbortSignal.timeout(60000)},async({evaluate})=>{
      async function sample(n){
        await evaluate('window.pixeloopCapture('+n/24+')');
        return evaluate('('+function(){
          const el=[...document.querySelectorAll('article')].find(a=>getComputedStyle(a).visibility==='visible');
          return el.querySelector('canvas').toDataURL();
        }.toString()+')()');
      }
      const first=await sample(0),mid=await sample(60);
      assert.ok(first!==mid&&mid.length>10000);
      for(const s of scenes.slice(1))assert.ok(await sample(s.startFrame-1)===await sample(s.startFrame));
      assert.ok(await sample(119)!==first&&await sample(60)===mid&&await sample(0)===first);
      for(const {frame,phase} of plan.events){
        const positions=await evaluate('window.pixeloopWorldAt('+frame/24+')');
        const bounds=await evaluate('window.pixeloopSubjectBounds('+frame/24+')');
        const {world,sign}=stage.view(phase,film.width,film.height);
        for(const id of ['ball',...stage.ids]){
          assert.ok(bounds[id][2]>0);
          near(positions[id].x,sign*world[id].x,.001);near(positions[id].angle,sign*world[id].angle,.001);
        }
      }
    });
  }
});
