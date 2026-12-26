import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { catalog, filename } from '../scripts/creative-benchmark-tasks.mjs';
import { summarize } from '../scripts/creative-benchmark-review.mjs';

const run = (...args) => promisify(execFile)(process.execPath,
  [join(import.meta.dirname, '../scripts/creative-benchmark.mjs'), ...args]);
const readJson = async file => JSON.parse(await readFile(file, 'utf8'));

test('创作评测的 30 题独立计数，小样与完整交付不混用，无答卷不报胜率', () => {
  const all = catalog(false), small = catalog(true);
  assert.equal(new Set(all.map(task => task.briefHash)).size, 30);
  assert.equal(small.length, 3);
  for (const task of small) {
    const full = all.find(t => t.id === task.id);
    if (task.kind !== 'image') assert.notEqual(full.briefHash, task.briefHash);
    assert.notEqual(filename(task, 'cold'), filename(task, 'hot'));
  }
  assert.ok(summarize({ key: [] }, []).groups.every(g => g.decisiveWinRate === null));
});

test('评测续跑保留原始成本，不拼接不同进程的初稿与改稿，并拒绝被改动的文件', {
  skip: process.env.PIXELOOP_TEST_NATIVE !== '1', timeout: 180_000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'creative-resume-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const first = join(root, 'first'), next = join(root, 'next');
  const saved = join(first, 'run.json');
  await run('--smoke', '--out', first);
  const original = await readJson(saved);
  assert.equal(original.records.length, 12);
  await assert.rejects(run('--full', '--resume', first, '--out', next), /版本不同/);
  const interrupted = original.records.filter(r =>
    !(r.kind === 'audio' && r.arm === 'candidate' && r.phase === 'hot'));
  await writeFile(saved, JSON.stringify({ ...original, records: interrupted }));
  await run('--smoke', '--resume', first, '--out', next);
  const report = await readJson(join(next, 'run.json'));
  assert.equal(report.pairs, 3);
  assert.equal(report.records.length, 12);
  for (const [i, row] of report.records.entries()) {
    if (row.kind === 'audio' && row.arm === 'candidate') assert.equal(row.resumed, undefined);
    else assert.deepEqual(row, { ...original.records[i], resumed: true });
  }
  const [row] = original.records;
  await writeFile(join(first, row.arm, row.file), 'changed');
  await assert.rejects(run('--smoke', '--resume', first, '--out', join(root, 'bad')), /内容已改变/);
});
