'use strict';
// Pre-reviewed equipment capabilities, not a claim that a cut-in actually
// activates. Loadout signatures stop stale annotations being used silently.
const annotations=require('../../../data/sortie/enemy_air_combat.json').ships;
const catalog=new Map(require('../../../data/sortie/enemy_catalog.json').enemies.map(row=>[row.apiId,row]));
const {carrierModes}=require('./jet_aviation');
function verifiedLoadout(id){
  const row=annotations[id],enemy=catalog.get(Number(id));
  if(!row||!enemy||row.name!==enemy.name||row.shipType!==enemy.shipType||
    JSON.stringify(row.equipment)!==JSON.stringify((enemy.equipment||[]).map(item=>[item.name??null,item.slotCapacity??null])))return null;
  return row;
}
// Both catalogs ship with this module. Validate their signatures once per load.
const verified=new Map(Object.keys(annotations).map(id=>[id,verifiedLoadout(id)]));
function loadout(id){return verified.get(String(id))||null;}
function enemyCapability(id){
  const row=loadout(id);if(!row)return null;
  if(row.spotting===true||row.carrierCutin===true&&row.carrierCiConfirmed===true)return true;
  if(row.carrierCutin===true)return null;
  return row.spotting===false&&row.carrierCutin===false?false:null;
}
const {resolve}=require('./enemy_equipment');
const {fleetTerm,observationTerm}=require('./observation_term');
const {hullLos}=require('../../../data/sortie/enemy_evasion.json');
// Project the published friendly spotting model onto known enemy outfits.
// Keep the previous reference only for formations with incomplete inputs.
function observation(foes){
  let search=0;
  const gear=[];
  for(const foe of foes){
    const base=hullLos[foe.id];
    if(!Number.isFinite(base)||!foe.master?.equipment)return null;
    search+=base;
    let total=0;
    for(const ref of foe.master.equipment){
      if(!ref.name)continue;
      const item=resolve(ref);
      if(!item)return null;
      const los=item.stats?.lineOfSight??0;
      total+=los;
      if([10,11].includes(item.equipmentTypeId)){
        if(!Number.isFinite(ref.slotCapacity))return null;
        search+=los*Math.floor(Math.sqrt(ref.slotCapacity));
      }
    }
    gear.push(total);
  }
  const fleet=fleetTerm(search);
  return foes.map((foe,i)=>Number.isFinite(foe.luck)?{
    loss:observationTerm(foe.luck,fleet,gear[i],i===0,true),
    disadvantage:observationTerm(foe.luck,fleet,gear[i],i===0,false)
  }:null);
}
// Roll higher-priority modes first, as in the friendly spotting model.
function modes(id,shipIndex,remaining,airState,terms){
  const row=loadout(id);
  if(!row||!Array.isArray(row.types)||row.types.length!==row.equipment.length)return null;
  if(!['disadvantage','loss'].includes(airState))return [];
  if(row.spotting!==true&&row.carrierCutin!==true)
    return row.spotting===null||row.carrierCutin===null?null:[];
  const types=row.types,alive=(i)=>{
    const n=remaining.get(`${shipIndex}:${i}`);
    return (n===undefined?row.equipment[i][1]:n)>0;
  };
  const term=terms?.[shipIndex]?.[airState]??(airState==='loss'?55:45);
  if(row.carrierCutin===true){
    // Some abyssal carriers lack this ability even with the same aircraft
    // recipe. Only model verified variants; an unverified fit stays unknown.
    // https://wikiwiki.jp/kancolle/敵艦船/テーブル
    if(row.carrierCiConfirmed!==true)return null;
    const active=types.filter((type,i)=>alive(i));
    const rules={FBA:[1.25,125],BBA:[1.2,140],BA:[1.15,155]};
    return carrierModes(active).filter(mode=>rules[mode]).map(mode=>({id:mode,
      multiplier:rules[mode][0],hits:1,chance:Math.min(1,term/rules[mode][1])}));
  }
  if(!types.some((t,i)=>[10,11].includes(t)&&alive(i)))return [];
  const mains=types.filter(t=>[1,2,3,38].includes(t)).length,
    secondary=types.includes(4),ap=types.includes(19),radar=types.some(t=>[12,13,93].includes(t));
  const rules=[['mainMain',mains>=2&&ap,1.5,1,150],['mainAp',mains>=1&&secondary&&ap,1.3,1,140],
    ['mainRadar',mains>=1&&secondary&&radar,1.2,1,130],['mainSecondary',mains>=1&&secondary,1.1,1,120],
    ['doubleAttack',mains>=2,1.2,2,130]];
  return rules.filter(rule=>rule[1]).map(([id,,multiplier,hits,constant])=>({id,multiplier,hits,chance:Math.min(1,term/constant)}));
}
function enemyAirCombat(formations,kind){
  if(kind==='aerialRaid')return {status:'known',potential:false,maxShips:0};
  if(kind!=='battle'&&kind!=='aerialCombat')return {status:'known',potential:false,maxShips:0};
  if(!Array.isArray(formations)||!formations.length)return {status:'unknown',potential:null,maxShips:null};
  let unknown=false,maxShips=0;
  for(const formation of formations){
    const ships=[...(formation.enemyShips||[]),...(formation.escortFleet?.enemyShips||[])];
    if(!ships.length){unknown=true;continue;}
    let count=0;for(const ship of ships){const value=enemyCapability(ship.apiId);if(value===null)unknown=true;else if(value)count++;}
    maxShips=Math.max(maxShips,count);
  }
  return {status:unknown?'partial':'known',potential:maxShips?true:unknown?null:false,maxShips:unknown?null:maxShips};
}
// Full slots, undamaged, line ahead and parallel engagement. As in the
// battle model the special multiplier is applied after the daytime cap.
function referenceModes(id){
  const options=modes(id,0,new Map(),'loss');
  if(!options?.length)return [];
  const carrier=loadout(id).carrierCutin===true,fire=catalog.get(Number(id)).stats?.['火力'];
  const value=Array.isArray(fire)?fire.at(-1):fire;
  const known=Number.isFinite(value)&&value>=0&&(!carrier||Array.isArray(fire)&&fire.length>=2);
  const base=known?require('./attack_power').cap(value+(carrier?0:5),220):null;
  return options.map(mode=>({id:mode.id,mechanism:carrier?'空母CI':'昼战弹着',
    power:base===null?null:Math.floor(base*mode.multiplier),hits:mode.hits}));
}
module.exports={observation,enemyCapability,enemyAirCombat,loadout,modes,referenceModes};
