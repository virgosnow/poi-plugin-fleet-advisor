'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const {createScoreBatch,withScoreBatch}=require('../../native/combat/score.cjs');
const {catalog,packet,qualify}=require('../../native/combat/score_rules.cjs');
const {equipmentValue}=require('../../src/recommendation/loadout/combat_value');
const {withEquipmentIndexCache}=require('../../src/domain/fleet/equipment_planner');
const dir=process.env.FA_COMBAT_DIR,native={skip:!dir};

function fixture(){
  const store=require('../helpers/workbench_fixture')(),items=[];
  // Includes a remodel ancestor, US nationality, alternate ASW radar icon,
  // repeated main guns and required partner stars on either side of a cutoff.
  for(const [idx,[mid,cls,type]] of [[543,38,2],[384,1,1],[646,2,10],[592,37,9],[545,78,11],[147,1,2],[458,79,13],[293,74,2]].entries()){
    const id=idx+1,ship=store.info.ships[id];
    store.const.$ships[mid]={...store.const.$ships[id],api_id:mid,api_ctype:cls,api_stype:type,api_aftershipid:'0',api_slot_num:3};
    store.const.$shipTypes[type]={api_equip_type:{1:1,12:1,21:1}};
    Object.assign(ship,{api_ship_id:mid,api_slot:[-1,-1,-1],api_slot_ex:-1,api_onslot:[0,0,0]});
  }
  store.const.$ships[89]={api_aftershipid:'440'};store.const.$ships[440]={api_aftershipid:'545'};
  store.const.$exslotEquips=[21];
  for(const [mid,type,star=0,icon=type] of [[267,1],[267,1],[382,1],[28,12,0,11],[124,13,0,11],[315,12,0,11],[173,21],
    [389,14],[326,25],[503,3],[530,3],[244,6,10],[285,5,10],[285,5,0],[293,5],[294,5],[13,5],[125,5],
    [458,5,2],[461,5,3],[461,5,4],[268,14,7],[402,15],[579,1],[380,1],[410,13,0,12],[33,17,0,11]]){
    const id=1000+items.length,master=store.const.$equips[mid]??={api_id:mid,api_name:'gear'+mid,api_type:[0,0,type,icon],
      api_houg:type===1?3:0,api_tyku:type===12?3:0,api_saku:6,api_houm:type===13?9:1,api_tais:2};
    store.info.equips[id]={api_id:id,api_slotitem_id:mid,api_level:star};items.push({id,master});
  }
  return {store,items};
}

test('offline score provider rejects unqualified snapshots and missing executables without rerunning normal',async()=>{
  const {store}=fixture(),driver=createScoreBatch(store,{dir:path.resolve(__dirname,'no-such-build')});
  assert.equal(await driver.prepare([[1],[1]]),null);assert.equal(driver.stats.errors,1);
  let calls=0;
  for(const bad of [undefined,{}, {version:-1,blocks:[]}])assert.equal(withScoreBatch(store,bad,()=>++calls),calls);
  assert.equal(calls,3);
  assert.throws(()=>withScoreBatch(store,null,()=>{throw Error('normal failed');}),/normal failed/);
  delete store.const.$ships[543].api_ctype;delete store.const.$ships[384].api_aftershipid;
  delete store.info.equips[1002].api_level;
  const c=catalog(store);
  assert.equal(c.hull(543),null);assert.equal(c.hull(384),null);assert(!c.index.has(382*11));
});

test('batch increments equal original JS across outfit multiplicities, slots, radars, requirements and ASW',native,async()=>{
  const {store,items}=fixture(),driver=createScoreBatch(store,{dir});
  const batch=await driver.prepare([[1,2,3,4,5,6],[3,4,5,6,7,8]]);
  assert(batch);assert.equal(driver.stats.rows,8*(items.length-1));assert.equal(driver.stats.batches,1);
  assert(batch.blocks[0].data.buffer instanceof SharedArrayBuffer);assert.equal(batch.gunFits.length,112);
  const contexts=[[],[0],[0,1,3],[3,4,6,1],[2,3,3],[7,8,7],[10,10,10],[12,12,13],[14,16,17],[18,19],[18,20],
    [21,22],[23,23],[24,6],[14,25],[14,26],[0,3,4,6,7]];
  const run=()=>withEquipmentIndexCache(store,()=>{
    const result=[];
    for(let id=1;id<=8;id++)for(const [i,outfit] of contexts.entries()){
      const ids=outfit.map(k=>items[k].id),slot=i%3===0?'ex':i%5;
      const slots=Array(5).fill(-1);let ex=-1;
      if(slot!=='ex'&&ids.length)ex=ids.pop();
      for(let j=0;j<5;j++)if(slot!==j)slots[j]=ids.pop()??-1;
      const entry={id,slots,ex};
      for(const item of items)for(const asw of [false,true])result.push(equipmentValue(store,entry,item,slot,
        {dayFit:false,air:i%4*.25,asw,los:!!(i%2),auxiliary:item.master.api_type[2]>=12}));
    }
    return result;
  });
  const expected=run();
  assert.deepEqual(withScoreBatch(store,batch,run),expected);
  assert.equal(driver.stats.hits,expected.length);assert.equal(driver.stats.misses,0);
  assert(driver.stats.contextualHits>expected.length*.8);
  const before=driver.stats.hits;assert.deepEqual(run(),expected);assert.equal(driver.stats.hits,before);
  assert.throws(()=>withScoreBatch(store,batch,()=>{throw Error('scope exit');}),/scope exit/);
});

test('invalid or missing gear falls back locally and a stale snapshot, protocol or damaged block cannot supply scores',native,async()=>{
  const {store,items}=fixture();
  store.info.equips[3000]={api_slotitem_id:267};store.info.equips[3001]={api_slotitem_id:9999,api_level:0};
  const driver=createScoreBatch(store,{dir});const first=await driver.prepare([[1]]),both=await driver.prepare([[1,2],[1]]);
  assert.equal(first.blocks.length,1);assert.equal(both.blocks.length,2);assert.equal(driver.stats.uniqueHulls,2);
  assert.equal((await driver.prepare([[2]])).blocks[0],first.blocks[0]);assert.equal(driver.stats.batches,2);
  const read=(s,gear=1003,id=1,item=items[0])=>equipmentValue(s,{id,slots:[-1,gear],ex:-1},item,0,{dayFit:false,asw:true});
  for(const args of [[store,3000],[store,3001],[store,1003,2],[store,1003,1,{id:3000,master:items[0].master}]]){
    assert.equal(withScoreBatch(store,first,()=>read(...args)),read(...args));
  }
  assert.equal(driver.stats.misses,4);assert.equal(driver.stats.hits,0);
  assert.equal(withScoreBatch(store,both,()=>read(store,1003,2)),read(store,1003,2));assert.equal(driver.stats.hits,1);
  const changed=structuredClone(store);changed.const.$equips[28].api_saku=1;
  for(const [s,table] of [[changed,both],[store,{...first,version:-1}],[store,{...first,signature:''}],
    [store,{...first,blocks:[{...first.blocks[0],data:first.blocks[0].data.slice(0,-1)}]}]]){
    assert.equal(withScoreBatch(s,table,()=>read(s)),read(s));
  }
  assert.equal(driver.stats.hits,1);
});

test('six actual recommendation workers share one compiled table, preserve seed order, held slots and borrowing boundaries',native,async()=>{
  const {store}=fixture(),stats={};store.info.ships[8].api_slot[0]=1000;
  const Pool=require('../../native/combat/victory_pool.cjs').parallelPool({dir,scores:true},stats);
  const pool=new Pool(store,{size:6});
  const args={area:'1-1',automaticFilters:{allowEquipmentBorrowing:false},heldSlots:[{id:1,slots:[-1,1002,-1],ex:-1,keep:{1:true}}]};
  const batch={kind:'seeds',args,items:Array.from({length:144},(_,i)=>i%2?[1,6]:[1,2])};
  const reference=withEquipmentIndexCache(store,()=>require('../../src/recommendation/normal').recommendationBatch(store,{...batch,items:batch.items.slice(0,2)}));
  assert(reference.every(Boolean));
  try{
    const result=await pool.run(batch,()=>assert.fail('expected real workers'));
    assert.equal(pool.workers.length,6);assert.equal(stats.scores.batches,1);assert.equal(stats.scores.uniqueHulls,3);
    assert.equal(stats.scores.hulls,288);assert(stats.scores.contextualHits>0);assert.equal(stats.scores.errors,0);
    assert.deepEqual(result,Array.from({length:144},(_,i)=>structuredClone(reference[i%2])));
    assert.equal(result[1].scheme.ships[0].slots[1],1002);
    assert(result.every(c=>!c.scheme.ships[0].slots.includes(1000)));
  }finally{await pool.dispose();}
});

test('FASB rejects truncated, excessive and extra input; qualification rejects well-framed numerical mismatches',native,()=>{
  const {store}=fixture(),c=catalog(store),hulls=[c.hull(543)],input=packet(c,hulls);
  const run=arr=>spawnSync(path.join(dir,'combat.exe'),['--score'],{input:Buffer.from(arr.buffer,arr.byteOffset,arr.byteLength),timeout:5000,windowsHide:true});
  const valid=run(input);assert.equal(valid.status,0);
  const data=new Int32Array(valid.stdout.buffer,valid.stdout.byteOffset,valid.stdout.length/4);
  const offsets=qualify(c,hulls,data);
  for(const index of [1,offsets[0],offsets[0]+7,offsets[0]+8]){
    const bad=data.slice();bad[index]++;assert.throws(()=>qualify(c,hulls,bad));
  }
  const unusual=input.slice();unusual[3]=2147483647;
  for(const bad of [input.slice(0,-1),Int32Array.from([...input,0]),unusual]){
    const result=run(bad);assert.equal(result.status,1);assert.equal(result.stdout.length,0);
  }
});
