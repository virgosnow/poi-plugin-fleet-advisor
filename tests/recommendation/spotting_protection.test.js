'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {airLoadout}=require('../../src/recommendation/loadout/air_fitting');
const {createCombatFloor}=require('../../src/recommendation/loadout/combat_floor');
const {superiorityBeneficiaries}=require('../../src/recommendation/scoring');

const main=101,highAngle=102,heavy=103,secondary=104,scout=105,bomber=106,fighter=107;
const scheme=(slots,ex)=>({fleet:1,ships:[{id:1,slots,ex}]});
const day={counts:{surface:{maximum:1}}};
function setup(capacity=[0,4,2]){
  const store=fixture();
  Object.assign(store.const.$ships[1],{api_stype:6,api_slot_num:3,api_maxeq:capacity});
  Object.assign(store.info.ships[1],{api_slot:[-1,-1,-1],api_slot_ex:secondary,api_onslot:capacity.slice()});
  store.const.$shipTypes[6]={api_equip_type:{45:1}};
  for(const [id,type,icon] of [[main,2],[highAngle,1,16],[heavy,38],[secondary,4,16],[scout,10],[bomber,11],[fighter,45]]){
    store.const.$equips[id]={api_id:id,api_name:`装备${id}`,api_type:[0,0,type,icon??type],api_tyku:id===fighter?8:0};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:0};
  }
  return store;
}
function fit(store,base,enemy=10){
  const ref={status:'known',landBase:enemy>0,enemyAirPower:enemy,paths:[['Z']],nodes:[{id:'Z',boss:true,enemyAirPower:enemy}]};
  const inventory=[{id:fighter,master:store.const.$equips[fighter]}];
  return airLoadout(store,base,inventory,Math.ceil(enemy*1.5),ref).ships[0].slots;
}

test('spotting uses effective expansion guns, not expansion aircraft or grounded scouts',()=>{
  const store=setup(),count=(slots,ex)=>superiorityBeneficiaries(store,scheme(slots,ex));
  assert.equal(count([main,scout,-1]),1,'omitted expansion keeps the fitted secondary');
  assert.equal(count([main,scout,-1],-1),0,'explicit removal wins');
  assert.equal(count([secondary,bomber,-1],highAngle),1);
  assert.equal(count([heavy,scout,-1],highAngle),1);
  assert.equal(count([scout,main,-1],highAngle),0);
  assert.equal(count([main,heavy,-1],scout),0);
  assert.equal(count([secondary,scout,-1],-1),0);
  store.const.$ships[1].api_stype=2;
  assert.equal(count([main,scout,-1],highAngle),0);
});

test('fighter floor preserves a main-secondary CI but never trades a double for it',()=>{
  const store=setup(),before=scheme([main,scout,-1]);
  const accept=createCombatFloor(store,before,day);
  assert.equal(accept(scheme([main,fighter,-1])),false);
  assert.equal(accept(scheme([main,scout,fighter],-1)),false);
  assert.equal(accept(scheme([scout,main,fighter])),false,'zero capacity is not a backup');
  assert.equal(accept(scheme([main,scout,fighter],highAngle)),true);
  assert.equal(createCombatFloor(store,before,day,{allowScoutTradeoff:true})(scheme([main,fighter,-1])),true);
  const double=createCombatFloor(store,scheme([heavy,scout,-1],highAngle),day);
  assert.equal(double(scheme([heavy,scout,fighter],secondary)),false);
  assert.equal(double(scheme([heavy,scout,fighter],highAngle)),true);
  assert.equal(createCombatFloor(store,scheme([main,heavy,scout],secondary),day)(scheme([main,fighter,scout],secondary)),false);
});

test('base-aware water fighter fitting protects the working scout, required secondary and type 38 main',()=>{
  const store=setup([0,4,0]);
  for(const base of [scheme([main,scout,bomber]),scheme([secondary,scout,-1],highAngle),scheme([main,heavy,-1],-1)]){
    const before=base.ships[0].slots.slice();
    assert.deepEqual(fit(store,base),before);
  }
  assert.deepEqual(fit(store,scheme([main,scout,-1],-1)),[main,fighter,-1]);
  const live=setup([0,4,2]);
  assert.deepEqual(fit(live,scheme([main,secondary,scout],-1)),[main,secondary,scout]);
  assert.deepEqual(fit(live,scheme([main,scout,bomber])),[main,fighter,bomber]);
});

test('uncontested cover and its fallback keep a sole spotting bomber with expansion guns',()=>{
  const store=setup([0,4,0]);
  for(const ex of [undefined,highAngle])assert.deepEqual(fit(store,scheme([main,bomber,scout],ex),0),[main,bomber,scout]);
  assert.deepEqual(fit(store,scheme([main,bomber,scout],-1),0),[main,fighter,scout]);
  assert.deepEqual(fit(store,scheme([heavy,scout,-1],highAngle),0),[heavy,scout,-1]);
});
