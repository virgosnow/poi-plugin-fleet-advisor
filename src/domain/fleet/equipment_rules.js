'use strict';
const fallback=require('../../../data/equipment_rules.json');
const {calculationTable,calculationContext}=require('../../shared/calculation_cache');
const tables=state=>state.selectorTables||fallback;
const specialType=(master,rules)=>rules.equipTypeSpOverrides[master.api_id]??Number(master.api_type[2]);
const pickerType=(master,rules)=>rules.pickerTypeOverrides[master.api_id]??specialType(master,rules);
function filterType(master,rules) {
  const [type,icon]=master.api_type.slice(2,4);
  return rules.filterTypeSplits.find(s=>s.types.includes(type)&&s.icon===icon)?.result??specialType(master,rules);
}
function categoryTypes(category,rules) {
  const def=rules.equipFilterCategories.find(c=>c.id===category);
  if(!def)throw new Error('Unknown equipment category: '+category);
  return def.details.flatMap(d=>rules.filteringDetailCategories[d]||[]);
}
function acceptsCategory(master,category,rules) {return category===0||categoryTypes(category,rules).includes(filterType(master,rules));}
// The host selector may predate a remodel. Keep its extra restrictions, but
// never let a missing entry erase a known slot rule. Slots are zero-based.
const bundledSlots=new Map();
for(const rule of fallback.slotExclusions)for(const id of rule.shipMstIds){
  if(!bundledSlots.has(id))bundledSlots.set(id,[]);
  bundledSlots.get(id).push(rule);
}
function excludes(rule,slot,type){
  return (rule.fromSlot?slot>=rule.slot:slot===rule.slot)&&
    (rule.allowOnly?!rule.allowOnly.includes(type):rule.exclude.includes(type));
}
function acceptsNormalSlot(rules,shipId,slot,type){
  const local=bundledSlots.get(shipId);
  if(local?.some(rule=>excludes(rule,slot,type)))return false;
  return rules.slotExclusions===fallback.slotExclusions||
    !rules.slotExclusions?.some(rule=>rule.shipMstIds.includes(shipId)&&excludes(rule,slot,type));
}
function eligibilityScope(state){
  return calculationContext('equipmentEligibility',state,()=>({
    table:calculationTable('equipmentEligibility',[state.const,tables(state)],65536),ships:new Map(),items:new Map(),instances:new Map()}));
}
// Let the coordinator publish the read-only eligibility table before the
// first parallel fit. No equipment is selected or reserved here.
function prepareEligibility(state){eligibilityScope(state);}
// Check only gear already worn by this hull. Never enumerate the warehouse
// or evict entries learned from foreground searches to make room for guesses.
function warmWornEligibility(state){
  const table=eligibilityScope(state)?.table;
  if(!table)return;
  for(const [key,ship] of Object.entries(state.info.ships)){
    const sm=state.const.$ships[ship.api_ship_id];
    if(!sm||!(state.const.$equipShip?.[ship.api_ship_id]||state.const.$shipTypes?.[sm.api_stype])?.api_equip_type)continue;
    const worn=(ship.api_slot||[]).slice(0,sm.api_slot_num??ship.api_slotnum??ship.api_slot?.length);
    const slots=worn.map((_,i)=>i);
    if(ship.api_slot_ex!==0&&ship.api_slot_ex!=null){slots.push('ex');worn.push(ship.api_slot_ex);}
    for(const id of new Set(worn)){
      if(!(id>0)||!Array.isArray(state.const.$equips[state.info.equips[id]?.api_slotitem_id]?.api_type))continue;
      for(const slot of slots){
        if(table.entries.size>=table.maxEntries)return;
        canEquip(state,Number(key),id,slot);
      }
    }
  }
}
function canEquip(state,sid,iid,slot) {
  const scope=eligibilityScope(state);
  const ship=state.info.ships[sid],item=state.info.equips[iid];
  if(!scope||!ship||!item)return canEquipUncached(state,sid,iid,slot);
  let slots=scope.instances.get(sid);if(!slots){slots=new Map();scope.instances.set(sid,slots);}
  let items=slots.get(slot);if(!items){items=new Map();slots.set(slot,items);}
  if(items.has(iid))return items.get(iid);
  // Eligibility depends on masters, improvement, slot position and whether
  // expansion is open, not instance IDs, ownership, map, fatigue or repairs.
  if(!scope.ships.has(sid))scope.ships.set(sid,JSON.stringify([ship.api_ship_id,ship.api_slot_ex===0]));
  if(!scope.items.has(iid))scope.items.set(iid,JSON.stringify([item.api_slotitem_id,item.api_level||0]));
  const key=scope.ships.get(sid)+':'+scope.items.get(iid)+':'+typeof slot+':'+slot;
  const result=scope.table.memo(key,()=>canEquipUncached(state,sid,iid,slot));
  items.set(iid,result);return result;
}
function canEquipUncached(state,sid,iid,slot) {
  const ship=state.info.ships[sid],sm=ship&&state.const.$ships[ship.api_ship_id],item=state.info.equips[iid];
  const raw=item&&state.const.$equips[item.api_slotitem_id];
  if(!sm||!raw||!Array.isArray(raw.api_type))throw new Error('Equipment eligibility data missing');
  const master={...raw,api_id:item.api_slotitem_id},rules=tables(state),type=pickerType(master,rules);
  const override=state.const.$equipShip?.[ship.api_ship_id];
  const permissions=override?override.api_equip_type:state.const.$shipTypes?.[sm.api_stype]?.api_equip_type;
  if(!permissions||typeof permissions!=='object')throw new Error('Ship equipment permissions missing');
  const permitted=Object.hasOwn(permissions,type)&&(override?permissions[type]===null||Array.isArray(permissions[type]):Number(permissions[type])===1);
  if(!permitted)return false;
  if(slot==='ex') {
    if(ship.api_slot_ex===0)return false;
    if(!Array.isArray(state.const.$exslotEquips)||!state.const.$exslotEquipShips||!state.const.$exslotEquipLimits)
      throw new Error('Expansion slot eligibility data missing');
    const limits=state.const.$exslotEquipLimits[ship.api_ship_id]||[];
    if(state.const.$exslotEquips.includes(type)&&!limits.includes(type))return true;
    const rule=state.const.$exslotEquipShips[item.api_slotitem_id];
    if(!rule||Number(item.api_level||0)<Number(rule.api_req_level||0))return false;
    const listed=(map,key)=>map!=null&&Object.hasOwn(map,key);
    return listed(rule.api_ship_ids,ship.api_ship_id)||listed(rule.api_ctypes,sm.api_ctype)||listed(rule.api_stypes,sm.api_stype)||listed(rule.api_stypes,99);
  }
  if(override&&Array.isArray(permissions[type])&&!permissions[type].includes(item.api_slotitem_id))return false;
  return acceptsNormalSlot(rules,ship.api_ship_id,slot,type);
}
// The other-ship list additionally applies exclusions to raw api_type[2].
function acceptsOtherSlot(state,sid,iid,slot) {
  if(slot==='ex')return true;
  const ship=state.info.ships[sid],item=state.info.equips[iid],type=Number(state.const.$equips[item.api_slotitem_id].api_type[2]);
  return acceptsNormalSlot(tables(state),ship.api_ship_id,slot,type);
}
// Assign an already chosen set of instances to normal slots. Keep manual
// locks (including empty slots) and the expansion fixed. Prefer fewest moves.
function assignNormalSlots(state,entry,desired,{keep={},movable=()=>true}={}){
  const {id,slots,ex}=entry;
  const ship=state.info.ships[id],capacity=state.const.$ships[ship?.api_ship_id]?.api_slot_num;
  if(!ship||desired.length!==slots.length||desired.length>5||desired.length>capacity)return null;
  const ids=desired.concat(ex??ship.api_slot_ex).filter(i=>i>0);
  if(new Set(ids).size!==ids.length)return null;
  const choices=[];
  for(const [from,item] of desired.entries()){
    if(keep[from]&&item!==slots[from])return null;
    const fixed=keep[from]||!movable(item,from);
    const allowed=[];
    for(let to=0;to<slots.length;to++){
      if(to!==from&&(fixed||keep[to]))continue;
      if(item>0){
        try{if(!canEquip(state,id,item,to)||!acceptsOtherSlot(state,id,item,to))continue;}
        catch(_){continue;}
      }
      if(to===from)allowed.unshift(to);else allowed.push(to);
    }
    if(!allowed.length)return null;
    choices.push({from,item,allowed});
  }
  choices.sort((a,b)=>a.allowed.length-b.allowed.length);
  let best=null,limit=Infinity;
  const result=slots.slice();
  function visit(index,used,moves){
    if(moves>=limit)return;
    if(index===choices.length){best=result.slice();limit=moves;return;}
    const {from,item,allowed}=choices[index];
    for(const to of allowed)if(!(used&(1<<to))){
      result[to]=item;
      visit(index+1,used|(1<<to),moves+Number(from!==to));
    }
  }
  visit(0,0,0);
  return best;
}
module.exports={tables,specialType,pickerType,filterType,categoryTypes,acceptsCategory,canEquip,acceptsOtherSlot,assignNormalSlots,warmWornEligibility,prepareEligibility};
