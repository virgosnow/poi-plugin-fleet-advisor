'use strict';
const fleetMetrics=require('../../domain/fleet/fleet_metrics');
const equipmentBonuses=require('../../domain/combat/equipment_bonuses');
const openingAsw=require('../../domain/combat/opening_asw');
const panelProjection=require('../../domain/combat/panel_projection');
const fields=[['火力','api_karyoku'],['雷装','api_raisou'],['对空','api_taiku'],['装甲','api_soukou'],
  ['对潜','api_taisen'],['索敌','api_sakuteki'],['回避','api_kaihi'],['运','api_lucky']];
const equipmentFields={火力:['api_houg','firePower'],雷装:['api_raig','torpedo'],对空:['api_tyku','antiAir'],
  装甲:['api_souk','armor'],索敌:['api_saku','scout'],回避:['api_houk','avoid']};
function stats(ship){
  return fields.map(([label,key])=>{
    const raw=ship?.[key],value=Array.isArray(raw)?raw[0]:raw;
    return {label,value:typeof value==='number'&&Number.isFinite(value)?value:null};
  });
}
// Game panels already contain the equipped items and their blue bonuses.
// Rebuild the hull once, then apply the complete draft (including synergy).
function draftStats(store,entry){
  const ship=store?.info?.ships?.[entry?.id],observed=stats(ship);
  if(!ship||!Array.isArray(ship.api_slot)||!Array.isArray(entry?.slots))
    return observed.map(row=>row.label==='运'?row:{...row,value:null});
  const sameItems=(a,b)=>{
    const ids=x=>[...(x.slots||[]),x.ex].filter(id=>Number(id)>0).map(Number).sort((x,y)=>x-y).join(',');
    return ids(a)===ids(b);
  };
  const before={slots:ship.api_slot,ex:ship.api_slot_ex},after={slots:entry.slots,ex:entry.ex};
  if(sameItems(before,after))return observed;
  try{
    const {projectShip}=fleetMetrics;
    const {combatBonuses}=equipmentBonuses;
    const {aswStats}=openingAsw;
    const {projectPanel}=panelProjection;
    const current=projectShip(store,entry.id),draft=projectShip(store,entry.id,after);
    const oldBonus=combatBonuses(store,current),newBonus=combatBonuses(store,draft);
    const bonusKnown=oldBonus.known&&newBonus.known;
    return observed.map(row=>{
      if(row.label==='运'||row.value===null)return row;
      if(row.label==='对潜')return {...row,value:aswStats(store,draft).total};
      const [field,bonus]=equipmentFields[row.label];
      const reading=projectPanel({observed:row.value,worn:current.items,fitted:draft.items,field,
        oldBonus:oldBonus[bonus],newBonus:newBonus[bonus],bonusKnown,requireKnownBonus:true,requireNonnegativeHull:true});
      return {...row,value:reading.value};
    });
  }catch(_){return observed.map(row=>row.label==='运'?row:{...row,value:null});}
}
module.exports={stats,draftStats};
