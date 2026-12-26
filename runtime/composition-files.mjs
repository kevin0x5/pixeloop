import { realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { hash, Invalid } from './domain.mjs';

export function requestId(action, ...input) {
  return `${action}-${hash(input).slice(0, 32)}`;
}

export function projectPath(name) {
  if (typeof name !== 'string' || name.length > 512 ||
      !name.split('/').every(part => /^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u.test(part)))
    throw new Invalid('工程文件须使用有效的相对路径。');
  return name;
}

export async function workspaceAsset(workspace, source) {
  if (!workspace || !isAbsolute(workspace)) throw new Invalid('当前会话没有可读取的素材目录。');
  const root = await realpath(workspace);
  const file = await realpath(resolve(root, source));
  const path = relative(root, file);
  if (!path || path === '..' || path.startsWith(`..${sep}`) || isAbsolute(path))
    throw new Invalid('只能导入当前会话工作目录内的文件。');
  return file;
}

export async function patchFiles(backend, { projectId, revision, versionId, replacements, summary, shots, batchFeedback }, signal) {
  if (!Array.isArray(replacements) || !replacements.length) throw new Invalid('请指定至少一个替换片段。');
  const files = new Map();
  for (const { path, before, after } of replacements) {
    if (!files.has(path)) {
      const current = await backend.read({ projectId, path, length: 2_097_152 }, signal);
      if (current.revision !== revision || current.versionId !== versionId) throw new Invalid('VERSION_CONFLICT: 工程已更新。', 409);
      if (current.file?.nextOffset !== null) throw new Invalid('源文件超出当前精确替换的读取范围。');
      files.set(path, current.file.content);
    }
    const content = files.get(path);
    const index = content.indexOf(before);
    if (!before || index < 0 || content.indexOf(before, index + 1) !== -1)
      throw new Invalid(`精确替换在 ${path} 中须命中一次。`);
    files.set(path, content.slice(0, index) + after + content.slice(index + before.length));
  }
  return backend.save({ projectId, revision, versionId, summary, ...(batchFeedback&&{batchFeedback}), ...(shots!==undefined&&{shots}),
    files: [...files].map(([path, content]) => ({ path, content })) }, signal);
}
