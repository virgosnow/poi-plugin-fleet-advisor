'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {estimateField,WINDOW_MS}=require('../../src/domain/routes/saury_field_estimate');
const now=Date.parse('2026-11-30T00:00:00Z');
const row=(i,fish,node='J',area='3-2',at=now-i)=>({area,node,fish,at});
test('field and node estimates need confirmed, recent samples and exclude other areas and unknown results',()=>{
  const rows=[row(1,1),row(2,0),row(10,null),row(11,1,'J','3-3')];
  let result=estimateField(rows,'3-2',now);
  assert.equal(result.status,'observing');assert.equal(result.earlyLevel,3);assert.equal(result.points[0].rate,null);
  result=estimateField([...rows,row(12,1)],'3-2',now);
  assert.equal(result.status,'active');assert.equal(result.points[0].rate,2/3);
  assert(result.points[0].interval[0]<67&&result.points[0].interval[1]>67);
  assert.equal(result.points.find(p=>p.node==='K').rate,null);
});
test('three confirmed misses trigger a tentative warning and a fresh catch clears it',()=>{
  const misses=Array.from({length:20},(_,i)=>row(30-i,0));
  const first=estimateField(misses.slice(0,1),'3-2',now);assert.equal(first.status,'observing');assert.equal(first.earlyLevel,3);
  const few=estimateField(misses.slice(0,2),'3-2',now);assert.equal(few.status,'observing');assert.equal(few.earlyLevel,2);
  const depleted=estimateField(misses.slice(0,3),'3-2',now);assert.equal(depleted.status,'possiblyDepleted');
  assert.equal(depleted.points[0].possiblyDepleted,true);
  assert.equal(depleted.points[0].interval[0],0);assert(depleted.points[0].interval[1]>0);
  const caught=estimateField([...misses,row(0,1)],'3-2',now);
  assert.equal(caught.status,'scarce');assert.equal(caught.points[0].possiblyDepleted,false);
});
test('missing or old observations use an explicitly assumed fresh field, without inventing a probability',()=>{
  const empty=estimateField([],'3-2',now);assert.equal(empty.status,'assumedUnfished');assert.equal(empty.rate,null);
  const rows=Array.from({length:20},(_,i)=>row(i,1,'J','3-2',now-WINDOW_MS-1-i));
  const old=estimateField(rows,'3-2',now);assert.equal(old.status,'assumedUnfished');assert.equal(old.points[0].stale,true);
  assert.equal(old.points[0].rate,null);
  assert.equal(estimateField([...rows,row(0,0)],'3-2',now).status,'observing');
});
