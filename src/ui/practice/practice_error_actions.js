'use strict';
const {entry}=require('../../application/draft_fleet');
const {shipFamilyKey}=require('../../recommendation/context');

// Add exactly the diagnosed instance to the draft, preserving all existing
// ship positions and equipment. Never substitute another copy or game state.
function pinShip(store,slots,ship,trainingShipIds=[]){
  const id=ship?.id,owned=store.info?.ships?.[id],master=store.const?.$ships?.[owned?.api_ship_id];
  if(!Number.isSafeInteger(id)||id<=0||!owned||!master||Number(owned.api_ship_id)!==ship.masterId)return {status:'stale'};
  if((store.info.fleets||[]).some(f=>Number(f.api_mission?.[0])!==0&&(f.api_ship||[]).includes(id)))return {status:'expedition'};
  if(owned.api_situation===2||(store.info.repairs||[]).some(row=>Number(typeof row==='object'?row.api_ship_id:row)===id))return {status:'repairing'};
  if(trainingShipIds.length>6&&!trainingShipIds.includes(id))return {status:'pool'};
  const existing=slots.findIndex(slot=>slot?.id===id),family=shipFamilyKey({ship:owned,master});
  if(existing<0&&slots.some(slot=>{
    const other=store.info?.ships?.[slot?.id],otherMaster=store.const?.$ships?.[other?.api_ship_id];
    return other&&otherMaster&&shipFamilyKey({ship:other,master:otherMaster})===family;
  }))return {status:'family'};
  const allowed=Array.isArray(ship.positions)&&ship.positions.length?ship.positions.map(n=>Number(n)-1).filter(n=>n>=0&&n<slots.length):slots.map((_,index)=>index);
  if(existing>=0&&(!ship.positions||allowed.includes(existing))){
    const next=slots.slice();next[existing]={...next[existing],pin:true};return {status:'ok',slots:next};
  }
  if(existing>=0)return {status:'position'};
  const index=allowed.find(n=>!slots[n]);
  if(index===undefined)return {status:ship.positions?'position':'full'};
  const next=slots.slice();next[index]={...entry(store,id),pin:true};return {status:'ok',slots:next};
}
module.exports={pinShip};
