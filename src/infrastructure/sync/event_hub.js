'use strict';

// Renderer-local and in-memory only. Live observers keep their own bounded
// request-time records, not a second copy of the whole fleet for every event.
const HUB = Symbol.for('poi-plugin-fleet-advisor.event-hub.v1');
const TYPES = Object.freeze(['game.request','game.response','game.start','network.error','network.invalid.result']);

// A live session has no ownership gap: the same observer objects consume
// requests and responses even while the service and its UI are absent. Never
// enqueue raw API bodies or evaluate a past event against a future Redux store.
function attachLiveObservers(target,session){
  if(target[HUB])throw Error('Event hub already exists for this target');
  const listeners=new Map();
  let dispatching=false,disposed=false,sequence=0;
  const hub={
    get active(){return !disposed;},
    get sequence(){return sequence;},
    dispose(){
      if(disposed)return;
      disposed=true;
      for(const [type,listener] of listeners)target.removeEventListener(type,listener);
      if(target[HUB]===hub)delete target[HUB];
    }
  };
  Object.defineProperty(target,HUB,{value:hub,configurable:true});
  try{
    for(const type of TYPES){
      const listener=event=>{
        if(disposed)return;
        // A nested host dispatch cannot be reordered or replayed safely.
        if(dispatching){session.invalidate('reentrant_event');return;}
        dispatching=true;
        try{
          sequence++;
          session.writes.track(()=>{
            const result=session.deliver(type,event.detail,session.readStore());
            if(typeof result?.then==='function'){
              session.invalidate('async_delivery');
              return Promise.resolve(result).catch(()=>session.invalidate('delivery_failed'));
            }
          },'observation_write');
        }catch(_){session.invalidate('delivery_failed');}
        finally{dispatching=false;}
      };
      target.addEventListener(type,listener);listeners.set(type,listener);
    }
    return hub;
  }catch(error){hub.dispose();throw error;}
}
module.exports={attachLiveObservers};
