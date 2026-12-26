import { execFile } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { formats } from './creative-benchmark-tasks.mjs';

const exec = promisify(execFile);
const mime = { image: 'image/png', audio: 'audio/wav', video: 'video/mp4' };
const codec = { image: 'png', audio: 'pcm_s16le', video: 'h264' };

// Use the same local delivery tools as the renderer. Never pass a source
// filename, container tags, extra streams or executable artwork to the panel.
export async function prepareMedia(task, source, scratch) {
  const { kind, width, height, duration, sampleRate, fps } = task;
  const input = ['-protocol_whitelist', 'file', '-f', { image: 'png_pipe', video: 'mov', audio: 'wav' }[kind], '-i', source];
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', ...input], { timeout: 30000 });
  const { streams, format } = JSON.parse(stdout);
  const [stream] = streams;
  if (streams.length !== 1 || stream.codec_name !== codec[kind] ||
      (kind !== 'audio' && (stream.width !== width || stream.height !== height)) ||
      (kind === 'audio' && (Number(stream.sample_rate) !== sampleRate || stream.channels !== 2)) ||
      (kind === 'video' && (stream.avg_frame_rate !== `${fps}/1` || Number(stream.nb_frames) !== fps * duration)) ||
      (duration && !(Math.abs(Number(format.duration) - duration) < 0.001))) {
    throw new Error('media-spec-mismatch');
  }
  const out = join(scratch, `media.${formats[kind]}`);
  const encode = {
    image: ['-frames:v', '1', '-c:v', 'png', '-pix_fmt', 'rgb24'],
    audio: ['-c:a', 'pcm_s16le', '-fflags', '+bitexact'],
    video: ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '15', '-threads', '1', '-movflags', '+faststart'],
  }[kind];
  await exec('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-xerror', ...input,
    '-map', '0:0', '-map_metadata', '-1', '-map_metadata:s', '-1', '-map_chapters', '-1', ...encode, out], { timeout: 120000 });
  return `data:${mime[kind]};base64,${await readFile(out, 'base64')}`;
}

// Serialize this function alone; it has no access to the allocation key.
function panel({ packet, cards }) {
  const el = id => document.getElementById(id);
  const answers = new Map();
  const ballot = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
  let index = 0;
  function display() {
    const { token, prompt, kind, A, B } = cards[index];
    el('position').textContent = `${index + 1} / ${cards.length}`;
    el('prompt').textContent = prompt;
    el('prev').disabled = index === 0;
    el('advance').textContent = index + 1 === cards.length ? '导出完整答卷' : '下一题';
    el('form').reset();
    const saved = answers.get(token);
    if (saved) {
      for (const name of ['A', 'B', 'vote', 'note']) el('form').elements.namedItem(name).value = saved[name];
    }
    el('error').textContent = '';
    for (const [label, source] of Object.entries({ A, B })) {
      const media = document.createElement(kind === 'image' ? 'img' : kind);
      media.setAttribute('aria-label', label);
      media.controls = true;
      media.onplay = () => document.querySelectorAll('audio,video').forEach(item => {
        if (item !== media) item.pause();
      });
      media.onerror = () => { el('error').textContent = '无法解码，请更换浏览器后重试，不要猜测评分。'; };
      media.src = source;
      el(`media${label}`).replaceChildren(media);
    }
  }
  function remember() {
    const { token } = cards[index];
    const form = new FormData(el('form'));
    answers.set(token, { token, A: Number(form.get('A')), B: Number(form.get('B')),
      vote: form.get('vote') || '', note: form.get('note') });
  }
  el('prev').onclick = () => { remember(); index--; display(); };
  el('form').onsubmit = event => {
    event.preventDefault();
    if (el('error').textContent) return;
    remember();
    if (index + 1 < cards.length) { index++; display(); return; }
    const data = JSON.stringify({ packet, ballot, answers: [...answers.values()] }, null, 2);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    a.download = `ballot-${ballot}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  display();
}

function reviewHtml(payload) {
  const option = label => `<section><h2>${label}</h2><div id="media${label}"></div>
    <label>综合评分 <select name="${label}" required><option value="">请选择</option>
    ${[1, 2, 3, 4, 5].map(n => `<option>${n}</option>`).join('')}</select></label></section>`;
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>创作评审 · A/B</title>
<style>
body{max-width:1100px;margin:auto;padding:3vw;background:#13151a;color:#f7f7fa;font:16px/1.6 system-ui}
header,article,footer{display:flex;justify-content:space-between;gap:16px;align-items:center}
section{flex:1;min-width:0;text-align:center;background:#20242d;padding:14px;border-radius:14px}
h2{margin:0}img,video,audio{display:block;width:100%;max-height:48vh;object-fit:contain;margin:14px auto}
select,input,button{font:inherit;padding:8px;border:0;border-radius:6px}button{cursor:pointer}
fieldset{border:0;padding:16px 0}label{margin-right:14px}#error{color:#ffb0a1}#advance{background:#adf5cf}
@media(max-width:650px){article{display:block}section{margin-bottom:12px}img,video{max-height:32vh}}
</style><header><h1>同题评审</h1><b id="position"></b></header>
<p>只评改稿。请看完或听完两稿，按切题、完成度和表现力综合打分。1 不合格 · 3 可用 · 5 优秀。刷新会清空进度。</p>
<h3 id="prompt"></h3><form id="form"><article>${option('A')}${option('B')}</article>
<p role="alert" id="error"></p><fieldset><legend>更愿意采用哪稿？</legend>
<label><input type="radio" name="vote" value="A" required> A</label>
<label><input type="radio" name="vote" value="tie"> 平局</label>
<label><input type="radio" name="vote" value="B"> B</label>
<input name="note" maxlength="500" aria-label="理由" placeholder="理由（可选，不填姓名）"></fieldset>
<footer><button id="prev" type="button">上一题</button><button id="advance" type="submit"></button></footer></form>
<script>(${panel.toString()})(${JSON.stringify(payload).replaceAll('<', '\\u003c')})</script></html>`;
}

export async function publish(out, pairs, seed = randomBytes(32).toString('hex')) {
  const mac = value => createHmac('sha256', seed).update(value).digest('hex');
  const packet = mac(JSON.stringify(pairs.map(({ task, hashes }) => [task.briefHash, hashes])));
  const cards = [];
  const key = pairs.map(({ task: { id, kind, prompt, briefHash }, media }) => {
    // Replay allocation for the same briefs even if a codec changes bytes;
    // packet still binds ballots to the exact original delivery files.
    const token = mac(`card:${briefHash}:${id}`);
    const side = parseInt(mac(`side:${token}`)[0], 16) % 2 ? 'A' : 'B';
    const [A, B] = side === 'A' ? media : [...media].reverse();
    cards.push({ token, kind, prompt, A, B });
    return { token, id, kind, side };
  });
  cards.sort((a, b) => a.token.localeCompare(b.token));
  await writeFile(join(out, 'key.json'), JSON.stringify({ seed, packet, key }, null, 2), { mode: 0o600 });
  await writeFile(join(out, 'review.html'), reviewHtml({ packet, cards }));
}

function wilson(wins, total) {
  if (!total) return null;
  const z = 1.95996398454, p = wins / total, d = 1 + z * z / total;
  const center = (p + z * z / (2 * total)) / d;
  const half = z * Math.sqrt((p * (1 - p) + z * z / (4 * total)) / total) / d;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

export function summarize({ packet, key }, ballots) {
  const seen = new Set();
  const votes = new Map(key.map(({ token }) => [token, []]));
  for (const ballot of ballots) {
    if (ballot.packet !== packet || typeof ballot.ballot !== 'string' || !/^[a-f0-9]{32}$/.test(ballot.ballot) || seen.has(ballot.ballot) ||
        !Array.isArray(ballot.answers) || ballot.answers.length !== key.length) throw new Error('答卷重复、题包不符或题数错误');
    seen.add(ballot.ballot);
    const answered = new Set();
    for (const answer of ballot.answers) {
      const { token, A, B, vote } = answer;
      if (!votes.has(token) || answered.has(token) || !['A', 'B', 'tie'].includes(vote) ||
          ![A, B].every(v => Number.isInteger(v) && v >= 1 && v <= 5)) throw new Error('答卷题号或评分无效');
      answered.add(token);
      votes.get(token).push(answer);
    }
  }
  const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  const tasks = key.map(({ token, side, id, kind }) => {
    const rows = votes.get(token);
    const other = side === 'A' ? 'B' : 'A';
    const count = side => rows.filter(r => r.vote === side).length;
    const wins = count(side), losses = count(other), ties = count('tie');
    const result = !rows.length ? null : wins > rows.length / 2 ? 'win' : losses > rows.length / 2 ? 'loss' : 'tieOrSplit';
    return { id, kind, wins, losses, ties, result, candidate: mean(rows.map(r => r[side])), control: mean(rows.map(r => r[other])) };
  });
  const groups = ['all', 'image', 'audio', 'video'].map(kind => {
    const rows = tasks.filter(t => t.result && (kind === 'all' || t.kind === kind));
    const wins = rows.filter(t => t.result === 'win').length;
    const losses = rows.filter(t => t.result === 'loss').length;
    const n = wins + losses;
    return { kind, tasks: rows.length, wins, losses, tieOrSplit: rows.length - n,
      decisiveWinRate: n ? wins / n : null, wilson95: wilson(wins, n),
      candidateScore: mean(rows.map(r => r.candidate)), controlScore: mean(rows.map(r => r.control)) };
  });
  return { packet, ballots: seen.size, groups, tasks };
}
