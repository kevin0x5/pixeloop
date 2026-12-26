import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {measureSpeech,speechReport} from '../runtime/composition-speech.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {qualityPolicy} from '../runtime/composition-direction.mjs';
import {capturePolicy} from '../runtime/composition-render.mjs';

const line=(from,to,text)=>({from,to,text,basis:'track',audible:true});
const caption=(start,end,text)=>({start,end,text});
const sync=(lines,cues)=>speechReport(lines,cues,30,9).findings.filter(f=>f.kind==='sync');
test('完全错开的字幕、拆分短语和重复出现的同一句都按各自的发声核对',()=>{
  const a=line(0,2,'初到香港，先找住宿');
  assert.equal(sync([a],[caption(3,5,a.text)]).filter(f=>f.strong).length,1);
  assert.equal(sync([a],[caption(1,2,a.text)]).length,1);
  assert.deepEqual(sync([a],[caption(0,.9,'初到香港'),caption(.9,2,'先找住宿')]),[]);
  assert.equal(sync([a],[caption(3,4,'初到香港'),caption(4,5,'先找住宿')]).length,1);
  const again=line(4,6,a.text);
  assert.deepEqual(sync([a,again],[caption(0,2,a.text),caption(4,6,a.text)]),[]);
  assert.equal(sync([a,again],[caption(4,6,a.text)])[0].from,0);
  assert.deepEqual(sync([a],[caption(0,2,'有意简写的异文字幕')]),[]);
  assert.deepEqual(sync([{...a,basis:'captions'}],[caption(3,5,a.text)]),[]);
});

function reviewFixture({lines=[],quality,playbackReviews}={}){
  const calls=[],captures=[],tools=new Map();let run='run-one',failures=0;
  const saved=new Map(),revision={projectId:'project',versionId:'version-1',revision:'revision-1'};
  const film=({versionId})=>({run,context:'same-context',versionId,samples:[],issues:[],scope:'film',
    verify:saved.get(versionId+'/'+run),qualityReview:quality,playbackReviews,speech:{lines},
    audio:[{start:0,duration:16}],expectedCaptions:[caption(8,9,'只在字幕中出现')]});
  const backend={read:async input=>({requirements:'只检查文字',evidence:film(input),illustrated:true,
      shotPlan:{id:'plan',goals:[{}],shots:[{id:'s'}],authored:['s'],review:{verdict:'proceed'}}}),same(){},
    readFilmEvidence:async(_project,latest)=>latest,startProductionActivity:()=>()=>{},
    inspect:async input=>({...film(input),scope:input.times?'targeted':'film'}),
    wholeFilmEvidence:async input=>{captures.push(run);return film(input);},
    recordVerify:async(evidence,result)=>{const checked={...result,evidenceRun:evidence.run};
      saved.set(evidence.versionId+'/'+evidence.run,checked);return checked;}};
  registerCompositionTools({backend,install:(name,_description,_schema,fn)=>tools.set(name,fn),agents:{
    root:async()=>({agent:{},dispose:async()=>{}}),
    main:(_agent,_prompt,_schema,signal)=>new Promise((resolve,reject)=>{
      const id='reviewer-'+calls.length;
      if(failures>0){failures--;calls.push({signal});reject(new Error('temporary'));return;}
      const abort=()=>reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
      calls.push({signal,prompt:_prompt,pass:(verdict='pass')=>{
        signal.removeEventListener('abort',abort);resolve({session:id,value:{verdict,reason:verdict,targets:[]}});
      }});
    })
  }});
  const inspect=overrides=>tools.get('pixeloop_inspect_editable')({...revision,...overrides},{agent:{id:'author'}});
  return {calls,captures,inspect,resume:async()=>(await inspect()).productionReview,setRun:x=>{run=x;},fail:()=>{failures++;},
    quality:()=>tools.get('pixeloop_quality_review')(revision,{agent:{id:'author'}}),
    verify:(signal,overrides={},author='author')=>tools.get('pixeloop_verify_editable')({...revision,...overrides},{signal,agent:{id:author}})};
}
test('同一版从不同制作会话并发核对仅调用一次，审查者不能领取自己的结论',async()=>{
  const f=reviewFixture({quality:approved});
  const first=f.resume(),other=f.verify(undefined,{},'another-author');
  const self=assert.rejects(f.verify(undefined,{},'reviewer-0'),/独立会话/);
  await setImmediate();
  assert.equal(f.calls.length,1);
  f.calls[0].pass('fail');
  await self;
  assert.equal((await first).verify,'fail');
  assert.equal((await other).verdict,'fail');
  await assert.rejects(f.verify(undefined,{},'reviewer-0'),/独立会话/);
  assert.equal(f.calls.length,1);
});
test('共享的一轮审查允许单个等待者取消，剩余使用者取得同一份回执',async()=>{
  const f=reviewFixture(),cancel=new AbortController();
  const first=f.verify(cancel.signal),second=f.verify(),third=f.verify();
  await setImmediate();assert.equal(f.calls.length,1);assert.equal(f.captures.length,1);
  cancel.abort();await assert.rejects(first,/abort/i);assert.equal(f.calls[0].signal.aborted,false);
  f.calls[0].pass();
  const a=await second,b=await third;assert.deepEqual(a,b);assert.deepEqual(await f.verify(),a);
  assert.equal(f.calls.length,1);
});
test('最后等待者离开或模型失败后可重试，换版本和换证据不能共享',async()=>{
  const f=reviewFixture(),cancel=new AbortController();
  const gone=f.verify(cancel.signal);await setImmediate();cancel.abort();await assert.rejects(gone,/abort/i);
  assert.equal(f.calls[0].signal.aborted,true);
  f.fail();assert.equal((await f.verify()).verdict,'needs_evidence');
  const first=f.verify();await setImmediate();const other=f.verify(undefined,{versionId:'other-version'});
  await setImmediate();f.setRun('another-run');const fresh=f.verify();await setImmediate();
  assert.equal(f.calls.length,5);for(const item of f.calls.slice(2))item.pass();
  const [a,b,c]=await Promise.all([first,other,fresh]);
  assert.notEqual(a.reviewer,b.reviewer);assert.notEqual(a.evidenceRun,c.evidenceRun);
});

const approved={verdict:'ready_for_playback',policy:qualityPolicy,capturePolicy,shotPlanId:'plan',evidenceRun:'run-one'};
test('无分镜台词的工程按成片时间提交旁白，不能把字幕或音轨时长当成台词',async()=>{
  const lines=[{...line(.46,2.22,'第一句'),basis:'generated',sourceAudible:true,quiet:[]},
    line(3,4,'原录音文稿'),{...line(8,9,'只在字幕中出现'),basis:'captions'},line(12,13,undefined)];
  const f=reviewFixture({lines});
  const decision=f.verify();await setImmediate();
  const payload=JSON.parse(f.calls[0].prompt.split('\n').at(-1));
  assert.deepEqual(payload.spoken,[{...line(.46,2.22,'第一句'),basis:'generated',sourceAudible:true},lines[1]]);
  assert.equal(payload.scenes,undefined);
  assert.deepEqual(payload.sceneAudioClips,[{start:0,duration:16}]);
  assert.equal(payload.expectedCaptions[0].text,'只在字幕中出现');
  assert.equal(payload.untranscribed.length,2);
  assert.ok(payload.untranscribed.every(span=>!('text' in span)));
  f.calls[0].pass();await decision;
});
test('已审画面只补文案，同步重试合并，缺少证据允许重试，最终决定不可重抽',async()=>{
  for(const verdict of ['pass','fail']){
    const f=reviewFixture({quality:approved});
    const initial=f.resume();await setImmediate();f.calls[0].pass('needs_evidence');
    assert.equal((await initial).verify,'needs_evidence');
    const next=f.resume(),other=f.resume();await setImmediate();
    assert.equal(f.calls.length,2);f.calls[1].pass(verdict);
    const result=await next;assert.deepEqual(await other,result);assert.equal(result.verify,verdict);
    assert.equal((await f.verify()).verdict,verdict);
    assert.equal((await f.resume()).verify,verdict);
    assert.equal(f.calls.length,2);
  }
});
test('制作时整片审查会核对文案，局部自测、退回和已核对版本不重复请求',async()=>{
  const rejected=reviewFixture({quality:{...approved,verdict:'revise'}});
  assert.equal((await rejected.resume()).verdict,'revise');
  assert.equal(rejected.calls.length,0);
  const quality={...approved,verdict:'needs_playback',windows:[{at:1}]};
  for(const confirmed of [false,true]){
    const f=reviewFixture({quality,playbackReviews:confirmed?[{window:0,verdict:'pass',evidenceRun:'run-one'}]:[]});
    for(const options of [{times:[.25]},{scale:2},{refresh:true}]){
      assert.equal((await f.inspect(options)).productionReview,undefined);
    }
    assert.equal(f.calls.length,0);
    const review=f.resume();await setImmediate();f.calls[0].pass();
    const decision=await review;
    assert.equal(decision.verdict,confirmed?'ready_for_playback':'needs_playback');
    assert.equal((await f.quality()).verdict,decision.verdict);
    assert.equal(decision.verify,'pass');
    assert.equal((await f.resume()).verify,'pass');
    assert.equal(f.calls.length,1);
  }
  assert.equal(quality.verdict,'needs_playback');
});

test('音量证据使用实际双声道、素材裁剪和最终增益，纯音乐作品没有旁白告警',
  {skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async()=>{
  const root=await mkdtemp(join(tmpdir(),'pl-mix-audibility-'));
  try{
    const ffmpeg=process.env.PIXELOOP_FFMPEG??'ffmpeg';
    const encode=(name,filter)=>execFileSync(ffmpeg,['-v','error','-f','lavfi','-i',filter,
      '-c:a','pcm_s16le',join(root,name)]);
    encode('spoken.wav','aevalsrc=0.3*sin(900*t)|-0.3*sin(900*t):s=8000:d=182');
    encode('bed.wav','aevalsrc=0.2*sin(600*t):s=8000:d=2');
    const narrator={src:'spoken.wav',start:.3,duration:1,offset:180.5,gain:1,role:'narration',narrationText:'请看这一段'};
    const music={src:'bed.wav',start:0,duration:2,offset:0,gain:1,role:'music'};
    const examine=audio=>measureSpeech({root,ffmpeg,assets:[],timeline:{fps:30,duration:2,audio}});
    const normal=await examine([narrator,music]);
    assert.equal(normal.lines[0].sourceAudible,true);
    assert.ok(Math.abs(normal.lines[0].from-.3)<.03);
    assert.deepEqual(normal.findings,[]);
    const quiet=await examine([{...narrator,gain:.02},music]);
    assert.equal(quiet.lines[0].mix.status,'masked');assert.equal(quiet.lines[0].audible,false);
    assert.equal(quiet.findings[0].kind,'mix');
    const song=await examine([music]);assert.deepEqual(song.lines,[]);assert.deepEqual(song.findings,[]);
  }finally{await rm(root,{recursive:true,force:true});}
});
