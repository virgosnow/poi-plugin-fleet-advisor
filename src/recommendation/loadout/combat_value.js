'use strict';
// Ranking policies, not damage/accuracy formulas. Numerical blue bonuses and
// mutually exclusive AA cut-ins come from the same rules as the UI badges.
const {projectShip}=require('../../domain/fleet/fleet_metrics');
const perf=require('../../shared/performance_trace');
const {calculationContext,calculationTable}=require('../../shared/calculation_cache');
const {dayImprovement}=require('../../domain/combat/attack_power');
const {nightImprovement}=require('../../domain/combat/night_cutin');
const {combatBonuses}=require('../../domain/combat/equipment_bonuses');
const {projectPanel}=require('../../domain/combat/panel_projection');
const {fitChange,fitForLoadout}=require('../../domain/combat/gun_fit');
const {createScoreTable,bindScoreTable}=require('../../domain/combat/loadout_score_table');
const {fleetAntiAir,antiAirCutins}=require('../../domain/combat/anti_air_cutin');
const {snapshotMemo}=require('../../domain/fleet/equipment_planner');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const type=m=>Number(m?.api_type?.[2]);
const num=v=>Number((Array.isArray(v)?v[0]:v)||0);
const effectKeys=new WeakMap();
function targetFor(store,entry){
  const ship=store.info.ships[entry.id];
  const state={slots:entry.slots||ship.api_slot,ex:entry.ex??ship.api_slot_ex};
  return projectShip(store,entry.id,state);
}
function effectKey(target){
  if(effectKeys.has(target))return effectKeys.get(target);
  const key=JSON.stringify([target.ship.api_ship_id,target.items.map(e=>
    [e.instance?.api_slotitem_id,e.type,e.instance?.api_level??null]).sort((a,b)=>
    a[0]-b[0]||a[1]-b[1]||(a[2]??-1)-(b[2]??-1))]);
  effectKeys.set(target,key);return key;
}
function blueStats(store,target){
  // Only scalar facts are shared between equivalent inventory instances.
  // Ownership, slot legality and instance allocation remain with the caller.
  return snapshotMemo(store,'combatValue.blue',effectKey(target),()=>{
    const b=combatBonuses(store,target);
    return {firePower:b.firePower,torpedo:b.torpedo,antiAir:b.antiAir,avoid:b.avoid,accuracy:b.accuracy,armor:b.armor,known:b.known,reasons:b.reasons};
  });
}
function plannedStats(store,entry){
  perf.count('combat.panels.read');
  const timing=perf.begin('combat.panels');try{
  return snapshotMemo(store,'combatValue.panels',JSON.stringify(entry),()=>{
    perf.count('combat.panels.build');
    const target=targetFor(store,entry),before=targetFor(store,{id:entry.id});
    const oldBlue=blueStats(store,before),blue=blueStats(store,target),known=oldBlue.known&&blue.known;
    const raw=(t,key)=>t.items.reduce((n,e)=>n+Number(e.master?.[key]||0),0);
    const panel=(key,field,bonus)=>projectPanel({observed:num(target.ship[key]),worn:before.items,fitted:target.items,field,
      oldBonus:oldBlue[bonus],newBonus:blue[bonus],bonusKnown:known,strictEquipment:false}).value;
    return {firePower:panel('api_karyoku','api_houg','firePower'),torpedo:panel('api_raisou','api_raig','torpedo'),
      antiAir:panel('api_taiku','api_tyku','antiAir'),armor:panel('api_soukou','api_souk','armor'),
      evasion:panel('api_kaihi','api_houk','avoid'),accuracy:raw(target,'api_houm')+(blue.known?blue.accuracy:0),
      known,reasons:[...new Set([...oldBlue.reasons,...blue.reasons])]};
  });
  }finally{perf.end(timing);}
}
function airExposure(store,profile,reference){
  if(!profile)return 0;
  return snapshotMemo(store,'combatValue.airExposure',reference||profile,()=>{
    const ref=reference||(profile.area?require('../../domain/routes/route_air').routeAirReference({},profile.area,profile):null);
    if(ref?.nodes?.length){
      const nodes=ref.nodes.filter(n=>!n.noAirBattle&&n.kind!=='asw');
      // Unknown enemy air is not zero proof, but is not a measured probability.
      return Math.min(2,nodes.reduce((n,p)=>n+(p.enemyAirPower>0?1:p.enemyAirPower==null ? .25:0),0));
    }
    return Math.min(2,Number(profile.counts?.air?.maximum||0));
  });
}
function losNeeded(store,profile,area){
  if(!profile)return false;
  return snapshotMemo(store,'combatValue.losNeeded',profile,()=>{
    const paths=profile.routePaths?.length?profile.routePaths.map(p=>p.nodes):profile.examples||[];
    return paths.some(nodes=>require('../../domain/routes/route_plans').losGates(area||profile.area,nodes,profile.phase).length>0);
  });
}
function cutinsFor(store,target){
  return snapshotMemo(store,'combatValue.cutins',effectKey(target),()=>antiAirCutins(target));
}
function antiAirScore(store,scheme,profile,reference){
  const timing=perf.begin('score.antiAir');try{
  const exposure=airExposure(store,profile,reference);
  if(!exposure)return {value:0,rate:null,exposure:0};
  const targets=scheme.ships.map(e=>targetFor(store,e));
  const aa=snapshotMemo(store,'combatValue.fleetCi',JSON.stringify(targets.map(t=>[t.id,effectKey(t)])),()=>
    fleetAntiAir(targets,t=>cutinsFor(store,t)));
  const value=aa.known?aa.rows.reduce((n,c)=>n+c.rate*((c.fixed||0)+4*((c.multiplier||1)-1)),0)*exposure:0;
  return {value,rate:aa.total,exposure,known:aa.known&&aa.rows.every(c=>c.fixed!==null&&c.multiplier!==null)};
  }finally{perf.end(timing);}
}
const rawAttack=m=>Number(m.api_houg||0)*3+Number(m.api_houm||0)*2+Number(m.api_raig||0);
// Firepower contributes to both attacks (weight 3), torpedo to night only
// (weight 1). Apply the same split to improvement power, independently of
// ship-specific bonuses. Unknown levels confer no estimated advantage.
function improvementScore(store,item,dayWeight=2,nightWeight=1){
  const instance=store.info.equips[item.id];
  if(!(instance?.api_level>0))return 0;
  const gear={instance,master:item.master,type:type(item.master)};
  return dayWeight*(dayImprovement(gear)??0)+nightWeight*(nightImprovement(gear)??0);
}
function preferImproved(store,a,b){
  const first=store.info.equips[a.id],second=store.info.equips[b.id];
  return (second?.api_alv||0)-(first?.api_alv||0)||(second?.api_level||0)-(first?.api_level||0)||a.id-b.id;
}
const scopes=new WeakMap(),bindings=new WeakMap();
function withScoreTable(store,descriptor,fn){
  const previous=scopes.get(store);
  let bound=null;
  if(descriptor){
    try{
      const cached=bindings.get(descriptor);
      if(cached?.store===store)bound=cached.bound;
      else{
        bound=bindScoreTable(store,descriptor);
        if(bound)bindings.set(descriptor,{store,bound});
      }
    }catch(_){/* Unsupported or incomplete snapshot: use normal scoring. */}
  }
  if(bound)scopes.set(store,bound);else if(previous)scopes.delete(store);
  try{return fn();}finally{
    if(previous)scopes.set(store,previous);else if(bound)scopes.delete(store);
  }
}
function scoreContext(store,entry,slot,options){
  const bind=scopes.get(store);
  return bind?bind(entry,slot,!options.auxiliary&&options.dayFit!==false):undefined;
}
function affinityScore(fire,torpedo,aa,avoid,accuracy,armor,air){
  return 3*fire+torpedo+.2*air*aa+.3*avoid+2*accuracy+armor;
}
function equipmentAffinity(store,entry,item,slot,air,asw){
  const ship=store.info.ships[entry.id];
  const slots=entry.slots.slice(),ex=slot==='ex'?-1:entry.ex;
  if(slot!=='ex')slots[slot]=-1;
  const key=JSON.stringify([ship.api_ship_id,slots,ex,slot,item.master.api_id,store.info.equips[item.id]?.api_level??null,air,asw]);
  return snapshotMemo(store,'combatValue.affinity',key,()=>{
    const before={...entry,slots,ex};
    const after={...before,slots:slots.slice()};if(slot==='ex')after.ex=item.id;else after.slots[slot]=item.id;
    const oldTarget=targetFor(store,before),newTarget=targetFor(store,after),old=blueStats(store,oldTarget),next=blueStats(store,newTarget);
    let score=old.known&&next.known?affinityScore(next.firePower-old.firePower,next.torpedo-old.torpedo,
      next.antiAir-old.antiAir,next.avoid-old.avoid,next.accuracy-old.accuracy,next.armor-old.armor,air):0;
    if(asw){
      const bonus=require('../../domain/combat/opening_asw').bonus;
      const items=t=>t.items.map(e=>({id:Number(e.instance?.api_slotitem_id),level:e.instance?.api_level??0,type:e.type,master:e.master,raw:Number(e.master?.api_tais||0)}));
      const a=bonus(store,oldTarget,items(oldTarget)),b=bonus(store,newTarget,items(newTarget));
      if(a.known&&b.known)score+=b.value-a.value;
    }
    return score;
  });
}
function utilityRoles(store,entry){
  const ship=store.info.ships[entry.id],items=[...(entry.slots||ship.api_slot),entry.ex??ship.api_slot_ex]
    .filter(id=>id>0).map(id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]);
  return {radars:items.filter(m=>[12,13,93].includes(type(m))).length,
    aaCore:items.some(m=>Number(m?.api_type?.[3])===16||[21,36].includes(type(m)))};
}
function equipmentValue(store,entry,item,slot,options={},roles){
  return scoreEquipment(store,entry,item,slot,options,roles,scoreContext(store,entry,slot,options));
}
function scoreEquipment(store,entry,item,slot,options,roles,context){
    const {air=0,los=false,asw=false,auxiliary=false,dayFit=true}=options;
    const m=item.master,t=type(m),delta=context?.bonuses(item.id);
    let blueValue;
    if(delta){
      perf.count('loadout.table.hit');
      blueValue=affinityScore(delta[0],delta[1],delta[2],delta[3],delta[4],delta[5],air);
      if(asw)blueValue+=delta[6];
    }else{
      if(context!==undefined)perf.count('loadout.table.miss');
      blueValue=equipmentAffinity(store,entry,item,slot,air,asw);
    }
    const improvement=improvementScore(store,item);
    if(!auxiliary){
      let fit=0;
      if(dayFit&&[1,2,3].includes(t)){
        const fast=delta?context.fit?.(item.id):null;
        if(fast!=null)fit=fast;
        else{
          const change=fitChange(store,entry.id,entry,slot,item.id);
          if(change.known)fit=change.delta;
        }
      }
      // Main-gun selection must weigh both visible accuracy and fit together.
      // This is a preference, not a conversion to an actual hit probability.
      return rawAttack(m)+improvement+blueValue+.2*air*Number(m.api_tyku||0)+.3*Number(m.api_houk||0)+(asw?Number(m.api_tais||0):0)+fit*4;
    }
    const radar=[12,13,93].includes(t),{radars,aaCore}=roles||utilityRoles(store,entry);
    // Prefer a complementary role once a ship already has a radar. This is a
    // bounded loadout preference; radar accuracy still stacks in the game.
    const hitWeight=radar&&radars?(radars===1 ? .2:.05):1;
    // Initial fill only seeds a complementary radar role. Full combination
    // bonuses and mutually exclusive CI probabilities are scored on candidates.
    const ci=air&&radar&&!radars&&aaCore?8*air:0;
    const aa=Number(m.api_tyku||0)*.2*air;
    return Number(m.api_houg||0)*3+Number(m.api_houm||0)*2*hitWeight+Number(m.api_raig||0)+
      Number(m.api_souk||0)+Number(m.api_houk||0)+Number(m.api_saku||0)*(los?1:.1)*(radar&&radars ? .2:1)+
      aa+improvement+blueValue+ci+(asw?Number(m.api_tais||0):0);
}
function equipmentGroups(store,items){
  return snapshotMemo(store,'combatValue.equipmentGroups',items,()=>{
    const groups=new Map();
    for(const item of items){
      const key=JSON.stringify([item.master.api_id,store.info.equips[item.id]?.api_level??null]);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(item);
    }
    return [...groups.entries()];
  });
}
// The inventory already reflects borrowing settings. Only within that exact
// pool and snapshot can different outfits reuse a ship's legal copies per slot.
function legalGroups(store,shipId,items,slot){
  const cache=snapshotMemo(store,'combatValue.legalGroups',items,()=>new Map());
  const key=JSON.stringify([shipId,slot]);
  if(cache.has(key))return cache.get(key);
  const legal=[];
  for(const [group,members] of equipmentGroups(store,items)){
    const item=members[0];
    let eligible=false,borrow=false;
    try{eligible=canEquip(store,shipId,item.id,slot);borrow=eligible&&acceptsOtherSlot(store,shipId,item.id,slot);}catch(_){/* Missing legality data is never accepted. */}
    if(!eligible)continue;
    const copies=borrow?members:members.filter(i=>!i.sourceShipId||i.sourceShipId===shipId);
    if(copies.length)legal.push({group,item,copies});
  }
  if(cache.size>=2048)cache.delete(cache.keys().next().value);
  cache.set(key,legal);return legal;
}
function prepareLoadoutScores(store){
  return calculationContext('loadoutScores',store,()=>
    calculationTable('loadoutScores',[store.const.$ships,store.const.$equips],4096));
}
// Value depends on the fitted masters and stars, not which copy is available.
// Engine fit can also depend on the observed speed and original propulsion.
// Keep all legality, borrowing, inventory and tie ordering outside this table.
function scoreKey(store,entry,slots,ex,slot,options,roles){
  const ship=store.info.ships[entry.id];
  const describe=id=>{
    if(!(id>0))return null;
    const item=store.info.equips[id];
    return [item?.api_slotitem_id,item?.api_level??null];
  };
  const outfit=[...slots,ex??ship.api_slot_ex].map(describe);
  const engines=outfit.some(e=>[33,34,87].includes(e?.[0]))?
    [ship.api_soku,...ship.api_slot.map(describe),describe(ship.api_slot_ex)]:null;
  return JSON.stringify([ship.api_ship_id,ship.api_lv,slot,options,roles,outfit,engines]);
}
function rankEquipment(store,entry,items,slot,options){
  const timing=perf.begin(options.auxiliary?'loadout.rank.auxiliary':'loadout.rank.guns');try{
  // Score a master/improvement group once, then use its real instances in the
  // original deterministic tie order. No extra whole-fleet search is added.
  const cache=snapshotMemo(store,'combatValue.equipmentOrders',items,()=>new Map());
  // The current outfit cannot change during this synchronous ranking. Read its
  // complementary radar/AA roles once, instead of once per equipment group.
  const roles=options.auxiliary?utilityRoles(store,entry):null;
  const contextualSlots=options.auxiliary?entry.slots:entry.slots.map((id,k)=>k===slot?-1:id);
  const contextualEx=!options.auxiliary&&slot==='ex'?-1:entry.ex;
  const key=JSON.stringify([entry.id,slot,options,roles,contextualSlots,contextualEx]);
  if(cache.has(key)){perf.count('loadout.rank.hit');return cache.get(key);}
  perf.count('loadout.rank.build');
  const ranked=[];
  const table=prepareLoadoutScores(store);
  const context=scoreKey(store,entry,contextualSlots,contextualEx,slot,options,roles);
  const values=table?table.lookup(context)||{}:snapshotMemo(store,'combatValue.scores',context,()=>({}));
  let changed=false,scoring;
  for(const {group,item,copies} of legalGroups(store,entry.id,items,slot)){
    if(options.oneOne&&rawAttack(item.master)<=0)continue;
    let score=values[group];
    if(score===undefined){
      if(!changed)scoring=scoreContext(store,entry,slot,options);
      score=scoreEquipment(store,entry,item,slot,options,roles,scoring);
      if(Number.isFinite(score)){values[group]=score;changed=true;}
    }
    if(options.auxiliary&&!(score>0))continue;
    for(const copy of copies)ranked.push({copy,score});
  }
  if(table&&changed)table.put(context,values);
  const result=ranked.sort((a,b)=>b.score-a.score||preferImproved(store,a.copy,b.copy)).map(row=>row.copy);
  if(cache.size>=2048)cache.delete(cache.keys().next().value);cache.set(key,result);return result;
  }finally{perf.end(timing);}
}
const rankGuns=(store,entry,items,slot,air,dayFit=true,asw=false)=>rankEquipment(store,entry,items,slot,{air,dayFit,asw});
function gunFit(store,entry){
  return snapshotMemo(store,'combatValue.gunFit',JSON.stringify([entry.id,entry.slots,entry.ex]),()=>fitForLoadout(store,entry.id,entry));
}
// Keep the effect bounded and saturate large positive equipment bonuses: hit
// chance has a cap, while a large negative fit penalty must remain visible.
// This is a ranking proxy, not a prediction of the actual hit rate.
const accuracyScore=(accuracy,fit=0)=>Math.max(-30,Math.min(12,accuracy+fit))*1.5;
module.exports={targetFor,blueStats,plannedStats,airExposure,losNeeded,antiAirScore,improvementScore,preferImproved,equipmentValue,legalGroups,rankGuns,rankEquipment,
  prepareLoadoutScores,createScoreTable,withScoreTable,gunFit,accuracyScore};
