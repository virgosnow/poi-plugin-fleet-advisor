'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {compareRoutes}=require('../../src/infrastructure/workers/route_forecasts');
const {EventEmitter}=require('node:events');
test('forecast lanes preserve independent checkpoints and order including replay on a child failure',async()=>{
  const {store,...input}=require('../helpers/air_support_fixture')();
  const rows=[{...input,samples:256,checkpoints:{}},{...input,samples:256,checkpoints:{},seed:5},{},{option:{}},null];
  const serial=await compareRoutes(store,structuredClone(rows),1,()=>assert.fail('serial'));
  const stable=values=>values.map(({elapsedMs,...value})=>value);
  assert.deepEqual(stable(await compareRoutes(store,structuredClone(rows),2)),stable(serial));
  let ended=0;
  const recovered=await compareRoutes(store,structuredClone(rows),8,()=>{
    const child=new EventEmitter();
    child.terminate=async()=>{ended++;};
    queueMicrotask(()=>child.emit('exit',1));return child;
  });
  assert.equal(ended,3);
  assert.deepEqual(stable(recovered),stable(serial));
});
