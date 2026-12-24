'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {recommendNormalFleetParallel,recommendationBatch}=require('../../src/recommendation/normal');
const {routeOptions}=require('../../src/domain/routes/route_plans');

const args={area:'2-1',routeKey:'C>D>H',fixedShipIds:[1,2,3,4,5,6]};
const bomber=1001,recon=1002,radar=1003;
function setup(){
  const store=fixture();
  Object.assign(store.const.$ships[1],{api_stype:10,api_maxeq:[4,1]});
  store.info.ships[1].api_onslot=[4,1];
  store.const.$shipTypes[10]={api_equip_type:{10:1,11:1,12:1}};
  for(const [id,type,stats] of [[bomber,11,{api_baku:8,api_tyku:3,api_saku:5}],
    [recon,10,{api_saku:7}],[radar,12,{api_saku:6,api_houm:2}]]){
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],...stats};
  }
  return store;
}

test('gear batch carries the seed bomber risk and tries a recon in the same slot',async()=>{
  const store=setup();
  let seed,gear,variants;
  await recommendNormalFleetParallel(store,args,(batch,run)=>{
    const results=run();
    if(batch.kind==='seeds')seed=results[0].candidate;
    if(batch.kind==='gear'&&batch.gearKinds.includes('aviation')){
      gear=batch.items[0];variants=results[0].singles;
    }
    return results;
  });
  const slots=row=>row?.scheme.ships.find(ship=>ship.id===1).slots;
  assert.deepEqual(slots(seed),[bomber,radar]);
  assert(seed.scores.aircraftRisk.slots.some(s=>s.shipId===1&&s.slot===0&&s.type===11&&s.risk>=.35));
  assert.deepEqual(gear.scores.aircraftRisk,seed.scores.aircraftRisk);
  // Ordinary aviation fitting puts recon in the smaller slot, moving the radar.
  assert(variants.some(row=>slots(row)?.[0]===recon&&slots(row)[1]===radar));
});

test('prepared seed paths default to superiority rather than ignoring the air goal',()=>{
  const store=setup(),route=routeOptions(args.area,'boss').find(o=>o.key===args.routeKey);
  const [seed]=recommendationBatch(store,{kind:'seeds',args,routes:[route],items:[args.fixedShipIds]});
  const scores=seed.paths[0][1].scores;
  assert(scores.routeAirReference.superiority>0);
  assert.equal(scores.airGoalRequired,scores.routeAirReference.superiority);
});
