// The grid is local and transient. Compare colour *inside* the subject with
// its surroundings so the same large sky or tabletop cannot decide a match.
export function describePhoto(item,hue){
  if(item.video)return item;
  const boxes=item.subjects?.filter(b=>b.length===4&&b.every(Number.isFinite)&&
    b[0]>=0&&b[1]>=0&&b[2]>0&&b[3]>0&&b[0]+b[2]<=1.0001&&b[1]+b[3]<=1.0001);
  const subject=boxes?.length?union(boxes):undefined;
  if(!item.grid||item.grid.length!==9600)return {...item,subject};
  const [x,y,w,h]=subject??item.focus??[0,0,1,1];
  const grid=Buffer.from(item.grid,'hex'),bins=new Map();
  let count=0;
  for(let i=0;i<1600;i++){
    const u=(i%40+.5)/40,v=(Math.floor(i/40)+.5)/40;
    const inside=u>=x&&u<=x+w&&v>=y&&v<=y+h;
    if(inside)count++;
    const color=hue(grid.subarray(i*3,i*3+3));
    if(!color)continue;
    const bin=bins.get(color)??[0,0];
    bin[inside?0:1]++;
    bins.set(color,bin);
  }
  const foreground=[];
  if(count>=16&&count<=1450){
    for(const [name,[inner,outer]] of bins){
      if(inner>=10&&inner/count>=.15&&inner/count-outer/(1600-count)>=.12)
        foreground.push(name);
    }
  }
  return {...item,subject,foreground:foreground.sort()};
}

export function union(boxes){
  const x=Math.min(...boxes.map(b=>b[0])),y=Math.min(...boxes.map(b=>b[1]));
  return [x,y,Math.min(1,Math.max(...boxes.map(b=>b[0]+b[2])))-x,
    Math.min(1,Math.max(...boxes.map(b=>b[1]+b[3])))-y];
}

// Distinguish several views of one subject. An isolated framing cue or
// lighting adjective is never enough to name a subject.
export function photoViewScore(item,text){
  if(!item.subject)return 0;
  const [x,,w,h]=item.subject;
  const area=w*h;
  const close=/特写|近景|拍近|close[ -]?up/iu.test(text);
  const wide=/远景|远处的|全景|wide shot|long shot/iu.test(text);
  if(close!==wide&&((close&&area>.34)||(wide&&area<.17)))return 3;
  const left=/在(?:画面)?左(?:边|侧)|on the left/iu.test(text);
  const right=/在(?:画面)?右(?:边|侧)|on the right/iu.test(text);
  if(left!==right&&(left?x+w/2<.33:x+w/2>.67))return 2;
  return 0;
}

// Merge continued explanation of the same subject, but allow A → B → A.
// Only repeat an original when distinct spoken evidence actually returns.
// Ambiguous lead-ins and asides stay with their neighbour, without new cuts.
export function subjectRuns(rows,items,score,fps,total){
  if(items.length<2||rows.length<=items.length||rows.length>120||items.some(a=>a.video))return;
  const runs=[];
  for(const [i,row] of rows.entries()){
    if((row.confidence??1)<.64)continue;
    const ranked=items.map((item,index)=>({index,hit:score(row,item)})).sort((a,b)=>b.hit.score-a.hit.score);
    const {index,hit}=ranked[0];
    if(hit.score<4||hit.score-ranked[1].hit.score<2||!['subject','filename','faces','color','view'].includes(hit.why))continue;
    if(runs.at(-1)?.index===index)continue;
    const after=rows[i-1]?.end??0;
    const first=runs.length?Math.ceil(Math.max(after,row.start-.16)*fps-1e-7):0;
    runs.push({index,first,hit});
  }
  if(runs.length>24||new Set(runs.map(run=>run.index)).size!==items.length)return;
  const beats=runs.map(({first},i)=>({first,frames:(runs[i+1]?.first??total)-first}));
  if(beats.some(b=>b.frames<fps*1.5||b.frames>fps*10))return;
  return {runs,beats};
}

// Use a single movement for photographic shots, then let the viewer read.
// Diagrams and labelled details keep their own explicit motion paths.
export function photoDirection({item,locked,focus,frames,fps,index,last,previous,cues}){
  if(locked||item.video||item.groups?.length||item.words?.length>3||
     !(item.subject||item.faces?.length||item.labels?.length||item.sharpness>=2&&item.contrast>25))return;
  const seconds=frames/fps;
  const dense=cues.some(c=>Array.from(c.text).length*fps/(c.endFrame-c.startFrame)>7.5);
  if(seconds<1.7||dense||focus[2]*focus[3]>.86||previous==='settle'&&seconds<2.5)
    return {motion:'hold'};
  if(last&&index>0)return {motion:'drift',framing:'reveal'};
  if(previous==='settle')return {motion:'hold'};
  return {motion:item.subject||item.faces?.length?'push':'drift',framing:'settle'};
}
