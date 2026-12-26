import {Invalid} from './domain.mjs';
import {phoneDelivery,explainShort,minuteDuration} from './short-explainer.mjs';

export function creationFormat(brief, supplied={}, settings={}){
  const normalized=brief.normalize('NFKC');
  function first(pattern,convert){
    const values=[...new Set(Array.from(normalized.matchAll(pattern),m=>convert(m[1])))];
    return values.length===1?values[0]:undefined;
  }
  const science=explainShort(normalized);
  const durations=new Set();
  for(const match of normalized.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*(?:秒钟?|seconds?\b|s\b)/gi)){
    const before=normalized.slice(0,match.index).trimEnd(),after=normalized.slice(match.index+match[0].length).trimStart();
    if(science&&(/[:：]$/u.test(before)&&!/(?:时长|总长|片长|duration|length)\s*[:：]$/iu.test(before)||
        /(?:周期|经过|耗时|间隔|用时|重放|慢放|时差|曝光|每隔|每|开头|片头|片尾|前|最后|后|慢|快|需要|只需|只要|多|不到|用掉|等待了|延迟|相差)(?:是|为|约|[:：])?\s*$/u.test(before)||
        /^(?:一次|钟后|钟内|钟时|\/|一圈|一帧|后|内|能|会|钟一次|落地|到达|走|跑|飞|通过|传播|发生|钟一|一[次圈趟]|摆动)/u.test(after)))continue;
    if(!/(?:从|降到|降至|升至|提高到|提升至|缩短到|缩短至|由|变为|第|停留|停顿|持续|保持|等待|停|停顿约|留足|给它|保留)$/u.test(before)&&
        !/^(?:处|时|后|内|开始|出现)/u.test(after))durations.add(Number(match[1]));
  }
  const fromText={
    duration:first(/(?:总长|片长|时长)\s*(?:为|约|是|:)?\s*(\d+(?:\.\d+)?)\s*秒/g,Number)??(science?(minuteDuration(normalized)??
      first(/(\d{1,3})[-\s]?seconds? (?:vertical )?(?:science )?(?:short|video|film|explainer|animation)/gi,Number)??
      first(/(\d{1,3}(?:\.\d+)?)\s*秒(?:钟)?(?:的)?(?:科普|讲解|竖屏|动画|短片|短视频|视频)/gu,Number)):undefined)??(durations.size===1?[...durations][0]:undefined),
    fps:first(/(?:^|[^\d.])(\d{1,3})\s*(?:fps\b|帧\s*\/\s*秒|帧率|帧(?=[，,。 、\s]|$))/gi,Number)??first(/(?:720|1080)p(\d{2,3})\b/gi,Number),
    resolution:first(/(?<!\d)(720p|1080p)(?=\d{2,3}\b|\b)/gi,s=>s.toLowerCase()),
    aspectRatio:first(/(4\s*:\s*5|16\s*:\s*9|9\s*:\s*16)/g,s=>s.replace(/\s/g,'')),
  };
  const format={};
  for(const key of Object.keys(fromText)){
    const value=supplied[key]??fromText[key]??settings[key];
    if(value!==undefined)format[key]=value;
  }
  if(!format.aspectRatio){
    if(/横屏|横版/u.test(normalized)&&!/竖屏|竖版/u.test(normalized))format.aspectRatio='16:9';
    else if(!/横屏|横版/u.test(normalized)&&phoneDelivery(normalized))format.aspectRatio='9:16';
  }
  const fps=format.fps??30;
  if(!Number.isInteger(fps)||fps<1||fps>120||format.duration!==undefined&&(!Number.isFinite(format.duration)||
      format.duration<1||format.duration>180||Math.abs(format.duration*fps-Math.round(format.duration*fps))>1e-7)||
      format.resolution!==undefined&&!['720p','1080p'].includes(format.resolution)||
      format.aspectRatio!==undefined&&!['16:9','4:5','9:16'].includes(format.aspectRatio))throw new Invalid('请检查影片时长、帧率、分辨率和画幅。');
  return format;
}
