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
  let driver,scoreBatch;
  startBatchWorker(workerData.input,async(store,batch,normal,scope)=>{
    if(batch.kind===STOP){await driver?.close();return true;}
    const assessment=batch.kind==='assessment';
    if(!stages.includes(batch.kind)&&!assessment)return batch.scoreBatch?
      require('./score.cjs').withScoreBatch(store,batch.scoreBatch,normal):normal();
    scoreBatch=batch.scoreBatch;
    const scoped=fn=>scope(()=>scoreBatch?require('./score.cjs').withScoreBatch(store,scoreBatch,fn):fn());
    driver??=createVictoryDriver({...workerData.native,threads:1,scope:scoped});
    driver.reset();
    const compute=assessment?require('../../src/recommendation/assessment_batch').runAssessmentBatch:runVictoryBatch;
    const rows=await driver.run(store,batch,subset=>scope(()=>compute(store,subset)));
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

// Dispatch several reports to a lane together. The old 64-seed limit is
// per series, not a physical limit on the number of independent reports.
function waveJobs(batch,size){
  const {items,inputs}=batch,segments=[];
  for(let start=0;start<items.length;){
    let end=start+1;
    while(end<items.length&&items[end][0]===items[start][0]&&end-start<64)end++;
    segments.push({start,end,report:inputs[items[start][0]].report});start=end;
  }
  const target=Math.min(32,Math.ceil(segments.length/size)),jobs=[];
  for(let at=0;at<segments.length;){
    const first=at,start=segments[at].start;
    do{at++;}while(at<segments.length&&at-first<32&&
      (at-first<target||batch.kind!=='assessment'&&segments[at-1].report===segments[at].report));
    const rows=items.slice(start,segments[at-1].end);
    jobs.push({start,items:rows,indices:[...new Set(rows.map(([index])=>index))]});
  }
  return jobs;
}
function addStats(stats,part){
  for(const [key,value] of Object.entries(part)){
    if(key==='items'||key==='batches')continue;
    if(typeof value==='number')stats[key]+=value;
    else for(const [k,n] of Object.entries(value))stats[key][k]=(stats[key][k]||0)+n;
  }
}
function parallelPool({dir,gpu,reuseOpening,aggregate,pool,waves=false,scores=false,nativeTables=false,incremental=false},stats){
  if(gpu!=null&&pool)throw Error('Shared GPU does not use a per-lane row pool');
  return class VictoryPool extends RecommendationPool {
    constructor(store,options){
      const queue=gpu==null?null:require('./gpu_queue.cjs').gpuQueue(dir,gpu);
      super(store,{...options,createWorker:(_,settings)=>{
        const port=queue?.connect();
        return new Worker(__filename,{transferList:port?[port]:[],workerData:{kind:'offline-victory-lane',
          native:{dir,gpu,port,reuseOpening,aggregate,pool,waves,nativeTables,incremental},input:settings.workerData}});
      }});
      this.queue=queue;
      if(scores)this.score=require('./score.cjs').createScoreBatch(this.store,{dir,incremental});
    }
    async execute(slot,...args){
      const active=super.execute(slot,...args);
      slot.active=active;
      try{return await active;}
      finally{if(slot.active===active)slot.active=null;}
    }
    async run(batch,fallback,progress){
      if(this.closed)throw Error('Closed victory pool');
      const assessment=batch.kind==='assessment';
      if(!stages.includes(batch.kind)&&!assessment){
        if(this.score&&batch.kind==='seeds'){
          this.pendingScore=this.score.prepare(batch.items);
          try{this.scoreBatch=await this.pendingScore;}finally{this.pendingScore=null;}
          stats.scores={...this.score.stats};
          if(this.closed)throw Error('Closed victory pool');
        }
        if(!this.scoreBatch||!['seeds','gear','combat','refinement'].includes(batch.kind))return super.run(batch,fallback,progress);
        const {withScoreBatch}=require('./score.cjs');
        try{return await super.run({...batch,scoreBatch:this.scoreBatch},()=>withScoreBatch(this.store,this.scoreBatch,fallback),progress);}
        finally{stats.scores={...this.score.stats};}
      }
      const key=i=>batch.inputs[i].report??i,groups=waves?null:groupBossInputs(batch,key);
      const jobs=waves?waveJobs(batch,this.size):chunks(batch,key),count=Math.min(jobs.length,this.size),results=new Array(batch.items.length);
      // Fresh registration even for repeated invocations with the same object.
      const header={...batch,inputs:[]};
      if(incremental&&this.scoreBatch)header.scoreBatch=this.scoreBatch;
      const totals=assessment?(stats.assessment??=require('./victory.cjs').victoryStats()):stats;
      totals.batches++;totals.items+=results.length;
      let cursor=0,completed=0,failure;
      while(this.workers.length<count)this.spawn();
      await Promise.all(this.workers.slice(0,count).map(async slot=>{
        const sent=new Set();
        try{
          while(!failure&&!this.closed&&cursor<jobs.length){
            const {report,start,items,indices}=jobs[cursor++];
            const group=indices?Object.fromEntries(indices.map(i=>[i,batch.inputs[i]])):
              sent.has(report)?undefined:groups.get(report);
            if(!indices)sent.add(report);
            const {rows,stats:part}=await this.execute(slot,header,items,group);
            if(rows.length!==items.length||part.items!==rows.length||part.cpu+part.gpu+part.js!==rows.length)
              throw Error('Invalid victory lane result');
            for(let i=0;i<rows.length;i++)results[start+i]=rows[i];
            addStats(totals,part);
            completed+=rows.length;progress?.({stage:batch.kind,completed,total:results.length});
          }
        }catch(error){failure??=error;}
      }));
      if(incremental&&this.score)stats.scores={...this.score.stats};
      if(failure)throw failure;
      if(completed!==results.length)throw Error('Incomplete victory dispatch');
      return results;
    }
    async dispose(){
      // Drain all accepted chunks before STOP. The worker acknowledges only
      // after its native child has exited. A failed lane cannot block siblings.
      this.closed=true;
      await Promise.allSettled([this.pendingScore,...this.workers.map(s=>s.active)]);
      const stopped=await Promise.allSettled(this.workers.filter(s=>!s.failure).map(s=>this.execute(s,{kind:STOP})));
      try{await this.queue?.close();}finally{await super.dispose();}
      const failed=stopped.find(r=>r.status==='rejected');if(failed)throw failed.reason;
    }
  };
}
module.exports={parallelPool,chunks,waveJobs};
