'use strict';
const {isCombatMode}=require('../domain/combat/sortie_goal');

// Assess exactly the candidate that choosing each recommendation would place
// in the workbench. Every iteration yields so a list of bounded simulations
// cannot monopolize the renderer; a changed snapshot cancels the batch.
const {assessCombat}=require('./combat_assessment');
const {COMPARISON,finalForecast}=require('../domain/combat/forecast_samples');
const {valid:validComparison,preservesRouting,improvesOrMatches}=require('./joint_fitting_comparison');
const {balancedHybridImprovement,preservesBranchOutcomes,preservesEnrouteParity}=require('./surface_air_comparison');
const plans=require('../domain/routes/route_plans');

// Review just one safer runner-up when the fleet-only winner usually
// fails to arrive. Never mix an evaluated dispatch with a fleet-only score.
async function reviewSupport(options,entries,choose,isCancelled){
  const {routeGroups}=require('./route_ranking');
  const {supportScore}=require('./land_base_combat_choice');
  const field=options.filter(o=>entries.has(o.key)&&!o.fallback&&o.arrivalMode==='boss'&&
    !o.questRank&&!o.questObjectiveKey&&!o.row.questPlan?.code&&isCombatMode(o.row.questPlan?.progress?.mode));
  if(field.length<2||options.some(o=>o.fallback&&o.row))return;
  const [a,...rest]=routeGroups(field,field[0].phase,'')[0].options;
  if(!(a.row.questPlan.arrivalRate<.5))return;
  const b=rest.find(o=>o.routeTarget===a.routeTarget&&o.row.questPlan.objectiveKey===a.row.questPlan.objectiveKey&&
    o.row.questPlan.arrivalRate>=.5);
  if(!b)return;
  const reviewed=[];
  for(const option of [a,b]){
    const entry=entries.get(option.key);
    if(isCancelled()||entry.landBaseProposal)return;
    const selected=await choose(option,entry.report);
    if(isCancelled()||selected?.incomplete||!selected?.proposal||selected.assessment?.status!=='estimated'||
      selected.assessment.refinementTimedOut)return;
    const probability=plans.optionPlanning(entry.report.route,option).chance.probability;
    const score=supportScore(selected.assessment,probability);
    if(score==null)return;
    reviewed.push({option,entry,selected,score});
  }
  return reviewed;
}

function createRouteCombatAssessor({merge,inspect,assess=assessCombat,
  yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0))}={}){
  if(typeof merge!=='function'||typeof inspect!=='function')throw new TypeError('Route assessor requires merge and inspect functions');
  return async function assessRouteChoices({store,service,slots,fleet,settings={},options,landBases,selectLandBaseCombat,refineLandBaseEquipment,onTiming,onPrepared,onResult,priorityKey,waitAfterPriority,awaitingDispatch=false,
    reviewBases,isCancelled=()=>false}){
    const outcomes=Object.create(null),inspections=new Map();
    const entries=new Map();
    const prepared=(option,entry)=>{entries.set(option.key,entry);onPrepared?.(option,entry);};
    const notify=async option=>{
      onResult?.(option,outcomes[option.key]);
      if(option.key===priorityKey&&waitAfterPriority&&!isCancelled())await waitAfterPriority();
    };
    const ordered=priorityKey?[...(options||[])].sort((a,b)=>Number(b?.key===priorityKey)-Number(a?.key===priorityKey)):options||[];
    // A selected route must still publish immediately and release other work
    // later. Only batch independent comparisons with a fixed proposal.
    const batch=!landBases&&!refineLandBaseEquipment&&ordered.length>1&&typeof service?.compareWorkbenchRoutes==='function';
    const batched=option=>batch&&option.key!==priorityKey;
    const pending=[],comparisons=[],identical=new Map();
    for(const option of ordered){
      if(isCancelled())return null;
      await yieldControl();
      if(isCancelled())return null;
      if(!option?.key)continue;
      if(!option.row?.scheme){
        // A bounded recommendation search not finding a candidate does not
        // prove that the route is physically impossible.
        outcomes[option.key]={status:option.status==='notFound'?'notFound':'unknown'};
        if(!batched(option))await notify(option);
        continue;
      }
      try{
        const started=onTiming?performance.now():0;
        let merged=merge(store,slots,option.row.scheme,{preservePositions:false});
        const phase=option.phase||settings.phase||'';
        const inspectionKey=JSON.stringify([phase,merged]);
        let report=inspections.get(inspectionKey);
        if(!report){
          report=inspect(service,store,merged,{...settings,fleet,phase});
          if(report.valid)inspections.set(inspectionKey,report);
        }
        const inspected=onTiming?performance.now():0;
        if(!report.valid){outcomes[option.key]={status:'unknown',reasons:report.error?[report.error]:[]};continue;}
        const taskProposal=option.row.questPlan?.proposal;
        const proposal=taskProposal||(typeof landBases==='function'?landBases(option,merged,report):landBases);
        // A fleet-only reading before dispatch can shortlist a route, but must
        // never masquerade as the selected fleet's final combat tier.
        const forecast=awaitingDispatch&&!proposal?{samples:COMPARISON}:finalForecast;
        const planned=onTiming?performance.now():0;
        if(batched(option)){
          // Two different guide keys can resolve to the exact same inspected
          // fleet, journeys and dispatch. Share only the numerical comparison;
          // preserve the original route objects, warnings and draft callbacks.
          const bases=proposal?.bases||proposal;
          const signature=option.nodes&&!option.fallback?JSON.stringify([inspectionKey,option.arrivalMode,option.questRank,option.bossSupport,option.routeSupport,option.tpReference,option.resourceGoal?.kind,option.training,option.saury,plans.optionPaths(option),bases,forecast.samples]):null;
          let index=signature===null?undefined:identical.get(signature);
          if(index===undefined){
            index=comparisons.length;
            if(signature!==null)identical.set(signature,index);
            const {row,combat,variants,...route}=option;
            comparisons.push({option:route,report,landBases:bases,...forecast});
          }
          pending.push({option,report,merged,proposal,index});
          onTiming?.([{name:'route.inspect',ms:inspected-started},{name:'route.base',ms:planned-inspected}]);
          continue;
        }
        if(selectLandBaseCombat&&proposal&&!taskProposal){
          const selected=await selectLandBaseCombat({store,report,option,proposal});
          outcomes[option.key]={...selected.assessment,landBaseProposal:selected.proposal};
        }else outcomes[option.key]=await assess({store,report,option,dirty:false,landBases:proposal?.bases||proposal,...forecast});
        if(taskProposal)outcomes[option.key]={...outcomes[option.key],landBaseProposal:taskProposal};
        if(isCancelled())return null;
        let chosen=outcomes[option.key].landBaseProposal||proposal;
        if(refineLandBaseEquipment&&!taskProposal&&outcomes[option.key]?.status!=='unknown'&&chosen?.bases?.some(base=>base.targets?.some(Boolean))){
          // One bounded feedback step: the fitted fleet can change where base
          // support is most valuable. A changed proposal is fitted once more,
          // so the published equipment always matches the published bases.
          for(let pass=0;pass<2;pass++){
            let refined;
            try{refined=await refineLandBaseEquipment({option,slots:merged,report,proposal:chosen});}
            catch(error){
              if(isCancelled())return null;
              const previous=outcomes[option.key],retained=previous?.landBaseProposal;
              if(!validComparison(previous)||!retained)throw error;
              outcomes[option.key]={...previous,landBaseProposal:{...retained,warnings:[...new Set([
                ...(retained.warnings||[]),'联合调装未完成，保留已核对的原配装'])]}};
              break;
            }
            if(isCancelled())return null;
            if(!refined)throw Error('联合配装未完成');
            if(!refined.report?.valid)throw Error(refined.report?.error||'联合配装核对失败');
            // Keep the already compared base plan if the fleet did not
            // change. Another full base search on the same fleet is only an
            // extra optimization pass, not a needed consistency check.
            if(report.scheme&&refined.report.scheme&&report.route&&refined.report.route&&
              JSON.stringify([report.scheme,report.route,report.metrics?.airPower])===
              JSON.stringify([refined.report.scheme,refined.report.route,refined.report.metrics?.airPower]))break;
            const reading=await assess({store,report:refined.report,option,dirty:false,landBases:chosen.bases});
            if(isCancelled())return null;
            // The previous fleet and its previous base proposal remain a
            // candidate. A missing or worse forecast cannot silently replace
            // them merely because the new outfit has a higher air tier.
            const airChanged=JSON.stringify(report.metrics?.airPower)!==JSON.stringify(refined.report.metrics?.airPower);
            if(!preservesRouting(report,refined.report,option,chosen.bases)||
              !preservesBranchOutcomes(outcomes[option.key],reading)||
              airChanged&&!preservesEnrouteParity(store,report,refined.report,option,chosen.bases)||
              !(improvesOrMatches(outcomes[option.key],reading)||balancedHybridImprovement({store,beforeReport:report,
                afterReport:refined.report,option,landBases:chosen.bases,before:outcomes[option.key],after:reading})))break;
            merged=refined.slots;report=refined.report;
            outcomes[option.key]={...reading,landBaseProposal:chosen};
            if(pass||!selectLandBaseCombat)break;
            const reviewed=await selectLandBaseCombat({store,report,option,proposal:chosen});
            if(isCancelled())return null;
            if(!reviewed.proposal?.bases?.some(base=>base.targets?.some(Boolean))||
              JSON.stringify(reviewed.proposal.bases)===JSON.stringify(chosen.bases))break;
            chosen=reviewed.proposal;
          }
        }
        if(isCancelled())return null;
        prepared(option,{slots:merged,report,combat:outcomes[option.key],
          landBaseProposal:outcomes[option.key].landBaseProposal||proposal});
        if(onTiming)onTiming([{name:'route.inspect',ms:inspected-started},{name:'route.base',ms:planned-inspected},
          {name:'route.combat',ms:performance.now()-planned}]);
      }catch(error){
        outcomes[option.key]={status:'unknown',reasons:[error?.message||'战况暂无法计算']};
      }finally{
        if(!batched(option))await notify(option);
      }
    }
    if(batch){
      if(isCancelled())return null;
      if(pending.length){
        const start=onTiming?performance.now():0;
        let results;
        try{
          results=await service.compareWorkbenchRoutes(store,comparisons,()=>!isCancelled());
        }catch(error){
          if(isCancelled())return null;
          // A failed group must not prevent the other routes from being assessed.
          results=[];
          for(const input of comparisons){
            if(isCancelled())return null;
            try{results.push(await assess({store,...input}));}
            catch(e){results.push({status:'unknown',reasons:[e.message||'战况暂无法计算']});}
          }
        }
        if(isCancelled())return null;
        onTiming?.([{name:'route.combat',ms:performance.now()-start}]);
        pending.forEach(({option,merged,report,proposal,index})=>{
          const combat=proposal?{...results[index],landBaseProposal:proposal}:results[index];
          outcomes[option.key]=combat;
          prepared(option,{slots:merged,report,combat,landBaseProposal:proposal});
        });
      }
      for(const option of ordered){
        if(isCancelled())return null;
        if(option?.key&&batched(option))await notify(option);
      }
    }
    if(awaitingDispatch&&!priorityKey&&reviewBases&&!isCancelled()){
      // A failed optional challenger must not invalidate the original shortlist.
      const reviewed=await reviewSupport(ordered,entries,reviewBases,isCancelled).catch(()=>null);
      if(reviewed&&!isCancelled())for(const {option,entry,selected,score} of reviewed){
        const combat={...selected.assessment,landBaseProposal:selected.proposal,supportScore:score};
        outcomes[option.key]=combat;
        prepared(option,{...entry,combat,landBaseProposal:selected.proposal});
      }
    }
    return isCancelled()?null:outcomes;
  };
}

const assessRouteChoices=(args,dependencies)=>createRouteCombatAssessor(dependencies)(args);
module.exports={createRouteCombatAssessor,assessRouteChoices};
