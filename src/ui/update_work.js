'use strict';

function isUpdatePaused(service){
  return !!(service?.disposed||service?.updateGate?.isHeld||service?.updateGate?.closed);
}

// Draft restoration dispatches React state directly, including into hidden
// pages. Resume their effects only after the replacement service is ready.
function useUpdatePaused(React,getController,subscribe){
  const service=getController?.(),blocked=isUpdatePaused(service);
  const [,refresh]=React.useState(0);
  React.useEffect(()=>{
    const ready=()=>{if(!isUpdatePaused(getController?.()))refresh(value=>value+1);};
    const listener=event=>{
      if(event?.type==='updateReady')ready();
      if(event?.type==='updatePaused')refresh(value=>value+1);
    };
    const off=subscribe?subscribe(listener):service?.subscribe?.(listener);
    if(blocked)ready(); // Release may have happened between render and subscription.
    return off;
  },[blocked,subscribe]);
  return blocked;
}

// Resolve the instance at admission, not when the module or page is created.
// A denied UI action must not enter the normal failure/draft recovery paths.
function createUiWork(getController,kind='ui'){
  return operation=>(...args)=>{
    const service=getController?.();
    if(getController&&!service||isUpdatePaused(service))return;
    const gate=service?.updateGate;
    return gate?gate.track(()=>operation(...args),kind):operation(...args);
  };
}

// A queued inspection or forecast is already work. Cancellation releases only
// an unstarted timer; a started callback owns its lease through settlement.
function deferUiWork(getController,delay,operation){
  const service=getController?.();
  if(getController&&!service||isUpdatePaused(service))return;
  const release=service?.updateGate?.enter('forecast');
  let started=false;
  const timer=setTimeout(async()=>{
    started=true;
    try{if(!isUpdatePaused(service))await operation();}finally{release?.();}
  },delay);
  return ()=>{if(!started){clearTimeout(timer);release?.();}};
}

module.exports={isUpdatePaused,useUpdatePaused,createUiWork,deferUiWork};
