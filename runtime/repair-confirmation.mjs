import {Invalid} from './domain.mjs';
import {disputedFrames} from './composition-repair.mjs';

const unstable=()=>new Invalid('同一时刻的画面还不稳定，未计入返修次数。请在当前版本重新检查。',409);

// Fresh, serial captures avoid the suspect cache, split seams and competing
// before/after pages. Keep only small review illustrations in memory.
export async function confirmProtectedFrames({scope,original,candidate,capture,save,signal,report}){
  const contested=disputedFrames(scope,original,candidate);
  if(!contested.length)return;
  const indices=new Map(scope.probes.map((f,i)=>[f,i]));
  const locked=new Set(scope.targets.filter(t=>t.lockOutsideAt).map(t=>t.frame));
  const sources=[original,candidate];
  const pending=[];
  report?.(0,contested.length);
  let repeated=0;
  for(let offset=0;offset<contested.length;offset+=80){
    const disputes=contested.slice(offset,offset+80);
    const confirmFrames=new Set(disputes);
    const probes=[...new Set(disputes.flatMap(f=>[f-1,f,f+1]))].filter(f=>f>=0&&f<scope.total).sort((a,b)=>a-b);
    const check={...scope,fullResolution:true,probes,confirmFrames,
      illustration:scope.illustration.filter(f=>confirmFrames.has(f))};
    const take=async()=>{
      const pair=[];
      for(let side=0;side<2;side++){
        signal?.throwIfAborted();
        const frames=await capture(side,check);
        const map=new Map(frames.map(row=>[row.frame,row]));
        for(const f of disputes){
          const row=map.get(f);
          if(!row?.pixels||!row.digest||locked.has(f)&&!row.regions?.outside)throw unstable();
        }
        pair.push(map);
      }
      return pair;
    };
    const fresh=await take();
    // The original pair counts as the first observation only when *both*
    // versions are byte-repeatable. Otherwise require two new stable readings.
    const drifted=disputes.filter(f=>sources.some((rows,side)=>{
      const a=rows[indices.get(f)],b=fresh[side].get(f);
      return a.digest!==b.digest||a.regions?.outside!==b.regions?.outside;
    }));
    if(drifted.length){
      const second=await take();
      repeated+=disputes.length;
      for(const frame of disputes)for(let side=0;side<2;side++){
        const a=fresh[side].get(frame),b=second[side].get(frame);
        if(a.pixels!==b.pixels||a.regions?.outside!==b.regions?.outside)throw unstable();
      }
    }
    for(const frame of disputes){
      const [a,b]=fresh.map(map=>map.get(frame));
      if(a.pixels===b.pixels)b.digest=a.digest;
      else if(a.digest===b.digest)throw unstable();
      pending.push([indices.get(frame),a,b]);
    }
    report?.(offset+disputes.length,contested.length);
  }
  signal?.throwIfAborted();
  for(const [index,a,b] of pending){
    for(const [side,item] of [a,b].entries()){
      const {pixels,image,...proof}=item;
      if(image){
        const prior=sources[side][index];
        proof.image=prior.digest===item.digest&&prior.image?prior.image:await save(side,image);
      }
      sources[side][index]=proof;
    }
  }
  return {confirmed:contested.length,repeated};
}
