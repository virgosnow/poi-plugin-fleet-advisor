'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const plans=require('../../src/domain/routes/route_plans');
const {compareBossScout}=require('../../src/recommendation/loadout/boss_scout');

function scenario(t,area='5-3',nodes=['D','G','I','O','K','E','Q']){
  const store=fixture();
  t.mock.method(plans,'fleetPaths',()=>[nodes]);
  t.mock.method(plans,'optionPlanning',route=>({chance:{min:route.probability,max:route.probability}}));
  const option={arrivalMode:'boss',nodes};
  Object.assign(store.const.$ships[1],{api_stype:9,api_slot_num:4,api_maxeq:[2,2,2,2]});
  store.const.$shipTypes[9]={api_equip_type:{3:1,10:1,19:1}};
  store.info.ships[1].api_slot=[11,12,13,14];
  const inventory=[[11,3],[12,3],[13,10],[14,10],[15,19],[16,19]].map(([id,type])=>{
    const mid=id===16?15:id;
    const master={api_id:mid,api_type:[0,0,type,id===14?50:type]};
    store.const.$equips[mid]=master;
    store.info.equips[id]={api_slotitem_id:mid,api_level:id===16?6:0};
    return {id,master};
  });
  const base={scheme:{fleet:1,ships:[{id:1,slots:[11,12,13,14],ex:-1}]},
    route:{area,target:'boss',probability:1,airControl:{fleetAirPower:{status:'range',min:0,max:0}}},
    profile:{routePaths:[{nodes}]}};
  const seen=[];
  const args={store,base,option,inventory,makeTrial:scheme=>({...base,scheme}),assess:({report,samples,seed})=>{
    const slots=report.scheme.ships[0].slots;
    const shell=slots.includes(16);
    seen.push({slots,seed,shell});
    return {status:'estimated',path:nodes,diagnostics:{journeys:{samples,completed:32},
      target:{id:nodes.at(-1),visits:32,sVictories:shell?12:10}}};
  }};
  return {args,seen};
}

test('a ship outside the fleet can put its own night scout in a large radar slot for a one-slot three-way final',t=>{
  const {args}=scenario(t),{store,base,inventory}=args;
  const {nightScoutSlotGroups}=require('../../src/recommendation/loadout/boss_scout');
  store.const.$ships[1].api_maxeq=[2,2,5,22];
  Object.assign(store.const.$shipTypes[9].api_equip_type,{13:1,45:1});
  for(const [id,category] of [[17,13],[18,45]]){
    const master={api_id:id,api_type:[0,0,category,category]};
    store.info.equips[id]={api_slotitem_id:id};store.const.$equips[id]=master;inventory.push({id,master});
  }
  store.info.fleets[0].api_ship=[];store.info.ships[1].api_slot=[11,12,14,13];
  const ship=base.scheme.ships[0];ship.slots=[11,12,15,17];
  const groups=(holds=[])=>[...nightScoutSlotGroups(store,base.scheme,inventory,holds)];
  assert.deepEqual(groups()[0].map(f=>f.scheme.ships[0].slots),[[11,12,15,17],[11,12,15,14],[11,12,15,18]]);
  assert.deepEqual(groups([{id:1,keep:{3:true}}]),[]);
  ship.ex=18;assert.deepEqual(groups(),[]);ship.ex=-1;
  store.const.$ships[1].api_maxeq[3]=0;assert.deepEqual(groups(),[]);
});
test('5-3 compares the unlocked ordinary scout against a legal improved AP shell on matched seeds',t=>{
  const {args,seen}=scenario(t);
  const result=compareBossScout(args);
  assert.deepEqual(result.scheme.ships[0].slots,[11,12,16,14]);
  assert.deepEqual(args.base.scheme.ships[0].slots,[11,12,13,14]);
  const seeds=shell=>seen.filter(row=>row.shell===shell).map(row=>row.seed);
  assert(new Set(seeds(true)).size>1);assert.deepEqual(seeds(true),seeds(false));
  assert(seen.every(row=>row.slots[3]===14));
});
test('scout batches use matching seeds and require a complete comparison before replacing a slot',t=>{
  const {args}=scenario(t);
  const {compareBossScoutSteps}=require('../../src/recommendation/loadout/boss_scout');
  for(const missing of [true,false]){
    const steps=compareBossScoutSteps(args),batch=steps.next().value;
    assert.equal(batch.kind,'assessment');
    assert.equal(batch.grouped,true);
    assert.equal(batch.items.length,2);
    assert.equal(batch.items[0].items.length,16);
    assert.deepEqual(batch.items[0].items,batch.items[1].items);
    const result=batch.items.map(job=>job.items.map(seed=>args.assess({...job.input,seed})));
    if(missing)result[1].pop();
    const end=steps.next(result);
    assert(end.done);
    assert.equal(end.value.scheme.ships[0].slots[2],missing?13:16);
  }
});
test('5-3 retains the scout on a tie, failed preview, locked slot or missing evidence',t=>{
  const {args,seen}=scenario(t);
  assert.equal(compareBossScout({...args,heldSlots:[{id:1,keep:{2:true}}]}),args.base);
  assert.equal(compareBossScout({...args,inventory:[],makeTrial:()=>assert.fail()}),args.base);
  assert.equal(compareBossScout({...args,makeTrial:()=>null}),args.base);
  assert.equal(seen.length,0);
  assert.equal(compareBossScout({...args,assess:()=>({status:'unknown'})}),args.base);
  assert.equal(compareBossScout({...args,assess:input=>args.assess({...input,report:args.base})}),args.base);
});
test('an unverified LoS gate, possible air superiority or unknown air disables the comparison',t=>{
  const {args,seen}=scenario(t),air=args.base.route.airControl.fleetAirPower;
  air.max=71;assert.equal(compareBossScout(args),args.base);
  air.max=70;air.status='unknown';assert.equal(compareBossScout(args),args.base);
  air.status='range';
  const gate=t.mock.method(plans,'losGates',()=>[{from:'E',to:'Q'}]);
  assert.equal(compareBossScout(args),args.base);gate.mock.restore();
  assert.equal(compareBossScout({...args,option:{...args.option,arrivalMode:'node'}}),args.base);
  assert.equal(seen.length,0);
  assert.notEqual(compareBossScout(args),args.base);
});

test('4-4 compares with the selected base support and protects contact opportunities and route survival',t=>{
  const option=plans.recommendedOptions('4-4','boss').find(o=>o.id==='4-4-02');
  const {args,seen}=scenario(t,'4-4',option.nodes);
  assert.notEqual(compareBossScout(args),args.base);
  const bases=[{targets:['K','K']}];
  assert.notEqual(compareBossScout({...args,landBases:bases,assess:input=>{
    assert.equal(input.landBases,bases);return args.assess(input);
  }}),args.base);
  const before=seen.length;args.base.route.airControl.fleetAirPower.max=35;
  assert.equal(compareBossScout(args),args.base);
  assert.equal(seen.length,before);
  args.base.route.airControl.fleetAirPower.max=0;
  assert.equal(compareBossScout({...args,assess:input=>{
    const ref=args.assess(input);
    if(input.report.scheme.ships[0].slots.includes(16)){
      ref.diagnostics.journeys.completed=28;ref.diagnostics.target.visits=28;
    }
    return ref;
  }}),args.base);
});

test('6-5 cruisers compare a fighter and radar past a fixed J gate while the night scout stays equipped',t=>{
  const {args}=scenario(t,'6-5',['B','F','I','J','M']);
  const {store,base,inventory}=args;
  store.const.$ships[1].api_stype=6;
  store.const.$shipTypes[6]={api_equip_type:{3:1,10:1,45:1,13:1}};
  for(const [id,type] of [[17,45],[18,13]]){
    const master={api_id:id,api_type:[0,0,type,type]};
    store.const.$equips[id]=master;store.info.equips[id]={api_slotitem_id:id};inventory.push({id,master});
  }
  const reached=[];
  t.mock.method(plans,'planningPath',route=>({pointAssessments:[{from:'J',assessment:
    {status:route.failed?'random':'fixed',destinations:route.failed?['M','K']:['M']}}]}));
  const compare=failFighter=>compareBossScout({...args,makeTrial:scheme=>({
    ...base,scheme,route:{...base.route,failed:failFighter&&scheme.ships[0].slots.includes(17)}
  }),assess:input=>{
    const slots=input.report.scheme.ships[0].slots;
    assert.equal(slots[3],14);reached.push(slots[2]);
    const result=args.assess(input);result.diagnostics.target.sVictories=slots[2]===17?16:slots[2]===18?14:10;
    return result;
  }});
  assert.equal(compare(false).scheme.ships[0].slots[2],17);
  assert(reached.includes(18));reached.length=0;
  assert.equal(compare(true).scheme.ships[0].slots[2],18);assert(!reached.includes(17));
});
