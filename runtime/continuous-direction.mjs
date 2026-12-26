import { readPresentation } from './presentation.mjs';
import { rigidShots } from './rigid-study.mjs';
import { transferShots } from './transfer-study.mjs';
import { Invalid } from './domain.mjs';

// The picture lives on an absolute phase axis. Independent shots only
// select intervals of it, so a cut or a random seek needs no previous draw.
export const subjects = ['spectrum','pour','transcription','process','transfer','rigid','metrics','records'];
export const operations = ['collect','filter','settle','store','grow','sort'];
export const impacts = Object.freeze([.344,.438,.723,.784]);

export function readContinuous(scene) {
  const c=scene.continuous;
  if(scene.layout!=='continuous' && c===undefined)return;
  if(scene.layout!=='continuous'||!c||!subjects.includes(c.motif)||scene.asset||scene.objects?.length||
     scene.values?.length||(scene.lines?.length??0)>1||scene.motion==='stagger'||
     Object.keys(c).some(k=>!['motif','from','to','clean','example','steps','material','transfer','rigid','presentation'].includes(k))||
     c.clean!==undefined&&typeof c.clean!=='boolean'||
     c.example!==undefined&&(c.motif!=='transcription'||typeof c.example!=='string'||![...c.example.trim()].length||[...c.example].length>10))
    throw new Invalid('连续演示需要支持的主题和至多一行说明。图片和物件请用独立镜头。');
  const {motif,from=0,to=1,clean=false,example,steps,material}=c;
  const presentation=readPresentation(c);
  const r=c.rigid;
  if(motif==='rigid'?(!r||!['row','tower'].includes(r.arrangement)||!Number.isInteger(r.count)||
    r.count<3||r.count>(r.arrangement==='row'?9:5)||
    r.direction!==undefined&&!['left','right'].includes(r.direction)||
    Object.keys(r).some(k=>!['arrangement','count','direction'].includes(k))):r!==undefined)
    throw new Invalid('斜坡碰撞需要一排 3–9 块骨牌或一摞 3–5 块积木。');
  const t=c.transfer;
  if(motif==='transfer'?(!t||!Number.isInteger(t.count)||t.count<2||t.count>7||
    !['line','fork'].includes(t.arrangement)||t.arrangement==='fork'&&t.count!==3||
    !['puck','ball'].includes(t.shape)||t.direction!==undefined&&!['auto','left','right','up','down'].includes(t.direction)||
    Object.keys(t).some(k=>!['count','arrangement','shape','direction'].includes(k))):t!==undefined)
    throw new Invalid('平面碰撞需要 2–7 个球或圆片，对称分开时需要 3 个。');
  if(material!==undefined&&(motif!=='process'||!['water','grain'].includes(material)))
    throw new Invalid('流程物料请选择水流或颗粒。');
  if(motif==='process'?(!Array.isArray(steps)||steps.length<2||steps.length>8||
    steps.some((part,i)=>!operations.includes(part)||(['grow','sort'].includes(part)&&i!==steps.length-1))):steps!==undefined)
    throw new Invalid('流程演示需要 2–8 个有效步骤。生长或分流只能作为结果。');
  if(!Number.isFinite(from)||!Number.isFinite(to)||from<0||to>1||to<=from)
    throw new Invalid('演示区间须在 0 和 1 之间，终点晚于起点。');
  return {motif,from,to,clean,...(presentation&&{presentation}),...(example&&{example}),...(steps&&{steps}),...(material&&{material}),...(t&&{transfer:{...t}}),...(r&&{rigid:{...r}})};
}

// Return the actual integer frame for a drawing event, including edits
// to the duration of an individual shot or the length of its final hold.
export function phaseFrame(shot,phase) {
  const c=shot?.continuous;
  if(!c||!Number.isFinite(phase)||phase<c.from||phase>c.to||c.to<=c.from)return;
  const span=shot.frames-Math.max(1,shot.holdFrames??0);
  return shot.startFrame+Math.round(span*(phase-c.from)/(c.to-c.from));
}

export function followContinuousSound(event,scenes,fps){
  const i=scenes.findIndex(s=>s.id===event.sceneId);
  const frame=phaseFrame(scenes[i],event.phase);
  if(!Number.isInteger(frame))return event;
  const aligned={...event,frame,at:frame/fps};
  if(!Number.isFinite(event.untilPhase))return aligned;
  // Stop the sound on the last reachable frame of the same performance.
  let last=frame;
  for(let j=i;j<scenes.length;j++){
    const s=scenes[j],c=s.continuous;
    if(!c||c.motif!==scenes[i].continuous.motif||j>i&&c.from!==scenes[j-1].continuous.to)break;
    last=phaseFrame(s,Math.min(c.to,event.untilPhase))??last;
    if(c.to>=event.untilPhase)break;
  }
  return {...aligned,duration:Math.max(1,last-frame)/fps};
}

function theme(title,brief) {
  const words=title+' '+brief;
  if(/纯文字|只用文字|文字为主|不要|不需要|禁止|别用|不使用|避免|去掉|参考图|实拍|写实|三维|3D|代码|对比|价格|图表|分镜|字幕稿|广告投放|电商|(?:[0-9]+[元%％])|http/iu.test(words))return;
  if(/棱镜/u.test(words)&&/(?:色散|白光|彩色光谱|七色光)/u.test(brief)&&!/反射镜|合成白光|逆向|再次合成|还原|多个|两块|第二|激光|全反射/u.test(words))return 'spectrum';
  if(/咖啡/u.test(words)&&/手冲|滤杯|滴滤/u.test(brief)&&/注水|热水|滴落|落入|滴入|冲泡|萃取/u.test(brief)&&!/冰|研磨|奶|拉花|烘焙|意式|黑夜|夜晚/u.test(words))return 'pour';
  if(/语音转(?:文字|文本)|语音识别|语音转写/u.test(words)&&/识别|特征|采集|声波|转写/u.test(brief)&&!/翻译|合成语音|声纹|转语音|字幕时间轴|录音文件/u.test(words))return 'transcription';
}

const cues={
  spectrum:[[.205,'shimmer','入射',.25],[.494,'chime','出射',.35],[.82,'resolve','光谱展开',.24]],
  pour:[[.118,'pour','注水',.23],...impacts.map((at,i)=>[at,'droplet','滴落',i===0?.42:.32]),
    [.494,'pour','细流',.18],[.88,'resolve','余韵',.2]].sort((a,b)=>a[0]-b[0]),
  transcription:[[.075,'tick','采集',.23],[.31,'shimmer','特征展开',.25],[.555,'click','对齐',.26],[.79,'chime','输出',.28]],
};

// Only infer a diagram from explicit, short process steps. An unknown
// operation keeps the entire brief on the labelled diagram path.
function diagram(d) {
  const labels=d.points;
  if(d.topic!=='explain'||d.cta||labels.length<2||labels.length>8||d.duration<labels.length*1.4||
    !/流程|步骤|→/u.test(d.raw)||!/水|雨|液体|灌溉|颗粒|物料|分拣/u.test(d.hero+d.raw)||
    /循环|分支|逆向|回流|关闭|停止|失败|干涸|不足|没有|不|无|纯文字|只用文字|实拍|写实|对比|品牌|广告|客户|价格|https?:/u.test(d.raw))return;
  const rules=[
    [/灌溉|发芽|生长|浇灌/u,'grow'],[/沉淀|沉降/u,'settle'],
    [/过滤|筛分|滤网|去杂|除杂/u,'filter'],[/储存|入库|蓄水|储水|水箱|水池|存储/u,'store'],
    [/分拣|分流|分选/u,'sort'],[/汇集|收集|采集|集水|入料|进料/u,'collect'],
  ];
  const steps=labels.map(label=>{
    const matches=rules.filter(([pattern])=>pattern.test(label));
    if(matches.length===1&&[...label].length<=11)return matches[0][1];
  });
  if(steps.includes(undefined)||steps.slice(0,-1).some(s=>s==='grow'||s==='sort'))return;
  const n=steps.length;
  const material=/颗粒|物料|分拣|筛分/u.test(d.hero+d.raw)?'grain':'water';
  if(material==='grain'&&steps.some(type=>type==='grow'||type==='settle'))return;
  return labels.map((title,i)=>{
    const from=i/n,to=(i+1)/n;
    const kind=steps[i]==='grow'?'resolve':steps[i]==='store'?'chime':i?'tick':'shimmer';
    return {role:i===0?'opening':i===n-1?'closing':'detail',energy:3,
      action:i?labels[i-1]+' → '+title:title,sounds:[[(i+.29)/n,kind,title,.22]],
      scene:{layout:'continuous',title,lines:title===d.hero?[]:[d.hero],motion:'hold',continuous:{motif:'process',from,to,steps,material}}};
  });
}

export function continuousShots(d) {
  if(d.duration<2||d.duration>20||d.facts.length||
     d.raw.length>130||d.topic==='interface'||d.topic==='developer'||d.topic==='structure'||d.topic==='data')return;
  const motion=rigidShots(d)??transferShots(d);
  if(motion)return motion;
  if(d.duration<5||[...d.hero].length>12)return;
  const motif=theme(d.hero,d.raw);
  const style=motif==='pour'?'linen':motif==='spectrum'?'graphite':'precision';
  if(d.style!=='studio'&&d.style!==style)return;
  if(!motif)return diagram(d);
  if([...d.cta].length>12)return;
  const clean=/无字(?:$|[，,。\s])|无文字|无标题|只拍|无文案|不加字/u.test(d.raw);
  const example=motif==='transcription'?d.raw.match(/(?:示例|例句|识别出|说出|输出)[：: ]*[「“"]([^」”"\n]{1,10})[」”"]/u)?.[1]:null;
  // Phase, editable heading, optional line and the visible action.
  const rows={
    spectrum:[
      [0,d.hero,'','白光沿入射方向抵达棱镜'],
      [.255,'在玻璃中转弯','不同颜色的光，折射角不同','跟随光束穿过玻璃，在第二个界面折射'],
      [.61,'白光里的颜色','紫光比红光偏折得更多','保留入射光路，拉开出射光谱'],
    ],
    pour:[
      [0,d.hero,'','注水，咖啡粉表面逐渐湿润'],
      [.265,'第一滴','','推近滤杯下缘，液滴先延伸再脱落'],
      [.55,'落入杯中','','细流注入，液面升高，涟漪向外扩散'],
      [.8,d.cta||d.hero,'','水流停下，拉回全景，杯口升起热气'],
    ],
    transcription:[
      [0,d.hero,'声音采集','显示随时间展开的声波'],
      [.24,'提取特征','把声音分成短片段','从波形分段过渡到频带示意'],
      [.49,'识别语音','从声音里寻找字词','聚合频带，依次对齐候选字形'],
      [.735,'输出文字',example?'识别示意':'示例','让分散的字形在同一行落定'],
    ],
  }[motif];
  if(motif!=='pour'&&d.cta)rows.at(-1)[1]=d.cta;
  return rows.map(([from,title,line,action],i)=>{
    const to=rows[i+1]?.[0]??1;
    return {role:!i?'opening':to===1?'closing':'detail',action,energy:3,
      sounds:cues[motif].filter(([p])=>p>=from&&p<to),
      scene:{layout:'continuous',title,lines:!clean&&line?[line]:[],motion:'hold',
        continuous:{motif,from,to,...(clean&&{clean}),...(example&&{example})}}};
  });
}
