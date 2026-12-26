import { join } from 'node:path';
import { Invalid } from './domain.mjs';
import { analyzeAudio } from './composition-audio-analysis.mjs';
import { shaFile } from './render.mjs';

const name = /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/;
const round = value => Math.round(value * 1e6) / 1e6;
const choices = ['beat', 'onset', 'phrase'];

function validate(binding, fps) {
  if (!binding || typeof binding.id!=='string' || !name.test(binding.id) || !choices.includes(binding.kind) ||
      !['full','bass','high'].includes(binding.band) || typeof binding.src !== 'string' ||
      binding.trackId !== undefined && (typeof binding.trackId !== 'string' || !binding.trackId) ||
      binding.target !== undefined && (typeof binding.target!=='string' || !name.test(binding.target)) ||
      !Number.isInteger(binding.offsetFrames) || Math.abs(binding.offsetFrames) > fps*10 ||
      !Number.isInteger(binding.attackFrames) || binding.attackFrames < 0 || binding.attackFrames > fps*5 ||
      !Number.isInteger(binding.releaseFrames) || binding.releaseFrames < 1 || binding.releaseFrames > fps*10 ||
      !Number.isFinite(binding.floor) || binding.floor < 0 || binding.floor > 1)
    throw new Invalid('请选择有效的声音绑定、画面对象及响应范围。');
}

function selectedTrack(binding, tracks) {
  const matches = tracks.filter(track => track.src === binding.src &&
    (binding.trackId === undefined || binding.trackId === track.id));
  if (matches.length !== 1) throw new Invalid(matches.length
    ? '同一素材出现了多次，请为音轨填写唯一 id，再指定 trackId。'
    : '声音绑定的音轨已被移除或替换，请先解除绑定，再按新素材重新分析。');
  return matches[0];
}

export async function buildSoundBinding(args, film, assets, root, tools, signal) {
  const {id, path:src, trackId, kind, band='full', phrase, confirmedAt, target,
    offsetFrames=0, attackFrames=0, releaseFrames=Math.max(2,Math.round(film.fps*.25)), floor=0} = args;
  const binding={id,src,kind,band,offsetFrames,attackFrames,releaseFrames,floor,
    ...(target&&{target}),...(trackId&&{trackId})};
  validate(binding,film.fps);
  const track=selectedTrack(binding,film.audio);
  const asset=assets.find(item=>item.path===src);
  if (!asset) throw new Invalid('请先将声音素材导入本工程。');
  binding.sha256=await shaFile(join(root,src));
  if(asset.sha256 && asset.sha256!==binding.sha256) throw new Invalid('音频素材已经改变，请重新导入。');
  if (kind==='phrase') {
    if(typeof phrase!=='string'||!phrase.trim()||phrase.length>120)throw new Invalid('请填写要跟随的旁白短语。');
    const anchors=(asset.narration??[]).flatMap(line=>line.anchors??[])
      .filter(anchor=>anchor.phrase===phrase&&anchor.status==='candidate');
    const matches=anchors.filter(anchor=>Number.isFinite(confirmedAt)&&Math.abs(anchor.from-confirmedAt)<=.04);
    if(matches.length!==1)throw new Invalid('请先回听短语，选择唯一候选并提交已确认的素材起始秒数。待定位短语应重新测量。');
    binding.phrase=phrase;
    binding.points=[matches[0].from];
  } else {
    // Measure the actual passage, even if it starts far into a long source.
    // Store source seconds so sliding the clip still moves all responses.
    const window={offset:track.offset??0,duration:track.duration??film.duration-track.start};
    const analysis=await analyzeAudio(root,src,tools.ffmpeg,signal,tools.python,band,window);
    if(kind==='beat'){
      if(!(analysis.beatConfidence>=.35)||!analysis.beats?.length)
        throw new Invalid('该声轨缺少稳定节拍，可改用已测得的起音或选择独立鼓轨。');
      binding.points=analysis.beats;
      binding.confidence=analysis.beatConfidence;
    }else {
      binding.points=(analysis.onsets?.length?analysis.onsets:analysis.anchors).map(item=>item.at);
      if(!binding.points.length)throw new Invalid('该素材未测得清晰起音，请选择其他声轨或频段。');
    }
    binding.points=binding.points.filter(t=>t>=0&&t<window.duration).map(t=>t+window.offset);
    if(!binding.points.length)throw new Invalid('所选片段内没有可跟随的声音时点。');
  }
  return binding;
}

export async function resolveSoundBindings(raw, tracks, root, fps, duration) {
  if(raw===undefined || Array.isArray(raw)&&!raw.length)return [];
  if(!Array.isArray(raw)||raw.length>32)throw new Invalid('最多允许 32 组声画绑定。');
  const ids=new Set(),targets=new Set(),digests=new Map(), result=[];
  for(const binding of raw){
    validate(binding,fps);
    if(ids.has(binding.id)||binding.target&&targets.has(binding.target)||
      !Array.isArray(binding.points)||!binding.points.length||binding.points.length>2400||
      binding.points.some((t,i)=>!Number.isFinite(t)||t<0||i>0&&t<=binding.points[i-1]))
      throw new Invalid('声画绑定重复或素材时标无效。');
    ids.add(binding.id);
    if(binding.target)targets.add(binding.target);
    const track=selectedTrack(binding,tracks);
    if(!digests.has(track.src))digests.set(track.src,await shaFile(join(root,track.src)));
    if(digests.get(track.src)!==binding.sha256)throw new Invalid('声音内容已变更，请重新分析并确认画面绑定。');
    const points=binding.points.filter(t=>t>=track.offset && t<track.offset+track.duration)
      .map(t=>round(track.start+t-track.offset+binding.offsetFrames/fps))
      .filter(t=>t>=0&&t<duration);
    if(!points.length)throw new Invalid('已绑定的声音事件均被裁掉，请调整音轨、偏移或解除绑定。');
    result.push({id:binding.id,kind:binding.kind,src:track.src,band:binding.band,
      ...(binding.target&&{target:binding.target}),...(binding.phrase&&{phrase:binding.phrase}),
      floor:binding.floor,attack:binding.attackFrames/fps,release:binding.releaseFrames/fps,
      gain:binding.kind==='phrase'?Number(track.gain>0):Math.min(1,track.gain),points});
  }
  return result;
}

export function soundBindingView(binding) {
  if(!binding)return null;
  const {points,...detail}=binding;
  return {...detail,events:points.length,first:points[0],last:points.at(-1)};
}

// This function runs inside the local composition page.
export function installSoundBindings(bindings) {
  const levels=new Map(bindings.map(binding=>[binding.id,binding]));
  function level(id,time){
    const b=levels.get(id);
    if(!b||!Number.isFinite(time))return 0;
    let left=0,right=b.points.length;
    while(left<right){
      const mid=(left+right)>>>1;
      if(b.points[mid]<=time)left=mid+1;else right=mid;
    }
    if(!left)return b.floor;
    const elapsed=time-b.points[left-1];
    const value=b.kind==='phrase'?(b.attack?Math.min(1,elapsed/b.attack):1):
      elapsed<b.attack?elapsed/b.attack:Math.max(0,1-(elapsed-b.attack)/b.release);
    return b.floor+(1-b.floor)*value*b.gain;
  }
  const used=new Set();
  window.pixeloopSoundLevel=(id,time)=>{
    if(levels.has(id))used.add(id);
    return level(id,time);
  };
  window.pixeloopSoundBindings=Object.freeze(Object.fromEntries(bindings.map(item=>[item.id,Object.freeze({...item,points:Object.freeze([...item.points])})])));
  if(!bindings.length)return;
  window.pixeloopSoundUsage=()=>bindings.map(b=>{
    const cssVar=new RegExp('var\\(\\s*--pl-sound-'+b.id+'(?=[\\s,)])');
    const styles=[...document.styleSheets].some(sheet=>{
      try{return [...sheet.cssRules].some(rule=>cssVar.test(rule.cssText));}catch{return false;}
    })||[...document.querySelectorAll('[style]')].some(node=>cssVar.test(node.getAttribute('style')));
    return {id:b.id,kind:b.kind,target:b.target,events:b.points.length,observed:used.has(b.id)||styles};
  });
  const draw=window.pixeloopDrawFrame;
  const animations=new WeakMap();
  window.pixeloopDrawFrame=async time=>{
    for(const b of bindings)document.documentElement.style.setProperty('--pl-sound-'+b.id,level(b.id,time));
    await draw(time);
    for(const b of bindings){
      if(!b.target)continue;
      const selector='#'+b.target+',[data-object-id="'+b.target+'"],[data-pixeloop-subject="'+b.target+'"]';
      for(const element of document.querySelectorAll(selector)){
        used.add(b.id);
        let animation=animations.get(element);
        if(!animation){
          animation=element.animate([{filter:'opacity(0)'},{filter:'opacity(1)'}],{duration:1000,fill:'both',composite:'add'});
          animation.pause();
          animations.set(element,animation);
        }
        animation.currentTime=1000*level(b.id,time);
      }
    }
  };
}
