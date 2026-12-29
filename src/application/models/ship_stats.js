'use strict';
const fleetMetrics=require('../../domain/fleet/fleet_metrics');
const equipmentBonuses=require('../../domain/combat/equipment_bonuses');
const openingAsw=require('../../domain/combat/opening_asw');
const panelProjection=require('../../domain/combat/panel_projection');
const {hullStat}=require('../../domain/combat/night_cutin');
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
// Prefer the same intrinsic values as combat scoring. Incomplete equipment
// bonus tables can otherwise move a hull above or below another candidate.
const modernization=['火力','雷装','对空','装甲'];
function barePanel(store,id){
  const ship=store.info.ships[id],master=store.const.$ships[ship.api_ship_id];
  const panel={耐久:Number.isFinite(ship.api_maxhp)?ship.api_maxhp:null};
  for(const {label,value} of draftStats(store,{id,slots:[],ex:-1}))panel[label]=value;
  modernization.forEach((label,index)=>{
    const [field]=equipmentFields[label],hull=hullStat({ship,master},field,index);
    if(hull===null)return;
    const permanent=(ship.api_sp_effect_items||[]).reduce((sum,item)=>sum+Number(item?.[field]||0),0);
    panel[label]=Number.isFinite(permanent)?hull+permanent:null;
  });
  return panel;
}
module.exports={stats,draftStats,barePanel};
