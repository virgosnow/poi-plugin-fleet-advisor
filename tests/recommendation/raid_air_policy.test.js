'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {raidAirPolicy,superiorityBeneficiaries}=require('../../src/recommendation/scoring');
function setup(){
 const store={info:{ships:{1:{api_ship_id:1},2:{api_ship_id:2}},equips:{1:{api_slotitem_id:1},2:{api_slotitem_id:2},3:{api_slotitem_id:3}}},
  const:{$ships:{1:{api_stype:10,api_maxeq:[0,0,10]},2:{api_stype:2,api_maxeq:[0,0,0]}},
   $equips:{1:{api_type:[0,0,3]},2:{api_type:[0,0,3]},3:{api_type:[0,0,11]}}}};
 const scheme={ships:[{id:1,slots:[1,2,3],ex:-1},{id:2,slots:[],ex:-1}]};
 const nodes=[{id:'E',kind:'aerialRaid',enemyAirPower:239},{id:'P',kind:'battle',boss:true,enemyAirPower:157}];
 const steps=[{node:'E',before:{min:220,max:230},required:{superiority:359}},
  {node:'P',before:{min:236,max:240},required:{superiority:236}}];
 const air={routeAirReference:{status:'known',paths:[['E','P']],nodes},routeAirEstimate:{status:'estimated',paths:[{steps}]}};
 return {store,scheme,air};
}
test('air raid parity and boss superiority are compared for a real spotting beneficiary',()=>{
 const {store,scheme,air}=setup();assert.equal(superiorityBeneficiaries(store,scheme),1);
 assert.deepEqual(raidAirPolicy('superiority',{},air,store,scheme),{tier:3,shortfall:0,required:236,beneficiaries:1});
 air.routeAirEstimate.paths[0].steps[0].before={min:159,max:159};
 assert.equal(raidAirPolicy('superiority',{},air,store,scheme).tier,0);
 air.routeAirEstimate.paths[0].steps[0].before={min:220,max:230};
 air.routeAirEstimate.paths[0].steps[1].before={min:200,max:200};
 assert.equal(raidAirPolicy('superiority',{},air,store,scheme).tier,0,'boss spotting still needs superiority');
});
test('enemy capability controls the minimum air state without friendly spotting',()=>{
 const {store,scheme,air}=setup(),without={ships:[{...scheme.ships[0],slots:[1,2,-1]}]};
 air.routeAirEstimate.paths[0].steps[1].before={min:70,max:70};
 air.routeAirReference.nodes[1].enemyAirCombat={potential:false};
 assert.equal(raidAirPolicy('superiority',{},air,store,without).tier,3);
 air.routeAirReference.nodes[1].enemyAirCombat={potential:true};
 assert.equal(raidAirPolicy('superiority',{},air,store,without).tier,0);
 air.routeAirReference.nodes[1].enemyAirCombat={potential:null};
 assert.equal(raidAirPolicy('superiority',{},air,store,without).tier,0,'unknown enemy capability retains parity');
});
test('unknown air values, non-boss and explicit supremacy keep the ordinary policy',()=>{
 const {store,scheme,air}=setup();
 assert.equal(raidAirPolicy('supremacy',{},air,store,scheme),null);
 air.routeAirReference.nodes[1].boss=false;
 assert.equal(raidAirPolicy('superiority',{},air,store,scheme),null);
 air.routeAirReference.nodes[1].boss=true;air.routeAirReference.nodes[0].enemyAirPower=null;
 assert.equal(raidAirPolicy('superiority',{},air,store,scheme),null);
});
