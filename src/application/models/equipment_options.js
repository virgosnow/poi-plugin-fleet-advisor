'use strict';
const R=require('../../domain/fleet/equipment_rules');
const {unverifiedRelocation}=require('../../domain/fleet/airbase_relocation');
const {normalizeName}=require('../../shared/name_matching');
const {pickerQuery}=require('../../shared/picker_search');
const {equipmentItem,withGunFit}=require('./equipment_detail');

// Check each instance before merging copies: ownership, slot restrictions and
// reservations can differ even when all display attributes are identical.
function prepareEquipmentOptions(store,slots,index,slot,reservedEquipment=[]){
  const ship=slots[index];
  if(!ship||!store.info.ships?.[ship.id])return {groups:[],currentCategory:null};
  const rules=R.tables(store),categories=new Map();
  const labels={1:'舰上战斗机',2:'舰爆／舰攻',3:'侦察机／水上机',4:'主炮',5:'特殊炮弹／强化装备',
    6:'副炮／对空',7:'鱼雷／潜航艇',8:'对潜装备',9:'电探',10:'登陆／运输',11:'人员／物资',
    12:'陆上机',13:'装甲／机关',14:'其他装备'};
  rules.equipFilterCategories.filter(c=>c.id!==0).forEach((category,order)=>category.details.forEach((detail,typeOrder)=>{
    for(const type of rules.filteringDetailCategories[detail]||[])categories.set(type,
      {categoryId:category.id,category:labels[category.id]||category.name,categoryOrder:order,typeOrder});
  }));
  const current=slot==='ex'?ship.ex:ship.slots[slot];
  const used=new Set([...slots.filter(Boolean).flatMap(s=>s.slots.concat(s.ex)),...reservedEquipment].filter(id=>id>0));
  used.delete(current);
  const owners=new Map();
  for(const [id,s] of Object.entries(store.info.ships))for(const eid of [...(s.api_slot||[]),s.api_slot_ex])if(eid>0)owners.set(eid,Number(id));
  const unavailable=new Set((store.info.fleets||[]).filter(f=>Number(f.api_mission?.[0])!==0).flatMap(f=>f.api_ship||[]).filter(id=>id>0));
  const repairs=new Set((store.info.repairs||[]).map(row=>Number(typeof row==='object'?row.api_ship_id:row)));
  for(const [id,s] of Object.entries(store.info.ships||{}))if(s.api_situation===2||repairs.has(Number(id)))unavailable.add(Number(id));
  const airbase=new Set((store.info.airbase||[]).flatMap(b=>(b.api_plane_info||[]).map(s=>s.api_slotid)));
  for(const row of store.info.airbaseRelocations||[])if(row?.itemId>0)airbase.add(Number(row.itemId));
  const configurations=new Map();
  for(const id of Object.keys(store.info.equips).map(Number)){
    const source=owners.get(id)||null;
    if(used.has(id)||airbase.has(id)||unavailable.has(source)||unverifiedRelocation(store,id,source))continue;
    try{
      if(!R.canEquip(store,ship.id,id,slot)||source&&source!==ship.id&&!R.acceptsOtherSlot(store,ship.id,id,slot))continue;
    }catch(_){continue;}
    const raw=store.info.equips[id],key=[raw.api_slotitem_id,Number(raw.api_level||0),Number(raw.api_alv||0)].join(':');
    if(!configurations.has(key))configurations.set(key,[]);
    configurations.get(key).push({id,source});
  }
  // Fit, category and display fields are common to equivalent instances. Keep
  // every legal id/source so a search can select a non-representative copy.
  const priority=e=>e.id===current?0:!e.source?1:e.source===ship.id?2:3;
  const groups=[];let currentCategory=null;
  for(const copies of configurations.values()){
    copies.sort((a,b)=>priority(a)-priority(b)||a.id-b.id);
    const {id,source}=copies[0],raw=store.info.equips[id],master={...store.const.$equips[raw.api_slotitem_id],api_id:raw.api_slotitem_id};
    const category=categories.get(R.filterType(master,rules))||
      {categoryId:14,category:labels[14],categoryOrder:rules.equipFilterCategories.length,typeOrder:999};
    const item=equipmentItem(store,id,slot),count=copies.length;
    const row={...withGunFit(store,ship,item),source,...category,masterId:raw.api_slotitem_id,
      sortNo:Number(master.api_sortno)||raw.api_slotitem_id,stars:Number(raw.api_level||0),proficiency:Number(raw.api_alv||0),
      count,tooltip:item.tooltip+(count>1?` · 可用 ${count} 件`:'')};
    if(id===current)currentCategory=row.categoryId;
    groups.push({row,copies,searchText:item.tooltip+' '+category.category});
  }
  groups.sort(({row:a},{row:b})=>a.categoryOrder-b.categoryOrder||a.typeOrder-b.typeOrder||a.sortNo-b.sortNo||
    a.masterId-b.masterId||b.stars-a.stars||b.proficiency-a.proficiency||a.id-b.id);
  return {groups,currentCategory};
}
function searchEquipmentOptions(prepared,search=''){
  const query=pickerQuery(search),{term}=query;
  if(!term)return prepared.groups.map(group=>group.row);
  // Most pickers open without a query. Build the normalized text index only
  // on the first search, and never for each new character or sort column.
  const numeric=/^\d+$/.test(term),rows=[];
  for(const group of prepared.groups){
    const {row,copies}=group;
    const exact=numeric&&copies.find(copy=>String(copy.id)===term);
    if(!exact&&query.matches(group.normalized??=normalizeName(group.searchText).toLowerCase(),row.name,row.category,row.equipmentTypeName)){rows.push(row);continue;}
    const match=exact||numeric&&copies.find(copy=>String(copy.id).includes(term));
    if(match)rows.push(match.id===row.id?row:{...row,...match});
  }
  return rows;
}
function equipmentOptions(store,slots,index,slot,search='',reservedEquipment=[]){
  return searchEquipmentOptions(prepareEquipmentOptions(store,slots,index,slot,reservedEquipment),search);
}
module.exports={equipmentOptions,prepareEquipmentOptions,searchEquipmentOptions};
