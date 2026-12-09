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
