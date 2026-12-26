import { Invalid } from './domain.mjs';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Concise declarative Text-to-Diagram parser (D2-style arrow syntax):
// Example:
//   Brief -> Agent: plan & lint
//   Agent -> Chromium Pool: 4-worker render
//   Chromium Pool -> MP4 | 4K PNG | Vector SVG
export function parseDiagramDsl(source) {
  if (typeof source !== 'string' || !source.trim()) throw new Invalid('请提供非空的架构图描述文本。');
  const nodeMap = new Map();
  const edges = [];

  const ensureNode = raw => {
    const clean = raw.trim();
    const m = /^([^[\n]+?)(?:\s*\[([^\]]+)\])?$/.exec(clean);
    const label = (m?.[1] ?? clean).trim().slice(0, 36);
    const sub = m?.[2]?.trim().slice(0, 48);
    if (!label) return null;
    const id = label.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/gu, '-').replace(/^-|-$/g, '') || `n-${nodeMap.size + 1}`;
    if (!nodeMap.has(id)) nodeMap.set(id, { id, label, ...(sub && { sub }) });
    else if (sub && !nodeMap.get(id).sub) nodeMap.get(id).sub = sub;
    return id;
  };

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const arrowParts = line.split(/\s*->\s*/);
    if (arrowParts.length === 1) {
      ensureNode(arrowParts[0]);
      continue;
    }
    for (let i = 0; i < arrowParts.length - 1; i++) {
      let rightSide = arrowParts[i + 1];
      let edgeLabel = '';
      if (i === arrowParts.length - 2 && rightSide.includes(':')) {
        const colon = rightSide.lastIndexOf(':');
        edgeLabel = rightSide.slice(colon + 1).trim().slice(0, 28);
        rightSide = rightSide.slice(0, colon).trim();
      }
      const fromList = arrowParts[i].split(/\s*\|\s*/).map(ensureNode).filter(Boolean);
      const toList = rightSide.split(/\s*\|\s*/).map(ensureNode).filter(Boolean);
      for (const from of fromList) {
        for (const to of toList) {
          if (from !== to) edges.push({ from, to, ...(edgeLabel && { label: edgeLabel }) });
        }
      }
    }
  }

  const nodes = [...nodeMap.values()];
  if (nodes.length < 2) throw new Invalid('架构图至少需要 2 个节点（例如 A -> B）。');
  return { nodes: nodes.slice(0, 16), edges: edges.slice(0, 32) };
}

// Renders a clean, editable, publication-grade standalone SVG diagram directly from parsed nodes & edges.
export function renderDiagramSvg(graph, {
  title = '',
  surface = '#040915',
  text = '#f8fafc',
  accent = '#38bdf8',
  width = 1280,
  height = 680,
} = {}) {
  const { nodes, edges } = typeof graph === 'string' ? parseDiagramDsl(graph) : graph;
  // Topological level assignment via BFS
  const inDeg = new Map(nodes.map(n => [n.id, 0]));
  const adj = new Map(nodes.map(n => [n.id, []]));
  for (const e of edges) {
    if (adj.has(e.from) && inDeg.has(e.to)) {
      adj.get(e.from).push(e.to);
      inDeg.set(e.to, inDeg.get(e.to) + 1);
    }
  }
  const level = new Map();
  const q = nodes.filter(n => inDeg.get(n.id) === 0).map(n => n.id);
  if (!q.length) q.push(nodes[0].id);
  for (const id of q) level.set(id, 0);
  while (q.length) {
    const u = q.shift();
    for (const v of adj.get(u) ?? []) {
      const nextLv = (level.get(u) ?? 0) + 1;
      if ((level.get(v) ?? -1) < nextLv && nextLv < nodes.length) {
        level.set(v, nextLv);
        q.push(v);
      }
    }
  }
  for (const n of nodes) if (!level.has(n.id)) level.set(n.id, 0);

  const cols = new Map();
  for (const n of nodes) {
    const lv = level.get(n.id);
    if (!cols.has(lv)) cols.set(lv, []);
    cols.get(lv).push(n);
  }
  const colKeys = [...cols.keys()].sort((a, b) => a - b);
  const padX = 86, padY = title ? 124 : 74;
  const usableW = width - padX * 2, usableH = height - padY - 64;
  const colGap = colKeys.length > 1 ? usableW / colKeys.length : usableW;
  const boxW = Math.min(230, Math.max(150, colGap * 0.72));
  const boxH = 88;
  const pos = new Map();

  colKeys.forEach((lv, ci) => {
    const group = cols.get(lv);
    const cx = padX + colGap * (ci + 0.5);
    const rowGap = usableH / Math.max(1, group.length);
    group.forEach((node, ri) => {
      pos.set(node.id, { x: cx, y: padY + rowGap * (ri + 0.5), node });
    });
  });

  const edgeSvg = edges.map(e => {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b) return '';
    const x1 = a.x + boxW / 2, y1 = a.y, x2 = b.x - boxW / 2 - 6, y2 = b.y;
    const midX = (x1 + x2) / 2;
    const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${midX.toFixed(1)} ${y1.toFixed(1)}, ${midX.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    const lbl = e.label
      ? `<rect x="${(midX - e.label.length * 4.5 - 10).toFixed(1)}" y="${((y1 + y2) / 2 - 14).toFixed(1)}" width="${(e.label.length * 9 + 20).toFixed(1)}" height="24" rx="12" fill="${surface}" stroke="${accent}" stroke-opacity="0.45"/><text x="${midX.toFixed(1)}" y="${((y1 + y2) / 2 + 2).toFixed(1)}" text-anchor="middle" fill="#bae6fd" font-size="13" font-weight="600" font-family="-apple-system,PingFang SC,sans-serif">${esc(e.label)}</text>`
      : '';
    return `<path d="${d}" fill="none" stroke="${accent}" stroke-width="2.4" stroke-opacity="0.72" marker-end="url(#px-arrow)"/>${lbl}`;
  }).join('');

  const nodeSvg = [...pos.values()].map(({ x, y, node }) => `
    <g>
      <rect x="${(x - boxW / 2).toFixed(1)}" y="${(y - boxH / 2).toFixed(1)}" width="${boxW.toFixed(1)}" height="${boxH}" rx="14" fill="rgba(11,22,44,0.92)" stroke="${accent}" stroke-opacity="0.58" stroke-width="1.8"/>
      <text x="${x.toFixed(1)}" y="${(y + (node.sub ? -4 : 6)).toFixed(1)}" text-anchor="middle" fill="${text}" font-size="20" font-weight="750" font-family="-apple-system,PingFang SC,sans-serif">${esc(node.label)}</text>
      ${node.sub ? `<text x="${x.toFixed(1)}" y="${(y + 20).toFixed(1)}" text-anchor="middle" fill="#94a3b8" font-size="14" font-family="-apple-system,PingFang SC,sans-serif">${esc(node.sub)}</text>` : ''}
    </g>`).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <radialGradient id="px-bg-g" cx="72%" cy="24%" r="76%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${surface}" stop-opacity="1"/>
    </radialGradient>
    <marker id="px-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="${accent}"/>
    </marker>
  </defs>
  <rect width="${width}" height="${height}" fill="${surface}"/>
  <rect width="${width}" height="${height}" fill="url(#px-bg-g)"/>
  ${title ? `<text x="${padX}" y="66" fill="${text}" font-size="34" font-weight="850" font-family="-apple-system,PingFang SC,sans-serif">${esc(title)}</text>` : ''}
  ${edgeSvg}
  ${nodeSvg}
</svg>`;
}
