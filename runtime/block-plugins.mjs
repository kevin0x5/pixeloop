import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalid } from './domain.mjs';
import { sceneBlocks } from './composition-blocks.mjs';
import { layouts, motions } from './scene-catalog.mjs';

const VALID_LAYOUTS = new Set(Object.keys(layouts));
const VALID_MOTIONS = new Set(Object.keys(motions));
const VALID_TRANSITIONS = new Set(['cut', 'blend', 'wipe', 'zoom', 'match']);
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,48}$/;

function validatePluginSpec(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Invalid('动效插件配置须为 JSON 对象。');
  const id = String(raw.id ?? '').trim().toLowerCase();
  if (!ID_PATTERN.test(id)) throw new Invalid('插件 ID 须为 2–49 位小写字母、数字或连字符。');
  if (Object.hasOwn(sceneBlocks, id)) throw new Invalid(`插件 ID「${id}」与内置片段冲突，请换一个名称。`);
  const title = String(raw.title ?? '').trim();
  if (!title || title.length > 40) throw new Invalid('插件名称须为 1–40 字。');
  const description = String(raw.description ?? '').trim().slice(0, 140) || '自定义本地动效积木。';
  const seconds = Number(raw.seconds ?? 4);
  if (!Number.isFinite(seconds) || seconds < 1 || seconds > 20) throw new Invalid('插件默认时长须在 1–20 秒之间。');
  const tpl = raw.template;
  if (!tpl || typeof tpl !== 'object' || Array.isArray(tpl)) throw new Invalid('插件缺少 template 镜头模板定义。');
  const layout = String(tpl.layout ?? 'list');
  if (!VALID_LAYOUTS.has(layout)) throw new Invalid(`不支持的布局类型：${layout}`);
  const motion = String(tpl.motion ?? 'stagger');
  if (!VALID_MOTIONS.has(motion)) throw new Invalid(`不支持的动效模式：${motion}`);
  const transition = String(tpl.transition ?? 'cut');
  if (!VALID_TRANSITIONS.has(transition)) throw new Invalid(`不支持的转场模式：${transition}`);

  const cleanTemplate = {
    layout,
    motion,
    transition,
    ...(Array.isArray(tpl.lines) && { lines: tpl.lines.slice(0, 8).map(v => String(v).trim()).filter(Boolean) }),
    ...(Array.isArray(tpl.values) && { values: tpl.values.slice(0, 8).map(v => ({ label: String(v?.label ?? '').trim(), value: Number(v?.value ?? 0) })).filter(v => v.label) }),
    ...(tpl.lanes && typeof tpl.lanes === 'object' && { lanes: tpl.lanes }),
    ...(tpl.code && typeof tpl.code === 'object' && { code: tpl.code }),
    ...(tpl.terminal && typeof tpl.terminal === 'object' && { terminal: tpl.terminal }),
    ...(tpl.flow && typeof tpl.flow === 'object' && { flow: tpl.flow }),
    ...(Array.isArray(tpl.objects) && { objects: tpl.objects }),
  };

  // Static safety & completeness check (mirrors composition-lint quality bar).
  const checks = [];
  if (layout === 'list' && !(cleanTemplate.lines?.length)) checks.push('list 布局建议提供至少 1 条默认 lines 文案。');
  if (layout === 'chart' && !(cleanTemplate.values?.length >= 2)) checks.push('chart 布局至少需要 2 条默认 values 数据。');
  if (layout === 'code' && !cleanTemplate.code?.source) checks.push('code 布局需要提供默认 code.source 代码块。');
  if (layout === 'terminal' && !cleanTemplate.terminal?.command) checks.push('terminal 布局需要提供默认 terminal.command 命令。');
  if (layout === 'flow' && !(cleanTemplate.flow?.nodes?.length >= 2)) checks.push('flow 布局至少需要 2 个默认节点。');
  if (checks.length) throw new Invalid(`插件预检未通过：${checks.join(' ')}`);

  return {
    id,
    title,
    description,
    kind: layout,
    seconds,
    author: String(raw.author ?? 'local').trim().slice(0, 40) || 'local',
    tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 6).map(t => String(t).trim()).filter(Boolean) : [],
    template: cleanTemplate,
    verified: true,
    updatedAt: new Date().toISOString(),
  };
}

// Local-first pluggable Motion Blocks registry stored in $PIXELOOP_DATA/blocks/<id>/block.json.
export class BlockPluginStore {
  constructor(dataDir) {
    this.dir = join(dataDir, 'blocks');
  }

  async loadCustom() {
    let entries;
    try {
      entries = await readdir(this.dir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
    const items = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !ID_PATTERN.test(entry.name)) continue;
      try {
        const spec = JSON.parse(await readFile(join(this.dir, entry.name, 'block.json'), 'utf8'));
        if (spec?.id === entry.name && spec.template) items.push({ ...spec, builtin: false });
      } catch {}
    }
    return items.sort((a, b) => a.id.localeCompare(b.id));
  }

  async list() {
    const builtins = Object.entries(sceneBlocks).map(([id, info]) => ({
      id,
      title: info.title,
      kind: info.kind,
      seconds: info.seconds,
      description: info.description,
      builtin: true,
      verified: true,
    }));
    const custom = await this.loadCustom();
    return [...builtins, ...custom];
  }

  async get(id) {
    if (Object.hasOwn(sceneBlocks, id)) {
      return { id, ...sceneBlocks[id], builtin: true, verified: true };
    }
    if (!ID_PATTERN.test(String(id ?? ''))) return null;
    try {
      const spec = JSON.parse(await readFile(join(this.dir, id, 'block.json'), 'utf8'));
      return spec?.id === id ? { ...spec, builtin: false } : null;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async install(spec) {
    const clean = validatePluginSpec(spec);
    const folder = join(this.dir, clean.id);
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(join(folder, 'block.json'), JSON.stringify(clean, null, 2) + '\n', { mode: 0o600 });
    return { ...clean, builtin: false };
  }

  async remove(id) {
    if (Object.hasOwn(sceneBlocks, id)) throw new Invalid('内置动效积木不可删除。');
    if (!ID_PATTERN.test(String(id ?? ''))) throw new Invalid('无效的插件 ID。');
    const folder = join(this.dir, id);
    const existing = await this.get(id);
    if (!existing) throw new Invalid('找不到该本地动效插件。');
    await rm(folder, { recursive: true, force: true });
    return { removed: id };
  }

  async instantiatePlugin(blockId, sceneId, fps, fields = {}) {
    const plugin = await this.get(blockId);
    if (!plugin || plugin.builtin) return null;
    const frames = fields.frames ?? Math.max(6, Math.round(plugin.seconds * fps));
    return {
      id: sceneId,
      title: fields.title ?? plugin.title,
      frames,
      ...plugin.template,
      ...fields,
    };
  }
}
