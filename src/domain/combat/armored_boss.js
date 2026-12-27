'use strict';
const {routeEncounters}=require('./combat_encounters');

// A search threshold only. Use the active formation pool's flagship, not a
// durable escort. Avoid spending an entire extra search on soft targets.
function armoredFlagship(node){
  if(node?.kind!=='battle'||!node.target)return 0;
  let armor=0;
  for(const formation of node.formations||[]){
    const flagship=formation.ships?.[0];
    if(flagship?.kind==='surface'&&flagship.armor?.max>=150)
      armor=Math.max(armor,flagship.armor.max);
  }
  return armor;
}

function bossArmor(profile,destination){
  if(!destination||!profile?.targetNodes?.includes(destination)||
    !profile.mapPreview?.nodes?.some(n=>n.id===destination&&n.boss))return 0;
  const data=routeEncounters({...profile,routePaths:[{nodes:[destination]}],incomplete:false,truncated:false});
  return data.status==='known'?armoredFlagship(data.nodes[0]):0;
}
module.exports={armoredFlagship,bossArmor};
