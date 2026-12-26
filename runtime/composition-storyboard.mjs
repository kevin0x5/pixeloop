import { readFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditStillImage, renderStillImage } from './composition-image.mjs';
import { auditSceneVariety } from './composition-lint.mjs';
import { reviewTimeline } from './composition-review-timeline.mjs';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const resultStatus = result => result.status === 'fulfilled' ? 'ready'
  : result.reason?.name === 'AbortError' ? 'cancelled'
  : result.reason?.name === 'TimeoutError' ? 'timeout' : 'failed';
const failureLabel = { cancelled: '已取消', timeout: '超时', failed: '失败' };
const scoreClass = score => score == null ? 'unavailable' : score >= 92 ? 'good' : score >= 82 ? 'warn' : 'bad';

// Production Living Storyboard Approval Wall (kind="storyboard-html"):
// Renders real per-scene thumbnails + pixel audit scores + variety scorecard + interactive
// Approve / Flag-for-Revision review controls into a single offline self-contained HTML board.
export async function makeStoryboardWall({ root, film, chromium, title = 'Pixeloop Production Storyboard', signal }) {
  signal?.throwIfAborted();
  const { fps, frames, structured, scenes } = reviewTimeline(film, 6);
  const duration = frames / fps;
  const variety = structured && scenes.length > 1 ? auditSceneVariety(scenes, fps) : null;
  const scratch = await mkdtemp(join(tmpdir(), 'pixeloop-sb-'));
  const cards = [];
  try {
    for (const [i, s] of scenes.entries()) {
      signal?.throwIfAborted();
      const { startFrame, endFrame } = s;
      const shotFrames = endFrame - startFrame;
      const midFrame = startFrame + Math.floor((shotFrames - 1) * 0.55);
      const thumbPath = join(scratch, `shot-${i}.jpg`);
      const capture = { root, chromium, at: midFrame / fps, signal };
      const [thumb, audit] = await Promise.allSettled([
        (async () => {
          await renderStillImage({ ...capture, format: 'jpeg', scale: 1, output: thumbPath });
          const bytes = await readFile(thumbPath, { signal });
          if (bytes.length < 4 || bytes.readUInt16BE() !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) {
            throw new Error('Thumbnail capture did not produce a JPEG.');
          }
          return `data:image/jpeg;base64,${bytes.toString('base64')}`;
        })(),
        (async () => {
          const result = await auditStillImage(capture);
          if (!Number.isFinite(result?.score) || result.score < 0 || result.score > 100) {
            throw new Error('Image audit did not return a measured score.');
          }
          return result;
        })(),
      ]);
      // A caller cancellation stops the wall, not just the current card. Wait
      // for both tasks to settle before removing their temporary directory.
      signal?.throwIfAborted();
      cards.push({
        index: i + 1,
        id: s.id ?? `shot-${i + 1}`,
        title: s.title || `Sample ${i + 1}`,
        layout: s.layout ?? 'custom',
        transition: s.transition ?? (structured && i === 0 ? '起始' : '无已定义转场'),
        startFrame, endFrame, midFrame, shotFrames,
        caption: s.caption || s.narration || (Array.isArray(s.lines) ? s.lines[0] : '') || '',
        thumbnailStatus: resultStatus(thumb),
        auditStatus: resultStatus(audit),
        dataUrl: thumb.value,
        score: audit.value?.score ?? null,
        grade: audit.value?.grade ?? '',
        passed: audit.value?.passed === true,
        findings: audit.value?.findings ?? [],
      });
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  signal?.throwIfAborted();

  const measured = cards.filter(c => c.score !== null);
  const avgScore = measured.length ? Math.round(measured.reduce((sum, c) => sum + c.score, 0) / measured.length) : null;
  const pacingSegments = cards.map((c, idx) => {
    const pct = c.shotFrames / frames * 100;
    const score = c.score === null ? '未测量' : `${c.score} ${esc(c.grade)}`;
    return `<a href="#card-${idx}" class="sb-seg ${scoreClass(c.score)}" style="width:${pct}%" title="${esc(c.title)} (${(c.shotFrames / fps).toFixed(2)}s · ${score})"><span>${c.index}</span></a>`;
  }).join('');

  const cardsHtml = cards.map((c, idx) => `
    <article class="sb-card" id="card-${idx}" data-shot-id="${esc(c.id)}" data-status="unreviewed"
      data-start-frame="${c.startFrame}" data-end-frame="${c.endFrame}" data-sample-frame="${c.midFrame}"
      data-thumbnail-status="${c.thumbnailStatus}" data-audit-status="${c.auditStatus}">
      <div class="sb-thumb">
        ${c.dataUrl ? `<img src="${c.dataUrl}" alt="${esc(c.title)}"/>` : `<div class="sb-empty">预览${failureLabel[c.thumbnailStatus]}</div>`}
        <span class="sb-badge">#${String(c.index).padStart(2, '0')} · ${(c.startFrame / fps).toFixed(2)}s–${(c.endFrame / fps).toFixed(2)}s (${(c.shotFrames / fps).toFixed(2)}s)</span>
        <span class="sb-score ${scoreClass(c.score)}">${c.score === null ? '未测量' : `${c.score} ${esc(c.grade)}`}</span>
      </div>
      <div class="sb-meta">
        <div class="sb-row">
          <h3>${esc(c.title)}</h3>
          <span class="sb-pill">${esc(c.layout)}</span>
          <span class="sb-pill muted">${esc(c.transition)}</span>
        </div>
        ${c.caption ? `<p class="sb-copy">${esc(c.caption)}</p>` : ''}
        ${c.auditStatus !== 'ready' ? `<div class="sb-findings">像素体检${failureLabel[c.auditStatus]}，未生成评分。</div>`
          : c.findings.length ? `<ul class="sb-findings">${c.findings.slice(0, 2).map(f => `<li>${esc(f)}</li>`).join('')}</ul>`
          : c.passed ? '<div class="sb-ok">✓ 像素体检通过</div>' : '<div class="sb-findings">像素体检未达到通过条件。</div>'}
        <span class="sb-review-state" aria-live="polite">未审片</span>
        <div class="sb-actions">
          <button type="button" class="sb-btn approve" data-act="approved" aria-pressed="false">✓ 确认通过</button>
          <button type="button" class="sb-btn flag" data-act="revise" aria-pressed="false">⚑ 标记待修</button>
        </div>
      </div>
    </article>
  `).join('');

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${esc(title)} · Storyboard Wall</title>
  <style>
    *{box-sizing:border-box}body{margin:0;background:#121214;color:#f4f4f5;font:400 14px/1.5 -apple-system,"PingFang SC",system-ui,sans-serif;padding:28px 36px 56px}
    header{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:18px;padding-bottom:20px;border-bottom:1px solid rgba(255,255,255,.08)}
    h1{margin:0;font-size:26px;font-weight:600;letter-spacing:-.025em}
    .sub{color:#a1a1aa;font-size:13px;margin-top:4px}
    .kpis{display:flex;gap:12px;flex-wrap:wrap}
    .kpi{padding:10px 16px;border-radius:10px;background:#18181b;border:1px solid rgba(255,255,255,.08)}
    .kpi span{display:block;font-size:11px;color:#a1a1aa}
    .kpi strong{font:600 20px/1.2 "JetBrains Mono","SF Mono",monospace;color:#fafafa}
    .sb-pacing{display:flex;gap:4px;margin:20px 0 26px;height:32px}
    .sb-seg{display:flex;align-items:center;justify-content:center;background:#18181b;border:1px solid rgba(255,255,255,.08);border-bottom:3px solid #71717a;border-radius:6px;color:#a1a1aa;text-decoration:none;font:600 12px/1 "SF Mono",monospace}
    .sb-seg.good{border-bottom-color:#34d399}.sb-seg.warn{border-bottom-color:#d97706}.sb-seg.bad{border-bottom-color:#ef4444}
    .sb-seg:hover{background:#222227;color:#fff}
    .sb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(360px,100%),1fr));gap:20px}
    .sb-card{background:#18181b;border:1px solid rgba(255,255,255,.08);border-radius:14px;overflow:hidden;display:flex;flex-direction:column}
    .sb-card[data-status="revise"]{border-color:#ef4444}
    .sb-thumb{position:relative;aspect-ratio:${film.width}/${film.height};background:#09090b;overflow:hidden}
    .sb-thumb img{width:100%;height:100%;object-fit:cover;display:block}
    .sb-empty{display:grid;place-items:center;height:100%;color:#a1a1aa}
    .sb-badge{position:absolute;left:10px;top:10px;padding:4px 9px;border-radius:6px;background:rgba(12,12,14,.84);font:600 11px/1 "SF Mono",monospace;color:#e4e4e7}
    .sb-score{position:absolute;right:10px;top:10px;padding:4px 9px;border-radius:6px;font:700 12px/1 "SF Mono",monospace}
    .sb-score.good{background:#064e3b;color:#6ee7b7}.sb-score.warn{background:#78350f;color:#fcd34d}.sb-score.bad{background:#7f1d1d;color:#fca5a5}
    .sb-score.unavailable{background:#27272a;color:#a1a1aa}
    .sb-meta{padding:16px 18px;display:flex;flex-direction:column;gap:10px;flex:1}
    .sb-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .sb-row h3{margin:0;font-size:16px;font-weight:600;flex:1}
    .sb-pill{padding:3px 8px;border-radius:6px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);font:500 11px/1 "SF Mono",monospace;color:#e4e4e7}
    .sb-pill.muted{color:#a1a1aa}
    .sb-copy{margin:0;color:#d4d4d8;font-size:13px}
    .sb-ok{font-size:12px;color:#34d399}
    .sb-findings{margin:0;padding-left:16px;color:#fca5a5;font-size:12px}
    .sb-review-state{font-size:12px;color:#d4d4d8}
    .sb-actions{margin-top:auto;display:flex;gap:8px;padding-top:8px}
    .sb-btn{flex:1;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.1);background:transparent;color:#a1a1aa;font:600 12px/1 inherit;cursor:pointer}
    .sb-btn.approve.active{background:#064e3b;border-color:#10b981;color:#ecfdf5}
    .sb-btn.flag.active{background:#7f1d1d;border-color:#ef4444;color:#fef2f2}
    .sb-export{padding:10px 16px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:#f4f4f5;color:#121214;font:600 13px/1 inherit;cursor:pointer}
    .sb-variety{margin:0 0 18px;padding:12px 16px;border-radius:10px;background:#18181b;border:1px solid rgba(255,255,255,.08);font-size:13px;color:#d4d4d8}
    #sb-export-panel{margin-bottom:20px;padding:12px 16px;border:1px solid #52525b;border-radius:10px}
    #sb-export-panel a{color:#7dd3fc}
    #sb-export-json{display:block;width:100%;margin-top:8px;min-height:110px;background:#09090b;color:#f4f4f5;font:13px monospace}
  </style></head><body>
    <header>
      <div><h1>${esc(title)}</h1><div class="sub">Pixeloop Living Storyboard Approval Wall · ${film.width}×${film.height} · ${fps} fps · ${duration}s · ${cards.length} 镜</div></div>
      <div class="kpis">
        <div class="kpi"><span>平均像素体检 · ${measured.length}/${cards.length} 已测量</span><strong>${avgScore ?? '—'}</strong></div>
        <div class="kpi"><span>导演节奏多样性</span><strong>${variety?.score ?? '—'}</strong></div>
        <button type="button" class="sb-export" id="copy-review" aria-controls="sb-export-panel" aria-expanded="false">导出审片结论 JSON</button>
      </div>
    </header>
    <div class="sb-pacing" aria-label="时间线节奏比例">${pacingSegments}</div>
    ${variety?.issues.length ? `<div class="sb-variety"><strong>导演节奏提醒：</strong>${variety.issues.map(i => esc(i.message)).join(' · ')}</div>` : ''}
    ${structured ? '' : '<div class="sb-variety">自由 HTML 按等分时间取样；这些分段不代表原片镜头或转场。</div>'}
    <section id="sb-export-panel" hidden>
      <a id="sb-download-review" download="pixeloop-review.json">下载 JSON</a>
      <label for="sb-export-json"> · 也可以手动复制下方 JSON</label>
      <textarea id="sb-export-json" readonly></textarea>
    </section>
    <section class="sb-grid">${cardsHtml}</section>
    <script>
      document.querySelectorAll('.sb-card').forEach(card => {
        card.querySelectorAll('.sb-btn').forEach(btn => {
          btn.onclick = () => {
            const act = btn.dataset.act;
            card.dataset.status = act;
            card.querySelector('.sb-review-state').textContent = act === 'approved' ? '已确认通过' : '待修订';
            card.querySelectorAll('.sb-btn').forEach(b => {
              b.classList.toggle('active', b === btn);
              b.setAttribute('aria-pressed', String(b === btn));
            });
          };
        });
      });
      const button = document.getElementById('copy-review');
      const download = document.getElementById('sb-download-review');
      const output = document.getElementById('sb-export-json');
      let url;
      button.onclick = () => {
        const decision = [...document.querySelectorAll('.sb-card')].map(c => ({ shotId: c.dataset.shotId, status: c.dataset.status }));
        output.value = JSON.stringify(decision, null, 2) + '\\n';
        document.getElementById('sb-export-panel').hidden = false;
        button.setAttribute('aria-expanded', 'true');
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(new Blob([output.value], { type: 'application/json' }));
        download.href = url;
        download.click();
      };
    </script>
  </body></html>`;

  return {
    content: html, type: 'text/html; charset=utf-8',
    summary: {
      shotCount: cards.length, avgScore, varietyScore: variety?.score ?? null,
      measuredCount: measured.length, thumbnailCount: cards.filter(c => c.thumbnailStatus === 'ready').length,
    },
  };
}
