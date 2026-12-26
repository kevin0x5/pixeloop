import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createHttp } from '../runtime/http.mjs';
import { desktopFetch, desktopRoute } from '../runtime/desktop-bridge.mjs';
import { handleMcpRequest, mcpToolDefinitions } from '../runtime/mcp.mjs';
import { registerCompositionTools } from '../runtime/composition-tools.mjs';
import * as sdk from '../runtime/sdk.mjs';
import { availableChromium } from '../runtime/composition-render.mjs';

const run=promisify(execFile);
const projectId=randomUUID(),versionId=randomUUID(),imageId=randomUUID();
const ref={projectId,versionId,revision:'rev1'};
const base=`/api/compositions/${projectId}`;
const creation={kind:'poster',title:'标题',brief:'副标题',brandName:'工作室',style:'linen',accent:'#123456',
  aspectRatio:'A4',duration:10,fps:30,mood:'lofi',withMusic:false,session:'studio'};
const render={...ref,audioMixMode:'sfx-only',quality:'high',scale:2,loudness:'broadcast',
  hardwareAcceleration:'if-possible',motionBlur:false,waitSeconds:0};
const scene={...ref,sceneId:'title',patch:{adjustments:{title:{x:3,y:-4,scale:1.1,color:'#123456'}}},move:-1};
const music={...ref,mood:'tech',attach:false,cues:[{at:0,kind:'chime'}]};
const kinds=['stems-zip','poster-svg','poster-outline','music-wav'];

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'pixeloop-routes-'));
  const path=join(dir,'asset');
  await writeFile(path,'sample bytes');
  const calls=[];
  const backend={
    read:async args=>{calls.push(['read',args]);return {creative:{kind:'poster'},...ref};},
    exportPreflight:async()=>({requiresFacts:false}),
    previewFrameHtml:async({proxy})=>`<script>window.proxy=${proxy}</script>`,
    previewAssetInfo:(p,v,file)=>{calls.push(['preview',p,v,file]);return {path,mime:'audio/wav'};},
    imageFile:(p,id,file)=>{calls.push(['image',p,id,file]);return {path,mime:'image/png'};},
    delivery:async(p,v,kind,opts)=>{
      calls.push(['delivery',p,v,kind,opts]);
      if(kind.startsWith('poster-'))return {content:'<svg/>',type:'image/svg+xml'};
      return {path,type:kind==='music-wav'?'audio/wav':'application/zip'};
    },
  };
  for(const name of ['createCreative','updateCreative','setStyle','editScene','render','inspect','synthesizeMusic','renderImage']){
    backend[name]=async(args,signal)=>{
      calls.push([name,args,signal]);
      return name==='renderImage'?{...ref,mediaPath:`${base}/images/${imageId}/still.png`}:ref;
    };
  }
  const server=createHttp(null,null,null,0,null,null,backend);
  t.after(async()=>{
    await new Promise(done=>{server.server.close(done);server.server.closeAllConnections();});
    await rm(dir,{recursive:true,force:true});
  });
  const url=await server.ready;
  const gateway=desktopFetch(server);
  function desktop(route,init={},query={}){
    const params=new URLSearchParams({route,...query});
    return gateway(new Request(`http://dsh.internal${desktopRoute}?${params}`,init));
  }
  function post(route,value){
    return desktop(route,{method:'POST',headers:{'content-type':'application/json','x-pixeloop-intent':'studio'},body:JSON.stringify(value)});
  }
  return {calls,backend,url,desktop,post};
}

test('creative HTTP and desktop routes bind the path project, keep false/zero, and propagate cancellation signals',async t=>{
  const {post,desktop,calls,backend}=await fixture(t);
  for(const kind of ['poster','film','music']){
    const response=await post('/api/creative-project',{...creation,kind});
    assert.equal(response.status,201);
    assert.deepEqual(await response.json(),ref);
    assert.deepEqual(calls.at(-1).slice(0,2),['createCreative',{...creation,kind}]);
    assert.ok(calls.at(-1)[2] instanceof AbortSignal);
  }
  assert.equal((await post('/api/creative-project',{kind:'unknown'})).status,400);
  assert.deepEqual(await (await desktop(`${base}/creative`)).json(),{kind:'poster'});
  assert.deepEqual(calls.at(-1),['read',{projectId}]);
  backend.read=async()=>ref;
  assert.deepEqual(await (await desktop(`${base}/creative`)).json(),{});
  for(const [route,name,args] of [
    ['creative','updateCreative',{...ref,subtitle:'新文案',aspectRatio:'16:10'}],
    ['style','setStyle',{...ref,style:'graphite'}],
    ['scene','editScene',scene],
    ['scene','editScene',{...ref,sceneId:'s1',action:'split',splitFrame:13}],
    ['scene','editScene',{...ref,sceneId:'s1',action:'duplicate'}],
    ['scene','editScene',{...ref,sceneId:'s1',action:'delete'}],
    ['render','render',render],
    ['render','render',{...render,audio:'silent'}],
    ['inspect','inspect',{...ref,scale:2,times:[0,1]}],
    ['synth-music','synthesizeMusic',music],
  ]){
    const response=await post(`${base}/${route}`,{...args,projectId:randomUUID()});
    assert.equal(response.status,route==='synth-music'?201:200);
    assert.deepEqual(await response.json(),ref);
    assert.deepEqual(calls.at(-1).slice(0,2),[name,name==='render'?{audio:'optional',...args}:args]);
    assert.ok(calls.at(-1)[2] instanceof AbortSignal);
  }
});

test('desktop and standalone deliver the same still, new aspect channels, SVG, WAV and ZIP artifacts',async t=>{
  const {url,desktop,post,calls}=await fixture(t);
  const still=await (await post(`${base}/render-image`,{...ref,aspectRatio:'A4'})).json();
  assert.equal(still.mediaPath,`${base}/images/${imageId}/still.png`);
  for(const name of ['still.png','still.jpg','still.webp','channel-A4.png','channel-16x10.webp','channel-2x1.jpg']){
    const route=`${base}/images/${imageId}/${name}`;
    assert.equal(await (await desktop(route)).text(),'sample bytes');
    assert.deepEqual(calls.at(-1),['image',projectId,imageId,name]);
  }
  for(const kind of kinds){
    const route=`${base}/delivery/${versionId}/${kind}`;
    const response=await desktop(route,{}, {at:'0'});
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-disposition'),/^attachment;/);
    const [, , , , {signal}]=calls.at(-1);
    assert.ok(signal instanceof AbortSignal && !signal.aborted);
    assert.deepEqual(calls.at(-1),['delivery',projectId,versionId,kind,{at:0,signal}]);
    assert.equal(await response.text(),kind.startsWith('poster-')?'<svg/>':'sample bytes');
    assert.equal((await fetch(url+route,{method:'HEAD'})).status,200);
  }
  assert.equal((await desktop(`${base}/delivery/${versionId}/other`)).status,404);
  assert.equal((await desktop(`${base}/images/${imageId}/index.html`)).status,404);
});

test('opaque previews can load restricted assets but not desktop state or mutations',async t=>{
  const {desktop,calls,url}=await fixture(t);
  const frame=`${base}/preview-frame/${versionId}`;
  const route=`${base}/preview-asset/${versionId}/`;
  for(const [response,proxy] of [[await desktop(frame),true],[await fetch(url+frame),false]]){
    const csp=response.headers.get('content-security-policy');
    assert.match(csp,/sandbox allow-scripts;/);
    assert.doesNotMatch(csp,/allow-same-origin/);
    assert.equal(response.headers.get('x-frame-options'),null);
    assert.equal(response.headers.get('access-control-allow-origin'),null);
    assert.equal(await response.text(),`<script>window.proxy=${proxy}</script>`);
  }
  const headers={origin:'null','sec-fetch-site':'cross-site',range:'bytes=0-5'};
  const asset=await desktop(route+'media/试听 1.wav',{headers});
  assert.equal(asset.status,206);
  assert.equal(asset.headers.get('access-control-allow-origin'),'null');
  assert.equal(asset.headers.get('cross-origin-resource-policy'),'cross-origin');
  assert.equal(await asset.text(),'sample');
  assert.deepEqual(calls.at(-1),['preview',projectId,versionId,'media/试听 1.wav']);
  assert.equal((await desktop(route+'media/test.wav',{method:'HEAD',headers:{'sec-fetch-site':'cross-site'}})).status,200);
  for(const target of [base,frame,`${base}/creative`,route+'index.html',route+'../test.wav',route+'%2e%2e/test.wav',route+'media/%2Ftest.wav']){
    assert.equal((await desktop(target,{headers})).status,403,target);
  }
  assert.equal((await desktop(route+'test.wav',{headers:{...headers,origin:'https://other.invalid'}})).status,403);
  assert.equal((await desktop(`${base}/style`,{method:'POST',headers:{...headers,'x-pixeloop-intent':'studio'}})).status,403);
  assert.equal((await desktop('/api/creative-project',{method:'POST'})).status,403);
});

test('MCP and DSH expose matching project, image, scene, synth and delivery tools; cards open the correct project',async t=>{
  const {backend,calls,desktop}=await fixture(t);
  const handlers=new Map();
  registerCompositionTools({backend,install:(name,description,schema,run)=>{
    assert.ok(!handlers.has(name),name);
    handlers.set(name,{schema,run});
  }});
  const definitions=mcpToolDefinitions();
  const mcp=new Map(definitions.map(({name,inputSchema})=>[name,inputSchema]));
  assert.equal(definitions.length,mcp.size);
  const call=async(name,args)=>{
    const reply=await handleMcpRequest({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},{backend});
    assert.ok(!reply.result?.isError,reply.result?.content[0].text);
    return JSON.parse(reply.result.content[0].text);
  };
  const execution={agent:{session:{id:'studio'}},signal:new AbortController().signal};
  for(const name of ['pixeloop_create_creative','pixeloop_render_image','pixeloop_render_carousel','pixeloop_render_pdf','pixeloop_audit_image','pixeloop_render_design_pack']){
    for(const schema of [mcp.get(name),handlers.get(name).schema]){
      const ratios=(schema.properties.aspectRatio??schema.properties.channels.items).enum;
      for(const ratio of ['A4','16:10','2:1'])assert.ok(ratios.includes(ratio));
    }
  }
  assert.ok(mcp.get('pixeloop_edit_scene').properties.patch.properties.adjustments);
  assert.deepEqual(mcp.get('pixeloop_edit_scene').properties.action.enum,['split','duplicate','delete']);
  assert.ok(mcp.get('pixeloop_edit_scene').properties.splitFrame);
  assert.ok(mcp.get('pixeloop_synth_music').properties.cues);
  assert.deepEqual(handlers.get('pixeloop_inspect_editable').schema.properties.scale.enum,[1,2]);
  assert.deepEqual(mcp.get('pixeloop_inspect').properties.scale.enum,[1,2]);
  assert.ok(!handlers.get('pixeloop_render_editable').schema.required.includes('audio'));
  for(const [name,args,method] of [
    ['pixeloop_create_creative',creation,'createCreative'],
    ['pixeloop_update_creative',{...ref,title:'更改'},'updateCreative'],
    ['pixeloop_set_style',{...ref,style:'watercolor'},'setStyle'],
    ['pixeloop_edit_scene',scene,'editScene'],
    ['pixeloop_synth_music',music,'synthesizeMusic'],
  ]){
    assert.deepEqual(await call(name,args),ref);
    assert.deepEqual(calls.at(-1).slice(0,2),[method,args]);
    const result=await handlers.get(name).run({...args,...(method==='createCreative'&&{session:'ignored'})},execution);
    assert.equal(result.card,'```pixeloop\n'+JSON.stringify({projectId})+'\n```');
    assert.deepEqual(calls.at(-1),[method,args,execution.signal]);
  }
  assert.deepEqual(await call('pixeloop_read_creative',{projectId}),{kind:'poster'});
  const still=await handlers.get('pixeloop_render_image').run({...ref,aspectRatio:'A4'},execution);
  const imageUrl=new URL(still.downloadUrl,'http://dsh.internal');
  assert.equal(imageUrl.pathname,desktopRoute);
  assert.equal(imageUrl.searchParams.get('route'),`${base}/images/${imageId}/still.png`);
  assert.equal(await (await desktop(imageUrl.searchParams.get('route'))).text(),'sample bytes');
  assert.equal((await call('pixeloop_render_image',{...ref,aspectRatio:'2:1'})).mediaPath,still.mediaPath);
  await call('pixeloop_render',render);
  assert.deepEqual(calls.at(-1)[1],{audio:'optional',...render});
  await handlers.get('pixeloop_render_editable').run(render,execution);
  assert.deepEqual(calls.at(-1)[1],{audio:'optional',...render});
  for(const kind of kinds){
    const args={projectId,versionId,kind,at:0};
    const file=await call('pixeloop_export_asset',args);
    assert.equal(file.mediaPath,`${base}/delivery/${versionId}/${kind}?at=0`);
    const result=await handlers.get('pixeloop_export_asset').run(args,execution);
    const {searchParams}=new URL(result.downloadUrl,'http://dsh.internal');
    assert.equal((await desktop(searchParams.get('route'),{},{at:searchParams.get('at')})).status,200);
  }
});

test('SDK exposes creative methods and passes physical scale to the HTML renderer',async t=>{
  for(const name of ['buildPoster','buildOutlinedPoster','directFilm','synthesizeStudioBundle'])assert.equal(typeof sdk[name],'function');
  const dataDir=await mkdtemp(join(tmpdir(),'pixeloop-sdk-routes-'));
  const studio=sdk.openStudio({dataDir});
  t.after(async()=>{await studio.close();await rm(dataDir,{recursive:true,force:true});});
  for(const method of ['createCreative','updateCreative','setStyle','editScene']){
    studio.backend[method]=(...args)=>args;
    assert.deepEqual(studio[method](ref),[ref,undefined]);
  }
  studio.backend.delivery=(...args)=>args;
  const delivery=[projectId,versionId,'music-wav',{at:0}];
  assert.deepEqual(studio.delivery(...delivery),delivery);
  studio.backend.read=async()=>({creative:{kind:'music'}});
  assert.deepEqual(await studio.readCreative({projectId}),{kind:'music'});
  await assert.rejects(sdk.renderHtmlToVideo({html:'<html></html>',output:join(dataDir,'film.mp4'),scale:3}),/缩放倍率/);
});

test('CLI passes creative flags, relative frames, inspection scale and music cues',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-cli-routes-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const probe=`
    import { NativeComposition } from './runtime/native-composition.mjs';
    NativeComposition.prototype.state=async()=>(${JSON.stringify(ref)});
    for(const method of ['createCreative','editScene','inspect','synthesizeMusic']){
      NativeComposition.prototype[method]=async args=>args;
    }
    await import('./bin/pixeloop-cli.mjs');
  `;
  const cli=async(...args)=>{
    const {stdout}=await run(process.execPath,['--input-type=module','--eval',probe,'--','pixeloop',...args,'--data',root],
      {cwd:fileURLToPath(new URL('../',import.meta.url))});
    return JSON.parse(stdout);
  };
  assert.deepEqual(await cli('creative','film','--brand','测试','--duration','15','--fps','30','--no-music'),
    {kind:'film',brandName:'测试',duration:15,fps:30,withMusic:false});
  assert.deepEqual(await cli('scene',projectId,'--scene','s1','--action','split','--split-frame','14'),
    {...ref,sceneId:'s1',action:'split',splitFrame:14});
  assert.deepEqual(await cli('inspect',projectId,'--scale','2'),{...ref,scale:2});
  assert.deepEqual(await cli('synth',projectId,'--cues',JSON.stringify(music.cues),'--mood','tech','--no-attach'),music);
});

test('Chromium runs scripts in an opaque desktop preview and reads its proxied attachment',{
  skip:process.env.PIXELOOP_TEST_NATIVE!=='1',
},async t=>{
  const {backend,desktop}=await fixture(t);
  const profile=await mkdtemp(join(tmpdir(),'pixeloop-browser-routes-'));
  const proxy=route=>`${desktopRoute}?route=${encodeURIComponent(route)}`;
  const asset=proxy(`${base}/preview-asset/${versionId}/media/试听 1.wav`);
  backend.previewFrameHtml=async()=>`<script>
    fetch(${JSON.stringify(asset)}).then(r=>r.text()).then(data=>parent.postMessage(data,'*'))
      .catch(error=>parent.postMessage(error.message,'*'));
  </script>`;
  // Report via the test page rather than --dump-dom (not available on all
  // Chromium headless builds). Only the parent can report the event origin.
  const ready=Promise.withResolvers();
  const host=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    if(url.pathname==='/complete'){
      ready.resolve(url.searchParams.get('result'));
      res.writeHead(204).end();return;
    }
    if(req.url==='/'){
      res.writeHead(200,{'content-type':'text/html;charset=utf-8'});
      // Deliberately omit the iframe attribute to exercise the response CSP alone.
      res.end(`<body><script>onmessage=e=>fetch('/complete?result='+encodeURIComponent(e.origin+':'+e.data));</script>
        <iframe src="${proxy(`${base}/preview-frame/${versionId}`)}"></iframe>`);
      return;
    }
    const route=url.searchParams.get('route');
    if(!route){res.writeHead(404).end();return;}
    const response=await desktop(route,{headers:req.headers});
    res.writeHead(response.status,Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise(done=>host.listen(0,'127.0.0.1',done));
  const browser=spawn(availableChromium(),['--headless','--disable-background-networking','--no-first-run', ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
    `--user-data-dir=${profile}`,`http://127.0.0.1:${host.address().port}/`],{stdio:'ignore'});
  const closed=once(browser,'close');
  const deadline=setTimeout(()=>ready.reject(new Error('Timed out loading the desktop preview')),60000);
  t.after(async()=>{
    clearTimeout(deadline);
    if(browser.exitCode===null&&!browser.signalCode)browser.kill();
    await closed.catch(()=>{});
    host.close();host.closeAllConnections();
    await rm(profile,{recursive:true,force:true,maxRetries:3});
  });
  assert.equal(await Promise.race([ready.promise,closed]),'null:sample bytes');
});
