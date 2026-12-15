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

test('6-5 M: the 212/213 border is real but crossing it is not worth a strong bomber',()=>{
  const store=setup('6-5',[[48,16,7],[48,16,7],[47,5],[47,1,1,15],[48,2]]);
  const args=lockedStrike(store,'6-5','M'),fit=()=>base.recommendLandBases(store,args).bases;
  assert.equal(rate(store,args.bases),212);
  assert.equal(enemy.stateFor(212,318),'disadvantage');assert.equal(enemy.stateFor(213,318),'parity');
  const result=fit();assert.equal(rate(store,result),212);
  assert.deepEqual(result[0].slots.map(slot=>slot.itemId),[1,2,3,4]);
  assert(!base.aircraftAlternatives(store,{...args,screen:true}).some(plan=>rate(store,plan)===215));
  store.info.equips[3].api_alv=1;
  assert.equal(rate(store,args.bases),213);assert.equal(rate(store,fit()),213);
  assert.deepEqual(base.aircraftAlternatives(store,{...args,screen:true}),[]);
  store.info.equips[3].api_alv=0;
  store.info.ships[1].api_slot=[5];store.info.fleets[1]={api_ship:[1],api_mission:[1,5]};
  assert.equal(rate(store,fit()),212,'do not borrow the escort from an expedition');
  assert.deepEqual(base.aircraftAlternatives(store,args),[]);
});

test('6-5 M: crossing 106/107 cannot justify removing the only attack slot',()=>{
  const store=setup('6-5',[[48,8,1],[48,8,1],[48,8,1],[47,1,0,2],[48,12]]);
  const args=lockedStrike(store,'6-5','M'),fit=()=>base.recommendLandBases(store,args).bases;
  assert.equal(rate(store,args.bases),106);
  assert.equal(enemy.stateFor(106,318),'loss');assert.equal(enemy.stateFor(107,318),'disadvantage');
  assert.equal(fit()[0].slots[3].itemId,4);
  store.info.equips[4].api_alv=1;
  assert.equal(rate(store,args.bases),107);assert.equal(fit()[0].slots[3].itemId,4);
});

test('surface patrol replacement uses the same 212/213 border and respects a locked patrol',()=>{
  const store=setup('6-5',[[48,16,7],[48,16,7],[47,5],[47,0,0,0],[48,2],[47,1,1,15]]);
  store.const.$equips[4].api_tais=10;
  const args=lockedStrike(store,'6-5','M'),replace=()=>base.improveSurfacePatrols(store,args);
  assert.equal(rate(store,replace()),212,'replacing a passive patrol should restore damage, not add a third escort');
  store.info.equips[3].api_alv=1;
  assert.equal(rate(store,replace()),213);
  args.bases[0].slots[3].locked=true;assert.equal(replace(),args.bases);
});

test('6-5 uses escorts when the aircraft they save do more damage than a weak fourth bomber',()=>{
  const store=setup('6-5',[[47,3,7,14],[47,3,7,14],[47,3,7,14],[47,1,0,1],[48,12,7]]);
  const args=lockedStrike(store,'6-5','M'),fit=()=>base.recommendLandBases(store,args).bases;
  assert.equal(enemy.stateFor(rate(store,args.bases),318),'loss');
  const protectedTeam=fit();
  assert.equal(protectedTeam[0].slots[3].itemId,5);
  assert.equal(enemy.stateFor(rate(store,protectedTeam),318),'disadvantage');
  // Same aircraft, same tier: more AA alone should not buy a slot.
  store.const.$equips[5].api_tyku=3;
  assert.equal(fit()[0].slots[3].itemId,4);
  store.const.$equips[5].api_tyku=12;
  store.const.$equips[4].api_raig=15;
  assert.equal(fit()[0].slots[3].itemId,4,'a strong fourth bomber can outweigh the higher loss rate');
});

test('6-5 compares scout damage bonuses even when both scouts give exactly the same sortie air',()=>{
  const {store,landBases,report,option}=require('../helpers/air_support_fixture')();
  const [team]=landBases;team.targetsLocked=true;
  for(const slot of team.slots.slice(0,3))slot.locked=true;
  for(const [id,master] of [[500,480],[501,312]]){
    store.const.$equips[master]={api_id:master,api_type:[0,0,49],api_distance:8,api_saku:9,api_tyku:0};
    store.info.equips[id]={api_id:id,api_slotitem_id:master,api_alv:7,api_level:0};
  }
  const fit=()=>base.recommendLandBases(store,{area:'6-5',routeNodes:option.nodes,bases:[team],scheme:report.scheme}).bases;
  const skilled=fit();assert.equal(skilled[0].slots[3].itemId,501);
  const air=rate(store,skilled);assert(air<rate(store,[team]));
  delete store.info.equips[501];const ordinary=fit();
  assert.equal(ordinary[0].slots[3].itemId,500);assert.equal(rate(store,ordinary),air);
});

test('6-5 fills two attacking teams even with surplus high-AA fighters and keeps both strike profiles for combat',()=>{
  const {store,landBases,report,option}=require('../helpers/air_support_fixture')();
  const args={area:'6-5',bases:landBases,scheme:report.scheme,routeNodes:option.nodes};
  const attackers=team=>base.inspectSquadron(store,team).slots.filter(s=>s.type===47&&s.torpedo>0).length;
  for(let id=500;id<508;id++){
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_alv:7,api_level:0};
    store.const.$equips[id]={...store.const.$equips[113],api_id:id,api_name:`护航${id}`,api_tyku:14};
  }
  const before=JSON.stringify(landBases),picked=base.recommendLandBases(store,args).bases;
  assert.deepEqual(picked.map(attackers),[3,3]);
  assert.deepEqual(picked.map(t=>t.targets),[['M','M'],['M','M']]);
  assert(base.validatePlan(store,{...args,bases:picked}).valid);
  assert.equal(JSON.stringify(landBases),before);
  for(const id of [508,509]){
    store.info.equips[id]={api_id:id,api_slotitem_id:id,api_alv:7,api_level:0};
    store.const.$equips[id]={...store.const.$equips[112],api_id:id,api_name:`陆攻${id}`};
  }
  const candidates=base.aircraftAlternatives(store,{...args,screen:true});
  for(const rid of [1,2]){
    const changes=candidates.filter(plan=>plan.filter((t,i)=>t.slots.some((s,j)=>s.itemId!==landBases[i].slots[j].itemId)).length===1)
      .map(plan=>plan[rid-1]).filter(t=>t.slots.some((s,i)=>s.itemId!==landBases[rid-1].slots[i].itemId));
    assert(changes.length<=3);
    assert(changes.some(t=>attackers(t)===4));
    assert(changes.some(t=>attackers(t)>=2&&base.inspectSquadron(store,t).slots.some(s=>s.type===48)));
  }
});

test('6-5 reciprocal swaps leave both dispatched teams able to attack their assigned surface nodes',()=>{
  const {store,landBases,report,option}=require('../helpers/air_support_fixture')();
  for(const team of landBases)for(const slot of team.slots.slice(1)){
    const master=store.const.$equips[slot.itemId];
    Object.assign(master,{api_type:[0,0,48,48],api_tyku:12,api_raig:0,api_baku:0});
  }
  landBases[0].targets=['I','M'];
  const args={area:'6-5',bases:landBases,scheme:report.scheme,routeNodes:option.nodes,screen:true};
  const swaps=base.aircraftAlternatives(store,args).filter(plan=>plan.some(team=>team.slots.some(slot=>slot.withinBase)));
  assert(swaps.length);
  for(const plan of swaps){
    assert(base.validatePlan(store,{...args,bases:plan}).valid);
    assert(plan.every(team=>base.inspectSquadron(store,team).slots.some(slot=>slot.type===47)));
    assert.deepEqual(plan.map(team=>team.targets),[['I','M'],['M','M']]);
  }
});

test('a second empty 6-5 squadron gets a reachable attacker, not just leftover fighters',()=>{
  const store=setup('6-5',[[47,3,7,14],[47,3,7,13],[47,3,7,12],[47,3,7,10],
    [48,14,7],[48,14,7],[48,14,7],[48,14,7],[48,14,7],[48,14,7],[48,14,7],[48,14,7]]);
  const first=store.info.airbase[0];
  for(const slot of first.api_plane_info)Object.assign(slot,{api_state:0,api_count:0,api_slotid:0});
  store.info.airbase.push({...structuredClone(first),api_rid:2});
  const draft=base.sourceBases(store,'6-5'),args={area:'6-5',routeNodes:['M'],bases:draft,scheme:{ships:[]}};
  const result=base.recommendLandBases(store,args).bases;
  assert(result.every(team=>base.inspectSquadron(store,team).slots.some(s=>s.torpedo>0)));
  assert(base.validatePlan(store,{...args,bases:result}).valid);
  draft[1].targetsLocked=true;
  const only=base.recommendLandBases(store,args).bases;
  assert.deepEqual(only[1].targets,[]);
  assert.equal(base.inspectSquadron(store,only[0]).slots.filter(s=>s.type===47).length,4);
});

test('6-5 shares the last stock attacker when one squadron already owns an attack plane',()=>{
  const {store,report,option}=require('../helpers/air_support_fixture')();
  for(const team of store.info.airbase)for(const slot of team.api_plane_info){
    if(slot.api_slotid!==110)Object.assign(slot,{api_slotid:0,api_count:0,api_state:0});
  }
  for(const id of [112,120,121,122])delete store.info.equips[id];
  const args={area:'6-5',scheme:report.scheme,routeNodes:option.nodes};
  const {bases}=base.recommendLandBases(store,args);
  assert.deepEqual(bases.map(b=>base.inspectSquadron(store,b).slots.filter(s=>s.type===47).map(s=>s.itemId)),[[110],[111]]);
  assert(base.validatePlan(store,{...args,bases}).valid);
});

test('6-5 shares attackers by each team’s own range, even when the shorter-range plane is stronger',()=>{
  for(const nearFirst of [true,false]){
    const {store,report,option}=require('../helpers/air_support_fixture')();
    for(const team of store.info.airbase)for(const slot of team.api_plane_info){
      if(!nearFirst||slot.api_slotid!==110)Object.assign(slot,{api_slotid:0,api_count:0,api_state:0});
    }
    for(const id of [112,120,121,122])delete store.info.equips[id];
    Object.assign(store.const.$equips[110],{api_distance:3,api_raig:14});
    const draft=base.sourceBases(store,'6-5'),near=nearFirst?0:1;
    Object.assign(draft[near],{targetsLocked:true,targets:['I','I']});
    if(!nearFirst)Object.assign(draft[0],{targetsLocked:true,targets:['M','M']});
    const args={area:'6-5',bases:draft,scheme:report.scheme,routeNodes:option.nodes};
    const {bases}=base.recommendLandBases(store,args);
    assert(bases[near].slots.some(s=>s.itemId===110));
    assert(bases[1-near].slots.some(s=>s.itemId===111));
    assert.deepEqual(bases[1-near].targets,['M','M']);
    assert(base.validatePlan(store,{...args,bases}).valid);
  }
});

test('6-5 sharing does not assume an equipment inventory before synchronization',()=>{
  const {store,option,report,landBases}=require('../helpers/air_support_fixture')();
  delete store.info.equips;store.airbaseSync.complete=false;
  const plan=base.recommendLandBases(store,{area:'6-5',routeNodes:option.nodes,scheme:report.scheme,bases:landBases});
  assert.equal(plan.status,'partial');assert(plan.warnings.some(w=>w.includes('未完整同步')));
  assert(plan.bases.every(team=>!team.targets.some(Boolean)));
});

test('6-5 repeating a draft does not reserve its only stock bomber for the other team',()=>{
  const store=setup('6-5',[[47,3,7],...Array(6).fill([48,14,7])]);
  const first=store.info.airbase[0];
  for(const slot of first.api_plane_info)Object.assign(slot,{api_state:0,api_count:0,api_slotid:0});
  store.info.airbase.push({...structuredClone(first),api_rid:2});
  const args={area:'6-5',routeNodes:['M'],scheme:{ships:[]}};
  const {bases}=base.recommendLandBases(store,args);
  const ids=plan=>plan.map(team=>team.slots.map(slot=>slot.itemId));
  assert(ids(bases)[0].includes(1));
  const repeated=base.recommendLandBases(store,{...args,bases}).bases;
  assert.deepEqual(ids(repeated),ids(bases));
  assert(base.validatePlan(store,{...args,bases:repeated}).valid);
});

test('6-5 a split surface assignment scores both waves and keeps manual waves and locks',()=>{
  const store=setup('6-5',[[47,3,7,14],[47,3,7,14],[47,3,7,14],[47,1,0,2],[48,14,7]]);
  const args=lockedStrike(store,'6-5','M');args.routeNodes=['I','M'];
  const fit=targets=>{
    args.bases[0].targets=targets;
    const [team]=base.recommendLandBases(store,args).bases;
    assert.deepEqual(team.targets,targets);assert.deepEqual(team.slots.slice(0,3).map(s=>s.itemId),[1,2,3]);
    return team.slots[3].itemId;
  };
  assert.equal(fit(['I','I']),4);assert.equal(fit(['M','M']),5);
  for(const targets of [['I','M'],['M','I']]){
    store.const.$equips[4].api_raig=2;assert.equal(fit(targets),4);
    store.const.$equips[4].api_raig=1;assert.equal(fit(targets),5);
  }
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
