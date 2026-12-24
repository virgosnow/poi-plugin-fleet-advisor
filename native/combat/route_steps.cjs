'use strict';
const {advanceMorale}=require('../../src/domain/combat/route_morale');
const {selectStep}=require('./route_reference.cjs');
const {routeMetrics}=require('./route_metrics.cjs');
const {runArrivals}=require('./arrival.cjs');

// Fallback for advanced journeys beyond the whole-route frame budget. Share
// static battle tables, not arrival HP, morale or aircraft. Keep original
// indices, including holes left by earlier retreats.
async function advancedSeries(context,seeds,size,{acquire,stats,signal,compiler,maxGroups=Infinity}){
  const {fleet,steps,path,terminalExit}=context;
  if(fleet.some(s=>!Number.isInteger(s.condition)||!Number.isInteger(s.initialHp)))return null;
  for(const step of steps)for(const {prep} of [step,...step.alternatives]){
    if(prep.allies.length!==fleet.length||prep.allies.some((s,i)=>s.id!==fleet[i].id||s.hp!==fleet[i].hp))return null;
  }
  const journeys=Array.from({length:size*seeds.length},()=>({steps:[],hp:fleet.map(s=>s.initialHp),
    conditions:fleet.map(s=>s.condition),cost:null,used:false,counts:{},done:false,
    completed:true,stoppedBeforeTarget:false,reachedTarget:false}));
  for(const [k,step] of steps.entries()){
    const groups=new Map();
    for(const [i,state] of journeys.entries()){
      if(state.done)continue;
      const choice=selectStep(step,seeds[Math.floor(i/size)],i%size);
      const prep=(choice.variant?step.alternatives[choice.variant-1]:step).prep;
      const ammoByShip=state.cost?.map(cost=>Math.min(1,Math.max(0,step.ammo-cost)*2))??null;
      const key=JSON.stringify([choice.variant,choice.engagement,choice.smokeLevel,ammoByShip]);
      if(!groups.has(key)){
        const options={ammo:Math.min(1,step.ammo*2),ammoByShip,fuel:step.supplyBefore.fuel,
          fuelByShip:step.fuelByShip,engagement:choice.engagement,smokeLevel:choice.smokeLevel};
        const prepared=prep.landBase?{...prep,landBase:{...prep.landBase,routeCounts:true}}:prep;
        groups.set(key,{prep:prepared,options,rows:[]});
      }
      groups.get(key).rows.push({state,choice});
    }
    // Bound the number of independent parameter compilations. A route with
    // too many distinct arrivals is recomputed in full by the JS worker pool.
    if(groups.size>maxGroups)throw Object.assign(Error('Arrival state budget'),{unsupported:'arrivalBudget'});
    for(const {prep,options,rows} of groups.values()){
      signal?.throwIfAborted();
      const begin=performance.now();
      const runner=acquire(),results=await runArrivals(runner,prep,options,rows,compiler,signal);
      if(!results||results.length!==rows.length)return null;
      if(runner.lastTransfer){
        stats.sentBytes=(stats.sentBytes??0)+runner.lastTransfer.sent;
        stats.receivedBytes=(stats.receivedBytes??0)+runner.lastTransfer.received;
      }
      stats.frames++;stats.exchangeMs+=performance.now()-begin;
      for(const [i,{state,choice}] of rows.entries()){
        const {result,baseCounts:after}=results[i];
        if(result.status!=='estimated'||result.ownHp.some((hp,j)=>hp>state.hp[j])||
          result.enemyHp.some((hp,j)=>hp>prep.foes[j].hp))return null;
        state.steps.push({id:step.id,...choice,initialHp:state.hp,conditions:state.conditions,
          ammoByShip:options.ammoByShip,result,baseCounts:{...after}});
        state.counts=after;state.used=result.specialUsed;
        if(result.specialAmmoCost)state.cost=result.specialAmmoCost;
        if(step.target&&step.id===path.at(-1)&&!result.stopped)state.reachedTarget=true;
        if(result.severe){
          const hp=result.ownHp;
          const escort=step.id===terminalExit&&k===steps.length-1&&!result.stopped&&hp[0]*4>fleet[0].hp&&hp.every(v=>v>0);
          state.done=true;state.completed=state.reachedTarget||escort;state.stoppedBeforeTarget=!state.completed;
        }else if(k+1<steps.length)state.conditions=advanceMorale(state.conditions,prep,state.hp,result);
        state.hp=result.ownHp;
      }
    }
  }
  const probe=journeys.slice(0,64).map(({steps,completed,stoppedBeforeTarget,reachedTarget})=>
    ({steps,completed,stoppedBeforeTarget,reachedTarget}));
  return {probe,metrics:seeds.map((_,i)=>routeMetrics(context,journeys.slice(i*size,(i+1)*size)))};
}
module.exports={advancedSeries};
