import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildSetupConfigs, installSkillFile, runDoctor } from '../runtime/doctor.mjs';
import { listModelProfiles, resolveModelProfile } from '../runtime/model-profiles.mjs';
import { startHttpMcpServer } from '../runtime/mcp.mjs';
import { startStandaloneStudio } from '../runtime/standalone-studio.mjs';

const exec = promisify(execFile);
const cliPath = fileURLToPath(new URL('../bin/pixeloop-cli.mjs', import.meta.url));

test('doctor 环境自检、多模型预设（DeepSeek / HY4 / GLM-5.4 / MiniMax-M4 / Kimi K3.1 / Qwen 3.8 / Doubao Seed）、多宿主配置与 SKILL.md 安装闭环', async () => {
  const profiles = listModelProfiles();
  for (const id of ['deepseek-flash', 'deepseek-chat', 'hy4-flash', 'hy4', 'glm', 'glm-flash', 'minimax', 'minimax-flash', 'kimi', 'kimi-fast', 'qwen', 'qwen-flash', 'doubao', 'doubao-lite']) {
    assert.ok(profiles.some(p => p.id === id), `missing model profile ${id}`);
  }
  assert.equal(resolveModelProfile({}).model, 'deepseek-flash');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'hy4-flash' }).model, 'hy4-flash');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'hy4' }).model, 'hy4');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'glm' }).model, 'glm-5.4');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'glm-5.4' }).model, 'glm-5.4');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'glm-flash' }).model, 'glm-5.3-flash');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'minimax' }).model, 'MiniMax-M4');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'minimax-flash' }).model, 'MiniMax-M3.1-Flash');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'kimi' }).model, 'kimi-k3.1-pro');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'qwen' }).model, 'qwen3.8-max');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'doubao' }).model, 'doubao-seed-evolving');
  assert.equal(resolveModelProfile({ PIXELOOP_MODEL_PROFILE: 'hy4-flash', PIXELOOP_MODEL: 'hy4-custom' }).model, 'hy4-custom');

  const root = await mkdtemp(join(tmpdir(), 'pixeloop-doc-'));
  try {
    const report = await runDoctor({ dataDir: root });
    assert.equal(typeof report.ready, 'boolean');
    assert.ok(report.checks.some(c => c.id === 'node' && c.ok));
    assert.ok(report.checks.some(c => c.id === 'data' && c.ok));

    const cfg = buildSetupConfigs({ httpPort: 3456, dataDir: root });
    assert.equal(cfg.stdioMcp.mcpServers.pixeloop.command, 'node');
    assert.equal(cfg.httpMcp.endpoint, 'http://127.0.0.1:3456/mcp');
    assert.equal(cfg.standaloneStudio.url, 'http://127.0.0.1:4381');

    const skillDir = join(root, 'skills', 'pixeloop');
    const installed = await installSkillFile(skillDir);
    const content = await readFile(installed.installed, 'utf8');
    assert.match(content, /pixeloop_render_image/);
    assert.match(content, /pixeloop doctor/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('本地 Streamable HTTP MCP 服务支持健康检查、单条/批量 JSON-RPC 调用与仅回环安全校验', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-httpmcp-'));
  const srv = await startHttpMcpServer({ dataRoot: root, port: 0 });
  try {
    const health = await fetch(srv.health).then(r => r.json());
    assert.equal(health.ok, true);
    assert.ok(health.tools >= 20);

    const init = await fetch(srv.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    }).then(r => r.json());
    assert.equal(init.result.serverInfo.name, 'pixeloop-mcp');

    const batch = await fetch(srv.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'pixeloop_brand_kit', arguments: { action: 'list' } } },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'pixeloop_blocks', arguments: { action: 'list' } } },
      ]),
    }).then(r => r.json());
    assert.equal(batch.length, 2);
    assert.ok(JSON.parse(batch[0].result.content[0].text).kits.length >= 3);
    assert.ok(JSON.parse(batch[1].result.content[0].text).blocks.length >= 9);

    // Reject non-loopback Origin (anti-CSRF)
    const crossSite = await fetch(srv.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'ping' }),
    });
    assert.equal(crossSite.status, 403);

    // Reject non-loopback bind
    await assert.rejects(() => startHttpMcpServer({ dataRoot: root, host: '0.0.0.0', port: 0 }), /回环地址/);
  } finally {
    await srv.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('独立 Web Studio 无宿主启动且全量新 CLI 子命令开箱可用', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pixeloop-studio-cli-'));
  const studio = await startStandaloneStudio({ dataRoot: root, port: 0 });
  try {
    const htmlRes = await fetch(studio.url);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Pixeloop/i);

    const kitsRes = await fetch(`${studio.url}/api/brand-kits`).then(r => r.json());
    assert.ok(kitsRes.kits.length >= 3);
    // Concurrent BrandKit saves must not lose updates
    await Promise.all([
      studio.compositions.brandKits.save({ name: '并发包 A' }),
      studio.compositions.brandKits.save({ name: '并发包 B' }),
      studio.compositions.brandKits.save({ name: '并发包 C' }),
    ]);
    const afterKits = await studio.compositions.brandKits.list();
    assert.ok(afterKits.some(k => k.name === '并发包 A'));
    assert.ok(afterKits.some(k => k.name === '并发包 B'));
    assert.ok(afterKits.some(k => k.name === '并发包 C'));
    // Direct standalone HTTP native composition creation
    const createdHttp = await fetch(`${studio.url}/api/compositions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-pixeloop-token': studio.token },
      body: JSON.stringify({ title: '独立工作台新片', brief: '测试独立建工程', options: { duration: 6, fps: 24 } }),
    }).then(r => r.json());
    assert.ok(createdHttp.projectId);
    const blocksRes = await fetch(`${studio.url}/api/blocks`).then(r => r.json());
    assert.ok(blocksRes.blocks.length >= 9);

    // End-to-end CLI smoke test for pure Skill+CLI harnesses
    const { stdout: setupOut } = await exec(process.execPath, [cliPath, 'setup', '--data', root]);
    assert.ok(JSON.parse(setupOut).httpMcp.endpoint.endsWith('/mcp'));

    const { stdout: createOut } = await exec(process.execPath, [cliPath, 'create', '--data', root, '--title', 'CLI 测试片', '--duration', '4', '--fps', '24']);
    const created = JSON.parse(createOut);
    assert.ok(created.projectId);

    const { stdout: kitOut } = await exec(process.execPath, [cliPath, 'brand-kit', 'list', '--data', root]);
    assert.ok(JSON.parse(kitOut).kits.length >= 3);

    const { stdout: capOut } = await exec(process.execPath, [cliPath, 'captions', created.projectId, '--data', root, '--style', 'karaoke']);
    assert.equal(JSON.parse(capOut).style, 'karaoke');
  } finally {
    await studio.close();
    await rm(root, { recursive: true, force: true });
  }
});
