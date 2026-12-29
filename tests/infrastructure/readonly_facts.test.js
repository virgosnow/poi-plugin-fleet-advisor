'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {CalculationCache}=require('../../src/shared/calculation_cache');
const {packFacts,lookupFact}=require('../../src/shared/readonly_facts');
const {watchImplementation}=require('../../src/infrastructure/cache/implementation_generation');
const {EventEmitter}=require('node:events');

test('shared hull indexes handle collisions, empty outcomes, new descriptors and private deltas',()=>{
  const entries=new Map(Array.from({length:10000},(_,i)=>[i+':0',i%2?[0,2,255]:[]]));
  const tokens=new Map([['old',0]]);
  const parent=new CalculationCache({key:()=>1,read:()=>({result:{entries,tokens}})});
  parent.table('hullFeasibility',{});
  const child=new CalculationCache({key:()=>1,read:()=>assert.fail('read twice')});
  child.shared=new Map(structuredClone(parent.sharedFacts()));
  const table=child.table('hullFeasibility',{});
  for(const [key,v] of entries)assert.deepEqual(table.memo(key,()=>assert.fail('miss')),v);
  assert.equal(table.token('new'),1);assert.equal(tokens.size,1);
  table.memo('0:1',()=>[3]);assert(!entries.has('0:1'));
  parent.mergeHullEntries(child.hullEntries());
  assert.deepEqual(entries.get('0:1'),[3]);
  const data=packFacts({namespace:'equipmentEligibility',entries:new Map([['Aa',false],['BB',true]])});
  assert.equal(lookupFact(data,'Aa'),false);assert.equal(lookupFact(data,'BB'),true);
  assert.equal(lookupFact(data,'unknown'),undefined);
  assert.equal(packFacts({namespace:'hullFeasibility',entries:new Map([['x',[256]]])}),undefined);
});

test('only completed work in the same observed generation can seed the next worker',async()=>{
  const {RecommendationWorker}=require('../../src/infrastructure/workers/recommendation_worker');
  const {watchImplementation}=require('../../src/infrastructure/cache/implementation_generation');
  let change;
  const generation=watchImplementation('plugin',(_dir,options,notify)=>{
    if(options.recursive)change=notify;
    return Object.assign(new EventEmitter(),{close(){}});
  });
  const seen=[];
  const runner=new RecommendationWorker({cacheDir:'unused',createWorker:(_file,{workerData})=>{
    const child=new EventEmitter();
    child.terminate=async()=>{};
    child.start=()=>{
      seen.push(workerData.settings.implementation.version);
      if(seen.length===2)change('change','source.js');
      child.emit('message',{ok:true,result:{},implementation:String(seen.length)});
    };
    return child;
  }});
  runner.implementation=generation;
  try{
    for(let i=0;i<4;i++)await runner.run('recommendNormalFleet',{},{});
    assert.deepEqual(seen,[undefined,'1',undefined,'3']);
  }finally{await runner.dispose();}
  assert.equal(generation.begin(),null);
});

test('content digests expire on code, data and package changes and fall back when observation fails',()=>{
  const hooks=[];
  const generation=watchImplementation('project',(_dir,_options,notify)=>{
    const handle=Object.assign(new EventEmitter(),{notify,close(){this.closed=true;}});
    hooks.push(handle);return handle;
  });
  for(const i of [0,1,2]){
    const pending=generation.begin();pending.version='old';
    assert.equal(generation.begin().version,'old');
    hooks[i].notify('change','package-lock.json');pending.version='late';
    assert.equal(generation.begin().version,undefined);
  }
  hooks[1].emit('error',Error('lost'));
  assert.equal(generation.begin(),null);assert(hooks.every(h=>h.closed));
  assert.equal(watchImplementation('root',()=>{throw Error('unsupported');}).begin(),null);
});
