// A question, one measurement and (optionally) its supplied answer share
// one scale. Resolve the reference afresh on every read. A split, reordered
// or independently illustrated shot goes back to its ordinary layout.
export function connectStudy(scenes){
  const [open,measure,answer]=scenes;
  const kind=measure?.chart?.study;
  if(!kind||scenes.length!==(kind==='answer'?3:2)||measure.layout!=='chart'||
      measure.chart.domain||measure.chart.transitionFrames||measure.lines.length||
      measure.motion!=='stagger'||!measure.entry?.intervalFrames||!measure.entry.enterFrames||
      open.title!==measure.title||open.motion!=='hold'||open.values.length||
      answer&&(answer.layout!=='title'||answer.lines.length||answer.values.length||answer.motion!=='hold'))return;
  const rows=measure.values;
  if(rows.length<2||rows.length>4||!rows.some(r=>r.value>0)||
      rows.some(r=>r.value<0||r.label.length>12)||measure.chart.unit.length>12)return;
  if(rows.length===2?(open.layout!=='compare'||open.lines.length!==2||rows.some((r,i)=>r.label!==open.lines[i]))
      :(open.layout!=='title'||open.lines.length))return;
  if(scenes.some(s=>s.asset||s.refs.length||s.objects.length||s.relief||s.rhythm||s.operation||
      s.blockId||s.link.type!=='cut'||s.adjustments?.lines))return;
  for(const [i,s] of scenes.entries()){
    // Derived data is part of the frame reuse key for every dependent shot.
    s.study={phase:['question','measure','answer'][i],rows,unit:measure.chart.unit};
  }
}

export const studyStyles=`
#stage .pl-study{padding:0;display:block;isolation:isolate}
#stage.studio .pl-study:not(.has-image){
  background:radial-gradient(ellipse at 66% 83%,#183a54 0%,transparent 63%),linear-gradient(160deg,#111d2c,#07101b 64%)}
#stage.branded .pl-study{background:var(--film-surface);color:var(--film-text)}
#stage .pl-study::before{display:none}
#stage .pl-study h1{position:absolute;left:8%;top:7%;width:82%;height:19%;margin:0;
  display:flex;align-items:center;line-height:1.14;text-align:left;letter-spacing:-.02em;
  overflow-wrap:anywhere;text-wrap:balance;white-space:normal;max-width:none}
#stage .pl-study .pl-bench{position:absolute;left:8%;width:82%;top:38%;height:34%;
  padding:0;margin:0;display:flex;isolation:isolate;align-items:stretch}
.pl-bench::before{content:"";position:absolute;inset:0;z-index:-1;
  background:linear-gradient(to bottom,currentColor 0 1px,transparent 1px) 0 0 / 100% 20%;opacity:.13}
.pl-bench .pl-zero{position:absolute;left:0;right:0;top:100%;height:.045em;background:currentColor;opacity:.6}
.pl-bench .pl-station{position:relative;flex:1 1 0;min-width:0;text-align:center;line-height:1.14}
.pl-bench .pl-tag{position:absolute;top:107%;width:94%;left:3%;letter-spacing:.01em;line-height:1.2;
  font-weight:550;text-wrap:balance;overflow-wrap:anywhere}
.pl-bench .pl-value{position:absolute;left:0;width:100%;padding-bottom:.23em;
  font-weight:700;letter-spacing:-.04em;line-height:1;font-variant-numeric:tabular-nums}
.pl-bench .pl-unit{display:block;font-size:var(--unit);font-weight:500;line-height:1.1;
  letter-spacing:.01em;opacity:.84;margin:.14em 0;overflow-wrap:anywhere}
.pl-bench .pl-unknown{position:absolute;bottom:0;left:22%;width:56%;height:100%;
  display:grid;place-items:center;color:color-mix(in srgb,currentColor 67%,var(--accent));
  background:linear-gradient(180deg,transparent,color-mix(in srgb,var(--accent) 18%,transparent));
  border-inline:1px solid color-mix(in srgb,currentColor 16%,transparent)}
.pl-bench .pl-mark{font-weight:400;font-size:2.8em;line-height:1}
.pl-bench .pl-rule{position:absolute;bottom:0;left:0;width:.28em;height:100%;
  background:repeating-linear-gradient(to top,currentColor 0 .028em,transparent .028em .54em);opacity:.65}
.pl-bench .pl-beam{position:absolute;left:0;right:0;height:17%;opacity:.52;
  background:linear-gradient(180deg,transparent,color-mix(in srgb,var(--accent) 28%,transparent));
  border-bottom:.04em solid var(--accent)}
.pl-bench .pl-glass{position:absolute;bottom:0;left:22%;width:56%;background:
  linear-gradient(90deg,#ffffff45,transparent 8%,#ffffff16 30%,transparent 68%,#0b1b2923 92%,#ffffff50),
  repeating-linear-gradient(90deg,#ffffff10 0 1px,#0b192408 1px .12em),
  linear-gradient(180deg,var(--ink),color-mix(in srgb,var(--ink) 28%,transparent));
  box-shadow:inset 0 .065em color-mix(in srgb,var(--ink) 55%,currentColor);
  border-radius:.06em .06em 0 0}
.pl-bench .pl-guide{position:absolute;pointer-events:none;left:39%;width:22%;bottom:0;
  border-block:.04em dashed currentColor;transform-origin:bottom;opacity:.64}
.pl-bench .pl-guide::after{content:"";position:absolute;left:50%;height:100%;
  width:.038em;background:currentColor;opacity:.7}
`;

// Serialized into scenePage. Layout and animation are functions of the
// measured glyphs and the requested local frame, including backwards seeks.
export function measurementStage(article,scene,book,add){
  const {width:w,height:h,fps}=book;
  const {rows,phase,unit}=scene.study,n=rows.length;
  const max=Math.max(...rows.map(r=>r.value));
  const compact=h/w<1.35;
  article.classList.add('pl-study');
  const title=article.querySelector('h1');
  const bench=add(article,'div','','pl-bench chart-rows');
  add(bench,'i','','pl-zero');
  const scale=Math.min(w,h);
  const ink=['var(--accent)','currentColor','color-mix(in srgb,var(--accent) 55%,currentColor)','color-mix(in srgb,var(--accent) 76%,#43b69c)'];
  const marks=rows.map(({id,label,value},i)=>{
    const col=add(bench,'div','','pl-station');
    if(id)col.dataset.chartId=id;
    const unknown=add(col,'div','','pl-unknown');
    const mark=add(unknown,'span','?','pl-mark');
    const beam=add(unknown,'i','','pl-beam');
    add(unknown,'i','','pl-rule');
    const glass=add(col,'div','','pl-glass');
    glass.style.setProperty('--ink',ink[i]);
    const heading=add(col,'div',label,'pl-tag');
    heading.dataset.pixeloopRead='label';
    const read=add(col,'div','','pl-value');
    read.dataset.pixeloopRead='value';
    add(read,'span',String(value));
    if(unit)add(read,'span',' '+unit,'pl-unit');
    return {heading,glass,read,unknown,mark,beam,ratio:value/max};
  });
  const delta=n===2?Math.abs(marks[0].ratio-marks[1].ratio):0;
  const guide=delta>.025&&add(bench,'div','','pl-guide');
  function fit(){
    const size=scale*(compact?.088:.107);
    title.style.fontSize=size+'px';
    for(let s=size;title.scrollHeight>title.clientHeight+1&&s>w*.032;){
      s*=.94;
      title.style.fontSize=s+'px';
    }
    // Measure even before the first reveal. Keep one numeral size and one
    // label size across the entire series, including on the answer frame.
    let labelSize=Math.min(scale*.07,w*.185/n);
    let numberSize=Math.min(scale*.102,w*.28/n);
    bench.style.setProperty('--unit',Math.min(scale*.052,w*.154/n)+'px');
    for(const {read,heading} of marks){
      read.style.fontSize=numberSize+'px';
      const available=read.clientWidth*.90;
      if(read.firstChild.offsetWidth>available)numberSize*=available/read.firstChild.offsetWidth;
      heading.style.fontSize=labelSize+'px';
      while(heading.offsetHeight>h*.102&&labelSize>w*.031){
        labelSize*=.93;
        heading.style.fontSize=labelSize+'px';
      }
    }
    for(const {read,heading} of marks){
      heading.style.fontSize=labelSize+'px';
      read.style.fontSize=numberSize+'px';
    }
    const high=Math.max(...marks.map(m=>m.read.offsetHeight));
    const top=Math.max(h*.38,h*.28+high);
    bench.style.top=top+'px';
    bench.style.height=Math.max(h*.12,h*.72-top)+'px';
  }
  fit();
  const fonts=article.ownerDocument.fonts;
  if(fonts?.status==='loading')fonts.ready.then(fit);
  const ease=x=>{const p=Math.max(0,Math.min(1,x));return p*p*(3-2*p);};
  const {enterFrames:enter=1,intervalFrames:gap=1}=scene.entry??{};
  const last=(n-1)*gap+enter;
  return frame=>{
    const start=phase==='question',end=phase==='answer';
    const calibrated=start?ease(frame/Math.max(1,scene.frames-(scene.holdFrames||1))):1;
    for(const [i,{glass,read,unknown,mark,beam,ratio}] of marks.entries()){
      const t=(frame-i*gap)/enter;
      const p=start?0:end?1:ease(t/.84);
      glass.style.height=(100*p*ratio)+'%';
      unknown.style.opacity=start?1:end?0:1-ease(t*3);
      mark.style.translate='0 '+(8*(1-calibrated))+'%';
      beam.style.top=83*calibrated+'%';
      beam.style.opacity=.7*Math.sin(Math.PI*calibrated);
      read.style.bottom=(100*ratio)+'%';
      read.style.opacity=start?0:end?1:ease((t-.84)/.16);
    }
    if(guide){
      const reveal=start?0:end?1:ease((frame-last)/Math.max(1,Math.min(.8*fps,scene.frames-(scene.holdFrames??0)-last)));
      guide.style.bottom=(100*(1-delta))+'%';
      guide.style.height=(100*delta)+'%';
      guide.style.opacity=.66*reveal;
    }
    if(end)title.style.setProperty('--motion-y',scale*.028*(1-ease(frame/(fps*.26)))+'px');
  };
}
