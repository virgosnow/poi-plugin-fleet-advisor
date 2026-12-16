'use strict';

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
module.exports={beginTransfer,TRANSFER};
