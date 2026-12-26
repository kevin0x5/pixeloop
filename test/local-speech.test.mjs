import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,symlink,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {keepOrder,shouldListen,speechReader,speechPCM,speechRows,localTranscript} from '../runtime/local-speech.mjs';
import {directMaterials} from '../runtime/material-direction.mjs';
import {readMaterial,materialView} from '../runtime/material-stage.mjs';

const work=(requirements='',duration=8)=>({requirements,title:'讲解',format:{fps:24,duration},
  recordings:[{placed:true,duration,start:0,pauses:[duration/2],pauseLengths:[.7]}]});
const image=(i,extra={})=>({name:'IMG_00'+i+'.png',path:'assets/'+i+'.png',background:[20,42,31],size:[1200,1200],
  sharpness:6,contrast:25,exposure:72,focus:[.12,.1,.77,.79],groups:[],...extra});
const ocr=(text,x=.1)=>({text,box:[x,.4,.15,.11],confidence:.92});
const spoken=(...phrases)=>({kind:'local-asr',rows:phrases.map((text,i)=>({text,start:i*4,end:i*4+4,confidence:.82}))});
const grid=(w,h,x=.16)=>({rgb:[200,93,20],boxes:Array.from({length:w*h},(_,i)=>[x+i%w*.11,.20+Math.floor(i/w)*.11,.09,.09])});
const paths=cut=>cut.scenes.map(s=>s.asset);
async function temporary(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-speech-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return root;
}

test('skip transcription by request, for fixed orders or a single photo',()=>{
  for(const brief of ['按原顺序','按照文件名顺序','不要转文字','不必识别语音','skip transcription','keep the original order'])
    assert.equal(shouldListen(brief,3,{}),false,brief);
  assert.equal(keepOrder('不要按上传顺序，按讲解内容来'),false);
  assert.equal(shouldListen('图片打乱了，按原声配图',3,{}),true);
  assert.equal(shouldListen('不要字幕',2,{}),true);
  assert.equal(shouldListen('',1,{}),false);
  assert.equal(shouldListen('',2,{PIXELOOP_ASR_DISABLE:'1',PIXELOOP_ASR_MODEL:'/opt/model'}),false);
});

test('missing, altered, linked or disabled reader never launches an installer',async t=>{
  const root=await temporary(t);
  const env={PIXELOOP_ASR_HOME:join(root,'does-not-exist')};
  assert.equal(await speechReader(env),undefined);
  await assert.rejects(speechReader({PIXELOOP_ASR_MODEL:'relative.bin'}));
  await writeFile(join(root,'install.json'),'{}');
  await assert.rejects(speechReader({PIXELOOP_ASR_HOME:root}));
  await symlink(root,env.PIXELOOP_ASR_HOME,'dir');
  await assert.rejects(speechReader(env));
  assert.equal(await speechReader({...env,PIXELOOP_ASR_DISABLE:'1'}),undefined);
});

test('speech times follow actual breaths and placed take offsets. Reject weak, noisy and invalid segments',()=>{
  const take={duration:9,start:13,pauses:[3.9],pauseLengths:[1.1]};
  const output=['0\t4.4\t.88\t.02\t第一段','4.4\t9.2\t.72\t.01\t第二段',
    '9\t10\t.95\t.01\t不在范围'].join('\n');
  assert.deepEqual(speechRows(output,take),[
    {text:'第一段',start:13,end:16.9,confidence:.88},{text:'第二段',start:16.9,end:22,confidence:.72}]);
  for(const line of ['0\t1\t.91\t.8\t噪声','0\t2\t.2\t0\t弱','0\tNaN\t.9\t0\t无效','0\t3\t.82\t0\t[音乐]',
    '0\t3\t.73\t0\t重复重复重复重复','0\t2\t.8\t0\t第一段\n1\t4\t.7\t0\t时间倒流'])
    assert.deepEqual(speechRows(line,take),[]);
});

test('stereo transcription survives phase cancellation without editing the source and rejects a steady tone',()=>{
  const raw=Buffer.alloc(16000*4);
  assert.equal(speechPCM(raw),undefined);
  for(let i=0;i<16000;i++){
    const v=Math.round(Math.sin(2*Math.PI*i/40)*1700);
    raw.writeInt16LE(v,i*4);raw.writeInt16LE(-v,i*4+2);
  }
  assert.equal(speechPCM(raw),undefined);
  raw.fill(0,0,16000);
  const copy=Buffer.from(raw),mono=speechPCM(raw);
  assert.equal(mono.length,32000);assert.ok(mono.readInt16LE(18020)>10000);
  assert.deepEqual(copy,raw);
});

test('shuffled anonymous photos use subjects, face count and colors. No provisional words persisted or displayed',()=>{
  const media=[image(0,{labels:[{name:'adult_cat',confidence:.93}]}),
    image(1,{colors:[{rgb:[25,40,240],share:.29}]}),
    image(2,{faces:[[.3,.4,.05,.05],[.5,.4,.05,.05]]})];
  const speech=spoken('先看蓝色的天空','画面里有两个人','最后看小猫');
  const cut=directMaterials(work('',12),{media,speech});
  assert.deepEqual(paths(cut),[media[1].path,media[2].path,media[0].path]);
  assert.deepEqual(cut.plan.shots.map(s=>s.why),['color','faces','subject']);
  assert.ok(cut.scenes.every(s=>!s.cues&&!s.caption&&!s.material.effect));
  assert.doesNotMatch(JSON.stringify(cut),/先看蓝色|画面里有|最后看小猫|transcript/);
  assert.deepEqual(paths(directMaterials(work('按上传顺序',12),{media,speech})),media.map(m=>m.path));
});

test('resolve simplified or homophonic OCR matches without guessing labels or routes',()=>{
  const media=[image(0,{words:[ocr('终点')]}),image(1,{words:[ocr('水源'),ocr('过滤网',.48)]})];
  const speech=spoken('水圓和過濾往','終點');
  speech.keys=new Map([['水圓和過濾往',['水圆和过滤往','shui yuan he guo lu wang']],
    ['終點',['终点','zhong dian']],['水源',['水源','shui yuan']],['过滤网',['过滤网','guo lu wang']]]);
  const cut=directMaterials(work(),{media,speech});
  assert.deepEqual(paths(cut),[media[1].path,media[0].path]);
  assert.equal(cut.plan.shots[0].why,'sound');
  assert.equal(cut.plan.shots[0].matchedLabel,undefined);
  assert.equal(cut.plan.shots[1].matchedLabel,'终点');
  assert.ok(cut.scenes.every(s=>!s.material.effect));
});

test('anchor unique evidence, retain ambiguous order and do not discard requested images',()=>{
  const media=[image(1,{words:[ocr('树叶')]}),image(2,{words:[ocr('树叶')]}),image(3,{words:[ocr('气孔')]})];
  for(const speech of [spoken('树叶','树叶','这张图'),spoken('气孔','气孔','另外一张'),
      spoken('不是气孔','看这里','说明')]){
    const cut=directMaterials(work('',12),{media,speech});
    assert.deepEqual(paths(cut),media.map(m=>m.path));
    assert.ok(cut.plan.shots.every(s=>s.risk.includes('unconfirmed')));
  }
  const speech=spoken('气孔','树叶');
  const withExtra=[media[0],image(4),media[2]];
  assert.deepEqual(paths(directMaterials(work(),{media:withExtra,speech})),[media[2].path,media[0].path]);
  assert.equal(directMaterials(work('每张图片都用上'),{media:withExtra,speech}).scenes.length,3);
  speech.rows[0].confidence=.42;
  assert.equal(directMaterials(work(),{media:withExtra,speech}).scenes.length,3);
});

test('an array requires actual geometry. The camera keeps both subjects in view across all frames',()=>{
  const media=[image(0,{groups:[grid(6,1)]}),image(1,{groups:[grid(2,3,.59)]})];
  const speech=spoken('这里排成二乘三','接下来继续');
  const cut=directMaterials(work(),{media,speech});
  assert.equal(cut.plan.shots[0].why,'layout');
  const first=cut.scenes[0],m=readMaterial(first,first.asset);
  assert.deepEqual(m.context,media[1].focus);
  assert.equal(m.effect,undefined);
  assert.throws(()=>readMaterial({...first,material:{...m,context:[0,0,.1,.1]}},first.asset));
  for(const [w,h] of [[720,1280],[720,900],[1280,720]]){
    assert.ok(materialView(w,h,first,40,24).factor>1.02);
    for(let f=0;f<96;f++){
      const v=materialView(w,h,first,f,24),[x,y,a,b]=m.context;
      assert.ok(v.ox+x*v.width>=-.1&&v.ox+(x+a)*v.width<=v.bw+.1);
      assert.ok(v.oy+y*v.height>=-.1&&v.oy+(y+b)*v.height<=v.bh+.1);
    }
  }
  const held=directMaterials(work('保留全图'),{media,speech});
  assert.ok(held.scenes.every(s=>s.material.motion==='hold'));
});

test('the local adapter keeps take offsets, isolates a reader failure and respects cancellation',
    {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'||process.platform==='win32'},async t=>{
  const root=await temporary(t),dir=join(root,'private'),binary=join(root,'decoder');
  await mkdir(dir,{mode:0o700});
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','sine=d=4:f=330',
    '-af','afade=t=in:st=0:d=2',join(root,'test.wav')]);
  await writeFile(binary,'#!/bin/sh\ncase "$2" in *take-1.pcm) exit 1;; esac\nprintf "0\\t1.8\\t0.89\\t0.03\\t图上文字\\n"\n',{mode:0o700});
  const reader={model:'test',binary},notes=[];
  const takes=[0,3,6].map(start=>({start,duration:2,offset:.1,path:'test.wav',placed:true}));
  const rows=await localTranscript(reader,root,takes,{ffmpeg:'ffmpeg'},dir,notes);
  assert.deepEqual(rows.map(r=>r.start),[0,6]);
  assert.equal(notes.length,1);
  assert.ok((await readFile(join(dir,'take-0.pcm'))).length>30000);
  await assert.rejects(localTranscript(reader,root,takes,{ffmpeg:'ffmpeg'},dir,[],AbortSignal.abort()),{name:'AbortError'});
});
