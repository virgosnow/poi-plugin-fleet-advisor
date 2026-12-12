'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {setLocale}=require('../../src/shared/i18n');
const {recommendationError,practiceError,formatError}=require('../../src/ui/models/recommendation_error');
test('sortie conflicts name the ship and area without suggesting a change to player filters',()=>{
  const failure=recommendationError({sortieConflict:{area:'1-6',names:'测试舰8'},selectionFilters:{details:[{code:'fleetShips',count:3}]}});
  try{
    setLocale('ja');assert.match(formatError(failure),/测试舰8.*1-6.*出撃できません/);
    setLocale('zh-TW');assert.match(formatError(failure),/测试舰8.*1-6.*出擊/);
    setLocale('zh-CN');assert.equal(formatError(failure),'测试舰8 的舰种不能在 1-6 出击，请更换舰娘');
  }finally{setLocale('zh-CN');}
});

test('fleet-membership exclusion in recommendation errors is translated',()=>{
  const failure=recommendationError({reason:'没有找到合适的编成',selectionFilters:{details:[{code:'fleetShips',count:3}]}});
  try{
    setLocale('ja');assert.match(formatError(failure),/艦隊所属艦 3隻/);
    setLocale('zh-TW');assert.match(formatError(failure),/編隊內的艦娘 3 艘/);
  }finally{setLocale('zh-CN');}
});

test('recommendation failure and dynamic exclusions follow the selected language',()=>{
  const failure=recommendationError({reasonBase:'本轮未找到同时满足攻略舰种、练度、关键装备和可达路线的编成；可调整固定舰娘、装备或制空目标',
    selectionFilters:{details:[{code:'minimumLevel',minimum:30,count:140},{code:'expedition',count:15},{code:'unlocked',count:51}]}},'');
  try{
    setLocale('ja');let text=formatError(failure);
    assert.match(text,/練度 30 未満 140隻/);assert.match(text,/遠征中 15隻/);assert.match(text,/未ロック 51隻/);assert.doesNotMatch(text,/本轮|等级|全局|舰娘/);
    setLocale('zh-TW');text=formatError(failure);assert.match(text,/等級低於 30/);assert.match(text,/全域排除/);assert.doesNotMatch(text,/本轮|等级|全局/);
    setLocale('zh-CN');text=formatError(failure);assert.match(text,/等级低于 30 140 艘/);
  }finally{setLocale('zh-CN');}
});

test('practice failures keep numeric details when translated',()=>{
  const failure=practiceError({code:'PRACTICE_TARGETS_OVER_CAPACITY',details:{count:7,capacity:6}},'');
  try{
    setLocale('ja');assert.match(formatError(failure),/計7隻で、6隻を超えています/);
    setLocale('zh-TW');assert.match(formatError(failure),/共 7 艘，超過 6 艘/);
    setLocale('zh-CN');assert.match(formatError(failure),/共 7 艘，超过 6 艘/);
  }finally{setLocale('zh-CN');}
});
test('unavailable practice ship errors identify the name and reason in each locale',()=>{
 const failure=practiceError({code:'PRACTICE_SHIP_EXPEDITION',details:{name:'天津風',fleet:3}},'');
 const repairing=practiceError({code:'PRACTICE_SHIP_REPAIRING',details:{name:'天津風'}},'');
 try{
  setLocale('zh-CN');assert.match(formatError(failure),/天津風.*第 3 舰队远征.*取消选择/);assert.match(formatError(repairing),/天津風.*入渠修理/);
  setLocale('ja');assert.match(formatError(failure),/天津風.*第3艦隊.*遠征中/);assert.match(formatError(repairing),/天津風.*入渠中/);
  setLocale('zh-TW');assert.match(formatError(failure),/天津風.*第 3 艦隊遠征/);assert.match(formatError(repairing),/天津風.*入渠修理/);
 }finally{setLocale('zh-CN');}
});
test('large training pool and fixed-ship conflicts are localized',()=>{
  const failure=practiceError({code:'PRACTICE_TRAINING_POOL_CONFLICT'},'');
  try{
    setLocale('ja');assert.match(formatError(failure),/固定艦.*育成対象/);
    setLocale('zh-TW');assert.match(formatError(failure),/指定艦娘.*培養名單/);
    setLocale('zh-CN');assert.match(formatError(failure),/固定舰娘.*培养名单/);
  }finally{setLocale('zh-CN');}
});

test('practice quest failure explains which required ship was excluded and how to fix it',()=>{
  const failure=practiceError({code:'PRACTICE_QUEST_NO_FLEET',details:{excludedFleetShips:[{name:'綾波改二',fleet:2}]}},'');
  const generic=practiceError({code:'PRACTICE_QUEST_NO_FLEET'},'');
  try{
    setLocale('zh-CN');assert.match(formatError(failure),/綾波改二.*第 2 舰队.*筛选排除.*设置.*演习设置.*取消/s);
    assert.doesNotMatch(formatError(generic),/任务所需的/);
    setLocale('ja');assert.match(formatError(failure),/綾波改二.*第2艦隊.*演習設定.*解除/s);
    setLocale('zh-TW');assert.match(formatError(failure),/綾波改二.*第 2 艦隊.*演習設定.*取消/s);
  }finally{setLocale('zh-CN');}
});

test('practice failure details survive the real recommendation worker boundary',async()=>{
  const store=require('../helpers/workbench_fixture')(),W=require('../../src/ui/workbench/workbench_model');
  const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
  const worker=new RecommendationWorker({getDiagnostics:()=>null});
  try{
    await assert.rejects(worker.run('recommendPracticeFleet',store,{fleet:1,capacity:5,
      slots:[1,2,3,4,5,6].map(id=>({...W.entry(store,id),pin:true})),trainingShipIds:[7]}),
    error=>error.code==='PRACTICE_FIXED_OVER_CAPACITY'&&error.details.count===6&&error.details.capacity===5);
    store.info.fleets[2].api_ship=[1];store.info.fleets[2].api_mission=[1,38];
    await assert.rejects(worker.run('recommendPracticeFleet',store,{fleet:1,capacity:6,trainingShipIds:[1]}),
      error=>error.code==='PRACTICE_SHIP_EXPEDITION'&&error.details.name==='测试舰1'&&error.details.fleet===3);
  }finally{await worker.dispose();}
});
