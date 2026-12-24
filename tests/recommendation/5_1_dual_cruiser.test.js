'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {context}=require('../../src/recommendation/context');
const {questRequirements,questSeeds,satisfiesQuests}=require('../../src/recommendation/quest_constraints');
const {recommendNormalFleet,recommendNormalFleetParallel}=require('../../src/recommendation/normal');
const plans=require('../../src/domain/routes/route_plans');
const {evaluateSearchRoute}=require('../../src/domain/routes/normal_routes');
const {Controller}=require('../../src/application/controller');

const codes=['Bq13','By15'],upper='guide:5-1-upper-bb-cl';
const args={area:'5-1',fleet:1,questCodes:codes,airGoal:'ignore',
  automaticFilters:{minLevel:0,excludeUnremodeled:false,excludeFatigued:false}};
function stock(){
  const store=fixture();
  const ships=[[1,'夕張改二特',3],[2,'由良改二',3],[3,'比叡改二',8],[4,'霧島改二',8],
    [5,'睦月改二',2],[6,'如月改二',2],[7,'金剛改二',8]];
  delete store.const.$ships[8];delete store.info.ships[8];
  for(const [id,name,type] of ships){
    Object.assign(store.const.$ships[id],{api_name:name,api_yomi:`ship${id}`,api_stype:type,api_aftershipid:0});
    Object.assign(store.info.ships[id],{api_lv:90,api_cond:49,api_maxhp:50,api_nowhp:50,
      api_karyoku:[80,80],api_sakuteki:[80,80],api_soukou:[70,70],api_kaihi:[70,70],
      api_lucky:[20,20],api_kyouka:[0,0,0,0]});
    store.const.$shipTypes[type]={api_equip_type:{1:1}};
  }
  require('../../data/sortie/enemy_equipment.json').equipment.forEach((eq,i)=>{
    const id=1501+i;
    store.const.$equips[id]={api_id:id,api_name:eq.name,api_type:[0,0,eq.equipmentTypeId,eq.iconType],
      api_baku:eq.stats.bomber||0,api_raig:eq.stats.torpedo||0,api_tyku:eq.stats.antiAir||0};
  });
  store.const.$equips[1999]={api_id:1999,api_name:'深海対空レーダー',api_type:[0,0,12,11],api_tyku:6};
  store.info.equips[101]={api_slotitem_id:101,api_level:0};
  store.const.$equips[101]={api_id:101,api_type:[0,0,1,1],api_name:'小口径主砲',api_houg:5};
  return store;
}
function checkUpper(store,row,option){
  assert(row);assert.equal(row.routeKey,upper);
  assert.deepEqual(row.selectedPath,['B','C','F','J']);
  assert.deepEqual(row.route.ships.map(ship=>ship.stype).sort((a,b)=>a-b),[2,2,3,3,8,8]);
  assert.equal(row.scheme.ships[0].id,1);
  assert.deepEqual(row.scheme.ships.map(ship=>ship.id).sort((a,b)=>a-b),[1,2,3,4,5,6]);
  assert(satisfiesQuests(store,row.scheme,questRequirements(codes)));
  assert(plans.fleetRequirementAssessment(row.route,option).eligible);
  const actual=evaluateSearchRoute(store,{area:'5-1',target:'boss',fleet:1,scheme:row.scheme});
  assert(plans.fleetRequirementAssessment(actual,option).eligible);
  assert.deepEqual(plans.optionPlanning(actual,option).nodes,row.selectedPath);
  assert.deepEqual(plans.planningPath(actual,row.selectedPath,{allowTentative:false}).chance,row.pathChance);
  assert.equal(row.pathChance.probability,1);
  assert.doesNotThrow(()=>new Controller({getStore:()=>store}).preview('fleet',row.scheme));
}

test('5-1 Bq13+By15 searches dual cruisers alongside a three-battleship lower route',async()=>{
  const store=stock(),before=JSON.stringify(store),quests=questRequirements(codes);
  const routes=plans.recommendedOptions('5-1','boss'),option=routes.find(route=>route.key===upper);
  assert(option,'the dual-cruiser preset is present');
  const seeds=questSeeds(store,context(store,args,1),args,quests,
    {routes,templates:routes.flatMap(route=>route.templates||[])});
  assert(seeds.some(rows=>rows.length===6&&rows.map(row=>row.id).sort((a,b)=>a-b).join(',')==='1,2,3,4,5,6'),
    'the unfixed task search generates the dual-cruiser candidate');
  assert(seeds.some(rows=>rows.length===6&&rows.map(row=>row.id).sort((a,b)=>a-b).join(',')==='1,3,4,5,6,7'),
    'the same inventory also generates the three-battleship alternative');
  const batches=[];
  const result=await recommendNormalFleetParallel(store,args,(batch,run)=>{
    if(batch.kind.startsWith('boss-')&&batch.inputs&&batch.items){
      batches.push({kind:batch.kind,inputs:batch.inputs.map(input=>({key:input.option.key,goal:input.goal,
        ids:input.report.scheme.ships.map(ship=>ship.id)}))});
      // Deterministic combat samples isolate the search and comparison from
      // incomplete synthetic enemy aircraft data. Routing remains real.
      return batch.items.map(([index])=>{
        const input=batch.inputs[index],arrivals=Math.floor(48*input.basis.probability);
        return {arrivals,wins:Math.min(arrivals,input.option.key===upper?20:10)};
      });
    }
    return run();
  });
  const upperResult=result.routeResults.find(route=>route.key===upper);
  assert.equal(upperResult?.status,'available',JSON.stringify(result.routeResults));
  const row=result.recommendations[upperResult.recommendationIndex];checkUpper(store,row,option);
  const lower=result.routeResults.find(route=>route.groupKey==='guide:5-1-heavy-dd'&&route.status==='available');
  assert(lower,'the three-battleship lower group must also enter the task comparison');
  const lowerRow=result.recommendations[lower.recommendationIndex];
  assert(satisfiesQuests(store,lowerRow.scheme,quests));
  assert.equal(lowerRow.route.ships.filter(ship=>[8,9,10].includes(ship.stype)).length,3);
  assert.equal(row.questPlan?.rank,'S');assert.equal(lowerRow.questPlan?.rank,'S');
  assert(batches.some(batch=>batch.inputs.some(input=>input.key===upper&&input.goal.rank==='S')),
    'the dual-cruiser fleet reaches task combat comparison');
  assert(batches.some(batch=>batch.inputs.some(input=>input.ids.includes(7)&&input.goal.rank==='S')),
    'the three-battleship alternative also reaches task combat comparison');
  assert.equal(result.recommendations[0].routeKey,upper,'the deterministic samples prefer the upper task plan');
  assert.match(row.questPlan.code,/Bq13/);assert.match(row.questPlan.code,/By15/);
  assert.equal(JSON.stringify(store),before);
});

test('5-1 dual-cruiser task seeds survive stronger competing hulls',()=>{
  const store=stock();
  for(let id=8;id<=19;id++){
    const type=id<12?8:id<16?3:2,source=type===8?7:type===3?2:5;
    store.const.$ships[id]={...structuredClone(store.const.$ships[source]),api_id:id,api_name:`竞争舰${id}`,api_yomi:`rival${id}`};
    store.info.ships[id]={...structuredClone(store.info.ships[source]),api_id:id,api_ship_id:id,
      api_lv:120,api_karyoku:[160,160]};
  }
  const routes=plans.recommendedOptions('5-1','boss'),quests=questRequirements(codes);
  const seeds=questSeeds(store,context(store,args,1),args,quests,
    {routes,templates:routes.flatMap(route=>route.templates||[])});
  assert(seeds.some(rows=>rows.length===6&&rows[0].id===1&&rows.some(row=>row.id===2)&&
    rows.some(row=>row.id===3)&&rows.some(row=>row.id===4)&&
    rows.filter(row=>row.stype===2).length===2),
    'route-aware bounded seeds should retain the dual-cruiser composition');
});

test('5-1 dual-cruiser search retains a pinned ship and legal locked equipment',()=>{
  const store=stock(),before=JSON.stringify(store),option=plans.recommendedOptions('5-1','boss').find(route=>route.key===upper);
  const held={...args,routeKey:upper,fixedShipIds:[5],heldSlots:[null,null,null,null,{id:5,pin:true,slots:[101,-1],keep:{0:true}}]};
  const result=recommendNormalFleet(store,held),route=result.routeResults.find(item=>item.key===upper);
  assert.equal(route?.status,'available',result.reason);
  const row=result.recommendations[route.recommendationIndex];checkUpper(store,row,option);
  assert.equal(row.scheme.ships[4].id,5);assert.equal(row.scheme.ships[4].slots[0],101);
  assert.equal(JSON.stringify(store),before);
});
