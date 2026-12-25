'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {variants,applicable}=require('../../src/recommendation/loadout/balloon_fitting');
function setup(){
  const store=fixture();
  store.const.$shipTypes[2]={api_equip_type:{1:1,54:1}};
  store.const.$equips[513]={api_id:513,api_name:'阻塞気球',api_type:[0,0,54,55]};
  store.const.$equips[1]={api_id:1,api_name:'主炮',api_type:[0,0,1,1]};
  for(const id of [201,202,203])store.info.equips[id]={api_slotitem_id:513,api_level:0};
  for(const id of [301,302,303])store.info.equips[id]={api_slotitem_id:1,api_level:0};
  const inventory=[201,202,203,301,302,303].map(id=>({id,master:store.const.$equips[store.info.equips[id].api_slotitem_id]}));
  const scheme={fleet:1,ships:[2,3,4].map((id,i)=>({id,slots:[301+i,-1],ex:-1}))};
  const profile={area:'4-3',routePaths:[{nodes:['D','N']}],mapPreview:{nodes:[{id:'D',kind:'battle'},{id:'N',kind:'battle'}]}};
  return {store,inventory,scheme,profile};
}
test('balloon candidates only use confirmed nodes actually on the selected route',()=>{
  const f=setup();
  assert(applicable(f.profile));
  assert(applicable({...f.profile,area:'4-5',routePaths:[{nodes:['T']}],mapPreview:{nodes:[{id:'T',kind:'battle'}]}}));
  assert(!applicable({...f.profile,routePaths:[{nodes:['D']}]}));
  assert(!applicable({...f.profile,area:'7-5'}));
  assert(!applicable({...f.profile,mapPreview:{nodes:[{id:'N',kind:'aerialRaid'}]}}));
});
test('balloon variants respect slots, holds, ownership, fleet-wide count and inventory',()=>{
  const f=setup(),before=JSON.stringify([f.store,f.scheme]);
  const found=variants(f.store,f.scheme,f.inventory,{profile:f.profile});
  const counts=found.map(s=>s.ships.filter(e=>e.slots.some(id=>[201,202,203].includes(id))).length);
  assert(counts.includes(1));assert(counts.includes(2));assert(counts.includes(3));
  for(const row of found){
    const ids=row.ships.flatMap(ship=>ship.slots).filter(id=>id>0);
    assert.equal(new Set(ids).size,ids.length);
  }
  assert.equal(JSON.stringify([f.store,f.scheme]),before);
  const holds=f.scheme.ships.map(ship=>({id:ship.id,keep:{0:true,1:true}}));
  assert.deepEqual(variants(f.store,f.scheme,f.inventory,{profile:f.profile,heldSlots:holds}),[]);
  const absent=f.inventory.filter(item=>item.master.api_id!==513);
  assert.deepEqual(variants(f.store,f.scheme,absent,{profile:f.profile}),[]);
  const restricted=f.inventory.map(item=>item.master.api_id===513?{...item,sourceShipId:2}:item);
  // Inventory filtering is performed by the caller; source-slot restrictions
  // still use the same equipment eligibility checks as normal fitting.
  assert(variants(f.store,f.scheme,restricted,{profile:f.profile}).length>0);
  const existing={...f.scheme,ships:f.scheme.ships.map((s,i)=>({...s,slots:[s.slots[0],201+i]}))};
  assert.deepEqual(variants(f.store,existing,f.inventory,{profile:f.profile}),[],'three ships already reach the cap');
});

for(const [area,routeKey] of [['4-3','guide:4-3-02'],['4-5','guide:4-5-05']]){
  test(`${area} fleet recommendation admits balloon outfits as route-checked candidates`,{timeout:60000},()=>{
    const path=require('node:path'),root=path.resolve(__dirname,'../..'),load=name=>require(path.join(root,name));
    const store=load('tools/bench/benchmark-normal-synthetic.cjs').inventory(load);
    store.const.$equips[513]={api_id:513,api_name:'阻塞気球',api_type:[0,0,54,55],api_houk:1};
    store.info.equips[999999]={api_id:999999,api_slotitem_id:513,api_level:0};
    for(const type of Object.values(store.const.$shipTypes))type.api_equip_type[54]=1;
    const result=load('src/recommendation/normal').recommendNormalFleet(store,{area,target:'boss',fleet:1,
      airGoal:'superiority',routeKey,fixedShipIds:[],excludedShipIds:[],heldSlots:[]});
    assert(result.recommendations.length>0);
    assert(result.search.balloonRefinement.generated>0);
    assert(result.search.balloonRefinement.eligible>0);
  });
}
