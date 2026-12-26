'use strict';
const {discardMode}=require('./other_discard');
const crypto=require('node:crypto');
// Only unconditional actions whose game events have been checked are tracked.
// Discards use a separate observer with an action-time inventory snapshot.
const tracked=new Map([[501,'supply'],[502,'repair'],[601,'create_ship'],[602,'create_item'],[603,'destroy_ship'],[701,'remodel_ship'],[503,'repair'],[504,'supply'],[605,'create_item'],[606,'create_ship'],[607,'create_item'],[608,'create_ship'],[609,'destroy_ship'],[618,'remodel_item'],[619,'remodel_item'],[702,'remodel_ship'],[703,'remodel_ship'],[704,'remodel_ship'],[1166,'remodel_item'],[1167,'remodel_item']]);
const action={repair:'入渠',supply:'补给',create_item:'开发装备',create_ship:'建造舰娘',destroy_ship:'解体舰娘',destory_item:'废弃装备',remodel_item:'改修装备',remodel_ship:'近代化改修'};
function otherGoals(reference){
  if(!reference?.requirements)return [];
  const req=reference.requirements;
  const entries=Array.isArray(req.operations)?req.operations.filter(row=>row.kind==='discardEquipment').map(row=>({event:'destory_item',label:row.name,count:{required:row.quantity}})):req.objectives||[];
  return entries.flatMap((row,index)=>{
    // Some imported records repeat the whole factory instruction as a second
    // objective in addition to its already split discard goals.
    if(row?.event==='factory_operation'&&typeof row.label==='string'&&/廃棄/.test(row.label)){
      const discards=entries.filter(item=>item?.event==='destory_item'&&typeof item.label==='string'&&item.label);
      if(discards.length&&discards.every(item=>row.label.includes(item.label)))return [];
    }
    const required=Number(row?.count?.required),initial=Number(row?.count?.initial)||0;
    if(!Number.isSafeInteger(required)||required<=0||initial<0||initial>=required||typeof row.event!=='string')return [];
    const count=required-initial,enabled=tracked.get(reference.id)===row.event;
    const discard=row.event==='destory_item';
    const cost=discard&&req.costs?.find(cost=>cost.operation==='discard'&&cost.label===row.label);
    const discardState=cost?.state&&Object.keys(cost.state).length?cost.state:undefined;
    const name=reference.id===1103?'61cm三連装(酸素)魚雷':row.label;
    const level=discardState?.improvement?.exact;
    const mode=discard&&discardMode(reference.id);
    const label=mode==='operation'?'废弃装备（按次数）':mode==='items'?'废弃装备（按件数）':
      discard&&name&&name!=='任意装备'?`废弃 ${name}${level!=null?' ★'+level:''}`:action[row.event]||row.label;
    if(!label)return [];
    const identity={id:reference.id,code:reference.code,index,event:row.event,label:row.label,count,discardState};
    return [{label,known:true,count,discardState,key:crypto.createHash('sha256').update(JSON.stringify(identity)).digest('hex'),otherEvent:row.event,otherTracked:enabled,otherIndex:index,destinations:[]}];
  });
}
module.exports={otherGoals};
