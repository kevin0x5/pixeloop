import {lessonFields,lessonTimeline,proofFrames,preserveVoice} from './science-story.mjs';
import { readingFrames } from './composition-captions.mjs';
import { explainShort, pictureBeats, phrasePause } from './short-explainer.mjs';

const devices=['predict','compare','trace','reveal'];
const choices={
  predict:['predict','compare','reveal'],
  compare:['compare','predict','trace'],
  trace:['trace','reveal','compare'],
  reveal:['reveal','trace','compare'],
};
const answerFirst=/(?:先|开场就|直接)(?:给出?|看|说|展示|放|讲|亮出|揭晓)?(?:结果|答案|结论)|(?:答案|结果|结论)先(?:行|说|放)|不要(?:设悬念|提问|问句)|(?:answer|result) first|no questions/iu;
function deviceFor(brief){
  if(answerFirst.test(brief))return 'reveal';
  if(/先猜|预测|哪[边种个条只一颗组艘侧头块]|谁|会不会|如果|会怎样|会发生什么|which|what if|what happens/iu.test(brief))return 'predict';
  if(/对比|差别|变化前后|区别|比较|相比|倍|compare|\bvs\.?\b|difference/iu.test(brief))return 'compare';
  if(/原理|过程|经过|怎样|形成|如何|怎么|链路|how |process/iu.test(brief))return 'trace';
  return 'reveal';
}

// A cue is the first frame of a change of meaning. It need not be a cut.
// Never move a take or manufacture a transcript to make a cue land.
function cueFrames(total,fps,device,recordings,beats){
  const length=total/fps;
  const first=Math.min(device==='predict'?2.8:2.1,length*.21);
  const proof=Math.min(first+Math.min(3.6,length*.16),length*.38);
  const close=length-Math.min(3.8,length*.19);
  const basic=[['show',0]];
  if(length>=7)basic.push(['test',first]);
  if(length>=3)basic.push(['evidence',proof]);
  if(length>=10)basic.push(['mechanism',proof+Math.min(2.3,length*.13)]);
  if(length>=18)basic.push(['verify',close-Math.min(6,(close-proof)*.43)]);
  if(length>=5)basic.push(['resolve',close]);
  const pauses=recordings.flatMap(take=>[take.start,...(take.pauses??[])
    .filter((_,i)=>phrasePause(take,i)).map(p=>take.start+p)])
    .map(t=>Math.round(t*fps));
  const cuts=new Set((beats??[]).map(b=>b.first));
  // With a handful of narrated photos, keep the narrative cues and image
  // changes on one clock. A breath within a sentence is not a new photo.
  const roles=[null,null,['show','resolve'],['show','evidence','resolve'],
    ['show','test','evidence','resolve'],['show','test','evidence','mechanism','resolve'],
    ['show','test','evidence','mechanism','verify','resolve']][beats?.length];
  if(roles&&beats.every(b=>b.first<total))return beats.map(({first:frame},i)=>({
    beat:roles[i],frame,...(frame&&pauses.includes(frame)&&{pause:true})
  }));
  // For longer albums, anchor the narrative to actual image changes.
  // Leave enough distinct shots on both sides of each selected cue.
  if(beats?.length>6&&beats.every((b,i)=>Number.isInteger(b.first)&&b.first<total&&
      (i?b.first>beats[i-1].first:b.first===0))){
    let cursor=0;
    return basic.map(([beat,t],i)=>{
      const end=beats.length-basic.length+i;
      if(i===basic.length-1)cursor=end;
      else if(i)while(cursor<end&&Math.abs(beats[cursor+1].first-t*fps)<Math.abs(beats[cursor].first-t*fps))cursor++;
      const frame=beats[cursor++].first;
      return {beat,frame,...(frame&&pauses.includes(frame)&&{pause:true})};
    });
  }
  const targets=basic.map(([,t])=>Math.min(total-1,Math.round(t*fps)));
  const cues=[];
  for(let i=0;i<basic.length;i++){
    const ideal=targets[i],prev=cues.at(-1)?.frame??-1,next=targets[i+1]??total;
    if(ideal<=prev)continue;
    const tolerance=Math.min(fps*.9,(ideal-prev)*.38,(next-ideal)*.38);
    const nearby=pauses.filter(f=>i&&Math.abs(f-ideal)<=tolerance)
      .sort((a,b)=>Number(cuts.has(b))-Number(cuts.has(a))||Math.abs(a-ideal)-Math.abs(b-ideal));
    cues.push({beat:basic[i][0],frame:nearby[0]??ideal,...(nearby.length&&{pause:true})});
  }
  return cues;
}

export function shortDirectionFor({requirements='',format={},recordings=[],assets=[],referencePlan,shotPlan,scenes}={}){
  const {duration,fps,width,height}=format;
  const total=Math.round(duration*fps);
  if(!Number.isSafeInteger(total)||total<1||!Number.isInteger(fps)||fps<1||!explainShort(requirements))return;
  const brief=requirements.replace(/\n桌面创作设置 [^\n]+/gu,'');
  const voice=recordings.filter(take=>take.placed);
  const conflict=recordings.some(take=>!take.placed&&!take.disabled);
  const images=new Set(assets.filter(a=>/\.(?:jpe?g|webp|png)$/iu.test(a.path)).map(a=>a.path));
  const cut=scenes?.some(s=>s.material)&&scenes.every(s=>Number.isInteger(s.startFrame))?scenes:undefined;
  const beats=conflict?undefined:cut?.map(s=>({first:s.startFrame,frames:s.frames}))??pictureBeats(voice,images.size,fps,total);
  const details=cut?.filter(s=>s.material).flatMap(s=>{
    if(s.material.visits)return s.material.visits.map(([t])=>s.startFrame+Math.round(t*(s.frames-1)));
    const [from,to]=s.material.window??[0,s.frames];
    return s.startFrame+from+Math.floor((to-from)*(s.material.effect==='count'?.75:.57));
  });
  const photoFrames=beats?.map(b=>b.first).filter(f=>f<total);
  const device=deviceFor(brief);
  const pinned=!!(referencePlan||recordings.length||/按(?:照)?(?:原稿|脚本|原顺序|时间码|分镜|参考片)|不要改(?:动)?(?:顺序|开头)|开场用|片头用|开头用|开头是|第一帧|第\s*\d+(?:\.\d+)?\s*秒|前\s*\d+\s*秒|timecodes?|open with|first frame/iu.test(brief));
  const noCopy=/纯画面|(?:无|不要|不用|不加|禁止)(?:任何)?(?:文字|字幕|文案)|no (?:text|captions)|text.free/iu.test(brief);
  const cues=cueFrames(total,fps,device,voice,beats);
  const mute=!voice.length&&(preserveVoice.test(brief)||recordings.some(take=>take.disabled));
  const lesson=lessonTimeline(shotPlan,fps,total,mute||recordings.length>0);
  const measure=scenes?.[1];
  // A measured draft has a real clock. Use its audio-aligned landings,
  // rather than looking for the comparison before the second value appears.
  if(!lesson.proof&&measure?.study?.phase==='measure'&&scenes.at(-1).endFrame===total){
    const {rows,unit}=measure.study;
    const {intervalFrames,enterFrames}=measure.entry;
    const arrivals=rows.map((row,i)=>measure.startFrame+enterFrames+i*intervalFrames);
    lesson.landings=arrivals;
    lesson.proof=[{shot:1,frame:0,visible:scenes[0].title},
      {shot:2,frame:arrivals.at(-1),visible:rows.map(r=>r.label+' '+r.value+unit).join('，'),after:[1]}];
    const end=scenes[2];
    if(end)lesson.proof.push({shot:3,frame:end.startFrame+Math.floor(end.frames*.5),visible:end.title,after:[2]});
  }
  const result=shotPlan?.shots?.at(-1);
  const finalCheck=result?.check&&shotPlan.fps===fps&&shotPlan.duration===duration?
    result.startFrame+result.check.frame:undefined;
  const opening=shotPlan?.shots?.[0]?.opening;
  return {fps,totalFrames:total,device,portrait:height>width,cues,...(mute&&{mute}),
    ...lesson,
    ...(pinned?{fixedTiming:true}:{try:choices[device].slice(0,2)}),
    ...(answerFirst.test(brief)&&{answerFirst:true}),
    ...(conflict&&{checkPlacement:true}),...(voice.length&&{preserveSpeech:true}),...(images.size&&{photos:images.size}),
    ...(details&&{materialFrames:details}),...(photoFrames&&{photoFrames}),...(noCopy&&{noCopy:true}),...(opening&&{opening}),...(Number.isInteger(finalCheck)&&{finalCheck})};
}

export function scienceSchema(schema,guide){
  if(!guide?.try)return schema;
  // Both treatments must cut into exactly the same first shot. Ask in the
  // existing planning turn. Older or hand-authored drafts need no migration.
  const firstLooks={type:'array',minItems:2,maxItems:3,items:{type:'object',additionalProperties:false,
    properties:{device:{enum:devices},frame:{type:'string',maxLength:100},line:{type:'string',maxLength:40}},
    required:['device','frame','line']}};
  const {shots}=schema.properties;
  const beat={enum:['setup','mechanism','other']};
  const items={...shots.items,properties:{...shots.items.properties,beat,lesson:lessonFields(guide.mute)}};
  // A missing optional treatment must not force a repair request for a usable plan.
  return {...schema,properties:{...schema.properties,shots:{...shots,items},firstLooks}};
}

const bait=/(?:\d+(?:\.\d+)?\s*[%％].{0,6}(?:人|猜|错)|震惊|颠覆认知|你绝对|不看后悔|看到最后|点赞关注|大家好|欢迎来到|这期视频|今天我们|you won't believe|wait (?:till|until) the end|like and subscribe)/iu;
export function validOpening(o){
  return devices.includes(o?.device)&&typeof o.frame==='string'&&!!o.frame.trim()&&o.frame.length<=100&&
    typeof o.line==='string'&&o.line.length<=40&&!/[\n\r]/u.test(o.frame+o.line)&&!bait.test(o.frame+o.line);
}

// Prefer the device that fits the question, then copy that fits in the
// available time. Never include click bait, truncate copy or change the claim.
export function pickOpening(looks,guide,frames){
  if(!guide?.try||!Array.isArray(looks))return;
  const budget=Math.min(frames,guide.cues[1]?.frame??guide.totalFrames);
  const options=[];
  for(const opt of looks.slice(0,3)){
    if(!validOpening(opt))continue;
    const frame=opt.frame.trim(),line=opt.line.trim();
    if(guide.noCopy&&line||readingFrames(line,guide.fps)>budget)continue;
    if(guide.device==='reveal'&&opt.device==='predict')continue;
    if(guide.answerFirst&&(/[?？]/u.test(line)||/^(?:为什么|为何|猜|谁|哪[个边种]|why |which )/iu.test(line)))continue;
    const rank=choices[guide.device].indexOf(opt.device);
    if(rank<0)continue;
    options.push({rank,device:opt.device,frame,line});
  }
  if(!options.length)return;
  const {device,frame,line}=options.sort((a,b)=>a.rank-b.rank||a.line.length-b.line.length)[0];
  return {device,frame,line};
}

// Only shift a standalone setup in an automatic edit. A long take that
// already contains the experiment, a reading hold or a timed action is intact.
export function timeExplanation(counts,shots,guide){
  if(!guide||guide.fixedTiming||shots.length<3||shots[0].performance||shots[0].readText||shots[0].lesson?.spoken||
    shots[0].beat!=='setup'||guide.cues[1]?.beat!=='test')return counts;
  const limit=guide.cues[1].frame;
  const reclaim=counts[0]-limit;
  if(reclaim<=0)return counts;
  // Only move the interior cuts of an unanchored span. In particular,
  // moving the cut into shot 2 also moves every key pose in that shot.
  const barrier=shots.findIndex((s,i)=>i>0&&(s.performance||s.readText||s.lesson?.spoken));
  if(barrier===1)return counts;
  const to=shots.findIndex((s,i)=>i>0&&s.beat==='mechanism'&&(barrier<0||i<barrier));
  const out=[...counts];
  out[0]=limit;
  out[to<0?1:to]+=reclaim;
  return out;
}

export const shortPlanGuide='shortFilm 是全片帧号提示，可在一镜内连续完成。先找到一个观众熟悉、看得见又想问原因的现象。给出可核实的解释范围。show 首帧摆出现象，test 动手改变一件事，evidence 尽早给真实结果，mechanism 把原因在原物上显出来，verify 换一个条件复验或回放关键处，resolve 回到开头同一参照，让观众看见答案和适用条件。短片可合并，长片每一步用新的可见证据解决前一步留下的问题。尊重原声、指定顺序、停顿和文字，禁止编造数据、引文或实验实拍。answerFirst 时让结果在开头直接可见，两种首帧都不卖关子。'+
  '有 try 时每镜可写 lesson。visible 用一句可在画面中验证的变化，moment 是它首次能看懂的镜内比例 0–1，after 列出推理必需的前镜序号，从 1 起。遇到多步推理，先让观众认出实体，再隔离关键变量，最后合起来验证。一次只引入一个新关系。需要旁白时 spoken 写一句自然说出口的话，像在身旁指给人看，动作动词对准画面，先说熟悉的话再给术语，给听觉现象和看懂图示留白。保留限定词和原稿，mute 或自带原声时不加配音。'+
  '若有 try，先想两种能接上同一首镜的具体首帧，按 try 写 firstLooks。predict 让人选结果，compare 同屏对照，trace 追踪原因，reveal 先露出现象。每种写不同的物体摆位和参照 frame，一句短到能读完的 line，可空，noCopy 时留空。两种都必须准确且适用于后续动作。仅当有 try 且首镜单独铺垫时标 beat=setup，已经动手的首镜不标。有 try 时展开因果的一镜可标 beat=mechanism。';

export const shortPaintGuide='按 shortFilm 把变化画在同一主体上。前两秒只需一处可辨的动作或对照，让观众自己看出哪里值得追问，避免无关推拉和片头。若首镜有 opening，从第 0 帧呈现它的 frame，line 非空时留足阅读时间，save_stage 中可以读 p.opening。先让人看见现象，再沿原参照显出原因，最后用变化后的实物回答开头。重放、变速和非等比示意要说清。片尾停在证据上。save_stage 可用 p.compare({from,to,seconds,paths:[s=>[x1,y1],s=>[x2,y2]],steps:5,axis:"y"}) 把实际 seconds 秒映到影片 from 到 to 秒。s 是实际经过秒数。按 points 绘制当前主体，history 是等时刻的过往采样，每个含 points 和 aligned，只有 aligned 为真才画同高辅助线。slowdown 是慢放倍数。自绘 HTML 改用 K.compare(t,选项)。'+
  '按 proof 的全片帧对齐证据。无动作或阅读约束时 p.beat().at 是本镜 lesson 的证据秒。需要配音且有 voiceCues 时给 narrate 传已审 planId 即可，无需再写 cues。先 timingOnly，按实测拥挤处删套话或延长画面，保留关键条件。原声和静音要求优先。'+
  '画面证据较小时先把镜头推近。要同时看全景与细节，画完实体后用 K.illustration(ctx).inset([x,y,w,h],{avoid:[标题框,主体框]})，以整段运动范围取景，避开文案。一次只强调一个变化。'+
  '建立主光、环境色和前后景，给文字留低纹理区。K.illustration(ctx,{theme:"dusk"}) 可选 dusk、paper、studio，wash(x,y,w,h) 铺底，halo(x,y,rx,ry,color,alpha) 控制光晕，trace(points,color,width,glow) 描路径，grain(x,y,w,h) 收尾。图注先设 ctx.font，再用 .callouts([{at:[x,y],text:"名称",side:"left"}],{box:[安全区左,上,宽,高],avoid:[避让框],gap:18})，按重要性传入，或用 size:[宽,高] 留出自定义字框。返回每项的中心 x,y 和引线 leader，null 时错开时间。用同一物件和颜色串联实景与剖面。'+
  '有分支或传播可用 K.propagation([{id:"a",path:[[0,0],[0,40]],speed:20},{id:"b",after:["a"],seconds:1}],{from:0,rate:1})，speed 是每模拟秒像素，rate 是每影片秒经过的模拟秒。模型 .at(t).a 给出 point、trail、progress、arrived，.events.a.end 是到达的影片秒。多路汇合写 after 数组，所有前置到达后才启动。';
export const photoGuide='先看实图，按经核实的讲稿或原声顺序放图，photoFrames 是停顿附近可选的全片帧，不代表说了什么。先给全貌，讲到细节时仅放大原图有依据的部位，保留参照和原始比例，最后回到全貌。自绘用 v=K.photoView(t,{size:[原宽,原高],box:[x,y,w,h],from,to,focus:[[原图细节框],[参照框]]})，from、to 是整片秒数。v.draw(ctx,img) 仅在这段绘制。v.rect(原图框) 给出当帧位置，用来画跟随标记。没有把握时省略 focus。';
export const shortCheckGuide='shortFilm.evidence 给出抽到的时刻和预期，预期不能代替实图。有 spokenEnd 时对照这句说完和 time 的实图，核实关键结果是否跟得上口播，预期时刻晚不能说明画面迟到。先只看开头的小图，能指出具体对象和悬念吗？从实图找一处改变条件后的结果和解释它的证据，最后看开头的问题是否得到回答。按 proof 实际取样前后核实中间步骤，分支是否提前汇合，听到关键名词时画面是否指向同一对象。核查单位、共同参照、示意范围和原声对应。刻意留白、慢动作、没有反转或偏离建议时间均不能单独退回。看不到实图时不要推断观众反应。';


// Fill existing contact-sheet cells with connected observations first.
// A partial pair must never imply that the unseen parent was checked.
export function shortReviewGroups(review){
  const rows=review?.evidence??[];
  const time=new Map(rows.map(row=>[row.shot,row.time]));
  const groups=[];
  const linked=rows.filter(row=>row.after?.length).sort((a,b)=>b.after.length-a.after.length||b.shot-a.shot);
  for(const row of linked){
    if(row.after.every(n=>time.has(n)))groups.push([...row.after.map(n=>time.get(n)),row.time]);
  }
  if(rows.length)groups.push([rows[0].time,rows.at(-1).time]);
  for(const {spokenEnd,time} of rows)if(spokenEnd!==undefined)groups.push([spokenEnd,time]);
  for(const at of [...(review?.landings??[]),...rows.map(row=>row.time)])groups.push([at]);
  return groups;
}

// Place a few targeted observations in the whole-film capture. Use the real
// plan in preference to an estimated cue. Never label a nearby image as proof.
function voicePairs(guide,plan,speech){
  if(!guide.proof?.length||!speech?.lines?.length||plan?.fps!==guide.fps||
     Math.round(plan.duration*guide.fps)!==guide.totalFrames)return [];
  const tidy=s=>typeof s==='string'?s.normalize('NFKC').replace(/[\s\p{P}]+/gu,''):'';
  const pairs=[];
  for(const {shot,frame} of guide.proof){
    const cut=plan.shots?.[shot-1],line=tidy(cut?.lesson?.spoken);
    if(!line)continue;
    // A sample taken when the line ends can expose a late visual. Only
    // pair a unique, audible match in the same shot, never an ASR guess.
    const matches=speech.lines.filter(s=>s.audible&&s.basis==='generated'&&
      s.from*guide.fps>=cut.startFrame&&s.to*guide.fps<=cut.endFrame&&s.to>s.from&&tidy(s.text)===line);
    if(matches.length!==1)continue;
    const end=Math.ceil(matches[0].to*guide.fps)-1;
    if(frame-end>=guide.fps*.5)pairs.push({shot,end,gap:frame-end});
  }
  return pairs.sort((a,b)=>b.gap-a.gap).slice(0,2);
}

export function shortProbes(guide,plan,speech){
  if(!guide)return [];
  const {totalFrames:n,fps,cues}=guide;
  const shots=plan?.fps===fps&&Math.round(plan.duration*fps)===n?(plan.shots??[]):[];
  const check=s=>s?.check?s.startFrame+s.check.frame:undefined;
  const event=shots.find(s=>s.actionContract);
  const cue=name=>cues.find(c=>c.beat===name)?.frame;
  const paired=voicePairs(guide,plan,speech);
  const firstSignal=event?event.startFrame+event.actionContract.actionFrame:cue('test');
  const cuts=guide.photoFrames?.slice(1)??[];
  const observed=cuts.length>4?[cuts[0],cuts[Math.floor(cuts.length/2)],cuts.at(-1)]:cuts;
  return [...new Set([0,Math.min(Math.round(.8*fps),Math.floor(n*.16)),
    n>=5*fps?2*fps-1:undefined,cue('test'),firstSignal,check(event)??cue('evidence'),cue('mechanism'),
    ...paired.map(p=>p.end),...(guide.landings??[]),...observed.flatMap(f=>[f-1,f]),...(guide.materialFrames??[]).filter((_,i,a)=>i%Math.ceil(a.length/6)===0),...proofFrames(guide,shots),
    cue('verify'),cue('resolve'),guide.finalCheck,n-1].filter(f=>Number.isInteger(f)&&f>=0&&f<n))]
    .sort((a,b)=>a-b).map(f=>f/fps);
}

export function shortObservations(guide,plan,frames,speech){
  if(!guide||!frames?.length)return;
  // Captures and persisted review times may use different decimal precision.
  // Associate a sample with its own frame only, never a neighbouring pose.
  const id=t=>Math.round(t*guide.fps);
  const points=new Set(shortProbes(guide,plan,speech).map(id));
  const samples=new Map();
  for(const frame of frames){
    const t=frame.time,k=id(t);
    if(!Number.isFinite(t)||t<0||k>=guide.totalFrames||Math.abs(t*guide.fps-k)>.1)continue;
    const prior=samples.get(k);
    if(!prior||Math.abs(t*guide.fps-k)<Math.abs(prior.time*guide.fps-k))samples.set(k,frame);
  }
  const ordered=[...samples.values()].sort((a,b)=>a.time-b.time);
  const seen=ordered.filter(s=>points.has(id(s.time)));
  const hints=[];
  const add=(sample,note)=>hints.push({at:sample.time,note});
  const first=seen[0],last=seen.at(-1);
  if(first?.time===0&&first.contrast<.035){
    const subject=ordered.find(f=>f.contrast>=.09);
    if(subject&&subject.time>.35)add(first,'开场明暗差很小，对照 '+subject.time.toFixed(2)+' 秒核实第一眼能否辨认主体');
  }
  const lead=ordered.filter(s=>s.time<=Math.min(3,guide.totalFrames/guide.fps*.32));
  if(!guide.photos&&lead.length>=3&&lead.at(-1).time>=1.4&&lead.slice(1).every(s=>s.difference<=.002&&!s.detailPoint))
    add(lead.at(-1),'开场几次抽样变化很小，检查是否已有值得观察的对象，照片和等观众猜测的停顿可以保留');
  if(last&&id(last.time)===guide.totalFrames-1&&last.contrast<.035&&seen.slice(0,-1).some(s=>s.contrast>=.09))
    add(last,'最后一帧对比度很低，核对淡出前的答案是否已看清');
  const evidence=guide.proof?.filter(row=>samples.has(row.frame))
    .map(({shot,frame,visible,after})=>({shot,time:samples.get(frame).time,expected:visible,...(after&&{after})}));
  for(const {shot,end} of voicePairs(guide,plan,speech)){
    const row=evidence?.find(r=>r.shot===shot);
    if(row&&samples.has(end))row.spokenEnd=samples.get(end).time;
  }
  const landings=guide.landings?.filter(f=>samples.has(f)).map(f=>samples.get(f).time);
  return {sampled:seen.map(s=>s.time),...(landings?.length&&{landings}),...(evidence?.length&&{evidence}),...(hints.length&&{hints})};
}
