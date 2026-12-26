import { Invalid } from './domain.mjs';
import { demonstration } from './brief-structure.mjs';

const countOf=v=>/^\d+$/u.test(v)?Number(v):v==='两'?2:'零一二三四五六七八九'.indexOf(v);
const short=(v,n)=>typeof v==='string'&&v.trim().length>0&&v.length<=n&&!/[\x00-\x1f]/u.test(v);
const allowed=(obj,keys)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>keys.includes(k));
const literal=v=>short(v,18)&&/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/u.test(v)&&Number.isSafeInteger(Math.ceil(Number(v.replaceAll(',',''))));

// Validate the same editable payload on creation and when opening a project.
export function readPresentation(c){
  const v=c.presentation;
  if(c.motif==='metrics'){
    if(!allowed(v,['rows','notes','english'])||!Array.isArray(v.rows)||!v.rows.length||v.rows.length>3||
      !v.rows.every(m=>allowed(m,['label','before','after','unit'])&&short(m.label,24)&&literal(m.before)&&literal(m.after)&&
        typeof m.unit==='string'&&/^[%％\p{L}°/µ²³]{0,8}$/u.test(m.unit))||
      !Array.isArray(v.notes)||v.notes.length>2||!v.notes.every(s=>short(s,32))||typeof v.english!=='boolean')
      throw new Invalid('数值对照需要完整的标签、原值、现值和一致的单位。');
  }else if(c.motif==='records'){
    if(!allowed(v,['source','fields','output','count','keep'])||!short(v.source,10)||!short(v.output,14)||
      !Array.isArray(v.fields)||!v.fields.length||v.fields.length>3||!v.fields.every(s=>short(s,8))||
      !Number.isInteger(v.count)||v.count<2||v.count>6||v.keep!==v.count-1)
      throw new Invalid('批量处理示意需要输入、字段和去重后能核对的行数。');
  }else if(v!==undefined)throw new Invalid('请核对连续镜头类型。');
  if(v!==undefined)return structuredClone(v);
}

function documents(text){
  if(demonstration(text)!=='records'||/截图|录屏|真实|附件|不去重|重复.{0,5}(?:两|二|2|三|3)[个张条份]/u.test(text))return;
  const src=text.match(/([二两三四五六\d]+)\s*[张个份条封笔]?\s*([\p{Script=Han}]{1,8}?)(?=拖|导入|上传|放入|[，。,；;]|$)/u);
  const dst=text.match(/(?:导出|生成|保留|剩下|得到)(?:只有|只剩|仅有|一个|一份|包含)?\s*([一二两三四五六\d]+)\s*行(?:的)?\s*([\p{Script=Han}]{1,14})?/u);
  const field=text.match(/(?:提取|识别|读取|抽取)(?:出)?\s*([^，,。；;]{1,26})/u);
  if(!src||!dst||!field||!/重复|去重/u.test(text)||!/拖|导入|上传/u.test(text))return;
  const count=countOf(src[1]),keep=countOf(dst[1]);
  const fields=field[1].split(/(?:和|与|、|以及)/u).map(s=>s.trim());
  if(count<2||count>6||keep!==count-1||fields.length>3||fields.some(s=>!short(s,8)))return;
  return {count,keep,fields,source:src[2],output:dst[2]||'导出结果'};
}

// Each cue is anchored in the drawing clock. Adjacent edits preserve the
// object identities and occlusion order, even on a direct seek.
export function presentationShots(d,structure){
  const {changes,rest,body}=structure;
  if(/纯文字|只用文字|无文字|无字(?:$|[，,。])|实拍|录屏|禁止|不要|示例代码|好评率|证言|https?:|text.only/iu.test(body))return;
  const docs=documents(body);
  let motif,presentation,actions,cuts,cues;
  if(docs&&!changes.length&&d.duration>=4){
    motif='records';
    presentation=docs;
    actions=['拖入'+docs.count+'份'+docs.source,'逐份提取'+docs.fields.join('、'),'标记重复行，保留其他记录','导出'+docs.keep+'行'+docs.output];
    cuts=[0,.22,.495,.765,1];
    cues=[[.161,'click','drop',.24,{pan:-.18}],[.45,'shimmer','extract',.16],
      [.562,'tick','flag',.22],[.684,'click','deduplicate',.25],[.859,'chime','export',.24,{pan:.16}]];
  }else{
    if(!changes.length||changes.length>3||d.duration<Math.max(2.5,changes.length*2.1)||
       structure.facts.length||rest.length>2||rest.some(s=>!short(s,32)||/\d,\d|^(?:立即|欢迎|马上|预约|试用|报名)/u.test(s))||
       !changes.every(m=>literal(m.before)&&literal(m.after)))return;
    motif='metrics';
    presentation={rows:changes,notes:rest,english:!/\p{Script=Han}/u.test(body)};
    actions=changes.map(m=>m.label+' · '+m.before+' '+m.unit+' → '+m.after+' '+m.unit);
    const width=.81/changes.length;
    cuts=[0,...changes.slice(1).map((_,i)=>width*(i+1)),1];
    cues=changes.flatMap((_,i)=>[[width*(i+.18),'tick','baseline',.16,{pan:-.2}],
      [width*(i+.87),i===changes.length-1?'chime':'pop','reading',.23,{pan:.2}]]);
  }
  return actions.map((action,i)=>{
    const from=cuts[i],to=cuts[i+1];
    return {role:actions.length===1?'single':!i?'opening':to===1?'closing':'detail',
      energy:3,action,sounds:cues.filter(([t])=>t>=from&&t<to),
      scene:{title:d.hero,layout:'continuous',motion:'hold',lines:[],
        continuous:{motif,from,to,clean:true,presentation:structuredClone(presentation)}}};
  });
}
