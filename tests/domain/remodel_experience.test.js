'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {levelExperience,remodelExperience,compareRemodelExperience}=require('../../src/domain/fleet/remodel_experience');
test('ship level thresholds match the published experience table',()=>{
  for(const [level,total] of [[1,0],[20,19000],[50,122500],[51,127500],[60,181500],[70,265000],[80,383000],[90,545500],[98,851500],[99,1000000]])assert.equal(levelExperience(level),total);
  assert.equal(levelExperience(100),null);
});
test('remaining remodel experience uses current total and rejects incomplete or inconsistent data',()=>{
  const master={api_aftershipid:'2',api_afterlv:20},ship={api_lv:10,api_exp:[5000,500,50]};
  assert.deepEqual(remodelExperience(master,ship),{status:'remaining',remaining:14000});
  assert.deepEqual(remodelExperience(master,{...ship,api_lv:20}),{status:'ready',remaining:0});
  assert.deepEqual(remodelExperience({api_aftershipid:'0'},ship),{status:'none'});
  for(const value of [undefined,[],[null],[4400],[5500]])assert.equal(remodelExperience(master,{...ship,api_exp:value}).status,'unknown');
  assert.equal(remodelExperience({api_aftershipid:'2',api_afterlv:100},ship).status,'unknown');
});
test('closest pending remodels come before achieved, unknown and no-remodel ships',()=>{
  const rows=[{id:1,level:20,remodelExperience:{status:'none'}},{id:2,level:10,remodelExperience:{status:'remaining',remaining:500}},
    {id:3,level:90,remodelExperience:{status:'ready',remaining:0}},{id:4,level:30,remodelExperience:{status:'unknown'}},
    {id:5,level:5,remodelExperience:{status:'remaining',remaining:100}}];
  assert.deepEqual(rows.sort(compareRemodelExperience).map(row=>row.id),[5,2,3,4,1]);
  assert.deepEqual(rows.sort((a,b)=>compareRemodelExperience(a,b,true)).map(row=>row.id),[2,5,3,4,1]);
});
