'use strict';
const combatAssessment=require('./combat_assessment');
const {SCREEN,finalForecast}=require('../domain/combat/forecast_samples');
const {assess:batchAssessment,assessmentWaves}=require('../recommendation/assessment_batch');
const landBaseRecommendation=require('../recommendation/land_base');
const routePlans=require('../domain/routes/route_plans');
const snapshots=require('./snapshots');
const crypto=require('node:crypto');
const {outcomes}=require('./joint_fitting_comparison');
const {sortBases}=require('../recommendation/land_base_order');
const conditionalNote='目标点到达样本不足，飞机组合参考舰队当前状态直接抵达目标的战斗，不含道中损伤和基地飞机损耗';
// Keep the forecast used for route ordering and the aircraft/targets ultimately
// shown to the player together. Comparisons are bounded reference scenarios,
// never an assertion about a real win or retreat probability.
function valid(reading){
  const journey=reading?.diagnostics?.journeys,target=reading?.diagnostics?.target;
  return ['ready','estimated'].includes(reading?.status)&&Number.isInteger(journey?.samples)&&journey.samples>=16&&
    Number.isInteger(journey.completed)&&journey.completed>=0&&journey.completed<=journey.samples&&
    target&&typeof target.id==='string'&&Number.isInteger(target.visits)&&Number.isInteger(target.sVictories)&&
    target.visits>=0&&target.visits<=journey.samples&&target.sVictories>=0&&target.sVictories<=target.visits;
}
function worstEnroute(reading){
  const target=reading.diagnostics.target.id;
  const values=(reading.diagnostics.nodes||[]).filter(row=>row.id!==target&&Number.isInteger(row.visits)&&row.visits>=8&&
    Number.isInteger(row.severe)&&row.severe>=0&&row.severe<=row.visits).map(row=>row.severe/row.visits);
  return values.length?Math.max(...values):null;
}
function hasForwardSupport(bases,target){
  const active=bases.filter(base=>Array.isArray(base.targets)&&base.targets.some(Boolean));
  return active.some(base=>active.length===1?
    base.targets.slice(0,2).some(node=>typeof node==='string'&&node&&node!==target):
    base.targets.slice(0,2).length===2&&base.targets.slice(0,2).every(node=>typeof node==='string'&&node&&node!==target));
}
function insufficientFlagshipEvidence(assessment){
  const result=outcomes(assessment),samples=assessment?.diagnostics?.journeys?.samples;
  return result&&Number.isFinite(result.flagshipSunk)&&Number.isFinite(result.targetVisits)&&Number.isInteger(samples)&&
    result.flagshipSunk<3/samples&&result.targetVisits<8/samples;
}
// For a flagship objective compare destruction per sortie, including retreats.
function comparePlans(a,b,bossFirst,target,compareBossDamage=false){
  const x=outcomes(a.assessment),y=outcomes(b.assessment);
  const bossWaves=plan=>plan.proposal.bases.reduce((sum,base)=>sum+(base.targets||[]).slice(0,2).filter(id=>id===target).length,0);
  const flagship=bossFirst&&Number.isFinite(x.flagshipSunk)&&Number.isFinite(y.flagshipSunk)?y.flagshipSunk-x.flagshipSunk:0;
  const canCompareConditional=bossFirst&&insufficientFlagshipEvidence(a.assessment)&&insufficientFlagshipEvidence(b.assessment)&&
    bossWaves(a)>0&&bossWaves(b)>0;
  const conditional=canCompareConditional&&Number.isFinite(a.conditionalFlagship?.sunk)&&Number.isFinite(b.conditionalFlagship?.sunk)?
    b.conditionalFlagship.sunk-a.conditionalFlagship.sunk:0;
  // A hard flagship can survive every finite scenario. A matched target-only
  // damage reading still distinguishes a meaningful strike from fighters or
  // a forward wave, without pretending partial damage reduces its gauge.
  const damageDelta=canCompareConditional&&Number.isFinite(a.conditionalFlagship?.damage)&&Number.isFinite(b.conditionalFlagship?.damage)?
    b.conditionalFlagship.damage-a.conditionalFlagship.damage:0;
  const conditionalDamage=Math.abs(damageDelta)>=.02?damageDelta:0;
  const primary=bossFirst?y.sVictory-x.sVictory:y.arrivals-x.arrivals;
  const secondary=bossFirst?y.arrivals-x.arrivals:y.sVictory-x.sVictory;
  // On other Boss maps, use observed target damage only to break an otherwise
  // equal arrival/S result. Partial damage is not a victory, and the node
  // table is not a weighted average when a route has multiple branches.
  const observedDamage=assessment=>{
    const diagnostics=assessment?.diagnostics,reading=diagnostics?.target;
    if((diagnostics?.branches?.length||0)>1||!Number.isInteger(reading?.visits)||reading.visits<8||
      !Number.isFinite(reading.flagshipDamage)||reading.flagshipDamage<0||reading.flagshipDamage>1)return null;
    return reading.flagshipDamage;
  };
  const damageA=observedDamage(a.assessment),damageB=observedDamage(b.assessment);
  const damageTie=!bossFirst&&compareBossDamage&&!primary&&!secondary&&x.targetVisits===y.targetVisits&&
    damageA!==null&&damageB!==null&&Math.abs(damageB-damageA)>=.02?damageB-damageA:0;
  const worstA=worstEnroute(a.assessment),worstB=worstEnroute(b.assessment);
  return conditional||conditionalDamage||flagship||primary||secondary||damageTie||(bossFirst?bossWaves(b)-bossWaves(a):0)||
    (worstA!==null&&worstB!==null?worstA-worstB:0);
}
// Choosing aircraft can depend on stock outside the selected fleet. Include
// the whole business snapshot and every route and proposal input in this key.
function selectionKey({store,report,option,proposal}){
  try{
    return crypto.createHash('sha256').update(JSON.stringify([snapshots.businessState(store),report.valid,report.scheme,
      report.route,report.metrics?.airPower,option.key,option.phase,option.arrivalMode,option.fallback,
      option.strategy?.paths||option.paths||option.nodes,option.adaptivePlan,proposal])).digest('hex');
  }catch(_){return null;}
}
function createLandBaseCombatSelector({assess:simulate=combatAssessment.assessCombat,finalize=false,
  prioritize=(...args)=>landBaseRecommendation.prioritizeTargets(...args),
  aircraft=(store,args)=>landBaseRecommendation.aircraftAlternatives(store,{...args,screen:true}),
  paths=routePlans,now=()=>performance.now(),budgetMs=5000}={}){
  const cache=new Map();
  // Only the recommendation coordinator requests steps. Synchronous callers
  // (including base-plan workers and injected previews) keep their evaluator.
  function select(input){return selectSteps(input,false).next().value;}
  select.steps=input=>selectSteps(input,true);
  return select;
  function* selectSteps({store,report,option,proposal},parallel){
    let interrupted=false;
    function* assess(input){
      const result=parallel&&!input.adaptive?yield* batchAssessment({mode:'comparison',report,option,samples:SCREEN,timeBudgetMs:1200,...input}):
        simulate({store,report,option,...input});
      if(result?.reasonCode==='timeBudgetExceeded')interrupted=true;
      return result;
    }
    let bases=sortBases(store,Array.isArray(proposal)?proposal:proposal?.bases);
    const warnings=Array.isArray(proposal?.warnings)?proposal.warnings:[];
    if(!Array.isArray(bases)||!bases.some(base=>base.targets?.some(Boolean))){
      return {assessment:yield* assess({dirty:false,landBases:bases,...(finalize?finalForecast:{})}),proposal:{bases,warnings}};
    }
    const routeNodes=paths.orderedPathNodes(paths.fleetPaths(report.route,option));
    bases=landBaseRecommendation.improveSurfacePatrols(store,{area:report.route?.area,routeNodes,bases,scheme:report.scheme});
    const key=selectionKey({store,report,option,proposal}),cacheVersion=key;
    if(key&&cache.has(key))return cache.get(key);
    const assessBases=landBases=>assess({dirty:false,landBases,cacheVersion,bypassCache:!key});
    const started=now(),original=yield* assessBases(bases);
    let best={assessment:original,proposal:{bases,warnings}},incomplete=false;
    if(valid(original)&&now()-started<budgetMs){
      const nodes=paths.orderedPathNodes(paths.fleetPaths(report.route,option));
      const target=original.diagnostics.target.id;
      const finalBoss=report.route?.encounterStage==='final'&&option.arrivalMode==='boss'&&report.route.targetNodes?.includes(target);
      const bossFirst=finalBoss||report.route?.area==='7-4'&&target==='P';
      function* conditionalFlagship(candidate){
        const reference=yield* assess({dirty:false,landBases:candidate,cacheVersion,bypassCache:!key,conditionalTarget:true});
        const value=outcomes(reference),damage=reference?.diagnostics?.target?.flagshipDamage;
        return value&&value.targetVisits>0&&Number.isFinite(value.flagshipSunk)?{sunk:value.flagshipSunk,
          damage:Number.isFinite(damage)&&damage>=0&&damage<=1?damage:null}:null;
      };
      if(bossFirst&&insufficientFlagshipEvidence(original)){
        best.conditionalFlagship=yield* conditionalFlagship(bases);
        if(best.conditionalFlagship)best.proposal.warnings=[...new Set([...warnings,conditionalNote])];
      }
      const emergency=!bossFirst&&original.balance?.rank===0&&!hasForwardSupport(bases,target);
      const tuned=prioritize(store,{area:report.route?.area,routeNodes:nodes,bases,scheme:report.scheme,diagnostics:original.diagnostics});
      const targetPlans=tuned?.changed?[tuned.bases,...(tuned.alternatives||[])].map(candidate=>sortBases(store,candidate)):[];
      const options={area:report.route?.area,routeNodes:nodes,scheme:report.scheme};
      const active=bases.filter(base=>base.targets?.some(Boolean));
      if(bossFirst&&active.length===1&&!active[0].targetsLocked&&active[0].targets.includes(target)&&
        active[0].targets.slice(0,2).some(id=>id!==target)){
        const concentrated=bases.map(base=>base===active[0]?{...base,targets:[target,target]}:base);
        if(landBaseRecommendation.validatePlan(store,{...options,bases:concentrated}).valid)targetPlans.unshift(concentrated);
      }
      if(finalBoss){
        // Compare moving available waves to the verified last-dance Boss.
        // Validate range and inventory; a manual assignment stays in place.
        const concentrated=bases.map(base=>active.includes(base)&&!base.targetsLocked?{...base,targets:[target,target]}:base);
        if(concentrated.some((base,i)=>base!==bases[i]&&bases[i].targets.some(node=>node!==target))&&
          landBaseRecommendation.validatePlan(store,{...options,bases:concentrated}).valid)targetPlans.unshift(concentrated);
      }
      const tunedAircraft=tuned?.changed?aircraft(store,{...options,bases:tuned.bases}):[];
      const originalAircraft=aircraft(store,{...options,bases});
      let alternatives=[...targetPlans.slice(0,3).map(candidate=>({candidate,warnings:tuned?.warnings||[]})),
        ...tunedAircraft.slice(0,16).map(candidate=>({candidate,warnings:[...tuned.warnings||[],
          '基地飞机组合按有限战况场景比较']})),
        ...originalAircraft.slice(0,16).map(candidate=>({candidate,warnings:['基地飞机组合按有限战况场景比较']}))];
      if(bossFirst)alternatives=alternatives.flatMap(entry=>{
        const sortie=entry.candidate.filter(base=>base.targets?.some(Boolean));
        if(sortie.length!==1||sortie[0].targetsLocked||!sortie[0].targets.includes(target)||
          sortie[0].targets.slice(0,2).every(id=>id===target))return [entry];
        const concentrated=entry.candidate.map(base=>base===sortie[0]?{...base,targets:[target,target]}:base);
        return landBaseRecommendation.validatePlan(store,{...options,bases:concentrated}).valid?
          [{...entry,candidate:concentrated},entry]:[entry];
      });
      const seen=new Set([JSON.stringify(bases)]),all=[];let fallback=null;
      let exhausted=now()-started>=budgetMs;
      // Each fit first needs a matched route reading. Only survivors lacking
      // flagship evidence enter a second, target-only wave. Rank in proposal
      // order, not the order in which these two kinds of fit finish.
      function* evaluate({candidate:rawCandidate,warnings:candidateWarnings},baseline,second){
        if(exhausted&&(second||!emergency||fallback))return null;
        const candidate=landBaseRecommendation.improveSurfacePatrols(store,{...options,bases:rawCandidate});
        if(second&&now()-started>=budgetMs){exhausted=true;return null;}
        if(emergency&&!hasForwardSupport(candidate,target))return null;
        const candidateKey=JSON.stringify(candidate);if(seen.has(candidateKey))return null;seen.add(candidateKey);
        const reading=yield* assessBases(candidate);
        if(exhausted&&(second||!emergency||fallback))return null;
        if(now()-started>=budgetMs)exhausted=true;
        if(!second&&emergency&&!fallback)fallback={assessment:reading,proposal:{bases:candidate,warnings:[...new Set([...warnings,...candidateWarnings,
          '战况压倒性劣势，优先尝试基地航空队支援道中；战况仅为有限场景参考'])]}};
        if(exhausted&&(second||!emergency)||!valid(reading))return null;
        const a=baseline.diagnostics,b=reading.diagnostics;
        if(a.journeys.samples!==b.journeys.samples||a.target.id!==b.target.id)return null;
        const before=outcomes(baseline),after=outcomes(reading);
        if(!before||!after||before.key!==after.key)return null;
        const plan={assessment:reading,proposal:{bases:candidate}};
        if(bossFirst&&insufficientFlagshipEvidence(reading)&&insufficientFlagshipEvidence(baseline))
          plan.conditionalFlagship=yield* conditionalFlagship(candidate);
        return {plan,before,after,candidateWarnings};
      }
      const first=yield* assessmentWaves(alternatives.map(entry=>evaluate(entry,original,false)),parallel);
      for(const result of first){
        if(!result)continue;
        const {plan:candidatePlan,before,after,candidateWarnings}=result;
        const {assessment:reading,proposal:{bases:candidate}}=candidatePlan;
        // These are matched sampled scenarios, not real win probabilities.
        const worstBefore=worstEnroute(original),worstAfter=worstEnroute(reading);
        const sameOutcome=Math.abs(after.arrivals-before.arrivals)<1e-9&&Math.abs(after.sVictory-before.sVictory)<1e-9;
        const improvesWorst=sameOutcome&&worstBefore!==null&&worstAfter!==null&&worstAfter<worstBefore;
        const improves=comparePlans(candidatePlan,best,bossFirst,target,option.arrivalMode==='boss')<0;
        if(!emergency&&!improves)continue;
        all.push({...candidatePlan,proposal:{bases:candidate,warnings:[...new Set([...warnings,...candidateWarnings,
          ...(candidatePlan.conditionalFlagship?[conditionalNote]:[]),
          ...(emergency?['战况压倒性劣势，优先尝试基地航空队支援道中；战况仅为有限场景参考']:
            improvesWorst?['两种方案的通关参考接近，按道中风险场景择优；样本有限，不保证实战改善']:[])])]}});
      }
      // An incomplete comparison cannot identify the best candidate fairly.
      if((!exhausted||emergency)&&all.length){all.sort((a,b)=>comparePlans(a,b,bossFirst,target,option.arrivalMode==='boss'));best=all[0];}
      else if(emergency&&fallback)best=fallback;
      else if(emergency)best.proposal.warnings=[...new Set([...warnings,'战况压倒性劣势，但未找到可确认的道中支援方案，请检查飞机航程和手动锁定'])];
      // Refit once more against the chosen plan so both the forward and Boss
      // teams can improve. Rebuild inventory each time; the second fit must
      // not borrow a plane already selected by the first one.
      if(!exhausted&&best.proposal.bases!==bases&&valid(best.assessment)){
        const baseline=best,improved=[];
        const second=aircraft(store,{...options,bases:baseline.proposal.bases});
        const refits=yield* assessmentWaves(second.slice(0,16).map(candidate=>evaluate({candidate},baseline.assessment,true)),parallel);
        for(const result of refits){
          if(!result)continue;
          const {plan:candidatePlan}=result,candidate=candidatePlan.proposal.bases;
          if(comparePlans(candidatePlan,baseline,bossFirst,target,option.arrivalMode==='boss')<0)
            improved.push({...candidatePlan,proposal:{bases:candidate,warnings:[...new Set([...baseline.proposal.warnings,
              '基地飞机组合按有限战况场景比较'])]}});
        }
        if(!exhausted&&improved.length){improved.sort((a,b)=>comparePlans(a,b,bossFirst,target,option.arrivalMode==='boss'));best=improved[0];}
      }
      if(exhausted){incomplete=true;best.proposal.warnings=[...new Set([...best.proposal.warnings,'基地飞机组合比较超时，已保留此前方案，请重试'])];}
    }else if(valid(original)){
      incomplete=true;best.proposal.warnings=[...new Set([...best.proposal.warnings,'基地飞机组合比较超时，已保留此前方案，请重试'])];
    }
    // Only the winner pays for the display population. Use the same worker
    // and snapshot, even if the aircraft search ran out of comparison time.
    if(finalize&&best.assessment?.status==='estimated'){
      const reading=yield* assess({landBases:best.proposal.bases,...finalForecast});
      if(reading.status==='estimated')best.assessment=reading;
      else incomplete=true;
      if(reading.refinementTimedOut)incomplete=true;
    }
    if(incomplete||interrupted)best.incomplete=true;
    if(key&&!best.incomplete&&best.assessment?.status==='estimated'){if(cache.size>=8)cache.delete(cache.keys().next().value);cache.set(key,best);}
    return best;
  };
}
module.exports={createLandBaseCombatSelector,selectionKey};
