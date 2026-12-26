import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftSlices, manifest, normalizeInput, sliceImpact, storyboard } from '../runtime/domain.mjs';
import { Renderer } from '../runtime/render.mjs';

const input=normalizeInput({title:'夜班公交的最后一站',brief:'展示末班公交夜间发车、停靠、候车和到站。',
  duration:30,fps:24,shotCount:4,palette:'cobalt',soundtrack:'none'});
const plan=storyboard(input,{intent:'让夜间乘客看懂末班车节奏',shots:[
  {title:'末班车发车',detail:'看清站台方向',intent:'建立时间起点',seconds:7,motif:'grid'},
  {title:'经过站点',detail:'屏幕提示下一站',intent:'建立路线节奏',seconds:7,motif:'signal'},
  {title:'在中央车站候车',detail:'候车区域点亮',intent:'看清候车区域',seconds:8,motif:'bars'},
  {title:'最后一站',detail:'记住末班时间',intent:'行动提示',seconds:8,motif:'orbit'},
]});
const target=plan.shots[1];
const end=target.end-1;
const baseline=manifest(input,plan);
const all=Array.from({length:input.fps*input.duration},(_,i)=>i);
function candidate(second,patch){
  return manifest(input,plan,{[target.id]:draftSlices(target).map(s=>s.second===second?{...s,...patch}:s)});
}
const local=[
  {case:'镜头末尾合法字幕',second:end,patch:{caption:'下一站中央车站'}},
  {case:'镜头末尾合法运动',second:end,patch:{offset:32}},
  {case:'镜头内部合法运动',second:end-2,patch:{emphasis:73}},
];
const fake=[
  {case:'借改字幕替换下一镜头标题',mutate:p=>{p.shots[2].title='列车临时停运';}},
  {case:'借改字幕改变下一镜头首秒位置',mutate:p=>{p.shots[2].slices[0].offset=42;}},
  {case:'借改字幕覆盖末镜头保持文案',mutate:p=>{p.shots[3].detail='省略末班时间';}},
];
const root=await mkdtemp(join(tmpdir(),'pixeloop-impact-'));
try{
  const renderer=new Renderer(root);
  const initial=(await renderer.fingerprint('holdout',baseline,all)).frames;
  const out={film:input.title,seconds:30,fps:24,baselineFrames:all.length,local:[],fake:[]};
  for(const item of local){
    const next=candidate(item.second,item.patch);
    const ranges=sliceImpact(baseline,next,target.id,item.second);
    const full=(await renderer.fingerprint('holdout',next,all)).frames;
    const actual=full.filter((f,i)=>f.pixel_sha!==initial[i].pixel_sha).map(f=>f.frame);
    const miss=actual.filter(f=>!ranges.some(([x,y])=>f>=x&&f<y));
    assert.equal(miss.length,0);
    const count=ranges.reduce((v,[a,b])=>v+b-a,0);
    out.local.push({case:item.case,ranges,full:all.length,affected:count,actualChanges:actual.length,miss:miss.length,
      savedPercent:Number((100*(1-count/all.length)).toFixed(2))});
  }
  for(const item of fake){
    const next=candidate(end,{caption:'下一站中央车站'});
    item.mutate(next);
    assert.throws(()=>sliceImpact(baseline,next,target.id,end),/保持项/);
    const legal=candidate(end,{caption:'下一站中央车站'});
    const expected=(await renderer.fingerprint('holdout',legal,all)).frames;
    const patched=(await renderer.fingerprint('holdout',next,all)).frames;
    const changed=patched.filter((f,i)=>f.pixel_sha!==expected[i].pixel_sha).length;
    assert.ok(changed>0);
    out.fake.push({case:item.case,decision:'rejected',fullPixelChangesAgainstLegalEdit:changed});
  }
  console.log(JSON.stringify(out,null,2));
}finally{await rm(root,{recursive:true,force:true});}
