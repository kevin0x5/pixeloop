import { execFile } from 'node:child_process';
import { access, open, link, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { mandarinHome, mandarinLine, speechEngine } from './mandarin.mjs';
import { readQuantities, mandarinInput, delivery, finishPhrase } from './spoken-delivery.mjs';
import { SharedWork } from './shared-work.mjs';
import { Invalid } from './domain.mjs';
import { requestId } from './composition-files.mjs';

const run = promisify(execFile);
const defaultVoices = {
  zh: 'Tingting',
  yue: 'Sinji',
  en: 'Samantha',
  ja: 'Kyoko',
  ko: 'Yuna',
  fr: 'Thomas',
  de: 'Anna',
  es: 'Monica',
};
export const narrationLanguages = Object.keys(defaultVoices);
const languageError = `请选择支持的旁白语种：${narrationLanguages.join(' / ')}。`;

const systemVoiceNote='macOS 系统声音仅用于个人非商业试听。公开分享或商用请换用本人录音或有相应授权的配音。';

// Delivery signals belong to the project brief, never the words being read aloud.
// This conservative check supplements explicit instructions to the authoring agent.
const channel='(?:微信)?(?:抖音|视频号|快手|小红书|哔哩哔哩|B站|TikTok|YouTube|Instagram|Reels)';
const publishChannel=new RegExp('(?:发(?:布)?(?:到|至|在|上|给)?|上传(?:到|至)?|投放(?:到)?|面向|用于|给|做(?:个|一条|一个|一支)?)\\s*'+channel+'|'+channel+'(?:上发|发布|口播|竖版|短片|短视频|科普|推广|宣传|广告)|\\b(?:for|to|on)\\s+(?:a\\s+)?'+channel+'\\b','iu');
const skipChannel=new RegExp('(?:不打算|不想|不会|不准|不要|无需|不|别|勿|禁止)\\s*(?:发(?:布)?|上传|投放|用|做|给)?(?:到|至|在|上|于)?\\s*'+channel,'giu');
const skipEnglish=new RegExp('\\b(?:not|never|no|without)\\s+(?:(?:post|upload|publish)(?:ing)?\\s+)?(?:it\\s+)?(?:(?:for|on|to)\\s+)?'+channel+'\\b','giu');
export function publicNarration(brief=''){
  const positive=String(brief??'').normalize('NFKC').replace(/\n桌面创作设置 [^\n]+/gu,'')
    .replace(skipChannel,' ').replace(skipEnglish,' ')
    .replace(/(?:不打算|不需要|不要|不用|不做|无需|不|非|禁止|别|勿)(?:用于|作|做|会)?(?:公开(?:分享|发布|传播)?|商用|商业|对外(?:发布|宣传|投放))/gu,' ')
    .replace(/\b(?:not|never|no|non)[ -]+(?:for\s+)?(?:commercial|public(?:ation)?|post(?:ing)?|publish(?:ing)?|upload(?:ing)?)\b/giu,' ');
  return publishChannel.test(positive)||/公开(?:发布|分享|传播|放映)|对外(?:发布|宣传|投放)|商用|商业(?:用途|推广|广告)|广告(?:片|投放)|品牌宣传片|带货视频|\b(?:publish(?:ing)?|public (?:release|sharing|screening)|commercial (?:use|campaign)|paid ad|ad campaign)\b/iu.test(positive);
}

export function narrationUsage(provider){
  if(provider==='macos')return {usageNote:systemVoiceNote};
  if(provider==='unknown')return {usageNote:'未记录旧旁白的来源，公开使用前请核实授权。'};
  return {usageNote:'公开使用前请核实音色和服务条款。'};
}

// Resolve once, before pronunciation planning, cache lookup or synthesis.
// A denied route must never cause a provider switch or a network request.
export function projectNarration({language,voice,provider,explain=false,requirements}){
  const [active]=voiceFor(language,voice,provider,explain);
  if(active==='macos'&&publicNarration(requirements))throw new Invalid(systemVoiceNote);
  return {language,voice,provider:active,explain};
}

export function narrationSources(assets,audio){
  const placed=new Set(audio.filter(t=>t.gain!==0).map(t=>t.src));
  const providers=new Set();
  for(const a of assets??[]){
    if(!placed.has(a.path))continue;
    if(a.narration?.length)for(const line of a.narration)providers.add(line.provider??'unknown');
    else if(a.sceneSpeech)providers.add('unknown');
  }
  return providers.size?{narrationSources:[...providers].map(provider=>({provider,...narrationUsage(provider)}))}:{};
}

export function cuesForAsset({cues,tempos,provider},language){
  return cues.map(({start,end,text},index)=>({start,end,text,language,tempo:tempos?.[index],...(provider&&{provider})}));
}
const acronym = /(?<![\p{Script=Latin}\p{N}_])(?:ai|ａｉ)(?![\p{Script=Latin}\p{N}_])/giu;
const brand = /(?<![\p{Script=Latin}\p{N}_])pixeloop(?![\p{Script=Latin}\p{N}_])/giu;
const pinyinContext = /(?:拼音(?:中|里)?|韵母)\s*的?\s*[「『“"'‘（(]?\s*$/u;

const voiceCache = new Map();
const VOICE_CACHE_TTL_MS = 5 * 60_000;

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function listNarrationVoices(language = 'zh', signal) {
  if (!Object.hasOwn(defaultVoices, language)) throw new Invalid(languageError);
  const optional=language==='zh'&&mandarinHome()&&speechEngine(undefined,'zh',undefined,true)==='mandarin'?
    {shortMandarin:{provider:'mandarin',defaultVoice:'warm',voices:['warm','clear']}}:{};
  if (process.platform !== 'darwin') return { language, defaultVoice: null, voices: [],...optional };
  const cached = voiceCache.get(language);
  if (cached && Date.now() - cached.at < VOICE_CACHE_TTL_MS) return {...cached.value,...optional};
  const { stdout } = await run('/usr/bin/say', ['-v', '?'], { signal, timeout: 10_000 });
  const voices = Array.from(stdout.matchAll(/^(.+?)\s+([a-z]{2,3})[_-]([A-Za-z]{2,4})\s+#/gm))
    .filter(([, , prefix, region]) => language==='yue'?prefix==='yue'||prefix==='zh'&&['HK','MO'].includes(region.toUpperCase()):
      prefix===language||language==='zh'&&prefix==='yue')
    .map(([, name, prefix, region]) => ({ name: name.trim(), locale: `${prefix}-${region}` }));
  const defaultVoice = voices.find(voice => voice.name === defaultVoices[language])?.name ?? (language==='yue'?voices[0]?.name:null) ?? null;
  const value = { language, defaultVoice, voices, systemVoiceNote };
  voiceCache.set(language, { at: Date.now(), value });
  return {...value,...optional};
}

export function spokenText(text, language, pronunciations = [], explain=false, provider) {
  if (!Array.isArray(pronunciations) || pronunciations.length > 20)
    throw new Invalid('每句旁白最多支持 20 条读法。');
  const edits = pronunciations.map(entry => {
    const phrase = typeof entry?.phrase === 'string' ? entry.phrase.trim() : '';
    const spoken = typeof entry?.spoken === 'string' ? entry.spoken.trim() : '';
    const start = text.indexOf(phrase);
    if (!phrase || !spoken || spoken.length > 200 || start < 0 || text.indexOf(phrase, start + 1) >= 0)
      throw new Invalid('请用原句中唯一出现的词或短语指定读法。');
    return { start, end: start + phrase.length, spoken };
  });
  const overlaps = (start, end) => edits.some(edit => start < edit.end && end > edit.start);
  for (const match of text.matchAll(brand)) {
    const start = match.index;
    const end = start + match[0].length;
    if (!overlaps(start, end)) edits.push({ start, end, spoken: 'Pixel Loop' });
  }
  if (language === 'zh' || language === 'yue') {
    for (const match of text.matchAll(acronym)) {
      const start = match.index;
      const end = start + match[0].length;
      if (pinyinContext.test(text.slice(0, start)) || overlaps(start, end)) continue;
      // Tingting treats a bare AI as one syllable. The list separator splits the letter names.
      edits.push({ start, end, spoken: 'A、I' });
    }
  }
  const pronounce=fragment=>{
    const local=language==='zh'&&provider==='mandarin';
    if(local)return mandarinInput(fragment,explain);
    return explain&&language==='zh'?readQuantities(fragment):fragment;
  };
  let result = '';
  let position = 0;
  for (const { start, end, spoken } of edits.sort((left, right) => left.start - right.start)) {
    if (start < position) throw new Invalid('同一句旁白内指定的读法不能重叠。');
    result += pronounce(text.slice(position, start)) + spoken;
    position = end;
  }
  return result + pronounce(text.slice(position));
}

export function validateCues(duration, cues) {
  if (!Number.isFinite(duration) || duration < 1 || duration > 180 || !Array.isArray(cues) || !cues.length || cues.length > 60)
    throw new Invalid('旁白需要 1–180 秒的时长和 1–60 句时间标记。');
  let previous = 0;
  return cues.map((cue,index) => {
    const { text } = cue ?? {};
    let {start,end}=cue??{};
    if(Number.isFinite(start)&&start<previous&&previous-start<1e-7)start=previous;
    if(Number.isFinite(end)&&end>duration&&end-duration<1e-7)end=duration;
    const line = typeof text === 'string' ? text.trim() : '';
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < previous || end > duration || end - start < 0.2-1e-7 || !line || line.length > 600)
      throw new Invalid('第'+(index+1)+'句旁白无效。时间段须按顺序且互不重叠，从 '+previous+' 秒或之后开始，至少 0.2 秒，在 '+duration+' 秒内结束，文案须在 1–600 字内。');
    previous = end;
    return { start, end, text: line };
  });
}

async function installedVoice(language,voice,signal){
  if (!Object.hasOwn(defaultVoices, language)) throw new Invalid(languageError);
  if (language==='yue' || !['zh','en'].includes(language) || voice !== defaultVoices[language]) {
    const catalog = await listNarrationVoices(language, signal);
    if (!voice || voice === defaultVoices[language]) {
      const preferred = catalog.voices.find(entry => entry.name === defaultVoices[language])?.name ?? catalog.defaultVoice ?? catalog.voices[0]?.name;
      if (preferred) return preferred;
    }
    if (!catalog.voices.some(entry => entry.name === voice))
      throw new Invalid('该音色在这台设备上不可用，或与选择的语言不符。请重新选择本机音色。');
  }
  return voice;
}

const edgeVoices = {
  zh: 'zh-CN-XiaoxiaoNeural',
  yue: 'zh-HK-HiuGaaiNeural',
  en: 'en-US-JennyNeural',
  ja: 'ja-JP-NanamiNeural',
  ko: 'ko-KR-SunHiNeural',
  fr: 'fr-FR-DeniseNeural',
  de: 'de-DE-KatjaNeural',
  es: 'es-ES-ElviraNeural',
};
const httpTtsDefaultVoice = () => process.env.PIXELOOP_TTS_VOICE ?? 'default';

const kokoroVoices = {
  zh: 'zf_xiaoxiao',
  yue: 'zf_xiaoxiao',
  en: 'af_heart',
  ja: 'jf_alpha',
  ko: 'af_bella',
  fr: 'ff_siwis',
  de: 'af_heart',
  es: 'ef_dora',
};

function localVoiceServer(value) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function automaticVoiceProvider(env = process.env, platform = process.platform) {
  if (localVoiceServer(env.PIXELOOP_KOKORO_URL)) return 'kokoro';
  if (localVoiceServer(env.PIXELOOP_COSYVOICE_URL)) return 'cosyvoice';
  if (env.PIXELOOP_PIPER_MODEL) return 'piper';
  return platform === 'darwin' ? 'macos' : 'unavailable';
}

export function resolveTtsProvider(requested) {
  const mode = (requested ?? process.env.PIXELOOP_TTS_PROVIDER ?? 'auto').toLowerCase();
  if (mode === 'mandarin')return speechEngine(mode,'zh');
  if (mode === 'kokoro') return 'kokoro';
  if (mode === 'piper') {
    if (!process.env.PIXELOOP_PIPER_MODEL) throw new Invalid('已选择 Piper 本地神经语音，请先配置 PIXELOOP_PIPER_MODEL 指向 .onnx 音色模型。');
    return 'piper';
  }
  if (mode === 'cosyvoice') {
    if (!process.env.PIXELOOP_COSYVOICE_URL) throw new Invalid('已选择 CosyVoice 本地神经语音，请先配置 PIXELOOP_COSYVOICE_URL。');
    return 'cosyvoice';
  }
  if (mode === 'http-tts') {
    if (!process.env.PIXELOOP_TTS_API_KEY || !process.env.PIXELOOP_TTS_ENDPOINT) {
      throw new Invalid('已选择外部 HTTP 语音合成，请先配置 PIXELOOP_TTS_ENDPOINT 与 PIXELOOP_TTS_API_KEY。');
    }
    return 'http-tts';
  }
  if (mode === 'edge') return 'edge';
  if (mode === 'macos') return 'macos';
  if (mode !== 'auto') throw new Invalid('无法识别配音方式，请检查 PIXELOOP_TTS_PROVIDER。');
  const local = automaticVoiceProvider();
  if (local === 'unavailable') {
    throw new Invalid('没有可用的本地旁白引擎。请配置本地语音，或通过 PIXELOOP_TTS_PROVIDER 明确选择在线服务。');
  }
  return local;
}

export async function detectTtsCapabilities(signal) {
  const checkBin = async bin => {
    try { await run('which', [bin], { signal, timeout: 3000 }); return true; } catch { return false; }
  };
  const [hasPiper, hasEdgeTts] = await Promise.all([
    checkBin(process.env.PIXELOOP_PIPER_BIN ?? 'piper'),
    checkBin(process.env.PIXELOOP_EDGE_TTS ?? 'edge-tts'),
  ]);
  let active = 'unavailable';
  try { active = resolveTtsProvider(); } catch { /* Keep other checks usable during setup. */ }
  const providers = {
    mandarin: { configured: Boolean(mandarinHome()) },
    kokoro: { configured: Boolean(process.env.PIXELOOP_KOKORO_URL) },
    piper: { configured: Boolean(hasPiper && process.env.PIXELOOP_PIPER_MODEL), binary: hasPiper },
    cosyvoice: { configured: Boolean(process.env.PIXELOOP_COSYVOICE_URL) },
    'http-tts': { configured: Boolean(process.env.PIXELOOP_TTS_ENDPOINT && process.env.PIXELOOP_TTS_API_KEY) },
    edge: { configured: hasEdgeTts },
    macos: { configured: process.platform === 'darwin', ...narrationUsage('macos') },
  };
  const shortMandarin=providers.mandarin.configured&&speechEngine(undefined,'zh',undefined,true)==='mandarin'?'mandarin':active;
  return { active, shortMandarin, neuralReady: active !== 'macos' && Boolean(providers[active]?.configured), providers };
}

function assertSafeTtsUrl(raw, label) {
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Invalid(`${label} 不是有效的 URL。`); }
  if (parsed.username || parsed.password) throw new Invalid('请通过密钥配置认证，不要将凭据写入语音服务地址。');
  const isLoopback = localVoiceServer(raw);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Invalid(`${label} 仅允许使用 HTTPS 或本机回环地址。`);
  }
  return raw.replace(/\/+$/, '');
}

async function synthesizeExternal({ provider, text, voice, language, temp, signal }) {
  if (provider === 'kokoro') {
    const endpoint = assertSafeTtsUrl(process.env.PIXELOOP_KOKORO_URL ?? 'http://127.0.0.1:8880/v1/audio/speech', 'PIXELOOP_KOKORO_URL');
    const selected = voice && /^[a-z]{2}_/.test(voice) ? voice : kokoroVoices[language] ?? kokoroVoices.zh;
    const res = await fetch(endpoint, {
      redirect: 'error',
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', ...(process.env.PIXELOOP_KOKORO_API_KEY ? { Authorization: `Bearer ${process.env.PIXELOOP_KOKORO_API_KEY}` } : {}) },
      body: JSON.stringify({ model: process.env.PIXELOOP_KOKORO_MODEL ?? 'kokoro', input: text, voice: selected, response_format: 'mp3' }),
    });
    if (!res.ok) throw new Error(`Kokoro 本地神经 TTS 请求失败（HTTP ${res.status}）。`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 128) throw new Error('Kokoro TTS 返回了空白音频。');
    await writeFile(temp, buf, { mode: 0o600 });
    return;
  }
  if (provider === 'piper') {
    const bin = process.env.PIXELOOP_PIPER_BIN ?? 'piper';
    const model = process.env.PIXELOOP_PIPER_MODEL;
    const { spawn } = await import('node:child_process');
    await new Promise((resolve, reject) => {
      const p = spawn(bin, ['--model', model, '--output_file', temp], { signal, stdio: ['pipe', 'ignore', 'pipe'] });
      let err = '';
      p.stderr.on('data', d => { err += d; });
      p.on('error', reject);
      p.on('close', code => code === 0 ? resolve() : reject(new Error(err || `Piper TTS 退出码 ${code}`)));
      p.stdin.end(text + '\n');
    });
    return;
  }
  if (provider === 'cosyvoice') {
    const endpoint = assertSafeTtsUrl(process.env.PIXELOOP_COSYVOICE_URL, 'PIXELOOP_COSYVOICE_URL');
    const res = await fetch(endpoint, {
      redirect: 'error',
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, spk_id: voice || process.env.PIXELOOP_COSYVOICE_SPEAKER || '中文女', language }),
    });
    if (!res.ok) throw new Error(`CosyVoice 本地神经 TTS 请求失败（HTTP ${res.status}）。`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 128) throw new Error('CosyVoice 返回了空白音频。');
    await writeFile(temp, buf, { mode: 0o600 });
    return;
  }
  if (provider === 'edge') {
    const selected = voice && /^[a-z]{2}-[A-Z]{2}-/.test(voice) ? voice : edgeVoices[language] ?? edgeVoices.zh;
    await run(process.env.PIXELOOP_EDGE_TTS ?? 'edge-tts', ['--voice', selected, '--text', text, '--write-media', temp], { signal, timeout: 45_000 });
    return;
  }
  if (provider === 'http-tts') {
    const endpoint = assertSafeTtsUrl(process.env.PIXELOOP_TTS_ENDPOINT, 'PIXELOOP_TTS_ENDPOINT');
    const key = process.env.PIXELOOP_TTS_API_KEY;
    const model = process.env.PIXELOOP_TTS_MODEL ?? 'tts-standard';
    const selected = voice && !Object.values(defaultVoices).includes(voice) ? voice : httpTtsDefaultVoice();
    const res = await fetch(endpoint, {
      redirect: 'error',
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, voice: selected, input: text, response_format: 'mp3' }),
    });
    if (!res.ok) throw new Error(`外部 TTS 请求失败（HTTP ${res.status}）。`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 128) throw new Error('外部 TTS 返回了空白音频。');
    await writeFile(temp, buf, { mode: 0o600 });
  }
}

const dryLines = new SharedWork();

function voiceConfig(provider){
  const env=process.env;
  switch(provider){
    case 'mandarin': return ['zh-v2',mandarinHome()];
    case 'kokoro': return [env.PIXELOOP_KOKORO_URL,env.PIXELOOP_KOKORO_MODEL];
    case 'piper': return [env.PIXELOOP_PIPER_MODEL];
    case 'cosyvoice': return [env.PIXELOOP_COSYVOICE_URL,env.PIXELOOP_COSYVOICE_SPEAKER];
    case 'http-tts': return [env.PIXELOOP_TTS_ENDPOINT,env.PIXELOOP_TTS_MODEL,httpTtsDefaultVoice()];
    default: return [];
  }
}

// Admit all local model requests together, but bound the subprocesses
// when a whole batch of WAVs becomes ready at the same time.
const audioWaiters=[];
let audioActive=0;
async function audioSlot(signal,fn){
  if(audioActive<3)audioActive++;
  else await new Promise(resolve=>audioWaiters.push(resolve));
  try{signal?.throwIfAborted();return await fn();}
  finally{if(audioWaiters.length)audioWaiters.shift()();else audioActive--;}
}

function cadence(lines,index){
  const previous=lines[index-1];
  return {closing:!!previous&&index===lines.length-1,
    answer:!!previous&&/[?？][”」]?$/u.test(previous.text),
    linked:!!previous&&/[、，,；;：:]$/u.test(previous.text)&&lines[index].start-previous.end<.4};
}

// Only for Pixeloop's own mono PCM cache. Reject truncated waves and
// fall back to the normal media probe for other container layouts.
async function cachedPcmSeconds(path,signal){
  signal.throwIfAborted();
  const file=await open(path,'r');
  try{
    const header=Buffer.alloc(44);
    const {bytesRead}=await file.read(header,0,44,0);
    if(bytesRead<44)return 0;
    if(header.toString('ascii',0,4)!=='RIFF'||header.toString('ascii',8,16)!=='WAVEfmt '||
      header.toString('ascii',36,40)!=='data'||header.readUInt32LE(16)!==16||
      header.readUInt16LE(20)!==1||header.readUInt16LE(22)!==1||
      header.readUInt32LE(24)!==24000||header.readUInt32LE(28)!==48000||
      header.readUInt16LE(32)!==2||header.readUInt16LE(34)!==16)return null;
    const n=header.readUInt32LE(40);
    return n%2===0&&header.readUInt32LE(4)===n+36&&(await file.stat()).size===n+44?n/48000:0;
  }finally{await file.close();}
}

async function measuredLine(ffprobe,file,signal){
  try{
    const {stdout}=await run(ffprobe,['-v','error','-select_streams','a:0','-show_entries',
      'stream=index:format=duration','-of','json',file],{signal,timeout:30_000});
    const probe=JSON.parse(stdout),seconds=Number(probe.format?.duration);
    return probe.streams?.length&&Number.isFinite(seconds)&&seconds>0?seconds:0;
  }catch(error){
    signal.throwIfAborted();
    // A damaged cached media file may be rebuilt. A missing or interrupted
    // probe is an environment error and must not trigger paid synthesis.
    if(error.code===1&&/Invalid data|End of file|moov atom not found/i.test(error.stderr??''))return 0;
    throw error;
  }
}

export async function dryNarration({root,ffprobe,ffmpeg='ffmpeg',text,voice,language,provider,signal,explain=false,context}){
  const active = resolveTtsProvider(speechEngine(provider,language,voice,explain));
  const shape=language==='zh'&&(active==='mandarin'||explain&&active==='macos');
  const rate=shape?delivery(text,active,context):language==='yue'?'178':'213';
  const directory=join(root,'dry');
  const ext = shape?'wav':active === 'macos' ? 'aiff' : active === 'piper' ? 'wav' : 'mp3';
  const id=requestId('spoken', shape?'spoken-zh-3-'+active:active === 'macos' ? 'voice-pcm-v1' : `voice-${active}-v1`, voice, language, rate, text,...voiceConfig(active));
  await mkdir(directory,{recursive:true,mode:0o700});
  const path=join(directory,`${id}.${ext}`);
  return dryLines.run(JSON.stringify([path,ffprobe]),signal,async signal=>{
    const opts={signal,timeout:30_000};
    if(await access(path).then(()=>true,error=>{if(error.code==='ENOENT')return false;throw error;})){
      const seconds=await audioSlot(signal,async()=>
        (shape?await cachedPcmSeconds(path,signal):null)??measuredLine(ffprobe,path,signal));
      if(seconds)return {path,seconds,provider:active};
    }
    const scratch=await mkdtemp(join(directory,'voice-'));
    try{
      const temp=join(scratch,`line.${ext}`);
      const source=shape?join(scratch,active==='macos'?'in.aiff':'in.wav'):temp;
      if(active==='macos'){
        await run('/usr/bin/say',['-v',voice,'-r',String(rate),'-o',source,'--',text],opts);
      }else if(active==='mandarin'){
        await mandarinLine({text,voice,rate,temp:source,signal});
      }else{
        await synthesizeExternal({provider:active,text,voice,language,temp,signal});
      }
      const seconds=await audioSlot(signal,async()=>{
        if(shape)return finishPhrase(ffmpeg,source,temp,text,signal);
        signal.throwIfAborted();
        return measuredLine(ffprobe,temp,signal);
      });
      if(!seconds)throw new Error('旁白没有生成有效音频。请检查当前声音是否可用，或更换声音后重试。');
      signal.throwIfAborted();
      await rename(temp,path);
      return {path,seconds,provider:active};
    }finally{await rm(scratch,{recursive:true,force:true});}
  });
}

function voiceFor(language,voice,provider,explain){
  const active=resolveTtsProvider(speechEngine(provider,language,voice,explain));
  return [active,voice??(active==='mandarin'?'warm':defaultVoices[language])];
}

// Plan an optional first cut from actual dry takes, before shots are locked.
// Use integer frames, keep consonant tails and leave longer gaps at questions.
// Neither a timecoded script nor an imported recording is changed here.
export function measuredCuts(lines,duration,fps){
  if(!Number.isInteger(fps)||fps<1||fps>120||!Number.isFinite(duration)||lines.length<2||
     !lines.every(l=>Number.isFinite(l.naturalSeconds)&&l.naturalSeconds>0))return;
  const frames=Math.floor(fps*duration+1e-7);
  const speech=lines.map(l=>Math.max(Math.ceil(.2*fps),Math.ceil((l.naturalSeconds+.008)*fps)));
  const pause=lines.map(({text},i)=>i===lines.length-1 ? .42:/[？?][”」]?$/u.test(text) ? .36:
    /[,，、：:；;]$/u.test(text) ? .12:.24);
  const lead=Math.round(.06*fps);
  const available=frames-lead-speech.reduce((a,b)=>a+b,0);
  const minimum=lines.length*Math.ceil(.08*fps);
  if(available<minimum)return {needMoreSeconds:+((minimum-available)/fps).toFixed(3)};
  const total=pause.reduce((a,b)=>a+b,0);
  const rest=Math.min(available-minimum,Math.round(total*fps*1.6));
  let frame=lead,portion=0;
  const windows=speech.map((length,i)=>{
    const startFrame=frame,endFrame=frame+length;
    const used=Math.round(rest*portion/total);
    portion+=pause[i];
    frame=endFrame+Math.ceil(.08*fps)+Math.round(rest*portion/total)-used;
    return {startFrame,endFrame,start:startFrame/fps,end:endFrame/fps};
  });
  return {fps,windows,freeTailFrames:frames-frame};
}

// Original, unlocked narration only. Keep supplied timecodes out of this
// path. Rebind facts by cue, never by matching potentially repeated words.
export function placeSpokenLines(cues,references,clock,duration){
  if(clock?.windows?.length!==cues.length)throw new Invalid('请提供可容纳完整口播的时长。');
  const placed=cues.map((cue,i)=>{
    const {start,end}=clock.windows[i];
    return {...cue,start,end};
  });
  validateCues(duration,placed);
  return {cues:placed,references:references.map(ref=>{
    const index=cues.findIndex(c=>c.start===ref.start&&c.end===ref.end);
    if(index<0)throw new Invalid('旁白中的数据未能对应到具体句子。');
    const {start,end}=placed[index];
    return {...ref,start,end};
  })};
}

export async function measureNarration({root,ffprobe,ffmpeg,duration,cues,language='zh',voice:preferred,provider,signal,explain=false,fps}){
  let [active,voice]=voiceFor(language,preferred,provider,explain);
  if(active==='macos'&&process.platform!=='darwin')throw new Invalid('当前旁白工具使用 macOS 系统语音。可配置 PIXELOOP_TTS_PROVIDER=edge 或 http-tts，或导入外部旁白音轨。');
  const lines=validateCues(duration,cues);
  if(active==='macos')voice=await installedVoice(language,voice,signal);
  const timing=await mapLimit(lines,active==='mandarin'?60:active==='macos'?4:1,async(line,index)=>{
    const text=spokenText(line.text,language,cues[index].pronunciations,explain,active);
    const {seconds}=await dryNarration({root,ffprobe,ffmpeg,text,voice,language,provider:active,signal,explain,context:cadence(lines,index)});
    const window=line.end-line.start;
    const crowded=explain&&seconds>window*1.12;
    return {...line,naturalSeconds:Number(seconds.toFixed(3)),requiredTempo:Number(Math.max(1,seconds/window).toFixed(3)),
      ...(crowded&&{extraSeconds:+(seconds-window).toFixed(3),advice:'留足自然时长或精简口播，保留数字、因果和适用条件。'})};
  });
  const clock=measuredCuts(timing,duration,fps);
  return {voice,language,provider:active,timing,...(clock&&{suggestedCut:clock})};
}

export async function narrateTracks(options){
  const lines=validateCues(options.duration,options.cues);
  const [active]=voiceFor(options.language??'zh',options.voice,options.provider,options.explain);
  // Never fan out a metered voice service. Keep local positions aligned
  // with the input even when some of the performances are already cached.
  return mapLimit(lines,active==='mandarin'?60:active==='macos'?3:1,async(line,index)=>{
    options.signal?.throwIfAborted();
    const span=line.end-line.start;
    return makeNarration({...options,duration:Math.max(1,span),
      cues:[{...options.cues[index],start:0,end:span}]},cadence(lines,index));
  });
}

export async function makeNarration({ root, ffmpeg, ffprobe, duration, cues, language = 'zh', voice:preferred, provider, signal, explain=false }, singleContext) {
  let [active,voice]=voiceFor(language,preferred,provider,explain);
  if (active === 'macos' && process.platform !== 'darwin') throw new Invalid('当前旁白工具使用 macOS 系统语音。可配置 PIXELOOP_TTS_PROVIDER=edge 或 http-tts，或导入外部旁白音轨。');
  const lines = validateCues(duration, cues);
  if(active==='macos')voice=await installedVoice(language,voice,signal);
  const speech = lines.map((line, index) => spokenText(line.text, language, cues[index].pronunciations, explain, active));
  const changed = speech.some((text, index) => text !== lines[index].text);
  const contexts=lines.map((_,index)=>singleContext??cadence(lines,index));
  const shaped=language==='zh'&&(active==='mandarin'||active==='macos'&&explain);
  const recipe=shaped?['spoken-zh-3',active,speech.map((text,i)=>delivery(text,active,contexts[i]))]:null;
  const id = requestId('narration', shaped?recipe:active === 'macos' ? 'pts-1' : `pts-${active}-1`, voice, duration, lines, ...(changed ? [speech] : []), ...(language==='yue'?['yue',178]:[]),...voiceConfig(active));
  await mkdir(root, { recursive: true, mode: 0o700 });
  const path = join(root, `${id}.m4a`);
  const timingPath=join(root,`${id}.timing.json`);
  if(await access(path).then(()=>true,()=>false)){
    const tempos=await readFile(timingPath,'utf8').then(JSON.parse).catch(error=>{if(error.code!=='ENOENT')throw error;});
    return {id,path,voice,provider:active,cues:lines,tempos};
  }

  const scratch = await mkdtemp(join(root, 'speech-'));
  const sources = [];
  const filters = [];
  const tempos = [];
  const opts = { signal, timeout: 30_000 };
  try {
    const synthesized = await mapLimit(lines, active==='mandarin'?60:active==='macos'?4:1, async (_line, index) =>
      dryNarration({ root, ffprobe, ffmpeg, text: speech[index], voice, language, provider: active, signal, explain, context:contexts[index] }));
    for (const [index, line] of lines.entries()) {
      const { path: file, seconds } = synthesized[index];
      const tempo = Math.max(1, seconds / (line.end - line.start));
      tempos.push(Math.round(tempo * 100) / 100);
      sources.push('-i', file);
      const tempoFilter=tempo===1&&explain?'':'atempo='+tempo.toFixed(5)+',';
      filters.push(`[${index}:a]aresample=48000,${tempoFilter}adelay=${Math.round(line.start * 1000)}:all=1[a${index}]`);
    }
    const mix = lines.map((_, index) => `[a${index}]`).join('');
    filters.push(`${mix}amix=inputs=${lines.length}:normalize=0,apad,asetpts=N/SR/TB[out]`);
    const result = join(scratch, 'narration.m4a');
    await audioSlot(signal,()=>run(ffmpeg, ['-nostdin', '-v', 'error', '-filter_complex_threads','1', ...sources, '-filter_complex', filters.join(';'), '-map', '[out]',
      '-t', String(duration), '-ac', '1', '-c:a', 'aac', '-b:a', '128k', result], opts));
    const { stdout } = await audioSlot(signal,()=>run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', result], opts));
    if (!Number.isFinite(Number(stdout)) || Math.abs(Number(stdout) - duration) > 0.1)
      throw new Error('合成旁白的长度与时间线不一致。');
    const timing=join(scratch,'timing.json');
    await writeFile(timing,JSON.stringify(tempos));
    await link(timing,timingPath).catch(error=>{if(error.code!=='EEXIST')throw error;});
    await link(result, path).catch(error => { if (error.code !== 'EEXIST') throw error; });
    return { id, path, voice, provider: active, cues: lines, tempos };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
