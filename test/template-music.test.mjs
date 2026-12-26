import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {clearUnusedTemplateMusic,prepareTemplateMusic} from '../runtime/composition-template-music.mjs';
import {inspectComposition,readTimeline,renderComposition} from '../runtime/composition-render.mjs';
import {shaFile} from '../runtime/render.mjs';

const ffmpeg=process.env.PIXELOOP_FFMPEG??'ffmpeg',ffprobe=process.env.PIXELOOP_FFPROBE??'ffprobe';
const python=process.env.PIXELOOP_NUMPY_PYTHON??(existsSync('/opt/anaconda3/bin/python3')?'/opt/anaconda3/bin/python3':'python3');
const lyric=['我看见远处的光','水面有新的轮廓','明天也从这里经过'];
const scenes=lyric.map((title,i)=>({id:'line'+i,title,layout:'music',motion:'hold',transition:'cut',frames:60,
  rhythm:{section:['intro','develop','outro'][i],style:'lyric'}}));
const film={width:640,height:360,fps:20,duration:9,scenes,audio:[]};
const prepare=opts=>prepareTemplateMusic({templateId:'lyric-cards',composition:film,ffmpeg,python,...opts});
async function clicks(root,name,duration,step,delay=.13){
  const rate=16000,samples=Math.round(duration*rate),wave=Buffer.alloc(44+samples*2);
  wave.write('RIFF',0);wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);
  wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);
  wave.writeUInt32LE(rate,24);wave.writeUInt32LE(rate*2,28);wave.writeUInt16LE(2,32);
  wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(samples*2,40);
  for(let i=0;i<samples;i++){
    const t=i/rate-delay,u=t%step;
    const value=t>=0&&u<.12?Math.sin(2*Math.PI*140*u)*Math.exp(-u*28):0;
    wave.writeInt16LE(Math.round(value*16000),44+i*2);
  }
  const path='assets/'+name+'.wav';await mkdir(join(root,'assets'),{recursive:true});
  await writeFile(join(root,path),wave);return {id:name,path,name:name+'.wav',sha256:await shaFile(join(root,path))};
}
async function scratch(fn){const root=await mkdtemp(join(tmpdir(),'pixeloop-template-music-'));try{return await fn(root);}finally{await rm(root,{recursive:true,force:true});}}
const store=(root,composition)=>writeFile(join(root,'composition.json'),JSON.stringify(composition));

test('两个不同的真实录音决定可见拍点与原文换行，时钟、弱拍和素材错位都会进入复验',async t=>scratch(async root=>{
  const a=await clicks(root,'a',9,.5),b=await clicks(root,'b',9,.63,.28);
  const results=[];
  for(const asset of [a,b]){
    const x=await prepare({root,assets:[asset],musicPath:asset.path});
    assert.deepEqual(x.addedAssets,[]);assert.equal(x.timing.lyrics,'section_cards');
    assert.deepEqual(x.composition.scenes.map(s=>s.title),lyric);
    assert.ok(x.timing.sections.slice(1).every(s=>s.boundary==='beat'||s.boundary==='onset'));
    assert.ok(x.timing.events>=12);await store(root,x.composition);
    const resolved=await readTimeline(root);assert.equal(resolved.musicIssues,undefined);
    assert.equal(resolved.soundBindings[0].points.length,x.timing.events);
    results.push(x);t.diagnostic(JSON.stringify(x.timing));
  }
  assert.notDeepEqual(results[0].composition.soundBindings[0].points,results[1].composition.soundBindings[0].points);
  assert.notDeepEqual(results[0].composition.scenes.map(s=>s.frames),results[1].composition.scenes.map(s=>s.frames));
  for(const edit of [
    x=>{x.fps=40;x.scenes.forEach(s=>s.frames*=2);},
    x=>{x.audio[0].offset=.03;},
    x=>{x.soundBindings[0].points[2]+=.02;},
    x=>{x.audio[0].gain=0;},
  ]){
    const stale=structuredClone(results[0].composition);edit(stale);await store(root,stale);
    assert.ok((await readTimeline(root)).musicIssues.some(issue=>issue.kind==='music-sync'));
  }
  const updated=await prepare({root,composition:results[0].composition,musicPath:b.path,assets:[a,b]});
  assert.deepEqual(updated.composition.audio.map(t=>t.src),[b.path]);
  assert.deepEqual(updated.composition.soundBindings.map(t=>t.src),[b.path]);
  await store(root,updated.composition);assert.equal((await readTimeline(root)).musicIssues,undefined);
  const stale=structuredClone(results[0].composition);stale.audio[0].src=b.path;await store(root,stale);
  await assert.rejects(readTimeline(root),/音轨已被移除或替换/);
}));

test('单独插镜只分析目标区间，生成乐轨有可听样本，拒绝静音及覆盖不足的录音',async()=>scratch(async root=>{
  const movie=structuredClone(film);
  movie.scenes[0]={id:'old',title:'已有镜头',frames:60,layout:'title'};
  movie.scenes[2]={id:'last',title:'片尾',frames:60,layout:'title'};
  const x=await prepare({root,composition:movie,sceneIds:['line1']});
  assert.equal(x.addedAssets.length,1);assert.ok(x.timing.events>=2);
  assert.deepEqual(movie.scenes[0],x.composition.scenes[0]);assert.deepEqual(movie.scenes[2],x.composition.scenes[2]);
  assert.deepEqual(movie.audio,[]);
  const [track]=x.composition.audio;
  const cleared=clearUnusedTemplateMusic({...x.composition,scenes:movie.scenes.map(s=>({...s,rhythm:undefined,layout:'title'}))});
  assert.deepEqual(cleared.soundBindings,[]);assert.deepEqual(cleared.audio,[]);
  assert.deepEqual([track.start,track.duration],[3,3]);
  await store(root,x.composition);
  const actual=await readTimeline(root);assert.equal(actual.musicIssues,undefined);
  assert.ok(actual.soundBindings[0].points.every(t=>t>=3&&t<6));
  const long=await clicks(root,'long',9,.47);
  const raw={...movie,audio:[{src:long.path,start:0,role:'music',gain:.8}]};
  const driven=await prepare({root,composition:raw,assets:[long],sceneIds:['line1']});
  assert.deepEqual(driven.composition.audio,raw.audio);
  assert.ok(driven.composition.soundBindings[0].points.every(t=>t>=3&&t<6));
  const restored=clearUnusedTemplateMusic({...driven.composition,scenes:[movie.scenes[0],movie.scenes[2]]});
  assert.deepEqual(restored.soundBindings,[]);assert.deepEqual(restored.audio,raw.audio);
  const partial=clearUnusedTemplateMusic({...driven.composition,scenes:driven.composition.scenes.slice(0,2)});
  assert.equal(partial.soundBindings.length,1);assert.deepEqual(partial.audio,raw.audio);
  const named={...movie,avCues:[{id:'open',frame:60}],audio:[{src:long.path,cue:'open',duration:3,offset:2,role:'music'}]};
  const byCue=await prepare({root,composition:named,assets:[long],sceneIds:['line1']});
  await store(root,byCue.composition);assert.equal((await readTimeline(root)).musicIssues,undefined);
  const pinned=await prepare({root,composition:{...movie,trackSource:{sha256:long.sha256}},
    assets:[long],sceneIds:['line1']});
  assert.equal(pinned.composition.audio[0].src,long.path);assert.equal(pinned.addedAssets.length,0);
  const quiet=await clicks(root,'silent',9,.5,99),short=await clicks(root,'short',1,.5);
  const synth=await readFile(join(root,x.addedAssets[0].path));assert.ok(synth.length>48000);
  await assert.rejects(prepare({root,assets:[quiet],musicPath:quiet.path}),/没有可辨的声音/);
  await assert.rejects(prepare({root,assets:[short],musicPath:short.path}),/长度不足/);
}));

test('原生输出图形对已测拍点产生实际像素响应，歌词原文与导出音轨可核对',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',timeout:120000,
},async t=>scratch(async root=>{
  const asset=await clicks(root,'beat',9,.5);
  const x=await prepare({root,assets:[asset],musicPath:asset.path});
  await store(root,x.composition);
  const at=Math.ceil(x.composition.soundBindings[0].points[2]*20)/20;
  const opts={root,chromium:process.env.PIXELOOP_CHROMIUM,ffmpeg,ffprobe};
  const frame=async(name)=>{
    const captures=[];
    const evidence=await inspectComposition({...opts,times:[at,4.3,7.2],saveImage:async(buf,index)=>{
      const path=join(root,name+index+'.jpg');await writeFile(path,buf);captures.push(path);return path;
    }});
    assert.equal(evidence.issues.length,0);
    assert.ok(evidence.soundBindingReview[0].observed);
    const sample=evidence.samples.find(s=>s.time===at);assert.ok(sample.text.includes(lyric[0]));
    const pixels=execFileSync(ffmpeg,['-v','error','-i',sample.image,'-f','rawvideo','-frames:v','1','-pix_fmt','rgb24','pipe:1'],{maxBuffer:3e6});
    return pixels;
  };
  const on=await frame('on');
  const release=structuredClone(x.composition);release.audio[0].gain=.05;
  await store(root,release);const off=await frame('off');
  let delta=0;for(let i=0;i<on.length;i+=3)if(Math.abs(on[i]-off[i])+Math.abs(on[i+1]-off[i+1])+Math.abs(on[i+2]-off[i+2])>25)delta++;
  assert.ok(delta>500,'音轨增益应改变同一帧的波形轮廓');t.diagnostic('同一拍点实测画面变化像素 '+delta);
  await store(root,x.composition);
  const movie=join(root,'music.mp4');await renderComposition({...opts,output:movie,audio:'required'});
  const streams=JSON.parse(execFileSync(ffprobe,['-v','error','-show_streams','-of','json',movie])).streams;
  assert.deepEqual(streams.map(s=>s.codec_type),['video','audio']);assert.equal(Number(streams[0].nb_frames),180);
}));
