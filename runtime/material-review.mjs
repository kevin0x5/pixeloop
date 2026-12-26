import {captionTiming} from './composition-captions.mjs';
import {materialView} from './material-stage.mjs';

const normalize=s=>String(s??'').normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase();

// A preflight can identify a changed source or a small projected region.
// It cannot certify that the explanation or a speech recognition guess is true.
export function reviewMaterials(film,frames=[]){
  const {width,height,fps,materialPlan:plan,scenePlan}=film;
  const scenes=scenePlan?.scenes;
  if(!scenes?.length||(!Array.isArray(plan?.shots)&&!scenes.some(s=>s.material)))return;
  const expected=new Map((Array.isArray(plan?.shots)?plan.shots:[]).slice(0,60).filter(s=>s?.id).map(s=>[s.id,s]));
  const issues=[],unverified=[],short=Math.min(width,height);
  for(const s of scenes){
    const shot=expected.get(s.id),m=s.material;
    if(!shot&&!m)continue;
    expected.delete(s.id);
    const at=(s.startFrame+Math.floor(.62*s.frames))/fps;
    const add=(code,action,time=at)=>issues.push({id:s.id,at:Math.round(time*1000)/1000,code,action});
    const risks=Array.isArray(shot?.risk)?shot.risk:[];
    if(risks.includes('unconfirmed')||plan?.basis==='local-asr')unverified.push(s.id);
    if(shot?.asset&&shot.asset!==s.asset)
      add('changed-image','画面已替换，核实新图与本句内容、标注位置。');
    else{
      if(risks.includes('check-order'))add('check-order','指定顺序与讲稿线索不同，保留用户顺序并复核。');
      if(risks.includes('low-contrast'))add('low-contrast','检查原图曝光和对比度。');
      if(shot?.phrase&&shot.subtitled&&normalize(s.cues.map(c=>c.text).join(' '))!==normalize(shot.phrase))
        add('changed-caption','对照原字幕检查当前画面和口播。');
      if(shot?.aligned&&(!s.excerpt||Math.abs(shot.offset-s.excerpt.offset)>.14))
        add('shifted-screen','录屏起点发生变化，核对操作与讲解是否同步。',s.startFrame/fps);
      if(shot?.timed&&Number.isFinite(plan?.fps)&&Math.abs(s.startFrame/fps-shot.first/plan.fps)>.14)
        add('shifted-speech','镜头起点相对讲解发生变化，核对原声。',s.startFrame/fps);
    }
    if(!m)continue;
    const [from,to]=m.window??[0,s.frames];
    const views=m.visits?.map(([t,...focus])=>({frame:Math.round(t*(s.frames-1)),focus}))??
      [{frame:from+Math.floor(.55*(to-from)),focus:m.focus}];
    let peak;
    for(const {frame,focus:[x,y,w,h]} of views){
      const view=materialView(width,height,s,frame,fps);
      if(!peak||view.factor>peak.factor)peak=view;
      const time=(s.startFrame+frame)/fps;
      if(Math.max(w*view.width,h*view.height)<short*.21||Math.min(w*view.width,h*view.height)<short*.024)
        add('small-subject','检查手机上能否辨认主体，必要时分段放大。',time);
      if(view.ox+x*view.width<-.5||view.oy+y*view.height<-.5||
         view.ox+(x+w)*view.width>view.bw+.5||view.oy+(y+h)*view.height>view.bh+.5)
        add('clipped-subject','放大范围越过画幅，缩小到能看到完整主体。',time);
    }
    if(m.markers?.some(([u,v],i)=>m.markers.slice(0,i).some(([a,b])=>
        Math.hypot((u-a)*peak.width,(v-b)*peak.height)<short*.048))&&m.effect==='count')
      add('crowded-labels','数字标记距离太近，改用分组高亮。');
    const visible=s.captionPages??s.cues;
    const reading=captionTiming(visible.map(c=>({text:c.text,start:(s.startFrame+c.startFrame)/fps,end:(s.startFrame+c.endFrame)/fps})))[0];
    if(reading)add('reading-time',reading.observation+(s.captionsOnly?' 保留原字幕时码，减少同时出现的说明。':' 可拆成短句。'),reading.from);
    for(const c of visible){
      const widthUnits=Array.from(c.text).reduce((n,ch)=>n+(/[ -~]/.test(ch)?.56:1),0);
      if(Math.ceil(widthUnits/(.85*width/(short*.049)))*.066*short>height*.112){
        add('caption-area','字幕可能挤占主体空间，按短句切分。',(s.startFrame+c.startFrame)/fps);
        break;
      }
    }
    const samples=frames.filter(p=>p.time*fps>=s.startFrame-.0001&&p.time*fps<s.endFrame-.0001);
    if(samples.length>=3&&samples.every(p=>p.contrast<.03))
      add('flat-picture','多次采样都缺少可见细节，检查源文件和入点。');
    const still=samples.length>=4&&samples.at(-1).time-samples[0].time>3.5&&samples.slice(1).every(p=>p.difference<.002);
    if(shot?.why!=='progression'&&(still||(!samples.length&&s.layout!=='showcase'&&!m.effect&&s.frames>5.5*fps&&peak.factor<1.02)))
      add('long-hold','画面长时间不变，确认是有意留白或添加与讲解对应的细节。');
  }
  for(const shot of expected.values())issues.push({id:shot.id,code:'removed-shot',action:'原素材镜头已移除，确认对应讲解仍有画面。'});
  return {basis:plan?.basis??'custom',unverified,issues:issues.slice(0,32),sampleCount:frames.length};
}
