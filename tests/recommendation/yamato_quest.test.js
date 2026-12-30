'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {choosePlan,objective}=require('../../src/recommendation/boss_victory');

test('B182 retains different loadouts on the same hulls and ranks matched arrival and conditional S rates',t=>{
  const paths=[['B','F','I','J','M']];
  t.mock.method(plans,'fleetPaths',()=>paths);
  t.mock.method(plans,'optionPlanning',route=>({chance:{min:route.chance}}));
  const candidate=(name,id,chance=1)=>({name,row:{scheme:{fleet:1,ships:[{id:5,slots:[id],ex:-1}]},route:{chance}}});
  const input=[candidate('search',1),candidate('fighter',2),candidate('duplicate',2),candidate('off-route',3,0.5)];
  const checks=new Map();
  const assess=({report,samples,seed})=>{
    const id=report.scheme.ships[0].slots[0];
    assert.notEqual(id,3);
    if(!checks.has(id))checks.set(id,[]);
    checks.get(id).push(seed);
    // Search wins more often after arrival; the fighter wins more sorties.
    const target={id:'M',visits:id===1?12:32,sVictories:id===1?10:12};
    return {diagnostics:{journeys:{samples},target}};
  };
  const goal=objective([{code:'B182',goals:[{kind:'bossWin',map:'6-5',rankMin:'S'}]}],'6-5','','M');
  const winner=choosePlan({}, {},input,undefined,goal,{assess,batches:4});
  assert.equal(winner.scheme,input[0].row.scheme);
  assert.equal(winner.questPlan.wins,40);assert.equal(winner.questPlan.samples,256);
  assert.deepEqual(checks.get(1),checks.get(2));assert.equal(checks.get(2).length,4);
  assert.deepEqual(winner.questPlan.comparisons.map(c=>c.name),['search','fighter','duplicate']);
  assert.equal(choosePlan({}, {},input,undefined,goal,{assess:()=>({}),batches:4}),input[0].row);
});
