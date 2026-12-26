import { spawn } from 'node:child_process';

// Keep the pixel budget near 5k while preserving the shape of details.
export function reviewSize({width,height}={}){
  const aspect=width/height;
  if(!Number.isFinite(aspect)||aspect<=0)return [96,54];
  const ratio=Math.min(4,Math.max(.25,aspect));
  return [Math.round(72*Math.sqrt(ratio)),Math.round(72/Math.sqrt(ratio))];
}
const round=x=>Number(x.toFixed(3));
const hints={
  dropout:'局部细节消失一帧后恢复。对照相邻帧，排除刻意闪烁。',
  blink:'单帧突变后立即回到原画面，检查有无误插帧。',
  blank:'画面几乎全黑，确认是否为预期的留黑。',
  still:'画面长时间变化很小，确认动作有没有提前结束。',
};
const absolute=(a,b)=>{
  const side=a.length;
  let diff=0,changed=0;
  for(let i=0;i<side;i++){
    const gap=Math.abs(a[i]-b[i]);
    diff+=gap;
    if(gap>9)changed++;
  }
  return {mean:diff/side,changed};
};

// A small, connected change can be lost in the mean of a whole frame.
// Locate it for review. A moving highlight alone never proves an action.
export function localChange(a,b,width=96,height=54){
  const side=width*height;
  if(a?.length!==side||b?.length!==side)return;
  let best=0,where;
  for(let i=0;i<side;i++){
    const delta=Math.abs(a[i]-b[i]);
    if(delta<18)continue;
    const x=i%width,y=Math.floor(i/width);
    let score=0,count=0;
    for(let row=Math.max(0,y-1);row<=Math.min(height-1,y+1);row++){
      for(let col=Math.max(0,x-1);col<=Math.min(width-1,x+1);col++){
        const k=row*width+col,d=Math.abs(a[k]-b[k]);
        if(d>=12){score+=d;count++;}
      }
    }
    if(count>=4&&score>=100&&score>best){best=score;where=[round((x+.5)/width),round((y+.5)/height)];}
  }
  return where;
}

// Require a restored patch, not just a high frame difference. A flash
// that adds detail or a moving object crossing an edge is not a dropout.
function lostDetail(a,b,c,w,h){
  let l=w,t=h,r=0,d=0,count=0,edge=0,remaining=0,weight=0;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,delta=Math.abs((a[i]+c[i])*.5-b[i]);
    if(delta<12||Math.abs(a[i]-c[i])>5)continue;
    count++;weight+=delta;
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);d=Math.max(d,y);
    for(const k of [i-1,i+1,i-w,i+w]){
      edge+=Math.min(Math.abs(a[k]-a[i]),Math.abs(c[k]-c[i]));
      remaining+=Math.abs(b[k]-b[i]);
    }
  }
  if(count<8||count>w*h*.22||weight<240||edge<count*24||remaining>edge*.38)return;
  return [round(l/w),round(t/h),round((r+1)/w),round((d+1)/h)];
}

export function plannedHold(shot,index){
  if(!shot)return false;
  if(shot.holdFrames>0&&index>=shot.endFrame-shot.holdFrames)return true;
  const check=shot.check;
  const frame=index-shot.startFrame;
  if(check?.throughFrame>check?.frame&&frame>=check.frame&&frame<=check.throughFrame&&
      (!shot.actionContract||frame>=shot.actionContract.resultFrame))return true;
  return shot.motion==='hold'&&['title','wordmark','poster','list','compare'].includes(shot.layout)&&
    !shot.objects?.length&&!shot.asset;
}

// The full decode already required for delivery also feeds this small
// stream. Only two neighbours and a stillness reference survive a frame.
export function rhythmProbe({first=0,fps,scenes=[],format}){
  const [width,height]=reviewSize(format);
  const side=width*height;
  let previous,prior,priorGap=0,anchor,start=first,darkStart=null,index=first;
  let longest=0,shots=0,blinks=0,darkFrames=0,detail;
  const events=[];
  let dropouts=0;
  const cuts=new Set(scenes.flatMap(s=>[s.startFrame,s.endFrame]));
  const record=(kind,a,b,box)=>{
    if(box)dropouts++;
    const from=round(a/fps),to=round(b/fps);
    if(kind==='blink')blinks++;
    if(kind==='still')longest=Math.max(longest,b-a);
    if(kind==='blank')darkFrames+=b-a;
    const rank={dropout:4,blink:3,blank:2,still:1};
    events.push({kind,from,to,frame:a,...(box&&{box,compareFrames:[a-1,a,a+1]}),...(kind==='still'&&detail?
      {detail,observation:'整体变化小，但局部有变化。请核对该位置的动作与参照物。'}:{observation:hints[kind]})});
    events.sort((x,y)=>rank[y.kind]-rank[x.kind]||(y.to-y.from)-(x.to-x.from));
    if(events.length>5)events.pop();
  };
  function endHold(){
    if(anchor&&index-start>=Math.ceil(fps*1.6))record('still',start,index);
    anchor=null;detail=undefined;
  }
  function endDark(){
    if(darkStart!=null&&index-darkStart>=Math.ceil(fps*.32))record('blank',darkStart,index);
    darkStart=null;
  }
  function push(frame){
    if(frame.length!==side)throw new Error('复验帧尺寸不一致。');
    while(shots<scenes.length&&index>=scenes[shots].endFrame)shots++;
    const shot=scenes[shots];
    let bright=0,sum=0;
    for(const pixel of frame){sum+=pixel;if(pixel>30)bright++;}
    const dark=sum<side*6&&bright<side*.002;
    if(dark)darkStart??=index;
    else endDark();
    const gap=previous?absolute(previous,frame).mean:0;
    if(prior&&priorGap>32&&gap>32&&absolute(prior,frame).mean<Math.min(8,.13*Math.min(priorGap,gap)))
      record('blink',index-1,index);
    else if(prior&&Math.min(priorGap,gap)>.04&&!cuts.has(index)&&!cuts.has(index-1)&&
      absolute(prior,frame).mean<Math.min(.65,.28*Math.min(priorGap,gap))){
      const box=lostDetail(prior,previous,frame,width,height);
      if(box)record('dropout',index-1,index,box);
    }
    const hold=plannedHold(shot,index);
    if(shot?.startFrame===index||dark||hold)endHold();
    if(!dark&&!hold){
      if(anchor){
        // Compare to the beginning, so a slow camera move can accumulate.
        const d=absolute(anchor,frame);
        if(d.changed>=side*.005||d.mean>1.45)endHold();
        else if(!detail&&d.changed>=4){
          const point=localChange(anchor,frame,width,height);
          if(point)detail={at:round(index/fps),point};
        }
      }
      if(!anchor){anchor=frame;start=index;}
    }
    prior=previous;previous=frame;priorGap=gap;index++;
  }
  return {push,finish(){
    endDark();endHold();
    return {basis:'decoded-luma',frames:index-first,first,fps,blinks,dropouts,darkFrames,
      longestQuietSeconds:round(longest/fps),review:events.sort((a,b)=>a.frame-b.frame)};
  }};
}

// Review clips retain the film clock. Stream PCM to a null sink as before,
// so auditing pictures never skips an audio decoding failure.
export async function decodeAndMeasure({ffmpeg,output,signal,first=0,frames,fps,scenes,audio,format}){
  const [width,height]=reviewSize(format);
  const side=width*height;
  const probe=rhythmProbe({first,fps,scenes,format});
  const child=spawn(ffmpeg,['-nostdin','-v','error','-xerror','-i',output,
    '-map','0:v:0','-filter_threads','1','-vf','scale='+width+':'+height+':flags=area,format=gray','-threads','1','-fps_mode','passthrough',
    '-f','rawvideo','pipe:1',...(audio?['-map','0:a:0','-f','null','-']:[])],{signal,stdio:['ignore','pipe','pipe']});
  let reason='',carry=Buffer.alloc(0);
  await new Promise((resolve,reject)=>{
    child.on('error',reject);
    child.stderr.on('data',b=>{reason=(reason+b.toString()).slice(-1200);});
    child.stdout.on('error',reject);
    child.stdout.on('data',chunk=>{
      const data=carry.length?Buffer.concat([carry,chunk]):chunk;
      let offset=0;
      for(;offset+side<=data.length;offset+=side)probe.push(data.subarray(offset,offset+side));
      carry=data.subarray(offset);
    });
    child.on('close',code=>code===0?resolve():reject(new Error(reason||'无法完整解码成片。')));
  });
  signal?.throwIfAborted();
  const result=probe.finish();
  if(carry.length||result.frames!==frames)throw new Error('复验帧数与成片不一致。');
  return result;
}

// Sparse stills support a question for the independent editor only.
// Never promote them to evidence of real-time playback or a certain freeze.
export function quietWindows(samples,shots,fps){
  const windows=[];
  let first,last,active,count=0,detail;
  function flush(){
    if(count>=3&&last.time-first.time>=1.25){
      windows.push({from:round(first.time),to:round(last.time),samples:count,
        ...(active&&{shotId:active.id}),...(detail&&{detail})});
    }
    first=last=active=detail=undefined;count=0;
  }
  for(const s of samples){
    const frame=Math.floor(s.time*fps+1e-7);
    const shot=shots?.find(item=>frame>=item.startFrame&&frame<item.endFrame);
    if(plannedHold(shot,frame)){flush();continue;}
    // The delta belongs to the interval ending at s. Never count the
    // first sample after a gap, a planned hold or a cut as movement.
    if(last&&(active!==shot||!Number.isFinite(s.difference)||s.difference>.002||
        s.time<=last.time||s.time-last.time>1.2||
        shot?.check?.throughFrame!==undefined&&last.time*fps<shot.startFrame+shot.check.frame&&
          frame>shot.startFrame+shot.check.throughFrame))flush();
    if(!first){first=s;active=shot;}
    else if(!detail&&s.detailPoint)detail={at:s.time,point:s.detailPoint};
    last=s;count++;
  }
  flush();
  return windows.sort((a,b)=>(b.to-b.from)-(a.to-a.from)).slice(0,3);
}
