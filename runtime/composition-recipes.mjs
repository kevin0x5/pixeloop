import { motionBlocks } from './composition-motion-blocks.mjs';
import { materialStrikes } from './material-strikes.mjs';

const recipes={
  ...motionBlocks,
  'material-strikes':materialStrikes,
  'trigger-route':{
    terms:['改道','分流','转辙','道岔','分拣','分岔','支路','接收托盘','感应器','传送带','绕行','换轨','diverter','routing'],
    title:'感应、改道、停靠',use:'分拣机构、路线选择、离散事件与可见结果。',duration:5,
    before:'画面直接切到出口，观众看不到哪个物件触发了哪条路线。',
    after:'物件先穿过探头，拨杆随后转向，再经过岔口。直行出口保持敞开，支路托盘在物件停稳时扣合。',
    nativeUsage:'用 pixeloop_insert_block 插入 trigger-route。fields.lines 依次为感应器、接收支路、直行出口。fields.route 可指定 subjectId、label、kind（book、parcel、ball）、color、direction（left/right）、branch（upper/lower）、triggerFrame、switchFrames、arrivalFrame。fixture 可选 tray（带侧挡托盘）或 shelf（双层支架，邻格留空）。四个可编辑位姿依次对应感应点、岔口、进入支路、停稳。后镜可插入 receive-hold，沿用装置、物件编号、名称、造型和颜色，用 route.continueFrom 指向上镜编号。',
    test:'静音、隐去文字连续看：触发前拨杆保持直行，物件在拨杆换向后到达岔口，只进入选定出口。比较到站帧与托盘特写首帧的物件轮廓和落点。',
  },
  'prop-handoff':{
    terms:['道具','传球','交接','传递','传给','换手','遮挡','接力','递物','handoff'],
    title:'道具交接',use:'带球换手、接力、递物。',duration:4,
    before:'接手者与持有者在同一条轮廓线上，小道具在交接时被身体盖住。',
    after:'把两个身体错开，先让后手接近道具，再让前手松开。接手者沿一条可追踪的方向离开。',
    beats:[{at:0.5,show:'先给道具与前手的同框'},{at:2,show:'两手够到道具，接手过程有清晰背景'},{at:3.5,show:'新持有者带着道具离开'}],
    test:'用短片连续看交接，确认道具的归属变化。主体框只能说明位置，需要核对实际遮挡。',
    nativeUsage:'结构化镜头可插入 lift-release，调整关节 tip 关键帧、支撑区间及球体 holds。自由画面可调用 window.pixeloopJoint(root,goal,upper,lower,bend)，所有长度与坐标取同一单位，读取 elbow 和 tip 绘制自己的手脚。',
  },
  'product-result':{
    terms:['结账','初始状态','点击','按钮','触发','功能','操作','结果','product'],
    title:'操作与结果',use:'产品演示、品牌短片、功能教程。',duration:4,
    nativeUsage:'用原生 operation 布局写入 subject、before、action、after。用 phase=full 在一镜内展示输入、控件按下及结果，或用 before/action/after 分镜。真实截图提供 scene.asset、operation.region 和 operation.resultAsset，并可用 resultRegion 检验结果区。无截图则生成带交互示意标识的演示。',
    before:'按钮和结论同时出现，用户看不出发生了什么。',
    after:'先露出初始状态，再跟着一个操作改变画面，停住展示变化结果。',
    beats:[{at:0.5,show:'初始状态和当前操作目标'},{at:1.5,show:'指针、手或输入触发变化'},{at:3,show:'结果停留，品牌色和已确认事实保持一致'}],
    test:'关闭旁白，在 390 像素宽回看。观众应能复述刚做了什么、发生了什么。',
  },
  'narrated-reveal':{
    terms:['旁白','讲解','旁音','音画','解说','发声','字幕跟','中文科普','narration'],
    title:'旁白带出画面',use:'中文科普、双语介绍、品牌讲解。',duration:4,
    before:'先固定切点，再把尾句加速塞进剩余空位。',
    after:'先测实际发声，把关键词对应的变化对准发声时点。余量不足时调整镜头长度或删重复句。',
    beats:[{at:0.5,show:'给主题物件留出建立时间'},{at:1.5,show:'关键词与对应的画面变化同拍'},{at:3,show:'结论可读，字幕和旁白保留原语气'}],
    test:'量发声范围和停顿，再听一次切点附近，避免把音轨容器长度当成发声长度。',
  },
  'cue-and-tail':{
    terms:['鼓组','拟音','音效','尾音','收声','卡点','乐谱','拟声','foley'],
    title:'事件绑音与片尾收声',use:'拟音、节奏点、鼓组循环和片尾。',duration:3,
    before:'事件同时填 frame 和 cue，尾音结束在成片之后。',
    after:'动作走同一命名 cue。最后一声的长度使用总帧数减起点计算。',
    score:{fps:30,cues:[{id:'latch',frame:27}],
      events:[{kind:'click',cue:'latch',lengthFrames:6,material:'wood'},
        {kind:'chime',frame:84,lengthFrames:6,pitch:88,material:'glass'}]},
    test:'检查生成的声音事件实际落在第 27 和 84 帧，最后一个事件到第 90 帧结束。',
  },
};

const commonTerms=new Set(['出现','保留','结果','功能','循环']);

const nativeClips={'stay-reveal':['data-reveal','item-reveal'],'opposed-lanes':['opposed-lanes'],'prop-handoff':['lift-release'],
  'trigger-route':['trigger-route','receive-hold']};
const list=()=>Object.entries(recipes).map(([id,{title,use,code,score}])=>({
  id,title,use,kind:code?'motion':score?'score':'staging',...(nativeClips[id]&&{nativeClips:nativeClips[id]}),
}));

export function compositionRecipe(id,query){
  if(id!==undefined){
    if(!Object.hasOwn(recipes,id))return null;
    const {terms,...recipe}=recipes[id];
    return {id,...recipe,...(nativeClips[id]&&{nativeClips:nativeClips[id]})};
  }
  if(!query)return {recipes:list()};
  const text=query.normalize('NFKC').toLowerCase().trim().slice(0,280);
  const matches=list().map(item=>{
    const matched=recipes[item.id].terms.filter(term=>text.includes(term));
    return {...item,matched,rank:matched.reduce((score,term)=>score+(commonTerms.has(term)?.5:Math.min(term.length,4)),0)};
  }).filter(item=>item.rank>=2).sort((a,b)=>b.rank-a.rank);
  return {query:text,matches:matches.slice(0,2).map(({rank,...item})=>item)};
}
