// Screen coordinates, key on the upper left unless the scene is mirrored.
// A world-space floor and key keep highlights and shadows consistent across
// cuts. All caches contain only textures, never simulation state.
export function studioLight(){
  const cache=new Map();
  const check=(...a)=>{
    if(!a.every(Number.isFinite))throw new TypeError('请检查光照位置、尺寸与高度。');
  };
  function ground(ctx,x,y,rx,ry,lift=0,{key=-1,alpha=.48,tint='#241727'}={}){
    check(x,y,rx,ry,lift,key,alpha);
    if(rx<=0||ry<=0)return;
    const z=Math.max(0,lift),height=z/rx;
    function penumbra(dx,w,h,strength){
      ctx.save();
      try{
        ctx.translate(x+dx,y);
        ctx.scale(w,h);
        const fill=ctx.createRadialGradient(0,0,0,0,0,1);
        fill.addColorStop(0,tint);fill.addColorStop(1,'transparent');
        ctx.fillStyle=fill;
        ctx.globalAlpha*=Math.min(1,Math.max(0,strength));
        ctx.fillRect(-1,-1,2,2);
      }finally{ctx.restore();}
    }
    // Broad bounce, directional cast and a tight contact core separate
    // as the subject leaves the plane, all in the same world coordinates.
    penumbra(-key*(rx*.16+.2*z),rx*1.94+z*.33,ry*2.1+z*.28,alpha*.31/(1+height));
    penumbra(-key*(rx*.29+.47*z),rx*1.44+z*.48,ry*1.39+z*.32,alpha*.83/(1+height*.93));
    if(height<1.5)penumbra(0,rx*.88+z*.19,ry*.82+z*.2,alpha*.94*Math.exp(-height*4));
  }
  function surface(ctx,x,y,w,h,color,finish='matte',key=-1){
    check(x,y,w,h,key);
    if(!['metal','paper','matte','gloss'].includes(finish))throw new TypeError('请使用已支持的表面材质。');
    const g=ctx.createLinearGradient(x+(key>0?w:0),y,x+(key>0?0:w),y+h*.74);
    const bands=finish==='metal'?[[0,87],[.12,8],[.27,-42],[.42,90],[.48,23],[.69,-64],[.81,-36],[1,81]]:
      finish==='gloss'?[[0,62],[.2,16],[.22,2],[.72,-34],[.96,-11],[1,33]]:
      finish==='paper'?[[0,24],[.5,4],[.9,-9],[1,-4]]:[[0,34],[.42,0],[.92,-33],[1,-22]];
    for(const [at,k] of bands){
      const tone='color-mix(in srgb, '+color+', '+(k>0?'white':'black')+' '+Math.abs(k)+'%)';
      g.addColorStop(at,k?tone:color);
    }
    return g;
  }
  function round(ctx,x,y,r,color,{roughness=.5,bump=0,key=-1}={}){
    check(x,y,r,roughness,bump,key);
    if(r<=0)return;
    if(!/^#[a-f0-9]{6}$/iu.test(color))throw new TypeError('立体曲面请用六位十六进制颜色。');
    const id=[color,roughness,bump,key].join(':');
    if(!cache.has(id)){
      const N=384;
      const tile=new OffscreenCanvas(N,N);
      const g=tile.getContext('2d');
      const img=g.createImageData(N,N);
      const rgb=[1,3,5].map(i=>parseInt(color.substring(i,i+2),16));
      const k=Math.sign(key)||-1;
      const gloss=Math.max(0,Math.min(1,1-roughness));
      const grain=Math.max(0,Math.min(1,bump));
      let seed=1789;
      for(let j=0;j<N;j++)for(let i=0;i<N;i++){
        const u=(i+.5)*2/N-1,v=(j+.5)*2/N-1,z2=1-u*u-v*v;
        if(z2<=0)continue;
        const z=Math.sqrt(z2);
        seed=(Math.imul(1664525,seed)+1013904223)>>>0;
        const noise=grain*(seed/4294967296-.5);
        const dot=k*.55*u-.66*v+.51*z;
        const keyLight=.5*(dot+Math.sqrt(dot*dot+.08));
        const lambert=.34+.72*Math.sqrt(keyLight)+.09*z-.11*v+noise*.2;
        const spec=Math.max(0,k*.316*u-.38*v+.868*z)**(9+gloss*135);
        const rim=Math.max(0,-k*.84*u-.53*v+.06*z)**5;
        const light=spec*(26+140*gloss)*(1+noise)+rim*103+17*(1-z)**3;
        const at=(j*N+i)*4;
        for(let c=0;c<3;c++)img.data[at+c]=rgb[c]*lambert+light+noise*13;
        img.data[at+3]=255*Math.min(1,z2*N*.25);
      }
      g.putImageData(img,0,0);
      if(cache.size>=12)cache.delete(cache.keys().next().value);
      cache.set(id,tile);
    }
    ctx.drawImage(cache.get(id),x-r,y-r,r*2,r*2);
  }
  // Low contrast fibres and brushed lines stay attached to the object
  // while the camera moves. Build one tile per finish, never per frame.
  const tiles=new Map();
  function texture(ctx,x,y,w,h,finish){
    if(!['paper','metal'].includes(finish)||typeof OffscreenCanvas!=='function')return;
    if(!tiles.has(finish)){
      const n=128,canvas=new OffscreenCanvas(n,n),g=canvas.getContext('2d');
      const pixels=g.createImageData(n,n),data=pixels.data;
      let seed=9391;
      const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)-.5;
      for(let j=0;j<n;j++){
        const streak=noise();
        for(let i=0;i<n;i++){
          const k=(n*j+i)*4;
          const d=finish==='metal'?streak*.62+noise()*.38:noise()*.74+noise()*.26;
          data[k]=data[k+1]=data[k+2]=d<0?0:255;
          data[k+3]=Math.round(32*Math.abs(d));
        }
      }
      g.putImageData(pixels,0,0);
      tiles.set(finish,canvas);
    }
    const pattern=ctx.createPattern(tiles.get(finish),'repeat');
    if(!pattern)return;
    ctx.save();
    try{
      ctx.translate(x,y);
      ctx.fillStyle=pattern;
      ctx.fillRect(0,0,w,h);
    }finally{ctx.restore();}
  }
  // A shared light direction for arbitrary silhouettes. Clip the edge
  // treatment inside the shape so adjoining parts retain a clean seam.
  function relief(ctx,path,box,color,{finish='matte',key=-1,lift=0,bevel}={}){
    if(!Array.isArray(box)||box.length!==4)throw new TypeError('请填写物体的外框。');
    const [x,y,w,h]=box;
    check(x,y,w,h,lift,key);
    if(w<=0||h<=0)return;
    const small=Math.min(w,h);
    const edge=bevel??small*.025;
    check(edge);
    const fill=surface(ctx,x,y,w,h,color,finish,key);
    const direction=key>0?-1:1;
    ctx.save();
    try{
      if(lift>0){
        // Canvas shadow offsets and blur are in device pixels. Transform
        // them once too, or close-ups and small exports drift off the feet.
        const {a,b,c,d}=ctx.getTransform();
        ctx.shadowColor='rgba(9,15,28,.27)';
        ctx.shadowOffsetX=(a*direction*.42+c*.76)*lift;
        ctx.shadowOffsetY=(b*direction*.42+d*.76)*lift;
        ctx.shadowBlur=Math.min(120,lift*1.35*Math.sqrt(Math.abs(a*d-b*c)));
      }
      ctx.fillStyle=fill;ctx.fill(path);
      ctx.shadowColor='transparent';
      ctx.clip(path);
      texture(ctx,x,y,w,h,finish);
      if(edge<=0)return;
      ctx.lineJoin='round';
      const rim=ctx.createLinearGradient(x+(key>0?w:0),y,x+(key>0?0:w),y+h);
      rim.addColorStop(0,'rgba(255,255,255,.76)');
      rim.addColorStop(.46,'rgba(255,255,255,.08)');
      rim.addColorStop(.54,'rgba(4,10,20,.08)');
      rim.addColorStop(1,'rgba(4,10,20,.46)');
      ctx.strokeStyle=rim;ctx.lineWidth=Math.min(edge*2,small*.18);
      ctx.stroke(path);
    }finally{ctx.restore();}
  }
  return Object.freeze({ground,surface,round,relief});
}
