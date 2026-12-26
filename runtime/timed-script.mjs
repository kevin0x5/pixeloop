import { Invalid } from './domain.mjs';
import { flowRanks, storyFlow } from './story-flow.mjs';

const range = /^(\d{1,2}):([0-5]\d):([0-5]\d)[,.](\d{1,3})\s*-->\s*(\d{1,2}):([0-5]\d):([0-5]\d)[,.](\d{1,3})$/u;
const ms = ([h,m,s,f])=>((Number(h)*60+Number(m))*60+Number(s))*1000+Number(f.padEnd(3,'0'));
const tick = (t,fps)=>Math.ceil(t*fps/1000);

// Original subtitle times are in milliseconds. Repeatedly scaling rounded
// frames moves both the captions and the cuts anchored to those captions.
// Only use the original clock while it still describes the edited timeline.
export function subtitleClock(scenes,oldFps,newFps,{keepTail=false}={}){
  const scale=n=>Math.round(n*newFps/oldFps);
  const cuts=[0,...scenes.map(s=>scale(s.endFrame))];
  const cues=scenes.map(s=>s.cues.map(c=>{
    const ms=s.captionsOnly&&c.sourceMs;
    if(!ms||tick(ms[0],oldFps)!==s.startFrame+c.startFrame||
       tick(ms[1],oldFps)!==s.startFrame+c.endFrame)return null;
    const start=tick(ms[0],newFps),end=tick(ms[1],newFps);
    if(end<=start)throw new Invalid('当前帧率下有字幕短于一帧，请选择更高帧率。');
    return {start,end};
  }));
  for(const [i,s] of scenes.entries()){
    const first=cues[i][0],last=cues[i].at(-1);
    if(i&&first&&s.cues[0].startFrame===0)cuts[i]=first.start;
    if(last&&s.cues.at(-1).endFrame===s.frames){
      cuts[i+1]=keepTail&&i===scenes.length-1?Math.max(last.end,cuts[i+1]):last.end;
    }
  }
  // Preserve a full second per scene, also for a sub-second final cue.
  const total=cuts[scenes.length]=Math.max(cuts.at(-1),scenes.length*newFps);
  for(let i=1;i<scenes.length;i++){
    cuts[i]=Math.max(cuts[i-1]+newFps,Math.min(cuts[i],total-(scenes.length-i)*newFps));
  }
  return scenes.map((s,i)=>({from:cuts[i],to:cuts[i+1],cues:cues[i]}));
}

export function readSrt(source) {
  if(typeof source!=='string'||!source.trim()||source.length>64000||/[\u0000\uFFFD]/u.test(source))
    throw new Invalid('请选择 UTF-8 编码的 SRT 字幕文件。');
  const blocks=source.trim().replace(/\r\n?/gu,'\n').split(/\n[ \t]*\n+/u);
  if(blocks.length>120)throw new Invalid('一次最多导入 120 条字幕，请分段导入。');
  let previous=0;
  return blocks.map((block,i)=>{
    const lines=block.trim().split('\n');
    if(/^\d+$/u.test(lines[0].trim()))lines.shift();
    const stamp=lines.shift()?.trim().match(range);
    const text=lines.join('\n').replace(/<\/?(?:i|u|b)>/giu,'').trim();
    const problem=reason=>new Invalid('第 '+(i+1)+' 条字幕'+reason+'。');
    if(!stamp||text.includes('-->'))throw problem('的时间码或分隔空行不正确');
    if(!text||text.length>160)throw problem('需要 1–160 个字符');
    const startMs=ms(stamp.slice(1,5)),endMs=ms(stamp.slice(5,9));
    if(startMs<previous)throw problem('和上一条重叠或顺序不正确');
    if(endMs<=startMs||endMs>180000)throw problem('的结束时间须晚于开始时间且在 3 分钟内');
    previous=endMs;
    return {text,startMs,endMs};
  });
}

// Dynamic programming keeps a thought together. A silence, completed
// sentence or change of subject is a better cut than a conjunction.
// Boundaries fall only between cues, never on top of speech.
function chapters(rows,frames,fps) {
  const paths=Array(rows.length+1);
  paths[0]={cost:0,cuts:[0]};
  for(let i=0;i<rows.length;i++){
    if(!paths[i])continue;
    const start=paths[i].cuts.at(-1);
    for(let j=i+1;j<=Math.min(i+8,rows.length);j++){
      const left=rows[j-1],right=rows[j];
      const end=right?right.first:frames;
      if(end-start<fps||paths[i].cuts.length>60)continue;
      const pause=right?(right.first-left.last)/fps:0;
      const continuation=right && /^(?:另?一路|并且|同时|而且|以及|and\b|or\b|which\b)/iu.test(right.text);
      const next=right && /^(?:接下来|然后|最后|但是|然而|随后|next\b|finally\b|however\b)/iu.test(right.text);
      const boundary=right?Math.min(2,pause*2)+Number(/[。？！.!?]$/u.test(left.text))+Number(next)-3*Number(continuation):0;
      const cost=paths[i].cost + 1.6 + Math.abs((end-start)/fps-4)*.55 - boundary;
      if(!paths[j] || cost<paths[j].cost)paths[j]={cost,cuts:[...paths[i].cuts,end]};
    }
  }
  const path=paths.at(-1);
  if(!path)throw new Invalid('字幕过于密集，请合并相邻短句后再试。');
  return path.cuts;
}

export function timedScript(source,fps=30) {
  const rows=readSrt(source).map(c=>({...c,first:tick(c.startMs,fps),last:tick(c.endMs,fps)}));
  if(rows.some(c=>c.first>=c.last))throw new Invalid('有字幕短于一帧，请延长后再导入。');
  const frames=Math.max(fps,rows.at(-1).last);
  const cuts=chapters(rows,frames,fps);
  const clean=s=>s.replace(/\s+/gu,' ').replace(/[。.！!?？]+$/u,'').trim();
  const brief=rows.map(c=>c.text).join('\n');
  const flow=storyFlow(brief);
  // If several parallel branches are spoken in the same cue they share
  // an onset. Only anchor labels with an unambiguous ordered match.
  if(flow){
    const {groups,steps}=flowRanks(flow);
    let cursor=0;
    const beats=groups.map(group=>{
      const at=rows.findIndex((r,i)=>i>=cursor&&r.text.includes(group[0].label));
      if(at===-1)return -1;
      cursor=at;
      return (rows[at].first+.24*(rows[at].last-rows[at].first))/frames;
    });
    if(steps===beats.length && beats.every((t,i)=>t>=0&&(!i||t>beats[i-1])))flow.story.beats=beats;
  }
  const scenes=cuts.slice(1).map((end,i)=>{
    const start=cuts[i];
    const group=rows.filter(c=>c.first>=start&&c.first<end);
    const cues=group.map(c=>({text:c.text,startFrame:c.first-start,endFrame:c.last-start,
      sourceMs:[c.startMs,c.endMs],punctuation:'verbatim'}));
    const heading=clean(group[0].text).split(/[，,:：；;、]/u).find(Boolean)||group[0].text;
    const title=flow?clean(rows[0].text):heading;
    return {id:'sub-'+(i+1),title:Array.from(title||heading).slice(0,24).join(''),frames:end-start,cues,captionsOnly:true,
      ...(flow?{layout:'flow',motion:'hold',transition:'cut',
        flow:{...flow,story:{...flow.story,from:start/frames,to:end/frames}}}:{layout:'title',motion:'reveal'})};
  });
  return {duration:frames/fps,fps,scenes,brief:brief.slice(0,8000),count:rows.length};
}
