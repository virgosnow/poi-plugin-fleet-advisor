'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const packet=require('../../native/combat/packet.cjs');
const {compile,CONTROL}=packet;
const {routeTemplates}=require('../../native/combat/route_templates.cjs');
const {materialize}=require('../../native/combat/morale_tables.cjs');
const {routePacket}=require('../../native/combat/route_packet.cjs');
const {advancedBaseCases}=require('../../tools/bench/advanced-base-cases.cjs');
const {unionDayCases}=require('../../tools/bench/union-day-cases.cjs');
const [multi]=advancedBaseCases(),union=unionDayCases().find(c=>c.name==='union-base-salvo');

function prep(n,fixture=multi,start=0){
  const p=structuredClone(fixture.prepared),base=p.landBase;
  base.routeCounts=true;
  base.waves=base.waves.slice(start,start+n);
  return p;
}
const tiers=p=>(p.combined?[19,29,33,50,53]:[19,29,33,53]).map(n=>p.allies.map(()=>n));

for(const [fixture,order] of [[multi,[1,2]],[union,[2,1]]]){
  test(`${fixture.name}: one build for ${order.join(' then ')} waves, including every morale tier`,t=>{
    const cache=routeTemplates(),[a,b]=order.map(n=>prep(n,fixture)),levels=tiers(a),options=fixture.options;
    b.reasons=['display'];b.assumptions=[];b.formationCompared=true;b.landBase.reasons=['display'];
    const before=structuredClone([a,b]);
    const [cold,warm]=[a,b].map(p=>levels.map(conditions=>compile(p,{...options,conditions})));
    const first=cold[0],base=a.combined?first[first[first[48]&0xffffff]]:first[first[CONTROL+1]+20];
    const {enemySlots,antiAir}=a.landBase;
    const group=base+55+a.foes.length+19*antiAir.profiles.length+enemySlots.reduce((n,s)=>n+4+s.count,0);
    assert.deepEqual([...first.keys()].filter(i=>first[i]!==warm[0][i]),[base,group+1]);
    const calls=t.mock.method(packet,'compile');
    const build=p=>cache.compiler().compileMorale(p,options,levels);
    const x=build(a);
    assert.deepEqual(materialize(x.first,x.overlays),cold);
    const overlays=x.overlays.slice();assert(overlays.length>levels.length);
    x.first.fill(0);x.overlays.fill(0);
    const y=build(b);
    assert.deepEqual(y.overlays,overlays);
    assert.deepEqual(materialize(y.first,y.overlays),warm);
    y.first.fill(0);y.overlays.fill(0);
    assert.deepEqual(build(a),{first:cold[0],overlays});
    assert.deepEqual(build(b),{first:warm[0],overlays});
    assert.equal(calls.mock.callCount(),1);
    assert.deepEqual([a,b],before);
    cache.clear();assert.deepEqual(build(b),{first:warm[0],overlays});
    assert.equal(calls.mock.callCount(),2);
  });
}

test('plain tables retain instances, losses, AA, combat dependencies and complete options',t=>{
  const compiler=routeTemplates().compiler(),calls=t.mock.method(packet,'compile');
  const a=prep(1),p=prep(2),o={fuelByShip:[1,1],conditions:[29,33]};
  compiler.compile(a,o).fill(0);
  const check=()=>assert.deepEqual(compiler.compile(p,o),compile(p,o));
  check();assert.equal(calls.mock.callCount(),1);
  const base=p.landBase;
  base.waves[1]=base.waves[0];
  // Mutate a previously seen preparation, not just a new object per request.
  for(const change of [
    ()=>base.waves.forEach(w=>w.rid=3),()=>base.waves[0].slots[0].itemId+=1000,
    ()=>base.waves[0].slots[1].count=0,()=>base.waves[0].slots[2].rank++,
    ()=>base.enemySlots[0].count--,()=>base.antiAir.profiles[0].defense+=20,
    ()=>p.allies[0].id+=100,()=>p.foes[0].armor++,()=>p.allies[0].fire++,
    ()=>o.conditions[0]=53,()=>o.fuelByShip[1]=.3,()=>o.ammoByShip=[.5,1],
    ()=>o.smokeLevel=1,()=>o.engagement=.8,()=>o.extra={unknown:1}
  ]){
    const before=calls.mock.callCount();change();check();
    assert.equal(calls.mock.callCount(),before+1,String(change));
  }
});

test('all morale vectors and original options participate in variant identity',t=>{
  const compiler=routeTemplates().compiler(),a=prep(1),b=prep(2),levels=tiers(a),o={conditions:[20,20]};
  const calls=t.mock.method(packet,'compile');
  const x=compiler.compileMorale(a,o,levels);
  levels.at(-1)[1]=29;
  const y=compiler.compileMorale(b,o,levels);
  assert.notDeepEqual(y.overlays,x.overlays);
  assert.deepEqual(materialize(y.first,y.overlays),levels.map(conditions=>compile(b,{conditions})));
  o.conditions[0]++;
  assert.deepEqual(compiler.compileMorale(b,o,levels),y);
  assert.equal(calls.mock.callCount(),3);
  delete levels[1];assert.equal(compiler.compileMorale(a,o,levels),null);
});

test('non-route and multiple groups stay independent; invalid waves never hit a good table',t=>{
  const compiler=routeTemplates().compiler(),a=prep(1),calls=t.mock.method(packet,'compile');
  for(const p of [a,prep(3),prep(4),prep(1),prep(2)]){
    if(p!==a&&p.landBase.waves.length<=2)p.landBase.routeCounts=false;
    const expected=compile(p);assert(expected);assert.deepEqual(compiler.compile(p),expected);
  }
  assert.equal(calls.mock.callCount(),5);
  for(const damage of [
    (p,b)=>b.waves[1].slots[0].count--,(p,b)=>b.waves[1].slots[0].itemId++,
    (p,b)=>b.waves[1].reconMultiplier++,(p,b)=>b.waves.push(b.waves[0]),
    (p,b)=>b.waves[1]=null,(p,b)=>b.waves[0].slots[0].count=19,
    (p,b)=>b.antiAir.status='unknown',(p,b)=>b.enemySlots[0].count=-1,
    (p,b)=>b.enemySlots[0]=null,(p,b)=>delete b.antiAir.profiles[1],
    (p,b)=>b.status='unknown',p=>p.status='unknown',p=>p.blockingReasonCodes=['blocked'],
    (p,b,o)=>o.smokeLevel=4,(p,b,o)=>o.landBaseState={counts:{}}
  ]){
    const p=prep(2),b=p.landBase,o={};b.waves[1]=structuredClone(b.waves[0]);
    assert(compiler.compile(p,o));damage(p,b,o);
    assert.equal(compiler.compile(p,o),null,String(damage));
  }
  assert.deepEqual(compiler.compile(a),compile(a));
});

test('unrecognized layouts and damaged group lengths cannot seed the cache',t=>{
  const compiler=routeTemplates().compiler(),p=prep(1),table=compile(p);
  const base=table[table[CONTROL+1]+20];
  const calls=t.mock.method(packet,'compile');
  for(const at of [1,CONTROL+1,base,base+5]){
    const bad=table.slice();bad[at]=0;
    calls.mock.mockImplementationOnce(()=>bad);
    assert.equal(compiler.compile(p),null);
  }
  assert.deepEqual(compiler.compile(prep(2)),compile(prep(2)));
});

test('journey slot indices are rebuilt even when the target node shares a wave table',t=>{
  const cache=routeTemplates(),calls=t.mock.method(packet,'compile');
  for(const n of [1,2]){
    const first=prep(1,multi,n===1?0:2),target=prep(n),path=['A','Q'];first.nodeId='A';
    const steps=[first,target].map((prep,i)=>({id:path[i],prep,alternatives:[],target:i===1,
      ammo:1,supplyBefore:{fuel:1}}));
    const context={path,steps,fleet:first.allies},expected=routePacket(context,7,2,{compile});
    const result=routePacket(context,7,2,cache.compiler());
    assert.equal(result.identity.bases.indexOf(packet.baseKeys(target)[0]),n===1?0:4);
    assert.deepEqual(result.data,expected.data);
  }
  assert.equal(calls.mock.calls.filter(c=>c.arguments[0].nodeId==='Q').length,1);
});
