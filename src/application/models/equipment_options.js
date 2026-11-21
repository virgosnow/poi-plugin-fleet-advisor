'use strict';
const R=require('../../domain/fleet/equipment_rules');
const {unverifiedRelocation}=require('../../domain/fleet/airbase_relocation');
const {normalizeName}=require('../../shared/name_matching');
const {equipmentItem,withGunFit}=require('./equipment_detail');
function item(store,id,slot){
  return equipmentItem(store,id,slot);
}
function equipmentOptions(store,slots,index,slot,search='',reservedEquipment=[]){
  const ship=slots[index],term=normalizeName(search).toLowerCase();if(!ship)return [];
  const rules=R.tables(store),categories=new Map();
  const labels={1:'舰上战斗机',2:'舰爆／舰攻',3:'侦察机／水上机',4:'主炮',5:'特殊炮弹／强化装备',
    6:'副炮／对空',7:'鱼雷／潜航艇',8:'对潜装备',9:'电探',10:'登陆／运输',11:'人员／物资',
    12:'陆上机',13:'装甲／机关',14:'其他装备'};
  rules.equipFilterCategories.filter(c=>c.id!==0).forEach((category,order)=>category.details.forEach((detail,typeOrder)=>{
    for(const type of rules.filteringDetailCategories[detail]||[])categories.set(type,
      {categoryId:category.id,category:labels[category.id]||category.name,categoryOrder:order,typeOrder});
  }));
  const used=new Set([...slots.filter(Boolean).flatMap(s=>s.slots.concat(s.ex)),...reservedEquipment].filter(id=>id>0));
  const current=slot==='ex'?ship.ex:ship.slots[slot];used.delete(current);
  const owners=new Map();
  for(const [id,s] of Object.entries(store.info.ships))for(const eid of [...(s.api_slot||[]),s.api_slot_ex])if(eid>0)owners.set(eid,Number(id));
  const unavailable=new Set((store.info.fleets||[]).filter(f=>Number(f.api_mission?.[0])!==0).flatMap(f=>f.api_ship||[]).filter(id=>id>0));
  const repairs=new Set((store.info.repairs||[]).map(row=>Number(typeof row==='object'?row.api_ship_id:row)));
  for(const [id,s] of Object.entries(store.info.ships||{}))if(s.api_situation===2||repairs.has(Number(id)))unavailable.add(Number(id));
  const airbase=new Set((store.info.airbase||[]).flatMap(b=>(b.api_plane_info||[]).map(s=>s.api_slotid)));
  for(const row of store.info.airbaseRelocations||[])if(row?.itemId>0)airbase.add(Number(row.itemId));
  const candidates=Object.keys(store.info.equips).map(Number).filter(id=>{
    if(used.has(id)||airbase.has(id)||unavailable.has(owners.get(id))||unverifiedRelocation(store,id,owners.get(id)))return false;
    try{return R.canEquip(store,ship.id,id,slot)&&(!owners.has(id)||owners.get(id)===ship.id||R.acceptsOtherSlot(store,ship.id,id,slot));}catch(_){return false;}
  }).map(id=>{
    const raw=store.info.equips[id],master={...store.const.$equips[raw.api_slotitem_id],api_id:raw.api_slotitem_id};
    const category=categories.get(R.filterType(master,rules))||
      {categoryId:14,category:labels[14],categoryOrder:rules.equipFilterCategories.length,typeOrder:999};
    return {...item(store,id,slot),source:owners.get(id)||null,...category,masterId:raw.api_slotitem_id,
      sortNo:Number(master.api_sortno)||raw.api_slotitem_id,stars:Number(raw.api_level||0),proficiency:Number(raw.api_alv||0)};
  }).filter(e=>e.name);
  const configurationKey=e=>{const raw=store.info.equips[e.id];return [raw.api_slotitem_id,Number(raw.api_level||0),Number(raw.api_alv||0)].join(':');};
  const availableCounts=new Map();
  for(const candidate of candidates){const key=configurationKey(candidate);availableCounts.set(key,(availableCounts.get(key)||0)+1);}
  const matches=candidates.filter(e=>!term||normalizeName(e.tooltip+' '+e.category).toLowerCase().includes(term)||String(e.id).includes(term));
  // Merge only usable instances. Keep the current item where possible, then
  // prefer storage/self-owned copies to borrowing another ship's equipment.
  const priority=e=>e.id===current?0:!e.source?1:e.source===ship.id?2:3;
  const groups=new Map();
  for(const candidate of matches.sort((a,b)=>priority(a)-priority(b)||a.id-b.id)){
    const key=configurationKey(candidate);
    if(!groups.has(key))groups.set(key,{...candidate,count:availableCounts.get(key)});
  }
  return [...groups.values()].map(e=>({...withGunFit(store,ship,e),tooltip:e.tooltip+(e.count>1?` · 可用 ${e.count} 件`: '')}))
    .sort((a,b)=>a.categoryOrder-b.categoryOrder||a.typeOrder-b.typeOrder||a.sortNo-b.sortNo||
      a.masterId-b.masterId||b.stars-a.stars||b.proficiency-a.proficiency||a.id-b.id);
}
module.exports={equipmentOptions};
