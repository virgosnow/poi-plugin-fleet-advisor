'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const P=require('../../../src/domain/routes/route_plans');
const W=require('../../../src/ui/workbench/workbench_model');
const catalog=require('../../../data/normal_route_guides.json');
const witnesses=require('../../fixtures/route_catalog_witnesses.json');
const {guidePolicy}=require('../../../src/recommendation/strategies');
test('reviewed catalog covers all 37 maps, all 43 objectives and two optional unlocks with Chinese names',()=>{
  assert.equal(new Set(Object.keys(catalog.maps).map(k=>k.split(':')[0])).size,37);
  assert.equal(Object.values(catalog.maps).filter(m=>m.target==='boss'||m.target==='N').length,43);
  for(const [key,m] of Object.entries(catalog.maps)){
    const area=key.split(':')[0],options=P.routeOptions(area,m.target,m.phase||undefined).filter(o=>o.recommend!==false&&!o.fallback&&(!o.saury||m.category==='saury'));
    assert.equal(options.length,m.routes.length,key);
    assert.equal(new Set(options.map(o=>o.key)).size,options.length);
    assert.equal(new Set(options.map(o=>o.name)).size,options.length,key);
    assert(options.length>=(['resource','saury'].includes(m.category)?1:2),key);
    for(const r of options){assert.match(r.name,m.category==='saury'?/^[\p{Script=Han}A-Z、·]+$/u:/^[\p{Script=Han}·]+$/u);assert(r.templates?.length);assert(r.fleetRequirement);assert(r.summary);}
    if(m.category==='saury')assert.match(m.fishingSource,/^https:\/\/kankorekore\.2-d\.jp\//);
    const policy=guidePolicy(area,m.target,m.phase||undefined);
    assert(policy,key);assert(policy.templates.length>0);
    assert(m.source.startsWith('https://wikiwiki.jp/'));
  }
});
test('each catalog objective exposes a broadly compatible option built from actual map paths',()=>{
  const {previewForMap}=require('../../../src/domain/routes/sortie_profile');
  for(const [key,entry] of Object.entries(catalog.maps)){
    const area=key.split(':')[0],phase=entry.phase||undefined;
    const options=P.recommendedOptions(area,entry.target,phase),fallback=options.filter(option=>option.fallback);
    // Resource objectives must pass through the resource node and often have
    // multiple retreat points; an unrestricted fallback could miss the reward.
    if(entry.category==='resource'){
      assert.equal(fallback.length,0,key);
      assert(options.every(option=>option.resource&&option.resourceGoal),key);
      continue;
    }
    assert.equal(fallback.length,1,key);
    assert.equal(fallback[0].name,'自适应路线');assert.deepEqual(fallback[0].fleetRequirement,require('../../../data/normal_routes/'+area+'.json').sortieRequirement);
    assert.equal(fallback[0].templates,null);assert.equal(fallback[0].strategy,undefined);
    const actual=previewForMap(area,{target:entry.target,phase}).routePaths.map(path=>path.nodes.join('>'));
    assert(actual.length,key);assert.deepEqual(P.optionPaths(fallback[0]).map(nodes=>nodes.join('>')),actual,key);
  }
});
test('retired detours remain physical and adaptive options, not dedicated Boss guides',()=>{
  for(const [area,phase,path,count] of [
    ['4-3',undefined,'C>D>H>N',3],['5-1',undefined,'B>E>G>J',2],
    ['5-6','gauge2','I>J>K>K2>L>N',2],['7-4',undefined,'C>D>F>J>K>M>P',2]
  ]){
    const all=P.routeOptions(area,'boss',phase),choices=P.recommendedOptions(area,'boss',phase);
    assert.equal(all.find(o=>o.key===path)?.recommend,false,area);
    assert(choices.find(o=>o.fallback).paths.some(nodes=>nodes.join('>')===path),area);
    const guides=choices.filter(o=>!o.fallback&&!o.saury);
    assert.equal(P.groupOptions(guides).length,count,area);
    assert(!guides.some(o=>P.optionPaths(o).length===1&&o.nodes.join('>')===path),area);
    if(area==='4-3')assert(guides.some(o=>P.optionPaths(o).some(nodes=>nodes.join('>')===path)),
      'the same journey remains valid as part of a random branch');
  }
});
test('5-2 named escorts and heavy cruisers keep their own requirements after grouping',()=>{
  const options=P.recommendedOptions('5-2','boss');
  const accepts=(id,types,name)=>{
    const option=options.find(o=>o.id==='5-2-'+id);
    const ships=types.map((stype,i)=>({stype,name:i?'':name}));
    return P.fleetRequirementAssessment({ships},option).eligible;
  };
  assert(!accepts('yubari',[3,7,7,5,6,6],'由良改二'));
  assert(!accepts('shouhou',[7,3,3,3,5,6],'瑞鳳改二'));
  assert(accepts('shouhou',[7,3,3,3,3,3],'祥鳳改'));
  assert(accepts('shouhou',[7,5,6,5,6,5],'祥鳳改'));
  assert(!accepts('shouhou',[7,4,3,3,5,6],'祥鳳改'));
  for(const id of ['heavyt','heavymix'])assert(!accepts(id,[11,18,9,10,5,6]));
});

test('5-1 shortest and heavy presets keep exact hull alternatives and complete ordered journeys',()=>{
  const {guideHull}=require('../../../src/recommendation/strategies');
  const options=P.recommendedOptions('5-1').filter(o=>!o.fallback&&!o.saury);
  const upper=[[...'BCFJ']],lower=[[...'BEGJ'],[...'ADEGJ']];
  assert(!options.some(o=>o.key==='guide:5-1-05'));
  for(const option of options){
    const paths=option.groupKey==='guide:5-1-02'?upper:lower;
    assert.deepEqual(P.optionPaths(option),paths,option.key);
    assert.deepEqual(option.nodes,paths[0]);assert.equal(option.pathLabel,P.pathLabel(paths));
    assert(!option.templates.flat(2).some(t=>t===11||t===18),option.key);
  }
  const verify=(suffix,types,odds,speed='slow')=>{
    const option=options.find(o=>o.id==='5-1-'+suffix);
    const route={area:'5-1',targetNodes:['J'],ships:types.map((stype,i)=>({instanceId:i+1,stype})),
      speed:{status:'observed',fleetSpeed:speed}};
    assert.equal(guideHull(option,route.ships),!!odds,suffix);
    assert.equal(P.fleetRequirementAssessment(route,option).eligible,!!odds,suffix);
    if(!odds)return;
    const planned=P.optionPlanning(route,option);
    assert.deepEqual(planned.branches.map(b=>b.chance.probability),odds,suffix);
    assert.equal(planned.chance.probability,odds.reduce((a,b)=>a+b),suffix);
    if(option.strategy)assert(P.strategyAssessment(route,option).eligible,suffix);
  };
  const bbCl=options.find(o=>o.id==='5-1-upper-bb-cl');
  assert.equal(bbCl.key,'guide:5-1-upper-bb-cl');assert.equal(bbCl.groupKey,'guide:5-1-02');
  assert.deepEqual(bbCl.templates,[[[8,9,10],[8,9,10],[3],[3],[2],[2]]]);
  for(const first of [8,9,10])for(const second of [8,9,10])verify('upper-bb-cl',[first,second,3,3,2,2],[1]);
  verify('upper-bb-cl',[3,2,10,3,8,2],[1]);
  for(const types of [[8,9,3,4,2,2],[8,9,3,3,2,3],[8,11,3,3,2,2],
    [8,9,10,3,2,2],[8,9,3,3,2],[8,9,3,3,2,2,2]])verify('upper-bb-cl',types);
  for(const trio of [[5,5,5],[5,5,6],[5,6,6],[6,6,6]])verify('upper-ca',[...trio,3,2,2],[1]);
  verify('upper-ca',[5,6,4,3,2,2]);
  for(const type of [4,5,6]){
    verify('upper-clt',[4,type,3,2,2,2],[1]);
    verify('heavy-cvl',[7,7,3,type,2,2],[1,0]);
  }
  verify('upper-clt',[6,6,3,2,2,2]);verify('upper-clt',[5,6,3,2,2,2]);
  verify('heavy-cvl',[7,7,3,3,2,2]);verify('heavy-cvl',[7,11,3,6,2,2]);
  for(const battleships of [[9,9,10],[8,9,10],[10,10,10]]){
    verify('heavy-dd',[...battleships,3,2,2],[.75,.25]);
    for(const pair of [[5,5],[5,6],[6,6]]){
      const types=[...battleships,3,...pair];
      verify('heavy-ca',types,[.85,0]);verify('heavy-ca-fast',types,[1,0],'fastPlus');
    }
  }
  verify('heavy-dd',[9,9,7,3,2,2]);verify('heavy-ca',[9,9,10,3,4,6]);
  verify('heavy-ca-fast',[9,9,11,3,5,6],null,'fastPlus');
});
test('5-5 guide templates and hull predicates agree on the reviewed branches, speed and LoS gates',()=>{
  const {guideHull}=require('../../../src/recommendation/strategies');
  const routes=P.recommendedOptions('5-5').filter(o=>!o.fallback&&!o.saury);
  const option=id=>routes.find(o=>o.id==='5-5-'+id);
  const facts=(types,los=80,speed='slow',drums=0)=>({area:'5-5',targetNodes:['S'],
    ships:types.map((stype,i)=>({instanceId:i+1,stype,drumEquipped:i>=6-drums,landingCraftEquipped:false})),
    speed:{status:'observed',fleetSpeed:speed},lineOfSight:{status:'computed',rawScoresByCoefficient:{2:los},thresholdMargin:0}});
  const verify=(id,route,eligible=true)=>{
    const o=option(id);
    assert.equal(guideHull(o,route.ships),eligible,id);
    assert.equal(P.fleetRequirementAssessment(route,o).eligible,eligible,id);
    if(eligible)assert.equal(P.optionPlanning(route,o).chance.probability,1,id);
  };
  for(const types of [[10,9,11,18,6,3],[10,9,8,18,6,6],[9,11,11,18,4,4],[11,18,18,18,3,4]])verify('upper-cruisers',facts(types));
  for(const types of [[10,9,11,18,2,2],[10,9,8,11,18,6],[10,9,11,18,6,13]])verify('upper-cruisers',facts(types),false);
  assert.equal(P.optionPlanning(facts([10,9,11,18,6,3],79),option('upper-cruisers')).chance.probability,.5);
  verify('01',facts([10,9,11,18,2,2]));
  for(const pair of [[5,3],[6,3],[6,6]])verify('surface-center',facts([10,9,...pair,2,2],66));
  const detour=P.routeOptions('5-5').find(o=>o.key==='B>F>D>H>N>M>O>S');
  assert.equal(detour.recommend,false);
  assert(!routes.some(o=>P.optionPaths(o).some(path=>path.join('')==='BFDHNMOS')));
  assert(P.recommendedOptions('5-5').find(o=>o.fallback).paths.some(path=>path.join('')==='BFDHNMOS'));
  for(const capitals of [[10,9,18],[8,11,18]]){
    verify('supply-center',facts([...capitals,22,2,2],66));
    verify('supply-center',facts([...capitals,6,2,2]),false);
    assert.equal(P.optionPlanning(facts([...capitals,6,2,2],66),detour).chance.probability,1);
    const fast=facts([...capitals,6,2,2],0,'fastPlus');
    verify('03',fast);assert(P.strategyAssessment(fast,option('03')).eligible);
    assert(!P.strategyAssessment(facts([...capitals,6,2,2]),option('03')).eligible);
    assert.equal(P.optionPlanning(fast,detour).chance.max,0);
  }
  verify('lower-destroyers',facts([10,9,2,2,2,2],66));
  assert.equal(P.optionPlanning(facts([10,9,2,2,2,2],66,'fastPlus'),option('lower-destroyers')).chance.max,0);
  verify('05',facts([10,10,6,6,2,2],66,'fast',4));
  assert(!P.fleetRequirementAssessment(facts([10,10,6,6,2,2],66,'fast',3),option('05')).eligible);
});
test('6-5 lower heavy route accepts aviation battleships in either battleship slot',()=>{
  const option=P.routeOptions('6-5').find(row=>row.id==='6-5-01');
  const routeFor=types=>({area:'6-5',targetNodes:['M'],ships:types.map(stype=>({stype})),
    lineOfSight:{status:'computed',rawScoresByCoefficient:{3:60},thresholdMargin:0}});
  for(const pair of [[10,9],[9,10],[10,10],[8,9]]){
    const types=[...pair,6,3,2,2],route=routeFor(types);
    assert(option.templates.some(template=>types.every((type,i)=>template[i].includes(type))));
    assert(P.fleetRequirementAssessment(route,option).eligible);
    assert.equal(P.optionPlanning(route,option).chance.probability,1);
  }
  assert(!P.fleetRequirementAssessment(routeFor([10,9,18,18,2,2]),option).eligible);
});
test('6-4 landing route accepts a slow light carrier flagship and still needs the landing ship and escorts',()=>{
  const option=P.routeOptions('6-4').find(o=>o.id==='6-4-06');
  const routeFor=types=>({area:'6-4',targetNodes:['N'],ships:types.map((stype,i)=>({instanceId:i+1,stype})),
    speed:{status:'observed',fleetSpeed:'slow'}});
  for(const types of [[7,8,3,17,2,2],[7,9,3,17,2,2],[7,10,3,17,2,2],[18,10,3,17,2,2]]){
    const route=routeFor(types);
    assert(option.templates.some(template=>types.every((type,i)=>template[i].includes(type))));
    assert(P.fleetRequirementAssessment(route,option).eligible);
    assert.equal(P.optionPlanning(route,option).chance.probability,1);
  }
  for(const types of [[7,9,3,6,2,2],[7,9,18,17,2,2],[7,9,3,17,6,2]]){
    const route=routeFor(types);
    assert(!P.fleetRequirementAssessment(route,option).eligible);
    assert.equal(P.optionPlanning(route,option).chance.max,0);
  }
});
test('6-4 separates landing shortcuts from air raids without requiring a second light cruiser',()=>{
  const options=P.recommendedOptions('6-4').filter(o=>!o.fallback&&o.nodes[0]==='M');
  assert.deepEqual(options.map(o=>o.nodes.join('')),['MKJN','MKJIN']);
  const check=(types,speed='slow')=>{
    const route={area:'6-4',targetNodes:['N'],ships:types.map((stype,i)=>({instanceId:i+1,stype})),
      speed:{status:'observed',fleetSpeed:speed}};
    return options.filter(o=>P.fleetRequirementAssessment(route,o).eligible&&P.optionPlanning(route,o).chance.probability===1)
      .map(o=>o.nodes.join(''));
  };
  for(const types of [[3,10,18,2,2,3],[3,9,11,2,2,6],[3,8,7,2,2,4],[3,11,2,2,2,2],[3,11,5,6,2,2]])
    assert.deepEqual(check(types),['MKJIN']);
  for(const types of [[17,3,2,2,9,11],[17,3,2,2,3,9],[17,3,2,2,7,11]])
    assert.deepEqual(check(types),['MKJN']);
  assert.deepEqual(check([11,18,3,6,2,2],'fast'),['MKJIN']);
  for(const types of [[11,18,3,6,2,2],[11,18,3,10,2,2],[3,10,9,18,2,2],[8,18,4,5,2,2],[3,11,6,5,4,2]])
    assert.deepEqual(check(types),[]);
});
test('6-3 compatible and custom paths preserve mandatory sortie composition',()=>{
  const options=P.routeOptions('6-3').filter(option=>option.fallback||option.recommend===false);
  assert(options.length>1);
  const eligible=(option,types)=>P.fleetRequirementAssessment({ships:types.map(stype=>({stype}))},option).eligible;
  for(const option of options){
    assert(eligible(option,[16,3,2,2,2,2]));
    for(const types of [[16,3,2,2,2,8],[3,2,2,2,2,2],[16,2,2,2,2,2],[16,3,3,3,3,2],[16,16,16,3,2,2],[16,3,3,3,3,3]])
      assert(!eligible(option,types),JSON.stringify(types));
  }
});
for(const w of witnesses)test(`catalog ${w.id} follows actual branch order, preserves hull requirements and renders all possible branches`,()=>{
  const m=catalog.maps[w.catalog],area=w.catalog.split(':')[0];
  const option=P.routeOptions(area,m.target,m.phase||undefined).find(o=>o.id===w.id);
  assert(option,w.id);
  const ships=w.types.map((stype,i)=>({instanceId:i+1,stype,name:w.names[i]||'测试舰'+i,openingTorpedo:[3,4,13,14,16].includes(stype),radarEquipped:i<w.radars,drumEquipped:i<w.drums,landingCraftEquipped:false}));
  const route={area,phase:m.phase||undefined,targetNodes:[w.paths[0].at(-1)],ships,
    speed:{status:'observed',fleetSpeed:w.speed,ships:ships.map(s=>({shipId:s.instanceId,speed:w.speed,status:'observed'}))},
    lineOfSight:{status:'computed',rawScoresByCoefficient:Object.fromEntries([1,2,3,4].map(c=>[c,w.los])),thresholdMargin:0}};
  assert(P.fleetRequirementAssessment(route,option).eligible);
  assert(!P.fleetRequirementAssessment({...route,ships:[]},option).eligible);
  const planning=P.optionPlanning(route,option);
  assert(Math.abs(planning.chance.probability-w.probability)<1e-8,`${w.id}: ${planning.chance.probability} vs ${w.probability}`);
  assert(planning.chance.max>0);
  const live=P.fleetPathOption(route,option);
  assert.deepEqual(P.optionPaths(option),w.paths);
  const displayed=w.displayPaths||w.paths;
  assert.deepEqual(live.displayPaths||P.optionPaths(live),displayed);
  for(const nodes of displayed)assert(P.planningPath(route,nodes).chance.max>0);
  const overview=W.mapOverview(area,m.target,m.phase||undefined,{maxRoutes:20});
  if(!overview.options.some(o=>o.key===option.key))overview.options.push(option);
  const profile=W.selectedMapProfile(overview,option.key,null,route);
  assert.deepEqual(profile.highlightPaths,displayed);
  if(w.displayPaths)assert.deepEqual(W.selectedMapProfile(overview,option.key).highlightPaths,w.paths);
  if(option.strategy)assert(P.strategyAssessment(route,option).eligible);
});
test('all stages expose every curated option without mixing optional unlock targets',()=>{
  for(const area of ['5-6','7-2','7-3','7-5']){
    const phases=Object.keys(require('../../../data/normal_routes/'+area+'.json').bossPhases);
    for(let i=0;i<phases.length;i++){
      const store={info:{maps:{[Number(area.replace('-',''))]:{api_gauge_num:i+1}}}};
      const selected=P.recommendedOptions(area,'boss',undefined,{maxRoutes:5},store);
      for(const phase of phases)assert.equal(selected.filter(r=>r.phase===phase&&!r.fallback).length,
        catalog.maps[area+':'+phase].routes.length);
      assert(selected.every(r=>r.phaseLabel&&!r.name.includes('阶段')));
    }
  }
});
test('report corrections are executable requirements instead of label-only promises',()=>{
  const pick=(area,id,phase)=>P.routeOptions(area,'boss',phase).find(o=>o.id===id);
  const g1=pick('7-3','7-3-02','gauge1');assert.match(JSON.stringify(g1.fleetRequirement),/羽黒/);assert(!JSON.stringify(g1.fleetRequirement).includes('神風'));
  const g2=pick('7-3','7-3-06','gauge2');assert(g2.templates[0].some(t=>t.includes(3)&&t.includes(4)&&t.includes(16)));
  const heavy=pick('5-6','5-6-heavy-fast','gauge3');assert.equal(heavy.strategy.minimumSpeed,'fastPlus');
  const torpedo=pick('1-4','1-4-05');assert.match(JSON.stringify(torpedo.fleetRequirement),/openingTorpedoCarriers/);
  assert.equal(P.optionPaths(torpedo).map(p=>p.join('')).sort().join('/'),'ADEHL/BDEHL');
});
