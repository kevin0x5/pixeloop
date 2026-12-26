import { Invalid } from './domain.mjs';

// Keep boundaries in frame indices. The end of each range is exclusive.
export function reviewTimeline(film, maxSegments) {
  const { fps, duration } = film;
  const frames = Math.round(duration * fps);
  if (!Number.isInteger(fps) || fps < 1 || !Number.isSafeInteger(frames) || frames < 1 ||
      Math.abs(duration * fps - frames) > 1e-7) {
    throw new Invalid('审片时间线需要有效帧率和整数帧时长。');
  }
  const plan = film.scenePlan?.scenes;
  if (plan?.length) {
    return { fps, frames, structured: true, scenes: plan.map((scene, i) => ({
      ...scene,
      // readScenes compiles the authored transition to link.type (including chart/match).
      transition: i === 0 ? null : scene.link?.type ?? scene.transition ?? null,
    })) };
  }
  const count = Math.min(frames, maxSegments, Math.max(2, Math.round(duration / 2.5)));
  const scenes = Array.from({ length: count }, (_, i) => {
    const startFrame = Math.round(i * frames / count);
    const endFrame = Math.round((i + 1) * frames / count);
    return { startFrame, endFrame, frames: endFrame - startFrame, layout: 'custom', transition: null };
  });
  return { fps, frames, structured: false, scenes };
}
