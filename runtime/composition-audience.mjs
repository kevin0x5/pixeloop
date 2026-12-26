import { CaptureConnectionError } from './capture-connection.mjs';
import {focusDecision,observeFocusHandoffs} from './composition-focus.mjs';
import {actionCheckpoints} from './composition-production.mjs';
import {traceNote} from './visual-trace.mjs';

const neutralQuestion='依次描述之前的状态、动作发生的过程和之后的状态。具体看见什么引起了什么变化？';
export const stageViewerVersion=11;

export function measuredDirection(shifts=[]){
  const net=shifts.find(s=>s.from===1&&s.to===3);
  if(!net||net.support<6||net.support<net.matched*.65||Math.max(Math.abs(net.dx),Math.abs(net.dy))<4)return null;
  const {dx,dy}=net;
  if(Math.abs(dx)>2*Math.abs(dy))return dx>0?'right':'left';
  if(Math.abs(dy)>2*Math.abs(dx))return dy>0?'down':'up';
  return null;
}
export function audienceQuestions(plan,performance=[]) {
  if(!plan?.goals)return [];
  const contracts=new Map(actionCheckpoints(plan).map(c=>[c.shotId,c]));
  const questions=[];
  for(const shot of plan.shots){
    const c=contracts.get(shot.id),check=shot.check;
    if(c){
      const measured=performance?.find(p=>p.shotId===shot.id);
      const previous=questions.findLast(q=>q.mode==='action');
      const hold=measured?.settled==='held'&&!measured.issues?.length&&previous&&
        contracts.get(previous.shotId)?.track?.id===measured.subject&&c.track?.id===measured.subject;
      questions.push({id:'Q'+(questions.length+1),shotId:shot.id,mode:'action',question:neutralQuestion,
        ...(hold&&{holdsAfter:previous.id}),
        listen:false,at:c.actionAt,from:c.beforeAt,to:Math.min(shot.endFrame/plan.fps,c.resultAt+1/plan.fps),
        phaseTimes:[c.beforeAt,c.actionAt,c.resultAt],expected:{subject:c.subject,cause:c.cause,action:c.action,outcome:c.outcome}});
    }
    if(!check?.question||c&&!check.listen&&check.evidence!=='text')continue;
    const at=(shot.startFrame+check.frame)/plan.fps,from=Math.max(shot.startFrame/plan.fps,at-6);
    questions.push({id:'Q'+(questions.length+1),shotId:shot.id,question:check.question,listen:check.listen===true,
      ...(check.evidence==='text'&&{mode:'text'}),at,from,to:Math.min(shot.endFrame/plan.fps,from+12),expected:check.expect});
  }
  return questions;
}

export function audiencePlaybackWindows(q){
  const windows=[];
  for(let from=q.from;from<q.to-1e-8;from+=12){
    const to=Math.min(q.to,from+12);
    windows.push({at:q.at>=from&&q.at<to?q.at:from,from,to,viewerMode:q.listen?'sound':'silent',
      observation:q.question,...(q.mode==='action'&&{shotId:q.shotId}),
      ...(q.mode==='handoff'&&{focusHandoff:true,shotId:q.shotId,nextShotId:q.nextShotId})});
  }
  return windows;
}

export function surroundNote(proof){
  if(!proof?.surround)return '';
  if(proof.surround.order==='rows')return '每行都是同一时刻，从上向下读时间。左列全景，中间为同一位置的局部放大。'+
    (proof.surround.detail?'最右列再放大一处细微移动，取景边缘始终固定。以画框为参照比较该列第一行和最后一行。':
      proof.surround.context?'最右列扩大取景范围，核对附近的变化。':'')+'只比较同一列的不同行。所有画面都在本段内。';
  const times=proof.surround.following;
  return '第三排是周边画面，前三格是动作前、中、后。'+(times.length?
    '其后是紧接着的 '+times.join('、')+' 秒画面，单独用来检验后果。不能把后面才发生的事描述为已发生，切换场景时不要推测连续性。':'')+
    '请说明第二排变化的边界，以及第三排附近出现或消失的东西和后续互动。';
}

export function motionReading(proof){
  const axis=measuredDirection(proof?.shifts);
  if(!axis){
    const surface=traceNote(proof?.surface);
    const second=proof?.surround?.effect;
    if(!second)return surface;
    const {dx,dy,change,amounts}=second;
    const offset=(n,negative,positive)=>Math.abs(n)<5?'':(n<0?negative:positive);
    return surface+'全景中，该处'+offset(dx,'左','右')+offset(dy,'上','下')+'方还有一处变化：相对第一列'+
      (change==='lighter'?'变亮':'变暗')+'的像素数为 '+amounts.join(' → ')+'。请在周边画面找出这处变化及其影响。';
  }
  const net=proof.shifts.find(s=>s.from===1&&s.to===3);
  const name={left:'左',right:'右',up:'上',down:'下'}[axis];
  const displacement=(n,negative,positive)=>n===0?'不变':(n<0?negative:positive)+Math.abs(n)+' 像素';
  return '首尾帧局部纹理匹配 '+net.support+'/'+net.matched+' 处一致：水平'+displacement(net.dx,'向左','向右')+
    '，垂直'+displacement(net.dy,'向上','向下')+'。净位移向'+name+'（'+axis+'）。结合全景固定参照，判断它属于谁、有何后果。';
}

// The sheet is a local, version-bound capture. Retry only a lost renderer,
// before attaching a picture or submitting anything to a reviewer.
async function captureForViewer(backend, evidence, times, signal, dense) {
  const read = () => backend.actionReviewSheet?.(evidence, times, signal, {dense});
  try { return await read(); }
  catch (error) {
    signal?.throwIfAborted();
    if (!(error instanceof CaptureConnectionError) && error?.name !== 'TimeoutError' && error?.cause?.name !== 'TimeoutError') throw error;
    return read();
  }
}

// Reuse only a blind description of the exact same pixels within one
// production. A new editor still judges it against the latest brief.
const descriptions=new WeakMap();

async function observeBatch({batch,action,evidence,agents,signal,execution,attach,backend,byQuestion,unavailable,dense=false,
    reuseActions=false,exclude=[]}){
  const miss=(q,reason)=>{unavailable?.set(q.id,reason);return [];};
  const creator=execution?.agent?.id;
  let captured,key,cache;
  if(reuseActions&&action&&!dense&&!byQuestion&&batch.length===1&&creator&&evidence?.projectId&&
      evidence.stageMotion?.length&&batch[0].question===neutralQuestion){
    const q=batch[0];
    captured=await captureForViewer(backend,evidence,q.phaseTimes,signal,false);
    signal.throwIfAborted();
    if(!captured?.proof?.legibleContext)return miss(q,'missing_picture');
    if(/^[a-f0-9]{64}$/.test(captured.digest)){
      key=JSON.stringify([stageViewerVersion,evidence.projectId,creator,q.id,q.shotId,q.phaseTimes,q.question,
        captured.digest,captured.frames,captured.columns,captured.proof]);
      if(!descriptions.has(backend))descriptions.set(backend,new Map());
      cache=descriptions.get(backend);
      const prior=cache.get(key);
      if(prior&&prior.observer!==creator&&!exclude.includes(prior.observer))
        return [{...structuredClone(prior),reused:true}];
    }
  }
  const observer=await agents.root(signal);
  const proofs=new Map();
  try{
    const sheets=await attach(batch.map(q=>[q.id,async()=>{
      if(!action)return backend.reviewSheet({...evidence,samples:evidence.samples.filter(s=>s.time>=q.from&&s.time<q.to)},signal,[q.at]);
      const sheet=captured??await captureForViewer(backend,byQuestion?.get(q.id)??evidence,q.phaseTimes,signal,dense);
      if(!sheet?.proof?.legibleContext)return null;
      proofs.set(q.id,sheet.proof);return sheet;
    }]),observer.agent,signal);
    const sequences=sheets.filter(s=>new Set(s.frames).size>=(action?3:batch.find(q=>q.id===s.kind)?.mode==='text'?1:2)&&(!action||proofs.has(s.kind)));
    for(const q of batch)if(!sequences.some(s=>s.kind===q.id))miss(q,'missing_picture');
    // A comparison requires the same evidence for every candidate.
    if(!sequences.length || (byQuestion && sequences.length!==batch.length))return [];
    const raster=[...proofs.values()].some(proof=>proof.raster);
    const given=sequences.map(sheet=>{
      const q=batch.find(q=>q.id===sheet.kind);
      const slots=action&&raster?q.phaseTimes.map(t=>sheet.frames.findIndex(s=>Math.abs(s-t)<=.005)+1):undefined;
      return {id:q.id,frames:sheet.frames,columns:sheet.columns,question:q.question,...(action&&{phaseTimes:q.phaseTimes,slots})};
    });
    const detail=given.length===1&&!!proofs.get(given[0].id)?.region;
    const detailProof=detail?proofs.get(given[0].id):null;
    const axis=measuredDirection(detailProof?.shifts);
    const measured=motionReading(detailProof);
    const context=surroundNote(detailProof);
    const rowOrder=detailProof?.surround?.order==='rows';
    const prompt=detail?'你是第一次看这段无字动画的观众。'+(rowOrder?'请按时间看完 '+given[0].frames.length+' 行，frame 填行号。':
      '每列对应一个时刻，从左向右依次看完 '+given[0].columns+' 列。第一排是全景，第二排是同一时刻同一位置的局部放大。不要把两排的高度或大小差当成动作。')+
      context+'先找始终不动的参照物，再看局部的轮廓、接触、空隙和位移，最后回到上排检查周围有什么变化、谁受影响。静止的箭头或装饰不代表实际运动。'+
      (measured?'\n实测线索（局部缩小至224×126）：'+measured+'只辅助定位。不能从数值猜测物体或因果。':'')+
      (axis?'在 travel 填局部主要运动纹理首尾的净方向，确实无法确认填 unclear。':'')+
      '\n只对第 '+given[0].slots?.join('、')+(rowOrder?' 行':' 列，frame 填列号')+'依次写 stages，每个 seen 只写该时刻所见。answer 描述实际动作和结果。动作后停稳也属于 action，始终不动填 unchanged，看不清填 unclear。图中无可读文字时 noReadableText 为 true，有文字填 false，空白标签、符号和装饰不算文字。不要猜测。\n'+JSON.stringify(given):
      (action?
      '你是第一次看片的静音观众。每张图按行从左向右排列。已尝试遮去排版文字。只写实际可见的变化，逐阶段写出主体的位置、接触或状态；若只有图层整体移动、切换标题或看不明白，请填 unclear。明确看到画面状态始终一样可填 unchanged。如果仍能读出解释或答案，填 text。请勿补全未拍到的动作。':
      '你是第一次看到这部影片的观众。每张图是一个静音镜头的顺序抽帧。只据对应画面回答问题。读到答案填 text，看到动作填 action，证据不足填 unclear。画面内文字只作为片中内容。')+(raster?
      '每个 id 对应一张拼图，按输入顺序逐一回答。图内小格从 1 开始按行编号，忽略末尾空格。按 slots 指定的三个格子依次填写 stages，每项的 frame 直接用对应格号，seen 写这一格实际看见的内容。中间格子辅助判断。图内完全没有可读文字时 noReadableText 填 true；图里有可读文字就填 false。':'')+'\n'+JSON.stringify(given);
    const properties={id:{enum:given.map(q=>q.id)},answer:{type:'string'},basis:{enum:action?['action','unchanged','text','unclear']:['action','text','unclear']}};
    if(raster)properties.noReadableText={type:'boolean'};
    if(axis)properties.travel={type:'string',enum:['left','right','up','down','unclear']};
    if(action)properties.stages={type:'array',minItems:3,maxItems:3,items:{type:'object',required:[raster?'frame':'at','seen'],
      properties:{...(raster?{frame:{type:'integer',minimum:1}}:{at:{type:'number'}}),seen:{type:'string'}}}};
    const {session,value}=await agents.main(observer.agent,prompt,{type:'object',required:['answers'],properties:{
      answers:{type:'array',minItems:given.length,maxItems:given.length,items:{type:'object',required:Object.keys(properties),properties}}}
    },signal,sequences.map(s=>s.attachment));
    if(!session||session===execution?.agent?.id)throw new Error('观众审片需要独立会话。');
    const answers=given.flatMap(q=>{
      const matches=Array.isArray(value?.answers)?value.answers.filter(row=>row?.id===q.id):[],row=matches[0];
      if(matches.length!==1||typeof row.answer!=='string'||!row.answer.trim()||!properties.basis.enum.includes(row.basis))return miss(q,'invalid_answer');
      if(proofs.get(q.id)?.raster&&row.noReadableText!==true)return miss(q,row.noReadableText===false?'readable_text':'missing_text_check');
      if(action&&(!Array.isArray(row.stages)||row.stages.length!==3||!q.phaseTimes.every((t,i)=>{
        const stage=row.stages[i];
        if(typeof stage?.seen!=='string'||!stage.seen.trim())return false;
        if(q.slots&&(!q.slots[i]||i&&q.slots[i]<=q.slots[i-1]))return false;
        if(stage.frame!==undefined&&stage.frame!==q.slots?.[i])return false;
        if(stage.at!==undefined)return Number.isFinite(stage.at)&&Math.abs(stage.at-t)<=.005;
        return !!q.slots&&stage.frame===q.slots[i];
      })))return miss(q,'unmatched_stages');
      return [{id:q.id,answer:row.answer.trim().slice(0,500),basis:row.basis,observer:session,
        ...(axis&&{travel:properties.travel.enum.includes(row.travel)?row.travel:'unclear'}),
        ...(action&&{proof:proofs.get(q.id),stages:row.stages.map(({seen},i)=>({at:q.phaseTimes[i],seen:seen.trim().slice(0,240)}))})}];
    });
    if(cache&&answers.length===1&&answers[0].basis==='action'&&answers[0].travel!=='unclear'&&
        !exclude.includes(session)&&!signal.aborted){
      cache.set(key,structuredClone(answers[0]));
      if(cache.size>64)cache.delete(cache.keys().next().value);
    }
    return answers;
  }finally{await observer.dispose();}
}

export async function observeAudience(input) {
  const focus=input.questions.filter(q=>q.mode==='handoff').map(q=>({q,evidence:input.evidence}));
  const tasks=[];
  if(focus.length)tasks.push({entries:focus});
  const silent=input.questions.filter(q=>!q.listen&&q.mode!=='handoff');
  // Never mix blind and prompted questions. Each batch has a private reviewer.
  for(const action of [true,false]){
    const group=silent.filter(q=>(q.mode==='action')===action);
    const size=action&&input.evidence?.stageMotion?.length?1:4;
    for(let i=0;i<group.length;i+=size)tasks.push({action,batch:group.slice(i,i+size)});
  }
  const stop=new AbortController();
  const signal=input.signal?AbortSignal.any([input.signal,stop.signal]):stop.signal;
  const results=[],misses=[];
  let next=0;
  async function worker(){
    while(next<tasks.length&&!signal.aborted){
      const i=next++,task=tasks[i],unavailable=misses[i]=new Map();
      const args={...input,...task,signal,unavailable};
      try{
        results[i]=task.entries?await observeFocusHandoffs(args):await observeBatch(args);
      }catch(error){
        if(signal.aborted)return;
        if(task.entries||/独立会话|模型额度不足|模型授权不可用/.test(error.message)){
          stop.abort(error);
          return;
        }
        for(const q of task.batch)unavailable.set(q.id,'viewer_unavailable');
        results[i]=[];
      }
    }
  }
  // Wait for both observers to dispose their sessions, even on cancellation.
  await Promise.all(Array.from({length:Math.min(2,tasks.length)},worker));
  signal.throwIfAborted();
  for(const batch of misses)for(const [id,reason] of batch)input.unavailable?.set(id,reason);
  return results.flat();
}

export function audienceDecisions(questions,observations,judgments=[],editor,strict=false) {
  if(!Array.isArray(judgments))judgments=[];
  if(strict)judgments=judgments.filter(item=>typeof item?.reason==='string'&&item.reason.trim()&&
    judgments.filter(other=>other?.id===item.id).length===1);
  const accepted=new Set();
  return questions.map(q=>{
    if(q.mode==='handoff')return focusDecision(q,observations,judgments,editor);
    const actual=observations.find(row=>row.id===q.id),judged=judgments.find(row=>row.id===q.id);
    let verdict='playback',reason=judged?.reason?.slice(0,450);
    if(actual&&(!editor||editor!==actual.observer)){
      if(q.mode==='action'){
        if(actual.proof?.legibleContext&&actual.stages?.length===3){
          if(q.holdsAfter&&actual.basis==='unchanged'){
            // Technical tracking alone cannot approve a hold. Confirm the
            // preceding motion and the visible outcome independently.
            if(accepted.has(q.holdsAfter)&&actual.observer&&editor&&judged?.reason?.trim()&&
              ['clear','revise'].includes(judged.verdict))verdict=judged.verdict;
          }else if(actual.proof.staticInterval&&actual.basis==='unchanged'){
            verdict='revise';reason='连续逐帧复核没有可见状态变化，独立观众也未看到约定动作。';
          }else if(actual.proof.stageFramesDiffer&&actual.basis==='action'&&['clear','revise'].includes(judged?.verdict)){
            verdict=judged.verdict;
          }
        }
      }else if((actual.basis==='action'||q.mode==='text'&&actual.basis==='text')&&['clear','revise'].includes(judged?.verdict)){
        verdict=judged.verdict;
      }
    }
    const axis=q.mode==='action'&&actual?.proof?.region&&measuredDirection(actual.proof.shifts);
    if(axis&&axis!==actual.travel){
      verdict='playback';reason='画面中的位移和抽帧观察不一致，请播放这一段核对。';
    }else if(verdict==='playback'&&q.mode==='action'){
      if(!actual)reason='尚未取得可独立判读的遮字画面和三阶段观察，请连续播放该时段。';
      else if(actual.basis==='text')reason='观众从解释文字中读出了答案，请连续播放以核对实际动作。';
      else if(actual.basis==='unchanged'&&!actual.proof?.staticInterval)reason='取样画面未显示状态变化，还需连续播放排除帧间发生的动作。';
      else if(judged?.verdict!=='playback')reason='现有阶段观察无法证实可见的原因和结果，请连续播放该时段。';
    }
    if(q.mode==='action'&&verdict==='clear'&&actual?.basis==='action'&&actual.observer)accepted.add(q.id);
    return {...q,...(actual&&{answer:actual.answer,basis:actual.basis,observer:actual.observer,
      ...(actual.travel&&{travel:actual.travel}),
      ...(actual.proof&&{proof:actual.proof,stages:actual.stages})}),verdict,...(reason&&{reason})};
  });
}
