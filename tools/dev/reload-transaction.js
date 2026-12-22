'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const files=require('./live-update-files');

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
// Inspect only bytes covered by the file digest. Never require the candidate's
// entry point (or its cached JSON) while the installed plugin is still active.
const migrationSources=[1,2,3];
const knownMigrations=list=>Array.isArray(list)&&list.length===migrationSources.length&&migrationSources.every((n,i)=>list[i]===n);
function supportsTransition(from,to,mode){
  return to===4&&(mode==='adopt'?from===to:mode==='migrate'&&migrationSources.includes(from));
}
function preflight(original,snapshot){
  const file=snapshot.files.find(f=>f.name.replace(/\\/g,'/')==='src/infrastructure/sync/observation_protocol.json');
  const target=file?JSON.parse(Buffer.from(file.data,'base64').toString('utf8')):null;
  const fromSchema=original?.updateProtocol?.schema??null,toSchema=target?.schema??null;
  const reject=reason=>({compatible:false,fromSchema,toSchema,mode:'reject',reason});
  if(!file)return reject('missing_declaration');
  if(original?.updateProtocol?.version!==1||target?.version!==1)return reject('unsupported_protocol');
  if(!Number.isSafeInteger(fromSchema)||!Number.isSafeInteger(toSchema))return reject('invalid_schema');
  if(fromSchema>toSchema)return reject('downgrade');
  // This updater knows only the audited observation layouts and direct edges.
  const mode=fromSchema===toSchema?'adopt':'migrate';
  if(!supportsTransition(fromSchema,toSchema,mode))return reject('unsupported_schema');
  if(!knownMigrations(target.migrateFrom))return reject('invalid_migration_declaration');
  return {compatible:true,fromSchema,toSchema,mode,reason:null};
}
async function replace({original,ticket,disable,enable,load,copy,restore,verify,validate,report,compatibility,timeout=8000}){
  let running=original,changed=false;
  const from=original.updateProtocol.schema;
  if(ticket.session.schema!==from||compatibility&&(compatibility.compatible!==true||compatibility.fromSchema!==from||
    !supportsTransition(from,compatibility.toSchema,compatibility.mode)))
    throw Error('Observation session incompatible with preflight');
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
    const expected=rollback?from:compatibility?.toSchema??from;
    compatible(mod,expected);
    if(ticket.session.schema!==from)throw Error('Observation schema changed before activation');
    if(!rollback&&compatibility&&!knownMigrations(mod.updateProtocol.migrateFrom))
      throw Error('Loaded migration declaration differs from preflight');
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

const hex=value=>typeof value==='string'&&/^[0-9a-f]{64}$/.test(value);
function inspect(mod){
  const api=mod.getUpdateGate?.();
  if(!api||api.updateGateCoverage!=='complete-v1'||typeof api.inspect!=='function'||
    typeof api.acquireUpdateGate!=='function'||typeof mod.getUnloadCompletion!=='function'||mod.updateProtocol?.version!==1)
    return {supported:false,idle:false,reason:'Plugin maintenance gate unavailable'};
  const {idle,reason}=api.inspect();
  return {supported:true,idle:idle===true,reason,instanceId:api.instanceId};
}
function capture(ui){
  const draft=ui.capture();
  if(draft.workbenches.length!==4||!['manual','normal','expedition','practice'].every(kind=>draft.workbenches.some(w=>w.kind===kind)))
    throw Error('Expected all four workbenches; refusing incomplete draft capture');
  return draft;
}
function backupDraft(report,draft,snapshot){
  const backup=fs.mkdtempSync(path.join(os.tmpdir(),'poi-fleet-advisor-update-'));
  report.backup=backup;
  fs.writeFileSync(path.join(backup,'draft.json'),JSON.stringify(draft),{flag:'wx',mode:0o600});
  fs.writeFileSync(path.join(backup,'files.json'),JSON.stringify(snapshot),{flag:'wx',mode:0o600});
}
async function run({original,old,ui,report,sourceRoot,dryRun,expectedDigest,expectedInstanceId,expectedDocumentId}){
  if(!sourceRoot)throw Error('A reviewed source directory is required');
  const snapshot=files.prepare(sourceRoot,old.pluginPath);
  report.files=snapshot.files.length;report.snapshotDigest=snapshot.digest;
  report.changedFiles=snapshot.files.filter(f=>f.sha256!==f.beforeHash).map(f=>f.name);
  report.id=old.id;report.installed=snapshot.installed;report.gate=inspect(original);
  const compatibility=report.compatibility=preflight(original,snapshot);
  if(dryRun){
    if(!report.gate.supported||report.gate.idle)report.workbenchDrafts=capture(ui).workbenches.length;
    return {...report,ok:true,dryRun:true};
  }
  if(!compatibility.compatible)throw Error('Observation session incompatible: '+compatibility.reason);
  if(!hex(expectedDigest)||expectedDigest!==snapshot.digest)throw Error('Snapshot digest missing or changed; run dry-run again');
  if(!Number.isFinite(expectedDocumentId)||expectedDocumentId<=0)throw Error('Game document identity unavailable');
  await ui.document(expectedDocumentId);
  ui.check(original);
  const api=original.getUpdateGate?.();
  if(!report.gate.supported||!report.gate.idle||!expectedInstanceId||expectedInstanceId!==api.instanceId||
    expectedInstanceId!==report.gate.instanceId)throw Error('Plugin busy, unprotected, or changed since preflight');
  compatible(original,original.updateProtocol.schema);
  if(!report.changedFiles.length)return {...report,ok:true,skipped:true,reason:'no_changes'};
  const release=api.acquireUpdateGate();
  try{
    const ticket=release?.ticket;
    if(typeof release!=='function'||!ticket||ticket.phase!=='reserved'||ticket.instanceId!==expectedInstanceId||
      Number(ticket.session.raw.documentId)!==expectedDocumentId)throw Error('Plugin maintenance lease or document not confirmed');
    if(ticket.session.schema!==compatibility.fromSchema)throw Error('Live observation schema incompatible with preflight');
    ticket.check();ui.check(original);ui.freeze();
    const draft=capture(ui);report.workbenchDrafts=draft.workbenches.length;
    backupDraft(report,draft,snapshot);
    const initial=ui.gameState();
    const check=()=>{ticket.check();ui.identity();};
    await replace({original,ticket,report,compatibility,disable:ui.disable,enable:ui.enable,load:ui.load,
      copy(){check();files.apply(snapshot,expectedDigest);},
      restore(){files.restore(snapshot);files.verify(snapshot,true);},
      async validate(mod){
        await ui.mount();ui.freeze();check();ui.check(mod);
        await ui.preview();check();
        await ui.restore(draft,check);
        await ui.document(expectedDocumentId);check();
      },
      verify(mod,rollback){
        check();ui.check(mod);files.verify(snapshot,rollback);
        if(!ui.restored(draft))throw Error('Post-update draft mismatch');
        if(!rollback)Object.assign(report,{probe:mod.HOT_PROBE,freshComponent:true,preview:true,draftPreserved:true,
          gameIdentityUnchanged:true,gameUnchanged:initial===ui.gameState(),debuggerDetached:true});
      }});
    report.ok=true;return report;
  }finally{
    if(report.rollback!==false&&typeof release==='function')release();
  }
}
module.exports={run,inspect,preflight,supportsTransition,replace};
