'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const {choosePlan,objective}=require('../../src/recommendation/boss_victory');
const {mixedBossFits}=require('../../src/recommendation/loadout/mixed_boss_fits');
const {chooseMembers,searchGroups}=require('../../src/recommendation/route_groups');
const {questRequirements,createQuestChecker}=require('../../src/recommendation/quest_constraints');
const {reading}=require('../../src/domain/combat/asw_combat');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {evaluateSearchRoute}=require('../../src/domain/routes/normal_routes');
const {recommendNormalFleet,recommendNormalEquipment}=require('../../src/recommendation/normal');

function setup(){
  const {store}=require('../helpers/air_support_fixture')();
  store.info.maps={55:{api_id:55,api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:2}};
  store.info.basic.api_level=112;
  store.const.$equips[1998]={api_id:1998,api_name:'水上レーダ― Mark.I',api_type:[0,0,12,11],api_baku:0,api_raig:0,api_tyku:0};
  const types=[11,9,18,11,4,4],ships=[];
  function gear(id,type,name,stats={}){
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],api_name:name,api_houg:0,api_raig:0,api_tyku:0,api_baku:0,api_tais:0,api_saku:0,...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:0};return id;
  }
  types.forEach((type,i)=>{
    const id=i+1,ship=store.info.ships[id],carrier=[11,18].includes(type);
    const slots=carrier?[gear(id*10+1,6,'烈風',{api_tyku:11}),gear(id*10+2,7,'彗星',{api_baku:10,api_saku:6}),gear(id*10+3,8,'流星改',{api_raig:13,api_saku:8})]:
      [1,2].map(k=>gear(id*10+k,type===4?2:3,'主砲',{api_houg:9})).concat(type===4?gear(id*10+3,22,'甲標的 甲型',{api_raig:12}):gear(id*10+3,12,'電探',{api_saku:10}));
    const planes=carrier?[20,30,15]:[0,0,0];
    Object.assign(store.const.$ships[id],{api_stype:type,api_maxeq:planes,api_ctype:700+id,api_saku:[100,100]});
    Object.assign(ship,{api_slot:slots,api_onslot:planes,api_taisen:[type===4?79:0,90],api_sakuteki:[110,110],api_kyouka:[0,0,0,0,0]});
    store.const.$shipTypes[type]={api_equip_type:Object.fromEntries((carrier?[6,7,8]:type===4?[2,14,15,22]:[3,12]).map(t=>[t,1]))};
    ships.push({id,slots,ex:-1});
  });
  for(const id of [7,8])delete store.info.ships[id];
  gear(301,14,'四式水中聴音機',{api_tais:12});gear(302,15,'三式爆雷投射機 集中配備',{api_tais:12});
  const option=plans.recommendedOptions('5-5').find(o=>o.key==='guide:5-5-upper-cruisers');
  const scheme={fleet:1,ships},quests=questRequirements(['By10']),goal=objective(quests,'5-5',null,'S');
  const profile=previewForMap('5-5',{paths:[option.nodes],encounterStage:'before'});
  const fit=scheme=>({scheme,profile,route:evaluateSearchRoute(store,{scheme,fleet:1,area:'5-5',target:'boss'}),
    scores:{openingTorpedoCount:2,openingAswCount:scheme.ships.filter(s=>reading(store,s).opening).length}});
  return {store,scheme,fit,option,goal,quests};
}

test('By10 keeps carrier flagship, both midget subs and a surface loadout while testing real escort packages',()=>{
  const {store,scheme,fit,option,goal,quests}=setup(),row=fit(scheme),before=structuredClone(scheme);
  assert.equal(goal.rank,'S');assert.equal(row.scores.openingAswCount,0);
  const run=heldSlots=>mixedBossFits(store,[{row}],availableEquipment(store),{heldSlots},option,goal,
    ({name,scheme})=>({name,row:fit(scheme)}));
  const options=run([]);assert.equal(options.length,2);
  for(const {name,row:trial} of options){
    assert.equal(name,'boss-asw');assert(createQuestChecker(store,quests)(trial.scheme));
    assert.equal(trial.scores.openingAswCount,1);assert.equal(trial.route.probability,1);
    assert.deepEqual(trial.scheme.ships.slice(4).map(h=>h.slots[2]),[53,63]);
  }
  assert.deepEqual(run([5,6].map(id=>({id,keep:{0:true}}))),[]);
  assert.deepEqual(scheme,before);
});

test('By10 one-click and fixed refits keep the carrier, held air slots, both openers and fixed routing',()=>{
  const {store,scheme,option,quests}=setup();
  const args={area:'5-5',target:'boss',routeKey:option.key,fleet:1,questCodes:['By10'],
    heldSlots:scheme.ships.map(h=>({...h,pin:true,keep:h.id<5?{0:true,1:true,2:true}:{2:true}})),
    fixedShipIds:scheme.ships.map(h=>h.id)};
  const [row]=recommendNormalFleet(store,args).recommendations;
  assert.equal(row.questPlan.code,'By10');assert.equal(row.questPlan.rank,'S');
  assert.equal(row.pathChance.probability,1);
  const adjusted=recommendNormalEquipment(store,{...args,scheme,refitQuestCodes:args.questCodes});
  for(const plan of [row.scheme,adjusted.scheme]){
    assert(createQuestChecker(store,quests)(plan));
    assert.deepEqual(plan.ships.map(h=>h.id),args.fixedShipIds);
    assert.deepEqual(plan.ships.slice(0,4).map(h=>h.slots),scheme.ships.slice(0,4).map(h=>h.slots));
    assert.deepEqual(plan.ships.slice(4).map(h=>h.slots[2]),[53,63]);
    assert(plan.ships.slice(4).some(h=>reading(store,h).opening));
  }
});

test('a mixed Boss escort gets the complete matched comparison even if its pilot lost',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['S']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const candidates=Array.from({length:7},(_,i)=>({name:i===6?'boss-asw':'fit'+i,
    row:{scheme:{fleet:1,ships:[{id:1,slots:[i+1],ex:-1}]},route:{probability:1}}}));
  const seeds=new Map();
  const assess=({report,seed,samples})=>{
    const id=report.scheme.ships[0].slots[0];
    if(!seeds.has(id))seeds.set(id,[]);const calls=seeds.get(id);calls.push(seed);
    const wins=id===7?(calls.length<=8?1:45):30-id;
    return {diagnostics:{journeys:{samples},target:{id:'S',visits:55,sVictories:wins}}};
  };
  const result=choosePlan({}, {},candidates,null,{rank:'S',destination:'S'},{assess,batches:64,pilotBatches:8}).questPlan;
  assert.equal(result.name,'boss-asw');assert.equal(result.samples,4096);assert.deepEqual(seeds.get(7),seeds.get(1));
});

test('an outfitted escort can rescue a guide in the matched group pilot, but not override a preferred guide',t=>{
  const opts=[1,2].map(id=>({id,key:String(id),groupKey:'same',nodes:['S']}));
  t.mock.method(plans,'fleetRequirementAssessment',(route,option)=>({eligible:route.id===option.id}));
  t.mock.method(plans,'fleetPaths',()=>[['S']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const rows=opts.map(({id})=>({route:{id,probability:1},scheme:{ships:[{id,slots:[id],ex:-1}]}}));
  const callback=row=>row===rows[1]?{...row,scheme:{ships:[{id:2,slots:[3],ex:-1}]}}:null;
  const run=preferred=>chooseMembers({},searchGroups(opts,preferred)[0],rows,()=>true,{area:'7-4'},{rank:'S',destination:'S'},callback);
  const probe=run(),batch=probe.next().value;
  assert.equal(batch.inputs.length,3);assert.equal(batch.inputs[2].report.scheme.ships[0].id,2);
  assert.deepEqual(probe.next(batch.items.map(([i])=>({wins:[10,1,20][i],arrivals:45}))).value,[opts[1]]);
  assert.deepEqual(run('1').next().value,[opts[0]]);
});
