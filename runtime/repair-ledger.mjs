import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { hash, Invalid, isId, reflectionKey } from './domain.mjs';
import { capturePolicy, captureRepairFrames, readTimeline } from './composition-render.mjs';
import { measureFrames, mixPcm } from './composition-quality.mjs';
import { tasteStillPresent } from './composition-taste.mjs';
import { shaFile } from './render.mjs';
import { speechRepairIssues } from './composition-speech.mjs';
import { SharedWork } from './shared-work.mjs';
import { confirmProtectedFrames } from './repair-confirmation.mjs';
import { compareRepair, protectedReviewData, repairAudio, repairCandidateProbes, repairEvidencePolicy, repairLimits, repairScope, tasteProofFrames } from './composition-repair.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const missing=error=>{if(error.code==='ENOENT')return null;throw error;};
const load=file=>readFile(file,'utf8').then(JSON.parse).catch(missing);
async function put(file,value){
  const temporary=file+'.'+randomUUID();
  try{
    await writeFile(temporary,Buffer.isBuffer(value)?value:JSON.stringify(value),{mode:0o600});
    await rename(temporary,file);
  }finally{await rm(temporary,{force:true});}
}
const targetWindows=scope=>scope.targets.map(({start,end,frame,...target})=>({
  ...target,at:frame/scope.fps,from:start/scope.fps,to:end/scope.fps,
  requiredChange:target.requiredChange??(target.channel==='both'?'either':target.channel),
}));
const selected=({id,baseline,scope,status,attempts,source,lesson})=>({
  id,baseline,status,source,attempts:attempts.length,limit:repairLimits.attempts,lesson,
  windows:targetWindows(scope),
  coverage:scope.coverage,pictureResolution:scope.fullResolution?'delivery':'preview',pictureProbes:scope.probes.length,totalFrames:scope.total,
  ...(attempts.length&&{last:attempts.at(-1)}),
});

// A fixed-frame patch cannot cover a newly approved cut of another length.
// Keep hard locks and factual corrections attached to their original scope.
export function revisedCut(active,head){
  const plan=head?.shotPlan,old=active?.original;
  return !!(old?.shotPlan?.id&&plan?.id&&plan.id!==old.shotPlan.id&&head.illustrated&&
    typeof old.requirements==='string'&&head.requirements?.startsWith(old.requirements+'\n\n最新用户修订要求')&&
    plan.review?.verdict==='proceed'&&plan.review.briefHash===hash(head.requirements)&&
    plan.shots?.length&&plan.shots.every(s=>plan.authored?.includes(s.id))&&
    Math.round(plan.duration*active.scope.fps)!==active.scope.total&&
    active.scope.targets.every(t=>!t.factCorrection&&!t.expectedText&&!t.lockOutsideAt&&!t.region));
}

export class RepairLedger {
  comparisons=new Map();
  progress(project){
    const row=this.comparisons.get(project?.projectId);
    if(row&&row.planId===project.repair?.active?.id&&row.versionId===project.versionId){
      const {phase,frames,total,updated}=row;
      return {phase,frames,total,updated};
    }
  }

  constructor(backend){this.backend=backend;this.jobs=new SharedWork();}
  file(projectId){return join(this.backend.project(projectId),'repair-loop.json');}

  async read(projectId){
    return await load(this.file(projectId))??{active:null,history:[]};
  }

  async status(projectId){
    const {active,history}=await this.read(projectId);
    const candidate=active?.attempts.at(-1);
    const recut=active?.original?.shotPlan?.id&&revisedCut(active,await this.backend.state(projectId));
    return {active:active?{...selected(active),...(recut&&{recut:true}),...(candidate&&candidate.policy!==repairEvidencePolicy&&{needsSelfTest:true})}:null,
      last:history.length?selected(history.at(-1)):null};
  }

  async reflectionCandidates(){
    const projects=await readdir(this.backend.root).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
    const cohorts=new Map();
    for(const projectId of projects.filter(isId)){
      const head=await load(join(this.backend.project(projectId),'head.json'));
      if(!head)continue;
      const brief=hash([head.title,head.requirements]);
      const {history}=await this.read(projectId);
      for(const repair of [...history].reverse()){
        if(repair.status!=='accepted'||!repair.lesson)continue;
        const categories=new Set(repair.scope.targets.map(item=>item.category));
        if(categories.size!==1||categories.has('other')||categories.has(undefined))continue;
        const category=[...categories][0],key=reflectionKey(category,repair.lesson);
        if(!key)continue;
        const sources=cohorts.get(key)?.sources??new Map();
        const accepted=repair.attempts.at(-1);
        if(accepted?.verify?.verdict!=='pass')continue;
        if(!sources.has(brief))sources.set(brief,{id:projectId,title:head.title,note:repair.lesson,
          from:repair.baseline.versionId,to:accepted.versionId,run:accepted.run});
        cohorts.set(key,{category,sources});
      }
    }
    return [...cohorts.values()].filter(({sources})=>sources.size>=2).map(({category,sources})=>({
      category,projects:sources.size,sources:[...sources.values()].slice(0,5),status:'requires-independent-replay',
    }));
  }

  async plan(input,{findings,source='request',everyFrame=false,evidenceRun}={}){
    const {projectId,revision,versionId}=input;
    return this.backend.ownWrite(projectId,async()=>{
      const head=await this.backend.state(projectId);
      this.backend.same(head,revision,versionId);
      const state=await this.read(projectId);
      const active=state.active;
      if(active&&!findings?.length)return selected(active);
      if(!Array.isArray(findings)||!findings.length||findings.length>8)
        throw new Invalid('一次返工须包含 1–8 个明确问题。');
      if(evidenceRun){
        const latest=await this.backend.readEvidence(projectId,versionId);
        const whole=await this.backend.readFilmEvidence(head,latest);
        if(latest?.run!==evidenceRun&&whole?.run!==evidenceRun)
          throw new Invalid('返工依据已经过期，请重新打开当前版本。',409);
      }
      if(source!=='request'&&findings.some(item=>item?.factCorrection))throw new Invalid('事实订正需要用户指定字段及新值。');
      const baseline=active?.baseline??{versionId,revision,evidenceRun};
      const timeline=await readTimeline(this.backend.version(projectId,baseline.versionId));
      if(active&&versionId!==baseline.versionId){
        const current=await readTimeline(this.backend.version(projectId,versionId));
        if(current.duration!==timeline.duration||current.fps!==timeline.fps)throw new Invalid('候选时间线已变化，请先恢复时基，再追加返工项。',409);
      }
      const requested=targetWindows(repairScope(timeline,findings));
      const windows=active?targetWindows(active.scope):[];
      for(const target of requested){
        const existing=windows.findIndex(w=>w.from===target.from&&w.to===target.to&&w.at===target.at&&w.channel===target.channel&&
          hash(w.region??null)===hash(target.region??null)&&w.criterion===target.criterion&&(!w.viewerMode||!target.viewerMode||w.viewerMode===target.viewerMode));
        if(existing===-1)windows.push(target);
        else{
          const prior=windows[existing];
          if(prior.factCorrection&&target.factCorrection&&hash(prior.factCorrection)!==hash(target.factCorrection)||
              prior.expectedText&&target.expectedText&&prior.expectedText!==target.expectedText)
            throw new Invalid('当前返工项已有不同的目标原文或事实订正，请明确替换原要求。',409);
          const needed=[prior.requiredChange,target.requiredChange].filter(c=>c!=='either');
          const requiredChange=new Set(needed).size>1?'both':needed[0]??'either';
          windows[existing]={...prior,...target,requiredChange,category:target.category==='other'?prior.category:target.category,
            observe:[prior.observe,target.observe].includes('playback')?'playback':prior.observe??target.observe};
        }
      }
      if(windows.length>8)throw new Invalid('合并后超过 8 个问题，请先完成当前返工，再处理其余项。',409);
      const values=new Map();
      for(const {factCorrection:fact} of windows.filter(w=>w.factCorrection)){
        if(values.has(fact.key)&&values.get(fact.key)!==fact.value)throw new Invalid('同一事实字段的目标值冲突，请先统一要求。',409);
        values.set(fact.key,fact.value);
      }
      const full=!!(everyFrame||active?.everyFrame);
      const original=active?.original??{assets:head.assets,sources:head.sources??[],summary:head.summary,requirements:head.requirements,
          direction:head.direction??null,shotPlan:head.shotPlan??null};
      const scope=repairScope(timeline,windows);
      if(active&&hash(scope.targets)===hash(active.scope.targets)&&full===!!active.everyFrame&&active.scope.coverage==='every_frame')return selected(active);
      const repair={id:randomUUID(),baseline,original,everyFrame:full,source,scope,
        status:'repairing',attempts:[],openedAt:Date.now()};
      await put(this.file(projectId),{active:repair,history:active?[...state.history.slice(-15),{...active,status:'superseded'}]:state.history});
      return selected(repair);
    });
  }

  async test(input,signal){
    signal?.throwIfAborted();
    const planId=(await this.read(input.projectId)).active?.id;
    const key=JSON.stringify([input.projectId,input.versionId,input.revision,planId]);
    return this.jobs.run(key,signal,async shared=>{
      const row={planId,versionId:input.versionId,phase:'prepare',updated:Date.now()};
      this.comparisons.set(input.projectId,row);
      try{return await this.runTest(input,shared,planId,(phase,frames,total)=>{
        Object.assign(row,{phase,frames,total,updated:Date.now()});
      });}finally{
        if(this.comparisons.get(input.projectId)===row)this.comparisons.delete(input.projectId);
      }
    });
  }

  async close(){
    await this.jobs.close();
  }

  async runTest(input,signal,planId,report){
    const {projectId,revision,versionId}=input;
    const current=await this.backend.state(projectId);
    this.backend.same(current,revision,versionId);
    const {active}=await this.read(projectId);
    if(!active)throw new Invalid('当前工程没有待复验的返工项。',409);
    if(active.id!==planId)throw new Invalid('返工计划已变更，请重新取证。',409);
    const latest=active.attempts.at(-1);
    const refresh=latest?.versionId===versionId&&latest.policy!==repairEvidencePolicy;
    if(latest?.versionId===versionId&&!refresh)return selected(active);
    if(active.status==='blocked'&&!refresh)throw new Invalid('本项已达到返工上限，可以保留上一成片或重新确定范围。',409);
    if(active.baseline.versionId===versionId)throw new Invalid('请先完成修订并保存候选版本。',409);
    const original=this.backend.version(projectId,active.baseline.versionId);
    const candidate=this.backend.version(projectId,versionId);
    const [before,after]=await Promise.all([readTimeline(original),readTimeline(candidate)]);
    const scope=repairScope(before,targetWindows(active.scope));
    const run=randomUUID();
    let attempt={run,versionId,revision,policy:repairEvidencePolicy,state:'test_failed',technicalIssues:[],pairs:[],startedAt:Date.now()};
    if(['width','height','fps','duration'].some(key=>before[key]!==after[key])){
      attempt={...attempt,signature:digest(Buffer.from(JSON.stringify([after.width,after.height,after.fps,after.duration]))),
        technicalIssues:['局部返工改变了分辨率、帧率或影片时长。']};
    }else{
      const directory=this.backend.evidenceDir(projectId,active.baseline.versionId);
      const technical=await this.backend.inspect({...input,times:scope.illustration.slice(0,12).map(frame=>frame/scope.fps)},signal);
      const candidateProbes=repairCandidateProbes(scope,before,after,{everyFrame:active.everyFrame});
      const comparisonScope={...scope,probes:candidateProbes};
      const counts=[0,0];
      const count=index=>n=>{
        counts[index]=Math.max(counts[index],n);
        report('picture',counts[0]+counts[1],candidateProbes.length*2);
      };
      count(0)(0);
      const [baseFrames,afterFrames,baseMix,candidateMix]=await Promise.all([
        this.frames(projectId,active.baseline.versionId,original,before,comparisonScope,active.id,signal,count(0)),
        this.frames(projectId,versionId,candidate,after,comparisonScope,active.id,signal,count(1)),
        this.mixInputs(original,before),this.mixInputs(candidate,after),
      ]);
      const sources=[[original,before,active.baseline.versionId],[candidate,after,versionId]];
      let images=0;
      const confirmation=await confirmProtectedFrames({
        scope:comparisonScope,original:baseFrames,candidate:afterFrames,signal,
        report:(done,total)=>report('confirm',done,total),
        capture:(side,scope)=>captureRepairFrames({
          root:sources[side][0],film:sources[side][1],chromium:this.backend.chromium,scope,signal,saveImage:bytes=>bytes,
        }),
        save:async(side,bytes)=>{
          const name=run+'-'+(images++)+'.jpg';
          await writeFile(this.backend.evidenceImage(projectId,sources[side][2],name),bytes,{mode:0o600});
          return name;
        },
      });
      report('sound');
      const baseAudio=await this.repairMix(baseMix,join(directory,'mix-'+baseMix.key+'.pcm'),signal);
      const sameMix=baseMix.key===candidateMix.key;
      const afterAudio=sameMix?baseAudio:await mixPcm({...candidateMix.options,signal});
      const audioDigest=digest(afterAudio);
      const comparison=compareRepair(comparisonScope,{frames:baseFrames,pcm:baseAudio},
        {frames:afterFrames,pcm:afterAudio,audioDigest});
      const technicalIssues=[...technical.issues.map(item=>item.reason),...protectedReviewData(before,after,scope)];
      const tasteTargets=scope.targets.filter(target=>target.taste);
      const structuralFrames=new Set(tasteTargets.filter(target=>target.taste.kind==='layout-repeat')
        .flatMap(target=>tasteProofFrames(target,scope.fps)));
      const fingerprints=new Map();
      if(structuralFrames.size){
        const samples=afterFrames.filter(sample=>sample.image&&structuralFrames.has(sample.frame))
          .map(({frame,image})=>({time:frame,image}));
        const measured=await measureFrames(samples,id=>this.backend.evidenceImage(projectId,versionId,id),this.backend.ffmpeg,signal,undefined,after);
        for(const {time,layout} of measured)fingerprints.set(time,layout);
      }
      const renderedText=new Map(afterFrames.filter(sample=>sample.text).map(sample=>[sample.frame,sample.text]));
      for(const target of tasteTargets){
        if(target.taste.kind==='spoken-copy'){
          const text=technical.speech?.lines.filter(line=>line.basis!=='captions'&&line.sourceAudible&&
            line.from<target.end/scope.fps&&line.to>target.start/scope.fps).map(line=>line.text);
          if(tasteStillPresent(target.taste,{text}))technicalIssues.push('待修时段的旁白仍是可套用到无关影片的口号，请核对实际使用的配音文稿。');
          continue;
        }
        const probes=tasteProofFrames(target,scope.fps);
        const same=probes.filter(frame=>tasteStillPresent(target.taste,{layout:fingerprints.get(frame),text:renderedText.get(frame)}));
        if(same.length>probes.length/2)technicalIssues.push(target.taste.kind==='layout-repeat'?
          '多数验收帧仍与相邻镜头采用相同构图。请改变取景、重点位置或主体与空间的关系。':
          '多数验收帧仍出现可以套用到无关影片的口号。请改为具体的对象、动作或结果。');
      }
      if(scope.targets.some(item=>item.speechKind)){
        const baseline=await this.backend.speechEvidence({...current,versionId:active.baseline.versionId,assets:active.original.assets},before,signal);
        technicalIssues.push(...speechRepairIssues(baseline,technical.speech,scope));
      }
      const pairs=afterFrames.flatMap((item,index)=>item.image?[{
        at:item.frame/scope.fps,changed:item.digest!==baseFrames[index].digest,
        before:{image:baseFrames[index].image,text:baseFrames[index].text,...(baseFrames[index].matched&&{matched:baseFrames[index].matched})},
        after:{image:item.image,text:item.text,...(item.matched&&{matched:item.matched})},
      }]:[]);
      attempt={...attempt,...comparison,...(confirmation&&{confirmation}),technicalIssues,pairs,testEvidenceRun:technical.run,audioDigest,
        pictureCoverage:'delivery_frames',checkedPictureProbes:candidateProbes.length,
        reusedPictureProbes:scope.total-candidateProbes.length,reusedUnchangedMix:sameMix,
        state:technicalIssues.length||comparison.outsideCount||comparison.missing.length?'test_failed':'awaiting_verify'};
    }
    // Adaptive probes may change when an author adds a redundant keyframe.
    // Compare rejected and replacement edits on the same delivery frames before granting a new review.
    let unchanged;
    if(attempt.state==='awaiting_verify'){
      for(const rejected of active.attempts.filter(a=>a.verify?.verdict==='fail'&&a.policy===repairEvidencePolicy)){
        if(rejected.audioDigest!==attempt.audioDigest)continue;
        if(scope.coverage==='every_frame'&&scope.fullResolution&&rejected.signature===attempt.signature){
          unchanged=rejected;break;
        }
        const probes=scope.picture.flatMap(({start,end})=>Array.from({length:end-start},(_,i)=>start+i));
        const check={probes,illustration:[],fullResolution:true};
        report('previous');
        const rejectedRoot=this.backend.version(projectId,rejected.versionId);
        const [a,b]=await Promise.all([
          readTimeline(rejectedRoot).then(film=>this.frames(projectId,rejected.versionId,rejectedRoot,film,check,active.id,signal)),
          this.frames(projectId,versionId,candidate,after,check,active.id,signal),
        ]);
        if(a.every((f,i)=>f.digest===b[i].digest)){unchanged=rejected;break;}
      }
    }
    return this.backend.ownWrite(projectId,async()=>{
      signal?.throwIfAborted();
      this.backend.same(await this.backend.state(projectId),revision,versionId);
      const state=await this.read(projectId);
      if(state.active?.id!==active.id)throw new Invalid('返工计划已变更，请重新取证。',409);
      const previous=state.active.attempts;
      const rejected=unchanged&&previous.find(item=>item.run===unchanged.run&&item.verify?.verdict==='fail');
      if(rejected&&attempt.state==='awaiting_verify'){
        const repeat={...attempt,state:'verify_failed',verify:{...rejected.verify,unchangedSince:rejected.run}};
        const repair={...state.active,status:previous.length>=repairLimits.attempts?'blocked':'repairing',
          attempts:[...previous.filter(item=>item!==rejected),repeat]};
        await put(this.file(projectId),{...state,active:repair});
        return selected(repair);
      }
      const reusable=previous.find(item=>item.versionId===attempt.versionId||item.signature===attempt.signature&&
        item.state==='test_failed'&&attempt.state==='test_failed'&&
        JSON.stringify(item.technicalIssues)===JSON.stringify(attempt.technicalIssues));
      if(!reusable&&previous.length>=repairLimits.attempts){
        const repair={...state.active,status:'blocked'};
        await put(this.file(projectId),{...state,active:repair});
        return selected(repair);
      }
      const updated=[...previous.filter(item=>item!==reusable),attempt];
      const status=attempt.state==='test_failed'?(updated.length>=repairLimits.attempts?'blocked':'repairing'):'awaiting_verify';
      const repair={...state.active,scope,status,attempts:updated};
      await put(this.file(projectId),{...state,active:repair});
      return selected(repair);
    });
  }

  async mixInputs(root,film){
    const files=new Map();
    const tracks=await Promise.all(film.audio.map(({src,...track})=>{
      if(!files.has(src))files.set(src,shaFile(join(root,src)));
      return files.get(src).then(content=>({...track,content}));
    }));
    const options={root,tracks:film.audio,duration:film.duration,ffmpeg:this.backend.ffmpeg,...repairAudio};
    return {options,key:hash(['repair-mix-v1',options.ffmpeg,repairAudio,film.duration,tracks])};
  }

  async repairMix({options},file,signal){
    const cached=await readFile(file).catch(missing);
    if(cached?.length>=64){
      const pcm=cached.subarray(64);
      if(cached.subarray(0,64).toString('ascii')===digest(pcm))return pcm;
    }
    const pcm=await mixPcm({...options,signal});
    await put(file,Buffer.concat([Buffer.from(digest(pcm),'ascii'),pcm]));
    return pcm;
  }

  async frames(projectId,versionId,root,film,scope,repairId,signal,report){
    const directory=this.backend.evidenceDir(projectId,versionId);
    await mkdir(directory,{recursive:true,mode:0o700});
    const results=[];
    for(let offset=0;offset<scope.probes.length;offset+=240){
      signal?.throwIfAborted();
      const probes=scope.probes.slice(offset,offset+240);
      const illustration=scope.illustration.filter(frame=>probes.includes(frame));
      const evidenceTargets=scope.targets?.filter(t=>(t.expectedText||t.region)&&illustration.includes(t.frame))??[];
      // Version directories are immutable. Only reuse full batches at the
      // same resolution. Text, crops and new keyframes need fresh evidence.
      const batchId=hash([repairEvidencePolicy,capturePolicy,'png-fast-v1',!!scope.fullResolution,probes]);
      const key=hash([batchId,illustration,evidenceTargets]);
      const file=join(directory,'repair-'+repairId+'-'+key+'.json');
      const cached=await load(file).catch(error=>{if(error instanceof SyntaxError)return null;throw error;});
      if(Array.isArray(cached)&&cached.length===probes.length&&cached.every((frame,i)=>
        frame?.frame===probes[i]&&/^[0-9a-f]{64}$/.test(frame.digest)&&(!illustration.includes(frame.frame)||frame.image))){
        results.push(...cached);
        report?.(results.length);
        continue;
      }
      const run=randomUUID();
      let images=0;
      const saveImage=async bytes=>{
        const image=run+'-'+images+'.jpg';
        images++;
        await writeFile(this.backend.evidenceImage(projectId,versionId,image),bytes,{mode:0o600});
        return image;
      };
      const shared=join(directory,'pixels-'+batchId+'.json');
      const prior=await load(shared).catch(error=>{if(error instanceof SyntaxError)return null;throw error;});
      const reuse=Array.isArray(prior)&&prior.length===probes.length&&
        prior.every((item,i)=>item?.frame===probes[i]&&/^[0-9a-f]{64}$/.test(item.digest));
      // Recheck the entry frame of each cached slice and every frame
      // presented to the reviewer. On drift, recapture the entire slice.
      const required=reuse?probes.filter((f,i)=>!i||illustration.includes(f)):probes;
      const capture=frames=>captureRepairFrames({root,film,chromium:this.backend.chromium,
        scope:{...scope,probes:frames,illustration},signal,saveImage,
        onFrame:n=>report?.(offset+n)});
      let batch=await capture(required);
      if(reuse&&required.length<probes.length){
        const fresh=new Map(batch.map(item=>[item.frame,item]));
        if(prior.some(({frame,digest})=>fresh.has(frame)&&fresh.get(frame).digest!==digest))batch=await capture(probes);
        else batch=prior.map(({frame,digest})=>fresh.get(frame)??{frame,digest});
      }
      signal?.throwIfAborted();
      await put(shared,batch.map(({frame,digest})=>({frame,digest})));
      await put(file,batch);
      results.push(...batch);
      report?.(results.length);
    }
    return results;
  }

  async verdict(input,{run,verdict,reason,reviewer,lesson,pictureEvidence,observations,playback,previousDecision}){
    const {projectId,revision,versionId}=input;
    return this.backend.ownWrite(projectId,async()=>{
      this.backend.same(await this.backend.state(projectId),revision,versionId);
      const state=await this.read(projectId);
      const active=state.active;
      const candidate=active?.attempts.at(-1);
      if(active?.status!=='awaiting_verify'||candidate?.run!==run||candidate?.policy!==repairEvidencePolicy||candidate.versionId!==versionId)
        throw new Invalid('候选或取证已改变，不能复用这个验收结果。',409);
      if(previousDecision!==undefined&&previousDecision!==hash(candidate.verify??null))return selected(active);
      if(reviewer==='desktop-playback'&&candidate.verify?.verdict!=='needs_playback')
        throw new Invalid('请先完成独立验收，再记录所需的播放反馈。',409);
      if(!['pass','fail','needs_playback'].includes(verdict)||typeof reason!=='string'||!reason.trim())
        throw new Invalid('请提交具体的独立验收理由。');
      const states={pass:'verified',fail:'verify_failed',needs_playback:'awaiting_playback'};
      const notes=Array.isArray(observations)?observations.filter(item=>Number.isInteger(item?.target)&&item.target>=0&&
        item.target<active.scope.targets.length&&typeof item.observed==='string'&&item.observed.trim())
        .slice(0,8).map(({target,observed})=>({target,observed:observed.trim().slice(0,500)})):[];
      const attempt={...candidate,state:states[verdict],verify:{verdict,reason:reason.trim().slice(0,1000),reviewer,pictureEvidence,
        ...(notes.length&&{observations:notes}),...(playback?.length&&{playback})}};
      const repair={...active,attempts:[...active.attempts.slice(0,-1),attempt]};
      if(verdict==='pass'){
        repair.status='accepted';
        if(typeof lesson==='string'&&lesson.trim())repair.lesson=lesson.trim().slice(0,240);
        await put(this.file(projectId),{active:null,history:[...state.history.slice(-15),repair]});
      }else{
        repair.status=verdict==='needs_playback'?'awaiting_verify':
          repair.attempts.length>=repairLimits.attempts?'blocked':'repairing';
        await put(this.file(projectId),{...state,active:repair});
      }
      return selected(repair);
    });
  }

  // Called under the project write lock after recording the full review.
  async supersedeRecut(head,review){
    const {projectId,versionId,shotPlan}=head;
    if(!review?.recutId||!review.reviewer||review.shotPlanId!==shotPlan?.id||
       review.candidate?.versionId!==versionId||review.candidate?.duration!==shotPlan.duration||
       !review.pictures?.length||review.issues?.some(i=>i.action==='revise'))return;
    const {active,history}=await this.read(projectId);
    if(active?.id!==review.recutId||!revisedCut(active,head))return;
    const archived={...active,status:'superseded',replacement:{versionId,run:review.evidenceRun}};
    await put(this.file(projectId),{active:null,history:[...history.slice(-15),archived]});
  }

  async abandon(input){
    const {projectId,revision,versionId}=input;
    return this.backend.ownWrite(projectId,async()=>{
      const head=await this.backend.state(projectId);
      this.backend.same(head,revision,versionId);
      const state=await this.read(projectId);
      if(!state.active)return null;
      const repair={...state.active,status:'abandoned'};
      await put(join(this.backend.project(projectId),'head.json'),{...head,...repair.original,
        versionId:repair.baseline.versionId,revision:repair.baseline.revision,impact:undefined,avChange:undefined,updated:Date.now()});
      await put(this.file(projectId),{active:null,history:[...state.history.slice(-15),repair]});
      return selected(repair);
    });
  }
}
