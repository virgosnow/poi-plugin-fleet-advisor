'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const value=require('../../src/recommendation/loadout/combat_value');
const {completeCombatLoadout}=require('../../src/recommendation/loadout/loadout_policy');
const {withEquipmentIndexCache}=require('../../src/domain/fleet/equipment_planner');
const {canEquip,acceptsOtherSlot}=require('../../src/domain/fleet/equipment_rules');
const rules=require('../../data/equipment_rules.json');

function setup(){
  const store=fixture(),items=[];
  store.const.$shipTypes[3]={api_equip_type:{1:1,2:1,12:1,13:1,21:1,27:1}};
  store.info.ships[1].api_slot_ex=-1;
  function add(id,mid,type,stats,sourceShipId=null,stars=0){
    const master=store.const.$equips[mid]??={api_id:mid,api_name:`gear${mid}`,api_type:[0,0,type,type],...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:stars};
    items.push({id,master,sourceShipId});
  }
  return {store,items,add};
}
const ids=items=>items.map(i=>i.id);

test('gun legality is reused across outfits but not across owners, slots, pools or snapshots',()=>{
  const {store,items,add}=setup();
  store.info.ships[2].api_ship_id=1;
  let reads=0;
  store.selectorTables={...rules,pickerTypeOverrides:{...rules.pickerTypeOverrides,801:2},
    get slotExclusions(){reads++;return [{shipMstIds:[1],slot:0,exclude:[1]}];}};
  add(9,801,1,{api_houg:3},2);add(7,801,1,{},1);add(3,801,1,{});
  add(4,802,2,{api_houg:3});add(6,802,2,{});
  const entry={id:1,slots:[-1,-1],ex:-1};
  const rank=(ship=entry,slot=0,pool=items)=>value.rankGuns(store,ship,pool,slot,0,false);
  withEquipmentIndexCache(store,()=>{
    assert.deepEqual(ids(rank()),[3,4,6,7]);
    const first=reads;assert(first>0);
    assert.deepEqual(ids(rank({...entry,slots:[-1,6]})),[3,4,6,7]);
    assert.equal(reads,first,'a changed outfit should not trigger another permission scan');
    assert.deepEqual(ids(rank({...entry,id:2})),[3,4,6,9]);
    assert.deepEqual(ids(rank(entry,1)),[3,4,6,7,9]);
    assert.deepEqual(ids(rank(entry,0,items.slice(0,2))),[7]);
  });
  store.selectorTables=rules;
  assert.deepEqual(ids(withEquipmentIndexCache(store,()=>rank())),[3,4,6,7,9]);
  store.const.$shipTypes[3].api_equip_type={};assert.deepEqual(rank(),[]);
});

test('auxiliary orders match per-instance scores for stars, expansion, roles and 1-1',()=>{
  const {store,items,add}=setup();
  store.const.$exslotEquips=[21,27];
  store.const.$exslotEquipShips[803]={api_req_level:5,api_ship_ids:{1:1}};
  add(11,803,12,{api_houm:6,api_saku:6},null,4);add(12,803,12,{},2,5);
  add(13,804,21,{api_houg:1,api_tyku:5});add(14,805,27,{api_souk:6});add(15,806,27,{});
  withEquipmentIndexCache(store,()=>{
    for(const slot of ['ex',1])for(const first of [-1,13,11])for(const oneOne of [false,true]){
      const entry={id:1,slots:[first,-1],ex:-1},options={air:1,los:true,auxiliary:true,oneOne};
      const expected=items.filter(i=>canEquip(store,1,i.id,slot)&&(!i.sourceShipId||acceptsOtherSlot(store,1,i.id,slot))&&
        (!oneOne||i.master.api_houg>0||i.master.api_houm>0))
        .map(i=>({i,score:value.equipmentValue(store,entry,i,slot,options)})).filter(r=>r.score>0)
        .sort((a,b)=>b.score-a.score||store.info.equips[b.i.id].api_level-store.info.equips[a.i.id].api_level||a.i.id-b.i.id).map(r=>r.i);
      assert.deepEqual(value.rankEquipment(store,entry,items,slot,options),expected);
    }
  });
});

test('when scarce counts converge the previous stable order wins, without retaining assignments',()=>{
  const {store,items,add}=setup();
  store.info.ships[1].api_slot_ex=0;
  for(const id of [1,2,3]){
    store.const.$ships[id].api_stype=3;
    store.const.$ships[id].api_slot_num=1;
    store.info.ships[id].api_slot=[-1];
  }
  store.selectorTables={...rules,slotExclusions:[{shipMstIds:[2],slot:0,exclude:[21]},
    {shipMstIds:[3],slot:0,allowOnly:[21]}]};
  add(31,807,21,{api_houg:4});add(32,808,12,{api_houg:3});add(33,809,13,{api_houg:2});
  const run=order=>completeCombatLoadout(store,{fleet:1,ships:order.map(id=>({id,slots:[-1],ex:-1}))},items,{area:'1-1'}).ships.map(s=>s.slots[0]);
  withEquipmentIndexCache(store,()=>{
    assert.deepEqual(run([1,2,3]),[33,32,31]);
    assert.deepEqual(run([1,2]),[31,32]);
    assert.deepEqual(run([1,2,3]),[33,32,31]);
  });
});
