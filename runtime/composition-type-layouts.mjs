// Native text remains selectable and editable. The three treatments share the normal
// title, lines, image, reference and brand palette inputs used elsewhere in the timeline.
export const typeLayoutStyles=`
  #stage .poster,#stage .readout,#stage .wordmark{--paper:var(--film-surface,#f4f1e8);--ink:var(--film-text,#22292c);
    background:var(--paper);color:var(--ink);overflow:hidden;font-variant-numeric:tabular-nums}
  #stage :is(.poster,.readout,.wordmark) :is(h1,.lines){color:var(--ink);z-index:1;position:relative;overflow-wrap:anywhere}
  #stage :is(.poster,.readout,.wordmark) h1{font-size:calc(var(--headline)*var(--type-scale,1));max-width:100%;line-height:1.12}
  #stage :is(.poster,.readout,.wordmark) .lines{font-size:var(--body);margin-top:4%;line-height:1.35}
  #stage :is(.poster,.readout,.wordmark) .lines p{padding:0;border:0;background:none}
  #stage .poster{justify-content:flex-end;padding:9% 14% 11% 9%}
  #stage .poster::before{content:"";mask:none;inset:0 0 0 auto;width:11%;opacity:1;background:var(--accent);
    transform-origin:right;transform:scaleX(var(--type-in,1))}
  #stage .poster::after{content:"";position:absolute;top:10%;left:9%;width:17%;height:13%;
    background:repeating-linear-gradient(-50deg,var(--ink) 0 3px,transparent 3px 10px);opacity:.64}
  #stage .poster.has-image figure{inset:9% 16% auto auto;width:35%;height:43%;filter:none;outline:0}
  #stage .poster.has-image h1{max-width:79%}
  #stage .readout{justify-content:center;padding:9%;background:var(--film-surface,#142534);--ink:var(--film-text,#eff7f1)}
  #stage .readout::before{content:"";mask:none;inset:14% 9% auto;height:3px;opacity:1;background:var(--accent);
    transform-origin:left;transform:scaleX(var(--type-in,1))}
  #stage .readout::after{content:"";position:absolute;left:9%;right:9%;bottom:14%;height:3%;
    background:repeating-linear-gradient(90deg,currentColor 0 1px,transparent 1px 2%);opacity:.45}
  #stage .readout h1{font-family:"SF Mono",Menlo,monospace;letter-spacing:-.067em;font-weight:720}
  #stage .readout .lines{margin-top:2%;padding-left:.65em;border-left:3px solid var(--accent)}
  #stage .wordmark{align-items:center;text-align:center;padding:12% 9%}
  #stage .wordmark::before{content:"";mask:none;background:none;opacity:1;inset:7%;border:1px solid color-mix(in srgb,var(--ink) 30%,transparent)}
  #stage .wordmark::after{content:"";position:absolute;left:calc(50% - 4%);bottom:19%;width:8%;height:4px;background:var(--accent);
    transform-origin:center;transform:scaleX(var(--type-in,1))}
  #stage .wordmark h1{font-family:"Songti SC","STSong",Georgia,serif;letter-spacing:.045em;font-weight:650;
    clip-path:inset(0 calc((1 - var(--type-in,1))*100%) 0 0)}
  #stage .wordmark .lines{max-width:83%}
  #stage .wordmark.has-image figure{inset:13% auto auto 32%;width:36%;height:36%;outline:0;filter:none}
  #stage .wordmark.has-image h1{margin-top:25%;font-size:calc(var(--headline)*.7)}
  #stage.mobile .poster{padding:12% 17% 18% 9%}
  #stage.mobile .poster.has-image figure{inset:14% 18% auto auto;width:46%;height:33%}
  #stage.mobile .readout h1{letter-spacing:-.045em}
`;

export function prepareTypeLayout(article,scene){
  const layouts={poster:1.24,readout:1.60,wordmark:1.32};
  if(!Object.hasOwn(layouts,scene.layout))return;
  const characters=Array.from(scene.title).length;
  const scale=Math.max(.42,Math.min(layouts[scene.layout],Math.sqrt(26/Math.max(1,characters))));
  article.style.setProperty('--type-scale',scale);
  if(scene.motion==='hold'||scene.cadence)return;
  return frame=>{
    const t=Math.min(1,(frame+1)/Math.max(2,scene.frames*.19));
    article.style.setProperty('--type-in',String(1-(1-t)*(1-t)));
  };
}
