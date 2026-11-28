'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Worker}=require('node:worker_threads');
const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {Controller}=require('../../src/application/controller');
const W=require('../../src/ui/workbench/workbench_model');
const plans=require('../../src/domain/routes/route_plans');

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
    assert.equal(result.status,'estimated');assert(Number.isFinite(result.balance.ratio));
    await assert.rejects(stale,error=>error.code==='RECOMMENDATION_CANCELLED');
    assert.equal(starts,1,'stale queued work must not launch another worker');
    assert(ticks>0,'the renderer event loop remains responsive during the forecast');
    store.info.ships[1].api_nowhp=30;
    const selected=await service.selectWorkbenchLandBaseCombat({store,report,option,proposal:{bases:[],warnings:[]}},()=>true);
    assert.equal(selected.assessment.status,'estimated');assert.deepEqual(selected.proposal.bases,[]);
    assert.equal(starts,2,'base support comparison also runs off-thread');
  }finally{clearInterval(timer);await worker.dispose();}
});
