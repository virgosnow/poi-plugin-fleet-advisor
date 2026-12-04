'use strict';
// Practice has no map routing. This is a bounded, transparent training/combat
// heuristic, not a victory-rate calculation or a claim about hidden gear.
const {context,schemeOf,shipFamilyKey}=require('./context');
const {availableEquipment,emptyLoadout,completeCombatLoadout}=require('./loadout/loadout_policy');
const {equipmentForFleet,assertFleetEquipment}=require('./loadout/equipment_borrowing');
const {createFleetPlanner}=require('../domain/fleet/fleet_plan');
const {openingASW}=require('../domain/combat/opening_asw');
const {openingTorpedo}=require('./scoring');
const practiceAir=require('./practice_air_policy');
const filters=require('../config/recommendation_filters');
const practiceError=(code,message,details)=>Object.assign(Error(message),{code,details});
const first=v=>Number(Array.isArray(v)?v[0]:v)||0;
const isAutomaticLevel99=ship=>Number(ship?.api_lv)===99;
const isMarried=ship=>Number(ship?.api_lv)>99;
// Large, low-level battleships benefit from training without risking a long
// repair. This is a search hint, not an estimate of actual repair cost.
const isHeavyTraining=row=>!!row&&[8,9,10,12].includes(row.stype)&&row.level>1&&row.level<75&&row.fuel+row.ammo>=350;
function opponentProfile(store,opponent){
  if(!Array.isArray(opponent?.ships)||!opponent.ships.length)return {known:false,submarines:0,carriers:0,ships:[]};
  const ships=opponent.ships.map(ship=>({...ship,master:store.const.$ships?.[ship.masterId]}));
  if(ships.some(ship=>!ship.master))return {known:false,submarines:0,carriers:0,ships};
  return {known:true,ships,submarines:ships.filter(s=>[13,14].includes(Number(s.master.api_stype))).length,
    carriers:ships.filter(s=>[7,11,18].includes(Number(s.master.api_stype))).length};
}
// An incomplete master record must not be mistaken for a lightly armoured ship.
function opponentMaxArmor(enemy){
  if(!enemy.known||!enemy.ships.length)return null;
  const values=enemy.ships.map(({master})=>{
    const raw=Array.isArray(master.api_souk)?master.api_souk[1]:master.api_souk;
    if(raw===null||raw===undefined||typeof raw==='boolean'||(typeof raw==='string'&&!raw.trim()))return null;
    const value=Number(raw);
    return Number.isFinite(value)&&value>=0?value:null;
  });
  return values.some(value=>value===null)?null:Math.max(...values);
}
// A previously selected target can become unavailable after it leaves on an
// expedition or enters a dock. Explain which hull blocks the current plan.
function validatePracticeShips(store,ids){
  for(const id of ids){
    const ship=store.info.ships[id],master=store.const.$ships[ship?.api_ship_id],name=master?.api_name||`#${id}`;
    if(!ship||!master)throw practiceError('PRACTICE_SHIP_MISSING',`${name} 的舰娘资料不存在或尚未同步，请移除该舰或稍后重试`,{name,id});
    const fleet=(store.info.fleets||[]).findIndex(row=>Number(row.api_mission?.[0])!==0&&(row.api_ship||[]).includes(id));
    if(fleet>=0)throw practiceError('PRACTICE_SHIP_EXPEDITION',`${name} 正在第 ${fleet+1} 舰队远征，无法编入演习；请等待归航或取消选择`,{name,id,fleet:fleet+1});
    if(ship.api_situation===2||(store.info.repairs||[]).some(row=>Number(typeof row==='object'?row.api_ship_id:row)===id))
      throw practiceError('PRACTICE_SHIP_REPAIRING',`${name} 正在入渠修理，无法编入演习；请等待修理完成或取消选择`,{name,id});
  }
}
// Training selections are preferences, not manual pins. Start with as many
// distinct eligible hulls as fit, and let variants omit a target to compare
// alternative fleets. More than six targets remains an exclusive pool.
function practiceTrainingPlan(store,{fleet,capacity,targets,fixed,settings,variant='standard'}){
  const ids=fixed.map(slot=>slot.id),restrictedPool=targets.length>6;
  const selected=new Set(targets),remaining=targets.filter(id=>!ids.includes(id));
  if(restrictedPool&&ids.some(id=>!selected.has(id)))throw practiceError('PRACTICE_TRAINING_POOL_CONFLICT','固定舰娘不在优先培养名单中，请调整固定舰娘或培养名单');
  const omitted=/^omit-training:(\d+)$/.exec(variant),omittedId=omitted?Number(omitted[1]):null;
  const candidateContext=context(store,{fleet,fixedShipIds:ids,automaticFilters:settings,selectionOverrideIds:targets},1);
  const families=new Set(ids.map(id=>shipFamilyKey(candidateContext.byId.get(id)))),priority=[];
  if(!restrictedPool)for(const id of remaining){
    if(id===omittedId||priority.length>=capacity-ids.length)continue;
    const row=candidateContext.byId.get(id);if(!row?.available)continue;
    const family=shipFamilyKey(row);if(families.has(family))continue;
    families.add(family);priority.push(id);
  }
  const flexible=!restrictedPool&&priority.length!==remaining.length;
  return {restrictedPool,flexible,selected,priority,required:[...ids,...priority]};
}
function recommendPracticeCandidate(store,{fleet=1,slots=[],settings,opponent,capacity=6,trainingShipIds}={},variant='standard'){
  if(!Number.isInteger(capacity)||capacity<1||capacity>6)throw practiceError('PRACTICE_CAPACITY_INVALID','演习舰队规模应为 1 至 6 艘');
  if(!Array.isArray(slots))throw practiceError('PRACTICE_DRAFT_INVALID','舰队草稿格式无效');
  if(trainingShipIds!==undefined&&(!Array.isArray(trainingShipIds)||trainingShipIds.some(id=>!Number.isSafeInteger(id)||id<=0)||new Set(trainingShipIds).size!==trainingShipIds.length))
    throw practiceError('PRACTICE_TRAINING_INVALID','目标练级舰娘须为不重复的舰娘实例 ID');
  const explicitTargets=trainingShipIds!==undefined, targets=trainingShipIds||[];
  const options=filters.normalizeGroup('practice',settings),fixed=slots.filter(s=>s&&(!explicitTargets||s.pin||Object.keys(s.keep||{}).length)),ids=fixed.map(s=>s.id);
  if(fixed.length>capacity)throw practiceError('PRACTICE_FIXED_OVER_CAPACITY',`当前已选 ${fixed.length} 艘舰娘，超过设定的 ${capacity} 艘；请调整舰队规模或移除舰娘`,{count:fixed.length,capacity});
  if(slots.slice(capacity).some(s=>s&&fixed.includes(s)))throw practiceError('PRACTICE_POSITION_OVER_CAPACITY',`已选舰娘的舰位超过 ${capacity} 艘，请调整舰队`,{capacity});
  const actual=store;store=filters.planningStore(store,options);
  validatePracticeShips(store,ids);
  const {restrictedPool,flexible,selected:targetSet,priority,required}=practiceTrainingPlan(store,{fleet,capacity,targets,fixed,settings:options,variant});
  // If every preference became unavailable, explain the first stale entry.
  // Otherwise it is just an ineligible preference, not a failed fixed ship.
  if(!restrictedPool&&targets.length&&!ids.length&&!priority.length&&variant==='standard')validatePracticeShips(store,[targets[0]]);
  validatePracticeShips(store,required);
  const ctx=context(store,{fleet,fixedShipIds:required,automaticFilters:options,...restrictedPool||flexible?{selectionOverrideIds:targets}:{}},1),enemy=opponentProfile(store,opponent);
  if(restrictedPool)ctx.roster=ctx.roster.filter(row=>targetSet.has(row.id));
  const positions=Array(capacity).fill(null);
  slots.slice(0,capacity).forEach((slot,index)=>{if(slot&&(fixed.includes(slot)||targetSet.has(slot.id)&&(!flexible||required.includes(slot.id))&&ctx.byId.get(slot.id)?.available))positions[index]=slot;});
  if(!restrictedPool)for(const id of priority)if(!positions.some(s=>s?.id===id))positions[positions.indexOf(null)]={id};
  // Previous automatic choices are optional: retain their positions when
  // possible, but never let them displace a manually selected training ship.
  const omitted=/^omit-training:(\d+)$/.exec(variant),omittedId=omitted?Number(omitted[1]):null;
  if(explicitTargets&&variant!=='refresh'&&variant!=='opening')for(const [index,slot] of slots.slice(0,capacity).entries()){
    if(!slot||slot.id===omittedId||restrictedPool&&!targetSet.has(slot.id)||positions.some(s=>s?.id===slot.id)||!ctx.byId.get(slot.id)?.available||isAutomaticLevel99(ctx.byId.get(slot.id)?.ship)||isMarried(ctx.byId.get(slot.id)?.ship))continue;
    if(variant===`replace:${index}`)continue;
    if(['standard','no-carrier'].includes(variant)&&[7,11,18].includes(ctx.byId.get(slot.id).stype))continue;
    if(variant==='light-refresh'&&[8,9,10,12].includes(ctx.byId.get(slot.id).stype))continue;
    if(variant==='heavy-training')continue;
    const family=shipFamilyKey(ctx.byId.get(slot.id));
    if(positions.some(s=>s&&shipFamilyKey(ctx.byId.get(s.id))===family))continue;
    const place=positions[index]===null?index:positions.indexOf(null);
    if(place>=0)positions[place]=slot;
  }
  const chosen=positions.filter(Boolean),initialChosenCount=chosen.length,families=new Set(chosen.map(s=>shipFamilyKey(ctx.byId.get(s.id))));
  const replacedIndex=/^replace:(\d+)$/.exec(variant);
  const replacedId=replacedIndex?slots[Number(replacedIndex[1])]?.id:undefined;
  const eligibleRoster=ctx.roster.filter(row=>!isAutomaticLevel99(row.ship)||targetSet.has(row.id));
  const rows=eligibleRoster.filter(row=>!families.has(shipFamilyKey(row))&&row.id!==omittedId&&
    (required.includes(replacedId)||row.id!==replacedId));
  const pureAsw=enemy.known&&enemy.submarines===enemy.ships.length;
  const mixedAsw=enemy.known&&enemy.submarines>0&&!pureAsw;
  const inventoryAll=availableEquipment(store);
  const profile=enemy.known?{area:'practice',targetNodes:['P'],
    mapPreview:{nodes:[{id:'P',kind:pureAsw?'asw':'battle',submarines:{maximum:enemy.submarines}}]},
    counts:{asw:{maximum:pureAsw?1:0},surface:{maximum:pureAsw?0:1}}}:null;
  // Test actual legal equipment instead of assuming a high ASW stat implies
  // opening ASW. Held equipment on other ships is unavailable to this trial.
  const roleFits=new Map();
  const roleFit=row=>{
    if(roleFits.has(row.id))return roleFits.get(row.id);
    let result=null;
    try{
      const held=fixed.filter(s=>s.id!==row.id),reserved=new Set(held.flatMap(s=>Object.keys(s.keep||{}).filter(k=>s.keep[k]).map(k=>k==='ex'?s.ex:s.slots?.[k])).filter(id=>id>0));
      const inventory=practiceAir.usableEquipment(equipmentForFleet(inventoryAll,[...chosen,{id:row.id}],options).filter(item=>!reserved.has(item.id)));
      const own=fixed.filter(s=>s.id===row.id),blank=emptyLoadout(store,schemeOf(fleet,[{id:row.id}]),own);
      let fitted=completeCombatLoadout(store,blank,inventory,{area:'practice',asw:enemy.submarines>0,pureAsw,profile,heldSlots:own,daySpotting:false}).ships[0];
      const before={slots:row.ship.api_slot,ex:row.ship.api_slot_ex};
      let asw=openingASW(store,{id:row.id,ship:row.ship,master:row.master,before,after:fitted}).eligible===true;
      const torpedo=openingTorpedo(store,[row],{ships:[fitted]}).count>0;
      if(!asw&&mixedAsw&&[1,2,3,4,21,22].includes(row.stype)){
        const dedicated=completeCombatLoadout(store,blank,inventory,{area:'practice',asw:true,pureAsw:true,profile,heldSlots:own}).ships[0];
        if(openingASW(store,{id:row.id,ship:row.ship,master:row.master,before,after:dedicated}).eligible===true){fitted=dedicated;asw=true;}
      }
      result={fitted,asw,torpedo};
    }catch(_){/* An incomplete inventory cannot establish a usable role. */}
    roleFits.set(row.id,result);return result;
  };
  const planeTypes=new Set(inventoryAll.map(item=>Number(item.master?.api_type?.[2])));
  const standardStyle=['standard','katori','low-power','balanced','light-refresh','no-carrier','heavy-training'].includes(variant)||!!replacedIndex;
  const canFieldCarrier=!standardStyle&&enemy.known&&!pureAsw&&enemy.carriers>0&&planeTypes.has(6)&&[7,8,57,58].some(t=>planeTypes.has(t));
  const isCarrier=row=>!!row&&[7,11,18].includes(row.stype)&&row.master.api_maxeq?.some(n=>Number(n)>0);
  const isAsw=row=>!!row&&[1,2,3,21,22].includes(row.stype)&&first(row.ship.api_taisen)>=35;
  const isKatori=row=>!!row&&row.stype===21;
  // Low-consumption ship types: DD, DE, CL, CT. Excludes BB, CV and other heavy
  // hulls that burn fuel and ammo (or bauxite) disproportionately in practice.
  const isLowPower=row=>!!row&&[1,2,3,21].includes(row.stype);
  const mixedAswWeight=mixedAsw?(standardStyle?1.2:Math.min(.6,enemy.submarines/enemy.ships.length*1.2)):0;
  // A bounded, linear heuristic gradually favours torpedoes and lighter hulls
  // against less armour. The endpoints are tuning choices, not game rules.
  // The balanced variant provides a firepower-oriented alternative to the
  // battle forecast; unknown armour falls back to the balanced weights.
  const maxEnemyArmor=opponentMaxArmor(enemy);
  const lightPreference=variant==='balanced'||maxEnemyArmor===null?0:Math.max(0,Math.min(1,(150-maxEnemyArmor)/100));
  const torpedoWeight=0.65+0.35*lightPreference;
  const bbPenalty=60*lightPreference;
  const strength=row=>pureAsw?([1,2,3,4,21,22].includes(row.stype)?100+first(row.ship.api_taisen)*2:Math.max(0,first(row.ship.api_taisen))):
    first(row.ship.api_karyoku)+first(row.ship.api_raisou)*torpedoWeight+first(row.ship.api_taiku)*.3+
    first(row.ship.api_taisen)*mixedAswWeight-([7,11,18].includes(Number(row.master.api_stype))?80:0)-
    ([8,9,10,12].includes(Number(row.master.api_stype))?bbPenalty:0);
  for(let n=chosen.length;n<capacity;n++){
    let candidates=rows.filter(row=>!families.has(shipFamilyKey(row)));if(!candidates.length)break;
    if(variant==='no-carrier'||variant==='standard'&&!enemy.known){
      const surface=candidates.filter(row=>![7,11,18].includes(row.stype));
      if(surface.length)candidates=surface;
    }
    if(variant==='heavy-training'&&!chosen.some(slot=>isHeavyTraining(ctx.byId.get(slot.id)))){
      const trainees=candidates.filter(isHeavyTraining);
      if(trainees.length)candidates=trainees;
    }
    // katori variant: seed available training cruisers first, before any other
    // strength-based selection. They unlock the 1.2x-1.6x XP bonus fleet-wide.
    if(variant==='katori'){
      const katoriFree=candidates.filter(isKatori);
      if(katoriFree.length&&!chosen.some(slot=>isKatori(ctx.byId.get(slot.id)))){
        const slotsLeft=capacity-chosen.length;
        for(const k of katoriFree.slice(0,Math.min(2,slotsLeft))){
          if(!families.has(shipFamilyKey(k))){candidates=[k];break;}
        }
      }
    }
    if(variant==='low-power'){
      const low=candidates.filter(isLowPower);
      if(low.length)candidates=low;
    }
    if(variant==='light-refresh'){
      const light=candidates.filter(row=>[1,2,3,4,21,22].includes(row.stype));
      if(light.length)candidates=light;
    }
    if(variant==='opening'){
      const hasAsw=chosen.some(slot=>roleFit(ctx.byId.get(slot.id))?.asw);
      const hasTorpedo=chosen.some(slot=>roleFit(ctx.byId.get(slot.id))?.torpedo);
      // Try high-ASW small hulls first, but evaluate actual fitted capability.
      // Keep the search bounded; automatic-ASW hulls are tried before stats.
      const bareAsw=row=>{const state={slots:row.ship.api_slot||[],ex:row.ship.api_slot_ex};
        return openingASW(store,{id:row.id,ship:row.ship,master:row.master,before:state,after:{slots:[],ex:-1}}).eligible===true;};
      if(enemy.submarines>0&&!hasAsw){
        const shortlist=candidates.filter(row=>[1,2,3,4,21,22].includes(row.stype)).sort((a,b)=>Number(bareAsw(b))-Number(bareAsw(a))||first(b.ship.api_taisen)-first(a.ship.api_taisen)).slice(0,64);
        const escorts=[];for(const row of shortlist)if(roleFit(row)?.asw){escorts.push(row);if(escorts.length===6)break;}
        if(escorts.length)candidates=escorts;
      }else if(!pureAsw&&!hasTorpedo){
        const shortlist=candidates.filter(row=>[3,4,13,14,16].includes(row.stype))
          .sort((a,b)=>first(b.ship.api_raisou)-first(a.ship.api_raisou)).slice(0,64);
        const torpedoes=[];for(const row of shortlist)if(roleFit(row)?.torpedo){torpedoes.push(row);if(torpedoes.length===6)break;}
        if(torpedoes.length)candidates=torpedoes;
      }
    }else if(canFieldCarrier&&!chosen.some(slot=>isCarrier(ctx.byId.get(slot.id)))){
      const carriers=candidates.filter(isCarrier);if(carriers.length)candidates=carriers;
    }else if(!standardStyle&&mixedAsw&&n>=2){
      const needed=Math.min(3,enemy.submarines),existing=chosen.filter(slot=>isAsw(ctx.byId.get(slot.id))).length;
      if(existing<needed){const escorts=candidates.filter(isAsw);if(escorts.length)candidates=escorts;}
    }
    const max=Math.max(...candidates.map(strength));
    // Scale the number of anchor slots (picked by raw strength) with the
    // observed opponent fleet size. More enemy ships means more incoming
    // fire and a higher firepower floor to keep S+A ≥ 90%.
    // 1–2 enemies → 1 anchor; 3–4 → 2; 5–6 → 3.
    const opponentSize=enemy.known?enemy.ships.length:1;
    const requiredAnchors=opponentSize>=5?3:opponentSize>=3?2:1;
    // Count chosen ships that pass the anchor strength threshold (~top 40%).
    const maxRosterStrength=Math.max(...eligibleRoster.map(strength))||1;
    const strongCount=chosen.filter(s=>{const r=ctx.byId.get(s.id);return r&&strength(r)>=maxRosterStrength*.4;}).length;
    const needsAnchor=strongCount<requiredAnchors||(variant==='light-refresh'&&n===initialChosenCount);
    candidates.sort((a,b)=>{
      const score=row=>{
        if(needsAnchor)return strength(row)*(isMarried(row.ship)?0.8:1);
        // After anchors are filled: reward low level (= growth potential) and
        // low cost. Exclude hulls below 35% of the max strength floor.
        if(strength(row)<max*.35)return -Infinity;
        const lv=Number(row.ship.api_lv)||0;
        // Level 1 ships are nearly unusable and often just built/received; avoid
        // them unless the player explicitly added them as a training target.
        const isTarget=targets.includes(row.id);
        if(lv<=1&&!isTarget)return -Infinity;
        // Carriers bring attack aircraft that suffer heavy bauxite loss under
        // anti-air fire. Penalise them strongly outside the anchor slot.
        const isCarrierHull=[7,11,18].includes(row.stype);
        const levelBonus=Math.max(0,100-Math.min(100,lv))*1.2;
        const costPenalty=Math.max(0,row.fuel+row.ammo-100)*.3;
        const carrierPenalty=isCarrierHull?80:0;
        return levelBonus-costPenalty-carrierPenalty+(isKatori(row)?30:0)-(isMarried(row.ship)?20:0);
      };
      return score(b)-score(a)||Number(a.ship.api_lv)-Number(b.ship.api_lv)||a.id-b.id;
    });
    const row=candidates[0];families.add(shipFamilyKey(row));const next={id:row.id};chosen.push(next);positions[positions.indexOf(null)]=next;
  }
  if(!chosen.length)throw practiceError('PRACTICE_NO_SHIPS','没有符合演习设置的可用舰娘');
  if(positions.some((slot,index)=>slot===null&&positions.slice(index+1).some(Boolean)))throw practiceError('PRACTICE_POSITIONS_UNAVAILABLE','可用舰娘不足，无法保留已选舰娘的位置');
  const ordered=positions.filter(Boolean),raw=schemeOf(fleet,ordered),held=fixed.map(s=>({...s,keep:s.keep||{}}));
  const inventory=equipmentForFleet(inventoryAll,chosen,options);
  // Practice is a single encounter, not a normal-map route. Inventing a
  // route here makes shared loadout code look for nonexistent route data.
  const blank=emptyLoadout(store,raw,held);
  if(variant==='opening'&&enemy.submarines>0){
    const used=new Set(blank.ships.flatMap(s=>[...s.slots,s.ex]).filter(id=>id>0));
    const allowed=new Set(inventory.map(item=>item.id));
    for(const entry of blank.ships){
      const row=ctx.byId.get(entry.id),fit=roleFit(row);if(!fit?.asw)continue;
      const gear=fit.fitted.slots.map((id,k)=>({id,k,type:Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2])}))
        .filter(item=>[14,15,40].includes(item.type));
      if(gear.some(item=>!allowed.has(item.id)||(used.has(item.id)&&entry.slots[item.k]!==item.id)||(entry.slots[item.k]>0&&entry.slots[item.k]!==item.id)))continue;
      for(const item of gear){entry.slots[item.k]=item.id;used.add(item.id);}break;
    }
  }
  const usable=practiceAir.usableEquipment(inventory);
  const scheme=practiceAir.fitPracticeAir(store,blank,usable,enemy,held,(stock,daySpotting)=>
    completeCombatLoadout(store,blank,stock,{area:'practice',asw:enemy.submarines>0,pureAsw,profile,heldSlots:held,daySpotting}));
  assertFleetEquipment(scheme,inventory,options);createFleetPlanner(()=>store).preview('fleet',scheme);
  let planningOnly=false;
  if(actual!==store)try{createFleetPlanner(()=>actual).preview('fleet',scheme);}catch(_){planningOnly=true;}
  return {scheme,enemyKnown:enemy.known,planningOnly};
}
// Compare a small set of legal, independently refitted fleets. The battle
// model assumes opponent equipment; use it only for relative ranking, never
// as a guaranteed victory rate. Unknown projections keep the original plan.
function recommendPractice(store,args={}){
  // A manual replacement keeps every chosen hull and position; only refit it.
  // Do not run the fleet-variant search or introduce unselected training ships.
  const {resolvePracticeCodes}=require('../domain/quests/practice_quests');
  const quests=resolvePracticeCodes(args.questCodes||[]),{createQuestChecker,questSeeds}=require('./quest_constraints');
  const questMatches=createQuestChecker(store,quests),enemy=opponentProfile(store,args.opponent);
  const forecast=require('../domain/combat/practice_forecast'),resources=require('../domain/combat/practice_resources');
  const practiceExp=require('../domain/combat/practice_experience');
  // Evaluate by growth-weighted net XP: higher-level escorts get less weight,
  // bauxite is weighted 5x (hard to restore), and low win rates
  // soften the score so a cheap fragile fleet cannot win on cost alone.
  const evaluate=(result,{samples=256}={})=>{
    const prediction=forecast.estimate(store,result.scheme,enemy,{samples});
    if(prediction.status!=='estimated')return null;
    const xp=practiceExp.estimateFromScenarios(store,result.scheme,args.opponent,prediction.xpScenarios);
    if(xp.status!=='estimated')return null;
    const cost=resources.estimate(store,result.scheme,{enemy});
    // Explicit training targets always get their full 3x weight. For automatic
    // escorts, taper the value gradually after level 75 instead of treating a
    // nearly level-99 ship like a low-level trainee or assuming 99 is a cap.
    const trainingSet=new Set(args.trainingShipIds||[]),manualSet=new Set((args.slots||[]).filter(slot=>slot&&(args.trainingShipIds===undefined||slot.pin||Object.keys(slot.keep||{}).length)).map(slot=>slot.id));
    const entries=result.scheme.ships;
    const growthWeighted=xp.expectedPerShip.reduce((sum,shipXp,i)=>{
      const ship=store.info.ships[entries[i].id];
      const lv=Number(ship?.api_lv)||0;
      const w=trainingSet.has(entries[i].id)?3:lv>99&&!manualSet.has(entries[i].id)?0.1:Math.max(.2,Math.min(1,(100-lv)/25));
      return sum+shipXp*w;
    },0);
    // MVP bonus: reward configurations where a training target is the MVP.
    // Count how often trainingShipIds[0] lands at mvpIndex across scenarios.
    const primaryTarget=args.trainingShipIds?.[0];
    let mvpRate=0;
    if(primaryTarget&&prediction.xpScenarios?.length){
      const primaryPos=entries.findIndex(e=>e.id===primaryTarget);
      if(primaryPos>=0){
        const mvpCount=prediction.xpScenarios.filter(s=>s.ownHp[primaryPos]>0&&s.mvpIndex===primaryPos).length;
        mvpRate=mvpCount/prediction.xpScenarios.length;
      }
    }
    // Supply cost: fuel + ammo + bauxite*5 (aluminium is hard to restore).
    const fuel=cost.status==='known'?cost.fuel:0;
    const ammo=cost.status==='known'?(cost.ammoDay+cost.ammoNight)/2:0;
    const bauxite=cost.status==='known'&&cost.bauxite?cost.bauxite.max:0;
    const supply=fuel+ammo+bauxite*5;
    // Win-rate gate: target S+A ≥ 90%. Below the target the growth XP is
    // penalised quadratically so fleets that miss the threshold cannot win
    // on raw XP alone. B-rank counts for the win but not for the SA target.
    const p=Object.fromEntries(prediction.rows.map(row=>[row.label,row.count/prediction.samples]));
    const saRate=(p.S||0)+(p.A||0);
    const winRate=saRate+(p.B||0);
    const WIN_TARGET=0.9;
    const softCapped=saRate>=WIN_TARGET?growthWeighted:growthWeighted*Math.pow(saRate/WIN_TARGET,2);
    // mvpRate bonus: a configuration where the primary training target reliably
    // takes MVP is worth a meaningful bump — each extra MVP doubles that ship's
    // XP, which at 3x training weight is a 6x vs 3x difference per scenario.
    const mvpBonus=softCapped*mvpRate*0.5;
    return {growthWeighted,expectedTotal:xp.expectedTotal,supply,winRate,saRate,mvpRate,
      netScore:softCapped+mvpBonus-supply*0.01,expectedPerShip:xp.expectedPerShip};
  };
  const refine=(result,baseline)=>{
    if(!enemy.known||!enemy.ships.length||!baseline)return result;
    const settings=filters.normalizeGroup('practice',args.settings),planning=filters.planningStore(store,settings);
    const inventory=practiceAir.usableEquipment(equipmentForFleet(availableEquipment(planning),result.scheme.ships,settings));
    let candidates=require('./loadout/equipment_economy').variants(planning,result.scheme,inventory,args.slots||[]);
    if(!candidates.length)return result;
    const badges=require('../domain/combat/ship_mechanisms').fleetMechanisms;
    const signature=scheme=>new Map([...badges(planning,scheme.ships,undefined,undefined,{practice:true})].map(([id,rows])=>[id,
      rows.filter(row=>['ready','conditional'].includes(row.state)).map(row=>[row.key,row.label,row.variant||'',row.tier||0].join(':'))]));
    let required,originalSteps;try{required=signature(result.scheme);originalSteps=createFleetPlanner(()=>planning).preview('fleet',result.scheme).equipment.steps.length;}catch(_){return result;}
    let current=result,budget=6;
    while(candidates.length&&budget>0){let improved=false;
    for(const candidate of candidates){if(budget--<=0)break;try{
      const plan=createFleetPlanner(()=>planning).preview('fleet',candidate.scheme);
      if(plan.equipment.steps.length>originalSteps+1)continue;
      if(!result.planningOnly&&planning!==store)createFleetPlanner(()=>store).preview('fleet',candidate.scheme);
      if(!questMatches(candidate.scheme))continue;
      // The forecast currently uses a fixed hit reference and does not model
      // equipment blue bonuses. Do not trade away either for a cheaper item.
      const combat=require('./loadout/combat_value');
      if(result.scheme.ships.some((original,i)=>{
        const changed=candidate.scheme.ships[i];if(JSON.stringify(original)===JSON.stringify(changed))return false;
        const oldTarget=combat.targetFor(planning,original),newTarget=combat.targetFor(planning,changed);
        const oldBlue=combat.blueStats(planning,oldTarget),newBlue=combat.blueStats(planning,newTarget);
        const oldStats=combat.plannedStats(planning,original),newStats=combat.plannedStats(planning,changed);
        const oldFit=combat.gunFit(planning,original),newFit=combat.gunFit(planning,changed);
        return !oldBlue.known||!newBlue.known||['firePower','torpedo','antiAir','avoid','accuracy','armor'].some(key=>newBlue[key]<oldBlue[key])||
          !oldFit.known||!newFit.known||newStats.accuracy+newFit.value<oldStats.accuracy+oldFit.value;
      }))continue;
      const actual=signature(candidate.scheme);
      if([...required].some(([id,rows])=>rows.some(row=>!actual.get(id)?.includes(row))))continue;
      const next={...result,scheme:candidate.scheme},metrics=evaluate(next);
      if(!metrics||metrics.saRate+1e-9<baseline.saRate||metrics.winRate+1e-9<baseline.winRate||
        metrics.supply>baseline.supply||metrics.growthWeighted<baseline.growthWeighted*.995||
        metrics.netScore<baseline.netScore-Math.max(1,Math.abs(baseline.netScore))*.005||
        metrics.mvpRate+0.01<baseline.mvpRate)continue;
      current=next;improved=true;break;
    }catch(error){require('./candidate_diagnostics').candidateFailure('practice',error);/* retain the combat-ready outfit */}}
    if(!improved)break;
    candidates=require('./loadout/equipment_economy').variants(planning,current.scheme,inventory,args.slots||[],budget);
    }
    return current;
  };
  if(args.equipmentOnly){
    const result=recommendPracticeCandidate(store,args,'opening');let metrics=null;
    if(enemy.known)try{metrics=evaluate(result);}catch(_){}
    return refine(result,metrics);
  }
  const targets=new Set(args.trainingShipIds||[]);
  const optionalCarriers=result=>result.scheme.ships.filter(entry=>{
    const master=store.const.$ships?.[store.info.ships[entry.id]?.api_ship_id];
    return [7,11,18].includes(Number(master?.api_stype))&&!targets.has(entry.id)&&
      !(args.slots||[]).some(slot=>slot?.id===entry.id&&(args.trainingShipIds===undefined||slot.pin||Object.keys(slot.keep||{}).length));
  }).length;
  const retainsTargets=(candidate,current)=>current.scheme.ships.every(entry=>!targets.has(entry.id)||candidate.scheme.ships.some(ship=>ship.id===entry.id));
  let base=recommendPracticeCandidate(store,args,'standard');
  if(quests.length){
    const baseMeetsQuests=questMatches(base.scheme);
    const settings=filters.normalizeGroup('practice',args.settings),planning=filters.planningStore(store,settings),slots=args.slots||[],targets=args.trainingShipIds||[];
    const fixed=slots.filter(slot=>slot&&(args.trainingShipIds===undefined||slot.pin||Object.keys(slot.keep||{}).length));
    const capacity=args.capacity??6,plan=practiceTrainingPlan(planning,{fleet:args.fleet??1,capacity,targets,fixed,settings});
    const {restrictedPool,flexible,selected:targetSet,priority,required}=plan;
    const ctx=context(planning,{fleet:args.fleet??1,fixedShipIds:required,automaticFilters:settings,...restrictedPool||flexible?{selectionOverrideIds:targets}:{}},1),holds=Array(capacity).fill(null);
    const questCtx={...ctx,fixed:fixed.map(slot=>slot.id),roster:ctx.roster.filter(row=>(!restrictedPool||targetSet.has(row.id))&&(!isAutomaticLevel99(row.ship)||required.includes(row.id)||targetSet.has(row.id)))};
    slots.slice(0,capacity).forEach((slot,index)=>{if(slot&&(fixed.includes(slot)||!restrictedPool&&priority.includes(slot.id)))holds[index]={...slot,pin:true};});
    if(!restrictedPool)for(const id of priority)if(!holds.some(slot=>slot?.id===id)){const index=holds.indexOf(null);if(index<0)throw practiceError('PRACTICE_QUEST_CONFLICT','预选舰娘与任务条件冲突');holds[index]={id,pin:true,keep:{}};}
    // Try the preferred training hulls first, then relax them if the task
    // needs different ships. Manual pins keep their positions and equipment.
    const relaxed=holds.map(slot=>slot&&fixed.some(item=>item.id===slot.id)?slot:null);
    let candidate=baseMeetsQuests?base:null,candidateMetrics=null;
    if(candidate&&enemy.known)try{candidateMetrics=evaluate(candidate,{samples:128});}catch(_){}
    const consider=(result,metrics)=>{
      const fewer=candidate?optionalCarriers(result)-optionalCarriers(candidate):0;
      const comparable=metrics&&candidateMetrics&&metrics.saRate>=candidateMetrics.saRate-.03&&metrics.winRate>=candidateMetrics.winRate-.03;
      const reverseComparable=metrics&&candidateMetrics&&candidateMetrics.saRate>=metrics.saRate-.03&&candidateMetrics.winRate>=metrics.winRate-.03;
      if(!candidate||metrics&&!candidateMetrics||fewer<0&&retainsTargets(result,candidate)&&(!metrics&&!candidateMetrics||comparable)||
        metrics&&candidateMetrics&&!(fewer>0&&retainsTargets(candidate,result)&&reverseComparable)&&metrics.netScore>candidateMetrics.netScore&&
        metrics.saRate>=candidateMetrics.saRate-.01&&metrics.winRate>=candidateMetrics.winRate-.01){candidate=result;candidateMetrics=metrics;}
    };
    // Keep the existing strength-oriented beam, but also reserve a small
    // growth-oriented beam for an eligible training cruiser. Otherwise high
    // level variants can crowd out both low-level quest ships and XP bonuses.
    const isTrainer=row=>row?.stype===21&&/^(香取|鹿島)(改)?$/.test(String(row.name||'').normalize('NFKC').replace(/\s/g,''));
    const tier=level=>level>=100?4:level>=60?3:level>=30?2:level>=10?1:0;
    const trainerPool=questCtx.roster.filter(row=>isTrainer(row)&&!isAutomaticLevel99(row.ship)&&!required.includes(row.id)&&
      Number(row.ship.api_lv)>1&&!required.some(id=>shipFamilyKey(questCtx.byId.get(id))===shipFamilyKey(row)))
      .sort((a,b)=>tier(b.level)-tier(a.level)||Number(isMarried(a.ship))-Number(isMarried(b.ship))||a.level-b.level||a.id-b.id);
    const trainers=[],trainerFamilies=new Set();
    for(const row of trainerPool){const family=shipFamilyKey(row);if(trainerFamilies.has(family))continue;
      trainers.push(row);trainerFamilies.add(family);if(trainers.length===2)break;}
    const growthRank=row=>{const lv=Number(row.ship.api_lv)||0;return (targetSet.has(row.id)?100000:0)+(lv<=1&&!required.includes(row.id)?-100000:(100-Math.min(100,lv))*1000)+Math.min(999,row.power%1000);};
    const usableSeeds=(rows,limit)=>rows.filter(row=>row.length<=capacity).sort((a,b)=>b.length-a.length).slice(0,limit);
    for(const locked of [holds,...(holds.some((slot,i)=>slot&&!relaxed[i])?[relaxed]:[])]){
      const common={heldSlots:locked},main=baseMeetsQuests?[]:usableSeeds(questSeeds(planning,questCtx,common,quests),12);
      // The strength-ranked quest beam can be saturated by carriers. Reserve
      // a separate legal beam with optional carriers removed so that the
      // ordinary fleet comparison actually sees a quest-compliant alternative.
      const surfaceCtx={...questCtx,roster:questCtx.roster.filter(row=>![7,11,18].includes(row.stype)||required.includes(row.id)||targetSet.has(row.id))};
      const surface=(!candidate||optionalCarriers(candidate)>0)&&surfaceCtx.roster.length<questCtx.roster.length?
        usableSeeds(questSeeds(planning,surfaceCtx,common,quests),8):[];
      const growth=[];
      if(required.length<capacity){
        for(const trainer of trainers){const ctxWithTrainer={...questCtx,fixed:[...questCtx.fixed,trainer.id]};
          growth.push(...usableSeeds(questSeeds(planning,ctxWithTrainer,common,quests,{rankPower:growthRank}),3));}
        // Tight tasks may leave no room for a trainer; still consider growth
        // variants of the mandatory ships without relaxing any quest rule.
        if(!growth.length)growth.push(...usableSeeds(questSeeds(planning,questCtx,common,quests,{rankPower:growthRank}),4));
      }
      const seen=new Set();
      for(const rows of [...main,...growth,...surface]){const key=rows.map(row=>row.id).join(',');if(seen.has(key))continue;seen.add(key);try{
        const draft=rows.map((row,index)=>locked[index]?.id===row.id?locked[index]:{id:row.id,pin:true,keep:{}});
        const result=recommendPracticeCandidate(store,{...args,slots:draft},'standard');if(!questMatches(result.scheme))continue;
        let metrics=null;if(enemy.known)try{metrics=evaluate(result,{samples:128});}catch(_){}
        consider(result,metrics);
      }catch(_){/* A seed may conflict with equipment availability; try the next. */}}
      if(candidate)break;
    }
    if(!candidate){
      const excludedFleetShips=require('./practice_quest_diagnostics').excludedFleetShips(store,quests,ctx,questCtx.roster,settings,
        {restrictedPool,selected:targetSet,required});
      throw practiceError('PRACTICE_QUEST_NO_FLEET','未找到同时满足所选演习任务和固定舰娘的编成，请检查舰娘、装备与筛选设置',
        excludedFleetShips.length?{excludedFleetShips}:undefined);
    }
    base=candidate;
  }
  if(!enemy.known||!enemy.ships.length)return base;
  const pureAsw=enemy.submarines===enemy.ships.length;
  // katori: prioritise available training cruisers for the XP bonus.
  // low-power: prefer low-consumption ship types (DD/CL) over BB/CV.
  const variants=['katori','low-power','no-carrier','heavy-training'];
  variants.unshift('opening');
  if(Array.isArray(args.trainingShipIds)&&args.trainingShipIds.length<=6)
    variants.push(...args.trainingShipIds.map(id=>`omit-training:${id}`));
  if(!pureAsw)variants.push('balanced');
  if(!pureAsw&&(enemy.submarines>0||enemy.carriers>0))variants.push('roles');
  if(args.trainingShipIds!==undefined&&Array.isArray(args.slots)&&args.slots.some(slot=>slot&&!slot.pin&&!Object.keys(slot.keep||{}).length&&
    !args.trainingShipIds.includes(slot.id)))variants.push('refresh');
  let optionalBattleship=false;
  if(Array.isArray(args.trainingShipIds)&&Array.isArray(args.slots))args.slots.forEach((slot,index)=>{
    if(!slot||slot.pin||Object.keys(slot.keep||{}).length||args.trainingShipIds.includes(slot.id))return;
    const ship=store.info.ships[slot.id],master=store.const.$ships?.[ship?.api_ship_id];
    const battleship=[8,9,10,12].includes(Number(master?.api_stype));
    if(ship&&(Number(ship.api_lv)>=90||battleship))variants.push(`replace:${index}`);
    if(battleship)optionalBattleship=true;
  });
  if(optionalBattleship&&!pureAsw)variants.push('light-refresh');
  if(!pureAsw)variants.push('economy');
  // Judge the final fleet, not the single-ship trial: equipment may be
  // contested or a held slot may prevent a projected ability from triggering.
  const roles=result=>{
    let asw=false,torpedo=false;
    for(const entry of result.scheme.ships){
      const ship=store.info.ships[entry.id],master=store.const.$ships[ship.api_ship_id];
      const row={id:entry.id,ship,master,stype:Number(master.api_stype),level:Number(ship.api_lv)};
      if(enemy.submarines>0&&openingASW(store,{id:entry.id,ship,master,before:{slots:ship.api_slot,ex:ship.api_slot_ex},after:entry}).eligible===true)asw=true;
      if(!pureAsw&&openingTorpedo(store,[row],{ships:[entry]}).count>0)torpedo=true;
    }
    return {asw,torpedo};
  };
  const improveOrder=(initial,initialMetrics)=>{
    if(!initialMetrics)return {result:initial,metrics:initialMetrics};
    let result=initial,bestMetrics=initialMetrics;
    const candidates=require('./practice_order').practiceOrderCandidates(store,initial.scheme,args,enemy);
    for(const scheme of candidates){
      if(!questMatches(scheme))continue;
      const candidate={...initial,scheme};let metrics;try{metrics=evaluate(candidate);}catch(_){continue;}
      if(!metrics)continue;
      const tolerance=Math.max(1,Math.abs(initialMetrics.netScore))*.005;
      if(metrics.saRate+1e-9<initialMetrics.saRate||metrics.winRate+1e-9<initialMetrics.winRate||
        metrics.netScore<initialMetrics.netScore-tolerance||metrics.growthWeighted<initialMetrics.growthWeighted*.995||
        metrics.mvpRate+0.02<initialMetrics.mvpRate)continue;
      if(metrics.netScore>bestMetrics.netScore||
        Math.abs(metrics.netScore-bestMetrics.netScore)<=tolerance&&metrics.saRate>=bestMetrics.saRate&&metrics.winRate>=bestMetrics.winRate){
        result=candidate;bestMetrics=metrics;
      }
    }
    return {result,metrics:bestMetrics};
  };
  let best=base,bestMetrics=null;try{bestMetrics=evaluate(base);}catch(_){}
  ({result:best,metrics:bestMetrics}=improveOrder(best,bestMetrics));
  let bestRoles=roles(base);
  const seen=new Set([JSON.stringify(base.scheme)]);
  for(const variant of variants){
    let result,metrics;try{result=recommendPracticeCandidate(store,args,variant);const key=JSON.stringify(result.scheme);
      if(seen.has(key)||!questMatches(result.scheme))continue;seen.add(key);metrics=evaluate(result);}catch(_){continue;}
    const candidateRoles=roles(result);
    const rolePriority=enemy.submarines>0&&candidateRoles.asw!==bestRoles.asw?
      Number(candidateRoles.asw)-Number(bestRoles.asw):Number(candidateRoles.torpedo)-Number(bestRoles.torpedo);
    // Prefer a measurable forecast over an unknown one. Opening roles remain
    // a useful fallback when neither fleet can be evaluated, but must not
    // override a substantially better predicted result.
    if(metrics&&!bestMetrics){best=result;bestMetrics=metrics;bestRoles=candidateRoles;continue;}
    if(!metrics&&bestMetrics)continue;
    const comparable=metrics&&bestMetrics&&metrics.saRate>=bestMetrics.saRate-.03&&metrics.winRate>=bestMetrics.winRate-.03;
    if(!retainsTargets(result,best)&&(!metrics||
      metrics.saRate<=bestMetrics.saRate+.03&&metrics.winRate<=bestMetrics.winRate+.03))continue;
    const fewerCarriers=optionalCarriers(result)-optionalCarriers(best);
    if(fewerCarriers<0&&retainsTargets(result,best)&&(!metrics||comparable)){
      best=result;bestMetrics=metrics;bestRoles=candidateRoles;continue;
    }
    if(fewerCarriers>0&&retainsTargets(best,result)&&(!metrics||
      bestMetrics.saRate>=metrics.saRate-.03&&bestMetrics.winRate>=metrics.winRate-.03))continue;
    if(rolePriority>0){
      if(!metrics||comparable){best=result;bestMetrics=metrics;bestRoles=candidateRoles;}
      continue;
    }
    if(!metrics||rolePriority<0&&metrics.saRate<=bestMetrics.saRate+.03&&metrics.winRate<=bestMetrics.winRate+.03)continue;
    // Primary: net score (growth-weighted XP minus supply penalty). A variant
    // wins if it improves net score by more than 1%, or if it stays within 5%
    // of the growth XP while cutting supply by at least 20%.
    const better=metrics.netScore>bestMetrics.netScore*1.01;
    const comparableSuccess=(metrics.saRate>=.9||metrics.saRate>=bestMetrics.saRate)&&
      metrics.saRate>=bestMetrics.saRate-.03;
    const cheaper=comparableSuccess&&metrics.growthWeighted>=bestMetrics.growthWeighted*.95&&
      bestMetrics.supply>0&&metrics.supply<=bestMetrics.supply*.8;
    if(better||cheaper){best=result;bestMetrics=metrics;bestRoles=candidateRoles;}
  }
  // Compare low-level large ships against the final best legal fleet. Doing
  // this after the trainer/role variants lets a Katori XP bonus coexist with
  // a large-ship trainee instead of forcing a choice between the two.
  if(bestMetrics){
    const settings=filters.normalizeGroup('practice',args.settings),planning=filters.planningStore(store,settings),slots=args.slots||[];
    const fixed=slots.filter(slot=>slot&&(args.trainingShipIds===undefined||slot.pin||Object.keys(slot.keep||{}).length));
    const ctx=context(planning,{fleet:args.fleet??1,fixedShipIds:fixed.map(slot=>slot.id),automaticFilters:settings,
      selectionOverrideIds:args.trainingShipIds||[]},1);
    const restricted=(args.trainingShipIds||[]).length>6;
    const pool=ctx.roster.filter(row=>isHeavyTraining(row)&&(!restricted||targets.has(row.id))).sort((a,b)=>a.level-b.level||a.id-b.id);
    const trainees=[],families=new Set();
    for(const row of pool){const family=shipFamilyKey(row);if(families.has(family))continue;families.add(family);trainees.push(row);if(trainees.length===2)break;}
    for(const trainee of trainees){
      if(best.scheme.ships.some(entry=>entry.id===trainee.id))continue;
      const replaceable=best.scheme.ships.map((entry,index)=>({entry,index,ship:planning.info.ships[entry.id]}))
        .filter(({entry,ship})=>!targets.has(entry.id)&&!fixed.some(slot=>slot.id===entry.id)&&Number(ship?.api_lv)>trainee.level)
        .sort((a,b)=>Number(b.ship.api_lv)-Number(a.ship.api_lv));
      let trials=0;
      for(const {index} of replaceable){
        const proposed=best.scheme.ships.map((entry,i)=>i===index?{id:trainee.id}:entry);
        if(!questMatches({fleet:args.fleet??1,ships:proposed}))continue;
        if(trials++>=3)break;
        const draft=proposed.map(entry=>{
          const hold=fixed.find(slot=>slot.id===entry.id);
          return hold?{...hold,pin:true}:{id:entry.id,pin:true,keep:{}};
        });
        try{
          const result=recommendPracticeCandidate(store,{...args,slots:draft},'standard');
          if(!questMatches(result.scheme))continue;
          const metrics=evaluate(result);
          if(metrics&&metrics.saRate>=bestMetrics.saRate-.03&&metrics.winRate>=bestMetrics.winRate-.03&&
            metrics.netScore>bestMetrics.netScore*1.01&&metrics.growthWeighted>=bestMetrics.growthWeighted*.99){best=result;bestMetrics=metrics;}
        }catch(_){/* A constraint or held equipment may prevent replacement. */}
      }
    }
  }
  // Compare position alternatives before and after the fleet variants so a
  // training target is not dropped merely to obtain a better flagship.
  ({result:best,metrics:bestMetrics}=improveOrder(best,bestMetrics));
  return refine(best,bestMetrics);
}
module.exports={opponentProfile,recommendPractice};
