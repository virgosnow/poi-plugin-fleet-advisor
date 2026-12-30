'use strict';
// Ordinary six-ship sorties stop at severe damage before unloading.
// S cargo is summed across the fleet before the A-rank truncation.
const hullTP={2:5,3:2,6:4,10:7,14:1,16:9,17:12,20:7,21:6,22:15};
function equipmentTP(master){
  switch(master?.api_type?.[2]){
    case 24:return 8;
    case 30:return 5;
    case 46:return 2;
    case 43:return 1;
    default:return 0;
  }
}
function capacity(store,scheme){
  if(!store?.const?.$ships||!store.info?.ships||!scheme?.ships)return null;
  let total=0;
  for(const ship of scheme.ships){
    const hull=store.const.$ships[store.info.ships[ship.id]?.api_ship_id];
    if(!hull?.api_stype)return null;
    total+=hullTP[hull.api_stype]||0;
    for(const id of (ship.slots||[]).concat(ship.ex))if(id>0){
      const gear=store.const.$equips[store.info.equips[id]?.api_slotitem_id];
      if(!gear)return null;
      total+=equipmentTP(gear);
    }
  }
  return total;
}
const conditional=(n,d)=>d>0?n/d:0;
function expectedTP(tp,s,a,arrival,remaining=null){
  if(!Number.isInteger(tp)||tp<0||!Number.isFinite(a)||!Number.isFinite(s)||!Number.isFinite(arrival)||
    s<0||s>a+1e-8||a>arrival+1e-8||arrival>1+1e-8||arrival<0)return null;
  const cap=remaining??Infinity;
  const pureA=conditional(Math.max(0,a-s),arrival),pureS=conditional(s,arrival);
  return pureA*Math.min(cap,Math.floor(tp*7/10))+pureS*Math.min(cap,tp);
}
module.exports={capacity,equipmentTP,expectedTP};
