'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {advanceMorale}=require('../../../src/domain/combat/route_morale');
function after(conditions,{kind='battle',enemyHp=[0],mvpDamage,followupNight=false,loss=0}={}){
  const ownHp=conditions.map(()=>20);
  return advanceMorale(conditions,{kind,foes:enemyHp.map(()=>({hp:20}))},ownHp.map(hp=>hp+loss),
    {ownHp,enemyHp,mvpDamage,followupNight});
}
test('day entry, opening night and actual pursuit are debited once, then awards clamp to 100',()=>{
  const start=Object.freeze([97,30,29,1,null]);
  for(const kind of ['battle','asw','aerialCombat'])assert.deepEqual(after(start,{kind}),[100,31,24,4,null]);
  assert.deepEqual(after(start,{kind:'nightBattle'}),[100,32,31,4,null]);
  assert.deepEqual(after(start,{followupNight:true}),[99,29,22,4,null]);
});
test('awards use the active enemy count, flagship and unique overkill-inclusive MVP',()=>{
  const start=[49,49];
  assert.deepEqual(after(start,{enemyHp:[5,0,0,0,3],mvpDamage:[1,8]}),[52,59]); // A
  assert.deepEqual(after(start,{enemyHp:[0,0,0,3,4,5],mvpDamage:[8,8]}),[51,48]); // B, tied
  assert.deepEqual(after(start,{enemyHp:[20,20],mvpDamage:[0,0]}),[56,46]); // D, zero damage
  assert.deepEqual(after(start,{enemyHp:[19,20],loss:1}),[46,46]); // unresolved rank and MVP
});
test('air raids count current-battle losses only and give MVP to the flagship',()=>{
  const raid={kind:'aerialRaid',enemyHp:[20]};
  assert.deepEqual(after([49,49],raid),[63,50]);
  assert.deepEqual(after([49,49],{...raid,loss:1}),[56,46]);
});
