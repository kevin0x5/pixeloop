import { stat, readFile } from 'node:fs/promises';
import { Invalid } from './domain.mjs';
import { projectPath, workspaceAsset } from './composition-files.mjs';
import { kitClientScript } from './composition-kit.mjs';

// Only the viewer and normalized scene data travel with this file. Never run authored project scripts.
async function inspectModel({kind,shape,material,asset,accent,surface}){
  const canvas=document.querySelector('canvas');
  const notice=document.querySelector('output');
  const kit=window.pixeloopKit.threeD;
  const primitive=kind==='stage3d';
  const stage=primitive?kit.shaderStage(canvas,kit.sculptureShader,{scale:1}):
    kit.glbStage(canvas,{scale:Math.min(2,devicePixelRatio||1),builtin:!asset});
  if(!stage)throw new Error('当前环境不支持 WebGL 2，试试在支持硬件加速的浏览器中打开。');
  if(asset)await stage.loadBuffer(Uint8Array.from(atob(asset),c=>c.charCodeAt(0)).buffer);
  let yaw=0,pitch=0,zoom=1,drag,request;
  const draw=()=>{
    request=0;
    if(primitive){
      stage.render(0,{uShape:shape,uMaterial:material,uInspect:[yaw,pitch,zoom],
        uAccent:kit.hexToVec3(accent),uSurface:kit.hexToVec3(surface)});
    }else{
      stage.render({yaw:yaw+.55,pitch:pitch+.3,zoom,offsetX:0,accent,surface});
    }
    notice.hidden=true;
    canvas.dataset.ready='true';
  };
  function update(dx=0,dy=0,factor=1){
    yaw+=dx;
    pitch=Math.max(-1.2,Math.min(1.2,pitch+dy));
    zoom=Math.max(.6,Math.min(1.6,zoom*factor));
    if(!request)request=requestAnimationFrame(draw);
  }
  function reset(){yaw=pitch=0;zoom=1;update();}
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    canvas.setPointerCapture(e.pointerId);
    drag=e;
  };
  canvas.onpointermove=e=>{
    if(drag?.pointerId!==e.pointerId)return;
    update((e.clientX-drag.clientX)*.009,(e.clientY-drag.clientY)*.009);
    drag=e;
  };
  canvas.onlostpointercapture=()=>{drag=null;};
  canvas.onwheel=e=>{e.preventDefault();update(0,0,Math.exp(-e.deltaY*.001));};
  canvas.ondblclick=reset;
  if(window.parent!==window)window.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing&&!e.repeat){
      e.preventDefault();
      window.parent.postMessage('pixeloop:model:close','*');
    }
  });
  canvas.onkeydown=e=>{
    const delta={ArrowLeft:[-.2],ArrowRight:[.2],ArrowUp:[0,-.15],ArrowDown:[0,.15],'+':[0,0,1.1],'-':[0,0,.9]}[e.key];
    if(delta){e.preventDefault();update(...delta);}
    if(e.key==='Home')reset();
  };
  document.querySelector('button').onclick=reset;
  new ResizeObserver(()=>update()).observe(canvas);
  draw();
}

export async function makeModelViewer(root,film,at){
  const scenes=film.scenePlan?.scenes??[];
  if(at!==undefined&&(!Number.isFinite(at)||at<0||at>=film.duration))throw new Invalid('请先定位到影片内的 3D 镜头。');
  const frame=Math.floor(at*film.fps+1e-8);
  const eligible=s=>s.layout==='stage3d'||s.layout==='model3d';
  const scene=at===undefined?scenes.find(eligible):scenes.find(s=>frame>=s.startFrame&&frame<s.endFrame);
  if(!scene||!eligible(scene))throw new Invalid('当前镜头没有可独立查看的 3D 模型。');
  let asset;
  if(scene.layout==='model3d'&&scene.asset){
    if(!/^assets\/.+\.glb$/i.test(scene.asset))throw new Invalid('仅支持工程内的 GLB 模型。');
    const file=await workspaceAsset(root,projectPath(scene.asset));
    const info=await stat(file);
    if(!info.isFile()||info.size>32*1024*1024)throw new Invalid('离线查看页只支持 32 MB 以内的模型，可直接下载原模型。');
    const bytes=await readFile(file);
    if(bytes.toString('ascii',0,4)!=='glTF')throw new Invalid('无法识别 GLB 文件。');
    asset=bytes.toString('base64');
  }
  const brand=film.scenePlan.brand;
  const config={kind:scene.layout,shape:['knot','orb','prism'].indexOf(scene.stage3d?.shape),
    material:['metal','glass','ceramic','chrome'].indexOf(scene.stage3d?.material),
    asset,accent:brand.accent,surface:brand.palette?.surface??'#10121a'};
  const script=kitClientScript(960,540)+'\n;('+inspectModel.toString()+')('+JSON.stringify(config).replaceAll('<','\\u003c')+
    ').catch(error=>{document.querySelector("output").textContent=error.message;});';
  return {type:'text/html; charset=utf-8',content:`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:">
<title>Pixeloop · 3D 模型</title><style>
body{margin:0;background:#10121a;color:#fff;font:14px system-ui,sans-serif;overflow:hidden}
canvas{display:block;width:100vw;height:100vh;touch-action:none;cursor:grab;outline-offset:-4px}
canvas:active{cursor:grabbing}footer,output{position:fixed;inset:auto auto 14px 50%;transform:translateX(-50%);padding:6px 6px 6px 14px;background:#15161bd9;border-radius:24px;max-width:90%;white-space:nowrap}
button{border:none;background:#ffffff20;border-radius:18px;color:inherit;font:inherit;padding:6px 12px;margin-left:12px;cursor:pointer}
output{bottom:48%;white-space:normal;padding:12px 18px}
</style></head><body><canvas tabindex="0" aria-label="模型视角，可用方向键旋转，加减键缩放"></canvas>
<output>正在载入模型…</output><footer>拖动旋转 · 滚轮缩放<button>复位</button></footer>
<script>${script.replace(/<\/script/gi,'<\\/script')}</script></body></html>`};
}

