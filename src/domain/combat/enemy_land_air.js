'use strict';
// Bounded, deterministic reference simulation for enemy aircraft after the
// selected land-base waves. It never assumes that a carrier is sunk.
// Enemy stage-one formula: https://en.kancollewiki.net/Aerial_Combat
// LBAS recon participation: https://en.kancollewiki.net/Land_Base
const catalog=new Map(require('../../../data/sortie/enemy_catalog.json').enemies.map(row=>[row.apiId,row]));
const {resolve}=require('./enemy_equipment');
const TYPES=new Set([6,7,8,11,45,56]),RECON=new Set([9,10,41,49,59,94]);
const ATTACK=new Set([7,8,11,47,53,57,91]);
const jets=require('./jet_aviation');
const ASW=new Set([7,8,10,11,25,26,47,53,91]);
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const name=value=>String(value||'').normalize('NFKC').replace(/[―ー－]/g,'ー').replace(/\s+/g,'');
const indexCache=new WeakMap();
const {snapshotMemo}=require('../fleet/equipment_planner');
// The bundled Wiki table omits zero stats. Its resolver distinguishes same-name
// equipment by anchor and rejects an ambiguous name without one. Live masters
// are a separate source: a missing live aircraft or AA stat is not a zero.
const builtin=Object.freeze({signature:'builtin',get(ref){
  const row=resolve(typeof ref==='string'?{name:ref}:ref);
  if(!row?.stats||!Number.isInteger(row.equipmentTypeId))return null;
  const aa=row.stats.antiAir===undefined?0:row.stats.antiAir;
  return valid(aa)?{type:row.equipmentTypeId,aa}:null;
}});
function builtinEquipmentIndex(){return builtin;}
function equipmentIndex(store){
  return snapshotMemo(store,'enemyAir.equipmentIndex',store?.const?.$equips,()=>buildEquipmentIndex(store));
}
function buildEquipmentIndex(store){
  const masters=store?.const?.$equips;
  // poi may update its master table in place; object identity alone would
  // retain stale AA or type values after a data refresh.
  const signature=JSON.stringify(Object.entries(masters||{}).map(([id,m])=>[id,m?.api_name,m?.api_type?.[2],m?.api_tyku]));
  const cached=masters&&indexCache.get(masters);
  if(cached?.signature===signature)return cached.index;
  const index=new Map();
  for(const master of Object.values(masters||{})){
    const key=name(master?.api_name),type=master?.api_type?.[2],aa=master?.api_tyku;
    if(!key)continue;
    const old=index.get(key);
    if(!Number.isInteger(type)||!valid(aa)||old&&(old.type!==type||old.aa!==aa))index.set(key,null);
    else if(!index.has(key))index.set(key,{type,aa});
  }
  if(masters)indexCache.set(masters,{signature,index});
  Object.defineProperty(index,'signature',{value:signature});
  return index;
}
// Guns, torpedoes, radar, sonar and depth charges can occupy positive-capacity
// slots. Only skip identified non-aircraft; unsupported planes remain unknown.
const NON_AIR=new Set([1,2,3,4,5,12,13,14,15,19,21,22,29,35,51]);
function formationSlots(formation,index=builtinEquipmentIndex()){
  const main=formation?.enemyShips,escort=formation?.escortFleet;
  if(!Array.isArray(main)||!main.length||escort!=null&&!Array.isArray(escort.enemyShips))return null;
  const slots=[];
  for(const [shipIndex,ref] of [...main,...(escort?.enemyShips||[])].entries()){
    if(ref?.apiIdStatus!=null&&!/^verified/.test(ref.apiIdStatus))return null;
    const enemy=catalog.get(ref?.apiId),capacity=enemy?.stats?.['搭載'];
    // Verified zero total capacity needs no individual slot or equipment data.
    if(capacity===0)continue;
    if(!valid(capacity)||!Array.isArray(enemy.equipment)||!enemy.equipment.length)return null;
    let total=0,hasUnusedSlot=false;
    for(const [slotIndex,item] of enemy.equipment.entries()){
      if(item?.notEquippable){hasUnusedSlot=true;continue;}
      if(!Number.isInteger(item?.slotCapacity)||item.slotCapacity<0)return null;
      if(!item.slotCapacity)continue;
      total+=item.slotCapacity;
      const known=builtin.get(item);
      if(!known)return null;
      if(NON_AIR.has(known.type))continue;
      const entry=index===builtin?known:index?.get(name(item.name));
      if(!entry||entry.type!==known.type||!valid(entry.aa)||!TYPES.has(entry.type)&&!RECON.has(entry.type))return null;
      slots.push({shipIndex,slotIndex,count:item.slotCapacity,aa:entry.aa,type:entry.type,recon:RECON.has(entry.type),
        ...(item.slotCapacityEstimated===true?{slotCapacityEstimated:true}:{})});
    }
    // Some Wiki rows give only one of the occupied slots. An explicitly
    // unusable slot, in contrast, can account for unused hangar capacity.
    if(total>capacity||total<capacity&&!hasUnusedSlot)return null;
  }
  return slots;
}
const power=(slots,includeRecon)=>slots.reduce((sum,slot)=>sum+((includeRecon||!slot.recon)&&slot.count>0?Math.floor(slot.aa*Math.sqrt(slot.count)):0),0);
// Keep the documented fleet value visible, but never substitute it for the
// first LBAS wave. Only a separately verified LBAS note can stand on its own
// when slots are unavailable; contradictory evidence cannot drive simulation.
function formationAir(formation,index=builtinEquipmentIndex()){
  const slots=formationSlots(formation,index),recorded=formation?.enemyAirPower;
  const computed=slots?power(slots,false):null,firstWave=slots?power(slots,true):null;
  const enemyAirPower=valid(recorded)?recorded:computed;
  const note=formation?.enemyAirPowerNote;
  const match=formation?.airStatus==='verified'&&/^基地航空隊に対しては(\d+)$/.exec(note);
  const independent=match?Number(match[1]):null;
  const conflict=formation?.evidenceConflict===true||recorded!=null&&(!valid(recorded)||slots&&recorded!==computed)||
    note!=null&&(!Number.isSafeInteger(independent)||independent<enemyAirPower||slots&&independent!==firstWave);
  return {enemyAirPower,landBaseAirPower:conflict?null:firstWave??independent,slots:conflict?null:slots,
    slotCapacityEstimated:slots?.some(slot=>slot.slotCapacityEstimated===true)??false};
}
function alternatives(node,index){
  const air=valid(node.enemyAirPower)?node.enemyAirPower:node.upperBound;
  if(!valid(air)||!Array.isArray(node.airFormations))return null;
  const values=[];
  for(const formation of node.airFormations){
    if(valid(formation.enemyAirPower)&&formation.enemyAirPower<air)continue;
    const {slots,enemyAirPower}=formationAir(formation,index);if(!slots)return null;
    if(enemyAirPower===air)values.push(slots);
  }
  const unique=new Map(values.map(slots=>[JSON.stringify(slots.map(s=>[s.count,s.aa,s.type,s.recon]).sort()),slots]));
  return unique.size?[...unique.values()]:null;
}
function rng(seed){let n=seed>>>0;return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};}
function stateFor(own,enemy){
  if(!own&&!enemy)return 'none';
  return !enemy||own>=3*enemy?'supremacy':own>=1.5*enemy?'superiority':
    own>2*enemy/3?'parity':own>enemy/3?'disadvantage':'loss';
}
const modifier={supremacy:1,superiority:3,parity:5,disadvantage:7,loss:10,none:0};
const proportionalLoss=(count,profile)=>Math.floor(count*profile.weighted*profile.combinedFactor/400);
const fixedLoss=profile=>Math.floor((profile.weighted+profile.defense)*profile.combinedFactor*.09375);
// Integrate the same uniform stage-one roll and two independent AA rolls as
// simulatePath. This bounded distribution is for screening, not extra trials.
function attackSurvivors(count,state,profiles,jet){
  const scale=count*modifier[state]*(jet?jets.PHASES.proportionalLoss:1)/120,lo=3*scale,hi=7*scale;
  const weights=new Map();
  for(let lost=Math.floor(lo);lost<=Math.floor(hi);lost++){
    const chance=scale?(Math.min(hi,lost+1)-Math.max(lo,lost))/(hi-lo):1;
    if(chance<=0)continue;
    const left=count-lost;
    if(!profiles?.length){weights.set(left,chance);continue;}
    const weight=chance/(4*profiles.length);
    for(const defender of profiles){
      const profile=jets.evasion(defender,jet);
      const proportional=proportionalLoss(left,profile),fixed=fixedLoss(profile);
      for(const down of [0,proportional,fixed,proportional+fixed]){
        const n=Math.max(0,left-down);
        weights.set(n,(weights.get(n)||0)+weight);
      }
    }
  }
  return [...weights];
}
// Compile squadron slot identity once per trial series. Combat keeps string
// keys across nodes, while path-only estimates can use dense local indices.
function indexedWaves(waves,index){
  return waves.map(wave=>({...wave,slots:wave.slots.map(slot=>{
    const key=`${wave.rid}:${slot.slotId}:${slot.itemId}`;
    if(index&&!index.has(key))index.set(key,index.size);
    return {...slot,countKey:index?index.get(key):key};
  })}));
}
function basePower(wave,counts){
  let total=0;
  for(const slot of wave.slots){const count=(Array.isArray(counts)?counts[slot.countKey]:counts.get(slot.countKey??`${wave.rid}:${slot.slotId}:${slot.itemId}`))??slot.count;
    if(count>0&&(TYPES.has(slot.type)||RECON.has(slot.type)||[47,48,53,57].includes(slot.type)))
      total+=Math.floor(slot.aa*Math.sqrt(count)+(slot.proficiency[0]+slot.proficiency[1])/2);
  }
  return Math.floor(total*wave.reconMultiplier);
}
// The route estimate and the battle forecast both mutate a per-trial copy.
// Only the legacy scalar forecast lacks an enemy slot list.
function resolveWave(wave,counts,slots,enemyPower,random){
  const z=modifier[stateFor(basePower(wave,counts),enemyPower)];
  if(slots&&z){
    const maximum=11-z;
    for(const slot of slots){
      if(slot.recon||!slot.count)continue;
      const a=Math.floor(random()*(maximum+1)),b=Math.floor(random()*(maximum+1));
      slot.count-=Math.floor(slot.count*(.035*a+.065*b)+1e-10);
    }
  }
  return z;
}
function survivors(slot,before,z,antiAir,random){
  const scale=slot.jet?jets.PHASES.proportionalLoss:1;
  const down=z?Math.floor(before*z*(3+4*random())*scale/120):0,remaining=Math.max(0,before-down);
  if(!ATTACK.has(slot.type)||!remaining||antiAir?.status!=='known'||!antiAir.profiles?.length)return remaining;
  const profiles=antiAir.profiles;
  const profile=jets.evasion(profiles[Math.min(profiles.length-1,Math.floor(random()*profiles.length))],slot.jet);
  let after=remaining;
  if(random()<.5)after-=proportionalLoss(remaining,profile);
  if(random()<.5)after-=fixedLoss(profile);
  return Math.max(0,after);
}
const baseKey=(wave,slot)=>slot.countKey??`${wave.rid}:${slot.slotId}:${slot.itemId}`;
// All bases at one node share one jet assault, even when both regular
// waves are concentrated. Only the post-assault count feeds those waves.
function launchBaseJets(waves,counts,antiAir,random,state,attack){
  const first=waves.find(w=>w.steel>0);
  if(!first)return 0;
  const budget=Math.min(state.steelRemaining??first.steel,first.steel);
  if(!(budget>0))return 0;
  const seen=new Set(),dense=Array.isArray(counts);
  let required=0;
  for(const wave of waves){
    if(!wave.steel||seen.has(wave.rid))continue;
    seen.add(wave.rid);
    for(const slot of wave.slots){
      if(!slot.jet)continue;
      const key=baseKey(wave,slot),before=(dense?counts[key]:counts.get(key))??slot.count;
      if(!before)continue;
      required+=Math.round(slot.jet.steel*before);
      const left=survivors(slot,before,modifier.supremacy,antiAir,random);
      if(dense)counts[key]=left;else counts.set(key,left);
      if(left&&slot.jet.role==='bomber')attack?.(wave,slot,left);
    }
  }
  const spent=Math.min(budget,required);
  state.steelRemaining=budget-spent;
  state.steelSpent=(state.steelSpent||0)+spent;
  return spent;
}
function percentile(values,fraction){const copy=values.slice().sort((a,b)=>a-b);return copy[Math.floor((copy.length-1)*fraction)];}
function simulatePath(nodes,wavesByNode,alternativesByNode,{samples=1024}={}){
  const outputs=new Map(nodes.filter(node=>wavesByNode.get(node.id)?.length).map(node=>[node.id,new Map()]));
  const random=rng(0x4c424153);
  // Each possible strongest formation needs its own sample population. A
  // fixed total would leave the 95th percentile based on only a handful of
  // trials when a node has several variants.
  const variants=Math.max(1,...nodes.filter(node=>wavesByNode.get(node.id)?.length)
    .map(node=>alternativesByNode.get(node.id)?.length||0));
  const index=new Map();
  const visits=nodes.filter(node=>wavesByNode.get(node.id)?.length).map(node=>({
    node,waves:indexedWaves(wavesByNode.get(node.id),index),variants:alternativesByNode.get(node.id)
  }));
  const start=new Array(index.size),last=new Array(index.size);
  for(let sample=0;sample<samples*variants;sample++){
    start.fill(undefined);last.fill(undefined);
    const state={};
    for(const {node,waves,variants} of visits){
      if(!variants?.length)return null;
      const enemy=variants[sample%variants.length].map(slot=>({...slot}));
      if(!node.pureSubmarines)launchBaseJets(waves,start,node.antiAir,random,state);
      for(const wave of waves){
        if(node.pureSubmarines&&!wave.slots.some(slot=>ASW.has(slot.type)&&slot.asw>=7&&(start[slot.countKey]??slot.count)>0))continue;
        const z=resolveWave(wave,start,enemy,power(enemy,true),random);
        for(const slot of wave.slots){
          const key=slot.countKey,before=start[key]??slot.count;
          if(RECON.has(slot.type)||slot.type===25||slot.type===26){last[key]=before;continue;}
          last[key]=survivors(slot,before,z,node.pureSubmarines?null:node.antiAir,random);
        }
      }
      // Concentrated waves share departure counts. Only the last loss
      // carries to later nodes, including zero remaining aircraft.
      for(let k=0;k<last.length;k++)start[k]=last[k];
      const groups=outputs.get(node.id),key=sample%variants.length;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(power(enemy,false));
    }
  }
  // Formation appearance rates are not known. Cover each plausible strongest
  // formation rather than silently assuming they occur equally often.
  return new Map([...outputs].map(([id,groups])=>{const ranges=[...groups.values()];return [id,
    {min:Math.min(...ranges.map(values=>percentile(values,.05))),max:Math.max(...ranges.map(values=>percentile(values,.95)))}];}));
}
module.exports={indexedWaves,builtinEquipmentIndex,equipmentIndex,formationSlots,formationAir,alternatives,simulatePath,power,stateFor,resolveWave,
  proportionalLoss,fixedLoss,attackSurvivors,survivors,baseKey,launchBaseJets};
