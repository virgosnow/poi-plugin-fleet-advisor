'use strict';
const {simulationCache}=require('../application/combat_assessment');
const land=require('./land_base');
const victorySettings=Object.freeze({samples:64,timeBudgetMs:2500});

// Adaptive policies and competing members of a guide group use their own
// seed sequences. Keep the ordered readings, never a winning route or rank.
function* measureProbe(store,kind,args,inputs,seeds){
  const cache=simulationCache(store,'routeProbe',1024);
  const pending=[],items=[],series=[];
  for(const [i,input] of inputs.entries()){
    const {report,option,basis,goal,landBases}=input;
    const key=cache?.key(report.scheme,landBases,
      [kind,args,report.route,report.metrics,option,basis,goal,victorySettings,seeds,!!input.pairedSupport,!!input.routeSupport],report.route.area);
    const saved=cache?.table.lookup(key);
    if(saved?.length===seeds.length&&report.valid&&
      (!landBases?.some(b=>b.targets?.some(Boolean))||
       land.validatePlan(store,{area:report.route.area,bases:landBases,scheme:report.scheme}).valid)){
      series[i]=saved;continue;
    }
    const index=pending.length;
    pending.push({input,i,key});
    for(const seed of seeds)items.push([index,seed]);
  }
  if(items.length){
    const readings=yield {kind,args,inputs:pending.map(p=>p.input),items};
    if(readings?.length!==items.length)return [];
    for(const [index,{input,i,key}] of pending.entries()){
      const batch=series[i]=readings.slice(index*seeds.length,(index+1)*seeds.length);
      if(cache&&batch.every(r=>Number.isFinite(r?.wins)&&Number.isFinite(r.arrivals)&&
        r.wins>=0&&r.wins<=r.arrivals&&r.arrivals<=victorySettings.samples*input.basis.probability+1e-8&&
        !r.unmatched&&!r.incomplete&&(!input.pairedSupport||!r.arrivals||
          r.progress?.supportedS!=null&&r.progress.supportedKills!=null)))cache.table.put(key,batch);
    }
  }
  return series.flat();
}
module.exports={victorySettings,measureProbe};
