'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const victory=require('../../src/recommendation/boss_victory');
const fixture=require('../helpers/workbench_fixture');
function candidate(area,types=[],first=1){
  const store=fixture();
  types.forEach((type,i)=>store.const.$ships[i+1].api_stype=type);
  const scheme={fleet:1,ships:[first,2,3,4,5,6].map(id=>({id,slots:[-1,-1],ex:-1}))};
  return {scheme,route:evaluateNormalRoute(store,{area,scheme})};
}
const fallback=area=>plans.recommendedOptions(area).find(o=>o.fallback);
const objective=(area,rankMin='S',code='test')=>victory.objective([{code,goals:[{kind:'bossWin',map:area,rankMin}]}],area,null,fallback(area).nodes.at(-1));
const choice=(option,rows,goal,bases)=>victory.chooseAdaptiveSteps({},option,rows,bases,goal);
function assess(results){
  return ({report,option,samples,seed,landBases})=>{
    const {paths,probability}=option.adaptivePlan;
    const branches=paths.map(path=>{
      const p=plans.planningPath(report.route,path,{allowTentative:false}).chance.probability;
      return {path,probability:p,weight:p/probability,journeys:{samples},
        target:{id:path.at(-1),...results(report.scheme,path.join(''),seed,landBases)}};
    });
    return {diagnostics:{branches}};
  };
}
function run(generator,simulate,observe){
  let step=generator.next();
  while(!step.done){
    observe?.(step.value);
    step=generator.next(victory.runVictoryBatch({},step.value,simulate));
  }
  return step.value;
}
const surface=()=>candidate('2-3',[3,18,18,2,1,1]);
const submarines=()=>candidate('2-3',[13,13,13,13,13,13,13],7);

test('tasks and ordinary S balance arrival with conditional S across branches',()=>{
  const option=fallback('2-3'),rows=[surface(),submarines()],before=structuredClone({option,rows});
  const simulate=assess((scheme,path)=>scheme.ships[0].id===1?
    {visits:61,sVictories:path==='BEFJN'?36:5,aOrBetter:39}:{visits:45,sVictories:30,aOrBetter:45});
  const s=run(choice(option,rows,objective('2-3')),simulate);
  assert.equal(s.compared,true);assert.equal(s.row,rows[1]);
  const regular=run(choice(option,rows,victory.objective([],'2-3',null,'N')),simulate);
  // The stronger conditional S rate offsets the lower arrival rate.
  assert.equal(regular.row,rows[1]);assert.equal(regular.compared,true);
  assert.deepEqual(s.option.adaptivePlan.paths,regular.option.adaptivePlan.paths);
  assert.equal(s.option.paths,option.paths);assert.equal(s.option.key,option.key);
  const goal=objective('2-3','A');
  assert.equal(run(choice(option,rows,goal),simulate).row,rows[1]);
  const surfaceOnly=assess((scheme,path)=>scheme.ships[0].id===1?
    {visits:61,sVictories:path==='BEFJN'?36:5,aOrBetter:39}:{visits:45,sVictories:10,aOrBetter:45});
  const a=run(choice(option,rows,goal),surfaceOnly);
  assert.equal(a.row,rows[0],'A task still ranks by S and arrival');
  assert.deepEqual({option,rows},before);
  assert.equal(victory.routeBasis(rows[1],a.option,'N'),null,'a refit that changed paths is not a formal finalist');
  const final=rank=>victory.choosePlan({},a.option,rows.map((row,i)=>({name:`fit${i}`,row})),null,objective('2-3',rank),
    {assess:simulate,batches:2}).questPlan;
  const result=final('A');assert.equal(result.comparisons.length,1);
  assert.equal(result.samples,2*64*8);
  assert(Math.abs(result.winRate-39*.9787375/64)<1e-9);
  assert(Math.abs(result.arrivalRate-61*.9787375/64)<1e-9);
  assert(Math.abs(final('S').winRate-(36*.43425+5*(.9787375-.43425))/64)<1e-9);
});

test('a weak starter preset admits a stronger adaptive challenger without dropping presets or overriding route locks',async()=>{
  const {recommendNormalFleetParallel}=require('../../src/recommendation/normal');
  const store=fixture(),area='1-2';
  for(const id of [7,8])delete store.info.ships[id];
  for(const ship of Object.values(store.info.ships))ship.api_lv=5;
  store.const.$ships[6].api_stype=11;
  store.const.$ships[6].api_aftershipid='106';
  const run=async(wins,routeKey)=>{
    let searches=0;
    const result=await recommendNormalFleetParallel(store,{area,routeKey},(batch,local)=>{
      if(batch.kind==='hulls')searches++;
      if(!batch.kind.startsWith('boss-'))return local();
      return batch.items.map(([i])=>{
        const entry=batch.inputs[i],p=entry.basis.probability;
        return {arrivals:60*p,wins:p*(entry.report.scheme.ships.some(s=>s.id===6)?55:wins)};
      });
    });
    return {...result,searches};
  };
  const weak=await run(1);
  assert.equal(weak.searches,2);
  assert(weak.recommendations[0].scheme.ships.some(s=>s.id===6));
  assert(weak.recommendations[0].routeKey.startsWith('fallback:'));
  const preset=weak.routeResults.find(r=>!r.fallback&&r.status==='available');
  assert(preset);
  for(const r of weak.routeResults.filter(r=>r.status==='available'))
    assert.equal(weak.recommendations[r.recommendationIndex].routeKey,r.key);
  const strong=await run(50);
  assert.equal(strong.searches,1);
  const manual=await run(1,preset.key);
  assert.equal(manual.searches,1);
  assert.equal(manual.recommendations[0].routeKey,preset.key);
});

test('1-6 reach objectives use completed journeys without needing or inventing a target victory',()=>{
  const {arrivalObjective}=require('../../src/recommendation/adaptive_quest');
  const area='1-6',target='N',option=plans.recommendedOptions(area,target).find(o=>o.fallback);
  const quests=require('../../src/recommendation/quest_constraints').questRequirements(['B71']);
  const goal=arrivalObjective(quests,area,null,target,target);assert.equal(goal.rank,'arrival');
  assert.equal(arrivalObjective(quests,'2-1',null,'A','A'),null);
  const store=fixture();[3,2,2,2,2,2,5].forEach((type,i)=>store.const.$ships[i+1].api_stype=type);
  const rows=[6,7].map(last=>{
    const scheme={fleet:1,ships:[1,2,3,4,5,last].map(id=>({id,slots:[-1,-1],ex:-1}))};
    return {scheme,route:evaluateNormalRoute(store,{area,target,scheme})};
  });
  const chosen=run(choice(option,rows,goal),({report,samples})=>({diagnostics:{
    journeys:{samples,completed:report.scheme===rows[1].scheme?60:30},target:null}}));
  assert(chosen.compared);assert.equal(chosen.row,rows[1]);assert.equal(chosen.row.questPlan,undefined);
  assert.deepEqual(chosen.option.adaptivePlan.paths,[[...'CHKMLIDN']]);
  assert.deepEqual(plans.fleetPaths(rows[1].route,chosen.option),chosen.option.adaptivePlan.paths);
});

test('B132 on 4-5 pits a full K shortcut against stronger capital ships without adding a preset',async()=>{
  const {recommendNormalFleetParallel}=require('../../src/recommendation/normal');
  const store=fixture(),area='4-5',pilots=[];
  const ship=store.info.ships[1],master=store.const.$ships[1];
  store.const.$equips[32]={api_id:32,api_name:'電探',api_type:[0,0,13,11],api_saku:15,api_houm:8};
  // Several stronger capital ships compete for the four free positions.
  [10,10,18,18,11,11,18,11,10,10,7,6,3].forEach((type,index)=>{
    const id=index+1,mid=id<=2?552+id:id,speed=type===10?5:10;
    store.const.$ships[mid]={...master,api_id:mid,api_stype:type,api_soku:speed,
      api_name:['伊勢改二','日向改二'][index]||'Ship'+id};
    store.info.ships[id]={...ship,api_id:id,api_ship_id:mid,api_lv:id<=10?99:50,api_soku:speed,
      api_sakuteki:[95,99],api_nowhp:60,api_maxhp:60,api_karyoku:[id<=10?90:30,99],api_slot:[id,-1]};
    store.info.equips[id]={api_id:id,api_slotitem_id:32,api_level:0};
    store.const.$shipTypes[type]={api_equip_type:{13:1}};
  });
  const args={area,target:'boss',fleet:1,questCodes:['B132'],includeSaury:false};
  const result=await recommendNormalFleetParallel(store,args,(batch,run)=>{
    if(!['boss-pilot','boss-final','boss-dispatch'].includes(batch.kind))return run();
    if(!pilots.length)pilots.push(...batch.inputs);
    // Stub only combat outcomes. The real search must find both branches,
    // meet the LoS threshold and fit a light carrier alongside both BBVs.
    return batch.items.map(([i])=>{
      const {basis,report}=batch.inputs[i];
      const short=basis.paths.every(path=>['ADHKT','CDHKT'].includes(path.join('')));
      const balanced=report.route.ships.some(s=>s.stype===7)&&report.route.ships.length===6;
      return {arrivals:52*basis.probability,wins:(short&&balanced?40:10)*basis.probability};
    });
  });
  assert(pilots.some(i=>i.basis.paths.some(path=>path.includes('M'))));
  const row=result.recommendations[0],option=result.routeResults.find(o=>o.key===row.routeKey);
  assert.equal(row.routeKey,fallback(area).key);
  assert.deepEqual(option.adaptivePlan.paths,[[...'ADHKT'],[...'CDHKT']]);
  assert.equal(row.questPlan.winRate,40/64);
  const ids=row.scheme.ships.map(s=>s.id);
  assert.equal(ids.length,6);
  assert([1,2,11].every(id=>ids.includes(id)));
});

test('4-5 explores nested exits with one fleet, preserves per-input choices through finishRoutes and closes each policy separately',()=>{
  const option=fallback('4-5'),row=candidate('4-5'),goal=objective('4-5');
  const simulate=assess((scheme,path)=>({visits:58,sVictories:({ABEMNT:40,CFIJHT:50,CFIGHT:20})[path]||10}));
  const seen=new Set();
  const [picked]=run(victory.finishRoutes([choice(option,[row],goal)]),simulate,batch=>{
    for(const {option,basis} of batch.inputs){
      assert.equal(basis.paths.length,2);assert.equal(basis.probability,1);
      assert.deepEqual(plans.fleetPaths(row.route,option),basis.paths);
      seen.add(JSON.stringify(option.adaptivePlan.playerChoices));
    }
  });
  assert.equal(seen.size,6);assert(picked.compared);assert.equal(picked.row,row);
  assert.deepEqual(picked.option.adaptivePlan.playerChoices,[{from:'A',to:'B'},{from:'C',to:'F'},{from:'I',to:'J'}]);
  assert.deepEqual(plans.displayFleetPaths(row.route,picked.option),[[...'ABEMNT'],[...'CFIJHT']]);
  const final=victory.choosePlan({},picked.option,[{row,name:'search'}],null,goal,{assess:simulate,batches:2});
  assert.equal(final.questPlan.winRate,45/64);
});

test('screen, review and close extension use the same seed prefixes and retain the incumbent and another fleet',()=>{
  const option=fallback('2-3'),base=surface(),goal=objective('2-3');
  const rows=Array.from({length:8},(_,i)=>{
    const row=structuredClone(base);row.scheme.ships[0].slots[0]=i+1;return row;
  });
  rows[7]=submarines();rows[7].scheme.ships[0].slots[0]=8;
  const seeds=new Map(),stages=[];let cost=0;
  const simulate=assess(scheme=>{
    const slot=scheme.ships[0].slots[0];
    const count=seeds.get(slot).length;
    return {visits:60,sVictories:slot===8?(count<=2?0:40):slot===1?29:slot===2?30:25};
  });
  const picked=run(choice(option,rows,goal),simulate,batch=>{
    stages.push(batch.kind);
    for(const [i,seed] of batch.items){
      const {report,basis}=batch.inputs[i],slot=report.scheme.ships[0].slots[0];cost+=basis.paths.length;
      if(!seeds.has(slot))seeds.set(slot,[]);seeds.get(slot).push(seed);
    }
  });
  assert.deepEqual(stages,['boss-pilot','boss-final','boss-dispatch']);assert(cost<=384);
  assert.equal(picked.row,rows[1]);assert.equal(seeds.size,8);
  assert.deepEqual(seeds.get(1),seeds.get(2));assert(seeds.get(1).length>8);
  assert.deepEqual(seeds.get(8),seeds.get(1).slice(0,8));assert.equal(seeds.get(7).length,2);
  assert.equal(new Set(seeds.get(1)).size,seeds.get(1).length);
});

test('one admissible candidate still supplies formal path evidence; unknown, truncated, stale or contradictory evidence is rejected',()=>{
  const option=fallback('2-3'),base=surface(),goal=objective('2-3');
  const unknown={...submarines(),route:{...submarines().route,probability:null,chanceRange:[0,1]}};
  const result=run(choice(option,[base,unknown],goal),assert.fail);
  assert.equal(result.compared,false);assert.equal(result.row,base);assert.equal(result.option.adaptivePlan.paths.length,8);
  const policy=result.option.adaptivePlan;
  for(const invalid of [{...policy,paths:policy.paths.slice(0,1)},{...policy,probability:1},{...policy,playerChoices:[{from:'A',to:'D'}]}])
    assert.equal(victory.routeBasis(base,{...option,adaptivePlan:invalid},'N'),null);
  for(const [original,rows,g] of [[option,[unknown,base],goal],[{...option,paths:[result.option.nodes]},[base],goal],
    [option,[base],objective('1-3')],
    [option,[base],{...goal,destination:'J'}],[option,[base],null],[option,[base],{...goal,rank:'B'}],
    [fallback('6-5'),[candidate('6-5')],objective('6-5','S','B143+B182')]]){
    const picked=run(choice(original,rows,g),assert.fail);
    assert.equal(picked.option,original);assert.equal(picked.row,rows[0]);assert.equal(picked.compared,false);
  }
});

test('failed or mismatched readings never change the old winner or claim an adaptive comparison',()=>{
  const option=fallback('2-3'),rows=[surface(),submarines()],goal=objective('2-3');
  for(const invalidate of [d=>d.branches.pop(),d=>d.branches[0].weight+=.1,d=>d.branches[0].probability=1,
    d=>d.branches[0].target.id='M',d=>d.branches[0].journeys.samples=63,d=>d.branchUncertain=true,
    d=>[d.branches[0].weight,d.branches[1].weight]=[d.branches[1].weight,d.branches[0].weight]]){
    const simulate=assess(()=>({visits:60,sVictories:20}));
    const result=run(choice(option,rows,goal),input=>{const value=simulate(input);invalidate(value.diagnostics);return value;});
    assert.deepEqual(result,{row:rows[0],option,compared:false});
  }
  const failed=choice(option,rows,goal),pilot=failed.next().value;
  const review=failed.next(pilot.items.map(([i])=>({wins:i+5,arrivals:30}))).value;
  assert.equal(review.kind,'boss-final');
  assert.deepEqual(failed.next([]).value,{row:rows[0],option,compared:false});
  const tied=run(choice(option,rows,goal),assess(()=>({visits:64,sVictories:0})));
  assert.equal(tied.row,rows[0]);
});

test('the airbase planner receives each policy’s full node union and a locked off-route dispatch cannot compete',t=>{
  const option=fallback('4-5'),row=candidate('4-5'),goal=objective('4-5');
  const land=require('../../src/recommendation/land_base'),bases=[{rid:1,mode:1,targets:['D','D'],targetsLocked:true}];
  const planned=[];
  t.mock.method(land,'recommendLandBases',(_store,{routeNodes,bases})=>{planned.push(routeNodes);return {bases};});
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  const result=run(choice(option,[row],goal,bases),assess((_scheme,path,_seed,actual)=>{
    assert.equal(actual,bases);return {visits:50,sVictories:path==='ABEMNT'?42:12};
  }),batch=>{
    for(const input of batch.inputs)assert(input.basis.paths.some(path=>path.includes('D')));
  });
  assert(result.compared);assert.deepEqual(result.option.adaptivePlan.paths,[[...'CDHT'],[...'ABEMNT']]);
  assert(planned.some(nodes=>nodes.includes('B')&&nodes.includes('C')));
  assert(planned.some(nodes=>!nodes.includes('D')));
});

test('real serial and worker batches agree for the same selected random journeys',async()=>{
  const {RecommendationPool}=require('../../src/infrastructure/workers/recommendation_pool');
  const {store,report:{scheme}}=require('../helpers/air_support_fixture')();
  const area='1-3',goal=objective(area),option=fallback(area),row={scheme,route:evaluateNormalRoute(store,{area,scheme})};
  const selected=run(choice(option,[row],goal),assert.fail).option;
  const steps=victory.choosePlanSteps(store,selected,[{row,name:'search'}],undefined,goal,{batches:24});
  const batch=steps.next().value,pool=new RecommendationPool(store,{size:2});
  try{
    assert.equal(batch.inputs[0].basis.paths.length,3);
    const serial=victory.runVictoryBatch(store,batch);
    assert(serial.every(Boolean));
    const parallel=await pool.run(batch,()=>assert.fail('the full-size batch should run in workers'));
    assert.deepEqual(parallel,serial);
    assert.equal(steps.next(parallel).value.questPlan.samples,3*64*24);
  }finally{await pool.dispose();}
});
