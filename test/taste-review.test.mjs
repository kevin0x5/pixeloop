import test from 'node:test';
import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {decideTaste,tasteSignals} from '../runtime/composition-taste.mjs';

test('空泛表达只在真实画面或有发声的文稿中提示，用户指定原句保留',()=>{
  const options={frames:[],samples:[{time:.5,text:['解锁无限可能','二维码已识别']}],fps:24,duration:4};
  const spoken=[{from:2,to:3,text:'让未来触手可及',sourceAudible:true,basis:'generated'}];
  const hints=tasteSignals({...options,spoken});
  assert.deepEqual(hints.map(h=>h.kind),['spoken-copy','generic-copy']);
  assert.deepEqual(tasteSignals({...options,spoken,brief:'画面用「解锁无限可能」，原旁白「让未来触手可及」'}),[]);
  assert.deepEqual(tasteSignals({...options,brief:'别用「解锁无限可能」之类的口号。'}).map(h=>h.kind),['generic-copy']);
  assert.deepEqual(tasteSignals({...options,samples:[],spoken:[{...spoken[0],basis:'captions'}]}),[]);
  assert.deepEqual(tasteSignals({...options,samples:[],spoken:[{...spoken[0],sourceAudible:false}]}),[]);
  const decision=hints.map(h=>({id:h.id,verdict:'keep',observation:'是片中两次提示的原句',impact:'与实际对照共用固定说明'}));
  assert.deepEqual(decideTaste(hints,decision,[]).map(h=>h.verdict),['keep','unreviewed']);
  assert.equal(decideTaste([hints[1]],[{...decision[1],verdict:'edit',revision:'换成实际动作'}],[])[0].verdict,'unreviewed');
  assert.deepEqual(decideTaste(hints,decision,[{kind:'taste',frames:[.5]}]).map(h=>h.verdict),['keep','keep']);
});

const brief='介绍图书馆自助还书。先识别读者证，再把书送入槽口，最后显示已归还。只用明确写出的三个事实。';
const file=(path,content)=>({path,content});
const expected=['读者证已识别','书已进入槽口','已归还'];
const thirds=['card','return','done'];
const clock={duration:9,fps:24,width:640,height:360,audio:[],
  facts:Object.fromEntries(thirds.map((id,index)=>[id,expected[index]])),
  factChecks:thirds.map((key,index)=>({key,marker:key,at:3*index+2}))};

function film(mode,at){
  return `<!doctype html><meta charset="utf-8"><style>
  html,body{margin:0;background:#111f29}svg{display:block;width:100vw;height:100vh}
  text{font-family:system-ui,sans-serif;fill:#eee9d8;font-weight:600}
  </style><svg viewBox="0 0 640 360" role="img"></svg><script>
  const pages=${JSON.stringify(expected)},ids=${JSON.stringify(thirds)},mode=${JSON.stringify(mode)},proofAt=${at??-1};
  const stage=document.querySelector('svg');
  const box=(x,y,w,h,fill)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'"/>';
  const glyph=(x,y,size,word,fact)=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'"'+
    (fact?' data-pixeloop-fact="'+fact+'"':'')+'>'+word+'</text>';
  window.pixeloopFrame=t=>{
    const i=Math.min(2,Math.floor(t/3)),local=t-i*3;
    const cream='#eee9d8', dark='#172d3b',paper='#c8b38e';
    const ink=mode==='paint'&&i===1?'#c7a16c':'#69b7ac';
    const fixed=i===1&&(mode==='new' || mode==='flash' && Math.round(t*24)===Math.round(proofAt*24));
    const frame=box(0,0,640,360,'#111f29');
    if(fixed){
      const travel=1-Math.pow(1-Math.max(0,Math.min(1,(local-.25)/1.4)),3);
      const x=59+travel*301;
      stage.innerHTML=frame+box(405,0,235,318,'#2b4550')+box(363,139,277,50,'#091217')+
        box(388,141,193,6,'#9aafae')+box(76,208,320,6,'#557680')+
        box(x,151,103,38,paper)+box(x,185,103,5,'#755b48')+box(x+8,158,4,21,'#785747')+
        box(40,55,6,22,ink)+glyph(58,73,22,'借阅记录 / 02')+
        glyph(40,253,33,pages[i],ids[i])+glyph(42,290,18,'归还口接住了书')+box(0,317,640,2,'#61777b');
      return;
    }
    const progress=Math.max(0,Math.min(1,local/.7));
    stage.innerHTML=frame+box(124,38,392,253,dark)+box(124,38,392,2,'#3d5d69')+
      box(151,64,67,8,ink)+box(181,126,278,34,ink)+box(208,136,224,13,'#223b49')+
      box(181,178,278,7,'#567988')+box(237+progress*15,100,115,9,paper)+
      glyph(208,232,25,pages[i],ids[i])+box(181,250,278,3,'#476473')+glyph(167,278,15,'图书馆自助归还');
  };
  </script>`;
}

test('原生审片可保留有意复用，真实返工拦住换色和单帧蒙混，允许重拍构图',{
  // This scenario runs three separate full-frame candidate comparisons plus
  // independent film reviews. The timeout covers the combined scenario; it
  // must not truncate an otherwise successful sequence of browser captures.
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',timeout:300_000,
},async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-editorial-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  const stages={};
  let time=performance.now();
  const mark=name=>{const now=performance.now();stages[name]=Math.round(now-time);time=now;};
  try{
    const project=await backend.create({title:'还书的三步',brief});
    const save=(version,mode,at)=>backend.save({...version,summary:mode,files:[
      file('composition.json',JSON.stringify(clock)),file('index.html',film(mode,at)),
    ]});
    const original=await save(project,'original');
    const plan=await backend.planShots({...original,duration:9,fps:24,goals:[{id:'steps',intent:'看懂自助归还的三个动作'}],
      shots:thirds.map((id,index)=>({id,title:expected[index],frames:72,goalIds:['steps'],action:['读卡','书进入归还口','机器登记'][index],
        outcome:expected[index],handoff:'下一项归还操作',check:{frame:46,expect:expected[index]}}))});
    await backend.recordShotPlanReview(original,plan.id,{verdict:'proceed',reason:'已明确三个步骤',issues:[]});
    const handlers=new Map();
    let editorial='keep';
    registerCompositionTools({backend,install:(name,_d,_s,fn)=>handlers.set(name,fn),
      attachEvidence:async path=>{assert.ok((await readFile(path)).length>0);return {evidenceImage:path};},
      agents:{root:async()=>({agent:{id:'editor'},dispose:async()=>{}}),main:async(_a,prompt,_s,_signal,images)=>{
        const packet=JSON.parse(prompt.split('\n').at(-1));
        assert.ok(images.length>0);
        if(packet.windows){
          assert.equal(images.length,2);
          return {session:'editor',value:{verdict:'pass',reason:'改拍拉开书和槽口的位置，原来的归还结果仍可见',
            lesson:'把归还动作改为侧面拍到书进入槽口。',observations:[{target:0,observed:'可见书从左滑进右侧槽口'}]}};
        }
        const hints=packet.candidate.taste??[];
        return {session:'editor',value:{reason:'按画面检查三个步骤',issues:[],taste:hints.map(hint=>({
          id:hint.id,verdict:editorial,observation:'三个镜头主体都在居中的同一块深色面板',
          impact:editorial==='keep'?'同一仪表盘的排版有利于逐项对读':'第二镜需要看清书怎样进入槽口，面板上的换字代替了动作',
          revision:editorial==='edit'?'第二镜改成横向跟拍，让读者看见书进入右方槽口':''}))}};
      }}});
    const call=(name,args)=>handlers.get('pixeloop_'+name)(args,{agent:{id:'author'},signal:t.signal});
    const kept=await call('quality_review',original);
    assert.equal(kept.taste.find(h=>h.kind==='layout-repeat')?.verdict,'keep',JSON.stringify(kept.candidate.taste));
    assert.equal(kept.verdict,'ready_for_playback');
    const same=await save(original,'same');
    editorial='edit';
    const before=await call('quality_review',same);
    const hint=before.taste.find(h=>h.verdict==='edit');
    assert.ok(hint?.similarity>=.86,JSON.stringify(before.taste));
    assert.equal(before.verdict,'revise');
    mark('initialFilmReviews');
    const target=await call('plan_repair',same);
    assert.deepEqual(target.windows.map(w=>[w.from,w.to,w.channel]),[[3,6,'picture']]);
    const painted=await save(same,'paint');
    const paintResult=await call('test_repair',painted);
    assert.equal(paintResult.last.state,'test_failed');
    assert.match(paintResult.last.technicalIssues.join(' '),/仍与相邻镜头采用相同构图/);
    assert.equal(paintResult.last.outsideCount,0);
    mark('recolorComparison');
    const flash=await save(painted,'flash',hint.at);
    const flashResult=await call('test_repair',flash);
    assert.equal(flashResult.last.state,'test_failed');
    assert.match(flashResult.last.technicalIssues.join(' '),/仍与相邻镜头采用相同构图/);
    mark('singleFrameComparison');
    // Try the genuine edit in a separate repair, preserving the failed attempt ledger.
    await backend.repairs.abandon(flash);
    const restored=await backend.read({projectId:flash.projectId});
    await call('plan_repair',restored);
    const newCut=await save(restored,'new');
    const verified=await call('test_repair',newCut);
    assert.equal(verified.last.state,'awaiting_verify',JSON.stringify(verified.last.technicalIssues));
    assert.equal(verified.last.outsideCount,0);
    assert.equal((await call('verify_repair',newCut)).status,'accepted');
    assert.equal((await call('quality_review',newCut)).verdict,'ready_for_playback');
    mark('retakeAndFinalReview');
    t.diagnostic(JSON.stringify({similarity:hint.similarity,checked:verified.last.checkedPictureProbes,retainedOutside:verified.last.outsideCount===0}));
    const destination=process.env.PIXELOOP_TASTE_EVIDENCE_DIR;
    if(destination){
      await mkdir(destination,{recursive:true});
      for(const [name,version] of [['before',same],['retake',newCut]]){
        const clip=await backend.renderReviewClip(version.projectId,version.versionId,0,clock.duration);
        await copyFile(clip.path,join(destination,name+'.mp4'));
      }
      await writeFile(join(destination,'checks.json'),JSON.stringify({interval:[3,6],layoutSimilarity:hint.similarity,
        preservedFrames:clock.fps*6,rejected:['paint','flash'],verified:true,judge:'controlled-receipt'},null,2)+'\n');
    }
  }finally{
    t.diagnostic(JSON.stringify({stageMilliseconds:stages}));
    await backend.close();
    await rm(root,{recursive:true,force:true});
  }
});
