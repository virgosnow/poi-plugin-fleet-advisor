'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const make=require('../helpers/workbench_fixture');
const {recommendNormalFleet,recommendNormalFleetParallel}=require('../../src/recommendation/normal');
const {withEquipmentIndexCache}=require('../../src/domain/fleet/equipment_planner');
const {context}=require('../../src/recommendation/context');
const {combatHullRanker}=require('../../src/recommendation/scoring');

// The four fixed ships leave one destroyer slot on the 1-2 torpedo squadron
// route. The two alternatives are copies of the same ship, one level apart.
const args={area:'1-2',routeKey:'guide:1-2-02',airGoal:'ignore',fixedShipIds:[1,2,3,4],excludedShipIds:[7,8]};
function roster(hp){
  const store=make();
  for(const ship of Object.values(store.info.ships))Object.assign(ship,{api_nowhp:40,api_maxhp:40});
  store.info.ships[6]={...structuredClone(store.info.ships[5]),api_id:6,api_lv:80};
  Object.assign(store.info.ships[5],{api_lv:81,api_nowhp:hp});
  return store;
}
function destroyer(result){
  const row=result.recommendations.find(r=>r.routeKey===args.routeKey);
  assert.equal(row.pathChance.probability,1);
  assert(args.fixedShipIds.every(id=>row.scheme.ships.some(s=>s.id===id)));
  return row.scheme.ships.find(s=>!args.fixedShipIds.includes(s.id)).id;
}
test('sortie ranking ignores port damage after filtering in serial and parallel search',async()=>{
  const damaged=roster(24);
  const healthy=recommendNormalFleet(roster(40),args);
  assert.equal(destroyer(healthy),5);
  const expected=healthy.recommendations.map(r=>[r.scheme,r.scores,r.questPlan]);
  for(const result of [recommendNormalFleet(damaged,args),await recommendNormalFleetParallel(damaged,args,(_batch,run)=>run())])
    assert.deepEqual(result.recommendations.map(r=>[r.scheme,r.scores,r.questPlan]),expected);
  assert.equal(damaged.info.ships[5].api_nowhp,24);
  for(const hp of [20,10,1]){
    const port=roster(hp);
    assert.equal(destroyer(recommendNormalFleet(port,args)),6);
    assert.equal(destroyer(recommendNormalFleet(port,{...args,fixedShipIds:[...args.fixedShipIds,5]})),5);
    assert.equal(destroyer(recommendNormalFleet(port,{...args,automaticFilters:{excludeHeavyDamage:false}})),5);
    assert.equal(port.info.ships[5].api_nowhp,hp);
  }
});
test('both hull ranking stages keep the higher level eligible copy',()=>{
  const store=roster(24);
  withEquipmentIndexCache(store,()=>{
    for(const [fleet,forSortie] of [[1,false],[1,true],[2,false]]){
      const ctx=context(store,{},fleet,forSortie),older=ctx.byId.get(5),healthy=ctx.byId.get(6);
      assert(older.power>healthy.power);
      if(forSortie){
        const combat=combatHullRanker(store,{counts:{surface:{maximum:2}}});
        assert(combat(older)>combat(healthy));
      }
    }
  });
});
