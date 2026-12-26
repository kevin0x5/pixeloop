import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {audienceDecisions,audiencePlaybackWindows,audienceQuestions,observeAudience} from '../runtime/composition-audience.mjs';
import {normalizeShotPlan} from '../runtime/composition-production.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {NativeComposition} from '../runtime/native-composition.mjs';

const goals=[{id:'trigger',intent:'看到接触如何触发结果'}];
const shot=id=>({id,title:'滑块点亮灯',frames:24,goalIds:['trigger'],action:'红色滑块抵达蓝色按钮',outcome:'黄色指示灯亮起',
  handoff:'灯保持亮起',check:{frame:18,expect:'灯被触发'},
  actionContract:{subject:'红色滑块',cause:'接触蓝色按钮',beforeFrame:2,actionFrame:10,resultFrame:18}});
const makePlan=shots=>normalizeShotPlan({duration:shots.length*2,fps:12,goals,shots});

test('所有合同独立盲看且不与读字题共享会话；缺图、缺阶段和读到答案都等待播放',async()=>{
  const shots=Array.from({length:5},(_,i)=>shot('shot'+i));
  shots[0].check={...shots[0].check,question:'可读的密码是什么？',evidence:'text'};
  const qs=audienceQuestions(makePlan(shots));
  assert.equal(qs.length,6);
  let sessions=0;
  const result=await observeAudience({questions:qs,evidence:{samples:[{time:0}]},execution:{agent:{id:'maker'}},
    agents:{root:async()=>({agent:{id:'viewer'+(++sessions)},dispose:async()=>{}}),main:async(agent,prompt)=>{
      const packet=JSON.parse(prompt.split('\n').at(-1));
      const answers=packet.map((q,i)=>{
        if(!q.phaseTimes)return {id:q.id,answer:'读到密码',basis:'text'};
        assert.doesNotMatch(prompt,/蓝色|黄色|滑块|按钮|密码/);
        return {id:q.id,basis:i===1?'text':'action',answer:'几何物体从左向右',stages:q.phaseTimes.map(at=>({at,seen:'红色方块位置变化'}))
          .slice(0,i===2?2:3)};
      });
      return {session:agent.id,value:{answers}};
    }},
    backend:{reviewSheet:async()=>({frames:[0]}),actionReviewSheet:async(_,times)=>times[0]>8?null:
      {frames:times,proof:{legibleContext:true,stageFramesDiffer:true}}},
    attach:async entries=>{
      const sheets=[];
      for(const [kind,load] of entries){const sheet=await load();if(sheet)sheets.push({...sheet,kind,columns:3,attachment:{}});}
      return sheets;
    }});
  assert.equal(sessions,3);
  const judged=qs.map(q=>({id:q.id,verdict:'clear'}));
  const review=audienceDecisions(qs,result,judged,'editor');
  assert.deepEqual(review.map(row=>row.verdict),['clear','clear','playback','playback','clear','playback']);
  assert.notEqual(review[0].observer,review[1].observer);
  assert.equal(audienceDecisions(qs,result,judged,review[0].observer)[0].verdict,'playback');
  const windows=audiencePlaybackWindows({...qs[0],at:14,from:1,to:26});
  assert.deepEqual(windows.map(({from,to})=>[from,to]),[[1,13],[13,25],[25,26]]);
  const [q]=qs;
  const observed={id:q.id,basis:'unchanged',observer:'viewer',stages:q.phaseTimes.map(at=>({at,seen:'静止'})),
    proof:{legibleContext:true,staticInterval:false,stageFramesDiffer:false}};
  assert.equal(audienceDecisions([q],[observed],judged,'editor')[0].verdict,'playback');
});

const source=kind=>`<!doctype html><html><head><style>
  *{box-sizing:border-box}body{margin:0;background:#17202a;color:white}
  h1{position:absolute;top:10px;left:8px;margin:0;width:290px;height:38px;color:#00ff00;font:700 22px sans-serif}
  svg{position:absolute;top:65px;left:0;width:320px;height:90px}canvas{position:absolute;bottom:0;width:20px;height:20px}
  </style></head><body><h1></h1><svg viewBox="0 0 320 90"><rect id="slider" x="10" y="30" width="40" height="30" fill="#fc0000"/>
  <rect x="182" y="28" width="12" height="36" fill="#147aff"/><circle id="lamp" cx="245" cy="45" r="14" fill="#777"/>
  <text x="8" y="85" fill="#00ff00" style="opacity:1!important">CONTACT = LIGHT</text></svg>${kind==='opaque'?'<canvas></canvas>':''}
  <script>window.pixeloopFrame=t=>{document.querySelector('h1').textContent=t<.8?'APPROACH':t<1.2?'CONTACT':'LIGHT ON';
  document.querySelector('#slider').setAttribute('x',${kind==='correct'?'10+Math.min(1,t/.84)*132':'10'});
  document.querySelector('#lamp').setAttribute('fill',${kind==='correct'?"t>1.05?'#ffcc10':'#666'":"'#666'"});}</script></body></html>`;

function pixels(sheet,ffmpeg){
  const rows=Math.ceil(sheet.frames.length/sheet.columns),width=sheet.columns*306-6,height=rows*174-6;
  const rgb=execFileSync(ffmpeg,['-v','error','-i',sheet.imagePath,'-f','rawvideo','-pix_fmt','rgb24','-frames:v','1','pipe:1'],
    {maxBuffer:12e6});
  assert.equal(rgb.length,width*height*3);
  return sheet.frames.map((_,index)=>{
    let green=0,red=0,redSum=0,yellow=0;
    for(let y=0;y<168;y++)for(let x=0;x<300;x++){
      const start=((Math.floor(index/sheet.columns)*174+y)*width+index%sheet.columns*306+x)*3;
      const [r,g,b]=rgb.subarray(start,start+3);
      if(g>150&&r<90&&b<90)green++;
      if(r>160&&g<80&&b<80){red++;redSum+=x;}
      if(r>160&&g>130&&b<80)yellow++;
    }
    return {green,redX:Math.round(redSum/red),yellow};
  });
}

test('真实整片工具：相同标题下用遮字画面区分接触开灯、静止假修和不可证画面', {
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',timeout:150000,
},async(t)=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-audience-'));
  const ffmpeg=process.env.PIXELOOP_FFMPEG||'ffmpeg';
  const backend=new NativeComposition({root,ffmpeg,ffprobe:'ffprobe'});
  const tools=new Map(),observed=[];
  let sessions=0;
  registerCompositionTools({root,backend,install:(name,desc,schema,apply)=>tools.set(name,apply),
    attachEvidence:async path=>({evidenceImage:path}),canAttachEvidence:async()=>true,
    agents:{root:async()=>({agent:{id:'review-'+(++sessions)},dispose:async()=>{}}),main:async(agent,prompt,_schema,_signal,images)=>{
      if(prompt.includes('独立分镜审查员'))return {session:agent.id,value:{reason:'分镜满足简报',issues:[]}};
      if(prompt.includes('第一次看片的静音观众')){
        const [q]=JSON.parse(prompt.split('\n').at(-1));
        assert.doesNotMatch(prompt,/灯|滑块|CONTACT|蓝色|触发/);
        const tiles=pixels({...q,imagePath:images[0]},ffmpeg);
        const phases=q.phaseTimes.map(at=>tiles[q.frames.indexOf(at)]);
        assert.ok(tiles.every(tile=>tile.green===0));
        const moved=phases.at(-1).redX-phases[0].redX>90&&phases.at(-1).yellow>150;
        observed.push({phases,moved});
        return {session:agent.id,value:{answers:[{id:q.id,basis:moved?'action':'unchanged',
          answer:moved?'红块向右碰到蓝块，右侧圆灯亮黄':'红块和圆灯在几个时点保持静止',
          stages:q.phaseTimes.map((at,i)=>({at,seen:`红块横坐标 ${phases[i].redX}，黄色像素 ${phases[i].yellow}`}))}]}};
      }
      const payload=JSON.parse(prompt.split('\n').at(-1));
      const candidate=payload.pictures[0];
      assert.ok(pixels({...candidate,imagePath:images[0]},ffmpeg).some(tile=>tile.green>10),'原片仍有解释文字');
      return {session:agent.id,value:{reason:'独立编辑建议放行',issues:[],audience:[{id:'Q1',verdict:'clear',reason:'已对照'}]}};
    }}});
  const call=(name,state)=>tools.get('pixeloop_'+name)(state);
  try{
    const first=await backend.create({title:'开灯',brief:'用物体的接触演示开灯'});
    const contract=shot('switch');
    await backend.planShots({...first,duration:2,fps:12,goals,shots:[contract]});
    assert.equal((await call('verify_shot_plan',first)).verdict,'proceed');
    let state=first;
    for(const kind of ['correct','static','opaque']){
      state=await backend.save({...state,summary:kind,files:[{path:'composition.json',content:JSON.stringify({
        width:320,height:180,duration:2,fps:12,audio:[]})},{path:'index.html',content:source(kind)}]});
      const result=await call('quality_review',state);
      const [decision]=result.audience;
      assert.equal(result.verdict,{correct:'ready_for_playback',static:'revise',opaque:'needs_playback'}[kind]);
      if(kind==='correct')assert.equal(decision.proof.stageFramesDiffer,true);
      if(kind==='static'){
        assert.equal(decision.proof.continuousFrames,17);assert.equal(decision.proof.staticInterval,true);
        assert.equal(result.issues[0].shotId,contract.id);assert.equal(result.issues[0].from,2/12);
        assert.match(result.issues[0].revision,/接触蓝色按钮/);
      }
      if(kind==='opaque'){assert.equal(decision.observer,undefined);assert.equal(result.windows[0].shotId,contract.id);}
      t.diagnostic(JSON.stringify({kind,verdict:result.verdict,viewer:decision.basis,proof:decision.proof,
        ...(kind!=='opaque'&&{observed:observed.at(-1).phases})}));
    }
    assert.equal(observed.length,2);
  } finally{await backend.close();await rm(root,{recursive:true,force:true});}
});
