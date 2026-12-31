window.__ModuleLoader__.load({
  id: 'dsh-pixeloop',
  factory: require => {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useId, useLayoutEffect, useRef, useState } = React;
    const PANEL = 'pixeloop-studio';
    const STYLE = 'pixeloop-desktop-style';
    const STATUS = {
      queued:'排队中', running:'制作中', review:'等待确认粗剪', paused:'已暂停',
      blocked:'需要处理', passed:'已交付', cancelled:'已取消',
    };
    const phases = {'test-pass':'画面制作','verify-pass':'合成画面','verify-fail':'待调整',
      'test-fail':'待调整',verifying:'制作中',accepted:'已完成',rework:'调整'};
    const watchers = new Set();
    let pendingWork = null;
    let newCreationSlot=null;
    let pendingMoment=null;
    let pendingStarter=null;
    const creationButton=()=>newCreationSlot?.querySelector('button[aria-label="新创作"]:not(:disabled)');

    function desktopUrl(path, query={}) {
      return '/api/pixeloop/desktop?'+new URLSearchParams({route:path,...query}).toString();
    }

    async function send(path, options={}) {
      const {data, upload, title, signal, shot, session, version, recheck}=options;
      const post=data!==undefined||upload!==undefined;
      const query={...(version&&{versionId:version}),...(title&&{name:title}),...(shot&&{shot}),...(session&&{session}),...(recheck&&{recheck}),
        ...(/^\/api\/jobs\/[a-f0-9-]{36}$/.test(path)&&{tail:'1'})};
      const response=await fetch(desktopUrl(path,query),{
        method:post?'POST':'GET', signal,
        headers:post?{'x-pixeloop-intent':'studio',...(upload?{'Content-Type':upload.type||'application/octet-stream'}:
          {'Content-Type':'application/json'})}:undefined,
        body:post?(upload??JSON.stringify(data)):undefined,
      });
      if(!response.ok){
        const payload=await response.json().catch(()=>null);
        throw new Error(requestProblem(payload?.error,response.status));
      }
      return options.blob?response.blob():response.json();
    }

    function requestProblem(message,status){
      if(/^VERSION_CONFLICT:/.test(message))return '作品已在其他窗口更新，请重新打开后再修改。';
      if(status===413)return '文件过大。请压缩文件后再导入。';
      if(status===503&&(!message||message==='工作台暂时无法连接。'))return '暂时连不上本地工作台。请确认 Pixeloop 已启动后重试。';
      return message||(status===404?'找不到该版本的文件，请重新生成。':'请求失败，请稍后重试。');
    }

    function filmProblem(message){
      if(!message)return '导出失败，请重试。';
      if(/\bENOENT\b/.test(message)&&/chrome|chromium|edge|brave/i.test(message))
        return '导出画面需要 Chrome、Edge 或 Chromium。请安装浏览器，或设置 PIXELOOP_CHROMIUM 后重试。';
      if(/\bENOENT\b/.test(message)&&/ffmpeg|ffprobe/i.test(message))
        return '处理音视频需要 FFmpeg（含 ffprobe）。请安装 FFmpeg 后重试。';
      if(/Chromium (操作|连接)超时|本机导出超时|aborted due to timeout/i.test(message))
        return '本机导出超时，作品已保留。可以重试导出。';
      if(/Chromium 渲染(连接|进程)/.test(message))return '本机导出中断，作品已保留。';
      if(/审片|自测|验收|取证|复验|独立审查|核对|试拍|检查点/.test(message)){
        const time=message.match(/\d+(?:\.\d+)?(?:[–~-]\d+(?:\.\d+)?)?\s*秒/);
        return time?time[0]+' 的片段还需要调整。':'视频还没完成，已有内容已保留。';
      }
      return message;
    }

    function go(id,layout,native=false) {
      const selection={id,native};
      pendingWork=selection;
      layout.selectPanel(PANEL);
      for(const wake of watchers) wake(selection);
    }

    function useResource(path,interval,{shot,session,nextInterval,version,cycle}={}) {
      const key=shot?`${path}?shot=${shot}`:session?`${path}?session=${session}`:version?`${path}@${version}`:cycle?`${path}#${cycle}`:path;
      const [view,setView]=useState({key,data:null,error:null});
      const [revision,setRevision]=useState(0);
      const nextRef=useRef(nextInterval);
      nextRef.current=nextInterval;
      useEffect(()=>{
        if(!path)return;
        let cancelled=false,timer,controller=null,lastJson=null,lastPoll=0;
        // Timers in a background desktop window can be suspended without
        // a visibility event. Reconcile a live view as soon as it returns.
        const wake=()=>{
          if(!cancelled&&interval&&timer&&!document.hidden&&Date.now()-lastPoll>900)void poll();
        };
        const schedule=delayMs=>{
          clearTimeout(timer);timer=null;
          if(cancelled||!delayMs)return;
          timer=setTimeout(()=>{if(!document.hidden)void poll();},delayMs);
        };
        const poll=async()=>{
          controller?.abort();
          const request=new AbortController();
          controller=request;
          clearTimeout(timer);timer=null;lastPoll=Date.now();
          const deadline=interval&&setTimeout(()=>request.abort(new Error('暂时连不上本地工作台，将自动重连。')),20000);
          let resolved=interval;
          try{
            const data=await send(path,{signal:request.signal,shot,session,version});
            if(!cancelled&&request===controller){
              const serialized=JSON.stringify(data);
              if(serialized!==lastJson||data?.project?.export?.state==='running'||data?.activity?.comparison){
                lastJson=serialized;
                setView({key,data,error:null});
              }else{
                setView(prev=>prev.error?{key,data,error:null}:prev);
              }
              if(nextRef.current)resolved=nextRef.current(data,interval);
            }
          } catch(error) {
            if(!cancelled&&request===controller&&error.name!=='AbortError'){
              setView(previous=>({key,data:previous.key===key?previous.data:null,error:error.message}));
              resolved=interval?Math.min(interval*2,15000):0;
            }
          } finally {
            clearTimeout(deadline);
            if(!cancelled&&request===controller&&resolved&&!document.hidden)schedule(resolved);
          }
        };
        const onVisibility=()=>{
          if(document.hidden)clearTimeout(timer);
          else if(!cancelled&&interval)void poll();
        };
        document.addEventListener('visibilitychange',onVisibility);
        window.addEventListener('focus',wake);
        window.addEventListener('pageshow',wake);
        void poll();
        return ()=>{
          cancelled=true;
          controller?.abort();
          clearTimeout(timer);
          document.removeEventListener('visibilitychange',onVisibility);
          window.removeEventListener('focus',wake);
          window.removeEventListener('pageshow',wake);
        };
      },[path,interval,revision,key,shot,session,version]);
      return {...(view.key===key?view:{data:null,error:null}),refresh:()=>setRevision(value=>value+1),
        setData:change=>setView(prev=>prev.key===key?{key,data:change(prev.data),error:null}:prev)};
    }

    function useMedia(url) {
      const [view,setView]=useState({url:null,src:null,error:null});
      const loading=useRef(null);
      // Start before the download button's passive effect. Both consumers
      // can use the same bytes, even if the player has not decoded a frame.
      useLayoutEffect(()=>{
        // A return to the same export URL must never reuse its revoked blob.
        setView(current=>current.url===null?current:{url:null,src:null,error:null});
        if(!url)return;
        const ctrl=new AbortController();
        let created;
        const bytes=fetch(url,{signal:ctrl.signal}).then(async res=>{
          if(!res.ok)throw new Error(requestProblem((await res.json().catch(()=>null))?.error,res.status));
          return res.blob();
        });
        loading.current={url,bytes};
        bytes.then(blob=>{
          if(ctrl.signal.aborted)return;
          created=URL.createObjectURL(blob);
          setView({url,src:created,error:null});
        }).catch(error=>{
          if(ctrl.signal.aborted)return;
          loading.current=null;
          setView({url,src:null,error:error.message});
        });
        return ()=>{ctrl.abort();loading.current=null;if(created){const stale=created;setTimeout(()=>URL.revokeObjectURL(stale),5000);}};
      },[url]);
      const visible=view.url===url?view:{src:null,error:null};
      return {...visible,downloadSource:()=>visible.src||(loading.current?.url===url?loading.current?.bytes:url)};
    }

    function Button({children,tone='',...props}) {
      return h('button',{type:'button',className:'px-button '+tone,...props},children);
    }
    const muted=(text)=>h('p',{className:'px-muted'},text);
    const errorLine=(text)=>text?h('p',{className:'px-error',role:'alert'},text):null;
    const clock=(seconds)=>`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`;
    // Media clocks can truncate a rational frame boundary to whole microseconds.
    // Snap only that quantization error, never round a playing frame up by half a frame.
    const frameAt=(time,fps,last)=>Math.max(0,Math.min(last,Math.floor((time+.000001)*fps)));
    const mediaBoundary=time=>Math.ceil(time*1000000)/1000000;
    const movieName=(project,tag='')=>{
      const version=project.edition>1?'-v'+project.edition:'';
      return project.title+version+tag+'.mp4';
    };
    function relativeTime(ts){
      if(!ts)return '';
      const diff=Math.max(0,Math.floor((Date.now()-ts)/1000));
      if(diff<60)return '刚刚';
      if(diff<3600)return Math.floor(diff/60)+' 分钟前';
      if(diff<86400)return Math.floor(diff/3600)+' 小时前';
      if(diff<86400*30)return Math.floor(diff/86400)+' 天前';
      return new Date(ts).toLocaleDateString('zh-CN');
    }

    function download(url,name) {
      const a=document.createElement('a');
      a.href=url;
      a.download=name;
      a.click();
    }

    function ExportFile({url,name,children,tile=false,primary=false,disabled=false,quiet=false,title,autoId,onAuto}){
      const [working,setWorking]=useState(false);
      const [ack,setAck]=useState(false);
      const [error,setError]=useState('');
      useEffect(()=>{
        if(!ack)return;
        const timer=setTimeout(()=>setAck(false),2200);
        return ()=>clearTimeout(timer);
      },[ack]);
      // Only respond to the explicit save request that created this exact file.
      const active=useRef(null);
      useLayoutEffect(()=>()=>{
        active.current?.abort();
        active.current=null;
      },[autoId]);
      useEffect(()=>{
        if(autoId)void start();
      },[autoId]);
      async function start(){
        if(active.current)return;
        const ctrl=new AbortController();
        active.current=ctrl;
        setWorking(true);setError('');setAck(false);
        try{
          const source=typeof url==='function'?await url():url;
          if(ctrl.signal.aborted)return;
          if(typeof source==='string'&&source.startsWith('blob:')){download(source,name);setAck(true);return;}
          let blob=source;
          if(!(blob instanceof Blob)){
            const response=await fetch(source,{signal:ctrl.signal});
            if(!response.ok)throw new Error(requestProblem((await response.json().catch(()=>null))?.error,response.status));
            blob=await response.blob();
          }
          if(ctrl.signal.aborted)return;
          if(!blob.size)throw new Error('生成的文件为空，请重新导出。');
          const src=URL.createObjectURL(blob);
          download(src,name);setAck(true);
          setTimeout(()=>URL.revokeObjectURL(src),30000);
        }catch(err){if(!ctrl.signal.aborted&&err.name!=='AbortError')setError(err.message);}
        finally{
          if(active.current===ctrl){
            active.current=null;
            setWorking(false);
            if(autoId)onAuto();
          }
        }
      }
      return h(React.Fragment,null,h('button',{type:'button',className:tile?'px-delivery-tile':primary?'px-button primary':quiet?'px-button quiet':'px-button',title,'aria-live':'polite','aria-busy':working,onClick:start,disabled:disabled||working},
        working?h(React.Fragment,null,h('span',{className:'px-spinner','aria-hidden':true}),'正在准备…'):ack?h(React.Fragment,null,icon('check',15),'已开始下载'):children),errorLine(error));
    }

    function saveJSON(detail) {
      const {job,checkpoints}=detail;
      const blob=new Blob([JSON.stringify({schema:1,input:job.input,plan:checkpoints.plan,
        project:checkpoints.delivery?.project??null},null,2)],{type:'application/json'});
      const url=URL.createObjectURL(blob);
      download(url,job.input.title+'.pixeloop.json');
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }

    async function creativeNotes(sessionId){
      const response=await fetch('/api/foresight/creative-preferences',{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({sessionId})});
      if(!response.ok)throw new Error('创作记忆暂不可用，可继续单独制作。');
      return (await response.json()).notes;
    }

    function TrackPicker({close,choose}) {
      const [state,setState]=useState({tracks:null,error:''});
      const [preview,setPreview]=useState(null);
      const media=useMedia(preview?.url);
      useEffect(()=>{
        const ctrl=new AbortController();
        fetch('/api/songstudio/tracks',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',signal:ctrl.signal})
          .then(async res=>{
            if(res.status===404)throw new Error('当前 SongStudio 选曲接口不可用。可以更新插件或使用本地音频。');
            if(!res.ok)throw new Error('暂时读不到 SongStudio 作品库。');
            return res.json();
          })
          .then(result=>{
            if(!ctrl.signal.aborted)setState({tracks:(result.tracks??[]).map(track=>({...track,
              url:'/api/songstudio/media?'+new URLSearchParams({workId:track.workId,file:track.file}),
              label:{myVoice:'我的音轨',aiRef:'AI 参考',karaoke:'伴奏'}[track.role]})),error:''});
          })
          .catch(error=>{if(!ctrl.signal.aborted)setState({tracks:[],error:error.message});});
        return ()=>ctrl.abort();
      },[]);
      return h('section',{className:'px-picker', 'aria-label':'SongStudio 音轨'},
        h('div',{className:'px-section-heading'},h('strong',null,'从 SongStudio 选曲'),h(Button,{tone:'quiet',onClick:close},'关闭')),
        errorLine(state.error),
        state.tracks===null?muted('读取作品库…'):state.tracks.length===0&&!state.error?muted('作品库还没有可播放的音轨。'):null,
        state.tracks?.length?h('ul',{className:'px-items px-tracks'},state.tracks.map(track=>
          h('li',{key:track.workId+'-'+track.version+'-'+track.role},h('div',null,h('strong',null,track.title),
            muted([`${track.version} 版 ${track.label}`,track.seconds?`${Math.round(track.seconds)} 秒`:null,
              track.bpm?`${track.bpm} BPM`:null].filter(Boolean).join(' · '))),
          h('div',{className:'px-actions'},
            h(Button,{tone:'quiet',onClick:()=>setPreview(track)},'试听'),
            h(Button,{onClick:()=>choose(track)},'选用'))))):null,
        preview?h('div',{className:'px-song-audio'},h('span',null,preview.title),
          media.src?h('audio',{src:media.src,controls:true,autoPlay:true,'aria-label':preview.title}):muted('正在加载试听…'),
          errorLine(media.error)):null);
    }

    const ratios={'16:9':'横屏 16:9','9:16':'手机竖屏 9:16','4:5':'社交竖版 4:5'};

    function CreationOptions({sessionId,useInput}){
      const brief=useInput(value=>value.draft);
      const settings=useResource(sessionId?'/api/creation-settings':null,0,{session:sessionId});
      const [busy,setBusy]=useState(false),[error,setError]=useState('');
      const [picker,setPicker]=useState(false),[notes,setNotes]=useState(null);
      const [trackName,setTrackName]=useState('');
      const [open,setOpen]=useState(false);
      const trigger=useRef(null),panel=useRef(null),upload=useRef(null);
      const panelId=useId();
      const current=settings.data?.settings;
      const integrations=settings.data?.integrations??{};
      const chosen=current?.creativeNotes??[];
      const revising=/^用 Pixeloop (修改|继续完成)《/.test(brief??'');
      const nonVideo=brief?.startsWith(starters.music)||brief?.startsWith(starters.poster);
      const forFilm=!nonVideo&&!revising&&(/视频|影片|短片|动画|微电影|分镜|广告片|宣传片|(?:用|按|我的|上传|添加|这段|拿|保留)(?:我(?:的)?|这段|自己(?:的)?)?(?:原声|录音)|科普(?:讲解|口播)|\b(?:3d|film|video|animation|mp4|mv)\b/i.test(brief??'')||!!current);
      const forPoster=brief?.startsWith(starters.poster)||(!forFilm&&!revising&&!brief?.startsWith(starters.music)&&/海报|封面|传单|请柬|邀请函|\bposter\b/i.test(brief??''));
      useLayoutEffect(()=>{
        const menu=panel.current,button=trigger.current;
        if(!menu||!button)return;
        if(!forFilm){menu.hidePopover();setOpen(false);return;}
        button.popoverTargetElement=menu;
        const position=()=>{
          const box=button.getBoundingClientRect();
          const left=box.left+box.width/2-menu.offsetWidth/2;
          const top=box.bottom+8+menu.offsetHeight<=innerHeight-10?box.bottom+8:box.top-8-menu.offsetHeight;
          menu.style.left=Math.max(10,Math.min(left,innerWidth-menu.offsetWidth-10))+'px';
          menu.style.top=Math.max(10,top)+'px';
        };
        const observer=new ResizeObserver(position);
        const toggle=()=>{
          const visible=menu.matches(':popover-open');
          setOpen(visible);
          if(visible){
            position();observer.observe(menu);observer.observe(button);
            window.addEventListener('resize',position);
            menu.querySelector('select')?.focus({preventScroll:true});
          }else{
            observer.disconnect();window.removeEventListener('resize',position);
            setPicker(false);setNotes(null);
          }
        };
        menu.addEventListener('toggle',toggle);
        return ()=>{
          observer.disconnect();window.removeEventListener('resize',position);
          menu.removeEventListener('toggle',toggle);
        };
      },[forFilm]);
      async function run(work){
        if(busy)return;
        setBusy(true);setError('');
        try{await work();}
        catch(cause){setError(cause.message);}
        finally{setBusy(false);}
      }
      async function write(change){
        const next=change===null?{}:{...current,...change};
        for(const key in next)if(next[key]===undefined)delete next[key];
        const result=await send('/api/creation-settings',{data:{session:sessionId,settings:Object.keys(next).length?next:null}});
        settings.setData(data=>({...data,settings:result.settings}));
        if(!result.settings?.audioId)setTrackName('');
        setPicker(false);
      }
      const change=patch=>run(()=>write(patch));
      async function attach(file,trackSource){
        if(file.size>25*1024*1024)throw new Error('请选择 25 MB 以内的音频。');
        const asset=await send('/api/assets',{upload:file,title:file.name});
        await write({audioId:asset.id,soundtrack:'pulse',trackSource});
        setTrackName(file.name);
      }
      function chooseTrack(track){
        return run(async()=>{
          const {workId,version,role,title}=track;
          const res=await fetch(track.url);
          if(!res.ok)throw new Error('音轨无法读取，请重新选择。');
          if(Number(res.headers.get('content-length'))>25*1024*1024)throw new Error('请选择 25 MB 以内的音频。');
          const blob=await res.blob();
          const name=title.slice(0,72)+'.'+track.file.split('.').at(-1);
          await attach(new File([blob],name,{type:blob.type}),{workId,version,role,title});
        });
      }
      function music(value){
        setPicker(value==='song');
        if(value==='file')upload.current.click();
        else if(value!=='song')change({soundtrack:value||undefined,audioId:undefined,trackSource:undefined});
      }
      function pickNote(note,selected){
        if(!selected)return change({creativeNotes:chosen.length===1?undefined:chosen.filter(x=>x.id!==note.id)});
        return run(async()=>{
          const live=await creativeNotes(sessionId);
          const next=[...chosen,note];
          if(next.some(x=>!live.some(item=>x.id===item.id&&x.text===item.text&&x.scope===item.scope))){
            setNotes(live);throw new Error('偏好有更新，请重新选择。');
          }
          await write({creativeNotes:next});
        });
      }
      if(!sessionId)return null;
      const duration=current?.duration;
      const lengths=[...new Set([10,15,30,60,...(duration?[duration]:[])])].sort((a,b)=>a-b);
      const song=current?.audioId;
      const summary=[current?.aspectRatio,duration&&duration+' 秒',song?'已选配乐':current?.soundtrack==='none'?'无配乐':''].filter(Boolean).join(' · ');
      const row=(label,value,options,select)=>h('label',{className:'px-quick-row'},label,
        h('select',{'aria-label':label,value:value??'',disabled:busy,onChange:e=>select(e.target.value)},choices(options)));
      return h('div',{className:'px-root px-creation-option'},
        h(SourceInput,{sessionId,forFilm:forFilm||revising,duration,followVoice:()=>change({duration:undefined}),visible:forFilm||revising||forPoster}),
        h('button',{ref:trigger,type:'button',className:'px-composer-tool',hidden:!forFilm,
          title:error||summary||'视频设置','aria-label':'视频设置','data-applied':!!current,
          'aria-haspopup':'dialog','aria-expanded':open,'aria-controls':panelId},
          h('span',{className:'px-tune-icon','aria-hidden':true}),
          h('span',{className:'px-composer-label'},busy?'更新中…':error?'设置未更新':summary||'视频设置')),
        h('div',{id:panelId,ref:panel,popover:'auto',role:'dialog',className:'px-quick',
          'aria-label':'视频设置','aria-busy':busy},
          h('header',null,h('strong',null,'视频设置'),
            current?h(Button,{tone:'quiet',disabled:busy,onClick:()=>change(null)},'恢复默认'):null,
            h(Button,{tone:'quiet','aria-label':'关闭视频设置',onClick:()=>{panel.current.hidePopover();trigger.current.focus();}},icon('close',15))),
          errorLine(error||settings.error),
          settings.error?h(Button,{onClick:settings.refresh},'重试'):!settings.data?muted('正在读取…'):
          h(React.Fragment,null,
            row('画幅',current?.aspectRatio,{'':'自动',...ratios},value=>change({aspectRatio:value||undefined})),
            row('时长',duration?duration+'s':'',{'':'自动',...Object.fromEntries(lengths.map(s=>[s+'s',s+' 秒']))},value=>change({duration:value?parseInt(value,10):undefined})),
            row('配乐',song?'track':current?.soundtrack==='none'?'none':'',{
              '':'自动','none':'不配乐',...(song&&{track:current.trackSource?.title||trackName||'已选音轨'}),
              file:'选择本地音频…',...(integrations.music&&{song:'从 SongStudio 选曲…'})
            },music),
            h('input',{ref:upload,type:'file',hidden:true,'aria-label':'本地配乐',accept:'.mp3,.wav,.m4a,.aac,.flac,.ogg,.opus',
              onChange:e=>{const file=e.target.files?.[0];e.target.value='';if(file)void run(()=>attach(file));}}),
            picker?h(TrackPicker,{close:()=>setPicker(false),choose:chooseTrack}):null,
            integrations.memory?h(Button,{tone:'quiet',disabled:busy,onClick:()=>run(async()=>setNotes(await creativeNotes(sessionId)))},'读取 KnowU 偏好'):null,
            (notes??chosen).map(note=>h('label',{className:'px-quick-note',key:note.id},
              h('input',{type:'checkbox',disabled:busy,checked:chosen.some(n=>n.id===note.id),
                onChange:e=>pickNote(note,e.target.checked)}),note.text)),
            notes?.length===0?muted('暂无创作偏好'):null,
            chosen.length?h(Button,{tone:'quiet',disabled:busy,onClick:()=>change({creativeNotes:undefined})},'取消选用偏好'):null)));
    }

    function SourceInput({sessionId,visible,forFilm,duration,followVoice}){
      const [expanded,setExpanded]=useState(false);
      const listId=useId();
      const container=useRef(null),player=useRef(null),list=useRef(null);
      const inbox=useResource(sessionId?'/api/source-inbox':null,0,{session:sessionId});
      const [busy,setBusy]=useState('');
      const [error,setError]=useState('');
      const [play,setPlay]=useState(null);
      const sources=inbox.data?.sources??[];
      const takes=sources.filter(s=>s.kind==='recording');
      const total=takes.reduce((n,item)=>n+item.duration,0);
      const timed=sources.filter(s=>s.subtitleEnd);
      const end=timed.length===1?timed[0].subtitleEnd:0;
      const tooShort=duration&&Math.max(total,end)>duration+1e-8;
      const elapsed=seconds=>clock(Math.max(1,Math.round(seconds)));
      const showing=!!(expanded&&sources.length||error);
      function stop(){
        const last=player.current;
        if(!last)return;
        player.current=null;
        last.controller.abort();
        last.audio?.pause();
        if(last.url)URL.revokeObjectURL(last.url);
        setPlay(null);
      }
      async function listen({id}){
        const active=player.current;
        if(active?.id===id){
          if(!active.audio){stop();return;}
          if(!active.audio.paused){active.audio.pause();setPlay(p=>({...p,paused:true}));return;}
          try{await active.audio.play();if(player.current===active)setPlay(p=>({...p,paused:false}));}
          catch{if(player.current===active){stop();setError('无法播放，请重新试听。');}}
          return;
        }
        stop();setError('');
        const take={id,controller:new AbortController()};
        player.current=take;
        setPlay({id,loading:true});
        try{
          const blob=await send('/api/source-inbox/preview',{data:{session:sessionId,id},blob:true,signal:take.controller.signal});
          if(player.current!==take)return;
          take.url=URL.createObjectURL(blob);
          const audio=take.audio=new Audio(take.url);
          audio.ontimeupdate=()=>{if(player.current===take)setPlay({id,time:audio.currentTime,paused:audio.paused});};
          audio.onended=()=>{if(player.current===take)stop();};
          audio.onerror=()=>{if(player.current===take){stop();setError('无法播放，请重新添加录音。');}};
          await audio.play();
          if(player.current===take)setPlay({id,time:0});
        }catch(cause){
          if(player.current===take){stop();setError(cause.name==='NotAllowedError'?'请重新点击试听。':cause.message);}
        }
      }
      async function add(event){
        const files=[...event.target.files];
        event.target.value='';
        if(!files.length)return;
        stop();setError('');
        const failed=[];
        try{
          for(const [i,file] of files.entries()){
            setBusy(files.length>1?'添加中 '+(i+1)+'/'+files.length:'正在添加…');
            try{
              if(file.size>50*1024*1024)throw new Error('资料大小上限为 50 MB。');
              await send('/api/source-inbox',{upload:file,title:file.name,session:sessionId});
            }catch(cause){failed.push(file.name+' · '+cause.message);}
          }
          setError(failed.join('；'));setExpanded(failed.length>0);
        }finally{inbox.refresh();setBusy('');}
      }
      async function update(id,up=false){
        stop();setError('');setBusy(up?'调整中…':'移除中…');
        try{
          if(up){
            const ids=takes.map(t=>t.id),i=ids.indexOf(id);
            if(i<=0)return;
            [ids[i-1],ids[i]]=[ids[i],ids[i-1]];
            const next=await send('/api/source-inbox/order',{data:{session:sessionId,ids}});
            inbox.setData(()=>next);
          }else{
            await send('/api/source-inbox/remove',{data:{id,session:sessionId}});
            inbox.setData(()=>({sources:sources.filter(item=>item.id!==id)}));
            if(sources.length===1)setExpanded(false);
          }
        }catch(cause){setError(cause.message);inbox.refresh();}
        finally{setBusy('');}
      }
      function dismiss(){stop();setExpanded(false);setError('');}
      useLayoutEffect(()=>{
        const panel=list.current;
        if(!panel||!showing)return;
        const place=()=>{
          const box=container.current.getBoundingClientRect();
          const bottom=innerHeight-box.bottom;
          const above=box.top>=bottom;
          panel.style.maxHeight=Math.max(90,Math.min(350,(above?box.top:bottom)-18))+'px';
          panel.style.left=Math.max(8,Math.min(box.left,innerWidth-panel.offsetWidth-8))+'px';
          panel.style.top=(above?box.top-panel.offsetHeight-7:box.bottom+7)+'px';
        };
        panel.showPopover();
        place();
        const observer=new ResizeObserver(place);
        observer.observe(panel);observer.observe(container.current);
        const outside=e=>{if(!container.current?.contains(e.target))dismiss();};
        const escape=e=>{if(e.key==='Escape'){dismiss();container.current?.querySelector('.px-source-count')?.focus();}};
        document.addEventListener('pointerdown',outside,true);
        document.addEventListener('keydown',escape);
        window.addEventListener('resize',place);
        window.addEventListener('scroll',place,true);
        return ()=>{
          stop();observer.disconnect();
          document.removeEventListener('pointerdown',outside,true);
          document.removeEventListener('keydown',escape);
          window.removeEventListener('resize',place);
          window.removeEventListener('scroll',place,true);
        };
      },[showing]);
      if(!visible&&!busy&&!sources.length&&!error)return null;
      const count=sources.length;
      const rest=count-takes.length;
      const units=sources.filter(s=>s.kind==='image').length===rest?' 张图':
        sources.filter(s=>s.kind==='reference').length===rest?' 段视频':' 份素材';
      const summary=[takes.length?'原声 '+elapsed(total):'',rest?rest+units:''].filter(Boolean).join(' · ');
      function row(item){
        const name=item.originalName??item.name;
        const i=takes.indexOf(item);
        const playing=play?.id===item.id?play:null;
        const action=playing?.loading?'取消试听':playing&&!playing.paused?'暂停':'试听';
        const button=(label,mark,fn,cls)=>h('button',{type:'button',className:cls,title:label,disabled:!!busy,
          'aria-label':label+' '+name,onClick:fn},icon(mark,15));
        return h('div',{className:'px-source-chip',key:item.id},
          i>=0?button(action,playing&&!playing.paused?'pause':'play',()=>listen(item),'px-take-play'):null,
          item.kind==='image'&&item.thumbnail?h('img',{alt:'',src:'data:image/jpeg;base64,'+item.thumbnail}):null,
          h('span',{title:name},name),
          i>=0?h('small',null,playing?.loading?'准备中':playing?clock(playing.time??0)+' / '+elapsed(item.duration):elapsed(item.duration)):
            item.subtitleEnd?h('small',null,'字幕 '+elapsed(item.subtitleEnd)):
            item.kind==='reference'?h('small',null,'视频'):item.kind==='image'?h('small',null,item.width+' × '+item.height):null,
          i>0?button('上移','down',()=>update(item.id,true),'px-take-up'):null,
          button('移除','close',()=>update(item.id)));
      }
      return h('div',{className:'px-source-input',ref:container},
        h('label',{className:'px-composer-tool px-file',title:forFilm?'添加图片、录音、字幕、视频或文档':'添加资料'},
          h('span',{className:'px-file-icon','aria-hidden':true}),
          h('span',{className:'px-composer-label','aria-live':'polite'},busy||(forFilm?'添加素材':'添加资料')),
          h('input',{type:'file',multiple:true,accept:'.pdf,.pptx,.docx,.txt,.md,.csv,.srt,.png,.jpg,.jpeg,.webp,.heic,.heif,.mp4,.mov,.webm'+(forFilm?',.wav,.mp3,.m4a,.aac,.flac,.ogg,.opus':''),
            disabled:!!busy,'aria-label':'添加创作资料',onChange:add})),
        count?h('button',{type:'button',className:'px-source-count','aria-label':'已添加 '+summary,
          'aria-expanded':showing,'aria-controls':listId,title:takes.length?'试听或调整顺序':'查看素材',
          'data-warn':!!tooShort,onClick:()=>showing?dismiss():setExpanded(true)},summary,tooShort?' !':null):null,
        showing?h('div',{id:listId,ref:list,popover:'manual',className:'px-source-list',role:'group','aria-label':'已添加的素材'},
          takes.length?h('strong',null,takes.length>1?'按顺序播放 · '+takes.length+' 段原声':'我的原声'):null,
          takes.map(row),
          tooShort?h('div',{className:'px-take-warning'},(end>total?'字幕':'录音')+'超过设定的 '+duration+' 秒',
            h('button',{type:'button',onClick:followVoice},end>total?'按字幕时长':'按原声时长')):null,
          takes.length&&rest?h('strong',null,rest===sources.filter(s=>s.kind==='image').length?'图片':'其他素材'):null,
          sources.filter(s=>s.kind!=='recording').map(row),
          errorLine(error),error?h(Button,{tone:'quiet',onClick:dismiss},'关闭'):null):null);
    }


    function NewCreationLabel({children}){
      const root=useRef(null);
      useLayoutEffect(()=>{
        const element=root.current;
        newCreationSlot=element;
        const rename=()=>{
          const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
          for(let node=walker.nextNode();node;node=walker.nextNode()){
            if(node.nodeValue.trim()==='新会话')node.nodeValue=node.nodeValue.replace('新会话','新创作');
          }
          const button=element.querySelector('button[aria-label="新建会话"],button[aria-label="新会话"]');
          button?.setAttribute('aria-label','新创作');
        };
        rename();
        const observer=new MutationObserver(rename);
        observer.observe(element,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['aria-label']});
        return ()=>{observer.disconnect();if(newCreationSlot===element)newCreationSlot=null;};
      },[]);
      return h('span',{ref:root,style:{display:'contents'}},children);
    }

    function pill(state){return h('span',{className:'px-status','data-state':state},STATUS[state]??state);}

    function templateShotStatus(checkpoints,id){
      const pending=checkpoints['pending-'+id];
      if(pending)return pending.steps.some(step=>!checkpoints['second-'+step.second])?'调整中':'制作中';
      const saved=checkpoints[id];
      if(!saved)return '分镜';
      if(saved.slices?.some(s=>{
        const current=checkpoints['second-'+s.second]?.slice;
        return current&&JSON.stringify(current)!==JSON.stringify(s);
      }))return '制作中';
      return '已完成';
    }

    function activeProgress(detail){
      const {job,checkpoints}=detail;
      const keys=Object.keys(checkpoints);
      const seconds=keys.filter(key=>/^second-\d+$/.test(key)).length;
      const shots=keys.filter(key=>/^shot-\d+$/.test(key)&&templateShotStatus(checkpoints,key)==='已完成').length;
      const totalShots=checkpoints.plan?.shots.length??job.input.shotCount??0;
      const phase=job.state==='review'?'确认粗剪':job.state==='passed'?'成片完成':
        keys.some(key=>key.startsWith('pending-shot-'))?'调整镜头':shots===totalShots?'正在准备视频':checkpoints.plan?'镜头制作':'规划分镜';
      return {seconds,shots,totalShots,phase,fraction:job.state==='passed'?1:
        (seconds+shots+Number(!!checkpoints.plan)+Number(!!checkpoints.rough)+Number(!!checkpoints.delivery))/
        (job.input.duration+totalShots+3)};
    }

    function progressBar(detail,showCounts=true){
      const value=activeProgress(detail);
      return h('div',{className:'px-progress'},
        h('progress',{max:1,value:value.fraction,'aria-label':'制作进度'}),
        showCounts?muted(`${value.seconds}/${detail.job.input.duration} 秒${value.totalShots?` · ${value.shots}/${value.totalShots} 镜通过`:''}`):null);
    }

    function commandButton({detail,onCommand,compact=false}){
      const {job,checkpoints}=detail;
      if(job.state==='review')return h(Button,{tone:'primary',onClick:()=>onCommand('approve',{version:checkpoints.rough.digest})},'确认并制作');
      if(['queued','running'].includes(job.state))return h(Button,{onClick:()=>onCommand('pause')},'暂停');
      if(['paused','blocked'].includes(job.state))return h(Button,{tone:compact?'':'primary',onClick:()=>onCommand('resume')},'继续');
      return null;
    }

    function showEvidence(event,setEvidence){
      if(event?.poster)setEvidence(event);
    }

    function Project({id,open}){
      const {data,error,refresh}=useResource('/api/jobs/'+id,1600,{
        nextInterval:d=>d?.job&&['passed','cancelled'].includes(d.job.state)?0:d?.job?.state==='running'?1600:6000,
      });
      const [stage,setStage]=useState('auto');
      const [shot,setShot]=useState(null);
      const [section,setSection]=useState('summary');
      const [edit,setEdit]=useState('');
      const [evidence,setEvidence]=useState(null);
      const [message,setMessage]=useState('');
      const [busy,setBusy]=useState(false);
      const shotEvidence=useResource(shot?'/api/jobs/'+id:null,2600,{shot,
        nextInterval:()=>data?.job&&['passed','cancelled'].includes(data.job.state)?0:4000});
      const video=useRef(null), modal=useRef(null), focusAfterModal=useRef(null);
      const active=data?.job;
      const checkpoints=data?.checkpoints??{};
      const displayed=(stage==='rough'?checkpoints.rough:checkpoints.delivery)??checkpoints.rough;
      const mediaUrl=displayed?desktopUrl('/media/'+id+'/'+displayed.key+'.mp4'):null;
      const media=useMedia(mediaUrl);
      const events=data?.events??[];
      const selected=checkpoints.plan?.shots.find(item=>item.id===shot);
      const relevant=selected?(shotEvidence.data?.events??[]):events;
      const recent=relevant.at(-1);
      const rejection=[...relevant].reverse().find(event=>['verify-fail','test-fail','blocked'].includes(event.phase));
      const evidenceRows=relevant.filter(event=>phases[event.phase]).slice(-24).reverse();

      useEffect(()=>{
        if(evidence&&!modal.current.open){
          focusAfterModal.current=document.activeElement;
          modal.current.showModal();
        }
      },[evidence]);

      function select(s){
        setShot(s.id);
        setSection('summary');
        setEdit('');
        const player=video.current;
        if(player&&Number.isFinite(player.duration))player.currentTime=Math.min(s.start,player.duration);
      }

      async function command(action,data={}){
        if(busy)return;
        setBusy(true);setMessage('');
        try{
          const reply=await send('/api/jobs/'+id+'/'+action,{data});
          if(action==='revise')open(reply.id);
          else refresh();
        }catch(error){setMessage(error.message);}
        finally{setBusy(false);}
      }

      if(!active)return h('div',{className:'px-center'},error?errorLine(error):muted('打开作品…'),
        error?h(Button,{onClick:refresh},'重试'):null);

      const rowLabels=selected?
        `${clock(selected.start)}–${clock(selected.end)} · ${templateShotStatus(checkpoints,selected.id)}`:
        [`${active.input.duration} 秒`,active.input.resolution??'432p',active.input.fps+' fps',checkpoints.plan?.template?.name].filter(Boolean).join(' · ');

      return h('div',{className:'px-project'},
        h('header',{className:'px-project-header'},
          h('div',null,h('div',{className:'px-title-line'},h('h1',null,active.input.title),pill(active.state)),muted(rowLabels)),
          h('div',{className:'px-actions'},
            active.parent_id?h(Button,{tone:'quiet',onClick:()=>open(active.parent_id)},'查看来源版本'):null,
            checkpoints.delivery?h(Button,{tone:'primary',disabled:!media.src||displayed!==checkpoints.delivery,
              onClick:()=>download(media.src,active.input.title+'.mp4')},'导出 MP4'):null,
            checkpoints.plan?h(Button,{tone:'quiet',onClick:()=>saveJSON(data)},'工程 JSON'):null)),
        errorLine(message||error),
        h('div',{className:'px-editor'},
          h('section',{className:'px-cut','aria-label':'预览与时间线'},
            h('div',{className:'px-monitor'},
              media.src?h('video',{ref:video,src:media.src,controls:true,playsInline:true,'aria-label':'作品预览',
                onLoadedMetadata:event=>{if(selected)event.target.currentTime=Math.min(selected.start,event.target.duration);}}):
                h('div',{className:'px-monitor-empty'},h('div',{className:'px-orbit','aria-hidden':true},h('span')),
                  muted(media.error??(mediaUrl?'正在加载视频…':'粗剪做好后就能播放。')))),
            h('div',{className:'px-cut-toolbar'},h('strong',null,'时间线'),
              h('div',{className:'px-actions'},
                checkpoints.rough&&checkpoints.delivery?h(React.Fragment,null,
                  h(Button,{'aria-pressed':displayed===checkpoints.rough,onClick:()=>setStage('rough')},'粗剪'),
                  h(Button,{'aria-pressed':displayed===checkpoints.delivery,onClick:()=>setStage('auto')},'成片')):null,
                selected?h(Button,{tone:'quiet',onClick:()=>setShot(null)},'全片'):null)),
            h('div',{className:'px-timeline','aria-label':'镜头列表'},checkpoints.plan?.shots.map(item=>
              h('button',{key:item.id,type:'button',onClick:()=>select(item),'aria-pressed':shot===item.id,
                className:'px-scene'+(templateShotStatus(checkpoints,item.id)==='已完成'?' done':''),style:{flex:item.end-item.start},
                title:item.title},h('span',null,item.title),h('small',null,`${item.start}–${item.end}s · ${templateShotStatus(checkpoints,item.id)}`)))??
                muted('分镜生成后会在这里显示。'))),
          h('aside',{className:'px-inspector','aria-label':'制作详情'},
            h('div',{className:'px-section-heading'},h('strong',null,selected?'当前镜头':'制作进展'),
              h('div',{className:'px-actions'},
                h(Button,{tone:'quiet','aria-pressed':section==='summary',onClick:()=>setSection('summary')},'概要'),
                h(Button,{tone:'quiet','aria-pressed':section==='evidence',onClick:()=>setSection('evidence')},'证据'))),
            section==='summary'?h(React.Fragment,null,
              selected?h(React.Fragment,null,h('h2',null,selected.title),muted(selected.detail)):h('h2',null,activeProgress(data).phase),
              progressBar(data),recent?muted(recent.text):null,
              Number.isInteger(checkpoints.modelCalls)?muted(`模型调用 · ${checkpoints.modelCalls} / ${3*(2*active.input.duration+2*active.input.shotCount+10)} 次`):null,
              data.audio?muted('配乐 · '+data.audio.name):null,
              active.state==='blocked'&&active.error?errorLine(active.error):null,
              active.state==='review'?h('div',{className:'px-gate'},h('strong',null,'粗剪已就绪'),
                muted('确认构图、节奏和信息顺序后，再开始逐秒制作。')):null,
              h('div',{className:'px-actions', 'aria-busy':busy},commandButton({detail:data,onCommand:command}),
                ['review','queued','running','paused','blocked'].includes(active.state)?
                  h(Button,{tone:'quiet',onClick:()=>{if(window.confirm('取消这次制作？已完成的镜头会保留。'))void command('cancel');}},'取消制作'):null),
              selected&&['review','passed','blocked','paused'].includes(active.state)?
                h('form',{className:'px-revise',onSubmit:e=>{e.preventDefault();void command('revise',{shotId:selected.id,direction:edit});}},
                  h('label',{className:'px-field'},h('strong',null,'只改这一镜'),h('textarea',{
                    'aria-label':'镜头修订要求',value:edit,required:true,maxLength:600,placeholder:'例如：把这一镜的台词再压短一点。',
                    onChange:e=>setEdit(e.target.value)})),muted('修订会创建新版本。其他镜头可复用。'),
                  h(Button,{type:'submit',disabled:busy||!edit.trim()},'生成修订草稿')):null
              ):h(React.Fragment,null,
                rejection?muted(rejection.reason??rejection.detail??rejection.text):null,
                evidenceRows.length?h('ul',{className:'px-evidence-list'},evidenceRows.map(event=>
                  h('li',{key:event.cursor},h('div',null,h('strong',null,phases[event.phase]),muted(event.text)),
                    event.poster?h(Button,{tone:'quiet',onClick:()=>showEvidence(event,setEvidence)},'查看'):null))):
                  selected?shotEvidence.error?errorLine(shotEvidence.error):
                    muted(shotEvidence.data?'这段画面还在制作中。':'加载镜头…'):
                    muted('正在制作第一个镜头…')))),
        h('dialog',{className:'px-modal',ref:modal,onClose:()=>{setEvidence(null);focusAfterModal.current?.focus();}},
          evidence?h(React.Fragment,null,
            h('div',{className:'px-section-heading'},h('h2',null,phases[evidence.phase]??'镜头记录'),
              h(Button,{onClick:()=>modal.current.close()},'关闭')),
            h('img',{src:desktopUrl('/media/'+id+'/'+evidence.poster+'.png'),alt:'镜头预览'}),
            muted(evidence.reason??evidence.text),
            evidence.reviewer?muted('本次修改记录'):null):null));
    }

    const symbols={
      film:'M5 5.5h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM17 10l4-2.5v9L17 14',
      poster:'M6 3.5h12A2.5 2.5 0 0 1 20.5 6v12a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 18V6A2.5 2.5 0 0 1 6 3.5Zm-2.5 13L9 11l4 4 3-3 4.5 4.5M16 8a1.25 1.25 0 1 0-2.5 0 1.25 1.25 0 0 0 2.5 0Z',
      sculpture:'m12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
      music:'M3 10v4m4.5-9v14M12 2v20m4.5-15v10M21 9v6',
      tune:'M3 7h3m4 0h11M3 17h11m4 0h3M8 5a2 2 0 1 1 0 4 2 2 0 1 1 0-4Zm8 10a2 2 0 1 1 0 4 2 2 0 1 1 0-4Z',
      right:'M4 12h16m-7-7 7 7-7 7',back:'M15 5l-7 7 7 7',
      up:'M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
      search:'M17 10.5A6.5 6.5 0 1 1 4 10.5a6.5 6.5 0 1 1 13 0Zm-1.5 4.25L21 20.5',
      more:'M5 12h.1M12 12h.1M19 12h.1',
      undo:'m9 5-6 6 6 6M3 11h10q7 0 7 8',redo:'m15 5 6 6-6 6m6-6H11q-7 0-7 8',
      play:'M7 4.5v15L19.5 12Z',pause:'M7 5h3v14H7ZM14 5h3v14h-3Z',
      next:'M6 5v14l10-7L6 5Zm12 0v14',prev:'M18 5v14L8 12l10-7ZM6 5v14',
      trash:'M3.5 6.5h17M9 6V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M10 10v7m4-7v7',
      pencil:'M15.4 4.6a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5ZM14 6l4 4',
      copy:'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM3 15V5a2 2 0 0 1 2-2h10',
      check:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
      close:'m6 6 12 12M6 18 18 6',down:'m6 9 6 6 6-6',full:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
      sample:'M4 6h16M4 12h14M4 18h9',
      history:'M4 11a8.5 8.5 0 1 1 1.8 6.4M4 5v6h5m3-4v5l3 2',
      export:'M12 15V3m-4.5 4.5L12 3l4.5 4.5M7 10H5.5A1.5 1.5 0 0 0 4 11.5v8A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H17',
      chat:'M8 18.5 4 21v-5a6 6 0 0 1-2-4.5v-2A6.5 6.5 0 0 1 8.5 3h7A6.5 6.5 0 0 1 22 9.5V12a6.5 6.5 0 0 1-6.5 6.5ZM7.5 9h9m-9 4H13',
      download:'M12 3v13m-5-5 5 5 5-5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
      collapse:'m5 15 7-7 7 7',
      forward:'m9 5 7 7-7 7',
    };
    function icon(name,size=17){
      return h('svg',{className:'px-icon',width:size,height:size,viewBox:'0 0 24 24','aria-hidden':true,
        fill:['play','pause'].includes(name)?'currentColor':'none',stroke:'currentColor',
        strokeWidth:name==='more'?3.2:1.65,strokeLinecap:'round',strokeLinejoin:'round'},h('path',{d:symbols[name]}));
    }
    function LibraryIcon({size=16}){
      return h('svg',{className:'px-nav-icon',width:size,height:size,viewBox:'0 0 24 24','aria-hidden':true,
        fill:'none',stroke:'currentColor',strokeWidth:1.6,strokeLinecap:'round',strokeLinejoin:'round'},
        h('path',{d:'M5.5 3.5h13'}),
        h('rect',{x:2.5,y:7,width:19,height:13.5,rx:3}),
        h('path',{d:'M10.3 11.1v5.3l4.6-2.65z'}));
    }
    function Mark(){
      return h('svg',{className:'px-mark',viewBox:'0 0 44 40',fill:'none','aria-hidden':true},
        h('path',{stroke:'currentColor',strokeWidth:5.4,strokeLinecap:'round',
          d:'M17 24 25 10C31-.4 46 7 39 18L31 31C26 39 17.5 35 16 30M27 16l-8 14C13 40.4-2 33 5 22l8-13C18 1 26.5 5 28 10'}));
    }
    const kinds={film:'视频',poster:'图片',sculpture:'3D 动画',music:'音乐'};
    const mediaKind=project=>project.is3D?'sculpture':project.creative?.kind??'film';
    const starters={
      film:'用 Pixeloop 做一支视频，',
      poster:'用 Pixeloop 设计一张海报，',
      sculpture:'用 Pixeloop 做一段 3D 动画，',
      music:'用 Pixeloop 创作一段器乐，',
    };
    const starterExamples={
      film:'闪电只亮了一下，为什么雷声还在滚？做成 15 秒竖屏科普视频，边演示边讲。',
      poster:'山野音乐节，周六 16:00 湖畔草坪，带上野餐垫一起听日落，水彩风格 3:4。',
      sculpture:'8 秒横屏，深蓝背景，左边写 PULSE，右边的金属环跟着电子乐的鼓点收放。不要旁白。',
      music:'雨天咖啡馆的温暖电钢琴，88 BPM，20 秒。',
    };
    const starterHints={
      film:'描述主题或附照片、原声，按镜头修改',
      poster:'输入标题和要点，导出 PNG、SVG 或 PDF',
      sculpture:'金属、玻璃或自建模型，可旋转查看',
      music:'独立器乐，支持试听、分轨和 MIDI',
    };
    function beginCreation(kind){
      const button=creationButton();
      if(!button)return;
      const item={kind,until:Date.now()+12000};
      pendingMoment=null;
      pendingStarter=item;
      setTimeout(()=>{if(pendingStarter===item)pendingStarter=null;},12000);
      button.click();
      window.dispatchEvent(new Event('pixeloop-composer-open'));
    }

    // Replace only untouched text written by this plugin, on an explicit edit.
    function generatedReference(draft){
      if(!draft)return true;
      const work='《[^\\n]+》（工程 [a-f0-9-]{36}）';
      return new RegExp('^请用 Pixeloop 将'+work+'整片按 (?:16:9|9:16|4:5|1:1|3:4) 重新排版。保留全部信息、动作、时长和原声。按画幅调整每个镜头的构图和字号，确保文字和字幕清楚可读，检查成片。$').test(draft)||
        new RegExp('^请用 Pixeloop 继续修改'+work+'(?:，定位到 \\d+(?:\\.\\d+)? 秒)?(?:，保留其余画面和声音。我想改的是|，)$').test(draft);
    }
    function beginRevision(project,time,{sessionId,note,region,onInsert,resume=false}={}){
      const {projectId,versionId,revision}=project;
      const shot=project.production?.aligned&&Number.isFinite(time)?
        project.production.shots?.find(s=>time>=s.from&&time<s.to):null;
      const item={projectId,versionId,revision,time,resume,note,region,onInsert,
        image:shot?.sample?.image,until:Date.now()+12000};
      if(sessionId){
        window.dispatchEvent(new CustomEvent('pixeloop-revise-draft',{detail:{sessionId,item}}));
        return;
      }
      const button=creationButton();
      if(!button)return;
      pendingStarter=null;
      pendingMoment=item;
      setTimeout(()=>{if(pendingMoment===item)pendingMoment=null;},12000);
      button.click();
      window.dispatchEvent(new Event('pixeloop-composer-open'));
    }

    // The host owns the draft, attachments, undo history and send action.
    function CreationStarters({sessionId,useInput,useSession,inputActions}){
      const running=useSession(s=>!!s?.running&&!s.subagent);
      const blank=useSession(s=>s?.blank&&!s.running&&!s.promptAttempted&&!s.subagent);
      const draft=useInput(s=>s.draft??'');
      const rev=useInput(s=>s.draftRev);
      const available=useInput(s=>s.phase==='plain'&&!s.occurrences?.length);
      const [reference,setReference]=useState(null);
      const [offer,setOffer]=useState(null);
      const row=useRef(null),current=useRef(null),pending=useRef(null);
      const selected=Object.keys(starters).find(key=>starters[key]===draft);
      const prefix=reference&&[reference.part,reference.whole].find(p=>p&&draft.startsWith(p));
      current.current={sessionId,draft,rev,available,selected,prefix,running};
      function insert(text,end){
        const input=current.current;
        if(!input.available||input.sessionId!==sessionId)return false;
        const span=inputActions.captureInsertion?.();
        if(span&&span.draftRev!==input.rev)return false;
        const editor=row.current?.closest('[data-composer-seat]')?.querySelector('[contenteditable="true"],textarea');
        if(!editor?.getClientRects().length)return false;
        editor.focus({preventScroll:true});
        if(span&&inputActions.insertText)inputActions.insertText(text,{...span,start:0,end});
        else inputActions.setDraft(text+input.draft.slice(end));
        return true;
      }
      function attach(ref){
        const live=current.current;
        const replace=live.selected||generatedReference(live.draft)?live.draft.length:live.prefix?.length??0;
        const note=ref.note?'\n'+ref.note+'\n':'';
        const area=ref.region?('画面区域 '+JSON.stringify(ref.region)+'，'):'';
        if(!insert((ref.part||ref.whole)+area+note,replace))return;
        setReference(ref);setOffer(null);ref.onInsert?.();
      }
      useEffect(()=>{
        if(!sessionId)return;
        function request(item,explicit=false){
          const snapshot=current.current;
          pending.current?.abort();
          if(!snapshot.available||!explicit&&!(generatedReference(snapshot.draft)||snapshot.selected||
              snapshot.prefix&&snapshot.draft===snapshot.prefix)){
            setOffer({item});return;
          }
          const controller=new AbortController();
          pending.current=controller;
          setOffer({loading:true});
          send('/api/compositions/'+item.projectId+'/revision-draft',{signal:controller.signal,data:{
            session:sessionId,versionId:item.versionId,revision:item.revision,time:item.time,resume:item.resume,inProgress:snapshot.running,
          }}).then(data=>{
            if(controller.signal.aborted)return;
            const ref={...item,...data};
            const live=current.current;
            setOffer({ref});
            if(live.rev===snapshot.rev&&live.draft===snapshot.draft&&live.available)
              attach(ref);
          }).catch(e=>{if(!controller.signal.aborted)setOffer({error:e.message,item});});
        }
        const receive=({detail})=>{if(detail?.sessionId===sessionId&&detail.item)request(detail.item,detail.explicit);};
        window.addEventListener('pixeloop-revise-draft',receive);
        // The host may reuse a blank composer, and an occluded window can stop painting.
        // Wait for the actual input to mount, independently of animation frames.
        let timer;
        function takeDraft(){
          const item=pendingMoment??pendingStarter;
          if(!blank||!item||item.until<Date.now())return;
          const seat=row.current?.closest('[data-composer-seat]');
          const editor=seat?.querySelector('[contenteditable="true"],textarea');
          if(!editor?.getClientRects().length){
            timer=setTimeout(takeDraft,80);
            return;
          }
          if(item===pendingMoment){
            pendingMoment=null;
            request(item);
            return;
          }
          pendingStarter=null;
          const live=current.current;
          if(live.available&&!live.draft&&starters[item.kind])insert(starters[item.kind],0);
        }
        function scheduleDraft(){
          clearTimeout(timer);
          if(blank&&(pendingMoment||pendingStarter))timer=setTimeout(takeDraft,0);
        }
        window.addEventListener('pixeloop-composer-open',scheduleDraft);
        scheduleDraft();
        return ()=>{
          clearTimeout(timer);
          window.removeEventListener('pixeloop-composer-open',scheduleDraft);
          window.removeEventListener('pixeloop-revise-draft',receive);
          pending.current?.abort();
        };
      },[sessionId,blank]);
      useEffect(()=>{
        if(reference&&!prefix)setReference(null);
      },[reference,prefix]);
      if(offer||prefix){
        const local=prefix&&prefix===reference.part;
        const candidate=offer?.item??offer?.ref;
        const requestInsert=()=>window.dispatchEvent(new CustomEvent('pixeloop-revise-draft',{detail:{sessionId,item:candidate,explicit:true}}));
        const action=(text,fn,disabled=false)=>h('button',{type:'button',disabled,onMouseDown:e=>e.preventDefault(),onClick:fn},text);
        return h('div',{ref:row,className:'px-starters px-keep-draft',role:'group','aria-label':'修改作品'},
          offer?.loading?h('span',{role:'status'},'正在定位作品…'):
          offer?.error?h(React.Fragment,null,errorLine(offer.error),
            action('重试',()=>window.dispatchEvent(new CustomEvent('pixeloop-revise-draft',{detail:{sessionId,item:offer.item}})))):
          candidate?h(React.Fragment,null,h('span',null,available?'已保留草稿':'请先完成当前输入'),
            action(candidate.resume?'插入续作请求':candidate.time!=null?'插入当前片段':'插入作品信息',
              offer.ref?()=>attach(offer.ref):requestInsert,!available)):
          h(React.Fragment,null,
            local&&reference.image?h('img',{src:desktopUrl('/api/compositions/'+reference.projectId+'/evidence/'+reference.versionId+'/'+reference.image),
              alt:'',onError:e=>{e.currentTarget.hidden=true;}}):null,
            h('span',null,reference.resume?'发送后继续制作':draft===prefix?'写下想改的内容，再发送':'发送后使用模型额度'),
            reference.part?action(local?(reference.kind==='music'?'改整首':'改整片'):'回到 '+clock(reference.time),
              ()=>insert(local?reference.whole:reference.part,prefix.length),!available):null),
          !offer?.loading?h('button',{type:'button',title:'移除作品引用','aria-label':'移除作品引用',disabled:!offer&&!available,
            onClick:()=>{if(offer)setOffer(null);else if(insert('',prefix.length))setReference(null);}},icon('close',14)):null);
      }
      if(!blank)return running?h(ChatProgress,{sessionId}):null;
      // Retain the row height as the first character is typed so the caret stays put.
      const hidden=!available||!!(draft&&!selected);
      function choose(button,key){
        if(hidden)return;
        const editor=button.closest('[data-composer-seat]')?.querySelector('[contenteditable="true"], textarea');
        editor?.focus({preventScroll:true});
        insert(selected===key?'':starters[key],draft.length);
      }
      function fillExample(button,key){
        if(hidden||!starterExamples[key])return;
        const editor=button.closest('[data-composer-seat]')?.querySelector('[contenteditable="true"], textarea');
        editor?.focus({preventScroll:true});
        insert(starters[key]+starterExamples[key],draft.length);
      }
      return h('div',{ref:row,className:'px-starters',role:'group','aria-label':'Pixeloop 创作类型','aria-hidden':hidden},
        h('span',{className:'px-starters-brand'},h(Mark),'Pixeloop'),
        Object.entries(kinds).map(([key,label])=>h('button',{key,type:'button',
          title:selected===key?'取消选择':'在对话中填入“'+starters[key]+'”','aria-pressed':selected===key,
          onMouseDown:e=>e.preventDefault(),onClick:e=>choose(e.currentTarget,key)},icon(key,16),label)),
        selected?h('button',{type:'button',className:'px-starter-example',
          title:'填入一段可直接修改的示例描述（发送前不会调用模型）',
          onMouseDown:e=>e.preventDefault(),onClick:e=>fillExample(e.currentTarget,selected)},'试试示例'):null);
    }

    const choices=values=>Object.entries(values).map(([id,label])=>h('option',{key:id,value:id},label));
    // Only a finished file may play on hover. No draft scripts or render jobs.
    function LibraryCover({project,kind}){
      const [hover,setHover]=useState(false);
      const [preview,setPreview]=useState(null);
      const [playing,setPlaying]=useState(false);
      const movie=project.status==='passed'&&['film','sculpture'].includes(kind)&&project.deliveryId;
      useEffect(()=>{
        if(!hover||!movie||!matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches)return;
        const stop=()=>{setPreview(null);setPlaying(false);};
        const timer=setTimeout(()=>{if(!document.hidden)setPreview(movie);},450);
        const hide=()=>{if(document.hidden){clearTimeout(timer);stop();}};
        document.addEventListener('visibilitychange',hide);
        return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',hide);stop();};
      },[hover,movie]);
      return h('div',{className:'px-hover-cover',onPointerEnter:e=>{if(e.pointerType==='mouse')setHover(true);},
        onPointerLeave:()=>setHover(false),onPointerCancel:()=>setHover(false)},
        h(WorkCover,{project,kind}),
        movie&&preview===movie?h('video',{key:movie,muted:true,playsInline:true,'aria-hidden':true,tabIndex:-1,
          src:desktopUrl('/api/compositions/'+project.projectId+'/exports/'+movie),
          style:{opacity:playing?1:0},onPlaying:()=>setPlaying(true),onError:()=>setPreview(null),
          onLoadedMetadata:e=>{
            const el=e.currentTarget;
            if(Number.isFinite(el.duration))el.currentTime=Math.min(el.duration*.7,Math.max(0,(project.thumbnail?.time??0)-.5));
            el.play().catch(()=>setPlaying(false));
          },onEnded:()=>setPlaying(false)}):null);
    }

    function WorkCover({project,kind}){
      const api='/api/compositions/'+project.projectId;
      const poster=kind==='poster';
      const image=poster&&project.versionId?'/delivery/'+project.versionId+'/poster-svg':
        project.thumbnail&&project.thumbnail.versionId===project.versionId?'/evidence/'+project.versionId+'/'+project.thumbnail.image:
        project.status==='passed'&&project.versionId&&kind!=='music'?'/delivery/'+project.versionId+'/poster':null;
      const [failed,setFailed]=useState(null);
      const fallback=project.status==='passed'&&project.deliveryId&&kind!=='music'?'/delivery/'+project.versionId+'/poster':null;
      const src=image===failed?fallback:image;
      // Use saved text, never a background render or authored script, for
      // works that have no verified thumbnail yet.
      if((!src||src===failed)&&kind==='film'&&project.cover?.title){
        const {brand,title,accent}=project.cover;
        const color=/^#[a-f0-9]{6}$/i.test(accent)?accent:'#a8cfff';
        return h('div',{className:'px-draft-cover','aria-hidden':true,style:{'--cover-color':color}},
          brand&&brand!==title?h('span',null,brand):null,h('strong',null,title));
      }
      if(!src||src===failed)return h(Cover,{project});
      return h('img',{alt:poster?'海报缩略图':'',loading:'lazy',decoding:'async',style:poster?{objectFit:'contain'}:undefined,
        src:desktopUrl(api+src),onError:()=>setFailed(src)});
    }

    // A single static drawing per cover. No project scripts run in the library.
    function Cover({project}){
      const kind=mediaKind(project);
      const audio=kind==='music';
      const seed=Number.parseInt(project.projectId.slice(0,6),16)||0;
      const canvas=useRef(null);
      useLayoutEffect(()=>{
        const ctx=canvas.current.getContext('2d');
        if(!ctx)return;
        const gradient=ctx.createLinearGradient(0,0,600,330);
        const hue=audio?14+seed%26:kind==='sculpture'?239+seed%40:175+seed%86;
        const palette=[0,1,2,3].map(i=>'hsl('+(hue+[-18,0,13,-5][i])+' '+
          (audio?[23,40,51,31]:[25,34,41,30])[i]+'% '+[13,38,71,23][i]+'%)');
        palette.forEach((c,i)=>gradient.addColorStop(i/3,c));
        ctx.fillStyle=gradient;ctx.fillRect(0,0,600,338);
        ctx.lineWidth=1.5;
        for(let i=0;i<145;i++){
          const p=i/144,offset=Math.sin(p*Math.PI);
          ctx.strokeStyle='rgba(255,255,252,'+(.06+.5*offset**6)+')';
          ctx.beginPath();
          if(audio){
            ctx.moveTo(-20,125+p*70);
            ctx.bezierCurveTo(170,50-120*p,125+185*p,490-240*p,380,135+90*Math.cos(p*4+seed%4));
            ctx.bezierCurveTo(475,-90+p*415,530,195,630,90+50*p);
          }else{
            ctx.ellipse(275+seed%56,165,82+p*(90+seed%34),26+p*(34+seed%47),(seed%23)*.13+p*(1.65+(seed%32)/21),0,2*Math.PI);
          }
          ctx.stroke();
        }
      },[seed,kind]);
      return h('canvas',{ref:canvas,className:'px-cover-art',width:600,height:338,'aria-hidden':true});
    }

    function Works({items,compositions,open,openComposition,problem,refresh,libraryView}){
      const [query,setQuery]=useState(libraryView.current.query);
      const [filter,setFilter]=useState(libraryView.current.filter);
      const works=useRef(null);
      useLayoutEffect(()=>{
        const scroller=works.current.closest('.px-scroll');
        const {scrollTop,focus}=libraryView.current;
        scroller.scrollTop=scrollTop;
        if(focus){
          const button=[...works.current.querySelectorAll('[data-work-id]')].find(el=>el.dataset.workId===focus);
          button?.focus({preventScroll:true});
          button?.scrollIntoView({block:'nearest'});
        }
        return ()=>{libraryView.current.scrollTop=scroller.scrollTop;};
      },[]);
      const [busyId,setBusyId]=useState('');
      const [actionError,setActionError]=useState('');
      const picker=useRef(null),request=useRef(null);
      const [reading,setReading]=useState('');
      const [untrusted,setUntrusted]=useState(null);
      useEffect(()=>()=>request.current?.abort(),[]);
      async function importFile(file,approved){
        if(request.current||(!file&&!approved))return;
        const controller=request.current=new AbortController();
        const signal=controller.signal;
        setActionError('');setReading('正在读取…');
        try{
          let data=approved;
          if(!data){
            if(!/\.(md|txt|srt|html?|json)$/i.test(file.name))
              throw new Error('这里可以导入文字剧本、SRT 字幕、网页动画和 Pixeloop 模板。图片、音乐或视频素材请在「新创作」里添加。');
            if(file.size>256*1024)throw new Error('文件过大，请选择小于 256 KB 的文件。');
            data={kind:'auto',filename:file.name,content:await file.text()};
            const probe={...data,previewOnly:true};
            if(new Blob([JSON.stringify(probe)]).size>256*1024)throw new Error('文件内容太多，请拆成较小的文件再导入。');
            const summary=await send('/api/compositions/import',{data:probe,signal});
            if(summary.executable){
              setUntrusted(data);
              return;
            }
          }
          setReading('正在导入…');
          const result=await send('/api/compositions/import',{data,signal});
          if(!signal.aborted){setUntrusted(null);refresh();openComposition(result.projectId);}
        }catch(err){if(!signal.aborted)setActionError(err.message);}
        finally{request.current=null;if(!signal.aborted)setReading('');}
      }
      const [editing,setEditing]=useState(null);
      const [searching,setSearching]=useState(libraryView.current.searching);
      useLayoutEffect(()=>{
        Object.assign(libraryView.current,{query,filter,searching});
      },[query,filter,searching]);
      function closeMenu(){setEditing(null);setActionError('');}
      useEffect(()=>{
        if(editing?.mode!=='menu')return;
        const outside=e=>{if(!e.target.closest?.('.px-card-options,.px-media-actions'))closeMenu();};
        document.addEventListener('pointerdown',outside);
        return ()=>document.removeEventListener('pointerdown',outside);
      },[editing]);
      const community=useResource('/api/community-templates',0);
      const env=useResource('/api/environment',0);
      const [rechecking,setRechecking]=useState(false);
      async function recheckEnv(){
        if(rechecking)return;
        setRechecking(true);setActionError('');
        try{
          const next=await send('/api/environment',{recheck:'1'});
          env.setData(()=>next);
        }catch(err){setActionError(err.message);}
        finally{setRechecking(false);}
      }
      const total=compositions.length+items.length;
      const visibleKinds=Object.fromEntries(Object.entries(kinds).filter(([kind])=>compositions.some(p=>mediaKind(p)===kind)));
      if(items.length)visibleKinds.jobs='其他任务';
      useEffect(()=>{
        if(problem)return;
        if(filter!=='all'&&!Object.hasOwn(visibleKinds,filter))setFilter('all');
        if(!total){setSearching(false);setQuery('');}
      },[filter,total,items,compositions,problem]);
      const q=query.trim().toLowerCase();
      const matchText=(...fields)=>!q||fields.some(f=>typeof f==='string'&&f.toLowerCase().includes(q));
      const filteredNative=(filter==='jobs'?[]:compositions).filter(project=>{
        if(!matchText(project.title,project.cover?.title,project.cover?.brand,project.summary,project.templateName,project.statusLabel,kinds[mediaKind(project)]))return false;
        if(Object.hasOwn(kinds,filter))return mediaKind(project)===filter;
        if(filter==='ready')return project.status==='passed';
        if(filter==='active')return ['running','editing','review','blocked'].includes(project.status);
        return true;
      });
      const filteredJobs=(Object.hasOwn(kinds,filter)?[]:items).filter(job=>{
        if(!matchText(job.input?.title,job.input?.brief,STATUS[job.state]))return false;
        if(filter==='ready')return job.state==='passed';
        if(filter==='active')return ['queued','running','review','paused','blocked'].includes(job.state);
        return true;
      });
      async function remixCommunity(tpl){
        if(busyId)return;
        setBusyId(tpl.id);setActionError('');
        try{
          const res=await send('/api/compositions/import',{data:{kind:'template',content:JSON.stringify(tpl)}});
          refresh();
          if(res?.projectId)openComposition(res.projectId);
        }catch(err){setActionError(err.message);}
        finally{setBusyId('');}
      }
      async function quickAction(event,project,kind){
        event.stopPropagation();
        if(busyId)return;
        setActionError('');
        const payload=kind==='duplicate'?{versionId:project.versionId,expectedTitle:project.title}:{
          versionId:editing.versionId,expectedTitle:editing.originalTitle,
          ...(kind==='rename'&&{title:editing.title.trim()}),
        };
        if(kind==='rename'&&(!payload.title||payload.title===project.title)){setEditing(null);return;}
        setBusyId(project.projectId);
        try{
          const res=await send(`/api/compositions/${project.projectId}/${kind}`,{data:payload});
          setEditing(null);refresh();
          if(kind==='duplicate'&&res?.projectId)openComposition(res.projectId);
        }catch(err){setActionError(err.message);}
        finally{setBusyId('');}
      }
      const communityList=community.data?.templates??[];
      return h('div',{ref:works,className:'px-works'},
        h('div',{className:'px-works-head'},
          h('h1',null,'我的作品'),
          Object.keys(visibleKinds).length>1||filter!=='all'?h('label',{className:'px-filter-select'},h('select',{'aria-label':'筛选作品',value:filter,onChange:e=>setFilter(e.target.value)},
            choices({all:'全部',...visibleKinds})),icon('down',13)):null,
          h('div',{className:'px-actions'},
            total&&searching?h('input',{className:'px-search',type:'search',autoFocus:true,value:query,placeholder:'搜索作品',
              'aria-label':'搜索作品',onChange:e=>setQuery(e.target.value),onKeyDown:e=>{if(e.key==='Escape'){setQuery('');setSearching(false);}}}):null,
            total>1||searching?h(Button,{tone:'quiet','aria-label':searching?'关闭搜索':'搜索作品',title:'搜索作品','aria-expanded':searching,
              onClick:()=>{setQuery('');setSearching(v=>!v);}},icon(searching?'close':'search',18)):null,
            h('input',{ref:picker,hidden:true,type:'file',accept:'.txt,.md,.srt,.html,.htm,.json','aria-label':'选择剧本、字幕、网页动画或模板',
              onChange:e=>{const file=e.target.files?.[0];e.target.value='';void importFile(file);}}),
            h(Button,{tone:'quiet',disabled:!!reading||!!untrusted,title:'导入剧本、SRT 字幕、网页动画或 Pixeloop 模板',
              onClick:()=>picker.current?.click()},icon('up',16),reading||'导入文件'))),
        env.data?.ready===false&&env.data.missing?.length?h('section',{className:'px-env-notice',role:'status','aria-label':'本地导出工具提示'},
          h('div',null,
            h('strong',null,'本机还缺少导出工具：'+env.data.missing.map(item=>item.label).join('、')),
            env.data.missing.map(item=>muted(item.label+' · '+item.fix))),
          h(Button,{tone:'quiet',disabled:rechecking,onClick:recheckEnv},rechecking?'检查中…':'重新检查')):null,
        untrusted?h('section',{className:'px-import-check',role:'alert'},
          h('div',null,h('strong',null,untrusted.filename),muted('打开作品时会运行文件里的网页代码。请确认你信任文件来源。')),
          h('div',{className:'px-actions'},h(Button,{tone:'quiet',disabled:!!reading,autoFocus:true,onClick:()=>{
            setUntrusted(null);setActionError('');
          }},'取消'),h(Button,{tone:'primary',disabled:!!reading,onClick:()=>importFile(null,untrusted)},'信任并导入'))):null,
        communityList.length?h('details',{className:'px-native-review',style:{marginBottom:'14px'}},
          h('summary',null,`我的模板（${communityList.length}）`),
          h('div',{className:'px-block-grid'},communityList.map(tpl=>
            h('button',{key:tpl.id,type:'button',className:'px-block-tile',disabled:busyId===tpl.id,onClick:()=>remixCommunity(tpl)},
              h('strong',null,tpl.name),h('span',null,tpl.description??'一键复用为新工程'))))):null,
        errorLine(problem||(!editing&&actionError)),
        problem?h(Button,{onClick:refresh},'重试'):null,
        filteredNative.length||filteredJobs.length?h('div',{className:'px-works-grid'},
          filteredNative.map(project=>{
            if(project.unavailable){
              const id=project.deliveryId||project.previewFileId;
              return h('article',{key:project.projectId,className:'px-media-card px-unavailable'},
                h('strong',null,project.title),muted('暂时无法打开，原文件已保留'),
                h('div',{className:'px-actions'},
                  h(Button,{tone:'quiet',onClick:refresh},'重新读取'),
                  id?h(ExportFile,{quiet:true,name:movieName(project,project.deliveryId?'':'-预览版'),
                    url:desktopUrl('/api/compositions/'+project.projectId+'/exports/'+id)},
                    icon('download',16),project.deliveryId?'下载视频':'下载预览版'):null));
            }
            const kind=mediaKind(project);
            const spec=[kinds[kind],kind==='poster'?project.creative?.aspectRatio:project.duration?clock(Math.ceil(project.duration)):null].filter(Boolean).join(' · ');
            const preview=project.status==='review'&&!project.needsInput;
            const exporting=project.status==='running'&&project.progress?.total>0;
            const sub=[project.updated?relativeTime(project.updated):null,project.status==='passed'?'可下载':
              exporting?Math.min(99,Math.floor(project.progress.frames/project.progress.total*100))+'%':
              preview?'可预览':null].filter(Boolean).join(' · ');
            const menu=editing?.id===project.projectId?editing:null;
            const select=mode=>{setActionError('');setEditing({id:project.projectId,mode,title:project.title,originalTitle:project.title,versionId:project.versionId});};
            return h('article',{key:project.projectId,className:'px-media-card'},
              h('button',{type:'button',className:'px-media-open','data-work-id':project.projectId,title:project.title,onClick:()=>openComposition(project.projectId)},
                h('div',{className:'px-media-cover'},
                  h(LibraryCover,{project,kind}),
                  exporting?h('progress',{className:'px-cover-progress','aria-label':'视频导出进度',
                    value:project.progress.frames,max:project.progress.total}):null,
                  preview||['editing','passed'].includes(project.status)?null:
                    h('span',{className:'px-status px-media-badge','data-state':project.status},project.statusLabel),
                  h('span',{className:'px-media-spec'},icon(kind,13),spec)),
                h('div',{className:'px-media-meta'},h('strong',null,project.title),muted(sub||project.summary))),
              h('button',{type:'button',className:'px-card-options','aria-label':project.title+'的更多操作',title:'更多操作',
                'aria-expanded':!!menu,onClick:()=>menu?closeMenu():select('menu')},icon('more')),
              menu?.mode==='history'?h(WorkHistory,{project,close:closeMenu,done:()=>{
                closeMenu();refresh();openComposition(project.projectId);
              }}):
              menu?.mode==='rename'?h(Sheet,{label:'重命名',close:closeMenu,busy:busyId},
                h('form',{onSubmit:e=>{e.preventDefault();quickAction(e,project,'rename');}},
                  h('input',{'aria-label':'新的作品名称',maxLength:100,value:menu.title,
                    onChange:e=>setEditing({...menu,title:e.target.value})}),
                  errorLine(actionError),
                  h('div',{className:'px-sheet-actions'},
                    h(Button,{tone:'quiet',disabled:!!busyId,onClick:closeMenu},'取消'),
                    h(Button,{type:'submit',tone:'primary',disabled:!!busyId||!menu.title.trim()||menu.title.trim()===project.title},busyId?'保存中…':'保存')))):
              menu?.mode==='delete'?h(Sheet,{label:'删除作品？',busy:busyId,close:closeMenu},
                h('p',null,'《'+menu.originalTitle+'》和所有历史版本将被永久删除。'),
                errorLine(actionError),
                h('div',{className:'px-sheet-actions'},
                  h(Button,{disabled:!!busyId,onClick:closeMenu,'data-default':true},'取消'),
                  h(Button,{tone:'px-destructive',disabled:!!busyId,onClick:e=>quickAction(e,project,'delete')},busyId?'删除中…':'确认删除'))):
              menu?h(CardMenu,{close:closeMenu},
                project.versionId&&kind==='poster'?h(ExportFile,{quiet:true,name:project.title+'.png',
                  url:()=>posterFile('/api/compositions/'+project.projectId,project.versionId)},icon('download',16),'下载图片'):
                project.versionId&&kind==='music'?h(ExportFile,{quiet:true,name:project.title+'.wav',
                  url:desktopUrl('/api/compositions/'+project.projectId+'/delivery/'+project.versionId+'/music-wav')},icon('download',16),'下载音乐'):
                project.status==='passed'&&project.deliveryId?h(ExportFile,{quiet:true,
                  url:desktopUrl('/api/compositions/'+project.projectId+'/exports/'+project.deliveryId),name:movieName(project)},icon('download',16),'下载视频'):
                null,
                project.previewFileId?h(ExportFile,{quiet:true,
                  url:desktopUrl('/api/compositions/'+project.projectId+'/exports/'+project.previewFileId),name:movieName(project,'-预览版')},icon('download',16),'下载预览版'):null,
                !project.deliveryId&&project.previousDeliveryId?h(ExportFile,{quiet:true,
                  url:desktopUrl('/api/compositions/'+project.projectId+'/exports/'+project.previousDeliveryId),name:movieName({...project,edition:project.previousEdition},'-上次导出')},
                  icon('download',16),'下载上次导出的视频'):null,
                h(Button,{tone:'quiet',onClick:()=>select('rename')},icon('pencil',16),'改名'),
                h(Button,{tone:'quiet',disabled:!!busyId,onClick:e=>quickAction(e,project,'duplicate')},icon('copy',16),busyId===project.projectId?'复制中…':'复制'),
                project.versionCount>1?h(Button,{tone:'quiet',onClick:()=>select('history')},icon('history',16),'历史版本'):null,
                h(Button,{tone:'quiet px-danger-btn',disabled:!!busyId,onClick:()=>select('delete')},icon('trash',16),'删除'),
                errorLine(actionError)):null);
          }),
          filteredJobs.map(job=>h('article',{key:job.id,className:'px-media-card'},
            h('button',{type:'button',className:'px-media-open','data-work-id':job.id,onClick:()=>open(job.id)},
              h('div',{className:'px-media-cover'},
                h('div',{className:'px-media-cover-empty','aria-hidden':'true'},h('span',null,Array.from(job.input.title)[0]??'T')),
                h('span',{className:'px-status px-media-badge','data-state':job.state},STATUS[job.state]??job.state),
                h('span',{className:'px-media-spec'},`${job.input.duration}s · ${job.input.resolution??'432p'}`)),
              h('div',{className:'px-media-meta'},
                h('strong',null,job.input.title),
                muted(job.parent_id?'修订版本':'模板任务')))))):
        !problem&&!untrusted?total?h('div',{className:'px-library-empty',role:'status'},
          icon('search',24),h('strong',null,query?'没有找到相关作品':'这个分类还没有作品'),
          h(Button,{tone:'quiet',onClick:()=>{setQuery('');setSearching(false);setFilter('all');}},'查看全部作品')):
          h('div',{className:'px-library-empty'},h(LibraryIcon,{size:32}),h('strong',null,'还没有作品'),
            muted(creationButton()?'选一种类型去「新创作」，或点右上角导入剧本、SRT 字幕和模板':'在「新创作」里描述想做的视频、图片、3D 动画或音乐，或点右上角导入文件'),
            creationButton()?h('div',{className:'px-empty-starters',role:'group','aria-label':'快速开始创作'},
              Object.entries(kinds).map(([key,label])=>h('button',{key,type:'button',className:'px-empty-card',
                title:'前往「新创作」并填入“'+starters[key]+'”',onClick:()=>beginCreation(key)},
                h('span',{className:'px-empty-card-head'},icon(key,16),h('strong',null,label)),
                h('small',null,starterHints[key])))):null):null);
    }

    function NativeProject({id}){
      const resource=useResource('/api/compositions/'+id,1800,{
        nextInterval:d=>d?.export?.state==='running'?1200:d?.deliveries?.[0]?.versionId===d?.versionId?8000:3000,
      });
      return resource.data?h(NativePlayer,{project:resource.data,refresh:resource.refresh,offline:resource.error}):
        h('div',{className:'px-center'},resource.error?h(React.Fragment,null,errorLine(resource.error),
          h(Button,{onClick:resource.refresh},'重试')):muted('读取工程…'));
    }

    function Sheet({label,close,busy,children}){
      const modal=useRef(null);
      const titleId=useId();
      useLayoutEffect(()=>{
        const el=modal.current;
        const trigger=el.closest('.px-media-card')?.querySelector('.px-card-options')??document.activeElement;
        el.showModal();
        const first=el.querySelector('input, [data-default]');
        first?.focus();
        if(first?.tagName==='INPUT')first.select();
        return ()=>{el.close();trigger?.focus?.({preventScroll:true});};
      },[]);
      return h('dialog',{ref:modal,className:'px-sheet','aria-labelledby':titleId,'aria-busy':!!busy,
        onCancel:e=>{e.preventDefault();if(!busy)close();},
        onClick:e=>{if(e.target===e.currentTarget&&!busy)close();}},
        h('div',{className:'px-sheet-inner'},
          h('h2',{id:titleId},label),children));
    }

    function WorkHistory({project,close,done}){
      const api='/api/compositions/'+project.projectId;
      const resource=useResource(api,0);
      const [restoring,setRestoring]=useState('');
      const [error,setError]=useState('');
      const record=resource.data;
      async function restore(targetVersionId){
        if(restoring)return;
        setRestoring(targetVersionId);setError('');
        try{
          await send(api+'/restore',{data:{revision:record.revision,versionId:record.versionId,targetVersionId}});
          done();
        }catch(e){setError(e.message);setRestoring('');resource.refresh();}
      }
      return h(Sheet,{label:'历史版本',close,busy:restoring},
        h('p',{className:'px-muted'},project.title),
        errorLine(error||resource.error),
        resource.error?h(Button,{onClick:resource.refresh},'重试'):
        !record?h('span',{role:'status'},'正在读取版本…'):
        record.history?.length>1?h('ul',{className:'px-history-list'},record.history.map(item=>
          h('li',{key:item.versionId},
            h('div',null,h('strong',null,item.summary||(item.current?'当前版本':'历史版本')),
              item.at?muted(new Date(item.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})):null),
            item.current?muted('当前'):h(Button,{disabled:!!restoring,onClick:()=>restore(item.versionId)},
              restoring===item.versionId?'恢复中…':'恢复此版')))):muted('只有当前版本'),
        h('div',{className:'px-sheet-actions'},
          record?.history?.length>1?muted('恢复后仍保留其他版本'):null,
          h(Button,{disabled:!!restoring,onClick:close,'data-default':true},'关闭')));
    }

    function CardMenu({children,close}){
      const ref=useRef(null);
      useLayoutEffect(()=>{
        const menu=ref.current;
        const button=menu.previousElementSibling;
        const scroller=menu.closest('.px-scroll');
        const place=()=>{
          const anchor=button.getBoundingClientRect(),box=scroller.getBoundingClientRect();
          const top=Math.max(8,box.top+8),bottom=Math.min(window.innerHeight,box.bottom)-8;
          const room=bottom-anchor.bottom;
          menu.style.left=Math.max(8,anchor.right-menu.offsetWidth)+'px';
          menu.style.top=Math.max(top,Math.min(bottom-menu.offsetHeight,room>=menu.offsetHeight+4?
            anchor.bottom+4:anchor.top-menu.offsetHeight-4))+'px';
        };
        menu.showPopover();place();
        menu.querySelector('button')?.focus({preventScroll:true});
        const observer=new ResizeObserver(place);
        observer.observe(menu);observer.observe(scroller);
        const cancel=event=>{
          if(event.key!=='Escape')return;
          event.preventDefault();event.stopPropagation();
          button.focus({preventScroll:true});close();
        };
        document.addEventListener('keydown',cancel,true);
        scroller.addEventListener('scroll',place);
        return ()=>{
          document.removeEventListener('keydown',cancel,true);
          scroller.removeEventListener('scroll',place);observer.disconnect();
          if(menu.matches(':popover-open'))menu.hidePopover();
        };
      },[]);
      return h('div',{ref,popover:'manual',className:'px-media-actions',role:'group','aria-label':'作品操作',
        onBlur:e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget)&&e.relatedTarget!==e.currentTarget.previousElementSibling)close();},
        onKeyDown:e=>{
          if(!['ArrowUp','ArrowDown'].includes(e.key))return;
          const list=[...e.currentTarget.querySelectorAll('button:not(:disabled)')];
          e.preventDefault();
          list[(list.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)+list.length)%list.length]?.focus();
        }},children);
    }

    function issueClips(issues,duration){
      const rows=[],captions=new Map();
      for(const issue of issues??[]){
        if(issue.kind==='caption'&&issue.detail&&Number.isFinite(issue.from)&&Number.isFinite(issue.to)&&
            issue.to<=duration&&issue.to-issue.from<=12){
          const key=JSON.stringify([issue.from,issue.to,issue.detail]);
          const row=captions.get(key);
          if(row)row.samples++;
          else{
            const group={from:issue.from,to:issue.to,reason:issue.detail,samples:1};
            captions.set(key,group);
            rows.push(group);
          }
        }else{
          const bounded=Number.isFinite(issue.from)&&issue.from>=0&&issue.to>issue.from&&issue.to<=duration&&issue.to-issue.from<=12;
          rows.push({reason:issue.reason,...(bounded?{from:issue.from,to:issue.to}:
            Number.isFinite(issue.at)&&duration>=1&&{from:Math.max(0,issue.at-.5),to:Math.min(duration,issue.at+.6)})});
        }
      }
      return rows;
    }

    // Show the subject after the incoming transition. Shift-click retains frame-accurate entry.
    const focusTime=(start,length,fps)=>start+Math.round(Math.min(.8,length*.35)*fps)/fps;
    function Timeline({project,api,playTime,duration,fps,seek,waveform,disabled=false,music=false}){
      const rail=useRef(null);
      const names=new Set(),repeated=new Set();
      for(const scene of project.scenes??[]){
        if(names.has(scene.title))repeated.add(scene.title);
        names.add(scene.title);
      }
      // A continuous demonstration often shares one on-screen title. Match
      // the subject by scene identity so a reorder cannot swap clip names.
      const plan=new Map();
      if(Array.isArray(project.director?.shots)){
        for(const shot of project.director.shots)if(shot?.sceneId)plan.set(shot.sceneId,shot);
      }
      function clipName(scene){
        if(scene.title&&!repeated.has(scene.title))return scene.title;
        const line=scene.lines?.find(v=>v&&v!==scene.title);
        if(line)return line;
        const shot=plan.get(scene.id);
        const usable=shot&&shot.layout===scene.layout;
        return [scene.adcta?.button,usable&&shot.focus,usable&&shot.action]
          .find(v=>typeof v==='string'&&v.trim()&&v!==scene.title);
      }
      const shots=music?[]:project.scenes?.length?project.scenes.map(s=>({
        id:s.id,title:clipName(s),
        from:s.startFrame/fps,to:s.endFrame/fps,
      })):(project.production?.shots??[]);
      const current=Math.max(0,shots.findLastIndex(s=>playTime>=s.from-1e-6));
      const samples=project.production?.aligned?project.production.shots:[];
      const changes=project.production?.changes??[];
      useLayoutEffect(()=>{
        const row=rail.current,clip=row?.children[current];
        if(!clip)return;
        const x=clip.offsetLeft;
        if(x<row.scrollLeft||x+clip.offsetWidth>row.scrollLeft+row.clientWidth)
          row.scrollLeft=Math.max(0,x-(row.clientWidth-clip.offsetWidth)/2);
      },[current]);
      const peaks=waveform.data?.hasAudio?waveform.data.peaks:null;
      const percent=Math.max(0,Math.min(100,playTime/Math.max(.001,duration)*100));
      const film=!music&&project.deliveries?.find(item=>item.versionId===project.versionId)?.id;
      const strip=film?desktopUrl(api+'/filmstrip',{count:12,deliveryId:film}):null;
      const [loaded,setLoaded]=useState(null);
      function jump(event){
        if(disabled)return;
        const rect=event.currentTarget.getBoundingClientRect();
        seek(duration*Math.max(0,Math.min(1,(event.clientX-rect.left)/Math.max(1,rect.width))));
      }
      return h('div',{className:'px-multitrack','aria-label':music?'音频波形':'镜头与声音'},
        shots.length>1?h('nav',{className:'px-mt-scenes',ref:rail,'aria-label':'分镜'},
          shots.map((shot,i)=>{
            const sample=samples?.[i]?.sample;
            const name=shot.title||'镜头 '+(i+1);
            const changed=changes.some(r=>r.from<shot.to&&r.to>shot.from);
            return h('div',{key:shot.id??i,className:'px-mt-clip','data-changed':changed},
              h('button',{type:'button',disabled,title:name,'aria-label':'跳到镜头 '+(i+1)+' '+name,
                'aria-pressed':i===current,onClick:e=>seek(e.shiftKey?shot.from:focusTime(shot.from,shot.to-shot.from,fps))},
                sample?.image?h('img',{alt:'',loading:'lazy',src:desktopUrl(api+'/evidence/'+project.versionId+'/'+sample.image),
                  onError:e=>{e.currentTarget.hidden=true;}}):null,
                h('span',null,clock(shot.from),changed?h('em',null,'有改动'):null),h('strong',null,name)));
          })):null,
        strip?h('img',{src:strip,alt:'',hidden:strip!==loaded,className:'px-filmstrip',onLoad:()=>setLoaded(strip),
          onError:()=>setLoaded(null),onClick:jump,title:'点击跳到对应画面',draggable:false}):null,
        peaks?.length?h('div',{className:'px-waveform',title:'点击跳到对应时间',onClick:jump,'aria-hidden':true},
          peaks.map((amp,i)=>h('i',{key:i,'data-past':i/peaks.length<percent/100,style:{height:Math.max(3,Math.round(amp*100))+'%'}})),
          h('span',{className:'px-playhead',style:{left:percent+'%'}})):null);
    }

    // Save the displayed video frame, or render its exact timestamp for live scenes.
    async function frameFile({video,api,versionId,time}){
      if(!video){
        const still=await send(api+'/render-image',{data:{versionId,at:time,format:'png',scale:1}});
        if(!still?.mediaPath||still.versionId!==versionId)throw new Error('画面暂时无法保存，请重试。');
        return desktopUrl(still.mediaPath);
      }
      // A scrub updates currentTime immediately. Wait for the decoded frame before drawing it.
      video.pause();
      const target=video.currentTime,source=video.currentSrc||video.src;
      if(video.seeking||video.readyState<2){
        await new Promise((resolve,reject)=>{
          const timeout=setTimeout(fail,6000);
          function clean(){
            clearTimeout(timeout);
            for(const event of ['seeked','loadeddata','canplay'])video.removeEventListener(event,check);
            for(const event of ['emptied','error'])video.removeEventListener(event,fail);
          }
          function fail(){clean();reject(new Error('无法读取当前画面，请重新定位后再试。'));}
          function check(){
            if(video.seeking||video.readyState<2)return;
            clean();resolve();
          }
          for(const event of ['seeked','loadeddata','canplay'])video.addEventListener(event,check);
          for(const event of ['emptied','error'])video.addEventListener(event,fail);
          check();
        });
      }
      if(!video.isConnected||source!==video.currentSrc||Math.abs(video.currentTime-target)>.001)
        throw new Error('播放位置已改变，请重新保存。');
      const canvas=document.createElement('canvas');
      canvas.width=video.videoWidth;canvas.height=video.videoHeight;
      canvas.getContext('2d').drawImage(video,0,0);
      const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!image)throw new Error('无法读取当前画面，请重试。');
      return image;
    }

    // Remember only the last position, scoped to one version in this window.
    const positions=new Map();
    function firstPosition(project,initialShot,compact){
      if(initialShot)return initialShot.from;
      if(compact)return null;
      const key=project.projectId+'/'+project.versionId;
      const fresh=project.production?.changes?.[0];
      return positions.get(key)??(fresh?Math.max(0,fresh.from-1):null);
    }
    function usePlayback({project,api,initialShot,compact}){
      const version=project.versionId;
      const [mode,setMode]=useState(null);
      const [attempt,retry]=useState(0);
      const [liveReady,setLiveReady]=useState(false);
      const [needsGesture,setNeedsGesture]=useState(false);
      const [liveRate,setLiveRate]=useState(false);
      const [failure,setFailure]=useState('');
      const [decodeError,setDecodeError]=useState('');
      const [playing,setPlaying]=useState(false);
      const [rate,setRate]=useState(1);
      const start=firstPosition(project,initialShot,compact);
      const [playTime,setPlayTime]=useState(start??0);
      const [movieDuration,setMovieDuration]=useState(0);
      const [ended,setEnded]=useState(false);
      const videoRef=useRef(null),liveFrameRef=useRef(null),position=useRef(start??0);
      const pristine=useRef(start==null);
      const currentPosition=useRef(null);
      const [compared,setCompared]=useState(null);
      const awaiting=useRef(null);
      const [waiting,setWaiting]=useState(false);
      function clearWait(){
        if(awaiting.current){
          clearTimeout(awaiting.current.hint);clearTimeout(awaiting.current.timeout);
          awaiting.current=null;setWaiting(false);
        }
      }
      function transport(data){
        clearWait();
        const hint=setTimeout(()=>setWaiting(true),320);
        const timeout=setTimeout(()=>{
          clearWait();setPlaying(false);setLiveReady(false);
          setFailure('画面没有响应，请重新载入后再试。');
        },6000);
        awaiting.current={hint,timeout,data};
        sendControl(data);
      }
      const current=currentMovie(project);
      const earlier=project.deliveries?.find(d=>d.id&&d.versionId!==version);
      const latest=current||earlier;
      const ready=!!current;
      const context=version+':'+(current?.id??'')+':'+(earlier?.id??'');
      const currentView=ready?'movie':'live';
      const active=mode?.context===context?mode.name:currentView;
      useLayoutEffect(()=>{setMode(null);setFailure('');},[context]);
      const selected=active==='previous'?earlier:active==='movie'?current:null;
      const previous=!!selected&&selected.versionId!==version;
      const livePreview=!selected;
      const currentMedia=useMedia(current?desktopUrl(api+'/exports/'+current.id,{retry:attempt}):null);
      const pastMedia=useMedia(earlier&&(previous||compared===earlier.id)?
        desktopUrl(api+'/exports/'+earlier.id,{retry:attempt}):null);
      const media=previous?pastMedia:currentMedia;
      const video=decodeError?{...media,src:null,error:decodeError}:media;
      const fps=(previous&&selected.checks?.fps)||project.format?.fps||project.fps||30;
      const totalDuration=(!livePreview&&movieDuration)||(previous&&selected.checks?.duration)||project.format?.duration||project.production?.duration||0;
      const lastFrame=Math.max(0,Math.round(totalDuration*fps)-1);
      const frame=frameAt(playTime,fps,lastFrame);
      useLayoutEffect(()=>{
        const key=project.projectId+'/'+version;
        const entry=firstPosition(project,initialShot,compact);
        position.current=entry??0;pristine.current=entry==null;
        currentPosition.current=entry;setPlayTime(entry??0);
        return ()=>{
          if(compact||currentPosition.current==null)return;
          positions.delete(key);
          const t=currentPosition.current;
          if(t>0&&t<(project.format?.duration??Infinity)-.15)positions.set(key,t);
          if(positions.size>60)positions.delete(positions.keys().next().value);
        };
      },[project.projectId,version]);
      useLayoutEffect(()=>{
        if(!previous&&!pristine.current)currentPosition.current=position.current;
      });
      const frameKey=version+':'+attempt;
      const frameSrc=desktopUrl(api+'/preview-frame/'+version,{proxy:'1',retry:attempt});
      const listeners=useRef({});
      listeners.current={latest,ready};
      // Opaque sandbox origin: target only this child with non-sensitive controls.
      function sendControl(data){liveFrameRef.current?.contentWindow?.postMessage(data,'*');}
      function switchView(name){
        if(videoRef.current){
          const player=videoRef.current;
          if(player.readyState>0)position.current=player.currentTime;
          player.pause();
        }else if(liveReady)position.current=playTime;
        pristine.current=false;
        if(name==='previous'&&earlier)setCompared(earlier.id);
        setFailure('');setPlaying(false);setLiveReady(false);
        setMode(name==='current'?null:{context,name});
        if(name===active)retry(n=>n+1);
      }
      function seek(time){
        const next=Math.max(0,Math.min(lastFrame,Math.round(time*fps)))/fps;
        pristine.current=false;setEnded(false);position.current=next;
        if(livePreview){if(liveReady)transport({type:'pixeloop:seek',time:next});}
        else if(videoRef.current){videoRef.current.pause();videoRef.current.currentTime=mediaBoundary(next);setPlayTime(next);}
      }
      function toggle(){
        if(livePreview){
          if(!liveReady)return;
          transport({type:'pixeloop:toggle'});
        }else if(videoRef.current){
          const player=videoRef.current;
          if(!player.paused)player.pause();
          else player.play().catch(()=>setFailure('成片播放失败，请重试或打开预览。'));
        }
      }
      useLayoutEffect(()=>{
        clearWait();setLiveReady(false);setLiveRate(false);setNeedsGesture(false);setPlaying(false);setEnded(false);setMovieDuration(0);setDecodeError('');
        if(!livePreview||['poster','music'].includes(project.creative?.kind))return;
        setFailure('');
        let started=false,failed=false,lastUpdate=0,stopFeedback;
        const timer=setTimeout(()=>fail('实时画布加载超时。'),12000);
        function fail(text){
          failed=true;clearWait();clearTimeout(timer);clearTimeout(stopFeedback);setLiveReady(false);setPlaying(false);setFailure(text);
          const {latest,ready}=listeners.current;
          if(latest)setMode({context,name:ready?'movie':'previous'});
        }
        function receive(event){
          const child=liveFrameRef.current?.contentWindow;
          if(!child||event.source!==child||failed)return;
          const msg=event.data;
          if(!msg||typeof msg!=='object')return;
          if(msg.type==='pixeloop:error'){
            fail(typeof msg.message==='string'&&msg.message?msg.message.slice(0,180):'实时画布无法绘制。');
          }else if(msg.type==='pixeloop:time'&&Number.isFinite(msg.time)){
            setNeedsGesture(msg.needsGesture===true);
            if(!started){
              started=true;clearTimeout(timer);setLiveReady(true);setLiveRate(Number.isFinite(msg.rate));
              if(pristine.current&&lastFrame>0){
                const opening=project.scenes?.[0]?.frames/fps||project.production?.shots?.[0]?.to||totalDuration;
                const time=Math.min(lastFrame/fps,focusTime(0,opening,fps));
                transport({type:'pixeloop:seek',time,poster:true});return;
              }
              if(Number.isFinite(position.current)&&Math.abs(position.current-msg.time)>.5/fps){
                const time=Math.min(position.current,lastFrame/fps);
                transport({type:'pixeloop:seek',time});position.current=time;return;
              }
            }
            const target=awaiting.current?.data.time;
            if(Number.isFinite(target)&&Math.abs(target-msg.time)>.5/fps)return;
            clearWait();
            const next=Math.min(lastFrame/fps,Math.max(0,msg.time));
            const now=performance.now();
            const advancing=next>position.current&&now-lastUpdate<250;
            if(msg.playing)pristine.current=false;
            if(!pristine.current)position.current=next;
            clearTimeout(stopFeedback);
            if(next>=lastFrame/fps)setPlaying(false);
            else if(typeof msg.playing==='boolean')setPlaying(msg.playing);
            else if(advancing){
              // Older frames send time only; their own play button can also start playback.
              setPlaying(true);stopFeedback=setTimeout(()=>{setPlaying(false);setPlayTime(next);},450);
            }
            if(msg.playing&&next<lastFrame/fps&&now-lastUpdate<66)return;
            lastUpdate=now;setPlayTime(next);
          }
        }
        window.addEventListener('message',receive);
        return ()=>{clearWait();clearTimeout(timer);clearTimeout(stopFeedback);window.removeEventListener('message',receive);};
      },[livePreview,frameKey,selected?.id,project.creative?.kind,context]);
      useEffect(()=>{
        if(videoRef.current)videoRef.current.playbackRate=rate;
        if(livePreview&&liveReady&&liveRate)sendControl({type:'pixeloop:rate',rate});
      },[livePreview,liveReady,liveRate,video.src,rate]);
      useEffect(()=>{
        const el=videoRef.current;
        if(!el)return;
        const update=()=>{el.controls=document.fullscreenElement===el;};
        el.addEventListener('fullscreenchange',update);
        return ()=>el.removeEventListener('fullscreenchange',update);
      },[video.src]);
      useEffect(()=>{
        if(!playing||!video.src)return;
        const player=videoRef.current;
        let id;
        const paint=()=>{
          if(!player||player.paused)return;
          position.current=player.currentTime;
          setPlayTime(position.current);
          id=requestAnimationFrame(paint);
        };
        id=requestAnimationFrame(paint);
        return ()=>cancelAnimationFrame(id);
      },[playing,video.src]);
      function syncClock(e){
        if(e.currentTarget!==videoRef.current||e.currentTarget.readyState===0)return;
        position.current=e.currentTarget.currentTime;
        setPlayTime(position.current);
      }
      const videoProps={key:selected?.id,ref:videoRef,playsInline:true,src:video.src,
        onPlay:()=>{pristine.current=false;setPlaying(true);setEnded(false);},
        onPause:e=>{if(e.currentTarget===videoRef.current){setPlaying(false);syncClock(e);}},
        onEnded:()=>{setPlaying(false);setEnded(true);},
        onError:()=>{setPlaying(false);setDecodeError('成片无法解码，请重试或打开预览。');},
        onLoadedMetadata:e=>{
          const el=e.currentTarget;
          setMovieDuration(el.duration);
          if(position.current>0){
            const at=Math.min(position.current,Math.max(0,el.duration-1/fps));
            el.currentTime=mediaBoundary(at);setPlayTime(at);
          }
          else setPlayTime(0);
        },onTimeUpdate:syncClock};
      return {position,playTime,playing,ended,frame,lastFrame,fps,totalDuration,rate,setRate,liveRate,needsGesture,video,videoRef,videoProps,
        liveFrameRef,livePreview,liveReady,waiting,frameKey,frameSrc,failure,latest,ready,earlier,selected,previous,switchView,seek,toggle};
    }

    function ModelInspector({view,onDismiss}){
      const dialog=useRef(null),frame=useRef(null);
      useEffect(()=>{
        function onMessage(event){
          if(frame.current && event.source===frame.current.contentWindow && event.data==='pixeloop:model:close')onDismiss();
        }
        window.addEventListener('message',onMessage);
        return ()=>window.removeEventListener('message',onMessage);
      },[onDismiss]);
      const [markup,setMarkup]=useState('');
      const [error,setError]=useState('');
      useLayoutEffect(()=>{
        const el=dialog.current;
        el.showModal();
        return ()=>el.close();
      },[]);
      useEffect(()=>{
        const controller=new AbortController();
        (async()=>{
          const response=await fetch(view.url,{signal:controller.signal});
          if(!response.ok)throw new Error(requestProblem((await response.json().catch(()=>null))?.error,response.status));
          const html=await response.text();
          if(!controller.signal.aborted)setMarkup(html);
        })().catch(e=>{if(!controller.signal.aborted)setError(e.message);});
        return ()=>controller.abort();
      },[view.url]);
      return h('dialog',{className:'px-model-viewer',ref:dialog,'aria-label':'查看模型',onCancel:onDismiss},
        h('div',{className:'px-actions'},
          h(Button,{tone:'quiet',onClick:onDismiss},'返回影片'),
          h('span',{style:{flex:1}}),
          view.model?h(ExportFile,{url:view.model,name:view.name+'.glb'},'下载模型'):null,
          markup?h(ExportFile,{url:view.url,name:view.name+'-3D.html'},'下载交互页'):null),
        markup?h('iframe',{ref:frame,sandbox:'allow-scripts',title:'交互式三维模型',srcDoc:markup}):
          h('p',{role:'status'},error||'正在载入模型…'));
    }

    const defaultExport={allowPreview:true,quality:'standard',scale:1,loudness:'off',audioMixMode:'full'};

    function NativePlayer({project,refresh,sessionId,onEdit,initialShot,compact=false,offline,early=false}){
      const api='/api/compositions/'+project.projectId;
      const poster=project.creative?.kind==='poster';
      const music=project.creative?.kind==='music';
      const [detailed,setDetailed]=useState(false);
      const waveform=useResource(!poster&&(music||detailed)?api+'/waveform':null,0,{version:project.versionId});
      const props={project,api,sessionId,onEdit,waveform,compact,early};
      return poster||music?h(CreativeOutput,{key:project.versionId,...props}):
        h(FilmPlayer,{...props,initialShot,refresh,detailed,setDetailed,offline});
    }

    const noteId=()=>Array.from(crypto.getRandomValues(new Uint8Array(18)),v=>v.toString(16).padStart(2,'0')).join('');
    // A comment belongs to the frame that was paused, even if playback moves
    // while the author is typing. Keep unsent edits across card/library views.
    const noteDrafts=new Map();
    const noteClock=t=>clock(t)+'.'+String(Math.floor((t%1)*100+1e-7)).padStart(2,'0');
    function noteText(rows,fps){
      return '请一次修改以下 '+rows.length+' 处，其他画面和声音保持不变。\n'+
        rows.map(row=>'• '+Number((row.frame/fps).toFixed(4))+' 秒（第 '+(row.frame+1)+' 帧）'+(row.shot?'「'+row.shot+'」':'')+'：'+row.text).join('\n');
    }
    async function submitFeedback(target,text,requestId,shotRefs){
      const result=await send('/api/production-feedback',{data:{...target,text,requestId,...(shotRefs?.length&&{shotRefs})}});
      if(!result?.accepted)throw new Error('未能送达，意见已保留。');
    }
    function FrameNotes({children,editId,field}){
      const panel=useRef(null);
      useLayoutEffect(()=>{
        const node=panel.current;
        const stage=node.closest('.px-studio-stage');
        function fit(){
          if(!node.isConnected)return;
          // Keep the controls and the writing area together as the text wraps.
          stage.style.setProperty('--px-notes-height',(node.offsetHeight+10)+'px');
          if(editId&&field.current===document.activeElement)
            node.querySelector('.px-note-compose')?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
        }
        if(editId)field.current?.focus({preventScroll:true});
        fit();
        const observer=new ResizeObserver(fit);
        observer.observe(node);
        return ()=>{observer.disconnect();stage.style.removeProperty('--px-notes-height');};
      },[editId,field]);
      return h('section',{ref:panel,className:'px-frame-notes','aria-label':'修改意见'},children);
    }
    function useFrameNotes({project,sessionId,onEdit,fps,seek}){
      const {projectId,versionId}=project;
      const key=projectId;
      const [value,update]=useState(()=>noteDrafts.get(key));
      const state=value?.key===key?value:noteDrafts.get(key);
      const pictureKey=project.pictureKey??versionId;
      const changed=!!state&&(state.pictureKey??state.versionId)!==pictureKey&&!!(state.edit||state.rows?.length);
      const {rows=[],edit,message='',busy=false}=state??{};
      const entry=React.useSyncExternalStore(subscribeChat,()=>chatUpdates.get(sessionId));
      const live=entry?.feedback?.projectId===projectId&&entry.feedback.versionId===versionId?entry.feedback:null;
      const field=useRef(null),sending=useRef(false);
      function set(change){
        const next={...state,key,versionId:changed?state.versionId:versionId,pictureKey:changed?state.pictureKey:pictureKey,
          fps:state?.fps??fps,message:'',...change};
        if(next.rows?.length||next.edit)noteDrafts.set(key,{...next,busy:false});
        else{noteDrafts.delete(key);next.versionId=versionId;next.pictureKey=pictureKey;next.fps=fps;}
        update(next);
      }
      function capture(frame){
        if(busy||changed)return;
        if(edit){
          seek(edit.frame/displayFps);
          field.current?.focus({preventScroll:true});
          field.current?.closest('.px-note-compose')?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
          return;
        }
        seek(frame/fps);
        const shot=project.production?.shots?.find(s=>frame/fps>=s.from&&frame/fps<s.to);
        set({edit:{id:noteId(),frame,shot:shot?.title,text:''}});
      }
      function amend(row){seek(row.frame/displayFps);set({edit:row});}
      const valid=!!edit?.text.trim();
      const group=valid?[...rows.filter(r=>r.id!==edit.id),{...edit,text:edit.text.trim()}].sort((a,b)=>a.frame-b.frame):rows;
      function save(){if(valid)set({rows:group,edit:null,requestId:null});}
      async function deliver(){
        if(!group.length||sending.current||edit&&!valid)return;
        const text=noteText(group,fps);
        if(text.length>12000){set({message:'意见较长，请精简后再发送。'});return;}
        const requestId=state?.requestId??noteId();
        if(live){
          sending.current=true;
          set({busy:true,requestId});
          try{
            await submitFeedback(live,'修改《'+project.title+'》。'+text,requestId);
            set({rows:[],edit:null,busy:false,requestId:null,message:'已发送 '+group.length+' 条意见，下一步处理'});
          }catch(e){set({message:e.message,busy:false,requestId});}
          finally{sending.current=false;}
        }else{
          if(!sessionId&&!creationButton()){set({message:'请在对话中打开作品，评论已保留。'});return;}
          beginRevision(project,null,{sessionId,note:text,onInsert:()=>{
            if(noteDrafts.get(key)?.requestId===requestId)noteDrafts.delete(key);
          }});
          set({rows:group,edit:null,requestId});
          onEdit?.();
        }
      }
      function reconcile(){
        const rebase=r=>({...r,frame:Math.round(r.frame*fps/state.fps),shot:null});
        const merged=rows.map(rebase);
        const active=edit&&rebase(edit);
        if([...merged,active].some(r=>r&&r.frame>=Math.round(project.format.duration*fps))){
          set({message:'新版时长缩短，请先移除超出片尾的评论。'});return;
        }
        set({versionId,pictureKey,fps,rows:merged,edit:active,requestId:null});
      }
      const displayFps=state?.fps??fps;
      const saved=rows.filter(row=>row.id!==edit?.id);
      const list=saved.length?h('div',{className:'px-note-list'},
        saved.map(row=>h('div',{className:'px-note-row',key:row.id},
          h('button',{type:'button',className:'px-note-link',onClick:()=>seek(row.frame/displayFps),title:'回到这一帧'},
            h('time',null,noteClock(row.frame/displayFps)),h('span',null,row.text)),
          h(Button,{tone:'quiet',disabled:busy||!!edit,'aria-label':'编辑 '+noteClock(row.frame/displayFps),onClick:()=>amend(row)},icon('pencil',15)),
          h(Button,{tone:'quiet',disabled:busy,'aria-label':'移除 '+noteClock(row.frame/displayFps),onClick:()=>set({rows:rows.filter(r=>r.id!==row.id),requestId:null})},icon('close',15))))):null;
      const compose=h('div',{className:'px-note-compose'},
        changed?h('div',{className:'px-actions'},'画面已更新',h(Button,{tone:'quiet',onClick:reconcile},'沿用原时间')):null,
        edit?h('div',{className:'px-note-entry'},
          h('button',{type:'button',className:'px-note-link',onClick:()=>seek(edit.frame/displayFps),title:'回到这一帧'},h('time',null,noteClock(edit.frame/displayFps))),
          h('textarea',{ref:field,rows:1,maxLength:600,placeholder:'这里想怎么改？',value:edit.text,disabled:busy,'aria-label':'这一帧的评论',
            onChange:e=>set({edit:{...edit,text:e.target.value},requestId:null}),
            onKeyDown:e=>{
              e.stopPropagation();
              if(e.nativeEvent.isComposing)return;
              if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();save();}
              if(e.key==='Escape'){e.preventDefault();set({edit:null});}
            }}),
          h(Button,{tone:'quiet',disabled:busy,onClick:()=>set({edit:null}),'aria-label':'取消编辑'},icon('close',15))):null,
        message?h('span',{role:'status'},message):null,
        edit||rows.length?h('div',{className:'px-actions'},
          edit?h(Button,{tone:'quiet',disabled:busy||!valid,onClick:save},rows.some(r=>r.id===edit.id)?'保存修改':'记下这条'):null,
          h(Button,{tone:'primary',disabled:busy||changed||!group.length||!!edit&&!valid,onClick:deliver},
            busy?'发送中…':(live?'发送到当前制作':'带到对话')+(group.length?' · '+group.length+' 条':''))):null);
      const panel=(rows.length||edit||message)?h(FrameNotes,{key,editId:edit?.id,field},
        edit?compose:list,edit?list:compose):null;
      return {capture,panel,changed,editing:!!edit};
    }

    // A playback window can overlap two shots. Preserve its original index
    // and review run so a later revision can never inherit an earlier decision.
    function playbackState(project){
      const e=project.evidence,review=e?.qualityReview;
      const quality=review&&(!e.versionId||e.versionId===project.versionId)&&
        review.directionId===project.direction?.id&&review.shotPlanId===project.shotPlan?.id?review:null;
      const needed=quality?.verdict==='needs_playback';
      const flagged=new Set(quality?.verdict==='revise'?(e.playbackReviews??[])
        .filter(row=>row.evidenceRun===quality.evidenceRun&&row.verdict==='revise').map(row=>row.window):[]);
      const browsable=!!((needed||flagged.size)&&quality.policy>=2&&quality.windows?.length);
      const outstanding=[];
      if(browsable)quality.windows.forEach((_,index)=>{
        if(!e.confirmedWindows?.[index]&&!flagged.has(index))outstanding.push(index);
      });
      const waitingPlayback=needed&&(quality.policy>=2?outstanding.length>0:
        !(e.artReview?.verdict==='pass'&&e.artReview.scope==='playback'&&e.artReview.reviewedAt>=quality.recordedAt));
      return {quality,outstanding,waitingPlayback,browsable};
    }

    function playbackTarget(project,quality,indices,shot){
      if(!indices.length)return null;
      // A window can cross a cut. Offer it on its cue's shot only, so
      // completing the next shot never sends the viewer back to the first.
      const index=shot?indices.find(i=>{
        const w=quality.windows[i];
        const at=Number.isFinite(w.at)?w.at:(w.from+w.to)/2;
        return at>=shot.from&&at<shot.to;
      }):indices[0];
      if(index===undefined)return null;
      return {...shot,from:quality.windows[index].from,review:{version:project.versionId,run:quality.evidenceRun,
        recordedAt:quality.recordedAt,index:shot?index:null}};
    }

    function FilmPlayer({project,api,refresh,sessionId,onEdit,initialShot,compact,early,waveform,detailed,setDetailed,offline}){
      const id=project.projectId;
      const [busy,setBusy]=useState('');
      const [message,setMessage]=useState('');
      const [nextVersion,setNextVersion]=useState(null);
      const [reviewing,setReviewing]=useState(()=>initialShot?.review||false);
      const [receipt,setReceipt]=useState(null);
      useEffect(()=>{
        if(!receipt)return;
        const timeout=setTimeout(()=>setReceipt(null),3600);
        return ()=>clearTimeout(timeout);
      },[receipt]);
      const [inspection,setInspection]=useState(null);
      const activeVersion=useRef(null);
      useLayoutEffect(()=>{
        activeVersion.current=project.versionId;
        setMessage('');
        return ()=>{activeVersion.current=null;};
      },[id,project.versionId]);
      const playback=usePlayback({project,api,initialShot,compact});
      const {playTime,playing,ended,frame,lastFrame,fps,totalDuration,rate,setRate,liveRate,needsGesture,video,videoRef,videoProps,
        liveFrameRef,livePreview,liveReady,waiting,frameKey,frameSrc,failure,latest,ready,earlier,selected,previous,switchView,seek,toggle}=playback;
      const scene=project.scenes?.find(s=>frame>=s.startFrame&&frame<s.endFrame)??project.scenes?.[0];
      const canPlay=livePreview?liveReady:!!video.src;
      const choosing=!!(project.direction?.alternatives&&!project.direction.selection);
      const needsClip=project.direction?.prototype?.verdict==='needs_playback'&&project.direction.prototype.versionId===project.versionId;
      const job=productionStatus(project).job;
      const pending=job?.state==='running';
      const evidence=project.evidence;
      const repair=project.repair?.active;
      const direction=project.direction;
      const waitingTrial=project.shotPlan?.prototypeRisk&&direction?.risk?.shotPlanId!==project.shotPlan.id;
      const {quality,waitingPlayback,outstanding,browsable}=playbackState(project);
      // Keep unfinished text in this player only. A new cut or review gets a fresh session.
      const reviewKey=JSON.stringify([id,project.versionId,quality?.evidenceRun,quality?.recordedAt]);
      const segmentSession=React.useMemo(()=>({notes:{}}),[reviewKey]);
      const focus=typeof reviewing==='object'?reviewing:null;
      const sameReview=!focus||focus.version===project.versionId&&focus.run===quality?.evidenceRun&&
        focus.recordedAt===quality?.recordedAt;
      const frames=evidence?.samples??[];
      const thumbnail=project.thumbnail??frames[Math.floor(frames.length/2)];
      const cover=ready&&!previous?desktopUrl(api+'/delivery/'+project.versionId+'/poster'):undefined;
      const canPrepare=!project.illustrated||!!(project.shotPlan?.authored?.length||frames.length||project.scenes?.length);
      const facts=evidence?.verify;
      const needsQuality=!!(direction||project.shotPlan?.goals);
      const factsPassed=facts?.verdict==='pass'&&(!facts.context||facts.context===evidence.context)&&
        (!quality||facts.evidenceRun===quality.evidenceRun);
      const reviewed=evidence?.artReview?.verdict!=='revise'&&facts?.verdict!=='fail'&&
        (!needsQuality||!!quality)&&(!quality||quality.verdict==='ready_for_playback'||
          quality.verdict==='needs_playback'&&!waitingPlayback)&&
        (factsPassed||!needsQuality&&!project.sources?.length&&evidence?.artReview?.verdict==='pass');
      const cachedPreview=!ready&&!previous&&project.previewFile?.versionId===project.versionId&&
        (!reviewed||repair||project.qualityOutdated||evidence?.issues?.length)?project.previewFile:null;
      const exportEta=(()=>{
        if(!pending||!job?.progress?.frames||!job?.progress?.total||!job?.started)return '';
        const elapsed=(Date.now()-job.started)/1000;
        const pct=Math.min(99,Math.round(100*job.progress.frames/job.progress.total));
        const remaining=elapsed>2&&pct>=5&&pct<99?Math.max(1,Math.round(elapsed*(job.progress.total-job.progress.frames)/job.progress.frames)):null;
        return `${pct}% · ${job.progress.frames}/${job.progress.total} 帧`+(remaining!==null?` · 预计剩余 ${remaining} 秒`:'');
      })();
      const awaitingChoice=choosing?direction.comparison?.decision?.verdict==='needs_playback':needsClip;
      useEffect(()=>{
        if(!nextVersion)return;
        if(project.versionId===nextVersion){setNextVersion(null);setBusy('');return;}
        const timer=setTimeout(()=>{
          setBusy('');setNextVersion(null);setMessage('修改已保存，作品还在刷新，请重新打开。');
        },8000);
        return ()=>clearTimeout(timer);
      },[nextVersion,project.versionId]);

      async function command(action,extra,signal){
        // A clip read belongs to its player. Switching segments cancels only
        // that read, never a decision already being saved for another window.
        const background=action==='prototype-played'||action==='review-clip'&&extra.qualityRun!=null;
        if(!background&&busy)return;
        if(!background){setBusy(action);setMessage('');}
        let wait=false;
        try{
          const result=await send(api+'/'+action,{signal,data:{revision:project.revision,versionId:project.versionId,...extra}});
          if(!background&&result?.versionId&&result.versionId!==project.versionId&&
             (!result.projectId||result.projectId===id)&&!['review-clip','duplicate','render'].includes(action)){
            wait=true;setNextVersion(result.versionId);
          }
          if(action==='quality-playback'&&result&&activeVersion.current===project.versionId)
            setReceipt({version:project.versionId,text:clock(quality.windows[extra.window].from)+(extra.verdict==='pass'?' 已保留':' 已标记为需要调整')});
          if(!['review-clip','av-review','reference-review','reference-cuts','delete'].includes(action))refresh?.();
          return result;
        }catch(error){
          if(action==='review-clip'||background)return {reviewError:error.message};
          if(action==='render'&&activeVersion.current!==project.versionId)return;
          if(action==='render')refresh?.();
          setMessage(action==='render'?filmProblem(error.message):error.message);
        }
        finally{if(!background&&!wait)setBusy('');}
      }
      function revise(review){
        const time=review?.at??videoRef.current?.currentTime??playTime;
        if(!Number.isFinite(time))return;
        beginRevision(project,time,{sessionId,note:review?.note,region:review?.region});
        onEdit?.();
      }
      const size=selected?.checks?.width?selected.checks:project.format;
      const ratio=size?.width&&size?.height?size.width/size.height:16/9;
      // Use the film viewport inside the sandbox. Viewport units and responsive
      // layouts must resolve exactly as they do at export, even in a narrow dock.
      const fw=project.format?.width,fh=project.format?.height;
      useLayoutEffect(()=>{
        const frame=liveFrameRef.current,host=frame?.parentElement;
        if(!livePreview||!host||!fw||!fh)return;
        const fit=()=>{
          const {width,height}=host.getBoundingClientRect();
          if(!(width>0&&height>0))return;
          const scale=Math.min(width/fw,height/fh);
          frame.style.transform=`translate(${(width-fw*scale)/2}px,${(height-fh*scale)/2}px) scale(${scale})`;
        };
        const observer=new ResizeObserver(fit);
        observer.observe(host);fit();
        return ()=>observer.disconnect();
      },[livePreview,frameKey,fw,fh,failure]);
      const movieSource=selected||ready?video.downloadSource:null;
      const [requested,setRequested]=useState(null);
      const submitting=useRef(false);
      const saving=requested?.versionId===project.versionId&&requested?.projectId===id;
      const savedFile=saving&&(requested.complete?requested:project.previewFile?.id===requested.id?
        project.previewFile:project.deliveries?.find(file=>file.id===requested.id&&file.versionId===requested.versionId));
      const previewDownload=savedFile?.previewOnly?savedFile:!savedFile&&cachedPreview;
      useEffect(()=>{
        if(!requested)return;
        if(!saving||job?.id===requested.id&&job.state==='failed')setRequested(null);
        else if(!savedFile&&job?.id===requested.id&&job.state==='completed')
          setRequested({...requested,complete:true});
        else if(!savedFile&&(ready||job?.id!==requested.id&&(job?.selectedAt??job?.started)>requested.started)){
          // Another window selected a newer export. Never download it for
          // an earlier click, or keep the old progress indicator running.
          setRequested(null);
          if(ready)setMessage('导出版本已更新，请下载当前视频。');
        }
      },[requested,saving,savedFile,job?.id,job?.state,job?.started,job?.selectedAt,ready]);
      async function saveMovie(){
        if(submitting.current||pending||busy||saving||previous||ready||offline||!canPrepare)return;
        submitting.current=true;
        let result;
        try{result=await command('render',defaultExport);}
        finally{submitting.current=false;}
        if(!result||activeVersion.current!==project.versionId)return;
        if(result.state==='failed'){setMessage(filmProblem(result.error));return;}
        if(!result.id||result.projectId&&result.projectId!==id||result.versionId!==project.versionId||result.current===false){
          refresh?.();setMessage('作品已更新，请打开最新版本。');return;
        }
        setRequested({projectId:id,versionId:result.versionId,id:result.id,started:result.started,
          edition:result.edition,previewOnly:result.previewOnly,complete:result.state==='completed'});
      }
      const inspect=()=>{
        if(playing)seek(playTime);
        setInspection({name:project.title,version:project.versionId,
          url:desktopUrl(api+'/delivery/'+project.versionId+'/model-html',{at:scene.startFrame/fps}),
          model:scene.layout==='model3d'&&scene.asset?desktopUrl(api+'/preview-asset/'+project.versionId+'/'+scene.asset):null});
      };
      const fixes=quality?.verdict==='revise'?(quality.issues??[]).filter(item=>item.action==='revise'&&Number.isFinite(item.at)):[];
      const notes=useFrameNotes({project,sessionId,onEdit,fps,seek});
      const modify=()=>notes.capture(frameAt(videoRef.current?.currentTime??playback.position.current??playTime,fps,lastFrame));
      const processing=busy==='render'||pending||saving;
      const userChoice=awaitingChoice||waitingPlayback;
      const hasSegments=!!(outstanding.length||fixes.length)&&!repair&&!awaitingChoice;
      const needsViewer=userChoice||hasSegments||repair||(!ready&&!canPrepare&&evidence?.issues?.length);
      const reviewStage=!!reviewing&&sameReview&&!repair&&!choosing&&browsable;
      const currentShot=project.production?.shots?.find(s=>playTime>=s.from&&playTime<s.to);
      const closeReview=()=>setReviewing(false);
      const localTarget=initialShot?.id&&hasSegments&&!choosing?
        playbackTarget(project,quality,outstanding,initialShot):null;
      const viewSegments=()=>{
        if(playing)seek(playTime);
        setReviewing(localTarget?.review||true);
      };
      useEffect(()=>{if(!reviewStage&&(!needsViewer||focus))closeReview();},[needsViewer,focus,reviewStage]);
      const mayModify=!previous&&(sessionId||creationButton());
      const [restoreId,setRestoreId]=useState(null);
      const changes=project.production?.changes??[];
      const nextChange=changes.find(r=>r.from>playTime+1.01)??changes[0];
      const retrying=job?.state==='failed'&&!ready;
      const hasActivity=!!project.production?.active;
      const canResume=!early&&mayModify&&!offline&&!hasActivity&&!processing&&!ready&&!needsViewer&&!canPrepare;
      const canRestore=previous&&!compact&&!processing&&!repair&&!hasActivity&&!offline&&project.history?.some(item=>item.versionId===earlier?.versionId);
      function resume(){
        if(playing)seek(playTime);
        beginRevision(project,null,{sessionId,resume:true});
        onEdit?.();
      }
      useEffect(()=>{setMessage('');setRestoreId(null);setReviewing(r=>r?.version===project.versionId?r:false);},[project.versionId]);
      useEffect(()=>{if(previous)closeReview();},[previous]);
      const mediaName=project.is3D?'3D 动画':'视频';
      // A held shortcut can move focus to the comment editor before its
      // auto-repeat arrives. Only consume repeats of that physical press.
      const heldComment=useRef(false);
      function commentKey(event){
        if(event.code!=='KeyC')return;
        if(event.type==='keyup'||!event.repeat){heldComment.current=false;return;}
        if(heldComment.current&&!event.nativeEvent.isComposing&&event.target.closest?.('.px-note-entry textarea'))
          event.preventDefault();
      }
      function handleKey(event,global=false){
        if(event.defaultPrevented||event.isComposing||event.altKey||event.metaKey||event.ctrlKey||event.target?.isContentEditable)return;
        if(global){
          if(document.querySelector('dialog[open],[popover]:popover-open'))return;
          if(event.target?.closest?.('input,textarea,select,a,summary,audio,video,[role="textbox"],.px-studio-shell'))return;
        }else if(event.target?.closest?.('.px-studio-shell dialog,input,textarea,select,a,summary,audio,video,[role="textbox"]')||
           event.target?.closest?.('.px-studio-shell')!==event.currentTarget)return;
        if(event.key==='Escape'&&(reviewing||detailed)){
          event.preventDefault();if(reviewing)closeReview();else setDetailed(false);return;
        }
        if(reviewStage||!canPlay)return;
        if(event.code==='KeyC'&&mayModify&&!offline&&!waiting&&!event.repeat){event.preventDefault();heldComment.current=true;modify();}
        else if(event.code==='Space'&&!event.target?.closest?.('button')){event.preventDefault();toggle();}
        else if(['ArrowLeft','ArrowRight'].includes(event.key)){
          event.preventDefault();seek((frame+(event.key==='ArrowLeft'?-1:1)*(event.shiftKey?fps:1))/fps);
        }
      }
      const keyRef=useRef(null);
      keyRef.current=e=>handleKey(e,true);
      useEffect(()=>{
        if(compact)return;
        const onWindowKey=e=>keyRef.current?.(e);
        window.addEventListener('keydown',onWindowKey);
        return ()=>window.removeEventListener('keydown',onWindowKey);
      },[compact]);
      const onKey=event=>handleKey(event,false);
      const reviewContent=reviewing&&!focus&&!reviewStage?
        h(React.Fragment,null,
                waitingTrial?h('section',{className:'px-native-review'},h('strong',null,'关键镜头还在制作中'),
                  muted(project.shotPlan.prototypeRisk.question)):
                  direction&&(choosing||needsClip||(waitingPlayback&&!(quality?.policy>=2)))?h(DirectionReview,{key:['direction',project.versionId,direction.id,direction.comparison?.key,direction.prototype?.evidenceRun].join('-'),versionId:project.versionId,direction,quality,
                  waitingPlayback:waitingPlayback&&!(quality?.policy>=2),busy,command}):null,
                outstanding.length?h(PlaybackQueue,{key:reviewKey,session:segmentSession,project,api,evidence,quality,outstanding,busy,command}):null,
                fixes.length?h('section',{className:'px-fix-list'},muted('以下片段需要调整'),
                  fixes.map((item,i)=>{
                    const shot=project.production?.shots?.find(s=>item.at>=s.from&&item.at<s.to);
                    const active=shot?shot.id===currentShot?.id:Math.abs(playTime-item.at)<1/fps;
                    return h('button',{key:i,type:'button',disabled:!canPlay,'aria-pressed':active,onClick:()=>seek(item.at)},
                      h('strong',null,Number(item.at.toFixed(1))+' 秒 · '+(shot?.title||'片段 '+(i+1))),
                      h('span',null,shot?.action&&item.shotId&&item.dimension==='composition'?'预期动作 · '+shot.action:item.observation));
                  })):null,
                repair?h(RepairReview,{key:project.versionId,project,api,busy,command,onRevise:sessionId&&onEdit?revise:null}):null,
                !repair&&!fixes.length&&evidence?.issues?.length?issueClips(evidence.issues,project.production?.duration).map((issue,index)=>
                  h('section',{className:'px-issue-review',key:index},
                    h('p',null,issue.reason),
                    Number.isFinite(issue.from)?h(ReviewWindow,{from:issue.from,to:issue.to,busy,command}):null)):null):null;
      return h('div',{className:'px-project px-studio-shell',tabIndex:0,onKeyDown:onKey,
        onKeyDownCapture:commentKey,onKeyUpCapture:commentKey,
        onPlayCapture:e=>{
          if(e.target.closest?.('.px-trial,.px-review-stage')){
            if(playing)seek(playTime);
            e.currentTarget.querySelectorAll('.px-trial video').forEach(other=>{if(other!==e.target)other.pause();});
          }
          if(e.target.tagName==='AUDIO'&&playing)seek(playTime);
        }},
        inspection&&inspection.version===project.versionId&&!previous?
          h(ModelInspector,{view:inspection,onDismiss:()=>setInspection(null)}):null,
        canRestore&&restoreId===earlier?.id?h(Sheet,{label:'恢复这版作品？',close:()=>setRestoreId(null)},
          h('p',null,'这版会成为新的预览，原有版本和已导出的视频都保留。'),
          h('div',{className:'px-sheet-actions'},
            h(Button,{tone:'quiet','data-default':true,onClick:()=>setRestoreId(null)},'取消'),
            h(Button,{tone:'primary',onClick:()=>{
              setRestoreId(null);void command('restore',{targetVersionId:earlier.versionId});
            }},'恢复此版'))):null,
        h('header',{className:'px-project-header px-studio-header'},
          h('div',{className:'px-header-meta'},
            h('h1',null,project.title),
            h('div',{className:'px-cut-label'},
              muted([previous?'上一版成片':ready?mediaName+' · MP4':mediaName+'预览',Number(totalDuration.toFixed(2))+' 秒'].join(' · ')),
              !previous&&!compact&&nextChange?h(Button,{tone:'quiet',disabled:!canPlay||waiting||reviewStage,
                onClick:()=>{setDetailed(true);seek(Math.max(0,nextChange.from-1));}},
                icon('play',11),'看改动 '+clock(nextChange.from)):null,
              earlier&&!compact&&!reviewStage?h(Button,{tone:'quiet',disabled:!!busy||!!saving,
                onClick:()=>switchView(previous?'current':'previous')},
                icon(previous?'back':'history',14),previous?'返回当前作品':'查看上一版成片'):null)),
          h('div',{className:'px-actions'},
            !previous&&(scene?.stage3d||scene?.model3d)?h(Button,{tone:'quiet',onClick:inspect},icon('sculpture',16),'查看模型'):null,
            canRestore?h(Button,{tone:'quiet',disabled:!!busy,onClick:()=>{if(playing)seek(playTime);setRestoreId(earlier.id);}},
              busy==='restore'?'恢复中…':'恢复此版'):null,
            !previous&&!compact&&!early&&!reviewing&&(needsViewer||browsable&&!ready)?h(Button,{tone:'quiet',disabled:!!busy||processing,onClick:viewSegments},
              choosing?'选择画面':localTarget?'回看这段':browsable&&!repair?'回看片段':repair?'查看改动':'查看片段'):null,
            previous?h(ExportFile,{key:selected.id,primary:true,url:movieSource,name:movieName({...project,edition:selected.edition},'-上一版')},icon('download',16),'下载上一版'):
            early&&!ready?null:
            processing&&!savedFile?h(Button,{tone:'primary',disabled:true},'正在导出…'):
            previewDownload?h(ExportFile,{key:previewDownload.id,primary:true,autoId:savedFile?.id,onAuto:()=>setRequested(null),
              url:desktopUrl(api+'/exports/'+previewDownload.id),name:movieName({...project,edition:previewDownload.edition??project.edition},'-预览版')},icon('download',16),'下载预览版'):
            savedFile||movieSource?h(ExportFile,{key:savedFile?.id||latest?.id,primary:true,autoId:savedFile?.id,onAuto:()=>setRequested(null),
              url:savedFile&&savedFile.id!==(selected??latest)?.id?desktopUrl(api+'/exports/'+savedFile.id):movieSource,
              name:movieName({...project,edition:savedFile?.edition??project.edition})},icon('download',16),'下载视频'):
            canResume?h(Button,{tone:'primary',disabled:!!busy,onClick:resume},icon('chat',16),'在对话中继续制作'):
            !canPrepare||offline?null:h(Button,{tone:'primary',disabled:!!busy,title:'在本机导出，不消耗模型额度',onClick:()=>void saveMovie()},
              icon('export',16),retrying?'重试导出':'导出视频'))),
        offline?h('div',{className:'px-link-lost',role:'status'},muted('进度暂时无法更新，正在重连…'),
          h(Button,{tone:'quiet',onClick:refresh},'立即刷新')):
        processing&&!savedFile?h('div',{className:'px-progress',role:'status'},
          h('progress',{value:pending&&job.progress?.total?job.progress.frames:undefined,max:job?.progress?.total||1,
            'aria-label':'视频导出进度'}),
          muted([job?.stage==='recovering'?(job.recoveryPart?.count?'正在恢复当前片段…':'正在恢复导出…'):exportEta||'正在本机导出…',
              saving||busy==='render'?'留在此页，完成后自动下载':'可以离开，导出会继续'].filter(Boolean).join(' · '))):
          !ready&&!previous&&hasActivity?h('div',{className:'px-progress',role:'status'},
            h('progress',{'aria-label':'制作进度'}),muted(productionStatus(project).flag)):null,
        errorLine(message||(!previous&&!processing&&retrying?filmProblem(job.error):'')),
        !previous&&!reviewStage&&receipt?.version===project.versionId?h('div',{role:'status',className:'px-muted'},receipt.text):null,
        !reviewing&&!previous&&initialShot?.status==='rework'&&currentShot?.id===initialShot.id&&currentShot.issue?
          h('p',{className:'px-review-reason',role:'status'},currentShot.issue):null,
        previous&&compact||ready&&livePreview?h('div',{className:'px-stage-bar px-toolbar'},
          previous?h(Button,{tone:'quiet',onClick:()=>switchView('current')},icon('back',14),'返回当前作品'):
          h(Button,{tone:'quiet',onClick:()=>switchView('movie')},'重试播放成片')):null,
        reviewStage?h(PlaybackQueue,{key:reviewKey,session:segmentSession,project,api,evidence,quality,outstanding,busy,command,
          stage:{initialIndex:focus?.index,ratio,close:closeReview}}):null,
        h('div',{className:'px-studio-layout px-focus-layout px-watch',style:reviewStage?{display:'none'}:undefined},
          h('section',{className:'px-studio-stage',style:{'--px-screen-ratio':Math.max(1,ratio)},'aria-label':'画布与播放'},
            failure&&!livePreview?h('div',{className:'px-actions'},muted(failure),h(Button,{onClick:()=>switchView('live')},'重新加载预览')):null,
            h('div',{className:'px-monitor',style:{'--px-ratio':ratio},
              'data-clickable':canPlay,
              onClick:livePreview&&canPlay?e=>{if(e.target===e.currentTarget)toggle();}:undefined},
              livePreview&&!failure?h('iframe',{ref:liveFrameRef,key:frameKey,className:'px-live-frame',src:frameSrc,
                style:fw&&fh?{pointerEvents:needsGesture?'auto':'none',width:fw,height:fh,maxWidth:'none',maxHeight:'none',transformOrigin:'0 0'}:undefined,
                tabIndex:needsGesture?0:-1,title:'视频预览',sandbox:'allow-scripts',allow:'autoplay'}):
                video.src?h('video',{...videoProps,poster:cover,'aria-label':previous?'上一版成片':'已导出成片',onClick:toggle,
                  onDoubleClick:e=>e.currentTarget.requestFullscreen?.().catch(()=>{})}):null,
              ended&&video.src?h('button',{type:'button',className:'px-replay',onClick:toggle},
                cover?h('img',{src:cover,alt:''}):null,h('span',null,icon('play',16),'重新播放')):null,
              waiting?h('span',{className:'px-buffering',role:'status'},'正在更新预览…'):null,
              !canPlay?h('div',{className:'px-canvas-status',role:'status'},
                thumbnail&&!previous?h('img',{alt:'影片预览',src:desktopUrl(api+'/evidence/'+project.versionId+'/'+thumbnail.image)}):null,
                h('span',null,livePreview?failure||'正在加载画面…':video.error||'正在载入成片…'),
                !livePreview&&video.error&&!previous?h(Button,{onClick:()=>switchView('live')},'打开预览'):null,
                (livePreview?failure:video.error)?h(Button,{onClick:()=>switchView(livePreview?'live':previous?'previous':'movie')},'重试'):null):null),
            h('div',{className:'px-player-tools px-transport-bar'},
              h(Button,{tone:'quiet',disabled:!canPlay,'aria-label':playing?'暂停':'播放',title:playing?'暂停（空格）':'播放（空格）',onClick:e=>{
                toggle();
              }},icon(playing?'pause':'play',20)),
              h('span',{className:'px-frame-clock','data-playing':playing},clock(frame===lastFrame&&!playing?totalDuration:playTime)+' / '+clock(totalDuration)),
              h('input',{type:'range',min:0,max:lastFrame,step:1,value:frame,disabled:!canPlay,'aria-label':'播放位置',
                'aria-valuetext':playTime.toFixed(2)+' 秒',style:{'--played':100*frame/Math.max(1,lastFrame)+'%'},
                onChange:e=>seek(Number(e.target.value)/fps)}),
              (!livePreview||liveRate)?h('select',{'aria-label':'播放倍速',title:'播放倍速',className:'px-rate-select',value:rate,onChange:e=>setRate(Number(e.target.value))},
                [0.5,1,1.25,1.5,2].map(v=>h('option',{key:v,value:v},v+'×'))):null,
              video.src?h(Button,{tone:'quiet',title:'全屏','aria-label':'全屏',onClick:()=>{
                videoRef.current?.requestFullscreen?.().catch(()=>setMessage('当前窗口不支持全屏。'));
              }},icon('full',16)):null,
              !previous?h('div',{className:'px-player-actions'},
                h(Button,{tone:'quiet','aria-expanded':detailed,title:detailed?'收起时间线（Esc）':'展开时间线',onClick:()=>setDetailed(v=>!v)},'时间线',icon('down',13)),
                mayModify?h(Button,{tone:'quiet',disabled:offline||!canPlay||waiting||reviewStage||notes.changed,
                  title:'暂停在这一帧，记下修改意见（C）',onClick:modify},icon('chat',16),notes.editing?'回到评论':'加评论'):null):null),
            mayModify?notes.panel:null,
            !previous&&detailed?h('div',{className:'px-timeline'},
              h(Timeline,{project,api,playTime,duration:totalDuration,fps,seek,waveform,disabled:!canPlay}),
              h('div',{className:'px-fine-controls'},
                h(Button,{tone:'quiet',disabled:!canPlay||frame===0,'aria-label':'上一帧',title:'上一帧（←，按住 Shift 退 1 秒）',onClick:()=>seek((frame-1)/fps)},icon('prev',15)),
                h('span',{className:'px-frame-clock'},(frame/fps).toFixed(2)+' 秒'),
                h(Button,{tone:'quiet',disabled:!canPlay||frame===lastFrame,'aria-label':'下一帧',title:'下一帧（→，按住 Shift 进 1 秒）',onClick:()=>seek((frame+1)/fps)},icon('next',15)),
                h(ExportFile,{quiet:true,disabled:!canPlay||waiting,title:'将这一帧保存为 PNG',url:()=>{
                  if(playing&&livePreview)seek(frame/fps);
                  return frameFile({video:videoRef.current,api,versionId:project.versionId,time:frame/fps});
                },name:project.title+'-'+(frame/fps).toFixed(2)+'s.png'},icon('poster',15),'保存当前画面'))):null,
            reviewContent?h('section',{className:'px-review-inline'},
              h(Button,{tone:'quiet',onClick:closeReview},icon('back',14),'返回整片'),reviewContent):null)));
    }

    async function posterFile(api,versionId,pdf=false){
      const image=pdf?await send(api+'/render-pdf',{data:{versionId,at:0}}):
        await send(api+'/render-image',{data:{versionId,at:0,format:'png',scale:2}});
      if(!image?.mediaPath||image.versionId!==versionId)throw new Error('图片暂时无法下载，请重试。');
      return desktopUrl(image.mediaPath);
    }

    function CreativeOutput({project,api,sessionId,onEdit,waveform,compact}){
      const [attempt,retry]=useState(0);
      const [error,setError]=useState('');
      const [time,setTime]=useState(0);
      const [formats,setFormats]=useState(false);
      const [compare,setCompare]=useState(false);
      const resume=useRef(0);
      const audio=useRef(null);
      const poster=project.creative.kind==='poster';
      const {title,versionId,format}=project;
      const previous=!compact&&project.history?.find(item=>item.versionId&&item.versionId!==versionId);
      const comparing=compare&&!!previous;
      const target=comparing?previous.versionId:versionId;
      const delivery=kind=>desktopUrl(api+'/delivery/'+target+'/'+kind,{retry:attempt});
      const preview=useMedia(delivery(poster?'poster-svg':'music-wav'));
      const duration=format?.duration||project.creative.duration;
      function switchVersion(){
        resume.current=audio.current?.currentTime??time;
        audio.current?.pause();
        setError('');setCompare(!comparing);
      }
      function modify(){
        audio.current?.pause();
        if(sessionId){
          beginRevision(project,poster?null:time,{sessionId});
          onEdit?.();
        }else beginRevision(project,poster?null:time);
      }
      const description=poster?['图片',project.creative.aspectRatio,format?.width&&format.height?
        `${format.width*2}×${format.height*2} PNG`:null]:
        [project.ambienceOnly?'环境声':'音乐',duration+' 秒',project.tempo?project.tempo+' BPM':null,'WAV'];
      return h('div',{className:'px-project px-studio-shell'},
        formats?h(Sheet,{label:'选择图片格式',close:()=>setFormats(false)},
          muted('SVG 保留可编辑文字。PDF 适合打印，使用当前画幅。'),
          h(ExportFile,{url:preview.downloadSource,name:title+'.svg'},'下载 SVG'),
          h(ExportFile,{url:()=>posterFile(api,versionId,true),name:title+'.pdf'},'下载 PDF'),
          h('div',{className:'px-sheet-actions'},h(Button,{tone:'quiet','data-default':true,onClick:()=>setFormats(false)},'关闭'))):null,
        h('header',{className:'px-project-header px-studio-header'},
          h('div',{className:'px-header-meta'},h('h1',null,title),
            h('div',{className:'px-cut-label'},
              muted(comparing?'正在查看上一版':description.filter(Boolean).join(' · ')),
              previous?h(Button,{tone:'quiet',onClick:switchVersion},icon(comparing?'back':'history',14),
                comparing?'返回当前作品':poster?'查看上一版':'试听上一版'):null)),
          comparing?null:
          h('div',{className:'px-actions'},
            !compact&&(sessionId||creationButton())?h(Button,{tone:'quiet',onClick:modify,title:'发送修改要求后才会使用模型'},icon('pencil',15),'在对话中修改'):null,
            !compact&&poster?h(Button,{tone:'quiet',onClick:()=>setFormats(true),'aria-haspopup':'dialog'},'更多格式'):null,
            !compact&&!poster&&project.hasStems?h(ExportFile,{quiet:true,url:delivery('stems-zip'),name:title+'-分轨.zip',
              title:'下载各乐器的 WAV 分轨、MIDI 和编曲信息'},'下载分轨和 MIDI'):null,
            poster?h(ExportFile,{primary:true,url:()=>posterFile(api,versionId),name:title+'.png'},'下载图片'):
              preview.src?h(ExportFile,{primary:true,url:preview.src,name:title+'.wav'},'下载音乐'):null)),
        h('div',{className:'px-studio-layout px-focus-layout'},
          h('section',{className:'px-studio-stage'},
            preview.error||error?h('div',{className:'px-actions'},errorLine(preview.error||error),
              h(Button,{onClick:()=>{setError('');retry(n=>n+1);}},'重试')):
              !preview.src?h('span',{role:'status'},poster?'正在加载图片…':'正在加载音乐…'):
              poster?h('img',{src:preview.src,className:'px-poster-proof',alt:title,onError:()=>setError('图片无法显示，请重试。')}):
                h('div',{className:'px-music-preview'},
                  h(Cover,{project}),
                  !comparing?h(Timeline,{project,api,playTime:time,duration,music:true,waveform,seek:t=>{if(audio.current)audio.current.currentTime=t;setTime(t);}}):null,
                  h('audio',{controls:true,controlsList:'nodownload',ref:audio,src:preview.src,'aria-label':'配乐试听',
                    onLoadedMetadata:e=>{
                      const el=e.currentTarget;
                      if(resume.current>0&&resume.current<el.duration)el.currentTime=resume.current;
                      setTime(el.currentTime);
                    },
                    onTimeUpdate:e=>setTime(e.currentTarget.currentTime),onError:()=>setError('音频无法播放。')})))));
    }

    function ActionComparison({choices,repairRun,busy,command}){
      const [id,setId]=useState(choices[0].id);
      const [result,setResult]=useState(null);
      const selected=choices.find(item=>item.id===id)??choices[0];
      return h('div',null,h('div',{className:'px-actions'},
        choices.length>1?h('label',null,'共同动作 ',h('select',{value:selected.id,disabled:!!busy,onChange:e=>{setId(e.target.value);setResult(null);}},
          choices.map(item=>h('option',{key:item.id,value:item.id},item.label??item.id)))):null,
        h(Button,{disabled:!!busy,onClick:async()=>{
          setResult(null);
          const pair=await command('action-review',{cueId:selected.id,repairRun});
          if(pair)setResult(pair);
        }},busy==='action-review'?'正在生成对照片段…':'按同一动作对照')),
        result?h(PairedPlayer,{key:result.cueId,pair:result}):null);
    }

    function PairedPlayer({pair}){
      const before=useMedia(desktopUrl(pair.paired[0])),after=useMedia(desktopUrl(pair.paired[1]));
      const player=useRef(null),resume=useRef({time:0,playing:false});
      const [frame,setFrame]=useState(0),[side,setSide]=useState('after');
      const [ready,setReady]=useState(false),[error,setError]=useState('');
      const media=side==='before'?before:after;
      function seek(next){
        const video=player.current;
        if(!video)return;
        video.pause();
        const target=Math.max(0,Math.min(pair.frames-1,next));
        video.currentTime=target/pair.fps;
        setFrame(target);
      }
      function switchAudio(next){
        const video=player.current;
        resume.current={time:video?.currentTime??0,playing:!!video&&!video.paused&&!video.ended};
        video?.pause();setReady(false);setError('');setSide(next);
      }
      function clock(video){
        setFrame(Math.min(pair.frames-1,Math.round(video.currentTime*pair.fps)));
      }
      return h('section',{'aria-label':'动作同步对照'},
        h('div',{className:'px-compare-labels'},h('span',null,'改前 · 动作在第 '+pair.sourceFrames[0]+' 帧'),
          h('span',null,'改后 · 动作在第 '+pair.sourceFrames[1]+' 帧')),
        media.src?h('video',{className:'px-compare-video',key:side,ref:player,src:media.src,controls:true,playsInline:true,preload:'auto',
          'aria-label':'动作同步播放',onLoadedData:event=>{
            const video=event.currentTarget,{time,playing}=resume.current;
            resume.current={time:0,playing:false};setReady(true);video.currentTime=time;
            if(playing)video.play().catch(()=>setError('请点击播放继续试听。'));
          },onTimeUpdate:e=>clock(e.currentTarget),onSeeked:e=>clock(e.currentTarget)}):null,
        errorLine(error||media.error),
        h('div',{className:'px-actions'},
          h('span',{className:'px-muted'},'相对动作 '+(frame-pair.anchor)+' 帧'),
          h(Button,{disabled:!ready,onClick:()=>seek(pair.anchor)},'定位动作'),
          h(Button,{disabled:!ready||frame===0,onClick:()=>seek(frame-1)},'上一帧'),
          h(Button,{disabled:!ready||frame===pair.frames-1,onClick:()=>seek(frame+1)},'下一帧'),
          h('label',null,'试听 ',h('select',{'aria-label':'对照试听',value:side,disabled:!ready,onChange:e=>switchAudio(e.target.value)},
            h('option',{value:'before'},'改前'),h('option',{value:'after'},'改后')))));
    }

    function DirectionReview({versionId,direction,quality,waitingPlayback,busy,command}){
      const [played,setPlayed]=useState({});
      const [note,setNote]=useState('');
      const [winner,setWinner]=useState('');
      const prototype=direction.prototype;
      const current=prototype?.versionId===versionId;
      const status=current||prototype?.verdict==='proceed'?prototype?.verdict:null;
      const labels={self_test_failed:'待调整',tested:'制作中',proceed:'已完成',
        revise:'待调整',needs_playback:'可回看片段'};
      const windows=waitingPlayback?quality.windows??[]:[];
      const comparison=direction.comparison?.decision;
      const trials=direction.alternatives?.filter(item=>direction.trials?.[item.id])??[];
      const stage=status??comparison?.verdict??(trials.some(t=>direction.trials[t.id].verdict==='self_test_failed')?'self_test_failed':
        trials.length===direction.alternatives?.length?'tested':null);
      const selected=trials.find(trial=>trial.id===direction.selection?.winner);
      const reason=direction.selection?.reason??prototype?.playback?.reason??prototype?.reason??comparison?.reason;
      const compare=!direction.selection&&comparison?.verdict==='needs_playback';
      const blockedCandidates=comparison?.blockedCandidates??[];
      const single=!compare&&current&&prototype?.verdict==='needs_playback';
      const reviewKey=compare?direction.comparison.key:single?prototype.evidenceRun:undefined;
      const modes=id=>(compare?direction.trials[id]?.requiredPlaybackModes:prototype?.requiredPlaybackModes)??[];
      const recorded=(id,mode)=>{
        const entry=compare?direction.comparison.played?.[id]:prototype?.played;
        const receipt=mode?entry?.byMode?.[mode]:entry;
        return played[[id,mode].join('/')]===true||receipt?.projectVersion===versionId;
      };
      const done=id=>modes(id).length?modes(id).every(mode=>recorded(id,mode)):recorded(id);
      const allPlayed=compare?trials.every(({id})=>done(id)):done('single');
      const trialPlayer=(id,candidateId,review)=>{
        const required=review?modes(id):[];
        return (required.length?required:[undefined]).map(mode=>h('div',{key:mode??'preview'},
          mode?h('small',null,(mode==='silent'?'静音播放':'带声音播放')+(recorded(id,mode)?' · 已看完':'')):null,
          h(ReviewWindow,{from:direction.from,to:direction.to,busy,command,candidateId,viewerMode:mode,
            ...(review&&{prototypeReview:reviewKey,onPlayed:()=>setPlayed(old=>({...old,[[id,mode].join('/')]:true}))})})));
      };
      const decide=verdict=>command('prototype-decision',{reviewKey,verdict,note,...(verdict==='select'&&{winner})});
      return h('details',{className:'px-native-review',open:waitingPlayback||stage==='needs_playback'},
        h('summary',null,compare?'选择要保留的画面':`关键镜头 · ${selected?'已采用「'+selected.title+'」':stage==='proceed'&&prototype?.playback?'已播放确认':labels[stage]??'制作中'}`),
        compare?h('p',{className:'px-trial-goal'},
          h('small',null,shotRange(direction),' · 已看完 ',trials.filter(t=>done(t.id)).length,' / ',trials.length)):
          h('p',null,direction.risk?.question??direction.goal),
        compare?(!allPlayed?muted('先看完每段，再选你想保留的画面。'):null):reason?h('p',null,reason):null,
        current&&(!trials.length||single)?trialPlayer('single',undefined,single):null,
        trials.length?h('div',{className:'px-trial-list'},trials.map(({id,title})=>{
          const trial=direction.trials[id];
          const result=blockedCandidates.includes(id)?'需要调整':direction.selection?.winner===id?'已选用':compare&&done(id)?'已看完':'';
          return h('section',{key:id+'-'+trial.evidenceRun,className:'px-trial'},
            h('div',{className:'px-section-heading'},h('strong',null,title),h('span',null,result)),
            trialPlayer(id,id,compare),
            (trial.issues??[]).slice(0,3).map((issue,i)=>h('p',{className:'px-muted',key:i},issue.reason)));
        })):null,
        reviewKey&&allPlayed?h('div',{className:'px-spoken-cues'},
          compare?h('label',null,'保留哪段？',h('select',{'aria-label':'保留哪段',value:winner,
            onChange:event=>setWinner(event.target.value)},h('option',{value:''},'选择要保留的画面'),
            trials.map(trial=>h('option',{key:trial.id,value:trial.id,disabled:blockedCandidates.includes(trial.id)},trial.title)))):null,
          h('label',null,'说说你看到的画面',h('textarea',{rows:2,placeholder:'哪处动作看得更清楚，或哪里需要改？',maxLength:600,value:note,onChange:event=>setNote(event.target.value)})),
          h('div',{className:'px-actions'},h(Button,{disabled:!!busy||!allPlayed||!note.trim()||compare&&(!winner||blockedCandidates.includes(winner)),
            onClick:()=>decide(compare?'select':'proceed')},compare?'使用这个版本':'选择片段'),
            h(Button,{tone:'quiet',disabled:!!busy||!allPlayed||!note.trim(),onClick:()=>decide('revise')},'需要调整'))):null,
        !reviewKey&&direction.cuts.length?muted(`${direction.cuts.length} 处计划镜头衔接`):null,
        windows.map(({from,to,observation})=>h('div',{key:`${from}-${to}-${observation}`},
          h('p',null,`${from.toFixed(2)}–${to.toFixed(2)} 秒 · ${observation}`),h(ReviewWindow,{from,to,busy,command}))),
        windows.length?muted('请在原对话里确认要保留的片段。'):null);
    }

    // The timeline is chronological. Playback tokens and decisions always use
    // the original window index, including overlapping picture and sound checks.
    function PlaybackQueue({session,project,api,evidence,quality,outstanding,busy,command,stage}){
      const order=quality.windows.map((_,i)=>i).sort((a,b)=>quality.windows[a].from-quality.windows[b].from);
      const [selected,select]=useState(()=>({
        index:session.index??stage?.initialIndex??order.find(i=>outstanding.includes(i))??order[0],auto:false}));
      const [drafts,setDrafts]=useState(()=>Object.fromEntries(
        Object.entries(session.notes).map(([i,note])=>[i,{note}])));
      const clips=useRef(new Map());
      const rail=useRef(null),playerRoot=useRef(null),saving=useRef(null);
      const index=order.includes(selected.index)?selected.index:order[0];
      const position=order.indexOf(index),item=quality.windows[index];
      const current=drafts[index]??{};
      const update=patch=>setDrafts(rows=>({...rows,[index]:{...rows[index],...patch}}));
      const decisions=new Map((evidence.playbackReviews??[]).filter(row=>row.evidenceRun===quality.evidenceRun)
        .map(row=>[row.window,row]));
      const decision=i=>drafts[i]?.saved??(!outstanding.includes(i)?decisions.get(i)??{verdict:'pass'}:null);
      const saved=decision(index);
      const label=i=>decision(i)?.verdict==='revise'?'待调整':decision(i)?'已保留':
        drafts[i]?.note?.trim()?'有草稿':drafts[i]?.played?'已看完':'';
      const rows=order.map((i,n)=>{
        const w=quality.windows[i],at=w.at??(w.from+w.to)/2;
        const shot=project.production?.shots?.find(s=>at>=s.from&&at<s.to);
        const sample=evidence.samples?.reduce((best,s)=>s.image&&s.time>=w.from&&s.time<w.to&&
          (!best||Math.abs(s.time-at)<Math.abs(best.time-at))?s:best,null)??shot?.sample;
        const image=sample?.image&&desktopUrl(api+'/evidence/'+project.versionId+'/'+sample.image);
        const title=shot?.title||'片段 '+(n+1);
        return {i,title,image,mode:w.viewerMode==='sound'?'有声':w.viewerMode==='silent'?'静音':''};
      });
      useLayoutEffect(()=>{
        session.index=index;
        const row=rail.current,active=row?.children[position];
        if(!active)return;
        const reveal=()=>{
          if(active.offsetLeft<row.scrollLeft||active.offsetLeft+active.offsetWidth>row.scrollLeft+row.clientWidth)
            row.scrollLeft=Math.max(0,active.offsetLeft-(row.clientWidth-active.offsetWidth)/2);
        };
        reveal();
        const observer=new ResizeObserver(reveal);
        observer.observe(row);
        return ()=>observer.disconnect();
      },[session,index,position]);
      function jump(n,focus=false){
        if(!rows[n])return;
        const playing=n===position&&playerRoot.current?.querySelector('video');
        if(playing){
          playing.currentTime=0;
          playing.play().catch(()=>{});
        }else select({index:rows[n].i,auto:true});
        if(focus)rail.current?.children[n]?.querySelector('button')?.focus({preventScroll:true});
      }
      function move(e){
        const n={ArrowLeft:position-1,ArrowRight:position+1,Home:0,End:order.length-1}[e.key];
        if(n===undefined)return;
        e.preventDefault();e.stopPropagation();
        jump(n,true);
      }
      async function record(verdict){
        if(busy||saving.current!==null||!current.played||saved)return;
        saving.current=index;
        const note=current.note?.trim()??'';
        let result;
        try{
          result=await command('quality-playback',{run:quality.evidenceRun,window:index,verdict,note,playback:current.played});
        }finally{saving.current=null;}
        if(!result){
          clips.current.delete(index);
          update({played:null,retry:(current.retry??0)+1});
          return;
        }
        delete session.notes[index];
        update({saved:{verdict,note}});
        const next=[...order.slice(position+1),...order.slice(0,position)].find(i=>!decision(i));
        // A save can finish after the viewer has already switched segments.
        if(next!==undefined)select(prev=>prev.index===index?{index:next,auto:false}:prev);
      }
      const row=rows[position];
      const player=h(ReviewWindow,{key:index+'-'+(current.retry??0),from:item.from,to:item.to,viewerMode:item.viewerMode,
        busy,command,qualityRun:quality.evidenceRun,windowIndex:index,onPlayed:proof=>update({played:proof}),
        autoOpen:selected.auto,clips:clips.current,stage:stage&&{poster:row.image}});
      const controls=saved?h('div',{className:'px-segment-receipt',role:'status'},h('strong',null,label(index)),saved.note):
        h('div',{className:'px-segment-notes'},
          h('textarea',{key:index,rows:1,'aria-label':'片段反馈',placeholder:'补充意见（选填）',maxLength:600,
            disabled:saving.current===index,value:current.note??'',onChange:e=>{
              const note=e.target.value;
              session.notes[index]=note;
              update({note});
            }}),
          h('div',{className:'px-actions'},
            h(Button,{tone:'quiet',disabled:!!busy||!current.played,onClick:()=>record('revise')},'需要调整'),
            h(Button,{tone:'primary',disabled:!!busy||!current.played,onClick:()=>record('pass')},'保留这段')));
      const timeline=h('section',{className:'px-review-inline px-segments','aria-label':'视频片段'},
        h('header',{className:'px-segment-heading'},
          stage?h(Button,{tone:'quiet',onClick:stage.close},icon('back',14),'返回整片'):null,
          h('span',{role:'status'},(position+1)+' / '+order.length+' · '+shotRange(item)),
          order.length>1?h('div',{className:'px-segment-step'},
            h(Button,{tone:'quiet','aria-label':'上一段',title:'上一段',disabled:!position,onClick:()=>jump(position-1)},icon('prev',15)),
            h(Button,{tone:'quiet','aria-label':'下一段',title:'下一段',disabled:position===order.length-1,onClick:()=>jump(position+1)},icon('next',15))):null),
        order.length>1?h('nav',{className:'px-mt-scenes',ref:rail,'aria-label':'片段时间线',onKeyDown:move},
          rows.map(({i,title,image,mode},n)=>{
            const w=quality.windows[i],state=label(i);
            const description=[title,shotRange(w),mode,state].filter(Boolean).join(' · ');
            return h('div',{key:i,className:'px-mt-clip'},
              h('button',{type:'button',title:description,'aria-label':'播放第 '+(n+1)+' 段，'+description,
                'aria-pressed':index===i,tabIndex:index===i?0:-1,onClick:()=>jump(n)},
                image?h('img',{alt:'',loading:'lazy',src:image,onError:e=>{e.currentTarget.hidden=true;}}):null,
                h('span',null,clock(w.from),state||mode?h('small',{'data-mark':decision(i)?.verdict},state||mode):null),
                h('strong',null,title)));
          })):null,
        controls);
      return stage?h('div',{className:'px-studio-layout px-focus-layout px-review-stage',style:{'--px-ratio':stage.ratio}},
        h('section',{ref:playerRoot,className:'px-studio-stage','aria-label':'片段播放'},player),timeline):
        h('div',{ref:playerRoot,className:'px-check-queue'},player,timeline);
    }

    function audioMatches(player,mode){
      const audible=!player.muted&&player.volume>0;
      return mode==='silent'?!audible:mode!=='sound'||audible;
    }
    function reviewPlaybackEvents(uninterrupted,viewerMode,normalSpeed,onStart,onMismatch){
      return {muted:viewerMode==='silent',onPlay:event=>{
          const player=event.currentTarget;
          if(player.currentTime<.05){
            onStart?.();
            uninterrupted.current=(!normalSpeed||player.playbackRate===1)&&
              audioMatches(player,viewerMode);
          }
        },onPause:event=>{
          const player=event.currentTarget;
          if(normalSpeed&&!player.ended&&player.currentTime>.05&&player.currentTime<player.duration-.02)uninterrupted.current=false;
        },onRateChange:event=>{
          if(normalSpeed&&event.currentTarget.playbackRate!==1)uninterrupted.current=false;
        },onSeeking:event=>{
          if(event.currentTarget.currentTime>.05)uninterrupted.current=false;
        },onVolumeChange:event=>{
          const player=event.currentTarget;
          if(!audioMatches(player,viewerMode)){
            if(!player.paused)uninterrupted.current=false;
            onMismatch?.(player);
          }
        },onTimeUpdate:event=>{
          const player=event.currentTarget;
          if(normalSpeed&&player.playbackRate!==1)uninterrupted.current=false;
          if(!player.paused&&!audioMatches(player,viewerMode))uninterrupted.current=false;
        }};
    }

    function ReviewWindow({from,to,busy,command,onPlayed,candidateId,viewerMode,prototypeReview,qualityRun,windowIndex,stage,autoOpen,clips}){
      const [clip,setClip]=useState(()=>clips?.get(windowIndex)??null);
      const request=useRef(null),video=useRef(null);
      viewerMode=viewerMode??clip?.viewerMode;
      const path=clip?.mediaPath;
      const [error,setError]=useState('');
      const [repeat,setRepeat]=useState(!onPlayed);
      const [opening,setOpening]=useState(false);
      const uninterrupted=useRef(false),acknowledged=useRef(false);
      const [retryMode,setRetryMode]=useState(null);
      const media=useMedia(path?desktopUrl(path):null);
      async function open(){
        if(request.current)return;
        const ctrl=new AbortController();
        request.current=ctrl;
        setError('');setOpening(true);
        try{
          const result=await command('review-clip',{from,to,...(candidateId&&{candidateId}),...(prototypeReview&&{prototypeReview,viewerMode}),
            ...(qualityRun&&{qualityRun,window:windowIndex})},ctrl.signal);
          if(ctrl.signal.aborted)return;
          if(result?.reviewError)setError(result.reviewError);
          if(result?.mediaPath){
            clips?.set(windowIndex,result);
            setClip(result);
          }
        }finally{
          if(request.current===ctrl){request.current=null;setOpening(false);}
        }
      }
      useLayoutEffect(()=>()=>{
        const ctrl=request.current;
        request.current=null;
        ctrl?.abort();
      },[]);
      useEffect(()=>{if(autoOpen&&!clip&&!busy&&!error)void open();},[autoOpen,clip,busy,error]);

      useLayoutEffect(()=>{
        const node=video.current;
        return ()=>node?.pause();
      },[media.src]);
      if(media.src)return h('div',{className:'px-clip-review'},h('video',{ref:video,src:media.src,controls:true,playsInline:true,
        'aria-label':'视频片段',width:420,autoPlay:!!candidateId||!!qualityRun&&(autoOpen||viewerMode==='silent'),...reviewPlaybackEvents(uninterrupted,viewerMode,clip.normalSpeed,()=>setError(''),setRetryMode),onEnded:event=>{
        const player=event.currentTarget,{played,duration}=player;
        let seconds=0;
        for(let index=0;index<played.length;index++)seconds+=played.end(index)-played.start(index);
        if(seconds>=duration-Math.min(.15,duration*.05)&&uninterrupted.current&&audioMatches(player,viewerMode)){
          const ranges=Array.from({length:played.length},(_,index)=>[played.start(index),played.end(index)]);
          const proof={token:clip.playbackToken,ended:player.ended,position:player.currentTime,duration,ranges,
            ...(viewerMode&&{viewerMode}),...(clip.normalSpeed&&{normalSpeed:player.playbackRate===1})};
          if(prototypeReview&&!acknowledged.current){
            acknowledged.current=true;
            void command('prototype-played',{reviewKey:prototypeReview,candidateId,...proof}).then(receipt=>{
              if(receipt?.endedAt)onPlayed?.();
              else{acknowledged.current=false;setError(receipt?.reviewError||'观看记录未保存，请重新打开本段。');setClip(null);}
            });
          }else if(!prototypeReview)onPlayed?.(proof);
        }else if(onPlayed&&!retryMode)setError('请从头完整播放这段，再选择保留或调整。');
        if(repeat){player.currentTime=0;player.play().catch(()=>{});}
      }}),errorLine(error),h('div',{className:'px-clip-controls'},h('label',null,
        h('input',{type:'checkbox',checked:repeat,onChange:e=>setRepeat(e.target.checked)}),'循环本段'),
        clip.normalSpeed&&!stage?muted('从头以原速看完本段后可提交结论'):null,
        clip.checks?.audio===false?muted('这一段没有音轨'):retryMode&&onPlayed?
          h(Button,{tone:'quiet',onClick:()=>{
            retryMode.muted=viewerMode==='silent';
            if(!retryMode.muted&&!retryMode.volume)retryMode.volume=1;
            retryMode.playbackRate=1;retryMode.currentTime=0;setRetryMode(null);
            retryMode.play().catch(()=>setError('请点播放重试。'));
          }},viewerMode==='silent'?'静音重播':'带声重播'):
          viewerMode?muted(stage?(viewerMode==='silent'?'静音回看':'有声回看')+(clip.normalSpeed?' · 原速播放':''):
            viewerMode==='silent'?'静音观察动作':'带声播放后记录答案'):null,
        clip.checks?.replayedFromStart?muted('跳帧结果有差异，本段已从片头顺序重算。'):null));
      const loading=path&&!media.error;
      const trigger=loading?muted('正在加载片段…'):h(Button,{disabled:!!busy||opening,tone:qualityRun?'primary':'quiet',onClick:()=>{
        if(media.error){clips?.delete(windowIndex);setClip(null);}
        void open();
      }},opening?'正在准备片段…':qualityRun?(viewerMode==='silent'?'静音播放':viewerMode==='sound'?'打开有声片段':'打开片段'):candidateId?'播放片段':'打开片段');
      return h(React.Fragment,null,errorLine(error||media.error),stage?h('div',{className:'px-review-cover'},
        stage.poster?h('img',{src:stage.poster,onError:e=>{e.currentTarget.hidden=true;},alt:'当前片段预览'}):null,trigger):trigger);
    }

    function RepairReview({project,api,busy,command,onRevise}){
      const [preview,setPreview]=useState(null);
      const [watched,setWatched]=useState({});
      const [note,setNote]=useState('');
      const [restoring,setRestoring]=useState(false);
      const active=project.repair.active;
      const repair=active??project.repair.last;
      if(!repair)return null;
      const last=repair.last;
      const current=last?.versionId===project.versionId;
      const labels={repairing:'待修改',awaiting_verify:'正在制作',blocked:'已达到修改次数上限',accepted:'可以下载',abandoned:'已恢复修改前版本'};
      const canPlayback=current&&active?.status==='awaiting_verify'&&last.verify?.verdict==='needs_playback';
      const compare=async()=>{
        const next=await command('repair-preview');
        if(next?.run!==preview?.run)setWatched({});
        setPreview(next);
      };
      const currentPreview=current&&preview?.run===last.run?preview:null;
      const ranges=currentPreview?.windows.flatMap((w,index)=>(w.segments??[w]).map((range,segment)=>({...range,index,segment})))??[];
      const seen=(range,side)=>watched[range.index+'-'+range.segment+'-'+side];
      const compared=ranges.length>0&&ranges.every(range=>seen(range,'before')&&seen(range,'after'));
      const fps=project.production?.fps;
      const outside=current&&fps>0?last.outside?.slice(0,3).map(({channel,frame})=>
        (frame/fps).toFixed(2)+' 秒'+(channel==='sound'?'声音':'画面')):[];
      return h('details',{className:'px-native-review',open:!!active},
        h('summary',null,canPlayback?'对比修改前后':labels[repair.status]??'本次修改'),
        repair.windows.map(({from,to,criterion},index)=>{
          const observation=current&&last.verify?.observations?.find(item=>item.target===index);
          return h('div',{key:index},h('p',null,`${from.toFixed(2)}–${to.toFixed(2)} 秒 · ${criterion}`),
            observation?muted(observation.observed):null);
        }),
        current&&last.technicalIssues?.map((issue,index)=>h('p',{key:'technical-'+index},issue)),
        current&&last.outsideCount?h('p',null,`发现 ${last.outsideCount} 处范围外的画面或声音变化。`,
          outside?.length?' '+outside.join('、')+'。':null):null,
        current?last.missing?.map((item,index)=>h('p',{key:'missing-'+index},'待修正 · '+item.criterion)):null,
        current&&last.verify?h('p',null,last.verify.reason):null,
        current&&last.pairs?.length?h('div',{className:'px-art-frames'},last.pairs.slice(0,4).map(pair=>
          h('figure',{key:pair.at},h('img',{alt:`${pair.at.toFixed(1)} 秒修改前`,src:desktopUrl(api+'/evidence/'+repair.baseline.versionId+'/'+pair.before.image)}),
            h('img',{alt:`${pair.at.toFixed(1)} 秒修改后`,src:desktopUrl(api+'/evidence/'+last.versionId+'/'+pair.after.image)}),
            h('figcaption',null,pair.at.toFixed(1)+' 秒 · 改前 / 改后')))):null,
        h('div',{className:'px-actions'},
          current&&last.pairs?.length?h(Button,{disabled:!!busy,onClick:compare},'打开改前改后片段'):null,
          active?.status==='repairing'&&onRevise?h(Button,{disabled:!!busy,onClick:()=>onRevise({
            at:active.windows[0].from,note:active.windows.map(({from,to,criterion})=>`${from.toFixed(2)}–${to.toFixed(2)} 秒 ${criterion}`).join('\n'),
          })},'继续修改'):null,
          active&&!restoring?h(Button,{disabled:!!busy,onClick:()=>setRestoring(true)},'恢复到修改前'):null,
          active&&restoring?h(Button,{disabled:!!busy,onClick:()=>command('repair-restore')},'确认恢复') :null),
        ranges.map(range=>h(RepairWindowPlayer,{key:preview.run+'-'+range.index+'-'+range.segment,
          ...range,run:preview.run,busy,command,onPlayed:(side,proof)=>{
            const id=range.index+'-'+range.segment+'-'+side;
            setWatched(previous=>({...previous,[id]:proof}));
          }})),
        currentPreview?.actions?.length?h(ActionComparison,{key:preview.run,choices:preview.actions,repairRun:preview.run,busy,command}):null,
        canPlayback&&currentPreview?h(React.Fragment,null,
          h('label',null,'你看到了什么变化？',h('textarea',{rows:2,maxLength:600,value:note,onChange:event=>setNote(event.target.value)})),
          compared?null:muted('先看一遍修改前后的画面。'),
          h('div',{className:'px-actions'},['pass','fail'].map(verdict=>h(Button,{key:verdict,disabled:!!busy||!note.trim()||(verdict==='pass'&&!compared),
            onClick:()=>command('repair-playback',{run:last.run,verdict,reason:note,played:watched})},verdict==='pass'?'保留修改':'播放后退回')))):null);
    }

    function RepairWindowPlayer({from,to,index,segment,run,busy,command,onPlayed}){
      const [pair,setPair]=useState(null);
      const [error,setError]=useState('');
      const [side,setSide]=useState('after');
      const player=useRef(null),resume=useRef({time:0,playing:false}),uninterrupted=useRef(false);
      const before=useMedia(pair?desktopUrl(pair.before.mediaPath):null);
      const after=useMedia(pair?desktopUrl(pair.after.mediaPath):null);
      const media=side==='before'?before:after;
      if(!pair)return h(React.Fragment,null,errorLine(error),h(Button,{tone:'quiet',disabled:!!busy,onClick:async()=>{
        setError('');
        const result=await command('review-clip',{repairRun:run,window:index,segment});
        if(result?.reviewError)setError(result.reviewError);
        if(result?.before&&result?.after)setPair(result);
      }},`循环对照 ${from.toFixed(1)}–${to.toFixed(1)} 秒`));
      const change=next=>{
        if(side===next)return;
        const video=player.current;
        if(video?.readyState>=2)resume.current={time:video.currentTime,playing:!video.paused&&!video.ended};
        uninterrupted.current=false;video?.pause();setSide(next);
      };
      const normalSpeed=pair[side].normalSpeed===true;
      return h('div',{className:'px-clip-review'},h('div',{className:'px-clip-controls'},
        ['before','after'].map(k=>h(Button,{key:k,tone:'quiet','aria-pressed':k===side,
          onClick:()=>change(k)},k==='before'?'修改前':'修改后')),
        muted(`${pair.from.toFixed(1)}–${pair.to.toFixed(1)} 秒`),
        normalSpeed?muted(pair.viewerMode==='silent'?'静音原速对照':'带声原速对照'):null),errorLine(error),
        media.src?h('video',{key:side,ref:player,src:media.src,controls:true,playsInline:true,preload:'auto',
          ...reviewPlaybackEvents(uninterrupted,pair.viewerMode,normalSpeed,()=>setError('')),
          onEnded:event=>{
            const video=event.currentTarget;
            if(uninterrupted.current&&audioMatches(video,pair.viewerMode)){
              const ranges=Array.from({length:video.played.length},(_,i)=>[video.played.start(i),video.played.end(i)]);
              onPlayed(side,{token:pair[side].playbackToken,ended:video.ended,position:video.currentTime,duration:video.duration,ranges,
                viewerMode:pair.viewerMode,...(normalSpeed&&{normalSpeed:video.playbackRate===1})});
            }else if(normalSpeed)setError('请原速看完当前版本的整段后再对照。');
            video.currentTime=0;video.play().catch(()=>{});
          },
          'aria-label':side==='before'?'循环播放修改前':'循环播放修改后',onLoadedData:event=>{
            const video=event.currentTarget;
            if(resume.current.time>0)video.currentTime=Math.min(resume.current.time,video.duration||0);
            if(resume.current.playing)video.play().catch(()=>{});
          }}):errorLine(media.error)||muted('正在加载片段…'));
    }

    const shotStates={directing:'编排中',planned:'已规划',working:'制作中',saved:'画面已生成',testing:'制作中',sampled:'预览就绪',verifying:'制作中',
      playback:'可预览',rework:'待调整',blocked:'需要处理',queued:'等待导出',rendering:'导出中',rendered:'已生成',delivered:'已完成'};
    const shotRange=({from,to})=>`${from.toFixed(1)}–${to.toFixed(1)} 秒`;

    function currentMovie(project){
      return project?.versionId&&project.deliveries?.find(d=>d.id&&d.versionId===project.versionId);
    }
    // The progress count and the clickable rows must agree even when a
    // review replaces the "saved" state before a thumbnail is available.
    function hasShotPreview(project,shot){
      return !!shot.sample||project.shotPlan?.authored?.includes(shot.id)||
        ['saved','sampled','rendered','delivered'].includes(shot.status);
    }
    function productionStatus(project){
      const {shots=[],rehearsal:trial,quality,aligned,active,verify}=project.production??{};
      const ready=!!currentMovie(project);
      const candidate=project.export;
      const job=!ready&&candidate?.current&&candidate.renderRecipe?.audioMixMode!=='plate'&&
        (!candidate.versionId||candidate.versionId===project.versionId)?candidate:null;
      const running=job?.state==='running';
      const progress=running&&job.progress?.total>0&&Number.isFinite(job.progress.frames)?job.progress:null;
      const kind=mediaKind(project);
      const has=status=>shots.some(shot=>shot.status===status);
      const special=kind==='poster'||kind==='music';
      const available=aligned?shots.filter(s=>hasShotPreview(project,s)).length:0;
      const preview=ready||special||!!project.previewUrl||!!project.scenes?.length||
        !!project.evidence?.samples?.length||!!project.shotPlan?.authored?.length||!!trial?.needsChoice||!!available;
      const deciding=!!trial?.needsChoice;
      const stage=active||['directing','working','testing','verifying'].find(has);
      const flag=special?(kind==='poster'?'查看图片':'试听音乐'):
        ready?'成片已就绪':running?(job.stage==='recovering'?'正在恢复导出':'正在导出'):job?.state==='failed'?'导出未完成':
        deciding?'选择画面':
        stage?({directing:'编排镜头',working:'制作画面',testing:'预览画面',verifying:'核对成片'}[stage]||'制作中'):
        has('blocked')||has('rework')||quality==='revise'||verify==='fail'?'有镜头待调整':
        trial&&!trial.winner&&trial.shotId?(trial.total>0&&trial.tested===trial.total?'比较关键画面':'制作关键镜头'):
        preview?'可预览':shots.length?'分镜已定':'规划分镜';
      const showShots=aligned&&!running&&!ready&&!special&&shots.length>0&&available>0;
      const hint=progress?Math.min(99,Math.floor(100*progress.frames/progress.total))+'%':
        showShots?available+'/'+shots.length+' 镜':!special&&!ready&&!running&&shots.length?shots.length+' 镜':'';
      const label=special?flag:ready?'查看成片':flag;
      return {job,progress,flag,label,hint,ready,special,preview,aligned,available,showShots,deciding};
    }

    // Keep each note bound to the cut that was on screen when typing began.
    // A status update or a new thumbnail alone does not invalidate that cut.
    function shotRef(shot,index){
      return {id:shot.id,number:index+1,title:shot.title,from:shot.from,to:shot.to,action:shot.action??''};
    }
    function sameShot(ref,shots){
      const current=shots[ref.number-1];
      return current&&current.id===ref.id&&current.title===ref.title&&current.from===ref.from&&
        current.to===ref.to&&(current.action??'')===ref.action;
    }
    function shotEditText(rows,overall){
      if(!rows.length)return overall;
      const scope=overall?'整体调整：'+overall+'\n请同时处理以下镜头的修改。':
        '只修改以下 '+rows.length+' 个镜头，其他镜头的画面、声音和时长保持不变。';
      const seconds=t=>Number(t.toFixed(4));
      return [scope,...rows.map(({ref:r,text})=>
        '第 '+r.number+' 镜「'+r.title+'」（'+seconds(r.from)+'–'+seconds(r.to)+' 秒，镜头 ID '+r.id+'）：'+text.trim())].join('\n');
    }

    function useShotEdits({project,sessionId,target,expanded,close,refresh,offline}){
      const shots=project.production?.shots??[];
      const [rows,setRows]=useState([]),[whole,setWhole]=useState('');
      // One expanded editor: null when folded, false for the entire film, or a shot ID.
      const [active,setActive]=useState(null),[busy,setBusy]=useState(false);
      const [error,setError]=useState(''),[sent,setSent]=useState(null);
      const input=useRef(null),attempt=useRef(null),lock=useRef(false);
      const edited=rows.filter(r=>r.text.trim()).sort((a,b)=>a.ref.number-b.ref.number);
      const count=edited.length+Number(!!whole.trim());
      const stale=edited.filter(r=>!sameShot(r.ref,shots));
      const message=shotEditText(edited,whole.trim());
      const tooLong=message.length>12000;
      const live=target&&target.projectId===project.projectId&&target.versionId===project.versionId?target:null;
      const disabled=busy||!count||!!offline||!!stale.length||tooLong||!!(target&&!live);
      const note=id=>rows.find(r=>r.ref.id===id);
      const editRevision=useRef(0);
      function touch(){
        editRevision.current++;
        attempt.current=null;
        setError('');setSent(null);
      }
      function change(shot,index,text){
        touch();
        if(!shot){setWhole(text);return;}
        setRows(prev=>{
          const keep=prev.filter(r=>r.ref.id!==shot.id);
          return text?[...keep,{ref:shotRef(shot,index),text}]:keep;
        });
      }
      function toggle(id){
        setError('');setSent(null);
        setActive(previous=>previous===id?null:id);
      }
      function revealInput(){
        const field=input.current;
        if(!field)return;
        field.focus({preventScroll:true});
        const row=field.closest('.px-board-row');
        if(!row)return;
        const list=row.parentElement;
        const target=row.offsetHeight<list.clientHeight?row:field;
        const bounds=target.getBoundingClientRect(),box=list.getBoundingClientRect();
        if(bounds.top<box.top)list.scrollTop+=bounds.top-box.top-4;
        else if(bounds.bottom>box.bottom)list.scrollTop+=bounds.bottom-box.bottom+4;
      }
      const conflict=stale.some(r=>r.ref.id===active);
      useLayoutEffect(()=>{
        if(!expanded||active===null||conflict)return;
        revealInput();
        if(!input.current)return;
        const observer=new ResizeObserver(()=>{
          if(input.current===document.activeElement)revealInput();
        });
        observer.observe(input.current);
        observer.observe(input.current.closest('.px-production-popover'));
        return ()=>observer.disconnect();
      },[active,expanded,conflict]);
      useEffect(()=>{
        if(!sent)return;
        const timer=setTimeout(()=>setSent(null),3800);
        return ()=>clearTimeout(timer);
      },[sent]);
      async function submit(){
        if(disabled||lock.current)return;
        if(!live){
          close();
          const original=editRevision.current;
          beginRevision(project,null,{sessionId,note:message,onInsert:()=>{
            if(original===editRevision.current)clear();
          }});
          return;
        }
        lock.current=true;setBusy(true);setError('');
        const key=attempt.current??=noteId();
        try{
          await submitFeedback({...live,session:sessionId},message,key,edited.map(r=>r.ref));
          clear();
          setSent('已发送 '+count+' 处修改');
          refresh();
        }catch(e){
          setError(e.message);
          refresh();
        }finally{lock.current=false;setBusy(false);}
      }
      function clear(){
        editRevision.current++;
        attempt.current=null;setRows([]);setWhole('');setActive(null);setError('');
      }
      function field(shot,index){
        const id=shot?.id??false;
        const text=shot?note(id)?.text??'':whole;
        const label=shot?'第 '+(index+1)+' 镜':'整体';
        if(active!==id)return text.trim()?h('button',{className:'px-shot-summary',type:'button',disabled:busy,
          'aria-label':'编辑'+label+'意见',onClick:()=>toggle(id)},icon('pencil',12),h('span',null,text.trim())):null;
        return h('div',{className:'px-shot-field',onKeyDown:e=>{
          e.stopPropagation();
          if(e.nativeEvent.isComposing)return;
          if(e.key==='Escape'){e.preventDefault();setActive(null);}
          if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();void submit();}
        }},h('textarea',{ref:input,rows:2,disabled:busy,maxLength:2000,'aria-label':label+'修改意见',
          placeholder:shot?'这一镜想怎么改？':'整支视频想怎么改？',value:text,
          onChange:e=>change(shot,index,e.target.value)}),
          text?h('button',{type:'button',disabled:busy,'aria-label':'清除'+label+'意见',title:'清除意见',
            onClick:()=>{change(shot,index,'');input.current?.focus();}},icon('close',14)):null);
      }
      const unresolved=stale.map(({ref,text})=>{
        const index=shots.findIndex(s=>s.id===ref.id);
        return h('div',{key:ref.id,className:'px-shot-conflict'},
          h('strong',null,'原第 '+ref.number+' 镜「'+ref.title+'」'+(index<0?'已移除':'有变化')),
          h('p',null,text),
          index>=0?h('button',{type:'button',disabled:busy,onClick:()=>{change(shots[index],index,text);setActive(ref.id);}},
            '沿用到第 '+(index+1)+' 镜'):null,
          h('button',{type:'button',disabled:busy,onClick:()=>{change(ref,-1,'');setActive(null);}},'放弃这条'));
      });
      function jump(id,label){
        return h('button',{type:'button',key:id,disabled:busy,'aria-label':'定位到'+label,
          'aria-pressed':active===id,onClick:()=>active===id?revealInput():setActive(id)},label);
      }
      const messageLine=error||(offline?'进度暂未更新，意见已保留':stale.length?'分镜有变化，请核对意见':
        tooLong?'修改意见过长，请精简':target&&!live?'正在更新分镜':sent);
      const footer=count||active!==null||sent||error?h('div',{className:'px-shot-submit'},
        messageLine?h('span',{role:error?'alert':'status'},messageLine):
          h('div',{className:'px-edit-index',role:'group','aria-label':'待发送的修改'},
            whole.trim()?jump(false,'整体调整'):null,
            edited.map(({ref})=>jump(ref.id,'第 '+ref.number+' 镜'))),
        sent&&!count?null:h('button',{type:'button',disabled,onClick:submit},
          busy?'发送中…':!target?'带到对话':count?'发送 '+count+' 处修改':'发送修改')):null;
      return {active,field,busy,toggle,footer,unresolved,hasDraft:!!rows.length||!!whole,
        stale:id=>stale.some(r=>r.ref.id===id)};
    }



    function ProductionOverview({project,onPlay,expanded,activeTurn,target,sessionId,close,refresh,offline,onDraft,boardKey}){
      const edits=useShotEdits({project,sessionId,target,expanded,close,refresh,offline});
      useLayoutEffect(()=>onDraft(edits.hasDraft?boardKey:null),[onDraft,edits.hasDraft,boardKey]);
      if(!expanded)return null;
      const {shots=[],duration}=project.production??{};
      const {job,progress,flag,ready,preview,aligned,available,showShots,deciding}=productionStatus(project);
      const {quality,outstanding}=playbackState(project);
      const canReview=aligned&&preview&&!ready&&job?.state!=='running'&&job?.state!=='failed'&&!deciding&&
        !project.repair?.active&&!(project.direction?.alternatives&&!project.direction.selection);
      const queue=canReview?playbackTarget(project,quality,outstanding):null;
      const editable=edits.hasDraft||edits.active!==null||!!(activeTurn&&shots.length&&!ready&&(target||!preview));
      return h(React.Fragment,null,
        h('header',{className:'px-production-heading'},
          editable?h('div',{className:'px-board-head'},
            h('h2',null,project.title),
            h('button',{type:'button','aria-expanded':edits.active===false,disabled:edits.busy,onClick:()=>edits.toggle(false)},'整体调整'),
            h('button',{type:'button','aria-label':'关闭分镜',onClick:close},icon('close',16))):h('h2',null,project.title),
          h('p',{'aria-live':'polite'},flag,duration?` · ${duration} 秒`:'',
            showShots?' · 可预览 '+available+'/'+shots.length+' 镜':shots.length?' · '+shots.length+' 个镜头':'')),
        editable?h('div',{className:'px-board-overall'},edits.field(null)):null,
        job?.state==='failed'?h('p',{className:'px-production-empty',role:'alert'},filmProblem(job.error)):null,
        progress?h('progress',{className:'px-production-progress',value:progress.frames,max:progress.total,
          'aria-label':'成片渲染帧数'}):showShots?h('progress',{className:'px-production-progress',value:available,max:shots.length,
          'aria-label':'可预览的镜头数量'}):null,
        shots.length?h('ol',{className:'px-production-shots','aria-label':'制作分镜'},shots.map((shot,index)=>{
          const viewable=aligned&&preview&&(ready||hasShotPreview(project,shot));
          const target=queue&&viewable&&shot.status==='playback'?playbackTarget(project,quality,outstanding,shot):null;
          const label=target?'回看片段':shotStates[shot.status];
          const time=shotRange(shot),number=String(index+1).padStart(2,'0');
          const poster=shot.sample?h('img',{src:desktopUrl(`/api/compositions/${project.projectId}/evidence/${project.versionId}/${shot.sample.image}`),alt:'',loading:'lazy'}):
            h('span',{className:'px-shot-placeholder','aria-hidden':'true'},number);
          const detail=shot.issue?h('small',{className:'px-shot-issue',title:shot.issue},shot.issue):
            shot.action?h('small',{className:'px-shot-action',title:shot.action},shot.action):null;
          const state=h('span',{className:'px-shot-state','data-stage':target?'replay':shot.status},label,target?icon('play',11):null);
          const playLabel=target?'回看片段，'+shot.title:`查看${shot.title}，${label}`;
          if(!editable)return h('li',{key:shot.id},h(viewable?'button':'div',viewable?
            {type:'button',onClick:()=>onPlay(target||shot),'aria-label':playLabel}:null,poster,
            h('span',{className:'px-shot-copy'},h('strong',null,shot.title),h('small',null,time),detail),state));
          const open=edits.active===shot.id,changed=edits.stale(shot.id);
          const toggle=()=>edits.toggle(shot.id);
          const action=open?'收起':'修改';
          return h('li',{key:shot.id,className:'px-board-row','data-editing':open,'data-has-picture':!!shot.sample},
            h('button',{className:'px-board-main',type:'button',disabled:!viewable&&(edits.busy||changed),
              onClick:viewable?()=>onPlay(target||shot):toggle,
              'aria-label':viewable?playLabel:(open?'收起':'编辑')+'第 '+(index+1)+' 镜，'+shot.title},
              h('span',{className:'px-board-number'},poster,viewable?h('span',null,icon('play',11)):null),
              h('span',{className:'px-shot-copy'},
                h('span',{className:'px-shot-top'},h('strong',{title:shot.title},shot.title),
                  h('small',null,shot.sample?number+' · ':null,time,shot.status!=='planned'?' · ':null,shot.status!=='planned'?state:null)),detail)),
            h('button',{className:'px-board-toggle',type:'button',disabled:edits.busy||changed,
              'aria-label':action+'第 '+(index+1)+' 镜','aria-expanded':open,onClick:toggle},action),
            !changed?edits.field(shot,index):null);
        })):preview?null:h('p',{className:'px-production-empty'},'分镜确定后，镜头会按顺序列在这里。'),
        edits.unresolved.length?h('div',{className:'px-shot-conflicts'},edits.unresolved):null,
        editable&&edits.footer?edits.footer:
        preview||job?.state==='failed'?h('footer',{className:'px-production-footer'},
          queue?h('button',{type:'button',onClick:()=>onPlay(null)},'预览整片'):
            h('span',null,ready?'可以播放或保存到本机':job?.state==='failed'?'工程已保留':job?.state==='running'?'可以离开，导出会继续':preview?'预览会随制作更新':''),
          h('button',{type:'button',onClick:()=>onPlay(queue)},ready?'查看成片':job?.state==='failed'?'打开作品':deciding?'选择画面':
            queue?'全部回看（'+outstanding.length+' 段）':'预览视频')):null);
    }

    // The dock shares the header's session poll. Never display another
    // conversation's work or infer a completion percentage from shot count.
    const chatUpdates=new Map(),chatListeners=new Set();
    function subscribeChat(listener){
      chatListeners.add(listener);
      return ()=>chatListeners.delete(listener);
    }
    function productionLine(activity,project){
      if(!activity)return null;
      const {stage,last,bound}=activity;
      const work=bound?project:null;
      const state=work?productionStatus(work):{};
      const {shots=[],active,quality,verify}=work?.production??{};
      const repair=work?.repair?.active;
      const windows=(repair?.windows??[]).filter(w=>Number.isFinite(w.from)&&Number.isFinite(w.to));
      const region=windows.length===1?shotRange(windows[0]):windows.length?windows.length+' 处修改':'';
      if(state.job?.state==='running'){
        const p=state.progress;
        return [state.job.stage==='recovering'?'正在恢复导出':'正在本机导出',p?Math.min(99,Math.floor(100*p.frames/p.total))+'%':'',p];
      }
      if(stage==='quota')return ['模型额度已用完',state.ready?'仍可下载已有视频':state.available?'可预览已完成的镜头':work?'工程已保留':''];
      if(stage==='interrupted')return ['这一步未完成',work?'工程已保留':''];
      if(state.ready&&!activity.previous&&!repair&&!active&&
         (!stage||stage==='export'||stage==='review'||stage==='checking'||stage==='comparing'))return ['成片已就绪',''];
      const pair=activity.comparison;
      if(pair?.phase==='picture'&&pair.total>0)
        return ['正在对比画面',pair.frames+' / '+pair.total+' 帧',{...pair,label:'画面对比进度'}];
      if(pair?.phase==='confirm')return ['正在复核画面',pair.frames+' / '+pair.total+' 帧',{...pair,label:'画面复核进度'}];
      if(pair?.phase==='sound')return ['正在核对声音和修改范围',region];
      if(pair?.phase==='previous')return ['正在和上次修改对比',region];
      if(stage==='checking'||stage==='comparing')return [stage==='checking'?'复核修改结果':'对比修改前后的画面和声音',region];
      if(stage==='locating')return ['定位需要修改的片段',region];
      if(stage==='saving'&&!active)return ['正在保存画面',region];
      if(active==='testing')return ['正在逐段查看画面',region];
      if(active==='verifying')return ['正在核对画面和声音',region];
      if(active==='directing'||stage==='planning')return ['正在编排镜头',shots.length?'已规划 '+shots.length+' 镜':''];
      const task={preparing:'正在准备视频',drawing:'正在制作动画',sources:'正在整理素材',review:'正在核对成片',sampling:'正在查看画面',
        music:'正在制作音乐',voice:'正在制作旁白',mix:'正在检查混音',export:'正在准备导出'};
      if(task[stage])return [task[stage],region];
      if(state.ready&&!activity.previous)return ['成片已就绪',''];
      if(activity.previous)return ['正在处理修改',''];
      if(state.job?.state==='failed')return ['导出未完成','工程已保留'];
      if(stage==='revision'||repair||quality==='revise'||verify==='fail')return ['正在处理修改',region];
      if(state.deciding)return ['选择画面',''];
      if(state.flag==='有镜头待调整')return [state.flag,''];
      if(last==='comparing'||last==='checking')return ['已对比修改前后',region];
      if(quality==='ready_for_playback'&&verify==='pass')return ['画面和文案已核对',''];
      if(state.available)return ['已有 '+state.available+' 个镜头可预览',last==='sampling'?'已提取关键画面':''];
      if(shots.length)return ['分镜已排好',shots.length+' 个镜头'];
      return ['正在准备画面',''];
    }
    function QuickFeedback({target,hasBoard}){
      const [text,setText]=useState(''),[open,setOpen]=useState(false),[busy,setBusy]=useState(false);
      const [error,setError]=useState(''),[sent,setSent]=useState(false);
      const attempt=useRef(null),lock=useRef(false);
      useEffect(()=>{
        if(!sent)return;
        const timer=setTimeout(()=>setSent(false),2500);
        return ()=>clearTimeout(timer);
      },[sent]);
      async function submit(){
        if(lock.current||!text.trim())return;
        lock.current=true;setBusy(true);setError('');
        attempt.current??=noteId();
        try{
          await submitFeedback(target,text,attempt.current);
          attempt.current=null;setText('');setSent(true);setOpen(false);
        }catch(e){setError(e.message);}
        finally{lock.current=false;setBusy(false);}
      }
      if(hasBoard&&!open&&!text)return null;
      if(!open)return h(React.Fragment,null,
        sent&&!target.pending?h('small',null,'已发送'):null,
        h('button',{type:'button',onClick:()=>setOpen(true)},icon('chat',13),'补充要求'));
      return h('div',{className:'px-chat-note',onKeyDown:e=>e.stopPropagation()},
        h('textarea',{autoFocus:true,rows:1,maxLength:2000,value:text,disabled:busy,placeholder:'想补充什么？','aria-label':'补充要求',
          onChange:e=>{attempt.current=null;setText(e.target.value);setError('');},
          onKeyDown:e=>{
            if(e.nativeEvent.isComposing)return;
            if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void submit();}
            if(e.key==='Escape'){e.preventDefault();setOpen(false);}
          }}),
        h('button',{type:'button',disabled:busy||!text.trim(),onClick:submit},busy?'发送中…':'发送'),
        h('button',{type:'button',disabled:busy,onClick:()=>setOpen(false),'aria-label':'收起补充要求'},icon('close',14)),errorLine(error));
    }

    function ChatProgress({sessionId}){
      const entry=React.useSyncExternalStore(subscribeChat,()=>chatUpdates.get(sessionId));
      const [now,setNow]=useState(Date.now);
      useEffect(()=>{
        const timer=setInterval(()=>setNow(Date.now()),10000);
        return ()=>clearInterval(timer);
      },[]);
      if(!entry)return null;
      const {line:[stage,detail,frames],updated,error}=entry;
      const stale=!!frames&&now-entry.polledAt>20000;
      const age=Math.floor((now-updated)/60000);
      return h('div',{className:'px-chat-line',role:'status','aria-live':'polite'},
        icon('film',14),h('span',null,error||stale?'进度暂未更新':stage),
        !error&&!stale&&frames?h('progress',{value:frames.frames,max:frames.total,'aria-label':frames.label??'本机导出进度'}):null,
        !error&&!stale&&detail?h('small',null,detail):null,
        !error&&!frames&&age>0?h('small',null,age+' 分钟前更新'):null,
        !error&&entry.open?h('button',{type:'button',onClick:entry.open,'aria-haspopup':'dialog'},
          icon(entry.play?'play':entry.board?'pencil':'sample',12),entry.drafts&&!entry.play?'继续修改':entry.label):null,
        entry.feedback?.pending?h('small',null,'已收到，下一步处理'):null,
        entry.board&&entry.play?h('button',{type:'button',onClick:entry.board,'aria-haspopup':'dialog'},icon('pencil',12),entry.drafts?'继续修改':'改分镜'):null,
        entry.feedback?h(QuickFeedback,{key:entry.feedback.key,target:entry.feedback,hasBoard:!!entry.board}):null);
    }

    function NativeChatStatus({sessionId}){
      const resource=useResource(sessionId?'/api/composition-session':null,1600,{
        session:sessionId,
        nextInterval:d=>d?.activity?.comparison||d?.project?.export?.state==='running'?1000:d?.activity&&Date.now()-d.activity.updated<90000?1600:!d?.project?5000:d.project.deliveries?.[0]?.versionId===d.project.versionId?8000:2400,
      });
      const project=resource.data?.project;
      const activity=resource.data?.activity;
      const [draftFor,setDraftFor]=useState(null);
      const boardKey=JSON.stringify([sessionId,project?.projectId]);
      const drafts=draftFor===boardKey;
      const origin=useRef(null);
      function openBoard(event){
        origin.current=event.currentTarget;
        menu.current?.showPopover();
      }
      useLayoutEffect(()=>{
        const line=productionLine(activity,project);
        if(!line)return;
        const status=activity.bound&&project?productionStatus(project):null;
        const play=status&&!status.special&&!project.production?.rehearsal?.needsChoice&&
          (status.ready||status.available||project.shotPlan?.authored?.length||project.scenes?.length);
        const plan=status&&!status.special&&project.production?.shots?.length;
        const entry={line,polledAt:Date.now(),feedback:resource.data?.feedback?{...resource.data.feedback,session:sessionId}:null,updated:activity.comparison?.updated??activity.updated,error:resource.error,play,
          label:play?(status.ready?(activity.previous?'查看上一版':'看成片'):
            project.deliveries?.some(file=>file.versionId!==project.versionId)?'看修改稿':'看初版'):'看分镜',
          drafts,board:(drafts||plan&&!status.ready&&resource.data?.feedback)?openBoard:null,
          open:play?()=>watch(null):plan||drafts?openBoard:null};
        chatUpdates.set(sessionId,entry);
        for(const listener of chatListeners)listener();
        return ()=>{
          if(chatUpdates.get(sessionId)!==entry)return;
          chatUpdates.delete(sessionId);
          for(const listener of chatListeners)listener();
        };
      },[activity,project,sessionId,resource.error,resource.data?.feedback,drafts]);
      const panelId=useId();
      const [expanded,setExpanded]=useState(false);
      const [viewer,setViewer]=useState(null);
      const trigger=useRef(null);
      const menu=useRef(null);
      const dialog=useRef(null);
      useLayoutEffect(()=>{
        if(viewer&&viewer.id!==project?.projectId){dialog.current?.close();setViewer(null);}
        else if(viewer&&!dialog.current?.open)dialog.current?.showModal();
      },[viewer,project?.projectId]);
      useEffect(()=>{
        const popup=menu.current;
        if(!popup)return;
        const toggle=event=>setExpanded(event.newState==='open');
        popup.addEventListener('toggle',toggle);
        return ()=>popup.removeEventListener('toggle',toggle);
      },[project?.projectId]);
      useLayoutEffect(()=>{
        if(!expanded)return;
        const place=()=>{
          const anchor=origin.current?.isConnected?origin.current:trigger.current;
          const bounds=anchor?.getBoundingClientRect(),panel=menu.current;
          if(!bounds||!panel)return;
          const dock=anchor!==trigger.current;
          const x=dock?(bounds.left+bounds.right-panel.offsetWidth)/2:bounds.right-panel.offsetWidth;
          const y=dock&&bounds.top>window.innerHeight/2?bounds.top-panel.offsetHeight-8:bounds.bottom+8;
          const clamp=(value,limit)=>Math.max(12,Math.min(Math.round(value),limit-12));
          panel.style.right='auto';
          panel.style.left=clamp(x,window.innerWidth-panel.offsetWidth)+'px';
          panel.style.top=clamp(y,window.innerHeight-panel.offsetHeight)+'px';
        };
        place();
        const observer=new ResizeObserver(place);
        observer.observe(menu.current);
        window.addEventListener('resize',place);
        return ()=>{observer.disconnect();window.removeEventListener('resize',place);};
      },[expanded]);
      if(!project)return null;
      const {ready,label,hint,flag:status,special,job}=productionStatus(project);
      const live=activity?.bound&&job?.state!=='running'&&
        ({comparing:'对比修改',checking:'复核修改',review:'核对成片',saving:'保存画面',locating:'定位片段'})[activity.stage];
      const flag=live||status;
      const draft=!special&&!ready&&activity?.bound&&!project.production?.rehearsal?.needsChoice&&
        !!(project.shotPlan?.authored?.length||project.scenes?.length||project.production?.shots?.some(s=>s.sample));
      const direct=(special||ready)&&!drafts;
      const directLabel=ready&&activity?.previous?'查看上一版':label;
      const close=()=>menu.current?.hidePopover();
      function watch(shot){menu.current?.hidePopover();setViewer({shot,id:project.projectId});}
      return h(React.Fragment,null,
        h('button',{ref:trigger,type:'button',className:'px-session-video','data-ready':direct,
          'aria-controls':direct?undefined:panelId,'aria-expanded':direct?undefined:expanded,
          'aria-haspopup':direct?'dialog':undefined,title:direct?directLabel:'制作进度 · '+flag,
          onClick:()=>{origin.current=trigger.current;if(direct)watch(null);else menu.current?.togglePopover();}},
          icon(direct?(special?mediaKind(project):'play'):'sample',14),resource.error?'进度未更新':direct?directLabel:flag,
          !resource.error&&!direct&&hint?h('small',null,hint):null,!direct?icon('down',12):null),
        h('section',{ref:menu,id:panelId,popover:'auto',className:'px-production-popover',role:'dialog','aria-label':'影片制作进度'},
          h(ProductionOverview,{key:boardKey,boardKey,project,onPlay:watch,sessionId,expanded,close,
            target:resource.data?.feedback,activeTurn:activity?.bound,refresh:resource.refresh,offline:resource.error,onDraft:setDraftFor})),
        h('dialog',{ref:dialog,className:'px-root px-modal px-video-modal','aria-label':project.title,onClose:()=>setViewer(null)},
          viewer&&viewer.id===project.projectId?h(React.Fragment,null,
            h(Button,{tone:'quiet px-viewer-close','aria-label':'关闭预览',title:'关闭预览',onClick:()=>dialog.current?.close()},icon('close',17)),
            h(NativePlayer,{project,refresh:resource.refresh,offline:resource.error,sessionId,early:draft,initialShot:viewer.shot,onEdit:()=>dialog.current?.close()})):null));
    }

    // A return from the player needs the new thumbnail and export state together.
    // Mount both subscriptions with the list so a previous version cannot flash during reload.
    function WorkLibrary({open,openComposition,libraryView}){
      const library=useResource('/api/jobs',5000);
      const compositions=useResource('/api/compositions',5000,{
        nextInterval:d=>d?.projects?.some(p=>p.status==='running')?1600:5000,
      });
      if((!library.data&&!library.error)||(!compositions.data&&!compositions.error))
        return h('div',{className:'px-center',role:'status'},muted('读取作品…'));
      return h(Works,{items:library.data?.jobs??[],open,compositions:compositions.data?.projects??[],openComposition,libraryView,
        problem:library.error||compositions.error,refresh:()=>{library.refresh();compositions.refresh();}});
    }

    function Studio(){
      const root=useRef(null);
      const libraryView=useRef({query:'',filter:'all',searching:false,scrollTop:0,focus:null});
      function back(){setId(null);setNativeId(null);}
      useLayoutEffect(()=>{
        const el=root.current;
        const align=()=>el.toggleAttribute('data-window-edge',el.getBoundingClientRect().left<155);
        const observer=new ResizeObserver(align);
        observer.observe(el);align();
        window.addEventListener('resize',align);
        return ()=>{observer.disconnect();window.removeEventListener('resize',align);};
      },[]);
      const [id,setId]=useState(pendingWork&&!pendingWork.native?pendingWork.id:null);
      const [nativeId,setNativeId]=useState(pendingWork?.native?pendingWork.id:null);
      const onList=!id&&!nativeId;
      function open(next){libraryView.current.focus=next;setNativeId(null);setId(next);}
      function openNative(next){libraryView.current.focus=next;setId(null);setNativeId(next);}
      useEffect(()=>{
        const listener=next=>{if(!next)return;pendingWork=null;setNativeId(next.native?next.id:null);setId(next.native?null:next.id);};
        if(pendingWork)listener(pendingWork);
        watchers.add(listener);
        return ()=>watchers.delete(listener);
      },[]);
      return h('main',{ref:root,className:'px-root'+(onList?' px-library':' px-detail')},
        onList?null:h('div',{className:'px-topbar'},
          h(Button,{tone:'quiet','aria-label':'返回作品列表',onClick:back},icon('back',16),'我的作品'),
          h('span',{className:'px-brand'},h(Mark),'Pixeloop')),
        h('div',{className:'px-scroll',key:nativeId??id??'works'},nativeId?h(NativeProject,{key:nativeId,id:nativeId}):id?h(Project,{key:id,id,open}):
          h(WorkLibrary,{open,openComposition:openNative,libraryView})));
    }

    function Card({code,streaming,layout,sessionId}){
      let id,projectId;
      try {({id,projectId}=JSON.parse(code??'{}'));}catch{}
      if(typeof id!=='string'||!/^[-a-f0-9]{36}$/.test(id))id=null;
      if(typeof projectId!=='string'||!/^[-a-f0-9]{36}$/.test(projectId))projectId=null;
      const resource=useResource(id?'/api/jobs/'+id:null,id?1700:0,{
        nextInterval:d=>d?.job&&['passed','cancelled'].includes(d.job.state)?0:d?.job?.state==='running'?1700:6000,
      });
      const [watch,setWatch]=useState(false);
      const summary=useRef(null),restore=useRef(false);
      function collapse(event){
        event.preventDefault();event.stopPropagation();
        event.currentTarget.closest('.px-card')?.querySelectorAll('video,audio').forEach(media=>media.pause());
        restore.current=true;setWatch(false);
      }
      useLayoutEffect(()=>{
        if(!watch&&restore.current){
          restore.current=false;
          summary.current?.focus({preventScroll:true});
          summary.current?.scrollIntoView({block:'nearest'});
        }
      },[watch]);
      const [cycle,setCycle]=useState(0);
      const native=useResource(projectId?'/api/compositions/'+projectId:null,projectId?3500:0,{
        cycle,
        nextInterval:d=>!watch&&(d?.creative?.kind==='music'||d?.creative?.kind==='poster'||d?.deliveries?.[0]?.versionId===d?.versionId)?0:d?.export?.state==='running'?1200:d?.deliveries?.[0]?.versionId===d?.versionId?8000:3000,
      });
      const result=resource.data;
      const [message,setMessage]=useState('');
      const [busy,setBusy]=useState(false);
      async function command(action,data={}){
        if(busy)return;
        setBusy(true);setMessage('');
        try{await send('/api/jobs/'+id+'/'+action,{data});resource.refresh();}
        catch(error){setMessage(error.message);}
        finally{setBusy(false);}
      }
      if(projectId){
        const data=native.data;
        const status=data?productionStatus(data):null;
        const kind=data?mediaKind(data):'film';
        const picture=data?.evidence?.samples;
        const thumb=data?.thumbnail??picture?.[Math.floor(picture.length/2)];
        const title=status?.special?status.label:status?.ready?'查看成片':status?.flag==='可预览'?'预览视频':status?.flag;
        // A collapsed, completed card stops polling. Recheck when the user
        // opens it, not on a timer for every old message in a conversation.
        function expand(){
          if(!status.preview)return go(projectId,layout,true);
          if(status.ready||status.special)setCycle(n=>n+1);
          setMessage('');setWatch(true);
        }
        async function checkedDownload(){
          setMessage('');
          const latest=await send('/api/compositions/'+projectId,{signal:AbortSignal.timeout(15000)});
          const changed=latest.versionId!==data.versionId||latest.title!==data.title||
            (!status.special&&currentMovie(latest)?.id!==currentMovie(data)?.id);
          if(changed){
            native.refresh();
            setMessage('作品已更新，请先查看最新版本。');
            throw new DOMException('作品已更新','AbortError');
          }
          if(kind==='poster')return posterFile('/api/compositions/'+projectId,data.versionId);
          if(kind==='music')return desktopUrl('/api/compositions/'+projectId+'/delivery/'+data.versionId+'/music-wav');
          return desktopUrl('/api/compositions/'+projectId+'/exports/'+currentMovie(data).id);
        }
        const canDownload=!watch&&!!data?.versionId&&(status?.special||(status?.ready&&!!currentMovie(data)));
        const downloadKey=data?(status?.special?data.versionId:currentMovie(data)?.id):null;
        const downloadName=data?(kind==='poster'?data.title+'.png':kind==='music'?data.title+'.wav':movieName(data)):'';
        const downloadLabel=kind==='poster'?'下载图片':kind==='music'?'下载音乐':'下载视频';
        return h('section',{className:'px-root px-card','aria-label':'Pixeloop 作品卡'},
          watch&&data?h(NativePlayer,{project:data,sessionId,onEdit:()=>setWatch(false),refresh:native.refresh,compact:true,offline:native.error}):
            data?h('button',{ref:summary,type:'button',className:'px-result',onClick:expand},
              h('span',{className:'px-media-cover'},
                h(WorkCover,{kind,project:{...data,status:status.ready?'passed':'editing',thumbnail:thumb?{...thumb,versionId:data.versionId}:null}}),
                status.preview&&kind!=='poster'?h('i',null,icon('play',15)):null),
              h('span',null,h('strong',null,data.title),muted([kinds[kind],!status.special&&data.format?.duration?clock(data.format.duration):null,
                status.preview?title:status.flag,status.hint].filter(Boolean).join(' · ')),
                status.progress?h('progress',{value:status.progress.frames,max:status.progress.total,'aria-label':'导出进度'}):null),
                icon('forward',15)):muted(native.error?'作品暂时无法打开':'正在读取作品…'),
          errorLine(native.error||message),
          h('div',{className:'px-actions'},
            watch?h(Button,{tone:'quiet',onClick:collapse},icon('collapse',14),'收起预览'):null,
            native.error?h(Button,{tone:'quiet',onClick:native.refresh},'重试'):null,
            data&&status.preview?h(Button,{tone:'quiet',onClick:()=>go(projectId,layout,true)},'在作品库打开'):null,
            canDownload?h(ExportFile,{key:downloadKey,quiet:true,name:downloadName,
              url:checkedDownload},icon('download',15),downloadLabel):null));
      }
      if(streaming&&!id)return null;
      return h('section',{className:'px-root px-card','aria-label':'Pixeloop 作品卡'},
        h('div',{className:'px-section-heading'},h('strong',null,result?.job.input.title??'Pixeloop'),result?pill(result.job.state):null),
        result?progressBar(result):id?muted('读取制作进展…'):null,
        errorLine(message||resource.error),
        h('div',{className:'px-actions','aria-busy':busy},h(Button,{onClick:()=>go(id,layout)},id?'打开作品':'查看作品'),
          result?commandButton({detail:result,onCommand:command,compact:true}):null));
    }

    function apply(ctx){
      // Each draft is owned by the conversation dock for that session.
      ctx.effect(()=>{
        const style=document.createElement('style');
        style.id=STYLE;style.textContent=css;
        document.head.append(style);
        return ()=>style.remove();
      },'pixeloop: desktop style');
      ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:PANEL},Studio));
      ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id:PANEL,order:21,
        label:()=> 'Pixeloop'},LibraryIcon));
      ctx.slots.inject('sidebar.session.action',()=>ctx.slots.register({name:'sidebar.session.action',
        id:'pixeloop-new-creation-label',order:11},NewCreationLabel));
      ctx.slots.inject('conversation.input.dock',()=>ctx.slots.register({name:'conversation.input.dock',
        id:'pixeloop-creation-starters',order:25},props=>h(CreationStarters,{...props,key:props.sessionId})));
      ctx.slots.inject('conversation.input.left',()=>ctx.slots.register({name:'conversation.input.left',
        id:'pixeloop-creation-options',order:25},props=>h(CreationOptions,{...props,key:props.sessionId})));
      ctx.slots.inject('conversation.session.header.utilities',()=>ctx.slots.register({name:'conversation.session.header.utilities',
        id:'pixeloop-session-work',order:26},props=>h(NativeChatStatus,{key:props.sessionId,sessionId:props.sessionId})));
      ctx.slots.inject('conversation.chat.markdown.fence',()=>ctx.slots.register({name:'conversation.chat.markdown.fence',
        key:'pixeloop',id:'pixeloop-work-card',order:11},props=>h(Card,{...props,layout:ctx.layout})));
    }

    const css = `
.px-root,.px-starters,.px-production-popover,.px-session-video,.px-chat-line {
  --px-bg:light-dark(#f6f7f9,#121316);--px-pane:light-dark(#ffffff,#1c1d21);--px-high:light-dark(#ebedf1,#2a2c32);
  --px-fg:light-dark(#141518,#f3f4f6);--px-muted:light-dark(#5f646e,#9ca0ab);
  --px-line:light-dark(#14151814,#ffffff16);--px-soft:light-dark(#14151809,#ffffff0b);
  --px-arc:light-dark(#1d63dc,#6eb2ff);--px-danger:light-dark(#b4282e,#ffa8a2);
  --px-success:light-dark(#1f664b,#8edab9);--px-warning:light-dark(#8f571e,#edc79e);
  --px-rim:inset 0 1px 0 light-dark(#ffffffd0,#ffffff0d);
  --px-shadow:0 1px 2px light-dark(#0f172a08,#00000038),0 12px 32px -8px light-dark(#0f172a14,#00000066);
  --px-stage-shadow:0 0 0 1px light-dark(#0f172a16,#ffffff18),0 24px 60px -18px light-dark(#0f172a28,#000000a8);
  --px-font:-apple-system,BlinkMacSystemFont,"Inter","PingFang SC","Noto Sans CJK SC","Microsoft YaHei",system-ui,sans-serif;
  --px-display:"Avenir Next",var(--px-font);
  --px-copy:14px;--px-note:13px;--px-small:12px;--px-caption:clamp(15px,1.58cqw,16px);--px-title:clamp(21px,2.45cqw,28px);
  font-kerning:normal;font-optical-sizing:auto;-webkit-font-smoothing:antialiased;
}
.px-root.px-detail,.px-root.px-library{--px-bg:light-dark(#fafafb,#141518)}
.px-root {
  box-sizing:border-box;color:var(--px-fg);font:400 var(--px-copy)/1.55 var(--px-font);
  background:var(--px-bg);color-scheme:inherit;height:100%;min-height:0;display:flex;flex-direction:column;isolation:isolate;
}
.px-root *, .px-root *::before, .px-root *::after {box-sizing:border-box}
.px-root h1,.px-root h2,.px-root p,.px-root ul{margin:0}
.px-root h1,.px-root h2,.px-media-meta strong{font-family:var(--px-display);font-kerning:normal;line-break:strict}
.px-root h1{font-size:var(--px-title);font-weight:620;line-height:1.3;letter-spacing:-.018em;text-wrap:balance}
.px-root h2{font-size:18px;line-height:1.36;font-weight:600;margin:10px 0}
.px-muted{color:var(--px-muted);font-size:var(--px-note);line-height:1.55}
 .px-error{font-size:var(--px-note);color:var(--px-danger);overflow-wrap:anywhere}
.px-icon,.px-mark{flex:none;display:block}
.px-button{appearance:none;min-height:32px;padding:6px 12px;border:0;display:inline-flex;align-items:center;justify-content:center;gap:6px;
  border-radius:10px;background:var(--px-high);color:var(--px-fg);font:inherit;font-size:var(--px-copy);font-weight:520;cursor:pointer;white-space:nowrap;text-decoration:none}
.px-button.quiet{background:transparent;color:var(--px-muted)}
.px-button:hover:not(:disabled),.px-button[aria-pressed="true"]{color:var(--px-fg);background:var(--px-soft)}
.px-button:active:not(:disabled){transform:translateY(.5px)}
.px-root .px-button.primary{background:var(--px-fg);color:var(--px-bg);font-weight:590;border-radius:99px;padding-inline:16px;
  box-shadow:0 1px 2px light-dark(#0000001c,#00000050),inset 0 1px 0 light-dark(#ffffff24,#ffffff)}
.px-root .px-button.primary:hover:not(:disabled){background:color-mix(in srgb,var(--px-fg) 88%,var(--px-muted));color:var(--px-bg)}
.px-button:disabled{opacity:.48;cursor:default}
.px-template-preview{display:block;width:100%;max-height:260px;border-radius:9px;background:#07090f}
.px-root button:focus-visible,.px-root input:focus-visible,.px-root textarea:focus-visible,
.px-root select:focus-visible,.px-root summary:focus-visible{outline:2px solid var(--px-arc);outline-offset:2px}
.px-root input,.px-root textarea,.px-root select{width:100%;font:inherit;color:var(--px-fg);background:var(--px-pane);
  border:1px solid var(--px-line);border-radius:8px;padding:6px 8px}
.px-root input,.px-root select{min-height:34px}
.px-root textarea{min-height:74px;resize:vertical}
.px-root textarea::placeholder,.px-root input::placeholder{color:var(--px-muted)}
.px-root label{color:var(--px-muted);font-size:var(--px-note)}
.px-brand,.px-signature{display:inline-flex;align-items:center;gap:8px;font-family:var(--px-display);font-weight:700;letter-spacing:-.04em;font-size:16px}
.px-mark{width:1.12em;height:1.12em}
.px-nav-icon{display:block;flex:none}
.px-topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 24px 0;min-height:46px}
.px-topbar .px-button{padding:4px 0}
.px-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.px-scroll{min-height:0;overflow:auto;flex:1}
.px-creation-option{height:auto;display:inline-flex;background:none}
.px-orbit{width:63px;height:63px;border:1px solid #b5d4ff7d;border-radius:50%;position:relative;
  background:radial-gradient(circle at 55% 38%,rgba(162,207,255,.27),#122034 54%,#0b1019 77%);
  box-shadow:0 0 38px #6aa5fb2b,inset 0 0 12px #d3e7ff40}
.px-orbit::before{content:'';position:absolute;inset:10px -13px;border:1px solid #b6d5ff90;border-radius:50%;transform:rotate(-22deg) scaleY(.52)}
.px-orbit span{width:6px;height:6px;position:absolute;right:7px;top:12px;background:#e2eeff;border-radius:50%;box-shadow:0 0 11px #a6ccff}
.px-compose-options{display:flex;gap:7px;align-items:flex-end;flex-wrap:wrap}
.px-compose-options label{display:flex;align-items:center;gap:5px;background:var(--px-bg);border:1px solid var(--px-line);border-radius:8px;padding:0 8px}
.px-compose-options label>span{min-width:max-content}
.px-compose-options select,.px-compose-options input{border:0;background:transparent;padding:4px;min-height:31px;width:auto}
.px-compose-options input{width:55px}
.px-art-frames{display:flex;gap:8px;overflow-x:auto;padding:6px 0 10px}
.px-art-frames button{flex:0 0 116px;overflow:hidden;border:1px solid var(--px-line);border-radius:8px;background:var(--px-high);color:inherit;padding:0;text-align:left;cursor:pointer}
.px-art-frames button[aria-pressed="true"]{border-color:var(--px-arc)}
.px-art-frames img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover}
.px-art-frames span{display:block;font-size:11px;padding:5px 7px}
.px-art-review>label,.px-spoken-cues label{display:grid;gap:4px;margin:8px 0}
.px-spoken-cues .px-caption-option{display:flex;align-items:center;gap:6px;margin-top:3px}
.px-caption-option input{width:auto;min-height:0}
.px-art-focus{display:block;width:min(100%,480px);margin:0 0 10px;border-radius:8px}
.px-spoken-cues{grid-column:1/-1}
.px-template-fields,.px-advanced-fields{display:grid;gap:9px;grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr))}
.px-field{display:grid;gap:5px;min-width:0}
.px-advanced{border-top:1px solid var(--px-line);padding-top:8px}
.px-advanced summary{cursor:pointer;color:var(--px-muted);font-size:12px}
.px-advanced>div{margin-top:10px}
.px-audio-options .px-field{min-width:115px}
.px-submit-row{display:flex;justify-content:flex-end;align-items:center;gap:10px}
.px-file{position:relative;color:var(--px-fg)!important}
.px-file input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.px-picker{margin-top:10px;border:1px solid var(--px-line);padding:12px;border-radius:10px;background:var(--px-bg)}
.px-picker .px-tracks{max-height:210px;overflow:auto}
.px-song-audio{margin-top:8px;display:grid;gap:5px}
.px-song-audio audio{width:100%}
.px-clip-review video{display:block;width:min(100%,580px);height:auto;border-radius:8px}
.px-clip-controls{display:flex;align-items:center;gap:12px;margin:6px 0;flex-wrap:wrap}
.px-clip-controls label{display:inline-flex;align-items:center;gap:7px;white-space:nowrap;min-height:32px;cursor:pointer}
.px-clip-controls input[type=checkbox]{width:16px;height:16px;min-height:16px;flex:none;padding:0;margin:0;accent-color:var(--px-arc)}
.px-issue-review{padding:12px 0;max-width:72ch}
.px-issue-review+.px-issue-review{border-top:1px solid var(--px-line)}
.px-issue-review small{font-size:12px;font-variant-numeric:tabular-nums}
.px-issue-review>p{font-size:14px;line-height:1.55;color:var(--px-fg);margin:3px 0 5px}
.px-issue-review>.px-button.quiet{padding-left:0;color:var(--px-arc)}
.px-clip-controls [aria-pressed=true]{font-weight:650;text-decoration:underline;text-underline-offset:3px}
.px-project,.px-works{padding:26px clamp(13px,3vw,32px) 29px;margin:auto;max-width:1420px}
.px-project-header{display:flex;justify-content:space-between;align-items:end;gap:14px;flex-wrap:wrap;margin-bottom:17px}
.px-project-header h1{font-size:clamp(23px,3vw,35px)}
.px-title-line{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.px-project-header .px-muted{margin-top:4px}
.px-status{border-radius:9px;padding:3px 8px;font-size:var(--px-small);color:var(--px-muted);background:var(--px-soft);white-space:nowrap}
.px-status[data-state="review"]{color:var(--px-arc);background:color-mix(in srgb,var(--px-arc) 9%,var(--px-pane))}
.px-status[data-state="passed"]{color:var(--px-success);background:color-mix(in srgb,var(--px-success) 9%,var(--px-pane))}
.px-status[data-state="blocked"]{color:var(--px-danger);background:color-mix(in srgb,var(--px-danger) 8%,var(--px-pane))}
.px-editor{display:grid;grid-template-columns:minmax(0,1fr) minmax(215px,30%);gap:13px;align-items:start}
.px-cut,.px-inspector{background:var(--px-pane);border:1px solid var(--px-line);border-radius:13px;overflow:hidden;min-width:0}
.px-monitor{aspect-ratio:16/9;background:#07090e;display:grid;place-items:center;overflow:hidden}
.px-monitor video{width:100%;height:100%;min-width:0;min-height:0;object-fit:contain}
.px-monitor-empty{display:grid;place-items:center;gap:12px;text-align:center;padding:9px}
.px-cut-toolbar,.px-section-heading{display:flex;justify-content:space-between;align-items:center;gap:7px}
.px-cut-toolbar{padding:8px 11px}
.px-timeline{display:flex;gap:5px;padding:0 8px 9px;overflow:auto}
.px-timeline>.px-muted{padding:6px}
.px-scene{border:1px solid #b6caff30;border-radius:7px;background:var(--px-high);color:var(--px-fg);font:inherit;
  cursor:pointer;text-align:left;padding:7px 8px;min-width:81px;width:0;display:grid;min-height:52px;align-content:center;gap:3px}
.px-scene span,.px-scene small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.px-scene small{font:11px ui-monospace,monospace;color:var(--px-muted)}
.px-scene.done{background:light-dark(#daeee6,#203832);border-color:#5fb7ac50}
.px-scene[aria-pressed="true"]{border-color:var(--px-arc);background:light-dark(#dce9f8,#273950)}
.px-inspector{padding:12px;display:grid;gap:10px;font-size:12px}
.px-inspector .px-section-heading .px-button{font-size:11px;padding:4px 6px;min-height:26px}
.px-progress progress{width:100%;height:6px;accent-color:var(--px-arc);display:block}
.px-progress .px-muted{margin-top:5px}
.px-gate,.px-revise{padding:10px;border:1px solid var(--px-line);background:var(--px-soft);border-radius:8px}
.px-revise{display:grid;gap:7px}
.px-revise button{justify-self:start}
.px-evidence-list,.px-items{list-style:none;padding:0;display:grid;gap:3px}
.px-evidence-list{max-height:450px;overflow:auto}
.px-evidence-list li,.px-items li{min-width:0;border-bottom:1px solid var(--px-line);padding:6px 0;display:flex;gap:7px;align-items:center;justify-content:space-between}
.px-evidence-list .px-button{min-height:28px;font-size:11px;padding:3px 7px}
.px-modal{color:var(--px-fg);background:var(--px-pane);border:1px solid var(--px-line);border-radius:14px;padding:16px;max-width:min(90vw,710px)}
.px-modal::backdrop{background:light-dark(#272b303e,#08090b88);backdrop-filter:blur(4px)}
.px-modal img{max-width:100%;border-radius:8px;display:block;margin:10px 0}
.px-items .px-work-row{display:flex;width:100%;text-align:left;background:transparent;border:0;align-items:center;justify-content:space-between;
  border-radius:7px;padding:7px;color:var(--px-fg);cursor:pointer;font:inherit}
.px-work-row:hover{background:#9ebdf318}
.px-works>h1{margin-bottom:18px}
.px-center{padding:44px 15px;display:grid;justify-items:center;gap:8px}
.px-chat-line{display:flex;align-items:center;justify-content:center;gap:8px;padding:4px 8px;flex-wrap:wrap;
  color:var(--px-fg);font:500 13px/1.5 var(--px-font);font-variant-numeric:tabular-nums}
.px-chat-line button{display:inline-flex;align-items:center;gap:5px;color:var(--px-fg);background:var(--px-pane);
  border:1px solid var(--px-line);border-radius:999px;cursor:pointer;font:inherit;padding:4px 12px}
.px-chat-line button:hover{background:var(--px-hover)}
.px-chat-line button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.px-chat-line small{color:var(--px-muted);font-size:12px;font-weight:400}
.px-chat-line progress{width:clamp(48px,9vw,120px);height:5px;accent-color:var(--px-fg)}
.px-session-video{appearance:none;border:0;border-radius:7px;background:transparent;display:inline-flex;align-items:center;gap:7px;
  padding:5px 7px;font:inherit;font-size:12px;font-weight:560;color:inherit;cursor:pointer;white-space:nowrap}
.px-session-video:hover,.px-session-video[aria-expanded="true"]{background:color-mix(in srgb,currentColor 8%,transparent)}
.px-session-video:focus-visible{outline:2px solid #527ad1;outline-offset:2px}
.px-session-video small{font:inherit;font-variant-numeric:tabular-nums;opacity:.64}
.px-production-popover{--sheet:var(--px-pane);--ink:var(--px-fg);--sub:var(--px-muted);--line:var(--px-line);
  --accent:var(--px-arc);--hover:var(--px-soft);--success:var(--px-success);--warning:var(--px-warning);box-sizing:border-box;
  inset:52px 16px auto auto;margin:0;width:min(420px,calc(100vw - 24px));max-height:calc(100vh - 108px);
  padding:0;border:1px solid var(--line);border-radius:14px;background:var(--sheet);color:var(--ink);
  font:400 var(--px-copy)/1.45 var(--px-font);box-shadow:0 16px 50px #10182927,0 3px 12px #1018291a;overflow:auto}
.px-production-heading{padding:16px 16px 12px}
.px-production-heading h2{margin:0;color:var(--ink);font-size:16px;font-weight:600;overflow-wrap:anywhere}
.px-production-heading p{margin:5px 0 0;color:var(--sub);font-size:12px}
.px-production-progress{display:block;width:calc(100% - 32px);height:4px;margin:0 16px 10px;accent-color:var(--accent)}
.px-production-shots{list-style:none;margin:0;padding:0 9px 8px;max-height:min(48vh,355px);overflow:auto}
.px-production-shots li:not(.px-board-row)>button,.px-production-shots li:not(.px-board-row)>div,.px-board-row>.px-board-main{display:grid;grid-template-columns:68px minmax(0,1fr) auto;gap:9px;
  align-items:center;width:100%;box-sizing:border-box;border:0;background:none;border-radius:8px;padding:7px;color:var(--ink);font:inherit;text-align:left}
.px-production-shots li>button{cursor:pointer}
.px-production-shots li>button:hover{background:var(--hover)}
.px-production-shots button:focus-visible,.px-production-footer button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.px-production-shots img,.px-shot-placeholder{display:grid;place-items:center;width:68px;aspect-ratio:16/9;object-fit:cover;
  border-radius:5px;background:var(--hover);box-shadow:inset 0 0 0 1px var(--line)}
.px-shot-placeholder i{width:5px;height:5px;border-radius:50%;background:var(--sub);opacity:.42}
.px-shot-copy{min-width:0;display:grid;gap:3px}
.px-shot-copy strong,.px-shot-issue,.px-shot-action{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.px-shot-copy strong{font-weight:570}.px-shot-copy small{font-size:var(--px-small);color:var(--sub);font-variant-numeric:tabular-nums}
.px-shot-state{color:var(--sub);font-size:var(--px-small);white-space:nowrap;padding-left:3px}
.px-shot-state[data-stage="delivered"],.px-shot-state[data-stage="rendered"]{color:var(--success)}
.px-shot-state[data-stage="rework"],.px-shot-state[data-stage="blocked"],.px-shot-copy .px-shot-issue{color:var(--warning)}
.px-shot-state[data-stage="working"],.px-shot-state[data-stage="testing"],.px-shot-state[data-stage="verifying"],
.px-shot-state[data-stage="rendering"]{color:var(--accent)}
.px-production-empty{margin:0;padding:8px 16px 20px;color:var(--sub);font-size:12px}
.px-production-footer{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px 8px 16px;border-top:1px solid var(--line);color:var(--sub);font-size:11px}
.px-production-footer button{border:0;border-radius:7px;background:none;color:var(--accent);font:inherit;font-size:12px;font-weight:600;padding:6px 8px;cursor:pointer}
.px-production-footer button:hover{background:var(--hover)}
.px-production-popover:popover-open:has(.px-board-head){display:flex;flex-direction:column;width:min(468px,calc(100vw - 24px));
  max-height:min(640px,calc(100dvh - 32px));overflow:hidden;box-shadow:var(--px-shadow)}
.px-board-head,.px-shot-submit{display:flex;align-items:center;gap:8px}
.px-board-head h2{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.px-board-head button,.px-production-shots li.px-board-row>.px-board-toggle,.px-shot-conflict button,
.px-shot-field button,.px-production-popover button.px-shot-summary,.px-shot-submit button{
  display:inline-flex;align-items:center;justify-content:center;gap:5px;border:0;border-radius:8px;
  color:var(--accent);background:transparent;padding:5px 8px;width:auto;cursor:pointer;
  font:500 13px/1.45 var(--px-font);white-space:nowrap}
.px-board-head button:hover,.px-production-shots li.px-board-row>.px-board-toggle:hover,.px-shot-field button:hover,
.px-shot-conflict button:hover,.px-board-head button[aria-expanded=true]{background:var(--hover)}
.px-board-head button:last-child,.px-shot-field button{color:var(--sub);padding:6px}
.px-production-popover:has(.px-board-head) .px-production-shots{flex:1 1 auto;min-height:0;max-height:none;
  padding:1px 9px 10px;overscroll-behavior:contain;scroll-padding:6px}
.px-board-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;border-radius:10px;
  padding:2px 6px 2px 3px;column-gap:2px}
.px-board-row[data-editing=true]{background:var(--hover)}
.px-production-shots li.px-board-row>.px-board-main{display:grid;grid-template-columns:auto minmax(0,1fr);padding:6px;gap:10px}
.px-board-row .px-board-main:disabled{cursor:default;color:var(--ink)}
.px-board-number{position:relative;display:grid;place-items:center}
.px-board-number .px-shot-placeholder{width:31px;aspect-ratio:1;border-radius:8px;font-size:12px;background:var(--hover)}
.px-board-number>span:last-child:not(.px-shot-placeholder){position:absolute;display:grid;place-items:center;width:22px;
  height:22px;background:#111a;color:#fff;border-radius:50%}
.px-shot-top{display:flex;gap:2px 9px;align-items:baseline;min-width:0;flex-wrap:wrap}
.px-shot-top strong{min-width:0}
.px-board-row .px-shot-copy small{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.px-board-row[data-editing=true] .px-shot-copy :is(.px-shot-issue,.px-shot-action,strong){white-space:normal;overflow-wrap:anywhere}
.px-board-row[data-editing=true] .px-shot-copy :is(.px-shot-issue,.px-shot-action){max-height:4.45em;overflow:auto}
.px-board-overall:not(:empty){padding:0 16px 10px}
.px-board-row>:is(.px-shot-field,.px-shot-summary){grid-column:1/-1;margin:2px 5px 5px 9px}
.px-shot-field{position:relative;display:flex;min-width:0}
.px-shot-field textarea{display:block;width:100%;box-sizing:border-box;resize:none;field-sizing:content;min-height:56px;
  max-height:110px;padding:9px 32px 9px 11px;font:400 14px/1.45 var(--px-font);border:1px solid var(--line);
  border-radius:9px;outline:none;background:var(--sheet);color:var(--ink)}
.px-shot-field textarea:focus{border-color:color-mix(in srgb,var(--accent) 65%,var(--line))}
.px-shot-field textarea::placeholder{color:var(--sub)}
.px-shot-field button{position:absolute;right:4px;top:4px}
.px-production-popover button.px-shot-summary{display:flex;justify-content:start;min-width:0;max-width:100%;
  background:color-mix(in srgb,var(--accent) 7%,transparent);padding:5px 9px;gap:7px}
.px-shot-summary span{overflow:hidden;text-overflow:ellipsis}
.px-shot-summary svg{flex-shrink:0}
.px-shot-submit{flex:none;justify-content:space-between;border-top:1px solid var(--line);padding:11px 16px;min-height:32px}
.px-shot-submit>span{min-width:0;overflow-wrap:anywhere;font:400 12px/1.4 var(--px-font);color:var(--sub);max-height:4.3em;overflow:auto}
.px-shot-submit>span[role=alert]{color:var(--px-danger)}
.px-edit-index{display:flex;min-width:0;align-items:center;gap:4px;flex-wrap:wrap;max-height:64px;overflow:auto}
.px-edit-index button{font-size:12px;padding:5px 8px;color:var(--sub);background:var(--hover)}
.px-edit-index button[aria-pressed=true],.px-edit-index button:hover{background:color-mix(in srgb,var(--accent) 9%,transparent);color:var(--accent)}
.px-shot-submit>button{background:var(--ink);color:var(--sheet);font-weight:560;min-height:32px;padding-inline:14px;border-radius:10px}
.px-shot-submit>button:not(:disabled):hover{opacity:.85}
.px-shot-submit button:disabled{opacity:.4;cursor:default}
.px-shot-conflicts{padding:8px 16px;font-size:13px;max-height:26vh;overflow:auto;background:var(--hover)}
.px-shot-conflict p{margin:4px 0;overflow-wrap:anywhere;white-space:pre-wrap}
.px-production-popover:has(.px-board-head) button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
@media(max-width:410px){
  .px-board-row .px-board-number img{width:48px}
  .px-board-row .px-shot-copy small{font-size:11px}
  .px-board-row .px-shot-top{display:grid;gap:2px}
  .px-board-row .px-shot-state{display:none}
}

.px-video-modal:not([open]){display:none}
.px-video-modal{width:min(790px,calc(100vw - 28px));max-height:calc(100vh - 40px);height:auto;overflow:auto;padding:18px}
.px-video-modal .px-project,.px-card .px-project{padding:0;margin-top:0}
.px-root.px-video-modal[open]{display:block;height:fit-content;position:fixed;border-radius:20px;max-width:min(94vw,940px);padding:22px;overscroll-behavior:contain}
.px-video-modal .px-viewer-close{position:absolute;right:16px;top:20px;border-radius:50%;width:32px;padding:0;background:var(--px-soft);z-index:1}
.px-video-modal .px-project-header{padding-right:40px;flex-wrap:wrap}
.px-video-modal .px-watch .px-studio-stage .px-monitor{width:min(100%,calc(max(170px,100dvh - var(--px-reserve) - var(--px-notes-height,0px)) * var(--px-ratio)))}
.px-session-video[data-ready=true]{border-radius:99px;background:var(--px-fg);color:var(--px-pane);padding-inline:11px}
.px-session-video[data-ready=true]:hover{background:color-mix(in srgb,var(--px-fg) 82%,var(--px-muted))}
.px-shot-placeholder{font-size:13px;color:var(--sub);font-variant-numeric:tabular-nums}
.px-production-shots li+li{margin-top:2px}
.px-video-modal .px-project-header h1,.px-card .px-project-header h1{font-size:20px}
.px-native-review{color:var(--px-muted);margin-top:10px;font-size:12px}
.px-native-review summary{cursor:pointer}
.px-timing{margin:12px 0;max-width:660px}
.px-timing label{display:grid;gap:5px;font-size:12px}
.px-timing select{max-width:100%;width:100%;min-width:0}
.px-timing-scale{display:flex;justify-content:space-between;margin:12px 32px 3px 90px;font-variant-numeric:tabular-nums}
.px-timing-row{display:grid;grid-template-columns:82px minmax(52px,1fr) 26px;align-items:center;gap:8px;margin:6px 0}
.px-timing-row>span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.px-timing-track{height:17px;position:relative;background:var(--px-line);border-radius:4px;overflow:hidden}
.px-timing-track i{position:absolute;top:4px;bottom:4px;min-width:1px;border-radius:2px;background:var(--px-arc)}
.px-timing-track .px-timing-point{width:7px;height:7px;top:5px;transform:translateX(-50%) rotate(45deg);border-radius:1px}
.px-timing-track small{display:block;text-align:center;line-height:17px}
.px-timing-ranges{margin:8px 0}.px-timing-ranges p{margin:4px 0}
.px-trial-goal{display:grid;gap:4px}
.px-trial-goal strong{color:var(--px-fg);font-weight:550;font-size:14px;line-height:1.5}
.px-trial-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:10px;margin:12px 0}
.px-trial .px-section-heading{margin-bottom:6px}
.px-trial .px-section-heading strong{color:var(--px-fg)}
.px-trial{min-width:0;padding:8px;border:1px solid var(--px-line);border-radius:8px}
.px-trial video{max-width:100%;height:auto}
.px-source-input{display:inline-flex;align-items:center;flex-wrap:wrap;gap:5px}
.px-object-editor,.px-export-options{display:grid;grid-template-columns:minmax(0,1fr);gap:9px}
.px-object-fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr)) 44px;gap:6px}
.px-object-fields input[type=color],.px-form-row input[type=color]{padding:2px;cursor:pointer;max-width:48px}
.px-object-editor .px-segmented button{flex:1}
.px-scene-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
.px-scene-fields label{display:grid;align-content:start;gap:4px;color:var(--px-muted);font-size:12px}
.px-scene-fields button{align-self:end;justify-self:start}
.px-block-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px}
.px-block-tile{display:grid;gap:5px;text-align:left;cursor:pointer;padding:10px;border:1px solid var(--px-line);border-radius:8px;background:var(--px-pane);color:var(--px-fg);font:inherit}
.px-block-tile:hover{border-color:var(--px-arc)}.px-block-tile span{font-size:12px;color:var(--px-muted)}
.px-reference-editor,.px-reference-selected{display:grid;gap:8px;margin:8px 0}.px-reference-editor fieldset{margin:0;padding:10px;border:1px solid var(--px-line);border-radius:8px}
.px-reference-notes{padding:8px 10px;background:var(--px-bg);border-radius:8px}
.px-chart-fields{grid-column:1/-1;display:grid;gap:8px}.px-chart-fields>div{display:grid;grid-template-columns:2fr 1fr;gap:8px}
.px-card{height:auto;border:1px solid var(--px-line);padding:13px;min-width:0;border-radius:15px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;
  background:var(--px-pane);box-shadow:var(--px-rim),0 4px 20px -6px light-dark(#0f172a12,#00000050);margin:10px 0}
/* Settings and review share the host appearance and native keyboard controls. */
.px-creation-option{display:inline-flex;flex-direction:row;align-items:center;gap:2px;isolation:auto;position:relative}
.px-composer-tool,.px-source-count{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:28px;
  background:transparent;color:inherit;border:0;border-radius:7px;padding:0 7px;font:inherit;font-size:12px;white-space:nowrap;cursor:pointer}
.px-composer-tool[hidden]{display:none}
.px-starters{display:flex;order:1;align-items:center;justify-content:center;flex-wrap:wrap;gap:7px;padding:6px 8px 4px;
  font:450 var(--px-note)/1.45 var(--px-font);color:var(--px-fg)}
.px-starters[aria-hidden=true],[data-composer-seat]:has(.px-quick:popover-open) .px-starters{visibility:hidden;pointer-events:none}
.px-starters-brand,.px-starters button{display:inline-flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap}
.px-starters-brand{margin-right:5px;font-weight:600;letter-spacing:-.025em;color:var(--px-muted)}
.px-starters .px-mark{width:17px;height:17px}
.px-starters button{font:inherit;appearance:none;border:1px solid light-dark(#14151814,#ffffff18);
  padding:6px 12px;min-height:30px;border-radius:99px;color:inherit;cursor:pointer;background:light-dark(#ffffffb8,#ffffff07);
  transition:background .14s ease,border-color .14s ease,color .14s ease,box-shadow .14s ease}
.px-starters button:hover{background:light-dark(#1415180c,#ffffff14);border-color:light-dark(#14151822,#ffffff26)}
.px-starters button:focus-visible{outline:2px solid var(--px-arc);outline-offset:2px}
.px-starters button[aria-pressed=true]{background:var(--px-fg);color:var(--px-bg);border-color:transparent;
  box-shadow:0 1px 4px light-dark(#0000001e,#00000055)}
.px-starters button.px-starter-example{border-style:dashed;color:var(--px-arc);border-color:color-mix(in srgb,var(--px-arc) 42%,transparent);background:color-mix(in srgb,var(--px-arc) 7%,transparent)}
.px-starters button.px-starter-example:hover{background:color-mix(in srgb,var(--px-arc) 14%,transparent);border-color:color-mix(in srgb,var(--px-arc) 62%,transparent)}
@media(max-width:720px){
  .px-starters{gap:5px;font-size:12px}
  .px-starters-brand{display:none}
  .px-starters button{padding:6px 9px;gap:4px}
}
.px-composer-tool:hover,.px-source-count:hover{background:var(--px-high)}
.px-creation-option :is(.px-composer-tool,.px-source-count):focus-visible,.px-creation-option .px-file:has(input:focus-visible),.px-orientation button:focus-visible{outline:2px solid color-mix(in srgb,var(--px-fg) 68%,transparent);outline-offset:1px;background:var(--px-high)}
@media(forced-colors:active){.px-creation-option .px-file:has(input:focus-visible){outline-color:Highlight}}
.px-composer-tool[data-applied=true],.px-source-count{color:var(--px-arc);background:color-mix(in srgb,var(--px-arc) 9%,transparent)}
.px-source-count{min-width:24px;padding:0 7px}
.px-file-icon,.px-tune-icon{width:13px;height:13px;position:relative;display:block;flex:none}
.px-file-icon{width:9px;height:13px;margin:0 2px;border:1.3px solid currentColor;border-radius:2px}
.px-file-icon:after{content:'+';position:absolute;inset:-4px 0 0 0;display:grid;place-items:center;font-size:11px}
.px-tune-icon{background:linear-gradient(currentColor,currentColor) 0 4px/100% 1px no-repeat,linear-gradient(currentColor,currentColor) 0 9px/100% 1px no-repeat}
.px-tune-icon:before,.px-tune-icon:after{content:'';position:absolute;width:5px;height:5px;top:2px;left:3px;border-radius:50%;background:var(--px-pane);border:1px solid currentColor}
.px-tune-icon:after{top:7px;left:7px}
.px-source-input{position:relative;flex:none;gap:2px}
.px-source-list{position:fixed;inset:auto;margin:0;z-index:4;width:min(324px,calc(100vw - 20px));max-height:350px;overflow:auto;
  color:var(--px-fg);border:1px solid var(--px-line);border-radius:15px;background:var(--px-pane);padding:7px;
  box-shadow:0 2px 6px #11151c0a,0 12px 36px #11151c1a;font:400 13px/1.5 var(--px-font);overscroll-behavior:contain}
.px-source-list strong{display:block;font-size:12px;font-weight:560;color:var(--px-muted);margin:5px 8px}
.px-source-chip{display:flex;min-width:0;align-items:center;gap:6px;padding:5px;border-radius:9px}
.px-source-chip img{width:42px;height:38px;flex:none;object-fit:contain;border-radius:5px;background:var(--px-soft)}
.px-source-chip:hover{background:var(--px-soft)}
.px-source-chip span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.px-source-chip small{font-size:12px;font-variant-numeric:tabular-nums;color:var(--px-muted)}
.px-source-chip button{border:0;background:none;color:var(--px-muted);border-radius:7px;display:grid;place-items:center;
  cursor:pointer;width:26px;height:26px;padding:0}
.px-source-chip button.px-take-play{background:var(--px-high);color:var(--px-fg);border-radius:50%}
.px-source-chip button:hover{background:var(--px-high);color:var(--px-fg)}
.px-source-chip .px-take-up svg{transform:rotate(180deg)}
.px-take-warning{display:flex;justify-content:space-between;align-items:center;font-size:12px;gap:6px;padding:6px 7px}
.px-take-warning button{color:var(--px-arc);background:none;border:0;padding:5px;cursor:pointer;font:inherit;font-weight:550}
.px-source-count[data-warn=true],.px-take-warning{color:light-dark(#975100,#ffbf70)}
.px-source-count{font-variant-numeric:tabular-nums}
.px-root .px-quick{
  position:fixed;inset:auto;margin:0;width:min(286px,calc(100vw - 24px));padding:10px 16px;
  max-height:calc(100dvh - 20px);overflow:auto;overscroll-behavior:contain;
  font:400 14px/1.5 var(--px-font);color:var(--px-fg);background:var(--px-pane);
  border:1px solid var(--px-line);border-radius:16px;box-shadow:0 2px 6px #00000008,0 12px 45px light-dark(#1414201a,#0006)}
.px-quick:has(.px-picker){width:min(414px,calc(100vw - 24px))}
.px-quick header{display:flex;gap:4px;align-items:center;min-height:34px}
.px-quick header strong{font-weight:600;margin-right:auto}
.px-quick header .px-button{min-height:28px;padding:5px;font-size:12px}
.px-quick header .px-button:last-child{width:28px;margin-right:-6px;border-radius:50%}
.px-quick .px-quick-row{display:flex;align-items:center;justify-content:space-between;min-height:42px;gap:10px;font-size:13px}
.px-quick-row+.px-quick-row{border-top:1px solid var(--px-line)}
.px-root .px-quick-row select{border:0;background:transparent;width:auto;max-width:73%;cursor:pointer;text-align:right;padding:4px}
.px-quick .px-quick-note{display:flex;align-items:center;gap:8px;padding:5px 0;font-size:13px}
.px-root .px-quick-note input{width:16px;min-height:16px;flex:none;margin:0;accent-color:var(--px-arc)}
.px-quick .px-picker{padding:10px 0;max-height:45vh;overflow:auto}
.px-quick .px-picker audio{max-width:100%}
.px-root .px-tempo{display:grid;grid-template-columns:1fr auto;gap:6px;align-items:center}
.px-tempo span{font-size:12px;color:var(--px-muted);font-variant-numeric:tabular-nums}
.px-root .px-tempo input{grid-column:1/-1;padding:0;margin:0;accent-color:var(--px-fg);cursor:pointer}
.px-root .px-library-empty .px-button{margin-top:14px}
@media(prefers-reduced-motion:reduce){
  .px-root *,.px-starters *,.px-production-popover *{transition:none!important;animation-duration:.01ms!important;animation-iteration-count:1!important;scroll-behavior:auto!important}
}
@media(max-width:960px){.px-composer-label{display:none}.px-composer-tool{padding:0 6px}}
.px-mix-switch{display:inline-flex;align-items:center;gap:7px;margin:8px 0}.px-mix-switch input[type=checkbox]{width:16px;height:16px;min-height:16px}
.px-palette-fields{display:flex;gap:16px;flex-wrap:wrap;padding:8px 0}
.px-palette-fields label{display:flex;align-items:center;gap:5px}
.px-palette-fields input[type=color]{width:32px;height:28px;min-height:0;padding:1px;cursor:pointer}
.px-compare-labels{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0 4px;font-size:12px;color:var(--px-muted)}
.px-compare-video{width:100%;border-radius:8px;display:block;background:#111;margin-bottom:8px}
.px-result strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--px-fg)}
.px-monitor[data-clickable=true]{cursor:pointer}
.px-library-empty .px-nav-icon{color:var(--px-muted);margin-bottom:14px}
.px-result{display:grid;grid-template-columns:min(30%,145px) minmax(0,1fr) auto;align-items:center;gap:16px;
  background:transparent;border:none;border-radius:10px;padding:4px;color:var(--px-muted);font:inherit;text-align:left;cursor:pointer}
.px-result:hover{background:var(--px-soft)}
.px-result>span{display:grid;gap:4px}
.px-result .px-media-cover{border-radius:9px}
.px-result i{position:absolute;inset:0;display:grid;place-items:center;color:white;background:#0002}
.px-result i .px-icon{box-sizing:content-box;background:#1118;padding:9px;border-radius:50%}
.px-result+.px-actions{justify-content:flex-end}
.px-project>.px-monitor{border-radius:12px;color:#cad0d4}
.px-project>.px-native-review{border-top:1px solid var(--px-line);margin-top:12px;padding-top:10px}
.px-shot-state[data-stage="replay"]{color:var(--accent);display:inline-flex;align-items:center;gap:5px}
.px-shot-state[data-stage="replay"]:before{display:none}
.px-shot-state:before{content:'';display:inline-block;background:currentColor;width:5px;height:5px;border-radius:50%;margin-right:5px}
@media(max-width:910px){.px-editor{grid-template-columns:1fr}.px-inspector{max-height:none}}
@media(max-width:580px){.px-topbar{padding:8px 12px}.px-project-header{align-items:start}}
@media(prefers-reduced-motion:reduce){.px-root *{scroll-behavior:auto!important}}
.px-works-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.px-works-head>.px-actions{margin-left:auto;gap:4px}
.px-works-head h1{font-size:18px;font-weight:620;letter-spacing:0}
.px-works-head .px-button{padding:6px 9px;color:var(--px-fg)}
.px-works-head .px-search{width:min(184px,50cqw);min-height:32px;font-size:13px;border:1px solid var(--px-line);border-radius:99px;padding:4px 12px;background:var(--px-soft);transition:border-color .14s ease,background .14s ease}
.px-works-head .px-search:focus{border-color:color-mix(in srgb,var(--px-arc) 55%,var(--px-line));background:var(--px-pane)}
.px-filter-select{position:relative;display:flex;align-items:center}
.px-root .px-filter-select select{appearance:none;field-sizing:content;width:auto;padding:2px 23px 2px 9px;
  color:var(--px-muted);border:0;background:none;cursor:pointer;font-size:13px;min-height:30px}
.px-filter-select svg{position:absolute;right:6px;pointer-events:none}
.px-preset-chips{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 12px}
.px-chip{appearance:none;border:1px solid var(--px-line);border-radius:99px;background:var(--px-pane);color:var(--px-muted);
  font:inherit;font-size:12px;padding:4px 11px;min-height:28px;cursor:pointer;white-space:nowrap}
.px-chip:hover{color:var(--px-fg);border-color:var(--px-arc)}
.px-chip[aria-selected="true"],.px-chip[aria-pressed="true"]{background:color-mix(in srgb,var(--px-arc) 14%,var(--px-pane));
  color:var(--px-arc);border-color:var(--px-arc);font-weight:600}
.px-works-list .px-work-item{gap:8px;padding:4px 0}
.px-work-main{display:flex;align-items:center;gap:11px;min-width:0;flex:1}
.px-work-thumb{flex:none;width:64px;height:36px;border-radius:6px;object-fit:cover;background:var(--px-high);border:1px solid var(--px-line)}
.px-work-thumb-empty{display:grid;place-items:center;font-weight:650;font-size:14px;color:var(--px-arc)}
.px-work-copy{min-width:0;display:grid;gap:2px}
.px-work-copy strong,.px-work-copy .px-muted{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.px-work-quick{display:flex;gap:4px;flex:none}
.px-icon-btn{appearance:none;border:1px solid var(--px-line);background:var(--px-pane);color:var(--px-muted);border-radius:6px;
  padding:4px 7px;font:inherit;font-size:11px;cursor:pointer;white-space:nowrap}
.px-icon-btn:hover{color:var(--px-fg);border-color:var(--px-arc)}
.px-danger-btn:hover{color:var(--px-danger);border-color:var(--px-danger)}
.px-blocker-hint{margin:6px 0 10px;padding:8px 11px;border-radius:8px;font-size:12px;
  background:var(--px-soft);color:var(--px-fg);display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap}
.px-player-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0}
.px-rate-select{width:auto;min-height:28px;padding:2px 9px;font-size:12px}
.px-frame-clock{font-size:12px;color:var(--px-muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.px-storage-box{margin-top:10px;padding:10px;border:1px solid var(--px-line);border-radius:8px;background:var(--px-bg);display:grid;gap:6px}
.px-project>.px-monitor{position:relative}
.px-live-frame{width:100%;height:100%;border:0;display:block;background:#07090e}
.px-pick-overlay{position:absolute;inset:0;z-index:20;cursor:crosshair;background:rgba(12,18,32,.22);user-select:none}
.px-pick-banner{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:inline-flex;align-items:center;gap:8px;
  padding:5px 11px;border-radius:99px;background:rgba(15,23,42,.92);color:#f8fafc;font-size:12px;box-shadow:0 4px 14px rgba(0,0,0,.35)}
.px-pick-banner button{border:0;border-radius:99px;padding:2px 8px;background:rgba(255,255,255,.16);color:#fff;font:inherit;cursor:pointer}
.px-pick-box{position:absolute;border:2px solid var(--px-arc);background:color-mix(in srgb,var(--px-arc) 22%,transparent);border-radius:4px;pointer-events:none}
.px-scorecard{display:grid;gap:6px;margin:8px 0;max-width:460px}
.px-score-row{display:grid;grid-template-columns:84px minmax(80px,1fr) 32px;align-items:center;gap:8px;font-size:12px}
.px-score-track{height:5px;border-radius:99px;background:var(--px-high);overflow:hidden}
.px-score-track i{display:block;height:100%;border-radius:99px}
.px-lint-list{display:grid;gap:4px;margin-top:8px;font-size:12px;color:var(--px-fg)}
.px-import-check{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;padding:16px 20px;margin-bottom:20px;border-radius:14px;background:var(--px-soft);font-size:14px;overflow-wrap:anywhere}
.px-import-check .px-muted{margin:5px 0 0}
.px-works-head input[hidden]{display:none}
.px-studio-dock .px-tool-title .px-sheet-back{width:auto;gap:6px;color:var(--px-fg);background:transparent;padding:4px 0;font-size:15px;font-weight:560}
.px-studio-shell .px-choose-take{display:grid;gap:8px}
.px-choose-take .px-button[aria-pressed=true]{background:var(--px-fg);color:var(--px-pane)}
.px-studio-shell,.px-works{container-type:inline-size;width:100%;min-width:0;max-width:1560px;padding:16px clamp(12px,2vw,24px) 24px}
.px-works{max-width:1180px}
.px-studio-header{padding-bottom:2px;align-items:center;gap:8px;margin-bottom:10px}
.px-studio-header .px-muted{margin-top:1px}
.px-detail .px-studio-shell,.px-detail .px-topbar{width:100%;max-width:1380px;margin-inline:auto}
.px-unsaved{margin:8px 18px 0;padding:8px 14px;background:var(--px-soft);border-radius:12px;display:flex;
  align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:13px}
.px-detail .px-studio-header .px-button{font-size:var(--px-copy)}
.px-detail .px-studio-header .px-button.primary{min-height:37px;padding-inline:18px}
.px-detail .px-topbar .px-button{display:flex;gap:3px}
.px-detail[data-window-edge] .px-topbar{padding-left:166px}
@media(max-width:460px){.px-detail[data-window-edge] .px-brand{display:none}}
.px-detail .px-studio-shell{padding-top:16px}
.px-studio-header .px-header-meta{flex:1 1 210px}
.px-header-meta .px-title-line{gap:9px}
.px-studio-header .px-status{border:0;font-size:var(--px-small);letter-spacing:0;padding:3px 8px;border-radius:6px}
.px-studio-header h1{font-size:var(--px-title);overflow-wrap:anywhere;line-height:1.35;letter-spacing:-.012em}
.px-header-meta{min-width:0;display:grid;gap:2px}
.px-studio-layout{display:grid;grid-template-columns:minmax(0,1fr);gap:14px;align-items:start}
.px-studio-stage{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0}
.px-studio-stage .px-monitor{position:relative;width:min(100%,calc(max(240px,100vh - 316px) * var(--px-ratio)));aspect-ratio:var(--px-ratio);
  margin-inline:auto;min-width:0;min-height:0;border-radius:14px;isolation:isolate;box-shadow:var(--px-stage-shadow)}
.px-studio-stage .px-monitor :is(iframe,video){position:absolute;inset:0;width:100%;height:100%;border:0}
.px-studio-stage .px-phone-monitor{max-width:390px}
.px-canvas-status{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:10px;background:#101216;
  padding:12px;text-align:center;color:#e1e4ea;overflow-wrap:anywhere;font-size:13px}
.px-canvas-status img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:.35}
.px-canvas-status :is(span,button){position:relative}
.px-poster-proof{display:block;width:auto;max-width:100%;max-height:72vh;margin:4px auto 8px;object-fit:contain;border-radius:8px;
  box-shadow:0 0 0 1px light-dark(#0f172a14,#ffffff18),0 26px 64px -18px light-dark(#0f172a2e,#000000b0)}
.px-music-preview,.px-previous{display:grid;grid-template-columns:minmax(0,1fr);gap:16px;background:var(--px-pane);padding:18px;border-radius:12px}
.px-music-preview{max-width:780px;width:100%;margin:10px auto;padding:24px;gap:18px;border-radius:20px;
  border:1px solid var(--px-line);box-shadow:var(--px-rim),var(--px-shadow)}
.px-music-preview .px-cover-art{max-height:clamp(110px,29vh,320px);border-radius:13px;aspect-ratio:16/5;
  box-shadow:inset 0 0 0 1px light-dark(#00000014,#ffffff1a)}
.px-music-preview audio{width:100%}
.px-music-preview .px-waveform{height:clamp(56px,9.5vh,92px);padding:10px 12px;border-radius:12px}
.px-music-preview .px-multitrack{border:0}
.px-model-viewer{width:min(960px,92vw);height:min(680px,88vh);border:0;padding:0;overflow:hidden;color:var(--px-fg);background:var(--px-pane);border-radius:18px;box-shadow:0 26px 80px #0004}
.px-model-viewer[open]{display:flex;flex-direction:column}
.px-model-viewer::backdrop{background:#0007}
.px-model-viewer>.px-actions{padding:10px 14px;gap:8px;flex-wrap:wrap}
.px-model-viewer>p{margin:auto;padding:24px}
.px-model-viewer iframe{width:100%;flex:1;min-height:0;border:0;background:#10121a}
.px-studio-shell .px-button{font-size:var(--px-note);min-height:32px;padding:6px 11px;white-space:normal}
.px-studio-shell :is(input,select,textarea,button,label,details,fieldset,.px-actions){min-width:0;max-width:100%}
.px-studio-shell :is(video,img,audio){max-width:100%}
.px-studio-shell :is(input[type=range],input[type=checkbox]){accent-color:var(--px-arc)}
.px-studio-shell input[type=checkbox]{width:16px;min-height:16px}
.px-studio-shell:focus-visible{outline:1px solid var(--px-arc);outline-offset:-1px}
.px-replay{position:absolute;inset:0;display:grid;place-items:center;background:#10111688;cursor:pointer;border:0;color:white;padding:0}
.px-replay img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:.76}
.px-replay span{display:flex;align-items:center;gap:8px;padding:10px 18px;border-radius:99px;font:550 14px system-ui;position:relative;background:#111117b8}
.px-inspect-notice,.px-file-check{display:grid;gap:6px;font-size:13px}
.px-inspect-notice{padding:13px;border-radius:12px;background:color-mix(in srgb,var(--px-arc) 7%,var(--px-pane))}
.px-inspect-notice .px-actions{gap:6px;margin-top:3px}
.px-studio-dock .px-inspect-notice .px-button{font-variant-numeric:tabular-nums;background:var(--px-pane);color:var(--px-arc);min-height:28px;border-radius:9px;padding:5px 9px}
.px-studio-dock .px-inspect-notice .px-button:hover{background:var(--px-arc);color:var(--px-pane)}
.px-studio-shell .px-title-line{align-items:center}
.px-studio-header .px-muted{line-height:1.55;font-variant-numeric:tabular-nums}
.px-stage-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.px-segmented{display:inline-flex;padding:3px;border-radius:10px;background:var(--px-high);border:1px solid var(--px-line);gap:2px}
.px-segmented button{appearance:none;border:0;background:transparent;color:var(--px-muted);border-radius:7px;padding:5px 12px;font:inherit;font-size:12px;font-weight:560;cursor:pointer;white-space:nowrap}
.px-segmented button[aria-pressed="true"]{background:var(--px-pane);color:var(--px-fg);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.px-toolbar{margin-bottom:14px;min-height:32px}
.px-transport-bar{padding:6px 10px;gap:8px;margin:2px 0 0;flex-wrap:nowrap;border-radius:12px;
  background:light-dark(#ffffffcc,#1b1c20d8);border:1px solid var(--px-line);box-shadow:var(--px-rim)}
.px-transport-bar input[type=range]{appearance:none;border:0;padding:0;margin:0 4px;min-height:22px;height:22px;cursor:pointer;
  background:transparent;min-width:34px;flex:1}
.px-transport-bar input[type=range]::-webkit-slider-runnable-track{height:4px;border-radius:99px;
  background:linear-gradient(to right,var(--px-fg) var(--played),light-dark(#1415181c,#ffffff24) var(--played))}
.px-transport-bar input[type=range]::-webkit-slider-thumb{appearance:none;width:11px;height:11px;position:relative;
  margin-top:-3.5px;background:var(--px-fg);border-radius:50%;box-shadow:0 0 0 2px var(--px-pane),0 1px 4px #00000045;
  transition:transform .12s ease}
.px-transport-bar input[type=range]:hover::-webkit-slider-thumb{transform:scale(1.2)}
.px-transport-bar .px-button,.px-fine-controls .px-button{color:var(--px-fg);padding:4px 7px;border-radius:8px}
.px-transport-bar .px-button[aria-expanded=true] .px-icon{transform:rotate(180deg)}
.px-transport-bar .px-frame-clock{margin:0;color:var(--px-fg);font:520 var(--px-note)/1.4 var(--px-font);font-variant-numeric:tabular-nums;letter-spacing:-.01em}
.px-root .px-transport-bar .px-rate-select{appearance:none;-webkit-appearance:none;min-height:26px;background:var(--px-soft);
  border:1px solid transparent;border-radius:7px;padding:2px 9px;width:auto;font-size:12px;font-weight:560;
  font-variant-numeric:tabular-nums;text-align:center;cursor:pointer;color:var(--px-fg);transition:background .14s ease,border-color .14s ease}
.px-root .px-transport-bar .px-rate-select:hover{background:var(--px-high);border-color:var(--px-line)}
.px-fine-controls{gap:4px}
.px-buffering{position:absolute;bottom:16px;color:white;background:#121214b3;border-radius:10px;font-size:13px;padding:7px 14px}
.px-studio-dock{background:var(--px-pane);border:1px solid var(--px-line);border-radius:18px;overflow:hidden;min-width:0;box-shadow:var(--px-shadow)}
.px-tool-title{display:flex;align-items:center;justify-content:space-between;padding:17px 16px 0 19px;font-size:16px}
.px-tool-title .px-button{padding:4px;background:var(--px-soft);min-height:26px;width:26px;border-radius:50%}
.px-simple .px-dock-body{padding:0 18px 6px;gap:0}
.px-simple .px-inspector-head{padding:12px 10px 9px 18px;display:flex;align-items:center;gap:10px}
.px-inspector-head strong{font-size:15px;font-weight:600}
.px-inspector-head [role=status]{font-size:12px;color:var(--px-muted);margin-left:auto}
.px-inspector-head>.px-button{width:30px;min-height:30px;padding:0;border-radius:50%}
.px-simple .px-dock-body>div+div,.px-simple .px-format+div{border-top:1px solid var(--px-line)}
.px-simple label.px-format,.px-simple .px-object-editor label,.px-simple label.px-volume{
  min-width:0;display:grid;align-items:center;grid-template-columns:38px minmax(0,1fr);gap:9px;
  color:var(--px-fg);font-weight:450;font-size:13px}
.px-simple label.px-format{grid-template-columns:auto minmax(0,1fr);min-height:45px;padding-block:3px}
.px-root .px-simple label.px-format select{width:auto;max-width:100%;min-width:0;justify-self:end;
  padding:5px 3px;cursor:pointer;background:transparent;color:var(--px-fg);font-weight:500;text-align:right}
.px-simple .px-object-editor{padding:13px 0;gap:8px}
.px-simple .px-object-editor textarea{resize:none;min-height:48px}
.px-simple .px-object-editor :is(input,textarea){width:100%;min-width:0;margin:0}
.px-volumes{padding:9px 0}
.px-simple label.px-volume{grid-template-columns:38px minmax(0,1fr) 40px;min-height:38px}
.px-volume span:first-child{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.px-volume span:last-child,.px-edit-moment span{color:var(--px-muted);font-size:12px;font-variant-numeric:tabular-nums;text-align:right}
.px-root .px-simple .px-volume input[type=range]{width:100%;min-width:0;min-height:25px;cursor:pointer;accent-color:var(--px-fg);margin:0;padding:0}
.px-simple .px-edit-moment{display:flex;align-items:center;justify-content:space-between;min-height:47px}
.px-simple .px-edit-moment .px-button{font-size:13px;font-weight:500;color:var(--px-arc);padding:6px 0;gap:4px}
.px-simple .px-edit-moment .px-button:hover{background:transparent;text-decoration:underline}
.px-simple .px-dock-body>.px-actions{padding:10px 0}
.px-current-shot{display:grid;gap:4px;padding:12px 14px;background:var(--px-soft);border-radius:12px;font-size:13px}
.px-current-shot .px-muted:last-child{margin-top:5px}
.px-media-controls{border:0;min-width:0;margin:0}
.px-tool-title [role=status]{margin-left:auto;margin-right:10px;font-size:12px;color:var(--px-muted)}
.px-dock-body{padding:16px 18px 18px;display:grid;align-content:start;grid-template-columns:minmax(0,1fr);gap:14px;overflow-wrap:anywhere}
.px-new-mix{display:grid;gap:9px;font-size:13px;font-weight:540}
.px-new-mix select{flex:1}
.px-studio-dock :is(input,select,textarea):not([type=range],[type=color],[type=checkbox]){
  font-size:13px;padding:8px 10px;border-radius:9px;color:var(--px-fg);background:var(--px-soft);border:1px solid transparent}
.px-studio-dock details>summary{font-size:var(--px-copy);display:flex;justify-content:space-between;align-items:center;
  cursor:pointer;gap:10px;color:var(--px-fg);font-weight:510;list-style:none;padding:4px 0;min-height:30px}
.px-studio-dock summary::after{content:'';height:6px;width:6px;border-right:1.5px solid var(--px-muted);
  border-bottom:1.5px solid var(--px-muted);transform:rotate(-45deg);margin:0 4px;flex:none}
.px-studio-dock details[open]>summary::after{transform:rotate(45deg)}
.px-studio-dock summary::-webkit-details-marker{display:none}
.px-studio-dock .px-native-review{color:var(--px-muted);font-size:var(--px-note);line-height:1.6}
.px-check-queue{display:grid;gap:12px}
.px-review-stage .px-review-cover,.px-review-stage .px-clip-review video{display:grid;place-items:center;position:relative;overflow:hidden;width:100%;height:auto;aspect-ratio:var(--px-ratio);background:#101114;object-fit:contain;border-radius:14px}
.px-review-cover img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:.78}
.px-review-cover .px-button,.px-review-cover .px-muted{position:relative;border-radius:99px;background:#121317e8;color:#fff;padding:10px 20px}
.px-review-stage .px-clip-controls{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:10px}
.px-review-stage .px-clip-controls .px-muted{margin:0}
.px-fix-list{display:grid;gap:9px;min-width:0}
.px-fix-list button[aria-pressed]{display:grid;text-align:left;gap:5px;color:var(--px-fg);background:var(--px-soft);padding:12px 13px;line-height:1.55;border:0;border-radius:12px}
.px-fix-list button[aria-pressed=true]{box-shadow:inset 0 0 0 1px var(--px-arc)}
.px-fix-list button[aria-pressed]:hover{background:var(--px-high)}
.px-fix-list strong{font-size:var(--px-copy)}
.px-fix-list span{font-size:var(--px-note);color:var(--px-muted);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.px-fix-list button[aria-pressed=true] span{display:block}
.px-check-queue .px-clip-controls{display:flex;gap:6px;flex-wrap:wrap}
.px-check-queue .px-clip-controls .px-muted{width:100%;margin:0}
.px-dock-body .px-native-timeline>.px-native-review{margin:0;border-top:1px solid var(--px-line);padding-top:9px}
.px-studio-shell :is(.px-native-review,.px-export-options) p{margin-block:3px}
.px-studio-shell .px-native-review button{font-size:var(--px-note)}
.px-dock-body .px-object-fields{padding:4px 0}
.px-panel-note{display:grid;gap:6px;line-height:1.6;font-size:13px}
.px-panel-note .px-button{justify-self:start}
.px-panel-note [role=status]{color:var(--px-arc);font-size:12px}
.px-studio-shell .px-studio-header{margin-bottom:18px}
.px-studio-header .px-actions{gap:8px}
.px-studio-header .px-button.quiet:hover,.px-inspector-head>.px-button:hover{background:var(--px-soft)}
.px-studio-header .px-button:is([aria-label=撤销],[aria-label=重做]){height:32px;width:32px;padding:0;border-radius:50%}
.px-preview-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px;flex-wrap:wrap;
  color:var(--px-muted);font-size:var(--px-note);font-variant-numeric:tabular-nums}
.px-preview-head .px-button{min-height:28px;padding:3px 8px;font-size:var(--px-note)}
.px-studio-dock.px-simple{border-radius:16px;box-shadow:0 2px 12px #00000004}
@media(prefers-reduced-motion:no-preference){
  .px-simple .px-button{transition:background-color .12s ease}
}

@container(min-width:665px){
  .px-studio-stage:has(.px-preview-head) .px-monitor{width:min(100%,calc(max(240px,100vh - 250px) * var(--px-ratio)))}
}
@container(max-width:664px){
  .px-studio-layout:not(.px-focus-layout) .px-studio-stage .px-monitor{width:min(100%,calc(max(170px,39vh) * var(--px-ratio)))}
  .px-studio-layout:not(.px-focus-layout) .px-preview-head{min-height:22px}
}

.px-dock-body>*,.px-native-timeline>*{min-width:0}
.px-dock-body details>summary{cursor:pointer;line-height:1.6}
.px-dock-body details[open]>summary{margin-bottom:8px}
.px-dock-body .px-scene-fields{grid-template-columns:repeat(auto-fit,minmax(min(170px,100%),1fr))}
@container (min-width:665px){
  .px-studio-layout:not(.px-focus-layout){grid-template-columns:minmax(0,1fr) clamp(258px,29cqw,328px);gap:clamp(12px,1.6cqw,20px)}
  .px-dock-body{max-height:max(225px,calc(100vh - 246px));overflow:auto;overscroll-behavior:contain}
}
@container (max-width:500px){
  .px-studio-shell .px-button{font-size:12px;padding:4px 7px}
  .px-studio-header h1{font-size:17px}
  .px-dock-body{padding:10px}
  .px-frame-clock{font-size:11px}
  .px-transport-bar{gap:4px;padding:4px 6px}
  .px-toolbar{justify-content:center}
  .px-toolbar>.px-muted{display:none}
  .px-studio-shell .px-actions{gap:4px}
  .px-works-head>.px-actions{width:auto}
  .px-works-head .px-search{min-width:92px;flex:1}
}
@container(max-width:370px){
  .px-transport-bar .px-button[aria-expanded] svg{display:none}
  .px-root .px-transport-bar .px-rate-select{max-width:48px}
  .px-transport-bar{flex-wrap:wrap}
}
.px-dock-body>.px-native-review{margin-top:0;border-top:0;padding-top:0}
.px-dock-body>.px-native-review+.px-native-review{border-top:1px solid var(--px-line);padding-top:10px}
.px-delivery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
.px-delivery-tile{appearance:none;display:grid;gap:3px;text-align:left;padding:11px 12px;border-radius:10px;border:1px solid var(--px-line);background:var(--px-bg);color:var(--px-fg);font:inherit;cursor:pointer;transition:border-color .15s,background .15s}
.px-delivery-tile:hover{border-color:var(--px-arc);background:color-mix(in srgb,var(--px-arc) 8%,var(--px-pane))}
.px-delivery-tile strong{font-size:13px;font-weight:620}
.px-delivery-tile span{font-size:11px;color:var(--px-muted)}
.px-library .px-scroll{position:relative;isolation:isolate;container-type:inline-size}
.px-library .px-works{max-width:1240px;padding:clamp(34px,5cqw,61px) clamp(20px,5cqw,72px) 44px}
.px-library[data-window-edge] .px-works{padding-top:max(56px,5cqw)}
.px-library .px-works-head{margin-bottom:22px}
.px-library .px-works-head h1{font-size:clamp(23px,2.7cqw,30px);letter-spacing:-.015em;line-height:1.25;font-weight:600}
.px-library .px-works-head>.px-filter-select{margin-left:5px}
.px-library .px-works-head .px-button{border-radius:99px;min-height:34px}
.px-library .px-works-head .px-button:last-child{background:var(--px-soft);padding-inline:14px}
.px-library .px-works-head .px-button:last-child:hover{background:var(--px-high)}
.px-watch .px-studio-stage{--px-reserve:266px;width:min(100%,calc(max(200px,100vh - var(--px-reserve)) * var(--px-screen-ratio,1.7778)));margin-inline:auto;gap:9px}
.px-blocker-hint~.px-watch .px-studio-stage,.px-progress~.px-watch .px-studio-stage{--px-reserve:316px}
.px-studio-header .px-status[data-state=editing]{background:var(--px-soft);color:var(--px-muted)}
.px-studio-stage:not(:has(.px-chapters)) .px-monitor{margin-bottom:2px}
.px-watch .px-studio-stage .px-monitor{width:min(100%,calc(max(200px,100dvh - var(--px-reserve) - var(--px-notes-height,0px)) * var(--px-ratio)));border-radius:17px}
.px-studio-header:has(~.px-watch){margin-bottom:20px}
.px-studio-header:has(~.px-watch) h1{font-size:var(--px-title);line-height:1.35}
.px-studio-header:has(~.px-watch) .px-actions{gap:12px}
.px-studio-header:has(~.px-watch) .px-button{border-radius:99px;padding:8px 16px}
.px-studio-header:has(~.px-watch) .px-button.quiet{color:var(--px-fg);background:var(--px-soft)}
.px-studio-header:has(~.px-watch) .px-button.quiet:hover{background:var(--px-high)}
.px-creation-option:not(:has(.px-source-input,.px-composer-tool:not([hidden]),.px-quick:popover-open)){display:none}
.px-env-notice{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;
  padding:13px 16px;margin-bottom:18px;border-radius:14px;background:var(--px-pane);border:1px solid var(--px-line);box-shadow:var(--px-rim)}
.px-env-notice>div{display:grid;gap:3px;min-width:0;flex:1 1 240px}
.px-env-notice strong{font-size:13.5px;font-weight:600;color:var(--px-warning)}
.px-library-empty{display:grid;justify-items:center;text-align:center;margin:clamp(45px,28vh,350px) auto 30px;
  max-width:465px;gap:0;text-wrap:balance;line-height:1.65}
.px-library-empty:has(.px-empty-starters){max-width:600px;margin:clamp(30px,13vh,170px) auto 30px}
.px-library-empty>.px-nav-icon{box-sizing:content-box;padding:13px;border-radius:16px;background:var(--px-pane);
  border:1px solid var(--px-line);box-shadow:var(--px-rim),var(--px-shadow);color:var(--px-fg);margin-bottom:18px}
.px-empty-starters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px;width:100%;margin-top:24px;text-align:left}
@media(max-width:560px){.px-empty-starters{grid-template-columns:1fr}}
.px-empty-card{appearance:none;border:1px solid var(--px-line);border-radius:14px;background:var(--px-pane);color:var(--px-fg);
  padding:15px 16px;display:grid;gap:7px;cursor:pointer;font:inherit;text-align:left;
  box-shadow:var(--px-rim),0 2px 10px -4px light-dark(#0f172a0c,#00000048);
  transition:border-color .16s ease,background .16s ease,transform .16s ease,box-shadow .16s ease}
.px-empty-card:hover{border-color:color-mix(in srgb,var(--px-arc) 50%,var(--px-line));
  background:color-mix(in srgb,var(--px-arc) 4%,var(--px-pane));transform:translateY(-1.5px);
  box-shadow:var(--px-rim),0 12px 26px -10px light-dark(#0f172a1c,#00000070)}
.px-empty-card:focus-visible{outline:2px solid var(--px-arc);outline-offset:2px}
.px-empty-card-head{display:flex;align-items:center;gap:9px;font-size:14px}
.px-empty-card-head::after{content:'↗';margin-left:auto;font-size:13px;color:var(--px-muted);transition:transform .16s ease,color .16s ease}
.px-empty-card:hover .px-empty-card-head::after{color:var(--px-fg);transform:translate(1.5px,-1.5px)}
.px-empty-card-head .px-icon{box-sizing:content-box;padding:5px;border-radius:8px;background:var(--px-soft);
  border:1px solid var(--px-line);margin:0;color:var(--px-fg);flex:none}
.px-empty-card-head strong{font-size:14px;font-weight:620;letter-spacing:-.01em;margin:0}
.px-empty-card small{font-size:12.5px;line-height:1.55;color:var(--px-muted)}
.px-library-empty>.px-icon{margin:0 auto 14px;color:var(--px-muted)}
.px-library-empty>strong{font-size:19px;font-weight:610;letter-spacing:-.015em;margin-bottom:8px}
.px-library-empty .px-muted{font-size:13.5px;line-height:1.75}
.px-form-row{display:flex;gap:10px;align-items:end;flex-wrap:wrap}
.px-form-row label{min-width:0;flex:1 1 105px;display:grid;gap:4px}
.px-form-row :is(select,input){min-width:0;font-size:13px}
.px-options summary{cursor:pointer;color:var(--px-muted);font-size:12px}
.px-options[open] .px-form-row{margin-top:8px}
.px-works-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,255px),1fr));gap:28px 22px}
.px-media-card{display:grid;position:relative;min-width:0}
.px-media-card.px-unavailable{padding:18px;align-content:center;gap:8px;background:var(--px-pane);border-radius:12px;overflow-wrap:anywhere}
.px-media-card.px-unavailable .px-actions{display:flex;flex-wrap:wrap;gap:6px}
.px-media-open{appearance:none;border:0;border-radius:14px;background:transparent;color:inherit;font:inherit;
  text-align:left;padding:0;cursor:pointer;display:grid;grid-template-rows:auto 1fr;min-width:0}
.px-media-cover{position:relative;aspect-ratio:16/9;background:var(--px-high);overflow:hidden;border-radius:14px;
  box-shadow:inset 0 0 0 1px light-dark(#0f172a14,#ffffff18),0 4px 16px -6px light-dark(#0f172a14,#00000058);
  transition:transform .22s cubic-bezier(.22,1,.36,1),box-shadow .22s ease}
.px-media-open:hover .px-media-cover{transform:translateY(-2px);
  box-shadow:inset 0 0 0 1px light-dark(#0f172a24,#ffffff2a),0 14px 30px -10px light-dark(#0f172a22,#00000084)}
.px-hover-cover,.px-hover-cover video{position:absolute;inset:0;width:100%;height:100%}
.px-hover-cover{container-type:inline-size}
.px-draft-cover{position:relative;height:100%;padding:9% 9% 16%;display:flex;flex-direction:column;justify-content:center;gap:3.5cqw;
  background:radial-gradient(ellipse 90% 110% at 100% 0%,color-mix(in srgb,var(--cover-color) 32%,transparent),transparent 65%),
    linear-gradient(155deg,#181b25 0%,#0e1017 100%);color:#f3f5f8}
.px-draft-cover::after{content:'';position:absolute;inset:10px;border-radius:8px;border:1px solid rgba(255,255,255,.06);pointer-events:none}
.px-draft-cover span{max-width:65%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:3.6cqw;
  letter-spacing:.14em;font-weight:620;text-transform:uppercase;color:color-mix(in srgb,var(--cover-color) 60%,#e2e8f0)}
.px-draft-cover strong{font:620 7.1cqw/1.24 var(--px-display);letter-spacing:-.02em;text-wrap:balance;overflow-wrap:anywhere;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.px-hover-cover video{object-fit:contain;background:#101012;pointer-events:none;transition:opacity .16s ease}
.px-cover-progress{position:absolute;inset:auto 0 0;width:100%;height:5px;accent-color:var(--px-arc)}
.px-media-cover img,.px-cover-art{width:100%;height:100%;object-fit:cover;display:block}
@media(prefers-reduced-motion:no-preference){
  .px-media-cover :is(img,canvas){transition:transform .32s ease}
  .px-media-open:hover .px-media-cover :is(img,canvas){transform:scale(1.03)}
  .px-button{transition:background .14s ease,color .14s ease,border-color .14s ease,box-shadow .14s ease,transform .1s ease}
}
.px-compact-toggle{display:flex;justify-content:center}
.px-media-cover-empty{width:100%;height:100%;display:grid;place-items:center;background:var(--px-high)}
.px-media-cover-empty span{font-size:32px;font-weight:650;color:var(--px-muted)}
.px-media-cover .px-media-badge{position:absolute;top:11px;right:11px;border-radius:7px;padding:3px 8px;
  font-size:11.5px;font-weight:530;background:rgba(14,15,19,.74);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);
  backdrop-filter:blur(12px);color:#f3f4f6}
.px-media-cover .px-media-badge[data-state="blocked"]{background:#6b1d1ce8;color:#fff}
.px-media-spec{position:absolute;left:11px;bottom:11px;display:inline-flex;align-items:center;gap:6px;padding:3.5px 8.5px;
  border-radius:7px;font-size:11.5px;font-weight:530;background:rgba(14,15,19,.72);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);
  color:#f3f4f6;backdrop-filter:blur(12px);font-variant-numeric:tabular-nums}
.px-media-meta{padding:11px 34px 0 2px;display:grid;gap:2px;min-width:0}
.px-media-meta strong{font-size:var(--px-caption);line-height:1.4;font-weight:600;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.px-card-options{position:absolute;right:0;bottom:19px;display:grid;place-items:center;width:30px;height:30px;border-radius:50%;
  border:0;background:transparent;cursor:pointer;color:var(--px-muted)}
.px-card-options:hover,.px-card-options[aria-expanded=true]{background:var(--px-high);color:var(--px-fg)}
.px-filmstrip{height:44px;border-radius:7px;background-size:100% 100%;background-repeat:no-repeat;cursor:pointer;
  border:1px solid color-mix(in srgb,var(--px-line) 80%,transparent);opacity:.92}
.px-filmstrip:hover{opacity:1}
.px-kinetic-preview{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px;padding:10px;border-radius:9px;
  background:#090c14;border:1px solid rgba(255,255,255,.1)}
.px-kw{appearance:none;border:0;background:transparent;color:rgba(255,255,255,.5);font:600 13px/1.3 inherit;
  padding:2px 5px;border-radius:5px;cursor:pointer}
.px-kw.spoken{color:#fff}
 .px-kw.active{color:var(--px-pane);background:var(--px-arc);transform:scale(1.06)}
.px-kw.emp{font-weight:800}
.px-playhead{position:absolute;top:0;bottom:0;width:1.5px;background:var(--px-arc);transform:translateX(-.75px);pointer-events:none;z-index:5}
.px-playhead::before{content:'';position:absolute;top:0;left:50%;transform:translateX(-50%);width:6px;height:6px;border-radius:50%;background:var(--px-arc)}
.px-kit-grid{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.px-kit-chip{display:inline-flex;align-items:center;border:1px solid var(--px-line);border-radius:99px;background:var(--px-bg);overflow:hidden}
.px-kit-apply{appearance:none;border:0;background:transparent;color:var(--px-fg);font:inherit;font-size:12px;padding:4px 10px;
  display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.px-kit-apply:hover{background:color-mix(in srgb,var(--px-arc) 12%,transparent)}
.px-swatches{display:inline-flex;gap:2px}
.px-swatches i{width:9px;height:9px;border-radius:50%;border:1px solid rgba(128,128,128,.35)}
.px-kit-del{appearance:none;border:0;border-left:1px solid var(--px-line);background:transparent;color:var(--px-muted);
  padding:4px 7px;cursor:pointer;font:inherit;font-size:12px}
.px-kit-del:hover{color:var(--px-danger)}

.px-sheet,.px-media-actions{position:fixed;inset:auto;background:var(--px-pane);color:var(--px-fg);font:inherit;
  border:1px solid var(--px-line);box-shadow:var(--px-rim),0 3px 12px #00000018,0 24px 64px -12px light-dark(#0f172a28,#000000a0)}
.px-sheet{inset:0;margin:auto;width:min(396px,calc(100vw - 36px));max-height:calc(100dvh - 44px);
  padding:0;border-radius:20px;overscroll-behavior:contain}
.px-sheet::backdrop{background:light-dark(#17202c35,#0007);backdrop-filter:blur(3px)}
.px-sheet-inner,.px-sheet form{display:grid;min-width:0;gap:16px}
.px-sheet-inner{padding:24px;overflow-wrap:anywhere}
.px-sheet-inner h2{font-size:18px;font-weight:610;margin:0}
.px-sheet-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px}
.px-sheet-actions .px-muted{margin-right:auto;font-size:12px}
.px-sheet .px-button{border-radius:20px;padding:7px 16px}
.px-sheet .px-button.px-destructive{background:#c33030;color:white}
.px-sheet .px-button.px-destructive:hover:not(:disabled){background:#ac2525;color:white}
.px-sheet .px-history-list{display:grid;list-style:none;max-height:52dvh;overflow:auto;padding:0 3px;overscroll-behavior:contain}
.px-history-list li{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 0;border-top:1px solid var(--px-line)}
.px-history-list li>div{min-width:0}
.px-history-list li>.px-muted{white-space:nowrap}
.px-history-list strong{display:block;font-size:14px;font-weight:520}
.px-history-list .px-button{font-size:13px;padding:5px 12px}
.px-media-actions{padding:5px;margin:0;border-radius:13px;min-width:158px;max-width:min(280px,90vw);max-height:calc(100dvh - 16px);overflow:auto}
.px-media-actions:popover-open{display:grid}
.px-media-actions .px-button{min-height:33px;color:var(--px-fg);font-size:14px;justify-content:flex-start;gap:10px;
  border-radius:8px;background:transparent;font-weight:440;padding-inline:11px}
.px-media-actions .px-button.px-danger-btn{color:var(--px-danger);margin-top:6px;position:relative}
.px-media-actions .px-danger-btn:before{content:'';position:absolute;left:9px;right:9px;top:-4px;border-top:1px solid var(--px-line)}
.px-media-actions .px-button:hover:not(:disabled){background:var(--px-soft)}
.px-media-actions .px-error{padding:7px 10px}
.px-spinner{display:inline-block;height:14px;width:14px;flex:none;border-radius:50%;border:2px solid currentColor;
  border-right-color:transparent;animation:px-rotate 850ms linear infinite}
@keyframes px-rotate{to{transform:rotate(360deg)}}
.px-keep-draft{font-size:13px;color:var(--px-muted)}
.px-keep-draft img{width:44px;height:26px;object-fit:cover;border-radius:5px}
.px-keep-draft button[aria-label]{padding:5px 7px;background:transparent;border-color:transparent}
.px-keep-draft button:disabled{cursor:default;opacity:.5}
.px-root .px-studio-header{align-items:center;gap:10px 16px}
.px-root .px-studio-header .px-header-meta{flex:1 1 240px;min-width:0;overflow-wrap:anywhere}
.px-root .px-studio-header h1{font-size:var(--px-title);line-height:1.3}
.px-root .px-studio-header .px-actions{gap:8px}
.px-root .px-studio-header .px-button{border-radius:99px;padding:8px 15px}
.px-studio-header .px-button.quiet{background:var(--px-soft);color:var(--px-fg)}
.px-root .px-studio-header .px-button.quiet:hover{background:var(--px-high)}
.px-watch .px-studio-stage{--px-reserve:256px;width:100%;min-width:0;max-width:1180px;margin-inline:auto}
.px-watch .px-studio-stage:has(.px-timeline){--px-reserve:444px}
.px-watch .px-transport-bar,.px-timeline,.px-watch .px-frame-notes{width:min(100%,max(600px,calc(max(200px,100dvh - var(--px-reserve)) * var(--px-screen-ratio))));justify-self:center}
.px-root .px-timeline,.px-multitrack{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0;align-items:center}
.px-timeline{border:1px solid var(--px-line);border-radius:13px;padding:10px 12px;background:var(--px-pane);box-shadow:var(--px-rim)}
.px-mt-scenes{position:relative;display:flex;gap:6px;overflow:auto;overscroll-behavior-x:contain;padding:1px;scrollbar-width:thin}
.px-mt-clip{flex:1 0 95px;min-width:0}
.px-mt-clip>button{width:100%;height:100%;display:grid;grid-template-columns:minmax(0,1fr);gap:2px 8px;padding:8px 11px;
  font:inherit;line-height:1.38;text-align:left;border-radius:9px;color:var(--px-fg);border:1px solid transparent;
  background:var(--px-soft);cursor:pointer;transition:background .14s ease,border-color .14s ease,box-shadow .14s ease}
.px-mt-clip button:has(img:not([hidden])){grid-template-columns:36px minmax(0,1fr)}
.px-mt-clip img{grid-row:span 2;width:36px;align-self:center;aspect-ratio:1;object-fit:cover;border-radius:6px}
.px-mt-clip button:hover{background:var(--px-high)}
.px-mt-clip>button[aria-pressed=true]{border-color:color-mix(in srgb,var(--px-arc) 48%,var(--px-line));
  background:light-dark(#ffffff,#242730);
  box-shadow:inset 3px 0 0 var(--px-arc),0 2px 8px -3px light-dark(#0f172a18,#00000060)}
.px-mt-clip>button:focus-visible{outline-offset:-3px}
.px-mt-clip strong{font-size:var(--px-note);font-weight:560;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.px-mt-clip span{font-size:11.5px;line-height:1.35;color:var(--px-muted);font-variant-numeric:tabular-nums}
.px-fine-controls{display:flex;align-items:center;gap:4px;padding-top:2px;border-top:1px solid var(--px-line)}
.px-fine-controls .px-button:last-of-type{margin-left:auto;color:var(--px-muted);font-weight:480}
.px-fine-controls .px-frame-clock{margin:0;font:520 12px var(--px-font);color:var(--px-muted);font-variant-numeric:tabular-nums}
.px-fine-controls:has(.px-error){flex-wrap:wrap}
.px-fine-controls .px-error{flex-basis:100%}
.px-waveform{position:relative;display:flex;align-items:center;cursor:pointer;height:42px;gap:2px;overflow:hidden;
  padding:6px 8px;border-radius:9px;background:var(--px-bg);border:1px solid var(--px-line)}
.px-waveform i{flex:1;min-width:0;border-radius:99px;background:light-dark(#1415182e,#ffffff2e);opacity:1;transition:background .12s ease}
.px-waveform i[data-past=true]{background:var(--px-fg);opacity:.92}
.px-root .px-filmstrip{width:100%;height:42px;object-fit:fill}
.px-video-modal .px-timeline img{margin:0}
.px-root .px-frame-notes+.px-timeline{padding-block:6px;gap:5px}
.px-frame-notes+.px-timeline .px-multitrack{gap:5px}
.px-frame-notes+.px-timeline .px-mt-clip>button{padding-block:5px}
.px-frame-notes+.px-timeline :is(.px-waveform,.px-filmstrip){height:32px}
.px-review-inline{margin-inline:auto;width:min(100%,760px);display:grid;gap:12px}
.px-studio-shell .px-review-inline>.px-button{justify-self:start;width:auto;white-space:nowrap}
.px-review-reason{margin:0 0 10px;font-size:var(--px-note);line-height:1.5;color:var(--px-muted);overflow-wrap:anywhere}
.px-root .px-review-stage{--px-view-height:max(175px,100dvh - 406px);margin-inline:auto;gap:8px;
  grid-template-columns:minmax(0,1fr);width:min(100%,max(808px,calc(var(--px-view-height)*var(--px-ratio))));max-width:1180px}
.px-review-stage .px-studio-stage{min-width:0}
.px-review-stage .px-review-cover,.px-review-stage .px-clip-review video{
  max-height:var(--px-view-height);width:min(100%,calc(var(--px-view-height)*var(--px-ratio)));margin-inline:auto}
.px-review-stage .px-clip-controls{width:min(100%,calc(var(--px-view-height)*var(--px-ratio)));margin:4px auto 0;gap:4px 12px;font-size:var(--px-note);color:var(--px-muted)}
.px-review-inline.px-segments{min-width:0;width:100%;grid-template-columns:minmax(0,1fr);gap:8px}
.px-segment-heading{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:3px 8px;
  font-size:var(--px-note);color:var(--px-muted);font-variant-numeric:tabular-nums}
.px-segment-heading>span{white-space:nowrap}
.px-studio-shell .px-segments .px-button{flex:none;white-space:nowrap}
.px-studio-shell .px-segment-heading>.px-button{padding-inline:3px 9px;color:var(--px-fg)}
.px-segment-step{display:flex;gap:3px}
.px-segment-step .px-button{padding:6px 9px}
.px-segments .px-mt-scenes{min-width:0}
.px-segments .px-mt-clip{flex-basis:128px}
.px-segments .px-mt-clip>button{padding:7px 9px}
.px-segments .px-mt-clip img{margin:0}
.px-segments .px-mt-clip span{white-space:nowrap;display:flex;align-items:baseline;min-width:0}
.px-segments .px-mt-clip small{margin-left:5px;font-size:11px;overflow:hidden;text-overflow:ellipsis}
.px-segments small[data-mark=pass]{color:var(--px-arc)}
.px-segments small[data-mark=revise]{color:var(--px-danger)}
.px-segment-receipt,.px-segment-notes{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0;font-size:var(--px-note)}
.px-segment-receipt{min-height:36px;overflow-wrap:anywhere;color:var(--px-muted)}
.px-segment-receipt strong{color:var(--px-fg)}
.px-segment-notes .px-actions{margin-left:auto}
.px-root .px-segment-notes textarea{flex:1 1 200px;min-width:0;min-height:36px;max-height:96px;resize:vertical;
  field-sizing:content;padding:8px 11px;line-height:1.4;border-radius:10px}
@container(max-width:460px){
  .px-root .px-review-stage{--px-view-height:max(150px,100dvh - 458px)}
  .px-segment-heading{gap:2px;font-size:12px}
  .px-segment-step .px-button{padding-inline:6px}
  .px-root .px-segment-notes textarea{flex-basis:100%}
}
.px-studio-shell:has(.px-review-inline) .px-monitor{max-height:55dvh}
.px-root .px-transport-bar input[type=range]{min-width:40px}
 .px-card>.px-actions{position:relative;z-index:1;isolation:isolate;pointer-events:auto}
.px-card>.px-actions button{min-height:34px;pointer-events:auto}
.px-frame-notes{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;min-width:0;padding:0 0 6px;font-size:13px;color:var(--px-fg)}
.px-note-compose{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;scroll-margin-block:12px}
.px-note-list{max-height:clamp(76px,16dvh,160px);overflow:auto;overscroll-behavior:contain}
.px-root .px-note-entry textarea{width:auto;min-height:39px;max-height:clamp(64px,14dvh,110px);resize:none}
.px-note-entry>.px-button,.px-note-row>.px-button{flex:none}
.px-note-entry .px-note-link{flex:none}
.px-frame-notes .px-actions{justify-content:flex-end}
.px-note-entry,.px-note-row,.px-chat-note{display:flex;align-items:center;gap:6px;min-width:0}
.px-note-row{border-bottom:1px solid var(--px-line);padding-block:3px}
.px-note-link{display:flex;align-items:baseline;text-align:left;gap:12px;padding:6px;cursor:pointer;border:none;background:none;color:inherit;font:inherit;min-width:0;overflow-wrap:anywhere}
.px-note-row .px-note-link{flex:1}
.px-note-link time{color:var(--px-arc);font-variant-numeric:tabular-nums;flex:none}
.px-note-link:hover time{text-decoration:underline}
.px-note-entry textarea,.px-chat-note textarea{box-sizing:border-box;field-sizing:content;min-width:0;flex:1;max-height:110px;resize:vertical;padding:8px 10px;line-height:1.5;font-size:14px;color:var(--px-fg);border-radius:10px;border:1px solid var(--px-line);background:var(--px-pane)}
.px-chat-note{width:min(420px,100%);flex-wrap:wrap}
.px-chat-note .px-error{flex-basis:100%}
.px-player-actions{display:flex;align-items:center;gap:10px;flex:none}
.px-link-lost{display:flex;align-items:center;justify-content:center;gap:6px}
.px-cut-label{display:flex;align-items:center;flex-wrap:wrap;gap:2px 12px;margin-top:3px}
.px-root .px-studio-header .px-cut-label .px-button{color:var(--px-arc);background:none;min-height:25px;font-size:var(--px-note);padding:2px 0}
.px-root .px-cut-label .px-button:hover:not(:disabled){text-decoration:underline}
.px-mt-clip em{font-style:normal;color:var(--px-arc);margin-left:5px;font-size:var(--px-small)}
.px-mt-clip[data-changed=true]>button:not([aria-pressed=true]){background:color-mix(in srgb,var(--px-arc) 8%,var(--px-pane))}
.px-player-actions .px-button{white-space:nowrap}
.px-player-actions .px-button+button{padding:5px 12px;border-radius:99px;background:var(--px-soft)}
.px-player-actions .px-button+button:hover:not(:disabled){background:var(--px-high)}
@container(max-width:540px){
  .px-transport-bar:has(.px-player-actions button+button){flex-wrap:wrap}
  .px-player-actions:has(button+button){flex-basis:100%;justify-content:space-between}
  .px-watch .px-studio-stage:has(.px-timeline){--px-reserve:470px}
  .px-watch .px-studio-stage{--px-reserve:304px}
  .px-root .px-studio-header .px-button{padding:7px 12px}
  .px-mt-clip{flex-basis:108px}
}

`;

    return {inject:['slots','layout'],apply};
  },
});
