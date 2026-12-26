const $ = selector => document.querySelector(selector);
const token = $('meta[name="pixeloop-token"]').content;
const queuedJobs = document.body.dataset.queuedJobs === 'true';
const emptySubtitle = '选择作品类型，项目保存在本机。';
const video = $('#video');
const audition = $('#audition-player');
let liveStage = $('#live-stage');
const moods = {
  keynote:'发布会', luxury:'黑金', tech:'科技', upbeat:'轻快', cyber:'赛博脉冲',
  cinematic:'电影弦乐', lofi:'温暖 Lo-Fi', minimal:'极简', ambient:'空灵舒缓', dramatic:'戏剧张力',
};
const creativeKinds = { film:'视频', poster:'海报设计', music:'独立配乐', blank:'空白项目' };
const posterThemes = {
  watercolor:{label:'水彩',accent:'#ce6144'}, woodblock:{label:'木刻版画',accent:'#bc442f'},
  radar:{label:'雷达',accent:'#57f4bf'}, cinema35:{label:'35mm 胶片',accent:'#ffa961'},
  graphite:{label:'石墨',accent:'#ba4736'}, linen:{label:'亚麻',accent:'#9c5739'},
  luxury:{label:'黑金',accent:'#e6c27a'}, keynote:{label:'发布会',accent:'#60a5fa'},
  aurora:{label:'极光',accent:'#38bdf8'}, cyber:{label:'赛博',accent:'#38bdf8'},
  precision:{label:'精密',accent:'#8891ff'}, gallery:{label:'画廊',accent:'#d9381e'},
};
const filmRatios = {'16:9':'16:9 横屏', '4:5':'4:5 社媒', '9:16':'9:16 竖屏'};
const posterRatios = {...filmRatios, '3:4':'3:4 竖版卡片', '1:1':'1:1 方图', '2:1':'2:1 横幅', '16:10':'16:10 宽屏', A4:'A4 比例'};
const nativeKey = p => p && `${p.projectId}:${p.versionId}:${p.revision}`;
const baseOf = p => ({ revision:p.revision, versionId:p.versionId });
const sameVersion = p => !!p && nativeKey(p) === nativeKey(state.nativeData);
const currentDelivery = p => p?.deliveries?.find(d => d.versionId === p.versionId);
const pixels = (fmt, scale = 1) => fmt?.width && fmt.height ? `${fmt.width * scale}×${fmt.height * scale}` : '';
function ratioOf(fmt) {
  if (!fmt?.width || !fmt.height) return fmt?.aspectRatio || '16:9';
  const gcd = (x, y) => y ? gcd(y, x % y) : x;
  const n = gcd(fmt.width, fmt.height);
  return `${fmt.width / n}:${fmt.height / n}`;
}
const labels = { queued:'排队中', running:'制作中', paused:'已暂停', blocked:'待处理', cancelled:'已取消', passed:'已交付' };
const motifs = { orbit:'轨道', bars:'柱形', signal:'波形', grid:'网格' };
const styles = { classic:'经典动效', 'minimal-product':'极简产品' };
const findings = { story:'叙事', copy:'文案', layout:'布局', motion:'动作', seam:'衔接', media:'媒体', preservation:'保持项' };
const state = {
  jobs:[], compositions:[], packs:[], prompts:[], kind:'job', id:null, data:null, nativeData:null,
  events:[], cursor:0, scope:null, query:'', request:0, selection:0, restoreSelection:true,
  kits:[], blocks:[], waveKey:null, wave:null, dockKey:null, kinetic:null,
  stageMode:'live', previewKey:null, previewUrl:null, previewLoading:false, livePlaying:false, pausingForAudition:false,
  selectedShotId:null, liveTime:0, creative:{}, catalog:{}, exportsKey:null, previewError:null,
};
let templates = [];
let toastTimer;
let pollTimer;
let saveTimer;
const busyProjects = new Set();
const histories = new Map();
function stored(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(`pixeloop-${key}`);
    localStorage.setItem(`pixeloop-${key}`, value);
  } catch { /* Private browsing can disallow storage. */ }
}
function loadJSON(key) {
  try { return JSON.parse(stored(key)) ?? {}; } catch { return {}; }
}
function savePosition() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!state.nativeData) return;
  stored(`position:${state.id}`, JSON.stringify({ at:state.liveTime, shot:state.selectedShotId }));
}
window.addEventListener('pagehide', savePosition);

async function api(url, options = {}) {
  const response = await fetch(url, { cache:'no-store', ...options, headers:options.method === 'POST' ?
    { ...options.headers, 'x-pixeloop-token':token } : options.headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const detail = body.error?.message || body.error || body.message || `请求失败（${response.status}）`;
    throw Object.assign(new Error(detail), { status:response.status });
  }
  return response.json();
}

const post = (url, data, signal) => api(url, {
  method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(data),signal,
});

function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function toast(message) {
  const item = $('#toast');
  (document.querySelector('dialog[open]') || document.body).append(item);
  item.textContent = message;
  item.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { item.hidden = true; }, 4200);
}

function showError(element, message) {
  element.textContent = message ?? '';
  element.hidden = !message;
}

function editError(error) {
  const message = error?.message || String(error);
  const dialog = $('dialog[open]');
  const field = dialog?.querySelector('.error') || $('#edit-error');
  showError(field, message);
  toast(message);
}

function optionsFor(select, records, value) {
  select.replaceChildren(...Object.entries(records).map(([id, entry]) => new Option(entry.label ?? entry, id)));
  if (value && Object.hasOwn(records, value)) select.value = value;
}

function control(label, input) {
  const el = node('label', label);
  el.append(input);
  return el;
}

function action(label, onClick, className = 'button') {
  const button = node('button', label, className);
  button.type = 'button';
  button.onclick = onClick;
  return button;
}

function postToLive(payload) {
  if (!liveStage || liveStage.hidden || !liveStage.contentWindow || !state.previewUrl) return;
  try {
    const targetOrigin = new URL(state.previewUrl).origin;
    liveStage.contentWindow.postMessage(payload, targetOrigin);
  } catch {}
}

function seekStage(seconds) {
  const fmt = state.nativeData?.format;
  const fps = fmt?.fps || state.data?.job?.input?.fps || 30;
  const frame = Math.min(Math.round((fmt?.duration || video.duration || 1) * fps) - 1, Math.round((Number(seconds) || 0) * fps));
  const t = Math.max(0, frame / fps);
  syncPlayhead(t, fmt?.duration || video.duration);
  audition.pause();
  if (state.creative.kind === 'music' && audition.readyState && video.hidden) {
    audition.currentTime = t;
  } else if (!video.hidden && video.readyState) {
    video.pause();
    video.currentTime = t;
  } else if (!liveStage.hidden && state.previewUrl) {
    state.seekTarget = t;
    postToLive({ type:'pixeloop:seek', time:t });
  }
}

function syncPlayhead(currentTime, duration) {
  state.liveTime = currentTime || 0;
  const fps = state.nativeData?.format?.fps;
  if (fps) {
    const frame = Math.min(Math.round(duration * fps) - 1, Math.round(state.liveTime * fps));
    const maxFrame = Math.max(1, Number($('#seek').max) || Math.round(duration * fps) - 1);
    $('#seek').value = frame;
    $('#seek').style.setProperty('--played', `${Math.min(100, Math.max(0, (frame / maxFrame) * 100))}%`);
    $('#position').textContent = `${(frame / fps).toFixed(2)}s · ${frame} 帧`;
    if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; savePosition(); }, 900);
  }
  const head = $('#native-playhead');
  if (head && duration > 0) head.style.left = `${Math.min(100, Math.max(0, (currentTime / duration) * 100))}%`;
  if (duration > 0) $('#native-waveform').style.setProperty('--elapsed',`${100 * state.liveTime / duration}%`);
  const kwNodes = document.querySelectorAll('.kw-btn[data-start]');
  for (const el of kwNodes) {
    const s = Number(el.dataset.start), e = Number(el.dataset.end), t = currentTime || 0;
    el.classList.toggle('active', t >= s && t <= e);
    el.classList.toggle('spoken', t > e);
  }
}

window.addEventListener('message', ev => {
  if (ev.source !== liveStage.contentWindow || liveStage.hidden || !state.previewUrl ||
      ev.origin !== new URL(state.previewUrl).origin || !state.previewReady) return;
  const msg = ev.data;
  if (msg?.type === 'pixeloop:error') return previewFailure(msg.message || '画面绘制失败');
  if (msg?.type === 'pixeloop:select' && ['title','lines','asset'].includes(msg.part)) {
    const project = state.nativeData;
    if (!project?.scenes?.some(s => s.id === msg.sceneId)) return;
    selectShot(project, msg.sceneId);
    const card = $('#shot-editor');
    const select = card?.querySelector('.adjustments select');
    if (!select) return;
    card.open = select.closest('details').open = true;
    select.value = msg.part;
    select.dispatchEvent(new Event('change'));
    select.focus({preventScroll:true});
    select.scrollIntoView({block:'nearest'});
    return;
  }
  if (msg?.type === 'pixeloop:time' && Number.isFinite(Number(msg.time))) {
    // A frame posted before the user started a solo track can arrive after
    // audio.play(). Wait for the iframe to confirm its seek stopped playback.
    if (state.pausingForAudition && msg.playing) return;
    state.pausingForAudition = false;
    if (state.seekTarget != null && Math.abs(msg.time - state.seekTarget) > 0.5 / state.nativeData.format.fps) return;
    state.seekTarget = null;
    clearTimeout(state.previewTimer);
    state.previewLoading = false;
    // Only a new play transition inside the iframe (e.g. Space) takes
    // priority over a solo track, never a recurring clock notification.
    if (msg.playing && !state.livePlaying) audition.pause();
    state.livePlaying = !!msg.playing;
    $('#play-live').disabled = false;
    $('#play-live').textContent = msg.playing ? '暂停' : '播放';
    syncPlayhead(Number(msg.time), Number(msg.duration) || state.nativeData?.format?.duration || 1);
  }
});

function closePreview() {
  $('#play-live').disabled = true;
  $('#play-live').textContent = '播放';
  $('#play-rate').value = '1×';
  // A fresh browsing context prevents late time events from a previous version.
  if (liveStage.hasAttribute('src')) {
    const next = liveStage.cloneNode(false);
    next.removeAttribute('src');
    liveStage.replaceWith(next);
    liveStage = next;
  }
  liveStage.hidden = true;
  clearTimeout(state.previewTimer);
  Object.assign(state, { previewUrl:null, previewKey:null, previewLoading:false, previewError:null,
    previewReady:false, seekTarget:null, livePlaying:false, pausingForAudition:false });
  $('#preview-alert').hidden = true;
}

function clearPosterDownload() {
  if (state.posterPng) URL.revokeObjectURL(state.posterPng);
  state.posterPng = null;
}

function previewFailure(message) {
  closePreview();
  state.previewError = message;
  $('#preview-alert span').textContent = `画布加载失败：${message}`;
  $('#preview-alert').hidden = false;
  $('#stage-title').textContent = '实时画布暂不可用';
  $('#stage-caption').textContent = '可以重新加载，已保存的修改不受影响。';
  $('#stage-empty').hidden = !$('#stage-thumb').hidden;
}

// The server maintains one preview listener per project. Never race two
// generations (e.g. a soundtrack replacement immediately followed by undo).
const previewRequests = new Map();
function requestPreview(project) {
  const id = project.projectId;
  const key = nativeKey(project);
  const previous = previewRequests.get(id);
  if (previous?.key === key && !previous.controller.signal.aborted) return previous.promise;
  const controller = new AbortController();
  const promise = (previous?.promise || Promise.resolve()).catch(() => {}).then(() => {
    if (!sameVersion(project) || controller.signal.aborted) return null;
    return post(`/api/compositions/${id}/preview`, baseOf(project),controller.signal);
  }).catch(error=>{
    if (!controller.signal.aborted) throw error;
    return null;
  }).finally(() => {
    if (previewRequests.get(id)?.promise === promise) previewRequests.delete(id);
  });
  previewRequests.set(id, {key,promise,controller});
  return promise;
}

async function ensureLivePreview(project) {
  if (!project || state.previewError || state.previewLoading || state.previewUrl) return;
  const key = nativeKey(project);
  state.previewKey = key;
  const request = state.previewLoading = Symbol();
  state.previewTimer = setTimeout(() => previewFailure('连接超时'), 30000);
  try {
    const res = await requestPreview(project);
    if (state.previewLoading !== request || !res) return;
    if (!res.editorUrl || (res.versionId && res.versionId !== project.versionId)) throw new Error('未取得当前版本的预览地址');
    const url = new URL(res.editorUrl, location.href);
    url.searchParams.set('embed', '1');
    state.previewUrl = url.href;
    liveStage.onload = () => {
      if (state.previewLoading !== request) return;
      state.previewReady = true;
      seekStage(state.liveTime);
    };
    liveStage.src = state.previewUrl;
    liveStage.hidden = false;
    video.hidden = true;
    $('#stage-thumb').hidden = true;
    $('#stage-empty').hidden = true;
  } catch (e) {
    if (state.previewLoading === request) previewFailure(e.message);
  }
}

async function createFromPack(pack, triggerBtn) {
  const selection = state.selection;
  const session = creationSession;
  const fromDialog = nativeDialog.open;
  if (fromDialog) setCreationBusy(true);
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    toast(`正在创建「${pack.name}」…`);
    const res = await post('/api/industry-packs/create', {
      packId: pack.id,
      title: pack.name,
      withMusic: true,
      mode: 'fast',
    });
    if (selection !== state.selection || session !== creationSession || (fromDialog && !nativeDialog.open)) {
      toast(`已创建「${pack.name}」，可从项目列表打开。`);
      return;
    }
    if (fromDialog) nativeDialog.close();
    toast(`已创建「${pack.name}」，正在打开实时画布`);
    state.stageMode = 'live';
    activate(res.projectId, 'native');
  } catch (e) {
    if (session === creationSession && fromDialog === nativeDialog.open) editError(e);
    else toast(e.message);
  } finally {
    if (fromDialog && session === creationSession) setCreationBusy(false);
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

function paintIndustryPacks() {
  const emptyBox = $('#empty-packs');
  if (!state.packs.length || !emptyBox) return;
  emptyBox.replaceChildren(...state.packs.map(pack => {
    const card = node('button', undefined, 'pack-card');
    card.type = 'button';
    const top = node('div', undefined, 'pack-card-top');
    top.append(node('strong', pack.name), node('span', pack.aspectRatio || '16:9', 'pack-badge'));
    const desc = node('small', [pack.duration && `${pack.duration} 秒`, moods[pack.synthMood] && `${moods[pack.synthMood]}配乐`].filter(Boolean).join(' · '));
    card.append(top, desc);
    card.addEventListener('click', () => createFromPack(pack, card));
    return card;
  }));
}

function paintPrompts() {
  const en = $('#prompt-language').value === 'en';
  $('#dialog-prompts').replaceChildren(...state.prompts.map(item => {
    const title = en ? item.titleEn || item.title : item.title;
    const brief = en ? item.briefEn || item.brief : item.brief;
    const button = action(title, () => {
      const fields = nativeForm.elements;
      fields.title.value = title;
      fields.brief.value = brief;
      fields.duration.value = String(item.duration || 16);
      fields.aspectRatio.value = item.aspectRatio || '16:9';
      if (Object.hasOwn(state.catalog, item.style)) {
        fields.style.value = item.style;
        fields.accent.value = state.catalog[item.style].accent;
      }
      if (Object.hasOwn(moods, item.mood)) fields.mood.value = item.mood;
      rememberDraft();
      $('#director-notes').textContent = item.directorNotes || title;
      $('#dialog-prompts').querySelectorAll('button').forEach(b => b.classList.toggle('active', b === button));
    }, 'chip-btn');
    button.title = brief;
    return button;
  }));
}

let catalogLoading;
function loadIndustryPacks() {
  if (catalogLoading) return catalogLoading;
  catalogLoading = Promise.all([
    state.packs.length || api('/api/industry-packs').then(res => {
      state.packs = Array.isArray(res) ? res : (res.packs ?? []);
      paintIndustryPacks();
    }).catch(e => {
      if ($('#empty-packs')) $('#empty-packs').textContent = `模板暂不可用：${e.message}`;
    }),
    state.prompts.length || api('/api/prompt-gallery').then(res => {
      state.prompts = res.prompts ?? [];
      paintPrompts();
    }).catch(e => { $('#dialog-prompts').textContent = `灵感暂不可用：${e.message}`; }),
    Object.keys(state.catalog).length || api('/api/scene-catalog').then(res => {
      state.catalog = res.styles || {};
      if (creationKind !== 'poster') optionsFor(nativeForm.elements.style, state.catalog, nativeForm.elements.style.value || 'keynote');
    }).catch(e => { $('#director-notes').textContent = `风格暂不可用：${e.message}`; }),
  ]).finally(() => { catalogLoading = null; });
  return catalogLoading;
}

function activate(id, kind = 'job') {
  $('#project-toggle').setAttribute('aria-expanded', 'false');
  $('#library').classList.remove('expanded');
  if (id && state.id === id && state.kind === kind) return;
  if (hasUnsaved() && !window.confirm('有未保存的修改，放弃并切换项目？')) return;
  clearEditors();
  savePosition();
  clearPosterDownload();
  stopAudition();
  closePreview();
  video.pause();
  video.removeAttribute('src');
  video.load();
  video.hidden = true;
  $('#export-dialog').close();
  $('#stage-thumb').hidden = true;
  $('#stage-empty').hidden = false;
  $('#stage-title').textContent = '正在读取项目…';
  $('#stage-caption').textContent = '';
  $('#activity').replaceChildren();
  $('#native-studio-dock').replaceChildren();
  $('#export-content').replaceChildren();
  showError($('#edit-error'));
  Object.assign(state, {
    id, kind, data:null, nativeData:null, events:[], cursor:0, scope:null,
    waveKey:null, wave:null, dockKey:null, exportsKey:null, selectedShotId:null, liveTime:0,
    selection:state.selection + 1, stageMode:'live', creative:{}, restoreSelection:false,
  });
  setEditingBusy(busyProjects.has(id));
  stored('selection', id ? `${kind}:${id}` : 'home');
  $('#editor').hidden = true;
  paint();
  window.scrollTo(0,0);
  refresh();
}

function paintProjects() {
  const wrapper = $('#projects');
  const focused = wrapper.contains(document.activeElement) ? document.activeElement.dataset.job : null;
  const q = state.query.trim().toLowerCase();
  const total = state.compositions.length + state.jobs.length;
  const searchEl = $('#project-search');
  if (searchEl) searchEl.hidden = total <= 1 && !q;
  const match = text => !q || String(text ?? '').toLowerCase().includes(q);
  const rendered = [];
  const filteredComps = state.compositions.filter(p => match(p.title) || match(p.summary) || match(p.statusLabel));
  const filteredJobs = state.jobs.filter(j => match(j.input.title) || match(labels[j.state]));
  if (filteredComps.length) {
    rendered.push(node('div', '我的项目', 'projects-group'));
    for (const comp of filteredComps) {
      const active = state.kind === 'native' && comp.projectId === state.id;
      const item = node('button', undefined, 'project' + (active ? ' active' : ''));
      item.dataset.job = 'native:' + comp.projectId;
      item.type = 'button';
      if (active) item.setAttribute('aria-current', 'true');
      const contents = node('span');
      const meta = [comp.statusLabel ?? '可编辑', comp.duration ? `${comp.duration} 秒` : null, comp.aspectRatio].filter(Boolean).join(' · ');
      contents.append(node('strong', comp.title), node('small', meta));
      item.append(node('span', Array.from(comp.title)[0] ?? 'P', 'project-icon'), contents);
      if (comp.unavailable) {
        const saved = comp.deliveryId || comp.previewFileId;
        if (!saved) item.disabled = true;
        else {
          contents.append(node('small', comp.deliveryId ? '下载已保存的视频' : '下载已保存的预览版'));
          item.onclick = () => {
            const link = node('a');
            link.href = `/api/compositions/${comp.projectId}/exports/${saved}`;
            link.download = comp.title + (comp.deliveryId ? '' : '-预览版') + '.mp4';
            link.click();
          };
        }
      } else item.addEventListener('click', () => activate(comp.projectId, 'native'));
      rendered.push(item);
    }
  }
  if (filteredJobs.length) {
    if (filteredComps.length || !queuedJobs) rendered.push(node('div', queuedJobs ? '模板任务' : '历史模板任务', 'projects-group'));
    for (const job of filteredJobs) {
      const active = state.kind === 'job' && job.id === state.id;
      const item = node('button', undefined, 'project' + (active ? ' active' : ''));
      item.dataset.job = 'job:' + job.id;
      item.type = 'button';
      if (active) item.setAttribute('aria-current', 'true');
      const contents = node('span');
      contents.append(node('strong', job.input.title), node('small', `${labels[job.state]} · ${job.input.duration} 秒`));
      item.append(node('span', Array.from(job.input.title)[0], 'project-icon'), contents);
      item.addEventListener('click', () => activate(job.id, 'job'));
      rendered.push(item);
    }
  }
  if (rendered.length) wrapper.replaceChildren(...rendered);
  else if (q) {
    const empty = node('div', undefined, 'empty-search');
    empty.append(node('span', '无匹配项目', 'empty-label'), action('清空搜索', () => {
      state.query = '';
      if ($('#project-search')) $('#project-search').value = '';
      paintProjects();
      $('#project-search')?.focus();
    }, 'text-button'));
    wrapper.replaceChildren(empty);
  } else wrapper.replaceChildren(node('span', '新建项目将保存在本机', 'empty-label'));
  if (focused) rendered.find(item => item.dataset?.job === focused)?.focus({preventScroll:true});
}

function paintTimeline(plan, checkpoints) {
  const tracks = $('#tracks');
  const focused = tracks.contains(document.activeElement) ? document.activeElement.dataset.shot : null;
  if (!plan) {
    tracks.replaceChildren(node('span', '创建或选择一个项目后，点击任意镜头即可跳转画布并修改内容。', 'empty-label'));
    return;
  }
  const items = plan.shots.map(shot => {
    const item = node('button', undefined, `shot${checkpoints[shot.id] ? ' passed' : ''}${shot.id === state.scope ? ' selected' : ''}`);
    item.dataset.shot = shot.id;
    item.style.flex = `${shot.end - shot.start} 1 0`;
    item.title = shot.title;
    item.setAttribute('aria-pressed', String(shot.id === state.scope));
    item.append(node('strong', shot.title), node('span', `${shot.start}–${shot.end}s · ${checkpoints[shot.id] ? '已验收' : '待验收'}`));
    item.addEventListener('click', () => {
      state.scope = state.scope === shot.id ? null : shot.id;
      if (!video.hidden && video.readyState) video.currentTime = shot.start;
      paintTimeline(plan, checkpoints);
      paintEvents();
      tracks.querySelectorAll('button')[plan.shots.indexOf(shot)]?.focus();
    });
    return item;
  });
  tracks.replaceChildren(...items);
  if (focused) items.find(item => item.dataset.shot === focused)?.focus({preventScroll:true});
}

function evidence(event) {
  const dialog = $('#evidence-dialog');
  $('#evidence-image').src = `/media/${state.id}/${event.poster}.png`;
  $('#evidence-text').textContent = [event.scope, event.reason ?? event.text,
    event.version && `版本 ${event.version.slice(0, 12)}`,
    event.reviewer && `独立验收会话 ${event.reviewer}`].filter(Boolean).join(' · ');
  dialog.showModal();
}

function paintEvents() {
  const activity = $('#activity');
  $('#clear-filter').hidden = !state.scope;
  const events = (state.scope ? state.events.filter(e => e.scope === state.scope ||
    e.scope.startsWith(`${state.scope}/`)) : state.events).slice(-180).reverse();
  if (!events.length) {
    activity.replaceChildren(node('span', '还没有制作记录。', 'empty-label'));
    return;
  }
  const scroll = activity.scrollTop;
  activity.replaceChildren(...events.map(event => {
    const item = node('div', undefined, `event ${event.phase}`);
    const body = node('div');
    const scope = ({ film:'全片', storyboard:'粗剪' })[event.scope] ?? event.scope.replace(/^shot-0?/, '镜头 ');
    const time = new Date(event.at).toLocaleTimeString('zh-CN', {hour12:false});
    body.append(node('strong', event.text), node('small', `${time} · ${scope}${event.attempt ? ` · 第 ${event.attempt} 轮` : ''}`));
    if (event.poster) {
      const button = node('button', '证据', 'text-button');
      button.type = 'button';
      button.addEventListener('click', () => evidence(event));
      body.append(button);
    }
    item.append(node('i'), body);
    return item;
  }));
  activity.scrollTop = scroll;
}

function selectShot(project, id) {
  if (!sameVersion(project) || state.selectedShotId === id) return;
  state.selectedShotId = id;
  paintNativeShots(project);
  const old = $('#shot-editor');
  if (old) old.replaceWith(buildShotEditorCard(project));
  savePosition();
}

function shotPreviewTime(project, shot) {
  const fps = project.format.fps;
  const scene = project.scenes?.find(s => s.id === shot.id);
  const first = Math.round(shot.from * fps);
  const count = Math.max(1, Math.round(shot.to * fps) - first);
  // Prefer a held frame after the entrance, leaving space before the next cut.
  const afterEntrance = Math.max(scene?.fade || 0, scene?.link?.frames || 0) + 1;
  const hold = scene?.holdFrames ? count - scene.holdFrames : 0;
  const frame = Math.min(Math.floor(count * 0.84), Math.max(afterEntrance, hold, Math.floor(count * 0.62)));
  return (first + frame) / fps;
}

function paintNativeShots(project) {
  const tracks = $('#tracks');
  const shots = project?.production?.shots ?? [];
  if (!shots.length) {
    tracks.replaceChildren(node('span', '该工程暂无分镜时间线。', 'empty-label'));
    return;
  }
  if (!state.selectedShotId || !shots.some(s => s.id === state.selectedShotId)) {
    state.selectedShotId = (shots.find(s => s.from <= state.liveTime && s.to > state.liveTime) || shots[0]).id;
  }
  tracks.replaceChildren(...shots.map((shot, idx) => {
    const selected = shot.id === state.selectedShotId;
    const item = node('button', undefined, 'shot' + (['delivered','rendered','sampled'].includes(shot.status) ? ' passed' : '') + (selected ? ' selected' : ''));
    item.type = 'button';
    item.style.flex = `${Math.max(1, shot.to - shot.from)} 1 0`;
    item.title = `${shot.title}（点击定位画布并编辑镜头）`;
    item.setAttribute('aria-pressed', String(selected));
    item.append(node('strong', `${idx + 1}. ${shot.title}`), node('span', `${shot.from.toFixed(1)}–${shot.to.toFixed(1)}s`));
    item.addEventListener('click', () => {
      seekStage(shotPreviewTime(project, shot));
      selectShot(project, shot.id);
      tracks.children[idx]?.focus({preventScroll:true});
    });
    return item;
  }));
}

function paintNative() {
  const project = state.nativeData;
  const poster = state.creative.kind === 'poster';
  const music = state.creative.kind === 'music';
  const latest = currentDelivery(project);
  const ready = !!latest;
  const job = project?.export?.versionId === project?.versionId ? project?.export : null;
  const platePending = project?.plateExport?.state === 'running';
  const pending = platePending || job?.state === 'running';
  const fmt = project?.format;
  const ratio = ratioOf(fmt);
  $('.stage').style.aspectRatio = ratio.replace(':', '/');
  $('.stage').style.maxWidth = fmt?.height ? `${62 * fmt.width / fmt.height}dvh` : '';
  $('#clear-filter').hidden = true;
  $('#empty-packs-section').hidden = true;
  $('#title').textContent = project?.title ?? '读取项目…';
  $('#subtitle').textContent = project ? [
    creativeKinds[state.creative.kind], fmt && !poster ? `${Number(fmt.duration.toFixed(2))} 秒` : null,
    music ? moods[state.creative.mood] : poster ? state.creative.aspectRatio : ratio,
    !music && pixels(fmt), fmt && !poster && !music ? `${fmt.fps} fps` : null,
    project.template?.name, project.history?.length > 1 ? `${project.history.length} 个版本` : null,
  ].filter(Boolean).join(' · ') : '';

  if (!latest && state.stageMode === 'video') state.stageMode = 'live';
  const modeBar = $('#stage-mode-bar');
  modeBar.hidden = !latest;
  $('#mode-live').textContent = poster ? '海报' : music ? '试听' : '实时画布';
  $('#mode-live').setAttribute('aria-pressed', String(state.stageMode === 'live'));
  $('#mode-video').setAttribute('aria-pressed', String(state.stageMode === 'video'));
  $('#mode-video').disabled = !latest;

  const stageThumb = $('#stage-thumb');
  stageThumb.onerror = null;
  const audioOnly = music && state.stageMode !== 'video';
  $('.stage').hidden = audioOnly;
  if (audioOnly) {
    video.pause();
    video.hidden = liveStage.hidden = stageThumb.hidden = true;
  } else if (project && state.stageMode === 'video' && latest) {
    const src = `/api/compositions/${project.projectId}/exports/${latest.id}`;
    if (video.getAttribute('src') !== src) {
      video.onloadedmetadata = () => {
        if (!video.hidden && video.getAttribute('src') === src && sameVersion(project)) seekStage(state.liveTime);
      };
      video.src = src;
    } else if (video.hidden && video.readyState) video.currentTime = state.liveTime;
    video.hidden = false;
    liveStage.hidden = true;
    stageThumb.hidden = true;
    $('#stage-empty').hidden = true;
  } else if (project && poster && state.posterFallback !== nativeKey(project)) {
    video.pause();
    video.hidden = true;
    liveStage.hidden = true;
    $('#stage-empty').hidden = true;
    stageThumb.hidden = false;
    stageThumb.onerror = () => {
      if (!sameVersion(project) || stageThumb.hidden) return;
      state.posterFallback = nativeKey(project);
      paintNative();
    };
    const src = `/api/compositions/${project.projectId}/delivery/${project.versionId}/poster-svg`;
    if (stageThumb.getAttribute('src') !== src) stageThumb.src = src;
  } else if (project) {
    if (video.hasAttribute('src')) { video.pause(); }
    video.hidden = true;
    const key = nativeKey(project);
    if (state.previewKey === key && state.previewUrl) {
      if (liveStage.getAttribute('src') !== state.previewUrl) liveStage.src = state.previewUrl;
      liveStage.hidden = false;
      stageThumb.hidden = true;
      $('#stage-empty').hidden = true;
    } else {
      liveStage.hidden = true;
      const thumb = project?.evidence?.samples?.[Math.floor((project?.evidence?.samples?.length ?? 0) / 2)];
      if (thumb) {
        stageThumb.src = `/api/compositions/${project.projectId}/evidence/${project.versionId}/${thumb.image}`;
        stageThumb.hidden = false;
        $('#stage-empty').hidden = true;
      } else if (!state.previewError) {
        stageThumb.hidden = true;
        $('#stage-empty').hidden = false;
        $('#stage-title').textContent = pending ? '正在导出 MP4' : '正在加载实时画布…';
        $('#stage-caption').textContent = project?.summary ?? '画布加载完成后可直接播放、寻帧并实时微调风格。';
      }
      void ensureLivePreview(project);
    }
  }

  $('#editable').hidden = true;
  $('#revise').hidden = true;
  $('#native-undo').hidden = $('#native-redo').hidden = !project;
  $('#native-undo').disabled = !project || !historyFor(project).undo.length;
  $('#native-redo').disabled = !project || !historyFor(project).redo.length;
  $('#native-preview').hidden = !project || music;
  $('#native-export').hidden = !project;
  $('#native-export').textContent = state.creative.kind === 'poster' ? '导出海报' : state.creative.kind === 'music' ? '导出配乐' : '导出作品';
  const dl = $('#download');
  dl.hidden = !latest;
  if (latest) {
    const recipe = job?.id === latest.id ? job.renderRecipe : null;
    const mix = recipe?.audioMixMode === 'sfx-only' ? '去 BGM' : recipe?.audioMixMode === 'plate' ? '无声底片' : '';
    dl.textContent = (!platePending && pending) || job?.state === 'failed' ? '下载上次成片' : `下载 MP4${mix ? ` · ${mix}` : ''}`;
    dl.title = [pixels(latest.checks) || (recipe ? pixels(fmt, recipe.picture?.scale || 1) : ''), mix].filter(Boolean).join(' · ');
    dl.href = `/api/compositions/${project.projectId}/exports/${latest.id}`;
    dl.download = `${project.title}${mix ? `-${mix}` : ''}.mp4`;
  }
  const dlPoster = $('#download-poster');
  dlPoster.hidden = !latest;
  if (latest) {
    const at = $('#still-frame') && $('#export-dialog').open ? Number($('#still-frame').value) / fmt.fps : state.liveTime;
    dlPoster.href = `/api/compositions/${project.projectId}/delivery/${latest.versionId}/poster?at=${at}`;
    dlPoster.download = `${project.title}-封面.jpg`;
  }
  const dlGif = $('#download-gif');
  dlGif.hidden = !latest;
  if (latest) { dlGif.href = `/api/compositions/${project.projectId}/delivery/${latest.versionId}/gif`; dlGif.download = `${project.title}.gif`; }
  const dlZip = $('#download-zip');
  dlZip.hidden = !project;
  if (project) { dlZip.href = `/api/compositions/${project.projectId}/delivery/${project.versionId}/zip`; dlZip.download = `${project.title}.zip`; }
  const audio = $('#download-audio');
  audio.hidden = !latest?.checks?.audio;
  if (!audio.hidden) {
    audio.href = `/api/compositions/${project.projectId}/delivery/${project.versionId}/audio`;
    audio.download = `${project.title}.m4a`;
  }
  $('#transport').hidden = !project || audioOnly;
  $('#play-live').hidden = $('#play-rate').hidden = state.stageMode !== 'live';
  if (fmt) {
    $('#seek').max = Math.round(fmt.duration * fmt.fps) - 1;
    syncPlayhead(state.liveTime, fmt.duration);
    paintExport(project);
  }

  $('#timeline').hidden = poster && state.stageMode === 'live' && !project?.scenes?.length;
  $('#timeline h2').textContent = audioOnly ? '配乐试听' : '分镜时间线';
  $('#tracks').hidden = music && !project?.production?.shots?.length;
  $('#time-meta').textContent = !project ? '' : audioOnly ? '点击波形定位' : state.stageMode === 'video' ?
    '成片预览' : project.scenes?.length ? '点击镜头定位 · 点击画面元素调整' : '拖动播放头定位';

  paintNativeShots(project);
  paintNativeTimelineMedia(project, job?.id === latest?.id && job?.state === 'completed' ? latest : null);
  paintAudition(project);
  paintNativeStudioDock(project);

  const status = $('#status');
  status.textContent = platePending ? '正在生成无声底片' : pending ? '正在导出' : job?.state === 'failed' ? '导出失败' : ready ? '成片就绪' : project ? '可编辑' : '读取中';
  status.className = 'badge ' + (job?.state === 'failed' ? 'blocked' : ready && !pending ? 'passed' : '');
  $('#controls').hidden = true;
  showError($('#run-error'), job?.error);
  const progress = platePending ? project.plateExport.progress : job?.progress;
  const pct = pending ? (progress?.total ? Math.min(99, Math.round(100 * (progress.frames || 0) / progress.total)) : 0) : ready ? 100 : 0;
  const progressEl = $('#bar').parentElement;
  progressEl.hidden = !pending;
  progressEl.setAttribute('role', 'progressbar');
  progressEl.setAttribute('aria-label', platePending ? '无声底片导出进度' : 'MP4 导出进度');
  progressEl.setAttribute('aria-valuenow', String(pct));
  $('#bar').style.width = `${pct}%`;
  $('#count').textContent = pending ? (progress?.total ? `正在导出 ${pct}% · ${progress.frames || 0}/${progress.total} 帧` : '准备导出…') :
    project?.export?.state === 'running' ? '旧版本仍在导出，请在完成后导出当前版本。' :
    music ? '试听当前版本，或选择其他氛围重新生成。' : (project?.summary || '');
  $('#reflection').hidden = true;

  const activity = $('#activity');
  if (project) {
    const rows = [];
    const actionsRow = node('div', undefined, 'toolbar');
    const dupBtn = node('button', '复制副本', 'button');
    dupBtn.onclick = async () => {
      try { const res = await post(`/api/compositions/${project.projectId}/duplicate`, {versionId:project.versionId,expectedTitle:project.title}); if (sameVersion(project)) activate(res.projectId, 'native'); }
      catch (e) { toast(e.message); }
    };
    const pruneBtn = node('button', '清理缓存', 'button');
    pruneBtn.onclick = async () => {
      if (!window.confirm('清理可重新生成的缓存？作品、历史版本和导出文件都会保留。')) return;
      try { const res = await post(`/api/compositions/${project.projectId}/prune`, baseOf(project)); toast(`已释放 ${(res.reclaimedBytes / 1024 / 1024).toFixed(2)} MB`); }
      catch (e) { toast(e.message); }
    };
    const delBtn = node('button', '删除项目', 'button');
    delBtn.onclick = async () => {
      if (!window.confirm(`永久删除「${project.title}」和所有历史版本？`)) return;
      try {
        await post(`/api/compositions/${project.projectId}/delete`, { ...baseOf(project), expectedTitle:project.title });
        if (project.projectId === state.id) { clearEditors(); activate(null); }
        toast('项目已删除');
      }
      catch (e) { toast(e.message); }
    };
    actionsRow.append(dupBtn, pruneBtn, delBtn);
    rows.push(actionsRow);
    if (!ready && project.previewFile?.versionId === project.versionId) {
      const a = node('a', '下载预览版 MP4', 'text-button');
      a.href = `/api/compositions/${project.projectId}/exports/${project.previewFile.id}`;
      a.download = `${project.title}-预览版.mp4`;
      rows.push(a);
    }
    for (const d of project.deliveries || []) {
      if (d.id === latest?.id) continue;
      const a = node('a', `${d.versionId === project.versionId ? '本版较早成片' : '旧版成片'} · ${d.versionId.slice(0, 8)} · 下载 MP4`, 'text-button');
      a.href = `/api/compositions/${project.projectId}/exports/${d.id}`;
      a.download = `${project.title}-${d.id.slice(0, 8)}.mp4`;
      rows.push(a);
    }
    for (const item of (project.history ?? [])) {
      const row = node('div', undefined, 'event ' + (item.current ? 'passed' : ''));
      const body = node('div');
      body.append(node('strong', item.summary || '项目版本'), node('small', `${item.current ? '当前 · ' : ''}${item.versionId.slice(0, 8)}`));
      if (!item.current) {
        const restoreBtn = node('button', '恢复', 'text-button');
        restoreBtn.onclick = () => changeProject(project, 'restore', {targetVersionId:item.versionId}, '已恢复版本');
        body.append(restoreBtn);
      }
      row.append(node('i'), body);
      rows.push(row);
    }
    activity.replaceChildren(...rows);
  }
  paintProjects();
}

function paint() {
  $('.workspace').dataset.home = String(!state.id);
  $('.workspace').dataset.kind = state.creative.kind || state.kind;
  $('#quick-create').hidden = !state.id;
  $('.stage').hidden = false;
  if (state.kind === 'native' && state.id) { paintNative(); return; }
  $('#timeline').hidden = $('#tracks').hidden = false;
  $('#timeline h2').textContent = '分镜时间线';
  $('.stage').style.aspectRatio = '';
  $('.stage').style.maxWidth = '';
  $('#transport').hidden = true;
  $('#native-redo').hidden = true;
  $('#bar').parentElement.hidden = false;
  $('#stage-mode-bar').hidden = true;
  liveStage.hidden = true;
  $('#native-mt').hidden = true;
  $('#native-waveform').hidden = true;
  $('#native-studio-dock').hidden = true;
  $('#stage-thumb').hidden = true;
  const undoBtn = $('#native-undo');
  if (undoBtn) undoBtn.hidden = true;
  $('#native-preview').hidden = true;
  $('#native-export').hidden = true;
  $('#download-poster').hidden = true;
  $('#download-gif').hidden = true;
  $('#download-zip').hidden = true;
  const { job, checkpoints } = state.data ?? { job:null, checkpoints:{} };
  const { plan, rough, delivery, reflection } = checkpoints;
  const media = delivery ?? rough;
  $('#empty-packs-section').hidden = !!state.id;
  $('#title').textContent = job?.input.title ?? '开始创作';
  $('#subtitle').textContent = job ? [
    `${job.input.duration} 秒`, job.input.resolution??'432p', `${job.input.fps} fps`,
    `${job.input.shotCount} 个镜头`, plan?.template?.name, styles[job.input.styleId], job.parent_id && '修订版本',
  ].filter(Boolean).join(' · ') : emptySubtitle;
  $('#stage-title').textContent = job ? labels[job.state] : '正在读取项目…';
  $('#stage-caption').textContent = job ? '粗剪通过独立验收后即可播放。' : '';
  if (media) {
    const src = `/media/${job.id}/${media.key}.mp4`;
    if (video.getAttribute('src') !== src) video.src = src;
  } else if (video.hasAttribute('src')) {
    video.removeAttribute('src');
    video.load();
  }
  video.hidden = !media;
  $('#stage-empty').hidden = !!media;
  $('#editable').hidden = !plan;
  $('#revise').hidden = !queuedJobs || !['blocked','passed','paused'].includes(job?.state) || !plan;
  const download = $('#download');
  download.hidden = !delivery;
  if (delivery) {
    download.textContent = '下载 MP4';
    download.title = '';
    download.href = `/media/${job.id}/${delivery.key}.mp4`;
    download.download = `${job.input.title}.mp4`;
  }
  $('#time-meta').textContent = job ? [delivery ? '成片' : rough ? '粗剪' : '', `${job.input.fps} fps`].filter(Boolean).join(' · ') : '';
  paintTimeline(plan, checkpoints);
  const status = $('#status');
  status.textContent = labels[job?.state] ?? '就绪';
  status.className = 'badge ' + (job?.state ?? '');
  const visible = queuedJobs && ['queued','running','paused','blocked'].includes(job?.state);
  $('#controls').hidden = !visible;
  $('#pause').hidden = !['queued','running'].includes(job?.state);
  $('#resume').hidden = !['paused','blocked'].includes(job?.state);
  $('#cancel').hidden = !visible;
  showError($('#run-error'), job?.error);
  const seconds = Object.keys(checkpoints).filter(k=>k.startsWith('second-')).length;
  const shots = Object.keys(checkpoints).filter(k=>/^shot-\d+$/.test(k)).length;
  const done = seconds + shots + Number(!!plan) + Number(!!delivery);
  const total = job ? job.input.duration + job.input.shotCount + 2 : 0;
  const progress = $('#bar').parentElement;
  progress.setAttribute('role', 'progressbar');
  progress.setAttribute('aria-label', '已验收工作量');
  progress.setAttribute('aria-valuenow', String(total ? Math.round(100 * done / total) : 0));
  $('#bar').style.width = total ? `${Math.round(100 * done / total)}%` : '0%';
  $('#count').textContent = job ? `${seconds}/${job.input.duration} 秒 · ${shots}/${job.input.shotCount} 个镜头已验收` : '选择模板或项目开始创作';
  $('#reflection').hidden = !reflection;
  $('#reflection p').textContent = reflection?.text ?? '';
  paintEvents();
  paintProjects();
}

async function refresh({committed = false} = {}) {
  clearTimeout(pollTimer);
  const request = ++state.request;
  state.pollController?.abort();
  const controller = state.pollController = new AbortController();
  const get = url => api(url, { signal:AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]) });
  try {
    const known = stored('selection');
    const [{ jobs }, compRes] = await Promise.all([
      get('/api/jobs'),
      get('/api/compositions'),
    ]);
    if (request !== state.request) return;
    state.jobs = jobs;
    state.compositions = compRes.projects ?? [];
    if (state.restoreSelection) {
      state.restoreSelection = false;
      const [savedKind, savedId] = String(known ?? '').includes(':') ? known.split(':') : ['job', known];
      if (savedKind === 'native' && state.compositions.some(p => p.projectId === savedId && !p.unavailable)) {
        state.kind = 'native'; state.id = savedId;
      } else if (jobs.some(j => j.id === savedId)) {
        state.kind = 'job'; state.id = savedId;
      }
    }
    const id = state.id;
    const kind = state.kind;
    if (id && kind === 'native') {
      if (state.compositions.some(p => p.projectId === id && p.unavailable)) {
        paintProjects();
        $('#sync-alert span').textContent = '当前作品暂时无法打开，可从左侧选择其他作品。';
        $('#sync-alert').hidden = false;
        return;
      }
      const data = await get(`/api/compositions/${id}`);
      if (request !== state.request || data.projectId !== id || (busyProjects.has(id) && !committed)) return;
      const changed = !sameVersion(data);
      if (changed) {
        const creative = data.creative ?? await get(`/api/compositions/${id}/creative`).catch(e => {
          if (e.status !== 404 && request === state.request) editError(`创作参数读取失败：${e.message}`);
          return {};
        });
        if (request !== state.request || (busyProjects.has(id) && !committed)) return;
        if (!committed && hasUnsaved()) {
          $('#sync-alert span').textContent = '项目已在其他地方更改。请先记下未保存的设置或复制文案，再加载新版本。';
          $('#retry-sync').textContent = '加载新版本';
          $('#sync-alert').hidden = false;
          return;
        }
        if (!state.nativeData) {
          const saved = loadJSON(`position:${id}`);
          const first = data.production?.shots?.[0];
          state.liveTime = Number.isFinite(saved.at) ? saved.at : first ? shotPreviewTime(data, first) : 0;
          state.selectedShotId = saved.shot || null;
        }
        state.liveTime = Math.max(0, Math.min(state.liveTime, data.format.duration - 1 / data.format.fps));
        closePreview();
        clearPosterDownload();
        stopAudition();
        state.stageMode = 'live';
        state.creative = creative;
        if ($('#export-dialog').open) {
          $('#export-dialog').close();
          toast('项目版本已变更，请重新确认导出设置。');
        }
      }
      // A completed silent plate is independent of the selected movie/export job.
      const repaint = changed || data.plateId !== state.nativeData.plateId ||
        JSON.stringify(data.plateExport) !== JSON.stringify(state.nativeData.plateExport) ||
        JSON.stringify([data.export, data.deliveries, data.title, data.history]) !==
        JSON.stringify([state.nativeData.export, state.nativeData.deliveries, state.nativeData.title, state.nativeData.history]);
      state.nativeData = data;
      if (repaint) paint();
      else paintProjects();
    } else if (id) {
      const data = await get(`/api/jobs/${id}?after=${state.cursor}`);
      if (request !== state.request || data.job.id !== id) return;
      const changed = data.events.length || !state.data || state.data.job.updated !== data.job.updated;
      state.data = data;
      state.events.push(...data.events);
      if (data.events.length) state.cursor = data.events.at(-1).cursor;
      if (changed) paint();
      else paintProjects();
    } else paint();
    const min = $('#duration');
    if (min) $('#shot-count').max = Math.min(8, Number(min.value) || 2);
    $('#connection').classList.add('ok');
    $('#connection').lastChild.textContent = '本地就绪';
    $('#connection').title = '';
    $('#retry-sync').textContent = '重新连接';
    $('#sync-alert').hidden = true;
  } catch (error) {
    if (request !== state.request) return;
    if (error.status === 404 && state.id && !(state.kind === 'native'
      ? state.compositions.some(p => p.projectId === state.id) : state.jobs.some(j => j.id === state.id))) {
      activate(null);
      toast('项目已不存在，请选择其他项目。');
      return;
    }
    $('#connection').classList.remove('ok');
    $('#connection').lastChild.textContent = '重连中';
    $('#connection').title = error.message;
    $('#sync-alert span').textContent = `读取失败，当前画面可能不是最新版本：${error.message}`;
    $('#sync-alert').hidden = false;
  } finally {
    if (request === state.request) schedulePoll();
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (document.hidden) return;
  const active = state.kind === 'native'
    ? state.nativeData?.export?.state === 'running' || state.nativeData?.plateExport?.state === 'running'
    : queuedJobs && ['queued','running'].includes(state.data?.job?.state);
  pollTimer = setTimeout(refresh, active ? 1500 : 5000);
}

$('#retry-sync').onclick = () => {
  const discard = $('#retry-sync').textContent === '加载新版本';
  if (discard && !window.confirm('放弃未保存的修改并加载新版本？')) return;
  refresh({committed:discard});
  loadIndustryPacks();
};
$('#retry-preview').onclick = () => { closePreview(); paint(); };
$('#home').onclick = () => activate(null);
$('#project-toggle').onclick = event => {
  event.currentTarget.setAttribute('aria-expanded', String($('#library').classList.toggle('expanded')));
};
$('#mode-live')?.addEventListener('click', () => {
  if (state.stageMode === 'live') return;
  state.stageMode = 'live';
  paintNative();
});
$('#mode-video')?.addEventListener('click', () => {
  if (!currentDelivery(state.nativeData) || state.stageMode === 'video') return;
  audition.pause();
  closePreview();
  state.stageMode = 'video';
  paintNative();
});
$('#play-live').onclick = () => {
  state.pausingForAudition = false;
  audition.pause();
  postToLive({type:'pixeloop:toggle'});
};
$('#play-rate').onchange = event => postToLive({type:'pixeloop:rate',rate:parseFloat(event.target.value)});
$('#seek').oninput = event => seekStage(Number(event.target.value) / state.nativeData.format.fps);
$('#prev-frame').onclick = () => seekStage(state.liveTime - 1 / state.nativeData.format.fps);
$('#next-frame').onclick = () => seekStage(state.liveTime + 1 / state.nativeData.format.fps);

$('#new')?.addEventListener('click', () => {
  showError($('#form-error'));
  $('#new-dialog').showModal();
  loadTemplates();
});
$('#dialog-close')?.addEventListener('click', () => $('#new-dialog').close());
$('#new-dialog')?.addEventListener('close', () => { $('#template-preview video').pause(); });
$('#evidence-close')?.addEventListener('click', () => $('#evidence-dialog').close());
$('#experience-close')?.addEventListener('click', () => $('#experience-dialog').close());
$('#experience')?.addEventListener('click', async () => {
  const list = $('#experience-list');
  list.replaceChildren(node('p','正在读取经验…'));
  $('#experience-dialog').showModal();
  try {
    const { candidates } = await api('/api/reflections');
    list.replaceChildren(...(candidates.length ? candidates.map(candidate=>{
      const group=node('section',undefined,'experience-item');
      group.append(node('h2',`${findings[candidate.category]} · ${candidate.projects} 部作品`));
      for (const source of candidate.sources) {
        const control=node('button',source.title,'text-button');
        control.addEventListener('click', () => { $('#experience-dialog').close(); activate(source.id); });
        const row=node('p',source.note);
        row.append(' ',control);
        group.append(row);
      }
      return group;
    }) : [node('p','还没有跨作品重复出现的已解决问题。')]));
  } catch (error) {
    list.replaceChildren(node('p',error.message,'error'));
  }
});
$('#clear-filter')?.addEventListener('click', () => {
  state.scope = null;
  paint();
});
$('#duration')?.addEventListener('input', event => { $('#shot-count').max = Math.min(8, Number(event.target.value) || 2); });
const chosenTemplate = () => templates.find(template=>template.id===$('#template').value);
const starterHint = $('#input-brief')?.placeholder ?? '';

async function loadTemplates() {
  if (templates.length) return;
  try {
    const result=await api('/api/templates');
    if (templates.length) return;
    templates=result.templates;
    $('#template').append(...templates.map(template=>new Option(`${template.category} · ${template.name}`,template.id)));
  } catch (error) { toast(error.message); }
}

function displayTemplate(preset=false) {
  const template=chosenTemplate();
  const summary=$('#template-summary');
  summary.hidden=!template;
  summary.textContent=template ? `${template.description} ${template.beats.map(beat=>beat.name).join(' → ')}` : '';
  const preview=$('#template-preview');
  const clip=preview.querySelector('video');
  preview.open=false;
  preview.hidden=!template?.preview;
  if(template?.preview) clip.src=template.preview;
  else {
    clip.removeAttribute('src');
    clip.load();
  }
  $('#input-brief').placeholder=template?.briefHint ?? starterHint;
  const count=$('#shot-count');
  count.readOnly=!!template;
  const close=$('#closing-line');
  const closingLabel=$('#closing-label');
  closingLabel.hidden=!template?.closingLabel;
  closingLabel.querySelector('span').textContent=template?.closingLabel ?? '';
  close.required=!!template?.closingLabel;
  close.disabled=!template?.closingLabel;
  $('#soundtrack').querySelector('[value="none"]').disabled=!!template?.audioRequired;
  const fields=$('#template-fields');
  fields.hidden=!template?.fields?.length;
  fields.replaceChildren(...(template?.fields??[]).map(field=>{
    const label=node('label',field.label);
    const control=node('input');
    control.name=field.key;
    control.required=true;
    control.maxLength=field.max;
    label.append(control);
    return label;
  }));
  if (preset && template) {
    $('#duration').value=template.duration;
    count.value=template.beats.length;
    $('#create-form').elements.palette.value=template.palette;
    $('#soundtrack').value=template.soundtrack;
    $('#soundtrack').dispatchEvent(new Event('change'));
  }
  if (!template?.closingLabel) close.value='';
  $('#duration').dispatchEvent(new Event('input'));
}

$('#template')?.addEventListener('change', () => displayTemplate(true));
$('#soundtrack')?.addEventListener('change', event => {
  const upload = event.target.value === 'upload';
  $('#audio-label').hidden = !upload;
  $('#audio-file').required = upload;
});
$('#sample')?.addEventListener('click', () => {
  const sample=chosenTemplate()?.sample ?? {
    title:'城市的夜间呼吸',
    brief:'用两段极简动效解释城市夜间降温。先展示路面逐渐释放白天热量，再说明公园和树荫让街区降温。末尾留一句行动提示。',
  };
  $('#input-title').value=sample.title;
  $('#input-brief').value=sample.brief;
  $('#closing-line').value=sample.closingLine??'';
  for(const control of $('#template-fields').querySelectorAll('input'))
    control.value=sample.fields?.[control.name]??'';
});
$('#create-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type=submit]');
  const input = Object.fromEntries(new FormData(form));
  const template=chosenTemplate();
  if (template) {
    input.templateVersion=template.version;
    if(template.fields) {
      input.templateFields=Object.fromEntries(template.fields.map(field=>[field.key,input[field.key]]));
      for(const field of template.fields) delete input[field.key];
    }
  }
  else delete input.templateId;
  for (const key of ['duration','shotCount','fps']) input[key] = Number(input[key]);
  button.disabled = true;
  showError($('#form-error'));
  try {
    if (input.soundtrack === 'upload') {
      const file = $('#audio-file').files[0];
      const asset = await api(`/api/assets?name=${encodeURIComponent(file.name)}`, { method:'POST', body:file });
      input.audioId = asset.id;
    }
    const { id } = await post('/api/jobs', input);
    $('#new-dialog').close();
    form.reset();
    displayTemplate();
    $('#soundtrack').dispatchEvent(new Event('change'));
    activate(id);
  } catch (error) { showError($('#form-error'), error.message); }
  finally { button.disabled = false; }
});

for (const action of ['pause','resume','cancel']) {
  $(`#${action}`)?.addEventListener('click', async event => {
    if (action === 'cancel' && !window.confirm('取消这次运行？已通过的记录仍可查看。')) return;
    const button = event.currentTarget;
    const id = state.id;
    button.disabled = true;
    try { await post(`/api/jobs/${id}/${action}`, {}); await refresh(); }
    catch (error) { toast(error.message); }
    finally { button.disabled = false; }
  });
}

$('#editable')?.addEventListener('click', () => {
  const { job, checkpoints } = state.data;
  const contents = { schema:1, input:job.input, plan:checkpoints.plan,
    project:checkpoints.delivery?.project ?? null };
  const url = URL.createObjectURL(new Blob([JSON.stringify(contents, null, 2)], { type:'application/json' }));
  const anchor = node('a');
  anchor.href = url;
  anchor.download = `${job.input.title}.pixeloop.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const copyEdit = ({ title,detail,motif }) => ({title,detail,motif});
$('#import')?.addEventListener('click', () => $('#import-file').click());
$('#import-file')?.addEventListener('change', async event => {
  const control = event.currentTarget;
  try {
    const file = control.files[0];
    if (!file || file.size > 256 * 1024) throw new Error('请选择 256 KB 内的 Pixeloop 工程。');
    const { schema, input, plan } = JSON.parse(await file.text());
    if (schema !== 1 || !input || !Array.isArray(plan?.shots)) throw new Error('请选择 Pixeloop 导出的工程。');
    const { id } = await post('/api/jobs', { ...input, edits:plan.shots.map(copyEdit) });
    activate(id);
  } catch (error) { toast(error.message); }
  finally { control.value = ''; }
});
$('#revise')?.addEventListener('click', () => {
  const { plan } = state.data.checkpoints;
  $('#edits').replaceChildren(...plan.shots.map((shot, index) => {
    const row = node('div', undefined, 'edit-row');
    const definitions = [
      [`镜头 ${index + 1} 标题`, 'title', shot.title, 38],
      [shot.locked?.includes('detail')?'已确认文案':'文案','detail',shot.detail,70],
      ['图形','motif',shot.motif],
    ];
    for (const [label, key, value, max] of definitions) {
      const field = node('label', label);
      const control = node(max ? 'input' : 'select');
      control.name = key;
      control.required = true;
      if (max) control.maxLength = max;
      else for (const [motif, title] of Object.entries(motifs)) control.append(new Option(title, motif));
      control.value = value;
      if(shot.locked?.includes(key) || (key==='detail' && state.data.job.input.closingLine && index===plan.shots.length-1))
        control.readOnly=true;
      field.append(control);
      row.append(field);
    }
    return row;
  }));
  $('#editor').hidden = false;
  $('#edits input').focus();
});
$('#edit-close')?.addEventListener('click', () => { $('#editor').hidden = true; $('#revise').focus(); });
$('#edit-form')?.addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type=submit]');
  const edits = [...$('#edits').children].map(row => Object.fromEntries([...row.querySelectorAll('input,select')]
    .map(control => [control.name, control.value])));
  button.disabled = true;
  try {
    const { id } = await post('/api/jobs', { ...state.data.job.input, parentId:state.id, edits });
    activate(id);
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
});

$('#project-search')?.addEventListener('input', event => {
  state.query = event.target.value;
  paintProjects();
});
$('#project-search')?.addEventListener('keydown', event => {
  if (event.key === 'Escape' && event.currentTarget.value) {
    event.preventDefault();
    event.currentTarget.value = '';
    state.query = '';
    paintProjects();
  }
});
for (const dlg of document.querySelectorAll('dialog')) {
  dlg.addEventListener('click', event => {
    if (event.target !== dlg) return;
    const r = dlg.getBoundingClientRect();
    if (event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom) return;
    if (dlg.id === 'native-dialog' && nativeForm?.inert) return;
    dlg.close();
  });
}
const nativeDialog = $('#native-dialog');
const nativeForm = $('#native-create-form');
let editPoster = null;
let creationKind = 'film';
let creationSession = 0;
const drafts = new Map();
// Only new-work forms survive reload, in this tab. Do not persist project
// edits or files. Private windows may disable storage, so retain a memory copy.
const draftKey = kind => `pixeloop:create:v1:${kind}`;
function readDraft(kind) {
  if (!drafts.has(kind)) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey(kind)));
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) drafts.set(kind,saved);
    } catch { /* Storage disabled or an unreadable draft. */ }
  }
  return drafts.get(kind);
}
function rememberDraft() {
  if (editPoster) return;
  const draft = Object.fromEntries([...nativeForm.elements].filter(el => el.name && el.type!=='file')
    .map(el => [el.name, el.type === 'checkbox' ? el.checked : el.value]));
  drafts.set(creationKind,draft);
  try { sessionStorage.setItem(draftKey(creationKind),JSON.stringify(draft)); } catch { /* Memory only. */ }
}
nativeForm.addEventListener('input', rememberDraft);
nativeForm.addEventListener('change', rememberDraft);
function setCreationBusy(busy) {
  for (const el of [nativeForm, $('#creation-modes'), $('#inspiration')].filter(Boolean)) el.inert = busy;
  nativeForm.querySelector('[type=submit]').disabled = busy;
}
optionsFor(nativeForm.elements.mood, moods);
nativeForm.elements.style.onchange = () => {
  const accent = (creationKind === 'poster' ? posterThemes : state.catalog)[nativeForm.elements.style.value]?.accent;
  if (accent) nativeForm.elements.accent.value = accent;
};
nativeForm.elements.withMusic.onchange = () => {
  nativeForm.elements.mood.disabled = creationKind === 'film' && !nativeForm.elements.withMusic.checked;
};
function creativeInput() {
  const f = nativeForm.elements;
  return {
    kind:creationKind, title:f.title.value.trim(), brief:f.brief.value.trim(), brandName:f.brandName.value.trim(),
    style:f.style.value, accent:f.accent.value, aspectRatio:f.aspectRatio.value,
    duration:Number(f.duration.value), fps:Number(f.fps.value), mood:f.mood.value,
    withMusic:creationKind === 'music' || (creationKind === 'film' && f.withMusic.checked),
  };
}
function chooseKind(kind, initial) {
  creationKind = kind;
  const poster = kind === 'poster', music = kind === 'music', blank = kind === 'blank';
  const f = nativeForm.elements;
  const themes = poster ? posterThemes : state.catalog;
  optionsFor(f.style, themes);
  optionsFor(f.aspectRatio, poster ? posterRatios : filmRatios);
  const defaults = {
    title:'', brief:'', brandName:'', style:poster ? 'watercolor' : 'keynote', mood:'keynote',
    duration:poster ? 5 : music ? 20 : 10, fps:30, aspectRatio:poster ? '4:5' : '16:9', resolution:'1080p', withMusic:!poster,
  };
  const values = {...defaults, ...(initial || readDraft(kind))};
  values.accent ||= themes[values.style]?.accent || '#60a5fa';
  for (const key of Object.keys({...defaults, accent:''})) {
    if (key === 'withMusic') f[key].checked = !!values[key];
    else f[key].value = values[key];
  }
  for (const [name, hidden] of Object.entries({
    style:blank || music, brandName:blank || music, accent:blank || music, aspectRatio:music,
    duration:poster, fps:poster || music, resolution:!blank, mood:poster || blank, withMusic:kind !== 'film',
  })) {
    f[name].closest('label').hidden = hidden;
    f[name].disabled = hidden;
  }
  const coreGrid = $('#create-core-grid');
  const extraGrid = $('#create-extra-grid');
  const styleLabel = f.style.closest('label');
  if (poster && styleLabel.parentElement !== coreGrid) coreGrid.prepend(styleLabel);
  else if (!poster && styleLabel.parentElement !== extraGrid) extraGrid.prepend(styleLabel);
  const moreOptions = $('#more-create-options');
  if (moreOptions) {
    moreOptions.hidden = music;
    moreOptions.open = false;
    moreOptions.querySelector('summary').textContent = poster ? '更多设置（品牌与主色）' : blank ? '更多设置（分辨率与帧率）' : '更多设置（风格、品牌与帧率）';
  }
  f.brief.required = !music && !poster;
  f.fps.min = blank ? 1 : 12;
  f.brief.maxLength = poster ? 240 : 8000;
  f.brandName.maxLength = poster ? 48 : 60;
  f.style.required = !blank && !music;
  if (kind === 'film') f.withMusic.onchange();
  $('#native-dialog-title').textContent = editPoster ? '编辑海报' : kind === 'film' ? '创建视频' : creativeKinds[kind];
  $('#creation-hint').textContent = {
    poster:'填写标题和海报文案，选择风格与画幅。', film:'描述开场、内容和结尾，创建后可逐镜调整。',
    music:'选择氛围和时长，直接生成可试听的配乐。', blank:'创建空白项目，后续自由编排镜头。',
  }[kind];
  $('#brief-label').textContent = poster ? '海报正文（可选，最多 240 字）' : music ? '配乐描述（可选，例如 90 BPM）' : '想展示什么？';
  f.brief.placeholder = poster ? '活动时间、地点等，每行一句' : music ? '例如：为旅行片头配乐' : '说明受众、核心内容和视觉节奏。';
  $('#creation-modes').hidden = !!editPoster;
  document.querySelectorAll('#creation-modes button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
  $('#inspiration').hidden = !['film','blank'].includes(kind);
  $('#inspiration').open = false;
  $('#director-notes').textContent = '';
  nativeForm.querySelector('[type=submit]').textContent = editPoster ? '保存海报' : music ? '生成配乐' : poster ? '创建海报' : blank ? '创建项目' : '生成分镜';
  showError($('#native-form-error'), f.style.required && !f.style.options.length ? '未读取到风格列表，请关闭并重新打开新建项目。' : null);
}
async function openCreation(kind, project = null) {
  const session = ++creationSession;
  if (!Object.keys(state.catalog).length) await loadIndustryPacks();
  if (session !== creationSession || (project && !sameVersion(project))) return;
  setCreationBusy(false);
  editPoster = project;
  chooseKind(kind, project ? state.creative : null);
  nativeDialog.showModal();
}
$('#new-native').onclick = () => openCreation('film');
$('#empty-blank-btn').onclick = () => openCreation('blank');
$('#prompt-language').onchange = paintPrompts;
for (const b of document.querySelectorAll('[data-start]')) b.onclick = () => openCreation(b.dataset.start);
for (const b of document.querySelectorAll('#creation-modes button')) b.onclick = () => chooseKind(b.dataset.kind);
$('#native-dialog-close').addEventListener('click', () => nativeDialog.close());
nativeForm.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !nativeForm.inert) {
    event.preventDefault();
    nativeForm.requestSubmit();
  }
});
nativeForm.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type=submit]');
  const input = creativeInput();
  const { kind, title, brief, duration, fps, aspectRatio } = input;
  const submittedDraft = drafts.get(kind);
  const selection = state.selection;
  const session = creationSession;
  const active = () => session === creationSession && nativeDialog.open;
  const submitLabel = button.textContent;
  setCreationBusy(true);
  button.textContent = editPoster ? '正在保存海报…' : kind === 'music' ? '正在生成配乐…' : '正在创建…';
  showError($('#native-form-error'));
  try {
    if (!title || (!brief && form.elements.brief.required)) throw new Error(!title?'请填写标题。':'请描述想展示的内容。');
    if (editPoster) {
      if (await changeProject(editPoster, 'creative', input, '已更新海报') && active()) nativeDialog.close();
      return;
    }
    const res = kind === 'blank' ? await post('/api/compositions', {
      title, brief, options:{duration, fps, resolution:form.elements.resolution.value, aspectRatio, nativeStyle:input.style, mode:'fast'},
    }) : await post('/api/creative-project', input);
    if (drafts.get(kind) === submittedDraft) {
      drafts.delete(kind);
      try { sessionStorage.removeItem(draftKey(kind)); } catch { /* Memory only. */ }
    }
    if (!active() || selection !== state.selection) {
      toast(`已创建「${title}」，可从项目列表打开。`);
      return;
    }
    nativeDialog.close();
    form.reset();
    toast(`已创建项目「${title}」`);
    activate(res.projectId, 'native');
  } catch (error) {
    if (active()) showError($('#native-form-error'), error.message);
    else toast(error.message);
  } finally {
    if (session === creationSession) {
      setCreationBusy(false);
      button.textContent = submitLabel;
    }
  }
});
$('#native-preview')?.addEventListener('click', async () => {
  const p = state.nativeData;
  if (!p) return;
  try {
    const res = await requestPreview(p);
    if (sameVersion(p) && res?.editorUrl) window.open(res.editorUrl, '_blank', 'noopener,noreferrer');
  } catch (e) { toast(e.message); }
});
// Restores create new version IDs, so server history[1] is not a logical undo cursor.
function historyFor(p) {
  const saved = histories.get(p.projectId) || loadJSON(`history:${p.projectId}`);
  const available = new Set((p.history || []).map(item => item.versionId));
  const stack = saved.head === p.versionId && Array.isArray(saved.undo) && Array.isArray(saved.redo)
    ? saved : { head:p.versionId, undo:[...available].filter(id => id !== p.versionId).reverse(), redo:[] };
  for (const key of ['undo', 'redo']) stack[key] = stack[key].filter(id => available.has(id));
  histories.set(p.projectId, stack);
  return stack;
}

function setEditingBusy(busy) {
  for (const el of document.querySelectorAll('#native-studio-dock,#activity,#native-undo,#native-redo,#native-export')) {
    el.inert = busy;
  }
}

async function changeProject(p, route, data, label, {direction, saving} = {}) {
  if (!sameVersion(p)) { editError('版本已变更，请在当前版本中重新操作。'); return false; }
  if (busyProjects.has(p.projectId)) { toast('正在保存，请稍候…'); return false; }
  if (hasUnsaved(saving) && !window.confirm('其他未保存的修改会丢失，继续？')) return false;
  const stack = historyFor(p);
  const selection = state.selection;
  const time = state.liveTime;
  const shot = state.selectedShotId;
  // An immediate undo can supersede a preview that is still being prepared.
  // Stop waiting for its old version; a failed or no-op edit still needs a preview.
  const loading = previewRequests.get(p.projectId);
  if (loading?.key === nativeKey(p)) {
    loading.controller.abort();
    if (!state.previewUrl) closePreview();
  }
  busyProjects.add(p.projectId);
  setEditingBusy(true);
  $('#status').textContent = '保存中';
  showError($('#edit-error'));
  let saved = false;
  try {
    const next = await post(`/api/compositions/${p.projectId}/${route}`, {...baseOf(p), ...data});
    if (next.versionId && next.versionId !== p.versionId) {
      if (direction) stack[direction].pop();
      else stack.redo.length = 0;
      stack[direction === 'undo' ? 'redo' : 'undo'].push(p.versionId);
      stack.head = next.versionId;
      stored(`history:${p.projectId}`, JSON.stringify(stack));
    }
    saved = true;
    if (selection === state.selection) {
      if (shot === state.selectedShotId) seekStage(time);
    }
  } catch (e) {
    if (selection === state.selection) editError(e);
  } finally {
    if (state.id === p.projectId && saved) await refresh({committed:true});
    busyProjects.delete(p.projectId);
    if (state.id === p.projectId) {
      setEditingBusy(false);
      if ($('#status').textContent === '保存中') paint();
      if (loading && sameVersion(p) && state.stageMode === 'live') void ensureLivePreview(p);
      if (saved && selection === state.selection) toast(label);
      if (!saved) refresh();
    }
  }
  return saved;
}

function moveHistory(direction) {
  const p = state.nativeData;
  const targetVersionId = p && historyFor(p)[direction].at(-1);
  if (targetVersionId) changeProject(p, 'restore', {targetVersionId}, direction === 'undo' ? '已撤销' : '已重做', {direction});
}
$('#native-undo').onclick = () => moveHistory('undo');
$('#native-redo').onclick = () => moveHistory('redo');

window.addEventListener('keydown', event => {
  if ($('dialog[open]') || event.target?.isContentEditable || ['INPUT','TEXTAREA','SELECT'].includes(event.target?.tagName)) return;
  const key = event.key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && ['z','y'].includes(key) && state.nativeData) {
    event.preventDefault();
    if (!event.repeat) moveHistory(event.shiftKey || key === 'y' ? 'redo' : 'undo');
    return;
  }
  if (['ArrowLeft','ArrowRight'].includes(event.key) && (state.nativeData || !video.hidden) && !event.target?.closest('a,video,audio')) {
    event.preventDefault();
    const step = event.shiftKey ? 1 : 1 / (state.nativeData?.format.fps || state.data?.job.input.fps || 30);
    seekStage(state.liveTime + (event.key === 'ArrowLeft' ? -step : step));
    return;
  }
  if (event.target?.closest('button,summary,a,video,audio')) return;
  if (!video.hidden) {
    if (event.code === 'Space') { event.preventDefault(); if (video.paused) video.play().catch(() => {}); else video.pause(); }
  } else if (!liveStage.hidden && state.previewUrl) {
    if (event.code === 'Space') { event.preventDefault(); $('#play-live').click(); }
  } else if (event.code === 'Space' && state.creative.kind === 'music' && audition.src) {
    event.preventDefault();
    if (audition.paused) audition.play().catch(editError); else audition.pause();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh();
  else clearTimeout(pollTimer);
});

video.addEventListener('timeupdate', () => {
  if (video.hidden || !video.readyState) return;
  syncPlayhead(video.currentTime || 0, video.duration || state.nativeData?.format?.duration || 1);
});

const roleName = {music:'配乐',bgm:'配乐',foley:'拟音',sfx:'音效',narration:'旁白',ambience:'环境声'};
function trackLabel(track) {
  const name=track.name||'';
  if(name==='foley.wav')return '动作与转场音效';
  const mood=/^synth-([a-z]+)\.wav$/i.exec(name)?.[1];
  return `${roleName[track.role] || '音轨'} · ${moods[mood] || name}`;
}

function trackSource(project, track) {
  if (!/^assets\/[^/]+\.(wav|mp3|m4a|flac|ogg|opus|aac)$/i.test(track.path)) return null;
  const path = track.path.split('/').map(encodeURIComponent).join('/');
  return `/api/compositions/${project.projectId}/preview-asset/${project.versionId}/${path}`;
}

function stopAudition() {
  audition.pause();
  audition.onloadedmetadata = audition.onerror = null;
  if (audition.hasAttribute('src')) {
    audition.removeAttribute('src');
    audition.load();
  }
  $('#audition').hidden = true;
  state.audioKey = null;
}

function paintAudition(project) {
  if (!project) return;
  const tracks = (project.mixTracks || []).filter(track => trackSource(project,track));
  const music = state.creative.kind === 'music';
  // Default to the same mix as the WAV download, retaining solo inspection.
  if (music && project.hasStems && tracks.some(t=>t.role==='ambience'))
    tracks.unshift({mix:true});
  $('#audition').hidden = !tracks.length || state.stageMode === 'video';
  if (!tracks.length || state.audioKey === nativeKey(project)) return;
  state.audioKey = nativeKey(project);
  const select = $('#audition-track');
  select.replaceChildren(...tracks.map((track, i) =>
    new Option(track.mix ? '完整试听' : trackLabel(track),String(i))));
  select.closest('label').hidden = music && tracks.length === 1;
  select.onchange = () => {
    const resume = !audition.paused;
    const time = music ? state.liveTime : audition.currentTime;
    const track = tracks[select.selectedIndex];
    const src = track.mix ? deliveryUrl(project,'music-wav') : trackSource(project,track);
    audition.onloadedmetadata = () => {
      if (!sameVersion(project) || audition.getAttribute('src') !== src) return;
      audition.currentTime = time < audition.duration ? time : 0;
      if (resume && !document.hidden) audition.play().catch(editError);
    };
    audition.onerror = () => { if (sameVersion(project)) editError('这条音轨无法试听，请检查音频文件或切换音轨。'); };
    audition.src = src;
  };
  select.onchange();
}
audition.onplay = () => {
  video.pause();
  if (!liveStage.hidden && state.previewReady && !audition.paused) {
    state.pausingForAudition = true;
    postToLive({type:'pixeloop:seek',time:state.liveTime});
  }
};
audition.ontimeupdate = () => {
  if (state.creative.kind === 'music' && video.hidden && audition.readyState) {
    syncPlayhead(audition.currentTime, audition.duration);
  }
};

function paintNativeTimelineMedia(project, latest) {
  const mt = $('#native-mt');
  const strip = $('#native-filmstrip');
  const waveEl = $('#native-waveform');
  if (!project) { mt.hidden = true; waveEl.hidden = true; return; }
  const seekByClick = ev => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const dur = (!video.hidden && video.duration) ? video.duration : (project.format?.duration || 1);
    seekStage(Math.max(0, Math.min(1, (ev.clientX - rect.left) / Math.max(1, rect.width))) * dur);
  };
  if (latest) {
    mt.hidden = false;
    strip.hidden = false;
    strip.style.backgroundImage = `url("/api/compositions/${project.projectId}/filmstrip?count=12&v=${encodeURIComponent(latest.id)}")`;
    strip.onclick = seekByClick;
  } else {
    mt.hidden = true;
    strip.hidden = true;
  }
  const wKey = `${state.selection}:${nativeKey(project)}`;
  if (state.waveKey !== wKey) {
    state.waveKey = wKey;
    state.wave = null;
    waveEl.hidden = true;
    api(`/api/compositions/${project.projectId}/waveform?bins=120`).then(data => {
      if (state.waveKey !== wKey) return;
      state.wave = data;
      if (data?.hasAudio && data.peaks?.length) {
        waveEl.hidden = false;
        waveEl.replaceChildren(...data.peaks.map(amp => {
          const bar = document.createElement('i');
          bar.style.height = `${Math.max(10, Math.round(amp * 100))}%`;
          return bar;
        }));
        waveEl.onclick = seekByClick;
      } else {
        waveEl.hidden = true;
      }
    }).catch(() => { if (state.waveKey === wKey) waveEl.hidden = true; });
  } else if (!state.wave?.hasAudio) {
    waveEl.hidden = true;
  }
}

const shotCards = new Map();
// A shot's editor can be detached from the DOM while another shot is selected.
// Each save button represents one independent edit, including individual tracks.
const unsaved = new Set();
const hasUnsaved = except => [...unsaved].some(button => button !== except);
function markUnsaved(button, label, dirty) {
  if (dirty) unsaved.add(button);
  else unsaved.delete(button);
  button.textContent = dirty ? `${label} *` : label;
}
function clearEditors() {
  shotCards.clear();
  unsaved.clear();
}
window.addEventListener('beforeunload', e => {
  if (hasUnsaved()) { e.preventDefault(); e.returnValue = true; }
});
function adjustmentEditor(scene) {
  const panel = node('details', undefined, 'adjustments');
  panel.append(node('summary', '调整位置、大小与颜色'), node('p','按画布百分比偏移；向右、向下为正。仅影响镜头中已有的元素。','section-sub'));
  const adjustments = structuredClone(scene.adjustments || {});
  const target = node('select');
  optionsFor(target, {title:'标题', lines:'正文 / 图表', asset:'素材 / 主视觉'});
  const numbers = node('div', undefined, 'form-grid');
  const fields = {};
  for (const [key, label, min, max] of [['x','水平 %',-100,100],['y','垂直 %',-100,100],['scale','缩放 ×',0.25,4]]) {
    const field = fields[key] = Object.assign(node('input'), {type:'number', min, max, step:'any', required:true});
    field.oninput = () => { (adjustments[target.value] ??= {})[key] = field.valueAsNumber; };
    numbers.append(control(label, field));
  }
  const color = Object.assign(node('input'), {type:'color'});
  color.oninput = () => { (adjustments[target.value] ??= {}).color = color.value; };
  function update() {
    const initial = adjustments[target.value] || {};
    for (const key in fields) fields[key].value = initial[key] ?? (key === 'scale' ? 1 : 0);
    color.value = initial.color || '#ffffff';
  }
  target.onchange = update;
  const reset = action('恢复该元素默认值', () => {
    delete adjustments[target.value];
    update();
    panel.dispatchEvent(new Event('input', {bubbles:true}));
  }, 'text-button');
  update();
  panel.append(control('元素', target), numbers, control('自定颜色 / 素材染色', color), reset);
  return {panel, adjustments};
}

function buildShotEditorCard(project) {
  const scenes = project.scenes ?? [];
  if (!scenes.length) return null;
  const idx = Math.max(0, scenes.findIndex(s => s.id === state.selectedShotId));
  const scene = scenes[idx];
  if (shotCards.has(scene.id)) return shotCards.get(scene.id);
  const fps = project.format?.fps || 30;
  const card = node('details', undefined, 'studio-card');
  card.id = 'shot-editor';
  shotCards.set(scene.id, card);
  card.open = true;
  card.append(node('summary', `编辑镜头 ${idx + 1}/${scenes.length} · ${scene.title || scene.id}`));
  const grid = node('div', undefined, 'shot-edit-grid');

  const titleInput = document.createElement('input');
  titleInput.value = scene.title ?? '';
  titleInput.maxLength = 140;
  titleInput.required = true;
  const titleLabel = node('label', '镜头标题');
  titleLabel.append(titleInput);

  const captionInput = document.createElement('input');
  captionInput.value = scene.caption ?? '';
  captionInput.maxLength = 160;
  captionInput.placeholder = '可选屏幕字幕';
  const captionLabel = node('label', '屏幕字幕');
  captionLabel.append(captionInput);

  const narrInput = document.createElement('textarea');
  const originalVoice = project.recordings?.some(take => take.placed);
  narrInput.rows = 2;
  narrInput.maxLength = 600;
  narrInput.value = scene.narration ?? '';
  narrInput.placeholder = '可选配音旁白文案';
  const narrLabel = node('label', '旁白文案');
  narrLabel.append(narrInput);

  const secInput = document.createElement('input');
  secInput.type = 'number';
  secInput.step = 'any';
  secInput.required = true;
  secInput.min = '1';
  secInput.max = '180';
  secInput.value = String(Number((scene.frames / fps).toFixed(3)));
  const secLabel = node('label', '时长（秒）');
  secLabel.append(secInput);

  const row = node('div', undefined, 'shot-edit-row');
  row.append(secLabel, captionLabel);

  const actions = node('div', undefined, 'toolbar');
  const specialText=scene.code?.lines?.join('\n')??scene.terminal?.command??scene.adproof?.quote??
    scene.adcta?.button??scene.logoreveal?.tagline??scene[scene.layout]?.subtitle;
  const lines = Object.assign(node('textarea'), {rows:scene.code?5:2, value:specialText??(scene.lines || []).join('\n')});
  const {panel, adjustments} = adjustmentEditor(scene);
  const edit = (values, label) => changeProject(project, 'scene', {sceneId:scene.id, ...values}, label,
    {saving:values.patch ? saveBtn : undefined});
  const saveBtn = node('button', '保存镜头', 'button primary');
  grid.oninput = e => {
    if (e.target.tagName === 'SELECT') return;
    markUnsaved(saveBtn, '保存镜头', true);
  };
  grid.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !saveBtn.disabled) {
      e.preventDefault();
      saveBtn.click();
    }
  });
  saveBtn.type = 'button';
  saveBtn.onclick = async () => {
    const invalid = grid.querySelector(':invalid');
    if (invalid) { if (panel.contains(invalid)) panel.open = true; invalid.reportValidity(); return; }
    if (!titleInput.value.trim()) return editError('请输入镜头标题。');
    const copy = lines.value.split('\n').map(s => s.trim()).filter(Boolean);
    if (specialText===undefined&&(copy.length > 5 || copy.some(s => s.length > 175))) return editError('正文最多 5 行，每行不超过 175 字。');
    const patch = {
      title:titleInput.value.trim(), frames:Math.round(secInput.valueAsNumber * fps),
      caption:captionInput.value.trim(), ...(!originalVoice && {narration:narrInput.value.trim()}),
      ...(specialText===undefined?{lines:copy}:lines.value!==specialText?{displayText:lines.value}:{}),
    };
    if (JSON.stringify(adjustments) !== JSON.stringify(scene.adjustments || {})) {
      if (Object.values(adjustments).some(a => Object.values(a).some(Number.isNaN))) return editError('请填写完整的元素偏移和缩放值。');
      patch.adjustments = adjustments;
    }
    if (await edit({patch}, '镜头已更新')) markUnsaved(saveBtn, '保存镜头', false);
  };

  const leftBtn = node('button', '← 前移', 'button');
  leftBtn.type = 'button';
  leftBtn.disabled = idx === 0;
  leftBtn.onclick = () => edit({move:-1}, '镜头已前移');

  const rightBtn = node('button', '后移 →', 'button');
  rightBtn.type = 'button';
  rightBtn.disabled = idx === scenes.length - 1;
  rightBtn.onclick = () => edit({move:1}, '镜头已后移');

  const slowBtn = node('button', '0.8× 放慢', 'button');
  slowBtn.type = 'button';
  const retime = rate => {
    secInput.value = Math.min(180, Math.max(1, (Number(secInput.value) / rate).toFixed(4)));
    secInput.dispatchEvent(new Event('input', {bubbles:true}));
  };
  slowBtn.onclick = () => retime(0.8);
  const fastBtn = node('button', '1.25× 提速', 'button');
  fastBtn.type = 'button';
  fastBtn.onclick = () => retime(1.25);
  const dupShotBtn = node('button', '复制', 'button');
  dupShotBtn.type = 'button';
  dupShotBtn.onclick = () => edit({action:'duplicate'}, '已复制镜头');
  const splitShotBtn = node('button', '按播放头拆分', 'button');
  splitShotBtn.type = 'button';
  splitShotBtn.onclick = () => {
    const start = scene.startFrame ?? scenes.slice(0,idx).reduce((n, s) => n + s.frames, 0);
    const splitFrame = Math.round(state.liveTime * fps) - start;
    if (splitFrame < fps || scene.frames - splitFrame < fps) return editError('请将播放头移至所选镜头内，拆分后两段各需至少 1 秒。');
    edit({action:'split',splitFrame}, '已按播放头拆分镜头');
  };
  const middle = action('等分', () => edit({action:'split', splitFrame:Math.floor(scene.frames / 2)}, '已等分镜头'));
  middle.disabled = scene.frames < 2 * fps;
  const delShotBtn = node('button', '删除', 'button');
  delShotBtn.type = 'button';
  delShotBtn.disabled = scenes.length <= 1;
  delShotBtn.onclick = () => { if (window.confirm(`删除镜头「${scene.title}」？`)) edit({action:'delete'}, '已删除镜头'); };

  const more = node('details',undefined,'more-edits');
  actions.append(leftBtn, rightBtn, slowBtn, fastBtn, dupShotBtn, splitShotBtn, middle, delShotBtn);
  more.append(node('summary','排序、变速与拆分'),actions);
  const voice = node('details',undefined,'more-edits');
  voice.open = !!scene.narration;
  voice.append(node('summary',originalVoice?'旁白 · 使用原声录音':'旁白'),originalVoice?
    node('p','这段视频使用原声录音，不能直接改写旁白。修改「屏幕字幕」只会改变画面上的文字，录音保持不变。','section-sub'):narrLabel);
  const label=scene.code?'代码':scene.terminal?'终端命令':scene.adcta?'按钮文字':specialText!==undefined?'正文':'正文（每行一句）';
  grid.append(titleLabel, control(label, lines), row, voice, panel, saveBtn, more);
  card.append(grid);
  return card;
}

const exportDialog = $('#export-dialog');
$('#export-close').onclick = () => exportDialog.close();
$('#native-export').onclick = () => {
  if (!state.nativeData) return;
  if (hasUnsaved() && !window.confirm('有未保存的修改，导出不会包含这些修改。仅导出已保存的版本？')) return;
  seekStage(state.liveTime);
  const frame = $('#still-frame');
  if (frame) {
    frame.value = $('#seek').value;
    frame.dispatchEvent(new Event('input'));
  }
  showError($('#export-error'));
  exportDialog.showModal();
};

function deliveryUrl(p,kind) {
  return `/api/compositions/${p.projectId}/delivery/${p.versionId}/${kind}`;
}

function deliveryLink(p, kind, title, suffix) {
  return Object.assign(node('a', title, 'button'), {
    href:deliveryUrl(p,kind), download:`${p.title}${suffix}`,
  });
}

function musicDownloads(p) {
  const music = node('div', undefined, 'toolbar');
  if (p.ambienceOnly) {
    music.append(deliveryLink(p, 'music-wav', '下载环境声 WAV', '-ambience.wav'));
    return music;
  }
  if (p.hasStems) {
    music.append(deliveryLink(p, 'music-wav', '下载配乐 WAV', '-music.wav'),
      deliveryLink(p, 'stems-zip', '分轨 + MIDI 包', '-stems.zip'));
    return music;
  }
  for (const track of p.mixTracks || []) {
    if (!['music','bgm'].includes(track.role) || !trackSource(p,track)) continue;
    const ext = track.path.split('.').pop();
    music.append(Object.assign(node('a',`原始配乐 · ${ext.toUpperCase()}`, 'button'), {
      href:trackSource(p,track),
      download:`${p.title}-${track.name || track.path.split('/').pop()}`,
    }));
  }
  return music;
}

function posterDownloads(p, companion = false) {
  const group = node('div',undefined,'toolbar');
  group.append(deliveryLink(p,'poster-svg',companion ? '封面海报 SVG' : '海报 SVG', '-poster.svg'));
  if (!companion && state.canOutline) group.append(deliveryLink(p,'poster-outline','文字转曲 SVG','-outline.svg'));
  return group;
}

// A failed generated download returns JSON, not a file. Surface that message in context.
document.addEventListener('click', async event => {
  const a = event.target.closest('a[download]');
  if (!a?.href.includes('/delivery/') || a.href.endsWith('/zip')) return;
  event.preventDefault();
  if (a.getAttribute('aria-busy') === 'true') return;
  a.setAttribute('aria-busy','true');
  showError($('#export-error'));
  try {
    const response = await fetch(a.href);
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || `下载失败（${response.status}）`);
    const url = URL.createObjectURL(await response.blob());
    Object.assign(node('a'), {href:url, download:a.download}).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { if (a.isConnected) editError(e); }
  finally { a.removeAttribute('aria-busy'); }
});

function paintExport(p) {
  const key = nativeKey(p);
  if (state.exportsKey !== key) {
    state.exportsKey = key;
    const kind = state.creative.kind;
    $('#export-title').textContent = kind === 'music' ? '导出配乐' : kind === 'poster' ? '导出海报' : '导出作品';
    $('#export-version').textContent = `${p.title} · ${kind === 'music' ? `${p.format.duration} 秒` : pixels(p.format)} · 版本 ${p.versionId.slice(0,8)}`;
    if (kind === 'music') {
      $('#export-content').replaceChildren(musicDownloads(p));
      return;
    }
    const stills = buildDeliveryHubCard(p, baseOf(p));
    if (kind === 'poster') {
      $('#export-content').replaceChildren(posterDownloads(p),stills);
      return;
    }
    const videoGroup = node('details', undefined, 'studio-card');
    videoGroup.open = true;
    const scale = node('select'), audioMixMode = node('select');
    scale.name = 'scale';
    audioMixMode.name = 'audioMixMode';
    const prefs = loadJSON(`render:${p.projectId}`);
    optionsFor(scale, {1:`原尺寸 · ${pixels(p.format)}`,2:`2× 超清 · ${pixels(p.format,2)}`}, prefs.scale);
    optionsFor(audioMixMode, {full:'保留全部声音', 'sfx-only':'去配乐，保留旁白和音效', plate:'无声底片（可导出剪映草稿）'}, prefs.audioMixMode);
    const fields = node('div', undefined, 'form-grid');
    fields.append(control('清晰度', scale), control('声音', audioMixMode));
    const resultBox = node('div');
    fields.onchange = () => resultBox.replaceChildren();
    const render = action('导出 MP4', async () => {
      const settings = { scale:Number(scale.value), audioMixMode:audioMixMode.value, loudness:'off' };
      const plate = settings.audioMixMode === 'plate';
      stored(`render:${p.projectId}`, JSON.stringify(settings));
      resultBox.replaceChildren();
      fields.inert = true;
      render.disabled = true;
      render.textContent = '正在准备导出…';
      showError($('#export-error'));
      try {
        const result = await post(`/api/compositions/${p.projectId}/render`, {
          ...baseOf(p), ...settings, allowPreview:true, quality:settings.scale === 2 ? 'high' : 'standard',
        });
        if (!sameVersion(p) || !render.isConnected) return;
        if (result.state === 'completed') {
          if (!plate) {
            const a = node('a', `${result.previewOnly ? '下载预览版' : '下载视频'} · ${pixels(p.format,settings.scale)}`, 'button primary');
            a.href = `/api/compositions/${p.projectId}/exports/${result.id}`;
            a.download = `${p.title}-${settings.audioMixMode}${result.previewOnly ? '-预览版' : ''}.mp4`;
            resultBox.append(a);
          }
        } else {
          exportDialog.close();
          toast(plate ? '正在生成无声底片，完成后可在「导出作品」里下载。' :
            result.previewOnly ? '正在本机导出预览版，完成后可下载。' : '正在本机导出，可在项目状态查看进度。');
        }
        await refresh();
      } catch (e) { if (sameVersion(p)) editError(e); }
      finally {
        fields.inert = false;
        if (sameVersion(p)) updateRenderButton(render,state.nativeData);
      }
    }, 'button primary');
    render.id = 'render-video';
    videoGroup.append(node('summary','视频 · MP4'), fields, render, resultBox);
    const music = musicDownloads(p);
    const plateLinks = Object.assign(node('div',undefined,'chip-row'), {id:'plate-links', hidden:true});
    const groups = [videoGroup, plateLinks];
    if (music.childElementCount) groups.push(music);
    $('#export-content').replaceChildren(...groups, stills);
  }
  const render = $('#render-video');
  if (!render) return;
  // Update only the links. Rebuilding the form would reset the user's next
  // export settings or remove a still-image download while the dialog is open.
  const links = $('#plate-links');
  if (links.dataset.plate !== (p.plateId || '')) {
    links.dataset.plate = p.plateId || '';
    if (p.plateId) {
      links.hidden = false;
      links.replaceChildren(Object.assign(node('a','下载无声底片','chip-btn'), {
        href:`/api/compositions/${p.projectId}/exports/${p.plateId}`,download:`${p.title}-底片.mp4`,
      }), deliveryLink(p,'jianying-zip','剪映草稿 ZIP','.jianying-draft.zip'));
    } else {
      links.hidden = true;
      links.replaceChildren();
    }
  }
  if (render.textContent !== '正在准备导出…') {
    updateRenderButton(render,p);
  }
}

function updateRenderButton(render,project) {
  const plate=project.plateExport;
  render.disabled = (plate || project.export)?.state === 'running';
  const progress = plate?.progress;
  const percent = progress?.total ? ` ${Math.min(99, Math.round(100*(progress.frames||0)/progress.total))}%` : '…';
  render.textContent = plate ? `正在生成无声底片${percent}` : render.disabled ? '正在导出…' : '导出 MP4';
}

// Static posters already have a same-origin SVG. Draw the actual vector artwork
// at the requested pixel size without launching a second browser for one frame.
async function rasterizePoster(project) {
  const img = new Image();
  img.src = `/api/compositions/${project.projectId}/delivery/${project.versionId}/poster-svg`;
  await img.decode();
  const canvas = node('canvas');
  canvas.width = project.format.width * 2;
  canvas.height = project.format.height * 2;
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
  const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
  if (!blob) throw new Error('浏览器未能生成 PNG。');
  if (!sameVersion(project)) return;
  clearPosterDownload();
  state.posterPng = URL.createObjectURL(blob);
  return {mediaPath:state.posterPng, width:canvas.width, height:canvas.height, bytes:blob.size, ext:'png'};
}

function buildDeliveryHubCard(project, baseRef) {
  const card = node('details', undefined, 'studio-card');
  const staticPoster = state.creative.kind === 'poster' && !project.scenes?.length;
  card.open = staticPoster;
  card.append(node('summary', staticPoster ? 'PNG、PDF 与多尺寸设计包' : '更多导出（静图、PDF 与封面海报）'));
  const output = node('div');
  const fmt = project.format;
  const frame = Object.assign(node('input'), {type:'range', id:'still-frame', min:0, max:Math.round(fmt.duration * fmt.fps) - 1, step:1});
  const frameLabel = node('span');
  const at = () => Number(frame.value) / fmt.fps;
  frame.oninput = () => {
    frameLabel.textContent = `静帧位置 · ${at().toFixed(2)} 秒 · 第 ${frame.value} 帧`;
    seekStage(at());
    $('#download-poster').href = `/api/compositions/${project.projectId}/delivery/${project.versionId}/poster?at=${at()}`;
  };
  const position = node('label');
  position.hidden = staticPoster;
  position.append(frameLabel, frame);
  const results = node('div');
  function showSlides(slides) {
    const grid = node('div', undefined, 'still-slides');
    for (const slide of slides) {
      const cell = node('div');
      const choose = action('', () => {
        frame.value = Math.round(slide.at * fmt.fps);
        frame.oninput();
        const shot = project.production?.shots?.find(s => s.from <= at() && s.to > at());
        if (shot) selectShot(project, shot.id);
        for (const btn of grid.querySelectorAll('button')) btn.setAttribute('aria-pressed',String(btn === choose));
      }, 'delivery-tile');
      choose.append(Object.assign(node('img'), {src:slide.mediaPath, alt:slide.title}), `选取 ${slide.at.toFixed(2)}s`);
      cell.append(choose, Object.assign(node('a','下载 PNG','text-button'), {href:slide.mediaPath, download:`${project.title}-${slide.filename}`}));
      grid.append(cell);
    }
    results.replaceChildren(grid);
  }

  const g2 = node('div', undefined, 'delivery-group');
  g2.append(position);
  const g2Grid = node('div', undefined, 'delivery-grid');

  const mkActionTile = (title, sub, fn) => {
    const btn = node('button', undefined, 'delivery-tile');
    btn.type = 'button';
    btn.append(node('strong', title), node('small', sub));
    btn.onclick = async () => {
      g2Grid.inert = true;
      showError($('#export-error'));
      btn.setAttribute('aria-busy','true');
      try { await fn(); } catch (e) { if (btn.isConnected) editError(e); }
      finally { btn.removeAttribute('aria-busy'); g2Grid.inert = false; }
    };
    return btn;
  };

  g2Grid.append(
    mkActionTile('选取静帧', '生成 3 张候选画面', async () => {
      const dur = Number(project.format?.duration) || 10;
      const times = [Number((dur * 0.14).toFixed(2)), Number((dur * 0.52).toFixed(2)), Number((dur * 0.88).toFixed(2))];
      const res = await post(`/api/compositions/${project.projectId}/render-carousel`, {
        ...baseRef, format: 'png', scale: 1, times, maxSlides: 3,
      });
      showSlides(res.slides);
    }),
    mkActionTile(staticPoster ? '海报 · 2× PNG' : '截取所选帧 · 2× PNG', pixels(fmt,2), async () => {
      let res;
      if (staticPoster) {
        try { res = await rasterizePoster(project); } catch { /* Fall back to the project's renderer. */ }
        if (!g2Grid.isConnected) return;
      }
      res ??= await post(`/api/compositions/${project.projectId}/render-image`, {
        ...baseRef, at:at(), format: 'png', scale: 2,
      });
      const img = document.createElement('img');
      img.src = state.posterPng === res.mediaPath ? $('#stage-thumb').src : res.mediaPath;
      img.className = 'still-preview'; img.alt = '高清静图';
      const link = node('a', `下载 ${res.width}×${res.height} PNG (${Math.round(res.bytes / 1024)} KB)`, 'text-button');
      link.href = res.mediaPath; link.download = `${project.title}-still.${res.ext}`;
      output.replaceChildren(img, link);
    }),
    mkActionTile('分镜套图 ZIP', '前 12 个镜头 · 2× PNG', async () => {
      const res = await post(`/api/compositions/${project.projectId}/render-carousel`, {
        ...baseRef, format: 'png', scale: 2,
      });
      showSlides(res.slides);
      const zipLink = res.zipMediaPath
        ? Object.assign(node('a', `下载 ${res.count} 张套图 ZIP`, 'text-button'), { href: res.zipMediaPath, download: `${project.title}-slides.zip` })
        : node('span', `共 ${res.count} 张`, 'empty-label');
      output.replaceChildren(zipLink);
    }),
    mkActionTile('多尺寸设计包 ZIP', '横屏 / 竖屏 / 方图 + PDF', async () => {
      const res = await post(`/api/compositions/${project.projectId}/render-design-pack`, {
        ...baseRef, at:at(), includePdf:true, includeTransparent:false,
      });
      if (!res.zipMediaPath) throw new Error('设计包未能打包，请检查本机 ZIP 工具。');
      const link = Object.assign(node('a', `下载设计包 ZIP（${res.count ?? '多尺寸'} 份）`, 'text-button'), {
        href: res.zipMediaPath, download: `${project.title}-design-pack.zip`,
      });
      output.replaceChildren(link);
    }),
    mkActionTile('导出 PDF', staticPoster ? '当前海报' : '所选静帧', async () => {
      const res = await post(`/api/compositions/${project.projectId}/render-pdf`, {
        ...baseRef, at:at(),
      });
      const link = Object.assign(node('a', `下载矢量 PDF (${Math.round((res.bytes || 0) / 1024)} KB)`, 'text-button'), {
        href: res.mediaPath, download: `${project.title}.pdf`,
      });
      output.replaceChildren(link);
    }),
  );
  if (staticPoster) {
    g2Grid.children[0].hidden = true;
    g2Grid.children[2].hidden = true;
  }
  g2.append(g2Grid, results, output);
  card.append(g2);
  if (!staticPoster) {
    const extras = posterDownloads(project, true);
    if (project.canExportSvg) extras.append(deliveryLink(project, 'svg-story', 'SVG 动画', '.svg'));
    card.append(extras);
  }
  return card;
}

function paintNativeStudioDock(project) {
  const dock = $('#native-studio-dock');
  if (!project) { dock.hidden = true; return; }
  dock.hidden = false;
  const key = `${state.selection}:${nativeKey(project)}`;
  if (state.dockKey === key) return;
  state.dockKey = key;
  clearEditors();
  const poster = state.creative.kind === 'poster';
  const music = state.creative.kind === 'music';
  const shotCard = buildShotEditorCard(project);
  dock.replaceChildren();
  if (poster) dock.append(action('编辑海报文案与配色', () => openCreation('poster', project), 'button primary'));
  if (poster && !shotCard) {
    dock.append(posterDownloads(project));
    return;
  }
  if (shotCard) {
    shotCard.open = !music && !poster;
    dock.append(shotCard);
  }
  const audioCard = node('details', undefined, 'studio-card');
  audioCard.open = music || state.keepAudioOpen === project.projectId;
  state.keepAudioOpen = null;
  audioCard.append(node('summary', music ? '调整配乐' : '配乐与音轨'));
  const mood = node('select');
  mood.id = 'replace-mood';
  optionsFor(mood,moods,project.scoreMood||state.creative.mood);
  const bpm = Object.assign(node('input'),{type:'number',min:55,max:180,step:1,value:project.tempo||'',placeholder:'跟随氛围'});
  mood.onchange=()=>{bpm.value='';};
  const label=music&&!project.ambienceOnly?'生成新版本':project.hasStems?'替换配乐':'添加配乐';
  const synth = action(label, async () => {
    if (!bpm.reportValidity()) return;
    state.keepAudioOpen = project.projectId;
    synth.disabled = true;
    synth.textContent = '正在合成…';
    await changeProject(project,'synth-music',{mood:mood.value,attach:true,...(bpm.value&&{bpm:bpm.valueAsNumber})},'配乐已更新，可播放试听');
    synth.disabled = false;
    synth.textContent = label;
  });
  synth.id = 'replace-music';
  audioCard.append(control('配乐风格',mood),control('节奏（BPM，可选）',bpm),synth);
  for (const track of music ? [] : project.mixTracks || []) {
    const gain = Object.assign(node('input'), {type:'range', min:0, max:4, step:0.01, value:track.gain});
    const initialGain = gain.value;
    const save = action('', () => changeProject(project, 'track-gain', {
      path:track.path, trackId:track.trackId, gain:gain.valueAsNumber,
    },'音量已保存',{saving:save}));
    gain.oninput = () => markUnsaved(save, `保存音量 · ${gain.value}×`, gain.value !== initialGain);
    gain.oninput();
    audioCard.append(control(trackLabel(track), gain), save);
  }
  if (project.hasStems || project.mixTracks?.length) audioCard.append(musicDownloads(project));
  if (music) dock.prepend(audioCard);
  else dock.append(audioCard);
  if (music) return;

  loadIndustryPacks().then(() => {
    if (state.dockKey !== key) return;
    const cards = [];

    const vibeCard = node('details', undefined, 'studio-card');
    vibeCard.open = !shotCard;
    vibeCard.append(node('summary', '画面风格与节奏'));
    if (project.scenes?.length && Object.keys(state.catalog).length) {
      const style = node('select');
      optionsFor(style, state.catalog, project.brand?.style || state.creative.style || 'studio');
      vibeCard.append(control('镜头主题', style), action('应用主题', () =>
        changeProject(project, 'style', {style:style.value}, '已应用画面主题')));
    }
    const {energy = 1, typeScale = 1, glow = 1} = project.vibe || {};
    const initialVibe = { energy, typeScale, glow };
    const currentVibe = {...initialVibe};
    const makeSlider = (label, field, min, max) => {
      const row = node('label', undefined, 'slider-row');
      const val = node('span', `${currentVibe[field]}×`);
      const input = document.createElement('input');
      input.name = field;
      input.type = 'range'; input.min = min; input.max = max; input.step = '0.05'; input.value = String(currentVibe[field]);
      input.oninput = () => {
        currentVibe[field] = Number(input.value);
        val.textContent = `${currentVibe[field]}×`;
        markUnsaved(saveVibe, '保存微调', Object.keys(initialVibe).some(key => currentVibe[key] !== initialVibe[key]));
        postToLive({ type:'pixeloop:vibe', energy:currentVibe.energy, typeScale:currentVibe.typeScale, glow:currentVibe.glow });
      };
      row.append(node('span', label), input, val);
      return row;
    };
    const saveVibe = action('保存微调', () => changeProject(project,'vibe',{vibe:currentVibe},'已保存画面设置',{saving:saveVibe}), 'button primary');
    const reset = action('恢复默认', () => changeProject(project,'vibe',{vibe:null},'已恢复默认参数'));
    vibeCard.append(makeSlider('动作幅度', 'energy', '0.5', '2.0'), makeSlider('字号大小', 'typeScale', '0.75', '1.5'), makeSlider('背景光晕', 'glow', '0', '2.0'), saveVibe, reset);
    if (!poster) cards.push(vibeCard);
    if (!poster && !music) {
      const canvas = node('details', undefined, 'studio-card');
      const aspect = node('select'), resolution = node('select');
      optionsFor(aspect, filmRatios, ratioOf(project.format));
      optionsFor(resolution, {'1080p':'1080p','720p':'720p'}, project.format.resolution);
      canvas.append(node('summary','画幅与分辨率'), control('画幅',aspect), control('分辨率',resolution),
        action('调整画布', () => changeProject(project,'reformat',{aspectRatio:aspect.value,resolution:resolution.value},'已调整画布')));
      cards.push(canvas);
    }

    dock.append(...cards);
  }).catch(e => { if (state.dockKey === key) editError(e); });
}

const logoDialog = $('#logo-dialog');
const logoState = { archetype: 'loop', lastData: null };
const logoArchetypeLabels = {
  loop:'精密回环', aperture:'黄金光圈', monolith:'包豪斯方碑', orbit:'瑞士轨道', prism:'等距棱镜',
  monogram:'典藏字母章', grid:'非对称矩阵', crest:'几何盾徽', wave:'声波丝带', spark:'光学星标',
};

async function refreshLogoPreview() {
  const request = logoState.request = Symbol();
  const brandName = ($('#logo-brand-name')?.value || 'PIXELOOP').trim() || 'PIXELOOP';
  const tagline = ($('#logo-tagline')?.value || '').trim();
  const accent = $('#logo-accent')?.value || '#d97706';
  try {
    const res = await post('/api/logo/preview', { brandName, tagline, archetype: logoState.archetype, accent });
    if (request !== logoState.request) return;
    logoState.lastData = res;
    const archBox = $('#logo-archetypes');
    archBox.replaceChildren(...(res.archetypes ?? []).map(id => {
      const b = node('button', logoArchetypeLabels[id] || id, 'chip-btn' + (logoState.archetype === id ? ' active' : ''));
      b.type = 'button';
      b.onclick = () => { logoState.archetype = id; void refreshLogoPreview(); };
      return b;
    }));
    const toDataUrl = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const grid = $('#logo-preview-grid');
    const mkTile = (label, cls, imgs) => {
      const box = node('div', undefined, 'logo-tile ' + cls);
      box.append(node('small', label));
      const stage = node('div', undefined, 'logo-tile-stage');
      for (const [svg, w] of imgs) {
        const img = document.createElement('img');
        img.src = toDataUrl(svg);
        if (w) { img.style.width = `${w}px`; img.style.height = `${w}px`; }
        stage.append(img);
      }
      box.append(stage);
      return box;
    };
    grid.replaceChildren(
      mkTile('浅色主组合', 'light', [[res.svgs['lockup-light.svg']]]),
      mkTile('深色反白', 'dark', [[res.svgs['lockup-dark.svg']]]),
      mkTile('纯黑单色 · 16px / 32px 极小尺寸', 'mono', [[res.svgs['mark-mono.svg'], 16], [res.svgs['mark-mono.svg'], 32], [res.svgs['lockup-mono.svg']]]),
      mkTile('动效 Logo（纯矢量 SVG）', 'dark', [[res.svgs['logo-reveal.svg']]]),
    );
    const dlBox = $('#logo-downloads');
    const dlItems = [
      ['logo-reveal.svg', '下载动效 Logo SVG', true],
      ['mark-dark.svg', '下载图标 SVG', false],
      ['lockup-light.svg', '下载浅色组合 SVG', false],
      ['lockup-dark.svg', '下载深色组合 SVG', false],
      ['mark-mono.svg', '下载单色矢量 SVG', false],
    ];
    dlBox.replaceChildren(...dlItems.map(([key, label, primary]) => {
      const btn = node('button', label, 'button' + (primary ? ' primary' : ''));
      btn.type = 'button';
      btn.onclick = () => {
        const blob = new Blob([res.svgs[key]], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `${res.brandName.toLowerCase().replace(/\s+/g, '-')}-${key}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      return btn;
    }));
  } catch (e) { toast(e.message); }
}

$('#logo-studio-btn')?.addEventListener('click', () => {
  logoDialog?.showModal();
  void refreshLogoPreview();
});
$('#logo-dialog-close')?.addEventListener('click', () => logoDialog?.close());
$('#logo-brand-name')?.addEventListener('input', () => void refreshLogoPreview());
$('#logo-tagline')?.addEventListener('input', () => void refreshLogoPreview());
$('#logo-accent')?.addEventListener('input', () => void refreshLogoPreview());

async function checkEnvironment(recheck = false) {
  const box = $('#env-alert');
  if (!box) return;
  try {
    const res = await api('/api/environment' + (recheck ? '?recheck=1' : ''));
    const nextOutline = Boolean(res.canOutline);
    if (state.canOutline !== nextOutline) {
      state.canOutline = nextOutline;
      state.exportsKey = null;
      state.dockKey = null;
      if (state.nativeData) { paintExport(state.nativeData); paintNativeStudioDock(state.nativeData); }
    }
    if (res.ready || !res.missing?.length) {
      box.hidden = true;
      return;
    }
    const detail = res.missing.map(item => `${item.label}（${item.fix}）`).join('；');
    $('#env-alert span').textContent = `本机还缺少导出工具：${detail}`;
    box.hidden = false;
  } catch { /* Non-blocking startup notice. */ }
}
$('#retry-env')?.addEventListener('click', async event => {
  const btn = event.currentTarget;
  btn.disabled = true;
  btn.textContent = '检查中…';
  try { await checkEnvironment(true); }
  finally { btn.disabled = false; btn.textContent = '重新检查'; }
});

checkEnvironment();
loadIndustryPacks();
refresh();
