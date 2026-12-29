'use strict';
const routeData=require('../shared/route_data');
// A bounded, read-only land-base proposal. It never changes game equipment.
// Radius and combat calculations are delegated to the shared base evaluator.
const {maps}=require('../../data/sortie/land_base/maps.json');
const land=require('../domain/combat/land_base');
const templates=require('./land_base_templates');
const jets=require('../domain/combat/jet_aviation');
const enemy=require('../domain/combat/enemy_land_air');
const {encounterStage}=require('../domain/combat/encounter_stage');
const {routeAirReference}=require('../domain/routes/route_air');
const {snapshotMemo,hasEquipmentIndexCache}=require('../domain/fleet/equipment_planner');
const {sortBases,createBaseSorter}=require('./land_base_order');
const {eligiblePlane}=require('../domain/fleet/airbase_relocation');
const RECON_TYPES=new Set([9,10,41,49,59,94]);
const SURFACE_TYPES=new Set([7,8,11,47,53,57,58,91]);
// Keep candidate eligibility consistent with the base combat model.
const ASW_TYPES=land.aswAttack;
const typeOf=master=>Number(master?.api_type?.[2]);
const validId=id=>Number.isSafeInteger(Number(id))&&Number(id)>0;
const mapFor=area=>maps.find(map=>map.id===area&&map.available);
const planeCapacity=master=>!eligiblePlane(master)?null:RECON_TYPES.has(typeOf(master))?4:typeOf(master)===53?9:18;
const positive=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const {baseHit,airHit}=require('../domain/combat/air_hit');
const {resolveHit}=require('../domain/combat/combat_hit');
const evasion=require('../../data/sortie/enemy_evasion.json').enemies;
const enemyCatalog=new Map(require('../../data/sortie/enemy_catalog.json').enemies.map(enemy=>[enemy.apiId,enemy]));
const upper=value=>Array.isArray(value)?Math.max(...value):value;
const normalizeId=slot=>Number(slot?.itemId??slot?.api_slotid??0);
const unique=values=>[...new Set(values)];
// Action tags belong to a region, but the sortie limit belongs to a map.
// Assigned waves and explicit modes take precedence over inherited sortie tags.
function planSortieModes(store,area,bases){
  const map=mapFor(area);
  if(!map||!Array.isArray(bases)||bases.length<=map.maxSortieSquadrons)return bases;
  const observed=new Map((store?.info?.airbase||[]).filter(base=>Number(base.api_area_id)===map.baseAreaId)
    .map(base=>[Number(base.api_rid),base.api_action_kind]));
  const spare=[];
  let assigned=0;
  for(const base of bases){
    if(Number(base.areaId)!==map.baseAreaId)continue;
    const mode=base.modePlanned||base.modeLocked?base.mode:observed.get(Number(base.rid))??base.mode;
    if(base.targets?.some(Boolean)||base.modeLocked&&Number(mode)===1)assigned++;
    else if(Number(mode)===1)spare.push(base);
  }
  const free=Math.max(0,map.maxSortieSquadrons-assigned);
  if(spare.length<=free)return bases;
  const standby=new Set(spare.sort((a,b)=>a.rid-b.rid).slice(free));
  return bases.map(base=>standby.has(base)?{...base,mode:0,modePlanned:true}:base);
}
function sourceBases(store,area){
  const map=mapFor(area);if(!map)return [];
  return (Array.isArray(store?.info?.airbase)?store.info.airbase:[]).filter(b=>Number(b.api_area_id)===map.baseAreaId)
    .sort((a,b)=>Number(a.api_rid)-Number(b.api_rid)).map(base=>({
      areaId:Number(base.api_area_id),rid:Number(base.api_rid),mode:Number(base.api_action_kind),
      range:base.api_distance&&typeof base.api_distance==='object'?{...base.api_distance}:base.api_distance,
      targets:[],slots:(Array.isArray(base.api_plane_info)?base.api_plane_info:[]).slice().sort((a,b)=>Number(a.api_squadron_id)-Number(b.api_squadron_id)).map((slot,index)=>({
        slotId:Number(slot.api_squadron_id??index+1),itemId:slot.api_slotid==null?null:Number(slot.api_slotid),
        count:slot.api_count??null,maxCount:slot.api_max_count??null,state:slot.api_state??null
      }))
    }));
}
// Keep all observed owners to detect duplicate claims. Cache only within a
// single immutable search, never across live previews or equipment changes.
function observedAirbases(store){
  return snapshotMemo(store,'base.observedAirbases',null,()=>{
    const observedBases=new Map(),observedItems=new Map(),relocating=new Set((store?.info?.airbaseRelocations||[]).map(row=>Number(row.itemId)));
    for(const b of store?.info?.airbase||[]){
      const areaId=Number(b.api_area_id),rid=Number(b.api_rid),key=`${areaId}:${rid}`;
      const group=observedBases.get(key)||[];group.push(b);observedBases.set(key,group);
      for(const s of b.api_plane_info||[])if(validId(s?.api_slotid)){
        const id=Number(s.api_slotid),sources=observedItems.get(id)||[];
        sources.push({areaId,rid,slotId:Number(s.api_squadron_id),slot:s});observedItems.set(id,sources);
      }
    }
    return {observedBases,observedItems,relocating};
  });
}
function availableAircraft(store){
  return snapshotMemo(store,'base.availableAircraft',null,()=>{
    const {observedItems,relocating}=observedAirbases(store),shipItems=observedShipItems(store);
    const masters=store?.const?.$equips||{},rows=[];
    for(const [key,item] of Object.entries(store?.info?.equips||{})){
      const itemId=Number(key),masterId=Number(item?.api_slotitem_id),master=masters[masterId];
      if(!validId(itemId)||!eligiblePlane(master)||shipItems.has(itemId)||relocating.has(itemId))continue;
      const sources=observedItems.get(itemId);
      if(sources?.length>1)continue;
      rows.push({itemId,masterId,master,item,old:sources?.[0]});
    }
    return rows.sort((a,b)=>a.itemId-b.itemId);
  });
}
// Stock and the specified base's observed equipment are the only safe donors.
// Equipment on ships, elsewhere in the base group, or reserved in the draft is
// not silently borrowed. A transferred/not-ready current slot is not a donor.
function inventory(store,{area,bases,scheme,baseRid}={}){
  const map=mapFor(area);if(!map)return [];
  const reservedByFleet=plannedShipItems(scheme);
  const reserved=new Map();
  for(const base of bases||[])for(const slot of base?.slots||[])if(validId(slot?.itemId)){
    const id=Number(slot.itemId),claims=reserved.get(id)||[];
    claims.push({areaId:Number(base.areaId),rid:Number(base.rid),slotId:Number(slot.slotId),withinBase:!!(slot.planned&&slot.withinBase)});reserved.set(id,claims);
  }
  const out=[];
  for(const {itemId,masterId,master,item,old} of availableAircraft(store)){
    if(reservedByFleet.has(itemId))continue;
    const draft=reserved.get(itemId);
    // Until mapinfo has identified all bases an apparently free item might
    // belong to an unsynchronized base. Never present it as warehouse stock.
    if(!old&&(store?.airbaseSync?.complete!==true||store?.airbaseSync?.relocationsComplete===false))continue;
    const exchanged=draft?.length===1&&draft[0].areaId===map.baseAreaId&&draft[0].rid===Number(baseRid)&&draft[0].withinBase;
    if(old&&(old.areaId!==map.baseAreaId||baseRid==null||old.rid!==Number(baseRid)&&!exchanged||Number(old.slot?.api_state)!==1||
      !Number.isInteger(old.slot?.api_count)||old.slot.api_count<0||!Number.isInteger(old.slot?.api_max_count)||
      old.slot.api_max_count<=0||old.slot.api_count>old.slot.api_max_count))continue;
    if(draft?.some(claim=>claim.areaId!==map.baseAreaId||baseRid==null||claim.rid!==Number(baseRid)))continue;
    out.push({itemId,masterId,master,item,source:old?'base':'stock',areaId:old?.areaId??null,rid:old?.rid??null,slotId:old?.slotId??null,
      count:old?.slot?.api_count??null,maxCount:old?.slot?.api_max_count??null,state:old?.slot?.api_state??null});
  }
  return out;
}
const sortieKinds=new Set(['battle','asw','aerialRaid','aerialCombat']);
// The largest ordinary fleet value need not be the largest base-air value:
// scouts in another formation (including its escort) can change the order.
// Never treat an unresolved alternative as zero or use fleet air in its place.
function baseAirTarget(node,index){
  if(!positive(node.enemyAirPower)||!node.airFormations?.length)return null;
  let maximum=0,fleetMaximum=0;
  for(const formation of node.airFormations){
    const air=enemy.formationAir(formation,index);
    // A verified note can be displayed without live slots, not used to certify a fit.
    if(!air.slots||!positive(air.landBaseAirPower)||!positive(air.enemyAirPower))return null;
    maximum=Math.max(maximum,air.landBaseAirPower);
    fleetMaximum=Math.max(fleetMaximum,air.enemyAirPower);
  }
  return fleetMaximum===node.enemyAirPower?maximum:null;
}
function nodesFor(area,routeNodes,store){
  const map=mapFor(area);if(!map||!Array.isArray(routeNodes))return [];
  const ids=unique(routeNodes.filter(id=>typeof id==='string'));
  const ref=routeAirReference({},area,{examples:[ids],encounterStage:encounterStage(store,area)});
  const byId=new Map(ref.nodes.map(node=>[node.id,node]));
  // The built-in index is for static previews, not evidence of live masters.
  const equipment=enemy.equipmentIndex(store??{});
  return ids.map((id,index)=>{
    const data=byId.get(id),radius=land.nodeRadius(area,id);
    if(!sortieKinds.has(data?.kind)||radius===null)return null;
    const patterns=data.airFormations||[],enemyAir=data.enemyAirPower;
    const baseEnemyAir=snapshotMemo(store,'base.enemyAir',data,()=>baseAirTarget(data,equipment));
    const defenses=patterns.flatMap(pattern=>[...(pattern.enemyShips||[]),...(pattern.escortFleet?.enemyShips||[])]
      .map((ship,i)=>({master:enemyCatalog.get(ship.apiId),escort:i>=pattern.enemyShips.length})))
      .filter(({master})=>master&&!/潜水/.test(master.shipType||''))
      .map(({master,escort})=>({master,id:master.apiId,escort,...evasion[master.apiId],armor:upper(master.stats?.装甲),hp:upper(master.stats?.耐久)}))
      .filter(enemy=>positive(enemy.armor)&&positive(enemy.hp)&&enemy.hp>0);
    const notable=map.notableNodes?.find(node=>node.id===id),boss=map.bossNodes.includes(id);
    // Detect a genuinely mixed enemy formation, including en-route nodes not
    // separately annotated in the base map catalogue. Unknown enemy types do
    // not count as either surface or submarine evidence.
    const mixedAsw=patterns.some(pattern=>{
      const types=[...(pattern.enemyShips||[]),...(pattern.escortFleet?.enemyShips||[])]
        .map(ship=>enemyCatalog.get(ship.apiId)?.shipType).filter(type=>typeof type==='string'&&type);
      return types.some(type=>/潜水/.test(type))&&types.some(type=>!/潜水/.test(type));
    });
    const noSubmarines=patterns.length>0&&patterns.every(pattern=>{
      const ships=[...(pattern.enemyShips||[]),...(pattern.escortFleet?.enemyShips||[])];
      return ships.length>0&&ships.every(ship=>{
        const type=enemyCatalog.get(ship.apiId)?.shipType;
        return typeof type==='string'&&type&&!/潜水/.test(type);
      });
    });
    return {id,index,area,radius,kind:data.kind,boss,enemyAir,baseEnemyAir,defenses,
      jetAssault:jets.steelAvailable(store)>0&&jets.applicable(data)===true,
      ...(area==='6-5'&&data.kind==='battle'&&noSubmarines&&positive(baseEnemyAir)&&defenses.length?{
        strike:{combined:patterns.every(p=>p.escortFleet?.enemyShips?.length),profiles:data.antiAir?.profiles}
      }:{}),
      ground:!!notable?.targetTypes?.includes('installation'),mixedAsw:!!notable?.targetTypes?.includes('submarine')||mixedAsw,noSubmarines,
      // Start with the objective, not the node with the largest air number.
      // Forward assignments are compared with combat scenarios later.
      priority:boss?1000:(data.kind==='battle'?250:data.kind==='asw'?180:80)+Math.min(100,(baseEnemyAir??0)*0.2)};
  }).filter(Boolean);
}
function airWarnings(bases,nodes){
  const assigned=new Set(bases.flatMap(base=>base.targets||[]));
  return nodes.filter(node=>assigned.has(node.id)&&!positive(node.baseEnemyAir))
    .map(node=>`${node.id} 点敌方制空资料待确认`);
}
function surfaceAttack(slot,target){
  if(target.kind==='asw'||!SURFACE_TYPES.has(slot.type))return false;
  if(target.ground&&!([7,11,47,53,57,91].includes(slot.type)))return false;
  return (target.ground?slot.fire:[8,47,53,58].includes(slot.type)?slot.torpedo:slot.fire)>0;
}
function attackScore(row,target,recon=1,count){
  const m=row.master,t=typeOf(m),asw=Math.max(0,Number(m.api_tais)||0),stars=Number(row.item?.api_level)||0;
  const planes=count??planeCapacity(m)??18;
  if(target.kind==='asw')return ASW_TYPES.has(t)&&asw>=7?
    (((asw+.66*Math.sqrt(stars))*Math.sqrt(1.8*planes)+25)*land.aswFactor(asw,.5)*(t===47?1.8:1)*recon)*.4:0;
  if(!SURFACE_TYPES.has(t)||target.ground&&!([7,11,47,53,57,91].includes(t)))return 0;
  const slot={type:t,torpedo:Math.max(0,Number(m.api_raig)||0),fire:Math.max(0,Number(m.api_baku)||0),stars};
  if(!(target.ground?slot.fire:[8,47,53,58].includes(t)?slot.torpedo:slot.fire))return 0;
  return land.surfacePower(slot,planes,recon,!!target.ground)*.4;
}
function itemScore(row,target){
  const m=row.master,t=typeOf(m),aa=Math.max(0,Number(m.api_tyku)||0)+(t===48?1.5*Math.max(0,Number(m.api_houk)||0):0);
  const asw=Math.max(0,Number(m.api_tais)||0),attack=attackScore(row,target,1,target.strike?row.maxCount:undefined);
  // Escort and scout slots have their own beam lanes. AA only breaks ties
  // between similar attackers here; complete strikes are scored after losses.
  // Share one preliminary strike over two concentrated ordinary waves.
  // Full combat resolves actual losses, split targets and the steel budget.
  const assault=t===57&&target.jetAssault&&jets.baseSpec(row.item?.api_slotitem_id,t)?
    (jets.jetPower(Number(m.api_baku),row.maxCount??18)||0)*.2:0;
  if(target.strike&&attack>0)return attack+assault+aa*.01;
  const mixed=target.mixedAsw&&ASW_TYPES.has(t)&&asw>=7?asw*1.5:0;
  return attack+assault+mixed+aa*2.5+(t===49?6:0)+(row.source==='base'?0.01:0);
}
const emptySlot=(slot,index)=>({slotId:Number(slot?.slotId??index+1),itemId:0,count:0,maxCount:slot?.maxCount??null,locked:!!slot?.locked,
  ...(validId(slot?.itemId)||slot?.planned?{planned:true}:{})});
function draftSlot(row,old,index){
  if(row.source==='base'&&row.itemId===old?.itemId)return {...old,slotId:old.slotId??index+1};
  if(row.source==='base')return {slotId:Number(old?.slotId??index+1),itemId:row.itemId,count:row.count,maxCount:row.maxCount,state:row.state,
    ...(row.count<row.maxCount?{assumeResupply:true}:{}),locked:!!old?.locked,planned:true,withinBase:true};
  const max=planeCapacity(row.master);
  return {slotId:Number(old?.slotId??index+1),itemId:row.itemId,count:max,maxCount:max,planned:true,locked:!!old?.locked};
}
// For 6-5 surface strikes, air control is a means of keeping bombers alive,
// not a second objective. Average the damage at each possible surviving slot
// size, not the power of an average slot. The full battle comparison still
// handles prior waves, actual targets, critical hits and the fleet's air phase.
const strikeCache=new WeakMap();
function strikeScore(reading,target){
  const {strike,defenses}=target,air=reading.airPower.min;
  const state=land.stateFor(air,target.baseEnemyAir),recon=land.reconAttackMultiplier(reading.slots);
  let cache=strikeCache.get(strike);
  if(!cache){cache={counts:new Map(),damage:new Map()};strikeCache.set(strike,cache);}
  let score=0,attacks=0;
  for(const slot of reading.slots){
    if(!surfaceAttack(slot,target))continue;
    attacks++;
    const key=`${state}:${slot.count}:${slot.jet?slot.masterId:''}`,attackKey=`${key}:${slot.masterId}:${slot.stars}:${recon}`;
    let damage=cache.damage.get(attackKey);
    if(damage===undefined){
      let counts=cache.counts.get(key);
      if(!counts){counts=enemy.attackSurvivors(slot.count,state,strike.profiles,slot.jet);cache.counts.set(key,counts);}
      damage=0;
      const hits=defenses.map(foe=>resolveHit(baseHit(slot,foe,strike.combined)));
      for(const [count,weight] of counts){
        if(!count)continue;
        const power=land.surfacePower(slot,count,recon,false,{combined:strike.combined});
        let effective=0;
        for(let i=0;i<defenses.length;i++){
          const foe=defenses[i];effective+=hits[i]*Math.min(foe.hp,Math.max(0,power-foe.armor));
        }
        damage+=weight*effective/defenses.length;
      }
      if(slot.jet&&target.jetAssault){
        for(const [count,weight] of enemy.attackSurvivors(slot.count,'supremacy',strike.profiles,slot.jet)){
          const power=jets.jetPower(slot.fire,count)||0;
          for(const foe of defenses)damage+=.5*weight*resolveHit(airHit(foe,strike.combined,foe.escort))*Math.min(foe.hp,Math.max(0,power-foe.armor))/defenses.length;
        }
      }
      cache.damage.set(attackKey,damage);
    }
    score+=damage;
  }
  if(!attacks){
    if(!target.enemyAir||!reading.slots.some(slot=>land.airCombat.has(slot.type)&&slot.aa>0))return null;
    // Suppression-only fallback when nothing can attack. Never give a fighter
    // package a damage score that can displace a viable strike.
    return {score:-1-1/(1+air),reading};
  }
  return {score,reading};
}
const controlBonus={supremacy:120,superiority:80,parity:45};
function scoreReading(store,reading,target){
  const air=reading.airPower?.min;
  if(!positive(reading.range)||!positive(air)||reading.range<land.requiredRadius(target.area,target.id,reading.slots,target.radius))return null;
  if(target.strike)return strikeScore(reading,target);
  let attack=0,asw=0,useful=false;const recon=land.reconAttackMultiplier(reading.slots);
  for(const slot of reading.slots){
    const row={master:store.const.$equips[slot.masterId],item:store.info?.equips?.[slot.itemId],source:'stock'};
    const rawAttack=attackScore(row,target,recon,slot.count);
    // Against surface fleets compare damage after representative enemy armor,
    // so a scout can improve a three-bomber strike instead of receiving only
    // an unrelated flat bonus. This is a ranking heuristic, not a hit forecast.
    const surface=target.kind!=='asw'&&!target.ground&&rawAttack>0&&target.defenses?.length;
    const adjusted=surface?target.defenses.reduce((sum,enemy)=>sum+
      Math.min(enemy.hp,Math.max(0,rawAttack/.4-enemy.armor)),0)/target.defenses.length*.4:rawAttack;
    attack+=itemScore(row,target)+adjusted-attackScore(row,target);
    if(ASW_TYPES.has(slot.type)&&slot.asw>=7)asw++;
    if(target.kind==='asw')useful||=ASW_TYPES.has(slot.type)&&slot.asw>=7;
    else {
      // A fighter can suppress ordinary combat aircraft, not enemy scouts.
      // This eligibility check is deliberately separate from base-air scoring.
      if(target.enemyAir>0&&land.airCombat.has(slot.type)&&slot.aa>0)useful=true;
      if(SURFACE_TYPES.has(slot.type)){
        const stat=target.ground?slot.fire:[8,47,53,58].includes(slot.type)?slot.torpedo:slot.fire;
        if((!target.ground||[7,11,47,53,57,91].includes(slot.type))&&stat>0)useful=true;
      }
    }
  }
  if(!reading.slots.length||!useful||target.kind==='asw'&&!asw)return null;
  const airTarget=target.baseEnemyAir;
  if(!positive(airTarget))return {score:attack,reading};
  const control=airTarget>0?controlBonus[land.stateFor(air,airTarget)]??0:0;
  return {score:attack+Math.min(air,Math.max(30,airTarget*1.5))*0.8+control,reading};
}
function scoreSquadron(store,base,target,required=[]){
  const reading=land.inspectSquadron(store,base),first=scoreReading(store,reading,target);
  if(!first||!required.length)return first;
  let total=first.score;
  for(const node of required){
    const next=scoreReading(store,reading,node);
    if(!next)return null;
    total+=next.score;
  }
  // Use both surface destinations; the combat simulation handles the actual
  // wave order. ASW eligibility is still mandatory on a split assignment.
  return target.strike&&required.every(node=>node.strike)?{score:total/(1+required.length),reading}:first;
}
// A patrol aircraft with no torpedo or air power is effectively wasted when
// every assigned wave has a confirmed surface-only, non-installation target.
// Replace only an unlocked slot and only with an available legal aircraft that
// improves the existing squadron for every assigned target. Unknown enemies,
// mixed/ASW waves, manual locks and inventories without a better fit stay put.
function improveSurfacePatrols(store,{area,routeNodes,bases,scheme}={}){
  if(!Array.isArray(bases)||!Array.isArray(routeNodes))return bases;
  // Called for each combat candidate, most of which have no patrol slot.
  // Defer even building the live equipment index until there is one to refit.
  let byId,result=bases;
  for(const original of bases){
    if(!original.targets?.some(Boolean))continue;
    let team=result.find(base=>base.areaId===original.areaId&&base.rid===original.rid);
    if(!team||!Array.isArray(team.slots))continue;
    for(let index=0;index<team.slots.length;index++){
      const old=team.slots[index],item=store.info?.equips?.[old.itemId],master=store.const?.$equips?.[item?.api_slotitem_id];
      if(old.locked||![47,53].includes(typeOf(master))||Number(master?.api_tais||0)<7||
        Number(master?.api_raig||0)>0||Number(master?.api_tyku||0)>0)continue;
      byId??=new Map(nodesFor(area,routeNodes,store).map(node=>[node.id,node]));
      const targets=unique(original.targets.filter(Boolean)).map(id=>byId.get(id));
      if(targets.some(node=>!node||node.kind!=='battle'||!node.noSubmarines||node.mixedAsw||node.ground))break;
      const before=targets.map(node=>scoreSquadron(store,team,node));if(before.some(value=>!value))continue;
      const used=new Set(result.flatMap(base=>(base.slots||[]).map(slot=>Number(slot.itemId))).filter(validId));
      let best=null,bestGain=0;
      for(const row of inventory(store,{area,bases:result,scheme,baseRid:team.rid})){
        if(used.has(row.itemId)||![6,7,8,11,45,47,48,53,56].includes(typeOf(row.master)))continue;
        const slots=team.slots.slice();slots[index]=draftSlot(row,old,index);
        const replacement={...team,slots,range:null,api_distance:null};
        const after=targets.map(node=>scoreSquadron(store,replacement,node));
        if(after.some((value,i)=>!value||value.score+1e-9<before[i].score))continue;
        const gain=after.reduce((sum,value,i)=>sum+value.score-before[i].score,0);
        if(gain<=bestGain)continue;
        const candidate=result.map(base=>base===team?replacement:base);
        if(!validatePlan(store,{area,bases:candidate,scheme}).valid)continue;
        best=candidate;bestGain=gain;
      }
      if(best){result=best;team=result.find(base=>base.areaId===original.areaId&&base.rid===original.rid);}
    }
  }
  return result;
}
// Keep the search bounded independently of how many duplicate aircraft a
// veteran account owns. Diversity by category prevents fighters from evicting
// reconnaissance or bombers before a complete fit is evaluated.
function shortlist(rows,target,oldIds,score=itemScore){
  const distance=row=>Number(row.master.api_distance),valid=rows.filter(row=>Number.isFinite(distance(row))&&distance(row)>0&&distance(row)>=target.radius-3);
  const ranked=valid.slice().sort((a,b)=>score(b,target)-score(a,target)||a.itemId-b.itemId);
  const attackers=ranked.filter(r=>SURFACE_TYPES.has(typeOf(r.master))),
    escorts=ranked.filter(r=>[6,45,48,56].includes(typeOf(r.master))),
    scouts=ranked.filter(r=>RECON_TYPES.has(typeOf(r.master))),
    asw=ranked.filter(r=>ASW_TYPES.has(typeOf(r.master))&&Number(r.master.api_tais)>=7),
    original=ranked.filter(r=>oldIds.has(r.itemId));
  const picked=new Map(),add=(items,limit)=>{for(const row of items.slice(0,limit))picked.set(row.itemId,row);};
  // A fighter's short range can dominate a naive score ranking and evict all
  // aircraft able to reach Boss. Keep independent long-range attack/escort
  // candidates before allowing short-range + reconnaissance combinations.
  add(original,4);
  if(target.kind!=='asw')add(attackers.filter(row=>typeOf(row.master)===57&&jets.baseSpec(row.masterId,57)),4);
  add(attackers.filter(row=>distance(row)>=target.radius),8);
  add(escorts.filter(row=>distance(row)>=target.radius),8);
  add(asw.filter(row=>distance(row)>=target.radius),5);
  // A mixed Boss may need several dedicated patrol aircraft. High surface
  // scores on carrier aircraft otherwise fill the generic ASW shortlist and
  // hide available Tokai before the mixed fits are ever considered.
  if(target.mixedAsw){
    add(asw.filter(row=>distance(row)>=target.radius&&[47,53].includes(typeOf(row.master))),4);
    add(attackers.filter(row=>distance(row)>=target.radius&&[47,53].includes(typeOf(row.master))&&
      attackScore(row,target)>0),4);
  }
  add(scouts,5);
  add(attackers,3);add(escorts,3);add(asw,3);
  const result=[...picked.values()];
  return result;
}
function candidateFor(store,base,target,available,lockedSlots,requiredTargets=[],shape=null,search={}){
  // The same squadron can occur on several routes, or after a change to a
  // different team. Inventory is rebuilt first. Never reuse a fit across
  // live readings or across different reservations in the same snapshot.
  const build=()=>{
    // A family of escort/recon/strike shapes has identical reservations,
    // rankings and range checks. Prepare it lazily after a snapshot miss.
    search.inputs??=prepareSquadron(store,base,target,available,lockedSlots,requiredTargets);
    return search.inputs&&fitSquadron(store,base,target,requiredTargets,shape,search.inputs);
  };
  if(!hasEquipmentIndexCache(store))return build();
  const key=JSON.stringify([base,target.area,target.id,requiredTargets.map(t=>t.id),lockedSlots,shape,available.map(r=>r.itemId)]);
  const fit=snapshotMemo(store,'base.squadronFit',key,build);
  return fit&&structuredClone(fit);
}
function prepareSquadron(store,base,target,available,lockedSlots,requiredTargets){
  const sortCandidate=createBaseSorter(store,lockedSlots);
  const locked=new Set((lockedSlots||[]).filter(s=>Number(s.rid)===Number(base.rid)).map(s=>Number(s.slotId)));
  const input=Array.isArray(base.slots)?base.slots:[];if(input.length!==4||input.some(slot=>slot?.itemId==null))return null;
  const fixed=input.map((s,i)=>!!s?.locked||locked.has(Number(s?.slotId??i+1)));
  const initiallyUsed=new Set(input.filter((s,i)=>fixed[i]&&validId(s?.itemId)).map(s=>Number(s.itemId)));
  if(initiallyUsed.size!==input.filter((s,i)=>fixed[i]&&validId(s?.itemId)).length)return null;
  const scores=new Map(),score=(row,node)=>{
    let values=scores.get(row.itemId);if(!values){values=new Map();scores.set(row.itemId,values);}
    if(!values.has(node))values.set(node,itemScore(row,node));return values.get(node);
  };
  const oldIds=new Set(input.map(s=>Number(s.itemId)).filter(validId)),targets=[target,...requiredTargets],
    pool=[...new Map(targets.flatMap(node=>shortlist(available,node,oldIds,score)).map(row=>[row.itemId,row])).values()];
  const bestScore=new Map(pool.map(row=>[row.itemId,Math.max(...targets.map(node=>score(row,node)))]));
  const categories=new Map(),needed=Math.max(...targets.map(node=>node.radius));
  for(const id of new Set([...oldIds,...pool.map(row=>row.itemId)])){
    const item=store?.info?.equips?.[id],master=store?.const?.$equips?.[item?.api_slotitem_id],type=typeOf(master);
    const attack=!!master&&attackScore({master,item},target)>0;
    // A range exemption can make a short-range strike self-sufficient.
    // Keep it out of the recon-dependent lane, including on split sorties.
    const required=Math.max(...targets.map(node=>land.requiredRadius(node.area,node.id,
      [{masterId:item?.api_slotitem_id,count:1}],node.radius)));
    categories.set(id,{required,fighter:[6,45,48,56].includes(type),recon:RECON_TYPES.has(type),asw:ASW_TYPES.has(type)&&Number(master?.api_tais)>=7,
      landAsw:[47,53].includes(type)&&Number(master?.api_tais)>=7,
      attack,jet:type===57,landAttack:attack&&[47,53].includes(type),distance:Number(master?.api_distance)});
  }
  const drafts=input.map((old,i)=>pool.map(row=>draftSlot(row,old,i)));
  return {input,fixed,initiallyUsed,pool,drafts,targets,categories,needed,bestScore,sortCandidate,
    allowed:new Set(available.map(row=>row.itemId)),evaluationCache:new Map()};
}
function fitSquadron(store,base,target,requiredTargets,shape,prepared){
  const {input,fixed,initiallyUsed,pool,drafts,targets,categories,needed,bestScore,sortCandidate,allowed,evaluationCache}=prepared;
  const requirements=shape&&Object.entries(shape);
  const countsFor=slots=>{
    const counts={fighter:0,recon:0,attack:0,landAttack:0,asw:0,landAsw:0,jet:0};
    for(const slot of slots){const c=categories.get(Number(slot.itemId));if(c)for(const key of Object.keys(counts))if(c[key])counts[key]++;}
    return counts;
  };
  const fitsShape=(counts,extra,remaining)=>{
    if(!requirements)return true;
    for(const [key,wanted] of requirements){
      const count=counts[key]+(extra?.[key]?1:0);
      if(count>wanted||count+remaining<wanted)return false;
    }
    return true;
  };
  let beams=[{slots:[],rough:0}];
  for(let i=0;i<4;i++){
    const old=input[i];if(fixed[i]){beams=beams.map(b=>({...b,slots:b.slots.concat({...old,locked:true})}));continue;}
    let next=[];for(const beam of beams){
      // Reject impossible shapes before allocating a new slot array and Set.
      const counts=shape&&countsFor(beam.slots);
      if(fitsShape(counts,null,3-i))next.push({slots:beam.slots.concat(emptySlot(old,i)),rough:beam.rough});
      for(let j=0;j<pool.length;j++){
        const row=pool[j];
        if(initiallyUsed.has(row.itemId)||beam.slots.some(s=>s.itemId===row.itemId))continue;
        if(shape&&!fitsShape(counts,categories.get(row.itemId),3-i))continue;
        next.push({slots:beam.slots.concat(drafts[i][j]),rough:beam.rough+bestScore.get(row.itemId)});
      }
    }
    next.sort((a,b)=>b.rough-a.rough);
    // Preserve materially different fighter/recon/ASW structures; retaining
    // only the highest attack totals would prune every useful escort fighter.
    const direct=new Map(),extended=new Map();
    for(const beam of next){
      let fighters=0,recon=0,asw=0,landAsw=0,attack=0,landAttack=0,jetCount=0,required=needed,distance=Infinity;
      for(const slot of beam.slots){const category=categories.get(Number(slot.itemId));
        if(category?.fighter)fighters++;if(category?.recon)recon++;if(category?.asw)asw++;if(category?.attack)attack++;
        if(category?.landAsw)landAsw++;if(category?.landAttack)landAttack++;
        if(category?.jet)jetCount++;
        if(category){
          distance=Math.min(distance,category.distance);
          required=Math.min(required,category.required);
        }}
      // Reserve half the beam for aircraft that can reach without extension.
      // Otherwise dozens of stronger short-range interceptors crowd out every
      // feasible Boss combination before range is checked.
      const lane=distance>=required?direct:extended,key=`${fighters}:${recon}:${asw}:${attack}:${landAsw}:${landAttack}:${jetCount}`;
      let group=lane.get(key);if(!group){group={rows:[],seen:new Set()};lane.set(key,group);}
      // Slot permutations of the same aircraft should not occupy all four
      // places for a composition before scouts or other aircraft can compete.
      if(group.rows.length>=4)continue;
      const signature=beam.slots.map(slot=>Number(slot.itemId)||0).sort((a,b)=>a-b).join(',');
      if(group.seen.has(signature))continue;
      group.seen.add(signature);group.rows.push(beam);
    }
    // Admit each distinct composition before spending the remaining bounded
    // beam on close alternatives. Raw attack scores alone underprice scouts.
    const take=groups=>{const rows=[];for(let rank=0;rank<4&&rows.length<30;rank++)
      for(const group of groups.values())if(group.rows[rank]&&rows.length<30)rows.push(group.rows[rank]);return rows;};
    beams=take(direct).concat(take(extended));
  }
  let best=null;const mixed=[];
  // Also compare the exact original outfit: missing range data can still be
  // verified with the observed base range, but never after a modification.
  const original={...base,slots:input.map(slot=>({...slot}))};
  for(const slots of [original.slots,...beams.map(b=>b.slots)]){
    if(shape&&!fitsShape(countsFor(slots),null,0))continue;
    if(new Set(slots.filter(s=>validId(s.itemId)).map(s=>Number(s.itemId))).size!==slots.filter(s=>validId(s.itemId)).length)continue;
    if(slots.some(s=>validId(s.itemId)&&!allowed.has(Number(s.itemId))))continue;
    const changed=slots.some((slot,i)=>Number(slot.itemId)!==Number(input[i].itemId));
    const candidate=sortCandidate([{...base,slots,...(changed?{range:null,api_distance:null}:{})}])[0];
    const cacheKey=JSON.stringify(candidate);
    let evaluated=evaluationCache.get(cacheKey);
    if(evaluated===undefined){
      evaluated=scoreSquadron(store,candidate,target,requiredTargets);
      evaluationCache.set(cacheKey,evaluated);
    }
    if(!evaluated)continue;
    const adjustments=candidate.slots.filter((s,i)=>Number(s.itemId)!==Number(input[i].itemId)).length;
    const score=evaluated.score<0?evaluated.score:evaluated.score-adjustments*0.01;
    const entry={base:candidate,score,reading:evaluated.reading};
    if(!best||score>best.score)best=entry;
    if(evaluated.reading.slots.some(slot=>surfaceAttack(slot,target)))mixed.push(entry);
  }
  // The surface score already accounts for losses. Never forbid a higher
  // output strike simply because an escort-only fit crosses a state border.
  if(targets.every(node=>node.strike))return best;
  // Other mission types retain their existing minimum escort preference.
  const combatTargets=targets.filter(node=>node.kind!=='asw');
  if(best&&target.kind!=='asw'&&combatTargets.length&&
      combatTargets.every(node=>positive(node.baseEnemyAir))){
    const avoidLoss=combatTargets.filter(node=>node.baseEnemyAir>0&&
      land.stateFor(best.reading.airPower.min,node.baseEnemyAir)!=='loss');
    const usable=mixed.filter(entry=>avoidLoss.every(node=>
      land.stateFor(entry.reading.airPower.min,node.baseEnemyAir)!=='loss'));
    if(usable.length){
      // 7-4's surface flagship must be sunk for every gauge step. A single
      // attack plane beside three fighters is a poor baseline for the later
      // fleet-specific comparison when a stronger strike fit is available.
      const strikes=target.area==='7-4'&&target.boss?usable.filter(entry=>
        entry.reading.slots.filter(slot=>surfaceAttack(slot,target)).length>=2):[];
      best=(strikes.length?strikes:usable).reduce((a,b)=>a.score>=b.score?a:b);
    }
  }
  return best;
}
// Defense is a separate hypothetical assignment; never relabel an idle or
// manually locked squadron as useful unless it actually has a ready fighter.
// Existing in-transit aircraft cannot be moved by this planning operation.
function defenseCandidate(store,base,available,lockedSlots){
  const input=base.slots;if(!Array.isArray(input)||input.length!==4||input.some(s=>s?.itemId==null))return null;
  const fixed=new Set((lockedSlots||[]).filter(s=>Number(s.rid)===Number(base.rid)).map(s=>Number(s.slotId)));
  if(input.some(s=>validId(s.itemId)&&!s.planned&&Number(s.state)!==1))return null;
  const score=row=>{
    const master=row.master,type=typeOf(master);
    if(![6,45,48,56].includes(type))return 0;
    return Math.max(0,Number(master.api_tyku)||0)+(type===48?Math.max(0,Number(master.api_houk)||0)+2*Math.max(0,Number(master.api_houm)||0):0)+
      (Number(row.item.api_level)||0)*.2+(Number(row.item.api_alv)||0)*.1;
  };
  const pool=available.filter(row=>score(row)>0).sort((a,b)=>score(b)-score(a)||a.itemId-b.itemId);
  const used=new Set(input.filter(s=>s.locked||fixed.has(s.slotId)).map(s=>Number(s.itemId)).filter(validId)),slots=[];
  let total=0,ready=0;
  for(let index=0;index<input.length;index++){
    const old=input[index];
    if(old.locked||fixed.has(old.slotId)){
      slots.push({...old});const row=available.find(r=>r.itemId===Number(old.itemId));
      if(row&&score(row)>0){total+=score(row);ready++;}continue;
    }
    const row=pool.find(candidate=>!used.has(candidate.itemId));
    if(!row){slots.push(emptySlot(old,index));continue;}
    used.add(row.itemId);slots.push(draftSlot(row,old,index));total+=score(row);ready++;
  }
  return ready?{base:sortBases(store,[{...base,slots,mode:2,modePlanned:true,targets:[]}],lockedSlots)[0],score:total,ready}:null;
}
// Validate a hypothetical plan against the latest live snapshot.  In
// particular, planned equipment is not assumed to have been deployed yet;
// this establishes safe ownership and model inputs, not execution readiness.
function validatePlan(store,{area,bases,scheme}={}){
  const issues=[],map=mapFor(area);
  if(!map)return {valid:false,issues:['该海域没有已确认的基地航空队资料']};
  if(!Array.isArray(bases))return {valid:false,issues:['基地航空队方案资料不足']};
  if(!scheme||!Array.isArray(scheme.ships))issues.push('舰队编成资料不足');
  if(!Array.isArray(store?.info?.airbase))issues.push('基地航空队资料尚未完整同步');
  if(!store?.info?.equips||!store?.const?.$equips||!store?.info?.ships)issues.push('装备或舰娘资料尚未完整同步');
  const owned=store?.info?.equips||{},masters=store?.const?.$equips||{};
  const observedEquipment=observedShipItems(store);
  const occupiedShips=plannedShipItems(scheme);
  const {observedBases,observedItems,relocating}=observedAirbases(store);
  const crossCounts=new Map();
  for(const base of bases)for(const slot of Array.isArray(base?.slots)?base.slots:[]){
    const source=(observedItems.get(Number(slot?.itemId))||[])[0];
    if(source&&source.areaId===Number(base.areaId)&&source.rid!==Number(base.rid)){
      const key=`${source.areaId}:${source.rid}:${Number(base.rid)}`;
      crossCounts.set(key,(crossCounts.get(key)||0)+1);
    }
  }
  for(const [key,count] of crossCounts){
    const [areaId,from,to]=key.split(':');
    if((crossCounts.get(`${areaId}:${to}:${from}`)||0)!==count){issues.push('跨队换装须与同海域已就绪飞机直接交换');break;}
  }
  const claims=new Map();
  for(const b of bases)for(const slot of Array.isArray(b?.slots)?b.slots:[])if(validId(slot?.itemId)){
    const id=Number(slot.itemId),items=claims.get(id)||[];
    items.push({active:Array.isArray(b.targets)&&b.targets.some(Boolean)});claims.set(id,items);
  }
  for(const entries of claims.values())if(entries.length>1&&entries.some(entry=>entry.active))issues.push('出击航空队装备与其他基地槽重复');
  const seenBases=new Set();let dispatched=0;
  for(const base of bases){
    // Idle bases do not participate in this forecast. Their declared plane
    // IDs are still checked above for conflicts with an active squadron.
    if(!Array.isArray(base?.targets)||!base.targets.some(Boolean))continue;
    const areaId=Number(base?.areaId),rid=Number(base?.rid),key=`${areaId}:${rid}`,name=`第 ${rid} 航空队`;
    if(areaId!==map.baseAreaId||!Number.isSafeInteger(rid)||rid<=0){issues.push('基地航空队区域或编号无效');continue;}
    if(seenBases.has(key)){issues.push(`${name}在方案中重复`);continue;}seenBases.add(key);
    const actualGroup=observedBases.get(key)||[],actual=actualGroup.length===1?actualGroup[0]:null;
    if(!actual||!Array.isArray(actual.api_plane_info)){issues.push(`${name}当前资料不足`);continue;}
    const distance=value=>positive(value)?value:positive(value?.api_base)&&positive(value?.api_bonus)?value.api_base+value.api_bonus:null;
    if(!base.slots?.some(slot=>slot?.planned)&&(base.range!=null||base.api_distance!=null)){
      const plannedRange=distance(base.range??base.api_distance),actualRange=distance(actual.api_distance);
      if(plannedRange===null||actualRange===null||plannedRange!==actualRange)issues.push(`${name}当前航程资料已变化或待确认`);
    }
    const targets=base.targets;
    if(!Array.isArray(targets)||targets.length>2||targets.some(node=>typeof node!=='string')){issues.push(`${name}攻击波次资料不足`);continue;}
    const targetNodes=targets.filter(Boolean);if(targetNodes.length)dispatched++;
    const observedSlots=new Map(actual.api_plane_info.map(s=>[Number(s.api_squadron_id),s])),seenSlots=new Set();
    if(!Array.isArray(base.slots)||base.slots.length!==4){issues.push(`${name}飞机槽资料不足`);continue;}
    for(let index=0;index<base.slots.length;index++){
      const slot=base.slots[index],slotId=Number(slot?.slotId),id=slot?.itemId;
      if(!Number.isInteger(slotId)||slotId<1||slotId>4||seenSlots.has(slotId)){issues.push(`${name}槽位编号无效或重复`);continue;}
      seenSlots.add(slotId);const observed=observedSlots.get(slotId),prefix=`${name}第 ${slotId} 槽`;
      if(!observed||observed.api_slotid==null||id==null||!Number.isSafeInteger(Number(id))||Number(id)<0){issues.push(`${prefix}当前装备资料不足`);continue;}
      const instanceId=Number(id),sources=observedItems.get(instanceId)||[],source=sources[0];
      if(!slot.planned){
        if(Number(observed.api_slotid)!==instanceId){issues.push(`${prefix}装备已变化`);continue;}
        if(instanceId&&(!Number.isInteger(slot.count)||!Number.isInteger(Number(observed.api_count))||slot.count!==Number(observed.api_count)||
          slot.maxCount!=null&&Number(slot.maxCount)!==Number(observed.api_max_count)||
          slot.state!=null&&Number(slot.state)!==Number(observed.api_state)))issues.push(`${prefix}飞机数量或状态已变化`);
      }
      if(!instanceId)continue;
      const item=owned[instanceId],master=masters[item?.api_slotitem_id];
      if(!item||!master){issues.push(`${prefix}装备实例或机型资料不足`);continue;}
      if(!eligiblePlane(master)){issues.push(`${prefix}不是可用飞机类型`);continue;}
      if(relocating.has(instanceId))issues.push(`${prefix}飞机转场中`);
      if(observedEquipment.has(instanceId)||occupiedShips.has(instanceId))issues.push(`${prefix}装备被舰队占用`);
      if(!sources.length&&store?.airbaseSync?.complete!==true)issues.push(`${prefix}装备归属尚未完整同步`);
      if(sources.length>1)issues.push(`${prefix}当前基地装备归属存在冲突`);
      if(sources.some(source=>source.areaId!==areaId))issues.push(`${prefix}装备由其他海域基地占用`);
      if(source&&source.areaId===areaId&&source.rid!==rid){
        const other=bases.find(row=>Number(row.areaId)===areaId&&Number(row.rid)===source.rid);
        const returned=other?.slots?.find(row=>(observedItems.get(Number(row.itemId))||[])
          .some(origin=>origin.areaId===areaId&&origin.rid===rid&&Number(origin.slot.api_state)===1));
        // Within one airbase group the game permits an occupied-slot swap.
        // The exchange can precede subsequent reordering within either team;
        // the balanced cross-team counts above still require a return plane.
        if(Number(source.slot.api_state)!==1||!returned)
          issues.push(`${prefix}跨队换装须与同海域已就绪飞机直接交换`);
      }
      if(slot.planned&&source&&(Number(source.slot.api_state)!==1||!positive(source.slot.api_count)||source.slot.api_count===0&&!slot.assumeResupply))
        issues.push(`${prefix}来源飞机尚未就绪`);
      if(targetNodes.length&&(!Number.isInteger(slot.count)||slot.count<0||slot.count===0&&!slot.assumeResupply||!Number.isInteger(slot.maxCount)||slot.maxCount<=0||slot.count>slot.maxCount))
        issues.push(`${prefix}飞机搭载数不足或未知`);
      if(targetNodes.length&&!slot.planned&&Number(observed.api_state)!==1)issues.push(`${prefix}飞机尚未就绪`);
    }
    if(targetNodes.length){
      const reading=land.inspectSquadron(store,base);
      if(reading.range===null||reading.airPower===null)issues.push(`${name}航程或制空资料待确认`);
      for(const target of targetNodes){const radius=land.requiredRadius(area,target,reading.slots);
        if(radius===null)issues.push(`${name}的 ${target} 点航程资料待确认`);
        else if(reading.range!==null&&reading.range<radius)issues.push(`${name}无法抵达 ${target} 点`);
        // Validation runs for every fit. Only the node kind and range are
        // required here, not another scan of enemy equipment or formations.
        if(radius===null||!sortieKinds.has(routeData.getEncounter(area).nodes?.[target]?.kind))
          issues.push(`${name}的 ${target} 点无法确认可发生基地攻击`);
      }
    }
  }
  if(dispatched>map.maxSortieSquadrons)issues.push(`指定 ${dispatched} 队出击，超过海域上限 ${map.maxSortieSquadrons} 队`);
  const uniqueIssues=unique(issues);return {valid:uniqueIssues.length===0,issues:uniqueIssues};
}
// Reuse only the observed inventory inside an immutable recommendation job.
// Every proposed fleet still has its own reservations, including extra slots.
function observedShipItems(store){
  return snapshotMemo(store,'base.observedShipItems',null,()=>new Set(
    Object.values(store?.info?.ships||{}).flatMap(s=>[...(s?.api_slot||[]),s?.api_slot_ex]).map(Number).filter(validId)));
}
function plannedShipItems(scheme){
  const items=new Set();
  for(const ship of scheme?.ships||[])for(const id of [...(ship?.slots||[]),ship?.ex])if(validId(id))items.add(Number(id));
  return items;
}
function recommendLandBases(store,args={}){
  if(!hasEquipmentIndexCache(store))return buildLandBases(store,args);
  // The fleet affects this equipment search only by occupying eligible planes.
  // Planes already observed on any ship are unavailable to every candidate.
  const occupied=observedShipItems(store);
  const extra=new Set();
  for(const ship of args.scheme?.ships||[])for(const id of [...(ship.slots||[]),ship.ex].map(Number)){
    const master=store.const?.$equips?.[store.info?.equips?.[id]?.api_slotitem_id];
    if(validId(id)&&!occupied.has(id)&&eligiblePlane(master))extra.add(id);
  }
  const key=JSON.stringify([args.area,args.routeNodes,args.bases,args.lockedSlots||[],!!args.useTemplates,[...extra].sort((a,b)=>a-b)]);
  const result=snapshotMemo(store,'base.recommendation',key,()=>buildLandBases(store,args));
  return structuredClone(result);
}
// Never reserve a fighter instead of the last reachable attacker for an
// empty second strike team. Do not withhold planes for a locked idle team.
function reserveForPartner(store,available,base,partner,ordered,lockedSlots){
  if(!partner)return available;
  const held=(team,slot)=>slot.locked||lockedSlots.some(lock=>Number(lock.rid)===Number(team.rid)&&Number(lock.slotId)===Number(slot.slotId));
  if(!partner.slots.some(slot=>!held(partner,slot)))return available;
  const lockedIds=new Set(base.slots.filter(slot=>held(base,slot)).map(slot=>Number(slot.itemId)));
  const stock=available.filter(row=>row.source==='stock'&&!lockedIds.has(row.itemId));
  if(!stock.length)return available;
  const objective=ordered[0],targets=team=>team.targetsLocked?
    unique(team.targets.filter(Boolean)).map(id=>ordered.find(n=>n.id===id)):[objective];
  const own=targets(base),other=targets(partner);
  let pool=stock.filter(row=>[6,7,8,11,45,47,48,53,56].includes(typeOf(row.master))&&
    ordered.some(node=>Number(row.master.api_distance)>=node.radius));
  if([...own,...other].every(node=>node?.strike)){
    const reaches=(row,nodes)=>nodes.every(node=>Number(row.master.api_distance)>=node.radius&&attackScore(row,node)>0);
    if(partner.slots.some(slot=>{
      const item=store.info.equips[slot.itemId],master=store.const.$equips[item?.api_slotitem_id];
      return master&&reaches({item,master},other);
    }))return available;
    // An earlier draft may still be using warehouse stock. Keep a distinct
    // attacker for each team's own range, including locked split targets.
    const ownAttacks=available.filter(row=>reaches(row,own));
    const shareable=pool.filter(row=>reaches(row,other)&&(ownAttacks.length!==1||row!==ownAttacks[0]));
    if(shareable.length)pool=shareable;
    else if(stock.length>1&&!partner.slots.some(slot=>validId(slot.itemId)))pool=pool.filter(row=>!reaches(row,own));
    else return available;
  }else if(stock.length<2)return available;
  const reserved=pool.sort((a,b)=>itemScore(a,objective)-itemScore(b,objective)||a.itemId-b.itemId)[0];
  return reserved?available.filter(row=>row!==reserved):available;
}
// Pick a single valid representative for each role pattern. A locked layout
// or sparse inventory can still use the existing constrained fitter.
function templateFits(store,base,target,available,lockedSlots,required){
  if(base.slots?.length!==4||base.slots.some(s=>s?.itemId==null||s.locked)||
    lockedSlots.some(s=>Number(s.rid)===Number(base.rid)))return [];
  const sort=createBaseSorter(store),fits=[];
  for(const options of templates.candidates(store,available,base,[target,...required])){
    let best=null;
    for(const {rows,fallback} of options){
      const slots=rows.map((row,i)=>draftSlot(row,base.slots[i],i));
      const candidate=sort([{...base,range:null,api_distance:null,slots}])[0];
      const scored=scoreSquadron(store,candidate,target,required);
      if(!scored||!Number.isFinite(scored.score))continue;
      if(!best||fallback<best.fallback||fallback===best.fallback&&scored.score>best.score)
        best={...scored,base:candidate,fallback};
    }
    if(best)fits.push(best);
  }
  return fits.sort((a,b)=>b.score-a.score||a.fallback-b.fallback);
}
function buildLandBases(store,{area,routeNodes,scheme,bases,lockedSlots=[],useTemplates=false}={}){
  const map=mapFor(area);if(!map)return {status:'unavailable',bases:[],warnings:['此海域没有已知可用的基地航空队']};
  const draft=Array.isArray(bases)?bases:sourceBases(store,area);
  if(!draft.length)return {status:store?.airbaseSync?.complete?'unavailable':'unknown',bases:[],warnings:[store?.airbaseSync?.complete?'基地航空队未解锁':'基地航空队资料尚未同步']};
  const nodes=nodesFor(area,routeNodes,store);if(!nodes.length)return {status:'unknown',bases:draft,warnings:['所选路线没有可确认半径的基地攻击节点']};
  const resupply=require('./land_base_economy').resupplyReference;
  const result=draft.map(base=>resupply({...base,slots:(base.slots||[]).map(slot=>({...slot})),targets:[...(base.targets||[])]}));
  const remaining=result.filter(base=>Number(base.areaId)===map.baseAreaId),warnings=[],used=new Set(),chosen=new Set();
  const ordered=nodes.slice().sort((a,b)=>b.priority-a.priority||a.index-b.index);
  const mapInfo=store?.info?.maps?.[Number(area.replace('-',''))],defeated=mapInfo?.api_defeat_count,required=mapInfo?.api_required_defeat_count;
  const raidNotStarted=Number(mapInfo?.api_gauge_type)===1&&Number.isInteger(required)&&required>0&&
    Number.isInteger(defeated)&&defeated>=0&&defeated<=required&&Number.isInteger(map.baseRaid?.startAfterBossKills)&&defeated<map.baseRaid.startAfterBossKills;
  const cleared=encounterStage(store,area)==='after';
  // Prepare the spare squadron for the map's potential base raids even when
  // the current gauge has not reached them yet. The player can keep this
  // configuration as progress advances, without changing either sortie team.
  const defensePlanEnabled=!!map.baseRaid?.possible;
  // On maps with a spare squadron, reserve its conventional numbered slot
  // for defense. A locked or unavailable squadron is never invented.
  const defenseRid=map.maxSortieSquadrons+1;
  const defenseAvailable=defensePlanEnabled&&remaining.some(base=>Number(base.rid)===defenseRid&&!base.targetsLocked&&!base.modeLocked);
  if(store?.airbaseSync?.complete!==true)warnings.push('基地库存资料尚未完整同步，未借用仓库飞机');
  if(!remaining.length)warnings.push('当前海域没有可用的基地航空队');
  // Short-ranged interceptors are particularly useful defending the base;
  // retain them for that role only if there are also enough separate aircraft
  // that can reach a useful sortie target. Existing/manual slots stay reserved.
  const defenseReserve=new Set();
  if(defenseAvailable&&remaining.length>map.maxSortieSquadrons&&ordered.some(node=>node.boss)){
    const pool=inventory(store,{area,bases:result,scheme,baseRid:remaining[0].rid}).filter(row=>row.source==='stock');
    // A stock aircraft already claimed by an existing draft belongs to that
    // squadron until the draft actually releases it. Reserving it for defense
    // while also keeping the old claim makes it inaccessible to both sides and
    // can silently destroy an otherwise reachable Boss assignment.
    const boss=ordered.find(node=>node.boss),assignedIds=new Set(result.flatMap(base=>(base.slots||[])
      .map(slot=>slot.itemId).filter(validId)));
    const short=pool.filter(row=>[6,45,48,56].includes(typeOf(row.master))&&Number(row.master.api_distance)>0&&
      Number(row.master.api_distance)<boss.radius&&!assignedIds.has(row.itemId));
    const sortie=pool.filter(row=>!short.includes(row)&&[6,7,8,11,45,47,48,53,56].includes(typeOf(row.master))&&Number(row.master.api_distance)>=boss.radius);
    if(sortie.length>=2)for(const row of short.sort((a,b)=>Number(b.master.api_tyku||0)-Number(a.master.api_tyku||0)).slice(0,4))defenseReserve.add(row.itemId);
  }
  const lockedDispatch=remaining.filter(base=>base.targetsLocked&&base.targets?.some(Boolean));
  if(lockedDispatch.length>map.maxSortieSquadrons)
    return {status:'partial',bases:result,warnings:[...warnings,`手动指定了 ${lockedDispatch.length} 队，超过海域可出击上限 ${map.maxSortieSquadrons} 队`]};
  for(let turn=0;turn<map.maxSortieSquadrons&&remaining.length;turn++){
    const proposals=[];
    for(const base of remaining){
      if(base.modeLocked&&base.mode!==1)continue;
      let available=inventory(store,{area,bases:result,scheme,baseRid:base.rid}).filter(row=>!used.has(row.itemId)&&!defenseReserve.has(row.itemId));
      const lockedTargets=base.targetsLocked&&Array.isArray(base.targets)?base.targets.slice(0,2):null;
      const specified=lockedTargets?lockedTargets.filter(id=>typeof id==='string'&&id!==''):[],
        explicit=specified.filter(id=>nodes.some(node=>node.id===id));
      if(lockedTargets&&!specified.length)continue; // Explicitly undispatched.
      if(lockedTargets&&explicit.length!==specified.length){warnings.push(`第 ${base.rid} 航空队指定的节点不在所选路线，未更改目标`);continue;}
      // Leave an eligible aircraft for the second team on sparse inventories.
      // Only stock may be reserved: existing aircraft on another base remain
      // unavailable and no manually locked slot may be silently displaced.
      if(turn===0&&map.maxSortieSquadrons>1&&remaining.length>1){
        const partner=remaining.find(other=>other!==base&&(!other.modeLocked||other.mode===1)&&
          (!other.targetsLocked||other.targets?.some(Boolean))&&(Number(other.rid)!==defenseRid||!defenseAvailable));
        available=reserveForPartner(store,available,base,partner,ordered,lockedSlots||[]);
      }
      let best=null;
      // Air-raid targets can be attacked in-game, but our present forecast
      // lacks their enemy armor/AA detail. Keep them manually selectable; do
      // not auto-divert a squadron based on an incomplete simulation.
      for(const target of explicit.length?[nodes.find(node=>node.id===explicit[0])]:ordered.filter(node=>node.kind!=='aerialRaid')){
        const required=unique(explicit).filter(id=>id!==target.id).map(id=>nodes.find(node=>node.id===id));
        const search={};
        const fixed=useTemplates&&templateFits(store,base,target,available,lockedSlots,required)[0];
        let fit=fixed||candidateFor(store,base,target,available,lockedSlots,required,null,search);if(!fit)continue;
        if(!fixed&&target.area==='7-4'&&target.boss){
          // Reserve an offensive baseline even when the generic bounded beam
          // is crowded by very strong fighters. The fleet-specific combat
          // selector still compares it with other legal shapes afterwards.
          const shapes=[{landAttack:4,attack:4,fighter:0,recon:0},
            {landAttack:3,attack:3,fighter:1,recon:0},{landAttack:3,attack:3,fighter:0,recon:1},
            {landAttack:2,attack:2,fighter:2,recon:0},{landAttack:2,attack:2,fighter:1,recon:1}];
          const strikeFits=shapes.map(shape=>candidateFor(store,base,target,available,lockedSlots,required,shape,search)).filter(Boolean);
          if(strikeFits.length)fit=strikeFits.reduce((a,b)=>a.score>=b.score?a:b);
        }
        // Boss concentration is the baseline. A forward or ASW diversion is
        // considered later against actual fleet-specific combat scenarios;
        // high enemy air alone does not prove an air-raid node is worthwhile.
        const value=target.priority+fit.score;
        if(!best||value>best.value)best={...fit,target,value};
        // Targets are ordered by strategic priority. Once a reachable Boss
        // fit is found, lower-priority nodes are compared later by battle
        // assessment; repeatedly fitting each one is expensive and misleading.
        if(!lockedTargets&&target.boss)break;
      }
      if(!best){if(lockedTargets)warnings.push(`第 ${base.rid} 航空队未找到符合手动目标的可确认航程与飞机`);continue;}
      proposals.push({base,lockedTargets,best,priority:best.value+(lockedTargets?100000:0)+(base.mode===1?.001:0)});
    }
    if(!proposals.length)break;
    proposals.sort((a,b)=>Number(!!b.lockedTargets)-Number(!!a.lockedTargets)||
      Number(Number(a.base.rid)===defenseRid&&defenseAvailable)-Number(Number(b.base.rid)===defenseRid&&defenseAvailable)||
      b.priority-a.priority||a.base.rid-b.base.rid);
    const {base,lockedTargets,best}=proposals[0];remaining.splice(remaining.indexOf(base),1);chosen.add(base);
    Object.assign(base,best.base,{mode:1,modePlanned:true,targets:lockedTargets||[best.target.id,best.target.id]});
    for(const slot of base.slots)if(validId(slot.itemId))used.add(Number(slot.itemId));
    if(base.slots.some(slot=>slot.planned&&!slot.withinBase))warnings.push(`第 ${base.rid} 航空队换装后需完成转场和补给`);
    warnings.push(...best.reading.reasons);
  }
  for(const base of remaining)if(!base.targetsLocked&&!base.modeLocked)base.targets=[];
  warnings.push(...airWarnings(result,nodes));
  if(chosen.size<Math.min(map.maxSortieSquadrons,result.length)&&!remaining.every(base=>base.targetsLocked))
    warnings.push('未找到足够可确认出击的航空队；当前推荐不跨基地取机，其他基地的飞机可手动调配或转场');
  if(defensePlanEnabled){
    const defenders=[];
    for(const base of remaining){
      if(Number(base.rid)!==defenseRid||base.targetsLocked||base.modeLocked)continue;
      const available=inventory(store,{area,bases:result,scheme,baseRid:base.rid}).filter(row=>!used.has(row.itemId));
      const candidate=defenseCandidate(store,base,available,lockedSlots);
      if(candidate)defenders.push({original:base,planned:candidate});
    }
    defenders.sort((a,b)=>b.planned.score-a.planned.score||(b.original.mode===2)-(a.original.mode===2)||a.original.rid-b.original.rid);
    if(defenders.length){
      const {original,planned}=defenders[0];Object.assign(original,planned.base);
      if(raidNotStarted||cleared)warnings.push('当前血条阶段没有基地空袭，防空方案可供后续攻略使用');
      if(planned.ready<4)warnings.push(`防空航空队仅有 ${planned.ready} 槽可用战斗机`);
      if(planned.base.slots.some(slot=>slot.planned&&!slot.withinBase))warnings.push(`第 ${planned.base.rid} 航空队防空换装后需完成转场和补给`);
    }else if(defenseAvailable&&remaining.some(base=>Number(base.rid)===defenseRid&&!base.targetsLocked&&!base.modeLocked))
      warnings.push('未找到可确认就绪的防空战斗机');
  }
  return {status:chosen.size&&!warnings.length?'ready':warnings.length?'partial':'unknown',
    bases:planSortieModes(store,area,sortBases(store,result,lockedSlots)),warnings:unique(warnings)};
}
// Assign already-fitted aircraft from a bounded, fleet-specific reference.
// This does not run a new aircraft search or treat scenario counts as actual
// probabilities. The recorded route is one conservative reachable branch;
// nodes with missing or zero visits cannot be asserted safe or dangerous.
// Score the standard land-attack formations before spending any sortie
// simulations on them. The unconstrained fit still covers sparse inventories.
const strikeShapes=[{landAttack:3,attack:3,fighter:1,recon:0},{landAttack:3,attack:3,fighter:0,recon:1},
  {landAttack:4,attack:4,fighter:0,recon:0},{landAttack:2,attack:2,fighter:1,recon:1},
  {landAttack:2,attack:2,fighter:2,recon:0}];
function searchAlternatives(store,base,targets,available){
  const search={};
  const shapes=[null,...strikeShapes];
  // Include a mixed strike even when the unconstrained winner is all
  // land bombers. Keep the original shapes as independent competitors.
  const bombers=available.filter(r=>typeOf(r.master)===57&&jets.baseSpec(r.masterId,57));
  if(bombers.length){
    const variants=[{jet:1,landAttack:3,attack:4}];
    if(bombers.length>1)variants.push({jet:2,landAttack:2,attack:4});
    if(available.some(r=>RECON_TYPES.has(typeOf(r.master)))&&bombers.some(row=>targets.some(node=>
      Number(row.master.api_distance)<land.requiredRadius(node.area,node.id,[{masterId:row.masterId,count:1}],node.radius))))
      variants.push({jet:1,landAttack:2,attack:3,recon:1});
    shapes.splice(1,0,...variants);
  }
  if(targets.some(node=>node.mixedAsw))shapes.push(
    {landAttack:2,attack:2,asw:2,landAsw:2,fighter:0,recon:0},{landAttack:3,attack:3,asw:1,fighter:0,recon:0},
    {landAttack:2,attack:2,asw:1,fighter:1,recon:0},{landAttack:2,attack:2,asw:1,fighter:0,recon:1});
  return shapes.map(shape=>candidateFor(store,base,targets[0],available,[],targets.slice(1),shape,search)).filter(Boolean);
}
function aircraftAlternatives(store,{area,routeNodes,bases,scheme,screen=false,includeExchanges=true,useTemplates=false}={}){
  const map=mapFor(area);
  if(!map||!Array.isArray(bases)||!Array.isArray(routeNodes))return [];
  const nodes=nodesFor(area,routeNodes,store),byId=new Map(nodes.map(node=>[node.id,node]));
  // Compare en-route squadrons first, then Boss squadrons. Keep each base's
  // exact target waves, manual slot locks, and the other teams' equipment.
  const active=bases.filter(base=>base.targets?.some(Boolean)).slice().sort((a,b)=>
    Number(!a.targets.some(id=>id&&!map.bossNodes.includes(id)))-Number(!b.targets.some(id=>id&&!map.bossNodes.includes(id)))||a.rid-b.rid);
  const perBase=[];
  for(const base of active){
    if(!Array.isArray(base.slots)||base.slots.length!==4)continue;
    const targets=unique(base.targets.filter(Boolean)).map(id=>byId.get(id));
    if(!targets.length||targets.some(node=>!node)||targets.some(node=>node.kind==='aerialRaid'))continue;
    // A split sortie can cover an ASW node and a surface node. Optimize its
    // surface attack while still requiring an eligible ASW aircraft for the
    // other wave; a purely ASW team uses its existing specialized planner.
    targets.sort((a,b)=>Number(a.kind==='asw')-Number(b.kind==='asw'));
    if(targets[0].kind==='asw'&&!useTemplates)continue;
    const available=inventory(store,{area,bases,scheme,baseRid:base.rid});
    const fits=useTemplates?templateFits(store,base,targets[0],available,[],targets.slice(1)):
      searchAlternatives(store,base,targets,available);
    // Only 6-5 has two sortie teams. Keep the specialized mixed ASW and
    // installation searches intact. Preserve the full set for diagnostics.
    const shortlist=screen&&area==='6-5'&&targets.every(t=>!t.mixedAsw&&!t.ground&&t.kind!=='asw');
    if(shortlist)fits.sort((a,b)=>b.score-a.score);
    const current=JSON.stringify(base.slots.map(slot=>slot.itemId)),seen=new Set([current]),rows=[];
    const profiles=new Set(),reserve=[];
    for(const entry of fits){
      const signature=JSON.stringify(entry.base.slots.map(slot=>slot.itemId));if(seen.has(signature))continue;seen.add(signature);
      const candidate=sortBases(store,bases.map(row=>row===base?
        {...entry.base,slots:entry.base.slots.map(slot=>({...slot})),targets:base.targets.slice()}:row));
      if(!validatePlan(store,{area,bases:candidate,scheme}).valid)continue;
      // Keep both escorted and unescorted strikes in the small combat screen.
      // Deduplicate before filling the spare place with the next best score.
      if(shortlist&&targets.every(node=>node.strike)){
        const profile=entry.reading.slots.some(slot=>slot.type===57)?'jet':
          entry.reading.slots.some(slot=>[6,45,48,56].includes(slot.type))?'escort':'strike';
        if(profiles.has(profile)||!entry.reading.slots.some(slot=>surfaceAttack(slot,targets[0]))){reserve.push(candidate);continue;}
        profiles.add(profile);
      }
      rows.push(candidate);
      if(shortlist&&rows.length===3)break;
    }
    if(shortlist)rows.push(...reserve.slice(0,3-rows.length));
    if(rows.length)perBase.push(rows);
  }
  const result=[];
  for(let i=0;i<10;i++)for(const rows of perBase)if(rows[i])result.push(rows[i]);
  return includeExchanges?addExchanges(store,{area,bases,scheme,active,byId},result):result;
}
function addExchanges(store,{area,bases,scheme,active,byId},result){
  // Compare a bounded number of reciprocal occupied-slot swaps across the
  // same world's squadrons. Preserve held slots and never infer a move to an
  // empty slot. The actual game state must still match both instances.
  const observed=store?.info?.airbase||[],swaps=[],sortCandidate=createBaseSorter(store);
  // The draft may already reorder a team's aircraft. Identify the observed
  // source by instance, rather than requiring it to remain in the old slot.
  const liveSlot=(base,slot)=>observed.find(row=>Number(row.api_area_id)===Number(base.areaId)&&Number(row.api_rid)===Number(base.rid))
    ?.api_plane_info?.find(row=>Number(row.api_slotid)===Number(slot.itemId));
  for(const team of active){
    if(!Array.isArray(team.slots))continue;
    const [target,...required]=unique(team.targets.filter(Boolean)).map(id=>byId.get(id));
    if(!target||target.kind==='asw'||target.kind==='aerialRaid'||required.some(node=>!node))continue;
    const before=scoreSquadron(store,team,target,required);if(!before)continue;
    const choices=[],pairs=[];
    for(const other of bases){
      if(other===team||Number(other.areaId)!==Number(team.areaId)||!Array.isArray(other.slots))continue;
      for(const left of team.slots)for(const right of other.slots){
        if(left.locked||right.locked||!validId(left.itemId)||!validId(right.itemId))continue;
        const actualLeft=liveSlot(team,left),actualRight=liveSlot(other,right);
        if(Number(actualLeft?.api_slotid)!==Number(left.itemId)||Number(actualRight?.api_slotid)!==Number(right.itemId)||
          Number(actualLeft.api_state)!==1||Number(actualRight.api_state)!==1||
          Number(actualLeft.api_count)!==Number(left.count)||Number(actualRight.api_count)!==Number(right.count))continue;
        const row=slot=>{const item=store.info.equips[slot.itemId];return {item,master:store.const.$equips[item?.api_slotitem_id],source:'base'};};
        const old=row(left),incoming=row(right);if(!old.master||!incoming.master)continue;
        pairs.push({other,left,right,rough:itemScore(incoming,target)-itemScore(old,target)});
      }
    }
    pairs.sort((a,b)=>b.rough-a.rough);
    for(const {other,left,right} of pairs.slice(0,12)){
      const exchanged=(slot,plane)=>({...slot,itemId:plane.itemId,count:plane.count,maxCount:plane.maxCount,
        state:plane.state,planned:true,withinBase:true});
      const candidate=sortCandidate(bases.map(base=>base===team?{...base,range:null,slots:base.slots.map(slot=>slot===left?exchanged(slot,right):slot)}:
        base===other?{...base,range:null,slots:base.slots.map(slot=>slot===right?exchanged(slot,left):slot)}:base));
      const updated=candidate.find(base=>base.rid===team.rid),scored=scoreSquadron(store,updated,target,required);
      if(!scored||!validatePlan(store,{area,bases:candidate,scheme}).valid)continue;
      let gain=scored.score-before.score;
      // A fighter still counts as a valid suppression wave. Do not let that
      // hide the loss of the last bomber or of output on the donor's waves.
      if(target.strike&&before.score>=0&&scored.score<0)continue;
      const donorTargets=unique((other.targets||[]).filter(Boolean)).map(id=>byId.get(id));
      if(donorTargets.some(node=>!node))continue;
      if(donorTargets.length){
        const donor=candidate.find(base=>base.rid===other.rid),[first,...rest]=donorTargets;
        const was=scoreSquadron(store,other,first,rest),now=scoreSquadron(store,donor,first,rest);
        if(was&&!now)continue;
        if(was&&now&&target.strike&&donorTargets.every(node=>node.strike)){
          if(was.score>=0&&now.score<0)continue;
          gain+=now.score-was.score;
        }
      }
      // Base-raid defense is outside the route simulation.
      if(!other.targets?.some(Boolean)&&Number(other.mode)===2){
        const defense=require('../domain/combat/land_base_defense');
        const old=defense.defenseAirPower(store,other).airPower,newValue=defense.defenseAirPower(store,candidate.find(base=>base.rid===other.rid)).airPower;
        if(!old||!newValue||newValue.min<old.min)continue;
      }
      choices.push({candidate,score:gain,standby:!other.targets?.some(Boolean)&&Number(other.mode)!==2});
    }
    choices.sort((a,b)=>b.score-a.score);swaps.push(...choices.slice(0,2));
  }
  // Don't let the bounded simulation cut off all standby exchanges behind
  // warehouse variants. They are still judged by the same combat simulation.
  const standby=swaps.filter(row=>row.standby&&row.score>0).map(row=>row.candidate);
  result.splice(Math.min(1,result.length),0,...standby);
  result.push(...swaps.filter(row=>!row.standby||row.score<=0).map(row=>row.candidate));
  return result;
}
// On one-squadron maps, explore several reciprocal exchanges from the
// observed sortie team. Keep intermediate fits for stock refits and economy.
function concentratedExistingAircraft(store,{area,routeNodes,bases,scheme}={}){
  const map=mapFor(area),active=bases?.filter(base=>base.targets?.some(Boolean));
  if(map?.maxSortieSquadrons!==1||active?.length!==1||!Array.isArray(routeNodes))return [];
  const actual=require('./land_base_economy').observedBases(store,area);
  const sortie=active[0],observed=actual.find(base=>base.rid===Number(sortie.rid));
  if(!observed||observed.mode!==1||bases.some(base=>base.slots?.some(slot=>slot.planned&&!slot.withinBase)))return [];
  const originalIds=new Set(actual.flatMap(base=>base.slots.map(slot=>Number(slot.itemId)).filter(Boolean)));
  if(bases.some(base=>base.slots?.some(slot=>slot.itemId&&!originalIds.has(Number(slot.itemId)))))return [];
  const byId=new Map(nodesFor(area,routeNodes,store).map(n=>[n.id,n]));
  const [target,...required]=unique(sortie.targets.filter(Boolean)).map(id=>byId.get(id));
  if(!target||required.some(node=>!node))return [];
  const resupply=require('./land_base_economy').resupplyReference;
  const signature=plan=>JSON.stringify(plan.map(base=>base.slots.map(slot=>slot.itemId)));
  const seen=new Set([signature(bases)]),result=[];let beam=[bases];
  const exchangesOnly=sortie.slots?.length===4&&sortie.slots.every(s=>validId(s.itemId))&&
    !bases.some(b=>b.modeLocked||b.targetsLocked||b.slots?.some(s=>s.locked));
  for(let depth=0;depth<4&&beam.length;depth++){
    const next=[];
    for(const current of beam){
      // This beam only exchanges installed planes. Stock fits are computed
      // separately on the original and on the leading intermediate swaps.
      const candidates=exchangesOnly?
        addExchanges(store,{area,bases:current,scheme,active:current.filter(b=>b.targets?.some(Boolean)),byId},[]):
        aircraftAlternatives(store,{area,routeNodes,bases:current,scheme,screen:true});
      for(const candidate of candidates){
        if(candidate.some(base=>base.slots.some(slot=>slot.planned&&!slot.withinBase||
          slot.itemId&&!originalIds.has(Number(slot.itemId)))))continue;
        const key=signature(candidate);if(seen.has(key))continue;seen.add(key);
        const full=candidate.map(resupply),team=full.find(base=>Number(base.rid)===Number(sortie.rid));
        const scored=scoreSquadron(store,team,target,required);
        // Both generators validated this exact allocation. Only a changed
        // replenishment assumption requires a second check against live slots.
        const changed=full.some((base,i)=>base.slots.some((slot,j)=>
          slot.assumeResupply!==candidate[i].slots[j].assumeResupply));
        if(!scored||changed&&!validatePlan(store,{area,bases:full,scheme}).valid)continue;
        next.push({bases:full,score:scored.score});
      }
    }
    next.sort((a,b)=>b.score-a.score);
    beam=next.slice(0,2).map(row=>row.bases);result.push(...beam);
  }
  return result;
}
// Choose the search by its objective. A support wave is a separate candidate
// and must not disable screening for all strikes on the main target.
function strikeTarget(node){
  return node?.kind==='battle'&&node.noSubmarines&&!node.mixedAsw;
}
function singleStrikeTargets(store,area,routeNodes,destination,dispatches){
  const map=mapFor(area);
  if(map?.maxSortieSquadrons!==1||map.baseRaid?.possible!==false)return null;
  if(!dispatches.every(d=>d.bases.filter(b=>b.mode===1&&b.targets?.some(Boolean)).length===1))return null;
  const targets=new Map(nodesFor(area,routeNodes,store).filter(strikeTarget).map(n=>[n.id,n]));
  return targets.has(destination)?targets:null;
}
// Never let a stock refit crowd out a reciprocal swap or the observed team.
function screenSingleSquadron(store,nodes,dispatches){
  const kept=new Set([dispatches[0]]),groups=new Map();
  for(const dispatch of dispatches){
    const base=dispatch.bases.find(b=>b.mode===1&&b.targets?.some(Boolean)),waves=base.targets.map(id=>nodes.get(id));
    // Mixed, ASW, raid and unresolved waves retain their full range of fits.
    if(waves.length!==2||waves.some(n=>!n)||!base.slots.some(s=>s.planned)){
      kept.add(dispatch);continue;
    }
    const reading=land.inspectSquadron(store,base);
    const scores=waves.map(n=>scoreReading(store,reading,n)?.score);
    if(!scores.every(Number.isFinite)){kept.add(dispatch);continue;}
    const types=reading.slots.map(s=>s.type).sort((a,b)=>a-b);
    const stock=base.slots.some(s=>s.planned&&!s.withinBase);
    const air=waves.map(n=>n.baseEnemyAir>0?land.stateFor(reading.airPower.min,n.baseEnemyAir):null);
    const key=JSON.stringify([base.targets,types,stock,air]);
    if(!groups.has(key))groups.set(key,[]);
    const group=groups.get(key);
    group.push({dispatch,score:scores[0]+scores[1]});
    group.sort((a,b)=>b.score-a.score);
    if(group.length>3)group.pop();
  }
  for(const group of groups.values())for(const entry of group)kept.add(entry.dispatch);
  return dispatches.filter(d=>kept.has(d));
}
function existingAircraftCandidates(store,args={}){
  const {area,routeNodes,bases,scheme}=args,map=mapFor(area);
  if(map?.maxSortieSquadrons!==1||!Array.isArray(bases))return [];
  const active=bases.filter(base=>base.targets?.some(Boolean));
  const actual=require('./land_base_economy').observedBases(store,area);
  const original=actual.find(base=>base.rid===Number(active[0]?.rid)&&base.mode===1);
  if(active.length!==1||!original||active[0].slots?.some(slot=>slot.planned)||
    active[0].slots?.some(slot=>!original.slots.some(old=>Number(old.slotId)===Number(slot.slotId)&&old.itemId===slot.itemId)))return [];
  const cross=concentratedExistingAircraft(store,args);
  const hasStock=plan=>plan.some(base=>base.slots?.some(slot=>slot.planned&&!slot.withinBase));
  // An exchange between installed planes cannot introduce warehouse stock.
  // The exchange beam already examined those pairs. Keep the original path
  // if an idle team itself contains a planned stock transfer.
  const stockFits=plan=>aircraftAlternatives(store,{area,routeNodes,bases:plan,scheme,screen:true,
    includeExchanges:hasStock(plan)}).filter(hasStock);
  const stock=stockFits(bases).slice(0,4);
  const mixed=cross.slice(0,2).flatMap(plan=>stockFits(plan).slice(0,2));
  const seen=new Set(),result=[];
  for(const plan of [...stock,...cross,...mixed]){
    const key=JSON.stringify(plan);if(!seen.has(key)){seen.add(key);result.push(plan);}
  }
  return result;
}
function prioritizeTargets(store,{area,routeNodes,bases,scheme,diagnostics,useTemplates=false}={}){
  const map=mapFor(area),samples=diagnostics?.journeys?.samples;
  if(!map||!Array.isArray(bases)||!Array.isArray(diagnostics?.nodes)||!Number.isInteger(samples)||samples<=0)
    return {bases,changed:false};
  const nodes=nodesFor(area,routeNodes,store),data=new Map(nodes.map(node=>[node.id,node]));
  const order=targets=>targets.slice().sort((a,b)=>(data.get(a)?.index??Infinity)-(data.get(b)?.index??Infinity));
  const risks=diagnostics.nodes.map((row,index)=>({node:data.get(row?.id),row,index})).filter(({node,row})=>
    node&&!node.boss&&node.kind!=='aerialRaid'&&Number.isInteger(row.visits)&&row.visits>0&&Number.isInteger(row.severe)&&row.severe>0&&row.severe<=row.visits&&row.visits<=samples)
    .sort((a,b)=>b.row.severe-a.row.severe||a.index-b.index);
  if(!risks.length)return {bases,changed:false};
  const active=bases.filter(base=>Array.isArray(base.targets)&&base.targets.some(Boolean));
  if(!active.length)return {bases,changed:false};
  // Retain the existing Boss team (or a locked Boss assignment) intact. A
  // second sortie may cover the highest-risk node, or split two waves when
  // both nodes account for substantial numbers of adverse scenarios.
  const bossTeam=active.find(base=>base.targetsLocked&&base.targets.some(id=>map.bossNodes.includes(id)))||
    active.find(base=>base.targets.some(id=>map.bossNodes.includes(id)));
  if(!bossTeam)return {bases,changed:false};
  if(active.length===1){
    // With one squadron, keep one wave on the objective and compare sending
    // the other to a reachable, observed en-route threat. A user-locked
    // target or aircraft must never be overwritten.
    if(bossTeam.targetsLocked||bossTeam.modeLocked&&bossTeam.mode!==1)return {bases,changed:false};
    const bossId=bossTeam.targets.find(id=>map.bossNodes.includes(id)),boss=data.get(bossId);
    if(!boss)return {bases,changed:false};
    const alternatives=[];let warnings=[];
    for(const {node} of risks.slice(0,3)){
      let selected=bossTeam,reading=land.inspectSquadron(store,bossTeam);
      if((!scoreReading(store,reading,node)||!scoreReading(store,reading,boss))&&Array.isArray(scheme?.ships)){
        const available=inventory(store,{area,bases,scheme,baseRid:bossTeam.rid});
        const fit=useTemplates&&templateFits(store,bossTeam,boss,available,[],[node])[0]||
          candidateFor(store,bossTeam,boss,available,[],[node]);
        if(fit){selected=fit.base;reading=fit.reading;
          if(selected.slots.some(slot=>slot.planned&&!slot.withinBase))warnings.push(`第 ${bossTeam.rid} 航空队换装后需完成转场和补给`);}
      }
      if(!scoreReading(store,reading,node)||!scoreReading(store,reading,boss))continue;
      const targets=order([node.id,bossId]);
      if(targets.every((target,i)=>target===bossTeam.targets[i])&&selected===bossTeam)continue;
      alternatives.push(bases.map(base=>base===bossTeam?{...selected,targets}:base));
    }
    if(!alternatives.length)return {bases,changed:false};
    return {bases:alternatives[0],changed:true,warnings:unique([...warnings,...airWarnings(alternatives[0],nodes)]),alternatives:alternatives.slice(1)};
  }
  let changed=false;const warnings=[],otherTargets=[];
  const next=bases.map((base,index)=>{
    if(base===bossTeam||base.targetsLocked||!active.includes(base))return base;
    let selected=base,reading=land.inspectSquadron(store,base);
    const previous=data.get(base.targets.find(id=>id&&!map.bossNodes.includes(id)));
    // An ASW-only team can suppress a submarine node but cannot damage the
    // surface fleet that is actually causing the route's worst damage.
    // Refit this one team once for the worst observed target, preserving all
    // locked slots and other teams' aircraft. Never consume fleet equipment.
    if(!scoreReading(store,reading,risks[0].node)&&Array.isArray(scheme?.ships)){
      const available=inventory(store,{area,bases,scheme,baseRid:base.rid});
      // Prefer a mixed team that can still support its old target (typically
      // ASW) and attack the newly dangerous node. This bounded search runs at
      // most once for each chosen role; fallback only if mixed fit is absent.
      const preserve=previous&&scoreReading(store,reading,previous)?[previous]:[];
      const fit=useTemplates&&templateFits(store,base,risks[0].node,available,[],preserve)[0]||
        candidateFor(store,base,risks[0].node,available,[],preserve)||
        (preserve.length?candidateFor(store,base,risks[0].node,available,[],[]):null);
      if(fit){selected=fit.base;reading=fit.reading;
        if(selected.slots.some(slot=>slot.planned&&!slot.withinBase))warnings.push(`第 ${base.rid} 航空队换装后需完成转场和补给`);}
    }
    const eligible=risks.filter(({node})=>scoreReading(store,reading,node));
    if(!eligible.length)return base;
    const first=eligible[0],second=eligible[1];
    const targets=order([first.node.id,second&&second.row.severe>=first.row.severe*.35?second.node.id:first.node.id]);
    if(selected===base&&targets.every((target,i)=>target===base.targets[i]))return base;
    if(previous&&previous.id!==first.node.id&&scoreReading(store,reading,previous))
      otherTargets.push({index,targets:order([previous.id,first.node.id])});
    if(targets[0]!==targets[1])otherTargets.push({index,targets:[first.node.id,first.node.id]});
    changed=true;return {...selected,targets};
  });
  const alternatives=otherTargets.map(({index,targets})=>next.map((base,i)=>i===index?{...base,targets}:base));
  if(changed)warnings.push(...airWarnings(next,nodes));
  return {bases:changed?next:bases,changed,warnings,alternatives};
}
module.exports={mapFor,eligiblePlane,planeCapacity,inventory,sourceBases,planSortieModes,nodesFor,improveSurfacePatrols,nodeRadius:land.nodeRadius,
  inspectSquadron:land.inspectSquadron,validatePlan,recommendLandBases,draftSlot,aircraftAlternatives,concentratedExistingAircraft,existingAircraftCandidates,
  singleStrikeTargets,screenSingleSquadron,prioritizeTargets};
