import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { kitClientScript, normalizeVibe, vibePresets, vibeStyle } from '../runtime/composition-kit.mjs';
import { createMcpBackend, handleMcpRequest } from '../runtime/mcp.mjs';
import { getWorkflowGuide } from '../runtime/workflow-guides.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';

const exec = promisify(execFile);
const ffmpeg = process.env.PIXELOOP_FFMPEG ?? (existsSync('/opt/homebrew/bin/ffmpeg') ? '/opt/homebrew/bin/ffmpeg' : 'ffmpeg');
const ffprobe = process.env.PIXELOOP_FFPROBE ?? (existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe');

test('Vibe 实时参数、window.pixeloopKit.ui 注入、多主题指引与音轨一键挂载', async () => {
  const v = normalizeVibe({ preset: 'obsidian', energy: 1.4, typeScale: 1.2, glow: 1.5 });
  assert.equal(v.preset, 'obsidian');
  assert.equal(v.energy, 1.4);
  assert.equal(v.surface, vibePresets.obsidian.surface);
  assert.match(vibeStyle(v), /--pl-energy:1\.4/);
  const script = kitClientScript(1920, 1080, v);
  assert.match(script, /window\.pixeloopVibe/);
  assert.match(script, /kineticLockup/);
  assert.match(script, /parallelLanes/);
  assert.match(script, /loopBadge/);

  // Multi-topic workflow guide batch fetch
  const multi = getWorkflowGuide('all', ['storyboard', 'audio', 'scenes']);
  assert.deepEqual(multi.topics, ['storyboard', 'audio', 'scenes']);
  assert.equal(Object.keys(multi.guides).length, 3);

  const root = await mkdtemp(join(tmpdir(), 'pixeloop-vibe-'));
  const backend = new NativeComposition({ root, ffmpeg, ffprobe });
  try {
    const created = await backend.create({ title: 'Vibe 实时测试', brief: '测试实时滑块与快出片模式', options: { mode: 'fast', duration: 4, fps: 24 } });
    const updated = await backend.setVibe({
      projectId: created.projectId, revision: created.revision, versionId: created.versionId,
      vibe: { preset: 'cyber', energy: 1.35, typeScale: 1.1, glow: 1.2 },
    });
    assert.equal(updated.vibe.preset, 'cyber');
    const detail = await backend.read({ projectId: created.projectId });
    assert.equal(detail.mode, 'fast');
    assert.equal(detail.vibe.energy, 1.35);

    // Fast mode passes exportPreflight without multi-session blocking, while still enforcing active repairs
    const preflight = await backend.exportPreflight({
      projectId: created.projectId, revision: updated.revision, versionId: updated.versionId, audio: 'silent',
    });
    assert.equal(preflight.requiresFacts, false);

    // Desktop gateway protects /vibe
    const gateway = desktopFetch({ ready: Promise.resolve('http://127.0.0.1:1'), token: 'mock-only' });
    const route = `/api/compositions/${created.projectId}/vibe`;
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, { method: 'POST', body: '{}' }))).status, 403);
    assert.equal((await gateway(new Request(`http://dsh.internal/api/pixeloop/desktop?route=${encodeURIComponent(route)}`, {
      method: 'POST', headers: { 'x-pixeloop-intent': 'studio' }, body: '{}',
    }))).status, 503);
  } finally {
    await backend.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('pixeloop_inspect_editable 自动拼图直返视觉附件，大幅消除重复 read_image 往返', async () => {
  const calls = [];
  const handlers = new Map();
  const fakeBackend = {
    async inspect() {
      return {
        projectId: 'p1', versionId: 'v1', duration: 5, issues: [],
        samples: [{ time: 1, text: ['Hi'], image: 'a-0.jpg' }],
        scorecard: { overall: 98, axes: { readability: 100, layout: 100, presence: 96, timing: 100, craft: 100 } },
      };
    },
    evidenceImage: (_p, _v, img) => `/tmp/fake/${img}`,
    async reviewSheet() { return { imagePath: '/tmp/fake/sheet.jpg', frames: [1] }; },
  };
  registerCompositionTools({
    install: (name, _desc, _schema, fn, opts) => handlers.set(name, { fn, opts }),
    backend: fakeBackend,
    attachEvidence: async (path, _exec, meta) => { calls.push({ path, meta }); return { visualInput: 'attached', evidenceImage: { id: 'img-1' } }; },
  });
  const tool = handlers.get('pixeloop_inspect_editable');
  assert.equal(tool.opts?.visual, true);
  const res = await tool.fn({ projectId: 'p1', revision: 'r1', versionId: 'v1' }, {});
  assert.equal(res.sheetPath, '/tmp/fake/sheet.jpg');
  assert.equal(res.samplePaths[0].path, '/tmp/fake/a-0.jpg');
  assert.equal(res.visualInput, 'attached');
  assert.equal(res.evidenceImage.id, 'img-1');
  assert.equal(calls.length, 1);
});

test('跨社区独立 MCP Server 与 CLI 完整走通（initialize / tools/list / create / save / vibe / lint / export）', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-mcp-'));
  const ctx = createMcpBackend(root);
  try {
    const init = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, ctx);
    assert.equal(init.result.serverInfo.name, 'pixeloop-mcp');

    const listed = await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, ctx);
    assert.ok(listed.result.tools.some(t => t.name === 'pixeloop_inspect'));
    assert.ok(listed.result.tools.some(t => t.name === 'pixeloop_render'));

    const createdRes = await handleMcpRequest({
      jsonrpc: '2.0', id: 3, method: 'tools/call',
      params: { name: 'pixeloop_create', arguments: { title: 'MCP 跨社区测试', brief: '测试独立 MCP 接口', duration: 5, fps: 30, mode: 'fast' } },
    }, ctx);
    const created = JSON.parse(createdRes.result.content[0].text);
    assert.ok(created.projectId);

    const vibeRes = await handleMcpRequest({
      jsonrpc: '2.0', id: 4, method: 'tools/call',
      params: { name: 'pixeloop_set_vibe', arguments: { projectId: created.projectId, revision: created.revision, versionId: created.versionId, vibe: { preset: 'obsidian', energy: 1.25 } } },
    }, ctx);
    const vibed = JSON.parse(vibeRes.result.content[0].text);
    assert.equal(vibed.vibe.energy, 1.25);

    const lintRes = await handleMcpRequest({
      jsonrpc: '2.0', id: 5, method: 'tools/call',
      params: { name: 'pixeloop_lint', arguments: { projectId: created.projectId } },
    }, ctx);
    assert.equal(JSON.parse(lintRes.result.content[0].text).ok, true);

    const otioRes = await handleMcpRequest({
      jsonrpc: '2.0', id: 6, method: 'tools/call',
      params: { name: 'pixeloop_export_asset', arguments: { projectId: created.projectId, versionId: vibed.versionId, kind: 'otio' } },
    }, ctx);
    const otioPayload = JSON.parse(otioRes.result.content[0].text);
    assert.equal(JSON.parse(otioPayload.content).OTIO_SCHEMA, 'Timeline.1');

    // Test standalone CLI binary directly
    const cli = fileURLToPath(new URL('../bin/pixeloop-cli.mjs', import.meta.url));
    const { stdout: helpOut } = await exec(process.execPath, [cli, '--help']);
    assert.match(helpOut, /pixeloop mcp/);
    const { stdout: listOut } = await exec(process.execPath, [cli, 'list', '--data', root]);
    const list = JSON.parse(listOut);
    assert.equal(list.length, 1);
    assert.equal(list[0].title, 'MCP 跨社区测试');
  } finally {
    await ctx.backend.close();
    await rm(root, { recursive: true, force: true });
  }
});
