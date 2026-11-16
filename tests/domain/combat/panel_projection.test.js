'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {projectPanel}=require('../../../src/domain/combat/panel_projection');
const item=value=>({master:{api_houg:value}});
test('panel projection removes worn bonuses before applying the complete planned outfit',()=>{
  const input={observed:30,worn:[item(4)],fitted:[item(2),item(3)],field:'api_houg',oldBonus:6,newBonus:2};
  assert.deepEqual(projectPanel(input),{value:27,hull:20,known:true});
  assert.deepEqual(projectPanel({...input,observed:27,worn:input.fitted,fitted:input.worn,oldBonus:2,newBonus:6}),
    {value:30,hull:20,known:true});
});
test('unknown bonuses preserve ranking approximation but fail closed for expedition requirements',()=>{
  const input={observed:30,worn:[item(4)],fitted:[item(3)],field:'api_houg',bonusKnown:false,oldBonus:6,newBonus:2};
  assert.deepEqual(projectPanel(input),{value:29,hull:26,known:false});
  assert.deepEqual(projectPanel({...input,requireKnownBonus:true}),{value:null,hull:null,known:false});
  assert.equal(projectPanel({...input,bonusKnown:true,oldBonus:40,requireNonnegativeHull:true}).value,null);
  assert.equal(projectPanel({...input,worn:[{master:null}]}).value,null);
});
