'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {cheaperBattleships}=require('../../src/recommendation/route_economy');
const hull=(id,stype,cost,slots=4,power=100)=>({id,stype,fuel:cost/2,ammo:cost/2,power,
  ship:{api_ship_id:id},master:{api_slot_num:slots,api_yomi:`ship${id}`}});
const rows=[hull(1,10,700,5),hull(2,7,80),hull(3,6,80),hull(4,3,60),hull(5,2,40),hull(6,2,40)];
const options={score:r=>r.power,lockedIds:new Set()};
test('matched economy trials keep the escort order and invite at most two lower-cost battleships',()=>{
  const pool=[...rows,hull(7,10,250,4,200),hull(8,10,255,5,190),hull(9,10,255,5,195),hull(10,9,150,5,300)];
  const proposals=cheaperBattleships(rows,pool,options);
  assert.deepEqual(proposals.map(c=>c.row.id),[9,8]);
  for(const trial of proposals){assert.equal(trial.index,0);assert.deepEqual(trial.fleet.slice(1),rows.slice(1));}
  assert.equal(rows[0].id,1);
  assert.deepEqual(cheaperBattleships(rows,pool,{...options,lockedIds:new Set([1])}),[]);
});
test('unknown costs, duplicates and marginal savings do not enter the economic shortlist',()=>{
  const duplicate=hull(8,10,250);duplicate.master.api_yomi=rows[2].master.api_yomi;
  assert.deepEqual(cheaperBattleships(rows,[hull(7,10,551),duplicate,hull(9,10,0)],options),[]);
  assert.deepEqual(cheaperBattleships(rows,[hull(7,10,550)],options).map(c=>c.row.id),[7]);
  assert.deepEqual(cheaperBattleships([...rows,hull(10,2,0)],[hull(7,10,255)],options),[]);
});
