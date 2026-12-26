import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, realpathSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const name = 'dsh-pixeloop';
const profile = resolve(process.env.DSH_HOME || join(homedir(), '.dsh'), 'profiles', 'desktop');
const macBin = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh';
const en = !/^zh/i.test(process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale);
const say = (zh, english) => en ? english : zh;

const modules = join(profile, 'node_modules');
const linked = join(modules, name);
function state() {
  const path = join(profile, 'package.json');
  if (!existsSync(path)) throw new Error(say(
    '请先打开一次 DeepSeek Harness 桌面端，再完全退出它。如果已初始化，请检查 DSH_HOME。',
    'Open DeepSeek Harness Desktop once, then quit it completely. Check DSH_HOME if already initialized.'));
  const config = JSON.parse(readFileSync(path, 'utf8'));
  const bundles = config.dsh?.profile?.bundles ?? [];
  if (!Array.isArray(bundles)) throw new Error(say('桌面插件配置格式异常，未改动配置。', 'Invalid desktop bundle list. Nothing changed.'));
  const bundle = bundles.includes(name);
  const dependency = config.dependencies?.[name];
  const matches = existsSync(linked) && realpathSync(linked) === root;
  if (bundle && matches && typeof dependency === 'string' && dependency.startsWith('link:')) {
    // A stale manifest can point the next installation at a different copy.
    const target = resolve(profile, dependency.slice(5));
    if (existsSync(target) && realpathSync(target) === root) return 'installed';
  }
  // A moved checkout leaves a dangling link which existsSync follows and misses.
  if (!bundle && !['dependencies','optionalDependencies','devDependencies','peerDependencies']
      .some(field => Object.hasOwn(config[field] ?? {}, name))) {
    const entry = lstatSync(linked, { throwIfNoEntry: false });
    if (!entry) return 'absent';
    if (entry.isSymbolicLink() && matches && lstatSync(modules).isDirectory()) return 'orphan';
  }
  return 'different';
}

// Desktop can leave its workspace link after removing the manifest entry.
// Never traverse a linked .bin directory or remove package contents.
function cleanOrphan() {
  if (state() !== 'orphan') return;
  const bin = join(modules, '.bin');
  const cli = join(bin, 'pixeloop');
  if (lstatSync(bin, { throwIfNoEntry: false })?.isDirectory() &&
      lstatSync(cli, { throwIfNoEntry: false })?.isSymbolicLink() &&
      existsSync(cli) && realpathSync(cli) === join(root, 'bin', 'pixeloop-cli.mjs')) unlinkSync(cli);
  if (state() === 'orphan') unlinkSync(linked);
}

// Resolve the whole module graph without starting a host, server or model.
function checkEntryPoints() {
  const checks = [
    ['runtime/plugin.mjs', ['--no-warnings', '--input-type=module', '-e',
      "const plugin=await import('./runtime/plugin.mjs');if(typeof plugin.apply!=='function')throw Error('Missing plugin entry')"]],
    ['client/desktop.js', ['--check', 'client/desktop.js']],
  ];
  for (const [file, args] of checks) {
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 15000 });
    if (result.status !== 0) {
      const cause = result.error?.message || result.stderr?.trim() || 'Load failed';
      throw new Error(say(
        `无法加载 ${file}。请修复源码后再重开 DSH。\n${cause}`,
        `Could not load ${file}. Fix the source before reopening DSH.\n${cause}`));
    }
  }
}

function main() {
  const [action, ...args] = process.argv.slice(2);
  if (!['install', 'check', 'remove'].includes(action) || args.length) {
    throw new Error('Usage: node scripts/dsh-desktop.mjs install | check | remove');
  }
  const before = state();
  if (before === 'different') throw new Error(say(
    '桌面配置已有另一份 Pixeloop 或链接失效。未改动配置。请先在 DSH 插件页移除旧版本，再安装。',
    'Another Pixeloop installation or an invalid link exists. Nothing changed. Remove the old plugin in DSH before installing.'));
  if (action === 'check') {
    if (before !== 'installed') throw new Error(say('未连接此源码，请运行 npm run dsh:install。', 'Not linked. Run npm run dsh:install.'));
    checkEntryPoints();
    console.log(say('桌面插件已连接此源码。服务入口可加载，界面脚本语法正常。', 'The desktop plugin points to this checkout. The server module loads and the UI script parses.'));
    return;
  }
  const target = action === 'install' ? 'installed' : 'absent';
  if (action === 'install') checkEntryPoints();
  if (before === 'orphan') cleanOrphan();
  if (state() !== target) {
    const binary = process.env.PIXELOOP_DSH || (process.platform === 'darwin' && existsSync(macBin) ? macBin : 'dsh');
    const command = action === 'install' ? ['add', name + '@link:' + root] : ['remove', name];
    const result = spawnSync(binary, ['plugin', '--profile', 'desktop', ...command], { stdio: 'inherit', cwd: root });
    if (result.error?.code === 'ENOENT') throw new Error(say(
      '找不到 dsh，请将 PIXELOOP_DSH 设为桌面客户端配套的可执行文件路径。',
      'Set PIXELOOP_DSH to the executable shipped with DeepSeek Harness Desktop.'));
    if (result.error || result.status !== 0) throw new Error(say(
      'DSH 未完成操作。请检查上面的提示，完全退出桌面端后再试。',
      'DSH did not finish. Check the output above and fully quit the desktop app before retrying.'));
    if (action === 'remove') cleanOrphan();
    if (state() !== target) throw new Error(say('插件状态与预期不符，请检查桌面配置。', 'Unexpected plugin state. Check the desktop profile.'));
  }
  console.log(target === 'installed' ? say(
    '已连接。请保留此目录。运行 npm run dsh:check 后，重开 DSH，点「新创作」，在输入框下方选择作品类型。',
    'Linked. Keep this folder in place. Run npm run dsh:check, reopen DSH, choose New creation (新创作) and select a format below the input.')
    : say('已解除连接。未删除作品和源码。', 'Unlinked. Projects and source files are retained.'));
}

try { main(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
