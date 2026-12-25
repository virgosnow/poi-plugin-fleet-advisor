'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {mapProgress,mapOverview}=require('../../../src/application/models/normal_map');
const {currentPhase}=require('../../../src/domain/routes/route_plans');
const {encounterStage}=require('../../../src/domain/combat/encounter_stage');
const {normalSnapshotKeys}=require('../../../src/ui/workbench/state_signature');
function fixture(id){
  const store=require('../../helpers/workbench_fixture')();
  store.info.maps={11:{api_id:11},[id]:{api_id:id,api_gauge_type:1,api_gauge_num:1,api_cleared:1}};
  store.airbaseSync={complete:true};
  return store;
}

test('a synchronized clear with gauge number reset to 1 closes every bar and defaults to the last boss',()=>{
  for(const [area,nodes] of [['7-2','GM'],['7-3','EP'],['7-5','KQT'],['5-6','GNZ']]){
    const store=fixture(Number(area.replace('-',''))),before=structuredClone(store);
    assert.deepEqual(mapProgress(store,area).map(g=>[g.node,g.state,g.remaining,g.isCurrent]),
      [...nodes].map(n=>[n,'complete',0,false]));
    const phase='gauge'+nodes.length;
    assert.equal(currentPhase(area,store),phase);
    const profile=mapOverview(area,'boss',undefined,undefined,store).profile;
    assert.equal(profile.phase,phase);assert.equal(profile.encounterStage,'after');
    assert.deepEqual(profile.targetNodes,[nodes.at(-1)]);
    for(let i=1;i<=nodes.length;i++)assert.equal(encounterStage(store,area,'gauge'+i),'after');
    assert.equal(encounterStage(store,area,'gauge99'),'unknown');
    assert.deepEqual(store,before);
  }
});

test('a historical clear cannot override monthly counters, including zero or a partial pair',()=>{
  const store=fixture(72),row=store.info.maps[72];
  Object.assign(row,{api_required_defeat_count:3,api_defeat_count:0});
  assert.equal(currentPhase('7-2',store),'gauge1');
  assert.deepEqual(mapProgress(store,'7-2').map(g=>[g.state,g.remaining]),[['current',3],['pending',4]]);
  assert.equal(encounterStage(store,'7-2','gauge1'),'before');
  Object.assign(row,{api_gauge_num:2,api_required_defeat_count:4,api_defeat_count:3});
  assert.deepEqual(mapProgress(store,'7-2').map(g=>g.remaining),[0,1]);
  assert.equal(encounterStage(store,'7-2','gauge1'),'priorCleared');
  assert.equal(encounterStage(store,'7-2','gauge2'),'final');
  row.api_defeat_count=4;
  assert.deepEqual(mapProgress(store,'7-2').map(g=>g.remaining),[0,0]);
  for(const patch of [{api_defeat_count:0},{api_required_defeat_count:3},{api_defeat_count:null,api_required_defeat_count:null},
    {api_defeat_count:4,api_required_defeat_count:3},{api_id:73},{api_gauge_num:0},{api_gauge_num:3},
    {api_gauge_type:2},{api_cleared:0}]){
    const s=fixture(72);Object.assign(s.info.maps[72],patch);
    assert.equal(encounterStage(s,'7-2','gauge1'),'unknown',JSON.stringify(patch));
    assert(!mapProgress(s,'7-2').some(g=>g.state==='complete'),JSON.stringify(patch));
  }
});

test('counterless monthly clears require a current mapinfo sync and map identity',()=>{
  for(const id of [15,16,25,35,45,55,56,65,72,73,74,75]){
    const area=String(id).split('').join('-'),store=fixture(id);
    const key=()=>normalSnapshotKeys(store,area).inputs;
    const clear=key();
    assert(mapProgress(store,area).every(g=>g.remaining===0),area);
    store.airbaseSync.complete=false;
    assert.notEqual(key(),clear);
    assert(!mapProgress(store,area).some(g=>g.state==='complete'),area);
    assert.equal(encounterStage(store,area,currentPhase(area,store)),'unknown',area);
    store.airbaseSync.complete=true;delete store.info.maps[11];
    assert(!mapProgress(store,area).some(g=>g.state==='complete'),area);
  }
});
