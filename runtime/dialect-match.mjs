import {cantoneseCue} from './material-vernacular.mjs';
import {cantoneseKey} from './cantonese-readings.mjs';

// Compare whole syllables. Even a complete sound-alike needs independent
// evidence such as a classifier, never a shared final or one short word.
const base=s=>s?.slice(0,-1);
const determiners='这這那呢嗰一二两兩三四五六七八九十几幾每';
const readings=new Set(Array.from(determiners,c=>base(cantoneseKey(c))).filter(Boolean));
const han=/^\p{Script=Han}{2,10}$/u;
const regional=s=>cantoneseCue.test(s)||/[唔嘅啲嗰冇咗佢喺]/u.test(s);

export function cantoneseMatch(term,text,{category=false,unit,anchor=false,brief=''}={}){
  if(!han.test(term))return false;
  const phrase=Array.from(term),target=phrase.map(cantoneseKey);
  if(target.some(x=>!x))return false;
  const dialect=regional(brief)||regional(text);
  for(const [s] of text.matchAll(/\p{Script=Han}{2,}/gu)){
    const chars=Array.from(s);
    for(let i=0;i<=chars.length-phrase.length;i++){
      const counted=unit&&i>=2&&chars[i-1]===unit&&determiners.includes(chars[i-2]);
      // A recognizer can spell *both* the classifier and noun differently.
      // Require four matching syllables and every tone of the noun.
      const measured=unit&&i>=2&&cantoneseKey(unit)&&
        base(cantoneseKey(chars[i-1]))===base(cantoneseKey(unit))&&
        readings.has(base(cantoneseKey(chars[i-2])));
      const different=phrase.flatMap((c,j)=>c===chars[i+j]?[]:[j]);
      if(!different.length)continue;
      const retained=different.length<phrase.length;
      // Two identical tones with a named classifier or independent
      // visual category can recover an entirely different spelling.
      if(!category&&!counted&&!measured&&!(retained&&anchor&&dialect))continue;
      const heard=different.map(j=>cantoneseKey(chars[i+j]));
      if(heard.some(x=>!x))continue;
      if((category||counted||anchor&&dialect)&&retained&&different.length===1&&base(heard[0])===base(target[different[0]]))return true;
      if((category||counted||measured)&&different.every((j,k)=>heard[k]===target[j]))return true;
    }
  }
  return false;
}

// A repeated, exactly pronounced name is stronger than a single
// near reading. Require distinct contexts, not a loop in a decoder.
export function repeatedReading(term,clauses){
  if(!han.test(term))return false;
  const target=Array.from(term),readings=target.map(cantoneseKey);
  if(readings.some(x=>!x))return false;
  const occurrences=new Map();
  for(const [text,,confidence,supportOnly] of clauses){
    if(supportOnly||!(confidence>=.4))continue;
    for(const [phrase] of text.matchAll(/\p{Script=Han}{3,}/gu)){
      const chars=Array.from(phrase);
      for(let i=0;i<=chars.length-target.length;i++){
        if(!target.some((c,j)=>chars[i+j]===c)||
           !readings.every((sound,j)=>cantoneseKey(chars[i+j])===sound))continue;
        const key=chars.slice(i,i+target.length).join('');
        if(key===term||!phrase.replaceAll(key,'').length)continue;
        const context=chars.slice(Math.max(0,i-2),i).join('')+'_'+chars.slice(i+target.length,i+target.length+2).join('');
        const prev=occurrences.get(key);
        if(prev&&prev.context!==context&&Math.max(prev.confidence,confidence)>=.49)return true;
        if(!prev||prev.confidence<confidence)occurrences.set(key,{confidence,context});
      }
    }
  }
  return false;
}

// Co-occurring concepts can identify a scene despite a missing noun.
// Neither a single word nor a weak visual label can claim a shot here.
const scenes=[
  [['bird','insect','butterfly','bee','dragonfly'],/飞行|飛行|展翅|振翅|拍打翅膀/u,/动物|動物|翅膀|羽毛|翅脉|翅脈/u],
  [['mountain','summit'],/海拔|山顶|山巅|登顶|山麓|山脚|高峰|群峰/u,/米|攀登|最高|积雪|山脊|山腰|山峰/u],
  [['mountain','summit'],/最高|高耸|山顶|高耸入云/u,/的山|座山|群山|座高山|山脉|山峰|山路/u],
  [['snow','frozen'],/积[雪霜]|[冰雪冻]/u,/路面|覆盖|结霜|防滑|融化|消融|低温/u],
  [['river','water_body'],/上游|下游|流域|河床|水流|长河|河流|河口/u,/流经|冲刷|水量|河岸|支流|汇入|入海|流向|发源/u],
  [['airplane','aircraft'],/航空|民航|跑道|机场|起飞|降落/u,/飞行|乘客|航班|机舱|候机|降落|起飞|客机/u],
  [['train','railway'],/列车|铁路|车站|站台/u,/车厢|进站|发车|出站|高铁|铁轨/u],
  [['forest','vegetation'],/树冠|林下|树干|树木|树种|林区|大片的树/u,/茂密|栖息|覆盖|生长|密布|成片|植被/u],
  [['camera','lens'],/镜头|变焦|快门/u,/摄影|焦距|曝光|光圈/u],
  [['cup','mug'],/冲泡|手冲|冲煮|咖啡豆|茶叶/u,/热水|滤纸|倒入|香气|杯中/u],
  [['kitchen','pan','pot'],/锅里|烧热|热油|锅中/u,/翻炒|倒入|搅拌|小火|中火/u],
  [['dog','puppy'],/遛狗|牵引绳|狗粮|汪汪/u,/尾巴|宠物|散步|喂食/u],
  [['building','structure'],/屋顶|阳台|房子|住宅|民居/u,/门窗|院子|房间|窗户|屋檐|砖墙/u],
  [['ocean','beach','shore'],/海港|海岛|沙岸|海风|海岸|岸边/u,/海浪|沙滩|海滩|海水|潮汐|潮水/u],
  [['flower','bouquet','blossom'],/花期|花瓣|花粉|花朵|花苞/u,/盛开|开花|绽放|散发|花香|授粉/u]
];
// Coarse types such as "celestial body" or "building" may help choose
// an unused establishing photo, never label it as a specific object.
const families=[
  [['celestial_body'],/行星|恒星|地球|太阳|月[亮球]|星体|卫星/u],
  [['fruit'],/水果|苹果|蜜桃|柑橘|香蕉|西瓜|菠萝/u],
  [['vehicle','road'],/私家车|汽车|卡车|大巴|巴士|出租车/u],
  [['monument','building'],/教堂|礼拜堂|紀念館|纪念馆|古建筑|寺庙|大殿|祠堂|宫殿|钟楼|古堡/u],
  [['structure','window'],/民居|房屋|屋里|房子|楼房|住宅|公寓/u],
  [['structure','balcony'],/民居|房屋|屋里|房子|楼房|住宅|公寓/u],
  [['water_body','land'],/河流|河道|江河|长河|河水|湖泊|湖水/u],
  [['consumer_electronics','screen'],/电视机|电视屏幕|显示器|电脑屏幕/u],
  [['vegetation','plant'],/树丛|树木|森林|丛林|树冠/u],
  [['arthropods','insect'],/甲虫|蝴蝶|瓢虫|蜜蜂|蜻蜓|蚂蚁/u]
];
export function sceneAgreement(text,tags,confidence,anchor,strong=new Set()){
  if(confidence>=.5&&families.some(([labels,words])=>words.test(text)&&
    (anchor&&labels.every(t=>tags.has(t))||
     confidence>=.58&&labels.length>=2&&labels.every(t=>strong.has(t)))))return true;
  return sceneDescription(text,tags);
}

export function sceneDescription(text,tags){
  return scenes.some(([labels,a,b])=>labels.some(t=>tags.has(t))&&a.test(text)&&b.test(text.replace(a,'')));
}
