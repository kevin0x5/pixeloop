import test from 'node:test';
import assert from 'node:assert/strict';
import {spokenCuts} from '../runtime/spoken-cuts.mjs';
import {directMaterials} from '../runtime/material-direction.mjs';
import {cantoneseMatch,sceneAgreement,repeatedReading} from '../runtime/dialect-match.mjs';
import {evidenceCenter} from '../runtime/material-speech.mjs';
import {spokenHints,affirmed} from '../runtime/material-vernacular.mjs';
import {keepOrder,recordingLanguage,shouldListen,speechRows,speechPCM} from '../runtime/local-speech.mjs';
import {filledGaps} from '../runtime/voice-floor.mjs';
import {timingLevels} from '../runtime/recording-evidence.mjs';

const row=(text,i,confidence=.84)=>({text,start:i*3+.1,end:i*3+2.9,confidence});
function cut(tags,lines,{brief='',clues=[],names=[],kind='local-asr'}={}){
  const media=tags.map((tags,i)=>({name:(names[i]??('IMG_0'+i))+'.jpg',path:'assets/'+i+'.jpg',
    size:[640,480],focus:[.2,.2,.6,.6],labels:tags.split(' ').map(name=>({name,confidence:.91})),
    words:[],groups:[],contrast:45,sharpness:6,exposure:100,background:[80,40,20]}));
  const rows=lines.map((r,i)=>typeof r==='string'?row(r,i):r);
  return directMaterials({title:'口播',requirements:brief,format:{duration:tags.length*3,fps:24},recordings:[]},
    {media,speech:{kind,rows,clues}}).plan.shots;
}
const order=shots=>shots.map(s=>+s.asset[7]);

test('Cantonese syllables need a classifier or a category, not a free-floating homophone',()=>{
  assert.equal(cantoneseMatch('蜜蜂','呢度有密峰'),false);
  assert.equal(cantoneseMatch('蜜蜂','一只密峰',{unit:'只'}),true);
  assert.equal(cantoneseMatch('蜜蜂','一纸密峰',{unit:'只'}),true);
  assert.equal(cantoneseMatch('蜜蜂','两张密峰',{unit:'只'}),false);
  assert.equal(cantoneseMatch('巴士','巴市',{category:true}),true);
  assert.equal(cantoneseMatch('巴士','巴市',{anchor:true}),false);
  assert.equal(cantoneseMatch('巴士','巴市',{anchor:true,brief:'粤语口播'}),true);
  assert.equal(cantoneseMatch('市','士',{category:true}),false);
  assert.equal(cantoneseMatch('蜜蜂','密缝',{category:true}),false);
  const s=cut(['bus','bee'],['后来见到一纸密峰','接着出发']);
  assert.deepEqual(order(s),[1,0]);
  assert.equal(s[0].why,'sound');
  assert.equal(s[0].matchedLabel,undefined);
  assert.doesNotMatch(JSON.stringify(s),/密峰/);
});

test('a repeated name needs distinct contexts and a real primary reading',()=>{
  const first=['看见了蜜峰','',.52],next=['蜜峰飞上来','',.46];
  assert.equal(repeatedReading('蜜蜂',[first,next]),true);
  assert.equal(repeatedReading('蜜蜂',[first,first]),false);
  assert.equal(repeatedReading('蜜蜂',[first,[...next,true]]),false);
  assert.equal(repeatedReading('蜜蜂',[['蜜峰蜜峰','',.76]]),false);
  const named={names:['相机','蜜蜂']};
  const s=cut(['unknown','unknown'],[row('看见了蜜峰，蜜峰飞上来',0,.53),'继续'],named);
  assert.deepEqual(order(s),[1,0]);
  assert.equal(s[0].why,'sound');
  assert.ok(s[0].risk.includes('unconfirmed'));
});

test('matching evidence cannot rewind a correction, override order or decide between twins',()=>{
  const tags=['cat','bus','train'];
  const clues=[row('搭巴士出发',0,.51)];
  const shots=cut(tags,[row('唔係巴士，係火車',0,.56),'一只小猫','送客'],{clues});
  assert.deepEqual(order(shots),[2,0,1]);
  const blank=[row('从这里开始',0,.52),'下一段','结束'];
  assert.deepEqual(order(cut(tags,blank,{clues})),[1,0,2]);
  assert.deepEqual(order(cut(['cat','bus','bus'],blank,{clues})),[0,1,2]);
  assert.deepEqual(order(cut(tags,blank,{clues,brief:'照返上傳順序'})),[0,1,2]);
  assert.deepEqual(order(cut(tags,[row('唔好用巴士',0,.54),'下一段','结束'],{clues})),[0,1,2]);
  assert.deepEqual(order(cut(tags,[row('巴士',0),'我講錯咗，係火車','下一段'],{clues})),[0,2,1]);
  assert.doesNotMatch(JSON.stringify(shots),/搭巴士|出发/);
});

test('a second reading can narrow one broad interval without changing the source timecodes',()=>{
  const first={text:'这边看到了城市的轮廓',start:3,end:16,confidence:.54};
  const second={text:'看到了城市的轮廓和远山',start:11,end:19,confidence:.51};
  assert.equal(evidenceCenter(first,[second]),15);
  for(const clues of [[second,second],[{...second,start:15}],[{...second,confidence:.27}],
    [{...second,text:'一座城市'}],[{...second,text:'不是看到了城市的轮廓'}]])
    assert.equal(evidenceCenter(first,clues),9.5);
  assert.equal(evidenceCenter({...first,confidence:.82},[second]),9.5);
  assert.equal(first.start,3);
  assert.equal(first.end,16);
  const hints=[];
  const output='1\t3\t.36\t.12\t远处的房屋\n4\t6\t.69\t.12\t前方的野花';
  const parts=speechRows(output,{start:12,duration:8},hints);
  assert.deepEqual(parts,[{start:16,end:18,text:'前方的野花',confidence:.69}]);
  assert.deepEqual(hints,[{start:13,end:15,text:'远处的房屋',confidence:.36}]);
  const loop=Array.from({length:3},(_,i)=>i+'\t'+(i+1)+'\t.89\t.12\t谢谢大家的观看').join('\n');
  assert.deepEqual(speechRows(loop,{duration:3}),[]);
  assert.deepEqual(speechRows(Array.from({length:5},(_,i)=>i+'\t'+(i+1)+'\t.69\t.14\t谢谢观看').join('\n'),{duration:6}),[]);
});

test('a long recognition gap keeps both sentence edges at different frame rates',()=>{
  const rows=[[0,2],[2,4.4],[21.2,23],[23,27],[27,30]].map(([start,end])=>
    ({start,end,confidence:.7,text:'讲解'}));
  const takes=[{duration:30,start:0,pauses:[21],pauseLengths:[.26]}];
  for(const fps of [12,24,30,60]){
    const base=[0,1,2,3].map(i=>({first:30*fps*i/4}));
    const beats=spokenCuts(rows,takes,base,fps,30*fps);
    assert.equal(beats.length,4);
    assert.equal(beats[1].first,4.5*fps);
    assert.equal(beats[2].first,Math.round(12.8*fps));
    assert.equal(beats[3].first,21*fps);
    assert.equal(beats.reduce((n,b)=>n+b.frames,0),30*fps);
  }
});

test('co-occurring speech and image clues support one scene without adding text',()=>{
  const tags=new Set(['aircraft']);
  assert.equal(sceneAgreement('跑道旁有许多乘客',tags,.5,false),true);
  assert.equal(sceneAgreement('起飞',tags,.5,false),false);
  assert.equal(sceneAgreement('跑道旁有许多乘客',new Set(['car']),.5,true),false);
  const s=cut(['bird','aircraft'],[row('然后呢',0,.41),'准备'],{clues:[row('候机时看跑道',0,.36)]});
  assert.equal(s[0].why,'context');
  assert.deepEqual(order(s),[1,0]);
  assert.doesNotMatch(JSON.stringify(s),/候机/);
});

test('local names preserve the original captions, including traditional script',()=>{
  const lines=['坐計程車','取出薯仔','騎腳踏車'];
  const s=cut(['unknown','unknown','unknown'],lines,{kind:'subtitles',names:['土豆','自行车','出租车']});
  assert.deepEqual(order(s),[2,0,1]);
  assert.deepEqual(s.map(r=>r.phrase),lines);
  assert.deepEqual(order(cut(['unknown','unknown'],['電單車','回程'],{kind:'subtitles',names:['雨伞','单车']})),[0,1]);
  assert.deepEqual(order(cut(['train','bridge'],['南湖橋','继续前进'],{kind:'subtitles'})),[1,0]);
  for(const s of ['毋是單車，係巴士','唔係單車係巴士','勿是單車，是巴士'])
    assert.equal(affirmed(spokenHints([row(s,0)])[0].text),'巴士');
});

test('regional cues honor mixed languages, opt-out and explicit photo sequences',()=>{
  for(const brief of ['粤语','廣州話','闽南语','客家話','四川口音','东北话','吳語','潮汕话','Hakka','Hokkien'])
    assert.equal(recordingLanguage(brief),'zh',brief);
  for(const brief of ['唔係粵語','并不是上海话','日語和閩南語','客家话和英文','不要说四川话'])
    assert.equal(recordingLanguage(brief),'auto',brief);
  for(const brief of ['甭识别语音','毋通轉寫','唔好開語音辨識','勿要转文字','咪打亂相片順序'])
    assert.equal(shouldListen(brief,3,{PIXELOOP_ASR_MODEL:'manual'}),false,brief);
  assert.equal(keepOrder('唔好按上傳順序'),false);
  const s=cut(['bus','bird','rain'],[],{kind:'pauses',brief:'先睇雀仔，跟住睇落雨，最尾睇巴士'});
  assert.deepEqual(order(s),[1,2,0]);
});

test('steady broadband interference is reduced only in the local analysis buffer',()=>{
  let seed=911;
  const stereo=Buffer.alloc(16000*4*5);
  for(let i=0;i<stereo.length/4;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const tone=i%16000>7000?5400*Math.sin(i*2*Math.PI*401/16000):0;
    const sample=Math.round(tone+(seed/0x100000000-.5)*4500);
    stereo.writeInt16LE(sample,i*4);stereo.writeInt16LE(sample,i*4+2);
  }
  const original=Buffer.from(stereo),profile={};
  const out=speechPCM(stereo,false,profile);
  assert.deepEqual(original,stereo);
  assert.equal(out.length,stereo.length/2);
  assert.equal(profile.noisy,true);
  const levels=timingLevels(out,false);
  assert.ok(levels[10]<800);
  assert.ok(levels[40]>2000);
  assert.equal(filledGaps(Array(200).fill(100)),false);
  assert.equal(filledGaps(Array(200).fill(0)),false);
});

test('a new speaker clause can negate its own action without erasing an earlier scene',()=>{
  const match=(text,tags=['train','camera'])=>cut(tags,[row(text,0,.48),'后来我们出发了']);
  const start='镜头变焦时要注意焦距';
  const line='河水在下游汇入大海';
  assert.equal(match(line+'，佢冇停低',['train','river'])[0].why,'context');
  assert.deepEqual(order(match(line+'，他没有回头',['train','river'])),[1,0]);
  assert.deepEqual(order(match(line+'，他没有回头',['river','river'])),[0,1]);
  for(const s of ['没有'+line+'，他没有回头',line+'，我没有选这张照片',line+'，我没有说要用它',
    line+'，我没有提过',line+'，不是这样的',line+'，我没有停留，别用河流','下游，佢冇讲汇入大海','下游汇入，佢冇停低'])
    assert.deepEqual(order(match(s,['train','river'])),[0,1],s);
  assert.deepEqual(order(match(start+'，我没有选这个镜头')),[0,1]);
});

test('a scene can span two continuous affirmative speech fragments but not a gap',async()=>{
  const {corroborate}=await import('../runtime/material-speech.mjs');
  const items=['river','mountain'].map(name=>({name:'IMG.jpg',labels:[{name,confidence:.9}]}));
  const match=(start,text='在这里汇入大海')=>corroborate(items.map(()=>items.map(()=>({score:0}))),
    [[{text:'这附近的上游',start:0,end:2,confidence:.7},{text,start,end:start+1,confidence:.7}],[]],
    items,undefined,'',true)[0][0].score;
  assert.ok(match(2.1)>=3);
  assert.equal(match(3),0);
  assert.equal(match(2.1,'没有汇入大海'),0);
});
