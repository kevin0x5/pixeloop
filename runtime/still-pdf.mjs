import { writeFile } from 'node:fs/promises';
import { Invalid } from './domain.mjs';
import { stillEvidenceEvaluator } from './composition-still-evidence.mjs';

// Chromium/Skia writes a classic cross-reference table and direct page
// dictionaries. Inspect those objects, not arbitrary strings in the artwork
// or compressed streams. Fail closed if the encoder changes its PDF dialect.
function readPage(bytes) {
  const invalid = () => { throw new Invalid('无法验证打印文件的单页 PDF 结构或 MediaBox。'); };
  const tail = bytes.subarray(-1024).toString('latin1');
  const start = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if (!start || bytes.subarray(0, 5).toString() !== '%PDF-') invalid();
  const table = bytes.subarray(Number(start[1])).toString('latin1');
  const header = /^xref\s+0\s+(\d+)\s+/.exec(table);
  if (!header) invalid();
  const entries = table.slice(header[0].length).split(/\r?\n/, Number(header[1]));
  if (entries.length !== Number(header[1])) invalid();
  const pages = [];
  for (const entry of entries) {
    const ref = /^(\d{10}) \d{5} n/.exec(entry);
    if (!ref) continue;
    const offset = Number(ref[1]);
    const prefix = bytes.subarray(offset, offset+128).toString('latin1');
    if (!/^\d+ \d+ obj\s*<<\s*\/Type\s*\/Page\b/.test(prefix)) continue;
    const end = bytes.indexOf('endobj', offset);
    if (end<0) invalid();
    const obj = bytes.subarray(offset,end).toString('latin1');
    if (!/\/Contents\b/.test(obj)) invalid();
    const field = /\/MediaBox\s*\[([^\]]+)\]/.exec(obj);
    const box = field?.[1].trim().split(/\s+/).map(Number);
    if (box?.length !== 4 || !box.every(Number.isFinite) || box[2] <= box[0] || box[3] <= box[1]) invalid();
    pages.push({ box, offset:offset+field.index, length:field[0].length });
  }
  if (pages.length !== 1) throw new Invalid(`PDF 预期为单页，实际解析出 ${pages.length} 页。`);
  return pages[0];
}

function dimensions({ box }) {
  const [x, y, right, top] = box;
  const mm = pts => Number((pts*25.4/72).toFixed(3));
  return { pages: 1, mediaBox: box, widthMm: mm(right-x), heightMm: mm(top-y) };
}

export function inspectStillPdf(bytes) {
  return dimensions(readPage(bytes));
}

// Called last in a page's lifetime. Keep the already composed CSS coordinate
// space; Chromium's print scale maps it to paper independently of screenshot DPR.
export async function printStillPdf(page, { output, width, height, at, aspectRatio, signal }) {
  const a4 = aspectRatio === 'A4';
  const widthMm = a4 ? 210 : width*25.4/96;
  const heightMm = a4 ? 297 : height*25.4/96;
  // CDP only accepts 0.1..2. A very small custom canvas can be enlarged
  // further with CSS zoom, still preserving the requested physical sheet.
  const fit = a4 ? Math.min(widthMm*96/25.4/width, heightMm*96/25.4/height) : 1;
  const scale = Math.min(2, fit);
  const cssSize = a4 ? '210mm 297mm' : `${width}px ${height}px`;
  const inspect = await stillEvidenceEvaluator(page.call);
  await page.call('Emulation.setEmulatedMedia', { media: 'screen' });
  // A centered absolute stage occupies 150% of the page *before* its
  // translate(-50%, -50%). Anchor its containing block outside print flow
  // so that pre-transform overflow cannot generate a blank second sheet.
  await inspect(`(()=>{
    const s=document.createElement('style');
    s.textContent='@page{size:${cssSize}!important;margin:0!important}html,body{margin:0!important;padding:0!important;width:${width}px!important;height:${height}px!important;overflow:hidden!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}html{zoom:${fit/scale}!important}';
    s.textContent+='body{position:fixed!important;top:0!important;left:0!important}';
    document.head.append(s);
    return document.fonts.ready.then(()=>true);
  })()`);
  const { data } = await page.call('Page.printToPDF', {
    printBackground: true, preferCSSPageSize: true,
    paperWidth: widthMm/25.4, paperHeight: heightMm/25.4,
    marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, scale,
  });
  const bytes = Buffer.from(data, 'base64');
  const sheet = readPage(bytes);
  const printed = dimensions(sheet);
  // Never disguise wrong print scaling by resizing the page. Only compensate
  // Skia's fractional-mm device rounding, preserving all byte offsets, content
  // streams and embedded fonts. Shorter fields from other encoders stay intact.
  if (Math.abs(printed.widthMm-widthMm) > .5 || Math.abs(printed.heightMm-heightMm) > .5) {
    throw new Invalid(`PDF 实测纸张尺寸不符：${printed.widthMm} × ${printed.heightMm} mm。`);
  }
  if (a4 && sheet.box[0]===0 && sheet.box[1]===0) {
    const exact = `/MediaBox[0 0 ${(widthMm*72/25.4).toFixed(4)} ${(heightMm*72/25.4).toFixed(4)}]`;
    if (exact.length<=sheet.length) bytes.write(exact.padEnd(sheet.length),sheet.offset,'ascii');
  }
  const verification = inspectStillPdf(bytes);
  signal.throwIfAborted();
  await writeFile(output, bytes, { mode: 0o600, signal });
  return {
    path: output, mime: 'application/pdf', width, height, at: Number(at.toFixed(3)),
    bytes: bytes.length, vector: true, paper: { widthMm, heightMm }, verification,
  };
}
