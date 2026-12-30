'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {nightCarrierFits}=require('../../src/recommendation/loadout/night_carrier');
const {projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {nightAviation}=require('../../src/domain/combat/ship_mechanisms');
const {deriveOwnNight}=require('../../src/domain/combat/combat_battle');

function setup(){
  const store=fixture(),ship=store.info.ships[1],sm=store.const.$ships[1];
  const entry={id:1,slots:[101,102,103,104],ex:-1};
  const scheme={fleet:2,name:'test',ships:[entry,{id:2,slots:[-1,-1],ex:-1}]};
  Object.assign(sm,{api_name:'赤城改二',api_stype:11,api_slot_num:4,api_maxeq:[32,25,18,8],api_houg:[35,90],api_aftershipid:'0',api_ctype:1});
  Object.assign(ship,{api_slot:entry.slots.slice(),api_onslot:sm.api_maxeq.slice(),api_maxhp:80,api_nowhp:80,api_kyouka:[20,0,0,0,0],api_lucky:[20,90]});
  for(const t of [7,11,18])store.const.$shipTypes[t]={api_equip_type:{6:1,7:1,8:1,9:1,35:1}};
  function add(id,mid,name,type,icon,stats={}){
    store.info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:0,api_alv:7};
    store.const.$equips[mid]={api_id:mid,api_name:name,api_type:[3,5,type,icon],...stats};
  }
  add(101,16,'艦攻',8,8,{api_raig:13,api_saku:3});add(102,23,'艦爆',7,7,{api_baku:12,api_saku:2});
  add(103,21,'艦戦',6,6,{api_tyku:12});add(104,22,'艦戦二',6,6,{api_tyku:8});
  add(105,243,'F6F-3N',6,45,{api_tyku:8,api_saku:2});
  add(106,552,'九九式練爆二二型改(夜間装備実験機)',7,58,{api_baku:6,api_saku:2});
  add(107,258,'夜間作戦航空要員',35,35);add(108,259,'夜間作戦航空要員+熟練甲板員',35,35,{api_houg:3});
  const attack=()=>add(109,320,'九七式艦攻改 試製三号戊型(空六号電探改装備機)',8,46,{api_raig:8,api_tais:6,api_saku:4});
  const fits=(heldSlots=[],inventory=availableEquipment(store))=>nightCarrierFits(store,scheme,inventory,{heldSlots});
  return {store,ship,sm,scheme,entry,add,attack,fits};
}
const ids=ship=>ship.slots.concat(ship.ex);

test('night fighter + experimental dive bomber work without a night attacker, with a real launch and CI',()=>{
  const {store,scheme,ship,fits}=setup(),stock=availableEquipment(store),before=structuredClone({store,scheme,stock});
  const rows=fits([],stock);
  assert(rows.length>0&&rows.length<=4);assert.equal(new Set(rows.map(r=>JSON.stringify(r))).size,rows.length);
  assert.deepEqual(rows,fits([],stock));assert.deepEqual({store,scheme,stock},before);
  for(const row of rows){
    const [fit]=row.ships;
    assert.equal(row.fleet,2);assert.equal(row.name,'test');assert.deepEqual(row.ships[1],scheme.ships[1]);
    assert.deepEqual(row.ships.map(s=>s.id),[1,2]);assert.equal(fit.ex,-1);
    assert(fit.slots.includes(108));assert(fit.slots.some(id=>[101,102,106].includes(id)));
    const badge=nightAviation(projectShip(store,1,fit),store);
    assert.equal(badge.state,'ready');assert(badge.attacks[0].power>0);
    const reading=deriveOwnNight(store,fit,{flagship:true,slotRemaining:ship.api_onslot});
    assert.equal(reading.mode,'aviation');assert.equal(reading.available,true);assert.equal(reading.power,badge.attacks[0].power);
    assert.equal(deriveOwnNight(store,fit).available,null,'the simulator will supply actual loss ranges');
  }
  const combo=rows[0].ships[0];assert([101,105,106].every(id=>combo.slots.includes(id)),'retain FBA');
  assert(deriveOwnNight(store,combo,{slotRemaining:ship.api_onslot}).modes.some(m=>m.rate>0&&m.power>0));
  assert(rows.some(row=>[101,102,105].every(id=>row.ships[0].slots.includes(id))),'minimal disruption option');
});

test('legal expansion crew retains a day strike pair and includes fighter/attacker and fighter/bomber alternatives',()=>{
  const {store,ship,fits,attack}=setup();attack();ship.api_slot_ex=-1;
  store.const.$exslotEquipShips[259]={api_stypes:{11:1}};
  const rows=fits().map(row=>row.ships[0]);
  assert.equal(rows.length,4);assert.equal(rows[0].ex,108);
  for(const pair of [[105,109],[105,106],[101,102,105]])assert(rows.some(s=>s.ex===108&&pair.every(id=>s.slots.includes(id))),String(pair));
  const pair=rows.find(row=>[105,109].every(id=>row.slots.includes(id))&&!row.slots.includes(106));
  assert(pair);const night=deriveOwnNight(store,pair,{slotRemaining:ship.api_onslot});
  assert(night.available&&night.modes.some(mode=>mode.multiplier===1.2&&mode.rate>0));
  for(const row of rows){assert.equal(new Set(ids(row)).size,5);assert(row.slots.some(id=>[101,102,106,109].includes(id)));}
  store.const.$exslotEquipShips[259].api_req_level=1;
  assert(fits().every(s=>s.ships[0].ex===-1));
});

test('night loadouts require launch equipment and assume port damage is repaired',()=>{
  const {store,sm,ship,fits}=setup();store.planningUnavailableEquipmentIds=[107,108];
  for(const name of ['赤城改二','Graf Zeppelin改','Saratoga Mk.II Mod.2']){sm.api_name=name;assert.deepEqual(fits(),[]);}
  for(const name of ['赤城改二戊','Saratoga Mk.II','龍鳳改二戊']){
    sm.api_name=name;const rows=fits();assert(rows.length>0);assert(rows.every(r=>!ids(r.ships[0]).some(id=>[107,108].includes(id))));
  }
  const native=fits();ship.api_nowhp=40;assert.deepEqual(fits(),native);
  sm.api_name='大鳳改';sm.api_stype=18;store.planningUnavailableEquipmentIds=[108];
  assert(fits().some(row=>row.ships[0].slots.includes(107)));
  const armored=fits();ship.api_nowhp=20;assert.deepEqual(fits(),armored);
});

test('explicit zero, empty holds, and depletion prevent launch, not crew placement',()=>{
  const {store,ship,sm,entry,fits}=setup();
  const held=[{id:1,slots:entry.slots,keep:{0:true,1:true}}];
  sm.api_maxeq[2]=0;ship.api_onslot[3]=0;assert.deepEqual(fits(held),[]);
  delete ship.api_onslot[3];const rows=fits(held);assert(rows.length>0);
  for(const row of rows){const f=row.ships[0];assert.deepEqual(f.slots.slice(0,3),[101,102,108]);assert([105,106].includes(f.slots[3]));}
  ship.api_slot_ex=-1;store.const.$exslotEquips=[35];
  held[0].keep.ex=true;held[0].ex=-1;entry.slots[2]=-1;held[0].keep[2]=true;
  assert.deepEqual(fits(held),[]);
  delete held[0].keep[2];held[0].keep[3]=true;assert.deepEqual(fits(held),[]);
});

test('reserved manual gear stays in place, even when not in allocatable stock; consumed copies never leak',()=>{
  const {store,entry,ship,scheme,fits}=setup();ship.api_slot_ex=-1;store.const.$exslotEquips=[35];
  entry.ex=107;entry.slots[3]=105;
  const held=[{id:1,slots:entry.slots,ex:107,keep:{ex:true,3:true}}];
  const stock=availableEquipment(store).filter(i=>![105,107].includes(i.id));
  const rows=fits(held,stock);assert(rows.length>0);
  assert(rows.every(r=>r.ships[0].slots[3]===105&&r.ships[0].ex===107&&r.ships[0].slots.includes(106)));
  store.const.$shipTypes[2]={api_equip_type:{7:1}};scheme.ships[1].slots[0]=106;
  assert.deepEqual(fits(held,stock),[]);
  scheme.ships[1].slots[0]=105;assert.deepEqual(fits(held),[]);
});

test('five-slot light carrier uses a hangar upgrade and a distinct second fighter for the stronger night CI',()=>{
  const {store,sm,entry,ship,attack,add,fits}=setup();
  attack();add(110,244,'F6F-5N',6,45,{api_tyku:10});
  Object.assign(sm,{api_stype:7,api_name:'龍鳳改二戊',api_slot_num:5,api_maxeq:[6,18,20,15,5]});
  entry.slots.push(-1);ship.api_slot=entry.slots.slice();ship.api_onslot_max=[40,18,20,15,5];ship.api_onslot=ship.api_onslot_max.slice();
  store.planningUnavailableEquipmentIds=[106];
  const rows=fits();assert(rows.length>0&&rows.length<=4);
  const best=rows[0].ships[0];assert([105,109,110].every(id=>best.slots.includes(id)));
  assert([105,109,110].includes(best.slots[0]));assert(!best.slots.some(id=>[107,108].includes(id)));
  const night=deriveOwnNight(store,best,{slotRemaining:ship.api_onslot});
  assert.equal(night.available,true);assert.equal(night.modes[0].multiplier,1.25);
  for(const row of rows){const items=row.ships.flatMap(ids).filter(id=>id>0);assert.equal(new Set(items).size,items.length);}
});

test('a fighter-only refit cannot trade away the last live day strike, and unknown night power is not usable',()=>{
  const {store,entry,sm,ship,fits}=setup();
  store.planningUnavailableEquipmentIds=[106];ship.api_onslot[1]=0;
  const lock=[{id:1,keep:{2:true,3:true}}];assert.deepEqual(fits(lock),[]);
  delete lock[0].keep[2];const rows=fits(lock);assert(rows.length>0);
  for(const row of rows)assert.deepEqual(row.ships[0].slots,[101,108,105,104]);
  delete sm.api_houg;assert.deepEqual(fits(lock),[]);
  sm.api_houg=[35,90];lock[0].slots=entry.slots.slice();lock[0].slots[3]=-1;
  assert.deepEqual(fits(lock),[],'conflicting explicit lock is not ignored');
});

test('inventory restrictions, assigned donors, wrong icons, decoy crew and illegal slots are never bypassed',()=>{
  const {store,scheme,fits,add}=setup();
  store.info.ships[3].api_slot=[105,106];
  const stock=equipmentForFleet(availableEquipment(store),scheme.ships,{allowEquipmentBorrowing:false});
  assert.deepEqual(fits([],stock),[]);
  store.info.fleets[2]={api_ship:[3],api_mission:[1]};assert.deepEqual(fits(),[]);
  store.info.fleets[2].api_mission=[0];store.const.$shipTypes[11].api_equip_type[35]=0;assert.deepEqual(fits(),[]);
  store.const.$shipTypes[11].api_equip_type[35]=1;store.planningUnavailableEquipmentIds=[107,108];
  add(110,129,'熟練艦載機整備員',35,35);assert.deepEqual(fits(),[]);
  store.planningUnavailableEquipmentIds=[];store.const.$equips[243].api_type[3]=6;store.const.$equips[552].api_type[0]=21;
  add(111,242,'Swordfish',8,8);assert.deepEqual(fits(),[]);
});
