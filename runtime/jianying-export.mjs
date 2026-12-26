import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { writeZip } from './zip-export.mjs';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { deliveryText } from './composition-delivery.mjs';
import { sceneCaptions } from './composition-scenes.mjs';
import { projectPath, workspaceAsset } from './composition-files.mjs';
import { Invalid } from './domain.mjs';

const exec = promisify(execFile);

// Strict microsecond rounding: round start & end independently then subtract
// so adjacent segments NEVER create 1us overlap or gap!
export function frameToUs(frame, fps) {
  return Math.round((Number(frame) * 1_000_000) / Math.max(1, Number(fps) || 30));
}

export function rangeUs(startFrame, endFrame, fps) {
  const start = frameToUs(startFrame, fps);
  const end = frameToUs(endFrame, fps);
  return { start, duration: Math.max(1, end - start) };
}

// Greedy non-overlapping multi-lane scheduler for overlapping audio/SFX cues
export function allocateNonOverlappingLanes(segments) {
  const sorted = [...segments].sort((a, b) => a.startUs - b.startUs);
  const laneEnds = [];
  const placed = [];
  for (const seg of sorted) {
    let lane = laneEnds.findIndex(end => end <= seg.startUs);
    if (lane < 0) {
      lane = laneEnds.length;
      laneEnds.push(0);
    }
    laneEnds[lane] = seg.startUs + seg.durationUs;
    placed.push({ ...seg, lane });
  }
  return { laneCount: laneEnds.length, placed };
}

function makeMaterialId() {
  return randomUUID().toUpperCase();
}

// Experimental interchange JSON. The calling renderer must supply a clean plate;
// probing a video stream cannot detect captions already drawn into its pixels.
export function buildJianYingDraft({
  title = 'Pixeloop Draft',
  film,
  videoFilename = 'plate.mp4',
  audioFiles = [],
} = {}) {
  const fps = Math.max(1, Number(film?.fps) || 30);
  const width = Number(film?.width) || 1920;
  const height = Number(film?.height) || 1080;
  const totalFrames = Math.max(1, Math.round((Number(film?.duration) || 10) * fps));
  const totalUs = frameToUs(totalFrames, fps);
  const draftId = makeMaterialId();

  // 1. Shots list (from scenePlan or single full-length clip)
  const shots = film?.scenePlan?.scenes?.length
    ? film.scenePlan.scenes.map((s, idx) => ({
      name: s.title || `Shot ${idx + 1}`,
      startFrame: s.startFrame ?? 0,
      endFrame: s.endFrame ?? Math.min(totalFrames, (s.startFrame ?? 0) + (s.frames ?? fps * 3)),
    }))
    : [{ name: title, startFrame: 0, endFrame: totalFrames }];

  // 2. Captions (merge adjacent identical captions; convert pixel font size to JianYing height-percent scale)
  const rawCaptions = film?.captionChecks?.cues ?? sceneCaptions({
    scenes: (film?.scenePlan?.scenes ?? []).map((s, i) => ({
      ...shots[i], cues: s.cues ?? [], caption: s.caption ?? '',
    })),
  }, fps);
  const captions = [];
  for (const c of rawCaptions) {
    const startFrame = Math.max(0, Math.ceil(c.start * fps - 1e-8));
    const endFrame = Math.min(totalFrames, Math.ceil(c.end * fps - 1e-8));
    const text = String(c.text ?? '').trim();
    if (!text) continue;
    if (!(endFrame > startFrame)) throw new Invalid('字幕时间超出底片范围。', 409);
    const prev = captions.at(-1);
    if (prev && prev.text === text && startFrame <= prev.endFrame) {
      prev.endFrame = Math.max(prev.endFrame, endFrame);
    } else {
      captions.push({ text, startFrame, endFrame });
    }
  }

  // 3. Materials Registry
  const videoMatId = makeMaterialId();
  const videos = [{
    id: videoMatId,
    material_name: videoFilename,
    path: `Resources/${videoFilename}`,
    type: 'video',
    width,
    height,
    duration: totalUs,
    has_audio: false,
  }];

  const audios = [];
  const bgmSegments = [];
  const sfxCandidates = [];
  for (const track of audioFiles) {
    const matId = makeMaterialId();
    // Audio offsets are not frame-aligned. Source duration describes the whole
    // resource, not just the excerpt placed on the timeline.
    const start = Number(track.start ?? 0);
    const startUs = Math.round(start * 1_000_000);
    const endUs = Math.min(totalUs, Math.round((start + Number(track.duration ?? totalUs / 1_000_000)) * 1_000_000));
    const sourceStartUs = Math.round(Number(track.offset ?? 0) * 1_000_000);
    const sourceUs = track.sourceDurationUs ?? sourceStartUs + endUs - startUs;
    const durationUs = Math.min(endUs - startUs, sourceUs - sourceStartUs);
    const volume = Number(track.gain ?? 1);
    if (![startUs, sourceStartUs, sourceUs, durationUs, volume].every(Number.isFinite) ||
        startUs < 0 || sourceStartUs < 0 || durationUs <= 0 || volume < 0)
      throw new Invalid(`音轨 ${audios.length + 1} 没有可用的音频区间或音量无效，请检查素材和偏移。`, 409);
    const fname = track.resourceName;
    const music = track.role === 'music' || track.role === 'bgm';
    audios.push({
      id: matId,
      name: fname,
      path: `Resources/${fname}`,
      type: music ? 'extract_music' : 'sound',
      duration: sourceUs,
    });
    const candidates = music ? bgmSegments : sfxCandidates;
    candidates.push({ materialId: matId, startUs, durationUs, sourceStartUs, volume });
  }

  const texts = [];
  const textSegments = [];
  const captionSize = Number((Math.max(4.5, Math.min(8.0, (height * 0.056) / 10.8))).toFixed(2));
  for (const cap of captions) {
    const matId = makeMaterialId();
    const rng = rangeUs(cap.startFrame, cap.endFrame, fps);
    texts.push({
      id: matId,
      type: 'subtitle',
      content: JSON.stringify({
        text: cap.text,
        styles: [{
          fill: { content: { solid: { color: [1, 1, 1] } } },
          size: captionSize,
          range: [0, cap.text.length],
        }],
      }),
      background_color: '#111827',
      background_alpha: 0.72,
      background_round_radius: 0.35,
    });
    textSegments.push({
      id: makeMaterialId(),
      material_id: matId,
      target_timerange: rng,
      clip: { transform: { x: 0, y: -0.74 }, scale: { x: 1, y: 1 }, alpha: 1 },
      visible: true,
    });
  }

  // 4. Tracks: Video (per-shot sliced), Text Captions, BGM, Non-Overlapping SFX Lanes
  const videoSegments = shots.map(shot => {
    const rng = rangeUs(shot.startFrame, shot.endFrame, fps);
    return {
      id: makeMaterialId(),
      material_id: videoMatId,
      source_timerange: rng,
      target_timerange: rng,
      speed: 1.0,
      volume: 0.0,
      visible: true,
      extra_material_refs: [],
      caption_name: shot.name,
    };
  });

  const tracks = [
    { id: makeMaterialId(), type: 'video', name: '底片分镜', segments: videoSegments },
  ];
  if (textSegments.length) {
    tracks.push({ id: makeMaterialId(), type: 'text', name: '屏幕字幕', segments: textSegments });
  }
  function addAudioLanes(name, candidates) {
    const { laneCount, placed } = allocateNonOverlappingLanes(candidates);
    for (let lane = 0; lane < laneCount; lane++) {
      tracks.push({
        id: makeMaterialId(),
        type: 'audio',
        name: `${name} ${lane + 1}`,
        segments: placed.filter(s => s.lane === lane).map(seg => ({
          id: makeMaterialId(),
          material_id: seg.materialId,
          source_timerange: { start: seg.sourceStartUs, duration: seg.durationUs },
          target_timerange: { start: seg.startUs, duration: seg.durationUs },
          volume: seg.volume,
          speed: 1.0,
          visible: true,
        })),
      });
    }
    return laneCount;
  }
  const bgmLaneCount = addAudioLanes('BGM 配乐', bgmSegments);
  const sfxLaneCount = addAudioLanes('音效与旁白', sfxCandidates);

  const draftContent = {
    id: draftId,
    name: title,
    version: 360000,
    fps,
    duration: totalUs,
    canvas_config: { width, height, ratio: `${width}:${height}` },
    materials: { videos, audios, texts, speeds: [], transitions: [], canvases: [] },
    tracks,
    pixeloop_meta: {
      generator: 'pixeloop-jianying-export',
      shotCount: shots.length,
      captionCount: captions.length,
      bgmLaneCount,
      sfxLaneCount,
    },
  };

  const nowUs = Date.now() * 1000;
  const draftMeta = {
    draft_id: draftId,
    draft_name: title,
    draft_fold_path: '',
    draft_root_path: '',
    tm_draft_create: nowUs,
    tm_draft_modified: nowUs,
    tm_duration: totalUs,
    draft_materials: [
      {
        type: 0,
        value: [
          ...videos.map(v => ({ id: v.id, file_Path: v.path, extra_info: v.material_name, type: 0, duration: v.duration, width, height })),
          ...audios.map(a => ({ id: a.id, file_Path: a.path, extra_info: a.name, type: 0, duration: a.duration })),
        ],
      },
    ],
  };

  const cues = captions.map(({ startFrame, endFrame, text }) => ({ start: startFrame / fps, end: endFrame / fps, text }));
  return { draftId, draftContent, draftMeta, shotCount: shots.length, captionCount: captions.length, bgmLaneCount, sfxLaneCount, cues };
}

const plateError = '缺少匹配的无字幕底片，或底片文件无效。请先导出无字幕底片（plate），再下载此版本的剪映草稿包。';

// Probe the bytes staged for the archive, not a potentially stale source path.
async function stageMedia(src, dest, ffprobe, signal, message) {
  const file = await stat(src).catch(() => null);
  if (!file?.isFile() || !file.size) throw new Invalid(message, 409);
  await copyFile(src, dest);
  try {
    const { stdout, stderr } = await exec(ffprobe, [
      '-v', 'error', '-protocol_whitelist', 'file', '-count_packets',
      '-show_entries', 'stream=codec_type,width,height,avg_frame_rate,nb_read_packets,duration:format=format_name,duration',
      '-of', 'json', dest,
    ], { signal, timeout: 30_000 });
    if (stderr.trim()) throw new Invalid(message, 409);
    return JSON.parse(stdout);
  } catch (error) {
    signal?.throwIfAborted();
    if (error.code === 'ENOENT') throw new Invalid('缺少 ffprobe，无法核验剪映草稿素材。', 503);
    throw new Invalid(message, 409);
  }
}

// videoPath is exclusively a verified plate render from this version, never a
// regular export. Stream checks below supplement, but cannot replace, provenance.
export async function exportJianYingDraftZip({
  root,
  film,
  title = 'Pixeloop Draft',
  videoPath = null,
  destination,
  ffprobe = process.env.PIXELOOP_FFPROBE ?? (existsSync('/opt/homebrew/bin/ffprobe') ? '/opt/homebrew/bin/ffprobe' : 'ffprobe'),
  signal,
} = {}) {
  signal?.throwIfAborted();
  if (!videoPath) throw new Invalid(plateError, 409);
  // Keep the immutable version untouched. Only publish a complete new archive,
  // never update an existing zip in place (it could retain stale resources).
  const scratch = await mkdtemp(join(dirname(resolve(destination)), '.px-jy-'));
  try {
    const safeName = String(title || '').replace(/[\u0000-\u001f/\\:*?"<>|]/g, '-').slice(0, 60).trim() || 'Pixeloop Draft';
    const folder = `Pixeloop-${randomUUID()}`;
    const draftDir = join(scratch, folder);
    const resDir = join(draftDir, 'Resources');
    await mkdir(resDir, { recursive: true, mode: 0o700 });

    const videoFilename = 'plate.mp4';
    const media = await stageMedia(videoPath, join(resDir, videoFilename), ffprobe, signal, plateError);
    const [video] = media.streams;
    if (media.streams.length !== 1 || video?.codec_type !== 'video' || !media.format.format_name.split(',').includes('mp4') ||
        video.avg_frame_rate !== `${film.fps}/1` || Number(video.nb_read_packets) !== Math.round(film.duration * film.fps) ||
        !(Math.abs(Number(video.duration) - film.duration) <= 0.001) ||
        video.width * film.height !== video.height * film.width)
      throw new Invalid(plateError, 409);

    const audioFiles = [];
    const resources = new Map();
    for (const [i, track] of (film.audio ?? []).entries()) {
      signal?.throwIfAborted();
      const message = `第 ${i + 1} 条音轨的音频素材缺失或无效，请修复素材后再导出剪映草稿。`;
      const src = await workspaceAsset(resolve(root), projectPath(track.src)).catch(() => { throw new Invalid(message, 409); });
      if (!resources.has(src)) {
        const ext = extname(track.src).toLowerCase();
        if (!/^\.[a-z0-9]{1,8}$/.test(ext)) throw new Invalid(message, 409);
        const resourceName = `track-${String(i + 1).padStart(2, '0')}${ext}`;
        const audio = await stageMedia(src, join(resDir, resourceName), ffprobe, signal, message);
        const stream = audio.streams.find(s => s.codec_type === 'audio');
        const sourceDurationUs = Math.round(Number(stream?.duration ?? audio.format.duration) * 1_000_000);
        if (!(Number(stream?.nb_read_packets) > 0 && sourceDurationUs > 0)) throw new Invalid(message, 409);
        resources.set(src, { resourceName, sourceDurationUs });
      }
      audioFiles.push({ ...track, ...resources.get(src) });
    }

    const built = buildJianYingDraft({
      title: safeName, film: { ...film, width: video.width, height: video.height }, videoFilename, audioFiles,
    });
    const contentJson = JSON.stringify(built.draftContent, null, 2) + '\n';
    const metaJson = JSON.stringify(built.draftMeta, null, 2) + '\n';
    await writeFile(join(draftDir, 'draft_info.json'), contentJson, 'utf8');
    await writeFile(join(draftDir, 'draft_content.json'), contentJson, 'utf8');
    await writeFile(join(draftDir, 'draft_meta_info.json'), metaJson, 'utf8');
    if (built.captionCount) {
      await writeFile(join(draftDir, 'captions.srt'), deliveryText({ captionChecks: { cues: built.cues } }, 'srt'));
    }
    await writeFile(join(draftDir, 'README.txt'), [
      `Pixeloop 剪映草稿交换包（实验性）：${safeName}`,
      `镜头切片 ${built.shotCount} 段，字幕 ${built.captionCount} 条，配乐 ${built.bgmLaneCount} 轨，音效与旁白 ${built.sfxLaneCount} 轨。`,
      '剪映各版本的草稿格式和索引不同，无法保证能直接识别或完整还原。请备份已有草稿，不要覆盖原工程。',
      '完整解压并保留目录结构。若客户端支持本地草稿，可尝试导入；提示素材离线时请重新链接到 Resources 文件夹。',
      '若草稿无法识别，可新建项目并手动导入 Resources/plate.mp4。分镜共用一份底片，画面内的设计文字和动效已合成。',
      ...(built.captionCount ? ['字幕轨未识别时再导入 captions.srt；已有字幕轨时请勿重复导入。'] : []),
      ...(audioFiles.length ? ['音频在 Resources 下。手动重建时参照 draft_content.json 的片段起点、源偏移、时长（微秒）和音量；自动闪避和母带效果未还原。'] : []),
    ].join('\n') + '\n', 'utf8');

    const archive = join(scratch, 'draft.zip');
    await writeZip(archive, [folder], { cwd: scratch, signal, recursive: true });
    signal?.throwIfAborted();
    await rename(archive, destination);
    return { path: destination, type: 'application/zip', ...built };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
