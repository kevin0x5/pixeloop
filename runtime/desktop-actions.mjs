import { brandPalette } from './composition-brand.mjs';
import { Invalid, isId, normalizeInput } from './domain.mjs';
import { getTemplate } from './templates.mjs';
import {validateNativeTemplateSelection} from './composition-templates.mjs';
import { domains, styles } from './scene-catalog.mjs';

function titleOf(brief) {
  const first=brief.trim().split(/[。！？!?\n]/u)[0];
  return Array.from(first.replace(/^(请帮我|请|帮我)?(做|制作|生成)(一[条支个部段])?/u,'').trim()||first).slice(0,26).join('');
}

function durationOf(brief) {
  const matches=[...brief.matchAll(/(?:^|[^\d.])(\d{1,2})\s*(?:秒|s\b)/gi)];
  const values=[...new Set(matches.map(match=>Number(match[1])).filter(value=>value>=4&&value<=60))];
  return values.length===1?values[0]:undefined;
}

export function createDesktopActions(store,queue) {
  const create=(input,parentId,session)=>{
    const job=store.create(input,parentId,session);
    queue.kick();
    return {id:job.id,title:job.input.title,state:job.state};
  };

  function normalizeDraft(source){
    if(!source||typeof source!=='object'||typeof source.brief!=='string')
      throw new Invalid('请先写下你想做的视频。');
    const template=source.templateId?getTemplate(source.templateId,source.templateVersion??1):undefined;
    const duration=source.duration??durationOf(source.brief)??template?.duration??15;
    const values={
      title:typeof source.title==='string'&&source.title.trim()||titleOf(source.brief),brief:source.brief,duration,
      shotCount:source.shotCount??template?.beats.length??(duration>=20?4:3),
      fps:source.fps??30,resolution:source.resolution??'1080p',
      palette:source.palette??template?.palette??'cobalt',styleId:source.styleId??'minimal-product',
      soundtrack:source.audioId?'upload':source.soundtrack??template?.soundtrack??'pulse',
      creativeNotes:source.creativeNotes,trackSource:source.trackSource,audioId:source.audioId,language:source.language,reviewStoryboard:true,
    };
    if(source.templateId) Object.assign(values,{templateId:source.templateId,templateVersion:source.templateVersion??1,
      templateFields:source.templateFields,closingLine:source.closingLine});
    return normalizeInput(values);
  }
  function checkSession(session){
    if(typeof session!=='string'||!/^[a-z0-9_-]{1,128}$/i.test(session)) throw new Invalid('会话编号无效。');
  }
  return {
    draft(source,session){
      const settings=typeof session==='string'?store.creationSettings(session):null;
      const input={...source,...settings};
      if(settings?.templateId)delete input.shotCount;
      return create(normalizeDraft(input),null,settings?session:null);
    },
    settings(session,options){
      checkSession(session);
      if(options===undefined)return store.creationSettings(session);
      if(options===null){store.setCreationSettings(session,null);return null;}
      if(typeof options!=='object'||Array.isArray(options))throw new Invalid('视频设置无效。');
      const approved=['creativeNotes','trackSource','title','duration','fps','resolution','aspectRatio','styleId','nativeStyle','nativeDomain','brandPalette','soundtrack','audioId','templateMode','templateId','templateVersion','templateFields','closingLine'];
      const settings=Object.fromEntries(approved.filter(key=>options[key]!==undefined).map(key=>[key,options[key]]));
      if(settings.aspectRatio!==undefined&&!['4:5','16:9','9:16'].includes(settings.aspectRatio))throw new Invalid('请选择支持的画幅。');
      if(settings.brandPalette)settings.brandPalette=brandPalette(settings.brandPalette);
      if(settings.nativeStyle!==undefined&&!Object.hasOwn(styles,settings.nativeStyle)||
         settings.nativeDomain!==undefined&&!Object.hasOwn(domains,settings.nativeDomain))throw new Invalid('请选择支持的影片领域与画面风格。');
      if(settings.trackSource){
        const asset=settings.audioId&&store.asset(settings.audioId);
        if(!asset)throw new Invalid('请重新选择配乐。');
        settings.trackSource={...settings.trackSource,sha256:asset.sha};
      }
      if(settings.templateMode!==undefined&&!['auto','free'].includes(settings.templateMode)||
         settings.templateId&&(!getTemplate(settings.templateId,settings.templateVersion??1)||settings.templateMode==='free'))
        throw new Invalid('请选择可用的制作模板或自由创作。');
      if(settings.templateFields!==undefined)validateNativeTemplateSelection(settings.templateId,settings.templateFields);
      if(settings.closingLine!==undefined&&typeof settings.closingLine!=='string')throw new Invalid('片尾文字格式无效。');
      const normalized=normalizeDraft({...settings,templateId:undefined,templateVersion:undefined,templateFields:undefined,
        closingLine:undefined,brief:'验证会话视频设置'});
      if(normalized.audioId&&!store.asset(normalized.audioId))throw new Invalid('配乐不存在。');
      if(settings.trackSource)settings.trackSource=normalized.trackSource;
      if(settings.creativeNotes)settings.creativeNotes=normalized.creativeNotes??[];
      store.setCreationSettings(session,settings);
      return settings;
    },
    revise(id,source){
      if(!source||typeof source!=='object'||!isId(id)) throw new Invalid('请选择作品和要修改的镜头。');
      if(typeof source.direction!=='string'||!source.direction.trim()) throw new Invalid('请写下这一镜需要怎么改。');
      const job=store.get(id);
      const plan=store.checkpoint(id,'plan');
      if(!plan?.shots.some(shot=>shot.id===source.shotId)) throw new Invalid('此镜头还没有可修订的分镜。',409);
      const {edits,...input}=job.input;
      return create(normalizeInput({...input,direction:source.direction,shotId:source.shotId,reviewStoryboard:true}),id);
    },
  };
}
