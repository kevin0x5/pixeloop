import { contactClock, contactRig } from './contact-rig.mjs';
import { readContinuous } from './continuous-direction.mjs';
import { getRigidStudy } from './rigid-study.mjs';
import { transferRig } from './transfer-study.mjs';

// Sample velocity and projected position on the painter's clock. A camera
// move alone creates no friction. Multiple movers share an acoustic centre.
export function surfaceMotion({scenes, fps, frames}, width, height) {
  if (![width,height].every(n=>Number.isFinite(n)&&n>0)) return;
  let motion;
  for (const scene of scenes) {
    if (!['rigid','transfer'].includes(scene.continuous?.motif)) continue;
    const cfg = readContinuous(scene);
    const rigid = cfg.motif === 'rigid';
    const stage = rigid ? getRigidStudy(cfg.rigid) : transferRig(cfg.transfer,contactRig);
    const span = Math.max(1,scene.frames-Math.max(1,scene.holdFrames??0));
    const clock = contactClock(rigid ? stage.events : stage.rig.events, cfg.from, cfg.to, span);
    motion ??= {fps, speed:new Float32Array(frames+1), pan:new Float32Array(frames+1), distance:new Float32Array(frames+1)};
    for (let i=0; i<=span && i<scene.frames; i++) {
      const phase = clock(cfg.from + (cfg.to-cfg.from)*i/span);
      const {world,project,scale} = stage.view(phase,width,height,cfg.clean);
      let energy=0, center=0, depth=0;
      for (const body of Object.values(world)) {
        if (rigid && (body.fixed || !body.supported || body.shape !== 'circle')) continue;
        const speed = Math.hypot(body.vx,body.vy) / body.radius;
        if (speed < .22) continue;
        const x = project(body.x,body.y).x / width;
        energy += speed*speed;
        // Apparent radius is a framing cue, not an extra source of motion.
        depth += speed*speed*Math.max(0,1-9*scale*body.radius/Math.min(width,height));
        center += speed*speed * Math.max(-.82,Math.min(.82,1.65*(x-.5)));
      }
      const k=scene.startFrame+i;
      motion.speed[k] = Math.min(1,Math.sqrt(energy)/13);
      motion.pan[k] = energy ? center/energy : 0;
      motion.distance[k] = energy ? depth/energy : 0;
    }
  }
  return motion;
}

// Band-limited excitation and a faint resonant body. Interpolate each video
// interval at the PCM rate so that block boundaries never retrigger a roll.
export function surfaceRenderer(motion, rate) {
  let seed=104729, low=0, high=0, level=0, angle=0;
  const {fps,speed,pan,distance}=motion;
  let air=0,far=0;
  const slew=1-Math.exp(-80/rate);
  return (base,count,L,R)=>{
    for(let i=0;i<count;i++){
      const frame=(base+i)*fps/rate, k=Math.floor(frame), u=frame-k;
      const v=speed[k]*(1-u)+speed[k+1]*u;
      const p=pan[k]*(1-u)+pan[k+1]*u;
      level+=slew*(v-level);
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const noise=seed/2147483648-1;
      high+=(noise-high)*Math.min(1,(3100+4200*level)/rate);
      low+=(high-low)*580/rate;
      angle+=2*Math.PI*(74+43*level)/rate;
      const near=level*((high-low)*.135*(.78+.22*Math.cos(angle*.1))+.009*Math.sin(angle));
      far+=slew*((distance?distance[k]*(1-u)+distance[k+1]*u:0)-far);
      air+=Math.min(1,9000/rate)*(near-air);
      const value=(near+far*(air-near))/(1+.8*far);
      L[i]+=value*Math.sqrt(1-p);
      R[i]+=value*Math.sqrt(1+p);
    }
  };
}
