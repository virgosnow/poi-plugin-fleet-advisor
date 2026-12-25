'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const fixture=require('../helpers/workbench_fixture');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {Controller}=require('../../src/application/controller');
const {fingerprint}=require('../../src/application/snapshots');
const F=require('../../src/ui/fleet/current_fleet_model');
const W=require('../../src/ui/workbench/workbench_model');
const {METHODS,invokeTool}=require('../../src/bridge/service_api');
const {TOOL_DEFS}=require('../../src/bridge/mcp_tools');
function store(){
  const s=fixture();
  for(const ship of Object.values(s.info.ships))Object.assign(ship,{api_nowhp:20,api_maxhp:20,api_locked:1,api_lucky:[20,50]});
  for(const type of [1,2,3])s.const.$shipTypes[type]={api_equip_type:{1:1}};
  s.const.$equips[1]={api_id:1,api_name:'12cm単装砲',api_type:[0,0,1,1],api_houg:1};
  for(let id=101;id<=114;id++)s.info.equips[id]={api_id:id,api_slotitem_id:1,api_level:id===114?4:0,api_alv:0};
  s.info.ships[1].api_slot=[101,102];s.info.fleets[0].api_ship=[1,2,3,4,5];
  s.info.fleets[1].api_ship=[6,7];s.info.fleets[2].api_mission=[1,1,Date.now()+60000];
  s.info.presets={api_max_num:2,api_deck:{1:{api_name:'水雷预设',api_ship:[1,2,3]}}};
  s.info.maps={11:{api_id:11,api_cleared:1},73:{api_id:73,api_gauge_num:2,api_required_defeat_count:4,api_defeat_count:1}};
  s.const.$maps={73:{api_id:73}};
  s.const.$missions[1]={...s.const.$missions[1],api_name:'练习航海',api_time:15,api_disp_no:'01'};
  s.expeditionProgress={records:{1:{state:2}},period:'test'};
  return s;
}
function service(t,data=store()){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fleet-advisor-api-'));
  const s=new FleetAdvisorService({controller:new Controller({getStore:()=>data}),getStore:()=>data,storageDir:dir});
  t.after(async()=>{await s.dispose();assert(path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(dir,{recursive:true,force:true});});
  return s;
}
function toolClient(service){
  const {handleMcpPost}=require('../../src/bridge/mcp_http');
  return async (suffix,args={},expectedError)=>{
    const response=await handleMcpPost(service,JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',
      params:{name:'fleet_advisor_'+suffix,arguments:args}}));
    const body=JSON.parse(response.body);
    assert(!body.error,JSON.stringify(body.error));
    const value=body.result.structuredContent;
    assert.equal(value.error?.code,expectedError,JSON.stringify(value.error));
    return value;
  };
}
test('quest lookup, composition checks and fixed refit share requirements without accepting a quest',async t=>{
  const data=store(),s=service(t,data),rpc=toolClient(s),base={snapshotId:s.createSnapshot().snapshotId};
  const args={...base,questCodes:['B135']},scheme={fleet:1,ships:[1,2,3,4,5]};
  const other=require('../../data/quests/other.json').entries.find(q=>q.code==='A1');
  const tasks=[{api_no:235,api_title:'近海哨戒を実施せよ!',api_category:2,api_state:2,api_progress_flag:1},
    {api_no:other.id,api_title:other.title,api_category:other.category,api_state:1}];
  s.readQuests=async()=>({status:'ready',pages:1,tasks});
  const patrol=(await rpc('query_quests',{search:'b135'})).items[0];
  assert.equal(patrol.fleetRequirements.length,2);assert.equal(patrol.goalDetails.length,4);
  assert.equal(patrol.goalDetails[0].localCount,null);assert.equal(patrol.progressFlag,1);
  assert(patrol.rewardDetails.choices.length);assert.equal((await rpc('query_quests',{search:'A1'})).items[0].code,'A1');
  assert((await rpc('evaluate_quest_fleet',args)).met);
  const bad={fleet:1,ships:[2,3,4,5]};
  const mismatch=await rpc('evaluate_quest_fleet',{...args,scheme:bad});
  assert.equal(mismatch.met,false);assert(mismatch.items[0].checks.some(c=>c.status!=='met'));
  const fitted=await rpc('recommend_normal_equipment',{...args,area:'1-2',scheme});
  assert.deepEqual(fitted.scheme.ships.map(slot=>slot.id),scheme.ships);
  await rpc('recommend_normal_equipment',{...args,area:'1-2',scheme:bad},'INVALID_QUERY');
  await rpc('recommend_normal_equipment',{...args,area:'6-5',scheme},'INVALID_QUERY');
  await rpc('evaluate_quest_fleet',{...args,questCodes:[]},'INVALID_QUERY');
  await rpc('evaluate_quest_fleet',{...args,questCodes:['unknown']},'INVALID_QUERY');
  assert.equal(tasks[0].api_state,2);
});
test('local per-map counts require the verified account and never overwrite the game flag',async t=>{
  const data=store(),s=service(t,data),rpc=toolClient(s);
  data.info.basic.api_member_id=42;
  const task={api_no:235,api_category:2,api_state:2,api_progress_flag:2};
  const original=s.observations;
  let identity='first';
  s.observations={identity:()=>identity,verified:()=>true};
  try{
    s.readQuests=async()=>({status:'ready',tasks:[task]});
    s.questProgress.getMany=(_state,[q],corrected)=>{
      const key=q.id+':'+q.goals[0].key;corrected.add(key);return new Map([[key,1]]);
    };
    const row=(await rpc('query_quests')).items[0];
    assert.equal(row.progressFlag,2);assert.equal(row.goalDetails[0].localCount,1);assert(row.goalDetails[0].corrected);
    s.readQuests=async()=>{identity='second';return {status:'ready',tasks:[task]};};
    assert.equal((await rpc('query_quests')).status,'unavailable');
  }finally{s.observations=original;}
});
test('practice refits hold every hull, respect formation, and independently simulate XP on an unchanged scheme',async t=>{
  const data=store();
  for(const ship of Object.values(data.info.ships))Object.assign(ship,{api_kyouka:[0,0,0,0,0],api_karyoku:[70,70],api_soukou:[45,45]});
  for(const master of Object.values(data.const.$ships))Object.assign(master,{api_ctype:1,api_aftershipid:'0',api_taik:[30,40],
    api_houg:[10,20],api_raig:[10,40],api_souk:[10,25],api_leng:1});
  data.const.$equips[3]={...data.const.$equips[1],api_id:3};
  data.practiceState={known:true,opponents:[{index:1,name:'private-opponent',ships:[2,3].map(masterId=>({masterId,level:50}))}]};
  const s=service(t,data),rpc=toolClient(s),args={snapshotId:s.createSnapshot().snapshotId,opponentIndex:1,ownFormation:'doubleLine'};
  const scheme={fleet:1,ships:[1,2,3,4,5]},before=structuredClone(data);
  const fit=await rpc('recommend_practice_fleet',{...args,scheme,equipmentOnly:true,heldSlots:[{id:1,slots:[101],keep:{0:true}}]});
  assert.deepEqual(fit.scheme.ships.map(ship=>ship.id),scheme.ships);assert.equal(fit.scheme.ships[0].slots[0],101);
  const reading=await rpc('simulate_practice_combat',{...args,scheme:fit.scheme});
  assert.equal(reading.ownFormation,args.ownFormation);assert.equal(reading.forecast.samples,1024,reading.forecast.reason);
  assert.deepEqual(reading.training,fit.training);assert.deepEqual(reading.experience,fit.experience);
  assert.equal(reading.experience.expectedPerShip.length,5);
  assert.equal(reading.experience.expectedPerShip[0],reading.training.flagshipExpectedXp);
  assert(!/private-opponent|fingerprint|api_member_id/.test(JSON.stringify(reading)));
  for(const questCodes of [['B135'],['P999999']])await rpc('recommend_practice_fleet',{...args,questCodes},'INVALID_QUERY');
  await rpc('recommend_practice_fleet',{...args,equipmentOnly:true},'INVALID_QUERY');
  await rpc('simulate_practice_combat',{...args,ownFormation:'invalid'},'INVALID_QUERY');
  assert.deepEqual(data,before);
});
test('MCP expedition item sorts use the picker hourly expectations and keep zero ahead of unknown',async t=>{
  const data=store();
  data.const.$missions={
    1:{api_time:120,api_win_item1:[3,2],api_win_item2:[1,1]},
    2:{api_time:30,api_win_item1:[1,1]},
    3:{api_time:45,api_win_item1:[2,1],api_win_item2:[3,1]},
    4:{api_time:0,api_win_item1:[2,2]},
    37:{api_time:120,api_win_item1:[3,2],api_win_item2:[1,3]}
  };
  const before=structuredClone(data),s=service(t,data),rpc=toolClient(s);
  const snapshotId=s.createSnapshot().snapshotId;
  const query=(sort,extra={})=>rpc('query_expeditions',{snapshotId,sort,...extra});
  for(const [sort,expected] of [
    ['development',[[1,.5],[37,.5],[3,0]]],
    ['construction',[[3,2/3]]],
    ['repair',[[2,1],[37,.4],[1,0]]]
  ]){
    const {missions}=await query(sort);
    for(const [i,[id,rate]] of expected.entries()){
      assert.equal(missions[i].missionId,id);
      assert(Number.isFinite(missions[i].itemHourly)&&Math.abs(missions[i].itemHourly-rate)<1e-12);
    }
    assert(missions.slice(expected.length).every(m=>m.itemHourly===null));
    assert(missions[0].income.hourly);
  }
  assert.deepEqual((await query('repair',{search:'桶'})).missions.map(m=>m.missionId),[2,37,1]);
  assert.equal((await query('repair',{missionId:37})).missions[0].itemHourly,.4);
  assert(!('itemHourly' in (await query('fuel')).missions[0]));
  await rpc('query_expeditions',{snapshotId,sort:'invalid'},'INVALID_QUERY');
  assert.throws(()=>s.listExpeditions({snapshotId,sort:'invalid'}),{code:'INVALID_QUERY'});
  assert.deepEqual(data,before);
});
test('expedition quest selection rejects unrelated targets and support reports include the workbench damage forecast',async t=>{
  const data=store(),s=service(t,data),rpc=toolClient(s);
  s.setRecommendationFilters({expedition:{excludeFleetShips:false}});
  const args={snapshotId:s.createSnapshot().snapshotId,missionId:1,questCodes:['D1']};
  const {recommendations}=await rpc('recommend_expedition_fleet',args);
  assert(recommendations.length);
  const {scheme}=recommendations[0];
  const fitted=await rpc('recommend_expedition_equipment',{...args,scheme});
  assert.deepEqual(fitted.scheme.ships.map(h=>h.id),scheme.ships.map(h=>h.id));
  for(const questCodes of [['B135'],['Dy1']])await rpc('recommend_expedition_fleet',{...args,questCodes},'INVALID_QUERY');
  const support=await rpc('evaluate_expedition',{snapshotId:args.snapshotId,missionId:33,scheme:{fleet:2,ships:[2,3,4,5]}});
  assert.equal(support.support.type,'torpedo');assert(support.supportForecast.torpedo);
  data.const.$ships[2].api_stype=9;data.const.$ships[3].api_stype=9;
  const shelling=await rpc('evaluate_expedition',{snapshotId:s.createSnapshot().snapshotId,missionId:34,scheme:{fleet:2,ships:[2,3,4,5]}});
  assert.equal(shelling.support.type,'shelling');
  assert.equal(shelling.supportForecast.rows.length,4);
  assert(shelling.supportForecast.rows.every(row=>'hitPercent' in row&&Array.isArray(row.powers)));
});
test('6-5 base plans round trip to the exact official simulation and a coordinated ship refit without game input',async t=>{
  const {store:data,report,option}=require('../helpers/air_support_fixture')();
  const s=service(t,data),rpc=toolClient(s),base={snapshotId:s.createSnapshot().snapshotId,area:'6-5'};
  const args={...base,scheme:report.scheme,routeKey:option.key},before=structuredClone(data);
  const observed=await rpc('query_land_bases',base);
  assert.equal(observed.status,'ready');assert.equal(observed.bases.length,2);
  assert(observed.bases[0].reading.sortieAirPower.min>0);
  const plan=await rpc('recommend_land_bases',args);
  assert(plan.landBases.some(b=>b.targets.length));
  const reading=await rpc('simulate_normal_combat',{...args,landBases:plan.landBases});
  assert.equal(reading.combat.status,'estimated');assert.equal(reading.combat.samples,1024);
  assert.deepEqual(reading.rates,plan.rates);assert.equal(reading.rates.retreat+reading.rates.arrival,reading.rates.routeProbability);
  assert(reading.rates.sVictory<=reading.rates.arrival);assert(reading.rates.nodes.some(n=>n.formation));
  const fitted=await rpc('recommend_normal_equipment',{...args,landBases:plan.landBases});
  assert.deepEqual(fitted.scheme.ships.map(h=>h.id),args.scheme.ships.map(h=>h.id));
  const reserved=new Set(plan.landBases.flatMap(base=>base.itemIds));
  assert(!fitted.scheme.ships.some(ship=>ship.slots.some(id=>reserved.has(id))));
  for(const landBases of [[{rid:3}],[{rid:1,targets:['Z']}],[{rid:1,targets:['M'],mode:2}],
    [{rid:1,itemIds:[11,111,112,113]}],[{rid:1,itemIds:[110,110,112,113]}],[{rid:1,count:999}]]){
    await rpc('simulate_normal_combat',{...args,landBases},'INVALID_QUERY');
  }
  assert.deepEqual(data,before);
});
test('explicit resupply reference round trips through MCP without changing observed aircraft',async t=>{
  const {store:data,report,option}=require('../helpers/air_support_fixture')();
  data.info.airbase[0].api_plane_info[0].api_count=11;
  const before=structuredClone(data),s=service(t,data),rpc=toolClient(s);
  const args={snapshotId:s.createSnapshot().snapshotId,area:'6-5',scheme:report.scheme,routeKey:option.key};
  const input=[{rid:1,mode:1,targets:['M','M'],assumeResupply:true},{rid:2,mode:0,targets:[]}];
  const result=await rpc('simulate_normal_combat',{...args,landBases:input});
  assert.equal(result.combat.status,'estimated');
  assert.equal(result.landBases[0].assumeResupply,true);
  assert(result.combat.reasons.some(reason=>reason.includes('补满后参考')));
  assert.deepEqual(data,before);
});
test('MCP mixed resupply round trip preserves a depleted aircraft after a swap without filling its neighbors',async t=>{
  const {store:data,report,option}=require('../helpers/air_support_fixture')();
  const planes=data.info.airbase[0].api_plane_info;
  planes[0].api_count=9;
  planes[2].api_count=1;
  const before=structuredClone(data),s=service(t,data),rpc=toolClient(s);
  const args={snapshotId:s.createSnapshot().snapshotId,area:'6-5',scheme:report.scheme,routeKey:option.key};
  const squadron={rid:1,mode:1,targets:['M','M'],itemIds:[111,110,112,113]};
  const simulate=landBases=>rpc('simulate_normal_combat',{...args,landBases});
  const first=await simulate([{...squadron,assumeResupply:false}]);
  const again=await simulate(first.landBases);
  assert.equal(first.combat.status,'estimated');
  assert.equal(again.rates.sVictory,first.rates.sVictory);
  assert.deepEqual(again.rates,first.rates);
  assert.deepEqual(again.combat.diagnostics,first.combat.diagnostics);
  assert.deepEqual(first.landBases[0],{...squadron,resupplySlots:[2]});
  assert.deepEqual(again.landBases,first.landBases);
  const refit=await rpc('recommend_normal_equipment',{...args,landBases:first.landBases});
  assert.deepEqual(refit.landBases,first.landBases);
  const all=await simulate([{...squadron,assumeResupply:true}]);
  assert.equal(all.landBases[0].assumeResupply,true);
  assert(!('resupplySlots' in all.landBases[0]));
  assert.deepEqual(data,before);
});
test('MCP slot-specific resupply applies only to eligible destination slots and rejects ambiguous requests',async t=>{
  const {store:data,report,option}=require('../helpers/air_support_fixture')();
  const planes=data.info.airbase[0].api_plane_info;
  planes[0].api_count=8;
  planes[2].api_count=2;
  const s=service(t,data),rpc=toolClient(s);
  const args={snapshotId:s.createSnapshot().snapshotId,area:'6-5',scheme:report.scheme,routeKey:option.key};
  const simulate=(options,error)=>rpc('simulate_normal_combat',{...args,landBases:[{rid:1,targets:['M','M'],...options}]},error);
  const flags=[];
  s.assessWorkbenchCombat=async({landBases})=>{
    flags.push(landBases[0].slots.map(slot=>!!slot.assumeResupply));
    return {status:'unknown'};
  };
  const swap={itemIds:[111,110,112,113]};
  await simulate({resupplySlots:[3]});
  const partial=await simulate({...swap,resupplySlots:[3]});
  assert.deepEqual(partial.landBases[0].resupplySlots,[3]);
  const none=await simulate({...swap,resupplySlots:[]});
  await simulate(none.landBases[0]);
  await simulate({...swap,assumeResupply:true});
  assert.deepEqual(flags,[[false,false,true,false],[false,false,true,false],[false,false,false,false],
    [false,false,false,false],[false,true,true,false]]);
  for(const resupplySlots of [[0],[5],[1,1],['1'],[2],true])await simulate({resupplySlots},'INVALID_QUERY');
  for(const assumeResupply of [true,false])await simulate({assumeResupply,resupplySlots:[1]},'INVALID_QUERY');
  assert.equal(flags.length,5);
});
test('normal fleet routing uses final combat to reorder results without breaking recommendation indices',async t=>{
  const s=service(t),rpc=toolClient(s);
  s.setRecommendationFilters({normal:{excludeUnremodeled:false}});
  const args={snapshotId:s.createSnapshot().snapshotId,area:'1-2'};
  const original=await s.recommendNormalFleet({...args,airGoal:'superiority'});
  assert(original.recommendations.length>=2);
  const best=original.recommendations[1].routeKey;
  const {fromRatio}=require('../../src/domain/combat/combat_balance');
  s.compareWorkbenchRoutes=async(_store,inputs)=>inputs.map(({option})=>({
    status:'estimated',samples:1024,balance:fromRatio(option.key===best?4:0.25)
  }));
  const result=await rpc('recommend_normal_fleet',args);
  assert.equal(result.selectedRouteKey,best);
  assert.equal(result.recommendations[0].routeKey,best);
  assert.equal(result.recommendations.length,original.recommendations.length);
  for(const option of result.routeResults){
    if(option.recommendationIndex===null)continue;
    const row=result.recommendations[option.recommendationIndex];
    assert.equal(row.routeKey,option.key);assert.equal(row.rank,option.recommendationIndex+1);
  }
});
test('6-5 automatic and explicit dispatch both use the same final fleet as their published result',async t=>{
  const {store:data,report,option}=require('../helpers/air_support_fixture')();
  data.info.airbase[0].api_plane_info[1].api_count=6;
  data.info.airbase[1].api_plane_info[0].api_count=9;
  const s=service(t,data),rpc=toolClient(s);
  const base={snapshotId:s.createSnapshot().snapshotId,area:'6-5',routeKey:option.key};
  const fixedShipIds=report.scheme.ships.map(row=>row.id);
  const exchange=[{rid:1,targets:['F','F'],itemIds:[120,111,112,113],resupplySlots:[1]},
    {rid:2,itemIds:[110,121,122,123]}];
  for(const landBases of [undefined,[{rid:1,targets:['F','F']}],exchange]){
    const result=await rpc('recommend_normal_fleet',{...base,fixedShipIds,landBases});
    assert.equal(result.selectedRouteKey,base.routeKey,result.reason);
    const row=result.recommendations[0];
    assert(row.landBases.some(base=>base.targets.length));
    if(landBases)assert.deepEqual(row.landBases.map(b=>b.targets),[['F','F'],[]]);
    if(landBases===exchange)assert.deepEqual(row.landBases[0].resupplySlots,[1]);
    const simulation=await rpc('simulate_normal_combat',{...base,scheme:row.scheme,landBases:row.landBases});
    assert.equal(row.combat.status,'estimated');assert(row.rates);
    assert.deepEqual(row.rates,simulation.rates);
  }
});
test('saved history has separate opt-ins, redacts private archive data and never offers an import or edit',async t=>{
  const s=service(t),rpc=toolClient(s);
  assert.equal((await rpc('query_battle_history')).status,'disabled');
  assert.equal((await rpc('query_saury_history',{area:'1-5'})).status,'disabled');
  s.setExperimentalSettings({battleHistory:true});s.setSauryUiEnabled(true);
  assert.equal((await rpc('query_battle_history')).status,'not_ready');
  s.isSaurySessionVerified=()=>false;
  assert.equal((await rpc('query_saury_history',{area:'1-5'})).status,'not_ready');
  s.getSauryHistory=()=>({points:[{node:'I',fish:2}],total:2});
  assert.equal((await rpc('query_saury_history',{area:'1-5'})).points[0].fish,2);
  s.getBattleHistory=async args=>{
    assert.equal(args.mode,'sortie');return {total:3,eligible:0,matched:0,calibration:[],items:[{
      id:'private-id',at:42,rank:'A',area:'1-5',account:'private-account',nodes:[{node:'J',rank:'A',fingerprint:'private-fp'}]}]};
  };
  const page=await rpc('query_battle_history',{mode:'sortie',limit:1,offset:1});
  assert.equal(page.nextOffset,2);assert.equal(page.items[0].nodes[0].rank,'A');assert(!JSON.stringify(page).includes('private'));
  await rpc('query_battle_history',{from:100,to:90},'INVALID_QUERY');
  await rpc('query_battle_history',{account:'other'},'INVALID_QUERY');
  assert(!TOOL_DEFS.some(tool=>/import|execute|save_|apply_|edit_|delete_|correct_|set_/.test(tool.name)));
});
test('current fleets/presets expose the same observed mechanisms and preserve immutable snapshot state',t=>{
  const data=store(),s=service(t,data),snapshotId=s.createSnapshot().snapshotId,args={snapshotId};
  const snap=s.snapshots.get(snapshotId).store,before=JSON.stringify(snap);
  assert.equal(s.queryFleets(args).items.length,4);
  assert.equal(s.queryFleets(args).items[2].state,'away');
  assert.deepEqual(s.queryFleetPresets(args).items,F.presetList(data).items);
  const actual=s.queryFleetStatus({...args,fleet:1}),page=F.inspect(snap,1);
  assert.deepEqual(actual.metrics,page.metrics);assert.deepEqual(actual.ships[0].badges,page.ships[0].badges);
  assert.deepEqual(actual.scheme,W.scheme(page.heading.ids.map(id=>W.entry(snap,id)),1));
  assert(actual.ships[0].badges.some(b=>b.key==='speed'));
  assert(actual.ships[0].badges.some(b=>b.key==='expedition-morale'));
  assert.equal(actual.ships[0].equipment[0].masterId,1);
  assert(!JSON.stringify(actual).includes('file:///'));
  assert.equal(s.queryFleetStatus({...args,presetId:1}).source,'preset');
  data.info.presets.api_deck[1].api_ship=[8];
  assert.deepEqual(s.queryFleetPresets(args).items[0].ids,[1,2,3]);
  assert.equal(JSON.stringify(snap),before);
  const candidate=s.queryFleetStatus({...args,scheme:{fleet:2,ships:[{id:2,slots:[103,-1]}]}});
  assert.deepEqual(candidate.ships.map(x=>x.id),[2]);assert.equal(candidate.ships[0].equipment[0].id,103);
  assert.equal(JSON.stringify(snap),before);
  assert.throws(()=>s.queryFleetStatus({...args,presetId:1,scheme:{fleet:2,ships:[2]}}),e=>e.code==='INVALID_QUERY');
  assert.equal(s.queryFleetStatus({...args,presetId:999}).heading.exists,false);
});
test('display-only preset/progress changes do not change the inventory fingerprint',t=>{
  const data=store(),s=service(t,data),snap=s.createSnapshot(),before=fingerprint(data);
  data.info.presets.api_deck[1].api_name='新的预设';data.info.maps[73].api_gauge_num=1;data.const.$maps[73].api_name='地图';
  data.expeditionProgress.records[1].state=0;
  assert.equal(fingerprint(data),before);
  assert(s.evaluateFleet({snapshotId:snap.snapshotId,scheme:{fleet:1,ships:[1]}}).valid);
  data.info.equips[101].api_level=1;assert.notEqual(fingerprint(data),before);
  assert(s.evaluateFleet({snapshotId:snap.snapshotId,scheme:{fleet:1,ships:[1]}}).valid,'snapshot remains immutable');
});
test('map and expedition query details mirror the pages; selected route metrics include aircraft-loss estimates',t=>{
  const data=store(),s=service(t,data),snapshotId=s.createSnapshot().snapshotId,args={snapshotId};
  const detail=s.queryNormalMap({...args,area:'1-2'}),selected=detail.routes[0];
  assert(selected.key);assert(detail.profile.mapPreview.nodes.length);
  const node=detail.profile.mapPreview.nodes.find(n=>n.id!=='start').id;
  const threat=s.queryNormalMap({...args,area:'1-2',nodeId:node}).threat;
  assert.equal(threat.title,node+' 点 · 主要威胁');
  const report=s.evaluateNormalRoute({...args,area:'1-2',routeKey:selected.key,fleet:1});
  assert.equal(report.selectedRoute.key,selected.key);assert(report.planning.chance);
  assert(report.fleetSummary.air.estimate);assert(report.fleetSummary.los);
  assert.deepEqual(s.queryNormalMap({...args,area:'7-3'}).progress,W.mapProgress(data,'7-3'));
  assert.equal(s.queryNormalMap({...args,area:'7-3'}).phase,'gauge2');
  const catalog=s.listExpeditions({...args,missionId:1});assert.equal(catalog.missions.length,1);
  assert.equal(catalog.missions[0].minutes,15);assert.equal(catalog.missions[0].completion,'completed');
  assert(catalog.missions[0].rewards.length);
  const proposed={fleet:2,ships:[{id:6,slots:[103,-1]},{id:7,slots:[-1,-1]}]};
  const evaluation=s.evaluateExpedition({...args,missionId:1,scheme:proposed});
  assert.equal(evaluation.ships.length,2);assert(evaluation.greatSuccess);assert(evaluation.income);
  assert(evaluation.income.rows.some(r=>r.cost>0&&r.net===r.success-r.cost));
  assert.throws(()=>s.queryNormalMap({...args,area:'../bad'}),e=>e.code==='INVALID_QUERY');
  assert.throws(()=>s.queryNormalMap({...args,area:'1-2',routeKey:'missing'}),e=>e.code==='INVALID_QUERY');
  assert.throws(()=>s.queryNormalMap({...args,area:'1-2',nodeId:'INVALID'}),e=>e.code==='INVALID_QUERY');
});
test('equipment replacements group equivalent instances, reserve other candidate equipment and highlight current',t=>{
  const s=service(t),snapshotId=s.createSnapshot().snapshotId;
  const rows=s.queryEquipmentOptions({snapshotId,shipId:1,slot:0});
  assert.equal(rows.items.length,2);assert(rows.items.find(i=>i.current).id===101);
  assert.equal(rows.items.find(i=>i.improvement===4)?.count,1);
  const candidate={fleet:1,ships:[{id:1,slots:[101,102]},{id:2,slots:[103,104]}]};
  const filtered=s.queryEquipmentOptions({snapshotId,shipId:1,slot:0,scheme:candidate});
  assert.equal(filtered.items.reduce((n,r)=>n+r.count,0),11);
  assert.throws(()=>s.queryEquipmentOptions({snapshotId,shipId:1,slot:4}),e=>e.code==='INVALID_QUERY');
});
test('battle event polling forwards only an optional cursor and bounded limit without a snapshot',()=>{
  const name='fleet_advisor_query_battle_events',mock={queryBattleEvents:args=>args};
  const schema=TOOL_DEFS.find(t=>t.name===name).inputSchema;
  assert.deepEqual(Object.keys(schema.properties).sort(),['cursor','limit']);
  assert.equal(schema.properties.limit.default,20);
  for(const args of [{},{cursor:'opaque'},{limit:1},{cursor:'opaque',limit:100}])
    assert.deepEqual(invokeTool(mock,name,args),args);
  for(const args of [{snapshotId:'11111111-1111-4111-8111-111111111111'},{offset:0},{cursor:''},{cursor:1},{cursor:null},
    {limit:0},{limit:101},{limit:1.5},{limit:'20'}])
    assert.throws(()=>invokeTool(mock,name,args),e=>e.code==='INVALID_QUERY');
});
test('practice MCP uses immutable observed opponents and never forwards identity or game actions',async t=>{
  const data=store(),s=service(t,data);
  const query=snapshotId=>invokeTool(s,'fleet_advisor_query_practice_opponents',{snapshotId});
  const recommend=args=>invokeTool(s,'fleet_advisor_recommend_practice_fleet',args);
  const missing=s.createSnapshot().snapshotId;
  assert.equal(query(missing).known,false);
  await assert.rejects(recommend({snapshotId:missing,opponentIndex:1}),{code:'STORE_NOT_READY'});
  data.practiceState={known:true,listUpdatedAt:12,opponents:[
    {index:1,id:1234567,name:'private',comment:'private',rank:'A',ships:[{masterId:1,level:50}],fleetUpdatedAt:13},
    {index:2,ships:null}]};
  const snapshotId=s.createSnapshot().snapshotId,args={snapshotId,opponentIndex:1,heldSlots:[{id:1}],trainingShipIds:[2]};
  data.practiceState.opponents[0].ships[0].level=90;
  const list=query(snapshotId);
  assert.deepEqual(list.opponents[0],{opponentIndex:1,rank:'A',fleetUpdatedAt:13,
    ships:[{masterId:1,level:50,name:data.const.$ships[1].api_name}]});
  list.opponents[0].ships[0].level=10;
  assert.equal(query(snapshotId).opponents[0].ships[0].level,50);
  assert(!JSON.stringify(s.snapshots.get(snapshotId).practice).includes('private'));
  await assert.rejects(recommend({...args,opponentIndex:2}),{code:'STORE_NOT_READY'});
  await assert.rejects(recommend({...args,opponentIndex:3}),{code:'INVALID_QUERY'});
  await assert.rejects(recommend({...args,heldSlots:[{id:1},{id:1}]}),{code:'INVALID_QUERY'});
  for(const extra of [{opponent:{}},{settings:{}},{execute:true},{opponentIndex:0},{heldSlots:[{id:1,holdPosition:false}]}])
    assert.throws(()=>recommend({...args,...extra}),{code:'INVALID_QUERY'});
  let input;
  s.recommendations.run=async(method,store,args)=>{
    assert.equal(method,'recommendPracticeFleet');input=args;
    return {scheme:{fleet:1,ships:[{id:1}]},planningOnly:false,practiceCombat:{
      ownFormation:'lineAhead',forecast:{status:'estimated'},training:{flagshipMvpRate:.5},fingerprint:'private'}};
  };
  const result=await recommend(args);
  assert.equal(input.slots[0].pin,true);assert.equal(input.opponent.ships[0].level,50);
  assert.deepEqual(input.settings,s.getRecommendationFilters().practice);
  assert.equal(input.includeForecast,true);assert.equal(result.training.flagshipMvpRate,.5);
  assert(!JSON.stringify(result).includes('private'));
  assert.equal(query(s.createSnapshot().snapshotId).opponents[0].ships[0].level,90);
});
test('HTTP tool validation and catalog reject old names, unknown arguments and conflicting scheme sources',()=>{
  assert.deepEqual(new Set(TOOL_DEFS.map(t=>t.name)),new Set(Object.keys(METHODS)));
  const sid='11111111-1111-4111-8111-111111111111';let calls=0;
  const mock={evaluateFleet:()=>{calls++;},recommendNormalWithCombat:args=>args};
  assert.throws(()=>invokeTool(mock,'fleet_advisor_evaluate_fleet',{snapshotId:sid,scheme:{fleet:1,ships:[1]},schemeName:'x'}),e=>e.code==='INVALID_QUERY');
  assert.throws(()=>invokeTool(mock,'fleet_advisor_evaluate_fleet',{snapshotId:sid}),e=>e.code==='INVALID_QUERY');assert.equal(calls,0);
  assert.throws(()=>invokeTool(mock,'fleet_advisor_recommend_normal_fleet',{snapshotId:sid,area:'1-2',heldSlots:[{id:1,pin:true,keep:{x:true}}]}),e=>e.code==='INVALID_QUERY');
  const defaults=invokeTool(mock,'fleet_advisor_recommend_normal_fleet',{snapshotId:sid,area:'1-2'});
  assert(!Object.hasOwn(defaults,'byRoute'));assert.equal(defaults.airGoal,'superiority');
  const properties=TOOL_DEFS.find(t=>t.name==='fleet_advisor_recommend_normal_fleet').inputSchema.properties;
  for(const key of ['preference','byRoute','limit']){
    assert(!Object.hasOwn(properties,key));
    assert.throws(()=>invokeTool(mock,'fleet_advisor_recommend_normal_fleet',{snapshotId:sid,area:'1-2',[key]:true}),e=>e.code==='INVALID_QUERY');
  }
});
test('manual ship/equipment locks are validated and equipment recommendations preserve hulls and slot locks',async t=>{
  const data=store(),s=service(t,data),snapshotId=s.createSnapshot().snapshotId,args={snapshotId};
  const route=s.queryNormalMap({...args,area:'1-2'}).routes[0];
  const scheme={fleet:1,ships:[1,2,3,4,5].map(id=>({id,slots:[-1,-1]}))};
  const heldSlots=[{id:1,pin:true,keep:{'0':true},slots:[101,null],ex:null}];
  const normal=await s.recommendNormalEquipment({...args,area:'1-2',routeKey:route.key,scheme,heldSlots});
  assert.deepEqual(normal.scheme.ships.map(s=>s.id),[1,2,3,4,5]);assert.equal(normal.scheme.ships[0].slots[0],101);
  const expedition=await s.recommendExpeditionEquipment({...args,missionId:1,goal:'success',scheme:{fleet:2,ships:[6,7]},heldSlots:[{id:6,pin:true,slots:[103],keep:{'0':true}}]});
  assert.deepEqual(expedition.scheme.ships.map(s=>s.id),[6,7]);assert.equal(expedition.scheme.ships[0].slots[0],103);
  for(const held of [[{id:999,pin:true}],[{id:1,pin:true},{id:1,pin:true}],[{id:1,slots:[101],keep:{'4':true}}],
    [{id:1,pin:true,slots:[101],keep:{'0':true}},{id:2,pin:true,slots:[101],keep:{'0':true}}]]){
    await assert.rejects(()=>s.recommendNormalEquipment({...args,area:'1-2',scheme,heldSlots:held}),e=>e.code==='INVALID_QUERY');
  }
  await assert.rejects(()=>s.recommendNormalFleet({...args,area:'1-2',heldSlots:[{id:1,pin:true}],excludedShipIds:[1]}),e=>e.code==='INVALID_QUERY');
});
test('MCP selected-route fleet search matches the page algorithm and honors held positions',async t=>{
  const data=store(),s=service(t,data),snapshotId=s.createSnapshot().snapshotId;
  s.setRecommendationFilters({normal:{excludeUnremodeled:false}});
  const route=s.queryNormalMap({snapshotId,area:'1-2'}).routes[0],heldSlots=[{id:1,pin:true,slots:[],keep:{}}];
  const input={snapshotId,area:'1-2',routeKey:route.key,heldSlots};
  const result=await invokeTool(s,'fleet_advisor_recommend_normal_fleet',input);
  const snapshot=s.snapshots.get(snapshotId).store,filters=s.getRecommendationFilters().normal;
  const expected=require('../../src/recommendation/index').recommendNormalFleet(snapshot,{...input,airGoal:'superiority',fixedShipIds:[1],automaticFilters:filters});
  assert(result.recommendations.length);assert.equal(result.routeResults.length,1);
  assert.deepEqual(result.recommendations.map(r=>r.scheme),expected.recommendations.map(r=>r.scheme));
  assert(result.recommendations.every(r=>r.routeKey===route.key&&r.scheme.ships[0].id===1));
});
test('normal fleet MCP accepts only distinct sortie codes related to the requested area',async t=>{
  const s=service(t),snapshotId=s.createSnapshot().snapshotId;
  const recommend=questCodes=>invokeTool(s,'fleet_advisor_recommend_normal_fleet',{snapshotId,area:'1-2',questCodes});
  s.recommendations.run=async()=>assert.fail('invalid quest selections must not start a search');
  for(const codes of ['B135',null,[235],[''],['B135','B135'],['B'.repeat(25)],Array.from({length:11},(_,i)=>'B'+i)])
    assert.throws(()=>recommend(codes),{code:'INVALID_QUERY'});
  for(const code of ['235','B99999','P314','D1','B182']){
    await assert.rejects(recommend(['B135',code]),err=>err.code==='INVALID_QUERY'&&err.message.includes(code));
  }
});
test('normal fleet MCP enforces all quest constraints together with held slots and exclusions',async t=>{
  const data=store();
  data.const.$ships[8].api_name='磯波改二';
  const s=service(t,data),snapshotId=s.createSnapshot().snapshotId;
  s.setRecommendationFilters({normal:{excludeUnremodeled:false}});
  const before=JSON.stringify(data);
  const recommend=extra=>invokeTool(s,'fleet_advisor_recommend_normal_fleet',{snapshotId,area:'1-2',...extra});
  const heldSlots=[{id:2,pin:true,slots:[103],keep:{0:true}}];
  const selected=await recommend({questCodes:['B135','B180'],heldSlots});
  assert(selected.recommendations.length,selected.reason);
  for(const {scheme:{ships}} of selected.recommendations){
    assert.equal(ships[0].id,2);assert.equal(ships[0].slots[0],103);
    assert(ships.some(ship=>ship.id===1),'B135 needs a cruiser');
    assert(ships.some(ship=>ship.id===8),'B180 needs Isonami Kai Ni');
  }
  const withoutCruiser={excludedShipIds:[1]};
  assert((await recommend({...withoutCruiser,questCodes:[]})).recommendations.length);
  assert.deepEqual((await recommend({...withoutCruiser,questCodes:['B135']})).recommendations,[]);
  assert.equal(JSON.stringify(data),before);
});
test('five normal equipment slots and page-style unpinned draft rows remain supported',async t=>{
  const data=store();data.const.$ships[1].api_slot_num=5;data.const.$ships[1].api_maxeq=[0,0,0,0,0];
  data.info.ships[1].api_slot=[102,103,104,105,101];data.info.ships[1].api_onslot=[0,0,0,0,0];
  const s=service(t,data),snapshotId=s.createSnapshot().snapshotId;
  assert((await invokeTool(s,'fleet_advisor_query_equipment_options',{snapshotId,shipId:1,slot:4})).items.some(i=>i.current));
  const slots=[1,2,3,4,5].map(id=>W.entry(data,id));slots[0].keep={'0':true,'1':true,'2':true,'3':true,'4':true};
  const result=await invokeTool(s,'fleet_advisor_recommend_normal_equipment',{snapshotId,area:'1-2',scheme:W.scheme(slots,1),heldSlots:slots});
  assert.equal(result.scheme.ships[0].slots[4],101);assert.equal(result.scheme.ships[0].slots.length,5);
  assert.deepEqual(result.scheme.ships.map(s=>s.id),[1,2,3,4,5]);
});
test('HTTP access needs only its URL and never generates or persists access credentials',async t=>{
  const data=store(),s=service(t,data);s.httpPort=0;s.setMcpEnabled(true);await s.startMcpServer();
  const connection=s.getStatus().mcpHttp;
  const ping=()=>fetch(connection.address,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'ping'})});
  assert.equal((await ping()).status,200);
  const absent=object=>assert(!/mcpAccessToken|accessToken|authorization|Bearer/i.test(JSON.stringify(object)));
  absent(s.getStatus());absent(s.createSnapshot());absent(JSON.parse(fs.readFileSync(s.stateFile,'utf8')));
  assert.equal(typeof s.setMcpAccessToken,'undefined');assert.equal(typeof s.regenerateMcpAccessToken,'undefined');
  await s.resetRecommendationSettings();assert.equal((await ping()).status,200);
  s.httpPort=47615;s.persist();await s.dispose();
  const restarted=new FleetAdvisorService({controller:new Controller({getStore:()=>data}),getStore:()=>data,storageDir:s.storageDir});
  t.after(()=>restarted.dispose());absent(JSON.parse(fs.readFileSync(s.stateFile,'utf8')));
});
test('closest reference fleets receive the same fixed-hull and equipment verification as valid recommendations',()=>{
  const {verifyConstraints}=require('../../src/application/page_queries'),row={scheme:{fleet:2,ships:[{id:2,slots:[-1],ex:-1}]}};
  assert.throws(()=>verifyConstraints({recommendations:[],closestRecommendation:row},{fixedShipIds:[1]}),/fixed hull/);
  assert.throws(()=>verifyConstraints({goals:{great:{closestRecommendation:row}}},{heldSlots:[{id:2,slots:[99],keep:{0:true}}]}),/equipment slot/);
  assert.doesNotThrow(()=>verifyConstraints({closestRecommendation:row},{fixedShipIds:[2]}));
});

test('all read-only MCP tools have a reproducible complete Markdown parameter reference',()=>{
  const generator=require('../../tools/dev/generate-mcp-reference');
  const doc=fs.readFileSync(path.join(__dirname,'../../docs/MCP_API.md'),'utf8');
  assert.equal(doc.slice(doc.indexOf(generator.marker)),generator.reference());
  assert.equal(TOOL_DEFS.length,31);assert(TOOL_DEFS.every(tool=>tool.readOnly));
  for(const tool of TOOL_DEFS)assert(doc.includes('\n#### `'+tool.name+'`\n'));
});
test('two independent HTTP clients query, recommend and refit without write tools',async t=>{
  const data=store(),s=service(t,data);s.httpPort=0;s.setMcpEnabled(true);await s.startMcpServer();
  s.setExperimentalSettings({automaticOperations:true});
  // The small fixture has too few unassigned ships for the expedition.
  s.setRecommendationFilters({normal:{excludeUnremodeled:false},expedition:{excludeFleetShips:false}});
  const {address}=s.getStatus().mcpHttp;
  const client=()=>{
    let id=0;
    const rpc=async(method,params={})=>{
      const response=await fetch(address,{method:'POST',headers:{
        'content-type':'application/json','mcp-protocol-version':'2026-07-28'},body:JSON.stringify({jsonrpc:'2.0',id:++id,method,params})});
      assert.equal(response.status,200);const body=await response.json();assert(!body.error,JSON.stringify(body.error));return body.result;
    };
    return {rpc,tool:async(suffix,args={})=>{
      const result=await rpc('tools/call',{name:'fleet_advisor_'+suffix,arguments:args});
      assert(!result.isError,JSON.stringify(result.structuredContent));return result.structuredContent;
    }};
  };
  const a=client(),b=client();
  for(const c of [a,b])await c.rpc('initialize',{protocolVersion:'2026-07-28',capabilities:{},clientInfo:{name:'offline-test',version:'1'}});
  const {tools}=await a.rpc('tools/list');
  assert.equal(tools.length,31);
  const normal=tools.find(tool=>tool.name==='fleet_advisor_recommend_normal_fleet');
  assert.equal(normal.annotations.readOnlyHint,true);
  assert.equal(normal.inputSchema.properties.questCodes.uniqueItems,true);
  assert.equal(normal.inputSchema.properties.questCodes.maxItems,10);
  const resource=(await b.rpc('resources/list')).resources[0];
  assert.equal(JSON.parse((await b.rpc('resources/read',{uri:resource.uri})).contents[0].text).version,'2');
  const {snapshotId}=await a.tool('create_snapshot'),args={snapshotId};
  const useitems=await a.tool('query_useitems',{...args,ids:[75]});
  assert.equal(useitems.items[0].id,75);
  assert.equal((await b.tool('query_fleets',args)).items.length,4);
  assert((await b.tool('query_fleet_presets',args)).synced);
  assert.equal((await b.tool('query_fleet_status',{...args,presetId:1})).ships.length,3);
  assert((await a.tool('query_equipment_options',{...args,shipId:1,slot:0})).items.length);
  const map=await b.tool('query_normal_map',{...args,area:'1-2'});
  assert(map.routes.length&&!map.routes.some(row=>row.fallback),'adaptive routes are not offered as manual choices');
  const patrol=await a.tool('recommend_normal_fleet',{...args,area:'1-2',questCodes:['B135']});
  assert(patrol.recommendations.length,patrol.reason);
  for(const {scheme:{ships}} of patrol.recommendations){
    const types=ships.map(ship=>data.const.$ships[data.info.ships[ship.id].api_ship_id].api_stype);
    assert(types.some(type=>[3,4,21].includes(type)));
    assert(types.filter(type=>[1,2].includes(type)).length>=3);
    assert(ships.some(ship=>ship.slots.some(id=>id>0)));
  }
  const selected=map.routes[0];
  const recommendation=await a.tool('recommend_normal_fleet',{...args,area:'1-2',routeKey:selected.key,heldSlots:[{id:1,pin:true}]});
  assert(recommendation.recommendations.length);
  const scheme=recommendation.recommendations[0].scheme;
  const fitted=await b.tool('recommend_normal_equipment',{...args,scheme,area:'1-2',routeKey:selected.key});
  assert(fitted.evaluation.fleetSummary.air.estimate);
  assert.deepEqual(fitted.scheme.ships.map(s=>s.id),scheme.ships.map(s=>s.id));
  assert((await b.tool('evaluate_normal_route',{...args,scheme:fitted.scheme,area:'1-2',routeKey:selected.key})).planning);
  const exped=await a.tool('recommend_expedition_fleet',{...args,missionId:1});
  assert(exped.goals.success);assert(exped.goals.great);
  const expeditionScheme=exped.recommendations[0].scheme;
  assert((await b.tool('recommend_expedition_equipment',{...args,missionId:1,scheme:expeditionScheme})).income);
  assert((await b.tool('evaluate_expedition',{...args,missionId:1,scheme:expeditionScheme})).greatSuccess);
  assert((await b.tool('evaluate_fleet',{...args,scheme:fitted.scheme})).valid);
  const status=await a.tool('get_status');assert.equal(status.capabilities.execute,false);assert.equal(status.capabilities.preview,false);
  for(const suffix of ['preview_fleet','execute_plan','get_job','cancel_job','save_scheme','query_schemes','delete_scheme']){
    const response=await fetch(address,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:500,method:'tools/call',params:{name:'fleet_advisor_'+suffix,arguments:{}}})});
    const result=await response.json();assert.equal(result.error?.code,-32602,suffix);
  }
});

test('map route queries expose the same fleet-specific caption as the workbench without narrowing the catalog',()=>{
  const s=fixture();[20,11,11,11,13,14].forEach((type,i)=>{s.const.$ships[i+1].api_stype=type;});
  const plans=require('../../src/domain/routes/route_plans'),option=plans.recommendedOptions('1-4').find(o=>o.id==='1-4-05');
  const scheme={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:[-1,-1],ex:-1}))};
  const result=require('../../src/application/page_queries').evaluateRoute(s,{area:'1-4',routeKey:option.key,scheme});
  assert.equal(result.selectedRoute.label,option.name+'（A/B→D→E→H→L）');
  assert.deepEqual(result.selectedRoute.displayPaths,[['A','D','E','H','L'],['B','D','E','H','L']]);
  assert.equal(result.selectedRoute.paths.length,2);
});

test('merged-map query captions and highlight paths agree for detours outside 1-4',()=>{
  const P=require('../../src/domain/routes/route_plans'),Q=require('../../src/application/page_queries');
  for(const [area,id,types,expected] of [
    ['1-3','1-3-water',[22,3,2,2,2,2],['ADBEFJ']],['2-1','2-1-03',[16,11,3,2,2,5],['CEDH']],
    ['2-2','2-2-04',[16,8,3,2,2,2],['CEK']]
  ]){
    const s=fixture();types.forEach((type,i)=>{s.const.$ships[i+1].api_stype=type;});
    const option=P.routeOptions(area).find(o=>o.id===id);
    const scheme={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:[-1,-1],ex:-1}))};
    const report=Q.evaluateRoute(s,{area,routeKey:option.key,scheme});
    assert.deepEqual(report.selectedRoute.displayPaths.map(p=>p.join('')),expected,area);
    assert.deepEqual(report.profile.highlightPaths,report.selectedRoute.displayPaths,area+' query cannot return stale reference highlights');
    assert.equal(report.selectedRoute.label,option.name+'（'+P.pathLabel(expected.map(p=>p.split('')))+'）');
    assert.deepEqual(report.selectedRoute.paths,option.paths,'querying a candidate never narrows the reusable option');
  }
});
