'use strict';
const assessment=require('../application/combat_assessment');
// Advance each route by one complete review at a time. An ASW winner can
// change the smoke/strike fit, so never speculate past a route's own yield.
function* reviewRoutes(store,steps){
  const states=steps.map(iterator=>({iterator,step:iterator.next()}));
  for(;;){
    const ready=states.filter(s=>!s.step.done);
    if(!ready.length)return states.map(s=>s.step.value);
    if(ready.length===1&&!ready[0].step.value.grouped){
      const [state]=ready;
      state.step=state.iterator.next(yield state.step.value);
      continue;
    }
    const pending=[],answers=[];
    // Register the owning table before workers produce their deltas. Reuse
    // only an exact full series after the usual profile and allocation checks.
    const cache=assessment.simulationCache(store,'combatComparison',512);
    const jobs=ready.flatMap(({step:{value}})=>value.grouped?value.items:[value]);
    for(const [i,job] of jobs.entries()){
      if(cache?.table.entries.size){
        const saved=assessment.assessVictorySeeds({store,...job.input},job.items,
          {comparison:true,collectHitSources:false,cacheOnly:true});
        if(saved.length===job.items.length){answers[i]=saved;continue;}
      }
      pending.push(job);
    }
    const values=pending.length?yield {kind:'assessment',grouped:true,args:pending[0].args,items:pending}:[];
    let next=0;
    const ordered=jobs.map((_,i)=>answers[i]??values[next++]);
    let offset=0;
    for(const state of ready){
      const {grouped,items}=state.step.value;
      const result=grouped?ordered.slice(offset,offset+items.length):ordered[offset];
      offset+=grouped?items.length:1;
      state.step=state.iterator.next(result);
    }
  }
}
function runAssessmentBatch(store,{input,items,grouped,screen}){
  if(grouped)return items.map(job=>runAssessmentBatch(store,job));
  if(screen)return [assessment.assessComparison({store,...input})];
  return assessment.assessVictorySeeds({store,...input},items,{comparison:true,collectHitSources:false});
}
module.exports={reviewRoutes,runAssessmentBatch};
