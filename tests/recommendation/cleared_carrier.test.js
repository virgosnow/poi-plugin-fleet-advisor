'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const {clearedCarrierFits}=require('../../src/recommendation/loadout/cleared_carrier');
const {availableEquipment}=require('../../src/recommendation/loadout/loadout_policy');
const {equipmentForFleet}=require('../../src/recommendation/loadout/equipment_borrowing');
const {carrierModes}=require('../../src/domain/combat/jet_aviation');
const {airPower,projectShip}=require('../../src/domain/fleet/fleet_metrics');
const {routeAirReference,estimateRouteAir}=require('../../src/domain/routes/route_air');
const {recommendedOptions}=require('../../src/domain/routes/route_plans');

function setup(){
  const store=fixture(),scheme={fleet:1,name:'upper',ships:[]};
  function gear(id,type,aa=0,attack=0,icon=type){
    store.const.$equips[id]={api_id:id,api_type:[3,5,type,icon],api_tyku:aa,
      api_raig:type===8?attack:0,api_baku:type===7?attack:0};
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:7};return id;
  }
  function add(stype,slots,sizes){
    const id=scheme.ships.length+1;
    store.const.$shipTypes[stype]={api_equip_type:{6:1,7:1,8:1,9:1,35:1,45:1,56:1,57:1}};
    Object.assign(store.const.$ships[id],{api_stype:stype,api_maxeq:sizes,api_slot_num:slots.length});
    Object.assign(store.info.ships[id],{api_onslot:sizes.slice(),api_slot:slots.slice()});
    scheme.ships.push({id,slots,ex:-1});
  }
  for(const n of [1000,2000]){
    add(18,[gear(n,8,3,13),gear(n+1,6,13),gear(n+2,6,12),gear(n+3,6,12)],n===1000?[34,21,12,9]:[34,24,12,6]);
    gear(n+5,7,7,11);gear(n+6,7,2,13);gear(n+7,8,1,15);
  }
  const types=e=>e.slots.map(id=>store.const.$equips[store.info.equips[id]?.api_slotitem_id]?.api_type[2]);
  const fba=e=>carrierModes(types(e)).includes('FBA');
  const air=fit=>airPower(store,fit.ships.map(e=>projectShip(store,e.id,e)));
  const run=(holds=[],stock=availableEquipment(store))=>clearedCarrierFits(store,scheme,stock,holds);
  return {store,scheme,gear,add,types,fba,air,run};
}

test('full 5-5 upper decks can restore one or both FBAs and keep partial cover after actual route losses',()=>{
  const {store,scheme,add,fba,air,run}=setup();
  for(const stype of [9,9,6,6])add(stype,[-1,-1],[3,3]);
  const stock=availableEquipment(store),before=structuredClone({store,scheme,stock}),fits=run([],stock);
  assert.deepEqual({store,scheme,stock},before);assert.deepEqual(run([],stock),fits);
  assert(fits.length<=15);assert.equal(new Set(fits.map(f=>JSON.stringify(f))).size,fits.length);
  const option=recommendedOptions('5-5').find(o=>o.key==='guide:5-5-upper-cruisers');
  const reference=routeAirReference({},'5-5',{examples:[option.nodes],encounterStage:'after'});
  const thresholds=reference.nodes.find(n=>n.id==='S').airFormations.map(f=>Math.ceil(f.enemyAirPower*1.5));
  const arrival=fit=>estimateRouteAir(air(fit),reference).boss.before.min;
  assert(arrival(scheme)>=Math.max(...thresholds));
  assert(fits.some(f=>f.ships.filter(fba).length===1&&arrival(f)>=Math.min(...thresholds)&&arrival(f)<Math.max(...thresholds)));
  assert(fits.some(f=>f.ships.filter(fba).length===2));
  for(const fit of fits){
    assert.equal(fit.name,scheme.name);assert.deepEqual(fit.ships.slice(2),scheme.ships.slice(2));
    const edits=fit.ships.flatMap((e,i)=>e.slots.filter((id,k)=>scheme.ships[i].slots[k]!==id));
    assert(edits.length>=1&&edits.length<=2);
    const ids=fit.ships.flatMap(e=>e.slots.concat(e.ex)).filter(id=>id>0);
    assert.equal(new Set(ids).size,ids.length);
  }
});

test('only cleared S can exchange excess cover for measured gains under the selected quest rank',()=>{
  const {store,scheme,add,air,gear}=setup();
  for(const stype of [9,9,6,6]){
    const id=gear(3000+scheme.ships.length,10);
    store.const.$equips[id].api_saku=16;add(stype,[id,-1],[3,3]);
    store.const.$shipTypes[stype].api_equip_type[10]=1;
    store.info.ships[scheme.ships.length].api_sakuteki=[70,90];
  }
  const option=recommendedOptions('5-5').find(o=>o.key==='guide:5-5-upper-cruisers');
  const {evaluateSearchRoute}=require('../../src/domain/routes/normal_routes');
  const {clearedCover}=require('../../src/recommendation/loadout/cleared_cover');
  const {choosePlan}=require('../../src/recommendation/boss_victory');
  const inventory=availableEquipment(store);
  for(const stage of ['before','final','after','unknown']){
    store.info.maps=stage==='unknown'?{}:{55:{api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:{before:0,final:4,after:5}[stage]}};
    function fit({scheme,name}){
      const route=evaluateSearchRoute(store,{scheme,area:'5-5',target:'boss'});
      const ref=routeAirReference(route,'5-5',{examples:[option.nodes],encounterStage:route.encounterStage});
      return {name,row:{scheme,route,routeKey:option.key,scores:{routeAirReference:ref,routeAirEstimate:estimateRouteAir(air(scheme),ref),
        strengthProxy:0,openingTorpedoCount:0,openingAswCount:0}}};
    }
    const base=fit({scheme,name:'base'}),clearedFits=row=>clearedCover(store,row,{option,inventory,fit});
    const candidates=clearedFits(base.row);
    if(stage!=='after'){assert.deepEqual(candidates,[]);continue;}
    assert(candidates.some(c=>c.row.scores.routeAirEstimate.boss.before.min>=287&&c.row.scores.routeAirEstimate.boss.before.min<356));
    const run=(rank,penalty=0)=>choosePlan(store,option,[base],null,{rank,destination:'S'},{clearedFits,batches:32,
      assess:({report,samples})=>{
        const original=report.scheme===scheme;
        return {status:'estimated',diagnostics:{journeys:{samples},target:{id:'S',visits:original?54:54-penalty,
          sVictories:original?30:33,aOrBetter:original?50:48}}};
      }});
    assert.equal(run('S').questPlan.name,'cleared-cover');
    assert.equal(run('S',1).questPlan.name,'base');
    assert.equal(run('A').questPlan.name,'cleared-cover');
  }
});

test('strike-heavy decks can reinforce one or both carriers without losing FBA or the only large strike',()=>{
  const {scheme,run,fba,air,types}=setup();
  for(const [i,n] of [1000,2000].entries())scheme.ships[i].slots=[n,n+5,n+7,n+1];
  const fits=run(),fighters=fit=>fit.ships.flatMap(types).filter(t=>t===6).length;
  assert.deepEqual(new Set(fits.map(fighters)),new Set([3,4]));
  for(const fit of fits){assert(fit.ships.every(fba));assert(air(fit).min>air(scheme).min);}
});

test('night squadrons, scouts, jets, expansion gear and validated holds stay on their original hulls',()=>{
  const {store,scheme,gear,add,run,fba}=setup();
  add(11,[gear(3000,8,2,12,46),gear(3001,7,2,12,58),gear(3002,6,10,0,45),gear(3003,9),gear(3004,6,13)],[27,24,19,5,14]);
  add(7,[gear(4000,56,15),gear(4001,57,8,14),-1],[18,18,0]);
  store.const.$exslotEquips=[35];store.info.ships[3].api_slot_ex=-1;scheme.ships[2].ex=gear(3005,35);
  const holds=[null,{id:1,slots:[1000,1001],keep:{1:true}},{id:3,keep:{ex:true},ex:3005},{id:4,keep:{2:true}}];
  const stock=availableEquipment(store).filter(i=>![1001,3005].includes(i.id)),fits=run(holds,stock);
  assert(fits.length);
  for(const fit of fits){
    assert.equal(fit.ships[0].slots[1],1001);assert.equal(fit.ships[2].ex,3005);
    assert.deepEqual(fit.ships[2].slots.slice(0,4),[3000,3001,3002,3003]);assert(fba(fit.ships[2]));
    assert.deepEqual(fit.ships[3],scheme.ships[3]);
  }
  assert.deepEqual(run(holds,stock.filter(i=>i.id!==2000)),[]);
  holds[1].slots[1]=-1;assert.deepEqual(run(holds,stock),[]);
});

test('only scoped legal copies are assigned, even if two decks compete for the best bomber',()=>{
  const {store,scheme,run,fba}=setup();
  store.info.ships[8].api_slot=[1006,2006];store.planningUnavailableEquipmentIds=[1007,2007];
  store.const.$equipShip[2]={api_equip_type:{6:null,7:[1005],8:null}};
  const stock=equipmentForFleet(availableEquipment(store),scheme.ships,{allowEquipmentBorrowing:false});
  const fits=run([],stock),both=fits.find(f=>f.ships.every(fba));
  assert(both);assert(both.ships[0].slots.includes(2005));assert(both.ships[1].slots.includes(1005));
  assert(!fits.some(f=>f.ships.flatMap(e=>e.slots).some(id=>[1006,2006,1007,2007].includes(id))));
  assert.deepEqual(run([],stock.filter(i=>![1005,2005].includes(i.id))),[]);
  scheme.ships[0].slots[0]=2000;assert.deepEqual(run([],stock),[]);
});

test('an unlocked last attack, a spent slot and a zero-capacity slot cannot become replacement targets',()=>{
  const {store,scheme,gear,run}=setup();scheme.ships.pop();gear(3000,6,15);
  store.info.ships[1].api_onslot[1]=0;store.const.$ships[1].api_maxeq[2]=0;
  assert.deepEqual(run([{id:1,keep:{3:true}}]),[]);
});

test('a stronger fighter can improve cover without giving up a strike; raw AA alone is insufficient',()=>{
  const {store,scheme,gear,run,air}=setup();scheme.ships.pop();
  scheme.ships[0].slots=[1000,1005,1001,gear(3000,9)];
  gear(3001,6,14);store.info.equips[3001].api_alv=0;
  assert.deepEqual(run(),[]);
  gear(3002,6,12);store.info.equips[3002].api_level=10;
  const fits=run();assert.equal(fits.length,1);
  assert.deepEqual(fits[0].ships[0].slots,[1000,1005,3002,3000]);assert(air(fits[0]).min>air(scheme).min);
});
