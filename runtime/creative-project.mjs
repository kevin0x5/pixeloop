import { Invalid } from './domain.mjs';
import { musicalDirection, requestedMood, tempoRequest } from './studio-music-brief.mjs';
import { atmosphereIntent, soundtrackIntent } from './studio-intent.mjs';
import { requests3d, loopShape, requestsPulse, requestsMusicalLoop } from './creative-intent.mjs';
import { explainShort,shortDefaultSeconds } from './short-explainer.mjs';
import { creationFormat } from './creation-format.mjs';
import { directFilm } from './film-director.mjs';
import { openingIllustration } from './opening-art.mjs';
import { buildPoster, buildOutlinedPoster, posterStyles } from './poster-studio.mjs';
import { styles } from './scene-catalog.mjs';
import { synthMoods } from './synth-engine.mjs';

function field(value, name, max) {
  if (value == null) return '';
  if (typeof value !== 'string' || value.trim().length > max) throw new Invalid(`${name}须为不超过 ${max} 字的文本。`);
  return value.trim();
}

// A studio turntable uses the standard movie renderer and audio mixer.
function turntable(creative, {style, mood}) {
  const {brief,title,duration,fps,brandName}=creative;
  const words=title+' '+brief;
  const shape=/球体|玻璃球|金属球|陶瓷球|圆球|\b(?:orb|sphere)\b/i.test(words)?'orb':
    /棱镜|棱柱|晶体|\bprism\b/i.test(words)?'prism':loopShape.test(words)?'knot':null;
  if(!shape||(/跳动/.test(words)&&!requestsPulse(brief))||/芯片|显卡|弹跳|弹起|落地|跳起|碰撞|拆解|组装|爆炸|篮球|足球|\b(?:gpu|chip|bounc\w*|jump\w*|collid\w*|assembl\w*)\b/i.test(words))
    throw new Invalid('这一主体或动作需要单独建模。请在可编辑工程中生成模型并编写动作，快速旋转仅支持球体、棱镜和绳结。');
  const material=/陶|瓷|ceramic/i.test(words)?'ceramic':/镜面|镀铬|chrome|polished|silver/i.test(words)?'chrome':
    /金属|银|metal/i.test(words)?'metal':'glass';
  const speed=/慢|缓|slow/i.test(words) ? 0.48:/快|fast/i.test(words)?1.6:1;
  const color=/橙|琥珀|暖|amber/i.test(words)?'#f69b54':/紫|violet/i.test(words)?'#9d83ed':
    /青|绿|teal/i.test(words)?'#45c8ac':/红|red/i.test(words)?'#ef6966':'#94bdff';
  const brand={style:style||'studio',name:brandName,accent:creative.accent||color};
  const pulse=creative.withMusic&&requestsPulse(brief);
  const scene={id:'turntable',title,layout:'stage3d',motion:'hold',transition:'cut',
    frames:Math.round(duration*fps),stage3d:{shape,material,speed,...(pulse&&{pulse:true}),clean:!brandName&&!/加上标题|显示标题|显示片名|加上片名/.test(brief),kicker:brandName||'材质与光影'}};
  return {creative:{...creative,visual:'turntable',style:brand.style,mood:mood||(pulse?'minimal':'ambient')},brand,scenes:[scene]};
}

export function planCreative(input) {
  const { kind, accent, style } = input;
  if (!['poster','film','music'].includes(kind)) throw new Invalid('请选择视频、海报或配乐。');
  const poster = kind === 'poster';
  const title = field(input.title, '标题', 100);
  if (!title) throw new Invalid('请先填写作品名称。');
  const brief = field(input.brief, '简报', poster ? 240 : 8000);
  const brandName = field(input.brandName, '品牌名', poster ? 48 : 60);
  const mood=input.mood||(kind==='film'&&input.withMusic!==false?requestedMood(brief):undefined);
  if (accent && !/^#[a-f0-9]{6}$/i.test(accent)) throw new Invalid('请选择有效的六位强调色。');
  if (style && !Object.hasOwn(styles, style)) throw new Invalid('请从风格库中选择画面风格。');
  if (mood && !Object.hasOwn(synthMoods, mood)) throw new Invalid('请从配乐库中选择氛围。');
  const short=kind==='film'&&explainShort(brief)?creationFormat(brief,input):undefined;
  const aspectRatio = poster ? input.aspectRatio || '3:4' : kind === 'film' && (input.aspectRatio||short?.aspectRatio) || '16:9';
  const fps = poster ? 30 : input.fps ?? short?.fps ?? 30;
  const seconds = poster ? 1 : input.duration ?? short?.duration ?? (short?shortDefaultSeconds:15);
  if (!Number.isInteger(fps) || fps < 12 || fps > 120 || !Number.isFinite(seconds) || seconds < 1 || seconds > 180)
    throw new Invalid('片长须在 1–180 秒之间，帧率为 12–120 的整数。');
  const duration = Math.round(seconds * fps) / fps;
  const sound=poster?{}:soundtrackIntent(brief);
  const atmosphereOnly=kind==='music' && sound.music===false && atmosphereIntent(brief).length>0;
  if(kind==='music' && sound.music===false && !atmosphereOnly)
    throw new Invalid('请指定要保留的声音，例如「只要雨声」。');
  const creative = {kind,title,brief,brandName,aspectRatio,duration,fps,
    withMusic:kind==='music' ? !atmosphereOnly : kind==='film' && input.withMusic!==false && sound.music!==false,
    ...(kind==='film'&&['all','click','operation'].includes(sound.effects)&&{withEffects:true}),
    ...(accent && {accent})};
  if (poster) {
    creative.style = style || 'watercolor';
    try {
      const {width,height,html} = buildPoster({...creative,subtitle:brief});
      return {creative,html,width,height};
    } catch (err) { throw new Invalid(err.message); }
  }
  if (!['16:9','9:16','4:5'].includes(aspectRatio)) throw new Invalid('影片支持 16:9、9:16 和 4:5 画幅。');
  if (kind === 'music') {
    if (atmosphereOnly) return {creative};
    const inferred=musicalDirection(brief);
    creative.mood=mood||inferred.mood;
    creative.bpm=input.bpm??inferred.bpm??synthMoods[creative.mood].bpm;
    if (!Number.isFinite(creative.bpm)||creative.bpm<55||creative.bpm>180)
      throw new Invalid('配乐速度须在 55–180 BPM 之间。');
    return {creative};
  }
  const tempo=input.bpm??(creative.withMusic?tempoRequest(brief).bpm:undefined);
  if(tempo!==undefined){
    if(!Number.isFinite(tempo)||tempo<55||tempo>180)throw new Invalid('配乐速度须在 55–180 BPM 之间。');
    creative.bpm=tempo;
  }
  const rhythmic=requestsMusicalLoop(brief);
  if (input.visual === 'turntable' || requests3d(brief) || rhythmic) return turntable(creative,{style,mood});
  let film = directFilm({...creative,style,mood});
  const openingArt = openingIllustration({creative,director:film.plan,scenes:film.scenes});
  if (openingArt && !style && film.brand.style === 'studio') {
    // Let the matching palette set the pace and music together. An explicit
    // style or a style instruction recognized in the brief always wins.
    film = directFilm({...creative,style:openingArt.style,mood});
  }
  const {scenes,brand,plan} = film;
  if(openingArt)for(const scene of scenes)delete scene.relief;
  if (accent) brand.accent = accent;
  creative.style = brand.style;
  creative.mood = plan.mood;
  return {creative,brand,scenes,director:plan,openingArt};
}

// A ready-to-edit starter is useful only when it really depicts the
// requested action. Preserve the normal verified project and asset workflow.
export function presentationDraft({title,brief,options={}}){
  const {aspectRatio,duration,fps,nativeStyle:style,brandPalette,palette}=options;
  if((fps??30)<12||options.preproduction||options.illustrated||options.templateChoice||
    options.templateMode==='free'||options.templateId||options.soundtrack||palette||
    !title||!brief||brief.length>600||requests3d(brief)||requestsMusicalLoop(brief)||
    /自由创作|不(?:要|用)模板|附件|截图|录屏|实拍|导入素材|指定素材|旁白|配音|按原文|(?:assets?|https?):|音轨|品牌色|字幕稿|[^\s]+\.(?:png|jpe?g|wav|mp[34])\b/iu.test(brief))return;
  const draft=planCreative({kind:'film',title,brief,aspectRatio,duration,fps,style,
    brandName:options.brandName,withMusic:options.withMusic,mood:options.mood,accent:options.accent});
  const first=draft.scenes?.[0];
  if(!first?.continuous?.presentation&&!['results','documents'].includes(first?.flow?.story?.art))return;
  if(brandPalette)draft.brand.palette=brandPalette;
  return draft;
}

export function creativeView(raw) {
  if (!raw.creative) return undefined;
  const {kind,title,brief,brandName,style,accent,aspectRatio,mood} = raw.creative;
  return {kind,title,brief,...(raw.creative.visual==='turntable'&&{visual:'turntable'}),brandName:raw.brand?.name || brandName,aspectRatio,
    style:raw.brand?.style || style,accent:raw.brand?.palette?.accent || raw.brand?.accent || accent,
    duration:raw.duration,fps:raw.fps,mood:raw.studioScore?.mood || mood,bpm:raw.studioScore?.bpm,
    withMusic:!!raw.audio?.some(t=>t.role==='music')};
}

export async function posterDelivery(raw, title, kind, signal) {
  const details = creativeView(raw);
  const hero = raw.scenes?.[0];
  const style = details?.style ?? raw.brand?.style;
  const options = details?.kind === 'poster' ? {...details,subtitle:details.brief} : {
    title:hero?.title || title, subtitle:hero?.lines?.[0] ?? '',
    brandName:raw.brand?.name, accent:raw.brand?.palette?.accent ?? raw.brand?.accent,
    style:posterStyles.includes(style) ? style : 'graphite', aspectRatio:'3:4',
  };
  const result = kind === 'poster-outline' ? await buildOutlinedPoster(options,{signal}) : buildPoster(options);
  return {type:'image/svg+xml; charset=utf-8',content:result.svg};
}

// A cut creates two independently editable shots, not two references to one
// voice recording. Refuse ambiguous timing instead of duplicating words.
export function splitScene(scene, frame, fps, id) {
  const n = frame ?? Math.floor(scene.frames / 2);
  if (!Number.isInteger(n) || n < fps || scene.frames - n < fps)
    throw new Invalid('请将播放头移到镜头内部，前后各至少保留 1 秒。');
  if (scene.narration || scene.voiceover || scene.voice || scene.cues?.length ||
      scene.objects?.length || scene.continuous || scene.model3d?.bounce || scene.detail || scene.rhythm || scene.excerpt || scene.transition === 'match')
    throw new Invalid('该镜头绑定了旁白、素材时码或接续动作，请先在分镜中调整对应时标。',409);
  const resize = frames => ({
    ...scene,frames,...(scene.holdFrames && {holdFrames:Math.min(scene.holdFrames,Math.floor(frames/3))}),
    ...(scene.entry && {entry:Object.fromEntries(Object.entries(scene.entry)
      .map(([key,v])=>[key,Math.max(1,Math.round(v*frames/scene.frames))]))}),
  });
  const left=resize(n),right={...resize(scene.frames-n),id,transition:'cut'};
  if(scene.layout==='stage3d'||scene.layout==='model3d'){
    // The original motion ends on the first still frame. Use intervals
    // so further splits and frame-rate conversion preserve the camera.
    const cfg=scene[scene.layout]??{},from=cfg.from??0,to=cfg.to??1;
    const hold=scene.holdFrames??0,active=scene.frames-Math.max(0,hold-1);
    if(hold>=right.frames)throw new Invalid('请在镜头停稳前拆分，为最后的定格留出时间。',409);
    const cut=from+(to-from)*n/active;
    delete left.holdFrames;
    if(hold)right.holdFrames=hold;
    left[scene.layout]={...cfg,from,to:cut};
    right[scene.layout]={...cfg,from:cut,to};
  }
  return [left,right];
}
