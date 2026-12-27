'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const farming=require('../../src/recommendation/farming_combat');
const dual=require('../../src/recommendation/dual_target_farming');
const transport=require('../../src/recommendation/transport_farming');
const estimator=require('../../src/domain/combat/route_estimate');

for(const policy of [dual,transport]){
  const name=policy===dual?'2-1 A':'2-2 B';
  const read=(session,id,n=32)=>policy.combatReference({},{ships:[{id}]},{area:name},{area:name},[],session,n);
  function success(n){
    const group={seen:n,sunk:n};
    return {status:'estimated',diagnostics:{journeys:{samples:n,completed:n},target:{
      visits:n,severe:0,fleetDamage:1,objective:{...group,allSunk:n},objectiveGroups:{carrier:group,transport:group}}}};
  }
  const timeout={status:'unknown',reasonCode:'timeBudgetExceeded'};
  const rows=[{row:1,rawRank:3,airTier:3,cost:99,rank:1},{row:2,rawRank:2,airTier:3,cost:50,rank:10000},
    {row:3,rawRank:1,airTier:3,cost:75,rank:20}];
  test(name+' retries once with a larger budget and shares only exact outfit readings',t=>{
    const session=farming.createSession(),calls=[];
    t.mock.method(estimator,'evaluateRoute',(store,scheme,profile,opts)=>{
      calls.push(opts);return calls.length===1?timeout:success(opts.samples);
    });
    const first=read(session,1);
    assert.equal(first.samples,32);
    assert.deepEqual(read(session,1),first);
    assert.equal(calls.length,2);
    assert.ok(calls[1].timeBudgetMs>estimator.LIMITS.timeMs);
    assert.equal(read(session,1,256).samples,256);
    assert.equal(calls[1].checkpoints,calls[2].checkpoints);
    read(session,2);
    assert.notEqual(calls[1].checkpoints,calls[3].checkpoints);
    assert.deepEqual(session.diagnostics().farmingDiagnostics,{timeout:1,retry:1});
  });
  test(name+' a failed weak plan does not remove the economical winner, missing anchor falls back',t=>{
    let failed=3;
    t.mock.method(estimator,'evaluateRoute',(store,scheme,profile,opts)=>
      scheme.ships[0].id===failed?timeout:success(opts.samples));
    for(const id of [3,1]){
      failed=id;
      const session=farming.createSession();
      const winner=farming.review(rows,session,(r,n)=>read(session,r,n),policy.choose);
      assert.equal(winner.row,failed===1?1:2);
      const events=session.diagnostics().farmingDiagnostics;
      assert.equal(events.retry,1);assert.equal(events.timeout,2);
      assert.equal(events.fallback,failed===1?1:undefined);
    }
  });
  test(name+' never substitutes pilot success for a failed or inferior full review',t=>{
    let misses=5;
    t.mock.method(estimator,'evaluateRoute',(store,scheme,profile,opts)=>{
      const result=success(opts.samples);
      if(opts.samples===256&&scheme.ships[0].id===2){
        if(misses===null)return timeout;
        const target=result.diagnostics.target;
        target.objectiveGroups.carrier.sunk-=misses;
        target.objective.allSunk-=misses;
      }
      return result;
    });
    for(misses of [5,6,null]){
      const session=farming.createSession();
      const winner=farming.review(rows,session,(r,n)=>read(session,r,n),policy.choose);
      assert.equal(winner.row,misses===5?2:3);
    }
  });
}

test('equipment recommendation logs farming fallback counts without changing the response contract',async()=>{
  const store=require('../helpers/workbench_fixture')();
  const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
  const service=Object.create(FleetAdvisorService.prototype);
  const scheme={fleet:1,ships:[{id:1,slots:[-1,-1],ex:-1}]};
  const counts={timeout:2,retry:1,unavailable:1,fallback:1},logs=[];
  service.diagnosticLogs={sync:(code,message)=>logs.push([code,JSON.parse(message)])};
  service.snapshots={get:()=>({store})};
  service.equipmentRecommendationArgs=(_store,args)=>args;
  service.getRecommendationFilters=()=>({normal:{}});
  service.recommendations={run:async()=>Object.freeze({scheme,farmingDiagnostics:counts})};
  const result=await service.recommendNormalEquipment({snapshotId:'test',area:'2-2',target:'B',scheme});
  assert.deepEqual(logs,[['farming-combat',{area:'2-2',target:'B',counts}]]);
  assert.equal('farmingDiagnostics' in result,false);
  assert.deepEqual(result.scheme,scheme);
});
