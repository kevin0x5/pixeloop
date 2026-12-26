import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalid } from './domain.mjs';
import { projectPath } from './composition-files.mjs';

export function operationCheckpoints(frames,phase='full'){
  const last=frames-1;
  return {before:0,press:Math.round(last*(phase==='action'?.50:.46)),result:Math.round(last*(phase==='action'?.9:phase==='after'?.5:.82))};
}

export function resultFocus(frame,frames,panelWidth,panelHeight,imageWidth,imageHeight,region){
  if(!region||frames<6||!imageWidth||!imageHeight)return {zoom:1,x:0,y:0};
  const contain=Math.min(panelWidth/imageWidth,panelHeight/imageHeight);
  const width=imageWidth*contain,height=imageHeight*contain;
  const peak=Math.max(1,Math.min(4,panelWidth*.88/(width*region.width),panelHeight*.84/(height*region.height)));
  const t=Math.min(1,Math.max(0,frame/(frames-1)));
  const u=Math.max(0,Math.min(1,t/.24,(.94-t)/.22));
  if(!u)return {zoom:1,x:0,y:0};
  const p=u*u*(3-2*u),zoom=1+(peak-1)*p;
  function offset(container,size,center){
    const start=(container-size)/2;
    if(peak===1)return 0;
    if(size*peak<=container)return p*((container-size*peak)/2-start*peak);
    return p*Math.max(container-(start+size)*peak,Math.min(-start*peak,container/2-(start+size*center)*peak));
  }
  return {zoom,x:offset(panelWidth,width,region.x+region.width/2),y:offset(panelHeight,height,region.y+region.height/2)};
}

export async function readOperation(root,scene){
  const value=scene.operation;
  if(scene.layout!=='operation'){
    if(value!==undefined)throw new Invalid('操作参数需要配合产品操作布局。');
    return;
  }
  const fields=['subject','before','action','after','phase','kind','region','resultRegion','resultAsset'];
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!fields.includes(k))||
      scene.detail||scene.objects?.length||scene.values?.length||scene.lines?.length||scene.motion==='stagger')
    throw new Invalid('操作镜头需要输入对象、原状态、操作和具体结果。');
  const {subject,before,action,after,phase='full',kind='workflow',resultAsset,region,resultRegion}=value;
  for(const [s,limit] of [[subject,32],[before,52],[action,22],[after,52]]){
    if(typeof s!=='string'||!s.trim()||s.length>limit)throw new Invalid('请填写简短、可读的操作对象、原状态、控件和结果。');
  }
  if(before.trim()===after.trim()||!['before','action','after','full'].includes(phase)||!['workflow','compare','toggle'].includes(kind))
    throw new Invalid('请选择有效操作阶段和表现方式，并写明结果与原状态的差异。');
  if(['full','action'].includes(phase)&&scene.frames<6)throw new Invalid('操作与结果至少需要六帧供观察。');
  const rectangle=r=>r&&[r.x,r.y,r.width,r.height].every(Number.isFinite)&&r.x>=0&&r.y>=0&&
    r.width>0&&r.height>0&&r.x+r.width<=1.000001&&r.y+r.height<=1.000001;
  if(scene.asset){
    if(!/^assets\/.+\.(png|jpe?g|webp)$/i.test(scene.asset))throw new Invalid('原始界面请使用工程中导入的 PNG、JPEG 或 WebP 截图。');
    if(!rectangle(region)||resultRegion!==undefined&&!rectangle(resultRegion))throw new Invalid('请以原截图的归一化坐标圈出控件和可选的结果区域。');
    if(!resultAsset&&phase!=='before')throw new Invalid('展示实际操作结果需提供操作后的截图。');
    if(resultAsset){
      const file=projectPath(resultAsset);
      if(file===scene.asset||!/^assets\/.+\.(png|jpe?g|webp)$/i.test(file)||!await stat(join(root,file)).then(f=>f.isFile(),()=>false))
        throw new Invalid('请选择工程中可读取且不同于原图的结果截图。');
    }
  }else if(region||resultRegion||resultAsset)throw new Invalid('结果截图和控件区域须使用对应的原截图。');
  return {subject:subject.trim(),before:before.trim(),action:action.trim(),after:after.trim(),phase,kind,
    ...(region&&{region}),...(resultAsset&&{resultAsset}),...(resultRegion&&{resultRegion})};
}

export const operationStyle=`
  #stage .operation{padding:0;background:var(--film-surface,#142030);color:var(--film-text,#f0f5fa)}
  #stage .operation::before,#stage .operation::after{display:none}
  #stage .operation h1{position:absolute;left:7%;right:7%;top:8%;max-width:90%;font-size:calc(var(--headline)*.76);line-height:1.12}
  #stage .operation>.name{position:absolute;right:7%;top:3%;font-size:var(--small)}
  .op-panel{position:absolute;inset:22% 7% 15%;isolation:isolate;font-size:var(--route-label);line-height:1.16;color:inherit;
    border-radius:.8em;background:color-mix(in srgb,currentColor 7%,transparent);border:1px solid color-mix(in srgb,currentColor 28%,transparent)}
  .op-mark{position:absolute;right:2.3%;top:4%;font-size:.78em;opacity:.86;z-index:4}
  .op-subject{position:absolute;left:4%;top:7%;font-weight:720;max-width:73%;overflow-wrap:anywhere}
  .op-well{position:absolute;top:32%;bottom:25%;width:42%;border:2px solid color-mix(in srgb,currentColor 42%,transparent);
    border-radius:.42em;background:color-mix(in srgb,currentColor 4%,transparent)}
  .op-well.op-input{left:4%}.op-well.target{right:4%}
  .op-well-label{position:absolute;top:9%;left:6%;right:6%;font-size:.78em;white-space:normal}
  .op-token{position:absolute;top:54%;left:25%;width:1.6em;height:1.23em;transform:translate(-50%,-50%);
    border-radius:.19em;background:var(--accent);border:.08em solid color-mix(in srgb,var(--accent) 40%,white);box-shadow:0 .12em .22em #0004}
  .op-token::before{content:"";position:absolute;left:19%;top:25%;width:36%;height:9%;border-radius:1em;background:#152438d9;box-shadow:0 .25em #152438d9}
  .op-well.target.is-result{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 16%,transparent)}
  .op-control{position:absolute;left:50%;bottom:5%;min-width:27%;max-width:76%;min-height:1.55em;transform:translateX(-50%);
    display:grid;place-items:center;gap:.3em;padding:.14em .48em;border:2px solid var(--accent);border-radius:.4em;
    color:inherit;text-align:center;background:color-mix(in srgb,var(--accent) 20%,var(--film-surface,#142030));font-weight:650}
  .op-control.is-down{transform:translate(-50%,.12em) scale(.93);background:var(--accent);color:#142030}
  .op-control.is-activated{background:var(--accent);color:#142030}
  .op-pointer{position:absolute;width:.84em;height:1.07em;z-index:5;transform:translate(-6%,-3%);pointer-events:none;
    background:#fafbfc;clip-path:polygon(0 0,100% 62%,60% 68%,77% 100%,57% 100%,41% 74%,13% 93%);filter:drop-shadow(0 1px 2px #0007)}
  .op-state{position:absolute;left:5%;right:5%;top:35%;bottom:34%;display:flex;align-items:center;justify-content:center;
    gap:.55em;text-align:center;border:2px solid color-mix(in srgb,currentColor 25%,transparent);border-radius:.45em}
  .op-state.is-result{border-color:var(--accent)}
  .op-switch{position:relative;width:1.9em;height:1em;border-radius:2em;background:#788593}
  .op-switch::before{content:"";position:absolute;left:.09em;top:.08em;width:.83em;height:.83em;background:#fff;border-radius:50%}
  .op-state.is-result .op-switch{background:var(--accent)}.op-state.is-result .op-switch::before{left:.99em}
  .op-value{max-width:70%;overflow-wrap:anywhere}
  .op-screen{position:absolute;inset:0;overflow:hidden}
  .op-screen img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
  .op-screen .op-target{position:absolute;border:2px solid var(--accent);border-radius:.12em}
  .op-screen .op-target.is-activated{background:color-mix(in srgb,var(--accent) 38%,transparent);outline:3px solid var(--accent)}
  .op-source-note{position:absolute;left:0;right:0;top:102%;font-size:.84em;line-height:1.24}
  .op-panel.is-source{background:var(--film-surface,#142030);border:0}
  .op-panel.is-source .op-mark{top:auto;bottom:102%;right:0}
  #stage.mobile .op-panel{inset:26% 6% 18%}
`;

export function createOperation(article,scene,checkpoints,focusResult){
  const config=scene.operation,images=Boolean(scene.asset);
  function add(parent,tag,cls,text){
    const el=document.createElement(tag);el.className=cls;if(text)el.textContent=text;parent.append(el);return el;
  }
  const panel=add(article,'div','op-panel'+(images?' is-source':''));
  const legend=add(panel,'span','op-mark',images?'来源截图':'交互示意');legend.dataset.pixeloopRead='';
  let well, token, control, state, value, from, to, target, note, pointer;
  if(images){
    const screen=add(panel,'div','op-screen');
    from=add(screen,'img','op-before');from.src=scene.asset;from.alt=config.before;
    if(config.resultAsset){to=add(screen,'img','op-after');to.src=config.resultAsset;to.alt=config.after;}
    target=add(screen,'div','op-target');
    note=add(panel,'div','op-source-note');note.dataset.pixeloopRead='';
    pointer=add(screen,'div','op-pointer');
  }else{
    add(panel,'div','op-subject',config.subject).dataset.pixeloopRead='';
    if(config.kind==='workflow'){
      const input=add(panel,'div','op-well op-input'),output=add(panel,'div','op-well target');
      add(input,'span','op-well-label',config.before).dataset.pixeloopRead='';
      add(output,'span','op-well-label',config.after).dataset.pixeloopRead='';
      well=output;token=add(panel,'div','op-token');
    }else{
      state=add(panel,'div','op-state');
      if(config.kind==='toggle')add(state,'span','op-switch');
      value=add(state,'span','op-value');value.dataset.pixeloopRead='';
    }
    control=add(panel,'div','op-control',config.action);control.dataset.pixeloopRead='';
    pointer=add(panel,'div','op-pointer');
  }
  const {press,result}=checkpoints(scene.frames,config.phase);
  const clamp=t=>Math.max(0,Math.min(1,t));
  return frame=>{
    const f=config.phase==='before'?0:config.phase==='after'?scene.frames-1:frame;
    const pressed=config.phase!=='before'&&config.phase!=='after'&&f>=press&&f<press+Math.max(1,Math.ceil((result-press)*.36));
    const done=config.phase==='after'||config.phase!=='before'&&f>=result;
    const activated=config.phase!=='before'&&f>=press&&!done;
    const move=done?1:clamp((f-press-1)/Math.max(1,result-press-1));
    const t=clamp(f/Math.max(1,press));
    const reach=t*t*(3-2*t);
    let px,py;
    if(images){
      const w=panel.clientWidth,h=panel.clientHeight;
      const scale=Math.min(w/(from.naturalWidth||w),h/(from.naturalHeight||h));
      const iw=(from.naturalWidth||w)*scale,ih=(from.naturalHeight||h)*scale;
      const box=config.region;
      // Approach and leave on the same transform as the real control. A
      // click must stay registered on the source even with letterboxing.
      const span=Math.max(1,result-press);
      const zoomTime=f<press?f/press*.5:.5+.5*clamp((f-press)/span);
      const view=focusResult(zoomTime*100,101,w,h,from.naturalWidth,from.naturalHeight,box);
      const gain=config.phase==='before'||done||scene.frames<12?0:Math.min(.55,1.45/Math.max(.001,view.zoom-1));
      const zoom=1+gain*(view.zoom-1),tx=gain*view.x,ty=gain*view.y;
      from.style.transformOrigin='0 0';
      from.style.transform='translate('+tx+'px,'+ty+'px) scale('+zoom+')';
      const x=tx+zoom*((w-iw)/2+iw*box.x),y=ty+zoom*((h-ih)/2+ih*box.y);
      Object.assign(target.style,{left:x+'px',top:y+'px',width:zoom*iw*box.width+'px',height:zoom*ih*box.height+'px'});
      target.classList.toggle('is-down',pressed);target.classList.toggle('is-activated',activated);target.hidden=done;
      from.style.opacity=done?'0':'1';if(to)to.style.opacity=done?'1':'0';
      if(to&&config.resultRegion){
        const start=config.phase==='after'?0:result;
        const focus=focusResult(Math.max(0,frame-start),scene.frames-start,w,h,to.naturalWidth,to.naturalHeight,config.resultRegion);
        to.style.transformOrigin='0 0';
        to.style.transform='translate('+focus.x+'px,'+focus.y+'px) scale('+focus.zoom+')';
      }
      note.textContent=done?config.after:activated?'已点按「'+config.action+'」':config.before;
      px=x+zoom*iw*box.width*.5;py=y+zoom*ih*box.height*.5;
    }else{
      if(well){well.classList.toggle('is-result',done);token.style.left=(25+50*move*move*(3-2*move))+'%';}
      if(state){state.classList.toggle('is-result',done);value.textContent=done?config.after:config.before;}
      control.classList.toggle('is-down',pressed);
      control.classList.toggle('is-activated',activated);
      px=panel.clientWidth*.55;py=control.offsetTop+control.offsetHeight*.55;
    }
    const bow=Math.sin(reach*Math.PI)*.035;
    pointer.style.left=Math.min(panel.clientWidth-1,px+panel.clientWidth*(.15*(1-reach)+bow))+'px';
    pointer.style.top=Math.max(1,py-panel.clientHeight*.18*(1-reach))+'px';
    pointer.hidden=done||config.phase==='before';
  };
}

function readOperationFrame(id,region,compare){
  const article=document.querySelector('[data-pixeloop-scene="'+CSS.escape(id)+'"]');
  const panel=article.querySelector('.op-panel'), control=panel.querySelector('.op-control,.op-target');
  const pointer=panel.querySelector('.op-pointer'),bounds=control.getBoundingClientRect(),tip=pointer.getBoundingClientRect();
  const object=panel.querySelector('.op-token');
  const center=object?.getBoundingClientRect(),source=panel.querySelector('.op-before'),after=panel.querySelector('.op-after');
  const sample={pressed:control.classList.contains('is-down'),activated:!control.hidden&&control.classList.contains('is-activated')&&
      getComputedStyle(control).backgroundColor!=='rgba(0, 0, 0, 0)',contact:!pointer.hidden&&tip.left>=bounds.left&&tip.left<=bounds.right&&tip.top>=bounds.top&&tip.top<=bounds.bottom,
    controlZoom:source?source.getBoundingClientRect().width/panel.getBoundingClientRect().width:1,
    status:panel.querySelector('.op-value,.op-source-note')?.textContent??null,
    transferred:panel.querySelector('.op-well.target')?.classList.contains('is-result')??false,
    objectX:center?(center.x+center.width/2-panel.getBoundingClientRect().x)/panel.getBoundingClientRect().width:null,
    actualImage:source?(after&&getComputedStyle(after).opacity==='1'?'after':'before'):null,
    visible:bounds.width>0&&bounds.height>0&&getComputedStyle(article).visibility==='visible'};
  if(compare&&source&&after){
    const canvas=document.createElement('canvas');canvas.width=192;canvas.height=128;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const read=img=>{
      const {x,y,width,height}=region??{x:0,y:0,width:1,height:1};
      ctx.clearRect(0,0,192,128);
      ctx.drawImage(img,x*img.naturalWidth,y*img.naturalHeight,width*img.naturalWidth,height*img.naturalHeight,0,0,192,128);
      return ctx.getImageData(0,0,192,128).data;
    };
    const a=read(source),b=read(after);
    let changed=0;
    for(let i=0;i<a.length;i+=4)if(Math.max(...[0,1,2,3].map(k=>Math.abs(a[i+k]-b[i+k])))>=16)changed++;
    sample.resultPixels=changed;
  }
  if(region&&after&&sample.actualImage==='after'){
    const box=after.getBoundingClientRect(),viewport=after.parentElement.getBoundingClientRect();
    const scale=Math.min(box.width/after.naturalWidth,box.height/after.naturalHeight);
    const iw=after.naturalWidth*scale,ih=after.naturalHeight*scale;
    const x=box.x+(box.width-iw)/2+iw*region.x,y=box.y+(box.height-ih)/2+ih*region.y;
    const w=iw*region.width,h=ih*region.height;
    const intersection=Math.max(0,Math.min(viewport.right,x+w)-Math.max(viewport.left,x))*
      Math.max(0,Math.min(viewport.bottom,y+h)-Math.max(viewport.top,y));
    sample.resultView={zoom:box.width/viewport.width,visible:Math.min(1,intersection/(w*h)),
      frameFit:Math.max(1,Math.min(4,viewport.width*.88/w,viewport.height*.84/h)),
      widthAt390:390*w/innerWidth,heightAt390:390*h/innerWidth};
  }
  return sample;
}

export async function verifyOperationScenes(film,evaluate,report){
  const reviews=[];
  for(const scene of film.scenePlan?.scenes??[]){
    if(!scene.operation)continue;
    const {phase,kind,after,resultRegion}=scene.operation,timing=operationCheckpoints(scene.frames,phase);
    const focus=phase==='after'&&scene.asset&&resultRegion&&scene.frames>=6;
    const stages=phase==='before'?['before']:phase==='after'?(focus?['startContext','result','endContext']:['result']):['before','press','result'];
    if(focus){timing.startContext=0;timing.endContext=scene.frames-1;}
    if(scene.asset&&resultRegion&&['full','action'].includes(phase)&&scene.frames-timing.result>=6){
      timing.detail=Math.floor((timing.result+scene.frames-1)/2);
      timing.endContext=scene.frames-1;
      stages.push('detail','endContext');
    }
    if((phase==='full'||phase==='action')&&timing.result>timing.press+1){
      const last=timing.result-1;
      timing.activation=Math.ceil((timing.press+last)/2);timing.beforeResult=last;
      stages.splice(stages.indexOf('result'),0,'activation','beforeResult');
    }
    const samples={};
    for(const stage of stages){
      const at=(scene.startFrame+timing[stage])/film.fps;
      const s=await evaluate('(async()=>{await window.pixeloopCapture('+at+');return ('+readOperationFrame.toString()+')('+
        JSON.stringify(scene.id)+','+JSON.stringify(resultRegion??null)+','+(stage==='result')+');})()');
      samples[stage]=s;
      const context=stage==='startContext'||stage==='endContext';
      const waiting=stage==='activation'||stage==='beforeResult';
      const missing=stage==='detail'?!(s.resultView?.visible>=.995)||!samples.result.resultView||
        Math.abs(s.resultView.zoom-samples.result.resultView.frameFit)>.015:
        context?!s.resultView||Math.abs(s.resultView.zoom-1)>.002:
        waiting?!(s.visible&&s.activated)||scene.asset&&(s.actualImage!=='before'||s.status===scene.operation.before):
        stage==='press'?!(s.visible&&s.pressed&&s.contact&&s.activated):
        stage==='before'?s.actualImage==='after'||s.transferred:
        scene.asset?s.actualImage!=='after'||!(s.resultPixels>=3)||focus&&
          (!(s.resultView?.visible>=.995)||!samples.startContext.resultView||
            Math.abs(s.resultView.zoom-samples.startContext.resultView.frameFit)>.015):
          kind==='workflow'?!(s.transferred&&s.objectX>.65):s.status!==after;
      if(missing)report({kind:'operation',at,reason:'镜头「'+scene.title+'」'+
        (context?'结果特写未回到完整的操作界面。':waiting?'控件触发后至结果出现前缺少可见反馈。':stage==='press'?'无法看到指针按下目标控件。':stage==='before'?'输入已经呈现结果状态。':
        scene.asset?'两张截图的结果区域缺少可见变化。':'实际结果未在画面中就位。')});
    }
    reviews.push({sceneId:scene.id,mode:scene.asset?'screenshots':'illustration',phase,samples});
  }
  return reviews;
}
