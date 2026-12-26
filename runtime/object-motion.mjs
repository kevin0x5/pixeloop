import { Invalid } from './domain.mjs';

export const motionTimings = ['smooth', 'pass', 'stop', 'impact', 'hold'];
const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
const point = p => p && unit(p.x) && unit(p.y);

export function contactRanges(input, frames, owner = false) {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 12) throw new Invalid('每个对象最多可声明十二段接触动作。');
  let last = -1;
  return input.map(range => {
    if (!range || !Number.isInteger(range.from) || !Number.isInteger(range.through) ||
        range.from <= last || range.through < range.from || range.through >= frames ||
        owner && typeof range.joint !== 'string') throw new Invalid('接触区间须在镜头内按顺序排列，结束帧包含在内。');
    last = range.through;
    return {from: range.from, through: range.through, ...(owner && {joint: range.joint})};
  });
}

export function compileJoint(input, frames) {
  if (!point(input?.tip) || !unit(input.upper) || !unit(input.lower) || !input.upper || !input.lower ||
      ![-1,1].includes(input.bend ?? 1)) throw new Invalid('关节需要两段正长度、弯曲朝向和有效的末端位置。');
  const keys = input.tip.keyframes ?? [];
  if (!Array.isArray(keys) || keys.length > 12) throw new Invalid('关节末端最多可安排十二个关键帧。');
  let last = 0;
  const keyframes = keys.map(k => {
    if (!point(k) || !Number.isInteger(k.frame) || k.frame <= last || k.frame >= frames ||
        !motionTimings.includes(k.timing ?? 'smooth')) throw new Invalid('关节末端关键帧需要递增帧号、有效位置与速度方式。');
    last = k.frame;
    return {frame: k.frame, x:k.x, y:k.y, ...(k.timing && {timing:k.timing})};
  });
  return {upper:input.upper, lower:input.lower, bend:input.bend ?? 1,
    tip:{x:input.tip.x, y:input.tip.y, keyframes}, supports:contactRanges(input.supports, frames)};
}

// All points and both lengths use the caller's coordinate system.
export function solveJoint(root,goal,a,b,bend=1) {
  const dx=goal.x-root.x, dy=goal.y-root.y, distance=Math.hypot(dx,dy);
  const reach=Math.min(a+b,Math.max(Math.abs(a-b),distance));
  const ux=distance?dx/distance:1, uy=distance?dy/distance:0;
  const along=reach?(a*a-b*b+reach*reach)/(2*reach):0;
  const side=Math.sqrt(Math.max(0,a*a-along*along))*bend;
  return {root,elbow:{x:root.x+ux*along-uy*side,y:root.y+uy*along+ux*side},
    tip:{x:root.x+ux*reach,y:root.y+uy*reach},goal};
}

// This factory also runs inside the offline render page.
export function createObjectSampler(width, height, solve=solveJoint) {
  const short = Math.min(width,height);
  function progress(t, timing) {
    if (timing === 'pass') return t;
    if (timing === 'stop') return 1 - (1-t)**2;
    if (timing === 'impact') return t*t;
    if (timing === 'hold') return t === 1 ? 1 : 0;
    return t*t*(3-2*t);
  }
  function poseAt(object, frame) {
    const i = object.keyframes.findIndex(item => item.frame >= frame);
    if (i < 0) return object.keyframes.at(-1) ?? object;
    const to = object.keyframes[i], from = object.keyframes[i-1] ?? {...object,frame:0};
    const p = progress((frame-from.frame)/(to.frame-from.frame),to.timing);
    const value = {};
    for (const key of ['x','y','size','straight']) {
      if (key in to) value[key] = from[key] + (to[key]-from[key])*p;
    }
    return value;
  }
  function limb(object, frame) {
    const pose = poseAt(object, frame), rig = object.joint;
    const free = poseAt(rig.tip,frame);
    let support, anchor;
    for(const range of rig.supports){
      if(range.from>frame)break;
      const next=poseAt(rig.tip,range.from);
      anchor=support?afterContact(next,anchor,support,rig.tip.keyframes,range.from):next;
      support=range;
    }
    const target = support ? afterContact(free,anchor,support,rig.tip.keyframes,frame) : free;
    const root = {x:pose.x*width, y:pose.y*height};
    const goal = {x:target.x*width, y:target.y*height};
    return solve(root,goal,rig.upper*short,rig.lower*short,rig.bend);
  }
  function afterContact(pose, anchor, range, keys, frame) {
    if (frame <= range.through) return {...pose,x:anchor.x,y:anchor.y};
    const next = keys.find(key => key.frame > range.through);
    if (!next) return {...pose,x:anchor.x,y:anchor.y};
    if (frame >= next.frame) return pose;
    const p = progress((frame-range.through)/(next.frame-range.through),next.timing);
    return {...pose,x:anchor.x+(next.x-anchor.x)*p,y:anchor.y+(next.y-anchor.y)*p};
  }
  function limbIn(scene,object,frame,previous){
    const points=limb(object,frame);
    if(!previous||frame>=scene.link.frames||!scene.link.carry.includes(object.id))return points;
    const prior=previous.objects.find(o=>o.id===(object.matchFrom??object.id));
    const old=limb(prior,previous.frames-1);
    const p=progress(frame/scene.link.frames,'smooth');
    for(const part of ['root','elbow','tip']){
      points[part]={x:old[part].x+(points[part].x-old[part].x)*p,
        y:old[part].y+(points[part].y-old[part].y)*p};
    }
    return points;
  }
  function poseIn(scene, object, frame,previous) {
    const pose = poseAt(object,frame);
    const hold = object.holds?.findLast(range => range.from <= frame);
    if (!hold) return pose;
    const owner = scene.objects.find(other => other.id === hold.joint);
    const gripFrame=Math.min(frame,hold.through);
    const tip = limb(owner,gripFrame).tip;
    const release = {x:tip.x/width,y:tip.y/height};
    const result=afterContact(pose,release,hold,object.keyframes,frame);
    if(previous&&frame<scene.link.frames&&scene.link.carry.includes(owner.id)){
      const actual=limbIn(scene,owner,gripFrame,previous).tip;
      const next=Math.min(scene.link.frames,object.keyframes.find(key=>key.frame>hold.through)?.frame??Infinity);
      const residual=frame<=hold.through?1:Math.max(0,(next-frame)/(next-hold.through));
      result.x+=(actual.x-tip.x)*residual/width;
      result.y+=(actual.y-tip.y)*residual/height;
    }
    return result;
  }
  return {poseIn, limb,limbIn};
}
