'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {initialExpeditionFleet,afterExpeditionDeparture}=require('../../src/ui/workbench/fleet_target_selection');
const fleets=(...states)=>states.map(state=>({api_mission:state===null?null:[state,0]}));
test('expedition defaults to an idle fleet and follows a departure only when one is available',()=>{
  assert.equal(initialExpeditionFleet(fleets(0,1,0,0),2),3);
  assert.equal(initialExpeditionFleet(fleets(0,1,1,1),3),3);
  assert.equal(initialExpeditionFleet(fleets(0,null,0,1),2),3);
  assert.equal(afterExpeditionDeparture(fleets(0,0,0,1),fleets(0,1,0,1),2),3);
  assert.equal(afterExpeditionDeparture(fleets(0,0,1,1),fleets(0,1,1,1),2),2);
  assert.equal(afterExpeditionDeparture(fleets(0,1,0,1),fleets(0,1,0,1),2),2);
  assert.equal(afterExpeditionDeparture(fleets(0,null,0,1),fleets(0,1,0,1),2),2);
});
