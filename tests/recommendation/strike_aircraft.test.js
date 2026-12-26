'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {strikeFits}=require('../../src/recommendation/loadout/strike_aircraft');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {compareRouteDefense}=require('../../src/recommendation/loadout/smoke_refit');
const assessment=require('../../src/application/combat_assessment');
const {evaluateSearchRoute}=require('../../src/domain/routes/normal_routes');
const {routeOptions,planningPath}=require('../../src/domain/routes/route_plans');
const {fitRouteLoS}=require('../../src/domain/routes/route_los');

function fixture(area='6-2'){
  const store=require('../helpers/workbench_fixture')(),{info}=store;
  const ships=[9,18,4,4,2,2].map((stype,i)=>{
    const id=i+1,caps=id===2?[32,24,24,10]:[0,0];
    Object.assign(store.const.$ships[id],{api_stype:stype,api_ctype:999,api_aftershipid:0,api_slot_num:caps.length,api_maxeq:caps});
    store.const.$shipTypes[stype]={api_equip_type:stype===18?{6:1,7:1,8:1}:{12:1,21:1,39:1}};
    Object.assign(info.ships[id],{api_slot:caps.map(()=>-1),api_slot_ex:-1,api_onslot:caps,api_sakuteki:[id===1?225:169,240]});
    return {id,slots:id===2?[101,102,103,104]:[-1,-1],ex:id===6?105:-1};
  });
  store.const.$exslotEquips=[12,21,39];
  for(const [id,mid,t,aa,los,atk] of [[101,53,6,12,0,0],[102,18,8,1,1,10],[103,60,7,4,0,4],[104,22,6,10,0,0],
    [105,106,12,4,4,0],[106,52,8,1,2,13],[107,319,7,3,0,12],[108,27,12,2,3,0],[109,144,8,1,4,15]]){
    store.const.$equips[mid]={api_id:mid,api_name:'gear'+mid,api_type:[3,5,t,t],api_tyku:aa,api_saku:los,
      api_raig:t===8?atk:0,api_baku:t===7?atk:0};
    info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:0,api_alv:t===12?0:7};
  }
  const scheme={fleet:1,ships},option=routeOptions(area,'boss').find(o=>o.key==='guide:6-2-torpedo')||routeOptions(area,'boss')[0];
  const makeTrial=scheme=>({scheme,route:evaluateSearchRoute(store,{area,target:'boss',scheme}),
    scores:{airGoalTier:3,airRankingTier:3,airGoalShortfall:0}});
  const base=makeTrial(scheme),inventory=availableEquipment(store);
  return {store,base,option,makeTrial,inventory,goal:{destination:option.nodes.at(-1),rank:'S'}};
}
const fits=({store,base,option,makeTrial,inventory},holds=[])=>strikeFits(store,base,inventory,holds,[option.nodes],makeTrial);
const deck=row=>row.scheme.ships[1].slots;

test('6-2 keeps the I branch with a low-scout bomber or a stronger pair plus an expansion radar',()=>{
  const args=fixture(),{base,makeTrial,option}=args,before=structuredClone(base.scheme);
  assert.equal(base.route.lineOfSight.scoresByCoefficient[3],41.6);
  const direct=structuredClone(before);direct.ships[1].slots[1]=106;
  assert.notEqual(planningPath(makeTrial(direct).route,option.nodes).chance.probability,1);
  const trials=fits(args),pair=trials.find(row=>deck(row)[1]===106&&deck(row)[2]===107);
  assert(pair);assert.equal(pair.scheme.ships[5].ex,108);
  assert.equal(pair.route.lineOfSight.scoresByCoefficient[3],42.2);
  assert(trials.some(row=>deck(row)[1]===102&&deck(row)[2]===107&&row.scheme.ships[5].ex===105));
  for(const row of trials)assert.equal(planningPath(row.route,option.nodes).chance.probability,1);
  assert(fits(args,[{id:6,keep:{ex:true}}]).every(row=>deck(row)[1]===102));
  assert.deepEqual(fits(args,[{id:2,keep:{1:true,2:true}}]),[]);
  assert.deepEqual(base.scheme,before);
});

test('LoS repair breaks equal-distance ties by strike strength and proficiency',()=>{
  const {store,base,option,makeTrial}=fixture();
  store.const.$equips[60].api_saku=3;
  store.info.equips[110]={...store.info.equips[107],api_id:110,api_alv:0};
  store.info.equips[111]={...store.info.equips[107],api_id:111,api_slotitem_id:16};
  store.const.$equips[16]={...store.const.$equips[319],api_id:16,api_baku:7};
  const stock=availableEquipment(store).reverse();
  const fitted=fitRouteLoS(store,base.scheme,stock,{route:makeTrial(base.scheme).route,nodes:option.nodes,
    heldSlots:[{id:2,keep:{0:true,1:true,3:true}}]});
  assert.equal(fitted.ships[1].slots[2],107);
});

test('without an upper gate, consider elite aircraft, respect scoped stock, occupied copies and night roles',()=>{
  const args=fixture('2-3');
  assert(fits(args).some(r=>deck(r)[1]===109&&deck(r)[2]===107));
  args.inventory=args.inventory.filter(item=>item.id!==109);
  Object.assign(args.store.const.$ships[1],{api_stype:18,api_maxeq:[20,20]});
  args.store.info.ships[1].api_onslot=[20,20];
  args.base.scheme.ships[0].slots[0]=106;
  const rows=fits(args);
  assert(rows.length&&rows.every(r=>deck(r)[1]===102));
  args.store.const.$equips[60].api_type[3]=58;
  assert.deepEqual(fits(args),[]);
});

test('matched review keeps necessary fighter-bombers and rejects incomplete or worse-arrival series',t=>{
  const args=fixture(),{base,makeTrial}=args;
  let needsAir=true,partial=false,retreat=false;
  args.makeTrial=scheme=>{
    const row=makeTrial(scheme);
    if(needsAir&&deck(row)[2]===107)row.scores.airGoalShortfall=1;
    return row;
  };
  const read=({report,samples})=>{
    const improved=deck(report)[2]===107,completed=improved&&retreat?48:50;
    return {status:'estimated',diagnostics:{journeys:{samples,completed},target:{id:'K',visits:completed,
      sVictories:improved?deck(report)[1]===106?47:44:40}}};
  };
  t.mock.method(assessment,'assessComparison',read);
  t.mock.method(assessment,'assessVictorySeeds',(input,seeds)=>seeds.slice(partial?1:0).map(()=>read(input)));
  assert.equal(compareRouteDefense(args),base);
  needsAir=false;partial=true;assert.equal(compareRouteDefense(args),base);
  partial=false;retreat=true;assert.equal(compareRouteDefense(args),base);
  retreat=false;assert.deepEqual(deck(compareRouteDefense(args)),[101,106,107,104]);
});

test('two flight decks use different copies and cannot take a held fighter to complete FBA',()=>{
  const args=fixture('2-3'),{store,base}=args;
  Object.assign(store.const.$ships[1],{api_stype:18,api_maxeq:[20,20]});
  store.info.ships[1].api_onslot=[20,20];
  for(const [id,source] of [[110,109],[111,102],[112,104],[113,101]])
    store.info.equips[id]={...store.info.equips[source],api_id:id};
  base.scheme.ships[0].slots=[111,112];
  base.scheme.ships[1].slots[2]=113;
  args.inventory=availableEquipment(store);
  const holds=[{id:2,keep:{0:true,3:true}}],rows=fits(args,holds);
  const joint=rows.find(r=>deck(r)[2]===107&&[109,110].includes(deck(r)[1])&&
    [109,110].includes(r.scheme.ships[0].slots[0]));
  assert(joint);
  for(const row of rows){
    assert.equal(deck(row)[0],101);assert.equal(deck(row)[3],104);
    const ids=row.scheme.ships.flatMap(s=>s.slots.concat(s.ex)).filter(id=>id>0);
    assert.equal(new Set(ids).size,ids.length);
  }
});

test('a winning strike package updates the Boss record on the same dispatch and full sample size',t=>{
  const args=fixture(),{base}=args,bases=[{targets:['K','K']}];
  base.questPlan={...args.goal,proposal:{bases},name:'equipped',samples:2048,wins:1280,arrivals:1600,
    winRate:40/64,arrivalRate:50/64,comparisons:[{name:'equipped'}]};
  const read=({samples,landBases})=>{
    assert.deepEqual(landBases,bases);
    return {status:'estimated',diagnostics:{journeys:{samples,completed:51},target:{id:'K',visits:51,sVictories:45}}};
  };
  t.mock.method(assessment,'assessComparison',read);
  t.mock.method(assessment,'assessVictorySeeds',(input,seeds)=>{
    assert.equal(seeds.length,32);return seeds.map(()=>read(input));
  });
  const winner=compareRouteDefense(args);
  assert.equal(winner.questPlan.name,'strike-aircraft');
  assert.equal(winner.questPlan.wins,1440);
  assert.equal(winner.questPlan.samples,2048);
  assert.deepEqual(winner.questPlan.comparisons.at(-1).ships,winner.scheme.ships);
  assert.equal(base.questPlan.name,'equipped');
});

test('cached strike inventory still honors changed holds on the same snapshot',()=>{
  const {withEquipmentIndexCache}=require('../../src/domain/fleet/equipment_planner');
  const args=fixture(),expected=fits(args);
  assert(expected.length>0);
  withEquipmentIndexCache(args.store,()=>{
    assert.deepEqual(fits(args),expected);
    const locked={id:2,keep:[true,true,true,true]};
    assert.deepEqual(fits(args,[locked]),[]);
    assert.deepEqual(fits(args),expected);
  });
});
