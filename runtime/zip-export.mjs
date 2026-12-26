import { isAscii, isUtf8 } from 'node:buffer';
import { mkdtemp, open, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Invalid } from './domain.mjs';

const exec = promisify(execFile);
const flatArchive = `import os, sys, zipfile
mode = zipfile.ZIP_STORED if sys.argv[2] == 'store' else zipfile.ZIP_DEFLATED
with zipfile.ZipFile(sys.argv[1], 'w', mode) as archive:
    names = set()
    for path in sys.argv[3:]:
        name = os.path.basename(path)
        if name in names:
            raise ValueError('Duplicate archive filename')
        names.add(name)
        archive.write(path, name)
`;

// Info-ZIP -X drops platform-specific fields. Some builds also leave the
// UTF-8 flag unset. Only touch the two flags, never compressed payload bytes.
async function markUtf8(file, signal) {
  const invalid = () => new Invalid('系统 zip 无法完整保留文件名，请用 Python 3 重新导出。');
  async function read(position, length) {
    const bytes = Buffer.alloc(length);
    if ((await file.read(bytes, 0, length, position)).bytesRead !== length) throw invalid();
    return bytes;
  }
  async function flag(header, position, offset) {
    const value = header.readUInt16LE(offset);
    if (value & 0x800) return;
    header.writeUInt16LE(value | 0x800, offset);
    if ((await file.write(header, offset, 2, position + offset)).bytesWritten !== 2) throw invalid();
  }
  // We create one disk with no comment. Reject unsupported offsets instead
  // of guessing or scanning for signatures inside the video.
  const end = (await file.stat()).size - 22;
  if (end < 0) throw invalid();
  const footer = await read(end, 22);
  if (footer.readUInt32LE(0) !== 0x06054b50 || footer.readUInt16LE(20)) throw invalid();
  const count = footer.readUInt16LE(10);
  let pos = footer.readUInt32LE(16);
  if (pos + footer.readUInt32LE(12) !== end) throw invalid();
  for (let i = 0; i < count; i++) {
    signal?.throwIfAborted();
    const central = await read(pos, 46);
    if (central.readUInt32LE(0) !== 0x02014b50) throw invalid();
    const length = central.readUInt16LE(28);
    const name = await read(pos + 46, length);
    if (!isAscii(name)) {
      if (!isUtf8(name)) throw invalid();
      const offset = central.readUInt32LE(42);
      const local = await read(offset, 30);
      if (local.readUInt32LE(0) !== 0x04034b50 || local.readUInt16LE(26) !== length ||
          !name.equals(await read(offset + 30, length))) throw invalid();
      await flag(local, offset, 6);
      await flag(central, pos, 8);
    }
    pos += 46 + length + central.readUInt16LE(30) + central.readUInt16LE(32);
  }
  if (pos !== end) throw invalid();
}

// Suppress owner IDs and extended timestamps. Ignore local zip defaults that
// could filter files or change the archive format on another machine.
export async function writeZip(destination, inputs, { recursive = false, store = false, env = process.env, ...options } = {}) {
  const settings = { timeout: 90_000, ...options, env: { ...env, ZIPOPT: '' } };
  options.signal?.throwIfAborted();
  const target = resolve(options.cwd ?? '.', destination);
  // System zip updates existing files in place. Always start with a new file.
  const scratch = await mkdtemp(join(dirname(target), '.pixeloop-zip-'));
  const archive = join(scratch, 'output.zip');
  const python = () => exec(env.PIXELOOP_PYTHON || 'python3', recursive
    ? ['-I', '-m', 'zipfile', '-c', archive, ...inputs]
    : ['-I', '-c', flatArchive, archive, store ? 'store' : 'compress', ...inputs], settings);
  const zip = () => exec('zip', ['-q', '-X', '-MM', recursive ? '-r' : '-j',
    ...(store ? ['-0'] : []), archive, ...inputs], settings);

  // Python marks Unicode names as UTF-8 in both headers. Keep the fast
  // system path for flat ASCII exports such as uncompressed audio stems.
  const preferPython = recursive || inputs.some(path => /[^\x00-\x7f]/.test(path));
  try {
    for (const run of preferPython ? [python, zip] : [zip, python]) {
      options.signal?.throwIfAborted();
      let result;
      try {
        result = await run();
      } catch (error) {
        options.signal?.throwIfAborted();
        if (error.code === 'ENOENT') continue;
        throw error;
      }
      if ((await stat(archive)).size < 22) throw new Invalid('压缩文件不完整，请重新导出。');
      if (run === zip && preferPython) {
        const file = await open(archive, 'r+');
        try { await markUtf8(file, options.signal); }
        finally { await file.close(); }
      }
      options.signal?.throwIfAborted();
      await rename(archive, target);
      return result;
    }
    throw new Invalid('导出 ZIP 需要 Python 3 或 zip 命令，请安装其中一项后重试。', 503);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
