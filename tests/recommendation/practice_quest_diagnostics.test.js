'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {context}=require('../../src/recommendation/context');
const filters=require('../../src/config/recommendation_filters');
const {excludedFleetShips}=require('../../src/recommendation/practice_quest_diagnostics');

test('diagnostics do not claim an alternative or another reason is a fleet-only blocker',()=>{
 const store=fixture(),settings=filters.normalizeGroup('practice');
 store.info.fleets[1].api_ship=[2];store.info.fleets[1].api_mission=[0,0];
 const rule={kind:'count',selector:{kind:'ship',name:store.const.$ships[2].api_name},min:1};
 const inspect=quests=>{const ctx=context(store,{fleet:1,automaticFilters:settings},1);
  return excludedFleetShips(store,quests,ctx,ctx.roster,settings);};
 assert.deepEqual(inspect([{fleet:{anyOf:[rule,{kind:'count',selector:{kind:'ship',name:store.const.$ships[3].api_name},min:1}]}}]),[]);
 assert.deepEqual(inspect([{fleet:{allOf:[rule]}}]),[{id:2,masterId:2,name:store.const.$ships[2].api_name,level:store.info.ships[2].api_lv,fleet:2,
  requirementKey:JSON.stringify([rule.selector,rule.min,null])}]);
 // New snapshot context: mutating a store in place would retain its memoized roster.
 const damaged=structuredClone(store);damaged.info.ships[2].api_cond=20;
 const ctx=context(damaged,{fleet:1,automaticFilters:settings},1);
 assert.deepEqual(excludedFleetShips(damaged,[{fleet:{allOf:[rule]}}],ctx,ctx.roster,settings),[]);
});
