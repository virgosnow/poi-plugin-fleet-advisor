'use strict';
// Register only active Boss inputs. All dispatches sharing a report travel
// together so structured clone preserves identity for paired simulations.
function groupBossInputs(batch,fleetKey){
  const groups=new Map();
  for(const [index] of batch.items){
    const key=fleetKey(index);
    if(!groups.has(key))groups.set(key,{});
    groups.get(key)[index]=batch.inputs[index];
  }
  return groups;
}

// Pair matching seed ranges across dispatches of the same fleet, even when
// their full series would cross chunk boundaries. Return original positions
// so the coordinator can restore order before comparing any results.
function pairedDispatchOrder(batch,groups,chunkSize){
  if(!groups||batch.items.length<=chunkSize)return null;
  let order=null;
  for(let start=0;start<batch.items.length;){
    const report=batch.inputs[batch.items[start][0]].report;
    const offsets=[];
    let end=start;
    while(end<batch.items.length&&batch.inputs[batch.items[end][0]].report===report){
      if(end===start||batch.items[end][0]!==batch.items[end-1][0])offsets.push(end);
      end++;
    }
    const size=end-start,width=offsets.length;
    if(report&&width>1&&width<=chunkSize&&size>chunkSize&&size%width===0){
      const length=size/width;
      // A partial cache hit or an extended review can have a different
      // start seed. Do not realign such a series by ordinal alone.
      if(offsets.every((offset,i)=>offset===start+i*length&&batch.inputs[batch.items[offset][0]].landBases?.length)&&
        batch.items.slice(start+length,end).every((item,i)=>item[1]===batch.items[start+i%length][1])){
        order??={positions:Array.from({length:batch.items.length},(_,i)=>i),ends:new Map()};
        // Long reviews need several seeds per dispatch to amortize battle
        // preparation. Balance the groups so the last one isn't a singleton.
        // Keep short pilot series together for shared en-route samples.
        const groupWidth=length>4?Math.ceil(width/Math.ceil(width/8)):width;
        let cursor=start;
        for(let i=0;i<width;i+=groupWidth){
          const group=offsets.slice(i,i+groupWidth),stride=Math.floor(chunkSize/group.length);
          for(let base=0;base<length;base+=stride){
            const first=cursor;
            for(const offset of group)for(let j=base;j<Math.min(length,base+stride);j++)order.positions[cursor++]=offset+j;
            order.ends.set(first,cursor);
          }
        }
      }
    }
    start=end;
  }
  return order;
}

// One header per run/worker. The sparse Boss input table grows only within
// that registration; seed indices and numerical results stay unchanged.
class BatchReceiver {
  constructor(){this.batchId=null;this.header=null;}
  read({batchId,header,items,inputGroup}){
    if(header!==undefined){this.batchId=batchId;this.header=header;}
    if(this.batchId!==batchId||!this.header)throw Error('Missing batch header');
    if(inputGroup)Object.assign(this.header.inputs,inputGroup);
    return {...this.header,items};
  }
}
module.exports={BatchReceiver,groupBossInputs,pairedDispatchOrder};
