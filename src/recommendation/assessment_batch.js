'use strict';
const assessment=require('../application/combat_assessment');

// A single seed still needs the caller's original evaluator: combat includes
// threats, comparison does not. A series shares validation and preparation.
function runAssessmentBatch(store,{inputs,items}){
  const results=[];
  for(let i=0;i<items.length;){
    const [index,seed]=items[i++],{mode,...input}=inputs[index];
    if(mode==='series'){
      const seeds=[seed];
      while(i<items.length&&items[i][0]===index)seeds.push(items[i++][1]);
      const readings=assessment.assessVictorySeeds({store,...input},seeds,{comparison:true});
      if(readings.length!==seeds.length)throw Error('战况序列结果数量不符');
      results.push(...readings);
    }else{
      const simulate=mode==='combat'?assessment.assessCombat:mode==='comparison'?assessment.assessComparison:null;
      if(!simulate)throw Error('未知的战况比较方式');
      results.push(simulate({store,...input,seed}));
    }
  }
  return results;
}

function* assess(input,seeds){
  const readings=yield {kind:'assessment',args:{area:input.report.route.area},
    inputs:[{conditionalTarget:false,...input}],items:(seeds||[0]).map(seed=>[0,seed])};
  return seeds?readings:readings[0];
}

// Advance independent candidates only as far as their next dependency.
// Preserve input order even when some candidates skip a conditional wave.
function* assessmentWaves(generators,parallel=true){
  if(!parallel){
    const results=[];
    for(const generator of generators)results.push(yield* generator);
    return results;
  }
  const states=generators.map(generator=>({generator,step:generator.next()}));
  for(;;){
    const ready=states.filter(state=>!state.step.done);
    if(!ready.length)return states.map(state=>state.step.value);
    const inputs=[],items=[];
    for(const state of ready){
      const batch=state.step.value,offset=inputs.length;
      inputs.push(...batch.inputs);
      state.start=items.length;
      for(const [index,seed] of batch.items)items.push([offset+index,seed]);
    }
    const readings=yield {kind:'assessment',args:ready[0].step.value.args,inputs,items};
    if(readings.length!==items.length)throw Error('战况批次结果数量不符');
    for(const state of ready){
      const count=state.step.value.items.length;
      state.step=state.generator.next(readings.slice(state.start,state.start+count));
    }
  }
}

function runAssessments(store,generator){
  let step=generator.next();
  while(!step.done)step=generator.next(runAssessmentBatch(store,step.value));
  return step.value;
}
module.exports={assess,assessmentWaves,runAssessmentBatch,runAssessments};
