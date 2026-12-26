import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { readTimeline } from '../runtime/composition-render.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';
import { compareRepair, protectedReviewData, repairScope } from '../runtime/composition-repair.mjs';

const clock={width:320,height:180,duration:12,fps:24,facts:{price:35,model:'M1'},factChecks:[]};
const label={channel:'picture',from:4,at:4.5,to:5,criterion:'将标签 A 改为 B'};
const file=(path,content)=>({path,content});
const timeline=(values={})=>file('composition.json',JSON.stringify({...clock,...values}));
const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};

test('每项返工均有图证，声画同时改变与只需二者之一分别计数',()=>{
  const many=Array.from({length:8},(_,i)=>({...label,at:i+.5,from:i,to:i+1}));
  const scope=repairScope(clock,many);
  for(const t of scope.targets)assert.ok(scope.illustration.includes(t.frame));
  const both={...label,channel:'both'};
  const a=repairScope(clock,[both,{...both,requiredChange:'either'}]);
  const before={frames:a.probes.map(frame=>({digest:String(frame)})),pcm:Buffer.alloc(0)};
  const after={...before,frames:before.frames.map((f,i)=>i===4*clock.fps?{digest:'blue'}:f)};
  const measured=compareRepair(a,before,after);
  assert.deepEqual(measured.missing.map(t=>t.requiredChange),['both']);
  assert.equal(measured.changes.sound,0);
});

test('事实订正只开放用户确认的字段和新值，其他事实继续保护',()=>{
  const change={...label,category:'facts',factCorrection:{key:'price',value:38}};
  const scope=repairScope(clock,[change]);
  assert.deepEqual(protectedReviewData(clock,{...clock,facts:{price:38,model:'M1'}},scope),[]);
  for(const facts of [{price:37,model:'M1'},{price:38,model:'M2'},{price:38}]){
    assert.ok(protectedReviewData(clock,{...clock,facts},scope).length);
  }
  assert.throws(()=>repairScope(clock,[{...change,factCorrection:{key:'unlisted',value:38}}]),/字段/);
});

test('原生返工接受正确事实订正，同时保留追加要求和原基线',native,async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-fact-repair-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  try{
    const tools=new Map();
    registerCompositionTools({backend,install:(name,_desc,_schema,fn)=>tools.set(name,fn),agents:{
      root:async()=>({agent:{id:'independent'},dispose:async()=>{}}),
      main:async()=>({session:'independent',value:{verdict:'pass',reason:'价格字样从 35 变成 38。',observations:[
        {target:0,observed:'第一秒价格 38'},{target:1,observed:'第二秒标志 B'}]}}),
    }});
    const call=(name,args)=>tools.get('pixeloop_'+name)(args,{agent:{id:'writer'},signal:new AbortController().signal});
    const base=await backend.create({title:'价签订正',brief:'价格改成 38，型号继续使用 M1'});
    const clock2={duration:2,fps:12,factChecks:[{key:'price',marker:'price',at:.5}]};
    const html=v=>file('index.html','<style>body{background:#234;color:#fff}</style><b data-pixeloop-fact="price"></b><i>标<span>志</span><em></em></i><script>window.pixeloopFrame=t=>{document.querySelector("b").textContent=window.pixeloopFacts.price;document.querySelector("em").textContent=t>=1?'+JSON.stringify(v)+':""}</script>');
    const baseline=await call('save_editable',{...base,files:[timeline(clock2),html('A')],summary:'原稿'});
    const change={at:.5,from:0,to:2,channel:'picture',category:'facts',criterion:'将价格从 35 修正为 38',factCorrection:{key:'price',value:38}};
    const first=await call('plan_repair',{...baseline,findings:[change]});
    const candidate=await call('save_editable',{...baseline,files:[timeline({...clock2,facts:{price:38,model:'M1'}})],summary:'订正价格'});
    const ok=await call('test_repair',candidate);
    assert.equal(ok.last.state,'awaiting_verify',JSON.stringify(ok.last));
    const extra={at:1.5,from:1,to:2,channel:'picture',criterion:'标志 A 改为 B',observe:'text',expectedText:'标志 B'};
    const added=await call('plan_repair',{...candidate,findings:[extra]});
    assert.notEqual(first.id,added.id);
    assert.equal(added.baseline.versionId,baseline.versionId);
    assert.equal(added.windows.length,2);
    assert.equal(added.attempts,0);
    assert.equal((await call('plan_repair',{...candidate,findings:[extra]})).id,added.id);
    await assert.rejects(call('verify_repair',candidate),/自测/);
    assert.deepEqual((await call('test_repair',candidate)).last.missing.map(item=>item.criterion),[extra.criterion]);
    const latest=await call('save_editable',{...candidate,files:[html('B')],summary:'改第二秒标志'});
    const history=[];
    const frames=backend.repairs.frames.bind(backend.repairs);
    backend.repairs.frames=(...args)=>{
      const report=args[7];
      args[7]=n=>{
        report(n);
        const project={...latest,repair:{active:added}};
        history.push(backend.repairs.progress(project));
        assert.equal(backend.repairs.progress({...project,versionId:'stale'}),undefined);
      };
      return frames(...args);
    };
    assert.equal((await call('test_repair',latest)).last.state,'awaiting_verify');
    assert.ok(history.length>1);
    assert.equal(history.at(-1).frames,history.at(-1).total);
    assert.ok(history.every((p,i)=>p.phase==='picture'&&p.frames>=(history[i-1]?.frames??0)));
    assert.equal(backend.repairs.progress({...latest,repair:{active:added}}),undefined);
    const accepted=await call('verify_repair',latest);
    assert.equal(accepted.status,'accepted');
    assert.equal(accepted.last.verify.observations.length,2);
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('自由画面逐帧保护，静帧缺失时裁决进入待播，已退回的同一画面不能翻判',native,async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-pixel-hold-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  try{
    const tools=new Map();
    registerCompositionTools({backend,install:(name,_desc,_schema,fn)=>tools.set(name,fn),agents:{
      root:async()=>({agent:{id:'independent'},dispose:async()=>{}}),
      main:async()=>({session:'independent',value:{verdict:'pass',reason:'受控通过'}}),
    }});
    const page=(fixed,remote,comment='')=>file('index.html','<style>body{background:#234;color:#fff}b{position:absolute}</style><b></b><!--'+comment+'--><script>window.pixeloopFrame=t=>{const n=document.querySelector("b");n.textContent=t>=4&&t<5?'+JSON.stringify(fixed?'B':'A')+':"车站";n.style.left=('+String(remote)+'&&Math.round(t*24)===197?120:10)+"px"}</script>');
    const base=await backend.create({title:'车站指示',brief:'更正第 4–5 秒标签，保留其他画面'});
    const first=await backend.save({...base,summary:'原稿',files:[timeline(),page(false,false)]});
    await backend.repairs.plan(first,{findings:[label]});
    const bad=await backend.save({...first,summary:'带远端异常',files:[page(true,true)]});
    const rejected=await backend.repairs.test(bad);
    assert.equal(rejected.last.checkedPictureProbes,288);
    assert.deepEqual(rejected.last.outside,[{channel:'picture',frame:197}]);
    const good=await backend.save({...bad,summary:'仅修目标',files:[page(true,false)]});
    const tested=await backend.repairs.test(good);
    assert.equal(tested.last.state,'awaiting_verify');
    const needed=await tools.get('pixeloop_verify_repair')(good,{agent:{id:'writer'}});
    assert.equal(needed.last.verify.verdict,'needs_playback');
    await backend.repairs.verdict(good,{run:tested.last.run,verdict:'fail',reviewer:'desktop-playback',reason:'用户要求继续调整标签'});
    const noChange=await backend.save({...good,summary:'仅改源码注释',files:[page(true,false,'再次保存')]});
    const same=await backend.repairs.status(good.projectId);
    if(same.active.status==='blocked')await assert.rejects(backend.repairs.test(noChange),/上限/);
    else assert.equal((await backend.repairs.test(noChange)).last.state,'verify_failed');
    t.diagnostic('12 秒 288 帧，跨镜头假修发现第 197 帧，正确修订范围外差异 0。');
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('结构化工程检出无交叠远镜头的单帧假修，正确修改复用其余镜头',native,async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-structured-single-frame-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  try{
    const base=await backend.create({title:'路牌改字',brief:'只修正第一镜的引导语，保持后两个镜头'});
    const marker={id:'marker',kind:'part',label:'路标',x:.38,y:.62,size:.15,color:'#dba75f'};
    const scenes=[
      {id:'intro',title:'去车站',frames:60,transition:'cut'},
      {id:'road',title:'沿街直走',frames:60,transition:'cut'},
      {id:'end',title:'抵达',frames:72,transition:'cut',objects:[marker]},
    ];
    const composition=(title,flash)=>scenes.map((shot,i)=>{
      if(i===0)return {...shot,title};
      if(i!==2||!flash)return shot;
      return {...shot,objects:[{...marker,keyframes:[
        {frame:17,x:.75,timing:'hold'},{frame:18,x:marker.x,timing:'hold'}]}]};
    });
    const frameClock=await backend.save({...base,summary:'稿件时基',files:[timeline({duration:8})]});
    const first=await backend.saveScenes({...frameClock,scenes:composition('去车站',false)});
    await backend.repairs.plan(first,{findings:[{channel:'picture',from:0,at:1,to:2.5,criterion:'第一镜写清楚去公交站'}]});
    const bad=await backend.saveScenes({...first,scenes:composition('去公交站',true)});
    const rejected=await backend.repairs.test(bad);
    assert.equal(rejected.last.state,'test_failed');
    assert.deepEqual(rejected.last.outside,[{channel:'picture',frame:137}]);
    const good=await backend.saveScenes({...bad,scenes:composition('去公交站',false)});
    const accepted=await backend.repairs.test(good);
    assert.equal(accepted.last.state,'awaiting_verify');
    assert.equal(accepted.last.outsideCount,0);
    assert.ok(accepted.last.reusedPictureProbes>=120);
    t.diagnostic(JSON.stringify({faultFrame:137,totalFrames:192,correctEditCaptured:accepted.last.checkedPictureProbes,
      correctEditUnchangedByDependency:accepted.last.reusedPictureProbes}));
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

test('返工取证重启后复用已完成的原生帧批次，再续算未取证的帧',native,async()=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-repair-checkpoints-'));
  const backend=new NativeComposition({root});
  const reopened=new NativeComposition({root,chromium:'/missing-pixeloop-browser'});
  try{
    const base=await backend.create({title:'返工断点',brief:'验证已取证的画面可以重用'});
    const current=await backend.save({...base,summary:'原稿',files:[
      timeline({duration:9,fps:30}),file('index.html','<body style="background:#234"><b style="color:white">路标</b><script>window.pixeloopFrame=()=>{}</script></body>'),
    ]});
    const work=backend.version(current.projectId,current.versionId);
    const film=await readTimeline(work);
    const repair=await backend.repairs.plan(current,{findings:[{...label,from:0,at:.5,to:1}]});
    const prefix=Array.from({length:240},(_,i)=>i);
    const scope={probes:prefix,illustration:[20],fullResolution:true};
    const first=await backend.repairs.frames(current.projectId,current.versionId,work,film,scope,repair.id);
    await backend.close();
    const cached=await reopened.repairs.frames(current.projectId,current.versionId,work,film,scope,repair.id);
    assert.deepEqual(cached,first);
    const counts=[];
    const expanded=await backend.repairs.frames(current.projectId,current.versionId,work,film,
      {...scope,illustration:[20,137]},'extended',undefined,n=>counts.push(n));
    assert.deepEqual(expanded.map(f=>f.digest),first.map(f=>f.digest));
    assert.ok(expanded[137].image);
    assert.deepEqual(counts,[1,2,3,240]);
    const all={...scope,probes:[...prefix,...Array.from({length:30},(_,i)=>240+i)]};
    // Cached probes need no browser. New probes report a missing renderer through the public error.
    await assert.rejects(reopened.repairs.frames(current.projectId,current.versionId,work,film,all,repair.id),
      err=>err.status===503 && /PIXELOOP_CHROMIUM/.test(err.message) &&
        !/ENOENT|missing-pixeloop-browser/.test(err.message) && !err.message.includes(root));
    const continuation=new NativeComposition({root});
    try{
      const completed=await continuation.repairs.frames(current.projectId,current.versionId,work,film,all,repair.id);
      assert.deepEqual(completed.slice(0,240),first);
      assert.equal(completed.at(-1).frame,269);
    }finally{await continuation.close();}
  }finally{await reopened.close();await backend.close();await rm(root,{recursive:true,force:true});}
});

test('新简报重新编排整片时保留旧返工记录，指定文案、锁定范围与未完成的画面不自动归档',async t=>{
  const {RepairLedger,revisedCut}=await import('../runtime/repair-ledger.mjs');
  const {hash}=await import('../runtime/domain.mjs');
  const {writeFile}=await import('node:fs/promises');
  const dir=await mkdtemp(join(tmpdir(),'pl-recut-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const requirements='初稿\n\n最新用户修订要求，覆盖与之冲突的早期要求。\n延长片尾';
  const head={projectId:'p',versionId:'v',requirements,illustrated:true,
    shotPlan:{id:'new',duration:29,review:{verdict:'proceed',briefHash:hash(requirements)},shots:[{id:'s'}],authored:['s']}};
  const active={id:'r',attempts:[],scope:{total:840,fps:30,probes:[],targets:[{criterion:'足够的停留'}]},
    original:{requirements:'初稿',shotPlan:{id:'old'}}};
  const ledger=new RepairLedger({state:async()=>head,project:()=>dir});
  await writeFile(ledger.file('p'),JSON.stringify({active,history:[]}));
  assert.ok((await ledger.status('p')).active.recut);
  for(const target of [{expectedText:'20:00'},{region:[0,0,.5,.5]},{lockOutsideAt:true},{factCorrection:{key:'price'}}]){
    assert.ok(!revisedCut({...active,scope:{...active.scope,targets:[target]}},head));
  }
  for(const change of [{duration:28},{review:undefined},{authored:[]},{id:'old'}]){
    assert.ok(!revisedCut(active,{...head,shotPlan:{...head.shotPlan,...change}}));
  }
  const review={recutId:'r',shotPlanId:'new',pictures:[{}],verdict:'ready_for_playback',evidenceRun:'run',reviewer:'editor',candidate:{versionId:'v',duration:29}};
  await ledger.supersedeRecut(head,{...review,issues:[{action:'revise'}]});
  assert.ok((await ledger.status('p')).active);
  await ledger.supersedeRecut(head,review);
  const stored=await ledger.read('p');
  assert.equal(stored.active,null);
  assert.equal(stored.history[0].status,'superseded');
  assert.equal(stored.history[0].replacement.run,'run');
});
