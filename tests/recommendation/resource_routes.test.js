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
test('6-3 recon score uses aircraft and slot size rather than general LoS or improvements',()=>{
  const store=storeFor([16,3]);
  store.const.$ships[1].api_maxeq=[4,9];store.const.$ships[2].api_maxeq=[1,1];
  add(store,101,701,'水偵',10,{api_saku:6});add(store,102,702,'水爆',11,{api_saku:4});
  add(store,103,703,'大型飛行艇',41,{api_saku:12});add(store,104,704,'電探',12,{api_saku:99});
  const scheme={fleet:1,ships:[{id:1,slots:[101,102],ex:-1},{id:2,slots:[103,104],ex:-1}]};
  const expected=6*Math.pow(4,.25)+4*Math.pow(9,.25)+12;
  assert(Math.abs(resource.reconnaissanceScore(store,scheme)-expected)<1e-9);
  store.info.ships[1].api_slot=[101,102];store.info.ships[1].api_onslot=[0,1];
  assert.equal(resource.reconnaissanceScore(store,scheme),16);
});
test('6-3 nail expectation distinguishes failure, success and both great-success thresholds',()=>{
  assert.equal(resource.reconNailExpectation(0),0);
  assert.equal(resource.reconNailExpectation(12),.35);
  assert.equal(resource.reconNailExpectation(16),.7);
  assert.equal(resource.reconNailExpectation(35.2),2);
  assert.equal(resource.reconNailExpectation(50),2);
  assert.equal(resource.reconNailExpectation(NaN),null);
  assert(resource.reconNailExpectation(30)>resource.reconNailExpectation(20));
  assert(resource.reconNailExpectation(30)<2);
});
test('recon opener must preserve the scout, respect hull locks and use an available torpedo',()=>{
  const {reconOpeners}=require('../../src/recommendation/loadout/role_fits');
  const store=storeFor([21,3]);
  for(const id of [1,2])store.const.$ships[id].api_maxeq=[4,0];
  add(store,101,701,'水上偵察機',10,{api_saku:9});
  add(store,102,702,'電探',12);
  add(store,103,703,'甲標的',22,{api_raig:12});
  const roster=[1,2].map(id=>({id,stype:store.const.$ships[id].api_stype,ship:store.info.ships[id],master:store.const.$ships[id],available:true}));
  const ctx={roster,byId:new Map(roster.map(h=>[h.id,h]))};
  const base={scheme:{fleet:1,ships:[{id:1,slots:[101,102],ex:-1}]},scores:{openingTorpedoCount:0}};
  const run=(locks=[],inventory=availableEquipment(store))=>reconOpeners(store,[base],{
    ctx,inventory,lockedIds:new Set(locks),fit:(_,scheme)=>({scheme,scores:{openingTorpedoCount:1}})});
  assert.deepEqual(run()[0].scheme.ships,[{id:2,slots:[101,103],ex:-1}]);
  assert.deepEqual(run([1]),[]);
  assert.deepEqual(run([],[]),[]);
  store.const.$ships[2].api_maxeq=[1,0];
  assert.deepEqual(run(),[],'a loss of reconnaissance cannot be bought with a torpedo');
  assert.deepEqual(base.scheme.ships[0].slots,[101,102]);
});

test('6-3 resource finalists compare B wins per departure and preserve explicit S quests',t=>{
  const store=storeFor([16,3,2,2,2,2,2]);store.info.basic.api_level=1;
  for(const ship of Object.values(store.info.ships))ship.api_sakuteki=[100,100];
  store.const.$ships[1].api_maxeq=[4,4];store.info.ships[1].api_onslot=[4,4];
  add(store,101,701,'水上偵察機',10,{api_saku:9});add(store,102,702,'水上偵察機改',10,{api_saku:11});
  const build=last=>({fleet:1,ships:[1,2,3,4,5,last].map(id=>({id,slots:id===1?[101,102]:store.info.ships[id].api_slot.slice(),ex:-1}))});
  const option=plans.recommendedOptions('6-3','R1').find(row=>row.key==='guide:6-3-resource-recon');
  const row=last=>{const scheme=build(last);return {scheme,route:evaluateNormalRoute(store,{area:'6-3',target:'R1',scheme})};};
  const baseline=row(6),strong=row(7);
  let unavailable=false;
  t.mock.method(require('../../src/application/combat_assessment'),'assessCombat',({report,samples})=>{
    const good=report.scheme.ships.at(-1).id===7,completed=Math.floor(samples*(good?.75:.875));
    if(unavailable&&good)return {status:'unknown'};
    return {status:'estimated',balance:{rank:2},diagnostics:{journeys:{samples,completed},
      target:{visits:completed,bOrBetter:Math.floor(samples*(good?.7:.4)),sVictories:good?2:10}}};
  });
  assert.equal(resource.chooseReconFleet(store,[baseline,strong],baseline,option).scheme.ships.at(-1).id,7,
    'a higher B-win yield beats a higher arrival count');
  assert.equal(resource.chooseReconFleet(store,[baseline,strong],baseline,option,undefined,true).scheme.ships.at(-1).id,6,
    'a selected S-rank quest retains priority');
  const checked=[];
  t.mock.method(require('../../src/application/combat_assessment'),'assessCombat',({report,samples})=>{
    const challenger=report.scheme.ships.at(-1).id===7;
    if(samples===1024)checked.push(challenger);
    if(unavailable&&challenger)return {status:'unknown'};
    return {status:'estimated',balance:{rank:2},sortieScore:{value:challenger&&samples===1024?.7:.5},
      diagnostics:{journeys:{samples,completed:samples},target:{visits:samples,bOrBetter:samples,sVictories:10}}};
  });
  assert.equal(resource.chooseReconFleet(store,[baseline],baseline,option,undefined,false,[strong]),strong);
  assert.deepEqual(checked,[false,true]);
  unavailable=true;
  assert.equal(resource.chooseReconFleet(store,[baseline,strong],baseline,option).scheme.ships.at(-1).id,6,
    'an incomplete comparison retains the baseline');
});
test('6-3 selects the stronger same-remodel copy without overriding a fixed or excluded hull',t=>{
  const store=storeFor([16,3,2,2,2,2,3]);store.info.basic.api_level=1;
  for(const ship of Object.values(store.info.ships))ship.api_sakuteki=[100,100];
  store.info.ships[7].api_ship_id=store.info.ships[2].api_ship_id;
  store.info.ships[2].api_lv=35;store.info.ships[7].api_lv=94;
  store.const.$ships[1].api_maxeq=[12,12,12,12];store.const.$ships[1].api_slot_num=4;
  store.info.ships[1].api_slot=[-1,-1,-1,-1];store.info.ships[1].api_onslot=[12,12,12,12];
  for(let id=101;id<=104;id++)add(store,id,600+id,'水上偵察機',10,{api_saku:9});
  for(let id=110;id<=125;id++)add(store,id,600+id,'主砲',1,{api_houg:5});
  t.mock.method(require('../../src/application/combat_assessment'),'assessCombat',({report,samples})=>{
    const strong=report.scheme.ships.some(ship=>ship.id===7),completed=Math.floor(samples*.75);
    return {status:'estimated',balance:{rank:2},diagnostics:{journeys:{samples,completed},
      target:{visits:completed,sVictories:4,bOrBetter:Math.floor(samples*(strong?.7:.35))}}};
  });
  const args={area:'6-3',target:'R1',routeKey:'guide:6-3-resource-recon',airGoal:'ignore',fixedShipIds:[1,3,4,5,6]};
  const ids=options=>recommendNormalFleet(store,options).recommendations[0].scheme.ships.map(ship=>ship.id);
  assert(ids(args).includes(7));
  assert(ids({...args,excludedShipIds:[7]}).includes(2));
  assert(ids({...args,fixedShipIds:[...args.fixedShipIds,2]}).includes(2));
});
test('6-3 compares stronger destroyers without displacing pinned ships',t=>{
  const store=storeFor([16,3,2,2,2,2,2]);store.info.basic.api_level=1;
  for(const ship of Object.values(store.info.ships))ship.api_sakuteki=[100,100];
  store.info.ships[3].api_lv=35;store.info.ships[7].api_lv=95;
  Object.assign(store.info.ships[7],{api_karyoku:[75,75],api_raisou:[95,95],api_soukou:[50,50]});
  store.const.$ships[1].api_maxeq=[12,12,12,12];store.const.$ships[1].api_slot_num=4;
  store.info.ships[1].api_slot=[-1,-1,-1,-1];store.info.ships[1].api_onslot=[12,12,12,12];
  for(let id=101;id<=104;id++)add(store,id,600+id,'水上偵察機',10,{api_saku:9});
  for(let id=110;id<=125;id++)add(store,id,600+id,'主砲',1,{api_houg:5});
  t.mock.method(require('../../src/application/combat_assessment'),'assessCombat',({report,samples})=>{
    const strong=report.scheme.ships.some(ship=>ship.id===7),completed=Math.floor(samples*.75);
    return {status:'estimated',balance:{rank:2},diagnostics:{journeys:{samples,completed},
      target:{visits:completed,sVictories:4,bOrBetter:Math.floor(samples*(strong?.7:.35))}}};
  });
  const args={area:'6-3',target:'R1',routeKey:'guide:6-3-resource-recon',airGoal:'ignore',fixedShipIds:[1,2,4,5,6]};
  const ids=options=>recommendNormalFleet(store,options).recommendations[0].scheme.ships.map(ship=>ship.id);
  assert(ids(args).includes(7));
  assert(ids({...args,fixedShipIds:[...args.fixedShipIds,3]}).includes(3));
});
test('6-3 resource one-click selects the double-recon route and considers owned scouts',()=>{
  const store=storeFor([16,3,2,2,2,2]);store.info.basic.api_level=1;
  for(const ship of Object.values(store.info.ships))ship.api_sakuteki=[100,100];
  store.const.$ships[1].api_maxeq=[12,12,12,12];store.const.$ships[1].api_slot_num=4;
  store.info.ships[1].api_slot=[-1,-1,-1,-1];store.info.ships[1].api_onslot=[12,12,12,12];
  for(let id=101;id<=104;id++)add(store,id,600+id,'水上偵察機',10,{api_saku:9});
  for(let id=110;id<=125;id++)add(store,id,600+id,'主砲',1,{api_houg:5});
  const result=recommendNormalFleet(store,{area:'6-3',target:'R1',routeKey:'guide:6-3-resource-recon',airGoal:'ignore'});
  const row=result.recommendations.find(item=>item.routeKey==='guide:6-3-resource-recon');
  assert(row,JSON.stringify(result.reason));
  assert.equal(row.pathChance.probability,1);
  assert(row.resourceEstimate.reconnaissanceScore>0,JSON.stringify(row.scheme));
  assert.deepEqual(row.profile.routePaths[0].nodes,['A','C','E','G','H','J']);
});
test('6-3 autofill compares the unlocked equipped fleet and respects excluded hulls and equipment holds',t=>{
  const store=storeFor([16,3,2,2,2,2,2]);
  store.info.basic.api_level=1;
  const ids=[1,2,3,4,5,6];
  store.info.fleets[0].api_ship=ids;
  for(const ship of Object.values(store.info.ships))ship.api_sakuteki=[100,100];
  store.const.$ships[1].api_maxeq=[4,4];
  store.info.ships[1].api_onslot=[4,4];
  add(store,101,701,'水上偵察機',10,{api_saku:9});
  add(store,102,702,'水上偵察機改',10,{api_saku:11});
  for(let id=110;id<=126;id++)add(store,id,600+id,'主砲',1,{api_houg:5});
  store.info.ships[1].api_slot=[110,101];
  const equipped={fleet:1,ships:ids.map(id=>({id,slots:store.info.ships[id].api_slot.slice(),ex:-1}))};
  const same=scheme=>JSON.stringify(scheme)===JSON.stringify(equipped);
  const simulated=[];
  let strongerAlternative=false;
  t.mock.method(require('../../src/application/combat_assessment'),'assessCombat',({report,samples})=>{
    simulated.push(report.scheme);
    const completed=same(report.scheme)?Math.floor(samples*.75):strongerAlternative?samples:samples/2;
    return {status:'estimated',balance:{rank:2},diagnostics:{journeys:{completed,samples},target:{visits:completed,sVictories:4,bOrBetter:completed}}};
  });
  const args={area:'6-3',target:'R1',fleet:1,airGoal:'ignore'};
  assert.deepEqual(recommendNormalFleet(store,args).recommendations[0].scheme,equipped);
  assert(simulated.some(same)&&simulated.some(s=>!same(s)));
  assert.deepEqual(recommendNormalEquipment(store,{...args,scheme:equipped,routeKey:'guide:6-3-resource-recon'}).scheme,equipped);
  strongerAlternative=true;
  const improved=recommendNormalFleet(store,args).recommendations[0].scheme;
  assert(!same(improved));
  assert(resource.reconnaissanceScore(store,improved)>=resource.reconnaissanceScore(store,equipped));
  const held={id:1,pin:true,holdPosition:false,keep:{0:true},slots:[101,-1],ex:-1};
  const changed=recommendNormalFleet(store,{...args,excludedShipIds:[6],heldSlots:[held],fixedShipIds:[1]}).recommendations[0];
  assert(changed&&!changed.scheme.ships.some(s=>s.id===6));
  assert.equal(changed.scheme.ships.find(s=>s.id===1).slots[0],101);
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
