'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const packet=require('../../native/combat/packet.cjs');
const {routeTemplates}=require('../../native/combat/route_templates.cjs');
const {routePacket}=require('../../native/combat/route_packet.cjs');
const {cases,extraCases}=require('../../tools/bench/combat-cases.cjs');
const {combinedCases}=require('../../tools/bench/combined-cases.cjs');
const {dayCases}=require('../../tools/bench/day-cases.cjs');
const {nightCases}=require('../../tools/bench/night-cases.cjs');
const {capitalGroundCases}=require('../../tools/bench/ground-cases.cjs');
const {jetCases}=require('../../tools/bench/jet-cases.cjs');
const {salvoCases}=require('../../tools/bench/salvo-cases.cjs');
const {enemyCombinedCases}=require('../../tools/bench/enemy-combined-cases.cjs');
const {unionDayCases}=require('../../tools/bench/union-day-cases.cjs');

const fixtures=new Map([...cases(),...extraCases(),...combinedCases(),...dayCases(),...nightCases(),
  ...capitalGroundCases(),...jetCases(),...salvoCases(),...enemyCombinedCases(),...unionDayCases()]
  .map(c=>[c.name,c]));

function equalWords(actual,expected,label){
  assert(actual instanceof Uint32Array,label);
  assert.equal(actual.length,expected.length,label);
  const i=actual.findIndex((word,index)=>word!==expected[index]);
  if(i!==-1)assert.equal(actual[i],expected[i],`${label}, word ${i}`);
}

function check(compiler,p,options,conditions){
  // No reuse, even for repeated vectors. Compile the oracle before touching the candidate.
  const tables=conditions.map((values,i)=>{
    const table=packet.compile(p,{...options,conditions:values});
    assert(table instanceof Uint32Array,`full compile rejected tier ${i}`);
    return table;
  });
  const result=compiler.compileMorale(p,options,conditions);
  assert(result,'compileMorale rejected a supported preparation');
  const {first,overlays}=result;
  equalWords(first,tables[0],'first');
  assert(overlays instanceof Uint32Array);
  assert.equal(overlays[0],tables.length);
  // FAP1 stores exclusive ends in words. Each tier patches the first table, not its predecessor.
  let pos=tables.length;
  for(let tier=1;tier<tables.length;tier++){
    const end=overlays[tier],restored=first.slice();
    assert(end>=pos&&end<=overlays.length&&(end-pos)%2===0,`tier ${tier} bounds`);
    let last=0;
    while(pos<end){
      const index=overlays[pos++],value=overlays[pos++];
      assert(index>last&&index<first.length,`tier ${tier} offset ${index} after ${last}`);
      assert.notEqual(value,first[index],`tier ${tier} redundant patch at ${index}`);
      restored[index]=value;
      last=index;
    }
    equalWords(restored,tables[tier],`tier ${tier}`);
  }
  assert.equal(pos,overlays.length,'trailing overlay words');
}

for(const name of ['surface-range-shuffle','smoke-3-asw-range-shuffle','mixed-night-scratch-7-2-g',
  'smoke-1-air-6-5-G-cutin','night-start-5-3-i','carrier-battleship-day','fleet-air','capital-mixed',
  'carrier-night-followup','capital-ground','capital-ground-opening-night','jet-lbas-air',
  'yamato-followup-night','enemy-union-asw','union-contact','union-night-carrier','union-base-salvo']){
  test(`morale overlays match independent full tables: ${name}`,()=>{
    const {prepared:p,options:{conditions:_,...options}}=fixtures.get(name);
    const levels=p.combined?[20,29,33,50,53]:[20,29,33,53];
    check(routeTemplates().compiler(),p,options,levels.map(level=>p.allies.map(()=>level)));
  });
}

for(const name of ['surface-range-shuffle','smoke-1-air-6-5-G-cutin','union-contact']){
  test(`same first tier with mixed, repeated and unreachable tiers: ${name}`,()=>{
    const compiler=routeTemplates().compiler(),{prepared:p}=fixtures.get(name);
    const a=[20,29,33,33,20,53],b=[29,29,33,33,29,53],c=[33,33,33,33,29,53];
    const d=[53,53,33,53,29,53];
    const mixed=p.combined?[a,b,c,[50,50,33,50,29,53],d]:[a,b,c,d];
    const repeated=p.combined?[a,b,c,c,c]:[a,b,c,c];
    const options={fuel:.45,engagement:.8};
    check(compiler,p,options,mixed);
    check(compiler,p,options,repeated.map(row=>row.slice()));
    check(compiler,p,options,mixed.map(()=>a.slice()));
    check(compiler,p,{...options,smokeLevel:2,fuelByShip:[.2,.4,.6,.8,.9,1]},mixed);
    check(compiler,p,options,mixed.map(row=>row.slice())); // Revisit the first cached variant.
  });
}

test('one full build covers all tiers; returned overlays and headers never alias the cache',t=>{
  // Compare two independent admissions. V8 may encode an original packed
  // array and its structured clone differently even when values are equal.
  const p=structuredClone(fixtures.get('union-contact').prepared),cache=routeTemplates(),compiler=cache.compiler();
  const levels=[19,29,33,50,53].map(n=>p.allies.map(()=>n));
  const before=levels.map(conditions=>packet.compile(p,{conditions}));
  const calls=t.mock.method(packet,'compile');
  const a=compiler.compileMorale(p,{},levels);
  assert.equal(calls.mock.callCount(),1);
  a.first.fill(0);a.overlays.fill(0);
  const b=cache.compiler().compileMorale(structuredClone(p),{},levels);
  assert.equal(calls.mock.callCount(),1);
  const tables=require('../../native/combat/morale_tables.cjs').materialize(b.first,b.overlays);
  assert.deepEqual(tables,before);
  cache.clear();compiler.compileMorale(p,{},levels);
  assert.equal(calls.mock.callCount(),2);
  levels.at(-1)[0]=101;assert.equal(compiler.compileMorale(p,{},levels),null);
});

test('unsupported options do not produce a partial morale table',()=>{
  const {prepared:p}=fixtures.get('surface-range-shuffle');
  const conditions=[20,29,33,53].map(level=>p.allies.map(()=>level)),options={smokeLevel:4};
  assert.equal(packet.compile(p,{...options,conditions:conditions[0]}),null);
  assert.equal(routeTemplates().compiler().compileMorale(p,options,conditions),null);
});

for(const [version,next] of [[1,'yamato-day'],[2,'union-yamato']]){
  test(`FAP1 v${version} frame matches default compilation after a salvo: ${next}`,()=>{
    const preps=['yamato-followup-night',next].map(name=>fixtures.get(name).prepared);
    const fleet=preps[0].allies.map((s,i)=>({...s,condition:[20,29,33,49,50,53][i]}));
    const path=['A','B'];
    const steps=preps.map((prep,i)=>({id:path[i],prep,alternatives:[],target:i===1,
      ammo:i?.45:1,supplyBefore:{fuel:i?.65:1}}));
    const context={fleet,steps,path};
    const expected=routePacket(context,7,2);
    assert.equal(expected.data[1],version);
    assert(expected.rows.some(row=>row.ammoByShip));
    const cache=routeTemplates();
    for(const label of ['cold','warm']){
      const actual=routePacket(context,7,2,cache.compiler());
      equalWords(actual.data,expected.data,`${label} route frame`);
    }
  });
}
