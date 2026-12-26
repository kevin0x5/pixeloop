import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { writeZip } from '../runtime/zip-export.mjs';
import { shaFile } from '../runtime/render.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-recovery-'));
  const backend = new NativeComposition({ root });
  t.after(async () => { await backend.close(); await rm(root, { recursive: true, force: true }); });
  const first = await backend.create({ title: 'Morning', brief: 'A train at dawn' });
  return { backend, first, root };
}

async function movie(root, { projectId, versionId }) {
  const id = randomUUID();
  const directory = join(root, projectId, 'exports', id);
  await mkdir(directory, { recursive: true });
  const path = join(directory, 'film.mp4');
  await writeFile(path, Buffer.alloc(128, 1));
  const record = { id, projectId, versionId, state: 'completed', started: Date.now(),
    mediaBytes: 128, mediaDigest: await shaFile(path) };
  await writeFile(join(directory, 'job.json'), JSON.stringify(record));
  return { id, path };
}

test('restoring an earlier cut restores its brief even across a restart and a second undo', async t => {
  const { backend, first, root } = await fixture(t);
  const next = await backend.updateRequirements({ ...first, feedback: 'Change to dusk' });
  const reopened = new NativeComposition({ root });
  t.after(() => reopened.close());
  const undo = await reopened.restoreVersion({ ...next, targetVersionId: first.versionId });
  assert.equal((await reopened.read(undo)).requirements, 'A train at dawn');
  const redo = await reopened.restoreVersion({ ...undo, targetVersionId: next.versionId });
  assert.equal((await reopened.read(redo)).requirements, next.requirements);
  const again = await reopened.restoreVersion({ ...redo, targetVersionId: undo.versionId });
  assert.equal((await reopened.read(again)).requirements, 'A train at dawn');
});

test('a damaged project must not hide healthy library entries or prevent saving a prior MP4', async t => {
  const { backend, first, root } = await fixture(t);
  const good = await backend.create({ title: 'Seaside', brief: 'Waves' });
  const saved = await movie(root, first);
  const manifest = join(backend.version(first.projectId, first.versionId), 'composition.json');
  const content = await readFile(manifest);
  await writeFile(manifest, '{');
  const projects = await backend.list();
  assert.equal(projects.find(p => p.projectId === good.projectId).title, good.title);
  const broken = projects.find(p => p.projectId === first.projectId);
  assert.equal(broken.unavailable, true);
  assert.equal(broken.deliveryId, saved.id);
  assert.equal(await backend.exportFile(first.projectId, saved.id), saved.path);
  await assert.rejects(backend.read(first));
  await writeFile(manifest, content);
  assert.ok(!(await backend.list()).find(p => p.projectId === first.projectId).unavailable);
  await writeFile(join(root, first.projectId, 'head.json'), '{');
  assert.ok((await backend.list()).some(p => p.projectId === good.projectId));
});

test('replacing an MP4 with different bytes of the same size invalidates the download', async t => {
  const { backend, first, root } = await fixture(t);
  const file = await movie(root, first);
  assert.equal(await backend.exportFile(first.projectId, file.id), file.path);
  await writeFile(file.path, Buffer.alloc(128, 2));
  await assert.rejects(backend.exportFile(first.projectId, file.id), { status: 404 });
  assert.equal((await backend.list())[0].deliveryId, undefined);
  assert.equal((await backend.read(first)).deliveries.length, 0);
  await writeFile(file.path, Buffer.alloc(128, 1));
  assert.equal(await backend.exportFile(first.projectId, file.id), file.path);
});

test('an old confirmation cannot delete a newer cut in a second window', async t => {
  const { backend, first } = await fixture(t);
  const newer = await backend.updateRequirements({ ...first, feedback: 'Keep the train' });
  await assert.rejects(backend.deleteProject(first), { status: 409 });
  assert.equal((await backend.state(first.projectId)).versionId, newer.versionId);
});

test('emptying the local cache keeps undo, exported files and resumable renders', async t => {
  const { backend, first, root } = await fixture(t);
  const saved = await movie(root, first);
  const newer = await backend.updateRequirements({ ...first, feedback: 'Change the timing' });
  const dir = join(root, first.projectId, 'packages');
  const checkpoint = join(dir, 'shards-test', 'segment');
  await mkdir(join(dir, 'shards-test'), { recursive:true });
  await writeFile(checkpoint, 'resume');
  const archive = await backend.delivery(first.projectId, first.versionId, 'zip');
  const result = await backend.pruneProject(first.projectId, { ...newer, cacheOnly: true });
  assert.equal(result.removedVersions, 0);
  assert.equal(result.removedExports, 0);
  assert.ok(result.reclaimedBytes > 0);
  assert.equal(result.removedPackages, 1);
  for (const file of [archive.path, archive.path + '.json']) await assert.rejects(readFile(file), { code: 'ENOENT' });
  assert.equal(await readFile(checkpoint, 'utf8'), 'resume');
  assert.equal(await backend.exportFile(first.projectId, saved.id), saved.path);
  await backend.restoreVersion({ ...newer, targetVersionId: first.versionId });
});

test('the studio rejects obsolete confirmations even when only the name changed', async t => {
  const { startStandaloneStudio } = await import('../runtime/standalone-studio.mjs');
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-window-'));
  const studio = await startStandaloneStudio({ dataRoot: root, port: 0 });
  t.after(async () => { await studio.close(); await rm(root, { recursive:true, force:true }); });
  const first = await studio.compositions.create({ title: 'Old', brief: 'A short film' });
  const call = async (action, data) => {
    const url = new URL('/api/compositions/' + first.projectId + '/' + action, studio.url);
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json',
      'x-pixeloop-token': studio.token }, body: JSON.stringify(data) });
    await res.text();
    return res.status;
  };
  const original = { versionId: first.versionId, expectedTitle: first.title };
  assert.equal(await call('rename', { ...original, title:'New' }), 200);
  assert.equal(await call('rename', { ...original, title:'Another' }), 409);
  assert.equal(await call('delete', {}), 409);
  assert.equal(await call('delete', original), 409);
  const next = await studio.compositions.updateRequirements({ ...first, feedback:'Faster' });
  assert.equal(await call('delete', { versionId:first.versionId, expectedTitle:'New' }), 409);
  assert.equal(await call('prune', { versionId:next.versionId }), 200);
  const state = await studio.compositions.state(first.projectId);
  assert.equal(state.title, 'New');
  assert.equal(state.history[0].versionId, first.versionId);
  assert.equal(await call('delete', { versionId:next.versionId, expectedTitle:'New' }), 200);
});

test('a mismatched project record cannot direct an edit into another project', async t => {
  const { backend, first, root } = await fixture(t);
  const other = await backend.create({ title: 'Other', brief: 'The station' });
  const head = join(root, first.projectId, 'head.json');
  await writeFile(head, JSON.stringify(await backend.state(other.projectId)));
  await assert.rejects(backend.updateRequirements({ ...other, projectId:first.projectId, feedback:'Change' }), {status:409});
  const list = await backend.list();
  assert.equal(list.filter(p => p.projectId === other.projectId).length, 1);
  assert.equal(list.find(p => p.projectId === first.projectId).unavailable, true);
  assert.equal((await backend.state(other.projectId)).versionId, other.versionId);
});

test('an unavailable WebP encoder yields the same APNG format on first and cached requests', { skip: process.platform === 'win32' }, async t => {
  const { backend, first, root } = await fixture(t);
  await movie(root, first);
  const encoder = join(root, 'encoder');
  await writeFile(encoder, `#!/bin/sh
for arg do
  if [ "$arg" = libwebp_anim ]; then echo 'Unknown encoder libwebp_anim' >&2; exit 1; fi
done
printf 'fallback' > "$arg"
`, { mode: 0o755 });
  backend.ffmpeg = encoder;
  const file = await backend.delivery(first.projectId, first.versionId, 'webp');
  assert.equal(file.type, 'image/apng');
  assert.match(file.path, /\.apng$/);
  backend.ffmpeg = join(root, 'not-needed');
  assert.deepEqual(await backend.delivery(first.projectId, first.versionId, 'webp'), file);
});

test('a copy keeps its production requirements, but has a new review and export history', async t => {
  const { backend } = await fixture(t);
  for (const options of [{ mode: 'fast', materialCut: true }, { illustrated: true }, { preproduction: { kind: 'spatial', physical: true } }]) {
    const source = await backend.create({ title: 'Film', brief: 'Show a prism', options });
    const copy = await backend.duplicateProject(source);
    const state = await backend.state(copy.projectId);
    for (const [key, value] of Object.entries(options)) assert.deepEqual(state[key], value, key);
    assert.equal(state.history, undefined);
    assert.equal(await backend.readEvidence(copy.projectId, copy.versionId), null);
    assert.notEqual(copy.versionId, source.versionId);
    if (options.preproduction || options.illustrated) {
      await assert.rejects(backend.exportPreflight(copy), { status: 409 });
    }
  }
});

test('copying a stale card does not silently copy another cut', async t => {
  const { backend, first } = await fixture(t);
  await backend.updateRequirements({ ...first, feedback: 'Use a winter palette.' });
  await assert.rejects(backend.duplicateProject(first), { status: 409 });
  assert.equal((await backend.list()).length, 1);
});

test('a rejected batch leaves no partial variants, even when only the last timeline is invalid', async t => {
  const { backend } = await fixture(t);
  const source = await backend.importExternal({ kind: 'subtitles', title: '海岸',
    content: '1\n00:00:00,000 --> 00:00:03,000\n落日和潮汐' });
  const before = (await backend.list()).map(p => p.projectId).sort();
  for (const invalid of [null, [], { replacements: { '落日': '光'.repeat(180) } }]) {
    await assert.rejects(backend.batchVariants({ ...source, rows: [{ title: 'First' }, invalid] }));
    assert.deepEqual((await backend.list()).map(p => p.projectId).sort(), before);
  }
});

test('a subtitle variant updates the actual timed words literally and keeps the original time codes', async t => {
  const { backend } = await fixture(t);
  const source = await backend.importExternal({ kind: 'subtitles', title: '练习',
    content: '1\n00:00:00,010 --> 00:00:02,970\n练习定价' });
  const { variants: [variant] } = await backend.batchVariants({ ...source, rows: [
    { title: '副本', replacements: { '定价': '$&' } },
  ] });
  const read = async ref => JSON.parse(await readFile(join(backend.version(ref.projectId, ref.versionId), 'composition.json'), 'utf8')).scenes[0];
  const [prior, next] = await Promise.all([read(source), read(variant)]);
  assert.equal(prior.cues[0].text, '练习定价');
  assert.equal(next.title, '练习$&');
  assert.deepEqual(next.cues[0], { ...prior.cues[0], text: '练习$&' });
});

test('project downloads replace old cached archives and omit local ZIP metadata', async t => {
  const { backend, first, root } = await fixture(t);
  const dir = join(root, first.projectId, 'packages');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, first.versionId + '-3.zip'), 'legacy');
  const saved = process.env.ZIPOPT;
  t.after(() => {
    if (saved === undefined) delete process.env.ZIPOPT;
    else process.env.ZIPOPT = saved;
  });
  process.env.ZIPOPT = '-x *composition.json';
  const { path } = await backend.delivery(first.projectId, first.versionId, 'zip');
  execFileSync('python3', ['-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert 'composition.json' in archive.namelist()
    assert archive.testzip() is None
    for entry in archive.infolist():
        assert not entry.extra, entry.filename
        archive.fp.seek(entry.header_offset + 28)
        assert archive.fp.read(2) == bytes(2), entry.filename
`, path]);
  assert.equal((await backend.delivery(first.projectId, first.versionId, 'zip')).path, path);
});

test('project ZIPs round-trip multilingual names and flat exports ignore ZIPOPT', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-zip-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const name = '配音 01.txt';
  await writeFile(join(dir, name), '音轨');
  const project = join(dir, 'project.zip');
  await writeZip(project, [name], { recursive: true, cwd: dir });
  const flat = join(dir, 'flat.zip');
  const saved = process.env.ZIPOPT;
  try {
    process.env.ZIPOPT = '-x *.zip';
    await writeZip(flat, [project], { store: true });
  } finally {
    if (saved === undefined) delete process.env.ZIPOPT;
    else process.env.ZIPOPT = saved;
  }
  execFileSync('python3', ['-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert archive.read(sys.argv[2]).decode() == '音轨'
    assert not archive.getinfo(sys.argv[2]).extra
with zipfile.ZipFile(sys.argv[3]) as archive:
    assert archive.namelist() == ['project.zip']
    assert not archive.getinfo('project.zip').extra
    assert archive.testzip() is None
`, project, name, flat]);
});

test('Python alone can package flat stems and pictures without local paths or stale files', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-python-zip-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const python = execFileSync('python3', ['-I', '-c', 'import sys; print(sys.executable)'], { encoding: 'utf8' }).trim();
  const env = { ...process.env, PATH: dir, PIXELOOP_PYTHON: python };
  await mkdir(join(dir, 'audio'));
  await writeFile(join(dir, 'audio', 'music.wav'), 'mix');
  await writeFile(join(dir, '画面 01.png'), 'frame');
  const file = join(dir, 'flat.zip');
  for (const [input, name, text, store] of [
    [join('audio', 'music.wav'), 'music.wav', 'mix', true],
    ['画面 01.png', '画面 01.png', 'frame', false],
  ]) {
    await writeZip(file, [input], { cwd: dir, env, store });
    execFileSync(python, ['-I', '-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert archive.namelist() == [sys.argv[2]]
    entry = archive.infolist()[0]
    assert not entry.extra
    assert entry.compress_type == (zipfile.ZIP_STORED if sys.argv[4] == 'true' else zipfile.ZIP_DEFLATED)
    assert archive.read(entry).decode() == sys.argv[3]
`, file, name, text, String(store)]);
  }
});

test('a missing ZIP tool gives an actionable error and a cancelled export stays cancelled', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-no-zip-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const env = { ...process.env, PATH: dir, PIXELOOP_PYTHON: join(dir, 'no-python') };
  const file = join(dir, 'flat.zip');
  await writeFile(join(dir, 'music.wav'), 'mix');
  for (const recursive of [true, false]) {
    await assert.rejects(writeZip(file, ['music.wav'], { cwd: dir, env, recursive }),
      { status: 503, message: /Python 3 .*zip/ });
  }
  await assert.rejects(writeZip(file, ['music.wav'], { cwd: dir, signal: AbortSignal.abort() }), { name: 'AbortError' });
  await assert.rejects(readFile(file), { code: 'ENOENT' });
});

test('a project ZIP keeps user files and chooses unused names for the player and transcript', async t => {
  const { backend } = await fixture(t);
  const source = await backend.importExternal({ kind: 'subtitles', title: 'Daybreak',
    content: '1\n00:00:00,000 --> 00:00:03,000\nMorning train' });
  const names = ['script.txt', 'index.html', 'Pixeloop-Preview.HTML', 'pixeloop-script.txt',
    'pixeloop-script-2.txt/notes.txt'];
  const saved = await backend.save({ projectId: source.projectId, revision: source.revision, versionId: source.versionId,
    files: names.map(path => ({ path, content: 'original ' + path })), summary: 'Keep source notes' });
  const result = await backend.delivery(saved.projectId, saved.versionId, 'zip');
  execFileSync('python3', ['-I', '-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    files = {name.casefold(): name for name in archive.namelist()}
    for name in sys.argv[2:]:
        assert archive.read(files[name.casefold()]).decode() == 'original ' + name
    assert b'Morning train' in archive.read('pixeloop-script-3.txt')
    assert b'<html' in archive.read('pixeloop-preview-2.html').lower()
    assert archive.testzip() is None
`, result.path, ...names]);
});

test('truncated, same-size damaged and unverified project ZIPs recover across windows', async t => {
  const { backend, first, root } = await fixture(t);
  const other = new NativeComposition({ root });
  t.after(() => other.close());
  const zip = instance => instance.delivery(first.projectId, first.versionId, 'zip');
  const { path } = await zip(backend);
  const original = await readFile(path);
  for (const change of [
    () => writeFile(path, original.subarray(0, -20)),
    () => writeFile(path, Buffer.alloc(original.length, 5)),
    () => writeFile(path + '.json', '{'),
    () => rm(path + '.json'),
  ]) {
    await change();
    const both = await Promise.all([zip(other), zip(backend)]);
    for (const file of both) assert.equal(file.path, path);
    const meta = JSON.parse(await readFile(path + '.json', 'utf8'));
    assert.equal(meta.sha256, await shaFile(path));
    assert.equal(meta.bytes, (await readFile(path)).length);
    execFileSync('python3', ['-I', '-c',
      "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert 'composition.json' in z.namelist() and z.testzip() is None", path]);
  }
});

test('system zip preserves UTF-8 names in both headers when Python is unavailable', async t => {
  if (spawnSync('zip', ['-v']).error?.code === 'ENOENT') return t.skip('requires system zip');
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-names-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, '素材'));
  const input = '素材/星空 01.svg';
  await writeFile(join(dir, input), '<svg/>');
  for (const recursive of [true, false]) {
    const output = join(dir, 'out.zip');
    await writeZip(output, [recursive ? '素材' : input], { cwd: dir, recursive,
      env: { ...process.env, PIXELOOP_PYTHON: join(dir, 'no-python') } });
    execFileSync('python3', ['-I', '-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert archive.read(sys.argv[2]) == b'<svg/>'
    for entry in archive.infolist():
        assert entry.flag_bits & 0x800
        archive.fp.seek(entry.header_offset + 6)
        assert int.from_bytes(archive.fp.read(2), 'little') & 0x800
`, output, recursive ? input : '星空 01.svg']);
  }
});

test('cancelling a queued project download does not release the active writer', async t => {
  const { backend, first } = await fixture(t);
  const id = first.projectId;
  const { promise, resolve } = Promise.withResolvers();
  const held = backend.ownWrite(id, () => promise);
  let passed = false;
  const ctrl = new AbortController();
  const cancelled = backend.ownWrite(id, () => assert.fail('cancelled writer ran'), ctrl.signal);
  const next = backend.ownWrite(id, () => { passed = true; });
  try {
    ctrl.abort();
    await assert.rejects(cancelled, { name: 'AbortError' });
    await wait(20);
    assert.equal(passed, false);
  } finally {
    resolve();
    await Promise.all([held, next]);
  }
  assert.equal(passed, true);
});

test('tool cancellation and HTTP disconnect stop a running archive and leave no cache', {
  skip: process.platform === 'win32', timeout: 20_000,
}, async t => {
  const { backend, first, root } = await fixture(t);
  const { createHttp } = await import('../runtime/http.mjs');
  const { runStudioTool } = await import('../runtime/composition-tools.mjs');
  const { server, ready } = createHttp(null, null, null, 0, null, null, backend);
  const url = await ready + '/api/compositions/' + first.projectId + '/delivery/' + first.versionId + '/zip';
  const python = process.env.PIXELOOP_PYTHON;
  const marker = join(root, 'pack.started');
  const wrapper = join(root, 'pack');
  await writeFile(wrapper, '#!/bin/sh\nprintf ready > "$0.started"\nexec sleep 8\n', { mode: 0o700 });
  try {
    process.env.PIXELOOP_PYTHON = wrapper;
    for (const http of [false, true]) {
      const ctrl = new AbortController();
      const work = http ? fetch(url, { signal: ctrl.signal }) :
        runStudioTool('pixeloop_export_asset', backend, { ...first, kind: 'zip' }, ctrl.signal);
      const rejected = assert.rejects(work, { name: 'AbortError' });
      const start = Date.now();
      while (!fs.existsSync(marker) && Date.now() - start < 4000) await wait(10);
      ctrl.abort();
      assert.ok(fs.existsSync(marker), 'the archive command must have started');
      await rejected;
      while (backend.writes.has(first.projectId) && Date.now() - start < 6000) await wait(10);
      assert.equal(backend.writes.has(first.projectId), false);
      assert.deepEqual(await readdir(join(root, first.projectId, 'packages')), []);
      await rm(marker);
    }
  } finally {
    if (python === undefined) delete process.env.PIXELOOP_PYTHON;
    else process.env.PIXELOOP_PYTHON = python;
    server.closeAllConnections();
    server.close();
  }
  assert.ok((await backend.delivery(first.projectId, first.versionId, 'zip')).path);
});

test('successive player ranges and downloads share one verification of a freshly published movie', async t => {
  const { backend, first, root } = await fixture(t);
  const { createHttp } = await import('../runtime/http.mjs');
  const { id, path } = await movie(root, first);
  const { server, ready } = createHttp(null, null, null, 0, null, null, backend);
  const url = await ready + '/api/compositions/' + first.projectId + '/exports/' + id;
  const original = fs.createReadStream;
  let reads = 0;
  try {
    fs.createReadStream = (file, options) => {
      if (file === path && options?.start == null) reads++;
      return original(file, options);
    };
    syncBuiltinESMExports();
    for (let i = 0; i < 6; i++) {
      const result = await fetch(url, { headers: { Range: 'bytes=' + i + '-' + (i + 3) } });
      assert.equal(result.status, 206);
      assert.deepEqual(Buffer.from(await result.arrayBuffer()), Buffer.alloc(4, 1));
    }
    assert.equal(await backend.exportFile(first.projectId, id), path);
    assert.equal(reads, 1);
    await writeFile(path, Buffer.alloc(128, 3));
    await assert.rejects(backend.exportFile(first.projectId, id), { status: 404 });
    await writeFile(path, Buffer.alloc(128, 1));
    assert.equal(await backend.exportFile(first.projectId, id), path);
  } finally {
    fs.createReadStream = original;
    syncBuiltinESMExports();
    server.closeAllConnections();
    server.close();
  }
});
