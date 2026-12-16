'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const files=require('./live-update-files');
const transaction=require('./reload-transaction');
const drafts=require('./bootstrap-drafts');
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
function edited(draft){
  // An empty ship list does not mean an empty draft: choosing a map, an
  // expedition or even a destination fleet is already a user decision.
  return draft.workbenches.some(({kind,values:v})=>{
    if(kind==='manual')return v.sourceFleet!==1||Object.keys(v.shipDetails||{}).length>0;
    if(!Array.isArray(v.slots)||v.slots.length!==6||v.slots.some(Boolean)||v.fleet!==(kind==='expedition'?2:1)||
      v.selectedQuests?.length||v.completedQuests?.length||v.trainingShipIds?.length||v.excluded?.length||
      v.mapRoute||v.opponentId||v.choices?.length||v.draftContext||v.expeditionCompleted||v.routePhaseAnchor||v.phase||
      v.nodeId||v.pathIndex||v.routeRulesOpen||v.questsOpen||v.includeLandBase===false||
      ['attributeDetails','openOpponents','landBaseDrafts','routeDrafts'].some(key=>Object.keys(v[key]||{}).length))return true;
    if(kind==='practice')return v.practiceFormation!=='auto';
    return v.area!=='1-1'||v.target!=='boss'||v.missionId!==1||v.incomeUnit!=='trip'||v.goal!==(kind==='expedition'?'success':'great');
  });
}
function backupDraft(report,draft,snapshot){
  const backup=fs.mkdtempSync(path.join(os.tmpdir(),'poi-fleet-advisor-update-'));
  report.backup=backup;
  fs.writeFileSync(path.join(backup,'draft.json'),JSON.stringify(draft),{flag:'wx',mode:0o600});
  fs.writeFileSync(path.join(backup,'files.json'),JSON.stringify(snapshot),{flag:'wx',mode:0o600});
}
function exportable(draft){
  draft=structuredClone(draft);
  for(const {values} of draft.workbenches){
    if(values.completedQuests)values.completedQuests=[];
    for(const state of [values,...Object.values(values.routeDrafts||{})]){
      if(state.choices)state.choices=[];
      if(state.draftContext)state.draftContext=null;
      if(state.combat)state.combat=null;
    }
  }
  return draft;
}
async function run({original,old,ui,report,sourceRoot,dryRun,expectedDigest,expectedInstanceId,expectedDocumentId,bootstrap,draftDigest}){
  if(!sourceRoot)throw Error('A reviewed source directory is required');
  if(bootstrap!==undefined&&!['export-drafts','restore-drafts'].includes(bootstrap))throw Error('Invalid bootstrap action');
  const snapshot=files.prepare(sourceRoot,old.pluginPath);
  const installed=snapshot.installed;
  report.files=snapshot.files.length;report.snapshotDigest=snapshot.digest;
  report.changedFiles=snapshot.files.filter(f=>f.sha256!==f.beforeHash).map(f=>f.name);
  report.id=old.id;report.installed=installed;report.gate=inspect(original);
  if(dryRun){
    const draft=capture(ui);report.workbenchDrafts=draft.workbenches.length;
    if(!report.gate.supported&&!original.getUpdateGate){
      // Preflight uses the exact same projection but never writes the draft.
      try{drafts.project(exportable(draft),ui.store());report.draftExportReady=true;}
      catch(_){report.draftExportReady=false;report.draftExportIssue='Draft cannot be safely projected';}
    }
    return {...report,ok:true,dryRun:true};
  }
  if(!hex(expectedDigest)||expectedDigest!==snapshot.digest)throw Error('Snapshot digest missing or changed; run dry-run again');
  if(!Number.isFinite(expectedDocumentId)||expectedDocumentId<=0)throw Error('Game document identity unavailable');
  await ui.document(expectedDocumentId);
  ui.check(original);
  if(bootstrap==='export-drafts'){
    if(report.gate.supported||original.getUpdateGate)throw Error('Only legacy installations may export drafts');
    // The old plugin cannot prove quiescence. Export only a synchronous,
    // projected copy and never disable it, edit its state, or install files.
    const draft=exportable(capture(ui));
    return {ok:true,exported:true,...drafts.exportDraft({draft,snapshotDigest:snapshot.digest,installed,store:ui.store()})};
  }
  const api=original.getUpdateGate?.();
  if(!report.gate.supported||!report.gate.idle||!expectedInstanceId||expectedInstanceId!==api.instanceId||
    expectedInstanceId!==report.gate.instanceId)throw Error('Plugin busy, unprotected, or changed since preflight');
  transaction.compatible(original,original.updateProtocol.schema);
  const release=api.acquireUpdateGate();
  try{
    const ticket=release?.ticket;
    if(typeof release!=='function'||!ticket||ticket.phase!=='reserved'||ticket.instanceId!==expectedInstanceId||
      Number(ticket.session.raw.documentId)!==expectedDocumentId)throw Error('Plugin maintenance lease or document not confirmed');
    ticket.check();ui.check(original);ui.freeze();
    const draft=capture(ui);report.workbenchDrafts=draft.workbenches.length;
    if(bootstrap==='restore-drafts'){
      if(report.changedFiles.length||edited(draft))throw Error('Restore requires an up-to-date plugin and empty workbenches');
      const saved=drafts.loadDraft({installed,draftDigest,store:ui.store()});
      try{
        await ui.restore(saved,ticket.check);
        await ui.document(expectedDocumentId);await ticket.drain();ticket.check();ui.check(original);
        files.verify(snapshot);
        // The account can still receive new equipment or fleet observations
        // while React is restoring its state. Recheck before consuming proof.
        drafts.loadDraft({installed,draftDigest,store:ui.store()});
        if(!ui.restored(saved))throw Error('Restored draft did not match');
        const receipt=drafts.finishDraft({draftDigest});
        return {ok:true,draftRestored:true,...receipt};
      }catch(error){
        try{ticket.check();await ui.restore(draft,ticket.check);}
        catch(_){report.rollback=false;report.rollbackError='Draft restoration interrupted; keep backup and inspect account';}
        throw error;
      }
    }
    backupDraft(report,draft,snapshot);
    const initial=ui.gameState();
    const check=()=>{ticket.check();ui.identity();};
    await transaction.replace({original,ticket,report,disable:ui.disable,enable:ui.enable,load:ui.load,
      copy(){check();files.apply(snapshot,expectedDigest);},
      restore(){files.restore(snapshot);files.verify(snapshot,true);},
      async validate(mod,rollback){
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
module.exports={run,inspect};
