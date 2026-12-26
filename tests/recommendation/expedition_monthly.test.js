'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {recommendExpeditionFleet,recommendExpeditionEquipment}=require('../../src/recommendation/expedition');
const {DATA,evaluateExpedition}=require('../../src/domain/expeditions/expeditions');
const {Controller}=require('../../src/application/controller');
function hull(store,id,type,base={},slots=3,cost=15){
  store.const.$ships[id]={api_id:id,api_name:'候选舰'+id,api_stype:type,api_ctype:0,api_aftershipid:'0',api_slot_num:slots,
    api_maxeq:Array(slots).fill(0),api_tais:[type===7?1:0,99],api_fuel_max:cost,api_bull_max:cost};
  store.info.ships[id]={api_id:id,api_ship_id:id,api_lv:99,api_cond:60,api_fuel:cost,api_bull:cost,api_locked:1,
    api_slot:Array(slots).fill(-1),api_slot_ex:0,api_karyoku:[base.firepower||0,999],api_taiku:[base.antiAir||0,999],
    api_taisen:[base.asw||0,999],api_sakuteki:[base.los||0,999]};
}
function empty(){const s=fixture();s.info.ships={};s.const.$ships={};s.info.equips={};s.const.$equips={};return s;}
function item(store,id,master,type,stats){
  store.const.$equips[master]={api_id:master,api_name:'远征测试装备'+master,api_type:[0,0,type,0],...stats};
  store.info.equips[id]={api_id:id,api_slotitem_id:master,api_level:0};
}
test('combat expedition favors shorter dock time without changing ordinary expeditions or fixed ships',()=>{
  const store=empty(),base={firepower:100,antiAir:100,asw:100,los:100};
  for(let id=1;id<=7;id++){
    // Give the faster-repairing ship a real supply disadvantage. At equal
    // cost the ordinary expedition would now prefer its lower level too.
    const shipType=id===1?3:2;hull(store,id,shipType,base,2,id===7?24:20);
    store.const.$shipTypes[shipType]={api_equip_type:{}};
    Object.assign(store.info.ships[id],{api_lv:id===7?60:99,api_maxhp:40,api_nowhp:40,api_cond:49});
    store.const.$ships[id].api_taik=[40,40];
  }
  const before=JSON.stringify(store),args={missionId:105,fleet:2,goal:'success',fixedFlagshipId:1,limit:1};
  const row=recommendExpeditionFleet(store,args).recommendations[0];
  assert(row?.evaluation.eligible);assert(row.scheme.ships.some(s=>s.id===7),'a shorter-repair alternative is selected');
  assert.equal(row.repair.time.status,'reference');assert(row.repair.time.totalSeconds>0);
  const fixed=recommendExpeditionFleet(store,{...args,fixedShipIds:[2,3,4,5,6]}).recommendations[0];
  assert(fixed?.evaluation.eligible);assert(fixed.scheme.ships.some(s=>s.id===6),'a held choice cannot be replaced');
  const ordinary=recommendExpeditionFleet(store,{missionId:1,fleet:2,goal:'success',fixedFlagshipId:1,limit:1}).recommendations[0];
  assert(ordinary?.evaluation.eligible);assert(!ordinary.scheme.ships.some(s=>s.id===7),'ordinary expeditions do not apply the repair preference');
  assert.equal(JSON.stringify(store),before);
});
test('ordinary expeditions keep low-level flags and escorts beyond the old ID cutoff',()=>{
  const store=empty(),levels=[...Array(12).fill(98),7,6,5,4,3,2,1];
  store.const.$shipTypes[2]={api_equip_type:{}};
  store.const.$missions[2]={api_use_fuel:.5,api_use_bull:0};
  levels.forEach((lv,i)=>{hull(store,i+1,2);Object.assign(store.info.ships[i+1],{api_lv:lv,api_cond:49});});
  const args={missionId:2,fleet:2,limit:1},before=JSON.stringify(store);
  const pick=options=>recommendExpeditionFleet(store,{...args,...options}).recommendations[0].evaluation.ships;
  const chosen=pick({});
  assert.deepEqual(chosen.map(s=>s.level).sort((a,b)=>a-b),[1,2,3,4]);
  assert(chosen[0].level>=2);
  const fixed=pick({fixedFlagshipId:1,excludedShipIds:[18],automaticFilters:{minLevel:2}});
  assert.equal(fixed[0].instanceId,1);
  assert.deepEqual(fixed.slice(1).map(s=>s.level),[3,4,5]);
  assert.equal(JSON.stringify(store),before);
  for(const ship of Object.values(store.info.ships))ship.api_cond=60;
  assert.deepEqual(pick({goal:'great'}).map(s=>s.level).sort((a,b)=>a-b),[1,2,3,4,5,6]);
});

test('level sum search spreads the deficit and stops rewarding surplus levels',()=>{
  const store=empty(),levels=[60,98,97,96,46,47,47,1];
  store.const.$shipTypes[13]={api_equip_type:{}};
  levels.forEach((lv,i)=>{hull(store,i+1,13);store.info.ships[i+1].api_lv=lv;});
  const args={missionId:31,fleet:2,limit:1,fixedFlagshipId:1};
  const row=recommendExpeditionFleet(store,args).recommendations[0];
  assert(row.evaluation.eligible);
  assert.deepEqual(row.evaluation.ships.map(s=>s.level),[60,47,47,46]);
  const required=recommendExpeditionFleet(store,{...args,excludedShipIds:[5,6,7]}).recommendations[0];
  assert(required.evaluation.eligible);
  assert(required.evaluation.ships.some(s=>s.level>90));
});

test('flagship great-success bonus still outweighs lower levels',()=>{
  const store=empty();
  for(const type of [21,2])store.const.$shipTypes[type]={api_equip_type:{}};
  [95,5,6,7].forEach((lv,i)=>{hull(store,i+1,i<2?21:2);Object.assign(store.info.ships[i+1],{api_lv:lv,api_cond:49});});
  const pair=require('../../src/recommendation/expedition').recommendExpeditionGoals(store,{missionId:32,fleet:2,limit:1});
  assert.equal(pair.success.recommendations[0].evaluation.ships[0].level,5);
  assert.equal(pair.great.recommendations[0].evaluation.ships[0].level,95);
});

test('A2 promotes the highest eligible member in both goals and keeps pinned positions',()=>{
  const store=empty(),ids=[1,2,3,4];
  store.const.$shipTypes[2]={api_equip_type:{}};
  for(const id of ids){
    hull(store,id,2,{firepower:20,antiAir:20,asw:50});
    Object.assign(store.info.ships[id],{api_lv:[20,40,95,65][id-1],api_cond:49});
  }
  const args={fleet:2,missionId:101,fixedShipIds:ids,limit:1};
  const pick=extra=>recommendExpeditionFleet(store,{...args,...extra}).recommendations[0];
  for(const goal of ['success','great']){
    const row=pick({goal});
    assert.equal(row.scheme.ships[0].id,3);
    assert.deepEqual(row.evaluation.greatSuccess,evaluateExpedition(store,2,101,row.scheme).greatSuccess);
    assert.equal(row.evaluation.greatSuccess.estimatedPercent,16+Math.sqrt(95)+9.5);
    assert.equal(pick({goal,fixedFlagshipId:1}).scheme.ships[0].id,1);
    assert.equal(pick({goal,heldSlots:[{id:2,pin:true}]}).scheme.ships[0].id,2);
    const held=pick({goal,heldSlots:[null,{id:3,pin:true}]});
    assert.deepEqual(held.scheme.ships.slice(0,2).map(s=>s.id),[4,3]);
  }
  const manual=recommendExpeditionEquipment(store,{missionId:101,scheme:{fleet:2,ships:ids.map(id=>({id}))}});
  assert.deepEqual(manual.scheme.ships.map(s=>s.id),ids);
});
test('level bonus respects flagship type even when a higher level escort is present',()=>{
  const store=empty();
  for(const type of [21,2])store.const.$shipTypes[type]={api_equip_type:{}};
  [15,65,95,45].forEach((api_lv,i)=>{hull(store,i+1,i<2?21:2);store.info.ships[i+1].api_lv=api_lv;});
  const row=recommendExpeditionFleet(store,{missionId:32,fleet:2,fixedShipIds:[1,2,3,4]}).recommendations[0];
  assert.equal(row.scheme.ships[0].id,2);
});
test('A2 preserves cargo and falls back to rare gear only when ordinary slots run out',()=>{
  const store=empty(),ids=[1,2,3,4];
  store.const.$shipTypes[2]={api_equip_type:{14:1,24:1}};
  for(const id of ids){
    hull(store,id,2,{firepower:20,antiAir:20,asw:42},2);
    item(store,4000+id,68,24,{api_rare:2});
    item(store,5000+id,500,14,{api_tais:4,api_rare:1});
  }
  store.const.$missions[101]={api_use_fuel:.5,api_use_bull:.5};
  item(store,6000,501,14,{api_tais:12,api_rare:4});
  const scheme={fleet:2,ships:ids.map(id=>({id}))},before=JSON.stringify(store);
  for(const limited of [false,true]){
    const heldSlots=limited?[1,2].map(id=>({id,slots:[-1,-1],keep:{1:true}})):[];
    const fit=recommendExpeditionEquipment(store,{missionId:101,scheme,heldSlots});
    const gear=fit.scheme.ships.flatMap(s=>s.slots).filter(id=>id>0);
    assert(fit.evaluation.eligible);
    assert.equal(fit.income.bonus,.2);
    assert.equal(gear.includes(6000),limited);
    assert.equal(gear.length,limited?5:7);
    assert.equal(new Set(gear).size,gear.length);
    if(limited)assert.equal(fit.scheme.ships[0].slots[1],-1);
  }
  assert.equal(JSON.stringify(store),before);
});

function concealedHullFixture(){
  const s=empty();
  for(const type of [2,3,5])s.const.$shipTypes[type]={api_equip_type:{14:1}};
  const base={firepower:100,antiAir:100,los:100};
  hull(s,1,5,base,2);hull(s,2,3,base,2);
  for(let id=3;id<=14;id++){
    hull(s,id,2,{...base,asw:20},2);
    for(let k=0;k<2;k++){const eq=1000+id*2+k;item(s,eq,500,14,{api_tais:10});s.info.ships[id].api_slot[k]=eq;}
  }
  for(let id=15;id<=18;id++)hull(s,id,2,{...base,asw:19},3,16);
  return s;
}
test('monthly candidate generation finds unarmed hulls hidden below six currently equipped families',()=>{
  const store=concealedHullFixture(),before=JSON.stringify(store),args={missionId:111,fleet:2,fixedFlagshipId:1,limit:1};
  const witness=recommendExpeditionEquipment(store,{missionId:111,scheme:{fleet:2,ships:[1,2,15,16,17,18].map(id=>({id}))}});
  assert(witness.evaluation.eligible,'an owned, previewable outfit proves this fixture is feasible');
  for(const goal of ['success','great']){
    const result=recommendExpeditionFleet(store,{...args,goal}),row=result.recommendations[0];
    assert(row,JSON.stringify({goal,shortfalls:result.closestRecommendation?.shortfalls}));
    assert.equal(result.search.rescue,true,'the regular beam failed before independent hull ranking rescued it');
    assert(row.scheme.ships.some(s=>s.id>=15));assert.equal(result.closestRecommendation,undefined);
    assert(evaluateExpedition(store,2,111,row.scheme).eligible);
  }
  assert.equal(JSON.stringify(store),before);
});
const type={CL:3,DD:2,DE:1,DDorDE:2,CA:5,CAV:6,CT:21,SSLike:13,CVLike:7,CVL:7,CVE:7,CV:11,BB:9,BBV:10,AV:16,AS:20,AO:22,LHA:17};
const drumMissions=Object.entries(DATA.missions).filter(([,spec])=>spec.gs.kind==='drum').map(([id])=>Number(id));
function drumFixture(missionId,drums=DATA.missions[missionId].gs.max+4){
  const store=empty(),spec=DATA.missions[missionId],types=Object.entries(spec.fleetCompos[0]).flatMap(([key,n])=>Array(n).fill(type[key]));
  while(types.length<spec.shipCount)types.push(2);
  if(spec.flagshipType){const at=types.indexOf(type[spec.flagshipType]);[types[0],types[at]]=[types[at],types[0]];}
  const base=Object.fromEntries(Object.entries(spec.totals||{}).map(([key,n])=>[key,Math.ceil(n/types.length)+2]));
  types.forEach((t,i)=>{hull(store,i+1,t,base,4);store.info.ships[i+1].api_cond=49;store.const.$shipTypes[t]={api_equip_type:{25:1,24:1,1:1}};});
  store.const.$missions[missionId]={api_use_fuel:.5,api_use_bull:.5};
  for(let i=0;i<drums;i++)item(store,3000+i,75,25,{});
  for(let i=0;i<4;i++)item(store,4000+i,68,24,{});
  return {store,spec,scheme:{fleet:2,ships:types.map((_,i)=>({id:i+1}))}};
}

test('44 keeps enough cargo and drum slots when replacing high-level ships',()=>{
  const {store}=drumFixture(44);
  for(const id of [1,2,3,4,5,6]){
    store.info.ships[id].api_cond=60;
    const t=store.const.$ships[id].api_stype;
    hull(store,10+id,t,{antiAir:90,asw:90,los:90},1);
    store.info.ships[10+id].api_lv=40;
  }
  const row=recommendExpeditionFleet(store,{missionId:44,fleet:2,goal:'great',limit:1}).recommendations[0];
  assert(row.evaluation.eligible);
  assert.equal(row.evaluation.greatSuccess.estimatedPercent,100);
  assert.equal(row.income.bonus,.2);
  assert(row.evaluation.ships.some(s=>s.level===40));
  assert(row.evaluation.ships.some(s=>s.level===99));
});

for(const missionId of [44,142])test(`${missionId} great-success search refits sparkling candidates even when a non-sparkling current outfit is already eligible`,()=>{
  const {store,spec}=drumFixture(missionId);
  const types=Object.entries(spec.fleetCompos[0]).flatMap(([key,n])=>Array(n).fill(type[key]));
  for(let i=0;i<types.length;i++){
    const id=i+11;hull(store,id,types[i],{firepower:80,antiAir:70,asw:60,los:50},4,20);
    store.info.ships[id].api_cond=60;
  }
  // The initial cheap fleet is already dispatchable with its current drums.
  for(let i=0;i<types.length;i++){store.info.ships[i+1].api_slot[0]=3000+i;}
  const before=JSON.stringify(store);
  const result=recommendExpeditionFleet(store,{missionId,fleet:2,goal:'great',limit:1});
  const row=result.recommendations[0];
  assert(row?.evaluation.eligible);assert.equal(row.evaluation.greatSuccess.estimatedPercent,100);
  assert.equal(row.evaluation.greatSuccess.drums,spec.gs.max);assert.equal(row.income.bonus,.2);
  assert.equal(JSON.stringify(store),before);
});

test('expedition borrowing follows the candidate fleet for search and equipment refits',()=>{
  const {store,scheme}=drumFixture(21);
  hull(store,99,2,{},4);store.info.ships[99].api_slot=[4000,-1,-1,4003];
  store.info.ships[scheme.ships[0].id].api_slot[0]=4001; // 4002 remains in the warehouse.
  const before=JSON.stringify(store),cargo=row=>row.scheme.ships.flatMap(s=>[...s.slots,s.ex]).filter(id=>id>=4000&&id<=4003);
  for(const allowEquipmentBorrowing of [false,true,false]){
    const automaticFilters={allowEquipmentBorrowing};
    const fitted=recommendExpeditionEquipment(store,{missionId:21,scheme,goal:'success',automaticFilters});
    assert(fitted.evaluation.eligible);assert.deepEqual(cargo(fitted).sort(),allowEquipmentBorrowing?[4000,4001,4002,4003]:[4001,4002]);
    const searched=recommendExpeditionFleet(store,{missionId:21,fleet:2,goal:'success',limit:1,excludedShipIds:[99],automaticFilters}).recommendations[0];
    assert(searched?.evaluation.eligible);assert(cargo(searched).every(id=>allowEquipmentBorrowing||![4000,4003].includes(id)));
  }
  const heldSlots=[{id:scheme.ships[0].id,slots:[4000],keep:{0:true}}];
  assert.throws(()=>recommendExpeditionEquipment(store,{missionId:21,scheme,heldSlots,automaticFilters:{allowEquipmentBorrowing:false}}),/借用.*草稿已保留/);
  assert.equal(JSON.stringify(store),before);
});

test('expedition service applies its saved borrowing setting to search and refitting',async t=>{
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
  const {store,scheme}=drumFixture(21);hull(store,99,2,{},4);store.info.ships[99].api_slot=[4000,4001,4002,4003];
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-exp-borrow-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const service=new FleetAdvisorService({storageDir:dir,getStore:()=>store,controller:new Controller({getStore:()=>store})});
  const cargo=row=>row.scheme.ships.flatMap(s=>[...s.slots,s.ex]).filter(id=>id>=4000&&id<=4003);
  try{
    const {snapshotId}=service.createSnapshot();
    for(const allowEquipmentBorrowing of [false,true,false]){
      service.setRecommendationFilters({expedition:{allowEquipmentBorrowing,excludeFirstFleet:false}});
      const automaticFilters={allowEquipmentBorrowing:!allowEquipmentBorrowing};
      const fitted=await service.recommendExpeditionEquipment({snapshotId,missionId:21,scheme,goal:'success',automaticFilters});
      assert.equal(cargo(fitted).length,allowEquipmentBorrowing?4:0);
      const result=await service.recommendExpeditionFleet({snapshotId,missionId:21,fleet:2,goal:'success',limit:1,excludedShipIds:[99],automaticFilters});
      assert(result.recommendations.length);assert.equal(cargo(result.recommendations[0]).length,allowEquipmentBorrowing?4:0);
      assert.equal(result.selectionFilters.settings.borrowIdleShips,allowEquipmentBorrowing);
    }
  }finally{await service.dispose();}
});

test('all seven drum-bonus success dispatches fit the effective tier and stop without wasting cargo or extra drums',()=>{
  assert.deepEqual(drumMissions,[21,24,37,38,40,44,142]);
  for(const missionId of drumMissions){
    const {store,spec,scheme}=drumFixture(missionId),before=JSON.stringify(store);
    const fit=recommendExpeditionEquipment(store,{missionId,scheme,goal:'success'});
    assert(fit.evaluation.eligible,String(missionId));assert.equal(fit.evaluation.greatSuccess.sparkledCount,0);
    assert.equal(fit.evaluation.greatSuccess.drums,spec.gs.max,String(missionId));
    assert(fit.evaluation.greatSuccess.drumCarriers>=spec.gs.carriers,String(missionId));
    assert.equal(fit.evaluation.greatSuccess.estimatedPercent,40,String(missionId));
    assert.equal(fit.income.bonus,.2,'preserve four Daihatsu on '+missionId);
    assert.equal(fit.scheme.ships.flatMap(s=>s.slots).filter(id=>store.info.equips[id]?.api_slotitem_id===68).length,4);
    assert.equal(new Set(fit.scheme.ships.flatMap(s=>s.slots).filter(id=>id>0)).size,spec.gs.max+4);
    assert.doesNotThrow(()=>new Controller({getStore:()=>store}).preview('fleet',fit.scheme));
    const again=recommendExpeditionEquipment(store,{missionId,scheme:fit.scheme,goal:'success'});
    assert.deepEqual(again.scheme,fit.scheme,'repeat fitting must not grow the drum load on '+missionId);
    const surplus=structuredClone(fit.scheme);let extra=0;
    for(const s of surplus.ships)for(let k=0;k<s.slots.length&&extra<4;k++)if(s.slots[k]<=0)s.slots[k]=3000+spec.gs.max+extra++;
    assert.equal(extra,4);
    const trimmed=recommendExpeditionEquipment(store,{missionId,scheme:surplus,goal:'success'});
    assert(trimmed.evaluation.eligible);assert.equal(trimmed.evaluation.greatSuccess.drums,spec.gs.max);
    assert.equal(trimmed.income.bonus,.2,'discard automatic surplus while retaining Daihatsu on '+missionId);
    const searched=recommendExpeditionFleet(store,{missionId,fleet:2,goal:'success',limit:1}).recommendations[0];
    assert(searched?.evaluation.eligible,'fleet search remains eligible on '+missionId);
    assert.equal(searched.evaluation.greatSuccess.sparkledCount,0);
    assert.equal(searched.evaluation.greatSuccess.drums,spec.gs.max);
    assert.equal(searched.income.bonus,.2);
    assert.equal(JSON.stringify(store),before);
  }
});

test('all drum-bonus success dispatches discard ineffective partial tiers and exclude busy drums',()=>{
  for(const missionId of drumMissions)for(const busy of [false,true]){
    const spec=DATA.missions[missionId],minimum=Math.max(spec.drums||0,spec.drumCarriers||0);
    const {store,scheme}=drumFixture(missionId,busy?spec.gs.max:spec.gs.max-1);
    const unavailable=[];
    if(busy){
      hull(store,99,2,{},4);
      for(let i=minimum;i<spec.gs.max;i++)unavailable.push(3000+i);
      store.info.ships[99].api_slot=Array.from({length:4},(_,i)=>unavailable[i]||-1);
      store.info.fleets[2]={api_ship:[99,-1,-1,-1,-1,-1],api_mission:[1,missionId]};
    }
    const before=JSON.stringify(store),fit=recommendExpeditionEquipment(store,{missionId,scheme,goal:'success'});
    assert(fit.evaluation.eligible,String(missionId));
    assert.equal(fit.evaluation.greatSuccess.drums,minimum,'do not waste partial-tier drums on '+missionId);
    assert.equal(fit.evaluation.greatSuccess.estimatedPercent,5);
    assert.equal(fit.income.bonus,.2,'drum shortages must not change Daihatsu on '+missionId);
    assert(!fit.scheme.ships.flatMap(s=>s.slots).some(id=>unavailable.includes(id)));
    assert.equal(JSON.stringify(store),before);
  }
});

test('success drums respect manual equipment and empty-slot boundaries on every drum-bonus expedition',()=>{
  for(const missionId of drumMissions){
    const spec=DATA.missions[missionId],minimum=Math.max(spec.drums||0,spec.drumCarriers||0);
    const {store,scheme}=drumFixture(missionId,minimum);
    const baseline=recommendExpeditionEquipment(store,{missionId,scheme,goal:'success'});
    assert(baseline.evaluation.eligible);assert.equal(baseline.evaluation.greatSuccess.drums,minimum);
    for(let i=minimum;i<spec.gs.max+4;i++)item(store,3000+i,75,25,{});
    const heldSlots=baseline.scheme.ships.map(s=>({...s,slots:s.slots.slice(),keep:Object.fromEntries(s.slots.map((_,i)=>[i,true]))}));
    const before=JSON.stringify({store,heldSlots});
    const fit=recommendExpeditionEquipment(store,{missionId,scheme:baseline.scheme,goal:'success',heldSlots});
    assert(fit.evaluation.eligible);assert.deepEqual(fit.scheme,baseline.scheme,String(missionId));
    assert.equal(fit.evaluation.greatSuccess.drums,minimum);assert.equal(fit.income.bonus,.2);
    assert.equal(JSON.stringify({store,heldSlots}),before);
  }
});

test('monthly success drums cannot displace the exact stat outfit or four Daihatsu to reach the next tier',()=>{
  for(const missionId of [44,142]){
    const {store,spec,scheme}=drumFixture(missionId);
    if(missionId===142)scheme.ships.push({id:6});
    const base=missionId===44?{antiAir:17,asw:17,los:9}:{firepower:30,antiAir:24,asw:17,los:10};
    scheme.ships.forEach(({id},i)=>{hull(store,id,store.const.$ships[id]?.api_stype??2,base,missionId===44&&i<2?4:3);store.info.ships[id].api_cond=49;});
    for(let i=0;i<10;i++)item(store,5000+i,500,1,{api_houg:10,api_tyku:10,api_tais:10,api_saku:10});
    const before=JSON.stringify(store),fit=recommendExpeditionEquipment(store,{missionId,scheme,goal:'success'});
    assert(fit.evaluation.eligible,String(missionId));
    assert.equal(fit.evaluation.greatSuccess.drums,spec.drums,'no room for optional drums on '+missionId);
    assert.equal(fit.income.bonus,.2);
    const equipment=fit.scheme.ships.flatMap(s=>s.slots).filter(id=>id>0);
    assert.equal(equipment.filter(id=>store.info.equips[id].api_slotitem_id===68).length,4);
    assert.equal(equipment.filter(id=>store.info.equips[id].api_slotitem_id===500).length,10);
    const removed=structuredClone(fit.scheme),ship=removed.ships.find(s=>s.slots.some(id=>store.info.equips[id]?.api_slotitem_id===500));
    ship.slots[ship.slots.findIndex(id=>store.info.equips[id]?.api_slotitem_id===500)]=-1;
    assert.equal(evaluateExpedition(store,2,missionId,removed).eligible,false,'removing a stat item really breaks dispatch');
    assert.equal(JSON.stringify(store),before);
  }
});
function monthlyFixture(missionId,worn=false,composition=0){
  const s=empty(),spec=DATA.missions[missionId],types=Object.entries(spec.fleetCompos[composition]).flatMap(([key,n])=>Array(n).fill(type[key]));
  while(types.length<6)types.push(2);
  if(spec.flagshipType){const at=types.indexOf(type[spec.flagshipType]);assert(at>=0);[types[0],types[at]]=[types[at],types[0]];}
  const base=Object.fromEntries(Object.entries(spec.totals||{}).map(([key,n])=>[key,Math.max(0,Math.ceil(n/6)-3)]));
  types.forEach((t,i)=>{hull(s,i+1,t,base,4);s.const.$shipTypes[t]={api_equip_type:{1:1,30:1}};});
  for(let i=0;i<24;i++)item(s,2000+i,500,1,{api_houg:5,api_tyku:5,api_tais:5,api_saku:5});
  for(let i=0;i<10;i++)item(s,3000+i,75,30,{});
  if(worn)for(let id=1;id<=6;id++)for(let k=0;k<4;k++){
    const eq=4000+id*4+k;item(s,eq,501,1,{});s.info.ships[id].api_slot[k]=eq;
  }
  return s;
}
test('monthly replacement ceilings cover both goals, all drum tiers and capped flagship odds',()=>{
  const {greatSuccessCeiling}=require('../../src/domain/expeditions/expeditions');
  for(const missionId of DATA.unlocks.monthly){
    const store=monthlyFixture(missionId),spec=DATA.missions[missionId];
    const ships=Object.values(store.info.ships).map(ship=>({id:ship.api_id,level:ship.api_lv,ship}));
    for(const sparkled of [0,2,4,6]){
      ships.forEach(({ship},i)=>{ship.api_cond=i<sparkled?60:49;});
      const ceiling=greatSuccessCeiling(spec,ships);
      const chances=[0,spec.gs.min||0,spec.gs.max||0].map(drums=>{
        const scheme={fleet:2,ships:ships.map(({id},i)=>({id,slots:Array.from({length:4},(_,k)=>i+k*6<drums?3000+i+k*6:-1)}))};
        return evaluateExpedition(store,2,missionId,scheme).greatSuccess.estimatedPercent;
      });
      assert.equal(ceiling,Math.max(...chances),String(missionId));
    }
  }
});
test('one-ship replacements reuse unchanged trials but always reallocate the available inventory',()=>{
  const {createStatFitIndex,fitStatEquipment}=require('../../src/recommendation/loadout/expedition_stats');
  const {readShipStats}=require('../../src/domain/expeditions/expedition_stats');
  const store=empty(),spec={totals:{firepower:12}};
  store.const.$shipTypes[2]={api_equip_type:{1:1}};
  for(const id of [1,2,3])hull(store,id,2,{firepower:1},1);
  for(const id of [2000,2001])item(store,id,500,1,{api_houg:5});
  const inventory=require('../../src/recommendation/loadout/loadout_policy').availableEquipment(store);
  const index=createStatFitIndex(store,inventory,spec),reads=[];
  const fit=(other,stock,cached)=>{
    const entries=[1,other].map(id=>({id,slots:[-1],ex:-1}));
    const result=fitStatEquipment(store,entries,stock,new Map(),spec,(id,loadout)=>{
      if(id===1&&loadout.slots[0]>0)reads.push(loadout.slots[0]);
      return readShipStats(store,id,loadout);
    },cached);
    return {entries,result};
  };
  assert.equal(fit(2,inventory,index).result.gap,0);assert(reads.length>0);
  reads.length=0;
  const swapped=fit(3,inventory,index);
  assert.equal(reads.length,0);
  assert.deepEqual(swapped,fit(3,inventory));
  const restricted=inventory.filter(item=>item.id!==2000),partial=fit(3,restricted,index);
  assert(partial.result.gap>0);
  assert.deepEqual(partial,fit(3,restricted));
  assert(!partial.entries.some(s=>s.slots.includes(2000)));
});
test('all monthly missions refit empty and full irrelevant outfits before classifying them as closest',()=>{
  for(const missionId of DATA.unlocks.monthly)for(let composition=0;composition<DATA.missions[missionId].fleetCompos.length;composition++)for(const worn of [false,true]){
    const store=monthlyFixture(missionId,worn,composition),before=JSON.stringify(store);
    for(const goal of ['success','great']){
      const result=recommendExpeditionFleet(store,{missionId,fleet:2,goal,limit:1}),row=result.recommendations[0];
      assert(row,JSON.stringify({missionId,composition,worn,goal,shortfalls:result.closestRecommendation?.shortfalls}));
      assert(row.evaluation.eligible);assert.equal(result.closestRecommendation,undefined);
      assert.doesNotThrow(()=>new Controller({getStore:()=>store}).preview('fleet',row.scheme));
    }
    assert.equal(JSON.stringify(store),before);
  }
});

test('rescue never restores excluded, busy, or manually emptied hull capacity',()=>{
  for(const mode of ['excluded','busy','manual']){
    const store=concealedHullFixture(),strong=[15,16,17,18];
    const args={missionId:111,fleet:2,fixedFlagshipId:1,goal:'great',limit:1};
    if(mode==='excluded')args.excludedShipIds=strong;
    if(mode==='busy'){store.info.fleets[2].api_ship=strong;store.info.fleets[2].api_mission=[1,1];}
    if(mode==='manual'){
      args.fixedShipIds=[1,2,...strong];
      args.heldSlots=[null,null,...strong.map(id=>({id,slots:[-1,-1,-1],ex:-1,keep:{0:true}}))];
    }
    const before=JSON.stringify(store),result=recommendExpeditionFleet(store,args);
    assert.equal(result.recommendations.length,0);assert(result.closestRecommendation);assert.equal(result.search.rescue,true);
    if(mode!=='manual')assert(result.closestRecommendation.scheme.ships.every(s=>!strong.includes(s.id)));
    else assert(result.closestRecommendation.scheme.ships.filter(s=>strong.includes(s.id)).every(s=>s.slots.every(id=>id<0)));
    assert.equal(JSON.stringify(store),before);
  }
});

test('monthly great-success drums never turn a feasible dispatch into an ineligible reference',()=>{
  const store=empty();store.const.$shipTypes[2]={api_equip_type:{1:1,30:1}};
  for(let id=1;id<=6;id++)hull(store,id,2,{firepower:40,antiAir:33,asw:26,los:20},2);
  for(let id=2000;id<2012;id++)item(store,id,500,1,{api_houg:6,api_tyku:6,api_tais:6,api_saku:6});
  for(let id=3000;id<3006;id++)item(store,id,75,30,{});
  const scheme={fleet:2,ships:[1,2,3,4,5,6].map(id=>({id}))};
  const witness=recommendExpeditionEquipment(store,{scheme,missionId:142,goal:'success'});
  assert(witness.evaluation.eligible);assert.equal(witness.evaluation.greatSuccess.drums,4,'success mode must keep the eight items needed for dispatch');
  const fit=recommendExpeditionEquipment(store,{scheme,missionId:142,goal:'great'});
  assert(fit.evaluation.eligible,'four mandatory drums and eight attribute items fit; six drums do not');
  assert.equal(fit.evaluation.greatSuccess.drums,4);
  const searched=recommendExpeditionFleet(store,{missionId:142,fleet:2,goal:'great',limit:1});
  assert(searched.recommendations[0]?.evaluation.eligible);assert.equal(searched.closestRecommendation,undefined);
});

test('success sparkle avoidance retains the strong sparkled hulls needed for monthly dispatch',()=>{
  const store=empty();store.const.$shipTypes[2]={api_equip_type:{30:1}};
  for(let id=1;id<=6;id++)hull(store,id,2,{firepower:60,antiAir:50,asw:50,los:40},2);
  for(let id=101;id<=106;id++){
    hull(store,id,2,{firepower:1,antiAir:1,asw:1,los:1},2);
    store.info.ships[id].api_cond=49;
  }
  for(let id=3000;id<3006;id++)item(store,id,75,30,{});
  const before=JSON.stringify(store),result=recommendExpeditionFleet(store,{missionId:142,fleet:2,goal:'success',limit:1});
  const row=result.recommendations[0];assert(row);assert(row.evaluation.eligible);
  assert.equal(row.evaluation.greatSuccess.sparkledCount,5,'the no-sparkle preference cannot replace the five necessary strong hulls');
  assert.equal(result.closestRecommendation,undefined);assert.equal(JSON.stringify(store),before);
});

test('attribute fitting admits radar that supplies only a required blue synergy, not raw required stats',()=>{
  const store=empty();
  for(const id of [543,2,3,4])hull(store,id,2,{firepower:id===543?40:0,antiAir:20,asw:50},2);
  store.const.$ships[543].api_ctype=38;
  store.const.$shipTypes[2]={api_equip_type:{1:1,12:1}};
  item(store,2000,267,1,{api_houg:5});item(store,2001,28,12,{api_saku:5});
  const scheme={fleet:2,ships:[543,2,3,4].map(id=>({id}))};
  const witness={fleet:2,ships:[{id:543,slots:[2000,2001]},...scheme.ships.slice(1)]};
  assert(evaluateExpedition(store,2,101,witness).eligible);
  const index=require('../../src/recommendation/loadout/expedition_stats').createStatFitIndex(store,
    require('../../src/recommendation/loadout/loadout_policy').availableEquipment(store),DATA.missions[101]);
  const read=require('../../src/domain/expeditions/expedition_stats').createStatReader(store);
  assert(index.ceiling(543,2,read).firepower>=read(543,witness.ships[0]).firepower.lower);
  const result=recommendExpeditionEquipment(store,{missionId:101,scheme});
  assert(result.evaluation.eligible,'the radar unlocks +3 firepower even though mission 101 has no LoS requirement');
  assert(result.scheme.ships.find(s=>s.id===543).slots.includes(2001));
});

test('expedition fitting never uses aircraft to reach attribute thresholds, including a locked aircraft',()=>{
  const store=empty();store.const.$shipTypes[2]={api_equip_type:{14:1,25:1}};
  for(let id=1;id<=4;id++)hull(store,id,2,{firepower:20,antiAir:20,asw:44},2);
  item(store,2000,69,25,{api_tais:99});item(store,2001,47,14,{api_tais:4});
  store.info.ships[1].api_slot[0]=2000;store.info.ships[1].api_taisen=[143,999];
  const scheme={fleet:2,ships:[1,2,3,4].map(id=>({id}))};
  const locked=[{id:1,slots:[2000,-1],keep:{0:true}}];
  const fitted=recommendExpeditionEquipment(store,{missionId:101,scheme,heldSlots:locked});
  assert(fitted.evaluation.eligible);
  assert.equal(fitted.scheme.ships.find(s=>s.id===1).slots[0],2000,'manual plane lock is respected');
  assert(fitted.scheme.ships.some(s=>s.slots.includes(2001)),'the sonar supplies the missing ASW');
  assert.equal(fitted.evaluation.checks.find(c=>c.type==='totalAsw').left,180);
  const scarce=structuredClone(store);delete scarce.info.equips[2001];
  const withoutSonar=recommendExpeditionEquipment(scarce,{missionId:101,scheme,heldSlots:locked});
  assert.equal(withoutSonar.evaluation.eligible,false);
  assert.equal(withoutSonar.evaluation.checks.find(c=>c.type==='totalAsw').left,176);
});

test('mandatory drums reserve scarce ASW-compatible slots instead of filling the first three carriers',()=>{
  const store=empty(),types=[2,2,3,16,7,7];
  types.forEach((type,i)=>hull(store,i+1,type,{antiAir:40,los:30},type===16?4:2));
  for(const type of [2,3])store.const.$shipTypes[type]={api_equip_type:{14:1,30:1}};
  store.const.$shipTypes[16]={api_equip_type:{30:1}};store.const.$shipTypes[7]={api_equip_type:{}};
  for(let id=2000;id<2004;id++)item(store,id,500,14,{api_tais:50});
  for(let id=3000;id<3008;id++)item(store,id,75,30,{});
  const scheme={fleet:2,ships:[1,2,3,4,5,6].map(id=>({id}))};
  const witness={fleet:2,ships:[{id:1,slots:[3000,2000]},{id:2,slots:[3001,2001]},
    {id:3,slots:[2002,2003]},{id:4,slots:[3002,3003,3004,3005]},{id:5},{id:6}]};
  assert(evaluateExpedition(store,2,44,witness).eligible);
  for(const goal of ['success','great']){
    const fit=recommendExpeditionEquipment(store,{missionId:44,goal,scheme});
    assert(fit.evaluation.eligible,'transport-only AV slots can hold four drums, leaving four sonar slots');
    assert.equal(fit.evaluation.greatSuccess.drums,6);
  }
});

test('stat-gated expeditions do not pick an expensive battleship just to save one sparkling ship',()=>{
  const store=empty(),base={firepower:62,antiAir:52,asw:52,los:40};
  for(const typeId of [2,3,5,9])store.const.$shipTypes[typeId]={api_equip_type:{}};
  [5,3,2,2,2,5,9].forEach((typeId,index)=>{const id=index+1,cost=id===7?250:id===6?30:15;
    hull(store,id,typeId,id===7?{firepower:160,antiAir:52,asw:52,los:40}:base,2,cost);
    Object.assign(store.info.ships[id],{api_cond:id===6?60:49,api_maxhp:id===7?100:40,api_nowhp:id===7?100:40});
    store.const.$ships[id].api_taik=[40,id===7?100:40];
  });
  store.const.$missions[111]={api_use_fuel:.5,api_use_bull:.5};
  const result=recommendExpeditionFleet(store,{missionId:111,fleet:2,goal:'success',limit:1,fixedShipIds:[1,2,3,4,5]});
  assert(result.recommendations[0],JSON.stringify(result.closestRecommendation?.shortfalls));
  const ships=result.recommendations[0].scheme.ships.map(ship=>ship.id);
  assert(ships.includes(6),JSON.stringify(ships));assert(!ships.includes(7),JSON.stringify(ships));
});

test('combat expedition candidate generation retains lower repair-cost hulls',()=>{
  const store=empty(),base={firepower:50,antiAir:50,asw:45,los:35};
  for(const typeId of [2,3,5,9])store.const.$shipTypes[typeId]={api_equip_type:{}};
  [5,3,2,2,2,9,5].forEach((typeId,index)=>{const id=index+1;
    hull(store,id,typeId,base,2,30);Object.assign(store.info.ships[id],{api_cond:49,api_maxhp:id===6?200:40,api_nowhp:id===6?200:40});
    store.const.$ships[id].api_taik=[40,id===6?200:40];
  });
  store.const.$missions[104]={api_use_fuel:.5,api_use_bull:.5};
  const fixedShipIds=[1,2,3,4,5],result=recommendExpeditionFleet(store,{missionId:104,fleet:2,goal:'success',limit:1,fixedShipIds});
  const row=result.recommendations[0];assert(row,JSON.stringify(result.closestRecommendation?.shortfalls));
  const ships=row.scheme.ships.map(ship=>ship.id);assert(ships.includes(7),JSON.stringify(ships));assert(!ships.includes(6),JSON.stringify(ships));
  assert.equal(row.income.repair.status,'reference');assert(row.income.repair.steel>0);
});

test('combat II recommendations use the same fixed repair scenario above and below 220 percent',()=>{
  const store=empty(),strong={firepower:130,antiAir:140,asw:120,los:80};
  for(const typeId of [2,3,5,9])store.const.$shipTypes[typeId]={api_equip_type:{}};
  [5,3,2,2,2,5,9].forEach((typeId,index)=>{const id=index+1,stats=id===6?{...strong,firepower:50}:id===7?{...strong,firepower:100}:strong;
    const fuel=id<=5?100:id===6?15:80;hull(store,id,typeId,stats,2,fuel);
    Object.assign(store.info.ships[id],{api_cond:49,api_maxhp:100,api_nowhp:100});store.const.$ships[id].api_taik=[100,100];
  });
  store.const.$missions[105]={api_use_fuel:.5,api_use_bull:.5};
  const result=recommendExpeditionFleet(store,{missionId:105,fleet:2,goal:'success',limit:1,fixedShipIds:[1,2,3,4,5]}),row=result.recommendations[0];
  assert(row,JSON.stringify(result.closestRecommendation?.shortfalls));assert(row.scheme.ships.some(ship=>ship.id===6),JSON.stringify(row.scheme));
  assert.equal(row.income.repair.protectedLine,false);assert(row.income.repair.fuel>0);
});
