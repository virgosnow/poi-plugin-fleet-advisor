'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model');
const {recommendPractice}=require('../../src/recommendation/practice');
test('practice refit preserves the specified ships and held equipment without adding training targets',()=>{
 const store=fixture();store.const.$shipTypes[2]={api_equip_type:{1:1,2:1}};store.const.$shipTypes[3]={api_equip_type:{1:1,2:1}};
 for(const [master,type] of [[100,2],[101,1]]){
  store.const.$equips[master]={api_id:master,api_name:`测试装备${master}`,api_type:[0,0,type,type],api_houg:7};
  for(let i=0;i<3;i++){const id=master*10+i;store.info.equips[id]={api_id:id,api_slotitem_id:master,api_level:0};}
 }
 const first={...W.entry(store,1),pin:true,slots:[1000,-1],keep:{0:true}},second={...W.entry(store,3),pin:true};
 const result=recommendPractice(store,{fleet:1,slots:[first,second],capacity:2,trainingShipIds:[],equipmentOnly:true,
   opponent:{ships:[{masterId:1,level:50}]}});
 assert.deepEqual(result.scheme.ships.map(ship=>ship.id),[1,3]);assert.equal(result.scheme.ships[0].slots[0],1000);
 assert(result.scheme.ships.flatMap(ship=>ship.slots).filter(id=>id>0).length>1,'the remaining slots receive available equipment');
});
test('practice refit saves rare weapons only when combat forecast remains comparable',()=>{
 const store=fixture();store.const.$shipTypes[2]={api_equip_type:{1:1}};
 store.const.$ships[2].api_ctype=1;store.const.$ships[2].api_aftershipid='0';
 store.const.$equips[1]={api_id:1,api_name:'稀有炮',api_type:[0,0,1,1],api_houg:10,api_rare:8};
 store.const.$equips[2]={api_id:2,api_name:'普通炮',api_type:[0,0,1,1],api_houg:9,api_rare:1};
 for(const [id,master] of [[5000,1],[5001,1],[5010,2],[5011,2],[5012,2],[5013,2]])store.info.equips[id]={api_id:id,api_slotitem_id:master,api_level:0};
 const forecast=require('../../src/domain/combat/practice_forecast'),xp=require('../../src/domain/combat/practice_experience'),resources=require('../../src/domain/combat/practice_resources');
 const originals=[forecast.estimate,xp.estimateFromScenarios,resources.estimate];let weaker=false;
 try{
  forecast.estimate=(_store,scheme,_enemy,{samples})=>({status:'estimated',samples,rows:[{label:weaker&&!scheme.ships[0].slots.includes(5000)?'D':'S',count:samples}],xpScenarios:[]});
  xp.estimateFromScenarios=()=>({status:'estimated',expectedTotal:100,expectedPerShip:[100]});
  resources.estimate=()=>({status:'known',fuel:0,ammoDay:0,ammoNight:0,bauxite:{max:0}});
  const first={...W.entry(store,2),pin:true},args={fleet:1,slots:[first],capacity:1,trainingShipIds:[],equipmentOnly:true,opponent:{ships:[{masterId:1,level:50}]}};
  const fit=recommendPractice(store,args);assert(!fit.scheme.ships[0].slots.includes(5000));assert(!fit.scheme.ships[0].slots.includes(5001),'multiple eligible rare items can be released within the shared budget');
  weaker=true;const guarded=recommendPractice(store,args);assert(guarded.scheme.ships[0].slots.includes(5000),'loss in forecast must prevent replacement');
  weaker=false;store.const.$equips[1].api_houm=5;
  assert(recommendPractice(store,args).scheme.ships[0].slots.includes(5000),'the fixed-hit forecast must not hide an accuracy loss');
  store.const.$equips[1].api_houm=0;
  first.slots=[5000,-1];first.keep={0:true};weaker=false;
  assert.equal(recommendPractice(store,args).scheme.ships[0].slots[0],5000,'manual equipment stays fixed');
 }finally{[forecast.estimate,xp.estimateFromScenarios,resources.estimate]=originals;}
});
