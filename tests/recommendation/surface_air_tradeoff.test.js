'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {surfaceAirTradeoffs}=require('../../src/recommendation/loadout/surface_air_tradeoff');
const {canEquip}=require('../../src/domain/fleet/equipment_rules');
function setup(){
 const store=require('../helpers/workbench_fixture')(),ship=store.info.ships[1],master=store.const.$ships[1];
 Object.assign(master,{api_stype:3,api_slot_num:4,api_maxeq:[1,1,2,2]});ship.api_slot=[101,102,103,104];ship.api_onslot=[1,1,2,2];
 store.const.$shipTypes[3]={api_equip_type:{2:1,10:1,22:1,45:1}};
 for(const [id,type,name] of [[101,45,'水战一'],[102,45,'水战二'],[103,45,'水战三'],[104,45,'水战四'],
  [105,2,'主炮一'],[106,2,'主炮二'],[107,10,'水侦'],[108,22,'甲標的 甲型']]){
  store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:7};
  store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,type],api_houg:type===2?8:0,api_saku:type===10?8:0};
 }
 const scheme={fleet:1,ships:[{id:1,slots:ship.api_slot.slice(),ex:-1}]};
 const inventory=Object.values(store.info.equips).map(item=>({id:item.api_id,master:store.const.$equips[item.api_slotitem_id]}));
 return {store,scheme,inventory};
}
test('surface cruiser can trade water fighters for two guns, scout and opening torpedo',()=>{
 const {store,scheme,inventory}=setup(),before=JSON.stringify(store);
 const options=surfaceAirTradeoffs(store,scheme,inventory),row=options.find(option=>option.ships[0].slots.includes(108));
 assert(row);assert.deepEqual(new Set(row.ships[0].slots),new Set([105,106,107,108]));
 for(const [slot,id] of row.ships[0].slots.entries())assert(canEquip(store,1,id,slot));
 assert.equal(JSON.stringify(store),before);
 const locked=surfaceAirTradeoffs(store,scheme,inventory,[{...scheme.ships[0],keep:{0:true}}]);
 assert(locked.every(option=>option.ships[0].slots[0]===101));
 assert(!locked.some(option=>option.ships[0].slots.includes(108)&&option.ships[0].slots.includes(107)),
  'the held water fighter leaves insufficient room for scout and torpedo');
 const hybrid=options.find(option=>option.ships[0].slots.includes(108)&&option.ships[0].slots.some(id=>[101,102,103,104].includes(id)));
 assert(hybrid,'two guns, torpedo and one fighter are available as a candidate');
 assert.deepEqual(new Set(hybrid.ships[0].slots),new Set([101,105,106,108]));
});
test('five-slot battleship can retain a water fighter while recovering guns and a scout',()=>{
 const {store,scheme,inventory}=setup(),ship=store.info.ships[1],master=store.const.$ships[1];
 Object.assign(master,{api_stype:9,api_slot_num:5,api_maxeq:[5,5,5,8,5]});
 store.const.$shipTypes[9]={api_equip_type:{2:1,10:1,45:1}};
 store.info.equips[109]={api_id:109,api_slotitem_id:101,api_level:0};
 inventory.push({id:109,master:store.const.$equips[101]});
 scheme.ships[0].slots=[101,102,103,104,109];ship.api_slot=scheme.ships[0].slots.slice();
 const options=surfaceAirTradeoffs(store,scheme,inventory),fit=options[0]?.ships[0];
 assert(fit);assert(fit.slots.includes(105)&&fit.slots.includes(106)&&fit.slots.includes(107));
 assert(fit.slots.some(id=>[101,102,103,104,109].includes(id)));
 assert(fit.slots.every((id,i)=>id<=0||canEquip(store,1,id,i)));
 const locked=surfaceAirTradeoffs(store,scheme,inventory,[{...scheme.ships[0],keep:{0:true,1:true,2:true,3:true,4:true}}]);
 assert.deepEqual(locked,[]);
});
