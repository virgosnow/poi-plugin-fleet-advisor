'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createScoreTable,withScoreTable,equipmentValue,rankGuns}=require('../../src/recommendation/loadout/combat_value');
const {PerformanceTrace}=require('../../src/shared/performance_trace');
const {CalculationCache,withCalculationCache}=require('../../src/shared/calculation_cache');
const {withEquipmentIndexCache}=require('../../src/domain/fleet/equipment_planner');

function fixture(){
  const store=require('../helpers/workbench_fixture')(),items=[];
  for(const [i,[mid,cls,type]] of [[543,38,2],[569,91,2],[646,2,10],[592,37,9],[545,78,11],[147,1,2],[458,79,13],[293,74,2]].entries()){
    const id=i+1;
    store.const.$ships[mid]={...store.const.$ships[id],api_id:mid,api_ctype:cls,api_stype:type,api_aftershipid:'0',api_slot_num:5};
    store.const.$shipTypes[type]={api_equip_type:{1:1,12:1,21:1}};
    Object.assign(store.info.ships[id],{api_ship_id:mid,api_slot:Array(5).fill(-1),api_slot_ex:-1,api_onslot:Array(5).fill(0)});
  }
  store.const.$ships[89]={api_aftershipid:'440'};store.const.$ships[440]={api_aftershipid:'545'};
  function add(id,type,star=0,icon=type,stats={}){
    const master=store.const.$equips[id]??={api_id:id,api_name:`gear${id}`,api_type:[0,0,type,icon],
      api_houg:type===1?3:0,api_tyku:0,api_saku:0,api_houm:1,api_tais:2,...stats};
    const iid=1000+items.length;
    store.info.equips[iid]={api_id:iid,api_slotitem_id:id,api_level:star};
    items.push({id:iid,master});return iid;
  }
  add(267,1);add(267,1);add(579,1,6);add(28,12,0,11,{api_saku:5});add(124,13,0,11,{api_houm:8});
  add(315,12,0,11,{api_tyku:2});add(173,21);add(389,14);add(326,25);add(503,3);add(244,6,10);
  add(285,5,10);add(285,5);add(293,5);add(458,5,2);add(461,5,3);add(461,5,4);add(268,14,7);add(402,15);
  add(410,13,0,12,{api_saku:5});add(33,17,0,11,{api_saku:5});
  add(284,1,0,1,{api_name:'5inch単装砲 Mk.30'});add(313,1,0,1,{api_name:'5inch単装砲 Mk.30改'});
  return {store,items,add};
}
function traced(fn){
  const trace=new PerformanceTrace({level:'stages'}),result=trace.run(fn);
  return {result,hits:trace.counters['loadout.table.hit']||0,misses:trace.counters['loadout.table.miss']||0};
}

test('shared scores exactly match direct evaluation for repeated guns, stars, required partners, ASW and expansion',()=>{
  const {store,items}=fixture(),table=createScoreTable(store);
  const first=table.prepare([[1,2],[2,3]]),both=table.prepare([[2,3,4,5,6,7],[8]]);
  assert.equal(first.blocks.length,1);assert.equal(both.blocks.length,2);assert.equal(first.blocks[0],both.blocks[0]);
  assert.equal(table.prepare([[1],[8]]),both);assert.equal(both.groups.length,items.length-1);
  assert(both.blocks[0].totals.buffer instanceof SharedArrayBuffer);
  const contexts=[[],[0],[0,1,3],[3,4,6,1],[2,2],[7,8,7],[8],[11,12],[14,15],[14,16],[17,18],[13,19],[13,20],
    [21],[21,21],[22,22,21],[0,3,4,6,7]];
  const run=s=>withEquipmentIndexCache(s,()=>{
    const result=[];
    for(let id=1;id<=8;id++)for(const [i,outfit] of contexts.entries()){
      const ids=outfit.map(k=>items[k].id),slot=i%3===0?'ex':i%5;
      const slots=Array(5).fill(-1),ex=slot==='ex'?-1:ids.pop()??-1;
      for(let j=0;j<5;j++)if(slot!==j)slots[j]=ids.pop()??-1;
      for(const item of items)for(const asw of [false,true])result.push(equipmentValue(s,{id,slots,ex},item,slot,
        {air:i%4*.25,asw,los:!!(i%2),auxiliary:item.master.api_type[2]>=12}));
    }
    return result;
  });
  const expected=run(store),worker=structuredClone(store);
  const actual=traced(()=>withScoreTable(worker,structuredClone(both),()=>run(worker)));
  assert.deepEqual(actual.result,expected);assert.equal(actual.hits,expected.length);assert.equal(actual.misses,0);
});

test('surface, AA, accuracy and ASW icon predicates remain independent in both insertion directions',()=>{
  const {store,items}=fixture(),table=createScoreTable(store).prepare([[1,2,4,8]]);
  const read=(id,gear,radar,asw=false)=>equipmentValue(store,{id,slots:[-1],ex:items[radar].id},items[gear],0,{asw,air:1});
  const run=()=>[read(8,13,19,true),read(8,13,20,true),read(8,13,19),read(8,13,20),read(8,13,3,true),
    read(2,5,3),read(2,5,5),read(4,9,4),read(4,9,5),read(1,3,0),read(1,3,6)];
  const expected=run(),actual=traced(()=>withScoreTable(store,table,run));
  assert.deepEqual(actual.result,expected);assert.equal(actual.hits,expected.length);
  assert.equal(expected[0]-expected[2],2);assert.equal(expected[1]-expected[3],3);
  assert(expected[4]>expected[0]);assert(expected[5]>expected[6]);assert(expected[7]>expected[8]);assert(expected[9]>expected[10]);
});

test('unknown gear, incomplete hulls, uncovered contexts and changed radar facts fall back without retrying the callback',()=>{
  const {store,items,add}=fixture(),noStar=add(267,1),unknown=add(9999,12);
  delete store.info.equips[noStar].api_level;delete store.const.$ships[646].api_ctype;delete store.const.$ships[592].api_aftershipid;
  const driver=createScoreTable(store);assert.equal(driver.prepare([[3,4]]),null);
  const table=driver.prepare([[1,3,4]]);
  const read=(s,id=1,ex=items[3].id,item=items[0])=>equipmentValue(s,{id,slots:[-1],ex},item,0,{asw:true});
  const run=()=>[read(store,1,noStar),read(store,1,unknown),read(store,2),read(store,3),read(store,4),read(store,1,-1,items.at(-2))];
  assert.deepEqual(traced(()=>withScoreTable(store,table,run)),{result:run(),hits:0,misses:6});
  const changed=structuredClone(store);changed.const.$equips[28].api_saku=1;
  assert.deepEqual(traced(()=>withScoreTable(changed,table,()=>read(changed))),{result:read(changed),hits:0,misses:1});
  let calls=0;
  for(const descriptor of [null,{},table])assert.throws(()=>withScoreTable(store,descriptor,()=>{calls++;throw Error('once');}),/once/);
  assert.equal(calls,3);assert.equal(traced(()=>read(store)).hits,0);
  const nested=traced(()=>withScoreTable(store,table,()=>[read(store),withScoreTable(store,null,()=>read(store)),read(store)]));
  assert.equal(nested.hits,2);assert.deepEqual(nested.result,Array(3).fill(read(store)));
});

test('cold ranks populate loadoutScores, warm ranks still resolve current copies and ties',()=>{
  const {store,items}=fixture(),table=createScoreTable(store).prepare([[1]]);
  const cache=new CalculationCache({key:name=>name,read:()=>null});
  const rank=pool=>rankGuns(store,{id:1,slots:[-1,-1],ex:items[3].id},pool,0,1);
  const run=pool=>traced(()=>withCalculationCache(cache,()=>withScoreTable(store,table,()=>rank(pool)),{flush:false}));
  const cold=run([items[1],items[0]]),warm=run([items[1]]);
  assert.deepEqual(cold.result,[items[0],items[1]]);assert.equal(cold.hits,1);
  assert.deepEqual(warm.result,[items[1]]);assert.equal(warm.hits,0);
  assert.equal(cache.stats.loadoutScores.hits,1);assert.equal(cache.stats.loadoutScores.misses,1);
});

test('shared score table keeps two radar requirements and two improved partner checks independent',()=>{
  const {store,items,add}=fixture();
  const ship=store.info.ships[1];
  store.const.$ships[980]={...store.const.$ships[543],api_id:980,api_ctype:30,api_name:'時津風改二'};
  ship.api_ship_id=980;
  const sr=items[3].id,ar=items[5].id,both=add(517,12,0,11,{api_saku:5,api_tyku:2});
  const gun=add(267,1,3),gunLow=add(267,1,2),aa=add(450,1,4),aaLow=add(450,1,3);
  const table=createScoreTable(store).prepare([[1]]);
  const run=()=>{
    const out=[];
    for(const ids of [[sr],[ar],[sr,ar],[both],[both,gun,aa],[both,gunLow,aa],[both,gun,aaLow],[both,gun,aa,ar]]){
      for(const [i,id] of ids.entries()){
        const slots=ids.slice();slots[i]=-1;
        out.push(equipmentValue(store,{id:1,slots,ex:-1},items.find(item=>item.id===id),i,{air:1,auxiliary:true}));
      }
    }
    return out;
  };
  const expected=run(),actual=traced(()=>withScoreTable(store,table,run));
  assert.deepEqual(actual.result,expected);assert.equal(actual.hits,expected.length);
  const {bindScoreTable}=require('../../src/domain/combat/loadout_score_table');
  const read=bindScoreTable(store,table);
  const delta=(gear,...others)=>[...read({id:1,slots:[-1,...others],ex:-1},0,false).bonuses(gear)];
  // A second radar property unlocks another +2 evasion, even on a single radar.
  assert.equal(delta(sr,ar)[3]-delta(sr)[3],2);
  assert.equal(delta(both)[3],1+2+1+2); // class, AA, surface, combined
  assert.equal(delta(both,gun,aa)[2]-delta(both,gunLow,aa)[2],4);
  assert.equal(delta(both,gun,aa)[2]-delta(both,gun,aaLow)[2],4);
});
