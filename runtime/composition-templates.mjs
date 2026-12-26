import { Invalid } from './domain.mjs';
import { instantiateBlock } from './composition-blocks.mjs';
import { projectPath } from './composition-files.mjs';
import { normalizeShotPlan, retimeAction } from './composition-production.mjs';
import { operationCheckpoints } from './composition-operation.mjs';

const string = maxLength => ({type:'string',minLength:1,maxLength});
const choice = (...values) => ({type:'string',enum:values});
const rectangle={type:'object',properties:Object.fromEntries(['x','y','width','height'].map(k=>[k,{type:'number',minimum:0,maximum:1}])),
  required:['x','y','width','height'],additionalProperties:false};
const props = {
  subject:string(80), before:string(80), action:string(80), after:string(80), closingLine:string(70),
  steps:{type:'array',minItems:1,maxItems:5,items:string(70)}, highlight:string(120),
  metric:string(40), context:string(120), brandName:string(60),
  line1:string(80), line2:string(80), line3:string(80),
  intro:string(70), build:string(70), outro:string(70),
  operationKind:choice('workflow','toggle','compare'), path:choice('rise','fall','expand','contract','cross'),
  shape:choice('ball','part','marker'), color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},
  asset:string(512),resultAsset:string(512),
  region:rectangle,resultRegion:rectangle,
  route:{type:'object',properties:{
    label:string(28),kind:choice('book','ball','parcel'),color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},sensor:string(14),destination:string(14),otherExit:string(14),
    direction:choice('left','right'),branch:choice('upper','lower'),fixture:choice('tray','shelf'),
  },required:['label','kind','sensor','destination','otherExit'],additionalProperties:false},
  refs:{type:'array',minItems:1,maxItems:8,items:{
    type:'object',properties:{source:string(120),unit:{type:'integer',minimum:1},quote:string(800)},
    required:['source','unit','quote'],additionalProperties:false,
  }},
};
export const nativeTemplateFieldsSchema={type:'object',properties:props,additionalProperties:false};

const labels={
  subject:'主体名称',before:'操作前的状态',action:'操作或发生的变化',after:'可观察的结果',closingLine:'确认的片尾原文',
  steps:'按实际顺序列出的步骤',highlight:'活动亮点',metric:'数字与单位',context:'数据来源或统计口径',brandName:'品牌名称',
  line1:'第一行歌词',line2:'第二行歌词',line3:'第三行歌词',intro:'引子段名',build:'展开段名',outro:'尾声段名',
  operationKind:'操作表现方式',path:'主体运动方式',shape:'主体形状',color:'主体颜色',asset:'导入的图片',resultAsset:'导入的结果截图',
  region:'截图中操作目标的归一化范围',resultRegion:'前后截图共同的结果核对范围',route:'真实分流设备及物件',refs:'工程资料的原文引用',
};
const opKeys=['subject','before','action','after'];
const opMedia=['asset','resultAsset','region','resultRegion','operationKind'];
const role=(id,name,weight,requires,criterion,question)=>({id,name,weight,requires,criterion,...(question&&{question})});
const before=role('before','起始状态',2,opKeys,'同一个操作对象显示用户确认的起始状态。');
const operate=role('action','操作演示',4,opKeys,'看到目标、触发它的操作和随之显现的结果。');
const result=role('after','结果确认',3,opKeys,'操作对象的结果状态稳定可读。');
const entries=[
  {id:'product-pitch',name:'产品卖点短片',domain:'product',style:'studio',duration:8,
    description:'在一个具体场景中演示产品的一个卖点，留出片尾行动语。',triggers:['产品卖点','卖点短片','产品广告','产品种草','product pitch'],
    roles:[role('before','使用场景',2,['subject','before'],'建立产品使用前的场景。'),operate,role('close','行动语',2,['subject','after','closingLine'],'保留功能结果与用户指定的行动语。','片尾邀请观众做什么？')],optional:opMedia},
  {id:'feature-workflow',name:'功能流程演示',domain:'product',style:'blueprint',duration:9,
    description:'在同一界面上连接输入、操作和结果，可以使用真实的前后截图。',triggers:['功能流程','功能演示','界面操作','录屏演示','软件操作','feature workflow'],
    roles:[{...before,id:'input',name:'输入'},operate,{...result,id:'result',name:'输出'}],optional:opMedia},
  {id:'before-after',name:'前后对照',domain:'general',style:'editorial',duration:8,
    description:'比较同一对象的前后状态，在中段展示造成变化的动作。',triggers:['前后对照','前后对比','改造前后','变化前后','before and after','before-after'],
    roles:[role('compare','并列对照',3,['subject','before','after'],'同时读到同一对象的两个状态。','画面两侧分别写了什么？'),
      operate,result],optional:opMedia},
  {id:'process-explainer',name:'流程讲解',domain:'training',style:'paper',duration:9,
    description:'按提交的步骤解释如何完成任务。提供分流设备参数时可演示真实的感应、换轨与接收。',triggers:['流程讲解','操作指南','操作步骤','分拣流程','分流流程','process explainer'],
    roles:[role('goal','任务起点',2,['subject','before'],'指出同一任务的起点。'),
      role('steps','按序操作',4,['subject','steps'],'按提交的顺序逐项出现并保留，或展示感应器触发后的改道。'),
      role('result','完成判据',2,['subject','after'],'可以观察到用户给出的完成条件。','最后如何判断任务完成？')],optional:['route']},
  {id:'event-notice',name:'活动预告',domain:'general',style:'paper',duration:8,
    description:'依次给活动主题、亮点与确认的参与信息留出阅读时间。',triggers:['活动预告','活动邀约','活动预热','活动邀请','event announcement'],
    roles:[role('opening','活动主题',2,['subject'],'读到主办方提供的活动名称。'),
      role('highlight','内容亮点',2,['subject','highlight'],'读到已确认的一个活动亮点。'),
      role('details','参与信息',3,['subject','closingLine'],'完整读到提交的时间、地点或参与方式。','活动的参与信息是什么？')],optional:['asset']},
  {id:'geometric-story',name:'几何概念动画',domain:'story',style:'pixel',duration:7,
    description:'同一几何主体从初始形态出发，按选择的方向或尺度变化，最后停在结果上。',triggers:['几何概念','几何动画','几何图形动画','几何意象','geometric animation'],
    roles:[role('initial','建立主体',2,['subject','before','path'],'以清楚可见的几何主体建立初始状态。'),
      role('change','主体变化',4,['subject','action','path'],'按指定方向或尺度实际改变同一主体。'),
      role('settled','结果停留',2,['subject','after','path'],'主体在变化后的终态停留。')],optional:['shape','color']},
  {id:'data-milestone',name:'单指标数据故事',domain:'education',style:'editorial',duration:8,
    description:'给指标名、确切数字与单位、统计口径各一个专门画面。',triggers:['单指标','数据里程碑','单个指标','一个指标','数据故事','data milestone'],
    roles:[role('measure','指标名称',2,['subject'],'说清观众将看到哪一个指标。'),
      role('value','数据读数',3,['subject','metric'],'数字、符号和单位按原文出现并保持。','画面的读数和单位是什么？'),
      role('source','统计口径',3,['subject','metric','context'],'数值能对应到用户明确的来源或口径。','这项读数来自哪里，或统计了什么？')],optional:[]},
  {id:'brand-title',name:'品牌文字片头',domain:'product',style:'ink',duration:6,
    description:'用用户提供的标志或品牌文字起势，显露完整品牌名，最后停留在品牌短句。',triggers:['品牌片头','品牌文字片头','品牌开场','标志片头','brand title'],
    roles:[role('mark','标志起势',1,['brandName'],'看见品牌文字的起笔或用户提供的标志。'),
      role('name','品牌显露',2,['brandName'],'完整品牌名称清晰可读。','画面呈现了哪个品牌名称？'),
      role('tagline','品牌短句',3,['brandName','closingLine'],'品牌名与确认的短句同时停留。','片尾写出的品牌短句是什么？')],optional:['asset']},
  {id:'abstract-mv',name:'抽象音乐短片',domain:'story',style:'pixel',duration:9,
    description:'用实际音轨的声音时点驱动引子、展开、尾声的抽象运动。',triggers:['抽象音乐短片','抽象mv','音乐可视化','电子乐视觉','abstract mv','music visualizer'],
    roles:[role('intro','引子',2,[],'首段在实际音轨上建立运动脉冲。'),role('build','展开',4,[],'中段的可见动作响应音轨节奏。'),
      role('outro','尾声',2,[],'尾段的形态有收束，音乐持续至约定位置。')],optional:['intro','build','outro'],music:true},
  {id:'lyric-cards',name:'分段歌词字卡',domain:'general',style:'editorial',duration:9,
    description:'以工程音轨为依据分段，逐句呈现三行用户提交的歌词。',triggers:['歌词字卡','分段歌词','歌词视频','逐句歌词','lyric cards','lyric video'],
    roles:[role('line1','第一句',1,['line1'],'完整保留第一句，切点对照音轨。','这一段显示了哪句歌词？'),
      role('line2','第二句',1,['line2'],'完整保留第二句，切点对照音轨。'),
      role('line3','第三句',1,['line3'],'末句保持并读完。','片尾的歌词是什么？')],optional:[],music:true},
];

function descriptor(t){
  const required=[...new Set(t.roles.flatMap(r=>r.requires))];
  const fields=[...required,...t.optional,'refs'].map(key=>({key,label:labels[key],required:required.includes(key)&&!(key==='steps'&&t.optional.includes('route')),schema:props[key],
    kind:props[key].enum?'enum':props[key].type,...(props[key].enum&&{options:props[key].enum})}));
  const {optional,...rest}=t;
  const roles=t.roles.map(r=>t.id==='process-explainer'&&r.id==='steps'?
    {...r,requires:['subject'],requiresAny:[['steps'],['route']]}:r);
  return structuredClone({...rest,version:1,fields,roles});
}
export function nativeTemplateList(){return entries.map(descriptor);}

export function templateReuseScope(id,brief){
  if(!['abstract-mv','lyric-cards'].includes(id))return {};
  // A requested physical action needs authored pictures even when its timing can be reused.
  const scene=brief.split(/[。！？!?\n]/u).find(line=>
    /(?:人物|主角|守夜人|机械|设备|机器人|运动员|舞者|角色|工人|鹈鹕|摄影师|钟表|齿轮|自行车|小球)/u.test(line)&&
    /(?:上弦|扣篮|投篮|骑行|漂移|跳跃|接住|转身|展开|合拢|转动|咬合|飞过|转向|装配|递给|追逐|走进|落入)/u.test(line));
  return scene?{scope:'shot',role:id==='lyric-cards'?'line2':'build',pictureRequirement:scene.trim().slice(0,200)}:{};
}

// Each natural-language match requires both the subject and an observable creative intent.
const intentPairs=[
  ['feature-workflow',/(?:点击|点按|按下|切换|勾选|拖入)/u,/(?:界面|按钮|菜单|列表|收件箱|筛选|搜索框|面板)/u],
  ['process-explainer',/(?:传送带|分拣|分流|岔道|换轨)/u,/(?:进入|归还|送到|落入|抵达|停在|接收)/u],
  ['event-notice',/(?:展览|市集|招募|开幕|音乐会|工作坊)/u,/(?:报名|入场|参与方式|地址|集合地点)/u],
  ['lyric-cards',/(?:歌词|歌中三句)/u,/(?:随拍|逐句|分段|换行|切换|跟拍|按节奏)/u],
  ['abstract-mv',/(?:鼓点|低频|重拍|军鼓)/u,/(?:光带|波纹|几何图形|粒子|抽象形态)/u],
  ['brand-title',/(?:品牌名|工作室名称|标志|字标)/u,/(?:片头|开场动画|先显露|逐笔出现)/u],
  ['data-milestone',/(?:统计口径|统计范围|数据来源)/u,/\d[\d,.]*\s*(?:%|％|人次|万件|小时|吨|千瓦时)/u],
];

export function recommendNativeTemplate(brief){
  if(typeof brief!=='string'||!brief.trim())return null;
  const normalized=brief.normalize('NFKC').toLowerCase();
  if(/(?:自由创作|不要用模板|不用模板|无模板|no template|without a template)/iu.test(normalized))return null;
  let matches=entries.map(t=>({t,terms:t.triggers.filter(term=>normalized.includes(term))})).filter(m=>m.terms.length);
  if(!matches.length){
    matches=intentPairs.map(([id,subject,intent])=>({t:entries.find(t=>t.id===id),
      terms:[normalized.match(subject)?.[0],normalized.match(intent)?.[0]]})).filter(m=>m.terms.every(Boolean));
  }
  // Several named formats in the same request need a deliberate editorial choice.
  if(matches.length!==1)return null;
  const [{t,terms}]=matches;
  if(t.music&&/(?:静音|无声|不要配乐|不用音轨|silent film)/u.test(normalized))return null;
  return {templateId:t.id,name:t.name,reason:'简报提到「'+terms.join('」「')+'」。',matched:terms,...templateReuseScope(t.id,brief)};
}

function validValue(value,schema){
  if(schema.enum)return schema.enum.includes(value);
  if(schema.type==='string')return typeof value==='string'&&!!value.trim()&&(schema.maxLength===undefined||value.length<=schema.maxLength)&&(!schema.pattern||new RegExp(schema.pattern).test(value));
  if(schema.type==='number'||schema.type==='integer')return Number.isFinite(value)&&(schema.type!=='integer'||Number.isInteger(value))&&
    (schema.minimum===undefined||value>=schema.minimum)&&(schema.maximum===undefined||value<=schema.maximum);
  if(schema.type==='array')return Array.isArray(value)&&value.length>=schema.minItems&&value.length<=schema.maxItems&&value.every(v=>validValue(v,schema.items));
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&schema.required.every(k=>Object.hasOwn(value,k))&&
    Object.keys(value).every(k=>Object.hasOwn(schema.properties,k)&&validValue(value[k],schema.properties[k]));
}

export function validateNativeTemplateSelection(id,input){
  const t=entries.find(item=>item.id===id);
  if(!t||!input||typeof input!=='object'||Array.isArray(input))throw new Invalid('请选择模板并按字段填写内容。');
  const declared=descriptor(t).fields.map(f=>f.key);
  for(const [key,value] of Object.entries(input)){
    if(!declared.includes(key))throw new Invalid(t.name+'不支持字段 '+key+'。');
    if(!validValue(value,props[key]))throw new Invalid('请检查'+labels[key]+'（'+key+'）的内容与格式。');
  }
}

function validateFields(t,roles,input,film){
  if(!input||typeof input!=='object'||Array.isArray(input))throw new Invalid('模板字段须按目录中的字段名称填写。');
  validateNativeTemplateSelection(t.id,input);
  const missing=[...new Set(roles.flatMap(r=>r.requires))].filter(key=>
    !(key==='steps'&&input.route)&&(!Object.hasOwn(input,key)||input[key]==null||typeof input[key]==='string'&&!input[key].trim()));
  if(missing.length){
    const err=new Invalid(t.name+'需要填写：'+missing.map(k=>labels[k]+'（'+k+'）').join('、')+'。');
    err.missingFields=missing;
    throw err;
  }
  if(input.metric&&(!/\p{N}/u.test(input.metric)||!/[\p{L}%％‰°℃℉¥￥$€£元]/u.test(input.metric)))
    throw new Invalid('指标请保留真实数字和单位（metric）。');
  const operationRoles=roles.filter(r=>['product-pitch','feature-workflow','before-after'].includes(t.id)&&
    !(t.id==='product-pitch'&&r.id!=='action'||t.id==='before-after'&&r.id==='compare'));
  if(operationRoles.length){
    for(const [key,max] of Object.entries({subject:32,before:52,action:22,after:52})){
      if(input[key]?.length>max)throw new Invalid(labels[key]+'（'+key+'）最多可填 '+max+' 个字符。');
    }
    if(input.before.trim()===input.after.trim())throw new Invalid('请为操作前后填写不同状态。');
    if(input.asset){
      const missingMedia=[...(!input.region?['region']:[]),...(!input.resultAsset&&operationRoles.some(r=>r.id!=='input')?['resultAsset']:[])];
      if(missingMedia.length){const e=new Invalid('实际操作截图还需填写：'+missingMedia.map(k=>labels[k]+'（'+k+'）').join('、'));e.missingFields=missingMedia;throw e;}
    }
  }
  for(const path of [input.asset,input.resultAsset].filter(Boolean)){
    projectPath(path);
    if(!/\.(png|jpe?g|webp|gif|svg)$/i.test(path)||!film.assets?.some(item=>(typeof item==='string'?item:item?.path)===path))
      throw new Invalid('请先导入模板所选的图片素材：'+path);
  }
  for(const box of [input.region,input.resultRegion].filter(Boolean)){
    if(!input.asset||!box.width||!box.height||box.x+box.width>1.000001||box.y+box.height>1.000001)
      throw new Invalid('操作或核对范围须位于已导入的截图内。');
  }
  if(input.resultAsset&&!input.asset)throw new Invalid('提供操作后截图时也须提供对应的操作前截图。');
}

function budgetFrames(roles,total,fps){
  const remaining=total-roles.length*fps;
  if(remaining<0)throw new Invalid('请为每个模板镜头保留至少一秒。');
  const sum=roles.reduce((n,r)=>n+r.weight,0);
  let weight=0,used=0;
  return roles.map(r=>{
    weight+=r.weight;
    const cumulative=Math.round(remaining*weight/sum);
    const count=fps+cumulative-used;
    used=cumulative;
    return count;
  });
}

function operationScene(base,f,phase){
  return {...base,layout:'operation',motion:'hold',title:f.subject,...(f.asset&&{asset:f.asset}),
    operation:{subject:f.subject,before:f.before,action:f.action,after:f.after,phase,kind:f.operationKind??'workflow',
      ...(f.region&&{region:f.region}),...(f.resultRegion&&{resultRegion:f.resultRegion}),...(f.resultAsset&&{resultAsset:f.resultAsset})}};
}

const poses={
  rise:[{x:.72,y:.72,size:.18},{x:.72,y:.29,size:.18}],
  fall:[{x:.72,y:.29,size:.18},{x:.72,y:.72,size:.18}],
  expand:[{x:.72,y:.52,size:.12},{x:.72,y:.52,size:.41}],
  contract:[{x:.72,y:.52,size:.41},{x:.72,y:.52,size:.12}],
  cross:[{x:.54,y:.56,size:.18},{x:.85,y:.56,size:.18}],
};
function geometric(base,f,id,accent){
  const [from,to]=poses[f.path], change=id==='change';
  const obj={id:'shape',kind:f.shape??'ball',label:f.subject.length<=28?f.subject:'几何主体',
    color:f.color??accent,...(id==='settled'?to:from)};
  if(change)obj.keyframes=[{frame:at(base.frames,.18),...from,timing:'hold'},{frame:at(base.frames,.80),...to,timing:'smooth'}];
  return {...base,title:f.subject,lines:[id==='initial'?f.before:change?f.action:f.after],objects:[obj]};
}

function processScene(base,f,id,film,single){
  if(id==='goal')return {...base,title:f.subject,lines:[f.before]};
  if(f.route){
    const {label,kind,color,direction,branch,fixture,sensor,destination,otherExit}=f.route;
    const common={label,kind,...(color&&{color}),...(fixture&&{fixture})};
    if(id==='steps')return instantiateBlock('trigger-route',base.id,film.fps,{title:f.subject,frames:base.frames,
      lines:[sensor,destination,otherExit],route:{...common,...(direction&&{direction}),...(branch&&{branch})}});
    return {...instantiateBlock('receive-hold',base.id,film.fps,{title:f.subject,frames:base.frames,
      lines:[destination],route:{...common,...(!single&&{continueFrom:'traveler'})}}),caption:f.after};
  }
  if(id==='steps')return instantiateBlock('item-reveal',base.id,film.fps,{title:f.subject,frames:base.frames,lines:f.steps});
  return {...base,title:f.after,lines:[f.subject]};
}

function makeScene(t,r,base,f,film,single){
  const id=r.id;
  if(t.music){
    return {...base,layout:'music',title:t.id==='lyric-cards'?f[id]:f[id]??r.name,
      rhythm:{style:t.id==='lyric-cards'?'lyric':'instrumental',
        section:['intro','develop','outro'][t.roles.findIndex(item=>item.id===id)]}};
  }
  switch(t.id){
    case 'product-pitch':
    case 'feature-workflow':
    case 'before-after': {
      if(t.id==='product-pitch'&&id==='before')return {...base,title:f.subject,lines:[f.before],motion:'push',...(f.asset&&{asset:f.asset})};
      if(t.id==='product-pitch'&&id==='close')return {...base,title:f.closingLine,lines:[f.after],...(f.resultAsset&&{asset:f.resultAsset})};
      if(id==='compare')return {...base,layout:'compare',title:f.subject,lines:[f.before,f.after]};
      const phase=['before','input'].includes(id)?'before':id==='action'?'action':'after';
      return operationScene(base,{...f,operationKind:f.operationKind??(t.id==='before-after'?'compare':'workflow')},phase);
    }
    case 'process-explainer':return processScene(base,f,id,film,single);
    case 'event-notice':return {...base,layout:'poster',title:id==='highlight'?f.highlight:id==='details'?f.closingLine:f.subject,
      ...(id==='opening'&&f.asset&&{asset:f.asset}),...(id!=='opening'&&{lines:[f.subject]}),motion:id==='opening'?'slide':'hold'};
    case 'geometric-story':return geometric(base,f,id,film.brand?.palette?.accent??'#ca754e');
    case 'data-milestone':return {...base,layout:id==='value'?'readout':'title',title:id==='value'?f.metric:id==='source'?f.context:f.subject,
      ...(id==='value'&&{lines:[f.subject]}),...(id==='source'&&{lines:[f.subject,f.metric]}),motion:id==='value'?'reveal':'hold'};
    case 'brand-title':return {...base,layout:'wordmark',title:id==='mark'&&!f.asset?[...f.brandName][0]:f.brandName,
      ...(id==='mark'&&f.asset&&{asset:f.asset}),...(id==='tagline'&&{lines:[f.closingLine]}),motion:id==='mark'?'push':id==='name'?'reveal':'hold'};
    default:throw new Invalid('找不到原生模板。');
  }
}

function at(frames,ratio){return Math.round((frames-1)*ratio);}

function sceneExpectation(t,r,scene,f){
  const phase=scene.operation?.phase;
  if(t.id==='product-pitch'&&r.id==='before')return f.before;
  if(r.id==='close')return f.after+'；'+f.closingLine;
  if(phase==='before')return f.before;
  if(phase)return f.after;
  if(scene.layout==='compare')return f.before+' / '+f.after;
  if(scene.layout==='junction')return f.route.label+'到达'+f.route.destination;
  if(scene.layout==='receiver')return f.after;
  if(t.id==='abstract-mv')return r.criterion;
  if(t.id==='geometric-story')return scene.lines[0];
  if(t.id==='brand-title'&&r.id==='tagline')return f.brandName+' · '+f.closingLine;
  if(t.id==='process-explainer'&&r.id==='steps')return f.steps.at(-1);
  if(t.id==='process-explainer'&&r.id==='goal')return f.before;
  return scene.title;
}

function shotFor(t,r,scene,f,next){
  const count=scene.frames, expected=sceneExpectation(t,r,scene,f);
  const shot={id:scene.id,title:r.name,frames:count,goalIds:['show'],
    action:r.criterion,outcome:expected,handoff:next?'接到「'+next.name+'」。':'保留结果到镜头末。',
    check:{frame:at(count,.82),throughFrame:count-1,expect:expected,...(r.question&&{question:r.question,evidence:'text'})}};
  if(scene.operation?.phase==='action'){
    const {before,press,result}=operationCheckpoints(count,'action');
    shot.action=f.action;
    shot.actionContract={subject:f.subject,cause:f.before,beforeFrame:before,actionFrame:press,resultFrame:result};
    shot.check.frame=result;
  }else if(scene.operation?.phase==='after'&&scene.asset&&scene.operation.resultRegion){
    shot.check.frame=operationCheckpoints(count,'after').result;
  }else if(scene.layout==='junction'){
    const [trigger,,turn,end]=scene.objects[0].keyframes;
    shot.actionContract={subject:f.route.label,cause:f.route.label+'经过'+f.route.sensor,beforeFrame:Math.max(0,trigger.frame-1),
      actionFrame:turn.frame,resultFrame:end.frame};
    shot.check.frame=end.frame;
  }else if(t.id==='geometric-story'&&r.id==='change'){
    shot.action=f.action;
    shot.actionContract={subject:f.subject,cause:f.action,beforeFrame:at(count,.15),actionFrame:at(count,.50),resultFrame:at(count,.82)};
  }
  return shot;
}

export function materializeNativeTemplate({templateId,film,brief,fields={},sceneId,role:requested}){
  const t=entries.find(entry=>entry.id===templateId);
  if(!t)throw new Invalid('找不到所选的原生模板。');
  if(sceneId!==undefined&&!requested)throw new Invalid('指定单镜编号时，请同时选择模板镜头角色。');
  const roles=requested?t.roles.filter(r=>r.id===requested):t.roles;
  if(!roles.length)throw new Invalid('这个模板没有指定的镜头角色：'+requested);
  if(sceneId!==undefined&&!/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(sceneId))throw new Invalid('单镜编号需要 1–48 个字母、数字、连字符或下划线。');
  if(!film||!Number.isInteger(film.fps)||film.fps<12||film.fps>120||!Number.isFinite(film.duration)||film.duration<1||film.duration>180)
    throw new Invalid('模板需要有效的工程时长以及 12–120 fps 的帧率。');
  validateFields(t,roles,fields,film);
  const total=Math.round(film.duration*film.fps);
  const counts=budgetFrames(roles,total,film.fps);
  if(t.id==='process-explainer'&&fields.route&&!requested){
    const shortness=Math.max(0,Math.min(1,(18-total/film.fps)/6));
    const extraAction=Math.max(0,Math.round((counts[0]-Math.round(film.fps*1.25))*shortness));
    counts[0]-=extraAction;
    counts[1]+=extraAction;
  }
  const scenes=roles.map((r,i)=>{
    const base={id:sceneId??t.id+'-'+r.id,layout:'title',motion:'hold',transition:'cut',frames:counts[i]};
    const scene=makeScene(t,r,base,fields,film,!!requested);
    if(fields.refs)scene.refs=structuredClone(fields.refs);
    return scene;
  });
  const goals=[{id:'show',intent:t.name+' · '+(fields.subject??fields.brandName??film.title??t.name)}];
  const plan=normalizeShotPlan({duration:total/film.fps,fps:film.fps,goals,shots:roles.map((r,i)=>shotFor(t,r,scenes[i],fields,roles[i+1]))});
  return {templateId:t.id,version:1,domain:film.domain??t.domain,brand:{style:t.style,...film.brand},scenes,
    roles:roles.map(r=>r.id),checks:plan.shots.map(shot=>({sceneId:shot.id,...shot.check})),plan};
}

export function retimeNativeTemplatePlan(plan,scenes){
  if(plan.shots.length!==scenes.length)throw new Invalid('模板验收镜头与节奏镜头数量不一致。');
  const shots=plan.shots.map((shot,i)=>{
    const scene=scenes[i],frames=scene.frames;
    if(scene.id!==shot.id||!Number.isInteger(frames)||frames<plan.fps)throw new Invalid('模板验收镜头编号或帧数有误。');
    if(shot.frames===frames)return shot;
    const scale=frame=>Math.round(frame*(frames-1)/(shot.frames-1));
    const check={...shot.check,frame:scale(shot.check.frame)};
    if(check.throughFrame!==undefined)check.throughFrame=scale(check.throughFrame);
    const contract=shot.actionContract;
    if(scene.operation?.phase==='after'&&scene.asset&&scene.operation.resultRegion)check.frame=operationCheckpoints(frames,'after').result;
    if(scene.operation?.phase==='action'&&contract&&!contract.track){
      const {before,press,result}=operationCheckpoints(frames,'action');
      return {...shot,frames,check:{...check,frame:result},actionContract:{...contract,beforeFrame:before,actionFrame:press,resultFrame:result}};
    }
    return {...shot,frames,check,...(contract&&{actionContract:retimeAction(contract,shot.frames,frames)})};
  });
  const total=shots.reduce((sum,s)=>sum+s.frames,0);
  return normalizeShotPlan({duration:total/plan.fps,fps:plan.fps,goals:plan.goals,shots});
}
