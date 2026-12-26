import { mkdir } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { hash, Invalid, isId } from './domain.mjs';

// Each project (or separately managed file, e.g. an inbox manifest) has an
// independent SQLite writer lock. The OS releases it when an owner exits;
// no writer can mistake a slow operation for an expired filesystem lease.
export async function withCompositionWriteLock(root, scope, task, signal) {
  signal?.throwIfAborted();
  const { DatabaseSync } = await import('node:sqlite');
  const directory = join(root, '.write-locks');
  const key = isId(scope) ? scope : hash(relative(resolve(root), resolve(scope)));
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(join(directory, `${key}.sqlite`));
  const deadline = AbortSignal.timeout(300_000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    database.exec('PRAGMA busy_timeout = 0');
    let interval = 16;
    for (;;) {
      signal?.throwIfAborted();
      try {
        database.exec('BEGIN IMMEDIATE');
        break;
      } catch (error) {
        const code = error.errcode & 0xff;
        if (code !== 5 && code !== 6) throw error; // SQLITE_BUSY / SQLITE_LOCKED
        try {
          await delay(interval, undefined, { signal: stop });
        } catch (waitError) {
          signal?.throwIfAborted();
          if (!deadline.aborted) throw waitError;
          throw new Invalid('工程正在被另一个入口更新，请在该操作结束后重试。', 409);
        }
        interval = Math.min(interval * 2, 128);
      }
    }
    try { return await task(); }
    finally { database.exec('ROLLBACK'); }
  } finally {
    database.close();
  }
}
