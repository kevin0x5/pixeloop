// First-party production recipes. Graphics and optional sound use Pixeloop's existing generators.
const catalog = [
  {
    id:'product-pitch', version:1, name:'产品卖点短片', category:'广告',
    description:'先点明使用场景，再讲一个卖点，最后保留指定的行动语。',
    duration:8, palette:'ember', soundtrack:'none', closingLabel:'片尾行动语', suppressCaptions:true,
    briefHint:'写明产品、使用场景、已核实的功能或卖点。',
    sample:{title:'一键整理桌面', brief:'介绍一个虚构的桌面整理工具。文件散乱时，可以按类型整理到文件夹。只展示这一项功能，不声称节省了多少时间。', closingLine:'试试按类型整理'},
    beats:[
      {name:'使用场景',motif:'grid',weight:2,criterion:'开头给出具体使用场景和待解决的问题。'},
      {name:'一个卖点',motif:'bars',weight:3,criterion:'只解释用户提供的一项功能，不新增效果数据、认证或承诺。'},
      {name:'行动语',motif:'orbit',weight:2,criterion:'片尾保留用户提交的行动语，从片尾开始持续展示。'},
    ],
    review:'观众能从场景过渡到一个明确的卖点。事实和承诺必须来自简报，用户给出的行动语逐字保留。',
  },
  {
    id:'process-explainer', version:1, name:'流程讲解', category:'知识讲解',
    description:'按顺序讲清步骤，以及观众如何判断操作完成。',
    duration:8, palette:'tide', soundtrack:'none',
    briefHint:'写明谁来操作、两三个关键步骤，以及完成时看到什么。',
    sample:{title:'两步观察窗边日照', brief:'给新手一段指南。先选定一个观察位置，然后在上午和下午分别记录光照方向。最后说明两次记录都填完就可以对照。'},
    beats:[
      {name:'说明目标',motif:'grid',weight:2,criterion:'交代观众、起点和要完成的动作。'},
      {name:'按序演示',motif:'signal',weight:4,criterion:'按简报顺序说清动作，让相邻步骤能够区分。'},
      {name:'完成判据',motif:'bars',weight:2,criterion:'末镜给一个可观察的完成条件。'},
    ],
    review:'步骤顺序、动作对象和完成判据与简报吻合。',
  },
  {
    id:'event-notice', version:1, name:'活动预告', category:'宣传',
    description:'让观众迅速知道活动主题、亮点和已确认的参与信息。',
    duration:8, palette:'cobalt', soundtrack:'none', closingLabel:'已确认的时间或参与方式',
    briefHint:'写明活动主题、内容亮点，以及已确认的时间和地点。',
    sample:{title:'周末纸上植物展', brief:'为虚构的纸上植物小展制作预告，内容包括植物剪影和手绘标本。以简报与片尾填写的资料为准。', closingLine:'周六 14:00 · 社区阅览室'},
    beats:[
      {name:'活动主题',motif:'orbit',weight:2,criterion:'片头说清是什么活动。'},
      {name:'内容亮点',motif:'grid',weight:3,criterion:'使用简报提供的亮点，避免臆造嘉宾、票价与报名条件。'},
      {name:'参与信息',motif:'signal',weight:3,criterion:'片尾逐字展示用户确认的信息，保证可读。'},
    ],
    review:'活动主题可识别，末镜保留已确认的参与信息。地点、时间、价格或嘉宾按用户给出的字面事实处理。',
  },
  {
    id:'geometric-story', version:1, name:'几何概念动画', category:'动画',
    description:'用抽象图形表达一个状态变化，适合科普比喻和短转场。',
    duration:6, palette:'cobalt', soundtrack:'none',
    briefHint:'给出起始状态、变化原因和最终状态。选简单的几何意象。',
    sample:{title:'一粒光的旅程', brief:'用抽象图形讲一粒光从中心出发，经过波动，最后成为稳定的节律。字幕只写观众需要理解的变化。'},
    beats:[
      {name:'建立状态',motif:'orbit',weight:2,criterion:'建立图形意象和初始状态。'},
      {name:'发生变化',motif:'signal',weight:3,criterion:'让运动强度的变化对应叙事转折。'},
      {name:'落到结果',motif:'grid',weight:2,criterion:'用相对稳定的后段让观众辨认结果。'},
    ],
    review:'初始状态、变化和结果一脉相承。用几何图形和字幕表达抽象概念。',
  },
  {
    id:'abstract-mv', version:1, name:'抽象音乐短片', category:'音乐',
    description:'用三段图形动作构成乐段感，可用合成配乐或上传已授权的音轨。',
    duration:9, palette:'dusk', soundtrack:'pulse', audioRequired:true,
    briefHint:'描述音乐气质、图形意象与段落节奏。',
    sample:{title:'回声织线', brief:'做一段安静的电子乐视觉短片。细线开场，中段逐步扩张，尾段缓慢收束。字幕留空或只使用简短段落名。'},
    beats:[
      {name:'引子',motif:'signal',weight:2,criterion:'用简洁运动建立图形与氛围。'},
      {name:'展开',motif:'orbit',weight:4,criterion:'让画面运动相对引子有可辨认的变化。'},
      {name:'尾声',motif:'bars',weight:2,criterion:'让后段图形平稳收束。'},
    ],
    review:'检查图形按引子、展开和尾声发展，并有有效音轨。当前只核对音轨与总时长，不能以证据推断拍点同步。',
  },
  {
    id:'feature-workflow', version:1, name:'功能流程演示', category:'产品演示',
    description:'交代输入、操作与结果，用原创流程图显示当前所在步骤。',
    duration:9, palette:'cobalt', soundtrack:'none', closingLabel:'已确认的结果',
    layout:'steps',
    briefHint:'写明用户拿到什么输入、做了什么，最后实际得到什么。',
    sample:{title:'整理一份会议速记',brief:'演示虚构的速记整理工具：先输入未整理的会议记录，然后提取待办；只展示分组，不假设工具会自动给人派单。',closingLine:'待办已按主题分组'},
    beats:[
      {name:'输入',motif:'grid',weight:2,criterion:'出示简报给定的输入内容或状态。'},
      {name:'操作',motif:'signal',weight:4,criterion:'只讲一次能改变状态的实际操作。'},
      {name:'结果',motif:'bars',weight:2,criterion:'结果来自前述动作，保留用户确认的原文。'},
    ],
    review:'原因和结果可追溯到同一种输入。流程状态随分镜推进。',
  },
  {
    id:'before-after', version:1, name:'前后对照', category:'产品演示',
    description:'用户给出两种状态，画面把两个状态并排，方便直接比较。',
    duration:8, palette:'tide', soundtrack:'none', layout:'comparison',
    fields:[{key:'before',label:'变化前',max:18,shot:0},{key:'after',label:'变化后',max:18,shot:2}],
    briefHint:'描述同一个对象发生了什么变化，以及用了什么方法。',
    sample:{title:'书架整理前后',brief:'比较同一面书架整理前后的状态。中间解释把书按主题分区的方法，不给出没有实际测量的节省时间。',fields:{before:'书籍按到达顺序堆放',after:'书籍按主题分区'}},
    beats:[
      {name:'变化前',motif:'grid',weight:2,criterion:'准确呈现用户指定的起始状态。'},
      {name:'改变方法',motif:'signal',weight:3,criterion:'说明同一对象发生了什么变化。'},
      {name:'变化后',motif:'grid',weight:3,criterion:'突出终态，保持比较对象和条件一致。'},
    ],
    review:'前后状态由用户确认并保留原文。解释用同一对象和指标比较，不添加未经验证的效果。',
  },
  {
    id:'data-milestone', version:1, name:'单指标数据故事', category:'科普与数据',
    description:'主题、一个数字和统计口径依次出现，数值与单位由用户确认。',
    duration:8, palette:'cobalt', soundtrack:'none', layout:'metric', suppressCaptions:true,
    fields:[{key:'metric',label:'数字与单位',max:16,kind:'metric',shot:1},
      {key:'context',label:'数据来源或统计口径',max:65,shot:2}],
    briefHint:'说清这个数字衡量什么。数字、单位和统计范围必须有来源。',
    sample:{title:'图书角周度借阅',brief:'用一项虚构的图书角借阅数据说明本周记录。按填写的示例数字与口径生成，不据此推断趋势。',fields:{metric:'128 次',context:'演示数据：一周内的登记借阅人次'}},
    beats:[
      {name:'介绍指标',motif:'grid',weight:2,criterion:'先明确数字衡量什么。'},
      {name:'展示数字',motif:'bars',weight:3,criterion:'按用户提交的字面值显示数值和单位。'},
      {name:'交代口径',motif:'signal',weight:3,criterion:'保留用户提供的数据口径或来源。'},
    ],
    review:'数字与单位一同出现，数据口径可读。没有比较数据时避免推断涨跌。',
  },
  {
    id:'brand-title', version:1, name:'品牌文字片头', category:'品牌',
    description:'把自有名称做成简洁字卡，原创图形先出现，片尾保留品牌短句。',
    duration:6, palette:'ember', soundtrack:'none', layout:'title',
    closingLabel:'品牌短句',
    briefHint:'填自有品牌或项目名称，描述气质和希望保留的品牌短句。',
    sample:{title:'白岸工作室',brief:'用虚构的白岸工作室制作原创片头。从简单图形转入名称，再留出清楚的阅读时间。',closingLine:'给想法一点空间'},
    beats:[
      {name:'图形起势',motif:'orbit',weight:2,criterion:'以简单图形引导注意力。'},
      {name:'显露名称',motif:'grid',weight:2,criterion:'显露用户提供的名称。'},
      {name:'停留阅读',motif:'signal',weight:3,criterion:'名称保持稳定并展示确认的短句。'},
    ],
    review:'名称来自用户提供的项目名，片尾短句保持原文，保留可读停留。',
  },
  {
    id:'lyric-cards', version:1, name:'分段歌词字卡', category:'音乐',
    description:'把三行自有或已授权歌词按分镜段落逐句展示，并合入音轨。',
    duration:9, palette:'dusk', soundtrack:'pulse', layout:'lyrics', audioRequired:true, suppressCaptions:true,
    fields:[{key:'line1',label:'第一行歌词',max:34,shot:0},{key:'line2',label:'第二行歌词',max:34,shot:1},
      {key:'line3',label:'第三行歌词',max:34,shot:2}],
    briefHint:'描述音乐与字卡氛围，再填写三行自有或已授权歌词。',
    sample:{title:'灯影经过河面',brief:'极简歌词字卡，三句原创句子依次出现。右侧图形维持缓慢运动，文字切换清楚。',fields:{line1:'风经过空荡的码头',line2:'一盏灯把水面照亮',line3:'天亮前我们慢慢走'}},
    beats:[
      {name:'第一句',motif:'signal',weight:1,criterion:'完整显示第一行歌词。'},
      {name:'第二句',motif:'orbit',weight:1,criterion:'完整显示第二行歌词。'},
      {name:'第三句',motif:'grid',weight:1,criterion:'完整显示第三行歌词。'},
    ],
    review:'以给定次序逐句显示原文，歌词所在区域稳定可读，成片包含音轨。片段时间由工程分镜决定。',
  },
];

export function getTemplate(id,version) {
  return catalog.find(template=>template.id===id&&template.version===version);
}

export function templateCatalog() {
  return catalog.map(({review,...template})=>template);
}
