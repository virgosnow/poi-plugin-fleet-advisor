'use strict';
const {ownedShipMaster}=require('../../domain/fleet/owned_ship_master');
// Compare surface fits with the same fleet, route and base allocation.
// Scenario counts are a bounded reference, not actual odds.
const {surfaceAirTradeoffs}=require('./surface_air_tradeoff');
const comparison=require('../../application/joint_fitting_comparison');
const {balancedHybridImprovement,preservesEnrouteParity,preservesBranchOutcomes}=require('../../application/surface_air_comparison');
const {assessCombat}=require('../../application/combat_assessment');
function waterOnlyBattleships(store,scheme){
  return scheme.ships.filter(entry=>{
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    if(![8,9,10].includes(Number(master?.api_stype)))return false;
    const types=entry.slots.map(id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]));
    return types.filter(type=>type===45).length>=2&&types.filter(type=>[1,2,3,38].includes(type)).length<2;
  }).map(entry=>entry.id);
}
function battleshipsNeedingObservation(store,scheme){
  return scheme.ships.filter(entry=>{
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    if(![8,9,10].includes(Number(master?.api_stype)))return false;
    const types=entry.slots.map(id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]));
    return types.filter(type=>[1,2,3,38].includes(type)).length>=2&&
      !types.some((type,index)=>[10,11].includes(type)&&Number(master.api_maxeq?.[index]||0)>0);
  }).map(entry=>entry.id);
}
function fighterHeavyCruisers(store,scheme){
  return scheme.ships.filter(entry=>{
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    if(![3,4,5,6,16,21].includes(Number(master?.api_stype)))return false;
    const types=entry.slots.map(id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]));
    const fighters=types.filter(type=>type===45).length;
    return (fighters>=2||fighters>=1&&types.includes(22))&&
      types.filter(type=>[1,2,3,38].includes(type)).length<2;
  }).map(entry=>entry.id);
}
function unfinishedSurfaceShips(store,scheme,includeCruisers){
  return [...new Set([...waterOnlyBattleships(store,scheme),...battleshipsNeedingObservation(store,scheme),
    ...(includeCruisers?fighterHeavyCruisers(store,scheme):[])])];
}
function preservesRoles(before,after){
  if((after.airRankingTier??0)<(before.airRankingTier??0)||
    (after.openingTorpedoCount??0)<(before.openingTorpedoCount??0)||
    (after.groundAttack?.bonus??0)+1e-9<(before.groundAttack?.bonus??0)||
    (after.antiAirDefense?.value??0)+1e-9<(before.antiAirDefense?.value??0))return false;
  if(before.aswCombat?.status!=='known')return true;
  if(after.aswCombat?.status!=='known'||after.aswCombat.readiness+1e-9<before.aswCombat.readiness||
    after.openingAswCount<before.openingAswCount)return false;
  return (before.aswCombat.nodes||[]).every(node=>{
    const candidate=(after.aswCombat.nodes||[]).find(row=>row.id===node.id);
    return Number.isFinite(node.readiness)&&Number.isFinite(candidate?.readiness)&&candidate.readiness+1e-9>=node.readiness;
  });
}
function preservesGroundEquipment(store,before,after,ground){
  if(!ground)return true;
  const {dedicated}=require('../../domain/combat/installation_attack');
  return before.ships.every(entry=>{
    const candidate=after.ships.find(row=>row.id===entry.id);if(!candidate)return false;
    const kept=new Set(candidate.slots.concat(candidate.ex));
    return entry.slots.concat(entry.ex).filter(id=>id>0).every(id=>{
      const item=store.info.equips[id],master=store.const.$equips[item?.api_slotitem_id];
      return !dedicated(master)||kept.has(id);
    });
  });
}
function recoverSurfaceAir({store,base,option,inventory,heldSlots=[],landBases,makeTrial,valid,scoreFor,assess=assessCombat,
  preservesAir=preservesEnrouteParity}){
  const includeCruisers=true;
  if(!option||!unfinishedSurfaceShips(store,base.scheme,includeCruisers).length)return base;
  const report=row=>({valid:true,scheme:row.scheme,route:row.route,metrics:{airPower:row.route.airControl?.fleetAirPower}});
  const read=row=>assess({store,option,report:report(row),landBases,bossSupport:false,samples:64,timeBudgetMs:2500,bypassCache:true});
  let best=base,reference=null,original=null,oldScores=scoreFor(base);
  const improved=(from,to,previous,current)=>{
    const old=comparison.outcomes(previous),next=comparison.outcomes(current);
    if(!old||!next||previous.diagnostics.target.visits<8||current.diagnostics.target.visits<8||
      !preservesBranchOutcomes(previous,current))return false;
    const strict=comparison.improvesOrMatches(previous,current)&&
      !(Number.isFinite(old.flagshipSunk)&&(!Number.isFinite(next.flagshipSunk)||next.flagshipSunk+1e-9<old.flagshipSunk));
    return strict||balancedHybridImprovement({store,beforeReport:report(from),afterReport:report(to),option,
      landBases,before:previous,after:current});
  };
  // Rebuild proposals after an accepted change so another ship can recover
  // its role without restoring the first ship's discarded water fighters.
  // Always compare with the original as well, preventing small tolerated
  // differences from accumulating over multiple iterations.
  for(let pass=0;pass<3;pass++){
    let accepted=false;
    for(const proposal of surfaceAirTradeoffs(store,best.scheme,inventory,heldSlots).slice(0,12)){
      if(unfinishedSurfaceShips(store,proposal,includeCruisers).length>=unfinishedSurfaceShips(store,best.scheme,includeCruisers).length)continue;
      const trial=makeTrial(proposal);
      if(!trial||!valid(trial)||!preservesRoles(oldScores,scoreFor(trial))||
        !preservesGroundEquipment(store,best.scheme,trial.scheme,!!oldScores.groundAttack?.targets?.length)||
        !comparison.preservesRouting(best,trial,option,landBases)||
        !preservesAir(store,report(best),report(trial),option,landBases))continue;
      if(!reference){reference=read(best);original=reference;}
      const current=read(trial);
      if(!improved(best,trial,reference,current)||!improved(base,trial,original,current))continue;
      best=trial;reference=current;oldScores=scoreFor(trial);accepted=true;break;
    }
    if(!accepted)break;
  }
  return best;
}
module.exports={waterOnlyBattleships,battleshipsNeedingObservation,fighterHeavyCruisers,preservesRoles,preservesGroundEquipment,recoverSurfaceAir};
