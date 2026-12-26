import test from 'node:test';
import assert from 'node:assert/strict';
import {directMaterials} from '../runtime/material-direction.mjs';
import {voiceOrder,subjectAliases} from '../runtime/material-speech.mjs';
import {shouldListen} from '../runtime/local-speech.mjs';

const photo=(i,tag,fields={})=>({
  path:'assets/'+i+'.jpg',name:'IMG_10'+i+'.jpg',size:[640,480],background:[18,24,39],
  focus:[.2,.3,.6,.4],words:[],groups:[],sharpness:5,contrast:46,exposure:100,
  labels:tag?[{name:tag,confidence:.85}]:[],...fields,
});
const option=(name,full=.22,inner=.25,rank=3)=>({name,full,inner,rank,peak:.55});
const cut=(media,speech,requirements='',recordings=[])=>directMaterials({
  title:'相册',requirements,recordings,format:{duration:media.length*3,fps:24}
},{media,speech});
const words=(texts,kind='subtitles',keys)=>({kind,keys,rows:texts.map((text,i)=>({
  text,start:i*3+.1,end:i*3+2.9,confidence:.82,
}))});
const order=result=>result.scenes.map(s=>s.asset);
const paths=items=>items.map(a=>a.path);
const pauses={kind:'pauses'},chair=photo(1,'chair'),kitten=photo(2,'cat'),pebbles=photo(3,'rocks');
const bee=photo(4,null,{candidates:[option('bee')]});
const album=[chair,kitten,pebbles],want=paths([kitten,pebbles,chair]);

test('an independently supported subject fills an unused slot without changing cue text or focus',()=>{
  for(const kind of ['subtitles','local-asr']){
    const phrases=['先看蜜蜂','只有一片空白','再看看椅子'];
    const result=cut([chair,kitten,bee],words(phrases,kind));
    assert.deepEqual(order(result),paths([bee,kitten,chair]));
    const shot=result.plan.shots[0];
    assert.equal(shot.why,'context');
    assert.deepEqual(shot.risk,['unconfirmed']);
    assert.ok(!shot.matchedLabel&&!shot.regions);
    assert.deepEqual(result.scenes.flatMap(s=>s.cues?.map(c=>c.text)??[]),kind==='local-asr'?[]:phrases);
    assert.doesNotMatch(JSON.stringify(result),/candidates|inner|peak|full|bee/);
  }
  assert.deepEqual(subjectAliases(bee),[]);
});

test('missing corroboration, weak speech, competing images and competing claims do not reorder',()=>{
  const hints=words(['蜜蜂','接下来']);
  for(const candidate of [option('bee',.28,.02),option('bee',.32,.07,10),option('bee',.08,.09),option('bee',.04,.8)]){
    const image=photo(6,null,{candidates:[candidate]});
    assert.deepEqual(order(cut([kitten,image],hints)),paths([kitten,image]));
  }
  const two=photo(5,null,{candidates:[option('bee',.24,.27)]});
  assert.deepEqual(order(cut([bee,two],hints)),paths([bee,two]));
  for(const text of ['没有蜜蜂','并非蜜蜂','不要蜜蜂','蜜蜂']){
    const speech=words([text,text==='蜜蜂'?text:'下一个']);
    assert.deepEqual(order(cut([chair,bee],speech)),paths([chair,bee]));
  }
  const weak=words(['蜜蜂','下一张'],'local-asr');
  weak.rows[0].confidence=.53;
  assert.deepEqual(order(cut([chair,bee],weak)),paths([chair,bee]));
  const solid=photo(7,'bee');
  assert.deepEqual(order(cut([bee,solid],hints)),paths([solid,bee]));
  const text=photo(8,null,{words:[{text:'生物课',confidence:.9,box:[.1,.1,.3,.2]}],candidates:[option('bee')]});
  assert.deepEqual(order(cut([kitten,text],words(['蜜蜂','生物课']))),paths([kitten,text]));
  assert.deepEqual(voiceOrder([[{score:3,why:'context'},{score:0}],[{score:4,why:'subject'},{score:0}]]),
    [{index:1,matched:false},{index:0,matched:true}]);
});

test('a late photo moving to the start preserves the order of all unmatched originals',()=>{
  for(const source of ['subtitles','local-asr']){
    const result=cut(album,words(['这些石头','接下来','最后看这里'],source));
    assert.deepEqual(order(result),paths([pebbles,chair,kitten]));
    assert.ok(result.plan.shots.slice(1).every(s=>s.risk.includes('unconfirmed')));
  }
});

test('inflections, single-character collisions and regular textures',()=>{
  for(const terms of [['小猫','几块碎石','一把椅子'],['cats','rock','chairs']])
    assert.deepEqual(order(cut(album,words(terms))),want);
  for(const term of ['熊猫','猫头鹰','catalogs'])
    assert.deepEqual(order(cut([chair,kitten],words([term,'下一个']))),paths([chair,kitten]));
  const grid=photo(9,null,{regularSurface:true});
  const result=cut([kitten,grid],words(['规则的条纹','最后一张']));
  assert.equal(result.plan.shots[0].why,'context');
  assert.deepEqual(order(result),paths([grid,kitten]));
  assert.deepEqual(order(cut([kitten,grid],words(['没有条纹','最后一张']))),paths([kitten,grid]));
});

test('approximate pronunciations need two anchors, high confidence and a matching character or classifier',()=>{
  const bike=photo(8,'bicycle',{labels:[{name:'bicycle',confidence:.61}]});
  const list=[chair,pebbles,bike,kitten];
  const keys=new Map([['单车',['单车','dan che']],['这辆单侧',['这辆单侧','zhe liang dan ce']],
    ['这辆担侧',['这辆担侧','zhe liang dan ce']],['担侧',['担侧','dan ce']]]);
  for(const term of ['这辆单侧','这辆担侧']){
    const rows=words([term,'石头','椅子','最后一张'],'local-asr',keys);
    const result=cut(list,rows);
    assert.deepEqual(order(result),paths([bike,pebbles,chair,kitten]));
    assert.equal(result.plan.shots[0].why,'sound');
    assert.ok(result.plan.shots[0].risk.includes('unconfirmed'));
    assert.doesNotMatch(JSON.stringify(result),/侧|dan ce/);
    rows.rows[0].confidence=.59;
    assert.equal(cut(list,rows).plan.shots[0].why,'order');
  }
  for(const texts of [['担侧','石头','椅子','最后一张'],['这辆单侧','石头','这里','最后一张']])
    assert.equal(cut(list,words(texts,'local-asr',keys)).plan.shots[0].why,'order');
});

test('one corrupted syllable needs independent anchors, a real count phrase and a unique photo',()=>{
  const bicycle=photo(9,'bicycle');
  const list=[chair,pebbles,bicycle,kitten,photo(10,'dog')];
  const keys=new Map([['自行车',['自行车','zi xing che']],['辆',['辆','liang']],
    ['小路上有一亮自升车',['小路上有一亮自升车','xiao lu shang you yi liang zi sheng che']],
    ['小路上有一台自升车',['小路上有一台自升车','xiao lu shang you yi tai zi sheng che']],
    ['小路上有一亮自升桌',['小路上有一亮自升桌','xiao lu shang you yi liang zi sheng zhuo']]]);
  const spoken=(s,anchor='小猫')=>words([s,'椅子',anchor,'石头','最后一张'],'local-asr',keys);
  const text='小路上有一亮自升车';
  const speech=spoken(text);
  speech.rows[0].confidence=.64;
  const first=cut(list,speech).plan.shots[0];
  assert.equal(first.asset,bicycle.path);
  assert.equal(first.why,'sound');
  assert.ok(first.risk.includes('unconfirmed'));
  for(const wrong of [spoken('小路上有一台自升车'),spoken('小路上有一亮自升桌'),spoken(text,'还有一张')])
    assert.equal(cut(list,wrong).plan.shots[0].why,'order');
  assert.equal(cut([...list.slice(0,4),photo(11,'bicycle')],speech).plan.shots[0].why,'order');
  speech.rows[0].confidence=.51;
  assert.equal(cut(list,speech).plan.shots[0].why,'order');
});

test('brief ordering uses actual pauses, produces no timed words and respects locked orders',()=>{
  const take={placed:true,start:0,duration:9,pauses:[2.6,6.3],pauseLengths:[.7,.7]};
  const base=cut(album,pauses,'',[take]);
  assert.deepEqual(order(base),paths(album));
  for(const brief of ['关闭本地转写，先看小猫，再看石头，最后看椅子。','顺序是乱的，先看小猫，再看石头，最后看椅子。','依次展示小猫、石头、椅子',
    '小猫 → 碎石 → 椅子','First cats, then rocks, finally chairs','in this order: cats, rocks, chairs']){
    const result=cut(album,pauses,brief,[take]);
    assert.deepEqual(order(result),want,brief);
    assert.equal(result.plan.orderSource,'brief');
    assert.deepEqual(result.plan.shots.map(s=>s.first),base.plan.shots.map(s=>s.first));
    assert.ok(result.plan.shots.every(s=>!s.phrase&&!s.timed&&!s.matchedLabel));
    assert.ok(result.scenes.every(s=>!s.cues&&!s.material.effect));
  }
  for(const brief of ['先看猫，再看椅子','不要依次展示小猫、石头、椅子','按上传顺序。小猫 → 石头 → 椅子',
    '保留原始顺序。先看猫再看石头最后看椅子','先看小猫，再看湖泊，最后看太阳','图片顺序是乱的，按讲的内容来排。'])
    assert.deepEqual(order(cut(album,pauses,brief,[take])),paths(album),brief);
  for(const brief of ['关闭本地转写','禁用 ASR','turn off transcription','跳过语音识别','disable local ASR',"don't transcribe"])
    assert.equal(shouldListen(brief,3,{PIXELOOP_ASR_MODEL:'/fake'}),false);
});

test('a named take or continuous chapter can guide an edit without leaking audio metadata',()=>{
  const labels=['小猫','碎石','椅子'];
  const takes=labels.map((name,i)=>({name:name+'.wav',placed:true,duration:[2,4,3][i],start:[0,2,6][i]}));
  const result=cut(album,pauses,'不用转写',takes);
  assert.equal(result.plan.orderSource,'takes');
  assert.deepEqual(order(result),want);
  const voice=[{placed:true,duration:9,start:0}];
  const chapters=takes.map(({start,duration,name})=>({start_time:String(start),end_time:String(start+duration),tags:{title:name}}));
  const guided=cut(album,{...pauses,chapters},'',voice);
  assert.equal(guided.plan.orderSource,'chapters');
  assert.deepEqual(order(guided),want);
  for(const c of [result,guided]){
    assert.deepEqual(c.plan.shots.map(s=>s.frames),[48,96,72]);
    assert.ok(c.plan.shots.every(s=>s.risk.includes('unconfirmed')));
    assert.doesNotMatch(JSON.stringify(c),/\.wav|小猫|碎石|椅子/);
  }
  for(const bad of [{start_time:'4'},{tags:{title:'小猫.wav'}},{end_time:'oops'},{tags:{title:'x\nbad'}}]){
    const broken=chapters.map((c,i)=>i===1?{...c,...bad}:c);
    assert.deepEqual(order(cut(album,{...pauses,chapters:broken},'',voice)),paths(album));
  }
  assert.deepEqual(order(cut(album,{...pauses,chapters},'按原顺序',voice)),paths(album));
  assert.deepEqual(order(cut(album,words(['椅子','小猫','石头']),'小猫 → 碎石 → 椅子',voice)),paths(album));
});

test('shuffled registered parts can build to the composite, never guess a reverse or a mismatched reveal',()=>{
  const frame=(i,parts)=>{
    const bg=[18,24,39],rgb=[88,193,137];
    const data=Buffer.alloc(4800,Buffer.from(bg));
    for(let x=5;x<32;x++)data.set([180,180,180],(4*40+x)*3);
    for(const [x,y,w,h] of parts)for(let u=x;u<x+w;u++)for(let v=y;v<y+h;v++)
      data.set(rgb,(v*40+u)*3);
    return photo(i,null,{grid:data.toString('hex'),groups:parts.length?[{rgb,boxes:[]}]:[]});
  };
  const a=[5,9,5,12],b=[18,9,13,12];
  const series=[frame(1,[]),frame(2,[a]),frame(3,[b]),frame(4,[a,b])];
  const shuffled=[series[3],series[1],series[0],series[2]],brief='图片顺序是乱的，按讲的内容来排。';
  const result=cut(shuffled,pauses,brief);
  assert.deepEqual(order(result),paths(series));
  assert.equal(result.plan.orderSource,'assembly');
  assert.ok(result.plan.shots.every(s=>s.why==='progression'&&s.risk.includes('unconfirmed')));
  assert.doesNotMatch(JSON.stringify(result),/grid|candidates/);
  for(const request of ['按上传顺序','倒序，图片顺序是乱的','乱序，先看结果','做个视频'])
    assert.deepEqual(order(cut(shuffled,pauses,request)),paths(shuffled));
  for(const other of [frame(8,[a,[15,14,13,12]]),{...series[3],words:[{text:'标题'}]},
    {...series[3],background:[120,134,11]},{...series[3],faces:[[.2,.2,.4,.4]]}]){
    const mixed=[other,...shuffled.slice(1)];
    assert.deepEqual(order(cut(mixed,pauses,brief)),paths(mixed));
  }
});
