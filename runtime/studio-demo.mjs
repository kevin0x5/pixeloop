// Match surviving actions before assigning positional edits. A new first
// click must not inherit a later click's linked caption or manual timing.
export function demoSlots(before, after) {
  if (before.layout !== after.layout) return;
  const chart = after.layout === 'chart';
  if (chart && (before.chart?.transitionFrames || after.chart?.transitionFrames)) return;
  const items = scene => chart ? scene.values : scene.screencast?.steps;
  const a = items(before), b = items(after);
  if (!Array.isArray(a) || !Array.isArray(b)) return;
  const old = a.slice(0, chart ? 6 : 8), next = b.slice(0, chart ? 6 : 8);
  const matches = old.map(() => -1), used = new Set();
  function match(same) {
    old.forEach((item, i) => {
      if (matches[i] >= 0) return;
      const j = next.findIndex((candidate, k) => !used.has(k) &&
        (item?.id == null || candidate?.id == null || item.id === candidate.id) &&
        same(item, candidate, i, k));
      if (j >= 0) { matches[i] = j; used.add(j); }
    });
  }
  match((x,y) => x?.id != null && x.id === y?.id);
  if (chart) match((x,y) => x?.label != null && x.label === y?.label);
  else {
    match((x,y) => x?.at != null && x.at === y?.at && x.x === y.x && x.y === y.y);
    match((x,y) => x?.at != null && x.at === y?.at);
  }
  match((x,y,i,j) => i === j);
  return matches;
}

// Keep interaction sounds on the same frames as the cursor and chart.
// A zoom is a movement from the preceding camera state, not a property
// that should play a sound every time the cursor changes target.
export function demoSounds(scene, start, fps) {
  const frames = scene.frames ?? Math.round((scene.duration ?? 3) * fps);
  const active = frames - Math.max(0, (scene.holdFrames ?? 0) - 1);
  const cues = [];
  function add(local, kind, semantic, slot, level, extra = {}) {
    if (!Number.isInteger(local) || local < 0 || local >= active) return;
    const frame = Math.round(start) + local;
    cues.push({ at: frame / fps, frame, kind, semantic, demoAnchor: semantic + '-' + slot, level, ...extra });
  }
  if (scene.layout === 'screencast') {
    const input = scene.screencast?.steps;
    const steps = Array.isArray(input) ? input.slice(0, 8) : [{ at: 1, x: .64, zoom: 1.75, click: true }];
    if (!steps.length) steps.push({ at: frames / fps * .35, click: true });
    const sorted = steps.map((step, slot) => {
      const at = Number(step?.at), zoom = Number(step?.zoom), x = Number(step?.x);
      return {
        at: Number.isFinite(at) ? Math.max(0, at) : 1,
        zoom: Number.isFinite(zoom) ? Math.max(1, Math.min(2.6, zoom)) : 1.6,
        pan: Number.isFinite(x) ? Math.max(-.45, Math.min(.45, x - .5)) : 0,
        click: !!step?.click, slot,
      };
    }).sort((a,b) => a.at - b.at);
    let previous = { at: 0, zoom: 1 }, lastTap = -Infinity, lastMove = -Infinity;
    for (const { at, zoom, pan, click, slot } of sorted) {
      const local = Math.ceil(at * fps - 1e-8);
      if (local >= active) break;
      const span = at - previous.at;
      // The zoom completes in 72% of this interval, reaching peak speed halfway.
      const peak = previous.at + span * .36;
      if (zoom - previous.zoom >= .35 && span >= .48 && peak - lastMove > .9 && peak - lastTap > .19) {
        add(Math.round(peak * fps), 'whoosh', 'focus', slot, .16, { duration: Math.min(.36, span * .52), pan });
        lastMove = peak;
      }
      if (click && local / fps - lastTap >= .09) {
        const rapid = local / fps - lastTap < .38;
        add(local, 'click', 'click', slot, rapid ? .23 : .36, { pan, pitch: 70 + (slot % 3) });
        lastTap = local / fps;
      }
      previous = { at, zoom };
    }
  }
  if (scene.layout === 'chart') {
    if (scene.chart?.transitionFrames) {
      add(scene.chart.transitionFrames, 'tick', 'reading', 0, .29, { pitch: 76 });
    } else if (scene.motion === 'stagger') {
      const rows = Math.min(6, scene.values?.length ?? 0);
      const count = Math.max(rows, scene.lines?.length ?? 0);
      const spacing = scene.entry?.intervalFrames ?? Math.max(1, Math.floor(active / Math.max(4, count * 2)));
      const enter = scene.entry?.enterFrames ?? Math.max(1, Math.floor(active / 5));
      for (let i = 0; i < rows; i++) {
        // Let closely spaced rows read as one gesture with a clear ending.
        if (i < rows - 1 && ((rows - 1 - i) * spacing / fps < .14 ||
            i % Math.ceil(.16 * fps / spacing))) continue;
        add(enter + i * spacing, 'tick', 'reading', i, i === rows - 1 ? .29 : .21,
          { pitch: [69, 71, 74, 76, 78, 81][i] });
      }
    }
  }
  return cues;
}
