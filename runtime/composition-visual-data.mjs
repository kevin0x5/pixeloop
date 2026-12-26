// This factory is also serialized into the browser kit. Keep its helpers self-contained.
export function createVisualData() {
  const barRaceSampler = periods => {
    const snapshots = periods.map(({ label, values }) => ({
      label,
      ordered: values.map(({ name, value }, i) => ({ name, value, i }))
        .sort((a, b) => b.value - a.value || a.i - b.i),
    }));
    const segments = snapshots.slice(1).map((next, index) => {
      const prev = snapshots[index];
      const a = new Map(prev.ordered.map(({ name, value }, rank) => [name, { value, rank }]));
      const b = new Map(next.ordered.map(({ name, value }, rank) => [name, { value, rank }]));
      const from = [...a.keys(), ...[...b.keys()].filter(name => !a.has(name))];
      const to = [...b.keys(), ...[...a.keys()].filter(name => !b.has(name))];
      const items = from.map((name, i) => ({
        name, startValue: a.get(name)?.value ?? 0, endValue: b.get(name)?.value ?? 0,
        startRank: i, endRank: to.indexOf(name), enters: !a.has(name), exits: !b.has(name),
      }));
      const swaps = [];
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          if (items[i].endRank < items[j].endRank) continue;
          const d0 = Math.abs(items[i].startValue - items[j].startValue);
          const d1 = Math.abs(items[j].endValue - items[i].endValue);
          const magnitude = Math.max(d0, d1);
          // Keep the entire crossover inside the segment, including ties at its ends.
          const t = magnitude ? (d0 / magnitude) / (d0 / magnitude + d1 / magnitude) : 0.5;
          swaps.push({ i, j, at: Math.max(0.12, Math.min(0.88, t)) });
        }
      }
      return { items, swaps };
    });
    const slots = Math.max(...segments.map(s => s.items.length));
    const maxValue = Math.max(...snapshots.flatMap(s => s.ordered.map(row => row.value))) || 1;
    return {
      slots, maxValue,
      sample(position) {
        const pos = Math.max(0, Math.min(snapshots.length - 1, Number.isFinite(position) ? position : 0));
        const nearest = Math.round(pos);
        if (Math.abs(pos - nearest) < 1e-10) {
          const { label, ordered } = snapshots[nearest];
          return {
            label, periodEnd: true,
            rows: ordered.map(({ name, value }, rank) => ({ name, value, rank, position: rank, opacity: 1 })),
          };
        }
        const index = Math.floor(pos), t = pos - index;
        const f = t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3;
        const { items, swaps } = segments[index];
        const rows = items.map(({ name, startValue, endValue, startRank, endRank, enters, exits }) => ({
          name,
          value: f < 0.5 ? startValue + (endValue - startValue) * f : endValue + (startValue - endValue) * (1 - f),
          position: startRank, opacity: enters ? f : exits ? 1 - f : 1,
          tie: f < 0.5 ? startRank : endRank,
        }));
        for (const { i, j, at } of swaps) {
          const t = Math.max(0, Math.min(1, (f - at + 0.12) / 0.24));
          const move = t * t * (3 - 2 * t);
          rows[i].position += move;
          rows[j].position -= move;
        }
        rows.sort((a, b) => b.value - a.value || a.tie - b.tie).forEach((row, rank) => { row.rank = rank; });
        return { label: snapshots[index + (t >= 0.5 ? 1 : 0)].label, periodEnd: false, rows };
      },
    };
  };

  const parseQuadratic = (formula = 'f(x) = \\frac{7}{20}x^2 - \\frac{3}{20}x + \\frac{1}{2}') => {
    const invalid = () => new Error('calculus 的 formula 仅支持单变量数值二次式（含一次式与常数），例如 f(x) = 0.35x² - 0.15x + 0.5；其它公式请使用 formula 模式。');
    if (typeof formula !== 'string' || !formula.trim() || formula.length > 140) throw invalid();
    formula = formula.trim();
    // Older compiled scenes stored this symbolic placeholder even when no formula was authored.
    // Give that exact legacy example a numeric linear coefficient and show the substituted equation.
    if (formula.replace(/\s+/g, '') === 'f(x)=\\frac{1}{2}x^2+\\alphax') formula = 'f(x) = \\frac{1}{2}x^2 - 0.15x';
    formula = formula.replace(/\\dfrac\b/g, '\\frac');
    const decimal = String.raw`(?:\d+(?:\.\d*)?|\.\d+)`;
    const fractions = new RegExp(String.raw`\\frac\s*\{\s*([+-]?${decimal})\s*\}\s*\{\s*(${decimal})\s*\}`, 'g');
    const display = formula.replace(/[−–]/g, '-').replace(fractions, '$1/$2')
      .replace(/\\(?:cdot|times)\b/g, '×').replace(/\^\s*\{2\}|\^\s*2/g, '²');
    const compact = display.replace(/\s+/g, '').replace(/²/g, '^2');
    const pieces = compact.split('=');
    let name = 'f', variable = 'x';
    if (pieces.length === 2) {
      if (pieces[0] === 'y') name = 'y';
      else {
        const fn = /^([A-Za-z][A-Za-z0-9_]{0,15})\(([A-Za-z])\)$/.exec(pieces[0]);
        if (!fn) throw invalid();
        [, name, variable] = fn;
      }
    } else if (pieces.length !== 1) throw invalid();
    const expression = pieces.at(-1), coeffs = [0, 0, 0];
    if (!expression) throw invalid();
    const term = new RegExp(`([+-]?)(${decimal})?(?:/(${decimal}))?([*×·]?)(${variable}(?:\\^2)?)?`, 'y');
    for (let offset = 0; offset < expression.length;) {
      term.lastIndex = offset;
      const match = term.exec(expression);
      if (!match) throw invalid();
      const [text, sign, numerator, denominator, multiplier, symbol] = match;
      if ((!numerator && !symbol) || (offset && !sign) || (denominator && !numerator) ||
          (multiplier && (!numerator || !symbol))) throw invalid();
      const value = Number(numerator ?? 1) / Number(denominator ?? 1);
      const power = symbol ? (symbol.length > 1 ? 2 : 1) : 0;
      coeffs[power] += sign === '-' ? -value : value;
      // Leave headroom for graph bounds, grid ticks, and tangent calculations.
      if (!Number.isFinite(value) || Math.abs(coeffs[power]) > Number.MAX_VALUE / 100) throw invalid();
      offset += text.length;
    }
    const [c, b, a] = coeffs;
    const fractionCoefficient = new RegExp(String.raw`(${decimal}/${decimal})(?=\s*${variable})`, 'g');
    return { a, b, c, name, variable, formula, display: display.replace(fractionCoefficient, '($1)').replace(/-/g, '−') };
  };

  const normalizeAttention = (weights, n) => {
    if (!Array.isArray(weights) || weights.length !== n) throw new Error(`explainer.weights 需要是与 ${n} 个 tokens 对应的 ${n}×${n} 数组。`);
    return Array.from(weights, (row, r) => {
      if (!Array.isArray(row) || row.length !== n || Array.from(row).some(w => !Number.isFinite(w) || w < 0)) {
        throw new Error(`explainer.weights 第 ${r + 1} 行需要 ${n} 个非负有限数值。`);
      }
      const max = Math.max(...row);
      if (max === 0) throw new Error(`explainer.weights 第 ${r + 1} 行不能全为 0。`);
      const scaled = row.map(w => w / max);
      const sum = scaled.reduce((total, x) => total + x, 0);
      return scaled.map(x => x / sum);
    });
  };

  const ctaUrl = value => {
    if (value === undefined || value === '') return '';
    const invalid = () => new Error('adcta.url 需要完整的 HTTP(S) 链接（例如 https://example.org）；如果不需要二维码，请省略 url。');
    if (typeof value !== 'string') throw invalid();
    const url = value.trim();
    if (!url) return '';
    if (url.length > 180) throw new Error('adcta.url 最长 180 个字符，以便二维码在画面中可扫描；请缩短链接或移除不必要的查询参数。');
    if (!/^https?:\/\/[^/]/i.test(url) || /[\s\\\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(url)) throw invalid();
    try {
      const target = new URL(url);
      if (target.username || target.password) throw invalid();
    } catch { throw invalid(); }
    return url;
  };

  return Object.freeze({ barRaceSampler, parseQuadratic, normalizeAttention, ctaUrl });
}
