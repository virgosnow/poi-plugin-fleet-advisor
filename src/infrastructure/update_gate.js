'use strict';

const busy=()=>Object.assign(Error('插件正在工作、维护或已停止'),{code:'BUSY'});
// The first active category wins. Never expose caller arguments, IDs or paths.
const priority=['execution','worker_exit','recommendation','forecast','settings','mcp','ui','initializing',
  'plugin_busy','map_load','cache','warmup','background_read','observation_write','logging'];

// Keep a local drain set only for owners that must also support standalone
// disposal. Preserve synchronous APIs and release even for a throwing thenable.
function trackWork(gate,operation,kind,pending){
  const release=gate?.enter(kind);
  try{
    const result=operation();
    if(typeof result?.then==='function'){
      const task=Promise.resolve(result).finally(()=>{pending?.delete(task);release?.();});
      pending?.add(task);return task;
    }
    release?.();return result;
  }catch(error){release?.();throw error;}
}

// Admission and maintenance acquisition run synchronously on the same event
// loop. A retired generation cannot become writable by releasing a stale lease.
class UpdateGate {
  constructor(){this.active=0;this.maintenance=false;this.closed=false;this.waiters=[];this.counts=new Map();}
  get isHeld(){return this.maintenance;}
  get reason(){return this.active?priority.find(name=>this.counts.has(name))||'plugin_busy':null;}
  enter(kind='plugin_busy'){
    if(this.maintenance||this.closed)throw busy();
    if(!priority.includes(kind))kind='plugin_busy';
    this.active++;this.counts.set(kind,(this.counts.get(kind)||0)+1);
    let released=false;
    return ()=>{
      if(released)return;
      released=true;
      const left=this.counts.get(kind)-1;
      if(left)this.counts.set(kind,left);else this.counts.delete(kind);
      if(!--this.active)for(const resolve of this.waiters.splice(0))resolve();
    };
  }
  track(operation,kind){return trackWork(this,operation,kind);}
  onIdle(){return this.active?new Promise(resolve=>this.waiters.push(resolve)):Promise.resolve();}
  close(){this.closed=true;return this.onIdle();}
  acquire(){
    if(this.maintenance||this.active||this.closed)throw busy();
    this.maintenance=true;
    let released=false;
    return ()=>{if(!released){released=true;this.maintenance=false;}};
  }
}
module.exports={UpdateGate,trackWork,instanceId:require('node:crypto').randomUUID};
