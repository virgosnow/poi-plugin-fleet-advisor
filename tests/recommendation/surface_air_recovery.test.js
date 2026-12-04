'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {recoverSurfaceAir,waterOnlyBattleships,battleshipsNeedingObservation,fighterHeavyCruisers,preservesGroundEquipment}=require('../../src/recommendation/loadout/surface_air_recovery');
function setup(){
 const store=require('../helpers/workbench_fixture')(),ship=store.info.ships[1],master=store.const.$ships[1];
 Object.assign(master,{api_stype:9,api_slot_num:5,api_maxeq:[5,5,5,8,5]});ship.api_slot=[101,102,103,104,105];
 store.const.$shipTypes[9]={api_equip_type:{3:1,10:1,45:1}};
 for(const [id,type] of [[101,45],[102,45],[103,45],[104,45],[105,45],[106,3],[107,3],[108,10]]){
  store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
  store.const.$equips[id]={api_id:id,api_name:'装备'+id,api_type:[0,0,type,type],api_houg:type===3?10:0};
 }
 const scheme={fleet:1,ships:[{id:1,slots:ship.api_slot.slice(),ex:-1}]};
 const inventory=Object.values(store.info.equips).filter(item=>store.const.$equips[item.api_slotitem_id])
   .map(item=>({id:item.api_id,master:store.const.$equips[item.api_slotitem_id]}));
 const route={area:'1-1',ships:[],probability:1},option={nodes:['A']};
 const scores={openingTorpedoCount:0,groundAttack:{bonus:0},antiAirDefense:{value:0}};
 const base={scheme,route,scores};
 return {store,scheme,inventory,route,option,base,scores};
}
function reading(guns,{worse=false,unknown=false}={}){
 if(unknown)return {status:'unknown'};
 const completed=guns?(worse?25:35):31,flagship=guns?4:0;
 return {status:'estimated',path:['A'],balance:{ratio:guns?(worse?.2:.48):.32},diagnostics:{
  journeys:{samples:64,completed},target:{id:'A',visits:completed,sVictories:0,flagshipSunk:flagship}}};
}
test('surface recovery compares actual battle references and protects held equipment',()=>{
 const f=setup(),run=(extra={})=>recoverSurfaceAir({...f,heldSlots:extra.heldSlots||[],
  preservesAir:()=>true,
  makeTrial:scheme=>({scheme,route:f.route,scores:f.scores}),valid:()=>true,scoreFor:row=>row.scores,
  assess:({report})=>reading(!waterOnlyBattleships(f.store,report.scheme).length,extra)});
 assert.equal(waterOnlyBattleships(f.store,f.scheme).length,1);
 const result=run();assert.notEqual(result,f.base);assert.equal(waterOnlyBattleships(f.store,result.scheme).length,0);
 assert.equal(run({worse:true}),f.base,'a weaker route outcome must not win');
 assert.equal(run({unknown:true}),f.base,'missing battle evidence must not be treated as improvement');
 assert.equal(run({heldSlots:[{id:1,keep:{0:true,1:true,2:true,3:true,4:true}}]}),f.base,'manual water fighters remain held');
});
test('both sides of the comparison use the same planned land-base waves',()=>{
 const f=setup(),bases=[{areaId:1,rid:1,targets:['A','A'],slots:[]}],seen=[];
 const result=recoverSurfaceAir({...f,landBases:bases,preservesAir:()=>true,makeTrial:scheme=>({scheme,route:f.route,scores:f.scores}),
  valid:()=>true,scoreFor:row=>row.scores,assess:args=>{seen.push(args.landBases);return reading(!waterOnlyBattleships(f.store,args.report.scheme).length);}});
 assert.notEqual(result,f.base);assert(seen.length>=2);assert(seen.every(value=>value===bases));
 assert.deepEqual(bases[0].targets,['A','A']);
});
test('surface recovery keeps an achieved boss air goal even when enroute parity and sampled combat improve',()=>{
 const f=setup();f.base.scores={...f.scores,airRankingTier:3};
 const run=tier=>recoverSurfaceAir({...f,preservesAir:()=>true,valid:()=>true,scoreFor:r=>r.scores,
   makeTrial:scheme=>({scheme,route:f.route,scores:{...f.scores,airRankingTier:tier}}),
   assess:({report})=>reading(!waterOnlyBattleships(f.store,report.scheme).length)});
 assert.equal(run(0),f.base);assert.equal(run(2),f.base);
 assert.notEqual(run(3),f.base);
});
test('gun-armed battleship without a fighter can gain spotting when the comparison supports it',()=>{
 const f=setup();
 for(const id of [109,110,111]){
  f.store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
  f.store.const.$equips[id]={api_id:id,api_name:'辅助'+id,api_type:[0,0,12,12]};
 }
 f.scheme.ships[0].slots=[106,107,109,110,111];
 const run=extra=>recoverSurfaceAir({...f,heldSlots:extra?.heldSlots||[],
  preservesAir:()=>true,
  makeTrial:scheme=>({scheme,route:f.route,scores:f.scores}),valid:()=>true,scoreFor:row=>row.scores,
  assess:({report})=>reading(!battleshipsNeedingObservation(f.store,report.scheme).length,extra)});
 assert.deepEqual(battleshipsNeedingObservation(f.store,f.scheme),[1]);
 const fit=run();assert.notEqual(fit,f.base);
 assert.deepEqual(battleshipsNeedingObservation(f.store,fit.scheme),[]);
 assert(fit.scheme.ships[0].slots.includes(108),'scout is assigned to the battleship');
 assert.equal(run({worse:true}),f.base,'a worse battle result must not win');
 assert.equal(run({unknown:true}),f.base,'unknown assessment must not fabricate an improvement');
 assert.equal(run({heldSlots:[{id:1,keep:{0:true,1:true,2:true,3:true,4:true}}]}),f.base,'locked equipment is retained');
});
test('fighter-heavy cruiser is compared with a surface fit using the chosen land bases',()=>{
 const f=setup(),master=f.store.const.$ships[1];
 Object.assign(master,{api_stype:6,api_slot_num:4,api_maxeq:[2,2,7,3]});
 f.store.const.$shipTypes[6]={api_equip_type:{2:1,10:1,22:1,45:1}};
 for(const id of [106,107])f.store.const.$equips[id].api_type=[0,0,2,2];
 f.store.info.equips[109]={api_id:109,api_slotitem_id:109,api_level:0};
 f.store.const.$equips[109]={api_id:109,api_name:'甲標的 甲型',api_type:[0,0,22,22],api_raig:10};
 f.inventory.push({id:109,master:f.store.const.$equips[109]});
 f.scheme.ships[0].slots=[101,102,103,104];
 const bases=[{areaId:1,rid:1,targets:['A','A'],slots:[]}],seen=[];
 const run=extra=>recoverSurfaceAir({...f,landBases:extra?.noBases?[]:bases,heldSlots:extra?.heldSlots||[],
  preservesAir:()=>true,
  makeTrial:scheme=>({scheme,route:f.route,scores:f.scores}),valid:()=>true,scoreFor:row=>row.scores,
  assess:args=>{seen.push(args.landBases);return reading(!fighterHeavyCruisers(f.store,args.report.scheme).length,extra);}});
 assert.deepEqual(fighterHeavyCruisers(f.store,f.scheme),[1]);
 const result=run();assert.notEqual(result,f.base);
 assert.deepEqual(fighterHeavyCruisers(f.store,result.scheme),[]);
 assert(result.scheme.ships[0].slots.includes(109),'opening torpedo is considered');
 assert(seen.length>=2&&seen.every(value=>value===bases),'same actual land-base plan on both sides');
 assert.equal(run({worse:true}),f.base,'worse combat stays rejected');
 assert.equal(run({unknown:true}),f.base,'unknown combat stays rejected');
 assert.notEqual(run({noBases:true}),f.base,'cruiser tradeoff also works without land bases');
 assert.equal(run({heldSlots:[{id:1,keep:{0:true,1:true,2:true,3:true}}]}),f.base,'locked equipment is preserved');
 f.scheme.ships[0].slots=[106,109,101,108];
 assert.deepEqual(fighterHeavyCruisers(f.store,f.scheme),[1],'a single water fighter can also crowd out a second gun');
 assert.notEqual(run(),f.base,'the existing fighter and torpedo do not block a better balanced candidate');
});
test('successive surface improvements keep the first ship while repairing the second',()=>{
 const f=setup(),master=f.store.const.$ships[1];
 Object.assign(master,{api_stype:6,api_slot_num:4,api_maxeq:[2,2,7,3]});
 f.store.const.$shipTypes[6]={api_equip_type:{2:1,10:1,22:1,45:1}};
 for(const id of [106,107])f.store.const.$equips[id].api_type=[0,0,2,2];
 for(const [id,type,name] of [[201,45,'fighter'],[202,45,'fighter'],[203,45,'fighter'],[204,45,'fighter'],
  [110,2,'gun'],[111,2,'gun'],[112,10,'scout'],[109,22,'甲標的 甲型'],[113,22,'甲標的 甲型']]){
  f.store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
  f.store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,type],api_houg:type===2?10:0,api_raig:type===22?10:0};
  f.inventory.push({id,master:f.store.const.$equips[id]});
 }
 f.store.info.ships[2]={...f.store.info.ships[1],api_id:2,api_slot:[201,202,203,204]};
 f.scheme.ships[0].slots=[101,102,103,104];f.scheme.ships.push({id:2,slots:[201,202,203,204],ex:-1});
 const bases=[{areaId:1,rid:1,targets:['A','A'],slots:[]}];
 const result=recoverSurfaceAir({...f,landBases:bases,preservesAir:()=>true,makeTrial:scheme=>({scheme,route:f.route,scores:f.scores}),
  valid:()=>true,scoreFor:row=>row.scores,assess:({report})=>{
   const fixed=2-fighterHeavyCruisers(f.store,report.scheme).length,visits=30+fixed*3;
   return {status:'estimated',path:['A'],balance:{ratio:1+fixed},diagnostics:{journeys:{samples:64,completed:visits},
    target:{id:'A',visits,sVictories:fixed,flagshipSunk:fixed}}};
  }});
 assert.deepEqual(fighterHeavyCruisers(f.store,result.scheme),[]);
 assert(result.scheme.ships.every(entry=>entry.slots.some(id=>[109,113].includes(id))),
  'both ships retain their recovered torpedo role');
});
test('ground operations retain dedicated gear on its original ship',()=>{
 const f=setup();f.store.info.equips[110]={api_id:110,api_slotitem_id:110};
 f.store.const.$equips[110]={api_id:110,api_name:'WG42 (Wurfgerät 42)',api_type:[0,0,37,30]};
 const before={ships:[{id:1,slots:[101,102,110],ex:-1}]};
 const removed={ships:[{id:1,slots:[101,102,103],ex:-1}]};
 const reordered={ships:[{id:1,slots:[110,102,101],ex:-1}]};
 assert(!preservesGroundEquipment(f.store,before,removed,true));
 assert(preservesGroundEquipment(f.store,before,reordered,true));
 assert(preservesGroundEquipment(f.store,before,removed,false));
});
