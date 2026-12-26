import { clauses, splitClosing, statedValue, comparison } from './brief-structure.mjs';
import { hash, Invalid } from './domain.mjs';

// Compile operations once. Unsupported sequences keep their authored
// labels and use the ordinary flow renderer instead of inventing a step.
export function materialProgram(labels){
  if(/数据|文件|软件|代码|文本|语音|数据库|日志|记录|消息|请求|任务|网页|音频|视频|订单|\b(?:data(?:base|sets?)?|files?|software|codes?|texts?|logs?|records?|messages?|requests?|tasks?|audio|videos?|orders?)\b/iu.test(labels.join(' ')))return;
  const rules=[
    ['gather',/收集|采摘|取料|拾取|聚拢|collect|gather|harvest/iu],
    ['wash',/清洗|冲洗|洗净|清洁|wash|rinse/iu],
    ['sort',/分选|分拣|分类|筛分|\bsort/iu],
    ['pack',/装箱|包装|打包|装袋|封装|\bpack/iu],
    ['break',/粉碎|破碎|碎解|碎纸|碎浆|撕碎|shred|pulp/iu],
    ['filter',/过滤|除杂|筛出|筛掉|filter|remove/iu],
    ['press',/压合|压平|压制|成型|抄纸|press|flatten/iu],
  ];
  const ops=labels.map(text=>rules.find(([,re])=>re.test(text))?.[0]);
  const fiber=ops.includes('break')&&ops.includes('press');
  const allowed=fiber?['gather','break','filter','press']:['gather','wash','sort','pack'];
  if(ops.some((op,i)=>!allowed.includes(op)||i&&allowed.indexOf(op)<=allowed.indexOf(ops[i-1]))||
    ops.filter(op=>op!=='gather').length<2)return;
  const produce=/水果|果实|柑橘|橙子|橘子|\b(?:fruit|citrus|oranges)\b/iu.test(labels.join(' '));
  const bySize=/直径|大小|尺寸|粒径|size|diameter/iu.test(labels[ops.indexOf('sort')]??'');
  return {ops,material:fiber?'fiber':produce?'produce':'solid',...(bySize&&{bySize})};
}

// Use only explicit steps. Leave free-form briefs and physical studies
// to the other directors. Never fill in missing steps with sample data.
export function storyFlow(input) {
  const {body:raw}=splitClosing(input);
  if (raw.length > 600 || /无文字|无字[，。]|不要|禁止|只拍|纯文字|实拍|写实|品牌|广告|证言|好评|反例|https?:|示例代码|代码演示|代码块|\x60/iu.test(raw)) return;
  const cause = /因为|导致|因此|所以|从而|\b(?:because|therefore|causes?)\b/iu.test(raw);
  const retry = /重试|写回|回到|循环至|回流|反馈到|\b(?:retry|loop back)\b/iu.test(raw);
  const explicit = /流程|步骤|→|->|并行|分为?两|拆成两|分流|一路.+一路|分支|\b(?:workflow|process|parallel|split)\b/iu.test(raw);
  if (!cause && !retry && !explicit && !/同时|(?:分为|分成).+(?:与|和|、)/u.test(raw)) return;
  const parts = clauses(raw.replace(/^(?:请)?(?:演示|展示|说明|解释|讲解)\s*/u, '')
    .replace(/([^\s，,。：:；;])((?:拆成|分为|分成)[^，,。；;\n]+(?:和|与|、)[^，,。；;\n]+)/gu,'$1，$2')
    .replace(/(导致|从而|因此|所以|再回到|然后|\bthen\b|\btherefore\b|\bcauses\b)/giu, '，$1')
    .replaceAll('->','→'),true).filter((_,i)=>i%2===0)
    .filter(s=>!statedValue(s.trim())&&!comparison(s))
    .map(s => s.trim().replace(/^(?:原理演示|流程演示|流程|步骤|workflow|process)\s*(?:[：:]|$)/iu,'')
      .replace(/^(?:因为|导致|从而|因此|所以|然后|then\b|therefore\b|causes\b|because\b)\s*/iu,'').trim())
    .filter(s => s && !/^(?:横屏|竖屏|快节奏|慢节奏|\d+\s*秒|画幅|配乐|风格|画面|镜头|字幕)/u.test(s));
  const nodes = [], edges = [];
  let last = [], back, fork = false;
  const lane = /^(?:另?一路|分支[一二三AB12]|路径[一二AB12]|一边|另一边|一条路)[：:\s]*/iu;
  for (let i = 0; i < parts.length; i++) {
    const step = parts[i];
    let labels = [step];
    const together = step.match(/^(?:同时|并行|分别|分成|分为|拆成|in parallel\b|split into\b)[:：\s]*(.+)$/iu);
    // Both “A 和 B 同时处理” and “同时处理 A 和 B” specify a fork.
    // Keep the verb on both branches. Do not split an incidental “同时”.
    const postfix=step.match(/^(.+?)(?:和|与|以及|、|\s+and\s+)(.+?)(?:同时|并行|分别|\s+in parallel\b)\s*(.{0,8})$/iu);
    if(postfix&&!together){
      const verb=postfix[3];
      labels=postfix.slice(1,3).map(name=>name.trim()+verb);
    }else if(together){
      const item=together[1].replace(/^(?:进行|执行|启动)\s*/u,'');
      const split=item.split(/\s*(?:以及|和|与|并且|、|\+|\band\b)\s*/iu);
      if(split.length>1)labels=split;
    }
    if (lane.test(step) && lane.test(parts[i+1]??'')) {
      labels = [step.replace(lane,'')];
      while (i + 1 < parts.length && lane.test(parts[i+1])) labels.push(parts[++i].replace(lane,''));
    }
    if (labels.length > 1) fork = true;
    const next = [];
    for (let label of labels) {
      label = label.trim();
      if (!label || label.length > 36) return;
      const target = label.match(/(?:回到|返回|循环至|反馈到|回流至|loop back to\s+)(.+)/iu)?.[1]?.trim();
      const earlier = target && (/^(?:最初|起点|开头|第一步|原点|start)$/iu.test(target)
        ?nodes[0]:nodes.find(n => n.label === target));
      if (earlier && last.length && labels.length === 1) {
        for (const from of last) edges.push({from,to:earlier.id});
        next.push(earlier.id);
        continue;
      }
      const id = 'n'+nodes.length;
      if (last.length && retry && /重试|写回|再次|第二次|反馈|回流|循环|\bretry\b|\brepeat\b/iu.test(label))
        back ??= {from:last[0],to:id};
      nodes.push({id,label});
      for (const from of last) edges.push({from,to:id});
      next.push(id);
    }
    last = next;
  }
  if (!cause && !retry && !explicit && !fork) return;
  if (nodes.length < 2 || nodes.length > 8 || edges.length > 12 || (!fork && !retry && !cause && nodes.length < 3 && !/(?:->|→)/u.test(raw))) return;
  const unique = !/不去重|不合并|保留重复|without dedup/iu.test(raw)&&
    /去重|(?:相同|重复).{0,8}合并|合并重复|dedup|unique/iu.test(raw);
  // Keep existing authored timelines in their original presentation.
  const split=fork&&!retry&&[4,5].includes(nodes.length)&&
    edges.filter(e=>e.from==='n0').length===2&&edges.filter(e=>e.to==='n3').length===2&&edges.length===nodes.length;
  const documents=split&&!unique&&/上传|导入|提交|upload|import/iu.test(nodes[0].label)&&
    /素材|文件|图片|文档|表单|申请|数据|材料|document|image|file|asset|form/iu.test(nodes[0].label)&&
    nodes.slice(1,3).every(n=>/核对|检查|识别|验证|校验|检测|审核|扫描|check|validat|inspect|scan/iu.test(n.label))&&
    /汇总|合并|归集|汇合|整合|merge|summari/iu.test(nodes[3].label);
  const results=unique&&split&&
    /去重|合并|dedup|unique/iu.test(nodes[3].label)&&/检索|查询|搜|召回|查找|结果|匹配|search|retriev|query/iu.test(raw);
  const objects=!fork&&!retry&&materialProgram(nodes.map(n=>n.label));
  return {nodes, edges, story: {art:objects?'objects':documents?'documents':results?'results':'current',intent:fork?'parallel':retry?'feedback':cause?'cause':'sequence',
    ...(unique && fork && {unique:true}), ...(back && {back})}};
}

export function readStory(value, edges) {
  if (value === undefined) return;
  const {intent, unique, back, from=0, to=1, beats} = value ?? {};
  if (!['parallel','feedback','cause','sequence'].includes(intent) ||
      !Number.isFinite(from) || !Number.isFinite(to) || from < 0 || from >= to || to > 1 ||
      back !== undefined && !edges.some(e=>e.from===back?.from && e.to===back?.to) ||
      unique !== undefined && typeof unique !== 'boolean' ||
      beats !== undefined && (!Array.isArray(beats) || beats.length > 10 || beats.length < 2 ||
        beats.some((t,i)=>!Number.isFinite(t)||t<0||t>1||i>0&&t<=beats[i-1])))
    throw new Invalid('流程的进度、回路或事件时标不正确。');
  const art=['current','objects','results','documents'].includes(value.art)?value.art:undefined;
  return {intent,from,to,...(art&&{art}),...(unique && {unique}),...(back && {back:{from:back.from,to:back.to}}),...(beats && {beats})};
}

// Resolve dependencies independently of authoring order. A back edge
// returns through the outer margin only after its sender is active.
export function flowRanks({nodes,edges}) {
  const state = new Map(), order = [], returns = new Set();
  function visit(id) {
    if (state.has(id)) return;
    state.set(id,1);
    for (const edge of edges.filter(e=>e.from===id)) {
      if (state.get(edge.to)===1) returns.add(edge);
      else visit(edge.to);
    }
    state.set(id,2);
    order.push(id);
  }
  for (const n of nodes) if (!edges.some(e=>e.to===n.id)) visit(n.id);
  for (const n of nodes) visit(n.id);
  const rank = new Map(nodes.map(n=>[n.id,0]));
  for (const id of order.reverse()) for (const e of edges) if(e.from===id && !returns.has(e))
    rank.set(e.to,Math.max(rank.get(e.to),rank.get(id)+1));
  const groups = Array.from({length:1+Math.max(...rank.values())},(_,i)=>nodes.filter(n=>rank.get(n.id)===i));
  return {groups,rank,returns,steps:groups.length + Number(returns.size>0)};
}

export function flowBeats(flow, count) {
  if (flow.story?.beats?.length === count) return flow.story.beats;
  return Array.from({length:count},(_,i)=>.045+i*.81/Math.max(1,count-1));
}

// One composition for every chapter. Try both reading directions and
// balance line lengths before computing paths or rendering any motion.
export function stageFlow(flow, portrait) {
  const {groups,rank,returns,steps} = flowRanks(flow);
  const beats = flowBeats(flow,steps);
  const vw=1000, vh=portrait?1320:474;
  const measure = s=>Array.from(s).reduce((w,c)=>w+(/[a-z0-9 .]/u.test(c)?.61:/[A-Z]/u.test(c)?.8:1),0);
  function candidate(vertical) {
    const stride = ((vertical?vh:vw)-48)/groups.length;
    const boxes = groups.flatMap((row,i)=>row.map((n,j)=>{
      const lane = ((vertical?vw:vh)-116)/row.length;
      const along = 24+(i+.5)*stride;
      const cross = 58+(j+.5)*lane;
      const w = vertical ? Math.min(lane*.86,620) : stride*.79;
      const h = vertical ? Math.min(stride*.69,200) : Math.min(lane*.78,174);
      let best;
      for(let lines=1;lines<=Math.min(3,Array.from(n.label).length);lines++){
        const chunks = [], cost = measure(n.label)/lines;
        let rest=n.label;
        for(let l=1;l<lines;l++){
          let line='';
          for(const c of rest) {
            if(line && measure(line+c)>cost+.46)break;
            line+=c;
          }
          if(!line || line===rest)break;
          chunks.push(line);
          rest=rest.slice(line.length);
        }
        chunks.push(rest);
        const size = Math.min(portrait?49:34,(w-20)/Math.max(...chunks.map(measure)),(h-14)/(chunks.length*1.22+(n.sub ? .9 : 0)));
        if(!best || size>best.size*1.09)best={chunks,size};
      }
      if(best.chunks.length>1&&typeof Intl.Segmenter==='function'){
        const words=Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(n.label),s=>s.segment);
        // Prefer a complete word to a slightly larger split word.
        const rows=[];
        let line='';
        for(const word of words){
          if(line&&measure(line+word)*best.size>(w-20)*1.15){rows.push(line);line='';}
          line+=word;
        }
        rows.push(line);
        const size=Math.min(best.size,(w-20)/Math.max(...rows.map(measure)));
        if(rows.length<=best.chunks.length && size>=best.size*.84)best={chunks:rows,size};
      }
      return {...n,...best,x:vertical?cross:along,y:vertical?along:cross,w,h,rank:i,
        ...(n.sub && {small:Math.min(best.size*.75,(w-20)/measure(n.sub))})};
    }));
    const min = Math.min(...boxes.map(b=>b.size));
    return {vertical,boxes,min,score:min*(vertical===portrait?1.16:1)};
  }
  const main=candidate(flow.direction==='vertical'||portrait), alt=candidate(!main.vertical);
  const {boxes,vertical,min} = flow.direction==='vertical'||main.score>=alt.score ? main : alt;
  const map = new Map(boxes.map(b=>[b.id,b]));
  const segments=flow.edges.map((e,i)=>{
    const a=map.get(e.from), b=map.get(e.to);
    const back = returns.has(e), detour=back || b.rank-a.rank>1 || flow.story?.back?.from===e.from && flow.story.back.to===e.to;
    const destination = back?steps-1:b.rank;
    const pt = (u,v)=>vertical?v+' '+u:u+' '+v;
    const [x,y,dx,dy] = vertical?[a.y,a.x,a.h,a.w]:[a.x,a.y,a.w,a.h];
    const [X,Y,dX,dY] = vertical?[b.y,b.x,b.h,b.w]:[b.x,b.y,b.w,b.h];
    let d;
    if(detour) {
      const outer=(vertical?vw:vh)-14-(i%3)*11;
      const bend=a===b?dx*.27:0;
      d='M '+pt(x+bend,y+dy/2)+' Q '+pt(x+bend,outer)+' '+pt(x,outer)+
        ' L '+pt(X,outer)+' Q '+pt(X-bend,outer)+' '+pt(X-bend,Y+dY/2);
    } else {
      const l=x+dx/2, r=X-dX/2, m=(l+r)/2;
      d='M '+pt(l,y)+' C '+pt(m,y)+' '+pt(m,Y)+' '+pt(r,Y);
    }
    const start=beats[back?Math.max(0,steps-2):rank.get(e.from)], end=beats[destination];
    return {...e,d,back,start:start+(end-start)*.26,end,destination};
  });
  return {vw,vh,vertical,beats,boxes,segments,minFont:min,
    repaired:vertical!==main.vertical||boxes.some(b=>b.chunks.length>1),result:beats.at(-1)};
}

export function directFlow(d, flow, fps) {
  const {groups,steps,returns}=flowRanks(flow);
  const arrivals=returns.size?[...groups,flow.nodes.filter(n=>[...returns].some(edge=>edge.to===n.id))]:groups;
  const frames=d.totalFrames;
  const beats=flowBeats(flow,steps).map(t=>Math.round(t*frames)/frames);
  flow={...flow,story:{...flow.story,beats}};
  const count=Math.max(1,Math.min(groups.length,Math.floor(frames/(fps*1.7))));
  const cuts=Array.from({length:count+1},(_,i)=>Math.round(i*frames/count));
  const hero=d.hero;
  const prefix=hash([hero,flow,frames,fps]).slice(0,10);
  const scenes=cuts.slice(1).map((end,i)=>({
    id:'path-'+prefix+'-'+i,layout:'flow',title:hero,frames:end-cuts[i],motion:'hold',transition:'cut',
    flow:{...structuredClone(flow),story:{...flow.story,from:cuts[i]/frames,to:end/frames}},
  }));
  const design=stageFlow(flow,d.portrait);
  const events=beats.flatMap((beat,i)=>{
    const frame=Math.min(frames-1,Math.round(beat*frames));
    const sceneId=scenes[cuts.findLastIndex(c=>c<=frame)].id;
    const group=arrivals[i];
    const splitStage=['results','documents'].includes(flow.story.art);
    return group.map((n,lane)=>{
      const box=design.boxes.find(b=>b.id===n.id);
      const join=flow.edges.filter(e=>e.to===n.id).length>1;
      // Parallel plates are drawn side by side, independent of the graph grid.
      const branch=group.length>1;
      const pan=splitStage ? (branch ? .62*(2*lane/(group.length-1)-1) : 0) : box.x/500-1;
      return {sceneId,frame,at:frame/fps,kind:i===steps-1?'chime':join?'impact':'tick',
        level:(join?.29:.21)/Math.sqrt(group.length),semantic:join?'merge':group.length>1?'branch':'handoff',
        pan:Math.max(-.85,Math.min(.85,pan)),velocity:join?.85:.52,
        ...(branch&&{pitch:[69,76,81][lane%3]})};
    });
  });
  const shots=scenes.map((s,i)=>{
    const here=arrivals.filter((g,j)=>beats[j]>=s.flow.story.from&&beats[j]<s.flow.story.to);
    const focus=(here.at(-1)??arrivals[Math.max(0,beats.findLastIndex(b=>b<s.flow.story.to))]).map(n=>n.label).join(' · ');
    return {sceneId:s.id,role:count===1?'single':!i?'opening':i===count-1?'closing':'detail',
      subject:hero,focus,action:here.map(g=>g.map(n=>n.label).join(' + ')).join(' → ')||focus,energy:3,layout:s.layout,
      startFrame:cuts[i],endFrame:cuts[i+1],frames:s.frames,holdFrames:0,holdStartFrame:cuts[i+1],transition:'cut',
      previousSceneId:scenes[i-1]?.id??null,nextSceneId:scenes[i+1]?.id??null,
      incoming:i?'承接上一步的落点':hero,outgoing:focus,sound:events.filter(e=>e.sceneId===s.id).map(e=>e.kind)};
  });
  return {scenes,shots,events,keyPicture:{resultFrame:Math.ceil(design.result*frames),focus:shots.at(-1).focus,
    orientation:design.vertical?'vertical':'horizontal',repaired:design.repaired,beats:beats.map(t=>Math.round(t*frames))}};
}
