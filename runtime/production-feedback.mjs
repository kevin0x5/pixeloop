import {randomUUID} from 'node:crypto';

// Only live desktop turns can accept a note. Never wake an idle session, move a
// note to a different turn or use the host's editable draft as a send buffer.
export function productionFeedback(){
  const turns=new Map();
  function enter(agent,turn,signal,messages){
    const session=agent?.session?.id;
    if(!session||typeof agent.steer!=='function')return;
    let row=turns.get(session);
    if(!row||row.agent!==agent||row.turn!==turn){
      row={agent,turn,key:randomUUID(),pending:new Set(),requests:new Map()};
      turns.set(session,row);
    }
    row.signal=signal;
    for(const message of messages??[])row.pending.delete(message.id);
  }
  function leave(agent){
    if(agent?.session&&turns.get(agent.session.id)?.agent===agent)turns.delete(agent.session.id);
  }
  function current(session){
    const row=turns.get(session);
    return row?.agent.status==='running'&&!row.signal?.aborted?row:null;
  }
  function describe(session,project,activity){
    const row=current(session);
    if(!row||!activity)return;
    const id=activity.bound?project?.projectId:null;
    if(!id&&activity.stage!=='preparing'&&activity.stage!=='planning'&&activity.stage!=='drawing')return;
    return {key:row.key,projectId:id,versionId:id?project.versionId:null,pending:row.pending.size};
  }
  function deliver(input,live,project){
    const {session,key,requestId,projectId,versionId,text}=input??{};
    const row=current(session);
    if(!row||row.key!==key)return {error:'本轮制作已结束，意见还在，可以带到对话里修改。'};
    if(typeof requestId!=='string'||!/^[a-f0-9-]{36}$/.test(requestId)||typeof text!=='string'||!text.trim()||text.length>12000)
      return {error:'请填写修改意见，最多 12000 个字。'};
    if(row.requests.has(requestId))return row.requests.get(requestId);
    if(!live||live.key!==key||live.projectId!==projectId||live.versionId!==versionId)
      return {error:'画面已更新，请核对修改位置后再发送。'};
    // The plan can change independently of the rendered version. Accept
    // either the whole batch against the same shots or none of it.
    if(input.shotRefs!==undefined){
      const refs=input.shotRefs,shots=project?.production?.shots;
      const valid=projectId&&project?.projectId===projectId&&project.versionId===versionId&&
        Array.isArray(shots)&&Array.isArray(refs)&&refs.length>0&&refs.length<=shots.length&&
        refs.every((r,i)=>{
          if(!Number.isInteger(r?.number)||r.number<1||(i&&refs[i-1].number>=r.number))return false;
          const shot=shots[r.number-1];
          return shot&&r.id===shot.id&&r.title===shot.title&&r.from===shot.from&&r.to===shot.to&&
            r.action===(shot.action??'');
        });
      if(!valid)return {error:'分镜已更新，意见已保留。请核对后再发送。'};
    }
    const id=randomUUID();
    const message={id,role:'user',source:{kind:'user'},content:[{type:'text',text:text.trim()}]};
    row.pending.add(id);
    try{row.agent.steer(message);}
    catch{row.pending.delete(id);return {error:'未能送达，意见已保留。'};}
    const receipt={accepted:true,id};
    row.requests.set(requestId,receipt);
    return receipt;
  }
  function defer(agent){
    const row=current(agent?.session?.id);
    return !!row&&row.agent===agent&&row.pending.size>0;
  }
  return {enter,leave,describe,deliver,defer};
}
