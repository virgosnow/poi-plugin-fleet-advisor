'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const policy=require('../../src/recommendation/transport_farming');
const {recommendNormalFleet,recommendNormalEquipment}=require('../../src/recommendation/normal');
const {recommendedOptions}=require('../../src/domain/routes/route_plans');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');

test('2-2 A recovery uses the complete normal-node equipment list and floors the fleet total',()=>{
  const store=fixture();
  const add=(id,name,type)=>{store.info.equips[id]={api_id:id,api_slotitem_id:1000+id};
    store.const.$equips[1000+id]={api_id:1000+id,api_name:name,api_type:[0,0,type]};};
  add(101,'ドラム缶(輸送用)',30);add(102,'ドラム缶(輸送用)',30);
  add(103,'特二式内火艇',46);add(104,'大発動艇(R35＆フランス兵)',24);
  for(const [id,name] of [[105,'M4A1 DD'],[106,'特大発動艇＋戦車第11連隊'],
    [107,'特大発動艇＋III号戦車(北アフリカ仕様)'],[108,'特大発動艇＋チハ改']])add(id,name,24);
  const scheme={fleet:1,ships:[{id:1,slots:[101,103,105,106],ex:-1},{id:2,slots:[102,104,107,108],ex:-1}]};
  assert.deepEqual(policy.recovery(store,scheme),{drums:2,landing:2,bonus:7,min:17,max:27,conditional:true});
  scheme.ships[1].slots[0]=-1;assert.equal(policy.recovery(store,scheme).bonus,5,'one drum adds 1 after total-floor rounding');
  assert.equal(policy.resourceKind(store.const.$equips[1108]),null,'excluded tank variants do not count as landing craft');
  for(let i=200;i<220;i++)add(i,'大発動艇',24);
  const many={fleet:1,ships:[{id:1,slots:Array.from({length:20},(_,i)=>200+i),ex:-1}]};
  assert.equal(policy.recovery(store,many).max,60,'normal 2-2 A resource gains have no fixed cap');
});

test('transport variants preserve holds, opening torpedoes, aircraft and unique owned gear',()=>{
  const store=farmingFixture();
  store.const.$shipTypes[7].api_equip_type[24]=1;store.const.$shipTypes[13].api_equip_type[46]=1;
  store.const.$shipTypes[14].api_equip_type[46]=1;
  for(let id=301;id<305;id++){
    store.const.$equips[503]={api_id:503,api_name:'特二式内火艇',api_type:[0,0,46,46]};
    store.info.equips[id]={api_id:id,api_slotitem_id:503};
  }
  store.const.$equips[504]={api_id:504,api_name:'大発動艇',api_type:[0,0,24,24]};
  for(let id=305;id<309;id++)store.info.equips[id]={api_id:id,api_slotitem_id:504};
  const scheme={fleet:1,ships:[{id:4,slots:[101,102],ex:-1},{id:5,slots:[103,104],ex:-1},
    {id:6,slots:[105,106],ex:-1},{id:7,slots:[201,202],ex:-1},{id:8,slots:[203,204],ex:-1}]};
  const held=[{id:7,pin:true,keep:{0:true},slots:[201,null],ex:null}];
  const options=policy.variants(store,scheme,availableEquipment(store),held,24);assert(options.length);
  assert(options.some(row=>policy.recovery(store,row).bonus>0));
  assert(options.some(row=>policy.recovery(store,row).landing===2&&row.ships[3].slots[0]===201),
    'later slots are considered together even when an earlier replacement would fail');
  assert(options.some(row=>policy.recovery(store,row).landing>=3),'larger safe cargo combinations remain candidates');
  for(const option of options){
    const all=option.ships.flatMap(row=>[...row.slots,row.ex]).filter(id=>id>0);
    assert.equal(new Set(all).size,all.length);assert.equal(option.ships[3].slots[0],201);
    for(const row of option.ships.slice(0,3))assert(row.slots.some(id=>id>0&&store.info.equips[id].api_slotitem_id===501));
    for(const row of option.ships.slice(3))assert(row.slots.some(id=>id>0&&store.info.equips[id].api_slotitem_id===502));
  }
});

test('transport refits are rejected when sampled target sinks or both-kill outcomes decrease',()=>{
  const before={visits:32,seen:64,sunk:60,allSunk:28,severe:.1};
  assert(policy.preservesCombat(before,{...before,sunk:61,allSunk:29}));
  assert(!policy.preservesCombat(before,{...before,sunk:59}));
  assert(!policy.preservesCombat(before,{...before,allSunk:27}));
  assert(!policy.preservesCombat(before,{...before,severe:.3}));
  assert(!policy.preservesCombat(before,null));
});

test('transport recovery is valued only for the 2-2 task route',()=>{
  const store=fixture();store.const.$equips[501]={api_id:501,api_name:'大発動艇',api_type:[0,0,24]};
  store.info.equips[301]={api_id:301,api_slotitem_id:501};
  const option=recommendedOptions('2-2','B').find(row=>row.id==='2-2-transport-carriers');
  const route={area:'2-2',airControl:{fleetAirPower:{status:'range',slots:[]}}},scores={};
  const bare={fleet:1,ships:[{id:1,slots:[-1,-1],ex:-1}]};
  const carrying={fleet:1,ships:[{id:1,slots:[301,-1],ex:-1}]};
  assert.equal(policy.estimate(store,bare,route,option,scores).penalty-policy.estimate(store,carrying,route,option,scores).penalty,4000);
  assert.equal(policy.estimate(store,carrying,route,{id:'2-1-dual-carriers'},scores),null);
});

test('2-2 transport costs include the actual route and conservative fighter and strike losses',()=>{
  const store=fixture();store.const.$ships[1].api_fuel_max=40;store.const.$ships[1].api_bull_max=30;
  const scheme={fleet:1,ships:[{id:1,slots:[-1,-1],ex:-1}]};
  const route={area:'2-2',airControl:{fleetAirPower:{status:'range',slots:[
    {shipId:1,slot:0,aircraftType:8,planes:[24,24]},
    {shipId:1,slot:1,aircraftType:6,planes:[36,36]}]}}};
  const scores={routeAirReference:{nodes:[{id:'B',enemyAirPower:0}]},
    routeAirEstimate:{status:'estimated',paths:[{steps:[{node:'B',before:{min:12},aircraft:[{shipId:1,slot:0,planes:[20,23]}]}]}]}};
  const option=recommendedOptions('2-2','B').find(row=>row.id==='2-2-transport-carriers');
  const reading=policy.estimate(store,scheme,route,option,scores);
  assert(Math.abs(reading.fuel-8)<1e-9);assert(Math.abs(reading.ammo-6)<1e-9);
  assert.equal(reading.bauxite,30,'four strike planes and two fighters at five aluminium each');
  assert.equal(policy.aircraftLoss(route,{routeAirEstimate:{paths:[{steps:[]}]}}),null);
  assert.equal(policy.applies({id:'2-1-dual-carriers'}),false);
});

function farmingFixture(){
  const store=fixture(),types=[11,11,18,7,7,7,13,14];
  for(const [i,stype] of types.entries()){
    const id=i+1,ship=store.info.ships[id],master=store.const.$ships[id];
    master.api_stype=stype;master.api_ctype=100+id;master.api_aftershipid='0';
    master.api_fuel_max=stype===7?35:stype===13||stype===14?10:100;
    master.api_bull_max=stype===7?35:stype===13||stype===14?10:100;
    master.api_maxeq=stype===7?[18,12]:stype===13||stype===14?[0,0]:[36,24];
    ship.api_fuel=master.api_fuel_max;ship.api_bull=master.api_bull_max;
    ship.api_karyoku=stype===7?[40,40]:[80,80];
    store.const.$shipTypes[stype]={api_equip_type:{1:1,5:1,6:1,8:1}};
  }
  for(let id=101;id<125;id++){
    store.const.$equips[501]={api_id:501,api_name:'艦上攻撃機',api_type:[0,0,8,8],api_raig:8,api_tyku:1};
    store.info.equips[id]={api_id:id,api_slotitem_id:501,api_level:0,api_alv:7};
  }
  for(let id=201;id<209;id++){
    store.const.$equips[502]={api_id:502,api_name:'魚雷',api_type:[0,0,5,5],api_raig:8};
    store.info.equips[id]={api_id:id,api_slotitem_id:502,api_level:0};
  }
  return store;
}
test('2-2 transport recommendation considers lighter carriers and respects manual flagship',()=>{
  const store=farmingFixture(),before=JSON.stringify(store);
  const args={area:'2-2',target:'B',routeKey:'guide:2-2-transport-carriers',airGoal:'ignore'};
  const out=recommendNormalFleet(store,args),row=out.recommendations.find(item=>item.routeKey===args.routeKey);
  assert(row,JSON.stringify(out.reason));assert.equal(row.pathChance.probability,1);
  assert(row.route.ships.filter(ship=>ship.stype===7).length>=2,JSON.stringify(row.route.ships));
  assert.equal(row.route.ships.filter(ship=>[7,11,18].includes(ship.stype)).length,3,
    'avoid extra carriers when cheaper opening escorts are available');
  assert(row.route.ships.some(ship=>[13,14].includes(ship.stype)),JSON.stringify(row.route.ships));
  for(const ship of row.route.ships.filter(item=>[7,11,18].includes(item.stype))){
    const entry=row.scheme.ships.find(item=>item.id===ship.instanceId);
    assert(entry.slots.some(id=>id>0&&[7,8].includes(store.const.$equips[store.info.equips[id].api_slotitem_id].api_type[2])),
      'cost preference must not produce unarmed carriers');
  }
  const pinned=recommendNormalFleet(store,{...args,heldSlots:[{id:1,pin:true,keep:{},slots:[null,null],ex:null}]});
  const picked=pinned.recommendations.find(item=>item.routeKey===args.routeKey);assert(picked,JSON.stringify(pinned.reason));
  assert.equal(picked.scheme.ships[0].id,1,'manual flagship must not be replaced');
  assert.equal(evaluateNormalRoute(store,{area:'2-2',target:'B',scheme:picked.scheme}).probability,1);
  assert.equal(JSON.stringify(store),before,'recommendations are read-only');
});

test('transport equipment fitting retains locked slots and considers combat-approved cargo variants',()=>{
  const store=farmingFixture();
  for(const ship of Object.values(store.info.ships))Object.assign(ship,{api_maxhp:60,api_nowhp:60,api_soukou:[35,35],
    api_kyouka:[0,0,0,0],api_lucky:[20,20],api_kaihi:[60,60]});
  for(const master of Object.values(store.const.$ships))master.api_leng=2;
  for(const type of [13,14])store.const.$shipTypes[type].api_equip_type[46]=1;
  store.const.$equips[503]={api_id:503,api_name:'特二式内火艇',api_type:[0,0,46,46]};
  for(let id=301;id<305;id++)store.info.equips[id]={api_id:id,api_slotitem_id:503,api_level:0};
  const args={area:'2-2',target:'B',routeKey:'guide:2-2-transport-carriers',airGoal:'ignore'};
  const initial=recommendNormalFleet(store,args).recommendations[0];assert(initial);
  const sub=initial.scheme.ships.find(row=>[13,14].includes(store.const.$ships[store.info.ships[row.id].api_ship_id].api_stype));assert(sub);
  const torpedo=sub.slots.find(id=>store.info.equips[id]?.api_slotitem_id===502);assert(torpedo);
  const index=sub.slots.indexOf(torpedo),slots=sub.slots.map((id,i)=>i===index?id:null);
  const held=[{id:sub.id,pin:true,keep:{[index]:true},slots,ex:null}];
  // The synthetic fleet lacks the full game master data needed for the combat
  // model; isolate the fitting pipeline with an explicitly approved reading.
  const previous=policy.combatReference;
  policy.combatReference=()=>({visits:32,seen:64,sunk:64,allSunk:32,severe:0});
  let result;try{result=recommendNormalEquipment(store,{...args,scheme:initial.scheme,heldSlots:held});}
  finally{policy.combatReference=previous;}
  assert.equal(result.scheme.ships.find(row=>row.id===sub.id).slots[index],torpedo);
  assert.equal(evaluateNormalRoute(store,{area:'2-2',target:'B',scheme:result.scheme}).probability,1);
  assert(policy.recovery(store,result.scheme).bonus>0,'safe transport gear should survive equipment-only refitting');
});
