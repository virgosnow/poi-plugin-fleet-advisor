'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {choosePlan}=require('../../src/recommendation/boss_victory');
const {demandingBoss,armoredRepresentative}=require('../../src/recommendation/loadout/boss_continuity');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const candidate=(name,id,types=[11])=>({name,row:{scheme:{fleet:1,ships:types.map((_,i)=>({id:id+i,slots:[id+i],ex:-1}))},
  route:{probability:1,ships:types.map(stype=>({stype}))}}});

test('light escorts retain the stronger destroyer and refit the best eligible flagship and opening cruiser',t=>{
  const {lightEscortFits}=require('../../src/recommendation/loadout/boss_continuity');
  const store=require('../helpers/workbench_fixture')();
  const hulls=[3,2,2,2,2,3,2,2].map((stype,i)=>{
    const id=i+1,ship=store.info.ships[id],master=store.const.$ships[id];
    master.api_stype=stype;
    ship.api_maxhp=ship.api_nowhp=30+id;
    return {id,stype,ship,master,level:50+id};
  });
  hulls[7].ship.api_nowhp=20;
  hulls[6].master.api_yomi=hulls[2].master.api_yomi='same';
  store.info.equips[11]={api_slotitem_id:11};
  store.const.$equips[11]={api_type:[0,0,22,22]};
  const ctx={roster:hulls,byId:new Map(hulls.map(r=>[r.id,r]))};
  t.mock.method(require('../../src/recommendation/loadout/combat_value'),'plannedStats',(_store,s)=>({firePower:s.id,torpedo:80}));
  const scopes=[];
  t.mock.method(require('../../src/recommendation/loadout/loadout_policy'),'completeCombatLoadout',(_store,draft,stock)=>{
    scopes.push(stock.map(i=>i.id));return draft;
  });
  const base={profile:{counts:{surface:{minimum:3}}},scores:{openingTorpedoCount:2},
    scheme:{fleet:1,ships:[1,2,3].map(id=>({id,slots:[id===1?11:-1,-1],ex:-1}))},route:{}};
  const before=structuredClone(base);
  const settings={ctx,inventory:[1,2,3,5,6,8].map(id=>({id,sourceShipId:id})),automaticFilters:{allowEquipmentBorrowing:false},
    fit:({name,scheme})=>({name,row:{...base,scheme}})};
  const results=lightEscortFits(store,base,settings);
  assert.deepEqual(results.map(c=>c.row.scheme.ships.map(s=>s.id)),[[8,1,3],[8,6,3]]);
  assert.deepEqual(scopes,[[1,3,8],[3,6,8]]);
  assert.deepEqual(base,before);
  assert.deepEqual(lightEscortFits(store,base,{...settings,fit:()=>null}),[]);
  assert.deepEqual(lightEscortFits(store,base,{...settings,fit:()=>({row:{...base,scores:{openingTorpedoCount:1}}})}),[]);
  assert.deepEqual(lightEscortFits(store,{...base,scores:{openingTorpedoCount:1}},settings),[]);
});

test('only a verified hard surface destination calls for extra carrier and night comparisons',()=>{
  for(const [area,destination,expected] of [['5-5','S',true],['5-2','O',true],['1-4','L',false],['4-5','T',false],['1-5','J',false],['5-5','P',false]])
    assert.equal(demandingBoss(previewForMap(area,{encounterStage:'before'}),destination),expected,area+destination);
  assert.equal(demandingBoss(null,'S'),false);
});
test('armored coverage prefers real armor with eligible hulls, without dumping the ranked ordinary order',()=>{
  const rows=[[11,11],[11,18],[18,18],[18,11]].map((types,i)=>candidate('armored',i+1,types).row);
  assert.equal(armoredRepresentative(rows,()=>true),rows[2]);
  assert.equal(armoredRepresentative(rows,r=>r!==rows[2]),rows[1]);
  assert.equal(armoredRepresentative(rows.slice(0,1),()=>true),null);
  assert.equal(rows[0].scheme.ships[0].id,1);
});
function setup(t){
  t.mock.method(plans,'fleetPaths',()=>[['S']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const calls=new Map();
  function run(fits,score,continuity){
    const assess=({report,seed,samples})=>{
      const id=report.scheme.ships[0].id;
      if(!calls.has(id))calls.set(id,[]);
      const seeds=calls.get(id);seeds.push(seed);
      const wins=score(id,seeds.length);
      if(wins===null)return null;
      return {diagnostics:{journeys:{samples},target:{id:'S',visits:58,sVictories:wins}}};
    };
    return choosePlan({}, {},fits,null,{rank:'S',destination:'S'},{assess,batches:32,pilotBatches:8,continuity}).questPlan;
  }
  return {calls,run};
}

test('escort trials follow gun fitting on identical seeds and cannot trade arrivals for S victories',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['S']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const calls=new Map();
  const assess=({report,seed,samples})=>{
    const id=report.scheme.ships[0].id;
    if(!calls.has(id))calls.set(id,[]);
    calls.get(id).push(seed);
    const visits=id===3?48:50;
    return {diagnostics:{journeys:{samples},target:{id:'S',visits,sVictories:[0,20,25,45,29][id],
      flagshipDamage:.9,flagshipSunk:46,fleetDamage:.9,aOrBetter:46}}};
  };
  const gun=candidate('gun',2);
  const result=choosePlan({}, {},[candidate('search',1)],null,{rank:'S',destination:'S'},{
    assess,batches:32,gunFits:()=>[gun],escortFits:row=>{
      assert.equal(row,gun.row);
      return [candidate('risky',3),candidate('escort',4)];
    }
  });
  assert.equal(result.questPlan.name,'escort');
  assert.equal(calls.get(1).length,32);
  for(const id of [2,3,4])assert.deepEqual(calls.get(id),calls.get(1));
});

test('a carrier trial uses the actual fitted winner, receives all its seeds and can still lose',t=>{
  const {calls,run}=setup(t),original=candidate('search',1),escort=candidate('boss-asw',2);
  const result=run([original,escort],id=>[0,23,30,18,35,27][id],best=>{
    assert.equal(best.row,escort.row);
    return [candidate('armored-carrier',3),candidate('night-carrier',4),candidate('night-order',5)];
  });
  assert.equal(result.name,'night-carrier');assert.equal(result.winRate,35/64);
  for(const id of [2,3,4,5])assert.deepEqual(calls.get(id),calls.get(1));
});
test('a weak armored pilot survives the cap on finalists; a partial night comparison never replaces it',t=>{
  const {calls,run}=setup(t);
  const fits=Array.from({length:7},(_,i)=>candidate(i===6?'search-armored':'fit'+i,i+1));
  const result=run(fits,(id,k)=>id===7?(k<=8?1:49):id===8?(k===17?null:52):30-id,
    ()=>[candidate('night-carrier',8)]);
  assert.equal(result.name,'search-armored');assert.equal(result.samples,2048);
  assert.deepEqual(calls.get(7),calls.get(1));assert(!result.comparisons.some(c=>c.name==='night-carrier'));
});
