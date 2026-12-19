'use strict';
const {canEquip,acceptsOtherSlot}=require('../../domain/fleet/equipment_rules');
const {equipmentForFleet,assertFleetEquipment}=require('./equipment_borrowing');
const {availableEquipment}=require('./loadout_policy');
const {createFleetPlanner}=require('../../domain/fleet/fleet_plan');
const {projectedHull}=require('../../domain/combat/combat_projection');
const filters=require('../../config/recommendation_filters');

// On a cruiser, one main and multiple secondary guns can retain a night
// double attack while adding day damage. Leave specialist slots untouched.
function flagshipGuns(store,result,args){
  const {scheme}=result,flag=scheme.ships[0];
  const master=store.const.$ships[store.info.ships[flag.id].api_ship_id];
  if(![3,4,5,6,21].includes(Number(master.api_stype)))return null;
  const keep=args.slots?.find(s=>s?.id===flag.id)?.keep||{};
  const type=id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]);
  const slots=flag.slots.slice(),free=[];
  const used=new Set(scheme.ships.slice(1).flatMap(s=>s.slots.concat(s.ex)));
  used.add(flag.ex);
  for(const [k,id] of slots.entries()){
    if(!keep[k]&&(id<=0||[1,2,4,12,13,39].includes(type(id))))free.push(k);
    else if([1,2,3,4,5,32].includes(type(id)))return null;
    else used.add(id);
  }
  if(free.length<2)return null;
  const settings=filters.normalizeGroup('practice',args.settings),planning=filters.planningStore(store,settings);
  const inventory=equipmentForFleet(availableEquipment(planning),scheme.ships,settings);
  const guns=inventory.filter(i=>[1,2,4].includes(type(i.id))&&!used.has(i.id));
  const power=i=>Number(i.master.api_houg||0)+Math.sqrt(store.info.equips[i.id].api_level||0);
  guns.sort((a,b)=>Number(b.master.api_leng||0)-Number(a.master.api_leng||0)||power(b)-power(a)||a.id-b.id);
  for(const [i,k] of free.entries()){
    const item=guns.find(g=>!used.has(g.id)&&(type(g.id)===4)===(i>0)&&canEquip(planning,flag.id,g.id,k)&&
      (!g.sourceShipId||g.sourceShipId===flag.id||acceptsOtherSlot(planning,flag.id,g.id,k)));
    if(!item)return null;
    slots[k]=item.id;used.add(item.id);
  }
  const next={...flag,slots},before=projectedHull(planning,flag),after=projectedHull(planning,next);
  if(after.status!=='known'||before.status!=='known'||after.fire<before.fire||
    !(after.fire>before.fire||after.range>before.range))return null;
  const trial={...scheme,ships:[next,...scheme.ships.slice(1)]};
  assertFleetEquipment(trial,inventory);
  createFleetPlanner(()=>planning).preview('fleet',trial);
  if(!result.planningOnly&&planning!==store)createFleetPlanner(()=>store).preview('fleet',trial);
  return {...result,scheme:trial};
}
module.exports={flagshipGuns};
