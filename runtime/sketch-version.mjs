import {readFileSync} from 'node:fs';
import {Invalid} from './domain.mjs';

// Only pre-versioned timelines need the original installation's default.
// New projects and portable exports always carry the actual brush version.
export const currentSketch=2;
function legacyDefault(){
  // The standalone runtime can be copied without the surrounding package.
  try{
    const manifest=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
    if(manifest.name==='dsh-pixeloop'&&manifest.pixeloopLegacySketch===1)return 1;
  }catch(error){
    if(error.code!=='ENOENT')throw error;
  }
  return currentSketch;
}
const legacySketch=legacyDefault();
export function sketchVersion(value){
  if(value===undefined)return legacySketch;
  if(value!==1&&value!==currentSketch)throw new Invalid('无法识别手绘笔迹版本，请更新 Pixeloop 后再打开。');
  return value;
}
