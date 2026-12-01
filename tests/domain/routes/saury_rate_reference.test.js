'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {points,observations}=require('../../../src/domain/routes/saury_rate_reference');
const {displayAreas,nodes}=require('../../../src/domain/routes/saury');
test('community S-win references cover displayed maps without presenting them as fresh-ground rates',()=>{
  for(const area of displayAreas){
    assert.deepEqual(points(area).map(p=>p.node),nodes[area]);
    for(const point of points(area)){
      assert.equal(point.kind,'community');assert(point.drops>0&&point.drops<=point.total);
      assert.equal(point.rate,point.drops/point.total);
    }
  }
  assert.equal(observations.rank,'S');
});
test('recent confirmed local observations replace the community reference only when sufficient',()=>{
  const field={points:[{node:'J',rate:2/3,total:3,interval:[20,94]},
    {node:'K',rate:null,total:2},{node:'L',rate:0,total:3,possiblyDepleted:true}]};
  const result=points('3-2',field);
  assert.equal(result[0].kind,'local');assert.equal(result[0].rate,2/3);
  assert.equal(result[1].kind,'community');assert.equal(result[2].possiblyDepleted,true);
  assert.equal(points('3-2',field,'read error')[0].kind,'community');
});
