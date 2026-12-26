import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { openStudio } from 'dsh-pixeloop/sdk';
import { startStandaloneStudio } from '../runtime/standalone-studio.mjs';
import { desktopFetch, desktopRoute } from '../runtime/desktop-bridge.mjs';

const run=promisify(execFile);
const native={skip:process.env.PIXELOOP_TEST_NATIVE!=='1'};
const cliFile=fileURLToPath(new URL('../bin/pixeloop-cli.mjs',import.meta.url));
const ref=({projectId,revision,versionId})=>({projectId,revision,versionId});
const asJson=value=>JSON.parse(JSON.stringify(value));
const apiFor=({projectId})=>`/api/compositions/${projectId}`;
const delivery=(project,kind)=>`${apiFor(project)}/delivery/${project.versionId}/${kind}`;
async function fixture(t){
  const dataDir=await mkdtemp(join(tmpdir(),'pixeloop-native-routes-'));
  const server=await startStandaloneStudio({dataRoot:dataDir,port:0});
  const studio=openStudio({dataDir});
  t.after(async()=>{
    try{await studio.close();await server.close();}
    finally{await rm(dataDir,{recursive:true,force:true,maxRetries:3});}
  });
  const gateway=desktopFetch({ready:Promise.resolve(server.url),token:server.token});
  async function cli(...args){
    // Let CLI render reach its own 300 s timeout and close its browser before
    // the outer test harness terminates a stalled subprocess.
    const result=await run(process.execPath,[cliFile,...args,'--data',dataDir],{timeout:330000,maxBuffer:4*1024*1024});
    return JSON.parse(result.stdout);
  }
  async function request(route,body){
    const response=await fetch(server.url+route,body===undefined?{}:{
      method:'POST',headers:{'content-type':'application/json','x-pixeloop-token':server.token},body:JSON.stringify(body),
    });
    if(!response.ok)assert.fail(`${route}: ${response.status} ${await response.text()}`);
    return response;
  }
  const api=async(...args)=>(await request(...args)).json();
  const desktop=async route=>{
    const response=await gateway(new Request(`http://dsh.internal${desktopRoute}?${new URLSearchParams({route})}`));
    if(!response.ok)assert.fail(`${route}: ${response.status} ${await response.text()}`);
    return Buffer.from(await response.arrayBuffer());
  };
  return {dataDir,cli,studio,api,desktop,request};
}

async function streams(path){
  const result=await run(process.env.PIXELOOP_FFPROBE??'ffprobe',
    ['-v','error','-show_entries','stream=codec_type,width,height,sample_rate,channels,nb_frames','-of','json',path]);
  return JSON.parse(result.stdout).streams;
}

test('native routes: CLI, SDK and HTTP can each create all three project kinds and read the same data',native,async t=>{
  const {studio,cli,api}=await fixture(t);
  for(const kind of ['poster','film','music']){
    const opts={kind,title:'Coast',duration:2,fps:12,withMusic:false};
    const created=[
      await cli('creative',kind,'--title',opts.title,'--duration','2','--fps','12',...(kind==='film'?['--no-music']:[])),
      await studio.createCreative(opts),
      await api('/api/creative-project',opts),
    ];
    for(const project of created){
      const detail=await studio.read(ref(project));
      assert.equal(detail.creative.kind,kind);
      assert.equal(detail.hasAudio,kind==='music');
      assert.equal(detail.hasStems,kind==='music');
      assert.deepEqual(await api(`${apiFor(project)}/creative`),asJson(detail.creative));
    }
    assert.deepEqual(await cli('read-creative',created[2].projectId),asJson(await studio.readCreative(created[2])));
  }
});

test('native routes: relative shot split, object patch, detached music and non-UHD guard',native,async t=>{
  const {studio,cli,api}=await fixture(t);
  const film=await studio.createCreative({kind:'film',title:'Tide',duration:3,fps:24,aspectRatio:'4:5',withMusic:false});
  const {scenes}=await studio.read(ref(film));
  const split=await api(`${apiFor(film)}/scene`,{...ref(film),sceneId:scenes[0].id,action:'split',splitFrame:30});
  const {scenes:shots}=await studio.read(ref(split));
  assert.deepEqual(shots.map(shot=>shot.frames),[30,42]);
  const patch={adjustments:{title:{y:-4}}};
  const edited=await cli('scene',film.projectId,'--scene',shots[0].id,'--patch',JSON.stringify(patch));
  assert.deepEqual((await studio.read(ref(edited))).scenes[0].adjustments,patch.adjustments);
  const detached=await studio.synthesizeMusic({...ref(edited),attach:false,cues:[]});
  const detail=await studio.read(ref(detached));
  assert.equal(detail.hasAudio,false);
  assert.equal(detail.hasStems,true);
  await assert.rejects(cli('render',film.projectId,'--4k'),/无法用 2× 输出 4K UHD/);
});

test('native routes: CLI poster edits, SVG and A4/16:10/2:1 desktop image downloads',native,async t=>{
  const {cli,studio,api,desktop}=await fixture(t);
  const poster=await cli('creative','poster','--title','山海之间','--brief','初稿','--aspect','A4','--style','linen');
  const updated=await cli('update-creative',poster.projectId,'--subtitle','春日展览');
  assert.equal((await studio.readCreative(updated)).brief,'春日展览');
  const styled=await api(`${apiFor(updated)}/style`,{...ref(updated),style:'woodblock'});
  const svg=await desktop(delivery(styled,'poster-svg'));
  assert.match(svg.toString(),/data-poster="woodblock"/);
  if(process.platform==='darwin'){
    const outline=await desktop(delivery(styled,'poster-outline'));
    assert.doesNotMatch(outline.toString(),/<text\b/);
    assert.match(outline.toString(),/<path data-role="title"/);
  }
  const single=await api(`${apiFor(styled)}/render-image`,{...ref(styled),scale:1,format:'jpeg'});
  assert.deepEqual([single.width,single.height],[1240,1754]);
  assert.deepEqual(await desktop(single.mediaPath),await readFile(single.path));
  const pack=await studio.renderDesignPack({...ref(styled),channels:['A4','16:10','2:1'],scale:1,includePdf:false});
  assert.equal(pack.assets.length,3);
  for(const file of pack.assets)assert.deepEqual(await desktop(file.mediaPath),await readFile(file.path));
});

test('native routes: SDK score, custom foley, HTTP WAV and CLI stem archive',native,async t=>{
  const {dataDir,cli,studio,api,request}=await fixture(t);
  const music=await studio.createCreative({kind:'music',title:'Evening',duration:3,mood:'lofi'});
  const scored=await api(`${apiFor(music)}/synth-music`,{...ref(music),mood:'ambient',cues:[{at:.5,kind:'chime'}]});
  assert.ok(scored.foleyPath);
  const file=await studio.delivery(scored.projectId,scored.versionId,'music-wav');
  const [audio]=await streams(file.path);
  assert.deepEqual([audio.channels,audio.sample_rate],[2,'48000']);
  assert.deepEqual(Buffer.from(await (await request(delivery(scored,'music-wav'))).arrayBuffer()),await readFile(file.path));
  const zip=join(dataDir,'export','stems.zip');
  await cli('export',scored.projectId,'--kind','stems-zip','--out',zip);
  const {stdout}=await run('unzip',['-Z1',zip]);
  const names=stdout.trim().split('\n').sort();
  assert.deepEqual(names,['arp.wav','bass.wav','drums.wav','foley.wav','melody.wav','music.mid','music.wav','pad.wav','plan.json']);
});

test('native routes: HTTP film, CLI full mix and 2× plate, SDK poster from film',native,async t=>{
  const {dataDir,cli,studio,api}=await fixture(t);
  const film=await api('/api/creative-project',{kind:'film',title:'Coast',brief:'An island at sunrise',duration:1,fps:12,withMusic:true});
  const detail=await studio.read(ref(film));
  assert.ok(detail.hasAudio&&detail.hasStems&&detail.scenes.length);
  const svg=await studio.delivery(film.projectId,film.versionId,'poster-svg');
  assert.match(svg.content,/viewBox="0 0 1080 1440"/);
  const full=join(dataDir,'full.mp4'),plate=join(dataDir,'plate.mp4');
  await cli('render',film.projectId,'--quality','draft','--audio','required','--out',full);
  assert.ok((await streams(full)).some(track=>track.codec_type==='audio'));
  await cli('render',film.projectId,'--quality','draft','--mix-mode','plate','--4k','--out',plate);
  const tracks=await streams(plate);
  assert.equal(tracks.length,1);
  assert.deepEqual([tracks[0].width,tracks[0].height,tracks[0].nb_frames],[3840,2160,'12']);
});
