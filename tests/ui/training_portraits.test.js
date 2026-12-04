'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fit,syncSparkles}=require('../../src/ui/practice/training_portraits');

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

test('a newly mounted sparkling training portrait joins the existing clock without altering other animations',()=>{
  const star={animationName:'paa-portrait-sparkle',startTime:1220},other={animationName:'another-effect',startTime:1220};
  const node={dataset:{sparkled:'true'},getAnimations(options){assert.deepEqual(options,{subtree:true});return [star,other];}};
  syncSparkles(node);assert.equal(star.startTime,0);assert.equal(other.startTime,1220);
  syncSparkles(null);syncSparkles({dataset:{}});
  syncSparkles({dataset:{sparkled:'true'},getAnimations:()=>[]}); // reduced motion
});
