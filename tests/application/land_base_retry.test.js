'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Controller}=require('../../src/application/controller');
const landBase=require('../../src/execution/land_base');
const {baseInventory}=require('../../src/domain/fleet/land_base_inventory');
const {planLandBases}=require('../../src/domain/fleet/land_base_execution_plan');
const unavailable=()=>Object.assign(new Error('control unavailable'),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});
function fixture(options={}){
  const store={airbaseSync:{complete:true,relocationsComplete:true},info:{ships:{1:{api_ship_id:1,api_fuel:10,api_bull:10,api_onslot:[],api_slot:[],api_slot_ex:-1}},fleets:[{api_ship:[1],api_mission:[0]}],airbaseRelocations:[],
    equips:{7:{api_slotitem_id:1},8:{api_slotitem_id:1}},airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,
      api_plane_info:[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:0,api_state:0}))}]},
    const:{$ships:{1:{api_fuel_max:10,api_bull_max:10,api_slot_num:0,api_maxeq:[]}},$equips:{1:{api_type:[0,0,47]}}}};
  const target={areaId:6,rid:1,mode:0,slots:[7,8,0,0].map((itemId,i)=>({slotId:i+1,itemId}))};
  const events=[],inputs=[],observers=[];let mode='home',session;
  const host={monitor:{expected:null,closed:false},getStore:()=>store,start:async()=>{},dispose:async()=>{},check(){},cancel(){}};
  const c=new Controller({getStore:()=>store,createHost:()=>host,createObserver:(_h,kind)=>{
    observers.push(kind);return {read(){},start:async()=>{},dispose:async()=>{}};},onProgress:e=>events.push(e)});
  c.planner.preview=()=>({fleet:1,done:true,changed:0,organization:{done:true,targets:[1]},equipment:{ships:[]},pinned:{org:{ships:[{id:1}]},eq:{ships:[]}}});
  c.createSession=()=>{session=c.session={host,controlMode:true,pendingMutation:false,abort:{signal:{aborted:false}},metrics:{started:performance.now(),confirmedMutations:0,recognitionFallbacks:[]},
    check(){this.validate?.();},stop(){},onProgress:e=>events.push(e),
    until:async(kind,arg,predicate)=>{
      if(kind==='airbase-recovery'){
        if(options.unknownRecovery)throw Object.assign(new Error('unknown recovery'),{code:'OBSERVATION_TIMEOUT'});
        return {valid:true,scene:mode};
      }
      if(kind==='navigation'){
        if(options.driftDuringNavigation)store.info.airbase[0].api_action_kind=3;
        return {valid:true,point:{x:62,y:58}};
      }
      if(kind==='screen'){const result=mode==='home'?{valid:true,mode:'home'}:{valid:true,mode:'port-return',returnButton:{x:62,y:58}};
        assert(predicate(result));return result;}
      throw Error('unexpected observation '+kind);
    },input:async(x,y)=>{session.check();inputs.push([x,y]);if(x===62&&y===58)mode='home';}};};
  c.returnHomeAndPark=async()=>{};
  return {store,target,c,events,inputs,observers,setMode:value=>{mode=value;},session:()=>session};
}
test('a partially completed base returns home and resumes only the uncompleted pinned plane',async t=>{
  const f=fixture(),calls=[];let attempts=0;
  t.mock.method(landBase,'enterBase',async()=>{calls.push('enter');f.setMode('airbase');});
  t.mock.method(landBase,'closeBase',async()=>calls.push('close'));
  t.mock.method(landBase,'configureOpenBase',async(_session,{base,verifiedInventory,onCheckpoint})=>{
    attempts++;calls.push('configure'+attempts);const slots=f.store.info.airbase[0].api_plane_info;
    if(attempts===1){slots[0].api_slotid=7;slots[0].api_state=2;f.store.info.airbaseRelocations=[{itemId:7}];f.session().metrics.confirmedMutations++;
      onCheckpoint({inventory:baseInventory(f.store.info),operation:{kind:'set',slotId:1,itemId:7,previousId:0},area:6,base:1});throw unavailable();}
    assert.equal(verifiedInventory[0].slots[0].item,7);
    const remaining=planLandBases(f.store,{area:'6-4',bases:[base]}).bases[0].operations;
    assert.deepEqual(remaining,[{kind:'set',slotId:2,itemId:8,previousId:0}]);
    slots[1].api_slotid=8;slots[1].api_state=1;f.session().metrics.confirmedMutations++;
    onCheckpoint({inventory:baseInventory(f.store.info),operation:remaining[0],area:6,base:1});return {ok:true,changed:1,panelOpen:true};
  });
  const result=await f.c.run('fleet',{}, {landBase:{area:'6-4',bases:[f.target]}});
  assert.equal(result.changed,2);assert.equal(result.stages.landBase.changed,2);
  assert.deepEqual(calls,['enter','configure1','enter','configure2','close']);assert.deepEqual(f.inputs,[[62,58]]);
  assert(f.events.some(e=>e.phase==='recognition-retry'&&e.returningHome));assert.deepEqual(f.observers,['controls']);
});
test('failure while closing a completed base returns home without closing or applying it twice',async t=>{
  const f=fixture();f.target.slots[1].itemId=0;let closes=0;
  t.mock.method(landBase,'enterBase',async()=>f.setMode('airbase'));
  t.mock.method(landBase,'configureOpenBase',async(_session,{onCheckpoint})=>{
    const slot=f.store.info.airbase[0].api_plane_info[0];slot.api_slotid=7;slot.api_state=1;f.session().metrics.confirmedMutations++;
    onCheckpoint({inventory:baseInventory(f.store.info),operation:{kind:'set',slotId:1,itemId:7,previousId:0},area:6,base:1});
    return {ok:true,changed:1,panelOpen:true};
  });
  t.mock.method(landBase,'closeBase',async()=>{closes++;throw unavailable();});
  const result=await f.c.run('fleet',{}, {landBase:{area:'6-4',bases:[f.target]}});
  assert.equal(result.changed,1);assert.equal(closes,1);assert.deepEqual(f.inputs,[[62,58]]);
});
test('external base changes after a confirmed checkpoint stop recovery before any home input',async t=>{
  const f=fixture();let attempts=0;
  t.mock.method(landBase,'enterBase',async()=>f.setMode('airbase'));
  t.mock.method(landBase,'configureOpenBase',async(_session,{onCheckpoint})=>{
    attempts++;const slots=f.store.info.airbase[0].api_plane_info;slots[0].api_slotid=7;slots[0].api_state=2;
    f.session().metrics.confirmedMutations++;onCheckpoint({inventory:baseInventory(f.store.info),operation:{kind:'set',slotId:1,itemId:7,previousId:0},area:6,base:1});
    slots[3].api_slotid=8;slots[3].api_state=1;throw unavailable();
  });
  await assert.rejects(f.c.run('fleet',{}, {landBase:{area:'6-4',bases:[f.target]}}),{code:'LAND_BASE_RECOVERY_STATE'});
  assert.equal(attempts,1);assert.deepEqual(f.inputs,[]);
});
for(const scenario of ['pending-local','pending-request','unknown-recovery','drift'])test('base retry stops before unsafe home navigation: '+scenario,async t=>{
  const f=fixture({unknownRecovery:scenario==='unknown-recovery',driftDuringNavigation:scenario==='drift'});let attempts=0;
  t.mock.method(landBase,'enterBase',async()=>{f.setMode('airbase');});
  t.mock.method(landBase,'configureOpenBase',async()=>{attempts++;
    if(scenario==='pending-local')f.session().landBaseLocalEditPending=true;
    if(scenario==='pending-request')f.session().pendingMutation=true;
    throw unavailable();});
  await assert.rejects(f.c.run('fleet',{}, {landBase:{area:'6-4',bases:[f.target]}}),error=>{
    if(scenario==='pending-local'){
      assert.equal(error.code,'LAND_BASE_PENDING_EDIT');assert.equal(error.cause?.code,'CONTROL_RECOGNITION_UNAVAILABLE');
      assert.match(error.stack,/原始操作错误/);
    }
    return true;
  });
  assert.equal(attempts,1);assert.deepEqual(f.inputs,[]);assert.deepEqual(f.observers,['controls']);
});
