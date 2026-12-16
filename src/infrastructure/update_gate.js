'use strict';

const busy=()=>Object.assign(Error('插件正在工作、维护或已停止'),{code:'BUSY'});
// Admission and maintenance acquisition run synchronously on the same event
// loop. A retired generation cannot become writable by releasing a stale lease.
class UpdateGate {
  constructor(){this.active=0;this.maintenance=false;this.closed=false;this.waiters=[];}
  get isHeld(){return this.maintenance;}
  enter(){
    if(this.maintenance||this.closed)throw busy();
    this.active++;
    let released=false;
    return ()=>{
      if(released)return;
      released=true;
      if(!--this.active)for(const resolve of this.waiters.splice(0))resolve();
    };
  }
  track(operation){
    const release=this.enter();
    try{
      const result=operation();
      if(typeof result?.then==='function')return Promise.resolve(result).finally(release);
      release();return result;
    }catch(error){release();throw error;}
  }
  onIdle(){return this.active?new Promise(resolve=>this.waiters.push(resolve)):Promise.resolve();}
  close(){this.closed=true;return this.onIdle();}
  acquire(){
    if(this.maintenance||this.active||this.closed)throw busy();
    this.maintenance=true;
    let released=false;
    return ()=>{if(!released){released=true;this.maintenance=false;}};
  }
}
module.exports={UpdateGate,instanceId:require('node:crypto').randomUUID};
