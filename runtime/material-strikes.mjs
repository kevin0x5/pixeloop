// The score and the moving fixtures share the same clock. A fixture is hidden
// outside its cue, so changing its position cannot affect the rest of the shot.
const surfaces = [
  {id:'wood', label:'胡桃木', color:'#b57948', edge:'#e7ad74', frame:20, kind:'click', pitch:50},
  {id:'metal', label:'黄铜', color:'#d1a45b', edge:'#ffe1a2', frame:66, kind:'chime', pitch:73},
  {id:'glass', label:'玻璃', color:'#79b7bf', edge:'#d4ffff', frame:122, kind:'chime', pitch:85},
];
const fps = 30;
const duration = 6;
const riseFrames = 10;
const lengthFrames = 32;

const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><style>
*{box-sizing:border-box}html,body,svg{width:100%;height:100%;margin:0;display:block}text{font-family:system-ui,sans-serif}
</style><svg viewBox="0 0 960 540" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="一颗滚珠依次敲响三块材质不同的挡板">
<defs>
  <linearGradient id="back" x2="0.8" y2="1"><stop stop-color="#283c3d"/><stop offset=".56" stop-color="#162827"/><stop offset="1" stop-color="#0b191b"/></linearGradient>
  <radialGradient id="enamel" cx=".3" cy=".23" r=".78"><stop stop-color="#fff2ce"/><stop offset=".21" stop-color="#ffc65d"/><stop offset=".57" stop-color="#e88731"/><stop offset="1" stop-color="#8d370d"/></radialGradient>
  <linearGradient id="deck" x2="0" y2="1"><stop stop-color="#71938b"/><stop offset=".08" stop-color="#395752"/><stop offset="1" stop-color="#233934"/></linearGradient>
  <pattern id="ticks" width="37" height="11" patternUnits="userSpaceOnUse"><path d="M.5 0v7" stroke="#8ca8a0" opacity=".42"/></pattern>
  <clipPath id="above-rail"><rect width="960" height="321"/></clipPath>
</defs>
<rect width="960" height="540" fill="url(#back)"/>
<text x="50" y="72" font-size="35" font-weight="600" fill="#f1e9d4">一颗滚珠，三种回声</text>
<path d="M50 101h860" stroke="#82968b" opacity=".32"/>
<rect x="0" y="321" width="960" height="36" fill="url(#deck)"/>
<rect x="0" y="344" width="960" height="10" fill="url(#ticks)"/>
<path d="M0 357h960" stroke="#0a1414" stroke-width="3"/>
<g id="fixtures" clip-path="url(#above-rail)"></g><ellipse id="shadow" cy="320" rx="19" ry="3" fill="#122321" opacity=".8"/>
<g id="sphere" data-pixeloop-subject="ball"><circle r="19" fill="url(#enamel)"/><g id="spin"><path d="M-14 -9q13 -8 25 -2" fill="none" stroke="#a8521e" stroke-width="2" opacity=".75"/></g><ellipse cx="-6" cy="-9" rx="4.7" ry="2.4" fill="#fff3d0" opacity=".85"/></g>
<g id="legend"></g></svg><script>
const surfaces=${JSON.stringify(surfaces.map(({id,label,color,edge})=>({id,label,color,edge})))};
const fps=${fps}, lead=${riseFrames}, duration=${duration};
const xAt=t=>38+884*t/duration;
const svg=document.querySelector('svg');
function element(tag,attrs,parent){
  const node=document.createElementNS(svg.namespaceURI,tag);
  for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value);
  parent.appendChild(node);
  return node;
}
const fixtures=surfaces.map((s,i)=>{
  const group=element('g',{'data-pixeloop-subject':s.id},document.getElementById('fixtures'));
  element('rect',{x:0,y:-49,width:12,height:50,rx:3,fill:s.color,stroke:s.edge,'stroke-width':1.6},group);
  const grain=s.id==='wood'?'M3 -42q5 7 0 15t2 15':s.id==='glass'?'M3 -43v32 M8 -39v11':'M4 -43v28';
  element('path',{d:grain,fill:'none',stroke:s.edge,opacity:.8},group);
  const legend=element('g',{transform:'translate('+(50+i*180)+' 422)'},document.getElementById('legend'));
  element('circle',{cx:4,cy:-7,r:5,fill:s.color},legend);
  element('text',{x:22,'font-size':23,fill:'#d5e1d9'},legend).textContent=s.label;
  const line=element('rect',{x:22,y:13,width:0,height:2,fill:s.edge},legend);
  return {id:s.id,group,line};
});
window.pixeloopFrame=time=>{
  let lift=0;
  for(const {id,group,line} of fixtures){
    const cue=window.pixeloopCues[id], f=Math.floor(time*fps+1e-7)-cue.frame;
    const active=f>=0 && f<cue.lengthFrames;
    group.style.display=active?'':'none';
    const since=f-lead;
    line.setAttribute('width',active && since>=0?80*Math.exp(-since/9):0);
    if(!active)continue;
    const progress=Math.max(0,Math.min(1,(f+1)/lead,(cue.lengthFrames-f)/7));
    const swing=since<0?0:65*Math.exp(-since/5)*Math.sin(since*.42);
    const contactX=xAt(cue.time+lead/fps)+19;
    group.setAttribute('transform','translate('+contactX+' '+(367-46*progress)+') rotate('+swing+')');
    lift+=since>0 && since<12?5*Math.sin(Math.PI*since/12):0;
  }
  const x=xAt(time);
  document.getElementById('sphere').setAttribute('transform','translate('+x+' '+(302-lift)+')');
  document.getElementById('spin').setAttribute('transform','rotate('+(x-38)*180/(19*Math.PI)+')');
  document.getElementById('shadow').setAttribute('cx',x);
};</script></html>`;

export const materialStrikes = {
  title:'一颗滚珠，三种回声',
  terms:['滚珠','弹珠','敲响','碰撞拟音','材质声','敲击','材质板'],
  use:'一颗滚珠掠过升降挡板，碰撞位置和实际拟音共用同一事件。',
  duration, html,
  score:{
    fps, seed:341,
    cues:surfaces.map(({id,label,frame})=>({id,label:label+'挡板升起',frame,lengthFrames})),
    events:surfaces.map(({id,kind,pitch},i)=>({cue:id,offsetFrames:riseFrames,kind,pitch,material:id,
      lengthFrames:18,level:.73,pan:(i-1)*.56,space:'dry'})),
  },
  nativeUsage:'用返回的 duration 和 score 调用 pixeloop_synthesize_stems，再将 html 写入 index.html，将 scorePath 和各轨 path 分别放入 composition.json 的 soundScore 和 audio[].src。样例按 30 fps 播放，可改写材质、画面与乐谱。',
  before:'第二块挡板换位置后，敲击声仍出现在原处。',
  after:'将 metal 事件从第 66 帧移至第 80 帧，挡板沿轨道移远，碰撞和拟音一起从第 76 帧移至第 90 帧。',
  test:'比较两版成片中碰撞和敲击起点。第一和第三次保持原时点，第二块挡板只在本次升降区间内可见。',
};
