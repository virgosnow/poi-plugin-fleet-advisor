'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fit}=require('../../src/ui/practice/training_portraits');

test('training portraits fit full size, small size and a single overflow count',()=>{
  assert.deepEqual(fit(5,376),{compact:false,visible:5});
  assert.deepEqual(fit(5,375.9),{compact:true,visible:5});
  assert.deepEqual(fit(5,296),{compact:true,visible:5});
  assert.deepEqual(fit(5,295.9),{compact:true,visible:4});
  assert.deepEqual(fit(9,492),{compact:false,visible:6});
  assert.deepEqual(fit(9,491.9),{compact:false,visible:5});
  assert.deepEqual(fit(9,86),{compact:true,visible:1});
  assert.deepEqual(fit(9,85.9),{compact:true,visible:0});
});
