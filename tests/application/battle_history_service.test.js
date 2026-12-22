'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),zlib=require('node:zlib');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {BattleHistory}=require('../../src/infrastructure/sync/battle_history');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {accountKey}=require('../../src/infrastructure/persistence/quest_progress');
const {importReports}=require('../../src/infrastructure/persistence/battle_import');
const {historicalRecord}=require('../../src/infrastructure/sync/battle_recorder');
const api=name=>'/kcsapi/api_req_'+name;
function report(at){return {type:'Normal',map:[1,1,1],time:at,desc:'private',packet:[
  {poi_path:api('sortie/battle'),poi_time:at,api_formation:[1,1,1],api_token:'private'},
  {poi_path:api('sortie/battleresult'),poi_time:at+1,api_win_rank:'A',api_destsf:0}]};}
async function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fa-battle-service-')),source=path.join(dir,'battle-detail');fs.mkdirSync(source);
  const store=require('../helpers/workbench_fixture')();store.info.basic={...store.info.basic,api_member_id:123};
  const gate=new UpdateGate(),history=new BattleHistory(dir),session={battleHistory:history,raw:{sessionKey:'one',matchesAccount:()=>true},
    generation:0,identity(){return this.raw.sessionKey;},readStore:()=>store,verified:()=>true};
  const service=new FleetAdvisorService({storageDir:dir,getStore:()=>store,controller:{dispose(){}},updateGate:gate});
  await service.cacheReady;service.observations=session;
  session.resetBattleHistory=()=>history.resetSession();service.setExperimentalSettings({battleHistory:true});
  t.after(async()=>{await service.dispose();await history.dispose();fs.rmSync(dir,{recursive:true,force:true});});
  return {dir,source,service,store,history,session,gate,key:accountKey(store)};
}
test('turning reports off cancels pending reads and imports without deleting the archive or leaving a forecast',async t=>{
  const {service,history,store,source}=await fixture(t);
  history.bind(store);const existing=historicalRecord(report(1000));history.save(store,existing);
  assert.equal((await service.getBattleHistory()).total,1);
  fs.writeFileSync(path.join(source,'1700000000000.json.gz'),zlib.gzipSync(JSON.stringify(report(1700000000000))));
  const old=global.window;global.window={APPDATA_PATH:path.dirname(source)};
  t.after(()=>{if(old)global.window=old;else delete global.window;});
  const reading=service.getBattleRecord(existing.id),pending=service.importBattleHistory({confirmed:true});
  history.prediction.pending={fleet:1};service.setExperimentalSettings({battleHistory:false});
  assert.equal(history.prediction.pending,null);assert.equal(await reading,null);assert((await pending).error);
  assert.equal(service.rememberBattlePrediction({store}),false);
  assert.equal((await service.getBattleHistory()).pending,true);assert.equal(await service.getBattleRecord(existing.id),null);
  assert((await service.importBattleHistory({confirmed:true})).error);
  assert.equal((await service.getComputationStatus()).cache.battles.files,1);
  service.setExperimentalSettings({battleHistory:true});assert.equal((await service.getBattleHistory()).total,1);
  assert.equal((await service.getBattleRecord(existing.id)).id,existing.id);
});
test('one verified observer writes partial then final; service reads are guarded and never leak a previous account',async t=>{
  const {service,store,history,gate,key,session}=await fixture(t);
  const send=(name,body,time)=>history.observe({path:name==='port'?'/kcsapi/api_port/port':api(name),body,time},store);
  const post={api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1};
  history.observeRequest({path:api('map/start'),time:10,body:post},store);
  send('map/start',{...post,api_no:1},11);send('sortie/battle',{api_formation:[1,1,1]},12);
  send('sortie/battleresult',{api_win_rank:'S',api_destsf:0},13);
  let page=await service.getBattleHistory();assert.equal(page.items[0].partial,true);
  const id=page.items[0].id;send('port',{},14);
  page=await service.getBattleHistory();assert.equal(page.total,1);assert.equal(page.items[0].partial,false);
  assert.equal(page.items[0].nodes[0].flagshipSunk,false);assert.equal((await service.getBattleRecord(id)).id,id);
  assert.equal(page.items[0].ships,undefined);assert.equal(page.items[0].nodes[0].attacks,undefined);
  const reading=service.getBattleRecord(id);assert.throws(()=>gate.acquire(),/维护/);
  session.generation++;assert.equal(await reading,null);
  const loading=service.getBattleHistory();store.info.basic.api_member_id=234;
  assert.equal((await loading).pending,true);assert.equal((await service.getBattleHistory()).total,0);
  assert.equal((await history.archive.list(key)).length,1);session.raw.sessionKey=null;
  assert.equal((await service.getBattleHistory()).pending,true);
  const release=gate.acquire();try{await assert.rejects(service.getBattleHistory(),/维护/);}finally{release();}
});
test('destructive operations require confirmation; other cache categories leave reports intact',async t=>{
  const {service,history,key,store}=await fixture(t);
  history.bind(store);history.save(store,historicalRecord(report(500)));
  await assert.rejects(service.clearRecommendationCache('battles'),/确认/);await assert.rejects(service.clearRecommendationCache('all'),/确认/);
  for(const kind of ['results','calculations','logs','gameData']){
    const status=await service.clearRecommendationCache(kind);assert.equal(status.cache.battles.files,1);assert(status.cache.battles.bytes>0);
  }
  const result=await service.clearRecommendationCache('battles',{confirmed:true});assert.equal(result.maintenance.removed,1);
  assert.equal(result.cache.battles.files,0);assert.deepEqual(await history.archive.list(key),[]);
});
test('import is opt-in, bounded, private, idempotent and independent of the supplied UI path',async t=>{
  const {dir,source,service,history,key}=await fixture(t),old=global.window;
  global.window={APPDATA_PATH:dir};t.after(()=>{if(old)global.window=old;else delete global.window;});
  const file=path.join(source,'1700000000000.json.gz'),bytes=zlib.gzipSync(JSON.stringify(report(1700000000000)));
  fs.writeFileSync(file,bytes);fs.writeFileSync(path.join(source,'1700000000001.json.gz'),'bad');
  fs.writeFileSync(path.join(source,'1700000000002.json.gz'),zlib.gzipSync('{}'));
  fs.writeFileSync(path.join(source,'1700000000003.json.gz'),zlib.gzipSync(Buffer.alloc(8*1024**2+1)));
  fs.writeFileSync(path.join(source,'index1.csv.gz'),bytes);fs.mkdirSync(path.join(source,'trash'));
  await assert.rejects(service.importBattleHistory(),/确认/);assert.equal((await history.archive.inspect()).files,0);
  const running=service.importBattleHistory({confirmed:true,path:'ignored'});assert(service.isComputationBusy());
  assert.deepEqual(await service.importBattleHistory({confirmed:true}),{busy:true});
  assert.deepEqual(await running,{added:1,duplicates:0,failed:2,skipped:1});
  assert.equal((await service.importBattleHistory({confirmed:true})).duplicates,1);
  const page=await service.getBattleHistory(),row=await history.archive.get(key,page.items[0].id);
  assert.equal(row.source,'import');assert.equal(page.eligible,0);assert(!JSON.stringify(row).includes('private'));
  await service.clearRecommendationCache('all',{confirmed:true});assert.deepEqual(fs.readFileSync(file),bytes);
  assert.equal((await service.getBattleHistory()).total,0);
});
test('clear or lost proof between import reads cancels outstanding batches',async t=>{
  const {source,store,history,key}=await fixture(t);
  fs.writeFileSync(path.join(source,'1700000000000.json.gz'),zlib.gzipSync(JSON.stringify(report(1700000000000))));
  history.bind(store);const pending=history.import(source,key,()=>true);await history.clear();
  assert((await pending).error);assert.deepEqual(await history.archive.list(key),[]);
  let reads=0;assert((await importReports(source,history.archive,key,()=>++reads<2)).error);
  assert.deepEqual(await history.archive.list(key),[]);
});

test('a formal workbench reading survives a full verified departure, checkpoint and return without re-simulation',async t=>{
  const {service,store,history}=await fixture(t);
  Object.assign(store,require('../helpers/air_support_fixture')().store);store.info.basic.api_member_id=123;
  const W=require('../../src/ui/workbench/workbench_model'),{Controller}=require('../../src/application/controller');
  const report=W.inspect(new Controller({getStore:()=>store}),store,[W.entry(store,6)],
    {kind:'normal',fleet:1,area:'1-1',target:'boss',phase:'',missionId:1,revision:0});
  const option=require('../../src/domain/routes/route_plans').recommendedOptions('1-1')[0];store.info.fleets[0].api_ship=[6];
  const combat=require('../../src/application/combat_assessment').assessCombat({store,report,option,samples:1024,seed:123,timeBudgetMs:5000});
  assert(service.rememberBattlePrediction({store,report,option,combat,at:100}));
  const post={api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1};
  history.observeRequest({path:api('map/start'),time:101,body:post},store);
  combat.diagnostics.journeys.completed=0;
  const send=(name,body,time)=>history.observe({path:api(name),body,time},store);
  send('map/start',{...post,api_no:1,api_event_id:4},102);
  send('sortie/battle',{api_formation:[1,1,1]},103);send('sortie/battleresult',{api_win_rank:'B',api_destsf:1},104);
  send('map/next',{api_no:3,api_event_id:5},105);
  send('sortie/battle',{api_formation:[1,1,1]},106);send('sortie/battleresult',{api_win_rank:'A',api_destsf:0},107);
  assert.equal((await service.getBattleHistory()).eligible,0);
  history.observe({path:'/kcsapi/api_port/port',body:{},time:108},store);
  const page=await service.getBattleHistory();assert.equal(page.total,1);assert.equal(page.eligible,1);
  const row=await service.getBattleRecord(page.items[0].id);assert.equal(row.match,'manual');assert.equal(row.forecast.arrival,.8);
  assert.deepEqual(row.outcome,{arrived:true,eligible:true,rank:'A',flagship:false,reason:null});
  assert.deepEqual(row.outcome,page.items[0].outcome);
});
test('capacity warning survives a read and clears on successful storage without losing the observation session',async t=>{
  const {service,store,history}=await fixture(t);history.bind(store);
  history.archive.getCacheLimit=()=>0;history.save(store,historicalRecord(report(501)));
  assert((await service.getBattleHistory()).full);assert.equal(service.getBattleWarning(),'full');
  history.archive.getCacheLimit=()=>1024**2;history.save(store,historicalRecord(report(502)));
  assert.equal((await service.getBattleHistory()).total,1);assert.equal(service.getBattleWarning(),null);
});
