// Local measurements only. Never send the downsampled pixels to a model
// or persist them in the cut. Unknown chronology stays unknown.
const side=40,cells=side*side;
const read=item=>item.grid?.length===cells*6?Buffer.from(item.grid,'hex'):null;
const delta=(a,b,i)=>Math.max(...[0,1,2].map(j=>Math.abs(a[i+j]-b[i+j])));

export function localChange(a,b){
  const x=read(a),y=read(b);
  if(!x||!y)return false;
  // A small, connected edit can be invisible in the whole-image average.
  for(let i=0;i<x.length;i+=3){
    if(delta(x,y,i)<34)continue;
    if((i/3)%side&&delta(x,y,i-3)>=27||i>=side*3&&delta(x,y,i-side*3)>=27)return true;
  }
  return false;
}

function direction(text){
  if(/(?:不要|不按|并非|不是|不会|别|没有|不再|先.{0,10}再.{0,6}(?:减|降|升|增))|\b(?:not|never|without)\b/iu.test(text))return;
  const up=/(?:从|由)(?:少到多|小到大|低到高|浅到深|空到满)|越(?:来|來)越(?:多|大|高|满)|逐(?:渐|步)(?:增多|增加|增大|升高|上升|填满)|\b(?:increasing|smallest to largest|empty to full|rising level)\b/iu;
  const down=/(?:从|由)(?:多到少|大到小|高到低|深到浅|满到空)|越(?:来|來)越(?:少|小|低)|逐(?:渐|步)(?:减少|减小|降低|下降|消失)|\b(?:decreasing|largest to smallest|full to empty|falling level)\b/iu;
  const moves=[
    /(?:从|由)左(?:向|往|到)右|\bleft to right\b/iu,
    /(?:从|由)右(?:向|往|到)左|\bright to left\b/iu,
    /(?:从|由)上(?:向|往|到)下|\btop to bottom\b/iu,
    /(?:从|由)下(?:向|往|到)上|\bbottom to top\b/iu
  ].map(re=>re.test(text));
  if(moves.filter(Boolean).length+Number(up.test(text))+Number(down.test(text))!==1)return;
  if(moves.some(Boolean))return ['right','left','down','up'][moves.indexOf(true)];
  return up.test(text)?1:-1;
}

// Look for growth or removal against the same fixed background. A changed
// patch must persist in the following states, so swaps, translations and
// exposure changes do not become a fabricated before/after sequence.
export function progression(items,brief,rows,recognized){
  if(items.length<2||items.length>8||items.some(a=>a.video||a.faces?.length||
    a.size.some((v,i)=>Math.abs(v/items[0].size[i]-1)>.02)))return;
  const script=rows.filter(r=>!recognized||r.confidence>=.65).map(r=>r.text).join(' ');
  const sign=direction(brief+' '+script);
  if(!sign)return;
  const grids=items.map(read);
  if(grids.some(g=>!g||g.length!==cells*3))return;
  const bg=items[0].background;
  if(items.some(a=>a.background.some((c,j)=>Math.abs(c-bg[j])>16)))return;
  const sets=items.map(()=>new Set());
  let stable=0,landmarks=0,variable=0,ambiguous=0;
  const extremes=[[],[],[]];
  for(let i=0;i<cells;i++){
    const p=i*3;
    const range=Math.max(...grids.slice(1).map(g=>delta(g,grids[0],p)));
    const strength=grids.map(g=>{
      const rgb=[g[p],g[p+1],g[p+2]];
      return Math.max(...rgb.map((c,j)=>Math.abs(c-bg[j])))+.28*(Math.max(...rgb)-Math.min(...rgb));
    });
    if(range<22){
      stable++;
      if(strength[0]>48)landmarks++;
      continue;
    }
    if(range<48)continue;
    const x=i%side,y=Math.floor(i/side);
    if(!x||!y||x===side-1||y===side-1)return;
    const lo=Math.min(...strength),hi=Math.max(...strength);
    variable++;
    if(hi-lo<38||hi<55){ambiguous++;continue;}
    for(const [k,n] of strength.entries())if(n>(lo+hi)*.5)sets[k].add(i);
    const strongest=grids[strength.indexOf(hi)];
    const tint=[0,1,2].map(j=>strongest[p+j]-bg[j]);
    const scale=Math.max(...tint.map(Math.abs),1);
    for(let j=0;j<3;j++)extremes[j].push(tint[j]/scale);
  }
  if(stable<cells*.56||landmarks<12||variable<8||ambiguous>variable*.26)return;
  // A second, differently coloured change is often a different operation.
  if(extremes.some(values=>{
    values.sort((a,b)=>a-b);
    return values[Math.floor(.85*values.length)]-values[Math.floor(.15*values.length)]>.45;
  }))return;
  if(typeof sign==='string'){
    // One compact, nearly unchanged object moving along the requested axis.
    const vertical=sign==='up'||sign==='down';
    const points=sets.map((set,index)=>{
      const xs=[...set].map(i=>i%side),ys=[...set].map(i=>Math.floor(i/side));
      const w=Math.max(...xs)-Math.min(...xs)+1,h=Math.max(...ys)-Math.min(...ys)+1;
      const mean=v=>v.reduce((a,b)=>a+b,0)/set.size;
      return {index,x:mean(xs),y:mean(ys),w,h,area:set.size};
    });
    if(points.some(p=>p.area<6||p.area<p.w*p.h*.45||
      ['w','h','area'].some(key=>Math.abs(p[key]/points[0][key]-1)>.3)))return;
    const along=vertical?'y':'x',across=vertical?'x':'y';
    points.sort((a,b)=>a[along]-b[along]);
    if(points.some((p,i)=>Math.abs(p[across]-points[0][across])>2||
      i&&p[along]-points[i-1][along]<Math.max(2,.65*p[vertical?'h':'w'])))return;
    const order=points.map(p=>p.index);
    return sign==='right'||sign==='down'?order:order.reverse();
  }
  const order=sets.map((_,i)=>i).sort((a,b)=>sets[a].size-sets[b].size);
  for(let i=1;i<order.length;i++){
    const a=sets[order[i-1]],b=sets[order[i]];
    if(b.size-a.size<Math.max(4,variable*.06)||
       [...a].filter(c=>!b.has(c)).length>Math.min(a.size*.12,variable*.045))return;
  }
  return sign>0?order:order.reverse();
}

// Sequence separated, unlabelled parts of one illustration in reading order.
// Snap the travel between them to an actual breath where possible.
export function illustrationVisits(item,frames,fps,first,voice,rows,brief){
  const boxes=item.panels;
  if(!boxes||boxes.length<2||boxes.length>4||item.video||item.faces?.length||
     item.words?.some(w=>w.text.trim().length>1)||frames<fps*Math.max(7,boxes.length*3))return;
  let ordered=boxes;
  if(boxes.length===2){
    const vertical=boxes[0][1]+boxes[0][3]<boxes[1][1];
    const names=vertical?[/上(?:面|方|边)|\btop\b/iu,/下(?:面|方|边)|\bbottom\b/iu]:
      [/左(?:边|侧|图|方)|\bleft\b/iu,/右(?:边|侧|图|方)|\bright\b/iu];
    const points=[];
    for(const row of rows){
      if((row.confidence??1)<.68)continue;
      const flags=names.map(re=>re.test(row.text));
      if(flags[0]===flags[1]||/不要|不看|不是|\bnot\b/iu.test(row.text))continue;
      const target=flags.indexOf(true);
      const t=((row.start+row.end)*fps*.5-first)/frames;
      if(points.at(-1)?.target!==target)points.push({target,t});
    }
    if(points.length>=2&&points.length<=4&&points.every(({t},i)=>t>=.11&&t<=.89&&
      (!i||(t-points[i-1].t)*frames>=1.65*fps&&t-points[i-1].t>=.14)))
      return points.map(({t,target})=>[Number(t.toFixed(5)),...boxes[target]]);
    if(points.length)return;
    if(direction(brief)===(vertical?'up':'left'))ordered=boxes.slice().reverse();
  }
  const n=boxes.length;
  const breaks=[...voice.flatMap(t=>(t.pauses??[]).map(p=>t.start+p)),...rows.slice(1).map(r=>r.start)]
    .map(time=>(time*fps-first)/frames);
  const cuts=Array.from({length:n+1},(_,i)=>{
    const even=i/n;
    if(!i||i===n)return even;
    return breaks.filter(t=>Math.abs(t-even)<Math.min(.18/n,.95*fps/frames))
      .sort((a,b)=>Math.abs(a-even)-Math.abs(b-even))[0]??even;
  });
  return ordered.map((box,i)=>[Number(((cuts[i]+cuts[i+1])/2).toFixed(5)),...box]);
}
