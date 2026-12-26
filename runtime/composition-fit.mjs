// The timeline describes the output. A painted stage has its own coordinate system,
// including in older projects whose output size has already been changed.
export function storyViewport(html) {
  const canvas=html.match(/<main\b[^>]*\bdata-story-clock=[^>]*>\s*<canvas\b([^>]*)>/i);
  if (!canvas) return;
  const width=Number(canvas[1].match(/\bwidth=["'](\d+)["']/i)?.[1]);
  const height=Number(canvas[1].match(/\bheight=["'](\d+)["']/i)?.[1]);
  if (width>0&&height>0&&width<=4096&&height<=4096) return {width,height};
}

// Installed in the document that both the live player and the capture workers draw.
// A responsive page already lays itself out in the new viewport. Only move artwork
// that still occupies the original fixed canvas.
export function installArtworkFit(width,height,source,minFontSize) {
  const {width:w,height:h}=source;
  const story=document.querySelector('[data-story-clock]');
  const art=story?.querySelector('canvas');
  const stage=story??document.getElementById('stage');
  if(stage?.style.getPropertyValue('--zoom'))return;
  const layers=[...document.body.children].filter(el=>!['SCRIPT','STYLE','LINK'].includes(el.tagName));
  const fixed=el=>el.offsetWidth===w&&el.offsetHeight===h;
  if(!art&&!layers.some(fixed)&&!(stage&&fixed(stage)))return;
  const scale=Math.min(width/w,height/h);
  const x=(width-w*scale)/2,y=(height-h*scale)/2;
  const frame=document.createElement('div');
  frame.style.cssText='position:relative;overflow:hidden;isolation:isolate;width:'+width+'px;height:'+height+'px';
  const plane=document.createElement('div');
  plane.dataset.pixeloopPlane='';
  Object.assign(plane.style,{position:'absolute',left:x+'px',top:y+'px',width:w+'px',height:h+'px',
    transformOrigin:'0 0',transform:'scale('+scale+')',overflow:'hidden'});
  plane.append(...layers);
  frame.append(plane);
  document.body.append(frame);
  if(!art)return;

  // Extend only the edge colours into the unused space. Never duplicate the
  // artwork or its text. The original canvas stays first in document order.
  let fill;
  if(x>1||y>1){
    const wash=document.createElement('canvas');
    const vertical=y>1;
    wash.width=vertical?24:2;
    wash.height=vertical?2:24;
    wash.setAttribute('aria-hidden','true');
    wash.style.cssText='position:absolute;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none';
    frame.append(wash);
    const ctx=wash.getContext('2d');
    ctx.imageSmoothingQuality='high';
    fill=()=>{
      ctx.clearRect(0,0,wash.width,wash.height);
      for(const edge of [0,1]){
        if(vertical)ctx.drawImage(art,0,edge*(h-2),w,2,0,edge,24,1);
        else ctx.drawImage(art,edge*(w-2),0,2,h,edge,0,1,24);
      }
    };
  }

  // Use the space below a wide picture for subtitles. Keep the original node:
  // seeking, punctuation, review and visibility still follow the authored cue.
  const font=Math.max(minFontSize,Math.round(Math.min(width,height)*.045));
  const below=y>=font*4;
  // A tall source in a wide frame needs horizontal room for wrapping.
  // Pin the last line rather than letting the next line run off the bottom.
  const captionWidth=width*.9/scale;
  if(below||captionWidth>w)plane.style.overflow='visible';
  const style=document.createElement('style');
  const size=(below?font:Math.max(minFontSize,Math.round(Math.min(width,height)*.033)))/scale;
  const row=below?'top:'+(h+Math.min(y*.22,font*2)/scale)+'px!important;bottom:auto!important;':
    'top:auto!important;bottom:8%!important;';
  style.textContent='[data-story-clock] > [data-pixeloop-caption]{'+row+
    'left:'+(w-captionWidth)/2+'px!important;width:'+captionWidth+'px!important;height:auto!important;'+
    'box-sizing:border-box;text-align:center;white-space:pre-wrap!important;overflow-wrap:anywhere;text-wrap:balance;'+
    'font-size:'+size+'px!important;line-height:1.35!important;}';
  document.head.append(style);
  // Read the native stage's labelled regions, not the words. Work in authoring
  // units throughout, so a seek from any frame produces the same layout.
  function portraitLayout(){
    const labels=story.querySelector('#labels');
    if(!labels||w<=h||height<=width||!below)return;
    const ctx=art.getContext('2d');
    if(!ctx)return;
    const regions=[];
    // Ingress animations often scale a panel around its centre. Use the
    // unscaled rest bounds when the text stays in the original coordinates.
    function panel(a,b,radius=0){
      const m=ctx.getTransform();
      if(m.b||m.c)return;
      const p=m.transformPoint(a),q=m.transformPoint(b);
      if(a.x+b.x>0&&a.y+b.y>0&&Math.abs(a.x+b.x-p.x-q.x)<w*.03&&Math.abs(a.y+b.y-p.y-q.y)<h*.04)box(a,b,m.a,radius);
      else box(p,q,1,radius*m.a);
    }
    function box(a,b,zoom=1,radius=0){
      const l=Math.min(a.x,b.x),r=Math.max(a.x,b.x),t=Math.min(a.y,b.y),bott=Math.max(a.y,b.y);
      if(![l,r,t,bott].every(Number.isFinite)||r-l<w*.04||bott-t<h*.025||r-l>w*.98||bott-t>h*.98||regions.length>=256)return;
      regions.push({l,r,t,b:bott,zoom,radius,x:(l+r)/2,y:(t+bott)/2,w:r-l,h:bott-t});
    }
    // Only observe the story's own 2D context. Native and hand-drawn rounded
    // rectangles both supply useful boundaries for labels and their artwork.
    const watch=(name,read)=>{
      const original=ctx[name];
      if(original)ctx[name]=function(...args){
        const value=original.apply(this,args);
        read(...args);
        return value;
      };
    };
    let corners=[],last;
    const lines=[];
    function line(x,y,move=false){
      if(lines.length>512)return;
      const point=ctx.getTransform().transformPoint({x,y});
      if(!move&&last)lines.push([last,point]);
      last=point;
    }
    watch('moveTo',(x,y)=>line(x,y,true));
    watch('lineTo',(x,y)=>line(x,y));
    watch('beginPath',()=>{corners=[];last=null;});
    watch('arcTo',(x,y,u,v,radius)=>{if(corners.length<5)corners.push({x,y,radius});});
    watch('closePath',()=>{
      if(corners.length!==4)return;
      const [a,b,c,d]=corners;
      if(a.x===b.x&&b.y===c.y&&c.x===d.x&&d.y===a.y||a.y===b.y&&b.x===c.x&&c.y===d.y&&d.x===a.x)
        panel(a,c,a.radius);
    });
    for(const method of ['rect','roundRect','fillRect','strokeRect'])
      watch(method,(x,y,dw,dh,radius)=>{
        if(Math.abs(dw)>=w*.04&&Math.abs(dh)>=h*.025)
          panel({x,y},{x:x+dw,y:y+dh},Number.isFinite(radius)?radius:0);
      });
    const sheet=document.createElement('canvas');
    sheet.hidden=true;
    sheet.setAttribute('aria-hidden','true');
    sheet.dataset.pixeloopLayout='portrait';
    sheet.width=width;sheet.height=height;
    const g=sheet.getContext('2d');
    if(!g)return;
    const H=height/scale,top=(H-h)/2;
    sheet.style.cssText='position:absolute;left:0;top:'+(-top)+'px;width:'+w+'px;height:'+H+'px;pointer-events:none';
    art.after(sheet);
    const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
    const inside=(p,r)=>p.x>=r.l&&p.x<=r.r&&p.y>=r.t&&p.y<=r.b;
    const min=w*.025;
    const measure=document.createElement('canvas').getContext('2d');
    const family=getComputedStyle(labels).fontFamily;
    function read(node){
      const {left,top,fontSize,transform}=node.style;
      const size=parseFloat(fontSize);
      const align=transform.includes('-100%')?1:transform.includes('-50%,') ? .5 : 0;
      measure.font='600 '+size+'px '+family;
      const length=node.textContent.split('\n').reduce((n,line)=>Math.max(n,measure.measureText(line).width),0);
      const anchor=parseFloat(left),x=anchor+(.5-align)*length;
      return {node,anchor,x,y:parseFloat(top),size,align,length};
    }
    function place(p,x,y,size,align=p.align){
      saved.set(p.node,p.node.style.cssText);
      Object.assign(p.node.style,{left:x+'px',top:(y-top)+'px',fontSize:size+'px',
        transform:'translate('+(-100*align)+'%,-50%)'});
    }
    // Keep the original objects, including the authored colour, fade and reveal.
    // Grow only into free space. In a dense row, leave the adjacent value intact.
    function typeset(items,transform){
      const positions=items.map(p=>({p,...transform(p)}));
      for(const item of positions){
        const {p,x,y,k}=item;
        let left=w*.035,right=w*.965,dy=Infinity;
        for(const other of positions){
          if(item===other)continue;
          const diff=Math.abs(other.y-y);
          if(diff>min*.75){
            if(Math.abs(other.x-x)<(p.length*k+other.p.length*other.k)*.6)dy=Math.min(dy,diff);
          }else{
            const gap=(Math.abs(other.x-x)-(p.length*k+other.p.length*other.k)/2)*.5;
            if(other.x>x)right=Math.min(right,x+p.length*k/2+gap-w*.004);
            else left=Math.max(left,x-p.length*k/2-gap+w*.004);
          }
        }
        const box=regions.find(r=>r.w<w*.12&&r.h<h*.11&&inside(p,r)&&Math.abs(p.x-r.x)<r.w*.08);
        if(box&&p.align===.5){
          left=Math.max(left,x-box.w*k*.46);
          right=Math.min(right,x+box.w*k*.46);
        }
        const base=p.size*k;
        const aim=Math.max(min,base*(k>1.5?1:1.07));
        const available=Math.max(base*.86,(right-left)*p.size/Math.max(1,p.length));
        const size=Math.min(aim,Math.max(base,dy*.81),available,w*.92*p.size/Math.max(1,p.length));
        if(box&&size<min&&p.align===.5&&min*p.length/p.size<=(right-left)*1.34){
          // A short cell can use slightly narrower type. Wrapping it into
          // two lines would run through its top and bottom borders.
          place(p,x,y,min);
          p.node.style.transform+=' scaleX('+Math.min(1,(right-left)*p.size/(min*p.length))+')';
          continue;
        }
        const span=p.length*size/p.size;
        const anchor=clamp(x+(p.align-.5)*p.length*k,Math.max(w*.025,left)+span*p.align,Math.min(w*.975,right)-span*(1-p.align));
        place(p,anchor,y,size);
      }
    }
    // Preserve every strip of the source. Free margins absorb the change in
    // aspect, while the centre of each row gets room for its own content.
    const pixel=n=>Math.round(n*scale)/scale;
    function paint(l,t,r,b,x,y,right,bottom){
      if(r<=l||b<=t||right<=x||bottom<=y)return;
      g.drawImage(art,l,t,r-l,b-t,pixel(x),pixel(y),pixel(right)-pixel(x),pixel(bottom)-pixel(y));
    }
    const mid=H*.46,margin=w*.06;
    function band(t,b,at,end,l=0,r=w,k=1){
      const x=(w-(r-l)*k)/2;
      paint(0,t,l,b,0,at,x,end);
      paint(l,t,r,b,x,at,w-x,end);
      paint(r,t,w,b,w-x,at,w,end);
    }
    const visibility=art.style.visibility;
    const saved=new Map();
    function before(){
      for(const [node,css] of saved)if(node.isConnected)node.style.cssText=css;
      saved.clear();
      sheet.hidden=true;
      art.style.visibility=visibility;
      regions.length=lines.length=0;
      last=null;
      corners=[];
    }
    function draw(time){
      const nodes=labels.querySelectorAll('[data-pixeloop-read="label"]');
      if(nodes.length>120||(!nodes.length&&!story.hasAttribute('data-story-cues')))return;
      const items=Array.from(nodes,read);
      if(items.some(p=>![p.x,p.y,p.size,p.length].every(Number.isFinite)||p.size<=0))return;
      if(typeof window.pixeloopSubjectBounds==='function'&&Object.keys(window.pixeloopSubjectBounds(time)??{}).length)return;
      g.setTransform(scale,0,0,scale,0,0);
      g.clearRect(0,0,w,H);
      g.imageSmoothingQuality='high';
      const outer=regions.find(r=>r.w>w*.6&&r.h>h*.4&&r.w<w*.9&&Math.abs(r.x-w/2)<w*.06&&r.t>0&&r.b<h);
      const panels=regions.filter(r=>r.w>w*.18&&r.w<w*.52&&r.h>h*.05&&r.l>0&&r.r<w&&r.t>0&&r.b<h);
      if(!items.length&&!outer)return;
      const pair=panels.map(a=>[a,panels.find(b=>a.r<b.l&&Math.abs(a.w-b.w)<w*.03&&Math.abs(a.y-b.y)<h*.025&&
        Math.abs(a.h-b.h)<h*.04&&items.some(p=>inside(p,a))&&items.some(p=>inside(p,b)))])
        .filter(([,b])=>b).sort((a,b)=>b[0].w*b[0].h-a[0].w*a[0].h)[0];
      const [a,b]=pair??[];
      const gap=w*.04,pad=w*.008;
      const hero=items.find(p=>p.size>w*.032&&p.align===.5&&Math.abs(p.x-w/2)<w*.05);
      const board=outer&&!(outer.zoom>1.4&&(pair||hero))&&items.every(p=>p.x>=outer.l-pad&&p.x<=outer.r+pad)?outer:null;
      // A link across the seam carries information. Do not cut it to stack
      // two panels, even if they look like independent text columns.
      const linked=pair&&(lines.length>512||lines.some(([p,q])=>
        (Math.min(p.x,q.x)>=a.l||Math.max(p.x,q.x)<=b.r)&&
        Math.min(p.x,q.x)<(a.r+b.l)/2&&Math.max(p.x,q.x)>(a.r+b.l)/2&&
        Math.max(p.y,q.y)>=a.t&&Math.min(p.y,q.y)<=a.b));
      const column=pair&&!linked&&!board&&!hero&&a.h>h*.105&&
        items.every(p=>p.y<a.t||inside(p,a)||inside(p,b));
      if(column){
        // Separate columns become a single vertical reading order.
        const k=Math.min((w-margin*2)/Math.max(a.w,b.w),(H*.55-gap)/(a.h+b.h),3);
        const start=mid-(a.h+b.h)*k/2-gap/2;
        const t=Math.max(1,Math.min(a.t,b.t)-pad),end=Math.min(h,Math.max(a.b,b.b)+pad);
        const base=start+(a.h+b.h)*k+gap;
        paint(0,0,w,t,0,0,w,start);
        paint(0,Math.max(0,t-1),w,t,0,start,w,base);
        paint(0,end,w,h,0,base,w,H);
        for(const [r,at] of [[a,start],[b,start+a.h*k+gap]]){
          const l=(w-r.w*k)/2;
          const bottom=at+r.h*k;
          g.save();
          g.beginPath();
          g.roundRect(l,at,r.w*k,r.h*k,clamp(r.radius,0,r.h/2)*k);
          g.clip();
          paint(r.l,r.t,r.r,r.b,l,at,w-l,bottom);
          g.restore();
          typeset(items.filter(p=>inside(p,r)),p=>({x:w/2+(p.x-r.x)*k,y:at+(p.y-r.t)*k,k}));
        }
        typeset(items.filter(p=>p.y<a.t),p=>{
          if(outer&&p.y<outer.t){
            const k=(w-margin)/(outer.w+pad*2);
            const dy=Math.min(H*.47/outer.h,k*1.72);
            return {x:w/2+(p.x-outer.x)*k,y:mid-(outer.h/2+pad)*dy+(p.y-outer.t+pad)*k,k};
          }
          return {x:p.x,y:Math.max(H*(outer ? .226 : .085),start-(a.t-p.y)*2),k:2.15};
        });
      }else if(board){
        // A shared frame or a connector keeps a diagram together. Let wider
        // centred controls and lists use their own scale inside that frame.
        const k=(w-margin)/(board.w+pad*2);
        const dy=Math.min(H*.47/board.h,k*1.72);
        const left=board.l-pad,right=board.r+pad;
        // Preserve the aspect of a row of moving symbols. Put the extra
        // vertical space above and below it, not inside the icons.
        const symbols=regions.filter(r=>r.h>h*.06&&r.h<h*.22&&r.w/r.h>.75&&r.w/r.h<1.35&&inside(r,board));
        const rail=pair?{y:a.y}:symbols.find(r=>symbols.some(s=>Math.abs(s.x-r.x)>w*.08&&Math.abs(s.y-r.y)<h*.025));
        const slack=rail?Math.min(pair?a.h/2+pad:board.h*.17,(rail.y-board.t)*.93,(board.b-rail.y)*.93):0;
        const zoom=y=>mid+(y-board.y)*dy;
        function map(y){
          if(!rail||slack<1)return zoom(y);
          const d=y-rail.y,offset=slack*(dy-k);
          if(Math.abs(d)<=slack)return zoom(rail.y)+d*k;
          const pivot=Math.min(rail.y-slack-pad,board.t+board.h*.17);
          if(d<0)return zoom(y)+offset*clamp((y-pivot)/(rail.y-slack-pivot),0,1);
          return zoom(y)-offset*clamp((board.b-y)/(board.b-rail.y-slack),0,1);
        }
        const start=Math.max(0,board.t-pad),finish=Math.min(h,board.b+pad);
        const head=y=>map(start)+(y-start)*k;
        const foot=y=>map(finish)+(y-finish)*k;
        const edge=w*.03;
        band(0,start,head(0),map(start),left,right,k);
        band(finish,h,map(finish),foot(h),left,right,k);
        const rows=[];
        for(const r of panels){
          if(Math.abs(r.x-w/2)>w*.055||r.t<board.t||r.b>board.b||
            items.some(p=>p.y>r.t&&p.y<r.b&&!inside(p,r)))continue;
          const room=Math.min(r.l-left,right-r.r)*.09;
          const zoom=Math.min(dy,(w-2*margin)/(r.w+room*2));
          if(zoom<=k)continue;
          const extra=Math.min((r.t-board.t)*.36,(board.b-r.b)*.36,w*.0025);
          if(rows.some(row=>r.t-extra<row.b&&r.b+extra>row.t))continue;
          rows.push({l:r.l-room,r:r.r+room,t:r.t-extra,b:r.b+extra,k:zoom});
        }
        function stretch(t,b){
          if(rail&&slack>0){
            for(const cut of [rail.y-slack,rail.y+slack]){
              if(cut>t&&cut<b){band(t,cut,map(t),map(cut),left,right,k);t=cut;}
            }
          }
          band(t,b,map(t),map(b),left,right,k);
        }
        let from=start;
        for(const row of rows.sort((a,b)=>a.t-b.t)){
          if(row.t<from)continue;
          stretch(from,row.t);
          const pos=(w-(row.r-row.l)*row.k)/2;
          const inset=2*pad;
          const cuts=[0,left,left+inset,row.l,row.r,right-inset,right,w];
          const targets=[0,edge,edge+inset*k,pos,w-pos,w-edge-inset*k,w-edge,w];
          for(let i=0;i<cuts.length-1;i++)paint(cuts[i],row.t,cuts[i+1],row.b,targets[i],map(row.t),targets[i+1],map(row.b));
          from=row.b;
        }
        stretch(from,finish);
        typeset(items,p=>{
          const row=rows.find(r=>inside(p,r));
          const mate=p.align!==.5&&items.find(q=>q.align+p.align===1&&Math.abs(q.y-p.y)<h*.01);
          const extent=mate&&Math.abs(mate.anchor-p.anchor);
          const spread=extent>w*.22&&extent<w*.48&&Math.abs(mate.anchor+p.anchor-w)<w*.06;
          const z=spread?Math.min(dy,w*.745/extent):(row?.k??k);
          const centre=spread?w/2:row?(row.l+row.r)/2:board.x;
          const y=p.y<start?head(p.y):p.y>finish?foot(p.y):spread?zoom(p.y):map(p.y);
          return {x:w/2+(p.x-centre)*z,y,k:z};
        });
      }else if(hero&&(pair||items.every(p=>p.align===.5||p.y>hero.y+h*.1))){
        // Title slates: give the headline, supporting line and action their
        // own baselines. Width is measured in the document's actual typeface.
        const k=1.7,dy=Math.min(H*.86/h,1.8);
        const y0=mid+(0-h/2)*dy;
        const y1=mid+(h/2)*dy;
        const l=w*.241;
        band(0,h,y0,y1,l,w-l,k);
        const off=items.filter(p=>pair&&p!==hero&&p.align!==.5&&p.y<b.b);
        typeset(items.filter(p=>!off.includes(p)),p=>({x:w/2+(p.x-w/2)*k,y:y0+p.y*dy,k:Math.min(k,(w-margin*2)/Math.max(1,p.length))}));
        typeset(off,p=>({x:p.x,y:y0+(p.y-a.h)*dy,k:1}));
      }else{
        typeset(items,p=>({x:p.x,y:top+p.y,k:1}));
        return;
      }
      sheet.hidden=false;
      art.style.visibility='hidden';
    }
    return {before,draw};
  }
  if(fill){
    const layout=portraitLayout();
    const draw=window.pixeloopDrawFrame;
    window.pixeloopDrawFrame=async time=>{
      layout?.before();
      await draw(time);
      fill();
      layout?.draw(time);
    };
  }
}
