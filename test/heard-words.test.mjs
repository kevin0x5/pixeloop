import test from 'node:test';
import assert from 'node:assert/strict';
import {speechRows} from '../runtime/local-speech.mjs';
import {otherLetters,heardSubjects} from '../runtime/heard-words.mjs';
import {sceneAgreement} from '../runtime/dialect-match.mjs';
import {classified} from '../runtime/material-subjects.mjs';
import {resolveReadings} from '../runtime/material-speech.mjs';
import {directMaterials} from '../runtime/material-direction.mjs';

const photo=(name,i,confidence=.96)=>({
  path:'assets/'+i+'.jpg',name:'IMG_00'+i+'.jpg',size:[640,480],focus:[.2,.2,.6,.6],
  labels:[{name,confidence}],words:[],groups:[],contrast:45,sharpness:6,exposure:100,background:[80,40,20]
});
const items=[photo('bus',0),photo('elephant',1)];
const alt=(from=0,c='大',gap=20)=>[from,3,gap,Buffer.from(c).toString('hex')].join(',');
function read(text,options,confidence=.54){
  return speechRows(['0','3',confidence,.1,text,options].join('\t'),{duration:3})[0];
}
const first=read('但将和朋友正在过河',alt());
const match=(row,photos=items,others=[])=>heardSubjects([[row]],photos,null,'',false,[others])[0].findIndex(Boolean);

test('a near-tie and a matching syllable can jointly resolve a photographed subject',()=>{
  assert.equal(match(first),1);
  assert.equal(match(read('但将和朋友正在过河')), -1);
  assert.equal(match(read('但将和朋友正在过河',alt(0,'大',75))),-1);
  assert.equal(match(read('但将和朋友正在过河',alt(3))),-1);
  assert.equal(match(read('但是和朋友正在过河',alt())),-1);
  assert.equal(match(read('但将和朋友正在过河',alt(),.88)),-1);
  assert.equal(match(read('不是但将和朋友在过河',alt(6))),-1);
  assert.equal(match(first,[items[0],photo('elephant',1,.38)]),-1);
  assert.equal(match(first,[...items,photo('elephant',2)]),-1);
  assert.equal(match(read('太象正在路上走',alt())),1);
  const page={...photo('unlabeled',1),words:[{text:'大学城',confidence:.95}]};
  assert.equal(match(read('太学城就在前面',alt()),[items[0],page]),1);
  assert.equal(match(read('太学城就在前面',alt())), -1);
});

test('only a second overlapping reading with the same context can strengthen a distant candidate',()=>{
  const row=read('转过前面的心能可以见到',alt(18,'林',108));
  const other=read('走过前面的心能可以看到');
  const forest=[items[0],photo('forest',1)];
  assert.equal(match(row,forest),-1);
  assert.equal(match(row,forest,[other]),1);
  assert.equal(match(row,forest,[{...other,start:2.9,end:6}]),-1);
  assert.equal(match(row,forest,[read('大家看这心能还有什么')]),-1);
  assert.equal(match(row,forest,[read('不要前面的心能可以看到')]),-1);
  assert.equal(match(row,forest,[{...row}]),-1);
});

test('decoder alternatives stay private, validate UTF-8 offsets and accept a split token',()=>{
  const split=read(' 候车的同学来了','3,1,12,9a');
  assert.deepEqual(otherLetters(split),['倚']);
  for(const field of ['1,3,12,fe','0,1,23,ff','3,1,10,2f','1,3,8,123xyz','0,0,1,','x'.repeat(2000)])
    assert.deepEqual(otherLetters(read('但将和朋友正在过河',field)),[]);
  assert.deepEqual(otherLetters(first),['大']);
  assert.deepEqual(JSON.parse(JSON.stringify(first)),{start:0,end:3,text:'但将和朋友正在过河',confidence:.54});
  assert.deepEqual(otherLetters({...first}),[]);
});

test('a weak animal tag alone cannot turn a butterfly into a different animal',()=>{
  const wing={labels:['animal','butterfly'].map(name=>({name,confidence:.64}))};
  assert.equal(classified(wing,'有些动物例如大象'),0);
  assert.equal(classified(wing,'例如蝴蝶'),1);
  assert.equal(sceneAgreement('在空中飞行的动物',new Set(['butterfly']),.69,false),true);
  assert.equal(sceneAgreement('今天的飞行计划',new Set(['butterfly']),.69,false),false);
});

test('competing rows, a strong match or an explicit order take priority',()=>{
  const empty=()=>items.map(()=>({score:0}));
  const confirmed={score:5,why:'screen'};
  const evidence=[empty(),empty(),[confirmed,{score:0}]];
  assert.deepEqual(resolveReadings(evidence,[[first],[first],[]],items,null,''),evidence);
  const blocked=[empty(),empty(),[{score:0},confirmed]];
  assert.deepEqual(resolveReadings(blocked,[[first],[],[]],items,null,''),blocked);
  const known=[[confirmed,{score:0}],empty()];
  assert.deepEqual(resolveReadings(known,[[first],[]],items,null,''),known);
  const rows=[first,{start:3,end:6,text:'然后去下一个地方',confidence:.75}];
  const plan=(requirements,kind='local-asr')=>directMaterials({
    title:'口播',requirements,format:{duration:6,fps:24},recordings:[]
  },{media:items,speech:{kind,rows}}).plan;
  assert.equal(plan('').shots[0].asset,items[1].path);
  assert.equal(plan('按上传顺序').shots[0].asset,items[0].path);
  assert.equal(plan('','subtitles').shots[0].asset,items[0].path);
  assert.equal(first.text,'但将和朋友正在过河');
});
