'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const pt=require('../../../src/domain/combat/pt_boats');
const {enemyRecord}=require('../../../src/domain/combat/combat_encounters');
const {prepareBattle,runScenario}=require('../../../src/domain/combat/combat_battle');
const {evadeTerm,friendlySurfaceHit}=require('../../../src/domain/combat/combat_hit');
const night=require('../../../src/domain/combat/night_surface');
const {airHit}=require('../../../src/domain/combat/air_hit');
const enemy=apiId=>enemyRecord({apiId,apiIdStatus:'verified'});
const dd={status:'known',stype:2,hp:100,armor:70,fire:95,torpedo:0,intrinsicTorpedo:0,range:1,
  level:100,luck:16,condition:49,evasion:80,accuracy:{fit:0,shelling:0,torpedo:0},nightGear:{accuracy:0}};
const gear=(type,id,stars=0)=>({type,instance:{api_slotitem_id:id,api_level:stars}});
const equipped={items:[gear(1),gear(1),gear(39,129)]};
const setup=(projected,ids=[1638],area='5-6')=>prepareBattle(projected.map(()=>dd),ids.map(enemy),{
  hitModel:'route',area,projected,ownFormation:'lineAhead',enemyFormation:'lineAhead'});

test('PT A-D use individual estimates before DD fallback, including 7-5 and mixed fleets',()=>{
  for(const area of ['7-5','5-6']){
    const {foes}=setup([equipped],[1637,1638,1639,1640,1501],area);
    const avoid=(s,f)=>evadeTerm(s.referenceEvasion,s.luck,f);
    assert.deepEqual(foes.slice(0,4).map(s=>avoid(s,'lineAhead')),[81,80,82,84]);
    assert.deepEqual(foes.slice(1,3).map(s=>avoid(s,'echelon')),[87,89]);
    assert.deepEqual(foes.slice(1,3).map(s=>avoid(s,'lineAbreast')),[85,88]);
    assert.equal(airHit(foes[1]),.16);
    assert.equal(foes[4].pt,undefined);
    assert.deepEqual(foes.slice(0,4).map(s=>s.torpedoAccuracyBonus),[null,80,90,null]);
  }
});

test('PT gun, night and torpedo accuracy distinguish target, equipment and phase',()=>{
  const {allies:[bare,armed],foes:[boat,ordinary]}=setup([{items:[]},equipped],[1638,1501]);
  const shot=(attacker,phase='shelling',target=boat)=>friendlySurfaceHit(attacker,target,{phase,attackPower:125});
  assert.equal(shot(bare),.11);
  assert.equal(shot(armed),.97);
  assert.equal(shot(bare,'shelling',ordinary),shot(armed,'shelling',ordinary));
  assert.equal(shot(armed,'torpedo'),shot(bare,'openingTorpedo'));
  assert.equal(shot(armed,'torpedo'),.11);
  // Night term 95 -> 63 -> floor(63 * 2.61625 * .7) - 80 + 1.
  assert.equal(night.hit(armed,boat,'lineAhead','lineAhead',49,0,null,null),.36);
  assert.equal(night.hit(bare,boat,'lineAhead','lineAhead',49,0,null,null),.11);
  assert.equal(pt.outfit(4,[equipped],0).hull,.82);
  assert.equal(pt.outfit(16,[equipped],0).hull,.7);
});

test('PT post-cap correction separates guns from torpedoes and aviation, including gear caps',()=>{
  const outfit=items=>pt.outfit(2,[{items}],0);
  const gun=outfit([...equipped.items,gear(1),gear(21)]);
  assert.ok(Math.abs(gun.accuracy-2.61625*1.45)<1e-10);
  assert.ok(Math.abs(pt.postCap(100,gun,'shelling')-50*2.1*1.2*1.1)<1e-10);
  assert.equal(pt.postCap(100,gun,'openingTorpedo'),50);
  assert.equal(pt.postCap(100,gun,'torpedo'),50);
  assert.equal(pt.postCap(100,gun,'air',()=>0),50);
  assert.equal(pt.postCap(100,gun,'air',()=>.9),80);
  const boats=outfit([gear(24,408),gear(24,409,10),gear(46,525),gear(46,526)]);
  assert.ok(Math.abs(pt.postCap(100,boats,'shelling')-50*1.2*1.1*1.21)<1e-10);
  assert.equal(pt.postCap(100,outfit([gear(7),gear(57)]),'shelling'),70);
  assert.deepEqual(outfit([gear(24,68),gear(2),gear(12)]).damage,[]);
});

test('PT equipment caps use all craft stars, one second-slot bonus and the larger aircraft group',()=>{
  const outfit=(...items)=>pt.outfit(2,[{items}],0);
  const boats=outfit(gear(24,408,10),gear(24,409,5),gear(24,408,0));
  assert.ok(Math.abs(pt.postCap(100,boats,'shelling')-50*1.2*1.1*1.21)<1e-10);
  const katsu=[gear(46,525),gear(46,526)];
  assert.equal(outfit(...katsu).accuracy,1.3);
  assert.equal(outfit(...katsu,gear(24,408),gear(24,409)).accuracy,1.45*1.3);
  assert.equal(outfit(gear(57)).accuracy,1.375);
  assert.equal(outfit(gear(57),gear(7)).accuracy,1.375);
  assert.equal(outfit(gear(57),gear(57),gear(7)).accuracy,1.375*1.2);
});

test('PT proxy sensitivity is isolated from fitted B and C terms and LBAS accuracy',()=>{
  const {baseHit}=require('../../../src/domain/combat/air_hit');
  const {foes}=setup([equipped],[1638,1639]);
  const avoid=id=>evadeTerm(pt.estimates[id].evasion,pt.assumedLuck);
  assert.deepEqual([1638,1639].map(avoid),[80,82]);
  for(const id of [2192,2193,2194]){
    assert.equal(pt.estimates[id].source,'midpoint');
    assert(avoid(id)>=avoid(1638)&&avoid(id)<=avoid(1639));
    const hit=type=>baseHit({accuracy:1,bomber:'b25'},{...foes[0],id:type,master:{}});
    assert.equal(hit(id),hit(1501));
    assert(hit(id)>hit(1638));
  }
  const {allies:[shooter]}=setup([{items:[gear(1),gear(1)]}]);
  const shot=evasion=>friendlySurfaceHit(shooter,{...foes[0],referenceEvasion:evasion},{phase:'shelling',attackPower:100});
  assert(shot(220)>shot(270));
});

test('Amagiri and adjacent light ships prioritize PT, without modifying the source actors',()=>{
  const fleet=[{items:[]},{master:{api_name:'天霧改二丁'},items:[]},{items:[]},{items:[]}];
  const battle=setup(fleet,[1501,1638]);
  assert.deepEqual(battle.allies.map(a=>a.antiPT.aim),[32,64,32,0]);
  assert.equal(pt.outfit(3,fleet,0).aim,0);
  assert.equal(dd.antiPT,undefined);
  const trace=[];
  runScenario(battle,()=>.25,{trace});
  assert.equal(trace.find(s=>s.side==='own'&&s.phase==='shelling').target,1);
  assert.equal(setup(fleet,[1501]).allies[0].antiPT,undefined);
});

test('battle resolves PT damage after targeting, before armor, without penalizing ordinary enemies',()=>{
  const battle=setup([{items:[]}]);
  Object.assign(battle.foes[0],{hp:500,armor:0,fire:0,torpedo:0});
  battle.allies[0].accuracy={fit:0,shelling:300,torpedo:0};
  const run=()=>runScenario(battle,()=>.5).damageByOwn[0];
  assert.equal(run(),50);
  battle.foes[0].pt=false;
  assert.equal(run(),100);
});

test('Q formation follows flagship, S and capped transport objectives on identical draws',t=>{
  const battle=require('../../../src/domain/combat/combat_battle');
  const {choosePtFormation}=require('../../../src/domain/combat/route_estimate');
  const prep=setup([equipped,equipped,equipped,equipped],[1575,1638,1638],'7-5');
  t.mock.method(battle,'runScenario',(p,rng)=>{
    const single=p.ownFormation==='lineAhead';
    return {status:'estimated',severe:false,ownLost:0,enemyHp:single?[0,0,10]:rng()<.8?[0,0,0]:[10,10,10]};
  });
  const choose=(mode,transport)=>choosePtFormation(prep,{nodeId:'Q',target:true,mode,transport});
  assert.equal(choose('kill'),'lineAhead');
  assert.equal(choose('balanced'),'doubleLine');
  assert.equal(choose('transport',{s:40,a:28}),'doubleLine');
  assert.equal(choose('transport',{s:1,a:1}),'lineAhead');
});

test('equally safe approaches account for repair and bucket costs even at the early stop',t=>{
  const battle=require('../../../src/domain/combat/combat_battle');
  const {choosePtFormation}=require('../../../src/domain/combat/route_estimate');
  const prep=setup([equipped,equipped,equipped,equipped]);
  t.mock.method(battle,'runScenario',p=>({status:'estimated',severe:false,ownLost:.125,
    ownHp:p.ownFormation==='lineAhead'?[15,30,30,30]:[30,15,30,30]}));
  const costs=[250,15,15,15].map(cap=>({hp:30,start:30,cap,prior:{fuel:0,steel:0}}));
  const remaining=costs.map(({cap})=>({fuel:.8,ammo:.8,capacity:{fuel:cap,ammo:cap}}));
  assert.equal(choosePtFormation(prep,{costs,remaining}),'doubleLine');
});

test('PT comparison pairs variant and engagement rolls, prefers safety en route and protects the objective',t=>{
  const battle=require('../../../src/domain/combat/combat_battle');
  const {choosePtFormation}=require('../../../src/domain/combat/route_estimate');
  const pure=setup([equipped,equipped,equipped,equipped]);
  const mixed=setup([equipped,equipped,equipped,equipped],[1575,1638,1638],'7-3');
  const alternatives=[{prep:pure,formation:{}},{prep:mixed,formation:{}}];
  const distribution={rows:alternatives.map(({formation})=>({formation,count:1})),total:2};
  let trials=[],safe=false;
  t.mock.method(battle,'runScenario',(prep,rng,opts)=>{
    trials.push([prep.foes.length,opts.engagement,rng()]);
    const single=prep.ownFormation==='lineAhead';
    return {status:'estimated',severe:!safe&&single,ownLost:.1,enemyHp:[single?0:20],enemyLost:single?1:.5};
  });
  const choose=target=>choosePtFormation(pure,{alternatives,distribution,nodeId:'B',target});
  assert.equal(choose(false),'doubleLine');
  assert.equal(trials.length,256);
  assert.equal(new Set(trials.map(t=>t[0])).size,2);
  for(let i=0;i<trials.length;i+=2)assert.deepEqual(trials[i],trials[i+1]);
  trials=[];
  assert.equal(choose(true),'lineAhead');
  assert.equal(trials.length,1024);
  trials=[];safe=true;
  assert.equal(choose(false),'lineAhead');
  assert.equal(trials.length,128);
  assert.equal(pure.ownFormation,'lineAhead');
  assert.equal(mixed.ownFormation,'lineAhead');
});
