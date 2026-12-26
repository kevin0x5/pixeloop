#!/usr/bin/env node
import { execFileSync, fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { cpus, tmpdir, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { catalog, filename, produce } from './creative-benchmark-tasks.mjs';
import { prepareMedia, publish, summarize } from './creative-benchmark-review.mjs';

const phases = ['cold', 'hot'];
const arms = ['candidate', 'control'];
const metrics = ['wallMs', 'cpuMs', 'peakRssKiB', 'modelCalls', 'inputTokens', 'outputTokens',
  'modelUsd', 'humanMinutes', 'humanUsd', 'failures', 'retries'];
const unknown = Object.fromEntries(metrics.map(k => [k, null]));
const automatic = { modelCalls: 0, inputTokens: 0, outputTokens: 0, modelUsd: 0, humanMinutes: 0, humanUsd: 0 };
const scope = 'node-worker-only; peak RSS since worker start, including prior phases; wall includes child waits';
const json = file => readFile(file, 'utf8').then(JSON.parse);
async function save(file, value) {
  await writeFile(`${file}.tmp`, JSON.stringify(value, null, 2) + '\n');
  await rename(`${file}.tmp`, file);
}
const digest = async file => createHash('sha256').update(await readFile(file)).digest('hex');
const round = n => Math.round(n * 1000) / 1000;

function manifest(tasks) {
  return tasks.map(({ id, kind, brief, edit, prompt, briefHash }) => ({
    id, kind, brief, edit, prompt, briefHash, ...Object.fromEntries(phases.map(phase => [phase, {
      file: filename({ id, kind }, phase), ...unknown, scope: null,
    }])),
  }));
}

function toolVersion(program, ...args) {
  for (let i = 0; i < 2; i++) {
    try {
      const output = execFileSync(program, args, { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] });
      const version = output.match(/\b\d+(?:\.\d+){1,4}\b/)?.[0];
      if (version) return version;
    } catch (error) {
      if (error.code === 'ENOENT') break;
    }
  }
  return null;
}

function browserVersion(program) {
  if (process.platform === 'darwin' && program.includes('.app/Contents/MacOS/')) {
    const plist = join(dirname(program), '..', 'Info.plist');
    const version = toolVersion('/usr/bin/plutil', '-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', plist);
    if (version) return version;
  }
  return toolVersion(program, '--version');
}

async function environment() {
  const { availableChromium } = await import('../runtime/composition-render.mjs');
  const runtime = await readdir(new URL('../runtime/', import.meta.url));
  const modules = ['creative-benchmark.mjs', 'creative-benchmark-review.mjs', 'creative-benchmark-tasks.mjs',
    ...runtime.filter(name => /\.(mjs|py|m)$/.test(name)).sort().map(name => `../runtime/${name}`)];
  const hashes = await Promise.all(modules.map(async name => [name, await digest(new URL(name, import.meta.url))]));
  return { node: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model,
    logicalCores: cpus().length, ramBytes: totalmem(), browser: browserVersion(availableChromium()),
    ffmpeg: toolVersion('ffmpeg', '-version'), ffprobe: toolVersion('ffprobe', '-version'), sha256: Object.fromEntries(hashes) };
}

// Isolate high-water marks between tasks and arms. The second phase reuses
// the same module cache, browser pool (when available) and working directory.
async function worker({ task, arm, dir, scratch, retries }) {
  try {
    for (const phase of phases) {
      const file = filename(task, phase);
      const output = join(dir, file);
      const attempts = [];
      for (let i = 0; i <= retries; i++) {
        const cpu = process.cpuUsage(), start = performance.now();
        let error = null;
        try {
          await produce(task, arm, phase, scratch, output);
        } catch (e) {
          error = e.code || e.name || 'Error';
          console.error(task.id, arm, phase, `#${i + 1}`, e.message);
        }
        const elapsed = performance.now() - start, used = process.cpuUsage(cpu);
        attempts.push({ wallMs: round(elapsed), cpuMs: (used.user + used.system) / 1000,
          peakRssKiB: process.resourceUsage().maxRSS, error });
        if (!error) break;
      }
      const failures = attempts.filter(a => a.error).length;
      const ok = failures < attempts.length;
      const sum = k => round(attempts.reduce((n, a) => n + a[k], 0));
      process.send({ phase, status: ok ? 'ok' : 'failed', file: ok ? file : null, attempts, scope,
        wallMs: sum('wallMs'), cpuMs: sum('cpuMs'), peakRssKiB: attempts.at(-1).peakRssKiB,
        ...automatic, retries: attempts.length - 1, failures });
      if (!ok) break;
    }
  } finally {
    if (task.kind !== 'audio') {
      const { closeCompositionBrowsers } = await import('../runtime/composition-render.mjs');
      await closeCompositionBrowsers();
    }
  }
}

async function generate(task, arm, dir, retries) {
  const scratch = await mkdtemp(join(tmpdir(), 'creative-work-'));
  const records = [];
  try {
    const child = fork(import.meta.filename, ['--worker'], { execArgv: [] });
    const exit = new Promise((done, fail) => {
      child.on('message', row => records.push(row));
      child.on('error', fail);
      child.on('close', done);
    });
    child.send({ task, arm, dir, scratch, retries });
    const code = await exit;
    if (code !== 0 && records.length < phases.length) {
      records.push({ phase: phases[records.length], ...unknown, status: 'failed', failures: 1, error: 'worker-exit' });
    }
    if (records.length === 1) records.push({ phase: 'hot', ...unknown, status: 'skipped' });
    for (const row of records) if (row.file) row.sha256 = await digest(join(dir, row.file));
    return records;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function importControl(task, baseline, source, dir) {
  const matches = source.filter(t => t.id === task.id);
  const [entry] = matches;
  if (matches.length !== 1 || entry.briefHash !== task.briefHash || entry.prompt !== task.prompt) {
    throw new Error(`${task.id}: 对照题目或规格不符`);
  }
  const rows = [];
  for (const phase of phases) {
    const data = entry[phase];
    if (!data && phase === 'cold') {
      rows.push({ phase, ...unknown, status: 'unknown' });
      continue;
    }
    const file = filename(task, phase);
    if (data?.file !== file || (data.status && data.status !== 'ok')) throw new Error(`${task.id}: 缺少有效对照 ${file}`);
    const row = { phase, file, status: 'ok', ...unknown, scope: data.scope || null };
    for (const k of metrics) {
      if (data[k] == null) continue;
      if (!Number.isFinite(data[k]) || data[k] < 0 ||
          (['modelCalls', 'inputTokens', 'outputTokens', 'failures', 'retries'].includes(k) && !Number.isInteger(data[k]))) {
        throw new Error(`${task.id}: 对照成本字段 ${k} 无效`);
      }
      row[k] = data[k];
    }
    if ((row.cpuMs != null || row.peakRssKiB != null) && !row.scope) throw new Error(`${task.id}: 对照 CPU/RSS 需注明范围`);
    await copyFile(join(baseline, file), join(dir, file));
    row.sha256 = await digest(join(dir, file));
    if (data.sha256 && data.sha256 !== row.sha256) throw new Error(`${file}: 对照摘要不符`);
    rows.push(row);
  }
  return rows;
}

function costs(records) {
  const groups = Map.groupBy(records, r => [r.arm, r.kind, r.phase].join('/'));
  return Object.fromEntries([...groups].map(([group, rows]) => {
    const stats = {};
    for (const key of metrics) {
      const values = rows.map(r => r[key]).filter(Number.isFinite).sort((a, b) => a - b);
      const n = values.length;
      stats[key] = { n, p50: n ? values[Math.ceil(n / 2) - 1] : null, p95: n ? values[Math.ceil(n * .95) - 1] : null,
        ...(key !== 'peakRssKiB' && { sum: n ? Number(values.reduce((a, b) => a + b, 0).toPrecision(12)) : null }) };
    }
    return [group, { planned: rows.length, completed: rows.filter(r => r.status === 'ok').length, stats }];
  }));
}

async function reuseArm(previous, resume, task, arm, dir) {
  if (!previous) return null;
  const rows = previous.records.filter(row => row.id === task.id && row.arm === arm);
  // Never combine a fresh hot phase with a cold phase from a different worker.
  if (rows.length !== phases.length || rows.some(row => row.status !== 'ok')) return null;
  for (const [index, phase] of phases.entries()) {
    const row = rows[index];
    const file = filename(task, phase);
    if (row.phase !== phase || row.file !== file || row.kind !== task.kind || row.imported) {
      throw new Error(`${task.id} 的历史记录与题目不符，请重新生成。`);
    }
    const target = join(dir, file);
    await copyFile(join(resume, arm, file), target);
    if (await digest(target) !== row.sha256) throw new Error(`${file} 内容已改变，请重新生成。`);
  }
  return rows.map(row => ({ ...row, resumed: true }));
}

async function run(tasks, { out, smoke, baseline, seed, retries = '0', resume }) {
  if (!/^[0-3]$/.test(retries)) throw new Error('--retries 取 0–3');
  if (resume && baseline) throw new Error('续跑只支持本地双方案，不可同时导入外部对照。');
  const source = baseline ? await json(join(baseline, 'manifest.json')) : null;
  if (baseline && !Array.isArray(source)) throw new Error('对照清单须为数组');
  const report = { version: 2, smoke: !!smoke, started: new Date().toISOString(), control: baseline ? 'file' : 'local-variant',
    env: await environment(),
    plannedPairs: tasks.length, retries: Number(retries), records: [], excluded: [], pairs: 0 };
  const previous = resume && await json(join(resume, 'run.json'));
  if (resume) {
    const changed = ['version', 'smoke', 'control', 'retries', 'plannedPairs'].filter(k => previous?.[k] !== report[k]);
    for (const [key, value] of Object.entries(report.env)) {
      if (!isDeepStrictEqual(previous?.env?.[key], value)) changed.push(key);
    }
    if (changed.length || !Array.isArray(previous?.records)) {
      throw new Error(`评测设置或版本不同（${changed.join(', ') || 'records'}），请重新生成。`);
    }
    report.resumedFrom = previous.started;
  }
  if (out) {
    out = resolve(out);
    await mkdir(out, { mode: 0o700 });
  } else out = await mkdtemp(join(tmpdir(), 'creative-benchmark-'));
  console.log(`Output: ${out}`);
  const dirs = {}, manifests = {};
  for (const arm of arms) {
    dirs[arm] = join(out, arm);
    manifests[arm] = manifest(tasks);
    await mkdir(dirs[arm]);
  }
  const pairs = [];
  const scratch = await mkdtemp(join(tmpdir(), 'creative-review-'));
  try {
    for (const [index, task] of tasks.entries()) {
      const { id, kind } = task;
      const hot = {};
      // Counterbalance local execution order without using the blind key.
      for (const arm of index % 2 ? [...arms].reverse() : arms) {
        const dir = dirs[arm], imported = !!baseline && arm === 'control';
        const cached = await reuseArm(previous, resume, task, arm, dir);
        const rows = cached ?? (imported ? await importControl(task, baseline, source, dir)
          : await generate(task, arm, dir, Number(retries)));
        for (const row of rows) {
          report.records.push({ id, kind, arm, imported, ...row });
          manifests[arm][index][row.phase] = row.status === 'unknown' ? null : row;
          if (row.phase === 'hot' && row.status === 'ok') hot[arm] = row;
        }
        await save(join(out, 'run.json'), report);
        console.log(id, arm, cached ? '已复用' : '', rows.map(r => `${r.phase}:${r.status} ${r.wallMs ?? '—'}ms`).join(' '));
      }
      if (!hot.candidate || !hot.control) report.excluded.push({ id, reason: 'generation-failed' });
      else {
        const media = [];
        try {
          for (const arm of arms) media.push(await prepareMedia(task, join(dirs[arm], hot[arm].file), scratch));
          pairs.push({ task, hashes: arms.map(arm => hot[arm].sha256), media });
          report.pairs++;
        } catch (e) {
          report.excluded.push({ id, reason: 'media-validation-failed' });
          console.error(id, e.message);
        }
      }
      await save(join(out, 'run.json'), report);
    }
    for (const arm of arms) await save(join(dirs[arm], 'manifest.json'), manifests[arm]);
    if (pairs.length) {
      await publish(out, pairs, seed);
      console.log(`Review: ${pairs.length}/${tasks.length} pairs · review.html`);
    }
    if (report.excluded.length) process.exitCode = 1;
    report.finished = new Date().toISOString();
  } finally {
    await rm(scratch, { recursive: true, force: true });
    await save(join(out, 'run.json'), { ...report, costs: costs(report.records) });
  }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    smoke: { type: 'boolean' }, full: { type: 'boolean' }, catalog: { type: 'boolean' }, help: { type: 'boolean' },
    out: { type: 'string' }, baseline: { type: 'string' }, seed: { type: 'string' }, retries: { type: 'string' },
    summarize: { type: 'string' }, resume: { type: 'string' },
  } });
  if (values.summarize) {
    const result = summarize(await json(values.summarize), await Promise.all(positionals.map(json)));
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (positionals.length || (values.smoke && values.full) || values.seed === '' ||
      values.baseline === '' || values.resume === '') throw new Error('参数冲突或为空，见 --help');
  if (values.help || !(values.catalog || values.smoke || values.full)) {
    console.log(`node scripts/creative-benchmark.mjs --catalog [--smoke]
node scripts/creative-benchmark.mjs (--smoke | --full) [--out NEW_DIR] [--baseline DIR | --resume DIR] [--seed SECRET] [--retries 0..3]
node scripts/creative-benchmark.mjs --summarize DIR/key.json [ballot-*.json]`);
    return;
  }
  const tasks = catalog(values.smoke);
  if (values.catalog) console.log(JSON.stringify(manifest(tasks), null, 2));
  else await run(tasks, values);
}

if (process.send && process.argv[2] === '--worker') {
  process.once('message', request => worker(request).catch(e => { console.error(e.message); process.exitCode = 1; }));
} else {
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
}
