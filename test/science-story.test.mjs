import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {normalizeLesson,lessonTimeline,speechCuts} from '../runtime/science-story.mjs';
import {illustration,propagation} from '../runtime/science-illustration.mjs';
import {compileStoryboard,directorSchema} from '../runtime/action-director.mjs';
import {shotPlanReviewView} from '../runtime/composition-production.mjs';
import {shortDirectionFor,shortProbes,shortObservations,scienceSchema} from '../runtime/short-direction.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {stageFiles,checkStageClock} from '../runtime/story-stage.mjs';
import {readQuantities,phrasePcm,delivery} from '../runtime/spoken-delivery.mjs';
import {mandarinHome,speechEngine} from '../runtime/mandarin.mjs';
import {spokenText,measureNarration,makeNarration} from '../runtime/narration.mjs';
import {inspectionTimeoutMs} from '../runtime/composition-render.mjs';

const requirements='给视频号做一条科普短视频，两路信息为什么到达的时间不同？';
const format={duration:12,width:720,height:1280,fps:25};
const draft={goal:'看见两路信息的先后顺序',shots:['分流','等速前进','汇合'].map((title,i)=>({
  title,action:'沿路径前进',outcome:'两个点清晰可见',check:'点在自己的路径上',handoff:'保留终点',weight:1,risk:0,
  lesson:{spoken:['从这里出发。','两边一样快。','长路上的点更晚到。'][i],visible:['一个点分成两个点','两点走过相同的长度','两个点一起亮起'][i],moment:[.25,.6,.97][i],after:[[],[1],[1,2]][i]}
}))};
const guide=shortDirectionFor({requirements,format});
const plan=compileStoryboard(draft,format,{shortFilm:guide,rehearse:false,balance:true});
const current={requirements,format,shotPlan:{...plan,id:'approved',review:{verdict:'proceed'}}};
test('lesson evidence survives review, follows cuts and refers only to sampled frames',()=>{
  assert.equal(scienceSchema(directorSchema,guide).properties.shots.items.properties.lesson.type,'object');
  const film=shortDirectionFor(current);
  assert.deepEqual(shotPlanReviewView(plan)[2].lesson,draft.shots[2].lesson);
  assert.deepEqual(film.proof.map(p=>p.frame),[25,159,296]);
  assert.deepEqual(film.voiceCues.map(s=>s.text),draft.shots.map(s=>s.lesson.spoken));
  assert.deepEqual(film.voiceCues.map(s=>[s.start,s.end]),[[.04,3.86],[4.1,7.86],[8.1,11.86]]);
  const times=shortProbes(film,plan);
  for(const f of [25,159,296])assert.ok(times.includes(f/25));
  const evidence=shortObservations(film,plan,[{time:296/25}]).evidence;
  assert.deepEqual(evidence,[{shot:3,time:296/25,expected:draft.shots[2].lesson.visible,after:[1,2]}]);
  assert.deepEqual(lessonTimeline(plan,30,360,false),{});
  const [stage]=stageFiles(current.shotPlan,format,'const at=p.beat().at;');
  assert.match(stage.content,/\[\[0,25,99\],\[0,59,99\],\[0,96,99\]\]/);
  checkStageClock(stage.content,current.shotPlan);
});

test('mute instructions, unplaced takes and original scripts never solicit a second voice',()=>{
  for(const extra of ['，全片静音','，无旁白','，不要配音','，只用原声','，无声短片',', no voice-over']){
    const quiet=shortDirectionFor({...current,requirements:requirements+extra});
    assert.equal(quiet.voiceCues,undefined);
    assert.ok(quiet.proof);
    assert.equal(scienceSchema(directorSchema,quiet).properties.shots.items.properties.lesson.properties.spoken,undefined);
    assert.equal(compileStoryboard(draft,format,{shortFilm:quiet,rehearse:false}).shots[0].lesson.spoken,undefined);
  }
  for(const placed of [true,false]){
    const recorded=shortDirectionFor({...current,recordings:[{start:0,placed,duration:12}]});
    assert.equal(recorded.voiceCues,undefined);
    assert.equal(scienceSchema(directorSchema,recorded),directorSchema);
  }
  assert.equal(normalizeLesson({visible:'x',moment:2},0),undefined);
  assert.deepEqual(normalizeLesson({visible:'x',moment:1,after:[0,2,2,4,3,1]},2),{visible:'x',moment:1,after:[2,1]});
  const tiny={...plan,shots:[{...plan.shots[0],endFrame:1},plan.shots[2]]};
  assert.equal(lessonTimeline(tiny,25,300,false).voiceCues,undefined);
});

test('only a free shared cut can lend time for speech, never an action or reading hold',()=>{
  const counts=[15,185,100],shots=draft.shots;
  const retimed=speechCuts(counts,shots,guide);
  assert.ok(retimed[0]>15&&retimed[0]+retimed[1]===200&&retimed[2]===100);
  for(const block of [{performance:{}},{readText:'完整保留这一句话'},{lesson:undefined}])
    assert.deepEqual(speechCuts(counts,[shots[0],{...shots[1],...block},shots[2]],guide),counts);
  assert.deepEqual(speechCuts(counts,shots,{...guide,fixedTiming:true}),counts);
  assert.deepEqual(speechCuts(counts,shots,{...guide,mute:true}),counts);
});

test('narration can use an approved plan directly but rejects stale plans before any work',async()=>{
  const tools=new Map();
  let received;
  const backend={read:async()=>current,narrationCues:async(id,cues)=>{received=cues;throw Error('before synthesis');}};
  registerCompositionTools({backend,install:(name,d,schema,fn)=>tools.set(name,fn)});
  const run=opts=>tools.get('pixeloop_narrate')({projectId:'test',duration:12,language:'zh',...opts});
  await assert.rejects(run({planId:'old'}),/已通过审查/);
  await assert.rejects(run({planId:'approved',cues:[]}),/选一种/);
  await assert.rejects(run({planId:'approved',duration:15}),/片长/);
  assert.equal(received,undefined);
  await assert.rejects(run({planId:'approved'}),/before synthesis/);
  assert.deepEqual(received,shortDirectionFor(current).voiceCues);
});

test('propagation derives travel from distance, uses the last input at a join, and seeks in either direction',()=>{
  const model=propagation([
    {id:'join',seconds:1,delay:1,after:['a','b']},
    {id:'a',path:[[0,0],[3,4],[3,4],[13,4]],speed:5},
    {id:'b',path:[[0,0],[0,5]],speed:5}
  ],{from:2,rate:.5});
  assert.deepEqual(model.events.join,{start:10,end:12,seconds:1,distance:0});
  assert.deepEqual(model.at(4).a.point,[3,4]);
  assert.deepEqual(model.at(6).a.trail,[[0,0],[3,4],[8,4]]);
  assert.equal(model.at(4).b.arrived,true);
  assert.equal(model.at(9.99).join.started,false);
  assert.deepEqual(model.at(1).a.trail,[]);
  assert.equal(model.at(12).join.arrived,true);
  model.at(6).a.trail[0][0]=17;
  assert.deepEqual(model.at(6).a.point,[8,4]);
  for(const links of [[{id:'x',after:['x'],seconds:1}],[{id:'x',seconds:2,after:['y']}],
    [{id:'x',path:[[0,0],[0,0]],speed:20}],[{id:'a',speed:3}],[{id:'a',seconds:2},{id:'a',seconds:3}]])
    assert.throws(()=>propagation(links));
});

test('illustration keeps anchors, other names and reserved areas free, deferring labels that cannot fit',()=>{
  const art=illustration({},{theme:'paper'});
  const items=[{at:[160,120],size:[90,30]},{at:[180,131],size:[100,41]},{at:[80,238],size:[800,40]}];
  const [a,b,c]=art.callouts(items,{box:[10,40,400,300],avoid:[[15,90,114,50]],gap:15});
  assert.ok(a&&b);
  assert.equal(c,null);
  for(const l of [a,b]){
    assert.ok(l.box[0]>=10&&l.box[1]>=40&&l.box[0]+l.box[2]<=410&&l.box[1]+l.box[3]<=340);
    assert.ok(l.box[0]>=129||l.box[1]>=140||l.box[1]+l.box[3]<=90);
  }
  assert.ok(Math.abs(a.x-b.x)>=95||Math.abs(a.y-b.y)>=35.5);
  assert.throws(()=>illustration({},{theme:'unknown'}));
  assert.throws(()=>art.callouts(items,{}));
  assert.equal(inspectionTimeoutMs(12),45000);
  assert.ok(inspectionTimeoutMs(60,2)>inspectionTimeoutMs(60));
  assert.equal(inspectionTimeoutMs(5000,2),180000);
});

test('speech expands measured units, keeps zeros, boundaries and explicit readings intact',()=>{
  assert.equal(readQuantities('用时10ms、12.00s，温度-3°C，比率-5%，速度3.4m/s。'),
    '用时十毫秒、十二点零零秒，温度零下三摄氏度，比率负百分之五，速度三点四米每秒。');
  const codes='A12m 1,200m 2-3m 12345kg 100mph 2mg 17m/s²s';
  assert.equal(readQuantities(codes),codes);
  assert.equal(spokenText('1.20m，15°C','zh',[{phrase:'1.20m',spoken:'一米二'}],true),'一米二，十五摄氏度');
  assert.equal(spokenText('1.20m','zh'),'1.20m');
  assert.equal(spokenText('10ms','en',[],true),'10ms');
  assert.ok(delivery('百分之十','mandarin')<delivery('看见了吗？','mandarin'));
  assert.equal(speechEngine('macos','zh',undefined,true),'macos');
  assert.equal(speechEngine('auto','en',undefined,true),'auto');
  assert.equal(speechEngine('auto','zh','Tingting',true),'auto');
  assert.equal(mandarinHome({PIXELOOP_MANDARIN_HOME:'relative/path'}),undefined);
});

test('spoken phrase trimming guards soft edges and intentional pauses',()=>{
  const samples=Buffer.alloc(24000*2*3);
  for(const start of [.41,1.56])for(let i=0;i<12000;i++)samples.writeInt16LE(Math.round(1800*Math.sin(i*.13)),(Math.round(start*24000)+i)*2);
  const before=Buffer.from(samples);
  const voice=phrasePcm(samples,'一，二。'),pause=phrasePcm(samples,'一……二。');
  assert.ok(voice.length<pause.length&&pause.length<samples.length);
  assert.deepEqual(samples,before);
  assert.equal(voice.readInt16LE(0),0);
  assert.equal(voice.readInt16LE(voice.length-2),0);
  assert.throws(()=>phrasePcm(Buffer.alloc(2000),''),/有效发声/);
});

test('offline Mandarin timing and production share the identical local reading',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'||!mandarinHome()},async t=>{
    const root=await mkdtemp(join(tmpdir(),'science-voice-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const options={root,provider:'mandarin',ffmpeg:'ffmpeg',ffprobe:'ffprobe',duration:5,explain:true,language:'zh',
      cues:[{start:0,end:4.9,text:'气温降到-5°C，水面有什么变化？'}]};
    const timing=await measureNarration(options);
    assert.equal(timing.provider,'mandarin');
    assert.ok(timing.timing[0].naturalSeconds>1);
    const measured=await measureNarration({...options,cues:[{...options.cues[0],end:.6}]});
    assert.ok(measured.timing[0].extraSeconds>0);
    const output=await makeNarration(options);
    assert.equal(output.provider,timing.provider);
    assert.equal(output.cues[0].text,options.cues[0].text);
    assert.ok((await stat(output.path)).size>5000);
});

test('pair a late planned proof with the last audible frame of its exact line, without guessing',()=>{
  const film=shortDirectionFor(current);
  const line={text:draft.shots[2].lesson.spoken,from:8.12,to:10.8,audible:true,basis:'generated'};
  const speech={lines:[line]};
  const times=shortProbes(film,plan,speech);
  assert.ok(times.includes(269/25));
  const seen=times.map(time=>({time}));
  const observe=lines=>shortObservations(film,plan,seen,{lines}).evidence.at(-1);
  assert.equal(observe([line]).spokenEnd,269/25);
  for(const change of [{from:3},{to:12.4},{text:'不同的句子。'},{audible:false},{basis:'recorded'}])
    assert.equal(observe([{...line,...change}]).spokenEnd,undefined);
  assert.equal(observe([line,line]).spokenEnd,undefined);
  assert.equal(shortObservations(film,plan,[{time:296/25}],speech).evidence[0].spokenEnd,undefined);
});

test('measure diagram names with actual glyphs, slide inside the edge and keep leaders separate',()=>{
  const art=illustration({font:'600 18px sans-serif',measureText:t=>({width:t.length*17,actualBoundingBoxAscent:18,actualBoundingBoxDescent:6})});
  const [a]=art.callouts([{at:[125,2],text:'1 米',side:'right'}],{box:[0,0,240,100],gap:18});
  assert.ok(a.box[1]>=0&&a.box[2]>=51&&a.box[3]>=24);
  assert.equal(a.leader[0][1],a.leader[1][1]);
  const [h,v]=art.callouts([{at:[70,90],size:[36,18],side:'right'},{at:[82,78],size:[32,18],side:'below'}],
    {box:[0,0,250,180],gap:16});
  assert.ok(h&&v);
  assert.ok(!(h.leader[1][0]>=82&&v.leader[1][1]>=90));
});
