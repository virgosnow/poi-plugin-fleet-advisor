'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {assessVictorySeeds}=require('../../src/application/combat_assessment');
const {runVictoryBatch}=require('../../src/recommendation/boss_victory');
const air=require('../../src/domain/combat/combat_air_asw');
const fixture=require('../helpers/air_support_fixture');

test('score-only pilots keep identical battle outcomes without suppressing later full diagnostics',()=>{
  const input={...fixture(),samples:64,timeBudgetMs:5000},prefix=new Map(),seeds=[17,24];
  const pilots=assessVictorySeeds(input,seeds,{prefix,collectHitSources:false});
  const results=assessVictorySeeds(input,seeds,{prefix});
  for(const [i,row] of results.entries()){
    assert.equal(row.status,'estimated');
    assert(row.diagnostics.nodes.some(n=>n.hitSources?.byPhase));
    const expected=structuredClone(row.diagnostics);
    for(const node of expected.nodes)delete node.hitSources;
    assert.deepEqual(pilots[i].diagnostics,expected);
    assert.deepEqual(pilots[i].balance,row.balance);
  }
});

test('single-path dispatches share enemy readings, not waves or observations',t=>{
  const input={...fixture(),samples:64,timeBudgetMs:5000},shared={},prefix=new Map();
  const changed={...input,landBases:structuredClone(input.landBases)};
  changed.landBases[0].targets=['I','I'];
  const spy=t.mock.method(air,'deriveEnemyAir');
  const read=(request,options)=>assessVictorySeeds(request,[14,231],options).map(({elapsedMs,...row})=>{
    assert.equal(row.status,'estimated');assert.equal(row.samples,64);return row;
  });
  const first=read(input,{shared,prefix}),calls=spy.mock.callCount();
  assert(calls>0);
  first[0].path.pop();first[0].threats.target=null;
  const next=read(changed,{shared,prefix});
  assert.equal(spy.mock.callCount(),calls);
  assert.notDeepEqual(first[0].diagnostics,next[0].diagnostics);
  assert.deepEqual(next,read(changed));
  for(const request of [{...changed,option:{...changed.option}},
    {...changed,report:{...changed.report}},{...changed,store:structuredClone(changed.store)}]){
    spy.mock.resetCalls();
    const rows=read(request,{shared});
    assert(spy.mock.callCount()>0);
    assert.deepEqual(rows,read(request));
  }
});

test('the serial batch reuses inputs only inside one inspected report',t=>{
  const {store,option,report,landBases}=fixture(),basis={paths:[option.nodes],probability:1};
  const other=structuredClone(landBases);other[0].targets=['I','I'];
  const inputs=[landBases,other].map(landBases=>({report,basis,landBases}));
  const spy=t.mock.method(air,'deriveEnemyAir');
  function run(items){
    spy.mock.resetCalls();
    const rows=runVictoryBatch(store,{inputs,items,option,goal:{rank:'S',destination:'M'}});
    assert(rows.every(Boolean));return {rows,calls:spy.mock.callCount()};
  }
  const first=run([[0,14]]),second=run([[1,14]]),pair=run([[0,14],[1,14]]);
  assert.deepEqual(pair.rows,first.rows.concat(second.rows));
  assert(pair.calls>0&&pair.calls<first.calls+second.calls);
  inputs[1].report={...report};
  assert.equal(run([[0,14],[1,14]]).calls,first.calls+second.calls);
});
