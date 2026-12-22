'use strict';
const {createHash}=require('node:crypto');
const {REFERENCE_EQUIPMENT_IDS}=require('../domain/combat/practice_enemy_loadout');
const jets=require('../domain/combat/jet_aviation');
const {forecastShip,forecastItem}=require('./forecast_inputs');

function practiceSteel(store,slots){
  const hasJet=slots.some(entry=>entry?.slots?.some(id=>id>0&&jets.isJet(
    store.const?.$equips?.[store.info?.equips?.[id]?.api_slotitem_id]?.api_type?.[2])));
  return hasJet?{steel:jets.steelAvailable(store)}:null;
}

// Forecast only: neither search inventory nor the opponent's public profile
// (name, comment, previous result, sync time) participates in the simulation.
function inputs(store,slots,opponent){
  const info=store.info||{},masters=store.const||{},ships={},equips={},$ships={},$equips={},$equipShip={},$shipTypes={};
  for(const entry of slots){
    if(!entry)continue;
    const ship=ships[entry.id]=info.ships?.[entry.id];
    if(ship)$ships[ship.api_ship_id]=masters.$ships?.[ship.api_ship_id];
    for(const id of [...entry.slots||[],entry.ex,...ship?.api_slot||[],ship?.api_slot_ex])if(id>0){
      const item=equips[id]=info.equips?.[id];
      if(item)$equips[item.api_slotitem_id]=masters.$equips?.[item.api_slotitem_id];
    }
  }
  for(const {masterId} of opponent?.ships||[]){
    const master=$ships[masterId]=masters.$ships?.[masterId];
    $equipShip[masterId]=masters.$equipShip?.[masterId];
    if(master)$shipTypes[master.api_stype]=masters.$shipTypes?.[master.api_stype];
  }
  for(const id of REFERENCE_EQUIPMENT_IDS)$equips[id]=masters.$equips?.[id];
  return {info:{ships,equips,fleets:[],server:info.server||null,resources:practiceSteel(store,slots),
    basic:{api_member_id:info.basic?.api_member_id,api_level:info.basic?.api_level}},
    const:{$ships,$equips,$shipTypes,$equipShip},selectorTables:store.selectorTables};
}

function practiceForecastKey(store,slots,opponent){
  // The worker sees a packed scheme; the UI also has empty positions and pins.
  const draft=slots.filter(Boolean).map(({id,slots,ex})=>[id,slots,ex]);
  const view=inputs(store,slots,opponent);
  for(const id of Object.keys(view.info.ships))view.info.ships[id]=forecastShip(view.info.ships[id],{practice:true});
  for(const id of Object.keys(view.info.equips))view.info.equips[id]=forecastItem(view.info.equips[id]);
  return createHash('sha256').update(JSON.stringify([draft,opponent?.id,opponent?.level,opponent?.ships,view])).digest('hex');
}

function practiceCombatStore(store,scheme,opponent){
  const view=inputs(store,scheme.ships,opponent);
  // Bonus rules walk reverse remodel chains, including masters outside the
  // draft. Only their edges are needed. Never copy the whole owned inventory.
  for(const [id,master] of Object.entries(store.const.$ships)){
    if(!view.const.$ships[id]&&Number(master?.api_aftershipid)>0)view.const.$ships[id]={api_aftershipid:master.api_aftershipid};
  }
  return view;
}

// Worker only. Aggregate the XP ranges here, not on each UI render, and never
// transfer the 1024 per-trial HP/MVP records used for variant ranking.
function assessPracticeCombat(store,{scheme,opponent,ownFormation}){
  const enemy=require('../recommendation/practice').opponentProfile(store,opponent);
  const combat=require('../domain/combat/practice_forecast');
  ownFormation??=combat.recommendFormation(store,scheme,enemy)||'auto';
  let forecast,experience,training=null,expectedPerShip;
  try{
    const {xpScenarios,...summary}=combat.estimate(store,scheme,enemy,{ownFormation});
    forecast=summary;
    if(xpScenarios?.length){
      const samples=xpScenarios.length;
      const rates=Object.fromEntries(summary.rows.map(row=>[row.label,row.count/samples]));
      const saRate=(rates.S||0)+(rates.A||0);
      const xp=require('../domain/combat/practice_experience').estimateFromScenarios(store,scheme,opponent,xpScenarios);
      expectedPerShip=xp.expectedPerShip;
      training={samples,winRate:saRate+(rates.B||0),saRate,flagshipId:scheme.ships[0].id,
        flagshipMvpRate:xpScenarios.filter(s=>s.ownHp[0]>0&&s.mvpIndex===0).length/samples,
        flagshipExpectedXp:xp.expectedPerShip?.[0]??null};
    }
  }catch(_){forecast={status:'unknown',reason:'战斗资料不足'};}
  try{experience=require('../domain/combat/practice_experience').estimateForecast(store,scheme,opponent,forecast);}
  catch(_){experience={status:'unknown',reason:'经验资料不足'};}
  if(expectedPerShip)experience={...experience,expectedPerShip};
  return {forecast,experience,training,ownFormation,fingerprint:practiceForecastKey(store,scheme.ships,opponent)};
}
module.exports={practiceForecastKey,practiceCombatStore,assessPracticeCombat,practiceSteel};
