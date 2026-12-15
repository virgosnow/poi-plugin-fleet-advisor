'use strict';
const {planLandBases,assertExecutable}=require('../domain/fleet/land_base_execution_plan');
const {baseInventory}=require('../domain/fleet/land_base_inventory');
const {enterScreen}=require('./navigation');

// Only operation and position metadata belongs in progress and local logs.
// Never forward the plan, inventory or request parameters to either sink.
function reportBase(session,step,stage,detail){
  const event={phase:'land-base',...step,stage};
  try{session.onDiagnostic?.({...event,...detail});}catch(_){}
  if(stage!=='confirmed'&&stage!=='failed')session.onProgress?.(event);
}
function prepareChange(session,step){
  reportBase(session,step,'prepare');
  return async(input,kind,context,timeoutMs=10000)=>{
    let during='submit';
    try{
      // The host returns only when it observes the matching native request.
      // A missing request and a missing state update are different failures.
      reportBase(session,step,during);
      await input(()=>{during='waiting';reportBase(session,step,during);});
      during='confirm';reportBase(session,step,during);
      const done=await session.until(kind,context,reading=>reading.valid,timeoutMs);
      session.confirmMutation();
      reportBase(session,step,'confirmed');
      return done;
    }catch(error){
      reportBase(session,step,'failed',{during,code:error.code||'EXECUTION_FAILED'});
      throw error;
    }
  };
}

async function navigateBase(session,area,stage,controlId){
  const c=await session.until('airbase-navigation',{stage,area},reading=>reading.valid,6000);
  await session.input(c.point.x,c.point.y,undefined,'click',{settleMs:0,controlId});
}

async function selectBase(session,area,base,previousBase){
  if(!session.controlMode||!Number.isSafeInteger(area)||!Number.isSafeInteger(base)||!Number.isSafeInteger(previousBase))
    throw Error('基地控件识别不可用');
  await session.until('airbase-panel',{area,base:previousBase},reading=>reading.valid,6000);
  if(previousBase===base)return;
  const tab=await session.until('airbase-tab',{area,base},reading=>reading.valid,6000);
  await session.input(tab.point.x,tab.point.y,undefined,'click',{settleMs:0,controlId:'airbase.tab.'+base});
  await session.until('airbase-panel',{area,base},reading=>reading.valid,6000);
}

async function openBaseFromArea(session,area,base){
  if(!session.controlMode||!Number.isSafeInteger(area)||!Number.isSafeInteger(base))throw Error('基地控件识别不可用');
  await session.until('airbase-area',{},reading=>reading.valid&&reading.area===area,6000);
  await navigateBase(session,area,'open','airbase.nav.open');
  const panel=await session.until('airbase-panel',{area},reading=>reading.valid,6000);
  if(panel.base!==base)await selectBase(session,area,base,panel.base);
}

async function enterBase(session,area,base){
  if(!session.controlMode||!Number.isSafeInteger(area)||!Number.isSafeInteger(base))throw Error('基地控件识别不可用');
  await enterScreen(session,'home');
  reportBase(session,{base,operation:'open'},'prepare');
  const navigate=(stage,controlId)=>navigateBase(session,area,stage,controlId);
  await navigate('sortie','airbase.nav.sortie');
  await navigate('choose-sortie','airbase.nav.choose-sortie');
  let selected=await session.until('airbase-area',{},reading=>reading.valid,6000);
  if(selected.area!==area){await navigate('area','airbase.nav.area.'+area);
    selected=await session.until('airbase-area',{},reading=>reading.valid&&reading.area===area,6000);}
  await openBaseFromArea(session,area,base);
}

async function closeBase(session,area,base){
  const close=await session.until('airbase-close-clean',{area,base},reading=>reading.valid,6000);
  await session.input(close.point.x,close.point.y,undefined,'click',{settleMs:0,controlId:'airbase.close'});
  await session.until('airbase-area',{},reading=>reading.valid&&reading.area===area,6000);
}

// Move a ready aircraft within its base. A destination aircraft must also be
// ready, and both exact instances are pinned until the final state is read.
async function swapAircraftPositions(session,context){
  const {area,base,from,to,itemId,targetItemId=0}=context||{};
  if(!Number.isSafeInteger(area)||!Number.isSafeInteger(base)||!Number.isSafeInteger(from)||
    !Number.isSafeInteger(to)||from<1||from>4||to<1||to>4||from===to||!Number.isSafeInteger(itemId)||itemId<=0||
    !Number.isSafeInteger(targetItemId)||targetItemId<0||targetItemId===itemId)
    throw Error('基地飞机移动目标无效');
  const submit=prepareChange(session,{base,operation:'swap',sourceSlot:from,slot:to});
  await session.until('airbase-swap',context,reading=>reading.valid,6000);
  const mutation={path:'api_req_air_corps/set_plane',area,base,slot:to,item:itemId};
  await submit(onWaiting=>session.drag(mutation,{sourceSlot:from,onWaiting}),'airbase-swap-done',context);
  return {ok:true,changed:1};
}
function moveAircraftToEmptySlot(session,context){
  if(context?.targetItemId>0)throw Error('基地飞机目标槽不是空槽');
  return swapAircraftPositions(session,context);
}

// The game cycles the tag locally; the action request is sent only when the
// base panel closes. Other bases' pending edits must be rejected at commit.
async function changeBaseAction(session,{area,base,currentMode,mode}={}){
  if(!Number.isSafeInteger(area)||!Number.isSafeInteger(base)||!Number.isInteger(currentMode)||currentMode<0||currentMode>4||
    !Number.isInteger(mode)||mode<0||mode>4)throw Error('基地行动方式无效');
  if(currentMode===mode)return {ok:true,changed:0};
  const submit=prepareChange(session,{base,operation:'mode'});
  await session.until('airbase-action-start',{area,base,mode:currentMode},reading=>reading.valid,6000);
  let current=currentMode;
  while(current!==mode){
    const tag=await session.until('airbase-action',{area,base,mode:current},reading=>reading.valid,6000);
    // The tag change is local until the panel closes. Never navigate away on
    // a retry while this unsubmitted edit could be committed implicitly.
    const alreadyPending=!!session.landBaseLocalEditPending;
    session.landBaseLocalEditPending=true;
    const actionBefore=session.actionId;
    try{await session.input(tag.point.x,tag.point.y,undefined,'click',{settleMs:0,controlId:'airbase.action'});}
    catch(error){
      // A rejected preflight cannot have changed the local tag. Once input
      // has started, its outcome is uncertain and recovery must stop.
      if(Number.isSafeInteger(actionBefore)&&session.actionId===actionBefore)session.landBaseLocalEditPending=alreadyPending;
      throw error;
    }
    current=(current+1)%5;
    await session.until('airbase-action',{area,base,mode:current},reading=>reading.valid,6000);
  }
  // The observer rechecks every other base and pending name immediately
  // before it permits the close control to submit the single pinned request.
  await submit(()=>session.input(600,360,{path:'api_req_air_corps/set_action',area,base,mode},'click',
    {settleMs:0,controlId:'airbase.close'}),'airbase-action-done',{area,base,mode});
  session.landBaseLocalEditPending=false;
  return {ok:true,changed:1};
}

// Select an exact instance through the native picker. A cross-team exchange
// also pins the occupied donor slot and verifies both teams after submission.
async function placeStockAircraft(session,context){
  const {area,base,slot,itemId}=context||{};
  if(!Number.isSafeInteger(area)||!Number.isSafeInteger(base)||!Number.isSafeInteger(slot)||slot<1||slot>4||
    !Number.isSafeInteger(itemId)||itemId<=0)throw Error('基地飞机配置目标无效');
  const submit=prepareChange(session,context.sourceBase?
    {base,operation:'crossSwap',sourceBase:context.sourceBase,sourceSlot:context.sourceSlot,slot}:
    {base,operation:'set',slot});
  if(context.resumePicker!==true){
    const open=await session.until('airbase-slot',context,reading=>reading.valid,6000);
    await session.input(open.point.x,open.point.y,undefined,'click',{settleMs:0,controlId:'airbase.slot.'+slot});
  }
  let list=await session.until('airbase-catalog',context,reading=>reading.valid,6000);
  const record=stage=>{try{session.onDiagnostic?.({phase:'land-base-picker',stage,category:list.category,page:list.page,
    targetPage:list.targetPage,visiblePages:list.pages.map(row=>row.page),next:!!list.nextPages,previous:!!list.previousPages});}catch(_){}};
  record('opened');
  const visited=new Set([list.category]);
  while(list.targetPage===null){
    const next=list.categories.find(row=>!visited.has(row.category));
    if(!next)throw Error('飞机不在可选择的基地装备列表中');
    visited.add(next.category);
    await session.input(next.point.x,next.point.y,undefined,'click',{settleMs:0,controlId:'airbase.category.'+next.category});
    list=await session.until('airbase-catalog',context,reading=>reading.valid&&reading.category===next.category,6000);
    record('category');
  }
  const groups=new Set();
  while(list.page!==list.targetPage){
    const page=list.pages.find(row=>row.page===list.targetPage);
    if(page){
      await session.input(page.point.x,page.point.y,undefined,'click',{settleMs:0,controlId:'airbase.page.'+page.page});
      list=await session.until('airbase-catalog',context,reading=>reading.valid&&reading.page===page.page,6000);
      record('page');
      continue;
    }
    const labels=list.pages.map(row=>row.page),signature=JSON.stringify([list.page,labels]);
    if(!labels.length||groups.has(signature)||groups.size>=30)throw Error('基地飞机页码无法安全定位');
    groups.add(signature);
    const direction=list.targetPage>Math.max(...labels)?'next':list.targetPage<Math.min(...labels)?'previous':null;
    const point=direction==='next'?list.nextPages:direction==='previous'?list.previousPages:null;
    if(!point)throw Error('基地飞机目标页超出当前可确认的页码范围');
    await session.input(point.x,point.y,undefined,'click',{settleMs:0,controlId:'airbase.'+direction+'-pages'});
    list=await session.until('airbase-catalog',context,reading=>reading.valid&&
      JSON.stringify([reading.page,reading.pages.map(row=>row.page)])!==signature,6000);
    record('page-group');
  }
  const rowContext={...context,category:list.category,page:list.page,row:list.targetRow};
  const row=await session.until('airbase-row',rowContext,reading=>reading.valid,6000);
  await session.input(row.point.x,row.point.y,undefined,'click',{settleMs:0,controlId:'airbase.row.'+list.targetRow});
  const confirmation=await session.until('airbase-selection',context,reading=>reading.valid,6000);
  const done=await submit(()=>session.input(confirmation.point.x,confirmation.point.y,
    {path:'api_req_air_corps/set_plane',area,base,slot,item:itemId},'click',{settleMs:0,controlId:'airbase.confirm'}),
    'airbase-stock-done',context);
  return {ok:true,changed:1,state:done.state};
}

async function exchangeBaseAircraft(session,{operation,verifiedInventory,onCheckpoint}={}){
  const op=operation,store=session.host.getStore(),inventory=baseInventory(store.info);
  if(!op||op.kind!=='crossSwap'||!inventory||JSON.stringify(inventory)!==JSON.stringify(verifiedInventory))
    throw Error('跨队交换前基地库存已变化');
  const destination=inventory.find(row=>row.area===op.areaId&&row.base===op.base),
    donor=inventory.find(row=>row.area===op.areaId&&row.base===op.sourceBase);
  const left=destination?.slots.find(row=>row.slot===op.slotId),right=donor?.slots.find(row=>row.slot===op.sourceSlotId);
  if(!left||!right||left.item!==op.previousId||right.item!==op.itemId||left.state!==1||right.state!==1)
    throw Error('跨队交换双方飞机已变化');
  const live=store.info.airbase.find(row=>row.api_area_id===op.areaId&&row.api_rid===op.base);
  const beforeSlots=destination.slots.map(row=>({slotId:row.slot,itemId:row.item,state:row.state}));
  await placeStockAircraft(session,{area:op.areaId,base:op.base,slot:op.slotId,itemId:op.itemId,previousId:op.previousId,
    sourceBase:op.sourceBase,sourceSlot:op.sourceSlotId,mode:live?.api_action_kind,beforeSlots,verifiedInventory:inventory});
  [left.item,right.item]=[right.item,left.item];
  const after=baseInventory(session.host.getStore().info);
  if(!after||JSON.stringify(after)!==JSON.stringify(inventory))throw Error('跨队交换结果未确认，请核对后重试');
  onCheckpoint?.({inventory:after,operation:op,area:op.areaId,base:op.base});
  return {ok:true,changed:1};
}

// The native all-supply button submits asynchronously after its animation.
// Pin every squadron and never repeat a submission that was not confirmed.
async function supplyOpenBase(session,{area,base,mode}={}){
  const bases=(session.host.getStore().info.airbase||[]).filter(row=>row.api_area_id===area&&row.api_rid===base);
  const planes=bases[0]?.api_plane_info;
  if(bases.length!==1||!Array.isArray(planes)||planes.length!==4)throw Error('基地补给资料不完整');
  const beforeSlots=planes.map(p=>({slotId:p.api_squadron_id,itemId:p.api_slotid,state:p.api_state,
    count:p.api_state===0&&p.api_slotid===0?(p.api_count??0):p.api_count,
    maxCount:p.api_state===0&&p.api_slotid===0?(p.api_max_count??0):p.api_max_count})).sort((a,b)=>a.slotId-b.slotId);
  if(beforeSlots.some((p,i)=>p.slotId!==i+1)||beforeSlots.some(p=>!Number.isSafeInteger(p.count)||!Number.isSafeInteger(p.maxCount)||p.count<0||p.count>p.maxCount))
    throw Error('基地补给数量尚未同步');
  const slots=beforeSlots.filter(p=>p.state===1&&p.count<p.maxCount).map(p=>p.slotId);
  if(!slots.length)return {changed:0};
  const context={area,base,mode,beforeSlots,slots};
  const submit=prepareChange(session,{base,operation:'supply'});
  const control=await session.until('airbase-supply',context,reading=>reading.valid,6000);
  await submit(()=>session.input(control.point.x,control.point.y,{path:'api_req_air_corps/supply',area,base,slots},'click',
    {settleMs:0,controlId:'airbase.supply-all'}),'airbase-supply-done',context,15000);
  return {changed:1};
}

// A single-base transaction for a currently open base panel. Validate every
// requested operation before the first click; unsupported removal must not be
// discovered only after other planes have already been moved.
async function configureOpenBase(session,{area,base:target,resumeSlot=0,verifiedInventory,onCheckpoint,supplyAfterExchange=false}={}){
  const initial=session.host.getStore(),currentInventory=baseInventory(initial.info);
  const verified=Array.isArray(verifiedInventory)&&currentInventory&&JSON.stringify(verifiedInventory)===JSON.stringify(currentInventory);
  const planning=initial.airbaseSync?.complete===true?initial:verified?
    {...initial,airbaseSync:{...initial.airbaseSync,complete:true}}:initial;
  const plan=planLandBases(planning,{area,bases:[target]}),base=plan.bases[0];
  if(initial.airbaseSync?.relocationsComplete!==true)throw Error('飞机转场状态尚未同步，请先回到母港');
  assertExecutable(plan);
  if(resumeSlot&&!(base.operations[0]?.kind==='set'&&base.operations[0].slotId===resumeSlot))
    throw Error('当前飞机列表与待配置槽位不一致，未开始配置');
  let universe=baseInventory(initial.info);if(!universe)throw Error('基地库存资料不完整，未开始配置');
  let changed=0;
  for(const op of base.operations){
    const live=session.host.getStore(),inventory=baseInventory(live.info);
    if(!inventory||JSON.stringify(inventory)!==JSON.stringify(universe))throw Error('基地库存已变化，停止配置');
    const observed=universe.find(row=>row.area===base.areaId&&row.base===base.rid);
    if(!observed)throw Error('目标基地已变化，停止配置');
    const beforeSlots=observed.slots.map(row=>({slotId:row.slot,itemId:row.item,state:row.state}));
    if(op.kind==='set'){
      const result=await placeStockAircraft(session,{area:base.areaId,base:base.rid,slot:op.slotId,itemId:op.itemId,
        mode:base.currentMode,beforeSlots,verifiedInventory:universe,resumePicker:resumeSlot===op.slotId&&changed===0});
      const dest=observed.slots.find(row=>row.slot===op.slotId);dest.item=op.itemId;dest.state=result.state;
    }else if(op.kind==='swap'){
      const source=observed.slots.find(row=>row.slot===op.sourceSlotId),dest=observed.slots.find(row=>row.slot===op.slotId);
      if(!source||!dest)throw Error('目标基地槽位已变化，停止配置');
      await swapAircraftPositions(session,{area:base.areaId,base:base.rid,from:source.slot,to:dest.slot,
        itemId:op.itemId,targetItemId:dest.item,mode:base.currentMode,beforeSlots});
      [source.item,dest.item]=[dest.item,source.item];[source.state,dest.state]=[dest.state,source.state];
    }else throw Error('不支持的基地操作');
    const after=baseInventory(session.host.getStore().info);
    if(!after||JSON.stringify(after)!==JSON.stringify(universe))throw Error('基地状态未按预期更新，请先核对后再重试');
    onCheckpoint?.({inventory:after,operation:op,area:base.areaId,base:base.rid});
    changed++;
  }
  if(base.operations.length||base.modeChange||base.needsSupply||supplyAfterExchange){
    const supply=await supplyOpenBase(session,{area:base.areaId,base:base.rid,mode:base.currentMode});
    changed+=supply.changed;
  }
  if(base.modeChange){
    await changeBaseAction(session,{area:base.areaId,base:base.rid,currentMode:base.currentMode,mode:base.mode});
    onCheckpoint?.({inventory:baseInventory(session.host.getStore().info),operation:{kind:'mode',mode:base.mode},area:base.areaId,base:base.rid});changed++;
  }
  return {ok:true,changed,panelOpen:!base.modeChange};
}
module.exports={enterBase,openBaseFromArea,selectBase,closeBase,moveAircraftToEmptySlot,swapAircraftPositions,changeBaseAction,placeStockAircraft,exchangeBaseAircraft,supplyOpenBase,configureOpenBase};
