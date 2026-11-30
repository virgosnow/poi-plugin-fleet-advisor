'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {recommendExpeditionFleet,recommendExpeditionEquipment}=require('../../src/recommendation/expedition');
const {evaluateExpedition}=require('../../src/domain/expeditions/expeditions');
const {requirements,missingConditions}=require('../../src/application/models/expedition_model');

test('unsupplied fixed and automatic ships remain expedition candidates with the actual supply warning',()=>{
  for(const goal of ['success','great']){
    const store=fixture();
    for(const ship of Object.values(store.info.ships)){ship.api_fuel=0;ship.api_bull=0;}
    const before=JSON.stringify(store);
    const result=recommendExpeditionFleet(store,{fleet:2,missionId:5,goal,fixedShipIds:[1],limit:1});
    const row=result.recommendations[0];assert(row,JSON.stringify(result));
    assert(row.scheme.ships.some(ship=>ship.id===1));
    assert.equal(row.evaluation.eligible,false);
    const supply=row.evaluation.checks.find(check=>check.type==='resupply');
    assert.equal(supply.sat,false);assert(supply.detail.includes('测试舰1'));
    assert(row.evaluation.checks.filter(check=>check.type!=='resupply').every(check=>check.sat));
    assert.deepEqual(missingConditions(row.evaluation),['需要补给']);
    const display=requirements(row.evaluation).find(check=>check.type==='resupply');
    assert.equal(display.sat,false);assert.equal(display.value,'未满足');assert(display.detail.includes('测试舰1'));
    const fit=recommendExpeditionEquipment(store,{fleet:2,missionId:5,goal,scheme:row.scheme});
    assert.equal(fit.evaluation.eligible,false);assert.equal(fit.evaluation.checks.find(check=>check.type==='resupply').sat,false);
    assert.equal(JSON.stringify(store),before,'recommendation must not supply ships or change the store');
    const supplied=fixture();
    assert.equal(evaluateExpedition(supplied,2,5,row.scheme).eligible,true,'supplying the same fleet clears the condition');
  }
});

test('unsupplied candidates do not bypass other expedition conditions',()=>{
  const store=fixture();for(const ship of Object.values(store.info.ships)){ship.api_cond=0;ship.api_fuel=0;}
  assert.throws(()=>recommendExpeditionFleet(store,{fleet:2,missionId:1,fixedShipIds:[1]}),/士气不足/);
  const result=recommendExpeditionFleet(store,{fleet:2,missionId:5,excludedShipIds:[1,2,3,4,5,6,7,8]});
  assert.equal(result.recommendations.length,0);
});

test('stat-gated expedition can plan for unsupplied hulls without masking real readiness',()=>{
  const store=fixture();store.const.$missions[101]={api_use_fuel:.5,api_use_bull:.5};
  for(const id of [2,3,4,5]){const ship=store.info.ships[id];ship.api_fuel=0;ship.api_bull=0;
    ship.api_karyoku=[60,60];ship.api_taiku=[60,60];ship.api_taisen=[60,60];}
  const result=recommendExpeditionFleet(store,{fleet:2,missionId:101,fixedShipIds:[2,3,4,5],limit:1});
  const row=result.recommendations[0];assert(row,JSON.stringify(result));
  assert.equal(row.evaluation.eligible,false);
  assert(row.evaluation.checks.filter(check=>check.type!=='resupply').every(check=>check.sat));
  assert.equal(row.evaluation.checks.find(check=>check.type==='resupply').sat,false);
});
