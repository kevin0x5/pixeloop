import {randomUUID} from 'node:crypto';
import {hash,Invalid} from './domain.mjs';

// Bind the desktop player's ended event to the decoded file opened for this review.
export class ClipPlaybackReceipts {
  constructor(){this.views=new Map();}

  issue(binding,clip,normalSpeed=false){
    if(!clip.checks?.decode||!clip.checks.frames||!clip.checks.fps)throw new Invalid('审片文件尚未完成解码检查。',409);
    const token=randomUUID(),now=Date.now();
    for(const [key,view] of this.views){
      if(view.expires<=now)this.views.delete(key);
    }
    if(this.views.size>=512)this.views.delete(this.views.keys().next().value);
    this.views.set(token,{binding:hash(binding),source:clip.versionId,filename:clip.filename,
      from:clip.checks.from,to:clip.checks.to,duration:clip.checks.frames/clip.checks.fps,fps:clip.checks.fps,
      opened:now,normalSpeed,expires:now+2*60*60*1000});
    return token;
  }

  check(token,binding,proof,requiredMode){
    const now=Date.now(),view=this.views.get(token);
    if(!view||view.binding!==hash(binding)||view.expires<=now)throw new Invalid('请重新打开并完整播放当前待审片段。',409);
    const {ended,position,duration,ranges,viewerMode}=proof??{};
    const epsilon=Math.min(.08,1/view.fps),end=view.duration;
    if(ended!==true||!Number.isFinite(duration)||Math.abs(duration-end)>epsilon||!Number.isFinite(position)||
        Math.abs(position-end)>epsilon||!Array.isArray(ranges)||ranges.length!==1||!Array.isArray(ranges[0])||
        ranges[0].length!==2||!ranges[0].every(Number.isFinite)||ranges[0][0]<0||ranges[0][0]>epsilon||
        Math.abs(ranges[0][1]-end)>epsilon||now-view.opened<(end-epsilon)*1000/16)
      throw new Invalid('请从头到尾播放这个试拍或审片区间，再记录观看结果。',409);
    if(view.normalSpeed&&(proof.normalSpeed!==true||now-view.opened<(end-epsilon)*1000))
      throw new Invalid('请以正常速度从头播放完整时段，再提交这次连续审片。',409);
    if(requiredMode&&requiredMode!==viewerMode)
      throw new Invalid(requiredMode==='sound'?'请开启声音并从头播放本段。':requiredMode==='silent'?
        '请静音并从头观看本段。':'请按当前要求重新打开并完整观看本段。',409);
    return {versionId:view.source,filename:view.filename,from:view.from,to:view.to,endedAt:now,
      ...(view.normalSpeed&&{normalSpeed:true}),...(requiredMode&&{viewerMode:requiredMode})};
  }

  complete(token){this.views.delete(token);}
}
