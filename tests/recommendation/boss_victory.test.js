'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const plans=require('../../src/domain/routes/route_plans');
const {objective,reserveFits,fleetFits,choosePlan}=require('../../src/recommendation/boss_victory');

test('route support is prepared in one pass before pilots without mixing proposals across routes',()=>{
  const {finishRoutes}=require('../../src/recommendation/boss_victory');
  function* route(id){
    const allocation=yield {kind:'base-plans',args:{area:'6-5'},input:id};
    const [result]=yield {kind:'boss-pilot',inputs:[{allocation}],items:[[0,1]],args:{area:'6-5'}};
    return result;
  }
  function* skipped(){return 'skipped';}
  const routes=finishRoutes([route('first'),skipped(),route('last')]);
  assert.deepEqual(routes.next().value.items,['first','last']);
  const pilot=routes.next(['F','J']).value;
  assert.equal(pilot.kind,'boss-pilot');
  assert.deepEqual(pilot.inputs.map(input=>input.allocation),['F','J']);
  assert.deepEqual(routes.next([1,2]).value,[1,'skipped',2]);
});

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

test('weak S plans compare a different escort pair on matched seeds and protect arrival',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['H','P']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  const run=(visits,wins=18)=>{
    const base=candidate('search',[1,2],[11,12]),pair=candidate('escort-pair',[3,4],[13,14]);
    const seeds=[[],[]];
    const result=choosePlan({}, {},[base],null,{rank:'S',destination:'P'},{
      batches:16,roleFits:row=>{assert.equal(row,base.row);return [pair];},
      assess:({report,seed,samples})=>{
        const changed=report.scheme.ships[0].id===3;
        seeds[Number(changed)].push(seed);
        return {diagnostics:{journeys:{samples},target:{id:'P',visits:changed?visits:50,sVictories:changed?30:wins}}};
      }});
    assert.deepEqual(seeds[1],wins<25?seeds[0]:[]);
    return result.questPlan.name;
  };
  assert.equal(run(51),'escort-pair');
  assert.equal(run(49),'search');
  assert.equal(run(51,25),'search');
});

test('night support challenges the equipped quest winner on matched seeds, never a worse arrival or timeout',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['H','J','P']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  const run=(visits,timeout=false,night=2)=>{
    const rows=['search','equipped','night-flare-1'].map((name,i)=>candidate(name,[1],[11+i]));
    for(const {row} of rows)row.profile={counts:{night:{maximum:night}}};
    const seeds=[[],[],[]];
    const result=choosePlan({}, {},rows.slice(0,2),null,{rank:'S',destination:'P',code:'Bq13'},{
      batches:16,nightFits:best=>{assert.equal(best.name,'equipped');return [rows[2]];},
      assess:({report,seed,samples})=>{
        const i=report.scheme.ships[0].slots[0]-11;seeds[i].push(seed);
        return {refinementTimedOut:i===2&&timeout,diagnostics:{journeys:{samples},
          target:{id:'P',visits:i===2?visits:50,sVictories:38+2*i}}};
      }});
    assert.deepEqual(seeds[2],night?seeds[1]:[]);
    return result.questPlan.name;
  };
  assert.equal(run(52),'night-flare-1');
  assert.equal(run(49),'equipped');
  assert.equal(run(52,true),'equipped');
  assert.equal(run(52,false,0),'equipped');
});

test('5-5 retains one executable salvo outfit behind a higher ranked fleet',()=>{
  const rows=[1,2,3,4].map(id=>candidate('search',[id],[11]).row);
  rows[0].route.area='5-5';
  for(const [i,r] of rows.entries())r.scores={specialAttack:{bonus:i*300}};
  const select=()=>reserveFits(rows,rows[0],r=>r!==rows[3]).map(f=>f.scheme.ships[0].id);
  assert.deepEqual(select(),[2,3]);
  rows[0].route.area='5-4';assert.deepEqual(select(),[2]);
});

test('P-node carrier armor replaces only unlocked ordinary guns using distinct allowed bulges',()=>{
  const {carrierBulges}=require('../../src/recommendation/loadout/auxiliary_refinement');
  const store=require('../helpers/workbench_fixture')();store.const.$exslotEquips=[28];
  const scheme={fleet:1,ships:[1,2,3,4,5,6].map(id=>({id,slots:[-1,-1],ex:100+id}))};
  for(const {id,ex} of scheme.ships){
    store.info.ships[id].api_slot_ex=id===3?0:-1;
    store.const.$ships[id].api_stype=id===6?9:id===5?11:18;
    store.const.$equipShip[id]={api_equip_type:{28:null}};
    store.info.equips[ex]={api_id:ex,api_slotitem_id:ex};
    store.const.$equips[ex]={api_name:id===4?'12cm30連装噴進砲改二':'機銃',api_type:[0,0,21]};
  }
  const stock=[201,202,203].map(id=>{
    store.info.equips[id]={api_id:id,api_slotitem_id:id};
    const master=store.const.$equips[id]={api_type:[0,0,28],api_souk:9};
    return {id,master};
  });
  const held=[null,{id:2,keep:{ex:true}}];
  assert.deepEqual(carrierBulges(store,scheme,stock,held).ships.map(e=>e.ex),[201,102,103,104,202,106]);
  assert.equal(carrierBulges(store,scheme,[],held),null);
  assert.deepEqual(scheme.ships.map(e=>e.ex),[101,102,103,104,105,106]);
});

test('all routes finish each Boss stage together and receive only their own matches in the original order',()=>{
  const {finishRoutes,runVictoryBatch}=require('../../src/recommendation/boss_victory');
  function* route(id,stages){
    const option={key:id},goal={destination:id,rank:id==='X'?'A':'S'},result=[];
    for(const kind of stages){
      const inputs=[1,2].map(slot=>({report:{slot},basis:{paths:[[id]],probability:1}}));
      const readings=yield {kind,option,goal,inputs,items:[[0,10],[0,11],[1,9]]};
      result.push(readings.map(r=>r?.wins));
    }
    return result;
  }
  const steps=finishRoutes([route('X',['boss-final','boss-dispatch']),route('Y',['boss-pilot','boss-final','boss-aircraft','boss-dispatch']),
    route('Z',[]),route('W',['boss-pilot','boss-final'])]);
  const assess=({report,seed,option,samples})=>({diagnostics:{journeys:{samples},
    target:{id:option.key,visits:64,aOrBetter:seed+report.slot,sVictories:seed-report.slot}}});
  let current=steps.next();
  for(const [stage,total] of [['boss-pilot',6],['boss-final',9],['boss-aircraft',3],['boss-dispatch',6]]){
    assert.equal(current.value.kind,stage);
    assert.equal(current.value.items.length,total);
    current=steps.next(runVictoryBatch({},current.value,assess));
  }
  assert(current.done);
  const a=[11,12,11],s=[9,10,7];
  assert.deepEqual(current.value,[[a,a],[s,s,s,s],[],[s,s]]);
});

test('observation alternatives compare the winning fleet with matching complete seeds and dispatch',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['M']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const base=candidate('search',[1],[1]),alternatives=[candidate('observation-bomber-large',[1],[2]),candidate('observation-recon',[1],[3])];
  const seen=new Map();
  const assess=({report,seed,samples})=>{
    const id=report.scheme.ships[0].slots[0];if(!seen.has(id))seen.set(id,[]);seen.get(id).push(seed);
    return {diagnostics:{journeys:{samples},target:{id:'M',visits:55,sVictories:[0,25,35,30][id]}}};
  };
  const result=choosePlan({}, {},[base],null,{rank:'S',destination:'M'}, {assess,batches:4,
    aircraftGroups:()=>[{shipId:1,candidates:alternatives}]}).questPlan;
  assert.equal(result.name,'observation-bomber-large');assert.equal(result.samples,256);
  assert.deepEqual(seen.get(2),seen.get(1));assert.deepEqual(seen.get(3),seen.get(1));
  assert(result.comparisons.some(c=>c.name==='observation-recon'));
  seen.clear();
  const safer=choosePlan({}, {},[base],null,{rank:'S',destination:'M'}, {batches:4,
    assess:({report,seed,samples})=>{
      const id=report.scheme.ships[0].slots[0];if(!seen.has(id))seen.set(id,[]);seen.get(id).push(seed);
      return {diagnostics:{journeys:{samples},target:{id:'M',visits:55,sVictories:[0,25,28,40][id]}}};
    },aircraftGroups:()=>[{shipId:1,candidates:alternatives}]}).questPlan;
  assert.equal(safer.name,'observation-recon');assert.deepEqual(seen.get(3),seen.get(1));
});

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
test('a ground and surface refit survives a losing pilot and gets the same full simulation',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['M']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const fits=Array.from({length:6},(_,i)=>candidate(i===5?'ground-surface-balance':'fit'+i,[i+1],[i+1]));
  const seeds=new Map();
  const assess=({report,seed,samples})=>{
    const id=report.scheme.ships[0].id;
    if(!seeds.has(id))seeds.set(id,[]);const calls=seeds.get(id);calls.push(seed);
    return {diagnostics:{journeys:{samples},target:{id:'M',visits:55,sVictories:id===6?(calls.length<=8?1:45):30-id}}};
  };
  const result=choosePlan({}, {},fits,null,{rank:'S',destination:'M'},{assess,batches:64,pilotBatches:8}).questPlan;
  assert.equal(result.name,'ground-surface-balance');assert.equal(result.samples,4096);assert.deepEqual(seeds.get(6),seeds.get(1));
});
test('a balloon fit gets a full paired comparison even after a weak pilot',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['M']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const fits=Array.from({length:6},(_,i)=>candidate(i===5?'balloon':'fit'+i,[i+1],[i+1]));
  const seeds=new Map();
  const assess=({report,seed,samples})=>{
    const id=report.scheme.ships[0].id;
    if(!seeds.has(id))seeds.set(id,[]);const calls=seeds.get(id);calls.push(seed);
    return {diagnostics:{journeys:{samples},target:{id:'M',visits:55,sVictories:id===6?(calls.length<=8?1:45):30-id}}};
  };
  const result=choosePlan({}, {},fits,null,{rank:'S',destination:'M'},{assess,batches:64,pilotBatches:8}).questPlan;
  assert.equal(result.name,'balloon');assert.equal(result.samples,4096);assert.deepEqual(seeds.get(6),seeds.get(1));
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

test('A and S use the same weighted score even when only total path chance is known',t=>{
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
  assert.equal(a.name,'original');
  assert.equal(a.winRate,10*0.8/64);
  assert.equal(a.progress.s,8*0.8/64);
  assert.equal(a.comparisons[1].winRate,(12*0.75+50*0.25)*0.8/64);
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

test('boss comparison scores each outfit with both dispatches on matching departures and preserves locked or unreachable targets',t=>{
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
    if(seed!==undefined)seeds.get(k).push(seed);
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

test('Boss finalist keeps the refilled existing squadron when the complete matched scores tie',t=>{
  const land=require('../../src/recommendation/land_base'),setup=require('../helpers/land_base_economy_fixture');
  t.mock.method(land,'existingAircraftCandidates',()=>[]);
  const {store,bases}=setup(),fit=candidate('search',[1],[101]);fit.row.route.area='6-4';
  t.mock.method(plans,'fleetPaths',()=>[['B','N']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',()=>({bases,warnings:['第 2 航空队换装后需完成转场和补给']}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  t.mock.method(land,'improveSurfacePatrols',(_store,{bases})=>bases);
  t.mock.method(land,'prioritizeTargets',()=>({changed:false}));
  const seen=new Map(),assess=({landBases,seed,samples})=>{
    const team=landBases.find(b=>b.targets?.length),rid=team.rid;
    if(seed!==undefined){if(!seen.has(rid))seen.set(rid,[]);seen.get(rid).push(seed);}
    return {status:'estimated',diagnostics:{journeys:{samples},nodes:[],
      target:{id:'N',visits:55,sVictories:36}}};
  };
  const result=choosePlan(store,{key:'test'},[fit],bases,{rank:'S',destination:'N'},
    {assess,batches:32,dispatchReviewBatches:32}).questPlan;
  assert.equal(result.proposal.bases.find(b=>b.targets.length).rid,1);
  assert(result.proposal.bases[0].slots.every(slot=>slot.assumeResupply));
  assert(result.proposal.warnings.some(s=>s.includes('补满后比较')));
  assert.deepEqual(seen.get(1),seen.get(2));
  assert.deepEqual(store.info.airbase[0].api_plane_info.map(s=>s.api_count),[11,11,10,12]);
});
test('a split-wave initial proposal also compares the refilled original team at the concentrated Boss',t=>{
  const land=require('../../src/recommendation/land_base'),setup=require('../helpers/land_base_economy_fixture');
  t.mock.method(land,'existingAircraftCandidates',()=>[]);
  const {store,bases}=setup(),fit=candidate('search',[1],[101]);fit.row.route.area='6-4';
  bases[1].targets=['C','N'];
  t.mock.method(plans,'fleetPaths',()=>[['B','C','N']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',()=>({bases,warnings:[]}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  t.mock.method(land,'improveSurfacePatrols',(_store,{bases})=>bases);
  t.mock.method(land,'prioritizeTargets',()=>({changed:false}));
  const seen=new Map(),assess=({landBases,seed,samples})=>{
    const team=landBases.find(b=>b.targets?.length),key=team.rid+':'+team.targets.join('');
    if(seed!==undefined){if(!seen.has(key))seen.set(key,[]);seen.get(key).push(seed);}
    return {status:'estimated',diagnostics:{journeys:{samples},nodes:[],target:{id:'N',visits:55,
      sVictories:team.targets.join('')==='NN'?(team.rid===1?35:36):3}}};
  };
  const result=choosePlan(store,{key:'test'},[fit],bases,{rank:'S',destination:'N'},
    {assess,batches:32,dispatchReviewBatches:32}).questPlan;
  assert.equal(result.proposal.bases.find(b=>b.targets.length).rid,2);
  assert.deepEqual(result.proposal.bases[1].targets,['N','N']);
  assert.deepEqual(seen.get('1:NN'),seen.get('2:NN'));assert.equal(seen.get('1:NN').length,32);
});

test('Boss comparison includes the refilled existing team after multiple cross-team exchanges',t=>{
  const land=require('../../src/recommendation/land_base'),setup=require('../helpers/land_base_economy_fixture');
  const {store,bases}=setup(),fit=candidate('search',[1],[101]);fit.row.route.area='6-4';
  for(const id of [1,2,3,4,5,6,7,8]){
    const master=1000+id;store.info.equips[id].api_slotitem_id=master;
    store.const.$equips[master]={api_id:master,api_name:'陆攻',api_type:[0,0,47,47],api_distance:8,
      api_tyku:3,api_houk:0,api_raig:id<=4?1:20,api_baku:id<=4?1:20,api_tais:0};
  }
  t.mock.method(plans,'fleetPaths',()=>[['B','C','N']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',()=>({bases,warnings:[]}));
  t.mock.method(land,'improveSurfacePatrols',(_store,{bases})=>bases);
  t.mock.method(land,'prioritizeTargets',()=>({changed:false}));
  const seen=new Map(),assess=({landBases,seed,samples})=>{
    const team=landBases.find(b=>b.targets?.length),moved=team.rid===1?team.slots.filter(s=>s.itemId>=5).length:0;
    const key=team.rid+':'+team.slots.map(s=>s.itemId).join(',');
    if(seed!==undefined){if(!seen.has(key))seen.set(key,[]);seen.get(key).push(seed);}
    return {status:'estimated',diagnostics:{journeys:{samples},nodes:[],target:{id:'N',visits:55,
      sVictories:team.rid===1&&moved>=2?40:team.rid===2?36:30}}};
  };
  const result=choosePlan(store,{key:'test'},[fit],bases,{rank:'S',destination:'N'},
    {assess,batches:32,dispatchReviewBatches:32}).questPlan;
  assert(result.proposal.bases[0].slots.filter(slot=>slot.itemId>=5).length>=2);
  const chosen='1:'+result.proposal.bases[0].slots.map(s=>s.itemId).join(',');
  assert.deepEqual(seen.get(chosen),seen.get('2:11,12,13,14'));assert.equal(seen.get(chosen).length,32);
});

test('a single unlocked squadron compares concentrating on route threats against the boss on matched scenarios',t=>{
  const land=require('../../src/recommendation/land_base');
  t.mock.method(plans,'fleetPaths',()=>[['C','D','M']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  const bases=[{rid:1,mode:1,targets:['C','M']}],fit=candidate('search',[1],[11]);
  const seen=new Map();
  const assess=({landBases,seed,samples})=>{
    const targets=landBases[0].targets.join('>');
    if(seed!==undefined){if(!seen.has(targets))seen.set(targets,[]);seen.get(targets).push(seed);}
    return {diagnostics:{journeys:{samples},nodes:[{id:'C',visits:64,severe:10},{id:'D',visits:50,severe:20}],
      target:{id:'M',visits:50,aOrBetter:targets==='D>D'?30:22,sVictories:targets==='M>M'?20:4}}};
  };
  const result=choosePlan({}, {},[fit],bases,{rank:'A',destination:'M'},{assess,batches:2}).questPlan;
  assert.deepEqual(result.proposal.bases[0].targets,['M','M']);
  assert.equal(result.winRate,22/64);
  assert.deepEqual(seen.get('D>D'),seen.get('C>M'));assert.deepEqual(bases[0].targets,['C','M']);
  const locked=choosePlan({}, {},[fit],[{...bases[0],targetsLocked:true}],{rank:'A',destination:'M'},{assess,batches:2}).questPlan;
  assert.deepEqual(locked.proposal.bases[0].targets,['C','M']);
});

test('close dispatches on the winning fleet get a longer paired comparison, and failed reviews retain the original result',t=>{
  const land=require('../../src/recommendation/land_base');
  t.mock.method(plans,'fleetPaths',()=>[['C','M']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  const fit=candidate('search',[1],[11]),bases=[{rid:1,mode:1,targets:['C','M']}],seen=new Map();let failReview=false;
  const assess=({landBases,seed,samples})=>{
    const target=landBases[0].targets.join('>');
    if(seed===undefined)return {diagnostics:{journeys:{samples},target:{id:'M',visits:50,aOrBetter:20,sVictories:10}}};
    if(!seen.has(target))seen.set(target,[]);const calls=seen.get(target);calls.push(seed);
    if(failReview&&target==='C>M'&&calls.length>32)return {};
    const wins=target==='C>M'?(calls.length<=32?19:30):20;
    return {diagnostics:{journeys:{samples},target:{id:'M',visits:50,aOrBetter:wins,sVictories:wins}}};
  };
  const run=()=>choosePlan({}, {},[fit],bases,{rank:'A',destination:'M'},
    {assess,batches:32,dispatchReviewBatches:48}).questPlan;
  const result=run();assert.deepEqual(result.proposal.bases[0].targets,['C','M']);
  assert.equal(result.samples,3072);assert.deepEqual(seen.get('C>M'),seen.get('M>M'));
  assert(result.comparisons.every(c=>c.samples===3072));
  seen.clear();failReview=true;const fallback=run();
  assert.deepEqual(fallback.proposal.bases[0].targets,['M','M']);assert.equal(fallback.samples,2048);
  assert(fallback.comparisons.every(c=>c.samples===2048));
  seen.clear();const locked=choosePlan({}, {},[fit],[{...bases[0],targetsLocked:true}],{rank:'A',destination:'M'},
    {assess,batches:32,dispatchReviewBatches:48}).questPlan;
  assert.deepEqual(locked.proposal.bases[0].targets,['C','M']);assert.equal(locked.samples,2048);
});

test('6-5 keeps all guide paths, protects locks and adds dispatches only for observed hazards',t=>{
  const land=require('../../src/recommendation/land_base');
  t.mock.method(plans,'fleetPaths',(_route,option)=>option.paths);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  t.mock.method(land,'prioritizeTargets',()=>({changed:false}));
  let unreachable=null;
  t.mock.method(land,'validatePlan',(_store,{bases})=>({valid:!bases.some(b=>b.targets.includes(unreachable))}));
  const options=plans.recommendedOptions('6-5').filter(o=>!o.fallback);
  const fit=candidate('search',[1],[11]);fit.row.route.area='6-5';
  const run=(option,nodes=[],lock=false)=>{
    const bases=[{rid:1,mode:1,targets:['M','M']},{rid:2,mode:1,targets:lock?['F','F']:['M','M'],targetsLocked:lock},
      {rid:3,mode:2,targets:[]}];
    const assess=({samples})=>({diagnostics:{journeys:{samples},nodes,target:{id:'M',visits:50,sVictories:10}}});
    const plan=choosePlan({},option,[fit],bases,{rank:'S',destination:'M'},{assess,batches:1}).questPlan;
    const assignments=plan.comparisons.map(c=>c.targets||plan.proposal.bases.map(b=>b.targets));
    assert(assignments.every(targets=>!targets[2].length));
    return assignments.map(targets=>targets.slice(0,2).map(pair=>pair.join('')).join('+'));
  };
  assert.deepEqual(options.map(o=>run(o)),[['MM+MM','MM+FI'],['MM+MM','MM+II'],
    ['MM+MM','MM+DD','MM+CC'],['MM+MM','MM+CC','MM+GG'],['MM+MM','MM+CC','MM+GG']]);
  assert.deepEqual(run(options[1],[{id:'B',severe:6,visits:64}]),['MM+MM','MM+II']);
  assert.deepEqual(run(options[1],[{id:'B',severe:12,visits:64}]),['MM+MM','MM+II','MM+BB']);
  assert.deepEqual(run(options[0],[],true),['MM+FF']);
  unreachable='F';assert.deepEqual(run(options[0]),['MM+MM']);
  assert.deepEqual(run({...options[1],paths:[['C','M']]}),['MM+MM']);
});

test('only two close nonzero dispatches extend to 4096 with paired seeds, including low-rate ties',t=>{
  const land=require('../../src/recommendation/land_base');
  t.mock.method(plans,'fleetPaths',()=>[['C','D','M']]);t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  const fit=candidate('search',[1],[11]),bases=[{rid:1,mode:1,targets:['C','M']}];
  function run(counts){
    const seen=new Map();
    const assess=({samples,landBases,seed})=>{
      const key=landBases[0].targets.join('');
      if(!seen.has(key))seen.set(key,[]);
      const seeds=seen.get(key);if(seed!==undefined)seeds.push(seed);
      return {diagnostics:{journeys:{samples},nodes:[{id:'C',visits:60,severe:10},{id:'D',visits:55,severe:8}],
        target:{id:'M',visits:40,sVictories:seeds.length<=(counts[key]||0)?1:0}}};
    };
    const plan=choosePlan({}, {},[fit],bases,{rank:'S',destination:'M'},{assess,batches:32}).questPlan;
    const extended=plan.comparisons.filter(c=>c.samples===4096);
    if(extended.length)assert.deepEqual(seen.get('CM'),seen.get('MM'));
    return extended.length;
  }
  assert.equal(run({}),0);
  assert.equal(run({CM:16,MM:3}),0);
  assert.equal(run({CM:16,MM:16,CC:16,DD:16}),2);
});

test('final reserve includes candidates with distinct ASW and ground capabilities',()=>{
  const base=candidate('base',[1],[1]).row,asw=candidate('asw',[2],[2]).row,ground=candidate('ground',[3],[3]).row;
  base.scores={openingAswCount:1,groundAttack:{bonus:10}};
  asw.scores={openingAswCount:3,groundAttack:{bonus:5}};
  ground.scores={openingAswCount:1,groundAttack:{bonus:50}};
  const result=reserveFits([base,asw,ground],base,()=>true);
  assert(result.some(row=>row.scheme===asw.scheme));assert(result.some(row=>row.scheme===ground.scheme));
});

test('only confirmed submarine-free routes can skip the extra ASW reservation',()=>{
  const rows=[1,2,3].map(id=>candidate('base',[id],[id]).row);
  rows[2].scores={openingAswCount:3};
  const select=(status,mixedAsw,asw)=>reserveFits(rows,rows[0],()=>true,
    {status,counts:{asw:{maximum:asw},mixedAsw:{maximum:mixedAsw}}}).map(f=>f.name);
  assert.deepEqual(select('known',0,0),['search-fleet']);
  for(const args of [['known',1,0],['known',0,1],['possible',0,0],['known',undefined,0]])
    assert.deepEqual(select(...args),['search-fleet','search-asw']);
});

test('a cut-in alternative outside the leading fleets gets one combat comparison',()=>{
  const rows=[1,2,3,4].map(id=>candidate('base',[id],[id]).row);
  rows.forEach((row,i)=>{row.scores={antiAirDefense:{value:[0,0,15,25][i]}};});
  const alternative=()=>reserveFits(rows,rows[0],row=>row!==rows[3]).filter(f=>f.name==='search-aa');
  assert.deepEqual(alternative().map(f=>f.scheme),[rows[2].scheme]);
  rows[0].scores.antiAirDefense.value=10;
  assert.deepEqual(alternative().map(f=>f.scheme),[rows[2].scheme]);
  rows[0].scores.antiAirDefense.value=15;
  assert.deepEqual(alternative(),[]);
});

test('the workbench keeps the winning fleet and scored base targets together',async()=>{
  const {createRouteCombatAssessor}=require('../../src/application/route_combat_assessments');
  const scheme={fleet:1,ships:[{id:1}]},proposal={bases:[{mode:1,targets:['D','D']}],warnings:[]};
  const checked={valid:true,scheme,route:{area:'6-4'}},option={key:'route',row:{scheme,questPlan:{proposal}},chance:{min:1}};
  let ready;
  const assess=createRouteCombatAssessor({merge:()=>scheme.ships,inspect:()=>checked,assess:({landBases})=>{
    assert.deepEqual(landBases,proposal.bases);return {status:'estimated',uncertain:false};}});
  await assess({store:{},slots:[],settings:{},options:[option],landBases:()=>assert.fail('replaced scored bases'),
    selectLandBaseCombat:()=>assert.fail('reranked scored bases'),refineLandBaseEquipment:()=>assert.fail('overwrote scored aircraft'),
    onPrepared:(_option,value)=>{ready=value;}});
  assert.deepEqual(ready?.report?.scheme,scheme);assert.deepEqual(ready?.combat?.landBaseProposal,proposal);
});

test('5-6 Z compares flagship kills until clear and S for explicit quests',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['Z']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const run=(encounterStage,code=null,rank='S')=>{
    const fits=['arrival','damage','kill','s'].map((name,i)=>candidate(name,[i+1],[11+i]));
    for(const {row} of fits)Object.assign(row.route,{area:'5-6',phase:'gauge3',encounterStage});
    const assess=({report,samples})=>{
      const id=report.scheme.ships[0].id;
      const [visits,flagshipDamage,flagshipSunk,aOrBetter]=[[64,.3,0,40],[52,.6,1,35],[20,.9,5,20],[12,.7,3,12]][id-1];
      return {diagnostics:{journeys:{samples},target:{id:'Z',visits,flagshipDamage,flagshipSunk,aOrBetter,sVictories:code&&id===4?2:0}}};
    };
    return choosePlan({}, {},fits,null,{code,rank,destination:'Z'},{assess,batches:4}).questPlan;
  };
  const before=run('before'),final=run('final');
  assert.equal(before.name,'kill');assert.equal(before.progress.damage,20*.9/64);
  assert.equal(before.progress.mode,'kill');
  const {mode}=require('../../src/recommendation/boss_progress');
  assert.equal(mode({area:'5-6',phase:'gauge2',encounterStage:'before'},{destination:'N',rank:'S'}),'kill');
  assert.equal(mode({area:'5-6',phase:'gauge1',encounterStage:'before'},{destination:'G',rank:'S'}),'transport');
  assert.equal(final.name,'kill');assert.equal(final.progress.kills,5/64);assert.equal(final.winRate,0);
  assert.equal(run('after').name,'arrival','after clearing the gauge, equal S rates favor safer arrivals');
  assert.equal(run('before','task').name,'arrival');
  assert.equal(run('final','task','A').name,'arrival');
});

test('6-4 pilot screens equivalent dispatches, then restores every one for the winning fleet',t=>{
  const land=require('../../src/recommendation/land_base');
  t.mock.method(plans,'fleetPaths',()=>[['N']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  t.mock.method(land,'improveSurfacePatrols',(_store,{bases})=>bases);
  t.mock.method(land,'prioritizeTargets',()=>({changed:false}));
  const variant=id=>[{rid:1,mode:1,targets:['N','N'],slots:[{planned:true,id}]}];
  t.mock.method(land,'existingAircraftCandidates',()=>Array.from({length:14},(_,i)=>variant(i+1)));
  const fits=Array.from({length:6},(_,i)=>candidate('fit'+i,[i+1],[11+i]));
  for(const f of fits)f.row.route.area='6-4';
  const seen=new Map();
  const assess=({report,landBases,samples,seed})=>{
    const ship=report.scheme.ships[0].id,plane=landBases[0].slots[0].id,key=ship+'-'+plane;
    if(seed!==undefined)seen.set(key,[...(seen.get(key)||[]),seed]);
    const wins=ship===6&&plane===1?60:ship*4+plane;
    return {diagnostics:{journeys:{samples},target:{id:'N',visits:61,sVictories:wins}}};
  };
  const result=choosePlan({}, {},fits,variant(0),{rank:'S',destination:'N'},
    {assess,batches:16,pilotBatches:4,dispatchReviewBatches:16}).questPlan;
  assert.equal(result.name,'fit5');assert.equal(result.proposal.bases[0].slots[0].id,1);
  assert.equal(result.samples,1024);assert.equal(seen.get('6-1').length,16);
  assert.equal(seen.get('1-1').length,4);
  assert.equal(seen.get('4-0').length,4,'trailing dispatch stays at pilot size on losing fit');
  assert.equal(seen.get('4-13').length,16,'near leader keeps the full matched trial');
  // A nonfinalist only crosses the original and the two best variants.
  assert.deepEqual([...seen.keys()].filter(key=>key.startsWith('2-')).sort(),['2-0','2-13','2-14']);
  for(let i=0;i<15;i++)assert.deepEqual(seen.get('6-'+i),seen.get('6-0'));
  seen.clear();
  choosePlan({}, {},fits,variant(0),{rank:'S',destination:'N',code:'B170'},
    {assess,batches:16,pilotBatches:4,dispatchReviewBatches:16});
  assert.equal(seen.size,fits.length*15,'quest-specific plans retain the full field');
});

test('6-4 checks every target on different hulls and reviews deferred aircraft on the actual winning fit',t=>{
  const land=require('../../src/recommendation/land_base');
  const store=require('../helpers/workbench_fixture')();
  t.mock.method(plans,'fleetPaths',()=>[['C','N']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  t.mock.method(land,'recommendLandBases',(_store,{bases})=>({bases,warnings:[]}));
  t.mock.method(land,'validatePlan',()=>({valid:true}));
  t.mock.method(land,'improveSurfacePatrols',(_store,{bases})=>bases);
  const variant=(id,targets=['N','N'])=>[{rid:1,mode:1,targets,slots:[{planned:true,id}]}];
  t.mock.method(land,'prioritizeTargets',()=>({changed:true,bases:variant(20,['C','N'])}));
  t.mock.method(land,'existingAircraftCandidates',()=>Array.from({length:18},(_,i)=>variant(i+1)));
  const fits=[1,1,2,2,3,3].map((id,i)=>candidate('fit'+i,[id],[i+1]));
  for(const f of fits)f.row.route.area='6-4';
  const seen=new Map();
  let interrupted=false;
  const assess=({report,landBases,samples,seed})=>{
    const fit=report.scheme.ships[0].slots[0],plane=landBases[0].slots[0].id;
    const key=fit+'-'+plane;
    if(seed!==undefined)seen.set(key,[...(seen.get(key)||[]),seed]);
    const wins=plane===20?(fit===6?55:1):fit===6&&plane===2?59:fit*4+plane;
    return {refinementTimedOut:interrupted&&fit===6&&plane===3,
      diagnostics:{journeys:{samples},target:{id:'N',visits:60,sVictories:wins}}};
  };
  const run=(bases,code)=>choosePlan(store,{},fits,bases,{rank:'S',destination:'N',code},
    {assess,batches:32,pilotBatches:8,dispatchReviewBatches:32,orderFits:()=>[]}).questPlan;
  const result=run(variant(0));
  assert.equal(result.name,'fit5');
  assert.equal(result.proposal.bases[0].slots[0].id,2);
  assert.equal(seen.get('3-20').length,4,'a second hull still sees the split target');
  assert(!seen.has('2-20'),'distant alternative on another outfit of the original hull');
  assert.equal(seen.get('6-2').length,32);
  assert.deepEqual(seen.get('6-20'),seen.get('6-2'),'deferred target and refit both use complete paired seeds');
  assert.equal(new Set(seen.get('6-2')).size,32);
  assert.equal(seen.get('6-1').length,4,'a weaker plane is only screened');
  assert(result.comparisons.every(p=>p.samples===2048));
  for(const lock of ['targetsLocked','modeLocked','slot','quest']){
    seen.clear();
    const input=variant(0);
    if(lock==='slot')input[0].slots[0].locked=true;
    else if(lock!=='quest')input[0][lock]=true;
    run(input,lock==='quest'?'B170':undefined);
    assert(seen.get('2-20').length>=8,lock);
  }
  seen.clear();
  interrupted=true;
  const fallback=run(variant(0));
  assert.equal(seen.get('6-1').length,32,'a partial review cannot prune the rest of the field');
  assert.equal(fallback.proposal.bases[0].slots[0].id,2);
});

test('a narrow night CI S decision reuses the pilot prefix and extends only matched seeds',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['Z']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const fits=['armor-salvo','salvo-ci'].map((name,i)=>candidate(name,[i+1],[11+i]));
  for(const {row} of fits)Object.assign(row.route,{area:'5-6',phase:'gauge3',encounterStage:'final'});
  const seen=[[],[]];
  const assess=({report,seed,samples})=>{
    const i=report.scheme.ships[0].id-1,n=seen[i].push(seed);
    const flagshipSunk=Number(i===0?n===1:n>32&&n<=34);
    return {diagnostics:{journeys:{samples},target:{id:'Z',visits:40,flagshipDamage:.5,flagshipSunk,aOrBetter:4,sVictories:flagshipSunk}}};
  };
  const {questPlan:p}=choosePlan({}, {},fits,null,{rank:'S',destination:'Z'},{assess,batches:32,pilotBatches:8});
  assert.equal(p.name,'salvo-ci');
  assert.equal(p.progress.kills,2/4096);
  assert.equal(new Set(seen[0]).size,64);
  assert.deepEqual(seen[0],seen[1]);
});

test('high armor compares hulls, a single refit and the winning order even with zero S victories',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['Z']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{min:1}}));
  const fits=['armor-salvo','native-night','luck-ci','escort-ci','finisher-early','finisher-late'].map((name,i)=>candidate(name,[i+1],[11+i]));
  for(const {row} of fits)Object.assign(row.route,{area:'5-6',phase:'gauge3',encounterStage:'final'});
  const seen=fits.map(()=>[]);
  const assess=({report,seed,samples})=>{
    const i=report.scheme.ships[0].id-1;
    seen[i].push(seed);
    const flagshipSunk=[2,1,3,4,2,5][i];
    return {diagnostics:{journeys:{samples},target:{id:'Z',visits:40+flagshipSunk,flagshipDamage:.5,flagshipSunk,aOrBetter:5,sVictories:0}}};
  };
  const armorFits=(best,stage)=>{
    assert.equal(best.name,{hulls:'armor-salvo',guns:'luck-ci',order:'escort-ci'}[stage]);
    return {hulls:fits.slice(1,3),guns:[fits[3]],order:fits.slice(4)}[stage];
  };
  const {questPlan:p}=choosePlan({}, {},fits.slice(0,1),null,{rank:'S',destination:'Z'},{assess,armorFits,batches:32});
  assert.equal(p.name,'finisher-late');
  assert.equal(p.progress.kills,5/64);
  assert.equal(p.winRate,0);
  assert.equal(new Set(seen[0]).size,32);
  for(const seeds of seen)assert.deepEqual(seeds,seen[0]);
});
