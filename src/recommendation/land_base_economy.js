'use strict';
// Costs are one-time planning references, not observed resource deductions.
const costs=require('../../data/sortie/land_base/assignment_costs.json').costs;
const {maps}=require('../../data/sortie/land_base/maps.json');
const byId=slot=>Number(slot?.itemId??slot?.api_slotid)||0;
const slotNo=slot=>Number(slot?.slotId??slot?.api_squadron_id);
const ready=slot=>Number(slot?.api_state??slot?.state)===1;
function observedBases(store,area){
  const map=maps.find(row=>row.id===area&&row.available);if(!map)return [];
  return (store?.info?.airbase||[]).filter(base=>Number(base.api_area_id)===map.baseAreaId).map(base=>({
    areaId:map.baseAreaId,rid:Number(base.api_rid),mode:Number(base.api_action_kind),
    range:base.api_distance,targets:[],slots:(base.api_plane_info||[]).map(slot=>({
      slotId:slotNo(slot),itemId:byId(slot),count:slot.api_count,maxCount:slot.api_max_count,state:slot.api_state
    }))
  }));
}
function canAssumeResupply(slot){
  return !!byId(slot)&&(!slot.planned||slot.withinBase)&&ready(slot)&&
    Number.isInteger(slot.count)&&Number.isInteger(slot.maxCount)&&slot.count>=0&&slot.count<slot.maxCount;
}
function resupplyReference(base){
  return {...base,slots:base.slots.map(slot=>canAssumeResupply(slot)?{...slot,assumeResupply:true}:{...slot})};
}
// Keep observed counts on the plan. Only the combat reading uses the explicit
// resupply assumption, after verifying the matching observed slot.
function existingDispatches(store,area,bases){
  if(!Array.isArray(bases))return [];
  const observed=observedBases(store,area),output=[];
  for(const active of bases.filter(base=>base.targets?.some(Boolean))){
    const original=observed.find(base=>base.rid===Number(active.rid));
    if(!original||original.slots.length!==4)continue;
    // The selected team may already be the observed team. Preserve all locks
    // and targets while comparing its ready planes after resupply.
    if(original.mode===1&&active.slots?.length===4&&active.slots.every(slot=>!slot.planned&&original.slots.some(old=>
      slotNo(old)===slotNo(slot)&&byId(old)===byId(slot)&&old.count===slot.count&&old.maxCount===slot.maxCount&&
      (!byId(slot)||ready(old))))){
      const full=resupplyReference(active);
      if(full.slots.some((slot,i)=>slot.assumeResupply&&!active.slots[i].assumeResupply))
        output.push(bases.map(base=>base===active?full:base));
    }
    // A first-pass fit may already have replaced part of the current sortie
    // team. Restore the observed baseline too, if no held slot or other draft
    // claims one of its aircraft; comparison must not start after the loss.
    if(original.mode===1&&active.slots?.length===4&&active.slots.some(slot=>slot.planned)&&
      original.slots.every(old=>!byId(old)||ready(old)&&Number.isInteger(old.count)&&Number.isInteger(old.maxCount)&&
        old.count>=0&&old.maxCount>0&&old.count<=old.maxCount)&&
      active.slots.every(slot=>!slot.locked||original.slots.some(old=>slotNo(old)===slotNo(slot)&&byId(old)===byId(slot)))&&
      !bases.some(base=>base!==active&&base.slots?.some(slot=>byId(slot)&&original.slots.some(old=>byId(old)===byId(slot))))){
      const restored=resupplyReference({...active,range:original.range,slots:original.slots.map(old=>({...old,
        locked:!!active.slots.find(slot=>slotNo(slot)===slotNo(old))?.locked}))});
      output.push(bases.map(base=>base===active?restored:base));
    }
    if(active.targetsLocked||active.modeLocked||active.slots?.some(slot=>slot.locked))continue;
    for(const candidate of bases){
      if(candidate===active||candidate.targets?.some(Boolean)||candidate.targetsLocked||
        candidate.modeLocked&&Number(candidate.mode)!==1)continue;
      const actual=observed.find(base=>base.rid===Number(candidate.rid));
      if(!actual||actual.mode!==1||actual.slots.length!==4||
        candidate.slots?.some(slot=>slot.locked)||candidate.slots?.length!==4)continue;
      // Never overwrite another manually edited draft or an unavailable plane.
      if(candidate.slots.some(slot=>!actual.slots.some(old=>slotNo(old)===slotNo(slot)&&byId(old)===byId(slot)))||
        actual.slots.some(slot=>byId(slot)&&(!ready(slot)||!Number.isInteger(slot.count)||
          !Number.isInteger(slot.maxCount)||slot.count<0||slot.maxCount<=0)))continue;
      const replacement={...resupplyReference(actual),mode:1,modePlanned:true,targets:[...active.targets]};
      const old={...original,mode:0,modePlanned:true,targets:[]};
      output.push(bases.map(base=>base===active?old:base===candidate?replacement:base));
    }
  }
  return output;
}
function estimate(store,area,bases){
  const observed=observedBases(store,area);if(!observed.length||!Array.isArray(bases))return null;
  const owners=new Map();
  for(const base of observed)for(const slot of base.slots)if(byId(slot)>0)
    owners.set(byId(slot),{rid:base.rid,slot:slotNo(slot),count:slot.count,max:slot.maxCount});
  let bauxite=0,assignmentBauxite=0,resupplyBauxite=0,unknown=0,unknownAssignments=0,placements=0,moves=0,modeChanges=0,resupplyTeams=0;
  for(const base of bases){
    const original=observed.find(row=>row.rid===Number(base.rid));if(!original)return null;
    if(base.modePlanned&&Number(base.mode)!==original.mode)modeChanges++;
    let needsSupply=false;
    for(const slot of base.slots||[]){
      const id=byId(slot),old=original.slots.find(row=>slotNo(row)===slotNo(slot)),source=owners.get(id);
      if(id!==byId(old))moves++;
      if(id&&!source){
        placements++;
        const master=Number(store.info?.equips?.[id]?.api_slotitem_id),value=costs[master];
        if(Number.isFinite(value)){bauxite+=value;assignmentBauxite+=value;}else {unknown++;unknownAssignments++;}
      }
      // Applying a full base plan also replenishes ready planes on standby
      // teams, so count their retained aircraft rather than only dispatched ones.
      if(source){
        if(!Number.isInteger(source.count)||!Number.isInteger(source.max)||source.count<0||source.max<source.count)unknown++;
        else if(source.max>source.count){const amount=(source.max-source.count)*5;
          bauxite+=amount;resupplyBauxite+=amount;needsSupply=true;}
      }
    }
    if(needsSupply)resupplyTeams++;
  }
  // A swap changes two destinations; treat a reorder as at least one action.
  let operations=placements+Math.max(0,Math.ceil((moves-placements)/2))+modeChanges+resupplyTeams,operationsExact=false;
  let supplyOperations=resupplyTeams;
  try{
    const plan=require('../domain/fleet/land_base_execution_plan').planLandBases(store,{area,bases});
    operations=plan.changed;supplyOperations=plan.bases.filter(base=>base.needsSupply).length;
    operationsExact=true;
  }catch(_){}
  const retained=base=>{const original=observed.find(row=>row.rid===Number(base.rid));
    const ids=new Set(original?.slots.map(byId));return (base.slots||[]).filter(slot=>byId(slot)&&ids.has(byId(slot))).length;};
  const keptSortie=bases.filter(base=>base.targets?.some(Boolean)&&observed.some(old=>old.rid===Number(base.rid)&&old.mode===1))
    .reduce((sum,base)=>sum+retained(base),0);
  return {bauxite:unknown?null:bauxite,knownBauxite:bauxite,assignmentBauxite,resupplyBauxite,unknown,unknownAssignments,
    placements,operations,configurationOperations:Math.max(0,operations-supplyOperations),operationsExact,keptSortie};
}
function cheaper(store,area,a,b){
  const x=estimate(store,area,a),y=estimate(store,area,b);if(!x||!y)return false;
  // An unknown placement price cannot prove a saving merely because fewer
  // aircraft were moved. A known total can still beat a higher known subtotal.
  if(x.unknownAssignments||y.unknownAssignments)
    return !x.unknownAssignments&&!!y.unknownAssignments&&x.assignmentBauxite<y.assignmentBauxite;
  if(x.assignmentBauxite!==y.assignmentBauxite)return x.assignmentBauxite<y.assignmentBauxite;
  if(x.placements!==y.placements)return x.placements<y.placements;
  if(x.configurationOperations!==y.configurationOperations)return x.configurationOperations<y.configurationOperations;
  return x.keptSortie>y.keptSortie;
}
function closeRates(best,other){
  if(!Number.isFinite(best)||!Number.isFinite(other)||best<0||other<0)return false;
  const margin=Math.min(.02,best*.2);
  return other+1e-9>=best-margin;
}
function warningsFor(bases,warnings=[]){
  const external=bases.some(base=>base.slots?.some(slot=>slot.planned&&!slot.withinBase));
  const output=warnings.filter(message=>external||!/航空队换装后需完成转场和补给|计划中的飞机需完成转场并补给/.test(message));
  if(external)output.push('基地飞机换装后需完成转场和补给');
  if(bases.some(base=>base.targets?.some(Boolean)&&base.slots?.some(slot=>slot.assumeResupply)))
    output.push('现有基地飞机按补满后比较；当前搭载数未改变，出击前需补充');
  if(bases.some(base=>base.slots?.some(slot=>slot.planned&&slot.withinBase)))
    output.push('已考虑同海域航空队间调机；出击前需完成调配与补给');
  return [...new Set(output)];
}
module.exports={observedBases,canAssumeResupply,resupplyReference,existingDispatches,estimate,cheaper,closeRates,warningsFor};
