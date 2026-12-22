'use strict';
const protocol=require('./observation_protocol.json');
const {SyncDiagnostics}=require('./sync_diagnostics');

// Keep the hub, observer references, in-flight writes and session identity
// live until the synchronous commit point.
function resumeLegacyJournal(legacy,journal){
  // Activation can synchronously dispatch game events before throwing. Carry
  // those observations forward into the old linear queue, never across a reset.
  if(journal.stream!==legacy.stream){legacy.reset();return;}
  if(journal.seq===legacy.seq&&!journal.observationErrors)return;
  const rows=[];
  let cursor=`${journal.stream}:${Math.max(0,journal.seq-500)}`;
  for(;;){
    const page=journal.query({cursor,limit:100});
    rows.push(...page.items);
    if(!page.hasMore)break;
    cursor=page.nextCursor;
  }
  legacy.seq=journal.seq;legacy.rows=rows;legacy.run=journal.run;
}
function prepareMigration(session,types){
  const from=session.schema;
  if(protocol.schema!==4||from!==4&&(!protocol.migrateFrom.includes(from)||![1,2,3].includes(from)))
    throw Error('Unsupported observation schema');
  if(!Object.isExtensible(session)||!Object.isExtensible(session.diagnostics)||
    !types.battleHistory?.prototype||(from<4?('battleHistory' in session||'historyVerified' in session):typeof session.historyVerified!=='boolean')||
    (from===1?('battleEvents' in session||'battleMonitoring' in session):
      !session.battleEvents||typeof session.battleMonitoring!=='boolean'))throw Error('Incompatible observation layout');
  const observers=Object.entries(types).filter(([name])=>
    (name!=='battleEvents'||from>=3)&&(name!=='battleHistory'||from===4));
  if(observers.some(([name,Type])=>!session[name]||!Type?.prototype||!Object.isExtensible(session[name])))
    throw Error('Incompatible observation state');
  return (sessionPrototype,readStore,operations,historyOptions)=>{
    if(session.schema!==from||!session.owner)throw Error('Observation session changed during staging');
    // A legacy journal may have grown while the replacement panel was mounted.
    const legacy=session.battleEvents;
    const journal=from===1?new types.battleEvents():from===2?types.battleEvents.fromLegacy(legacy):legacy;
    const undo=[];
    function set(object,key,value){
      const previous=Object.getOwnPropertyDescriptor(object,key);
      object[key]=value;
      undo.push(()=>{if(previous)Object.defineProperty(object,key,previous);else delete object[key];});
    }
    function swap(object,prototype){
      const previous=Object.getPrototypeOf(object);
      Object.setPrototypeOf(object,prototype);
      undo.push(()=>Object.setPrototypeOf(object,previous));
    }
    // Only undo layout changes. Restoring an old store snapshot would drop
    // events observed during validation and rollback.
    const revert=()=>{while(undo.length)undo.pop()();};
    try{
      for(const [key,operation] of Object.entries(operations))set(session.reader.updateGate,key,operation);
      swap(session,sessionPrototype);
      swap(session.diagnostics,SyncDiagnostics.prototype);
      for(const [name,Type] of observers)swap(session[name],Type.prototype);
      if(from<3){
        set(session,'battleEvents',journal);
        set(session,'battleMonitoring',session.owner.mcpEnabled===true);
        if(!session.battleMonitoring)journal.reset();
      }
      if(from<4){
        const history=new types.battleHistory(session.storageDir,historyOptions);
        // Failed activation may already have dispatched events. Include disposal
        // in the same drain barrier before the rollback generation can start.
        undo.push(()=>{
          void session.writes.track(async()=>{
            try{await history.dispose();}catch(_){session.markUntrusted('battle_history_dispose');}
          },'observation_write');
        });
        set(session,'battleHistory',history);
        // The maintenance ticket just rechecked the live identity.
        set(session,'historyVerified',true);
        set(session,'schema',protocol.schema);
      }else{
        const restore=session.battleHistory.adopt?.();
        if(restore)undo.push(restore);
      }
      set(session,'readStore',readStore);
      return ()=>{
        revert();
        if(from===2)resumeLegacyJournal(legacy,journal);
      };
    }catch(error){revert();throw error;}
  };
}
module.exports={prepareMigration};
