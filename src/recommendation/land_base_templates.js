'use strict';
const {calculationTable}=require('../shared/calculation_cache');
const {snapshotMemo}=require('../domain/fleet/equipment_planner');
const {eligiblePlane}=require('../domain/fleet/airbase_relocation');
const land=require('../domain/combat/land_base');
const jets=require('../domain/combat/jet_aviation');

// Only numerical rankings cross snapshots. Never cache an aircraft owner,
// slot, transfer, fleet reservation, or even an instance id here.
const descriptor=item=>[Number(item.api_slotitem_id),Number(item.api_level||0),Number(item.api_alv||0)].join('/');
function inventoryProfiles(store){
  const profiles=new Set();
  for(const item of Object.values(store.info?.equips||{})){
    if(item&&eligiblePlane(store.const?.$equips?.[item.api_slotitem_id]))profiles.add(descriptor(item));
  }
  return [...profiles].sort();
}
function rankProfiles(store,profiles){
  const roles={surface:[],ground:[],fighter:[],scout:[],patrol:[],jet:[]};
  for(const key of profiles){
    const [masterId,stars,rank]=key.split('/').map(Number),m=store.const.$equips[masterId];
    const distance=Number(m.api_distance),type=Number(m.api_type[2]);
    if(!(distance>0)||!Number.isFinite(distance)||!Number.isFinite(stars)||stars<0||!Number.isInteger(rank)||rank<0||rank>7)continue;
    const count=type===53?9:[9,10,41,49,59,94].includes(type)?4:18;
    const fire=Number(m.api_baku||0),torpedo=Number(m.api_raig||0);
    const slot={masterId,type,stars,rank,count,fire,torpedo,name:m.api_name};
    const add=(role,native,value)=>roles[role].push({key,native,value,distance});
    if([47,53,7,8,11].includes(type)){
      const native=type===47||type===53;
      if(([8,47,53].includes(type)?torpedo:fire)>0)add('surface',native,land.surfacePower(slot,count));
      if(type!==8&&fire>0)add('ground',native,land.surfacePower(slot,count,1,true));
    }
    if(type===57&&jets.baseSpec(masterId,type)&&fire>0)
      add('jet',masterId===561,land.surfacePower(slot,count)+jets.jetPower(fire,count)/2);
    if([6,45,48,56].includes(type))add('fighter',type===48,land.fighterAirPower(m,stars,rank,count));
    if([9,10,41,49,59,94].includes(type))add('scout',type===49,
      100*land.reconAttackMultiplier([slot])+Math.min(9,Number(m.api_saku||0))*.1);
    const asw=Number(m.api_tais);
    if(land.aswAttack.has(type)&&asw>=7)add('patrol',type===47||type===53,land.aswPower({...slot,asw},count,.5));
  }
  for(const list of Object.values(roles))list.sort((a,b)=>Number(b.native)-Number(a.native)||
    b.value-a.value||b.distance-a.distance||a.key.localeCompare(b.key));
  return roles;
}
function rankings(store){
  return snapshotMemo(store,'base.templateRanks',null,()=>{
    const profiles=inventoryProfiles(store);
    if(!profiles.length)return rankProfiles(store,profiles);
    const table=calculationTable('landBaseTemplates',store.const.$equips,16);
    const build=()=>rankProfiles(store,profiles);
    return table?table.memo(profiles.join(','),build):build();
  });
}

// Rejoin the ordered numerical profiles to currently available instances.
// Prefer an installed copy for equal combat properties.
function candidates(store,available,base,targets){
  const byProfile=new Map(),ranks=rankings(store);
  for(const row of available){
    const key=descriptor(row.item);
    if(!byProfile.has(key))byProfile.set(key,[]);
    byProfile.get(key).push(row);
  }
  for(const copies of byProfile.values())copies.sort((a,b)=>Number(b.source==='base')-Number(a.source==='base')||a.itemId-b.itemId);
  const rows=role=>ranks[role].flatMap(p=>(byProfile.get(p.key)||[]).map(row=>({row,...p})));
  const asw=targets.some(n=>n.kind==='asw'),mixed=targets.some(n=>n.mixedAsw);
  const attack=targets.some(n=>n.ground)?'ground':'surface';
  const pools={A:rows(attack),F:rows('fighter'),R:rows('scout'),P:rows('patrol'),J:rows('jet')};
  const patterns=targets.every(n=>n.kind==='asw')?['PPPP','RPPP']:['AAAA','AAAF','RAAA','RAAF','AAFF'];
  if(!patterns.includes('PPPP')){
    if(mixed||asw)patterns.push('PPAA','PAAA','PAAF','RPAA');
    if(pools.J.length&&targets.some(n=>n.jetAssault))patterns.push('JAAA','JJAA','RJAA','JAAF');
  }
  const result=[],reconByRange=new Map();
  for(const scout of pools.R)if(!reconByRange.has(scout.distance))reconByRange.set(scout.distance,scout);
  for(const pattern of patterns){
    // A longer scout may reach a stronger set of aircraft. Try the best
    // available profile at each distinct radius, then keep one fit per shape.
    const scouts=pattern.includes('R')?reconByRange.values():[null];
    const options=[];
    for(const scout of scouts){
      const picked=scout?[scout]:[],used=new Set(picked.map(p=>p.row.itemId));
      for(const role of pattern.replace('R','')){
        const plane=pools[role].find(p=>{
          if(used.has(p.row.itemId))return false;
          const planes=[...picked,p],distance=Math.min(...planes.map(x=>x.distance));
          const slots=planes.map(x=>({masterId:x.row.masterId,count:1}));
          const range=land.squadronRange(distance,scout?.distance);
          return targets.every(n=>range>=land.requiredRadius(n.area,n.id,slots,n.radius));
        });
        if(!plane)break;
        picked.push(plane);used.add(plane.row.itemId);
      }
      if(picked.length!==4)continue;
      const ordered=base.slots.map(old=>picked.find(p=>p.row.itemId===old.itemId));
      const remaining=picked.filter(p=>!ordered.includes(p));
      options.push({rows:ordered.map(p=>(p||remaining.shift()).row),fallback:picked.filter(p=>!p.native).length});
    }
    if(options.length)result.push(options);
  }
  return result;
}
module.exports={inventoryProfiles,rankings,candidates};
