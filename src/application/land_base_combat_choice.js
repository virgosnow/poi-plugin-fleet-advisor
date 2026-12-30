'use strict';
const combatAssessment=require('./combat_assessment');
const {finalForecast}=require('../domain/combat/forecast_samples');
const landBaseRecommendation=require('../recommendation/land_base');
const baseEconomy=require('../recommendation/land_base_economy');
const routePlans=require('../domain/routes/route_plans');
const snapshots=require('./snapshots');
const crypto=require('node:crypto');
const {outcomes}=require('./joint_fitting_comparison');
const {sortBases}=require('../recommendation/land_base_order');
const {forecastSummary,balancedScore}=require('../domain/combat/sortie_summary');
const {gaugeGoal}=require('../domain/combat/sortie_goal');
function supportScore(reading,probability){
  if(reading?.sortieScore?.cost!=null)return reading.sortieScore.value;
  const summary=forecastSummary(reading?.diagnostics,probability);
  return summary?.arrival!=null&&summary.cost!=null&&summary.reached&&summary.bossS!=null?
    balancedScore(summary.arrival,summary.bossS,summary.cost):null;
}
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
// Use the common score first. Retain combat diagnostics for ties and missing scores.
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
  const score=Number.isFinite(a.score)&&Number.isFinite(b.score)?b.score-a.score:0;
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
  return score||conditional||conditionalDamage||flagship||primary||secondary||damageTie||(bossFirst?bossWaves(b)-bossWaves(a):0)||
    (worstA!==null&&worstB!==null?worstA-worstB:0);
}
function preferCheaper(store,area,reference,plans,bossFirst){
  const original=outcomes(reference.assessment);if(!original||original.sVictory<=0)return reference;
  let best=reference;
  for(const candidate of plans){
    const next=outcomes(candidate.assessment);if(!next||next.key!==original.key||
      candidate.assessment.diagnostics.journeys.samples!==reference.assessment.diagnostics.journeys.samples||
      !baseEconomy.closeRates(original.sVictory,next.sVictory)||!baseEconomy.closeRates(original.arrivals,next.arrivals))continue;
    if(Number.isFinite(reference.score)&&(!Number.isFinite(candidate.score)||candidate.score<reference.score))continue;
    if(bossFirst&&Number.isFinite(original.flagshipSunk)&&
      (!Number.isFinite(next.flagshipSunk)||!baseEconomy.closeRates(original.flagshipSunk,next.flagshipSunk)))continue;
    if(reference.conditionalFlagship&&(!candidate.conditionalFlagship||
      !baseEconomy.closeRates(reference.conditionalFlagship.sunk,candidate.conditionalFlagship.sunk)||
      Number.isFinite(reference.conditionalFlagship.damage)&&(!Number.isFinite(candidate.conditionalFlagship.damage)||
        candidate.conditionalFlagship.damage+0.02<reference.conditionalFlagship.damage)))continue;
    if(baseEconomy.cheaper(store,area,candidate.proposal.bases,best.proposal.bases))best=candidate;
  }
  return best;
}
// Choosing aircraft can depend on stock outside the selected fleet. Include
// the whole business snapshot and every route and proposal input in this key.
function selectionKey({store,report,option,proposal}){
  try{
    return crypto.createHash('sha256').update(JSON.stringify([snapshots.businessState(store),report.valid,report.scheme,
      report.route,report.metrics?.airPower,option.key,option.phase,option.arrivalMode,option.fallback,option.questObjectiveKey,option.questRank,option.tpReference,option.resourceGoal?.kind,option.saury,option.training,option.row?.questPlan?.code,
      option.strategy?.paths||option.paths||option.nodes,option.adaptivePlan,proposal])).digest('hex');
  }catch(_){return null;}
}
function createLandBaseCombatSelector({assess:simulate=combatAssessment.assessCombat,finalize=false,
  prioritize=(...args)=>landBaseRecommendation.prioritizeTargets(...args),
  aircraft=(store,args)=>landBaseRecommendation.aircraftAlternatives(store,{...args,screen:true}),
  paths=routePlans,now=()=>performance.now(),budgetMs=5000}={}){
  const cache=new Map();
  return function select({store,report,option,proposal}){
    const useTemplates=proposal?.autoFit===true;
    const draft=Array.isArray(proposal)?proposal:proposal?.bases;
    const routeNodes=useTemplates||draft?.some(b=>b.targets?.some(Boolean))?
      paths.orderedPathNodes(paths.fleetPaths(report.route,option)):[];
    if(useTemplates)proposal=landBaseRecommendation.recommendLandBases(store,{
      area:report.route.area,routeNodes,scheme:report.scheme,bases:proposal.bases,useTemplates});
    let interrupted=false;
    const assess=input=>{
      const result=simulate(input);
      if(result?.reasonCode==='timeBudgetExceeded')interrupted=true;
      return result;
    };
    let bases=sortBases(store,Array.isArray(proposal)?proposal:proposal?.bases);
    const warnings=Array.isArray(proposal?.warnings)?proposal.warnings:[];
    if(!Array.isArray(bases)||!bases.some(base=>base.targets?.some(Boolean))){
      return {assessment:assess({store,report,option,dirty:false,landBases:bases,...(finalize?finalForecast:{})}),
        proposal:{bases,warnings},...(useTemplates?{fitStatus:proposal.status}:{})};
    }
    bases=landBaseRecommendation.improveSurfacePatrols(store,{area:report.route?.area,routeNodes,bases,scheme:report.scheme});
    const key=selectionKey({store,report,option,proposal:useTemplates?{...proposal,autoFit:true}:proposal}),cacheVersion=key;
    if(key&&cache.has(key))return cache.get(key);
    const started=now(),original=assess({store,report,option,dirty:false,landBases:bases,cacheVersion,bypassCache:!key});
    let best={assessment:original,proposal:{bases,warnings}},incomplete=false;
    if(valid(original)&&now()-started<budgetMs){
      const nodes=routeNodes;
      const target=original.diagnostics.target.id;
      const finalBoss=report.route?.encounterStage==='final'&&option.arrivalMode==='boss'&&report.route.targetNodes?.includes(target);
      const task=option.questRank;
      const bossFirst=!task&&(finalBoss||option.arrivalMode==='boss'&&gaugeGoal(report.route,target)==='kill'||
        report.route?.area==='7-4'&&target==='P'&&report.route.encounterStage!=='after');
      const ordinary=option.arrivalMode==='boss'||!!task||!!option.resource||!!option.training||!!option.saury;
      const probability=ordinary?paths.optionPlanning?.(report.route,option)?.chance?.probability??report.route.probability:undefined;
      const score=assessment=>{
        if(!ordinary)return null;
        return assessment.sortieScore?.value??require('../domain/combat/sortie_score')
          .scoreForecast(store,report,option,assessment.diagnostics,probability)?.value??null;
      };
      best.score=score(original);
      const conditionalFlagship=candidate=>{
        const reference=assess({store,report,option,dirty:false,landBases:candidate,cacheVersion,bypassCache:!key,conditionalTarget:true});
        const value=outcomes(reference),damage=reference?.diagnostics?.target?.flagshipDamage;
        return value&&value.targetVisits>0&&Number.isFinite(value.flagshipSunk)?{sunk:value.flagshipSunk,
          damage:Number.isFinite(damage)&&damage>=0&&damage<=1?damage:null}:null;
      };
      if(bossFirst&&insufficientFlagshipEvidence(original)){
        best.conditionalFlagship=conditionalFlagship(bases);
        if(best.conditionalFlagship)best.proposal.warnings=[...new Set([...warnings,conditionalNote])];
      }
      const emergency=!bossFirst&&best.score==null&&original.balance?.rank===0&&!hasForwardSupport(bases,target);
      const tuned=prioritize(store,{area:report.route?.area,routeNodes:nodes,bases,scheme:report.scheme,diagnostics:original.diagnostics,useTemplates});
      const targetPlans=tuned?.changed?[tuned.bases,...(tuned.alternatives||[])].map(candidate=>sortBases(store,candidate)):[];
      const options={area:report.route?.area,routeNodes:nodes,scheme:report.scheme,useTemplates};
      const existing=baseEconomy.existingDispatches(store,options.area,bases)
        .filter(candidate=>landBaseRecommendation.validatePlan(store,{...options,bases:candidate}).valid);
      // Installed and reciprocal-swap alternatives already compete with
      // templates. Do not expand each one into another full stock search.
      const concentrated=useTemplates?[]:[bases,...existing].flatMap(candidate=>
        landBaseRecommendation.existingAircraftCandidates(store,{...options,bases:candidate}));
      const active=bases.filter(base=>base.targets?.some(Boolean));
      if(bossFirst&&active.length===1&&!active[0].targetsLocked&&active[0].targets.includes(target)&&
        active[0].targets.slice(0,2).some(id=>id!==target)){
        const concentrated=bases.map(base=>base===active[0]?{...base,targets:[target,target]}:base);
        if(landBaseRecommendation.validatePlan(store,{...options,bases:concentrated}).valid)targetPlans.unshift(concentrated);
      }
      if(finalBoss||ordinary||task==='S'||task==='A'){
        // Include a concentrated strike even when the initial template splits waves.
        // Validate range and inventory; a manual assignment stays in place.
        const concentrated=bases.map(base=>active.includes(base)&&!base.targetsLocked?{...base,targets:[target,target]}:base);
        if(concentrated.some((base,i)=>base!==bases[i]&&bases[i].targets.some(node=>node!==target))&&
          landBaseRecommendation.validatePlan(store,{...options,bases:concentrated}).valid)targetPlans.unshift(concentrated);
      }
      const tunedAircraft=tuned?.changed?aircraft(store,{...options,bases:tuned.bases}):[];
      const originalAircraft=aircraft(store,{...options,bases});
      let alternatives=[...existing.map(candidate=>({candidate,preserveExisting:true,warnings:baseEconomy.warningsFor(candidate,warnings)})),
        ...concentrated.map(candidate=>({candidate,preserveExisting:true,warnings:baseEconomy.warningsFor(candidate,warnings)})),
        ...targetPlans.slice(0,3).map(candidate=>({candidate,warnings:tuned?.warnings||[]})),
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
      for(const {candidate:rawCandidate,warnings:candidateWarnings,preserveExisting} of alternatives){
        const candidate=preserveExisting?rawCandidate:landBaseRecommendation.improveSurfacePatrols(store,{...options,bases:rawCandidate});
        if(exhausted&&(!emergency||fallback))break;
        if(emergency&&!hasForwardSupport(candidate,original.diagnostics.target.id))continue;
        const candidateKey=JSON.stringify(candidate);if(seen.has(candidateKey))continue;seen.add(candidateKey);
        const reading=assess({store,report,option,dirty:false,landBases:candidate,cacheVersion,bypassCache:!key});
        if(now()-started>=budgetMs)exhausted=true;
        if(emergency&&!fallback)fallback={assessment:reading,proposal:{bases:candidate,warnings:[...new Set([...warnings,...candidateWarnings,
          '战况压倒性劣势，优先尝试基地航空队支援道中；战况仅为有限场景参考'])]}};
        if(exhausted&&!emergency)break;
        if(!valid(reading))continue;
        const a=original.diagnostics,b=reading.diagnostics;
        if(a.journeys.samples!==b.journeys.samples||a.target.id!==b.target.id)continue;
        const before=outcomes(original),after=outcomes(reading);
        if(!before||!after||before.key!==after.key)continue;
        // These are matched sampled scenarios, not real win probabilities.
        const worstBefore=worstEnroute(original),worstAfter=worstEnroute(reading);
        const sameOutcome=Math.abs(after.arrivals-before.arrivals)<1e-9&&Math.abs(after.sVictory-before.sVictory)<1e-9;
        const improvesWorst=sameOutcome&&worstBefore!==null&&worstAfter!==null&&worstAfter<worstBefore;
        const candidatePlan={assessment:reading,proposal:{bases:candidate},score:score(reading)};
        if(bossFirst&&insufficientFlagshipEvidence(reading)&&insufficientFlagshipEvidence(original))
          candidatePlan.conditionalFlagship=conditionalFlagship(candidate);
        const improves=comparePlans(candidatePlan,best,bossFirst,target,option.arrivalMode==='boss')<0;
        const economical=!emergency&&preferCheaper(store,options.area,best,[candidatePlan],bossFirst)===candidatePlan;
        if(!emergency&&!improves&&!economical)continue;
        all.push({...candidatePlan,proposal:{bases:candidate,warnings:[...new Set([...(preserveExisting?candidateWarnings:[...warnings,...candidateWarnings]),
          ...(candidatePlan.conditionalFlagship?[conditionalNote]:[]),
          ...(emergency?['战况压倒性劣势，优先尝试基地航空队支援道中；战况仅为有限场景参考']:
            improvesWorst?['两种方案的通关参考接近，按道中风险场景择优；样本有限，不保证实战改善']:[])])]}});
      }
      // An incomplete comparison cannot identify the best candidate fairly.
      if((!exhausted||emergency)&&all.length){
        all.push(best);all.sort((a,b)=>comparePlans(a,b,bossFirst,target,option.arrivalMode==='boss'));
        best=emergency?all[0]:preferCheaper(store,options.area,all[0],all.slice(1),bossFirst);
      }
      else if(emergency&&fallback)best=fallback;
      else if(emergency)best.proposal.warnings=[...new Set([...warnings,'战况压倒性劣势，但未找到可确认的道中支援方案，请检查飞机航程和手动锁定'])];
      // Refit once more against the chosen plan so both the forward and Boss
      // teams can improve. Rebuild inventory each time; the second fit must
      // not borrow a plane already selected by the first one.
      if(!exhausted&&best.proposal.bases!==bases&&valid(best.assessment)&&(!useTemplates||active.length>1)){
        const baseline=best,reference=outcomes(baseline.assessment),improved=[];
        const second=aircraft(store,{...options,bases:baseline.proposal.bases});
        for(const rawCandidate of second.slice(0,16)){
          const candidate=landBaseRecommendation.improveSurfacePatrols(store,{...options,bases:rawCandidate});
          if(now()-started>=budgetMs){exhausted=true;break;}
          if(emergency&&!hasForwardSupport(candidate,original.diagnostics.target.id))continue;
          const candidateKey=JSON.stringify(candidate);if(seen.has(candidateKey))continue;seen.add(candidateKey);
          const reading=assess({store,report,option,dirty:false,landBases:candidate,cacheVersion,bypassCache:!key});
          if(now()-started>=budgetMs){exhausted=true;break;}
          if(!valid(reading)||reading.diagnostics.journeys.samples!==baseline.assessment.diagnostics.journeys.samples||
            reading.diagnostics.target.id!==baseline.assessment.diagnostics.target.id)continue;
          const after=outcomes(reading);if(!reference||!after||reference.key!==after.key)continue;
          const candidatePlan={assessment:reading,proposal:{bases:candidate},score:score(reading)};
          if(bossFirst&&insufficientFlagshipEvidence(reading)&&insufficientFlagshipEvidence(baseline.assessment))candidatePlan.conditionalFlagship=conditionalFlagship(candidate);
          if(comparePlans(candidatePlan,baseline,bossFirst,target,option.arrivalMode==='boss')<0)
            improved.push({...candidatePlan,proposal:{bases:candidate,warnings:[...new Set([...baseline.proposal.warnings,
              '基地飞机组合按有限战况场景比较'])]}});
        }
        if(!exhausted&&improved.length){
          improved.sort((a,b)=>comparePlans(a,b,bossFirst,target,option.arrivalMode==='boss'));
          best=preferCheaper(store,options.area,improved[0],[baseline,...improved.slice(1)],bossFirst);
        }
      }
      if(exhausted){incomplete=true;best.proposal.warnings=[...new Set([...best.proposal.warnings,'基地飞机组合比较超时，已保留此前方案，请重试'])];}
    }else if(valid(original)){
      incomplete=true;best.proposal.warnings=[...new Set([...best.proposal.warnings,'基地飞机组合比较超时，已保留此前方案，请重试'])];
    }
    // Only the winner pays for the display population. Use the same worker
    // and snapshot, even if the aircraft search ran out of comparison time.
    if(finalize&&best.assessment?.status==='estimated'){
      const reading=assess({store,report,option,landBases:best.proposal.bases,...finalForecast});
      if(reading.status==='estimated')best.assessment=reading;
      else incomplete=true;
      if(reading.refinementTimedOut)incomplete=true;
    }
    delete best.score;
    if(useTemplates)best.fitStatus=proposal.status;
    if(incomplete||interrupted)best.incomplete=true;
    if(key&&!best.incomplete&&best.assessment?.status==='estimated'){if(cache.size>=8)cache.delete(cache.keys().next().value);cache.set(key,best);}
    return best;
  };
}
module.exports={createLandBaseCombatSelector,selectionKey,supportScore};
