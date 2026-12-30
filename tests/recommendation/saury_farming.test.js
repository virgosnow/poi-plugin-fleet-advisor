'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const policy=require('../../src/recommendation/saury_farming');
const saury=require('../../src/domain/routes/saury');
const {recommendedOptions}=require('../../src/domain/routes/route_plans');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {listOverviewQuests}=require('../../src/domain/quests/quest_overview');

test('fishing routes cover the curated popular maps and reuse their reviewed paths',()=>{
  const selected=['1-5','1-4','3-3'];
  assert.deepEqual(Object.keys(saury.farmingGuides),selected);
  for(const area of selected){
    const options=recommendedOptions(area),fish=options.filter(policy.applies);assert.equal(fish.length,1,area);
    for(const option of fish){const base=options.find(row=>row.key===option.baseKey);assert(base);
      assert.deepEqual(option.paths||[option.nodes],base.paths||[base.nodes]);
      assert((option.paths||[option.nodes]).some(path=>path.some(node=>saury.nodes[area].includes(node))));}
  }
  for(const area of ['1-1','1-2','1-3','1-6','2-2','3-1','3-4','6-1','3-2','3-5','6-5','7-4']){
    const target=area==='1-6'?'N':'boss';
    assert.equal(recommendedOptions(area,target).filter(policy.applies).length,0,area);
  }
});
test('inventory ranges use only synced item data and never imply a fixed drop',()=>{
  const route=recommendedOptions('3-3').find(row=>row.key==='guide:3-3-01-saury');
  const store={info:{useitems:{123:{api_count:98}}},const:{$useitems:{123:{api_name:'秋刀魚'}}}};
  assert.deepEqual(saury.estimate(store,route),{current:98,opportunities:2,maximum:99,uncertain:true,source:'2026-11-30'});
  store.info.useitems={};assert.equal(saury.inventory(store),0);
  delete store.info.useitems;assert.equal(saury.inventory(store),null);
  assert.equal(saury.estimate(store,route).maximum,null);
  store.info.useitems={123:{api_count:2}};store.const.$useitems={};assert.equal(saury.inventory(store),null);
});
test('3-3 fishing admits both escort roles on the fixed G/M path; the ordinary guide still requires a CLT',()=>{
  const plans=require('../../src/domain/routes/route_plans');
  const options=recommendedOptions('3-3'),fishing=options.find(policy.northernFishing);
  const ordinary=options.find(row=>row.key===fishing.baseKey);
  assert.deepEqual(fishing.nodes,['A','C','G','M']);
  for(const escort of [4,16,6]){
    const route={ships:[11,7,3,escort,2,2].map(stype=>({stype}))};
    assert.equal(plans.fleetRequirementAssessment(route,fishing).eligible,escort!==6);
    assert.equal(plans.fleetRequirementAssessment(route,ordinary).eligible,escort===4);
  }
  assert.deepEqual(fishing.templates.map(template=>template[3]),[[4],[16]]);
});
test('3-3 can give either or both destroyers an active sonar while preserving the last gun and held slots',()=>{
  const store=fixture();
  for(const type of [2,3])store.const.$shipTypes[type]={api_equip_type:{1:1,14:1}};
  for(const [id,type,name] of [[201,1,'小口径主砲'],[202,14,'三式水中探信儀']])
    store.const.$equips[id]={api_id:id,api_type:[0,0,type,type],api_name:name};
  for(let id=1;id<=8;id++)store.info.equips[id]={api_id:id,api_slotitem_id:id<=6?201:202};
  const scheme={fleet:1,ships:[{id:1,slots:[1,2],ex:-1},{id:2,slots:[3,4],ex:-1},{id:3,slots:[5,6],ex:-1}]};
  const inventory=availableEquipment(store),holds=[{id:2,keep:{0:true}}];
  const variants=policy.variants(store,scheme,inventory,holds,24,'3-3');
  const seen=new Set();
  for(const trial of variants){
    const [cl,first,second]=trial.ships;
    assert.deepEqual(cl.slots,[1,2]);assert.equal(first.slots[0],3);
    const counts=[first,second].map(entry=>entry.slots.filter(id=>id>=7).length);
    assert(counts.every(n=>n<=1));seen.add(counts.join(','));
    const ids=trial.ships.flatMap(entry=>entry.slots);
    assert.equal(new Set(ids).size,ids.length);
  }
  assert.deepEqual([...seen].sort(),['0,1','1,0','1,1']);
  assert.equal(policy.variants(store,scheme,inventory,holds,24,'1-4').length,0);
});
test('one-click 3-3 compares both fitted escort families and ranks their G and M outcomes',t=>{
  const store=fixture(),types=[11,7,3,4,16,2,2,2];
  for(const [index,type] of types.entries()){
    const id=index+1;
    Object.assign(store.const.$ships[id],{api_stype:type,api_ctype:100+id,api_aftershipid:'0',api_maxeq:[8,4]});
    Object.assign(store.info.ships[id],{api_onslot:[8,4],api_nowhp:40,api_maxhp:40});
    store.const.$shipTypes[type]={api_equip_type:type===2?{1:1,14:1}:{1:1}};
  }
  for(const [type,name] of [[1,'小口径主砲'],[14,'三式水中探信儀']]){
    store.const.$equips[type]={api_id:type,api_type:[0,0,type,type],api_name:name,api_houg:type===1?4:0};
    for(let i=0;i<14;i++){const id=type*100+i;store.info.equips[id]={api_id:id,api_slotitem_id:type};}
  }
  const compared=new Set();
  t.mock.method(require('../../src/domain/combat/route_estimate'),'evaluateRoute',(state,scheme,profile,options)=>{
    assert.deepEqual(profile.routePaths.map(path=>path.nodes),[['A','C','G','M']]);
    assert.equal(options.recordNodeVictories,true);
    const tender=scheme.ships.some(row=>types[row.id-1]===16);
    const withSonar=scheme.ships.some(row=>row.slots.some(id=>state.info.equips[id]?.api_slotitem_id===14));
    if(withSonar)compared.add(tender?'AV':'CLT');
    return {status:'estimated',diagnostics:{journeys:{samples:32,completed:30},nodes:[
      {id:'G',visits:32,sVictories:tender?30:10,aOrBetter:31},{id:'M',visits:30,sVictories:tender?28:9,aOrBetter:29}]}};
  });
  const result=require('../../src/recommendation/normal').recommendNormalFleet(store,
    {fleet:1,area:'3-3',routeKey:'guide:3-3-01-saury'}).recommendations[0];
  assert.deepEqual([...compared].sort(),['AV','CLT']);
  assert.deepEqual(result.fishingComparison.map(row=>row.escort),[16,4]);
  assert.equal(result.pathChance.min,1);
  assert(result.scheme.ships.some(row=>types[row.id-1]===16));
});
test('retired 3-2 destinations retain their fishing records without offering a special route',()=>{
  const picker=require('../../src/ui/components/route_picker');
  for(const target of ['boss','J','K'])assert(picker.pickerOptions('3-2',target,recommendedOptions('3-2',target)).every(option=>!option.saury));
  assert.deepEqual(saury.nodes['3-2'],['J','K','L']);
});
test('the inactive season rejects a fishing request before fleet generation',()=>{
  const {recommendNormalFleet,recommendNormalEquipment}=require('../../src/recommendation/normal');
  for(const run of [recommendNormalFleet,recommendNormalEquipment])
    assert.throws(()=>run(fixture(),{area:'1-4',routeKey:'guide:1-4-light-saury',includeSaury:false}),/秋刀鱼活动已关闭/);
});
test('ordinary and fishing requests dispatch disjoint worker batches even with the season enabled',async()=>{
  const {recommendNormalFleetParallel}=require('../../src/recommendation/normal');
  const fishing='guide:1-4-light-saury';
  for(const args of [{includeSaury:false},{includeSaury:true},{includeSaury:true,routeKey:fishing}]){
    const store=fixture(),searched=new Set();
    const result=await recommendNormalFleetParallel(store,{area:'1-4',...args},(batch,local)=>{
      for(const row of batch.routes||batch.options?.routes||[])searched.add(row.key);
      if(args.routeKey&&['seeds','combat'].includes(batch.kind))for(const ids of batch.items){
        const types=ids.map(id=>store.const.$ships[store.info.ships[id].api_ship_id].api_stype);
        assert.deepEqual(types.sort(),[2,2,2,2,3],'only the fishing hull composition reaches fitting');
      }
      return local();
    });
    if(args.routeKey)assert.deepEqual([...searched],[fishing]);
    else {assert(searched.has('guide:1-4-light'));assert(!searched.has(fishing));}
    assert(result.routeResults.every(row=>!!row.saury===!!args.routeKey));
  }
});
test('route summary distinguishes known inventory from a missing synchronization',()=>{
  const render=require('../../src/ui/components/saury_route_summary');
  const h=(type,props,...children)=>({type,props:props||{},children});
  const option=recommendedOptions('3-3').find(row=>row.key==='guide:3-3-01-saury');
  const store={info:{useitems:{68:{api_count:7}}},const:{$useitems:{68:{api_name:'秋刀魚'}}}};
  const view=render(h,{store,option});assert.equal(view.props.role,'status');
  assert.match(JSON.stringify(view),/7～9/);delete store.info.useitems;
  assert.match(JSON.stringify(render(h,{store,option})),/未同步/);
  assert.equal(render(h,{store,option:{}}),null);
});
test('fishing gear uses active sonar, respects holds and never duplicates owned items',()=>{
  const store=fixture();store.const.$shipTypes[3]={api_equip_type:{1:1,14:1,29:1,39:1}};
  const add=(id,n,t)=>{store.const.$equips[id]={api_id:id,api_name:n,api_type:[0,0,t,t]};store.info.equips[id]={api_id:id,api_slotitem_id:id};};
  add(101,'四式水中聴音機',14);add(102,'三式水中探信儀',14);add(103,'探照灯',29);add(104,'熟練見張員',39);
  const original={fleet:1,ships:[{id:1,slots:[101,-1],ex:-1}]},inventory=availableEquipment(store);
  const variants=policy.variants(store,original,inventory,[]);assert(variants.length);
  assert(variants.some(row=>row.ships[0].slots.includes(102)));
  assert.equal(policy.category(store.const.$equips[101]),null);
  const held=policy.variants(store,original,inventory,[{id:1,keep:{0:true}}]);
  assert(held.every(row=>row.ships[0].slots[0]===101));
  for(const v of variants){const ids=v.ships.flatMap(s=>[...s.slots,s.ex]).filter(id=>id>0);assert.equal(new Set(ids).size,ids.length);}
  assert.deepEqual(original.ships[0].slots,[101,-1]);
  assert.equal(policy.jetPenalty({jetAviation:{steelPerSortie:100}}),200000000);
  assert.equal(policy.jetPenalty({}),0);
  assert(policy.preference(store,original,{sortieCostProxy:25})>policy.preference(store,original,{sortieCostProxy:55}));
});
test('active 2026 collection quest offers a fishing route without fake observed counts',()=>{
  const event=require('../fixtures/quests/2026-saury.json'),quest=event.quests[0];
  const live={api_no:quest.ids[0],api_title:quest.title,api_state:2,api_category:8};
  const result=listOverviewQuests({state:{},questState:{known:true,tasks:[live]},now:Date.parse('2026-11-30T00:00:00Z')});
  const goal=result.tasks[0].goals[0];assert.equal(goal.kind,'sauryInventory');
  assert.equal(goal.count,undefined);assert.equal(goal.key,undefined);
  assert.deepEqual(goal.destinations.map(d=>d.area),['1-5','1-4','3-3']);
  for(const d of goal.destinations)assert(recommendedOptions(d.area).some(option=>option.saury&&option.key===d.routeKey));
  const state=fixture();for(let i=1;i<=4;i++){
    state.const.$ships[i].api_stype=1;state.info.ships[i].api_nowhp=20;state.info.ships[i].api_maxhp=20;
  }
  const alternate=listOverviewQuests({state,questState:{known:true,tasks:[live]},now:Date.parse('2026-11-30T00:00:00Z')});
  assert.deepEqual(alternate.tasks[0].goals[0].destinations,goal.destinations);
  state.info.maps={11:{api_id:11},15:{api_id:15}};state.const.$maps={14:{api_id:14},33:{api_id:33}};
  assert.deepEqual(require('../../src/domain/quests/quest_overview').destinations(goal,'B',state).map(d=>d.area),['1-5']);
});
test('the fishing recommendation fits active sonar with real inventory on 1-5',()=>{
  const store=fixture();
  for(let id=1;id<=8;id++){
    Object.assign(store.const.$ships[id],{api_stype:1,api_name:`海防${id}`,api_ctype:100+id,api_aftershipid:'0',api_slot_num:3,api_maxeq:[0,0,0]});
    Object.assign(store.info.ships[id],{api_slot:[-1,-1,-1],api_onslot:[0,0,0],api_taisen:[75,90],api_maxhp:20,api_nowhp:20});
  }
  store.const.$shipTypes[1]={api_equip_type:{14:1,15:1,39:1}};
  for(const [master,name,type,asw] of [[2001,'三式水中探信儀',14,10],[2002,'四式水中聴音機',14,12],
    [2003,'三式爆雷投射機',15,8],[2004,'熟練見張員',39,0]]){
    store.const.$equips[master]={api_id:master,api_name:name,api_type:[0,0,type,type],api_tais:asw};
    for(let i=0;i<8;i++){const id=master*10+i;store.info.equips[id]={api_id:id,api_slotitem_id:master,api_level:0};}
  }
  const before=JSON.stringify(store);
  const result=require('../../src/recommendation/normal').recommendNormalFleet(store,
    {area:'1-5',target:'boss',fleet:1,routeKey:'guide:1-5-01-saury'});
  const rec=result.recommendations.find(row=>row.routeKey==='guide:1-5-01-saury');assert(rec,JSON.stringify(result.reason));
  assert(rec.scheme.ships.some(row=>row.slots.some(id=>store.info.equips[id]?.api_slotitem_id===2001)));
  assert.equal(JSON.stringify(store),before);
});
