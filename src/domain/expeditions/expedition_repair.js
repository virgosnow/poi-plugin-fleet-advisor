'use strict';
// Reference scenarios, not measured damage probabilities:
// https://wikiwiki.jp/kancolle/遠征#monthlyensei
// https://wikiwiki.jp/kancolle/入渠#cost
const requirements=require('../../../data/expedition_requirements.json').missions;
const ENGAGEMENT=new Map([[104,1],[113,1],[43,1],[132,1],
  [105,2],[114,2],[115,2],[46,2],[133,2],[141,2],[142,2]]);
const typeOf=missionId=>ENGAGEMENT.get(Number(missionId))||0;
// Do not silently classify an unsupported or not-yet-synchronized mission as non-combat.
const knownTypeOf=missionId=>Number.isSafeInteger(Number(missionId))&&Number(missionId)>0&&Object.hasOwn(requirements,Number(missionId))?typeOf(missionId):null;

// Additional dock occupancy in the same reference scenario, summed over
// ships. This is not elapsed fleet downtime: several docks can work at once.
// https://wikiwiki.jp/kancolle/入渠#i43fa2e3
function repairTimeReference(store,slots,missionId){
  const type=typeOf(missionId);if(!type)return null;
  const factors={1:.5,2:1,3:1,4:1,5:1.5,6:1.5,7:1.5,8:1.5,9:2,10:2,11:2,13:.5,14:1,16:1,17:1,18:2,19:2,20:1.5,21:1,22:1};
  let totalSeconds=0;const entries=slots.filter(Boolean);
  if(!entries.length)return {status:'unknown'};
  for(const entry of entries){
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    const hp=ship?.api_maxhp??master?.api_taik?.[1],current=ship?.api_nowhp,level=ship?.api_lv,stype=Number(master?.api_stype);
    if(!Number.isInteger(hp)||hp<1||!Number.isInteger(current)||current<1||current>hp||!Number.isInteger(level)||level<1||!Object.hasOwn(factors,stype))return {status:'unknown'};
    const factor=stype===9&&master.api_name==='Гангут'?1.5:factors[stype];
    const lost=Math.min(Math.floor(hp*(type===1?.1:.75)),current-1);
    const rate=level<=11?level*10:level*5+Math.floor(Math.sqrt(level-11))*10+50;
    if(lost)totalSeconds+=lost*rate*factor+(current===hp?30:0);
  }
  return {status:'reference',totalSeconds,scope:'additionalDockOccupancy'};
}

function repairReference(store,slots,missionId){
  const type=typeOf(missionId);if(!type)return null;
  const entries=slots.filter(Boolean),ships=entries.map(entry=>{
    const ship=store.info.ships[entry.id],master=store.const.$ships[ship?.api_ship_id];
    const hp=Number(ship?.api_maxhp??master?.api_taik?.[1]),fuel=Number(master?.api_fuel_max);
    if(!Number.isFinite(hp)||hp<=0||!Number.isFinite(fuel)||fuel<0)return null;
    const current=Number(ship?.api_nowhp),damage=Math.min(Math.floor(hp*(type===1?.1:.75)),Number.isFinite(current)?Math.max(0,current-1):hp);
    return {fuel:Math.floor(damage*fuel*.032+1e-9),steel:Math.floor(damage*fuel*.06+1e-9)};
  });
  const source='https://wikiwiki.jp/kancolle/遠征#monthlyensei';
  if(!ships.length||ships.some(ship=>!ship))return {type,status:'unknown',source,reason:'舰娘耐久或燃料资料不完整，修理消耗待确认'};
  const costs={fuel:ships.reduce((n,s)=>n+s.fuel,0),
    steel:ships.reduce((n,s)=>n+s.steel,0)};
  return {type,status:'reference',source,...costs,time:repairTimeReference(store,slots,missionId),protectedLine:false,
    note:type===1?'参考情景：全队各损失最大耐久的 10%；非实际损伤概率或平均值':
        '参考情景：全队各损失最大耐久的 75%；非实际损伤概率或平均值'};
}
module.exports={typeOf,knownTypeOf,repairReference,repairTimeReference};
