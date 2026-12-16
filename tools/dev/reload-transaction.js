'use strict';
// The host's enable/disable calls are not lifecycle barriers. In particular,
// poi does not await pluginWillUnload and can swallow pluginDidLoad errors.
function bounded(promise,label,timeout){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(Error(label+' timed out')),timeout);
  })]).finally(()=>clearTimeout(timer));
}
function compatible(mod,schema){
  if(mod?.updateProtocol?.version!==1||mod.updateProtocol.schema!==schema||
    typeof mod.getUnloadCompletion!=='function'||typeof mod.getUpdateGate!=='function'||
    typeof mod.pluginDidLoad!=='function'||typeof mod.pluginWillUnload!=='function')
    throw Error('Replacement lacks the required startup maintenance handshake');
}
async function replace({original,ticket,disable,enable,load,copy,restore,verify,validate,report,timeout=8000}){
  let running=original,changed=false;
  const drain=()=>bounded(ticket.drain(),'Observation writes',timeout);
  const stop=async()=>{
    const mod=running;
    await disable(mod);
    const completion=mod.getUnloadCompletion();
    if(typeof completion?.then!=='function')throw Error('Plugin unload completion signal unavailable');
    await bounded(completion,'Plugin unload',timeout);
    if(ticket.phase!=='detached')throw Error('Plugin unload not confirmed');
    running=null;
  };
  const launch=async rollback=>{
    await drain();
    const mod=load();
    compatible(mod,original.updateProtocol.schema);
    if(mod===original||mod.reactClass===original.reactClass)throw Error('Stale plugin module cache');
    ticket.expect(mod);
    running=mod;
    await enable(mod);
    const gate=mod.getUpdateGate();
    if(gate?.updateGateCoverage!=='complete-v1'||!gate.isStaged?.(ticket))throw Error('Replacement did not acknowledge maintenance');
    ticket.check();
    await validate(mod,rollback);
    await drain();
    ticket.check();
    verify(mod,rollback);
    if(!gate.isStaged(ticket))throw Error('Replacement maintenance lost');
    gate.activate(ticket);
    if(ticket.phase!=='finished')throw Error('Activation did not finish');
  };
  try{
    ticket.check();
    await stop();
    await drain();ticket.check();
    changed=true;copy();
    await launch(false);
    report.maintenanceProtected=true;
  }catch(error){
    if(ticket.phase==='reserved')throw error;
    report.rollback=false;
    try{
      if(running===original||ticket.phase==='unloading'||ticket.phase==='finished')
        throw Error('Unconfirmed lifecycle; manual recovery required');
      if(running){
        if(ticket.phase==='expected'){
          // The module never entered the protocol. It must not have started
          // an untracked service (even if the manager returned success).
          if(running.getUpdateGate()!=null)throw Error('Unacknowledged live instance');
          await disable(running);ticket.cancelExpected();running=null;
        }else await stop();
      }
      if(ticket.phase!=='detached')throw Error('Rollback requires complete shutdown');
      await drain();
      if(changed)restore();
      report.filesRestored=true;
      ticket.check();
      await launch(true);
      report.rollback=true;
    }catch(failure){report.rollbackError=failure.message;}
    throw error;
  }
}
module.exports={replace,compatible};
