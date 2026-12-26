import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { availableChromium } from '../runtime/composition-render.mjs';
import { handleMcpRequest, startHttpMcpServer } from '../runtime/mcp.mjs';
import { startStandaloneStudio } from '../runtime/standalone-studio.mjs';
import { Store } from '../runtime/store.mjs';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../bin/pixeloop-cli.mjs', import.meta.url));
const runCli = (root, ...args) => exec(process.execPath, [cli, ...args, '--data', root], { timeout: 30_000 });
const rpc = (method, id, params) => ({
  jsonrpc: '2.0', method, ...(id !== undefined && { id }), ...(params !== undefined && { params }),
});
const post = (url, body, headers = {}) => fetch(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const dataRoot = () => mkdtemp(join(tmpdir(), 'pixeloop-review-'));

test('JSON-RPC batch keeps IDs, isolates errors, and omits notification responses', async () => {
  const ctx = { backend: {
    async read() { throw new Error('Project not found'); },
    async list() { return []; },
  } };
  const replies = await handleMcpRequest([
    rpc('notifications/initialized'),
    rpc('tools/call', 'missing-project', { name: 'pixeloop_read', arguments: { projectId: 'missing' } }),
    rpc('tools/call', 0, {}),
    rpc('tools/list', 1, []),
    rpc('ping', true),
    rpc('tools/something-else', 2),
    rpc('tools/call', 'list-projects', { name: 'pixeloop_list' }),
  ], ctx);
  assert.deepEqual(replies.map(r => [r.id, r.error?.code]), [
    ['missing-project', undefined], [0, -32602], [1, -32602], [null, -32600], [2, -32601], ['list-projects', undefined],
  ]);
  assert.equal(replies[0].result.isError, true);
  assert.deepEqual(JSON.parse(replies.at(-1).result.content[0].text), { projects: [] });
  assert.equal((await handleMcpRequest([], ctx)).error.code, -32600);
  assert.deepEqual(await handleMcpRequest(rpc('ping', null), ctx), { jsonrpc: '2.0', id: null, result: {} });
});

test('stdio MCP keeps processing subsequent lines and replies only to requests', async () => {
  const root = await dataRoot();
  try {
    const input = [
      JSON.stringify(rpc('initialize', 1, { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } })),
      JSON.stringify(rpc('notifications/initialized')),
      '{',
      JSON.stringify(rpc('ping', 'after')),
    ].join('\n') + '\n';
    const stdout = await new Promise((resolve, reject) => {
      const child = execFile(process.execPath, [cli, 'mcp', '--data', root], { timeout: 10_000 }, (error, output) =>
        error ? reject(error) : resolve(output));
      child.stdin.end(input);
    });
    const replies = stdout.trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(replies.map(r => r.id), [1, null, 'after']);
    assert.equal(replies[1].error.code, -32700);
    assert.deepEqual(replies[2].result, {});
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('default loopback MCP and a token-authenticated published endpoint accept normal clients', async () => {
  const root = await dataRoot();
  let local, published;
  try {
    await assert.rejects(startHttpMcpServer({ dataRoot: root, host: '0.0.0.0', port: 0, token: ' ' }), /PIXELOOP_MCP_TOKEN/);
    local = await startHttpMcpServer({ dataRoot: root, port: 0 });
    assert.deepEqual(await post(local.endpoint, rpc('ping', 'local')).then(r => r.json()),
      { jsonrpc: '2.0', id: 'local', result: {} });
    const batch = await post(local.endpoint, [rpc('tools/unsupported', 1), rpc('ping', 2)]).then(r => r.json());
    assert.equal(batch[0].error.code, -32601);
    assert.deepEqual(batch[1], { jsonrpc: '2.0', id: 2, result: {} });
    const notifications = await post(local.endpoint, [rpc('notifications/initialized'), rpc('notifications/cancelled')]);
    assert.equal(notifications.status, 202);
    assert.equal(await notifications.text(), '');

    const token = 'pixeloop-test_token';
    const authority = 'mcp.example.test';
    const origin = 'https://studio.example.test';
    published = await startHttpMcpServer({
      dataRoot: root, host: '0.0.0.0', port: 0, token, allowedHosts: authority, allowedOrigins: origin,
    });
    assert.deepEqual(await fetch(published.health).then(r => r.json()), { ok: true });
    const authenticated = await post(published.endpoint, rpc('initialize', 1), { Authorization: `Bearer ${token}` });
    assert.equal(authenticated.status, 200);
    assert.equal((await authenticated.json()).result.serverInfo.name, 'pixeloop-mcp');
    const challenge = await fetch(published.endpoint);
    assert.equal(challenge.status, 401);
    assert.equal(challenge.headers.get('www-authenticate'), 'Bearer');
    await challenge.text();
    const preflight = await new Promise((resolve, reject) => {
      const req = request(published.endpoint, {
        method: 'OPTIONS',
        headers: { Host: authority, Origin: origin, 'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'authorization,content-type' },
      }, res => { res.resume(); res.once('end', () => resolve(res)); });
      req.once('error', reject);
      req.end();
    });
    assert.equal(preflight.statusCode, 204);
    assert.equal(preflight.headers['access-control-allow-origin'], origin);
    assert.match(preflight.headers['access-control-allow-headers'], /authorization/i);
  } finally {
    await Promise.all([local?.close(), published?.close()]);
    await rm(root, { recursive: true, force: true });
  }
});

test('standalone Studio leaves legacy jobs read-only and creates a deliverable editable composition', async () => {
  const root = await dataRoot();
  const unavailableRoot = await dataRoot();
  let studio;
  try {
    const legacy = { title: 'Legacy video', brief: 'A two-shot fixture for Studio history.', duration: 6,
      fps: 24, shotCount: 2, palette: 'dusk', soundtrack: 'pulse' };
    const store = new Store(root);
    let historicalId;
    try { historicalId = store.create(legacy).id; }
    finally { store.close(); }
    studio = await startStandaloneStudio({ dataRoot: root, port: 0 });
    const page = await fetch(studio.url).then(r => r.text());
    assert.match(page, /data-queued-jobs="false"/);
    assert.match(page, /id="native-create-form"/);
    assert.match(page, /id="controls" hidden data-queue-only/);
    assert.equal((await fetch(studio.url + '/api/health').then(r => r.json())).queuedJobs, false);
    const desktopSource = await readFile(new URL('../client/desktop.js', import.meta.url), 'utf8');
    assert.doesNotMatch(desktopSource, /\/showcase\.mp4|Pixeloop 演示成片/);
    const heldShowcase = await fetch(studio.url + '/showcase.mp4');
    assert.equal(heldShowcase.status, 404);
    await heldShowcase.text();

    const headers = { 'x-pixeloop-token': studio.token, Origin: studio.url };
    for (const [path, body] of [['/api/jobs', legacy], ...['pause', 'resume', 'cancel'].map(action => [
      `/api/jobs/${historicalId}/${action}`, {},
    ])]) {
      const response = await post(studio.url + path, body, headers);
      assert.equal(response.status, 503);
      assert.match((await response.json()).error, /没有制作队列/);
    }
    assert.deepEqual((await fetch(studio.url + '/api/jobs').then(r => r.json())).jobs.map(({ id, state }) => [id, state]),
      [[historicalId, 'queued']]);

    const createdResponse = await post(studio.url + '/api/compositions', {
      title: 'Editable film', brief: 'Use a single title card to confirm the new composition.',
      options: { duration: 6, fps: 24, resolution: '720p', aspectRatio: '9:16', mode: 'fast' },
    }, headers);
    assert.equal(createdResponse.status, 201);
    const created = await createdResponse.json();
    const compositionUrl = studio.url + '/api/compositions/' + created.projectId;
    const composition = await fetch(compositionUrl).then(r => r.json());
    assert.equal(composition.title, 'Editable film');
    assert.equal(composition.versionId, created.versionId);
    assert.equal(composition.format.aspectRatio, '9:16');
    const { editorUrl } = await post(compositionUrl + '/preview', {
      revision: created.revision, versionId: created.versionId,
    }, headers).then(r => r.json());
    assert.match(await fetch(editorUrl).then(r => r.text()), /pixeloopFrame/);
    const zip = await fetch(compositionUrl + `/delivery/${created.versionId}/zip`);
    assert.equal(zip.status, 200);
    assert.equal(zip.headers.get('content-type'), 'application/zip');
    assert.equal(Buffer.from(await zip.arrayBuffer()).readUInt32LE(0), 0x04034b50);

    for (const path of ['/api/templates', '/api/native-templates']) {
      const { templates } = await fetch(studio.url + path).then(r => r.json());
      assert.equal(templates.length, 10);
      for (const item of templates) assert.ok(item.sample.title && item.sample.brief);
    }
    await assert.rejects(startStandaloneStudio({
      dataRoot: unavailableRoot, port: Number(new URL(studio.url).port),
    }), { code: 'EADDRINUSE' });
    await assert.rejects(stat(join(unavailableRoot, 'process.lock')), { code: 'ENOENT' });
    await Promise.all([studio.close(), studio.close()]);
    await assert.rejects(stat(join(root, 'process.lock')), { code: 'ENOENT' });
    await assert.rejects(fetch(editorUrl));
  } finally {
    await studio?.close();
    await Promise.all([root, unavailableRoot].map(path => rm(path, { recursive: true, force: true })));
  }
});

test('both catalogs work without clips and serve byte ranges when a local preview exists', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-catalog-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('../runtime/', import.meta.url), join(root, 'runtime'), { recursive: true });
  const { createHttp } = await import(pathToFileURL(join(root, 'runtime/http.mjs')).href);
  const { ready, server } = createHttp(null, null, null, 0);
  t.after(() => server.close());
  const url = await ready;
  for (const library of ['templates', 'native-templates']) {
    const catalog = () => fetch(url + '/api/' + library).then(r => r.json()).then(r => r.templates);
    const items = await catalog();
    assert.equal(items.length, 10);
    assert.ok(items.every(item => !('preview' in item) && item.sample.brief));
    const { id, version } = items.find(item => item.id === 'product-pitch');
    const route = '/' + library + '/' + id + '/' + version + '.mp4';
    assert.equal((await fetch(url + route)).status, 404);
    const folder = join(root, 'acceptance', library);
    await mkdir(folder, { recursive: true });
    const file = join(folder, id + '-v' + version + '.mp4');
    await exec(process.env.PIXELOOP_FFMPEG || 'ffmpeg', [
      '-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=black:size=64x64:duration=0.25',
      '-c:v', 'mpeg4', '-an', file,
    ]);
    const clips = (await catalog()).filter(item => item.preview);
    assert.deepEqual(clips.map(item => item.preview), [route]);
    const clip = await fetch(url + route, { headers: { Range: 'bytes=0-31' } });
    assert.equal(clip.status, 206);
    const bytes = Buffer.from(await clip.arrayBuffer());
    assert.equal(bytes.subarray(4, 8).toString(), 'ftyp');
    assert.deepEqual(bytes, (await readFile(file)).subarray(0, 32));
  }
});

test('CLI render rejects invalid synchronous waits and fails a render without the required audio', async () => {
  const root = await dataRoot();
  try {
    const { stdout } = await runCli(root, 'create', '--title', 'CLI render options', '--mode', 'fast');
    const { projectId } = JSON.parse(stdout);
    const out = join(root, 'not-delivered.mp4');
    for (const wait of ['0', 'NaN', '301']) {
      await assert.rejects(runCli(root, 'render', projectId, '--wait', wait, '--out', out), { code: 1, stderr: /--wait/ });
    }
    await assert.rejects(runCli(root, 'render', projectId, '--out'), { code: 1, stderr: /--out/ });
    await assert.rejects(runCli(root, 'render', projectId, '--audio', 'required', '--out', out), { code: 1, stderr: /导出失败/ });
    await assert.rejects(stat(out), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('CLI render with default wait copies the completed MP4 to --out', async t => {
  if (!await exec(availableChromium(), ['--version'], { timeout: 4_000 }).then(() => true, () => false)) {
    return t.skip('Chromium is not available');
  }
  const root = await dataRoot();
  try {
    const { stdout } = await runCli(root, 'create', '--title', 'CLI video delivery', '--mode', 'fast',
      '--duration', '1', '--fps', '12', '--res', '720p');
    const { projectId } = JSON.parse(stdout);
    const out = join(root, 'deliverables', 'film.mp4');
    const args = ['render', projectId, '--quality', 'draft', '--audio', 'silent'];
    await assert.rejects(runCli(root, ...args, '--wait', '0.001', '--out', out), { code: 1, stderr: /未完成/ });
    await assert.rejects(stat(out), { code: 'ENOENT' });
    const result = JSON.parse((await runCli(root, ...args, '--out', out)).stdout);
    assert.equal(result.state, 'completed');
    assert.equal(result.savedTo, out);
    const delivered = await readFile(out);
    assert.equal(delivered.subarray(4, 8).toString(), 'ftyp');
    assert.deepEqual(delivered, await readFile(result.path));
    await assert.rejects(runCli(root, ...args, '--out', root), { code: 1 });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
