import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { NativeComposition } from '../runtime/native-composition.mjs';
import { readTimeline, closeCompositionBrowsers, withCompositionPage } from '../runtime/composition-render.mjs';
import { inspectCaption } from '../runtime/composition-captions.mjs';
import { storyViewport } from '../runtime/composition-fit.mjs';

const source={width:1280,height:720};
const story=(w,h)=>'<!doctype html><body style="margin:0;overflow:hidden">'+
  '<main id="stage" data-story-clock="ab" style="position:relative;width:'+w+'px;height:'+h+'px">'+
  '<canvas width="'+w+'" height="'+h+'"></canvas>'+
  '<div data-pixeloop-caption style="position:absolute;top:94%;left:0;width:100%;font:32px sans-serif;white-space:pre"></div></main>'+
  '<script>window.pixeloopFrame=t=>{document.querySelector("[data-pixeloop-caption]").textContent=t<1?"完整画面":"最后一行字幕也应该在改画幅之后完整可见，不能裁掉";};</script></body>';

test('固定画布取原始绘制尺寸，普通页面不靠任意画布推断比例',()=>{
  assert.deepEqual(storyViewport(story(1280,720)),source);
  assert.equal(storyViewport('<main><canvas width="64" height="32"></canvas></main>'),undefined);
});

test('连续调整画幅不累积缩放，保留帧率、时长和原稿',async t=>{
  const root=await mkdtemp(join(tmpdir(),'pixeloop-fit-'));
  const backend=new NativeComposition({root});
  t.after(async()=>{await backend.close();await rm(root,{recursive:true,force:true});});
  const original=await backend.create({title:'画幅测试',brief:'保持构图',options:{fps:24,resolution:'720p',duration:4}});
  const timeline=version=>readTimeline(backend.version(original.projectId,version.versionId));
  let current=original;
  for(const [aspectRatio,width,height] of [['9:16',720,1280],['4:5',720,900],['16:9',1280,720]]){
    const {projectId,revision,versionId}=current;
    current=await backend.reformat({projectId,revision,versionId,aspectRatio});
    const film=await timeline(current);
    assert.deepEqual([film.width,film.height,film.fps,film.duration],[width,height,24,4]);
    assert.deepEqual(film.sourceViewport,aspectRatio==='16:9'?undefined:source);
  }
  assert.deepEqual(await timeline(current),await timeline(original));
});

const native={skip:!process.env.PIXELOOP_TEST_NATIVE};
async function sample(html,format,callback){
  const root=await mkdtemp(join(tmpdir(),'pixeloop-canvas-'));
  try{
    await writeFile(join(root,'index.html'),html);
    await writeFile(join(root,'composition.json'),JSON.stringify({fps:24,duration:2,...format}));
    const film=await readTimeline(root);
    await withCompositionPage({root,film},callback);
  }finally{
    await closeCompositionBrowsers();
    await rm(root,{recursive:true,force:true});
  }
}

test('已改画幅的旧版绘制工程横竖互转，画面四边和多行字幕均可见',native,async()=>{
  for(const [w,h,width,height] of [[1920,1080,1080,1920],[1920,1080,720,900],[1080,1920,1280,720],[1920,1080,1280,720]]){
    const cues=[{start:0,end:1,text:'完整画面'},{start:1,end:2,text:'最后一行字幕也应该在改画幅之后完整可见，不能裁掉'}];
    await sample(story(w,h),{width,height,captionChecks:{minFontSize:32,cues}},async({evaluate})=>{
      const rect=await evaluate('(async()=>{await window.pixeloopCapture(0);return document.querySelector("#stage canvas").getBoundingClientRect().toJSON();})()');
      const scale=Math.min(width/w,height/h);
      for(const [actual,expected] of [[rect.left,(width-w*scale)/2],[rect.top,(height-h*scale)/2],[rect.width,w*scale],[rect.height,h*scale]]){
        assert.ok(Math.abs(actual-expected)<.1,JSON.stringify({rect,width,height}));
      }
      for(const {start:time,text} of cues){
        await evaluate('window.pixeloopCapture('+time+')');
        const result=await evaluate('('+inspectCaption.toString()+')('+JSON.stringify(text)+',32)');
        assert.ok(!result.issue&&result.edge>.02,JSON.stringify({width,height,result}));
      }
    });
  }
});

test('自定义页面只缩放固定尺寸的内容，响应式页面使用实际输出尺寸',native,async()=>{
  for(const responsive of [false,true]){
    const size=responsive?'width:100vw;height:100vh':'width:1280px;height:720px';
    const html='<!doctype html><body style="margin:0"><main style="'+size+'"></main><script>window.pixeloopFrame=()=>{};</script></body>';
    await sample(html,{width:720,height:1280,sourceViewport:source},async({evaluate})=>{
      const box=await evaluate('document.querySelector("main").getBoundingClientRect().toJSON()');
      assert.equal(box.width,720);
      assert.equal(box.height,responsive?1280:405);
      assert.equal(box.top,(1280-box.height)/2);
    });
  }
});

function diagram({connector=false,tracked=false}={}){
  return `<!doctype html><style>body{margin:0}#stage{position:relative;width:1280px;height:720px}
    #labels{position:absolute;inset:0;font:600 1em/1.25 system-ui}</style>
    <main id="stage" data-story-clock="sample"><canvas width="1280" height="720"></canvas>
    <div id="labels"></div></main><script>
    const context=document.querySelector('canvas').getContext('2d');
    window.pixeloopSubjectBounds=()=>${tracked?'({subject:[80,260,470,175]})':'({})'};
    window.pixeloopFrame=time=>{
      context.reset();
      context.beginPath();context.moveTo(0,350);context.lineTo(1280,350);context.stroke();
      const labels=document.getElementById('labels');
      labels.replaceChildren();
      for(const [x,title,colour] of [[80,'清晨','#2455aa'],[730,'傍晚','#cd671a']]){
        context.fillStyle=colour;
        context.save();
        context.translate(x+235,347.5);
        const k=.8+.2*Math.min(1,time);
        context.scale(k,k);
        context.translate(-x-235,-347.5);
        context.beginPath();
        context.roundRect(x,260,470,175,20);
        context.fill();
        context.restore();
        const node=document.createElement('div');
        node.dataset.pixeloopRead='label';
        node.textContent=title;
        node.style.cssText='position:absolute;white-space:pre;color:white;left:'+(x+235)+'px;top:347.5px;font-size:22px;transform:translate(-50%,-50%)';
        labels.append(node);
      }
      ${connector?'context.beginPath();context.moveTo(550,350);context.lineTo(730,350);context.stroke();':''}
    };</script>`;
}

test('横屏双栏的图形和文字一同改为上下排列，预览回跳与直接访问同一帧一致',native,async()=>{
  for(const height of [1280,900]){
    await sample(diagram(),{width:720,height},async({evaluate})=>{
      const seek=t=>evaluate(`(async()=>{
        await window.pixeloopCapture(${t});
        const sheet=document.querySelector('[data-pixeloop-layout]');
        const ctx=sheet.getContext('2d');
        return [...document.querySelectorAll('[data-pixeloop-read]')].map(el=>{
          const r=el.getBoundingClientRect();
          const x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
          return {x,y,height:r.height,colour:Array.from(ctx.getImageData(x,y,1,1).data)};
        });
      })()`);
      const [first,second]=await seek(1.2);
      assert.ok(Math.abs(first.x-360)<1&&first.x===second.x);
      assert.ok(first.y>0&&first.y+first.height<second.y&&second.y<height);
      assert.ok(first.height>22);
      assert.deepEqual(first.colour,[36,85,170,255]);
      assert.deepEqual(second.colour,[205,103,26,255]);
      await seek(.1);
      assert.deepEqual(await seek(1.2),[first,second]);
    });
  }
});

test('保留跨栏连线和运动主体，原横屏不进入竖版排版',native,async()=>{
  for(const [options,width,height] of [[{connector:true},720,1280],[{tracked:true},720,900],[{},1280,720]]){
    await sample(diagram(options),{width,height},async({evaluate})=>{
      const result=await evaluate(`(async()=>{
        await window.pixeloopCapture(1);
        const [a,b]=[...document.querySelectorAll('[data-pixeloop-read]')].map(e=>e.getBoundingClientRect());
        return {sideBySide:a.right<b.left&&a.top===b.top,visible:getComputedStyle(document.querySelector('#stage canvas')).visibility};
      })()`);
      assert.deepEqual(result,{sideBySide:true,visible:'visible'});
    });
  }
});
