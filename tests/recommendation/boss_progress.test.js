'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const progress=require('../../src/recommendation/boss_progress');
const victory=require('../../src/recommendation/boss_victory');
const plans=require('../../src/domain/routes/route_plans');
const {betterResult}=require('../../src/recommendation/route_groups');
const {routeNeighbor}=require('../../src/application/route_ranking');

const goal=victory.objective([],'3-5',null,'K');
const basis={paths:[['K']],probability:1};
const target=(visits,wins,kills,flagshipDamage,fleetDamage)=>({
  id:'K',visits,sVictories:wins,aOrBetter:wins,flagshipSunk:kills,flagshipDamage,fleetDamage});
const reading=t=>({journeys:{samples:64,completed:t.visits},target:t});
const stable=target(44,5,9,.6,.8),fragile=target(18,6,14,.9,.96);
const row=id=>({scheme:{fleet:1,ships:[{id,slots:[10+id],ex:-1}]},route:{area:'3-5',probability:1}});
const candidates=[fragile,stable].map((t,i)=>({name:i?'stable':'fragile',row:row(i+1)}));

test('transport ranking credits S and strictly A separately across unequal arrivals, branches and batches',()=>{
  const row=(weight,visits,wins,aOrBetter)=>({weight,journeys:{samples:64},
    cost:{fuel:76800,ammo:0,repairFuel:0,steel:0,buckets:0},
    target:{...target(visits,wins,0,0,0),aOrBetter,transport:{s:49,a:34}}});
  const rows=[row(.75,48,30,40),row(.25,16,0,16)];
  const first=progress.sample(rows,.5),second=progress.sample([row(1,40,0,20)],.5);
  const tp=(.75*(30*49+10*34)+.25*16*34)*.5;
  assert.equal(first.arrivals,20);
  assert.equal(first.transportPoints,tp);
  const prefix=progress.extend({},[{progress:first}],'transport');
  const sum=progress.extend({progress:prefix,batches:1},[{progress:second}],'transport');
  const expected=.2*40/128+.6*(tp+340)/40/100+.2*.5;
  assert.equal(sum.transportPoints,tp+340);
  assert.ok(Math.abs(progress.value(sum,11.25)/128-expected)<1e-12);
  assert.ok(Math.abs(progress.value(progress.rates({progress:sum}),11.25/128)-expected)<1e-12);
  assert.equal(progress.encounterValue(progress.sample([row(1,0,0,0)],1),0),0);
  assert.equal(progress.encounterValue(progress.sample([row(1,10,0,0)],1),0),0);
  assert.ok(Math.abs(progress.encounterValue(progress.sample([row(1,10,0,10)],1),0)-.34)<1e-12);
  assert.ok(Math.abs(progress.layoutValue({...rows[0],branches:rows},'transport',22.5/64)-
    (.2*40/64+.6*tp/20/100+.1))<1e-12);
});

test('transport favors cargo over arrival at 2:6:2, retaining 1:3 without cost data',()=>{
  const cost={fuel:1200,ammo:0,repairFuel:0,steel:0,buckets:0};
  const fast={mode:'transport',arrivals:.9,a:.9,transportPoints:36,cost};
  const loaded={mode:'transport',arrivals:.7,a:.7,transportPoints:35,cost};
  // 40 vs 50 TP per encounter. The old equal weights preferred the fast fleet.
  assert.ok(progress.compare(loaded,fast,0,0)<0);
  assert.ok(Math.abs(progress.value(loaded,0)-.54)<1e-12);
  assert.ok(Math.abs(progress.value({...loaded,cost:null},0)-.55)<1e-12);
  assert.ok(Math.abs(progress.value({...loaded,transportPoints:0},.7)-.24)<1e-12);
  assert.ok(Math.abs(progress.value({...loaded,mode:'balanced',transportPoints:undefined},.35)-.66)<1e-12);
});

test('a larger delivery can beat perfect S in pilots and finals without changing quest ranks or raw S',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['G']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  const fits=candidates.map(c=>({...c,row:{...c.row,route:{area:'5-6',phase:'gauge1',probability:1}}}));
  const assess=({report})=>{
    const light=report.scheme.ships[0].id===1;
    return {status:'estimated',diagnostics:reading({...target(64,light?64:8,40,.8,.9),id:'G',
      aOrBetter:64,transport:light?{s:30,a:21}:{s:60,a:42}})};
  };
  const run=code=>victory.choosePlan({}, {},fits,null,{...goal,destination:'G',code},
    {assess,pilotBatches:2,batches:4}).questPlan;
  const best=run(null);
  assert.equal(best.name,'stable');
  assert.equal(best.winRate,8/64);
  assert.equal(best.progress.transportPoints,44.25);
  assert.equal(run('task').name,'fragile');
});

test('ordinary pilots and finals balance arrivals with S per encounter while quests still require their rank',t=>{
  t.mock.method(plans,'fleetPaths',()=>basis.paths);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  const assess=({report})=>({status:'estimated',diagnostics:reading(report.scheme.ships[0].id===2?stable:fragile)});
  const fits=[...candidates,...[3,4,5].map(id=>({name:'extra',row:row(id)}))];
  const run=objective=>victory.choosePlan({}, {},fits,null,objective,{assess,pilotBatches:2,batches:4}).questPlan;
  const chosen=run(goal);
  assert.equal(chosen.name,'stable');
  assert.equal(chosen.winRate,5/64);
  assert.equal(chosen.arrivalRate,44/64);
  assert.equal(chosen.progress.damage,44*.6/64);
  assert.equal(chosen.progress.fleetDamage,44*.8/64);
  assert.equal(progress.value(chosen.progress,chosen.winRate),(44/64+5/44)/2);
  for(const rank of ['S','A']){
    const task=run({...goal,code:'task',rank});
    assert.equal(task.name,'stable');
    assert.deepEqual(task.progress,chosen.progress);
  }
});

test('staged ordinary pilots stop weak fits, extend shared seeds and preserve the arrival leader',t=>{
  t.mock.method(plans,'fleetPaths',()=>basis.paths);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  const fits=Array.from({length:16},(_,i)=>({name:i?'change':'search',row:row(i+1)}));
  const seen=new Map();
  const assess=({report,seed})=>{
    const id=report.scheme.ships[0].id;
    if(!seen.has(id))seen.set(id,[]);
    seen.get(id).push(seed);
    const value=id===16?target(60,12,16,.80,.85):id<=4?target(50,20,22,.9,.9):target(20,0,1,.1,.1);
    return {status:'estimated',diagnostics:reading(value)};
  };
  const chosen=victory.choosePlan({}, {},fits,null,goal,{assess,pilotBatches:8,batches:32}).questPlan;
  assert.equal(chosen.samples,2048);
  assert.equal(seen.size,16);
  assert.equal(seen.get(10).length,4);
  assert.deepEqual(seen.get(16),victory.victorySeeds(32));
  for(const series of seen.values())assert.deepEqual(series,victory.victorySeeds(series.length));
  seen.clear();
  victory.choosePlan({}, {},fits,null,{...goal,code:'task'},{assess,pilotBatches:8,batches:32});
  assert.equal(seen.get(10).length,4);
});

test('partial readings and rare S victories cannot establish a screening cutoff',()=>{
  const {screen}=require('../../src/recommendation/boss_screen');
  const first={batches:4,arrivals:210,wins:4,progress:{mode:'balanced',samples:256,arrivals:210,s:4,kills:5,damage:110,fleetDamage:155}};
  const other={...first,wins:65,progress:{...first.progress,s:65,kills:80}};
  assert.equal(screen([first],4,first),null);
  for(const invalid of [{unmatched:true},{incomplete:true},{batches:2},{progress:null}])
    assert.equal(screen([first,{...other,...invalid}],4,first),null);
  assert(screen([first,other],4,first).keep.has(first));
});

test('search budget considers safety and S on the same competitive preset',()=>{
  const need=progress.needsBroaderSearch;
  const plan=(winRate,arrivalRate,kills)=>({...goal,arrivalRate,winRate,progress:{mode:'balanced',arrivals:arrivalRate,kills}});
  const lead=plan(.13,.90,.83);
  assert(need([lead]));
  assert(!need([lead,plan(.17,.82,.58)]));
  assert(need([lead,plan(.2,.60,.60)]),'a materially worse alternative cannot block a search');
  assert(need([lead,plan(.17,.71,.31),plan(.17,.65,.58)]));
  assert(need([lead,{...plan(.17,.82,.58),destination:'other'}]));
  assert(!need([plan(.3,.71,.48)]));
  assert(need([plan(.23,.51,.45)]),'poor arrivals');
  assert(need([plan(.04,.71,.68)]),'kills cannot stand in for S');
  assert(!need([{...lead,code:'task'}]));
  assert(!need([{...goal,winRate:.2}]));
  assert(need([{...goal,winRate:.19}]));
  assert(!need([undefined]));
  const balanced={...goal,arrivalRate:.83,winRate:.16,progress:{mode:'balanced',damage:.6,fleetDamage:.72}};
  assert(!need([balanced]));
  assert(need([{...balanced,winRate:.1}]));
});

test('weak quest rescue requires poor arrivals and success on the same sampled objective',()=>{
  const plan={rank:'S',code:'Bq13',samples:4096,arrivalRate:.134,winRate:.08};
  const need=(patch,pending)=>progress.weakQuestPlan({...plan,...patch},pending);
  assert(need({},true));assert(need({rank:'A',winRate:.12}));
  assert(!need({winRate:.12},true));assert(!need({arrivalRate:.7}));
  assert(!need({arrivalRate:.4,winRate:.28}));assert(!need({samples:512}));
  assert(!need({code:null}));assert(!need({rank:'arrival'}));assert(!need({winRate:null}));
});

test('strong departure results can end ordinary automatic search below 60% arrivals',()=>{
  const plan={...goal,samples:2048,arrivalRate:.56,winRate:.47,progress:{mode:'balanced',damage:.55,fleetDamage:.55}};
  const need=(patch={},progressPatch={})=>progress.needsBroaderSearch([{...plan,...patch,progress:{...plan.progress,...progressPatch}}]);
  assert(!need());
  assert(!need({samples:1024,winRate:.4}));
  assert(need({samples:512}));
  assert(need({samples:undefined}));
  assert(need({arrivalRate:.49}));
  assert(need({winRate:.39}));
  assert(!need({},{damage:null,fleetDamage:null}));
  assert(!need({winRate:.41},{damage:.50,fleetDamage:.50}));
  assert(!need({},{kills:.54}));
  assert(progress.needsBroaderSearch([plan],{automatic:false}));
});

test('diversions and zero visits reduce arrival only, layouts use conditional route weights',()=>{
  const branches=[{path:['B','K'],weight:.75,probability:.375,...reading(stable)},
    {path:['D','K'],weight:.25,probability:.125,...reading(target(0,0,0,null,null))}];
  const b={paths:branches.map(r=>r.path),probability:.5,probabilities:{'B>K':.375,'D>K':.125}};
  const result=victory.sampleOutcome({branches},b,goal);
  assert.equal(result.wins,5*.375);
  assert.equal(result.arrivals,44*.375);
  assert(Math.abs(result.progress.damage-.375*(44*.6))<1e-9);
  assert(Math.abs(result.progress.fleetDamage-.375*(44*.8))<1e-9);
  const score=progress.value(progress.extend({},[result],'balanced'),result.wins);
  assert.equal(score,(44*.375+64*5/44)/2);
  assert.equal(progress.layoutValue({branches,journeys:{samples:64}},'balanced',5*.75/64),(44*.75/64+5/44)/2);
});

test('40% arrival, 40% S on arrival, 20% bucket-inclusive economy and zero damage weight',()=>{
  const cost={fuel:100,ammo:100,repairFuel:50,steel:46,buckets:1};
  const p={mode:'balanced',arrivals:.8,damage:.8,fleetDamage:.7,cost},v=progress.value;
  const near=(x,y)=>assert(Math.abs(x-y)<1e-10,`${x} != ${y}`);
  const total=v(p,.6);
  const economy=.2/(1+(500/1200)**2);
  near(total,.4*.8+.4*.75+economy);
  near(total-v(p,0),.75*.4);
  near(total-v({...p,arrivals:.4},.3),.4*.4);
  near(v({...p,damage:0,fleetDamage:null},.6),total);
  near(v({...p,arrivals:0},0),economy);
  near(v({...p,cost:{...cost,buckets:0,steel:250}},.6),total);
  near(v({...p,cost:{...cost,buckets:.5,ammo:202}},.6),total);
  near(v({...p,cost:{fuel:0,ammo:0,repairFuel:0,steel:0,buckets:0}},.6)-total,.2-economy);
  near(v({...p,cost:{...cost,buckets:NaN}},.6),(.8+.75)/2);
  near(v({...p,kills:.12},.6),total);
  near(v({...p,mode:'arrival'},.6),.8*p.arrivals+economy);
});

test('pool encounters before dividing, excluding retreats, not averaging conditional rates',()=>{
  const samples=[target(1,1,1,1,1),target(63,0,0,.1,.2)].map(t=>victory.sampleOutcome(reading(t),basis,goal));
  const p=progress.extend({},samples,'balanced');
  assert.equal(progress.value(p,1)/128,(.5+1/64)/2);
  assert.equal(progress.value(progress.rates({progress:p}),1/128),progress.value(p,1)/128);
});

test('aggregate raw expenditure over weighted branches and pilot suffixes before scoring',()=>{
  const b={paths:[['B','K'],['C','K']],probability:1,economyProbabilities:{'B>K':.25,'C>K':.75}};
  const branches=b.paths.map((path,i)=>({path,weight:i?.75:.25,journeys:{samples:64},
    target:i?target(64,64,64,1,1):target(0,0,0,null,null),
    cost:{fuel:6400,ammo:6400,repairFuel:0,steel:i?0:12800,buckets:i?0:64}}));
  const r=victory.sampleOutcome({branches},b,goal);
  const prefix={batches:1,progress:progress.extend({},[r],'balanced')};
  const both=progress.extend(prefix,[r],'balanced');
  assert.deepEqual(both,progress.extend({},[r,r],'balanced'));
  const rates=progress.rates({batches:2,progress:both});
  assert.deepEqual(rates.cost,{fuel:100,ammo:100,repairFuel:0,steel:50,buckets:.25});
  const score=progress.value(rates,.75);
  assert.equal(progress.value(both,96)/128,score);
  assert.equal(progress.layoutValue({branches,journeys:{samples:64}},'balanced',.75),score);
  delete branches[0].cost;
  const missing=victory.sampleOutcome({branches},b,goal);
  assert.equal(progress.extend(prefix,[missing],'balanced').cost,undefined);
});

test('the picker and recommendation choose the same better-value route without altering task ranks',()=>{
  const option=(key,rate,fuel,buckets)=>({key,row:{questPlan:{...goal,winRate:rate,arrivalRate:rate,
    progress:{mode:'balanced',arrivals:rate,cost:{fuel,ammo:0,repairFuel:0,steel:0,buckets}}}}});
  const big=option('big',.99,1000,1),light=option('light',.96,400,.5);
  assert(betterResult(light.row,big.row));
  assert.equal(routeNeighbor([big,light],'','',1),'light');
  big.row.questPlan.code=light.row.questPlan.code='task';
  assert.equal(routeNeighbor([big,light],'','',1),'light');
});

test('a missing damage reading cannot be filled with zero or carried over from a prefix',()=>{
  const sample=t=>victory.sampleOutcome(reading(t),basis,goal);
  const first=progress.extend({},[sample(stable)],'balanced');
  const prefix={progress:first,batches:1};
  const next=progress.extend(prefix,[sample({...stable,fleetDamage:null})],'balanced');
  assert.equal(next.fleetDamage,null);
  assert.equal(progress.value(next,10),2*progress.value(first,5));
  assert.equal(first.fleetDamage,44*.8);
  assert.equal(progress.extend(prefix,[{...sample(stable),incomplete:true}],'balanced'),null);
  assert.equal(progress.extend(prefix,[{...sample(stable),unmatched:true}],'balanced'),null);
  assert.equal(progress.extend(prefix,[{...sample(stable),incomplete:true,combinedS:true}],'balanced').fleetDamage,88*.8);
});

test('a missing reading keeps its S rate without changing the order of fully measured plans',()=>{
  const good={wins:5,arrivals:44,progress:{mode:'balanced',samples:64,arrivals:44}};
  const partial={wins:10,arrivals:32};
  const risky={wins:6,arrivals:18,progress:{mode:'balanced',samples:64,arrivals:18}};
  for(const field of [[good,partial,risky],[partial,risky,good],[risky,good,partial]])
    assert.deepEqual(field.sort(progress.rank),[good,risky,partial]);
  assert.equal(progress.layoutValue({journeys:{samples:64}},'balanced',10/64),10/64);
});

test('fleet selection and route picker apply the same comparison across different sample counts',()=>{
  function entry(key,t,batches){
    const r=victory.sampleOutcome(reading(t),basis,goal);
    const stats=progress.extend({},Array(batches).fill(r),'balanced');
    return {key,row:{questPlan:{...goal,samples:64*batches,progress:progress.rates({progress:stats,batches}),
      winRate:r.wins/64,arrivalRate:r.arrivals/64}}};
  }
  const a=entry('fragile',fragile,32),b=entry('stable',stable,16);
  assert(betterResult(b.row,a.row));
  assert(!betterResult(a.row,b.row));
  assert.equal(routeNeighbor([a,b],'','',1),'stable');
  assert.equal(routeNeighbor([b,a],'','',1),'stable');
  const empty=entry('no-arrivals',target(0,0,0,null,null),32);
  assert(betterResult(a.row,empty.row),'zero visits cannot earn an S');
  for(const option of [a,b])option.row.questPlan.code='task';
  assert(betterResult(b.row,a.row));
  assert.equal(routeNeighbor([b,a],'','',1),'stable');
});
