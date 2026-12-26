import { soundtrackIntent } from './studio-intent.mjs';
import { demonstration } from './brief-structure.mjs';

// A musical accent changes the size of the sculpture. Travel, falling
// and rebound call for a trajectory and must stay in the action workflow.
export function requestsSilence(text){
  return soundtrackIntent(text).music===false;
}
export function requestsPulse(text){
  if(requestsSilence(text)||/(?:不要|禁止|不用|避免|无)(?:跟随|随|按|跟着)?(?:音乐|配乐|卡点|节拍|节奏|律动|脉动|跳动)|\b(?:no|without|do not|don't|never|avoid)\s+(?:a\s+)?(?:puls\w*|sync\w*|react\w*)\b/iu.test(text))return false;
  const words=String(text).normalize('NFKC');
  return /(?:随|跟着|跟随|配合|按|同步|踩).{0,6}(?:重拍|鼓点|拍子|音乐|配乐|节奏|节拍)|(?:节拍|鼓点|音乐).{0,6}(?:起伏|律动|缩放|脉动|脉冲|跳动)|\b(?:puls(?:e[sd]?|ing|at\w*)|react\w*|swell\w*|sync\w*)\b.{0,24}\b(?:beats?|drums?|music|audio|rhythm)\b|\b(?:beats?|drums?|music|audio|rhythm)[- ](?:sync\w*|reactive|driven)\b/iu.test(words);
}

export const loopShape=/绳结|纽结|扭结|(?:铬|金属|银色|镜面)(?:的)?(?:环(?!境)|圆环)|\b(?:knot|torus knot|(?:chrome|metallic|silver|polished) (?:loop|knot))\b/iu;
export function requestsMusicalLoop(text){
  return !!text&&text.length<140&&loopShape.test(text)&&requestsPulse(text)&&
    !/不要.{0,4}(?:3d|三维)|(?:2d|二维)|教程|讲解|科普|介绍|画面切换|广告|弹跳|弹起|落地|撞|拆解|芯片|显卡|标题卡|纯文字|抛出|\b(?:gpu|chip|bounc\w*|jump\w*|collid\w*|explain\w*|tutorial|text.only|(?:no|without) 3d)\b/iu.test(text);
}

// An explicit request to make a spatial scene. Discussing 3D as a topic is a different task.
export function requests3d(brief) {
  const text=String(brief??'').normalize('NFKC');
  if(/\b(?:no|without|avoid|do not use|history of|introduction to)\s+(?:a\s+)?3d\b|\b3d (?:animation )?(?:tutorial|history)\b|(?:不要|不需要|不做|不用|介绍|讲解|解读|科普)\s*(?:一段)?\s*(?:3d|三维)|(?:3d|三维)动画(?:的)?(?:历史|发展|原理|教程|入门)/iu.test(text))return false;
  if(/(?:3d|三维)\s*(?:球体|圆球|(?:玻璃|金属|陶瓷)球|棱镜|棱柱|(?:镀铬|金属|银色|镜面)?(?:圆环|绳结)|(?:(?:chrome|glass|metal|ceramic|silver|polished)\s+)?(?:orb|sphere|prism|knot|loop)\b)/iu.test(text))return true;
  return /(?:3d|三维)\s*(?:(?:静音|无声|silent)\s*)?(?:动画|模型|短片|场景|建模|运镜|渲染|animation\b|model\b|render\b)|(?:用|采用|做成)\s*(?:3d|三维)\s*(?:来)?(?:做|制作|展示|呈现)/iu.test(text);
}

// This decision is about the form of the request. The author supplies the
// subject and the geometry, including for concepts we have never illustrated.
export function requestsIllustration(brief) {
  const text = String(brief ?? '').normalize('NFKC');
  const intent = text.replace(/(?:不要|避免|不需要|禁止|请勿|不用|不做)[^，,。；;\n]*?(?=，|,|。|;|；|\n|改用|改成|而是|换成|$)/gu, '');
  if (/纯文字|文字为主|只用文字|文字排版|纯字幕|标题卡|字标动画|文字动画|歌词视频|kinetic typography|text.only/iu.test(intent)) return false;
  return /动画|演示原理|讲清|讲明白|看懂|科普|如何|怎样|怎么|为什么|工作原理|运作过程|故事|情节|剧情|绘本|场景还原|纪录短片|一镜到底|\b(?:animat(?:e|ion|ed)|explain(?:er)?|how|why|story|cinematic)\b/iu.test(intent);
}

// Strong cues steer the agent away from a typeset draft. A written description of a topic may still use one.
export function requestsAction(brief) {
  const text=String(brief??'').normalize('NFKC').replace(/(?:不要|避免|不需要|禁止|请勿)[^，,。；;\n]*/gu,'');
  if(['routing','assembly'].includes(demonstration(text)))return true;
  if(/连续动作|一镜到底|真实运动|物理模拟|physical simulation|continuous action|先后.{0,10}(?:击|碰|撞)|击中.{0,12}(?:转|亮|倒)/iu.test(text))return true;
  if(/文字为主|纯文字|文字介绍|文字排版|标题卡|text.only|kinetic typography/iu.test(text))return false;
  const actions=text.match(/(?:抬手|落座|奔跑|助跑|跃起|运球|带球|拍球|入筐|过网|蹬地|击中|击响|滑下|弹回|滚下|滑向|滑行|滑出|飞出|推开|展开|收起|点亮|照亮|坠落|跌落|滚向|滚过|流入|渗入|注入|倒入|穿过|穿网|升起|落地|落下|落入|掉进|起跳|跑向|追上|赶上|冲出|接住|转身|调头|掉头|转向|撞击|碰撞|反弹|弹起|跳动|扣篮|投篮|漂移|骑行|咬合|飞过|抛出|挥动|翻转|触地|\b(?:bounc(?:e[sd]?|ing)|dribbl(?:e[sd]?|ing)|rebound[s]?|swing[s]?|fall[s]?|hit[s]?|collides?|dunks?|jumps?|lands?|catches|rolls?)\b)/giu);
  return (actions?.length??0)>1||/扣篮|漂移|腾空|碰撞反弹|slam dunk/iu.test(text);
}
