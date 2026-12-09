'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {openBaseFromArea,selectBase,moveAircraftToEmptySlot,swapAircraftPositions,changeBaseAction,placeStockAircraft,exchangeBaseAircraft,supplyOpenBase,configureOpenBase}=require('../../src/execution/land_base');
const {ControlObserver}=require('../../src/execution/control_observer');
const {Session}=require('../../src/execution/session');
const context={area:6,base:3,from:3,to:4,itemId:7,mode:2,beforeSlots:[
  {slotId:1,itemId:5,state:2},{slotId:2,itemId:0,state:0},{slotId:3,itemId:7,state:1},{slotId:4,itemId:0,state:0}]};
test('switching bases verifies the current panel, a clean target tab and the resulting panel',async()=>{
  const calls=[],session={controlMode:true,until:async(kind,arg,predicate)=>{
    calls.push([kind,arg]);const result={valid:true,area:6,base:arg.base||1,point:{x:10,y:20}};assert(predicate(result));return result;},
    input:async(_x,_y,mutation,_kind,options)=>{assert.equal(mutation,undefined);calls.push(options.controlId);}};
  await selectBase(session,6,2,1);
  assert.deepEqual(calls,[['airbase-panel',{area:6,base:1}],['airbase-tab',{area:6,base:2}],
    'airbase.tab.2',['airbase-panel',{area:6,base:2}]]);
});
test('an unconfirmed base tab stops without clicking or attempting recovery',async()=>{
  let inputs=0;const session={controlMode:true,until:async kind=>{if(kind==='airbase-tab')throw Error('tab not confirmed');return {valid:true};},
    input:async()=>{inputs++;}};
  await assert.rejects(selectBase(session,6,2,1),/tab not confirmed/);assert.equal(inputs,0);
});
test('reopening after a committed mode starts at the verified area without navigating home',async()=>{
  const calls=[],session={controlMode:true,until:async(kind,arg,predicate)=>{
    calls.push([kind,arg]);const result={valid:true,area:6,base:arg.base||1,point:{x:10,y:20}};assert(predicate(result));return result;},
    input:async(_x,_y,_mutation,_kind,options)=>calls.push(options.controlId)};
  await openBaseFromArea(session,6,2);
  assert.deepEqual(calls,[['airbase-area',{}],['airbase-navigation',{stage:'open',area:6}],'airbase.nav.open',
    ['airbase-panel',{area:6}],['airbase-panel',{area:6,base:1}],['airbase-tab',{area:6,base:2}],
    'airbase.tab.2',['airbase-panel',{area:6,base:2}]]);
});
test('base move submits once and confirms only after the observed result',async()=>{
  const calls=[],session={until:async kind=>{calls.push(kind);return {valid:true};},drag:async mutation=>calls.push(mutation),confirmMutation:()=>calls.push('confirm')};
  assert.deepEqual(await moveAircraftToEmptySlot(session,context),{ok:true,changed:1});
  assert.deepEqual(calls,['airbase-swap',{path:'api_req_air_corps/set_plane',area:6,base:3,slot:4,item:7},'airbase-swap-done','confirm']);
});
test('an unconfirmed base move is not retried or marked complete',async()=>{
  let inputs=0,confirmed=false;const session={until:async kind=>{if(kind==='airbase-swap-done')throw Error('timeout');return {valid:true};},
    drag:async()=>{inputs++;},confirmMutation:()=>{confirmed=true;}};
  await assert.rejects(moveAircraftToEmptySlot(session,context),/timeout/);assert.equal(inputs,1);assert.equal(confirmed,false);
});
test('an occupied same-base swap uses the target instance and the same exact game request',async()=>{
  const calls=[],session={until:async kind=>{calls.push(kind);return {valid:true};},drag:async mutation=>calls.push(mutation),confirmMutation:()=>calls.push('confirm')};
  const swap={...context,targetItemId:8};assert.deepEqual(await swapAircraftPositions(session,swap),{ok:true,changed:1});
  assert.deepEqual(calls,['airbase-swap',{path:'api_req_air_corps/set_plane',area:6,base:3,slot:4,item:7},'airbase-swap-done','confirm']);
  assert.throws(()=>moveAircraftToEmptySlot(session,swap),/不是空槽/);
});
test('base action cycles locally and submits exactly once when the panel closes',async()=>{
  const calls=[],point={x:10,y:20};let mode=0;
  const session={until:async(kind,arg,predicate)=>{calls.push(kind);const result={valid:kind!=='airbase-action'||arg.mode===mode,point};assert(predicate(result));return result;},
    input:async(x,y,mutation,kind,options)=>{calls.push(options.controlId);if(options.controlId==='airbase.action')mode=(mode+1)%5;
      if(options.controlId==='airbase.close')assert.deepEqual(mutation,{path:'api_req_air_corps/set_action',area:6,base:1,mode:2});},
    confirmMutation:()=>calls.push('confirm')};
  assert.deepEqual(await changeBaseAction(session,{area:6,base:1,currentMode:0,mode:2}),{ok:true,changed:1});
  assert.deepEqual(calls,['airbase-action-start','airbase-action','airbase.action','airbase-action','airbase-action','airbase.action',
    'airbase-action','airbase.close','airbase-action-done','confirm']);
});
test('base action waits for the native tag animation between consecutive clicks',async()=>{
  let now=0,mode=0,animationUntil=0,scene='airbase',submitted=0;
  const clicks=[],point={x:100,y:200},control=(id,meta={})=>({id,...meta,attached:true,visible:true,rendered:true,enabled:true,
    point,bounds:{left:80,right:120,top:180,bottom:220}});
  const store={info:{airbase:[{api_area_id:6,api_rid:1,api_action_kind:0}]}};
  const host={check(){},cancel(){},getStore:()=>store,readControls:async()=>{
    if(scene==='airbase-area')return {version:1,valid:true,blocked:false,scene,area:6,controls:[]};
    const action=control('airbase.action',{area:6,base:1,mode}),close=control('airbase.close',{area:6,base:1,mode});
    return {version:1,valid:true,blocked:false,scene,controls:[action,close],airbase:{area:6,base:1,mode,phase:'base',
      action,close,actionAnimating:now<animationUntil,models:[{base:1,mode:0,pendingMode:-1,nameChanged:false}]}};
  },input:async({mutation})=>{
    if(mutation){submitted++;assert.equal(mode,2);store.info.airbase[0].api_action_kind=mode;scene='airbase-area';return;}
    clicks.push(now);if(now>=animationUntil){mode=(mode+1)%5;animationUntil=now+400;}
  }};
  const observer=new ControlObserver(host);await observer.start();const session=new Session(host,observer,{now:()=>now});
  session.wait=async ms=>{now+=ms;};
  assert.deepEqual(await changeBaseAction(session,{area:6,base:1,currentMode:0,mode:2}),{ok:true,changed:1});
  assert.equal(clicks.length,2);assert(clicks[1]-clicks[0]>=400);assert.equal(submitted,1);assert.equal(session.metrics.confirmedMutations,1);
});
test('an interrupted local base mode change remains marked pending without submitting',async()=>{
  let submitted=0,reads=0;const session={until:async(kind,_arg,predicate)=>{
    if(kind==='airbase-action'&&++reads===2)throw Object.assign(new Error('control unavailable'),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});
    const result={valid:true,point:{x:10,y:20}};assert(predicate(result));return result;
  },input:async(_x,_y,mutation)=>{if(mutation)submitted++;},confirmMutation:()=>{}};
  await assert.rejects(changeBaseAction(session,{area:6,base:3,currentMode:0,mode:2}),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});
  assert.equal(session.landBaseLocalEditPending,true);assert.equal(submitted,0);
});
test('a mode-tag input is safe to recover only if rejected before dispatch',async()=>{
  for(const dispatched of [false,true]){
    const session={actionId:4,until:async(_kind,_arg,predicate)=>{const r={valid:true,point:{x:10,y:20}};assert(predicate(r));return r;},
      input:async()=>{if(dispatched)session.actionId++;throw Object.assign(new Error('control unavailable'),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});}};
    await assert.rejects(changeBaseAction(session,{area:6,base:3,currentMode:0,mode:1}),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});
    assert.equal(session.landBaseLocalEditPending,dispatched);
  }
});
test('a later rejected mode-tag preflight does not clear an earlier local edit',async()=>{
  let mode=0;const session={actionId:1,until:async(_kind,_arg,predicate)=>{const r={valid:true,point:{x:10,y:20}};assert(predicate(r));return r;},
    input:async()=>{if(mode===0){mode++;session.actionId++;return;}throw Object.assign(new Error('control unavailable'),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});}};
  await assert.rejects(changeBaseAction(session,{area:6,base:3,currentMode:0,mode:2}),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});
  assert.equal(session.landBaseLocalEditPending,true);
});
test('stock plane placement searches categories, confirms the exact row and submits once',async()=>{
  const calls=[],point={x:10,y:20},ctx={...context,slot:4};let category=0,page=1;
  const session={until:async(kind,arg,predicate)=>{calls.push(kind);let result={valid:true,point};
    if(kind==='airbase-catalog')result={valid:true,category,page,targetPage:category===1?3:null,targetRow:8,
      categories:category===0?[{category:1,point}]:[],pages:[{page:3,point}]};
    assert(predicate(result));return result;},input:async(x,y,mutation,kind,options)=>{
      calls.push(options.controlId);if(options.controlId==='airbase.category.1')category=1;if(options.controlId==='airbase.page.3')page=3;
      if(options.controlId==='airbase.confirm')assert.deepEqual(mutation,{path:'api_req_air_corps/set_plane',area:6,base:3,slot:4,item:7});
    },confirmMutation:()=>calls.push('confirm')};
  assert.equal((await placeStockAircraft(session,ctx)).changed,1);
  assert.deepEqual(calls,['airbase-slot','airbase.slot.4','airbase-catalog','airbase.category.1','airbase-catalog',
    'airbase.page.3','airbase-catalog','airbase-row','airbase.row.8','airbase-selection','airbase.confirm','airbase-stock-done','confirm']);
});
test('cross-team placement submits once and checkpoints both exact aircraft',async()=>{
  const make=item=>[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:n===1?item:0,api_state:n===1?1:0}));
  const a=make(5),b=make(7),store={info:{airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:a},
    {api_area_id:6,api_rid:2,api_action_kind:0,api_plane_info:b}]}},point={x:10,y:20},calls=[];
  const operation={kind:'crossSwap',areaId:6,base:1,slotId:1,itemId:7,previousId:5,sourceBase:2,sourceSlotId:1};
  const inventory=require('../../src/domain/fleet/land_base_inventory').baseInventory(store.info);
  const session={host:{getStore:()=>store},until:async(kind,arg,predicate)=>{
    calls.push(kind);const result=kind==='airbase-catalog'?{valid:true,category:0,page:1,targetPage:1,targetRow:0,categories:[],pages:[]}:{valid:true,point,state:1};
    assert(predicate(result));return result;
  },input:async(_x,_y,mutation,_kind,opts)=>{if(opts.controlId==='airbase.confirm'){
    calls.push('submitted');assert.equal(mutation.item,7);a[0].api_slotid=7;b[0].api_slotid=5;
  }},confirmMutation:()=>calls.push('confirmed')};
  let checkpoint;const result=await exchangeBaseAircraft(session,{operation,verifiedInventory:inventory,onCheckpoint:value=>{checkpoint=value;}});
  assert.equal(result.changed,1);assert.equal(calls.filter(x=>x==='submitted').length,1);
  assert.equal(checkpoint.inventory[0].slots[0].item,7);assert.equal(checkpoint.inventory[1].slots[0].item,5);
  await assert.rejects(exchangeBaseAircraft(session,{operation,verifiedInventory:inventory}),/库存已变化/);
});
test('unconfirmed cross-team exchange never confirms or repeats the submission',async()=>{
  const make=item=>[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:n===1?item:0,api_state:n===1?1:0}));
  const store={info:{airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:make(5)},
    {api_area_id:6,api_rid:2,api_action_kind:0,api_plane_info:make(7)}]}},point={x:10,y:20};
  const operation={kind:'crossSwap',areaId:6,base:1,slotId:1,itemId:7,previousId:5,sourceBase:2,sourceSlotId:1};
  const inventory=require('../../src/domain/fleet/land_base_inventory').baseInventory(store.info);let submitted=0,confirmed=0,checkpoints=0;
  const session={host:{getStore:()=>store},until:async(kind,_arg,predicate)=>{
    if(kind==='airbase-stock-done')throw Error('exchange outcome unknown');
    const result=kind==='airbase-catalog'?{valid:true,category:0,page:1,targetPage:1,targetRow:0,categories:[],pages:[]}:{valid:true,point};assert(predicate(result));return result;
  },input:async(_x,_y,_mutation,_kind,opts)=>{if(opts.controlId==='airbase.confirm')submitted++;},confirmMutation:()=>confirmed++};
  await assert.rejects(exchangeBaseAircraft(session,{operation,verifiedInventory:inventory,onCheckpoint:()=>checkpoints++}),/outcome unknown/);
  assert.equal(submitted,1);assert.equal(confirmed,0);assert.equal(checkpoints,0);
});
test('a verified existing picker can resume without opening its slot again',async()=>{
  const calls=[],point={x:10,y:20},ctx={...context,slot:4,resumePicker:true};
  const session={until:async(kind,arg,predicate)=>{calls.push(kind);const result=kind==='airbase-catalog'?
    {valid:true,category:1,page:1,targetPage:1,targetRow:0,categories:[],pages:[]}:{valid:true,point};assert(predicate(result));return result;},
    input:async(x,y,mutation,kind,options)=>calls.push(options.controlId),confirmMutation:()=>calls.push('confirmed')};
  await placeStockAircraft(session,ctx);assert(!calls.includes('airbase-slot'));assert(!calls.includes('airbase.slot.4'));assert.equal(calls.at(-1),'confirmed');
});
test('stock plane placement advances page groups before choosing the exact page',async()=>{
  const calls=[],point={x:10,y:20},ctx={...context,slot:4};let page=1,group=0;
  const session={until:async(kind,arg,predicate)=>{let result={valid:true,point};if(kind==='airbase-catalog')result={valid:true,category:1,page,
    targetPage:8,targetRow:0,categories:[],pages:(group?[6,7,8,9]:[2,3,4,5]).map(page=>({page,point})),nextPages:point};
    assert(predicate(result));return result;},input:async(x,y,mutation,kind,options)=>{calls.push(options.controlId);
      if(options.controlId==='airbase.next-pages'){group=1;page=6;}if(options.controlId==='airbase.page.8')page=8;},confirmMutation:()=>calls.push('confirmed')};
  assert.equal((await placeStockAircraft(session,ctx)).changed,1);
  assert(calls.includes('airbase.next-pages'));assert(calls.includes('airbase.page.8'));assert.equal(calls.at(-1),'confirmed');
});
test('open-base configuration keeps pinned full inventory through sequential stock placements',async()=>{
  const planes=[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:0,api_state:0,api_count:0,api_max_count:0}));
  const store={airbaseSync:{complete:true,relocationsComplete:true},info:{ships:{},airbaseRelocations:[],
    equips:{7:{api_slotitem_id:1},8:{api_slotitem_id:1}},airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:planes}]},
    const:{$equips:{1:{api_type:[0,0,47]}}}};
  const target={areaId:6,rid:1,mode:0,modePlanned:true,slots:[7,8,0,0].map((itemId,i)=>({slotId:i+1,itemId}))};
  let submits=0;const point={x:10,y:20};
  const session={host:{getStore:()=>store},until:async(kind,arg,predicate)=>{let result={valid:true,point};
    if(kind==='airbase-catalog')result={valid:true,category:0,page:1,targetPage:1,targetRow:0,categories:[],pages:[]};
    if(kind==='airbase-stock-done')result.state=1;
    if(kind==='airbase-slot'&&submits)assert.deepEqual(arg.verifiedInventory,require('../../src/domain/fleet/land_base_inventory').baseInventory(store.info));
    assert(predicate(result));return result;},input:async(x,y,mutation,kind,options)=>{
      if(options.controlId==='airbase.confirm'){const slot=planes.find(row=>row.api_squadron_id===mutation.slot);slot.api_slotid=mutation.item;slot.api_state=1;
        store.airbaseSync.complete=false;submits++;}},confirmMutation:()=>{}};
  assert.deepEqual(await configureOpenBase(session,{area:'6-4',base:target}),{ok:true,changed:2,panelOpen:true});assert.equal(submits,2);
});
test('replanning after a confirmed relocating placement submits only the remaining plane',async()=>{
  const planes=[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:0,api_state:0,api_count:0,api_max_count:0}));
  const store={airbaseSync:{complete:true,relocationsComplete:true},info:{ships:{},airbaseRelocations:[],
    equips:{7:{api_slotitem_id:1},8:{api_slotitem_id:1}},airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:planes}]},
    const:{$equips:{1:{api_type:[0,0,47]}}}};
  const target={areaId:6,rid:1,mode:0,slots:[7,8,0,0].map((itemId,i)=>({slotId:i+1,itemId}))},point={x:10,y:20},sent=[];
  let failed=false,checkpoint;
  const session={host:{getStore:()=>store},until:async(kind,arg,predicate)=>{
    if(kind==='airbase-slot'&&arg.slot===2&&!failed){failed=true;throw Object.assign(new Error('control unavailable'),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});}
    const result=kind==='airbase-catalog'?{valid:true,category:0,page:1,targetPage:1,targetRow:0,categories:[],pages:[]}:
      {valid:true,point,state:kind==='airbase-stock-done'?2:undefined};assert(predicate(result));return result;
  },input:async(_x,_y,mutation,_kind,options)=>{if(options.controlId==='airbase.confirm'){
    sent.push(mutation.item);const slot=planes[mutation.slot-1];slot.api_slotid=mutation.item;slot.api_state=2;store.airbaseSync.complete=false;
  }},confirmMutation:()=>{}};
  await assert.rejects(configureOpenBase(session,{area:'6-4',base:target,onCheckpoint:event=>{checkpoint=event.inventory;}}),{code:'CONTROL_RECOGNITION_UNAVAILABLE'});
  assert.deepEqual(sent,[7]);assert.equal(checkpoint[0].slots[0].item,7);
  const result=await configureOpenBase(session,{area:'6-4',base:target,verifiedInventory:checkpoint});
  assert.equal(result.changed,1);assert.deepEqual(sent,[7,8]);
});
test('unsupported removal is rejected before any base input',async()=>{
  const store={airbaseSync:{complete:true,relocationsComplete:true},info:{ships:{},airbaseRelocations:[],
    equips:{7:{api_slotitem_id:1},8:{api_slotitem_id:1}},airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,
      api_plane_info:[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:n===1?7:0,api_state:n===1?1:0,api_count:0,api_max_count:0}))}]},
    const:{$equips:{1:{api_type:[0,0,47]}}}};
  const base={areaId:6,rid:1,mode:0,slots:[0,0,0,0].map((itemId,i)=>({slotId:i+1,itemId}))};let inputs=0;
  const session={host:{getStore:()=>store},until:async()=>{inputs++;},input:async()=>{inputs++;}};
  await assert.rejects(configureOpenBase(session,{area:'6-4',base}),/尚未支持/);assert.equal(inputs,0);
});
test('replacement configures the pinned warehouse plane and retains the observed relocation state',async()=>{
  const planes=[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:n===1?7:0,api_state:n===1?1:0,api_count:0,api_max_count:0}));
  const store={airbaseSync:{complete:true,relocationsComplete:true},info:{ships:{},airbaseRelocations:[],
    equips:{7:{api_slotitem_id:1},8:{api_slotitem_id:1}},airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:planes}]},
    const:{$equips:{1:{api_type:[0,0,47]}}}};
  const target={areaId:6,rid:1,mode:0,slots:[8,0,0,0].map((itemId,i)=>({slotId:i+1,itemId}))},point={x:10,y:20};
  let submits=0;const session={host:{getStore:()=>store},until:async(kind,arg,predicate)=>{
    const result=kind==='airbase-catalog'?{valid:true,category:0,page:1,targetPage:1,targetRow:0,categories:[],pages:[]}:
      {valid:true,point,state:kind==='airbase-stock-done'?2:undefined};assert(predicate(result));return result;
  },input:async(x,y,mutation,kind,options)=>{if(options.controlId==='airbase.confirm'){
    assert.equal(mutation.item,8);planes[0].api_slotid=8;planes[0].api_state=2;store.info.airbaseRelocations=[{itemId:7}];submits++;
  }},confirmMutation:()=>{}};
  assert.deepEqual(await configureOpenBase(session,{area:'6-4',base:target}),{ok:true,changed:1,panelOpen:true});
  assert.equal(submits,1);assert.equal(planes[0].api_state,2);
});
test('an unconfirmed replacement is never submitted twice or confirmed',async()=>{
  const point={x:10,y:20},ctx={...context,slot:3,itemId:8};let submissions=0,confirmed=false;
  const session={until:async(kind,arg,predicate)=>{
    if(kind==='airbase-stock-done')throw Error('replacement outcome unknown');
    const result=kind==='airbase-catalog'?{valid:true,category:0,page:1,targetPage:1,targetRow:0,categories:[],pages:[]}:{valid:true,point};
    assert(predicate(result));return result;
  },input:async(x,y,mutation)=>{if(mutation)submissions++;},confirmMutation:()=>{confirmed=true;}};
  await assert.rejects(placeStockAircraft(session,ctx),/outcome unknown/);
  assert.equal(submissions,1);assert.equal(confirmed,false);
});
test('pending refresh is accepted only with the exact verified full base inventory',async()=>{
  const planes=[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:0,api_state:0,api_count:0,api_max_count:0}));
  const store={airbaseSync:{complete:false,relocationsComplete:true},info:{ships:{},airbaseRelocations:[],
    equips:{7:{api_slotitem_id:1}},airbase:[{api_area_id:6,api_rid:1,api_action_kind:0,api_plane_info:planes}]},
    const:{$equips:{1:{api_type:[0,0,47]}}}};
  const base={areaId:6,rid:1,mode:0,slots:[7,0,0,0].map((itemId,i)=>({slotId:i+1,itemId}))};
  const inventory=require('../../src/domain/fleet/land_base_inventory').baseInventory(store.info),point={x:10,y:20};
  const session={host:{getStore:()=>store},until:async(kind,arg,predicate)=>{
    const value=kind==='airbase-catalog'?{valid:true,category:0,page:1,targetPage:1,targetRow:0,categories:[],pages:[]}:{valid:true,point,state:1};
    assert(predicate(value));return value;
  },input:async(x,y,mutation,kind,options)=>{if(options.controlId==='airbase.confirm'){planes[0].api_slotid=7;planes[0].api_state=1;}},confirmMutation:()=>{}};
  await assert.rejects(configureOpenBase(session,{area:'6-4',base}),/尚未完整同步/);
  assert.equal((await configureOpenBase(session,{area:'6-4',base,verifiedInventory:inventory})).changed,1);
  await assert.rejects(configureOpenBase(session,{area:'6-4',base,verifiedInventory:inventory}),/尚未完整同步/);
});

test('base resupply sends the ready incomplete squadron list once and waits for confirmation',async()=>{
  const planes=[{api_squadron_id:1,api_slotid:7,api_state:1,api_count:9,api_max_count:18},
    {api_squadron_id:2,api_slotid:8,api_state:2,api_count:0,api_max_count:18},
    ...[3,4].map(n=>({api_squadron_id:n,api_slotid:0,api_state:0,api_count:0,api_max_count:0}))];
  const store={info:{airbase:[{api_area_id:6,api_rid:1,api_plane_info:planes}]}};const calls=[];
  const session={host:{getStore:()=>store},until:async(kind,arg)=>{calls.push(kind);return {valid:true,point:{x:1,y:2}};},
    input:async(x,y,mutation,kind,options)=>{calls.push(mutation);assert.equal(options.controlId,'airbase.supply-all');planes[0].api_count=18;},
    confirmMutation:()=>calls.push('confirmed')};
  assert.deepEqual(await supplyOpenBase(session,{area:6,base:1,mode:1}),{changed:1});
  assert.deepEqual(calls,['airbase-supply',{path:'api_req_air_corps/supply',area:6,base:1,slots:[1]},'airbase-supply-done','confirmed']);
  assert.deepEqual(await supplyOpenBase(session,{area:6,base:1,mode:1}),{changed:0});
  planes[0].api_count=9;session.until=async kind=>{if(kind==='airbase-supply-done')throw Error('unconfirmed');return {valid:true,point:{x:1,y:2}};};
  await assert.rejects(supplyOpenBase(session,{area:6,base:1,mode:1}),/unconfirmed/);
  assert.equal(calls.filter(c=>typeof c==='object').length,2);
});
test('a base with unchanged loadout supplies its empty third ready squadron',async()=>{
  const planes=[1,2,3,4].map(n=>({api_squadron_id:n,api_slotid:n,api_state:1,api_count:n===3?0:18,api_max_count:18}));
  const store={airbaseSync:{complete:true,relocationsComplete:true},info:{ships:{},airbaseRelocations:[],
    equips:Object.fromEntries([1,2,3,4].map(id=>[id,{api_slotitem_id:1}])),airbase:[{api_area_id:6,api_rid:1,api_action_kind:1,api_plane_info:planes}]},
    const:{$equips:{1:{api_type:[0,0,47]}}}};
  const target={areaId:6,rid:1,mode:1,slots:planes.map(p=>({slotId:p.api_squadron_id,itemId:p.api_slotid}))};
  const requests=[],session={host:{getStore:()=>store},until:async(kind,arg,predicate)=>{const value={valid:true,point:{x:1,y:2}};assert(predicate(value));return value;},
    input:async(_x,_y,mutation)=>{requests.push(mutation);planes[2].api_count=18;},confirmMutation:()=>{}};
  const result=await configureOpenBase(session,{area:'6-4',base:target});
  assert.deepEqual(requests,[{path:'api_req_air_corps/supply',area:6,base:1,slots:[3]}]);
  assert.equal(result.changed,1);assert.equal(planes[2].api_count,18);
  assert.equal((await configureOpenBase(session,{area:'6-4',base:target})).changed,0);
});
test('a base with empty uncounted slots can supply its occupied squadron',async()=>{
  const planes=[1,2,3,4].map(n=>n===3?{api_squadron_id:n,api_slotid:7,api_state:1,api_count:4,api_max_count:18}:
    {api_squadron_id:n,api_slotid:0,api_state:0});
  const store={info:{airbase:[{api_area_id:6,api_rid:3,api_plane_info:planes}]}},requests=[];
  const session={host:{getStore:()=>store},until:async(_kind,arg,predicate)=>{
    assert.deepEqual(arg.slots,[3]);const result={valid:true,point:{x:1,y:2}};assert(predicate(result));return result;
  },input:async(_x,_y,mutation)=>{requests.push(mutation);planes[2].api_count=18;},confirmMutation:()=>{}};
  assert.equal((await supplyOpenBase(session,{area:6,base:3,mode:2})).changed,1);
  assert.deepEqual(requests[0].slots,[3]);
});
