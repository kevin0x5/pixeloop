import {cantoneseMatch,sceneAgreement,sceneDescription,repeatedReading} from './dialect-match.mjs';

// Local visual concepts and pronunciation hints for choosing stills.
export const compact=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu,'');
const photoTerms={
  cat:'猫咪|小猫|猫|貓|猫儿|猫仔|貓仔',dog:'小狗|狗狗|犬|狗|狗仔|狗儿',bird:'鸟|鳥|雀仔|麻雀',fish:'鱼|魚',butterfly:'蝴蝶',insect:'昆虫|昆蟲|虫子|虫儿|虫仔|虫虫|虫豸',
  animal:'动物|動物',flower:'捧花|花束|花朵|花瓣|鲜花|花卉|朵花|开花|花蕊|花儿|花苞|花骨朵|花仔|樱花|櫻花|桃花|梨花|梅花|荷花|莲花|菊花',blossom:'花开|开花|花瓣|樱花|櫻花|桃花|梨花|梅花',bouquet:'捧花|花束|鲜花|花球|花捧',plant:'植物',tree:'树木|大树',leaf:'树叶|叶片|叶子',
  forest:'森林|树林|林子|山林|雨林|林地',mountain:'山峰|高山|山脉|山顶|山头|山岭|山峦|山脈',sky:'天空|蓝天|夜空|星空',cloud:'云层|云朵|白云',
  sunset:'日落|落日|夕阳|晚霞',beach:'海滩|沙滩|海灘|沙灘|海滨浴场',shore:'海岸|海边|岸边',ocean:'海洋|大海|海面',lake:'湖泊|湖面|湖底|湖水|湖边|湖畔|湖邊',
  river:'河流|河水|河道|河涌|小河|江河|江水',waterfall:'瀑布',snow:'积雪|雪地|下雪|雪景|雪中|雪花|雪山|冰雪|大雪|落雪|雪堆|積雪',building:'建筑|大楼',
  bridge:'桥梁|大桥|石桥|天桥|吊桥|小桥|座桥|石拱桥|拱桥|桥墩|大橋|石橋|吊橋|拱橋|橋樑|座橋',car:'汽车|小车|房车|轿车|小汽车|私家车|小轿车|私家車|汽車',bicycle:'脚车|腳車|洋马儿|脚踏車|自行车|单车|單車|自行車|脚踏车|腳踏車',motorcycle:'摩托车|摩托|电单车|電單車',train:'火车|火車|列车|火车站|动车|高铁',airplane:'飞机|飛機|航班|客机|班机|飞机场',aircraft:'飞行器|飞机|飛機|客机',
  boat:'船只|小船|小舟|艇仔|小艇',food:'食物|美食',fruit:'水果',coffee:'咖啡',cup:'杯子|茶杯|这杯|那杯|一杯',
  plate:'盘子|餐盘',spoon:'勺子|汤匙|调羹|羹匙|匙羹|湯匙',drink:'饮料|饮品',computer:'电脑|计算机',
  garden:'花园|庭院',grass:'草地|草坪',field:'田野|田地',rock:'岩石|石头|石子|碎石|石块|砾石',desert:'沙漠',road:'公路|马路|道路',
  rain:'雨天|下雨|雨滴|落雨|下大雨|雨水|大雨|落大水|落大雨|暴雨|阵雨|雨点',taxi:'出租车|的士|出租車|计程车|計程車',refrigerator:'冰箱|雪柜|雪櫃',potato:'土豆|洋芋|马铃薯|薯仔',corn:'玉米|苞谷|包谷|玉蜀黍|粟米',peanut:'花生|落花生|土豆仁|花生米',pineapple:'菠萝|凤梨|菠蘿|鳳梨',city:'城市|市区',night:'夜晚|夜景',sunrise:'日出|朝霞',horse:'马匹|小马|匹马|骏马|白马|马儿|马背|骑马',rabbit:'兔子|小兔|兔仔',
  apple:'苹果|蘋果',lemon:'柠檬',orange:'橙子|橙仔',bread:'面包|麵包|麪包',bowl:'碗里|瓷碗',bottle:'瓶子|水瓶',cake:'蛋糕',
  desk:'书桌|办公桌',keyboard:'键盘',camera:'相机',laptop:'笔记本电脑',watch:'手表',clock:'时钟|钟表',
  rocket:'火箭|运载器',satellite:'卫星',planet:'行星',star:'星星|星空',galaxy:'星系',earth:'地球',
  microscope:'显微镜',cell:'细胞',leaflet:'传单',sand:'沙子|沙粒',seed:'种子',sprout:'发芽|幼芽',
  person:'人物|行人|人像|肖像',people:'人们|人群|人像|肖像',tripod:'三脚架',roadway:'公路|马路',bus:'公交车|公交車|巴士|公车|公車|公共汽車|公共汽车|大巴',truck:'卡车|货车|大货车|貨車',
  television:'电视|電視|电视机|電視機|彩电',screen:'屏幕|螢幕|荧幕',phone:'手机|电话|手提电话|手機|電話|行动电话|流动电话|手提機|手提机',flag:'旗帜|国旗',coin:'硬币|钱币',money:'钱币|纸币',document:'文档|文件',book:'书本|书籍',moon:'月球|月亮|月面|月牙',sun:'太阳|阳光',astronaut:'宇航员|航天员',
  umbrella:'雨伞|阳伞',chair:'椅子|座椅',table:'桌子|餐桌',sofa:'沙发',lamp:'台灯|灯具',window:'窗户|窗子',door:'房门|大门',
  temple:'寺庙|庙宇|寺院',tower:'高塔|塔楼',roof:'屋顶|屋檐',brick:'砖块|砖墙|砖头|地砖',fence:'围栏|栅栏',
  castle:'城堡',house:'房屋|房子|屋子|房舍|屋企|民居|住宅|间屋|厝边',church:'教堂|礼拜堂|天主堂|教会|教會|禮拜堂',street:'街道|街头',railway:'铁路|铁轨',tunnel:'隧道',
  beachball:'沙滩球',ball:'皮球|圆球',wheel:'车轮|轮子',engine:'发动机|引擎',ship:'轮船|船舶',sailboat:'帆船',
  mushroom:'蘑菇|菌菇',branch:'树枝|枝条',cactus:'仙人掌',palm:'棕榈',rose:'玫瑰',sunflower:'向日葵',
  bee:'蜜蜂',ant:'蚂蚁',duck:'鸭子|小鸭',owl:'猫头鹰',panda:'熊猫|熊貓|貓熊',elephant:'大象',penguin:'企鹅',
  deer:'小鹿|梅花鹿',sheep:'绵羊|羊群',turtle:'乌龟|海龟',whale:'鲸鱼|鲸类',coral:'珊瑚',
  water:'水面|水滴|水流',wave:'海浪|浪花',ice:'冰块|冰面',volcano:'火山',
  lightning:'闪电',fire:'火焰|火苗',smoke:'烟雾|浓烟',sandwich:'三明治',vegetable:'蔬菜',rice:'大米|米饭',
  banana:'香蕉',strawberry:'草莓',egg:'鸡蛋|蛋壳',tomato:'番茄|西红柿|洋柿子|番柿',pizza:'披萨|比萨',milk:'牛奶',
  piano:'钢琴',violin:'小提琴',guitar:'吉他',headphones:'耳机',glasses:'眼镜',helmet:'头盔',shoe:'鞋子'
};
export const latin=s=>' '+s.toLowerCase().replace(/[^a-z]+/g,' ').trim()+' ';
export const asWord=(sentence,label)=>/^[a-z\d ]+$/i.test(label)?
  (' '+sentence.toLowerCase().replace(/[^a-z\d]+/g,' ')+' ').includes(' '+label.toLowerCase()+' '):
  compact(sentence).includes(compact(label));
const plural=s=>/(?:ch|sh|s|x|z)$/u.test(s)?s+'es':/[^aeiou]y$/u.test(s)?s.slice(0,-1)+'ies':s+'s';
const stems=new Map(Object.keys(photoTerms).map(key=>[plural(key),key]));
const concepts=s=>s.toLowerCase().split(/[,/_ -]+/).filter(w=>w.length>=3&&!/^(?:adult|young|other|processed|object)$/u.test(w))
  .map(w=>stems.get(w)??w);

function mentioned(text,token){
  // A short place name may end with a structure type. Do not infer a
  // landmark from an arbitrary substring in long prose.
  if(token==='bridge'&&/^(?:(?:再|先)?[看睇])?[\p{Script=Han}]{2,7}[桥橋][。！？]?$/u.test(text.trim())&&
     !/天[桥橋]底|搭[桥橋]|鼻[桥橋]|[鹊鵲][桥橋]|心[桥橋]|断[桥橋]残雪/u.test(text))return true;
  if(token==='potato')text=text.replace(/土豆仁/gu,'');
  if(token==='cat')text=text.replace(/熊[猫貓]|貓熊|[猫貓][头頭][鹰鷹]|[猫貓]眼石/gu,'');
  if(token==='flower'||token==='blossom')text=text.replace(/梅花鹿|莲花座|桃花运/gu,'');
  if(token==='bicycle')text=text.replace(/[电電][单單][车車]/gu,'');
  if(token==='taxi')text=text.replace(/的士气|的士兵|的士官|的士卒/gu,'');
  if(token==='snow')text=text.replace(/雪花屏|雪花点/gu,'');
  if(token==='apple')text=text.replace(/苹果(?:公司|手机|电脑|系统|手表)/gu,'');
  if(token==='dog')text=text.replace(/热狗|海狗/gu,'');
  if(token==='fish')text=text.replace(/[鲸鯨鳄鱷章][鱼魚]/gu,'');
  return asWord(text,token)||asWord(text,plural(token))||
    Object.hasOwn(photoTerms,token)&&photoTerms[token].split('|').some(key=>text.includes(key));
}
// Restrict sound-alikes to words supported independently by this photo.
// Single syllables produce too many unrelated hits in Mandarin.
export function subjectAliases(item){
  const words=new Set();
  for(const label of item.labels??[]){
    if(!(label.confidence>=.75))continue;
    for(const token of concepts(label.name)){
      if(!Object.hasOwn(photoTerms,token))continue;
      for(const word of photoTerms[token].split('|'))if(word.length>=2)words.add(word);
    }
  }
  return [...words];
}

// Accept only complete, interchangeable names. A crop, color, camera
// angle, specific location or person in a filename must not be inferred.
const nameGroups=[
  '的士|出租车|出租車|计程车|計程車','单车|單車|自行车|自行車|脚踏车|腳踏車|脚车|腳車',
  '电单车|電單車|摩托车|摩托車','巴士|公交车|公交車|公车|公車|公共汽车|公共汽車',
  '电视|電視|电视机|電視機','冰箱|雪柜|雪櫃','手机|手機|手提电话|手提電話',
  '土豆|洋芋|马铃薯|馬鈴薯|薯仔','菠萝|菠蘿|凤梨|鳳梨','玉米|苞谷|包谷|粟米',
  '大桥|大橋|桥梁|橋樑','湖泊|湖边|湖邊|湖面|湖水|湖底|湖畔','礼拜堂|禮拜堂|教堂',
  '花束|捧花','雨天|落雨|下雨','落大雨|下大雨|大雨','屋企|房屋|房子|屋子|住宅'
].map(s=>s.split('|'));
function familiarName(filename,text){
  const name=filename.replace(/\.[^.]+$/u,'').trim();
  const group=nameGroups.find(g=>g.includes(name));
  if(!group)return false;
  if(group.includes('单车'))text=text.replace(/[电電][单單][车車]/gu,'');
  if(group.includes('的士'))text=text.replace(/的士[气兵官卒]/gu,'');
  if(group.includes('大桥')&&mentioned(text,'bridge'))return true;
  if(group.includes('土豆'))text=text.replace(/土豆仁/gu,'');
  return group.some(s=>text.includes(s));
}

export function classified(item,text,min=.50){
  const found=new Set();
  for(const label of item.labels??[]){
    if(!(label.confidence>=min))continue;
    for(const token of concepts(label.name)){
      // A tentative broad class cannot identify a concrete subject.
      if(label.confidence<.75&&/^(?:animal|plant|food|fruit|vehicle|object|structure)$/u.test(token))continue;
      if(mentioned(text,token))found.add(token);
    }
  }
  return found.size;
}

// Several related objects support a setting, never the exact identity of
// a drink, a person or an event. Keep this weaker than a literal match.
export function setting(item,text){
  const tags=new Set((item.labels??[]).filter(l=>l.confidence>=.66).flatMap(l=>concepts(l.name)));
  return [
    [/咖啡|下午茶|coffee|tea time/iu,['cup'],['spoon','saucer','plate']],
    [/办公|学习|工作台|workspace|office/iu,['computer','laptop','keyboard'],['desk','mouse','monitor','book']],
    [/做饭|烹饪|厨房|cooking|kitchen/iu,['pot','stove','pan'],['utensil','knife','food']],
    [/通勤|交通|堵车|traffic|commute/iu,['bus','car','bicycle','truck'],['road','street','bridge']],
    [/海滩|沙滩|海灘|沙灘|海港|海湾|beach(?:es)?\b/iu,['ocean'],['land','outdoor','shore','sand']],
    [/结冰|冰冻|冰封|冰面|冻住|freezing|icy road/iu,['snow','ice'],['frozen','winter']],
    [/海岸|海边|海滨|coast|seaside/iu,['water','ocean'],['sand','beach','wave']]
  ].some(([topic,a,b])=>topic.test(text)&&a.some(k=>tags.has(k))&&b.some(k=>tags.has(k)));
}

// Require a surviving character or a distinctive classifier next to the
// noun. A loosely similar sound alone is not enough to move a photo.
const classifiers={flag:'面',chair:'把',book:'本',flower:'朵',tree:'棵',umbrella:'把',
  horse:'匹',bicycle:'辆',car:'辆',truck:'辆',motorcycle:'辆',train:'列',airplane:'架',boat:'艘',
  forest:'片',bee:'只',insect:'只',elephant:'头',snow:'场',lake:'片',bus:'辆',aircraft:'架',house:'间',
  ship:'艘',coin:'枚',bridge:'座',mountain:'座',river:'条',fish:'条',leaf:'片',guitar:'把'};
function nearSyllable(a,b){
  if(a.length<2||b.length<2)return false;
  const plain=s=>s.replace(/^(?:j|q|x)/,'j').replace(/^([csz])h/,'$1').replace(/ng$/,'n');
  if(plain(a)===plain(b))return true;
  // One regional onset shift, with the rest of the syllable intact.
  if((a.length>=3||a.endsWith('u'))&&a.slice(1)===b.slice(1)&&
     /^(?:nl|ln|fh|hf)$/u.test(a[0]+b[0]))return true;
  const nasal=s=>s.replace(/ng$/,'n');
  return /^[a-z]+[aeiou]n$/u.test(nasal(a))&&nasal(a).slice(0,-2)===nasal(b).slice(0,-2)&&
    /[aeiou]n$/u.test(nasal(b));
}

function echoes(term,token,parts,keys,confidence,dense,exactOnly=false){
  const key=keys.get(term)?.[1];
  if(!key||term.length<2)return false;
  const target=latin(key).trim().split(' ');
  if(term.length!==target.length)return false;
  for(const [plain,sound] of parts){
    const chars=compact(plain),heard=latin(sound).trim().split(' ');
    if(!sound||chars.length!==heard.length||!/^\p{Script=Han}+$/u.test(chars))continue;
    for(let i=0;i<=heard.length-target.length;i++){
      const literal=target.some((_,j)=>chars[i+j]===term[j]);
      const unit=classifiers[token],number=/[这那一二两三四五六七八九十几每]/u;
      const counted=unit&&i>=2&&number.test(chars[i-2]);
      if(!literal&&(exactOnly||!(counted&&chars[i-1]===unit)))continue;
      const diff=target.flatMap((s,j)=>s===heard[i+j]?[]:[j]);
      if(!diff.length)return true;
      if(exactOnly||diff.length!==1)continue;
      const j=diff[0],a=target[j],b=heard[i+j];
      if(confidence>=.4&&nearSyllable(a,b))return true;
      if(!dense||!literal||!unit)continue;
      // A multi-syllable noun with one corrupt syllable must also have
      // the correct measure word, in the right place, after a number.
      if(confidence>=.7&&target.length>=3&&counted&&
         (chars[i-1]===unit||keys.get(unit)?.[1]===heard[i-1]))return true;
      // If the measure word is part of the expression, tolerate a
      // missing or added nasal ending only on that syllable.
      if(j===0&&term[0]===unit&&i>0&&number.test(chars[i-1])&&
         a.replace(/ng?$/u,'')===b.replace(/ng?$/u,''))return true;
    }
  }
  return false;
}

function candidates(item){
  const list=[];
  for(const {name,full,inner,rank,peak} of item.candidates??[]){
    if(!(rank<=8&&full>=.05&&inner>=.05))continue;
    const prominent=rank<=5&&full>=.28&&full>=peak*.72;
    const consistent=Math.max(full,inner)>=.16&&full*inner>=.014;
    if(!prominent&&!consistent)continue;
    const term=stems.get(name)??name;
    if(!Object.hasOwn(photoTerms,term)||/^(?:animal|plant|person|people|water|food|sky)$/u.test(term))continue;
    list.push([term,Math.sqrt(full*inner)]);
  }
  return list;
}

// Request local pronunciation keys for plausible subjects only. Do not
// expose provisional aliases to ordinary exact-phonetic matching.
export function readingTerms(item){
  const tags=[...candidates(item).map(([tag])=>tag),
    ...(item.labels??[]).filter(l=>l.confidence>=.4).flatMap(l=>concepts(l.name))];
  const terms=tags.flatMap(t=>Object.hasOwn(photoTerms,t)?photoTerms[t].split('|'):[]);
  return [...new Set([...terms.filter(s=>s.length>=2),...tags.map(t=>classifiers[t]).filter(Boolean)])];
}

export function photoSupport(text,item){
  if(!text||item.video)return;
  let weight=item.name&&familiarName(item.name,text) ? .75 : 0;
  for(const [term,strength] of candidates(item)){
    if(mentioned(text,term))weight=Math.max(weight,strength);
  }
  // Geometric repetition is a clue to texture, not an identification.
  if(item.regularSurface&&/(?:条纹|砖墙|地砖|墙砖|瓷砖|屋瓦|栅栏|百叶窗|格栅|窗格|棋盘|网格|方格|规则的?线条|等距的?线条)|\b(?:stripes?|striped|bricks?|tiles?|grid|fence|blinds|checkerboard)\b/iu.test(text))
    weight=Math.max(weight,.13);
  if(weight)return {weight,why:'context'};
}

// Weak speech can suggest a photo if two independent labels agree in
// that clause. The audible noun must retain a character, and its other
// label (for example the category) must be literally present elsewhere.
export function pairedSubject(parts,item,keys){
  if(item.video||!keys||!parts.length)return;
  const tags=new Set((item.labels??[]).filter(l=>l.confidence>=.75).flatMap(l=>concepts(l.name)));
  if(tags.size<2)return;
  for(const [plain,sound] of parts){
    const text=compact(plain);
    if(!sound||text.length<5)continue;
    const known=[...tags].filter(t=>Object.hasOwn(photoTerms,t)&&mentioned(plain,t));
    for(const t of tags){
      if(!Object.hasOwn(photoTerms,t)||known.includes(t)||!known.length)continue;
      const second=photoTerms[t].split('|').some(term=>{
        if(term.length<2||![...term].some(c=>text.includes(c)))return false;
        if(!known.some(other=>photoTerms[other].split('|').some(w=>w.length>=2&&
           !term.includes(w)&&!w.includes(term)&&plain.includes(w))))return false;
        return echoes(term,t,[[plain,sound]],keys,1,false);
      });
      if(second)return {weight:1,why:'sound'};
    }
  }
}

// Weak ASR rows never become transcript text or crop instructions.
// Compare each clause independently so a rejected noun cannot be rescued
// by a different sentence. The caller enforces a unique row and column.
export function dialectSupport(clauses,item,keys,anchor,brief,settings=[]){
  if(item.video||(!clauses.length&&!settings.length))return;
  const tags=new Set((item.labels??[]).filter(l=>l.confidence>=.6).flatMap(l=>concepts(l.name)));
  const strong=new Set((item.labels??[]).filter(l=>l.confidence>=.65).map(l=>l.name));
  const sceneTags=new Set((item.labels??[]).filter(l=>l.confidence>=.5).map(l=>l.name));
  for(const c of item.candidates??[]){
    if(c.rank<=4&&c.full>=.28&&c.inner>=.15&&c.full>=.72*c.peak)sceneTags.add(c.name);
  }
  const filename=(item.name??'').replace(/\.[^.]+$/u,'').trim();
  const name=keys?.get(filename)?.[0]??filename;
  const named=/^\p{Script=Han}{2,10}$/u.test(name)&&!/(?:示意|素材|相片|照片|图片|封面|视频)/u.test(name);
  for(const [text,sound,confidence,supportOnly] of clauses){
    const exact=named&&text.includes(name);
    const subjects=[...tags].filter(t=>Object.hasOwn(photoTerms,t)&&mentioned(text,t));
    if(confidence>=.40&&(confidence<.49||supportOnly)){
      const visual=subjects.some(tag=>!/^(?:sky|water|animal|plant|food|people|person|structure|land|outdoor|insect|fruit|vehicle|building)$/u.test(tag)&&
        photoTerms[tag].split('|').some(w=>w.length>=2&&text.includes(w)));
      if((exact||visual)&&(confidence>=.43||anchor||text.length>=6))return {weight:1,why:'context'};
    }
    if(confidence>=.35&&sceneAgreement(text,sceneTags,confidence,anchor,strong))return {weight:.9,why:'context'};
    if(confidence<.43||!sound&&!/\p{Script=Han}/u.test(text))continue;
    for(const tag of tags){
      if(!Object.hasOwn(photoTerms,tag)||subjects.includes(tag))continue;
      const category=subjects.some(t=>t!==tag&&photoTerms[t].split('|').some(w=>w.length>=2&&text.includes(w)));
      if(!category&&!anchor&&!classifiers[tag])continue;
      if(photoTerms[tag].split('|').some(term=>cantoneseMatch(term,text,{
        category,unit:classifiers[tag],anchor:anchor&&confidence>=.5,brief
      })))return {weight:.8,why:'sound'};
    }
    if(named&&anchor&&confidence>=.5&&cantoneseMatch(name,text,{anchor,brief}))return {weight:.8,why:'sound'};
  }
  if(named&&repeatedReading(name,clauses))return {weight:.8,why:'sound'};
  // Require two co-occurring cues and a strong visual label. No name or
  // phonetic match is allowed across a negative statement.
  if(settings.some(s=>sceneDescription(s,strong)))return {weight:.9,why:'context'};
}

// Require both an identical reading and a surviving character when
// matching a short photo name or a less certain phrase. No text overlays.
export function sameReading(parts,item,keys){
  if(item.video||!parts.length)return;
  const name=item.name.replace(/\.[^.]+$/u,'');
  const terms=subjectAliases(item);
  if(/^\p{Script=Han}{2,8}$/u.test(name))terms.push(keys.get(name)?.[0]??name);
  if(terms.some(term=>parts.some(pair=>!compact(pair[0]).includes(term)&&
     echoes(term,'',[pair],keys,0,false,true))))return {weight:1,why:'sound'};
}

export function soundSupport(sounds,item,keys,dense){
  if(!sounds.length||item.video)return;
  const tags=[...candidates(item).map(([t])=>[t,0]),
    ...(item.labels??[]).filter(l=>l.confidence>=.4).flatMap(l=>concepts(l.name).map(t=>[t,l.confidence]))];
  if(tags.some(([tag,confidence])=>Object.hasOwn(photoTerms,tag)&&
     photoTerms[tag].split('|').some(s=>echoes(s,tag,
       sounds.filter(([text])=>!compact(text).includes(s)),keys,confidence,dense))))
    return {weight:1,why:'sound'};
}
