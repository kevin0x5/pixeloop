import { Invalid } from './domain.mjs';
import { contrastRatio, TEXT_CONTRAST_MIN } from './design-tokens.mjs';

export function brandPalette(input){
  if(input==null)return null;
  const palette={};
  for(const role of ['surface','text','accent']){
    const color=input[role];
    if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw new Invalid('品牌色需要六位十六进制颜色。');
    palette[role]=color.toLowerCase();
  }
  if(contrastRatio(palette.surface,palette.text)<TEXT_CONTRAST_MIN)
    throw new Invalid(`品牌文字与底色的对比度需要达到 ${TEXT_CONTRAST_MIN}，请调整其中一种颜色。`);
  return palette;
}

// Named roles are also available to authored HTML, SVG and Canvas scenes.
export function brandStyle(palette){
  if(!palette)return '';
  return '<style>:root{--pl-surface:'+palette.surface+';--pl-text:'+palette.text+';--pl-accent:'+palette.accent+'}'+
    '[data-pixeloop-brand="surface"]{background:var(--pl-surface)!important;color:var(--pl-text)!important}'+
    '[data-pixeloop-brand="text"]{color:var(--pl-text)!important}'+
    '[data-pixeloop-brand="accent"]{color:var(--pl-accent)!important}</style>';
}
