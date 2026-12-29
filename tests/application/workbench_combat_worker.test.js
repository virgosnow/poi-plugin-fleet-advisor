'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Worker}=require('node:worker_threads');
const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {Controller}=require('../../src/application/controller');
const W=require('../../src/ui/workbench/workbench_model');
const plans=require('../../src/domain/routes/route_plans');
const {WorkbenchCombatCache}=require('../../src/application/workbench_combat_cache');

test('settled comparisons share one worker, resume matching checkpoints and serve the exact detail forecast',async()=>{
  const {store,...input}=require('../helpers/air_support_fixture')();
  const other=structuredClone(input),calls=[];
  other.landBases[0].targets=['I','I'];
  const service=Object.create(FleetAdvisorService.prototype);
  service.workbenchCombatCache=new WorkbenchCombatCache();
  service.recommendations=new RecommendationWorker({createWorker:(file,options)=>{
    const {args,method}=options.workerData;
    calls.push([method,args.comparisons?.map(row=>[row.samples,row.adaptive,row.checkpoints?.['B>F>I>J>M']?.ran])]);
    return new Worker(file,options);
  }});
  try{
    const first=await service.compareWorkbenchRoutes(store,[{...input,samples:256}],()=>true);
    assert.equal(first[0].samples,256);assert.equal(service.getCachedWorkbenchCombat({store,...input}),null);
    const rows=await service.compareWorkbenchRoutes(store,[input,other],()=>true);
    assert(rows.every(r=>r.samples>=1024));
    assert(!rows.some(r=>r.checkpoints));assert.notDeepEqual(rows[0].diagnostics,rows[1].diagnostics);
    assert.deepEqual(await service.compareWorkbenchRoutes(store,[other,input]),[rows[1],rows[0]]);
    const final=await service.assessWorkbenchCombat({store,...other});
    assert.deepEqual(final,rows[1]);assert.deepEqual(await service.assessWorkbenchCombat({store,...input}),rows[0]);
    assert.deepEqual(calls,[['compareWorkbenchRoutes',[[256,false,undefined]]],['compareWorkbenchRoutes',[[1024,true,256],[1024,true,undefined]]]]);
    const fresh=await service.assessWorkbenchCombat({store,...other,bypassCache:true});
    assert.deepEqual(final.diagnostics,fresh.diagnostics);
  }finally{await service.recommendations.dispose();}
});

test('6-5 worker continues the cached comparison, reuses the final result and invalidates changed air support',async()=>{
  const input=require('../helpers/air_support_fixture')(),calls=[];
  assert.equal(input.report.valid,true,input.report.error);
  const service=Object.create(FleetAdvisorService.prototype);
  service.workbenchCombatCache=new WorkbenchCombatCache();
  service.recommendations=new RecommendationWorker({createWorker:(file,options)=>{
    const args=options.workerData.args;
    calls.push([args.samples,args.checkpoints?.['B>F>I>J>M']?.ran]);
    return new Worker(file,options);
  }});
  try{
    const compare=await service.assessWorkbenchCombat({...input,samples:256});
    assert.equal(compare.samples,256);assert(!compare.checkpoints);
    assert.equal(service.getCachedWorkbenchCombat(input),null);
    const final=await service.assessWorkbenchCombat(input);
    // The J night fight puts this fixture near a tier boundary. A resumed
    // adaptive run must agree with the full cold run, not stop at its first batch.
    assert([1024,4096].includes(final.samples));assert.equal(final.diagnostics.journeys.samples,final.samples);
    assert.equal(final.diagnostics.target.id,'M');
    assert(final.reasons.some(reason=>reason.includes('基地航空为参考估算')));
    assert.deepEqual(await service.assessWorkbenchCombat(structuredClone(input)),final);
    assert.deepEqual(calls,[[256,undefined],[1024,256]]);
    const fresh=await service.assessWorkbenchCombat({...input,bypassCache:true});
    assert.equal(fresh.samples,final.samples);
    assert.deepEqual(fresh.diagnostics,final.diagnostics);assert.deepEqual(fresh.balance,final.balance);
    input.landBases[0].targets=['I','I'];
    assert.equal(service.getCachedWorkbenchCombat(input),null);
    const changed=await service.assessWorkbenchCombat(input);
    assert(changed.samples>=1024);assert.notDeepEqual(changed.diagnostics,final.diagnostics);
    assert.deepEqual(calls.slice(2),[[1024,undefined],[1024,undefined]]);
  }finally{await service.recommendations.dispose();}
});

test('ordinary hit and depth-charge projections reproduce the serial forecast in a cold worker',async()=>{
  const {store,...input}=require('../helpers/air_support_fixture')();
  const {assessCombat}=require('../../src/application/combat_assessment');
  const args={...input,samples:1024,seed:235,bypassCache:true};
  const serial=assessCombat({...args,store,timeBudgetMs:3000});
  assert.equal(serial.status,'estimated');
  const worker=new RecommendationWorker();
  try{
    const result=await worker.run('assessWorkbenchCombat',store,args);
    assert.equal(result.status,'estimated');assert.deepEqual(result.diagnostics,serial.diagnostics);
    assert.deepEqual(result.balance,serial.balance);
  }finally{await worker.dispose();}
});

test('background support yields to a new foreground request and resumes only unfinished routes',async()=>{
  const {EventEmitter}=require('node:events');
  const service=Object.create(FleetAdvisorService.prototype);
  const store=require('../helpers/workbench_fixture')(),calls=[],delivered=[];
  const runner=service.recommendations=new RecommendationWorker({createWorker:(_file,{workerData:{method,args}})=>{
    const child=new EventEmitter();
    child.terminate=async()=>{};
    calls.push(args.rows?.map(row=>row.id)||method);
    child.start=()=>{
      if(calls.length===1)child.emit('message',{progress:{stage:'dispatch',index:0,result:{id:1}}});
      else child.emit('message',{ok:true,result:args.rows||'foreground'});
    };
    return child;
  }});
  try{
    const task=service.selectWorkbenchLandBaseBatch(store,[{id:1},{id:2},{id:3}],()=>true,
      (index,row)=>delivered.push([index,row.id]));
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(await runner.run('assessWorkbenchCombat',{},{}),'foreground');
    await task;
    assert.deepEqual(calls,[[1,2,3],'assessWorkbenchCombat',[2,3]]);
    assert.deepEqual(delivered,[[0,1],[1,2],[2,3]]);
  }finally{await runner.dispose();}
});

test('remaining support never replays stale progress or restarts an explicitly cancelled batch',async()=>{
  const service=Object.create(FleetAdvisorService.prototype),delivered=[];
  let current=true,starts=0;
  service.runWorkbenchCombat=async(_method,_input,_active,progress)=>{
    starts++;
    progress({stage:'dispatch',index:0,result:{id:1}});
    current=false;
    progress({stage:'dispatch',index:1,result:{id:2}});
    throw Object.assign(Error('cancelled'),{code:'RECOMMENDATION_CANCELLED'});
  };
  await assert.rejects(service.selectWorkbenchLandBaseBatch({},[{},{}],()=>current,
    (_index,result)=>delivered.push(result.id)),{code:'RECOMMENDATION_CANCELLED'});
  assert.deepEqual(delivered,[1]);assert.equal(starts,1);
});

test('a new request reaps a superseded active forecast before starting',async()=>{
  const {EventEmitter}=require('node:events');let current=true,starts=0,terminations=0;
  const worker=new RecommendationWorker({createWorker:()=>{
    const child=new EventEmitter(),number=++starts;
    child.terminate=async()=>{terminations++;};
    if(number===2)setImmediate(()=>child.emit('message',{ok:true,result:{status:'estimated'}}));
    return child;
  }});
  try{
    const first=worker.run('assessWorkbenchCombat',{}, {},undefined,()=>current);
    const rejected=assert.rejects(first,error=>error.code==='RECOMMENDATION_CANCELLED');
    await new Promise(resolve=>setImmediate(resolve));assert.equal(starts,1);
    current=false;
    const second=worker.run('recommendNormalFleet',{},{});
    assert.equal((await second).status,'estimated');await rejected;
    assert.equal(starts,2);assert.equal(terminations,2);
  }finally{await worker.dispose();}
});

test('workbench forecast runs off-thread on a captured snapshot and skips superseded queued jobs',async()=>{
  const store=require('../helpers/workbench_fixture')();
  Object.assign(store.info.ships[1],{api_nowhp:30,api_maxhp:30,api_soukou:[12,12],api_karyoku:[35,35],api_raisou:[30,30],
    api_kyouka:[0,0,0,0],api_lucky:[20,20],api_kaihi:[60,60]});
  Object.assign(store.const.$ships[1],{api_houg:[35,35],api_raig:[30,30],api_leng:2});
  const settings={kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0};
  const report=W.inspect(new Controller({getStore:()=>store}),store,[W.entry(store,1)],settings);
  const option=plans.recommendedOptions('1-1')[0];
  let starts=0,release;const worker=new RecommendationWorker({createWorker:(file,options)=>{starts++;return new Worker(file,options);}});
  const service=Object.create(FleetAdvisorService.prototype);service.recommendations=worker;
  const blocker=worker.enqueue(()=>new Promise(resolve=>{release=resolve;}));
  await new Promise(resolve=>setImmediate(resolve));
  let ticks=0;const timer=setInterval(()=>ticks++,1);
  try{
    const good=service.assessWorkbenchCombat({store,report,option},()=>true);
    const stale=service.assessWorkbenchCombat({store,report,option},()=>false);
    store.info.ships[1].api_nowhp=0;release();await blocker;
    const result=await good;
    assert(result.samples>=1024);
    assert.equal(result.status,'estimated');assert(Number.isFinite(result.balance.ratio));
    await assert.rejects(stale,error=>error.code==='RECOMMENDATION_CANCELLED');
    assert.equal(starts,1,'stale queued work must not launch another worker');
    assert(ticks>0,'the renderer event loop remains responsive during the forecast');
    store.info.ships[1].api_nowhp=30;
    const selected=await service.selectWorkbenchLandBaseCombat({store,report,option,proposal:{bases:[],warnings:[]}},()=>true);
    assert(selected.assessment.samples>=1024);
    assert.equal(selected.assessment.status,'estimated');assert.deepEqual(selected.proposal.bases,[]);
    assert.equal(starts,2,'base support comparison also runs off-thread');
  }finally{clearInterval(timer);await worker.dispose();}
});
