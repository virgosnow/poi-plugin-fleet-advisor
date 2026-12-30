'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),os=require('os');
const {CalculationCache,withCalculationCache,calculationTable}=require('../../src/shared/calculation_cache');
const {RecommendationCache}=require('../../src/infrastructure/cache/recommendation_cache');
const {canEquip}=require('../../src/domain/fleet/equipment_rules');
const fixture=require('../helpers/workbench_fixture');

test('route probes restore exact ordered series across mixed hits and reject missing or timed-out readings',t=>{
  const create=storage(t),{measureProbe}=require('../../src/recommendation/route_probe');
  const {store,option,report,landBases}=require('../helpers/air_support_fixture')();
  const input={option,report,landBases,basis:{probability:1,paths:[option.nodes]},goal:{rank:'S',destination:'M'}};
  const other={...input,goal:{...input.goal,code:'quest'}};
  function run(inputs,seeds=[11,22],change=x=>x){
    const steps=measureProbe(store,'boss-pilot',{area:'6-5'},inputs,seeds);
    return withCalculationCache(create(),()=>{
      let step=steps.next(),sent=0;
      if(!step.done){
        const {inputs,items}=step.value;sent=items.length;
        step=steps.next(change(items.map(([i,seed])=>({wins:inputs[i].goal.code?2:1,arrivals:seed}))));
      }
      assert(step.done);return [sent,step.value.map(v=>v.wins)];
    });
  }
  assert.deepEqual(run([input]),[2,[1,1]]);
  assert.deepEqual(run([other,input]),[2,[2,2,1,1]]);
  assert.deepEqual(run([input,other]),[0,[1,1,2,2]]);
  const paired={...input,pairedSupport:true};
  assert.equal(run([paired])[0],2,'fleet-only readings do not answer a paired request');
  assert.equal(run([paired],[11,22],rows=>rows.map(r=>({...r,progress:{supportedS:0}})))[0],2,
    'a missing support count cannot be reused');
  assert.equal(run([paired],[11,22],rows=>rows.map(r=>({...r,progress:{supportedS:0,supportedKills:0}})))[0],2,
    'a paired replay also needs flagship kills');
  assert.equal(run([paired])[0],0,'zero supported victories is a complete result');
  assert.equal(run([{...input,routeSupport:true}])[0],2,'route support changes the journey');
  assert.equal(run([{...paired,routeSupport:true}])[0],2,'combined support cannot reuse either single support');
  assert.equal(run([{...input,routeSupport:true}])[0],0);
  const validate=t.mock.method(require('../../src/recommendation/land_base'),'validatePlan',()=>({valid:false}));
  assert.equal(run([input])[0],2,'a cached dispatch still requires a valid allocation');
  validate.mock.restore();
  store.info.ships[1].api_nowhp--;
  assert.equal(run([input])[0],0);
  store.info.ships[1].api_maxhp++;
  assert.equal(run([input])[0],2);
  store.info.ships[1].api_maxhp--;
  store.info.ships[1].api_nowhp++;
  store.info.equips[11].api_level++;
  assert.equal(run([input])[0],2);
  store.info.equips[11].api_level--;
  assert.equal(run([input])[0],0);
  assert.equal(run([input],[22,11])[0],2);
  for(const patch of [{option:{...option,adaptivePlan:{playerChoices:[]}}},{landBases:[]},
    {basis:{...input.basis,paths:[['M']]}},{report:{...report,route:{...report.route,encounterStage:'changed'}}}]){
    assert.equal(run([{...input,...patch}])[0],2);
  }
  for(const change of [x=>x.slice(1),x=>x.map(v=>({...v,incomplete:true})),x=>x.map(v=>({...v,unmatched:true}))])
    assert.equal(run([input],[1,2],change)[0],2);
  assert.equal(run([input],[1,2])[0],2);
  assert.equal(run([input],[1,2])[0],0);
});

test('airbase comparisons reuse only complete matched seed totals and revalidate every allocation',t=>{
  const create=storage(t),land=require('../../src/recommendation/land_base');
  const {choosePlanSteps}=require('../../src/recommendation/boss_victory');
  const {store,option,report,landBases}=require('../helpers/air_support_fixture')();
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  const check=t.mock.method(land,'validatePlan');
  const goal={rank:'S',destination:'M'};
  function run(fail=false){
    const visits=[],cache=create();
    const steps=choosePlanSteps(store,option,[{name:'search',row:report}],landBases,goal,{batches:32});
    const plan=withCalculationCache(cache,()=>{
      let step=steps.next();
      while(!step.done){
        const {kind,items}=step.value;visits.push([kind,items.length]);
        step=steps.next(items.map((_,i)=>fail&&kind==='boss-dispatch'&&i===0?null:{wins:2,arrivals:20}));
      }
      return step.value.questPlan;
    });
    return {visits,plan};
  }
  const incomplete=run(true);assert.equal(incomplete.plan.samples,2048);
  const complete=run();assert.deepEqual(complete.visits,[['boss-dispatch',32]]);
  assert.equal(complete.plan.samples,4096);
  check.mock.resetCalls();
  assert.deepEqual(run(),{visits:[],plan:complete.plan});assert(check.mock.callCount()>0);
  store.info.equips[900]={...store.info.equips[11],api_id:900};
  assert.deepEqual(run(),{visits:[],plan:complete.plan});
  for(const mutate of [
    ()=>{store.info.equips[110].api_alv--;},
    ()=>{store.info.airbaseRelocations=[{itemId:9999}];},
    ()=>{store.info.maps={65:{api_defeat_count:3}};},
    ()=>{goal.rank='A';},
    ()=>{report.scheme.ships.reverse();}
  ]){
    mutate();assert.equal(run().visits[0][0],'boss-final');
  }
});
test('cached encounter prefixes survive interrupted dispatch reviews and reproduce the complete winner',t=>{
  const create=storage(t),land=require('../../src/recommendation/land_base');
  const {choosePlanSteps,sampleOutcome}=require('../../src/recommendation/boss_victory');
  const {store,option,report,landBases}=require('../helpers/air_support_fixture')();
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  const goal={rank:'S',destination:'M'};
  function run(fail=false){
    const stages=[];
    const plan=withCalculationCache(create(),()=>{
      const steps=choosePlanSteps(store,option,[{name:'search',row:report}],landBases,goal,{batches:32});
      let step=steps.next();
      while(!step.done){
        const {kind,items,inputs}=step.value;stages.push(kind);
        step=steps.next(items.map(([index],i)=>{
          if(fail&&kind==='boss-dispatch'&&i===0)return null;
          const wins=index===0?[3,17]:[9,11];
          const encounters=wins.map((n,j)=>({enemyFormation:j?'diamond':'lineAhead',enemyIds:[1579],share:.5,
            visits:20,sVictories:n,aOrBetter:n,flagshipSunk:n,residualSubmarine:0,threeOrMoreSevere:kind==='boss-dispatch'?2:1}));
          return sampleOutcome({journeys:{samples:64},target:{id:'M',visits:40,sVictories:20,aOrBetter:20,flagshipSunk:20,encounters}},
            inputs[index].basis,goal);
        }));
      }
      return step.value.questPlan;
    });
    return {stages,plan};
  }
  const partial=run(true).plan;
  assert.equal(partial.samples,2048);
  for(const c of partial.comparisons){
    assert.equal(c.encounterRisk.rows[0].weightedVisits,640);
    assert.equal(c.encounterRisk.rows[0].threeOrMoreSevereRate,.05);
  }
  const complete=run();assert.deepEqual(complete.stages,['boss-dispatch']);
  assert.equal(complete.plan.samples,4096);assert.equal(complete.plan.encounterRisk.rows[0].weightedVisits,1280);
  assert.equal(complete.plan.encounterRisk.rows[0].threeOrMoreSevereRate,.075);
  assert.deepEqual(run(),{stages:[],plan:complete.plan});
});
test('order trials reuse the same reviewed dispatch and paired batch differences after cache reopen',t=>{
  const create=storage(t),land=require('../../src/recommendation/land_base');
  const {choosePlanSteps}=require('../../src/recommendation/boss_victory');
  const {store,option,report,landBases}=require('../helpers/air_support_fixture')();
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  const ships=report.scheme.ships.slice();[ships[1],ships[2]]=[ships[2],ships[1]];
  const swap={name:'order-swap',priority:1,row:{...report,scheme:{...report.scheme,ships}}};
  function run(){
    const stages=[],steps=choosePlanSteps(store,option,[{name:'search',row:report}],landBases,{rank:'S',destination:'M'},
      {batches:32,orderFits:()=>[swap]});
    const plan=withCalculationCache(create(),()=>{
      let step=steps.next();
      while(!step.done){
        const {kind,items,inputs}=step.value;stages.push(kind);
        step=steps.next(items.map(([i],j)=>{
          const trial=inputs[i].report.scheme===swap.row.scheme;
          return {wins:32-(trial&&j===0?1:0),arrivals:50};
        }));
      }
      return step.value.questPlan;
    });
    return {stages,plan};
  }
  const cold=run();assert.equal(cold.plan.name,'order-swap');assert.equal(cold.plan.samples,4096);
  assert.equal(cold.plan.comparisons.filter(c=>c.name==='order-swap').length,1);
  assert.deepEqual(run(),{stages:[],plan:cold.plan});
});
test('combined enemies allow only verified S prefixes, without inventing A rank or encounter comparisons',()=>{
  const {sampleOutcome,runVictoryBatch}=require('../../src/recommendation/boss_victory');
  const goal={destination:'M',rank:'S'},basis={paths:[['B','M']],probability:1};
  const target={id:'M',visits:40,flagshipSunk:32,sVictories:25,encounters:[
    {enemyIds:Array(12).fill(101),enemyFormation:'combinedThird',share:0.5,visits:20,flagshipSunk:16,sVictories:10,aOrBetter:0,residualSubmarine:0,threeOrMoreSevere:2},
    {enemyIds:Array(12).fill(102),enemyFormation:'combinedThird',share:0.5,visits:20,flagshipSunk:16,sVictories:15,aOrBetter:0,residualSubmarine:0,threeOrMoreSevere:0}]};
  const d={target,journeys:{samples:64,completed:40}};
  const r=sampleOutcome(d,basis,goal);
  assert(r.combinedS&&r.incomplete);
  assert.equal(r.wins,25);assert.equal(r.arrivals,40);
  assert(!sampleOutcome(d,basis,{...goal,rank:'A'})?.combinedS);
  for(const mutate of [
   t=>t.visits++,t=>t.sVictories++,t=>t.flagshipSunk++,t=>t.aOrBetter=0,
   t=>t.encounters[0].aOrBetter=1,t=>t.encounters[0].share=.55,
   t=>t.encounters[0].enemyIds.length=6,t=>t.encounters[1].enemyIds=t.encounters[0].enemyIds]){
   const tmp=structuredClone(d);mutate(tmp.target);assert(!sampleOutcome(tmp,basis,goal)?.combinedS);
  }
  for(const bad of [{status:'unknown'},{refinementTimedOut:true}]){
   const [o]=runVictoryBatch({},{kind:'boss-pilot',items:[[0,1]],inputs:[{basis}],goal},()=>({diagnostics:d,...bad}));
   assert(o.incomplete&&!o.combinedS);
  }
});

test('combined S prefixes survive port damage but not max HP or reset changes',t=>{
  const create=storage(t),land=require('../../src/recommendation/land_base');
  const {choosePlanSteps,sampleOutcome}=require('../../src/recommendation/boss_victory');
  const {store,option,report,landBases}=require('../helpers/air_support_fixture')();
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  const goal={rank:'S',destination:'M'};
  store.info.maps={11:{api_id:11},64:{api_id:64},65:{api_id:65}};
  const ship=store.info.ships[report.scheme.ships[0].id];
  ship.api_exp=[1000,2000];
  function run(){
    let batches=0;
    const plan=withCalculationCache(create(),()=>{
      const steps=choosePlanSteps(store,option,[{name:'search',row:report}],landBases,goal,{batches:32});
      let step=steps.next();
      while(!step.done){
        const {items,inputs}=step.value;batches+=items.length;
        step=steps.next(items.map(([index])=>sampleOutcome({journeys:{samples:64},target:{
          id:'M',visits:40,flagshipSunk:32,sVictories:25,encounters:[{enemyIds:Array(12).fill(101),
            enemyFormation:'combinedThird',share:1,visits:40,flagshipSunk:32,sVictories:25,aOrBetter:0,
            residualSubmarine:0,threeOrMoreSevere:2}]}},inputs[index].basis,goal)));
      }
      return step.value.questPlan;
    });
    return {batches,plan};
  }
  const cold=run();assert(cold.batches>0);
  store.info.maps[64].api_defeat_count=1;ship.api_exp[0]++;
  assert.deepEqual(run(),{batches:0,plan:cold.plan});
  ship.api_nowhp--;assert.deepEqual(run(),{batches:0,plan:cold.plan});
  ship.api_maxhp++;assert(run().batches>0);
  store.info.maps[11].api_id=0;assert(run().batches>0);
});

function storage(t){
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'paa-calculations-'));
  t.after(()=>{assert(path.resolve(directory).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(directory,{recursive:true,force:true});});
  return ()=>new CalculationCache(new RecommendationCache(directory,{version:'test'}));
}
function equipmentStore(){
  const s=fixture();
  s.const.$equips[500]={api_id:500,api_type:[0,0,1,1],api_name:'测试主炮'};
  s.const.$shipTypes[2]={api_equip_type:{1:1}};
  s.info.equips[100]={api_slotitem_id:500,api_level:0};
  s.const.$exslotEquipShips[500]={api_req_level:2,api_ship_ids:{2:1}};
  return s;
}
test('hull features cross areas but reweight combat roles and current equipment',t=>{
  const {combatHullRanker}=require('../../src/recommendation/scoring');
  const create=storage(t),s=equipmentStore();
  function rank(area,counts){
    const cache=create(),profile={area,counts},ship=s.info.ships[2];
    const row={id:2,ship,master:s.const.$ships[2],stype:2,level:ship.api_lv};
    const value=withCalculationCache(cache,()=>combatHullRanker(s,profile)(row));
    assert.equal(value,combatHullRanker(s,profile)(row));
    return {value,...cache.stats.hullCombat};
  }
  const day=rank('4-5',{surface:{maximum:3}});
  assert.equal(day.misses,1);
  Object.assign(s.info.ships[2],{api_lv:91,api_nowhp:18,api_maxhp:30});
  const mixed=rank('6-5',{night:{maximum:1},asw:{maximum:1}});
  assert.equal(mixed.hits,1);assert.notEqual(day.value,mixed.value);
  s.info.ships[2].api_slot[0]=100;
  assert.equal(rank('6-5',{}).misses,1);
  s.info.equips[100].api_level=4;
  assert.equal(rank('6-5',{}).misses,1);
  s.info.ships[2].api_karyoku[0]++;
  assert.equal(rank('6-5',{}).misses,1);
});
test('loadout scores cross maps and instance IDs without retaining candidate copies, slots or permission',t=>{
  const {rankGuns}=require('../../src/recommendation/loadout/combat_value');
  const create=storage(t),s=equipmentStore();
  const run=(ids,air=1,slot=0,slots=[-1,-1])=>{
    const cache=create(),entry={id:2,slots,ex:-1};
    const items=ids.map(id=>({id,master:s.const.$equips[500]}));
    const rank=()=>rankGuns(s,entry,items,slot,air);
    const rows=withCalculationCache(cache,rank);
    assert.deepEqual(rows,rank());
    assert(rows.every(row=>items.includes(row)));
    return {ids:rows.map(r=>r.id),...cache.stats.loadoutScores};
  };
  assert.equal(run([100]).misses,1);
  s.info.maps={'6-5':{}};
  s.info.equips[102]={...s.info.equips[100]};s.info.equips[101]={...s.info.equips[100]};
  delete s.info.equips[100];
  const refreshed=run([102,101]);assert.equal(refreshed.hits,1);assert.deepEqual(refreshed.ids,[101,102]);
  assert.equal(run([102],2).misses,1);
  assert.equal(run([102],1,1).misses,1);
  assert.equal(run([102],1,0,[-1,101]).misses,1);
  s.info.equips[101].api_level++;
  assert.equal(run([102],1,0,[-1,101]).misses,1);
  s.info.ships[2].api_lv++;
  assert.equal(run([102]).misses,1);
  s.selectorTables=structuredClone(require('../../data/equipment_rules.json'));
  s.selectorTables.slotExclusions.push({shipMstIds:[2],slot:0,exclude:[1]});
  const blocked=run([102]);assert.equal(blocked.hits,1);assert.deepEqual(blocked.ids,[]);
});
test('portable worker scores merge different candidate groups for one outfit and respect the bound',t=>{
  const create=storage(t),parent=create(),child=create();
  const a=parent.table('loadoutScores',[],2),b=child.table('loadoutScores',[],2);
  a.put('other',{});a.put('ship',{gun:0});a.put('ship',{gun:2});
  b.put('ship',{radar:3});parent.mergeEquipmentEntries(child.equipmentEntries());
  parent.flush();
  const reopened=create().table('loadoutScores',[],2);
  assert.equal(reopened.entries.size,2);
  assert.deepEqual(reopened.lookup('ship'),{gun:2,radar:3});
});
test('comparison cache keeps matched numeric readings only after validating current airbases and paths',t=>{
  const {assessVictorySeeds,assessCombat}=require('../../src/application/combat_assessment');
  const create=storage(t),land=require('../../src/recommendation/land_base');
  const input={...require('../helpers/air_support_fixture')(),samples:64,timeBudgetMs:2500};
  const check=t.mock.method(land,'validatePlan');
  function run(seeds,request=input,collectHitSources=true){
    const cache=create();
    const readings=withCalculationCache(cache,()=>assessVictorySeeds(request,seeds,{comparison:true,collectHitSources}));
    return {readings,...cache.stats.combatComparison};
  }
  const original=run([3,5]);
  assert.equal(original.misses,1);
  for(const [i,seed] of [3,5].entries()){
    const full=assessCombat({...input,seed,bypassCache:true});
    assert.deepEqual(original.readings[i].diagnostics,full.diagnostics);
    assert.deepEqual(original.readings[i].balance,full.balance);
  }
  check.mock.resetCalls();
  const warm=run([3,5]);
  assert.equal(warm.hits,1);assert.equal(check.mock.callCount(),1);
  assert.deepEqual(warm.readings,original.readings);
  const scores=run([3,5],input,false);
  assert.equal(scores.misses,1);
  assert(scores.readings.every(r=>r.diagnostics.nodes.every(node=>!node.hitSources)));
  assert.equal(run([3,5],input,false).hits,1);
  assert.deepEqual(run([3,5]).readings,original.readings);
  const {ships,equips}=input.store.info,flag=ships[input.report.scheme.ships[0].id];
  ships[999]={...flag,api_id:999,api_slot:[],api_slot_ex:-1};
  equips[900]={...equips[11],api_id:900};
  assert.equal(run([3,5]).hits,1);
  flag.api_slot=[900,-1,-1];
  assert.equal(run([3,5]).misses,1);
  equips[900].api_level=7;
  assert.equal(run([3,5]).misses,1);
  assert.equal(run([5,3]).misses,1);
  assert.equal(run([3,5],{...input,samples:32}).misses,1);
  assert.equal(run([3,5],{...input,report:{...input.report,valid:false}}).readings[0].status,'unknown');
  check.mock.mockImplementationOnce(()=>({valid:false,issues:['unavailable']}));
  assert.equal(run([3,5]).readings[0].status,'unknown');
  input.store.info.equips[110].api_alv--;
  assert.equal(run([3,5]).misses,1);
});
test('parallel cache merge retains equipment facts but never imports local hull token dictionaries',t=>{
  const create=storage(t),coordinator=create(),child=create();
  const base=coordinator.table('equipmentEligibility',{rules:1},2);
  base.memo('old',()=>true);
  const remote=child.table('equipmentEligibility',{rules:1},2);
  remote.memo('new',()=>false);
  const hull=child.table('hullFeasibility',{rules:1});hull.token('destroyer');hull.memo('0',()=>true);
  coordinator.table('hullFeasibility',{rules:1}).token('carrier');
  const records=child.equipmentEntries();assert.equal(records.length,1);
  coordinator.mergeEquipmentEntries(records);
  assert.equal(base.memo('new',()=>assert.fail('merged fact missing')),false);
  assert.equal(base.entries.size,2);
  coordinator.mergeEquipmentEntries([...child.tables].filter(([,table])=>table.tokens.size).map(([key,table])=>[key,table.entries]));
  assert.equal(coordinator.table('hullFeasibility',{rules:1}).entries.size,0);
  coordinator.flush();assert.equal(create().table('equipmentEligibility',{rules:1}).memo('new',()=>assert.fail('not persisted')),false);
});
test('eligibility persists across snapshots, maps and instances without reusing ownership decisions',t=>{
  const create=storage(t),a=equipmentStore();
  let cache=create();
  assert.equal(withCalculationCache(cache,()=>canEquip(a,2,100,0)),true);
  assert.equal(cache.stats.equipmentEligibility.misses,1);
  const b=structuredClone(a);b.info.basic.api_level++;b.info.ships[2].api_cond=20;
  b.info.ships[20]={...b.info.ships[2],api_id:20,api_lv:99,api_fuel:0};
  b.info.equips[101]={...b.info.equips[100],api_alv:7};delete b.info.equips[100];
  b.info.repairs=[{api_ship_id:2}];b.info.fleets[0].api_mission=[1,1];
  b.info.maps={'5-2':{}};cache=create();
  assert.equal(withCalculationCache(cache,()=>canEquip(b,20,101,0)),true);
  assert.equal(cache.stats.equipmentEligibility.loaded,1);assert.equal(cache.stats.equipmentEligibility.misses,0);
  // Eligibility means compatible, not available. A fresh execution preview
  // must still reject a repairing ship even after a compatibility cache hit.
  const {Controller}=require('../../src/application/controller');
  assert.throws(()=>new Controller({getStore:()=>b}).preview('fleet',{fleet:2,ships:[{id:2,slots:[101,-1]}]}),/repair/);
  delete b.info.equips[101];assert.throws(()=>canEquip(b,20,101,0),/missing/);
});
test('improvement, expansion opening, slot-specific rules and changed masters invalidate eligibility',t=>{
  const create=storage(t),s=equipmentStore();
  const check=(state,slot)=>{const expected=canEquip(state,2,100,slot),cache=create();
    assert.equal(withCalculationCache(cache,()=>canEquip(state,2,100,slot)),expected);return expected;};
  assert.equal(check(s,'ex'),false);
  s.info.ships[2].api_slot_ex=-1;assert.equal(check(s,'ex'),false);
  s.info.equips[100].api_level=2;assert.equal(check(s,'ex'),true);
  s.const.$exslotEquipShips[500].api_req_level=3;assert.equal(check(s,'ex'),false);
  assert.equal(check(s,0),true);
  s.selectorTables=structuredClone(require('../../data/equipment_rules.json'));
  s.selectorTables.slotExclusions.push({shipMstIds:[2],slot:0,exclude:[1]});
  assert.equal(check(s,0),false);assert.equal(check(s,1),true);
  s.const.$shipTypes[2].api_equip_type[1]=0;assert.equal(check(s,1),false);
});
test('hull facts survive reordered rosters and changed levels but retain name, speed and flagship facts',t=>{
  const create=storage(t),P=require('../../src/domain/routes/route_plans');
  const initial=[[3,'軽巡',10],[2,'神風改',10],[5,'羽黒改二',10],[5,'足柄改二',10],[2,'駆逐',5],[16,'水母',5],[7,'軽空母',10]]
    .map(([stype,name,speed],i)=>({id:i+1,stype,name,power:100-i,ship:{api_soku:speed}}));
  for(const [area,phase] of [['2-3',undefined],['3-2',undefined],['7-3','gauge2']]){
    const options={area,phase,routes:P.routeOptions(area,'boss',phase)};
    const run=(rows,fixed)=>{
      const ctx={roster:rows,fixed,byId:new Map(rows.map(r=>[r.id,r]))},expected=P.hullSeeds(ctx,options,r=>r.id),cache=create();
      assert.deepEqual(withCalculationCache(cache,()=>P.hullSeeds(ctx,options,r=>r.id)),expected);return cache.stats.hullFeasibility;
    };
    run(initial,[]);
    const changed=initial.map(r=>({...r,id:r.id+100,power:r.power*2,ship:{...r.ship,api_lv:90}})).reverse();
    const reused=run(changed,[]);assert(reused.loaded>0);assert.equal(reused.misses,0);
    const subset=run(changed.filter(r=>r.id!==106),[]);assert(subset.loaded>0);assert.equal(subset.misses,0);
    run(changed,[104,102]);run(changed,[102,104]);
    changed.find(r=>r.id===102).name='駆逐';run(changed,[]);
    changed.find(r=>r.id===101).ship.api_soku=5;run(changed,[]);
  }
});
test('pure tables are bounded, dependency keyed, exception safe and disabled for live callers',t=>{
  const create=storage(t),cache=create();assert.equal(calculationTable('x',{}),undefined);
  assert.throws(()=>withCalculationCache(cache,()=>{calculationTable('x',{},2).memo('bad',()=>{throw Error('fail');});}),/fail/);
  assert.equal(calculationTable('x',{}),undefined);
  withCalculationCache(create(),()=>{
    const table=calculationTable('x',{rule:1},2);
    for(const key of ['a','b','c'])table.memo(key,()=>key);
    assert.equal(table.entries.size,2);
  });
  const next=create();withCalculationCache(next,()=>{
    assert.equal(calculationTable('x',{rule:1},2).memo('c',()=>assert.fail('must hit')),'c');
    assert.equal(calculationTable('x',{rule:2},2).memo('c',()=>false),false);
  });
  assert.equal(next.stats.x.hits,1);assert.equal(next.stats.x.misses,1);
});

test('warm calculation tables still reallocate current inventory and reject newly busy fixed ships',t=>{
  const create=storage(t),recommend=require('../../src/recommendation/index').recommendNormalFleet;
  const a=equipmentStore(),args={area:'1-1',routeKey:'A>C',fixedShipIds:[2],excludedShipIds:[1,3,4,5,6,7,8]};
  const first=withCalculationCache(create(),()=>recommend(a,args));
  assert(first.recommendations.some(r=>r.scheme.ships.some(s=>s.slots.includes(100))));
  const b=structuredClone(a);delete b.info.equips[100];b.info.equips[101]={api_slotitem_id:500,api_level:0};
  const cache=create(),next=withCalculationCache(cache,()=>recommend(b,args));
  assert.deepEqual(next,recommend(b,args));assert(cache.stats.equipmentEligibility.hits>0);
  assert(next.recommendations.every(r=>r.scheme.ships.every(s=>!s.slots.includes(100))));
  assert(next.recommendations.some(r=>r.scheme.ships.some(s=>s.slots.includes(101))));
  b.info.repairs=[{api_ship_id:2}];
  assert.throws(()=>withCalculationCache(create(),()=>recommend(b,args)),/不能编入/);
});

test('hull shards merge token dictionaries by descriptor and persist only matching dependencies',t=>{
  const create=storage(t),parent=create(),child=create();
  const a=parent.table('hullFeasibility',{map:1},2),b=child.table('hullFeasibility',{map:1},2);
  a.token('DD');a.token('CL');b.token('CL');b.token('DD');b.token('CV');
  b.memo('0:1,2',()=>[1,3]);b.memo('2:',()=>[2]);
  const foreign=child.table('hullFeasibility',{map:2});foreign.token('DD');foreign.memo('0:',()=>[99]);
  parent.mergeHullEntries(child.hullEntries());
  assert.deepEqual(a.entries.get('1:0,2'),[1,3]);assert.deepEqual(a.entries.get('2:'),[2]);
  assert.equal(parent.tables.size,1);assert.equal(a.entries.size,2);
  parent.flush();const reopened=create(),saved=reopened.table('hullFeasibility',{map:1},2);
  assert.deepEqual(saved.memo('1:0,2',()=>assert.fail('not persisted')),[1,3]);
  assert.equal(reopened.hullEntries().length,0,'loaded facts are not exported again');
  saved.memo('0:',()=>[0]);saved.memo('1:',()=>[1]);saved.memo('2:0',()=>[2]);
  assert.equal(saved.delta.size,2);assert.equal(saved.entries.size,2);
});

test('equipment transfer sends only new facts and remains bounded after eviction',t=>{
  const create=storage(t),saved=create();
  saved.table('equipmentEligibility',{rules:'delta'},2).memo('loaded',()=>true);saved.flush();
  const child=create(),table=child.table('equipmentEligibility',{rules:'delta'},2);
  assert.equal(table.memo('loaded',()=>assert.fail('must load')),true);
  assert.deepEqual(child.equipmentEntries(),[]);
  table.memo('a',()=>false);table.memo('b',()=>true);table.memo('c',()=>false);
  assert.deepEqual([...child.equipmentEntries()[0][1]],[['b',true],['c',false]]);
  const parent=create(),merged=parent.table('equipmentEligibility',{rules:'delta'},2);
  parent.mergeEquipmentEntries(child.equipmentEntries());
  assert.equal(merged.memo('c',()=>assert.fail('missing delta')),false);
  assert.deepEqual(parent.equipmentEntries(),[],'imported facts must not be echoed to siblings');
  parent.flush();assert.equal(create().table('equipmentEligibility',{rules:'delta'},2).memo('b',()=>assert.fail('not saved')),true);
});
