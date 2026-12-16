'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {captureHandoff,observeHandoff,restoreHandoff,watchGap,createEventHandoff}=require('../../src/infrastructure/sync/session_handoff');
const {account}=require('../../src/infrastructure/persistence/basic_data_sync');
function fixture(){
  const store={info:{basic:{api_member_id:1}}};
  const item=name=>({revision:1,restored:[],view:()=>({}),hasComplete:()=>false,snapshot:()=>({name}),restore(value){this.restored.push(value);}});
  const quest=item('quest'),practice=item('practice'),basic=item('basic'),reader={sessionKey:'opaque',verifiedSessionKey:'opaque',context:async()=>({ready:true,identityVerified:true,sessionKey:'opaque'})};
  basic.snapshot=()=>({key:account(store),session:'opaque',relocations:[],relocationsComplete:true,time:Date.now()});
  basic.restoreRelocations=function(value){this.restored.push(value);};
  const args={reader,quest,practice,basic,getStore:()=>store};
  return {...args,store,value:captureHandoff({...args,store})};
}
test('matching account and document restore only stale task rows, without attempted ledgers',async()=>{
  const f=fixture();assert.deepEqual(Object.keys(f.value).sort(),['basic','quest','sessionKey','version']);
  assert.equal(await restoreHandoff({...f,value:f.value}),true);
  assert.equal(f.quest.restored.length,1);assert.equal(f.quest.restored[0].complete,false);
  assert.equal(f.practice.restored.length,0);assert.equal(f.basic.restored.length,0);
});
test('only an uninterrupted hot reload may restore the relocation list',async()=>{
  for(const event of [null,'game.request','game.response','game.start','network.error']){
    const f=fixture(),window=new EventTarget();watchGap(window,f.value);
    if(event)window.dispatchEvent(new Event(event));
    f.value.finishGap();assert.equal(await restoreHandoff({...f,value:f.value}),true);
    assert.equal(f.basic.restored.length,event?0:1);
  }
});
test('an unrelated map refresh during verification preserves the port record',async()=>{
  const f=fixture();f.value.gapSafe=true;
  f.reader.context=async()=>{f.basic.revision++;return {ready:true,identityVerified:true,sessionKey:'opaque'};};
  await restoreHandoff({...f,value:f.value});assert.equal(f.basic.restored.length,1);
});
const event=(type,path,body)=>Object.assign(new Event(type),{detail:{path,body}});
test('reads across reload keep relocations, while a same-account port updates their exact IDs',async()=>{
  const f=fixture(),window=new EventTarget();watchGap(window,f.value);
  for(const type of ['game.request','game.response'])window.dispatchEvent(event(type,'/kcsapi/api_get_member/mapinfo'));
  window.dispatchEvent(event('game.request','/kcsapi/api_port/port'));
  window.dispatchEvent(event('game.response','/kcsapi/api_port/port',{api_result:1,
    api_data:{api_basic:{api_member_id:1},api_plane_info:{api_base_convert_slot:[7]}}}));
  f.value.finishGap();await restoreHandoff({...f,value:f.value});
  assert.deepEqual(f.basic.restored[0].relocations,[{itemId:7,startedAt:null}]);
});
test('aircraft edits and a foreign port never restore the previous list',async()=>{
  for(const e of [event('game.request','/kcsapi/api_req_air_corps/set_plane'),
    event('game.response','/kcsapi/api_port/port',{api_basic:{api_member_id:2}})]){
    const f=fixture(),window=new EventTarget();watchGap(window,f.value);
    window.dispatchEvent(e);f.value.finishGap();await restoreHandoff({...f,value:f.value});
    assert.equal(f.basic.restored.length,0);
  }
});
test('a second hot reload can relay a verified record while its own reader is still starting',async()=>{
  const f=fixture(),window=new EventTarget();watchGap(window,f.value);
  window.dispatchEvent(event('game.response','/kcsapi/api_get_member/questlist'));f.value.finishGap();
  const middle={...f,reader:{sessionKey:null,verifiedSessionKey:null},pending:f.value};
  const next=captureHandoff(middle);assert(next);assert.equal(next.quest,null);
  watchGap(window,next);next.finishGap();await restoreHandoff({...f,value:next});
  assert.equal(f.basic.restored.length,1);
  observeHandoff(f.value,event('game.request','/kcsapi/api_req_air_corps/set_plane'));
  assert.equal(captureHandoff(middle),null);
});
test('a different document, account or closed instance never inherits a cache',async()=>{
  for(const changed of ['session','closed']){
    const f=fixture();if(changed==='session')f.reader.context=async()=>({ready:true,identityVerified:true,sessionKey:'other'});
    assert.equal(await restoreHandoff({...f,value:f.value,isCurrent:()=>changed!=='closed'}),false);
    assert.equal(f.quest.restored.length+f.practice.restored.length+f.basic.restored.length,0);
  }
});
test('new natural data arriving during identity verification wins independently per data type',async()=>{
  const f=fixture();f.reader.context=async()=>{f.quest.revision++;return {ready:true,identityVerified:true,sessionKey:'opaque'};};
  assert.equal(await restoreHandoff({...f,value:f.value}),true);
  assert.equal(f.quest.restored.length,0);assert.equal(f.practice.restored.length,0);assert.equal(f.basic.restored.length,0);
});
test('an account not verified against the active game session is not handed off',()=>{
  const f=fixture();f.reader.verifiedSessionKey=null;assert.equal(captureHandoff({...f,store:f.store}),null);
});
test('an unverified account cannot receive previously observed task rows',async()=>{
  const f=fixture();f.reader.context=async()=>({ready:true,identityVerified:false,sessionKey:'opaque'});
  assert.equal(await restoreHandoff({...f,value:f.value}),false);assert.equal(f.quest.restored.length,0);
});

test('journal starts at an explicit boundary, snapshots and delivers in order exactly once',()=>{
  const target=new EventTarget(),seen=[],native=[];
  target.addEventListener('game.response',e=>native.push(e.detail.body.n));
  const journal=createEventHandoff(target,{sessionKey:'opaque'});
  target.dispatchEvent(event('game.response','/before',{n:0}));
  assert.equal(journal.start(),true);
  const body={n:1};target.dispatchEvent(event('game.response','/one',body));body.n=9;
  target.dispatchEvent(event('game.request','/two',{n:2}));
  assert.equal(journal.consume({onEvent:e=>seen.push(e)}),false);
  assert.equal(journal.status,'buffering');
  assert.equal(journal.consume({sessionKey:'opaque',onEvent:e=>{
    seen.push(e);
    if(e.detail.path==='/one')target.dispatchEvent(event('game.response','/three',{n:3}));
  }}),true);
  assert.deepEqual(seen.map(e=>[e.detail.path,e.detail.body.n]),[['/one',1],['/two',2],['/three',3]]);
  assert.deepEqual(native,[0,1,3]);assert.equal(journal.status,'consumed');
  assert.equal(journal.consume({sessionKey:'opaque',onEvent:()=>assert.fail()}),false);
});

test('overflow, login transitions, mismatched session and uncloneable details fail closed',()=>{
  for(const failure of ['overflow','game.start','session_mismatch','snapshot_failed']){
    const target=new EventTarget(),journal=createEventHandoff(target,{sessionKey:'opaque',maxEvents:1});
    journal.start();target.dispatchEvent(event('game.request','/first',{}));
    if(failure==='overflow')target.dispatchEvent(event('game.response','/second',{}));
    if(failure==='game.start')target.dispatchEvent(new Event('game.start'));
    if(failure==='snapshot_failed'){
      // Use an empty journal to reach the clone failure rather than overflow.
      journal.dispose();
      const j=createEventHandoff(target,{sessionKey:'opaque'});j.start();
      target.dispatchEvent(event('game.response','/bad',{fn(){}}));
      assert.equal(j.status,'invalid');assert.equal(j.reason,failure);continue;
    }
    assert.equal(journal.consume({sessionKey:failure==='session_mismatch'?'different':'opaque',onEvent:()=>assert.fail()}),false);
    assert.equal(journal.status,'invalid');assert.equal(journal.reason,failure);
  }
});

test('start transition, disposal and delivery failure are explicit',()=>{
  const target=new EventTarget(),early=createEventHandoff(target,{sessionKey:'opaque'});
  target.dispatchEvent(new Event('game.start'));assert.equal(early.start(),false);assert.equal(early.reason,'game.start');
  const disposed=createEventHandoff(target,{sessionKey:'opaque'});disposed.dispose();disposed.dispose();
  assert.equal(disposed.status,'disposed');assert.equal(disposed.start(),false);
  const failing=createEventHandoff(target,{sessionKey:'opaque'});failing.start();
  target.dispatchEvent(event('game.request','/one',{}));target.dispatchEvent(event('game.response','/two',{}));
  assert.equal(failing.consume({sessionKey:'opaque',onEvent:()=>{throw Error('fail');}}),false);
  assert.equal(failing.reason,'delivery_failed');assert.equal(failing.status,'invalid');
});
