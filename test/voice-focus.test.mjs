import test from 'node:test';
import assert from 'node:assert/strict';
import {focusVoice} from '../runtime/voice-focus.mjs';
import {analysisCopy} from '../runtime/recording-evidence.mjs';
import {focusNarration,speechPCM,withoutLoops,recoverRows} from '../runtime/local-speech.mjs';

// Two independent modulated sources with a known sample delay. No
// downloaded speech, model or device-specific audio API is required.
function scene(kind='mix',swap=false){
  const n=16000*6+113,stereo=Buffer.alloc(n*4);
  let seed=320,x=0,y=0;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32-.5)*4200;
  const main=new Float64Array(n),side=new Float64Array(n);
  for(let i=0;i<n;i++){
    x=.67*x+random();y=.6*y+random();
    const band=Math.floor(i/1632)%4;
    const turn=kind==='turns';
    main[i]=x*(turn?Number(band%2===0):[1,.07,.85,.7][band]);
    side[i]=y*(turn?Number(band%2===1):[.05,1,.65,.8][band]);
    let a=main[i]+side[i],b=main[i]*.96+(side[i-8]??0)*.72;
    if(kind==='mono')b=a;
    if(kind==='single'){a=side[i];b=(side[i-8]??0)*.7;}
    if(kind==='unrelated'){a=x;b=y;}
    stereo.writeInt16LE(Math.round(swap?b:a),i*4);
    stereo.writeInt16LE(Math.round(swap?a:b),i*4+2);
  }
  return {stereo,main};
}
function similarity(source,buf){
  let x=0,y=0,z=0;
  for(const [i,a] of source.entries()){
    const b=buf.readInt16LE(2*i);
    x+=a*a;y+=b*b;z+=a*b;
  }
  return z/Math.sqrt(x*y);
}

test('stable overlapping voices improve in either channel order without editing the recorded track',()=>{
  for(const swap of [false,true]){
    const {stereo,main}=scene('mix',swap),original=Buffer.from(stereo);
    const result=focusVoice(stereo);
    assert.equal(result.length,2*main.length);
    assert.ok(similarity(main,result)>similarity(main,analysisCopy(stereo))+.1);
    const profile={};
    assert.equal(speechPCM(stereo,false,profile,true).length,result.length);
    assert.equal(profile.focused,true);
    assert.deepEqual(stereo,original);
  }
});

test('abstain on solo delayed speech, alternating speakers, unrelated channels, silence and mono',()=>{
  for(const kind of ['mono','single','turns','unrelated']){
    const {stereo}=scene(kind);
    assert.equal(!!focusVoice(stereo),false,kind);
  }
  assert.equal(focusVoice(Buffer.alloc(320000)),undefined);
  assert.equal(focusVoice(scene().stereo.subarray(0,64000)),undefined);
  for(const brief of ['双人访谈','兩人對話','保留所有人的声音','两个人一起讲','both speakers','an interview','no separation'])
    assert.equal(focusNarration(brief),false,brief);
  assert.ok(focusNarration('按我的粤语口播配图，有路人说话'));
});

test('cross-line loops fall out without deleting a short intentional echo',()=>{
  const line=(s,i)=>({start:i,end:i+1,text:s});
  const rows=['序言','接下来看看，接下来看看，接下来看看','接下来看看，接下来看看','这样就完成了'].map(line);
  assert.deepEqual(withoutLoops(rows),[rows[0],rows[3]]);
  assert.deepEqual(withoutLoops(rows.slice(0,2)),rows.slice(0,2));
  assert.equal(withoutLoops(['继续往前','继续往前'].map(line)).length,2);
});

test('a long sparse timestamp yields to multiple independent timed matches',()=>{
  const wide={start:0,end:20,text:'自动相机观察天空，群星闪烁非常漂亮',confidence:.52};
  const split=['雨停后我们继续向前走','自动相机观察天空','群星闪烁非常漂亮']
    .map((text,i)=>({start:8+i*4,end:12+i*4,text,confidence:.74}));
  assert.deepEqual(recoverRows([wide],split),split);
  assert.deepEqual(recoverRows([wide],[...split.slice(0,2),{...split[2],text:'去了另一个地方'}]),[wide]);
  const filler={...split[0],start:4,end:8};
  assert.deepEqual(recoverRows([wide],[filler,...split]),[wide]);
  const sure={...wide,confidence:.86};
  assert.deepEqual(recoverRows([sure],split),[sure]);
});
