// Preserve the spelling of measurements, including thousands separators.
// Keep alternating fragments and separators for the director's beat pairing.
export function clauses(input,graph=false) {
  const parts=[];
  let start=0;
  const separator=graph?/[\n，,。！!；;→]+/gu:/[\n，,。！!；;、→]+|\s+\+\s+/gu;
  for(const m of input.matchAll(separator)){
    if(m[0]===','&&/\d/.test(input[m.index-1])&&/^\d{3}(?!\d)/.test(input.slice(m.index+1,m.index+5)))continue;
    // An arrow between two stated quantities belongs to one measurement.
    if(m[0]==='→'&&/[:：]\s*[\d.,]+\s*[%％\p{L}°/µ²³]{0,8}\s*$/u.test(input.slice(start,m.index))&&
       /^\s*\d/u.test(input.slice(m.index+1)))continue;
    parts.push(input.slice(start,m.index),m[0]);
    start=m.index+m[0].length;
  }
  parts.push(input.slice(start));
  return parts;
}

export function splitClosing(input){
  const raw=String(input??'').trim();
  const tail=raw.match(/(?:^|[\n，,。！!；;])\s*(?:CTA|行动号召|结尾|片尾|最后(?:才)?(?:出现|写上|显示))\s*(?:[:：]\s*|(?=[「“"]))([^\n。！!；;]{1,34})[。！!；;]?\s*$/iu);
  if(!tail){
    const call=raw.match(/[\n，,。！!；;]\s*((?:立即体验|立即试用|现在就试|马上体验|预约演示|了解更多|扫码报名|立即下载|免费试用|Try it now|Get started))\s*[。！!]?\s*$/iu);
    return call?{body:raw.slice(0,call.index).trim(),closing:call[1]}:{body:raw};
  }
  if(/(?:时长|风格|画幅|\d+\s*秒|配乐|不要|字幕|旁白|帧率|禁止|配音|留白|使用(?:了|慢|快|渐)|镜头)/u.test(tail[1]))return {body:raw};
  const closing=tail[1].replace(/^[「“"]|[」”"]$/gu,'').trim();
  return closing&&[...closing].length<=32?{body:raw.slice(0,tail.index).trim(),closing}:{body:raw};
}

const number='(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?';
const unit='[%％\\p{L}°/µ²³]{0,8}';
const keyValue=new RegExp('^([^:：=]{1,18})[:：=]\\s*('+number+'\\s*'+unit+')$','u');
const delta=new RegExp('^(.{1,24}?)\\s*(?:从|由|\\bfrom\\b|[:：])\\s*('+number+')\\s*('+unit+'?)\\s*(?:下降到|上升到|缩短到|降低到|提升到|提高到|增加到|增至|降至|升至|变为|缩短至|提升至|提高至|降到|升到|到|至|→|->|\\bto\\b)\\s*('+number+')\\s*('+unit+')$','iu');
export function statedValue(line){
  const m=line.match(keyValue);
  if(!m||/^(?:时间|时长|画幅|帧率|分辨率|视频|片长|第\d+镜|duration|fps)$/iu.test(m[1].trim())||!/\p{L}/u.test(m[1]))return;
  return {label:m[1].trim(),value:m[2].trim()};
}

export function comparison(line){
  const m=line.trim().match(delta);
  if(!m)return;
  const [,key,before,a,after,b]=m;
  const label=key.trim().replace(/^(?:对比|展示|比较|Compare\s+|Show\s+)\s*/iu,'');
  if(!/\p{L}/u.test(label)||/^(?:duration|时长|时间|时间线)$/iu.test(label)||/画幅|片长|视频时长|帧率|片尾|配乐|转场|镜头|不要|禁止|示例代码/u.test(label)||
      a&&b&&a!==b||[a,b].some(x=>/^(?:s|ms|分钟|秒|小时|天|月|年)\p{Script=Han}|(?:增加|下降|不变|不等|为止|左右|以上|以下|之间|之内|以内)$/u.test(x))||[a,b].some(x=>/升|降|提高|提升|增加|变|缩短|到|至/u.test(x))||
      ![before,after].every(x=>Number.isSafeInteger(Math.ceil(Number(x.replaceAll(',',''))))))return;
  return {label,before,after,unit:a||b};
}

const direction=/^(?:横屏|竖屏|快节奏|慢节奏|\d+\s*秒|画幅|配乐|风格|镜头|字幕|品牌名?[:：]|标题[:：])/u;
export function briefStructure(input){
  const {body,closing}=splitClosing(input);
  const facts=[],changes=[],rest=[];
  for(const [i,text] of clauses(body).entries()){
    if(i%2)continue;
    const line=text.trim();
    if(!line||direction.test(line))continue;
    const stat=statedValue(line),change=comparison(line);
    if(change)changes.push(change);
    else if(stat)facts.push(stat);
    else rest.push(line);
  }
  return {body,closing,changes,facts,rest};
}

// Identify requests where reducing the subject to a title would discard
// the demonstration. This is independent of the specific product name.
export function demonstration(brief){
  const s=String(brief??'').normalize('NFKC').replace(/(?:不要|避免|不需要|禁止|请勿)[^，,。；;\n]*/gu,'');
  if(/纯文字|文字为主|只用文字|仅文字|代码演示|text.only/iu.test(s))return;
  if(/(?:听|播放|试听|audition|listen)/iu.test(s)&&/降噪|去噪|噪声|消除回声|denois|noise reduction/iu.test(s))
    return 'audio';
  if(/(?:拖入|拖进|上传|导入|导出|drop|upload|import)/iu.test(s)&&/重复|提取|标红|识别|去重|合并|duplicate|dedup|extract/iu.test(s))return 'records';
  if(/分拣|岔口|分岔|分流|分支|divert|sorting/iu.test(s)&&/(?:左|直行|left).*(?:右|直行|right|straight)|(?:右|right).*(?:左|left)/iu.test(s))return 'routing';
  if(/吸住|磁吸|吸附|归位|卡入|扣合|卡扣|snap(?:s)? (?:back|into)|magnetic/iu.test(s)&&/转|落|升|滑|合上|移动|rotat|slid|lift/iu.test(s))return 'assembly';
}

export function demonstrationNotes(kind){
  return ({
    records:'保留每个输入对象的身份。展示导入、字段提取、标记和实际输出数量。对照源截图的操作区和结果区。不可把示意图作为产品实拍。',
    audio:'需要实际试听证据。优先使用提供的原声和处理后录音，同一段先后播放，比较时让配乐退出。用 pixeloop_audio_anchors 的 comparison 对齐同一段，silent 或 same-or-scaled 时不得宣称已降噪。不同也要实际试听。若只有一轨，先做所要求的声音处理或明确缺少的素材，不把音量降低当作去噪。',
    routing:'给每件物体稳定的颜色和编号，先交代岔口，分别跟踪触发、转向和到达。俯拍同时保留参照物与另一条路线，核对各自终点。K.actionRig 的 constraints 用 {type:"zone",id,x,y,z,radius,at} 指定每件物体的终点，用 {type:"separate",id,other,from,to} 避免分流途中穿透。',
    assembly:'分开建模并固定接收部件。共用同一物体的位姿，先展示连接面，靠近后对齐并吸合，反馈只能在接触后出现。核对接触前后与落定帧。K.actionRig 用 {t,mode:"dock",attach:接收物编号,x,y,z,angle} 指定接收物局部坐标，灯光与声音跟随 dock 事件。'
  })[kind];
}
