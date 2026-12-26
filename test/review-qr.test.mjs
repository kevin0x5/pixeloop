import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { runInNewContext } from 'node:vm';
import { qrSvg } from '../runtime/qr-code.mjs';

const run = promisify(execFile);
const extentOf = svg => Number(svg.match(/viewBox="0 0 (\d+) \1"/)[1]);

function moduleMatrix(svg) {
  const side = extentOf(svg) - 8;
  const modules = Array.from({ length: side }, () => new Uint8Array(side));
  const path = svg.match(/<path [^>]* d="([^"]+)"/)[1];
  const runs = [...path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\3z/g)];
  assert.equal(runs.map(run => run[0]).join(''), path);
  for (const [, left, top, length] of runs) {
    const x = Number(left) - 4, y = Number(top) - 4, right = x + Number(length);
    assert.ok(x >= 0 && y >= 0 && right <= side && y < side, 'four light modules on every edge');
    assert.ok(!modules[y].subarray(x, right).includes(1), 'no overlapping paths');
    modules[y].fill(1, x, right);
  }
  return modules;
}

function formatMask(matrix) {
  const primary = [...matrix[8].slice(0, 6), matrix[8][7], matrix[8][8], matrix[7][8],
    ...matrix.slice(0, 6).reverse().map(row => row[8])];
  const duplicate = [...matrix.slice(-7).reverse().map(row => row[8]), ...matrix[8].slice(-8)];
  assert.deepEqual(primary, duplicate);
  assert.equal(matrix.at(-8)[8], 1, 'fixed dark module');
  const wordsM = [0x5412, 0x5125, 0x5e7c, 0x5b4b, 0x45f9, 0x40ce, 0x4f97, 0x4aa0];
  const mask = wordsM.indexOf(Number.parseInt(primary.join(''), 2));
  assert.notEqual(mask, -1, 'format BCH codeword identifies level M and one of the eight masks');
  return mask;
}

test('QR matrices match independent Model 2 reference fixtures', () => {
  // Byte-mode CIQRCodeGenerator (level M) matrices, in row order, without its one-module border.
  for (const [text, side, mask, sha256] of [
    ['pixeloop', 21, 2, '0a38338051afa6e41ec209995241d3a04339439a7ccd2a27a206e72b1c974516'],
    ['https://example.org/scan', 25, 3, '2195dda5e56b894d3ff0bffe1464ae62e442d6ee8994efa1caeaf6d38e51c4b3'],
    ['https://pixeloop.dev/'.padEnd(181, 'a'), 57, 1, '9d375667cea8dc6b1df78e14cea2fbc8c692b9311e417fd3af475644b62a4b34'],
    ['https://pixeloop.dev/'.padEnd(1453, 'a'), 145, 2, 'dc077a93590c6d06029bf2f64326955594411a71de59aa84316e4cc02c912d76'],
    ['https://pixeloop.dev/'.padEnd(2331, 'a'), 177, 1, '24448d54e3aec5d2c92c8e4d7705ac1094a08899ef4ea39dee1834d387634235'],
  ]) {
    const matrix = moduleMatrix(qrSvg(text));
    assert.equal(matrix.length, side);
    assert.equal(formatMask(matrix), mask);
    assert.equal(createHash('sha256').update(matrix.map(row => row.join('')).join('')).digest('hex'), sha256);
  }
});

test('QR writes UTF-8 ECI assignment 26 and counts bytes, not UTF-16 units', () => {
  const matrix = moduleMatrix(qrSvg('é💡'));
  assert.equal(matrix.length, 21);
  assert.equal(formatMask(matrix), 0);
  // In version 1 the first three column pairs each contain twelve data rows.
  const bits = [];
  for (const right of [20, 18, 16]) {
    for (let i = 0; i < 12; i++) {
      const y = right === 18 ? 9 + i : 20 - i;
      for (const x of [right, right - 1]) bits.push(matrix[y][x] ^ ((x + y) % 2 === 0));
    }
  }
  const words = bits.join('').match(/.{8}/g).map(word => Number.parseInt(word, 2));
  assert.deepEqual(words, [0x71, 0xa4, 0x06, 0xc3, 0xa9, 0xf0, 0x9f, 0x92, 0xa1]);
});

test('QR fits ASCII and UTF-8 byte payloads at version boundaries', () => {
  for (const [text, extent] of [
    ['', 29], ['a'.repeat(14), 29], ['a'.repeat(15), 33],
    ['a'.repeat(106), 49], ['a'.repeat(107), 53],
    ['a'.repeat(180), 61], ['a'.repeat(181), 65],
    ['é' + 'a'.repeat(177), 61], ['é' + 'a'.repeat(178), 65],
    ['界'.repeat(180), 97], // Worst case for a CTA string limited to 180 UTF-16 code units.
    ['a'.repeat(2331), 185], ['é' + 'a'.repeat(2328), 185],
  ]) {
    assert.equal(extentOf(qrSvg(text)), extent, `${Buffer.byteLength(text)} UTF-8 bytes`);
  }
  assert.throws(() => qrSvg('a'.repeat(2332)), { name: 'RangeError', message: /UTF-8 bytes/ });
  assert.throws(() => qrSvg('é' + 'a'.repeat(2329)), { name: 'RangeError', message: /UTF-8 bytes/ });
  assert.equal(qrSvg('\ud800'), qrSvg('\ufffd'));
});

test('QR SVG keeps its quiet zone, escapes paints, and works when serialized', () => {
  const standalone = runInNewContext(`(${qrSvg.toString()})`);
  assert.equal(standalone(), '');
  assert.equal(qrSvg(), '');
  const svg = standalone('https://example.org/scan');
  assert.equal(svg, qrSvg('https://example.org/scan'));
  assert.match(svg, /width="148" height="148" viewBox="0 0 33 33" shape-rendering="crispEdges"/);
  assert.match(svg, /<rect width="33" height="33" fill="#ffffff"\/>/);
  assert.match(svg, /<path fill="#0f172a"/);
  const matrix = moduleMatrix(svg);
  formatMask(matrix);
  const fg = `test"'&<>`, bg = 'rgb(255,255,255)';
  const custom = standalone('https://example.org/?q=a&b=c', { size: 164, fg, bg });
  assert.match(custom, /width="164" height="164"/);
  assert.match(custom, /fill="test&quot;&apos;&amp;&lt;&gt;"/);
  assert.match(custom, /fill="rgb\(255,255,255\)"/);
  assert.ok(!custom.includes('https://example.org'));
  assert.throws(() => qrSvg('a', { size: 0 }), { name: 'RangeError' });
  assert.throws(() => qrSvg('a', { size: 'not a number' }), { name: 'RangeError' });
});

const appleDecoder = String.raw`
#import <Foundation/Foundation.h>
#import <CoreImage/CoreImage.h>
#include <stdio.h>
#include <stdlib.h>

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    if (argc != 3) return 1;
    NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
    CIImage *image = [CIImage imageWithContentsOfURL:url];
    int size = atoi(argv[2]);
    if (!image || image.extent.size.width != size || image.extent.size.height != size) {
      fputs("Core Image could not load an image of the requested pixel size\n", stderr);
      return 2;
    }
    CIDetector *detector = [CIDetector detectorOfType:CIDetectorTypeQRCode context:nil
      options:@{ CIDetectorAccuracy: CIDetectorAccuracyHigh }];
    for (CIQRCodeFeature *feature in [detector featuresInImage:image]) {
      if (!feature.messageString) continue;
      NSData *message = [feature.messageString dataUsingEncoding:NSUTF8StringEncoding];
      fwrite(message.bytes, 1, message.length, stdout);
      return 0;
    }
    fputs("Core Image did not find a readable QR code\n", stderr);
    return 3;
  }
}
`;

test('macOS Core Image decodes the rendered QR SVG at CTA sizes', {
  skip: process.platform !== 'darwin' && 'Core Image is only available on macOS',
}, async t => {
  const tools = spawnSync('/usr/bin/xcode-select', ['-p'], { encoding: 'utf8', timeout: 10_000 });
  if ((!tools.error && !tools.signal && tools.status !== 0) || tools.error?.code === 'ENOENT') {
    return t.skip('Apple command-line developer tools not available');
  }
  assert.ifError(tools.error);
  assert.equal(tools.status, 0, tools.stderr);
  const temp = await mkdtemp(join(tmpdir(), 'pixeloop-review-qr-'));
  try {
    const decoder = join(temp, 'decode');
    const compile = spawnSync('/usr/bin/clang', [
      '-x', 'objective-c', '-fobjc-arc', '-framework', 'Foundation', '-framework', 'CoreImage',
      '-', '-o', decoder,
    ], { input: appleDecoder, encoding: 'utf8', timeout: 30_000 });
    assert.ifError(compile.error);
    assert.equal(compile.status, 0, compile.stderr);

    const fixtures = [
      ['https://pixeloop.dev', 148],
      ['https://example.org/launch?ref=cta&offer=1#download', 136],
      ['https://pixeloop.dev/作品/💡?tag=café', 164],
      ['https://pixeloop.dev/'.padEnd(180, 'a'), 136],
      ['界'.repeat(180), 136],
      ['https://pixeloop.dev/'.padEnd(2331, 'a'), 740],
      ['é' + 'a'.repeat(2328), 740],
    ];
    for (const [index, [text, size]] of fixtures.entries()) {
      const svg = join(temp, `qr-${index}.svg`);
      const file = join(temp, `qr-${index}.png`);
      await writeFile(svg, qrSvg(text, { size }));
      await run('/usr/bin/sips', ['-s', 'format', 'png', svg, '--out', file], { timeout: 10_000 });
      const { stdout } = await run(decoder, [file, String(size)], { timeout: 10_000 });
      assert.equal(stdout, text, `decoded fixture ${index + 1} at ${size}px (${Buffer.byteLength(text)} bytes)`);
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
