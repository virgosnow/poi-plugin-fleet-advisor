'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {adaptiveHullGroups}=require('../../src/recommendation/normal_route_search');
test('adaptive route groups retain every distinct path without changing the route',()=>{
  const paths=Array.from({length:15},(_,i)=>['start',String(i),'boss']);
  const option={key:'fallback',paths,phase:'gauge1'},before=JSON.stringify(option);
  const groups=adaptiveHullGroups(option);
  assert.equal(groups.length,12);assert(groups.every(group=>group.phase==='gauge1'&&group.nodes===group.paths[0]));
  assert.deepEqual(groups.flatMap(group=>group.paths).map(path=>path.join('>')).sort(),paths.map(path=>path.join('>')).sort());
  assert.equal(JSON.stringify(option),before);
});
