import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {directMaterials} from '../runtime/material-direction.mjs';
import {materialView} from '../runtime/material-stage.mjs';
import {captionPages,preparePages,readingSchedule} from '../runtime/reading-layout.mjs';
import {captionTiming,readingFrames,formatCaption} from '../runtime/composition-captions.mjs';
import {sceneCaptions} from '../runtime/composition-scenes.mjs';
import {readTimeline,withCompositionPage,closeCompositionBrowsers} from '../runtime/composition-render.mjs';

function photo(i,label,face=[.25,.25,.5,.5],fields={}){
  return {path:'assets/'+i+'.png',name:'IMG_000'+i+'.png',size:[1200,800],background:[30,60,50],
    sharpness:4,contrast:50,exposure:115,focus:face,subjects:[face],groups:[],words:[],
    labels:[{name:label,confidence:.86}],...fields};
}
function cut(media,lines,kind='subtitles',requirements=''){
  const project={title:'发现',requirements,format:{duration:lines.length*3,fps:24}};
  const rows=lines.map((text,i)=>({text,start:3*i+.1,end:3*i+2.84,confidence:.92}));
  return directMaterials(project,{media,speech:{kind,rows}});
}
const order=result=>result.scenes.map(s=>s.asset);
const cat=photo(1,'cat'),dog=photo(2,'dog');
test('different views, disavowal, and a genuine return to the first subject',()=>{
  const far=photo(3,'cat',[.08,.3,.26,.3]),near=photo(4,'cat',[.1,.18,.79,.74]);
  for(const kind of ['subtitles','local-asr']){
    const views=cut([far,near],['先看猫的特写','接着看远景里的猫'],kind);
    assert.deepEqual(order(views),[near.path,far.path]);
    assert.deepEqual(views.plan.shots.map(s=>s.why),['view','view']);
    const returns=cut([dog,cat],['不是小狗，而是猫','它还在休息','小狗跑进了草地','再看看小猫'],kind);
    assert.deepEqual(order(returns),[cat.path,dog.path,cat.path]);
    assert.equal(returns.scenes.reduce((n,s)=>n+s.frames,0),288);
    if(kind==='local-asr')assert.ok(returns.scenes.every(s=>!s.cues));
    else assert.deepEqual(returns.scenes.flatMap(s=>s.cues.map(c=>c.sourceMs[0])),[100,3100,6100,9100]);
  }
  const uncertain=cut([near,far],['一只猫','另一只猫']);
  assert.deepEqual(order(uncertain),[near.path,far.path]);
  assert.ok(uncertain.plan.shots.every(s=>s.risk?.includes('unconfirmed')));
  const weak=photo(5,'flower',undefined,{labels:[{name:'flower',confidence:.43}]});
  const maybe=cut([cat,weak],['这朵鲜花','一只小猫']);
  assert.equal(maybe.plan.shots[0].why,'context');
  assert.ok(maybe.plan.shots[0].risk.includes('unconfirmed'));
});

test('a speech homophone needs a strong local photo label and stays provisional',()=>{
  const project={title:'相册',requirements:'看照片',format:{duration:6,fps:24}};
  const rows=[{text:'看这只小沟',start:0,end:3,confidence:.8},{text:'然后看这里',start:3,end:6,confidence:.8}];
  const speech={kind:'local-asr',rows,keys:new Map([['看这只小沟',['看这只小沟','kan zhe zhi xiao gou']],['小狗',['小狗','xiao gou']]])};
  const run=()=>directMaterials(project,{media:[cat,dog],speech});
  const result=run();
  assert.deepEqual(order(result),[dog.path,cat.path]);
  assert.equal(result.plan.shots[0].why,'sound');
  assert.ok(result.plan.shots[0].risk.includes('unconfirmed'));
  assert.doesNotMatch(JSON.stringify(result),/小沟|xiao gou/);
  rows[0].confidence=.5;
  assert.deepEqual(order(run()),[cat.path,dog.path]);
  rows[0].confidence=.9;
  rows[0].text='不是这只小沟';
  speech.keys.set(rows[0].text,[rows[0].text,'bu shi zhe zhi xiao gou']);
  assert.deepEqual(order(run()),[cat.path,dog.path]);
});

test('same background, different subjects, kept originals and a locked camera',()=>{
  const grid=rgb=>Array.from({length:1600},(_,i)=>i%40>=10&&i%40<30&&i>=400&&i<1200?rgb:'1caa35').join('');
  const red=photo(6,'car',undefined,{grid:grid('dd2611'),fingerprint:'88888888'});
  const blue=photo(7,'car',undefined,{grid:grid('1954dc'),fingerprint:'88888888'});
  const tinted=cut([red,blue],['蓝色汽车','红色汽车']);
  assert.deepEqual(order(tinted),[blue.path,red.path]);
  assert.ok(!JSON.stringify(tinted).includes(blue.grid));
  assert.deepEqual(tinted.scenes.map(s=>s.material.framing),['settle','reveal']);
  const both=cut([red,{...red,name:'IMG_8.png',path:'assets/8.png'}],['第一张','第二张'],'subtitles','每张照片都保留，不要放大');
  assert.equal(both.scenes.length,2);
  assert.ok(both.scenes.every(s=>s.material.motion==='hold'&&!s.material.framing));
  const fast=cut([blue],['蓝色汽车经过这条长长的小路然后转过弯驶向远处的桥梁']);
  assert.equal(fast.scenes[0].material.motion,'hold');
});

test('the camera keeps a subject and its nearby label visible and rests before the next cut',()=>{
  const shot=photo(1,'dog',[.8,.23,.19,.35],{words:[{text:'2026',box:[.33,.7,.08,.08]}]});
  const {scenes:[scene]}=cut([shot],['一只小狗']);
  assert.equal(scene.material.framing,'settle');
  const [x,y,w,h]=scene.material.context;
  for(const [width,height] of [[1280,720],[720,1280],[720,720]]){
    const at=frame=>materialView(width,height,scene,frame,24);
    for(let frame=0;frame<scene.frames;frame++){
      const box=at(frame);
      assert.ok(box.ox+x*box.width>=-1e-6&&box.oy+y*box.height>=-1e-6);
      assert.ok(box.ox+(x+w)*box.width<=box.bw+1e-6&&box.oy+(y+h)*box.height<=box.bh+1e-6);
    }
    assert.deepEqual(at(scene.frames-1),at(scene.frames-10));
  }
});

test('a tiny salient corner cannot push the opposite half of a comparison off screen',()=>{
  const full=[.11,.14,.77,.71];
  for(const labels of [[],[{name:'object',confidence:.84}]]){
    const picture=photo(1,'object',[.80,.55,.10,.19],{labels,focus:full,size:[1440,1440]});
    const {scenes:[scene]}=cut([picture],['对比这两个图形']);
    for(const [width,height] of [[720,1280],[1280,720],[720,720]]){
      for(let f=0;f<scene.frames;f++){
        const {ox,oy,bw,bh,width:w,height:h}=materialView(width,height,scene,f,24);
        assert.ok(ox+full[0]*w>=0&&ox+(full[0]+full[2])*w<=bw);
        assert.ok(oy+full[1]*h>=0&&oy+(full[1]+full[3])*h<=bh);
      }
    }
  }
});

const long='第一杯水的温度是 3.5 ℃，第二杯水的温度是 8.5 ℃。两杯水放在同一个房间，最后会接近同一个温度。';
test('reading pages share exact frame boundaries and never move supplied dialogue',()=>{
  for(const fps of [23,24,30,60]){
    const frames=12*fps-1;
    const pages=captionPages(long,frames,fps,true);
    assert.ok(pages.length>=2);
    assert.equal(pages.map(c=>c.text).join(''),formatCaption(long));
    assert.ok(pages.some(c=>c.text.includes('3.5 ℃'))&&pages.some(c=>c.text.includes('8.5 ℃')));
    assert.equal(pages.at(-1).endFrame,frames);
    for(const [i,page] of pages.entries()){
      assert.equal(page.startFrame,pages[i-1]?.endFrame??0);
      assert.ok(page.endFrame-page.startFrame>=readingFrames(page.text,fps));
    }
  }
  const tight=captionPages(long,191,24,true);
  assert.deepEqual(tight.map(p=>p.text),['第一杯水的温度是 3.5 ℃，第二杯水的温度是 8.5 ℃。','两杯水放在同一个房间，最后会接近同一个温度']);
  for(const p of tight)assert.ok(p.endFrame-p.startFrame>=readingFrames(p.text,24));
  assert.equal(captionPages(long,24,24,true),undefined);
  assert.equal(captionTiming([{text:long,start:1,end:3}])[0].kind,'reading-time');
  const plain={caption:long,frames:288,startFrame:0,endFrame:288,cues:[]};
  const timed={...plain,cues:[{text:long,startFrame:3,endFrame:286,sourceMs:[110,11900]}]};
  const untouched=[timed,{...plain,narration:long},{...plain,voiceover:'spoken.wav'}];
  preparePages(untouched,24,true,'clean');
  assert.ok(untouched.every(s=>!s.captionPages));
  assert.deepEqual(sceneCaptions({scenes:[timed]},24),[{text:long,start:.11,end:11.9}]);
  preparePages([plain],24,true,'verbatim');
  assert.equal(plain.captionPages,undefined);
  const crowded=Array.from({length:119},()=>({...plain}));
  preparePages(crowded,24,true,'clean');
  assert.ok(crowded.every(s=>!s.captionPages));
});

test('the director reserves time for a dense reveal and protects fixed or recorded cuts',()=>{
  const shots=[{scene:{title:'开始'}},{scene:{title:'实验',lines:['温度下降三度','记录下一次变化','对比前后的温差']}},{scene:{title:'结束'}}];
  const schedule=()=>readingSchedule(shots,[1,1,1],257,24);
  const {ends:[a,b,c]}=schedule();
  assert.equal(c,257);
  assert.ok(a>=24&&c-b>=24&&b-a>a&&b-a>c-b);
  shots[1].until=135;
  assert.equal(schedule(),undefined);
  delete shots[1].until;
  shots[0].scene.voiceover='recording.wav';
  assert.equal(schedule(),undefined);
});

test('the browser and the caption track agree before and after backward seeks',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
    const root=await mkdtemp(join(tmpdir(),'pixeloop-read-'));
    t.after(async()=>{await closeCompositionBrowsers();await rm(root,{recursive:true,force:true});});
    const raw={width:720,height:1280,fps:24,duration:12,scenes:[{id:'water',title:'水温',frames:288,caption:long}]};
    await writeFile(join(root,'composition.json'),JSON.stringify(raw));
    const film=await readTimeline(root),cues=film.captionChecks.cues;
    assert.ok(cues.length>1);
    assert.deepEqual(captionTiming(cues),[]);
    await withCompositionPage({root,film,ffmpeg:'ffmpeg',chromium:process.env.PIXELOOP_CHROMIUM},async({evaluate})=>{
      for(const cue of [...cues,...cues.slice().reverse()]){
        for(const time of [cue.start,cue.end-1/24]){
          await evaluate('window.pixeloopCapture('+time+')');
          const [line,width,height,bottom]=await evaluate('('+function(){
            const el=document.querySelector('#caption'),box=el.getBoundingClientRect();
            return [el.textContent,box.width,box.height,box.bottom];
          }.toString()+')()');
          assert.equal(line,cue.text);
          assert.ok(width>0&&width<=720&&height>0&&bottom<=1280);
        }
      }
    });
  });

test('keep a readable split if perfectly balanced caption pages exceed the available time',()=>{
  const text='先看纸。沿线剪。分四块。现在把它们重新拼好。纸的面积有没有变化？';
  const pages=captionPages(text,116,24,true);
  assert.equal(pages.length,2);
  assert.equal(pages.at(-1).text,'纸的面积有没有变化？');
  for(const part of pages)assert.ok(part.endFrame-part.startFrame>=readingFrames(part.text,24));
  assert.equal(pages.at(-1).endFrame,116);
});
