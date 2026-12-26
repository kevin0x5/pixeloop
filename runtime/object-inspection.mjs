// Measures the geometry the browser actually paints for declared motions.
async function inspectObjectMotion(scene, fps) {
  const tasks = [], needed = new Set();
  function add(kind, id, frames, range, owner, timing, path) {
    const times = [...new Set(frames)].sort((a,b)=>a-b);
    tasks.push({kind,id,times,range,owner,timing,path});
    times.forEach(frame=>needed.add(frame));
  }
  function contactFrames(range,keys) {
    return [range.from, Math.floor((range.from+range.through)/2), range.through,
      ...keys.filter(k=>range.from<k.frame && k.frame<range.through).map(k=>k.frame)];
  }
  for (const object of scene.objects) {
    let start = 0, previous=object;
    for (const key of object.keyframes) {
      if (key.timing && key.frame-start>=2 && start>=object.cueFrame &&
          (!scene.link.carry.includes(object.id) || start>=scene.link.frames) &&
          !object.holds?.some(h=>h.from<=key.frame && start<=(object.keyframes.find(k=>k.frame>h.through)?.frame??scene.frames))) {
        const times=[0,.25,.5,.75,1].map(p=>start+Math.round((key.frame-start)*p));
        add('timing',object.id,times,{from:start,through:key.frame},null,key.timing,[previous,key]);
      }
      start = key.frame;
      previous = key;
    }
    for(const range of object.joint?.supports??[])
      add('support',object.id,contactFrames(range,object.keyframes),range);
    for(const range of object.holds??[]){
      const owner=scene.objects.find(o=>o.id===range.joint);
      add('hold',object.id,contactFrames(range,[...owner.keyframes,...owner.joint.tip.keyframes]),range,range.joint);
    }
  }
  const samples = new Map();
  for(const frame of [...needed].sort((a,b)=>a-b)){
    await window.pixeloopDrawFrame((scene.startFrame+frame)/fps);
    const objects = new Map();
    for (const node of document.querySelectorAll('[data-object-id]:not([hidden])')) {
      const bounds=node.getBoundingClientRect();
      if(!bounds.width || !bounds.height) continue;
      const value = {center:{x:bounds.left+bounds.width/2,y:bounds.top+bounds.height/2}};
      const tip=node.querySelector('[data-joint-tip]');
      if(tip){
        const matrix=tip.getScreenCTM(), root=node.querySelector('polyline').points.getItem(0);
        const project=(x,y)=>new DOMPoint(x,y).matrixTransform(matrix);
        value.center=project(root.x,root.y);
        value.tip=project(tip.cx.baseVal.value,tip.cy.baseVal.value);
        value.goal=project(Number(tip.dataset.goalX),Number(tip.dataset.goalY));
      }
      objects.set(node.dataset.objectId,value);
    }
    samples.set(frame,objects);
  }
  const checks=[],issues=[];
  const dist=(a,b)=>a&&b?Math.hypot(a.x-b.x,a.y-b.y):Infinity;
  const stage=document.querySelector('.px-object-stage')?.getBoundingClientRect();
  for(const {kind,id,times,range,owner,timing,path} of tasks){
    const initial=samples.get(range.from).get(id);
    let worst=0, failedAt=range.from;
    for (const frame of times) {
      const sample=samples.get(frame), actual=sample.get(id);
      let error;
      if(kind==='support') error=Math.max(dist(actual?.tip,initial?.tip),dist(actual?.tip,actual?.goal));
      else if(kind==='hold') error=dist(actual?.center,sample.get(owner)?.tip);
      else {
        let t=(frame-range.from)/(range.through-range.from);
        if(timing==='stop') t=2*t-t*t;
        if(timing==='impact') t*=t;
        if(timing==='hold') t=frame===range.through?1:0;
        if(timing==='smooth') t=t*t*(3-2*t);
        const [first,last]=path;
        const expected=stage?{x:stage.left+(first.x+(last.x-first.x)*t)*stage.width,
          y:stage.top+(first.y+(last.y-first.y)*t)*stage.height}:null;
        error=dist(actual?.center,expected);
      }
      if(error>worst){worst=error;failedAt=frame;}
    }
    checks.push({kind,object:id,from:scene.startFrame+range.from,through:scene.startFrame+range.through,
      samples:times.length,maxErrorPixels:Number.isFinite(worst)?Math.round(worst*100)/100:null});
    if(worst>1.5){
      const reason=kind==='support'?'支撑末端偏离落点':kind==='hold'?'抓持物与关节末端分离':'画面位移与声明的速度曲线不一致';
      issues.push({kind:'objectMotion',at:(scene.startFrame+failedAt)/fps,reason:`「${id}」${reason}（镜内第 ${failedAt} 帧）。`});
    }
  }
  return {checks,issues};
}

export async function verifyObjectMotion(film,evaluate,report){
  const checks=[];
  for(const scene of film.scenePlan?.scenes??[]){
    if(!scene.objects.some(o=>o.holds?.length||o.joint?.supports.length||o.keyframes.some(k=>k.timing)))continue;
    const result=await evaluate(`(${inspectObjectMotion.toString()})(${JSON.stringify(scene)},${film.fps})`);
    checks.push(...result.checks);
    for(const issue of result.issues)report(issue);
  }
  return checks;
}
