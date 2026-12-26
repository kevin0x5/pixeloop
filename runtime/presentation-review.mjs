// Inspect only the native performances. A seek uses the actual movie clock,
// including holds and cuts. The raster check is independent of the draw log.
function readPlate(id){
  const article=document.querySelector('[data-pixeloop-scene="'+CSS.escape(id)+'"]');
  const src=article?.querySelector('.study-canvas,.px-flow-stage canvas');
  if(!src?.width||!src.height||!src.getClientRects().length)return;
  const plate=document.createElement('canvas');
  plate.width=96;plate.height=64;
  const g=plate.getContext('2d',{willReadFrequently:true});
  g.imageSmoothingQuality='high';
  g.drawImage(src,0,0,96,64);
  const data=g.getImageData(0,0,96,64).data;
  const values=[];
  for(let i=0;i<data.length;i+=4)values.push((data[i]>>3)*1024+(data[i+1]>>3)*32+(data[i+2]>>3));
  return {values,readings:src[Symbol.for('pixeloop.readings')]};
}

function checkpoints(study){
  if(study.motif==='metrics'){
    const {rows}=study.presentation;
    const full=[];
    const out=[];
    for(const [i,m] of rows.entries()){
      const step=.81/rows.length;
      const show=n=>n+(!m.unit||/^[％%°]/u.test(m.unit)?'':' ')+m.unit;
      full.push(m.label,show(m.before));
      out.push([step*(i+.25),full.slice(),'baseline']);
      full.push(show(m.after));
      out.push([step*(i+.96),full.slice(),'reading']);
    }
    return out;
  }
  if(study.motif==='records'){
    const {count,keep,source,fields}=study.presentation;
    const rows=Array.from({length:keep},(_,i)=>source+' '+String(i+1).padStart(2,'0'));
    return [[.08,[],'drag'],[.45,[...fields,...rows,rows[0],count+' 份'],'extract'],
      [.61,[...rows,rows[0],'重复'],'flag'],[.93,[...rows,keep+' 行已导出'],'export']];
  }
  if(study.art==='documents'&&study.beats?.length>=3){
    const [,branch,merge,rank]=study.beats;
    return [[branch,[],'branch'],[branch+.37*(merge-branch),[0,1],'scan'],
      [rank??merge+.05,[0,1],'merge']];
  }
  if(study.art==='results'&&study.beats?.length>=3){
    const [,branch,merge,rank]=study.beats;
    return [[branch,[0,1,2,1],'branch'],[rank??merge+.05,[0,1,2],'merge']];
  }
  return [];
}

function contains(readings,required){
  const copy=readings.slice();
  for(const s of required){
    const i=copy.indexOf(s);
    if(i<0)return false;
    copy.splice(i,1);
  }
  return true;
}

export async function verifyPresentations(film,evaluate,report){
  const results=[];
  let previous,budget=36;
  for(const scene of film.scenePlan?.scenes??[]){
    const c=scene.continuous?.presentation?scene.continuous:scene.flow?.story;
    if(!c||scene.frames<6||budget<=0){previous=null;continue;}
    const type=c.motif??c.art;
    const group=JSON.stringify([type,c.presentation??scene.flow.nodes]);
    if(previous?.group!==group||previous.to!==c.from)previous=null;
    if(previous)previous.to=c.to;
    for(const [phase,expected,action] of checkpoints(c)){
      if(phase<c.from||phase>=c.to||budget<=0)continue;
      const span=c.art?scene.frames:Math.max(1,scene.frames-Math.max(1,scene.holdFrames??0));
      const local=Math.min(scene.frames-1,Math.round((phase-c.from)/(c.to-c.from)*span));
      const at=(scene.startFrame+local)/film.fps;
      const sample=await evaluate('(async()=>{await window.pixeloopCapture('+at+');return ('+readPlate.toString()+')('+JSON.stringify(scene.id)+')})()');
      budget--;
      // A hand-authored diagram or an older renderer can lack native marks.
      // Never diagnose a content error from a missing draw log.
      if(c.art&&!sample?.readings){previous=null;continue;}
      const values=sample?.values??[],readings=sample?.readings;
      const changed=previous?values.reduce((sum,v,i)=>sum+Number(v!==previous.values[i]),0):undefined;
      const visible=new Set(values).size>1;
      const precise=span/(c.to-c.from)>=35;
      const mismatch=precise&&Array.isArray(readings)&&(!contains(readings,expected)||
        action==='export'&&readings.includes('重复')||c.art&&readings.length!==expected.length);
      const still=precise&&changed===0&&at>previous.at+1/film.fps;
      if(!visible||still||mismatch)report({kind:'presentation',at,reason:'镜头「'+scene.title+'」'+
        (!visible?'没有可见的演示画面。':still?'操作前后画面相同。':'画面中的数值或记录数量与分镜不符。')});
      results.push({sceneId:scene.id,type,at,action,visible,changed,matched:!mismatch});
      previous={values,at,group,to:c.to};
    }
  }
  return results;
}
