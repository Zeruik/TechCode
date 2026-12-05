// A planning agent lends its slot to its workers while waiting for the batch.
// This also works when the global concurrency limit is one.
export class Slots{
  constructor(limit,change=()=>{}){this.limit=limit;this.change=change;this.used=0;this.queue=[]}
  acquire(signal){
    signal.throwIfAborted()
    return new Promise((resolve,reject)=>{
      const cancel=()=>{
        this.queue=this.queue.filter(x=>x!==run)
        reject(signal.reason)
      }
      const run=()=>{
        signal.removeEventListener('abort',cancel)
        this.used++
        let held=true
        resolve(()=>{if(!held)return;held=false;this.used--;this.drain()})
      }
      signal.addEventListener('abort',cancel,{once:true})
      this.queue.push(run);this.drain()
    })
  }
  drain(){while(this.used<this.limit()&&this.queue.length)this.queue.shift()();this.change(this.used)}
}
