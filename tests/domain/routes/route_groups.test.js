'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../../../src/domain/routes/route_plans');
const {maps}=require('../../../data/normal_route_guides.json');
const witnesses=require('../../fixtures/route_catalog_witnesses.json');

const journeys=option=>P.optionPaths(option).map(path=>path.join('>')).sort();
const strategy=({strategy:s})=>s&&[s.minimumSpeed,s.radarCarriers||0,s.requireFixedArrival!==false];
const ids=groups=>groups.map(group=>group.map(option=>option.id));
const guides=(area,phase)=>P.recommendedOptions(area,'boss',phase).filter(o=>!o.fallback&&!o.saury);

test('reviewed groups preserve every original guide, complete journey set, strategy and individual hull constraint',()=>{
  const scopes=new Set(),speedPair=['guide:5-1-heavy-ca','guide:5-1-heavy-ca-fast'];let main=0,sets=0;
  for(const [scope,entry] of Object.entries(maps)){
    const area=scope.split(':')[0],args=[area,entry.target,entry.phase||undefined];
    const options=P.routeOptions(...args),recommended=P.recommendedOptions(...args);
    assert.deepEqual(recommended,options.filter(o=>o.recommend!==false),scope);
    const rows=recommended.filter(o=>!o.fallback&&!o.saury);
    assert.deepEqual(rows.map(o=>o.key),entry.routes.map(o=>o.key),scope);
    for(const [i,option] of rows.entries()){
      const original=entry.routes[i];
      for(const field of ['id','name','templates','fleetRequirement','strategy','groupKey'])
        assert.deepEqual(option[field],original[field],`${option.key} ${field}`);
      assert.deepEqual(journeys(option),journeys(original),option.key);
    }
    const primary=entry.target==='boss'||area==='1-6'&&entry.target==='N';
    if(primary){main+=rows.length;sets+=new Set(rows.map(o=>journeys(o).join('/'))).size;}
    for(const group of P.groupOptions(options)){
      const [first]=group;
      if(group.length===1){assert(!Object.hasOwn(first,'groupKey'),first.key);continue;}
      assert(primary,scope);assert.match(first.key,/^guide:/);
      assert(!scopes.has(first.key),first.key);scopes.add(first.key);
      for(const o of group){
        assert.equal(o.groupKey,first.key,o.key);
        assert.equal(o.basis,'guide');assert(!o.saury&&!o.fallback);
        assert.equal(o.phase,entry.phase||undefined,o.key);
        assert.deepEqual(journeys(o),journeys(first),o.key);
        if(o.key===speedPair[1]){
          const ordinary=group.find(row=>row.key===speedPair[0]);
          assert.equal(ordinary.strategy,undefined);
          assert.deepEqual(o.strategy,{minimumSpeed:'fastPlus',requireFixedArrival:true});
          assert.deepEqual(o.templates,ordinary.templates);
          assert.deepEqual(o.fleetRequirement,ordinary.fleetRequirement);
        }else if(o.id==='5-5-03')assert.deepEqual(strategy(o),['fastPlus',0,true]);
        else if(o.groupKey==='guide:5-2-02')
          assert.deepEqual(strategy(o),['5-2-02','5-2-01'].includes(o.id)?['fast',0,true]:undefined,o.key);
        else assert.deepEqual(strategy(o),strategy(first),o.key);
        // 7-5's old CA and CAV keys now describe the same grouped preset.
        const cruiserKeys=['guide:7-5-02','guide:7-5-01'];
        const sample=witnesses.find(w=>w.catalog===scope&&w.id===o.id);
        const ships=sample.types.map((stype,i)=>({stype,name:sample.names[i],drumEquipped:i<sample.drums}));
        const matches=group.filter(row=>P.fleetRequirementAssessment({ships},row).eligible).map(row=>row.key);
        assert.deepEqual(matches,speedPair.includes(o.key)?speedPair:cruiserKeys.includes(o.key)?cruiserKeys:[o.key],o.key);
      }
    }
  }
  assert.deepEqual([main,sets],[206,104]);
});

test('first appearance orders groups and their original members, even with non-adjacent or filtered keys',()=>{
  const rows=guides('2-3'),groups=P.groupOptions(rows);
  assert.deepEqual(ids(groups),[['2-3-01','2-3-02'],['2-3-03','2-3-06'],['2-3-submarines']]);
  assert.equal(groups[0][1],rows[2]);assert.equal(groups[1][0],rows[1]);
  assert.deepEqual(P.groupOptions([rows[3],rows[4],rows[1]]),[[rows[3],rows[1]],[rows[4]]]);
  assert.deepEqual(P.groupOptions([rows[2]]),[[rows[2]]]);assert.deepEqual(P.groupOptions([]),[]);
  // The same five journeys do not imply the same odds at J for three and four destroyers.
  for(const [i,probability] of [1,.9944875].entries()){
    const option=groups[1][i],ships=option.templates[0].map(([stype])=>({stype}));
    const actual=P.optionPlanning({area:'2-3',ships,targetNodes:['N']},option).chance.probability;
    assert(Math.abs(actual-probability)<1e-9,option.key);
  }
});

test('only reviewed play styles share a group, not a path label, a special ship or an overlapping branch',()=>{
  const grouped=(area,phase)=>ids(P.groupOptions(guides(area,phase)).filter(group=>group.length>1));
  assert.deepEqual(grouped('4-1'),[['4-1-01','4-1-02'],['4-1-04','4-1-07']]);
  assert.deepEqual(ids(P.groupOptions(guides('5-1'))),[
    ['5-1-02','5-1-01','5-1-upper-bb-cl','5-1-04','5-1-upper-ca','5-1-upper-clt'],
    ['5-1-heavy-dd','5-1-heavy-ca','5-1-heavy-ca-fast','5-1-heavy-cvl']
  ]);
  assert.deepEqual(grouped('6-3'),[['6-3-01','6-3-training'],['6-3-03','6-3-04','6-3-cruisers']]);
  assert.deepEqual(grouped('4-4'),[['4-4-01','4-4-04'],['4-4-05','4-4-light-carriers']]);
  assert.deepEqual(grouped('3-2'),[['3-2-01','3-2-04']]);
  assert.deepEqual(ids(P.groupOptions(guides('5-2'))),[
    ['5-2-02','5-2-03','5-2-01','5-2-yubari','5-2-shouhou'],
    ['5-2-heavyt','5-2-heavymix']
  ]);
  assert.deepEqual(grouped('6-1'),[['6-1-06','6-1-05']]);
  assert.deepEqual(grouped('5-5'),[['5-5-surface-center','5-5-supply-center','5-5-03'],['5-5-lower-destroyers','5-5-05']]);
  for(const area of ['1-1','2-2','4-5','6-4','7-3'])assert.deepEqual(grouped(area),[],area);
  assert.deepEqual(grouped('5-6'),[['5-6-01','5-6-02'],['5-6-air-cruiser','5-6-08','5-6-09'],['5-6-14','5-6-15']]);
  assert.deepEqual(grouped('6-5'),[['6-5-01','6-5-02'],['6-5-06','6-5-upper-dual']]);
  assert.deepEqual(grouped('7-5','gauge1'),[['7-5-02','7-5-01'],['7-5-upper-twins','7-5-upper-clt']]);
  assert.deepEqual(grouped('7-5','gauge2'),[['7-5-ground-cruiser','7-5-11'],['7-5-12','7-5-13']]);
  assert.deepEqual(grouped('7-5','gauge3'),[['7-5-16','7-5-battle-cruiser'],['7-5-light-clt','7-5-light-mixed']]);
});

test('5-6 gauge two adds a strike loadout to its existing double carrier guide only',()=>{
  const guides=P.recommendedOptions('5-6','boss','gauge2');
  const presets=guides.filter(o=>o.loadoutPresets?.includes('carrier-strike'));
  assert.deepEqual(presets.map(o=>o.key),['guide:5-6-air-cruiser']);
  assert.deepEqual(presets[0].nodes,['I','J','K','L','N']);
  assert.equal(presets[0].strategy.minimumSpeed,'fast');
  assert.equal(presets[0].strategy.requireFixedArrival,true);
  for(const phase of ['gauge1','gauge3'])
    assert(!P.recommendedOptions('5-6','boss',phase).some(o=>o.loadoutPresets));
});

test('phase, objective and fishing scopes stay isolated even if a group key is reused',()=>{
  const [base,variant]=P.groupOptions(guides('1-4'))[0];
  const extras=[{phase:'gauge2'},{target:'A'},{resource:true},{training:true},{saury:true},{fallback:true}]
    .map(flags=>({...variant,...flags}));
  assert.deepEqual(P.groupOptions([base,...extras,variant]),[[base,variant],...extras.map(o=>[o])]);
  // An explicit node can reuse its Boss phase's guide rows without sharing the Boss group.
  const node=P.routeOptions('7-5','Q','gauge2');
  assert(node.some(o=>o.key==='guide:7-5-12'));assert(node.every(o=>!Object.hasOwn(o,'groupKey')));
  const {farmingGuides}=require('../../../src/domain/routes/saury'),original=farmingGuides['1-4'];
  try{
    farmingGuides['1-4']=base.key;
    const rows=P.recommendedOptions('1-4'),fishing=rows.find(o=>o.saury);
    assert.equal(fishing.baseKey,base.key);assert(!Object.hasOwn(fishing,'groupKey'));
    assert.equal(rows.find(o=>o.key===base.key).groupKey,base.key);
  }finally{farmingGuides['1-4']=original;}
});
