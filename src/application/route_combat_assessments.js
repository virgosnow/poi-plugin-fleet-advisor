'use strict';

// Assess exactly the candidate that choosing each recommendation would place
// in the workbench. Every iteration yields so a list of bounded simulations
// cannot monopolize the renderer; a changed snapshot cancels the batch.
const {assessCombat}=require('./combat_assessment');
const {valid:validComparison,preservesRouting,improvesOrMatches}=require('./joint_fitting_comparison');
const {balancedHybridImprovement,preservesBranchOutcomes,preservesEnrouteParity}=require('./surface_air_comparison');

async function refineBorderlineCombat(reading,input,assess){
  if(reading?.status==='estimated'&&reading.uncertain){
    try{
      const refined=await assess({...input,dirty:false,samples:64});
      if(refined?.status==='estimated')return refined;
    }catch(_error){/* Retain the completed first pass on a transient failure. */}
  }
  return reading;
}

function createRouteCombatAssessor({merge,inspect,assess=assessCombat,
  yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0))}={}){
  if(typeof merge!=='function'||typeof inspect!=='function')throw new TypeError('Route assessor requires merge and inspect functions');
  return async function assessRouteChoices({store,service,slots,fleet,settings={},options,landBases,selectLandBaseCombat,refineLandBaseEquipment,onTiming,onPrepared,onResult,priorityKey,waitAfterPriority,
    isCancelled=()=>false}){
    const outcomes=Object.create(null),inspections=new Map();
    const notify=async option=>{
      onResult?.(option,outcomes[option.key]);
      if(option.key===priorityKey&&waitAfterPriority&&!isCancelled())await waitAfterPriority();
    };
    const ordered=priorityKey?[...(options||[])].sort((a,b)=>Number(b?.key===priorityKey)-Number(a?.key===priorityKey)):options||[];
    for(const option of ordered){
      if(isCancelled())return null;
      await yieldControl();
      if(isCancelled())return null;
      if(!option?.key)continue;
      if(!option.row?.scheme){
        // A bounded recommendation search not finding a candidate does not
        // prove that the route is physically impossible.
        outcomes[option.key]={status:option.status==='notFound'?'notFound':'unknown'};
        await notify(option);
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
        const planned=onTiming?performance.now():0;
        if(selectLandBaseCombat&&proposal&&!taskProposal){
          const selected=await selectLandBaseCombat({store,report,option,proposal});
          outcomes[option.key]={...selected.assessment,landBaseProposal:selected.proposal};
        }else outcomes[option.key]=await assess({store,report,option,dirty:false,landBases:proposal?.bases||proposal});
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
        // Only final borderline verdicts receive a second, larger population;
        // preserve the original complete result if the bounded retry times out.
        if(outcomes[option.key]?.status==='estimated'&&outcomes[option.key].uncertain){
          await yieldControl();if(isCancelled())return null;
          const finalProposal=outcomes[option.key].landBaseProposal||proposal;
          const reading=await refineBorderlineCombat(outcomes[option.key],
            {store,report,option,landBases:finalProposal?.bases||finalProposal},assess);
          if(outcomes[option.key].landBaseProposal)outcomes[option.key]={...reading,landBaseProposal:finalProposal};
          else outcomes[option.key]=reading;
        }
        if(isCancelled())return null;
        onPrepared?.(option,{slots:merged,report,combat:outcomes[option.key],
          landBaseProposal:outcomes[option.key].landBaseProposal||proposal});
        if(onTiming)onTiming([{name:'route.inspect',ms:inspected-started},{name:'route.base',ms:planned-inspected},
          {name:'route.combat',ms:performance.now()-planned}]);
      }catch(error){
        outcomes[option.key]={status:'unknown',reasons:[error?.message||'战况暂无法计算']};
      }finally{
        await notify(option);
      }
    }
    return isCancelled()?null:outcomes;
  };
}

const assessRouteChoices=(args,dependencies)=>createRouteCombatAssessor(dependencies)(args);
module.exports={createRouteCombatAssessor,assessRouteChoices,refineBorderlineCombat};
