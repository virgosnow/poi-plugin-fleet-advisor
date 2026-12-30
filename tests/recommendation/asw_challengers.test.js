'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {aswChallengers}=require('../../src/recommendation/loadout/asw_fitting');
const {reading}=require('../../src/domain/combat/asw_combat');
const {mixedBoss,bossAswFits}=require('../../src/recommendation/loadout/boss_asw');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const profile=previewForMap('6-5',{paths:[['B','F','I','J','M']]});

function fixture(){
  const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{},$equipShip:{}}};
  const scheme={fleet:1,name:'escort',ships:[]},inventory=[];
  function gear(id,mid,type,name,asw=0){
    const master=store.const.$equips[mid]={api_id:mid,api_type:[0,0,type,type],api_name:name,api_tais:asw};
    store.info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:0};
    inventory.push({id,master,sourceShipId:null});return id;
  }
  function ship(id,name,type,asw,slots,ex=-1){
    store.const.$ships[id]={api_name:name,api_stype:type,api_ctype:999,api_aftershipid:'0'};
    store.const.$equipShip[id]={api_equip_type:{14:null,15:null}};
    store.info.ships[id]={api_ship_id:id,api_taisen:[asw,120],api_slot:slots.map(()=>-1),api_slot_ex:-1};
    scheme.ships.push({id,slots,ex});
  }
  const guns=id=>[0,1].map(k=>gear(1000+id*10+k,id===1?101:100,id===1?2:1,'主砲'));
  ship(1,'阿武隈改二',3,80,[gear(1201,113,22,'甲標的 甲'),...guns(1)],gear(1202,114,21,'機銃'));
  ship(2,'時雨改三',2,90,[...guns(2),gear(1203,527,54,'発煙装置(煙幕)')]);
  gear(1301,111,14,'声呐',13);gear(1302,112,15,'爆雷投射機',11);
  const fit=(heldSlots=[],stock=inventory)=>aswChallengers(store,scheme,stock,{profile,heldSlots});
  return {store,scheme,inventory,gear,guns,ship,fit};
}

test('a second lookout can be replaced only by spare sonar on the new escorts',()=>{
  const {replaceSpareLookout}=require('../../src/recommendation/loadout/role_fits');
  const {scheme,store,gear,inventory}=fixture();
  scheme.ships[1].slots[2]=gear(1305,129,39,'熟練見張員');
  scheme.ships[1].ex=gear(1306,129,39,'熟練見張員');
  const before=structuredClone(scheme),proposal=replaceSpareLookout(store,scheme,inventory,[1]);
  assert.deepEqual(proposal.ships[1].slots,[1020,1021,1301]);
  assert.equal(proposal.ships[1].ex,1306);
  assert.deepEqual(scheme,before);
  scheme.ships[0].slots[2]=1301;
  assert.deepEqual(replaceSpareLookout(store,scheme,inventory,[1]),scheme);
});

test('spare ground rockets can fund road sonar without consuming the last two attackers or held gear',()=>{
  const {groundEscortFits}=require('../../src/recommendation/loadout/asw_fitting');
  const {store,scheme,inventory,gear,ship}=fixture();
  const mixed=previewForMap('6-4',{paths:[['M','K','J','I','N']]});
  const rocket=id=>gear(1400+id,126,37,'WG42 (Wurfgerät 42)');
  scheme.ships[0].slots[2]=rocket(1);scheme.ships[1].slots[2]=rocket(2);
  const fits=(options={})=>groundEscortFits(store,scheme,inventory,{profile:mixed,...options});
  assert.deepEqual(fits(),[]);
  ship(3,'第三',2,85,[rocket(3)]);ship(4,'第四',2,85,[rocket(4)]);
  gear(1303,110,14,'备用声呐',10);
  const before=structuredClone(scheme),rows=fits();
  assert.equal(rows.length,2);
  assert.equal(rows[0].ships[0].slots[2],1301);
  assert.equal(rows[1].ships[1].slots[2],1303);
  assert.deepEqual(rows[1].ships.slice(2),scheme.ships.slice(2));
  assert.deepEqual(fits({profile}),[]);
  const held=fits({heldSlots:[{id:1,keep:{2:true}}],protectedIds:[2]});
  assert(held.length&&held.every(r=>r.ships[0].slots[2]===1401&&r.ships[1].slots[2]===1402));
  assert.deepEqual(scheme,before);
});

test('one escort at a time: keep the midget submarine, offer a synergistic pair and a smoke-to-sonar hybrid',()=>{
  const {store,scheme,inventory,fit}=fixture(),before=structuredClone({store,scheme,inventory});
  const rows=fit();assert.equal(rows.length,3);
  assert(rows.some(s=>s.ships[0].slots.join()==='1201,1301,1302'));
  assert(rows.some(s=>s.ships[1].slots.join()==='1020,1021,1301'));
  assert(rows.some(s=>s.ships[1].slots.includes(1302)));
  for(const row of rows){
    assert.equal(row.name,scheme.name);assert.equal(row.fleet,scheme.fleet);
    assert.deepEqual(row.ships.map(e=>[e.id,e.ex]),[[1,1202],[2,-1]]);
    const changed=row.ships.filter((e,i)=>e.slots.join()!==scheme.ships[i].slots.join());
    assert.equal(changed.length,1);
    const attack=reading(store,changed[0]);assert.equal(attack.opening,true);
    if(changed[0].slots.includes(1302))assert(attack.synergy>1);
  }
  assert.deepEqual({store,scheme,inventory},before);
});

test('one first choice per ship survives the six-scheme bound, without adding to an existing opener',()=>{
  const {ship,guns,fit}=fixture();
  for(let id=3;id<=6;id++)ship(id,'駆逐艦',2,91,guns(id));
  assert.deepEqual(fit().map(s=>s.ships.find(e=>e.slots.includes(1301)).id).sort(),[1,2,3,4,5,6]);
  const f=fixture();f.ship(3,'五十鈴改二',3,91,f.guns(3));
  assert(f.fit().every(s=>!s.ships[2].slots.includes(1301)));
});

test('held weapons count towards synergy, occupied stock including expansions cannot be reused, and locks follow IDs',()=>{
  const {scheme,gear,fit,inventory}=fixture();
  scheme.ships[0].slots[1]=1301;scheme.ships[1].ex=1302;
  const locks=[null,{id:1,keep:{1:true}}];assert.deepEqual(fit(locks),[]);
  gear(1303,112,15,'爆雷投射機',11);
  assert.deepEqual(fit(locks).map(s=>s.ships[0].slots),[[1201,1301,1303]]);
  assert.deepEqual(fit(locks,inventory.filter(i=>i.id!==1303)),[]);
  assert.deepEqual(fit([{id:1,keep:{2:true}}]),[]);
});

test('exact slot permissions, donor restrictions and real opening thresholds are mandatory',()=>{
  const {store,inventory,fit}=fixture();
  store.const.$equipShip[2].api_equip_type={15:null};
  store.selectorTables={...require('../../data/equipment_rules.json'),slotExclusions:[{shipMstIds:[1],slot:1,exclude:[14]}]};
  assert.deepEqual(fit().map(s=>s.ships[0].slots),[[1201,1302,1301]]);
  store.selectorTables={...store.selectorTables,pickerTypeOverrides:{111:40},slotExclusions:[{shipMstIds:[1],slot:1,fromSlot:true,exclude:[14]}]};
  store.const.$equipShip[1].api_equip_type[40]=null;
  inventory.find(i=>i.id===1301).sourceShipId=99;
  assert.deepEqual(fit(),[]);
  const weak=fixture();weak.store.info.ships[1].api_taisen=[60];weak.store.info.ships[2].api_taisen=[60];
  assert.deepEqual(weak.fit(),[]);
});

test('do not spend cover, propulsion, routing or touch gear and leave the multi-ASW arrival refit separate',()=>{
  const {gear,ship,guns,scheme,store,fit,inventory}=fixture();
  ship(3,'護衛',3,90,[gear(1401,121,45,'水戦'),gear(1402,122,17,'缶'),gear(1403,123,12,'電探'),gear(1404,124,30,'ドラム缶')]);
  ship(4,'護衛',3,90,guns(4));ship(5,'護衛',3,90,guns(5));ship(6,'Nelson改',9,0,[]);
  scheme.ships.unshift(scheme.ships.pop());
  const rows=fit();assert(rows.length>0);
  for(const row of rows)for(const i of [2,3,4])assert.deepEqual(row.ships[i],scheme.ships[i]);
  const arrival=previewForMap('1-6',{target:'N',paths:[[...'CHKMLIDN']]});
  assert.deepEqual(aswChallengers(store,scheme,inventory,{profile:arrival}),[]);
});

test('reinforce a bare automatic opener without reusing the first kit or losing its guns',()=>{
  const {reinforceOpener}=require('../../src/recommendation/loadout/asw_fitting');
  const {store,scheme,inventory,gear,ship,guns,fit}=fixture();
  ship(3,'Jervis改',2,90,[...guns(3),gear(1410,124,12,'電探')]);
  const first=fit().find(s=>s.ships[0].slots.includes(1301));
  assert.equal(reinforceOpener(store,first,inventory),null);
  gear(1411,111,14,'声呐',13);
  const second=reinforceOpener(store,first,inventory);
  assert.deepEqual(second.ships[2].slots,[1030,1031,1411]);assert.deepEqual(first.ships[2].slots,[1030,1031,1410]);
  assert.equal(reinforceOpener(store,first,inventory,{heldSlots:[{id:3,keep:{2:true}}]}),null);
  assert.equal(reinforceOpener(store,first,inventory,{protectedIds:[3]}),null);
});

const boss=previewForMap('5-5',{paths:[[...'ACEGIMOS']],encounterStage:'after'}),goal={rank:'S',destination:'S'};
test('mixed S targets require a surface Boss and submarine in the same selected-stage formation, not a pure ASW node',t=>{
  const {store}=fixture();assert.equal(boss.counts.asw.maximum,0);
  assert(mixedBoss(store,boss,goal));
  assert(mixedBoss(store,previewForMap('4-4',{paths:[[...'BFIK']]}),{rank:'S',destination:'K'}));
  assert(!mixedBoss(store,boss,{...goal,rank:'A'}));
  assert(!mixedBoss(store,boss,{...goal,destination:'O'}));
  assert(!mixedBoss(store,{...boss,routePaths:[{nodes:['A','C']}]},goal));
  assert(!mixedBoss(store,previewForMap('1-5'),{rank:'S',destination:'J'}));
  assert(!mixedBoss(store,profile,{rank:'S',destination:'M'}));
  const stages=require('../../src/domain/combat/encounter_stage'),filter=stages.filterFormations;
  t.mock.method(stages,'filterFormations',(area,id,forms,stage,phase)=>{
    assert.equal(stage,'after');
    const rows=filter(area,id,forms,stage,phase);
    return rows.flatMap(row=>[true,false].map(sub=>({...row,ships:row.ships.filter(s=>(s.kind==='submarine')===sub)})));
  });
  assert(!mixedBoss(store,boss,goal));
});

test('mixed Boss tries a synergistic pair first and a second escort on disjoint inventory without pulling smoke or midgets',()=>{
  const {store,scheme,inventory,gear,ship,guns}=fixture();
  for(let id=3;id<=6;id++)ship(id,'護衛',2,90,guns(id));
  gear(1311,111,14,'声呐',13);gear(1312,112,15,'投射機',11);
  const before=structuredClone({scheme,inventory}),options={profile:boss,goal};
  const rows=bossAswFits(store,scheme,inventory,options);assert.equal(rows.length,6);
  const changed=row=>row.ships.filter((e,i)=>e.slots.join()!==scheme.ships[i].slots.join());
  assert.equal(changed(rows[0]).length,1);assert.equal(changed(rows[1]).length,2);
  for(const row of rows){
    assert.equal(row.fleet,scheme.fleet);assert.equal(row.ships[0].slots[0],1201);assert.equal(row.ships[1].slots[2],1203);
    const ids=row.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);assert.equal(new Set(ids).size,ids.length);
    for(const entry of changed(row))assert(reading(store,entry).opening&&reading(store,entry).synergy>1);
  }
  assert.deepEqual({scheme,inventory},before);
  assert.deepEqual(bossAswFits(store,scheme,inventory,{...options,goal:{...goal,rank:'A'}}),[]);
});

test('mixed Boss improves bare automatic and held single-sonar openers, honoring restricted stock, expansions and locked empties',()=>{
  const {store,scheme,inventory,gear,ship,guns}=fixture();
  ship(3,'五十鈴改二',3,88,guns(3));
  scheme.ships[1].slots=[1301,-1,-1];
  gear(1311,111,14,'声呐',13);gear(1312,112,15,'投射機',11);
  const heldSlots=[{id:2,keep:{0:true,2:true}},{id:1,keep:{1:true,2:true}}];
  const fits=stock=>bossAswFits(store,scheme,stock,{profile:boss,goal,heldSlots});
  const rows=fits(inventory);
  assert(rows.some(row=>row.ships[1].slots[1]>0&&reading(store,row.ships[2]).synergy>1));
  for(const row of rows){
    assert.equal(row.ships[1].slots[0],1301);assert.equal(row.ships[1].slots[2],-1);
    assert.deepEqual(row.ships[0],scheme.ships[0]);
  }
  scheme.ships[0].ex=1311;
  assert.deepEqual(fits(inventory.filter(e=>e.id!==112&&e.id!==1302&&e.id!==1312)),[]);
});
