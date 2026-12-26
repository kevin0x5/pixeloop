import { shotHandoffs } from './composition-production.mjs';
import { readingFrames } from './composition-captions.mjs';

// All authored times are local to the shot. Only the edit list and musical
// landmarks leave this module in absolute frames. Never move a locked cut.
export function pictureDirection(plan){
  const {fps,shots,duration}=plan??{};
  if(!Number.isInteger(fps)||fps<1||!Array.isArray(shots)||!shots.length||
     shots.some((s,i)=>!s?.id||s.startFrame!==(i?shots[i-1].endFrame:0)||
       !Number.isInteger(s.endFrame)||s.endFrame<=s.startFrame)||
     Math.round(duration*fps)!==shots.at(-1).endFrame)return;
  const beats=shots.map(s=>{
    const {startFrame:start,endFrame:end,actionContract:c,check}=s;
    const local=n=>Number.isInteger(n)&&n>=0&&n<end-start?start+n:undefined;
    const contact=local(c?.contactFrame);
    const result=local(c?.resultFrame)??local(check?.frame)??end-1;
    const hit=contact??local(c?.actionFrame)??result;
    const reading=readingFrames(check?.readText,fps);
    const readAt=local(check?.frame)??result;
    const through=local(check?.throughFrame)??end-1;
    const deficit=Math.max(0,reading-(through-readAt+1));
    const subject=c?.track?.id;
    const weight=(contact!=null?4:c?2:0)+(subject?1:0)+(s.focusHandoff?1:0)
      +Math.min(1,(end-result)/fps)-(reading?1:0);
    return {start,end,hit,result,subject,weight,contact,reading,readAt,deficit,before:local(c?.beforeFrame)};
  });
  const hero=beats.reduce((a,b)=>a.weight>=b.weight?a:b);
  const cues=[],scenes=[],frames=new Set();
  const push=(frame,semantic,sceneId,extra)=>cues.push({sceneId,frame,at:frame/fps,semantic,...extra});
  const edit=beats.map((b,i)=>{
    const s=shots[i],last=i===shots.length-1;
    const carry=!!b.subject&&!s.actionContract?.track?.exitEdge&&beats[i+1]?.subject===b.subject;
    const scale=s.staging?.scale??plan.pictures?.find(p=>p.shotId===s.id)?.scale??
      (b===hero&&b.contact!=null?'detail':!i||last?'wide':'medium');
    const role=b===hero?'peak':!i?'hook':last?'resolve':b.reading?'hold':'build';
    scenes.push({id:s.id,startFrame:b.start,frames:b.end-b.start,
      layout:b.reading?'quote':b===hero?'proof':!i?'hook':last?'cta':'illustration',
      ...(b.contact!=null&&{pictureTexture:'physical'}),transition:carry?'match':'cut'});
    if(b.reading)push(b.readAt,'reading',s.id,{holdTo:Math.min(b.end,b.readAt+b.reading)/fps});
    if(b.contact!=null)push(b.contact,'contact',s.id,b===hero&&!b.reading?{featured:true}:undefined);
    if(!b.reading&&b.contact==null&&(b===hero||!i))push(b.hit,b===hero?'hero':'reveal',s.id);
    if(last&&!b.reading&&(b.result>b.hit||b!==hero&&i>0&&b.contact==null))push(b.result,'resolve',s.id);
    return {id:s.id,role,scale,at:b.hit,...(!last&&{join:carry?'carry':s.focusHandoff?'match':'cut'}),
      ...(b.reading&&{readAt:b.readAt,...(b.deficit&&{needEarlierFrames:b.deficit})})};
  });
  const tight=beats.filter(b=>b.deficit).sort((a,b)=>b.deficit-a.deficit)[0];
  // Give the riskiest handover consecutive samples. A sparse overview can
  // miss both the final outgoing pose and a one-frame interruption.
  const joins=shotHandoffs(plan);
  const heroId=shots[beats.indexOf(hero)].id;
  const priority=j=>(j.focus?8:0)+(j.subject?4:0)+(j.shotId===heroId?2:0)
    +1/(1+j.toFrame-j.fromFrame);
  const handover=joins.reduce((best,j)=>!best||priority(j)>priority(best)?j:best,null);
  const cut=handover?.cutFrame;
  const anchor=[0,hero.hit-1,hero.hit,hero.hit+1,hero.result,hero.end-1,hero.end,cut-1,cut,tight?.readAt,
    beats.at(-1).end-1,hero.before,beats[0].hit,beats.at(-1).result];
  if(handover){
    const {fromFrame,toFrame,shotId}=handover;
    const join=edit.find(item=>item.id===shotId);
    if(join.join!=='cut'){
      join.bridge=[fromFrame,toFrame];
      if(toFrame===fromFrame)join.join='cut';
      else anchor.splice(11,0,Math.max(fromFrame,cut-2),Math.min(toFrame,cut+1),toFrame);
    }
  }
  for(const f of anchor){
    if(Number.isInteger(f)&&f>=0&&f<shots.at(-1).endFrame)frames.add(f);
    if(frames.size===12)break;
  }
  const times=[...frames].sort((a,b)=>a-b).map(frame=>frame/fps);
  return {edit,times,scenes,cues:cues.sort((a,b)=>a.frame-b.frame)};
}

// A small tempo trim may align several landings without time-stretching
// speech or modifying the edit. A single coincidence is not enough.
export function fitTempo(base,cues){
  const points=[...new Set(cues.filter(c=>c.semantic!=='reading'&&c.at>.25).map(c=>c.at))];
  if(points.length<2)return;
  const cost=bpm=>points.reduce((n,t)=>{
    const beat=t*bpm/60;
    return n+Math.abs(beat-Math.round(beat));
  },0)/points.length+.012*Math.abs(bpm-base);
  let best=base;
  for(let n=Math.ceil(base*.95);n<=base*1.05;n++){
    if(n>=55&&n<=180&&cost(n)<cost(best))best=n;
  }
  if(cost(best)+.035<cost(base))return best;
}
