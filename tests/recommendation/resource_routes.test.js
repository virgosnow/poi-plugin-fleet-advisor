'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const resource=require('../../src/recommendation/resource_routes');
const plans=require('../../src/domain/routes/route_plans');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');
const {recommendNormalFleet,recommendNormalEquipment}=require('../../src/recommendation/normal');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
function storeFor(types){
  const store=fixture();
  for(const [index,stype] of types.entries()){
    const id=index+1;store.const.$ships[id]={...store.const.$ships[id],api_stype:stype,api_ctype:100+id,api_aftershipid:'0'};
    store.info.ships[id].api_locked=1;store.const.$shipTypes[stype]={api_equip_type:{1:1,5:1,10:1,21:1,22:1,24:1,30:1,46:1}};
  }
  for(const id of Object.keys(store.info.ships).map(Number))if(id>types.length)delete store.info.ships[id];
  return store;
}
function add(store,id,masterId,name,type,stats={}){
  store.const.$equips[masterId]={api_id:masterId,api_name:name,api_type:[0,0,type,type],...stats};
  store.info.equips[id]={api_id:id,api_slotitem_id:masterId,api_level:0};
}
test('7-4 resource value respects caps and does not count excluded vehicles',()=>{
  const store=storeFor([13,14,13]);
  add(store,101,75,'ドラム缶(輸送用)',30);add(store,102,167,'特二式内火艇',46);
  add(store,103,500,'特大発動艇＋戦車第11連隊',24);add(store,104,501,'M4A1 DD',24);
  const scheme={fleet:1,ships:[{id:1,slots:[101,102],ex:-1},{id:2,slots:[103,104],ex:-1},{id:3,slots:[-1,-1],ex:-1}]};
  assert.deepEqual(resource.oilBauxite(store,scheme),{fuel:55,bauxite:36});
  assert.equal(resource.transportCount(store,scheme),3,'bucket counting uses categories, not 7-4 exclusions');
});
test('resource swaps preserve held slots and only propose equippable owned instances',()=>{
  const store=storeFor([13,14]);add(store,101,167,'特二式内火艇',46);add(store,102,75,'ドラム缶(輸送用)',30);
  add(store,103,13,'魚雷',5,{api_raig:5});
  const scheme={fleet:1,ships:[{id:1,slots:[103,-1],ex:-1},{id:2,slots:[-1,-1],ex:-1}]};
  const held=[{id:1,pin:true,keep:{0:true},slots:[103,null],ex:null}];
  const result=resource.variants(store,scheme,availableEquipment(store),held,'oilBauxite');assert(result.length);
  for(const proposal of result){assert.equal(proposal.ships[0].slots[0],103);
    const ids=proposal.ships.flatMap(row=>row.slots).filter(id=>id>0);assert.equal(ids.length,new Set(ids).size);}
});
test('burner route actually recommends an inventory-valid water-torpedo fleet',()=>{
  const store=storeFor([16,4,4]);for(let id=101;id<=103;id++)add(store,id,500+id,'甲標的',22,{api_raig:8});
  for(let id=104;id<=109;id++)add(store,id,500+id,'15.2cm連装砲',1,{api_houg:4});
  const result=recommendNormalFleet(store,{area:'2-1',target:'R1',routeKey:'guide:2-1-resource-torpedo',airGoal:'ignore'});
  const row=result.recommendations.find(item=>item.routeKey==='guide:2-1-resource-torpedo');
  assert(row,JSON.stringify(result.reason));assert.equal(row.pathChance.probability,1);
  assert.equal(row.resourceEstimate.kind,'burner');assert(row.scheme.ships.length===3);
  assert.deepEqual(row.route.targetNodes,['D','F']);
});
test('burner carrier and daily variants use their intended routes in one-click recommendations',()=>{
  const carrier=storeFor([16,7,7]);
  for(const id of [2,3])carrier.const.$ships[id].api_maxeq=[18,12];
  carrier.const.$shipTypes[7].api_equip_type[8]=1;
  for(let id=101;id<=104;id++)add(carrier,id,300+id,'艦上攻撃機',8,{api_raig:9});
  for(let id=105;id<=110;id++)add(carrier,id,300+id,'主砲',1,{api_houg:4});
  const result=recommendNormalFleet(carrier,{area:'2-1',target:'R1',routeKey:'guide:2-1-resource-carrier',airGoal:'ignore'});
  const row=result.recommendations.find(item=>item.routeKey==='guide:2-1-resource-carrier');
  assert(row,JSON.stringify(result.reason));assert.equal(row.pathChance.probability,1);
  const daily=storeFor([16,3,2,2,2,2]);
  for(let id=201;id<=212;id++)add(daily,id,400+id,'主砲',1,{api_houg:4});
  const everyday=recommendNormalFleet(daily,{area:'2-1',target:'R2',routeKey:'guide:2-1-resource-daily',airGoal:'ignore'});
  const dailyRow=everyday.recommendations.find(item=>item.routeKey==='guide:2-1-resource-daily');
  assert(dailyRow,JSON.stringify(everyday));assert.equal(dailyRow.pathChance.probability,1);
  assert(dailyRow.profile.routePaths.every(path=>path.nodes.includes('E')&&path.nodes.at(-1)==='H'));
});
test('oil and bauxite objective derives gain from the fitted fleet, not from inventory alone',()=>{
  const store=storeFor([13,14,13]);add(store,101,167,'特二式内火艇',46);add(store,102,75,'ドラム缶(輸送用)',30);
  const scheme={fleet:1,ships:[{id:1,slots:[101,102],ex:-1},{id:2,slots:[-1,-1],ex:-1},{id:3,slots:[-1,-1],ex:-1}]};
  const route=evaluateNormalRoute(store,{area:'7-4',target:'O',scheme});
  const option=plans.recommendedOptions('7-4','O').find(item=>item.id==='7-4-resource-submarines');
  const estimate=resource.estimate(store,scheme,route,option);assert.deepEqual(estimate.gross,{fuel:55,bauxite:36});
  assert(estimate.estimated);assert.equal(estimate.kind,'oilBauxite');
});
test('7-4 one-click considers resource gear while retaining verified route reachability',()=>{
  const store=storeFor([13,14,13,14,13,14]);store.info.basic.api_level=1;
  for(const ship of Object.values(store.info.ships))ship.api_sakuteki=[100,100];
  for(let id=101;id<=112;id++)add(store,id,167,'特二式内火艇',46);
  for(let id=201;id<=212;id++)add(store,id,13,'魚雷',5,{api_raig:5});
  const result=recommendNormalFleet(store,{area:'7-4',target:'O',routeKey:'guide:7-4-resource-submarines',airGoal:'ignore'});
  const row=result.recommendations.find(item=>item.routeKey==='guide:7-4-resource-submarines');assert(row,JSON.stringify(result.reason));
  assert.equal(row.pathChance.probability,1);assert(row.resourceEstimate.gross.fuel>40);
  assert(row.scheme.ships.every(entry=>[13,14].includes(store.const.$ships[store.info.ships[entry.id].api_ship_id].api_stype)));
  const refreshed=recommendNormalEquipment(store,{scheme:row.scheme,area:'7-4',target:'O',routeKey:row.routeKey});
  const route=evaluateNormalRoute(store,{area:'7-4',target:'O',scheme:refreshed.scheme});
  const option=plans.recommendedOptions('7-4','O').find(item=>item.id==='7-4-resource-submarines');
  assert.equal(plans.optionPlanning(route,option).chance.probability,1);
  assert(resource.oilBauxite(store,refreshed.scheme).fuel>40,'replacement refit keeps resource-aware equipment');
});
test('2-4 nail fleet reaches G before its ordinary battle retreat',()=>{
  const store=storeFor([22,7,7,16,3,4]);
  for(const id of [2,3])store.const.$ships[id].api_maxeq=[18,12];
  for(const type of [7])store.const.$shipTypes[type].api_equip_type[8]=1;
  for(let id=101;id<=104;id++)add(store,id,200+id,'艦上攻撃機',8,{api_raig:9});
  for(let id=105;id<=110;id++)add(store,id,200+id,'甲標的',22,{api_raig:8});
  for(let id=111;id<=120;id++)add(store,id,200+id,'主砲',1,{api_houg:5});
  const result=recommendNormalFleet(store,{area:'2-4',target:'R1',routeKey:'guide:2-4-resource-nails',airGoal:'ignore'});
  const row=result.recommendations.find(item=>item.routeKey==='guide:2-4-resource-nails');assert(row,JSON.stringify(result.reason));
  assert.equal(row.pathChance.probability,1);assert.equal(row.resourceEstimate.kind,'nail');
  assert(row.profile.routePaths.every(path=>path.nodes.includes('G')&&path.nodes.at(-1)==='I'));
});
test('2-4 bucket and nail route recommends a valid fleet over both actual branches',()=>{
  const store=storeFor([11,11,18,16,13,14]);
  for(const id of [1,2,3])store.const.$ships[id].api_maxeq=[18,12];
  for(const type of [11,18])store.const.$shipTypes[type].api_equip_type[8]=1;
  for(let id=101;id<=106;id++)add(store,id,300+id,'艦上攻撃機',8,{api_raig:9});
  for(let id=107;id<=112;id++)add(store,id,167,'特二式内火艇',46);
  for(let id=201;id<=206;id++)add(store,id,13,'魚雷',5,{api_raig:5});
  const result=recommendNormalFleet(store,{area:'2-4',target:'R1',routeKey:'guide:2-4-resource-both',airGoal:'ignore'});
  const row=result.recommendations.find(item=>item.routeKey==='guide:2-4-resource-both');assert(row,JSON.stringify(result.reason));
  assert.equal(row.pathChance.probability,1);assert.equal(row.resourceEstimate.kind,'bucketNail');
  assert.deepEqual(row.profile.routePaths.map(path=>path.nodes.at(-1)).sort(),['A','I']);
  assert(row.resourceEstimate.extraBucketPossible,JSON.stringify({scheme:row.scheme,estimate:row.resourceEstimate,search:result.search}));
});
