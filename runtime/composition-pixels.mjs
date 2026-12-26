import { createHash } from 'node:crypto';

// One decode per target frame. Compute evidence on the captured PNG, away from project scripts.
async function regionImages(data, regions) {
  const bytes=Uint8Array.from(atob(data), c=>c.charCodeAt(0));
  const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
  try {
    const w=bitmap.width,h=bitmap.height;
    const bounds=regions.map(({x,y,width,height})=>{
      const left=Math.floor(x*w),top=Math.floor(y*h);
      return [left,top,Math.min(w,Math.ceil((x+width)*w-1e-9))-left,Math.min(h,Math.ceil((y+height)*h-1e-9))-top];
    });
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    const images=bounds.map(([x,y,width,height])=>{
      canvas.width=width;
      canvas.height=height;
      ctx.drawImage(bitmap,x,y,width,height,0,0,width,height);
      return canvas.toDataURL();
    });
    if(regions.some(r=>r.lockOutsideAt)){
      canvas.width=w;
      canvas.height=h;
      ctx.drawImage(bitmap,0,0);
      for(const box of bounds)ctx.clearRect(...box);
      images.push(canvas.toDataURL());
    }
    return images;
  } finally {bitmap.close();}
}

export async function regionEvidence(call,data,targets){
  const regions=targets.map(t=>({...t.region,lockOutsideAt:t.lockOutsideAt}));
  const {frameTree}=await call('Page.getFrameTree');
  const {executionContextId}=await call('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'pixeloop-pixel-check'});
  const response=await call('Runtime.evaluate',{contextId:executionContextId,awaitPromise:true,returnByValue:true,
    expression:'('+regionImages.toString()+')('+JSON.stringify(data)+','+JSON.stringify(regions)+')'});
  const images=response.result?.value;
  if(response.exceptionDetails||!Array.isArray(images)||images.length!==targets.length+Number(regions.some(r=>r.lockOutsideAt))||
     images.some(img=>!img.startsWith('data:image/png;base64,')))throw new Error('无法核对选区，请重新采集原始画面。');
  const hashes=images.map(img=>createHash('sha256').update(img).digest('hex'));
  return {inside:hashes.slice(0,targets.length),outside:hashes[targets.length]};
}

// Used only on disputed repair frames. Compare the full decoded RGBA
// buffer, never a visual similarity threshold that could miss one character.
async function decodedDigest(encoded){
  const png=typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(encoded):
    Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const bitmap=await createImageBitmap(new Blob([png],{type:'image/png'}));
  try{
    const {width,height}=bitmap;
    const ctx=new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);
    const bytes=ctx.getImageData(0,0,width,height).data;
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return [width,height,Array.from(new Uint8Array(hash))];
  }finally{bitmap.close();}
}

export async function decodedFrameDigest(call,png,film){
  const {frameTree}=await call('Page.getFrameTree');
  const {executionContextId}=await call('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'pixeloop-repair-pixels'});
  const result=await call('Runtime.evaluate',{contextId:executionContextId,awaitPromise:true,returnByValue:true,
    expression:'('+decodedDigest.toString()+')('+JSON.stringify(png.toString('base64'))+')'});
  const [width,height,digest]=result.result?.value??[];
  if(result.exceptionDetails||width!==film.width||height!==film.height||digest?.length!==32)
    throw new Error('画面复核未完成，请重试当前版本。');
  return Buffer.from(digest).toString('hex');
}

// Decode captured output in an isolated Chromium world. Authored scripts cannot override these pixel operations.
// A small change on an existing contour may be raster rounding. A new
// contour, a flat patch, or a coherent displaced edge is not such evidence.
export function contourNoise(a,b,width,height){
  const points=[];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4;
    if(a[i+3]!==b[i+3])return false;
    for(let c=0;c<3;c++){
      const d=Math.abs(a[i+c]-b[i+c]);
      if(d<=8)continue;
      if(d>40||!x||!y||x===width-1||y===height-1)return false;
      for(const frame of [a,b]){
        let min=255,max=0;
        for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
          const value=frame[i+c+(j*width+k)*4];
          min=Math.min(min,value);max=Math.max(max,value);
        }
        if(max-min<Math.max(40,d*3))return false;
      }
    }
    if(Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>8){
      if(points.length>=Math.max(4,width*height*.00002))return false;
      points.push([x,y]);
    }
  }
  return points.every(([x,y])=>points.filter(([a,b])=>Math.abs(a-x)<8&&Math.abs(b-y)<8).length<=8);
}

async function compareImages(left, right, inspectContours, region) {
  async function decode(encoded) {
    const bytes = typeof Uint8Array.fromBase64==='function'?Uint8Array.fromBase64(encoded):
      Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
    try {
      const sx=bitmap.width/innerWidth,sy=bitmap.height/innerHeight;
      const x=region?Math.floor(region.x*sx):0,y=region?Math.floor(region.y*sy):0;
      const w=region?Math.ceil((region.x+region.width)*sx)-x:bitmap.width;
      const h=region?Math.ceil((region.y+region.height)*sy)-y:bitmap.height;
      const canvas = new OffscreenCanvas(w,h);
      const context = canvas.getContext('2d', {willReadFrequently:true});
      context.drawImage(bitmap,x,y,w,h,0,0,w,h);
      return context.getImageData(0,0,w,h);
    }finally{bitmap.close();}
  }
  const [a, b] = await Promise.all([decode(left), decode(right)]);
  if (a.width !== b.width || a.height !== b.height) throw new Error('取证的画幅不同。');
  const stats = {pixels:a.width*a.height, changed:0, peak:0, above2:0, above8:0, above24:0, contrast14:0, contrast3:0};
  const linear = Array.from({length:256}, (_, i) => {
    const value = i / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  const luminance = (data,i) => .05 + .2126*linear[data[i]] + .7152*linear[data[i+1]] + .0722*linear[data[i+2]];
  for (let i=0; i<a.data.length; i+=4) {
    const delta = Math.max(Math.abs(a.data[i]-b.data[i]), Math.abs(a.data[i+1]-b.data[i+1]), Math.abs(a.data[i+2]-b.data[i+2]));
    if (!delta) continue;
    stats.changed++;
    stats.peak = Math.max(stats.peak, delta);
    if (delta>2) stats.above2++;
    if (delta>8) stats.above8++;
    if (delta>24) stats.above24++;
    const l = luminance(a.data,i), r = luminance(b.data,i);
    const ratio = Math.max(l,r) / Math.min(l,r);
    if (ratio>=1.4) stats.contrast14++;
    if (ratio>=3) stats.contrast3++;
  }
  if(inspectContours)stats.contours=inspectContours(a.data,b.data,a.width,a.height);
  return stats;
}

// Used inside the composition page by both the desktop preview and the encoder.
export function installFixedStep(fps,frameCount) {
  const draw=window.pixeloopDrawFrame;
  let last=-1;
  let queue=Promise.resolve();
  async function seek(time) {
    const frame=Math.max(0,Math.min(frameCount-1,Math.floor(time*fps+1e-8)));
    if(last<0||frame<last) {
      if(typeof window.pixeloopReset!=='function')throw new Error('固定步进画面需要提供 pixeloopReset() 来恢复场景初态。');
      last=-1;
      await window.pixeloopReset();
    }
    try {
      while(last<frame){await draw((last+1)/fps);last++;}
    } catch(error) {last=-1;throw error;}
  }
  window.pixeloopDrawFrame=time=>{
    const pending=queue.then(()=>seek(time));
    queue=pending.catch(()=>{});
    return pending;
  };
}

export async function comparePngSamples(call, before, after, native=false, region) {
  if(!region&&before===after&&before.startsWith('iVBORw0KGgo')){
    const header=Buffer.from(before.slice(0,32),'base64');
    if(header.length===24&&header.toString('ascii',12,16)==='IHDR'){
      const pixels=header.readUInt32BE(16)*header.readUInt32BE(20);
      return {pixels,changed:0,peak:0,above2:0,above8:0,above24:0,contrast14:0,contrast3:0};
    }
  }
  const {frameTree} = await call('Page.getFrameTree');
  const {executionContextId} = await call('Page.createIsolatedWorld', {frameId:frameTree.frame.id,worldName:'pixeloop-pixel-check'});
  const args=[JSON.stringify(before),JSON.stringify(after)];
  if(native||region)args.push(native?'('+contourNoise.toString()+')':'null');
  if(region)args.push(JSON.stringify(region));
  const response = await call('Runtime.evaluate', {
    contextId:executionContextId, awaitPromise:true, returnByValue:true,
    expression:'('+compareImages.toString()+')('+args.join(',')+')',
  });
  if (response.exceptionDetails || !response.result.value) throw new Error('未能解码实际画面进行像素复验。');
  return response.result.value;
}

export async function checkFrameSeek({call,evaluate,reset},film,at) {
  const frame = Math.round(at * film.fps);
  const start = Math.max(0,frame-6);
  const clip = {x:0,y:0,width:film.width,height:film.height,scale:Math.min(1,640/film.width,640/film.height)};
  async function capture(from,native=false) {
    await reset();
    for(let i=from;i<=frame;i++)await evaluate('window.pixeloopCapture('+i/film.fps+')');
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>resolve()))');
    return (await call('Page.captureScreenshot',{format:'png',fromSurface:true,clip:native?{...clip,scale:1}:clip})).data;
  }
  async function pair() {
    const direct=await capture(frame),continuous=await capture(start);
    return {direct,continuous,stats:await comparePngSamples(call,direct,continuous)};
  }
  const close=stats=>stats.above8<3&&stats.above2<Math.max(12,Math.ceil(stats.pixels*.0005));
  const first=await pair();
  const base={at:frame/film.fps,from:start/film.fps,scale:clip.scale,...first.stats};
  if(close(first.stats))return {...base,consistent:true};
  const second=await pair(),third=await pair();
  const repetitions=[first.stats,second.stats,third.stats];
  const directNoise=await comparePngSamples(call,first.direct,second.direct);
  const continuousNoise=await comparePngSamples(call,first.continuous,second.continuous);
  // Keep one-off, small raster fluctuations observable without classifying them as a repeatable pose error.
  const minor=repetitions.every(s=>s.above24<=Math.max(4,s.pixels*.001)&&s.above8<=Math.max(8,s.pixels*.005));
  const repeatedMatch=close(second.stats)&&close(third.stats);
  // Resolve a narrow low-contrast disagreement at source resolution. Keep
  // both original paths and the smaller probes. Do not retry until success.
  const sparse=s=>s.peak<=40&&s.contrast14===0&&s.above8<=Math.max(4,s.pixels*.00002)&&s.above2<=s.pixels*.00015;
  if(clip.scale<1&&film.width*film.height<=4096*2160&&!(close(second.stats)&&close(third.stats))&&
    [...repetitions,directNoise,continuousNoise].every(sparse)){
    const a=await capture(frame,true),b=await capture(start,true);
    const native=await comparePngSamples(call,a,b,true);
    if(native.pixels>=film.width*film.height&&sparse(native)&&(native.changed===0||native.contours===true)){
      return {...base,consistent:true,classification:'edge_raster',native,repetitions,directNoise,continuousNoise};
    }
  }
  const consistent=minor&&repeatedMatch;
  const classification=consistent?'intermittent_capture':
    repeatedMatch||!close(directNoise)||!close(continuousNoise)?'unstable_capture':'frame-seek';
  return {...base,consistent,classification,repetitions,directNoise,continuousNoise};
}

export async function verifyFrameSeeking(page,film,times,report) {
  if ((film.scenePlan&&!film.scenePlan.scenes.some(s=>s.continuous)) || film.duration*film.fps<2) return [];
  const last = Math.round(film.duration*film.fps)-1;
  const candidates = times.map(t=>Math.min(last,Math.round(t*film.fps))).filter(frame=>frame>0);
  const selected = [...new Set(candidates)].sort((a,b)=>a-b);
  if(!selected.length)return [];
  // Keep each probe inside the requested window.
  const frames = [...new Set([selected[Math.floor((selected.length-1)*.4)],selected[Math.floor((selected.length-1)*.8)]])];
  const checks = [];
  for (const frame of frames) {
    const check = await checkFrameSeek(page,film,frame/film.fps);
    checks.push(check);
    if (!check.consistent) {
      const unstable=check.classification==='unstable_capture';
      report({at:check.at,from:check.from,to:Math.min(film.duration,(frame+1)/film.fps),kind:unstable?'unstable-capture':'frame-seek',
        reason:check.at.toFixed(2)+(unstable?' 秒在相同路径重复取帧时出现可见波动，请核对图像加载、字体和动画时钟。':
          ' 秒的局部预览与连续渲染位置或外观不同。请用传入的帧时刻计算画面，或从固定状态重放模拟。')});
      break;
    }
  }
  await page.reset();
  return checks;
}
