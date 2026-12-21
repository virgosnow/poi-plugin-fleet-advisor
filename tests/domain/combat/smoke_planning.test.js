'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {hotspots,choose,hasPlan}=require('../../../src/domain/combat/smoke_planning');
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
