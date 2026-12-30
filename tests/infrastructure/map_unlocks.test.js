'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ObservationSession}=require('../../src/infrastructure/sync/observation_session');
const {BasicDataSync,account}=require('../../src/infrastructure/persistence/basic_data_sync');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const {pendingUnlock}=require('../../src/domain/routes/target_nodes');
function fixture(t){
  const storageDir=fs.mkdtempSync(path.join(os.tmpdir(),'map-unlocks-'));
  t.after(()=>fs.rmSync(storageDir,{force:true,recursive:true}));
  const store={info:{basic:{api_member_id:123456},maps:{75:{api_gauge_type:1,api_gauge_num:3,api_required_defeat_count:3,api_defeat_count:0}}}};
  const noop=()=>{},consumer={view:noop,observe:noop},errors=[];
  const session=Object.assign(Object.create(ObservationSession.prototype),{
    storageDir,readStore:()=>store,basic:new BasicDataSync(),quest:{...consumer,hasComplete:()=>false},
    expedition:consumer,practice:consumer,verified:()=>true,raw:{},gate:{isHeld:true},writes:new UpdateGate(),limit:1,
    reader:{observeResponse:noop},questProgressObserver:consumer,sauryHistory:consumer,diagnostics:{report:c=>errors.push(c)},
    practiceSync:{observeResult:noop},sortieReturnObserver:consumer,battleMonitoring:false
  });
  const send=(api,body,postBody)=>session.deliver('game.response',{path:'/kcsapi/'+api,body,postBody},store);
  const start=(map=5)=>send('api_req_map/start',{api_no:1},'api_maparea_id=7&api_mapinfo_no='+map);
  const next=api_no=>send('api_req_map/next',{api_no});
  const result=api_win_rank=>send('api_req_sortie/battleresult',{api_data:{api_win_rank}});
  const pending=()=>pendingUnlock('7-5',session.view())?.target;
  return {session,store,start,next,result,send,pending,errors};
}
test('M wins before Q count for the same account and JST month without storing battle history',t=>{
  t.mock.method(Date,'now',()=>Date.parse('2026-12-31T14:59:59Z'));
  const {session,store,start,next,result,pending,errors}=fixture(t);
  assert.equal(pending(),'M');
  const row=store.info.maps[75];
  row.api_gauge_num=2;assert.equal(pending(),undefined);
  start();next(15);result('S');
  row.api_gauge_num=3;
  assert.equal(pending(),undefined);assert.equal(session.writes.active,0);
  const file=path.join(session.storageDir,'map-unlocks-'+account(store)+'.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),{version:1,month:'2026-12',completed:['7-5:M']});
  session.resetMapUnlocks();assert.equal(pending(),undefined);
  store.info.basic.api_member_id++;assert.equal(pending(),'M');
  store.info.basic.api_member_id--;assert.equal(pending(),undefined);
  Date.now.mock.mockImplementation(()=>Date.parse('2026-12-31T15:00:00Z'));
  assert.equal(pending(),'M');
  row.api_defeat_count=1;assert.equal(pending(),undefined);
  assert.deepEqual(errors,[]);
});
test('5-6 records R on arrival alone, independently of 7-5 and only after a verified sortie',t=>{
  const {session,store,start,next,result,send,pending,errors}=fixture(t);
  const row=store.info.maps[56]={api_gauge_type:3,api_gauge_num:1,api_required_defeat_count:280,api_defeat_count:279};
  const plan=()=>pendingUnlock('5-6',session.view())?.target;
  const depart=()=>send('api_req_map/start',{api_maparea_id:5,api_mapinfo_no:6,api_no:2});
  assert.equal(plan(),undefined);row.api_defeat_count=280;assert.equal(plan(),'R');
  Object.assign(row,{api_gauge_type:1,api_gauge_num:2,api_required_defeat_count:2,api_defeat_count:0});
  start();next(19);result('S');assert.equal(plan(),'R','7-5 cell 19 is Q');
  depart();next(18);result('S');assert.equal(plan(),'R');
  send('api_port/port',{});next(19);assert.equal(plan(),'R');
  depart();send('api_req_map/next',{api_result:0,api_no:19});assert.equal(plan(),'R');
  depart();next(7);next(18);next(19);
  assert.equal(plan(),undefined);assert.equal(pending(),'M');
  start();next(15);result('S');session.resetMapUnlocks();
  assert.deepEqual(session.view().mapUnlocks,{'5-6:R':true,'7-5:M':true});
  for(const id of [20,27]){
    store.info.basic.api_member_id++;assert.equal(plan(),'R');
    send('api_req_map/start',{api_maparea_id:5,api_mapinfo_no:6,api_no:id});
    assert.equal(plan(),undefined);assert.equal(pending(),'M');
  }
  store.info.basic.api_member_id++;row.api_defeat_count=1;assert.equal(plan(),undefined);
  row.api_gauge_num=3;row.api_defeat_count=0;assert.equal(plan(),undefined);
  assert.deepEqual(errors,[]);
});
test('only a matching M win or actual T visit confirms the unlock',t=>{
  const {session,start,next,result,send,pending}=fixture(t);
  session.verified=()=>false;start();next(15);result('S');assert.equal(session.view().mapUnlocks,undefined);
  session.verified=()=>true;
  next(15);result('S');
  start(4);next(15);result('S');
  start();next(19);result('S');
  start();next(15);result('A');next(15);result('S');
  start();next(20);send('api_port/port',{});result('S');
  start();next(20);send('api_req_sortie/battleresult',{api_result:0,api_win_rank:'S'});
  assert.equal(pending(),'M');
  start();next(20);result('SS');assert.equal(pending(),undefined);
  for(const id of [24,25]){
    session.readStore().info.basic.api_member_id++;
    assert.equal(pending(),'M');start();next(id);assert.equal(pending(),undefined);
  }
});
