import { plannedHold } from './film-rhythm.mjs';
import { pictureDirection } from './picture-direction.mjs';
import { observationTrack } from './observations.mjs';
import { lessonFrame } from './science-story.mjs';
import { Script } from 'node:vm';
import { Invalid, hash } from './domain.mjs';
import { shotHandoffs } from './composition-production.mjs';

// The clock contains no drawing instructions. A named phase is complete
// after its shot, even when the player seeks there from a later frame.
export function storyClock(shots, fps, seconds, cues=[]) {
  const frame = Math.max(0, Math.min(shots.at(-1).endFrame - 1, seconds * fps));
  const current = shots.find(s => frame < s.endFrame - 1e-7) ?? shots.at(-1);
  function phase(s) {
    if (frame < s.startFrame - 1e-7) return 0;
    if (frame >= s.endFrame - 1 - 1e-7) return 1;
    return Math.max(0, (frame - s.startFrame) / (s.endFrame - s.startFrame - 1));
  }
  function p(id, start = 0, end = 1) {
    const segment = shots.find(s => s.id === id);
    if (!segment) throw new Error('找不到分镜 ' + id);
    if (!(0 <= start && start < end && end <= 1)) throw new Error(id + ' 的镜内区间必须递增并位于 0–1。');
    return Math.min(1, Math.max(0, (phase(segment) - start) / (end - start)));
  }
  // A deterministic beat keeps paint, sound and review frames on the
  // same timeline. Previous and future shots remain safe to seek.
  p.beat = (id=current.id) => {
    const i=shots.findIndex(s=>s.id===id);
    if(i<0)throw new Error('找不到分镜 '+id);
    const s=shots[i], end=s.endFrame-s.startFrame-1;
    const [start,peak,result,contact=peak]=cues[i]??[0,end/2,end];
    const local=frame-s.startFrame;
    const ramp=(a,b)=>b<=a?Number(local>=b-1e-7):Math.max(0,Math.min(1,(local-a)/(b-a)));
    const lead=ramp(0,start),rise=ramp(start,peak),settle=ramp(peak,result),hold=ramp(result,end);
    const progress=rise*.5+settle*.5;
    return {lead,rise,settle,hold,progress,at:(s.startFrame+peak)/fps,
      contactAt:(s.startFrame+contact)/fps,approach:ramp(start,contact),departure:ramp(contact,result),
      from:(s.startFrame+start)/fps,to:(s.startFrame+result)/fps};
  };
  // Stagger the appearance of supporting details in the space before
  // the reveal. Absolute bounds may come from a measured voice cue.
  // The final result and the reading hold are independent of seek order.
  p.reveal=(index,count,{id=current.id,from,to}={})=>{
    const beat=p.beat(id);
    const a=from??beat.from,b=to??beat.to;
    if(!Number.isInteger(index)||!Number.isInteger(count)||index<0||index>=count||
       !Number.isFinite(a)||!Number.isFinite(b)||a>b)throw new Error('请提供有效的出场顺序和起止时间。');
    const duration=b-a;
    if(duration<=1/fps)return Number(frame/fps>=b-1e-7);
    const stay=Math.min(.66,duration*.24);
    const room=duration-stay;
    const span=Math.min(room,Math.max(2/fps,Math.min(.44,room*1.32/count)));
    const onset=a+(count===1?0:(room-span)*index/(count-1));
    const u=Math.min(1,Math.max(0,(frame/fps-onset)/span));
    return u*u*u*(u*(u*6-15)+10);
  };
  // Sparse numeric destinations. Evaluate in film order, independently of
  // property insertion order or the preceding call to the player.
  function state(initial, changes) {
    const values = {...initial};
    for (const id of Object.keys(changes)) {
      if (!shots.some(s => s.id === id)) throw new Error('找不到分镜 ' + id);
    }
    for (const {id} of shots) {
      if (!Object.hasOwn(changes, id)) continue;
      for (const [name, edit] of Object.entries(changes[id])) {
        const [target, start, end] = Array.isArray(edit) ? edit : [edit];
        if (!Object.hasOwn(values, name) || !Number.isFinite(values[name]) || !Number.isFinite(target))
          throw new Error('请为 ' + name + ' 指定数值初态和目标值。');
        const v = p(id, start, end);
        values[name] += (target - values[name]) * v * v * (3 - 2 * v);
      }
    }
    return values;
  }
  return {shot: current.id, u: phase(current), frame, p, state};
}

// Runs in the same isolated composition page as other custom artwork.
export function focusFrame(width,height,rect,zoom){
  if(!Array.isArray(rect)||rect.length!==4||!rect.every(Number.isFinite)||
     rect[2]<=0||rect[3]<=0||!Number.isFinite(zoom)||zoom<1)
    throw new Error('请给出有效的取景范围 [x,y,w,h] 和至少 1 倍的倍率。');
  const [x,y,w,h]=rect;
  const scale=Math.max(1,Math.min(zoom,4,width*.82/w,height*.82/h));
  const offset=(n,mid)=>Math.min(0,Math.max(n*(1-scale),n/2-mid*scale));
  return {scale,x:offset(width,x+w/2),y:offset(height,y+h/2)};
}

function installStoryStage(shots, fps, clock, paint, cues, focus, compare, opening, framing, joins) {
  const canvas = document.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const overlay = document.getElementById('labels');
  let boxes;
  function mark(id, x, y, width, height) {
    if (Object.hasOwn(boxes, id) || ![x,y,width,height].every(Number.isFinite) || width <= 0 || height <= 0)
      throw new Error('每帧只能标记一次有效主体范围 ' + id);
    const m = ctx.getTransform();
    const pts = [[x,y],[x+width,y],[x,y+height],[x+width,y+height]].map(([x,y]) => m.transformPoint({x,y}));
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const left = Math.min(...xs), top = Math.min(...ys);
    boxes[id] = [left, top, Math.max(...xs)-left, Math.max(...ys)-top];
  }
  function label(text, x, y, size = W * (H>W ? .047 : .035), color = 'white', align = 'center', maxWidth) {
    const node = document.createElement('div');
    node.dataset.pixeloopRead = 'label';
    node.textContent = text;
    const offset = align === 'left' ? 0 : align === 'right' ? -100 : -50;
    if(maxWidth!==undefined&&(!Number.isFinite(maxWidth)||maxWidth<=0))throw new Error('请为文字提供有效的最大宽度。');
    // Limit whole labels using the browser's actual glyph metrics. A short
    // line keeps its author anchor. Near-edge fly-ins may still enter freely.
    const inset=.045*W;
    const limit=W-2*inset;
    const margin=.03*H;
    const top=margin-y-Math.max(0,margin-y)*H/margin;
    const bottom=H-margin-y+Math.max(0,y-H+margin)*H/margin;
    const left=inset-x-Math.max(0,inset-x)*W/inset;
    const right=W-inset-x+Math.max(0,x-W+inset)*W/inset;
    Object.assign(node.style,{position:'absolute',color,fontSize:size+'px',left:x+'px',top:y+'px',
      width:'max-content',maxWidth:Math.min(maxWidth??limit,limit)+'px',
      whiteSpace:'pre-wrap',textWrap:'balance',overflowWrap:'anywhere',textAlign:align,lineBreak:'strict',
      transform:'translate(clamp('+left+'px,'+offset+'%,calc('+right+'px - 100%)),clamp('+top+'px,-50%,calc('+bottom+'px - 100%)))'});
    overlay.append(node);
    return node;
  }
  // Measure the final copy once per combination. Changes to the accent do
  // not move the baseline or reflow words during a reveal.
  const sizes=new Map();
  document.fonts?.addEventListener('loadingdone',()=>sizes.clear());
  function headline(text,box,{size=window.pixeloopKit.tokens.type.headline,color='white',
    align='left',serif=false,emphasis,accent=color}={}){
    if(!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0)
      throw new Error('请给标题留出有效的 [x,y,宽,高] 空间。');
    const [x,y,w,h]=box;
    const copy=String(text);
    const key=JSON.stringify([copy,w,h,size,align,serif,emphasis]);
    const cached=sizes.get(key);
    size=cached??Math.min(Math.max(W,H),Number.isFinite(size)?Math.max(1,size):window.pixeloopKit.tokens.type.headline);
    const node=label(copy,x+(align==='center'?w/2:align==='right'?w:0),y+h/2,size,color,align,w);
    node.dataset.pixeloopTitle='';
    node.style.letterSpacing=serif?'0':'-.025em';
    node.style.fontWeight=serif?'600':'680';
    if(serif)node.style.fontFamily='Georgia, "Songti SC", "Noto Serif CJK SC", serif';
    if(typeof emphasis==='string'&&emphasis&&copy.includes(emphasis)){
      const i=copy.indexOf(emphasis),span=document.createElement('span');
      span.textContent=emphasis;
      span.style.color=accent;
      node.replaceChildren(copy.slice(0,i),span,copy.slice(i+emphasis.length));
    }
    if(!cached){
      const fits=()=>node.offsetHeight<=h&&node.scrollWidth<=Math.ceil(w);
      if(!fits()){
        let lo=1,hi=Math.floor(size);
        while(lo<hi){
          const next=Math.ceil((lo+hi)/2);
          node.style.fontSize=next+'px';
          if(fits())lo=next;else hi=next-1;
        }
        node.style.fontSize=lo+'px';
        size=lo;
      }
      if(sizes.size>=128)sizes.clear();
      sizes.set(key,size);
    }
    return node;
  }
  function rand(seed) {
    const n = Math.sin(seed * 78.233 + 12.9898) * 43758.5453;
    return n - Math.floor(n);
  }
  window.pixeloopSubjectBounds = () => boxes;
  window.pixeloopFrame = seconds => {
    ctx.reset();
    overlay.replaceChildren();
    boxes = Object.create(null);
    const sample = clock(shots, fps, seconds, cues);
    sample.p.opening=opening;
    sample.p.headline=headline;
    sample.p.compare=options=>compare(sample.frame/fps,options);
    sample.p.travel=(points,{id=sample.shot,index,via,peak}={})=>{
      const K=window.pixeloopKit,route=K.motionPath(points);
      const {from:start,at,contactAt,to:end}=sample.p.beat(id),time=sample.frame/fps;
      if(index!==undefined||via!==undefined)return route.pass(time,{start,via:via??contactAt,end,index});
      if(start===end)return route.at(time>=end?1:0);
      return route.at(K.motionPhase(time,{start,peak:peak??(start<at&&at<end?at:undefined),end}));
    };
    sample.p.handoff=id=>{
      const join=joins.find(j=>j.shotId===id);
      if(!join)throw new Error('请指定有下一镜的出镜镜头编号。');
      const {fromFrame,cutFrame,toFrame}=join;
      const move=window.pixeloopKit.handoff(sample.frame/fps,cutFrame/fps,{
        lead:(cutFrame-fromFrame)/fps,trail:(toFrame-cutFrame)/fps,
      });
      // Draw one instance in its original coordinates. mark() follows
      // the complete camera and subject transform at the sampled time.
      move.draw=(a,b,draw,options)=>{
        const [x,y,w,h]=move.rect(a,b,options);
        ctx.save();
        try{
          ctx.translate(x,y);
          ctx.scale(w/a[2],h/a[3]);
          ctx.translate(-a[0],-a[1]);
          draw(move.u);
        }finally{ctx.restore();}
      };
      // Canvas only. Text stays on the readable layer, outside the matte.
      move.reveal=(shape,draw,{rim,width=1}={})=>{
        const u=Math.max(0,Math.min(1,move.u));
        if(u<=0)return;
        ctx.save();
        try{
          if(u>=1){draw(1);return;}
          const path=shape(u);
          ctx.save();
          try{ctx.clip(path);draw(u);}finally{ctx.restore();}
          if(rim&&width>0){
            ctx.strokeStyle=rim;
            ctx.lineWidth=width;
            ctx.globalAlpha*=4*u*(1-u);
            ctx.stroke(path);
          }
        }finally{ctx.restore();}
      };
      // Follow the point of attention across a cut. Use the farthest corner
      // for coverage, even when the source is near an edge or off-centre.
      move.iris=([x,y],draw,options)=>move.reveal(u=>{
        const mask=new Path2D();
        const radius=Math.hypot(Math.max(x,W-x),Math.max(y,H-y));
        mask.arc(x,y,(radius+1)*u,0,2*Math.PI);
        return mask;
      },draw,options);
      return move;
    };
    function drawView(view,draw){
      ctx.save();
      try{
        ctx.translate(view.x,view.y);
        ctx.scale(view.scale,view.scale);
        draw(view);
      }finally{ctx.restore();}
      return view;
    }
    sample.p.focus=(rect,draw,zoom=2)=>{drawView(focus(W,H,rect,zoom),()=>draw());};
    sample.p.compose=(bounds,draw,options)=>{
      const [scale,direction,caption]=framing[shots.findIndex(s=>s.id===sample.shot)];
      const view=window.pixeloopKit.frameSubject(bounds,{scale,direction,caption,...options});
      if(view.copy){
        // Text is in screen space, independent of camera magnification.
        // Use real line boxes, including font fallback, instead of counts.
        view.title=(text,options)=>headline(text,view.copy.box,{
          align:['top','bottom'].includes(view.copy.side)?'center':'left',...options});
      }
      return drawView(view,draw);
    };
    paint({...sample, ctx, W, H, fps, t:sample.frame / fps, K:window.pixeloopKit, rand, mark, label});
  };
}

export const storyInstructions = [
  '演示先露出主体，再让变化跟上旁白。p.reveal(i,总数,{from,to}) 按顺序给细节出场进度，i 从 0 开始，时间为全片秒数，默认跟本镜动作走。整组提前落稳，留出读图时间。跨镜保留同一物体的状态和标注归属，动作过程画出支撑和接触，避免各摆一个起止姿势。',
  'edit 给出镜内重点的整片帧号 at。peak 前收住陪衬，落点后保留结果。carry 延续同一主体，match 沿视线或轮廓衔接，cut 直接切换。needEarlierFrames 表示建议提前多少帧露出完整文字，不改总时长。',
  'bridge 是最需要关注的跨镜帧区间。先确认切换前最后清楚的一帧和切后第一个有用的画面。若光点、圆形或开口是视觉线索，可用 p.handoff("shot1").iris([x,y],draw) 从焦点展开下个场景。没有动机就直接切。',
  '让物体的轮廓自然带出下个场景时，先画出镜画面，再在两镜共用的绘制层用 p.handoff("shot1").reveal(u=>返回随进度扩大至全屏的Path2D,()=>画入镜Canvas,{rim:可选边光颜色,width:线宽})。文字放在遮罩外。标题用 p.headline(全文,[x,y,w,h],{serif:true,emphasis:"关键词",accent:"#ffd883"})，或 view.title(全文,同样的选项)。',
  '连续经过多个点用 const q=p.travel([[x0,y0],[x1,y1],[x2,y2]],{index:1})。q.x、q.y 为位置，q.angle 为弧度朝向。index 指定接触时经过的中间点，从 0 编号，via 可改为镜内经过点的整片秒数。省略第二参则按路程缓起缓停，速度峰值对齐关键姿态。碰撞、弹跳用受力动作。',
  '绘制代码只写一遍。首选直接提交 paint，已在会话工作区写入 JS 函数体则只传 source 文件路径，无需读回或复述整段代码。两者只选一个。无需安装依赖或自行编码视频。',
  '按已审分镜调用 pixeloop_save_stage，提交整片 paint 函数体。用原生 Canvas 画独特的主体轮廓、材质和有层次的环境，保持同一组造型和空间坐标。按动作需要决定景别。先让画面自身解释变化，文字仅做必要提示。让局部细节跟随主体发生、传递和停下。',
  '按 staging 里的焦点、参照物和明暗层次构图。轮廓先于纹理，先让视线抵达触发位置，表现实际接触、受力与余动。让动作影响周围环境，给结果留时间。小部件与受影响的对象要同时可见，回到全景仍能找到同一参照。连续场景不要固定挂着讲义、步骤编号或进度条。',
  'check.readText 是观众需要读完的原文。最迟在 atSeconds 前完整出现，保持可读到 throughSeconds（含该帧）。suggestEarlierBySeconds 提示可以提前多少秒亮出文字，别挤短动作。留字时允许环境继续变化，别遮住结果。',
  '在手机宽度 390px 下看不清的小变化，优先让主体占满安全区。需要保留全景时，绘完主体再用 K.illustration(ctx).inset([x,y,w,h],{avoid:[标题框,主体框],progress:0.95}) 放大局部。范围用固定的画布坐标，返回 null 时改用近景。自定义实体可用 K.light.relief(ctx,path,[x,y,w,h],底色,{finish:"matte",lift:4}) 统一轮廓光和阴影，path 为 Path2D。',
  '画实体可用 K.light。先画 ground(ctx,中心x,地面y,影子半宽,半高,离地距离)，再用 ctx.fillStyle=K.light.surface(ctx,x,y,w,h,底色,"metal") 填真实轮廓，材质可选 paper、matte、gloss、metal。圆面可用 K.light.round(ctx,x,y,半径,"#e06310",{roughness:.55,bump:.2})。影子随离地距离变淡，关键接触要落在同一地面。',
  '标题和动作同屏时给 p.compose 第三参传 {space:"auto"}。按整镜运动包围框留白，回调内用 view.title?.("短标题",{color:"#fff"})。若没有安全留白则 view.copy 为 null，必要原文应另找位置用 label 留足阅读时间。不要每帧用瞬时位置重新取景。',
  '小动作优先用 p.compose([动作全程框,参照物框],view=>{绘制并 mark})，框为固定的 [x,y,w,h]。自动按本镜景别与方向取景，view.point(x,y) 可定位屏幕标签。第三参可传 {progress:p.beat().lead,caption:true} 在准备期推近并预留字幕区。不要叠加其他跟拍。长文字可给 label 第七参传最大像素宽度，自动均衡换行。',
  '优先用 p.beat("shot2") 对齐动作时点。rise 从准备到关键姿态、settle 从关键姿态到结果，各自 0→1，progress 在这三个时刻是 0、0.5、1，lead 和 hold 对应前后留白。at 是关键姿态的整片秒数。两部件实际接触时刻用 contactAt，approach 和 departure 分别是接触前后的进度，碰撞音对齐 contactAt。局部镜头用 p.focus([x,y,w,h],()=>{绘制场景并 mark},倍率)，矩形用画布像素框住主体、参照物及动作全程。机位在关键变化期间保持稳定，label 始终用屏幕坐标。',
  '函数体直接使用 ctx,W,H,t(整片秒),frame,fps,K(pixeloopKit),shot(当前镜头 ID),u(镜内 0–1)。p("shot2",0.1,0.8) 在镜内区间线性从 0 到 1，之前 0、之后 1。state({x:0,r:1},{shot1:{x:5},shot2:{r:[2,0.1,0.8]}}) 返回插值后的数值，按镜继承，数组为 [目标,起始比例,结束比例]。rand(数字种子) 每次一致，禁止用实时随机数或上一帧缓存。',
  '首稿优先打磨开头、关键动作和结尾。按手机宽度 390 像素预估主文案的实际字高，过小先减字、放大。试改时用 pixeloop_inspect_editable 看动作前后和切点，一起提交整片审查。已交付作品的局部修改和正式退回仍按返工范围复验。',
  '粒子流、雨雪和水汽要跟踪一组可见粒子或传播前沿。不要用固定的覆盖范围代表粒子运动。',
  'mark(id,x,y,w,h) 在绘制时用当前坐标系框住实际可见的跟踪对象，左上角和尺寸，跟踪编号须与分镜相同。label(文字,x,y,字号,颜色,对齐) 用画布坐标和屏幕像素，默认居中，可选 left/right。所有可读字用 label，便于独立遮字核对。直接画整片，无需自行创建页面、画布、时间循环或时间线。',
  '主体跨镜时在两镜共用的绘制层调用 h=p.handoff("shot1")，传前一镜编号。h.draw(原框,目标框,()=>{按原框绘制一次并 mark},{lift:0}) 保持主体连续，可用 h.rect(原框,目标框) 给 p.focus 连续移镜。框为 [x,y,w,h]。h.leave、h.enter 只控制两侧陪衬层，别把主体淡出。时段自动避开结果、读字和下一动作。不同地点或主动离场可直接切镜。',
  '音效依据对应帧安排，按需求配乐或旁白。用现有工程完成自测、独立音画审查和导出，精确修订可用 pixeloop_patch_editable 修改 paint.js。',
].join('\n');

const clockShots = plan => plan.shots.map(({id,startFrame,endFrame}) => ({id,startFrame,endFrame}));
function cameraHints(plan,usePictures=true,directed=false){
  const edit=directed?pictureDirection(usePictures?plan:{...plan,pictures:[]})?.edit:undefined;
  return plan.shots.map((s,i)=>{
    const {travel}=s.actionContract?.track??{};
    const dir=travel&&travel.into===travel.out&&['left','right','up','down'].includes(travel.out)?travel.out:null;
    const scale=s.staging?.scale??(usePictures?plan.pictures?.find(p=>p.shotId===s.id)?.scale:undefined)??edit?.[i]?.scale;
    return [['wide','detail'].includes(scale)?scale:'medium',dir,!!s.check?.readText];
  });
}
const bridgeTimes = plan => shotHandoffs(plan).map(({shotId,fromFrame,cutFrame,toFrame})=>
  ({shotId,fromFrame,cutFrame,toFrame}));
const beatCues = plan => plan.shots.map(({actionContract:c,check,lesson,startFrame,endFrame}) => c?
  [c.beforeFrame,c.actionFrame,c.resultFrame,...(c.contactFrame!==undefined?[c.contactFrame]:[])]:
  check?.readText?[0,check.frame/2,check.frame]:lesson?
    [0,lessonFrame({startFrame,endFrame,lesson})-startFrame,endFrame-startFrame-1]:null);

// Older stages bind only the time base. New stages also bind action cues
// separately, so an editorial change does not invalidate the same timing.
export function stageClockId(plan) {
  return hash([plan.fps, clockShots(plan)]);
}

export function checkStageClock(html, plan) {
  const binding = html.match(/data-story-clock="([a-f0-9]+)"/u);
  if (!binding) return;
  // A recut changes derived handoffs too. Identify the underlying edit first.
  const clock = JSON.stringify(clockShots(plan));
  if (!html.includes(')(' + clock + ',' + plan.fps + ',') ||
      (binding[1] !== stageClockId(plan) && binding[1] !== plan.id &&
       !html.includes('(' + installStoryStage.toString() + ')(' + clock + ',' + plan.fps + ',' + storyClock.toString() + ',drawFilm);')))
    throw new Invalid('分镜已更新，请按最新分镜重新保存画面。', 409);
  const cues=html.match(/data-story-cues="([a-f0-9]+)"/u);
  if(cues&&(cues[1]!==hash(beatCues(plan))||!html.includes(',drawFilm,'+JSON.stringify(beatCues(plan))+',')))
    throw new Invalid('关键动作时点已更新，请按当前分镜重新保存画面。',409);
  const joins=html.match(/data-story-joins="([a-f0-9]+)"/u);
  const framing=html.match(/data-story-framing="([a-f0-9]+)"/u);
  const hints=cameraHints(plan,html.includes('data-story-pictures="1"'),html.includes('data-story-directed="1"'));
  if(framing&&(framing[1]!==hash(hints)||!html.includes(','+JSON.stringify(hints)+',')))
    throw new Invalid('取景方式已更新，请按当前分镜重新保存画面。',409);
  if(joins&&(joins[1]!==hash(bridgeTimes(plan))||!html.includes(','+JSON.stringify(bridgeTimes(plan))+');')))
    throw new Invalid('跨镜动作的可用时间已更新，请按当前分镜重新保存画面。',409);
}

export function stageFiles(plan, format, paint) {
  if (!plan?.goals || plan.review?.verdict !== 'proceed')
    throw new Invalid('请先完成当前分镜的独立审查。', 409);
  if (plan.duration !== format.duration || plan.fps !== format.fps)
    throw new Invalid('请先对齐分镜与工程的帧率、时长。', 409);
  if (typeof paint !== 'string' || !paint.trim() || Buffer.byteLength(paint) > 2_000_000)
    throw new Invalid('请提交完整的绘制函数体，最大 2 MB。');
  const code = 'function drawFilm({ctx,W,H,t,frame,fps,shot,u,p,state,mark,label,rand,K}) {\n' + paint + '\n}\n';
  // Syntax check only. The author code must never execute inside the host.
  try { new Script(code, {filename:'paint.js'}); }
  catch (error) { throw new Invalid('画面脚本语法错误 ' + error.stack.split('\n')[0] + ' ' + error.message); }
  return [{path:'index.html',content:stageHtml(plan,format)},{path:'paint.js',content:code}];
}

// A literal edit to paint.js can follow a timing adjustment. Only rebind
// a wrapper we can reconstruct byte for byte with its old cue table.
// User HTML, cuts, camera moves and transition changes require a new stage.
export function syncStageCues(html,plan,format){
  if(plan?.review?.verdict!=='proceed'||!plan.goals||format.scenePlan||
     plan.duration!==format.duration||plan.fps!==format.fps)return;
  const binding=html.match(/data-story-cues="([a-f0-9]+)"/u);
  if(!binding||binding[1]===hash(beatCues(plan)))return;
  const marker=',drawFilm,',end=','+focusFrame.toString();
  const start=html.lastIndexOf(marker),stop=html.lastIndexOf(end);
  if(start<0||stop<=start||stop-start>100000)return;
  let old;
  try{old=JSON.parse(html.slice(start+marker.length,stop));}catch{return;}
  if(!Array.isArray(old)||old.length!==plan.shots.length||
     old.some(row=>row!==null&&(!Array.isArray(row)||row.length>4||!row.every(Number.isFinite)))||
     hash(old)!==binding[1]||html!==stageHtml(plan,format,old))return;
  return stageHtml(plan,format);
}

function stageHtml(plan,format,cues=beatCues(plan)){
  const clock = clockShots(plan);
  const framing = cameraHints(plan,true,true);
  const joins = bridgeTimes(plan);
  const {width,height,fps} = format;
  const opening=JSON.stringify(plan.shots[0]?.opening?.line??'').replaceAll('<','\\u003c');
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<style>html,body{margin:0;overflow:hidden}#stage{position:relative;width:${width}px;height:${height}px}
canvas,#labels{position:absolute;inset:0}#labels{font:600 1em/1.25 system-ui,sans-serif}</style></head>
<body><main id="stage" data-story-clock="${stageClockId(plan)}" data-story-cues="${hash(cues)}" data-story-pictures="1" data-story-directed="1" data-story-framing="${hash(framing)}" data-story-joins="${hash(joins)}"><canvas width="${width}" height="${height}"></canvas><div id="labels"></div></main>
<script src="paint.js"></script><script>
(${installStoryStage.toString()})(${JSON.stringify(clock)},${fps},${storyClock.toString()},drawFilm,${JSON.stringify(cues)},${focusFrame.toString()},${observationTrack.toString()},${opening},${JSON.stringify(framing)},${JSON.stringify(joins)});
</script></body></html>`;
  return html;
}

// Sample the artwork separately from the readable overlay. The independent
// review also sees the final composite, including occlusions and labels.
export function sampleStoryCanvas(subject) {
  const source = document.querySelector('[data-story-clock] canvas');
  if (!source) return null;
  const [w,h]=source.width>=source.height?[128,72]:[72,128];
  const target = new OffscreenCanvas(w,h).getContext('2d');
  target.drawImage(source,0,0,w,h);
  const rgba=target.getImageData(0,0,w,h).data;
  const sample={image:btoa(String.fromCharCode(...rgba)),width:w};
  if(!subject)return sample;
  const r=window.pixeloopSubjectBounds?.()?.[subject];
  if(Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)&&r[2]>0&&r[3]>0){
    const [x,y,bw,bh]=r;
    const left=Math.max(0,Math.floor(x*w/source.width)),right=Math.min(w,Math.ceil((x+bw)*w/source.width));
    const top=Math.max(0,Math.floor(y*h/source.height)),bottom=Math.min(h,Math.ceil((y+bh)*h/source.height));
    if(left<right&&top<bottom)sample.box=[left,top,right,bottom];
  }
  return sample;
}

export function storySignals(samples, plan) {
  const changes = [];
  let previous,earlier;
  for (const {time,image,width=64,box} of samples) {
    const frame = Math.round(time * plan.fps);
    const shot = plan.shots.find(item => frame >= item.startFrame && frame < item.endFrame);
    if (!shot || !image) continue;
    const pixels = Buffer.from(image, 'base64');
    if(pixels.length!==4*(width===64?64*36:128*72)||![64,72,128].includes(width))continue;
    const same = previous?.shot === shot;
    if(previous&&frame<=previous.frame)continue;
    if (!same) changes.push({id:shot.id, samples:0, moving:0, peak:0});
    const row = changes.at(-1);
    row.samples++;
    // An isolated return can be an intentional impact accent. Give the
    // reviewer the three real images instead of inferring an error from it.
    if(same&&earlier?.shot===shot&&earlier.width===width&&previous.width===width&&
      frame===previous.frame+1&&previous.frame===earlier.frame+1){
      let transient=0,persistent=0;
      for(let i=0;i<pixels.length;i+=4){
        let change=0,remaining=0;
        for(let channel=i;channel<i+4;channel++){
          change=Math.max(change,Math.abs(previous.pixels[channel]-earlier.pixels[channel]));
          remaining=Math.max(remaining,Math.abs(pixels[channel]-earlier.pixels[channel]));
        }
        if(change>24&&remaining<=8)transient++;
        if(remaining>16)persistent++;
      }
      const fraction=+(transient*4/pixels.length).toFixed(4);
      if(transient>=8&&transient>persistent*4&&fraction>(row.transient?.fraction??0))
        row.transient={fraction,times:[earlier.frame,previous.frame,frame].map(n=>n/plan.fps)};
    }
    if (previous?.width===width) {
      const action=shot.actionContract;
      // Two local marked areas, not a bounding rectangle spanning the
      // entire journey. Unrelated movement in between must not count.
      const scoped=same&&action?.track&&box&&previous.box&&
        previous.frame>=shot.startFrame+action.beforeFrame&&frame<=shot.startFrame+action.resultFrame;
      let different=0,area=0,local=0;
      const inside=(r,x,y)=>x>=r[0]&&x<r[2]&&y>=r[1]&&y<r[3];
      for (let i = 0; i < pixels.length; i += 4) {
        const x=i/4%width,y=Math.floor(i/4/width);
        const tracked=scoped&&(inside(box,x,y)||inside(previous.box,x,y));
        if(tracked)area++;
        for (let channel = i; channel < i + 4; channel++) {
          if (Math.abs(previous.pixels[channel] - pixels[channel]) > 10) {
            different++;
            if(tracked)local++;
            break;
          }
        }
      }
      const fraction = +(4*different/pixels.length).toFixed(4);
      if (same) {
        if (different) row.moving++;
        row.peak = Math.max(row.peak, fraction);
        if(area){
          const region=(row.region??={pairs:0,changed:0,peak:0});
          region.pairs++;
          if(local>=Math.min(area,2))region.changed++;
          if(local/area>region.peak){
            region.peak=+(local/area).toFixed(4);
            region.times=[previous.frame/plan.fps,frame/plan.fps];
          }
        }
      } else if (frame === previous.frame + 1) row.cut = fraction;
    }
    earlier=previous;
    previous = {pixels,frame,shot,width,box};
  }
  return changes;
}

export function stageTimes(times, plan) {
  const frames = new Set(times.map(t => Math.round(t * plan.fps)));
  for (const shot of plan.shots) {
    const action=shot.actionContract;
    const last=shot.frames-1;
    const add=f=>frames.add(shot.startFrame+Math.round(f));
    add(0);add(last);
    if(action){
      const keys=[...new Set([action.beforeFrame,action.actionFrame,action.contactFrame,action.resultFrame])]
        .filter(Number.isInteger).sort((a,b)=>a-b);
      for(const [i,f] of keys.entries()){
        add(f);
        if(i)add((keys[i-1]+f)/2);
      }
      const impact=action.contactFrame??action.actionFrame;
      if(Number.isInteger(impact)&&impact>0&&impact<last){add(impact-1);add(impact+1);}
    }else{
      // Do not spend most of the sample budget on a deliberately held end.
      const active=shot.check?.throughFrame!==undefined?shot.check.frame:last;
      for(const u of [.22,.5,.78])add(u*active);
      if(active!==last){add(active);add(shot.check.throughFrame);}
    }
    // A very early result still needs samples from the rest of the shot.
    if((action?.resultFrame??shot.check?.frame??last)<4){
      for(const u of [.25,.5,.75])add(last*u);
    }
  }
  // Sparse four-to-eight second shots can otherwise leave gaps wider
  // than the quiet-window detector can trust. Fill only the widest gaps,
  // never spend frames inside an authored reading pause or across a cut.
  const gaps=[];
  function offer(left,right,shot){
    if(!shot||right-left<=Math.max(1,plan.fps*1.2))return;
    const mid=Math.round((left+right)/2);
    if(!plannedHold(shot,mid))gaps.push({left,right,mid,shot});
  }
  const sorted=[...frames].sort((a,b)=>a-b);
  for(let i=1;i<sorted.length;i++){
    const a=sorted[i-1],b=sorted[i];
    if(b-a>plan.fps*1.2)offer(a,b,plan.shots.find(s=>s.startFrame<=a&&b<s.endFrame));
  }
  for(let i=0;i<16&&gaps.length;i++){
    gaps.sort((a,b)=>(b.right-b.left)-(a.right-a.left)||a.left-b.left);
    const {left,right,mid,shot}=gaps.shift();
    frames.add(mid);
    offer(left,mid,shot);offer(mid,right,shot);
  }
  return [...frames].sort((a,b) => a-b).map(n => n/plan.fps);
}
