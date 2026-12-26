import { lstat, mkdtemp, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { dirname, join } from 'node:path';
import { hash } from './domain.mjs';
import { shaFile } from './render.mjs';

// Media is immutable once published. Remember file changes between short
// library polls, and share the same verification across player range requests.
const checks = new Map();
const stamp = info => hash([info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String));

function identity(info) {
  if (!info.isFile() || !info.size) return null;
  return { mediaBytes: Number(info.size), mediaStamp: stamp(info) };
}

export async function mediaIdentity(path) {
  return identity(await lstat(path, { bigint: true }));
}

// Published jobs are written after the movie. A strictly later status change
// on the same filesystem proves we have left the movie's timestamp tick.
async function pastWriteTick(path, info) {
  if (Date.now() - Number(info.ctimeNs / 1_000_000n) >= 2_000) return true;
  const later = stat => stat.dev === info.dev && stat.ctimeNs > info.ctimeNs;
  const job = await lstat(join(dirname(path), 'job.json'), { bigint: true }).catch(() => null);
  if (!job?.isFile()) return false;
  if (later(job)) return true;
  // A fast export can put both files on the same tick. Check a fresh temporary
  // directory before hashing. Elapsed wall time alone is not proof. Never
  // write to the movie directory or trust a clock on another filesystem.
  await delay(12);
  let probe;
  try {
    probe = await mkdtemp(join(tmpdir(), 'pixeloop-clock-'));
    return later(await lstat(probe, { bigint: true }));
  } catch {
    return false;
  } finally {
    if (probe) await rmdir(probe).catch(() => {});
  }
}

export async function matchesMedia(path, record, { access = false } = {}) {
  try {
    const info = await lstat(path, { bigint: true });
    const file = identity(info);
    if (!file || (record.mediaBytes != null && file.mediaBytes !== record.mediaBytes)) return false;
    if (!record.mediaDigest) return true; // Older jobs only recorded the size.
    const key = file.mediaStamp + ':' + record.mediaDigest;
    const previous = checks.get(path);
    if (previous?.key === key && (previous.pending || previous.stable)) return await previous.result;
    // Do not read the entire library into a hash on startup. Older jobs
    // without stamps are verified on first use, just like a fresh download.
    if (!access && !previous && (!record.mediaStamp || record.mediaStamp === file.mediaStamp)) return true;
    // Two writes within a filesystem clock tick can have identical stamps.
    // Share concurrent reads, but only cache a digest checked after that window.
    const entry = { key, pending: true, stable: false };
    entry.result = (async () => {
      entry.stable = await pastWriteTick(path, info);
      if (await shaFile(path) !== record.mediaDigest) return false;
      return (await mediaIdentity(path))?.mediaStamp === file.mediaStamp;
    })();
    if (!previous && checks.size >= 256) checks.delete(checks.keys().next().value);
    checks.set(path, entry);
    try { return await entry.result; }
    catch (error) {
      if (checks.get(path) === entry) checks.delete(path);
      throw error;
    } finally {
      entry.pending = false;
    }
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}
