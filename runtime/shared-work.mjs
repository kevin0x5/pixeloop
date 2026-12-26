export class SharedWork {
  pending=new Map();
  running=new Set();

  run(key,signal,work){
    signal?.throwIfAborted();
    let entry=this.pending.get(key);
    if(!entry){
      entry={controller:new AbortController(),waiters:0,finished:false};
      this.pending.set(key,entry);
      this.running.add(entry);
      entry.result=Promise.resolve().then(()=>work(entry.controller.signal)).catch(error=>{
        entry.controller.abort(error);
        throw error;
      }).finally(()=>{
        entry.finished=true;
        if(this.pending.get(key)===entry)this.pending.delete(key);
        this.running.delete(entry);
      });
    }
    entry.waiters++;
    return new Promise((resolve,reject)=>{
      let waiting=true;
      const finish=(settle,value)=>{
        if(!waiting)return;
        waiting=false;
        signal?.removeEventListener('abort',abort);
        if(--entry.waiters===0&&!entry.finished){
          if(this.pending.get(key)===entry)this.pending.delete(key);
          entry.controller.abort();
        }
        settle(value);
      };
      const abort=()=>finish(reject,signal.reason);
      signal?.addEventListener('abort',abort,{once:true});
      entry.result.then(value=>finish(resolve,value),error=>finish(reject,error));
      if(signal?.aborted)abort();
    });
  }

  async close(){
    const work=[...this.running];
    for(const entry of work)entry.controller.abort();
    await Promise.allSettled(work.map(entry=>entry.result));
  }
}
