'use strict';

// A complete background read is committed only while its observer, account,
// session and natural-response revision are unchanged.
async function syncQuests({observer,reader,service,isCurrent=()=>true,signal,sessionKey,updateGate}){
  let release;
  try{release=updateGate?.enter('background_read');}catch(error){if(error.code==='BUSY')return {status:'deferred'};throw error;}
  try{
    if(signal?.aborted||!isCurrent())return {status:'deferred'};
    observer.view();
    const revision=observer.revision;
    const result=await reader.readAll({signal,sessionKey});
    if(result?.status!=='ready')return result;
    if(signal?.aborted||!isCurrent())return {status:'deferred'};
    const context=await reader.context({cached:true});
    if(signal?.aborted||!isCurrent()||context.sessionKey!==sessionKey||observer.revision!==revision)
      return {status:'deferred'};
    if(!observer.acceptComplete(result.tasks))return {status:'failed'};
    await service?.reconcileQuestProgress(result.tasks);
    return {status:'ready'};
  }finally{release?.();}
}
module.exports={syncQuests};
