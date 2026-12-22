'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {choosePlan}=require('../../src/recommendation/boss_victory');
const {demandingBoss,armoredRepresentative}=require('../../src/recommendation/loadout/boss_continuity');
const {previewForMap}=require('../../src/domain/routes/sortie_profile');
const candidate=(name,id,types=[11])=>({name,row:{scheme:{fleet:1,ships:types.map((_,i)=>({id:id+i,slots:[id+i],ex:-1}))},
  route:{probability:1,ships:types.map(stype=>({stype}))}}});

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
