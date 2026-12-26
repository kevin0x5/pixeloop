import { Invalid } from './domain.mjs';
import { routeSubject, receivingSubject } from './composition-route.mjs';

export const sceneBlocks = Object.freeze({
  'data-reveal':{title:'逐项图表',kind:'chart',seconds:4,description:'数值逐项展开，留出时间读取最后一项。'},
  'item-reveal':{title:'逐项说明',kind:'list',seconds:4,description:'逐条出现，已出现的文本留在原处。'},
  'opposed-lanes':{title:'双轨反向循环',kind:'lanes',seconds:4,description:'两组卡片匀速反向滚动。'},
  'lift-release':{title:'抓取与释放',kind:'list',seconds:4,description:'双节臂抬起球体，松开后球体单独落下。'},
  'trigger-route':{title:'感应与分流',kind:'junction',seconds:5,description:'感应器触发换轨，物件进入托盘或架格。'},
  'receive-hold':{title:'接收特写',kind:'receiver',seconds:3,description:'跟住同一物件切入近景，展示停靠结果。'},
  'code-walkthrough':{title:'代码演进讲解',kind:'code',seconds:5,description:'带语法高亮与行级聚光的代码 Diff 演示。'},
  'terminal-demo':{title:'终端实操演示',kind:'terminal',seconds:4,description:'命令逐字键入与日志高亮输出。'},
  'architecture-flow':{title:'架构数据流图',kind:'flow',seconds:5,description:'自动拓扑节点连线与实时数据脉冲动画。'},
  '3d-sculpture':{title:'3D 品牌雕塑主视觉',kind:'stage3d',seconds:4,description:'本机硬件 WebGL2 光线步进 PBR 3D 雕塑（金属/折射玻璃/陶瓷/镀铬），自动跟随品牌色。'},
  '3d-model-studio':{title:'3D 模型 PBR 棚拍台',kind:'model3d',seconds:4,description:'零依赖 Binary glTF 2.0 (.glb) 3D 模型棚拍渲染台，支持 360° 运镜与透明导出。'},
  '3d-device-showcase':{title:'3D 透视设备展台',kind:'device3d',seconds:4,description:'带动态扫光与地面投影的 3D 浮空产品/界面展示台。'},
  '3d-iso-chart':{title:'3D 等距立体数据图',kind:'iso3d',seconds:4,description:'三面受光立体柱状图，适合核心增长指标发布。'},
  '3d-arch-stack':{title:'3D 立体分层架构',kind:'stack3d',seconds:5,description:'等距半透明玻璃架构分层展开与数据总线。'},
  '25d-parallax-world':{title:'2.5D 多平面视差场景',kind:'parallax25d',seconds:5,description:'纯代码四层景深视差艺术世界，支持 4K 视频与可交互滚动视差微站双输出。'},
  'math-explainer':{title:'数学微积分动态推演',kind:'explainer',seconds:5,description:'零依赖高精度坐标系、曲线绘制、黎曼积分着色与实时切线斜率读数。'},
  'neural-explainer':{title:'神经网络前向脉冲图解',kind:'explainer',seconds:5,description:'多层神经元拓扑与实时发光前向传播脉冲动画，适合科普与技术讲解。'},
  'ad-hook':{title:'广告黄金 3 秒钩子',kind:'adhook',seconds:3,description:'强反差痛点标题 + 核心数字卡，专为信息流前 3 秒留存优化。'},
  'ad-offer':{title:'电商大促价格锚点',kind:'adoffer',seconds:4,description:'原价划线对比 + 弹簧首发价与核心权益标签，适配竖屏安全区。'},
  'ad-proof':{title:'口碑证言与评分背书',kind:'adproof',seconds:4,description:'高定五星评分、增长数字与客户证言卡片。'},
  'ad-cta':{title:'转化收口与纯代码二维码',kind:'adcta',seconds:3,description:'品牌行动按钮 + 零外部依赖纯代码矢量二维码收口卡。'},
});

export function instantiateBlock(blockId,sceneId,fps,fields={}){
  if(!Object.hasOwn(sceneBlocks,blockId))throw new Invalid('找不到所选动效片段。');
  const {title,kind,seconds}=sceneBlocks[blockId];
  const allowed=new Set(['title','frames','lines','values','entry','lanes','code','terminal','flow','stage3d','model3d','device3d','iso3d','stack3d','parallax25d','explainer','adhook','adoffer','adproof','adcta','asset']);
  if(kind==='junction'||kind==='receiver'){
    if(!fields||typeof fields!=='object'||Array.isArray(fields)||Object.keys(fields).some(key=>!['title','frames','lines','route'].includes(key)))
      throw new Invalid('此动作片段可指定标题、帧数、名称和物件参数。');
    const frames=fields.frames??seconds*fps;
    const scene={id:sceneId,title:fields.title??title,layout:kind,motion:'hold',blockId,frames};
    if(fields.route?.fixture!==undefined){
      if(!['tray','shelf'].includes(fields.route.fixture))throw new Invalid('请选择接收托盘或双层架格。');
      scene.receiverFixture=fields.route.fixture;
    }
    const destination=scene.receiverFixture==='shelf'?'接收架':'接收托盘';
    if(kind==='receiver')return {...scene,lines:fields.lines??[destination],...receivingSubject(fields.route??{})};
    return {...scene,lines:fields.lines??['感应器',destination,'直行出口'],transition:'cut',objects:[routeSubject(fields.route??{},frames)]};
  }
  if(!fields||typeof fields!=='object'||Array.isArray(fields)||Object.keys(fields).some(key=>!allowed.has(key)))
    throw new Invalid('片段可填写标题、时长、显示内容和动效参数。');
  if(blockId==='lift-release'){
    const frames=fields.frames??Math.max(6,seconds*fps);
    if(!Number.isInteger(frames)||frames<6)throw new Invalid('抓放动作至少需要六帧。');
    const at=p=>Math.min(frames-1,Math.round((frames-1)*p));
    const grip=at(.18),lift=at(.55),drop=at(.86);
    return {id:sceneId,title,frames,layout:kind,motion:'hold',transition:'cut',...fields,blockId,objects:[
      {id:'lift-arm',kind:'joint',label:'夹臂',color:'#74c8b2',x:.68,y:.49,size:.16,
        joint:{upper:.25,lower:.21,bend:1,tip:{x:.75,y:.67,keyframes:[
          {frame:grip,x:.75,y:.67,timing:'hold'},{frame:lift,x:.83,y:.35,timing:'stop'}]},
          supports:[{from:0,through:grip}]}},
      {id:'lift-prop',kind:'ball',label:'球体',color:'#ecaa55',x:.75,y:.67,size:.075,
        holds:[{joint:'lift-arm',from:grip,through:lift}],keyframes:[{frame:drop,x:.85,y:.77,timing:'impact'}]},
    ]};
  }
  const defaults=kind==='chart'
    ? {values:[{label:'项目一',value:24},{label:'项目二',value:48},{label:'项目三',value:72}]}
    : kind==='code'
      ? {code:{filename:'render.mjs',language:'js',before:'for (const frame of frames) {\n  await capture(frame);\n}',source:'// 并行渲染分片\nawait Promise.all(\n  shards.map(shard => captureShard(shard))\n);',highlights:[2,3]}}
    : kind==='terminal'
      ? {terminal:{prompt:'$',command:'pixeloop render --workers auto --quality standard',output:['▸ 静态 Linter 检查通过 (12 ms)','▸ 启动 4 路暖池 Worker 并行分片渲染…','✓ 300 帧 1080p 导出完成 · 9.4 秒'],highlight:2}}
    : kind==='flow'
      ? {flow:{nodes:[{id:'brief',label:'简报/资料',sub:'PDF·截图·音频'},{id:'agent',label:'编排与取证',sub:'Lint + 自测'},{id:'pool',label:'并行渲染',sub:'多路 Chromium'},{id:'mp4',label:'多格式交付',sub:'MP4·GIF·OTIO'}],edges:[{from:'brief',to:'agent'},{from:'agent',to:'pool'},{from:'pool',to:'mp4'}]}}
    : kind==='stage3d'
      ? {stage3d:{shape:'knot',material:'glass',kicker:'PIXELOOP · NATIVE 3D',subtitle:'WebGL2 光线步进折射玻璃雕塑，ACES 电影色调自动联动品牌主色。',speed:1}}
    : kind==='model3d'
      ? {model3d:{kicker:'PIXELOOP · GLB PBR STUDIO',subtitle:'转动模型，观察不同角度下的材质和光影。',yawStart:-0.5,yawEnd:1.15,pitch:0.28,zoom:1.08}}
    : kind==='device3d'
      ? {device3d:{badge:'3D PRODUCT STAGE',subtitle:'让高光沿边缘移动，展示产品的轮廓。',metrics:[{label:'视角',value:'透视'},{label:'光线',value:'移动高光'}],tilt:-14}}
    : kind==='iso3d'
      ? {iso3d:{subtitle:'关键指标立体对比',items:[{label:'Q1',value:36,unit:'%'},{label:'Q2',value:58,unit:'%'},{label:'Q3',value:84,unit:'%'},{label:'Q4',value:118,unit:'%'}]}}
    : kind==='stack3d'
      ? {stack3d:{subtitle:'四层本地闭环架构',layers:[{label:'交付输出',sub:'MP4 · 2× PNG · 套图 · OTIO'},{label:'自愈验收',sub:'静态 Lint · 五维体检 · 锁帧返工'},{label:'渲染内核',sub:'Warm Chromium · WebGL2 3D · FFmpeg'},{label:'创作协议',sub:'Desktop Studio · CLI · stdio/HTTP MCP'}]}}
    : kind==='parallax25d'
      ? {parallax25d:{world:'alpine',kicker:'2.5D MULTI-PLANE PARALLAX',subtitle:'四层景深矢量视差引擎，同一工程直出 4K 视频与可交互滚动微站。'}}
    : blockId==='neural-explainer'
      ? {explainer:{mode:'neural',kicker:'NEURAL FORWARD PASS',steps:['输入层编码特征向量','隐藏层加权激活传播','输出层收敛至目标概率分布'],layers:[3,5,5,2],labels:['Input','Hidden 1','Hidden 2','Output']}}
    : kind==='explainer'
      ? {explainer:{mode:'calculus',kicker:'CALCULUS VISUALIZED',formula:'f(x) = 0.35x² − 0.15x + 0.5',steps:['构建高精度笛卡尔坐标系与网格','平滑绘制函数曲线并着色积分面积','动态追踪切点与实时导数斜率 f′(x)']}}
    : kind==='adhook'
      ? {adhook:{kicker:'FEATURED LAUNCH',badge:'3 秒抓眼球',metric:'3×',metricLabel:'点击率跃升',subtitle:'直击用户核心痛点，第一帧建立高辨识度'}}
    : kind==='adoffer'
      ? {adoffer:{badge:'限时首发直降',productName:'旗舰新品',originalPrice:'¥1,299',salePrice:'¥799',perks:['顺丰包邮','30天无忧退换','赠首发礼盒']}}
    : kind==='adproof'
      ? {adproof:{rating:5,metric:'99.4%',metricLabel:'真实用户好评',quote:'交付效率直接提升 3 倍，每一帧画质都经得起放大检视。',author:'品牌增长负责人'}}
    : kind==='adcta'
      ? {adcta:{kicker:'START TODAY',button:'立即体验',subline:'查看活动详情与参与方式',url:''}}
    : kind==='list'?{lines:['起点','变化','结果']}:{lanes:{top:['准备','输入','转换'],bottom:['检查','输出','完成'],cycles:1}};
  return {id:sceneId,title,frames:seconds*fps,layout:kind,motion:['lanes','code','terminal','flow','stage3d','model3d','device3d','iso3d','stack3d','parallax25d','explainer','adhook','adoffer','adproof','adcta'].includes(kind)?'hold':'stagger',
    transition:'cut',...defaults,...fields,blockId};
}

export function compileLanes(value){
  const validRow=row=>Array.isArray(row)&&row.length>=2&&row.length<=5&&
    row.every(text=>typeof text==='string'&&text.trim()&&text.length<=28);
  if(!value||Object.keys(value).some(key=>!['top','bottom','cycles'].includes(key))||
    !validRow(value.top)||!validRow(value.bottom)||!Number.isFinite(value.cycles)||value.cycles<.25||value.cycles>4)
    throw new Invalid('双轨各需 2–5 条短卡片，滚动周期数须在 0.25–4 之间。');
  return {top:value.top.map(text=>text.trim()),bottom:value.bottom.map(text=>text.trim()),cycles:value.cycles};
}
