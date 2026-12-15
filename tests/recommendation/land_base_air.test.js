'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const base=require('../../src/recommendation/land_base');
const enemy=require('../../src/domain/combat/enemy_land_air');
const {withEquipmentIndexCache}=require('../../src/domain/fleet/equipment_planner');
const fixture=require('../helpers/workbench_fixture');

function setup(area,planes=[]){
  const store=fixture();store.airbaseSync={complete:true};
  for(const [i,eq] of require('../../data/sortie/enemy_equipment.json').equipment.entries()){
    store.const.$equips[1501+i]={api_id:1501+i,api_name:eq.name,api_type:[0,0,eq.equipmentTypeId],api_tyku:eq.stats.antiAir??0};
  }
  planes.forEach(([type,aa,rank=0,torpedo=type===47?12:0],i)=>{
    const id=i+1;store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0,api_alv:rank};
    store.const.$equips[id]={api_id:id,api_name:`测试飞机${id}`,api_type:[0,0,type],api_distance:8,
      api_tyku:aa,api_raig:torpedo,api_baku:0,api_tais:0};
  });
  store.info.airbase=[{api_area_id:Number(area[0]),api_rid:1,api_action_kind:1,
    api_plane_info:[1,2,3,4].map(id=>({api_squadron_id:id,api_slotid:id<=planes.length?id:0,
      api_count:id<=planes.length?18:0,api_max_count:18,api_state:id<=planes.length?1:0}))}];
  return store;
}
function lockedStrike(store,area,node){
  const bases=base.sourceBases(store,area);
  bases[0].targets=[node,node];bases[0].targetsLocked=true;
  for(const slot of bases[0].slots.slice(0,3))slot.locked=true;
  return {area,routeNodes:[node],bases,scheme:{ships:[]}};
}
const powers=(store,area,ids)=>base.nodesFor(area,ids,store).map(node=>[node.enemyAir,node.baseEnemyAir]);
const rate=(store,bases)=>base.inspectSquadron(store,bases[0]).airPower.min;

test('sortie targets include escort scouts and only formations in the current gauge stage',()=>{
  const store=setup('6-5');
  assert.deepEqual(powers(store,'6-4',['C','H']),[[24,29],[24,29]]);
  assert.deepEqual(powers(store,'6-5',['M']),[[312,318]]);
  assert.deepEqual(powers(store,'7-4',['P']),[[157,158]],'unobserved stage retains all possible formations');
  const gauge={api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:0};
  store.info.maps={74:gauge,65:gauge};
  for(const [kills,p,i] of [[0,[97,98],[46,47]],[4,[157,158],[46,48]],[5,[97,98],[46,47]]]){
    gauge.api_defeat_count=kills;
    assert.deepEqual(powers(store,'7-4',['P']),[p]);
    assert.deepEqual(powers(store,'6-5',['I']),[i]);
  }
});

test('6-5 M: a 212 strike is exactly two thirds of 318, not parity; at 213 retain the bomber',()=>{
  const store=setup('6-5',[[48,16,7],[48,16,7],[47,5],[47,1,1,15],[48,2]]);
  const args=lockedStrike(store,'6-5','M'),fit=()=>base.recommendLandBases(store,args).bases;
  assert.equal(rate(store,args.bases),212);
  const result=fit();assert.equal(rate(store,result),215);
  assert.deepEqual(result[0].slots.map(slot=>slot.itemId),[1,2,3,5]);
  assert.deepEqual(base.aircraftAlternatives(store,{...args,screen:true}).map(plan=>rate(store,plan)),[215]);
  store.info.equips[3].api_alv=1;
  assert.equal(rate(store,args.bases),213);assert.equal(rate(store,fit()),213);
  assert.deepEqual(base.aircraftAlternatives(store,{...args,screen:true}),[]);
  store.info.equips[3].api_alv=0;
  store.info.ships[1].api_slot=[5];store.info.fleets[1]={api_ship:[1],api_mission:[1,5]};
  assert.equal(rate(store,fit()),212,'do not borrow the escort from an expedition');
  assert.deepEqual(base.aircraftAlternatives(store,args),[]);
});

test('the mixed-strike preference must not turn exactly one third of the base target into disadvantage',()=>{
  const store=setup('6-5',[[48,8,1],[48,8,1],[48,8,1],[47,1,0,2],[48,12]]);
  const args=lockedStrike(store,'6-5','M'),fit=()=>base.recommendLandBases(store,args).bases;
  assert.equal(rate(store,args.bases),106);
  assert.equal(fit()[0].slots[3].itemId,5,'the only bomber would leave the team at loss');
  store.info.equips[4].api_alv=1;
  assert.equal(rate(store,args.bases),107);assert.equal(fit()[0].slots[3].itemId,4);
});

test('surface patrol replacement uses the same 212/213 border and respects a locked patrol',()=>{
  const store=setup('6-5',[[48,16,7],[48,16,7],[47,5],[47,0,0,0],[48,2],[47,1,1,15]]);
  store.const.$equips[4].api_tais=10;
  const args=lockedStrike(store,'6-5','M'),replace=()=>base.improveSurfacePatrols(store,args);
  assert.equal(rate(store,replace()),215);
  store.info.equips[3].api_alv=1;
  assert.equal(rate(store,replace()),213);
  args.bases[0].slots[3].locked=true;assert.equal(replace(),args.bases);
});

test('7-4 P: a 65 strike crosses parity only with an escort before and after the final gauge battle',()=>{
  const store=setup('7-4',[[47,5,1],[47,5,1],[47,4,1],[47,1,0,15],[48,2]]);
  const args=lockedStrike(store,'7-4','P');
  assert.equal(rate(store,args.bases),65);
  for(const [kills,expected] of [[0,69],[4,65],[5,69]]){
    store.info.maps={74:{api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:kills}};
    const result=base.recommendLandBases(store,args);
    assert.equal(rate(store,result.bases),expected);
    assert.deepEqual(result.bases[0].targets,['P','P']);
  }
});

test('zero enemy aircraft, scout-only formations and unresolved air targets remain distinct',()=>{
  const store=setup('6-5',[[48,12]]);
  assert.deepEqual(powers(store,'6-5',['A','B','M']),[[0,2],[0,0],[312,318]]);
  const send=node=>base.recommendLandBases(store,{area:'6-5',routeNodes:[node],scheme:{ships:[]}}).bases[0].targets;
  assert.deepEqual(send('A'),[],'fighters cannot suppress reconnaissance aircraft alone');
  assert.deepEqual(send('M'),['M','M']);
  const scout=Object.values(store.const.$equips).find(eq=>eq.api_name==='深海棲艦偵察機');
  delete store.const.$equips[scout.api_id];
  assert.deepEqual(powers(store,'6-5',['A','B','M']),[[0,null],[0,0],[312,null]]);
  assert.deepEqual(powers(undefined,'6-5',['B','M']),[[0,0],[312,null]]);
  const result=base.recommendLandBases(store,{area:'6-5',routeNodes:['M'],scheme:{ships:[]}});
  assert.equal(result.status,'partial','a fleet value and a base-air note do not verify missing slots');
  assert(result.warnings.some(text=>text.includes('M 点敌方制空资料待确认')));
});

test('reassigning a wave cannot make pure fighters useful at a scout-only node',()=>{
  const store=setup('6-5',[[48,12]]),bases=base.sourceBases(store,'6-5');
  bases[0].targets=['M','M'];
  const options={area:'6-5',routeNodes:['A','I','M'],bases,
    diagnostics:{journeys:{samples:16},nodes:[{id:'A',visits:16,severe:8},{id:'I',visits:16,severe:4}]}};
  const result=base.prioritizeTargets(store,options);
  assert.deepEqual(result.bases[0].targets,['I','M']);assert.deepEqual(result.alternatives,[]);
  assert.deepEqual(result.warnings,[]);
  const scout=Object.values(store.const.$equips).find(eq=>eq.api_name==='深海棲艦偵察機');
  delete store.const.$equips[scout.api_id];
  assert.deepEqual(base.prioritizeTargets(store,options).warnings,['I 点敌方制空资料待确认','M 点敌方制空资料待确认']);
});

test('6-4 C: 17 beats fleet parity but not base parity; an inconsistent weaker formation also precludes a bonus',()=>{
  const store=setup('6-4',[[47,0,1],[47,0],[47,0],[47,4,0,15],[48,5]]);
  const args=lockedStrike(store,'6-4','C'),fit=()=>base.recommendLandBases(store,args);
  assert.equal(rate(store,args.bases),17);assert.equal(rate(store,fit().bases),22);
  // The smaller 8-air pattern is not among the strongest ordinary fleets.
  const weak=Object.values(store.const.$equips).find(eq=>eq.api_name==='深海棲艦戦');
  weak.api_tyku++;
  assert.deepEqual(powers(store,'6-4',['C']),[[24,null]]);
  const result=fit();assert.equal(rate(store,result.bases),17);
  assert.equal(result.status,'partial');assert(result.warnings.some(text=>text.includes('C 点敌方制空资料待确认')));
  weak.api_tyku--;assert.equal(rate(store,fit().bases),22,'live master changes invalidate prior readings');
});

test('an unresolved second locked wave is reported without changing it or claiming readiness',()=>{
  const store=setup('6-4',[[47,2],[47,2],[47,2],[47,2]]),args=lockedStrike(store,'6-4','B');
  args.bases[0].targets=['B','C'];args.routeNodes=['B','C'];args.bases[0].slots[3].locked=true;
  store.const.$equips=Object.fromEntries(Object.entries(store.const.$equips).filter(([id])=>Number(id)<1500));
  const result=base.recommendLandBases(store,args);
  assert.equal(result.status,'partial');assert.deepEqual(result.bases[0].targets,['B','C']);
  assert.deepEqual(result.warnings,['C 点敌方制空资料待确认']);
});

test('a snapshot resolves enemy formations once per node across fitting, screenings, patrols and reassignment',t=>{
  const store=setup('6-5',[[48,16,7],[48,16,7],[47,5],[47,1,1,15],[48,2]]);
  const args=lockedStrike(store,'6-5','M');args.routeNodes=['I','M'];
  const resolve=t.mock.method(enemy,'formationAir');
  withEquipmentIndexCache(store,()=>{
    base.recommendLandBases(store,args);
    const count=resolve.mock.callCount();assert(count>0&&count<=6);
    base.aircraftAlternatives(store,{...args,screen:true});
    base.improveSurfacePatrols(store,args);
    base.prioritizeTargets(store,{...args,diagnostics:{journeys:{samples:16},nodes:[{id:'I',visits:16,severe:3}]}});
    assert.equal(resolve.mock.callCount(),count);
  });
});
