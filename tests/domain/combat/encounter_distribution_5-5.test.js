'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {distribution,choose}=require('../../../src/domain/combat/encounter_distribution');
const {routeEncounters}=require('../../../src/domain/combat/combat_encounters');
const {encounterStage}=require('../../../src/domain/combat/encounter_stage');
const store=level=>({info:{basic:{api_level:level}}});
const sample=(id,stage,level=112)=>distribution(store(level),'5-5',{id,kind:'battle'},stage);

test('5-5 stage, HQ and query metadata remain aligned with every ordered fleet and formation',()=>{
  const totals={P:[[775,2800],[775,2800],[136,173]],S:[[1233,7607],[238,1825],[368,1643]]};
  for(const [i,stage] of ['before','final','after'].entries()){
    const {nodes}=routeEncounters({area:'5-5',routePaths:[{nodes:['P','S']}],mapPreview:{nodes:[{id:'P'},{id:'S'}]},encounterStage:stage});
    for(const node of nodes)for(const level of [110,112,119,120]){
      const d=distribution(store(level),'5-5',node,stage);
      assert.equal(d.total,totals[node.id][i][Number(level===120)]);
      assert.equal(d.range,level===120?'120-120':'110-119');
      assert.equal(d.stage,stage);
      assert.equal(d.sampleStage,node.id==='P'&&stage!=='after'?'beforeClear':stage);
      const url=new URL(d.source),q=url.searchParams;
      assert.equal(url.pathname,`/api/routing/maps/5-5/nodes/${node.id}/enemycomps`);
      assert.equal(`${q.get('minHqLevel')}-${q.get('maxHqLevel')}`,d.range);
      assert.equal(q.get('cleared'),stage==='after'?'1':'0');
      assert.equal(q.get('minGaugeLevel'),({before:'2',final:'1'})[d.sampleStage]??null);
      assert.equal(q.get('maxGaugeLevel'),({before:'5',final:'1'})[d.sampleStage]??null);
      const expected=node.formations.flatMap(f=>f.formation.map(name=>[f.ships.map(s=>s.apiId),name]));
      assert.deepEqual(d.rows.map(({formation:f})=>[f.ships.map(s=>s.apiId),f.formation[0]]),expected);
      let sum=0;
      for(const {count,formation} of d.rows){
        assert.equal(formation.source,'kcnav');assert.equal(formation.formation.length,1);
        assert.equal(choose(d,()=>(sum+0.5)/d.total),formation);
        sum+=count;
      }
      assert.equal(sum,d.total);
    }
  }
});

test('5-5 non-elite Re and boss variants retain the observed counts, including separate formations',()=>{
  const p=sample('P','before'),s=sample('S','final');
  assert.equal(p.rows.filter(r=>r.formation.ships[0].apiId===1561).reduce((n,r)=>n+r.count,0),351);
  assert.deepEqual(p.rows.map(r=>r.count),[51,65,45,112,78,135,84,126,79]);
  assert.deepEqual(s.rows.map(r=>r.count),[25,41,50,54,22,46]);
  assert.deepEqual(sample('S','before').rows.map(r=>r.count),[105,191,192,319,117,309]);
  assert.deepEqual(sample('S','after').rows.map(r=>r.count),[113,125,130]);
});

test('5-5 rejects unknown monthly progress, unsupported HQ, and incomplete or divergent enemy pools',()=>{
  const historical=encounterStage({info:{maps:{55:{api_cleared:1}}}},'5-5');
  for(const id of ['P','S']){
    for(const level of [109,121,null,'112',112.5])assert.equal(sample(id,'before',level),null);
    for(const stage of [historical,'notCleared','beforeClear',undefined])assert.equal(sample(id,stage),null);
  }
  assert.equal(sample('K','before'),null);
  const {nodes:[p]}=routeEncounters({area:'5-5',routePaths:[{nodes:['P']}],mapPreview:{nodes:[{id:'P'}]},encounterStage:'before'});
  for(const change of [f=>f.pop(),f=>f.push(f[0]),f=>f[0].ships.reverse(),f=>f[0].ships[0].status='unknown',
    f=>f[0].formation.push('複縦'),f=>f[0].escort.push(f[0].ships[0])]){
    const node=structuredClone(p);change(node.formations);
    assert.equal(distribution(store(112),'5-5',node,'before'),null);
  }
});
