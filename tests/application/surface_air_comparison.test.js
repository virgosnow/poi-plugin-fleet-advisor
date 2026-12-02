'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {hybridGain,maintainsParity,balancedHybridImprovement}=require('../../src/application/surface_air_comparison');
function fixture(){
 const store={info:{ships:{1:{api_ship_id:1}},equips:{}},const:{$ships:{1:{api_stype:3,api_maxeq:[1,1,2,2]}},$equips:{}}};
 for(const [id,type,name] of [[1,2,'gun'],[2,2,'gun2'],[3,22,'甲標的 甲型'],[4,45,'fighter'],[5,45,'fighter2'],[6,10,'scout']]){
  store.info.equips[id]={api_slotitem_id:id};store.const.$equips[id]={api_type:[0,0,type],api_name:name};
 }
 const beforeReport={scheme:{ships:[{id:1,slots:[1,3,4,5]}]}},afterReport={scheme:{ships:[{id:1,slots:[1,2,4,3]}]}};
 const reading=(arrivals,s,flagship,extra={})=>({status:'estimated',path:['I','M'],balance:{ratio:1},diagnostics:{
  journeys:{samples:64,completed:arrivals},target:{id:'M',visits:arrivals,sVictories:s,flagshipSunk:flagship},...extra}});
 return {store,beforeReport,afterReport,option:{},landBases:[{targets:['M','M']}],before:reading(52,16,25),after:reading(51,18,28),reading,parity:()=>true};
}
test('hybrid only accepts a one-scenario arrival trade for improved S and flagship outcomes',()=>{
 const f=fixture();assert(hybridGain(f.store,f.beforeReport.scheme,f.afterReport.scheme));
 assert(balancedHybridImprovement(f));
 assert(!balancedHybridImprovement({...f,after:f.reading(50,19,29)}),'two fewer arrivals are rejected');
 assert(!balancedHybridImprovement({...f,after:f.reading(51,16,28)}),'an S improvement is required');
 assert(!balancedHybridImprovement({...f,after:f.reading(51,18,24)}),'a flagship regression is rejected');
 assert(!balancedHybridImprovement({...f,after:f.reading(51,18,28,{branches:[{},{}]})}),'multi-branch evidence is not averaged blindly');
 assert(!balancedHybridImprovement({...f,parity:()=>false}),'lost enroute parity is rejected');
 assert(!balancedHybridImprovement({...f,after:{status:'unknown'}}),'missing results are rejected');
 assert(!balancedHybridImprovement({...f,afterReport:f.beforeReport}),'unrelated fitting cannot use this exception');
});
test('the parity guard protects earlier parity and treats target separately',()=>{
 const item=(own,enemy)=>({steps:[{node:'I',round:1,before:{min:own}},{node:'M',round:1,before:{min:own}}],
  reference:{nodes:[{id:'I',enemyAirPowerRange:{max:enemy}},{id:'M',enemyAirPower:200}]}});
 assert(maintainsParity(item(54,39),item(27,39),['M']));
 assert(!maintainsParity(item(54,39),item(26,39),['M']));
 assert(!maintainsParity(item(54,39),item(27,50),['M']));
 assert(!maintainsParity(item(54,39),{steps:[],reference:{nodes:[]}},['M']));
});
