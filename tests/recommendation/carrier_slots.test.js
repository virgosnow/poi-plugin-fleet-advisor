'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {availableEquipment,emptyLoadout,completeCombatLoadout}=require('../../src/recommendation/loadout/loadout_policy');
const {airLoadout,gearVariant}=require('../../src/recommendation/fitting');
const {recommendNormalEquipment,recommendNormalFleet}=require('../../src/recommendation/index');
const {airPower}=require('../../src/domain/fleet/fleet_metrics');
const {estimateRouteAir}=require('../../src/domain/routes/route_air');
const {affordableSupremacy,healthySupremacy,supportedAirGoal}=require('../../src/recommendation/loadout/carrier_policy');

function carrierFixture(capacities=[20,20,44,10,3]){
  const store=fixture(),ship=store.info.ships[1];ship.api_ship_id=6001;
  store.const.$ships[6001]={...store.const.$ships[1],api_id:6001,api_name:'加賀改二',api_stype:11,
    api_slot_num:capacities.length,api_maxeq:capacities};
  Object.assign(ship,{api_slot:capacities.map(()=>-1),api_onslot:capacities.slice()});
  store.const.$shipTypes[11]={api_equip_type:{6:1,7:1,8:1,9:1,2:1,35:1}};
  for(const [id,type,name,stats] of [[9001,8,'流星改',{api_raig:13,api_tyku:1}],
    [9002,7,'艦爆',{api_baku:13,api_tyku:1}],[159,6,'艦戦',{api_tyku:12}],
    [9004,9,'彩雲',{api_saku:9}],[9005,35,'熟練艦載機整備員',{api_houg:10}],
    [9006,2,'中口径主砲',{api_houg:8}]]){
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,type],...stats};
  }
  for(const [id,master] of [[101,9001],[102,9001],[103,9001],[104,9001],[105,9001],
    [201,9002],[202,9002],[301,159],[302,159],[303,159],[401,9004],[501,9005],[601,9006]])
    store.info.equips[id]={api_id:id,api_slotitem_id:master,api_level:0,api_alv:7};
  return store;
}
const scheme=store=>({fleet:1,ships:[{id:1,slots:store.info.ships[1].api_slot.slice(),ex:-1}]});
const type=(store,id)=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type[2];
const types=(store,entry)=>entry.slots.map(id=>type(store,id));
function complete(store,heldSlots=[]){return completeCombatLoadout(store,emptyLoadout(store,scheme(store),heldSlots),
  availableEquipment(store),{area:'2-1',heldSlots}).ships[0];}
const reference={status:'known',enemyAirPower:10,paths:[['Z']],nodes:[{id:'Z',boss:true,enemyAirPower:10}]};

test('carrier fitting uses the post-base enemy interval for the departure rejection',()=>{
  const store=carrierFixture([36,24,18,6]);
  const ref={...reference,landBase:true,enemyAirPower:200,
    nodes:[{id:'Z',boss:true,enemyAirPower:200,enemyAirPowerRange:{min:25,max:30}}]};
  const starting={fleet:1,ships:[{id:1,slots:[101,201,301,401],ex:-1}]};
  const fit=airLoadout(store,starting,availableEquipment(store),300,ref,'superiority',[]);
  assert(fit,'the pre-base 300 threshold must not reject a viable post-base fit');
  assert(reading(store,fit,ref).estimate.margins.superiority.min>=0);
  assert(fit.ships[0].slots.some(id=>[7,8].includes(type(store,id))), 'retain an attacking aircraft');
});

test('carrier seeds use the smallest positive fighter slot even without tiny utility slots',()=>{
  const store=carrierFixture([36,24,18]);
  const entry=complete(store);
  assert.equal(type(store,entry.slots[2]),6);
  assert.deepEqual(types(store,entry).slice(0,2),[8,7]);
});

test('water fighter support belongs to no-carrier and lone-light-carrier fleets',()=>{
  const {waterFighterSupport}=require('../../src/recommendation/loadout/carrier_policy');
  const store=carrierFixture(),base=scheme(store);
  assert.equal(waterFighterSupport(store,base),false);
  store.const.$ships[6001].api_stype=18;assert.equal(waterFighterSupport(store,base),false);
  store.const.$ships[6001].api_stype=7;assert.equal(waterFighterSupport(store,base),true);
  assert.equal(waterFighterSupport(store,{ships:[...base.ships,...base.ships]}),false);
  store.const.$ships[6001].api_stype=16;assert.equal(waterFighterSupport(store,base),true);
});

test('full carriers repair air with fighters while preserving surface equipment and manual water fighters',()=>{
  const store=carrierFixture([36,24,18,6]);
  Object.assign(store.info.ships[2],{api_slot:[801,601,401],api_onslot:[8,8,8]});
  Object.assign(store.const.$ships[2],{api_stype:6,api_slot_num:3,api_maxeq:[8,8,8]});
  store.const.$shipTypes[6]={api_equip_type:{45:1,2:1,9:1}};
  store.const.$equips[9801]={api_id:9801,api_name:'水戦',api_type:[0,0,45,45],api_tyku:20};
  for(const id of [801,802,803])store.info.equips[id]={api_id:id,api_slotitem_id:9801,api_alv:7,api_level:0};
  const entries=[{id:1,slots:[101,201,102,301],ex:-1},{id:2,slots:[801,601,401],ex:-1}];
  const ref={...reference,enemyAirPower:110,nodes:[{id:'Z',boss:true,enemyAirPower:110}]};
  const held=[{id:2,keep:{0:true}}];
  const fit=airLoadout(store,{fleet:1,ships:entries},availableEquipment(store),165,ref,'superiority',held);
  assert.deepEqual(fit.ships[1],entries[1]);
  assert(reading(store,fit,ref).estimate.margins.superiority.min>=0);
  assert.equal(type(store,fit.ships[0].slots[0]),8,'largest slot retains its attacker');
  assert(fit.ships[0].slots.filter(id=>type(store,id)===6).length>=2);
  const severe={...ref,enemyAirPower:230,nodes:[{id:'Z',boss:true,enemyAirPower:230}]};
  const without=airLoadout(store,{fleet:1,ships:entries},availableEquipment(store),345,severe,'superiority',held,{allowWaterFallback:false});
  const fallback=airLoadout(store,{fleet:1,ships:entries},availableEquipment(store),345,severe,'superiority',held);
  assert(reading(store,without,severe).estimate.margins.superiority.min<0);
  assert(reading(store,fallback,severe).estimate.margins.superiority.min>=0);
  assert.equal(fallback.ships[1].slots[0],801,'manual water fighter remains fixed during fallback');
  assert(fallback.ships[1].slots.some(id=>id===802||id===803));
});

test('small fleets can still free a gun slot for necessary water fighter cover',()=>{
  const store=carrierFixture([2,2,2]);
  store.const.$ships[6001].api_stype=3;
  store.const.$shipTypes[3]={api_equip_type:{2:1,45:1}};
  store.const.$equips[9801]={api_id:9801,api_name:'水戦',api_type:[0,0,45,45],api_tyku:10};
  store.info.equips[801]={api_id:801,api_slotitem_id:9801,api_alv:7,api_level:0};
  store.info.equips[602]={api_id:602,api_slotitem_id:9006,api_alv:0,api_level:0};
  const base={fleet:1,ships:[{id:1,slots:[601,602,-1],ex:-1}]};
  const ref={...reference,enemyAirPower:20,nodes:[{id:'Z',boss:true,enemyAirPower:20}]};
  const fit=airLoadout(store,base,availableEquipment(store),30,ref,'superiority',[{id:1,keep:{2:true}}]);
  assert.equal(fit.ships[0].slots[2],-1,'held empty slot remains empty');
  assert(fit.ships[0].slots.includes(801));
  assert(reading(store,fit,ref).estimate.margins.superiority.min>=0);
});

test('a small surface fleet can cover 2-2 with distinct bomber copies while retaining guns and opening torpedoes',()=>{
  const store=fixture(),ships=[];
  for(const [key,type,name,aa] of [[8101,2,'主砲',0],[8102,22,'甲標的 甲型',0],[8103,10,'水偵',0],
    [8104,11,'瑞雲12型',3],[8105,45,'二式水戦改(熟練)',5]]){
    store.const.$equips[key]={api_id:key,api_name:name,api_type:[0,0,type,type],api_tyku:aa};
  }
  for(const [i,stype,capacity] of [[1,6,7],[2,16,6],[3,3,2]]){
    const slots=[1,2,3,4].map(k=>i*1000+k),max=[0,0,capacity,0];
    store.const.$ships[i]={...store.const.$ships[1],api_id:i,api_stype:stype,api_slot_num:4,api_maxeq:max};
    store.const.$shipTypes[stype]={api_equip_type:{2:1,10:1,11:1,22:1,45:1}};
    store.info.ships[i]={...store.info.ships[1],api_id:i,api_ship_id:i,api_slot:slots,api_onslot:max};
    slots.forEach((id,k)=>{store.info.equips[id]={api_id:id,api_slotitem_id:[8101,8101,8103,8102][k],api_level:0};});
    store.info.equips[8200+i]={api_id:8200+i,api_slotitem_id:8104,api_level:0,api_alv:7};
    ships.push({id:i,slots,ex:-1});
  }
  store.info.equips[8301]={api_id:8301,api_slotitem_id:8105,api_level:0,api_alv:7};
  const base={fleet:1,ships},before=structuredClone(base),ref={status:'known',enemyAirPower:27,paths:[['E','K']],
    nodes:[{id:'E',enemyAirPower:0,antiAir:{status:'known',fixed:0,proportion:0}},{id:'K',enemyAirPower:27,boss:true}]};
  const fit=(reference,held=[])=>airLoadout(store,base,availableEquipment(store),41,reference,'superiority',held);
  const result=fit(ref);
  assert.deepEqual(result.ships.map(e=>types(store,e)),ships.map(()=>[2,2,11,22]));
  assert.equal(new Set(result.ships.map(e=>e.slots[2])).size,3);
  assert.equal(reading(store,result,ref).estimate.boss.before.min,46);
  assert.deepEqual(base,before);
  const severe={...ref,nodes:[{...ref.nodes[0],antiAir:{status:'known',fixed:7,proportion:0}},ref.nodes[1]]};
  const fallback=fit(severe);
  assert(fallback.ships.some(e=>e.slots.includes(8301)));
  assert(!fallback.ships.some(e=>types(store,e).includes(11)),'a failed bomber package is rolled back before fighter fitting');
  const locked=fit(ref,[{id:1,keep:{2:true}}]);
  assert.equal(locked.ships[0].slots[2],ships[0].slots[2]);
  assert(locked.ships.some(e=>e.slots.includes(8301)));
});

function jetCarrierFixture(){
  const store=carrierFixture([34,21,10,6]);store.info.resources=[1000,1000,1000,1000];
  Object.assign(store.const.$shipTypes[11].api_equip_type,{56:1,57:1});
  for(const [id,t,bomb,aa] of [[199,57,15,6],[200,57,11,12],[548,56,0,17]]){
    store.const.$equips[id]={api_id:id,api_name:`喷气${id}`,api_type:[0,0,t,t],api_baku:bomb,api_tyku:aa};
    const iid=10000+id;store.info.equips[iid]={api_id:iid,api_slotitem_id:id,api_level:0,api_alv:7};
  }
  store.info.ships[1].api_slot=[101,201,301,401];store.info.ships[1].api_lucky=[15,50];
  return store;
}

test('jet alternatives compare both bomber roles, jet fighter CIs and conventional outfits using unique inventory instances',()=>{
  const {jetLoadouts}=require('../../src/recommendation/loadout/jet_fitting');
  const store=jetCarrierFixture(),before=JSON.stringify(store),base=scheme(store);
  const alternatives=jetLoadouts(store,base,availableEquipment(store));
  assert(alternatives.length<=12);
  for(const mid of [199,200,548])assert(alternatives.some(s=>s.ships[0].slots.some(id=>store.info.equips[id]?.api_slotitem_id===mid)));
  assert(alternatives.some(s=>types(store,s.ships[0]).includes(56)&&types(store,s.ships[0]).includes(57)));
  for(const s of alternatives){
    const all=s.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
    assert.equal(new Set(all).size,all.length);assert(all.every(id=>store.info.equips[id]));
    assert(s.ships[0].slots.slice(2).every(id=>type(store,id)!==57));
  }
  base.ships[0].slots[1]=10199;
  assert(jetLoadouts(store,base,availableEquipment(store)).some(s=>types(store,s.ships[0]).includes(7)));
  assert.equal(JSON.stringify(store),before);
});

test('jet alternatives preserve manual equipment and do not assume all carriers can equip jets',()=>{
  const {jetLoadouts}=require('../../src/recommendation/loadout/jet_fitting');
  const store=jetCarrierFixture(),base=scheme(store);base.ships[0].slots[0]=10199;
  const held=[{...base.ships[0],keep:{0:true,1:true,2:true,3:true}}];
  assert.deepEqual(jetLoadouts(store,base,availableEquipment(store),{heldSlots:held}),[]);
  delete store.const.$shipTypes[11].api_equip_type[56];delete store.const.$shipTypes[11].api_equip_type[57];
  store.info.ships[1].api_slot=[101,201,301,401];
  assert.deepEqual(jetLoadouts(store,scheme(store),availableEquipment(store)),[]);
});

test('automatic jets require FBA or a confirmed jet CI on their own carrier with positive full capacities',()=>{
  const {jetCutInAllowed}=require('../../src/recommendation/loadout/carrier_policy');
  const store=jetCarrierFixture(),base=scheme(store),entry=base.ships[0];
  const allowed=slots=>{entry.slots=slots;return jetCutInAllowed(store,base);};
  assert.equal(allowed([101,10199,301,401]),false,'jB cannot replace the only B');
  assert.equal(allowed([10199,201,301,401]),false,'jB cannot replace the only A');
  assert.equal(allowed([101,201,10199,401]),false,'BA is not a substitute for FBA');
  assert.equal(allowed([101,201,301,10199]),true,'FBA plus a spare jet slot');
  store.const.$ships[6001].api_maxeq[3]=0;
  assert.equal(allowed([101,201,301,10199]),false,'the extra jet itself also needs a positive capacity');
  store.const.$ships[6001].api_maxeq[3]=6;
  assert.equal(allowed([101,201,10548,401]),true,'jFBA');
  assert.equal(allowed([10199,201,10548,401]),true,'jFjB');
  assert.equal(allowed([10199,10200,10548,401]),true,'jFjBjB');
  store.info.ships[1].api_onslot[2]=0;
  assert.equal(allowed([10199,201,10548,401]),true,'recommendation assumes full resupply');
  store.const.$ships[6001].api_maxeq[2]=0;
  assert.equal(allowed([10199,201,10548,401]),false,'zero-capacity jF cannot form a CI');
  delete store.const.$ships[6001].api_maxeq[2];
  assert.equal(allowed([10199,201,10548,401]),false,'unknown capacity does not confirm a CI');
});

test('manual jets remain exempt but cannot exempt another automatic jet or borrow another carrier CI',()=>{
  const {jetCutInAllowed}=require('../../src/recommendation/loadout/carrier_policy');
  const store=jetCarrierFixture(),base=scheme(store);base.ships[0].slots=[101,10199,301,401];
  const held=[{...base.ships[0],slots:base.ships[0].slots.slice(),keep:{1:true}}];
  assert.equal(jetCutInAllowed(store,base,held),true);
  base.ships[0].slots[0]=10200;
  assert.equal(jetCutInAllowed(store,base,held),false,'an extra automatic jet still needs CI');
  base.ships[0].slots[0]=101;base.ships[0].slots[1]=10200;
  assert.equal(jetCutInAllowed(store,base,held),false,'held instance identity matters');
  base.ships.push({id:2,slots:[101,201,301,401],ex:-1});
  assert.equal(jetCutInAllowed(store,base),false,'another carrier FBA does not help');
});

test('two open attack slots can form a jet pair while preserving a scout and a held slot',()=>{
  const {jetLoadouts}=require('../../src/recommendation/loadout/jet_fitting');
  const store=jetCarrierFixture(),base=scheme(store);
  base.ships[0].slots=[101,201,401,501];
  const run=keep=>jetLoadouts(store,base,availableEquipment(store),{heldSlots:[{id:1,keep}]});
  const fits=run({3:true});
  assert.equal(fits.length,2);
  for(const fit of fits)assert.deepEqual(types(store,fit.ships[0]),[56,57,9,35]);
  assert.deepEqual(run({0:true}),[]);
  assert.deepEqual(run({1:true}),[]);
  delete store.info.equips[10548];
  assert.deepEqual(run({}),[]);
});

test('jet enumeration keeps atomic CI combinations while rejecting CI-breaking singles and protecting small slots',()=>{
  const {jetLoadouts}=require('../../src/recommendation/loadout/jet_fitting');
  const {jetCutInAllowed}=require('../../src/recommendation/loadout/carrier_policy');
  const jets=require('../../src/domain/combat/jet_aviation');
  const store=jetCarrierFixture(),base=scheme(store);
  const variants=jetLoadouts(store,base,availableEquipment(store));
  assert(variants.every(s=>jetCutInAllowed(store,s)));
  for(const mode of ['jFBA','jFjB','jFjBjB'])assert(variants.some(s=>jets.carrierModes(types(store,s.ships[0])).includes(mode)),mode);
  delete store.info.equips[10548];
  assert.deepEqual(jetLoadouts(store,base,availableEquipment(store)),[],'two protected small slots leave no room for FBA plus a jet');
  store.const.$ships[6001].api_maxeq=[34,24,18,9];store.info.ships[1].api_onslot=[34,24,18,9];
  base.ships[0].slots=[101,201,302,301];
  const mixed=jetLoadouts(store,base,availableEquipment(store));
  for(const mid of [199,200])assert(mixed.some(s=>s.ships[0].slots.includes(10000+mid)),'compare both jet bombers');
  assert(mixed.every(s=>jets.carrierModes(types(store,s.ships[0])).includes('FBA')));
  assert(mixed.every(s=>type(store,s.ships[0].slots[3])!==57));
});

test('10-plane protection is shared by ordinary completion, jet alternatives and later air fitting',()=>{
  const {jetLoadouts}=require('../../src/recommendation/loadout/jet_fitting');
  const {smallCarrierSlot,jetCutInAllowed}=require('../../src/recommendation/loadout/carrier_policy');
  for(const capacity of [10,11,12]){
    const store=jetCarrierFixture();delete store.info.equips[10548];
    store.const.$ships[6001].api_maxeq=[34,21,capacity,9];store.info.ships[1].api_onslot=[34,21,capacity,9];
    const before=JSON.stringify(store),entry=complete(store),base={fleet:1,ships:[entry]};
    assert.equal(smallCarrierSlot(store.info.ships[1],store.const.$ships[6001],2),capacity<=10);
    assert.equal([7,8].includes(type(store,entry.slots[2])),capacity>10,'11 and 12 are ordinary attack slots');
    const variants=jetLoadouts(store,base,availableEquipment(store));
    if(capacity<=10)assert.deepEqual(variants,[],'protected slots cannot be used to squeeze in a jet');
    else{
      assert(variants.some(v=>type(store,v.ships[0].slots[2])===57),'jet bombers follow the same threshold');
      for(const v of variants){
        assert(jetCutInAllowed(store,v));
        const ids=v.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
        assert.equal(ids.length,new Set(ids).size);
        const ref={...reference,nodes:[{...reference.nodes[0],kind:'battle',antiAir:{status:'known',proportion:0,fixed:0}}]};
        const fitted=airLoadout(store,v,availableEquipment(store),15,ref);
        assert(jetCutInAllowed(store,fitted));
        assert(reading(store,fitted,ref).estimate.margins.superiority.min>=0);
        assert(![7,8,57].includes(type(store,fitted.ships[0].slots[3])),'nine-plane slots stay protected');
      }
    }
    assert.equal(JSON.stringify(store),before);
  }
});

test('conventional completion and later air fitting never buy jets by losing the carrier CI',()=>{
  const {jetCutInAllowed}=require('../../src/recommendation/loadout/carrier_policy');
  const store=jetCarrierFixture(),before=JSON.stringify(store),entry=complete(store);
  assert(!types(store,entry).some(t=>[56,57,58].includes(t)),'base seed remains available without jets');
  const fitted=airLoadout(store,{fleet:1,ships:[entry]},availableEquipment(store),15,reference);
  assert(jetCutInAllowed(store,fitted));
  assert.equal(JSON.stringify(store),before);
});

test('jet scoring separates attack stages and charges whole-sortie steel; no jets retain the fast path',()=>{
  const {scoreRoute,carrierStrike}=require('../../src/recommendation/scoring');
  const {projectFleet}=require('../../src/domain/fleet/fleet_metrics');
  const store=jetCarrierFixture(),profile={area:'1-1',routeKey:'A>C',examples:[['A','C']],counts:{surface:{maximum:2},air:{maximum:0},asw:{maximum:0},night:{maximum:0}}};
  // Keep this numeric scoring fixture inside the recorded blue-bonus range.
  store.const.$ships[1]={...store.const.$ships[6001],api_id:1,api_ctype:0,api_aftershipid:0};store.info.ships[1].api_ship_id=1;
  for(const [old,id] of [[9001,8],[9002,7],[159,6],[9004,9],[9005,35],[9006,2]]){
    store.const.$equips[id]={...store.const.$equips[old],api_id:id};
    for(const e of Object.values(store.info.equips))if(e.api_slotitem_id===old)e.api_slotitem_id=id;
  }
  const score=()=>{
    const s=scheme(store),ship=store.info.ships[1],master=store.const.$ships[ship.api_ship_id];
    const targets=projectFleet(store,{organization:{targets:[1]},equipment:{expected:[{shipId:1,state:s.ships[0]}]}});
    const result={chanceRange:[1,1],verdict:'guaranteed',airControl:{fleetAirPower:airPower(store,targets)}};
    const rows=[{id:1,ship,master,stype:11,level:50,fuel:80,ammo:80}];
    return {scores:scoreRoute(result,profile,rows,'superiority',profile.area,store,s),strike:carrierStrike(store,rows,s)};
  };
  assert.equal(score().scores.jetAviation,undefined);
  store.info.ships[1].api_slot[1]=10199;
  const normalSteel=score(),jet=normalSteel.scores.jetAviation;
  assert.equal(jet.status,'bounded',jet.reasons.join('；'));assert(jet.assault.min>0);assert(jet.steelPerBattle>0);
  const paths=normalSteel.scores.routeAirEstimate.paths;
  const total=paths.reduce((n,p)=>n+(p.steelConsumed.min+p.steelConsumed.max)/2,0)/paths.length;
  assert.equal(jet.steelPerSortie,total);
  assert(jet.steelPerSortie>jet.steelPerBattle,'multiple jet stages are not averaged away as one battle');
  assert.equal(jet.steelPenalty,total*0.1);
  assert.equal(jet.steelCostBasis,'routeEstimate');
  assert(jet.ciAdjustment<0,'replacing the only normal B loses FBA; a jet is not a normal B');
  assert.equal(normalSteel.scores.carrierStrikeProxy,normalSteel.strike,'ordinary attack proxy excludes the additional assault');
  store.info.resources[2]=0;
  const empty=score();assert.deepEqual(empty.scores.jetAviation.assault,{min:0,max:0});
  assert.equal(empty.scores.jetAviation.steelPerBattle,0);assert.equal(empty.strike,normalSteel.strike);
  assert.equal(empty.scores.jetAviation.steelPerSortie,0);assert.equal(empty.scores.jetAviation.steelPenalty,0);
  profile.area='1-5';profile.examples=[['A','D','E','J']];
  const noAssault=score().scores.jetAviation;assert.equal(noAssault.assault.max,0);assert.equal(noAssault.steelPerBattle,0);
  store.const.$equips[199].api_type=[0,0,58,58];profile.area='1-1';profile.examples=[['A','C']];
  const unsupported=score().scores.jetAviation;assert.equal(unsupported.status,'unknown');
  assert.equal(unsupported.assault.max,null);assert.equal(unsupported.ordinary,null,'unknown jet-attacker power is not a numeric zero');
});

test('carrier reserves 10- and 3-plane slots for utility and keeps both attack types in larger slots',()=>{
  const store=carrierFixture(),before=JSON.stringify(store),entry=complete(store),fitted=types(store,entry);
  assert(fitted.slice(0,3).includes(7));assert(fitted.slice(0,3).includes(8));
  assert(fitted.slice(3).every(t=>![7,8].includes(t)));
  assert(fitted.slice(3).every(t=>[6,9,2,35].includes(t)));
  assert.equal(JSON.stringify(store),before);
});

test('surplus air power does not convert small fighters back into attack aircraft',()=>{
  const store=carrierFixture();store.info.ships[1].api_slot=[101,102,201,301,302];
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),15,reference).ships[0];
  assert(types(store,fitted).slice(3).every(t=>![7,8].includes(t)));
});

test('air fitting repairs the reported tiny attack slot without sacrificing the air goal',()=>{
  const store=carrierFixture();store.info.ships[1].api_slot=[101,102,201,301,103];
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),15,reference).ships[0];
  assert(![7,8].includes(type(store,fitted.slots[4])));
  assert(types(store,fitted).includes(8));assert(types(store,fitted).includes(7));
});

test('small carrier slots prefer legal firepower over unnecessary reconnaissance when fighters are unavailable',()=>{
  for(const expected of [35,2]){
    const store=carrierFixture([24,18,3]);
    for(const [id,item] of Object.entries(store.info.equips)){
      const t=type(store,id);
      if(t===6||expected===2&&t===35)delete store.info.equips[id];
    }
    assert.equal(type(store,complete(store).slots[2]),expected);
  }
});

test('illegal firepower gear is not forced into small carrier slots',()=>{
  const store=carrierFixture([24,18,3]);delete store.const.$shipTypes[11].api_equip_type[2];
  for(const id of [301,302,303,401,501])delete store.info.equips[id];
  assert.equal(complete(store).slots[2],-1);
});

test('zero-capacity carrier slots use legal firepower equipment rather than grounded fighters or reconnaissance',()=>{
  const store=carrierFixture([24,18,0]),entry=complete(store);
  assert.equal(type(store,entry.slots[2]),35);
});

test('manual small-slot attack aircraft and explicit gaps remain authoritative',()=>{
  const store=carrierFixture(),held=[{id:1,slots:[-1,-1,-1,-1,103],ex:-1,keep:{4:true}}];
  const entry=complete(store,held);assert.equal(entry.slots[4],103);
  const fitted=airLoadout(store,{fleet:1,ships:[entry]},availableEquipment(store),15,reference,'superiority',held);
  assert.equal(fitted.ships[0].slots[4],103);
  const gap=complete(store,[{id:1,slots:[-1,-1,-1,-1,-1],ex:-1,keep:{4:true}}]);
  assert.equal(gap.slots[4],-1);
});

test('carriers with only small slots retain an attack aircraft instead of becoming unarmed',()=>{
  const store=carrierFixture([8,8,3]),entry=complete(store);
  assert(types(store,entry).some(t=>[7,8].includes(t)));
});

test('small-slot protection is independent of slot order and does not compact large-slot attackers into a gap',()=>{
  const store=carrierFixture([3,24,18]);
  assert(![7,8].includes(type(store,complete(store).slots[0])));
  for(const id of [301,302,303,401,501,601])delete store.info.equips[id];
  assert(![7,8].includes(type(store,complete(store).slots[0])));
});

test('equipment search preserves small-slot utility after air and route variants',()=>{
  const store=carrierFixture(),before=JSON.stringify(store);
  const entry=recommendNormalEquipment(store,{scheme:scheme(store),area:'2-1'}).scheme.ships[0];
  assert(types(store,entry).slice(3).every(t=>![7,8].includes(t)));
  assert(types(store,entry).some(t=>[7,8].includes(t)));
  const ids=entry.slots.concat(entry.ex).filter(id=>id>0);assert.equal(new Set(ids).size,ids.length);
  assert.equal(JSON.stringify(store),before);
});

function twoCarrierFixture(){
  const store=carrierFixture();
  store.const.$ships[6002]={...store.const.$ships[6001],api_id:6002,api_name:'Intrepid改'};
  store.info.ships[2]={...store.info.ships[1],api_id:2,api_ship_id:6002,api_slot:[-1,-1,-1,-1,-1],api_onslot:[20,20,44,10,3]};
  for(const id of [304,305,306])store.info.equips[id]={api_id:id,api_slotitem_id:159,api_level:0,api_alv:7};
  const initial={fleet:1,ships:[...scheme(store).ships,{id:2,slots:[-1,-1,-1,-1,-1],ex:-1}]};
  const base=completeCombatLoadout(store,initial,availableEquipment(store),{area:'2-1'});
  return {store,base};
}
function reading(store,fitted,ref){
  const air=airPower(store,fitted.ships.map(entry=>{
    const ship=store.info.ships[entry.id];return {id:entry.id,ship,master:store.const.$ships[ship.api_ship_id],
      before:{slots:ship.api_slot,ex:ship.api_slot_ex},after:entry};
  }));
  return {air,estimate:estimateRouteAir(air,ref)};
}

test('two well-equipped carriers may buy route-wide supremacy with one expendable attack slot',()=>{
  const {store,base}=twoCarrierFixture();
  const ref={...reference,enemyAirPower:95,nodes:[{id:'Z',boss:true,enemyAirPower:95}]};
  const start=reading(store,base,ref);assert(start.estimate.margins.superiority.min>=0);
  assert(start.estimate.margins.supremacy.min<0);
  const fitted=airLoadout(store,base,availableEquipment(store),143,ref);
  const result=reading(store,fitted,ref);
  assert(result.estimate.margins.supremacy.min>=0);
  assert(affordableSupremacy(store,base,fitted));
  assert(healthySupremacy(store,fitted,result.air,result.estimate));
  for(const entry of fitted.ships){assert(types(store,entry).slice(0,3).includes(7));assert(types(store,entry).slice(0,3).includes(8));}
});

test('optional supremacy rolls back when it would remove too many attack slots',()=>{
  const {store,base}=twoCarrierFixture();
  const ref={...reference,enemyAirPower:145,nodes:[{id:'Z',boss:true,enemyAirPower:145}]};
  const fitted=airLoadout(store,base,availableEquipment(store),218,ref);
  const result=reading(store,fitted,ref);
  assert(result.estimate.margins.superiority.min>=0);
  assert(result.estimate.margins.supremacy.min<0);
  assert.deepEqual(fitted,base);
});

test('losing one very large strike slot also exceeds the optional supremacy cost budget',()=>{
  const {store,base}=twoCarrierFixture(),expensive=structuredClone(base);
  assert.equal(type(store,expensive.ships[0].slots[2]),8);
  expensive.ships[0].slots[2]=305;
  assert.equal(affordableSupremacy(store,base,expensive),false);
});

test('optional supremacy requires high-performance fighters and keeps manual strike slots',()=>{
  const {store,base}=twoCarrierFixture();store.const.$equips[159].api_tyku=9;
  const ref={...reference,enemyAirPower:75,nodes:[{id:'Z',boss:true,enemyAirPower:75}]};
  const fitted=airLoadout(store,base,availableEquipment(store),113,ref);
  assert.equal(healthySupremacy(store,fitted,reading(store,fitted,ref).air,reading(store,fitted,ref).estimate),false);
  fitted.ships.forEach((e,i)=>assert.deepEqual(e.slots.slice(0,3),base.ships[i].slots.slice(0,3)));
  store.const.$equips[159].api_tyku=12;
  const stronger={...ref,enemyAirPower:100,nodes:[{id:'Z',boss:true,enemyAirPower:100}]};
  const held=base.ships.map(entry=>({id:entry.id,keep:{0:true,1:true,2:true}}));
  const manual=airLoadout(store,base,availableEquipment(store),150,stronger,'superiority',held);
  manual.ships.forEach((e,i)=>assert.deepEqual(e.slots.slice(0,3),base.ships[i].slots.slice(0,3)));
});

test('supremacy is assessed after sequential losses and rejected when enemy AA is unknown',()=>{
  const {store,base}=twoCarrierFixture();
  const ref={status:'known',enemyAirPower:100,paths:[['A','Z']],nodes:[
    {id:'A',enemyAirPower:100,antiAir:{status:'unknown',reason:'测试缺失防空'}},
    {id:'Z',boss:true,enemyAirPower:100}]};
  const fitted=airLoadout(store,base,availableEquipment(store),150,ref);
  assert.equal(reading(store,fitted,ref).estimate.status,'unknown');
  assert.deepEqual(fitted,base);
});

test('equipment search favors healthy supremacy when two carriers can afford it',()=>{
  const {store,base}=twoCarrierFixture();
  const recommendation=recommendNormalEquipment(store,{scheme:base,area:'2-1'}),fitted=recommendation.scheme;
  const {routeAirReference}=require('../../src/domain/routes/route_air');
  const ref=routeAirReference({},'2-1',{examples:[recommendation.selectedPath]});
  const result=reading(store,fitted,ref);
  assert(healthySupremacy(store,fitted,result.air,result.estimate));
});

test('fleet recommendation applies small-slot protection and can retain healthy supremacy',()=>{
  const {store}=twoCarrierFixture(),before=JSON.stringify(store);
  const result=recommendNormalFleet(store,{area:'2-1',routeKey:'C>D>H',airGoal:'superiority',fixedShipIds:[1,2],limit:3});
  assert(result.recommendations.length>0);
  for(const row of result.recommendations)for(const id of [1,2]){
    const entry=row.scheme.ships.find(s=>s.id===id);assert(entry);
    assert(types(store,entry).slice(3).every(t=>![7,8].includes(t)));
  }
  assert(result.recommendations.some(row=>row.scores.opportunisticSupremacy));
  assert.equal(JSON.stringify(store),before);
});

function fighterBomberFixture(){
  const store=carrierFixture([24,18,3]);
  store.const.$equips[159].api_tyku=5;
  store.const.$equips[233]={api_id:233,api_name:'F4U-1D',api_type:[0,0,7,7],api_houg:1,api_baku:7,api_tyku:7,api_saku:1};
  store.info.equips[701]={api_id:701,api_slotitem_id:233,api_level:0,api_alv:7};
  store.info.ships[1].api_slot=[101,201,301];
  return store;
}

test('F4U-1D can close an air-power gap while retaining the torpedo, bomber and pure fighter combination',()=>{
  const store=fighterBomberFixture();
  store.const.$ships[6001].api_maxeq[2]=12;store.info.ships[1].api_onslot[2]=12;
  store.const.$equips[159].api_tyku=12;
  store.const.$equips[9001].api_tyku=0;store.const.$equips[9002].api_tyku=0;
  const before=JSON.stringify(store);
  const ref={...reference,enemyAirPower:54,nodes:[{id:'Z',boss:true,enemyAirPower:54}]};
  assert(reading(store,scheme(store),ref).estimate.margins.superiority.min<0);
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),81,ref);
  assert.deepEqual(fitted.ships[0].slots,[101,701,301]);
  const result=reading(store,fitted,ref);
  assert(result.estimate.margins.superiority.min>=0);
  assert(supportedAirGoal(result.air,ref,'superiority'));
  const attrition={...ref,paths:[['A','Z']],nodes:[
    {id:'A',enemyAirPower:54,antiAir:{status:'known',proportion:0.2,fixed:6}},...ref.nodes]};
  assert.equal(supportedAirGoal(result.air,attrition,'superiority'),false,
    'a comfortable departure value is insufficient after known stage-two AA losses');
  const plane=result.air.slots.find(s=>s.itemId===701);
  assert.equal(plane.aircraftType,7);assert(plane.proficiencyBonus[0]<4,'bomber proficiency is not fighter proficiency');
  assert.equal(JSON.stringify(store),before);
});

test('fighter-bomber air support is rejected when it only just meets the target or relies on weak fighter cover',()=>{
  const store=fighterBomberFixture();
  const ref={...reference,enemyAirPower:38,nodes:[{id:'Z',boss:true,enemyAirPower:38}]};
  const fragile={fleet:1,ships:[{id:1,slots:[101,701,301],ex:-1}]};
  const result=reading(store,fragile,ref);
  assert(result.estimate.margins.superiority.min>=0,'nominal air superiority alone is insufficient');
  assert.equal(supportedAirGoal(result.air,ref,'superiority'),false);
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),57,ref);
  assert(!fitted.ships[0].slots.includes(701),'later fighter swaps cannot bypass the safety buffer');
  const unknown={...ref,paths:[['A','Z']],nodes:[{id:'A',enemyAirPower:38,antiAir:{status:'unknown'}},...ref.nodes]};
  assert.equal(supportedAirGoal(result.air,unknown,'superiority'),false);
});

test('fighter-bombers are not preferred over stronger bombers when their air power is unnecessary',()=>{
  const store=fighterBomberFixture();store.const.$equips[159].api_tyku=12;
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),15,reference);
  assert.equal(fitted.ships[0].slots[1],201);
});

test('a manually held bomber cannot be exchanged for F4U-1D to repair air power',()=>{
  const store=fighterBomberFixture(),held=[{id:1,keep:{1:true}}];
  const ref={...reference,enemyAirPower:38,nodes:[{id:'Z',boss:true,enemyAirPower:38}]};
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),57,ref,'superiority',held);
  assert.equal(fitted.ships[0].slots[1],201);
});

test('F4U-1D is bomber B in carrier cut-ins and a live ground bomber, never pure fighter F',()=>{
  const store=fighterBomberFixture(),entry={id:1,slots:[101,701,301],ex:-1};
  const {fleetMechanisms}=require('../../src/domain/combat/ship_mechanisms');
  const cutin=()=>fleetMechanisms(store,[entry]).get(1).find(b=>b.key==='carrier-ci');
  assert.equal(cutin().label,'战爆联合·FBA');
  entry.slots[2]=-1;assert.equal(cutin().label,'战爆联合·BA');
  const {carrierGroundState}=require('../../src/domain/combat/installation_attack');
  assert.equal(carrierGroundState([{master:store.const.$equips[233],planes:18}]),'ready');
  assert.equal(carrierGroundState([{master:store.const.$equips[233],planes:0}]),'blocked');
});

test('ground fitting can replace a conventional bomber with F4U-1D to unlock attacks against land targets',()=>{
  const store=fighterBomberFixture(),before=JSON.stringify(store);
  const {groundLoadouts}=require('../../src/recommendation/loadout/ground_fitting');
  const profile={examples:[['Z']],mapPreview:{nodes:[{id:'Z',kind:'battle',enemies:[{name:'港湾棲姫'}]}]},
    counts:{surface:{maximum:1},asw:{maximum:0}}};
  const variants=groundLoadouts(store,scheme(store),availableEquipment(store),{profile});
  assert(variants.some(s=>s.ships[0].slots[1]===701));
  const held=groundLoadouts(store,scheme(store),availableEquipment(store),{profile,heldSlots:[{id:1,keep:{1:true}}]});
  assert(held.every(s=>s.ships[0].slots[1]===201));
  assert.equal(JSON.stringify(store),before);
});

function fiveTwoLoSFixture(los=400){
  const {store}=twoCarrierFixture();
  for(const [id,name,caps] of [[1,'翔鶴改二甲',[34,21,12,9]],[2,'瑞鶴改二甲',[34,24,12,6]]]){
    const s=store.info.ships[id],m=store.const.$ships[s.api_ship_id];
    Object.assign(m,{api_name:name,api_slot_num:4,api_maxeq:caps});
    Object.assign(s,{api_slot:[-1,-1,-1,-1],api_onslot:caps,api_sakuteki:[los,los]});
  }
  for(const id of [3,4,5,6]){
    store.const.$ships[id].api_stype=id<5?5:2;
    store.info.ships[id].api_sakuteki=[los,los];
  }
  for(const id of [402,403,404])store.info.equips[id]={...store.info.equips[401],api_id:id};
  const initial={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:store.info.ships[id].api_slot.slice(),ex:-1}))};
  const base=completeCombatLoadout(store,initial,availableEquipment(store),{area:'5-2'});
  return {store,base,profile:require('../../src/domain/routes/sortie_profile').previewForMap('5-2',
    {paths:[['B','C','D','F','O']]})};
}

test('LoS fitting leaves attackers alone on maps without a LoS gate and on already-qualified 5-2 fleets',()=>{
  const {store,base,profile}=fiveTwoLoSFixture(),before=JSON.stringify(store);
  assert.equal(gearVariant(store,base,availableEquipment(store),'los',profile,'5-2'),null);
  const noGate=require('../../src/domain/routes/sortie_profile').previewForMap('2-1');
  assert.equal(gearVariant(store,base,availableEquipment(store),'los',noGate,'2-1'),null);
  assert.equal(gearVariant(store,base,availableEquipment(store),'los',profile,'5-2',undefined,
    {allowCombatLoss:true,stopWhen:()=>false}),null,'a non-LoS failure must not keep raising LoS');
  assert.equal(JSON.stringify(store),before);
});

test('5-2 equipment and full-fleet recommendations retain large-slot BA once LoS is sufficient',()=>{
  const {store,base}=fiveTwoLoSFixture(),before=JSON.stringify(store);
  const args={area:'5-2',routeKey:'B>C>D>F>O'};
  const equipment=recommendNormalEquipment(store,{...args,scheme:base});
  const full=recommendNormalFleet(store,{...args,airGoal:'superiority',fixedShipIds:[1,2,3,4,5,6]});
  assert(full.recommendations.length>0);
  for(const fitted of [equipment.scheme,...full.recommendations.map(r=>r.scheme)]){
    const carriers=fitted.ships.filter(entry=>[1,2].includes(entry.id));
    assert.equal(carriers.length,2,'both fixed carriers remain in the fleet');
    for(const entry of carriers){
      assert(types(store,entry).slice(0,2).includes(7));
      assert(types(store,entry).slice(0,2).includes(8));
      assert(entry.slots.every((id,k)=>store.info.ships[entry.id].api_onslot[k]>10||![7,8].includes(type(store,id))));
    }
    const ids=fitted.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
    assert.equal(new Set(ids).size,ids.length);
    assert.equal(require('../../src/domain/routes/route_plans').planningPath(
      require('../../src/domain/routes/normal_routes').evaluateNormalRoute(store,{...args,scheme:fitted}),
      ['B','C','D','F','O']).chance.probability,1);
  }
  assert(full.recommendations.every(r=>r.scores.airGoalTier===3));
  assert.equal(JSON.stringify(store),before);
});

test('5-2 full and equipment searches retain FBA with optional jets and preserve manual jets',()=>{
  const {store,base}=fiveTwoLoSFixture(),jets=jetCarrierFixture();
  for(const mid of [199,200]){
    store.const.$equips[mid]=jets.const.$equips[mid];
    store.info.equips[10000+mid]=jets.info.equips[10000+mid];
  }
  store.const.$shipTypes[11].api_equip_type[57]=1;store.info.resources=[1000,1000,1000,1000];
  const args={area:'5-2',routeKey:'B>C>D>F>O'},before=JSON.stringify(store);
  const equipment=recommendNormalEquipment(store,{...args,scheme:base});
  const full=recommendNormalFleet(store,{...args,airGoal:'superiority',fixedShipIds:[1,2,3,4,5,6]});
  assert(full.recommendations.length>0);
  for(const fitted of [equipment.scheme,...full.recommendations.map(r=>r.scheme)]){
    const carriers=fitted.ships.filter(entry=>[1,2].includes(entry.id));
    assert.equal(carriers.length,2,'both fixed carriers remain in the fleet');
    for(const e of carriers){
      assert(require('../../src/domain/combat/jet_aviation').carrierModes(types(store,e)).includes('FBA'));
    }
    const ids=fitted.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
    assert.equal(new Set(ids).size,ids.length);
  }
  assert(full.recommendations.every(r=>r.scores.airGoalTier===3));
  const manual={...base,ships:base.ships.map((e,k)=>k?e:{...e,slots:[10199,...e.slots.slice(1)]})};
  const held=[{...manual.ships[0],keep:{0:true}}];
  const preserved=recommendNormalEquipment(store,{...args,scheme:manual,heldSlots:held});
  assert.equal(preserved.scheme.ships[0].slots[0],10199);
  assert.equal(JSON.stringify(store),before);
});

test('LoS fitting stops after repairing the actual node coefficient and preserves manual slots',()=>{
  const {store,base,profile}=fiveTwoLoSFixture(300),before=JSON.stringify(store);
  const fitted=gearVariant(store,base,availableEquipment(store),'los',profile,'5-2',undefined,
    {heldSlots:[{id:1,keep:{0:true}}]});
  assert(fitted);assert.equal(fitted.ships[0].slots[0],base.ships[0].slots[0]);
  const originalIds=new Set(base.ships.flatMap(e=>e.slots));
  const additions=fitted.ships.flatMap(e=>e.slots).filter(id=>id>0&&!originalIds.has(id));
  assert.equal(additions.length,1,'one reconnaissance aircraft closes this fixture LoS gap');
  const recon=fitted.ships.find(e=>e.slots.some(id=>type(store,id)===9));
  const slot=recon.slots.findIndex(id=>type(store,id)===9);
  assert.equal(store.info.ships[recon.id].api_onslot[slot],Math.min(...store.info.ships[recon.id].api_onslot));
  const route=require('../../src/domain/routes/normal_routes').evaluateNormalRoute(store,{area:'5-2',scheme:fitted});
  const planning=require('../../src/domain/routes/route_plans').planningPath(route,['B','C','D','F','O']);
  assert.equal(planning.losShortfall,0);assert.equal(planning.chance.probability,1);
  assert.equal(gearVariant(store,fitted,availableEquipment(store),'los',profile,'5-2'),null);
  assert.equal(JSON.stringify(store),before);
});

test('a real LoS shortfall uses compatible auxiliary slots before sacrificing carrier attackers',()=>{
  const {store,base,profile}=fiveTwoLoSFixture(300);
  store.const.$shipTypes[5]={api_equip_type:{12:1}};
  store.const.$equips[9011]={api_id:9011,api_name:'索敌电探',api_type:[0,0,12,12],api_saku:20};
  store.info.equips[801]={api_id:801,api_slotitem_id:9011,api_level:0};
  const fitted=gearVariant(store,base,availableEquipment(store),'los',profile,'5-2');
  assert(fitted);assert.deepEqual(fitted.ships.slice(0,2),base.ships.slice(0,2));
  assert(fitted.ships.slice(2).some(e=>e.slots.includes(801)));
  assert.equal(gearVariant(store,fitted,availableEquipment(store),'los',profile,'5-2'),null);
});

test('automatic carrier utility does not duplicate reconnaissance across hulls but keeps manual copies',()=>{
  const {store}=twoCarrierFixture();
  for(const [id,item] of Object.entries(store.info.equips))if(type(store,id)===6)delete store.info.equips[id];
  store.info.equips[402]={...store.info.equips[401],api_id:402};
  const initial={fleet:1,ships:[1,2].map(id=>({id,slots:[-1,-1,-1,-1,-1],ex:-1}))};
  const fitted=completeCombatLoadout(store,initial,availableEquipment(store),{area:'2-1'});
  assert.equal(fitted.ships.flatMap(e=>types(store,e)).filter(t=>t===9).length,0);
  const held=initial.ships.map((e,i)=>({...e,slots:[-1,-1,-1,-1,401+i],keep:{4:true}}));
  const manual=completeCombatLoadout(store,emptyLoadout(store,initial,held),availableEquipment(store),{area:'2-1',heldSlots:held});
  assert.equal(manual.ships[0].slots[4],401);assert.equal(manual.ships[1].slots[4],402);
});

test('unmodeled jets stay explicit while separate conventional alternatives retain BA and manual jets',()=>{
  const store=carrierFixture([34,21,12,9]);
  store.const.$equips[9010]={api_id:9010,api_name:'喷气舰爆',api_type:[0,0,57,57],api_baku:15,api_tyku:6};
  store.const.$shipTypes[11].api_equip_type[57]=1;
  store.info.equips[710]={api_id:710,api_slotitem_id:9010,api_level:0,api_alv:7};
  store.info.ships[1].api_slot=[101,710,301,302];
  const before=JSON.stringify(store);
  assert.equal(reading(store,scheme(store),reference).estimate.status,'unknown');
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),15,reference);
  assert.equal(type(store,fitted.ships[0].slots[1]),57);
  const alternatives=require('../../src/recommendation/loadout/jet_fitting').jetLoadouts(store,scheme(store),availableEquipment(store));
  assert(alternatives.some(s=>types(store,s.ships[0]).includes(7)&&types(store,s.ships[0]).includes(8)));
  const held=airLoadout(store,scheme(store),availableEquipment(store),15,reference,'superiority',[{id:1,keep:{1:true}}]);
  assert.equal(held?.ships[0].slots[1]??710,710);
  assert.equal(JSON.stringify(store),before);
});

test('surplus small-slot fighter cover can become legal fixed firepower while retaining FBA and route air control',()=>{
  const store=carrierFixture([34,21,10,9]);store.info.ships[1].api_slot=[101,201,301,302];
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),15,reference);
  assert(fitted.ships[0].slots.includes(501));
  assert(types(store,fitted.ships[0]).includes(6));
  assert.deepEqual(types(store,fitted.ships[0]).slice(0,2),[8,7]);
  assert(reading(store,fitted,reference).estimate.margins.superiority.min>=0);
  const held=airLoadout(store,scheme(store),availableEquipment(store),15,reference,'superiority',[{id:1,keep:{2:true,3:true}}]);
  assert.deepEqual(held.ships[0].slots.slice(2),[301,302]);
});

test('air fitting orders newly chosen firepower utility after the fighter in equal small slots',()=>{
  const store=carrierFixture([24,18,2,2]);store.info.ships[1].api_slot=[101,201,301,302];
  const emptyAir={...reference,enemyAirPower:0,nodes:[{id:'Z',boss:true,enemyAirPower:0}]};
  const fitted=airLoadout(store,scheme(store),availableEquipment(store),1,emptyAir);
  assert.deepEqual(types(store,fitted.ships[0]),[8,7,6,35]);
});

test('one escort carrier near supremacy may spend a utility slot while retaining both large attack slots',()=>{
  const store=carrierFixture([14,19,2,2]);store.info.ships[1].api_slot=[201,101,501,301];
  const ref={...reference,enemyAirPower:20,nodes:[{id:'Z',boss:true,enemyAirPower:20}]};
  const initial=scheme(store),before=JSON.stringify([store,initial]);
  const start=reading(store,initial,ref);assert(start.estimate.margins.superiority.min>=0);
  assert(start.estimate.margins.supremacy.min<0);
  const fitted=airLoadout(store,initial,availableEquipment(store),30,ref),result=reading(store,fitted,ref);
  assert(result.estimate.margins.supremacy.min>=0);
  assert.deepEqual(fitted.ships[0].slots.slice(0,2),initial.ships[0].slots.slice(0,2));
  assert(healthySupremacy(store,fitted,result.air,result.estimate));
  assert(affordableSupremacy(store,initial,fitted));
  assert.equal(JSON.stringify([store,initial]),before);
  const held=airLoadout(store,initial,availableEquipment(store),30,ref,'superiority',[{id:1,keep:{2:true}}]);
  assert.equal(held.ships[0].slots[2],501);
  assert.deepEqual(held.ships[0].slots.slice(0,2),initial.ships[0].slots.slice(0,2));
  assert(reading(store,held,ref).estimate.margins.supremacy.min<0);
});

test('a lone carrier never sacrifices an attack slot for optional supremacy or claims an unknown result',()=>{
  const store=carrierFixture([34,21,18,9]);store.info.ships[1].api_slot=[101,201,102,301];
  const initial=scheme(store),ref={...reference,enemyAirPower:42,nodes:[{id:'Z',boss:true,enemyAirPower:42}]};
  const fitted=airLoadout(store,initial,availableEquipment(store),63,ref);
  assert.equal(types(store,fitted.ships[0]).filter(t=>[7,8].includes(t)).length,3);
  assert(reading(store,fitted,ref).estimate.margins.supremacy.min<0);
  const unknown={...ref,paths:[['A','Z']],nodes:[
    {id:'A',enemyAirPower:20,antiAir:{status:'unknown',reason:'缺失防空'}},...ref.nodes]};
  const uncertain=airLoadout(store,initial,availableEquipment(store),63,unknown);
  assert.equal(reading(store,uncertain,unknown).estimate.status,'unknown');
  assert.equal(types(store,uncertain.ships[0]).filter(t=>[7,8].includes(t)).length,3);
});

test('unmet air goal ranks fighters by actual slot contribution, not displayed anti-air',()=>{
  const store=carrierFixture([24,18,3]);
  store.const.$equips[22]={api_id:22,api_name:'测试舰战',api_type:[0,0,6,6],api_tyku:10};
  store.info.equips[301].api_alv=0;
  store.info.equips[302].api_slotitem_id=22;
  delete store.info.equips[303];
  store.info.ships[1].api_slot=[101,201,102];
  const base=scheme(store),before=JSON.stringify([store,base]);
  const candidate=id=>({fleet:1,ships:[{id:1,slots:[101,201,id],ex:-1}]});
  assert(reading(store,candidate(302),reference).air.min>reading(store,candidate(301),reference).air.min,
    'proficiency reverses the raw anti-air ranking');
  const held=[{id:1,keep:{0:true,1:true}}];
  const fitted=airLoadout(store,base,availableEquipment(store),1000,null,'superiority',held);
  assert.equal(fitted.ships[0].slots[2],302);
  assert.deepEqual(fitted.ships[0].slots.slice(0,2),[101,201]);
  assert(reading(store,fitted,reference).air.min<1000,'the impossible goal remains unmet');
  assert.equal(JSON.stringify([store,base]),before);
});

test('met air goal upgrades weak fighter without exchanging attack roles or held slots',()=>{
  const store=carrierFixture([24,18,3]);
  store.const.$equips[22]={api_id:22,api_name:'测试弱舰战',api_type:[0,0,6,6],api_tyku:4};
  store.info.equips[301].api_slotitem_id=22;
  store.info.ships[1].api_slot=[101,201,301];
  const base=scheme(store),before=JSON.stringify([store,base]);
  const fit=held=>airLoadout(store,base,availableEquipment(store),1,null,'superiority',held);
  const improved=fit([]);
  assert.deepEqual(improved.ships[0].slots.slice(0,2),[101,201]);
  assert.equal(improved.ships[0].slots[2],302);
  assert(reading(store,improved,reference).air.min>reading(store,base,reference).air.min);
  const held=fit([{id:1,keep:{2:true}}]);
  assert.deepEqual(held.ships[0].slots,[101,201,301]);
  assert.equal(JSON.stringify([store,base]),before);
});

test('fighter upgrades respect borrowing scope and do not reuse an occupied instance',()=>{
  const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
  const store=carrierFixture([24,18,3]);
  store.const.$equips[22]={api_id:22,api_name:'测试弱舰战',api_type:[0,0,6,6],api_tyku:4};
  store.info.equips[301].api_slotitem_id=22;
  delete store.info.equips[303];
  store.info.ships[1].api_slot=[101,201,301];
  store.info.ships[2].api_slot=[302,-1,-1];
  const base=scheme(store),before=JSON.stringify([store,base]);
  const inventory=availableEquipment(store);
  assert(inventory.some(item=>item.id===302&&item.sourceShipId===2));
  const scoped=equipmentForFleet(inventory,base.ships,{borrowIdleShips:false,borrowFleetShips:false});
  const fit=stock=>airLoadout(store,base,stock,1,null,'superiority',[]);
  assert.equal(fit(scoped).ships[0].slots[2],301);
  const borrowed=fit(inventory);
  assert.equal(borrowed.ships[0].slots[2],302);
  assert.deepEqual(borrowed.ships[0].slots.slice(0,2),[101,201]);
  const ids=borrowed.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
  assert.equal(new Set(ids).size,ids.length);
  assert.equal(JSON.stringify([store,base]),before);
});

test('higher fighter air power cannot silently discard valuable reconnaissance',()=>{
  const store=carrierFixture([24,18,3]);
  store.const.$equips[22]={api_id:22,api_name:'测试索敌舰战',api_type:[0,0,6,6],api_tyku:4,api_saku:9};
  store.info.equips[301].api_slotitem_id=22;
  store.info.ships[1].api_slot=[101,201,301];
  const base=scheme(store),before=JSON.stringify([store,base]);
  const stronger={fleet:1,ships:[{id:1,slots:[101,201,302],ex:-1}]};
  assert(reading(store,stronger,reference).air.min>reading(store,base,reference).air.min);
  const fitted=airLoadout(store,base,availableEquipment(store),1,null,'superiority',[]);
  assert.deepEqual(fitted.ships[0].slots,[101,201,301], 'extra air alone does not compensate for lost LoS');
  assert.equal(JSON.stringify([store,base]),before);
});

test('equipment recommendation retains a strictly dominating fighter upgrade',()=>{
  const store=carrierFixture([24,18,3]);
  store.const.$equips[22]={api_id:22,api_name:'测试弱舰战',api_type:[0,0,6,6],api_tyku:4};
  store.info.equips[301].api_slotitem_id=22;
  store.info.ships[1].api_slot=[101,201,301];
  const base=scheme(store),before=JSON.stringify([store,base]);
  const held=[{id:1,slots:[101,201,301],keep:{0:true,1:true}}];
  const result=recommendNormalEquipment(store,{scheme:base,area:'2-1',heldSlots:held});
  assert.deepEqual(result.scheme.ships[0].slots.slice(0,2),[101,201]);
  assert([302,303].includes(result.scheme.ships[0].slots[2]),'final recommendation keeps the strictly better fighter');
  assert.equal(JSON.stringify([store,base]),before);
});

test('an already allocated fighter cannot also upgrade another slot',()=>{
  const store=carrierFixture([24,18,3,3]);
  store.const.$equips[22]={api_id:22,api_name:'测试弱舰战',api_type:[0,0,6,6],api_tyku:4};
  store.info.equips[301].api_slotitem_id=22;
  delete store.info.equips[303];
  store.info.ships[1].api_slot=[101,201,302,301];
  const base=scheme(store),before=JSON.stringify([store,base]);
  const fitted=airLoadout(store,base,availableEquipment(store),1,null,'superiority',
    [{id:1,keep:{0:true,1:true,2:true}}]);
  assert.deepEqual(fitted.ships[0].slots,[101,201,302,301]);
  const ids=fitted.ships[0].slots.filter(id=>id>0);
  assert.equal(new Set(ids).size,ids.length);
  assert.equal(JSON.stringify([store,base]),before);
});

// Base stats and IDs: https://wikiwiki.jp/kancolle/試製烈風%20後期型 and
// https://wikiwiki.jp/kancolle/Fw190T改. Both have AA 10; only Fw has
// firepower 2 and evasion 2. No modeled blue-bonus rule references either ID.
function realEqualAAFighters(){
  const store=carrierFixture([24,18,3]);
  for(const [id,name,fire,evasion] of [[22,'試製烈風 後期型',0,0],[159,'Fw190T改',2,2]])
    store.const.$equips[id]={api_id:id,api_name:name,api_type:[3,5,6,6,id===22?13:37],api_tyku:10,api_houg:fire,api_houk:evasion};
  store.info.equips[301].api_slotitem_id=22;
  store.info.equips[302].api_slotitem_id=159;
  delete store.info.equips[303];
  store.info.ships[1].api_slot=[101,201,301];
  return store;
}

test('equal-air real fighters prefer Fw190T改 without sacrificing attackers, locks or borrowing scope',()=>{
  const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
  const store=realEqualAAFighters(),base=scheme(store),before=JSON.stringify([store,base]);
  const candidate={fleet:1,ships:[{...base.ships[0],slots:[101,201,302]}]};
  const oldAir=reading(store,base,reference).air,newAir=reading(store,candidate,reference).air;
  assert.deepEqual([oldAir.min,oldAir.max],[newAir.min,newAir.max]);
  for(const name of ['combat_bonuses','asw_bonuses']){
    const rules=require('../../data/'+name+'.json').rules;
    assert(!rules.some(rule=>Object.entries(rule).some(([key,value])=>
      /^(ids|requiresId\d*)$/.test(key)&&Array.isArray(value)&&value.some(id=>[22,159].includes(id)))),name);
  }
  const fit=(stock,held=[])=>airLoadout(store,base,stock,1,null,'superiority',held);
  const inventory=availableEquipment(store),fitted=fit(inventory);
  assert.deepEqual(fitted.ships[0].slots,[101,201,302]);
  assert.deepEqual(fit(inventory,[{id:1,keep:{2:true}}]).ships[0].slots,[101,201,301]);
  assert.equal(JSON.stringify([store,base]),before);
  store.info.ships[2].api_slot=[302,-1,-1];
  const borrowed=availableEquipment(store);
  const restricted=equipmentForFleet(borrowed,base.ships,{borrowIdleShips:false,borrowFleetShips:false});
  assert.deepEqual(fit(restricted).ships[0].slots,[101,201,301]);
  assert.deepEqual(fit(borrowed).ships[0].slots,[101,201,302]);
});

test('fighter dominance does not discard actual blue bonuses or unknown models',()=>{
  const {fighterDominates}=require('../../src/recommendation/loadout/air_fitting');
  // 零式艦戦52型 (21) and 烈風 一一型 (52) both have AA 6/10;
  // ID 52 has +1 firepower on ship 156 despite its base firepower 0.
  const zero={master:{api_id:21,api_type:[0,0,6,6],api_tyku:6,api_houg:0}};
  const reppu={master:{api_id:52,api_type:[0,0,6,6],api_tyku:10,api_houg:0}};
  const rule=require('../../data/combat_bonuses.json').rules.find(r=>r.ids?.includes(52)&&r.shipId?.includes(156));
  assert.equal(rule.firePower,1);
  // Reverse the raw-stat comparison: a stronger synthetic candidate cannot
  // dominate a real bonus-bearing aircraft even when air contribution ties.
  const stronger={master:{...reppu.master,api_id:159,api_houg:2}};
  assert.equal(fighterDominates(stronger,reppu),false);
  assert.equal(fighterDominates(reppu,zero),false);
  assert.equal(fighterDominates({...stronger,master:{...stronger.master,api_id:9999}},zero),false);
});

test('Fw190T改 extra stats do not justify losing fighter proficiency and air power',()=>{
  const store=realEqualAAFighters();store.info.equips[302].api_alv=0;
  const base=scheme(store),candidate={fleet:1,ships:[{...base.ships[0],slots:[101,201,302]}]};
  assert(reading(store,base,reference).air.min>reading(store,candidate,reference).air.min);
  const fitted=airLoadout(store,base,availableEquipment(store),1,null,'superiority',[]);
  assert.deepEqual(fitted.ships[0].slots,[101,201,301]);
});

test('LoS repair fits at most one automatic Saiun across the fleet even when a second would raise LoS',()=>{
  const {store,base,profile}=fiveTwoLoSFixture(200);
  const fitted=gearVariant(store,base,availableEquipment(store),'los',profile,'5-2',undefined,{allowCombatLoss:true});
  assert(fitted);
  assert.equal(fitted.ships.flatMap(e=>e.slots).filter(id=>type(store,id)===9).length,1);
  const recon=fitted.ships.find(e=>e.slots.some(id=>type(store,id)===9));
  const slot=recon.slots.findIndex(id=>type(store,id)===9);
  assert.equal(store.info.ships[recon.id].api_onslot[slot],Math.min(...store.info.ships[recon.id].api_onslot));
  const route=require('../../src/domain/routes/normal_routes').evaluateNormalRoute(store,{area:'5-2',scheme:fitted});
  assert(require('../../src/domain/routes/route_plans').planningPath(route,['B','C','D','F','O']).losShortfall>0,
    'an unresolved shortage must not be presented as passing');
});
