'use strict';
// Reference scenarios, not measured damage probabilities:
// https://wikiwiki.jp/kancolle/遠征#monthlyensei
// https://wikiwiki.jp/kancolle/入渠#cost
const requirements=require('../../../data/expedition_requirements.json').missions;
const {bill}=require('../fleet/repair_cost');
const ENGAGEMENT=new Map([[104,1],[113,1],[43,1],[132,1],
  [105,2],[114,2],[115,2],[46,2],[133,2],[141,2],[142,2]]);
const typeOf=missionId=>ENGAGEMENT.get(Number(missionId))||0;
// Do not silently classify an unsupported or not-yet-synchronized mission as non-combat.
const knownTypeOf=missionId=>Number.isSafeInteger(Number(missionId))&&Number(missionId)>0&&Object.hasOwn(requirements,Number(missionId))?typeOf(missionId):null;

// Additional occupancy summed over the same affected ships, not elapsed
// fleet downtime. https://wikiwiki.jp/kancolle/入渠#i43fa2e3
const factors={1:.5,2:1,3:1,4:1,5:1.5,6:1.5,7:1.5,8:1.5,9:2,10:2,11:2,13:.5,14:1,16:1,17:1,18:2,19:2,20:1.5,21:1,22:1};
function dockSeconds(ship,master,lost,full){
  if(!lost)return 0;
  const level=ship.api_lv,stype=Number(master.api_stype);
  if(!Number.isInteger(level)||level<1||!Object.hasOwn(factors,stype))return null;
  const factor=stype===9&&master.api_name==='Гангут'?1.5:factors[stype];
  const rate=level<=11?level*10:level*5+Math.floor(Math.sqrt(level-11))*10+50;
  return lost*rate*factor+(full?30:0);
}
function meetsReportedThreshold(missionId,evaluation){
  const totals=Object.entries(requirements[missionId]?.totals||{});
  return totals.length>0&&totals.every(([key,need])=>{
    const check=evaluation?.checks?.find(c=>c.type==='total'+key[0].toUpperCase()+key.slice(1));
    return check?.right===need&&Number.isFinite(check.left)&&check.left+1e-8>=2.2*need;
  });
}
function repairReference(store,slots,missionId,evaluation){
  const type=typeOf(missionId);if(!type)return null;
  const source='https://wikiwiki.jp/kancolle/遠征#monthlyensei';
  const ships=slots.filter(Boolean).map(entry=>{
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    const hp=ship?.api_maxhp??master?.api_taik?.[1],current=ship?.api_nowhp,fuel=master?.api_fuel_max;
    if(!Number.isInteger(hp)||hp<1||!Number.isInteger(current)||current<1||current>hp||!Number.isFinite(fuel)||fuel<0)return null;
    const lost=Math.max(0,current-(type===1?Math.max(1,Math.floor(hp/2)):1));
    return {...bill(fuel,lost),seconds:dockSeconds(ship,master,lost,current===hp)};
  });
  if(!ships.length||ships.some(ship=>!ship))return {type,status:'unknown',source,time:{status:'unknown'},reason:'舰娘耐久或燃料资料不完整，修理消耗待确认'};
  // These are stress scenarios. There is no calibrated distribution for
  // damage severity or for which positions are hit.
  const affected=type===1?ships.sort((a,b)=>b.fuel+b.steel-a.fuel-a.steel||(b.seconds??0)-(a.seconds??0)).slice(0,3):ships;
  const sum=key=>affected.reduce((n,s)=>n+s[key],0);
  const time=affected.some(s=>s.seconds==null)?{status:'unknown'}:
    {status:'reference',totalSeconds:sum('seconds'),scope:'additionalDockOccupancy'};
  return {type,status:'reference',source,fuel:sum('fuel'),steel:sum('steel'),time,protectedLine:false,
    reportedThreshold:type===2&&meetsReportedThreshold(missionId,evaluation),
    note:type===1?'交战Ⅰ型按最多三艘降至中破估算，取维修资源最高的组合。可能无伤。':'交战Ⅱ型按各舰剩余 1 点耐久估算维修上限。可能无伤。'};
}
function repairTimeReference(store,slots,missionId){
  return repairReference(store,slots,missionId)?.time??null;
}
module.exports={typeOf,knownTypeOf,repairReference,repairTimeReference};
