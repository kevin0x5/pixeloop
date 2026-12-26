// Serialized into the isolated evidence world. A repair only lives on the
// disposable capture page; no source document or subsequent frame is edited.
export async function composeStillLayout(repair) {
  const width = innerWidth, height = innerHeight;
  const side = width / height >= 1.28;
  const mx = Math.ceil(width*.045), my = Math.ceil(height*.045);
  const safe = { left: mx, top: my, right: width-mx, bottom: height-my };
  const gap = Math.ceil(Math.min(width, height)*.022);
  const nodes = [], repairs = [], fonts = [], warnings = [];
  const limit = 120;
  const visible = el => {
    let opacity = 1;
    for (let p=el; p; p=p.parentElement) {
      const cs = getComputedStyle(p);
      opacity *= Number(cs.opacity);
      if (opacity < .08 || cs.display==='none' || cs.visibility!=='visible' || cs.contentVisibility==='hidden') return false;
    }
    return true;
  };
  const bounds = node => (node.range ?? node.el).getBoundingClientRect();
  const box = r => [r.left, r.top, r.width, r.height].map(Math.round);
  const add = node => {
    if (nodes.length >= limit) return;
    const r = bounds(node);
    if (r.width<2 || r.height<2 || !visible(node.el)) return;
    nodes.push({ ...node, id: nodes.length, fontSize: parseFloat(getComputedStyle(node.el).fontSize) });
  };
  await document.fonts.ready;
  const heroSelector = '[data-pixeloop-hero],[data-hero],[data-pixeloop-subject],.hero';
  for (const el of document.querySelectorAll(`${heroSelector},figure,img,video,canvas,svg`)) {
    if (nodes.length===limit) break;
    if (el.closest('[data-pixeloop-background],defs') || nodes.some(n=>n.el.contains(el))) continue;
    const r = el.getBoundingClientRect();
    if (!el.matches(heroSelector)) {
      if (r.width>=width*.96 && r.height>=height*.96) {
        if (el.matches('canvas')) warnings.push('全幅 Canvas 内部的文本和主体不能按 DOM 复检。');
        continue;
      }
      if (r.width*r.height < width*height*.035) continue;
    }
    add({ el, kind: 'hero', label: (el.id || el.dataset.pixeloopSubject || el.localName).slice(0,48) });
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (nodes.length<limit && walker.nextNode()) {
    const text = walker.currentNode.textContent.trim(), el = walker.currentNode.parentElement;
    if (!text || !el || el.closest('script,style,template,noscript,select,datalist,textarea,defs,desc,title')) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    add({ el, range, label: text.slice(0,48), kind:'text', cjk:/[\p{Script=Han}\u3000-\u303f]/u.test(text) });
  }
  if (nodes.length===limit) warnings.push('元素超过复检上限，仅检查前 120 个可见对象。');
  if (!nodes.length && !warnings.length) warnings.push('画面没有可测量的文字或主视觉，需人工复核。');

  function inspect() {
    const issues = [];
    const items = nodes.map(node => {
      const r = bounds(node);
      let clip = { ...safe };
      for (let p=node.range ? node.el : node.el.parentElement; p && p!==document.body; p=p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.overflowX==='visible' && cs.overflowY==='visible') continue;
        const b = p.getBoundingClientRect();
        if (cs.overflowX!=='visible') { clip.left=Math.max(clip.left,b.left); clip.right=Math.min(clip.right,b.right); }
        if (cs.overflowY!=='visible') { clip.top=Math.max(clip.top,b.top); clip.bottom=Math.min(clip.bottom,b.bottom); }
      }
      const outside = Math.max(0, clip.left-r.left, clip.top-r.top, r.right-clip.right, r.bottom-clip.bottom);
      const issue = { target: node.label, id: node.id, box: box(r) };
      if (r.width<1 || r.height<1) issues.push({ ...issue, kind:'missing', severity: 10000 });
      else if (outside > 2) {
        const overflow = r.left<0 || r.top<0 || r.right>width || r.bottom>height;
        issues.push({ ...issue, kind: node.kind==='hero' ? 'hero-safe-zone' : overflow ? 'overflow' : 'margin-or-clip',
          severity: (overflow ? 2000 : 1000)+Math.round(outside) });
      }
      const rects = node.range ? [...node.range.getClientRects()].slice(0,32) : [r];
      return { ...node, r, clip, rects };
    });
    for (let i=0; i<items.length; i++) {
      const a = items[i];
      for (let j=i+1; j<items.length; j++) {
        const b = items[j];
        if (a.el===b.el || (a.kind==='hero' && a.el.contains(b.el)) || (b.kind==='hero' && b.el.contains(a.el))) continue;
        if (a.r.right<=b.r.left || a.r.bottom<=b.r.top || b.r.right<=a.r.left || b.r.bottom<=a.r.top) continue;
        let worst = 0;
        for (const ar of a.rects) for (const br of b.rects) {
          const dx = Math.min(ar.right,br.right)-Math.max(ar.left,br.left);
          const dy = Math.min(ar.bottom,br.bottom)-Math.max(ar.top,br.top);
          if (dx>2 && dy>2) worst = Math.max(worst, dx*dy/Math.max(1,Math.min(ar.width*ar.height,br.width*br.height)));
        }
        if (worst>.08) issues.push({ kind: a.kind==='hero' || b.kind==='hero' ? 'hero-collision' : 'collision',
          id:b.id, target:b.label, box:box(b.r), other:a.label, otherId:a.id, otherBox:box(a.r), severity:1000+Math.round(500*worst) });
        if (issues.length>=128) break;
      }
      if (issues.length>=128) break;
    }
    return { items, issues, penalty: issues.reduce((sum,i)=>sum+i.severity,0) };
  }

  const before = inspect();
  const set = (el, key, value) => el.style.setProperty(key,value,'important');
  const families = new Map();
  function hasFamily(name) {
    if (!families.has(name)) {
      const loaded = [...document.fonts].some(face => face.family.replace(/["']/g,'')===name && face.status==='loaded');
      // Unlike fonts.check(), local() can distinguish a nonexistent face from
      // a successful generic fallback. Probe only the supplied font stack.
      families.set(name, loaded || new FontFace('still-probe', `local(${JSON.stringify(name)})`).load().then(()=>true,()=>false));
    }
    return families.get(name);
  }
  let current = before;
  const originals = new Map(nodes.map(({ el })=>[el,el.getAttribute('style')]));
  const styled = new Set();
  for (const { el, kind, cjk, label, id } of nodes) {
    if (kind!=='text' || styled.has(el) || el.closest('svg[data-poster],[data-still-lock],pre,code') || !repair) continue;
    styled.add(el);
    const cs = getComputedStyle(el);
    const primary = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g,'');
    const generic = /^(?:system-ui|sans-serif|serif|monospace|cursive|fantasy|ui-.+)$/i.test(primary);
    if (!generic && !await hasFamily(primary)) {
      const fallback = cjk ? '"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif' : 'system-ui,sans-serif';
      const stack = `${cs.fontFamily.replace(/,\s*(?:system-ui|sans-serif|serif|monospace)$/i,'')},${fallback}`;
      set(el,'font-family',stack);
      fonts.push({ id, target:label, missing:primary, fallback:stack });
    }
    if (cjk && el instanceof HTMLElement) {
      set(el,'line-break','strict');
      set(el,'word-break','normal');
      set(el,'overflow-wrap','anywhere');
      set(el,'white-space',cs.whiteSpace.startsWith('pre')?'pre-line':'normal');
      set(el,'text-wrap',el.matches('h1,h2,h3,[data-title]')?'balance':'pretty');
    }
  }
  if (repair) {
    document.body.getBoundingClientRect();
    await document.fonts.ready;
    current = inspect();
  }
  const baseline = current.issues;
  const translations = new Map();
  let attempts = 0;
  // Try one bounded, reversible local change at a time. No truncation,
  // deletion or hiding; a worse placement never replaces a better one.
  function attempt(item, action, change) {
    const { el, id, label } = item;
    const old = el.getAttribute('style'), prev = translations.get(el);
    const from = box(bounds(item));
    set(el,'transition','none');
    change();
    const next = inspect();
    if (next.penalty < current.penalty && next.issues.length<=current.issues.length &&
        !next.issues.some(i=>i.kind==='missing')) {
      repairs.push({ id, target:label, action, pass:attempts, from, to:box(bounds(item)) });
      current = next;
      return true;
    }
    if (old===null) el.removeAttribute('style'); else el.setAttribute('style',old);
    translations.set(el,prev);
    return false;
  }
  function move(item, dx, dy) {
    const { el } = item;
    const [x,y] = translations.get(el) ?? [0,0];
    translations.set(el,[x+dx,y+dy]);
    set(el,'translate',`${x+dx}px ${y+dy}px`);
  }
  const clamp = (v, min, max) => Math.max(min,Math.min(v,max));
  while (repair && current.issues.length && attempts<3 && nodes.length<limit) {
    attempts++;
    const previous = current.penalty;
    const ids = new Set(current.issues.slice(0,12).flatMap(i=>[i.id,i.otherId]).filter(id=>id!==undefined));
    for (const id of ids) {
      const item = current.items[id], { el, r, kind, clip } = item;
      if (!(el instanceof HTMLElement) || el===document.body || el.closest('[data-still-lock],pre,code')) continue;
      const problems = current.issues.filter(i=>i.id===id || i.otherId===id);
      if (!problems.length) continue;
      const collision = problems.find(i=>i.otherId!==undefined);
      const other = collision && current.items[collision.id===id ? collision.otherId : collision.id];
      if (kind==='hero') {
        const fit = Math.min(1,(clip.right-clip.left)/r.width,(clip.bottom-clip.top)/r.height,
          other ? (side ? width*.42/r.width : height*.43/r.height) : 1);
        if (fit<.35) continue;
        attempt(item, side?'hero-right':'hero-bottom', () => {
          if (fit<1) set(el,'scale',String(fit));
          const b = bounds(item);
          const recompose = other || (el.matches(heroSelector) && nodes.some(n=>n.range));
          const x = recompose ? side ? clip.right-b.width : (width-b.width)/2 : b.left;
          const y = recompose ? side ? (height-b.height)/2 : clip.bottom-b.height : b.top;
          move(item,clamp(x,clip.left,clip.right-b.width)-b.left,clamp(y,clip.top,clip.bottom-b.height)-b.top);
        });
        continue;
      }
      const available = other?.kind==='hero' && side ? other.r.left-gap-clip.left : clip.right-clip.left;
      if (available>80 && r.width>available && attempt(item,'wrap',()=>{
        set(el,'max-width',`${Math.floor(available)}px`);
        set(el,'white-space','normal');
        set(el,'overflow-wrap','anywhere');
      })) continue;
      const choices = other ? [
        [r.left, other.r.bottom+gap], [r.left,other.r.top-gap-r.height],
        [other.r.left-gap-r.width,r.top], [other.r.right+gap,r.top],
      ] : [[r.left,r.top]];
      const placed = choices.some(([x,y]) => attempt(item,'move',()=>move(item,
        clamp(x,clip.left,clip.right-r.width)-r.left,clamp(y,clip.top,clip.bottom-r.height)-r.top)));
      if (!placed) {
        const size = parseFloat(getComputedStyle(el).fontSize);
        const smaller = Math.max(16, item.fontSize*.72, size*.88);
        if (smaller<size) attempt(item,'reduce-type',()=>set(el,'font-size',`${smaller}px`));
      }
    }
    if (current.penalty>=previous) break;
  }
  await document.fonts.ready;
  let after = inspect();
  const rolledBack = repair && (after.penalty>before.penalty || after.issues.length>before.issues.length);
  if (rolledBack) {
    for (const [el,old] of originals) {
      if (old===null) el.removeAttribute('style'); else el.setAttribute('style',old);
    }
    repairs.length = 0;
    fonts.length = 0;
    warnings.push('重排未改善整体版式，已还原原始布局。');
    await document.fonts.ready;
    after = inspect();
  }
  const poster = document.querySelector('svg[data-poster]');
  const hero = poster?.querySelector('[data-pixeloop-hero]');
  // Use actual post-resize glyph bounds for poster QA, not predicted widths
  // from the SVG generator. Keep arbitrary custom compositions out of the log.
  const posterGeometry = poster && hero && {
    viewBox:poster.getAttribute('viewBox'),
    heroTransform:hero.getAttribute('transform'),
    lines:after.items.filter(n=>n.range && poster.contains(n.el)).map(n=>({
      role:n.el.dataset.role, text:n.range.toString().slice(0,240), size:n.fontSize, box:box(n.r),
      x:Number(n.el.getAttribute('x')), y:Number(n.el.getAttribute('y')),
    })),
  };
  return {
    width, height, safe, layout:poster?.dataset.layout ?? (side?'split':'stack'),
    ...(posterGeometry && { poster:posterGeometry }),
    scope:'DOM/SVG geometry', textCount:nodes.filter(n=>n.range).length,
    heroBoxes:after.items.filter(n=>n.kind==='hero').map(n=>box(n.r)),
    typography:{ cjkCount:nodes.filter(n=>n.cjk).length, lineBreak:poster?'grapheme-balance':repair&&!rolledBack?'strict':'authored', fontFallbacks:fonts },
    before:before.issues, afterReflow:baseline, attempts, repairs, rolledBack, after:after.issues, warnings,
    passed:!after.issues.length && !warnings.length,
  };
}
