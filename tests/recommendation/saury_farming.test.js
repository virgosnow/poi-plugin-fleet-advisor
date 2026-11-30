'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const policy=require('../../src/recommendation/saury_farming');
const saury=require('../../src/domain/routes/saury');
const {recommendedOptions}=require('../../src/domain/routes/route_plans');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {listOverviewQuests}=require('../../src/domain/quests/quest_overview');

test('fishing routes reuse reviewed paths, expose fishing nodes and keep unrelated maps unchanged',()=>{
  for(const area of ['1-4','1-5','3-3','3-5','6-5','7-4']){
    const options=recommendedOptions(area),fish=options.filter(policy.applies);assert(fish.length,area);
    for(const option of fish){const base=options.find(row=>row.key===option.baseKey);assert(base);
      assert.deepEqual(option.paths||[option.nodes],base.paths||[base.nodes]);
      assert((option.paths||[option.nodes]).some(path=>path.some(node=>saury.nodes[area].includes(node))));}
  }
  assert.equal(recommendedOptions('2-2').filter(policy.applies).length,0);
});
test('inventory ranges use only synced item data and never imply a fixed drop',()=>{
  const route=recommendedOptions('3-3').find(row=>row.key==='guide:3-3-01-saury');
  const store={info:{useitems:{123:{api_count:98}}},const:{$useitems:{123:{api_name:'秋刀魚'}}}};
  assert.deepEqual(saury.estimate(store,route),{current:98,opportunities:2,maximum:99,uncertain:true,source:'2026-11-26'});
  store.info.useitems={};assert.equal(saury.inventory(store),0);
  delete store.info.useitems;assert.equal(saury.inventory(store),null);
  assert.equal(saury.estimate(store,route).maximum,null);
  store.info.useitems={123:{api_count:2}};store.const.$useitems={};assert.equal(saury.inventory(store),null);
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
});
test('active 2026 collection quest offers a fishing route without fake observed counts',()=>{
  const event=require('../../data/quests/limited/2026-saury.json'),quest=event.quests[0];
  const live={api_no:quest.ids[0],api_title:quest.title,api_state:2,api_category:8};
  const result=listOverviewQuests({state:{},questState:{known:true,tasks:[live]},now:Date.parse('2026-11-30T00:00:00Z')});
  const goal=result.tasks[0].goals[0];assert.equal(goal.kind,'sauryInventory');
  assert.equal(goal.count,undefined);assert.equal(goal.key,undefined);
  assert.equal(goal.destinations[0].routeKey,'guide:3-3-01-saury');
  assert.equal(goal.destinations[0].area,'3-3');
  assert(recommendedOptions('3-3').some(option=>option.key===goal.destinations[0].routeKey));
  const state=fixture();for(let i=1;i<=4;i++){
    state.const.$ships[i].api_stype=1;state.info.ships[i].api_nowhp=20;state.info.ships[i].api_maxhp=20;
  }
  const alternate=listOverviewQuests({state,questState:{known:true,tasks:[live]},now:Date.parse('2026-11-30T00:00:00Z')});
  assert.equal(alternate.tasks[0].goals[0].destinations[0].area,'1-5');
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
