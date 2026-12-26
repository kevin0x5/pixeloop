import { availableParallelism, totalmem } from 'node:os';

// Share the budget across all backends in this process. A reservation starts
// before Chromium launches and covers cleanup, including cold and retry pages.
export function captureCapacity(cores=availableParallelism(),bytes=totalmem(),requested=Number(process.env.PIXELOOP_RENDER_WORKERS)){
  const target=Number.isInteger(requested)&&requested>0?requested:Math.min(4,Math.floor(cores/3));
  return Math.max(1,Math.min(6,cores,Math.floor(bytes/(2*1024**3)),target));
}

export class CaptureScheduler {
  #active=new Map();
  #pending=[];
  #used=0;
  constructor(limit=captureCapacity()){
    this.limit=limit;
  }

  async run({group,signal,weight=1,usage},task){
    signal.throwIfAborted();
    const cost=Math.min(this.limit,Math.max(1,Math.ceil(weight)));
    await new Promise((resolve,reject)=>{
      const row={group,signal,cost,resolve,cancel:()=>{
        const index=this.#pending.indexOf(row);
        if(index<0)return;
        this.#pending.splice(index,1);
        reject(signal.reason);
        this.#drain();
      }};
      signal.addEventListener('abort',row.cancel,{once:true});
      this.#pending.push(row);
      this.#drain();
    });
    // A worker owns its reservation through browser startup and disposal.
    // Count workers, not weighted slots or only overlapping encoder writes.
    if(usage)usage.peak=Math.max(usage.peak,++usage.active);
    try{
      signal.throwIfAborted();
      return await task();
    }finally{
      if(usage)usage.active--;
      this.#used-=cost;
      const remaining=this.#active.get(group)-cost;
      if(remaining)this.#active.set(group,remaining);
      else this.#active.delete(group);
      this.#drain();
    }
  }

  #drain(){
    // Prefer the job currently using the fewest slots. Preserve arrival order
    // on ties, including when a large frame needs multiple slots to free up.
    while(this.#pending.length&&this.#used<this.limit){
      const count=row=>this.#active.get(row.group)??0;
      let index=0;
      for(let i=1;i<this.#pending.length;i++){
        if(count(this.#pending[i])<count(this.#pending[index]))index=i;
      }
      const row=this.#pending[index];
      if(this.#used+row.cost>this.limit)return;
      this.#pending.splice(index,1);
      row.signal.removeEventListener('abort',row.cancel);
      this.#used+=row.cost;
      this.#active.set(row.group,count(row)+row.cost);
      row.resolve();
    }
  }
}

export const captureScheduler=new CaptureScheduler();
