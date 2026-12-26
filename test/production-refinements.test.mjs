import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spokenText,measuredCuts,placeSpokenLines} from '../runtime/narration.mjs';
import {phrasePcm} from '../runtime/spoken-delivery.mjs';
import {readoutChanges,bridgeFrames,checkMotionIssue} from '../runtime/review-cues.mjs';
import {stageTimes,storyClock} from '../runtime/story-stage.mjs';
import {quietWindows} from '../runtime/film-rhythm.mjs';
import {observeFocusHandoffs} from '../runtime/composition-focus.mjs';
import {stageViewerVersion} from '../runtime/composition-audience.mjs';
import {groupReviewWindows} from '../runtime/action-recheck.mjs';

test('本地普通话按语义读尺寸和乘法，不改显示文案、用户读法、型号或其他语种',()=>{
  const say=(text,edits=[])=>spokenText(text,'zh',edits,true,'mandarin');
  assert.equal(say('边长为2.5米，长宽不变。'),'边常为二点五米，常宽不变。');
  assert.equal(say('长乘宽，再量一量。'),'常乘宽，再梁一梁。');
  assert.equal(say('长×宽×高，3×4cm，1.5×2。'),'常乘以宽乘以高，三乘以四厘米，一点五乘以二。');
  assert.equal(say('调低亮度，-5摄氏度。'),'条低亮度，零下五摄氏度。');
  const codes='A12m 1,200m 2-3m 12345kg 100mph 2mg 17m/s²s';
  assert.equal(say(codes),codes);
  const keep='孩子长高了，校长说产量增长了，空调高效运转。';
  assert.equal(say(keep),keep);
  assert.equal(say('长宽',[{phrase:'长宽',spoken:'长和宽'}]),'长和宽');
  assert.equal(spokenText('长宽','yue',[],true,'mandarin'),'长宽');
  assert.equal(spokenText('长宽','zh',[],true,'macos'),'长宽');
});
test('数词中的静音只压缩空隙，标点、停顿和气口保留',()=>{
  const tone=Buffer.alloc(240*2*36);
  for(let i=0;i<tone.length;i+=2)tone.writeInt16LE(Math.sin(i/45)*7500,i);
  const input=Buffer.concat([tone,Buffer.alloc(240*2*26),tone]);
  const a=phrasePcm(input,'十二厘米');
  assert.ok(a.length<input.length);
  assert.equal(phrasePcm(input,'十二，厘米').length,input.length);
  assert.equal(phrasePcm(input,'十二……厘米').length,input.length);
  const loud=pcm=>{let n=0;for(let i=0;i<pcm.length;i+=2)if(Math.abs(pcm.readInt16LE(i))>80)n++;return n;};
  assert.ok(Math.abs(loud(a)-loud(input))<300);
});
test('按实际语速排片，重复台词中的数据跟着各自的句子移动',()=>{
  const cues=[{text:'现在呢？',start:0,end:1,naturalSeconds:1.31},{text:'现在呢？',start:1,end:4,naturalSeconds:1.07,keyPhrases:['现在']}];
  const references=[{start:1,end:4,value:'2'}],clock=measuredCuts(cues,4,30);
  const placed=placeSpokenLines(cues,references,clock,4);
  assert.deepEqual(placed.references,[{...references[0],start:placed.cues[1].start,end:placed.cues[1].end}]);
  assert.equal(references[0].start,1);
  assert.ok(placed.cues[1].start>1.3&&placed.cues[1].end<=4);
  assert.deepEqual(placed.cues[1].keyPhrases,['现在']);
  assert.throws(()=>placeSpokenLines(cues,[{start:1,end:3}],clock,4),/对应/);
  assert.throws(()=>placeSpokenLines(cues,references,measuredCuts(cues,2,30),2),/时长/);
});
test('连续读数只匹配邻近的同一对象和单位，不按变化自动判错',()=>{
  const point=(text,x=.45,y=.26)=>({text,x,y});
  const before=[point('温度'),point('12.5℃',.56)];
  const check=(marks,time=.7)=>readoutChanges([{time:0,marks:before},{time,marks}]);
  const change=check([point('温度'),point('0℃',.56),point('0℃',.56)]);
  assert.equal(change.length,1);
  assert.ok(change[0].reset);
  assert.equal(change[0].was,12.5);
  assert.equal(change[0].action,undefined);
  for(const marks of [[point('湿度'),point('0℃',.56)],[point('温度'),point('0%',.56)],
    [point('温度'),point('0℃',.72)],[point('温度'),point('0℃',.56),point('4℃',.57)]])
    assert.deepEqual(check(marks),[]);
  assert.deepEqual(check([point('温度'),point('0℃',.56)],2.1),[]);
  const frames=Array.from({length:30},(_,i)=>({time:i*.1,marks:[point('剩余 '+(29-i)+' 秒')]}));
  assert.equal(readoutChanges(frames)[0].reset,true);
  assert.ok(readoutChanges(frames).length<=4);
});
test('只在动作证据不足时转为必需的原速回看。保留真实的遮挡和声音问题',()=>{
  const issue={basis:'motion',action:'revise',dimension:'transition',at:2,observation:'跳变'};
  const pictures=[{kind:'candidate',frames:[1.4,1.8]},{kind:'baseline',frames:[2]}];
  const check=i=>checkMotionIssue(i,pictures,4);
  assert.ok(check(issue).critical&&check(issue).action==='watch');
  for(const other of [{basis:'occlusion'},{dimension:'sound'},{basis:'reading-time'}])
    assert.equal(check({...issue,...other}).action,'revise');
  pictures.push({kind:'candidate-2',frames:[2.05]});
  assert.equal(check(issue),issue);
  assert.deepEqual(bridgeFrames([{beforeAt:0,actionAt:2,resultAt:3}],[0,.4,1,2,2.5,3].map(time=>({time}))),[1,2.5]);
});
test('补齐过疏的采样，留住阅读停顿，出场进度支持反向跳转',()=>{
  const shot={id:'a',frames:120,startFrame:0,endFrame:120};
  const plan={fps:20,shots:[shot]};
  const timeline=()=>stageTimes([],plan).map(time=>({time,difference:0}));
  assert.ok(quietWindows(timeline(),plan.shots,20)[0].to>5);
  const paint=(time,i)=>storyClock(plan.shots,20,time).p.reveal(i,3,{from:1,to:4});
  assert.equal(paint(3.8,2),1);
  assert.equal(paint(0,1),0);
  assert.ok(paint(2,0)>paint(2,2));
  assert.throws(()=>paint(2,3),/顺序/);
  shot.check={frame:12,throughFrame:119,readText:'说明'};
  assert.deepEqual(quietWindows(timeline(),plan.shots,20),[]);
  assert.ok(timeline().every(s=>s.time<=.6||s.time===5.95));
});
test('同一次回看能核对同一段动作和结果，不混入音频、转场或计时凭据',()=>{
  const action={shotId:'s',at:2,from:1,to:3,viewerMode:'silent',observation:'发生了什么'};
  const note={from:.9,to:2.8,at:2,observation:'查看结果'};
  const review={stageViewer:stageViewerVersion,verdict:'needs_playback',audience:[
    {id:'q',mode:'action',verdict:'playback',question:action.observation,shotId:'s',at:2,from:1,to:3}]};
  const merge=(one=note)=>groupReviewWindows({...review,windows:[action,one]}).windows;
  const merged=merge();
  assert.equal(merged.length,1);
  assert.deepEqual([merged[0].from,merged[0].to],[.9,3]);
  assert.deepEqual(merged[0].pictureCheck,note);
  for(const changes of [{viewerMode:'sound'},{focusHandoff:true},{timingKeys:['k']},{to:1.2}])
    assert.equal(merge({...note,...changes}).length,2);
});
test('只复用同一工程逐帧一致且无争议的交接观察，换图、改问题或审片者冲突都重看',async()=>{
  const q={id:'q',at:1,from:.7,to:1.3,sampleTimes:[.7,1,1.2],question:'切换后看到了什么？'};
  let digest='a'.repeat(64),calls=0;
  const backend={focusReviewSheet:async()=>({frames:[.7,.8,.9,1,1.1,1.2],columns:3,sequence:{count:6,fps:10,digest}})};
  const agents={root:async()=>({agent:{},dispose:async()=>{}}),main:async()=>({session:'observer'+(++calls),
    value:{observations:[{id:'q',basis:'visible',recognizedAt:1.1,before:'浅色',after:'深色',guide:'轮廓'}]}})};
  const attach=async rows=>(await Promise.all(rows.map(async([kind,load])=>{const data=await load();return data&&{kind,...data};}))).filter(Boolean);
  const view=(projectId='one',exclude=[])=>observeFocusHandoffs({entries:[{q,evidence:{projectId,samples:[]}}],
    agents,backend,execution:{agent:{id:'owner'}},attach,reuseActions:true,exclude});
  assert.equal((await view())[0].observer,'observer1');
  assert.ok((await view())[0].reused);
  assert.equal((await view('one',['observer1']))[0].observer,'observer2');
  await view('other');
  digest='b'.repeat(64);await view();
  q.question='画面变化呢？';await view();
  assert.equal(calls,5);
});
