'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {hybridGain,maintainsParity,preservesBranchOutcomes,balancedHybridImprovement}=require('../../src/application/surface_air_comparison');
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
 assert(!balancedHybridImprovement({...f,after:f.reading(51,18,28,{branches:[{},{}]})}),'incomplete branch evidence is rejected');
 assert(!balancedHybridImprovement({...f,parity:()=>false}),'lost enroute parity is rejected');
 assert(!balancedHybridImprovement({...f,after:{status:'unknown'}}),'missing results are rejected');
 assert(!balancedHybridImprovement({...f,afterReport:f.beforeReport}),'unrelated fitting cannot use this exception');
});
test('merged routes compare matching weighted branches without hiding a weak branch',()=>{
 const f=fixture();
 const branch=(path,weight,arrivals,s,flagship)=>({path,weight,journeys:{samples:64,completed:arrivals},
  target:{id:'M',visits:arrivals,sVictories:s,flagshipSunk:flagship}});
 const old=[branch(['A','M'],.5,40,10,12),branch(['B','M'],.5,42,11,13)];
 const next=[branch(['A','M'],.5,39,12,14),branch(['B','M'],.5,41,13,15)];
 const before=f.reading(40,10,12,{branches:old}),after=f.reading(39,12,14,{branches:next});
 assert(preservesBranchOutcomes(before,after));
 assert(balancedHybridImprovement({...f,before,after}));
 const weak=structuredClone(after);weak.diagnostics.branches[1].journeys.completed=38;
 assert(!preservesBranchOutcomes(before,weak),'a seriously weaker branch cannot be hidden by another');
 const missing=structuredClone(after);delete missing.diagnostics.branches[1].weight;
 assert(!balancedHybridImprovement({...f,before,after:missing}),'unknown branch weight is rejected');
 const changed=structuredClone(after);changed.diagnostics.branches[1].weight=.4;
 assert(!balancedHybridImprovement({...f,before,after:changed}),'changed branch probabilities are rejected');
 const incomplete=f.reading(39,12,14,{branchUncertain:true});
 assert(!balancedHybridImprovement({...f,before:f.before,after:incomplete}),'a representative branch cannot stand in for missing weights');
});
test('the parity guard protects earlier parity and treats target separately',()=>{
 const item=(own,enemy)=>({steps:[{node:'I',round:1,before:{min:own}},{node:'M',round:1,before:{min:own}}],
  reference:{nodes:[{id:'I',enemyAirPowerRange:{max:enemy}},{id:'M',enemyAirPower:200}]}});
 assert(maintainsParity(item(54,39),item(27,39),['M']));
 assert(!maintainsParity(item(54,39),item(26,39),['M']));
 assert(!maintainsParity(item(54,39),item(27,50),['M']));
 assert(!maintainsParity(item(54,39),{steps:[],reference:{nodes:[]}},['M']));
});
