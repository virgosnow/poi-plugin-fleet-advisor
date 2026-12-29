'use strict';
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');

function evaluate(store,rows){
  const {assessCombat}=require('../../application/combat_assessment');
  return rows.map(input=>{
    try{
      const result=assessCombat({...input,store,timeBudgetMs:500});
      return result.status==='estimated'&&input.checkpoints?{...result,checkpoints:input.checkpoints}:result;
    }catch(error){return {status:'unknown',reasons:[error.message||'战况暂无法计算']};}
  });
}
if(!isMainThread&&workerData?.kind==='route-forecasts')
  parentPort.postMessage(evaluate(workerData.store,workerData.rows));

async function remote(store,rows,createWorker){
  const worker=createWorker(__filename,{workerData:{kind:'route-forecasts',store,rows}});
  try{
    return await new Promise((resolve,reject)=>{
      worker.once('message',results=>Array.isArray(results)&&results.length===rows.length?
        resolve(results):reject(Error('战况批次数量不符')));
      worker.once('error',reject);
      worker.once('exit',()=>reject(Error('战况线程提前退出')));
    });
  }finally{await worker.terminate();}
}

// Count the coordinator as one lane. A failed lane can be replayed locally:
// each worker received a private copy, including the per-path checkpoints.
async function compareRoutes(store,rows,limit,createWorker=(file,options)=>new Worker(file,options)){
  const count=Math.min(rows.length,limit,4);
  if(count<2)return evaluate(store,rows);
  const lanes=Array.from({length:count},()=>[]);
  rows.forEach((row,i)=>lanes[i%count].push(row));
  const pending=lanes.slice(1).map(group=>remote(store,group,createWorker).catch(()=>evaluate(store,group)));
  const results=await Promise.all([evaluate(store,lanes[0]),...pending]);
  return rows.map((_,i)=>results[i%count][Math.floor(i/count)]);
}
module.exports={compareRoutes};
