import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSetupConfigs, checkRequiredTools, installSkillFile, runDoctor } from '../runtime/doctor.mjs';
import { renderComposition } from '../runtime/composition-render.mjs';
import { renderStillImage } from '../runtime/composition-image.mjs';
import { createHttp } from '../runtime/http.mjs';
import { desktopFetch } from '../runtime/desktop-bridge.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));

test('setup keeps one library across all generated commands', { skip: process.platform === 'win32' }, () => {
  const data = join(tmpdir(), "创作 $HOME's library");
  const config = buildSetupConfigs({ dataDir: data, httpPort: '4570' });
  const { cliPath, stdioMcp, httpMcp, standaloneStudio } = config;
  assert.deepEqual(stdioMcp.mcpServers.pixeloop.args, [cliPath, 'mcp', '--data', data]);
  assert.equal(httpMcp.endpoint, 'http://127.0.0.1:4570/mcp');
  for (const [service, argv] of [[httpMcp, ['mcp', '--http', '4570']], [standaloneStudio, ['studio', '--port', '4381']]]) {
    // Capture the actual shell arguments without starting a listener.
    const script = "node() { printf '%s\\n' \"$@\"; }\n" + service.command;
    const run = spawnSync('/bin/sh', ['-c', script], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(run.stdout.trimEnd().split('\n'), [cliPath, ...argv, '--data', data]);
  }
});

test('setup rejects missing values and invalid ports before printing commands', () => {
  for (const httpPort of [true, 0, 65536, -1, '123x', 3.5, '']) {
    assert.throws(() => buildSetupConfigs({ httpPort }), /--http-port/);
  }
  assert.throws(() => buildSetupConfigs({ dataDir: true }), /--data/);
  const result = spawnSync(process.execPath, ['bin/pixeloop-cli.mjs', 'setup', '--http-port'], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--http-port/);
  assert.equal(result.stdout, '');
});

test('skill installation is repeatable and preserves local edits', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-skill-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const first = await installSkillFile(dir);
  assert.deepEqual(await installSkillFile(dir), first);
  await writeFile(first.installed, 'local change');
  await assert.rejects(installSkillFile(dir), /already exists/);
  assert.equal(await readFile(first.installed, 'utf8'), 'local change');
  if (process.platform !== 'win32') {
    const linked = join(dir, 'linked');
    await mkdir(linked);
    await symlink(first.installed, join(linked, 'SKILL.md'));
    await assert.rejects(installSkillFile(linked), /already exists/);
    assert.equal(await readFile(first.installed, 'utf8'), 'local change');
  }
});

test('a broken desktop link is never treated as absent or overwritten', { skip: process.platform === 'win32' }, async t => {
  const home = await mkdtemp(join(tmpdir(), 'pixeloop-profile-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const profile = join(home, 'profiles', 'desktop');
  const modules = join(profile, 'node_modules');
  await mkdir(modules, { recursive: true });
  await writeFile(join(profile, 'package.json'), '{}');
  const link = join(modules, 'dsh-pixeloop');
  const target = join(home, 'missing');
  await symlink(target, link, 'dir');
  for (const action of ['check', 'install', 'remove']) {
    const result = spawnSync(process.execPath, ['scripts/dsh-desktop.mjs', action], {
      cwd, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', DSH_HOME: home, PIXELOOP_DSH: join(home, 'unused') },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /invalid link/);
    assert.equal(await readlink(link), target);
  }
});

test('doctor requires a working MP4 encoder even when the banner and encoder list look valid',
  { skip: process.platform === 'win32' }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'pixeloop-local-codec-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const ffmpeg = join(dir, 'local ffmpeg');
    const other = join(dir, 'local tool');
    await writeFile(other, '#!/bin/sh\necho "1.0"\n', { mode: 0o755 });
    const tools = { ffmpeg, ffprobe: other, python: other, chromium: other };
    for (const failure of ['echo "$0" >&2; exit 1', 'echo "not an MP4"']) {
      await writeFile(ffmpeg, `#!/bin/sh
case "$*" in
  -version) echo "ffmpeg version 8.0" ;;
  *-encoders*) echo "V..... libx264" ;;
  *) ${failure} ;;
esac
`, { mode: 0o755 });
      const report = await runDoctor({ dataDir: dir, tools });
      const codec = report.checks.find(check => check.id === 'ffmpeg');
      assert.equal(report.ready, false);
      assert.equal(codec.ok, false);
      assert.match(codec.fix, /libx264/);
      assert.ok(!JSON.stringify(report).includes(dir));
    }
  });

test('Linux renderer can find a system Chrome installation on PATH', { skip: process.platform !== 'linux' }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-browser-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const chrome = join(dir, 'google-chrome');
  await writeFile(chrome, '', { mode: 0o755 });
  const result = spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { availableChromium } from './runtime/composition-render.mjs';console.log(availableChromium())"], {
    cwd, encoding: 'utf8', env: { ...process.env, PIXELOOP_CHROMIUM: '', PATH: dir },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), chrome);
});

test('desktop check detects a moved manifest even when the current link works', { skip: process.platform === 'win32' }, async t => {
  const home = await mkdtemp(join(tmpdir(), 'pixeloop-profile-'));
  t.after(() => rm(home, { recursive:true, force:true }));
  const profile = join(home, 'profiles', 'desktop');
  const modules = join(profile, 'node_modules');
  const name = 'dsh-pixeloop';
  await mkdir(modules, { recursive:true });
  await symlink(cwd, join(modules, name), 'dir');
  for (const target of [home, cwd]) {
    await writeFile(join(profile, 'package.json'), JSON.stringify({
      dependencies: { [name]: 'link:' + target }, dsh: { profile: { bundles:[name] } },
    }));
    const result = spawnSync(process.execPath, ['scripts/dsh-desktop.mjs', 'check'], {
      cwd, encoding:'utf8', env: { ...process.env, DSH_HOME:home, LC_ALL:'C' },
    });
    assert.equal(result.status, target === home ? 1 : 0, result.stderr);
    if (target === home) assert.match(result.stderr, /invalid link/);
  }
});

test('missing local tools report actionable 503 diagnostics without leaking private paths', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pixeloop-missing-tools-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const missingBrowser = join(dir, 'no-such-chrome');
  const missingFfmpeg = join(dir, 'no-such-ffmpeg');
  const env = checkRequiredTools({ chromium: missingBrowser, ffmpeg: missingFfmpeg, ffprobe: missingFfmpeg });
  assert.equal(env.ready, false);
  assert.deepEqual(env.missing.map(item => item.id), ['chromium', 'ffmpeg']);
  assert.ok(!JSON.stringify(env).includes(dir));

  const project = join(dir, 'project');
  await mkdir(project);
  await writeFile(join(project, 'composition.json'), JSON.stringify({ width: 160, height: 90, fps: 12, duration: 1 }));
  await writeFile(join(project, 'index.html'), '<!doctype html><script>window.pixeloopFrame=()=>{}</script>');
  await assert.rejects(
    renderStillImage({ root: project, output: join(dir, 'still.png'), chromium: missingBrowser }),
    err => err.status === 503 && /Chrome|Chromium/.test(err.message) && !err.message.includes(dir) && !/ENOENT/.test(err.message),
  );
  await assert.rejects(
    renderComposition({ root: project, output: join(dir, 'film.mp4'), chromium: missingBrowser, ffmpeg: missingFfmpeg, ffprobe: missingFfmpeg, audio: 'silent', workers: 1 }),
    err => err.status === 503 && /Chrome|Chromium/.test(err.message) && !err.message.includes(dir) && !/ENOENT/.test(err.message),
  );

  const fakeCompositions = { chromium: missingBrowser, ffmpeg: missingFfmpeg, ffprobe: missingFfmpeg };
  const transport = createHttp(null, null, null, 0, null, null, fakeCompositions);
  t.after(async () => {
    transport.server.closeAllConnections();
    await new Promise(done => transport.server.close(done));
  });
  await transport.ready;
  const gateway = desktopFetch(transport);
  const res = await gateway(new Request('http://dsh.internal/api/pixeloop/desktop?' +
    new URLSearchParams({ route: '/api/environment', recheck: '1' })));
  assert.equal(res.status, 200);
  const payload = await res.json();
  assert.equal(payload.ready, false);
  assert.deepEqual(payload.missing.map(item => item.id), ['chromium', 'ffmpeg']);
  // Explicit custom paths must never be overwritten by a recheck.
  assert.equal(fakeCompositions.chromium, missingBrowser);
  assert.equal(fakeCompositions.ffmpeg, missingFfmpeg);
});

test('desktop remove recovers only a detached link to this checkout', {skip:process.platform==='win32'},async t=>{
  const home=await mkdtemp(join(tmpdir(),'pixeloop-link-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const profile=join(home,'profiles','desktop'),modules=join(profile,'node_modules');
  const linked=join(modules,'dsh-pixeloop'),bin=join(modules,'.bin','pixeloop');
  await mkdir(join(modules,'.bin'),{recursive:true});
  await writeFile(join(profile,'package.json'),'{}');
  const run=action=>spawnSync(process.execPath,['scripts/dsh-desktop.mjs',action],{
    cwd,env:{...process.env,DSH_HOME:home,PIXELOOP_DSH:'/usr/bin/false'},encoding:'utf8'});
  await symlink(cwd,linked);
  await symlink('../dsh-pixeloop/bin/pixeloop-cli.mjs',bin);
  assert.notEqual(run('check').status,0);
  assert.equal(await readlink(linked),cwd);
  assert.equal(run('remove').status,0);
  for(const path of [bin,linked])await assert.rejects(readlink(path),{code:'ENOENT'});
  await symlink(cwd,linked);
  await symlink(process.execPath,bin);
  assert.equal(run('remove').status,0);
  assert.equal(await readlink(bin),process.execPath);
  await symlink(home,linked);
  assert.notEqual(run('remove').status,0);
  assert.equal(await readlink(linked),home);
});
