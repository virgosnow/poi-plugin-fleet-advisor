'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {fitTraining,assessTraining}=require('../../src/recommendation/loadout/air_raid_training');
const {emptyLoadout,availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {rocketBarrage}=require('../../src/domain/combat/anti_air_cutin');
const {projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {recommendNormalFleet,recommendNormalEquipment}=require('../../src/recommendation/normal');
function setup(types){
  const store=fixture();
  for(const [index,type] of types.entries()){
    const id=10+index;store.const.$ships[id]={...store.const.$ships[1],api_id:id,api_name:`训练舰${id}`,
      api_stype:type,api_ctype:999,api_aftershipid:'0',api_tyku:[80,80],api_slot_num:4,api_maxeq:[0,0,0,0]};
    store.info.ships[id]={...store.info.ships[1],api_id:id,api_ship_id:id,api_lv:index?30+index:20,api_slot:[-1,-1,-1,-1],
      api_onslot:[0,0,0,0],api_kyouka:[0,0,0,0,0],api_lucky:[30,30]};
    store.const.$shipTypes[type]={api_equip_type:{21:1}};
  }
  store.const.$equips[274]={api_id:274,api_name:'12cm30連装噴進砲改二',api_type:[0,0,21,21],api_tyku:8};
  store.const.$equips[38]={api_id:38,api_name:'测试机枪',api_type:[0,0,21,21],api_tyku:10};
  for(let i=0;i<24;i++)store.info.equips[101+i]={api_id:101+i,api_slotitem_id:i<6?274:38,api_level:0};
  return store;
}
const empty=(store,ids,held=[])=>emptyLoadout(store,{fleet:1,ships:ids.map(id=>({id}))},held);
test('submarine training reaches C while retaining the selected flagship and ignoring air superiority',()=>{
  const store=setup([13,14,13]),before=JSON.stringify(store);
  const args={area:'5-2',target:'C',routeKey:'guide:5-2-training-submarine',airGoal:'superiority',fixedShipIds:[10],
    heldSlots:[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}]};
  const result=recommendNormalFleet(store,args),row=result.recommendations.find(item=>item.routeKey===args.routeKey);
  assert(row);assert.equal(row.scheme.ships[0].id,10);assert(row.scheme.ships.every(item=>[13,14].includes(store.const.$ships[store.info.ships[item.id].api_ship_id].api_stype)));
  assert.equal(result.airGoal,'ignore');assert.equal(row.pathChance.probability,1);assert.equal(JSON.stringify(store),before);
});
test('barrage training fits and verifies every protected ship with distinct equipment',()=>{
  const store=setup([3,7,7,6,6]),ids=[10,11,12,13,14],held=[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}];
  const args={fixedShipIds:[10],heldSlots:held},before=JSON.stringify(store),fitted=fitTraining(store,empty(store,ids,held),availableEquipment(store),args);
  assert(fitted);assert.equal(fitted.ships[0].id,10);assert(assessTraining(store,fitted,args));
  for(const entry of fitted.ships.slice(1))assert.equal(rocketBarrage(projectShip(store,entry.id,entry),store).rate,1);
  const allocated=fitted.ships.flatMap(entry=>entry.slots.concat(entry.ex)).filter(id=>id>0);
  assert.equal(new Set(allocated).size,allocated.length);assert.equal(JSON.stringify(store),before);
  assert(!assessTraining(store,fitted,{}),'an arbitrary unprotected flagship must be explicitly chosen');
  const withoutOneRocket=availableEquipment(store).filter(item=>item.master.api_id!==274||item.id<104);
  assert.equal(fitTraining(store,empty(store,ids,held),withoutOneRocket,args),null);
});
test('one-click recommendation protects the manually selected training flagship with verified escorts',()=>{
  const store=setup([3,7,7,6,6]),held=[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}];
  const result=recommendNormalFleet(store,{area:'5-2',target:'C',routeKey:'guide:5-2-training-barrage',
    fixedShipIds:[10],heldSlots:held,airGoal:'superiority'});
  const row=result.recommendations.find(item=>item.routeKey==='guide:5-2-training-barrage');assert(row);
  assert.equal(row.scheme.ships[0].id,10);assert(row.scheme.ships.length>=5);
  assert(assessTraining(store,row.scheme,{fixedShipIds:[10],heldSlots:held}));
  assert.equal(result.airGoal,'ignore');
});
test('a manually selected barrage-capable flagship may train with four launchers reserved for escorts',()=>{
  const store=setup([7,7,7,6,6]);
  delete store.info.equips[105];delete store.info.equips[106];
  const held=[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}],args={area:'5-2',target:'C',
    routeKey:'guide:5-2-training-barrage',fixedShipIds:[10],heldSlots:held,airGoal:'ignore'};
  const result=recommendNormalFleet(store,args),row=result.recommendations.find(item=>item.routeKey===args.routeKey);
  assert(row);assert.equal(row.scheme.ships[0].id,10);assert.equal(row.scheme.ships.length,5);
  assert.equal(rocketBarrage(projectShip(store,10,row.scheme.ships[0]),store),null);
  for(const entry of row.scheme.ships.slice(1))assert.equal(rocketBarrage(projectShip(store,entry.id,entry),store).rate,1);
  assert(assessTraining(store,row.scheme,args));
  const refreshed=recommendNormalEquipment(store,{scheme:row.scheme,area:'5-2',target:'C',routeKey:args.routeKey,heldSlots:held});
  assert(assessTraining(store,refreshed.scheme,args));
});
test('a manually selected type 15 flagship is accepted by barrage escort training',()=>{
  const store=setup([15,7,7,6,6]),held=[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}];
  const args={area:'5-2',target:'C',routeKey:'guide:5-2-training-barrage',fixedShipIds:[10],heldSlots:held};
  const result=recommendNormalFleet(store,args),row=result.recommendations.find(item=>item.routeKey===args.routeKey);
  assert(row);assert.equal(row.scheme.ships[0].id,10);assert(assessTraining(store,row.scheme,args));
});
test('a barrage-capable training flagship uses spare equipment after the escorts are protected',()=>{
  const store=setup([7,7,7,6,6]),held=[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}];
  const args={fixedShipIds:[10],heldSlots:held};
  const fitted=fitTraining(store,empty(store,[10,11,12,13,14],held),availableEquipment(store),args);
  assert(fitted);for(const entry of fitted.ships)assert.equal(rocketBarrage(projectShip(store,entry.id,entry),store).rate,1);
});
for(const launchers of [1,2,3])test(`non-barrage flagship can train with ${launchers} protected escorts when launchers are scarce`,()=>{
  const store=setup([3,7,7,6,6]);for(let id=101+launchers;id<=106;id++)delete store.info.equips[id];
  const held=[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}];
  const args={area:'5-2',target:'C',routeKey:'guide:5-2-training-barrage',fixedShipIds:[10],heldSlots:held};
  const result=recommendNormalFleet(store,args),row=result.recommendations.find(item=>item.routeKey===args.routeKey);
  assert(row);assert.equal(row.scheme.ships[0].id,10);assert.equal(row.scheme.ships.length,launchers+1);
  assert(assessTraining(store,row.scheme,args));
  for(const entry of row.scheme.ships.slice(1))assert.equal(rocketBarrage(projectShip(store,entry.id,entry),store).rate,1);
});
test('a solo barrage-capable flagship can train with one launcher',()=>{
  const store=setup([7]);for(const id of Object.keys(store.info.ships))if(Number(id)!==10)delete store.info.ships[id];
  for(let id=102;id<=106;id++)delete store.info.equips[id];
  store.info.fleets[0].api_ship=[10,-1,-1,-1,-1,-1];
  const held=[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}];
  const args={area:'5-2',target:'C',routeKey:'guide:5-2-training-barrage',fixedShipIds:[10],heldSlots:held};
  const result=recommendNormalFleet(store,args),row=result.recommendations.find(item=>item.routeKey===args.routeKey);
  assert(row);assert.equal(row.scheme.ships.length,1);assert.equal(row.scheme.ships[0].id,10);
  assert.equal(rocketBarrage(projectShip(store,10,row.scheme.ships[0]),store).rate,1);
});
test('no launcher cannot produce an unprotected escort recommendation',()=>{
  const store=setup([3,7]);for(let id=101;id<=106;id++)delete store.info.equips[id];
  const held=[{id:10,pin:true,slots:[null,null,null,null],ex:null,keep:{}}];
  const args={area:'5-2',target:'C',routeKey:'guide:5-2-training-barrage',fixedShipIds:[10],heldSlots:held};
  const result=recommendNormalFleet(store,args);
  assert(!result.recommendations.some(item=>item.routeKey===args.routeKey));
});
test('two launchers can provide a verified barrage when available machine guns are insufficient',()=>{
  const store=setup([7]);
  for(const id of Object.keys(store.info.equips).map(Number))if(id>=103&&id<107||id>=109)delete store.info.equips[id];
  const fitted=fitTraining(store,empty(store,[10]),availableEquipment(store),{});
  assert(fitted);assert.equal(rocketBarrage(projectShip(store,10,fitted.ships[0]),store).rate,1);
  assert.equal(fitted.ships[0].slots.filter(id=>store.info.equips[id]?.api_slotitem_id===274).length,2);
});
test('unknown barrage chance and disallowed borrowed equipment never become a safe plan',()=>{
  const store=setup([7]),ids=[10];delete store.info.ships[10].api_lucky;
  assert.equal(fitTraining(store,empty(store,ids),availableEquipment(store),{fixedShipIds:ids}),null);
  store.info.ships[10].api_lucky=[30,30];store.info.ships[1].api_slot=[101,-1];store.info.fleets[0].api_ship=[1];
  const inventory=equipmentForFleet(availableEquipment(store),[{id:10}],{borrowIdleShips:true,borrowFleetShips:false});
  for(const item of inventory.filter(item=>item.master.api_id===274))if(item.id!==101)delete store.info.equips[item.id];
  const allowed=inventory.filter(item=>store.info.equips[item.id]);
  assert.equal(fitTraining(store,empty(store,ids),allowed,{fixedShipIds:ids}),null);
});
test('equipment refresh keeps the prior draft if barrage cannot be verified',()=>{
  const store=setup([7]),scheme=empty(store,[10]);delete store.info.ships[10].api_lucky;
  const before=JSON.stringify(scheme),result=recommendNormalEquipment(store,{scheme,area:'5-2',target:'C',routeKey:'guide:5-2-training-barrage'});
  assert.equal(JSON.stringify(result.scheme),before);assert.match(result.warnings[0],/保留当前装备/);
});
