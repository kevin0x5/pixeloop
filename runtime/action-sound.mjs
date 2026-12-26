import {Invalid} from './domain.mjs';
import {materials,spaces,soundRole} from './composition-score.mjs';

export async function readActionEvents(evaluate,{fps,duration}){
  const events=await evaluate('window.pixeloopActionEvents?.() ?? []');
  if(!Array.isArray(events)||events.length>4096)throw new Invalid('动作事件数量超出范围。');
  return events.map(e=>{
    if(typeof e?.name!=='string'||!e.name.trim()||e.name.length>64||typeof e.subject!=='string'||e.subject.length>47||
       !Number.isFinite(e.time)||e.time<0||e.time>duration||!Number.isFinite(e.pan)||Math.abs(e.pan)>1)
      throw new Invalid('请核对动作时钟与声像位置。');
    const spatial={};
    for(const key of ['velocity','distance'])if(e[key]!==undefined){
      if(!Number.isFinite(e[key])||e[key]<0||e[key]>1)throw new Invalid('动作速度与景深需在 0–1 之间。');
      spatial[key]=e[key];
    }
    if(materials.includes(e.material))spatial.material=e.material;
    if(spaces.includes(e.space))spatial.space=e.space;
    return {...spatial,subject:e.subject,name:e.name,frame:Math.min(Math.round(fps*duration)-1,Math.round(e.time*fps)),pan:e.pan};
  }).sort((a,b)=>a.frame-b.frame);
}

// Rapid bounces may share an output frame. Trigger each layer only once
// on that frame and use the same quantization in the review.
function contacts(events,subject,name){
  const hits=[];
  let weight=0;
  for(const e of events){
    if(e.subject!==subject||e.name!==name)continue;
    const strength=Math.max(.001,e.velocity??1),previous=hits.at(-1);
    if(previous?.frame!==e.frame){
      weight=strength;
      hits.push({...e});
    }else{
      previous.pan=(previous.pan*weight+e.pan*strength)/(weight+strength);
      weight+=strength;
      if(e.velocity!==undefined)previous.velocity=Math.max(previous.velocity??0,e.velocity);
    }
  }
  return hits;
}

// Expand repeated contacts in frame order. A deliberately assigned pan wins.
// Keep the binding in the score so a later timing edit can be detected.
function contactMaterial(subject,event,kind){
  const label=subject+' '+event;
  for(const [name,re] of [
    ['glass',/glass|crystal|玻璃|水晶/iu],['wood',/wood|timber|木/iu],
    ['metal',/metal|steel|iron|bell|钢|铜|金属/iu],['cloth',/cloth|fabric|布料/iu],
    ['paper',/paper|page|纸/iu],['stone',/stone|rock|石/iu],
  ])if(re.test(label))return name;
  return kind==='paper'?'paper':kind==='door'?'wood':'neutral';
}

export function bindActionSounds(score,events,duration){
  const frames=Math.round(score.fps*duration),actionLinks=[],resolved=[];
  for(const request of score.events){
    if(request?.action===undefined){resolved.push(request);continue;}
    const {action,...sound}=request;
    const {subject,event}=action??{},role=soundRole(sound.kind);
    if(typeof subject!=='string'||!subject||typeof event!=='string'||!event||!role||
       !Number.isInteger(sound.lengthFrames)||sound.lengthFrames<1||sound.lengthFrames>frames||
       sound.cue!==undefined||sound.frame!==undefined||sound.offsetFrames!==undefined)
      throw new Invalid('跟随动作的声音需要主体、事件、声音类型和长度，请省略 frame、cue 和偏移。');
    const hits=contacts(events,subject,event);
    if(!hits.length)throw new Invalid('没有找到 '+subject+' 的 '+event+' 事件。请先保存使用 actionStage 的画面并核对事件名。');
    if(resolved.length+hits.length>1024)throw new Invalid('动作声音过多，请只为关键事件配音效。');
    if(!actionLinks.some(l=>l.subject===subject&&l.event===event&&l.role===role))
      actionLinks.push({subject,event,role,frames:hits.map(e=>e.frame)});
    for(const [i,hit] of hits.entries()){
      const {frame,pan,velocity,distance}=hit;
      const derived={};
      let lengthFrames=Math.min(sound.lengthFrames,frames-frame);
      if(role==='foley'&&velocity!==undefined){
        const material=sound.material??hit.material??contactMaterial(subject,event,sound.kind);
        const v=Math.sqrt(velocity);
        const next=hits[i+1]?.frame??frames;
        // Preserve the attack. Let a decaying tail overlap briefly without
        // burying the next strike or chopping through the start of a cue.
        const release=Math.ceil(score.fps*(['metal','glass'].includes(material)?.12:.05));
        lengthFrames=Math.min(lengthFrames,next-frame+release);
        const overlap=i?Math.max(0,Math.min(release,sound.lengthFrames-(frame-hits[i-1].frame))):0;
        Object.assign(derived,{material,distance:distance??0,space:hit.space??(distance>.55?'room':'dry'),
          speed:.8+.55*v,level:(.2+.45*v)/Math.sqrt(1+overlap/release)});
      }
      resolved.push({...derived,...sound,frame,pan:sound.pan??pan,lengthFrames});
    }
  }
  return {...score,events:resolved,actionLinks};
}

export function activeActionLinks(score,tracks,fps){
  const links=score.authoring.actionLinks;
  if(!Array.isArray(links)||links.length>1024)throw new Invalid('请核对动作音效。');
  const live=[];
  let count=0;
  for(const link of links){
    if(typeof link?.subject!=='string'||typeof link.event!=='string'||!Array.isArray(link.frames)||
        !link.frames.length||(count+=link.frames.length)>1024||link.frames.some(f=>!Number.isInteger(f)||f<0||f>=score.frames))
      throw new Invalid('动作音效时间点无效。');
    const src=score.tracks.find(t=>t.role===link.role)?.src;
    const matching=tracks.filter(t=>t.src===src);
    if(!matching.length)continue;
    const frames=[];
    for(const track of matching){
      for(const frame of link.frames){
        const offset=frame/fps-track.offset;
        if(offset>=0&&offset<track.duration)frames.push(Math.round((track.start+offset)*fps));
      }
    }
    live.push({subject:link.subject,event:link.event,frames:[...new Set(frames)].sort((a,b)=>a-b)});
  }
  return live;
}

export async function verifyActionSounds(film,evaluate,report){
  if(!film.actionLinks?.length)return;
  const current=await readActionEvents(evaluate,film);
  for(const {subject,event,frames} of film.actionLinks){
    const actual=contacts(current,subject,event).map(e=>e.frame);
    const i=frames.findIndex((f,j)=>actual[j]!==f);
    if(i===-1&&actual.length===frames.length)continue;
    const k=i<0?frames.length:i;
    const reason=subject+' 的 '+event+' 声音和动作已错位，音效帧 '+(frames[k]??'缺失')+'，动作帧 '+(actual[k]??'缺失')+
      '。按当前动作重新合成对应音轨，保留画面。';
    report({kind:'actionSync',at:(actual[k]??frames[k])/film.fps,reason});
  }
}
