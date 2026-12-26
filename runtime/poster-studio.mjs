import { stillAspectPresets } from './still-presets.mjs';

// No DOM, font server or graphics runtime is needed to make the SVG.
const themes = {
  watercolor: ['#f6f2e8', '#1a3938', '#427b74', '#ce6144', 'serif'],
  woodblock: ['#f4e8cf', '#122d46', '#285779', '#bc442f', 'serif'],
  radar: ['#061f23', '#e5fff5', '#397571', '#57f4bf', 'mono'],
  cinema35: ['#180f17', '#ffefd8', '#773441', '#ffa961', 'serif'],
  graphite: ['#efefeb', '#202425', '#656967', '#ba4736', 'sans'],
  linen: ['#f3eddf', '#373229', '#756650', '#9c5739', 'serif'],
  luxury: ['#171513', '#fff2da', '#827462', '#e6c27a', 'serif'],
  keynote: ['#0c101c', '#f2f6ff', '#31476c', '#60a5fa', 'sans'],
  aurora: ['#101432', '#f8f6ff', '#9173fc', '#38bdf8', 'sans'],
  cyber: ['#0e1024', '#f9f8ff', '#db508f', '#38bdf8', 'mono'],
  precision: ['#101425', '#f1f4ff', '#6877a2', '#8891ff', 'mono'],
  gallery: ['#f6f3ee', '#25221e', '#bdb4a7', '#d9381e', 'sans'],
};

export const posterStyles = Object.freeze(Object.keys(themes));

function artwork(style, { paper, ink, tone, accent }) {
  const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('');
  switch (style) {
    case 'watercolor':
      return `<defs><radialGradient id="wash"><stop stop-color="${tone}" stop-opacity=".5"/><stop offset="1" stop-color="${tone}" stop-opacity=".05"/></radialGradient></defs>
        <circle cx="300" cy="300" r="288" fill="url(#wash)"/>
        <circle cx="390" cy="159" r="69" fill="${accent}" opacity=".85"/>
        ${repeat(6, i => `<path d="M24 ${316+i*20}Q83 265 144 ${198+i*31}T281 ${259+i*23}Q387 ${353-i*22} 475 ${231+i*20}L579 ${306+i*23}Q343 ${462+i*20} 24 ${394+i*13}Z" fill="${i<4?tone:ink}" opacity=".19"/>`)}
        ${repeat(12, i => `<path d="M${66+i*15} ${423+i*11}q${240-i*12} ${-9+i%4*5} ${460-i*31} 2" fill="none" stroke="${tone}" stroke-width="${1+i%4}" opacity=".55"/>`)}
        <path d="M179 411h110q-32 27-96 9zM230 408V348l-34 51z" fill="${ink}"/>`;
    case 'woodblock':
      return `<defs><clipPath id="block"><circle cx="300" cy="300" r="290"/></clipPath></defs>
        <g clip-path="url(#block)">
        <path fill="${tone}" d="M0 0h600v600H0z"/><circle cx="388" cy="201" r="156" fill="${accent}"/>
        ${repeat(12, i => `<path fill="${paper}" d="M0 ${55+i*18}h${150+i%5*23}l-63 3H0z"/>`)}
        <path d="M0 425L277 132l158 188 77-48 88 82V600H0Z" fill="${ink}"/>
        <path d="M277 132l94 112-68-29 23 59-56-72-31 32 7-31-73 36Z" fill="${paper}"/>
        ${repeat(9, i => `<path d="M0 ${338+i*27}q143 -64 285 6t315 -19" stroke="${paper}" stroke-width="${5+i%3*2}" fill="none"/>`)}
        </g>`;
    case 'radar':
      return `<g fill="none" stroke="${tone}" stroke-width="1.8">
        ${repeat(6, i => `<circle cx="300" cy="300" r="${45*(i+1)}"/>`)}
        ${repeat(36, i => `<path transform="rotate(${i*10} 300 300)" d="M300 13v${i%3?10:23}"/>`)}
        <path d="M15 300h570M300 15v570M110 110l380 380M490 110L110 490"/>
        <path fill="${accent}" fill-opacity=".15" d="M300 300L158 70A270 270 0 0 1 508 128Z"/>
        <path stroke="${accent}" stroke-width="4" d="M300 300L508 128M211 411l44-45 89 14 73-112"/>
        ${[[211,411],[255,366],[344,380],[417,268],[392,132]].map(([x,y]) => `<circle cx="${x}" cy="${y}" r="7" fill="${accent}"/><circle cx="${x}" cy="${y}" r="18" stroke="${accent}"/>`).join('')}
        </g>`;
    case 'cinema35':
      return `<defs><linearGradient id="dusk" x2="0" y2="1"><stop stop-color="${tone}"/><stop offset=".69" stop-color="${accent}"/><stop offset="1" stop-color="${tone}"/></linearGradient></defs>
        <path fill="url(#dusk)" d="M8 80h584v440H8z"/>
        <circle cx="307" cy="316" r="114" fill="${ink}"/>
        <path fill="${tone}" d="M8 338l114-65 57 87 62-15 83 21 90-64 65 38 113-107v287H8z"/>
        <path fill="${paper}" d="M8 288l148 98 102 7 112 5 222-110v232H8z"/>
        <path fill="${accent}" d="M289 405l-89 115h11l82-115zM308 405l90 115h-10l-84-115z"/>
        ${repeat(14, i => `<path fill="${tone}" d="M${11+i*42} 40h28v18h-28zm0 502h28v18h-28z"/>`)}`;
    case 'graphite':
      return `<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(31)"><path d="M0 0v7" stroke="${ink}" stroke-width="3"/></pattern></defs>
        <g stroke="${tone}" fill="none"><circle cx="300" cy="300" r="260"/>
        <path d="M30 160h540M30 430h540M170 17v562M430 17v562M33 532L541 42M10 300h580"/></g>
        <path d="M170 160l260 270H170Z" fill="url(#hatch)" stroke="${ink}" stroke-width="3"/>
        <circle cx="358" cy="233" r="73" fill="${accent}"/>
        <path d="M42 428q247 8 515-1M169 540l3-482M128 111l358 377" fill="none" stroke="${ink}" stroke-width="3"/>`;
    case 'linen':
      return `<defs><pattern id="weave" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M0 0h9M0 0v9" stroke="${paper}" opacity=".5" stroke-width="2"/></pattern></defs>
        <rect x="76" y="22" width="448" height="556" rx="224" fill="${tone}"/>
        <rect x="76" y="22" width="448" height="556" rx="224" fill="url(#weave)"/>
        <path d="M178 538Q314 371 334 88" stroke="${paper}" stroke-width="5" fill="none"/>
        ${repeat(4, i => `<g transform="translate(${238+i*24} ${438-i*87}) rotate(${i*5})"><path d="M0 0Q-94-10-103-109Q-22-96 0 0M8-23Q103-18 141-104Q37-107 8-23" fill="${paper}"/></g>`)}
        <circle cx="393" cy="469" r="50" fill="${accent}" stroke="${paper}" stroke-width="3"/>`;
    case 'luxury':
      return `<path d="M300 30v540" stroke="${tone}" stroke-dasharray="6 8"/>
        ${repeat(4, i=>`<g transform="translate(300 ${113+116*i})">
          <path d="M-221 0 0-86 221 0v21L0 108-221 21Z" fill="${paper}" stroke="${tone}" stroke-width="3"/>
          <path d="M-221 0 0-86 221 0 0 86Z" fill="${i===1?accent:tone}" stroke="${accent}" stroke-width="3"/>
          <ellipse rx="${90-i*12}" ry="${36-i*5}" fill="${paper}" stroke="${ink}" stroke-width="2"/></g>` )}`;
    case 'keynote':
      return `<rect x="24" y="103" width="552" height="394" rx="24" fill="${paper}" stroke="${tone}" stroke-width="6"/>
        <path d="M24 168h552" stroke="${tone}" stroke-width="3"/>
        ${repeat(3,i=>`<circle cx="${65+i*32}" cy="136" r="8" fill="${i===0?accent:tone}"/>`)}
        <path d="M100 240l84 67-84 67M230 379h128" fill="none" stroke="${accent}" stroke-width="24"/>`;
    case 'aurora':
      return `<defs><linearGradient id="aura" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${accent}"/><stop offset="1" stop-color="${tone}"/></linearGradient></defs>
        <circle cx="300" cy="300" r="244" fill="url(#aura)"/>
        ${repeat(10,i=>`<ellipse cx="300" cy="300" rx="277" ry="${62+i*10}" transform="rotate(${-44+i*4} 300 300)" stroke="${ink}" fill="none" stroke-width="2" opacity=".6"/>`)}`;
    case 'cyber':
      return `<g fill="none" stroke="${tone}" opacity=".45">${repeat(11,i=>`<path d="M50 ${50+i*50}h500M${50+i*50} 50v500"/>`)}</g>
        ${repeat(33,i=>{const h=Math.round(30+Math.abs(415*Math.sin(i*.41)*Math.sin(i*.1)));
          return `<rect x="${39+i*16}" y="${300-h/2}" width="10" height="${h}" rx="5" fill="${i%4?accent:tone}"/>`;})}`;
    case 'precision': {
      const points = [3,5,4,2].map((n,i)=>Array.from({length:n},(_,j)=>[72+152*i,300+(j-(n-1)/2)*111]));
      return `<path d="${points.slice(1).map((col,i)=>col.map(to=>points[i].map(from=>`M${from}L${to}`).join('')).join('')).join('')}" stroke="${tone}" stroke-width="2"/>
        ${points.flat().map(([x,y])=>`<circle cx="${x}" cy="${y}" r="21" stroke="${accent}" stroke-width="5" fill="${paper}"/>`).join('')}`;
    }
    case 'gallery':
      return `<path fill="${tone}" d="M36 42h528v516H36z"/><path fill="${paper}" d="M56 62h488v476H56z"/>
        <path fill="${ink}" d="M126 467V287a174 174 0 0 1 348 0v180Z"/>
        <circle cx="300" cy="285" r="121" fill="${accent}"/><path d="M126 380h348" stroke="${paper}" stroke-width="6"/>`;
  }
}

// This same function runs in the standalone HTML on resize. Measure grapheme
// clusters conservatively; closing punctuation stays with the preceding word.
function layoutPoster({ title, subtitle, brandName, family }, w, h) {
  const unit = Math.min(w, h);
  const side = w / h >= 1.28;
  const pad = Math.round(Math.max(unit * .074, Math.min(unit*.11, Math.max(w,h)*.054)));
  const artSize = Math.round(side ? Math.min(h * .78, w * .435) : Math.min(w * .84, h * .425));
  const art = { size: artSize, x: side ? w-pad-artSize : (w-artSize)/2, y: side ? (h-artSize)/2 : h-pad-artSize };
  const column = side ? art.x-2*pad : w-2*pad;
  const bottom = side ? h-pad : art.y-unit*.04;
  const rows = [];
  const segmenter = new Intl.Segmenter('zh', { granularity: 'grapheme' });
  const words = new Intl.Segmenter('zh', { granularity: 'word' });
  const split = str => Array.from(segmenter.segment(str), item => item.segment);
  function fit(text, maxSize, maxHeight, tracking, maxWidth = column, type = 'sans') {
    const measure = char => {
      if (!/^[ -~]$/.test(char)) return 1.04;
      if (type==='mono') return .632;
      if (/[MW@%mw]/.test(char)) return 1.04;
      if (/[il.,' :!]/.test(char)) return .4;
      if (/[A-Z&]/.test(char)) return type==='serif' ? .84 : .77;
      return type==='serif' ? .67 : .59;
    };
    const span = str => split(str).reduce((sum,c)=>sum+measure(c)+tracking,0);
    const paras = text.split('\n').map(para => {
      const tokens = [];
      // Keep decimals, aspect ratios, units and compounds intact. Only use a
      // grapheme fallback for exceptionally long unbroken strings (e.g. IDs).
      const parts = para.split(/(\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|[\p{Script=Latin}\d]+(?:[.:’'–/-][\p{Script=Latin}\d]+)*)/u)
        .flatMap((part,i)=> i%2 ? (part.length>32 ? split(part) : [part]) :
          Array.from(words.segment(part), ({segment}) =>
            /^\p{Script=Han}{1,4}$/u.test(segment) ? [segment] : split(segment)).flat());
      let space = '';
      for (const char of parts) {
        if (/^\s+$/u.test(char)) { space = ' '; continue; }
        const prev = tokens.at(-1);
        const width = span(char), gap = space ? span(space) : 0;
        // Keep the denomination on the same line as its value, even with
        // an explicit space (e.g. “500 mL” or “¥ 1,299”).
        const amount = prev && (/\p{Sc}$/u.test(prev.text) && /^\d/u.test(char) ||
          /\d$/u.test(prev.text) && /^(?:元|万元|亿元|美元|USD|CNY|EUR|GBP|kg|mg|g|mL|ml|L|km|cm|mm|m|GB|TB|kWh)$/u.test(char));
        if (prev && (amount || /^[，。！？：；、）》」』】…”’.,!?;:%％)/×+&]/u.test(char) || /[（《「『【“‘(/]$/u.test(prev.text))) {
          prev.text += space+char;
          prev.width += gap+width;
        } else tokens.push({text:char,width,space,gap});
        space = '';
      }
      return tokens;
    });
    // Find a fitting line count first. Then choose breaks globally to avoid
    // ragged copy and orphan endings, preferring natural sentence boundaries.
    function balance(tokens,capacity) {
      const n=tokens.length, costs=new Array(n+1).fill(Infinity), ends=[];
      costs[n]=0;
      for (let i=n-1;i>=0;i--) {
        let used=0;
        for (let j=i;j<n;j++) {
          const t=tokens[j];
          used += t.width+(i===j ? 0 : t.gap);
          if (used>capacity) break;
          const orphan = i===j && t.text.length===1 && n>1;
          const phrase = /[，。；：！？、.,!?;:]$/u.test(t.text);
          const cost = costs[j+1]+10+(1-used/capacity)**2+(orphan ? 2 : 0)-(phrase ? .06 : 0);
          if (cost<costs[i]) { costs[i]=cost; ends[i]=j+1; }
        }
      }
      const lines=[];
      for (let i=0;i<n;i=ends[i]) {
        lines.push(tokens.slice(i,ends[i]).map((t,k)=>(k?t.space:'')+t.text).join(''));
      }
      return lines;
    }
    let best;
    for (let size = Math.floor(maxSize); size >= 1; size--) {
      if (best && size<best.size*.78) break;
      const capacity = maxWidth / size;
      let count=0;
      for (const tokens of paras) {
        let used=0;
        for (const token of tokens) {
          if (token.width>capacity) { count=Infinity; break; }
          if (!used || used+token.gap+token.width>capacity) { count++; used=token.width; }
          else used+=token.gap+token.width;
        }
      }
      if (count*size*1.3<=maxHeight && (!best || count<best.count)) {
        best={count,size,height:count*size*1.3,tracking};
        if (count<=paras.length || count>4 || type==='sans' && maxSize<=unit*.04) break;
      }
    }
    if (best) {
      const lines=paras.flatMap(tokens=>balance(tokens,maxWidth/best.size));
      return {...best,lines,height:lines.length*best.size*1.3};
    }
    throw new RangeError('文案无法在当前画幅排下，请缩短文字。');
  }
  const brand = brandName && fit(brandName, unit*.032, unit*.09, .095, column-unit*.057);
  const top = pad+(brand ? brand.height+unit*.035 : 0);
  const space = bottom-top;
  const gap = subtitle ? unit*.035 : 0;
  const sub = subtitle && fit(subtitle, unit*.037, space*.395, .021);
  const main = fit(title, unit*(side ? .137 : .125), space-gap-(sub?.height||0), .012,column,family);
  function write(group, role, x, y, type, weight) {
    group.lines.forEach((text, i) => rows.push({ role, text, x, y: Math.round(y+group.size*(1+i*1.3)),
      size: group.size, spacing: +(group.tracking*group.size).toFixed(2), type, weight }));
  }
  if (brand) write(brand, 'brand', pad+unit*.057, pad, 'sans', 600);
  const start = top+(space-main.height-gap-(sub?.height||0))*(side ? .45 : .5);
  write(main, 'title', pad, start, family, 700);
  if (sub) write(sub, 'subtitle', pad, start+main.height+gap, 'sans', 400);
  return { rows, pad, art, mark: Math.round(unit*.033), mode: side ? 'split' : 'stack' };
}

function renderCopy(rows, outlines) {
  const fonts = {
    serif: "Georgia, 'Songti SC', 'Noto Serif CJK SC', 'Source Han Serif SC', SimSun, serif",
    sans: "Arial, 'PingFang SC', 'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif",
    mono: "Menlo, Consolas, 'PingFang SC', 'Noto Sans CJK SC', monospace",
  };
  const xml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
  return rows.map(({ text, role, x, y, size, spacing, type, weight }, i) => outlines
    ? `<path data-role="${role}" d="${outlines[i]}"/>`
    : `<text data-role="${role}" x="${x}" y="${y}" font-family="${fonts[type]}" font-size="${size}" letter-spacing="${spacing}" font-weight="${weight}">${xml(text)}</text>`).join('');
}

function renderPoster(data, width, height, layout, outlines) {
  const { rows, pad, art, mark, mode } = layout;
  const { ink, paper, accent, style, lang, asset } = data;
  const title = data.title.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" lang="${lang}" role="img" aria-label="${title}" data-poster="${style}" data-layout="${mode}">
    <rect data-poster-paper="" width="100%" height="100%" fill="${paper}"/>
    <g transform="translate(${art.x} ${art.y}) scale(${art.size/600})" data-pixeloop-hero="">${asset.svg}</g>
    ${data.brandName ? `<rect x="${pad}" y="${pad}" width="${mark}" height="${mark}" fill="${accent}"/>` : ''}
    <g fill="${ink}">${renderCopy(rows,outlines)}</g></svg>`;
}

// Only immutable built-in artwork enters this bounded cache, never user copy,
// documents, browser contexts or pixel data. All sizes share the same motif.
const artworkCache = new Map();
function posterAsset(style, palette) {
  const key = `${style}:${palette.accent}`;
  if (!artworkCache.has(key)) {
    if (artworkCache.size>=32) artworkCache.delete(artworkCache.keys().next().value);
    artworkCache.set(key,Object.freeze({style,accent:palette.accent,svg:artwork(style,palette)}));
  }
  return artworkCache.get(key);
}

function preparePoster({ title = '山海之间', subtitle = '', brandName = '', style = 'watercolor', accent, aspectRatio = '3:4' } = {}, previous) {
  if (typeof style !== 'string' || !Object.hasOwn(themes, style)) throw new RangeError('不支持的海报风格。');
  if (typeof aspectRatio !== 'string' || !Object.hasOwn(stillAspectPresets, aspectRatio)) throw new RangeError('不支持的海报画幅。');
  const { width, height } = stillAspectPresets[aspectRatio];
  const [paper, ink, tone, defaultAccent, family] = themes[style];
  if (!accent) accent = defaultAccent;
  if (typeof accent !== 'string' || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(accent)) throw new RangeError('强调色须为 #RGB 或 #RRGGBB。');
  function clean(text, max) {
    if (typeof text !== 'string' || text.length > 2*max || [...text].length > max) throw new RangeError(`海报文案最多 ${max} 个字符。`);
    return text.toWellFormed().replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\ufffe\uffff]/g, ' ').trim().replace(/\n+/g, '\n');
  }
  const asset = previous?.style===style && previous.accent===accent ? previous : posterAsset(style,{paper,ink,tone,accent});
  const data = { title: clean(title, 120), subtitle: clean(subtitle, 240), brandName: clean(brandName, 48),
    family, style, ink, paper, accent, asset };
  data.lang = /\p{Script=Han}/u.test(data.title+data.subtitle) ? 'zh-CN' : 'en';
  if (!data.title) throw new RangeError('海报标题不能为空。');
  return { width, height, data, layout: layoutPoster(data, width, height) };
}

export function buildPoster(options) {
  return emitPoster(preparePoster(options));
}

// Edit a copy without losing the other fields or regenerating the hero. The
// closed-over asset can only originate from our built-in theme renderer.
export function createPosterDesign(options={}) {
  function design(fields, previous) {
    const source = preparePoster(fields,previous);
    const {asset} = source.data;
    return Object.freeze({
      asset,
      edit:patch=>design({...fields,...patch},asset),
      render:aspectRatio=>emitPoster(aspectRatio===undefined ? source : preparePoster({...fields,aspectRatio},asset)),
    });
  }
  return design({...options});
}

function emitPoster({ width, height, data, layout }) {
  const svg = renderPoster(data, width, height, layout);
  const payload = JSON.stringify(data,['title','subtitle','brandName','family']).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  const html = `<!doctype html><html lang="${data.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>html,body,#stage,svg{margin:0;display:block;width:100%;height:100%;overflow:hidden}
      #stage[data-pixeloop-alpha-backdrop] [data-poster-paper]{display:none}</style></head>
    <body><main id="stage">${svg}</main><script>(() => {
      const data=${payload}, layout=${layoutPoster.toString()}, copy=${renderCopy.toString()};
      const stage=document.getElementById('stage');
      const svg=stage.firstElementChild, hero=svg.querySelector('[data-pixeloop-hero]');
      let width=${width}, height=${height};
      window.pixeloopFrame=() => {
        const w=stage.clientWidth,h=stage.clientHeight;
        if (w<128 || h<128 || (width===w && height===h)) return;
        const {art,pad,mark,mode,rows}=layout(data,w,h);
        svg.setAttribute('viewBox','0 0 '+w+' '+h);
        svg.setAttribute('width',w);
        svg.setAttribute('height',h);
        svg.dataset.layout=mode;
        hero.setAttribute('transform','translate('+art.x+' '+art.y+') scale('+art.size/600+')');
        if(data.brandName) {
          const badge=hero.nextElementSibling;
          for(const key of ['x','y']) badge.setAttribute(key,pad);
          for(const key of ['width','height']) badge.setAttribute(key,mark);
        }
        svg.lastElementChild.innerHTML=copy(rows);
        width=w; height=h;
      };
      window.addEventListener('resize',window.pixeloopFrame);
      window.pixeloopFrame();
    })();</script></body></html>`;
  return { html, width, height, svg };
}

// Optional, fixed-size print artwork. HTML remains editable/reflowable via
// buildPoster; an outlined SVG has to be regenerated for each aspect ratio.
export async function buildOutlinedPoster(options, { signal } = {}) {
  if (typeof process==='undefined' || process.platform!=='darwin') throw new Error('海报文字转曲需要 macOS CoreText 和命令行工具。');
  const { width, height, data, layout } = preparePoster(options);
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const exec = promisify(execFile);
  const scratch = await mkdtemp(join(tmpdir(),'pixeloop-outline-'));
  try {
    const helper = join(scratch,'outline'), rows = join(scratch,'rows.json');
    const source = fileURLToPath(new URL('./poster-outline.m',import.meta.url));
    await writeFile(rows, JSON.stringify(layout.rows), { mode:0o600, signal });
    await exec('/usr/bin/clang',['-fobjc-arc','-framework','Foundation','-framework','CoreText','-framework','CoreGraphics',
      source,'-o',helper], { signal, timeout:30_000 });
    const { stdout } = await exec(helper,[rows], { signal, timeout:15_000, maxBuffer:16*1024*1024 });
    const { paths, fonts } = JSON.parse(stdout);
    if (paths.length!==layout.rows.length || !paths.every(d=>/^M[MLQCZ\d .-]+$/.test(d))) throw new Error('无效的字形路径。');
    return { width, height, svg:renderPoster(data,width,height,layout,paths), fonts, outlined:true };
  } catch (error) {
    signal?.throwIfAborted();
    throw new Error('无法生成海报字形轮廓，请检查 macOS 命令行工具和字体，或移除没有矢量轮廓的字符。', { cause:error });
  } finally {
    await rm(scratch, { recursive:true, force:true });
  }
}
