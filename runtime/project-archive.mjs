import { randomUUID } from 'node:crypto';
import { lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { makeDelivery } from './composition-delivery.mjs';
import { optionalJson } from './project-files.mjs';
import { shaFile } from './render.mjs';

const format = 5;

async function validArchive(path, versionId, signal) {
  try {
    const meta = await optionalJson(path + '.json');
    if (meta?.format !== format || meta.versionId !== versionId ||
        !Number.isSafeInteger(meta.bytes) || meta.bytes < 22 || !/^[a-f0-9]{64}$/.test(meta.sha256)) return false;
    const file = await lstat(path);
    if (!file.isFile() || file.size !== meta.bytes) return false;
    // Only verify on explicit download. A listing never reads the archive.
    return await shaFile(path, signal) === meta.sha256;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return false;
    throw error;
  }
}

// The caller holds the project writer lock across validation and publication.
// A crash between renames leaves a missing or mismatched receipt, never a hit.
export async function projectArchive({ directory, root, film, versionId, signal }) {
  signal?.throwIfAborted();
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, versionId + '-' + format + '.zip');
  const result = { path, type: 'application/zip' };
  if (await validArchive(path, versionId, signal)) {
    signal?.throwIfAborted();
    return result;
  }
  const temporary = join(directory, randomUUID() + '.zip');
  try {
    await makeDelivery(root, film, 'zip', temporary, { signal });
    signal?.throwIfAborted();
    const bytes = (await lstat(temporary)).size;
    const sha256 = await shaFile(temporary, signal);
    await writeFile(temporary + '.json', JSON.stringify({ format, versionId, bytes, sha256 }),
      { mode: 0o600, signal });
    signal?.throwIfAborted();
    await rename(temporary, path);
    await rename(temporary + '.json', path + '.json');
    return result;
  } finally {
    await Promise.all([temporary, temporary + '.json'].map(file => rm(file, { force: true })));
  }
}
