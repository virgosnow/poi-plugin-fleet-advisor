'use strict';
// Read-only draft construction and fleet projection, shared by UI and application queries.
function entry(store,id){
  const ship=store.info?.ships?.[id],master=store.const?.$ships?.[ship?.api_ship_id];
  if(!ship||!master)throw Error('舰娘资料已变化，请重新选择');
  return {id:Number(id),slots:(ship.api_slot||[]).slice(0,master.api_slot_num),ex:ship.api_slot_ex>0?ship.api_slot_ex:-1,pin:false,keep:{}};
}
// Read a complete game fleet without modifying it or changing the apply target.
function importFleet(store,number){
  const fleet=store.info?.fleets?.[Number(number)-1];
  if(!fleet||!Array.isArray(fleet.api_ship))return {status:'unsynced'};
  const ids=fleet.api_ship.map(Number).filter(id=>id>0);
  if(!ids.length)return {status:'empty'};
  if(ids.length>6)return {status:'unsupported'};
  if(ids.some(id=>{const ship=store.info?.ships?.[id],master=store.const?.$ships?.[ship?.api_ship_id];
    if(!ship||!master||!Array.isArray(ship.api_slot)||!Number.isInteger(Number(master.api_slot_num))||ship.api_slot.length<Number(master.api_slot_num))return true;
    return [...ship.api_slot.slice(0,Number(master.api_slot_num)),ship.api_slot_ex].some(item=>Number(item)>0&&!store.info?.equips?.[item]);
  }))return {status:'unsynced'};
  return {status:'ready',slots:ids.map(id=>({...entry(store,id),pin:true,imported:true})).concat(Array(6-ids.length).fill(null))};
}
function scheme(slots,fleet){return {fleet,ships:slots.filter(Boolean).map(({id,slots,ex})=>({id,slots:[...slots],ex}))};}
function resolved(store,plan){
  const expected=new Map((plan.equipment.expected||[]).map(x=>[x.shipId,x.state]));
  return plan.organization.targets.map(id=>{const row={...entry(store,id),...(expected.get(id)||{})};
    row.slots=row.slots.slice(0,store.const.$ships[store.info.ships[id].api_ship_id].api_slot_num);
    row.ex=row.ex>0?row.ex:-1;return row;});
}
function projected(store,slots,fleet){
  const ships={...store.info.ships};slots.filter(Boolean).forEach(s=>ships[s.id]={...ships[s.id],api_slot:s.slots,api_slot_ex:s.ex});
  return {...store,info:{...store.info,ships,fleets:store.info.fleets.map((f,i)=>i===fleet-1?{...f,api_ship:slots.filter(Boolean).map(s=>s.id)}:f)}};
}
module.exports={entry,importFleet,scheme,resolved,projected};
