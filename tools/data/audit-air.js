#!/usr/bin/env node
'use strict';
// Read-only: run against the shipped data, without poi, a network or a Wiki import.
const fs=require('node:fs'),path=require('node:path');
const {formationPatterns,filterFormations,applyCrosscheckEvidence}=require('../../src/domain/combat/encounter_stage');
const {nodeFormations}=require('../../src/ui/maps/node_formations');
const air=require('../../src/domain/combat/enemy_land_air');
const {routeAirReference,estimateRouteAir}=require('../../src/domain/routes/route_air');
const {routeOptions,optionPaths}=require('../../src/domain/routes/route_plans');
const {getEncounter,getRoute}=require('../../src/shared/route_data');
const {loadout}=require('../../src/domain/combat/enemy_air_combat');
const {enemies}=require('../../data/sortie/enemy_catalog.json');
const annotations=require('../../data/sortie/enemy_air_combat.json').ships;
const ledger=require('../../data/sortie/adjudications.json').entries;
const observed=require('../../data/sortie/encounter_distributions.json').maps;
const crosscheck=require('../../data/sortie/crosscheck_evidence.json').nodes;
const bases=require('../../data/sortie/land_base/maps.json').maps.filter(m=>m.available);
const catalog=new Map(enemies.map(row=>[row.apiId,row]));
const phases=['before','final','after','unknown'];
const ids=row=>[...(row.enemyShips||[]),...(row.escortFleet?.enemyShips||[])].map(s=>s.apiId);
const same=(a,b)=>a.length===b.length&&a.every((id,i)=>id===b[i]);
const reading={status:'range',min:200,max:200,slots:[{aircraftType:6,planes:[25,25],effectiveAntiAir:[40,40],proficiencyBonus:[0,0]}]};

function checkFormation(row,label,errors){
  const key=`${label} [${ids(row)}]`;
  const slots=air.formationSlots(row,air.builtinEquipmentIndex());
  if(!slots){errors.push(`${key}: 舰序、装备或分槽缺失`);return;}
  const power=air.power(slots,false),base=air.power(slots,true);
  // An empty source cell is harmless only when a complete loadout proves zero.
  if(row.enemyAirPower!==power&&!(row.enemyAirPower==null&&power===0))
    errors.push(`${key}: 记录制空 ${row.enemyAirPower??'缺失'}，逐槽 ${power}`);
  if(row.enemyAirPower!=null||row.airSuperiority!=null||row.airSupremacy!=null){
    if(row.airSuperiority!==Math.ceil(power*1.5)||row.airSupremacy!==power*3)
      errors.push(`${key}: 空优/空确应为 ${Math.ceil(power*1.5)}/${power*3}`);
  }
  if(air.formationAir(row).landBaseAirPower!==base)
    errors.push(`${key}: 基地首波制空与逐槽 ${base} 不符`);
  if((row.airPowerEstimated||row.airStatus==='estimated')&&
    (!slots.some(s=>s.slotCapacityEstimated)||row.airStatus!=='estimated'||!row.airPowerEstimated))
    errors.push(`${key}: 缺少估算标记或分槽依据`);
  return {power,base};
}

function checkObservations(group,label,patterns,report){
  for(const row of group.rows||[]){
    report.observations++;
    if(!Array.isArray(row.ids)||!row.ids.length||!Number.isSafeInteger(row.count)||row.count<=0){
      report.errors.push(`${label}: 观察资料缺少舰序或计数`);continue;
    }
    const found=patterns.filter(p=>!p.escortFleet?.enemyShips?.length&&same(ids(p),row.ids));
    if(!found.length)report.errors.push(`${label} [${row.ids}]: 该阶段观察编成未收录`);
    else if(!found.some(p=>{const value=air.formationAir(p);return value.slots&&value.enemyAirPower===row.airPower;}))
      report.errors.push(`${label} [${row.ids}]: 编成与记录制空 ${row.airPower} 不符`);
  }
  for(const [from,incoming] of Object.entries(group.incoming||{}))checkObservations(incoming,`${label} via ${from}`,patterns,report);
  for(const s of group.strata||[])checkObservations(s,`${label} HQ ${s.minHqLevel}–${s.maxHqLevel}`,patterns,report);
}

function checkShip(id,report){
  const ship=catalog.get(id),slots=air.formationSlots({enemyShips:[{apiId:id}]},air.builtinEquipmentIndex());
  if(!slots){report.errors.push(`敌舰 ${id}: 缺失或无效分槽`);return;}
  const capacity=ship.stats['搭載'],total=ship.equipment.reduce((sum,item)=>sum+(item.slotCapacity??0),0);
  if(total!==capacity){
    // 1554 has three occupied non-flying slots and a fourth unusable position.
    if(id===1554&&capacity===8&&total===6&&!slots.length&&ship.equipment[3]?.notEquippable)
      report.warnings.push('1554：总容量 8，已列非航空槽合计 6，未推断空余槽的用途');
    else report.errors.push(`敌舰 ${id}: 总搭载 ${capacity}，槽位合计 ${total}`);
  }
  const fleet=air.power(slots,false),base=air.power(slots,true);
  // Some reconnaissance-only ship pages quote the base-air contribution.
  if(ship.enemyAirPower!=null&&ship.enemyAirPower!==fleet&&!(fleet===0&&ship.enemyAirPower===base))
    report.errors.push(`敌舰 ${id}: 单舰制空 ${ship.enemyAirPower}，逐槽 ${fleet}，基地 ${base}`);
  if(slots.some(s=>s.slotCapacityEstimated))report.estimated.push(id);
  if(annotations[id]&&!loadout(id))report.errors.push(`敌舰 ${id}: 航空战装备签名已失效`);
}

function checkPaths(area,report){
  const paths=new Map();
  for(const option of routeOptions(area,area==='1-6'?'N':'boss'))for(const nodes of optionPaths(option))
    paths.set([option.phase,...nodes].join('>'),{phase:option.phase,nodes});
  if(!paths.size)report.errors.push(`${area}: 无可核对路线`);
  report.paths+=paths.size;
  for(const {phase,nodes} of paths.values())for(const encounterStage of phases){
    const reference=routeAirReference({},area,{phase,encounterStage,examples:[nodes]});
    const estimate=estimateRouteAir(reading,reference);report.pathChecks++;
    if(estimate.status!=='estimated')report.errors.push(`${area} ${phase||''} ${encounterStage} ${nodes.join('>')}: ${estimate.reason}`);
  }
}

function audit(){
  const report={maps:0,nodes:0,formations:0,ships:0,baseFormations:0,observations:0,paths:0,pathChecks:0,estimated:[],warnings:[],errors:[]};
  const used=new Set(),maps=fs.readdirSync(path.resolve(__dirname,'../../data/normal_routes')).filter(f=>/^\d-\d\.json$/.test(f)).sort();
  const {errors}=report;
  if(catalog.size!==enemies.length)errors.push('敌舰目录存在重复 ID');
  for(const file of maps){
    const area=file.slice(0,-5),map=getEncounter(area),isBase=bases.some(b=>b.id===area);report.maps++;
    const byNode=new Map();
    for(const [id,node] of Object.entries(map.nodes)){
      const patterns=formationPatterns(node),label=`${area} ${id}`;
      const preview=isBase&&node.kind!=='nightBattle'?nodeFormations(area,id):null;
      byNode.set(id,patterns);
      if(!patterns.length){
        if(['battle','aerialCombat','aerialRaid','asw','nightBattle'].includes(node.kind))errors.push(`${label}: 敌编成缺失`);
        continue;
      }
      report.nodes++;
      for(const [i,row] of patterns.entries()){
        report.formations++;
        for(const apiId of ids(row))used.add(apiId);
        const key=`${label} ${row.phase} #${row.pattern}`,computed=checkFormation(row,key,errors);
        if(preview){
          report.baseFormations++;
          if(!computed||preview[i]?.enemyAirPower!==computed.power||preview[i]?.landBaseAirPower!==computed.base)
            errors.push(`${key}: 地图预览与舰队/陆航逐槽值不符`);
        }
      }
      const variants=map.crossCheck?.nodes?.[id]?.kcwikiVariants||[];
      if(crosscheck[area]?.[id])for(const row of applyCrosscheckEvidence(area,id,variants,patterns)){
        const refs=apiIds=>apiIds.map(apiId=>({apiId}));
        const slots=air.formationSlots({enemyShips:refs(row.apiIds||[]),escortFleet:{enemyShips:refs(row.escortApiIds||[])}});
        if(row.evidenceConflict||!slots||row.air!=null&&row.air!==air.power(slots,false))errors.push(`${label} [${row.apiIds}]: 交叉资料不一致`);
      }
      if(node.kind==='nightBattle')continue;
      for(const encounterStage of phases){
        const ref=routeAirReference({},area,{examples:[[id]],encounterStage}),target=ref.nodes[0];
        if(ref.status!=='known'||!air.alternatives(target,air.builtinEquipmentIndex()))
          errors.push(`${label} ${encounterStage}: ${ref.reason||'最强编成无法逐槽计算'}`);
      }
    }
    for(const [id,group] of Object.entries(observed[area]?.nodes||{})){
      const stage=observed[area].stage;
      checkObservations(group,`${area} ${id} ${stage}`,filterFormations(area,id,byNode.get(id),stage),report);
    }
    for(const profile of getRoute(area).airControl?.profiles||[]){
      if(!profile.node||profile.route!=='detour')continue;
      const ref=routeAirReference({},area,{phase:profile.phase,examples:[[profile.node]]});
      if(profile.superiority!==ref.superiority||profile.supremacy!==ref.supremacy)
        errors.push(`${area} ${profile.node}: 绕路速查线与最高编成不符`);
    }
    for(const entry of ledger.filter(e=>e.area===area&&(e.fields?.includes('enemyAirPower')||e.firstWavePlanes))){
      const label=`${area} ${entry.node} #${entry.pattern}`;
      if(entry.status==='pending'){report.warnings.push(`${label}: 制空来源未裁定`);continue;}
      const matches=(byNode.get(entry.node)||[]).filter(r=>r.pattern===entry.pattern&&r.phase===(entry.phase||'base')&&
        same((r.enemyShips||[]).map(s=>s.apiId),entry.apiIds||[])&&same((r.escortFleet?.enemyShips||[]).map(s=>s.apiId),entry.escortApiIds||[]));
      if(matches.length!==1||matches[0].enemyAirPower!==entry.enemyAirPower){
        errors.push(`${label}: 编成或制空与裁定不符`);continue;
      }
      const row=matches[0],slots=air.formationSlots(row);
      if(entry.estimatedAirRange&&(!row.airPowerEstimated||row.enemyAirPower<entry.estimatedAirRange[0]||row.enemyAirPower>entry.estimatedAirRange[1]))
        errors.push(`${label}: 不符合制空反推范围或未标注估算`);
      for(const [mode,count] of Object.entries(entry.firstWavePlanes||{})){
        const planes=slots?.reduce((n,s)=>n+(mode==='fleet'&&s.recon?0:s.count),0);
        if(planes!==count)errors.push(`${label} [${ids(row)}]: ${mode} 首轮机数 ${planes} 与观测 ${count} 不符`);
      }
    }
    checkPaths(area,report);
  }
  report.ships=used.size;
  for(const id of [...used].sort((a,b)=>a-b))checkShip(id,report);
  report.warnings.push('1763/1764、1925：其他分槽方案缺乏判别证据，保留现有参考值');
  return report;
}
if(require.main===module){
  const result=audit();console.log(JSON.stringify(result,null,2));
  if(result.errors.length)process.exitCode=1;
}
module.exports={audit,checkFormation,checkObservations};
