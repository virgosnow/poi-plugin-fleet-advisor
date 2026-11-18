'use strict';

function idleExpeditionFleets(fleets){
  return (fleets||[]).flatMap((fleet,index)=>index>0&&index<4&&Array.isArray(fleet?.api_mission)&&Number(fleet.api_mission[0])===0?[index+1]:[]);
}
function initialExpeditionFleet(fleets,previous=2){
  const idle=idleExpeditionFleets(fleets);
  return idle.includes(previous)?previous:idle[0]??previous;
}
function afterExpeditionDeparture(before,after,selected){
  const prior=before?.[selected-1],current=after?.[selected-1];
  if(!Array.isArray(prior?.api_mission)||!Array.isArray(current?.api_mission)||
    Number(prior.api_mission[0])!==0||!(Number(current.api_mission[0])>0))return selected;
  return idleExpeditionFleets(after)[0]??selected;
}
module.exports={idleExpeditionFleets,initialExpeditionFleet,afterExpeditionDeparture};
