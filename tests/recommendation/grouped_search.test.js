'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {recommendNormalFleet,recommendNormalFleetParallel}=require('../../src/recommendation/normal');
const {searchGroups,chooseMembers,betterResult}=require('../../src/recommendation/route_groups');
const {adaptiveShortlist,strongestHullFit}=require('../../src/recommendation/gear_shortlist');
const {Controller}=require('../../src/application/controller');
const {mapDetail,evaluateRoute}=require('../../src/application/page_queries');
const fixture=require('../helpers/air_support_fixture');
const area='6-5',first='guide:6-5-01',second='guide:6-5-02';
function lowerRoute(both=false){
  const {store}=fixture();
  const types=[10,5,6,3,2,2];if(both)types.push(9);
  for(const [i,type] of types.entries()){
    store.const.$ships[i+1].api_stype=type;
    store.const.$shipTypes[type]={api_equip_type:{1:1,12:1}};
    if(i>=6)Object.assign(store.info.ships[i+1],{api_lv:110,api_sakuteki:[95,95]});
  }
  return store;
}

test('same-path guides share fitting, without replacing the winning guide with the first catalog key',async()=>{
  const store=lowerRoute(),before=JSON.stringify(store),args={area,airGoal:'supremacy'};
  const batches=[],result=await recommendNormalFleetParallel(store,args,(batch,run)=>{
    if(batch.kind==='hulls')assert.equal(batch.options.routes.length,3);
    if(batch.kind==='path-fit')batches.push(batch.option.key);
    return run();
  });
  assert.equal(batches.length,3);assert.equal(new Set(batches).size,3);
  assert.deepEqual(result,recommendNormalFleet(store,args));
  assert.equal(result.routeResults.length,3);assert.equal(result.recommendations.length,1);
  const selected=result.routeResults[0],row=result.recommendations[selected.recommendationIndex];
  assert.equal(selected.groupKey,first);assert.equal(selected.key,second);assert.equal(row.routeKey,second);
  assert(plans.fleetRequirementAssessment(row.route,selected).eligible);
  assert.equal(result.airGoalSummary.returnedCount,1);
  assert.deepEqual(row.selectedPath,[...'BFIJM']);assert.deepEqual(row.pathChance,selected.chance);
  assert.doesNotThrow(()=>new Controller({getStore:()=>store}).preview('fleet',row.scheme));
  const catalog=mapDetail(store,{area}).routes;
  assert.deepEqual(catalog.filter(r=>r.groupKey===first).map(r=>r.key),[first,second]);
  assert(!plans.fleetRequirementAssessment(row.route,catalog.find(o=>o.key===first)).eligible);
  for(const routeKey of [first,second,'B>F>I>J>M']){
    const exact=recommendNormalFleet(store,{...args,routeKey});
    assert.deepEqual(exact.routeResults.map(o=>o.key),[routeKey]);
    assert.equal(exact.recommendations.length,routeKey===first?0:1);
    const view=evaluateRoute(store,{area,scheme:row.scheme,routeKey});assert.equal(view.selectedRoute.key,routeKey);
  }
  assert.equal(JSON.stringify(store),before);
});

test('explicit preference controls only its own group, with an honest diagnosis if the requested variant fails',()=>{
  const store=lowerRoute(true),args={area,airGoal:'supremacy'};
  for(const key of [first,second]){
    const result=recommendNormalFleet(store,{...args,preferredRouteKey:key});
    assert.equal(result.routeResults.length,3);
    assert.equal(result.routeResults[0].key,key);assert.equal(result.routeResults[0].status,'available');
    assert.equal(result.recommendations[0].routeKey,key);
  }
  const result=recommendNormalFleet(lowerRoute(),{...args,preferredRouteKey:first});
  const rows=result.routeResults.filter(r=>r.groupKey===first);
  assert.equal(rows.length,2);assert.equal(rows[0].recommendationIndex,null);assert(rows[0].message);
  assert.equal(result.recommendations[rows[1].recommendationIndex].routeKey,second);
  assert(!result.routeResults.some(r=>r.fallback));
});

test('few pilot wins retain a challenger; only like-for-like complete results can displace the incumbent',()=>{
  const store=lowerRoute(true),options=plans.recommendedOptions(area).slice(0,2),group=searchGroups(options)[0];
  const rows=options.map(({key})=>recommendNormalFleet(store,{area,routeKey:key,airGoal:'supremacy'}).recommendations[0]);
  const run=readings=>{
    const step=chooseMembers(store,group,rows,()=>true,{area},{rank:'S',destination:'M'});
    const batch=step.next().value;assert.equal(batch.inputs.length,2);
    assert.deepEqual(batch.items.slice(0,2).map(i=>i[1]),batch.items.slice(2).map(i=>i[1]));
    return step.next(readings).value.map(o=>o.key);
  };
  const score=wins=>({wins,arrivals:50});
  assert.deepEqual(run([0,0,1,0].map(score)),[second,first]);
  assert.deepEqual(run([10,10,40,40].map(score)),[second]);
  assert.deepEqual(run([score(10),null,score(40),score(40)]),[first]);
  const landing={examples:[['N']],mapPreview:{nodes:[{id:'N',enemies:[{name:'砲台小鬼'}]}]}};
  for(const row of rows)row.profile=landing;
  assert.deepEqual(run([10,10,40,40].map(score)),[second,first],'keep a different hull group until after ground fitting');
  const result=(winRate,arrivalRate,key='S')=>({questPlan:{winRate,arrivalRate,objectiveKey:key}});
  assert(betterResult(result(.1,.6),result(.04,.9)));
  assert(!betterResult(result(.8,.9,'A'),result(.1,.6)));
  assert(!betterResult(result(.8,.9),{}));
});

test('5-1 compares both ordinary and fast+ cruiser fits even when the faster one sorts first',()=>{
  const members=plans.recommendedOptions('5-1').filter(o=>o.groupKey==='guide:5-1-heavy-dd');
  const group=searchGroups(members)[0];
  const rows=['fastPlus','slow'].map((speed,index)=>({
    scheme:{fleet:1,ships:[9,9,10,3,5,6].map((_,i)=>({id:i+1,slots:[index+1],ex:-1}))},
    route:{area:'5-1',targetNodes:['J'],probability:index?.85:1,ships:[9,9,10,3,5,6].map((stype,i)=>({instanceId:i+1,stype})),
      speed:{status:'observed',fleetSpeed:speed}}}));
  const probe=chooseMembers({},group,rows,()=>true,{area:'5-1'},{rank:'S',destination:'J'});
  const {inputs,items}=probe.next().value;
  assert.deepEqual(inputs.map(r=>[r.option.id,r.basis.probability,r.basis.paths.map(p=>p.join(''))]),
    [['5-1-heavy-ca-fast',1,['BEGJ']],['5-1-heavy-ca',.85,['BEGJ']]]);
  const result=probe.next(items.map(([i])=>({wins:i?31:18,arrivals:45}))).value;
  assert.deepEqual(result.map(o=>o.id),['5-1-heavy-ca']);
  const task=chooseMembers({},group,rows,()=>true,{area:'5-1'},{rank:'S',code:'Bm4',destination:'J'});
  const batch=task.next().value;
  assert.deepEqual(task.next(batch.items.map(([i])=>({wins:i?31:18,arrivals:45}))).value.map(o=>o.id),
    ['5-1-heavy-ca','5-1-heavy-ca-fast'],'compare the cost of propulsion after full task fitting');
});

test('5-2 compares a mixed cruiser fit before eliminating the whole Shouhou preset',()=>{
  const group=searchGroups(plans.recommendedOptions('5-2'))[0];
  const row=(id,types,strengthProxy)=>({
    scheme:{fleet:1,ships:types.map((_,i)=>({id:id+i,slots:[],ex:-1}))},scores:{strengthProxy},
    route:{area:'5-2',targetNodes:['O'],probability:1,ships:types.map((stype,i)=>({
      instanceId:id+i,stype,name:stype===7?'祥鳳改':''})),speed:{status:'observed',fleetSpeed:'slow'},
      lineOfSight:{status:'computed',rawScoresByCoefficient:{2:76},thresholdMargin:0}}});
  const rows=[row(1,[11,18,5,6,2,2],100),row(11,[7,3,3,3,3,3],80),
    row(21,[7,3,3,3,5,6],120),row(31,[7,3,3,3,5,6],140)];
  const probe=chooseMembers({},group,rows,r=>r!==rows[3],{area:'5-2'},{rank:'S',destination:'O'});
  const {inputs,items}=probe.next().value;
  assert.deepEqual(inputs.map(r=>r.report.scheme.ships[0].id),[1,11,21]);
  const result=probe.next(items.map(([i])=>({wins:[20,10,32][i],arrivals:40}))).value;
  assert.deepEqual(result.map(o=>o.id),['5-2-shouhou']);
});

test('5-5 center pilots keep salvo coverage and never lend a speed exception to a slow carrier fleet',()=>{
  const members=plans.recommendedOptions('5-5').filter(o=>o.groupKey==='guide:5-5-surface-center');
  const group=searchGroups(members)[0];assert.equal(group.search.strategy,undefined);
  const row=(id,types,speed='slow',bonus=0)=>({
    scheme:{fleet:1,ships:types.map((_,i)=>({id:id+i,slots:[],ex:-1}))},scores:{specialAttack:{bonus}},
    route:{area:'5-5',targetNodes:['S'],probability:1,ships:types.map((stype,i)=>({instanceId:id+i,stype,drumEquipped:false,landingCraftEquipped:false})),
      speed:{status:'observed',fleetSpeed:speed},lineOfSight:{status:'computed',rawScoresByCoefficient:{2:80},thresholdMargin:0}}});
  const rows=[row(1,[9,11,18,6,2,2]),row(11,[9,10,11,22,2,2]),row(21,[9,10,6,3,2,2]),
    row(31,[9,11,18,6,2,2],'fastPlus'),row(41,[10,9,6,3,2,2],'slow',900)];
  const probe=chooseMembers({},group,rows,()=>true,{area:'5-5'},{rank:'S',destination:'S'});
  const {inputs,items}=probe.next().value;
  assert.deepEqual(inputs.map(r=>r.report.scheme.ships[0].id),[11,21,31,41]);
  const results=items.map(([i])=>({wins:[7,1,2,18][i],arrivals:40}));
  assert.deepEqual(probe.next(results).value.map(o=>o.id),['5-5-surface-center']);
});

test('one adaptive result ties the stricter of two quests to its final fleet, map and three actual journeys',()=>{
  const {store}=fixture(),area='1-3',questCodes=['B125','B107'];
  const args={area,fleet:1,airGoal:'ignore',questCodes,fixedShipIds:[1,2,3,4,5,6],heldSlots:[{id:4,pin:true,keep:{}}]};
  const result=recommendNormalFleet(store,args),option=result.routeResults.find(o=>o.fallback);
  const row=result.recommendations[option.recommendationIndex];
  assert.equal(result.recommendations.length,1);assert.equal(row.routeKey,option.key);
  assert.equal(row.scheme.ships[0].id,4);assert.equal(row.questPlan.code,'B107+B125');assert.equal(row.questPlan.rank,'S');
  assert.equal(row.questPlan.samples,3*4096);assert.equal(row.adaptiveNote,'compared');
  assert.equal(row.pathChance.probability,1);assert.deepEqual(option.chance,row.pathChance);
  assert.deepEqual(row.selectedPath,plans.optionPlanning(row.route,option).nodes);
  assert.deepEqual(row.profile.routePaths.map(p=>p.nodes),option.adaptivePlan.paths);
  assert.deepEqual(option.displayPaths,plans.fleetPaths(row.route,option));
  const map=require('../../src/application/models/normal_map');
  const overview={...map.mapOverview(area),options:[option]};
  assert.deepEqual(map.selectedMapProfile(overview,option.key,row.profile,row.route).highlightPaths,option.displayPaths);
  assert.equal(map.routeArrival({route:row.route},option,true).probability,1);
  require('../../src/application/page_queries').verifyConstraints(result,args,false,store);
});

test('adaptive challenger takes one slot for the best legal fit of a strong matching hull set',()=>{
  const row=(id,strengthProxy,gear)=>({scheme:{ships:[{id,slots:[gear]}]},scores:{strengthProxy},route:{ships:[{stype:3}]}});
  const lead=row(1,90,1),other=row(2,30,2),blocked=row(3,15,3),best=row(3,20,4),raw=row(3,60,5);
  const ranked=[lead,other,blocked,best,raw],matches=r=>r!==lead,eligible=r=>r!==blocked;
  const challenger=strongestHullFit(ranked,matches,eligible);
  assert.equal(challenger,best);
  assert.deepEqual(adaptiveShortlist(ranked,r=>[r.scheme.ships[0].id],eligible,2,challenger),[lead,best]);
  assert.equal(strongestHullFit(ranked,matches,r=>r===other),other);
  assert.equal(strongestHullFit(ranked,()=>false,eligible),null);
});

test('adaptive selection keeps a different journey and fleet ahead of duplicate escort fits',()=>{
  const row=(path,ids,types,gear)=>({path:[...path],route:{ships:types.map(stype=>({stype}))},
    scheme:{ships:ids.map(id=>({id,slots:[gear]}))}});
  const a=row('ABC',[1,2],[3,2],20),b=row('ABC',[1,2],[3,2],21),c=row('ABC',[1,3],[3,2],20),
    d=row('ABC',[1,4],[3,7],20),e=row('ADC',[1,5],[3,2],20);
  assert.deepEqual(adaptiveShortlist([a,b,a,c,d,e],r=>r.path,()=>true,4),[a,e,d,c]);
  assert.deepEqual(adaptiveShortlist([a,b,c,d,e],r=>r.path,r=>r!==d,3),[a,e,c]);
});
