'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture');
const plans=require('../../src/domain/routes/route_plans');
const victory=require('../../src/recommendation/boss_victory');
const {worthTrial,alternatives}=require('../../src/recommendation/loadout/saiun');

test('compare T disadvantage to reverse with sufficient sampled Boss visits',()=>{
  const screen=(visits,wins)=>worthTrial({disadvantage:{visits,wins},reverse:{visits:100,wins:95}});
  assert(!worthTrial());
  assert(!screen(15,3));
  assert(!screen(100,91));
  assert(screen(100,90));
  assert(!screen(100,97));
});
test('Saiun uses available inventory, respects holds and keeps the only attack plane',()=>{
  const store=fixture(),ship={id:1,slots:[11,12,13,-1],ex:-1},scheme={fleet:1,ships:[ship]};
  Object.assign(store.const.$ships[1],{api_stype:7,api_maxeq:[24,12,3,0],api_slot_num:4});
  store.const.$shipTypes[7]={api_equip_type:{9:1}};
  const gear=(id,type,name)=>{
    const master={api_id:id,api_type:[0,0,type,type],api_name:name};
    store.info.equips[id]={api_slotitem_id:id};
    store.const.$equips[id]=master;
    return {id,master};
  };
  gear(11,8);gear(12,6);gear(13,9);
  const transport=gear(20,9,'彩雲(輸送用分解済)'),recon=gear(21,9,'彩雲（偵四）');
  const fits=(inventory,keep)=>[...alternatives(store,scheme,inventory,[{id:1,keep}])].map(s=>s.ships[0].slots);
  assert.deepEqual(fits([transport]),[]);
  assert.deepEqual(fits([transport,recon]),[[11,12,21,-1],[11,21,13,-1]]);
  assert.deepEqual(fits([recon],{1:true,2:true}),[]);
  store.info.ships[1].api_slot=[11,12,21,-1];
  store.info.ships[1].api_onslot=[24,12,0,0];
  assert.deepEqual(fits([recon]),[[11,21,13,-1]]);
  ship.slots[1]=21;
  assert.deepEqual(fits([gear(22,9,'彩雲')]),[]);
});
test('only a matched, completed refit improving both conditional S and total can win',t=>{
  t.mock.method(plans,'fleetPaths',()=>[['K']]);
  t.mock.method(plans,'optionPlanning',()=>({chance:{probability:1}}));
  const fit=(name,id)=>({name,row:{scheme:{fleet:1,ships:[{id:1,slots:[id],ex:-1}]},route:{area:'4-4',probability:1}}});
  const run=(arrivals,wins,timeout=false,badWins=2)=>{
    const calls=[[],[]];
    const result=victory.choosePlan({}, {},[fit('base',1)],null,victory.objective([],'4-4',null,'K'),{
      batches:16,saiunFits:()=>[fit('saiun',2)],assess:({report,seed,samples})=>{
        const trial=report.scheme.ships[0].slots[0]===2;
        calls[Number(trial)].push(seed);
        return {refinementTimedOut:trial&&timeout,diagnostics:{journeys:{samples},
          cost:{fuel:6400,ammo:6400,repairFuel:0,steel:0,buckets:0},
          target:{id:'K',visits:trial?arrivals:50,sVictories:trial?wins:40,
            engagements:{disadvantage:{visits:5,wins:badWins},reverse:{visits:15,wins:12}}}}};
      }});
    if(badWins===2)assert.deepEqual(calls[1],calls[0]);
    else assert.equal(calls[1].length,0);
    return result.questPlan.name;
  };
  assert.equal(run(50,42),'saiun');
  assert.equal(run(20,19),'base');
  assert.equal(run(60,48),'base');
  assert.equal(run(50,44,true),'base');
  assert.equal(run(50,44,false,4),'base');
});
