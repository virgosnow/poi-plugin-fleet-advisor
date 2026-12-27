'use strict';
require('../fixtures/quests/historical');
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {recommendPractice}=require('../../src/recommendation/practice');
const {resolvePracticeCodes}=require('../../src/domain/quests/practice_quests');
const {createQuestChecker}=require('../../src/recommendation/quest_constraints');
function scenario(){
 const store=fixture(),templateShip=store.info.ships[1],templateMaster=store.const.$ships[1];store.info.ships={};store.const.$ships={};
 const rows=[
  ['Atlanta','atlanta',3,11],['武蔵改二','むさし',9,97],['武蔵','むさし',9,12],['大和改二重','やまと',10,97],['大和','やまと',9,9],
  ['天津風改二','あまつかぜ',2,75],['雪風改','ゆきかぜ',2,98],['時津風改','ときつかぜ',2,60],['初風改','はつかぜ',2,20],['鹿島改','かしま',21,68],['翔鶴改二甲','しょうかく',18,124]
 ];
 rows.forEach(([name,reading,type,level],i)=>{const id=i+1;store.const.$ships[id]={...templateMaster,api_id:id,api_name:name,api_yomi:reading,api_stype:type,api_slot_num:2,api_maxeq:[0,0],api_aftershipid:'0'};
  store.info.ships[id]={...templateShip,api_id:id,api_ship_id:id,api_lv:level,api_locked:1,api_nowhp:30,api_maxhp:30,api_soukou:[20,30],api_slot:[-1,-1],api_onslot:[0,0]};store.const.$shipTypes[type]={api_equip_type:{}};});
 store.const.$ships[100]={api_id:100,api_name:'对手',api_stype:2,api_souk:[10,20]};
 return store;
}
function yearEndScenario(t){
 t.mock.method(Date,'now',()=>Date.parse('2026-12-27T12:00:00Z'));
 const store=scenario();
 for(const id of [6,7])store.const.$ships[id].api_stype=1;
 store.const.$shipTypes[1]={api_equip_type:{}};
 for(const type of Object.values(store.const.$shipTypes))type.api_equip_type[23]=1;
 store.const.$equips[42]={api_id:42,api_name:'応急修理要員',api_type:[0,0,23,14]};
 for(const id of [201,202,203])store.info.equips[id]={api_id:id,api_slotitem_id:42,api_locked:id===201?1:0,api_level:0};
 return store;
}
test('practice equips two unlocked teams before simulation, including on fixed-hull refits',t=>{
 const store=yearEndScenario(t),before=JSON.stringify(store);
 const args={fleet:1,questCodes:['2612C1'],trainingShipIds:[],opponent:{level:120,ships:[{masterId:100,level:118}]}};
 const forecast=require('../../src/domain/combat/practice_forecast');
 const seen=[],flags=new Set();
 t.mock.method(forecast,'estimate',(_s,scheme)=>{
   flags.add(scheme.ships[0].id);
   seen.push(scheme.ships[0].slots);
   return {status:'estimated',samples:1,rows:[{label:'S',count:1}],xpScenarios:[{rank:'S',ownHp:scheme.ships.map(()=>30),mvpIndex:0}]};
 });
 const {scheme}=recommendPractice(store,args);
 assert(scheme.ships.some(s=>s.id===6)&&scheme.ships.some(s=>s.id===7));
 assert.deepEqual(scheme.ships[0].slots,[202,203]);
 const {evaluateQuestFleet}=require('../../src/application/quest_queries');
 assert(evaluateQuestFleet(store,scheme,args.questCodes,'practice').met);
 const locked={...scheme,ships:[{...scheme.ships[0],slots:[201,203]},...scheme.ships.slice(1)]};
 assert.equal(evaluateQuestFleet(store,locked,args.questCodes,'practice').met,false);
 assert(seen.length>1);
 assert(scheme.ships.every(ship=>flags.has(ship.id)),'automatic flagship swaps refit the new secretary before comparison');
 for(const slots of seen)assert.deepEqual(slots,[202,203]);
 const slots=[{id:6,pin:true,slots:[203,-1],keep:{0:true}},{id:7,pin:true}];
 const refit={...args,slots,equipmentOnly:true,capacity:2,opponent:null};
 assert.deepEqual(recommendPractice(store,refit).scheme.ships[0].slots,[203,202]);
 assert.deepEqual(recommendPractice(store,{...refit,questCodes:[]}).scheme.ships[0].slots,[203,-1]);
 assert.throws(()=>recommendPractice(store,{...refit,slots:[{...slots[0],slots:[201,-1]},slots[1]]}),/保留.*冲突/);
 assert.equal(JSON.stringify(store),before);
});
test('practice secretary requirements respect borrowing, equipment locks, slot count and the actual first fleet',t=>{
 const store=yearEndScenario(t),slots=[{id:6,pin:true},{id:7,pin:true}];
 const args={slots,capacity:2,questCodes:['2612C1'],settings:{borrowIdleShips:false,borrowFleetShips:false}};
 store.info.ships[2].api_slot=[202,203];
 assert.throws(()=>recommendPractice(store,args),/未上锁的装备数量/);
 assert.deepEqual(recommendPractice(store,{...args,settings:{borrowIdleShips:true}}).scheme.ships[0].slots,[202,203]);
 assert.throws(()=>recommendPractice(store,{...args,fleet:2}),/第一舰队/);
 store.info.fleets[0].api_ship=[2];
 assert.deepEqual(recommendPractice(store,{...args,fleet:2}).scheme.ships[0].slots,[-1,-1]);
 store.info.ships[2].api_slot=[-1,-1];
 delete store.info.equips[203].api_locked;
 assert.throws(()=>recommendPractice(store,args),/未上锁的装备数量/);
 store.info.equips[203].api_locked=0;
 store.const.$ships[6].api_slot_num=1;
 assert.throws(()=>recommendPractice(store,args),/槽不足/);
});
function sauryScenario(){
 const store=scenario(),names=['曙改','天霧','村雨改二','大潮改二','山汐丸','狭霧','Béarn','しまね丸','无关舰'];
 names.forEach((name,index)=>{const id=30+index;store.const.$ships[id]={...store.const.$ships[6],api_id:id,api_name:name,api_yomi:name,api_aftershipid:'0'};
   store.info.ships[id]={...store.info.ships[6],api_id:id,api_ship_id:id,api_lv:60,api_locked:1};});
 store.info.fleets[0].api_ship=[31,34,35,36];return store;
}
test('practice quest failure identifies a required ship excluded for being in another fleet',async()=>{
 const store=scenario();
 for(const [index,name] of ['磯波改','浦波改','綾波改二','敷波改'].entries()){
  const id=40+index;store.const.$ships[id]={...store.const.$ships[6],api_id:id,api_name:name,api_yomi:name,api_aftershipid:'0'};
  store.info.ships[id]={...store.info.ships[6],api_id:id,api_ship_id:id,api_lv:60,api_locked:1};
 }
 store.info.fleets[1].api_ship=[42];store.info.fleets[1].api_mission=[0,0];
 const args={fleet:1,capacity:6,trainingShipIds:[],questCodes:['P339']},original=JSON.stringify(store);
 const check=error=>{assert.equal(error.code,'PRACTICE_QUEST_NO_FLEET');
  assert.deepEqual(error.details.excludedFleetShips,[{id:42,masterId:42,name:'綾波改二',level:60,fleet:2,
    requirementKey:JSON.stringify([{kind:'ship',name:'綾波'},1,null])}]);return true;};
 assert.throws(()=>recommendPractice(store,args),check);
 const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
 const worker=new RecommendationWorker({getDiagnostics:()=>null});
 try{await assert.rejects(worker.run('recommendPracticeFleet',store,args),check);}finally{await worker.dispose();}
 const result=recommendPractice(store,{...args,settings:{excludeFleetShips:false}});
 assert(result.scheme.ships.some(ship=>ship.id===42));
 assert.equal(JSON.stringify(store),original);
});
test('2611C2 can use the target fleet while excluding other fleets',()=>{
 const store=sauryScenario();
 // Exactly three task ships are idle and unlocked by the normal settings.
 delete store.info.ships[37];
 const original=JSON.stringify(store),args={fleet:1,capacity:6,trainingShipIds:[],questCodes:['2611C2']};
 const automatic=recommendPractice(store,args);
 assert(createQuestChecker(store,resolvePracticeCodes(args.questCodes))(automatic.scheme));
 assert(automatic.scheme.ships.some(ship=>[31,34,35,36].includes(ship.id)));
 assert.throws(()=>recommendPractice(store,{...args,fleet:2}),/未找到.*演习任务/);
 const manual={id:31,pin:true,slots:[-1,-1],ex:-1,keep:{}};
 const candidate=recommendPractice(store,{...args,slots:[manual,null,null,null,null,null]});
 assert(createQuestChecker(store,resolvePracticeCodes(args.questCodes))(candidate.scheme));
 assert.equal(candidate.scheme.ships[0].id,31);assert.equal(JSON.stringify(store),original);
});
test('both updated saury practice quests can be satisfied together',()=>{
 const store=sauryScenario();
 for(const [id,name] of [[39,'敷波'],[40,'夕立改二'],[41,'朧'],[42,'時雨改二']]){
  store.const.$ships[id]={...store.const.$ships[30],api_id:id,api_name:name,api_yomi:name,api_aftershipid:'0'};
  store.info.ships[id]={...store.info.ships[30],api_id:id,api_ship_id:id};
 }
 const args={fleet:1,capacity:6,trainingShipIds:[],questCodes:['2611C2','2611C3']};
 const result=recommendPractice(store,args),requirements=resolvePracticeCodes(args.questCodes);
 assert(createQuestChecker(store,requirements)(result.scheme));
 assert(result.scheme.ships.length>=4);
});
test('more than six training choices restrict task search to that pool and may reorder the flagship',()=>{
 const store=sauryScenario(),pool=[38,30,31,32,33,34,35,36],before=JSON.stringify(store);
 const result=recommendPractice(store,{fleet:1,capacity:6,trainingShipIds:pool,questCodes:['2611C2']});
 assert(result.scheme.ships.every(row=>pool.includes(row.id)));
 assert(createQuestChecker(store,resolvePracticeCodes(['2611C2']))(result.scheme));
 assert.notEqual(result.scheme.ships[0].id,38,'the task can choose a required flagship rather than pinning the first candidate');
 assert.equal(JSON.stringify(store),before);
});
test('a large training pool may produce a smaller task fleet when some selected ships are unavailable',()=>{
 const store=sauryScenario(),pool=[30,31,32,33,34,35,36,37];
 store.info.fleets[1].api_mission=[1,1,0];store.info.fleets[1].api_ship=[34,35,36,37];
 const result=recommendPractice(store,{fleet:1,capacity:6,trainingShipIds:pool,questCodes:['2611C2']});
 assert.equal(result.scheme.ships.length,4);assert(result.scheme.ships.every(row=>[30,31,32,33].includes(row.id)));
 assert(createQuestChecker(store,resolvePracticeCodes(['2611C2']))(result.scheme));
});
test('large training pools never auto-select outside ships and still honor explicit pins',()=>{
 const store=sauryScenario(),pool=[30,31,32,33,34,35,36,37];
 store.info.ships[30].api_lv=99;store.info.ships[31].api_locked=0;
 const manual={id:32,pin:true,slots:[-1,-1],ex:-1,keep:{}};
 const prior={id:38,pin:false,slots:[-1,-1],ex:-1,keep:{}};
 const result=recommendPractice(store,{trainingShipIds:pool,slots:[manual,prior,null,null,null,null]});
 assert.equal(result.scheme.ships[0].id,32);assert(result.scheme.ships.every(ship=>pool.includes(ship.id)));
 assert.throws(()=>recommendPractice(store,{trainingShipIds:pool,slots:[{...manual,id:38}]}),error=>error.code==='PRACTICE_TRAINING_POOL_CONFLICT');
});
test('task search can choose a different training candidate when fixed ships leave fewer free positions',()=>{
 const store=sauryScenario(),fixed=id=>({id,pin:true,slots:[-1,-1],ex:-1,keep:{}});
 const slots=[null,null,null,null,fixed(1),fixed(2)],targets=[38,30,31,32,33];
 const result=recommendPractice(store,{fleet:1,capacity:6,slots,trainingShipIds:targets,questCodes:['2611C2']});
 assert(createQuestChecker(store,resolvePracticeCodes(['2611C2']))(result.scheme));
 assert.deepEqual(result.scheme.ships.slice(4).map(ship=>ship.id),[1,2]);
 assert(!result.scheme.ships.some(ship=>ship.id===38),'the unrelated first preference does not block the task');
});
test('Harusame practice recommendation puts her in the flagship position and supplies three named companions',()=>{
 const store=scenario(),forecast=require('../../src/domain/combat/practice_forecast'),resources=require('../../src/domain/combat/practice_resources'),old=[forecast.estimate,resources.estimate];
 ['春雨改二','村雨改二','夕立改二','五月雨改','白露改二'].forEach((name,i)=>{
   const id=20+i;store.const.$ships[id]={...store.const.$ships[6],api_id:id,api_name:name,api_yomi:name};
   store.info.ships[id]={...store.info.ships[6],api_id:id,api_ship_id:id};
 });
 try{
  forecast.estimate=(_s,scheme)=>({status:'estimated',samples:1,rows:[{label:'S',count:1}],xpScenarios:[{rank:'S',ownHp:scheme.ships.map(()=>30),mvpIndex:0}]});
  resources.estimate=()=>({status:'known',fuel:100,ammoDay:100,ammoNight:100,bauxite:{max:0}});
  const result=recommendPractice(store,{fleet:1,capacity:6,slots:Array(6).fill(null),questCodes:['P371'],opponent:{level:120,ships:[{masterId:100,level:118}]}});
  assert.equal(result.scheme.ships[0].id,20);assert(createQuestChecker(store,resolvePracticeCodes(['P371']))(result.scheme));
 }finally{[forecast.estimate,resources.estimate]=old;}
});
test('two practice quests consider a training cruiser and low-level same-family task ships',()=>{
 const store=scenario(),forecast=require('../../src/domain/combat/practice_forecast'),resources=require('../../src/domain/combat/practice_resources'),old=[forecast.estimate,resources.estimate];
 const args={fleet:1,capacity:6,slots:Array(6).fill(null),trainingShipIds:[1],questCodes:['P357','P368'],opponent:{level:120,ships:[{masterId:100,level:118}]}};
 try{
  forecast.estimate=(_s,scheme)=>({status:'estimated',samples:1,rows:[{label:'S',count:1}],xpScenarios:[{rank:'S',ownHp:scheme.ships.map(()=>30),mvpIndex:0}]});
  resources.estimate=()=>({status:'known',fuel:100,ammoDay:100,ammoNight:100,bauxite:{max:0}});
  const result=recommendPractice(store,args),ids=result.scheme.ships.map(x=>x.id);
  assert(createQuestChecker(store,resolvePracticeCodes(args.questCodes))(result.scheme));assert.equal(ids[0],1);
  assert(ids.includes(3),'level 12 Musashi is included');assert(ids.includes(5),'level 9 Yamato is included');assert(ids.includes(10),'Kashima supplies the training bonus');
  assert(!ids.includes(2)&&!ids.includes(4),'avoid using the near-maxed alternatives when success is equivalent');
 }finally{[forecast.estimate,resources.estimate]=old;}
});
test('a trainer is not selected when its candidate loses the exercise',()=>{
 const store=scenario(),forecast=require('../../src/domain/combat/practice_forecast'),resources=require('../../src/domain/combat/practice_resources'),old=[forecast.estimate,resources.estimate];
 const args={fleet:1,capacity:6,slots:Array(6).fill(null),trainingShipIds:[1],questCodes:['P357','P368'],opponent:{level:120,ships:[{masterId:100,level:118}]}};
 try{
  forecast.estimate=(_s,scheme)=>{const rank=scheme.ships.some(x=>x.id===10)?'D':'S';return {status:'estimated',samples:1,rows:[{label:rank,count:1}],xpScenarios:[{rank,ownHp:scheme.ships.map(()=>30),mvpIndex:0}]};};
  resources.estimate=()=>({status:'known',fuel:100,ammoDay:100,ammoNight:100,bauxite:{max:0}});
  const result=recommendPractice(store,args);assert(createQuestChecker(store,resolvePracticeCodes(args.questCodes))(result.scheme));
  assert(!result.scheme.ships.some(x=>x.id===10),'the XP bonus cannot displace a winning fleet');
 }finally{[forecast.estimate,resources.estimate]=old;}
});

test('training-cruiser quest search preserves an explicitly fixed ship and equipment slot',()=>{
 const store=scenario(),forecast=require('../../src/domain/combat/practice_forecast'),resources=require('../../src/domain/combat/practice_resources'),old=[forecast.estimate,resources.estimate];
 const held={id:3,pin:true,slots:[-1,-1],ex:-1,keep:{0:true}};
 const args={fleet:1,capacity:6,slots:[null,held,null,null,null,null],trainingShipIds:[1],questCodes:['P357','P368'],opponent:{level:120,ships:[{masterId:100,level:118}]}};
 try{
  forecast.estimate=(_s,scheme)=>({status:'estimated',samples:1,rows:[{label:'S',count:1}],xpScenarios:[{rank:'S',ownHp:scheme.ships.map(()=>30),mvpIndex:0}]});
  resources.estimate=()=>({status:'known',fuel:100,ammoDay:100,ammoNight:100,bauxite:{max:0}});
  const result=recommendPractice(store,args);assert(createQuestChecker(store,resolvePracticeCodes(args.questCodes))(result.scheme));
  assert.equal(result.scheme.ships[0].id,1);assert.equal(result.scheme.ships[1].id,3);assert.equal(result.scheme.ships[1].slots[0],-1);
  assert(result.scheme.ships.some(x=>x.id===10),'Kashima remains available alongside the held slot');
 }finally{[forecast.estimate,resources.estimate]=old;}
});

test('a fleet that already meets the tasks can still improve by adding a training cruiser',()=>{
 const store=scenario(),forecast=require('../../src/domain/combat/practice_forecast'),resources=require('../../src/domain/combat/practice_resources'),old=[forecast.estimate,resources.estimate];
 store.const.$ships[12]={...store.const.$ships[6],api_id:12,api_name:'练级驱逐',api_yomi:'れんしゅう'};
 store.info.ships[12]={...store.info.ships[6],api_id:12,api_ship_id:12,api_lv:2};
 const fixed=[1,3,5,6,7].map(id=>({id,pin:true,slots:[-1,-1],ex:-1,keep:{}}));
 const args={fleet:1,capacity:6,slots:[...fixed,null],trainingShipIds:[1],questCodes:['P357','P368'],opponent:{level:120,ships:[{masterId:100,level:118}]}};
 try{
  const evaluated=[];forecast.estimate=(_s,scheme)=>{evaluated.push(scheme.ships.map(x=>x.id));return {status:'estimated',samples:1,rows:[{label:'S',count:1}],xpScenarios:[{rank:'S',ownHp:scheme.ships.map(()=>30),mvpIndex:0}]};};
  resources.estimate=()=>({status:'known',fuel:100,ammoDay:100,ammoNight:100,bauxite:{max:0}});
  const result=recommendPractice(store,args);assert(!evaluated[0].includes(10),'the initial fleet already satisfies both quests without the trainer');
  assert(result.scheme.ships.some(x=>x.id===10),'the trainer is compared even when the first fleet meets the quests');
  assert.deepEqual(result.scheme.ships.slice(0,5).map(x=>x.id),[1,3,5,6,7]);
 }finally{[forecast.estimate,resources.estimate]=old;}
});

test('when quests fill every slot, growth search still considers low-level task ships without a trainer',()=>{
 const store=scenario(),forecast=require('../../src/domain/combat/practice_forecast'),resources=require('../../src/domain/combat/practice_resources'),old=[forecast.estimate,resources.estimate];
 const args={fleet:1,capacity:5,slots:Array(5).fill(null),trainingShipIds:[1],questCodes:['P357','P368'],opponent:{level:120,ships:[{masterId:100,level:118}]}};
 try{
  forecast.estimate=(_s,scheme)=>({status:'estimated',samples:1,rows:[{label:'S',count:1}],xpScenarios:[{rank:'S',ownHp:scheme.ships.map(()=>30),mvpIndex:0}]});
  resources.estimate=()=>({status:'known',fuel:100,ammoDay:100,ammoNight:100,bauxite:{max:0}});
  const result=recommendPractice(store,args),ids=result.scheme.ships.map(x=>x.id);
  assert(createQuestChecker(store,resolvePracticeCodes(args.questCodes))(result.scheme));assert.equal(ids.length,5);
  assert(ids.includes(3)&&ids.includes(5),'low-level Musashi and Yamato remain eligible');assert(!ids.includes(10),'no room remains for the trainer');
 }finally{[forecast.estimate,resources.estimate]=old;}
});
