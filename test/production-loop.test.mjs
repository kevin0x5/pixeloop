import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { storyFlow, flowRanks, stageFlow } from '../runtime/story-flow.mjs';
import { directorPrompt } from '../runtime/action-director.mjs';
import { contrastDip } from '../runtime/action-evidence.mjs';
import { directFilm } from '../runtime/film-director.mjs';
import { readScenes, sceneCaptions, sceneSpeech, verifySceneVoices } from '../runtime/composition-scenes.mjs';
import { motionTake } from '../runtime/motion-take.mjs';
import { kitClientScript } from '../runtime/composition-kit.mjs';
import { bindActionSounds, readActionEvents } from '../runtime/action-sound.mjs';
import { safePatterns, acceptedPatterns, designShots, findShots } from '../runtime/shot-design.mjs';
import { readSrt, timedScript } from '../runtime/timed-script.mjs';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { readTimeline } from '../runtime/composition-render.mjs';

const brief='一条查询拆成两路，一路找原词，一路找近义词，相同结果合并，排到第一位';
const captions='1\n00:00:00,000 --> 00:00:01,730\n同一条查询分两路。\n\n2\n00:00:02,230 --> 00:00:04,270\n一路找原词，一路找近义词。\n\n3\n00:00:04,270 --> 00:00:06,000\n相同结果合并。';
async function temporaryLibrary(t){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-production-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return new NativeComposition({root});
}

test('分流并行，汇合等最后一路，明确回路复用原节点',()=>{
  const flow=storyFlow(brief);
  assert.equal(flow.story.unique,true);
  assert.deepEqual(flowRanks(flow).groups.map(g=>g.length),[1,2,1,1]);
  const {nodes,edges}=flow;
  const uneven={nodes:[...nodes].reverse(),edges:[...edges,{from:'n1',to:'n2'}]};
  assert.equal(flowRanks(uneven).rank.get('n3'),3);
  const cycle=storyFlow('流程，提交，检查，回到起点');
  assert.equal(cycle.nodes.length,2);
  assert.equal(flowRanks(cycle).returns.size,1);
  assert.ok(stageFlow(cycle,false).segments.some(s=>s.back&&s.end>s.start));
  assert.equal(storyFlow('因为下雨所以地面变湿').story.intent,'cause');
  assert.equal(storyFlow('原料分成粗料和细料，汇合').story.intent,'parallel');
  assert.equal(storyFlow('人群走入礼堂，同时灯光熄灭，音乐渐起'),undefined);
  assert.equal(storyFlow('无文字，流程，倒入，过滤，装瓶'),undefined);
  for(const illustrated of [false,true]){
    const prompt=directorPrompt({requirements:brief,format:{duration:12,fps:30,width:1920,height:1080},illustrated});
    assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)).dependencies,flow);
  }
});

test('先确定结果帧，分段保持同一世界与时钟，竖版完整放得下',async()=>{
  for(const [aspectRatio,width,height] of [['16:9',1920,1080],['9:16',1080,1920]]){
    const data=directFilm({title:'匹配',brief,aspectRatio,duration:12,fps:30});
    const {keyPicture,events}=data.plan;
    assert.equal(keyPicture.resultFrame,events.at(-1).frame);
    assert.equal(events[1].frame,events[2].frame);
    assert.ok(events[2].frame<events[3].frame);
    const {scenes}=await readScenes('.',{...data,width,height,duration:12},30);
    assert.ok(scenes.length>1);
    for(const [i,scene] of scenes.entries()){
      const {picture,story}=scene.flow;
      assert.deepEqual(picture,scenes[0].flow.picture);
      assert.equal(story.from,i?scenes[i-1].flow.story.to:0);
      for(const {x,y,w,h} of picture.boxes){
        assert.ok(x-w/2>=0 && x+w/2<=picture.vw && y-h/2>=0 && y+h/2<=picture.vh);
      }
    }
    assert.equal(scenes.at(-1).flow.story.to,1);
  }
});

test('只提醒动作中途的瞬间失焦，不误报持续低对比或淡出',()=>{
  const times=[1,1.05,1.1];
  assert.deepEqual(contrastDip(times,[10,.5,8]).times,times);
  assert.equal(contrastDip(times,[.8,.5,.7]),undefined);
  assert.equal(contrastDip(times,[10,1,.2]),undefined);
});

test('只从同一轮整片验收中提取镜头类型，过滤内容和未经验证的推荐',()=>{
  const plan={id:'plan',goals:['g'],fps:30,shots:[{id:'s',title:'并行',outcome:'合并',startFrame:0,endFrame:80,
    check:{frame:30,readText:'结果'},staging:{scale:'wide',focus:'私有内容'}}]};
  plan.pictures=designShots(plan);
  const state={shotPlan:plan,direction:{id:'d'}};
  const evidence={scope:'film',run:'r',samples:[{time:1}],verify:{verdict:'pass',evidenceRun:'r'},
    qualityReview:{verdict:'ready_for_playback',evidenceRun:'r',shotPlanId:'plan',directionId:'d'}};
  const used=acceptedPatterns(state,evidence,[{layout:'compare',startFrame:0,endFrame:80}]);
  assert.deepEqual(used,[{intent:'network',motion:'still',scale:'wide',recipe:'compare-duel-statement'}]);
  assert.deepEqual(safePatterns([{...used[0],text:'私有内容'},{motion:'bad'}]),used);
  assert.deepEqual(acceptedPatterns(state,{...evidence,run:'other'}),[]);
  assert.deepEqual(acceptedPatterns(state,{...evidence,scope:'shot'}),[]);
  assert.deepEqual(acceptedPatterns(state,{...evidence,samples:[]}),[]);
  assert.equal(acceptedPatterns(state,evidence)[0].recipe,undefined);
  assert.equal(findShots('分流',[...used,...used])[0].id,used[0].recipe);
  assert.equal(designShots(plan,[{...used[0],scale:'detail'}])[0].scale,'wide');
});

test('录制一次，三个机位复用同一世界，倒放和变速同步动作声',async()=>{
  let reads=0,elapsed=0;
  const take=motionTake({duration:2,rate:30,advance(t,dt){
    reads++;elapsed+=dt;
    return {a:{x:200+t*90,y:160,z:-50*t,radius:22,quaternion:[0,0,Math.sin(t),Math.cos(t)]}};
  },events:[{name:'tap',time:1,subject:'a',material:'metal'}]});
  const edit=take.edit([{from:0,to:2,seconds:4},{from:2,to:0}]);
  assert.equal(elapsed,2);
  assert.deepEqual(edit.at(5),edit.at(2));
  assert.deepEqual(edit.cues(30).map(e=>e.frame),[60,150]);
  assert.equal(take.edit([{from:0,to:1},{from:1,to:1,seconds:1}]).events.length,1);
  assert.equal(take.edit([{from:0,to:1},{from:1,to:0}]).events.length,1);
  const q=take.at(.525).a.quaternion;
  assert.ok(Math.abs(q[2]-Math.sin(.525))<1e-6);
  for(const name of ['master','follow','orbit']){
    const win={};
    Function('window',kitClientScript(640,360,null,name))(win);
    const camera=win.pixeloopKit.actionStage({rig:edit,subject:'a',draw(){}});
    assert.deepEqual(camera.at(5).world,take.at(1));
    assert.deepEqual(camera.at(0).world,take.at(0));
    const events=await readActionEvents(async()=>win.pixeloopActionEvents(),{duration:6,fps:30});
    assert.deepEqual(events.map(e=>e.frame),[60,150]);
    assert.ok(events[0].velocity<events[1].velocity && events[1].material==='metal');
  }
  assert.equal(reads,61);
  assert.throws(()=>take.edit([{from:0,to:3}]));
});

test('密集接触缩短余音，手动材质、响度和方位优先',()=>{
  const base={subject:'a',name:'tap',material:'metal',velocity:.81,pan:-.4,distance:.7};
  const hits=[{...base,frame:2},{...base,frame:5},{...base,frame:5},{...base,frame:58}];
  const sounds=(overrides={})=>bindActionSounds({fps:30,events:[{kind:'click',lengthFrames:18,
    action:{subject:'a',event:'tap'},...overrides}]},hits,2).events;
  const [a,b,c]=sounds();
  assert.ok(a.lengthFrames<18 && b.level<a.level);
  assert.equal(a.pan,-.4);
  assert.equal(a.space,'room');
  assert.equal(c.lengthFrames,2);
  assert.equal(sounds().length,3);
  const custom=sounds({material:'wood',level:.6,pan:0})[0];
  assert.deepEqual([custom.material,custom.level,custom.pan],['wood',.6,0]);
});

test('字幕按语义分镜，保留毫秒、停顿与首尾，拒绝交叠或无效时码',async t=>{
  const shifted=sceneCaptions({scenes:[{startFrame:1,cues:[
    {startFrame:0,endFrame:29,text:'A',sourceMs:[0,970]},
    {startFrame:29,endFrame:59,text:'B',sourceMs:[990,2000]}]}]},30);
  assert.equal(shifted[0].end,.99);
  assert.equal(shifted[0].end,shifted[1].start);
  const script=timedScript('\uFEFF'+captions.replaceAll('\n','\r\n'));
  assert.equal(script.duration,6);
  assert.ok(script.scenes.length<3);
  assert.equal(script.scenes.flatMap(s=>s.cues).length,3);
  assert.throws(()=>readSrt(captions.replace('02,230','01,710')),/重叠/);
  assert.throws(()=>readSrt(captions.replace('01,730','00,000')),/结束时间/);
  assert.throws(()=>readSrt(captions.replace('00:00:01','00:60:01')),/时间码/);
  const backend=await temporaryLibrary(t);
  const meta=await backend.importExternal({kind:'auto',filename:'demo.srt',content:captions});
  const film=await readTimeline(backend.version(meta.projectId,meta.versionId));
  const scene=film.scenePlan.scenes[0];
  assert.equal(sceneSpeech(scene,'zh'),null);
  assert.doesNotThrow(()=>verifySceneVoices(film.scenePlan,[],30));
  const spoken={...scene,captionsOnly:false};
  assert.throws(()=>verifySceneVoices({...film.scenePlan,scenes:[spoken]},[],30),/旁白/);
  const changed=await backend.editScene({...meta,sceneId:scene.id,patch:{title:'新标题'}});
  const edited=await readTimeline(backend.version(meta.projectId,changed.versionId));
  assert.equal(edited.audio.length,0);
  assert.deepEqual(edited.captionChecks.cues,film.captionChecks.cues);
  assert.deepEqual(film.captionChecks.cues.map(c=>[c.start,c.end]),[[0,1.73],[2.23,4.27],[4.27,6]]);
});

test('可按意图召回，组合镜头一次保存，失败不落半个版本',async t=>{
  const backend=await temporaryLibrary(t);
  const {recipes}=await backend.shotRecipeCatalog({intent:'并行'});
  assert.equal(recipes[0].id,'morph-continuity-cut');
  const meta=await backend.create({title:'片头',brief:'产品介绍',options:{duration:5}});
  const one={recipeId:'hero-single-focus',params:{title:'新片',subtitle:''}};
  await assert.rejects(backend.insertShotRecipe({...meta,sequence:[one,{recipeId:'unknown'}]}));
  const next=await backend.insertShotRecipe({...meta,sequence:[one,{recipeId:'wordmark-ink-stamp',params:{title:'终章',subtitle:''}}]});
  const film=await readTimeline(backend.version(meta.projectId,next.versionId));
  assert.equal(film.scenePlan.scenes.length,2);
  assert.notEqual(next.revision,meta.revision);
  assert.equal((await backend.state(meta.projectId)).history.length,1);
});

test('changing fps repeatedly preserves original subtitle milliseconds and the cuts they anchor',async t=>{
  const backend=await temporaryLibrary(t);
  for(const content of [
    '1\n00:00:00,011 --> 00:00:01,412\n一朵云\n\n2\n00:00:01,520 --> 00:00:03,011\n一滴水',
    '1\n00:00:00,099 --> 00:00:03,266\n从海面升起。\n\n2\n00:00:03,266 --> 00:00:06,511\n然后回到大地。',
  ]){
    let ref=await backend.importExternal({kind:'subtitles',content});
    for(const fps of [24,60,25,30]){
      ref=await backend.reformat({...ref,fps});
      const {content:out}=await backend.delivery(ref.projectId,ref.versionId,'srt');
      assert.deepEqual(readSrt(out),readSrt(content));
      const film=await readTimeline(backend.version(ref.projectId,ref.versionId));
      const frames=film.scenePlan.scenes.flatMap(s=>s.cues.map(c=>[s.startFrame+c.startFrame,s.startFrame+c.endFrame]));
      assert.deepEqual(frames,readSrt(content).map(c=>[c.startMs,c.endMs].map(ms=>Math.ceil(ms*fps/1000))));
    }
  }
});

test('a deliberate subtitle shift survives retiming and a collapsed cue leaves the source intact',async t=>{
  const backend=await temporaryLibrary(t);
  const first=await backend.importExternal({kind:'subtitles',content:'1\n00:00:00,011 --> 00:00:03,011\n一片云'});
  const {scenes}=await backend.read(first);
  scenes[0].cues[0].startFrame=15;
  const saved=await backend.saveScenes({...first,scenes});
  const changed=await backend.reformat({...saved,fps:60});
  const {content}=await backend.delivery(changed.projectId,changed.versionId,'srt');
  assert.equal(readSrt(content)[0].startMs,500);
  const short=await backend.importExternal({kind:'subtitles',content:'1\n00:00:00,006 --> 00:00:00,056\n水'});
  await assert.rejects(backend.reformat({...short,fps:12}),/短于一帧/);
  assert.equal((await backend.state(short.projectId)).versionId,short.versionId);
});
