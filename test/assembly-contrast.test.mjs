import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {actionRig} from '../runtime/action-rig.mjs';
import {comparePcm} from '../runtime/composition-audio-analysis.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';

test('移动和旋转中的接收面先对齐再吸合，落定帧只有一次真实接触',()=>{
  const tracks={socket:{radius:6,keys:[{t:0,x:0,y:0},{t:3,x:24,y:20,z:4,angle:1.2}]},
    tip:{radius:4,keys:[{t:0,x:64,y:-20,angle:.8},{t:2,mode:'dock',attach:'socket',x:10,y:0}]}};
  const rig=actionRig({duration:3,tracks,constraints:[
    {type:'separate',id:'tip',other:'socket',from:0,to:2,tolerance:0},
    {type:'touch',id:'tip',other:'socket',from:2,to:3,tolerance:0}]});
  assert.deepEqual(rig.cues(30),[{frame:60,kind:'action',id:'hit1',label:'dock'}]);
  const first=rig.at(0);
  assert.equal(first.tip.x,64);
  const gap=t=>{
    const {socket:a,tip:b}=rig.at(t);
    return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
  };
  assert.ok(gap(.7)>gap(1.8)&&gap(1.8)>gap(2));
  assert.ok(Math.abs(rig.at(1.8).tip.angle-rig.at(1.8).socket.angle)<1e-8);
  assert.ok(Math.abs(gap(3)-10)<1e-8);
  assert.deepEqual(rig.at(0),first);
  assert.throws(()=>actionRig({duration:3,tracks:{a:{radius:1,keys:[{t:0,x:0,y:0},{t:2,mode:'dock',x:1,y:1}]}}}));
});

test('物体到达对应的接收区，分流过程中没有互穿，交换终点或途中相交会被识别',()=>{
  const move=(x,y)=>({radius:2,keys:[{t:0,x,y:0},{t:2,x:y,y:20}]});
  const tracks={a:move(-4,-16),b:move(4,4)};
  const constraints=[{type:'zone',id:'a',at:2,x:-16,y:20,radius:2,tolerance:0},
    {type:'zone',id:'b',at:2,x:4,y:20,radius:2,tolerance:0},
    {type:'separate',id:'a',other:'b',from:0,to:2}];
  assert.equal(actionRig({duration:2,tracks,constraints}).at(2).b.x,4);
  assert.throws(()=>actionRig({duration:2,tracks,constraints:[{...constraints[0],id:'b'}]}),/进入/u);
  assert.throws(()=>actionRig({duration:2,tracks:{a:move(-4,4),b:move(4,-4)},constraints:[constraints[2]]}),/穿透/u);
});

test('静音、只改响度、同源静段变化和无声边界',()=>{
  const sound=(factor,noise)=>{
    const b=Buffer.alloc(32000);
    for(let i=0;i<16000;i++){
      const signal=i%8000<4000?8000*Math.sin(.3*i):0;
      b.writeInt16LE(Math.round(factor*(signal+noise*Math.cos(1.9*i))),i*2);
    }
    return b;
  };
  const a=sound(1,900);
  assert.equal(comparePcm(a,sound(0,0)).status,'silent');
  const gain=comparePcm(a,sound(.5,900));
  assert.equal(gain.status,'same-or-scaled');
  assert.ok(Math.abs(gain.quietDeltaDb-gain.loudDeltaDb)<.04);
  const changed=comparePcm(a,sound(1,90));
  assert.equal(changed.status,'different');
  assert.equal(changed.needsListening,true);
  assert.ok(changed.quietDeltaDb < -18&&Math.abs(changed.loudDeltaDb)<.2);
  assert.throws(()=>comparePcm(a,Buffer.alloc(20)));
});

test('桌面音频工具只对照工程内的两个片段并显式报告截短',{skip:!process.env.PIXELOOP_TEST_NATIVE},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pl-listen-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  try{
    const tools=new Map();
    registerCompositionTools({backend,install:(name,d,s,call)=>tools.set(name,call)});
    const analyze=tools.get('pixeloop_audio_anchors');
    const {projectId}=await backend.create({title:'对照',brief:'音频',options:{fps:24,duration:3}});
    const paths=[];
    for(const [i,gain] of [1,.34].entries()){
      const file=join(root,i+'.wav');
      execFileSync('ffmpeg',['-nostdin','-loglevel','error','-f','lavfi','-i','sine=frequency=321:sample_rate=8000:duration=2',
        '-af','volume='+gain,file]);
      const asset=await backend.importMedia(projectId,'track'+i,file,i+'.wav');
      paths.push(asset.path);
    }
    const req={projectId,path:paths[0]};
    const {comparison}=await analyze({...req,comparison:{path:paths[1],duration:3}});
    assert.equal(comparison.status,'same-or-scaled');
    assert.ok(comparison.truncated);
    await assert.rejects(analyze({...req,comparison:{path:'unregistered.wav'}}),/导入/u);
    await assert.rejects(analyze({...req,comparison:{path:paths[1],duration:0}}),/片段/u);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});
