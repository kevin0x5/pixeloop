import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {writeFile} from 'node:fs/promises';
import {Invalid} from './domain.mjs';
const run=promisify(execFile);

// Only expand standalone quantities. Retain the on-screen spelling, user
// readings, significant zeros and ambiguous labels like product IDs.
const units=new Map(Object.entries({
  'km/h':'千米每小时','m/s²':'米每二次方秒','m/s':'米每秒','km':'千米','cm':'厘米','mm':'毫米',
  'm²':'平方米','m³':'立方米','m':'米','ms':'毫秒','s':'秒','μm':'微米','µm':'微米',
  'kHz':'千赫兹','Hz':'赫兹','MHz':'兆赫兹','GHz':'吉赫兹','°C':'摄氏度','℃':'摄氏度',
  'kg':'千克','g':'克','nm':'纳米','dB':'分贝','mL':'毫升','kW':'千瓦','W':'瓦'
}));
const digit='零一二三四五六七八九';
function readNumber(n){
  const [whole,decimal]=n.split('.');
  const chars=[...whole];
  let out='',zero=false;
  for(const [i,c] of chars.entries()){
    if(c==='0'){zero=true;continue;}
    if(out&&zero)out+=digit[0];
    zero=false;
    const power=chars.length-1-i;
    if(c!=='1'||power!==1||out)out+=digit[+c];
    out+=['','十','百','千'][power];
  }
  return (out||digit[0])+(decimal?'点'+[...decimal].map(d=>digit[+d]).join(''):'');
}

const quantity=new RegExp('(?<![a-zA-Z0-9_.,/+−-])([−-]?)(0|[1-9][0-9]{0,3})(\\.[0-9]{1,5})?[ \\t]*('+
  [...units.keys(),'%','％'].join('|')+')(?![\\p{Script=Latin}0-9_/²³^])','gu');
export function readQuantities(text){
  return text.replace(quantity,(all,sign,int,decimal,unit)=>{
    const value=readNumber(int+(decimal??''));
    const prefix=sign?units.get(unit)==='摄氏度'?'零下':'负':'';
    return prefix+(/[%％]/u.test(unit)?'百分之'+value:value+units.get(unit));
  });
}

// Local voice frontend only. The offline lexicon defaults standalone
// 长 to zhǎng, 量 to liàng and 调 to diào. Resolve by role, before TTS,
// without modifying cue text, imported tracks or user-specified readings.
const measuredUnit=/(?<![a-zA-Z0-9_.,/+−-])([−-]?)(0|[1-9]\d{0,3})(\.\d{1,5})?[ \t]*(公里|千米|厘米|毫米|微米|千克|公斤|毫克|毫升|分钟|小时|秒钟|毫秒|千瓦|摄氏度|元|克|升|米|秒|瓦|度|倍)(?![a-zA-Z0-9_/²³^])/gu;
const product=/(?<![\p{Script=Latin}\d_.,/×÷−+-])(?:[1-9]\d{0,3}|0)(?:\.\d{1,4})?(?:\s*[×÷]\s*(?:[1-9]\d{0,3}|0)(?:\.\d{1,4})?){1,3}/u;
const factors=new RegExp(product.source+'(?![\\p{Script=Latin}\\d._/×÷])','gu');
const measuredProduct=new RegExp('('+product.source+')[ \\t]*('+
  [...units.keys()].join('|')+')(?![\\p{Script=Latin}0-9_/²³^])','gu');
export function mandarinInput(text,explain=false){
  const reading=text.replace(/(?<![增生长成校局店队科班市院家组部师擅县处所站馆署船会团排营村镇厂])长(?=宽|短|度|方体|方形|乘(?:以)?宽|[×÷]宽|约?[零一二两三四五六七八九十百\d]+(?:点[零一二三四五六七八九\d]+)?(?:米|厘米|毫米|千米|公里))/gu,'常')
    .replace(/(?<=边|周|时|总|身|波|全|延|拉|变|更|最|多)长(?=为|是|[，。？！、：\s]|$)/gu,'常')
    .replace(/量一量/gu,'梁一梁')
    .replace(/(?<=先|请|再|来|去|要|测|^|[，。？！：\s])量(?=一下|出|取|好|直径|半径|常度|尺寸)/gu,'梁')
    .replace(/(?<![音声空语论曲情格色步])调(?=低|高|大|小|慢|快|成|至|到)/gu,'条')
    .replace(/(?<=常|宽|高|底|半径|直径)×(?=宽|高|长|半径|直径|底)/gu,'乘以')
    .replace(factors,token=>token.replace(/\d+(?:\.\d+)?/gu,readNumber).replace(/\s*×\s*/gu,'乘以').replace(/\s*÷\s*/gu,'除以'))
    .replace(measuredUnit,(_,sign,n,d,unit)=>(sign?unit==='摄氏度'?'零下':'负':'')+readNumber(n+(d??''))+unit);
  if(!explain)return reading;
  // Read a product with a trailing unit before the last number is expanded.
  return readQuantities(reading.replace(measuredProduct,(_,head,tail)=>head
    .replace(/\d+(?:\.\d+)?/gu,readNumber).replace(/\s*×\s*/gu,'乘以').replace(/\s*÷\s*/gu,'除以')+units.get(tail)));
}

// Small rate changes at synthesis time keep short questions, measurements
// and closing lines from inheriting the exact same cadence.
export function delivery(text,active,{closing=false,answer=false,linked=false}={}){
  const detail=/[零一二三四五六七八九十百千万\d]{2,}|赫兹|平方|摄氏度|百分之/u.test(text);
  const question=/[?？][”」]?$/u.test(text);
  const fast=question||/^(?:听|看|再试|换成|试试)/u.test(text);
  const length=text.replace(/[\s\p{P}]/gu,'').length;
  const pace=detail?1.018:question?1.082:closing?1.025:answer?1.04:
    linked?1.08:fast?1.088:length<7?1.036:length>17?1.052:1.063;
  return active==='mandarin'?pace:Math.round(172*pace/1.065);
}

const sr=24000,hop=240;
export function wave24k(pcm,channels=1){
  return pcmWave(pcm,sr,channels);
}
export function pcmWave(pcm,sampleRate,channels=1){
  const header=Buffer.alloc(44);
  header.write('RIFF');header.writeUInt32LE(pcm.length+36,4);header.write('WAVEfmt ',8);
  header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(channels,22);
  header.writeUInt32LE(sampleRate,24);header.writeUInt32LE(sampleRate*channels*2,28);
  header.writeUInt16LE(channels*2,32);header.writeUInt16LE(16,34);
  header.write('data',36);header.writeUInt32LE(pcm.length,40);
  return Buffer.concat([header,pcm]);
}

// Work only on newly synthesized speech. Keep soft consonants before and
// after voiced intervals. Contract excess dead air inside a phrase, leaving
// intentional pauses between cues and explicit ellipses alone.
export function phrasePcm(pcm,text){
  const samples=Math.floor(pcm.length/2);
  const rms=[];
  let peak=0;
  for(let i=0;i<samples;i+=hop){
    let sum=0;
    for(let j=i;j<Math.min(samples,i+hop);j++){
      const value=pcm.readInt16LE(j*2);
      sum+=value*value;peak=Math.max(peak,Math.abs(value));
    }
    rms.push(Math.sqrt(sum/hop));
  }
  const loud=Math.max(0,...rms);
  const threshold=Math.min(65,Math.max(3,loud*.009));
  const begin=rms.findIndex(v=>v>threshold),end=rms.findLastIndex(v=>v>threshold);
  if(begin<0||end<=begin)throw new Invalid('未检测到有效发声。请检查旁白文字或切换音色。');
  const active=rms.filter(v=>v>loud*.08).sort((a,b)=>a-b);
  const gain=Math.min(2,.93*32767/peak,Math.max(.68,3400/active[Math.floor(active.length*.65)]));
  const pauses=Array.from(text.matchAll(/[，、,。！？；;：:!?]/gu),m=>({
    fraction:m.index/Math.max(1,text.length-1),
    keep:/[。！？!?]/u.test(m[0])?32:/[；;：:]/u.test(m[0])?26:m[0]==='、'?15:20,
  }));
  // Never shorten a breath based just on the absolute size of a gap.
  // A short silent break within a number is different from the comma
  // between two quantities. Estimate position on voiced, not wall time.
  const spans=Array.from(text.matchAll(/[零〇一二两三四五六七八九十百千万\d]+(?:点[零一二三四五六七八九\d]+)?(?:公斤|千克|厘米|毫米|分钟|千米|公里|元|米|秒|克|倍|度)?/gu))
    .filter(m=>m[0].length>=2).map(m=>[m.index+.45,m.index+m[0].length-.45]);
  const voiced=rms.reduce((s,v)=>s+Number(v>threshold),0);
  let said=0;
  const slices=[];
  let start=Math.max(0,begin-5),gap=0;
  if(!/…|\.{3}/u.test(text)){
    for(let i=begin;i<=end;i++){
      if(rms[i]<=threshold){gap++;continue;}
      const pos=said/voiced*text.length;
      const numberGap=gap>=18&&gap<=65&&spans.some(([l,r])=>pos>=l&&pos<=r)&&
        !pauses.some(p=>p.fraction<1&&Math.abs(p.fraction-said/voiced)<.13);
      said++;
      if(numberGap||gap>=36&&gap<=130){
        const at=(i-gap/2-begin)/(end-begin);
        const pause=pauses.filter(p=>p.fraction<1&&Math.abs(p.fraction-at)<.17)
          .sort((a,b)=>Math.abs(a.fraction-at)-Math.abs(b.fraction-at))[0];
        const keep=numberGap?10:Math.min(gap-2,(pause?.keep??20)+Math.round((gap-36)*.06));
        const l=i-gap+Math.ceil(keep*.54);
        slices.push([start,l]);
        start=l+gap-keep;
      }
      gap=0;
    }
  }
  slices.push([start,end+10]);
  const parts=slices.map(([a,b])=>{
    const part=Buffer.from(pcm.subarray(a*hop*2,b*hop*2));
    const len=part.length/2;
    for(let i=0;i<len;i++){
      const env=Math.min(1,i/96,(len-i-1)/96);
      part.writeInt16LE(Math.round(part.readInt16LE(i*2)*gain*env),i*2);
    }
    return part;
  });
  return Buffer.concat(parts);
}

export async function finishPhrase(ffmpeg,source,path,text,signal){
  const {stdout}=await run(ffmpeg,['-nostdin','-v','error','-protocol_whitelist','file,pipe',
    '-i',source,'-vn','-ac','1','-ar',String(sr),'-f','s16le','pipe:1'],
    {signal,timeout:30000,encoding:'buffer',maxBuffer:24*1024*1024});
  const pcm=phrasePcm(stdout,text);
  await writeFile(path,wave24k(pcm),{mode:0o600});
  return pcm.length/(2*sr);
}
