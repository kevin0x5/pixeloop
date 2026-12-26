import { actionCheckpoints, travelAxis } from './composition-production.mjs';
import { hash,Invalid } from './domain.mjs';

export function actionProbes(plan,film,range){
  const probes=[];
  for(const {shotId,track,beforeAt,actionAt,contactAt,resultAt,exitAt} of actionCheckpoints(plan,film)){
    if(!track||range&&(beforeAt<range.from||resultAt>=range.to))continue;
    if(track.exitEdge&&(!range||exitAt<range.to))probes.push({at:exitAt,check:'exit',subject:track.id,shotId});
    const event=Math.round(actionAt*film.fps);
    const contact=track.partner?Math.round(contactAt*film.fps):null;
    const stages=[beforeAt,actionAt,resultAt].map(t=>Math.round(t*film.fps));
    const frames=new Set([...stages,Math.round((stages[0]+event)/2),Math.round((event+stages[2])/2),event-1,event+1]);
    if(contact!==null)frames.add(contact);
    for(const frame of [...frames].sort((a,b)=>a-b)){
      const values={at:frame/film.fps,check:'action',shotId,stage:stages.indexOf(frame)};
      probes.push({...values,subject:track.id});
      // Only the primary subject occupies the three ordered motion slots.
      if(frame===contact)probes.push({...values,stage:-1,subject:track.partner,partner:true});
    }
  }
  return probes;
}

// Called inside the rendering context. World coordinates are the author's
// telemetry. Pixel samples below are taken separately from the compositor.
export function readPositions(ids,time){
  if(typeof window.pixeloopWorldAt!=='function')return {};
  const state=window.pixeloopWorldAt(time);
  const points=[];
  for(const id of ids){
    if(!state||!Object.hasOwn(state,id))continue;
    const p=state[id],point=[p?.x,p?.y,p?.z??0];
    if(point.every(Number.isFinite)){
      const radius=p.radius;
      const shape=p.shape==='circle'&&Number.isFinite(radius)&&radius>0?[radius]:
        p.shape==='box'&&[p.width,p.height,p.angle].every(Number.isFinite)&&p.width>0&&p.height>0?
          [p.width/2,p.height/2,p.angle]:null;
      points.push([id,{world:point,...(Number.isFinite(radius)&&radius>0&&{worldRadius:radius}),
        ...(shape&&{worldShape:shape})}]);
    }
  }
  return Object.fromEntries(points);
}

// Compare local texture on each side of the action beat. The outline of
// a stream can stay still while many small features travel through it.
export function textureFlow(images,w,h){
  const moves=[];
  for(let f=0;f<2;f++){
    const a=images[f],b=images[f+1];
    const votes={up:0,down:0,left:0,right:0};
    for(let y=6;y<h-6;y+=6)for(let x=6;x<w-6;x+=6){
      const p=y*w+x;
      const cost=(q,limit=Infinity)=>{
        let total=0;
        for(let j=-3;j<=3;j++){
          const start=p+j*w,end=start+3;
          for(let k=start-3;k<=end;k++)total+=Math.abs(a[k]-b[k+q]);
          if(total>=limit)break;
        }
        return total;
      };
      const still=cost(0);
      if(still<49*5)continue;
      let best=Math.min(still*.65,49*14),dx=0,dy=0;
      const mx=Math.min(x-3,w-x-4,9),my=Math.min(y-3,h-y-4,18);
      for(let j=-my;j<=my;j++)for(let i=-mx;i<=mx;i++){
        const score=cost(j*w+i,best);
        if(score<best){best=score;dx=i;dy=j;}
      }
      if(Math.abs(dy)>Math.abs(dx))votes[dy<0?'up':'down']++;
      if(Math.abs(dx)>Math.abs(dy))votes[dx<0?'left':'right']++;
    }
    moves.push(votes);
  }
  return moves;
}

function streamDirection(shot,track,body,points,pixels){
  if(track.partner||track.exitEdge||track.reversal||track.travel||body.some(p=>p.world)||
    !['rise','fall'].includes(track.motion)||pixels.flow?.length!==2||
    !/粒子|颗粒|水汽|蒸汽|烟雾|烟气|气泡|雨滴|雨丝|雪花|火星|particles?|plume|vapou?r|steam|smoke|bubbles|raindrops|snowflakes|sparks/i.test(shot.action)||
    /单颗|一颗|一粒|单个|一滴|一片雪花|同一(?:个|颗|粒|滴)|single |one (?:drop|particle|bubble)/i.test(shot.action))return;
  // Do not override a clear translation of the whole subject, or a
  // stationary/teleporting field. Both adjacent pairs must agree.
  if(points.some(p=>distance(p,points[0])>.025)||!pixels.differences.every(n=>n>=.004))return;
  const dir=track.motion==='rise'?'up':'down';
  if(pixels.flow.every(row=>row[dir]>=10&&row[dir]>=.6*(row.up+row.down+row.left+row.right)))return dir;
}

async function pixelSignals(photos,boxes,textureFlow){
  const ctx=new OffscreenCanvas(32,32).getContext('2d',{willReadFrequently:true});
  const frames=[];
  for(const encoded of photos){
    const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    const frame=await createImageBitmap(new Blob([data],{type:'image/jpeg'}));
    frames.push(frame);
  }
  try{
    const crops=boxes.map(([left,top,w,h])=>frames.map(image=>{
      const x=Math.max(0,left-.14*w),y=Math.max(0,top-.14*h);
      const width=Math.min(1,left+1.14*w)-x,height=Math.min(1,top+1.14*h)-y;
      ctx.drawImage(image,x*image.width,y*image.height,width*image.width,height*image.height,0,0,32,32);
      return ctx.getImageData(0,0,32,32).data;
    }));
    function delta(i,j,regions){
      let fraction=0;
      for(const region of regions){
        const a=crops[region][i],b=crops[region][j];
        let diff=0;
        for(let k=0;k<a.length;k+=4){
          if(Math.max(Math.abs(a[k]-b[k]),Math.abs(a[k+1]-b[k+1]),Math.abs(a[k+2]-b[k+2]))>12)diff++;
        }
        fraction=Math.max(fraction,diff/1024);
      }
      return fraction;
    }
    const differences=[delta(0,1,[0,1]),delta(1,2,[1,2])];
    // Test actual pixels on both sides of the reported trigger. Metadata
    // can describe a smooth arc while the renderer only draws three poses.
    const neighbours=frames.length===5?{
      approach:delta(0,3,[0,1]),departure:delta(4,2,[1,2]),
      inStep:delta(3,1,[0,1]),outStep:delta(1,4,[1,2]),
    }:null;
    // Coarse spatial gradient directions ignore uniform brightness shifts.
    const edges=frames.slice(0,3).map(image=>{
      ctx.drawImage(image,0,0,32,32);
      const data=ctx.getImageData(0,0,32,32).data;
      const energy=k=>.299*data[k]+.587*data[k+1]+.114*data[k+2];
      let key='';
      for(let y=0;y<31;y++)for(let x=0;x<31;x++){
        const i=4*(y*32+x),base=energy(i);
        const dx=Math.abs(energy(i+4)-base),dy=Math.abs(energy(i+128)-base);
        key+=Math.max(dx,dy)<10?'0':dx>dy?'1':'2';
      }
      return key;
    });
    // Each view is recentered on its own subject before comparing shape.
    // Ignore the outside margin where camera travel changes the background.
    const details=crops.map((series,i)=>{
      const data=series[i],luma=[];
      for(let y=5;y<27;y++)for(let x=5;x<27;x++){
        const k=(y*32+x)*4;
        luma.push(Math.round(.299*data[k]+.587*data[k+1]+.114*data[k+2]));
      }
      return btoa(String.fromCharCode(...luma));
    });
    let flow;
    if(neighbours&&boxes.every(([x,y,w,h])=>w>=.08&&h>=.08&&
      Math.hypot(x+w/2-boxes[0][0]-boxes[0][2]/2,y+h/2-boxes[0][1]-boxes[0][3]/2)<=.025)){
      const [x,y,width,height]=boxes[1];
      const w=Math.min(240,Math.round(width*frames[1].width)),h=Math.min(180,Math.round(height*frames[1].height));
      if(w>=32&&h>=32){
        const crop=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
        const images=[3,1,4].map(i=>{
          const frame=frames[i];
          crop.clearRect(0,0,w,h);
          crop.drawImage(frame,x*frame.width,y*frame.height,width*frame.width,height*frame.height,0,0,w,h);
          const rgba=crop.getImageData(0,0,w,h).data;
          const gray=new Uint8Array(w*h);
          for(let n=0;n<gray.length;n++)gray[n]=(77*rgba[n*4]+150*rgba[n*4+1]+29*rgba[n*4+2])>>8;
          return gray;
        });
        flow=textureFlow(images,w,h);
      }
    }
    return {differences,edges,details,...(neighbours&&{neighbours}),...(flow&&{flow})};
  }finally{frames.forEach(frame=>frame.close());}
}

// A tracked rectangle can keep moving under an opaque layer. Inspect
// the actual compositor pixels along the path, including between keys.
// A dip is a pointer to an existing image, never a reason to fail a shot.
async function localContrast(rows){
  const ctx=new OffscreenCanvas(24,24).getContext('2d',{willReadFrequently:true});
  const values=[];
  for(const [encoded,[x,y,w,h]] of rows){
    const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
    const frame=await createImageBitmap(new Blob([data],{type:'image/jpeg'}));
    try{
      const left=Math.max(0,x-w*.12),top=Math.max(0,y-h*.12);
      const u=Math.min(1,x+1.12*w)-left,v=Math.min(1,y+1.12*h)-top;
      ctx.drawImage(frame,left*frame.width,top*frame.height,u*frame.width,v*frame.height,0,0,24,24);
      const p=ctx.getImageData(0,0,24,24).data;
      let sum=0;
      for(let k=0;k<p.length-100;k+=4)for(const d of [4,96]){
        if(d===4&&k%96===92)continue;
        sum+=Math.max(Math.abs(p[k]-p[k+d]),Math.abs(p[k+1]-p[k+1+d]),Math.abs(p[k+2]-p[k+2+d]));
      }
      values.push(sum/1058);
    }finally{frame.close();}
  }
  return values;
}

export function contrastDip(times,values){
  let best;
  for(let i=1;i<values.length-1;i++){
    const a=values[i-1],b=values[i],c=values[i+1];
    if(Math.min(a,c)>3&&b<.2*Math.min(a,c)&&b<1.5&&(!best||b<best.value))
      best={at:times[i],times:times.slice(i-1,i+2),value:b};
  }
  return best;
}

export async function measureActionPixels(call,photos,subjects,fps){
  if(!photos.size)return [];
  const groups=Object.groupBy(subjects.filter(p=>p.check==='action'&&p.stage>=0&&!p.partner),p=>p.shotId);
  const {frameTree}=await call('Page.getFrameTree');
  const {executionContextId}=await call('Page.createIsolatedWorld',{frameId:frameTree.frame.id,worldName:'pixeloop-motion'});
  const signals=[];
  for(const [shotId,rows] of Object.entries(groups)){
    const phases=rows.sort((a,b)=>a.stage-b.stage);
    if(phases.length!==3||phases.some(p=>!p.boxes?.length||!photos.has(p.at)))continue;
    const encoded=phases.map(p=>photos.get(p.at));
    const pivot=Math.round(phases[1].at*fps);
    const neighbours=[(pivot-1)/fps,(pivot+1)/fps];
    if(neighbours.every(t=>photos.has(t)))encoded.push(...neighbours.map(t=>photos.get(t)));
    const args=[encoded,phases.map(p=>p.boxes[0])];
    const response=await call('Runtime.evaluate',{contextId:executionContextId,awaitPromise:true,returnByValue:true,
      expression:'('+pixelSignals.toString()+')(...'+JSON.stringify(args)+','+textureFlow.toString()+')'});
    const value=response.result?.value;
    if(response.exceptionDetails||!value?.edges||!value?.differences)throw new Invalid('未能解码动作帧，请重新取证。');
    const path=subjects.filter(p=>p.shotId===shotId&&p.check==='action'&&!p.partner&&
      photos.has(p.at)&&p.boxes?.length===1&&Math.min(...p.boxes[0].slice(2))>.003).sort((a,b)=>a.at-b.at);
    if(path.length>3){
      const rowData=path.map(p=>[photos.get(p.at),p.boxes[0]]);
      const result=await call('Runtime.evaluate',{contextId:executionContextId,awaitPromise:true,returnByValue:true,
        expression:'('+localContrast.toString()+')('+JSON.stringify(rowData)+')'});
      if(Array.isArray(result.result?.value)){
        const dip=contrastDip(path.map(p=>p.at),result.result.value);
        if(dip)value.occlusion=dip;
      }
    }
    const axes=phases.map(p=>p.viewAxis);
    signals.push({shotId,...value,...(axes.every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite))&&{axes})});
  }
  return signals;
}

// A rotating corner may fill its screen bounding box without touching its
// partner. Measure signed separation again from the actual world poses.
export function planarSeparation(a,b){
  const size=p=>p.worldShape?.length===1?p.worldShape[0]:Math.min(...p.worldShape.slice(0,2));
  if(![a,b].every(p=>Array.isArray(p?.worldShape)&&[1,3].includes(p.worldShape.length)&&
    p.worldShape.every(Number.isFinite)&&size(p)>0&&p.world?.every(Number.isFinite))||
    a.world[2]!==b.world[2])return;
  const dx=b.world[0]-a.world[0],dy=b.world[1]-a.world[1];
  const [w,h,t]=a.worldShape,[u,v,q]=b.worldShape;
  let gap;
  if(h===undefined&&v===undefined)gap=Math.hypot(dx,dy)-w-u;
  else if(h===undefined)return planarSeparation(b,a);
  else if(v===undefined){
    const x=Math.abs(dx*Math.cos(t)+dy*Math.sin(t))-w;
    const y=Math.abs(dy*Math.cos(t)-dx*Math.sin(t))-h;
    gap=Math.hypot(Math.max(x,0),Math.max(y,0))+Math.min(0,Math.max(x,y))-u;
  }else{
    const extent=(x,y,angle)=>x*Math.abs(Math.cos(angle))+y*Math.abs(Math.sin(angle));
    gap=Math.max(...[t,t+Math.PI/2,q,q+Math.PI/2].map(angle=>
      Math.abs(dx*Math.cos(angle)+dy*Math.sin(angle))-extent(w,h,angle-t)-extent(u,v,angle-q)));
  }
  return gap/Math.min(size(a),size(b));
}

function contactProblem(body,partner,film){
  const [x,y,w,h]=body.boxes[0],[u,v,r,s]=partner.boxes[0];
  const gap=Math.hypot(Math.max(0,u-x-w,x-u-r)*film.width,Math.max(0,v-y-h,y-v-s)*film.height);
  if(gap>.025*Math.min(film.width,film.height))return '接触帧的两处接触部位相隔过远';
  // Screen overlap alone cannot establish touch. Only rule out a depth
  // gap when BOTH parts supplied physical extents in the same world.
  const separation=planarSeparation(body,partner);
  if(separation>.08)return '接触帧中两个物体的实际轮廓尚未相碰';
  if(separation<-.08)return '接触帧中两个刚体的轮廓明显穿透';
  const span=body.worldRadius+partner.worldRadius;
  if(Number.isFinite(span)&&span>0&&Math.abs(body.world?.[2]-partner.world?.[2])>span*1.1)
    return '两个部件在画面上靠近，但前后深度相隔超过双方半径之和';
}

const distance=(p,q)=>Math.hypot(...p.map((n,i)=>n-q[i]));

function travelProblem({travel,motion,reversal},points,epsilon){
  if(!travel){
    const [a,b,c]=points;
    const dx=b[0]-a[0],ex=c[0]-b[0],dy=b[1]-a[1],ey=c[1]-b[1];
    const leftFirst=dx< -epsilon&&ex>epsilon,rightFirst=dx>epsilon&&ex< -epsilon;
    const validTurn=reversal==='leftThenRight'?leftFirst:reversal==='rightThenLeft'?rightFirst:leftFirst||rightFirst;
    let expectation;
    if(motion==='rise'&&!(dy< -epsilon&&ey<=epsilon))expectation='应上行，未要求回落';
    if(motion==='fall'&&!(dy>epsilon&&ey>=-epsilon))expectation='应下行，未要求反弹';
    if(motion==='bounce'&&!(dy>epsilon&&ey< -epsilon))expectation='应先下后上';
    if(motion==='jump'&&!(dy< -epsilon&&ey>epsilon))expectation='应先上后下';
    if(motion==='turnX'&&!validTurn)
      expectation=reversal==='leftThenRight'?'应先左后右':reversal==='rightThenLeft'?'应先右后左':'应水平折返，前后两段必须反向';
    if(motion==='move'&&Math.max(distance(a,b),distance(b,c))<=epsilon)expectation='中心应有可见位移';
    if(expectation)return expectation+'，实测前后两段中心位移 (x,y) '+JSON.stringify([[dx,dy],[ex,ey]].map(row=>row.map(n=>+n.toFixed(4))));
    return;
  }
  const [axis,sign]=travelAxis(travel.into);
  const first=points[1][axis]-points[0][axis],second=points[2][axis]-points[1][axis];
  if(sign*first>epsilon&&travelAxis(travel.out)[1]*second>epsilon)return;
  return '预期 '+travel.into+' → '+travel.out+'，实测 '+['x','y','z'][axis]+' 轴位移 '+
    [first,second].map(v=>Number(v.toPrecision(4))).join('、');
}

// A settled result is credible only after visible, sampled travel on the
// intended axis. Do not infer a hold from missing pixels or a single pose.
function settleAxis(track){
  if(track.exitEdge||track.partner||track.reversal)return;
  if(track.travel)return track.travel.into===track.travel.out?travelAxis(track.travel.into):undefined;
  if(track.motion==='rise'||track.motion==='fall')return travelAxis(track.motion==='rise'?'up':'down');
}

function settledMotion(track,body,point,epsilon,pixels,shot,previous){
  const direction=settleAxis(track);
  if(!direction)return;
  const [axis,sign]=direction;
  const intent=shot.action+' '+shot.outcome+' '+(shot.check?.expect??'');
  if(/不停|不(?:得|可|要)?(?:停|静止)|全程(?:持续|匀速|移动)|持续到(?:最后|片尾)|without stopping|never stops?|keeps? moving|throughout/i.test(intent))return;
  const path=body.map(row=>point(row)[axis]*sign);
  const mid=body.findIndex(row=>row.stage===1);
  const end=path[mid],start=path[0];
  // A deliberate pause before leaving is different from a missing first
  // pose. Require both sampled intermediate positions and visible change.
  const last=path.at(-1);
  if(/先(?:停|静|等)|停顿后|静止后|等待后|停留后|starts? (?:at rest|still)|after (?:a )?pause/i.test(shot.action)&&
    last-start>epsilon*2&&pixels.differences[1]>=.004&&
    path.every((v,i)=>i<=mid?Math.abs(v-start)<=epsilon:v>=path[i-1]-epsilon&&v>=start-epsilon&&v<=last+epsilon)&&
    path.slice(mid+1,-1).some(v=>v>start+epsilon&&v<last-epsilon))return 'departed';
  if(path.some((v,i)=>i>=mid?Math.abs(v-end)>epsilon:v<start-epsilon||v>end+epsilon||i&&v<path[i-1]-epsilon))return;
  if(end-start>epsilon*2 && pixels.differences[0]>=.004 &&
    path.slice(1,mid).some(v=>v>start+epsilon&&v<end-epsilon))return 'arrived';
  if(!previous||previous.track.id!==track.id||previous.end!==shot.startFrame||
    settleAxis(previous.track)?.join()!==direction.join()||
    !/停稳|静止|定格|停留|停住|保持不动|静置|settled|holds? still|at rest|stationary/i.test(intent))return;
  if(body.every(row=>distance(previous.point,point(row))<=epsilon&&
    distance(previous.box,row.boxes[0])<=.005))return 'held';
}

export function performanceEvidence(plan,film,evidence,range){
  let previous;
  const probes=actionProbes(plan,film,range),reports=[];
  for(const {shotId,track,actionAt,contactAt,exitAt} of actionCheckpoints(plan,film)){
    const expected=probes.filter(p=>p.shotId===shotId&&p.check==='action');
    if(!expected.length)continue;
    const rows=(evidence.subjects??[]).filter(p=>p.check==='action'&&p.shotId===shotId)
      .sort((a,b)=>a.at-b.at||Number(!!a.partner)-Number(!!b.partner));
    const pixels=evidence.actionPixels?.find(p=>p.shotId===shotId);
    const body=rows.filter(p=>!p.partner);
    const phases=body.filter(p=>p.stage>=0);
    const errors=[];
    const issue=(reason,kind='motion',at=actionAt,revision)=>errors.push({shotId,kind,at,reason:track.id+' · '+reason,...(revision&&{revision})});
    const missing=expected.find((probe,i)=>{
      const p=rows[i],box=p?.boxes?.[0];
      return p?.at!==probe.at||p.stage!==probe.stage||p.subject!==probe.subject||!!p.partner!==!!probe.partner||
        p.boxes?.length!==1||!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)||box[2]<=0||box[3]<=0||
        !(p.inFrame?.[0]>=(track.exitEdge&&p.stage===2 ? .25 : .38));
    });
    if(missing||rows.length!==expected.length||!Array.isArray(pixels?.differences)||pixels.differences.length!==2||!pixels.differences.every(Number.isFinite))
      issue('关键动作取证不全、主体编号重复或主体已离开画面','motionEvidence',missing?.at??actionAt,
        '核对 '+(missing?.subject??track.id)+' 的可见范围与实际绘制时钟，重新采集缺失的画面。');
    const hasWorld=p=>Array.isArray(p.world)&&p.world.length===3&&p.world.every(Number.isFinite);
    const tracked=body.length>0&&body.every(hasWorld);
    const world=rows.length===expected.length&&rows.every(hasWorld)?
      hash(rows.map(p=>[p.subject,p.at,p.world,...(p.worldRadius?[p.worldRadius]:[]),...(p.worldShape?[p.worldShape]:[])])):null;
    if(!errors.length&&!tracked&&track.travel&&travelAxis(track.travel.into)[0]===2)
      issue('缺少前后景运动的世界坐标','motionEvidence',actionAt,'用 pixeloopWorldAt(t) 返回实际绘制的三维位置，保留原轨迹。');
    const framing=phases.map(p=>p.boxes?.[0]);
    let settled,flow;
    if(!errors.length){
      const center=([x,y,w,h])=>[x+w/2,y+h/2];
      const point=p=>tracked?p.world:center(p.boxes[0]);
      const points=phases.map(point);
      const [a,b,c]=points;
      const epsilon=tracked?1e-7:.002;
      const shot=plan.shots.find(s=>s.id===shotId);
      settled=settledMotion(track,body,point,epsilon,pixels,shot,previous?.tracked===tracked?previous:null);
      if(!settled&&pixels.differences.some(delta=>delta<.004))issue('主体所在区域在动作前后几乎没有可见变化');
      previous=distance(a,c)>epsilon&&(pixels.differences[0]>=.004||settled==='departed')?
        {track,tracked,end:shot.endFrame,point:c,box:framing[2]}:undefined;
      if(track.exitEdge){
        const edge=track.exitEdge;
        const gap=([x,y,w,h])=>({left:x,right:1-x-w,top:y,bottom:1-y-h})[edge];
        const approaching=gap(framing[0])>.002&&gap(framing[1])>.002&&Math.abs(gap(framing[2]))<=.002;
        if(!approaching||phases[2].inFrame[0]>=.99)issue('应先在画面内移动，再穿过指定的 '+edge+' 边缘。','exit',phases[2].at);
        if(!range||exitAt<range.to){
          const end=(evidence.subjects??[]).filter(p=>p.shotId===shotId&&p.subject===track.id&&p.check==='exit'&&p.at===exitAt);
          if(exitAt<=phases[2].at||end.length!==1||end[0].boxes?.length!==0)issue('镜尾未确认主体已完全离场。','exit',exitAt);
        }
      }
      const drift=!settled&&travelProblem(track,points,epsilon);
      if(drift)flow=streamDirection(shot,track,body,points,pixels);
      if(drift&&!flow)issue('运动方向或转折与分镜不符。'+drift,'motionDirection',actionAt,
        '核对该主体在分镜里的动作和两段实际位移。若原计划自相矛盾，先改分镜并重新独立审查。否则只修正对应轨迹和转折时点。');
      // A single contact pose inserted into a held frame can mimic an arc.
      // Inspect the two adjacent frames on the same physical clock.
      if(tracked&&track.motion!=='transform'){
        const adjacent=body.filter(p=>Math.abs(Math.abs(p.at-actionAt)*film.fps-1)<1e-6);
        if(adjacent.length===2&&Math.min(phases[1].at-phases[0].at,phases[2].at-phases[1].at)*film.fps>=3&&
          distance(a,b)>epsilon&&distance(b,c)>epsilon&&
          distance(adjacent[0].world,a)<epsilon&&distance(adjacent[1].world,c)<epsilon)
          issue('触发只出现一帧，前后直接切换姿势。请补上靠近和离开的运动。');
      }
      const n=pixels.neighbours;
      if(n&&track.motion!=='transform'&&!errors.length&&
         Math.min(phases[1].at-phases[0].at,phases[2].at-phases[1].at)*film.fps>=4&&
         Math.max(n.approach,n.departure)<.003&&Math.min(n.inStep,n.outStep)>.08){
        const onScreen=body.map(row=>center(row.boxes[0]));
        const [first,last]=[onScreen[0],onScreen.at(-1)],trigger=center(phases[1].boxes[0]);
        const tinyStep=(a,b)=>distance(a,b)<.2*Math.min(...phases[1].boxes[0].slice(2));
        if(distance(first,trigger)>.035&&distance(last,trigger)>.035&&
          tinyStep(trigger,onScreen[body.indexOf(phases[1])-1])&&tinyStep(trigger,onScreen[body.indexOf(phases[1])+1]))
          issue('实拍画面在触发前一帧仍是起始姿态，后一帧已到终态，与连续轨迹不符。请核对绘制时钟。');
      }
      if(track.partner){
        const problem=contactProblem(body.find(p=>p.at===contactAt),rows.find(p=>p.partner),film);
        if(problem)issue(problem,'contact',contactAt,'在接触时刻核对 '+track.id+' 和 '+track.partner+' 的位置与深度，保持原定的运动转折。');
      }
    }
    if(errors.length||settled==='held')previous=undefined;
    reports.push({shotId,at:actionAt,subject:track.id,motion:track.motion,samples:body.length,framing,world,
      ...(settled&&{settled}),...(flow&&{flow}),
      ...(contactAt!==undefined&&{contactAt}),differences:pixels?.differences,...(pixels?.neighbours&&{neighbours:pixels.neighbours}),issues:errors});
  }
  return reports;
}

// Normalized cross-correlation ignores a uniform change in light and contrast.
// A change is necessary evidence for a new 3D view, never sufficient proof.
export function viewDifference(first,second){
  const a=Buffer.from(first,'base64'),b=Buffer.from(second,'base64');
  if(a.length!==22*22||b.length!==a.length)return null;
  const avg=p=>p.reduce((s,v)=>s+v,0)/p.length;
  const x=avg(a),y=avg(b);
  let aa=0,bb=0,ab=0;
  for(let i=0;i<a.length;i++){
    aa+=(a[i]-x)**2;bb+=(b[i]-y)**2;ab+=(a[i]-x)*(b[i]-y);
  }
  if(Math.max(aa,bb)<9*a.length)return 0;
  return 1-ab/Math.max(1,Math.sqrt(aa*bb));
}

export function comparePerformances(trials,shotId,spatial=false){
  const rows=trials.map(t=>t.performance?.find(p=>p.shotId===shotId));
  if(!rows.some(Boolean))return;
  if(rows.some(row=>!row||row.issues.length))throw new Invalid('请为每个机位重新采集同一关键动作。',409);
  if(new Set(rows.map(row=>row.world)).size>1)throw new Invalid('各机位的世界坐标不同，请保持同一表演，只改变镜头。',409);
  for(let i=0;i<rows.length;i++)for(let j=0;j<i;j++){
    const a=rows[i],b=rows[j];
    const displacement=Math.max(...a.framing.flatMap((box,k)=>box.map((n,l)=>Math.abs(n-b.framing[k][l]))));
    if(spatial){
      // A dolly can change highlights and perspective enough to fool a crop comparison.
      // For a single active model stage, also require a change of view (~4°).
      const x=trials[i].axes,y=trials[j].axes;
      if(x&&y&&x.every((axis,k)=>Math.hypot(...axis.map((v,d)=>v-y[k][d]))<.07))
        throw new Invalid('两个机位下模型朝向几乎相同。请绕到侧面拍摄，露出新的结构。',409);
      const left=trials[i].details,right=trials[j].details;
      if(left?.length!==3||right?.length!==3)
        throw new Invalid('请重新试拍并采集三个阶段的主体画面。',409);
      const changes=left.map((value,k)=>viewDifference(value,right[k]));
      if(changes.includes(null)||changes.every(n=>n<.045))
        throw new Invalid('校正位置和大小后，两种拍法中的主体几乎一致。请换到能看到侧面、遮挡或内部结构的角度。',409);
    }
    const edges=trials[i].edges,other=trials[j].edges;
    let diff=0,active=0;
    if(edges&&other)for(let k=0;k<edges.length;k++){
      if(edges[k]!=='0'||other[k]!=='0')active++;
      if(edges[k]!==other[k])diff++;
    }
    if(displacement<.015&&(!active||diff/active<.12))
      throw new Invalid('候选的主体构图和画面轮廓几乎相同。请改变机位、景别或遮挡关系后再试拍。',409);
  }
}
