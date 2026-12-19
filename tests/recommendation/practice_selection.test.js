'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {choosePractice,remodelCandidate,remodelOrder,remodelPriority}=require('../../src/recommendation/practice_selection');

test('remodel priority needs a real next level and only upgrades one slot of the light fleet',()=>{
  const entry=(id,level,target,next='999')=>remodelCandidate({id,level,ship:{api_lv:level,api_ship_id:id},
    master:{api_aftershipid:next,api_afterlv:target}});
  assert.equal(entry(1,88,88),null);
  assert.equal(entry(1,89,88),null);
  assert.equal(entry(1,67,88),null);
  assert.equal(entry(1,84,88,'0'),null);
  assert.equal(entry(1,84,undefined),null);
  assert.equal(entry(1,1,5),null);
  const candidates=[entry(1,83,88),entry(2,27,30),entry(3,52,55)].sort(remodelOrder);
  assert.deepEqual(candidates.map(c=>c.row.id),[3,2,1]);
  const ships=(...ids)=>ids.map(id=>({id}));
  const priority=remodelPriority(ships(4,5,6),candidates);
  assert(priority(ships(4,5,3))>priority(ships(4,5,1)));
  assert.equal(priority(ships(3,4,5)),priority(ships(4,5,3)));
  assert.equal(priority(ships(3,2,5)),0);
  assert.equal(priority(ships(3,4)),0);
});

test('training choices cannot compound tolerances, cross the 90% floor or outrank a safer outfit',()=>{
  const candidate=(win,sa,mvp,targets=0)=>({result:{scheme:{ships:[{id:1}]}},targets,carriers:0,
    metrics:{winRate:win,saRate:sa,mvpRate:mvp,flagshipXp:100,netScore:100}});
  const safe=candidate(.98,.97,0),preferred=candidate(.96,.95,.5,1),risky=candidate(.94,.94,1,2);
  for(const rows of [[safe,preferred,risky],[risky,preferred,safe]])
    assert.equal(choosePractice(rows,1),preferred);
  const floor=candidate(.91,.9,0);
  assert.equal(choosePractice([floor,candidate(.89,.89,1,1)],1),floor);
  assert.equal(choosePractice([floor,candidate(.91,.89,1,1)],1),floor);
  assert.equal(choosePractice([safe,candidate(.97,.97,1)],1),safe);
  assert.equal(choosePractice([safe,candidate(.98,.96,1)],1),safe);
  assert.equal(choosePractice([{metrics:null}],1),null);
});

test('light training and automatic flagship choices share the same safety margin',()=>{
  const proposal=(flag,win,mvp,trainingValue)=>({result:{scheme:{ships:[{id:flag}]}},targets:0,carriers:0,
    metrics:{winRate:win,saRate:win,mvpRate:mvp,trainingValue,flagshipXp:100,netScore:100}});
  const heavy=proposal(1,1,.95,400),light=proposal(2,.999,.02,600),betterFlag=proposal(3,.99,.6,600);
  const risky=proposal(4,.96,.99,800);
  assert.equal(choosePractice([heavy,light,betterFlag,risky]),betterFlag);
  assert.equal(choosePractice([heavy,light,betterFlag,risky],2),light);
  assert.equal(choosePractice([heavy,light,betterFlag,risky],4),betterFlag);
});

test('cruiser flagship gun trial respects a held radar, inventory and the original draft',()=>{
  const store=require('../helpers/workbench_fixture')(), {flagshipGuns}=require('../../src/recommendation/loadout/practice_flagship');
  const ship=store.info.ships[1],master=store.const.$ships[1];
  Object.assign(ship,{api_nowhp:30,api_maxhp:30,api_karyoku:[30,30],api_soukou:[30,30],api_kyouka:[0,0,0,0,0],api_lucky:[20,99],api_slot:[-1,-1,-1,-1],api_onslot:[0,0,0,0]});
  Object.assign(master,{api_slot_num:4,api_maxeq:[0,0,0,0],api_stype:21,api_ctype:1,api_aftershipid:'0',api_taik:[30,40],api_houg:[10,30],api_raig:[10,40],api_souk:[10,30],api_leng:1});
  store.const.$shipTypes[21]={api_equip_type:{2:1,4:1,12:1}};
  for(const [id,type,rng,fire] of [[1,2,2,6],[2,2,2,5],[3,12,0,0],[4,2,3,8],[5,4,2,7],[6,4,2,7],[7,4,2,7]]){
  store.const.$equips[id]={api_id:id,api_name:'gun'+id,api_type:[0,0,type,type],api_leng:rng,api_houg:fire};
  store.info.equips[id]={api_id:id,api_slotitem_id:id,api_level:0};}
  const before={scheme:{fleet:1,ships:[{id:1,slots:[1,2,3,-1],ex:-1}]}};
  const result=flagshipGuns(store,before,{slots:[{id:1,keep:{2:true}}]});
  assert.deepEqual(result.scheme.ships[0].slots,[4,5,3,6]);
  assert.deepEqual(before.scheme.ships[0].slots,[1,2,3,-1]);
  assert.equal(flagshipGuns(store,before,{slots:[{id:1,keep:{0:true}}]}),null);
  assert.equal(flagshipGuns(store,before,{slots:[{id:1,keep:{3:true}}]}).scheme.ships[0].slots[3],-1);
});
