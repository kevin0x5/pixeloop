import {readQuantities} from './spoken-delivery.mjs';

// One visible fact per step. 'after' refers to earlier shots by ordinal, so
// re-opening a version / changing frame rate does not bake in stale seconds.
export function lessonFields(mute){
  return {type:'object',additionalProperties:false,properties:{
    visible:{type:'string',maxLength:120},
    moment:{type:'number',minimum:0,maximum:1},
    after:{type:'array',maxItems:4,items:{type:'integer',minimum:1}},
    ...(!mute&&{spoken:{type:'string',maxLength:160}})
  },required:['visible','moment']};
}

export function normalizeLesson(input,index,mute=false){
  const clean=(s,max)=>typeof s==='string'&&s.length<=max?s.trim().replace(/\s+/gu,' '):'';
  const visible=clean(input?.visible,120);
  if(!visible||!Number.isFinite(input.moment)||input.moment<0||input.moment>1)return;
  const after=Array.isArray(input.after)?[...new Set(input.after.filter(x=>Number.isInteger(x)&&x>0&&x<=index))].slice(0,4):[];
  const spoken=!mute&&clean(input.spoken,160);
  return {visible,moment:input.moment,...(after.length&&{after}),...(spoken&&{spoken})};
}

export function lessonFrame(shot){
  return shot.startFrame+Math.round((shot.endFrame-shot.startFrame-1)*shot.lesson.moment);
}

export function lessonTimeline(plan,fps,total,mute){
  if(!plan?.shots?.length||plan.fps!==fps||Math.round(plan.duration*fps)!==total)return {};
  const proof=[],voiceCues=[];
  let whole=true;
  for(const [i,shot] of plan.shots.entries()){
    const {startFrame:start,endFrame:end}=shot;
    const lesson=normalizeLesson(shot.lesson,i,mute);
    if(!lesson)continue;
    const {spoken,visible,after}=lesson;
    const frame=lessonFrame(shot);
    proof.push({shot:i+1,frame,visible,...(after&&{after})});
    if(spoken){
      // Leave room for the person's breath at the edit. A shot can be
      // intentionally silent, but don't propose a truncated spoken script.
      const span=(end-start)/fps;
      const a=start/fps+Math.min(i ? .10 : .04,span*.08);
      const b=Math.min(end/fps,plan.duration)-Math.min(.14,span*.12);
      if(b-a<.21)whole=false;
      else voiceCues.push({start:+a.toFixed(3),end:+b.toFixed(3),text:spoken});
    }
  }
  return {...(proof.length&&{proof}),...(whole&&voiceCues.length&&voiceCues.length<=60&&plan.duration<=180&&{voiceCues})};
}

// The first and last fact matter even when the author has not provided
// dependencies. Sample both sides of a join within the available cut.
export function proofFrames(guide,shots=[]){
  const rows=guide.proof;
  if(!rows?.length)return [];
  const last=rows.at(-1),frames=new Map(rows.map(r=>[r.shot,r.frame]));
  const chosen=new Set([rows[0].frame,last.frame]);
  const links=rows.filter(row=>row.after?.length);
  const join=links.reduce((best,row)=>!best||row.after.length>best.after.length?row:best,null);
  const key=[...new Set([join,links.at(-1),last])].filter(Boolean);
  for(const {shot,frame,after} of key){
    const cut=shots[shot-1];
    if(after?.length)chosen.add(Math.max(cut?.startFrame??0,frame-Math.round(guide.fps*.4)));
    chosen.add(frame);
    if(cut&&frame+Math.ceil(guide.fps*.35)<cut.endFrame)
      chosen.add(Math.min(cut.endFrame-1,frame+Math.round(guide.fps*.65)));
  }
  for(const {after} of key)for(const n of after??[]){
    const frame=frames.get(n)??shots[n-1]?.endFrame-1;
    if(Number.isInteger(frame))chosen.add(frame);
  }
  // Reserve a bounded set for long unlinked explanations, spanning the
  // middle as well as the opening. Existing timeline probes are deduplicated.
  const count=Math.min(rows.length,6);
  for(let i=1;i<count-1;i++)chosen.add(rows[Math.round(i*(rows.length-1)/(count-1))].frame);
  return [...chosen].slice(0,12);
}

// Before a local read exists, only move a shared cut between two free
// spoken shots. Never slide an absolute cue, a reading hold or silent beat.
// This is a lower bound for a first draft, not an estimate of the final mix.
export function speechCuts(counts,shots,guide){
  if(!guide?.try||guide.fixedTiming||guide.mute||guide.preserveSpeech||guide.checkPlacement)return counts;
  const limits=shots.map((shot,index)=>{
    if(shot.performance||shot.readText)return;
    const line=normalizeLesson(shot.lesson,index)?.spoken;
    if(!line)return;
    const expanded=readQuantities(line);
    const chars=expanded.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length??0;
    const words=expanded.match(/[a-zA-Z]+|\d+/gu)?.length??0;
    const rests=expanded.slice(0,-1).match(/[,，。？！；!?;]+/gu)?.length??0;
    return Math.ceil((.22+chars/5.6+words/3.3+rests*.18)*guide.fps);
  });
  const cuts=counts.slice();
  const cap=counts.map(n=>Math.floor(n*.35));
  for(const [i,target] of limits.entries()){
    if(!target||cuts[i]>=target)continue;
    // Borrow from the nearest free neighbour first. A short middle
    // sentence can pass slack along without losing any of its own time.
    const open=new Set([1,-1]);
    for(let distance=1;cuts[i]<target&&open.size;distance++){
      for(const direction of open){
        const j=i+direction*distance;
        if(!limits[j]){open.delete(direction);continue;}
        const donor=cuts[j]-limits[j]-Math.ceil(.24*guide.fps);
        const frames=Math.min(target-cuts[i],donor,cap[j]);
        if(frames>0){cuts[j]-=frames;cuts[i]+=frames;cap[j]-=frames;}
      }
    }
  }
  return cuts;
}

export const preserveVoice=/(?:纯画面|纯音乐|只用原声|保留原声|纯字幕|(?:全片|全程)?静音|(?:不要|不用|无需|不加|不做|禁止|不配|无|别加|只用原|保留原)(?:添加|生成|任何|合成|AI|人工|新|额外的?)?\s*(?:人声|旁白|口播|配音|解说|声音)|无声(?:版|短片|视频|[，。,]|$)|(?:no|without)\s+(?:a\s+)?(?:voice[ -]?over|speech|narration|sound|audio)|\bsilent\b)/iu;
