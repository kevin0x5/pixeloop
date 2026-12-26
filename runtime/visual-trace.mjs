// Work in a fixed, letterboxed crop. The author supplies neither the mask nor
// the expected direction. A changing surface can be textureless, so track the
// advance of the boundary separately from displacement of textured patches.
const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];

export function surfaceTrace(frames,w,h,box){
  if(!box||frames.length<3||frames.some(p=>p.length!==w*h))return;
  let {left,right,top,bottom,change}=box;
  const sign=change==='lighter'?1:-1;
  const a=frames[0],b=frames.at(-1);
  if(box.count<Math.max(16,w*h*.002))return;
  // Remove thin tails from a component, and allow a narrow stationary seam
  // between two sides. Ignore isolated changes outside the resulting band.
  function band(axis,lo,hi){
    const counts=Array.from({length:axis==='x'?w:h},(_,k)=>{
      let count=0;
      for(let j=axis==='x'?top:left;j<=(axis==='x'?bottom:right);j++){
        const i=axis==='x'?j*w+k:k*w+j;
        if(sign*(b[i]-a[i])>=35)count++;
      }
      return count;
    });
    const cutoff=Math.max(4,Math.max(...counts.slice(lo,hi+1))*.46);
    let start=lo,end=hi;
    while(start<=hi&&counts[start]<cutoff)start++;
    while(end>=lo&&counts[end]<cutoff)end--;
    if(end<start)return [lo,hi];
    for(let k=start-1;k>=0&&start-k<=4;k--)if(counts[k]>=cutoff)start=k;
    for(let k=end+1;k<counts.length&&k-end<=4;k++)if(counts[k]>=cutoff)end=k;
    return [start,end];
  }
  [left,right]=band('x',left,right);
  [top,bottom]=band('y',top,bottom);
  [left,right]=band('x',left,right);
  const width=right-left+1,height=bottom-top+1;
  if(width<5||height<5||width*height>w*h*.7)return;
  // For each pixel that actually switched, locate its stable crossing time.
  // Reject flicker, sudden cuts, exposure shifts and under-sampled fronts.
  const samples=[];
  for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
    const i=y*w+x,delta=sign*(b[i]-a[i]);
    if(delta<35)continue;
    const values=frames.map(f=>sign*(f[i]-a[i])/delta);
    const t=values.findIndex(v=>v>=.5);
    if(values.slice(t).some(v=>v<.3))continue;
    samples.push({x,y,t});
  }
  if(samples.length<width*height*.58)return;
  function spread(axis,start,size){
    const bins=Array.from({length:5},()=>[]);
    for(const p of samples)bins[Math.floor(5*(p[axis]-start)/size)].push(p.t);
    if(bins.some(group=>group.length<samples.length*.055))return 0;
    const times=bins.map(median);
    return Math.max(...times)-Math.min(...times);
  }
  const sx=spread('x',left,width),sy=spread('y',top,height);
  if(Math.max(sx,sy)<(frames.length-1)*.22||Math.max(sx,sy)<=Math.min(sx,sy)*1.4)return;
  const axis=sx>sy?'x':'y',start=axis==='x'?left:top,end=axis==='x'?right:bottom;
  const rows=frames.map((_,t)=>{
    const counts=new Uint32Array(end-start+1);
    for(const p of samples)if(sign===1?p.t>t:p.t<=t)counts[p[axis]-start]++;
    const cutoff=(axis==='x'?height:width)*.33;
    let first=-1,last=-1,best=null;
    for(let i=0;i<counts.length;i++){
      if(counts[i]<cutoff)continue;
      if(first<0||i-last>4)first=i;
      last=i;
      if(!best||last-first>best[1]-best[0])best=[first+start,last+start];
    }
    return best;
  });
  const widths=rows.map(r=>r?r[1]-r[0]+1:0);
  if(!widths.some(n=>n>0&&n<Math.max(...widths)))return;
  return {axis,rows,widths,change,box:[left,top,right,bottom]};
}

export function traceNote(trace){
  if(!trace)return '';
  const {axis,rows,widths}=trace;
  const horiz=axis==='x';
  const unit=horiz?'横向宽度':'纵向高度';
  const before=widths[0]>widths.at(-1);
  const full=before?rows[0]:rows.at(-1),mid=rows.filter(r=>r&&r[1]-r[0]+1<Math.max(...widths))
    .sort((a,b)=>Math.abs(a[1]-a[0]+1-Math.max(...widths)/2)-Math.abs(b[1]-b[0]+1-Math.max(...widths)/2))[0];
  const diff=[mid[0]-full[0],full[1]-mid[1]];
  const edge=Math.min(...diff)>.2*Math.max(...diff)?(horiz?'左右两边':'上下两边'):
    diff[0]>diff[1]?(horiz?'左边缘':'上边缘'):(horiz?'右边缘':'下边缘');
  const trend=before?'向内收缩':'向外扩展';
  const direction=edge==='上边缘'?(before?'（向下）':'（向上）'):edge==='下边缘'?(before?'（向上）':'（向下）'):
    edge==='左边缘'?(before?'（向右）':'（向左）'):edge==='右边缘'?(before?'（向左）':'（向右）'):'';
  const coordinates=rows.filter(Boolean).map(pair=>pair.join('–')).join(' → ');
  return '固定局部中，发生明暗替换的区域内，深色部分的'+unit+'依时间为 '+widths.join(' → ')+
    ' 像素，'+edge+trend+direction+'。非空时的'+(horiz?'左右边界（向右增大）':'上下边界（向下增大）')+
    '依次为 '+coordinates+'。只描述变化区域，0 表示该区内深色部分消失。';
}
