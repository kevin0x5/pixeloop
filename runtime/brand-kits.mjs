import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalid, isId } from './domain.mjs';
import { brandPalette } from './composition-brand.mjs';
import { normalizeVibe } from './composition-kit.mjs';
import { styles } from './scene-catalog.mjs';
import { deriveStyleTonalSystem, isTonalStyle, normalizeHex, renderStandardDesignMd, renderTokensCss } from './design-tokens.mjs';

const ASPECT_RATIOS = ['16:9', '4:5', '9:16'];

const BUILTIN_KITS = Object.freeze([
  {
    id: 'builtin-keynote-ice',
    builtin: true,
    name: '深蓝发布会',
    brandName: '',
    palette: { surface: '#050814', text: '#f8fafc', accent: '#38bdf8' },
    style: 'keynote',
    vibe: { preset: 'cyber', energy: 1.1, typeScale: 1.0, glow: 1.15 },
    aspectRatio: '16:9',
  },
  {
    id: 'builtin-luxury-noir',
    builtin: true,
    name: '黑金奢华大片',
    brandName: '',
    palette: { surface: '#090807', text: '#fbf6ec', accent: '#e6c27a' },
    style: 'luxury',
    vibe: { preset: 'warm', energy: 0.95, typeScale: 1.0, glow: 1.05 },
    aspectRatio: '16:9',
  },
  {
    id: 'builtin-aurora-glass',
    builtin: true,
    name: '极光玻璃科技',
    brandName: '',
    palette: { surface: '#040814', text: '#f4f8ff', accent: '#38bdf8' },
    style: 'aurora',
    vibe: { preset: 'cyber', energy: 1.15, typeScale: 1.0, glow: 1.3 },
    aspectRatio: '16:9',
  },
  {
    id: 'builtin-museum-gallery',
    builtin: true,
    name: '美术馆画廊风',
    brandName: '',
    palette: { surface: '#f4f1ea', text: '#141413', accent: '#d9381e' },
    style: 'gallery',
    vibe: { preset: 'swiss', energy: 0.95, typeScale: 1.0, glow: 0.25 },
    aspectRatio: '4:5',
  },
  {
    id: 'builtin-obsidian-volt',
    builtin: true,
    name: '黑曜石极客',
    brandName: '',
    palette: { surface: '#060607', text: '#f4f6f8', accent: '#ccff00' },
    style: 'cyber',
    vibe: { preset: 'obsidian', energy: 1.2, typeScale: 1.05, glow: 1.1 },
    aspectRatio: '16:9',
  },
  {
    id: 'builtin-swiss-gallery',
    builtin: true,
    name: '瑞士画廊高对比',
    brandName: '',
    palette: { surface: '#f6f4ee', text: '#111317', accent: '#e11d48' },
    style: 'swiss',
    vibe: { preset: 'swiss', energy: 1.0, typeScale: 1.0, glow: 0.3 },
    aspectRatio: '4:5',
  },
  {
    id: 'builtin-quiet-graphite',
    builtin: true,
    name: '静谧石墨克制',
    brandName: '',
    palette: { surface: '#121214', text: '#f4f4f5', accent: '#d97706' },
    style: 'graphite',
    vibe: { preset: 'editorial', energy: 0.9, typeScale: 1.0, glow: 0.1 },
    aspectRatio: '16:9',
  },
  {
    id: 'builtin-warm-linen',
    builtin: true,
    name: '温润纸感编辑',
    brandName: '',
    palette: { surface: '#f5f3ee', text: '#18181b', accent: '#1f6f54' },
    style: 'linen',
    vibe: { preset: 'editorial', energy: 0.9, typeScale: 1.0, glow: 0.0 },
    aspectRatio: '4:5',
  },
  {
    id: 'builtin-tonal-expressive',
    builtin: true,
    name: '明朗色阶表达',
    brandName: '',
    palette: { surface: '#f7f2fa', text: '#1d1b20', accent: '#6750a4' },
    style: 'expressive',
    vibe: { preset: 'editorial', energy: 1.0, typeScale: 1.0, glow: 0.0 },
    aspectRatio: '16:9',
  },
  {
    id: 'builtin-precision-dark',
    builtin: true,
    name: '极精密暗夜工程',
    brandName: '',
    palette: { surface: '#08090a', text: '#f7f8f8', accent: '#6366f1' },
    style: 'precision',
    vibe: { preset: 'editorial', energy: 0.95, typeScale: 1.0, glow: 0.1 },
    aspectRatio: '16:9',
  },
]);

export class BrandKitStore {
  #writeChain = Promise.resolve();

  constructor(root) {
    this.root = root;
    this.file = join(root, 'brand-kits.json');
  }

  #serialized(fn) {
    const next = this.#writeChain.then(fn, fn);
    this.#writeChain = next.catch(() => {});
    return next;
  }

  async #readCustom() {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8'));
      return Array.isArray(data) ? data : [];
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }

  async #writeCustom(items) {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const temp = `${this.file}.${randomUUID()}`;
    try {
      await writeFile(temp, JSON.stringify(items, null, 2) + '\n', { mode: 0o600 });
      await rename(temp, this.file);
    } finally {
      await rm(temp, { force: true });
    }
  }

  async list() {
    const custom = await this.#readCustom();
    return [...custom, ...BUILTIN_KITS];
  }

  async get(id) {
    const all = await this.list();
    const found = all.find(k => k.id === id);
    if (!found) throw new Invalid('找不到指定的品牌资产包。', 404);
    return found;
  }

  async save(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new Invalid('请提供有效的品牌资产包信息。');
    }
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 60) throw new Invalid('品牌包名称须在 1–60 个字符内。');
    const brandName = typeof input.brandName === 'string' ? input.brandName.trim().slice(0, 70) : '';
    const palette = input.palette ? brandPalette(input.palette) : undefined;
    if (input.palette && !palette) throw new Invalid('品牌色板须包含有效的十六进制 surface、text、accent。');
    const style = input.style !== undefined ? input.style : undefined;
    if (style !== undefined && !Object.hasOwn(styles, style)) throw new Invalid('请选择有效的视觉风格。');
    const vibe = input.vibe !== undefined ? normalizeVibe(input.vibe) : undefined;
    const aspectRatio = input.aspectRatio !== undefined ? input.aspectRatio : undefined;
    if (aspectRatio !== undefined && !ASPECT_RATIOS.includes(aspectRatio)) {
      throw new Invalid('默认画幅仅支持 16:9、4:5 或 9:16。');
    }

    return this.#serialized(async () => {
      const custom = await this.#readCustom();
      const now = Date.now();
      const existingId = typeof input.id === 'string' && isId(input.id) ? input.id : null;
      const idx = existingId ? custom.findIndex(item => item.id === existingId) : -1;
      if (idx < 0 && custom.length >= 40) throw new Invalid('最多保存 40 个自定义品牌包，请先清理闲置条目。');

      const record = {
        id: idx >= 0 ? custom[idx].id : randomUUID(),
        name,
        brandName,
        ...(palette && { palette }),
        ...(style && { style }),
        ...(vibe && { vibe }),
        ...(aspectRatio && { aspectRatio }),
        createdAt: idx >= 0 ? custom[idx].createdAt : now,
        updatedAt: now,
      };
      if (idx >= 0) custom[idx] = record;
      else custom.unshift(record);
      await this.#writeCustom(custom);
      return record;
    });
  }

  async remove(id) {
    if (!isId(id)) throw new Invalid('内置品牌包不能删除，或品牌包编号无效。');
    return this.#serialized(async () => {
      const custom = await this.#readCustom();
      const next = custom.filter(item => item.id !== id);
      if (next.length === custom.length) throw new Invalid('找不到该自定义品牌包。', 404);
      await this.#writeCustom(next);
      return { id, deleted: true };
    });
  }
}

function kitSystem(kit) {
  const style = kit.style ?? 'precision';
  if (!Object.hasOwn(styles, style)) throw new Invalid('请选择有效的视觉风格。');
  const palette = kit.palette == null ? undefined : {
    surface: normalizeBrandColor(kit.palette.surface, 'surface'),
    text: normalizeBrandColor(kit.palette.text, 'text'),
    accent: normalizeBrandColor(kit.palette.accent, 'accent'),
  };
  return deriveStyleTonalSystem({ style, seed: styles[style].accent, palette, brandName: kit.brandName || kit.name || 'Brand System' });
}

export function exportDesignMd(kit, { tagline = '', archetype = 'loop' } = {}) {
  const aspectRatio = kit.aspectRatio ?? '16:9';
  if (!ASPECT_RATIOS.includes(aspectRatio)) throw new Invalid('默认画幅仅支持 16:9、4:5 或 9:16。');
  return renderStandardDesignMd(kitSystem(kit), {
    tagline, archetype, style: kit.style ?? 'precision', aspectRatio, brandName: kit.brandName ?? (kit.name || 'Brand System'),
    kitName: kit.name || undefined,
  });
}

export function exportTokensCss(kit) {
  return renderTokensCss(kitSystem(kit), { brandAliases: true });
}

const MAX_SOURCE_BYTES = 256 * 1024;
const MAX_YAML_LINES = 512;
const MAX_YAML_DEPTH = 8;
const scalarFields = new Set(['name', 'kitName', 'style', 'aspectRatio', 'variant',
  'tokens.colors.canvas', 'tokens.colors.inkPrimary', 'tokens.colors.primary']);
const mappingFields = new Set(['tokens', 'tokens.colors', 'tokens.shape', 'tokens.motion']);

function boundedSource(value, label) {
  if (typeof value !== 'string') throw new Invalid(`请提供有效的 ${label} 内容。`);
  if (value.length > MAX_SOURCE_BYTES || Buffer.byteLength(value) > MAX_SOURCE_BYTES)
    throw new Invalid(`${label} 内容不能超过 256 KiB。`);
  if (!value.trim()) throw new Invalid(`请提供有效的 ${label} 内容。`);
  return value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function yamlError(line, detail) {
  return new Invalid(`DESIGN.md YAML 第 ${line} 行：${detail}。`);
}

// Only single-line block mappings and scalars. No general YAML coercion,
// anchors, merges, tags, flow collections or executable values.
function yamlScalar(raw, line) {
  if (!raw || raw.startsWith('#')) return undefined;
  if (raw.startsWith('"')) {
    const quoted = /^("(?:[^"\\]|\\.)*")(?:[ \t]+#.*|[ \t]*)$/.exec(raw);
    if (quoted) {
      try { return JSON.parse(quoted[1]); } catch { /* Invalid quoted value. */ }
    }
  } else if (raw.startsWith("'")) {
    const quoted = /^'((?:[^']|'')*)'(?:[ \t]+#.*|[ \t]*)$/.exec(raw);
    if (quoted) return quoted[1].replace(/''/g, "'");
  } else {
    const plain = raw.replace(/[ \t]+#.*$/, '').trimEnd();
    if (!/^[\[\]{}!&*|>@`%,?:]/.test(plain) && !/^-(?:[ \t]|$)|:(?:[ \t]|$)/.test(plain)) return plain;
  }
  throw yamlError(line, '仅支持单行值，请为含特殊字符的值加引号');
}

function designFrontmatter(lines) {
  const values = new Map();
  if (!/^---[ \t]*$/.test(lines[0])) return { values, body: lines };
  const levels = [{ indent: 0, path: '', keys: new Set() }];
  let parent;
  for (let i = 1; i < lines.length && i <= MAX_YAML_LINES; i++) {
    const line = lines[i];
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) return { values, body: lines.slice(i + 1) };
    if (/^ *($|#)/.test(line) || !line.trim()) continue;
    if (line.length > 2048) throw yamlError(i + 1, '单行不能超过 2048 个字符');
    const entry = /^( *)([a-z][\w-]*|'[a-z][\w-]*'|"[a-z][\w-]*")[ ]*:(?:[ \t]+(.*))?$/is.exec(line);
    if (!entry) throw yamlError(i + 1, '仅支持使用空格缩进的键值映射');
    const [, spaces, rawKey, raw = ''] = entry;
    const key = /^[a-z]/i.test(rawKey) ? rawKey : rawKey.slice(1, -1);
    const indent = spaces.length;
    let level = levels.at(-1);
    if (indent > level.indent) {
      if (!parent || levels.length === MAX_YAML_DEPTH) throw yamlError(i + 1, '缩进层级无效');
      level = { indent, path: parent, keys: new Set() };
      levels.push(level);
    } else {
      while (indent < levels.at(-1).indent) levels.pop();
      level = levels.at(-1);
      if (indent !== level.indent) throw yamlError(i + 1, '缩进不一致');
    }
    if (level.keys.has(key)) throw yamlError(i + 1, `不应重复定义 ${key}`);
    level.keys.add(key);
    const path = level.path ? `${level.path}.${key}` : key;
    const value = yamlScalar(raw, i + 1);
    if (value === undefined && scalarFields.has(path))
      throw yamlError(i + 1, `${path} 缺少值，十六进制颜色需加引号`);
    if (value !== undefined && mappingFields.has(path)) throw yamlError(i + 1, `${path} 需要使用缩进映射`);
    if (scalarFields.has(path)) values.set(path, value);
    parent = value === undefined ? path : undefined;
  }
  throw new Invalid('DESIGN.md 的 YAML 区块需要在 512 行内用 --- 或 ... 结束。');
}

function legacyDesign(lines) {
  const fields = new Map();
  let title, fence;
  for (const line of lines) {
    const block = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (block) {
      if (!fence) fence = block[1];
      else if (block[1].startsWith(fence) && !block[2].trim()) fence = undefined;
      continue;
    }
    if (fence) continue;
    title ??= /^# +(?:DESIGN\.md\s*[—–-]\s*)?(.+)/i.exec(line)?.[1]?.trim();
    const field = /^\s*(?:[-*+] +)?\*\*(Brand Name|Surface|Primary Text|Accent|Visual Style|Default Aspect Ratio)\*\*\s*[:：]\s*(.*)$/i.exec(line);
    if (!field) continue;
    const key = field[1].toLowerCase(), raw = field[2].trim();
    if (!fields.has(key) && raw) {
      fields.set(key, /^`([^`]+)`/.exec(raw)?.[1]?.trim() ??
        (key === 'brand name' ? raw : raw.split(/\s+/, 1)[0]));
    }
  }
  return { fields, title };
}

function cssPalette(source) {
  // Strip CSS comments before reading declarations. This is a token migration,
  // not a stylesheet interpreter; literal --px-* roles beat the legacy names.
  const chunks = [];
  let begin = 0, comment;
  while ((comment = source.indexOf('/*', begin)) !== -1) {
    chunks.push(source.slice(begin, comment), ' ');
    const end = source.indexOf('*/', comment + 2);
    begin = end < 0 ? source.length : end + 2;
  }
  chunks.push(source.slice(begin));
  const values = new Map();
  for (const [, key, value] of chunks.join('').matchAll(/(?:^|[;{\n])[ \t]*--(px-canvas|px-ink-primary|px-primary|brand-surface|brand-text|brand-accent)[ \t\n]*:[ \t\n]*([^;}\n]*)/gi)) {
    values.set(key.toLowerCase(), value.replace(/[ \t]*![ \t]*important[ \t]*$/i, '').trim());
  }
  return {
    surface: values.get('px-canvas') ?? values.get('brand-surface'),
    text: values.get('px-ink-primary') ?? values.get('brand-text'),
    accent: values.get('px-primary') ?? values.get('brand-accent'),
  };
}

function normalizeBrandColor(value, role) {
  if (typeof value !== 'string' || !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim()))
    throw new Invalid(`品牌色 ${role} 需要使用 #RGB 或 #RRGGBB。`);
  return normalizeHex(value);
}

function importedKit({ palette, name, kitName, style, aspectRatio }, fallback, label) {
  const displayName = name ?? fallback.brandName ?? 'Imported Brand';
  if (typeof displayName !== 'string') throw new Invalid('品牌名称需要使用文字。');
  const brandName = displayName.trim().slice(0, 70);
  const suffix = ` (${label})`;
  const savedName = kitName ?? fallback.name ?? ((brandName || 'Imported Brand').slice(0, 60 - suffix.length) + suffix);
  if (typeof savedName !== 'string' || !savedName.trim() || savedName.trim().length > 60)
    throw new Invalid('品牌包名称须在 1–60 个字符内。');
  style ??= fallback.style ?? 'graphite';
  if (!Object.hasOwn(styles, style)) throw new Invalid('请选择有效的视觉风格。');
  aspectRatio ??= fallback.aspectRatio ?? '16:9';
  if (!ASPECT_RATIOS.includes(aspectRatio)) throw new Invalid('默认画幅仅支持 16:9、4:5 或 9:16。');
  return {
    name: savedName.trim(), brandName, style, aspectRatio,
    palette: brandPalette({
      surface: normalizeBrandColor(palette.surface ?? fallback.palette?.surface ?? '#121214', 'surface'),
      text: normalizeBrandColor(palette.text ?? fallback.palette?.text ?? '#f4f4f5', 'text'),
      accent: normalizeBrandColor(palette.accent ?? fallback.palette?.accent ?? '#d97706', 'accent'),
    }),
  };
}

export function importDesignMd(markdown, fallback = {}) {
  const { values, body } = designFrontmatter(boundedSource(markdown, 'DESIGN.md').split('\n'));
  const { fields, title } = legacyDesign(body);
  const css = cssPalette(body.join('\n'));
  if (!values.size && !fields.size && !title && Object.values(css).every(value => value === undefined))
    throw new Invalid('DESIGN.md 中未找到 Pixeloop 品牌字段。');
  const proseStyle = fields.get('visual style')?.toLowerCase();
  const proseAspect = fields.get('default aspect ratio');
  const variant = values.get('variant');
  return importedKit({
    name: values.get('name') ?? fields.get('brand name') ?? title,
    kitName: values.get('kitName'),
    style: values.get('style') ?? (Object.hasOwn(styles, proseStyle) ? proseStyle : isTonalStyle(variant) ? variant : undefined),
    aspectRatio: values.get('aspectRatio') ?? (ASPECT_RATIOS.includes(proseAspect) ? proseAspect : undefined),
    palette: {
      surface: values.get('tokens.colors.canvas') ?? fields.get('surface') ?? css.surface,
      text: values.get('tokens.colors.inkPrimary') ?? fields.get('primary text') ?? css.text,
      accent: values.get('tokens.colors.primary') ?? fields.get('accent') ?? css.accent,
    },
  }, fallback, 'DESIGN.md');
}

// Also suitable for old tokens.css without DESIGN.md metadata. The caller can
// supply kit name, style and aspect ratio as fallbacks.
export function importTokensCss(css, fallback = {}) {
  const palette = cssPalette(boundedSource(css, 'tokens.css'));
  if (Object.values(palette).every(value => value === undefined)) throw new Invalid('tokens.css 中未找到品牌色变量。');
  return importedKit({ palette }, fallback, 'tokens.css');
}
