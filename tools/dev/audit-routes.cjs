'use strict';
// Development-only paired search. Never persist a store, schemes or instance IDs.
const {maps}=require('../../data/normal_route_guides.json');
const plans=require('../../src/domain/routes/route_plans');
const {recommendNormalFleetParallel}=require('../../src/recommendation/normal');
const {RecommendationPool}=require('../../src/infrastructure/workers/recommendation_pool');
const {betterResult}=require('../../src/recommendation/route_groups');
const victory=require('../../src/recommendation/boss_victory');
const progress=require('../../src/recommendation/boss_progress');
const {branchProbabilities}=require('../../src/recommendation/boss_economy');
const {pathCost}=require('../../src/recommendation/resource_routes');
const {sourceBases}=require('../../src/recommendation/land_base');
const {businessState}=require('../../src/application/snapshots');
const {reserveLandBaseEquipment}=require('../../src/application/fleet_advisor_service');
const {normalize,planningStore}=require('../../src/config/recommendation_filters');

const seeds=victory.victorySeeds(1024+64).slice(1024);
const stages=Object.keys(maps).filter(key=>maps[key].target==='boss');

function coverage(curated,row,paths){
  const samePath=curated.filter(o=>paths.length&&paths.every(nodes=>
    plans.optionPaths(o).some(p=>p.join('>')===nodes.join('>'))));
  const matches=samePath.filter(o=>plans.fleetRequirementAssessment(row.route,o).eligible&&
    (!o.strategy||plans.strategyAssessment(row.route,o).eligible));
  return {kind:matches.length?'covered':samePath.length?'composition':'path',guides:matches.map(o=>o.key)};
}

function reviewInput(bundle){
  const row=bundle.recommendations[0];
  if(!row)return null;
  const option=bundle.routeResults.find(o=>o.key===row.routeKey);
  const {route,scheme}=row,goal=victory.objective([],route.area,route.phase,row.selectedPath.at(-1));
  const basis=option&&victory.routeBasis(row,option,goal.destination);
  if(!basis)return null;
  if(basis.paths.length>1&&!basis.probabilities){
    basis.probabilities=branchProbabilities(route,option,basis);
    if(!basis.probabilities)return null;
  }
  return {option,basis,goal,report:{valid:true,scheme,route,metrics:{airPower:route.airControl?.fleetAirPower}}};
}

function summarize(readings,mode){
  if(readings.length!==seeds.length||readings.some(r=>!r||r.unmatched||r.incomplete&&!r.combinedS||
    !Number.isFinite(r.wins)||!Number.isFinite(r.arrivals)))return null;
  const totals=progress.extend({},readings,mode);
  if(!totals)return null;
  const p=progress.rates({progress:totals,batches:seeds.length});
  if(!Number.isFinite(p.arrivals)||mode==='kill'&&!Number.isFinite(p.kills))return null;
  const samples=seeds.length*64,rate=field=>readings.reduce((n,r)=>n+r[field],0)/samples;
  const winRate=rate('wins');
  return {samples,arrivalRate:rate('arrivals'),winRate,progress:p,score:progress.value(p,winRate)};
}

function describe(store,row,input){
  if(!row)return null;
  const summary={key:row.routeKey,path:row.selectedPath,types:row.route.ships.map(s=>s.stype)};
  if(!input)return summary;
  // Full journey cost conditional on the selected branches, before retreats.
  const {paths,probability,probabilities}=input.basis;
  const costs=paths.map(nodes=>pathCost(store,row.scheme,row.route.area,nodes));
  const mean=field=>costs.every(c=>Number.isFinite(c[field]))?costs.reduce((sum,c,i)=>
    sum+c[field]*(paths.length===1?1:probabilities[paths[i].join('>')]/probability),0):null;
  return {...summary,paths,probability,fuel:mean('fuel'),ammo:mean('ammo')};
}

async function audit(input,key){
  if(!stages.includes(key))throw Error('Unknown Boss stage '+key);
  const area=key.split(':')[0],phase=maps[key].phase||undefined;
  const automaticFilters=normalize(input.filters).normal;
  const snapshot=businessState(input.store),landBases=sourceBases(snapshot,area);
  const ids=landBases.flatMap(b=>b.slots.map(s=>s.itemId).filter(id=>id>0));
  const store=reserveLandBaseEquipment(planningStore(snapshot,automaticFilters),ids);
  const args={area,target:'boss',phase,fleet:1,airGoal:'superiority',automaticFilters,
    fixedShipIds:[],excludedShipIds:[],heldSlots:[],...(landBases.length?{landBases,landBaseEquipmentIds:ids}:{})};
  const pool=new RecommendationPool(store),run=(batch,local)=>pool.run(batch,local);
  try{
    const {primary,rescue,curated,needed,pendingDispatch}=await recommendNormalFleetParallel(
      store,args,run,undefined,undefined,passes=>passes);
    if(!primary||!rescue)throw Error('Missing search pass for '+key);
    const best=primary.recommendations[0],alt=rescue.recommendations[0];
    const inputs=[primary,rescue].map(reviewInput);
    const result={key,needed,pendingDispatch,preset:describe(store,best,inputs[0]),adaptive:describe(store,alt,inputs[1])};
    if(!best||!alt)return {...result,status:!best?'noPreset':'noAdaptive'};
    if(!inputs.every(Boolean)||inputs[0].goal.destination!==inputs[1].goal.destination)
      return {...result,status:'unverified'};
    result.coverage=coverage(curated,alt,inputs[1].basis.paths);
    result.initialWin=best.questPlan&&alt.questPlan&&best.questPlan.objectiveKey===alt.questPlan.objectiveKey?
      betterResult(alt,best):null;
    const hulls=row=>row.scheme.ships.map(s=>s.id);
    const left=hulls(best),right=hulls(alt);
    result.sameHulls=left.length===right.length&&left.every(id=>right.includes(id));
    result.sameOrder=result.sameHulls&&left.every((id,i)=>id===right[i]);
    // Review both sides even if one had no initial reading or lost the pilot.
    const batch={kind:'boss-final',args:{area,phase},inputs,items:inputs.flatMap((_,i)=>seeds.map(s=>[i,s]))};
    const rows=await run(batch,()=>victory.runVictoryBatch(store,batch));
    const [a,b]=inputs.map(({report,goal},i)=>summarize(rows.slice(i*seeds.length,(i+1)*seeds.length),
      progress.mode(report.route,goal)));
    if(!a||!b||a.progress.mode!==b.progress.mode)return {...result,status:'incomplete'};
    result.preset.review=a;result.adaptive.review=b;
    const deltaPoints=100*(b.score-a.score);
    return {...result,deltaPoints,status:deltaPoints>=2?'review':'ok'};
  }finally{await pool.dispose();}
}

// Explicit opt-in. The local poi main window is released before search begins.
async function capture(){
  const {listTargets,mainTarget,connect}=require('./poi-hot-reload.cjs');
  const client=await connect(mainTarget(await listTargets(9222)));
  try{
    return await client.evaluate(`(()=>{
      const app=window[Symbol.for('poi-plugin-fleet-advisor.lifecycle.v1')];
      if(!app?.session.identity())throw Error('Unverified poi session');
      const svc=app.service,{info:i,const:m,selectorTables,airbaseSync}=svc.getStore();
      return {filters:svc.getRecommendationFilters(),store:{selectorTables,airbaseSync,
        info:{basic:{api_level:i.basic.api_level},ships:i.ships,equips:i.equips,repairs:i.repairs,
          fleets:i.fleets.map(({api_mission,api_ship})=>({api_mission,api_ship})),maps:i.maps,
          airbase:i.airbase,airbaseRelocations:i.airbaseRelocations,resources:i.resources,useitems:i.useitems},
        const:{$ships:m.$ships,$equips:m.$equips,$shipTypes:m.$shipTypes,$maps:m.$maps,$equipShip:m.$equipShip,
          $exslotEquips:m.$exslotEquips,$exslotEquipShips:m.$exslotEquipShips,$exslotEquipLimits:m.$exslotEquipLimits}}};
    })()`);
  }finally{client.close();}
}
async function main([source,...keys]){
  if(!['--stdin','--poi'].includes(source)||keys.some(k=>!stages.includes(k)))
    throw Error('Usage: npm run audit:routes -- (--stdin | --poi) [3-5 7-3:gauge2 ...]');
  let input;
  if(source==='--poi')input=await capture();
  else{
    try{input=JSON.parse(require('node:fs').readFileSync(0,'utf8'));}
    catch{throw Error('Expected a UTF-8 JSON snapshot on stdin');}
  }
  for(const key of keys.length?keys:stages)console.log(JSON.stringify(await audit(input,key)));
}
if(require.main===module)main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={audit,coverage,summarize,stages};
