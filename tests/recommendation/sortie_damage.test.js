'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const make=require('../helpers/workbench_fixture');
const {recommendNormalFleet,recommendNormalFleetParallel}=require('../../src/recommendation/normal');
const {withEquipmentIndexCache}=require('../../src/domain/fleet/equipment_planner');
const {context,sortieDamagePenalty}=require('../../src/recommendation/context');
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
test('sortie autofill chooses the healthy copy, reconsiders after repair and respects a pin',async()=>{
  const damaged=roster(24);
  assert.equal(destroyer(recommendNormalFleet(damaged,args)),6);
  assert.equal(destroyer(await recommendNormalFleetParallel(damaged,args,(_batch,run)=>run())),6);
  assert.equal(destroyer(recommendNormalFleet(roster(40),args)),5);
  assert.equal(destroyer(recommendNormalFleet(damaged,{...args,fixedShipIds:[...args.fixedShipIds,5]})),5);
});
test('HP headroom influences both sortie hull beams without leaking into other selection contexts',()=>{
  const store=roster(24);
  withEquipmentIndexCache(store,()=>{
    for(const [fleet,forSortie] of [[1,false],[1,true],[2,false]]){
      const ctx=context(store,{},fleet,forSortie),older=ctx.byId.get(5),healthy=ctx.byId.get(6);
      assert.equal(healthy.power>older.power,forSortie);
      if(forSortie){
        const combat=combatHullRanker(store,{counts:{surface:{maximum:2}}});
        assert(combat(healthy)>combat(older));
      }
    }
  });
  const penalty=hp=>sortieDamagePenalty({api_nowhp:hp,api_maxhp:40});
  assert(penalty(24)>penalty(30)&&penalty(30)>penalty(39)&&penalty(39)>0);
  for(const hp of [40,null,undefined,NaN,-1,41])assert.equal(penalty(hp),0);
});
