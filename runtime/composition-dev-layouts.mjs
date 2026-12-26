import { readStory, stageFlow, materialProgram } from './story-flow.mjs';
import { Invalid } from './domain.mjs';

const safeStr = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

export function readDevScene(scene, portrait=false) {
  const { layout } = scene;
  if (layout === 'code') {
    const cfg = scene.code;
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg) || !safeStr(cfg.source, 2400)) {
      throw new Invalid('code 镜头需要提供 code.source 代码文本（1–2400 字符）。');
    }
    const sourceLines = cfg.source.replace(/\r\n?/g, '\n').split('\n').slice(0, 18);
    const beforeLines = typeof cfg.before === 'string' && cfg.before.trim()
      ? cfg.before.replace(/\r\n?/g, '\n').split('\n').slice(0, 18) : null;
    const highlights = Array.isArray(cfg.highlights)
      ? cfg.highlights.filter(n => Number.isInteger(n) && n >= 1 && n <= sourceLines.length) : [];
    const filename = safeStr(cfg.filename, 64) ? cfg.filename.trim() : '';
    const language = safeStr(cfg.language, 24) ? cfg.language.trim().toLowerCase() : 'js';
    return { code: { filename, language, lines: sourceLines, beforeLines, highlights } };
  }
  if (layout === 'terminal') {
    const cfg = scene.terminal;
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg) || !safeStr(cfg.command, 240)) {
      throw new Invalid('terminal 镜头需要提供 terminal.command 命令文本。');
    }
    const output = Array.isArray(cfg.output)
      ? cfg.output.filter(l => typeof l === 'string').slice(0, 12).map(l => l.slice(0, 140)) : [];
    const prompt = safeStr(cfg.prompt, 32) ? cfg.prompt.trim() : '$';
    const highlight = Number.isInteger(cfg.highlight) && cfg.highlight >= 0 && cfg.highlight < output.length
      ? cfg.highlight : -1;
    return { terminal: { prompt, command: cfg.command.trim(), output, highlight } };
  }
  if (layout === 'flow') {
    const cfg = scene.flow;
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg) || !Array.isArray(cfg.nodes) ||
        cfg.nodes.length < 2 || cfg.nodes.length > 8) {
      throw new Invalid('flow 架构镜头需要 2–8 个节点（flow.nodes）。');
    }
    const ids = new Set();
    const nodes = cfg.nodes.map(n => {
      if (!n || !safeStr(n.id, 32) || ids.has(n.id.trim()) || !safeStr(n.label, 36)) {
        throw new Invalid('flow.nodes 每项需要唯一 id 与 label（1–36 字）。');
      }
      ids.add(n.id.trim());
      return { id: n.id.trim(), label: n.label.trim(), ...(safeStr(n.sub, 48) && { sub: n.sub.trim() }) };
    });
    const rawEdges = Array.isArray(cfg.edges) ? cfg.edges : nodes.slice(0, -1).map((n, i) => ({ from: n.id, to: nodes[i + 1].id }));
    const edges = rawEdges.slice(0, 12).map(e => {
      if (!e || !ids.has(e.from) || !ids.has(e.to)) throw new Invalid('flow.edges 必须连接已存在的节点 ID。');
      return { from: e.from, to: e.to, ...(safeStr(e.label, 28) && { label: e.label.trim() }) };
    });
    const direction = cfg.direction === 'vertical' ? 'vertical' : 'horizontal';
    const story=readStory(cfg.story,edges);
    const flow={nodes,edges,direction,...(story&&{story})};
    const linear=edges.length===nodes.length-1 && edges.every((e,i)=>e.from===nodes[i].id&&e.to===nodes[i+1].id&&!e.label);
    if(story||!linear)flow.picture=stageFlow(flow,portrait);
    if(story?.art==='objects'){
      const program=linear&&materialProgram(nodes.map(n=>n.label));
      if(program)flow.picture.program=program;
    }
    return {flow};
  }
  return {};
}

export const devLayoutStyles = `
  #stage :is(.code,.terminal,.flow){justify-content:flex-start;padding:7.5% 7.5% 11%}
  #stage :is(.code,.terminal,.flow) h1{font-size:calc(var(--headline)*.72);margin-bottom:.38em;max-width:100%}
  .px-window{position:relative;width:100%;flex:1;min-height:0;display:flex;flex-direction:column;border-radius:.95em;
    background:linear-gradient(160deg,#0f172a 0%,#090f1d 100%);color:#e7eefb;
    border:1px solid color-mix(in srgb,var(--accent) 34%,rgba(255,255,255,.14));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.16),0 1.4em 3.6em rgba(0,0,0,.55),0 0 3.2em color-mix(in srgb,var(--accent) 14%,transparent);overflow:hidden}
  .px-window-bar{display:flex;align-items:center;gap:.45em;padding:.68em 1em;background:rgba(255,255,255,.04);
    border-bottom:1px solid rgba(255,255,255,.08);font-size:calc(var(--small)*.84);letter-spacing:.06em;color:#9db0cc}
  .px-dots{display:inline-flex;gap:.35em;margin-right:.4em}
  .px-dots i{width:.58em;height:.58em;border-radius:50%;display:block;background:#ff5f57}
  .px-dots i:nth-child(2){background:#febc2e}
  .px-dots i:nth-child(3){background:#28c840}
  .px-code-body,.px-term-body{flex:1;padding:.85em 1.05em;font-family:"SF Mono",Menlo,Consolas,monospace;
    font-size:calc(var(--small)*1.32);line-height:1.42;overflow:hidden;display:grid;align-content:start;gap:.18em}
  .px-code-line{display:grid;grid-template-columns:2.4em minmax(0,1fr);gap:.65em;padding:.08em .45em;border-radius:.28em;
    border-left:3px solid transparent;white-space:pre;overflow:hidden;text-overflow:ellipsis}
  .px-code-line .ln{color:#5e7290;text-align:right;user-select:none;font-variant-numeric:tabular-nums}
  .px-code-line.hi{background:color-mix(in srgb,var(--accent) 18%,transparent);border-left-color:var(--accent)}
  .px-code-line.dim{opacity:.36}
  .px-code-line.added{background:rgba(46,204,113,.16);border-left-color:#34d399}
  .px-tok-kw{color:#c084fc;font-weight:600}.px-tok-str{color:#86efac}.px-tok-num{color:#fbbf24}.px-tok-cmt{color:#64748b;font-style:italic}
  .px-term-cmd{display:flex;align-items:baseline;gap:.5em;color:#f8fafc;font-weight:600;margin-bottom:.4em;white-space:pre-wrap;word-break:break-all}
  .px-term-prompt{color:var(--accent)}
  .px-term-cursor{display:inline-block;width:.5em;height:1.05em;background:var(--accent);vertical-align:text-bottom;margin-left:.15em}
  .px-term-out{color:#cbd5e1;padding:.1em .4em;border-radius:.25em;white-space:pre-wrap;word-break:break-word}
  .px-term-out.ok{color:#6ee7b7}.px-term-out.err{color:#fca5a5}
  .px-term-out.focus{background:color-mix(in srgb,var(--accent) 22%,transparent);color:#fff;font-weight:600}
  .px-flow-stage{position:relative;width:100%;flex:1;min-height:0}
  #stage .flow:has(.px-fork){padding:5% 7% 6%}
  #stage .flow:has(.px-fork) h1{font-size:calc(var(--headline)*.6);margin-bottom:0}
  #stage .px-fork{flex:1;min-height:0}
  .px-flow-stage svg{width:100%;height:100%;display:block;overflow:visible}
  .px-flow-node rect{fill:rgba(16,28,46,.88);stroke:rgba(164,205,255,.35);stroke-width:2}
  .px-flow-node.active rect{stroke:var(--accent);stroke-width:3}
  .px-flow-node text{fill:#f1f5f9;font-family:-apple-system,"PingFang SC",system-ui,sans-serif;text-anchor:middle}
  .px-flow-node .sub{fill:#94a3b8}
  #stage:is(.editorial,.paper,.ink,.swiss) .px-flow-node rect{fill:#ffffff;stroke:#1f2937}
  #stage:is(.editorial,.paper,.ink,.swiss) .px-flow-node text{fill:#111827}
  #stage:is(.editorial,.paper,.ink,.swiss) .px-flow-node .sub{fill:#4b5563}
  #stage.mobile :is(.code,.terminal,.flow){padding:8% 6% 14%}
  #stage.mobile .px-code-body,#stage.mobile .px-term-body{font-size:calc(var(--small)*.84)}
`;

// Browser-side renderer factory injected cleanly via Function.prototype.toString()
export function createDevGuide(article, scene, width, height, fps = 30) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const highlightSyntax = line => {
    const tokens = [];
    const tagOf = i => {
      let n = i, s = '';
      do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
      return `\u0000${s}\u0000`;
    };
    const fromTag = s => {
      let n = 0;
      for (const ch of s) n = n * 26 + (ch.charCodeAt(0) - 64);
      return n - 1;
    };
    const stash = html => { tokens.push(html); return tagOf(tokens.length - 1); };
    let out = esc(line)
      .replace(/(&quot;(?:\\.|[^&])*?&quot;|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/.*$|#.*$)/g, m => {
        if (m.startsWith('//') || m.startsWith('#')) return stash(`<span class="px-tok-cmt">${m}</span>`);
        return stash(`<span class="px-tok-str">${m}</span>`);
      })
      .replace(/\b(import|export|from|const|let|var|function|async|await|return|if|else|for|while|class|new|def|True|False|None|type|interface)\b/g,
        '<span class="px-tok-kw">$1</span>')
      .replace(/\b(\d+(?:\.\d+)?)\b/g, '<span class="px-tok-num">$1</span>');
    return out.replace(/\u0000([A-Z]+)\u0000/g, (_, tag) => tokens[fromTag(tag)] ?? '');
  };

  if (scene.layout === 'code' && scene.code) {
    const win = document.createElement('div');
    win.className = 'px-window';
    const bar = document.createElement('div');
    bar.className = 'px-window-bar';
    bar.innerHTML = `<span class="px-dots"><i></i><i></i><i></i></span><span>${esc(scene.code.filename || scene.code.language || 'code')}</span>`;
    const body = document.createElement('div');
    body.className = 'px-code-body';
    win.append(bar, body);
    article.append(win);

    const hasBefore = Array.isArray(scene.code.beforeLines) && scene.code.beforeLines.length > 0;
    const allLines = [...scene.code.lines, ...(scene.code.beforeLines ?? [])];
    const columns = Math.max(...allLines.map(line => Array.from(line.replace(/[^\x00-\x7f]/g, 'XX')).length));
    const count = Math.max(scene.code.lines.length, scene.code.beforeLines?.length ?? 0);
    body.style.fontSize = `${Math.min(Math.min(width,height)*.045,width*.84/(columns*.64+7),height*.46/(count*1.8+2))}px`;
    const beforeSet = new Set(scene.code.beforeLines ?? []);
    const makeRows = (lines, mode) => lines.map((line, i) => {
      const row = document.createElement('div');
      const lineNo = i + 1;
      const hi = mode === 'after' && scene.code.highlights.includes(lineNo);
      const dim = mode === 'after' && scene.code.highlights.length > 0 && !hi;
      const added = mode === 'after' && hasBefore && !beforeSet.has(line);
      row.className = 'px-code-line' + (hi ? ' hi' : '') + (dim ? ' dim' : '') + (added ? ' added' : '');
      row.setAttribute('data-pixeloop-read', '1');
      row.innerHTML = `<span class="ln">${lineNo}</span><code>${highlightSyntax(line)}</code>`;
      return row;
    });
    const afterRows = makeRows(scene.code.lines, 'after');
    const beforeRows = hasBefore ? makeRows(scene.code.beforeLines, 'before') : null;
    let currentMode = null;

    return frame => {
      const p = frame / Math.max(1, scene.frames - 1);
      const mode = hasBefore && p < 0.36 ? 'before' : 'after';
      if (mode !== currentMode) {
        currentMode = mode;
        body.replaceChildren(...(mode === 'before' ? beforeRows : afterRows));
      }
      const rows = mode === 'before' ? beforeRows : afterRows;
      const localP = hasBefore && mode === 'after' ? Math.min(1, (p - 0.36) / 0.32) : Math.min(1, p / 0.45);
      rows.forEach((row, idx) => {
        const u = Math.max(0, Math.min(1, localP * 1.4 - idx * Math.min(0.055, 0.4 / Math.max(1, rows.length - 1))));
        const eased = 1 - Math.pow(1 - u, 3);
        const targetOpacity = row.classList.contains('dim') ? 0.36 : 1;
        row.style.opacity = String(eased * targetOpacity);
        row.style.transform = `translateY(${((1 - eased) * 10).toFixed(2)}px)`;
      });
    };
  }

  if (scene.layout === 'terminal' && scene.terminal) {
    const win = document.createElement('div');
    win.className = 'px-window';
    const bar = document.createElement('div');
    bar.className = 'px-window-bar';
    bar.innerHTML = '<span class="px-dots"><i></i><i></i><i></i></span><span>Terminal</span>';
    const body = document.createElement('div');
    body.className = 'px-term-body';
    const cmdLine = document.createElement('div');
    cmdLine.className = 'px-term-cmd';
    const promptEl = document.createElement('span');
    promptEl.className = 'px-term-prompt';
    promptEl.textContent = scene.terminal.prompt;
    const typedEl = document.createElement('span');
    typedEl.setAttribute('data-pixeloop-read', '1');
    const cursorEl = document.createElement('span');
    cursorEl.className = 'px-term-cursor';
    cmdLine.append(promptEl, typedEl, cursorEl);
    body.append(cmdLine);

    const outNodes = scene.terminal.output.map((line, i) => {
      const div = document.createElement('div');
      const isOk = /(?:✓|ok|pass|done|ready|成功|通过)/i.test(line);
      const isErr = /(?:✗|err|fail|失败|错误)/i.test(line);
      div.className = 'px-term-out' + (i === scene.terminal.highlight ? ' focus' : isOk ? ' ok' : isErr ? ' err' : '');
      div.textContent = line;
      div.setAttribute('data-pixeloop-read', '1');
      body.append(div);
      return div;
    });
    win.append(bar, body);
    article.append(win);

    const chars = Array.from(scene.terminal.command);
    return frame => {
      const p = frame / Math.max(1, scene.frames - 1);
      const typeP = Math.min(1, p / 0.34);
      const visible = typeP >= 1 ? chars.join('') : chars.slice(0, Math.floor(chars.length * typeP)).join('');
      typedEl.textContent = visible;
      cursorEl.style.opacity = typeP < 1 ? '1' : String(Math.floor(frame * 3 / fps) % 2 ? 0.9 : 0.15);
      const outStart = 0.38;
      const outSpan = Math.max(0.25, 0.42);
      outNodes.forEach((node, idx) => {
        const at = outStart + (idx / Math.max(1, outNodes.length)) * outSpan;
        const u = Math.max(0, Math.min(1, (p - at) / 0.08));
        node.style.opacity = String(u);
        node.style.transform = `translateY(${((1 - u) * 8).toFixed(2)}px)`;
      });
    };
  }

  if (scene.layout === 'flow' && scene.flow) {
    const ns = 'http://www.w3.org/2000/svg';
    const wrap = document.createElement('div');
    wrap.className = 'px-flow-stage';
    const svg = document.createElementNS(ns, 'svg');
    const vw = 1000, vh = height > width ? 960 : 520;
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    wrap.append(svg);
    article.append(wrap);

    const { nodes, edges, direction } = scene.flow;
    const vertical = direction === 'vertical' || height > width;
    const count = nodes.length;
    const relay = edges.length===count-1 && edges.every((e,i)=>e.from===nodes[i].id&&e.to===nodes[i+1].id&&!e.label);
    const cols = vertical ? (count > 4 ? 2 : 1) : Math.min(count, 4);
    const rows = Math.ceil(count / cols);
    const nodeW = vertical ? (cols === 2 ? 360 : 560) : Math.min(220, Math.floor((vw - 90) / cols) - 34);
    const nodeH = vertical ? Math.min(130, Math.floor((vh - 80) / rows) - 32) : (rows > 1 ? 135 : 165);

    const pos = new Map();
    nodes.forEach((node, i) => {
      const row = Math.floor(i / cols);
      const rowCount = Math.min(cols, count - row * cols);
      // On a chain, turn back along the second row instead of crossing
      // previously visited nodes on a long diagonal.
      const col = relay && row%2 ? cols-1-i%cols : i%cols;
      const cellW = vw / (relay ? cols : rowCount);
      const cellH = vh / rows;
      const cx = (col + 0.5) * cellW;
      const cy = (row + 0.5) * cellH;
      pos.set(node.id, { cx, cy });
    });

    const edgeEls = edges.map(edge => {
      const a = pos.get(edge.from), b = pos.get(edge.to);
      const path = document.createElementNS(ns, 'path');
      const dx = b.cx - a.cx, dy = b.cy - a.cy;
      const d = Math.abs(dx) >= Math.abs(dy)
        ? `M ${a.cx} ${a.cy} C ${a.cx + dx * 0.48} ${a.cy}, ${b.cx - dx * 0.48} ${b.cy}, ${b.cx} ${b.cy}`
        : `M ${a.cx} ${a.cy} C ${a.cx} ${a.cy + dy * 0.48}, ${b.cx} ${b.cy - dy * 0.48}, ${b.cx} ${b.cy}`;
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'var(--accent)');
      path.setAttribute('stroke-width', '3.5');
      path.setAttribute('stroke-opacity', '0.55');
      svg.append(path);
      const pulse = document.createElementNS(ns, 'circle');
      pulse.setAttribute('r', '7');
      pulse.setAttribute('fill', 'var(--accent)');
      svg.append(pulse);
      let labelEl = null;
      if (edge.label) {
        labelEl = document.createElementNS(ns, 'text');
        labelEl.setAttribute('x', String((a.cx + b.cx) / 2));
        labelEl.setAttribute('y', String((a.cy + b.cy) / 2 - 12));
        labelEl.setAttribute('text-anchor', 'middle');
        labelEl.setAttribute('fill', 'currentColor');
        labelEl.setAttribute('font-size', '20');
        labelEl.setAttribute('opacity', '0.82');
        labelEl.textContent = edge.label;
        svg.append(labelEl);
      }
      const length=path.getTotalLength();
      return { path,pulse,labelEl,length };
    });

    const nodeEls = nodes.map(node => {
      const { cx, cy } = pos.get(node.id);
      const g = document.createElementNS(ns, 'g');
      g.setAttribute('class', 'px-flow-node');
      g.setAttribute('data-pixeloop-subject', node.id);
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', String(cx - nodeW / 2));
      rect.setAttribute('y', String(cy - nodeH / 2));
      rect.setAttribute('width', String(nodeW));
      rect.setAttribute('height', String(nodeH));
      rect.setAttribute('rx', '18');
      const title = document.createElementNS(ns, 'text');
      title.setAttribute('x', String(cx));
      title.setAttribute('y', String(node.sub ? cy - 8 : cy + 9));
      const fit = (s, max) => String(Math.min(max, (nodeW - 20) / Array.from(s).reduce((sum, c) => sum + (c.charCodeAt(0) < 128 ? .64 : 1), 0)));
      title.setAttribute('font-size', fit(node.label, 36));
      title.setAttribute('font-weight', '700');
      title.setAttribute('data-pixeloop-read', '1');
      title.textContent = node.label;
      g.append(rect, title);
      if (node.sub) {
        const sub = document.createElementNS(ns, 'text');
        sub.setAttribute('class', 'sub');
        sub.setAttribute('x', String(cx));
        sub.setAttribute('y', String(cy + 30));
        sub.setAttribute('font-size', fit(node.sub, 24));
        sub.textContent = node.sub;
        g.append(sub);
      }
      svg.append(g);
      return { g, cx, cy };
    });

    return frame => {
      const p = frame / Math.max(1, scene.frames - 1);
      if(relay){
        // One handoff at a time. Each target receives the travelling point
        // before it is allowed to send anything on to the next target.
        const beat=Math.min(count-1,Math.max(0,(p-.11)/.78*(count-1)));
        const active=Math.floor(beat+1e-7);
        nodeEls.forEach(({g,cx,cy},i)=>{
          const progress=Math.min(1,Math.max(0,(beat-i+.24)/.24));
          const size=.9+.1*progress+.042*Math.sin(Math.PI*progress);
          g.setAttribute('opacity',String(.27+progress*.73));
          g.setAttribute('transform',`translate(${cx} ${cy}) scale(${size}) translate(${-cx} ${-cy})`);
          g.classList.toggle('active',i===active);
        });
        edgeEls.forEach(({path,pulse,length},i)=>{
          const t=Math.max(0,Math.min(1,(beat-i-.1)/.9)),u=t*t*(3-2*t);
          const q=path.getPointAtLength(length*u);
          path.style.strokeDasharray=String(length);
          path.style.strokeDashoffset=String(length*(1-u));
          pulse.setAttribute('cx',String(q.x));pulse.setAttribute('cy',String(q.y));
          pulse.setAttribute('opacity',String(t>0&&t<1?1:0));
        });
        return;
      }
      nodeEls.forEach(({ g, cx, cy }, idx) => {
        const at = (idx / Math.max(1, nodeEls.length)) * 0.42;
        const u = Math.max(0, Math.min(1, (p - at) / 0.18));
        const easeOut = 1 - Math.pow(1 - u, 3);
        const s = 0.86 + 0.14 * easeOut;
        g.setAttribute('opacity', String(easeOut));
        g.setAttribute('transform', `translate(${cx} ${cy}) scale(${s.toFixed(4)}) translate(${-cx} ${-cy})`);
        const activeIdx = Math.min(nodeEls.length - 1, Math.floor(p * nodeEls.length));
        g.classList.toggle('active', idx === activeIdx);
      });
      edgeEls.forEach(({ path, pulse, labelEl, length:len }, idx) => {
        const at = 0.14 + (idx / Math.max(1, edgeEls.length)) * 0.35;
        const drawU = Math.max(0, Math.min(1, (p - at) / 0.22));
        path.style.strokeDasharray = String(len);
        path.style.strokeDashoffset = String(len * (1 - drawU));
        if (labelEl) labelEl.setAttribute('opacity', String(drawU * 0.85));
        const travel = (p * 1.8 - at) % 1;
        if (drawU >= 0.98 && travel >= 0) {
          const pt = path.getPointAtLength(Math.max(0, Math.min(1, travel)) * len);
          pulse.setAttribute('cx', String(pt.x));
          pulse.setAttribute('cy', String(pt.y));
          pulse.setAttribute('opacity', '1');
        } else {
          pulse.setAttribute('opacity', '0');
        }
      });
    };
  }
  return null;
}
