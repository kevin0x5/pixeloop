import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Invalid } from './domain.mjs';

const exec = promisify(execFile);

// Detects silent gaps in any local audio/video file via FFmpeg silencedetect.
export async function detectSilences({ ffmpeg, ffprobe, input, noiseDb = -32, minSilence = 0.45, pad = 0.08, signal }) {
  const threshold = Math.max(-60, Math.min(-10, Number(noiseDb) || -32));
  const minDur = Math.max(0.15, Math.min(5, Number(minSilence) || 0.45));
  const requestedPad = Number(pad ?? 0.08);
  const padding = Math.max(0, Math.min(0.4, Number.isFinite(requestedPad) ? requestedPad : 0.08));

  const { stdout: probeOut } = await exec(ffprobe, [
    '-v', 'error', '-show_streams', '-show_format', '-of', 'json', input,
  ], { signal, timeout: 20_000 });
  const info = JSON.parse(probeOut);
  const duration = Number(info.format?.duration ?? 0);
  const hasVideo = Boolean(info.streams?.some(s => s.codec_type === 'video'));
  const hasAudio = Boolean(info.streams?.some(s => s.codec_type === 'audio'));
  if (!(duration > 0.1)) throw new Invalid('媒体文件时长无效。');
  if (!hasAudio) throw new Invalid('所选素材不包含音轨，无法执行静音气口检测。');

  const { stderr } = await exec(ffmpeg, [
    '-nostdin', '-hide_banner', '-i', input,
    '-af', `silencedetect=noise=${threshold}dB:d=${minDur}`,
    '-f', 'null', '-',
  ], { signal, timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });

  const silences = [];
  let openStart = null;
  for (const line of stderr.split(/\r?\n/)) {
    const sm = /silence_start:\s*([0-9.]+)/.exec(line);
    if (sm) { openStart = Number(sm[1]); continue; }
    const em = /silence_end:\s*([0-9.]+)/.exec(line);
    if (em) {
      const end = Math.min(duration, Number(em[1]));
      const start = openStart ?? Math.max(0, end - minDur);
      if (end > start) silences.push({ start: Number(start.toFixed(3)), end: Number(end.toFixed(3)) });
      openStart = null;
    }
  }
  if (openStart !== null && duration > openStart) {
    silences.push({ start: Number(openStart.toFixed(3)), end: Number(duration.toFixed(3)) });
  }

  // Compute kept speech intervals with natural syllable padding.
  const rawKeep = [];
  let cursor = 0;
  for (const gap of silences) {
    const cutStart = Math.min(duration, gap.start + padding);
    const cutEnd = Math.max(cutStart, gap.end - padding);
    if (cutStart > cursor + 0.04) rawKeep.push([cursor, cutStart]);
    cursor = Math.max(cursor, cutEnd);
  }
  if (duration > cursor + 0.04) rawKeep.push([cursor, duration]);

  const keepSegments = [];
  for (const [s, e] of rawKeep) {
    if (keepSegments.length && s <= keepSegments.at(-1).end + 0.05) {
      keepSegments.at(-1).end = Number(Math.max(keepSegments.at(-1).end, e).toFixed(3));
      keepSegments.at(-1).duration = Number((keepSegments.at(-1).end - keepSegments.at(-1).start).toFixed(3));
    } else {
      keepSegments.push({ start: Number(s.toFixed(3)), end: Number(e.toFixed(3)), duration: Number((e - s).toFixed(3)) });
    }
  }
  const keptDuration = Number(keepSegments.reduce((sum, seg) => sum + seg.duration, 0).toFixed(3));
  return {
    duration: Number(duration.toFixed(3)),
    hasVideo,
    hasAudio,
    silences,
    keepSegments,
    keptDuration,
    removedSeconds: Number(Math.max(0, duration - keptDuration).toFixed(3)),
  };
}

// Removes dead-air silence pauses (jump-cut) from talking-head video/audio and
// optionally applies EBU R128 broadcast loudness normalization (-14 LUFS).
export async function jumpCutSilence({
  ffmpeg,
  ffprobe,
  input,
  output,
  noiseDb = -32,
  minSilence = 0.45,
  pad = 0.08,
  normalizeLoudness = true,
  targetLufs = -14,
  signal,
}) {
  const analysis = await detectSilences({ ffmpeg, ffprobe, input, noiseDb, minSilence, pad, signal });
  const segs = analysis.keepSegments;
  if (!segs.length) throw new Invalid('剪除静音后没有可用片段，请调低静音阈值或保留部分背景声。');
  const lufs = Math.max(-24, Math.min(-8, Number(targetLufs) || -14));

  const filterParts = [];
  const concatInputs = [];
  segs.forEach((seg, idx) => {
    if (analysis.hasVideo) {
      filterParts.push(`[0:v]trim=start=${seg.start}:end=${seg.end},setpts=PTS-STARTPTS[v${idx}]`);
    }
    filterParts.push(`[0:a]atrim=start=${seg.start}:end=${seg.end},asetpts=PTS-STARTPTS[a${idx}]`);
    concatInputs.push(analysis.hasVideo ? `[v${idx}][a${idx}]` : `[a${idx}]`);
  });

  const vCount = analysis.hasVideo ? 1 : 0;
  const concatLabel = analysis.hasVideo ? '[vout][araw]' : '[araw]';
  filterParts.push(`${concatInputs.join('')}concat=n=${segs.length}:v=${vCount}:a=1${concatLabel}`);
  if (normalizeLoudness) {
    filterParts.push(`[araw]loudnorm=I=${lufs}:TP=-1.5:LRA=11[aout]`);
  } else {
    filterParts.push(`[araw]acopy[aout]`);
  }

  const args = [
    '-nostdin', '-y', '-v', 'error', '-i', input,
    '-filter_complex', filterParts.join(';'),
    ...(analysis.hasVideo ? ['-map', '[vout]', '-c:v', 'libx264', '-crf', '18', '-preset', 'fast', '-pix_fmt', 'yuv420p'] : []),
    '-map', '[aout]', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart',
    output,
  ];
  await exec(ffmpeg, args, { signal, timeout: 180_000 });
  return { ...analysis, output, normalizedLoudness: Boolean(normalizeLoudness), targetLufs: lufs };
}

// Standalone EBU R128 broadcast loudness normalizer (-14 LUFS default) for audio or video.
export async function normalizeAudioLoudness({ ffmpeg, input, output, targetLufs = -14, truePeak = -1.5, lra = 11, copyVideo = true, signal }) {
  const lufs = Math.max(-24, Math.min(-8, Number(targetLufs) || -14));
  await exec(ffmpeg, [
    '-nostdin', '-y', '-v', 'error', '-i', input,
    ...(copyVideo ? ['-c:v', 'copy'] : ['-vn']),
    '-af', `loudnorm=I=${lufs}:TP=${truePeak}:LRA=${lra}`,
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart',
    output,
  ], { signal, timeout: 120_000 });
  return { output, targetLufs: lufs };
}
