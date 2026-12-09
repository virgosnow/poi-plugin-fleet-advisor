'use strict';
const {enterScreen}=require('./navigation');

// Match the game's all-fleet button, including aircraft-only shortages.
function fleetSupplyTargets(store,fleet,ships){
  const f=store?.info?.fleets?.[fleet-1];
  if(!f||!Array.isArray(f.api_ship)||!Array.isArray(ships)||!ships.length||
    JSON.stringify(f.api_ship.filter(id=>id>0))!==JSON.stringify(ships)||f.api_mission?.[0])throw Error('目标舰队状态已变化');
  const rows=ships.map(id=>{
    const ship=store.info.ships?.[id],master=store.const?.$ships?.[ship?.api_ship_id];
    if(!ship||!master||![ship.api_fuel,ship.api_bull,master.api_fuel_max,master.api_bull_max].every(Number.isSafeInteger))
      throw Error('舰娘补给资料不完整');
    const count=master.api_slot_num;
    if(!Number.isSafeInteger(count)||count<0||!Array.isArray(master.api_maxeq)||!Array.isArray(ship.api_onslot)||!Array.isArray(ship.api_slot))
      throw Error('舰载机补给资料不完整');
    let aircraft=false;
    for(let i=0;i<count;i++){
      const capacity=master.api_maxeq[i],current=ship.api_onslot[i],instance=ship.api_slot[i];
      if(!Number.isSafeInteger(capacity)||!Number.isSafeInteger(current)||!Number.isSafeInteger(instance))throw Error('舰载机补给资料不完整');
      let max=capacity>0&&Array.isArray(ship.api_onslot_max)&&Number.isSafeInteger(ship.api_onslot_max[i])?ship.api_onslot_max[i]:capacity;
      if(instance>0){const equip=store.info.equips?.[instance],type=store.const?.$equips?.[equip?.api_slotitem_id]?.api_type;
        if(!equip||!Array.isArray(type))throw Error('舰载装备资料不完整');if(type[2]===41)max=1;}
      if(current<max)aircraft=true;
    }
    return {id,fuel:ship.api_fuel,ammo:ship.api_bull,fuelMax:master.api_fuel_max,ammoMax:master.api_bull_max,aircraft};
  });
  return rows.filter(p=>p.fuel<p.fuelMax||p.ammo<p.ammoMax||p.aircraft).map(p=>p.id);
}

async function supplyFleet(session,{fleet,ships}={}){
  if(!session.controlMode)throw Error('自动补给需要控件识别');
  let targets=fleetSupplyTargets(session.host.getStore(),fleet,ships);
  if(!targets.length)return {changed:0};
  await enterScreen(session,'supply');
  let view=await session.until('supply-screen',{fleet,ships},r=>r.valid,6000);
  if(view.fleet!==fleet){
    const tab=await session.until('supply-tab',{fleet,ships},r=>r.valid,6000);
    await session.input(tab.point.x,tab.point.y,undefined,'click',{settleMs:0,controlId:'supply.tab.'+fleet});
    view=await session.until('supply-screen',{fleet,ships},r=>r.valid&&r.fleet===fleet,6000);
  }
  targets=fleetSupplyTargets(session.host.getStore(),fleet,ships);
  if(!targets.length)return {changed:0};
  const context={fleet,ships,targets};
  const button=await session.until('supply-all',context,r=>r.valid,6000);
  await session.input(button.point.x,button.point.y,{path:'api_req_hokyu/charge',kind:3,ships:targets},'click',
    {settleMs:0,controlId:'supply.all'});
  await session.until('supply-done',context,r=>r.valid,15000);
  session.confirmMutation();
  return {changed:1};
}
module.exports={fleetSupplyTargets,supplyFleet};
