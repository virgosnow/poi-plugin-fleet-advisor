'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {context}=require('../../src/recommendation/context');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {armoredAlternatives,armoredCount}=require('../../src/recommendation/armored_carriers');

function carriers(){
  const store=fixture();
  for(const [id,stype,capacity] of [[1,11,[30,24,20,12]],[2,11,[30,24,20,12]],
    [3,18,[36,24,18,12]],[4,18,[36,24,18,12]],[5,7,[36,24,18,12]]]){
    Object.assign(store.const.$ships[id],{api_stype:stype,api_slot_num:4,api_maxeq:capacity});
    Object.assign(store.info.ships[id],{api_slot:[-1,-1,-1,-1,-1],api_onslot:capacity.slice(),api_slot_ex:-1});
    store.const.$shipTypes[stype]={api_equip_type:{6:1,7:1,8:1,9:1,39:1}};
  }
  store.const.$exslotEquips=[39];
  store.info.ships[4].api_karyoku=[80,80];
  for(const [n,type] of [8,7,6,9,39].entries()){
    const mid=9000+n;
    store.const.$equips[mid]={api_id:mid,api_type:[0,0,type,type],api_name:`Gear ${n}`};
    for(const id of [101+n,201+n])store.info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:0};
  }
  const scheme={fleet:1,ships:[{id:1,slots:[101,102,103,104],ex:105},
    {id:6,slots:[-1,-1],ex:-1},{id:2,slots:[201,202,203,204],ex:205}]};
  return {store,scheme};
}
const roster=store=>context(store,{},1).roster;
const ids=scheme=>scheme.ships.map(s=>s.id);

test('bounded class-based trials cover each CV and a legal pair, preserving all other positions',()=>{
  const {store,scheme}=carriers(),before=structuredClone({store,scheme});
  const results=armoredAlternatives(store,scheme,roster(store));
  assert.equal(results.length,4);
  assert.deepEqual(results.slice(0,3).map(ids),[[4,6,2],[1,6,4],[4,6,3]]);
  for(const option of results){
    assert.equal(option.fleet,1);
    assert.deepEqual(option.ships[1],scheme.ships[1]);
    const items=option.ships.flatMap(e=>[...e.slots,e.ex]).filter(id=>id>0);
    assert.equal(new Set(items).size,10);
  }
  assert.deepEqual({store,scheme},before);
  assert.equal(armoredCount({route:{ships:[{stype:18},{stype:11},{stype:7},{stype:18}]}}),2);
  assert.equal(armoredCount({}),0);
});

test('retains equal gear and a fighter swap using upgraded capacities and actual slot count',()=>{
  const {store,scheme}=carriers();
  store.const.$ships[4].api_maxeq=[36,18,18,12];
  store.info.ships[4].api_onslot_max=[36,26,18,12];
  store.info.ships[3].api_situation=2;
  const results=armoredAlternatives(store,scheme,roster(store),{heldSlots:[{id:1,pin:true}]});
  assert.deepEqual(results.map(s=>s.ships[2]),[{id:4,slots:[201,202,203,204],ex:205},
    {id:4,slots:[201,203,202,204],ex:205}]);
  for(const option of results)assert.deepEqual(option.ships[0],scheme.ships[0]);
});

test('honors kept equipment, fixed IDs, unavailable hulls and duplicate families',()=>{
  const {store,scheme}=carriers();
  const heldSlots=[null,null,{id:2,holdPosition:false,keep:{ex:true},ex:205}];
  assert.deepEqual(armoredAlternatives(store,scheme,roster(store),{heldSlots,lockedIds:new Set([1])}),[]);
  store.const.$ships[4].api_yomi=store.const.$ships[3].api_yomi='same';
  const singles=armoredAlternatives(store,scheme,roster(store));
  assert(singles.length>0);
  assert(singles.every(s=>ids(s).filter(id=>[3,4].includes(id)).length===1));
  store.const.$ships[2].api_yomi='same';
  assert.deepEqual(armoredAlternatives(store,scheme,roster(store),{heldSlots}),[]);
  assert.deepEqual(armoredAlternatives(store,{fleet:1,ships:[{id:5,slots:[],ex:-1}]},roster(store)),[]);
  store.info.repairs=[3,4];
  assert.deepEqual(armoredAlternatives(store,scheme,roster(store)),[]);
});

test('borrowing is scoped after the swap; unavailable deck and expansion gear leave clean refit slots',()=>{
  const {store,scheme}=carriers();
  Object.assign(store.info.ships[1],{api_slot:[101,102,103,104,-1],api_slot_ex:105});
  store.info.fleets[0].api_ship=[1,6,2];
  const inventory=availableEquipment(store),lockedIds=new Set([2]);
  const restricted=armoredAlternatives(store,scheme,roster(store),{lockedIds,inventory,
    automaticFilters:{borrowFleetShips:false,borrowIdleShips:true}});
  assert(restricted.length);
  for(const option of restricted){
    assert.deepEqual(option.ships[0].slots,[-1,-1,-1,-1]);
    assert.equal(option.ships[0].ex,-1);
    assert.deepEqual(option.ships.slice(1),scheme.ships.slice(1));
  }
  const [allowed]=armoredAlternatives(store,scheme,roster(store),{lockedIds,inventory});
  assert.deepEqual(allowed.ships[0],{...scheme.ships[0],id:4});
});

test('a held escort cannot silently lose gear owned by the outgoing carrier',()=>{
  const {store,scheme}=carriers();
  store.info.ships[1].api_slot_ex=205;
  const options={automaticFilters:{allowEquipmentBorrowing:false},heldSlots:[null,null,{id:2,keep:{ex:true},ex:205}]};
  assert.deepEqual(armoredAlternatives(store,scheme,roster(store),options),[]);
});

test('smaller decks preserve distinct roles, reject illegal gear and never put aircraft on zero slots',()=>{
  const {store,scheme}=carriers();
  scheme.ships[0].slots=[101,102,201,103,104];
  scheme.ships.pop();
  store.const.$ships[1].api_slot_num=5;
  store.const.$ships[1].api_maxeq=[30,24,20,12,6];
  store.info.ships[4].api_slot_ex=0;
  const [shorter]=armoredAlternatives(store,scheme,roster(store));
  assert.deepEqual(shorter.ships[0],{id:4,slots:[101,102,103,104],ex:-1});
  store.const.$ships[4].api_maxeq=[36,24,0,0];
  store.const.$equipShip[4]={api_equip_type:{8:null,6:null,9:null}};
  const [restricted]=armoredAlternatives(store,scheme,roster(store).filter(r=>r.id!==3));
  assert.deepEqual(restricted.ships[0],{id:4,slots:[101,103,-1,-1],ex:-1});
});
