'use strict';
const pt=require('./pt_boats');
const routeData=require('../../shared/route_data');
// Base aviation is a bounded battle reference, not a prediction of the game's
// hidden random rolls. Inputs are owned equipment instances and explicit targets.
// Rules: data/sortie/land_base/mechanics.json and its linked community sources.
const {maps}=require('../../../data/sortie/land_base/maps.json');
const ranges=[[0,9],[10,24],[25,39],[40,54],[55,69],[70,84],[85,99],[100,120]];
const fighterBonus=[0,0,2,5,9,14,14,22],bomberBonus=[0,0,1,1,1,3,3,6];
const fighters=new Set([6,45,48,56]),airCombat=new Set([6,7,8,11,45,47,48,53,56,57,91]);
const scouts=new Set([9,10,41,49,59,94]),surfaceAttack=new Set([7,8,11,47,53,57,91]);
const jets=require('./jet_aviation');
const aswAttack=new Set([7,8,10,11,25,26,47,53,91]);
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const {airHit,baseHit,bomberType}=require('./air_hit');
const {resolveHit}=require('./combat_hit');
const critical=require('./critical_reference');
const enemyModel=require('./enemy_land_air');
const targetModifiers=require('./land_base_target_modifiers');
// The attack bonus is aircraft-specific, not the sortie air-power bonus:
// Mosquito PR has the same air bonus as the skilled Type 2, but less damage.
function reconAttackMultiplier(slots){
  let multiplier=1;
  for(const s of slots||[]){
    if(s.type!==49||!finite(s.count)||s.count<=0)continue;
    const id=Number(s.masterId),name=String(s.name||'').normalize('NFKC');
    if(id===312||/二式陸上偵察機\s*\(熟練\)/.test(name))multiplier=Math.max(multiplier,1.15);
    else if(id===311||id===480||/二式陸上偵察機|Mosquito\s+PR\s+Mk\.?\s*IV/i.test(name))multiplier=Math.max(multiplier,1.125);
  }
  return multiplier;
}
function surfacePower(slot,count,recon=1,installation=false,{combined=false,bossMultiplier=1,criticalHit=false,balloonMultiplier=1}={}){
  const type=slot.type,land=type===47,heavy=type===53;
  const stat=installation?(type===8?0:slot.fire):[8,47,53].includes(type)?slot.torpedo:slot.fire;
  if(!finite(stat)||!finite(count)||!count)return 0;
  const improvement=land||heavy?.7*Math.sqrt(slot.stars||0):.2*(slot.stars||0);
  const raw=(land?.8:type===57?jets.PHASES.ordinaryPower:1)*((stat+improvement)*Math.sqrt((heavy?1:1.8)*count)+25)*recon;
  const capped=raw>220?220+Math.sqrt(raw-220):raw;
  const proficiency=critical.plane(slot.rank).damageBonus;
  const base=Math.floor(capped)*(land?1.8:1)*(combined?1.1:1)*bossMultiplier;
  return Math.floor(base*balloonMultiplier*(criticalHit?1.5*(1+proficiency):1));
}
const slotId=s=>s?.itemId==null&&s?.api_slotid==null?NaN:Number(s.itemId??s.api_slotid);
const unique=list=>[...new Set(list)];
function observedRange(base){
  const value=base?.range??base?.api_distance;
  if(finite(value))return value;
  return finite(value?.api_base)&&finite(value?.api_bonus)?value.api_base+value.api_bonus:null;
}
function squadronRange(baseMin,maxRecon){
  return baseMin+(maxRecon==null?0:Math.min(3,Math.round(Math.sqrt(Math.max(0,maxRecon-baseMin)))));
}
function fighterAirPower(master,stars,rank,count){
  const intercept=Number(master.api_type[2])===48?Number(master.api_houk||0):0;
  const aa=Number(master.api_tyku||0)+stars*.2+1.5*intercept;
  return Math.floor(aa*Math.sqrt(count)+fighterBonus[rank]+Math.sqrt(ranges[rank][0]/10));
}
function inspectSquadron(store,base){
  const input=base?.slots??base?.api_plane_info;
  if(!Array.isArray(input)||input.length>4)return {status:'unknown',range:null,airPower:null,slots:[],reasons:['基地飞机槽资料不足']};
  const actual=(store?.info?.airbase||[]).find(row=>Number(row?.api_area_id)===Number(base?.areaId??base?.api_area_id)&&
    Number(row?.api_rid)===Number(base?.rid??base?.api_rid));
  const reasons=[],slots=[];let rangeUnknown=false,airUnknown=false;
  for(let i=0;i<input.length;i++){
    const s=input[i],id=slotId(s),observedCount=Number(s?.count??s?.api_count),max=s?.maxCount??s?.api_max_count;
    if(!Number.isSafeInteger(id)||id<0){reasons.push('基地飞机实例资料不足');rangeUnknown=airUnknown=true;continue;}
    if(!id)continue;
    if(!Number.isInteger(observedCount)||observedCount<0||max!=null&&(!Number.isInteger(Number(max))||observedCount>Number(max))){reasons.push('基地飞机搭载数待确认');rangeUnknown=airUnknown=true;continue;}
    if(!observedCount&&!s.assumeResupply)continue;
    const item=store?.info?.equips?.[id],master=store?.const?.$equips?.[item?.api_slotitem_id];
    if(!item||!master){reasons.push('基地飞机装备资料不足');rangeUnknown=airUnknown=true;continue;}
    const type=Number(master.api_type?.[2]),rank=Number(item.api_alv??0),stars=Number(item.api_level??0),distance=Number(master.api_distance);
    const position=Number(s?.slotId??s?.api_squadron_id??i+1);
    const observed=actual?.api_plane_info?.find(p=>Number(p.api_squadron_id)===position&&Number(p.api_slotid)===id);
    const state=s?.state??s?.api_state??observed?.api_state;
    if(!s.planned&&Number(state)!==1){reasons.push('基地飞机尚未就绪或状态待确认');rangeUnknown=airUnknown=true;continue;}
    let count=observedCount;
    if(s.assumeResupply){
      const origins=s.planned&&s.withinBase?(store?.info?.airbase||[]).filter(row=>Number(row.api_area_id)===Number(base?.areaId??base?.api_area_id))
        .flatMap(row=>(row.api_plane_info||[]).filter(plane=>Number(plane.api_slotid)===id)):observed?[observed]:[];
      const origin=origins.length===1?origins[0]:null;
      if(s.planned&&!s.withinBase||!origin||Number(origin.api_state)!==1||Number(origin.api_count)!==observedCount||
        !Number.isInteger(Number(max))||Number(max)<=0||Number(origin.api_max_count)!==Number(max)){
        reasons.push('基地飞机补满参考无法核对');rangeUnknown=airUnknown=true;continue;
      }
      count=Number(max);reasons.push('基地飞机战况按补满后参考；当前搭载数未改变');
    }
    if(!count)continue;
    if(s.planned&&!s.withinBase)reasons.push('计划中的飞机需完成转场并补给后才能出击');
    if(!Number.isFinite(distance)||distance<=0)rangeUnknown=true;
    if(!Number.isInteger(rank)||rank<0||rank>7||!finite(stars)){airUnknown=true;reasons.push('基地飞机熟练度或改修资料不足');continue;}
    const jet=jets.baseSpec(item.api_slotitem_id,type);
    if(type===91||[57,58].includes(type)&&(!jet||!finite(master.api_baku)||!finite(master.api_tyku))){
      airUnknown=true;reasons.push('基地喷气或特殊大型飞机规则待确认');continue;
    }
    if(!airCombat.has(type)&&!scouts.has(type)&&![25,26].includes(type)){airUnknown=true;reasons.push('基地飞机类型暂未支持');continue;}
    const aa=Number(master.api_tyku??0),intercept=type===48?Number(master.api_houk??0):0;
    if(!finite(aa)||!finite(intercept)){airUnknown=true;reasons.push('基地飞机对空或迎击资料不足');continue;}
    const improvement=fighters.has(type)?stars*.2:type===47||type===53?.5*Math.sqrt(stars):0;
    // The aircraft data does not identify every fighter-bomber improvement.
    if(type===7&&stars>0)reasons.push('舰爆改修制空补正未全部确认');
    const bonus=fighters.has(type)?fighterBonus[rank]:type===11?bomberBonus[rank]:0;
    const coeff=aa+improvement+1.5*intercept;
    slots.push({itemId:id,slotId:position,count,maxCount:max==null?null:Number(max),
      type,masterId:item.api_slotitem_id,...(jet?{jet}:{}),name:master.api_name||'',distance:finite(distance)&&distance>0?distance:null,
      accuracy:Number(master.api_houm??0),bomber:bomberType(item.api_slotitem_id),aa:coeff,proficiency:[bonus+Math.sqrt(ranges[rank][0]/10),bonus+Math.sqrt(ranges[rank][1]/10)],
      fire:Number(master.api_baku??0),torpedo:Number(master.api_raig??0),asw:Number(master.api_tais??0),stars,rank,
      planned:!!s.planned});
  }
  const known=slots.filter(s=>s.distance!==null),baseMin=known.length?Math.min(...known.map(s=>s.distance)):null;
  const recon=known.filter(s=>scouts.has(s.type)),maxRecon=recon.length?Math.max(...recon.map(s=>s.distance)):null;
  let distance=rangeUnknown||baseMin===null?null:squadronRange(baseMin,maxRecon);
  if(distance===null&&!input.some(s=>s?.planned)&&observedRange(base)!==null){distance=observedRange(base);reasons.push('航程采用当前基地实测值');}
  let reconMultiplier=1;
  for(const s of slots.filter(s=>s.type===49)){
    const m=store.const.$equips[s.masterId],los=Number(m.api_saku);
    if(!finite(los)){airUnknown=true;reasons.push('陆侦索敌资料不足');}
    else reconMultiplier=Math.max(reconMultiplier,los>=9?1.18:los>=8?1.15:1);
  }
  // Reconnaissance planes contribute their AA and generic proficiency bonus
  // in land-base air combat even though they do not participate in the
  // ordinary fleet air-state calculation.
  const value=(count,side)=>Math.floor(slots.reduce((sum,s)=>sum+((airCombat.has(s.type)||scouts.has(s.type))&&count(s)>0?
    Math.floor(s.aa*Math.sqrt(count(s))+s.proficiency[side]):0),0)*reconMultiplier);
  const airPower=airUnknown?null:{min:value(s=>s.count,0),max:value(s=>s.count,1)};
  if(distance===null)reasons.push('基地航空队航程待确认');
  const jetSteel=slots.reduce((total,s)=>total+(s.jet?Math.round(s.jet.steel*s.count):0),0);
  return {status:airUnknown||distance===null?'unknown':reasons.length?'partial':'ready',range:distance,airPower,slots,...(jetSteel?{jetSteel}:{}),
    reconMultiplier,reasons:unique(reasons)};
}
function nodeRadius(area,nodeId){
  try{
    const n=routeData.getEncounter(area).nodes?.[nodeId];
    const values=Object.values(n?.phases||{}).flatMap(phase=>(phase.patterns||[]).map(p=>p.lbasRadius));
    return values.length&&values.every(v=>finite(v)&&v===values[0])?values[0]:null;
  }catch(_){return null;}
}
// Override the target requirement only. The squadron's actual range still
// governs the other wave, even if it is on the very same route.
function requiredRadius(area,nodeId,slots,standard=nodeRadius(area,nodeId)){
  if(standard===null)return null;
  const rules=maps.find(m=>m.id===area)?.radiusOverrides;
  return rules?.find(r=>r.node===nodeId&&slots.some(s=>s.count>0&&r.anyAircraft.includes(Number(s.masterId))))?.radius??standard;
}
function prepare(store,bases,{area,nodeId,nodeKind,enemyAirPower}={}){
  if(!Array.isArray(bases)||!bases.length)return {status:'none',waves:[],reasons:[]};
  const map=maps.find(m=>m.id===area&&m.available),reasons=[],waves=[];
  if(!map)return {status:'none',waves:[],reasons:[]};
  const selected=bases.filter(b=>Array.isArray(b?.targets)&&b.targets.slice(0,2).some(Boolean))
    .slice().sort((a,b)=>Number(a.rid??a.api_rid)-Number(b.rid??b.api_rid))
    .slice(0,map.maxSortieSquadrons);
  const assigned=selected.filter(b=>b.targets.slice(0,2).includes(nodeId));
  if(!assigned.length)return {status:'none',waves:[],reasons:[]};
  const ids=selected.map(b=>Number(b.rid??b.api_rid));
  const items=selected.flatMap(b=>{const slots=b.slots??b.api_plane_info;return Array.isArray(slots)?slots.map(slotId).filter(id=>id>0):[];});
  if(selected.some(b=>Number(b.areaId??b.api_area_id)!==map.baseAreaId)||new Set(ids).size!==ids.length||new Set(items).size!==items.length)
    return {status:'unknown',waves:[],reasons:['基地航空队区域或飞机实例分配不正确']};
  if(nodeKind==='nightBattle')return {status:'partial',waves:[],reasons:['夜战节点不计基地航空攻击']};
  const standard=nodeRadius(area,nodeId),steel=jets.steelAvailable(store);
  const jetNode=jets.applicable({kind:nodeKind??routeData.getEncounter(area).nodes?.[nodeId]?.kind});
  let jetSteel=0;
  for(const base of assigned){
    const view=inspectSquadron(store,base),rid=Number(base.rid??base.api_rid);
    const radius=requiredRadius(area,nodeId,view.slots,standard);
    if(!Number.isInteger(rid)||rid<1||view.status==='unknown'||radius===null||view.range<radius){
      reasons.push(`${nodeId} 点基地 ${Number.isInteger(rid)?rid:'?'} 队${radius===null?'航程需求待确认':view.range!==null&&view.range<radius?'航程不足':'资料待确认'}`);continue;
    }
    if(!finite(enemyAirPower)){reasons.push(`${nodeId} 点敌制空资料不足，未计基地航空攻击`);continue;}
    const assault=view.jetSteel&&jetNode;
    if(assault)jetSteel+=view.jetSteel;
    for(const target of base.targets.slice(0,2))if(target===nodeId)waves.push({rid,slots:view.slots,...(assault?{steel}:{}),reconMultiplier:view.reconMultiplier,
      reconAttackMultiplier:reconAttackMultiplier(view.slots),airPower:view.airPower});
    reasons.push(...view.reasons);
  }
  if(waves.length&&nodeKind==='aerialRaid')reasons.push('空袭点的基地攻击对敌舰伤害尚未完整建模，预测主要反映敌机削减');
  if(waves.length)reasons.push('基地航空为参考估算：敌方特殊对空迎击、触接与对地特效未完整计入；飞机损耗按参考场景抽样',
    '基地航空按普通士气、机型命中和目标回避估算，部分特效未确认，缺资料时使用参考命中',
    '敌机逐槽按制空战抽样；本队制空参考区间为 5%–95% 分位，并非极限或保证');
  if(waves.some(w=>w.slots.some(s=>s.asw>=7&&aswAttack.has(s.type))))
    reasons.push('基地对潜威力在公开范围内均匀抽样，实际分布和回避补正待确认');
  if(jetSteel)reasons.push(steel===null?'钢材资料缺失，未计基地喷式强袭':steel===0?'钢材为零，未计基地喷式强袭':
    `基地喷式强袭按同点合并一次估算，按出发架数最多消耗 ${Math.min(steel,jetSteel)} 钢材，实际消耗受沿途损耗影响`);
  return {status:waves.length?'partial':'unknown',waves,reasons:unique(reasons),enemyAirPower,...(jetSteel?{jetSteel}:{})};
}
const {stateFor,resolveWave,baseKey}=enemyModel;
// wikiwiki.jp/kancolle/基地航空隊. Endpoints are documented, the
// distribution is not. Integrate the midpoint only in candidate screening.
function aswFactor(asw,draw){
  return asw>=10?.7+.3*draw:.35+.45*draw;
}
function aswPower(slot,aircraft,draw,recon=1){
  const raw=(slot.asw+.66*Math.sqrt(slot.stars))*Math.sqrt(1.8*aircraft)+25;
  return Math.floor(Math.min(170,raw*aswFactor(slot.asw,draw))*recon*(slot.type===47?1.8:1));
}
function simulateWaves(waves,enemyPower,foes,hp,rng,{hitDamage,applyDamage,trace,hitSources,state={},enemySlots,antiAir,fleetJet,referenceCritical=false,combined=foes.length>6,mainCount=6,balloonMultiplier=1}={}){
  if(!waves?.length||!finite(enemyPower))return {enemyPower,remainingRatio:1};
  const counts=state?.counts||(state?(state.counts={}):{}),initial=new Map();
  for(const wave of waves)for(const slot of wave.slots){
    const key=baseKey(wave,slot);if(!initial.has(key))initial.set(key,Number.isInteger(counts[key])?counts[key]:slot.count);
  }
  let steelSpent=0;
  if(waves.some(w=>w.steel>0)){
    const targets=[];
    for(let i=0;i<foes.length;i++)if(hp[i]>0&&!foes[i].submarine&&finite(foes[i].armor))targets.push(i);
    if(targets.length)steelSpent=enemyModel.launchBaseJets(waves,initial,antiAir,rng,state,(wave,slot,left)=>{
      const i=targets[Math.min(targets.length-1,Math.floor(rng()*targets.length))],roll=rng();
      const hit=resolveHit(airHit(foes[i],combined,i>=mainCount),hitSources,foes[i].referenceEvasion!=null||foes[i].id===1576,null,'landBaseJet');
      const crit=referenceCritical&&roll<critical.chance('air',hit);
      const jetPower=jets.jetPower(slot.fire,left);
      const power=Math.floor((foes[i].pt?pt.airPower(jetPower,rng):jetPower)*(crit?1.5:1));
      if(Array.isArray(trace))trace.push({stage:'landBaseJet',phase:'air',side:'own',base:wave.rid,slot:slot.slotId,target:i,planes:left,power});
      if(roll>=hit)return;
      const damage=hitDamage(power,foes[i],rng,1,false,0,hp[i]);
      hp[i]=applyDamage(foes[i],hp[i],damage,rng);
    });
    if(steelSpent)for(const [key,count] of initial)counts[key]=count;
  }
  fleetJet?.();
  const activeSlots=(steelSpent||fleetJet)&&Array.isArray(enemySlots)?
    enemySlots.filter(slot=>!Number.isInteger(slot.shipIndex)||hp[slot.shipIndex]>0):enemySlots;
  const enemy=Array.isArray(activeSlots)?activeSlots.map(slot=>({...slot})):null;
  if(enemy)enemyPower=enemyModel.power(enemy,true);
  const original=enemyPower,originalAttack=enemy?.filter(slot=>[7,8,11].includes(slot.type)).reduce((sum,slot)=>sum+slot.count,0);
  for(const wave of waves){
    // All launches in this wave select from the same starting HP. Rebuild
    // the pools only between waves, after applying the previous damage.
    const submarines=[],surface=[];
    let living=0;
    for(let i=0;i<foes.length;i++)if(hp[i]>0){
      const foe=foes[i];
      living++;
      if(foe.submarine)submarines.push({foe,i});
      else if(finite(foe.armor))surface.push({foe,i});
    }
    if(!living)break;
    if(living===submarines.length&&
      !wave.slots.some(slot=>aswAttack.has(slot.type)&&finite(slot.asw)&&slot.asw>=7&&initial.get(baseKey(wave,slot))>0))continue;
    const z=resolveWave(wave,initial,enemy,enemyPower,rng);
    if(enemy)enemyPower=enemyModel.power(enemy,true);
    else if(enemyPower>0&&z){
      // Legacy callers lacking a formation keep an explicitly approximate
      // scalar reference; production map forecasts provide enemy slots.
      const fraction=(11-z)/20;enemyPower=Math.floor(enemyPower*Math.sqrt(Math.max(0,1-fraction)));
    }
    for(const slot of wave.slots){
      const key=baseKey(wave,slot),count=initial.get(key);
      const aircraft=enemyModel.survivors(slot,count,airCombat.has(slot.type)?z:0,antiAir,rng);
      // Concentrated waves at this node both depart with the aircraft count
      // from before the first wave. Only the last wave's losses persist after
      // the node; first-wave losses are restored between the two attacks.
      // Dispersed waves run at different nodes and carry counts via state.
      counts[key]=aircraft;
      if(!aircraft)continue;
      const canAsw=aswAttack.has(slot.type)&&finite(slot.asw)&&slot.asw>=7;
      const targets=canAsw&&submarines.length?submarines:surfaceAttack.has(slot.type)?surface:null;
      if(!targets?.length)continue;
      const target=targets[Math.min(targets.length-1,Math.floor(rng()*targets.length))],isAsw=target.foe.submarine;
      const hitRoll=rng(),hit=resolveHit(baseHit(slot,target.foe,combined),hitSources,
        isAsw||target.foe.referenceEvasion!=null||target.foe.id===1576,null,isAsw?'landBaseAsw':'landBase');
      const criticalHit=referenceCritical&&hitRoll<critical.chance('air',hit,critical.plane(slot.rank,.8).rateBonus);
      let power;
      if(isAsw){
        power=aswPower(slot,aircraft,rng(),wave.reconAttackMultiplier??reconAttackMultiplier(wave.slots));
        if(criticalHit)power=Math.floor(power*1.5*(1+critical.plane(slot.rank).damageBonus));
      }else{
        const bossMultiplier=targetModifiers.sample(target.foe.id,target.foe.installation,rng);
        power=surfacePower(slot,aircraft,wave.reconAttackMultiplier??reconAttackMultiplier(wave.slots),target.foe.installation,
          {combined,bossMultiplier,criticalHit,balloonMultiplier});
      }
      if(Array.isArray(trace))trace.push({stage:'landBase',phase:isAsw?'asw':'air',side:'own',base:wave.rid,slot:slot.slotId,target:target.i});
      if(hitRoll>=hit||!finite(power))continue;
      const damage=hitDamage(power,target.foe,rng,1,isAsw,0,hp[target.i]);
      hp[target.i]=applyDamage(target.foe,hp[target.i],damage,rng);
    }
  }
  const afterAttack=enemy?.filter(slot=>[7,8,11].includes(slot.type)).reduce((sum,slot)=>sum+slot.count,0);
  return {enemyPower,enemySlots:enemy,...(steelSpent?{steelSpent}:{}),remainingRatio:enemy&&originalAttack>0?afterAttack/originalAttack:
    original>0?Math.max(0,Math.min(1,(enemyPower/original)**2)):1};
}
module.exports={aswFactor,aswPower,squadronRange,fighterAirPower,inspectSquadron,prepare,nodeRadius,requiredRadius,stateFor,simulateWaves,reconAttackMultiplier,surfacePower,airCombat,surfaceAttack,aswAttack};
