// Shared by language selection and pronunciation matching. Casual wording
// alone can help match a photo, but must never force the audio language.
export const cantoneseCue=/[粤粵][语語]|[廣广][东東州府][話话]|(?:台山|佛山|[顺順]德)[話话]|白[话話](?=口播|[錄录]音|[講讲]解|旁白)|\b(?:cantonese|yue(?:[-_]hant)?[-_]hk|zh[-_](?:hk|mo))\b/iu;

// These substitutions are for matching only. Keep user text and audio,
// including the original dialect and timecodes, intact for delivery.
const substitutions=[
  [/毋[是係]|無係|勿是|弗是|唔[系係](?=[，,])|莫[是係]/gu,'不是'],
  [/甭使|毋使|免用|嘸通用|毋通用|唔使用|唔好擺|唔好摆|咪用|弗要用|勿要用|不要放/gu,'别用'],
  [/嗰部/gu,'那部'],[/呢部/gu,'这部'],[/嗰架/gu,'那架'],[/呢架/gu,'这架'],
  [/架車/gu,'辆车'],[/隻雀/gu,'只鸟'],[/落水雨/gu,'下雨'],[/行雷/gu,'打雷'],
  [/唔[系係]([^，。？！,!?係系]{1,16})[係系](?=.)/gu,'不是$1而是'],
  [/唔[系係]|毋係|毋是|唔是|不[系係](?=[這这那一隻])/gu,'不是'],
  [/唔好[拣揀]|莫[选選]|甭[选選]|毋通[选選揀]/gu,'不选'],
  [/唔好(?:用|放|睇)|莫用|甭用|勿用|別用|毋通(?:放|擺)|弗要放|咪放/gu,'别用'],
  [/冇|無有|沒有/gu,'没有'],[/並非/gu,'并非'],
  [/嗰隻/gu,'那只'],[/呢隻/gu,'这只'],[/隻/gu,'只'],
  [/嗰(?=[台部架辆個支张只幅朵棵條片])/gu,'那'],
  [/呢(?=[台部架辆個支张只幅朵棵條片件])/gu,'这'],
  [/兩/gu,'两'],[/個/gu,'个'],[/條/gu,'条'],
  [/紅色/gu,'红色'],[/綠色/gu,'绿色'],[/藍色/gu,'蓝色'],[/黃色/gu,'黄色']
];
export const exclusion=/(?:毋通|唔使|勿是|弗是|毋是|勿用|咪用|咪放|不要|别用|不选|不包括|不包含|没有|并非|不是|排除|唔[係系是]|毋[係是]|唔好|莫用|甭用|冇|並非|沒有|別用)|\b(?:except|without|not)\b/iu;
const correction=/(?:我?[说說讲講][错錯](?:了|咗|啦)|(?:我?[講说說讲])(?:毋著|毋着|岔了|差咗|錯哩|錯嘞)|更正一下|我是[说說]|我[係系][话話]|(?:^|[，,。…\s])(?:不[对對]|唔[啱岩])(?=[，,。…\s]|应[该該]|我[是係系])|\b(?:sorry[ ,]+)?i (?:mean|meant)\b)[，,。…\s]*/giu;

export const limitsSubject=text=>exclusion.test(text)||/\brather than\b/iu.test(text)||
  !text.matchAll(correction).next().done;

export function spokenHints(rows){
  const hints=rows.map(r=>({...r}));
  for(const [i,row] of hints.entries()){
    const m=[...row.text.matchAll(correction)].at(-1);
    if(m){
      const prefix=row.text.slice(0,m.index),end=m.index+m[0].length;
      const prev=hints[i-1];
      if(prev&&!/[\p{L}\p{N}]/u.test(prefix)&&row.start>=prev.end-.1&&row.start-prev.end<.75&&
         (row.confidence??1)>=.68&&prev.end-prev.start<4)prev.text='';
      row.spokenAt=row.start+(row.end-row.start)*end/row.text.length;
      row.text=row.text.slice(end);
    }
    if(/\p{Script=Han}/u.test(row.text)){
      for(const [pattern,replacement] of substitutions)row.text=row.text.replace(pattern,replacement);
      row.text=row.text.replace(/^(?:嗯+|呃+|诶+|欸+|嗱|咁樣|咁样|嗰個|那个)[，,、…\s]+/u,'');
    }
  }
  return hints;
}

// A negated action can share a decoder segment with
// an earlier description. Only return that first clause for visual context.
// A refusal, a correction or an unclear subject still vetoes the whole line.
export function earlierSetting(s){
  const pivot=/[，,。；;！!]\s*(?:[你我他她佢咱](?:们|們|哋)?|大家)(?:没有|沒有|冇)/u.exec(s);
  if(!pivot||limitsSubject(s.slice(0,pivot.index))||limitsSubject(s.slice(pivot.index+pivot[0].length)))return;
  if(/[选選用换換揀放改删刪]|[图圖]片|照片|相片|镜头|鏡頭|画面|畫面|纠正|想要|要求|取消/u.test(s)||
    /^(?:[说說讲講拍提叫指]|见过|見過|看见|看見|看到|睇到)/u.test(s.slice(pivot.index+pivot[0].length).trimStart()))return;
  const first=s.split(/[，,。；;！!]/u,1)[0].trim();
  if(first.length>=6)return first;
}

export function affirmed(s){
  if(!exclusion.test(s)&&!/\brather than\b/i.test(s))return s;
  const positive=s.match(/(?:不是|并非|不要|别用|不选|唔[係系是]|毋[係是]|唔好|並非|別用).+?(?:而[是係系]|改用|[换換]成|[应應][该該]是|[，,。；;]\s*(?:[是係]|[应應][该該][系係]|要用))(.+)$|\bnot\b.+?\bbut\b(.+)$|^(.+?)\brather than\b.+$/iu);
  const tail=positive?.slice(1).find(Boolean);
  return tail&&!exclusion.test(tail)?tail:'';
}
