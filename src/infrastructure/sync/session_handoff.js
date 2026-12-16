'use strict';
const {account,portRelocations}=require('../persistence/basic_data_sync');

// Only in-memory data from this renderer is transferable. The opaque reader
// key binds account, game frame and document; no URL or credentials are saved.
function captureHandoff({reader,quest,basic,pending}){
  const session=reader?.sessionKey,verified=typeof session==='string'&&!!session&&reader.verifiedSessionKey===session;
  // A second reload can precede the new reader's identity check. Relay only
  // the previously verified record that was observed continuously since receipt.
  const carried=pending?.gapSafe&&pending.basic?.relocationsComplete&&(!session||session===pending.sessionKey)
    &&pending.receivedAt>=pending.basic.time&&pending.receivedAt-pending.basic.time<=30000?
    {...pending.basic,time:Date.now()}:null;
  if(!verified&&!carried)return null;
  const fresh=verified?basic?.snapshot():null;
  // A natural port can arrive before the background map reader's first tick.
  if(fresh?.relocationsComplete&&fresh.session===null)fresh.session=session;
  return {version:1,sessionKey:session||pending.sessionKey,quest:verified?quest?.snapshot()??null:null,
    basic:fresh?.relocationsComplete?fresh:carried||fresh||null};
}

function observeHandoff(value,event){
  const snapshot=value?.basic;if(!snapshot)return;
  const api=String(event.detail?.path||'').split('?')[0];
  if(event.type==='game.request'||event.type==='game.response'){
    if(api.startsWith('/kcsapi/api_get_member/'))return;
    if(api==='/kcsapi/api_port/port'){
      if(event.type==='game.request'){snapshot.relocationsComplete=false;return;}
      const body=event.detail?.body,data=body?.api_data??body;
      // While disabled there is no live store owner to bind this response.
      // Accept a new port record only for the account that made the handoff.
      if((body?.api_result==null||body.api_result===1)&&snapshot.key&&
        account({info:{basic:data?.api_basic}})===snapshot.key){
        const rows=portRelocations(data,snapshot.relocations);
        snapshot.relocations=rows;snapshot.relocationsComplete=rows!==null;return;
      }
    }
  }
  // Unknown traffic, aircraft changes, network errors and login transitions
  // cannot establish that a previously available aircraft is still available.
  if(event.type==='game.start')value.basic=null;
  else snapshot.relocationsComplete=false;
}

function watchGap(window,value){
  let closed=false;
  const types=['game.request','game.response','game.start','network.error','network.invalid.result'];
  const mark=event=>observeHandoff(value,event);
  for(const type of types)window.addEventListener(type,mark);
  const stop=()=>{if(closed)return;closed=true;clearTimeout(timer);for(const type of types)window.removeEventListener(type,mark);};
  const timer=setTimeout(stop,30000);
  value.finishGap=()=>{value.gapSafe=!closed&&!!value.basic?.relocationsComplete;
    value.receivedAt=Date.now();stop();delete value.finishGap;};
}

async function restoreHandoff({value,reader,quest,basic,getStore,isCurrent=()=>true}){
  if(value?.version!==1||typeof value.sessionKey!=='string'||!value.sessionKey)return false;
  const store=getStore();
  quest.view(store);
  const revision=quest.revision;
  const context=await reader.context({cached:true});
  if(!isCurrent()||!context.ready||!context.identityVerified||context.sessionKey!==value.sessionKey)return false;
  const current=getStore();
  // view() may itself notice an account or cycle change; always check the
  // resulting revision before restoring any older snapshot.
  quest.view(current);
  // Plugin unload leaves an observation gap. Same account and document prove
  // ownership, not freshness. Keep task rows only as partial information and
  // require a fresh complete read. Practice and other basic data are reread.
  if(!quest.hasComplete(current)&&quest.revision===revision&&value.quest)quest.restore({...value.quest,complete:false},current);
  if(value.gapSafe&&value.basic?.relocationsComplete)basic?.restoreRelocations(value.basic,current,value.sessionKey,value.receivedAt);
  return true;
}
// A passive, in-memory journal. The caller must keep it across generations and
// only consume after independently verifying the reader's active session.
function createEventHandoff(target,{sessionKey,maxEvents=256}={}){
  if(typeof sessionKey!=='string'||!sessionKey)throw new TypeError('A verified session key is required');
  if(!Number.isSafeInteger(maxEvents)||maxEvents<1)throw new RangeError('maxEvents must be a positive integer');
  const types=['game.request','game.response','game.start','network.error','network.invalid.result'];
  let status='pending',reason=null,events=[],draining=false;
  const detach=()=>{for(const type of types)target.removeEventListener(type,listen);};
  const invalidate=why=>{status='invalid';reason=why;events=[];detach();};
  function listen(event){
    if(event.type==='game.start'){invalidate('game.start');return;}
    if(status!=='buffering')return;
    if(events.length>=maxEvents){invalidate('overflow');return;}
    try{
      // Snapshot at receipt, not replay. Uncloneable data cannot be safely
      // handed over, so drop the entire journal rather than silently omit it.
      events.push({type:event.type,detail:structuredClone(event.detail)});
    }catch(error){invalidate('snapshot_failed');}
  }
  for(const type of types)target.addEventListener(type,listen);
  return {
    get status(){return status;},
    get reason(){return reason;},
    start(){if(status!=='pending')return false;status='buffering';return true;},
    consume({sessionKey:verifiedKey,onEvent}={}){
      if(status!=='buffering'||draining)return false;
      if(typeof verifiedKey!=='string'||!verifiedKey)return false;
      if(verifiedKey!==sessionKey){invalidate('session_mismatch');return false;}
      if(typeof onEvent!=='function')throw new TypeError('onEvent must be a function');
      draining=true;
      try{
        while(status==='buffering'&&events.length)onEvent(events.shift());
        if(status!=='buffering')return false;
        status='consumed';detach();return true;
      }catch(error){invalidate('delivery_failed');return false;}
      finally{draining=false;}
    },
    dispose(){if(status==='pending'||status==='buffering'){status='disposed';reason='disposed';events=[];detach();}},
  };
}
// A renderer-local rendezvous between otherwise separate CommonJS module
// generations. Never serialize it: it owns the one live observation session.
const TRANSFER=Symbol.for('poi-plugin-fleet-advisor.maintenance.v1');
function beginTransfer(target,session,instanceId){
  const identity=session.identity(),generation=session.generation;
  if(target[TRANSFER]||!identity||session.writes.active||!session.gate.isHeld)throw Error('Observation session is not ready');
  const ticket={session,instanceId,phase:'reserved',next:null,
    check(){
      if(target[TRANSFER]!==ticket||session.generation!==generation||session.identity()!==identity)
        throw Error('Observation session changed; draft restoration refused');
    },
    async drain(){
      await session.writes.onIdle();
      if(session.writes.active)throw Error('Observation writes still pending');
    },
    retire(id){
      if(ticket.instanceId!==id||!['reserved','staged','starting'].includes(ticket.phase))throw Error('Unexpected unloading instance');
      ticket.phase='unloading';ticket.next=null;
    },
    retired(){
      if(ticket.phase!=='unloading'||session.owner||!session.gate.closed)throw Error('Observation session still owned');
      ticket.phase='detached';
    },
    expect(mod){
      if(ticket.phase!=='detached'||ticket.next||session.owner)throw Error('Replacement not ready');
      ticket.next=mod;ticket.phase='expected';
    },
    cancelExpected(){
      if(ticket.phase!=='expected'||session.owner)throw Error('Cannot cancel an active replacement');
      ticket.next=null;ticket.phase='detached';
    },
    start(mod,id){
      if(ticket.phase!=='expected'||mod!==ticket.next||ticket.instanceId===id||session.owner)throw Error('Unapproved replacement instance');
      ticket.instanceId=id;ticket.phase='starting';
    },
    staged(id){
      if(ticket.phase!=='starting'||ticket.instanceId!==id||!session.owner||!session.gate.isHeld)throw Error('Unprotected replacement startup');
      ticket.phase='staged';
    },
    finish(id){
      if(ticket.instanceId!==id||!['reserved','staged'].includes(ticket.phase)||target[TRANSFER]!==ticket)throw Error('Invalid maintenance lease');
      ticket.phase='finished';ticket.next=null;delete target[TRANSFER];
    }
  };
  Object.defineProperty(target,TRANSFER,{value:ticket,configurable:true});
  return ticket;
}
module.exports={captureHandoff,observeHandoff,restoreHandoff,watchGap,createEventHandoff,beginTransfer,TRANSFER};
