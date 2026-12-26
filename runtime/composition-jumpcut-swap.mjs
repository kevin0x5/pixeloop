// Only absorb floating point error, not a cut or a fraction of a frame.
const epsilon = 1e-8;
const seconds = value => Number(value.toFixed(3));
const skip = detail => ({ reason: `${detail}。可另存剪辑副本，继续使用原素材。` });

function keptSpans({ duration, keepSegments } = {}) {
  if (!Number.isFinite(duration) || duration <= 0 || !Array.isArray(keepSegments) || !keepSegments.length) return null;
  const spans = [];
  let end = 0, outputStart = 0;
  for (const segment of keepSegments) {
    const { start, end: stop } = segment ?? {};
    if (!Number.isFinite(start) || !Number.isFinite(stop) || start < end || stop <= start || stop > duration) return null;
    spans.push({ start, end: stop, outputStart });
    // FFmpeg takes the segment endpoints. The rounded duration and the
    // removedSeconds summary are not positions on the concatenated clock.
    outputStart += stop - start;
    end = stop;
  }
  return spans;
}

function mapInterval(spans, offset, duration, label) {
  if (!Number.isFinite(offset) || offset < 0 || !Number.isFinite(duration) || duration <= 0)
    return skip(`${label}的素材入点或片段长度无法确认，请检查原片范围`);
  const end = offset + duration;
  const span = spans.find(span => offset >= span.start - epsilon && offset < span.end && end <= span.end + epsilon);
  if (!span) return skip(`${label}使用原素材 ${seconds(offset)}–${seconds(end)} 秒，未完整落在同一段保留区间内，请调整片段范围或静音剪辑参数`);
  return { offset: Math.max(span.outputStart, offset - (span.start - span.outputStart)) };
}

function unhandledReference(raw, asset, covered) {
  const pending = [[raw, '']];
  while (pending.length) {
    const [item, at] = pending.pop();
    for (const [key, value] of Object.entries(item)) {
      const location = Array.isArray(item) ? `${at}[${key}]` : at ? `${at}.${key}` : key;
      if (key === asset || value === asset && !covered.get(item)?.has(key)) return location;
      if (value && typeof value === 'object') pending.push([value, location]);
    }
  }
}

// Plan against composition.json and readTimeline from the same version. All
// placements must be provable before applying even one change.
export function planJumpCutSwap({ raw, film, asset, analysis }) {
  const binding = raw.soundBindings?.find(item => item?.src === asset);
  if (binding) return skip(`素材用于声音绑定「${binding.id}」，请解除绑定后用新素材重新分析`);
  // readTimeline exposes the resolved score events but not stem membership.
  if (raw.soundScore) return skip(`声音分轨事件文件「${raw.soundScore}」可能引用原素材，当前时间线无法核对分轨来源`);
  const source = raw.trackSource;
  if (source && (source.path === asset || source.src === asset ||
      /^[0-9a-f]{64}$/.test(source.sha256) && asset.startsWith(`assets/${source.sha256.slice(0, 24)}.`)))
    return skip(`素材是已选配乐「${source.title ?? asset}」的固定来源，请在剪辑后重新选择并同步配乐`);

  // Without a compiled scene plan the page is arbitrary code, even when
  // composition.json also describes some of the audio.
  if (!raw.scenes && !film.scenePlan)
    return skip(`自定义 HTML 可能动态引用「${asset}」，请在页面中手动核对素材路径和播放范围`);
  const scenes = film.scenePlan?.scenes;
  if (!scenes || !Array.isArray(raw.scenes) || scenes.length !== raw.scenes.length ||
      raw.fps !== film.fps || raw.duration !== film.duration ||
      raw.scenes.some((scene, i) => scenes[i]?.id !== scene.id || scenes[i].frames !== scene.frames))
    return skip('无法核对当前版本的镜头时间线，请重新读取工程后再试');

  const spans = keptSpans(analysis ?? {});
  if (!spans) return skip(`「${asset}」没有可确认的静音剪辑保留区间，请调整静音检测参数再试`);
  const identity = spans.length === 1 && spans[0].start === 0 && spans[0].end === analysis.duration;
  const covered = new Map(), edits = [];
  const edit = (holder, key, apply) => {
    if (!covered.has(holder)) covered.set(holder, new Set());
    covered.get(holder).add(key);
    edits.push(apply);
  };

  for (const [i, item] of (raw.audio ?? []).entries()) {
    if (item.src !== asset) continue;
    const label = `音轨「${item.id ?? item.cue ?? i + 1}」`;
    if (item.templateMusic || item.templateGenerated)
      return skip(`${label}是模板配乐，请用新素材重新同步音乐镜头`);
    // readTimeline keeps raw placements in order, then appends scene voices.
    // In particular, a named cue (plus offsetFrames) can determine a default
    // duration, and several placements can use the same path or cue.
    const track = film.audio[i];
    if (!track || track.src !== asset || track.id !== (item.id || undefined) || track.cue !== item.cue ||
        track.offset !== (item.offset ?? 0) || (item.duration !== undefined && track.duration !== item.duration) ||
        (item.cue === undefined && track.start !== (item.start ?? 0)))
      return skip(`${label}与编译后的音轨不一致，请重新读取当前版本`);
    const { offset, duration } = track;
    const mapped = mapInterval(spans, offset, duration, label);
    if (mapped.reason) return mapped;
    edit(item, 'src', (copy, path) => {
      copy.audio[i].src = path;
      if (mapped.offset !== offset) copy.audio[i].offset = mapped.offset;
    });
  }

  for (const [i, item] of raw.scenes.entries()) {
    const scene = scenes[i], label = `镜头「${scene.title}」`;
    if (item.voice === asset) return skip(`${label}使用需与台词校验的合成旁白，请重新合成或手动改用录音旁白`);
    if (item.rhythm?.sync?.src === asset)
      return skip(`${label}的音乐同步依赖原素材，请用新素材重新同步音乐镜头`);
    if (item.voiceover?.path === asset) {
      const { offset } = scene.voiceover ?? {};
      if (scene.voiceover?.path !== asset || offset !== (item.voiceover.offset ?? 0))
        return skip(`${label}的录音旁白与编译后的入点不一致，请重新读取当前版本`);
      const mapped = mapInterval(spans, offset, scene.frames / film.fps, `${label}的录音旁白`);
      if (mapped.reason) return mapped;
      edit(item.voiceover, 'path', (copy, path) => {
        copy.scenes[i].voiceover.path = path;
        if (mapped.offset !== offset) copy.scenes[i].voiceover.offset = mapped.offset;
      });
    }
    if (item.asset !== asset) continue;
    if (scene.asset !== asset || !['showcase', 'presenter'].includes(scene.layout) || analysis.hasVideo !== true)
      return skip(`${label}无法确认可替换的视频画面，请手动选择视频及其截取范围`);
    if (scene.layout === 'presenter' && !identity)
      return skip(`${label}的真人讲解布局不支持视频源偏移，请改用可设置入点的作品展映或手动剪辑`);

    // scenePage/mediaFrame use the incoming scene's fade for the outgoing
    // video. An explicit hold or excerpt hold reuses an existing frame.
    const next = scenes[i + 1], tail = next?.fade ?? 0;
    const hold = scene.excerpt?.holdFrames ?? 0, offset = scene.excerpt?.offset ?? 0;
    if (tail && next.blendTail === 'source' && hold)
      return skip(`${label}已设停帧，不能同时延续原片作出镜过渡，请将下一个镜头的叠化设为停帧或硬切`);
    const usesTail = tail && next.blendTail !== 'hold' && !hold;
    const length = (scene.frames - hold + (usesTail ? tail : 0)) / film.fps;
    const mapped = mapInterval(spans, offset, length, `${label}的视频${usesTail ? '（含出镜过渡）' : ''}`);
    if (mapped.reason) return mapped;
    edit(item, 'asset', (copy, path) => {
      copy.scenes[i].asset = path;
      if (mapped.offset !== offset) copy.scenes[i].excerpt = { ...copy.scenes[i].excerpt, offset: mapped.offset };
    });
  }

  const unhandled = unhandledReference(raw, asset, covered);
  if (unhandled) return skip(`字段「${unhandled}」仍引用原素材，无法确认其播放范围，请手动检查并替换`);
  if (!edits.length) return skip(`当前镜头时间线没有引用「${asset}」，可将剪辑副本手动排入`);
  const snapshot = structuredClone(raw);
  return {
    replace(newPath) {
      const copy = structuredClone(snapshot);
      // An import deduplicated to the original path has no new source clock.
      if (newPath !== asset) for (const apply of edits) apply(copy, newPath);
      return copy;
    },
  };
}
