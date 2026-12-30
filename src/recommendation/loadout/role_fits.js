'use strict';
const {hasDuplicateShipFamily}=require('../context');
const {emptyLoadout,completeCombatLoadout}=require('./loadout_policy');
const {equipmentForFleet}=require('./equipment_borrowing');
const {plannedStats}=require('./combat_value');
const {aswStats}=require('../../domain/combat/opening_asw');
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {reading}=require('../../domain/combat/asw_combat');
const {preservesRouting}=require('../../application/joint_fitting_comparison');

// Keep an actual sonar opener and a high night-power escort in contention
// before abandoning an otherwise viable template. Only the matched full
// route readings can justify changing the incumbent.
function escortPairs(store,base,{ctx,option,inventory,automaticFilters,fit}){
  const {scheme,profile}=base;
  if(!profile?.counts?.asw?.maximum||!(profile.counts.surface?.maximum>=2))return [];
  const rows=scheme.ships.map(h=>ctx.byId.get(h.id));
  const slots=rows.flatMap((r,i)=>r.stype===2?[i]:[]);
  if(slots.length!==2||!rows.some(r=>[7,11,18].includes(r.stype)))return [];
  const pool=ctx.roster.filter(r=>r.stype===2&&r.ship.api_nowhp===r.ship.api_maxhp);
  const stats=new Map(pool.map(r=>[r,plannedStats(store,emptyLoadout(store,{ships:[r]}).ships[0])]));
  const surface=r=>(stats.get(r).firePower||0)+(stats.get(r).torpedo||0);
  const rank=score=>pool.slice().sort((a,b)=>score(b)-score(a)||b.level-a.level||a.id-b.id);
  const intrinsic=new Map(pool.map(({ship,master,id})=>[id,aswStats(store,{ship,master,
    before:{slots:ship.api_slot,ex:ship.api_slot_ex},after:{slots:[],ex:-1}}).total||0]));
  const opener=rank(r=>intrinsic.get(r.id)),night=rank(surface),guard=rank(r=>stats.get(r).antiAir||0);
  const keys=new Set([slots.map(i=>rows[i].id).join(',')]),fits=[];
  for(const [left,right,asw] of [[opener,night,true],[opener,guard,true],[guard,night,false]]){
    const pair=left.length&&right.find(r=>!hasDuplicateShipFamily([left[0],r]));
    if(!pair)continue;
    const key=[left[0].id,pair.id].join(',');
    if(keys.has(key))continue;
    keys.add(key);
    const fleet=rows.with(slots[0],left[0]).with(slots[1],pair);
    if(hasDuplicateShipFamily(fleet))continue;
    const draft=emptyLoadout(store,{fleet:scheme.fleet,ships:fleet});
    draft.ships=draft.ships.map((e,i)=>slots.includes(i)?e:scheme.ships[i]);
    const stock=equipmentForFleet(inventory,fleet,automaticFilters);
    const proposal=completeCombatLoadout(store,draft,stock,{area:base.route.area,profile,asw});
    if(!proposal)continue;
    const row=fit(replaceSpareLookout(store,proposal,stock,slots));
    if(!row||row.scores.airRankingTier<base.scores.airRankingTier||!preservesRouting(base,row,option))continue;
    if(asw&&!reading(store,row.scheme.ships[slots[0]]).opening)continue;
    fits.push({name:'escort-pair',row});
  }
  return fits;
}
// The generic filler may choose a second lookout for a four-slot escort.
// Prefer a sonar there, keeping the original night and AA slots.
function replaceSpareLookout(store,scheme,stock,indices){
  const used=new Set(scheme.ships.flatMap(h=>h.slots.concat(h.ex)));
  const lookout=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]===39;
  const ships=scheme.ships.slice();
  for(const i of indices){
    const h=ships[i],slots=h.slots.slice();
    if(slots.concat(h.ex).filter(lookout).length<2)continue;
    const k=slots.findLastIndex(lookout);
    const sonar=stock.filter(x=>!used.has(x.id)&&x.master.api_type[2]===14&&canEquip(store,h.id,x.id,k)&&
      (!x.sourceShipId||x.sourceShipId===h.id||acceptsOtherSlot(store,h.id,x.id,k)))
      .sort((a,b)=>b.master.api_tais-a.master.api_tais||a.id-b.id)[0];
    if(!sonar)continue;
    slots[k]=sonar.id;
    used.add(slots[k]);ships[i]={...h,slots};
  }
  return {...scheme,ships};
}
// Keep the seaplanes and guns of a scout fit. An extra opening torpedo
// can replace utility equipment only if the new hull still passes LoS.
function reconOpeners(store,bases,{ctx,lockedIds,inventory,automaticFilters,fit}){
  const {reconnaissanceScore}=require('../../domain/routes/air_recon');
  const kind=id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2];
  const cruisers=ctx.roster.filter(h=>h.available&&h.stype===3&&!lockedIds.has(h.id))
    .sort((a,b)=>ctx.combatScore(b)-ctx.combatScore(a)||a.id-b.id);
  const output=[],seen=new Set();
  for(const base of new Set(bases.filter(Boolean))){
    const {scheme}=base;
    const used=new Set(scheme.ships.flatMap(h=>h.slots.concat(h.ex)));
    const index=scheme.ships.findIndex(h=>!lockedIds.has(h.id)&&[3,21].includes(ctx.byId.get(h.id).stype)&&
      !h.slots.some(id=>kind(id)===22));
    if(index<0)continue;
    const old=scheme.ships[index],slot=old.slots.findLastIndex(id=>id<=0||[12,13,39].includes(kind(id)));
    if(slot<0)continue;
    const before=reconnaissanceScore(store,scheme);
    for(const hull of cruisers){
      if((hull.master.api_slot_num??hull.ship.api_slotnum??hull.ship.api_slot.length)!==old.slots.length)continue;
      const rows=scheme.ships.map((h,i)=>i===index?hull:ctx.byId.get(h.id));
      if(hasDuplicateShipFamily(rows))continue;
      const weapon=equipmentForFleet(inventory,rows,automaticFilters)
        .filter(i=>!used.has(i.id)&&kind(i.id)===22&&canEquip(store,hull.id,i.id,slot)&&
          (!i.sourceShipId||i.sourceShipId===hull.id||acceptsOtherSlot(store,hull.id,i.id,slot)))
        .sort((a,b)=>b.master.api_raig-a.master.api_raig||a.id-b.id)[0];
      if(!weapon)continue;
      const entry={...old,id:hull.id,slots:old.slots.with(slot,weapon.id)};
      const next={...scheme,ships:scheme.ships.with(index,entry)};
      if(reconnaissanceScore(store,next)<before)continue;
      const trial=fit(rows,next);
      if(!trial||!(trial.scores.openingTorpedoCount>base.scores.openingTorpedoCount))continue;
      const key=JSON.stringify(trial.scheme);
      if(!seen.has(key)){output.push(trial);seen.add(key);}
      break;
    }
    if(output.length===2)break;
  }
  return output;
}
module.exports={escortPairs,replaceSpareLookout,reconOpeners};
