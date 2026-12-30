'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {withEquipmentIndexCache}=require('../../../src/domain/fleet/equipment_planner');
const {projectedHull,sortieHull}=require('../../../src/domain/combat/combat_projection');
const attack=require('../../../src/domain/combat/attack_power');

test('snapshot hull reuse keeps battle objects private and respects slot changes',t=>{
  const {store,report}=require('../../helpers/air_support_fixture')();
  store.info.equips[70]={api_id:70,api_slotitem_id:70,api_level:0};
  store.const.$equips[70]={api_id:70,api_name:'熟練見張員',api_type:[0,0,39,32],api_houm:1};
  const entry={...report.scheme.ships[4],ex:70},expected=projectedHull(store,entry);
  const spy=t.mock.method(attack,'fireBase');
  withEquipmentIndexCache(store,()=>{
    const first=projectedHull(store,entry),calls=spy.mock.callCount();
    assert(calls>0);
    assert.throws(()=>{first.accuracy.fit=-1;},TypeError);
    assert.equal(first.accuracy,projectedHull(store,entry).accuracy);
    first.initialHp=first.asw.power=first.asw.accuracy.smallSonar=-1;
    first.nightGear.accuracy=-1;
    first.nightModes[0].hits=first.nightFixed.bonuses[0].value=first.nightFixed.term=-1;
    first.unknownReasons.push('local');
    assert.deepEqual(projectedHull(store,structuredClone(entry)),expected);
    assert.equal(spy.mock.callCount(),calls);
    assert.notEqual(projectedHull(store,{...entry,ex:-1}).nightFixed.term,expected.nightFixed.term);
    const changed=structuredClone(entry);
    changed.slots[0]=-1;
    assert.notDeepEqual(projectedHull(store,changed).nightModes,expected.nightModes);
    changed.slots=entry.slots.slice();
    assert.deepEqual(projectedHull(store,changed),expected);
  });
  const ship=store.info.ships[entry.id];
  ship.api_nowhp--;
  withEquipmentIndexCache(store,()=>{
    const before=projectedHull(store,entry);
    assert.equal(before.initialHp,ship.api_nowhp);
    assert.equal(sortieHull(store,entry).initialHp,ship.api_maxhp);
    assert.deepEqual(projectedHull(store,entry),before);
    assert.equal(ship.api_nowhp,ship.api_maxhp-1);
  });
  ship.api_nowhp--;
  assert.equal(projectedHull(store,entry).initialHp,ship.api_nowhp);
});
