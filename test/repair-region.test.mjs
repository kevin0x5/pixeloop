import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NativeComposition} from '../runtime/native-composition.mjs';
import {registerCompositionTools} from '../runtime/composition-tools.mjs';
import {repairScope, compareRepair} from '../runtime/composition-repair.mjs';

const film={duration:1,fps:12,width:320,height:180};
const left={x:.1,y:.25,width:.3,height:.5};
const right={...left,x:.6};
const target={at:.5,channel:'picture',criterion:'左侧变暗',region:left,lockOutsideAt:true};
test('选区对应准确帧，重复目标分别核验，同帧多个选区合并保护框外画面',()=>{
  for(const region of [{...left,x:-.1},{...left,width:0},{...left,x:.9},null]){
    assert.throws(()=>repairScope(film,[{...target,region}]),/选区/);
  }
  assert.throws(()=>repairScope(film,[{...target,channel:'sound'}]),/选区/);
  const scope=repairScope(film,[target,{...target,region:right}]);
  const sample=(inside,outside='same',at=6)=>({pcm:Buffer.alloc(0),frames:scope.probes.map(frame=>({
    frame,digest:frame===at?inside.join(''):'original',...(frame===at&&{regions:{inside,outside}})}))});
  const compare=(...args)=>compareRepair(scope,sample(['a','b']),sample(...args));
  assert.deepEqual(compare(['c','b']).missing.map(t=>t.region),[right]);
  assert.equal(compare(['c','d']).missing.length,0);
  assert.equal(compare(['c','d'],'moved').outsideCount,1);
  assert.equal(compare(['c','d'],'same',7).missing.length,2);
});

test('实际交付帧拦截同帧错区假修与框外误改，局部真修仍须独立验收',{skip:process.env.PIXELOOP_TEST_NATIVE!=='1'},async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-region-'));
  const backend=new NativeComposition({root,ffmpeg:'ffmpeg',ffprobe:'ffprobe'});
  try{
    const tools=new Map();
    registerCompositionTools({backend,install:(name,_desc,_schema,fn)=>tools.set(name,fn)});
    const call=(name,args)=>tools.get('pixeloop_'+name)(args,{agent:{id:'author'},signal:new AbortController().signal});
    const files=(a,b)=>[{path:'composition.json',content:JSON.stringify(film)},
      {path:'index.html',content:'<style>body{background:#223}em{position:absolute;top:60px;width:50px;height:60px;background:#ecc}em:first-child{left:50px}em+em{left:200px}</style><em></em><em></em><script>window.pixeloopFrame=t=>{document.querySelectorAll("em").forEach((el,i)=>el.style.background=["'+a+'","'+b+'"][i])}</script>'}];
    for(const [a,b,miss,spill] of [['#ecc','#354',1,1],['#234','#354',0,1],['#234','#ecc',0,0]]){
      const initial=await backend.create({title:'双色块',brief:'只修改左边的色块'});
      const baseline=await call('save_editable',{...initial,files:files('#ecc','#ecc'),summary:'原稿'});
      const plan=await call('plan_repair',{...baseline,findings:[target]});
      assert.deepEqual(plan.windows[0].region,left);
      const candidate=await call('save_editable',{...baseline,files:files(a,b),summary:'调整颜色'});
      const {last}=await call('test_repair',candidate);
      t.diagnostic(JSON.stringify({state:last.state,frame:last.regionChecks,miss:last.missing.length,spill:last.outsideCount,issues:last.technicalIssues}));
      assert.equal(last.missing.length,miss);
      assert.equal(last.outsideCount,spill);
      assert.equal(last.state,miss||spill?'test_failed':'awaiting_verify');
    }
  }finally{await backend.close();await rm(root,{recursive:true,force:true});}
});

