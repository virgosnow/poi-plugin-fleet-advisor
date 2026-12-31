'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {orderEquipment,orderCarrierUtility,orderAircraftSlots,orderPropulsion,orderFinalSlots}=require('../../../src/domain/fleet/equipment_order');
const {canEquip}=require('../../../src/domain/fleet/equipment_rules');
function fixture(){
  const store=require('../../helpers/workbench_fixture')();
  const types=[12,14,2,2,22,11,30,17];
  types.forEach((type,i)=>{
    const id=100+i;store.const.$equips[id]={api_id:id,api_name:'装备'+id,api_type:[0,0,type,type]};
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
  });
  store.const.$shipTypes[3]={api_equip_type:Object.fromEntries(types.map(type=>[type,1]))};
  store.const.$ships[1].api_slot_num=5;store.info.ships[1].api_slot=[-1,-1,-1,-1,-1];
  return store;
}
test('automatic ordinary equipment uses stable category order and preserves instances/expansion without mutating inputs',()=>{
  const store=fixture(),scheme={fleet:1,ships:[{id:1,slots:[100,101,103,102,104],ex:107}]};
  const before=JSON.stringify([store,scheme]),sorted=orderEquipment(store,scheme);
  assert.deepEqual(sorted.ships[0].slots,[104,103,102,101,100]);
  assert.equal(sorted.ships[0].ex,107);
  assert.equal(JSON.stringify([store,scheme]),before);
  assert.equal(orderEquipment(store,sorted),sorted,'already ordered schemes are reused');
});
test('aircraft, held items and explicitly held empty slots remain at their exact positions',()=>{
  const store=fixture(),scheme={fleet:1,ships:[{id:1,slots:[100,-1,105,102,101],ex:107}]};
  const sorted=orderEquipment(store,scheme,[{id:1,keep:{1:true,4:true}}]);
  assert.deepEqual(sorted.ships[0].slots,[102,-1,105,100,101]);
  assert.equal(sorted.ships[0].ex,107);
});
test('Yubari five-slot restrictions take precedence over global category order',()=>{
  const store=fixture();store.const.$ships[623]={...store.const.$ships[1],api_id:623};store.info.ships[1].api_ship_id=623;
  const scheme={fleet:1,ships:[{id:1,slots:[101,104,102,107,100],ex:0}]};
  const sorted=orderEquipment(store,scheme);
  assert.deepEqual(sorted.ships[0].slots,[104,102,101,107,100]);
  sorted.ships[0].slots.forEach((id,k)=>assert(canEquip(store,1,id,k)));
});

test('A through I use one priority table for ordinary fitting and final refits, independent of picker order',()=>{
  const store=fixture();
  const groups=[[22],[1,2,3,38],[5,32,19,18],[4,95,36,21],[14,40,15],[12,13,93,51],
    [24,46,37,30,50,52],[29,42,33,20,39,54],[23,16,27,28,43,44,34,31]];
  for(const type of groups.flat()){
    const id=1000+type;
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type===1?16:type]};
    store.const.$shipTypes[3].api_equip_type[type]=1;
  }
  for(const order of [orderEquipment,orderFinalSlots]){
    for(let i=1;i<groups.length;i++)for(const a of groups[i-1])for(const b of groups[i]){
      const scheme={fleet:1,ships:[{id:1,slots:[1000+b,1000+a,-1,-1,-1],ex:-1}]};
      const sorted=order(store,scheme);
      assert.deepEqual(sorted.ships[0].slots,[1000+a,1000+b,-1,-1,-1],a+' before '+b);
    }
  }
});
test('Yubari reserves its only radar for the final slot and lets the sonar separate guns when locked',()=>{
  const store=fixture();
  store.const.$ships[623]={...store.const.$ships[1],api_id:623};store.info.ships[1].api_ship_id=623;
  store.const.$equips[106].api_type[2]=14;
  const scheme={fleet:1,ships:[{id:1,slots:[102,101,103,106,100],ex:-1}]};
  const next=orderFinalSlots(store,scheme,[{id:1,keep:{1:true}}]);
  assert.deepEqual(next.ships[0].slots,[102,101,103,106,100]);
  assert.deepEqual(orderFinalSlots(store,scheme).ships[0].slots,[102,103,101,106,100]);
});

function engineFixture(){
  const store=fixture();
  store.info.ships[1].api_slot_ex=-1;
  store.const.$exslotEquips=[17,12];
  for(const id of [33,34,87]){
    store.const.$equips[id]={api_id:id,api_type:[6,31,17,19]};
    store.info.equips[200+id]={api_id:200+id,api_slotitem_id:id,api_level:0};
  }
  return store;
}
test('finish with propulsion from expansion backwards, keeping aircraft, locks and combat equipment order',()=>{
  const store=engineFixture(),scheme={fleet:1,ships:[{id:1,slots:[287,102,105,234,103],ex:233}]};
  const before=structuredClone(scheme);
  const sorted=orderPropulsion(store,scheme);
  assert.deepEqual(sorted.ships[0],{id:1,slots:[102,103,105,287,234],ex:233});
  assert.equal(orderPropulsion(store,sorted),sorted);
  assert.deepEqual(orderPropulsion(store,scheme,[{id:1,keep:{4:true}}]).ships[0].slots,[102,287,105,234,103]);
  assert.deepEqual(scheme,before);
  store.const.$ships[1].api_stype=11;
  store.const.$shipTypes[11]=store.const.$shipTypes[3];
  assert.deepEqual(orderPropulsion(store,scheme),sorted);
});
test('use an open expansion without dropping its item or introducing an ordinary slot gap',()=>{
  const store=engineFixture(),scheme={fleet:1,ships:[{id:1,slots:[233,102,103,-1,-1],ex:-1}]};
  const run=keep=>orderPropulsion(store,scheme,[{id:1,keep}]).ships[0];
  assert.deepEqual(run({}),{id:1,slots:[102,103,-1,-1,-1],ex:233});
  assert.deepEqual(run({ex:true}),{id:1,slots:[102,103,233,-1,-1],ex:-1});
  assert.equal(run({0:true}),scheme.ships[0]);
  scheme.ships[0].ex=100;
  assert.deepEqual(run({}),{id:1,slots:[102,103,100,-1,-1],ex:233});
  assert.deepEqual(run({ex:true}),{id:1,slots:[102,103,233,-1,-1],ex:100});
  store.const.$exslotEquips=[12];
  assert.deepEqual(run({}),{id:1,slots:[102,103,233,-1,-1],ex:100});
  store.const.$exslotEquips=[17];
  scheme.ships[0].ex=-1;store.info.ships[1].api_slot_ex=0;
  assert.deepEqual(run({}).slots,[102,103,233,-1,-1]);
});
test('a ship-specific expansion exception must satisfy its improvement requirement and locks',()=>{
  const store=engineFixture(),scheme={fleet:1,ships:[{id:1,slots:[287,100,102,-1,-1],ex:-1}]};
  store.const.$exslotEquipLimits[1]=[17];
  store.const.$exslotEquipShips[87]={api_ship_ids:{1:1},api_req_level:7};
  store.info.equips[287].api_level=6;
  const run=keep=>orderFinalSlots(store,scheme,[{id:1,keep}]).ships[0];
  assert.deepEqual(run({}),{id:1,slots:[102,100,287,-1,-1],ex:-1});
  store.info.equips[287].api_level=7;
  assert.deepEqual(run({}),{id:1,slots:[102,100,-1,-1,-1],ex:287});
  assert.deepEqual(run({ex:true}),{id:1,slots:[102,100,287,-1,-1],ex:-1});
});
test('restricted fourth slot keeps two torpedoes legal while putting the boiler last',()=>{
  const store=engineFixture(),scheme={fleet:1,ships:[{id:1,slots:[287,102,103,104],ex:233}]};
  store.const.$ships[668]={...store.const.$ships[1],api_id:668,api_slot_num:4};
  store.info.ships[1].api_ship_id=668;
  for(const id of [102,103])store.const.$equips[id].api_type[2]=5;
  store.const.$shipTypes[3].api_equip_type[5]=1;
  const h=orderPropulsion(store,scheme).ships[0];
  assert.deepEqual(h.slots,[102,103,104,287]);
  h.slots.forEach((id,k)=>assert(canEquip(store,h.id,id,k)));
});

test('final CI layout keeps FuMO25 and other utility gear out of a torpedo pair',()=>{
  const store=engineFixture(),ship=store.info.ships[1];
  store.const.$ships[668]={...store.const.$ships[1],api_id:668,api_slot_num:4,api_maxeq:[1,1,2,2]};
  Object.assign(ship,{api_ship_id:668,api_onslot:[1,1,2,2],api_slot:[-1,-1,-1,-1]});
  Object.assign(store.const.$shipTypes[3].api_equip_type,{5:1,13:1,33:1,39:1});
  for(const id of [102,103])store.const.$equips[id].api_type[2]=5;
  const scheme={fleet:1,ships:[{id:1,slots:[102,100,103,287],ex:233}]};
  const before=structuredClone(scheme);
  for(const type of [13,12,33,39,22]){
    store.const.$equips[100].api_type=[0,0,type,type];
    const sorted=orderFinalSlots(store,scheme);
    assert.deepEqual(sorted.ships[0],{id:1,slots:type===22?[100,102,103,287]:[102,103,100,287],ex:233});
    assert.equal(orderFinalSlots(store,sorted),sorted);
    assert.equal(orderFinalSlots(store,scheme,[{id:1,keep:{1:true}}]),scheme);
    assert.deepEqual(scheme,before);
  }
});
test('pinned and restricted slots can separate otherwise adjacent torpedoes',()=>{
  const store=fixture();
  Object.assign(store.const.$shipTypes[3].api_equip_type,{5:1,32:1});
  for(const id of [102,103])store.const.$equips[id].api_type[2]=5;
  store.const.$equips[101].api_type[2]=32;
  const scheme={fleet:1,ships:[{id:1,slots:[102,100,101,104,103],ex:-1}]};
  const run=keep=>orderFinalSlots(store,scheme,[{id:1,keep}]);
  assert.deepEqual(run({}).ships[0].slots,[104,102,101,103,100]);
  assert.deepEqual(run({4:true}).ships[0].slots,[104,102,101,100,103]);
  assert.deepEqual(run({0:true,4:true}).ships[0].slots,[102,104,101,100,103]);
  const rules=require('../../../data/equipment_rules.json');
  store.selectorTables={...rules,slotExclusions:[{shipMstIds:[1],slot:1,exclude:[5,32]}]};
  assert.deepEqual(run({}).ships[0].slots,[104,100,102,101,103]);
});
test('scouts may separate weapons for a smaller slot but avoid splitting them on a tie',()=>{
  const store=engineFixture(),ship=store.info.ships[1];
  store.const.$ships[668]={...store.const.$ships[1],api_id:668,api_slot_num:4,api_maxeq:[1,1,2,2]};
  Object.assign(ship,{api_ship_id:668,api_onslot:[1,1,2,2],api_slot:[-1,-1,-1,-1]});
  Object.assign(store.const.$shipTypes[3].api_equip_type,{5:1,10:1});
  for(const id of [102,103])store.const.$equips[id].api_type[2]=5;
  store.const.$equips[105].api_type=[0,0,10,50];
  const scheme={fleet:1,ships:[{id:1,slots:[102,105,103,287],ex:233}]};
  const run=keep=>orderFinalSlots(store,scheme,[{id:1,keep}]);
  const sorted=run({});
  assert.deepEqual(sorted.ships[0],{id:1,slots:[105,102,103,287],ex:233});
  assert.equal(orderFinalSlots(store,sorted),sorted);
  assert.deepEqual(scheme.ships[0].slots,[102,105,103,287]);
  assert.equal(run({1:true}),scheme);
  assert.deepEqual(run({2:true}).ships[0].slots,[105,102,103,287]);
  for(const [type,icon] of [[10,50],[9,9]]){
    store.const.$equips[105].api_type=[0,0,type,icon];
    store.const.$shipTypes[3].api_equip_type[type]=1;
    ship.api_onslot=[4,1,2,2];assert.equal(run({}),scheme);
    ship.api_onslot=[0,2,1,2];
    assert.deepEqual(run({}).ships[0].slots,[102,103,105,287]);
    ship.api_onslot=[0,2,0,2];assert.equal(run({}),scheme);
    ship.api_onslot=[1,1,1,2];assert.deepEqual(run({}).ships[0].slots,[102,103,105,287]);
  }
  store.const.$equips[105].api_type[2]=10;
  store.const.$equips[105].api_type[3]=9;
  assert.deepEqual(run({}).ships[0].slots,[105,102,103,287],'ordinary floatplane also avoids a split on equal slots');
});

test('aircraft break capacity ties without splitting matching guns or changing the surface order',()=>{
  for(const type of [6,7,8,9,10,11,25,26,45,56,57,58,59,94]){
    const store=fixture(),ship=store.info.ships[1];
    store.const.$equips[105].api_type=[0,0,type,type];
    store.const.$shipTypes[3].api_equip_type[type]=1;
    store.const.$ships[1].api_maxeq=ship.api_onslot=[3,3,2,2,0];
    const scheme={fleet:1,ships:[{id:1,slots:[102,105,103,100,-1],ex:107}]};
    const before=structuredClone(scheme);
    for(const order of [orderEquipment,orderFinalSlots]){
      const next=order(store,scheme);
      const scout=[9,94].includes(type);
      assert.deepEqual(next.ships[0].slots,scout?[102,103,100,105,-1]:[105,102,103,100,-1],'type '+type);
      assert.equal(next.ships[0].ex,107);
      assert.equal(order(store,next),next);
      assert.equal(order(store,scheme,[{id:1,keep:{1:true}}]),scheme);
      assert.deepEqual(scheme,before);
    }
  }
});

test('grouping never costs a slot upgrade, a remaining plane, a lock or a legal fitting',()=>{
  const store=fixture(),ship=store.info.ships[1],hull=store.const.$ships[1];
  const scheme={fleet:1,ships:[{id:1,slots:[102,105,103,100,-1],ex:-1}]};
  hull.api_maxeq=[3,3,1,1,0];
  ship.api_onslot_max=[3,5,1,1,0];
  ship.api_onslot=[3,3,1,1,0];
  for(const order of [orderEquipment,orderFinalSlots]){
    assert.equal(order(store,scheme),scheme,'same remaining count, different upgraded capacities');
  }
  delete ship.api_onslot_max;
  ship.api_onslot=[2,3,1,1,0];
  assert.equal(orderEquipment(store,scheme),scheme,'same capacity, different remaining counts');
  ship.api_onslot=[0,0,1,1,0];
  assert.equal(orderEquipment(store,scheme),scheme,'depleted slots');
  ship.api_onslot=hull.api_maxeq;
  assert.equal(orderEquipment(store,scheme,[{id:1,keep:{0:true}}]),scheme);
  for(const [slot,type] of [[0,11],[1,2]]){
    store.selectorTables={...require('../../../data/equipment_rules.json'),slotExclusions:[{shipMstIds:[1],slot,exclude:[type]}]};
    assert.equal(orderEquipment(store,scheme),scheme,'both aircraft and displaced gear must be eligible');
  }
});

test('two intervening aircraft can move together but never displace the carrier strike leader',()=>{
  const store=fixture(),ship=store.info.ships[1];
  store.const.$ships[1].api_maxeq=ship.api_onslot=[3,3,3,2,0];
  store.info.equips[108]={api_id:108,api_slotitem_id:105};
  const scheme={fleet:1,ships:[{id:1,slots:[102,105,108,103,-1],ex:-1}]};
  assert.deepEqual(orderEquipment(store,scheme).ships[0].slots,[105,108,102,103,-1]);
  const cv=carrierFixture([12,12,12,4]);
  cv.info.equips[207]={api_id:207,api_slotitem_id:200};
  const air={fleet:1,ships:[{id:1,slots:[200,203,207,202],ex:-1}]};
  assert.deepEqual(orderEquipment(cv,air).ships[0].slots,[200,207,203,202]);
  assert.equal(orderFinalSlots(cv,air,[{id:1,keep:{2:true}}]),air);
});

test('a scout does not move to group bombers separated by a gun, and tied layouts settle in one pass',()=>{
  const store=fixture(),ship=store.info.ships[1];
  store.const.$shipTypes[3].api_equip_type[9]=1;
  store.const.$equips[100].api_type=[0,0,9,9];
  store.info.equips[108]={api_id:108,api_slotitem_id:105};
  const run=(slots,caps,keep={})=>{
    store.const.$ships[1].api_maxeq=ship.api_onslot=caps;
    const order=s=>orderFinalSlots(store,s,[{id:1,keep}]);
    const sorted=order({fleet:1,ships:[{id:1,slots,ex:-1}]});
    assert.equal(order(sorted),sorted);
    return sorted.ships[0].slots;
  };
  assert.deepEqual(run([105,102,103,108,100],[1,1,1,2,3]),[105,102,100,108,103]);
  assert.deepEqual(run([102,105,103,100,108],[1,1,1,1,1],{4:true}),[105,102,103,100,108]);
  assert.deepEqual(run([105,102,108,103,100],[1,1,1,1,1],{1:true}),[105,102,103,108,100]);
});

test('night scouts cannot move beyond the last occupied ordinary slot for a smaller or later slot',()=>{
  const store=fixture();
  store.info.ships[1].api_onslot=[0,0,4,4,1];
  store.const.$equips[105].api_type=[0,0,10,50];
  store.const.$shipTypes[3].api_equip_type[10]=1;
  const scheme={fleet:1,ships:[{id:1,slots:[102,103,105,-1,-1],ex:-1}]};
  assert.equal(orderEquipment(store,scheme),scheme);
  assert.equal(orderFinalSlots(store,scheme),scheme);
});

test('midgets precede guns, torpedoes and AP follow guns, VT and flares follow radar',()=>{
  const store=fixture();
  Object.assign(store.const.$shipTypes[3].api_equip_type,{5:1,19:1,20:1,33:1});
  store.const.$equips[101].api_type[2]=5;
  store.const.$equips[103].api_type[2]=19;
  for(const order of [orderEquipment,orderFinalSlots]){
    const run=slots=>order(store,{fleet:1,ships:[{id:1,slots,ex:-1}]}).ships[0].slots;
    assert.deepEqual(run([100,101,102,103,104]),[104,102,101,103,100]);
    for(const type of [20,33]){
      store.const.$equips[106].api_type[2]=type;
      assert.deepEqual(run([106,100,103,101,102]),[102,101,103,100,106]);
    }
  }
});

function carrierFixture(capacities=[40,24,18,3,0]){
  const store=fixture();store.const.$ships[1].api_stype=11;
  store.const.$ships[1].api_maxeq=capacities;
  store.info.ships[1].api_onslot=capacities;
  const types=[8,7,9,6,35,4];
  store.const.$shipTypes[11]={api_equip_type:Object.fromEntries(types.map(t=>[t,1]))};
  types.forEach((type,i)=>{
    const id=200+i;store.const.$equips[id]={api_id:id,api_name:'航母装备'+id,api_type:[0,0,type,type]};
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
  });
  return store;
}

test('carrier reconnaissance uses the smallest positive slot, moving its fighter into the freed larger slot',()=>{
  const store=carrierFixture(),scheme={fleet:1,ships:[{id:1,slots:[200,202,201,203,204],ex:-1}]};
  const before=JSON.stringify([store,scheme]),sorted=orderEquipment(store,scheme);
  assert.deepEqual(sorted.ships[0].slots,[200,203,201,202,204]);
  assert.equal(orderEquipment(store,sorted),sorted);
  assert.equal(JSON.stringify([store,scheme]),before);
  const held=orderEquipment(store,scheme,[{id:1,keep:{3:true}}]);
  assert.equal(held.ships[0].slots[3],203);
  assert.equal(held.ships[0].slots[2],202,'the next-smallest free positive slot takes reconnaissance');
});

test('carrier fixed firepower equipment uses small or zero slots while planes retain positive capacity',()=>{
  const store=carrierFixture(),scheme={fleet:1,ships:[{id:1,slots:[200,201,204,203,205],ex:-1}]};
  const sorted=orderEquipment(store,scheme);
  assert.deepEqual(sorted.ships[0].slots,[200,201,203,204,205]);
  const zero=carrierFixture([40,24,18,0]);
  const fitted=orderCarrierUtility(zero,{fleet:1,ships:[{id:1,slots:[200,201,202,204],ex:-1}]});
  assert.equal(fitted.ships[0].slots[2],202);assert.equal(fitted.ships[0].slots[3],204);
});

test('carrier utility ordering does not create an automatic gap when a later empty slot would compact',()=>{
  const store=carrierFixture(),scheme={fleet:1,ships:[{id:1,slots:[204,200,201,-1,-1],ex:-1}]};
  const sorted=orderCarrierUtility(store,scheme);
  assert(sorted.ships[0].slots.slice(0,3).every(id=>id>0));
  assert.deepEqual(sorted.ships[0].slots.slice(3),[-1,-1]);
  const loneGun={fleet:1,ships:[{id:1,slots:[204,-1,-1,-1,-1],ex:-1}]};
  assert.deepEqual(orderCarrierUtility(store,loneGun).ships[0].slots,loneGun.ships[0].slots);
});

test('light-carrier firepower utility uses the smaller slot, or the later slot on a capacity tie',()=>{
  for(const capacities of [[14,19,4,2],[14,19,2,2]]){
    const store=carrierFixture(capacities),scheme={fleet:1,ships:[{id:1,slots:[201,200,204,203],ex:-1}]};
    const before=JSON.stringify([store,scheme]),fitted=orderCarrierUtility(store,scheme);
    assert.deepEqual(fitted.ships[0].slots,[201,200,203,204]);
    assert.equal(orderCarrierUtility(store,fitted),fitted);
    assert.equal(JSON.stringify([store,scheme]),before);
    for(const k of [2,3]){
      assert.equal(orderCarrierUtility(store,scheme,[{id:1,keep:{[k]:true}}]),scheme);
    }
  }
});

function waterFighterFixture(stype=9){
  const store=fixture(),ship=store.info.ships[1],mid=90001;
  store.const.$ships[mid]={...store.const.$ships[1],api_id:mid,api_name:'搭载槽测试舰',api_stype:stype,api_maxeq:[2,2,8,22,2]};
  Object.assign(ship,{api_ship_id:mid,api_slot:[301,302,303,304,305],api_onslot:[2,2,8,22,2]});
  store.const.$shipTypes[stype]={api_equip_type:{45:1,3:1,11:1,19:1}};
  for(const [id,t,stats]of [[301,45,{api_tyku:5}],[302,3,{api_houg:20}],[303,3,{api_houg:20}],
    [304,11,{api_baku:10,api_tyku:1}],[305,19,{api_houg:9}]]){
    store.const.$equips[id]={api_id:id,api_name:'测试装备'+id,api_type:[0,0,t,t],...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_alv:7};
  }
  return {store,scheme:{fleet:1,ships:[{id:1,slots:ship.api_slot.slice(),ex:107}]}};
}

test('same-instance slot optimization gives water fighters eight planes and keeps the bomber in 22 across hull types',()=>{
  const {airPower}=require('../../../src/domain/fleet/fleet_metrics');
  for(const stype of [3,5,6,9,10,16]){
    const {store,scheme}=waterFighterFixture(stype),before=JSON.stringify([store,scheme]);
    const fitted=orderEquipment(store,scheme),entry=fitted.ships[0];
    assert.equal(entry.slots[2],301,'water fighter moves from two to eight planes');
    assert.equal(entry.slots[3],304,'22-plane bomber stays at full capacity');
    assert.deepEqual(entry.slots.slice().sort(),scheme.ships[0].slots.slice().sort());
    assert.equal(entry.ex,107);
    for(const [k,id]of entry.slots.entries())assert(canEquip(store,1,id,k));
    const air=s=>airPower(store,[{id:1,ship:store.info.ships[1],master:store.const.$ships[90001],
      before:{slots:store.info.ships[1].api_slot,ex:0},after:s.ships[0]}]);
    assert(air(fitted).min>air(scheme).min,'actual air power is recomputed from the new slots');
    assert.equal(orderEquipment(store,fitted),fitted);
    assert.equal(JSON.stringify([store,scheme]),before);
  }
});

test('aircraft slot optimization respects held items, held empty slots, expansion and slot restrictions',()=>{
  const {store,scheme}=waterFighterFixture();
  for(const keep of [{0:true},{2:true}])assert.equal(orderAircraftSlots(store,scheme,[{id:1,keep}]),scheme);
  const empty={...scheme,ships:[{...scheme.ships[0],slots:[301,302,-1,304,305]}]};
  assert.equal(orderAircraftSlots(store,empty,[{id:1,keep:{2:true}}]),empty);
  const restricted=structuredClone(store);
  restricted.selectorTables=structuredClone(require('../../../data/equipment_rules.json'));
  restricted.selectorTables.slotExclusions.push({shipMstIds:[90001],slot:2,allowOnly:[3]});
  assert.equal(orderAircraftSlots(restricted,scheme),scheme,'a larger but incompatible slot is not used');
});

test('slot optimization never takes capacity from another aircraft or removes carrier first-slot strike proficiency',()=>{
  const {store}=waterFighterFixture(),allAircraft={fleet:1,ships:[{id:1,slots:[301,302,303,304,305],ex:107}]};
  store.const.$ships[90001].api_maxeq=[2,2,2,22,0];store.info.ships[1].api_onslot=[2,2,2,22,0];
  assert.equal(orderAircraftSlots(store,allAircraft),allAircraft,'fighter cannot steal the bomber slot');
  const cv=carrierFixture([14,26,8,4]),scheme={fleet:1,ships:[{id:1,slots:[200,204,201,203],ex:-1}]};
  assert.equal(orderAircraftSlots(cv,scheme).ships[0].slots[0],200,'first-slot strike remains first');
});

test('slot-order reuse is scoped to an immutable search and never leaks into later live validation',()=>{
  const {withEquipmentIndexCache}=require('../../../src/domain/fleet/equipment_planner');
  const {store,scheme}=waterFighterFixture();
  withEquipmentIndexCache(store,()=>{
    assert.equal(orderAircraftSlots(store,scheme).ships[0].slots[2],301);
    assert.equal(orderAircraftSlots(store,scheme).ships[0].slots[2],301);
  });
  store.const.$ships[90001].api_maxeq=[2,2,2,22,0];
  store.info.ships[1].api_onslot=[2,2,2,22,0];
  assert.equal(orderAircraftSlots(store,scheme),scheme);
});

test('carrier utility placement cannot displace first-slot strike aircraft before aircraft ordering runs',()=>{
  for(const stype of [7,11,18])for(const first of [200,201]){
    const store=carrierFixture([18,36,22,3]);store.const.$ships[1].api_stype=stype;
    store.const.$shipTypes[stype]=store.const.$shipTypes[11];
    store.info.equips[207]={api_id:207,api_slotitem_id:201};
    const scheme={fleet:1,ships:[{id:1,slots:[first,204,207,202],ex:-1}]},before=JSON.stringify([store,scheme]);
    for(const order of [orderCarrierUtility,orderEquipment]){
      const fitted=order(store,scheme);
      assert.equal(fitted.ships[0].slots[0],first,'original first-slot strike remains the leader');
      assert.equal(fitted.ships[0].slots[3],204,'utility can still use a smaller unprotected slot');
      assert.deepEqual(fitted.ships[0].slots.slice().sort(),scheme.ships[0].slots.slice().sort());
      assert.equal(order(store,fitted),fitted);
    }
    assert.equal(JSON.stringify([store,scheme]),before);
  }
});
