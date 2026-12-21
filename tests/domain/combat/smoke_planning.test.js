'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {hotspots,aswHotspots,choose,hasPlan}=require('../../../src/domain/combat/smoke_planning');
const {combineBranches}=require('../../../src/domain/combat/route_estimate');
const {fromRatio}=require('../../../src/domain/combat/combat_balance');
function reading(id,stops,{kind='battle',wins=25,kills=40,bossSevere=0}={}){
  const completed=100-stops;
  return {status:'estimated',balance:fromRatio(1),path:[id,'S'],reasons:[],diagnostics:{
    nodes:[{kind,id,visits:100,severe:stops,ownFormation:'lineAhead'},{id:'S',kind:'battle',visits:completed,severe:bossSevere}],
    journeys:{samples:100,completed},target:{id:'S',sVictories:wins,flagshipSunk:kills,visits:completed}}};
}
test('screen actual failed departures, not every damaged ship or the worst conditional branch',()=>{
  const quiet=reading('K',8),risk=reading('P',50);
  assert.deepEqual(hotspots(quiet,'5-5'),[]);
  for(const kind of ['aerialRaid','aerialCombat','nightBattle'])assert.deepEqual(hotspots(reading('X',40,{kind}),'5-5'),[]);
  assert.deepEqual(hotspots(reading('I',25,{kind:'asw'}),'1-6'),['I']);
  const weighted=probability=>combineBranches([{probability,result:risk},{probability:1-probability,result:quiet}]);
  assert.deepEqual(hotspots(weighted(.1),'5-5'),[]);
  assert.deepEqual(hotspots(weighted(.6),'5-5'),['P']);
  risk.diagnostics.nodes[0].smoke={rate:1,layers:[.5,.3,.2]};
  assert(hasPlan(weighted(.6)));assert(!hasPlan(quiet));
  risk.diagnostics.branchUncertain=true;
  assert.deepEqual(hotspots(risk,'5-5'),[]);assert(!hasPlan(risk));
  const last=reading('B',30);last.diagnostics.target=null;
  Object.assign(last.diagnostics.journeys,{terminalExit:'B',escortArrivals:26});
  assert.deepEqual(hotspots(last,'1-6'),[]);
});
test('5-5 weighs one planned smoke against not deploying, including the cost at the Boss',()=>{
  const base=reading('P',32,{bossSevere:45});
  assert.deepEqual(hotspots(base,'5-5'),['P','S']);
  assert.deepEqual(hotspots(base,'4-4'),['P']);
  const calls=[];
  const decision=choose('5-5',(node,n,seed)=>{
    calls.push([node,n,seed]);
    if(!node)return base;
    return node==='P'?reading('P',11,{wins:18}):reading('P',32,{wins:31,kills:43});
  });
  assert.equal(decision.node,'S');assert.deepEqual(calls.map(c=>c[0]),[null,'P','S']);
  assert.equal(new Set(calls.map(c=>c.slice(1).join())).size,1);
  assert.equal(choose('5-5',()=>base).node,null);
  assert.equal(choose('5-5',id=>id?reading('P',20,{wins:34}):base).node,'P');
  assert.equal(choose('5-5',id=>id?{status:'unknown'}:base).status,'unknown');
});
test('ASW screen aggregates all failed departures, not just two, excluding the target and rare visits',()=>{
  const base=reading('G',30),d=base.diagnostics;
  d.nodes[1].kind='asw';d.nodes[1].severe=55;
  for(const [id,severe] of [['D',10],['F',19],['H',11],['I',9]])d.nodes.push({kind:'asw',id,severe,visits:40});
  assert.deepEqual(hotspots(base),['G','F']);assert.deepEqual(aswHotspots(base),['F','H','D']);
  const branch=(id,severe,visits=256)=>{
    const result=reading(id,0,{kind:'asw'});
    result.diagnostics.journeys.samples=256;Object.assign(result.diagnostics.nodes[0],{severe,visits});return result;
  };
  const mix=(a,b)=>combineBranches([{probability:.8,result:a},{probability:.2,result:b}]);
  assert.deepEqual(aswHotspots(branch('C',26)),['C']);
  assert.deepEqual(aswHotspots(mix(branch('C',25),branch('C',28))),['C']);
  assert.deepEqual(aswHotspots(mix(branch('C',25),branch('D',100))),[]);
  const rare=branch('C',7,7);rare.diagnostics.journeys.samples=32;
  assert.deepEqual(aswHotspots(rare),[]);
  d.branchUncertain=true;assert.deepEqual(aswHotspots(base),[]);
});
function aswRoute(n,boost=0,clears=0,empty=0){
  const result=reading('C',0,{kind:'asw'}),d=result.diagnostics,completed=n/2+boost;
  Object.assign(d.journeys,{samples:n,completed});
  Object.assign(d.nodes[0],{visits:n,severe:n-completed,sVictories:clears,zeroSunk:empty});
  Object.assign(d.target,{visits:completed,sVictories:completed,flagshipSunk:completed});
  return result;
}
test('6-3 ASW smoke rechecks pilot gains independently, rejecting lost clears, zero kills or worse route results',()=>{
  for(const [boost,clears,empty,expected] of [[10,10,0,null],[10,100,60,null],[10,100,0,'C'],[0,100,0,null],[32,0,220,'C']]){
    const calls=[];
    const plan=choose('6-3',(id,n,seed)=>{
      calls.push([id,n,seed]);
      if(n===128)return aswRoute(n,id?12:0);
      return id?aswRoute(n,boost,clears,empty):aswRoute(n,0,boost===32?0:100);
    });
    assert.deepEqual(plan,{node:expected});
    assert.deepEqual(calls.map(([id,n])=>[id,n]),[[null,128],['C',128],[null,256],['C',256]]);
    assert.equal(calls[2][2],calls[3][2]);assert.notEqual(calls[0][2],calls[2][2]);
  }
  assert.deepEqual(choose('6-3',(id,n)=>{assert.equal(n,128);return aswRoute(n,id?2:0);}),{node:null});
});
test('ASW review weights each branch rather than using the representative path or averaging node rates',()=>{
  const plan=weight=>choose('6-3',(id,n)=>{
    const costly=aswRoute(n,id?n/16:0,id?0:n/2),quiet=aswRoute(n,id?n/16:0);
    return combineBranches([{probability:weight,result:costly},{probability:1-weight,result:quiet}]);
  });
  assert.deepEqual(plan(.1),{node:'C'});assert.deepEqual(plan(.8),{node:null});
});
test('an incomplete ASW review falls back to the screened surface alternative without caching the choice',()=>{
  for(const failed of [{status:'unknown'},aswRoute(128,40),{...aswRoute(256,40),refinementTimedOut:true}]){
    const plan=choose('6-3',(id,n)=>{
      if(n===256)return id?failed:aswRoute(n);
      const result=aswRoute(n,id==='C'?16:id==='E'?8:0);
      result.diagnostics.nodes.push({id:'E',kind:'battle',visits:64,severe:15});
      return result;
    });
    assert.deepEqual(plan,{node:'E',refinementTimedOut:true});
  }
});
