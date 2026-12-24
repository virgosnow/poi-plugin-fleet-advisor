'use strict';
// Offline only. Reuse search workers and their admitted snapshots. Each
// lane uses one native CPU thread or submits to the coordinator's shared GPU.
const {Worker,workerData,isMainThread}=require('node:worker_threads');
const {RecommendationPool,startBatchWorker}=require('../../src/infrastructure/workers/recommendation_pool');
const {groupBossInputs}=require('../../src/infrastructure/workers/batch_transport');
const {stages,runVictoryBatch}=require('../../src/recommendation/boss_victory');
const {createVictoryDriver}=require('./victory.cjs');
const STOP='close-victory-lane';

if(!isMainThread&&workerData?.kind==='offline-victory-lane'){
  let driver;
  startBatchWorker(workerData.input,async(store,batch,normal,scope)=>{
    if(batch.kind===STOP){await driver?.close();return true;}
    if(!stages.includes(batch.kind))return normal();
    driver??=createVictoryDriver({...workerData.native,threads:1,scope});
    driver.reset();
    const rows=await driver.run(store,batch,subset=>scope(()=>runVictoryBatch(store,subset)));
    return {rows,stats:driver.stats};
  });
}

// A report may have many alternative base dispatches. Keep related fits
// together but bound each chunk; never split a 32-seed final comparison.
function chunks(batch,key){
  const result=[],items=batch.items;
  for(let start=0;start<items.length;){
    const report=key(items[start][0]);
    let end=start;
    while(end<items.length&&key(items[end][0])===report){
      let next=end+1;
      while(next<items.length&&next-end<64&&items[next][0]===items[end][0])next++;
      if(next-start>64)break;
      end=next;
    }
    result.push({report,start,items:items.slice(start,end)});start=end;
  }
  return result;
}

function parallelPool({dir,gpu,reuseOpening,aggregate,pool},stats){
  if(gpu!=null&&pool)throw Error('Shared GPU does not use a per-lane row pool');
  return class VictoryPool extends RecommendationPool {
    constructor(store,options){
      const queue=gpu==null?null:require('./gpu_queue.cjs').gpuQueue(dir,gpu);
      super(store,{...options,createWorker:(_,settings)=>{
        const port=queue?.connect();
        return new Worker(__filename,{transferList:port?[port]:[],workerData:{kind:'offline-victory-lane',
          native:{dir,gpu,port,reuseOpening,aggregate,pool},input:settings.workerData}});
      }});
      this.queue=queue;
    }
    async execute(slot,...args){
      const active=super.execute(slot,...args);
      slot.active=active;
      try{return await active;}
      finally{if(slot.active===active)slot.active=null;}
    }
    async run(batch,fallback,progress){
      if(!stages.includes(batch.kind))return super.run(batch,fallback,progress);
      if(this.closed)throw Error('Closed victory pool');
      const key=i=>batch.inputs[i].report??i,groups=groupBossInputs(batch,key);
      const jobs=chunks(batch,key),count=Math.min(jobs.length,this.size),results=new Array(batch.items.length);
      // Fresh registration even for repeated invocations with the same object.
      const header={...batch,inputs:[]};
      stats.batches++;stats.items+=results.length;
      let cursor=0,completed=0,failure;
      while(this.workers.length<count)this.spawn();
      await Promise.all(this.workers.slice(0,count).map(async slot=>{
        const sent=new Set();
        try{
          while(!failure&&!this.closed&&cursor<jobs.length){
            const {report,start,items}=jobs[cursor++];
            const group=sent.has(report)?undefined:groups.get(report);sent.add(report);
            const {rows,stats:part}=await this.execute(slot,header,items,group);
            if(rows.length!==items.length||part.items!==rows.length||part.cpu+part.gpu+part.js!==rows.length)
              throw Error('Invalid victory lane result');
            for(let i=0;i<rows.length;i++)results[start+i]=rows[i];
            for(const field of ['cpu','gpu','js','frames','branches','advanced','continued','skippedSteps','summaryFrames','pooledFrames','reusedRows','sentBytes','receivedBytes','prepareMs','exchangeMs','checkMs','fallbackMs'])
              stats[field]+=part[field];
            for(const [reason,n] of Object.entries(part.reasons))stats.reasons[reason]=(stats.reasons[reason]||0)+n;
            completed+=rows.length;progress?.({stage:batch.kind,completed,total:results.length});
          }
        }catch(error){failure??=error;}
      }));
      if(failure)throw failure;
      if(completed!==results.length)throw Error('Incomplete victory dispatch');
      return results;
    }
    async dispose(){
      // Drain all accepted chunks before STOP. The worker acknowledges only
      // after its native child has exited. A failed lane cannot block siblings.
      this.closed=true;
      await Promise.allSettled(this.workers.map(s=>s.active));
      const stopped=await Promise.allSettled(this.workers.filter(s=>!s.failure).map(s=>this.execute(s,{kind:STOP})));
      try{await this.queue?.close();}finally{await super.dispose();}
      const failed=stopped.find(r=>r.status==='rejected');if(failed)throw failed.reason;
    }
  };
}
module.exports={parallelPool,chunks};
