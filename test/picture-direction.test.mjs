import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pictureDirection, fitTempo } from '../runtime/picture-direction.mjs';
import { stageScore } from '../runtime/creative-score.mjs';
import { stageFiles, checkStageClock } from '../runtime/story-stage.mjs';
import { withCompositionPage, readTimeline, closeCompositionBrowsers } from '../runtime/composition-render.mjs';

const format={width:640,height:360,fps:24,duration:4};
const board={...format,goals:[{}],review:{verdict:'proceed'},shots:[
  {id:'a',startFrame:0,endFrame:24,check:{frame:15},staging:{scale:'medium'},
    actionContract:{beforeFrame:2,actionFrame:7,resultFrame:15,track:{id:'ring'}}},
  {id:'b',startFrame:24,endFrame:72,check:{frame:36},
    actionContract:{beforeFrame:7,actionFrame:14,contactFrame:17,resultFrame:36,track:{id:'ring'}}},
  {id:'c',startFrame:72,endFrame:96,check:{frame:12,throughFrame:23,readText:'完整结果需要留出足够的阅读时间'}}
]};
async function temp(t){
  const dir=await mkdtemp(join(tmpdir(),'pl-board-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}

test('保留指定景别，只有同一物体跨镜延续，关键动作取相邻帧，阅读不足不改剪辑',()=>{
  const {edit,times,cues}=pictureDirection(board);
  assert.deepEqual(edit.map(e=>e.scale),['medium','detail','wide']);
  assert.equal(edit[0].join,'carry');
  assert.ok(edit[0].bridge[0]<24&&edit[0].bridge[1]>24);
  assert.ok(times.includes(23/24)&&times.includes(1));
  const locked=structuredClone(board);
  locked.shots[0].check.throughFrame=23;
  locked.shots[1].actionContract.beforeFrame=0;
  assert.equal(pictureDirection(locked).edit[0].join,'cut');
  assert.equal(edit[1].role,'peak');
  assert.ok(edit[2].needEarlierFrames>0);
  assert.equal(cues.find(c=>c.featured).frame,41);
  assert.equal(cues.at(-1).holdTo,4);
  assert.ok([40,41,42,71,72,95].every(f=>times.includes(f/24)));
  assert.ok(times.length<=12);
  const exits=structuredClone(board);
  exits.shots[0].actionContract.track.exitEdge='left';
  assert.equal(pictureDirection(exits).edit[0].join,'cut');
  assert.equal(pictureDirection({...board,duration:3}),undefined);
  assert.equal(fitTempo(92,[{at:1.25},{at:5}]),96);
  assert.equal(fitTempo(92,[{at:1.25},{at:5,semantic:'reading'}]),undefined);
});

test('编曲按已审动作落拍，修改落点使旧曲失效，不合成额外音效，手填节奏优先',async t=>{
  const dir=await temp(t);
  const raw={...format};
  const options={dir,raw,assets:[],shotPlan:structuredClone(board),mood:'cinematic',bpm:96,revise:true};
  await stageScore(options);
  const score=raw.studioScore;
  assert.ok(score.pictureKey);
  assert.equal(score.bpm,96);
  assert.deepEqual(score.events,[]);
  assert.deepEqual(raw.audio.map(s=>s.role),['music']);
  assert.ok(!raw.avCues?.length);
  const parts=JSON.parse(await readFile(join(dir,score.planPath),'utf8'));
  assert.ok(parts.tracks.find(t=>t.name==='bass').notes.some(n=>Math.abs(n.start/48000-41/24)<.03));
  await stageScore(options);
  assert.equal(raw.studioScore.musicSha256,score.musicSha256);
  options.shotPlan.shots[1].actionContract.contactFrame=21;
  await stageScore(options);
  assert.notEqual(raw.studioScore.pictureKey,score.pictureKey);
  assert.notEqual(raw.studioScore.musicSha256,score.musicSha256);
  for(const override of [{cues:[]},{shotPlan:{...board,review:{verdict:'reject'}}},{shotPlan:{...board,fps:12}}]){
    const copy={...format};
    await stageScore({...options,raw:copy,...override});
    assert.equal(copy.studioScore.pictureKey,undefined);
  }
});

test('切镜遮罩首尾完整，任意跳转保持文字、取景与画布状态',{skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const root=await temp(t);
  t.after(closeCompositionBrowsers);
  const files=stageFiles(board,format,`
    ctx.fillStyle='red';ctx.fillRect(0,0,W,H);
    p.handoff('a').reveal(u=>{const path=new Path2D();path.rect(0,0,u*W,H);return path;},()=>{
      ctx.fillStyle='blue';ctx.fillRect(0,0,W,H);ctx.scale(2,3);
    });
    p.handoff('b').iris([1,50],()=>{ctx.fillStyle='red';ctx.fillRect(0,0,W,H);});
    if(ctx.getTransform().a!==1)throw new Error('transform');
    p.headline('Two <rings>',[80,50,160,60],{size:96,serif:true,emphasis:'<rings>',accent:'gold'});
  `);
  checkStageClock(files[0].content,board);
  for(const f of files)await writeFile(join(root,f.path),f.content);
  await writeFile(join(root,'composition.json'),JSON.stringify(format));
  const film=await readTimeline(root);
  await withCompositionPage({root,film},async({evaluate})=>{
    const sample=at=>evaluate(`(async()=>{
      await window.pixeloopCapture(${at});
      const node=document.querySelector('[data-pixeloop-title]');
      const px=x=>document.querySelector('canvas').getContext('2d').getImageData(x,50,1,1).data[2];
      return [px(1),px(638),node.textContent,node.offsetHeight,node.querySelector('span').style.color];
    })()`);
    const middle=await sample(1);
    assert.deepEqual(middle.slice(0,3),[255,0,'Two <rings>']);
    assert.ok(middle[3]<=60);
    assert.equal(middle[4],'gold');
    assert.deepEqual((await sample(2)).slice(0,2),[255,255]);
    assert.deepEqual((await sample(0)).slice(0,2),[0,0]);
    assert.deepEqual((await sample(3)).slice(0,2),[0,255]);
    assert.deepEqual((await sample(3.9)).slice(0,2),[0,0]);
    assert.deepEqual(await sample(1),middle);
  });
});
