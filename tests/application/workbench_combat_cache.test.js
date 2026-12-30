'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {key,WorkbenchCombatCache}=require('../../src/application/workbench_combat_cache');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
function input(){
  const store=fixture();store.info.basic.api_member_id=100;store.info.maps={15:{api_gauge_type:1,api_required_defeat_count:4,api_defeat_count:1}};
  store.info.equips[101]={api_id:101,api_slotitem_id:501,api_level:0,api_alv:7};
  store.const.$equips[501]={api_id:501,api_name:'test',api_type:[0,0,8],api_raig:6};
  store.info.ships[1].api_slot=[101,-1];store.info.ships[1].api_nowhp=30;
  const scheme={fleet:1,ships:[{id:1,slots:[101,-1],ex:-1}]};
  return {store,report:{valid:true,scheme,route:{area:'1-5',phase:'',ships:[{instanceId:1,stype:3}],targetNodes:['J']},
    metrics:{airPower:{status:'range',min:12,max:15}}},option:{key:'test',nodes:['A','B','J']},landBases:[]};
}
const clone=x=>JSON.parse(JSON.stringify(x));
test('same battle survives recreated snapshots and unrelated ship, equipment or resource changes',()=>{
  const a=input(),b=clone(a),before=key(a);assert(before);assert.equal(key(b),before);
  b.store.info.ships[2].api_nowhp=1;b.store.info.equips[202]={api_slotitem_id:501};
  b.store.info.resources=[1,2,3,4];b.store.info.maps[15].api_defeat_count=2;
  assert.equal(key(b),before,'unchanged encounter stage and unrelated account data do not invalidate combat');
  b.report={...b.report};assert.equal(key(b),before,'a fresh inspection object is not a new battle');
});
test('sortie forecasts keep exact starting morale but ignore port supply',()=>{
  const {forecastShip}=require('../../src/application/forecast_inputs');
  const ship=input().store.info.ships[1],original=forecastShip(ship);
  assert.deepEqual(forecastShip({...ship,api_fuel:0,api_bull:0}),original);
  for(const cond of [28,29,30,32,33,48,49,52,53,54])assert.equal(forecastShip({...ship,api_cond:cond}).api_cond,cond);
});
test('combat data, route, stage, equipment and masters invalidate content cache even when mutated in place',()=>{
  const changes=[
    x=>x.store.info.ships[1].api_maxhp=45,x=>x.store.info.ships[1].api_cond--,
    x=>x.store.info.ships[1].api_onslot[0]++,x=>x.store.info.ships[1].api_onslot_max=[32],
    x=>x.store.info.equips[101].api_level++,
    x=>x.store.const.$equips[501].api_raig++,x=>x.store.const.$ships[1].api_fuel_max++,
    x=>x.report.scheme.ships[0].slots[0]=-1,x=>x.report.route.targetNodes=['K'],
    x=>x.option.nodes=['A','C','J'],x=>x.option.fallback=true,x=>x.samples=64,x=>x.option.bossSupport=true,x=>x.option.bossSupport=false,x=>x.option.routeSupport=true,x=>x.option.routeSupport=false,
    x=>x.seed=123,x=>x.conditionalTarget=true,x=>x.adaptive=true,
    x=>x.store.info.maps[15].api_defeat_count=4,x=>x.store.info.basic.api_member_id++
  ];
  for(const mutate of changes){const a=input(),before=key(a);mutate(a);assert.notEqual(key(a),before,mutate.toString());}
  const a=input();assert.equal(key({...a,dirty:true}),null);assert.equal(key({...a,bypassCache:true}),null);
});
test('adaptive policies sharing a fallback key cannot share foreign branch forecasts or base dispatches',()=>{
  const {selectionKey}=require('../../src/application/land_base_combat_choice');
  const a=input(),paths=[['A','B','J'],['A','C','J']];
  a.option={...a.option,paths,fallback:true,adaptivePlan:{paths:[paths[0]],playerChoices:[{from:'A',to:'B'}],probability:1}};
  const b=clone(a);b.option.adaptivePlan.paths=[paths[1]];b.option.adaptivePlan.playerChoices[0].to='C';
  for(const id of [key,selectionKey]){
    assert(id(a));assert.equal(id(a),id(clone(a)));assert.notEqual(id(a),id(b));
    const manual=clone(a);delete manual.option.adaptivePlan;assert.notEqual(id(a),id(manual));
  }
});
test('base plane ownership, targets and synchronization remain part of the battle key',()=>{
  const a=input();a.landBases=[{rid:1,targets:['J','J'],slots:[{itemId:101}]}];
  a.store.info.airbase=[];a.store.info.airbaseRelocations=[];a.store.airbaseSync={complete:true};
  const before=key(a),b=clone(a);b.store.info.ships[2].api_slot=[101,-1];assert.notEqual(key(b),before);
  const c=clone(a);c.landBases[0].targets=['B','B'];assert.notEqual(key(c),before);
  const d=clone(a);d.store.airbaseSync.complete=false;assert.notEqual(key(d),before);
});
test('bounded cache stores only completed predictions and isolates returned objects',()=>{
  const cache=new WorkbenchCombatCache(2),a=input(),id=key(a);
  cache.putKey(id,{status:'unknown',reasonCode:'timeBudgetExceeded'});assert.equal(cache.get(a),null);
  cache.putKey(id,{status:'estimated',refinementTimedOut:true});assert.equal(cache.get(a),null);
  cache.putKey(id,{status:'estimated',balance:{rank:1}});const result=cache.get(a);result.balance.rank=99;
  assert.equal(cache.get(a).balance.rank,1);
  cache.putKey('other',{status:'estimated'});cache.putKey('third',{status:'estimated'});assert.equal(cache.get(a),null);
});
test('service reuses identical forecasts across workers, but never caches stale or failed work',async()=>{
  const service=Object.create(FleetAdvisorService.prototype);service.workbenchCombatCache=new WorkbenchCombatCache();
  let calls=0;service.runWorkbenchCombat=async()=>({status:'estimated',balance:{rank:++calls}});
  const a=input(),first=await service.assessWorkbenchCombat(a,()=>true);
  assert.equal(first.balance.rank,1);assert.equal((await service.assessWorkbenchCombat(clone(a),()=>true)).balance.rank,1);
  assert.equal(service.getCachedWorkbenchCombat(clone(a)).balance.rank,1);assert.equal(calls,1);
  const changed=clone(a);changed.store.info.ships[1].api_nowhp--;
  assert.equal((await service.assessWorkbenchCombat(changed,()=>true)).balance.rank,1);
  changed.store.info.ships[1].api_maxhp=45;
  assert.equal((await service.assessWorkbenchCombat(changed,()=>true)).balance.rank,2);
  const stale=clone(a);stale.report.scheme.ships[0].slots[0]=-1;
  await service.assessWorkbenchCombat(stale,()=>false);assert.equal(service.getCachedWorkbenchCombat(stale),null);
  service.runWorkbenchCombat=async()=>({status:'unknown',reasonCode:'timeBudgetExceeded'});
  const failed=clone(a);failed.samples=64;await service.assessWorkbenchCombat(failed,()=>true);
  assert.equal(service.getCachedWorkbenchCombat(failed),null);
});
test('repeated route batches reuse a forecast after each candidate is inspected again',async()=>{
  const store=fixture(),W=require('../../src/ui/workbench/workbench_model');
  const {Controller}=require('../../src/application/controller'),plans=require('../../src/domain/routes/route_plans');
  const {createRouteCombatAssessor}=require('../../src/application/route_combat_assessments');
  const service=Object.create(FleetAdvisorService.prototype),controller=new Controller({getStore:()=>store});
  service.workbenchCombatCache=new WorkbenchCombatCache();service.preview=(...args)=>controller.preview(...args);
  let calls=0;service.runWorkbenchCombat=async()=>({status:'estimated',balance:{rank:++calls},uncertain:false});
  const option={...plans.recommendedOptions('1-1')[0],row:{scheme:{fleet:1,ships:[{id:1,slots:[-1,-1],ex:-1}]}}};
  const run=createRouteCombatAssessor({merge:W.merge,inspect:W.inspect,assess:args=>service.assessWorkbenchCombat(args),yieldControl:async()=>{}});
  const args={store,service,slots:[],fleet:1,settings:{kind:'normal',area:'1-1',target:'boss',phase:''},options:[option]};
  assert.equal((await run(args))[option.key].balance.rank,1);
  assert.equal((await run(args))[option.key].balance.rank,1);assert.equal(calls,1);
  store.info.ships[1].api_cond--;
  assert.equal((await run(args))[option.key].balance.rank,2,'changed selected hull needs a new reference');
});

test('air support comparisons survive a worker restart and retry incomplete or changed inputs',async()=>{
  const service=Object.create(FleetAdvisorService.prototype);service.workbenchCombatCache=new WorkbenchCombatCache();
  let calls=0,partial=false;
  service.runWorkbenchCombat=async(_method,{proposal})=>{calls++;
    return {assessment:{status:'estimated'},proposal:clone(proposal),incomplete:partial};};
  const a=input();a.proposal={bases:[{rid:1,targets:['J','J']}],warnings:[]};
  const read=()=>service.selectWorkbenchLandBaseCombat(a,()=>true);
  const first=await read();first.proposal.bases[0].targets=[];
  assert.deepEqual((await read()).proposal.bases[0].targets,['J','J']);assert.equal(calls,1);
  for(const mutate of [()=>a.store.info.equips[202]={api_slotitem_id:501},()=>a.report.metrics.airPower.min++,
    ()=>a.option.arrivalMode='boss',()=>a.proposal.bases[0].targetsLocked=true,()=>a.store.info.ships[2].api_cond++,
    ()=>a.store.info.maps[15].api_defeat_count++]){
    const before=calls;mutate();await read();assert.equal(calls,before+1);
  }
  service.workbenchCombatCache.clear();partial=true;
  const before=calls;await read();await read();assert.equal(calls,before+2);
  partial=false;await read();await read();assert.equal(calls,before+3);
});
