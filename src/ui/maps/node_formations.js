'use strict';
const routeData=require('../../shared/route_data');
const encounterStageRules=require('../../domain/combat/encounter_stage');
const {distribution}=require('../../domain/combat/encounter_distribution');
const {formationAir,builtinEquipmentIndex,stateFor}=require('../../domain/combat/enemy_land_air');
// Preserve each documented formation and ship order; never merge alternatives.
const catalog=new Map(require('../../../data/sortie/enemy_catalog.json').enemies.map(e=>[e.apiId,e]));
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const airLabels={supremacy:'空确',superiority:'空优',parity:'空均',disadvantage:'空劣',loss:'丧失',none:'无航空战'};
function landBaseAirState(air,formation){
  if(formation?.noAirBattle)return '无航空战';
  const power=air?.power,enemy=formation?.landBaseAirPower;
  if(!valid(power?.min)||!valid(power?.max)||power.min>power.max||!valid(enemy))return '制空待确认';
  const low=stateFor(power.min,enemy),high=stateFor(power.max,enemy);
  if(high==='none')return '无航空战';
  return `预计${low===high?airLabels[low]:`${airLabels[low]}～${airLabels[high]}`}`;
}
function ship(ref){
  const known=/^verified/.test(ref.apiIdStatus||'')?catalog.get(ref.apiId):null;
  const hp=known?.stats?.['耐久'];
  return {name:known?.kcwikiNameZh||ref.name||'敌舰待确认',apiId:known?.apiId||null,
    hp:typeof hp==='number'&&Number.isFinite(hp)&&hp>0?hp:null};
}
function nodeFormations(area,id,encounterStage='unknown',phase,index=builtinEquipmentIndex()){
  if(!/^\d-\d$/.test(area||'')||!/^[A-Z][0-9]?$/.test(id||''))return [];
  let data;try{data=routeData.getEncounter(area);}catch(e){if(e.code==='MODULE_NOT_FOUND')return [];throw e;}
  const node=data.nodes?.[id];if(!node)return [];
  const rows=encounterStageRules.filterFormations(area,id,encounterStageRules.formationPatterns(node),encounterStage,phase);
  return rows.map(source=>{
    const {enemyAirPower,landBaseAirPower,slotCapacityEstimated}=formationAir(source,index);
    return {enemyAirPower,landBaseAirPower,noAirBattle:node.kind==='nightBattle'||node.kind==='asw',
      slotCapacityEstimated:slotCapacityEstimated||source.airPowerEstimated===true,stageUncertain:source.stageUncertain===true,
      phase:source.phase,pattern:source.pattern,finalForm:source.finalForm,formation:source.formation||[],hqLevelRange:source.hqLevelRange,
      availability:source.availability,ships:(source.enemyShips||[]).map(ship),escort:(source.escortFleet?.enemyShips||[]).map(ship)};
  });
}
// A tab represents one ordered fleet, sometimes with several possible formations.
// Keep the denominator of the entire node sample, not just the selected tab.
function formationSample(profile,node,formations,selected,hqLevel){
  if(!selected||!Number.isInteger(hqLevel)||!selected.formation.length)return null;
  const incoming=new Set();
  for(const path of profile.highlightPaths||[]){
    const i=path.indexOf(node.id);if(i>0)incoming.add(path[i-1]);
  }
  const from=incoming.size===1?[...incoming][0]:undefined;
  const sample=distribution({info:{basic:{api_level:hqLevel}}},profile.area,{id:node.id,kind:node.kind},profile.encounterStage,from);
  if(!sample)return null;
  // KCNav rows need not follow wiki order (or even have a pattern number).
  const same=(a,b)=>a.length===b.length&&a.every((s,i)=>s.apiId&&s.apiId===b[i].apiId);
  const matches=row=>same(selected.ships,row.ships)&&same(selected.escort,row.escort);
  const counts=[];
  for(const name of selected.formation){
    if(formations.some(row=>row!==selected&&matches(row)&&row.formation.includes(name)))return null;
    const observed=sample.rows.filter(({formation:f})=>matches(f)&&f.formation[0]===name);
    if(observed.length!==1)return null;
    counts.push(observed[0].count);
  }
  return {counts,count:counts.reduce((a,b)=>a+b,0),total:sample.total,range:sample.range,stage:sample.sampleStage||profile.encounterStage};
}
module.exports={nodeFormations,landBaseAirState,formationSample};
