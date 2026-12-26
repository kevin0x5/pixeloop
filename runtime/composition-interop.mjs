import {sketchVersion} from './sketch-version.mjs';
import { timedScript } from './timed-script.mjs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalid, hash } from './domain.mjs';

function rationalTime(value, rate) {
  return { OTIO_SCHEMA: 'RationalTime.1', value, rate };
}

function timeRange(start, duration, rate) {
  return {
    OTIO_SCHEMA: 'TimeRange.1',
    start_time: rationalTime(start, rate),
    duration: rationalTime(duration, rate),
  };
}

// Exports a standard OpenTimelineIO (.otio) timeline for external NLE interoperability.
export function makeOtio(film, title = 'Pixeloop') {
  const fps = film.fps;
  const totalFrames = Math.round(film.duration * fps);
  const videoClips = film.scenePlan?.scenes?.length
    ? film.scenePlan.scenes.map(scene => ({
      OTIO_SCHEMA: 'Clip.2',
      name: scene.title || scene.id,
      source_range: timeRange(scene.startFrame, scene.frames, fps),
      media_reference: {
        OTIO_SCHEMA: 'ExternalReference.1',
        target_url: scene.asset ?? 'film.mp4',
        available_range: timeRange(0, totalFrames, fps),
      },
      metadata: {
        pixeloop: {
          sceneId: scene.id,
          layout: scene.layout,
          motion: scene.motion,
          transition: scene.link?.type ?? 'cut',
        },
      },
    }))
    : [{
      OTIO_SCHEMA: 'Clip.2',
      name: title,
      source_range: timeRange(0, totalFrames, fps),
      media_reference: {
        OTIO_SCHEMA: 'ExternalReference.1',
        target_url: 'film.mp4',
        available_range: timeRange(0, totalFrames, fps),
      },
    }];

  const markers = (film.captionChecks?.cues ?? []).map((cue, index) => ({
    OTIO_SCHEMA: 'Marker.2',
    name: cue.text.slice(0, 80),
    color: 'CYAN',
    marked_range: timeRange(
      Math.round(cue.start * fps),
      Math.max(1, Math.round((cue.end - cue.start) * fps)),
      fps,
    ),
    metadata: { pixeloop: { captionIndex: index, text: cue.text } },
  }));

  const audioTracks = (film.audio ?? []).map((track, idx) => {
    const startFrames = Math.round(track.start * fps);
    const durFrames = Math.max(1, Math.round(track.duration * fps));
    const offsetFrames = Math.round((track.offset ?? 0) * fps);
    const children = [];
    if (startFrames > 0) {
      children.push({
        OTIO_SCHEMA: 'Gap.1',
        source_range: timeRange(0, startFrames, fps),
      });
    }
    children.push({
      OTIO_SCHEMA: 'Clip.2',
      name: track.id ?? track.role ?? `Audio ${idx + 1}`,
      source_range: timeRange(offsetFrames, durFrames, fps),
      media_reference: {
        OTIO_SCHEMA: 'ExternalReference.1',
        target_url: track.src,
        available_range: timeRange(0, offsetFrames + durFrames, fps),
      },
      metadata: { pixeloop: { role: track.role ?? 'audio', gain: track.gain ?? 1 } },
    });
    return {
      OTIO_SCHEMA: 'Track.1',
      name: `Audio ${idx + 1} (${track.role ?? 'mix'})`,
      kind: 'Audio',
      children,
    };
  });

  return JSON.stringify({
    OTIO_SCHEMA: 'Timeline.1',
    name: title,
    global_start_time: rationalTime(0, fps),
    tracks: {
      OTIO_SCHEMA: 'Stack.1',
      name: 'tracks',
      children: [
        {
          OTIO_SCHEMA: 'Track.1',
          name: 'Video 1',
          kind: 'Video',
          children: videoClips,
          markers,
        },
        ...audioTracks,
      ],
    },
    metadata: {
      pixeloop: {
        width: film.width,
        height: film.height,
        fps,
        duration: film.duration,
      },
    },
  }, null, 2) + '\n';
}

// Parses structured Markdown shot-list scripts into Pixeloop project seeds
// (title, palette, shots, brief).
// The desktop previews a file before creating a project. Keep preview and import
// on the same parser, and never interpret ordinary script lines as executable markup.
export function identifyImport(content,filename=''){
  if(typeof content!=='string'||!content.trim())throw new Invalid('这个文件是空的，请换一个文件。');
  const text=content.trim().replace(/\r\n?/g,'\n');
  if(text.includes('\u0000')||text.includes('\uFFFD'))throw new Invalid('读不到文字，请用 UTF-8 文本文件再试。');
  const file=typeof filename==='string'?filename.split(/[/\\]/).at(-1):'';
  const ext=file.split('.').at(-1)?.toLowerCase();
  const name=file.replace(/\.[^.]+$/,'').trim().slice(0,80);
  if(ext==='srt'||/^(?:\d+\s*\n)?\d{1,2}:\d\d:\d\d[,.]\d+\s*-->/u.test(text)){
    const script=timedScript(text);
    return {kind:'subtitles',title:name||'字幕分镜',label:'SRT 字幕',shots:script.scenes.length,duration:script.duration,
      detail:script.count+' 条字幕，'+Number(script.duration.toFixed(3))+' 秒',content:text};
  }
  if(text.length>64000&&['txt','md'].includes(ext))throw new Invalid('剧本太长，请分成几个文件再导入。');
  if(ext==='json'||/^\s*(?:\{|\[\s*\{)/.test(text)){
    let pkg;
    try{pkg=JSON.parse(text);}catch{throw new Invalid('模板内容不完整，请重新选择 Pixeloop 导出的模板文件。');}
    if(pkg?.schema!=='pixeloop-template/v1'||typeof pkg.name!=='string'||!pkg.name.trim()||
        !(Array.isArray(pkg.scenes)&&pkg.scenes.length||typeof pkg.html==='string'&&pkg.html.trim()))
      throw new Invalid('无法识别这个模板，请选择从 Pixeloop 导出的模板文件。');
    return {kind:'template',title:pkg.name.trim().slice(0,80),content:pkg,label:'Pixeloop 模板',
      detail:'用这个模板新建一份可编辑的作品',executable:!(Array.isArray(pkg.scenes)&&pkg.scenes.length)};
  }
  if(!['txt','md'].includes(ext)&&(/^(?:<!doctype\s+html\b|<html\b)/i.test(text)||['htm','html'].includes(ext))){
    if(!/<(?:html|body|svg|script|canvas|main|div|video|section)\b/i.test(text))
      throw new Invalid('没有找到动画内容，请选择包含完整画面的网页文件。');
    const movie=adaptHtmlTimeline(text);
    if(Buffer.byteLength(movie.html)>2_097_152)throw new Invalid('网页动画过大，请选取小于 2 MB 的单个网页。');
    const title=text.match(/<title[^>]*>([^<]{1,80})<\/title>/i)?.[1]?.trim()||name||'网页动画';
    return {kind:'html-timeline',title,content:text,label:'网页动画',executable:true,
      detail:`生成 ${movie.duration} 秒的可预览动画`};
  }
  if(/^\s*</.test(text))throw new Invalid('网页动画请用 .html 文件导入，剧本请用纯文字。');
  const parsed=parseMarkdownScript(text);
  const heading=text.match(/^#\s+(.+)$/m)?.[1]?.trim();
  let shots=parsed.shots;
  let script=text;
  if(!shots.length){
    const lines=text.split('\n').map(s=>s.trim()).filter(s=>s&&!/^#\s+/.test(s))
      .map(s=>s.replace(/^(?:[-*]\s+|#{2,4}\s+|\d+[、.]\s*)/,'').trim()).filter(Boolean);
    if(!lines.length)throw new Invalid('剧本里只有标题，再写一行想拍的画面吧。');
    if(lines.length>60||lines.some(s=>s.length>80))
      throw new Invalid('一行写一个镜头，每行最多 80 个字符，最多 60 行。长文可以在「新创作」里作为资料添加。');
    script=lines.map((s,i)=>`### 镜头 ${i+1} (${i*3}-${i*3+3}s): ${s}`).join('\n');
    shots=parseMarkdownScript(script).shots;
  }
  const seconds=shots.reduce((sum,s)=>sum+s.seconds,0);
  if(shots.length>60||seconds>180||seconds<1)throw new Invalid('请分成几份剧本，每份最多 60 个镜头、180 秒。');
  const title=(heading||name||shots[0].title).slice(0,80);
  if(!heading||!parsed.shots.length)script='# '+title+'\n'+script;
  return {kind:'markdown-script',title,content:script,label:'分镜草稿',detail:
    `生成 ${shots.length} 个镜头，共 ${seconds} 秒`,shots:shots.length,duration:seconds};
}


export function parseMarkdownScript(markdown) {
  if (typeof markdown !== 'string' || !markdown.trim() || markdown.length > 64_000) {
    throw new Invalid('请提供有效的 Markdown 剧本内容（不超过 64 KB）。');
  }
  const text = markdown.replace(/\r\n?/g, '\n');
  const titleMatch = text.match(/^#\s+(.+)$/m);
  const title = (titleMatch?.[1] ?? 'Markdown 剧本导入工程').trim().slice(0, 80);

  // Extract hex colors (surface / accent / text candidates)
  const hexes = [...new Set([...text.matchAll(/#([0-9a-fA-F]{6})\b/g)].map(m => '#' + m[1].toLowerCase()))];
  const palette = hexes.length >= 3
    ? { surface: hexes[0], text: hexes[1], accent: hexes[2] }
    : hexes.length === 2
      ? { surface: hexes[0], text: '#f4f6f8', accent: hexes[1] }
      : undefined;

  // Parse shot headings or bulleted timecoded beats: e.g. "### Shot 1 (0.0-3.0s): Hook" or "- 0:00–0:03 Hook: ..."
  const shots = [];
  const headingPattern = /^#{2,4}\s+(?:Shot|Scene|镜头)\s*\d*[^\n]*?(\d+(?:\.\d+)?)\s*[-–—~]\s*(\d+(?:\.\d+)?)\s*s?\)?[^\n]*?[:：\-–]?\s*(.*)$/gmi;
  for (const m of text.matchAll(headingPattern)) {
    const start = Number(m[1]), end = Number(m[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && end - start <= 60) {
      const cleanTitle = (m[3] || '').replace(/^[)）\s:：\-–—]+/, '').trim();
      shots.push({
        id: `shot-${String(shots.length + 1).padStart(2, '0')}`,
        title: (cleanTitle || `镜头 ${shots.length + 1}`).slice(0, 80),
        seconds: Math.max(1, Math.round(end - start)),
        layout: shots.length === 0 ? 'title' : 'list',
      });
    }
  }
  if (!shots.length) {
    const linePattern = /^[-*]\s*(?:\*\*)?(?:Shot|Scene|镜头)?\s*\d*[\s:：]*\(?(\d+(?:\.\d+)?)\s*[-–—~]\s*(\d+(?:\.\d+)?)\s*s?\)?[\s:：\-–]*(.+)$/gmi;
    for (const m of text.matchAll(linePattern)) {
      const start = Number(m[1]), end = Number(m[2]);
      if (Number.isFinite(start) && Number.isFinite(end) && end > start && end - start <= 60) {
        shots.push({
          id: `shot-${String(shots.length + 1).padStart(2, '0')}`,
          title: m[3].replace(/\*\*/g, '').trim().slice(0, 80),
          seconds: Math.max(1, Math.round(end - start)),
          layout: shots.length === 0 ? 'title' : 'list',
        });
      }
    }
  }
  const durationMatch = text.match(/(?:duration|时长)\s*[:：]\s*(\d+(?:\.\d+)?)\s*s?/i);
  const duration = shots.length
    ? Math.min(180, Math.max(3, shots.reduce((s, item) => s + item.seconds, 0)))
    : Math.min(60, Math.max(4, Math.round(Number(durationMatch?.[1]) || 10)));

  return {
    title,
    duration,
    palette,
    shots,
    brief: `基于 Markdown 剧本「${title}」改编创作。\n\n${text.slice(0, 3200)}`,
  };
}

// Wraps a standalone HTML animation document (Web Animations / timeline attributes)
// with a deterministic window.pixeloopFrame(seconds) bridge so it renders
// natively in Pixeloop's timeline and parallel renderer.
export function adaptHtmlTimeline(html) {
  if (typeof html !== 'string' || !html.trim()) throw new Invalid('HTML 动画内容为空。');
  const fpsMatch = html.match(/data-fps\s*=\s*["'](\d+)["']/i);
  const durMatch = html.match(/data-duration\s*=\s*["'](\d+(?:\.\d+)?)["']/i);
  const widthMatch = html.match(/data-width\s*=\s*["'](\d+)["']/i);
  const heightMatch = html.match(/data-height\s*=\s*["'](\d+)["']/i);
  const fps = Math.max(12, Math.min(60, Number(fpsMatch?.[1]) || 30));
  const duration = Math.max(1, Math.min(180, Number(durMatch?.[1]) || 8));
  const width = Math.max(320, Math.min(3840, Number(widthMatch?.[1]) || 1920));
  const height = Math.max(320, Math.min(3840, Number(heightMatch?.[1]) || 1080));

  let adapted = html;
  if (!/\bpixeloopFrame\b/.test(adapted)) {
    const bridge = `<script>(function(){
      window.pixeloopFrame = function(seconds) {
        if (window.gsap && window.gsap.globalTimeline) {
          window.gsap.globalTimeline.pause();
          window.gsap.globalTimeline.time(seconds, false);
        }
        if (typeof document.getAnimations === 'function') {
          for (const anim of document.getAnimations()) {
            try { anim.pause(); anim.currentTime = seconds * 1000; } catch {}
          }
        }
        for (const el of document.querySelectorAll('[data-start][data-duration]')) {
          const s = Number(el.dataset.start) || 0, d = Number(el.dataset.duration) || 0;
          el.style.visibility = (seconds >= s && seconds < s + d) ? 'visible' : 'hidden';
        }
      };
    })();</script>`;
    adapted = /<\/body>/i.test(adapted) ? adapted.replace(/<\/body>/i, m => bridge + m) : adapted + bridge;
  }
  return { html: adapted, width: width - (width % 2), height: height - (height % 2), fps, duration };
}

export async function exportCommunityTemplate(root, state) {
  const raw = JSON.parse(await readFile(join(root, 'composition.json'), 'utf8'));
  const html = raw.scenes ? undefined : await readFile(join(root, 'index.html'), 'utf8').catch(() => undefined);
  const slug = state.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'template';
  const id = `community-${slug}-${hash([state.projectId, state.versionId]).slice(0, 6)}`;
  return {
    schema: 'pixeloop-template/v1',
    id,
    name: state.title,
    description: state.summary || state.requirements?.slice(0, 120) || '社区共享模板',
    exportedAt: new Date().toISOString(),
    sketchVersion:sketchVersion(raw.sketchVersion),
    format: { width: raw.width, height: raw.height, fps: raw.fps, duration: raw.duration },
    domain: raw.domain ?? 'general',
    brand: raw.brand,
    facts: raw.facts ?? {},
    ...(raw.scenes ? { scenes: raw.scenes } : { html }),
  };
}

export async function loadCommunityTemplates(dataRoot) {
  const dir = join(dataRoot, 'community', 'templates');
  const names = await readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  const loaded = [];
  for (const name of names.filter(n => n.endsWith('.json')).sort()) {
    try {
      const pkg = JSON.parse(await readFile(join(dir, name), 'utf8'));
      if (pkg?.schema === 'pixeloop-template/v1' && typeof pkg.id === 'string' && typeof pkg.name === 'string' &&
          (Array.isArray(pkg.scenes) || typeof pkg.html === 'string')) {
        loaded.push({ ...pkg, sourceFile: name, community: true });
      }
    } catch {}
  }
  return loaded;
}

export async function saveCommunityTemplate(dataRoot, pkg) {
  if (!pkg || pkg.schema !== 'pixeloop-template/v1' || typeof pkg.name !== 'string' || !pkg.name.trim() ||
      (!Array.isArray(pkg.scenes) && typeof pkg.html !== 'string')) {
    throw new Invalid('请提供符合 pixeloop-template/v1 规范的社区模板 JSON。');
  }
  const id = (typeof pkg.id === 'string' && /^[a-z0-9\u4e00-\u9fa5_-]{2,64}$/iu.test(pkg.id))
    ? pkg.id : `community-${hash(pkg).slice(0, 10)}`;
  const dir = join(dataRoot, 'community', 'templates');
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const normalized = { ...pkg, id, savedAt: new Date().toISOString() };
  await writeFile(join(dir, `${id}.json`), JSON.stringify(normalized, null, 2) + '\n', { mode: 0o600 });
  return normalized;
}
