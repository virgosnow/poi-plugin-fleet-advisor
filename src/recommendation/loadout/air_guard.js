'use strict';
const {hasDuplicateShipFamily}=require('../context');
const {equipmentForFleet}=require('./equipment_borrowing');
const {targetFor,antiAirScore}=require('./combat_value');
const {canEquip,assignNormalSlots}=require('../../domain/fleet/equipment_rules');
const {antiAirCutins}=require('../../domain/combat/anti_air_cutin');
const {preservesRouting}=require('../../application/joint_fitting_comparison');

// On a weak Boss plan, try a stronger defender without taking torpedoes
// away from the finishers. Reuse the exact guns and radar. Only a genuinely
// spare slot may take an additional night or submarine countermeasure.
function airGuardFits(store,base,{ctx,option,inventory,automaticFilters,fit}){
  const {profile,scheme}=base,defense=base.scores?.antiAirDefense;
  if(!defense?.exposure||!defense.value||defense.known===false)return [];
  const rows=scheme.ships.map(h=>ctx.byId.get(h.id));
  const used=new Set(scheme.ships.flatMap(h=>h.slots.concat(h.ex)));
  const type=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2];
  const candidates=[];
  for(const [i,h] of scheme.ships.entries()){
    if(rows[i].stype!==2||h.slots.some(id=>type(id)===5))continue;
    const own=targetFor(store,h);
    if(!antiAirCutins(own).length||own.items.filter(e=>e.master.api_type[3]===16).length<2)continue;
    for(const hull of ctx.roster){
      const size=hull.master.api_slot_num;
      if(hull.stype!==2||!hull.available||rows.includes(hull)||![h.slots.length,h.slots.length+1].includes(size))continue;
      const fleet=rows.with(i,hull);
      if(hasDuplicateShipFamily(fleet))continue;
      const entry={id:hull.id,slots:h.slots.concat(size>h.slots.length?[-1]:[]),ex:h.ex};
      if(entry.ex>0&&!canEquip(store,hull.id,entry.ex,'ex'))continue;
      // Evaluate the cut-in recipes before spending a route check on the hull.
      const candidate={...scheme,ships:scheme.ships.with(i,entry)};
      const score=antiAirScore(store,candidate,profile);
      if(!score.known||score.value<=defense.value)continue;
      candidates.push({hull,fleet,entry,i,score:score.value});
    }
  }
  candidates.sort((a,b)=>b.score-a.score||b.entry.slots.length-a.entry.slots.length||
    b.hull.level-a.hull.level||a.hull.id-b.hull.id);
  for(const {fleet,entry,i} of candidates){
    const stock=equipmentForFleet(inventory,fleet,automaticFilters);
    const allowed=new Set(stock.map(s=>s.id));
    if([...used].some(id=>id>0&&!allowed.has(id)))continue;
    const extras=[];
    if(entry.slots.at(-1)===-1){
      for(const kind of [33,...(profile.counts?.asw?.maximum?[14]:[])]){
        if(kind===33&&[...used].some(id=>type(id)===33))continue;
        const item=stock.filter(s=>!used.has(s.id)&&type(s.id)===kind)
          .sort((a,b)=>(b.master.api_tais||0)-(a.master.api_tais||0)||a.id-b.id)[0];
        if(item)extras.push(item.id);
      }
    }
    const out=[];
    for(const extra of [...extras,null]){
      if(!extra&&out.length)break;
      const slots=assignNormalSlots(store,entry,extra?entry.slots.with(-1,extra):entry.slots);
      if(!slots||slots.some((id,k)=>id>0&&k&&slots[k-1]<=0))continue;
      const row=fit({...scheme,ships:scheme.ships.with(i,{...entry,slots})});
      if(!row||row.scores.airRankingTier<base.scores.airRankingTier||
        !(row.scores.antiAirDefense?.value>defense.value)||!preservesRouting(base,row,option))continue;
      out.push({name:extra&&type(extra)===33?'guard-flare':extra?'guard-sonar':'air-guard',row});
    }
    if(out.length)return out;
  }
  return [];
}
module.exports={airGuardFits};
