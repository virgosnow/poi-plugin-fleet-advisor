'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {chooseEscortPlan}=require('../../src/recommendation/loadout/gambier_escort');
const plans=require('../../src/domain/routes/route_plans'),land=require('../../src/recommendation/land_base');
const combat=require('../../src/application/combat_assessment'),baseChoice=require('../../src/application/land_base_combat_choice');
const {createRouteCombatAssessor}=require('../../src/application/route_combat_assessments');

test('B170 compares unlocked forward waves and escort outfits by A-or-better per sortie on matched seeds',t=>{
  const original={scheme:{ships:[{id:1}]},route:{}},escort={scheme:{ships:[{id:2}]},route:{}};
  const option={key:'guide:6-4-06'},bases=[{mode:1,targets:['K','N']}],seeds=new Map();
  t.mock.method(plans,'fleetPaths',()=>[['M','K','J','N']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  t.mock.method(baseChoice,'createLandBaseCombatSelector',()=>({proposal})=>({proposal}));
  t.mock.method(combat,'assessCombat',({report,landBases,samples,seed})=>{
    const forward=landBases[0].targets[1]==='J',isEscort=report.scheme===escort.scheme;
    const k=JSON.stringify([forward,isEscort]);if(!seeds.has(k))seeds.set(k,[]);seeds.get(k).push(seed);
    const wins=forward&&isEscort?12:8,visits=forward&&isEscort?24:9;
    return {diagnostics:{journeys:{samples,completed:visits},target:{id:'N',visits,aOrBetter:wins,sVictories:forward?0:7}}};
  });
  const best=chooseEscortPlan({},option,original,escort,bases);
  assert.deepEqual(best.scheme,escort.scheme);assert.deepEqual(best.questPlan.proposal.bases[0].targets,['K','J']);
  assert.equal(best.questPlan.wins/best.questPlan.samples,12/64);
  assert.equal(seeds.size,4);for(const values of seeds.values())assert.deepEqual(values,[...seeds.values()][0]);
  assert.deepEqual(bases[0].targets,['K','N']);
  const locked=chooseEscortPlan({},option,original,escort,[{...bases[0],targetsLocked:true}]);
  assert(locked.questPlan.comparisons.every(c=>c.targets[0][1]==='N'));
});
test('a joint quest winner reaches the workbench with its scored fleet and base targets together',async()=>{
  const scheme={fleet:1,ships:[{id:1}]},proposal={bases:[{mode:1,targets:['K','J']}],warnings:[]};
  const checked={valid:true,scheme,route:{area:'6-4'}},option={key:'guide:6-4-06',row:{scheme,questPlan:{code:'B170',proposal}},chance:{min:1}};
  let ready;
  const assess=createRouteCombatAssessor({merge:()=>scheme.ships,inspect:()=>checked,assess:({landBases})=>{
    assert.deepEqual(landBases,proposal.bases);return {status:'estimated',uncertain:false};}});
  await assess({store:{},slots:[],settings:{},options:[option],landBases:()=>assert.fail('replaced task bases'),
    selectLandBaseCombat:()=>assert.fail('reranked task winner by S'),refineLandBaseEquipment:()=>assert.fail('overwrote task gear'),
    onPrepared:(_o,value)=>{ready=value;}});
  assert.deepEqual(ready?.report?.scheme,scheme);assert.deepEqual(ready?.combat?.landBaseProposal,proposal);
});
