'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createScoreBatch,withScoreBatch}=require('../../native/combat/score.cjs');
const {catalog,packet,qualify}=require('../../native/combat/score_rules.cjs');
const {qualifySlots}=require('../../native/combat/score_projection.cjs');
const {projectedHull}=require('../../src/domain/combat/combat_projection');
const {equipmentValue}=require('../../src/recommendation/loadout/combat_value');
const dir=process.env.FA_COMBAT_DIR,native={skip:!dir};
const entry=(id,...slots)=>({id,slots,ex:-1});
function fixture(){
  const store=require('../helpers/workbench_fixture')();
  for(const [i,[mid,stype,ctype]] of [[543,2,38],[545,11,78],[147,3,1],[458,14,79],[543,2,38]].entries()){
    const ship=store.info.ships[i+1];
    store.const.$ships[mid]={api_id:mid,api_stype:stype,api_ctype:ctype,api_name:'测试舰',api_aftershipid:'0',
      api_slot_num:5,api_houg:[40],api_raig:[77],api_maxeq:[0,10,1,0,0],api_leng:2};
    Object.assign(ship,{api_ship_id:mid,api_maxhp:60,api_nowhp:35+i,api_kaihi:[63],api_lucky:[33],api_kyouka:[5,2],
      api_sp_effect_items:[{api_houg:2,api_raig:3}],api_slot:[-1,-1,-1,-1,-1],api_slot_ex:-1,api_onslot:[0,4,0,0,0],api_onslot_max:[0,14,5,0,0]});
  }
  const types=[[267,1,7,'12.7cm連装砲D型改二'],[267,1,7],[28,12,3],[14,5,10],[87,17,4,'新型高温高圧缶'],
    [47,14,3],[478,35,4],[54,9,0,'彩雲'],[54,9,0],[52,8,6],[57,7,2],[523,32,8,'後期型'],[99,21,9],
    [39,4,6,'15.5cm三連装副砲'],[40,4,7,'8cm高角砲'],[41,22,5,'甲標的 甲型'],[42,2,7,'14cm連装砲'],[43,7,4,'零戦62型'],
    [44,4,3],[45,2,6,'20.3cm/50連装砲改 Modèle 1931 (SHS改良弾)'],[46,38,6],[48,3,5],[49,40,10],[50,15,9],[51,32,0]];
  for(const [i,[mid,type,star,name]] of types.entries()){
    store.info.equips[1000+i]={api_id:1000+i,api_slotitem_id:mid,api_level:star};
    store.const.$equips[mid]??={api_id:mid,api_type:[0,0,type,type===12?11:1],api_name:name||'装备',api_raig:4,api_houg:-1,
      api_souk:2,api_houk:-1,api_baku:8,api_saku:7,api_tyku:3,api_houm:9,api_tais:3};
  }
  store.info.ships[1].api_slot=[1000,1002,1001,-1,-1];
  store.info.ships[2].api_slot=[-1,1009,1007,-1,-1];
  return store;
}

test('FASG projection input contains public numeric groups, never owned IDs, names, panels or counts',()=>{
  const store=fixture(),build=()=>{const c=catalog(store,true);return packet(c,[c.hull(543)]);};
  const frame=build(),ship=store.info.ships[1];
  ship.api_cond=12;ship.api_lv=170;ship.api_nowhp=3;ship.api_slot=[123456789];
  store.info.equips[123456789]={...store.info.equips[1000],api_id:123456789};
  store.const.$ships[543].api_name='another name';
  assert.deepEqual(build(),frame);assert(!frame.includes(123456789));
});

test('real projections reuse one lane binding across cloned messages, fleet orders and additional hull blocks',native,async()=>{
  const store=fixture(),driver=createScoreBatch(store,{dir,incremental:true});
  const first=await driver.prepare([[1,2,5]]);assert(first);assert.equal(driver.stats.uniqueHulls,2);
  const a=entry(1,1000,1001,1002),b=entry(2,1006,1009,1007),c=entry(5,1000,1001,1002);
  const read=rows=>rows.map(e=>projectedHull(store,e));
  const run=(batch,rows)=>assert.deepEqual(withScoreBatch(store,structuredClone(batch),()=>read(rows)),read(rows));
  run(first,[a,b,c]);assert.equal(driver.stats.projectionBuilds,3);
  run(first,[c,a,b]);assert.equal(driver.stats.binds,1);assert.equal(driver.stats.bindHits,1);
  assert.equal(driver.stats.projectionHits,3);assert.equal(driver.stats.projectionBuilds,3);
  const prior=driver.stats.slotBuilds;
  a.slots[1]=1005;run(first,[a,b,c]);
  assert.equal(driver.stats.projectionBuilds,4);assert.equal(driver.stats.projectionHits,5);
  assert.equal(driver.stats.slotBuilds,prior+1);assert(driver.stats.slotHits>0);
  const more=await driver.prepare([[3,2]]);run(more,[a,b,c,entry(3,1016)]);
  assert.equal(driver.stats.projectionBuilds,5);assert.equal(driver.stats.projectionHits,8);
  assert.equal(driver.stats.projectionMisses,0);assert.equal(driver.stats.slotBuilds,prior+2);
  store.info.ships[1].api_nowhp--;store.info.ships[2].api_onslot[2]=1;store.info.ships[5].api_cond=19;
  run(more,[a,b,c]);assert.equal(driver.stats.projectionBuilds,8);
  run(first,[entry(3,1016)]);assert.equal(driver.stats.projectionMisses,1);
  assert.throws(()=>withScoreBatch(store,first,()=>{throw Error('one dispatch');}),/one dispatch/);
  const calls=driver.stats.projectionHits;read([a,b,c]);assert.equal(driver.stats.projectionHits,calls);
});

test('v3 agrees exactly on worn blue synergy, radar partners, aircraft retention, raw/capped attack, ASW and expansion',native,async()=>{
  const store=fixture(),driver=createScoreBatch(store,{dir,incremental:true}),batch=await driver.prepare([[1,2,3,4,5]]);
  assert(batch);assert.equal(driver.stats.nativeSlots,driver.stats.groups);
  const rows=[entry(1,1001,1000,1002),entry(1,1000,1001),entry(1,1002),entry(1,-1,-1),
    entry(2,1006,1009,1007),entry(2,1006,1009,1008),entry(2,1006,1009,1010),entry(2,1006,1017,1010),
    entry(3,1016,1013,1014),entry(4,1011,1024),entry(1,1003,1011,1012),entry(1,1005,1004,1022,1023)];
  for(let id=1;id<=5;id++)for(let i=0;i<25;i++){
    const ids=Array.from({length:6},(_,k)=>1000+(i+7*k)%25);rows.push({id,ex:ids.pop(),slots:ids});
  }
  const read=()=>rows.map(e=>projectedHull(store,e)),expected=read();
  assert.equal(expected[4].saiun,false);assert.equal(expected[5].saiun,true);
  assert.deepEqual(withScoreBatch(store,batch,read),expected);
  assert.equal(driver.stats.projectionMisses,0);assert.equal(driver.stats.projectionBuilds,rows.length);
  const score=()=>equipmentValue(store,entry(1,1000,-1,1001),{id:1002,master:store.const.$equips[28]},1,{dayFit:false,asw:true});
  assert.equal(withScoreBatch(store,batch,score),score());assert.equal(driver.stats.hits,1);
});

test('unsupported readings, unqualified numeric tables and old mode keep the JS path',native,async()=>{
  const store=fixture();store.info.equips[9010]={api_slotitem_id:267};store.const.$equips[49].api_houk=2.5;
  delete store.info.ships[3].api_kyouka;
  const driver=createScoreBatch(store,{dir,incremental:true}),batch=await driver.prepare([[1,2,3]]);assert(batch);
  const c=catalog(store,true),block=batch.blocks[0],bad=block.data.slice();bad[block.offsets[0]+8]++;
  assert.throws(()=>qualify(c,block.hulls,bad));
  const invalid=batch.improvements.slice();invalid[0]^=1;assert.throws(()=>qualifySlots(store,c,invalid));
  const read=(s,e)=>projectedHull(s,e),check=(s,e,b)=>assert.deepEqual(withScoreBatch(s,b,()=>read(s,e)),read(s,e));
  const stale=structuredClone(store);stale.const.$equips[267].api_houg++;
  check(stale,entry(1,1001),batch);
  for(const broken of [{...batch,version:0},{...batch,signature:''},{...batch,blocks:[{...block,data:bad}]},
    {...batch,improvements:invalid},{...batch,blocks:[{...block,checksum:'0'.repeat(64)}]}])check(store,entry(1,1001),broken);
  assert.equal(driver.stats.binds,0);
  for(const e of [entry(1,9010),entry(1,1022),entry(3,1016),entry(4,1011),entry(1,1000,1000)])check(store,e,batch);
  assert.equal(driver.stats.projectionMisses,5);assert.equal(driver.stats.projectionBuilds,0);
  const legacy=createScoreBatch(store,{dir}),old=await legacy.prepare([[1]]);assert(old);
  assert.equal(old.version,2);assert(!('projectionBuilds' in legacy.stats));check(store,entry(1,1001),old);
});

test('two real CPU assessment messages share a binding even for equal numeric payloads on distinct hulls',native,async()=>{
  const {store,scheme,options}=require('../../tools/bench/route-cases.cjs').routeCases()[1];
  const {parallelPool}=require('../../native/combat/victory_pool.cjs');
  const {victoryStats}=require('../../native/combat/victory.cjs');
  const {runAssessmentBatch}=require('../../src/recommendation/assessment_batch');
  const option=require('../../src/domain/routes/route_plans').recommendedOptions('1-1').find(r=>r.id==='1-1-05');
  const report={valid:true,scheme,route:options.route};
  const batch={kind:'assessment',inputs:[{report,option,mode:'comparison',samples:32,timeBudgetMs:1200,conditionalTarget:false}],items:[[0,0]]};
  const expected=runAssessmentBatch(store,batch),stats=victoryStats();
  const Pool=parallelPool({dir,waves:true,nativeTables:true,incremental:true,scores:true},stats),pool=new Pool(store,{size:1});
  try{
    await pool.score.prepare([[1]]);pool.scoreBatch=await pool.score.prepare([[2]]);
    const [left,right]=pool.scoreBatch.blocks;
    assert.deepEqual(left.data,right.data);assert.notEqual(left.checksum,right.checksum);
    for(let i=0;i<2;i++)assert.deepEqual(await pool.run(batch,()=>assert.fail('expected worker')),expected);
    assert.equal(stats.scores.binds,1);assert(stats.scores.bindHits>0);
    assert.equal(stats.scores.projectionBuilds,2);assert(stats.scores.projectionHits>=2);
    assert.equal(stats.scores.projectionMisses,0);assert.equal(stats.assessment.cpu,2);
  }finally{await pool.dispose();}
});
