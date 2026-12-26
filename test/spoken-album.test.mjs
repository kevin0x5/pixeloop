import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {localTranscript,keepOrder,shouldListen,recordingLanguage,recoverRows,speechPCM} from '../runtime/local-speech.mjs';
import {microphone,analysisCopy,localLevels} from '../runtime/recording-evidence.mjs';
import {cleanRoomTone,steadyTones} from '../runtime/room-tone.mjs';
import {pcmWave} from '../runtime/spoken-delivery.mjs';
import {directMaterials} from '../runtime/material-direction.mjs';
import {spokenHints} from '../runtime/material-vernacular.mjs';

function stereo(frames,pair){
  const b=Buffer.alloc(4*frames);
  for(let i=0;i<frames;i++){
    const [l,r]=pair(i);
    b.writeInt16LE(Math.round(l),4*i);
    b.writeInt16LE(Math.round(r),4*i+2);
  }
  return b;
}
const tone=(i,hz)=>Math.sin(2*Math.PI*hz*i/16000);
const voice=i=>i%8000<4800?3000*tone(i,300):0;

test('a cleaner shared microphone wins on either side. Separate talkers stay audible',()=>{
  const bad=i=>voice(i)+1200*tone(i,420);
  for(const reverse of [false,true]){
    const input=stereo(32000,i=>reverse?[bad(i),voice(i)]:[voice(i),bad(i)]);
    const original=Buffer.from(input);
    assert.equal(microphone(input),reverse?2:0);
    const mono=speechPCM(input);
    assert.ok(mono.subarray(10000,15000).every(v=>!v));
    assert.equal(mono.length,16000*2*2);
    assert.deepEqual(input,original);
    const wave=pcmWave(mono,16000);
    assert.equal(wave.readUInt32LE(24),16000);
    assert.equal(wave.readUInt32LE(40),mono.length);
  }
  const separate=stereo(32000,i=>i<16000?[voice(i),0]:[0,voice(i)]);
  assert.equal(microphone(separate),undefined);
  const mixed=analysisCopy(separate);
  assert.ok(mixed.readInt16LE(20)>0&&mixed.readInt16LE(32020)>0);
});

test('stationary noise suppression preserves a brief tone, private copy and sample positions',()=>{
  const b=stereo(16000*7,i=>{
    const v=900*tone(i,125)+(i%8000<1400?1700*tone(i,750):0);
    return [v,v];
  });
  const mono=analysisCopy(b);
  assert.equal(steadyTones(mono).length,1);
  assert.ok(Math.abs(steadyTones(mono)[0]-125)<1);
  const before=Buffer.from(mono);
  cleanRoomTone(mono);
  assert.equal(mono.length,before.length);
  const rms=(buf,i)=>Math.sqrt(Array.from({length:700},(_,k)=>buf.readInt16LE((k+i)*2)**2)
    .reduce((x,y)=>x+y,0)/700);
  assert.ok(rms(mono,6000)<.18*rms(before,6000));
  assert.ok(rms(mono,8400)>.75*rms(before,8400));
});

test('low-volume speech after a loud introduction is not one long pause',()=>{
  const bands=Array.from({length:500},(_,i)=>i%20<6?17:i<200?4800:190);
  const levels=localLevels(bands);
  assert.ok(levels[375].gate>17&&levels[375].gate<190);
  assert.ok(levels[375].boost>1&&levels[375].boost<=8);
  assert.equal(levels[85].boost,1);
  assert.equal(localLevels(Array(300).fill(34))[150].boost,1);
});

test('a recovery pass only fills gaps, respects offsets, and cannot displace a trusted take',()=>{
  const good={start:10,end:12,text:'前半句',confidence:.91};
  const end={...good,start:19,end:21},next={...good,start:12,end:18,text:'轻声解释'};
  const first=[good,end];
  assert.deepEqual(recoverRows(first,[{...next,start:11},next,{...next,start:18,end:19,confidence:.35}]),[good,next,end]);
  assert.deepEqual(first,[good,end]);
  const long={...good,end:19};
  assert.deepEqual(recoverRows([long],[good,next]),[good,next]);
  assert.deepEqual(recoverRows([long],[{...good,confidence:.43},next]),[long]);
});

test('a sparse noisy take gets only one repair, with no loss of a stronger word or upload bytes',
    {skip:process.platform==='win32'||process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const root=await mkdtemp(join(tmpdir(),'voice-copy-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=join(root,'reader'),binary=join(root,'decode');
  await mkdir(dir,{mode:0o700});
  const input=stereo(16000*9,i=>{
    const v=voice(i)+1200*tone(i,125);
    return [v,v];
  });
  const file=join(root,'original.wav'),original=pcmWave(input,16000,2);
  await writeFile(file,original);
  await writeFile(binary,'#!/bin/sh\n[ "$3" = zh ] || exit 2\n'+
    'echo x >> "$1"\ncase "$2" in *-filtered.pcm) printf "0\\t3\\t0.65\\t0.01\\t杂音\\n4\\t7\\t0.80\\t0.01\\t第二句\\n";;\n'+
    '*) printf "0\\t3\\t0.91\\t0.01\\t第一句\\n";; esac\n',{mode:0o700});
  const model=join(root,'calls');
  const take={name:'original.wav',path:'original.wav',duration:9,start:12,placed:true};
  const rows=await localTranscript({model,binary},root,[take],{ffmpeg:'ffmpeg'},dir,[],undefined,'用粤语录音配图');
  assert.deepEqual(rows.map(r=>[r.text,r.start]),[['第一句',12],['第二句',16]]);
  assert.equal((await readFile(model,'utf8')).trim(),'x\nx');
  assert.deepEqual(await readFile(file),original);
});

test('an explicit Chinese recording hint respects mixed languages, recording privacy and upload order',()=>{
  for(const hint of ['粵語口播','广东话','四川话录音','河南话','普通话','Cantonese voice'])
    assert.equal(recordingLanguage(hint),'zh');
  for(const hint of ['我的口播','双语口播','粤语和英文','不是普通话','日语讲解','a recording'])
    assert.equal(recordingLanguage(hint),'auto');
  for(const brief of ['唔使轉寫','唔好識別語音','不要语音识别','关闭本地转写','照原有的设置，按上傳順序','唔好打亂照片順序'])
    assert.equal(shouldListen(brief,4,{PIXELOOP_ASR_MODEL:'/local'}),false,brief);
  assert.equal(keepOrder('不要按上传顺序，按内容配图'),false);
});

const photo=(name,i)=>({path:'assets/'+i+'.jpg',name:'IMG_10'+i+'.jpg',size:[640,480],
  focus:[.2,.2,.6,.6],labels:name.split(' ').map(name=>({name,confidence:.91})),words:[],groups:[],
  contrast:45,sharpness:6,exposure:100,background:[90,30,30]});
const spoken=(text,i)=>({text,start:3*i+.1,end:3*i+2.9,confidence:.81});
function album(tags,lines,options={}){
  const {brief='',media=tags.map(photo),takes=[],keys,chapters,kind='local-asr',seconds=3*tags.length}=options;
  return directMaterials({requirements:brief,title:'讲解',format:{duration:seconds,fps:24},recordings:takes},
    {media,speech:{kind,keys,chapters,rows:lines.map((r,i)=>typeof r==='string'?spoken(r,i):r)}});
}
const order=out=>out.plan.shots.map(s=>+s.asset[7]);

test('spoken local names select common food and transport photos without changing user captions',()=>{
  const tags=['bicycle','motorcycle','potato','corn','taxi','bird'];
  const lines=['先切洋芋','呢部電單車','再睇的士','呢隻雀仔','跟住睇粟米','返去騎單車'];
  const result=album(tags,lines);
  assert.deepEqual(order(result),[2,1,4,5,3,0]);
  assert.doesNotMatch(JSON.stringify(result),/洋芋|單車|的士|雀仔|粟米/);
  const sub=album(tags,lines,{kind:'subtitles'});
  assert.deepEqual(order(sub),order(result));
  assert.deepEqual(sub.plan.shots.map(s=>s.phrase),lines);
});

test('repairs stay local to the current clause and never use the rejected alternative',()=>{
  const tags=['cat','dog','bus'];
  const lines=['唔係貓，係狗','的士，我講錯咗，睇巴士','冇狗'];
  assert.deepEqual(order(album(tags,lines)),[1,2,0]);
  const rows=['狗','我講錯咗，係隻貓'].map(spoken);
  assert.deepEqual(spokenHints(rows).map(r=>r.text),['','係只貓']);
  assert.equal(rows[0].text,'狗');
  for(const phrase of ['唔好用貓','甭用小猫','冇貓','並非小猫','不是小猫','熊貓','猫头鹰']){
    assert.deepEqual(order(album(['bus','cat'],[phrase,'下一张'])),[0,1],phrase);
  }
  assert.equal(album(['bicycle','dog'],['電單車','下一张']).plan.shots[0].why,'order');
});

test('a near word in a weak clause needs separate category evidence in the same photo',()=>{
  const keys=new Map([['蝴蝶',['蝴蝶','hu die']],['这里的昆虫叫扶蝶',['这里的昆虫叫扶蝶','zhe li de kun chong jiao fu die']],
    ['这里叫扶蝶',['这里叫扶蝶','zhe li jiao fu die']]]);
  const row={...spoken('这里的昆虫叫扶蝶',0),confidence:.45};
  const input=(label,r)=>album(['chair',label],[r,'再看这里'],{keys});
  const result=input('insect butterfly',row);
  assert.deepEqual(order(result),[1,0]);
  assert.equal(result.plan.shots[0].why,'sound');
  assert.ok(result.plan.shots[0].risk.includes('unconfirmed'));
  assert.equal(input('butterfly',row).plan.shots[0].why,'order');
  assert.equal(input('insect butterfly',{...row,text:'这里叫扶蝶'}).plan.shots[0].why,'order');
  assert.equal(input('insect butterfly',{...row,confidence:.41}).plan.shots[0].why,'order');
  const same=album(['insect butterfly','insect butterfly'],[row,'再看这里'],{keys});
  assert.equal(same.plan.shots[0].why,'order');
});

test('a tentative reading retains a character and needs an independent visual anchor',()=>{
  const keys=new Map([['椰树',['椰树','ye shu']],['耶树',['耶树','ye shu']],['也数',['也数','ye shu']]]);
  const media=['cat','dog','object'].map(photo);
  media[2].name='椰树.jpg';
  const result=album(media,[{...spoken('耶树',0),confidence:.53},'小猫','这里'],{media,keys});
  assert.deepEqual(order(result),[2,0,1]);
  assert.equal(result.plan.shots[0].why,'sound');
  assert.equal(result.plan.shots[0].matchedLabel,undefined);
  for(const lines of [['也数','小猫','这里'],['耶树','这里','最后']])
    assert.equal(album(media,lines,{media,keys}).plan.shots[0].why,'order');
});

test('a missed passage and several recognition fragments do not shift the next topic',()=>{
  const takes=[{placed:true,start:0,duration:26,pauses:[4.1,13.1,20.1],pauseLengths:[.7,.6,.7]}];
  const rows=[[0,1.5,'先看'],[1.5,4,'下一张'],[5,7.6,'巴士'],[7.6,12,'继续讲'],[20.3,25.8,'猫咪']]
    .map(([start,end,text])=>({text,start,end,confidence:.78}));
  const result=album(['cat','dog','bus','bird'],rows,{takes,seconds:26});
  assert.deepEqual(order(result),[1,2,3,0]);
  assert.equal(result.plan.shots[2].why,'order');
  assert.equal(result.plan.shots[1].why,'subject');
  assert.equal(result.scenes.reduce((n,s)=>n+s.frames,0),26*24);
  assert.ok(result.plan.shots[1].first<5*24);
});

test('a complete brief overrides partial recognition and never appears as a caption',()=>{
  const tags=['bird','potato','bus'];
  const brief='先睇巴士，跟住睇雀仔，最後睇薯仔';
  const result=album(tags,['薯仔','这里','巴士'],{brief});
  assert.equal(result.plan.orderSource,'brief');
  assert.deepEqual(order(result),[2,0,1]);
  assert.doesNotMatch(JSON.stringify(result),/薯仔|雀仔|巴士/);
  assert.deepEqual(order(album(tags,['薯仔','这里','巴士'],{brief:'按上传顺序。'+brief})),[0,1,2]);
});

test('named takes fill missing evidence without forcing stale titles over spoken words',()=>{
  const takes=['巴士','小狗','小猫'].map((t,i)=>({name:t+'.wav',placed:true,duration:[2,4,3][i],start:[0,2,6][i]}));
  const tags=['cat','bus','dog'];
  const result=album(tags,['听不清'],{takes});
  assert.equal(result.plan.orderSource,'takes');
  assert.deepEqual(order(result),[1,2,0]);
  assert.deepEqual(result.plan.shots.map(s=>s.first),[0,48,144]);
  const corrected=album(tags,['小猫','小狗','巴士'],{takes});
  assert.equal(corrected.plan.orderSource,undefined);
  assert.deepEqual(order(corrected),[0,2,1]);
});
