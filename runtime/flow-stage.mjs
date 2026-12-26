import { drawDocuments } from './flow-documents.mjs';
import { drawResults } from './flow-results.mjs';
import { drawCurrent } from './flow-light.mjs';
import { drawMaterial } from './flow-material.mjs';

export const flowStageStyles=`
  #stage article.flow.current-study{display:block;isolation:isolate;padding:0;overflow:hidden}
  #stage article.flow.current-study::before,#stage article.flow.current-study::after{display:none}
  #stage article.flow.current-study .px-flow-stage,
  #stage article.flow.current-study canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
  #stage article.flow.current-study :is(h1,.name){
    position:absolute;top:7%;left:7%;max-width:85%;z-index:2;margin:0;
    letter-spacing:.045em;line-height:1.2;font-size:calc(.87 * var(--body));font-weight:590;
    color:var(--ink);-webkit-text-fill-color:currentColor;background:none;opacity:.78;overflow-wrap:anywhere}
  #stage article.flow.current-study .name+h1{left:auto;right:7%}
  #stage article.flow.current-study .name::after{display:none}
  #stage article.flow.current-study .px-flow-node{position:absolute;z-index:1;left:7%;width:86%;
    line-height:1.17;letter-spacing:-.035em;font-weight:720;overflow-wrap:anywhere;
    text-wrap:balance;line-break:strict;font-kerning:normal;color:var(--ink)}
  #stage article.flow.current-study .split::before{content:"";display:inline-block;
    width:.56em;height:.09em;margin-right:.32em;vertical-align:.32em;background:var(--lane)}
`;

export function flowStageScript(scenes){
  if(!scenes.some(s=>s.flow?.story?.art))return 'const paintFlow=()=>null;';
  const use=key=>scenes.some(s=>s.flow?.story?.art===key);
  return 'const paintFlow=('+makeFlowStage.toString()+')('+
    (use('documents')?drawDocuments.toString():'null')+','+
    (use('current')||use('results')||use('documents')?drawCurrent.toString():'null')+','+(use('results')?drawResults.toString():'null')+','+(use('objects')?drawMaterial.toString():'null')+');';
}

// At most two plates can be on screen during a dissolve. Reuse the
// surfaces rather than retaining a full-resolution bitmap per chapter.
function makeFlowStage(documents,current,results,material){
  const plates=[],textures=new Map();
  const mix=(a,b,t)=>a+(b-a)*t;
  const fade=(a,b,x)=>{
    const q=Math.min(1,Math.max(0,(x-a)/(b-a)));
    return q*q*(3-2*q);
  };
  const rand=i=>{
    const v=Math.sin(i*32.213+154)*4385.69;
    return v-Math.floor(v);
  };
  return (article,scene,book,index)=>{
    const {story,nodes,edges,picture}=scene.flow;
    if(!story?.art||!picture||nodes.some(n=>n.sub)||edges.some(e=>e.label))return;
    const {boxes,beats,segments}=picture;
    const groups=[];
    for(const box of boxes)(groups[box.rank]??=[]).push(box);
    // Keep the diagram renderer for arbitrary authored topologies.
    if(groups.some(row=>row.length>3)||groups.filter(row=>row.length>1).length>1||
      (story.intent==='parallel'&&segments.some(e=>e.back)))return;
    const {width:w,height:h}=book,s=Math.min(w,h),tall=h>w;
    const {brand}=book.plan;
    const pair=!story.back&&[3,4].includes(groups.length)&&
      groups.every((r,i)=>r.length===(i===1?2:1))&&segments.length===boxes.length;
    const isResults=story.art==='results'&&story.unique&&pair;
    const isDocuments=story.art==='documents'&&pair;
    const isMaterial=story.art==='objects';
    if(isMaterial&&!picture.program)return;
    const onsets=beats.map((beat,k)=>k&&isMaterial?mix(beats[k-1],beat,.23):beat);
    if(groups.length<2||segments.filter(e=>e.back).length>1)return;
    const css=getComputedStyle(article);
    const surface=brand.palette?.surface||(book.preset&&css.getPropertyValue('--pl-vibe-surface').trim());
    const light=/^#[0-9a-f]{6}$/i.test(surface)?[.2126,.7152,.0722].reduce((v,f,i)=>v+f*parseInt(surface.slice(1+i*2,3+i*2),16),0)>145:
      isMaterial||['ink','editorial','linen','paper','watercolor','swiss'].includes(brand.style);
    const paper=light?'#f4f0e7':'#030710';
    const ink=light?'#191d21':'#f3f6fc';
    const gold=brand.style==='luxury';
    const inks=light?[['#41546e','#1645bc','#003359'],['#de5635','#cf3c0e','#9a3e21'],['#187a6e','#21885c','#234433']]:
      [['#293dd4',gold?'#edb566':'#2daffd',gold?'#fffade':'#c0fffa'],
       ['#b8316c','#ff8554','#ffedd6'],['#552091','#af79ff','#ece3ff']];
    if(brand.palette||book.preset||brand.accentExplicit){
      const accent=brand.palette?.accent||css.getPropertyValue('--accent').trim();
      if(/^#[0-9a-f]{6}$/i.test(accent))inks[0][1]=accent;
    }
    const wrap=document.createElement('div');
    wrap.className='px-flow-stage';
    article.classList.add('current-study');
    article.style.setProperty('--ink',brand.palette?.text??ink);
    article.append(wrap);
    const lines=groups.map((row,i)=>row.map((b,j)=>{
      const label=document.createElement('div');
      label.dataset.node=b.id;label.dataset.pixeloopRead='1';
      label.textContent=b.label;
      label.style.display='none';
      label.className='px-flow-node'+(row.length>1?' split':'');
      label.style.setProperty('--lane',inks[j][1]);
      wrap.append(label);
      return label;
    }));
    const returns=segments.find(e=>e.back);
    const destination=boxes.find(b=>b.id===returns?.to)?.rank;
    const view={w,h,s,ink:brand.palette?.text??ink,groups,story,beats,inks,light,rand,fade,mix,textures,paper:surface||paper,program:picture.program,
      captions:scene.captionsOnly,returnRank:destination};
    let prepared=false;
    function arrange(){
      const title=article.querySelector('h1'),name=article.querySelector('.name');
      const top=.07*h;
      for(const cap of [title,name].filter(Boolean)){
        cap.style.maxWidth=w*(title&&name ? .4 : .86)+'px';
        if(cap.offsetHeight>h*.067)cap.style.fontSize=Math.min(.031*s,.026*h)+'px';
      }
      const y=top+Math.max(title?.offsetHeight||0,name?.offsetHeight||0,s*.028)+.027*s;
      const available=(tall?.298:.345)*h-y;
      for(const row of lines){
        let size=s*(row.length>1?.072:tall?.112:.1);
        let pos=y;
        for(const el of row)el.style.display='block';
        for(let j=0;j<16;j++){
          for(const el of row)el.style.fontSize=size+'px';
          pos=y;
          for(const el of row){
            el.style.top=pos+'px';pos+=el.offsetHeight+size*.06;
          }
          if(pos<=available+y)break;
          size*=.89;
        }
        for(const el of row)el.style.display='none';
      }
    }
    return frame=>{
      if(!prepared){arrange();prepared=true;}
      const canvas=plates[index%2]??=document.createElement('canvas');
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      if(canvas.parentElement!==wrap)wrap.prepend(canvas);
      // Pin thin additive strokes to one raster path across seeks.
      const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:!isMaterial});
      ctx.reset();
      const p=mix(story.from,story.to,frame/scene.frames);
      const i=Math.max(0,beats.findLastIndex(t=>p>=t-1e-8));
      const a=beats[i],b=beats[i+1]??1;
      const u=Math.max(0,Math.min(1,(p-a)/(b-a)));
      const progress=i+(i<beats.length-1?mix(u,fade(0,1,u),.67):0);
      const visible=Math.max(0,onsets.findLastIndex(t=>p>=t-1e-8));
      const rank=visible<groups.length?visible:destination??groups.length-1;
      const edge=onsets[visible+1];
      const decay=Math.min(.024,edge===undefined?0:(edge-onsets[visible])*.2);
      const outgoing=edge===undefined?0:fade(edge-decay,edge,p);
      for(const [k,row] of lines.entries()){
        const active=k===rank;
        const upcoming=visible<groups.length-1?k===rank+1:k===destination;
        const opacity=scene.captionsOnly?0:active?1-fade(0,.61,outgoing):upcoming?fade(.39,1,outgoing):0;
        for(const el of row){
          el.classList.toggle('active',active);
          el.style.display=opacity>.001?'block':'none';
          el.style.opacity=String(opacity);
          el.style.transform='translateY('+((active?-outgoing:1-outgoing)*s*.038)+'px)';
        }
      }
      ctx.fillStyle=surface||paper;ctx.fillRect(0,0,w,h);
      const data={...view,p,i,u,progress};
      delete canvas[Symbol.for('pixeloop.readings')];
      if(isDocuments)documents(ctx,data);
      else if(isMaterial)material(ctx,data);
      else if(isResults)results(ctx,data);
      else current(ctx,data);
    };
  };
}
