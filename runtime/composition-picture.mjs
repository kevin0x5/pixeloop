import {comparePngSamples} from './composition-pixels.mjs';

// Called in the render page after the glyph boxes and caption text have been checked.
function muteInk(marker) {
  const roots=marker===undefined?document.querySelectorAll('[data-pixeloop-caption]'):
    [...document.querySelectorAll('[data-pixeloop-fact]')].filter(node=>node.dataset.pixeloopFact===marker);
  const nodes=new Set([...roots].flatMap(node=>[node,...node.querySelectorAll('*')]));
  const previous=[];
  for(const node of nodes){
    if(!node.getClientRects().length)continue;
    previous.push([node,node.getAttribute('style')]);
    for(const property of ['-webkit-text-fill-color','-webkit-text-stroke-color','text-decoration-color'])
      node.style.setProperty(property,'transparent','important');
    node.style.setProperty('text-shadow','none','important');
    if(node.matches('text,tspan')){
      node.style.setProperty('fill','transparent','important');
      node.style.setProperty('stroke','transparent','important');
    }
    if(getComputedStyle(node).backgroundClip.split(',').some(value=>value.trim()==='text')){
      node.style.setProperty('background-image','none','important');
      node.style.setProperty('background-color','transparent','important');
    }
  }
  return () => {
    for(const [node,css] of previous){
      if(css===null)node.removeAttribute('style');
      else node.setAttribute('style',css);
    }
  };
}

export async function measureCaptionInk(call, evaluate, bounds, authored, marker) {
  const first=await sampleInk(call,evaluate,bounds,authored,marker,false);
  // A clipped compositor read can omit an overlaid text layer. Check an
  // apparent absence against the same region of the full presented frame.
  if(first.visible!==false)return first;
  return sampleInk(call,evaluate,bounds,authored,marker,true);
}

const nextPaint='new Promise(resolve=>requestAnimationFrame(()=>resolve()))';
const presented='new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))';

async function sampleInk(call,evaluate,bounds,authored,marker,confirm){
  const clip = {...bounds, scale:Math.min(1,800/bounds.width,240/bounds.height)};
  // Preserve the full composited surface between consecutive region reads.
  // A viewport-sized clip can otherwise drop a translated text layer on
  // the following seek. Keep the independent full-frame check on a miss.
  const capture = async () => (await call('Page.captureScreenshot',{
    format:'png',fromSurface:true,...(!confirm&&{clip,captureBeyondViewport:true}),
  })).data;
  const compare=(a,b)=>comparePngSamples(call,a,b,false,confirm?bounds:undefined);
  if(confirm)await evaluate(presented);
  const visible = await capture();
  const token = crypto.randomUUID();
  const moving=await evaluate(`window[${JSON.stringify(token)}]=(${muteInk.toString()})(${JSON.stringify(marker)});
    ${Boolean(authored)} && (document.querySelector('canvas,svg animate,svg animateTransform')!==null ||
      document.getAnimations().some(a=>a.playState==='running') || [...document.querySelectorAll('video')].some(v=>!v.paused))`);
  let hidden,repeat;
  try {
    await evaluate(confirm?presented:nextPaint);
    hidden = await capture();
    if(moving)repeat=await capture();
  } finally {
    await evaluate(`window[${JSON.stringify(token)}]();delete window[${JSON.stringify(token)}]`);
  }
  const sample = await compare(visible,hidden);
  const minimum = Math.max(2,Math.ceil(sample.pixels*.0008));
  if(repeat && hidden!==repeat){
    const background=await compare(hidden,repeat);
    if(background.above8>=Math.max(minimum,sample.above8*.10))
      return {pixels:sample.pixels,contrast14:sample.contrast14,contrast3:sample.contrast3,visible:null};
  }
  return {pixels:sample.pixels,contrast14:sample.contrast14,contrast3:sample.contrast3,
    visible:sample.contrast14 >= minimum || sample.above24 >= minimum,weak:sample.contrast3 < minimum};
}

function barGeometry(id) {
  const article=document.querySelector('[data-pixeloop-scene="'+id+'"]');
  // Project vertical measurements onto the same increasing axis as bars.
  // Inspect the painted geometry, including the independent baseline.
  if(article.classList.contains('pl-study')){
    const zero=innerHeight-article.querySelector('.pl-zero').getBoundingClientRect().top;
    return [...article.querySelectorAll('.pl-station')].map(col=>{
      const track=col.getBoundingClientRect(),bar=col.querySelector('.pl-glass').getBoundingClientRect();
      const text=col.querySelector('.pl-value');
      return {left:innerHeight-track.bottom,width:track.height,start:innerHeight-bar.bottom,
        end:innerHeight-bar.top,zero,id:col.dataset.chartId,label:col.querySelector('.pl-tag').textContent,
        shown:Number(getComputedStyle(text).opacity)>.95?text.textContent:''};
    });
  }
  const rows = article.querySelectorAll('.chart-row');
  return [...rows].map(row => {
    const track=row.querySelector('.chart-track').getBoundingClientRect();
    const bar=row.querySelector('.bar').getBoundingClientRect();
    const zero=row.querySelector('.chart-zero').getBoundingClientRect();
    return {left:track.left,width:track.width,start:bar.left,end:bar.right,zero:zero.left,
      y:row.getBoundingClientRect().top,
      id:row.dataset.chartId,label:row.querySelector('span').textContent,shown:row.querySelector('strong').textContent};
  });
}

export async function verifyCharts(film,evaluate,report) {
  const charts=[];
  for(const shot of film.scenePlan?.scenes??[]){
    const scene=shot.study?.phase==='answer'?{...shot,values:shot.study.rows,chart:{unit:shot.study.unit}}:shot;
    if(!scene.values.length)continue;
    const frame=scene.endFrame-1;
    const actual=await evaluate(`(async()=>{await window.pixeloopCapture(${frame/film.fps});
      return (${barGeometry.toString()})(${JSON.stringify(scene.id)});})()`);
    const numbers=scene.values.map(item=>item.value);
    const [low,high]=scene.chartAxis??scene.chart?.domain??[Math.min(0,...numbers), Math.max(0,...numbers)];
    const scale=Math.max(Math.abs(low),high)||1;
    const span=(high/scale-low/scale)||1;
    const zero=-low/scale/span;
    const rows=scene.values.map(({id,label,value},i)=>{
      const box=actual[i];
      if(!box?.width)return {label,value,matched:false};
      const position=(x)=>box.left+x*box.width;
      const signed=value/scale/span;
      const matched=Math.abs(box.zero-position(zero))<=1 &&
        Math.abs(box.start-position(zero+Math.min(0,signed)))<=1 &&
        Math.abs(box.end-position(zero+Math.max(0,signed)))<=1 &&
        Math.abs(box.zero-actual[0].zero)<=1 && box.label===label && box.id===id &&
        box.shown===String(value)+(scene.chart?.unit?' '+scene.chart.unit:'');
      return {...(id&&{id}),label,value,matched,zero:box.zero,start:box.start,end:box.end};
    });
    if(rows.some(row=>!row.matched)||rows.length!==actual.length)report({kind:'chart',at:frame/film.fps,
      reason:'镜头「'+scene.title+'」的实际条形、零线、单位或数值不匹配。'});
    let movement;
    if(scene.chart?.transitionFrames){
      const previous=film.scenePlan.scenes[film.scenePlan.scenes.indexOf(scene)-1];
      const at=(frame,id)=>evaluate(`(async()=>{await window.pixeloopCapture(${frame/film.fps});
        return (${barGeometry.toString()})(${JSON.stringify(id)});})()`);
      const last=await at(scene.startFrame-1,previous.id);
      const entry=await at(scene.startFrame,scene.id);
      const mid=Math.floor(scene.chart.transitionFrames/2);
      const halfway=await at(scene.startFrame+mid,scene.id);
      const t=mid/scene.chart.transitionFrames,p=t*t*(3-2*t);
      movement=entry.map((row,i)=>{
        const prior=last.find(other=>other.id===row.id),target=actual[i],half=halfway[i];
        const initial=previous.values.find(item=>item.id===row.id)?.value;
        const intermediate=(1-p)*initial+p*scene.values[i].value;
        const distance=intermediate/scale/span*half.width;
        const matched=Boolean(prior)&&row.shown===prior.shown&&Math.abs(row.y-prior.y)<=1.5&&
          Math.abs(row.start-prior.start)<=1.5&&Math.abs(row.end-prior.end)<=1.5&&
          Math.abs(half.y-((1-p)*prior.y+p*target.y))<=1.5&&
          Math.abs(half.start-(half.zero+Math.min(0,distance)))<=1.5&&
          Math.abs(half.end-(half.zero+Math.max(0,distance)))<=1.5;
        return {id:row.id,matched,...(!matched&&{previous:prior,entry:row,middle:half,target,
          expectedMiddle:{value:intermediate,barWidth:distance,y:prior&&(1-p)*prior.y+p*target.y}})};
      });
      if(movement.some(row=>!row.matched))report({kind:'chart',at:scene.startFrame/film.fps,
        reason:'镜头「'+scene.title+'」的换位没有从上一镜同一数据对象的实际位置与数值开始。'});
    }
    charts.push({sceneId:scene.id,frame,domain:[low,high],unit:scene.chart?.unit??'',rows,...(movement&&{movement})});
  }
  return charts;
}

function blendLayers(ids) {
  return ids.map(id=>{
    const article=document.querySelector('[data-pixeloop-scene="'+id+'"]');
    const style=getComputedStyle(article),video=article.querySelector('video');
    const shown=style.visibility==='visible'&&style.display!=='none';
    const media=video?{visible:!video.hidden && video.getBoundingClientRect().width>0 &&
      getComputedStyle(video).visibility==='visible' && video.readyState>=2 && video.videoWidth>0,
      sourceTime:video.currentTime,...(video.dataset.tailMode&&{tail:video.dataset.tailMode})}:null;
    return {shown,alpha:shown?Number(style.opacity):0,media};
  });
}

export async function verifyMediaBlend(film, previous, scene, evaluate, report) {
  if(![previous.layout,scene.layout].some(layout=>['presenter','showcase'].includes(layout)))return null;
  const start=scene.startFrame,end=start+scene.fade;
  const frames=[...new Set([start-1,start,start+Math.floor(scene.fade/2),end])];
  const samples=[];
  for(const frame of frames){
    const at=frame/film.fps;
    const [a,b]=await evaluate(`(async()=>{await window.pixeloopCapture(${at});
      return (${blendLayers.toString()})(${JSON.stringify([previous.id,scene.id])});})()`);
    const expected=Math.max(0,Math.min(1,(frame-start)/scene.fade));
    const matched=Math.abs(b.alpha-expected)<.005 &&
      (expected>=1||a.alpha>=.995 && (!a.media||a.media.visible)) &&
      (expected<=0||!b.media||b.media.visible);
    if(!matched)report({kind:'continuity',at,reason:'镜头「'+scene.title+'」的叠化素材或透明度在第 '+frame+' 帧与时间线不符。'});
    samples.push({frame,outgoing:a,incoming:b,matched});
  }
  return {type:'blend',sceneId:scene.id,at:start/film.fps,frames,samples};
}
