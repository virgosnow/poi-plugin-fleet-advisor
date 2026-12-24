'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {nightLoadout,nightReadiness,doubleAttack}=require('../../src/recommendation/loadout/night_equipment');
const {availableEquipment,completeCombatLoadout,emptyLoadout,explainLoadout}=require('../../src/recommendation/loadout/loadout_policy');

function setup(){
  const store=fixture(),ship=store.info.ships[1];
  Object.assign(ship,{api_slot:[-1,-1,-1],api_onslot:[0,0,0],api_slot_ex:-1});
  Object.assign(store.const.$ships[1],{api_slot_num:3,api_maxeq:[0,0,0]});
  store.const.$shipTypes[3]={api_equip_type:{1:1,2:1,4:1,5:1,12:1,32:1,38:1}};
  store.const.$exslotEquips=[1,2,4,5,32,38];
  // Different equipment and icon categories intentionally: a high-angle
  // main gun remains a main gun; an icon alone does not make one.
  for(const [id,type,icon,fire] of [[101,1,16,5],[102,2,2,6],[103,38,3,99],
    [104,4,16,50],[105,4,4,50],[106,5,5,0],[107,32,5,0],[108,12,1,1]]){
    store.info.equips[id]={api_id:id,api_slotitem_id:1000+id,api_level:0};
    store.const.$equips[1000+id]={api_id:1000+id,api_type:[0,0,type,icon],api_name:`装备${id}`,api_houg:fire};
  }
  return store;
}
const scheme=entry=>({fleet:1,ships:[entry]});
function normalize(store,entry,keep={}){
  const result=nightLoadout(store,scheme(entry),availableEquipment(store),{normalizeGuns:true,heldSlots:[{...entry,keep}]});
  return result?.ships[0]||entry;
}

test('night readiness and explanations use the full surface recipe, including expansion guns and type 32',()=>{
  const store=setup();
  for(const [slots,ex,expected] of [
    [[101,108,-1],104,true],[[103,108,-1],101,true],[[104,105,-1],107,true],
    [[101,104,-1],105,true],[[101,102,-1],103,false],[[101,103,-1],104,false],
    [[101,102,-1],107,false],[[101,107,-1],104,false],[[104,108,-1],-1,false]
  ]){
    const entry={id:1,slots,ex};
    assert.equal(doubleAttack(store,entry),expected,JSON.stringify(entry));
    assert.equal(nightReadiness(store,scheme(entry)).doubleAttackShips,Number(expected));
    const rows=explainLoadout(store,entry,{kind:'manual'}).rows;
    assert.equal(rows[0].reason.includes('夜战连击'),expected);
  }
});

test('initial fitting counts existing guns in either slot without introducing new secondary or type 38 candidates',()=>{
  const store=setup(),inventory=availableEquipment(store);
  for(const [slots,ex] of [[[],104],[[],101],[[],103],[[101],104],[[104],101],[[103,104],-1],[[103],-1],[[104,105],-1],[[],-1]]){
    const held={id:1,slots,ex,keep:{...Object.fromEntries(slots.map((_,k)=>[k,true])),ex:true}};
    const seed=emptyLoadout(store,scheme(held),[held]);
    const result=completeCombatLoadout(store,seed,inventory,{area:'1-1',heldSlots:[held]}).ships[0];
    assert.equal(result.ex,ex);assert.deepEqual(result.slots.slice(0,slots.length),slots);
    assert(doubleAttack(store,result),JSON.stringify(result));
    const assigned=result.slots.slice(slots.length).filter(id=>id>0&&id!==108);
    assert(assigned.every(id=>[101,102].includes(id)));
    assert.equal(assigned.length,2-slots.length-Number(ex>0));
  }
});

test('omitted expansion inherits the observed gun but an explicit empty expansion does not',()=>{
  const store=setup();store.info.ships[1].api_slot_ex=104;
  const entry={id:1,slots:[101,108,-1]};
  assert(doubleAttack(store,entry));assert.deepEqual(normalize(store,entry),entry);
  const filled=completeCombatLoadout(store,scheme(entry),availableEquipment(store),{area:'1-1'}).ships[0];
  assert.equal(filled.ex,104);assert.deepEqual(filled.slots,entry.slots);
  assert(!doubleAttack(store,{...entry,ex:-1}));
  assert.equal(normalize(store,{...entry,ex:-1}).slots[2],102);
});

test('normalization preserves valid doubles, adds only the missing main, and removes unlocked torpedoes',()=>{
  const store=setup();
  for(const [slots,ex] of [[[101,108,-1],104],[[104,108,-1],103],[[103,104,-1],-1],[[104,105,107],-1]]){
    const entry={id:1,slots,ex};
    assert.equal(nightLoadout(store,scheme(entry),availableEquipment(store),{normalizeGuns:true}),null);
  }
  for(const ex of [101,103,104]){
    const next=normalize(store,{id:1,slots:[-1,-1,-1],ex});
    assert.deepEqual(next.slots,[102,-1,-1]);assert.equal(next.ex,ex);assert(doubleAttack(store,next));
  }
  const entry={id:1,slots:[101,107,-1],ex:104};
  assert.deepEqual(normalize(store,entry),{...entry,slots:[101,-1,-1]});
  assert.deepEqual(normalize(store,entry,{1:true}),entry);
  const torpedoEx={id:1,slots:[101,103,-1],ex:107};
  assert.deepEqual(normalize(store,torpedoEx),{...torpedoEx,ex:-1});
  assert.deepEqual(normalize(store,torpedoEx,{ex:true}),torpedoEx);
});

test('normalization removes an excess gun without overriding a later lock or an expansion lock',()=>{
  const store=setup();
  for(const ex of [103,104]){
    const entry={id:1,slots:[101,102,-1],ex};
    assert.deepEqual(normalize(store,entry),{...entry,ex:-1});
    const held=normalize(store,entry,{0:true,ex:true});
    assert.deepEqual(held,{...entry,slots:[101,-1,-1]});assert(doubleAttack(store,held));
    assert.deepEqual(normalize(store,entry,{0:true,1:true,ex:true}),entry);
  }
  const late={id:1,slots:[101,102,103],ex:-1},keep={2:true};
  const result=completeCombatLoadout(store,scheme(normalize(store,late,keep)),availableEquipment(store),
    {area:'1-1',heldSlots:[{...late,keep}]}).ships[0];
  assert.deepEqual(result.slots,[101,108,103]);assert(doubleAttack(store,result));
  const empty={id:1,slots:[-1,-1,-1],ex:104};
  assert.deepEqual(normalize(store,empty,{0:true,1:true,2:true,ex:true}),empty);
});
