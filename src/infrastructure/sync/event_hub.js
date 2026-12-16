'use strict';

// Renderer-local and in-memory only. Live observers keep their own bounded
// request-time records, not a second copy of the whole fleet for every event.
const HUB = Symbol.for('poi-plugin-fleet-advisor.event-hub.v1');
const TYPES = Object.freeze(['game.request','game.response','game.start','network.error','network.invalid.result']);

function createEventHub(target,{sessionKey,getSession,snapshotDetail,snapshotStore,now=Date.now,maxEvents=256,onInvalid=()=>{}}={}){
  if(!target || typeof target.addEventListener!=='function' || typeof target.removeEventListener!=='function')throw new TypeError('EventTarget required');
  if(target[HUB])throw new Error('Event hub already exists for this target');
  if(typeof sessionKey!=='string'||!sessionKey || typeof getSession!=='function')throw new TypeError('Opaque session identity required');
  if(typeof snapshotDetail!=='function'||typeof snapshotStore!=='function'||typeof now!=='function'||typeof onInvalid!=='function')throw new TypeError('Synchronous snapshot functions required');
  if(!Number.isSafeInteger(maxEvents)||maxEvents<1)throw new RangeError('Invalid buffer limit');
  let status='active',reason=null,owner=null,draining=false,sequence=0;
  const queue=[];
  // Accept only plain data projections. In particular SharedArrayBuffer is
  // cloneable but shares memory, so structuredClone alone is not isolation.
  function clone(value){
    const seen=new Set();
    function validate(item){
      if(item===null||typeof item==='string'||typeof item==='boolean')return;
      if(typeof item==='number'&&Number.isFinite(item))return;
      if(typeof item!=='object')throw new TypeError('Snapshot must contain plain data');
      if(seen.has(item))throw new TypeError('Snapshot must not contain cycles or aliases');
      seen.add(item);
      const proto=Object.getPrototypeOf(item);
      if(!Array.isArray(item)&&proto!==Object.prototype&&proto!==null)throw new TypeError('Snapshot must contain plain data');
      for(const key of Reflect.ownKeys(item)){
        if(typeof key!=='string')throw new TypeError('Symbol keys are not supported');
        const property=Object.getOwnPropertyDescriptor(item,key);
        if(!property || !('value' in property))throw new TypeError('Snapshot accessors are not supported');
        validate(property.value);
      }
    }
    validate(value);return structuredClone(value);
  }
  const synchronous=value=>{
    if(value && (typeof value==='object'||typeof value==='function') && typeof value.then==='function'){
      // A rejected async callback must not become an unhandled rejection in poi.
      Promise.resolve(value).catch(()=>{});
      throw new TypeError('Async callback not supported');
    }
    return value;
  };
  function invalidate(why){
    if(status!=='active')return;
    status='untrusted';reason=why;owner=null;
    try{onInvalid(why);}catch(_){} // Never throw into the game dispatcher.
  }
  function checkSession(){
    try{if(synchronous(getSession())!==sessionKey){invalidate('session_changed');return false;}}
    catch(_){invalidate('session_check_failed');return false;}
    return true;
  }
  function drain(){
    if(draining||status!=='active')return;
    draining=true;
    try{
      while(status==='active'&&owner&&queue.length){
        if(!checkSession())break;
        const current=owner;
        try{
          // Delivery receives its own copy; a failed consumer cannot mutate
          // the retained diagnostic queue or a later delivery.
          synchronous(current.deliver(clone(queue[0])));
        }catch(_){invalidate('delivery_failed');break;}
        queue.shift();
      }
    }finally{draining=false;}
  }
  function listen(event){
    if(status!=='active')return;
    if(event.type==='game.start'){invalidate('session_started');return;}
    if(!checkSession())return;
    if(queue.length>=maxEvents){invalidate('overflow');return;}
    try{
      const time=synchronous(now());
      if(!Number.isFinite(time))throw new TypeError('Invalid time');
      // Both projections are mandatory. No live store/detail references escape.
      const detail=clone(synchronous(snapshotDetail(event.detail,event.type)));
      const store=clone(synchronous(snapshotStore(event.type)));
      if(detail===undefined||store===undefined||store===null)throw new TypeError('Snapshot unavailable');
      queue.push({sequence:++sequence,type:event.type,time,detail,store});
    }catch(_){invalidate('snapshot_failed');return;}
    drain();
  }
  const hub={
    get status(){return status;},
    get reason(){return reason;},
    get buffered(){return queue.length;},
    // claim and release are synchronous. A second owner never replaces the first.
    // Delivery must be synchronous; release may be called from within delivery.
    claim(deliver){
      if(typeof deliver!=='function')throw new TypeError('Delivery callback required');
      if(status!=='active'||owner||draining||!checkSession())return null;
      const token={deliver};owner=token;
      const lease={release(){if(owner!==token)return false;owner=null;return true;},
        get active(){return status==='active'&&owner===token;}};
      drain();
      return lease;
    },
    dispose(){
      if(status==='disposed')return;
      status='disposed';owner=null;queue.length=0;
      for(const type of TYPES)target.removeEventListener(type,listen);
      if(target[HUB]===hub)delete target[HUB];
    }
  };
  // Installation is rolled back if an EventTarget rejects any listener.
  Object.defineProperty(target,HUB,{value:hub,configurable:true});
  const attached=[];
  try{
    for(const type of TYPES){target.addEventListener(type,listen);attached.push(type);}
    checkSession();
  }catch(error){
    for(const type of attached)target.removeEventListener(type,listen);
    delete target[HUB];throw error;
  }
  return hub;
}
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
          });
        }catch(_){session.invalidate('delivery_failed');}
        finally{dispatching=false;}
      };
      target.addEventListener(type,listener);listeners.set(type,listener);
    }
    return hub;
  }catch(error){hub.dispose();throw error;}
}
module.exports={createEventHub,attachLiveObservers};
