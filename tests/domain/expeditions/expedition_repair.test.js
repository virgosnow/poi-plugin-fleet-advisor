'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {typeOf,knownTypeOf,repairReference,repairTimeReference}=require('../../../src/domain/expeditions/expedition_repair');
test('engagement classification matches known I and II missions and leaves unknown IDs unclassified',()=>{
 for(const id of [104,113,43,132])assert.equal(knownTypeOf(id),1);
 for(const id of [105,114,115,46,133,141,142])assert.equal(knownTypeOf(id),2);
 for(const id of [1,41,42])assert.equal(knownTypeOf(id),0);
 for(const id of [null,undefined,999,-1])assert.equal(knownTypeOf(id),null);
});
const {missionIncome}=require('../../../src/domain/expeditions/expedition_income');
const {planningNet}=require('../../../src/domain/expeditions/expedition_loadout');
function store(){
 const state={const:{$ships:{},$missions:{104:{api_use_fuel:.5,api_use_bull:.5},105:{api_use_fuel:.5,api_use_bull:.5},1:{api_use_fuel:.5,api_use_bull:.5}},$equips:{}},info:{ships:{},equips:{}}};
 for(let id=1;id<=6;id++){const fuel=id===6?250:20,hp=id===6?100:40;state.const.$ships[id]={api_fuel_max:fuel,api_bull_max:fuel,api_taik:[hp,hp]};
  state.info.ships[id]={api_ship_id:id,api_lv:80,api_maxhp:hp,api_nowhp:hp,api_slot:[],api_slot_ex:-1};}
 return state;
}
const rows=()=>Array.from({length:6},(_,i)=>({id:i+1,slots:[],ex:-1}));
const check=(ratio)=>({checks:Object.entries(require('../../../data/expedition_requirements.json').missions[105].totals).map(([key,right])=>({type:'total'+key[0].toUpperCase()+key.slice(1),left:right*ratio,right}))});
test('combat expedition damage scenarios use bounded affected counts and hull repair costs',()=>{
 const s=store(),before=JSON.stringify(s),one=repairReference(s,rows(),104),two=repairReference(s,rows(),105,check(1));
 assert.equal(typeOf(1),0);assert.equal(repairReference(s,rows(),1),null);
 assert.equal(one.type,1);assert.equal(two.type,2);assert.equal(one.fuel,424);assert.equal(one.steel,798);
 assert.equal(two.fuel,912);assert.equal(two.steel,1715);assert.match(one.note,/最多三艘.*中破/);assert.match(two.note,/1 点耐久.*上限/);
 assert.equal(JSON.stringify(s),before);
});
test('combat II uses the chosen damage scenario even when required stats exceed 220 percent',()=>{
 const s=store(),safe=repairReference(s,rows(),105,check(2.2)),short=repairReference(s,rows(),105,check(2.19));
 assert.equal(safe.protectedLine,false);assert.equal(safe.fuel,short.fuel);assert.equal(safe.steel,short.steel);
 assert.equal(safe.reportedThreshold,true);assert.equal(short.reportedThreshold,false);
 assert.equal(repairReference(s,rows(),105,{checks:check(2.2).checks.slice(1)}).reportedThreshold,false);assert(short.fuel>0);
});
test('additional dock time uses level, hull type and bounded reference damage',()=>{
 const s=store(),entry=[{id:1}];
 Object.assign(s.info.ships[1],{api_lv:99,api_maxhp:40,api_nowhp:40});s.const.$ships[1].api_stype=2;
 assert.equal(repairTimeReference(s,entry,104).totalSeconds,20*635+30);
 assert.equal(repairTimeReference(s,entry,105).totalSeconds,39*635+30);
 s.const.$ships[1].api_stype=1;assert.equal(repairTimeReference(s,entry,104).totalSeconds,20*635*.5+30);
 Object.assign(s.info.ships[1],{api_lv:12,api_nowhp:35});s.const.$ships[1].api_stype=5;
 assert.equal(repairTimeReference(s,entry,104).totalSeconds,15*120*1.5,'already damaged ships do not add a second dock start');
 Object.assign(s.info.ships[1],{api_lv:1,api_nowhp:40});s.const.$ships[1].api_stype=9;s.const.$ships[1].api_name='Гангут';
 assert.equal(repairTimeReference(s,entry,104).totalSeconds,20*10*1.5+30);
 s.const.$ships[1].api_name='大和';assert.equal(repairTimeReference(s,entry,104).totalSeconds,20*10*2+30);
 s.info.ships[1].api_nowhp=1;
 assert.equal(repairReference(s,entry,105).fuel,0);assert.equal(repairTimeReference(s,entry,105).totalSeconds,0);
 delete s.info.ships[1].api_nowhp;assert.equal(repairReference(s,entry,104).status,'unknown');assert.equal(repairTimeReference(s,entry,104).status,'unknown');
 assert.equal(repairTimeReference(s,entry,1),null);
});
test('repair costs are included separately in fuel and steel net income and above-cap planning',()=>{
 const s=store(),entries=rows(),income=missionIncome(s,entries,104),fuel=income.rows.find(row=>row.name==='燃料'),steel=income.rows.find(row=>row.name==='钢材');
 assert.equal(income.repair.status,'reference');assert.equal(fuel.repairCost,424);assert.equal(steel.repairCost,798);
 assert.equal(fuel.net,fuel.success-fuel.cost-fuel.repairCost);assert.equal(steel.greatNet,steel.great-steel.cost-steel.repairCost);
 const before=planningNet(income,104);income.bonus=.21;const capped=planningNet(income,104);
 assert(Number.isFinite(before));assert(Number.isFinite(capped));
 const noRepair={...income,repair:null};assert.equal(planningNet(noRepair,104)-capped,1222);
 delete s.info.ships[1].api_maxhp;delete s.const.$ships[1].api_taik;assert.equal(missionIncome(s,entries,104).repair.status,'unknown');
});
