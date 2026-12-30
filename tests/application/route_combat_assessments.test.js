'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createRouteCombatAssessor}=require('../../src/application/route_combat_assessments');

test('automatic comparison batches valid options in order, retaining proposals and skipping invalid reports',async()=>{
  const events=[],ready=[],proposal={bases:[{rid:1,targets:['M','M']}]};
  const options=['a','invalid','b','missing'].map((key,i)=>({key,row:{scheme:{ships:[{id:i}]}}}));
  options[0].row.questPlan={proposal};
  options[3]={key:'missing',status:'notFound'};
  const run=createRouteCombatAssessor({merge:(_store,_slots,scheme)=>scheme.ships,yieldControl:async()=>{},
    inspect:(_service,_store,slots)=>({valid:slots[0].id!==1}),assess:()=>{throw Error('unexpected fallback');}});
  let inputs;
  const service={compareWorkbenchRoutes:async(_store,rows)=>{
    inputs=rows;
    return rows.map(({option})=>({status:'estimated',key:option.key}));
  }};
  const results=await run({options,service,onPrepared:(o,p)=>ready.push([o.key,p.slots[0].id,p.landBaseProposal]),
    onResult:(o,r)=>events.push([o.key,r.status])});
  assert.deepEqual(inputs.map(row=>[row.option.key,row.landBases]),[['a',proposal.bases],['b',undefined]]);
  assert.deepEqual(events,[['a','estimated'],['invalid','unknown'],['b','estimated'],['missing','notFound']]);
  assert.deepEqual(ready,[['a',0,proposal],['b',2,undefined]]);
  assert.equal(results.a.landBaseProposal,proposal);
  assert.equal(results.b.key,'b');
});

test('identical battle inputs share work but retain each guide and never share a changed path or dispatch',async()=>{
  const choices=['one','two','otherPath','otherBase','otherFleet'].map((key,i)=>({key,nodes:i===2?['A','D']:['B','D'],
    row:{scheme:{ships:[{id:i===4?2:1}]},questPlan:{proposal:{bases:[{rid:1,targets:i===3?['B','B']:['D','D']}],warnings:[key]}}}}));
  const ready=[];
  const run=createRouteCombatAssessor({merge:(_s,_rows,scheme)=>scheme.ships,inspect:()=>({valid:true}),yieldControl:async()=>{}});
  const results=await run({options:choices,service:{compareWorkbenchRoutes:async(_s,rows)=>{
    assert.deepEqual(rows.map(r=>r.option.key),['one','otherPath','otherBase','otherFleet']);
    assert(rows.every(r=>!r.option.row));return rows.map((r,index)=>({status:'estimated',index}));
  }},onPrepared:(o,result)=>ready.push([o.key,result.combat.index,result.landBaseProposal.warnings[0]])});
  assert.deepEqual(ready,choices.map(({key},i)=>[key,Math.max(0,i-1),key]));
  assert.equal(results.two.landBaseProposal,choices[1].row.questPlan.proposal);
});

test('a group support decision survives route selection and separates otherwise identical forecasts',async()=>{
  const {routeChoices}=require('../../src/application/route_ranking');
  const catalog=['one','two','manual','road','both'].map(key=>({key,nodes:['A','S']}));
  const options=routeChoices({routeResults:catalog.map(({key},i)=>({key,recommendationIndex:0,
    ...(i===2?{}:{bossSupport:i===0||i===4,routeSupport:i>=3})})),recommendations:[{scheme:{ships:[{id:1}]}}]},{catalog});
  const assess=({option})=>({status:'estimated',flag:option.bossSupport,road:option.routeSupport});
  const run=createRouteCombatAssessor({merge:(_s,_r,scheme)=>scheme.ships,inspect:()=>({valid:true}),
    yieldControl:async()=>{},assess});
  const service={compareWorkbenchRoutes:async(_s,rows)=>rows.map(assess)};
  for(const priorityKey of [undefined,'one','two']){
    const result=await run({options,priorityKey,service});
    assert.deepEqual(options.map(o=>result[o.key].flag),[true,false,undefined,false,true]);
    assert.deepEqual(options.map(o=>result[o.key].road),[false,false,undefined,true,true]);
  }
});

test('automatic comparison recovers from a failed batch and drops a superseded batch',async()=>{
  const options=['a','b'].map(key=>({key,row:{scheme:{ships:[]}}}));
  const run=createRouteCombatAssessor({merge:()=>[],inspect:()=>({valid:true}),yieldControl:async()=>{},
    assess:({option,samples})=>{if(option.key==='a')throw Error('unavailable');return {status:'estimated',samples};}});
  const fallback=await run({options,service:{compareWorkbenchRoutes:async()=>{throw Error('worker failed');}}});
  assert.equal(fallback.a.status,'unknown');assert.equal(fallback.b.samples,1024);
  let stale=false;
  const cancelled=await run({options,service:{compareWorkbenchRoutes:async()=>{stale=true;return [];}},
    isCancelled:()=>stale,onPrepared:()=>assert.fail(),onResult:()=>assert.fail()});
  assert.equal(cancelled,null);
});

test('each route assesses its own merged fleet and matching stage',async()=>{
  const calls=[],store={info:{},const:{}},slots=[{id:88}],service={};
  const run=createRouteCombatAssessor({
    merge:(s,old,scheme,config)=>{assert.equal(s,store);assert.equal(old,slots);assert.equal(config.preservePositions,false);return scheme.ships;},
    inspect:(svc,s,merged,settings)=>{assert.equal(svc,service);assert.equal(s,store);calls.push({merged,settings});return {valid:true,scheme:{ships:merged}};},
    assess:({report,option})=>({status:'estimated',balance:{rank:report.scheme.ships[0].id},key:option.key}),
    yieldControl:async()=>{}});
  const options=[{key:'a',phase:'first',row:{scheme:{ships:[{id:1}]}}},{key:'b',phase:'second',row:{scheme:{ships:[{id:2}]}}}];
  const results=await run({store,service,slots,fleet:2,settings:{kind:'normal',area:'7-3',phase:'first'},options});
  assert.equal(results.a.balance.rank,1);assert.equal(results.b.balance.rank,2);
  assert.equal(calls[0].settings.phase,'first');assert.equal(calls[1].settings.phase,'second');
  assert.equal(calls[0].settings.fleet,2);
});

test('the selected route is assessed and published before other routes finish',async()=>{
  let release;const events=[];
  const run=createRouteCombatAssessor({merge:(_store,_slots,scheme)=>scheme.ships,
    inspect:(_service,_store,slots)=>({valid:true,scheme:{ships:slots}}),yieldControl:async()=>{},
    assess:async({option})=>{if(option.key==='other')await new Promise(resolve=>{release=resolve;});return {status:'estimated'};}});
  const options=['other','selected'].map(key=>({key,row:{scheme:{ships:[{id:1}]}}}));
  const promise=run({options,priorityKey:'selected',onResult:(option,result)=>events.push([option.key,result.status])});
  for(let i=0;i<10&&!release;i++)await new Promise(resolve=>setImmediate(resolve));
  assert(release);assert.deepEqual(events,[['selected','estimated']]);
  release();await promise;assert.deepEqual(events,[['selected','estimated'],['other','estimated']]);
});

test('the selected forecast is published once before batching the remaining settled routes',async()=>{
  const events=[],options=['a','selected','b'].map(key=>({key,row:{scheme:{}}}));
  const run=createRouteCombatAssessor({merge:()=>[],inspect:()=>({valid:true}),yieldControl:async()=>{},
    assess:async({option,samples})=>{events.push([option.key,samples]);return {status:'estimated',samples};}});
  await run({options,priorityKey:'selected',service:{compareWorkbenchRoutes:async(_store,rows)=>{
    events.push(rows.map(row=>row.option.key));assert(rows.every(row=>row.samples===1024&&row.adaptive));
    return rows.map(()=>({status:'estimated',samples:1024}));}},
    onResult:option=>events.push(option.key),waitAfterPriority:async()=>events.push('released')});
  assert.deepEqual(events,[['selected',1024],'selected','released',['a','b'],'a','b']);
});

test('other routes wait until the selected result has been released',async()=>{
  let release;const events=[];const gate=new Promise(resolve=>{release=resolve;});
  const run=createRouteCombatAssessor({merge:()=>[],inspect:()=>({valid:true}),yieldControl:async()=>{},
    assess:({option})=>{events.push(option.key);return {status:'estimated'};}});
  const options=['other','selected'].map(key=>({key,row:{scheme:{ships:[]}}}));
  const pending=run({options,priorityKey:'selected',waitAfterPriority:()=>gate});
  await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(events,['selected']);
  release();await pending;assert.deepEqual(events,['selected','other']);
});

test('base planning receives the merged fleet inspection for each route',async()=>{
 const report={valid:true,route:{area:'6-5',ships:[{id:2}]},scheme:{ships:[{id:2}]}},seen=[];
 const run=createRouteCombatAssessor({merge:()=>[{id:2}],inspect:()=>report,
   assess:({landBases})=>({status:'estimated',landBases}),yieldControl:async()=>{}});
 const options=[{key:'lower',row:{scheme:{ships:[{id:2}]}}}];
 await run({store:{},service:{},slots:[],fleet:1,settings:{area:'6-5'},options,
   landBases:(option,merged,actual)=>{seen.push({option,merged,actual});return [];}});
 assert.equal(seen.length,1);assert.equal(seen[0].actual,report);assert.equal(seen[0].option.key,'lower');
});

test('prepared route retains its inspected fleet and selected base proposal',async()=>{
  const slots=[{id:2}],report={valid:true},proposal={bases:[{rid:1,targets:['N']}],warnings:[]},prepared=[];
  const run=createRouteCombatAssessor({merge:()=>slots,inspect:()=>report,yieldControl:async()=>{}});
  const option={key:'lower',row:{scheme:{ships:[{id:2}]}}};
  const results=await run({slots:[],options:[option],landBases:()=>({bases:[]}),
    selectLandBaseCombat:()=>({assessment:{status:'estimated'},proposal}),
    onPrepared:(route,result)=>prepared.push({route,result})});
  assert.equal(prepared.length,1);assert.equal(prepared[0].route,option);
  assert.equal(prepared[0].result.slots,slots);assert.equal(prepared[0].result.report,report);
  assert.equal(prepared[0].result.combat,results.lower);assert.equal(prepared[0].result.landBaseProposal,proposal);
});

test('missing candidates and failed inspections never acquire a battle grade',async()=>{
  let assessed=0;
  const run=createRouteCombatAssessor({merge:()=>[],inspect:()=>({valid:false,error:'候选不可用'}),
    assess:()=>{assessed++;},yieldControl:async()=>{}});
  const results=await run({slots:[],options:[{key:'missing',status:'notFound'},
    {key:'uncertain',status:'unconfirmed'},{key:'invalid',row:{scheme:{ships:[]}}}]});
  assert.equal(results.missing.status,'notFound');assert.equal(results.uncertain.status,'unknown');
  assert.equal(results.invalid.status,'unknown');assert.equal(assessed,0);
});

test('batch yields and discards partial results if the request becomes stale',async()=>{
  let yields=0,assessments=0;
  const run=createRouteCombatAssessor({merge:()=>[],inspect:()=>({valid:true}),
    assess:()=>{assessments++;return {status:'estimated'};},yieldControl:async()=>{yields++;}});
  const result=await run({slots:[],options:[{key:'a',row:{scheme:{}}},{key:'b',row:{scheme:{}}}],
    isCancelled:()=>yields>=2});
  assert.equal(result,null);assert.equal(yields,2);assert.equal(assessments,1);
});

test('asynchronous route forecast is discarded when the draft changes while it runs',async()=>{
  let finish,cancelled=false,published=0;
  const run=createRouteCombatAssessor({merge:()=>[],inspect:()=>({valid:true}),yieldControl:async()=>{},
    assess:()=>new Promise(resolve=>{finish=resolve;})});
  const pending=run({slots:[],options:[{key:'a',row:{scheme:{}}}],isCancelled:()=>cancelled,
    onPrepared:()=>published++});
  await new Promise(resolve=>setImmediate(resolve));assert(finish);
  cancelled=true;finish({status:'estimated'});
  assert.equal(await pending,null);assert.equal(published,0);
});

test('exceptions in one route do not prevent independent routes being checked',async()=>{
  const run=createRouteCombatAssessor({merge:(_s,_old,scheme)=>{if(scheme.bad)throw Error('失效');return [];},
    inspect:()=>({valid:true}),assess:()=>({status:'estimated'}),yieldControl:async()=>{}});
  const result=await run({slots:[],options:[{key:'bad',row:{scheme:{bad:true}}},{key:'good',row:{scheme:{}}}]});
  assert.equal(result.bad.status,'unknown');assert.match(result.bad.reasons[0],/失效/);
  assert.equal(result.good.status,'estimated');
});
test('all settled routes get the adaptive final forecast and only unresolved air dispatch stays preliminary',async()=>{
  const seen=[];
  const run=createRouteCombatAssessor({merge:()=>[],inspect:()=>({valid:true}),yieldControl:async()=>{},
    assess:({option,samples,adaptive})=>{seen.push([option.key,samples,!!adaptive]);
      return {status:'estimated',uncertain:true,samples};}});
  const options=['a','b'].map(key=>({key,row:{scheme:{}}}));
  const result=await run({slots:[],options,priorityKey:'b'});
  assert.deepEqual(seen,[['b',1024,true],['a',1024,true]]);
  assert.equal(result.a.samples,1024);assert.equal(result.b.samples,1024);
  seen.length=0;await run({slots:[],options});
  assert.deepEqual(seen,[['a',1024,true],['b',1024,true]]);
  options[1].row.questPlan={proposal:{bases:[{rid:1,targets:['M','M']}]}};
  seen.length=0;await run({slots:[],options,awaitingDispatch:true});
  assert.deepEqual(seen,[['a',256,false],['b',1024,true]]);
});

test('real workbench merge and preview preserve held ships while inspecting each recommendation',async()=>{
  const store=require('../helpers/workbench_fixture')(),W=require('../../src/ui/workbench/workbench_model');
  const {Controller}=require('../../src/application/controller');
  const service=new Controller({getStore:()=>store}),held={...W.entry(store,1),pin:true};
  const options=[2,3].map(id=>({key:`route-${id}`,phase:'',row:{scheme:{fleet:1,ships:[
    {id:1,slots:[-1,-1],ex:-1},{id,slots:[-1,-1],ex:-1}]}}}));
  const run=createRouteCombatAssessor({merge:W.merge,inspect:W.inspect,yieldControl:async()=>{},assess:({report,option})=>({
    status:'estimated',shipIds:report.scheme.ships.map(ship=>ship.id),area:report.route.area,key:option.key})});
  const results=await run({store,service,slots:[held],fleet:1,
    settings:{kind:'normal',area:'1-1',target:'boss',phase:''},options});
  assert.deepEqual(results['route-2'].shipIds,[1,2]);assert.deepEqual(results['route-3'].shipIds,[1,3]);
  assert.equal(results['route-2'].area,'1-1');assert.equal(held.pin,true);
});

test('real route profile and combat model evaluate the recommended fleet',async()=>{
  const store=require('../helpers/workbench_fixture')(),W=require('../../src/ui/workbench/workbench_model');
  const {Controller}=require('../../src/application/controller'),plans=require('../../src/domain/routes/route_plans');
  const {createCombatAssessment}=require('../../src/application/combat_assessment');
  const {evaluateRoute}=require('../../src/domain/combat/route_estimate');
  Object.assign(store.info.ships[1],{api_nowhp:30,api_maxhp:30,api_soukou:[12,12],api_karyoku:[35,35],
    api_raisou:[30,30],api_kyouka:[0,0,0,0],api_lucky:[20,20],api_kaihi:[60,60]});
  Object.assign(store.const.$ships[1],{api_houg:[35,35],api_raig:[30,30],api_leng:2});
  const option={...plans.recommendedOptions('1-1')[0],row:{scheme:{fleet:1,ships:[{id:1,slots:[-1,-1],ex:-1}]}}};
  const assess=createCombatAssessment({plans,profileForRoute:require('../../src/domain/routes/sortie_profile').profileForRoute,
    evaluate:(...args)=>evaluateRoute(args[0],args[1],args[2],{...args[3],now:()=>0})});
  const run=createRouteCombatAssessor({merge:W.merge,inspect:W.inspect,assess,yieldControl:async()=>{}});
  const results=await run({store,service:new Controller({getStore:()=>store}),slots:[],fleet:1,
    settings:{kind:'normal',area:'1-1',target:'boss',phase:''},options:[option]});
  assert.equal(results[option.key].status,'estimated');
  assert.ok(Number.isFinite(results[option.key].balance.ratio));
});
