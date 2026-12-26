import { Invalid } from './domain.mjs';

export const adjustmentRanges = { x: [-100, 100], y: [-100, 100], scale: [0.25, 4] };
export const editableRoles = ['title', 'lines', 'asset'];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function readAdjustments(input) {
  if (input === undefined) return undefined;
  if (!record(input)) throw new Invalid('adjustments 必须是镜头对象调整配置。');
  const result = {};
  for (const [role, fields] of Object.entries(input)) {
    if (!editableRoles.includes(role) || !record(fields)) throw new Invalid('adjustments 仅支持 title、lines、asset 对象。');
    result[role] = {};
    for (const [key, value] of Object.entries(fields)) {
      if (key === 'color') {
        if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value))
          throw new Invalid(`adjustments.${role}.color 需要 #RRGGBB 六位色值。`);
      } else {
        if (!Object.hasOwn(adjustmentRanges, key)) throw new Invalid(`adjustments.${role} 仅支持 x、y、scale、color。`);
        const [min, max] = adjustmentRanges[key];
        if (!Number.isFinite(value) || value < min || value > max)
          throw new Invalid(`adjustments.${role}.${key} 需要 ${min} 到 ${max} 之间的数字。`);
      }
      result[role][key] = value;
    }
  }
  return result;
}

// The stage alone handles viewport zoom. CSS individual transforms leave FLIP,
// 3D motion and detail transforms intact, including on non-sequential seeks.
export const adjustmentStyles = `
  [data-pixeloop-edit]{
    translate:calc(var(--edit-x,0px) + var(--motion-x,0px)) calc(var(--edit-y,0px) + var(--motion-y,0px));
    scale:calc(var(--edit-scale,1) * var(--motion-scale,1))}
  #stage :is([data-edit-color],[data-edit-color] :is(p,code,span,.px-term-out,.px-term-cmd)){
    color:var(--edit-color)!important;-webkit-text-fill-color:var(--edit-color)!important}
  #stage [data-edit-color] svg text{fill:var(--edit-color)!important}
  #stage [data-edit-color].px-lr-name,#stage.aurora h1[data-edit-color]{background:none}
`;

// Serialized by scenePage, so this function must remain self-contained.
export function installSceneEdits(article, scene, width, height) {
  const targets = {
    title: scene.layout === 'logoreveal' ? '.px-lr-name' : 'h1',
    lines: '.lines,.px-3d-sub,.px-lr-tag,.px-quote,.px-rl-pills,.px-explainer-steps,.op-source-note,.px-perks,.px-cta-btn,.px-window,.lane-band,.px-sc-sub',
    asset: 'figure,.px-3d-art,.px-3d-device-wrap,.px-sc-stage,.px-rl-canvas,.px-lr-mark,.px-parallax-bg,.op-screen,.px-cta-qr,.px-flow-stage,.px-br-board,.chart-rows,.px-3d-svg-wrap:not(:has(.px-3d-svg-wrap))',
  };
  for (const [role, selector] of Object.entries(targets)) {
    const edit = scene.adjustments?.[role];
    for (const node of article.querySelectorAll(selector)) {
      node.setAttribute('data-pixeloop-edit', role);
      if (!edit) continue;
      node.style.setProperty('--edit-x', `${width * (edit.x ?? 0) / 100}px`);
      node.style.setProperty('--edit-y', `${height * (edit.y ?? 0) / 100}px`);
      node.style.setProperty('--edit-scale', String(edit.scale ?? 1));
      if (!edit.color) continue;
      if (role !== 'asset') {
        node.setAttribute('data-edit-color', '');
        node.style.setProperty('--edit-color', edit.color);
        continue;
      }
      // Mix 24% of the selected ink into a visual while preserving alpha and
      // luminance detail. The local SVG filter also works for images and video.
      const id = `px-tint-${scene.id}`;
      if (!document.getElementById(id)) {
        const defs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        defs.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
        const [r, g, b] = edit.color.slice(1).match(/../g).map(v => parseInt(v, 16) * 0.24 / 255);
        defs.innerHTML = `<defs><filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix values=".76 0 0 0 ${r} 0 .76 0 0 ${g} 0 0 .76 0 ${b} 0 0 0 1 0"/></filter></defs>`;
        article.append(defs);
      }
      const media = node.matches('figure') ? node.firstElementChild : node;
      if (media) media.style.filter = `url(#${id})`;
    }
  }
}
