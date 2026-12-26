import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { link, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { Invalid } from './domain.mjs';
import { requestId } from './composition-files.mjs';
import { acousticPrograms } from './studio-acoustic.mjs';
import { renderStem } from './studio-stems.mjs';
import { buildScore } from './composition-score.mjs';
import { rendererPython } from './render.mjs';
export { soundEvents } from './composition-score.mjs';

const rate = 24000;
const exec=promisify(execFile);
const stemsScript=fileURLToPath(new URL('./sound-stems.py',import.meta.url));
const tone = (hz, time) => Math.sin(Math.PI * 2 * hz * time);
const accents = {
  accent: { length: .26, partials: [330, 661, 994], decay: 14 },
  shift: { length: .42, partials: [123, 173, 231], decay: 8 },
  resolve: { length: .68, partials: [262, 392, 525], decay: 6 },
};

export async function composeSound({ root, duration, bed = 'none', events = [] }) {
  if (!Number.isFinite(duration) || duration < 1 || duration > 180 ||
      !['none','warm','clear'].includes(bed) || !Array.isArray(events) || events.length > 40 ||
      events.some(event => !event || !Object.hasOwn(accents,event.kind) || !Number.isFinite(event.time) ||
        event.time < 0 || event.time >= duration) || bed === 'none' && events.length === 0)
    throw new Invalid('请提供 1–180 秒的声音设计、有效的配乐类型和片内音效时间点。');
  const count = Math.round(duration * rate);
  const samples = new Float32Array(count);
  if (bed !== 'none') {
    const chord = bed === 'warm' ? [130.81, 164.81, 196, 261.63] : [146.83, 220, 293.66, 440];
    for (let i = 0; i < count; i++) {
      const time = i / rate;
      const fade = Math.min(1, time / .7, (count - i) / (rate * .8));
      const beat = time % 1.6;
      const note = chord[Math.floor(time / 1.6) % chord.length];
      const pulse = Math.min(1, beat * 25) * Math.exp(-beat * 6);
      samples[i] = fade * (.014 * tone(chord[0] / 2,time) + .012 * tone(chord[2],time) + .028 * pulse * tone(note,time));
    }
  }
  for (const { time, kind } of events) {
    const { length, partials, decay } = accents[kind];
    const start = Math.round(time * rate);
    const end = Math.min(count, start + Math.round(length * rate));
    for (let i = start; i < end; i++) {
      const t = (i - start) / rate;
      const envelope = Math.min(1, t * 90, (end - i) / (rate * .08)) * Math.exp(-decay * t);
      samples[i] += .12 * envelope *
        (tone(partials[0],t) + .35 * tone(partials[1],t) + .15 * tone(partials[2],t));
    }
  }
  const wave = Buffer.alloc(44 + count * 2);
  wave.write('RIFF', 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(rate, 24);
  wave.writeUInt32LE(rate * 2, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(count * 2, 40);
  const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  const gain = peak > .7 ? .7 / peak : 1;
  for (let i = 0; i < count; i++) wave.writeInt16LE(Math.round(samples[i] * gain * 32767), 44 + i * 2);
  const id = requestId('score', 'v1', duration, bed, events);
  const path = join(root, id + '.wav');
  const temporary = join(root, randomUUID() + '.partial');
  await mkdir(root, { recursive: true, mode: 0o700 });
  try {
    await writeFile(temporary, wave, { flag: 'wx', mode: 0o600 });
    await link(temporary, path).catch(error => {
      if (error.code !== 'EEXIST') throw error;
    });
  } finally { await rm(temporary, {force:true}); }
  return { id, path };
}

export async function composeStems({root,python,duration,score,signal}){
  signal?.throwIfAborted();
  const plan=buildScore(duration,score);
  const {fps,frames,seed,events,samples,sampleRate}=plan;
  const native = new Set(['ambience']);
  if(events.some(e=>Object.hasOwn(acousticPrograms,e.kind))) native.add('music');
  const id=requestId('score-stems',native.has('music')?'v5':events.some(e=>native.has(e.role))?'v4':'v3',plan);
  await mkdir(root,{recursive:true,mode:0o700});
  const grouped=Object.groupBy(events.map(({cue,...event})=>event),event=>event.role);
  const records=await Promise.all(Object.entries(grouped).map(async([role,events])=>{
    const trackId=requestId('stem',role==='music'&&native.has(role)?'v5':native.has(role)?'v4':'v3',sampleRate,fps,frames,seed,role,events);
    const path=join(root,trackId+'.wav');
    const infoPath=join(root,trackId+'.json');
    const cached=await Promise.all([stat(path),readFile(infoPath,'utf8')]).then(([file,info])=>
      file.size===44+4*samples?JSON.parse(info):null,()=>null);
    return {role,id:trackId,path,infoPath,existing:cached};
  }));
  const missing=records.filter(record=>!record.existing).map(record=>record.role);
  const renderRoles=missing.filter(role=>!native.has(role));
  const pack=()=>({id,plan,rate:sampleRate,samples,tracks:records.map(({id,path,existing})=>({...existing,id,path}))});
  if(!missing.length)return pack();
  const scratch=await mkdtemp(join(root,'stems-'));
  const input=join(scratch,'score.json');
  try{
    let report=renderRoles.length?null:{rate:sampleRate,samples,stems:[]};
    if(renderRoles.length)await writeFile(input,JSON.stringify({...plan,renderRoles}),{mode:0o600});
    if(renderRoles.length)for(const executable of new Set([process.env.PIXELOOP_NUMPY_PYTHON,python,rendererPython(),'python3'].filter(Boolean))){
      try{
        const {stdout}=await exec(executable,[stemsScript,input,scratch],{signal,timeout:70_000,maxBuffer:64_000});
        report=JSON.parse(stdout);
        break;
      }catch(error){
        signal?.throwIfAborted();
        if(error.code!==42&&error.code!=='ENOENT')throw new Invalid('本地声音合成失败。');
      }
    }
    if(!report)throw new Invalid('找不到安装了 NumPy 的 Python。可设置 PIXELOOP_NUMPY_PYTHON，或使用现有的基础配乐。');
    if(report.rate!==sampleRate||report.samples!==samples)throw new Invalid('乐谱与音轨的采样时钟不一致。');
    for(const role of missing.filter(role=>native.has(role))){
      report.stems.push(await renderStem({role,events:grouped[role],output:join(scratch,role+'.wav'),
        rate:sampleRate,seed,samples,signal}));
    }
    signal?.throwIfAborted();
    for(const track of report.stems){
      const record=records.find(item=>item.role===track.role);
      const temporaryInfo=join(scratch,track.role+'.json');
      await writeFile(temporaryInfo,JSON.stringify(track),{mode:0o600});
      for(const [partial,final] of [[join(scratch,track.role+'.wav'),record.path],[temporaryInfo,record.infoPath]])
        await link(partial,final).catch(error=>{if(error.code!=='EEXIST')throw error;});
      record.existing=track;
    }
    return pack();
  }finally{await rm(scratch,{force:true,recursive:true});}
}

export function scoreAssets(tracks){
  const names={music:'原创配乐',ambience:'环境声',foley:'动作拟音'};
  return tracks.map(track=>({id:track.id,source:track.path,name:names[track.role]+'.wav'}));
}
