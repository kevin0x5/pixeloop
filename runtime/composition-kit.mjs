// Zero-dependency deterministic motion, element-timeline, and camera-ready
// typographic scale SDK injected as window.pixeloopKit into every composition.

import {filmFonts} from './film-fonts.mjs';
import { titleSafety } from './title-safety.mjs';
import { rigidRig } from './rigid-rig.mjs';
import { contactRig, contactClock } from './contact-rig.mjs';
import { actionRig, actionCamera } from './action-rig.mjs';
import { studioLight } from './studio-light.mjs';
import { propagation, illustration } from './science-illustration.mjs';
import { observationTrack, photoView } from './observations.mjs';
import { motionTake } from './motion-take.mjs';
import { actionSequence } from './action-sequence.mjs';
import { createVisualData } from './composition-visual-data.mjs';
import { createGlbReader } from './composition-glb-reader.mjs';
import { qrSvg } from './qr-code.mjs';

export const ease = Object.freeze({
  linear: t => t,
  inQuad: t => t * t,
  outQuad: t => 1 - (1 - t) * (1 - t),
  inOutQuad: t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  outCubic: t => 1 - Math.pow(1 - t, 3),
  inCubic: t => t * t * t,
  inOutCubic: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outQuart: t => 1 - Math.pow(1 - t, 4),
  inOutQuart: t => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2),
  outExpo: t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  outBack: t => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
});

export function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

// Analytical damped harmonic oscillator for deterministic spring physics.
export function spring({
  frame = 0,
  fps = 30,
  delay = 0,
  from = 0,
  to = 1,
  config = {},
} = {}) {
  const t = Math.max(0, (frame - delay) / Math.max(1, fps));
  if (t <= 0) return from;
  const mass = Math.max(0.1, config.mass ?? 1);
  const stiffness = Math.max(1, config.stiffness ?? 140);
  const damping = Math.max(0.5, config.damping ?? 15);
  const omega0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  let progress;
  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const decay = Math.exp(-zeta * omega0 * t);
    progress = 1 - decay * (Math.cos(omegaD * t) + (zeta * omega0 / omegaD) * Math.sin(omegaD * t));
  } else if (Math.abs(zeta - 1) < 1e-6) {
    progress = 1 - Math.exp(-omega0 * t) * (1 + omega0 * t);
  } else {
    const r = omega0 * Math.sqrt(zeta * zeta - 1);
    const decay = Math.exp(-zeta * omega0 * t);
    progress = 1 - decay * (Math.cosh(r * t) + (zeta * omega0 / r) * Math.sinh(r * t));
  }
  if (Math.abs(1 - progress) < 1e-4 && t > 0.25) progress = 1;
  return from + (to - from) * progress;
}

export function interpolate(
  value,
  inputRange,
  outputRange,
  { extrapolateLeft = 'clamp', extrapolateRight = 'clamp', easing = ease.linear } = {},
) {
  if (!Array.isArray(inputRange) || !Array.isArray(outputRange) || inputRange.length < 2 || inputRange.length !== outputRange.length) {
    throw new Error('interpolate 需要等长且至少包含两个点的输入和输出区间。');
  }
  let idx = 0;
  for (let i = 1; i < inputRange.length - 1; i++) {
    if (value >= inputRange[i]) idx = i;
  }
  const inMin = inputRange[idx];
  const inMax = inputRange[idx + 1];
  const outMin = outputRange[idx];
  const outMax = outputRange[idx + 1];
  let ratio = inMax === inMin ? 1 : (value - inMin) / (inMax - inMin);
  if (value < inputRange[0]) {
    if (extrapolateLeft === 'clamp') return outputRange[0];
    if (extrapolateLeft === 'identity') return value;
  }
  if (value > inputRange.at(-1)) {
    if (extrapolateRight === 'clamp') return outputRange.at(-1);
    if (extrapolateRight === 'identity') return value;
  }
  const shaped = ratio >= 0 && ratio <= 1 && typeof easing === 'function' ? easing(ratio) : ratio;
  return outMin + shaped * (outMax - outMin);
}

export function stagger(time, index, { interval = 0.12, duration = 0.45, from = 0, easing = ease.outCubic } = {}) {
  const start = from + index * interval;
  const u = clamp((time - start) / Math.max(0.001, duration), 0, 1);
  return easing(u);
}

// Guaranteed full text on progress >= 1 (eliminates off-by-one final-frame truncation).
export function typewriter(text, progress) {
  const chars = Array.from(String(text ?? ''));
  const p = clamp(Number(progress) || 0, 0, 1);
  if (p >= 1) return chars.join('');
  if (p <= 0) return '';
  return chars.slice(0, Math.floor(chars.length * p)).join('');
}

export function counter(from, to, progress, { decimals = 0, prefix = '', suffix = '', format = true } = {}) {
  const p = clamp(Number(progress) || 0, 0, 1);
  const raw = from + (to - from) * ease.outCubic(p);
  const fixed = decimals > 0 ? raw.toFixed(decimals) : String(Math.round(raw));
  const formatted = format ? fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : fixed;
  return `${prefix}${formatted}${suffix}`;
}

export function pathDraw(length, progress, easing = ease.outCubic) {
  const p = easing(clamp(Number(progress) || 0, 0, 1));
  return {
    strokeDasharray: `${length}`,
    strokeDashoffset: `${Math.max(0, length * (1 - p))}`,
  };
}

export function camera({ zoom = 1, x = 0, y = 0, rotate = 0 } = {}) {
  return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${zoom.toFixed(4)}) rotate(${rotate.toFixed(3)}deg)`;
}

// Smart viewport camera rig: smoothly centers and zooms the whole stage onto any target (x, y).
export function cameraRig({ targetX = 960, targetY = 540, zoom = 1, rotate = 0, width = 1920, height = 1080 } = {}) {
  const dx = (width / 2 - targetX) * zoom;
  const dy = (height / 2 - targetY) * zoom;
  return `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${zoom.toFixed(4)}) rotate(${rotate.toFixed(3)}deg)`;
}

// Use the full path and any reference objects as one fixed frame. Keep a
// little space ahead of a one-way movement and leave the caption lane free
// when the source has room. The camera never exposes a canvas edge.
export function frameSubject(width,height,bounds,{scale='medium',direction,caption=true,progress=1,space}={}){
  const boxes=Array.isArray(bounds?.[0])?bounds:[bounds];
  const valid=r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)&&r[2]>0&&r[3]>0;
  if(![width,height].every(n=>Number.isFinite(n)&&n>0)||!boxes.length||boxes.length>128||!boxes.every(valid)||
      !['wide','medium','detail'].includes(scale)||!Number.isFinite(progress))
    throw new TypeError('请提供有效的画布和主体运动范围 [x,y,w,h]，多处范围用数组。');
  const {safeMarginX:mx,safeMarginY:my,captionZoneBottom}=frameSpec(width,height);
  const lower=height-my-(caption?captionZoneBottom:0);
  const [fraction,limit]=scale==='detail'?[1,4]:scale==='medium'?[.8,2.25]:[.6,1.35];
  const low=d=>Math.max(0,Math.min(...boxes.map(b=>b[d])));
  const high=d=>Math.min(d?height:width,Math.max(...boxes.map(b=>b[d]+b[d+2])));
  const left=low(0),top=low(1),right=high(0),bottom=high(1);
  if(right<=left||bottom<=top)throw new TypeError('取景范围至少有一部分须在原画面内。');
  const fit=Math.min((width-2*mx)/(right-left),(lower-my)/(bottom-top));
  const zoom=Math.max(1,Math.min(limit,fit*fraction));
  const v=Math.min(1,Math.max(0,progress)),u=v*v*(3-2*v);
  function axis(size,start,end,a,b,lead){
    const desired=(a+b)/2+lead*(b-a)*.1-zoom*(start+end)/2;
    const min=Math.max(size*(1-zoom),a-zoom*start),max=Math.min(0,b-zoom*end);
    if(min<=max)return Math.min(max,Math.max(min,desired));
    // Fixed art near the edge may have no inset. Relax padding before
    // sacrificing any part of the original visible subject.
    const lo=Math.max(size*(1-zoom),-zoom*start),hi=Math.min(0,size-zoom*end);
    return lo<=hi?Math.min(hi,Math.max(lo,desired)):Math.min(0,Math.max(size*(1-zoom),desired));
  }
  const xLead=direction==='right'?-1:direction==='left'?1:0;
  const yLead=direction==='down'?-1:direction==='up'?1:0;
  let dx=axis(width,left,right,mx,width-mx,xLead);
  let dy=axis(height,top,bottom,my,lower,yLead);
  let copy;
  if(space){
    // Reserve type against the swept area of the entire shot. Endpoints
    // bound all intermediate views because the move is affine in u.
    const vertical=height>width;
    const validSides=['left','right','top','bottom'];
    if(space!=='auto'&&!validSides.includes(space))throw new TypeError('请指定留白方向或 auto。');
    const gap=Math.min(width,height)*.055;
    const choices=[];
    for(const side of validSides){
      if(space!=='auto'&&space!==side)continue;
      const topSide=side==='top',leftSide=side==='left';
      const alongX=leftSide||side==='right';
      const tx=alongX?axis(width,left,right,mx,width-mx,leftSide?4:-4):dx;
      const ty=alongX?dy:axis(height,top,bottom,my,lower,topSide?4:-4);
      const x0=Math.min(left,tx+zoom*left)-gap,y0=Math.min(top,ty+zoom*top)-gap;
      const x1=Math.max(right,tx+zoom*right)+gap,y1=Math.max(bottom,ty+zoom*bottom)+gap;
      const [a,b,c,d]=alongX?[leftSide?mx:x1,my,leftSide?x0:width-mx,lower]:
        [mx,topSide?my:y1,width-mx,topSide?y0:lower];
      const unit=Math.min(width,height),w=c-a,h=d-b;
      if(w<unit*.34||h<unit*.135)continue;
      const lead=alongX?xLead:yLead;
      const sideSign=(leftSide||topSide)?1:-1;
      const score=Math.min(w,unit*.92)*Math.min(h,unit*.3)*(vertical!==alongX?1.24:1)*
        (1+.13*sideSign*lead)*(topSide?1.04:1);
      choices.push({tx,ty,score,box:[a,b,w,h],side});
    }
    const best=choices.sort((a,b)=>b.score-a.score)[0];
    if(best){
      dx=best.tx;dy=best.ty;
      copy={box:best.box,side:best.side};
    }
  }
  const x=dx*u,y=dy*u,k=1+(zoom-1)*u;
  return {x,y,scale:k,...(space&&{copy:copy??null}),point:(a,b)=>[x+k*a,y+k*b],rect:([a,b,w,h])=>[x+k*a,y+k*b,w*k,h*k]};
}

// Integrate two half-cosine speed ramps. The peak can move without a speed
// jump, and both ends are stationary even when sampled between frames.
export function motionPhase(time,{start=0,end=1,peak=start+(end-start)*.32}={}){
  if(![time,start,peak,end].every(Number.isFinite)||!(start<peak&&peak<end))
    throw new TypeError('运动需要依次给出开始、最快和结束时间。');
  if(time<=start)return 0;
  if(time>=end)return 1;
  const split=(peak-start)/(end-start);
  if(time<peak){
    const t=(time-start)/(peak-start);
    return split*(t-Math.sin(Math.PI*t)/Math.PI);
  }
  const t=(time-peak)/(end-peak);
  return split+(1-split)*(t+Math.sin(Math.PI*t)/Math.PI);
}

// Interpolate a route through its actual waypoints. Use measured distance,
// not segment number, for the clock so closely spaced points do not stall.
export function motionPath(points){
  if(!Array.isArray(points)||points.length<2||points.length>128||
      points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))
    throw new TypeError('轨迹需要 2–128 个 [x,y] 坐标。');
  const knots=points.map(p=>[...p]);
  const lengths=knots.slice(1).map(([x,y],i)=>Math.hypot(x-knots[i][0],y-knots[i][1]));
  if(lengths.some(d=>!Number.isFinite(d)||d<=1e-7))throw new TypeError('相邻轨迹点需要分开。');
  // A coordinate extremum gets a zero slope on that axis. This bounds each
  // arc by its endpoints and prevents a pass from overshooting the target.
  const slopes=knots.map((p,i)=>p.map((value,j)=>{
    const previous=i?(value-knots[i-1][j])/lengths[i-1]:null;
    const next=i<lengths.length?(knots[i+1][j]-value)/lengths[i]:null;
    if(previous===null||next===null)return previous??next;
    return previous*next<=0?0:2*previous*next/(previous+next);
  }));
  const hermite=(a,b,v,w,u)=>a+(b-a)*u*u*(3-2*u)+u*(1-u)*(v*(1-u)-w*u);
  function point(i,u){
    return knots[i].map((v,j)=>hermite(v,knots[i+1][j],slopes[i][j]*lengths[i],slopes[i+1][j]*lengths[i],u));
  }
  const table=[{distance:0,u:0}],stops=[0];
  let length=0,previous=knots[0];
  for(let i=0;i<lengths.length;i++){
    for(let k=1;k<=32;k++){
      const u=k/32,next=point(i,u);
      length+=Math.hypot(next[0]-previous[0],next[1]-previous[1]);
      table.push({distance:length,u:i+u});
      previous=next;
    }
    stops.push(length);
  }
  function position(d){
    if(d<=0)return knots[0];
    if(d>=length)return knots.at(-1);
    let lo=0,hi=table.length-1;
    while(hi-lo>1){
      const mid=(lo+hi)>>1;
      if(table[mid].distance<d)lo=mid;else hi=mid;
    }
    const a=table[lo],b=table[hi];
    const t=a.u+(b.u-a.u)*(d-a.distance)/(b.distance-a.distance);
    const i=Math.min(lengths.length-1,Math.floor(t));
    return point(i,t-i);
  }
  function sample(distance){
    const [x,y]=position(distance);
    const h=Math.min(.25,length*.001);
    const [a,b]=position(distance-h),[c,d]=position(distance+h);
    return {x,y,angle:Math.atan2(d-b,c-a),distance,length,u:distance/length};
  }
  function at(u){
    if(!Number.isFinite(u))throw new TypeError('请指定有效的轨迹进度。');
    return sample(Math.min(1,Math.max(0,u))*length);
  }
  // A timed pass hits an interior waypoint on the specified frame. Matching
  // both speed limits at the join keeps the approach and departure continuous.
  function pass(time,{start,via,end,index=1}={}){
    if(![time,start,via,end].every(Number.isFinite)||!(start<via&&via<end)||
      !Number.isInteger(index)||index<1||index>=knots.length-1)
      throw new TypeError('请指定轨迹的中间点和依次递增的起始、经过、结束时间。');
    if(time<=start)return sample(0);
    if(time>=end)return sample(length);
    const split=stops[index],before=via-start,after=end-via;
    const speed=2/(before/split+after/(length-split));
    const distance=time<=via?hermite(0,split,0,speed*before,(time-start)/before):
      hermite(split,length,speed*after,0,(time-via)/after);
    return sample(distance);
  }
  return {length,at,pass};
}

// The same subject can bridge two compositions. Sample on the film clock,
// including during reverse scrubbing and shutter subframes.
export function handoff(time, cut, {lead=.32, trail=.4}={}) {
  if (![time,cut,lead,trail].every(Number.isFinite) || lead < 0 || trail < 0)
    throw new TypeError('请指定切点和两侧的有效秒数。');
  const from=cut-lead, to=cut+trail;
  const v=to===from ? Number(time>=cut-1e-9) : Math.min(1,Math.max(0,(time-from)/(to-from)));
  const smooth=x=>x*x*x*(10+x*(6*x-15));
  const u=smooth(v);
  const mix=(a,b)=>a+(b-a)*u;
  function rect(a,b,{lift=0}={}) {
    if(!Number.isFinite(lift)||![a,b].every(r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)&&r[2]>0&&r[3]>0))
      throw new TypeError('请用 [x,y,宽,高] 指定两个有效的主体范围。');
    if(v===0||v===1)return [...(v===0?a:b)];
    const w=a[2]*Math.pow(b[2]/a[2],u), h=a[3]*Math.pow(b[3]/a[3],u);
    return [mix(a[0]+a[2]/2,b[0]+b[2]/2)-w/2,
      mix(a[1]+a[3]/2,b[1]+b[3]/2)-h/2-4*lift*u*(1-u),w,h];
  }
  return {from,cut,to,u,mix,rect,leave:1-smooth(Math.min(1,v/.65)),enter:smooth(Math.max(0,(v-.35)/.65))};
}

// Deterministic shape morphing between two point lists (resamples evenly to match vertex count).
export function morphPoints(pointsA, pointsB, progress = 0, easing = ease.inOutCubic) {
  if (!Array.isArray(pointsA) || !pointsA.length || !Array.isArray(pointsB) || !pointsB.length) return [];
  const p = easing(clamp(Number(progress) || 0, 0, 1));
  const count = Math.max(pointsA.length, pointsB.length);
  const sample = (pts, i) => {
    const u = (i / Math.max(1, count - 1)) * (pts.length - 1);
    const idx = Math.floor(u), frac = u - idx;
    const a = pts[idx], b = pts[Math.min(pts.length - 1, idx + 1)];
    return [a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac];
  };
  return Array.from({ length: count }, (_, i) => {
    const a = sample(pointsA, i), b = sample(pointsB, i);
    return [Number((a[0] + (b[0] - a[0]) * p).toFixed(2)), Number((a[1] + (b[1] - a[1]) * p).toFixed(2))];
  });
}

// Decoupled element timeline: declare named beats once, move or
// stretch any beat by ID, and downstream coupled beats shift automatically.
export function resolveElementTimeline(entries, overrides = {}) {
  const resolved = {};
  let cursor = 0;
  for (const entry of entries) {
    const ov = overrides?.[entry.id] ?? {};
    const gap = entry.gap ?? 0;
    const baseStart = entry.start !== undefined ? entry.start : cursor + gap;
    const start = ov.start !== undefined ? ov.start : (ov.detach ? baseStart : Math.max(0, cursor + gap));
    const stretch = Math.max(0.1, ov.stretch ?? 1);
    const length = Math.max(1, Math.round((ov.length ?? entry.length ?? 30) * stretch));
    const end = start + length;
    resolved[entry.id] = { id: entry.id, start, end, length };
    if (!ov.detach) cursor = end;
  }
  return {
    beats: resolved,
    totalFrames: Math.max(1, ...Object.values(resolved).map(b => b.end)),
    progress(id, frame, easing = ease.outCubic) {
      const beat = resolved[id];
      if (!beat) return 0;
      const u = clamp((frame - beat.start) / Math.max(1, beat.length), 0, 1);
      return easing(u);
    },
    active(id, frame) {
      const beat = resolved[id];
      return Boolean(beat && frame >= beat.start && frame < beat.end);
    },
  };
}

// Camera-ready typographic scale tokens for clear visual hierarchy on large and mobile displays.
export function frameSpec(width = 1920, height = 1080) {
  const minSide = Math.min(width, height);
  const isPortrait = height > width;
  return Object.freeze({
    width,
    height,
    isPortrait,
    safeMarginX: Math.round(width * (isPortrait ? 0.08 : 0.075)),
    safeMarginY: Math.round(height * (isPortrait ? 0.10 : 0.08)),
    captionZoneBottom: Math.round(height * 0.14),
    type: Object.freeze({
      display: Math.round(minSide * (isPortrait ? 0.115 : 0.095)),
      headline: Math.round(minSide * (isPortrait ? 0.082 : 0.072)),
      subhead: Math.round(minSide * 0.044),
      body: Math.round(minSide * 0.036),
      caption: Math.max(20, Math.round(minSide * (isPortrait ? 0.05 : 0.042))),
      mono: Math.max(18, Math.round(minSide * 0.028)),
    }),
  });
}

export const vibePresets = Object.freeze({
  obsidian: { label: '黑曜石巨幕', surface: '#060607', text: '#f4f6f8', accent: '#ccff00', glow: 1.15 },
  cyber: { label: '赛博电光', surface: '#050b16', text: '#e8f4ff', accent: '#38bdf8', glow: 1.25 },
  swiss: { label: '瑞士高对比', surface: '#f6f4ee', text: '#111317', accent: '#e11d48', glow: 0.35 },
  neon: { label: '霓虹脉冲', surface: '#0c0618', text: '#faf5ff', accent: '#c084fc', glow: 1.35 },
  warm: { label: '暖金胶片', surface: '#17120e', text: '#fcf5eb', accent: '#f59e0b', glow: 0.9 },
  minimal: { label: '极简留白', surface: '#ffffff', text: '#18181b', accent: '#2563eb', glow: 0.2 },
});

export function normalizeVibe(input) {
  if (input == null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('vibe 参数须为对象。');
  const clampNum = (v, lo, hi, fallback) => Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : fallback;
  const preset = typeof input.preset === 'string' && Object.hasOwn(vibePresets, input.preset) ? input.preset : undefined;
  const base = preset ? vibePresets[preset] : null;
  const energy = Number(clampNum(input.energy, 0.5, 2.0, 1).toFixed(2));
  const typeScale = Number(clampNum(input.typeScale, 0.75, 1.5, 1).toFixed(2));
  const glow = Number(clampNum(input.glow, 0, 2.0, base?.glow ?? 1).toFixed(2));
  return {
    ...(preset && { preset }),
    energy,
    typeScale,
    glow,
    ...(base && { surface: base.surface, text: base.text, accent: base.accent }),
  };
}

export function vibeStyle(vibe) {
  const v = normalizeVibe(vibe) ?? { energy: 1, typeScale: 1, glow: 1 };
  const vars = [
    `--pl-energy:${v.energy}`,
    `--pl-type-scale:${v.typeScale}`,
    `--pl-glow:${v.glow}`,
    ...(v.surface ? [`--pl-vibe-surface:${v.surface}`, `--pl-vibe-text:${v.text}`, `--pl-vibe-accent:${v.accent}`] : []),
  ].join(';');
  return `<style data-pixeloop-vibe>:root{${vars}}</style>`;
}

// High-craft composable UI & motion primitives injected as window.pixeloopKit.ui
function createUiKit(kit) {
  const display=kit.fonts.title,body=kit.fonts.body;
  const cjk=s=>/[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s);
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return Object.freeze({
    kineticLockup({ kicker = '', headline = '', subline = '', accent = 'var(--pl-accent,#ccff00)', progress = 1, align = 'center' } = {}) {
      const p = kit.ease.outCubic(kit.clamp(progress, 0, 1));
      const y = ((1 - p) * 34).toFixed(1);
      headline=String(headline??'');
      const han=cjk(headline),em=kit.tokens.type.display;
      const weight=han?kit.fonts.weight??600:700;
      const tracking=han?kit.fonts.tracking??'-.012em':'-.04em';
      const units=Array.from(headline).reduce((n,ch)=>n+(cjk(ch)?1:/[A-Z]/.test(ch)?.71:.54),0);
      const size=Math.round(Math.min(em,Math.max(em*.62,kit.tokens.width*1.63/Math.max(1,units))));
      return `<div style="font-family:${body};font-optical-sizing:auto;line-break:strict;text-wrap:balance;overflow-wrap:anywhere;text-align:${align};transform:translateY(${y}px);opacity:${p.toFixed(3)}">` +
        (kicker ? `<div style="font-size:calc(var(--pl-type-scale,1)*${kit.tokens.type.mono}px);letter-spacing:${cjk(kicker)?".055em":".14em"};text-transform:uppercase;color:${accent};font-weight:600;margin-bottom:.56em">${esc(kicker)}</div>` : '') +
        `<div data-pixeloop-read="1" style="font-size:calc(var(--pl-type-scale,1)*${size}px);font-family:${display};font-weight:${weight};line-height:${han?1.18:1.07};letter-spacing:${tracking}">${esc(headline)}</div>` +
        (subline ? `<div data-pixeloop-read="1" style="font-size:calc(var(--pl-type-scale,1)*${Math.round(kit.tokens.type.subhead)}px);opacity:.86;margin-top:.55em;line-height:1.38;font-weight:450">${esc(subline)}</div>` : '') +
        '</div>';
    },
    codeWindow({ filename = 'scene.mjs', lines = [], visibleChars = Infinity, highlightLine = -1, accent = 'var(--pl-accent,#ccff00)' } = {}) {
      let rem = visibleChars;
      const rows = lines.map((line, i) => {
        const chars = Array.from(String(line));
        const shown = rem >= chars.length ? chars.join('') : chars.slice(0, Math.max(0, rem)).join('');
        rem -= chars.length;
        const hi = i + 1 === highlightLine;
        return `<div data-pixeloop-read="1" style="display:grid;grid-template-columns:2.4em 1fr;gap:12px;padding:4px 12px;border-radius:6px;border-left:3px solid ${hi ? accent : 'transparent'};background:${hi ? 'rgba(204,255,0,.11)' : 'transparent'};opacity:${highlightLine > 0 && !hi ? '0.42' : '1'};white-space:pre"><span style="opacity:.4;text-align:right">${String(i + 1).padStart(2, '0')}</span><span>${esc(shown)}</span></div>`;
      }).join('');
      return `<div style="background:#0c1018;border:1px solid rgba(255,255,255,.14);border-radius:16px;overflow:hidden;font-family:'SF Mono',Menlo,monospace;color:#f1f5f9;box-shadow:0 20px 60px rgba(0,0,0,.45)"><div style="display:flex;align-items:center;gap:8px;padding:12px 16px;background:rgba(255,255,255,.04);border-bottom:1px solid rgba(255,255,255,.08);font-size:18px;color:#94a3b8"><span style="width:11px;height:11px;border-radius:50%;background:#ff5f57"></span><span style="width:11px;height:11px;border-radius:50%;background:#febc2e"></span><span style="width:11px;height:11px;border-radius:50%;background:#28c840"></span><span style="margin-left:8px">${esc(filename)}</span></div><div style="padding:18px 16px;font-size:calc(var(--pl-type-scale,1)*30px);line-height:1.5">${rows}</div></div>`;
    },
    parallelLanes({ lanes = [], title = '3× PARALLEL RENDER', accent = 'var(--pl-accent,#ccff00)' } = {}) {
      const bars = lanes.map((lane, idx) => {
        const pct = Math.round(kit.clamp(lane.progress ?? 0, 0, 1) * 100);
        return `<div style="display:grid;gap:6px"><div style="display:flex;justify-content:space-between;font-size:20px;font-family:'SF Mono',Menlo,monospace;opacity:.85"><span>${esc(lane.label ?? `WORKER 0${idx + 1}`)}</span><span style="color:${accent}">${pct}%</span></div><div style="height:14px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden"><div style="height:100%;width:${pct}%;background:${accent};border-radius:99px"></div></div></div>`;
      }).join('');
      return `<div style="display:grid;gap:16px;padding:24px;border-radius:16px;background:#0c1018;border:1px solid rgba(255,255,255,.14)"><div data-pixeloop-read="1" style="font-size:24px;font-weight:750;letter-spacing:.08em;color:${accent}">${esc(title)}</div>${bars}</div>`;
    },
    loopBadge({ stage = 'VERIFY', detail = '0 遮挡 · 0 假修', status = 'pass', accent = 'var(--pl-accent,#ccff00)' } = {}) {
      const tone = status === 'error' ? '#f43f5e' : accent;
      return `<div data-pixeloop-read="1" style="display:inline-flex;align-items:center;gap:14px;padding:12px 22px;border-radius:999px;border:2px solid ${tone};background:rgba(8,10,16,.88);font-size:24px;font-weight:750;color:#fff"><span style="width:12px;height:12px;border-radius:50%;background:${tone}"></span><span style="color:${tone}">${esc(stage)}</span><span style="opacity:.9">${esc(detail)}</span></div>`;
    },
    kineticCaption({ words = [], time = 0, style = 'karaoke', accent = 'var(--pl-accent,#ccff00)', textColor = '#ffffff', mutedColor = 'rgba(255,255,255,.46)' } = {}) {
      const items = (words ?? []).map(w => {
        const active = time >= w.start && time <= w.end;
        const spoken = time > w.end;
        const u = kit.clamp((time - w.start) / Math.max(0.05, w.end - w.start), 0, 1);
        const pop = active ? 1 + 0.14 * Math.sin(u * Math.PI) : 1;
        const emphasisScale = w.emphasize ? 1.08 : 1;
        const scale = (pop * emphasisScale).toFixed(3);
        const color = style === 'highlight'
          ? (active ? '#06080c' : spoken ? textColor : mutedColor)
          : (active ? accent : spoken ? textColor : mutedColor);
        const bg = style === 'highlight' && active
          ? accent
          : (style === 'wipe' && (active || spoken) ? 'rgba(255,255,255,.08)' : 'transparent');
        const lift = style === 'pop' && active ? (-8 * Math.sin(u * Math.PI)).toFixed(1) : '0';
        const opacity = style === 'wipe' && !active && !spoken ? '0.28' : '1';
        return `<span style="display:inline-block;padding:${style === 'highlight' ? '2px 8px' : '0 3px'};border-radius:8px;color:${color};background:${bg};opacity:${opacity};transform:translateY(${lift}px) scale(${scale});font-weight:${active || w.emphasize ? 650 : 500}">${esc(w.word)}</span>`;
      }).join(' ');
      return `<div data-pixeloop-caption="1" data-pixeloop-read="1" style="font-family:${body};display:inline-flex;flex-wrap:wrap;justify-content:center;align-items:baseline;gap:.09em .12em;max-width:86%;padding:.24em .54em;border-radius:.34em;background:rgba(6,8,14,.74);border:1px solid rgba(255,255,255,.12);font-size:calc(var(--pl-type-scale,1)*${Math.round(kit.tokens.type.caption)}px);line-height:1.35;text-align:center">${items}</div>`;
    },
    audioVisualizer({ bands = [0.4, 0.7, 0.5, 0.6], style = 'bars', accent = 'var(--pl-accent,#38bdf8)', width = 560, height = 140, barCount = 24 } = {}) {
      const [bass = 0.4, mid = 0.5, high = 0.3, rms = 0.5] = bands;
      if (style === 'radial') {
        const cx = width / 2, cy = height / 2, r0 = Math.min(cx, cy) * 0.44;
        const rays = Array.from({ length: barCount }, (_, i) => {
          const a = (i / barCount) * Math.PI * 2;
          const weight = i % 3 === 0 ? bass : i % 3 === 1 ? mid : high;
          const len = r0 * (0.25 + 0.75 * kit.clamp(weight * (0.8 + 0.35 * Math.sin(i * 1.7 + rms * 6)), 0.08, 1));
          const x1 = cx + Math.cos(a) * r0, y1 = cy + Math.sin(a) * r0;
          const x2 = cx + Math.cos(a) * (r0 + len), y2 = cy + Math.sin(a) * (r0 + len);
          return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${accent}" stroke-width="4" stroke-linecap="round" opacity="${(0.55 + 0.45 * weight).toFixed(2)}"/>`;
        }).join('');
        return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg"><circle cx="${cx}" cy="${cy}" r="${(r0 * (0.86 + rms * 0.14)).toFixed(1)}" fill="none" stroke="${accent}" stroke-opacity="0.38" stroke-width="2"/>${rays}</svg>`;
      }
      const gap = width / barCount, bw = Math.max(4, gap * 0.56);
      const bars = Array.from({ length: barCount }, (_, i) => {
        const ratio = i / Math.max(1, barCount - 1);
        const weight = ratio < 0.33 ? bass : ratio < 0.68 ? mid : high;
        const h = Math.max(8, height * 0.88 * kit.clamp(weight * (0.75 + 0.32 * Math.sin(i * 1.3 + rms * 5)), 0.08, 1));
        const x = i * gap + (gap - bw) / 2, y = (height - h) / 2;
        return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${(bw / 2).toFixed(1)}" fill="${accent}" opacity="${(0.45 + 0.55 * weight).toFixed(2)}"/>`;
      }).join('');
      return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${bars}</svg>`;
    },
  });
}

// Zero-dependency deterministic 3D micro-kernel injected as window.pixeloopKit.threeD
function createThreeDKit(kit, glb) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const hexToVec3 = (hex = '#38bdf8') => {
    const clean = String(hex).trim().replace(/^#/, '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return [0.22, 0.74, 0.97];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };
  const perspectiveBox = ({ perspective = 1100, rotateX = 0, rotateY = 0, rotateZ = 0, translateZ = 0, scale = 1 } = {}) =>
    `perspective(${perspective}px) rotateX(${Number(rotateX).toFixed(2)}deg) rotateY(${Number(rotateY).toFixed(2)}deg) rotateZ(${Number(rotateZ).toFixed(2)}deg) translateZ(${Number(translateZ).toFixed(1)}px) scale(${Number(scale).toFixed(4)})`;
  const isoProject = (x, y, z, { originX = 480, originY = 340, tile = 48, tilt = 0.54 } = {}) => ({
    x: originX + (x - z) * tile * 0.866,
    y: originY + (x + z) * tile * tilt - y * tile,
  });

  const sculptureShader = `#version 300 es
precision highp float;
in vec2 uv; out vec4 fragColor;
uniform float uTime; uniform vec2 uRes; uniform vec3 uAccent; uniform vec3 uSurface; uniform float uShape; uniform float uMaterial; uniform vec3 uInspect; uniform float uBeat;
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q,0.0)) + min(max(q.x,max(q.y,q.z)),0.0); }
vec3 acesTone(vec3 x){
  const float a=2.51, b=0.03, c=2.43, d=0.59, e=0.14;
  return clamp((x*(a*x+b))/(x*(c*x+d)+e), 0.0, 1.0);
}
float mapScene(vec3 p){
  float isPort = step(uRes.x, uRes.y * 1.05);
  vec3 center = mix(vec3(0.76, 0.04, 0.0), vec3(0.0, -0.36, -0.55), isPort);
  if(uInspect.z > 0.0) center = vec3(0.0);
  float gain = 1.0 + clamp(uBeat,0.0,1.0)*0.105;
  vec3 q = (p - center)/gain;
  q.xz *= rot(uTime * 0.75 + 0.55);
  q.xy *= rot(uTime * 0.42 + 0.35);
  float d;
  if (uShape > 1.5) {
    float b1 = sdBox(q, vec3(0.64, 0.64, 0.64)) - 0.12;
    vec3 r = q; r.yz *= rot(0.785); r.xz *= rot(0.785);
    float b2 = sdBox(r, vec3(0.48, 0.48, 0.48)) - 0.08;
    d = min(b1, b2);
  } else if (uShape > 0.5) {
    float core = length(q) - 0.68;
    float ring1 = length(vec2(length(q.xz) - 1.08, q.y)) - 0.08;
    vec3 q2 = q; q2.xy *= rot(1.1);
    float ring2 = length(vec2(length(q2.xz) - 1.12, q2.y)) - 0.065;
    d = min(core, min(ring1, ring2));
  } else {
    float a = atan(q.z, q.x);
    vec2 cp = vec2(length(q.xz) - 0.86, q.y);
    cp *= rot(a * 1.5);
    if(uMaterial >= 2.5){
      cp.x = abs(cp.x) - 0.285;
      // Bound the step inside the tightest bend of the twisted tube.
      return (length(cp) - 0.195) * gain * 0.70;
    }
    cp.x = abs(cp.x) - 0.23;
    d = min(length(cp) - 0.19, length(p - center)/gain - 0.36);
  }
  return uMaterial >= 2.5 ? d*gain : min(d*gain, p.y + mix(1.32, 1.58, isPort));
}
vec3 calcNormal(vec3 p){
  vec2 e = vec2(0.0016, 0.0);
  return normalize(vec3(mapScene(p+e.xyy)-mapScene(p-e.xyy), mapScene(p+e.yxy)-mapScene(p-e.yxy), mapScene(p+e.yyx)-mapScene(p-e.yyx)));
}
float softShadow(vec3 ro, vec3 rd){
  float res = 1.0, t = 0.04;
  for(int i=0;i<24;i++){ float h = mapScene(ro + rd*t); res = min(res, 9.0*h/t); t += clamp(h, 0.03, 0.25); if(res<0.005||t>6.0) break; }
  return clamp(res, 0.0, 1.0);
}
// Rectangular studio lights reflected in a polished surface. The cards
// stay in world space while the observer and the object move independently.
float lightCard(vec3 r, vec3 axis, vec2 extent, float blur){
  vec3 n = normalize(axis), u = normalize(cross(vec3(0.,1.,0.),n));
  vec2 q = abs(vec2(dot(r,u),dot(r,cross(n,u)))) - extent * dot(r,n);
  return 1.0 - smoothstep(-blur,blur,max(q.x,q.y));
}
vec3 chromeLight(vec3 r,vec3 accent){
  vec3 tint = max(accent,vec3(0.012));
  vec3 sky = mix(vec3(.005,.009,.022),vec3(.10,.15,.23),smoothstep(.12,.95,r.y));
  float horizon = 1.0 - smoothstep(.0,.12,abs(r.y+.17));
  sky += (.025 + horizon*.38) * tint;
  sky += vec3(2.3,2.6,3.0) * lightCard(r,vec3(-.8,1.0,.3),vec2(2.0,.25),.046);
  sky += vec3(.64,.83,1.) * lightCard(r,vec3(.88,.16,.58),vec2(.12,1.55),.033);
  sky += tint * 2.7 * lightCard(r,vec3(-.52,-.24,-.65),vec2(.32,1.65),.095);
  sky += vec3(.82,1.34,1.6) * lightCard(r,vec3(.3,-.53,-.65),vec2(1.45,.082),.029);
  sky += (.12+tint*.7) * lightCard(r,vec3(-1.,-.55,.33),vec2(1.55,.3),.19);
  return sky;
}
vec3 studioEnv(vec3 r, vec3 accent, vec3 surface){
  float topBox = smoothstep(0.35, 0.92, r.y);
  float sideBox = smoothstep(0.55, 0.96, dot(r, normalize(vec3(0.8, 0.35, 0.45))));
  float rimBox = smoothstep(0.45, 0.94, dot(r, normalize(vec3(-0.85, 0.25, -0.35))));
  return surface * 0.55 + vec3(1.0, 0.98, 0.96) * (topBox * 0.7 + sideBox * 1.25) + accent * (rimBox * 1.35 + 0.16);
}
void main(){
  vec2 p = vec2(uv.x * (uRes.x / max(1.0, uRes.y)), uv.y);
  vec3 ro = vec3(-0.18, 0.34, 3.3);
  vec3 rd = normalize(vec3(p, -1.75));
  if(uInspect.z > 0.0) {
    // Orbit the same world-space surface. Preserve lens framing on narrower viewports.
    ro = vec3(0.0, 0.0, 3.45);
    rd = normalize(vec3(p, -1.75 * uInspect.z * min(1.0,uRes.x/uRes.y)));
    ro.yz *= rot(uInspect.y); rd.yz *= rot(uInspect.y);
    ro.xz *= rot(uInspect.x); rd.xz *= rot(uInspect.x);
  }
  vec3 bg = mix(uSurface * 0.72, uSurface * 1.35 + uAccent * 0.20, clamp(1.0 - length(p - vec2(0.48, 0.08))*0.52, 0.0, 1.0));
  if(uMaterial >= 2.5){
    vec2 axis = uInspect.z > 0.0 ? vec2(0.) : mix(vec2(.47,-.17),vec2(.08,-.32),step(uRes.x,uRes.y*1.05));
    vec2 offset = p-axis;
    float glow = exp(-1.86*dot(offset,offset));
    bg = uSurface*.053 + vec3(.001,.002,.007) + glow*(uAccent*.087+vec3(.003,.009,.018));
  }
  float t = 0.0; bool hit = false;
  for(int i=0;i<84;i++){ float d = mapScene(ro + rd*t); if(d < 0.0018){ hit = true; break; } if(t > 11.5) break; t += d * 0.88; }
  vec3 col = bg;
  if(hit){
    vec3 pos = ro + rd*t;
    vec3 n = calcNormal(pos);
    vec3 l1 = normalize(vec3(2.2, 3.1, 2.4));
    vec3 l2 = normalize(vec3(-2.6, 1.2, 1.6));
    float diff1 = max(dot(n, l1), 0.0);
    float diff2 = max(dot(n, l2), 0.0);
    float sh = softShadow(pos + n*0.012, l1);
    float fres = pow(1.0 - max(dot(n, -rd), 0.0), 3.2);
    vec3 refl = reflect(rd, n);
    vec3 env = studioEnv(refl, uAccent, uSurface);
    bool isFloor = uMaterial < 2.5 && pos.y < -1.30;
    if(isFloor){
      float g = smoothstep(0.0, 0.032, abs(fract(pos.x*1.1)-0.5))*smoothstep(0.0,0.032,abs(fract(pos.z*1.1)-0.5));
      vec3 fBase = mix(uSurface * 0.82, uSurface + uAccent * 0.14, g);
      col = fBase * (0.24 + 0.90*diff1*sh) + env * fres * 0.22;
    } else if (uMaterial > 0.5 && uMaterial < 1.5) {
      // Frosted Dispersion Glass
      vec3 rR = studioEnv(refract(rd, n, 0.68), uAccent, uSurface);
      vec3 rG = studioEnv(refract(rd, n, 0.66), uAccent, uSurface);
      vec3 rB = studioEnv(refract(rd, n, 0.64), uAccent, uSurface);
      vec3 disp = vec3(rR.r, rG.g, rB.b) * 0.85 + uAccent * 0.28;
      float spec = pow(max(dot(n, normalize(l1 - rd)), 0.0), 96.0);
      col = mix(disp, env * 1.15, clamp(0.22 + fres * 0.78, 0.0, 1.0)) + vec3(1.0) * spec * 1.8 + uAccent * fres * 0.65;
    } else if (uMaterial >= 1.5 && uMaterial < 2.5) {
      // Matte Studio Ceramic
      vec3 cBase = mix(vec3(0.86, 0.90, 0.96), uAccent, 0.25);
      float spec = pow(max(dot(n, normalize(l1 - rd)), 0.0), 18.0);
      col = cBase * (0.26 + 0.95*diff1*sh + 0.35*diff2) + vec3(1.0)*spec*0.35 + uAccent*fres*0.25;
    } else if (uMaterial >= 2.5) {
      float cavity = clamp(mapScene(pos+n*.16)/.11,0.0,1.0);
      col = chromeLight(refl,uAccent) * (.82+.18*fres) * (.4+.6*cavity);
      col += (vec3(.17,.25,.36) + .49*uAccent) * fres;
    } else {
      // Anodized Brushed Metal (default)
      float spec = pow(max(dot(n, normalize(l1 - rd)), 0.0), 52.0);
      vec3 mBase = mix(uSurface * 0.55 + uAccent * 0.45, mix(uAccent, vec3(1.0), 0.25), fres);
      col = mBase * (0.22 + 0.88*diff1*sh) + env * (0.36 + 0.42*fres) + uAccent * diff2 * 0.36 + vec3(0.95, 0.98, 1.0)*spec*sh*1.45;
    }
    col = mix(col, bg, 1.0 - exp((uMaterial >= 2.5 ? -.003 : -.024)*t*t));
  }
  col = pow(acesTone(col * 1.12), vec3(0.4545));
  fragColor = vec4(col, 1.0);
}`;

  const shaderStage = (canvas, fragmentSrc, { scale = 2 } = {}) => {
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: false });
    if (!gl) return null;
    const vs = `#version 300 es\nin vec2 p; out vec2 uv; void main(){ uv = p; gl_Position = vec4(p, 0.0, 1.0); }`;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('WebGL2 Shader 编译失败：' + gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragmentSrc));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('WebGL2 Program 链接失败：' + gl.getProgramInfoLog(prog));
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    const locs = new Map();
    const uLoc = name => { if (!locs.has(name)) locs.set(name, gl.getUniformLocation(prog, name)); return locs.get(name); };
    return {
      gl,
      render(seconds = 0, extra = {}) {
        const w = Math.max(2, Math.round((canvas.clientWidth || 1280) * scale));
        const h = Math.max(2, Math.round((canvas.clientHeight || 720) * scale));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        const ut = uLoc('uTime'); if (ut) gl.uniform1f(ut, Number(seconds) || 0);
        const ur = uLoc('uRes'); if (ur) gl.uniform2f(ur, w, h);
        for (const [k, v] of Object.entries(extra)) {
          const l = uLoc(k);
          if (!l) continue;
          if (typeof v === 'number') gl.uniform1f(l, v);
          else if (Array.isArray(v) && v.length === 2) gl.uniform2f(l, v[0], v[1]);
          else if (Array.isArray(v) && v.length === 3) gl.uniform3f(l, v[0], v[1], v[2]);
          else if (Array.isArray(v) && v.length === 4) gl.uniform4f(l, v[0], v[1], v[2], v[3]);
        }
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.finish();
      },
    };
  };

  const deviceShowcase = ({ title = 'Pixeloop', subtitle = '', imageSrc = '', imageSlot = false, badge = '3D VIEW', rotateY = -14, rotateX = 7, glossPos = 45, accent = '#38bdf8' } = {}) => {
    const tf = perspectiveBox({ perspective: 1200, rotateX, rotateY });
    const attr = value => esc(value).replace(/"/g, '&quot;');
    const inner = imageSrc || imageSlot
      ? `<img ${imageSrc ? `src="${attr(imageSrc)}"` : ''} alt="${attr(title)}" style="width:100%;height:100%;object-fit:cover;display:block"/>`
      : `<div style="width:100%;height:100%;padding:28px;display:grid;align-content:space-between;background:radial-gradient(circle at 75% 25%,color-mix(in srgb,${accent} 32%,#081428),#060d1c 74%)">
           <div style="display:flex;justify-content:space-between;align-items:center"><span style="font:700 12px/1 'SF Mono',monospace;letter-spacing:.16em;color:${accent}">${esc(badge)}</span><span style="width:10px;height:10px;border-radius:50%;background:${accent};box-shadow:0 0 12px ${accent}"></span></div>
           <div><div style="font-size:34px;font-weight:850;letter-spacing:-.03em;color:#fff;line-height:1.1">${esc(title)}</div><div style="font-size:15px;color:rgba(226,232,240,.78);margin-top:8px">${esc(subtitle)}</div></div>
           <div style="display:flex;gap:8px"><span style="height:6px;flex:1;border-radius:99px;background:${accent}"></span><span style="height:6px;flex:.5;border-radius:99px;background:rgba(255,255,255,.22)"></span><span style="height:6px;flex:.3;border-radius:99px;background:rgba(255,255,255,.14)"></span></div>
         </div>`;
    return `<div style="position:relative;width:100%;max-width:640px;aspect-ratio:16/10;transform:${tf};transform-style:preserve-3d">
      <div style="position:absolute;inset:0;border-radius:20px;overflow:hidden;border:1.5px solid color-mix(in srgb,${accent} 48%,rgba(255,255,255,.22));background:#070e1d;box-shadow:0 34px 70px rgba(0,0,0,.62),0 0 42px color-mix(in srgb,${accent} 24%,transparent)">
        <div style="display:flex;align-items:center;gap:6px;padding:10px 14px;background:rgba(15,23,42,.92);border-bottom:1px solid rgba(255,255,255,.08)">
          <i style="width:9px;height:9px;border-radius:50%;background:#ff5f57;display:block"></i><i style="width:9px;height:9px;border-radius:50%;background:#febc2e;display:block"></i><i style="width:9px;height:9px;border-radius:50%;background:#28c840;display:block"></i>
          <span style="margin-left:8px;font:600 11px/1 'SF Mono',monospace;color:rgba(203,213,225,.75)">${esc(badge)}</span>
        </div>
        <div style="position:relative;height:calc(100% - 30px)">${inner}
          <div data-px-gloss style="position:absolute;inset:0;pointer-events:none;--gloss-pos:${glossPos}%;background:linear-gradient(118deg,transparent calc(var(--gloss-pos) - 18%),rgba(255,255,255,.16) var(--gloss-pos),transparent calc(var(--gloss-pos) + 18%))"></div>
        </div>
      </div>
      <div style="position:absolute;left:8%;right:8%;bottom:-24px;height:22px;border-radius:50%;background:radial-gradient(ellipse at center,rgba(0,0,0,.56),transparent 72%);filter:blur(6px)"></div>
    </div>`;
  };

  const isoBars = ({ items = [], progress = 1, accent = '#38bdf8', width = 960, height = 520 } = {}) => {
    const n = Math.max(1, items.length);
    const maxVal = Math.max(1, ...items.map(i => Number(i.value) || 0));
    const maxH = height * 0.56;
    const dx = Math.min(72, (width * 0.62) / (n + 0.6));
    const dy = dx * 0.42;
    const baseX = width * 0.18;
    const baseY = height * 0.78;
    const gap = (width * 0.68) / n;
    const parts = [];
    // Subtle isometric grid base
    parts.push(`<polygon points="${(baseX - 50).toFixed(1)},${(baseY + 28).toFixed(1)} ${(baseX + gap * n + 20).toFixed(1)},${(baseY + 28).toFixed(1)} ${(baseX + gap * n + 75).toFixed(1)},${(baseY - 14).toFixed(1)} ${(baseX + 5).toFixed(1)},${(baseY - 14).toFixed(1)}" fill="rgba(148,163,184,0.08)" stroke="rgba(148,163,184,0.22)" stroke-width="1.2"/>`);
    items.forEach((item, idx) => {
      const localP = kit.ease.outCubic(kit.clamp((progress - idx * 0.08) / Math.max(0.25, 1 - n * 0.06), 0, 1));
      const h = Math.max(14, ((Number(item.value) || 0) / maxVal) * maxH * localP);
      const cx = baseX + gap * (idx + 0.48);
      const cy = baseY;
      const w2 = dx * 0.52;
      // Floor shadow
      parts.push(`<ellipse cx="${(cx + w2 * 0.35).toFixed(1)}" cy="${(cy + 14).toFixed(1)}" rx="${(w2 * 1.15).toFixed(1)}" ry="${(dy * 0.55).toFixed(1)}" fill="rgba(0,0,0,0.38)"/>`);
      // Left face
      parts.push(`<polygon points="${(cx - w2).toFixed(1)},${cy.toFixed(1)} ${cx.toFixed(1)},${(cy + dy * 0.55).toFixed(1)} ${cx.toFixed(1)},${(cy + dy * 0.55 - h).toFixed(1)} ${(cx - w2).toFixed(1)},${(cy - h).toFixed(1)}" fill="${accent}" fill-opacity="0.72"/>`);
      // Right darker face
      parts.push(`<polygon points="${cx.toFixed(1)},${(cy + dy * 0.55).toFixed(1)} ${(cx + w2).toFixed(1)},${cy.toFixed(1)} ${(cx + w2).toFixed(1)},${(cy - h).toFixed(1)} ${cx.toFixed(1)},${(cy + dy * 0.55 - h).toFixed(1)}" fill="${accent}" fill-opacity="0.44"/>`);
      // Top bright face
      parts.push(`<polygon points="${cx.toFixed(1)},${(cy - h - dy * 0.55).toFixed(1)} ${(cx + w2).toFixed(1)},${(cy - h).toFixed(1)} ${cx.toFixed(1)},${(cy - h + dy * 0.55).toFixed(1)} ${(cx - w2).toFixed(1)},${(cy - h).toFixed(1)}" fill="${accent}" stroke="rgba(255,255,255,0.55)" stroke-width="1.2"/>`);
      // Value & label
      const valText = `${item.value}${item.unit ?? ''}`;
      parts.push(`<text x="${cx.toFixed(1)}" y="${(cy - h - dy * 0.85).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-size="24" font-weight="800" font-family="-apple-system,PingFang SC,sans-serif">${esc(valText)}</text>`);
      parts.push(`<text x="${cx.toFixed(1)}" y="${(cy + dy * 1.55).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="20" font-weight="600" font-family="-apple-system,PingFang SC,sans-serif">${esc(item.label)}</text>`);
    });
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  };

  const archStack = ({ layers = [], progress = 1, accent = '#38bdf8', width = 960, height = 540 } = {}) => {
    const n = Math.max(1, layers.length);
    const cx = width * 0.42;
    const rx = Math.min(240, width * 0.25);
    const ry = rx * 0.34;
    const spread = Math.min(92, (height * 0.62) / Math.max(1, n - 1));
    const bottomY = height * 0.82;
    const parts = [];
    // Vertical data beam through stack center
    const topY = bottomY - spread * (n - 1) - 18;
    parts.push(`<line x1="${cx}" y1="${bottomY + 12}" x2="${cx}" y2="${topY}" stroke="${accent}" stroke-width="3" stroke-dasharray="8 6" stroke-opacity="0.65"/>`);
    // Render bottom-to-top so upper layers overlap naturally
    layers.forEach((layer, idx) => {
      const rev = n - 1 - idx;
      const p = kit.ease.outCubic(kit.clamp((progress - idx * 0.1) / 0.55, 0, 1));
      const y = bottomY - idx * spread * p;
      const thick = 16;
      const alpha = (0.14 + (idx / Math.max(1, n)) * 0.22).toFixed(2);
      // Isometric extruded glass slab
      const ptsTop = `${cx},${y - ry} ${cx + rx},${y} ${cx},${y + ry} ${cx - rx},${y}`;
      const ptsLeft = `${cx - rx},${y} ${cx},${y + ry} ${cx},${y + ry + thick} ${cx - rx},${y + thick}`;
      const ptsRight = `${cx},${y + ry} ${cx + rx},${y} ${cx + rx},${y + thick} ${cx},${y + ry + thick}`;
      parts.push(`<g opacity="${p.toFixed(3)}">`);
      parts.push(`<polygon points="${ptsLeft}" fill="${accent}" fill-opacity="0.32"/>`);
      parts.push(`<polygon points="${ptsRight}" fill="${accent}" fill-opacity="0.18"/>`);
      parts.push(`<polygon points="${ptsTop}" fill="${accent}" fill-opacity="${alpha}" stroke="${accent}" stroke-width="2" stroke-opacity="${idx === n - 1 ? 0.95 : 0.55}"/>`);
      parts.push(`<text x="${cx}" y="${y + 7}" text-anchor="middle" fill="#ffffff" font-size="22" font-weight="800" font-family="-apple-system,PingFang SC,sans-serif">${esc(layer.label)}</text>`);
      // Right callout connector + description
      const lx = cx + rx + 26;
      parts.push(`<line x1="${cx + rx + 4}" y1="${y}" x2="${lx + 18}" y2="${y}" stroke="${accent}" stroke-width="1.6" stroke-opacity="0.7"/>`);
      parts.push(`<circle cx="${lx + 20}" cy="${y}" r="4.5" fill="${accent}"/>`);
      parts.push(`<text x="${lx + 34}" y="${y - 2}" fill="#f8fafc" font-size="21" font-weight="750" font-family="-apple-system,PingFang SC,sans-serif">${esc(`0${n - rev} · ${layer.label}`)}</text>`);
      if (layer.sub) {
        parts.push(`<text x="${lx + 34}" y="${y + 22}" fill="#94a3b8" font-size="16" font-weight="500" font-family="-apple-system,PingFang SC,sans-serif">${esc(layer.sub)}</text>`);
      }
      parts.push(`</g>`);
    });
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  };

  const { parseGlb, multiply4: mul4, normalTransform, identity } = glb;

  // Model-space viewing direction excludes zoom, translation and lighting.
  const renderedViews = new WeakMap();
  const modelViewAxis = canvas => renderedViews.get(canvas)?.slice();

  // WebGL2 studio stage for static GLB scenes.
  const glbStage = (canvas, { scale = 2, builtin = true } = {}) => {
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: true });
    if (!gl) return null;
    const vs = `#version 300 es
      in vec3 aPos; in vec3 aNorm; in vec2 aUv;
      uniform mat4 uMvp; uniform mat4 uModel; uniform mat3 uNormalMatrix;
      out vec3 vWorldPos; out vec3 vNorm; out vec2 vUv;
      void main(){
        vec4 wp = uModel * vec4(aPos, 1.0);
        vWorldPos = wp.xyz;
        vNorm = uNormalMatrix * aNorm;
        vUv = aUv;
        gl_Position = uMvp * vec4(aPos, 1.0);
      }`;
    const fs = `#version 300 es
      precision highp float;
      in vec3 vWorldPos; in vec3 vNorm; in vec2 vUv; out vec4 fragColor;
      uniform vec3 uCamPos; uniform vec3 uBaseColor; uniform vec3 uAccent; uniform float uPulse;
      uniform float uMetallic; uniform float uRoughness; uniform float uLightAngle;
      uniform sampler2D uBaseTex; uniform float uHasTex;
      uniform float uOpacity; uniform float uAlphaCutoff; uniform bool uDoubleSided;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
      // Procedural dual-softbox studio HDRI environment map (IBL)
      vec3 studioIBL(vec3 R, vec3 accent, float rough){
        float softbox1 = smoothstep(0.55 - rough * 0.35, 0.96, dot(R, normalize(vec3(0.45, 0.85, 0.32))));
        float softbox2 = smoothstep(0.62 - rough * 0.3, 0.97, dot(R, normalize(vec3(-0.78, 0.42, 0.45))));
        float horizon = exp(-abs(R.y) * (5.5 - rough * 3.2));
        vec3 sky = mix(vec3(0.03, 0.05, 0.10), vec3(0.18, 0.25, 0.38), smoothstep(-0.3, 0.85, R.y));
        vec3 floorBounce = vec3(0.06, 0.09, 0.14) * smoothstep(0.0, -0.7, R.y);
        return sky + floorBounce + vec3(1.15, 1.18, 1.24) * softbox1 * (1.15 - rough * 0.65)
             + mix(vec3(0.9, 0.95, 1.0), accent, 0.55) * softbox2 * (0.95 - rough * 0.5)
             + accent * horizon * 0.38;
      }
      const float PI = 3.14159265359;
      float D_GGX(float NdotH, float rough){
        float a = rough * rough;
        float a2 = a * a;
        float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
        return a2 / max(PI * d * d, 0.0001);
      }
      float G_SchlickGGX(float NdotV, float rough){
        float r = rough + 1.0;
        float k = (r * r) / 8.0;
        return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
      }
      float G_Smith(float NdotV, float NdotL, float rough){
        return G_SchlickGGX(NdotV, rough) * G_SchlickGGX(NdotL, rough);
      }
      vec3 F_Schlick(float cosTheta, vec3 F0){
        return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
      }
      vec3 F_SchlickRoughness(float cosTheta, vec3 F0, float rough){
        return F0 + (max(vec3(1.0 - rough), F0) - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
      }
      vec3 cookTorrance(vec3 N, vec3 V, vec3 L, vec3 radiance, vec3 albedo, vec3 F0, float metallic, float rough){
        vec3 H = normalize(V + L);
        float NdotL = max(dot(N, L), 0.0);
        float NdotV = max(dot(N, V), 0.001);
        float NdotH = max(dot(N, H), 0.0);
        float HdotV = max(dot(H, V), 0.0);
        float D = D_GGX(NdotH, rough);
        float G = G_Smith(NdotV, NdotL, rough);
        vec3 F = F_Schlick(HdotV, F0);
        vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001);
        vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
        return (kD * albedo / PI + spec) * radiance * NdotL;
      }
      void main(){
        vec3 N = length(vNorm) > 0.0 ? normalize(vNorm) : vec3(0.0, 0.0, 1.0);
        if (uDoubleSided && !gl_FrontFacing) N = -N;
        vec3 V = normalize(uCamPos - vWorldPos);
        vec3 L1 = normalize(vec3(cos(uLightAngle)*2.4, 2.8, sin(uLightAngle)*2.4 + 1.5));
        vec3 L2 = normalize(vec3(-2.4, 1.1, 1.6));
        vec3 L3 = normalize(vec3(0.0, -1.2, -2.5));
        vec4 texel = uHasTex > 0.5 ? texture(uBaseTex, vUv) : vec4(1.0);
        if (texel.a * uOpacity < uAlphaCutoff) discard;
        vec3 albedo = uBaseColor * pow(texel.rgb, vec3(2.2));
        vec3 F0 = mix(vec3(0.04), albedo, uMetallic);
        float rough = clamp(uRoughness, 0.05, 0.96);
        float NdotV = max(dot(N, V), 0.001);
        // True Cook-Torrance GGX PBR 3-point studio rig (Warm Key + Cool Fill + Accent Rim)
        vec3 Lo = cookTorrance(N, V, L1, vec3(2.85, 2.78, 2.68), albedo, F0, uMetallic, rough)
                + cookTorrance(N, V, L2, mix(vec3(0.95, 1.05, 1.22), uAccent * 1.4, 0.25), albedo, F0, uMetallic, rough)
                + cookTorrance(N, V, L3, uAccent * 0.95, albedo, F0, uMetallic, rough);
        // Studio IBL environment + subtle clearcoat specular & height-based ground AO
        vec3 R = reflect(-V, N);
        vec3 F_ibl = F_SchlickRoughness(NdotV, F0, rough);
        vec3 env = studioIBL(R, uAccent, rough);
        float groundAO = mix(0.68, 1.0, smoothstep(-1.15, 0.35, vWorldPos.y));
        vec3 kD_ibl = (vec3(1.0) - F_ibl) * (1.0 - uMetallic);
        vec3 ambient = (kD_ibl * albedo * 0.36 + F_ibl * env * (1.08 - rough * 0.55)) * groundAO;
        // Subtle clearcoat grazing sheen for luxury hardware finishes
        float coat = pow(1.0 - NdotV, 4.2) * (1.0 - rough * 0.7);
        vec3 col = ambient + Lo + uAccent * coat * 0.32;
        if (uPulse >= 0.) {
          // A moving strip light gives metallic edges a readable profile at shallow angles.
          float streak = pow(max(dot(R,normalize(vec3(-.6,.5,-.7))),0.),14.);
          float edge = pow(1.0-NdotV,2.8);
          float facing = clamp(-N.y + .2,0.,1.);
          vec3 strip = mix(vec3(.32,.72,1.),uAccent,.4);
          col = .67 * col + strip * (.32 * edge + .14 * facing + .45 * streak);
          col += uPulse * strip * (.10 + .7 * edge + .32 * facing + 1.8 * max(0.,albedo.g-albedo.r));
        }
        col = pow(aces(col * 1.08), vec3(0.4545));
        fragColor = vec4(col, 1.0);
      }`;
    const requireResource = (value, label) => {
      if (!value) throw new Error(`WebGL2 无法创建 ${label}；请尝试尺寸更小的模型。`);
      return value;
    };
    const prog = requireResource(gl.createProgram(), 'GLB 渲染程序');
    const shaders = [];
    try {
      for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const shader = requireResource(gl.createShader(type), '模型着色器');
        shaders.push(shader);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`GLB 着色器无法编译：${gl.getShaderInfoLog(shader)}`);
        gl.attachShader(prog, shader);
      }
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`GLB 着色器无法链接：${gl.getProgramInfoLog(prog)}`);
      for (const shader of shaders) gl.detachShader(prog, shader);
    } catch (error) {
      gl.deleteProgram(prog);
      throw error;
    } finally {
      for (const shader of shaders) gl.deleteShader(shader);
    }
    const aPos = gl.getAttribLocation(prog, 'aPos');
    const aNorm = gl.getAttribLocation(prog, 'aNorm');
    const aUv = gl.getAttribLocation(prog, 'aUv');
    const uMvp = gl.getUniformLocation(prog, 'uMvp');
    const uModel = gl.getUniformLocation(prog, 'uModel');
    const uNormalMatrix = gl.getUniformLocation(prog, 'uNormalMatrix');
    const uCamPos = gl.getUniformLocation(prog, 'uCamPos');
    const uPulse = gl.getUniformLocation(prog, 'uPulse');
    const uBaseColor = gl.getUniformLocation(prog, 'uBaseColor');
    const uAccent = gl.getUniformLocation(prog, 'uAccent');
    const uMetallic = gl.getUniformLocation(prog, 'uMetallic');
    const uRoughness = gl.getUniformLocation(prog, 'uRoughness');
    const uLightAngle = gl.getUniformLocation(prog, 'uLightAngle');
    const uBaseTex = gl.getUniformLocation(prog, 'uBaseTex');
    const uHasTex = gl.getUniformLocation(prog, 'uHasTex');
    const uOpacity = gl.getUniformLocation(prog, 'uOpacity');
    const uAlphaCutoff = gl.getUniformLocation(prog, 'uAlphaCutoff');
    const uDoubleSided = gl.getUniformLocation(prog, 'uDoubleSided');

    const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2), nf = 1 / (n - f); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]; };
    const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; };
    const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; };
    const trans = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
    const scaleM = s => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];

    let active = null, pending = null, loadError = null, assetRequested = false, disposed = false;
    const checkGl = () => {
      if (gl.isContextLost()) throw new Error('WebGL2 模型画布已失效；请重新加载预览。');
      const error = gl.getError();
      if (error !== gl.NO_ERROR) throw new Error(`WebGL2 无法上传模型资源（${error}）；请检查模型和纹理尺寸。`);
    };
    const releaseModel = model => {
      if (!model || model.released) return;
      model.released = true;
      for (const { vao, buffers } of model.geometry.values()) {
        gl.deleteVertexArray(vao);
        for (const buffer of buffers) gl.deleteBuffer(buffer);
      }
      for (const texture of model.textures.values()) gl.deleteTexture(texture);
    };
    const cancelPending = () => {
      pending?.controller.abort();
      releaseModel(pending?.model);
      pending = null;
    };
    const uploadTexture = async (model, img, signal) => {
      let bitmap;
      try {
        bitmap = await createImageBitmap(new Blob([img.bytes], { type: img.mimeType }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        signal.throwIfAborted();
        const tex = requireResource(gl.createTexture(), '模型纹理');
        model.textures.set(img, tex);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        if (img.minFilter >= 9984) gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, img.minFilter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, img.magFilter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, img.wrapS);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, img.wrapT);
        checkGl();
      } catch (error) {
        signal.throwIfAborted();
        throw new Error(`无法加载基础颜色纹理；请重新嵌入可用的 PNG/JPEG 图像。${error.message}`);
      } finally {
        bitmap?.close?.();
        if (!signal.aborted) gl.bindTexture(gl.TEXTURE_2D, null);
      }
    };

    const prepareModel = ({ center, scale, primitives, halfExtents }) => {
      const model = { center, scale, halfExtents, geometry: new Map(), textures: new Map(), instances: [] };
      try {
        primitives.forEach((pr, idx) => {
          let mesh = model.geometry.get(pr.pos);
          if (!mesh) {
            const vao = requireResource(gl.createVertexArray(), '模型顶点对象');
            mesh = { vao, buffers: [], idxType: null, count: pr.pos.length / 3 };
            model.geometry.set(pr.pos, mesh);
            gl.bindVertexArray(vao);
            const buf = (target, values) => {
              const buffer = requireResource(gl.createBuffer(), '模型顶点缓冲');
              mesh.buffers.push(buffer);
              gl.bindBuffer(target, buffer);
              gl.bufferData(target, values, gl.STATIC_DRAW);
            };
            const attribute = (loc, components, values) => {
              if (loc < 0 || !values) return;
              buf(gl.ARRAY_BUFFER, values);
              gl.enableVertexAttribArray(loc);
              gl.vertexAttribPointer(loc, components, gl.FLOAT, false, 0, 0);
            };
            attribute(aPos, 3, pr.pos);
            attribute(aNorm, 3, pr.normals);
            attribute(aUv, 2, pr.uvs);
            if (pr.indices) {
              buf(gl.ELEMENT_ARRAY_BUFFER, pr.indices);
              mesh.idxType = pr.indices instanceof Uint32Array ? gl.UNSIGNED_INT : pr.indices instanceof Uint16Array ? gl.UNSIGNED_SHORT : gl.UNSIGNED_BYTE;
              mesh.count = pr.indices.length;
            }
          }
          const c = pr.centroid ?? center;
          let dir = c.map((value, i) => value * scale - center[i] * scale);
          let length = Math.hypot(...dir);
          if (length < 1e-4) { dir = [Math.cos(idx * 2.1), idx % 2 ? 0.5 : -0.5, Math.sin(idx * 2.1)]; length = Math.hypot(...dir); }
          model.instances.push({ mesh, primitive: pr, explodeDir: dir.map(n => n / length) });
        });
        checkGl();
        return model;
      } catch (error) {
        releaseModel(model);
        throw error;
      } finally {
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      }
    };

    const load = async open => {
      if (disposed) throw new Error('GLB 舞台已关闭。');
      assetRequested = true;
      loadError = null;
      cancelPending();
      releaseModel(active);
      active = null;
      const job = { controller: new AbortController(), model: null };
      pending = job;
      const { signal } = job.controller;
      try {
        const buffer = await open(signal);
        signal.throwIfAborted();
        const model = job.model = prepareModel(parseGlb(buffer));
        for (const { primitive: { baseColorImage } } of model.instances) {
          if (baseColorImage && !model.textures.has(baseColorImage)) await uploadTexture(model, baseColorImage, signal);
          signal.throwIfAborted();
        }
        active = model;
      } catch (error) {
        releaseModel(job.model);
        if (!signal.aborted) loadError = error;
        throw error;
      } finally {
        if (pending === job) pending = null;
      }
    };

    // Built-in studio preview is only used when no asset has been requested.
    const createBuiltinCrystal = () => {
      const v = [0,1.25,0, 0.95,0,0, 0,0,0.95, -0.95,0,0, 0,0,-0.95, 0,-1.25,0];
      const f = [0,1,2, 0,2,3, 0,3,4, 0,4,1, 5,2,1, 5,3,2, 5,4,3, 5,1,4];
      const pos = [], normals = [];
      for (let i = 0; i < f.length; i += 3) {
        const a = v.slice(f[i] * 3, f[i] * 3 + 3), b = v.slice(f[i + 1] * 3, f[i + 1] * 3 + 3), c = v.slice(f[i + 2] * 3, f[i + 2] * 3 + 3);
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
        pos.push(...a, ...c, ...b);
        normals.push(-nx,-ny,-nz, -nx,-ny,-nz, -nx,-ny,-nz);
      }
      return prepareModel({ center: [0, 0, 0], scale: 0.78, primitives: [{
        pos: new Float32Array(pos), normals: new Float32Array(normals),
        baseColor: [0.52, 0.82, 0.98], metallic: 0.78, roughness: 0.18,
      }] });
    };
    // The builtin is a single non-indexed mesh. Only exploded frames need
    // per-face transforms; share the original VAO and both buffers on every seek.
    const crystalFacets = ({ mesh, primitive }) => {
      const { pos } = primitive;
      return Array.from({ length: mesh.count / 3 }, (_, i) => {
        const j = i * 9;
        const dir = [0, 1, 2].map(k => pos[j + k] + pos[j + 3 + k] + pos[j + 6 + k]);
        const length = Math.hypot(...dir);
        return { mesh, primitive, first: i * 3, count: 3, explodeDir: dir.map(n => n / length) };
      });
    };
    const onPageHide = event => { if (!event.persisted) dispose(); };
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      renderedViews.delete(canvas);
      cancelPending();
      releaseModel(active);
      active = null;
      gl.useProgram(null);
      gl.deleteProgram(prog);
      window.removeEventListener?.('pagehide', onPageHide);
    };
    window.addEventListener?.('pagehide', onPageHide);

    return {
      gl,
      dispose,
      loadUrl: url => load(async signal => {
        let res;
        try { res = await fetch(url, { signal }); }
        catch (error) {
          signal.throwIfAborted();
          throw new Error(`无法读取 3D 模型文件，请检查素材路径：${error.message}`);
        }
        if (!res.ok) throw new Error(`无法读取 3D 模型文件（HTTP ${res.status}）；请重新导入 .glb 素材。`);
        return res.arrayBuffer();
      }),
      loadBuffer: buffer => load(() => buffer),
      get halfExtents() { return active?.halfExtents?.slice(); },
      render({ lift = 0, bank = 0, tilt = 0, offsetY = 0, pulse = -1, yaw = 0.6, pitch = 0.28, zoom = 1, offsetX = 0.55, lightAngle = 0.8, explode = 0, accent = '#38bdf8', surface = '#050916', transparent = false } = {}) {
        if (disposed) return;
        renderedViews.delete(canvas);
        if (gl.isContextLost()) throw new Error('WebGL2 模型画布已失效；请重新加载预览。');
        const w = Math.max(2, Math.round((canvas.clientWidth || 1280) * scale));
        const h = Math.max(2, Math.round((canvas.clientHeight || 720) * scale));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        gl.viewport(0, 0, w, h);
        gl.enable(gl.DEPTH_TEST);
        const bg = hexToVec3(surface);
        gl.clearColor(transparent ? 0 : bg[0], transparent ? 0 : bg[1], transparent ? 0 : bg[2], transparent ? 0 : 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        if (loadError) throw loadError;
        if (!active && builtin && !assetRequested) active = createBuiltinCrystal();
        if (!active) return;
        const dist = 4.1 / Math.max(0.35, zoom);
        const proj = persp(0.68, w / Math.max(1, h), 0.1, 40);
        const viewM = trans(offsetX, offsetY, -dist);
        const c = Math.cos(bank), s = Math.sin(bank);
        const rotZ = [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1];
        const body = mul4(rotZ, mul4(rotX(tilt), rotY(yaw)));
        const rotation = mul4(rotX(pitch), mul4(trans(0,lift,0), body));
        const fit = mul4(scaleM(active.scale), trans(...active.center.map(n => -n)));
        const viewProjection = mul4(proj, viewM);
        gl.useProgram(prog);
        gl.uniform3f(uCamPos, -offsetX, 0.2 - offsetY, dist);
        gl.uniform1f(uPulse, pulse);
        const ac = hexToVec3(accent);
        gl.uniform3f(uAccent, ac[0], ac[1], ac[2]);
        gl.uniform1f(uLightAngle, lightAngle);
        gl.uniform1i(uBaseTex, 0);
        gl.activeTexture(gl.TEXTURE0);
        const expDist = Math.max(0, Math.min(2.5, Number(explode) || 0));
        const instances = !assetRequested && expDist > 0
          ? (active.facets ??= crystalFacets(active.instances[0])) : active.instances;
        for (const { mesh, primitive, explodeDir, first = 0, count = mesh.count } of instances) {
          const offset = trans(...explodeDir.map(n => n * expDist));
          const model = mul4(rotation, mul4(offset, mul4(fit, primitive.modelMatrix ?? identity)));
          const normal = normalTransform(model);
          if (!normal) continue;
          gl.uniformMatrix4fv(uMvp, false, mul4(viewProjection, model));
          gl.uniformMatrix4fv(uModel, false, model);
          gl.uniformMatrix3fv(uNormalMatrix, false, normal.matrix);
          gl.frontFace(normal.mirrored ? gl.CW : gl.CCW);
          gl.bindVertexArray(mesh.vao);
          gl.uniform3f(uBaseColor, ...primitive.baseColor);
          gl.uniform1f(uMetallic, primitive.metallic);
          gl.uniform1f(uRoughness, primitive.roughness);
          gl.uniform1f(uOpacity, primitive.opacity ?? 1);
          gl.uniform1f(uAlphaCutoff, primitive.alphaCutoff ?? -1);
          gl.uniform1i(uDoubleSided, primitive.doubleSided ? 1 : 0);
          const texture = active.textures.get(primitive.baseColorImage);
          gl.bindTexture(gl.TEXTURE_2D, texture ?? null);
          gl.uniform1f(uHasTex, texture ? 1 : 0);
          if (mesh.idxType !== null) gl.drawElements(gl.TRIANGLES, mesh.count, mesh.idxType, 0);
          else gl.drawArrays(gl.TRIANGLES, first, count);
        }
        gl.bindVertexArray(null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.frontFace(gl.CCW);
        gl.finish();
        renderedViews.set(canvas, [rotation[2], rotation[6], rotation[10]]);
      },
    };
  };

  // WebGL2 parallax occlusion mapping with depth-derived normals and relighting.
  const depthStage = (canvas, { scale = 2 } = {}) => {
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: false });
    if (!gl) return null;
    const vs = `#version 300 es\nin vec2 p; out vec2 vUv; void main(){ vUv = vec2(p.x*0.5+0.5, 0.5-p.y*0.5); gl_Position = vec4(p,0.0,1.0); }`;
    const fs = `#version 300 es
      precision highp float;
      in vec2 vUv; out vec4 fragColor;
      uniform sampler2D uColor; uniform sampler2D uDepth;
      uniform vec2 uParallax; uniform vec3 uLightPos; uniform vec3 uLightColor;
      uniform float uDepthScale; uniform float uSpecular;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
      float sampleDepth(vec2 uv){ return texture(uDepth, clamp(uv, 0.002, 0.998)).r; }
      void main(){
        // 32-step Parallax Occlusion Mapping with subtle overscan to prevent border reveal
        vec2 uv = (vUv - 0.5) * 0.94 + 0.5;
        vec2 delta = uParallax * uDepthScale / 32.0;
        vec2 curUv = uv + uParallax * uDepthScale * 0.45;
        float curLayer = 1.0;
        float d = sampleDepth(curUv);
        for(int i=0;i<32;i++){
          if(curLayer <= d) break;
          curUv -= delta;
          curLayer -= 1.0 / 32.0;
          d = sampleDepth(curUv);
        }
        vec2 finalUv = clamp(curUv, 0.002, 0.998);
        vec3 albedo = texture(uColor, finalUv).rgb;
        float z = sampleDepth(finalUv);
        // Derive smooth 3D surface normal via Sobel filter on depth map
        float eps = 0.0035;
        float dL = sampleDepth(finalUv - vec2(eps, 0.0));
        float dR = sampleDepth(finalUv + vec2(eps, 0.0));
        float dD = sampleDepth(finalUv + vec2(0.0, eps));
        float dU = sampleDepth(finalUv - vec2(0.0, eps));
        vec3 N = normalize(vec3((dL - dR) * 3.8, (dD - dU) * 3.8, 0.55));
        vec3 pos = vec3(finalUv.x * 2.0 - 1.0, 1.0 - finalUv.y * 2.0, z * 0.85);
        vec3 V = normalize(vec3(uParallax * 0.8, 1.8) - pos);
        vec3 Lvec = uLightPos - pos;
        float dist = length(Lvec);
        vec3 L = Lvec / max(0.001, dist);
        float atten = 1.0 / (1.0 + 0.35 * dist * dist);
        float diff = max(dot(N, L), 0.0);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 42.0) * uSpecular;
        float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * z;
        vec3 lit = albedo * (0.38 + 0.92 * diff * atten) + uLightColor * (spec * atten * 0.85 + rim * 0.32);
        fragColor = vec4(pow(aces(lit * 1.08), vec3(0.4545)), 1.0);
      }`;
    const compile = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    const makeTex = unit => {
      const tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return tex;
    };
    const colorTex = makeTex(0);
    const depthTex = makeTex(1);
    const uploadSource = (tex, unit, source) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    };
    const loadImg = url => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('无法加载深度视差贴图：' + url));
      img.src = url;
    });
    return {
      gl,
      async loadMaps({ colorUrl, depthUrl }) {
        const [cImg, dImg] = await Promise.all([loadImg(colorUrl), loadImg(depthUrl)]);
        uploadSource(colorTex, 0, cImg);
        uploadSource(depthTex, 1, dImg);
      },
      setSources({ colorSource, depthSource }) {
        if (colorSource) uploadSource(colorTex, 0, colorSource);
        if (depthSource) uploadSource(depthTex, 1, depthSource);
      },
      render({ px = 0, py = 0, lightX = 0.5, lightY = 0.6, lightZ = 1.4, lightColor = '#38bdf8', depthScale = 0.055, specular = 0.75 } = {}) {
        const w = Math.max(2, Math.round((canvas.clientWidth || 1280) * scale));
        const h = Math.max(2, Math.round((canvas.clientHeight || 720) * scale));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        gl.viewport(0, 0, w, h);
        gl.useProgram(prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, colorTex);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, depthTex);
        gl.uniform1i(gl.getUniformLocation(prog, 'uColor'), 0);
        gl.uniform1i(gl.getUniformLocation(prog, 'uDepth'), 1);
        gl.uniform2f(gl.getUniformLocation(prog, 'uParallax'), px, py);
        gl.uniform3f(gl.getUniformLocation(prog, 'uLightPos'), lightX, lightY, lightZ);
        const lc = hexToVec3(lightColor);
        gl.uniform3f(gl.getUniformLocation(prog, 'uLightColor'), lc[0], lc[1], lc[2]);
        gl.uniform1f(gl.getUniformLocation(prog, 'uDepthScale'), depthScale);
        gl.uniform1f(gl.getUniformLocation(prog, 'uSpecular'), specular);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.finish();
      },
    };
  };

  // Sample from the absolute frame. A seek and a sequential render must give the same pose.
  const bouncePose = ({ frame, fps, totalFrames, aspect, halfExtents, yawStart, yawEnd, zoom, pitch: basePitch, bounce }) => {
    const { bpm, firstImpact, rebound } = bounce;
    const beat = 60 / bpm, t = frame / fps, u = frame / Math.max(1, totalFrames - 1);
    // Round each impact from the original clock to avoid fractional-frame drift.
    const at = i => Math.ceil((firstImpact + i * beat) * fps - .5 - 1e-8);
    const upcoming = Math.max(0, Math.floor((t - firstImpact) / beat + .5 / (beat * fps) + 1e-8) + 1);
    const last = upcoming - 1;
    const since = last < 0 ? Infinity : (frame - at(last)) / fps;
    const flight = Math.min(.68, beat * (rebound ? .58 : .82));
    const recoil = Math.max(1, Math.round(Math.min(.267, beat * .22) * fps)) / fps;
    const arc = x => x > 0 && x < 1 ? 4 * x * (1 - x) : 0;
    const jump = at(upcoming) < totalFrames ? arc(1 - (at(upcoming) - frame) / (fps * flight)) : 0;
    const echo = rebound && last >= 0 && at(last) + Math.round(recoil * fps) < totalFrames ? arc(since / recoil) : 0;
    const index = echo ? last : upcoming;
    const flash = age => age < 0 ? 0 : Math.exp(-age * 9);
    const pulse = flash(since) + (rebound ? .42 * flash(since - recoil) : 0);
    const strength = .8 + .2 * Math.sin(u * Math.PI);
    const pace = Math.min(1, .95 * beat);
    const lift = (.52 * jump + .085 * echo) * strength * pace;
    const bank = Math.cos(index * Math.PI) * (.20 * jump - .046 * echo) * pace;
    const tilt = .32 * jump * Math.sin(index * 1.9 + 1.4) * pace;
    const yaw = yawStart + (yawEnd - yawStart) * u + .16 * jump * Math.sin(index * 1.5);
    const pitch = kit.clamp(basePitch + .13 + .25 * Math.cos(u * 2 * Math.PI), .14, .99);
    // Fit the projected corners, including foreshortening, without stretching the mesh.
    const [hx,hy,hz] = halfExtents ?? [.55,.55,.55];
    const offsetY = -.115 + .115 * Math.pow(u,4);
    const focal = 1 / Math.tan(.34);
    const rotate = (x,y,a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
    let distance = 4.1 / (zoom * (1.43 + .25 * u));
    for (const X of [-hx,hx]) for (const Y of [-hy,hy]) for (const Z of [-hz,hz]) {
      let [x,z] = rotate(X,Z,-yaw), y = Y;
      [y,z] = rotate(y,z,tilt);
      [x,y] = rotate(x,y,bank);
      [y,z] = rotate(y + lift,z,pitch);
      distance = Math.max(distance, z + focal * Math.max(Math.abs(x) / aspect, Math.abs(y + offsetY)) / .91);
    }
    return { yaw, pitch, tilt, bank, lift, offsetY, offsetX: 0, lightAngle: -.8 + 3.8 * u, pulse,
      zoom: 4.1 / distance, distance, focal, floorY: -hy, since, beat, radius: Math.hypot(hx,hz) };
  };

  const drawContactPlane = (canvas, pose, accent) => {
    const { pitch, distance, focal, floorY, offsetY, radius, lift, since, beat, pulse } = pose;
    const { width: w, height: h } = canvas;
    const ctx = canvas.getContext('2d');
    const c = Math.cos(pitch), s = Math.sin(pitch);
    const project = (x,z) => {
      const k = .5 * h * focal / Math.max(.01, distance - (s * floorY + c * z));
      return [w / 2 + x * k, h / 2 - (c * floorY - s * z + offsetY) * k];
    };
    const [cx,cy] = project(0,0);
    const r = Math.max(.16*h,project(radius,0)[0]-cx);
    const spread = Math.max(.12,(project(0,.1)[1]-project(0,-.1)[1]) * 5 * radius / r);
    ctx.save();
    ctx.fillStyle = '#03060d';
    ctx.fillRect(0,0,w,h);
    function glow(x,y,rx,ry,color,alpha) {
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(rx,ry);
      const g = ctx.createRadialGradient(0,0,0,0,0,1);
      g.addColorStop(0,color);
      g.addColorStop(1,'transparent');
      ctx.fillStyle = g;
      ctx.globalAlpha = alpha;
      ctx.fillRect(-1,-1,2,2);
      ctx.restore();
    }
    glow(cx,cy - .18*h,1.25*h,.73*h,'#234975',.68);
    glow(cx,cy,r*2.0,r*spread*1.55,accent,.43+.26*pulse);
    glow(cx,cy,r*1.33,r*spread*1.18,'#2bbaff',.33+.41*pulse);
    glow(cx,cy,r*(1.02+lift*.56),r*spread*(1.08+lift*.95),'#000009',.98-lift*.82);
    glow(cx,cy,r*.82,r*spread*.84,'#000009',.97-lift*1.6);
    ctx.strokeStyle = '#87edff';
    // All rings share the same ground plane and camera as the model.
    const ring = (rad,alpha,thickness) => {
      ctx.lineWidth = Math.max(1,h*thickness);
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for(let i=0;i<=160;i++){
        const a = i*Math.PI/80;
        const pt = project(rad*Math.cos(a),rad*Math.sin(a));
        if(i)ctx.lineTo(...pt);else ctx.moveTo(...pt);
      }
      ctx.stroke();
    };
    ring(radius*1.02,.38,.0013);
    ring(radius*1.07,.16,.0008);
    const wave = since / Math.min(beat,.8);
    if (wave < 1) {
      ctx.shadowBlur = h*.018;
      ctx.shadowColor = accent;
      ring(radius*(.76+1.25*wave),.85*(1-wave)**2,.003);
      ring(radius*(.73+1.15*wave),.44*(1-wave)**2,.001);
    }
    ctx.restore();
  };

  return Object.freeze({
    bouncePose, drawContactPlane,
    hexToVec3, perspectiveBox, isoProject, shaderStage, sculptureShader,
    parseGlb, glbStage, modelViewAxis, depthStage, deviceShowcase, isoBars, archStack,
  });
}

// Pure-code multi-plane 2.5D Parallax Engine (4 procedural 4K vector art worlds + custom RGBA plane stack)
function createParallaxKit(kit) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const layerTransform = (depth, { progress = 0, pointerX = 0, pointerY = 0, travelX = 84, travelY = 42, overscan = 0.08 } = {}) => {
    const z = kit.clamp(Number(depth) || 0, 0, 1.2);
    const tx = ((progress - 0.5) * -travelX * z - pointerX * 26 * z).toFixed(2);
    const ty = ((progress - 0.5) * -travelY * z - pointerY * 16 * z).toFixed(2);
    const sc = (1 + z * overscan + progress * 0.05 * z).toFixed(4);
    return `translate3d(${tx}px, ${ty}px, 0) scale(${sc})`;
  };

  const worlds = Object.freeze({
    alpine({ accent = '#38bdf8', surface = '#050b18', progress = 0.5, pointerX = 0, pointerY = 0 } = {}) {
      const tf = z => layerTransform(z, { progress, pointerX, pointerY, travelX: 110, travelY: 48 });
      return [
        // z=0.05 Sky & luminous sun/moon disc
        `<div style="position:absolute;inset:0;transform:${tf(0.06)};background:radial-gradient(circle at 68% 34%,color-mix(in srgb,${accent} 42%,#fff) 0%,color-mix(in srgb,${accent} 26%,${surface}) 22%,${surface} 74%)">
          <div style="position:absolute;left:64%;top:22%;width:210px;height:210px;border-radius:50%;background:radial-gradient(circle,#fff 0%,color-mix(in srgb,${accent} 70%,#fff) 45%,transparent 72%);opacity:.88;filter:blur(2px)"></div>
        </div>`,
        // z=0.28 Far mountain silhouette + atmospheric mist
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.28)}">
          <path d="M-80 1080 L-80 650 Q260 440 560 590 T1240 490 T2020 620 L2020 1080 Z" fill="color-mix(in srgb,${accent} 24%,#09162d)" opacity="0.88"/>
          <rect x="0" y="560" width="1920" height="240" fill="url(#px-mist-a)" opacity="0.45"/>
          <defs><linearGradient id="px-mist-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${accent}" stop-opacity="0"/><stop offset="50%" stop-color="${accent}" stop-opacity="0.35"/><stop offset="100%" stop-color="${surface}" stop-opacity="0"/></linearGradient></defs>
        </svg>`,
        // z=0.58 Mid ridge + crisp sunlit rim highlight
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.58)}">
          <path d="M-120 1080 L-120 770 L280 560 L660 720 L1140 500 L1580 690 L2040 560 L2040 1080 Z" fill="#071326" stroke="${accent}" stroke-opacity="0.38" stroke-width="2.5"/>
          <ellipse cx="960" cy="830" rx="1080" ry="110" fill="${accent}" opacity="0.12"/>
        </svg>`,
        // z=0.95 Near foreground silhouette + floating depth particles
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.95)}">
          <path d="M-120 1080 L-120 910 Q380 800 840 940 T2040 850 L2040 1080 Z" fill="#030712"/>
          <circle cx="340" cy="420" r="4" fill="#e0f2fe" opacity="0.72"/><circle cx="1480" cy="310" r="5" fill="${accent}" opacity="0.78"/>
          <circle cx="1220" cy="640" r="3.5" fill="#fff" opacity="0.58"/><circle cx="720" cy="280" r="3" fill="${accent}" opacity="0.65"/>
        </svg>`,
      ].join('');
    },
    cyber({ accent = '#38bdf8', surface = '#040814', progress = 0.5, pointerX = 0, pointerY = 0 } = {}) {
      const tf = z => layerTransform(z, { progress, pointerX, pointerY, travelX: 120, travelY: 42 });
      const bld = (xs, fill, stroke) => xs.map(([x, w, h]) => `<rect x="${x}" y="${1080 - h}" width="${w}" height="${h}" rx="4" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`).join('');
      return [
        `<div style="position:absolute;inset:0;transform:${tf(0.05)};background:radial-gradient(ellipse 75% 58% at 55% 40%,color-mix(in srgb,${accent} 28%,#0b1936),${surface} 74%)"></div>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.32)}">
          ${bld([[40,140,460],[210,110,580],[360,160,420],[560,130,640],[740,170,510],[960,150,690],[1160,120,530],[1330,190,620],[1560,140,480],[1730,170,590]], 'rgba(11,24,48,0.88)', 'rgba(56,189,248,0.22)')}
        </svg>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.65)}">
          ${bld([[-40,180,380],[190,150,470],[480,190,340],[860,160,440],[1240,210,490],[1620,240,420]], '#050d1e', accent)}
          <line x1="0" y1="860" x2="1920" y2="860" stroke="${accent}" stroke-width="3" opacity="0.68"/>
          <line x1="0" y1="910" x2="1920" y2="910" stroke="#7dd3fc" stroke-width="1.5" opacity="0.45"/>
        </svg>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.98)}">
          <rect x="-40" y="950" width="2000" height="160" fill="#02050e"/>
          <circle cx="290" cy="760" r="48" fill="${accent}" opacity="0.16"/><circle cx="1580" cy="680" r="64" fill="${accent}" opacity="0.18"/>
        </svg>`,
      ].join('');
    },
    gallery({ accent = '#38bdf8', surface = '#060c19', progress = 0.5, pointerX = 0, pointerY = 0 } = {}) {
      const tf = z => layerTransform(z, { progress, pointerX, pointerY, travelX: 95, travelY: 36 });
      const arch = (scale, op, stroke) => `<rect x="${960 - 440 * scale}" y="${540 - 380 * scale}" width="${880 * scale}" height="${880 * scale}" rx="${440 * scale}" fill="none" stroke="${stroke}" stroke-width="${3 * scale}" opacity="${op}"/>`;
      return [
        `<div style="position:absolute;inset:0;transform:${tf(0.08)};background:radial-gradient(circle at 50% 44%,color-mix(in srgb,${accent} 24%,#0d1c38),${surface} 74%)"></div>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.30)}">${arch(0.58, 0.36, accent)}</svg>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.62)}">${arch(0.92, 0.58, '#bae6fd')}</svg>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.96)}">${arch(1.32, 0.85, accent)}</svg>`,
      ].join('');
    },
    cosmos({ accent = '#38bdf8', surface = '#030612', progress = 0.5, pointerX = 0, pointerY = 0 } = {}) {
      const tf = z => layerTransform(z, { progress, pointerX, pointerY, travelX: 110, travelY: 50 });
      const stars = Array.from({ length: 28 }, (_, i) => {
        const x = ((i * 197 + 83) % 1840) + 40;
        const y = ((i * 131 + 47) % 980) + 40;
        const r = 1.4 + (i % 3) * 1.1;
        return `<circle cx="${x}" cy="${y}" r="${r}" fill="${i % 4 === 0 ? accent : '#f8fafc'}" opacity="${(0.35 + (i % 5) * 0.14).toFixed(2)}"/>`;
      }).join('');
      return [
        `<div style="position:absolute;inset:0;transform:${tf(0.06)};background:radial-gradient(ellipse 68% 54% at 62% 38%,color-mix(in srgb,${accent} 26%,#0b1530),${surface} 75%)"></div>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.28)}">${stars}</svg>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.62)}">
          <circle cx="1320" cy="640" r="340" fill="url(#px-planet)" stroke="${accent}" stroke-opacity="0.45" stroke-width="2"/>
          <ellipse cx="1320" cy="640" rx="520" ry="120" fill="none" stroke="${accent}" stroke-width="3" opacity="0.62" transform="rotate(-16 1320 640)"/>
          <defs><radialGradient id="px-planet" cx="35%" cy="30%"><stop offset="0%" stop-color="#e0f2fe"/><stop offset="42%" stop-color="${accent}"/><stop offset="100%" stop-color="#050b18"/></radialGradient></defs>
        </svg>`,
        `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" style="position:absolute;inset:0;width:100%;height:100%;transform:${tf(0.95)}">
          <circle cx="420" cy="820" r="14" fill="${accent}" opacity="0.32"/><circle cx="1640" cy="240" r="10" fill="#fff" opacity="0.42"/>
        </svg>`,
      ].join('');
    },
  });

  const renderLayers = ({ layers = [], progress = 0.5, pointerX = 0, pointerY = 0, travelX = 96, travelY = 40 } = {}) =>
    layers.map(layer => {
      const z = kit.clamp(Number(layer.depth ?? 0.5), 0, 1.2);
      const tf = layerTransform(z, { progress, pointerX, pointerY, travelX, travelY });
      const op = layer.opacity ?? 1;
      const inner = layer.asset
        ? `<img src="${esc(layer.asset)}" alt="${esc(layer.label || '')}" style="width:100%;height:100%;object-fit:cover;display:block"/>`
        : (layer.html ?? '');
      return `<div style="position:absolute;inset:0;transform:${tf};opacity:${op};will-change:transform">${inner}</div>`;
    }).join('');

  return Object.freeze({ layerTransform, worlds, renderLayers });
}

// Pure-code Educational & Mathematical Visual Kernel (publication-grade axes, curves, tangents, integrals & neural pulses)
function createMathKit(kit, data) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const calculusStage = ({
    fn, df, label, equation, showLabel = true,
    xRange = [-3.2, 3.2],
    yRange,
    progress = 1,
    tangentX = 1.15,
    shadeRange = [-1.5, 1.5],
    accent = '#38bdf8',
    width = 960,
    height = 540,
  } = {}) => {
    let name = 'f';
    const boundsX = [...xRange];
    if (fn !== undefined || df !== undefined) {
      if (typeof fn !== 'function' || typeof df !== 'function') throw new Error('calculusStage 的自定义函数需要同时提供 fn 和 df。');
    } else {
      const { a, b, c, name: fnName, display } = equation ?? data.parseQuadratic(label);
      fn = x => (a * x + b) * x + c;
      df = x => (2 * a) * x + b;
      name = fnName;
      label = display;
      const extremum = (-b / 2) / a;
      if (a && extremum > xRange[0] && extremum < xRange[1]) boundsX.push(extremum);
    }
    if (!yRange) {
      const ys = boundsX.map(fn);
      const lo = Math.min(0, ...ys), hi = Math.max(0, ...ys);
      const margin = (hi - lo) * 0.08;
      yRange = [lo < -1.2 ? lo - margin : -1.2, hi > 4.2 ? hi + margin : 4.2];
    }
    const ticks = ([lo, hi]) => {
      const step = (hi - lo) / 7;
      const order = 10 ** Math.floor(Math.log10(step));
      if (order <= 0 || !Number.isFinite(order)) return [];
      const gap = ([1, 2, 5, 10].find(n => n * order >= step) ?? 10) * order;
      const first = Math.ceil(lo / gap), last = Math.floor(hi / gap);
      return Array.from({ length: Math.max(0, Math.min(16, last - first + 1)) }, (_, i) =>
        Number(((first + i) * gap).toPrecision(8)));
    };
    const padL = 72, padR = 44, padT = 46, padB = 56;
    const pw = width - padL - padR, ph = height - padT - padB;
    const toX = x => padL + ((x - xRange[0]) / (xRange[1] - xRange[0])) * pw;
    const toY = y => padT + ph - ((y - yRange[0]) / (yRange[1] - yRange[0])) * ph;
    const ox = kit.clamp(toX(0), padL, padL + pw), oy = kit.clamp(toY(0), padT, padT + ph);
    const parts = [];
    // Precision sub-grid
    for (const x of ticks(xRange)) {
      const gx = toX(x).toFixed(1);
      parts.push(`<line x1="${gx}" y1="${padT}" x2="${gx}" y2="${padT + ph}" stroke="rgba(148,163,184,0.14)" stroke-width="1"/>`);
      if (x !== 0) parts.push(`<text x="${gx}" y="${(oy + 24).toFixed(1)}" text-anchor="middle" fill="#64748b" font-size="15" font-family="SF Mono,Menlo,monospace">${x}</text>`);
    }
    for (const y of ticks(yRange)) {
      const gy = toY(y).toFixed(1);
      parts.push(`<line x1="${padL}" y1="${gy}" x2="${padL + pw}" y2="${gy}" stroke="rgba(148,163,184,0.14)" stroke-width="1"/>`);
      if (y !== 0) parts.push(`<text x="${(ox - 16).toFixed(1)}" y="${(toY(y) + 5).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="15" font-family="SF Mono,Menlo,monospace">${y}</text>`);
    }
    // Axes
    parts.push(`<line x1="${padL}" y1="${oy.toFixed(1)}" x2="${padL + pw}" y2="${oy.toFixed(1)}" stroke="rgba(226,232,240,0.55)" stroke-width="2"/>`);
    parts.push(`<line x1="${ox.toFixed(1)}" y1="${padT}" x2="${ox.toFixed(1)}" y2="${padT + ph}" stroke="rgba(226,232,240,0.55)" stroke-width="2"/>`);
    // Riemann / integral shaded area
    const shadeP = kit.ease.outCubic(kit.clamp((progress - 0.35) / 0.45, 0, 1));
    const [from, to] = shadeRange ?? xRange;
    if (shadeP > 0 && shadeRange) {
      const a = kit.clamp(from, ...xRange), b = kit.clamp(to, ...xRange);
      const curB = a + (b - a) * shadeP;
      const steps = 36;
      const poly = [`${toX(a).toFixed(1)},${oy.toFixed(1)}`];
      for (let i = 0; i <= steps; i++) {
        const xv = a + (curB - a) * (i / steps);
        poly.push(`${toX(xv).toFixed(1)},${toY(fn(xv)).toFixed(1)}`);
      }
      poly.push(`${toX(curB).toFixed(1)},${oy.toFixed(1)}`);
      parts.push(`<polygon points="${poly.join(' ')}" fill="${accent}" fill-opacity="0.20" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.2"/>`);
    }
    // Progressive curve draw
    const curveP = kit.ease.outCubic(kit.clamp(progress / 0.58, 0, 1));
    const samples = 96;
    const maxI = Math.max(2, Math.round(samples * curveP));
    const pts = [];
    for (let i = 0; i <= maxI; i++) {
      const xv = xRange[0] + (xRange[1] - xRange[0]) * (i / samples);
      pts.push(`${toX(xv).toFixed(1)},${toY(fn(xv)).toFixed(1)}`);
    }
    parts.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`);
    // Moving tangent line + slope readout
    const tanP = kit.clamp((progress - 0.55) / 0.45, 0, 1);
    if (tanP > 0) {
      const sample = from + (tangentX - from) * kit.ease.inOutCubic(tanP);
      const x0 = kit.clamp(Number(sample.toFixed(2)), ...xRange);
      const y0 = fn(x0), slope = df(x0);
      const cap = x => kit.clamp(x, ...xRange);
      let x1 = cap(x0 - 1.35), x2 = cap(x0 + 1.35);
      if (slope) {
        const bounds = yRange.map(y => x0 + (y - y0) / slope).sort((a, b) => a - b);
        x1 = Math.max(x1, bounds[0]);
        x2 = Math.min(x2, bounds[1]);
      }
      if (x1 <= x2) {
        parts.push(`<line x1="${toX(x1).toFixed(1)}" y1="${toY(y0 + slope * (x1 - x0)).toFixed(1)}" x2="${toX(x2).toFixed(1)}" y2="${toY(y0 + slope * (x2 - x0)).toFixed(1)}" stroke="#fbbf24" stroke-width="3" stroke-dasharray="7 5"/>`);
      }
      parts.push(`<circle cx="${toX(x0).toFixed(1)}" cy="${toY(y0).toFixed(1)}" r="8" fill="#fbbf24" stroke="#040915" stroke-width="3"/>`);
      const shown = Number(slope.toPrecision(4));
      parts.push(`<text x="${Math.min(toX(x0) + 16, width - 210).toFixed(1)}" y="${Math.max(padT + 16, toY(y0) - 14).toFixed(1)}" fill="#fde68a" font-size="18" font-weight="700" font-family="SF Mono,Menlo,monospace">${esc(name)}′(${x0}) ${shown === slope ? '=' : '≈'} ${shown}</text>`);
    }
    if (showLabel && label) parts.push(`<text x="${padL}" y="${Math.max(22, padT - 16)}" fill="#e0f2fe" font-size="22" font-weight="750" font-family="SF Mono,Menlo,monospace">${esc(label)}</text>`);
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  };

  const neuralGraph = ({ layers = [3, 5, 5, 2], labels = ['Input', 'Hidden 1', 'Hidden 2', 'Output'], progress = 1, accent = '#38bdf8', width = 960, height = 520 } = {}) => {
    const padX = 120, padY = 64;
    const cols = layers.length;
    const colGap = (width - padX * 2) / Math.max(1, cols - 1);
    const coords = layers.map((count, c) => {
      const x = padX + c * colGap;
      const span = Math.min(height - padY * 2, (count - 1) * 76);
      return Array.from({ length: count }, (_, r) => ({
        x, y: height / 2 - span / 2 + (count > 1 ? (r / (count - 1)) * span : 0),
      }));
    });
    const parts = [];
    const wavePos = progress * (cols - 1);
    for (let c = 0; c < cols - 1; c++) {
      const edgeP = kit.clamp(wavePos - c, 0, 1);
      for (const a of coords[c]) {
        for (const b of coords[c + 1]) {
          parts.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${edgeP > 0.15 ? accent : 'rgba(148,163,184,0.2)'}" stroke-opacity="${edgeP > 0.15 ? (0.28 + 0.45 * edgeP).toFixed(2) : '0.22'}" stroke-width="${edgeP > 0.15 ? 1.8 : 1.1}"/>`);
          if (edgeP > 0.05 && edgeP < 0.95) {
            const px = a.x + (b.x - a.x) * edgeP, py = a.y + (b.y - a.y) * edgeP;
            parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.5" fill="#e0f2fe" opacity="0.85"/>`);
          }
        }
      }
    }
    coords.forEach((col, c) => {
      const active = wavePos >= c - 0.15;
      for (const n of col) {
        parts.push(`<circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="17" fill="${active ? 'rgba(14,165,233,0.28)' : 'rgba(15,23,42,0.9)'}" stroke="${active ? accent : 'rgba(148,163,184,0.42)'}" stroke-width="${active ? 2.8 : 1.8}"/>`);
        if (active) parts.push(`<circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="6" fill="#e0f2fe"/>`);
      }
      if (labels[c]) {
        parts.push(`<text x="${col[0].x.toFixed(1)}" y="${height - 20}" text-anchor="middle" fill="${active ? '#bae6fd' : '#64748b'}" font-size="18" font-weight="700" font-family="SF Mono,Menlo,monospace">${esc(labels[c])}</text>`);
      }
    });
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  };

  // Zero-dependency TeX → SVG mathematical typesetter (fractions, roots, sub/superscripts, Greek, big operators)
  const TEX_SYMBOLS = {
    '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\delta': 'δ', '\\epsilon': 'ε', '\\theta': 'θ', '\\lambda': 'λ',
    '\\mu': 'μ', '\\pi': 'π', '\\sigma': 'σ', '\\tau': 'τ', '\\phi': 'φ', '\\omega': 'ω', '\\Delta': 'Δ', '\\Sigma': 'Σ',
    '\\Omega': 'Ω', '\\Theta': 'Θ', '\\Lambda': 'Λ', '\\int': '∫', '\\sum': '∑', '\\prod': '∏', '\\partial': '∂',
    '\\nabla': '∇', '\\infty': '∞', '\\approx': '≈', '\\le': '≤', '\\ge': '≥', '\\neq': '≠', '\\times': '×',
    '\\cdot': '·', '\\pm': '±', '\\to': '→', '\\rightarrow': '→', '\\Rightarrow': '⇒', '\\in': '∈', '\\forall': '∀',
  };

  const tokenizeTex = tex => {
    const out = [];
    const src = String(tex ?? '').trim();
    let i = 0;
    const readGroup = () => {
      while (i < src.length && src[i] === ' ') i++;
      if (src[i] === '{') {
        let depth = 1, j = i + 1;
        while (j < src.length && depth > 0) { if (src[j] === '{') depth++; else if (src[j] === '}') depth--; j++; }
        const inner = src.slice(i + 1, j - 1);
        i = j;
        return inner;
      }
      if (src[i] === '\\') {
        const m = /^\\[A-Za-z]+/.exec(src.slice(i));
        if (m) { i += m[0].length; return m[0]; }
      }
      return src[i++] ?? '';
    };
    while (i < src.length) {
      if (src[i] === ' ') { i++; continue; }
      if (src.startsWith('\\frac', i)) {
        i += 5;
        out.push({ kind: 'frac', num: readGroup(), den: readGroup(), key: `frac:${out.length}` });
      } else if (src.startsWith('\\sqrt', i)) {
        i += 5;
        out.push({ kind: 'sqrt', body: readGroup(), key: `sqrt:${out.length}` });
      } else if (src[i] === '^' || src[i] === '_') {
        const scriptKind = src[i++] === '^' ? 'sup' : 'sub';
        const val = readGroup();
        const prev = out[out.length - 1];
        if (prev && prev.kind === 'sym') prev[scriptKind] = val;
        else out.push({ kind: 'sym', text: '', [scriptKind]: val, key: `${scriptKind}:${val}` });
      } else if (src[i] === '\\') {
        const m = /^\\[A-Za-z]+/.exec(src.slice(i));
        const cmd = m ? m[0] : src[i];
        i += cmd.length;
        const text = TEX_SYMBOLS[cmd] ?? cmd.slice(1);
        out.push({ kind: 'sym', text, key: text });
      } else {
        const ch = src[i++];
        out.push({ kind: 'sym', text: ch, key: ch });
      }
    }
    return out;
  };

  const layoutTexTokens = (tokens, fontSize = 36) => {
    const items = [];
    let x = 0;
    const isOp = s => /^[=+\-−·×≈≤≥≠→⇒,()]$/.test(s);
    const charW = (s, fs) => {
      const str = String(s ?? '');
      let w = 0;
      for (const ch of str) w += ch === ' ' ? fs * 0.3 : /[∫∑∏]/.test(ch) ? fs * 0.95 : /[MWmwΔΣΩ]/.test(ch) ? fs * 0.72 : /[il1.,()|]/.test(ch) ? fs * 0.34 : fs * 0.56;
      return Math.max(fs * 0.35, w);
    };
    const SUB_MAP = { '0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉','a':'ₐ','e':'ₑ','h':'ₕ','i':'ᵢ','j':'ⱼ','k':'ₖ','l':'ₗ','m':'ₘ','n':'ₙ','o':'ₒ','p':'ₚ','r':'ᵣ','s':'ₛ','t':'ₜ','u':'ᵤ','v':'ᵥ','x':'ₓ','y':'ᵧ' };
    const SUP_MAP = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','n':'ⁿ','i':'ⁱ','+':'⁺','-':'⁻' };
    const formatInlineTex = s => String(s ?? '')
      .replace(/\\[A-Za-z]+/g, m => TEX_SYMBOLS[m] ?? m.slice(1))
      .replace(/_\{?([0-9a-z])\}?/g, (_, c) => SUB_MAP[c] ?? c)
      .replace(/\^\{?([0-9ni+-])\}?/g, (_, c) => SUP_MAP[c] ?? c);
    for (const tk of tokens) {
      if (tk.kind === 'frac') {
        const subFs = fontSize * 0.74;
        const numTxt = formatInlineTex(tk.num);
        const denTxt = formatInlineTex(tk.den);
        const w = Math.max(charW(numTxt, subFs), charW(denTxt, subFs)) + fontSize * 0.55;
        items.push({ kind: 'frac', x, w, numTxt, denTxt, subFs, key: `frac:${numTxt}/${denTxt}` });
        x += w + fontSize * 0.24;
      } else if (tk.kind === 'sqrt') {
        const bodyTxt = formatInlineTex(tk.body);
        const bw = charW(bodyTxt, fontSize * 0.92);
        const w = bw + fontSize * 0.72;
        items.push({ kind: 'sqrt', x, w, bodyTxt, key: `sqrt:${bodyTxt}` });
        x += w + fontSize * 0.2;
      } else {
        const pad = isOp(tk.text) ? fontSize * 0.22 : 0;
        if (pad) x += pad;
        const baseW = charW(tk.text, fontSize);
        const supTxt = tk.sup ? tk.sup.replace(/\\[A-Za-z]+/g, m => TEX_SYMBOLS[m] ?? m.slice(1)) : '';
        const subTxt = tk.sub ? tk.sub.replace(/\\[A-Za-z]+/g, m => TEX_SYMBOLS[m] ?? m.slice(1)) : '';
        const scriptW = Math.max(supTxt ? charW(supTxt, fontSize * 0.58) : 0, subTxt ? charW(subTxt, fontSize * 0.58) : 0);
        items.push({ kind: 'sym', x, w: baseW + scriptW, baseW, text: tk.text, supTxt, subTxt, key: tk.text + (supTxt ? `^${supTxt}` : '') + (subTxt ? `_${subTxt}` : '') });
        x += baseW + scriptW + (pad || fontSize * 0.06);
      }
    }
    return { items, width: Math.max(fontSize, x) };
  };

  const renderTex = (tex, { fontSize = 40, color = '#f8fafc', accent = '#38bdf8', width = 0, height = 0 } = {}) => {
    const laid = layoutTexTokens(tokenizeTex(tex), fontSize);
    const padX = Math.round(fontSize * 0.5), padY = Math.round(fontSize * 1.15);
    const svgW = width || Math.ceil(laid.width + padX * 2);
    const svgH = height || Math.ceil(fontSize * 2.55);
    const ox = width ? (width - laid.width) / 2 : padX;
    const baseY = svgH * 0.56;
    const fontFam = 'Georgia,"Times New Roman","Songti SC",serif';
    const parts = [];
    for (const it of laid.items) {
      const gx = ox + it.x;
      if (it.kind === 'frac') {
        const cx = gx + it.w / 2;
        parts.push(`<text x="${cx.toFixed(1)}" y="${(baseY - fontSize * 0.44).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="${it.subFs.toFixed(1)}" font-family='${fontFam}' font-style="italic">${esc(it.numTxt)}</text>`);
        parts.push(`<line x1="${gx.toFixed(1)}" y1="${(baseY - fontSize * 0.22).toFixed(1)}" x2="${(gx + it.w).toFixed(1)}" y2="${(baseY - fontSize * 0.22).toFixed(1)}" stroke="${accent}" stroke-width="2.4" stroke-linecap="round"/>`);
        parts.push(`<text x="${cx.toFixed(1)}" y="${(baseY + fontSize * 0.56).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="${it.subFs.toFixed(1)}" font-family='${fontFam}' font-style="italic">${esc(it.denTxt)}</text>`);
      } else if (it.kind === 'sqrt') {
        const sx = gx, sy = baseY;
        parts.push(`<polyline points="${sx.toFixed(1)},${(sy - fontSize * 0.25).toFixed(1)} ${(sx + fontSize * 0.16).toFixed(1)},${(sy + fontSize * 0.1).toFixed(1)} ${(sx + fontSize * 0.36).toFixed(1)},${(sy - fontSize * 0.86).toFixed(1)} ${(sx + it.w).toFixed(1)},${(sy - fontSize * 0.86).toFixed(1)}" fill="none" stroke="${accent}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`);
        parts.push(`<text x="${(sx + fontSize * 0.48).toFixed(1)}" y="${sy.toFixed(1)}" fill="${color}" font-size="${(fontSize * 0.92).toFixed(1)}" font-family='${fontFam}' font-style="italic">${esc(it.bodyTxt)}</text>`);
      } else {
        const isBig = /^[∫∑∏]$/.test(it.text);
        const isVar = /^[A-Za-zα-ωθλμσπΔΣΩ]$/.test(it.text);
        parts.push(`<text x="${gx.toFixed(1)}" y="${(baseY + (isBig ? fontSize * 0.1 : 0)).toFixed(1)}" fill="${isBig ? accent : color}" font-size="${(isBig ? fontSize * 1.4 : fontSize).toFixed(1)}" font-family='${fontFam}' font-style="${isVar ? 'italic' : 'normal'}">${esc(it.text)}</text>`);
        if (it.supTxt) parts.push(`<text x="${(gx + it.baseW).toFixed(1)}" y="${(baseY - fontSize * 0.42).toFixed(1)}" fill="${accent}" font-size="${(fontSize * 0.56).toFixed(1)}" font-family='${fontFam}'>${esc(it.supTxt)}</text>`);
        if (it.subTxt) parts.push(`<text x="${(gx + it.baseW).toFixed(1)}" y="${(baseY + fontSize * 0.28).toFixed(1)}" fill="#94a3b8" font-size="${(fontSize * 0.56).toFixed(1)}" font-family='${fontFam}'>${esc(it.subTxt)}</text>`);
      }
    }
    return `<svg viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  };

  // Symbol-level smooth equation morph (TransformMatchingTex): shared symbols glide to new coordinates!
  const morphFormula = (fromTex, toTex, progress = 0.5, { fontSize = 42, color = '#f8fafc', accent = '#38bdf8', width = 920, height = 140 } = {}) => {
    const p = kit.ease.inOutCubic(kit.clamp(progress, 0, 1));
    const a = layoutTexTokens(tokenizeTex(fromTex), fontSize);
    const b = layoutTexTokens(tokenizeTex(toTex), fontSize);
    const oxA = (width - a.width) / 2, oxB = (width - b.width) / 2, baseY = height * 0.58;
    const fontFam = 'Georgia,"Times New Roman","Songti SC",serif';
    const usedB = new Set();
    const parts = [];
    const drawItem = (it, x, y, op) => {
      if (op <= 0.01) return;
      if (it.kind === 'frac') {
        const cx = x + it.w / 2;
        parts.push(`<g opacity="${op.toFixed(3)}"><text x="${cx.toFixed(1)}" y="${(y - fontSize * 0.44).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="${it.subFs.toFixed(1)}" font-family='${fontFam}' font-style="italic">${esc(it.numTxt)}</text><line x1="${x.toFixed(1)}" y1="${(y - fontSize * 0.22).toFixed(1)}" x2="${(x + it.w).toFixed(1)}" y2="${(y - fontSize * 0.22).toFixed(1)}" stroke="${accent}" stroke-width="2.4"/><text x="${cx.toFixed(1)}" y="${(y + fontSize * 0.56).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="${it.subFs.toFixed(1)}" font-family='${fontFam}' font-style="italic">${esc(it.denTxt)}</text></g>`);
      } else if (it.kind === 'sqrt') {
        parts.push(`<g opacity="${op.toFixed(3)}"><polyline points="${x.toFixed(1)},${(y - fontSize * 0.25).toFixed(1)} ${(x + fontSize * 0.16).toFixed(1)},${(y + fontSize * 0.1).toFixed(1)} ${(x + fontSize * 0.36).toFixed(1)},${(y - fontSize * 0.86).toFixed(1)} ${(x + it.w).toFixed(1)},${(y - fontSize * 0.86).toFixed(1)}" fill="none" stroke="${accent}" stroke-width="2.4"/><text x="${(x + fontSize * 0.48).toFixed(1)}" y="${y.toFixed(1)}" fill="${color}" font-size="${(fontSize * 0.92).toFixed(1)}" font-family='${fontFam}' font-style="italic">${esc(it.bodyTxt)}</text></g>`);
      } else {
        const isBig = /^[∫∑∏]$/.test(it.text);
        parts.push(`<g opacity="${op.toFixed(3)}"><text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="${isBig ? accent : color}" font-size="${(isBig ? fontSize * 1.38 : fontSize).toFixed(1)}" font-family='${fontFam}' font-style="${/^[A-Za-zα-ωθλμσπ]$/.test(it.text) ? 'italic' : 'normal'}">${esc(it.text)}</text>${it.supTxt ? `<text x="${(x + it.baseW).toFixed(1)}" y="${(y - fontSize * 0.42).toFixed(1)}" fill="${accent}" font-size="${(fontSize * 0.56).toFixed(1)}" font-family='${fontFam}'>${esc(it.supTxt)}</text>` : ''}${it.subTxt ? `<text x="${(x + it.baseW).toFixed(1)}" y="${(y + fontSize * 0.28).toFixed(1)}" fill="#94a3b8" font-size="${(fontSize * 0.56).toFixed(1)}" font-family='${fontFam}'>${esc(it.subTxt)}</text>` : ''}</g>`);
      }
    };
    for (const itemA of a.items) {
      const matchIdx = b.items.findIndex((itemB, idx) => !usedB.has(idx) && itemB.key === itemA.key);
      if (matchIdx >= 0) {
        usedB.add(matchIdx);
        const itemB = b.items[matchIdx];
        const mx = (oxA + itemA.x) + ((oxB + itemB.x) - (oxA + itemA.x)) * p;
        const arcY = baseY - Math.sin(Math.PI * p) * 14;
        drawItem(itemB, mx, arcY, 1);
      } else {
        drawItem(itemA, oxA + itemA.x, baseY - p * 18, 1 - Math.min(1, p * 1.6));
      }
    }
    b.items.forEach((itemB, idx) => {
      if (usedB.has(idx)) return;
      const inP = kit.clamp((p - 0.35) / 0.65, 0, 1);
      drawItem(itemB, oxB + itemB.x, baseY + (1 - inP) * 18, inP);
    });
    return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  };

  // Animated 2D curl/gradient vector field for STEM explainers
  const vectorField = ({ progress = 1, accent = '#38bdf8', width = 960, height = 520, cols = 13, rows = 7 } = {}) => {
    const padX = 76, padY = 54;
    const stepX = (width - padX * 2) / Math.max(1, cols - 1);
    const stepY = (height - padY * 2) / Math.max(1, rows - 1);
    const phase = progress * Math.PI * 2;
    const parts = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = padX + c * stepX, cy = padY + r * stepY;
        const nx = (c / Math.max(1, cols - 1)) * 2 - 1;
        const ny = (r / Math.max(1, rows - 1)) * 2 - 1;
        const vx = -ny * Math.cos(phase * 0.35) + Math.sin(nx * 2.1 + phase * 0.5) * 0.55;
        const vy = nx * Math.cos(phase * 0.35) + Math.cos(ny * 2.1 - phase * 0.5) * 0.55;
        const mag = Math.hypot(vx, vy) || 0.001;
        const len = Math.min(stepX * 0.44, 14 + mag * 18) * kit.ease.outCubic(Math.min(1, progress * 2.2));
        const ux = vx / mag, uy = vy / mag;
        const x2 = cx + ux * len, y2 = cy + uy * len;
        const head = 7;
        const px = -uy * head * 0.55, py = ux * head * 0.55;
        const col = mag > 1.1 ? '#fbbf24' : mag > 0.72 ? accent : '#818cf8';
        parts.push(`<line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${col}" stroke-width="2.4" stroke-linecap="round" opacity="${(0.55 + Math.min(0.45, mag * 0.35)).toFixed(2)}"/>`);
        parts.push(`<polygon points="${x2.toFixed(1)},${y2.toFixed(1)} ${(x2 - ux * head + px).toFixed(1)},${(y2 - uy * head + py).toFixed(1)} ${(x2 - ux * head - px).toFixed(1)},${(y2 - uy * head - py).toFixed(1)}" fill="${col}"/>`);
      }
    }
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  };

  // Reveal fixed rows of provided weights, or an explicitly marked illustrative matrix.
  const attentionHeatmap = ({ tokens = ['Code', 'Every', 'Pixel', 'Loop', 'Until', 'Perfect'], weights, progress = 1, accent = '#38bdf8', width = 960, height = 520 } = {}) => {
    const n = Math.min(8, tokens.length);
    const list = tokens.slice(0, n);
    const simulated = weights === undefined;
    const scores = simulated ? Array.from({ length: n }, (_, r) => list.map((_, c) =>
      Math.exp(-Math.abs(r - c) * 0.65) * (0.65 + 0.35 * Math.sin(r * 1.7 + c * 2.3)))) : weights;
    const matrix = data.normalizeAttention(scores, n);
    const cell = Math.min(62, Math.floor((height - 130) / n));
    const gridW = cell * n;
    const ox = Math.round((width - gridW) / 2) + 32;
    const oy = Math.round((height - gridW) / 2) + 22;
    const activeRow = Math.max(0, Math.min(n - 1, Math.floor(progress * n)));
    const title = simulated ? 'SIMULATED ATTENTION · NOT MODEL OUTPUT' : 'PROVIDED ATTENTION · ROW-NORMALIZED';
    const parts = [`<title>${title}</title><text x="${width / 2}" y="${Math.max(20, oy - 40)}" text-anchor="middle" fill="#cbd5e1" font-size="16" font-family="SF Mono,Menlo,monospace">${title}</text>`];
    for (let r = 0; r < n; r++) {
      // Distribute the rounding remainder so the two-decimal labels still sum to 1.
      const cents = matrix[r].map(w => Math.floor(w * 100));
      let remainder = 100 - cents.reduce((sum, w) => sum + w, 0);
      const order = matrix[r].map((w, i) => ({ i, fraction: w * 100 - cents[i] }))
        .sort((a, b) => b.fraction - a.fraction || a.i - b.i);
      for (const { i } of order) { if (remainder-- > 0) cents[i]++; }
      parts.push(`<text x="${ox - 16}" y="${oy + r * cell + cell * 0.62}" text-anchor="end" fill="${r === activeRow ? accent : '#94a3b8'}" font-size="16" font-weight="700" font-family="SF Mono,Menlo,monospace">${esc(list[r])}</text>`);
      parts.push(`<text x="${ox + r * cell + cell * 0.5}" y="${oy - 14}" text-anchor="middle" fill="#cbd5e1" font-size="15" font-weight="700" font-family="SF Mono,Menlo,monospace">${esc(list[r])}</text>`);
      for (let c = 0; c < n; c++) {
        const w = matrix[r][c];
        const revealed = r < activeRow ? 1 : r === activeRow ? kit.clamp((progress * n - r) * 1.4, 0.15, 1) : 0.18;
        const alpha = (0.12 + w * 0.84 * revealed).toFixed(2);
        parts.push(`<rect x="${ox + c * cell + 3}" y="${oy + r * cell + 3}" width="${cell - 6}" height="${cell - 6}" rx="8" fill="${accent}" fill-opacity="${alpha}" stroke="${r === activeRow ? '#e0f2fe' : 'rgba(148,163,184,0.22)'}" stroke-width="${r === activeRow ? 1.8 : 1}"/>`);
        if (revealed > 0.5) {
          parts.push(`<text x="${ox + c * cell + cell / 2}" y="${oy + r * cell + cell * 0.58}" text-anchor="middle" fill="${w > 0.55 ? '#040915' : '#e2e8f0'}" font-size="13" font-weight="750" font-family="SF Mono,Menlo,monospace">${(cents[c] / 100).toFixed(2)}</text>`);
        }
      }
    }
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img">${parts.join('')}</svg>`;
  };

  return Object.freeze({ calculusStage, neuralGraph, renderTex, morphFormula, vectorField, attentionHeatmap });
}

// Art-Director Craft & Aesthetic System (curated WCAG AAA palettes, glassmorphism, optical grain & editorial framing)
function createCraftKit(kit) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const palettes = Object.freeze({
    'obsidian-ice': { label: '深蓝发布会', surface: '#040915', text: '#f8fafc', accent: '#38bdf8' },
    'champagne-noir': { label: '黑金奢华', surface: '#090807', text: '#fbf6ec', accent: '#e6c27a' },
    'vermilion-cotton': { label: '美术馆朱红', surface: '#f4f1ea', text: '#141413', accent: '#d9381e' },
    'emerald-slate': { label: '深林祖母绿', surface: '#061311', text: '#f0fdf9', accent: '#34d399' },
    'cobalt-paper': { label: '瑞士钴蓝纸感', surface: '#f7f6f2', text: '#0f172a', accent: '#2563eb' },
    'amber-graphite': { label: '暖金石墨', surface: '#11100e', text: '#faf5eb', accent: '#f59e0b' },
    'rose-silk': { label: '玫瑰丝绒', surface: '#140b10', text: '#fdf2f8', accent: '#fb7185' },
    'ultraviolet-void': { label: '深空电光紫', surface: '#090614', text: '#f5f3ff', accent: '#a78bfa' },
  });
  const filmGrain = (opacity = 0.036) =>
    `<div aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;z-index:90;opacity:${opacity};mix-blend-mode:overlay;background-image:url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E&quot;)"></div>`;
  const spotlight = ({ x = '76%', y = '22%', color = '#38bdf8', intensity = 0.28, size = '68%' } = {}) =>
    `<div aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse ${size} ${size} at ${x} ${y},color-mix(in srgb,${color} ${Math.round(intensity * 100)}%,transparent),transparent 72%)"></div>`;
  const glassCard = ({ content = '', accent = '#38bdf8', padding = '28px 32px', radius = '22px' } = {}) =>
    `<div style="padding:${padding};border-radius:${radius};background:linear-gradient(155deg,rgba(18,26,46,.82),rgba(8,13,26,.9));border:1px solid color-mix(in srgb,${accent} 38%,rgba(255,255,255,.16));box-shadow:inset 0 1px 0 rgba(255,255,255,.22),0 28px 68px rgba(0,0,0,.52)">${content}</div>`;
  const editorialFrame = ({ topLeft = 'PIXELOOP', topRight = '', bottomLeft = '', bottomRight = '', accent = '#38bdf8' } = {}) =>
    `<div aria-hidden="true" style="position:absolute;inset:3.8% 4.2%;pointer-events:none;z-index:12;border:1px solid color-mix(in srgb,${accent} 20%,rgba(255,255,255,.08));border-radius:4px">
      <span style="position:absolute;top:14px;left:18px;font:700 11px/1 'SF Mono',Menlo,monospace;letter-spacing:.22em;color:${accent};opacity:.85">${esc(topLeft)}</span>
      ${topRight ? `<span style="position:absolute;top:14px;right:18px;font:600 11px/1 'SF Mono',Menlo,monospace;letter-spacing:.2em;opacity:.58">${esc(topRight)}</span>` : ''}
      ${bottomLeft ? `<span style="position:absolute;bottom:14px;left:18px;font:600 11px/1 'SF Mono',Menlo,monospace;letter-spacing:.18em;opacity:.5">${esc(bottomLeft)}</span>` : ''}
      ${bottomRight ? `<span style="position:absolute;bottom:14px;right:18px;font:600 11px/1 'SF Mono',Menlo,monospace;letter-spacing:.18em;opacity:.5">${esc(bottomRight)}</span>` : ''}
    </div>`;
  const typography = Object.freeze({
    stacks: Object.freeze({
      display: kit.fonts.weight?kit.fonts.title:'"SF Pro Display","Inter","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif',
      serif: '"Instrument Serif",Didot,"Bodoni MT",Georgia,"Songti SC","Noto Serif CJK SC",serif',
      sans: '"SF Pro Text","Inter","PingFang SC","Noto Sans CJK SC",system-ui,sans-serif',
      mono: '"JetBrains Mono","SF Mono",Menlo,Consolas,monospace',
    }),
    // Automatic CJK-Latin micro-spacing ("盘古之白") for crisp bilingual magazine typography
    pangu: text => String(text ?? '')
      .replace(/([\u4e00-\u9fff])([A-Za-z0-9@&%$¥€])/g, '$1 $2')
      .replace(/([A-Za-z0-9%$¥€])([\u4e00-\u9fff])/g, '$1 $2'),
  });
  const quietRamps = Object.freeze({
    graphite: Object.freeze({ canvas: '#121214', surface: '#18181b', elevated: '#1f1f24', border: 'rgba(255,255,255,0.08)', primary: '#f4f4f5', secondary: '#a1a1aa', muted: '#71717a', accent: '#d97706' }),
    linen: Object.freeze({ canvas: '#f5f3ee', surface: '#ffffff', elevated: '#fbfaf7', border: 'rgba(24,24,27,0.09)', primary: '#18181b', secondary: '#52525b', muted: '#71717a', accent: '#1f6f54' }),
    ink: Object.freeze({ canvas: '#f8f7f4', surface: '#ffffff', elevated: '#f1f0eb', border: 'rgba(15,23,42,0.10)', primary: '#0f172a', secondary: '#475569', muted: '#64748b', accent: '#1d4ed8' }),
  });

  // Material-driven procedural code treatments (single-pass deterministic SVG, zero external assets)
  const treatments = Object.freeze({
    glyphMatrix({ width = 760, height = 420, domain = 'code', charset, accent = '#d97706', muted = '#52525b', bg = '#121214', progress = 0.5, cell = 18 } = {}) {
      const sets = {
        finance: ['.', ':', '1', '7', '4', '0', '8', '$', '%'],
        code: ['.', ':', '/', '{', '}', '<', '>', '=', '#'],
        music: ['.', ':', 'c', 'd', 'e', 'g', 'a', '♭', '♯'],
        data: ['.', '·', ':', '|', '+', '▪', '■'],
      };
      const glyphs = Array.isArray(charset) && charset.length ? charset : (sets[domain] ?? sets.code);
      const cols = Math.floor(width / cell), rows = Math.floor(height / cell);
      const phase = Math.floor(progress * 10) * 0.45;
      const parts = [`<rect width="${width}" height="${height}" rx="12" fill="${bg}"/>`];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const nx = (c / Math.max(1, cols - 1)) * 2 - 1;
          const ny = (r / Math.max(1, rows - 1)) * 2 - 1;
          const dist = Math.hypot(nx * 1.1, ny * 1.25);
          const wave = Math.sin(nx * 3.4 - phase) * Math.cos(ny * 2.8 + phase * 0.6) * 0.35 + (1 - dist * 0.72);
          const lum = Math.max(0, Math.min(0.999, wave));
          if (lum < 0.14) continue;
          const ch = glyphs[Math.min(glyphs.length - 1, Math.floor(lum * glyphs.length))];
          const col = lum > 0.74 ? accent : muted;
          const op = (0.25 + lum * 0.75).toFixed(2);
          parts.push(`<text x="${(c * cell + cell * 0.5).toFixed(1)}" y="${(r * cell + cell * 0.75).toFixed(1)}" text-anchor="middle" fill="${col}" fill-opacity="${op}" font-size="${Math.round(cell * 0.72)}" font-family="JetBrains Mono,SF Mono,Menlo,monospace">${esc(ch)}</text>`);
        }
      }
      return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
    },
    halftone({ width = 760, height = 420, ink = '#18181b', accent = '#1f6f54', bg = '#f5f3ee', progress = 0.5, cell = 16 } = {}) {
      const cols = Math.floor(width / cell), rows = Math.floor(height / cell);
      const cx = 0.55 + Math.cos(progress * Math.PI * 2) * 0.14;
      const cy = 0.46 + Math.sin(progress * Math.PI * 2) * 0.10;
      const parts = [`<rect width="${width}" height="${height}" rx="12" fill="${bg}"/>`];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const u = c / Math.max(1, cols - 1), v = r / Math.max(1, rows - 1);
          const d = Math.hypot((u - cx) * 1.35, v - cy);
          const shade = Math.max(0, Math.min(1, 1 - d * 1.15 + Math.sin(u * 8 + v * 5) * 0.08));
          const rad = shade * (cell * 0.44);
          if (rad < 0.8) continue;
          parts.push(`<circle cx="${(c * cell + cell / 2).toFixed(1)}" cy="${(r * cell + cell / 2).toFixed(1)}" r="${rad.toFixed(2)}" fill="${shade > 0.76 ? accent : ink}" fill-opacity="${(0.2 + shade * 0.78).toFixed(2)}"/>`);
        }
      }
      return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
    },
    dither({ width = 760, height = 420, dark = '#121214', mid = '#3f3f46', light = '#e4e4e7', accent = '#d97706', progress = 0.5, cell = 10 } = {}) {
      const bayer4 = [[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]];
      const cols = Math.floor(width / cell), rows = Math.floor(height / cell);
      const parts = [`<rect width="${width}" height="${height}" rx="12" fill="${dark}"/>`];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const u = c / Math.max(1, cols - 1), v = r / Math.max(1, rows - 1);
          const val = Math.max(0, Math.min(1, 1 - Math.hypot((u - 0.5) * 1.4, (v - 0.5) * 1.2) + Math.sin(u * 5 + progress * 4) * 0.12));
          const threshold = (bayer4[r & 3][c & 3] + 0.5) / 16;
          if (val > threshold + 0.25) parts.push(`<rect x="${c * cell}" y="${r * cell}" width="${cell}" height="${cell}" fill="${val > 0.82 ? accent : light}"/>`);
          else if (val > threshold - 0.15) parts.push(`<rect x="${c * cell}" y="${r * cell}" width="${cell}" height="${cell}" fill="${mid}"/>`);
        }
      }
      return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
    },
    duotoneFilter(id = 'px-duotone', darkHex = '#121214', lightHex = '#d97706') {
      const parse = h => {
        const s = String(h).replace('#', '');
        const x = s.length === 3 ? s.split('').map(c => c + c).join('') : s.padEnd(6, '0');
        return [parseInt(x.slice(0, 2), 16) / 255, parseInt(x.slice(2, 4), 16) / 255, parseInt(x.slice(4, 6), 16) / 255];
      };
      const [dr, dg, db] = parse(darkHex), [lr, lg, lb] = parse(lightHex);
      return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><filter id="${esc(id)}"><feColorMatrix type="saturate" values="0"/><feComponentTransfer color-interpolation-filters="sRGB"><feFuncR type="table" tableValues="${dr.toFixed(3)} ${lr.toFixed(3)}"/><feFuncG type="table" tableValues="${dg.toFixed(3)} ${lg.toFixed(3)}"/><feFuncB type="table" tableValues="${db.toFixed(3)} ${lb.toFixed(3)}"/></feComponentTransfer></filter></defs></svg>`;
    },
    // Shutter-locked 35mm film grain + warm optical halation + cinema vignette (zero external textures)
    filmLook({ grain = 0.08, halation = 0.14, vignette = 0.34, t = 0, fps = 30, seed = 2026 } = {}) {
      const fIdx = Math.max(0, Math.floor((Number(t) || 0) * Math.max(1, Number(fps) || 30) + 1e-6));
      const grainSeed = ((Number(seed) || 2026) + fIdx * 31) % 997;
      const gOp = Math.max(0, Math.min(0.35, Number(grain) || 0));
      const hOp = Math.max(0, Math.min(0.45, Number(halation) || 0));
      const vOp = Math.max(0, Math.min(0.75, Number(vignette) || 0));
      return `<div class="px-film-look" aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;z-index:92;overflow:hidden">` +
        (hOp > 0 ? `<div style="position:absolute;inset:0;background:radial-gradient(ellipse 75% 58% at 50% 42%,rgba(255,168,92,${hOp.toFixed(3)}),transparent 68%);mix-blend-mode:screen"></div>` : '') +
        (vOp > 0 ? `<div style="position:absolute;inset:0;background:radial-gradient(ellipse 96% 96% at 50% 50%,transparent 52%,rgba(0,0,0,${vOp.toFixed(3)}) 100%)"></div>` : '') +
        (gOp > 0 ? `<svg width="100%" height="100%" style="position:absolute;inset:0;opacity:${gOp.toFixed(3)};mix-blend-mode:overlay"><filter id="px-grain-${grainSeed}"><feTurbulence type="fractalNoise" baseFrequency="0.78" numOctaves="2" seed="${grainSeed}"/></filter><rect width="100%" height="100%" filter="url(#px-grain-${grainSeed})"/></svg>` : '') +
        `</div>`;
    },
  });

  // Organic expressive container shapes (12-lobe scallop & 4-leaf clover SVG badges)
  const organicShapes = Object.freeze({
    scallop({ size = 180, lobes = 12, fill = '#eaddff', innerRatio = 0.86 } = {}) {
      const cx = size / 2, cy = size / 2, r = size * 0.46;
      const pts = [];
      const steps = lobes * 8;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const wave = innerRatio + (1 - innerRatio) * (0.5 + 0.5 * Math.cos(a * lobes));
        pts.push(`${(cx + Math.cos(a) * r * wave).toFixed(1)},${(cy + Math.sin(a) * r * wave).toFixed(1)}`);
      }
      return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" xmlns="http://www.w3.org/2000/svg"><polygon points="${pts.join(' ')}" fill="${fill}"/></svg>`;
    },
    clover({ size = 180, fill = '#d8e2ff' } = {}) {
      const s = size, r = s * 0.27, c = s * 0.5, d = s * 0.19;
      return `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" xmlns="http://www.w3.org/2000/svg"><circle cx="${c - d}" cy="${c - d}" r="${r}" fill="${fill}"/><circle cx="${c + d}" cy="${c - d}" r="${r}" fill="${fill}"/><circle cx="${c - d}" cy="${c + d}" r="${r}" fill="${fill}"/><circle cx="${c + d}" cy="${c + d}" r="${r}" fill="${fill}"/><rect x="${c - d}" y="${c - d}" width="${d * 2}" height="${d * 2}" fill="${fill}"/></svg>`;
    },
  });

  return Object.freeze({ palettes, quietRamps, typography, treatments, organicShapes, filmGrain, spotlight, glassCard, editorialFrame });
}

// Screen-Studio grade product demo engine: auto-zoom camera + spring-smoothed composited cursor + click ripples + callout pill
function createDemoKit(kit) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const evaluateScreencast = ({ steps = [], time = 0, duration = 6 }) => {
    const list = Array.isArray(steps) && steps.length
      ? steps.map((s, idx) => ({
        at: Number.isFinite(Number(s?.at)) ? Number(s.at) : (idx + 0.5) * (duration / Math.max(1, steps.length)),
        x: kit.clamp(Number(s?.x ?? 0.5), 0.04, 0.96),
        y: kit.clamp(Number(s?.y ?? 0.5), 0.04, 0.96),
        zoom: kit.clamp(Number(s?.zoom ?? 1), 1, 2.6),
        click: Boolean(s?.click),
        callout: typeof s?.callout === 'string' ? s.callout : '',
      })).sort((a, b) => a.at - b.at)
      : [{ at: duration * 0.35, x: 0.5, y: 0.5, zoom: 1.6, click: true, callout: 'Smart Focus' }];

    const keyframes = [{ at: 0, x: 0.18, y: 0.78, zoom: 1, click: false, callout: '' }, ...list, { ...list.at(-1), at: duration, click: false, callout: '' }];
    let seg = 0;
    for (let i = 0; i < keyframes.length - 1; i++) {
      if (time >= keyframes[i].at) seg = i;
    }
    const a = keyframes[seg], b = keyframes[Math.min(keyframes.length - 1, seg + 1)];
    const span = Math.max(0.12, b.at - a.at);
    const raw = kit.clamp((time - a.at) / span, 0, 1);
    const moveT = kit.ease.inOutCubic(kit.clamp(raw / 0.62, 0, 1));
    const zoomT = kit.ease.inOutCubic(kit.clamp(raw / 0.72, 0, 1));
    const cx = a.x + (b.x - a.x) * moveT;
    const cy = a.y + (b.y - a.y) * moveT;
    const vx = (b.x - a.x) * (moveT > 0.02 && moveT < 0.98 ? 1 : 0);
    const zoom = a.zoom + (b.zoom - a.zoom) * zoomT;
    let ripple = 0, clickScale = 1, activeCallout = '';
    for (const st of list) {
      const dt = time - st.at;
      if (st.click && dt >= 0 && dt <= 0.45) {
        ripple = dt / 0.45;
        clickScale = dt < 0.08 ? 0.84 : 1 + Math.sin(((dt - 0.08) / 0.24) * Math.PI) * 0.09 * Math.max(0, 1 - dt * 2.5);
      }
      if (st.callout && dt >= -0.1 && dt <= 1.65) activeCallout = st.callout;
    }
    return { cx, cy, zoom, swayDeg: kit.clamp(vx * 24, -14, 14), ripple, clickScale, callout: activeCallout };
  };

  const renderCursorSvg = ({ accent = '#38bdf8', scale = 1, swayDeg = 0 } = {}) =>
    `<svg width="38" height="38" viewBox="0 0 38 38" style="transform:rotate(${swayDeg.toFixed(1)}deg) scale(${scale.toFixed(3)});transform-origin:6px 5px;filter:drop-shadow(0 6px 14px rgba(0,0,0,.55))">
      <path d="M6 4 L6 31 L13.5 23.8 L19.2 34 L23.5 31.8 L17.8 21.6 L28.5 21.6 Z" fill="#ffffff" stroke="#040915" stroke-width="2.4" stroke-linejoin="round"/>
      <circle cx="8.5" cy="7.5" r="2.2" fill="${accent}"/>
    </svg>`;

  return Object.freeze({ evaluateScreencast, renderCursorSvg, esc });
}

// Cross-Scene Magic Move (FLIP shared-element morphing across data-morph-id / h1 / .name)
function createMorphKit(kit) {
  const applyMagicMove = (fromEl, toEl, progress) => {
    if (!fromEl || !toEl) return;
    const p = kit.ease.inOutCubic(kit.clamp(progress, 0, 1));
    const pairs = [];
    const byId = root => {
      const map = new Map();
      root.querySelectorAll('[data-morph-id]').forEach(el => map.set(el.getAttribute('data-morph-id'), el));
      if (!map.has('__h1') && root.querySelector('h1')) map.set('__h1', root.querySelector('h1'));
      if (!map.has('__name') && root.querySelector('.name')) map.set('__name', root.querySelector('.name'));
      return map;
    };
    const fromMap = byId(fromEl), toMap = byId(toEl);
    for (const [id, src] of fromMap.entries()) {
      const dst = toMap.get(id);
      if (!dst) continue;
      // Measure the destination without the previous seek's interpolation.
      dst.style.transform = '';
      dst.style.transformOrigin = 'center';
      const r1 = src.getBoundingClientRect(), r2 = dst.getBoundingClientRect();
      if (r1.width < 2 || r2.width < 2) continue;
      const scaleX = r2.width / dst.offsetWidth || 1, scaleY = r2.height / dst.offsetHeight || 1;
      const dx = (r1.left - r2.left + (r1.width - r2.width) / 2) / scaleX;
      const dy = (r1.top - r2.top + (r1.height - r2.height) / 2) / scaleY;
      const sx = kit.clamp(r1.width / r2.width, 0.4, 2.5), sy = kit.clamp(r1.height / r2.height, 0.4, 2.5);
      dst.style.transform = `translate3d(${(dx * (1 - p)).toFixed(2)}px, ${(dy * (1 - p)).toFixed(2)}px, 0) scale(${(1 + (sx - 1) * (1 - p)).toFixed(4)}, ${(1 + (sy - 1) * (1 - p)).toFixed(4)})`;
      src.style.opacity = String(Math.max(0, 1 - p * 2.2));
      pairs.push(id);
    }
    return pairs;
  };
  return Object.freeze({ applyMagicMove });
}

// Zero-dependency deterministic Hand-Drawn Sketch & Animated Annotations Engine
function createSketchKit(kit, version) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // The sketch runs in an isolated page. Use the seeded sequence from the audio renderer.
  const prng = seed => {
    let state = (Number(seed) || 2026) >>> 0;
    // Preserve the stroke sequence of existing projects, including animated ink.
    if (version === 1) return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      const x = Math.imul(state ^ (state >>> 15), state | 1);
      const y = x ^ (x + Math.imul(x ^ (x >>> 7), x | 61));
      return ((y ^ (y >>> 14)) >>> 0) / 4294967296;
    };
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
  };
  const jitterLinePath = (x1, y1, x2, y2, rand, roughness = 1.6, bowing = 1.2) => {
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const off = Math.min(roughness * 2.2, len * 0.045);
    const j = () => (rand() - 0.5) * 2 * off;
    const mx = (x1 + x2) / 2 + (rand() - 0.5) * bowing * 4;
    const my = (y1 + y2) / 2 + (rand() - 0.5) * bowing * 4;
    return `M ${(x1 + j()).toFixed(1)} ${(y1 + j()).toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${(x2 + j()).toFixed(1)} ${(y2 + j()).toFixed(1)}`;
  };
  const dashAttr = p => {
    const u = kit.clamp(p ?? 1, 0, 1);
    return u < 0.999 ? ` pathLength="100" stroke-dasharray="100" stroke-dashoffset="${((1 - u) * 100).toFixed(1)}"` : '';
  };
  // Deterministic 12fps Line Boil seed: produces lively hand-drawn ink wobble while staying 100% pure for parallel out-of-order workers!
  const boilSeed = (t, baseSeed = 11, boilFps = 12) => {
    if (!Number.isFinite(Number(t)) || !boilFps || boilFps <= 0) return Number(baseSeed) || 11;
    const step = Math.floor(Math.max(0, Number(t)) * Number(boilFps) + 1e-6);
    return ((Number(baseSeed) || 11) + step * 97) >>> 0;
  };
  const watercolorFilter = (id = 'px-watercolor', { scale = 5, freq = 0.035, seed = 7 } = {}) =>
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><filter id="${esc(id)}" x="-8%" y="-8%" width="116%" height="116%"><feTurbulence type="fractalNoise" baseFrequency="${Number(freq).toFixed(4)}" numOctaves="3" seed="${Number(seed) || 7}" result="noise"/><feDisplacementMap in="SourceGraphic" in2="noise" scale="${Number(scale) || 5}" xChannelSelector="R" yChannelSelector="G" result="edge"/><feGaussianBlur in="edge" stdDeviation="0.45" result="soft"/><feMerge><feMergeNode in="soft"/><feMergeNode in="edge"/></feMerge></filter></defs></svg>`;
  const paperOverlay = ({ opacity = 0.14, warm = true, seed = 41 } = {}) =>
    `<div class="px-paper-overlay" aria-hidden="true" style="position:absolute;inset:0;pointer-events:none;z-index:91;opacity:${Math.max(0, Math.min(0.45, Number(opacity) || 0.14)).toFixed(3)};mix-blend-mode:multiply;background:${warm ? '#efe6d4' : '#e8e8e6'}"><svg width="100%" height="100%"><filter id="px-paper-${seed}"><feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="4" seed="${seed}"/><feColorMatrix type="saturate" values="0.15"/></filter><rect width="100%" height="100%" filter="url(#px-paper-${seed})"/></svg></div>`;

  const line = (x1, y1, x2, y2, { color = '#f4f4f5', strokeWidth = 2.4, roughness = 1.5, progress = 1, seed = 11, t, boilFps = 0 } = {}) => {
    const rand = prng(boilFps ? boilSeed(t, seed, boilFps) : seed);
    const p1 = jitterLinePath(x1, y1, x2, y2, rand, roughness, 1.1);
    const p2 = jitterLinePath(x1, y1, x2, y2, rand, roughness * 1.1, 1.4);
    const u1 = kit.clamp(progress * 1.35, 0, 1), u2 = kit.clamp((progress - 0.22) * 1.35, 0, 1);
    return `<g fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round">` +
      `<path d="${p1}" stroke-width="${strokeWidth}"${dashAttr(u1)}/>` +
      `<path d="${p2}" stroke-width="${(strokeWidth * 0.65).toFixed(2)}" opacity="0.65"${dashAttr(u2)}/>` +
      `</g>`;
  };

  const rect = (x, y, w, h, { color = '#f4f4f5', fill = 'none', hachure = false, strokeWidth = 2.2, roughness = 1.5, progress = 1, seed = 23 } = {}) => {
    const rand = prng(seed);
    const parts = [];
    if (fill !== 'none') parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${fill}"/>`);
    if (hachure) {
      const gap = 10;
      const lines = [];
      for (let d = -h; d < w; d += gap) {
        const ax = Math.max(x, x + d), ay = y + Math.max(0, -d);
        const bx = Math.min(x + w, x + d + h), by = y + Math.min(h, w - d);
        if (bx > ax + 2 && by > ay + 2) lines.push(jitterLinePath(ax, ay, bx, by, rand, 0.9, 0.7));
      }
      parts.push(`<path d="${lines.join(' ')}" fill="none" stroke="${color}" stroke-opacity="0.18" stroke-width="1.3"${dashAttr(progress)}/>`);
    }
    const edges = [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]];
    edges.forEach(([a, b, c, d], idx) => {
      const ep = kit.clamp((progress * 4) - idx, 0, 1);
      if (ep > 0) parts.push(line(a, b, c, d, { color, strokeWidth, roughness, progress: ep, seed: seed + idx * 17 }));
    });
    return `<g>${parts.join('')}</g>`;
  };

  const ellipse = (cx, cy, rx, ry, { color = '#d97706', strokeWidth = 2.8, progress = 1, seed = 37 } = {}) => {
    const rand = prng(seed);
    const pts = [];
    const steps = 28;
    for (let i = 0; i <= steps + 3; i++) {
      const a = (i / steps) * Math.PI * 2 - 0.35;
      const rj = 1 + (rand() - 0.5) * 0.08;
      pts.push(`${(cx + Math.cos(a) * rx * rj).toFixed(1)},${(cy + Math.sin(a) * ry * rj).toFixed(1)}`);
    }
    return `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr(progress)}/>`;
  };

  const arrow = (x1, y1, x2, y2, { color = '#d97706', strokeWidth = 2.4, progress = 1, seed = 53 } = {}) => {
    const rand = prng(seed);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = 13;
    const h1x = x2 - head * Math.cos(angle - 0.48), h1y = y2 - head * Math.sin(angle - 0.48);
    const h2x = x2 - head * Math.cos(angle + 0.48), h2y = y2 - head * Math.sin(angle + 0.48);
    const pShaft = kit.clamp(progress * 1.25, 0, 1);
    const pHead = kit.clamp((progress - 0.72) / 0.28, 0, 1);
    return `<g fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round">` +
      `<path d="${jitterLinePath(x1, y1, x2, y2, rand, 1.3, 1.6)}"${dashAttr(pShaft)}/>` +
      (pHead > 0 ? `<path d="M ${h1x.toFixed(1)} ${h1y.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${h2x.toFixed(1)} ${h2y.toFixed(1)}"${dashAttr(pHead)}/>` : '') +
      `</g>`;
  };

  // 7 animated hand-drawn annotations: underline | circle | box | highlight | strike | cross | bracket
  const annotate = ({ kind = 'underline', x = 0, y = 0, w = 180, h = 44, color = '#d97706', strokeWidth = 3, progress = 1, seed = 71 } = {}) => {
    const p = kit.ease.outCubic(kit.clamp(progress, 0, 1));
    if (p <= 0.01) return '';
    if (kind === 'circle') return ellipse(x + w / 2, y + h / 2, w * 0.58, h * 0.68, { color, strokeWidth, progress: p, seed });
    if (kind === 'box') return rect(x - 6, y - 4, w + 12, h + 8, { color, strokeWidth, progress: p, seed });
    if (kind === 'highlight') {
      return `<rect x="${(x - 4).toFixed(1)}" y="${(y + h * 0.14).toFixed(1)}" width="${((w + 8) * p).toFixed(1)}" height="${(h * 0.78).toFixed(1)}" rx="4" fill="${color}" fill-opacity="0.26" transform="rotate(-0.6 ${x} ${y})"/>`;
    }
    if (kind === 'strike') return line(x - 4, y + h * 0.52, x + w + 4, y + h * 0.48, { color, strokeWidth, progress: p, seed });
    if (kind === 'cross') {
      const p1 = kit.clamp(p * 2, 0, 1), p2 = kit.clamp((p - 0.5) * 2, 0, 1);
      return line(x, y, x + w, y + h, { color, strokeWidth, progress: p1, seed }) + (p2 > 0 ? line(x + w, y, x, y + h, { color, strokeWidth, progress: p2, seed: seed + 9 }) : '');
    }
    if (kind === 'bracket') {
      const bx = x + w + 10;
      const d = `M ${bx - 8} ${y} Q ${bx + 4} ${y} ${bx + 4} ${y + h * 0.3} L ${bx + 4} ${y + h * 0.7} Q ${bx + 4} ${y + h} ${bx - 8} ${y + h}`;
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round"${dashAttr(p)}/>`;
    }
    return line(x, y + h + 4, x + w, y + h + 2, { color, strokeWidth, progress: p, seed });
  };

  return Object.freeze({ line, rect, ellipse, arrow, annotate, boilSeed, watercolorFilter, paperOverlay });
}

// Declarative infographic engine: timeline, funnel, pyramid, quadrant, steps and KPI wall.
function createInfographicKit(kit) {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const render = ({ kind = 'timeline', items = [], progress = 1, accent = '#d97706', text = '#f4f4f5', muted = '#a1a1aa', card = '#18181b', border = 'rgba(255,255,255,0.10)', width = 1040, height = 500, sketch = false, sketchKit = null } = {}) => {
    const list = (Array.isArray(items) && items.length ? items : [
      { label: 'Brief', value: '01', sub: 'Structured intent' },
      { label: 'Design', value: '02', sub: 'Visual refinement' },
      { label: 'Export', value: '03', sub: 'Multi-channel export' },
    ]).slice(0, 6);
    const p = kit.ease.outCubic(kit.clamp(progress, 0, 1));
    const parts = [];
    const mono = 'JetBrains Mono,SF Mono,Menlo,monospace';
    const sans = 'SF Pro Text,Inter,PingFang SC,system-ui,sans-serif';

    if (kind === 'kpis') {
      const n = list.length;
      const cols = width < height ? (n > 3 ? 2 : 1) : n > 4 ? 3 : n;
      const rows = Math.ceil(n / cols);
      const gap = Math.min(width, height) * .045;
      const w = (width - gap * (cols + 1)) / cols;
      const h = (height - gap * (rows + 1)) / rows;
      const size = Math.min(w, h);
      const fit = (s, max) => Math.min(max, w * .82 / Math.max(1, Array.from(String(s)).reduce((a,c) => a + (c.charCodeAt(0) < 128 ? .64 : 1), 0)));
      list.forEach((it, i) => {
        const u = kit.ease.outCubic(kit.clamp(progress * 1.5 - .1 * i));
        const x = gap + (i % cols) * (w + gap);
        const y = gap + Math.floor(i / cols) * (h + gap) + (1 - u) * size * .12;
        const ink = i === 0 ? accent : text;
        parts.push(`<g opacity="${u.toFixed(4)}" transform="translate(${x},${y})" text-anchor="middle" font-family="${sans}">
          <rect width="${w}" height="${h}" rx="${size * .055}" fill="${card}" stroke="${i === 0 ? accent : border}" stroke-width="2"/>
          <rect width="${w * .24}" x="${w * .38}" height="${size * .014}" fill="${ink}"/>
          <text x="${w / 2}" y="${h * .24}" fill="${muted}" font-size="${fit(it.label, size * .102)}">${esc(it.label)}</text>
          <text x="${w / 2}" y="${h * .63}" fill="${ink}" font-size="${fit(it.value, size * .28)}" font-weight="750">${esc(it.value)}</text>
          <text x="${w / 2}" y="${h * .83}" fill="${muted}" font-size="${fit(it.sub, size * .084)}">${esc(it.sub)}</text>
        </g>`);
      });
    } else if (kind === 'funnel') {
      const n = list.length;
      const rowH = Math.min(82, Math.floor((height - 48) / n));
      const gap = 10;
      const maxW = width * 0.72;
      const cx = width * 0.46;
      list.forEach((it, idx) => {
        const sp = kit.ease.outCubic(kit.clamp((progress * 1.35) - idx * 0.14, 0, 1));
        const topW = maxW * (1 - (idx / n) * 0.56);
        const botW = maxW * (1 - ((idx + 1) / n) * 0.56);
        const y = 24 + idx * rowH;
        const h = rowH - gap;
        const isLast = idx === n - 1;
        const fill = isLast ? accent : card;
        const txtCol = isLast ? '#0b0c0e' : text;
        const pts = `${(cx - (topW / 2) * sp).toFixed(1)},${y} ${(cx + (topW / 2) * sp).toFixed(1)},${y} ${(cx + (botW / 2) * sp).toFixed(1)},${y + h} ${(cx - (botW / 2) * sp).toFixed(1)},${y + h}`;
        parts.push(`<g opacity="${sp.toFixed(3)}">
          <polygon points="${pts}" fill="${fill}" stroke="${isLast ? accent : border}" stroke-width="1.2"/>
          <text x="${cx}" y="${y + h * 0.58}" text-anchor="middle" fill="${txtCol}" font-size="21" font-weight="600" font-family="${sans}">${esc(it.label)}</text>
          ${it.value ? `<text x="${(cx + maxW * 0.54).toFixed(1)}" y="${y + h * 0.54}" fill="${isLast ? accent : text}" font-size="24" font-weight="700" font-family="${mono}">${esc(it.value)}</text>` : ''}
          ${it.sub ? `<text x="${(cx + maxW * 0.54).toFixed(1)}" y="${y + h * 0.84}" fill="${muted}" font-size="14" font-family="${sans}">${esc(it.sub)}</text>` : ''}
        </g>`);
      });
    } else if (kind === 'pyramid') {
      const n = list.length;
      const rowH = Math.min(86, Math.floor((height - 48) / n));
      const cx = width * 0.36;
      const maxW = width * 0.56;
      list.forEach((it, idx) => {
        const sp = kit.ease.outCubic(kit.clamp((progress * 1.35) - idx * 0.14, 0, 1));
        const topW = maxW * ((idx + 0.15) / n);
        const botW = maxW * ((idx + 1) / n);
        const y = 24 + idx * rowH;
        const h = rowH - 8;
        const isTop = idx === 0;
        const pts = `${(cx - topW / 2).toFixed(1)},${y} ${(cx + topW / 2).toFixed(1)},${y} ${(cx + botW / 2).toFixed(1)},${y + h} ${(cx - botW / 2).toFixed(1)},${y + h}`;
        const lx = cx + botW / 2 + 18;
        parts.push(`<g opacity="${sp.toFixed(3)}" transform="translate(0,${((1 - sp) * 14).toFixed(1)})">
          <polygon points="${pts}" fill="${isTop ? accent : card}" stroke="${isTop ? accent : border}" stroke-width="1.2"/>
          <text x="${cx}" y="${y + h * 0.60}" text-anchor="middle" fill="${isTop ? '#0b0c0e' : text}" font-size="18" font-weight="600" font-family="${sans}">0${idx + 1}</text>
          <line x1="${(cx + botW / 2).toFixed(1)}" y1="${y + h / 2}" x2="${(lx + 24).toFixed(1)}" y2="${y + h / 2}" stroke="${isTop ? accent : border}" stroke-width="1.5"/>
          <text x="${(lx + 34).toFixed(1)}" y="${y + h * 0.46}" fill="${isTop ? accent : text}" font-size="22" font-weight="600" font-family="${sans}">${esc(it.label)}${it.value ? ' · ' + esc(it.value) : ''}</text>
          ${it.sub ? `<text x="${(lx + 34).toFixed(1)}" y="${y + h * 0.78}" fill="${muted}" font-size="15" font-family="${sans}">${esc(it.sub)}</text>` : ''}
        </g>`);
      });
    } else if (kind === 'quadrant') {
      const padX = 90, padY = 44;
      const qw = (width - padX * 2) / 2, qh = (height - padY * 2) / 2;
      const mx = padX + qw, my = padY + qh;
      parts.push(`<rect x="${padX}" y="${padY}" width="${qw * 2}" height="${qh * 2}" rx="14" fill="${card}" stroke="${border}"/>`);
      parts.push(`<line x1="${padX}" y1="${my}" x2="${padX + qw * 2}" y2="${my}" stroke="${border}" stroke-width="1.5"/>`);
      parts.push(`<line x1="${mx}" y1="${padY}" x2="${mx}" y2="${padY + qh * 2}" stroke="${border}" stroke-width="1.5"/>`);
      const coords = [[padX + qw + 24, padY + 28, true], [padX + 24, padY + 28, false], [padX + 24, my + 28, false], [padX + qw + 24, my + 28, false]];
      list.slice(0, 4).forEach((it, idx) => {
        const [qx, qy, hero] = coords[idx];
        const sp = kit.ease.outCubic(kit.clamp((progress * 1.4) - idx * 0.14, 0, 1));
        parts.push(`<g opacity="${sp.toFixed(3)}">
          ${hero ? `<rect x="${mx + 6}" y="${padY + 6}" width="${qw - 12}" height="${qh - 12}" rx="10" fill="${accent}" fill-opacity="0.11" stroke="${accent}" stroke-opacity="0.45"/>` : ''}
          <circle cx="${qx + 8}" cy="${qy + 12}" r="6" fill="${hero ? accent : muted}"/>
          <text x="${qx + 24}" y="${qy + 18}" fill="${hero ? accent : text}" font-size="22" font-weight="600" font-family="${sans}">${esc(it.label)}</text>
          ${it.value ? `<text x="${qx + 24}" y="${qy + 54}" fill="${text}" font-size="28" font-weight="700" font-family="${mono}">${esc(it.value)}</text>` : ''}
          ${it.sub ? `<text x="${qx + 24}" y="${qy + 86}" fill="${muted}" font-size="16" font-family="${sans}">${esc(it.sub.slice(0, 28))}</text>` : ''}
        </g>`);
        if (hero && sketch && sketchKit) {
          parts.push(sketchKit.annotate({ kind: 'circle', x: qx + 14, y: qy - 6, w: 220, h: 42, color: accent, progress: sp, seed: 91 }));
        }
      });
    } else if (kind === 'steps') {
      const n = list.length;
      const gap = 18;
      const cardW = Math.floor((width - 32 - gap * (n - 1)) / n);
      const baseH = height - 80;
      list.forEach((it, idx) => {
        const sp = kit.ease.outCubic(kit.clamp((progress * 1.4) - idx * 0.12, 0, 1));
        const x = 16 + idx * (cardW + gap);
        const rise = (idx / Math.max(1, n - 1)) * 68;
        const y = 84 - rise;
        const h = Math.min(baseH - 20, 290 + rise * 0.35);
        const isLast = idx === n - 1;
        parts.push(`<g opacity="${sp.toFixed(3)}" transform="translate(0,${((1 - sp) * 22).toFixed(1)})">
          <rect x="${x}" y="${y.toFixed(1)}" width="${cardW}" height="${h.toFixed(1)}" rx="14" fill="${card}" stroke="${isLast ? accent : border}" stroke-width="${isLast ? 1.8 : 1}"/>
          <text x="${x + 22}" y="${(y + 42).toFixed(1)}" fill="${isLast ? accent : muted}" font-size="16" font-weight="700" font-family="${mono}">0${idx + 1}</text>
          <text x="${x + 22}" y="${(y + 84).toFixed(1)}" fill="${text}" font-size="22" font-weight="600" font-family="${sans}">${esc(it.label.slice(0, 14))}</text>
          ${it.value ? `<text x="${x + 22}" y="${(y + 132).toFixed(1)}" fill="${isLast ? accent : text}" font-size="30" font-weight="700" font-family="${mono}">${esc(it.value)}</text>` : ''}
          ${it.sub ? `<text x="${x + 22}" y="${(y + 174).toFixed(1)}" fill="${muted}" font-size="15" font-family="${sans}">${esc(it.sub.slice(0, 18))}</text>` : ''}
        </g>`);
      });
    } else {
      // Default: horizontal editorial timeline with alternating cards & animated spine
      const n = list.length;
      const padX = 76;
      const cy = height / 2;
      const span = width - padX * 2;
      parts.push(`<line x1="${padX}" y1="${cy}" x2="${(padX + span * p).toFixed(1)}" y2="${cy}" stroke="${accent}" stroke-width="3" stroke-linecap="round"/>`);
      list.forEach((it, idx) => {
        const sp = kit.ease.outCubic(kit.clamp((progress * 1.35) - idx * 0.14, 0, 1));
        const x = padX + (n > 1 ? (idx / (n - 1)) * span : span / 2);
        const up = idx % 2 === 0;
        const cw = Math.min(240, Math.floor((width - 60) / Math.max(2, n * 0.72)));
        const ch = 128;
        const cx = Math.max(12, Math.min(width - cw - 12, x - cw / 2));
        const cyCard = up ? cy - 34 - ch : cy + 34;
        parts.push(`<g opacity="${sp.toFixed(3)}">
          <line x1="${x.toFixed(1)}" y1="${cy}" x2="${x.toFixed(1)}" y2="${up ? cy - 34 : cy + 34}" stroke="${border}" stroke-width="1.5"/>
          <circle cx="${x.toFixed(1)}" cy="${cy}" r="8" fill="${idx === n - 1 ? accent : card}" stroke="${accent}" stroke-width="2.5"/>
          <rect x="${cx.toFixed(1)}" y="${cyCard.toFixed(1)}" width="${cw}" height="${ch}" rx="12" fill="${card}" stroke="${idx === n - 1 ? accent : border}"/>
          ${it.value ? `<text x="${(cx + 18).toFixed(1)}" y="${(cyCard + 32).toFixed(1)}" fill="${accent}" font-size="15" font-weight="700" font-family="${mono}">${esc(it.value)}</text>` : ''}
          <text x="${(cx + 18).toFixed(1)}" y="${(cyCard + 64).toFixed(1)}" fill="${text}" font-size="20" font-weight="600" font-family="${sans}">${esc(it.label.slice(0, 14))}</text>
          ${it.sub ? `<text x="${(cx + 18).toFixed(1)}" y="${(cyCard + 96).toFixed(1)}" fill="${muted}" font-size="14" font-family="${sans}">${esc(it.sub.slice(0, 18))}</text>` : ''}
        </g>`);
      });
    }
    return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${parts.join('')}</svg>`;
  };
  return Object.freeze({ render });
}

// Crisp 2.5D Real-Page Camera using layout-level CSS zoom (prevents GPU-upscaled 3D text blur!)
// Formula: Tx = (viewportW / 2) / zoom - focusX, Ty = (viewportH / 2) / zoom - focusY
export function createPageCam(kit) {
  return Object.freeze({
    compute({ viewportW = 1920, viewportH = 1080, focusX = 960, focusY = 540, zoom = 1, tiltX = 0, tiltY = 0, perspective = 1600 } = {}) {
      const z = Math.max(0.5, Math.min(4, Number(zoom) || 1));
      const tx = (viewportW / 2) / z - focusX;
      const ty = (viewportH / 2) / z - focusY;
      const hasTilt = Math.abs(tiltX) > 0.01 || Math.abs(tiltY) > 0.01;
      const transform = hasTilt
        ? `perspective(${perspective}px) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`
        : `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
      return { zoom: z, tx, ty, style: `zoom:${z.toFixed(4)};transform:${transform};transform-origin:0 0;` };
    },
    interpolate(t, keyframes = [], { viewportW = 1920, viewportH = 1080 } = {}) {
      if (!keyframes.length) return this.compute({ viewportW, viewportH });
      const sorted = [...keyframes].sort((a, b) => a.at - b.at);
      if (t <= sorted[0].at) return this.compute({ viewportW, viewportH, ...sorted[0] });
      if (t >= sorted.at(-1).at) return this.compute({ viewportW, viewportH, ...sorted.at(-1) });
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i], b = sorted[i + 1];
        if (t >= a.at && t <= b.at) {
          const p = kit.ease.inOutCubic(kit.clamp((t - a.at) / Math.max(1e-6, b.at - a.at), 0, 1));
          const lerp = (u, v) => u + (v - u) * p;
          return this.compute({
            viewportW, viewportH,
            focusX: lerp(a.focusX ?? viewportW / 2, b.focusX ?? viewportW / 2),
            focusY: lerp(a.focusY ?? viewportH / 2, b.focusY ?? viewportH / 2),
            zoom: lerp(a.zoom ?? 1, b.zoom ?? 1),
            tiltX: lerp(a.tiltX ?? 0, b.tiltX ?? 0),
            tiltY: lerp(a.tiltY ?? 0, b.tiltY ?? 0),
          });
        }
      }
      return this.compute({ viewportW, viewportH, ...sorted.at(-1) });
    },
  });
}

// Accelerating card-dealing physical metaphor curve (non-linear acceleration + guaranteed end hold)
export function cardDeal(index, total, t, { duration = 2.4, holdEnd = 0.5, itemDuration = 0.36 } = {}) {
  const activeSpan = Math.max(0.4, duration - holdEnd);
  const ratio = total > 1 ? index / (total - 1) : 0;
  // Accelerating start curve: earlier cards take longer, later cards deal rapidly
  const start = activeSpan * (1 - Math.pow(1 - ratio, 1.55)) * 0.78;
  const p = clamp((t - start) / Math.max(0.08, itemDuration), 0, 1);
  return ease.outBack(p);
}

// Shutter-locked integer frame index: stays constant across motion-blur subframes so jitter/grain never double-exposes.
export function frameIdx(t, fps = 30) {
  return Math.max(0, Math.floor((Number(t) || 0) * Math.max(1, Number(fps) || 30) + 1e-6));
}

// Odometer-style mechanical digit roller string/digits helper
export function digitRoll(from, to, progress, { decimals = 0, prefix = '', suffix = '' } = {}) {
  const p = ease.outExpo(clamp(progress, 0, 1));
  const val = from + (to - from) * p;
  const formatted = decimals > 0 ? val.toFixed(decimals) : Math.round(val).toLocaleString('en-US');
  return `${prefix}${formatted}${suffix}`;
}

// A compact recording shared by all takes. Numeric channels use world units and unwrapped angles.
// Only the simulation advances time. Seeking, reframing and auditioning cannot trigger another impact.
export function motionTrace({duration,hz=120,initial,step}) {
  const keys=Object.keys(initial??{});
  if(!Number.isFinite(duration)||duration<=0||duration>180||!Number.isInteger(hz)||hz<1||hz>480||
      !keys.length||typeof step!=='function')throw new TypeError('请指定有效的时长、步频、初始数值和运动函数。');
  const count=Math.ceil(duration*hz);
  if((count+1)*keys.length>4_000_000)throw new RangeError('运动记录过长，请缩短片段或减少记录的通道。');
  const data=new Float64Array((count+1)*keys.length);
  const events=[];
  function write(index,state) {
    for(let k=0;k<keys.length;k++){
      const n=state?.[keys[k]];
      if(!Number.isFinite(n))throw new TypeError('运动通道 '+keys[k]+' 在第 '+index+' 步没有有限值。');
      data[index*keys.length+k]=n;
    }
  }
  let state={...initial};
  write(0,state);
  for(let i=1;i<=count;i++){
    const time=Math.min(duration,i/hz);
    const dt=time-(i-1)/hz;
    const next=step(state,dt,time,name=>{
      if(typeof name!=='string'||!name.trim()||events.length>=10000)throw new TypeError('请为有限个关键动作命名。');
      events.push(Object.freeze({name,time}));
    });
    if(next!==undefined)state=next;
    write(i,state);
  }
  function at(time) {
    if(!Number.isFinite(time))throw new TypeError('请指定有效的动作时间。');
    const t=Math.min(duration,Math.max(0,time));
    const i=Math.min(count-1,Math.floor(t*hz));
    const u=Math.min(1,Math.max(0,(t-i/hz)/(Math.min(duration,(i+1)/hz)-i/hz)));
    const offset=i*keys.length;
    return Object.fromEntries(keys.map((key,k)=>{
      const a=data[offset+k],b=data[offset+keys.length+k];
      return [key,u===1?b:a+(b-a)*u];
    }));
  }
  return Object.freeze({duration,hz,at,events:Object.freeze(events)});
}


export function kitClientScript(width, height, vibe = null, take = 'master', beats = [], fps = 30, typefaces, sketchVersion = 2) {
  const fonts=filmFonts(typefaces);
  for(const k of ['title','caption','body'])fonts[k]=fonts[k].replaceAll('"',"'");
  const easeSource = `{${Object.entries(ease).map(([k, fn]) => `${k}:${fn.toString()}`).join(',')}}`;
  const initialVibe = JSON.stringify(normalizeVibe(vibe) ?? { energy: 1, typeScale: 1, glow: 1 });
  return `(function(){
    const ease = Object.freeze(${easeSource});
    const clamp = ${clamp.toString()};
    const spring = ${spring.toString()};
    const interpolate = ${interpolate.toString()};
    const stagger = ${stagger.toString()};
    const typewriter = ${typewriter.toString()};
    const counter = ${counter.toString()};
    const pathDraw = ${pathDraw.toString()};
    const camera = ${camera.toString()};
    const cameraRig = ${cameraRig.toString()};
    const motionPhase = ${motionPhase.toString()};
    const motionPath = ${motionPath.toString()};
    const handoff = ${handoff.toString()};
    const titleSafety = ${titleSafety.toString()};
    const contactClock = ${contactClock.toString()};
    const contactRig = ${contactRig.toString()};
    const rigidRig = ${rigidRig.toString()};
    const actionRig = ${actionRig.toString()};
    const actionCamera = ${actionCamera.toString()};
    const observationTrack = ${observationTrack.toString()};
    const photoView = ${photoView.toString()};
    const propagation = ${propagation.toString()};
    const illustration = ${illustration.toString()};
    const motionTake = ${motionTake.toString()};
    const light = (${studioLight.toString()})();
    const makeSequence = ${actionSequence.toString()};
    const actionBeats = JSON.parse(${JSON.stringify(JSON.stringify(beats)).replace(/</g,'\\u003c')});
    function actionBeat(shotId){
      const beat=actionBeats.find(b=>b?.shotId===shotId);
      if(!beat||typeof shotId!=='string')throw new TypeError('请使用当前分镜中设置了动作跟踪的镜头编号。');
      return Object.freeze({...beat});
    }
    const actionSequence = ({rig,beats=actionBeats})=>makeSequence({
      width:${Number(width)||1920},height:${Number(height)||1080},fps:${Number(fps)||30},rig,beats,take
    });
    function actionStage({rig,draw,edits,...options}){
      if(edits)rig=rig.edit?rig.edit(edits):motionTake({rig,edits});
      if(typeof draw!=='function')throw new TypeError('请提供绘制场景的 draw 函数。');
      if(rig?.events?.some(e=>Number.isFinite(e.normalSpeed))){
        const read=rig.at,rate=${Number(fps)||30},span=rig.duration*rate;
        const last=Math.max(0,Math.round(span)-1),clock=contactClock(rig.events,0,rig.duration,span,last);
        const events=rig.events.map(e=>({...e,time:Math.min(last,Math.round(e.time*rate))/rate}));
        const bySubject=new Map(),initial=read(0);
        for(const e of events)if(e.other&&!initial[e.other]?.fixed)for(const id of [e.subject,e.other]){
          if(!bySubject.has(id))bySubject.set(id,[]);
          bySubject.get(id).push({id:e.subject===id?e.other:e.subject,time:e.time});
        }
        // Protect both sides of an exchange, including simultaneous partners.
        const partners=(id,t)=>(bySubject.get(id)??[]).filter(e=>Math.abs(t-e.time)<=.14).map(e=>e.id);
        rig={...rig,at:t=>read(clock(t)),events,partners};
      }
      const camera=options.subject===undefined?actionSequence({rig,beats:options.beats}):
        actionCamera({...options,rig,take,width:${Number(width)||1920},height:${Number(height)||1080}});
      window.pixeloopWorldAt=rig.at;
      window.pixeloopSubjectBounds=t=>camera.at(t).bounds;
      // Read on sound requests only. Pan follows the selected camera.
      window.pixeloopActionEvents=()=> (rig.events??[]).map(({time,subject,name,material,space,normalSpeed,x:hitX,y:hitY})=>{
        const view=camera.at(time),[x,,w]=view.bounds[subject];
        const center=Number.isFinite(hitX)&&Number.isFinite(hitY)?view.project({x:hitX,y:hitY,z:0}).x:x+w/2;
        const dt=Math.min(1/120,time);
        const p=rig.at(time)[subject],prev=rig.at(time-dt)[subject];
        const velocity=Number.isFinite(normalSpeed)?clamp(normalSpeed/${Number(height)||1080},0,1):dt?Math.min(1,Math.hypot(p.x-prev.x,p.y-prev.y,(p.z??0)-(prev.z??0))/dt/${Number(height)||1080}):0;
        const distance=clamp(.33-(p.z||0)/${Number(width)||1920},0,1);
        return {time,subject,name,material,space,velocity,distance,pan:clamp(2*center/${Number(width)||1920}-1,-1,1)*.8};
      });
      window.pixeloopFrame=t=>draw(camera.at(t),t);
      return camera;
    }
    const take = ${JSON.stringify(take).replace(/</g,'\\u003c')};
    const motionTrace = ${motionTrace.toString()};
    const morphPoints = ${morphPoints.toString()};
    const resolveElementTimeline = ${resolveElementTimeline.toString()};
    const frameSpec = ${frameSpec.toString()};
    const tokens = frameSpec(${Number(width) || 1920}, ${Number(height) || 1080});
    const frameSubject = (bounds,options)=>(${frameSubject.toString()})(tokens.width,tokens.height,bounds,options);
    const baseVibe = ${initialVibe};
    const qs = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
    const vibe = Object.freeze({
      ...baseVibe,
      energy: qs && qs.has('vibe_energy') ? clamp(Number(qs.get('vibe_energy')) || baseVibe.energy, 0.5, 2) : baseVibe.energy,
      typeScale: qs && qs.has('vibe_scale') ? clamp(Number(qs.get('vibe_scale')) || baseVibe.typeScale, 0.75, 1.5) : baseVibe.typeScale,
      glow: qs && qs.has('vibe_glow') ? clamp(Number(qs.get('vibe_glow')) || baseVibe.glow, 0, 2) : baseVibe.glow,
    });
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.style.setProperty('--pl-energy', String(vibe.energy));
      document.documentElement.style.setProperty('--pl-type-scale', String(vibe.typeScale));
      document.documentElement.style.setProperty('--pl-glow', String(vibe.glow));
    }
    window.pixeloopVibe = vibe;
    const baseKit = {
      fonts:Object.freeze(${JSON.stringify(fonts)}),
      ease, clamp, spring, interpolate, stagger, typewriter, counter, pathDraw, camera, cameraRig, motionPhase, motionPath, handoff, morphPoints,
      audio:Object.freeze({pulse:t=>window.pixeloopAudioPulse?.(t)??0,
        spectrum:t=>window.pixeloopAudioSpectrum?.(t)??[0,0,0,0]}),
      timeline: resolveElementTimeline, motionTrace, motionTake, compare:observationTrack, photoView, propagation, illustration, titleSafety, contactRig, rigidRig, contactClock, actionRig, actionCamera, actionBeat, actionSequence, actionStage, take, frameSpec, frameSubject, tokens, light, vibe,
    };
    const createUiKit = ${createUiKit.toString()};
    const createGlbReader = ${createGlbReader.toString()};
    const createThreeDKit = ${createThreeDKit.toString()};
    const createParallaxKit = ${createParallaxKit.toString()};
    const createVisualData = ${createVisualData.toString()};
    const data = createVisualData();
    const createMathKit = ${createMathKit.toString()};
    const qrSvg = ${qrSvg.toString()};
    const createCraftKit = ${createCraftKit.toString()};
    const createDemoKit = ${createDemoKit.toString()};
    const createMorphKit = ${createMorphKit.toString()};
    const createSketchKit = ${createSketchKit.toString()};
    const createInfographicKit = ${createInfographicKit.toString()};
    const createPageCam = ${createPageCam.toString()};
    const cardDeal = ${cardDeal.toString()};
    const digitRoll = ${digitRoll.toString()};
    const frameIdx = ${frameIdx.toString()};
    const sketchKit = createSketchKit(baseKit, ${sketchVersion === 1 ? 1 : 2});
    window.pixeloopKit = Object.freeze({
      ...baseKit,
      ui: createUiKit(baseKit),
      threeD: createThreeDKit(baseKit, createGlbReader()),
      parallax: createParallaxKit(baseKit),
      data,
      math: createMathKit(baseKit, data),
      ad: Object.freeze({ qrSvg, validateUrl: data.ctaUrl }),
      craft: createCraftKit(baseKit),
      demo: createDemoKit(baseKit),
      morph: createMorphKit(baseKit),
      sketch: sketchKit,
      infographic: createInfographicKit(baseKit),
      pageCam: createPageCam(baseKit),
      cardDeal,
      digitRoll,
      frameIdx,
    });
  })();`;
}
