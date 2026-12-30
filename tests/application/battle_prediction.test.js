'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {BattlePrediction,departureAircraft}=require('../../src/application/battle_prediction');
const {Controller}=require('../../src/application/controller');
const plans=require('../../src/domain/routes/route_plans');
const W=require('../../src/ui/workbench/workbench_model');
const fixture=require('../helpers/air_support_fixture');

function reading(path,samples=1024,visits=samples/2,wins=visits/2){
  const id=path.at(-1);
  return {status:'estimated',path,samples,diagnostics:{journeys:{samples,completed:visits,stoppedBeforeTarget:samples-visits},
    target:{id,visits,sVictories:wins,aOrBetter:visits,flagshipSunk:wins},
    nodes:[{id,visits,severe:visits/4,ownFormation:'lineAhead'}]}};
}
function setup(area='6-5',n=6,index=0){
  const input=fixture(),{store}=input,target=area==='1-6'?'N':'boss';
  if(area!=='6-5'){
    const slots=Array.from({length:n},(_,i)=>W.entry(store,6-i));
    if(area==='1-6')slots.forEach(({id},i)=>{store.const.$ships[id].api_stype=i?2:3;});
    input.option=plans.recommendedOptions(area,target)[index];
    input.report=W.inspect(new Controller({getStore:()=>store}),store,slots,{kind:'normal',area,fleet:1,target,phase:'',missionId:1,revision:0});
    input.landBases=null;
  }
  const {option,report}=input;assert(report.valid,report.error);
  store.info.fleets[0].api_ship=report.scheme.ships.map(s=>s.id);
  const paths=plans.fleetPaths(report.route,option),prediction=new BattlePrediction({now:()=>1000});
  input.combat=reading(paths[0]);input.questCodes=['B123'];
  return {input,paths,prediction,take:other=>prediction.take(store,{area,fleet:1,...other})};
}

test('a sortie actually launched damaged cannot calibrate a full-HP forecast',()=>{
  const {input,prediction,take}=setup('1-1',1);
  input.store.info.ships[input.report.scheme.ships[0].id].api_nowhp--;
  assert(prediction.remember(input));
  const {match,forecast}=take();
  assert.equal(match,'manual');assert.equal(forecast.eligible,false);
});

test('prediction history keeps fleet-only departures when the display assumes route support',()=>{
  const {input,paths,prediction,take}=setup('1-1',1);
  input.combat={...reading(paths[0],1024,1024,1024),fleetOnly:input.combat};
  assert(prediction.remember(input));
  const {forecast:f}=take();
  assert.equal(f.arrival,.4);assert.equal(f.bossS,.5);
  assert.equal(input.combat.diagnostics.target.visits,1024);
});

test('only the latest formal displayed forecast is consumed, detached from the cache, draft and account',()=>{
  const {input,prediction,take}=setup('1-1',1);
  input.store.info.basic.api_member_id='not-recorded';
  assert(prediction.remember(input));
  input.combat.diagnostics.target.sVictories=0;input.questCodes[0]='other';
  const {match,forecast:f}=take();
  assert.equal(match,'manual');assert.equal(f.provenance,'manual');assert.equal(f.eligible,true);
  assert.equal(f.routeProbability,.8);assert.deepEqual(f.pathProbabilities,[.8]);
  assert.deepEqual([f.arrival,f.sVictory,f.aOrBetter,f.bossS,f.flagship],[.4,.2,.4,.5,.5]);
  assert.deepEqual(f.questCodes,['B123']);assert.deepEqual(f.targetNodes,['C']);assert.equal(f.applicable,'boss');
  assert.match(f.model,/normal-route-v\d+/);assert.doesNotMatch(JSON.stringify(f),/not-recorded|api_|scheme|diagnostics/);
  assert.equal(take().match,'none');
  for(const combat of [{...input.combat,status:'unknown'},{...input.combat,samples:256},{...input.combat,samples:2048}]){
    prediction.remember(input);assert.equal(prediction.remember({...input,combat}),false);assert.equal(take().match,'none');
  }
  prediction.remember(input);assert.equal(take({at:999}).reason,'expired');
  prediction.remember(input);assert.equal(take({at:1000+15*60*1000+1}).reason,'expired');
  prediction.remember(input);assert.equal(take({area:'1-2'}).reason,'area');assert.equal(take().match,'none');
  prediction.remember(input);prediction.invalidate(1);assert.equal(take().reason,'invalidated');
  prediction.remember(input);prediction.resetSession();assert.equal(take().match,'none');
});

test('mixed 1024/4096 paths weight absolute per-departure mass, then condition on target visits',()=>{
  const {input,paths,prediction,take}=setup('2-2',2,1);
  const probabilities=[.35,.075];assert.deepEqual(paths.map(p=>p.join('')),['CEK','CEFHK']);
  const combat=reading(paths[0]);input.combat=combat;
  combat.diagnostics.branches=paths.map((path,i)=>({path,probability:probabilities[i],weight:probabilities[i]/.425,
    ...reading(path,i?4096:1024,i?4096:512,i?4096:0).diagnostics,formations:[{id:'K',ownFormation:'lineAhead',smoke:{rate:1}}]})).reverse();
  prediction.remember(input);const {forecast:f}=take();assert(f.eligible);
  assert.deepEqual(f.pathProbabilities,probabilities);assert.equal(f.routeProbability,.425);
  assert.equal(f.arrival,.25);assert.equal(f.sVictory,.075);assert.equal(f.aOrBetter,.25);
  assert.equal(f.bossS,.3);assert.equal(f.flagship,.3);
  assert.deepEqual(f.nodes,[{id:'K',arrival:.25,severe:.25,formation:'lineAhead',smoke:true}]);
  combat.diagnostics.branches[0].weight=.5;prediction.remember(input);assert.equal(take().forecast.eligible,false);
  combat.diagnostics.branches.pop();prediction.remember(input);assert.equal(take().forecast.arrival,null);
});

test('unmodeled routes, uncertain forecasts and missing target data cannot become calibration observations',()=>{
  const missing=setup('1-4',2);missing.prediction.remember(missing.input);assert.equal(missing.take().forecast.eligible,false);
  const {input,prediction,take}=setup();
  for(const patch of [{uncertain:true},{refinementTimedOut:true},{diagnostics:{...input.combat.diagnostics,target:null}},
    {diagnostics:{...input.combat.diagnostics,branchUncertain:true}}]){
    prediction.remember({...input,combat:{...input.combat,...patch}});assert.equal(take().forecast.eligible,false);
  }
  delete input.combat.diagnostics.target.aOrBetter;
  prediction.remember(input);const result=take();assert.equal(result.forecast.aOrBetter,null);assert.equal(result.forecast.sVictory,.25);
  const passive=setup('1-6');passive.input.combat.diagnostics.target=null;
  passive.prediction.remember(passive.input);const f=passive.take().forecast;
  assert.deepEqual([f.target,f.arrival,f.sVictory,f.aOrBetter,f.bossS,f.flagship,f.eligible],['N',.5,null,null,null,null,true]);
});

test('exact ordered instances, loadout, condition, supply and base state are rechecked at departure',()=>{
  const {input,prediction,take}=setup(),{store}=input;
  const mutate=(reason,fn)=>{
    const original=structuredClone(store.info);
    assert(prediction.remember(input));fn(store.info,store.info.ships[1],store.info.airbase[0].api_plane_info[0]);
    assert.deepEqual(take(),{match:'changed',forecast:null,reason});store.info=original;
  };
  mutate('fleet',info=>info.fleets[0].api_ship.reverse());
  mutate('equipment',(_,s)=>s.api_slot.reverse());
  mutate('shipState',(_,s)=>s.api_slot_ex=-1);
  mutate('equipment',info=>info.equips[11].api_level++);
  mutate('equipment',info=>info.equips[11].api_alv=2);
  mutate('equipment',info=>info.equips[11].api_slotitem_id=12);
  for(const field of ['api_lv','api_cond','api_nowhp','api_maxhp'])mutate('shipState',(_,s)=>s[field]++);
  for(const field of ['api_fuel','api_bull'])mutate('supply',(_,s)=>s[field]--);
  mutate('aircraft',(_,s)=>s.api_onslot[0]++);
  mutate('landBases',(info,s,plane)=>plane.api_state=2);
  mutate('landBases',(info,s,plane)=>plane.api_count--);
  mutate('landBases',info=>info.equips[110].api_alv--);
  mutate('landBases',info=>info.airbase[0].api_action_kind=2);
  assert(prediction.remember(input));store.airbaseSync.complete=false;assert.equal(take().reason,'landBases');
});

test('manual drafts cannot match equivalent items; a verified application binds exact submitted IDs and pre-apply aircraft',()=>{
  const {input,prediction,take}=setup(),{store,report}=input;
  const appliedScheme=structuredClone(report.scheme);
  store.info.equips[900]={...store.info.equips[11],api_id:900};report.scheme.ships[0].slots[0]=900;
  prediction.remember(input);assert.equal(take().reason,'equipment');
  const verified={...input,applied:true,recommended:true,appliedScheme,aircraft:departureAircraft(store,report.scheme)};
  assert(prediction.remember(verified));const {match,forecast}=take();assert.equal(match,'applied');
  assert.equal(forecast.provenance,'recommendation');assert.deepEqual(forecast.landBases[0],{areaId:6,rid:1,targets:['M','M']});
  assert(prediction.remember(verified));store.info.ships[1].api_slot[0]=900;assert.equal(take().reason,'equipment');
  store.info.ships[1].api_slot[0]=11;store.info.ships[1].api_onslot[0]=1;
  assert.equal(prediction.remember(verified),false);assert.equal(take().reason,'aircraft');
});
