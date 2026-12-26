import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { projectPath, workspaceAsset } from './composition-files.mjs';
import { promisify } from 'node:util';
import { protectSpeech } from './studio-speech.mjs';

const run=promisify(execFile);
export const audioDecoder=()=>process.env.PIXELOOP_FFMPEG??(existsSync('/opt/homebrew/bin/ffmpeg')?'/opt/homebrew/bin/ffmpeg':'ffmpeg');
const cache=new Map();
export const duckAttack=.10,duckRelease=.32;
export const maxDuckWindows=512;
const hold=.16;

async function readLevels(root,track,ffmpeg,signal){
  const path=await workspaceAsset(resolve(root),projectPath(track.src)),file=await stat(path);
  const key=JSON.stringify([path,file.ino,file.size,file.mtimeMs,file.ctimeMs,track.offset,track.duration,ffmpeg]);
  if(cache.has(key))return cache.get(key);
  const task=run(ffmpeg,['-nostdin','-v','error','-protocol_whitelist','file,pipe','-ss',String(track.offset),
    '-i',path,'-vn','-t',String(track.duration),'-ac','2','-ar','8000','-f','s16le','pipe:1'],
    {encoding:'buffer',timeout:30000,maxBuffer:6_400_000,signal}).then(({stdout})=>{
    // Match the stereo placement used by audioMix, including mono voice
    // conversion. A mono fold-down can cancel a wide music bed.
    const levels=[],window=160*2*2;
    for(let at=0;at<stdout.length;at+=window){
      const end=Math.min(stdout.length,at+window);
      let energy=0;
      for(let i=at;i+1<end;i+=2)energy+=(stdout.readInt16LE(i)/32768)**2;
      levels.push(Math.sqrt(energy/((end-at)/2)));
    }
    return levels;
  });
  // A cancelled render must not cancel another reader of this asset.
  if(signal)return task;
  cache.set(key,task);
  if(cache.size>128)cache.delete(cache.keys().next().value);
  try{return await task;}catch(error){if(cache.get(key)===task)cache.delete(key);throw error;}
}

function combine(windows) {
  const result=[];
  for (const segment of windows.sort((a,b)=>a.from-b.from)) {
    const last=result.at(-1);
    if (last && segment.from-last.to <= duckAttack+duckRelease+hold) {
      last.to=Math.max(last.to,segment.to);
      last.floor=Math.min(last.floor,segment.floor);
    } else result.push({...segment});
  }
  return result;
}

function applyEnvelope(track, segments, idle=1, limit=260) {
  let relevant=segments.filter(({from,to})=>from-duckAttack<track.start+track.duration&&to+duckRelease>track.start);
  if (!relevant.length) return;
  // Bound expression size for long edits. Coalesce only nearby protection
  // windows, preserving the phrase floor separately from its details.
  if(relevant.length>limit){
    const long=relevant.filter(w=>w.to-w.from>track.duration*2/limit).slice(0,Math.floor(limit/2));
    const span=track.duration/(limit-long.length);
    const bins=new Map();
    for(const w of relevant){
      if(long.includes(w))continue;
      const bin=Math.max(0,Math.min(limit-long.length-1,Math.floor((w.from-track.start)/span)));
      const prior=bins.get(bin);
      if(!prior)bins.set(bin,{...w});
      else {
        prior.to=Math.max(prior.to,w.to);
        prior.floor=Math.min(prior.floor,w.floor);
      }
    }
    relevant=[...long,...bins.values()].sort((a,b)=>a.from-b.from);
  }
  const floors=relevant.map(w=>Math.min(idle,w.floor)),floor=floors[0];
  track.duck={windows:relevant.map(({from,to})=>[from,to]),attack:duckAttack,release:duckRelease,
    floor,origin:track.start,...(idle<1&&{idle}),...(floors.some(n=>n!==floor)&&{floors})};
}

// Estimate the balance only where speech is active. All levels include the
// user's placement gain. Leave that gain and all underlying samples intact.
export async function voiceActivity(root,voices,ffmpeg=audioDecoder(),{signal,planning=false}={}) {
  const activity=new Map(),spans=[];
  for(const track of voices){
    signal?.throwIfAborted();
    let levels;
    try { levels=await readLevels(root,track,ffmpeg,signal); }
    catch(error) {
      // A draft can reserve a slot for a take that has yet to be recorded.
      // Playback still requires the source. Never hide a decoding failure.
      if(!planning || error.code!=='ENOENT' || error.syscall==='spawn '+ffmpeg)throw error;
      spans.push({from:track.start,to:track.start+track.duration,floor:1});
      continue;
    }
    // A pop at the microphone must not set the threshold for an entire take.
    const active=levels.filter(n=>n>=.001).sort((a,b)=>a-b);
    if(!active.length)continue;
    const reference=active[Math.floor((active.length-1)*.97)];
    const threshold=Math.max(.001,reference*.05);
    let start=null;
    for(let i=0;i<=levels.length;i++){
      if(i<levels.length&&levels[i]>=threshold){
        start??=i;
        const bin=Math.round(track.start*50)+i;
        activity.set(bin,(activity.get(bin)??0)+(levels[i]*track.gain)**2);
      }else if(start!==null){
        spans.push({from:track.start+start*.02,to:track.start+Math.min(track.duration,i*.02),floor:1});
        start=null;
      }
    }
  }
  return {phrases:combine(spans),activity};
}

async function speechWindows(root,voices,music,foley,ffmpeg) {
  const {phrases,activity}=await voiceActivity(root,voices,ffmpeg);
  const background=new Map(),effects=new Map(), referenceFx=new Map();
  if(phrases.length)for(const track of [...music,...foley]){
    if(!phrases.some(p=>p.from<track.start+track.duration&&p.to>track.start))continue;
    const levels=await readLevels(root,track,ffmpeg);
    const first=Math.round(track.start*50);
    const target=track.role==='foley'?effects:background;
    // Scaling down a generated sound must also scale its protected level.
    // Use unity as the reference for foley, and meter the real fader below.
    const control=target===effects?Math.max(1,track.gain):track.gain;
    for(let i=0;i<levels.length;i++)if(activity.has(first+i)){
      if(target===effects)referenceFx.set(first+i,(referenceFx.get(first+i)??0)+(levels[i]*control)**2);
      target.set(first+i,(target.get(first+i)??0)+(levels[i]*track.gain)**2);
    }
  }
  return { phrases,activity,background,effects,...protectSpeech(phrases,activity,background,referenceFx) };
}

export async function prepareDucking(root,tracks,ffmpeg,{priority=true,balance,location,stems=[]}={}){
  const music=tracks.filter(track=>track.role==='music'&&track.gain>0);
  const ambience=balance?.ambience ?? location;
  if(ambience)music.push(ambience);
  const foley=balance?.foley ? [balance.foley] : stems.filter(t=>t.role==='foley'&&t.gain>0);
  music.push(...stems.filter(t=>t.role==='ambience'&&t!==ambience));
  if(!music.length&&!foley.length)return;
  const voices=tracks.filter(track=>track.role==='narration'&&track.gain>0);
  const {phrases,activity,background,effects,bed,fx}=
    await speechWindows(root,priority?voices:[],music,foley,ffmpeg);
  const dips=[];
  for(const hit of balance?.attacks??[]){
    // Never extend a speech dip with a chain of clicks. Speech has priority.
    if (hit.floor>=.98 || phrases.some(p=>p.from<hit.at+.48 && p.to>hit.at-.44)) continue;
    dips.push({from:hit.at,to:hit.at+.045,floor:hit.floor});
  }
  const focus=combine(dips);
  // When the whole take is quiet, keep the bed lower between sentences too.
  // This avoids a large rebound while preserving the user's original faders.
  const speechLevels=phrases.filter(p=>p.floor<1).map(p=>p.floor).sort((a,b)=>a-b);
  const idle=Math.min(1,Math.max(.52,(speechLevels[Math.floor(speechLevels.length/2)]??1)/.3));
  // Stay within both the shared per-track limit and the filtergraph budget.
  const limit=Math.min(maxDuckWindows,Math.floor(760/(music.length+foley.length)));
  for(const track of music){
    const auto=track===balance?.music||track===ambience;
    const ranges=auto?[...bed,...focus].sort((a,b)=>a.from-b.from):bed;
    applyEnvelope(track,ranges,auto?idle:1,limit);
  }
  for(const track of foley)applyEnvelope(track,fx,1,limit);
  const speech=[],details=[];
  // Report the dip actually applied, including the distinct effects bus.
  // Measurements are estimates, not a second mastering or approval pass.
  for(const {from,to} of phrases){
    let voice=0, backing=0;
    let weakest;
    const start=Math.round(from*50),end=Math.round(to*50);
    let v=0,b=0,n=0;
    for(let i=start;i<end;i++){
      if((i-start)%10===0){v=0;b=0;n=0;}
      if(!activity.has(i)||!background.has(i)&&!effects.has(i))continue;
      const time=(i+.5)/50;
      voice+=activity.get(i);v+=activity.get(i);n++;
      for(const [group,power] of [[music,background.get(i)],[foley,effects.get(i)]]){
        if(!power)continue;
        const track=group.find(t=>t.start<=time&&time<t.start+t.duration);
        const mixed=power*duckGain(track?.duck,time)**2;
        backing+=mixed;b+=mixed;
      }
      if(n>=6 && b>0 && ((i-start)%10===9||i+1===end)){
        const marginDb=+(10*Math.log10(Math.max(1e-12,v/b))).toFixed(2);
        if(!weakest||marginDb<weakest.marginDb)weakest={from:(i-(i-start)%10)/50,to:(i+1)/50,marginDb};
      }
    }
    if(weakest && weakest.marginDb<6)details.push(weakest);
    if(backing>0)speech.push({from,to,marginDb:+(10*Math.log10(Math.max(1e-12,voice/backing))).toFixed(2)});
  }
  if(balance || location || phrases.length) return {
    studio:!!(balance || location), speech, ...(details.length&&{details}),
    accents:balance?.attacks.map(a=>a.at)??[], adjusted:dips.length,
    absent:balance?.attacks.filter(a=>a.relativeDb===null).length??0,
  };
}

// Both preview and encoder evaluate ramps on the unsliced project clock.
export function duckGain(duck,time){
  if(!duck)return 1;
  const idle=duck.idle??1;
  let gain=idle;
  for(const [i,[from,to]] of duck.windows.entries()){
    if(time<from-duck.attack)break;
    if(time<=to+duck.release){
      const depth=Math.max(0,Math.min(1,(time-from+duck.attack)/duck.attack,(to+duck.release-time)/duck.release));
      gain=Math.min(gain,idle-(idle-(duck.floors?.[i]??duck.floor))*(.5-.5*Math.cos(Math.PI*depth)));
    }
  }
  return gain;
}

export function duckFilter(track){
  if(!track.duck)return 'volume='+track.gain;
  const {windows,attack,release,floor,origin,floors}=track.duck;
  const idle=track.duck.idle??1;
  if(!Array.isArray(windows)||!windows.length||!Number.isFinite(idle)||idle<0||idle>1)throw new Error('音量包络无效。');
  if(floors!==undefined && (!Array.isArray(floors)||floors.length!==windows.length||
      !floors.every(n=>Number.isFinite(n)&&n>=0&&n<=1)))throw new Error('音量包络无效。');
  const ramps=windows.map(([from,to],i)=>
    (idle-(floors?.[i]??floor)).toFixed(5)+'*(0.5-0.5*cos(PI*max(0,min(1,min((t+'+(origin-from+attack).toFixed(6)+')/'+attack+',('+(to+release-origin).toFixed(6)+'-t)/'+release+')))))');
  // A balanced tree bounds parser depth even on a three-minute edit.
  function deepest(lo,hi){
    if(hi-lo===1)return ramps[lo];
    const mid=(lo+hi)>>1;
    return 'max('+deepest(lo,mid)+','+deepest(mid,hi)+')';
  }
  return "asetnsamples=n=480:p=0,volume='"+track.gain+"*("+idle+"-("+deepest(0,ramps.length)+"))':eval=frame";
}
