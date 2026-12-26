import { unresolvedPlayback } from './composition-direction.mjs';
import { listShotRecipes } from './shot-recipes.mjs';
import { readingFrames } from './composition-captions.mjs';

const catalog=listShotRecipes();
const modes=[
  ['network',/分流|两路|一路.+一路|合并|并行|汇合|去重|merge|parallel|split/iu,['morph-continuity-cut','compare-duel-statement']],
  ['return',/重试|反馈|回到|写回|回流|循环|retry|feedback/iu,['morph-continuity-cut','hero-single-focus']],
  ['contact',/碰撞|落地|接触|反弹|跃起|击中|冲击|impact|bounce|contact/iu,['hero-single-focus','hook-three-beat-punch']],
  ['volume',/爆炸图|拆解|装配|内部|三维|3d|剖面|assemble|explode/iu,['exploded-3d-showcase','hero-single-focus']],
  ['change',/改版|前后|对照|比较|对比|before|compare/iu,['compare-duel-statement','editorial-redline-makeover']],
  ['interaction',/点击|菜单|界面|录屏|操作|screen|menu|click/iu,['screencast-auto-zoom','card-deal-cascade']],
  ['process',/因果|先后|导致|步骤|流程|→|引发|process|cause/iu,['morph-continuity-cut','card-deal-cascade']],
  ['rank',/名次|排行|排名|超越|rank/iu,['barrace-momentum','infographic-metric-wall']],
  ['metric',/指标|数字|数据|图表|chart|metric/iu,['infographic-metric-wall','compare-duel-statement']],
  ['code',/代码|终端|命令行|code|terminal/iu,['code-spotlight-walkthrough','terminal-live-command']],
  ['brand',/标志|标识|品牌|logo|wordmark/iu,['logo-kinetic-reveal','wordmark-ink-stamp']],
  ['finish',/收尾|片尾|回应|结尾|closing|finale/iu,['wordmark-ink-stamp','keynote-finale-cta']],
  ['subject',/./u,['hero-single-focus','spotlight-proof-quote']],
];

export function shotIntent(text) {
  return (modes.find(([,match])=>match.test(text))??modes.at(-1))[0];
}

export function findShots(intent,learned=[],energy) {
  const [mode,,ids]=modes.find(([name])=>name===intent)??modes.find(([,match])=>match.test(intent))??modes.at(-1);
  const counts=learned.filter(p=>p.intent===mode);
  const ranked=ids.map((id,i)=>{
    const recipe=catalog.find(r=>r.id===id);
    const n=counts.filter(p=>p.recipe===id).length;
    const penalty=Number.isFinite(energy)?Math.abs(energy-recipe.energy)*.65:0;
    return {recipe,score:Math.min(.9,n*.28)-i*.45-penalty};
  });
  return ranked.sort((a,b)=>b.score-a.score).map(p=>p.recipe);
}

// Build a picture before animating. Prior observations can resolve a tie
// but cannot override the explicit staging, timing or subject of this film.
export function designShots(plan,learned=[]) {
  if(!plan?.goals)return [];
  let previous;
  return plan.shots.map(shot=>{
    const {staging,actionContract:c,startFrame:start,check}=shot;
    const intent=shotIntent([shot.title,shot.action,shot.outcome,c?.cause].join(' '));
    const track=c?.track;
    const options=findShots(intent,learned);
    const matching=learned.filter(p=>p.intent===intent&&p.motion===(track?.motion??'still'));
    const wide=['network','change','process','return'].includes(intent);
    const close=intent==='contact'||(track?.partner&&intent!=='volume');
    const scales=wide?['wide','medium','detail']:close?['detail','medium','wide']:['medium','detail','wide'];
    const votes=s=>matching.filter(p=>p.scale===s).length;
    const preferred=scales.sort((a,b)=>votes(b)-votes(a))[0];
    const scale=staging?.scale??(track?.exitEdge?'wide':preferred);
    const keep=previous && track && previous.id===track.id;
    const frame=start+(c?.resultFrame??check.frame);
    const action=start+(c?.contactFrame??c?.actionFrame??check.frame);
    const reading=readingFrames(check.readText,plan.fps);
    const extra=Math.max(0,reading-((check.throughFrame??check.frame)-check.frame+1));
    const picture={shotId:shot.id,intent,frame,actionFrame:action,scale,
      subject:staging?.focus??c?.subject??shot.title,
      result:shot.outcome,anchor:staging?.anchor??track?.partner??(keep?previous.id:undefined),
      ...(keep&&{carry:track.id}),...(extra&&{readingShortBy:extra}),
      recipe:options[0].id,hold:Math.min(shot.endFrame-frame,Math.ceil(options[0].minHoldSec*plan.fps)),
      ...(votes(scale)>0&&!staging&&{learnedScale:true})};
    previous=track;
    return picture;
  });
}

// Store one bounded, content-free observation per approved shot. No
// identifiers, times, text, paths, media, world coordinates or source code.
// A recommendation is not evidence that its recipe was used.
const layoutRecipe={flow:'morph-continuity-cut',compare:'compare-duel-statement',model3d:'exploded-3d-showcase',
  code:'code-spotlight-walkthrough',terminal:'terminal-live-command',screencast:'screencast-auto-zoom',
  infographic:'infographic-metric-wall',barrace:'barrace-momentum',wordmark:'wordmark-ink-stamp',
  redline:'editorial-redline-makeover',logoreveal:'logo-kinetic-reveal'};

export function acceptedPatterns(state,evidence,scenes=[]){
  const plan=state.shotPlan, review=evidence.qualityReview;
  const ready=review?.verdict==='ready_for_playback' ||
    review?.verdict==='needs_playback'&&review.windows?.length&&!unresolvedPlayback(evidence);
  if(!plan?.goals||!plan.pictures?.length||evidence.scope!=='film'||!evidence.run||
      evidence.verify?.verdict!=='pass'||evidence.verify.evidenceRun!==evidence.run||
      !ready||review.evidenceRun!==evidence.run||
      review.shotPlanId!==plan.id||review.directionId!==state.direction?.id||
      review.issues?.some(i=>i.action==='revise')||evidence.artReview?.verdict==='revise')return [];
  return plan.shots.flatMap(s=>{
    const p=plan.pictures.find(t=>t.shotId===s.id);
    if(!p||!evidence.samples?.some(sample=>Math.abs(sample.time*plan.fps-p.frame)<.5))return [];
    const actual=scenes.find(a=>a.startFrame<=p.frame && a.endFrame>p.frame);
    const recipe=actual && layoutRecipe[actual.layout];
    return [{intent:p.intent,scale:s.staging?.scale??p.scale,motion:s.actionContract?.track?.motion??'still',
      ...(typeof recipe==='string'&&{recipe})}];
  });
}

export function safePatterns(rows){
  if(!Array.isArray(rows))return [];
  return rows.slice(0,60).flatMap(row=>{
    if(!modes.some(([intent])=>intent===row?.intent)||!['wide','medium','detail'].includes(row.scale)||
        !['move','rise','fall','turnX','bounce','jump','transform','still'].includes(row.motion))return [];
    return [{intent:row.intent,scale:row.scale,motion:row.motion,
      ...(catalog.some(r=>r.id===row.recipe)&&{recipe:row.recipe})}];
  });
}
