'use strict';
const {isCombatMode}=require('../domain/combat/sortie_goal');
const {ownedShipMaster}=require('../domain/fleet/owned_ship_master');
const routeData=require('../shared/route_data');
const perf=require('../shared/performance_trace');
// Bounded normal-map search, batch evaluation and final loadout validation.
const {withEquipmentIndexCache,snapshotMemo}=require('../domain/fleet/equipment_planner');
const {error}=require('../shared/errors');
const {canEquip,acceptsOtherSlot,prepareEligibility}=require('../domain/fleet/equipment_rules');
const {orderEquipment,orderAircraftSlots,orderFinalSlots}=require('../domain/fleet/equipment_order');
const {groundLoadout,groundLoadouts}=require('./loadout/ground_fitting');
const {aviationBattleshipLoadouts}=require('./loadout/aviation_fitting');
const {reconSurvivalLoadout}=require('./loadout/aircraft_survival');
const {routeGroundTargets}=require('../domain/combat/installation_attack');
const {nightLoadout,nightSupportFits}=require('./loadout/night_equipment');
const {auxiliaryVariants,carrierBulges,refineAuxiliaryCopies}=require('./loadout/auxiliary_refinement');
const {hasRedundantCargo}=require('./loadout/boss_fitting');
const {gearShortlist,reserveForRoutes,hullShortlist,adaptiveShortlist,strongestHullFit}=require('./gear_shortlist');
const {jetLoadouts}=require('./loadout/jet_fitting');
const {jetCutInAllowed}=require('./loadout/carrier_policy');
const {specialAttackCores,arrangeSpecialAttack}=require('../domain/combat/special_attacks');
const {speed}=require('../domain/fleet/fleet_metrics');
const routes=require('../domain/routes/normal_routes');
const routePlans=require('../domain/routes/route_plans');
const {speedLoadout}=require('../domain/routes/route_speed');
const {fitRouteLoS,selectLoSFinalists}=require('../domain/routes/route_los');
const {emptyLoadout,completeCombatLoadout,availableEquipment,aswEscortLimit,aswEscortIds,aswEscortAlternatives}=require('./loadout/loadout_policy');
const {equipmentForFleet,prepareFleetEquipment,assertFleetEquipment}=require('./loadout/equipment_borrowing');
const {profileForRoute,previewForMap}=require('../domain/routes/sortie_profile');
const {encounterStage}=require('../domain/combat/encounter_stage');
const transportGauge=require('./loadout/transport_gauge');
const aswCombat=require('../domain/combat/asw_combat');
const {fitAswLoadouts}=require('./loadout/asw_fitting');
const arrivalEscort=require('./loadout/arrival_escort');
const {compareRouteDefense,compareRouteDefenseSteps,reviewRoutes,runAssessmentBatch,safeDefenseFit}=require('./loadout/smoke_refit');
const {mixedBoss,bossAswFits,carrierEscort,escortLane}=require('./loadout/boss_asw');
const {demandingBoss,armoredRepresentative,continuityFits,expansionFits,lightEscortFits,compareFixed,preservesCore}=require('./loadout/boss_continuity');
const {balancedCoverLoadouts}=require('./loadout/carrier_cover');
const {upgradeAircraft}=require('./loadout/aircraft_upgrades');
const selectionFilters=require('../config/recommendation_filters');
const {routeAirReference}=require('../domain/routes/route_air');
const {aswPotential,context,hasDuplicateShipFamily,holdDraftEquipment,idsKey,oaswCapableNow,schemeOf,shipFamilyKey,stableHash,usableSlots}=require('./context');
const {airLoadout,antiGroundShips,fitGuideStrategy,gearVariant,oneOneOpeningLoadout,routeEscortLoadout,routingLoadout,speedHolds,strategyFailure,surfaceLoadout}=require('./fitting');
const {combatHullRanker,plannedCombatStat,plannedTorpedoStat,scoreRoute}=require('./scoring');
const {positionUpgrades,combineUpgrades,reinforceSpecialists,finalHullUpgrades}=require('./refinement');
const {routeDifficulty,cheaperBattleships}=require('./route_economy');
const {fleetOrderChoices,fleetOrderTrials}=require('./fleet_order');
const {questRequirements,createQuestChecker,createQuestPrecheck,questSeeds,questRouteSeeds}=require('./quest_constraints');
const {adaptiveHullGroups,flagshipRouteSeeds,confirmedRouteEvidence,bestPathDiagnostics}=require('./normal_route_search');
const airRaidTraining=require('./loadout/air_raid_training');
const resourceRoutes=require('./resource_routes');
const transportFarming=require('./transport_farming');
const sauryFarming=require('./saury_farming');
const dualTarget=require('./dual_target_farming');
const farming=require('./farming_combat');
const bossVictory=require('./boss_victory');
const bossProgress=require('./boss_progress');
const {finishSearch,rankPlans}=require('./boss_support_review');
const {unlockGoal}=require('../domain/routes/target_nodes');
const nodeObjective=(area,target)=>({rank:unlockGoal(area,target)?.rank||'arrival',destination:target});
const {arrivalObjective}=require('./adaptive_quest');
const {searchGroups,representatives,chooseMembers,betterResult,matchesMember}=require('./route_groups');
const {guideHull,guidePolicy,guideReady,guideSeeds,guideSource,oneOneSeeds,specialFleetSeeds,specialPositionLocks,trainingFormationSeeds}=require('./strategies');
const previewForSnapshot=(store,area,options={})=>previewForMap(area,{...options,encounterStage:encounterStage(store,area,options.phase)});

// Combat-first submarine fleets may use spare aircraft slots, but an air
// trial cannot consume either of the first two available torpedo positions.
function fitAirForPriority(store,scheme,inventory,required,reference,goal,heldSlots,score){
  const count=entry=>(entry.slots||usableSlots(store,entry.id)).filter(id=>
    [5,32].includes(Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]))).length;
  const protectedAttackSlots=new Set();
  if(score?.airPriority==='combat')for(const entry of scheme.ships){
    const ship=store.info.ships[entry.id],master=ownedShipMaster(store,ship);
    if(![13,14].includes(Number(master.api_stype)))continue;
    (entry.slots||usableSlots(store,entry.id)).map((id,slot)=>({id,slot}))
      .filter(({id})=>[5,32].includes(Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2])))
      .sort((a,b)=>(Number(master.api_maxeq?.[a.slot]||0)-Number(master.api_maxeq?.[b.slot]||0))||a.slot-b.slot)
      .slice(0,2).forEach(({slot})=>protectedAttackSlots.add(entry.id+':'+slot));
  }
  const result=airLoadout(store,scheme,inventory,required,reference,goal,heldSlots,
    protectedAttackSlots.size?{protectedAttackSlots}:undefined);
  if(!result||score?.airPriority!=='combat')return result;
  return scheme.ships.every(before=>{
    const master=store.const.$ships[store.info.ships[before.id]?.api_ship_id];
    if(![13,14].includes(Number(master?.api_stype)))return true;
    const after=result.ships.find(entry=>entry.id===before.id);
    return after&&count(after)>=Math.min(2,count(before));
  })?result:null;
}

function candidateEvaluator(store,args,ctx,inventory){
  const factories=snapshotMemo(store,'search.evaluatorFactories',inventory,()=>new Map()),key=JSON.stringify(args);
  if(factories.has(key)){perf.count('candidate.setup.hit');return factories.get(key);}
  perf.count('candidate.setup.miss');
  const evaluator=prepareCandidateEvaluator(store,structuredClone(args),ctx,inventory);
  factories.set(key,evaluator);return evaluator;
}
function prepareCandidateEvaluator(store,args,ctx,inventory){
  const {area,target='boss',phase,airGoal='superiority'}=args;
  const quests=questRequirements(args.questCodes||[]);
  const questMatches=createQuestChecker(store,quests);
  const questPossible=quests.length?createQuestPrecheck(store,quests):null;
  const questPossibility=quests.length?new Map():null;
  const policy=guidePolicy(area,target,phase);
  const available=new Map(inventory.map(i=>[i.id,i]));
  const fittingProfile=previewForSnapshot(store,area,{target,phase});
  const initialWantsAsw=aswEscortLimit(fittingProfile,store)>0;
  const cache=snapshotMemo(store,'search.candidates',JSON.stringify(args),()=>new Map());
  const inputs=snapshotMemo(store,'search.candidateInputs',JSON.stringify(args),()=>new Map());
  const rememberInput=(key,candidate)=>{
    if(inputs.size>=4096&&!inputs.has(key))inputs.delete(inputs.keys().next().value);
    inputs.set(key,candidate);return candidate;
  };
  return (rows,schemeOverride,preserveLoadout=false)=>{
    try{
      const draft=holdDraftEquipment(store,schemeOverride||emptyLoadout(store,schemeOf(ctx.fleet,rows),args.heldSlots),args.heldSlots);
      if(draft.ships.some(ship=>ctx.byId.get(ship.id)?.sortieRestricted))return null;
      if(questPossible){
        const key=JSON.stringify([draft.fleet,...draft.ships.map(ship=>ship.id)]);
        let possible=questPossibility.get(key);
        if(possible===undefined){
          possible=questPossible(draft);
          if(questPossibility.size>=4096)questPossibility.delete(questPossibility.keys().next().value);
          questPossibility.set(key,possible);
        }
        if(!possible){perf.count('candidate.questStaticRejected');return null;}
      }
      const ownedInventory=equipmentForFleet(inventory,draft.ships,args.automaticFilters);
      const heldScheme=preserveLoadout?draft:prepareFleetEquipment(draft,ownedInventory,args.automaticFilters,args.heldSlots);
      const inputKey=JSON.stringify([heldScheme,preserveLoadout]);
      if(inputs.has(inputKey)){perf.count('candidate.inputHit');return {...inputs.get(inputKey),donorShipIds:[]};}
      const training=area==='5-2'&&target==='C';
      const fitted=training?(preserveLoadout?(airRaidTraining.assessTraining(store,heldScheme,args)?heldScheme:null):
        airRaidTraining.fitTraining(store,emptyLoadout(store,heldScheme,args.heldSlots),ownedInventory,args)):
        preserveLoadout?heldScheme:completeCombatLoadout(store,heldScheme,ownedInventory,{area,asw:initialWantsAsw,profile:fittingProfile,heldSlots:args.heldSlots});
      if(!fitted)return null;
      const scheme=preserveLoadout==='asEquipped'?fitted:orderAircraftSlots(store,fitted,args.heldSlots);
      if(training&&!airRaidTraining.assessTraining(store,scheme,args))return null;
      assertFleetEquipment(scheme,ownedInventory,args.automaticFilters);
      if(!questMatches(scheme))return null;
      const signature=JSON.stringify(scheme);
      if(cache.has(signature)){perf.count('candidate.hit');rememberInput(inputKey,cache.get(signature));return {...cache.get(signature),donorShipIds:[]};}
      perf.count('candidate.miss');
      if(!jetCutInAllowed(store,scheme,args.heldSlots))return null;
      rows=scheme.ships.map(s=>ctx.byId.get(s.id));
      // Validate slot feasibility during search; build the costly click plan
      // only for ranked finalists, and never return one without full preview.
      const allocated=new Set();
      for(const entry of scheme.ships){
        let gap=false;
        for(const [k,id] of entry.slots.map((id,k)=>[k,id]).concat([['ex',entry.ex]])){
          if(id<=0){if(k!=='ex')gap=true;continue;}
          const item=available.get(id);
          if(k!=='ex'&&gap||!item||allocated.has(id)||!canEquip(store,entry.id,id,k)||
            item.sourceShipId&&item.sourceShipId!==entry.id&&!acceptsOtherSlot(store,entry.id,id,k))throw Error('invalid candidate equipment');
          allocated.add(id);
        }
      }
      const route=routes.evaluateSearchRoute(store,{area,target,phase,fleet:ctx.fleet,scheme});
      const profile=profileForRoute(area,route);
      const scores=scoreRoute(route,profile,rows,airGoal,area,store,scheme);
      const candidate={scheme,route,profile,scores,
        guideSuitable:!!policy&&guideReady(policy,area,phase,store,scheme,rows,route,profile),
        routeAfterEquipPending:route.lineOfSight?.status==='estimate'&&
          route.chanceRange?.[0]!==1,
        donorShipIds:[]};
      if(cache.size>=4096)cache.delete(cache.keys().next().value);
      cache.set(signature,candidate);
      rememberInput(inputKey,candidate);
      return candidate;
    }catch(error){require('./candidate_diagnostics').candidateFailure('normal',error);/* retain bounded-search fallback */}
  };
}
// Independent route facts can be prepared beside each initial candidate in its
// worker. Selection, stable ties and later dependent fitting stay coordinated.
function routeProfilePaths(route,option){
  const paths=option.fallback?routePlans.fleetPaths(route,option):routePlans.optionPaths(option);
  return paths.length?paths:[option.nodes];
}
function favorNightDoubleAttack(profile){
  const night=profile?.counts?.night?.minimum;
  return night>0&&night*2>=profile.counts.surface?.maximum;
}
function candidatePathScores(store,seed,option,airGoal,area,rows){
  const profile=profileForRoute(area,seed.route,routeProfilePaths(seed.route,option));
  return scoreRoute(seed.route,profile,rows,airGoal,area,store,seed.scheme);
}
function candidatePathFacts(store,candidate,options,args,ctx){
  if(!candidate)return [];
  return options.map(option=>{
    const eligible=routePlans.fleetRequirementAssessment(candidate.route,option).eligible;
    if(!eligible)return [option.key,{eligible}];
    const paths=routePlans.optionPaths(option);
    const hullPossible=paths.some(nodes=>routePlans.hullPath(candidate.route,nodes).max>0);
    const planning=routePlans.optionPlanning(candidate.route,option);
    const chance=routePlans.strategyAssessment(candidate.route,option)?.chance||planning.chance;
    const scores=hullPossible?candidatePathScores(store,candidate,option,args.airGoal??'superiority',args.area,
      candidate.scheme.ships.map(s=>ctx.byId.get(s.id))):null;
    return [option.key,{eligible,hullPossible,planning,chance,scores}];
  });
}
function recommendationBatch(store,batch,onProgress){
  return perf.withDetails({batch:batch.finalGround?'gear-final-ground':batch.finalAsw?'gear-final-asw':batch.kind},()=>
    routePlans.withPlanningCache(()=>calculateBatch(store,batch,onProgress)));
}
function calculateBatch(store,batch,onProgress){
  if(batch.kind==='assessment')return runAssessmentBatch(store,batch);
  if(bossVictory.stages.includes(batch.kind))return bossVictory.runVictoryBatch(store,batch,undefined,onProgress);
  const {args,items,kind}=batch,{area,phase,airGoal='superiority'}=args;
  let lastReport=0;
  const mapItems=fn=>items.map((item,index)=>{
    const result=fn(item),now=onProgress?Date.now():0;
    if(onProgress&&(index+1===items.length||now-lastReport>=200)){lastReport=now;onProgress({stage:kind,completed:index+1,total:items.length});}
    return result;
  });
  if(kind==='base-plans')return mapItems(input=>bossVictory.prepareSupport(store,input));
  const ctx=context(store,args,1,true),allInventory=availableEquipment(store);
  if(kind==='hulls'){
    ctx.combatScore=combatHullRanker(store,previewForSnapshot(store,area,{target:args.target||'boss',phase}));
    return (batch.serial?[undefined]:items).map(shard=>routePlans.hullSeeds(ctx,
      {...batch.options,shard,partial:true},shipFamilyKey));
  }
  const evaluator=candidateEvaluator(store,args,ctx,allInventory);
  const evaluate=(...values)=>{
    const candidate=evaluator(...values);
    if(candidate&&batch.routes&&!['seeds','combat','refinement'].includes(kind)&&candidate.scores.assumedChance[1]>0)
      candidate.preparedPaths=candidatePathFacts(store,candidate,batch.routes,args,ctx);
    return candidate;
  };
  if(kind==='seeds')return mapItems(ids=>{
    const candidate=evaluate(ids.map(id=>ctx.byId.get(id)));
    return batch.routes?{candidate,paths:candidatePathFacts(store,candidate,batch.routes,args,ctx)}:candidate;
  });
  if(kind==='refinement')return mapItems(({ids,base,option})=>{
    const rows=ids.map(id=>ctx.byId.get(id));let attempts=0;
    const inventory=equipmentForFleet(allInventory,ids,args.automaticFilters);
    const result=candidate=>({candidate,attempts,paths:candidatePathFacts(store,candidate,[option],args,ctx)});
    if(!rows.length||rows.length>6||new Set(ids).size!==ids.length||hasDuplicateShipFamily(rows))return result(null);
    let scheme={fleet:ctx.fleet,ships:base.scheme.ships.map((entry,i)=>{
      const row=rows[i];if(row.id===entry.id)return entry;
      // A replacement may need fewer engines. Rebuild its combat roles around
      // the new hull's minimum propulsion, keeping the other ships intact.
      if(option.strategy?.minimumSpeed)
        return emptyLoadout(store,{fleet:ctx.fleet,ships:[{id:row.id}]},args.heldSlots).ships[0];
      const keep=(id,slot)=>{try{return id>0&&canEquip(store,row.id,id,slot)&&acceptsOtherSlot(store,row.id,id,slot)?id:-1;}catch(_){return -1;}};
      return {id:row.id,slots:usableSlots(store,row.id).map((_,slot)=>keep(entry.slots[slot],slot)),
        ex:row.ship.api_slot_ex===0?-1:keep(entry.ex,'ex')};
    })};
    if(option.strategy?.minimumSpeed){
      scheme=fitGuideStrategy(store,scheme,inventory,option,args.heldSlots);
      if(!scheme)return result(null);
    }
    let trial=evaluate(rows,scheme);if(!trial)return result(null);
    let fitted=trial.scheme;
    if(option.strategy){const v=fitGuideStrategy(store,fitted,inventory,option,args.heldSlots);if(v)fitted=v;}
    const held=option.strategy?speedHolds(store,fitted,args.heldSlots):args.heldSlots;
    for(const need of routePlans.routingNeeds(trial.route,routePlans.optionPlanning(trial.route,option).nodes||option.nodes)){
      const v=routingLoadout(store,fitted,inventory,need,held);if(v)fitted=v;
    }
    if(fitted!==trial.scheme){trial=evaluate(rows,fitted);if(!trial)return result(null);}
    const air=candidatePathScores(store,trial,option,airGoal,area,trial.scheme.ships.map(s=>ctx.byId.get(s.id)));
    if(airGoal!=='ignore'){const v=fitAirForPriority(store,fitted,inventory,air.airGoalRequired,air.routeAirReference,airGoal,held,air);if(v)fitted=v;}
    if(base.profile?.counts?.night?.maximum){const v=nightLoadout(store,fitted,inventory,{normalizeGuns:true,nightBattles:base.profile.counts.night.maximum,heldSlots:held});if(v)fitted=v;}
    trial=evaluate(rows,fitted);attempts++;
    if(!trial)return result(null);
    const plan=routePlans.optionPlanning(trial.route,option),nodes=plan.nodes||option.nodes;
    if(plan.losShortfall>0){
      const v=gearVariant(store,trial.scheme,inventory,'los',base.profile,area,phase,{heldSlots:args.heldSlots,maxPlacements:12,allowCombatLoss:true,
        stopWhen:value=>{const route=routes.evaluateSearchRoute(store,{area,target:args.target||'boss',phase,fleet:ctx.fleet,scheme:holdDraftEquipment(store,value,args.heldSlots)});
          const plan=routePlans.optionPlanning(route,option);return plan.chance.max>0&&plan.losShortfall===0;}});
      if(v){trial=evaluate(rows,v)||trial;attempts++;}
    }
    const los=fitRouteLoS(store,trial.scheme,inventory,{route:trial.route,nodes,heldSlots:held});
    if(los){trial=evaluate(rows,los)||trial;attempts++;}
    return result(trial);
  });
  if(['path-fit','los-fit','combat','speed-fit','speed-refit'].includes(kind))return mapItems(item=>{
    const rows=(['combat','speed-fit'].includes(kind)?item:item.scheme.ships.map(s=>s.id)).map(id=>ctx.byId.get(id));
    const inventory=equipmentForFleet(allInventory,rows,args.automaticFilters);
    const candidates=[];let attempts=0;
    const evaluateFit=scheme=>{
      attempts++;
      // Keep the coordinator's candidate admission rules for the serial and
      // threaded paths alike. Trial fitting never changes candidate order.
      if(!rows.length||rows.length>6||new Set(rows.map(r=>r.id)).size!==rows.length||
        hasDuplicateShipFamily(rows))return;
      candidates.push(evaluate(rows,scheme));
    };
    if(kind==='combat')evaluateFit(emptyLoadout(store,schemeOf(ctx.fleet,rows),args.heldSlots));
    else if(kind==='speed-fit'){
      const fitted=fitGuideStrategy(store,emptyLoadout(store,schemeOf(ctx.fleet,rows),args.heldSlots),inventory,batch.option,args.heldSlots);
      if(fitted)evaluateFit(fitted);
    }else if(kind==='speed-refit'){
      const held=speedHolds(store,item.scheme,args.heldSlots),score=item.score;
      let fitted=airGoal==='ignore'?item.scheme:
        fitAirForPriority(store,item.scheme,inventory,score.airGoalRequired,score.routeAirReference,airGoal,held,score)||item.scheme;
      const route=routes.evaluateSearchRoute(store,{area,target:args.target||'boss',phase,fleet:ctx.fleet,scheme:fitted});
      fitted=fitRouteLoS(store,fitted,inventory,{route,nodes:batch.option.nodes,heldSlots:held})||fitted;
      if(fitted!==item.scheme)evaluateFit(fitted);
    }else if(kind==='los-fit'){
      const held=batch.option.strategy?speedHolds(store,item.scheme,args.heldSlots):args.heldSlots;
      const fitted=fitRouteLoS(store,item.scheme,inventory,{route:item.route,nodes:batch.option.nodes,heldSlots:held});
      if(fitted)evaluateFit(fitted);
    }else{
      const {option}=batch;let fitted=item.scheme;
      if(airGoal!=='ignore'){
        const next=fitAirForPriority(store,fitted,inventory,item.score.airGoalRequired,item.score.routeAirReference,airGoal,args.heldSlots,item.score);
        if(next)fitted=holdDraftEquipment(store,next,args.heldSlots);
      }
      for(const need of routePlans.routingNeeds(item.route,item.nodes)){
        const next=routingLoadout(store,fitted,inventory,need,args.heldSlots);
        if(next)fitted=holdDraftEquipment(store,next,args.heldSlots);
      }
      // An untouched scheme already has an exact route assessment. This is
      // request-local reuse, never a hull estimate or a cross-snapshot result.
      let preparedRoute=item.route;
      if(fitted!==item.scheme){
        evaluateFit(fitted);
        // The air or routing fit can leave a gap when equipment is scarce.
        // Further refinements must start from a legal equipped fleet.
        if(fitted.ships.some(s=>s.slots.some((id,k)=>id>0&&k>0&&s.slots[k-1]<=0))){
          const completed=candidates.at(-1);
          if(!completed)return {candidates,attempts};
          fitted=completed.scheme;preparedRoute=completed.route;
        }else preparedRoute=routes.evaluateSearchRoute(store,{area,target:args.target||'boss',phase,fleet:ctx.fleet,scheme:fitted});
      }
      if(airGoal!=='ignore'){
        const profile=profileForRoute(area,preparedRoute,routeProfilePaths(preparedRoute,option));
        const reference=routeAirReference(preparedRoute,area,profile);
        const air=fitAirForPriority(store,fitted,inventory,reference[airGoal],reference,airGoal,args.heldSlots,item.score);
        if(air)evaluateFit(air);
      }
      if(routePlans.optionPlanning(preparedRoute,option).losShortfall){
        const fit=gearVariant(store,fitted,inventory,'los',item.profile,area,phase,{heldSlots:args.heldSlots,maxPlacements:24,allowCombatLoss:true,
          stopWhen:scheme=>{const held=holdDraftEquipment(store,scheme,args.heldSlots);
            const route=routes.evaluateSearchRoute(store,{area,target:args.target||'boss',phase,fleet:ctx.fleet,scheme:held});
            const check=routePlans.optionPlanning(route,option);return check.chance.max>0&&check.losShortfall===0;}});
        if(fit)evaluateFit(fit);
      }
    }
    return {candidates,attempts,...(kind==='combat'?{
      paths:candidatePathFacts(store,candidates[0],batch.routes||[],args,ctx)}:{})};
  });
  if(kind!=='gear')throw Error('Unknown recommendation batch');
  const {gearKinds}=batch;
  return mapItems(seed=>{
    const rows=seed.scheme.ships.map(s=>ctx.byId.get(s.id)),singles=[],combinedRows=[];
    const inventory=equipmentForFleet(allInventory,rows,args.automaticFilters);
    // Worker messages clone references. Reuse this worker's static reference
    // for the exact same paths so aviation trial caches survive batch changes.
    const encounterStage=seed.profile.encounterStage||seed.route?.encounterStage||'unknown';
    const reference=batch.finalGround?routeAirReference({},area,{examples:seed.profile.examples,encounterStage}):seed.scores.routeAirReference?.paths?
      routeAirReference({},area,{examples:seed.scores.routeAirReference.paths,encounterStage}):seed.scores.routeAirReference;
    let attempts=0;
    for(const kind of gearKinds){
      if(kind==='jets'||kind==='aviation'){
        const variants=kind==='jets'?jetLoadouts(store,seed.scheme,inventory,{heldSlots:args.heldSlots}):
          aviationBattleshipLoadouts(store,seed.scheme,inventory,{area,profile:seed.profile,heldSlots:args.heldSlots});
        if(kind==='aviation'){
          const safe=reconSurvivalLoadout(store,seed.scheme,inventory,seed.scores.aircraftRisk,args.heldSlots);
          if(safe)variants.push(safe);
        }
        for(const variant of variants){
          attempts++;singles.push(evaluate(rows,variant));
          if(airGoal!=='ignore'){
            const fitted=fitAirForPriority(store,variant,inventory,seed.scores.airGoalRequired,reference,airGoal,args.heldSlots,seed.scores);
            if(fitted){attempts++;singles.push(evaluate(rows,fitted));}
          }
        }
        continue;
      }
      if(kind==='asw'&&batch.finalAsw){
        const limit=aswEscortLimit(seed.profile,store),escortSets=aswEscortAlternatives(store,seed.scheme.ships,limit,seed.profile);
        for(const escorts of escortSets)for(const variant of fitAswLoadouts(store,seed.scheme,inventory,{profile:seed.profile,escorts,heldSlots:args.heldSlots})){
          const surface=surfaceLoadout(store,variant,inventory,area,phase,seed.profile,args.heldSlots)||variant;
          for(const outfit of surface===variant?[variant]:[variant,surface]){
            attempts++;const candidate=evaluate(rows,outfit);singles.push(candidate);
            if(!candidate||!seed.option)continue;
            const plan=routePlans.optionPlanning(candidate.route,seed.option);
            if(plan.losShortfall>0){
              const fitted=gearVariant(store,candidate.scheme,inventory,'los',seed.profile,area,phase,{heldSlots:args.heldSlots,maxPlacements:24,allowCombatLoss:true,
                stopWhen:value=>{const route=routes.evaluateSearchRoute(store,{area,target:args.target||'boss',phase,fleet:ctx.fleet,scheme:holdDraftEquipment(store,value,args.heldSlots)});
                  const check=routePlans.optionPlanning(route,seed.option);return check.chance.max>0&&check.losShortfall===0;}});
              if(fitted){attempts++;singles.push(evaluate(rows,fitted));}
            }
          }
        }
        continue;
      }
      if(kind==='ground'){
        for(const variant of groundLoadouts(store,seed.scheme,inventory,{profile:seed.profile,heldSlots:args.heldSlots,airReference:reference,packages:batch.finalGround===true})){
          attempts++;singles.push(evaluate(rows,variant));
        }
        continue;
      }
      const variant=kind==='air'?
        fitAirForPriority(store,seed.scheme,inventory,seed.scores.airGoalRequired,reference,airGoal,args.heldSlots,seed.scores):
        kind==='opening'?oneOneOpeningLoadout(store,seed.scheme,inventory):
        kind==='surface'?surfaceLoadout(store,seed.scheme,inventory,area,phase,seed.profile,args.heldSlots):
        kind==='night'?seed.profile?.counts?.night?.maximum?
          nightLoadout(store,seed.scheme,inventory,{normalizeGuns:favorNightDoubleAttack(seed.profile),nightBattles:seed.profile.counts.night.maximum,heldSlots:args.heldSlots}):null:
        gearVariant(store,seed.scheme,inventory,kind,seed.profile,area,phase,{heldSlots:args.heldSlots});
      if(variant){attempts++;singles.push(evaluate(rows,variant));}
    }
    // A candidate may need more than one kind of equipment change: for example
    // 2-5 needs air power and LoS, while 6-4 needs anti-installation gear and
    // water fighters. Evaluate the final combined scheme, not isolated swaps.
    if(gearKinds.length>1){
      let combined=seed.scheme,changes=0;
      for(const kind of ['surface','asw','ground','opening','air','los','routing','night'].filter(k=>gearKinds.includes(k))){
        const variant=kind==='air'?
          fitAirForPriority(store,combined,inventory,seed.scores.airGoalRequired,reference,airGoal,args.heldSlots,seed.scores):
          kind==='opening'?oneOneOpeningLoadout(store,combined,inventory):
          kind==='ground'?groundLoadout(store,combined,inventory,{profile:seed.profile,heldSlots:args.heldSlots,airReference:reference,packages:batch.finalGround===true}):
          kind==='surface'?surfaceLoadout(store,combined,inventory,area,phase,seed.profile,args.heldSlots):
          kind==='night'?seed.profile?.counts?.night?.maximum?
            nightLoadout(store,combined,inventory,{normalizeGuns:favorNightDoubleAttack(seed.profile),nightBattles:seed.profile.counts.night.maximum,heldSlots:args.heldSlots}):null:
            gearVariant(store,combined,inventory,kind,seed.profile,area,phase,{heldSlots:args.heldSlots});
        if(variant){
          combined=variant;changes++;
          if(changes>1){attempts++;combinedRows.push(evaluate(rows,combined));}
        }
      }
    }

    return {singles,combined:combinedRows,attempts};
  });
}
// Retain a finalist for each deck layout before comparing the air support
// that the workbench will actually assign to that fleet.
function* chooseBossFleetSteps(store,option,viable,finish,coverVariants,executable,landBases,{hullLimit=1,planBases=false,goal,onProgress}={}){
  const {assessCombat,assessComparison,assessVictorySeeds}=require('../application/combat_assessment');
  const assess=landBases?.length?assessComparison:assessCombat;
  const {outcomes,preservesRouting}=require('../application/joint_fitting_comparison');
  const {recommendLandBases}=require('./land_base');
  const {createLandBaseCombatSelector}=require('../application/land_base_combat_choice');
  const seen=new Set(),finalists=new Map();
  let fallback,baseline,originalFleetFits=[];
  const selectedOption=require('../domain/combat/sortie_goal').forGoal(option,goal);
  const request=(candidate,bases)=>({store,report:candidate.report,option:selectedOption,landBases:bases,samples:64,timeBudgetMs:1200,bossSupport:false});
  function assessFleet(candidate,bases){
    return score(candidate,assess({...request(candidate,bases),seed:0}));
  }
  function score(candidate,result){
    const value=outcomes(result),d=result.diagnostics;
    const wins=value?.sVictory;
    const mode=goal&&bossProgress.mode(candidate.report.route,goal);
    if(!Number.isFinite(wins)||d.branchUncertain||d.journeys.samples!==64||d.target.id!==option.nodes.at(-1))return null;
    const stats=mode==='transport'&&bossProgress.layoutSample(d);
    return {...candidate,key:value.key,wins,progress:stats?{...stats,mode}:null,
      score:stats?wins:bossProgress.layoutValue(d,mode,wins),arrivals:value.arrivals,airTier:candidate.fitted.scores.airGoalTier};
  }
  function normalizeLayouts(field){
    bossProgress.normalizeTransport(field);
    for(const row of field)if(row.progress?.mode==='transport')
      row.score=bossProgress.value(row.progress,row.wins*64)/64;
  }
  const rankedLayout=(a,b)=>b.score-a.score||b.wins-a.wins||b.arrivals-a.arrivals||b.airTier-a.airTier;
  const better=(a,b)=>!b||rankedLayout(a,b)<0;
  const fleets=[];
  for(const row of viable){
    const hulls=row.scheme.ships.map(ship=>ship.id).sort((a,b)=>a-b).join(',');
    if(seen.has(hulls)||!executable(row))continue;
    if(fleets.length&&!preservesRouting(fleets[0],row,option,landBases))continue;
    seen.add(hulls);
    fleets.push(row);
    if(fleets.length>=hullLimit)break;
  }
  let shortlisted=fleets;
  if(fleets.length>4){
    // These search rows already have legal loadouts. Compare them before
    // running the expensive final equipment and fleet-order pass.
    const screened=[];
    for(const [i,row] of fleets.entries()){
      onProgress?.({stage:'boss-screen',completed:i,total:fleets.length});
      const {route,scheme}=row,report={valid:true,scheme,route,metrics:{airPower:route.airControl?.fleetAirPower}};
      const routeNodes=routePlans.orderedPathNodes(routePlans.fleetPaths(route,option));
      const bases=planBases&&landBases?.length?recommendLandBases(store,{area:route.area,routeNodes,scheme,bases:landBases}).bases:landBases;
      const reading=assessFleet({row,fitted:row,report},bases);
      if(reading)screened.push(reading);
    }
    onProgress?.({stage:'boss-screen',completed:fleets.length,total:fleets.length});
    normalizeLayouts(screened);
    screened.sort(rankedLayout);
    shortlisted=[...new Set([fleets[0],...screened.map(r=>r.row),...fleets])].slice(0,4);
  }
  const layouts=[];
  for(const [i,row] of shortlisted.entries()){
    onProgress?.({stage:'boss-fleets',completed:i,total:shortlisted.length});
    const fitted=yield* finish(row);
    fallback||={row,fitted};
    const alternatives=[{row,fitted,layout:'original'},...coverVariants(fitted)];
    if(hullLimit===1&&alternatives.length===1)return fallback;
    const readings=[];
    for(const candidate of alternatives){
      const {scheme,route}=candidate.fitted;
      const report={valid:true,scheme,route,metrics:{airPower:route.airControl?.fleetAirPower}};
      const routeNodes=routePlans.orderedPathNodes(routePlans.fleetPaths(route,option));
      const proposal=planBases&&landBases?.length?recommendLandBases(store,{area:route.area,routeNodes,scheme,bases:landBases}):null;
      const reading=assessFleet({...candidate,report,proposal},proposal?.bases||landBases);
      if(candidate.row===fallback.row&&candidate.layout==='original'){
        if(!reading)return fallback;
        baseline=reading;
      }
      if(!reading||reading.key!==baseline.key)continue;
      readings.push(reading);
    }
    layouts.push(readings);
  }
  normalizeLayouts(layouts.flat());
  for(const readings of layouts){
    for(const reading of readings)if(better(reading,finalists.get(reading.layout)))finalists.set(reading.layout,reading);
    if(readings.includes(finalists.get('original')))originalFleetFits=readings;
  }
  if(shortlisted.length)onProgress?.({stage:'boss-fleets',completed:shortlisted.length,total:shortlisted.length});
  const selectBases=createLandBaseCombatSelector({assess});
  let best=null;
  const shortlist=new Set([baseline,...finalists.values(),...originalFleetFits].filter(Boolean));
  if(shortlist.size<=1)return fallback;
  const reviewSeeds=Array.from({length:8},(_,i)=>Math.imul(i+1,0x9e3779b1)>>>0);
  let reviewed=0;
  const reviews=[];
  for(const candidate of shortlist){
    onProgress?.({stage:'boss-review',completed:reviewed++,total:shortlist.size});
    const {report,proposal}=candidate;
    const bases=proposal?selectBases({store,report,option,proposal}).proposal.bases:landBases;
    let wins=0,arrivals=0,total=0,complete=true;
    const samples=[];
    // Recheck the shortlist on matching batches independent of the screening batch.
    const input=request(candidate,bases);
    const results=assessVictorySeeds(input,reviewSeeds,{comparison:true,collectHitSources:false});
    for(const result of results){
      const reading=score(candidate,result);
      if(!reading||reading.key!==baseline.key){complete=false;break;}
      wins+=reading.wins;arrivals+=reading.arrivals;total+=reading.score;
      samples.push({progress:bossProgress.layoutSample(result.diagnostics)});
    }
    if(!complete){if(candidate===baseline)return fallback;continue;}
    const stats=goal&&bossProgress.extend({},samples,bossProgress.mode(candidate.report.route,goal));
    reviews.push({...candidate,wins,arrivals,progress:stats,score:stats?bossProgress.value(stats,wins*64)/64:total});
  }
  normalizeLayouts(reviews);
  for(const ranked of reviews)if(better(ranked,best))best=ranked;
  onProgress?.({stage:'boss-review',completed:shortlist.size,total:shortlist.size});
  return best||fallback;
}
function weakBossPlan(result,args,pendingDispatch){
  if((args.target||'boss')!=='boss'||args.airGoal==='supremacy')return false;
  if(args.questCodes?.length)return bossProgress.weakQuestPlan(result.recommendations[0]?.questPlan,pendingDispatch);
  if(pendingDispatch)return false;
  const automatic=!args.fixedShipIds?.length&&!args.heldSlots?.length&&!args.landBases?.length;
  return bossProgress.needsBroaderSearch(result.recommendations.map(row=>row.questPlan),{automatic});
}
function* normalFleetSteps(store,args,onProgress,comparePasses){
  // The workbench and API assign automatic support only after route ranking.
  // Fleet inventory already excludes reserved aircraft. Explicit target
  // locks constrain which routes the player can use, so keep those inputs.
  const automatic=args.landBases?.length&&!args.landBases.some(b=>b.targetsLocked&&b.targets?.some(Boolean))&&
    !args.landBases.every(b=>b.targetsLocked&&b.modeLocked&&b.slots?.every(s=>s.locked));
  const pendingDispatch=automatic&&args.landBases.some(b=>!b.targetsLocked&&(!b.modeLocked||b.mode===1));
  if(automatic){
    const {landBases,...fleetOnly}=args;
    args=fleetOnly;
  }
  // Open the table in the coordinator even if all ranking runs in workers.
  require('./loadout/combat_value').prepareLoadoutScores(store);
  // C-point training is an air-raid retreat, not a normal battle or air-power
  // objective. Its loadout is validated by per-ship protection instead.
  if(args.area==='5-2'&&args.target==='C')args={...args,airGoal:'ignore'};
  // Use the same default for worker-prepared route scores and the local
  // terminal refit; an omitted goal must not compare ignore vs superiority.
  if(args.area==='1-6'&&args.target==='N'&&args.airGoal===undefined)args={...args,airGoal:'superiority'};
  // A pure submarine resource fleet cannot use carrier fighters and cannot
  // be hit by ordinary air strikes. Retain the real displayed air assessment.
  if(args.area==='7-4'&&args.target==='O')args={...args,airGoal:'ignore'};
  function* singlePass(query,options,compact=true){
    const pass=yield* searchNormalFleet(store,query,options,onProgress,compact);
    return (yield* finishSearch(store,[pass]))[0];
  }
  if(args.routeKey!==undefined){
    const selected=routePlans.routeOptions(args.area,args.target||'boss',args.phase).find(o=>o.key===args.routeKey);
    if(!selected)throw error('INVALID_QUERY','Unknown routeKey for this area, target and phase');
    if(selected.saury&&args.includeSaury===false)throw error('INVALID_QUERY','秋刀鱼活动已关闭');
    if(selected.fallback)throw error('INVALID_QUERY','自适应路线由推荐器自动搜索');
    return yield* singlePass({...args,phase:selected.phase||args.phase},[selected]);
  }
  // The complete catalog is cheap to browse; fleet/equipment search is scoped
  // to one gauge. Explicit phases and route keys still allow planning ahead.
  const phase=args.phase||((args.target||'boss')==='boss'?routePlans.currentPhase(args.area,store):routePlans.targetPhase(args.area,args.target));
  // Seasonal fishing is an explicit route choice. Exclude it before hulls,
  // equipment, fallback selection and combat comparisons are scheduled.
  const scoped={...args,phase},options=routePlans.recommendedOptions(args.area,args.target||'boss',phase,args.automaticFilters)
    .filter(option=>!option.saury);
  const fallback=options.find(option=>option.fallback),curated=options.filter(option=>!option.fallback);
  if(!fallback)return yield* singlePass(scoped,curated);
  if(!curated.length)return yield* singlePass(scoped,[fallback],false);
  // Private to these two passes over one snapshot. Keep the full evaluator
  // query identity, including holds, filters and quests, across async yields.
  const initialFits={query:JSON.stringify(scoped),byOrder:new Map(),gear:new Map()};
  let primary=yield* searchNormalFleet(store,scoped,curated,onProgress,true,initialFits);
  const hasPreset=primary.recommendations.length>0;
  // A fleet-only reading is preliminary while support is pending. Applying
  // the final search thresholds here can spuriously repeat the hull search.
  if(primary.sortieConflict)return primary;
  // Only an in-process diagnostic driver can request both passes. This is
  // deliberately outside query arguments and never enters the result cache.
  const needed=!hasPreset||weakBossPlan(primary,scoped,pendingDispatch);
  if(!needed&&!comparePasses)return (yield* finishSearch(store,[primary]))[0];
  if(needed)perf.count(hasPreset?'search.broaden':'search.noPreset');
  let rescue=yield* searchNormalFleet(store,scoped,[fallback],onProgress,false,initialFits);
  [primary,rescue]=yield* finishSearch(store,[primary,rescue]);
  const combined=[...primary.recommendations,...rescue.recommendations];
  if(combined.some(row=>row.questPlan?.progress?.mode==='transport')){
    bossProgress.normalizeTransport(combined.map(row=>row.questPlan));
    rankPlans(primary.recommendations);rankPlans(rescue.recommendations);
  }
  if(comparePasses)return comparePasses({primary,rescue,curated,needed,pendingDispatch:!!pendingDispatch});
  if(hasPreset){
    const alternative=rescue.recommendations[0],best=primary.recommendations[0];
    if(!alternative||!betterResult(alternative,best))return primary;
    // Keep every guide selectable, and expose only a verified improvement.
    // The workbench treats an available fallback as the automatic choice.
    const recommendations=[alternative,...primary.recommendations].map((r,i)=>({...r,rank:i+1}));
    const presets=primary.routeResults.map(r=>r.recommendationIndex==null?r:{...r,recommendationIndex:r.recommendationIndex+1});
    const airGoalSummary={...primary.airGoalSummary};
    for(const field of ['returnedCount','confirmedCount','combatPriorityCount'])
      airGoalSummary[field]+=rescue.airGoalSummary[field];
    if(airGoalSummary.confirmedCount)airGoalSummary.status='confirmedOptions';
    return {...primary,recommendations,airGoalSummary,routeResults:[...presets,...rescue.routeResults],
      search:{...primary.search,adaptive:rescue.search}};
  }
  return {...rescue,routeResults:[...primary.routeResults,...rescue.routeResults],
    ...(primary.guideWarnings?{guideWarnings:[...primary.guideWarnings,...(rescue.guideWarnings||[])]}:{})};
}
// Both drivers consume the same ordered search steps. Only independent batches
// cross threads; shortlist selection and dependent refinements stay together.
function recommendNormalFleet(store,args){
  return routePlans.withPlanningCache(()=>withEquipmentIndexCache(store,()=>{
    const steps=normalFleetSteps(store,args);let step=steps.next();
    while(!step.done)step=steps.next(recommendationBatch(store,{...step.value,serial:true}));
    return step.value;
  }));
}
async function recommendNormalFleetParallel(store,args,runBatch,scope=run=>run(),onProgress,comparePasses){
  const indexes=new Map(),rules=new Map(),steps=normalFleetSteps(store,args,onProgress,comparePasses);
  const advance=value=>scope(()=>routePlans.withPlanningCache(()=>withEquipmentIndexCache(store,()=>steps.next(value),indexes),rules));
  // Initial seed selection happens before the generator yields its first batch
  // and can take substantial time on large inventories.
  onProgress?.({stage:'hulls'});
  let step=perf.stage('selection.initial',()=>advance());
  while(!step.done){
    const kind=step.value.kind;
    onProgress?.(bossVictory.stages.includes(kind)?{stage:kind,completed:0,total:step.value.items.length}:{stage:kind});
    const result=await perf.stageAsync('batch.'+kind,()=>runBatch(step.value,
      ()=>scope(()=>withEquipmentIndexCache(store,()=>recommendationBatch(store,{...step.value,serial:true},onProgress),indexes))));
    step=perf.stage('selection.after.'+kind,()=>advance(result));
  }
  onProgress?.({stage:'finalize'});
  return step.value;
}
function ordinaryCombatRoute(option){
  return !option?.resource&&!option?.resourceGoal&&!option?.training&&!sauryFarming.applies(option)&&
    !transportFarming.applies(option)&&!dualTarget.applies(option);
}
function compareTransportRefit(store,base,goal,option,bases,stock,holds,check){
  if(!transportGauge.applies(routeData.getEncounter(base.route.area),goal,base.profile,base.route))return base;
  const challengers=transportGauge.fits(store,base,stock,holds,scheme=>{
    const next=check(scheme);
    return next&&preservesCore(base,next,option,bases)?next:null;
  });
  return challengers.length?compareFixed(store,base,{option,bases,challengers,transport:true},goal):base;
}
function ptFits(store,base,option,bases,stock,holds,check,locked){
  const fits=[];
  for(const scheme of require('./loadout/pt_fitting').variants(store,base,stock,holds,locked)){
    const row=check(scheme);
    if(row&&preservesCore(base,row,option,bases)&&bossVictory.fitKey(row.scheme)===bossVictory.fitKey(scheme))
      fits.push({name:'pt',row});
  }
  return fits;
}
function finalNightFits(store,base,option,bases,inventory,heldSlots,check,goal){
  const node=goal.destination,combat=isCombatMode(bossProgress.mode(base.route,goal));
  if(!combat&&!base.profile?.counts?.night?.maximum)return [];
  function validate(scheme,policy){
    const trial=check(scheme);
    if(!trial||!preservesCore(base,trial,option,bases,policy)||
      trial.scores.antiAirDefense?.value<base.scores.antiAirDefense?.value||
      bossVictory.fitKey(trial.scheme)!==bossVictory.fitKey(scheme))return null;
    return trial;
  }
  const fits=nightSupportFits(store,base,inventory,heldSlots,validate,node);
  const armor=combat&&require('../domain/combat/armored_boss').bossArmor(base.profile,node);
  if(armor)fits.push(...require('./loadout/armor_support').armoredNightFits(store,base,inventory,
    {heldSlots,area:base.route.area,node,armor},validate));
  return fits;
}
// Re-evaluate the exact upgraded outfit before comparison. In particular, a
// higher scout stat can change a branch, even when the air margin improves.
function refineAircraft(store,base,inventory,heldSlots,option,bases,check,scoreFor=row=>row.scores){
  const proposal=upgradeAircraft(store,base.scheme,inventory,heldSlots);
  if(!proposal)return base;
  const trial=check(proposal);
  if(!trial||!require('../application/joint_fitting_comparison').preservesRouting(base,trial,option,bases))return base;
  const before=scoreFor(base),after=scoreFor(trial);
  if(after.airRankingTier<before.airRankingTier||after.airGoalTier<before.airGoalTier||
    after.openingAswCount<before.openingAswCount||after.specialAttack.bonus<before.specialAttack.bonus)return base;
  for(const goal of ['superiority','supremacy']){
    const previous=before.routeAirEstimate?.margins?.[goal],next=after.routeAirEstimate?.margins?.[goal];
    if(previous&&(!next||next.min<previous.min||next.max<previous.max))return base;
  }
  return trial;
}
function fixedSortieConflict(ctx,area,heldSlots=[]){
  const ids=new Set(ctx.fixed);
  for(const slot of heldSlots)if(slot&&(slot.pin||Object.keys(slot.keep||{}).length))ids.add(slot.id);
  const blocked=[...ids].map(id=>ctx.byId.get(id)).filter(row=>row?.sortieRestricted);
  if(!blocked.length)return null;
  const names=blocked.map(row=>row.name||row.id).join('、');
  return {sortieConflict:{area,names},reason:`${names} 的舰种不能在 ${area} 出击，请更换舰娘`};
}
function* searchNormalFleet(store,args,selectedOptions,onProgress,allowCompact=true,initialFits){
  const {area,target='boss',phase,airGoal='superiority'}=args;
  if(!['ignore','superiority','supremacy'].includes(airGoal))
    throw error('INVALID_QUERY','airGoal 须为 ignore、superiority 或 supremacy');
  // Let the route engine validate area, target and phase before searching.
  const initial=routes.evaluateSearchRoute(store,{area,target,fleet:args.fleet??1,phase});
  const catalog=selectedOptions||routePlans.recommendedOptions(area,target,phase,args.automaticFilters);
  const groups=searchGroups(catalog,args.preferredRouteKey),requestedRoutes=groups.map(group=>group.search);
  const variants=new Map(groups.filter(g=>g.members.length>1).map(g=>[g.search.key,g.members]));
  const fallbackOnly=requestedRoutes.length===1&&!!requestedRoutes[0].fallback;
  perf.count('search.guideVariants',catalog.length);perf.count('search.routeGroups',groups.length);
  if(initial.verdict==='noBoss')throw error('INVALID_QUERY','该图没有 Boss，请指定目标点位');
  const ctx=context(store,args,1,true);
  const conflict=fixedSortieConflict(ctx,area,args.heldSlots);
  if(conflict)return {area,target,phase:phase||null,airGoal,fleet:ctx.fleet,routeResults:[],recommendations:[],...conflict,
    search:{kind:'boundedHeuristic',attempted:0,evaluated:0,equipmentVariantsTried:0,poolSize:ctx.roster.length,globalOptimal:false}};
  const policy=guidePolicy(area,target,phase);
  // Include the selected stage's reachable submarine encounters, including
  // submarine escorts in otherwise surface formations, before sampling hulls.
  const preview=previewForSnapshot(store,area,{target,phase});
  const initialWantsAsw=aswEscortLimit(preview,store)>0;
  const quests=questRequirements(args.questCodes||[]);
  const armorByNode=new Map(target==='boss'&&airGoal!=='supremacy'?
    preview.targetNodes.map(id=>[id,require('../domain/combat/armored_boss').bossArmor(preview,id)]):[]);
  const hardTargets=new Set(target==='boss'&&airGoal!=='supremacy'?
    preview.targetNodes.filter(id=>demandingBoss(preview,id)):[]);
  ctx.combatScore=combatHullRanker(store,preview);
  const pool=ctx.roster,fixed=ctx.fixed.map(id=>ctx.byId.get(id));
  const allSizes=[1,2,3,4,5,6].filter(n=>n>=fixed.length);
  const viableSizes=routePlans.routeFleetSizes(area,requestedRoutes,phase);
  // Keep the existing closest-candidate diagnostics for impossible manual
  // fleets, so diagnostics can still explain the conflicting route conditions.
  const compatibleSizes=allSizes.filter(n=>viableSizes.includes(n));
  const compact=!quests.length&&allowCompact&&area==='1-1'&&target==='boss'&&fixed.length<=2&&
    fixed.every(row=>![1,19,20,22].includes(row.stype));
  const sizes=(compatibleSizes.length?compatibleSizes:allSizes).filter(n=>!compact||n<=2);
  const allowedSizes=new Set(sizes);
  for(const size of sizes)perf.count('search.size.allowed.'+size);
  const inventory=availableEquipment(store);
  const previewed=new Map();
  const executable=row=>{
    const key=JSON.stringify(row.scheme);if(previewed.has(key)){
      const donors=previewed.get(key);if(donors===false)return false;row.donorShipIds=donors;return true;
    }
    try{const plan=ctx.preview.preview('fleet',row.scheme);
      row.donorShipIds=[...new Set((plan.equipment.donors||[]).map(d=>d.shipId))];previewed.set(key,row.donorShipIds);return true;
    }catch(_){previewed.set(key,false);return false;}
  };
  const candidates=[],seeds=[],seen=new Set(),budget=fallbackOnly?360:900,guideSeedKeys=new Set(),preparedPaths=new WeakMap();
  const evaluateCandidate=candidateEvaluator(store,args,ctx,inventory);
  const collectCandidate=(candidate,asSeed=false,paths)=>{
    if(!candidate)return;
    paths=paths||candidate.preparedPaths;
    if(paths)preparedPaths.set(candidate,new Map(paths));
    if(asSeed){const {scheme,route,profile,scores}=candidate;
      const seed={rows:scheme.ships.map(s=>ctx.byId.get(s.id)),scheme,route,profile,scores};
      seeds.push(seed);if(paths)preparedPaths.set(seed,preparedPaths.get(candidate));}
    if(candidate.scores.assumedChance[1]>0)candidates.push(candidate);
    return candidate;
  };
  let deferSeeds=true;
  const pendingSeeds=[];
  const evaluate=(rows,schemeOverride,asSeed=false,collect=true)=>{
    if(!allowedSizes.has(rows.length)){perf.count('candidate.sizeRejected');return;}
    if(!rows.length||rows.length>6||new Set(rows.map(r=>r.id)).size!==rows.length||
      hasDuplicateShipFamily(rows))return;
    const key=idsKey(rows);if(!schemeOverride&&seen.has(key))return;
    if(!schemeOverride)seen.add(key);
    if(deferSeeds&&!schemeOverride){pendingSeeds.push(rows.map(r=>r.id));return;}
    const candidate=evaluateCandidate(rows,schemeOverride);
    return collect?collectCandidate(candidate,!schemeOverride||asSeed):candidate;
  };

  const adaptiveTask=fallbackOnly&&quests.length>0;
  const adaptiveTemplates=adaptiveTask?policy?.adaptiveTemplates:null;
  const taskTemplates=options=>adaptiveTemplates||options.flatMap(option=>option.templates||[]);
  const questCores=new Map();
  if(quests.length)for(const rows of questSeeds(store,ctx,args,quests,{routes:requestedRoutes,templates:taskTemplates(requestedRoutes),cores:questCores}))evaluate(rows);
  // Adaptive search compares different physical paths, including their arrival
  // probabilities. Matched combat fits below compete within a named boss route.
  const bossRoutes=requestedRoutes.filter(option=>target==='boss'&&option.arrivalMode==='boss'&&!option.fallback&&
    !option.resourceGoal&&!sauryFarming.applies(option)&&!transportFarming.applies(option)&&!dualTarget.applies(option)&&
    routePlans.optionPaths(option).every(path=>path.at(-1)===option.nodes.at(-1)&&initial.targetNodes?.includes(path.at(-1))));
  const taskRanks=new Map();
  if(quests.length)for(const option of bossRoutes){
    const goal=bossVictory.objective(quests,area,option.phase,option.nodes.at(-1));
    if(goal)taskRanks.set(option,goal.rank);
  }
  const adaptiveBoss=fallbackOnly&&!quests.length&&target==='boss'&&airGoal!=='supremacy';
  const yamatoQuest=area==='6-5'&&args.questCodes?.includes('B182');
  if(taskRanks.size||adaptiveTask){
    const victoryRoutes=adaptiveTask?requestedRoutes:[...taskRanks.keys()];
    // The level-ranked beam and combat-ranked beam can fill free slots differently.
    const templates=taskTemplates(victoryRoutes);
    for(const rows of questSeeds(store,ctx,args,quests,{routes:victoryRoutes,templates,rankPower:ctx.combatScore}))evaluate(rows);
  }
  if(area==='1-1'&&target==='boss')for(const rows of oneOneSeeds(ctx)){
    evaluate(rows);guideSeedKeys.add(idsKey(rows));
  }
  if(area==='5-2'&&target==='C'&&args.heldSlots?.[0]?.pin&&requestedRoutes.some(option=>option.id==='5-2-training-barrage'))
    for(const rows of trainingFormationSeeds(ctx)){evaluate(rows);guideSeedKeys.add(idsKey(rows));}
  // Seed every original role (including equipment-dependent opening attacks),
  // but run path fitting and the hull beam only once per comparison group.
  for(const option of catalog)if(option.templates)for(const rows of guideSeeds(ctx,{...policy,templates:dualTarget.templates(option),fleetRequirement:option.fleetRequirement})){
    evaluate(rows);guideSeedKeys.add(idsKey(rows));
  }
  for(const rows of guideSeeds(ctx,policy)){
    evaluate(rows);guideSeedKeys.add(idsKey(rows));
  }
  const specialSeeds=specialFleetSeeds(ctx,[policy,...requestedRoutes.filter(o=>o.templates).map(o=>
    ({...policy,templates:o.templates})),
    // A route can permit a combined-arms touch fleet outside its guide examples.
    // This is a role template; actual routing and equipment still decide validity.
    {templates:[[[8,9,10],[7],[5,6],[3],[2],[2]],[[8,9,10],[11,18],[5,6],[3],[2],[2]]]}],args.heldSlots,
    previewForSnapshot(store,area,{target,phase}).counts?.night?.maximum>0);
  for(const rows of specialSeeds)evaluate(rows);
  const escortLanes=new Map();
  if(initialWantsAsw&&airGoal!=='supremacy')for(const option of bossRoutes){
    const lane=escortLane(store,preview,option,bossVictory.objective(quests,area,phase,option.nodes.at(-1)));
    if(lane)escortLanes.set(option,lane);
  }
  let pathSeeds=null;
  {
    const options={area,phase,routes:fallbackOnly?adaptiveHullGroups(requestedRoutes[0]):[...requestedRoutes,...escortLanes.values()],sizes};
    prepareEligibility(store);
    routePlans.hullCache(options); // Own the dependency-keyed table before children return facts.
    const estimatedWork=routePlans.hullSeeds(ctx,{...options,estimate:true},shipFamilyKey);
    const parts=yield {kind:'hulls',args,options,items:[{index:0,count:1}],estimatedWork};
    pathSeeds=routePlans.mergeHullParts(parts,ctx.byId);
  }
  for(const rows of (fallbackOnly?pathSeeds?.rows:pathSeeds?.baselineRows)||[])evaluate(rows);
  if(questCores.size)for(const rows of questRouteSeeds(questCores.values(),pathSeeds.rows))evaluate(rows);
  // Cover the coastal escort variant as well as the stronger surface fleet.
  // Protect its initial fit, not its score or its place in the final comparison.
  const escortSeeds=new Set();
  if(escortLanes.size)for(const rows of pathSeeds.baselineRows){
    if(carrierEscort(rows)&&rows.some(r=>r.stype===1))escortSeeds.add(idsKey(rows));
  }
  const combatSeedRows=(pathSeeds?.rows||[]).filter(rows=>!seen.has(idsKey(rows)));
  // Deterministic coverage across fleet size and ship-type mix. Fixed hulls
  // start as a prefix for sampling; flagshipRouteSeeds also tries legal orders.
  const loose=pool.filter(row=>!ctx.fixed.includes(row.id));
  // The literal highest-graded fleet must always be among the candidates,
  // otherwise the bounded random search below can miss it entirely.
  const graded=loose.slice().sort((a,b)=>b.power-a.power);
  const combatGraded=ctx.combatScore?ctx.roster.filter(r=>!ctx.fixed.includes(r.id))
    .sort((a,b)=>ctx.combatScore(b)-ctx.combatScore(a)||a.id-b.id):[];
  const aswGraded=initialWantsAsw?loose.slice().sort((a,b)=>
    aswPotential(store,b)-aswPotential(store,a)||a.id-b.id):[];
  // Some maps reward a homogeneous fleet (1-5's all-coastal-guard shortcut).
  // Random mixed sampling seldom discovers those combinations on a large roster.
  const aswTypeRankings=initialWantsAsw?[...new Set(loose.map(row=>row.stype))]
    .filter(type=>[1,2,3,4,21,22].includes(type)).map(type=>[
      ...aswGraded.filter(row=>row.stype===type),
      ...aswGraded.filter(row=>row.stype!==type)]):[];
  for(const count of sizes){
    if(fixed.length===count){evaluate(fixed);continue;}
    for(const ranking of [graded,...(initialWantsAsw?[aswGraded]:[]),...aswTypeRankings,...(combatGraded.length?[combatGraded]:[])]){
      const rows=fixed.slice(),used=new Set(ctx.fixed);
      for(const row of ranking){
        if(rows.length>=count)break;
        if(used.has(row.id)||hasDuplicateShipFamily([...rows,row]))continue;
        rows.push(row);used.add(row.id);
      }
      if(rows.length!==count)continue;
      // Adaptive searches skip the later combat batch. Seed the combat fleet
      // here and try at most twelve one-hull variations around its full team.
      if(ranking===combatGraded&&!adaptiveBoss)combatSeedRows.push(rows);
      else evaluate(rows);
      if(adaptiveBoss&&ranking===combatGraded&&count===6){
        for(const spare of ranking.filter(s=>!used.has(s.id)).slice(0,2)){
          for(let pos=fixed.length;pos<count;pos++){
            if(rows[pos].stype===spare.stype)continue;
            const swap=rows.slice();swap[pos]=spare;evaluate(swap);
          }
        }
      }
    }
    for(let iteration=0;iteration<Math.ceil(budget/6);iteration++){
      const rows=fixed.slice(),used=new Set(ctx.fixed);
      while(rows.length<count&&used.size<pool.length){
        const salt=iteration*17+rows.length*103+count*791;
        const index=Math.floor(stableHash(salt+1,iteration+count)*loose.length);
        const row=loose[index];if(!row||used.has(row.id)){
          const alternate=loose[(index+rows.length+iteration+1)%loose.length];
          if(!alternate||used.has(alternate.id))break;
          rows.push(alternate);used.add(alternate.id);
        }else{rows.push(row);used.add(row.id);}
      }
      if(rows.length===count)evaluate(rows);
    }
  }
  for(const rows of flagshipRouteSeeds(ctx,args,requestedRoutes,pendingSeeds))evaluate(rows);
  deferSeeds=false;
  const fishing=requestedRoutes.length===1&&sauryFarming.applies(requestedRoutes[0]);
  const hullFits=fishing||target==='boss'&&!compact&&!quests.length&&!fallbackOnly?
    routePlans.prepareHullFilter(requestedRoutes):null;
  const fittingSeeds=hullFits?pendingSeeds.filter(ids=>hullFits(ids.map(id=>ctx.byId.get(id)))):pendingSeeds;
  // Keep the existing closest-fleet diagnostics when even the hulls are unavailable.
  const orderedSeeds=fittingSeeds.length?fittingSeeds:pendingSeeds;
  perf.count('candidate.hullRejected',pendingSeeds.length-orderedSeeds.length);
  const fits=initialFits&&initialFits.query===JSON.stringify(args)?initialFits.byOrder:null;
  // Match the input order, not the fitted scheme: held positions can reorder
  // hulls. Only misses cross the worker boundary. Replay hits in their original
  // positions so stable ties and all downstream shortlist budgets are unchanged.
  const reuse=fallbackOnly&&fits?.size?fits:null;
  const items=reuse?orderedSeeds.filter(ids=>!reuse.has(ids.join(','))):orderedSeeds;
  const seedResults=items.length?yield {kind:'seeds',args,routes:requestedRoutes,items}:[];
  let next=0;
  for(const ids of orderedSeeds){
    const key=fits&&ids.join(','),base=reuse?.get(key);
    if(base){
      collectCandidate(base,true,candidatePathFacts(store,base,requestedRoutes,args,ctx));
      continue;
    }
    const {candidate,paths}=seedResults[next++];
    if(fits&&!fallbackOnly&&candidate){
      // Snapshot facts are read-only, as in candidateEvaluator. Isolate the
      // mutable row and donor list; never keep preset paths or later annotations.
      const {scheme,route,profile,scores,guideSuitable,routeAfterEquipPending}=candidate;
      fits.set(key,{scheme,route,profile,scores,guideSuitable,routeAfterEquipPending,donorShipIds:[]});
    }
    collectCandidate(candidate,true,paths);
  }
  if(reuse){perf.count('candidate.seedReused',orderedSeeds.length-items.length);reuse.clear();}
  // Small fleets are the existing 1-1 guide preference, not a hard game rule.
  // If this inventory cannot prepare any such outfit, retain the broad fallback.
  if(compact&&!candidates.some(candidate=>candidate.guideSuitable)){
    perf.count('search.compactFallback');
    return yield* searchNormalFleet(store,args,selectedOptions,onProgress,false);
  }
  // Try owned aircraft, reconnaissance planes and route items on promising
  // hulls, then run preview and the full route evaluator on each result.
  // Search speed-constrained hull compositions as well as their current speed.
  // Re-evaluate the real engine allocation; virtual speed never reaches the UI.
  if(JSON.stringify(routeData.getRoute(area).machineRules).includes('speed')){
    for(const wanted of ['fast','fastPlus','fastest']){
      const missing=requestedRoutes.filter(o=>!o.strategy&&!seeds.some(s=>routePlans.optionPaths(o).some(nodes=>routePlans.planningPath(s.route,nodes,{allowTentative:false}).chance.probability>0)));
      if(!missing.length)break;
      const upgraded=routePlans.hullSeeds({...ctx,combatScore:null},{area,phase,routes:fallbackOnly?adaptiveHullGroups(missing[0]):missing,speed:wanted,sizes},shipFamilyKey);
      for(const rows of upgraded.rows){
        const fit=speedLoadout(store,holdDraftEquipment(store,emptyLoadout(store,schemeOf(ctx.fleet,rows),args.heldSlots),args.heldSlots),equipmentForFleet(inventory,rows,args.automaticFilters),wanted,args.heldSlots);
        if(fit)evaluate(rows,fit,true);
      }
    }
  }
  seeds.sort((a,b)=>b.scores.rank-a.scores.rank);
  // Sum each seed once, rather than walking its hulls during every sort comparison.
  const totalPotential=read=>{
    const totals=new WeakMap();
    return seed=>{
      if(!totals.has(seed))totals.set(seed,seed.rows.reduce((sum,row)=>sum+read(row),0));
      return totals.get(seed);
    };
  };
  const airPotential=totalPotential(row=>[3,5,6,7,11,18].includes(row.stype)?
    (row.master.api_maxeq||[]).reduce((sum,count)=>sum+Math.sqrt(Number(count||0)),0):0);
  const airSeeds=airGoal==='ignore'?[]:seeds.filter(seed=>seed.scores.assumedChance[1]>0&&
    airPotential(seed)>0).sort((a,b)=>airPotential(b)-airPotential(a)||b.scores.rank-a.scores.rank)
    .slice(0,48);
  const escortPotential=totalPotential(row=>Math.max(0,aswPotential(store,row)));
  const aswSeeds=initialWantsAsw?seeds.filter(seed=>aswEscortLimit(seed.profile,store)>0&&
    seed.scores.assumedChance[1]>0).sort((a,b)=>escortPotential(b)-escortPotential(a))
    .slice(0,24):[];
  // A chosen adaptive policy retains the public fallback key. It must not
  // inherit its earlier single-path scores or the worker's prepared facts.
  const cacheKey=option=>option.adaptivePlan||option.key;
  // A guide group and its individual members may fly the same ordered
  // paths. Reuse path-only facts, never eligibility, speed gates or ranking.
  const sharedPaths=new Map();
  for(const {search,members} of groups){
    if(members.length<2||search.fallback)continue;
    const paths=JSON.stringify(routePlans.optionPaths(search));
    for(const member of members)if(!member.fallback&&JSON.stringify(routePlans.optionPaths(member))===paths)
      sharedPaths.set(member,search.key);
  }
  const pathKey=option=>sharedPaths.get(option)??cacheKey(option);
  const planningCache=new WeakMap();
  const strictCache=new WeakMap();
  const strictChance=(seed,option)=>{
    const key=cacheKey(option),prepared=preparedPaths.get(seed)?.get(key);if(prepared?.chance)return prepared.chance;
    let cached=strictCache.get(seed);if(!cached){cached=new Map();strictCache.set(seed,cached);}
    if(!cached.has(key))cached.set(key,routePlans.strategyAssessment(seed.route,option)?.chance||planning(seed,option).chance);
    return cached.get(key);
  };
  // A positive lower bound proves some arrival chance even if the exact
  // probability is a range. Unknown 0..N is not evidence of reachability.
  const reachable=(seed,option)=>{
    const chance=strictChance(seed,option);
    if(sauryFarming.northernFishing(option))return chance.min===1;
    return option.fallback?chance.min>0:chance.probability>0;
  };
  const planning=(seed,option)=>{
    const key=pathKey(option),prepared=preparedPaths.get(seed)?.get(key);if(prepared?.planning)return prepared.planning;
    let cached=planningCache.get(seed);if(!cached){cached=new Map();planningCache.set(seed,cached);}
    if(!cached.has(key))cached.set(key,routePlans.optionPlanning(seed.route,option));return cached.get(key);
  };
  const pathScoreCache=new WeakMap();
  const pathScores=(seed,option)=>{
    const key=pathKey(option),prepared=preparedPaths.get(seed)?.get(key);if(prepared?.scores)return prepared.scores;
    let cached=pathScoreCache.get(seed);if(!cached){cached=new Map();pathScoreCache.set(seed,cached);}
    if(!cached.has(key)){
      // Route selection is a combat recommendation, not the legacy cheap-fleet
      // preference. Compare final planned strength; current gear improvement
      // deltas unfairly reward ships that happened to start with weak equipment.
      cached.set(key,candidatePathScores(store,seed,option,airGoal,area,
        seed.rows||seed.scheme.ships.map(s=>ctx.byId.get(s.id))));
    }
    return cached.get(key);
  };
  // Every candidate in a pass ranks against the same catalog. A selected
  // adaptive policy or concrete LoS variant is a different option object.
  const rankPaths=new Map(requestedRoutes.map(option=>[option,routePlans.optionPaths(option)]));
  const pathRankCache=new WeakMap();
  const adaptiveArrivalCache=new WeakMap();
  const taskAdaptiveArrival=(row,option)=>{
    if(!quests.length||!option.fallback)return null;
    const key=cacheKey(option);
    let cached=adaptiveArrivalCache.get(row.route);if(!cached){cached=new Map();adaptiveArrivalCache.set(row.route,cached);}
    if(!cached.has(key)){
      const chance=routePlans.adaptiveArrival(row.route,option)?.arrival;
      cached.set(key,chance?.probability??chance?.min??0);
    }
    return cached.get(key);
  };
  const pathRank=(seed,option,repairable=false)=>{
    let cached=pathRankCache.get(seed);if(!cached){cached=new Map();pathRankCache.set(seed,cached);}
    const key=option.key+':'+repairable;if(cached.has(key))return cached.get(key);
    const prepared=preparedPaths.get(seed)?.get(option.key);
    if(!(prepared?.eligible??routePlans.fleetRequirementAssessment(seed.route,option).eligible)){cached.set(key,-Infinity);return -Infinity;}
    const possible=repairable&&prepared?prepared.hullPossible:(rankPaths.get(option)||routePlans.optionPaths(option))
      .some(nodes=>(repairable?routePlans.hullPath(seed.route,nodes):routePlans.pathChance(seed.route,nodes)).max>0);
    // An impossible path always ranks last; do not compute equipment scores
    // and LoS requirements that cannot change this decision.
    if(!possible){cached.set(key,-Infinity);return -Infinity;}
    const planned=planning(seed,option);
    const rankedChance=strictChance(seed,option);
    const arrival=taskAdaptiveArrival(seed,option)??(option.arrivalMode==='boss'?
      (seed.route.probability??seed.route.chanceRange?.[0]??0):rankedChance.min);
    const trainingEscorts=option.id==='5-2-training-barrage'&&args.heldSlots?.[0]?.pin?
      seed.scheme.ships.slice(1).filter(entry=>
        [6,7,10,11,16,18].includes(Number(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype))).length:0;
    const trainingFuel=area==='5-2'&&target==='C'?airRaidTraining.trainingFuelEstimate(store,seed.scheme):0;
    const trainingFlag=option.id==='5-2-training-barrage'&&args.heldSlots?.[0]?.pin&&trainingEscorts>0&&
      airRaidTraining.flagshipNeedsCover(store,seed.scheme);
    const autoSubs=trainingFlag?seed.scheme.ships.slice(1).filter(entry=>!ctx.fixed.includes(entry.id)&&
      [13,14].includes(Number(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype))).length:0;
    const extraSubs=Math.max(0,autoSubs-Math.max(0,5-(seed.scheme.ships.length-autoSubs)));
    const rank=!possible?-Infinity:(rankedChance.max>0?1e15:0)+(planned.losShortfall===0?1e14:0)+arrival*1e13+
      // Merged branches share a Boss objective. Once overall arrival is equal,
      // favor combat strength; one particular branch is only a small tie-break.
      (option.arrivalMode==='boss'?rankedChance.min*100:0)-planned.losShortfall*1e9+
      (seed.guideSuitable?3e9:0)+trainingEscorts*1e10+(trainingFlag&&seed.scheme.ships.length>=5?8e9:0)-extraSubs*2e9-trainingFuel*1e6+pathScores(seed,option).rank-seed.scores.routePriority*1e8+
      (option.resourceGoal?resourceRoutes.estimate(store,seed.scheme,seed.route,option).utility*1000:0)+
      (sauryFarming.applies(option)?sauryFarming.preference(store,seed.scheme,pathScores(seed,option)):0)-
      (transportFarming.applies(option)?transportFarming.estimate(store,seed.scheme,seed.route,option,pathScores(seed,option)).penalty:0)-
      (dualTarget.applies(option)?dualTarget.cost(store,seed.scheme,seed.route,option,pathScores(seed,option)).penalty:0);
    cached.set(key,rank);return rank;
  };
  const gearKey=seed=>idsKey(seed.rows);
  // Unrestricted beams can fill every free slot with capital ships. Give a
  // route-friendly hull set one trial, keeping its best routing/air fit.
  const taskChallenger=(ranked,eligible=()=>true)=>adaptiveTemplates?.length?
    strongestHullFit(ranked,row=>guideHull({templates:adaptiveTemplates},row.route.ships),eligible):null;
  const groupCoverage=[],armoredSeeds=new Map();
  const perPathSeeds=requestedRoutes.flatMap(option=>{
    const ranked=seeds.filter(s=>pathRank(s,option,true)>-Infinity)
      .sort((a,b)=>pathRank(b,option,true)-pathRank(a,option,true));
    if(!option.fallback&&hardTargets.has(option.nodes.at(-1))){
      const armored=armoredRepresentative(ranked,s=>routePlans.fleetRequirementAssessment(s.route,option).eligible);
      if(armored){armoredSeeds.set(option,armored);groupCoverage.push(armored);}
    }
    if(adaptiveTask||adaptiveBoss){
      const diverse=adaptiveShortlist(ranked,row=>planning(row,option).nodes,()=>true,8,taskChallenger(ranked));
      groupCoverage.push(...diverse);
      return [...new Set([...diverse,...ranked.slice(0,24)])].slice(0,24);
    }
    const members=variants.get(option.key);if(!members)return ranked.slice(0,24);
    const rows=representatives(ranked,members,24,gearKey);
    groupCoverage.push(...rows.slice(0,members.length));return rows;
  });
  const adaptiveCoverage=fallbackOnly?adaptiveHullGroups(requestedRoutes[0]).flatMap(option=>seeds.filter(seed=>
    routePlans.optionPaths(option).some(nodes=>routePlans.hullPath(seed.route,nodes).max>0)).slice(0,4)):[];
  const reserveSeeds=[...new Map([...perPathSeeds,...adaptiveCoverage,
    ...seeds.slice().sort((a,b)=>b.scores.strengthProxy-a.scores.strengthProxy).slice(0,12),
    ...airSeeds,...aswSeeds,
    ...seeds.filter(seed=>area==='1-1'&&seed.rows.length<=2).slice(0,64),
    ...seeds.filter(seed=>guideSeedKeys.has(idsKey(seed.rows)))]
    .map(row=>[idsKey(row.rows),row])).values()];
  const protectedGearKeys=new Set([...guideSeedKeys,...escortSeeds,...specialSeeds.map(idsKey),...adaptiveCoverage.map(gearKey),...groupCoverage.map(gearKey)]);
  const shortlist=perf.stage('selection.gear-shortlist',()=>gearShortlist(area==='1-1'?reserveSeeds:seeds,{
    routes:requestedRoutes,key:gearKey,rank:(s,o)=>pathRank(s,o,true),scores:pathScores,
    hullPower:s=>s.rows.reduce((n,r)=>n+ctx.combatScore(r),0),airPotential,protectedKeys:protectedGearKeys,
    reserveKeys:new Set(reserveSeeds.map(gearKey)),enabled:area!=='1-1'}));
  const escortCarrier=seed=>seed.profile?.counts?.mixedAsw?.maximum>0&&seed.profile?.counts?.aerialRaid?.maximum>0&&
    seed.rows.some(row=>row.stype===7&&(oaswCapableNow(store,row)||
      /^(大鷹|雲鷹|神鷹)改(?:二)?$/.test((row.master.api_name||'').replace(/\s/g,''))));
  const carrierDiversity=initialWantsAsw?requestedRoutes.flatMap(option=>seeds.filter(seed=>escortCarrier(seed)&&
    Number.isFinite(pathRank(seed,option,true))).sort((a,b)=>pathRank(b,option,true)-pathRank(a,option,true)).slice(0,1)):[];
  const fishingSeeds=requestedRoutes.filter(sauryFarming.northernFishing).flatMap(option=>
    sauryFarming.byEscort(seeds.filter(seed=>Number.isFinite(pathRank(seed,option,true)))
      .sort((a,b)=>pathRank(b,option,true)-pathRank(a,option,true))).flatMap(group=>group.slice(0,2)));
  const additionalSeeds=[...carrierDiversity,...fishingSeeds];
  const selectedGearKeys=new Set([...shortlist.primary,...shortlist.reserve,...additionalSeeds].map(gearKey));
  const gearSeeds=[...new Map([...reserveSeeds,...shortlist.primary,...additionalSeeds].filter(s=>selectedGearKeys.has(gearKey(s)))
    .map(s=>[gearKey(s),s])).values()];
  const gearKinds=airGoal==='ignore'?['los','routing']:['air','los','routing'];
  if(inventory.some(i=>[56,57].includes(Number(i.master.api_type[2]))))gearKinds.push('jets');
  if(gearSeeds.some(seed=>seed.scheme.ships.some(e=>Number(store.const.$ships[store.info.ships[e.id].api_ship_id]?.api_stype)===10)||
    seed.scores.aircraftRisk?.slots.some(s=>s.type===11&&s.risk>=.35)))gearKinds.push('aviation');
  if(area==='1-1')gearKinds.push('opening');
  if(initialWantsAsw)gearKinds.push('asw');
  if(gearSeeds.some(seed=>routeGroundTargets(seed.profile).length))gearKinds.push('ground');
  gearKinds.push('surface');
  if(gearSeeds.some(seed=>seed.profile?.counts?.night?.maximum))gearKinds.push('night');
  let variantAttempts=0;
  const gearPruning={available:gearSeeds.length,primary:shortlist.primary.length,deferred:shortlist.reserve.length,expanded:0};
  const gearStart=candidates.length,gearByKey=new Map();
  const collectGear=()=>{
    candidates.length=gearStart;
    const ordered=gearSeeds.map(s=>gearByKey.get(gearKey(s))).filter(Boolean);
    for(const result of ordered)for(const row of result.singles)collectCandidate(row);
    for(const result of ordered)for(const row of result.combined)collectCandidate(row);
  };
  const gearItems=rows=>rows.map(({scheme,profile,scores})=>
    ({scheme,profile,scores:{airGoalRequired:scores.airGoalRequired,routeAirReference:scores.routeAirReference,
      airPriority:scores.airPriority,aircraftRisk:scores.aircraftRisk}}));
  // Ordinary gear trials use the seed profile, not the requested paths.
  // Keep only immutable evaluation facts, never preset eligibility, donor
  // lists, later rankings or final (path-specific) ground/ASW refits.
  function* fitGear(rows){
    const items=gearItems(rows);
    const dispatch=items=>({kind:'gear',args,routes:requestedRoutes,gearKinds,items});
    if(!fits||initialFits.query!==JSON.stringify(args))return yield dispatch(items);
    const key=i=>gearKey(rows[i]),table=initialFits.gear;
    const mapResult=(result,convert)=>({attempts:result.attempts,
      singles:result.singles.map(convert),combined:result.combined.map(convert)});
    if(!fallbackOnly){
      const results=yield dispatch(items);
      const facts=row=>{
        if(!row)return row;
        const {scheme,route,profile,scores,guideSuitable,routeAfterEquipPending}=row;
        return {scheme,route,profile,scores,guideSuitable,routeAfterEquipPending};
      };
      results.forEach((result,i)=>table.set(key(i),{item:items[i],gearKinds,result:mapResult(result,facts)}));
      return results;
    }
    const {isDeepStrictEqual:equal}=require('node:util');
    const hits=items.map((item,i)=>{
      const saved=table.get(key(i));
      return saved&&equal(gearKinds,saved.gearKinds)&&equal(item,saved.item)?saved.result:null;
    });
    const missing=items.filter((_,i)=>!hits[i]);
    const fresh=missing.length?yield dispatch(missing):[];
    perf.count('candidate.gearReused',items.length-missing.length);
    let next=0;
    return hits.map(hit=>hit?mapResult(hit,row=>{
      if(!row)return row;
      const candidate={...row,donorShipIds:[]};
      if(row.scores.assumedChance[1]>0)
        candidate.preparedPaths=candidatePathFacts(store,candidate,requestedRoutes,args,ctx);
      return candidate;
    }):fresh[next++]);
  }
  const gearResults=yield* fitGear(shortlist.primary);
  gearResults.forEach((result,i)=>{variantAttempts+=result.attempts;gearByKey.set(gearKey(shortlist.primary[i]),result);});
  collectGear();
  if(shortlist.reserve.length||additionalSeeds.length){
    const missing=requestedRoutes.filter(option=>{
      // Dedicated speed/LoS passes below retain their original search pools.
      if(option.strategy)return false;
      const ready=candidates.filter(row=>routePlans.fleetRequirementAssessment(row.route,option).eligible&&
        reachable(row,option)&&planning(row,option).losShortfall===0&&
        (airGoal==='ignore'||(pathScores(row,option).airPolicy==='raidAware'?
          pathScores(row,option).airRankingTier===3:pathScores(row,option).airPriority==='combat'||pathScores(row,option).airGoalTier===3)))
        .sort((a,b)=>pathRank(b,option)-pathRank(a,option)).find(executable);
      if(!ready)return true;
      const arrival=row=>taskAdaptiveArrival(row,option)??(option.arrivalMode==='boss'?
        (row.route.probability??row.route.chanceRange?.[0]??0):strictChance(row,option).min);
      return gearSeeds.some(row=>Number.isFinite(pathRank(row,option,true))&&arrival(row)>arrival(ready)+1e-9);
    });
    // A strong ordinary CVL can otherwise occupy the whole bounded shortlist
    // before a compatible opening-ASW escort carrier gets a fitted chance.
    const primaryKeys=new Set(shortlist.primary.map(gearKey));
    const reserve=[...new Map([...reserveForRoutes(shortlist,missing,gearKey),...additionalSeeds]
      .filter(seed=>!primaryKeys.has(gearKey(seed))).map(seed=>[gearKey(seed),seed])).values()];
    if(reserve.length){
      gearPruning.expanded=reserve.length;
      const more=yield* fitGear(reserve);
      more.forEach((result,i)=>{variantAttempts+=result.attempts;gearByKey.set(gearKey(reserve[i]),result);});collectGear();
    }
  }
  perf.count('candidate.gear.selected',gearPruning.primary);perf.count('candidate.gear.deferred',gearPruning.deferred);
  perf.count('candidate.gear.expanded',gearPruning.expanded);
  // Fit LoS for the selected path; keep the first passing checkpoint instead of
  // letting a stronger but deficient pre-fitting scheme win the final ranking.
  for(const option of requestedRoutes){
    const bases=candidates.filter(s=>routePlans.optionPaths(option).some(nodes=>routePlans.pathChance(s.route,nodes).max>0))
      .sort((a,b)=>pathRank(b,option)-pathRank(a,option));
    const members=variants.get(option.key);
    const finalists=representatives(bases,members,12,s=>idsKey(s.scheme.ships));
    // An exact low LoS score blocks the *current outfit*, not these hulls.
    // Keep the existing bounded repair shortlist for LoS-only repairs too;
    // otherwise changing estimate -> computed silently prunes strong fleets.
    const repairable=seeds.filter(s=>routePlans.optionPaths(option).some(nodes=>routePlans.hullPath(s.route,nodes).max>0&&
      (routePlans.routingNeeds(s.route,nodes).length>0||planning(s,option).losShortfall>0)))
      .sort((a,b)=>Number(guideSeedKeys.has(idsKey(b.rows)))-Number(guideSeedKeys.has(idsKey(a.rows)))||pathRank(b,option,true)-pathRank(a,option,true));
    // Freeze this route's shortlist, fit independently, then append in the
    // original order BEFORE choosing the next route's shortlist.
    const repairs=members?representatives(repairable,members,16,gearKey):repairable.slice(0,16);
    const armored=armoredSeeds.get(option);
    const trials=[...new Map([...finalists,...repairs,...(armored?[armored]:[])].map(row=>[bossVictory.fitKey(row.scheme),row])).values()];
    const fitted=yield {kind:'path-fit',args,routes:requestedRoutes,option,items:trials.map(seed=>({
      scheme:seed.scheme,route:seed.route,profile:seed.profile,
      score:airGoal==='ignore'?null:pathScores(seed,option),nodes:planning(seed,option).nodes||option.nodes}))};
    for(const result of fitted){variantAttempts+=result.attempts;for(const row of result.candidates)collectCandidate(row);}
  }
  // Guide requirements are mandatory, not merely a small rank bonus. In 3-2
  // speed fitting must run even when ordinary speed can randomly visit E.
  const speedFitting=new Map();
  const speedRoutes=groups.flatMap(({mixed,members,search})=>mixed?members.filter(o=>o.strategy):search.strategy?[search]:[]);
  const requests=[];
  for(const option of speedRoutes){
    const allowed=option.strategy.allowedStypes;
    const canFit=row=>{
      if(allowed&&!allowed.includes(row.stype))return false;
      const key=option.strategy.minimumSpeed+':'+row.id;
      if(!speedFitting.has(key)){
        const base=emptyLoadout(store,schemeOf(ctx.fleet,[row]),args.heldSlots);
        speedFitting.set(key,!!fitGuideStrategy(store,base,inventory,{strategy:{minimumSpeed:option.strategy.minimumSpeed}},args.heldSlots));
      }
      return speedFitting.get(key);
    };
    const roster=ctx.roster.filter(canFit);
    requests.push({option,canFit,roster,eligible:fixed.every(canFit)});
  }
  const speedSeeds=routePlans.speedHullSeeds(ctx,{area,phase,requests:requests.filter(r=>r.eligible)},shipFamilyKey);
  perf.count('speed.enumerations',speedSeeds.groups);
  perf.count('speed.attempts',speedSeeds.attempted);
  for(const {option,canFit} of requests){
    const upgraded=speedSeeds.rows.get(option)||[];
    const possibleHulls=[...new Map([...upgraded,...seeds.map(s=>s.rows)].filter(rows=>rows.length>=1&&rows.length<=6&&rows.every(canFit)&&
      routePlans.fleetRequirementAssessment({ships:rows.map(r=>({stype:r.stype,name:r.name}))},option).eligible)
      .map(rows=>[idsKey(rows),rows])).values()];
    const hulls=hullShortlist(possibleHulls,{key:idsKey,roles:[
      rows=>rows.reduce((n,r)=>n+ctx.combatScore(r),0),
      rows=>initialWantsAsw?rows.reduce((n,r)=>n+Math.max(0,aswPotential(store,r)),0):0,
      rows=>rows.reduce((n,r)=>n+(r.master.api_maxeq||[]).reduce((s,c)=>s+Math.sqrt(Number(c)||0),0),0)]});
    const fittedRows=[],speedResults=yield {kind:'speed-fit',args,routes:requestedRoutes,option,items:hulls.map(rows=>rows.map(r=>r.id))};
    for(const result of speedResults){
      variantAttempts+=result.attempts;
      for(const candidate of result.candidates){const row=collectCandidate(candidate);if(row)fittedRows.push(row);}
    }
    // Refit air and LoS after reserving propulsion. Otherwise a new heavy
    // speed fleet could satisfy the route but retain an unfitted air loadout.
    const refitted=yield {kind:'speed-refit',args,routes:requestedRoutes,option,items:fittedRows
      .sort((a,b)=>pathRank(b,option,true)-pathRank(a,option,true)).slice(0,8)
      .map(row=>({scheme:row.scheme,score:pathScores(row,option)}))};
    for(const result of refitted){variantAttempts+=result.attempts;for(const row of result.candidates)collectCandidate(row);}
  }
  // Some routes require a narrow LoS interval, not merely a minimum. Their
  // final fit can reduce surplus reconnaissance after the normal gear passes.
  const intervalRoutes=requestedRoutes.flatMap(option=>{
    if(!option.fallback)return routePlans.optionPaths(option).map(nodes=>({...option,nodes}));
    // The compatibility option covers alternatives, not one merged journey.
    // Refit a bounded set of promising concrete paths instead of repeating the
    // whole multi-path search once for every map path.
    const paths=[...new Map(candidates.filter(row=>Number.isFinite(pathRank(row,option,true)))
      .sort((a,b)=>pathRank(b,option,true)-pathRank(a,option,true)).slice(0,12)
      .map(row=>planning(row,option).nodes).map(nodes=>[nodes.join('>'),nodes])).values()].slice(0,4);
    return paths.map(nodes=>({...option,key:option.key+':los:'+nodes.join('>'),fallback:false,nodes,paths:[nodes]}));
  });
  for(const option of intervalRoutes){
    const finalists=selectLoSFinalists(candidates.filter(row=>
      routePlans.fleetRequirementAssessment(row.route,option).eligible),{
      nodes:option.nodes,key:row=>idsKey(row.scheme.ships),
      rank:row=>pathRank(row,option,true),
      quality:row=>[Number(guideHull(policy,row.scheme.ships.map(s=>ctx.byId.get(s.id)))),
        pathScores(row,option).airRankingTier,row.scores.strengthProxy]});
    const fitted=yield {kind:'los-fit',args,routes:requestedRoutes,option,items:finalists.map(seed=>({scheme:seed.scheme,route:seed.route}))};
    for(const result of fitted){variantAttempts+=result.attempts;for(const row of result.candidates)collectCandidate(row);}
  }
  // Improve a passing fleet locally instead of rebuilding every role at once.
  // No rejected trial enters the final candidate list. Full route/equipment
  // checks remain authoritative; the naked-hull estimate only orders attempts.
  const refinement={tried:0,improved:0};
  // Add combat alternatives only after the original fitting passes. Otherwise
  // their unfinished air/LoS scores can crowd valid baseline hulls out of a
  // bounded shortlist. They share the local-refinement budget below.
  const combatHulls=hullFits?combatSeedRows.filter(hullFits):combatSeedRows;
  const combatResults=fallbackOnly?[]:yield {kind:'combat',args,routes:requestedRoutes,items:[...new Map(combatHulls.map(rows=>[idsKey(rows),rows])).values()]
    .map(rows=>rows.map(r=>r.id))};
  for(const result of combatResults)if(result.candidates[0])preparedPaths.set(result.candidates[0],new Map(result.paths));
  const combatSeeds=combatResults.flatMap(result=>result.candidates).filter(Boolean);
  const lockedIds=new Set([...ctx.fixed,...(args.heldSlots||[]).filter(s=>s&&(s.pin||Object.keys(s.keep||{}).length)).map(s=>s.id)]);
  const byGroup=new Map(groups.filter(g=>g.speedPeers?.size).map(g=>[g.search.groupKey,g]));
  const validFor=(row,option)=>row&&reachable(row,option)&&matchesMember(row.route,option,byGroup.get(option.groupKey));
  const refinementLeader=(option,escort=false)=>candidates.filter(row=>(!escort||carrierEscort(row.route.ships))&&validFor(row,option))
    .sort((a,b)=>pathRank(b,option)-pathRank(a,option)).find(executable);
  const refinementBases=(fallbackOnly?[]:requestedRoutes).map(option=>({option,used:new Set(),tried:0,gains:[],base:refinementLeader(option)}));
  for(const option of escortLanes.keys()){
    const leader=refinementBases.find(state=>state.option===option).base;
    if(!leader||carrierEscort(leader.route.ships))continue;
    const base=refinementLeader(option,true);
    if(base)refinementBases.push({option,used:new Set(),tried:0,gains:[],base,escort:true});
  }
  // Eight trials per route, as before for the default five-route search.
  // Explicitly requesting more routes scales this same bounded allowance.
  const refinementBudget=Math.max(40,refinementBases.length*8);
  for(let round=0;round<2;round++){
    // Every trial in a round uses its route's round-start base. Only accepting
    // a result is dependent: compare in original order with the latest base.
    const tasks=[],owners=[];
    for(const state of refinementBases){
      if(!state.base||refinement.tried>=refinementBudget)continue;
      const previous=state.base;
      if(round===1)state.base=refinementLeader(state.option,state.escort)||previous;
      const changed=idsKey(previous.scheme.ships)!==idsKey(state.base.scheme.ships);
      const {option}=state,base=state.base,rows=base.scheme.ships.map(e=>ctx.byId.get(e.id));
      const profile=profileForRoute(area,base.route,routeProfilePaths(base.route,option));
      const hullScore=combatHullRanker(store,profile);
      const upgrades=positionUpgrades(rows,ctx.roster,{lockedIds,score:hullScore});
      const single=(index,row)=>({rows:rows.map((r,i)=>i===index?row:r),index});
      const fresh=upgrades.filter(u=>u.choices[0].stype===rows[u.index].stype)
        .map(u=>({index:u.index,beforeId:rows[u.index].id,row:u.choices[0],gain:hullScore(u.choices[0])-hullScore(rows[u.index])}))
        .sort((a,b)=>b.gain-a.gain||a.index-b.index);
      const alternatives=round===1?combatSeeds.filter(seed=>pathRank(seed,option,true)>-Infinity&&seed.scheme.ships.length===rows.length&&
        [...lockedIds].every(id=>seed.scheme.ships.some(s=>s.id===id)))
        .sort((a,b)=>pathRank(b,option,true)-pathRank(a,option,true)).slice(0,2)
        .map(seed=>({rows:seed.scheme.ships.map(s=>ctx.byId.get(s.id))})):[];
      const choices=round===0?upgrades.map(({index,choices})=>single(index,choices[0])):[
        // A different route can improve this route's winner during round one.
        // Refit that winner too, rather than returning an unrefined hull set.
        ...changed&&fresh.length?[{rows:combineUpgrades(rows,fresh,lockedIds)},single(fresh[0].index,fresh[0].row)]:[],
        {rows:combineUpgrades(rows,state.gains,lockedIds)},
        ...state.gains.slice().sort((a,b)=>b.gain-a.gain||a.index-b.index)
          .flatMap(({beforeId,row})=>{const index=rows.findIndex(r=>r.id===beforeId);return index<0?[]:[single(index,row)];}),
        ...alternatives,
        ...upgrades.map(({index,choices})=>single(index,choices[0])),
        ...[1,2,3].flatMap(n=>upgrades.filter(u=>u.choices[n]).map(u=>single(u.index,u.choices[n])))];
      for(const {rows:nextRows,index} of choices){
        if(state.tried>=8||refinement.tried>=refinementBudget)break;
        if(hasDuplicateShipFamily(nextRows))continue;
        const key=idsKey(nextRows);if(key===idsKey(rows)||state.used.has(key))continue;state.used.add(key);
        state.tried++;refinement.tried++;
        tasks.push({ids:nextRows.map(r=>r.id),base:{scheme:base.scheme,profile},option});
        owners.push({state,base,index});
      }
    }
    const results=yield {kind:'refinement',args,items:tasks};
    for(let i=0;i<results.length;i++){
      const {candidate:trial,attempts,paths}=results[i],{state,base,index}=owners[i],{option}=state;
      variantAttempts+=attempts;if(!trial)continue;
      preparedPaths.set(trial,new Map(paths));
      const current=base;
      if(!validFor(trial,option)||strictChance(trial,option).probability<strictChance(current,option).probability||
        planning(trial,option).losShortfall>planning(current,option).losShortfall||
        pathScores(trial,option).airRankingTier<pathScores(current,option).airRankingTier||
        current.guideSuitable&&!trial.guideSuitable||
        pathScores(trial,option).openingAswCount<Math.min(pathScores(current,option).openingAswCount,
          aswEscortLimit(profileForRoute(area,current.route,routeProfilePaths(current.route,option)),store))||
        pathRank(trial,option)<=pathRank(current,option)||!executable(trial))continue;
      candidates.push(trial);
      if(round===0&&index!==undefined)state.gains.push({index,beforeId:base.scheme.ships[index].id,row:ctx.byId.get(trial.scheme.ships[index].id),
        gain:pathRank(trial,option)-pathRank(current,option)});
      if(pathRank(trial,option)>pathRank(state.base,option)){state.base=trial;refinement.improved++;}
    }
  }
  // Later hull / air / LoS refinement can replace an early ground kit. Fit the
  // final short list as well, with the selected route's actual target types.
  // Keep the originals: a trial cannot win by breaking routing or air goals.
  // A land-attack or ASW refit can turn around a weak baseline. Give each
  // distinct guide a representative, not just two loadouts of the same hulls.
  const specialistRows=(option,limit,rows=candidates.filter(row=>validFor(row,option))
    .sort((a,b)=>pathRank(b,option)-pathRank(a,option)))=>{
    const members=variants.get(option.key);
    if(!members)return rows.slice(0,limit);
    return [...new Set(members.flatMap(member=>rows.filter(row=>
      routePlans.fleetRequirementAssessment(row.route,member).eligible).slice(0,limit)))];
  };
  const groundFinalists=requestedRoutes.flatMap(option=>specialistRows(option,2).map(row=>({row,
      profile:profileForRoute(area,row.route,routeProfilePaths(row.route,option))})));
  const groundItems=[...new Map(groundFinalists.filter(v=>routeGroundTargets(v.profile).length).map(({row,profile})=>
    [JSON.stringify([row.scheme,profile.examples]),{scheme:row.scheme,profile,scores:row.scores}])).values()];
  if(groundItems.length){
    const fitted=yield {kind:'gear',args,routes:requestedRoutes,gearKinds:['ground'],items:groundItems,finalGround:true};
    for(const result of fitted){variantAttempts+=result.attempts;for(const row of result.singles)collectCandidate(row);}
  }
  // Later hull replacements can acquire a touch pair after the early special
  // seeds were generated. Try only permutations of the equipped finalists;
  // retain hulls, gear ownership and held positions, then recheck actual routes.
  const positioning={tried:0,improved:0},positionLocks=specialPositionLocks(ctx,args.heldSlots);
  const fleetOrdering={tried:0,improved:0,protected:0},auxiliaryRefinement={tried:0,improved:0};
  const balloonRefinement={generated:0,eligible:0};
  const orderTargets=(fallbackOnly?[]:requestedRoutes).flatMap(option=>specialistRows(option,2).map(row=>({row,option})));
  const orderedCandidates=new Map();
  for(const {row:base,option} of orderTargets){
    const rows=base.scheme.ships.map(e=>ctx.byId.get(e.id));
    const byId=new Map(base.scheme.ships.map(e=>[e.id,e]));
    const score=row=>pathScores(row,option);
    const rank=row=>pathRank(row,option);
    for(const core of specialAttackCores(rows).slice(0,16)){
      const ordered=arrangeSpecialAttack(rows,core,{locked:positionLocks,power:r=>plannedCombatStat(store,r,base.scheme,'api_karyoku','api_houg')});
      if(!ordered||idsKey(ordered)===idsKey(rows))continue;
      const scheme={...base.scheme,ships:ordered.map(r=>byId.get(r.id))},key=JSON.stringify(scheme);
      if(!orderedCandidates.has(key)){
        positioning.tried++;orderedCandidates.set(key,evaluateCandidate(ordered,scheme,true));
      }
      const trial=orderedCandidates.get(key);if(!trial)continue;
      if(!validFor(trial,option)||strictChance(trial,option).probability<strictChance(base,option).probability||
        planning(trial,option).losShortfall>planning(base,option).losShortfall||
        base.guideSuitable&&!trial.guideSuitable||score(trial).airRankingTier<score(base).airRankingTier||
        score(trial).specialAttack.bonus<=score(base).specialAttack.bonus||rank(trial)<=rank(base)||!executable(trial))continue;
      if(!candidates.includes(trial)){candidates.push(trial);positioning.improved++;}
    }
  }

  // Refit only excess automatic ASW gear on the winning hulls of each route.
  // A different reachable branch must not dictate this route's surface kit.
  const escortItems=requestedRoutes.flatMap(option=>specialistRows(option,1).flatMap(row=>{
    const profile=profileForRoute(area,row.route,routeProfilePaths(row.route,option)),limit=aswEscortLimit(profile,store);
    if(!Number.isFinite(limit))return [];
    const escorts=aswEscortIds(store,row.scheme.ships,limit,profile);
    const excess=row.scheme.ships.some(entry=>!escorts.has(entry.id)&&entry.slots.some(id=>
      [14,15,40].includes(Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2]))));
    return excess?[{scheme:row.scheme,profile,scores:pathScores(row,option)}]:[];
  }));
  if(escortItems.length){
    const fitted=yield {kind:'gear',args,routes:requestedRoutes,gearKinds:['surface'],items:escortItems};
    for(const result of fitted){variantAttempts+=result.attempts;for(const row of result.singles)collectCandidate(row);}
  }
  // Restore effective ASW packages after late hull/LoS/surface refinements.
  // A native opening attack with no useful damage is not an equipped escort.
  const aswFinalists=requestedRoutes.flatMap(option=>{
    const viable=candidates.filter(row=>validFor(row,option)).sort((a,b)=>pathRank(b,option)-pathRank(a,option));
    const escort=viable.find(row=>row.profile?.counts?.mixedAsw?.maximum>0&&row.profile?.counts?.aerialRaid?.maximum>0&&
      row.scheme.ships.some(entry=>{const ship=store.info.ships[entry.id],master=store.const.$ships[ship.api_ship_id];
        return Number(master.api_stype)===7&&/^(大鷹|雲鷹|神鷹)改(?:二)?$/.test((master.api_name||'').replace(/\s/g,''));}));
    return [...new Set([...specialistRows(option,2,viable),...(escort?[escort]:[])])].map(row=>({scheme:row.scheme,
      profile:profileForRoute(area,row.route,routeProfilePaths(row.route,option)),scores:pathScores(row,option),option}));
  });
  // Different seed passes can converge on exactly the same equipped fleet.
  // Refit it once, keeping distinct path/strategy contexts separate.
  const aswItems=[...new Map(aswFinalists.filter(row=>aswEscortLimit(row.profile,store)>0&&aswCombat.requiresAswPackages(row.profile))
    .map(row=>[JSON.stringify([row.option.key,row.scheme]),row])).values()];
  if(aswItems.length){
    const fitted=yield {kind:'gear',args,routes:requestedRoutes,gearKinds:['asw'],items:aswItems,finalAsw:true};
    for(const result of fitted){variantAttempts+=result.attempts;for(const row of result.singles)collectCandidate(row);}
  }
  // Spend a bounded final pass on escort upgrades after specialist fitting.
  // Lower-cost heavy hulls remain restricted to well-understood easy routes;
  // stronger escorts also matter on difficult surface/installation routes.
  const lightening={tried:0,improved:0},lightTasks=[],lightOwners=[];
  for(const option of fallbackOnly?[]:requestedRoutes){
    const base=candidates.filter(row=>validFor(row,option)).sort((a,b)=>pathRank(b,option)-pathRank(a,option)).find(executable);
    if(!base||area==='1-1')continue;
    const profile=profileForRoute(area,base.route,routeProfilePaths(base.route,option)),difficulty=routeDifficulty(profile);
    const rows=base.scheme.ships.map(e=>ctx.byId.get(e.id));
    const score=combatHullRanker(store,profile);
    // A speed kit competes for the same slots as AA gear. Give one fitted
    // cut-in fleet the same opportunity to upgrade its other hulls.
    const defense=row=>pathScores(row,option).antiAirDefense;
    if(option.strategy?.minimumSpeed&&defense(base)?.exposure>0&&!defense(base).value){
      const aa=candidates.filter(r=>validFor(r,option)&&defense(r)?.value>0)
        .sort((a,b)=>pathRank(b,option)-pathRank(a,option)).find(executable);
      if(aa){
        const {antiAirCutins}=require('../domain/combat/anti_air_cutin');
        const {targetFor}=require('./loadout/combat_value');
        const specialists=aa.scheme.ships.filter(e=>antiAirCutins(targetFor(store,e)).length).map(e=>e.id);
        const original=aa.scheme.ships.map(e=>ctx.byId.get(e.id));
        const next=reinforceSpecialists(original,rows,{lockedIds,score,specialists});
        if(idsKey(next)!==idsKey(original)){
          lightening.tried++;
          lightTasks.push({ids:next.map(r=>r.id),base:{scheme:aa.scheme,profile},option});
          lightOwners.push({base:aa,option});
        }
      }
    }
    const choices=finalHullUpgrades(rows,ctx.roster,{lockedIds,score,
      difficulty,surface:profile.counts?.surface?.maximum>0});
    const seen=new Set([idsKey(rows)]);let count=0;
    for(const next of choices){
      const key=idsKey(next);if(count>=4)break;if(seen.has(key)||hasDuplicateShipFamily(next))continue;seen.add(key);
      count++;lightening.tried++;lightTasks.push({ids:next.map(r=>r.id),base:{scheme:base.scheme,profile},option});
      lightOwners.push({base,option});
    }
  }
  if(lightTasks.length){
    const fitted=yield {kind:'refinement',args,items:lightTasks};
    for(let i=0;i<fitted.length;i++){
      const {candidate:trial,attempts,paths}=fitted[i],{base,option}=lightOwners[i];variantAttempts+=attempts;
      if(!trial)continue;preparedPaths.set(trial,new Map(paths));
      const old=pathScores(base,option),next=pathScores(trial,option);
      const arrival=row=>option.arrivalMode==='boss'?(row.route.probability??row.route.chanceRange?.[0]??0):strictChance(row,option).min;
      if(!validFor(trial,option)||arrival(trial)<arrival(base)||next.airRankingTier<old.airRankingTier||
        planning(trial,option).losShortfall>planning(base,option).losShortfall||
        old.airPriority!=='combat'&&old.routeAirEstimate?.margins?.supremacy?.min>=0&&!(next.routeAirEstimate?.margins?.supremacy?.min>=0)||
        base.guideSuitable&&!trial.guideSuitable||pathRank(trial,option)<=pathRank(base,option)||!executable(trial))continue;
      candidates.push(trial);lightening.improved++;
    }
  }
  // Adaptive searches still need to refine the equipped winner. Do this
  // after all fitting passes and before building routeResults so its displayed
  // path, probability, diagnostics and scores describe the actual winner.
  // The path is intentionally held fixed: a different adaptive path may
  // require a different equipment plan even when both reach the same Boss.
  if(fallbackOnly){
    const option=requestedRoutes[0];
    const arrival=row=>row.route.probability??row.route.chanceRange?.[0]??0;
    const pathKeys=new Set(rankPaths.get(option).map(nodes=>nodes.join('>')));
    const winners=()=>candidates.filter(row=>row.profile?.routePaths?.some(p=>pathKeys.has(p.nodes.join('>')))&&
      pathRank(row,option)>-Infinity&&validFor(row,option))
      .sort((a,b)=>(quests.length?taskAdaptiveArrival(b,option)-taskAdaptiveArrival(a,option):
        option.arrivalMode==='boss'?arrival(b)-arrival(a):0)||pathRank(b,option)-pathRank(a,option));
    const compatible=(base,trial)=>{
      if(!trial||!validFor(trial,option)||!reachable(trial,option))return false;
      const before=planning(base,option),after=planning(trial,option);
      const oldChance=strictChance(base,option),newChance=strictChance(trial,option);
      const old=pathScores(base,option),next=pathScores(trial,option);
      return before.nodes.join('>')===after.nodes.join('>')&&
        newChance.min>=oldChance.min&&newChance.max>=oldChance.max&&arrival(trial)>=arrival(base)&&
        after.losShortfall<=before.losShortfall&&next.airRankingTier>=old.airRankingTier&&
        (old.airPriority==='combat'||!(old.routeAirEstimate?.margins?.supremacy?.min>=0)||next.routeAirEstimate?.margins?.supremacy?.min>=0)&&
        next.specialAttack.bonus>=old.specialAttack.bonus&&
        (next.aswCombat?.readiness??1)>=(old.aswCombat?.readiness??1)&&
        (!base.guideSuitable||trial.guideSuitable)&&executable(trial);
    };
    // Only the first two executable rows enter positioning. Re-rank after
    // this pass only if it actually added a candidate.
    const leaders=[];
    for(const row of winners())if(executable(row)){
      leaders.push(row);if(leaders.length===2)break;
    }
    const beforePositioning=candidates.length;
    for(const base of leaders){
      const rows=base.scheme.ships.map(entry=>ctx.byId.get(entry.id));
      const entries=new Map(base.scheme.ships.map(entry=>[entry.id,entry]));
      for(const core of specialAttackCores(rows).slice(0,16)){
        const ordered=arrangeSpecialAttack(rows,core,{locked:positionLocks,
          power:row=>plannedCombatStat(store,row,base.scheme,'api_karyoku','api_houg')});
        if(!ordered||idsKey(ordered)===idsKey(rows))continue;
        positioning.tried++;
        const trial=evaluateCandidate(ordered,{...base.scheme,ships:ordered.map(row=>entries.get(row.id))},true);
        if(!compatible(base,trial)||pathScores(trial,option).specialAttack.bonus<=pathScores(base,option).specialAttack.bonus||
          pathRank(trial,option)<=pathRank(base,option))continue;
        candidates.push(trial);positioning.improved++;
      }
    }
    // Apply the same bounded final equipment and order proposals as preset
    // routes. Keep each accepted proposal as the base for the next one.
    let base=candidates.length===beforePositioning?leaders[0]:winners().find(executable);
    if(base){
      let profile=profileForRoute(area,base.route,[planning(base,option).nodes]);
      for(const proposal of auxiliaryVariants(store,base.scheme,equipmentForFleet(inventory,base.scheme.ships,args.automaticFilters),
        {profile,heldSlots:args.heldSlots})){
        auxiliaryRefinement.tried++;
        const trial=evaluateCandidate(base.scheme.ships.map(entry=>ctx.byId.get(entry.id)),proposal.scheme,true);
        if(!compatible(base,trial)||pathScores(trial,option).rank<=pathScores(base,option).rank||
          pathRank(trial,option)<pathRank(base,option))continue;
        candidates.unshift(trial);base=trial;auxiliaryRefinement.improved++;
        profile=profileForRoute(area,base.route,[planning(base,option).nodes]);
      }
      for(const choice of fleetOrderChoices(store,base.scheme,profile,base.scheme.ships.map(entry=>ctx.byId.get(entry.id)),
        {locked:positionLocks,air:pathScores(base,option)})){
        fleetOrdering.tried++;
        const trial=evaluateCandidate(choice.scheme.ships.map(entry=>ctx.byId.get(entry.id)),choice.scheme,true);
        if(!compatible(base,trial)||pathRank(trial,option)<pathRank(base,option))continue;
        candidates.unshift({...trial,fleetOrderReason:choice.reason});
        fleetOrdering.improved++;if(choice.protection)fleetOrdering.protected++;break;
      }
    }
  }
  // Resource equipment is tested against the actual route and combat score,
  // not installed blindly over planes, held slots, or a required LoS fit.
  for(const option of requestedRoutes.filter(row=>row.resourceGoal)){
    const bases=candidates.filter(row=>validFor(row,option)).sort((a,b)=>pathRank(b,option)-pathRank(a,option)).filter(executable).slice(0,4);
    for(const base of bases){
      const allowed=equipmentForFleet(inventory,base.scheme.ships,args.automaticFilters);
      for(const proposal of resourceRoutes.variants(store,base.scheme,allowed,args.heldSlots,option.resourceGoal.kind)){
        const trial=evaluateCandidate(proposal.ships.map(entry=>ctx.byId.get(entry.id)),proposal,true);
        if(!trial||!validFor(trial,option)||!executable(trial))continue;
        const before=strictChance(base,option),after=strictChance(trial,option);
        if(after.min+1e-9<before.min||planning(trial,option).losShortfall>planning(base,option).losShortfall||
          pathScores(trial,option).airRankingTier<pathScores(base,option).airRankingTier)continue;
        candidates.push(trial);
      }
    }
  }
  for(const option of requestedRoutes.filter(sauryFarming.applies)){
    const sorted=candidates.filter(row=>validFor(row,option)).sort((a,b)=>pathRank(b,option)-pathRank(a,option)).filter(executable);
    const bases=sauryFarming.northernFishing(option)?sauryFarming.byEscort(sorted).flatMap(group=>
      sauryFarming.representatives(group,row=>pathScores(row,option))):sorted.slice(0,4);
    for(const base of bases){
      const allowed=equipmentForFleet(inventory,base.scheme.ships,args.automaticFilters);
      const floor=require('./loadout/combat_floor').createCombatFloor(store,base.scheme,base.profile);
      for(const proposal of sauryFarming.variants(store,base.scheme,allowed,args.heldSlots,24,area)){
        const trial=evaluateCandidate(proposal.ships.map(entry=>ctx.byId.get(entry.id)),proposal,true);
        if(!trial||!validFor(trial,option)||!executable(trial)||!floor(trial.scheme)||!sauryFarming.preservesAsw(store,base.scheme,trial.scheme,area))continue;
        if(strictChance(trial,option).min<strictChance(base,option).min||
          planning(trial,option).losShortfall>planning(base,option).losShortfall||
          pathScores(trial,option).airRankingTier<pathScores(base,option).airRankingTier||
          (pathScores(trial,option).aswCombat?.readiness??1)<(pathScores(base,option).aswCombat?.readiness??1)||
          (pathScores(trial,option).openingTorpedoCount??0)<(pathScores(base,option).openingTorpedoCount??0))continue;
        candidates.push(trial);
      }
    }
  }
  const farm=farming.createSession(),cargoBases=new Map(),farmWinners=new Map();
  function taskReading(row,option,samples){
    const policy=dualTarget.applies(option)?dualTarget:transportFarming;
    return policy.combatReference(store,row.scheme,row.route,
      profileForRoute(area,row.route,routeProfilePaths(row.route,option)),args.landBases,farm,samples);
  }
  for(const option of requestedRoutes.filter(transportFarming.applies)){
    const seenShapes=new Set(),bases=candidates.filter(row=>validFor(row,option)).sort((a,b)=>pathRank(b,option)-pathRank(a,option))
      .filter(executable).filter(row=>{const key=row.route.ships.map(ship=>ship.stype).sort((a,b)=>a-b).join(',');
        if(seenShapes.has(key))return false;seenShapes.add(key);return true;}).slice(0,6);
    for(const base of bases){
      const allowed=equipmentForFleet(inventory,base.scheme.ships,args.automaticFilters);
      const variants=transportFarming.variants(store,base.scheme,allowed,args.heldSlots,24);if(!variants.length)continue;
      const baseline=taskReading(base,option);
      if(!baseline)continue;
      for(const proposal of variants){
        const trial=evaluateCandidate(proposal.ships.map(entry=>ctx.byId.get(entry.id)),proposal,true);
        if(!trial||!validFor(trial,option)||!executable(trial))continue;
        const before=strictChance(base,option),after=strictChance(trial,option);
        if(after.min+1e-9<before.min||planning(trial,option).losShortfall>planning(base,option).losShortfall||
          pathScores(trial,option).airRankingTier<pathScores(base,option).airRankingTier||
          (pathScores(trial,option).openingTorpedoCount??0)<(pathScores(base,option).openingTorpedoCount??0))continue;
        const combat=taskReading(trial,option);
        if(transportFarming.preservesCombat(baseline,combat)){
          cargoBases.set(trial,base);
          candidates.push(trial);
        }
      }
    }
  }
  // Compare bounded complete AA + ASW/night alternatives on eligible routes,
  // retaining the actual ASW coverage, torpedoes and route constraints.
  for(const option of requestedRoutes.filter(o=>!o.resourceGoal&&!o.saury&&!transportFarming.applies(o))){
    const bases=candidates.filter(row=>validFor(row,option)&&reachable(row,option)).sort((a,b)=>pathRank(b,option)-pathRank(a,option))
      .filter(executable).slice(0,2);
    for(const base of bases){
      const profile=profileForRoute(area,base.route,routeProfilePaths(base.route,option));
      const mixedContext=require('./loadout/mixed_escort_context').mixedEscortContext(profile);
      if(!mixedContext)continue;
      const allowed=equipmentForFleet(inventory,base.scheme.ships,args.automaticFilters);
      for(const proposal of require('./loadout/mixed_escort_roles').mixedEscortVariants(store,base.scheme,allowed,{profile,heldSlots:args.heldSlots})){
        const trial=evaluateCandidate(proposal.ships.map(entry=>ctx.byId.get(entry.id)),proposal,true);
        if(!trial||!validFor(trial,option)||!reachable(trial,option)||!executable(trial))continue;
        const old=pathScores(base,option),next=pathScores(trial,option);
        if(strictChance(trial,option).min<strictChance(base,option).min||
          planning(trial,option).losShortfall>planning(base,option).losShortfall||next.airRankingTier<old.airRankingTier||
          !require('./loadout/mixed_escort_context').preservesMixedEscort(old,next,mixedContext))continue;
        candidates.push(trial);
      }
    }
  }
  let currentFleet=null;
  const equippedVariants=[];
  if(requestedRoutes.some(option=>option.resourceGoal?.kind==='reconNail')){
    const draftFleet=require('../application/draft_fleet'),imported=draftFleet.importFleet(store,ctx.fleet);
    if(imported.status==='ready'){
      const equipped=draftFleet.scheme(imported.slots,ctx.fleet);
      const rows=equipped.ships.map(ship=>ctx.byId.get(ship.id));
      if(allowedSizes.has(rows.length)&&rows.every(row=>row?.available)&&fixed.every(row=>rows.includes(row))&&
        !hasDuplicateShipFamily(rows)){
        currentFleet=evaluateCandidate(rows,equipped,'asEquipped');
        if(currentFleet){
          const owned=equipmentForFleet(inventory,currentFleet.scheme.ships,args.automaticFilters);
          for(const variant of resourceRoutes.variants(store,currentFleet.scheme,owned,args.heldSlots,'reconNail')){
            const trial=evaluateCandidate(rows,variant,'asEquipped');
            if(trial)equippedVariants.push(trial);
          }
        }
      }
    }
  }
  const victoryGoals=new Map(),reservedFits=new Map(),escortPilots=new Map(),transportSeeds=new Map();
  function escortPilot(row,option,goal){
    const profile=profileForRoute(area,row.route,routeProfilePaths(row.route,option));
    if(!mixedBoss(store,profile,goal))return null;
    const basis=bossVictory.routeBasis(row,option,goal.destination);
    if(!basis)return null;
    const stock=equipmentForFleet(inventory,row.scheme.ships,args.automaticFilters);
    const hulls=row.scheme.ships.map(s=>ctx.byId.get(s.id));
    const base={...row,scores:pathScores(row,option)};
    for(const scheme of bossAswFits(store,row.scheme,stock,{profile,goal,heldSlots:args.heldSlots})){
      const trial=evaluateCandidate(hulls,scheme,'asEquipped');
      if(!validFor(trial,option)||!executable(trial)||row.guideSuitable&&!trial.guideSuitable&&
        !guideReady(policy,area,phase,store,trial.scheme,hulls,trial.route,trial.profile,{verifyOpeners:true}))continue;
      const fitted={...trial,scores:pathScores(trial,option)};
      if(!safeDefenseFit(base,fitted,option,args.landBases)||
        JSON.stringify(bossVictory.routeBasis(trial,option,goal.destination))!==JSON.stringify(basis))continue;
      escortPilots.set(option.key,fitted);
      return fitted;
    }
    return null;
  }
  const rankedFor=(option,source=candidates)=>{
    const pool=option.resourceGoal?.kind==='reconNail'&&currentFleet?source.concat(currentFleet,equippedVariants):source;
    const paths=new Set(routePlans.optionPaths(option).map(p=>p.join('>')));
    const possible=pool.filter(row=>row.profile?.routePaths?.some(p=>paths.has(p.nodes.join('>')))&&pathRank(row,option)>-Infinity);
    const viable=possible.filter(row=>reachable(row,option)&&(!option.strategy||routePlans.strategyAssessment(row.route,option).eligible))
      .sort((a,b)=>(option.fallback&&quests.length?taskAdaptiveArrival(b,option)-taskAdaptiveArrival(a,option):option.arrivalMode==='boss'?
        (b.route.probability??b.route.chanceRange?.[0]??0)-(a.route.probability??a.route.chanceRange?.[0]??0):0)||pathRank(b,option)-pathRank(a,option));
    return {possible,viable};
  };
  // The union predicate is search-only. Restore a real guide before any
  // guide-specific dispatches, final loadout checks or public diagnostics.
  const selected=[];
  let extensionSearch;
  for(const group of groups){
    const {search,members,preferred}=group;
    const ranked=rankedFor(search);
    let challenger=null;
    if(area==='1-6'&&target==='N'){
      const base=ranked.viable.find(executable);
      if(base){
        const profile=profileForRoute(area,base.route,routeProfilePaths(base.route,search));
        challenger=arrivalEscort.bestRefit(store,base,equipmentForFleet(inventory,base.scheme.ships,args.automaticFilters),{
          profile,heldSlots:args.heldSlots,goal:airGoal,scoreFor:row=>pathScores(row,search),evaluate:scheme=>{
            variantAttempts++;
            const trial=evaluateCandidate(scheme.ships.map(e=>ctx.byId.get(e.id)),scheme,true);
            if(!validFor(trial,search)||base.guideSuitable&&!trial.guideSuitable||
              planning(base,search).nodes.join('>')!==planning(trial,search).nodes.join('>')||
              taskAdaptiveArrival(trial,search)<taskAdaptiveArrival(base,search)||
              !require('../application/joint_fitting_comparison').preservesRouting(base,trial,search,args.landBases)||!executable(trial))return null;
            return trial;
          }});
        if((!adaptiveTask||airGoal==='supremacy')&&arrivalEscort.improvesArrival(store,base,challenger,planning(base,search).nodes,args.landBases))
          ranked.viable.unshift(challenger);
      }
    }
    if((adaptiveTask||adaptiveBoss)&&!yamatoQuest&&airGoal!=='supremacy'){
      // Give a powerful fleet its own pilot even when smaller fleets have
      // better routing odds or occupy all of the first journey buckets.
      if(adaptiveBoss)challenger=ranked.viable.slice().sort((a,b)=>b.scores.strengthProxy-a.scores.strengthProxy).find(executable);
      challenger??=taskChallenger(ranked.viable,executable);
      const journey=row=>planning(row,search).nodes;
      const contenders=adaptiveShortlist(ranked.viable,journey,executable,8,challenger);
      const destination=contenders.length&&planning(contenders[0],search).nodes.at(-1);
      const goal=target==='boss'?bossVictory.objective(quests,area,phase,destination):
        arrivalObjective(quests,area,phase,target,destination);
      if(goal){
        // Keep the original leader in the matched pilot. A smaller fleet
        // can still win, even if the route allows all six ships.
        const cores=new Map(),maximum=Math.max(...allowedSizes);
        for(const row of ranked.viable){
          const size=row.scheme.ships.length;
          if(size<maximum&&!cores.has(size)&&executable(row))cores.set(size,row);
        }
        if(cores.size){
          const {extensions,extensionChoices}=require('./adaptive_extensions');
          const trials=[];
          for(const {base,rows} of extensions(ctx,search,[...cores.values()],allowedSizes)){
            const draft=emptyLoadout(store,schemeOf(ctx.fleet,rows),args.heldSlots);
            draft.ships.splice(0,base.scheme.ships.length,...base.scheme.ships);
            const trial=evaluateCandidate(rows,draft);
            if(trial)trials.push(trial);
          }
          const additions=rankedFor(search,trials);
          const known=new Set(contenders.map(r=>JSON.stringify(r.scheme.ships)));
          const extra=extensionChoices(additions.viable,journey,
            r=>!known.has(JSON.stringify(r.scheme.ships))&&executable(r),
            r=>routePlans.pathChance(r.route,journey(r)).min===1);
          extensionSearch={fitted:trials.length,viable:additions.viable.length,
            shortlisted:extra.map(row=>({size:row.scheme.ships.length,path:journey(row)}))};
          if(extra.length){
            ranked.possible.push(...additions.possible);
            contenders.splice(challenger?2:1,0,...extra);
            contenders.splice(8);
          }
        }
        const choice=yield* bossVictory.chooseAdaptiveSteps(store,search,contenders,args.landBases,goal);
        if(choice.option.adaptivePlan){
          const viable=[choice.row,...contenders.filter(row=>row!==choice.row&&
            bossVictory.routeBasis(row,choice.option,destination))];
          selected.push({option:choice.option,possible:ranked.possible,viable,compared:choice.compared});
          continue;
        }
      }
    }
    if(members.length===1){selected.push({option:search,...ranked});continue;}
    const goal=target==='boss'&&bossVictory.objective(quests,area,phase,search.nodes.at(-1));
    const finalists=yield* chooseMembers(store,group,ranked.viable,executable,args,goal,escortPilot);
    if(preferred&&!finalists.includes(preferred))selected.push({option:preferred,...rankedFor(preferred)});
    for(const option of finalists){
      selected.push({option,possible:ranked.possible.filter(row=>routePlans.fleetRequirementAssessment(row.route,option).eligible),
        viable:ranked.viable.filter(row=>matchesMember(row.route,option,group))});
      if(taskRanks.has(search))taskRanks.set(option,taskRanks.get(search));
    }
  }
  const finalRoutes=new Map(selected.map(({option})=>[option.key,option]));
  const review=require('./sortie_review').createReview(store,args.landBases);
  function* selectRoute({option,possible,viable}){
    const reconnaissance=option.resourceGoal?.kind==='reconNail';
    // Compare a bounded set of finalists with the same combat reference
    // scenarios. A scenario fraction is a ranking signal, not a real risk
    // probability; when any simulation is unavailable keep the normal rank.
    let reconWinner=null;
    if(reconnaissance){
      const preferS=quests.some(quest=>quest.goals?.some(goal=>goal.kind==='bossWin'&&goal.map===area&&goal.rankMin==='S'));
      const eligible=viable.filter(executable),upgrades=[];
      // Preserve an equal-loadout comparison for stronger owned copies of the
      // same remodel. Bounded search can otherwise retain only the low-level
      // copy. Fixed hulls, holds, equipment sources and route checks still win.
      const scout=eligible.slice().sort((a,b)=>resourceRoutes.reconnaissanceScore(store,b.scheme)-
        resourceRoutes.reconnaissanceScore(store,a.scheme))[0];
      for(const base of [...new Set([...eligible.slice(0,3),scout].filter(Boolean))]){
        for(const [index,entry] of base.scheme.ships.entries()){
          if(lockedIds.has(entry.id))continue;
          const old=ctx.byId.get(entry.id);
          const better=ctx.roster.filter(row=>row.ship.api_ship_id===old.ship.api_ship_id&&row.level>old.level)
            .sort((a,b)=>b.level-a.level||a.id-b.id)[0];
          if(!better)continue;
          const ships=base.scheme.ships.map((ship,i)=>i===index?{...ship,id:better.id}:ship);
          const rows=ships.map(ship=>ctx.byId.get(ship.id));
          if(hasDuplicateShipFamily(rows))continue;
          const trial=evaluateCandidate(rows,{...base.scheme,ships},'asEquipped');
          if(trial&&validFor(trial,option)&&planning(trial,option).losShortfall===0&&executable(trial))upgrades.push(trial);
          if(upgrades.length>=4)break;
        }
        if(upgrades.length>=4)break;
      }
      // Also compare an upgraded destroyer screen, retaining its actual fit.
      // A higher level alone does not select it: only a stronger hull proxy is
      // proposed, and the same route and B-win simulation decide the winner.
      const screens=[];
      for(const base of [...new Set([...upgrades.slice(0,2),...eligible.slice(0,2),scout].filter(Boolean))]){
        let current=base,changed=0;
        for(const [index,entry] of base.scheme.ships.entries()){
          const old=ctx.byId.get(entry.id);
          if(old?.stype!==2||lockedIds.has(entry.id))continue;
          const choices=ctx.roster.filter(row=>row.stype===2&&row.level>old.level&&ctx.combatScore(row)>ctx.combatScore(old))
            .sort((a,b)=>ctx.combatScore(b)-ctx.combatScore(a)||b.level-a.level||a.id-b.id).slice(0,8);
          for(const choice of choices){
            const ships=current.scheme.ships.map((ship,i)=>i===index?{...ship,id:choice.id}:ship);
            const rows=ships.map(ship=>ctx.byId.get(ship.id));
            if(hasDuplicateShipFamily(rows))continue;
            const trial=evaluateCandidate(rows,{...current.scheme,ships},'asEquipped');
            if(!trial||!validFor(trial,option)||planning(trial,option).losShortfall>0||!executable(trial))continue;
            current=trial;changed++;screens.push(trial);break;
          }
          if(changed>=2)break;
        }
        if(changed>1)screens.unshift(current);
        if(screens.length>=6)break;
      }
      const openers=require('./loadout/role_fits').reconOpeners(store,[screens[0],eligible[0],scout],{
        ctx,lockedIds,inventory,automaticFilters:args.automaticFilters,fit:(rows,scheme)=>{
          const trial=evaluateCandidate(rows,scheme,'asEquipped');
          return trial&&validFor(trial,option)&&planning(trial,option).losShortfall===0&&executable(trial)?trial:null;
        }});
      reconWinner=resourceRoutes.chooseReconFleet(store,[...screens,...upgrades,...eligible],currentFleet,option,args.landBases,preferS,openers);
    }
    if(transportFarming.applies(option)){
      // Compare distinct hull groups: six nearly identical loadouts should
      // not crowd a cheaper viable fleet out of the bounded combat check.
      const eligible=viable.filter(executable);
      const readings=eligible.map(row=>{
        const rank=pathRank(row,option),scores=pathScores(row,option);
        const penalty=transportFarming.estimate(store,row.scheme,row.route,option,scores).penalty;
        return {row,rank,rawRank:rank+penalty,cost:penalty/1000,airTier:scores.airRankingTier};
      });
      // A cargo refit must never be its own fallback. Retain an unmodified
      // reference even if a variant already occupies its hull group.
      const anchor=readings.filter(r=>!cargoBases.has(r.row)).sort((a,b)=>b.rawRank-a.rawRank)[0];
      const seenShapes=new Set(),rows=readings.filter(({row})=>{
        const key=row.route.ships.map(ship=>ship.stype).sort((a,b)=>a-b).join(',');
        if(seenShapes.has(key))return false;seenShapes.add(key);return true;
      }).slice(0,6);
      if(anchor&&!rows.includes(anchor))rows.push(anchor);
      const best=farming.review(rows,farm,(row,samples)=>{
        const combat=taskReading(row,option,samples);
        if(samples===farming.COMPARISON&&cargoBases.has(row)&&
          !transportFarming.preservesCombat(taskReading(cargoBases.get(row),option,samples),combat))return null;
        return combat;
      },transportFarming.choose,anchor,readings.find(r=>!cargoBases.has(r.row)));
      if(best){
        viable.unshift(...viable.splice(viable.indexOf(best.row),1));
        if(best.combat?.samples===farming.COMPARISON)farmWinners.set(option.key,best);
      }
    }
    if(dualTarget.applies(option)){
      const eligible=viable.filter(executable);
      const costs=new Map();
      const cost=row=>{
        if(!costs.has(row))costs.set(row,dualTarget.cost(store,row.scheme,row.route,option,pathScores(row,option)));
        return costs.get(row);
      };
      const rawRank=row=>pathRank(row,option)+cost(row).penalty;
      // Retain both a strong reference and economical, different hull shapes;
      // compare only equally valid, fully fitted and executable candidates.
      const shape=row=>row.route.ships.map(ship=>ship.stype).sort((a,b)=>a-b).join(',');
      const shapes=[...new Set(eligible.map(shape))].slice(0,6);
      const lightBySize=[2,3,4,5,6].map(size=>eligible.filter(row=>row.route.ships.length===size&&
        (option.id==='2-1-dual-aviation-battleships'?
          row.route.ships.filter(ship=>ship.stype===10).length===2&&row.route.ships.every(ship=>[2,3,4,10,13,14].includes(ship.stype)):
          row.route.ships.filter(ship=>ship.stype===7).length>=3)));
      const balancedRank=row=>rawRank(row)-cost(row).value*100000;
      const ordered=[eligible.slice().sort((a,b)=>rawRank(b)-rawRank(a))[0],
        ...lightBySize.map(rows=>rows.slice().sort((a,b)=>rawRank(b)-rawRank(a))[0]),
        ...lightBySize.map(rows=>rows.slice().sort((a,b)=>balancedRank(b)-balancedRank(a))[0]),
        ...lightBySize.map(rows=>rows[0]),
        ...shapes.map(key=>eligible.filter(row=>shape(row)===key).sort((a,b)=>rawRank(b)-rawRank(a))[0]),
        ...shapes.map(key=>eligible.find(row=>shape(row)===key))].filter(Boolean);
      const finalists=[...new Set(ordered)].slice(0,12);
      const rows=finalists.map(row=>({row,rawRank:rawRank(row),airTier:pathScores(row,option).airRankingTier,
        cost:cost(row).value}));
      const best=farming.review(rows,farm,(row,samples)=>taskReading(row,option,samples),dualTarget.choose);
      if(best){
        viable.unshift(...viable.splice(viable.indexOf(best.row),1));
        if(best.combat?.samples===farming.COMPARISON)farmWinners.set(option.key,best);
      }
    }
    const fishing=sauryFarming.northernFishing(option)?sauryFarming.compareNorthern(store,viable.filter(executable),
      option,row=>pathScores(row,option),args.landBases):null;
    const finishBossFleet=row=>
      finishRecommendation({...row,routeKey:option.key,selectedPath:option.nodes,pathChance:strictChance(row,option),
        profile:profileForRoute(area,row.route,routeProfilePaths(row.route,option)),scores:pathScores(row,option)},0);
    const taskRank=taskRanks.get(option);
    const ordinary=viable.find(executable);
    const needsCover=ordinary&&bossRoutes.some(route=>route===option||option.groupKey&&route.groupKey===option.groupKey)&&airGoal==='superiority'&&
      pathScores(ordinary,option).airGoalShortfall>0&&ordinary.route.ships.some(ship=>[7,11,18].includes(ship.stype));
    const combatWinner=airGoal!=='supremacy'&&(taskRank||needsCover)&&(yield* chooseBossFleetSteps(store,option,viable,finishBossFleet,fitted=>{
      if(airGoal!=='superiority')return [];
      const {carrierCoverLoadouts}=require('./loadout/carrier_cover');
      const stock=equipmentForFleet(inventory,fitted.scheme.ships,args.automaticFilters);
      const variants=[];
      for(const [layout,scheme] of carrierCoverLoadouts(store,fitted.scheme,stock,args.heldSlots).entries()){
        const trial=evaluateCandidate(scheme.ships.map(ship=>ctx.byId.get(ship.id)),scheme,'asEquipped');
        if(!validFor(trial,option)||!require('../application/joint_fitting_comparison').preservesRouting(fitted,trial,option,args.landBases)||
          !executable(trial))continue;
        variants.push({layout,row:trial,fitted:{...fitted,scheme:trial.scheme,route:{...trial.route,fixedArrivalCondition:routes.fixedArrivalCondition(trial.route)},
          scores:pathScores(trial,option),profile:profileForRoute(area,trial.route,routeProfilePaths(trial.route,option)),
          donorShipIds:trial.donorShipIds,routeAfterEquipPending:trial.routeAfterEquipPending}});
      }
      return variants;
    },executable,args.landBases,{hullLimit:taskRank==='S'?16:taskRank==='A'?4:1,planBases:true,
      goal:bossVictory.objective(quests,area,option.phase||phase,option.nodes.at(-1)),onProgress}));
    const compare=!reconWinner&&!fishing&&!transportFarming.applies(option)&&!dualTarget.applies(option)&&
      !option.adaptivePlan&&(target!=='boss'||option.saury);
    const selectedFit=compare&&review.choose(viable.filter(executable),option,row=>pathScores(row,option));
    const item=combatWinner?.row||reconWinner||fishing?.winner||selectedFit||ordinary,chance=item?strictChance(item,option):null;
    if(item&&(!adaptiveTask||option.adaptivePlan||yamatoQuest)&&target==='boss'&&airGoal!=='supremacy'&&!option.resource&&!option.resourceGoal&&
      !option.training&&!sauryFarming.applies(option)&&!transportFarming.applies(option)&&!dualTarget.applies(option)){
      const paths=routePlans.fleetPaths(item.route,option),destination=paths[0]?.at(-1);
      const goal=item.route.targetNodes?.includes(destination)&&paths.every(p=>p.at(-1)===destination)&&
        bossVictory.objective(quests,area,option.phase||phase,destination);
      if(goal){
        victoryGoals.set(option.key,goal);
        const pathProfile=profileForRoute(area,item.route,paths);
        if(transportGauge.applies(routeData.getEncounter(area),goal,pathProfile,item.route)){
          const alternate=transportGauge.alternate(store,item,viable,inventory,args,executable);
          transportSeeds.set(option.key,{alternate:alternate?.scheme});
        }
        const reserve=bossVictory.reserveFits(viable,item,executable,quests.length||option.fallback?null:pathProfile);
        if(!yamatoQuest&&hardTargets.has(destination)){
          if(armorByNode.get(destination)>0){
            const salvo=bossVictory.strongestSalvo(viable,executable);
            if(salvo)reserve.push({name:'search-salvo',scheme:salvo.scheme});
          }
          const armored=armoredRepresentative(viable,executable);
          if(armored&&bossVictory.fitKey(armored.scheme)!==bossVictory.fitKey(item.scheme))
            reserve.push({name:'search-armored',scheme:armored.scheme});
        }
        // Keep one opening-torpedo and carrier alternative even if a pure
        // air-power shortlist would discard its hulls before fitting escorts.
        if(!yamatoQuest&&mixedBoss(store,pathProfile,goal)){
          const opening=viable.filter(v=>v.scores.openingTorpedoCount>=2&&v.scores.carrierStrikeProxy>0)
            .sort((a,b)=>b.scores.openingTorpedoProxy-a.scores.openingTorpedoProxy||
              b.scores.carrierStrikeProxy-a.scores.carrierStrikeProxy).find(executable);
          if(opening&&bossVictory.fitKey(opening.scheme)!==bossVictory.fitKey(item.scheme))
            reserve.push({name:'mixed-opening',scheme:opening.scheme});
        }
        reservedFits.set(option.key,reserve);
      }
    }
    if(item)return {key:option.key,item:{...item,...(combatWinner?{finished:combatWinner.fitted}:{}),
      ...(fishing?{fishingComparison:fishing.comparison}:{}),profile:profileForRoute(area,item.route,routeProfilePaths(item.route,option)),
      routeKey:option.key,selectedPath:planning(item,option).nodes,pathChance:chance,scores:pathScores(item,option)}};
    const closest=possible.slice().sort((a,b)=>pathRank(b,option)-pathRank(a,option))[0]||seeds[0];
    const diagnostics=routePlans.routeDiagnostics(closest?.route||initial,option);
    const diagnosticPaths=option.fallback&&!option.adaptivePlan?[routePlans.optionPlanning(closest?.route||initial,option).nodes]:routePlans.optionPaths(option);
    const namedDetails=diagnosticPaths.map(nodes=>
      selectionFilters.shipRequirementWarningDetails(store,routePlans.namedShipRequirements(area,nodes,phase),ctx,args.automaticFilters));
    const namedWarnings=namedDetails.map(details=>details.map(detail=>detail.text));
    const missingShips=namedWarnings.length&&namedWarnings.every(w=>w.length)?[...new Set(namedWarnings.flat())]:[];
    if(missingShips.length)diagnostics.warnings.unshift(...missingShips);
    const briefShipDetails=missingShips.length?diagnosticPaths.flatMap(nodes=>
      selectionFilters.shipRequirementWarningDetails(store,routePlans.namedShipRequirements(area,nodes,phase),ctx,args.automaticFilters,{compact:true})):[];
    const briefShips=briefShipDetails.map(detail=>detail.text);
    // Additive structured metadata is used only for display. The original
    // strings remain the compatibility and deduplication inputs.
    if(briefShipDetails.length)diagnostics.briefWarningDetails=[...new Map(briefShipDetails.map(detail=>[detail.text,detail])).values()];
    diagnostics.briefWarnings=[...new Set([...briefShips,...diagnostics.points.filter(p=>p.status!=='random').flatMap(p=>{
      const label=p.from===null?null:`${p.from==='start'?'出发点':p.from} → ${p.to}`;
      if(label&&briefShips.some(s=>s.startsWith(label+'：')))return [];
      return [label?`${label}：${p.status==='blocked'?'带路条件未满足':'带路条件待确认'}`:p.summary];
    })])];
    const unconfirmed=diagnostics.chance.probability===null;
    const unmet=closest?planning(closest,option).losRequirements.filter(r=>r.shortfall>0||r.shortfall===null):[];
    return {...option,status:unconfirmed?'unconfirmed':'notFound',chance:null,diagnostics,
      requirements:[...new Map(diagnosticPaths.flatMap(nodes=>routePlans.requirements(area,nodes,phase)).map(r=>[r.from+'>'+r.to,r])).values()],
      message:(quests.length?'本轮未找到同时满足已选任务及路线条件的编成；请调整勾选任务或固定舰娘。':missingShips.length?'所选路线缺少可用的带路船，持有情况与排除原因如下。':option.strategy?strategyFailure(store,ctx,option,inventory,args.heldSlots):
        unconfirmed?'尚无到达率可确认的方案，以下分岐资料或条件需核实。':
        '本轮未找到可沿此路线抵达的配置；以下按候选编成列出全部受阻条件，不代表所有编成都无法通过。')+
        (diagnostics.warnings.length?'\n'+diagnostics.warnings.join('\n'):'')+
        (unmet.length?'\n索敌缺口：'+unmet.map(r=>`${r.from} → ${r.to}，系数 ${r.coefficient}，当前 ${r.score===null?'未知':r.score.toFixed(1)}，需 ≥ ${r.required}`).join('；'):''),
      unmetRequirements:unmet};
  }
  const routeResults=yield* reviewRoutes(store,selected.map(selectRoute));
  const picked=routeResults.flatMap(r=>r.item?[r.item]:[]);
  if(compact&&!picked.length){
    perf.count('search.compactFallback');
    return yield* searchNormalFleet(store,args,selectedOptions,onProgress,false);
  }
  const guideWarnings=routeResults.filter(r=>!r.item).map(r=>`${r.title||r.key}未找到满足路线和装备要求的编成`);
  const options=picked;
  function* finishRecommendation(item,i){
      const option=finalRoutes.get(item.routeKey);
      const keepEvaluatedOrder=option.fallback||option.resourceGoal?.kind==='reconNail'||transportFarming.applies(option)||dualTarget.applies(option)||sauryFarming.northernFishing(option);
      let scheme=keepEvaluatedOrder?item.scheme:orderEquipment(store,item.scheme,args.heldSlots);
      if(scheme!==item.scheme)ctx.preview.preview('fleet',scheme);
      let route=scheme===item.scheme?item.route:routes.evaluateSearchRoute(store,{area,target,phase,fleet:ctx.fleet,scheme});
      let profile=scheme===item.scheme?item.profile:profileForRoute(area,route,item.profile.routePaths?.map(p=>p.nodes));
      let scores=scheme===item.scheme?item.scores:scoreRoute(route,profile,scheme.ships.map(s=>ctx.byId.get(s.id)),airGoal,area,store,scheme);
      // Recheck route, air, LoS and preview after ordering the equipped fleet.
      const base={...item,scheme,route,profile,scores},oldPlan=planning(base,option);
      const oldChance=strictChance(base,option);
      let orderReason=item.fleetOrderReason||null;
      let donorShipIds=item.donorShipIds,routeAfterEquipPending=item.routeAfterEquipPending;
      perf.stage('selection.fleet-order',()=>{
      // Reuse the existing equipped-winner evaluator. No new batch, hull
      // generation, or specialist fitting chain is started for these trials.
      for(const proposal of area==='5-2'&&target==='C'||option.resourceGoal||keepEvaluatedOrder?[]:auxiliaryVariants(store,scheme,equipmentForFleet(inventory,scheme.ships,args.automaticFilters),{profile,heldSlots:args.heldSlots})){
        auxiliaryRefinement.tried++;const trial=evaluateCandidate(scheme.ships.map(e=>ctx.byId.get(e.id)),proposal.scheme,true);
        if(!trial)continue;
        const next=pathScores(trial,option);
        const chance=strictChance(trial,option);
        if(!validFor(trial,option)||planning(trial,option).losShortfall>oldPlan.losShortfall||
          Math.abs(chance.min-oldChance.min)>1e-9||Math.abs(chance.max-oldChance.max)>1e-9||
          Math.abs((trial.route.probability??trial.route.chanceRange?.[0]??0)-(route.probability??route.chanceRange?.[0]??0))>1e-9||
          next.airRankingTier<scores.airRankingTier||scores.airPriority!=='combat'&&scores.routeAirEstimate?.margins?.supremacy?.min>=0&&!(next.routeAirEstimate?.margins?.supremacy?.min>=0)||
          next.specialAttack.bonus<scores.specialAttack.bonus||(next.aswCombat?.readiness??1)<(scores.aswCombat?.readiness??1)||
          base.guideSuitable&&!trial.guideSuitable||next.rank<=scores.rank||!executable(trial))continue;
        scheme=trial.scheme;route=trial.route;profile=profileForRoute(area,route,routeProfilePaths(route,option));scores=next;
        auxiliaryRefinement.improved++;perf.count('loadout.auxiliary.accepted');
      }
      for(const choice of keepEvaluatedOrder?[]:fleetOrderChoices(store,scheme,profile,scheme.ships.map(e=>ctx.byId.get(e.id)),
        {locked:positionLocks,air:scores})){
        fleetOrdering.tried++;
        const trial=evaluateCandidate(choice.scheme.ships.map(e=>ctx.byId.get(e.id)),choice.scheme,true);
        if(!trial)continue;
        const next=pathScores(trial,option);
        const chance=strictChance(trial,option);
        if(!validFor(trial,option)||planning(trial,option).losShortfall>oldPlan.losShortfall||
          chance.min<oldChance.min||chance.max<oldChance.max||
          (trial.route.probability??trial.route.chanceRange?.[0]??0)<(route.probability??route.chanceRange?.[0]??0)||
          next.airRankingTier<scores.airRankingTier||scores.airPriority!=='combat'&&scores.routeAirEstimate?.margins?.supremacy?.min>=0&&!(next.routeAirEstimate?.margins?.supremacy?.min>=0)||
          next.specialAttack.bonus<scores.specialAttack.bonus||base.guideSuitable&&!trial.guideSuitable||!executable(trial))continue;
        scheme=trial.scheme;route=trial.route;profile=profileForRoute(area,route,routeProfilePaths(route,option));scores=next;
        orderReason=choice.reason;fleetOrdering.improved++;if(choice.protection)fleetOrdering.protected++;break;
      }});
      if(option.id==='5-2-training-barrage'){
        const ordered=airRaidTraining.orderTrainingSubmarines(store,scheme,positionLocks);
        if(ordered!==scheme){
          const trial=evaluateCandidate(ordered.ships.map(entry=>ctx.byId.get(entry.id)),ordered,true);
          if(trial&&validFor(trial,option)&&executable(trial)){
            scheme=trial.scheme;route=trial.route;profile=profileForRoute(area,route,routeProfilePaths(route,option));scores=pathScores(trial,option);
          }
        }
      }
      // Adaptive pilots already include the selected air/escort distribution.
      // Compare subsequent changes on the same policy in finishOption below.
      if(!option.adaptivePlan&&airGoal!=='supremacy'&&!option.resourceGoal&&!transportFarming.applies(option)&&!dualTarget.applies(option)&&!sauryFarming.applies(option)){
        const before={...item,scheme,route,profile,scores};
        const allowed=equipmentForFleet(inventory,scheme.ships,args.automaticFilters);
        let recovered=require('./loadout/surface_air_recovery').recoverSurfaceAir({store,base:before,option,
          inventory:allowed,heldSlots:args.heldSlots||[],landBases:args.landBases,
          makeTrial:proposal=>{
            const fitted=completeCombatLoadout(store,proposal,allowed,{area,asw:false,profile,heldSlots:args.heldSlots});
            return evaluateCandidate(fitted.ships.map(entry=>ctx.byId.get(entry.id)),fitted,true);
          },scoreFor:row=>pathScores(row,option),valid:row=>validFor(row,option)&&reachable(row,option)&&executable(row)&&
            (!before.guideSuitable||row.guideSuitable)});
        recovered=yield* require('./loadout/boss_scout').compareBossScoutSteps({store,base:recovered,option,
          inventory:allowed,heldSlots:args.heldSlots,landBases:args.landBases,makeTrial:proposal=>{
            const trial=evaluateCandidate(proposal.ships.map(s=>ctx.byId.get(s.id)),proposal,'asEquipped');
            return trial&&validFor(trial,option)&&executable(trial)&&(!before.guideSuitable||trial.guideSuitable)?trial:null;
          }});
        if(recovered!==before){scheme=recovered.scheme;route=recovered.route;
          profile=profileForRoute(area,route,routeProfilePaths(route,option));scores=pathScores(recovered,option);
          donorShipIds=recovered.donorShipIds;routeAfterEquipPending=recovered.routeAfterEquipPending;}
      }
      if(ordinaryCombatRoute(option)&&!option.adaptivePlan&&airGoal!=='ignore'){
        const before={...item,scheme,route,profile,scores};
        const stock=equipmentForFleet(inventory,scheme.ships,args.automaticFilters);
        const refined=refineAircraft(store,before,stock,args.heldSlots,option,args.landBases,proposal=>{
          const trial=evaluateCandidate(proposal.ships.map(s=>ctx.byId.get(s.id)),proposal,'asEquipped');
          return validFor(trial,option)&&executable(trial)&&(!item.guideSuitable||trial.guideSuitable)?trial:null;
        },trial=>pathScores(trial,option));
        if(refined!==before){
          scheme=refined.scheme;route=refined.route;profile=profileForRoute(area,route,routeProfilePaths(route,option));
          scores=pathScores(refined,option);donorShipIds=refined.donorShipIds;routeAfterEquipPending=refined.routeAfterEquipPending;
        }
      }
      return {rank:i+1,routeKey:item.routeKey,selectedPath:item.selectedPath,pathChance:item.pathChance,
      scheme,route:{...route,fixedArrivalCondition:routes.fixedArrivalCondition(route)},profile,
      ...(item.fishingComparison?{fishingComparison:item.fishingComparison}:{}),
      ...(option.resourceGoal?{resourceEstimate:resourceRoutes.estimate(store,scheme,route,option)}:{}),
      ...(transportFarming.applies(option)?{transportRecovery:transportFarming.recovery(store,scheme)}:{}),
      ...(orderReason?{fleetOrder:{reason:orderReason}}:{}),scores,donorShipIds,
      routeAfterEquipPending,
      note:'舰娘与装备来自快照；可组合建议水上战、对潜、对地、制空与索敌换装，借装来源见 donorShipIds；Boss 前弹药按满补给估算，随机路线显示范围'};
  }
  const supportFits=area.startsWith('5-')&&target==='boss'?new Map():null;
  const supportEntries=supportFits?new WeakMap():null;
  function* finishOption(item,row){
    const option=finalRoutes.get(row.routeKey),goal=victoryGoals.get(option.key);
    if(goal){
      const yamato=yamatoQuest;
      const finalists=[{name:'search',row}];
      const questMatches=quests.length?createQuestChecker(store,quests):null;
      const mixed=!yamato&&mixedBoss(store,row.profile,goal);
      // Even repeated drums on one hull contribute to a transport gauge.
      const seed=transportSeeds.get(option.key),transport=!!seed;
      const ptRoute=require('../domain/combat/pt_boats').routeHasPT(row.profile);
      // Independent aircraft and escort proposals often recreate the same
      // ordered slots. Keep raw validation separate from cover repair.
      const checked=new Map(),finalRows=new Map();
      function check(scheme,allowAirTrade=false){
        const key=JSON.stringify(scheme);
        if(!allowAirTrade&&checked.has(key))return checked.get(key);
        const hulls=scheme.ships.map(s=>ctx.byId.get(s.id));
        let trial=null;
        if(allowedSizes.has(hulls.length)&&hulls.every(h=>h?.available)&&fixed.every(h=>hulls.includes(h))&&!hasDuplicateShipFamily(hulls)){
          trial=evaluateCandidate(hulls,scheme,'asEquipped');
          if(!validFor(trial,option)||option.adaptivePlan&&!bossVictory.routeBasis(trial,option,goal.destination)||
            !transport&&hasRedundantCargo(store,trial,option,args.heldSlots,questMatches)||
            !executable(trial)||!yamato&&item.guideSuitable&&!trial.guideSuitable&&
              !((mixed||transport||ptRoute)&&guideReady(policy,area,phase,store,trial.scheme,hulls,trial.route,ptRoute?row.profile:trial.profile,
                {verifyOpeners:mixed,transport})))trial=null;
          if(trial&&!allowAirTrade&&!quests.length&&airGoal==='superiority'&&row.scores.airPriority!=='combat'&&
            pathScores(trial,option).airRankingTier<row.scores.airRankingTier){
            // A released fighter can restore the tier before the shortlist
            // filter. The inner check only validates; it cannot recurse.
            trial=refineAircraft(store,trial,equipmentForFleet(inventory,hulls,args.automaticFilters),
              args.heldSlots,option,args.landBases,proposal=>check(proposal,true),value=>pathScores(value,option));
            if(pathScores(trial,option).airRankingTier<row.scores.airRankingTier)trial=null;
          }
        }
        if(!allowAirTrade)checked.set(key,trial);
        return trial;
      }
      const fits=yamato?require('./loadout/yamato_quest').referenceFits(store,ctx,inventory,args):
        bossVictory.fleetFits(store,ctx,inventory,args,row,reservedFits.get(option.key),check);
      function finalist(fit){
        let trial=check(fit.scheme);if(!trial)return null;
        const initial=trial;
        if(finalRows.has(initial))return {name:fit.name,row:finalRows.get(initial)};
        const stock=equipmentForFleet(inventory,trial.scheme.ships,args.automaticFilters);
        const filled=require('./loadout/carrier_empty_slots').fillCarrierEmptySlots(store,trial.scheme,stock,args.heldSlots);
        if(filled){
          const complete=check(filled);
          if(complete&&require('../application/joint_fitting_comparison').preservesRouting(trial,complete,option,args.landBases))trial=complete;
        }
        // The equipped fleet and single-slot alternatives can also inherit
        // empty slots on surface ships and submarines. Fill with the same
        // route-aware policy used by the ordinary search, preserving existing
        // items and explicit empty holds. Training fits have their own policy.
        if(!(area==='5-2'&&target==='C')){
          const fill=require('./loadout/finalist_empty_slots').fillFinalistEmptySlots;
          const attempt=shipId=>{
            const allowed=equipmentForFleet(inventory,trial.scheme.ships,args.automaticFilters);
            const proposal=fill(store,trial.scheme,allowed,{area,profile:trial.profile,heldSlots:args.heldSlots,shipId});
            if(!proposal)return null;
            const complete=check(proposal);
            if(!complete||!require('../application/joint_fitting_comparison').preservesRouting(trial,complete,option,args.landBases))return false;
            trial=complete;return true;
          };
          if(attempt()===false)for(const ship of trial.scheme.ships)attempt(ship.id);
        }
        if(ordinaryCombatRoute(option))
          trial=refineAuxiliaryCopies(store,trial,stock,args.heldSlots,option,args.landBases,check);
        // A single-slot swap can free the strongest fighter on another deck.
        // Resolve that allocation before measuring the finalist on shared seeds.
        if(ordinaryCombatRoute(option)&&airGoal!=='ignore')
          trial=refineAircraft(store,trial,stock,args.heldSlots,option,args.landBases,check,row=>pathScores(row,option));
        const result=finalRow(trial);
        finalRows.set(initial,result);
        return {name:fit.name,row:result};
      }
      function finalRow(trial){
        return {rank:row.rank,routeKey:row.routeKey,
          selectedPath:planning(trial,option).nodes,pathChance:strictChance(trial,option),scheme:trial.scheme,
          route:{...trial.route,fixedArrivalCondition:routes.fixedArrivalCondition(trial.route)},
          profile:profileForRoute(area,trial.route,routeProfilePaths(trial.route,option)),scores:pathScores(trial,option),
          donorShipIds:trial.donorShipIds,routeAfterEquipPending:trial.routeAfterEquipPending,note:row.note};
      }
      function orderFits({row:best}){
        const hulls=best.scheme.ships.map(h=>ctx.byId.get(h.id)),fits=[];
        for(const choice of fleetOrderTrials(store,best.scheme,best.profile,hulls,{locked:positionLocks,air:best.scores})){
          // Revalidate as equipped; the finalist fillers would change the comparison.
          const trial=check(choice.scheme);
          if(!trial||bossVictory.fitKey(trial.scheme)!==bossVictory.fitKey(choice.scheme))continue;
          const name=choice.reason==='attackOrderSwap'?'order-swap':'order-balanced';
          fits.push({name,row:finalRow(trial),priority:choice.priority});
        }
        return fits;
      }
      finalists[0]=finalist({name:'search',scheme:row.scheme})||finalists[0];
      // A mixed journey can first emerge after the adaptive branch choice.
      // Try one opening ASW escort against the unchanged installation fit.
      if(adaptiveTask&&option.adaptivePlan&&!row.scores.openingAswCount&&
        require('./loadout/mixed_escort_context').mixedEscortContext(row.profile)?.ground){
        const stock=equipmentForFleet(inventory,row.scheme.ships,args.automaticFilters);
        const escorts=aswEscortIds(store,row.scheme.ships,aswEscortLimit(row.profile,store),row.profile);
        for(const scheme of fitAswLoadouts(store,row.scheme,stock,{profile:row.profile,escorts,heldSlots:args.heldSlots})){
          const fit=finalist({name:'search-asw',scheme});
          if(fit?.row.scores.openingAswCount>0&&fit.row.scores.airRankingTier>=row.scores.airRankingTier){
            finalists.push(fit);break;
          }
        }
      }
      for(const fit of fits){
        const candidate=finalist(fit);if(candidate)finalists.push(candidate);
      }
      // The ordinary air-first allocation remains the baseline. An explicit
      // strike preset may trade fighters for damage, never routing or locks.
      if(!quests.length&&airGoal!=='supremacy'&&option.loadoutPresets?.includes('carrier-strike')){
        const {carrierStrikeOrder}=require('./loadout/guide_presets');
        const hulls=carrierStrikeOrder(row.scheme.ships.map(s=>ctx.byId.get(s.id)),positionLocks);
        const attack=hulls&&evaluateCandidate(hulls);
        if(attack){
          const stock=equipmentForFleet(inventory,hulls,args.automaticFilters);
          const variants=jetLoadouts(store,attack.scheme,stock,{heldSlots:args.heldSlots});
          for(const scheme of [attack.scheme,...variants]){
            const trial=check(orderAircraftSlots(store,scheme,args.heldSlots),true);
            if(trial)finalists.push({name:'carrier-strike',row:finalRow(trial)});
          }
        }
      }
      if(area==='5-5'&&row.selectedPath.includes('P')){
        const stock=equipmentForFleet(inventory,row.scheme.ships,args.automaticFilters);
        const scheme=carrierBulges(store,row.scheme,stock,args.heldSlots);
        const armored=scheme&&finalist({name:'carrier-bulges',scheme});
        if(armored)finalists.push(armored);
      }
      // On routes with known installations, compare restrained one-ship
      // surface refits with the installation-focused candidates on the same
      // complete-route simulation, including the selected Boss objective.
      for(const candidate of finalists.slice(0,3)){
        if(!routeGroundTargets(candidate.row.profile).length)continue;
        const stock=equipmentForFleet(inventory,candidate.row.scheme.ships,args.automaticFilters);
        for(const scheme of require('./loadout/ground_surface_balance').variants(store,candidate.row.scheme,stock,args.heldSlots)){
          const fitted=finalist({name:'ground-surface-balance',scheme});if(fitted)finalists.push(fitted);
        }
      }
      for(const candidate of finalists.slice(0,3)){
        const mixed=require('./loadout/mixed_escort_context').mixedEscortContext(candidate.row.profile);
        if(!mixed?.ground)continue;
        const stock=equipmentForFleet(inventory,candidate.row.scheme.ships,args.automaticFilters);
        for(const scheme of require('./loadout/installation_escort').variants(store,candidate.row.scheme,stock,args.heldSlots)){
          const fitted=finalist({name:'route-escort',scheme});if(fitted)finalists.push(fitted);
        }
      }
      function routeEscort(candidate){
        const {scheme,profile}=candidate.row,stock=equipmentForFleet(inventory,scheme.ships,args.automaticFilters);
        const fitted=routeEscortLoadout(store,scheme,stock,profile,args.heldSlots);
        return fitted&&finalist({name:'route-escort',scheme:fitted});
      }
      for(const candidate of finalists.slice()){
        const refit=routeEscort(candidate);if(refit)finalists.push(refit);
      }
      // Compare complete balloon outfits on the same route and combat seeds;
      // the original finalists remain in the comparison.
      for(const candidate of finalists.slice(0,2)){
        const stock=equipmentForFleet(inventory,candidate.row.scheme.ships,args.automaticFilters);
        for(const scheme of require('./loadout/balloon_fitting').variants(store,candidate.row.scheme,stock,
          {profile:candidate.row.profile,heldSlots:args.heldSlots,limit:4})){
          balloonRefinement.generated++;
          const fitted=finalist({name:'balloon',scheme});
          if(fitted){balloonRefinement.eligible++;finalists.push(fitted);}
        }
      }
      if(mixed){
        const {mixedBossFits}=require('./loadout/mixed_boss_fits');
        finalists.push(...mixedBossFits(store,finalists,inventory,args,option,goal,finalist,escortPilots.get(option.key)));
      }
      if(ptRoute){
        const anchor=finalists[0].row;
        const stock=equipmentForFleet(inventory,anchor.scheme.ships,args.automaticFilters);
        finalists.push(...ptFits(store,anchor,option,args.landBases,stock,args.heldSlots,scheme=>{
          if(questMatches&&!questMatches(scheme))return null;
          const trial=check(scheme);
          return trial&&finalRow(trial);
        },positionLocks));
      }
      // An A victory also delivers cargo. Spend the dedicated armor-finisher
      // budget on loading alternatives only when we actually found some.
      const beforeCargo=finalists.length;
      if(transport){
        const addCargo=(base,limit)=>{
          const stock=equipmentForFleet(inventory,base.scheme.ships,args.automaticFilters);
          const fits=transportGauge.fits(store,base,stock,args.heldSlots,scheme=>{
            const trial=check(scheme);
            if(!trial)return null;
            const next=finalRow(trial);
            return preservesCore(base,next,option,args.landBases)?next:null;
          },limit);
          finalists.push(...fits);
        };
        addCargo(finalists[0].row,5);
        const alternate=seed.alternate&&finalist({name:'transport-hulls',scheme:seed.alternate});
        if(alternate)addCargo(alternate.row,2);
      }
      const loading=finalists.length>beforeCargo;
      const armor=!loading&&armorByNode.get(goal.destination);
      if(armor&&!yamato){
        const {torpedoFits,salvoFleet}=require('./loadout/armor_finishers');
        const opts={area,node:goal.destination,armor,heldSlots:args.heldSlots};
        const alternate=salvoFleet(store,row.scheme,{...opts,roster:ctx.roster,inventory,
          automaticFilters:args.automaticFilters,lockedIds,lockedPositions:positionLocks,option,
          fit:(fleet,draft)=>{
            const fitted=evaluateCandidate(fleet,draft);
            return fitted&&finalist({name:'armor-salvo',scheme:fitted.scheme});
          }});
        if(alternate)finalists.push(alternate);
        const salvo=alternate||finalists.find(c=>c.row.scores.specialAttack?.bonus>0);
        for(const seed of new Set([finalists[0],salvo])){
          if(!seed)continue;
          const base=seed.row.scheme;
          const stock=equipmentForFleet(inventory,base.ships,args.automaticFilters);
          for(const scheme of torpedoFits(store,base,stock,opts)){
            const fitted=finalist({name:seed===salvo?'salvo-ci':'night-ci',scheme});
            if(fitted)finalists.push(fitted);
          }
        }
      }
      function mixedProtection(row){
        const stock=equipmentForFleet(inventory,row.scheme.ships,args.automaticFilters);
        return require('./loadout/mixed_finishers').mixedFinishers(store,row.scheme,stock,args.heldSlots).map(finalist).filter(Boolean);
      }
      function support(row){
        const stock=equipmentForFleet(inventory,row.scheme.ships,args.automaticFilters);
        return require('./loadout/armor_support').supportFits(store,row,stock,
          {node:goal.destination,heldSlots:args.heldSlots}).map(finalist).filter(Boolean);
      }
      // Avoid multiplying every support variant by every base dispatch.
      if(armor&&!yamato&&!args.landBases?.length){
        const seed=finalists.findLast(c=>c.name==='salvo-ci')||finalists.findLast(c=>c.name==='night-ci')||
          finalists.find(c=>c.row.scores.specialAttack?.bonus>0)||finalists[0];
        if(seed){
          const choices=support(seed.row);
          finalists.push(...choices);
          const anchor=choices.find(c=>c.name==='salvo-radar')||seed;
          finalists.push(...mixedProtection(anchor.row));
          const {historicalFleet,torpedoFits}=require('./loadout/armor_finishers');
          const opts={area,node:goal.destination,armor,heldSlots:args.heldSlots};
          const history=historicalFleet(store,seed.row.scheme,{...opts,roster:ctx.roster,inventory,
            automaticFilters:args.automaticFilters,lockedIds,lockedPositions:positionLocks,option,
            fit:(fleet,draft)=>{
              const trial=evaluateCandidate(fleet,draft);
              return trial&&finalist({name:'historical',scheme:trial.scheme});
            }});
          if(history){
            const base=history.row.scheme,stock=equipmentForFleet(inventory,base.ships,args.automaticFilters);
            const scheme=torpedoFits(store,base,stock,opts).at(-1);
            const candidate=(scheme&&finalist({name:'historical',scheme}))||history;
            const variants=support(candidate.row);
            finalists.push({...(variants.at(-1)||candidate),name:'historical'});
          }
        }
      }
      function armorFits(best,stage){
        const {alternatives,orders}=require('./loadout/armor_trials');
        const opts={area,node:goal.destination,armor,heldSlots:args.heldSlots,roster:ctx.roster,inventory,
          automaticFilters:args.automaticFilters,lockedIds,lockedPositions:positionLocks,fit:finalist};
        function asEquipped({name,scheme}){
          const trial=check(scheme);
          return trial&&bossVictory.fitKey(trial.scheme)===bossVictory.fitKey(scheme)?{name,row:finalRow(trial)}:null;
        }
        let fits;
        if(stage==='guns'){
          if(armor<200)return [];
          const stock=equipmentForFleet(inventory,best.row.scheme.ships,args.automaticFilters);
          fits=require('./loadout/armor_finishers').torpedoFits(store,best.row.scheme,stock,{...opts,gunPairs:true})
            .map(scheme=>asEquipped({name:'escort-ci',scheme}));
        }else if(stage==='order')fits=orders(store,best.row,opts).map(asEquipped);
        else fits=alternatives(store,best.row,opts);
        return fits.filter(c=>c&&preservesCore(best.row,c.row,option,best.dispatch?.bases));
      }
      function* slotGroups(candidate){
        const scheme=candidate.row.scheme,stock=equipmentForFleet(inventory,scheme.ships,args.automaticFilters);
        const groups=require('./loadout/boss_scout').nightScoutSlotGroups(store,scheme,stock,args.heldSlots||[]);
        for(const group of groups){
          const rows=group.map(fit=>fit.scheme===scheme?candidate:finalist(fit));
          if(!rows.every(Boolean))continue;
          const escorts=rows.map(routeEscort).filter(Boolean);
          if(escorts.length)yield rows.concat(escorts);
          yield rows;
        }
      }
      function aircraftGroups(candidate,visited){
        const scheme=candidate.row.scheme,stock=equipmentForFleet(inventory,scheme.ships,args.automaticFilters);
        const tryBomber=adaptiveBoss&&candidate.row.scores.airGoalShortfall>0;
        // The winner may change after each ship. Do not fit later ships
        // against an allocation that will be discarded before their turn.
        const {observationAircraftGroups}=require('./loadout/observation_aircraft');
        for(const group of observationAircraftGroups(store,scheme,stock,args.heldSlots||[],tryBomber,visited)){
          const candidates=group.candidates.map(finalist).filter(Boolean);
          if(candidates.length)return [{shipId:group.shipId,candidates}];
        }
        return [];
      }
      const economy=!quests.length&&ordinaryCombatRoute(option)&&!option.fallback&&option.arrivalMode==='boss';
      function saiunFits(best){
        const {alternatives}=require('./loadout/saiun');
        const stock=equipmentForFleet(inventory,best.row.scheme.ships,args.automaticFilters);
        const fits=[];
        for(const scheme of alternatives(store,best.row.scheme,stock,args.heldSlots)){
          const trial=check(scheme,true);
          if(!trial||bossVictory.fitKey(trial.scheme)!==bossVictory.fitKey(scheme))continue;
          const row=finalRow(trial);
          if(!preservesCore(best.row,row,option,best.dispatch?.bases))continue;
          fits.push({name:'saiun',row});
          if(fits.length===2)break;
        }
        return fits;
      }
      function economyFits({row:best},easy){
        const rows=best.scheme.ships.map(e=>ctx.byId.get(e.id));
        const choices=cheaperBattleships(rows,ctx.roster,{lockedIds,score:combatHullRanker(store,best.profile),
          easy,eligible:easy&&routePlans.prepareHullFilter([option])});
        const results=[];
        for(const {fleet,index,row:replacement} of choices){
          // Fit the replacement against the winner's actual escort equipment.
          // Its predecessor's equipment may no longer be in the allowed pool.
          const ships=best.scheme.ships.slice();
          ships[index]=emptyLoadout(store,schemeOf(ctx.fleet,[replacement])).ships[0];
          const stock=equipmentForFleet(inventory,fleet,args.automaticFilters);
          const initial=evaluateCandidate(fleet,{fleet:ctx.fleet,ships});
          if(!initial)continue;
          const scores=pathScores(initial,option);
          const cover=airGoal!=='ignore'&&fitAirForPriority(store,initial.scheme,stock,scores.airGoalRequired,
            scores.routeAirReference,airGoal,args.heldSlots,scores);
          const fitted=finalist({name:'economy',scheme:orderEquipment(store,cover||initial.scheme,args.heldSlots)});
          if(fitted)results.push(fitted);
        }
        return results;
      }
      function continuity(best){
        const extra=armor&&args.landBases?.length?[...mixedProtection(best.row),...support(best.row)]:[];
        return extra.concat(continuityFits(store,best.row,{option,bases:best.dispatch?.bases,roster:ctx.roster,inventory,
          automaticFilters:args.automaticFilters,heldSlots:args.heldSlots,lockedIds,lockedPositions:positionLocks,
          fit:finalist,refit:scheme=>{
            const hulls=scheme.ships.map(h=>ctx.byId.get(h.id));
            const trial=evaluateCandidate(hulls,scheme);
            if(!trial)return null;
            const stock=equipmentForFleet(inventory,hulls,args.automaticFilters);
            const nodes=planning(trial,option).nodes;
            return fitRouteLoS(store,trial.scheme,stock,{route:trial.route,nodes,heldSlots:args.heldSlots||[]})||trial.scheme;
          }}));
      }
      return yield* bossVictory.choosePlanSteps(store,option,finalists,args.landBases,goal,
        // Cover finalists already assessed support in the coordinator.
        {supportEntries,retainFinalists:supportFits?fits=>supportFits.set(option.key,fits):undefined,
          batchSupport:options.length>1&&!item.finished,batches:yamato?512:quests.length?64:32,pilotBatches:yamato?0:8,
          slotGroups:yamato?undefined:slotGroups,aircraftGroups,economy,economyFits,saiunFits,
          nightFits:!yamato&&ordinaryCombatRoute(option)?best=>finalNightFits(store,best.row,option,best.dispatch?.bases,
            equipmentForFleet(inventory,best.row.scheme.ships,args.automaticFilters),args.heldSlots,scheme=>{
              const trial=check(scheme,true);
              return trial&&(!questMatches||questMatches(scheme))?finalRow(trial):null;
            },goal):undefined,
          roleFits:economy&&!lockedIds.size&&!positionLocks.size&&airGoal!=='supremacy'?
            base=>{
              const config={ctx,option,inventory,automaticFilters:args.automaticFilters,fit:scheme=>{
                const trial=check(scheme,option.loadoutPresets?.includes('carrier-strike'));
                return trial&&finalRow(trial);
              }};
              const pairs=require('./loadout/role_fits').escortPairs(store,base,config);
              return args.heldSlots?.some(h=>h&&Object.values(h.keep||{}).some(Boolean))?pairs:
                pairs.concat(require('./loadout/air_guard').airGuardFits(store,base,config));
            }:undefined,
          escortFits:economy&&!lockedIds.size&&!positionLocks.size&&!args.landBases?.length?
            base=>lightEscortFits(store,base,{option,ctx,fit:finalist,inventory,automaticFilters:args.automaticFilters}):undefined,
          gunFits:!yamato&&ordinaryCombatRoute(option)?best=>expansionFits(store,best.row,
            {option,bases:best.dispatch?.bases,inventory,automaticFilters:args.automaticFilters,heldSlots:args.heldSlots,fit:finalist}):undefined,
          clearedFits:area==='5-5'&&row.route.encounterStage==='after'&&airGoal==='superiority'?
            best=>require('./loadout/cleared_cover').clearedCover(store,best,{option,inventory,heldSlots:args.heldSlots,
              automaticFilters:args.automaticFilters,fit:({name,scheme})=>{
                const trial=check(scheme,true);
                return trial?{name,row:finalRow(trial)}:null;
              }}):undefined,
          surfaceCover:airGoal==='superiority'&&!yamato&&!mixed&&!args.landBases?.length?
            {inventory,heldSlots:args.heldSlots,automaticFilters:args.automaticFilters,fit:finalist}:undefined,
          orderFits:!yamato&&target==='boss'&&ordinaryCombatRoute(option)?orderFits:undefined,
          armorFits:armor&&!yamato&&!quests.length?armorFits:undefined,
          continuity:!loading&&!yamato&&hardTargets.has(goal.destination)?continuity:undefined});
    }
    {
      if(!ordinaryCombatRoute(option)||option.adaptivePlan)return row;
      const stock=equipmentForFleet(inventory,row.scheme.ships,args.automaticFilters);
      const scheme=routeEscortLoadout(store,row.scheme,stock,row.profile,args.heldSlots);
      if(!scheme)return row;
      const trial=evaluateCandidate(scheme.ships.map(s=>ctx.byId.get(s.id)),scheme,'asEquipped');
      const comparison=require('../application/joint_fitting_comparison');
      if(!trial||!validFor(trial,option)||!executable(trial)||item.guideSuitable&&!trial.guideSuitable||
        !comparison.preservesRouting(row,trial,option,args.landBases)||
        pathScores(trial,option).airRankingTier<row.scores.airRankingTier)return row;
      const assess=candidate=>require('../application/combat_assessment').assessCombat({store,option,bossSupport:false,
        report:{valid:true,scheme:candidate.scheme,route:candidate.route,metrics:{airPower:candidate.route.airControl?.fleetAirPower}},
        samples:64,timeBudgetMs:1200,landBases:args.landBases});
      const before=assess(row),after=assess(trial);
      if(before.diagnostics?.branchUncertain||after.diagnostics?.branchUncertain||!comparison.improvesOrMatches(before,after))return row;
      return {...row,scheme:trial.scheme,route:{...trial.route,fixedArrivalCondition:routes.fixedArrivalCondition(trial.route)},
        profile:profileForRoute(area,trial.route,routeProfilePaths(trial.route,option)),scores:pathScores(trial,option),
        donorShipIds:trial.donorShipIds,routeAfterEquipPending:trial.routeAfterEquipPending};
    }
  }
  const fittedOptions=yield* reviewRoutes(store,options.map(function*(item,i){
    return item.finished?{...item.finished,rank:i+1}:yield* finishRecommendation(item,i);
  }));
  const finished=yield* bossVictory.finishRoutes(options.map((item,i)=>finishOption(item,fittedOptions[i])));
  bossProgress.normalizeTransport(finished.map(row=>row.questPlan));
  const winners=new Map();
  for(const row of finished){
    const group=finalRoutes.get(row.routeKey).groupKey||row.routeKey,previous=winners.get(group);
    if(!previous||betterResult(row,previous))winners.set(group,row);
  }
  const transportFields=new Map();
  const reviews=Array.from(winners.values(),function* review(base){
    const option=finalRoutes.get(base.routeKey);
    if(!ordinaryCombatRoute(option))return base;
    const destination=base.selectedPath?.at(-1),goal=base.questPlan||(target==='boss'?
      bossVictory.objective(quests,area,option.phase||phase,destination):quests.length?
      arrivalObjective(quests,area,option.phase||phase,target,destination):nodeObjective(area,target));
    const hulls=base.scheme.ships.map(ship=>ctx.byId.get(ship.id));
    const transport=target==='boss'&&transportGauge.applies(routeData.getEncounter(area),goal,base.profile,base.route);
    const defense={store,base,goal,option,batchScreens:true,inventory:equipmentForFleet(inventory,hulls,args.automaticFilters),
      heldSlots:args.heldSlots,landBases:args.landBases,makeTrial:scheme=>{
        const trial=evaluateCandidate(hulls,scheme,'asEquipped');
        if(!validFor(trial,option)||!executable(trial))return null;
        if(!trial.guideSuitable&&policy&&guideReady(policy,area,phase,store,base.scheme,hulls,base.route,base.profile)&&
          !guideReady(policy,area,phase,store,trial.scheme,hulls,trial.route,trial.profile,
            {verifyOpeners:true,transport}))return null;
        return {...base,scheme:trial.scheme,route:{...trial.route,fixedArrivalCondition:routes.fixedArrivalCondition(trial.route)},
          profile:profileForRoute(area,trial.route,routeProfilePaths(trial.route,option)),scores:pathScores(trial,option),
          donorShipIds:trial.donorShipIds,routeAfterEquipPending:trial.routeAfterEquipPending};
      }};
    let reviewed=yield* compareRouteDefenseSteps(defense);
    if(goal&&!base.questPlan){
      const challengers=ptFits(store,reviewed,option,args.landBases,defense.inventory,args.heldSlots,defense.makeTrial);
      if(challengers.length)reviewed=compareFixed(store,reviewed,{option,bases:args.landBases,challengers},goal);
    }
    // Explicit air supremacy skips the ordinary Boss tournament. Restrict
    // cargo to the winning hulls and keep their air and opening capabilities.
    if(airGoal==='supremacy'&&transport&&!base.questPlan)
      return compareTransportRefit(store,reviewed,goal,option,args.landBases,defense.inventory,args.heldSlots,defense.makeTrial);
    // Arrival objectives and routes without a Boss contest have no
    // choosePlanSteps winner. Use the same fixed-fleet check as a refit.
    if(transport&&!reviewed.questPlan?.code&&reviewed.questPlan&&
      require('../domain/combat/sortie_goal').gaugeGoal(reviewed.route,goal.destination)==='transport')
      return yield* transportGauge.reviewTransport({...defense,base:reviewed},transportFields);
    if(!goal||base.questPlan)return reviewed;
    const challengers=finalNightFits(store,reviewed,option,args.landBases,defense.inventory,args.heldSlots,defense.makeTrial,goal);
    return challengers.length?compareFixed(store,reviewed,{option,bases:args.landBases,challengers},goal):reviewed;
  });
  const ordered=yield* reviewRoutes(store,reviews);
  if(transportFields.size){
    const selected=transportGauge.selectTransport([...transportFields.values()]);
    for(const row of selected)ordered[ordered.findIndex(r=>r.routeKey===row.routeKey)]=row;
  }
  // Within a common goal prefer completed simulations per departure. Leave
  // unrelated objectives in catalogue order and break ties by safe arrival.
  bossProgress.normalizeTransport(ordered.map(row=>row.questPlan));
  rankPlans(ordered);
  // Compare only reviewed outfits for the same farming objective. Carry the
  // preference to both the workbench and read-only API without another run.
  if(!quests.length&&ordered.length>1&&ordered.every(r=>farmWinners.get(r.routeKey)?.row.scheme===r.scheme)){
    const field=ordered.map(r=>farmWinners.get(r.routeKey));
    const topTier=Math.max(...field.map(r=>r.airTier));
    const best=dualTarget.choose(field.filter(r=>r.airTier===topTier))?.[0];
    if(best){
      const i=ordered.findIndex(r=>r.scheme===best.row.scheme);
      ordered.unshift({...ordered.splice(i,1)[0],farmingPreferred:true});
    }
  }
  if(ordered.length&&ordered.every(r=>!r.questPlan)&&(target!=='boss'||!ordinaryCombatRoute(finalRoutes.get(ordered[0].routeKey)))){
    for(const row of ordered){
      const score=review.measure(row,finalRoutes.get(row.routeKey));
      if(score)row.sortieScore=score;
    }
    if(ordered.every(r=>r.sortieScore))ordered.sort((a,b)=>b.sortieScore.value-a.sortieScore.value);
  }
  // Resolve the support shortlist across both searches before publishing
  // path requirements, donor ships, ranks and recommendation indices.
  if(supportFits?.size)return {recommendations:ordered,supportFits,supportEntries,finalRoutes,publish};
  return publish(ordered);
  function publish(ordered,bossSupport,routeSupport){
    const recommendations=ordered.map((row,i)=>{
      const result={...row,rank:i+1};
      const scheme=orderFinalSlots(store,row.scheme,args.heldSlots);
      if(scheme===row.scheme||!executable({...row,scheme}))return result;
      result.scheme=scheme;
      // Keep the selected comparison identifiable by its ordered slots.
      if(row.questPlan?.comparisons){
        const key=bossVictory.fitKey(row.scheme);
        result.questPlan={...row.questPlan,comparisons:row.questPlan.comparisons.map(c=>
          c.ships&&bossVictory.fitKey(c)===key?{...c,ships:scheme.ships}:c)};
      }
      return result;
    });
    const confirmedCount=recommendations.filter(item=>item.scores.airGoalTier===3).length;
    const combatPriorityCount=recommendations.filter(item=>item.scores.airPriority==='combat').length;
    const submarinePriorityCount=recommendations.filter(item=>item.scores.airPriority==='combat'&&!item.scores.airPolicy).length;
    const raidPriorityCount=recommendations.filter(item=>item.scores.airPolicy==='raidAware').length;
    // The last air/LoS or flagship adjustment can change the actual route.
    // Never publish a pre-refinement path or a stale recommendation index.
    const results=routeResults.map(({item,...result},index)=>{
      if(!item)return {...result,recommendationIndex:null};
      const i=recommendations.findIndex(row=>row.routeKey===result.key);if(i<0)return null;
      const row=recommendations[i];
      const {option,compared}=selected[index],plan=planning(row,option),chance=strictChance(row,option);
      row.selectedPath=plan.nodes;row.pathChance=chance;
      if(adaptiveTask)row.adaptiveNote=target!=='boss'&&compared?'arrival':
        row.questPlan&&(compared||row.questPlan.comparisons?.length>1)?'compared':'limited';
      const paths=option.fallback?routePlans.fleetPaths(row.route,option):routePlans.optionPaths(option);
      const diagnostics=routePlans.routeDiagnostics(row.route,option);
      diagnostics.briefWarnings=diagnostics.points.filter(p=>p.status!=='random').map(p=>p.summary);
      return {...routePlans.fleetPathOption(row.route,option),status:'available',message:'',chance,recommendationIndex:i,diagnostics,
        ...(bossSupport!==undefined&&isCombatMode(row.questPlan?.progress?.mode)?{bossSupport,routeSupport}:{}),
        unmetRequirements:plan.losRequirements.filter(r=>r.shortfall>0||r.shortfall===null),
        requirements:[...new Map(paths.flatMap(nodes=>routePlans.requirements(area,nodes,phase)).map(r=>[r.from+'>'+r.to,r])).values()]};
    });
    return {area,target,phase:phase||null,airGoal,fleet:ctx.fleet,...farm.diagnostics(),
      routeResults:results.filter(Boolean),
      airGoalSummary:{confirmedCount,combatPriorityCount,returnedCount:recommendations.length,
        status:airGoal==='ignore'?'notRequested':confirmedCount?'confirmedOptions':'noConfirmedOption',
        basis:'逐槽估算所选路线的道中飞机损耗，按各战制空判定前的保守制空下限配装；不采用固定百分比余量'+
          (submarinePriorityCount?'；2-3 六潜艇默认优先雷击输出':'')+
          (raidPriorityCount?'；空袭与水面战按舰队和敌方能力分别权衡':'')+
          (combatPriorityCount?'，制空状态仍按实际配装计算':'')},
      recommendations,
      search:{kind:'boundedHeuristic',attempted:seen.size,evaluated:seeds.length,
        equipmentVariantsTried:variantAttempts,poolSize:pool.length,gearPruning,combatRefinement:refinement,specialPositioning:positioning,lightening,fleetOrdering,auxiliaryRefinement,balloonRefinement,
        ...(extensionSearch?{extensions:extensionSearch}:{}),
        ...(pathSeeds?{routeCompositionsTried:pathSeeds.attempted,routeCompositionSearchTruncated:pathSeeds.truncated}:{}),
        globalOptimal:false,reason:'按路线条件、练度与作战能力保留不同候选，配装后复核路线并有界尝试局部战力升级；保留攻略、制空、索敌和手动条件，不保证全局最优'},
      ...(policy?{guide:{source:guideSource(area),minLevel:policy.minLevel,
          note:area==='1-1'? '1-1 敌舰最多四艘，优先小编成的先制雷击或开幕航空攻击；伊势型改二可搭载水爆／舰爆并带来第二轮炮击，但燃弹消耗较高，Boss 方向仍是随机。':
            '攻略练度仅供参考。选舰遵循玩家设置的等级限制，并按舰种、装备与实际战斗能力比较。'},
        guideWarnings}:area==='1-5'&&target==='boss'?{guide:{source:guideSource(area),
          note:'1-5 沿用四舰以内的对潜专用推荐，优先能先制对潜的舰娘与声呐／爆雷；此处没有额外设置练度线，战斗结果仍需实战确认。'},
        guideWarnings:[]}:{}),
      ...(picked.length?{}:{reason:quests.length?'本轮未找到同时满足已选任务及路线条件的编成，请调整勾选任务或固定舰娘。':(policy?
        '本轮未找到同时满足攻略舰种、练度、关键装备和可达路线的编成；可调整固定舰娘、装备或制空目标':
        '在本轮有界搜索中未找到到达率可确认的可用编成；不等于不存在解') })};
  }
}

function recommendNormalEquipment(store,{scheme,area,target='boss',phase,heldSlots=[],routeKey,automaticFilters,landBases,combatBaseline,includeSaury,refitQuestCodes=[]}){
  phase||=routePlans.targetPhase(area,target);
  if(routeKey&&(!phase||includeSaury===false)){
    const selected=routePlans.routeOptions(area,target,phase).find(row=>row.key===routeKey);
    if(selected?.saury&&includeSaury===false)throw error('INVALID_QUERY','秋刀鱼活动已关闭');
    phase=phase||selected?.phase;
  }
  return withEquipmentIndexCache(store,()=>searchNormalEquipment(store,{scheme,area,target,phase,heldSlots,routeKey,automaticFilters,landBases,combatBaseline,refitQuestCodes}));
}
function searchNormalEquipment(store,{scheme,area,target='boss',phase,heldSlots=[],routeKey,automaticFilters,landBases,combatBaseline,refitQuestCodes}){
  if(area==='5-2'&&target==='C'){
    if(routeKey&&!routePlans.routeOptions(area,target,phase).some(option=>option.key===routeKey))
      throw error('INVALID_QUERY','所选路线不存在，请重新选择路线；当前编成已保留');
    const inventory=equipmentForFleet(availableEquipment(store),scheme.ships,automaticFilters);
    const held=heldSlots.filter(Boolean),base=emptyLoadout(store,scheme,held);
    assertFleetEquipment(base,inventory,automaticFilters);
    const fitted=airRaidTraining.fitTraining(store,base,inventory,{heldSlots:held,fixedShipIds:held.filter(entry=>entry.pin).map(entry=>entry.id)});
    if(!fitted)return {scheme,warnings:['未能配出可靠的练级防护，已保留当前装备；请检查喷进炮和手动保留。']};
    require('../domain/fleet/fleet_plan').createFleetPlanner(()=>store).preview('fleet',fitted);
    return {scheme:fitted};
  }
  const withBases=profile=>landBases?.some(base=>base.targets?.some(Boolean))?{...profile,landBases}:profile;
  const ctx=context(store,{area,fleet:scheme.fleet,fixedShipIds:scheme.ships.map(s=>s.id)},1,true);
  const conflict=fixedSortieConflict(ctx,area,heldSlots);
  if(conflict)throw error('INVALID_QUERY',conflict.reason);
  const rows=scheme.ships.map(s=>ctx.byId.get(s.id));
  if(!rows.length)return {scheme};
  heldSlots=heldSlots.filter(Boolean);
  const held=new Map(heldSlots.map(s=>[s.id,s]));
  const reserved=new Set(heldSlots.flatMap(s=>Object.keys(s.keep||{}).map(k=>k==='ex'?s.ex:s.slots[k])).filter(id=>id>0));
  const normalize=value=>{
    const used=new Set(reserved);
    return {fleet:scheme.fleet,ships:scheme.ships.map(base=>{
      const candidate=value.ships.find(s=>s.id===base.id)||base,lock=held.get(base.id);
      const assign=(id,k)=>{
        if(lock?.keep?.[k])return k==='ex'?lock.ex:lock.slots[k];
        if(id>0&&used.has(id))return -1;
        if(id>0)used.add(id);return id>0?id:-1;
      };
      return {id:base.id,slots:(candidate.slots||usableSlots(store,base.id)).map((id,k)=>assign(id,k)),ex:assign(candidate.ex??base.ex,'ex')};
    })};
  };
  const allowedInventory=equipmentForFleet(availableEquipment(store),scheme.ships,automaticFilters);
  assertFleetEquipment(emptyLoadout(store,scheme,heldSlots),allowedInventory,automaticFilters);
  const inventory=allowedInventory.filter(item=>!reserved.has(item.id));
  const selectedRoute=routeKey?routePlans.routeOptions(area,target,phase).find(r=>r.key===routeKey):null;
  if(routeKey&&!selectedRoute)throw error('INVALID_QUERY','所选路线不存在，请重新选择路线；当前编成已保留');
  const fittingProfile=previewForSnapshot(store,area,{target,phase,paths:selectedRoute?routePlans.optionPaths(selectedRoute):undefined});
  const fittingOptions={area,asw:aswEscortLimit(fittingProfile,store)>0,profile:fittingProfile,heldSlots};
  const base=completeCombatLoadout(store,normalize(emptyLoadout(store,scheme,heldSlots)),inventory,fittingOptions);
  const candidates=[],farm=farming.createSession(),cargoBases=new Map();
  const reconnaissance=selectedRoute?.resourceGoal?.kind==='reconNail';
  const evaluate=(value,preserveLoadout=false)=>{
    const candidate=preserveLoadout===true?normalize(value):normalize(completeCombatLoadout(store,normalize(value),inventory,fittingOptions));
    try{
      assertFleetEquipment(candidate,allowedInventory,automaticFilters);
      if(!jetCutInAllowed(store,candidate,heldSlots))return null;
      ctx.preview.preview('fleet',candidate);
      const route=routes.evaluateSearchRoute(store,{area,target,phase,fleet:scheme.fleet,scheme:candidate});
      const fullProfile=profileForRoute(area,route);
      const selectedPaths=selectedRoute?routeProfilePaths(route,selectedRoute):null;
      const profile=withBases(selectedRoute?profileForRoute(area,route,selectedPaths):fullProfile);
      // For this combat-first policy, do not accumulate the equipment-only
      // bonus on a cached score when the same candidate is evaluated again.
      const equipmentAirGoal=area==='7-4'&&target==='O'&&selectedRoute?.resourceGoal?'ignore':'superiority';
      const scored=scoreRoute(route,profile,rows,equipmentAirGoal,area,store,candidate);
      const scores={...scored};
      const pathChance=selectedRoute?routePlans.optionPlanning(route,selectedRoute).chance:null;
      // Fleet ranking mostly uses observed hull stats. For a fixed set of
      // hulls, also compare the actual weapon changes in surface encounters.
      if(profile?.counts?.surface?.maximum) scores.rank+=rows.reduce((sum,row)=>sum+
        plannedCombatStat(store,row,candidate,'api_karyoku','api_houg')*150+
        plannedTorpedoStat(store,row,candidate)*80,0);
      const planning=selectedRoute?routePlans.optionPlanning(route,selectedRoute):null;
      const evidence=selectedRoute?null:confirmedRouteEvidence(route,profile);
      const result={scheme:candidate,route,profile,scores,pathChance,planning,evidence};candidates.push(result);return result;
    }catch(_){return null;}
  };
  const initial=evaluate(base);
  const currentLoadout=reconnaissance?evaluate(scheme,true):null;
  if(!initial)throw error('INVALID_QUERY','当前舰娘或手动装备无法生成有效配装，当前编成已保留');
  const baselineCandidate=landBases?.some(base=>base.targets?.some(Boolean))?evaluate(combatBaseline||scheme):null;
  if(ordinaryCombatRoute(selectedRoute)){
    for(const seed of [initial,baselineCandidate].filter(Boolean)){
      const fitted=routeEscortLoadout(store,seed.scheme,inventory,seed.profile,heldSlots);
      if(fitted)evaluate(fitted,true);
    }
  }
  if(initial.scores.airPolicy==='raidAware'||baselineCandidate?.scores.airPolicy==='raidAware'){
    const {surfaceAirTradeoffs}=require('./loadout/surface_air_tradeoff');
    for(const seed of [base,baselineCandidate?.scheme].filter(Boolean))
      for(const fitted of surfaceAirTradeoffs(store,seed,inventory,heldSlots))evaluate(fitted);
  }
  const safeRecon=reconSurvivalLoadout(store,base,inventory,initial.scores.aircraftRisk,heldSlots);
  for(const fitted of [...aviationBattleshipLoadouts(store,base,inventory,{area,profile:initial.profile,heldSlots}),...(safeRecon?[safeRecon]:[])]){
    evaluate(fitted);
    const air=fitAirForPriority(store,fitted,inventory,initial.scores.airGoalRequired,initial.scores.routeAirReference,'superiority',heldSlots,initial.scores);
    if(air)evaluate(air);
  }
  if(fittingOptions.asw&&aswCombat.requiresAswPackages(initial.profile))for(const escorts of
    aswEscortAlternatives(store,base.ships,aswEscortLimit(initial.profile,store),initial.profile))for(const fitted of fitAswLoadouts(store,base,inventory,{profile:initial.profile,
    escorts,heldSlots})){
    evaluate(fitted);
    const surface=surfaceLoadout(store,fitted,inventory,area,phase,initial.profile,heldSlots);if(surface)evaluate(surface);
  }
  if(selectedRoute?.strategy){
    const fit=fitGuideStrategy(store,normalize(emptyLoadout(store,scheme,heldSlots)),inventory,selectedRoute,heldSlots);
    if(fit)evaluate(fit);
  }
  if(selectedRoute&&initial.planning.chance.max===0)for(const wanted of ['fast','fastPlus','fastest']){
    const fit=speedLoadout(store,base,inventory,wanted,heldSlots);if(fit)evaluate(fit);
  }
  const kinds=['surface',...(fittingOptions.asw?['asw']:[]),
    ...(routeGroundTargets(initial.profile).length?['ground']:[]),
    ...(area==='1-1'?['opening']:[]),'air','los','routing',...(initial.profile?.counts?.night?.maximum?['night']:[])];
  const variant=(current,kind)=>kind==='surface'?surfaceLoadout(store,current,inventory,area,phase,initial.profile,heldSlots):
    kind==='air'?fitAirForPriority(store,current,inventory,initial.scores.airGoalRequired,initial.scores.routeAirReference,'superiority',heldSlots,initial.scores):
    kind==='ground'?groundLoadout(store,current,inventory,{profile:initial.profile,heldSlots,airReference:initial.scores.routeAirReference}):
    kind==='opening'?oneOneOpeningLoadout(store,current,inventory):
    kind==='night'?nightLoadout(store,current,inventory,{normalizeGuns:favorNightDoubleAttack(initial.profile),nightBattles:initial.profile.counts.night.maximum,heldSlots}):
    gearVariant(store,current,inventory,kind,initial.profile,area,phase,{heldSlots});
  let combined=base;
  for(const kind of kinds){
    if(kind==='ground')for(const fitted of groundLoadouts(store,base,inventory,{profile:initial.profile,heldSlots,airReference:initial.scores.routeAirReference}))evaluate(fitted);
    const single=variant(base,kind);if(single)evaluate(single);
    const next=variant(combined,kind);if(next){const result=evaluate(next);if(result)combined=result.scheme;}
  }
  if(inventory.some(i=>[56,57].includes(Number(i.master.api_type[2]))))for(const seed of [base,combined]){
    for(const fitted of jetLoadouts(store,seed,inventory,{heldSlots})){
      evaluate(fitted);
      const air=fitAirForPriority(store,fitted,inventory,initial.scores.airGoalRequired,initial.scores.routeAirReference,'superiority',heldSlots,initial.scores);
      if(air)evaluate(air);
    }
  }
  if(selectedRoute?.strategy)for(const row of candidates.filter(r=>routePlans.strategyAssessment(r.route,selectedRoute).speedMet)
    .sort((a,b)=>b.scores.rank-a.scores.rank).slice(0,4)){
    const held=speedHolds(store,row.scheme,heldSlots);
    const fitted=fitAirForPriority(store,row.scheme,inventory,row.scores.airGoalRequired,row.scores.routeAirReference,'superiority',held,row.scores);
    if(fitted)evaluate(fitted);
  }
  if(selectedRoute)for(const seed of candidates.slice()){
    let fitted=seed.scheme;
    for(const need of routePlans.routingNeeds(seed.route,seed.planning.nodes||selectedRoute.nodes)){
      const next=routingLoadout(store,fitted,inventory,need,heldSlots);if(next)fitted=normalize(next);
    }
    if(fitted!==seed.scheme)evaluate(fitted);
    const preparedRoute=routes.evaluateSearchRoute(store,{area,target,phase,fleet:scheme.fleet,scheme:fitted});
    const preparedProfile=withBases(profileForRoute(area,preparedRoute,routeProfilePaths(preparedRoute,selectedRoute)));
    const rawReference=routeAirReference(preparedRoute,area,preparedProfile);
    const reference=landBases?.some(base=>base.targets?.some(Boolean))?
      require('../domain/routes/route_air').withLandBases(store,rawReference,landBases,area):rawReference;
    const required=require('../domain/routes/route_air').routeGoalThreshold(reference,'superiority');
    const air=fitAirForPriority(store,fitted,inventory,required,reference,'superiority',heldSlots,seed.scores);
    if(air)evaluate(air);
    const fit=gearVariant(store,fitted,inventory,'los',seed.profile,area,phase,{heldSlots,maxPlacements:24,allowCombatLoss:true,
      stopWhen:value=>{const route=routes.evaluateSearchRoute(store,{area,target,phase,fleet:scheme.fleet,scheme:normalize(value)});
        const check=routePlans.optionPlanning(route,selectedRoute);return check.chance.max>0&&check.losShortfall===0;}});
    if(fit)evaluate(fit);
  }
  // A viable lower-raid-air outfit can initially lose its ASW gear while
  // regaining surface guns. Refit escorts on a few distinct, air-viable
  // finalists instead of comparing that incomplete intermediate loadout.
  if(fittingOptions.asw&&aswCombat.requiresAswPackages(initial.profile)){
    const waterCount=row=>row.scheme.ships.reduce((n,entry)=>{
      const stype=Number(store.const.$ships[store.info.ships[entry.id]?.api_ship_id]?.api_stype);
      if(![3,4,5,6,16,21].includes(stype))return n;
      return n+entry.slots.filter(id=>Number(store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type?.[2])===45).length;
    },0);
    const ranked=candidates.filter(row=>row.scores.airPolicy==='raidAware'&&row.scores.airRankingTier===3)
      .sort((a,b)=>waterCount(a)-waterCount(b)||b.scores.rank-a.scores.rank);
    const unique=new Map();for(const row of ranked){const key=waterCount(row);if(!unique.has(key))unique.set(key,row);}
    for(const seed of [...unique.values()].slice(0,3)){
      const escortSets=aswEscortAlternatives(store,seed.scheme.ships,aswEscortLimit(seed.profile,store),seed.profile);
      for(const escorts of escortSets)for(const fitted of fitAswLoadouts(store,seed.scheme,inventory,{profile:seed.profile,escorts,heldSlots}))evaluate(fitted);
    }
  }
  const intervalPaths=selectedRoute?routePlans.optionPaths(selectedRoute):previewForSnapshot(store,area,{target,phase}).routePaths.map(p=>p.nodes);
  for(const nodes of intervalPaths){
    const finalists=selectLoSFinalists(candidates,{
      nodes,key:row=>JSON.stringify(row.scheme),rank:row=>row.scores.rank,
      quality:row=>[row.scores.airRankingTier,row.scores.strengthProxy]});
    for(const seed of finalists){
      const held=selectedRoute?.strategy?speedHolds(store,seed.scheme,heldSlots):heldSlots;
      const fitted=fitRouteLoS(store,seed.scheme,inventory,{route:seed.route,nodes,heldSlots:held});
      if(fitted)evaluate(fitted);
    }
  }
  if(selectedRoute?.resourceGoal)for(const seed of candidates.filter(row=>row.planning?.chance?.probability>0)
    .sort((a,b)=>b.scores.rank-a.scores.rank).slice(0,4)){
    for(const proposal of resourceRoutes.variants(store,seed.scheme,allowedInventory,heldSlots,selectedRoute.resourceGoal.kind))evaluate(proposal);
  }
  if(sauryFarming.applies(selectedRoute))for(const seed of candidates.filter(row=>row.planning?.chance?.probability>0)
    .sort((a,b)=>b.scores.rank-a.scores.rank).slice(0,4)){
    const floor=require('./loadout/combat_floor').createCombatFloor(store,seed.scheme,seed.profile);
    for(const proposal of sauryFarming.variants(store,seed.scheme,allowedInventory,heldSlots,24,area)){
      const trial=evaluate(proposal);if(!trial)continue;
      if(!floor(trial.scheme)||!sauryFarming.preservesAsw(store,seed.scheme,trial.scheme,area)||trial.planning.chance.min<seed.planning.chance.min||
        trial.planning.losShortfall>seed.planning.losShortfall||trial.scores.airRankingTier<seed.scores.airRankingTier||
        (trial.scores.aswCombat?.readiness??1)<(seed.scores.aswCombat?.readiness??1)||
        (trial.scores.openingTorpedoCount??0)<(seed.scores.openingTorpedoCount??0))candidates.pop();
    }
  }
  if(transportFarming.applies(selectedRoute))for(const seed of candidates.filter(row=>row.planning?.chance?.probability>0)
    .sort((a,b)=>b.scores.rank-a.scores.rank).slice(0,3)){
    const proposals=transportFarming.variants(store,seed.scheme,allowedInventory,heldSlots,24);if(!proposals.length)continue;
    const baseline=transportFarming.combatReference(store,seed.scheme,seed.route,seed.profile,landBases,farm);if(!baseline)continue;
    for(const proposal of proposals){
      const trial=evaluate(proposal);if(!trial)continue;
      const combat=transportFarming.combatReference(store,trial.scheme,trial.route,trial.profile,landBases,farm);
      if(trial.planning.chance.min<seed.planning.chance.min||trial.planning.losShortfall>seed.planning.losShortfall||
        trial.scores.airRankingTier<seed.scores.airRankingTier||
        (trial.scores.openingTorpedoCount??0)<(seed.scores.openingTorpedoCount??0)||
        !transportFarming.preservesCombat(baseline,combat))candidates.pop();
      else cargoBases.set(trial,seed);
    }
  }
  const rank=row=>{
    if(!selectedRoute)return (row.evidence?.pathChance.probability||0)*1e13+row.scores.rank;
    const chance=routePlans.strategyAssessment(row.route,selectedRoute)?.chance||routePlans.optionPlanning(row.route,selectedRoute).chance;
    const arrival=selectedRoute.arrivalMode==='boss'?(row.route.probability??row.route.chanceRange?.[0]??0):chance.min;
    return (chance.max>0?1e15:0)+(row.planning.losShortfall===0?1e14:0)+arrival*1e13+
      (selectedRoute.arrivalMode==='boss'?chance.min*1e11:0)+
      -row.planning.losShortfall*1e9+row.scores.rank-row.scores.routePriority*1e8+
      (selectedRoute.resourceGoal?resourceRoutes.estimate(store,row.scheme,row.route,selectedRoute).utility*1000:0)+
      (sauryFarming.applies(selectedRoute)?sauryFarming.preference(store,row.scheme,row.scores):0)-
      (transportFarming.applies(selectedRoute)?transportFarming.estimate(store,row.scheme,row.route,selectedRoute,row.scores).penalty:0);
  };
  const baselineEligible=baselineCandidate&&(selectedRoute?
    routePlans.fleetRequirementAssessment(baselineCandidate.route,selectedRoute).eligible&&
      (routePlans.strategyAssessment(baselineCandidate.route,selectedRoute)?.eligible??true)&&
      (selectedRoute.fallback?baselineCandidate.planning.chance.min>0:baselineCandidate.planning.chance.probability>0)&&
      baselineCandidate.planning.losShortfall===0:!!baselineCandidate.evidence);
  const floor=baselineEligible?require('./loadout/combat_floor').createCombatFloor(store,baselineCandidate.scheme,baselineCandidate.profile,
    {allowAswReassignment:baselineCandidate.profile?.counts?.surface?.maximum>0}):null;
  const preservesCombat=row=>!floor||floor(row.scheme)&&
    (row.scores.openingTorpedoCount??0)>=(baselineCandidate.scores.openingTorpedoCount??0);
  const rankedCandidates=floor?candidates.filter(preservesCombat):candidates;
  rankedCandidates.sort((a,b)=>(selectedRoute?.arrivalMode==='boss'?
    (b.route.probability??b.route.chanceRange?.[0]??0)-(a.route.probability??a.route.chanceRange?.[0]??0):0)||rank(b)-rank(a));
  let reconWinner=null;
  if(reconnaissance){
    const eligible=rankedCandidates.filter(row=>row.planning?.chance?.probability>0&&routePlans.fleetRequirementAssessment(row.route,selectedRoute).eligible);
    reconWinner=resourceRoutes.chooseReconFleet(store,eligible,currentLoadout,selectedRoute,landBases);
  }else if(selectedRoute?.resourceGoal){
    const finalists=rankedCandidates.filter(row=>row.planning?.chance?.probability>0&&
      routePlans.fleetRequirementAssessment(row.route,selectedRoute).eligible).slice(0,6);
    const readings=finalists.map(row=>({row,risk:resourceRoutes.retreatReference(store,row.scheme,row.route,row.profile,landBases)}));
    if(readings.length>1&&readings.every(row=>Number.isFinite(row.risk))){
      readings.sort((a,b)=>(rank(b.row)-b.risk*1e8)-(rank(a.row)-a.risk*1e8));
      const selected=new Set(finalists);rankedCandidates.splice(0,rankedCandidates.length,...readings.map(row=>row.row),...rankedCandidates.filter(row=>!selected.has(row)));
    }
  }
  const northernFishing=sauryFarming.northernFishing(selectedRoute);
  const fishingCandidates=northernFishing?rankedCandidates.filter(row=>row.planning?.chance.min===1&&
    routePlans.fleetRequirementAssessment(row.route,selectedRoute).eligible):[];
  let cargoReviews=0;
  const reviewCargo=row=>{
    if(!cargoBases.has(row))return true;
    if(cargoReviews++>=2)return false;
    const read=r=>transportFarming.combatReference(store,r.scheme,r.route,r.profile,landBases,farm,farming.COMPARISON);
    return transportFarming.preservesCombat(read(cargoBases.get(row)),read(row));
  };
  let chosen=reconWinner||(northernFishing?(sauryFarming.compareNorthern(store,fishingCandidates,selectedRoute,row=>row.scores,landBases)?.winner||fishingCandidates[0]):selectedRoute?rankedCandidates.find(row=>{
    if(!routePlans.fleetRequirementAssessment(row.route,selectedRoute).eligible||!reviewCargo(row))return false;
    const strategy=routePlans.strategyAssessment(row.route,selectedRoute);
    if(strategy)return strategy.eligible;
    const chance=routePlans.optionPlanning(row.route,selectedRoute).chance;
    return selectedRoute.fallback?chance.min>0:chance.probability>0;
  }):rankedCandidates.find(row=>row.evidence));
  if(!chosen){
    const diagnostics=selectedRoute?routePlans.routeDiagnostics(candidates[0].route,selectedRoute):
      bestPathDiagnostics(candidates[0].route,candidates[0].profile,target);
    throw error('INVALID_QUERY',(selectedRoute?.strategy?strategyFailure(store,ctx,selectedRoute,inventory,heldSlots):'当前舰娘及保留装备未配出到达率可确认的方案。')+
      (diagnostics?.warnings.length?'\n'+diagnostics.warnings.join('\n'):''));
  }
  // A carrier may trade part of an FBA outfit for fighters while another
  // ship regains its surface role. Keep the strict baseline unless matched
  // route/battle scenarios also support the trade; incomplete evidence is
  // never treated as an improvement.
  if(floor&&selectedRoute&&chosen.scores.airPolicy==='raidAware'&&landBases?.some(base=>base.targets?.some(Boolean))){
    const comparison=require('../application/joint_fitting_comparison');
    const assess=require('../application/combat_assessment').assessCombat;
    const relaxed=require('./loadout/combat_floor').createCombatFloor(store,baselineCandidate.scheme,baselineCandidate.profile,
      {allowAswReassignment:true,allowCarrierAttackTradeoff:true});
    const trials=candidates.filter(row=>!preservesCombat(row)&&relaxed(row.scheme)&&
      (row.scores.openingTorpedoCount??0)>=(baselineCandidate.scores.openingTorpedoCount??0)&&
      routePlans.fleetRequirementAssessment(row.route,selectedRoute).eligible&&
      row.planning?.losShortfall===0&&row.planning.chance?.probability>0&&rank(row)>rank(chosen))
      .sort((a,b)=>rank(b)-rank(a)).slice(0,3);
    const read=row=>assess({store,option:selectedRoute,report:{valid:true,scheme:row.scheme,route:row.route,
      metrics:{airPower:row.route.airControl?.fleetAirPower}},landBases,samples:32,timeBudgetMs:1200,bypassCache:true});
    if(trials.length){
      const reference=read(chosen);
      for(const trial of trials){
        if(!comparison.preservesRouting({route:chosen.route},{route:trial.route},selectedRoute,landBases))continue;
        const current=read(trial),before=comparison.outcomes(reference),after=comparison.outcomes(current);
        if(!before||!after||!comparison.improvesOrMatches(reference,current)||
          area==='7-4'&&(!Number.isFinite(before.flagshipSunk)||!Number.isFinite(after.flagshipSunk)||after.flagshipSunk<before.flagshipSunk))continue;
        chosen=trial;break;
      }
    }
  }
  if(!selectedRoute?.resourceGoal&&!sauryFarming.applies(selectedRoute)&&!transportFarming.applies(selectedRoute)){
    const base=chosen;
    const mixedContext=require('./loadout/mixed_escort_context').mixedEscortContext(base.profile);
    for(const proposal of require('./loadout/mixed_escort_roles').mixedEscortVariants(store,base.scheme,inventory,{profile:base.profile,heldSlots})){
      const trial=evaluate(proposal);if(!trial||!require('./loadout/mixed_escort_context').preservesMixedEscort(base.scores,trial.scores,mixedContext))continue;
      if(selectedRoute&&(!routePlans.fleetRequirementAssessment(trial.route,selectedRoute).eligible||
        routePlans.strategyAssessment(trial.route,selectedRoute)?.eligible===false))continue;
      const before=selectedRoute?base.planning.chance:base.evidence?.pathChance,
        after=selectedRoute?trial.planning.chance:trial.evidence?.pathChance;
      if(!before||!after||after.min<before.min||after.max<before.max||
        (trial.planning?.losShortfall??0)>(base.planning?.losShortfall??0)||trial.scores.airRankingTier<base.scores.airRankingTier||rank(trial)<=rank(chosen))continue;
      chosen=trial;
    }
  }
  for(const proposal of selectedRoute?.resourceGoal||transportFarming.applies(selectedRoute)||sauryFarming.applies(selectedRoute)?[]:auxiliaryVariants(store,chosen.scheme,inventory,{profile:chosen.profile,heldSlots})){
    const trial=evaluate(proposal.scheme);if(!trial)continue;
    if(!preservesCombat(trial))continue;
    if(selectedRoute&&(!routePlans.fleetRequirementAssessment(trial.route,selectedRoute).eligible||
      routePlans.strategyAssessment(trial.route,selectedRoute)?.eligible===false))continue;
    const before=selectedRoute?chosen.planning.chance:chosen.evidence?.pathChance,
      after=selectedRoute?trial.planning.chance:trial.evidence?.pathChance;
    if(!after||after.min<before.min||after.max<before.max||
      (trial.route.probability??trial.route.chanceRange?.[0]??0)<(chosen.route.probability??chosen.route.chanceRange?.[0]??0)||
      selectedRoute&&trial.planning.losShortfall>chosen.planning.losShortfall||
      trial.scores.airRankingTier<chosen.scores.airRankingTier||chosen.scores.airPriority!=='combat'&&chosen.scores.routeAirEstimate?.margins?.supremacy?.min>=0&&!(trial.scores.routeAirEstimate?.margins?.supremacy?.min>=0)||
      trial.scores.specialAttack.bonus<chosen.scores.specialAttack.bonus||(trial.scores.aswCombat?.readiness??1)<(chosen.scores.aswCombat?.readiness??1)||
      rank(trial)<=rank(chosen))continue;
    chosen=trial;perf.count('loadout.auxiliary.accepted');
  }
  const ordered=reconnaissance||transportFarming.applies(selectedRoute)||northernFishing?chosen.scheme:orderEquipment(store,chosen.scheme,heldSlots);
  const orderedCandidate=ordered===chosen.scheme?chosen:evaluate(ordered);
  let checked=orderedCandidate&&preservesCombat(orderedCandidate)?orderedCandidate:chosen;
  if(selectedRoute&&!selectedRoute.resourceGoal&&!sauryFarming.applies(selectedRoute)&&!transportFarming.applies(selectedRoute)){
    checked=require('./loadout/surface_air_recovery').recoverSurfaceAir({store,base:checked,option:selectedRoute,
      inventory,heldSlots,landBases,makeTrial:evaluate,scoreFor:row=>row.scores,
      valid:row=>preservesCombat(row)&&routePlans.fleetRequirementAssessment(row.route,selectedRoute).eligible&&
        routePlans.strategyAssessment(row.route,selectedRoute)?.eligible!==false});
    const scoutFloor=baselineEligible&&require('./loadout/combat_floor').createCombatFloor(store,baselineCandidate.scheme,baselineCandidate.profile,
      {allowAswReassignment:baselineCandidate.profile?.counts?.surface?.maximum>0,allowScoutTradeoff:true});
    checked=require('./loadout/boss_scout').compareBossScout({store,base:checked,option:selectedRoute,
      inventory,heldSlots,landBases,makeTrial:proposal=>{
        const trial=evaluate(proposal,true);
        return trial&&(!scoutFloor||scoutFloor(trial.scheme)&&
          (trial.scores.openingTorpedoCount??0)>=(baselineCandidate.scores.openingTorpedoCount??0))&&routePlans.fleetRequirementAssessment(trial.route,selectedRoute).eligible&&
          routePlans.strategyAssessment(trial.route,selectedRoute)?.eligible!==false?trial:null;
      }});
    if(target==='boss'&&selectedRoute.arrivalMode==='boss'&&checked.scores.airGoalShortfall>0&&
      rows.some(ship=>[7,11,18].includes(ship.stype))){
      const {carrierCoverLoadouts}=require('./loadout/carrier_cover');
      const {preservesRouting}=require('../application/joint_fitting_comparison');
      const combatFloor=require('./loadout/combat_floor').createCombatFloor(store,checked.scheme,checked.profile,
        {allowCarrierAttackTradeoff:true});
      const refitQuests=questRequirements(refitQuestCodes),matches=createQuestChecker(store,refitQuests);
      const active=matches(checked.scheme)?refitQuests:[];
      const goal=bossVictory.objective(active,area,phase,checked.planning.nodes.at(-1));
      const cover=fitted=>{
        const alternatives=[];
        const layouts=carrierCoverLoadouts(store,fitted.scheme,inventory,heldSlots);
        if(mixedBoss(store,fitted.profile,goal))layouts.push(...balancedCoverLoadouts(store,fitted.scheme,inventory,heldSlots));
        for(const [layout,scheme] of layouts.entries()){
          if(!combatFloor(scheme)||active.length&&!matches(scheme))continue;
          const trial=evaluate(scheme,true);
          if(trial&&routePlans.fleetRequirementAssessment(trial.route,selectedRoute).eligible&&
            routePlans.strategyAssessment(trial.route,selectedRoute)?.eligible!==false&&preservesRouting(fitted,trial,selectedRoute,landBases))
            alternatives.push({layout,row:trial,fitted:trial});
        }
        return alternatives;
      };
      // This equipment-only path supplies an already finished fleet.
      checked=chooseBossFleetSteps(store,selectedRoute,[checked],function*(row){return row;},
        cover,()=>true,landBases,{goal}).next().value.fitted;
    }
  }
  if(area==='1-6'&&target==='N'){
    const base=checked;
    const challenger=arrivalEscort.bestRefit(store,base,inventory,{profile:base.profile,heldSlots,scoreFor:row=>row.scores,evaluate:scheme=>{
      const trial=evaluate(scheme,true);if(!trial||!preservesCombat(trial))return null;
      if(selectedRoute){
        if(!routePlans.fleetRequirementAssessment(trial.route,selectedRoute).eligible||
          routePlans.strategyAssessment(trial.route,selectedRoute)?.eligible===false||
          trial.planning.nodes.join('>')!==base.planning.nodes.join('>')||
          !require('../application/joint_fitting_comparison').preservesRouting(base,trial,selectedRoute,landBases))return null;
      }else if(!trial.evidence||trial.evidence.selectedPath.join('>')!==base.evidence.selectedPath.join('>')||
        trial.evidence.pathChance.probability<base.evidence.pathChance.probability)return null;
      return trial;
    }});
    if(arrivalEscort.improvesArrival(store,base,challenger,base.planning?.nodes||base.evidence?.selectedPath,landBases))checked=challenger;
  }
  if(ordinaryCombatRoute(selectedRoute)){
    const option=selectedRoute||{nodes:checked.evidence?.selectedPath},destination=(checked.planning?.nodes||option.nodes)?.at(-1);
    // Editing hulls may temporarily break a selected task. Only use its rank
    // for a matching fleet; never change the user's hulls to satisfy it.
    const quests=questRequirements(refitQuestCodes),matches=createQuestChecker(store,quests);
    const active=matches(checked.scheme)?quests:[];
    const goal=target==='boss'?bossVictory.objective(active,area,phase,destination):nodeObjective(area,target);
    const checkOutfit=scheme=>{
      if(active.length&&!matches(scheme))return null;
      const trial=evaluate(scheme,true);if(!trial||!preservesCombat(trial))return null;
      if(selectedRoute)return routePlans.fleetRequirementAssessment(trial.route,option).eligible&&
        routePlans.strategyAssessment(trial.route,option)?.eligible!==false?trial:null;
      return trial.evidence?.selectedPath.join('>')===option.nodes.join('>')?trial:null;
    };
    const refine=row=>{
      row=refineAuxiliaryCopies(store,row,inventory,heldSlots,selectedRoute,landBases,checkOutfit);
      return refineAircraft(store,row,inventory,heldSlots,selectedRoute,landBases,checkOutfit);
    };
    const makeTrial=scheme=>{
      const trial=checkOutfit(scheme);
      return trial&&refine(trial);
    };
    checked=refine(checked);
    // A fixed fleet can already have a complete opening-ASW / torpedo fit.
    // Do not let a higher static air tier erase it before the Boss review.
    if(target==='boss'&&goal&&demandingBoss(checked.profile,destination)&&scheme.ships.every(h=>h.slots?.some(id=>id>0))){
      const current=makeTrial(scheme);
      if(current&&require('../application/joint_fitting_comparison').preservesRouting(checked,current,option,landBases)&&
        (current.scores.openingTorpedoCount>checked.scores.openingTorpedoCount||current.scores.openingAswCount>checked.scores.openingAswCount)&&
        current.scores.openingTorpedoCount>=checked.scores.openingTorpedoCount&&current.scores.openingAswCount>=checked.scores.openingAswCount&&
        current.scores.specialAttack.bonus>=checked.scores.specialAttack.bonus&&
        (checked.scores.airGoalTier<3||current.scores.airGoalTier===3))
        checked=compareFixed(store,checked,{option,bases:landBases,challenger:current},goal);
    }
    checked=compareRouteDefense({store,base:checked,option,goal,inventory,heldSlots,landBases,makeTrial});
    if(target==='boss')checked=compareFixed(store,checked,{option,bases:landBases,inventory:allowedInventory,heldSlots,
      surfaceCover:!!goal&&!mixedBoss(store,checked.profile,goal),automaticFilters,fit:({scheme,name})=>{
        const row=makeTrial(scheme);return row?{name,row}:null;
      }},goal);
    if(target==='boss'&&goal){
      const variants=require('./loadout/balloon_fitting').variants(store,checked.scheme,allowedInventory,
        {profile:checked.profile,heldSlots,limit:4});
      for(const proposal of variants){
        if(active.length&&!matches(proposal))continue;
        const trial=makeTrial(proposal);
        if(!trial||trial.scores.airRankingTier<checked.scores.airRankingTier||
          !require('../application/joint_fitting_comparison').preservesRouting(checked,trial,option,landBases))continue;
        checked=compareFixed(store,checked,{option,bases:landBases,challenger:trial},goal);
      }
    }
    if(goal){
      const challengers=ptFits(store,checked,option,landBases,inventory,heldSlots,checkOutfit);
      if(challengers.length)checked=compareFixed(store,checked,{option,bases:landBases,challengers},goal);
    }
    if(goal){
      const challengers=finalNightFits(store,checked,option,landBases,inventory,heldSlots,checkOutfit,goal);
      if(challengers.length)checked=compareFixed(store,checked,{option,bases:landBases,challengers},goal);
    }
    if(target==='boss')checked=compareTransportRefit(store,checked,goal,option,landBases,inventory,heldSlots,checkOutfit);
  }
  const arranged=orderFinalSlots(store,checked.scheme,heldSlots);
  if(arranged!==checked.scheme){
    const trial=evaluate(arranged,true);
    if(trial&&preservesCombat(trial))checked=trial;
  }
  return {scheme:checked.scheme,variants:candidates.length,...farm.diagnostics(),selectedPath:selectedRoute?(routePlans.optionPaths(selectedRoute).length>1?checked.planning.nodes:selectedRoute.nodes):checked.evidence.selectedPath,
    pathChance:selectedRoute?(routePlans.strategyAssessment(checked.route,selectedRoute)?.chance||routePlans.optionPlanning(checked.route,selectedRoute).chance):checked.evidence.pathChance};
}


module.exports={recommendNormalEquipment,recommendNormalFleet,recommendNormalFleetParallel,recommendationBatch};
