import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { access, copyFile, lstat, mkdir, readFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { availableChromium, detectHardwareEncoders } from './composition-render.mjs';
import { listModelProfiles, resolveModelProfile } from './model-profiles.mjs';
import { detectTtsCapabilities } from './narration.mjs';
import { rendererTools, resolveExecutable } from './render.mjs';

const exec = promisify(execFile);
const packageRoot = fileURLToPath(new URL('../', import.meta.url));

function ffmpegInstallHint(platform = process.platform) {
  if (platform === 'darwin') return '在终端运行 brew install ffmpeg（或从 ffmpeg.org 下载）';
  if (platform === 'win32') return '在终端运行 winget install Gyan.FFmpeg';
  return '使用系统包管理器安装 ffmpeg（例如 sudo apt install ffmpeg）';
}

// Fast, path-free check for desktop and Web startup notices. Never spawns
// Chromium or discloses local filesystem paths.
export function checkRequiredTools(tools = {}) {
  const defaults = rendererTools();
  const chromium = tools.chromium ?? availableChromium();
  const ffmpeg = tools.ffmpeg ?? defaults.ffmpeg;
  const ffprobe = tools.ffprobe ?? defaults.ffprobe;
  const chromiumOk = Boolean(resolveExecutable(chromium));
  const ffmpegOk = Boolean(resolveExecutable(ffmpeg));
  const ffprobeOk = Boolean(resolveExecutable(ffprobe));
  const missing = [];
  if (!chromiumOk) {
    missing.push({
      id: 'chromium',
      label: 'Chrome / Edge / Chromium',
      fix: '请安装 Chrome、Edge 或 Chromium，或设置 PIXELOOP_CHROMIUM。',
    });
  }
  if (!ffmpegOk || !ffprobeOk) {
    missing.push({
      id: !ffmpegOk ? 'ffmpeg' : 'ffprobe',
      label: !ffmpegOk ? 'FFmpeg（含 ffprobe）' : 'FFprobe',
      fix: ffmpegInstallHint(),
    });
  }
  const canOutline = process.platform === 'darwin' && existsSync('/usr/bin/clang') && (
    existsSync('/Library/Developer/CommandLineTools/usr/bin/clang') ||
    existsSync('/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang') ||
    Boolean(process.env.DEVELOPER_DIR && existsSync(join(process.env.DEVELOPER_DIR, 'usr/bin/clang')))
  );
  return { ready: missing.length === 0, missing, canOutline };
}

async function probeCommand(cmd, args = ['-version']) {
  try {
    const { stdout, stderr } = await exec(cmd, args, { timeout: 6000 });
    // Tool banners and error messages may contain local paths.
    const version = (stdout || stderr || '').split(/\r?\n/, 1)[0].match(/\b\d{1,4}(?:\.\d{1,6}){1,4}\b/)?.[0];
    return { ok: true, detail: version ?? '可用' };
  } catch (error) {
    return { ok: false, detail: error?.code === 'ENOENT' ? '未找到可执行文件' : '工具检查失败' };
  }
}

// Only the explicit diagnostic runs this probe. Startup and downloads stay cheap.
// A version banner or a listed encoder is not proof that an MP4 can be written.
async function probeFfmpeg(cmd) {
  const version = await probeCommand(cmd);
  if (!version.ok) return { ...version, fix: ffmpegInstallHint() };
  try {
    const { stdout } = await exec(cmd, [
      '-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=size=32x32:rate=1',
      '-frames:v', '1', '-threads:v', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-movflags', '+frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1',
    ], { timeout: 6000, maxBuffer: 256 * 1024, encoding: 'buffer' });
    if (stdout.toString('ascii', 4, 8) === 'ftyp' && stdout.includes('avc1') && stdout.includes('mdat')) {
      return { ...version, fix: null };
    }
  } catch {
    // FFmpeg diagnostics can contain personal paths. Return only the remedy.
  }
  return {
    ok: false, detail: '无法使用 libx264 导出 MP4',
    fix: '请安装支持 libx264 的 FFmpeg，或用 PIXELOOP_FFMPEG 指定该版本的可执行文件。',
  };
}

function publicModelProfile() {
  const active = resolveModelProfile();
  const known = listModelProfiles().find(item => item.id === active.profile);
  if (!known || active.model !== known.model || active.provider !== known.provider) {
    return { profile: 'custom' };
  }
  return { profile: known.id, model: known.model, provider: known.provider };
}

export async function runDoctor({ dataDir, tools = rendererTools() } = {}) {
  const nodeVersion = process.versions.node;
  const [major, minor] = nodeVersion.split('.').map(Number);
  const nodeOk = major > 22 || (major === 22 && minor >= 18);

  const { chromium: chromiumPath = availableChromium(), ffmpeg: ffmpegCmd, ffprobe: ffprobeCmd, python: pythonCmd } = tools;
  const resolvedData = resolve(dataDir ?? process.env.PIXELOOP_DATA ?? join(homedir(), '.pixeloop'));

  const [chromiumProbe, ffmpeg, ffprobe, python, pillow, hwEncoders, ttsCapabilities] = await Promise.all([
    probeCommand(chromiumPath, ['--version']),
    probeFfmpeg(ffmpegCmd),
    probeCommand(ffprobeCmd, ['-version']),
    probeCommand(pythonCmd, ['--version']),
    probeCommand(pythonCmd, ['-c', 'import PIL; from PIL import Image, ImageChops, ImageFilter, ImageOps, ImageStat; print("Pillow " + PIL.__version__)']),
    detectHardwareEncoders(ffmpegCmd),
    detectTtsCapabilities(),
  ]);

  let dataOk = false;
  try {
    await mkdir(resolvedData, { recursive: true, mode: 0o700 });
    await access(resolvedData, fsConstants.W_OK);
    dataOk = true;
  } catch {
    dataOk = false;
  }

  const checks = [
    { id: 'node', label: 'Node.js (>= 22.18)', required: true, ok: nodeOk, detail: `v${nodeVersion}`, fix: nodeOk ? null : '请升级至 Node.js 22.18+（推荐使用 nvm 或官网安装包）。' },
    { id: 'chromium', label: 'Chromium / Chrome / Edge', required: true, ok: chromiumProbe.ok, detail: chromiumProbe.detail, fix: chromiumProbe.ok ? null : '请安装 Chrome / Edge / Chromium，或设置 PIXELOOP_CHROMIUM=/path/to/chrome。' },
    { id: 'ffmpeg', label: 'FFmpeg (MP4 / libx264)', required: true, ...ffmpeg },
    { id: 'ffprobe', label: 'FFprobe', required: true, ok: ffprobe.ok, detail: ffprobe.detail, fix: ffprobe.ok ? null : '随 FFmpeg 一并安装即可。' },
    { id: 'python', label: 'Python 3（按帧声音分轨与图像/文档工具）', required: false, ok: python.ok, detail: python.detail, fix: python.ok ? null : '安装 Python 3（含 NumPy/Pillow）以启用按帧分轨合成和图像工具；常规器乐无需 Python。' },
    { id: 'pillow', label: 'Python Pillow（导入照片、抠图和取色）', required: false, ok: pillow.ok, detail: pillow.detail, fix: pillow.ok ? null : '请将 PIXELOOP_PYTHON 指向装有 Pillow 的 Python 3，然后重新检查。' },
    { id: 'data', label: '数据目录可写', required: true, ok: dataOk, detail: dataOk ? '可写' : '无法写入', fix: dataOk ? null : '请设置可写目录 PIXELOOP_DATA=/path/to/dir。' },
  ];

  const ready = checks.filter(c => c.required).every(c => c.ok);
  const full = checks.every(c => c.ok);
  return {
    ready,
    full,
    platform: process.platform,
    cliPath: 'bin/pixeloop-cli.mjs',
    skillPath: 'SKILL.md',
    modelProfile: publicModelProfile(),
    hardwareEncoders: hwEncoders,
    ttsCapabilities,
    supportedModelProfiles: listModelProfiles().map(p => ({ id: p.id, label: p.label, provider: p.provider, model: p.model })),
    checks,
  };
}

// Printable POSIX commands must preserve spaces, quotes and literal dollar signs.
function shellArg(value) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function buildSetupConfigs({ httpPort = 3456, dataDir } = {}) {
  if (!['number', 'string'].includes(typeof httpPort) || !/^\d+$/.test(String(httpPort)) ||
      Number(httpPort) < 1 || Number(httpPort) > 65535) {
    throw new Error('--http-port must be an integer between 1 and 65535');
  }
  const port = Number(httpPort);
  if (dataDir !== undefined && (typeof dataDir !== 'string' || !dataDir.trim())) {
    throw new Error('--data requires a directory');
  }
  const cliPath = join(packageRoot, 'bin', 'pixeloop-cli.mjs');
  const dataArgs = dataDir ? ['--data', resolve(dataDir)] : [];
  const launch = command => ['node', shellArg(cliPath), command, ...dataArgs.map(shellArg)].join(' ');
  return {
    cliPath,
    skillPath: join(packageRoot, 'SKILL.md'),
    stdioMcp: {
      mcpServers: {
        pixeloop: {
          command: 'node',
          args: [cliPath, 'mcp', ...dataArgs],
        },
      },
    },
    httpMcp: {
      command: launch(`mcp --http ${port}`),
      endpoint: `http://127.0.0.1:${port}/mcp`,
      health: `http://127.0.0.1:${port}/health`,
    },
    standaloneStudio: {
      command: launch('studio --port 4381'),
      url: 'http://127.0.0.1:4381',
    },
  };
}

export async function installSkillFile(targetDir) {
  const destDir = resolve(targetDir ?? join(homedir(), '.agents', 'skills', 'pixeloop'));
  const destFile = join(destDir, 'SKILL.md');
  await mkdir(dirname(destFile), { recursive: true, mode: 0o755 });
  const source = join(packageRoot, 'SKILL.md');
  try {
    await copyFile(source, destFile, fsConstants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    // Identical reinstalls are safe. Never follow or replace an existing link.
    if (!(await lstat(destFile)).isFile() || !(await readFile(source)).equals(await readFile(destFile))) {
      throw new Error('SKILL.md already exists. Back it up or choose a different --install-skill directory.');
    }
  }
  return { installed: destFile };
}
