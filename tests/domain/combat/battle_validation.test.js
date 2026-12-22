'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {describe,historyPage}=require('../../../src/domain/combat/battle_validation');
function battle(id,rank,flagshipSunk){
  const nodes=[{node:'A',rank:'S',formation:[1]}];
  if(rank)nodes.push({node:'C',boss:true,rank,formation:[2],flagshipSunk});
  return {source:'live',mode:'sortie',match:'manual',fleet:1,area:'1-1',at:100+id,endAt:200+id,id:String(id),nodes,
    forecast:{model:'one',fleet:1,area:'1-1',at:99,samples:1024,eligible:true,paths:[['A','C']],targetNodes:['C'],target:'boss',
      nodes:[{id:'A',formation:'lineAhead'},{id:'C',formation:'doubleLine'}],routeProbability:.8,
      arrival:.75,sVictory:.5,aOrBetter:.6,bossS:2/3,flagship:1,landBases:[]}};
}
test('rank filters only affect reports; retain non-arrivals but not unknown results in their respective denominators',()=>{
  const rows=[battle(1,'S',true),battle(2,'A',false),battle(3),battle(4,'D')];
  const page=historyPage(rows,{rank:'D'});assert.equal(page.total,1);assert.equal(page.items[0].id,'4');
  assert.equal(page.eligible,4);assert.equal(page.matched,4);
  const rates=Object.fromEntries(page.calibration.map(r=>[r.metric,[r.count,r.actual,r.band]]));
  assert.deepEqual(rates,{arrival:[4,.75,7],sVictory:[4,.25,5],aOrBetter:[4,.5,6],bossS:[3,1/3,6],flagship:[2,.5,9]});
  assert.equal(page.calibration.find(r=>r.metric==='sVictory').bias,-.25);
  assert.equal(describe(rows[2]).outcome.rank,null);assert.equal(describe(rows[2]).outcome.arrived,false);
  const raid=battle(5,'S',false);assert.equal(describe(raid).outcome.flagship,false);
  delete raid.nodes[1].flagshipSunk;assert.equal(describe(raid).outcome.flagship,null);
});
test('separate model revisions and probability bands, use inclusive start and exclusive end, and sort newest first',()=>{
  const rows=[1,2,3,4].map(id=>battle(id,'B'));
  rows[1].forecast.model='two';rows[2].forecast.arrival=.02;rows[3].match='applied';
  const page=historyPage(rows,{area:'1-1',mode:'sortie',from:101,to:104,limit:1,offset:1});
  assert.equal(page.total,3);assert.equal(page.items[0].id,'2');assert.equal(page.calibration.filter(r=>r.metric==='arrival').length,3);
  assert.equal(historyPage(rows,{match:'applied'}).total,1);assert.equal(historyPage(rows,{area:'5-5'}).eligible,0);
});
test('incomplete, imported, mismatched and unsupported attempts never become negative examples',()=>{
  for(const [reason,change] of [
    ['import',r=>r.source='import'],['practice',r=>r.mode='practice'],['partial',r=>r.partial=true],['changed',r=>r.match='changed'],
    ['unmatched',r=>r.match='none'],['unverified',r=>r.forecast.at=r.at+1],['unverified',r=>r.forecast.samples=256],
    ['unverified',r=>r.forecast.eligible=false],['unsupported',r=>r.nodes[0].support=4],['unsupported',r=>r.combined=true],
    ['changed',r=>r.nodes[1].formation=[1]],['changed',r=>r.nodes[0].smoke=2],['changed',r=>r.nodes[0].airBaseWaves=1],
    ['changed',r=>r.forecast.landBases=[{targets:['C','C']}]],['ambiguous',r=>r.nodes[0].node=null],
    ['route',r=>r.nodes[0].node='B'],['incomplete',r=>r.nodes[1].rank=null]
  ]){
    const row=battle(1,'S');change(row);assert.equal(describe(row).outcome.reason,reason);
    assert.deepEqual(historyPage([row]).calibration,[]);
  }
  const deviation=battle(2);deviation.nodes.push({node:'B',rank:'A'});
  assert.equal(describe(deviation).outcome.eligible,true);deviation.forecast.routeProbability=1;
  assert.equal(describe(deviation).outcome.reason,'route');
});
test('passive 1-6 terminal needs no victory rank and contributes arrival only',()=>{
  const row=battle(1);row.area='1-6';row.nodes.push({node:'N'});
  Object.assign(row.forecast,{area:row.area,target:'N',targetNodes:['N'],paths:[['A','N']],sVictory:null,aOrBetter:null,bossS:null,flagship:null});
  assert.deepEqual(historyPage([row]).calibration.map(r=>[r.metric,r.actual]),[['arrival',1]]);
});

test('enemy combined battles do not bias the pool toward retreats, and the observed base IDs must match',()=>{
  const row=battle(1,'A',true);row.combined=true;
  Object.assign(row.nodes[1],{combined:true,enemyCombinedOnly:true,airBaseWaves:2,airBaseIds:[2,2]});
  row.forecast.landBases=[{rid:2,targets:['C','C']}];row.forecast.aOrBetter=null;
  const page=historyPage([row]);assert.equal(page.eligible,1);assert(!page.calibration.some(r=>r.metric==='aOrBetter'));
  row.nodes[1].airBaseIds=[1,1];assert.equal(describe(row).outcome.reason,'changed');
  row.ownCombined=true;assert.equal(describe(row).outcome.reason,'unsupported');
});
