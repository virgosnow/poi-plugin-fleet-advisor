'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {finisherFits,finisherOrders}=require('../../src/recommendation/loadout/night_finisher');
const {reading,assessAsw}=require('../../src/domain/combat/asw_combat');
const {surfaceModes}=require('../../src/domain/combat/night_cutin');
const {projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const profile=previewForMap('5-5',{paths:[[...'ACEGIMOS']],encounterStage:'before'});
const ids=scheme=>scheme.ships.map(e=>e.id);
const double=(store,e)=>surfaceModes(projectShip(store,e.id,e)).some(m=>m.id==='doubleAttack');

function fixture(){
  const store={info:{ships:{},equips:{}},const:{$ships:{},$equips:{},$equipShip:{}}};
  const scheme={fleet:1,name:'surface boss',ships:[]},inventory=[];
  function gear(id,type,name,stats={}){
    const master=store.const.$equips[id]={api_id:id,api_name:name,api_type:[0,0,type,type],api_tais:0,api_houg:0,api_raig:0,...stats};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};
    inventory.push({id,master,sourceShipId:null});return id;
  }
  function ship(id,name,type,fire,torpedo,asw,slots){
    store.const.$ships[id]={api_name:name,api_stype:type,api_ctype:999,api_aftershipid:'0',api_houg:[fire],api_raig:[torpedo]};
    store.info.ships[id]={api_ship_id:id,api_karyoku:[fire],api_raisou:[torpedo],api_taisen:[asw],api_lv:99,
      api_kyouka:[0,0,0,0],api_slot:slots.map(()=>-1),api_slot_ex:-1};
    store.const.$equipShip[id]={api_equip_type:{1:null,2:null,4:null,14:null,15:null,22:null}};
    scheme.ships.push({id,slots,ex:-1});
  }
  ship(1,'旗艦',11,60,0,0,[]);ship(2,'空母',18,80,0,0,[]);
  ship(3,'北上改二',4,63,139,79,[gear(101,14,'四式水中聴音機',{api_tais:12}),
    gear(102,15,'三式爆雷投射機',{api_tais:11}),gear(103,22,'甲標的 甲型',{api_raig:12})]);
  ship(4,'空母',11,65,0,0,[]);
  ship(5,'大井改二',4,63,135,79,[gear(104,2,'主砲',{api_houg:9}),gear(105,2,'主砲',{api_houg:8}),gear(106,22,'甲標的 甲型',{api_raig:12})]);
  ship(6,'戦艦',9,132,0,0,[gear(107,3,'大口径主砲',{api_houg:20}),gear(108,3,'大口径主砲',{api_houg:20})]);
  const fit=options=>finisherFits(store,scheme,inventory,{profile,...options});
  const order=options=>finisherOrders(store,scheme,{profile,...options});
  return {store,scheme,inventory,gear,ship,fit,order};
}

test('a legal four-slot escort can keep the midget and sonar pair and double with an expansion gun',()=>{
  const {store,scheme,inventory,gear,ship}=fixture();
  const {hybridFinishers}=require('../../src/recommendation/loadout/hybrid_finisher');
  ship(7,'巡洋艦',3,75,88,81,[-1,-1,-1,-1]);scheme.ships.pop();
  Object.assign(store.const,{$exslotEquips:[4],$exslotEquipShips:{},$exslotEquipLimits:{}});
  const master=store.const.$ships[7];Object.assign(master,{api_slot_num:4,api_id:7});
  gear(110,2,'主砲',{api_houg:10});gear(111,4,'副砲',{api_houg:3});
  const roster=[{id:7,ship:store.info.ships[7],master,available:true,level:99,stype:3}];
  const run=opts=>hybridFinishers(store,scheme,inventory,{roster,...opts});
  const [fit]=run();assert(fit);
  assert.deepEqual(ids(fit),[1,2,7,4,5,6]);
  assert.equal(fit.ships[2].ex,111);assert(double(store,fit.ships[2]));
  assert(reading(store,fit.ships[2]).opening);assert.deepEqual(fit.ships[2].slots.slice(0,3),[101,102,103]);
  assert.deepEqual(run({lockedIds:new Set([3])}),[]);
  assert.deepEqual(run({heldSlots:[{id:3,keep:{2:true}}]}),[]);
  assert.deepEqual(run({roster:undefined}),[]);
  store.info.ships[7].api_slot_ex=0;assert.deepEqual(run(),[]);
});

test('the only gun pair and ASW kit can trade CLTs without spending either midget or changing order',()=>{
  const {store,scheme,inventory,fit}=fixture(),before=structuredClone({store,scheme,inventory});
  assert(reading(store,scheme.ships[2]).opening);assert(double(store,scheme.ships[4]));
  const results=fit({lockedPositions:new Map([[2,3],[4,5]])});
  assert.equal(results.length,1);
  const [trial]=results;
  assert.deepEqual(ids(trial),ids(scheme));assert.equal(trial.name,scheme.name);
  assert(double(store,trial.ships[2]));assert(!double(store,trial.ships[4]));
  assert.equal(trial.ships[2].slots[2],103);assert.equal(trial.ships[4].slots[2],106);
  assert(reading(store,trial.ships[4]).opening);assert(reading(store,trial.ships[4]).synergy>1);
  assert.equal(assessAsw(store,trial,profile).readiness,assessAsw(store,scheme,profile).readiness);
  const gear=s=>s.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0).sort();
  assert.deepEqual(gear(trial),gear(scheme));assert.deepEqual({store,scheme,inventory},before);
});

test('a verified hybrid keeps both guns and outranks relocating the only double',()=>{
  const {store,scheme,gear,ship,fit}=fixture();
  scheme.ships.splice(3,1);
  ship(4,'駆逐艦',2,60,80,91,[gear(109,1,'小口径主砲'),gear(110,1,'小口径主砲'),-1]);
  gear(111,2,'主砲',{api_houg:10});gear(112,2,'主砲',{api_houg:10});
  const rows=fit({profile:previewForMap('6-5',{paths:[[...'BFIJM']]})});
  assert(rows.length>=2&&rows.length<=4);
  const [trial]=rows,dd=trial.ships.at(-1);
  assert.deepEqual(dd.slots,[109,110,101]);assert(reading(store,dd).opening);
  for(const i of [2,3,5])assert(double(store,trial.ships[i]));
  assert(rows.some(s=>reading(store,s.ships[3]).opening));
  assert(!fit().some(s=>double(store,s.ships.at(-1))&&reading(store,s.ships.at(-1)).opening),
    'one sonar alone is too weak for the armored 5-5 submarine');
});

test('hold by ship ID, inventory, donor rules, expansion stock and actual opening thresholds constrain both sides',()=>{
  for(const [id,k] of [[3,0],[5,1]]){
    const {fit}=fixture();assert.deepEqual(fit({heldSlots:[{id,holdPosition:false,keep:{[k]:true}}]}),[]);
  }
  const f=fixture();assert.deepEqual(f.fit({lockedPositions:new Map([[2,5]])}),[]);
  assert.deepEqual(finisherFits(f.store,f.scheme,f.inventory.filter(item=>item.id!==104),{profile}),[]);
  f.scheme.ships[4].slots[1]=-1;f.scheme.ships[1].ex=105;
  assert.deepEqual(f.fit(),[]);
  const weak=fixture();weak.store.info.ships[5].api_taisen=[65];assert.deepEqual(weak.fit(),[]);
  const donor=fixture();donor.inventory.find(i=>i.id===101).sourceShipId=3;
  donor.store.selectorTables={...require('../../data/equipment_rules.json'),pickerTypeOverrides:{101:40},
    slotExclusions:[{shipMstIds:[5],slot:0,fromSlot:true,exclude:[14]}]};
  donor.store.const.$equipShip[5].api_equip_type[40]=null;
  assert.deepEqual(donor.fit(),[]);
});

test('a main and secondary count as a double, but two mains and an expansion secondary do not',()=>{
  const f=fixture();f.store.const.$equips[105].api_type[2]=4;
  const [trial]=f.fit();assert(double(f.store,trial.ships[2]));
  const g=fixture();g.scheme.ships[2].ex=g.gear(109,4,'副砲');
  // A single released gun can pair with the expansion secondary only if
  // the remaining ASW gear still lets the other CLT reach its threshold.
  assert.deepEqual(g.fit(),[]);
});

test('prefer the hybrid that keeps AA and radar and never skip a held empty slot',()=>{
  const {store,scheme,gear,ship,fit}=fixture();
  scheme.ships.splice(3,1);
  const high=id=>{
    gear(id,1,'高角砲',{api_tyku:10});store.const.$equips[id].api_type[3]=16;return id;
  };
  ship(4,'秋月改',2,60,80,91,[high(109),high(110),gear(111,12,'電探',{api_saku:10,api_tyku:5}),-1]);
  gear(112,2,'主砲');gear(113,2,'主砲');
  assert.deepEqual(fit({profile:null})[0].ships.at(-1).slots,[109,110,111,101]);
  const g=fixture();g.scheme.ships[4].slots=[-1,-1,-1];
  const rows=g.fit({heldSlots:[{id:5,keep:{0:true},holdPosition:false}]});
  assert.deepEqual(rows,[]);
});

test('multiple escorts return at most four distinct ranked schemes, including the strongest new finisher first',()=>{
  const {store,scheme,ship,gear,fit}=fixture();
  scheme.ships.splice(3,1);scheme.ships.splice(1,1);
  ship(2,'軽巡',3,55,75,90,[gear(109,14,'声呐',{api_tais:12}),gear(110,15,'投射機',{api_tais:10}),-1]);
  ship(4,'駆逐',2,45,60,91,[gear(111,1,'小口径主砲'),gear(112,1,'小口径主砲'),-1]);
  gear(113,2,'主砲',{api_houg:9});gear(114,2,'主砲',{api_houg:9});
  const rows=fit({profile:null});assert.equal(rows.length,4);
  assert.equal(new Set(rows.map(s=>JSON.stringify(s.ships))).size,4);
  assert(double(store,rows[0].ships[1]));assert(double(store,rows[0].ships.at(-1)));
  for(const trial of rows){
    const used=trial.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
    assert.equal(used.length,new Set(used).size);
    assert(trial.ships.filter(e=>reading(store,e).opening).length>=2);
  }
});

test('orders move the BB and strong night double ahead of carriers without moving flagship or pinned positions',()=>{
  const {scheme,order}=fixture(),before=structuredClone(scheme);
  const lockedPositions=new Map([[2,3]]),heldSlots=[null,null,null,{id:4,pin:true}];
  const rows=order({lockedPositions,heldSlots});
  assert.deepEqual(rows.map(ids),[[1,5,3,4,6,2],[1,6,3,4,5,2]]);
  for(const row of rows)for(const e of row.ships)assert.deepEqual(e,scheme.ships.find(ship=>ship.id===e.id));
  heldSlots[3].holdPosition=false;
  assert.deepEqual(ids(order({lockedPositions,heldSlots})[0]),[1,5,3,6,2,4]);
  assert.deepEqual(order({lockedPositions:new Map([[1,5]])}),[]);
  assert.deepEqual(order({lockedPositions:new Map(scheme.ships.map((e,i)=>[i,e.id]))}),[]);
  assert.deepEqual(scheme,before);
});

test('protect the two Nelson participants and do not propose alternatives for a submarine objective',()=>{
  const f=fixture();Object.assign(f.store.const.$ships[1],{api_name:'Nelson改',api_stype:9});
  assert.deepEqual(f.fit(),[]);assert.deepEqual(f.order(),[]);
  const g=fixture(),options={profile:previewForMap('1-5',{paths:[[...'ADEJ']]})};
  assert.deepEqual(g.fit(options),[]);assert.deepEqual(g.order(options),[]);
});

test('restricted fourth slot can retain the midget while two torpedoes replace guns',()=>{
  const {store,scheme,inventory,gear,ship}=fixture();
  ship(668,'矢矧改二乙',3,81,88,80,[gear(150,17,'強化型艦本式缶'),103,104,105]);
  const h=scheme.ships.at(-1),before=structuredClone(h);
  Object.assign(store.const.$equipShip[668].api_equip_type,{5:null,17:null});
  gear(120,5,'魚雷',{api_raig:12});gear(121,5,'魚雷',{api_raig:11});
  const fits=keep=>require('../../src/recommendation/loadout/armor_finishers').torpedoFits(store,{fleet:1,ships:[h]},inventory,
    {area:'5-6',node:'Z',armor:268,heldSlots:[{id:668,keep}],gunPairs:true});
  const next=fits({0:true})[0].ships[0];
  assert.deepEqual(next.slots,[150,121,120,103]);
  assert.deepEqual(fits({0:true,1:true}),[]);
  assert.deepEqual(fits({3:true}),[]);
  assert.deepEqual(h,before);
});

test('armored pursuit can combine two CIs and one optional opening attack exchange',()=>{
  const {store,scheme,inventory,gear,ship}=fixture();
  const {armoredNightFits}=require('../../src/recommendation/loadout/armor_support');
  const {preservesCore}=require('../../src/recommendation/loadout/boss_continuity');
  ship(668,'矢矧改二乙',3,81,88,80,[gear(150,17,'缶'),103,104,105]);
  ship(7,'航巡',6,80,88,80,[gear(151,22,'甲標的',{api_raig:17}),gear(130,5,'魚雷'),gear(131,5,'魚雷')]);
  for(const id of [668,7]){
    Object.assign(store.const.$equipShip[id].api_equip_type,{5:null,17:null,29:null,33:null,10:null});
    store.info.ships[id].api_onslot=[1,1,1,1];
  }
  gear(120,5,'魚雷');gear(121,5,'魚雷');gear(122,29,'探照灯');gear(123,33,'照明弾');
  gear(124,10,'夜偵');
  store.const.$equips[124].api_type[3]=50;
  const base={scheme:{fleet:1,ships:scheme.ships.slice(-2)},profile:{mapPreview:{nodes:[{id:'Z',boss:true,kind:'battle'}]}}};
  const before=structuredClone(base);
  const run=(heldSlots=[],allow=true)=>armoredNightFits(store,base,inventory,
    {area:'5-6',node:'Z',armor:268,heldSlots},(s,p)=>allow||p?.exchange?{scheme:s}:null);
  const fits=run(),joint=fits.find(f=>f.name==='paired-ci-night-light');
  assert.equal(fits.length,7);
  assert.deepEqual(joint.row.scheme.ships[0].slots,[121,122,120,150]);
  assert.deepEqual(joint.row.scheme.ships[1],base.scheme.ships[1]);
  assert(run([],false).some(f=>f.name==='paired-ci-night-light'));
  assert.deepEqual(run([{id:668,keep:{0:true,1:true}},{id:7,keep:{0:true}}]),[]);
  assert.deepEqual(base,before);
  const row=n=>({scores:{openingTorpedoCount:n}});
  assert(!preservesCore(row(2),row(1)));
  assert(preservesCore(row(2),row(1),null,null,{exchange:true}));
  assert(!preservesCore(row(1),row(0),null,null,{exchange:true}));
  assert(!preservesCore(row(3),row(1),null,null,{exchange:true}));
});

test('armor variants keep held slots and midgets, use only available torpedoes, and cap the candidate count',()=>{
  const {store,scheme,inventory,gear}=fixture();
  const {torpedoFits}=require('../../src/recommendation/loadout/armor_finishers');
  for(const id of [3,5])store.const.$equipShip[id].api_equip_type[5]=null;
  for(let i=0;i<5;i++)gear(120+i,5,'魚雷',{api_raig:10+i});
  const run=(heldSlots=[],stock=inventory)=>torpedoFits(store,scheme,stock,{area:'5-5',node:'S',armor:210,heldSlots});
  const saved=structuredClone(scheme),fits=run();
  assert.deepEqual(scheme,saved);
  assert.equal(fits.length,2);
  const all=fits[1].ships;
  assert.deepEqual(all[2].slots,[124,123,103]);
  assert.deepEqual(all[4].slots,[122,121,106]);
  assert.deepEqual(run([{id:3,keep:[true]}])[0].ships[2],scheme.ships[2]);
  assert.deepEqual(run([],inventory.slice(0,-4)),[]);
});

test('gun pair refits challenge only one double attacker at a time and preserve utility and held slots',()=>{
  const {store,scheme,inventory,gear}=fixture();
  const {torpedoFits}=require('../../src/recommendation/loadout/armor_finishers');
  for(const id of [3,5])store.const.$equipShip[id].api_equip_type[5]=null;
  gear(120,5,'魚雷',{api_raig:12});gear(121,5,'魚雷',{api_raig:11});
  const run=(heldSlots=[])=>torpedoFits(store,scheme,inventory,{area:'7-5',node:'T',armor:244,heldSlots,gunPairs:true});
  assert.equal(run().length,1);
  assert.deepEqual(run()[0].ships[2].slots,[101,102,103]);
  scheme.ships[2].slots=[gear(122,2,'主砲'),gear(123,2,'主砲'),101,103];
  const before=structuredClone(scheme),fits=run();
  assert.equal(fits.length,2);
  for(const fit of fits){
    const changed=fit.ships.filter((h,i)=>scheme.ships[i]!==h);
    assert.equal(changed.length,1);
    const [h]=changed;
    assert.deepEqual(h.slots,h.id===3?[120,121,101,103]:[120,121,106]);
    assert(surfaceModes(projectShip(store,h.id,h)).some(m=>m.id==='torpedoDouble'));
  }
  assert.deepEqual(run([{id:3,keep:{1:true}},{id:5,keep:{0:true}}]),[]);
  assert.deepEqual(scheme,before);
});

test('armored boss order preserves the flagship, salvo partner, holds and pinned positions',()=>{
  const {store,scheme}=fixture();
  const {orders}=require('../../src/recommendation/loadout/armor_trials');
  const base={scheme,scores:{specialAttack:{participants:[{id:1},{id:2}]}}};
  const opts={area:'5-6',node:'Z',lockedIds:new Set(),lockedPositions:new Map([[5,6]]),heldSlots:[{id:3,keep:{0:true}}]};
  const original=JSON.stringify(base),trials=orders(store,base,opts);
  assert.equal(trials.length,1);
  assert.deepEqual(ids(trials[0].scheme),[1,2,3,5,4,6]);
  assert.equal(JSON.stringify(base),original);
  opts.lockedIds.add(4);
  assert.deepEqual(orders(store,base,opts),[]);
});

test('high luck and night deck hull trials respect eligibility, family, native capability and stock',()=>{
  const {hullChoices}=require('../../src/recommendation/loadout/armor_trials');
  const row=(id,stype,luck,api_name='DD')=>({id,stype,available:true,
    master:{api_name,api_stype:stype,api_houg:[70],api_raig:[85],api_yomi:String(id)},
    ship:{api_ship_id:id,api_lv:90,api_lucky:[luck],api_kyouka:[0,0]}});
  const rows=[row(1,9,17),row(2,2,18),row(3,11,13)];
  const unavailable=row(4,2,60),duplicate=row(5,2,60),restricted=row(6,2,60);
  unavailable.available=false;duplicate.master.api_yomi='1';restricted.sortieRestricted=true;
  const roster=[...rows,unavailable,duplicate,restricted,row(7,2,55),row(8,11,40,'Saratoga Mk.II'),row(9,11,60,'Saratoga')];
  const choices=hullChoices(rows,roster,new Set(),true);
  assert.deepEqual(choices.torpedoes.map(t=>t.row.id),[7]);
  assert.deepEqual(choices.decks.map(t=>t.row.id),[8]);
  assert.deepEqual(hullChoices(rows,roster,new Set([2]),false),{torpedoes:[],decks:[]});
});
