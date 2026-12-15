'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fleetSupplyTargets,supplyFleet}=require('../../src/execution/fleet_supply');
const {observeControls,ControlObserver}=require('../../src/execution/control_observer');
function fixture(){
  return {info:{fleets:[{api_ship:[1,2,-1],api_mission:[0]}],ships:{
    1:{api_ship_id:1,api_fuel:9,api_bull:10,api_onslot:[0],api_slot:[-1]},
    2:{api_ship_id:2,api_fuel:10,api_bull:10,api_onslot:[3],api_slot:[20]}},equips:{20:{api_slotitem_id:7}}},
    const:{$ships:{1:{api_slot_num:1,api_maxeq:[0],api_fuel_max:10,api_bull_max:10},
      2:{api_slot_num:1,api_maxeq:[5],api_fuel_max:10,api_bull_max:10}},$equips:{7:{api_type:[0,0,7]}}}};
}
const point={x:1100,y:620},control={id:'supply.all',fleet:1,attached:true,visible:true,rendered:true,enabled:true,
  point,bounds:{left:1060,right:1198,top:597,bottom:640}};
test('targets include fuel and aircraft shortages and reject missing or changed data',()=>{
  const s=fixture();assert.deepEqual(fleetSupplyTargets(s,1,[1,2]),[1,2]);
  s.info.ships[1].api_fuel=10;assert.deepEqual(fleetSupplyTargets(s,1,[1,2]),[2]);
  s.info.ships[2].api_onslot=[5];assert.deepEqual(fleetSupplyTargets(s,1,[1,2]),[]);
  s.info.ships[2].api_onslot=[];assert.throws(()=>fleetSupplyTargets(s,1,[1,2]),/不完整/);
  assert.throws(()=>fleetSupplyTargets(s,1,[2,1]),/舰队状态已变化/);
});
test('observed empty slots and non-aircraft equipment at capacity do not create shortages',()=>{
  const s=fixture(),ship=s.info.ships[2],master=s.const.$ships[2];
  master.api_slot_num=4;master.api_maxeq=[21,9,9,6];
  ship.api_slot=[-1,-1,-1,-1];ship.api_onslot=[21,9,9,6];
  s.info.ships[1].api_fuel=10;
  assert.deepEqual(fleetSupplyTargets(s,1,[1,2]),[]);
  master.api_maxeq=[1,2,2,2];ship.api_slot=[20,-1,-1,-1];ship.api_onslot=[1,2,2,2];
  s.const.$equips[7].api_type=[0,0,30];
  assert.deepEqual(fleetSupplyTargets(s,1,[1,2]),[]);
});

test('fleet supply input pins visible fleet, ships and live target list',async()=>{
  const store=fixture(),ctx={fleet:1,ships:[1,2],targets:[1,2]},snapshot={version:1,valid:true,blocked:false,scene:'supply',controls:[control],
    supply:{fleet:1,taskFleet:1,viewMode:0,origin:0,rows:[{shipId:1},{shipId:2}],all:control}};
  const observer=new ControlObserver({readControls:async()=>snapshot,getStore:()=>store});await observer.start();
  assert((await observer.read('supply-all',ctx)).valid);
  const mutation={path:'api_req_hokyu/charge',kind:3,ships:[1,2]};
  assert.deepEqual(await observer.prepareInput({x:1100,y:620,kind:'click',controlId:'supply.all',mutation}),point);
  store.info.ships[1].api_fuel=10;
  await assert.rejects(observer.prepareInput({x:1100,y:620,kind:'click',controlId:'supply.all',mutation}),/precondition changed/);
  store.info.ships[2].api_onslot=[5];assert(observeControls(snapshot,'supply-done',ctx,store).valid);
  snapshot.supply.rows[0].shipId=99;assert(!observeControls(snapshot,'supply-done',ctx,store).valid);
});
for(const fleet of [2,3,4])test(`fleet ${fleet} selects its tab and supplies only its own shortages`,async()=>{
  const store=fixture(),calls=[];store.info.fleets=Array.from({length:4},()=>({api_ship:[],api_mission:[0]}));
  store.info.fleets[fleet-1]={api_ship:[1,2,-1],api_mission:[0]};
  let selected=1;
  const session={controlMode:true,host:{getStore:()=>store},until:async(kind,arg,predicate)=>{
    calls.push(kind);let value;
    if(kind==='screen')value={valid:true,mode:'supply'};
    else if(kind==='supply-screen')value={valid:true,fleet:selected};
    else value={valid:true,point};
    assert(predicate(value));return value;
  },input:async(_x,_y,mutation,_kind,options)=>{
    calls.push({mutation,id:options.controlId});if(!mutation)selected=fleet;
    else {assert.deepEqual(mutation,{path:'api_req_hokyu/charge',kind:3,ships:[1,2]});store.info.ships[1].api_fuel=10;store.info.ships[2].api_onslot=[5];}
  },confirmMutation:()=>calls.push('confirmed')};
  assert.deepEqual(await supplyFleet(session,{fleet,ships:[1,2]}),{changed:1});
  assert.equal(calls.filter(x=>x?.id===`supply.tab.${fleet}`).length,1);
  assert.equal(calls.filter(x=>x?.mutation).length,1);assert(calls.includes('confirmed'));
  calls.length=0;assert.deepEqual(await supplyFleet(session,{fleet,ships:[1,2]}),{changed:0});assert.deepEqual(calls,[]);
});

test('disabled supply control and incomplete resource-limited result never pass verification',async()=>{
  const store=fixture(),ctx={fleet:1,ships:[1,2],targets:[1,2]},button={...control,enabled:false};
  const snapshot={version:1,valid:true,blocked:false,scene:'supply',controls:[button],
    supply:{fleet:1,taskFleet:1,viewMode:0,origin:0,rows:[{shipId:1},{shipId:2}],all:button}};
  assert.equal(observeControls(snapshot,'supply-all',ctx,store).valid,false);
  store.info.ships[1].api_fuel=10;
  assert.equal(observeControls(snapshot,'supply-done',ctx,store).valid,false);
  store.info.ships[2].api_onslot=[5];
  assert.equal(observeControls(snapshot,'supply-done',ctx,store).valid,true);
});

test('aircraft categories and flying boat shortages retain existing treatment',()=>{
  const s=fixture();s.info.ships[1].api_fuel=10;
  for(const type of [6,7,8,9,10,11,25,26,45,56,57,58,59]){
    s.const.$equips[7].api_type[2]=type;s.info.ships[2].api_onslot=[4];
    assert.deepEqual(fleetSupplyTargets(s,1,[1,2]),[2],`type ${type}`);
  }
  s.const.$equips[7].api_type[2]=41;s.info.ships[2].api_onslot=[1];
  assert.deepEqual(fleetSupplyTargets(s,1,[1,2]),[]);
  s.info.ships[2].api_onslot=[0];assert.deepEqual(fleetSupplyTargets(s,1,[1,2]),[2]);
});

test('unavailable button or fleet drift prevents a supply submission',async()=>{
  for(const scenario of ['button','drift']){
    const store=fixture(),calls=[];
    const session={controlMode:true,host:{getStore:()=>store},until:async(kind)=>{
      if(kind==='screen')return {valid:true,mode:'supply'};
      if(kind==='supply-screen'){if(scenario==='drift')store.info.fleets[0].api_ship=[2,1];return {valid:true,fleet:1};}
      throw Error('button unavailable');},input:async(...args)=>calls.push(args)};
    await assert.rejects(supplyFleet(session,{fleet:1,ships:[1,2]}));assert.equal(calls.length,0);
  }
});

test('interruption during supply input does not confirm or submit again',async()=>{
  const store=fixture(),calls=[];
  const session={controlMode:true,host:{getStore:()=>store},until:async(kind)=>{
    if(kind==='screen')return {valid:true,mode:'supply'};
    if(kind==='supply-screen')return {valid:true,fleet:1};return {valid:true,point};
  },input:async(_x,_y,mutation)=>{if(mutation)calls.push(mutation);throw Error('Run stopped');},
  confirmMutation:()=>calls.push('confirmed')};
  await assert.rejects(supplyFleet(session,{fleet:1,ships:[1,2]}),/Run stopped/);
  assert.equal(calls.length,1);assert.equal(calls[0].path,'api_req_hokyu/charge');
});

test('unconfirmed fleet supply is submitted once and never retried',async()=>{
  const store=fixture(),calls=[];
  const session={controlMode:true,host:{getStore:()=>store},until:async(kind,arg)=>{
    calls.push(kind);if(kind==='screen')return {valid:true,mode:'supply'};
    if(kind==='supply-screen')return {valid:true,fleet:1};
    if(kind==='supply-done')throw Error('not confirmed');return {valid:true,point};},
    input:async(x,y,mutation,kind,options)=>calls.push({mutation,id:options.controlId}),confirmMutation:()=>calls.push('confirmed')};
  await assert.rejects(supplyFleet(session,{fleet:1,ships:[1,2]}),/not confirmed/);
  assert.equal(calls.filter(x=>x?.mutation).length,1);assert(!calls.includes('confirmed'));
});
