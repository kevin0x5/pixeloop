import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { extname, join, posix } from 'node:path';
import { projectPath } from './composition-files.mjs';
import { scenePage } from './composition-scenes.mjs';
import { Invalid } from './domain.mjs';

const MiB = 1024 ** 2;
const textLimit = 2 * MiB;
const assetLimit = 32 * MiB;
const embeddedLimit = 64 * MiB;
const textTypes = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.vtt': 'text/vtt',
};
const types = {
  ...textTypes,
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.glb': 'model/gltf-binary',
};
const fail = message => new Invalid(`Offline export: ${message}`);
const label = value => JSON.stringify(String(value).slice(0, 180));
export const htmlAttr = value => String(value).replace(/[&"<>]/g, c => ({
  '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;',
})[c]);
export const scriptJSON = value => JSON.stringify(value).replace(/</g, '\\u003c');

async function readLocal(root, name, limit, signal) {
  try {
    let path = root, info;
    const parts = name.split('/');
    for (const [i, part] of parts.entries()) {
      signal?.throwIfAborted();
      path = join(path, part);
      info = await lstat(path);
      if (info.isSymbolicLink() || (i < parts.length - 1 ? !info.isDirectory() : !info.isFile())) {
        throw fail(`${label(name)} must be a regular project file (no symlinks).`);
      }
    }
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const current = await file.stat();
      if (!current.isFile() || current.dev !== info.dev || current.ino !== info.ino || await realpath(path) !== path) {
        throw fail(`${label(name)} changed or is not inside the project.`);
      }
      if (current.size > limit) throw fail(`${label(name)} exceeds the ${limit / MiB} MiB file limit.`);
      const bytes = Buffer.alloc(current.size);
      for (let offset = 0; offset < bytes.length;) {
        signal?.throwIfAborted();
        const { bytesRead } = await file.read(bytes, offset, Math.min(MiB, bytes.length - offset), offset);
        if (!bytesRead) throw fail(`${label(name)} changed while being read.`);
        offset += bytesRead;
      }
      return bytes;
    } finally { await file.close(); }
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Invalid) throw error;
    throw fail(`cannot read ${label(name)} in this project (${error.code === 'ENOENT' ? 'missing file' : 'unreadable file'}).`);
  }
}

function localUrl(url, from) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) {
    throw fail(`external or non-portable resource ${label(url)} in ${label(from)}.`);
  }
  const [pathname] = url.split(/[?#]/, 1);
  const hash = url.indexOf('#');
  const segments = pathname.startsWith('/') ? [] : from.split('/').slice(0, -1);
  try {
    if (!pathname || pathname.endsWith('/') || /\\/.test(pathname)) throw new Error();
    for (const raw of pathname.split('/')) {
      const part = decodeURIComponent(raw);
      if (/[/\\]/.test(part)) throw new Error();
      if (!part || part === '.') continue;
      if (part === '..') {
        if (!segments.length) throw new Error();
        segments.pop();
      } else segments.push(part);
    }
    return { name: projectPath(segments.join('/')), fragment: hash < 0 ? '' : url.slice(hash) };
  } catch {
    throw fail(`invalid project resource ${label(url)} in ${label(from)}.`);
  }
}

function checkGlb(bytes, name) {
  let doc;
  try {
    const length = bytes.readUInt32LE(12);
    if (bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 ||
        bytes.readUInt32LE(8) !== bytes.length || bytes.toString('ascii', 16, 20) !== 'JSON' ||
        length % 4 || length > bytes.length - 28 || bytes.readUInt32LE(24 + length) !== 0x004e4942 ||
        bytes.readUInt32LE(20 + length) > bytes.length - 28 - length) throw new Error();
    doc = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  } catch { throw fail(`${label(name)} is not a binary glTF 2.0 model with embedded buffers.`); }
  const isEmbeddedImage = image => image && (image.uri === undefined
    ? Number.isInteger(image.bufferView) : /^data:image\/(?:png|jpeg);base64,/i.test(image.uri));
  if (doc?.buffers?.length !== 1 || doc.buffers[0]?.uri !== undefined ||
      (doc.images !== undefined && (!Array.isArray(doc.images) || !doc.images.every(isEmbeddedImage)))) {
    throw fail(`${label(name)} must store its model buffers and textures inside the GLB.`);
  }
}

const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' };
function htmlValue(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|apos|quot|lt|gt);/gi, (whole, entity) => {
    if (!entity.startsWith('#')) return entities[entity.toLowerCase()];
    const code = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
  });
}

// Walk resource-bearing markup without matching tags in comments, text areas or JS strings.
function* tags(html) {
  const pattern = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^>]*>|<\?[^>]*>|<(\/?)([a-z][\w:-]*)(?=[\s/>])(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi;
  const rawText = /^(script|style|title|textarea|xmp|noscript)$/;
  let match, depth = 0;
  while ((match = pattern.exec(html))) {
    const [opening, close, tag] = match;
    const name = tag?.toLowerCase();
    if (name === 'template' && close) depth = Math.max(0, depth - 1);
    const token = { opening, name, close, depth, start: match.index, end: pattern.lastIndex };
    if (name && !close && rawText.test(name)) {
      const closing = new RegExp(`</${name}(?=[\\s/>])[^>]*>`, 'gi');
      closing.lastIndex = token.end;
      const end = closing.exec(html);
      if (!end) throw fail(`unclosed <${name}>.`);
      token.body = html.slice(token.end, end.index);
      pattern.lastIndex = closing.lastIndex;
    }
    yield token;
    if (name === 'template' && !close) depth++;
  }
}

function applyEdits(text, edits) {
  let start = 0;
  const out = [];
  for (const [from, to, value] of edits.sort((a, b) => a[0] - b[0])) {
    out.push(text.slice(start, from), value);
    start = to;
  }
  out.push(text.slice(start));
  return out.join('');
}

const quoted = /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/;
const cssUrl = /url\(\s*("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|(?:\\[\s\S]|[^)\s\\])*)\s*\)/;
const cssEscape = /\\(?:([\da-f]{1,6})\s?|(\r\n|[\n\r\f])|([\s\S]))/gi;
function cssValue(text) {
  if (/^["']/.test(text)) text = text.slice(1, -1);
  return text.replace(cssEscape, (_, hex, newline, char) => {
    const n = parseInt(hex, 16);
    return hex ? (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '\ufffd') : newline ? '' : char;
  });
}

async function css(text, inline) {
  const tokens = new RegExp(`/\\*[\\s\\S]*?(?:\\*/|$)|@import\\b|\\b${cssUrl.source}|((?:-webkit-)?image-set\\()|(${quoted.source})|([()])`, 'gi');
  const edits = [];
  const imageSets = [];
  let depth = 0;
  let token;
  while ((token = tokens.exec(text))) {
    if (token[1] !== undefined) {
      const url = cssValue(token[1]);
      if (url && !url.startsWith('#')) edits.push([token.index, tokens.lastIndex, `url(${JSON.stringify(await inline(url))})`]);
    } else if (token[0].toLowerCase() === '@import') {
      const value = new RegExp(`(?:\\s|/\\*[\\s\\S]*?\\*/)*(?:${cssUrl.source}|(${quoted.source}))`, 'iy');
      value.lastIndex = tokens.lastIndex;
      const source = value.exec(text);
      if (!source) throw fail('unrecognized CSS @import; use a literal local stylesheet URL.');
      edits.push([tokens.lastIndex, value.lastIndex, ` url(${JSON.stringify(await inline(cssValue(source[1] ?? source[2]), 'text/css'))})`]);
      tokens.lastIndex = value.lastIndex;
    } else if (token[2]) imageSets.push(++depth);
    else if (token[4] === '(') depth++;
    else if (token[4] === ')') {
      if (imageSets.at(-1) === depth) imageSets.pop();
      depth--;
    } else if (token[3] && imageSets.at(-1) === depth) {
      edits.push([token.index, tokens.lastIndex, `url(${JSON.stringify(await inline(cssValue(token[3])))})`]);
    }
  }
  return applyEdits(text, edits);
}

async function script(text, inline) {
  // Only rewrite literal fetch and simple DOM media assignments. Do not guess
  // paths from ordinary strings or execute authored JS at export time.
  const strings = `${quoted.source}|\`(?:\\\\[\\s\\S]|[^\`\\\\])*\``;
  const tokens = new RegExp(`//[^\\r\\n]*|/\\*[\\s\\S]*?(?:\\*/|$)|${strings}|\\b(fetch|import|from)\\b|\\.\\s*(src|srcset|poster)\\s*=(?!=)`, 'g');
  const call = new RegExp(`\\s*\\(\\s*(${strings})(?=\\s*[,\\)])`, 'y');
  const literal = new RegExp(`\\s*(${strings})(?=[ \\t]*(?:[;,}]|$))`, 'y');
  const next = /\s*(\S)/y;
  const edits = [];
  for (const token of text.matchAll(tokens)) {
    const [, keyword, assignment] = token;
    const end = token.index + token[0].length;
    if (assignment) {
      literal.lastIndex = end;
      const arg = literal.exec(text);
      if (arg && !/\\|\$\{/.test(arg[1])) {
        const url = arg[1].slice(1, -1);
        if (url && !url.startsWith('#')) {
          const value = assignment === 'srcset' ? await srcset(url, inline) : await inline(url);
          edits.push([literal.lastIndex - arg[1].length, literal.lastIndex, scriptJSON(value)]);
        }
      }
      continue;
    }
    if (!keyword) continue;
    const prefix = text.slice(Math.max(0, token.index - 64), token.index);
    if (/\.\s*$/.test(prefix) && (keyword !== 'fetch' || !/\b(?:window|globalThis|self)\s*\.\s*$/.test(prefix))) continue;
    call.lastIndex = next.lastIndex = end;
    const suffix = next.exec(text)?.[1];
    if (keyword === 'fetch' && suffix === '(') {
      const arg = call.exec(text);
      if (!arg || /\\|\$\{/.test(arg[1])) throw fail('use a literal project URL for fetch() in custom scripts.');
      const url = arg[1].slice(1, -1);
      edits.push([call.lastIndex - arg[1].length, call.lastIndex, scriptJSON(await inline(url))]);
    } else if ((keyword === 'import' && suffix && /[("'{*.\w$]/.test(suffix)) ||
               (keyword === 'from' && (suffix === '"' || suffix === "'"))) {
      throw fail('JavaScript imports are not supported; bundle dependencies into a local standalone script.');
    }
  }
  return applyEdits(text, edits);
}

async function srcset(text, inline) {
  const entries = [];
  let rest = text;
  while ((rest = rest.replace(/^[\s,]+/, ''))) {
    const url = /^[^\s]+/.exec(rest)[0];
    rest = rest.slice(url.length);
    const hasSeparator = url.endsWith(',');
    const descriptor = hasSeparator ? '' : rest.split(',', 1)[0].trim();
    if (descriptor && !/^(?:\d+w|(?:\d+\.?\d*|\.\d+)x)$/.test(descriptor)) {
      throw fail('unrecognized srcset descriptor.');
    }
    entries.push((await inline(url.replace(/,+$/, ''))) + (descriptor ? ` ${descriptor}` : ''));
    if (!hasSeparator) rest = rest.slice(rest.indexOf(',') < 0 ? rest.length : rest.indexOf(',') + 1);
  }
  return entries.join(', ');
}

const sourceTags = new Set(['img', 'input', 'script', 'source', 'audio', 'video', 'track']);
const linkRoles = new Set(['stylesheet', 'icon', 'apple-touch-icon', 'mask-icon', 'preload']);
const passiveLinks = new Set(['canonical', 'alternate', 'author', 'help', 'license', 'next', 'prev', 'search', 'shortlink']);
const jsType = type => !type || type === 'module' || /^(?:application|text)\/(?:x-)?(?:java|ecma)script$/.test(type);
const templateType = type => ['text/html', 'text/template', 'text/x-template'].includes(type);

async function markup(html, inline, setup = '', generated = false) {
  const edits = [];
  let head, root, doctype;
  for (const token of tags(html)) {
    const { opening, name, close, start, end, body, depth } = token;
    if (!name) {
      if (!doctype && /^<!doctype\s/i.test(opening)) doctype = token;
      continue;
    }
    if (close) continue;
    if (!depth) {
      if (name === 'html') root ??= token;
      if (name === 'head') head ??= token;
    }
    const attrs = new Map();
    const text = opening.slice(1 + name.length, -1);
    for (const attr of text.matchAll(/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
      const key = attr[1].toLowerCase();
      if (!attrs.has(key)) attrs.set(key, { attr, value: htmlValue(attr[2] ?? attr[3] ?? attr[4] ?? '') });
    }
    const value = key => attrs.get(key)?.value;
    const update = async (key, transform) => {
      if (!attrs.has(key)) return;
      const { attr, value } = attrs.get(key);
      const result = await transform(value);
      if (result === value) return;
      const at = start + 1 + name.length + attr.index;
      edits.push([at, at + attr[0].length, `${key}="${htmlAttr(result)}"`]);
    };
    const attrUrl = (resource, expected) => inline(resource, expected);
    const fragment = resource => {
      if (resource.trim().startsWith('#')) return resource;
      throw fail(`external SVG <use> reference ${label(resource)} cannot be embedded; inline its SVG symbol.`);
    };
    const type = (value('type') ?? '').trim().toLowerCase();
    if (['base', 'frame', 'iframe', 'object', 'embed', 'plaintext'].includes(name) ||
        (name === 'meta' && /^(refresh|content-security-policy)$/i.test(value('http-equiv')?.trim() ?? '')) ||
        (name === 'script' && ['importmap', 'speculationrules'].includes(type)) ||
        (name === 'template' && attrs.has('src')) || attrs.has('ping')) {
      throw fail(`<${name}> uses a resource or policy unsupported in a single-file player.`);
    }
    if (name === 'link' && attrs.has('href')) {
      const rel = (value('rel') ?? '').trim().toLowerCase().split(/\s+/);
      if (rel.some(role => linkRoles.has(role))) {
        if (attrs.has('integrity')) throw fail('stylesheet or preload integrity metadata cannot be preserved.');
        await update('href', url => attrUrl(url, rel.includes('stylesheet') ? 'text/css' : undefined));
        await update('imagesrcset', urls => srcset(urls, inline));
      } else if (!rel.every(role => passiveLinks.has(role))) {
        throw fail(`<link rel=${label(value('rel'))}> cannot be embedded.`);
      }
    }
    if (sourceTags.has(name) && attrs.has('src')) {
      if (name === 'script' && (!jsType(type) || attrs.has('integrity'))) {
        throw fail('non-JavaScript script sources or script integrity metadata cannot be embedded.');
      }
      await update('src', url => attrUrl(url, name === 'script' ? 'text/javascript' : undefined));
    }
    if (name === 'video') await update('poster', attrUrl);
    if (name === 'source' || name === 'img') await update('srcset', urls => srcset(urls, inline));
    if (['image', 'feimage', 'use'].includes(name)) {
      for (const key of ['href', 'xlink:href']) await update(key, name === 'use' ? fragment : attrUrl);
    }
    for (const key of ['background', 'lowsrc', 'dynsrc']) await update(key, attrUrl);
    for (const key of ['style', 'fill', 'stroke', 'filter', 'mask', 'clip-path', 'marker-start', 'marker-mid', 'marker-end']) {
      await update(key, style => css(style, inline));
    }
    if (!generated) {
      for (const key of attrs.keys()) if (key.startsWith('on')) await update(key, handler => script(handler, inline));
    }
    if (name === 'style') edits.push([end, end + body.length, await css(body, inline)]);
    if (name === 'script' && body && !attrs.has('src')) {
      if (templateType(type)) edits.push([end, end + body.length, await markup(body, inline)]);
      else if (!generated && jsType(type)) edits.push([end, end + body.length, await script(body, inline)]);
    }
  }
  if (setup) {
    const at = (head ?? root ?? doctype)?.end ?? (html.startsWith('\ufeff') ? 1 : 0);
    edits.push([at, at, head ? setup : `<head>${setup}</head>`]);
  }
  return applyEdits(html, edits);
}

// Produce srcdoc for the player stage. The stage maintains the authored document,
// body selectors and logical viewport; only statically referenced files are read.
export async function makeOfflineStage(root, film, setup, signal) {
  signal?.throwIfAborted();
  const base = await realpath(root).catch(() => { throw fail('project directory is unavailable.'); });
  const cache = new Map();
  const files = new Set();
  let embedded = 0;
  const inline = (from, trail) => async (value, expected) => {
    signal?.throwIfAborted();
    const url = value.trim();
    if (/^data:/i.test(url)) {
      const mime = /^data:([^;,]+)/i.exec(url)?.[1]?.toLowerCase();
      if (expected && mime !== expected && !(expected === 'text/javascript' && mime?.includes('/') && jsType(mime))) {
        throw fail(`embedded resource in ${label(from)} does not have MIME type ${expected}.`);
      }
      return url;
    }
    const { name, fragment } = localUrl(url, from);
    const extension = extname(name).toLowerCase();
    const mime = types[extension];
    if (!mime || (expected && mime !== expected)) {
      throw fail(`unsupported resource type for ${label(name)}${expected ? ` (expected ${expected})` : ''}.`);
    }
    if (trail.includes(name)) throw fail(`circular dependency on ${label(name)}.`);
    if (trail.length >= 16) throw fail('resource dependencies are nested more than 16 levels.');
    const documentRelative = mime === 'text/javascript' || mime === 'text/html';
    const key = documentRelative ? `${name}\0${from}` : name;
    if (!cache.has(key)) {
      files.add(name);
      if (files.size > 300) throw fail('more than 300 local resources; use a project ZIP.');
      const bytes = await readLocal(base, name, textTypes[extension] ? textLimit : assetLimit, signal);
      // Scripts and fetched HTML fragments resolve their relative URLs in the
      // consuming document; CSS and standalone SVG resolve against their file.
      const nested = inline(documentRelative ? from : name, [...trail, name]);
      let payload = bytes;
      if (mime === 'text/css') payload = await css(bytes.toString('utf8'), nested);
      else if (mime === 'text/javascript') payload = await script(bytes.toString('utf8'), nested);
      else if (mime === 'text/html' || mime === 'image/svg+xml') payload = await markup(bytes.toString('utf8'), nested);
      else if (mime === 'model/gltf-binary') checkGlb(bytes, name);
      if (!textTypes[extension] && !bytes.length) throw fail(`${label(name)} is empty.`);
      const prefix = `data:${mime}${textTypes[extension] ? ';charset=utf-8' : ''};base64,`;
      if (prefix.length + 4 * Math.ceil(Buffer.byteLength(payload) / 3) > embeddedLimit - embedded) {
        throw fail('embedded resources exceed the 64 MiB player limit; reduce their size or use a project ZIP.');
      }
      cache.set(key, prefix + (typeof payload === 'string' ? Buffer.from(payload) : payload).toString('base64'));
    }
    const result = cache.get(key) + fragment;
    embedded += result.length;
    if (embedded > embeddedLimit) throw fail('embedded resources exceed the 64 MiB player limit; use a project ZIP.');
    return result;
  };
  const entry = inline('index.html', ['index.html']);
  let html;
  if (film.scenePlan) {
    const scenes = [];
    for (const scene of film.scenePlan.scenes) {
      const next = { ...scene };
      if (scene.asset) {
        if (scene.layout === 'model3d' && !/\.glb$/i.test(scene.asset)) throw fail('model3d requires a self-contained .glb.');
        next.asset = await entry(scene.asset);
        // The generated scene uses the suffix to select the binary model loader;
        // a URL fragment keeps that suffix without changing the fetched bytes.
        if (scene.layout === 'model3d') next.asset += '#.glb';
      }
      if (scene.operation?.resultAsset) next.operation = { ...scene.operation, resultAsset: await entry(scene.operation.resultAsset) };
      scenes.push(next);
    }
    html = scenePage({ ...film, scenePlan: { ...film.scenePlan, scenes } })
      .replace('\n  window.pixeloopFrame(0);\n', '\n'); // The player owns the first async draw too.
  } else {
    html = (await readLocal(base, 'index.html', textLimit, signal)).toString('utf8');
  }
  const content = await markup(html, entry, setup, Boolean(film.scenePlan));
  signal?.throwIfAborted();
  return content;
}
