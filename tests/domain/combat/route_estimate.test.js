'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const make=require('../../helpers/workbench_fixture');
const {previewForMap}=require('../../../src/domain/routes/sortie_profile');
const plans=require('../../../src/domain/routes/route_plans');
const {evaluateRoute,enemyFormation,groundReferenceSlots,laterBattleExists,advanceSupply}=require('../../../src/domain/combat/route_estimate');
const {routeEncounters}=require('../../../src/domain/combat/combat_encounters');
const {projectedHull}=require('../../../src/domain/combat/combat_projection');
const {nodeThreat,equipmentLookup}=require('../../../src/domain/combat/combat_threat');
function fixture({fire=35,torpedo=30,armor=15,hp=35,type=2,count=1}={}){
  const store=make(),ships=[];
  for(let id=1;id<=count;id++){
    const ship=store.info.ships[id],master=store.const.$ships[id];
    Object.assign(ship,{api_maxhp:hp,api_nowhp:hp,api_soukou:[armor,armor],api_karyoku:[fire,fire],
      api_raisou:[torpedo,torpedo],api_kyouka:[0,0,0,0],api_lucky:[20,20],api_kaihi:[60,60]});
    Object.assign(master,{api_stype:type,api_houg:[fire,fire],api_raig:[torpedo,torpedo],api_leng:2});
    ships.push({id,slots:ship.api_slot.slice(),ex:-1});
  }
  return {store,scheme:{fleet:1,ships}};
}
function profile(area,name){
  const option=plans.recommendedOptions(area).find(row=>row.name===name);
  const map=previewForMap(area,{paths:plans.optionPaths(option),phase:option.phase});
  return {...map,referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
}
const assess=(f,p,options={})=>evaluateRoute(f.store,f.scheme,p,{route:{area:p.area},now:()=>0,...options});
test('sortie steel includes launches on visited nodes and the final base debit once per sample',t=>{
  const battle=require('../../../src/domain/combat/combat_battle');
  const f=fixture({type:18,hp:50}),p=profile('1-1','雷巡流');
  const {info,const:m}=f.store;
  info.resources={steel:1000};
  m.$ships[1].api_maxeq=[18,0];m.$shipTypes[18]={api_equip_type:{57:1}};
  m.$equips[199]={api_id:199,api_name:'噴式景雲改',api_type:[0,0,57,57],api_tyku:6,api_baku:15};
  info.equips[101]={api_id:101,api_slotitem_id:199,api_level:0,api_alv:7};
  info.ships[1].api_onslot=[18,0];info.ships[1].api_slot=[101,-1];
  f.scheme.ships[0].slots=[101,-1];
  let retire=true;
  t.mock.method(battle,'runScenario',(prep,_rng,opts)=>{
    if(opts.landBaseState)opts.landBaseState.steelSpent=(opts.landBaseState.steelSpent||0)+5;
    return {status:'estimated',ownHp:opts.initialHp,enemyHp:prep.foes.map(()=>0),
      enemyLost:1,severe:retire,damageByEnemy:prep.foes.map(()=>0)};
  });
  const result=assess(f,p,{samples:32});
  assert.equal(result.status,'estimated',JSON.stringify(result.reasons));
  assert.equal(result.diagnostics.cost.steel,32*(50+5));
  retire=false;
  const through=assess(f,p,{samples:32});
  assert(through.diagnostics.cost.steel>32*(50+10));
});
test('repair accumulation charges the additional dock bill once per ship, including large scratch totals',()=>{
  const {bill,repairTable,recordRepair}=require('../../../src/domain/fleet/repair_cost');
  assert.deepEqual(bill(300,28),{fuel:268,steel:504});
  assert.deepEqual(bill(15,1),{fuel:0,steel:0});
  const fleet=[{id:1,hp:100,initialHp:100},{id:2,hp:30,initialHp:29}];
  const table=repairTable(fleet,id=>id===1?300:15);
  const totals={repairFuel:0,steel:0,buckets:0};
  recordRepair(table,[100,29],totals);
  recordRepair(table,[72,28],totals);
  assert.deepEqual(totals,{repairFuel:268,steel:505,buckets:0});
  assert.equal(repairTable(fleet,()=>undefined),null);
  assert.equal(repairTable([{...fleet[0],hpEstimated:true}],()=>300),null);
});
test('one bucket per new medium or heavy damage, including exact half HP and no repeat charges',()=>{
  const {repairTable,recordRepair}=require('../../../src/domain/fleet/repair_cost');
  const table=repairTable([31,31,32,32,16].map((hp,i)=>({id:i,hp:i===4?32:hp,initialHp:hp})),()=>15);
  const totals={repairFuel:0,steel:0,buckets:0};
  recordRepair(table,[16,15,16,8,1],totals);
  assert.equal(totals.buckets,3);
});
test('port HP never changes simulated repairs or the bucket at exactly half HP',t=>{
  const f=fixture({hp:40}),p={...profile('1-1','雷巡流'),routePaths:[{nodes:['C']}]};
  const ship=f.store.info.ships[1];
  Object.assign(f.store.const.$ships[1],{api_fuel_max:100,api_bull_max:100});
  t.mock.method(require('../../../src/domain/combat/combat_battle'),'runScenario',(prep,rng,opts)=>{
    assert.equal(prep.allies[0].initialHp,40);
    return {status:'estimated',ownHp:[20],enemyHp:prep.foes.map(()=>0),enemyLost:1,severe:false,damageByEnemy:prep.foes.map(()=>0)};
  });
  for(const hp of [40,39,20,1,undefined]){
    ship.api_nowhp=hp;
    const result=assess(f,p);
    assert.equal(result.status,'estimated');
    const {repairFuel,steel,buckets}=result.diagnostics.cost;
    assert.deepEqual([repairFuel,steel,buckets],[64*32,120*32,32]);
    assert.equal(ship.api_nowhp,hp);
  }
  delete ship.api_maxhp;
  assert.equal(assess(f,p).status,'unknown');
});
test('simulated supply stops at the last battle and caps night and special ammo per ship',()=>{
  const {recordSupply}=require('../../../src/domain/combat/route_supply');
  const totals={fuel:0,ammo:0};
  const remaining=[.1,.6].map(ammo=>({fuel:.4,ammo,capacity:{fuel:100,ammo:100}}));
  assert(recordSupply(remaining,1,[.24,0],totals));
  assert.deepEqual(totals,{fuel:120,ammo:150});
  assert.equal(recordSupply([{...remaining[0],fuel:null}],0,null,totals),false);
});
test('B-or-better reference uses the current battle HP and includes flagship, A and damage-gauge wins',()=>{
  const {bVictoryReference}=require('../../../src/domain/combat/route_estimate');
  const foes=[{hp:100},{hp:50},{hp:50},{hp:50},{hp:50},{hp:50}];
  const before=[20,40],healthy=[20,40];
  assert.equal(bVictoryReference(before,healthy,foes,[0,50,50,50,50,50]),true,'flagship sunk');
  assert.equal(bVictoryReference(before,healthy,foes,[100,0,0,0,0,50]),true,'A without flagship');
  assert.equal(bVictoryReference(before,[17,40],foes,[50,50,50,50,50,50]),true,'gauge victory');
  assert.equal(bVictoryReference(before,[10,40],foes,[50,50,50,50,50,50]),false,'insufficient gauge');
  assert.equal(bVictoryReference(before,healthy,foes,foes.map(foe=>foe.hp)),false,'zero damage is not B');
  assert.equal(bVictoryReference(before,[0,40],foes,[0,50,50,50,50,50]),null,'friendly sinking is not guessed');
});
test('B-or-better recording is optional and counts each completed target battle',t=>{
  const battle=require('../../../src/domain/combat/combat_battle');
  const f=fixture({hp:40}),p={...profile('1-1','雷巡流'),routePaths:[{nodes:['C']}]};
  t.mock.method(battle,'runScenario',(prep,_rng,opts)=>({status:'estimated',ownHp:opts.initialHp,
    enemyHp:prep.foes.map((foe,i)=>i===0?0:foe.hp),enemyLost:.5,severe:false,damageByEnemy:prep.foes.map(()=>0)}));
  const ordinary=assess(f,p,{samples:32}),recorded=assess(f,p,{samples:32,recordBVictory:true});
  assert.equal(ordinary.diagnostics.target.bOrBetter,undefined);
  assert.equal(recorded.diagnostics.target.bOrBetter,32);
  assert.equal(recorded.diagnostics.journeys.samples,32);
});
test('multiple recorded enemy formations retain a conservative phase-aware reference',()=>{
  const formations={formation:['単縦','単横']};
  assert.equal(enemyFormation(formations,[{submarine:false}],'battle'),'単縦');
  assert.equal(enemyFormation(formations,[{submarine:true}],'battle'),'単横');
  assert.equal(enemyFormation({formation:[]},[],'battle'),undefined);
});
test('route preparation passes the selected node and the actual equipped balloon',t=>{
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.prepareBattle;
  const air=require('../../../src/domain/combat/combat_air_asw');
  const f=fixture(),base=profile('3-5','上路洗地流');
  f.store.const.$equips[513]={api_id:513,api_name:'阻塞気球',api_type:[0,0,64,0],api_houk:1};
  f.store.info.equips[50001]={api_id:50001,api_slotitem_id:513,api_level:0};
  f.scheme.ships[0].slots[0]=50001;
  const states=[];
  // Isolate route-to-battle plumbing from incomplete enemy aircraft records.
  t.mock.method(air,'deriveEnemyAir',()=>({status:'estimated',attacks:[]}));
  t.mock.method(battle,'prepareBattle',(...args)=>{
    const result=original(...args);
    if(args[2]?.nodeId==='H')states.push(result.balloon);
    return result;
  });
  const result=assess(f,{...base,routePaths:[{nodes:['H']}],targetNodes:['H']},{samples:32});
  assert(states.length>0,JSON.stringify(result));
  assert(states.every(row=>row?.status==='active'&&row.ships===1&&row.multiplier===1.02));
});
test('observed enemy variants are sampled per sortie and A rank follows the actual enemy fleet size',t=>{
  const distribution=require('../../../src/domain/combat/encounter_distribution');
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const node=require('../../../data/sortie/encounters/1-1.json').nodes.C;
  const form=require('../../../src/domain/combat/combat_encounters').formationRecords(node).formations[0];
  const five={...form,key:'five',ships:[...form.ships,form.ships[1],form.ships[2]]};
  const six={...form,key:'six',ships:[...five.ships,form.ships[1]]};
  const sample={total:2,rows:[{count:1,formation:five},{count:1,formation:six}]};
  t.mock.method(distribution,'distribution',(_store,_area,n)=>n.id==='C'?sample:null);
  let fiveCount=0,sixCount=0;
  t.mock.method(battle,'runScenario',(prep,rng,options)=>{
    if(!options?.initialHp)return original(prep,rng,options);
    if(prep.includeNight){if(prep.foes.length===5)fiveCount++;else if(prep.foes.length===6)sixCount++;}
    return {status:'estimated',ownHp:options.initialHp,enemyHp:prep.foes.map((foe,i)=>i<3?0:foe.hp),
      enemyLost:.5,severe:false,specialUsed:false,damageByEnemy:prep.foes.map(()=>0)};
  });
  const f=fixture({hp:40}),p=profile('1-1','雷巡流');
  const result=assess(f,p,{samples:64});
  assert.equal(result.status,'estimated',result.reasons?.join('；'));
  assert(fiveCount>0&&sixCount>0);assert.equal(fiveCount+sixCount,64);
  assert.equal(result.diagnostics.target.aOrBetter,fiveCount);
  assert.equal(result.diagnostics.target.sVictories,0);
});
test('sampled Boss identities, residual subs and three taiha resume without relabeling victories',t=>{
  const distribution=require('../../../src/domain/combat/encounter_distribution');
  const battle=require('../../../src/domain/combat/combat_battle');
  const f=fixture({count:3,hp:40}),p={...profile('1-1','雷巡流'),routePaths:[{nodes:['C']}]},checkpoints={};
  const form=routeEncounters(p).nodes.find(node=>node.id==='C').formations[0];
  const sub=require('../../../src/domain/combat/combat_encounters').enemyRecord({apiId:1531,apiIdStatus:'verified(kcnav)'});
  const rows=['単縦','複縦'].map((name,i)=>({count:1,formation:{...form,key:'sample:'+i,formation:[name],ships:[...form.ships,sub]}}));
  t.mock.method(distribution,'distribution',()=>({total:2,rows}));
  let calls=0;
  t.mock.method(battle,'runScenario',(prep,_rng,opts)=>{
    if(opts?.initialHp)calls++;
    const clear=prep.enemyFormation==='lineAhead';
    return {status:'estimated',ownHp:[10,10,clear?10:11],enemyHp:prep.foes.map(foe=>!clear&&foe.submarine?1:0),
      enemyLost:clear?1:.95,severe:true,damageByEnemy:prep.foes.map(()=>0)};
  });
  const first=assess(f,p,{samples:256,checkpoints});
  assert.equal(first.status,'estimated',first.reasons?.join('；'));
  const saved=structuredClone(checkpoints),resumed=assess(f,p,{samples:1024,checkpoints});
  assert.equal(calls,1024);assert.deepEqual(checkpoints,saved);
  assert.deepEqual(resumed,assess(f,p,{samples:1024}));
  const [clear,partial]=resumed.diagnostics.target.encounters;
  assert.deepEqual(clear.enemyIds,partial.enemyIds);assert.equal(clear.enemyIds.at(-1),1531);
  assert.equal(clear.enemyFormation,'lineAhead');assert.equal(partial.enemyFormation,'doubleLine');
  assert(clear.visits>0&&partial.visits>0);assert.equal(clear.visits+partial.visits,1024);
  assert.equal(clear.sVictories,clear.visits);assert.equal(clear.threeOrMoreSevere,clear.visits);assert.equal(clear.residualSubmarine,0);
  assert.equal(partial.residualSubmarine,partial.visits);assert.equal(partial.threeOrMoreSevere,0);
  assert.equal(partial.sVictories,0);assert.equal(partial.aOrBetter,partial.visits);assert.equal(partial.flagshipSunk,partial.visits);
  delete checkpoints.C.targetResults.encounters;
  assert.deepEqual(assess(f,p,{samples:1024,checkpoints}),resumed);assert.equal(calls,3072);
});
test('optional transport objectives count sunk transports across the same battle samples',()=>{
  const f=fixture({count:6,type:2,fire:70,torpedo:50,armor:35,hp:60});
  const option=plans.recommendedOptions('2-2','B').find(row=>row.id==='2-2-transport-carriers');
  const map=previewForMap('2-2',{target:'B',paths:plans.optionPaths(option)});
  const p={...map,referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
  const result=assess(f,p,{route:{area:'2-2',targetNodes:['B']},objectiveEnemyIds:[1513,1526]});
  assert.equal(result.status,'estimated',result.reasons?.join('；'));
  const target=result.diagnostics.target;assert(target?.objective);assert.equal(target.objective.seen,target.visits*2);
  assert(target.objective.sunk<=target.objective.seen);assert(target.objective.allSunk<=target.visits);
  const ordinary=assess(f,p,{route:{area:'2-2',targetNodes:['B']}});
  assert.equal(ordinary.diagnostics.target.objective,undefined,'ordinary forecasts retain their original shape');
});
test('2-1 combat references track the carrier and transports separately',()=>{
  const f=fixture({count:6,type:2,fire:70,torpedo:50,armor:35,hp:60});
  for(const [i,name,type] of [[0,'深海棲艦戦 Mark.II',6],[1,'深海棲艦攻',8],[2,'深海棲艦爆',7]])
    f.store.const.$equips[200+i]={api_id:200+i,api_name:name,api_type:[0,0,type],api_baku:type===7?6:0,api_raig:type===8?6:0};
  const option=plans.recommendedOptions('2-1','A').find(row=>row.id==='2-1-dual-carriers');
  const map=previewForMap('2-1',{target:'A',paths:plans.optionPaths(option)});
  const p={...map,referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
  const result=assess(f,p,{route:{area:'2-1',targetNodes:['A']},objectiveEnemyGroups:{carrier:[1523],transport:[1513,1526]}});
  assert.equal(result.status,'estimated',result.reasons?.join('；'));
  const target=result.diagnostics.target,groups=target.objectiveGroups;
  assert.equal(groups.carrier.seen,target.visits);assert.equal(groups.transport.seen,target.visits*2);
  for(const group of Object.values(groups))assert(group.sunk<=group.seen);
  const ordinary=assess(f,p,{route:{area:'2-1',targetNodes:['A']}});
  assert.equal(ordinary.diagnostics.target.objectiveGroups,undefined);
});
test('1-6 terminal resource consumption cannot affect a later battle',()=>{
  const nodes=new Map([['E',{}],['F',{}],['B',{}]]),path=['A','E','G','F','B','N'];
  assert.equal(laterBattleExists(path,path.indexOf('N'),nodes),false);
  assert.equal(laterBattleExists(path,path.indexOf('G'),nodes),true);
  assert.equal(laterBattleExists(path,path.indexOf('B'),nodes),false);
});
test('remaining supply is tracked independently and unknown costs propagate',()=>{
  const full={fuel:1,ammo:1};
  const battle=advanceSupply(full,{fuel:.2,ammo:.2});assert.deepEqual(battle,{fuel:.8,ammo:.8});
  const asw=advanceSupply(battle,{fuel:.08,ammo:0});assert(Math.abs(asw.fuel-.72)<1e-9);assert.equal(asw.ammo,.8);
  const whirlpool=advanceSupply(asw,{fuel:null,ammo:0});assert.equal(whirlpool.fuel,null);assert.equal(whirlpool.ammo,.8);
  const later=advanceSupply(whirlpool,{fuel:.2,ammo:.2});assert.equal(later.fuel,null);assert(Math.abs(later.ammo-.6)<1e-9);
  assert.deepEqual(advanceSupply({fuel:.1,ammo:.1},{fuel:.2,ammo:.2}),{fuel:0,ammo:0});
});

test('Boss sees actual damage, fuel and individual ammo after a capped whirlpool and night pursuit',t=>{
  const map=require('../../../data/sortie/encounters/1-1.json'),old=map.nodes.W;
  map.nodes.W={node:'W',kind:'whirlpool',effect:{raw:'弾薬 基本喪失割合：40% 喪失上限値：30'}};
  t.after(()=>{if(old)map.nodes.W=old;else delete map.nodes.W;});
  const f=fixture({count:2,hp:40}),base=profile('1-1','雷巡流');
  const p={...base,routePaths:[{nodes:['W','A','C']}],mapPreview:{...base.mapPreview,nodes:[...base.mapPreview.nodes,{id:'W'}]}};
  for(const id of [1,2])Object.assign(f.store.const.$ships[id],{api_fuel_max:20,api_bull_max:id===1?100:20});
  const battle=require('../../../src/domain/combat/combat_battle');
  let arrivals=0;
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    if(prep.nodeId==='C'){
      arrivals++;
      assert.deepEqual(opts.initialHp,[20,40]);
      assert.deepEqual(opts.fuelByShip,[.8,.8]);
      assert.deepEqual(opts.ammoByShip.map(x=>Math.round(x*100)),[80,60]);
    }
    return {status:'estimated',ownHp:[20,40],followupNight:prep.nodeId==='A',
      enemyHp:prep.foes.map(()=>0),enemyLost:1,severe:false,damageByEnemy:prep.foes.map(()=>0)};
  });
  const [result]=require('../../../src/domain/combat/route_estimate').evaluateRouteSeeds(
    f.store,f.scheme,p,{now:()=>0},[1],{includeThreats:false});
  assert.equal(result.status,'estimated');
  assert.equal(arrivals,32);
  assert.equal(result.diagnostics.cost.buckets,32);
});
test('a whirlpool keeps numeric supply and prefixes distinguish equal means with different per-ship fuel',t=>{
  const map=require('../../../data/sortie/encounters/1-1.json'),old=map.nodes.W;
  map.nodes.W={...require('../../../data/sortie/encounters/3-3.json').nodes.C,node:'W'};
  try{
    const f=fixture({fire:70,torpedo:50,armor:35,hp:60});
    f.store.const.$ships[1].api_fuel_max=100;
    const original=profile('1-1','雷巡流');
    // Synthetic path isolates supply propagation without adding a real edge.
    const p={...original,routePaths:[{nodes:['W','A','C']}],mapPreview:{...original.mapPreview,nodes:[...original.mapPreview.nodes,{id:'W'}]}};
    const result=assess(f,p);
    assert.equal(result.status,'estimated',result.reasons?.join('；'));
    assert(Math.abs(result.diagnostics.nodes[0].supplyBefore.fuel-.7)<1e-9);
    assert(Math.abs(result.diagnostics.nodes[1].supplyBefore.fuel-.5)<1e-9);
    assert.equal(result.diagnostics.supplyEstimates[0].radarShips,0);
    const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
    const battle=require('../../../src/domain/combat/combat_battle'),spy=t.mock.method(battle,'runScenario');
    const pair=fixture({count:2}),prefix=new Map();
    for(const capacities of [[100,15],[15,100]]){
      capacities.forEach((n,i)=>pair.store.const.$ships[i+1].api_fuel_max=n);
      spy.mock.resetCalls();
      const rows=evaluateRouteSeeds(pair.store,pair.scheme,p,{route:{area:p.area},now:()=>0},[1,2],{prefix,includeThreats:false});
      const first=spy.mock.calls.filter(c=>c.arguments[0].nodeId==='A');
      assert.equal(first.length,64);
      assert.deepEqual(first[0].arguments[2].fuelByShip,capacities.map(n=>1-Math.floor(.3*n)/n));
      assert.notStrictEqual(rows[0].diagnostics.nodes[0].supplyBefore,rows[1].diagnostics.nodes[0].supplyBefore);
    }
    map.nodes.W={...require('../../../data/sortie/encounters/5-5.json').nodes.L,node:'W'};
    spy.mock.resetCalls();
    const [sampled]=evaluateRouteSeeds(f.store,f.scheme,p,{route:{area:p.area},now:()=>0},[1,2],{prefix,includeThreats:false});
    const fuel=new Set(spy.mock.calls.filter(c=>c.arguments[0].nodeId==='A').map(c=>c.arguments[2].fuelByShip[0]));
    assert.deepEqual(fuel,new Set([0,.6]));
    const totals=sampled.diagnostics.nodes[0].hitSources;
    for(const key of ['formula','proxy','fallback','skipped'])
      assert.equal(Object.values(totals.byPhase).reduce((sum,s)=>sum+s[key],0),totals[key]);
  }finally{if(old)map.nodes.W=old;else delete map.nodes.W;}
});
test('per-sortie morale follows the sampled result, including reused opening battles',t=>{
  const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
  const battle=require('../../../src/domain/combat/combat_battle'),f=fixture({count:2}),p=profile('1-1','雷巡流');
  const prefix=new Map(),boss=[],opening=[];
  for(const ship of Object.values(f.store.info.ships))ship.api_fuel=0;
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    const first=prep.nodeId==='A';
    (first?opening:boss).push(opts);
    return {status:'estimated',ownHp:opts.initialHp,enemyHp:prep.foes.map(()=>0),enemyLost:1,
      severe:false,damageByEnemy:prep.foes.map(()=>0),mvpDamage:opening.length%2?[3,5]:[5,3]};
  });
  const run=()=>evaluateRouteSeeds(f.store,f.scheme,p,{route:{area:p.area},now:()=>0,samples:32},[7],{prefix,includeThreats:false})[0];
  const original=run();assert.equal(original.status,'estimated');
  assert.equal(opening.length,32);assert.equal(boss.length,32);
  for(const [i,opts] of opening.entries()){
    assert.deepEqual(opts.conditions,[49,49]);assert.deepEqual(opts.fuelByShip,[1,1]);
    assert.deepEqual(boss[i].conditions,i%2?[63,50]:[53,60]);
    assert.deepEqual(boss[i].fuelByShip,[.8,1-2/11]);
  }
  assert.deepEqual(run(),original);assert.equal(opening.length,32);
  assert.deepEqual(boss.slice(32).map(x=>x.conditions),boss.slice(0,32).map(x=>x.conditions));
  f.store.info.ships[1].api_cond=48;run();assert.equal(opening.length,64);
  assert.deepEqual(boss[64].conditions,[52,60]);assert.deepEqual(opening[0].conditions,[49,49]);
});
function transportFleet(count=6){
  const f=fixture({count,type:2,fire:50,torpedo:50,armor:20,hp:35});
  for(const ship of f.scheme.ships){
    Object.assign(f.store.const.$ships[ship.id],{api_ctype:0,api_aftershipid:'0'});
    f.store.info.ships[ship.id].api_taisen=[60,60];
  }
  const names=[['深海棲艦戦 Mark.II',6],['深海棲艦攻 Mark.II',8],['深海棲艦爆 Mark.II',7],
    ['深海棲艦爆',7],['深海棲艦攻',8],['深海棲艦戦',6],['深海ソナー Mk.II',14],
    ['水上レーダ― Mark.I',12],['深海猫艦戦',6],['深海地獄艦爆',7],['深海復讐艦攻',8]];
  names.forEach(([name,type],i)=>{f.store.const.$equips[200+i]={api_id:200+i,api_name:name,api_type:[0,0,type],api_baku:type===7?6:0,api_raig:type===8?6:0};});
  return f;
}
function transportProfile(path){
  return {...previewForMap('1-6',{target:'N',paths:[[...path]]}),referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
}
test('1-6 noncombat destination keeps two distinct evaluated enroute threats',()=>{
  const f=transportFleet();
  const option=plans.recommendedOptions('1-6','N').find(row=>row.name==='下路水雷护航流');
  const map=previewForMap('1-6',{target:'N',paths:plans.optionPaths(option)}),p={...map,referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
  const result=assess(f,p,{route:{area:'1-6',targetNodes:['N']}});
  assert.equal(result.status,'estimated',result.reasons?.join('；'));
  assert.equal(result.threats.target.status,'none');assert.equal(result.threats.enroute.enemies.length,2);
  assert.notEqual(result.threats.enroute.enemies[0].apiId,result.threats.enroute.enemies[1].apiId);
  for(const enemy of result.threats.enroute.enemies){
    const sameNode=result.threats.enroute.mechanismEvidence.find(row=>row.apiId===enemy.apiId&&enemy.nodes.includes(row.node));
    assert(sameNode?.mechanisms.length,`missing assessment for ${enemy.apiId} at ${enemy.nodes}`);
    assert.deepEqual(enemy.mechanisms,sameNode.mechanisms);
  }
  assert(!result.reasons.some(reason=>reason.includes('N 点弹药消耗')));
});
test('1-6 distinguishes new escort damage on the fixed terminal exit from an actual stop',t=>{
  const battle=require('../../../src/domain/combat/combat_battle'),f=transportFleet();
  let hit,ship,stopped;
  t.mock.method(battle,'runScenario',(prep,rng,options)=>{
    const ownHp=prep.allies.map(s=>s.initialHp),severe=prep.nodeId===hit;
    if(severe)ownHp[ship]=1;
    return {status:'estimated',ownHp,enemyHp:prep.foes.map(()=>1),severe,stopped:severe&&stopped,
      enemyLost:0,damageByEnemy:prep.foes.map(()=>0)};
  });
  for(const [path,earlier] of [['AEGFBN','F'],['CHKMLIDN','I']]){
    const p=transportProfile(path),last=path.at(-2);
    for(const [node,index,blocked,completed] of [[last,1,false,32],[earlier,1,false,0],[last,0,false,0],[last,1,true,0]]){
      hit=node;ship=index;stopped=blocked;
      const result=assess(f,p);assert.equal(result.status,'estimated',result.reasons?.join('；'));
      const d=result.diagnostics;
      assert.deepEqual(d.journeys,{samples:32,completed,stoppedBeforeTarget:32-completed,terminalExit:last,escortArrivals:completed});
      assert.equal(d.enrouteSevere[ship].count,32);assert.equal(d.nodes.find(n=>n.id===node).severe,32);
      if(node===earlier)assert.equal(d.nodes.at(-1).visits,0);
    }
  }
});
test('1-6 chooses legal air defense formations and carries a fired special cost only into later battles',t=>{
  const battle=require('../../../src/domain/combat/combat_battle'),p=transportProfile('CHKMLIDN');
  let fire=false,seen;
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    const fired=fire&&prep.nodeId==='K';
    if(opts?.landBaseState)seen.set(prep.nodeId,{formation:prep.ownFormation,ammo:opts.ammoByShip});
    return {status:'estimated',ownHp:prep.allies.map(s=>s.initialHp),enemyHp:prep.foes.map(()=>1),enemyLost:0,
      severe:false,damageByEnemy:prep.foes.map(()=>0),specialUsed:fired||opts?.specialUsed,
      specialAmmoCost:fired?[.16,.16,.16,0,0,0]:null};
  });
  for(const [count,formation] of [[4,'doubleLine'],[5,'diamond'],[6,'diamond']]){
    seen=new Map();fire=count===6;
    const r=assess(transportFleet(count),p);assert.equal(r.status,'estimated',r.reasons?.join('；'));
    assert.deepEqual(r.diagnostics.nodes.map(n=>n.ownFormation),['lineAbreast','lineAhead',formation,'lineAbreast',formation]);
    for(const node of r.diagnostics.nodes)assert.equal(node.ownFormation,seen.get(node.id).formation);
    assert.equal(seen.get('K').ammo,undefined);
    if(fire){
      assert.deepEqual(seen.get('L').ammo,[1,1,1,1,1,1]);
      assert.deepEqual(seen.get('I').ammo.map(n=>+n.toFixed(2)),[.88,.88,.88,1,1,1]);
      assert.deepEqual(seen.get('D').ammo,seen.get('I').ammo);
    }else assert.equal(seen.get('D').ammo,undefined);
  }
});

test('the same real 1-1 route distinguishes strong and weak synthetic fleets',()=>{
  const p=profile('1-1','雷巡流');
  const weak=assess(fixture({fire:15,torpedo:10,armor:5,hp:20}),p);
  const strong=assess(fixture({fire:70,torpedo:50,armor:35,hp:60}),p);
  assert.equal(weak.status,'estimated');assert.equal(strong.status,'estimated');
  assert.deepEqual(strong.diagnostics.nodes.map(node=>node.supplyBefore),[{fuel:1,ammo:1},{fuel:.8,ammo:.8}]);
  assert(strong.balance.ratio>weak.balance.ratio);
  assert(weak.reasons.some(reason=>reason.includes('不是实际通过率')));
});
test('enemy alternatives reuse friendly air defense and dispatch checks only within a node and evaluation',t=>{
  const defense=require('../../../src/domain/combat/fleet_air_defense'),land=require('../../../src/domain/combat/land_base');
  const aa=t.mock.method(defense,'prepare'),bases=t.mock.method(land,'prepare');
  const f=transportFleet(),p=transportProfile('CHKMLIDN');
  const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
  const run=()=>evaluateRouteSeeds(f.store,f.scheme,p,{now:()=>0,samples:32},[7,13],{includeThreats:false});
  const first=run();assert(first.every(r=>r.status==='estimated'));
  const nodes=first[0].diagnostics.nodes;
  assert.deepEqual(nodes.filter(n=>n.kind==='aerialCombat').map(n=>n.id),['L','D']);
  assert.equal(bases.mock.callCount(),nodes.length);
  // With no friendly planes both nodes have the same missing air-state
  // inputs. They still need distinct records, each shared across six variants.
  assert.equal(aa.mock.callCount(),2);
  assert.notStrictEqual(aa.mock.calls[0].result,aa.mock.calls[1].result);
  for(const call of aa.mock.calls)assert.equal(call.arguments[3].length,2);
  assert.deepEqual(run(),first);
  assert.equal(aa.mock.callCount(),4);assert.equal(bases.mock.callCount(),nodes.length*2);
});
test('land-base waves affect only their assigned reachable node, and other maps are unchanged',()=>{
  const f=fixture({fire:15,torpedo:10,armor:5,hp:20});
  f.store.const.$equips[901]={api_id:901,api_name:'一式陸攻',api_type:[0,0,47],api_tyku:3,api_raig:10,api_baku:8,api_tais:0,api_distance:8};
  f.store.info.equips[901]={api_id:901,api_slotitem_id:901,api_alv:7,api_level:0};
  const bases=[{areaId:6,rid:1,slots:[{slotId:1,itemId:901,count:18,state:1}],targets:['N','N']}];
  const land=require('../../../src/domain/combat/land_base');
  const before=land.prepare(f.store,bases,{area:'6-4',nodeId:'C',nodeKind:'battle',enemyAirPower:0});
  const target=land.prepare(f.store,bases,{area:'6-4',nodeId:'N',nodeKind:'battle',enemyAirPower:0});
  assert.equal(before.waves.length,0);assert.equal(target.waves.length,2);
  const battle=require('../../../src/domain/combat/combat_battle'),enemy=require('../../../src/domain/combat/combat_encounters').enemyRecord({apiId:1501,apiIdStatus:'verified(test)'});
  const prepared=battle.prepareBattle([projectedHull(f.store,f.scheme.ships[0])],[{...enemy,hp:{min:1000,max:1000}}]);
  const without=battle.runScenario(prepared,battle.random(17));
  const withBase=battle.runScenario({...prepared,landBase:target},battle.random(17));
  assert(withBase.enemyHp[0]<without.enemyHp[0]);
  const unrelated=profile('1-1','雷巡流');
  assert.deepEqual(assess(f,unrelated,{landBases:bases}),assess(f,unrelated));
});
test('a smoked node uses an independent stream and survives comparison, resumption and shared prefixes',t=>{
  const f=fixture({count:4}),p=profile('1-1','雷巡流'),battle=require('../../../src/domain/combat/combat_battle');
  const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
  for(const entry of f.scheme.ships)Object.assign(f.store.const.$ships[entry.id],{api_ctype:1,api_aftershipid:'0'});
  for(const [id,name] of [[801,'発煙装置改(煙幕)'],[802,'発煙装置(煙幕)']]){
    f.store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,54,54]};
    f.store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
  }
  const dry=structuredClone(f.scheme);f.scheme.ships[3].slots=[801,802];
  const levels=new Set();
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    const hp=prep.allies.map(s=>s.initialHp),severe=prep.nodeId==='A'&&!opts?.smokeLevel;
    if(opts?.smokeLevel){assert.equal(prep.nodeId,'A');levels.add(opts.smokeLevel);}
    if(severe)hp[2]=1;
    return {status:'estimated',ownHp:hp,enemyHp:prep.foes.map(()=>0),enemyLost:1,severe,damageByEnemy:prep.foes.map(()=>0)};
  });
  const checkpoints={},pilot=assess(f,p,{samples:256,checkpoints});
  assert.equal(pilot.status,'estimated',pilot.reasons?.join('；'));
  assert.equal(pilot.diagnostics.nodes[0].smoke.rate,1);
  assert.equal(pilot.diagnostics.nodes[1].smoke,undefined);
  assert.deepEqual([...levels].sort(),[1,2,3]);
  const resumed=assess(f,p,{samples:1024,checkpoints});
  assert.deepEqual(resumed,assess(f,p,{samples:1024}));
  assert.equal(resumed.diagnostics.target.sVictories,1024);
  const prefix=new Map(),options={route:{area:p.area},now:()=>0,samples:64},seeds=[10,11];
  const run=(scheme,prefix)=>evaluateRouteSeeds(f.store,scheme,p,options,seeds,{prefix});
  const before=run(dry,prefix);assert.equal(before[0].diagnostics.journeys.completed,0);
  assert.deepEqual(run(f.scheme,prefix),run(f.scheme));
  assert.deepEqual(run(dry,prefix),before);
});
test('cross-worker Boss records keep exact modifiers and never wrap dictionary indices',()=>{
  const {pack,unpack}=require('../../../src/domain/combat/boss_entries');
  const rows=Array.from({length:64},(_,sample)=>({sample,index:sample%4-1,inputs:{
    engagement:sample%2?.6:undefined,initialHp:[101-sample,26],conditions:[null,42],
    ammo:.1+.2,fuel:.55,ammoByShip:sample%2?[.33,.66]:undefined,fuelByShip:[.3,.42],
    specialUsed:!!(sample%2),smokeLevel:sample%4}}));
  const saved=structuredClone(pack(rows,2));
  assert.deepEqual([...unpack({...saved,n:2})],rows);
  for(const {sample,inputs} of rows){
    inputs.fuelByShip=[(sample+1)/191,(sample+65)/191];
    inputs.ammoByShip=[(sample+1)/199,(sample+65)/199];
  }
  assert.equal(pack(rows,2),null);
});
test('5-5 sparkle forecast reruns the journey only below 50% supported kills, with its own arrivals',t=>{
  const {assessCombat}=require('../../../src/application/combat_assessment');
  const {store,scheme}=transportFleet();
  store.info.basic.api_level=112;
  for(const {id} of scheme.ships)store.info.ships[id].api_cond=id===1?85:49;
  const option=plans.recommendedOptions('5-5').find(o=>o.nodes.join('')==='BKPS');
  const route={area:'5-5',targetNodes:['S'],ships:scheme.ships,encounterStage:'before',
    pointAssessments:['start','B','K','P'].map((from,i)=>({from,assessment:{status:'fixed',destinations:[option.nodes[i]]}}))};
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  t.mock.method(require('../../../src/domain/combat/combat_air_asw'),'deriveEnemyAir',()=>({status:'known',attacks:[],reasons:[]}));
  let kills,departures,visits,sparkleRoad;
  t.mock.method(require('../../../src/domain/combat/combat_battle'),'runScenario',(prep,rng,opts)=>{
    const hp=opts.initialHp||prep.allies.map(s=>s.initialHp);
    const fresh=prep.allies[1].condition===55&&store.info.ships[2].api_cond<55;
    let severe=false,sunk=false;
    if(opts.initialHp&&prep.nodeId==='B'){
      departures[+fresh]++;
      severe=!fresh&&departures[0]%2===0;
    }
    if(opts.initialHp&&fresh&&opts.routeSupportRng)sparkleRoad++;
    if(opts.supportRng){
      visits[+fresh]++;
      sunk=visits[+fresh]<=(fresh?24:kills);
    }
    return {status:'estimated',ownHp:hp.slice(),enemyHp:prep.foes.map((_,i)=>sunk&&!i?0:1),
      enemyLost:0,severe,damageByEnemy:prep.foes.map(()=>0)};
  });
  function run(limit,settings={}){
    kills=limit;departures=[0,0];visits=[0,0];sparkleRoad=0;
    return assessCombat({store,report:{valid:true,scheme,route},option,bossSupport:true,routeSupport:false,
      samples:32,timeBudgetMs:2000,bypassCache:true,...settings});
  }
  const result=run(7);
  assert.equal(result.status,'estimated',result.reasons.join(' '));
  assert.deepEqual(departures,[32,32]);
  assert.deepEqual(visits,[16,32]);
  assert.equal(result.sortieScore.arrival,.5);
  assert.equal(result.sortieScore.outcome,7/16);
  assert.deepEqual(result.sparkle,{condition:55,samples:32,arrival:1,supportedFlagshipSunk:.75});
  assert.equal(sparkleRoad,0);
  assert.equal(store.info.ships[1].api_cond,85);
  assert.equal(store.info.ships[2].api_cond,49);
  assert.equal(run(8).sparkle,undefined);
  assert.deepEqual(departures,[32,0]);
  assert.equal(run(0,{bossSupport:false}).sparkle,undefined);
  assert.equal(run(0,{option:{...option,questRank:'S'}}).sparkle,undefined);
  assert.equal(run(0,{routeSupport:true}).sparkle.supportedFlagshipSunk,.75);
  assert(sparkleRoad>0);
  assert.deepEqual(departures,[64,32]);
  for(const morale of [55,59,60,65]){
    for(const {id} of scheme.ships)store.info.ships[id].api_cond=id===1?85:morale;
    const ready=run(7);
    assert.equal(ready.sortieScore.outcome,7/16);
    assert.equal(ready.sparkle,undefined);
    assert.deepEqual(departures,[32,0],'an already sparkled fleet makes only the baseline journey');
  }
  store.info.ships[2].api_cond=54;
  assert.equal(run(7).sparkle.supportedFlagshipSunk,.75);
  assert.deepEqual(departures,[32,32]);
});
test('5-5 replays exactly the visited Boss fights below 50%, preserving entry state and the baseline',t=>{
  const f=transportFleet(),battle=require('../../../src/domain/combat/combat_battle');
  const p={...profile('5-5','上路四大船双巡流'),encounterStage:'before'};
  f.store.info.basic.api_level=112;
  t.mock.method(require('../../../src/domain/combat/combat_air_asw'),'deriveEnemyAir',()=>({status:'known',attacks:[],reasons:[]}));
  let base,paired,retire,limit,road=0;
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    const boss=prep.nodeId==='S',hp=opts.initialHp||prep.allies.map(s=>s.initialHp);
    let won=false;
    if(opts.supportRng)assert(boss);
    if(!boss&&opts.initialHp)road++;
    if(boss&&opts.initialHp){
      const {initialHp,ammo,ammoByShip,fuelByShip,conditions,specialUsed,engagement}=opts;
      const entry={initialHp,ammo,ammoByShip,fuelByShip,conditions,specialUsed,engagement,enemy:prep.foes.map(e=>e.id),draw:rng()};
      if(opts.supportRng){paired.push(entry);won=paired.length<=24;}
      else {base.push(entry);won=base.length<=limit;}
    }
    return {status:'estimated',ownHp:hp.map(n=>n-1),enemyHp:prep.foes.map((_,i)=>won||opts.supportRng&&i===0&&paired.length<=27?0:1),enemyLost:won?1:.9,
      severe:retire&&!boss,specialUsed:true,damageByEnemy:prep.foes.map(()=>0)};
  });
  function run(wins,mode='balanced',stop=false,options={}){
    base=[];paired=[];retire=stop;limit=wins;
    const result=assess(f,p,{objective:{mode,endpoint:true},...options});
    assert.equal(result.status,'estimated',result.reasons.join('；'));
    return result.diagnostics;
  }
  const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
  for(const wins of [32,31]){
    base=[];paired=[];retire=false;limit=wins;
    const results=evaluateRouteSeeds(f.store,f.scheme,p,{route:{area:p.area},objective:{mode:'balanced',endpoint:true},now:()=>0},[1,2]);
    assert.equal(results.length,2);assert.equal(base.length,64);
    assert.equal(paired.length,wins===32?0:64);
    if(wins===31)assert.deepEqual(paired,base);
  }
  const capture=new Map(),options={route:{area:p.area},objective:{mode:'balanced',endpoint:true},now:()=>0};
  base=[];paired=[];limit=15;road=0;
  const original=evaluateRouteSeeds(f.store,f.scheme,p,{...options,bossSupport:false},[1,2],{capture});
  const before=base,journeyCount=road;
  assert.equal(capture.size,2);assert.equal(paired.length,0);assert(journeyCount>0);
  const reuse=structuredClone(capture);
  base=[];road=0;
  const replay=evaluateRouteSeeds(f.store,f.scheme,p,options,[2,1],{reuse,pairedSupport:true});
  assert.equal(road,0);assert.equal(base.length,0);
  assert.deepEqual(paired,before.slice(32).concat(before.slice(0,32)));
  assert.equal(replay[1].diagnostics.target.sVictories,15);
  assert.equal(replay[0].diagnostics.target.supportedSVictories,24);
  assert.equal(original[1].diagnostics.target.supportedSVictories,undefined);
  assert.deepEqual(reuse,capture);
  base=[];paired=[];road=0;
  evaluateRouteSeeds(f.store,f.scheme,p,options,[1,3],{reuse,pairedSupport:true});
  assert.equal(road,journeyCount/2);assert.equal(base.length,32);
  assert.deepEqual(paired,before.slice(0,32).concat(base));
  const gauge=run(15,'kill');
  assert.equal(gauge.target.supportedFlagshipSunk,27);
  assert.equal(gauge.target.supportedSVictories,24);
  assert.equal(gauge.target.flagshipSunk,15);
  const high=run(28,'balanced',false,{bossSupport:true});
  assert.equal(high.target.sVictories,28);assert.equal(high.target.supportedSVictories,24);
  assert.deepEqual(paired,base);
  const low=run(15);
  assert.equal(base.length,32);assert.deepEqual(paired,base);
  assert.equal(low.target.sVictories,15);assert.equal(low.target.supportedSVictories,24);
  assert.equal(low.target.aOrBetter,15);assert.equal(low.target.flagshipSunk,15);
  for(const args of [[16],[31],[0,'arrival'],[0,'transport'],[0,'balanced',true],[0,'balanced',false,{bossSupport:false}]]){
    assert.equal(run(...args).target.supportedSVictories,undefined);
    assert.equal(paired.length,0);
  }
  const checkpoints={};
  run(0,'balanced',false,{samples:256,checkpoints});
  const prefix=base;
  const resumed=run(0,'balanced',false,{samples:1024,checkpoints});
  assert.equal(base.length,768);assert.deepEqual(paired,prefix.concat(base));
  assert.deepEqual(resumed,run(0,'balanced',false,{samples:1024}));
});
test('5-5 route support reruns each eligible node, pairing Boss replays only with the new arrivals',t=>{
  const f=transportFleet(),battle=require('../../../src/domain/combat/combat_battle');
  const p={...profile('5-5','上路四大船双巡流'),encounterStage:'before'};
  f.store.info.basic.api_level=112;
  t.mock.method(require('../../../src/domain/combat/combat_air_asw'),'deriveEnemyAir',()=>({status:'known',attacks:[],reasons:[]}));
  const draws=new Map(),base=[],paired=[];
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    const boss=prep.nodeId==='S',hp=opts.initialHp||prep.allies.map(s=>s.initialHp);
    const eligible=!boss&&['battle','nightBattle'].includes(prep.kind);
    if(opts.routeSupportRng){
      assert(eligible);
      if(!draws.has(prep.nodeId))draws.set(prep.nodeId,[]);
      draws.get(prep.nodeId).push(opts.routeSupportRng());
    }
    if(opts.supportRng)assert(boss);
    if(boss&&opts.initialHp)(opts.supportRng?paired:base).push([hp,opts.conditions,rng()]);
    return {status:'estimated',ownHp:hp.slice(),enemyHp:prep.foes.map(()=>opts.supportRng?0:1),
      enemyLost:0,severe:eligible&&!opts.routeSupportRng,damageByEnemy:prep.foes.map(()=>0)};
  });
  const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
  const options={route:{area:p.area},objective:{mode:'kill',endpoint:true},now:()=>0};
  const capture=new Map(),run=(changes,series)=>evaluateRouteSeeds(f.store,f.scheme,p,{...options,...changes},[3],series)[0].diagnostics;
  const before=run({bossSupport:false},{capture});
  assert.equal(before.target.visits,0);assert.equal(capture.size,1);
  run({routeSupport:true,objective:{mode:'transport',endpoint:true}});
  assert.equal(draws.size,0);
  const after=run({routeSupport:true,bossSupport:true},{reuse:capture,pairedSupport:true});
  assert(draws.size>=2);
  const [a,b]=draws.values();
  assert.equal(a.length,32);assert.equal(b.length,32);assert.notDeepEqual(a,b);
  assert.equal(after.target.visits,32);assert.equal(after.target.sVictories,0);
  assert.equal(after.target.supportedSVictories,32);
  assert.equal(base.length,32);assert.deepEqual(paired,base);
});
test('5-5 chooses the salvo formation for S, not for K or P, across observed enemy variants',t=>{
  const f=transportFleet(),battle=require('../../../src/domain/combat/combat_battle');
  const p={...profile('5-5','上路四大船双巡流'),encounterStage:'before'};
  f.store.info.basic.api_level=112;
  t.mock.method(require('../../../src/domain/combat/combat_air_asw'),'deriveEnemyAir',()=>({status:'known',attacks:[],reasons:[]}));
  t.mock.method(battle,'deriveFleetSpecial',()=>({status:'known',available:true,formation:'echelon',rate:1,
    hpLimits:[[0,.5]],phase:'day-night',attacks:[{index:0,hits:1,power:120,nightPower:120}]}));
  const enemies=new Set();
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    if(opts?.initialHp){
      assert.equal(!!prep.special,prep.nodeId==='S');
      if(prep.nodeId==='P')enemies.add(prep.foes[0].id);
    }
    return {status:'estimated',ownHp:prep.allies.map(s=>s.initialHp),enemyHp:prep.foes.map(()=>0),enemyLost:1,severe:false,damageByEnemy:prep.foes.map(()=>0)};
  });
  const result=assess(f,p);assert.equal(result.status,'estimated',result.reasons?.join('；'));
  assert.deepEqual(result.diagnostics.nodes.map(n=>n.ownFormation),['lineAbreast','lineAhead','lineAhead','echelon']);
  assert.deepEqual([...enemies].sort(),[1561,1562]);
  assert(result.reasons.some(r=>r.includes('P 点敌编成和阵形按 KCNav 击破前')));
});
test('5-5 upper path identifies RE-class threat without putting it on the middle path',()=>{
  const f=fixture({count:6,fire:55,torpedo:50,armor:30,hp:45});
  const upper=assess(f,profile('5-5','上路大船流'));
  const middle=assess(f,profile('5-5','中路大船流'));
  assert.equal(upper.threats.enroute.enemies[0].node,'P');
  assert.match(upper.threats.enroute.enemies[0].name,/RE/);
  assert(middle.threats.enroute.enemies.every(enemy=>enemy.node!=='P'));
  // This fixture omits enemy equipment masters: an absent bomber cannot be
  // silently evaluated as a zero-power aircraft.
  assert.equal(upper.status,'unknown');assert.match(upper.reasons[0],/敌方攻击机资料不足/);
});
test('a submarine fleet facing enemy ASW cannot be labelled safe',()=>{
  const f=fixture({type:13,torpedo:80,fire:10,armor:12,hp:18,count:3});
  const result=assess(f,profile('2-3','全潜艇流'));
  assert.equal(result.status,'unknown');assert.equal(result.balance,undefined);
  assert.match(result.reasons[0],/对潜|敌方攻击机/);
});
test('an unchosen branch or formation with unknown enemy aircraft cannot silently become a grade',()=>{
  const map=require('../../../data/sortie/encounters/1-1.json');
  const a=map.nodes.A.phases.base.patterns,b=map.nodes.B.phases.base.patterns;
  const enemy=id=>({apiId:id,apiIdStatus:'verified(test)'});
  // A's six destroyers have a larger static threat score. B contains a
  // separate carrier alternative whose attack aircraft master is unavailable.
  // This deliberately ensures that B is not the branch chosen for simulation.
  map.nodes.A.phases.base.patterns=[{pattern:1,enemyShips:Array(6).fill(null).map(()=>enemy(1503)),formation:['単縦']}];
  map.nodes.B.phases.base.patterns=[{pattern:1,enemyShips:[enemy(1501)],formation:['単縦']},
    {pattern:2,enemyShips:[enemy(1510)],formation:['単縦']}];
  try{
    const f=fixture({count:4,fire:35,torpedo:30,armor:15,hp:35});
    const original=profile('1-1','雷巡流');
    // Synthetic alternate journey deliberately tests the branch guard without
    // asserting this path exists on 1-1 in the actual game.
    const p={...original,routePaths:[{nodes:['A','C']},{nodes:['B','C']}],
      mapPreview:{...original.mapPreview,nodes:[...original.mapPreview.nodes,{id:'B'}]}};
    const evidence=routeEncounters(p),fleet=f.scheme.ships.map(entry=>projectedHull(f.store,entry));
    const lookup=equipmentLookup(f.store.const.$equips);
    assert(nodeThreat(evidence.nodes.find(n=>n.id==='A'),fleet,lookup).score>
      nodeThreat(evidence.nodes.find(n=>n.id==='B'),fleet,lookup).score);
    const result=assess(f,p);
    assert.equal(result.status,'unknown');assert.equal(result.balance,undefined);
    assert.match(result.reasons[0],/B 点.*敌方攻击机资料不足/);
  }finally{map.nodes.A.phases.base.patterns=a;map.nodes.B.phases.base.patterns=b;}
});
test('preflight permits an alternative with supported land-target attacks',()=>{
  const map=require('../../../data/sortie/encounters/1-1.json'),original=map.nodes.A.phases.base.patterns;
  map.nodes.A.phases.base.patterns=[...original,{pattern:100,
    enemyShips:[{apiId:1665,apiIdStatus:'verified(test)'}],formation:['単縦']}];
  try{
    const f=fixture({count:2});
    for(const entry of f.scheme.ships){
      entry.slots=[-1];
      Object.assign(f.store.const.$ships[entry.id],{api_ctype:0,api_aftershipid:'0'});
    }
    const result=assess(f,profile('1-1','雷巡流'));
    assert.equal(result.status,'estimated',result.reasons?.join('；'));
  }finally{map.nodes.A.phases.base.patterns=original;}
});
test('air raids do not count as a missed friendly attack and enemy air damage still matters',()=>{
  const map=require('../../../data/sortie/encounters/1-1.json'),oldKind=map.nodes.A.kind,
    oldPatterns=map.nodes.A.phases.base.patterns;
  const ref=id=>({apiId:id,apiIdStatus:'verified(test)'});
  try{
    map.nodes.A.kind='aerialRaid';
    const f=fixture({count:4});
    f.store.const.$equips[1594]={api_id:1594,api_name:'深海空要塞(偵察型)',api_type:[3,5,7,7],api_baku:3,api_raig:0};
    f.store.const.$equips[1562]={api_id:1562,api_name:'深海解放陸爆Ace',api_type:[3,5,7,7],api_baku:16,api_raig:0};
    const base=profile('1-1','雷巡流');
    const p=nodes=>({...base,routePaths:[{nodes}],targetNodes:['C']});
    map.nodes.A.phases.base.patterns=[{pattern:1,enemyShips:[ref(1501)],formation:['輪形']}];
    const one=assess(f,p(['C'])),quiet=assess(f,p(['A','C'])),airOnly=assess(f,p(['A']));
    assert.equal(one.status,'estimated');assert.equal(quiet.status,'estimated');
    assert.deepEqual(quiet.balance,one.balance,'a harmless air raid does not count as a failed attack');
    assert.equal(quiet.diagnostics.nodes[0].kind,'aerialRaid');
    assert.equal(quiet.diagnostics.nodes[0].enemyHpLoss,null,'enemy fleet cannot be attacked in an air raid');
    assert.equal(airOnly.status,'unknown');assert.equal(airOnly.balance,undefined);
    assert.match(airOnly.reasons[0],/只有空袭/);
    assert.equal(airOnly.reasonCode,'airRaidOnly');assert.equal(airOnly.diagnostics.nodes[0].ownFormation,'doubleLine');
    assert.equal(assess(fixture({count:3}),p(['A'])).diagnostics.nodes[0].ownFormation,undefined);
    map.nodes.A.phases.base.patterns=[{pattern:1,enemyShips:[ref(1889)],formation:['輪形']}];
    const dangerous=assess(f,p(['A','C']));
    assert.equal(dangerous.status,'estimated',dangerous.reasons?.join('；'));
    assert(dangerous.balance.ratio<quiet.balance.ratio,'enemy aircraft damage worsens the comparison');
  }finally{map.nodes.A.kind=oldKind;map.nodes.A.phases.base.patterns=oldPatterns;}
});
test('route air raid connects the projected fleet cut-in to enemy interception',()=>{
  const map=require('../../../data/sortie/encounters/1-1.json'),oldKind=map.nodes.A.kind,oldPatterns=map.nodes.A.phases.base.patterns;
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario,seen=[];
  const f=fixture({count:1,hp:100,armor:50});
  Object.assign(f.store.const.$ships[1],{api_name:'秋月改',api_ctype:54,api_tyku:[116,116],api_slot_num:3,api_maxeq:[0,0,0]});
  Object.assign(f.store.info.ships[1],{api_slot:[101,102,103],api_kyouka:[0,0,0,0,0]});
  f.scheme.ships[0].slots=[101,102,103];
  for(const [id,type,icon,aa] of [[101,1,16,10],[102,1,16,10],[103,12,11,4]]){
    f.store.const.$equips[id]={api_id:id,api_name:id===103?'13号対空電探改':'10cm連装高角砲＋高射装置',api_type:[0,0,type,icon],api_tyku:aa};
    f.store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
  }
  f.store.const.$equips[1594]={api_id:1594,api_name:'深海空要塞(偵察型)',api_type:[3,5,7,7],api_baku:3,api_raig:0};
  f.store.const.$equips[1562]={api_id:1562,api_name:'深海解放陸爆Ace',api_type:[3,5,7,7],api_baku:16,api_raig:0};
  battle.runScenario=(prepared,rng,options)=>{
    const trace=[],out=original(prepared,rng,{...options,trace});
    if(prepared.kind==='aerialRaid')seen.push({prepared,trace});
    return out;
  };
  try{
    map.nodes.A.kind='aerialRaid';map.nodes.A.phases.base.patterns=[{pattern:1,enemyShips:[{apiId:1889,apiIdStatus:'verified(test)'}],formation:['輪形']}];
    const base=profile('1-1','雷巡流'),p={...base,routePaths:[{nodes:['A','C']}],targetNodes:['C']};
    const result=assess(f,p);
    assert.equal(result.status,'estimated',result.reasons?.join('；'));
    assert(seen.some(entry=>entry.prepared.fleetAirDefense?.cutins.some(row=>row.id===1)));
    assert(seen.some(entry=>entry.trace.some(row=>row.phase==='airDefense'&&row.cutin===1)));
    assert(result.reasons.some(reason=>reason.includes('制空资料不足')));
  }finally{battle.runScenario=original;map.nodes.A.kind=oldKind;map.nodes.A.phases.base.patterns=oldPatterns;}
});
test('unvisited battles do not double-penalize a retreat, while severe damage remains a risk',()=>{
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const f=fixture({count:1,hp:40}),base=profile('1-1','雷巡流');
  const path=nodes=>({...base,routePaths:[{nodes}],targetNodes:[]});
  let severe=true;
  // Controlled scenario: A produces the same outgoing impact and immediately
  // forces retreat. C is deliberately unreachable when severe is true.
  battle.runScenario=(prepared,rng,{initialHp,specialUsed}={})=>{
    const hp=initialHp||prepared.allies.map(ship=>ship.hp);
    return {status:'estimated',ownHp:hp.map((n,i)=>severe?Math.floor(prepared.allies[i].hp*.25):n),
      enemyLost:.8,severe,specialUsed:!!specialUsed,damageByEnemy:prepared.foes.map(()=>0)};
  };
  try{
    const short=assess(f,path(['A'])),long=assess(f,path(['A','C']));
    assert.equal(short.status,'estimated');assert.equal(long.status,'estimated');
    assert.equal(short.balance.ratio,long.balance.ratio,'unvisited C is not a zero-output battle');
    assert.equal(long.diagnostics.nodes[0].id,'A');
    assert.equal(long.diagnostics.nodes[0].visits,32);
    assert.equal(long.diagnostics.nodes[0].severe,32);
    assert.equal(long.diagnostics.nodes[0].ownHpLoss,.75);
    assert(Math.abs(long.diagnostics.nodes[0].enemyHpLoss-.8)<1e-12);
    assert.deepEqual(long.diagnostics.nodes[1],
      {id:'C',kind:'battle',supplyBefore:{fuel:.8,ammo:.8},visits:0,severe:0,ownHpLoss:null,enemyHpLoss:null},
      'unvisited battles must not be presented as zero damage');
    severe=false;
    const safe=assess(f,path(['A','C']));
    assert(safe.balance.ratio>long.balance.ratio,'severe damage is still penalized as a route risk');
    assert.equal(safe.diagnostics.nodes[1].visits,32);
    assert.equal(safe.diagnostics.nodes[1].severe,0);
  }finally{battle.runScenario=original;}
});
test('fishing retains an S at the retreat node and gives no victory to an unvisited destination',()=>{
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const f=fixture(),base=profile('1-1','雷巡流');
  battle.runScenario=prep=>({status:'estimated',ownHp:prep.allies.map(()=>1),enemyHp:prep.foes.map(()=>0),
    enemyLost:1,severe:true,damageByEnemy:prep.foes.map(()=>0)});
  try{
    const result=assess(f,{...base,routePaths:[{nodes:['A','C']}]},{recordNodeVictories:true});
    assert.deepEqual(result.diagnostics.nodes.map(node=>[node.id,node.visits,node.sVictories]),[['A',32,32],['C',0,0]]);
  }finally{battle.runScenario=original;}
});

test('all journeys stopping before the target are not an even route despite high enemy damage',()=>{
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const f=fixture({hp:40}),base=profile('1-1','雷巡流');
  f.store.info.ships[1].api_nowhp=20;
  // Synthetic order of recorded fights, not a claim about the real 1-1 map.
  const p={...base,routePaths:[{nodes:['A','B','C']}],targetNodes:['C'],
    mapPreview:{...base.mapPreview,nodes:[...base.mapPreview.nodes,{id:'B'}]}};
  let sample=0,step=0;
  battle.runScenario=(prepared,rng,{initialHp,specialUsed}={})=>{
    if(!initialHp)return original(prepared,rng);
    if(step===0)sample++;
    assert.equal(initialHp[0],step===0?40:19,'repair only before departure, never between nodes');
    const severe=sample<=14||step===1;
    step=severe?0:step+1;
    return {status:'estimated',ownHp:[severe?10:19],enemyLost:.87,severe,
      specialUsed:!!specialUsed,damageByEnemy:prepared.foes.map(()=>0)};
  };
  try{
    const result=assess(f,p);
    assert.equal(result.status,'estimated');assert.equal(result.balance.label,'压倒性劣势');
    assert.deepEqual(result.diagnostics.journeys,{samples:32,completed:0,stoppedBeforeTarget:32});
    assert.deepEqual(result.diagnostics.nodes.map(n=>[n.id,n.visits,n.severe]),[['A',32,14],['B',18,18],['C',0,0]]);
    assert(result.diagnostics.nodes[0].enemyHpLoss>.8,'retain damage actually inflicted before retreat');
  }finally{battle.runScenario=original;}
});

test('heavy damage after the final target battle differs from retreating before it',()=>{
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const f=fixture({hp:40}),p=profile('1-1','雷巡流');let step=0,beforeTarget=true;
  battle.runScenario=(prepared,rng,{initialHp,specialUsed}={})=>{
    if(!initialHp)return original(prepared,rng);
    const severe=beforeTarget||step===1;step=severe?0:step+1;
    return {status:'estimated',ownHp:initialHp.map(n=>severe?10:n),enemyHp:prepared.foes.map(()=>0),enemyLost:1,severe,
      specialUsed:!!specialUsed,damageByEnemy:prepared.foes.map(()=>0)};
  };
  try{
    const retreat=assess(f,p);beforeTarget=false;
    const target=assess(f,p);
    assert.equal(retreat.diagnostics.journeys.stoppedBeforeTarget,32);
    assert.deepEqual(target.diagnostics.journeys,{samples:32,completed:32,stoppedBeforeTarget:0});
    assert(target.balance.ratio>retreat.balance.ratio);
    assert.equal(target.diagnostics.nodes.at(-1).severe,32);
    assert.equal(target.diagnostics.nodes.at(-1).visits,32);
  }finally{battle.runScenario=original;}
});

test('each ship counts its own en-route heavy-damage scenarios, excluding the target battle',()=>{
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const f=fixture({count:2,hp:40}),base=profile('1-1','雷巡流');
  const p={...base,routePaths:[{nodes:['A','C']}],targetNodes:['C']};let sample=0,step=0;
  battle.runScenario=(prepared,rng,{initialHp,specialUsed}={})=>{
    if(!initialHp)return original(prepared,rng);
    if(step===0)sample++;
    const first=step===0&&(sample<=16),second=step===0&&(sample<=8||sample>16&&sample<=24);
    const atTarget=step===1,severe=first||second||atTarget;
    const ownHp=initialHp.map((hp,i)=>(atTarget||i===0&&first||i===1&&second)?10:hp);
    step=severe?0:1;
    return {status:'estimated',ownHp,enemyHp:prepared.foes.map(()=>0),enemyLost:1,severe,
      specialUsed:!!specialUsed,damageByEnemy:prepared.foes.map(()=>0)};
  };
  try{
    const result=assess(f,p);
    assert.equal(result.status,'estimated');
    assert.deepEqual(result.diagnostics.journeys,{samples:32,completed:8,stoppedBeforeTarget:24});
    assert.deepEqual(result.diagnostics.enrouteSevere,[{shipId:1,count:16},{shipId:2,count:16}]);
  }finally{battle.runScenario=original;}
});

test('safe journeys reward flagship kills and final S victories without treating escort damage as success',()=>{
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const f=fixture({hp:40}),p=profile('1-1','雷巡流');let bossHeavy=false,bossCleared=true,escortOnly=false,bossOnly=false,nightBattles=0;
  battle.runScenario=(prepared,rng,{initialHp,specialUsed}={})=>{
    if(!initialHp)return original(prepared,rng);
    const target=prepared.includeNight;
    if(target)nightBattles++;
    return {status:'estimated',ownHp:initialHp.map(n=>target&&bossHeavy?10:Math.max(11,n-1)),
      enemyHp:prepared.foes.map((s,i)=>target&&escortOnly?(i===0?s.hp:0):target&&bossOnly?(i===0?0:s.hp):target&&!bossCleared?s.hp*.9:0),
      enemyLost:target&&escortOnly?(prepared.foes.length-1)/prepared.foes.length:target&&bossOnly?1/prepared.foes.length:target&&!bossCleared?.1:1,
      severe:!!target&&bossHeavy,specialUsed:!!specialUsed,damageByEnemy:prepared.foes.map(()=>0)};
  };
  try{
    const light=assess(f,p);bossHeavy=true;
    const heavy=assess(f,p);
    assert.equal(light.status,'estimated');assert.equal(heavy.status,'estimated');
    assert.equal(light.balance.label,'压倒性优势');assert.deepEqual(heavy.balance,light.balance);
    assert.deepEqual(heavy.diagnostics.journeys,{samples:32,completed:32,stoppedBeforeTarget:0});
    assert.deepEqual(heavy.diagnostics.target,{id:'C',visits:32,sVictories:32,aOrBetter:32,flagshipSunk:32,severe:32,flagshipDamage:1,fleetDamage:1,includeNight:true,
      engagements:{disadvantage:{visits:4,wins:4},reverse:{visits:11,wins:11}}});
    assert.equal(light.diagnostics.target.severe,0);assert(nightBattles>=64);
    bossHeavy=false;bossCleared=false;
    const failed=assess(f,p);
    assert.equal(failed.diagnostics.target.sVictories,0);
    assert.equal(failed.diagnostics.target.aOrBetter,0);
    assert.equal(failed.diagnostics.target.flagshipSunk,0);
    assert(Math.abs(failed.diagnostics.target.flagshipDamage-.1)<1e-9);
    assert(failed.balance.rank<2,'easy en-route victories cannot conceal a failed boss attack');
    escortOnly=true;
    const escorts=assess(f,p);
    assert.equal(escorts.diagnostics.target.aOrBetter,32,'sinking the escorts can earn A with the flagship alive');
    assert.equal(escorts.balance.label,'压倒性劣势','destroying escorts alone cannot conceal an untouched boss');
    escortOnly=false;bossOnly=true;
    const flagship=assess(f,p);
    assert(flagship.balance.rank>=2,'sinking the target flagship is progress even when escorts survive');
    assert.equal(flagship.diagnostics.target.sVictories,0,'a flagship kill is not an S victory');
    assert.equal(flagship.diagnostics.target.flagshipSunk,32);
  }finally{battle.runScenario=original;}
});
test('route engagement boundaries and opt-in use the selected enemy variant',t=>{
  const battle=require('../../../src/domain/combat/combat_battle'),prepare=battle.prepareBattle;
  const distribution=require('../../../src/domain/combat/encounter_distribution');
  const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
  const f=fixture(),base=profile('1-1','雷巡流'),p={...base,routePaths:[{nodes:['C']}]};
  const form=routeEncounters(p).nodes.find(node=>node.id==='C').formations[0];
  const variant={...form,ships:[...form.ships,form.ships[0]],key:'variant'};
  t.mock.method(distribution,'distribution',()=>({total:1,rows:[{count:1,formation:variant}]}));
  let roll,overrides,seen;
  t.mock.method(battle,'random',()=>{
    let draws=0;
    return ()=>{assert.equal(draws++,0,'engagement must not consume a battle or enemy draw');return roll;};
  });
  t.mock.method(battle,'prepareBattle',(fleet,enemies,options)=>{
    const prep=prepare(fleet,enemies,options);
    return enemies===variant.ships?{...prep,...overrides}:prep;
  });
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    assert.equal(prep.foes.length,variant.ships.length);
    rng(); // First combat draw should still be available.
    seen.add(opts.engagement);
    return {status:'estimated',ownHp:opts.initialHp,enemyHp:prep.foes.map(()=>0),enemyLost:1,severe:false,damageByEnemy:prep.foes.map(()=>0)};
  });
  const check=(draw,expected,changes={})=>{
    roll=draw;overrides=changes;seen=new Set();
    const [result]=evaluateRouteSeeds(f.store,f.scheme,p,{now:()=>0},[7],{includeThreats:false});
    assert.equal(result.status,'estimated',result.reasons?.join('；'));
    assert.deepEqual([...seen],[expected]);
    const {visits,engagements}=result.diagnostics.target;
    assert.equal(engagements?.disadvantage.visits??0,expected===.6?visits:0);
    assert.equal(engagements?.reverse.wins??0,expected===.8?visits:0);
  };
  for(const [draw,value] of [[0,1],[.449999,1],[.45,.8],[.749999,.8],[.75,1.2],[.899999,1.2],[.9,.6],[.999999,.6]])check(draw,value);
  check(.9,.6,{kind:'asw'});
  check(.9,.6,{combined:true});
  check(.9,.8,{combined:true,allies:[{saiun:true}]});
  for(const changes of [{hitModel:'practice'},{hitModel:undefined},{kind:'nightBattle'},{kind:'aerialRaid'},{kind:'aerialCombat'}])
    check(.9,undefined,changes);
});
test('mixed formation pilots pair engagement rolls across formations and skip non-route models',t=>{
  const battle=require('../../../src/domain/combat/combat_battle');
  const {chooseMixedFormation}=require('../../../src/domain/combat/route_estimate');
  const prep={kind:'battle',allies:[{},{},{},{}],foes:[{submarine:true},{submarine:false}]};
  t.mock.method(battle,'scenarioPlan',()=>({}));
  const rolls=[];
  t.mock.method(battle,'runScenario',(_prep,_rng,opts)=>{
    rolls.push(opts.engagement);
    return {status:'estimated',severe:false,ownLost:0,enemyLost:1};
  });
  chooseMixedFormation({...prep,hitModel:'route'},{nodeId:'J'});
  assert.equal(rolls.length,96);
  assert.deepEqual(new Set(rolls),new Set([1,.8,1.2,.6]));
  assert.deepEqual(rolls.slice(0,32),rolls.slice(32,64));
  assert.deepEqual(rolls.slice(0,32),rolls.slice(64));
  rolls.length=0;
  chooseMixedFormation({...prep,hitModel:'practice'},{nodeId:'J'});
  assert.deepEqual(rolls,Array(96).fill(undefined));
});
test('paired routes preserve attack draws and only remap T-disadvantage with a live Saiun',t=>{
  const battle=require('../../../src/domain/combat/combat_battle');
  const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
  const f=fixture({count:2}),p=profile('1-1','雷巡流'),prefix=new Map();
  Object.assign(f.store.const.$ships[2],{api_stype:7,api_maxeq:[4,0],api_ctype:0,api_aftershipid:'0'});
  f.store.const.$equips[54]={api_id:54,api_name:'彩雲',api_type:[0,0,9,9],api_saku:9};
  f.store.info.equips[101]={api_id:101,api_slotitem_id:54,api_level:0};
  const fitted=structuredClone(f.scheme);fitted.ships[1].slots[0]=101;
  let precedingDraws=1,seen;
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    seen[prep.nodeId].push([rng(),opts.engagement]);
    if(prep.nodeId==='A')for(let i=0;i<precedingDraws;i++)rng();
    return {status:'estimated',ownHp:opts.initialHp.slice(),enemyHp:prep.foes.map(()=>0),enemyLost:1,
      severe:false,specialUsed:false,damageByEnemy:prep.foes.map(()=>0)};
  });
  const run=scheme=>{
    seen={A:[],C:[]};
    const results=evaluateRouteSeeds(f.store,scheme,p,{now:()=>0},[7,0],{prefix,includeThreats:false});
    for(const result of results)assert.equal(result.status,'estimated',result.reasons?.join('；'));
    return seen;
  };
  const first=run(f.scheme);
  precedingDraws=20;
  const second=run(fitted);
  for(const id of ['A','C']){
    assert.equal(first[id].length,64);
    assert.deepEqual(new Set(first[id].map(row=>row[1])),new Set([1,.8,1.2,.6]));
    assert.deepEqual(second[id],first[id].map(([draw,multiplier])=>[draw,multiplier===.6?.8:multiplier]));
  }
  assert.notDeepEqual(first.A.map(row=>row[1]),first.C.map(row=>row[1]));
  assert.notDeepEqual(first.C.slice(0,32).map(row=>row[1]),first.C.slice(32).map(row=>row[1]));
  assert.deepEqual(run(f.scheme),{A:[],C:first.C},'identical opening is shared without shifting target draws');
});
test('an explicitly refined evaluation runs more paired reference scenarios',()=>{
  const f=fixture({count:2}),p=profile('1-1','雷巡流');
  const result=assess(f,p,{samples:64});
  assert.equal(result.status,'estimated',result.reasons?.join('；'));
  assert.equal(result.diagnostics.journeys.samples,64);
  assert.equal(assess(f,p,{samples:100000}).status,'unknown');
});
test('a selected route continues the same sample stream from the 256-journey comparison',t=>{
  const f=fixture({count:2}),p=profile('1-1','雷巡流'),checkpoints={};
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  let departures=0;
  t.mock.method(battle,'runScenario',(prep,rng,options)=>{
    if(options?.initialHp&&!prep.includeNight)departures++;
    return original(prep,rng,options);
  });
  const first=assess(f,p,{samples:256,checkpoints});
  assert.equal(first.samples,256);assert.equal(departures,256);
  const saved=JSON.stringify(checkpoints);
  const resumed=assess(f,p,{samples:1024,checkpoints});
  assert.equal(departures,1024);assert.equal(JSON.stringify(checkpoints),saved);
  assert.deepEqual(resumed,assess(f,p,{samples:1024}));
  assert.equal(departures,2048);
});
test('adaptive forecasts extend unstable samples in place and keep exactly 1024 on refinement timeout',t=>{
  const f=fixture({count:2}),p=profile('1-1','雷巡流'),battle=require('../../../src/domain/combat/combat_battle');
  const original=battle.runScenario;
  let departures=0,period=2;
  t.mock.method(battle,'runScenario',(prep,rng,options)=>{
    if(!options?.initialHp)return original(prep,rng,options);
    const stop=!prep.includeNight&&++departures%period!==0;
    return {status:'estimated',ownHp:options.initialHp.map(hp=>stop?1:hp),enemyHp:prep.foes.map(()=>0),
      enemyLost:1,severe:stop,specialUsed:false,damageByEnemy:prep.foes.map(()=>0)};
  });
  const options={samples:1024,adaptive:true};
  const full=assess(f,p,options);
  assert.equal(full.samples,4096);assert.equal(departures,4096);
  assert.equal(full.diagnostics.target.visits,2048);
  departures=0;
  const fallback=assess(f,p,{...options,now:()=>departures>1030?1e6:0});
  assert.equal(fallback.refinementTimedOut,true);assert.equal(fallback.samples,1024);
  departures=0;
  const exact=assess(f,p,{samples:1024});
  assert.deepEqual(fallback.diagnostics,exact.diagnostics);
  assert.deepEqual(fallback.balance,exact.balance);
  period=32;departures=0;
  const scarce=assess(f,p,options);
  assert.equal(scarce.samples,4096);assert.equal(scarce.diagnostics.target.visits,128);
  period=1;departures=0;
  assert.equal(assess(f,p,options).samples,1024);assert.equal(departures,1024);
});
test('sortie night contact recognizes confirmed air disadvantage and opening-night battles',()=>{
  const {friendlyNightContact}=require('../../../src/domain/combat/route_estimate');
  const own={candidates:[{shipIndex:0,rate:.6,bonus:5}]};
  assert.equal(friendlyNightContact(own,null),null);
  assert.equal(friendlyNightContact(own,{before:{min:29,max:60},required:{superiority:30,supremacy:60}}),null);
  assert.deepEqual(friendlyNightContact(own,{before:{min:30,max:60},required:{superiority:30,supremacy:60}}).states,['superiority']);
  assert.deepEqual(friendlyNightContact(own,{before:{min:60,max:60},required:{superiority:30,supremacy:60}}).states,['supremacy']);
  const step=(min,max,range)=>({before:{min,max},required:{superiority:30,supremacy:60},...(range?{enemyAirPowerRange:range}:{})});
  assert.deepEqual(friendlyNightContact(own,step(7,13)).states,['disadvantage']);
  assert.equal(friendlyNightContact(own,step(6,6)),null,'one third is loss');
  assert.equal(friendlyNightContact(own,step(14,14)),null,'parity cannot trigger our contact');
  assert.equal(friendlyNightContact(own,step(13,14)),null,'a range crossing parity is uncertain');
  assert.deepEqual(friendlyNightContact(own,step(7,12,{min:18,max:20})).states,['disadvantage']);
  assert.equal(friendlyNightContact(own,step(7,13,{min:18,max:20})),null);
  assert.deepEqual(friendlyNightContact(own,null,{openingNight:true}).states,['openingNight']);
});
test('an opening-night route passes night contact into the actual battle simulation',()=>{
  const map=require('../../../data/sortie/encounters/1-1.json'),oldKind=map.nodes.A.kind;
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const f=fixture({count:1,fire:70,torpedo:50,armor:35,hp:60}),p=profile('1-1','雷巡流');
  f.store.const.$ships[1].api_maxeq=[1,0];f.store.info.ships[1].api_lv=99;
  f.store.const.$equips[99001]={api_id:99001,api_name:'夜偵',api_type:[0,0,10,50],api_saku:3,api_houm:1};
  f.store.info.equips[99001]={api_id:99001,api_slotitem_id:99001,api_level:0,api_alv:0};
  f.scheme.ships[0].slots=[99001,-1];map.nodes.A.kind='nightBattle';let observed=false;
  battle.runScenario=(prepared,rng,options)=>{
    if(options?.initialHp&&prepared.kind==='nightBattle'){
      assert.deepEqual(prepared.practiceNightContact?.states,['openingNight']);observed=true;
    }
    if(options?.initialHp)return {status:'estimated',ownHp:options.initialHp.slice(),enemyHp:prepared.foes.map(()=>0),
      enemyLost:1,severe:false,specialUsed:!!options.specialUsed,damageByEnemy:prepared.foes.map(()=>0)};
    return original(prepared,rng,options);
  };
  try{const result=assess(f,p);assert.equal(result.status,'estimated',result.reasons?.join('；'));assert(observed);}
  finally{map.nodes.A.kind=oldKind;battle.runScenario=original;}
});
test('known route weights combine objective progress while retaining honest per-branch scenario counts',()=>{
  const {combineBranches}=require('../../../src/domain/combat/route_estimate');
  const {fromRatio}=require('../../../src/domain/combat/combat_balance');
  const reading=(path,progress,completed)=>({status:'estimated',path:[path,'C'],
    balance:fromRatio((progress+.05)/(1-progress+.05)),reasons:[],
    diagnostics:{journeys:{samples:32,completed,stoppedBeforeTarget:32-completed},
      target:{id:'C',visits:completed,sVictories:completed},nodes:[]}});
  const safe=reading('A',.8,30),risky=reading('B',.2,8);
  const combined=combineBranches([{probability:.9,result:safe},{probability:.1,result:risky}]);
  const expected=fromRatio((.74+.05)/(1-.74+.05));
  assert(Math.abs(combined.balance.ratio-expected.ratio)<1e-9);
  assert.deepEqual(combined.diagnostics.representativePath,['B','C']);
  assert.equal(combined.diagnostics.journeys.completed,8);
  assert.deepEqual(combined.diagnostics.branches.map(row=>row.weight),[.9,.1]);
  assert.match(combined.reasons.at(-1),/逐点明细为综合较不利分支/);
  assert.equal(combineBranches([{probability:1,result:safe},{probability:.5,result:risky}]),null);
});
test('route evaluation actually simulates both weighted paths with their own histories',()=>{
  const old=plans.planningPath;
  const f=fixture({count:4,fire:70,torpedo:50,armor:35,hp:60}),base=profile('1-1','雷巡流');
  const p={...base,routePaths:[{nodes:['A','C']},{nodes:['B','C']}],
    mapPreview:{...base.mapPreview,nodes:[...base.mapPreview.nodes,{id:'B'}]}};
  plans.planningPath=(_route,nodes)=>({chance:{probability:nodes[0]==='A'?.8:.2}});
  try{
    const result=assess(f,p);
    assert.equal(result.status,'estimated',result.reasons?.join('；'));
    assert.equal(result.diagnostics.branches.length,2);
    assert.deepEqual(result.diagnostics.branches.map(row=>row.weight),[.8,.2]);
    assert.deepEqual(result.diagnostics.branches.map(row=>row.path),[['A','C'],['B','C']]);
    assert(result.diagnostics.branches.every(row=>row.journeys.samples===32));
    for(const branch of result.diagnostics.branches){
      assert.deepEqual(branch.formations.map(n=>n.id),branch.path);
      assert(branch.formations.every(n=>n.ownFormation==='lineAhead'));
    }
    const {evaluateRouteSeeds}=require('../../../src/domain/combat/route_estimate');
    const seeds=[23,7,9,23];
    const readings=evaluateRouteSeeds(f.store,f.scheme,p,{route:{area:p.area},now:()=>0},seeds);
    assert.deepEqual(readings,seeds.map(seed=>assess(f,p,{seed})));
    plans.planningPath=()=>({chance:{probability:null}});
    const unknown=assess(f,p);
    assert.equal(unknown.status,'estimated');assert.equal(unknown.diagnostics.branches,undefined);
    assert(unknown.reasons.some(reason=>reason.includes('分支参考概率不完整')));
    assert.equal(unknown.diagnostics.branchUncertain,true);
  }finally{plans.planningPath=old;}
});
test('land aviation uses an explicit zero-damage reference but missing land capability remains unknown',()=>{
  const map=require('../../../data/sortie/encounters/1-1.json'),original=map.nodes.A.phases.base.patterns;
  map.nodes.A.phases.base.patterns=[{pattern:100,enemyShips:[{apiId:1665,apiIdStatus:'verified(test)'}],formation:['単縦']}];
  try{
    const f=fixture({count:1,type:2});
    const entry=f.scheme.ships[0],master=f.store.const.$ships[entry.id];
    Object.assign(master,{api_ctype:0,api_aftershipid:'0',api_slot_num:1,api_maxeq:[10]});
    f.store.const.$equips[26]={api_id:26,api_name:'瑞雲',api_type:[0,0,11,0],api_baku:4,api_raig:0,api_tais:0,api_houg:0};
    f.store.info.equips[600]={api_id:600,api_slotitem_id:26,api_level:0};entry.slots=[600];
    const airPower={status:'range',slots:[{shipId:entry.id,slot:0,planes:[10,10],aircraftType:11,
      effectiveAntiAir:[0,0],proficiencyBonus:[0,0]}]};
    const result=assess(f,profile('1-1','雷巡流'),{airPower});
    assert.equal(result.status,'estimated',result.reasons?.join('；'));
    assert(result.reasons.some(reason=>reason.includes('假设航空开幕对陆上目标伤害为零')));
    const partialLoss=assess(f,profile('1-1','雷巡流'));
    assert.equal(partialLoss.status,'estimated',partialLoss.reasons?.join('；'));
    assert(partialLoss.reasons.some(reason=>reason.includes('对地飞机按损耗范围中间架数')));
    delete f.store.const.$equips[26];
    const unknown=assess(f,profile('1-1','雷巡流'));
    assert.equal(unknown.status,'unknown');
  }finally{map.nodes.A.phases.base.patterns=original;}
});
test('ground aircraft reference preserves confirmed depletion and flags assumed loss bounds',()=>{
  const f=fixture(),entry=f.scheme.ships[0],master=f.store.const.$ships[entry.id];
  master.api_maxeq=[10,4,0];entry.slots=[101,102,103];
  f.store.const.$equips[26]={api_id:26,api_name:'瑞雲',api_type:[0,0,11,0],api_baku:4};
  for(const id of entry.slots)f.store.info.equips[id]={api_id:id,api_slotitem_id:26,api_level:0};
  assert.deepEqual(groundReferenceSlots(f.store,entry,{status:'estimated',slots:{0:[0,10],1:0,2:0}}),
    {slots:{0:5,1:0,2:0},assumed:true});
  assert.deepEqual(groundReferenceSlots(f.store,entry,{status:'estimated',slots:{0:[1,10],1:0,2:0}}),
    {slots:{0:[1,10],1:0,2:0},assumed:false});
  // Unknown interception cannot replenish an empty departure slot. Only the
  // other slot needs the midpoint fallback, not an unverified positive count.
  assert.deepEqual(groundReferenceSlots(f.store,entry,{status:'unknown',slots:{0:0,1:4}}),
    {slots:{0:0,1:2},assumed:true});
  assert.deepEqual(groundReferenceSlots(f.store,entry,{status:'unknown',slots:{0:0,1:0}}),
    {slots:{0:0,1:0},assumed:false});
});
test('time budget exhaustion and an unverified path cannot generate a grade',()=>{
  const f=fixture(),p=profile('1-1','雷巡流');let clock=0;
  const timeout=assess(f,p,{now:()=>clock+=60});
  assert.equal(timeout.status,'unknown');assert.equal(timeout.reasonCode,'timeBudgetExceeded');assert.match(timeout.reasons[0],/时间预算/);
  assert.equal(timeout.balance,undefined);
  assert.equal(assess(f,{...p,selectedPathsVerified:false}).status,'unknown');
  const excess=assess(f,{...p,routePaths:Array.from({length:9},()=>p.routePaths[0])});
  assert.equal(excess.status,'unknown');assert.match(excess.reasons[0],/分支超过计算预算/);
});
test('a longer background time budget retains the same reference scenarios',()=>{
  const f=fixture(),p=profile('1-1','雷巡流');let clock=0;
  const expected=assess(f,p),reading=assess(f,p,{now:()=>clock+=4,timeBudgetMs:500});
  assert.equal(reading.status,'estimated');assert.deepEqual(reading.balance,expected.balance);
  assert(clock>50,'the calculation exceeded the short synchronous budget');
});
test('reference scenarios are reproducible for the same fleet and route',()=>{
  const f=fixture(),p=profile('1-1','雷巡流');
  const first=assess(f,p),second=assess(f,p);
  assert.equal(first.status,'estimated');assert.equal(second.status,'estimated');
  assert.deepEqual(first.balance,second.balance);assert.equal(first.uncertain,second.uncertain);
});
test('small armor changes do not switch to an unrelated weaker enemy formation',()=>{
  const p=profile('1-1','雷巡流');
  const first=assess(fixture({fire:35,torpedo:25,armor:28,hp:25}),p);
  const second=assess(fixture({fire:35,torpedo:25,armor:29,hp:25}),p);
  assert.equal(first.status,'estimated');assert.equal(second.status,'estimated');
  assert.equal(first.balance.label,second.balance.label);
});
test('qualifying Nelson fleet uses the explicit special-attack formation as a reference',()=>{
  const f=fixture({count:6,type:9,fire:100,torpedo:20,armor:30,hp:100});
  for(const entry of f.scheme.ships){
    Object.assign(f.store.const.$ships[entry.id],{api_name:entry.id===1?'Nelson改':`测试舰${entry.id}`,
      api_ctype:0,api_aftershipid:'0'});
    Object.assign(f.store.info.ships[entry.id],{api_lucky:[40,99],api_lv:99});
  }
  const r=assess(f,profile('1-1','雷巡流'));
  assert.equal(r.status,'estimated');
  assert(r.reasons.some(reason=>reason.includes('特殊炮击发动阵形')));
  assert.deepEqual(r.diagnostics.nodes.map(n=>n.ownFormation),['lineAhead','doubleLine']);
  const phase=require('../../../data/sortie/encounters/1-1.json').nodes.A.phases.base,original=phase.patterns;
  try{
    // Even a node labelled battle can lack a target for special shelling.
    for(const [apiId,formation] of [[1530,'lineAbreast'],[1665,'lineAhead']]){
      phase.patterns=[{pattern:1,enemyShips:[{apiId,apiIdStatus:'verified(test)'}],formation:['単縦']}];
      const result=assess(f,profile('1-1','雷巡流'));
      assert.equal(result.status,'estimated',result.reasons?.join('；'));
      assert.equal(result.diagnostics.nodes[0].ownFormation,formation);
    }
  }finally{phase.patterns=original;}
});
test('1-5 ASW equipment improves the same fleet and unknown bonuses never become zero attacks',()=>{
  const f=fixture({count:4,type:1,fire:20,torpedo:20,armor:12,hp:25});
  f.store.const.$equips[47]={api_id:47,api_name:'三式水中探信儀',api_type:[0,0,14,14],api_tais:10};
  for(const ship of f.scheme.ships){
    const master=f.store.const.$ships[ship.id];Object.assign(master,{api_ctype:0,api_aftershipid:'0'});
    f.store.info.ships[ship.id].api_taisen=[85,85];
    f.store.info.equips[100+ship.id]={api_id:100+ship.id,api_slotitem_id:47,api_level:0};
  }
  const p=profile('1-5','中路四海防流'),baseline=assess(f,p);
  const fitted={...f,scheme:{...f.scheme,ships:f.scheme.ships.map(ship=>({...ship,slots:[100+ship.id,-1]}))}};
  const improved=assess(fitted,p);
  assert.equal(baseline.status,'estimated');assert.equal(improved.status,'estimated');
  assert(improved.balance.ratio>baseline.balance.ratio);
  // Missing remodel-chain data makes the blue bonus uncertain; the route must
  // not silently drop those ASW attacks and still present a comparison.
  const unknownStore={...f.store,const:{...f.store.const,$ships:{...f.store.const.$ships}}};
  for(const ship of fitted.scheme.ships){unknownStore.const.$ships[ship.id]={...unknownStore.const.$ships[ship.id]};delete unknownStore.const.$ships[ship.id].api_aftershipid;}
  const uncertain=assess({...fitted,store:unknownStore},p);
  assert.equal(uncertain.status,'unknown');assert.equal(uncertain.balance,undefined);
});

test('PT approaches compare once per snapshot and outfit, independent of forecast seeds and batches',t=>{
  const battle=require('../../../src/domain/combat/combat_battle'),original=battle.runScenario;
  const {withEquipmentIndexCache}=require('../../../src/domain/fleet/equipment_planner');
  const f=transportFleet();
  f.store.info.basic.api_level=112;
  const p={...previewForMap('5-6',{phase:'gauge1',paths:[['A','C2','D','E','G']],encounterStage:'before'}),
    referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
  t.mock.method(require('../../../src/domain/combat/combat_air_asw'),'deriveEnemyAir',()=>({status:'known',attacks:[],reasons:[]}));
  const pilots=[],formal=[];
  t.mock.method(battle,'runScenario',(prep,rng,options)=>{
    if(prep.nodeId==='C2'){
      if(!options.initialHp){
        pilots.push(prep.ownFormation);
        return {status:'estimated',severe:prep.ownFormation==='lineAhead',ownLost:.3};
      }
      formal.push(prep.ownFormation);
    }
    return original(prep,rng,options);
  });
  const choice=(fleet,seed=0)=>{
    const result=assess(fleet,p,{seed});
    assert.equal(result.status,'estimated',result.reasons?.join('；'));
    return result.diagnostics.nodes.find(row=>row.id==='C2').ownFormation;
  };
  withEquipmentIndexCache(f.store,()=>{
    assert.equal(choice(f),'doubleLine');
    assert.equal(pilots.length,256);
    assert.equal(choice(f,17),'doubleLine');
    assert.equal(pilots.length,256);
    assert.deepEqual(new Set(formal),new Set(['doubleLine']));
    const swapped=structuredClone(f.scheme);
    [swapped.ships[0],swapped.ships[1]]=[swapped.ships[1],swapped.ships[0]];
    assert.equal(choice({...f,scheme:swapped}),'doubleLine');
    assert.equal(pilots.length,512);
  });
  const short=transportFleet(3);
  short.store.info.basic.api_level=112;
  assert.equal(choice(short),undefined);
  assert.equal(pilots.length,512);
  t.mock.method(battle,'deriveFleetSpecial',()=>({status:'known',available:true,formation:'doubleLine',rate:1,
    hpLimits:[[0,.5]],phase:'day-night',attacks:[{index:0,hits:1,power:120,nightPower:120}]}));
  choice(f);
  assert.equal(pilots.length,512,'respect the assigned or reserved salvo');
});

test('5-6 records standard cargo only for the active transport gauge after unloading',t=>{
  const f=transportFleet();
  f.store.info.basic.api_level=112;
  t.mock.method(require('../../../src/domain/combat/combat_air_asw'),'deriveEnemyAir',()=>({status:'known',attacks:[],reasons:[]}));
  const path=['A','C2','D','E','G'];
  const p={...previewForMap('5-6',{phase:'gauge1',paths:[path],encounterStage:'before'}),
    referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
  const result=assess(f,p);
  assert.equal(result.status,'estimated',result.reasons?.join('；'));
  assert.deepEqual(result.diagnostics.target.transport,{s:30,a:21});
  const {transportPoints}=require('../../../src/domain/combat/transport_points');
  const map=require('../../../src/shared/route_data').getEncounter('5-6');
  const fleet=[{master:{api_name:'鬼怒改二',api_stype:3},items:[{type:24},{type:30},{type:46},{type:43}]},
    {master:{api_stype:2},items:[{type:1}]}];
  assert.deepEqual(transportPoints(map,path,'before',fleet),{s:31,a:21});
  assert.deepEqual(transportPoints(map,path,'before',fleet,25),{s:25,a:21});
  assert.deepEqual(transportPoints(map,['G'],'before',fleet),{s:0,a:0});
  assert.equal(transportPoints(map,path,'after',fleet),null);
  assert.equal(transportPoints(map,['N'],'before',fleet),null);
});

test('5-6 saves the one-use salvo and its formation until the armored Z flagship',t=>{
  const f=transportFleet(),battle=require('../../../src/domain/combat/combat_battle');
  const p={...previewForMap('5-6',{phase:'gauge3',paths:[[...'IOQUXZ']],encounterStage:'final'}),
    referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
  f.store.info.basic.api_level=112;
  t.mock.method(require('../../../src/domain/combat/combat_air_asw'),'deriveEnemyAir',()=>({status:'known',attacks:[],reasons:[]}));
  t.mock.method(battle,'deriveFleetSpecial',()=>({status:'known',available:true,formation:'doubleLine',rate:1,
    hpLimits:[[0,.5]],phase:'day-night',attacks:[{index:0,hits:1,power:120,nightPower:120}]}));
  const seen=new Set();
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    if(opts?.initialHp){
      seen.add(prep.nodeId);
      assert.equal(!!prep.special,prep.nodeId==='Z',prep.nodeId);
      assert.equal(prep.ownFormation==='doubleLine',prep.nodeId==='Z',prep.nodeId);
    }
    return {status:'estimated',ownHp:prep.allies.map(s=>s.initialHp),enemyHp:prep.foes.map(()=>0),enemyLost:1,severe:false,damageByEnemy:prep.foes.map(()=>0)};
  });
  const result=assess(f,p);
  assert.equal(result.status,'estimated',result.reasons?.join('；'));
  assert.ok(seen.has('Z')&&seen.size>1);
});

test('2-1 and 2-2 objective reviews extend 32 to 256 without replaying the screen',t=>{
  const battle=require('../../../src/domain/combat/combat_battle');
  const original=battle.runScenario;
  let runs=0;
  t.mock.method(battle,'runScenario',(...args)=>{runs++;return original(...args);});
  const f=fixture({count:6,type:2,fire:70,torpedo:50,armor:35,hp:60});
  for(const [i,name,type] of [[0,'深海棲艦戦 Mark.II',6],[1,'深海棲艦攻',8],[2,'深海棲艦爆',7]])
    f.store.const.$equips[200+i]={api_id:200+i,api_name:name,api_type:[0,0,type],api_baku:type===7?6:0,api_raig:type===8?6:0};
  for(const [area,target,objective] of [['2-1','A',{objectiveEnemyGroups:{carrier:[1523],transport:[1513,1526]}}],
    ['2-2','B',{objectiveEnemyIds:[1513,1526]}]]){
    const option=plans.recommendedOptions(area,target)[0],map=previewForMap(area,{target,paths:plans.optionPaths(option)});
    const p={...map,referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
    const opts={route:{area,targetNodes:[target]},...objective},checkpoints={};
    runs=0;
    const run=(samples,checkpoints)=>evaluateRoute(f.store,f.scheme,p,{...opts,now:()=>0,samples,checkpoints},
      {runs:new Map(),includeThreats:false});
    const full=run(256),total=runs;
    assert.ok(total>=256);
    runs=0;
    run(32,checkpoints);
    const resumed=run(256,checkpoints);
    assert.deepEqual(resumed.diagnostics,full.diagnostics);
    assert.equal(runs,total);
  }
});

test('B99 assigns one Nagato salvo formation per 4-5 journey, including both long detours',t=>{
  const f=transportFleet();
  for(const id of [1,2]){
    Object.assign(f.store.const.$ships[id],{api_stype:9,api_name:id===1?'長門改二':'陸奥改二',api_houg:[100,100]});
    Object.assign(f.store.info.ships[id],{api_maxhp:95,api_nowhp:95,api_karyoku:[100,100],api_soukou:[100,100],api_lv:99,api_lucky:[40,99]});
  }
  for(const id of [3,4,5,6])f.store.const.$ships[id].api_stype=5;
  f.store.info.basic.api_level=112;
  t.mock.method(require('../../../src/domain/combat/combat_air_asw'),'deriveEnemyAir',()=>({status:'known',attacks:[],reasons:[]}));
  for(const path of ['ABEMRSQONT','CDHKMRSQONT','ADHKT','CDHT']){
    const p={...previewForMap('4-5',{paths:[[...path]],encounterStage:'before'}),
      referenceOnly:false,selectedPathsVerified:true,incomplete:false,truncated:false};
    const result=assess(f,p);
    assert.equal(result.status,'estimated',result.reasons?.join('；'));
    const nodes=result.diagnostics.nodes;
    assert.equal(nodes.filter(n=>n.ownFormation==='echelon').length,1,path);
    assert.equal(nodes.at(-1).ownFormation,'lineAhead');
    for(const n of nodes.filter(n=>['B','D','O'].includes(n.id)))assert.equal(n.ownFormation,'lineAbreast',n.id);
    if(path==='CDHT')assert.equal(nodes[1].ownFormation,'echelon');
  }
});
