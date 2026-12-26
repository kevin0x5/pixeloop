// Browser-side drawing. Only the current frame determines the state,
// so a paused preview, a random seek and a parallel export agree.
export function flowPicture(article, scene) {
  const {boxes,segments,beats,vw,vh}=scene.flow.picture;
  const {from=0,to=1,unique=false}=scene.flow.story??{};
  const wrap=document.createElement('div');
  wrap.className='px-flow-stage';
  article.append(wrap);
  const make=(tag,parent,attrs,text)=>{
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,String(value));
    if(text)el.textContent=text;
    parent.append(el);
    return el;
  };
  const svg=make('svg',wrap,{viewBox:'0 0 '+vw+' '+vh,role:'img','aria-label':scene.title});
  const accent='var(--accent)';
  const clamp=x=>Math.min(1,Math.max(0,x));
  const paths=segments.map(edge=>{
    const path=make('path',svg,{d:edge.d,fill:'none',stroke:accent,'stroke-width':3.6,'stroke-linecap':'round'});
    const length=path.getTotalLength();
    const pulse=make('circle',svg,{r:9,fill:accent});
    const glow=make('circle',svg,{r:16,fill:accent,opacity:.23});
    const mid=path.getPointAtLength(length/2);
    if(edge.label)make('text',svg,{x:mid.x,y:mid.y-13,'text-anchor':'middle',fill:'currentColor',
      'font-size':Math.min(18,Math.max(8,length*.9/Array.from(edge.label).length))},edge.label);
    return {edge,path,length,pulse,glow};
  });
  const cards=boxes.map(box=>{
    const {x,y,w,h,size,chunks,sub}=box;
    const g=make('g',svg,{class:'px-flow-node','data-node':box.id});
    make('rect',g,{x:x-w/2,y:y-h/2,width:w,height:h,rx:Math.min(22,h/5)});
    const copy=make('text',g,{'font-size':size,'font-weight':630,'data-pixeloop-read':'1'});
    chunks.forEach((chunk,i)=>{
      const row=make('tspan',copy,{x,y:y+size*((i-(chunks.length-1)/2)*1.22+.33-(sub?.length ? .43 : 0))},chunk);
      const actual=row.getComputedTextLength();
      if(actual>w-16){row.setAttribute('textLength',w-16);row.setAttribute('lengthAdjust','spacingAndGlyphs');}
    });
    if(sub)make('text',g,{class:'sub',x,y:y+size*chunks.length*.61+box.small*.22,'font-size':box.small},sub);
    const mark=make('line',g,{x1:x-w*.22,x2:x+w*.22,y1:y+h*.5,y2:y+h*.5,'stroke-width':5,'stroke-linecap':'round',stroke:accent});
    return {g,box,mark};
  });
  // The two matching tokens travel all the way to the same junction.
  // After contact just one token survives. No invented values or labels.
  const joins=unique?cards.filter(c=>segments.filter(e=>e.to===c.box.id).length>1).map(({box})=>({
    box,token:make('circle',svg,{cx:box.x,cy:box.y+box.h/2,r:9,fill:accent,stroke:'white','stroke-width':2}),
  })):[];
  return frame=>{
    const p=from+clamp(frame/scene.frames)*(to-from);
    const active=Math.max(0,beats.findLastIndex(t=>p>=t-1e-8));
    for (const {edge,path,length,pulse,glow} of paths){
      const t=clamp((p-edge.start)/Math.max(.00001,edge.end-edge.start));
      const u=t*t*(3-2*t);
      const pos=path.getPointAtLength(length*u);
      path.style.strokeDasharray=String(length);
      path.style.strokeDashoffset=String(length*(1-u));
      path.style.opacity=String(p>edge.end+.05?.53:1);
      for(const el of [pulse,glow]){
        el.setAttribute('cx',pos.x);el.setAttribute('cy',pos.y);
        el.style.visibility=t>0 && t<1?'visible':'hidden';
      }
    }
    for(const {g,box,mark} of cards){
      const age=p-beats[box.rank];
      const on=active===box.rank||segments.some(e=>e.back&&e.to===box.id&&active===e.destination);
      const u=clamp(age/.059);
      const s=1+(on?.038*Math.sin(Math.PI*u):0);
      g.style.opacity=String(on?1:age<0?.26:.81);
      g.classList.toggle('active',on);
      g.setAttribute('transform','translate('+box.x+' '+box.y+') scale('+s+') translate('+(-box.x)+' '+(-box.y)+')');
      mark.style.opacity=on?'1':'0';
    }
    for(const {box,token} of joins)token.style.visibility=p>=beats[box.rank]?'visible':'hidden';
  };
}
