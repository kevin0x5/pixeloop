import {test} from 'node:test';
import assert from 'node:assert/strict';
import {actionRig} from '../runtime/action-rig.mjs';
import {actionSequence} from '../runtime/action-sequence.mjs';
import {kitClientScript,frameSubject} from '../runtime/composition-kit.mjs';
import {activeActionLinks,bindActionSounds,readActionEvents,verifyActionSounds} from '../runtime/action-sound.mjs';
import {buildScore} from '../runtime/composition-score.mjs';

const close=(a,b,threshold=1e-7)=>assert.ok(Math.abs(a-b)<threshold,a+' vs '+b);

test('阅读时稳住镜头，主体仍按原来的时钟运动',()=>{
  const rig={duration:4,at:t=>({a:{x:150+70*t,y:140,radius:14}})};
  const beats=[{from:0,to:4,impact:1,subject:'a',restFrom:1.5,restUntil:3}];
  for(const take of ['follow','orbit']){
    const camera=actionSequence({width:640,height:360,fps:30,rig,beats,take});
    const pose=t=>{const {cx,cy,zoom,yaw}=camera.at(t);return [cx,cy,zoom,yaw];};
    const held=pose(1.5);
    for(const t of [2.9,2,1.6,2.6])pose(t).forEach((v,i)=>close(v,held[i]));
    assert.notDeepEqual(camera.at(1.5).world,camera.at(2).world);
    assert.notDeepEqual(pose(3.8),held);
    assert.throws(()=>actionSequence({width:640,height:360,rig,beats:[{...beats[0],exitEdge:'left'}],take}),/阅读停留/);
  }
});

test('取景保留运动两端和参照物，绘制与标记使用同一变换',()=>{
  for(const [w,h] of [[1280,720],[720,1280],[900,900]]){
    const win={};
    Function('window',kitClientScript(w,h))(win);
    const boxes=[[w*.3,h*.42,w*.08,h*.09],[w*.6,h*.48,w*.06,h*.08]];
    for(const progress of [0,.3,1]){
      const options={scale:'detail',direction:'right',caption:true,progress};
      const view=win.pixeloopKit.frameSubject(boxes,options);
      const hand=frameSubject(w,h,boxes,options);
      if(!progress)close(view.scale,1);
      else assert.ok(view.scale>1);
      for(const box of boxes){
        const [x,y,bw,bh]=hand.rect(box);
        assert.deepEqual(view.point(...box),[x,y]);
        assert.ok(x>=0&&y>=0&&x+bw<=w&&y+bh<=h*.85);
      }
    }
  }
  assert.throws(()=>frameSubject(640,360,[100,100,-1,3]),/取景|范围/);
});

test('转轴、移动关节和手持物共用局部坐标，脱离继承转速和切向速度',()=>{
  const rig=actionRig({duration:2,gravity:200,tracks:{
    tip:{radius:4,keys:[{t:0,attach:'arm',x:50}]},
    ball:{radius:6,keys:[{t:0,attach:'tip',x:10},{t:1,attach:'tip',x:10,event:'letGo'},{t:2,mode:'release'}]},
    arm:{radius:8,keys:[{t:0,x:100,y:180},{t:1,x:110,y:180,z:6,angle:-Math.PI/2,mode:'accelerate'}]}
  },constraints:[{type:'touch',id:'ball',other:'tip',from:0,to:1,tolerance:0}]});
  const pos=t=>rig.at(t).ball;
  close(pos(.5).angle,-Math.PI/8);
  close(pos(1).x,110);close(pos(1).y,120);
  const velocity=20-60*Math.PI;
  close(pos(2).x,110+velocity);close(pos(2).y,220);close(pos(2).z,18);
  close(pos(2).angle,-1.5*Math.PI);
  for(const dt of [1e-6,-1e-6]){
    close((pos(1+dt).x-pos(1).x)/dt,velocity,.002);
    close((pos(1+dt).y-pos(1).y)/dt,0,.002);
  }
  const saved=pos(1.51);
  for(const t of [2,0,.52,.98])pos(t);
  assert.deepEqual(pos(1.51),saved);
  assert.deepEqual(rig.cues(60).map(c=>c.frame),[60]);
});

test('关节在离手时转向，使用入射速度。曲线与不兼容输入有明确边界',()=>{
  function build(last){
    return actionRig({duration:2,gravity:300,tracks:{
      grip:{radius:1,keys:[{t:0,x:10,y:20},{t:1,x:90,y:20},{t:2,x:10,y:20}]},
      held:{radius:1,keys:[{t:0,attach:'grip',x:30,angle:0},{t:2,attach:'grip',x:30,angle:Math.PI}]},
      item:{radius:2,keys:[{t:0,attach:'held',x:10},{t:1,attach:'held',x:10},last]},
    }});
  }
  const rig=build({t:2,mode:'release',impulse:{y:-160},spin:0});
  const p=rig.at(2).item;
  close(p.x,200-5*Math.PI);close(p.y,20);close(p.angle,Math.PI/2);
  for(const args of [{x:1},{attach:'held'},{impulse:{z:Infinity}},{spin:NaN}])
    assert.throws(()=>build({t:2,mode:'release',...args}),/脱离/);
  const brake=actionRig({duration:1,tracks:{a:{radius:1,keys:[{t:0,x:0,y:0},{t:1,x:100,y:0,mode:'brake'}]}}});
  close(brake.at(.5).a.x,75);
});

const beats=[{from:0,to:1.5,impact:1,subject:'a',partner:'b',scale:'detail'},
  {from:1.5,to:3,impact:2,subject:'b',scale:'medium'}];
const opts={width:640,height:360,beats,rig:{duration:3,at:t=>({
  a:{x:600-550*Math.min(1,Math.abs(t-1)/.18),y:110,radius:12},
  b:{x:624-Math.max(0,t-1.5)*340,y:110,radius:12}
})}};
test('高速接触前预留两端空间，交接不跳切，取景对播放顺序和帧率稳定',()=>{
  for(const take of ['follow','orbit'])for(const fps of [12,24,25,30,60,120]){
    const camera=actionSequence({...opts,take,fps});
    const samples=Array.from({length:fps*3},(_,i)=>camera.at(i/fps));
    const lock=samples[fps];
    for(let i=0;i<samples.length;i++){
      const s=samples[i];
      for(const key of i<1.5*fps?['a','b']:['b']){
        const [x,y,w,h]=s.bounds[key];
        assert.ok(x>=0&&y>=0&&x+w<=640&&y+h<=360,JSON.stringify({i,key,take,fps,x,y,w,h}));
      }
      if(Math.abs(i/fps-1)<.065)for(const k of ['cx','cy','yaw','zoom'])close(s[k],lock[k]);
      if(i)assert.ok(Math.abs(Math.log(s.zoom/samples[i-1].zoom))<1.45/fps);
      assert.deepEqual(s.world,opts.rig.at(i/fps));
    }
    for(let i=samples.length-1;i>=0;i-=3)assert.deepEqual(camera.at(i/fps).bounds,samples[i].bounds);
  }
});
test('计划出画时停止跟随，相邻镜头交接后继续，画面时钟照常前进',()=>{
  const rig={duration:4,at:t=>({a:{x:100+t*350,y:90,radius:6},b:{x:180,y:90,radius:8}})};
  const camera=actionSequence({...opts,rig,beats:[{from:0,to:2,impact:1,exitEdge:'right',subject:'a'},
    {from:2,to:4,impact:3,subject:'b'}]});
  const pose=t=>{const {cx,cy,zoom}=camera.at(t);return [cx,cy,zoom]};
  assert.deepEqual(pose(1),pose(1.94));
  assert.ok(camera.at(1.94).bounds.a[0]>640);
  assert.ok(pose(3)[0]<pose(1)[0]);
  assert.ok(Math.abs(pose(1.99)[0]-pose(2)[0])<2);
  assert.throws(()=>actionSequence({...opts,beats:beats.slice().reverse()}),/跟拍/);
  assert.throws(()=>actionSequence({...opts,beats:[]}),/分镜/);
});

test('声音按每次接触的帧和选定机位定位，重复配音保留显式声像，错位会退回',async()=>{
  const win={};
  Function('window',kitClientScript(640,360,null,'follow',beats))(win);
  const K=win.pixeloopKit;
  const rig=K.actionRig({duration:3,tracks:{
    a:{radius:8,keys:[{t:0,x:80,y:120},{t:3,x:550,y:120,mode:'bounce',count:3,restitution:1}]},
    b:{radius:4,keys:[{t:0,x:245,y:120}]}
  }});
  let drawn;
  K.actionStage({rig,draw:s=>{drawn=s.bounds;}});
  win.pixeloopFrame(1.2);
  assert.deepEqual(drawn,win.pixeloopSubjectBounds(1.2));
  const film={fps:30,duration:3};
  const evaluate=async()=>win.pixeloopActionEvents();
  const events=await readActionEvents(evaluate,film);
  const hit={kind:'click',action:{subject:'a',event:'impact'},lengthFrames:4};
  const mapped=bindActionSounds({fps:30,events:[hit,{...hit,pan:0}]},events,3);
  const plan=buildScore(3,mapped);
  assert.deepEqual(plan.events.map(e=>e.frame),[30,60,89,30,60,89]);
  assert.equal(plan.events[2].lengthFrames,1);
  assert.ok(plan.events[0].pan<0&&plan.events[2].pan>0);
  assert.equal(plan.events[3].pan,0);
  assert.equal(plan.events[0].startSample,48000);
  for(const ev of [{...hit,frame:1},{...hit,action:{subject:'b',event:'no'}}])
    assert.throws(()=>bindActionSounds({fps:30,events:[ev]},events,3),/动作|事件/);
  const score={...plan,tracks:[{src:'one.wav',role:'foley'}]};
  const tracks=[{src:'one.wav',start:0,duration:3,offset:0}];
  const actionLinks=activeActionLinks(score,tracks,30);
  assert.equal(actionLinks.length,1);
  const failures=[];
  const verify=read=>verifyActionSounds({...film,actionLinks},read,item=>failures.push(item));
  await verify(evaluate);
  const rapid=async()=>[...(await evaluate()),{subject:'a',name:'impact',time:1.003,pan:.4}];
  const repeated=bindActionSounds({fps:30,events:[hit]},await readActionEvents(rapid,film),3);
  assert.deepEqual(repeated.events.map(e=>e.frame),[30,60,89]);
  await verify(rapid);
  assert.deepEqual(failures,[]);
  await verify(async()=>(await evaluate()).map(e=>({...e,time:e.time-.1})));
  assert.match(failures[0].reason,/30.*27/);
  assert.deepEqual(activeActionLinks(score,[],30),[]);
});
