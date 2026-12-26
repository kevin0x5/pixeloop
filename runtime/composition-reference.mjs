import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Invalid } from './domain.mjs';

export const referencePlanFile='reference-plan.json';
export const referenceVideo=path=>typeof path==='string'&&/\.(mp4|mov|webm)$/i.test(path);
const slug=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;

export function normalizeReferencePlan({asset,beats}={}){
  if(!referenceVideo(asset)||!Array.isArray(beats)||!beats.length||beats.length>16)
    throw new Invalid('请选择已导入参考片，并填写 1–16 个对应段落。');
  const ids=new Set();
  return {asset,beats:beats.map(item=>{
    const {id,sceneId,title,referenceIn,localFrame=0,frames,keep,replace}=item??{};
    const checks=[keep,replace];
    if(typeof id!=='string'||!slug.test(id)||ids.has(id)||typeof sceneId!=='string'||!slug.test(sceneId)||
      typeof title!=='string'||!title.trim()||title.length>100||!Number.isFinite(referenceIn)||referenceIn<0||
      !Number.isInteger(localFrame)||localFrame<0||!Number.isInteger(frames)||frames<2||
      checks.some(list=>!Array.isArray(list)||!list.length||list.length>6||list.some(line=>typeof line!=='string'||!line.trim()||line.length>200)))
      throw new Invalid('每个参考段落需要唯一编号、对应镜头、入点、帧数，以及要保留和要替换的内容。');
    ids.add(id);
    return {id,sceneId,title:title.trim(),referenceIn,localFrame,frames,keep:keep.map(s=>s.trim()),replace:replace.map(s=>s.trim())};
  })};
}

export function referencePlanView(plan,timeline,assets,shotPlan){
  if(!plan)return null;
  const asset=assets.find(item=>item.path===plan.asset&&referenceVideo(item.path));
  const planned=shotPlan?.fps===timeline.fps&&Math.abs(shotPlan.duration-timeline.duration)<1e-7?shotPlan.shots:[];
  const scenes=new Map((timeline.scenePlan?.scenes??planned).map(scene=>[scene.id,scene]));
  return {asset:plan.asset,assetName:asset?.name??'',beats:plan.beats.map(beat=>{
    const scene=scenes.get(beat.sceneId);
    const issue=!asset?'参考素材不可用':!scene?'对应镜头不可用':beat.frames>12*timeline.fps?'对照范围超过 12 秒':
      beat.localFrame+beat.frames>scene.frames?'镜头时长不足，请缩短段落或调整入点':null;
    return {...beat,sceneTitle:scene?.title,cutIn:issue?null:scene.startFrame+beat.localFrame,issue};
  })};
}

// Map the review interval on the film clock to the corresponding part of
// the source, even when shots have been moved or reused out of order.
export function referenceReviewWindows(plan,fps,from=0,to=Infinity){
  if(!plan?.asset||!(fps>0))return [];
  const windows=[];
  for(const beat of plan.beats??[]){
    if(beat.issue||!Number.isFinite(beat.cutIn)||!Number.isFinite(beat.referenceIn))continue;
    const left=Math.max(from,beat.cutIn/fps),right=Math.min(to,(beat.cutIn+beat.frames)/fps);
    if(!(left<right))continue;
    const start=beat.referenceIn+(left-beat.cutIn/fps),end=start+(right-left);
    windows.push({start,end,id:beat.id});
  }
  const groups=[];
  for(const {start,end,id} of windows.sort((a,b)=>a.start-b.start)){
    const group=groups.at(-1);
    if(group&&start<=group.end+1&&end-group.start<=30&&group.beats.length<6){
      group.end=Math.max(group.end,end);
      group.beats.push(id);
    }else groups.push({start,end,beats:[id]});
  }
  const covered=groups.length>2?[groups[0],groups.at(-1)]:groups;
  return covered.map(({start,end,beats})=>{
    const offset=Math.max(0,Math.min(start-.12,end-1.1));
    return {from:offset,seconds:Math.max(1,end+.12-offset),beats};
  });
}

export async function readReferencePlan(root){
  const content=await readFile(join(root,referencePlanFile),'utf8').catch(error=>{
    if(error.code==='ENOENT')return null;
    throw error;
  });
  return content?normalizeReferencePlan(JSON.parse(content)):null;
}
