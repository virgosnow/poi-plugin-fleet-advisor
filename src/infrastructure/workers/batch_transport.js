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
module.exports={BatchReceiver,groupBossInputs};
