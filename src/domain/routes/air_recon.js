'use strict';
const {ownedShipMaster}=require('../fleet/owned_ship_master');
// 6-3 aerial reconnaissance, per the G/H threshold table at
// https://wikiwiki.jp/kancolle/中部海域/6-3 . Rewards use aircraft remaining
// at the node. The draft can only supply a pre-sortie estimate.
const thresholds={G:[12,19.2,26.4],H:[16,25.6,35.2]};
const outcomes=['failure','success','mixed','great'];

function aircraftReading(store,scheme){
  let score=0,hasPlanes=false,known=true;
  for(const entry of scheme.ships){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    for(const [slot,id] of entry.slots.entries()){
      if(!(id>0))continue;
      const item=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      if(!item){known=false;continue;}
      const kind=Number(item.api_type?.[2]);
      if(![10,11,41].includes(kind))continue;
      const equipped=ship?.api_slot?.[slot]===id;
      const capacity=master?.api_maxeq?.[slot];
      const count=equipped?ship.api_onslot?.[slot]:capacity;
      if(count==null||!Number.isFinite(Number(count))||count<0)known=false;
      const planes=Number(count??capacity??0);
      if(planes>0){
        hasPlanes=true;
        score+=Number(item.api_saku||0)*(kind===41?Math.sqrt(planes):Math.pow(planes,.25));
      }
    }
  }
  return {score,hasPlanes,known};
}
const reconnaissanceScore=(store,scheme)=>aircraftReading(store,scheme).score;

function routeReading(area,paths,store,scheme){
  if(area!=='6-3')return null;
  const visited=Object.keys(thresholds).filter(node=>paths.some(path=>path.includes(node)));
  if(!visited.length)return null;
  const reading=scheme?.ships?.length?aircraftReading(store,scheme):null;
  const score=reading?.known?reading.score:null;
  return {score,nodes:visited.map(node=>{
    const limits=thresholds[node];
    const result=score===null?'unknown':!reading.hasPlanes?'noPlanes':outcomes[limits.filter(min=>score>=min).length];
    return {node,optional:paths.some(path=>!path.includes(node)),limits,result};
  })};
}
module.exports={reconnaissanceScore,routeReading,outcomes};
