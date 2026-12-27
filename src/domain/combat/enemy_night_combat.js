'use strict';
const {standardSurfaceMode}=require('./night_cutin');
const {resolve}=require('./enemy_equipment');
const {cap}=require('./attack_power');

const labels={mainTriple:'夜战主炮 CI',mainDoubleSecondary:'夜战主副 CI',torpedoDouble:'夜战鱼雷 CI',
  mainTorpedo:'夜战主鱼 CI',doubleAttack:'夜战连击'};
const byMaster=new WeakMap();
const equipped=value=>Array.isArray(value)?value.at(-1):value;
const valid=value=>Number.isFinite(value)&&value>=0;

// Wiki 夜戦#dfcb6e1f and 重巡リ級#about. Count equipment categories, including
// guns in zero-capacity slots. Type 22 (midget submarine) is not a torpedo.
function derive(master){
  if(!Array.isArray(master.equipment)||!master.equipment.length||/空母/.test(master.shipType))return null;
  let main=0,secondary=0,torpedo=0,addedFire=0;
  for(const ref of master.equipment){
    if(ref?.notEquippable||ref?.name===null&&ref.slotCapacity===null)continue;
    const item=resolve(ref),type=item?.equipmentTypeId;
    if(!Number.isInteger(type))return null;
    if([1,2,3,38].includes(type))main++;
    if(type===4)secondary++;
    if(type===5||type===32)torpedo++;
    addedFire+=item.stats?.firepower??0;
  }
  const recipe=standardSurfaceMode(main,secondary,torpedo);
  if(!recipe)return null;
  const raw=master.stats?.火力,torpedoStat=equipped(master.stats?.雷装);
  let fire=equipped(raw);
  if(/陸上|沿岸砲台/.test(master.shipType)){
    // The second fire value can be daytime bombing power. E.g. Harbour
    // Princess 1613 has 406 by day but (180+41+13)*1.2 = 280 per night hit.
    const hull=Array.isArray(raw)?raw[0]:raw;
    fire=valid(hull)?hull+addedFire:null;
  }
  const base=valid(fire)&&valid(torpedoStat)?fire+torpedoStat:null;
  return {id:recipe.id,coefficient:recipe.coefficient,mechanism:labels[recipe.id],name:recipe.label,multiplier:recipe.multiplier,hits:recipe.hits,
    base,power:base===null?null:cap(base*recipe.multiplier,360)};
}
function reference(master){
  if(!master)return null;
  if(!byMaster.has(master))byMaster.set(master,derive(master));
  return byMaster.get(master);
}
module.exports={reference,labels};
