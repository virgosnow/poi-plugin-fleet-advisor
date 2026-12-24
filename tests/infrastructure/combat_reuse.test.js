'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {cases}=require('../../tools/bench/combat-cases.cjs');
const {combinedCases}=require('../../tools/bench/combined-cases.cjs');
const {dayCases}=require('../../tools/bench/day-cases.cjs');
const packet=require('../../native/combat/packet.cjs');
const {createReuse}=require('../../native/combat/reuse.cjs');

function check(cache,{prepared,options}){
  const expected=packet.compile(prepared,options);
  assert(expected instanceof Uint32Array);
  const table=cache.compile(prepared,options);
  assert.deepEqual(table,expected);
  return table;
}

test('full table hits skip compilation and never share input or output storage',t=>{
  const cache=createReuse(),c=cases()[4],original=structuredClone(c);
  const expected=packet.compile(c.prepared,c.options),compile=t.mock.method(packet,'compile');
  const first=cache.compile(c.prepared,c.options);
  assert.deepEqual(first,expected);assert.deepEqual(c,original);
  first.fill(0);c.prepared.allies[0].fire+=20;c.options.initialHp[1]--;
  const hit=cache.compile(original.prepared,original.options);
  assert.deepEqual(hit,expected);assert.notEqual(hit.buffer,first.buffer);
  structuredClone(hit,{transfer:[hit.buffer]});
  assert.deepEqual(cache.compile(original.prepared,original.options),expected);
  assert.equal(compile.mock.callCount(),1);assert.equal(cache.stats.table.hits,2);
  const changed=cache.compile(c.prepared,c.options);
  assert.notDeepEqual(changed,expected);assert.equal(compile.mock.callCount(),2);
  assert.deepEqual(changed,packet.compile(c.prepared,c.options));
});

test('same bucket and mutable references still require all nested battle and route dependencies',()=>{
  const cache=createReuse(),c=cases()[4];
  let last=check(cache,c);
  for(const edit of [p=>p.allies[0].fire+=20,p=>p.foes[0].armor+=.2,p=>p.ownFormation='lineAbreast',
    (p,o)=>o.ammoByShip[0]=.15,(p,o)=>o.fuelByShip[1]=.05,(p,o)=>o.conditions[1]=1,
    (p,o)=>o.initialHp[1]--,p=>p.allies[0].hp=60]){
    edit(c.prepared,c.options);
    const next=check(cache,c);assert.notDeepEqual(next,last,String(edit));last=next;
  }
  assert.equal(cache.stats.table.hits,0);assert.equal(cache.stats.scratch.misses,2);
  assert(cache.stats.damage.hits>0);
  const sub=cases()[1],before=check(cache,sub);
  sub.prepared.allies[0].asw.penetration=Math.sqrt(7);
  assert.notDeepEqual(check(cache,sub),before);
  const carrier=dayCases()[0],proficient=check(cache,carrier);
  carrier.prepared.ownAir[0].attacks[0].proficiencyRank=0;
  assert.notDeepEqual(check(cache,carrier),proficient);
});

test('different fits reuse scratch, damage and actor rows without reusing packet-local offsets',()=>{
  const cache=createReuse(),c=combinedCases().find(c=>c.name==='fleet-air-disadvantage');
  // Keep a fractional armor curve common to both fits. Integral armor at
  // full ammo uses a three-word instruction instead of a cached curve.
  c.prepared.allies[1].armor+=.25;
  const first=check(cache,c),cold=cache.stats;
  c.prepared.allies[0].armor+=.5;
  const next=check(cache,c),warm=cache.stats;
  assert.notDeepEqual(first,next);assert.equal(warm.table.hits,0);
  for(const kind of ['scratch','damage','actor'])assert(warm[kind].hits>cold[kind].hits,kind);
  check(cache,structuredClone(c));
  const hit=cache.stats;assert.equal(hit.table.hits,1);
  for(const kind of ['scratch','damage','actor'])assert.deepEqual(hit[kind],warm[kind]);
});

test('rejects are not memoized, including rejects after templates have been built',()=>{
  const cache=createReuse(),{prepared:p}=cases()[0];
  for(let i=0;i<2;i++){
    assert.equal(cache.compile(p,{trace:[]}),null);
    assert.equal(cache.compile({...p,ownDay:[]}),null);
  }
  assert.equal(cache.stats.entries,0);assert.equal(cache.stats.bytes,0);
  assert.equal(cache.stats.table.misses,4);assert.equal(cache.stats.scratch.misses,2);
  const expected=cache.compile(p);
  assert.equal(cache.compile(p,{ammo:NaN}),null);
  assert.deepEqual(cache.compile(p,{}),expected);assert.equal(cache.stats.table.hits,1);
});

test('hidden properties, accessors and non-plain options cannot alias plain data',()=>{
  const cache=createReuse(),{prepared:p}=cases()[0];
  const ordinary=cache.compile(p);
  for(const o of [Object.create({ammo:.1}),Object.defineProperty({},'ammo',{value:.1}),
    {get ammo(){return .1;}},new Proxy({},{get:(obj,key)=>key==='ammo'?.1:undefined})]){
    assert.notDeepEqual(check(cache,{prepared:p,options:o}),ordinary);
  }
  assert.equal(cache.stats.table.hits,0);assert.equal(cache.stats.table.entries,1);
});

test('recent table hits survive eviction while an older sibling is rebuilt',()=>{
  const [c]=cases(),probe=createReuse();
  const at=hp=>({prepared:c.prepared,options:{initialHp:[hp,30]}});
  check(probe,at(29));check(probe,at(28));
  const cache=createReuse({maxBytes:probe.stats.bytes});
  for(const hp of [29,28,29,27,29])check(cache,at(hp));
  assert.equal(cache.stats.table.hits,2);assert.equal(cache.stats.evictions,1);
  check(cache,at(28));assert.equal(cache.stats.table.misses,4);
});

test('shared byte and entry budgets evict old data, bypass oversized items and reset on clear',()=>{
  const [a,b]=cases();
  for(const maxBytes of [0,1]){
    const tiny=createReuse({maxBytes});check(tiny,a);check(tiny,a);
    assert.equal(tiny.stats.entries,0);assert.equal(tiny.stats.bytes,0);assert(tiny.stats.bypasses>0);
  }
  const probe=createReuse();check(probe,a);check(probe,b);
  for(const limits of [{maxEntries:1},{maxBytes:probe.stats.bytes-1}]){
    const cache=createReuse(limits),empty=cache.stats;
    for(const c of [a,b,a]){
      check(cache,c);
      const s=cache.stats,layers=[s.table,s.scratch,s.damage,s.actor];
      assert(s.entries<=s.maxEntries);assert(s.bytes<=s.maxBytes);
      assert.equal(s.entries,layers.reduce((n,v)=>n+v.entries,0));
      assert.equal(s.bytes,layers.reduce((n,v)=>n+v.bytes,0));
    }
    assert(cache.stats.evictions>0);
    const snapshot=cache.stats;snapshot.table.hits=1000;assert.notEqual(cache.stats.table.hits,1000);
    cache.clear();assert.deepEqual(cache.stats,empty);
    check(cache,a);assert.equal(cache.stats.table.hits,0);assert.equal(cache.stats.scratch.hits,0);
  }
});
