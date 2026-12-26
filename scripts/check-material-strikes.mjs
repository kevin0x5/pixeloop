import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {copyFile,mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {promisify} from 'node:util';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {Renderer,shaFile} from '../runtime/render.mjs';

const run=promisify(execFile);
const destination=resolve(process.argv[2]??'acceptance/material-strikes');
const root=await mkdtemp(join(tmpdir(),'pixeloop-strikes-'));
const renderer=new Renderer(root);
const backend=new NativeComposition({root,ffmpeg:renderer.ffmpeg,ffprobe:renderer.ffprobe,python:renderer.python});
const tools=new Map();
registerCompositionTools({root,backend,renderer,install:(id,_description,_schema,handler)=>tools.set(id,handler)});

async function decode(file,args){
  return (await run(renderer.ffmpeg,['-nostdin','-v','error','-i',file,...args,'pipe:1'],
    {encoding:'buffer',maxBuffer:12*1024*1024})).stdout;
}

// Measure the released files independently of the input score. Each legend
// stroke lights on impact; contact geometry is checked on the stationary plate
// immediately before it starts to swing.
async function mediaEvidence(file){
  const sound=await decode(file,['-vn','-ac','1','-ar','48000','-f','s16le']);
  const audioFrames=[];
  let wasLoud=false;
  for(let frame=0;frame<180;frame++){
    let power=0;
    for(let i=0;i<1600;i++){const amplitude=sound.readInt16LE((frame*1600+i)*2)/32768;power+=amplitude**2;}
    const loud=Math.sqrt(power/1600)>.018;
    if(loud&&!wasLoud)audioFrames.push(frame);
    wasLoud=loud;
  }
  const ink=await decode(file,['-an','-vf','crop=450:4:68:434,format=gray','-f','rawvideo']);
  const flashFrames=[0,1,2].map(lane=>{
    for(let f=0;f<180;f++){
      const start=f*450*4+450+lane*180+10;
      if(ink.subarray(start,start+48).filter(y=>y>150).length>30)return f;
    }
    throw Error('未从成片找到材质标记的响应。');
  });
  const row=await decode(file,['-an','-vf','crop=960:2:0:300,format=rgb24','-f','rawvideo']);
  function gap(frame,lane){
    const colors=[[181,121,72],[209,164,91],[121,183,191]];
    const pixels=row.subarray(frame*960*6,frame*960*6+960*3);
    let ball=-1,plate=-1;
    for(let x=0;x<960;x++){
      const [r,g,b]=pixels.subarray(x*3,x*3+3);
      if(r>198&&r-g>68&&g-b>45)ball=x;
      if(plate<0&&colors[lane].every((c,i)=>Math.abs(pixels[x*3+i]-c)<15&&Math.abs(pixels[(x+1)*3+i]-c)<15))plate=x;
    }
    assert.ok(ball>=0&&plate>=0,'缺少可辨识的滚珠或挡板像素');
    let backgroundPixels=0;
    for(let x=ball+1;x<plate;x++){
      const [r,g,b]=pixels.subarray(x*3,x*3+3);
      if(r<85&&g<95&&b<95)backgroundPixels++;
    }
    return backgroundPixels;
  }
  const contact=flashFrames.map((frame,i)=>({frame,priorGapPx:gap(frame-2,i),atGapPx:gap(frame,i)}));
  for(const item of contact){
    assert.ok(item.atGapPx<=1&&item.priorGapPx>=item.atGapPx+5,JSON.stringify(item));
  }
  assert.deepEqual(audioFrames,flashFrames);
  return {sha256:await shaFile(file),audioFrames,flashFrames,contact};
}

try{
  await mkdir(destination,{recursive:true});
  const recipe=await tools.get('pixeloop_motion_recipe')({id:'material-strikes'});
  const {projectId}=await backend.create({title:recipe.title,brief:recipe.use});
  const score=await tools.get('pixeloop_synthesize_stems')({projectId,duration:recipe.duration,...recipe.score});
  const film={width:960,height:540,fps:30,duration:recipe.duration,soundScore:score.scorePath,
    audio:score.tracks.map(t=>({src:t.path,role:t.role}))};
  const before=await tools.get('pixeloop_save_editable')({...score,projectId,summary:'搭建三块挡板和敲击声',files:[
    {path:'index.html',content:recipe.html},{path:'composition.json',content:JSON.stringify(film)},
  ]});
  const measured={};
  async function measure(name,version){
    const clip=await tools.get('pixeloop_render_review_clip')({...version,projectId,from:0,to:film.duration});
    await copyFile(clip.path,join(destination,name+'.mp4'));
    measured[name]=await mediaEvidence(clip.path);
  }
  await measure('before',before);
  const after=await tools.get('pixeloop_move_av_cue')({...before,projectId,cueId:'metal',frame:80});
  await measure('after',after);
  assert.deepEqual(measured.before.audioFrames,[30,76,132]);
  assert.deepEqual(measured.after.audioFrames,[30,90,132]);
  const report={fps:film.fps,duration:film.duration,windows:after.avChange.windows,...measured};
  await writeFile(join(destination,'checks.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));
}finally{
  await backend.close();
  await rm(root,{recursive:true,force:true});
}
