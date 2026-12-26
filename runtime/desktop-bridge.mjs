import { projectPath } from './composition-files.mjs';

export const desktopRoute='/api/pixeloop/desktop';

export const deliveryKinds=Object.freeze(['srt','vtt','script','zip','poster','gif','webp','audio','otio','template','microsite','explainer-html','model-html','svg-story','storyboard-html','jianying-zip','stems-zip','poster-svg','poster-outline','music-wav']);
export const deliveryPath=new RegExp(`^/api/compositions/([a-f0-9-]{36})/delivery/([a-f0-9-]{36})/(${deliveryKinds.join('|')})$`);
export const imagePath=/^\/api\/compositions\/([a-f0-9-]{36})\/images\/([a-f0-9-]{36})\/((?:still|slide-\d{2}|channel-(?:\d+x\d+|A4|transparent))\.(?:png|jpg|webp)|(?:carousel|design-pack)\.zip|poster\.pdf)$/;
export const compositionAction=/^\/api\/compositions\/([a-f0-9-]{36})\/(creative|style|preview|review-clip|brand|vibe|apply-brand-kit|mix-priority|track-gain|av-cue|av-review|action-review|reference-review|reference-cuts|reference-plan|remake-reference|cutout|generate-image|swap-asset|kinetic-captions|render-image|render-carousel|render-pdf|render-design-pack|audit-image|audit-platform|ad-matrix|render-alpha|jump-cut|synth-music|build-3d|diagram-svg|insert-block|insert-recipe|render|scene|inspect|revision-draft|art-review|prototype-played|prototype-decision|quality-playback|repair-preview|repair-playback|repair-restore|rename|duplicate|delete|restore|reformat|prune|lint|beat-sync|publish-template|batch)$/;
const readPath=/^\/(?:api\/(?:jobs(?:\/[a-f0-9-]{36})?|brand-kits|blocks|industry-packs|shot-recipes|prompt-gallery|compositions(?:\/[a-f0-9-]{36}(?:\/exports\/[a-f0-9-]{36}|\/creative|\/storage|\/waveform|\/filmstrip|\/kinetic-captions|\/preview-frame\/[a-f0-9-]{36}|\/alpha\/[a-f0-9-]{36}\/overlay\.(?:mov|webm)|\/evidence\/[a-f0-9-]{36}\/[a-f0-9-]{36}-\d{1,3}\.jpg|\/review-clips\/[a-f0-9-]{36}\/(?:review-\d{1,5}-\d{1,5}|pair-[0-9a-f]{64}-(?:before|after))\.mp4)?)?|community-templates|composition-session|native-templates|templates|reflections|creation-settings|source-inbox|scene-catalog|environment)|media\/[a-f0-9-]{36}\/[a-z0-9-]+\.(?:png|mp4)|(?:native-templates|templates)\/[a-z-]+\/\d+\.mp4)$/;
const writePath=/^\/api\/(?:assets|draft|template-match|creation-settings|logo\/preview|brand-kits(?:\/delete)?|blocks(?:\/delete)?|industry-packs\/create|source-inbox(?:\/(?:remove|preview|order))?|creative-project|compositions(?:\/import)?|jobs\/[a-f0-9-]{36}\/(?:pause|resume|cancel|approve|revise))$/;

// Validate before URL normalization. The sandbox may only make cross-site
// reads of a version's resources, never of project state or HTML documents.
export function previewAssetRoute(path) {
  const match=/^\/api\/compositions\/([a-f0-9-]{36})\/preview-asset\/([a-f0-9-]{36})\/(.+)$/.exec(path);
  if(!match)return null;
  try{
    const file=projectPath(decodeURIComponent(match[3]));
    if(!/\.(?:js|mjs|css|svg|json|png|jpe?g|webp|gif|mp4|webm|mov|wav|mp3|m4a|aac|ogg|opus|flac|woff2?|ttf|otf|glb)$/i.test(file))return null;
    return [match[1],match[2],file];
  }catch{return null;}
}

export function desktopFetch(transport) {
  return async request=>{
    const source=new URL(request.url);
    const target=source.searchParams.get('route')??'';
    const write=request.method==='POST';
    if(!write&&!['GET','HEAD'].includes(request.method))return new Response(null,{status:405});
    const asset=!write&&previewAssetRoute(target);
    const origin=request.headers.get('origin');
    const isolated=origin==='null'||request.headers.get('sec-fetch-site')==='cross-site';
    if(isolated&&(!asset||origin&&origin!=='null') ||
       write && request.headers.get('x-pixeloop-intent')!=='studio')
      return Response.json({error:'无法确认当前工作台请求。'},{status:403});
    // Steering is desktop-only. Keep it off the localhost HTTP API.
    if(write&&target==='/api/production-feedback'&&transport.feedback){
      try{
        const input=await request.json();
        if(typeof input?.session!=='string')throw new Error();
        const result=await transport.feedback.submit(input);
        return Response.json(result,{status:result.accepted?200:409});
      }catch{return Response.json({error:'意见未送达，请重试。'},{status:400});}
    }
    const allowed=write ? writePath.test(target)||compositionAction.test(target)
      : asset||readPath.test(target)||imagePath.test(target)||deliveryPath.test(target);
    if(!allowed)return Response.json({error:'未知的工作台操作。'},{status:404});
    try {
      const dest=new URL(target,await transport.ready);
      if(source.searchParams.has('after')) dest.searchParams.set('after',source.searchParams.get('after'));
      if(source.searchParams.has('shot')) dest.searchParams.set('shot',source.searchParams.get('shot'));
      if(['/api/creation-settings','/api/composition-session','/api/source-inbox'].includes(target) && source.searchParams.has('session')) dest.searchParams.set('session',source.searchParams.get('session'));
      if(source.searchParams.get('tail')==='1') dest.searchParams.set('tail','1');
      if(source.searchParams.has('name')) dest.searchParams.set('name',source.searchParams.get('name'));
      if(source.searchParams.has('at')) dest.searchParams.set('at',source.searchParams.get('at'));
      if(source.searchParams.has('count')) dest.searchParams.set('count',source.searchParams.get('count'));
      if(target.endsWith('/waveform')&&source.searchParams.has('versionId'))
        dest.searchParams.set('versionId',source.searchParams.get('versionId'));
      if(target.endsWith('/filmstrip')&&source.searchParams.has('deliveryId'))
        dest.searchParams.set('deliveryId',source.searchParams.get('deliveryId'));
      if(source.searchParams.has('bins')) dest.searchParams.set('bins',source.searchParams.get('bins'));
      if(source.searchParams.has('style')) dest.searchParams.set('style',source.searchParams.get('style'));
      if(target==='/api/environment'&&source.searchParams.get('recheck')==='1')dest.searchParams.set('recheck','1');
      if(target.includes('/preview-frame/'))dest.searchParams.set('proxy','1');
      const headers=new Headers();
      for(const key of ['range','content-type','content-length']){
        const value=request.headers.get(key);
        if(value!==null) headers.set(key,value);
      }
      if(write) headers.set('x-pixeloop-token',transport.token);
      const options={method:request.method,headers,signal:request.signal};
      if(write) Object.assign(options,{body:request.body,duplex:'half'});
      const response=await fetch(dest,options);
      if(request.method==='GET'&&target==='/api/composition-session'&&response.ok&&transport.feedback){
        const result=await response.json();
        result.feedback=transport.feedback.describe(dest.searchParams.get('session'),result.project,result.activity);
        return Response.json(result,{headers:{'cache-control':'private, no-store'}});
      }
      return response;
    } catch(error) {
      return Response.json({error:error.name==='AbortError'?'请求已结束。':'工作台暂时无法连接。'},{status:503});
    }
  };
}

export function attachDesktopBridge(ctx,transport){
  ctx.inject(['connection'],child=>{
    const connection=child.get('connection');
    if(!connection?.fetch?.register) return;
    child.effect(()=>connection.fetch.register({path:desktopRoute,methods:['GET','HEAD','POST'],
      requestBody:'buffered',fetch:desktopFetch(transport)}),'pixeloop: desktop route');
  });
}
