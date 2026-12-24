'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process'),path=require('node:path');
const {submarineCases,submarineContexts}=require('../../tools/bench/submarine-cases.cjs');
const battle=require('../../src/domain/combat/combat_battle');
const {enemyAswHit}=require('../../src/domain/combat/combat_hit');
const {chance}=require('../../src/domain/combat/critical_reference');
const {compile,packet,decode,DAY,JOINT}=require('../../native/combat/packet.cjs');
const {reference,assertMatch}=require('../../native/combat/reference.cjs');
const {summarize}=require('../../native/combat/summary.cjs');
const {routeReference}=require('../../native/combat/route_reference.cjs');
const {routePacket,unpackRoute}=require('../../native/combat/route_packet.cjs');
const {routeMetrics,assertRouteMetrics}=require('../../native/combat/route_metrics.cjs');
const {Runner,listDevices}=require('../../native/combat/runner.cjs');
const dir=process.env.FA_COMBAT_DIR;
const seeds=Uint32Array.from([0,1,0xffffffff,17,17,...Array.from({length:256},(_,i)=>Math.imul(i+1,0x9e3779b1))]);
const action=(phase,i,j,tier=0)=>68+((phase*12+6+i)*3+tier)*24+j*4;
let routes,cases;
const find=name=>cases.find(c=>c.name===name);
test.before(()=>{
  routes=submarineContexts();cases=submarineCases(routes);
  const c=find('6-1-06-C'),wipe=structuredClone(c);
  wipe.prepared.fleetAirDefense.defense=1000;
  wipe.prepared.fleetAirDefense.weights.fill(400);
  cases.push({...wipe,name:'Nu-interception'},
    {...c,name:'no-mvp',options:{}},
    {...c,name:'pre-battle-stop',options:{...c.options,initialHp:c.prepared.allies.map((s,i)=>i===3?1:s.hp)}},
    ...[1,2,3].map(smokeLevel=>({...c,name:`smoke-${smokeLevel}`,options:{...c.options,smokeLevel,engagement:1.2}})));
});
function sample({prepared,options},seed){
  const trace=[],result=battle.runScenario(prepared,battle.random(seed),{...options,trace});
  assert.equal(result.status,'estimated');return {trace,result};
}

test('2-3 pure subs and 6-1 escorts use the actual JS target classes and keep overkill MVP damage',()=>{
  const seen=new Set();
  for(const c of cases){
    const p=c.prepared,table=compile(p,c.options);assert(table,c.name);
    assert([DAY,JOINT].includes(table[1]));
    for(const seed of seeds.slice(0,128)){
      const {trace,result}=sample(c,seed);
      if(result.mvpDamage?.some((n,i)=>n>result.damageByOwn[i]))seen.add('overkill');
      if(result.ownHp[1]===1&&p.allies[1].submarine&&c.options.conditions[1]===19)seen.add('red');
      for(const a of trace){
        if(a.phase==='airDefense'&&p.allies[a.attacker].submarine)seen.add('sub-defender');
        if(a.target==null)continue;
        if(a.side==='own'){
          if(p.allies[a.attacker].submarine){
            assert(!['shelling','asw'].includes(a.phase));seen.add('sub-'+a.phase);
          }
          continue;
        }
        assert.equal(p.allies[a.target].submarine,['asw','nightAsw'].includes(a.phase),c.name);
        assert.notEqual(a.phase,'openingAsw');
        if(a.phase==='asw'&&p.foes[a.attacker].id===1560)seen.add('Nu');
        if(a.phase==='nightAsw')seen.add(p.kind==='nightBattle'?'opening':'scratch');
        if(a.stage==='secondShell'&&a.phase==='asw')seen.add('second');
        seen.add('enemy-'+a.phase);
      }
    }
  }
  for(const k of ['overkill','red','sub-defender','sub-openingTorpedo','sub-torpedo','sub-night','sub-air',
    'enemy-air','enemy-torpedo','enemy-shelling','enemy-night','Nu','opening','scratch','second'])assert(seen.has(k),k);
});

test('depth hit, critical, morale and fuel come from the friendly victim; night scratch still attacks',()=>{
  const {prepared:p,options:o}=find('2-3-submarines-N'),t=compile(p,o);
  const i=p.foes.findIndex(s=>s.enemyAsw.smallSonar>0),foe=p.foes[i];assert(i>=0);
  const rates=new Set();
  for(const [j,target] of p.allies.entries()){
    const rate=enemyAswHit(foe,target,{attackerFormation:p.enemyFormation,defenderFormation:p.ownFormation,
      condition:o.conditions[j],fuel:o.fuelByShip[j]});
    const k=action(2,i,j);rates.add(rate);
    assert.equal(t[k+1],Math.ceil(rate*2**32));
    assert.equal(t[k+2],Math.ceil(chance('asw',rate,0,'depth')*2**32));
    for(const phase of [0,1,3,5])assert.equal(t[action(phase,i,j)],0);
    assert.equal(t[action(4,i,j)],2);
    assert.deepEqual(battle.scenarioPower(foe,foe.hp,'nightAsw',p.enemyFormation,()=>.5),{power:0,hits:1});
  }
  assert(rates.size>1);
});

test('unresolved ASW ranges, malformed hulls and unsupported phase combinations fail closed',()=>{
  const c=find('6-1-06-C');
  for(const change of [p=>p.area='5-5',p=>p.kind='asw',p=>p.allies[3].stype=2,p=>p.allies[3].submarine=false,
    p=>p.allies[3].openingTorpedo=null,p=>p.foes[3].enemyAsw.status='unknown',p=>p.foes[3].enemyAsw.powerMax++,
    p=>p.foes[3].enemyAsw.smallSonar=null,p=>p.foes[3].torpedoReferenceStats=null,
    p=>p.foes[1].aswCapable=false,p=>p.foes[3].aswCapable=false,
    p=>delete p.foes[1].enemyAsw.referencePower,p=>p.foes[1].enemyAsw.referencePower=99,
    p=>p.foes[3].submarine=true,p=>p.foes[3].installation=true,p=>p.landBase={},p=>p.ownJet={},p=>p.special={},
    p=>p.blockingReasonCodes=['enemyAswUnknown'],p=>p.fleetAirDefense=null,p=>p.ownAir[3]=p.ownAir[1]]){
    const p=structuredClone(c.prepared);change(p);assert.equal(compile(p,c.options),null,String(change));
  }
  const night=structuredClone(find('2-3-submarines-N').prepared);
  night.foes.find(s=>s.nightAswCapable).nightAsw.powerMax=20;assert.equal(compile(night),null);
});

test('JS route replay covers all four 6-1 guides and conditional 2-3 CFJN, including retreat and continuing morale',()=>{
  assert.equal(routes.length,5);
  for(const {name,context,seed,js} of routes){
    const journeys=routeReference(context,seed);assertRouteMetrics(routeMetrics(context,journeys),js);
    assert(journeys.some(j=>j.completed)&&journeys.some(j=>j.stoppedBeforeTarget),name);
    assert(journeys.some(j=>j.steps.length>1&&j.steps[1].conditions[1]!==j.steps[0].conditions[1]),name);
    for(const {steps} of journeys)for(let i=1;i<steps.length;i++)assert.deepEqual(steps[i].initialHp,steps[i-1].result.ownHp);
    assert(routePacket(context,seed,context.samples),name);
  }
});

if(dir){
  test('CPU and every OpenCL device match JS detail, RNG, trace, summary and multi-node journeys',async()=>{
    const inputs=cases.map(c=>{
      const {prepared:p,options:o}=c,table=compile(p,o),detail=reference(p,o,seeds);
      return {c,table,detail,summary:summarize(p,detail,seeds,o)};
    });
    const paths=routes.map(({name,seed,context,js})=>({name,context,js,expected:routeReference(context,seed),
      request:routePacket(context,seed,context.samples)}));
    const devices=await listDevices(dir),timeoutMs=120000;
    for(const args of [['--cpu','6'],...devices.map((_,i)=>['--gpu',String(i)])]){
      const runner=new Runner(dir,args);
      try{
        for(const {c,table,detail,summary} of inputs){
          const actual=await runner.run(packet(table,seeds),{timeoutMs});assertMatch(detail,actual,c,seeds);
          assert.deepEqual(await runner.run(packet(table,seeds,{summary:true}),{timeoutMs}),summary,c.name);
          for(const [i,seed] of seeds.slice(0,6).entries())assert.deepEqual(decode(c.prepared,c.options,actual,i),sample(c,seed).result);
        }
        for(const {name,context,js,expected,request} of paths){
          const actual=unpackRoute(request,await runner.runRoute(request,{timeoutMs}));
          assert.deepEqual(actual,expected,name);assertRouteMetrics(routeMetrics(context,actual),js);
        }
      }finally{await runner.close();}
    }
  });
  test('native validation rejects contradictory hull flags and missing or impossible enemy ASW rows',()=>{
    const {prepared,options}=find('2-3-submarines-N'),msg=packet(compile(prepared,options),seeds);
    const i=prepared.foes.findIndex(s=>s.aswCapable);
    for(const [k,v] of [[10,msg[10]|32],[action(2,i,1),0],[action(4,i,1),0],[action(3,i,1),1],[action(0,i,1),1]]){
      const bad=msg.slice();bad[k]=v;
      const r=spawnSync(path.join(dir,'combat.exe'),['--cpu','1'],{input:bad,timeout:5000});
      assert.equal(r.status,1);assert.equal(r.stdout.length,0);assert.match(r.stderr.toString(),/Invalid frame/);
    }
  });
}
