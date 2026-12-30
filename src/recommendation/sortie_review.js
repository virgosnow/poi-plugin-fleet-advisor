'use strict';
const {assessCombat}=require('../application/combat_assessment');
const {COMPARISON}=require('../domain/combat/forecast_samples');

// Bounded comparison for destinations without a Boss tournament. Share
// readings only within this search, including the final post-refit check.
function createReview(store,landBases){
  const cache=new Map();
  function measure(row,option){
    const {scheme,route}=row;
    const key=JSON.stringify([option.key,scheme]);
    if(!cache.has(key)){
      const report={valid:true,scheme,route,metrics:{airPower:route.airControl?.fleetAirPower}};
      const result=assessCombat({store,report,option,landBases,bossSupport:false,samples:COMPARISON,timeBudgetMs:1200});
      cache.set(key,result.sortieScore??null);
    }
    return cache.get(key);
  }
  function choose(rows,option,scores){
    if(rows.length<2)return rows[0];
    // Keep the established air constraint and include alternatives that
    // would be crowded out by near-identical outfits of the first fleet.
    const eligible=rows.filter(r=>scores(r).airRankingTier>=scores(rows[0]).airRankingTier);
    const best=metric=>eligible.reduce((a,b)=>metric(scores(b))>metric(scores(a))?b:a,rows[0]);
    const field=[rows[0],best(s=>-s.sortieCostProxy),best(s=>s.strengthProxy),...eligible];
    const seen=new Set();
    let winner=rows[0],score=measure(winner,option);
    if(!score)return winner;
    for(const row of field){
      const key=JSON.stringify(row.scheme);
      if(seen.has(key))continue;
      seen.add(key);
      const trial=measure(row,option);
      if(trial&&trial.value>score.value){winner=row;score=trial;}
      if(seen.size===6)break;
    }
    return winner;
  }
  return {measure,choose};
}
module.exports={createReview};
