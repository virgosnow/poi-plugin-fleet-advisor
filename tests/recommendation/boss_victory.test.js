'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {objective,reserveFits,fleetFits,choosePlan}=require('../../src/recommendation/boss_victory');

test('the Boss rank follows the selected map, node and gauge, with S as the default sortie objective',()=>{
  const quest=(code,map,rankMin,extra={})=>({code,goals:[{kind:'bossWin',map,rankMin,...extra}]});
  const selected=[quest('first','7-3','A'),quest('second','7-3','S',{phase:2,node:'P'}),quest('third','6-5','S')];
  assert.equal(objective(selected,'7-3','gauge1','E').rank,'A');
  assert.equal(objective(selected,'7-3','gauge2','P').rank,'S');
  assert.equal(objective(selected,'7-3','gauge2','E').rank,'A');
  assert.equal(objective([],'3-3',undefined,'M').rank,'S');
  assert.equal(objective(selected,'3-3',undefined,'M'),null);
  assert.equal(objective([quest('other','1-2','B')],'1-2',undefined,'E'),null);
});

const candidate=(name,ids,slots,probability=1)=>({name,row:{
  scheme:{fleet:1,ships:ids.map((id,i)=>({id,slots:[slots[i]],ex:-1}))},route:{probability}}});

test('both automatic sonar slots can become distinct surface radars only on a verified submarine-free route',()=>{
  const store=require('../helpers/workbench_fixture')(),{routeEscortLoadout}=require('../../src/recommendation/fitting');
  const {previewForMap}=require('../../src/domain/routes/sortie_profile');
  const inventory=[11,12,13,14,15,16,17,18].map((id,index)=>{
    const category=[1,1,1,1,14,14,12,12][index],m={api_id:id,api_type:[0,0,category,category],
      api_saku:category===12?6:0,api_houm:category===12?4:0,api_houg:2};
    store.const.$equips[id]=m;store.info.equips[id]={api_slotitem_id:id};
    return {id,master:m};
  });
  store.const.$shipTypes[2]={api_equip_type:{1:1,12:1,14:1}};
  const fleet={fleet:1,ships:[{id:2,slots:[11,12,15],ex:-1},{id:3,slots:[13,14,16],ex:-1}]};
  for(const ship of fleet.ships){store.const.$ships[ship.id].api_slot_num=3;store.info.ships[ship.id].api_slot=[-1,-1,-1];}
  const upper=previewForMap('6-5',{paths:[['A','C','D','G','M']]}),lower=previewForMap('6-5',{paths:[['B','F','I','J','M']]});
  const run=(profile,holds=[],stock=inventory)=>routeEscortLoadout(store,fleet,stock,profile,holds);
  const fitted=run(upper);
  assert.deepEqual(fitted.ships.map(s=>s.slots),[[11,12,17],[13,14,18]]);
  assert.deepEqual(run(upper,[{id:2,keep:{2:true}}]).ships[0].slots,[11,12,15]);
  assert.equal(run(upper,[],[]),null);
  assert.deepEqual(run(upper,[],inventory.slice(0,-1)).ships[1].slots,[13,14,16]);
  // The same fleet on an ordinary surface waypoint or an ASW map.
  assert.deepEqual(run(previewForMap('3-3',{target:'A',paths:[['A']]})).ships.map(s=>s.slots),fitted.ships.map(s=>s.slots));
  assert.equal(run(previewForMap('1-5',{target:'A',paths:[['A']]})),null);
  assert.equal(run(lower),null);assert.equal(run({...upper,incomplete:true}),null);
  const mixed=previewForMap('7-4');
  assert.equal(run({...mixed,routePaths:[{nodes:['P']}]}),null);
  assert.deepEqual(fleet.ships.map(s=>s.slots[2]),[15,16]);
});

test('a route escort refit survives a losing pilot and receives the same 4096 departures as the incumbent',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['M']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const fits=Array.from({length:6},(_,i)=>candidate(i===5?'route-escort':'fit'+i,[i+1],[i+1]));
  const seeds=new Map();
  const assess=({report,seed,samples})=>{
    const id=report.scheme.ships[0].id;
    if(!seeds.has(id))seeds.set(id,[]);const calls=seeds.get(id);calls.push(seed);
    const wins=id===6?(calls.length<=8?1:45):30-id;
    return {diagnostics:{journeys:{samples},target:{id:'M',visits:55,sVictories:wins}}};
  };
  const result=choosePlan({}, {},fits,null,{rank:'S',destination:'M'},{assess,batches:64,pilotBatches:8}).questPlan;
  assert.equal(result.name,'route-escort');assert.equal(result.samples,4096);assert.deepEqual(seeds.get(6),seeds.get(1));
});
test('alternatives with the same hulls and a different fleet both survive the reserve',()=>{
  const search=candidate('search',[1,2],[11,12]),duplicate=candidate('duplicate',[1,2],[11,12]);
  const bad=candidate('unavailable',[1,3],[11,13]),next=candidate('alternate',[1,3],[11,14]);
  const refit=candidate('refit',[1,2],[11,15]);
  const reserved=reserveFits([search,duplicate,bad,next,refit].map(c=>c.row),search.row,row=>row!==bad.row);
  assert.deepEqual(reserved.map(f=>f.scheme),[next.row.scheme,refit.row.scheme]);
});

test('current and alternate fleets can try a single change without losing a locked slot or night recon',()=>{
  const store=require('../helpers/workbench_fixture')();
  store.info.fleets[0].api_ship=[1,2];
  for(let id=11;id<=18;id++){
    store.info.equips[id]={api_slotitem_id:id};
    store.const.$equips[id]={api_type:[0,0,10,id===11?50:10]};
  }
  store.info.ships[1].api_slot=[11,12];store.info.ships[2].api_slot=[13,14];
  const ship=(id,slots)=>({id,slots,ex:-1});
  const search={scheme:{fleet:1,ships:[ship(1,[11,15]),ship(2,[13,16])]}};
  const alternate={name:'search-fleet',scheme:{fleet:1,ships:[ship(1,[11,17]),ship(3,[12,18])]}};
  const args={heldSlots:[{id:2,keep:{1:true}}]};
  const fits=[...fleetFits(store,{fleet:1},[],args,search,[alternate],()=>true)];
  assert.deepEqual(fits.find(f=>f.name==='equipped-single-slot').scheme.ships[0].slots,[11,15]);
  assert.deepEqual(fits.find(f=>f.name==='search-fleet-single-slot').scheme.ships[0].slots,[11,15]);
  assert(fits.filter(f=>f.name==='equipped-single-slot').every(f=>f.scheme.ships[1].slots[1]===14));
  assert(fits.every(f=>f.scheme.ships[0].slots[0]===11));
});

test('a close same-hull fit and an alternative fleet advance on equal seeds with the original',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['M']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const fits=[candidate('search',[1],[1]),candidate('first-swap',[1],[2]),candidate('second-swap',[1],[3]),
    candidate('lesser-swap',[1],[4]),candidate('other-fleet',[2],[5]),candidate('another-fleet',[3],[6])];
  const seen=new Map();
  const assess=({report,seed,samples})=>{
    const id=report.scheme.ships[0].slots[0];
    if(!seen.has(id))seen.set(id,[]);
    seen.get(id).push(seed);
    const wins=seen.get(id).length===1?[20,23,22,19,21,18][id-1]:id===3?28:20;
    return {diagnostics:{journeys:{samples},target:{id:'M',visits:60,sVictories:wins}}};
  };
  const progress=[];
  const result=choosePlan({}, {},fits,null,{rank:'S',destination:'M'},{assess,batches:4,pilotBatches:1,onProgress:e=>progress.push(e)});
  assert.equal(result.questPlan.name,'second-swap');
  for(const id of [2,3,5])assert.deepEqual(seen.get(id),seen.get(1));
  assert.equal(seen.get(4).length,1);assert.equal(seen.get(6).length,1);
  assert.equal(result.questPlan.samples,256);
  for(const [stage,total] of [['boss-pilot',6],['boss-final',12]]){
    const readings=progress.filter(p=>p.stage===stage);
    assert.deepEqual(readings.map(p=>p.completed),Array.from({length:total+1},(_,i)=>i));
    assert(readings.every(p=>p.total===total));
  }
});

test('a candidate outside the destination fleet can restore its own gear after slot reordering',()=>{
  const store=require('../helpers/workbench_fixture')(),observed=store.info.ships[1];
  store.const.$ships[1].api_slot_num=4;
  observed.api_slot=[11,12,13,14];observed.api_slot_ex=15;
  for(const [id,category,icon] of [[11,3,3],[12,3,3],[13,10,50],[14,29,29],[15,13,13],
    [16,45,45],[17,45,45],[18,13,13]]){
    store.info.equips[id]={api_slotitem_id:id};
    store.const.$equips[id]={api_type:[0,0,category,icon]};
  }
  const ship={id:1,slots:[11,12,16,17],ex:18};
  const winner={scheme:{fleet:1,ships:[ship,{id:2,slots:[14,-1],ex:-1}]}};
  const fits=keep=>[...fleetFits(store,{fleet:1},[],{heldSlots:[{id:1,keep}]},winner,[],()=>true)]
    .filter(f=>f.name==='search-single-slot').map(f=>f.scheme.ships[0]);
  store.info.fleets[0].api_ship=[2];store.info.fleets[1].api_ship=[1];
  const otherFleet=fits({});
  assert(otherFleet.some(s=>s.slots[2]===13));
  assert(otherFleet.some(s=>s.slots[3]===13&&s.slots[2]===16));
  assert(otherFleet.some(s=>s.ex===15));
  assert(otherFleet.every(s=>!s.slots.includes(14)));
  assert(fits({3:true,ex:true}).every(s=>s.slots[3]===17&&s.ex===18));
  store.info.fleets[1].api_ship=[];assert.deepEqual(fits({}),otherFleet);
  assert.deepEqual(observed.api_slot,[11,12,13,14]);
});

test('A and S may select different loadouts on the same ships, weighted by branch and chance per departure',t=>{
  const paths=[['A','M'],['B','M']],chance={min:0.8,max:0.8,probability:0.8};
  t.mock.method(plans,'fleetPaths',()=>paths);
  t.mock.method(plans,'optionPlanning',()=>({chance}));
  const candidates=[candidate('original',[1],[11],0.8),candidate('one-slot',[1],[12],0.8)];
  const assess=({report,samples})=>{
    const original=report.scheme.ships[0].slots[0]===11;
    return {diagnostics:{branches:paths.map((path,i)=>({path,weight:i?0.25:0.75,journeys:{samples},
      target:{id:'M',visits:60,sVictories:original?8:6,aOrBetter:original?10:i?50:12}}))}};
  };
  const goal=rank=>({rank,destination:'M'});
  const a=choosePlan({}, {},candidates,null,goal('A'),{assess,batches:2}).questPlan;
  assert.equal(a.name,'one-slot');
  assert.equal(a.winRate,(12*0.75+50*0.25)*0.8/64);
  assert.equal(a.arrivalRate,60*0.8/64);assert.equal(a.samples,256);assert.equal(a.wins,undefined);
  assert.equal(choosePlan({}, {},candidates,null,goal('S'),{assess,batches:2}).questPlan.name,'original');
  const uncertain=()=>({diagnostics:{...assess({report:candidates[0].row,samples:64}).diagnostics,branchUncertain:true}});
  assert.equal(choosePlan({}, {},candidates,null,goal('A'),{assess:uncertain,batches:1}),candidates[0].row);
  candidates[0].row.route.probability=1;
  assert.equal(choosePlan({}, {},candidates,null,goal('A'),{assess:()=>assert.fail(),batches:1}),candidates[0].row);
});

test('the scout, radar and fighter share full batch seeds even when one lost the pilot and one enters after it',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['M']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const fits=Array.from({length:6},(_,i)=>candidate('slot'+i,[1],[11+i]));
  const batches=new Map();
  const assess=({report,seed,samples})=>{
    const id=report.scheme.ships[0].slots[0];
    if(!batches.has(id))batches.set(id,[]);
    const calls=batches.get(id);calls.push(seed);
    const wins=id===15?(calls.length===1?1:50):id===16?20:id;
    return {diagnostics:{journeys:{samples},target:{id:'M',visits:55,sVictories:wins}}};
  };
  const result=choosePlan({}, {},fits.slice(0,5),null,{rank:'S',destination:'M'},{assess,batches:64,pilotBatches:1,
    slotGroups:function*(anchor){yield [anchor,fits[4],fits[5]];}}).questPlan;
  assert.equal(result.name,'slot4');assert.equal(result.samples,4096);
  for(const id of [14,15,16])assert.deepEqual(batches.get(id),batches.get(11));
  assert.equal(batches.get(15).length,64);
  assert.equal(result.comparisons.filter(c=>c.name==='slot4').length,1);
});

test('B143 scores every shortlisted outfit with both dispatches on matching departures and preserves locked or unreachable targets',t=>{
  const land=require('../../src/recommendation/land_base');
  t.mock.method(plans,'fleetPaths',()=>[['C','D','G','M']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  let canReach=true;
  t.mock.method(land,'validatePlan',(_store,{bases})=>({valid:canReach||bases[1].targets[0]==='C'}));
  const bases=[{rid:1,mode:1,targets:['M','M']},{rid:2,mode:1,targets:['C','D']},{rid:3,mode:2,targets:[]}];
  const goal={code:'B143',rank:'S',destination:'M'},seeds=new Map();
  const fits=Array.from({length:5},(_,i)=>candidate('fit'+i,[i+1],[i+1]));
  const assess=({landBases,seed,report,samples})=>{
    const id=report.scheme.ships[0].id,focus=landBases[1].targets[0]==='M',k=id+':'+focus;
    if(!seeds.has(k))seeds.set(k,[]);
    seeds.get(k).push(seed);
    return {diagnostics:{journeys:{samples},target:{id:'M',visits:focus?30:55,sVictories:focus?10+id:3}}};
  };
  const run=b=>choosePlan({}, {},fits,b,goal,{assess,batches:64,pilotBatches:8}).questPlan;
  const best=run(bases);
  assert.equal(best.name,'fit4');assert.equal(best.wins,15*64);assert.equal(best.samples,4096);
  assert.deepEqual(best.proposal.bases.map(b=>b.targets),[['M','M'],['M','M'],[]]);
  assert.deepEqual(bases[1].targets,['C','D']);
  assert.equal(best.comparisons.length,8);
  assert(best.comparisons.every(c=>c.ships[0].slots[0]===c.hulls[0]));
  for(const c of best.comparisons)assert.deepEqual(seeds.get(c.hulls[0]+':'+(c.targets[1][0]==='M')),seeds.get('5:true'));
  assert.equal(seeds.get('5:true').length,64);
  const locked=run(bases.map(b=>({...b,targetsLocked:true})));
  assert.deepEqual(locked.proposal.bases[1].targets,['C','D']);
  canReach=false;assert.deepEqual(run(bases).proposal.bases[1].targets,['C','D']);
});
