// Word-free process layer for an explicitly staged change of material.
// Particle identities survive every operation, cut, and out-of-order seek.
export function processPicture(article,scene){
  const {beats,boxes}=scene.flow.picture;
  const {from,to}=scene.flow.story;
  const kind=label=>{
    for(const [type,verbs] of [
      ['separate',/分拣|分选|分类|筛分|sort|split/iu],
      ['remove',/过滤|筛出|除杂|剔除|filter|remove/iu],
      ['break',/粉碎|打碎|碎浆|打散|破碎|碎解|crush|shred/iu],
      ['wash',/洗|冲刷|清洁|wash|rinse/iu],
      ['pack',/装箱|打包|装袋|入库|封装|pack/iu],
      ['press',/压平|压合|压制|抄纸|成型|成形|flatten|press/iu],
      ['collect',/收集|聚拢|汇集|拾取|collect|gather/iu],
    ])if(verbs.test(label))return type;
    return 'pass';
  };
  const stages=boxes.map(b=>kind(b.label));
  if(boxes.length>6||stages.filter(s=>s!=='pass').length<2||beats.length!==boxes.length)return;
  const wrap=document.createElement('div');
  wrap.className='px-flow-stage';
  article.append(wrap);
  const make=(tag,parent,attrs,content)=>{
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,val] of Object.entries(attrs))el.setAttribute(key,val);
    if(content)el.textContent=content;
    parent.append(el);
    return el;
  };
  const vertical=scene.flow.picture.vh>1000;
  const vh=vertical?1250:470;
  const svg=make('svg',wrap,{viewBox:'0 0 1000 '+vh});
  const defs=make('defs',svg,{});
  const shades=[['#e6fff7','#62cfb7','#11525f'],['#fffce3','#ffb361','#a53b30'],['#e5f6ff','#79aaff','#322994']];
  const colors=shades.map(([shine,base,shade],i)=>{
    const id=scene.id+'-matter-'+i;
    const grad=make('radialGradient',defs,{id,cx:'.32',cy:'.26',r:'.76'});
    for(const [offset,color] of [[0,shine],[.48,base],[1,shade]])make('stop',grad,{offset,'stop-color':color});
    return 'url(#'+id+')';
  });
  const art=make('g',svg,{transform:vertical?'translate(-120 255) scale(1.24)':''});
  const tray=make('ellipse',art,{cx:500,cy:187,rx:303,ry:134,fill:'none',stroke:'currentColor',opacity:.14});
  const bath=make('ellipse',art,{cx:500,cy:187,rx:280,ry:115,fill:'#63cefe','fill-opacity':.1,stroke:'#7becff'});
  const carton=make('g',art,{});
  make('rect',carton,{x:321,y:22,width:358,height:330,rx:26,fill:'#322517',stroke:'#b68556','stroke-width':10});
  for(const x of [322,678])make('path',carton,{d:'M'+x+' 34l'+(x<500?-60:60)+' -27v297l'+(x<500?60:-60)+' 36Z',fill:'#c69a6c'});
  const nodes=Array.from({length:36},(_,i)=>make('rect',art,{fill:colors[i%3]}));
  const paper=make('g',art,{});
  const half=stages.includes('remove')?82:123;
  // Use a continuous surface after the fragments have closed their seams.
  const outline='M272 '+(190-half)+'h456v'+(2*half)+'H272Z';
  const skew='translate(500 190) skewX(27.12) translate(-500 -190)';
  for(const dy of [12,6,0])make('path',paper,{d:outline,transform:'translate(0 '+dy+') '+skew,
    fill:dy?'#e6d2ae':'#fffdf6',stroke:'#917353','stroke-width':2});
  for(let i=0;i<8;i++)make('path',paper,{d:'M306 '+(190-half+(i+1)*half*2/9)+'h'+[296,362,318,374,192,338,366,279][i],
    transform:skew,stroke:'#ab906a','stroke-width':1.5,opacity:.28});
  const rail=vertical?910:380;
  make('line',svg,{x1:80,x2:920,y1:rail,y2:rail,stroke:'currentColor',opacity:.22});
  const beam=make('line',svg,{x1:80,y1:rail,y2:rail,stroke:'var(--accent)','stroke-width':4});
  const point=i=>80+840*i/(boxes.length-1);
  const labels=boxes.map((b,i)=>{
    const g=make('g',svg,{class:'px-flow-node','data-node':b.id});
    make('circle',g,{cx:point(i),cy:rail,r:7,fill:'currentColor'});
    const width=Math.min(158,820/(boxes.length-1));
    const count=Array.from(b.label).length<=5?1:2;
    const size=Math.min(vertical?35:27,width/Math.ceil(b.label.length/count));
    const lines=Array.from(b.label),limit=Math.ceil(lines.length/count);
    const label=make('text',g,{'font-size':size,'text-anchor':'middle','data-pixeloop-read':1});
    for(let j=0;j<lines.length;j+=limit)make('tspan',label,{x:point(i),y:rail+size*(1.55+1.18*j/limit)},lines.slice(j,j+limit).join(''));
    return g;
  });
  function state(index,i){
    const op=stages[index],a=i*2.39996,r=Math.sqrt((i+.5)/36),type=i%3;
    const turns=i/36*Math.PI*2;
    const remove=stages.slice(0,index+1).includes('remove')&&type===1;
    const broken=stages.slice(0,index+1).includes('break');
    const base={x:500+Math.cos(a)*r*202,y:185+Math.sin(a)*r*111,w:broken?26:51,h:broken?24:46,rx:broken?5:30,alpha:remove?0:1};
    switch(op){
      case 'separate':return {...base,x:300+type*200+Math.cos(a)*r*72,y:182+Math.sin(a)*r*94};
      case 'remove':return remove?{...base,x:500+440*Math.cos(a),y:180+130*Math.sin(a)}:base;
      case 'break':return {...base,x:500+310*Math.cos(a)*r,y:185+135*Math.sin(a)*r};
      case 'wash':return {...base,x:500+230*Math.cos(turns),y:185+95*Math.sin(turns)};
      case 'press':{
        const clean=stages.slice(0,index).includes('remove');
        const j=clean?Math.floor(i/3)*2+Number(type===2):i;
        const y=(Math.floor(j/6)-(clean?1.5:2.5));
        return {...base,x:500+76*(j%6-2.5)+y*21,y:190+y*41,w:76.7,h:41.5,rx:1};
      }
      case 'pack':return {...base,x:500+53*(Math.floor(i/6)-2.5),y:187+(i%6-2.5)*49,w:51,h:47,rx:10};
      default:return base;
    }
  }
  const blend=(a,b,u)=>a+(b-a)*u;
  return frame=>{
    const p=from+(to-from)*frame/scene.frames;
    const idx=Math.max(0,beats.findLastIndex(t=>p>=t));
    const next=Math.min(idx+1,beats.length-1);
    const t=next===idx?0:Math.min(1,Math.max(0,((p-beats[idx])/(beats[next]-beats[idx])-.17)/.83));
    const eased=t*t*(3-2*t);
    beam.setAttribute('x2',blend(point(idx),point(next),eased));
    labels.forEach((g,i)=>{g.style.opacity=i===idx?'1':i<idx?'.74':'.38';g.classList.toggle('active',i===idx);});
    const wash=blend(Number(stages[idx]==='wash'),Number(stages[next]==='wash'),eased);
    bath.style.opacity=wash;
    const phase=kind=>blend(Number(stages[idx]===kind),Number(stages[next]===kind),eased);
    const packed=phase('pack'),pressed=phase('press');
    carton.style.opacity=Math.min(1,packed*2);
    const seal=Math.max(0,Math.min(1,(pressed-.96)*25));
    paper.style.opacity=seal;
    tray.style.opacity=blend(.16,.04,Math.sin(t*Math.PI))*(1-Math.max(packed,pressed));
    nodes.forEach((el,i)=>{
      const a=state(idx,i),b=state(next,i);
      const u=Math.max(0,Math.min(1,(t-.12*(i%6)/5)/.88));
      const mix=u*u*(3-2*u), lift=Math.sin(u*Math.PI);
      const pose=Object.fromEntries(Object.keys(a).map(k=>[k,blend(a[k],b[k],mix)]));
      const spin=wash*Math.sin((p*4+i/36)*Math.PI*2);
      el.setAttribute('width',pose.w);el.setAttribute('height',pose.h);el.setAttribute('rx',pose.rx);
      el.setAttribute('x',pose.x-pose.w/2+spin*22);
      el.setAttribute('y',pose.y-pose.h/2-lift*(12+i%5*6)+spin*9);
      el.style.opacity=pose.alpha*(1-seal);
      el.style.fill=pressed>.94?'#f7f0db':colors[i%3];
    });
  };
}

// Each colour identifies an object. Shared objects in separate lanes
// meet on the very same pixel before the merged set leaves the junction.
export function forkPicture(article,scene) {
  const {boxes,beats,vw,vh,segments,vertical}=scene.flow.picture;
  const {from,to,unique}=scene.flow.story;
  const rows=beats.map((_,i)=>boxes.filter(b=>b.rank===i));
  const fork=rows.findIndex(row=>row.length===2);
  if(rows.length>5||fork<1||!rows[fork+1]||rows.some((r,i)=>r.length!==(i===fork?2:1))||
     segments.length!==boxes.length||segments.some(s=>s.back)||boxes.some(b=>b.sub))return;
  const wrap=document.createElement('div');
  wrap.className='px-flow-stage px-fork';
  article.append(wrap);
  const make=(tag,parent,attrs,text)=>{
    const el=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);
    if(text)el.textContent=text;
    parent.append(el);
    return el;
  };
  const svg=make('svg',wrap,{viewBox:'0 0 '+vw+' '+vh,role:'img','aria-label':scene.title});
  const defs=make('defs',svg,{});
  const clamp=x=>Math.max(0,Math.min(1,x));
  const mix=(a,b,t)=>a+(b-a)*t;
  const lanes=['#42c7ff','#ffb353','#74efd1'];
  const wide=vh>1000;
  const radius=wide?24:16;
  const spacing=radius*2.35;
  const accents=lanes.map((color,i)=>{
    const id='glow-'+scene.id+i;
    const grad=make('radialGradient',defs,{id,cx:'.32',cy:'.24',r:'.78'});
    for(const [offset,c] of [[0,'white'],[.26,color],[1,'#122542']])make('stop',grad,{offset,'stop-color':c});
    const light=make('radialGradient',defs,{id:id+'h'});
    for(const [offset,a] of [[0,.46],[1,0]])make('stop',light,{offset,'stop-color':color,'stop-opacity':a});
    return ['url(#'+id+')','url(#'+id+'h)'];
  });
  const plots=rows.map((r,i)=>r.map((box,j)=>{
    const x=vertical?r.length===1?vw*.5:vw*(j?.74:.26):box.x;
    const y=vertical?box.y:r.length===1?vh*.45:vh*(j?.69:.21);
    const at=vertical?y:x,cross=vertical?x:y;
    const keys=i<fork?[0]:i===fork?j?unique?[1,2]:[2]:unique?[0,1]:[0]:unique?[0,1,2]:[0,2];
    return {x,y,at,cross,keys,box};
  }));
  const xy=(a,c)=>vertical?[c,a]:[a,c];
  const point=(b,k)=>xy(b.at,b.cross+(vertical?spacing*(b.keys.indexOf(k)-(b.keys.length-1)/2):0));
  const ring=make('g',svg,{});
  const trails=make('g',svg,{});
  const labels=[],moving=[];
  for(const [i,r] of plots.entries())for(const [j,b] of r.entries()){
    const {x,y,box}=b;
    const color=r.length===2?lanes[2*j]:'currentColor';
    const g=make('g',ring,{class:'px-flow-node','data-node':box.id});
    const size=wide?42:26;
    const outer=i===0||i===plots.length-1;
    const capacity=wide?(outer?700:r.length===1?300:274):box.w+10;
    const lines=Array.from(box.label).length<=Math.floor(capacity/(wide?32:22))?[box.label]:box.chunks;
    const font=Math.min(size,.96*capacity/Math.max(...lines.map(s=>Array.from(s).length)));
    const text=make('text',g,{'font-weight':620,'font-size':font,'data-pixeloop-read':1});
    const margin=wide?86:63;
    const side=vertical&&!outer;
    const above=vertical?i===0:r.length>1&&j===0;
    const tx=side?r.length===1?vw*.801:j?vw*.85:vw*.15:x;
    const by=side?y-86:above?y-margin-font*(lines.length-1)*1.15:y+margin;
    lines.forEach((s,l)=>make('tspan',text,{x:tx,y:by+font*l*1.15},s));
    const dock=make('ellipse',g,{cx:x,cy:y,rx:radius*(b.keys.length+1)*1.31,ry:radius*1.72,
      stroke:color,'stroke-width':1.5,fill:'none','stroke-dasharray':'3 6'});
    const marks=b.keys.map((k,m)=>{
      const x0=x+(m-(b.keys.length-1)/2)*spacing;
      return make('circle',g,{cx:x0,cy:y,r:radius*.63,fill:lanes[k]});
    });
    labels.push({g,dock,marks,i});
    for(const k of b.keys){
      if(!i)continue;
      const prev=plots[i-1];
      let sources=prev.filter(s=>s.keys.includes(k));
      if(!sources.length)sources=prev.slice(0,1);
      for(const a of sources){
        const [x0,y0]=point(a,a.keys.includes(k)?k:a.keys[0]),[x1,y1]=point(b,k);
        const sx=vertical?x0:a.x+(a.keys.indexOf(k)<0?0:(a.keys.indexOf(k)-(a.keys.length-1)/2)*spacing);
        const tx=vertical?x1:b.x+(b.keys.indexOf(k)-(b.keys.length-1)/2)*spacing;
        const c1=vertical?[sx,(y0+y1)/2]:[(sx+tx)/2,y0];
        const c2=vertical?[tx,(y0+y1)/2]:[(sx+tx)/2,y1];
        const line=make('path',trails,{d:'M'+sx+' '+y0+'C'+c1.join(' ')+' '+c2.join(' ')+' '+tx+' '+y1,
          stroke:lanes[k],'stroke-width':2.5,fill:'none',opacity:.16});
        const len=line.getTotalLength();
        const tail=make('path',trails,{d:line.getAttribute('d'),stroke:lanes[k],fill:'none','stroke-width':5,'stroke-linecap':'round'});
        const bead=make('g',svg,{'data-token':k});
        make('circle',bead,{r:radius*5,fill:accents[k][1]});
        make('circle',bead,{r:radius,fill:accents[k][0],stroke:lanes[k],'stroke-width':1.6});
        moving.push({i,k,bead,tail,line,len,duplicate:sources.indexOf(a)>0});
      }
    }
  }
  return frame=>{
    const p=from+(to-from)*frame/scene.frames;
    const active=Math.max(0,beats.findLastIndex(t=>p>=t-1e-8));
    for(const {g,dock,marks,i} of labels){
      const on=i===active;
      g.classList.toggle('active',on);
      g.style.opacity=on?'1':i<active?'.72':'.38';
      dock.style.opacity=on?'.86':'.32';
      marks.forEach(el=>el.style.opacity=i<active?'.84':'0');
    }
    for(const {i,k,bead,tail,line,len,duplicate} of moving){
      const t=clamp(((p-beats[i-1])/(beats[i]-beats[i-1])-.26)/.74);
      const u=t*t*(3-2*t);
      const point=line.getPointAtLength(len*u);
      const show=i===active&&t>=1-1e-8&&!duplicate||t>0&&t<1-1e-8||i===1&&active===0&&t===0&&k===0;
      const leaving=i+1<beats.length&&p>beats[i]+.26*(beats[i+1]-beats[i]);
      bead.style.visibility=show&&!leaving?'visible':'hidden';
      bead.setAttribute('transform','translate('+point.x+' '+point.y+') scale('+(1+.085*Math.sin(Math.PI*t))+')');
      line.style.opacity=t===0?'.09':t===1?'.32':'.54';
      const length=Math.min(80,len*.4)*Math.sin(Math.PI*u);
      tail.setAttribute('stroke-dasharray',length+' '+len);
      tail.setAttribute('stroke-dashoffset',Math.min(0,length-len*u));
      tail.style.opacity=String(.92*Math.sin(Math.PI*u));
    }
  };
}
