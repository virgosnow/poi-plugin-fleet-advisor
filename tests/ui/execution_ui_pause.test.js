'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fixture=require('../helpers/workbench_fixture'),W=require('../../src/ui/workbench/workbench_model'),V=require('../../src/ui/models/presentation_model'),F=require('../../src/ui/fleet/current_fleet_model');
const {Controller}=require('../../src/application/controller');
const find=(node,predicate)=>node&&typeof node==='object'&&(predicate(node)?node:(node.children||[]).map(child=>find(child,predicate)).find(Boolean));
const text=node=>typeof node==='string'||typeof node==='number'?String(node):(node?.children||[]).map(text).join('');

function harness(t,create,options){
  const hooks=[],timeouts=[],intervals=[];let index=0,changed=false,pending=[],props={},tree;
  t.mock.method(global,'setTimeout',(fn,ms)=>{const timer={fn,ms,active:true};timeouts.push(timer);return timer;});
  t.mock.method(global,'clearTimeout',timer=>{if(timer)timer.active=false;});
  t.mock.method(global,'setInterval',(fn,ms)=>{const timer={fn,ms,active:true};intervals.push(timer);return timer;});
  t.mock.method(global,'clearInterval',timer=>{if(timer)timer.active=false;});
  const React={createElement:(type,props,...children)=>({type,props:props||{},children:children.flat()}),
    useState(initial){const i=index++;if(!(i in hooks))hooks[i]={value:typeof initial==='function'?initial():initial};return [hooks[i].value,value=>{const next=typeof value==='function'?value(hooks[i].value):value;if(!Object.is(next,hooks[i].value)){hooks[i].value=next;changed=true;}}];},
    useRef(initial){const i=index++;return hooks[i]||(hooks[i]={current:initial});},
    useEffect(fn,deps){const i=index++,previous=hooks[i];if(!previous||deps.some((value,j)=>!Object.is(value,previous.deps[j]))){pending.push(()=>{previous?.cleanup?.();hooks[i]={deps,cleanup:fn()};});}}
  };
  const Component=create(React,options),names=[...String(Component).split('React.useRef')[0].matchAll(/\[\s*(\w+)\s*,\s*\w+\s*\]\s*=\s*React\.useState\(/g)].map(m=>m[1]);
  const render=next=>{props={...props,...next};for(let turn=0;turn<15;turn++){changed=false;index=0;pending=[];tree=Component(props);for(const effect of pending)effect();if(!changed)return tree;}throw Error('Render did not settle');};
  t.after(()=>{for(const hook of hooks)hook?.cleanup?.();});
  return {render,get tree(){return tree;},set(name,value){const i=names.indexOf(name);assert(i>=0,name);hooks[i].value=value;},
    get(name){const i=names.indexOf(name);assert(i>=0,name);return hooks[i].value;},
    flushChecks(){const active=timeouts.filter(timer=>timer.active&&timer.ms===80);for(const timer of active){timer.active=false;timer.fn();}render();return active.length;},intervals,timeouts};
}

for(const kind of ['normal','expedition'])test(`${kind} application freezes calculations and refreshes once after success, failure or stop`,t=>{
  // Asset loading is unrelated to the execution lifecycle and needs no host.
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  let store=fixture();const controller=new Controller({getStore:()=>store});
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]}),listExpeditions:()=>({missions:[]}),preview:(...args)=>controller.preview(...args),
    recommendNormalFleet:()=>assert.fail('Execution must not search'),recommendExpeditionFleet:()=>assert.fail('Execution must not search'),
    recommendNormalEquipment:()=>assert.fail('Execution must not fit'),recommendExpeditionEquipment:()=>assert.fail('Execution must not fit')};
  const inspect=t.mock.method(W,'inspect'),summary=t.mock.method(W,'fleetSummary'),rows=t.mock.method(V,'fleetRows'),preview=t.mock.method(service,'preview'),changes=t.mock.method(W,'changeSummary'),options=t.mock.method(W,'prepareEquipmentOptions');
  const spies=[inspect,summary,rows,preview,changes];
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind,busy:false,hidden:false});h.set('slots',[W.entry(store,1),W.entry(store,2),null,null,null,null]);
  h.set('choices',[{key:'completed'}]); // Applying starts from a completed, inspected draft.
  h.render();h.flushChecks();
  for(const outcome of ['success','error','stopped']){
    const oldText=text(find(h.tree,n=>n.props.className==='paa-wb-ships'));
    h.set('popup',{index:0,slot:0});h.render({busy:true});const before=spies.map(spy=>spy.mock.callCount());
    assert.equal(options.mock.callCount(),0,'No candidate inventory scan when execution closes an open picker');
    assert.equal(h.intervals.filter(timer=>timer.active).length,0,'No page polling while applying');
    for(let i=0;i<6;i++){
      store={...store,info:{...store.info,ships:{...store.info.ships},equips:{...store.info.equips},fleets:store.info.fleets.slice()}};
      h.render({busy:true,stopping:i===5,operationFeedback:outcome+i});
      assert.equal(text(find(h.tree,n=>n.props.className==='paa-wb-ships')),oldText);
      assert(!find(h.tree,n=>n.props.role==='status'&&text(n).includes('计算中')));
    }
    assert.deepEqual(spies.map(spy=>spy.mock.callCount()),before);
    h.render({busy:false,stopping:false});assert.deepEqual(spies.map(spy=>spy.mock.callCount()),before,'Keep old view until the final validation is ready');
    assert.equal(h.flushChecks(),1,'One final validation for '+outcome);
    assert.deepEqual(spies.map(spy=>spy.mock.callCount()),before.map(n=>n+1));
    assert.equal(h.flushChecks(),0);
  }
  h.render({hidden:true});const before=[inspect,summary,rows].map(spy=>spy.mock.callCount());
  store={...store,info:{...store.info,ships:{...store.info.ships}}};h.render({hidden:true});
  assert.equal(h.intervals.filter(timer=>timer.active).length,0);assert.equal(h.flushChecks(),0);
  assert.deepEqual([inspect,summary,rows].map(spy=>spy.mock.callCount()),before);
  h.render({hidden:false});assert.equal(h.flushChecks(),0);
  assert.deepEqual([inspect,summary,rows].map(spy=>spy.mock.callCount()),before,'returning to a hidden page alone does not recalculate');
});

async function normalApplication(t,includeLandBase=true,area='6-5'){
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  const {store,report,landBases}=require('../helpers/air_support_fixture')();
  store.info.basic.api_member_id=1;store.airbaseSync.relocationsComplete=true;store.info.airbaseRelocations=[];
  const plane=store.info.airbase[0].api_plane_info[0];
  Object.assign(plane,{api_slotid:0,api_state:0,api_count:0,api_max_count:0});
  landBases[0].slots[0].planned=true;landBases[0].modePlanned=true;
  // One equivalent instance stays on board, another slot really changes.
  store.info.equips[900]={...store.info.equips[11],api_id:900};
  store.info.equips[901]={...store.info.equips[12],api_id:901,api_level:4};
  if(area==='1-1'){
    store.const.$ships[1].api_stype=11;store.const.$shipTypes[11]={api_equip_type:{1:1,6:1,12:1}};
    store.const.$ships[1].api_maxeq=[0,0,25];store.info.ships[1].api_onslot[2]=4;store.info.ships[1].api_slot[2]=902;
    store.info.equips[902]={api_id:902,api_slotitem_id:902,api_level:0};
    store.const.$equips[902]={api_id:902,api_name:'测试战斗机',api_type:[0,0,6,6],api_tyku:10};
  }
  const slots=report.scheme.ships.slice(0,area==='1-1'?1:6).map(ship=>W.entry(store,ship.id));slots[0].slots.splice(0,2,900,901);
  const controller=new Controller({getStore:()=>store});let requests=0,finish,submitted;
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]}),
    preview:(...args)=>controller.preview(...args),recommendNormalFleet:()=>assert.fail('No new search'),
    assessWorkbenchCombat:async()=>{requests++;return {status:'estimated',samples:1024,balance:{label:'明显优势',blueShare:.7},
      diagnostics:{journeys:{samples:1024,stoppedBeforeTarget:128},target:{visits:896,sVictories:448}}};}};
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false,automaticOperations:true,onApply:(scheme,options)=>{
    submitted={scheme,options};return new Promise(resolve=>finish=resolve);
  }});
  h.set('area',area);h.set('mapRoute',W.mapOverview(area).options[0].key);h.set('slots',slots);
  if(area==='6-5')h.set('landBaseDrafts',{'6-5':{bases:landBases}});
  h.set('includeLandBase',includeLandBase);h.set('combatDetailsOpen',true);h.render();h.flushChecks();
  const worker=()=>h.timeouts.find(timer=>timer.active&&timer.ms===350);
  const initial=worker();assert(initial);initial.active=false;initial.fn();await Promise.resolve();h.render();
  const button=()=>find(h.tree,n=>n.props.className==='paa-primary paa-wb-apply');
  const forecast=()=>text(find(h.tree,n=>n.props.className==='paa-wb-threat'));
  const air=()=>find(h.tree,n=>n.props.className?.startsWith('paa-wb-metric air')).props;
  const before=forecast(),reading=air();assert.match(before,/明显优势/);assert.match(before,/50\.0%/);
  const table=JSON.parse(reading['data-tooltip-content']).sections[0];
  assert.match(table.title,/损耗估算/);assert.deepEqual(table.rows.map(row=>row[0]),area==='1-1'?['A','C']:['B','F','I','M']);
  const start=()=>{assert.equal(button().props.disabled,false);const pending=button().props.onClick();h.render({busy:true});return pending;};
  const apply=()=>{
    const {scheme,options}=submitted;assert.equal(!!options?.landBase,includeLandBase);
    assert.deepEqual(scheme.ships[0].slots,[11,901,slots[0].slots[2]]);assert.equal(slots[0].slots[0],900);
    store.info.fleets[0].api_ship=scheme.ships.map(s=>s.id);store.info.ships[1].api_slot=scheme.ships[0].slots.slice();
    if(includeLandBase)Object.assign(plane,{api_slotid:110,api_state:2,api_count:18,api_max_count:18});
    store.info={...store.info,ships:{...store.info.ships},equips:{...store.info.equips}};
    h.render();assert.equal(forecast(),before);assert.equal(air()['data-tooltip-content'],reading['data-tooltip-content']);
  };
  const resume=async(pending,ok=true)=>{
    finish(ok);h.render({busy:false,stopping:false});await pending;
    assert.equal(button().props.disabled,true,'locked through the final inspection');
    assert.equal(h.flushChecks(),1);assert.equal(h.flushChecks(),0);
  };
  const poll=()=>{h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()')).fn();h.render();};
  return {h,service,store,slots,landBases,plane,button,forecast,air,worker,before,reading,start,apply,resume,poll,finish:ok=>finish(ok),get requests(){return requests;}};
}

for(const include of [true,false])test(`normal application keeps the completed forecast and route air table ${include?'with relocating bases':'without applying bases'}`,async t=>{
  const a=await normalApplication(t,include),{h,store,slots}=a;
  const oldReport=h.get('report'),pending=a.start();a.apply();await a.resume(pending);
  assert.notEqual(h.get('report'),oldReport);assert.equal(h.get('report').valid,true);
  assert.equal(h.get('report').plan.done,false,'the exact draft instance differs from the applied equivalent');
  assert.equal(h.get('slots'),slots);assert.equal(a.button().props.disabled,false);
  if(include)assert(find(h.tree,n=>n.props['data-relocating']===true),'real transfer status remains visible');
  assert.equal(a.air()['data-tooltip-content'],a.reading['data-tooltip-content']);
  assert.equal(a.air()['aria-label'],a.reading['aria-label']);assert.equal(a.forecast(),a.before);
  assert.equal(a.worker(),undefined);assert.equal(a.requests,1);
  if(include){
    a.plane.api_state=1;a.poll();assert.equal(h.flushChecks(),1);
    assert(!find(h.tree,n=>n.props['data-relocating']===true));
    assert.equal(a.forecast(),a.before);assert.equal(a.worker(),undefined);
    assert.equal(a.air()['data-tooltip-content'],a.reading['data-tooltip-content']);
  }
  store.info.ships[1].api_nowhp=10;store.sortieReturnRevision=1;a.poll();
  assert.match(a.forecast(),/点击按当前阵容重算/);assert.equal(a.worker(),undefined);
});

test('a second morale change during a manual forecast discards the late result and permits another click',async t=>{
  const a=await normalApplication(t,false,'1-1'),{h,store,service}=a;
  const click=()=>{
    find(h.tree,n=>n.props.className==='paa-forecast-recalculate').props.onClick();h.render();
    const timer=a.worker();assert(timer);timer.active=false;return timer.fn();
  };
  let finish;
  const assess=service.assessWorkbenchCombat;
  service.assessWorkbenchCombat=()=>new Promise(resolve=>{finish=resolve;});
  store.info.ships[1].api_cond=59;a.poll();
  const pending=click();store.info.ships[1].api_cond=60;
  finish(await assess());await pending;h.render();
  assert.doesNotMatch(a.forecast(),/明显优势/);assert.match(a.forecast(),/点击按当前阵容重算/);
  assert(!find(h.tree,n=>n.props.className==='paa-forecast-calculating'));
  assert.equal(a.worker(),undefined);
  service.assessWorkbenchCombat=assess;
  await click();h.render();assert.match(a.forecast(),/明显优势/);
});

test('clicking an expired forecast checks the current draft and reruns only the selected route with its base targets',async t=>{
  const a=await normalApplication(t,false),{h,store,service}=a;
  const route=h.get('mapRoute'),slots=h.get('slots'),bases=h.get('landBaseDrafts'),before=structuredClone(slots);
  const pending=a.start();a.apply();await a.resume(pending);
  const inspect=t.mock.method(W,'inspect'),worker=t.mock.method(service,'assessWorkbenchCombat');
  service.getCachedWorkbenchCombat=()=>assert.fail('explicit recalculation must not display the cached forecast');
  store.info.ships[1].api_cond=59;a.poll();
  assert.equal(inspect.mock.callCount(),0);assert.equal(a.worker(),undefined);
  const overlay=()=>find(h.tree,n=>n.props.className==='paa-forecast-recalculate');
  assert.equal(overlay().type,'button');
  assert.equal(text(find(overlay(),n=>n.props.className==='paa-forecast-title')),'战况预测');
  assert.equal(text(find(overlay(),n=>n.props.className==='paa-forecast-prompt')),'点击按当前阵容重算');
  const backdrop=find(overlay(),n=>n.props.className==='paa-forecast-silhouette');
  assert.equal(backdrop.props['aria-hidden'],true);assert.equal(text(backdrop),'');
  assert.doesNotMatch(a.forecast(),/明显优势|%/);
  assert(!find(h.tree,n=>n.props.className==='paa-balance-placeholder-text'));
  overlay().props.onClick();h.render();
  assert(!overlay());
  const status=find(h.tree,n=>n.props.className==='paa-forecast-calculating');
  assert.equal(status.props.role,'status');assert.equal(status.props.onClick,undefined);
  const label=find(status,n=>n.props.className==='paa-wb-calculation-label');
  assert.equal(text(label),'计算中…');
  assert(find(label,n=>n.props.className==='paa-wb-calculation-spinner'));
  assert(find(status,n=>n.props.className==='paa-forecast-silhouette'));
  assert.doesNotMatch(a.forecast(),/点击按当前阵容重算|我方|敌方/);assert.equal(inspect.mock.callCount(),1);
  assert.equal(h.get('slots'),slots);assert.deepEqual(slots,before);assert.equal(h.get('landBaseDrafts'),bases);
  const task=a.worker();assert(task);task.active=false;await task.fn();h.render();
  assert.equal(worker.mock.callCount(),1);const [input]=worker.mock.calls[0].arguments;
  assert.equal(input.bypassCache,true);assert.equal(input.store.info.ships[1].api_cond,59);
  assert.deepEqual(input.report.scheme,W.scheme(slots,1));assert.equal(input.option.key,route);
  assert.deepEqual(input.landBases.map(b=>b.targets),a.landBases.map(b=>b.targets));
  assert.match(a.forecast(),/明显优势/);assert.equal(a.worker(),undefined);
  assert(!find(h.tree,n=>n.props.className==='paa-forecast-calculating'));
  assert(!overlay());
  find(h.tree,n=>n.props.className==='paa-balance-toggle').props.onClick();h.render();
  assert.equal(a.worker(),undefined,'a fresh forecast only toggles details');
  store.info.ships[1].api_nowhp--;a.poll();assert.match(a.forecast(),/点击按当前阵容重算/);
  assert.equal(a.worker(),undefined);
});

for(const timing of ['before','after'])test(`unrelated port updates ${timing} application keep the selected forecast and route air`,async t=>{
  const a=await normalApplication(t),{h,store}=a;
  const update=()=>{store.info.fleets[1].api_name='another fleet';store.info.resources=[101,100,100,100];};
  if(timing==='before')update();
  const pending=a.start();a.apply();await a.resume(pending);
  if(timing==='after')update();
  find(h.tree,n=>n.type?.name==='RoutePicker').props.onOpen();h.render();
  assert.equal(a.forecast(),a.before);assert.equal(a.air()['data-tooltip-content'],a.reading['data-tooltip-content']);
  h.render({hidden:true});h.render({hidden:false});a.poll();
  assert.equal(a.forecast(),a.before);assert.equal(a.worker(),undefined);
  store.info.useitems={68:{api_count:20}};a.plane.api_state=1;a.poll();h.flushChecks();
  assert.equal(a.forecast(),a.before);assert.equal(a.worker(),undefined);assert.equal(a.requests,1);
});

test('normal application waits for its receipt even when the resume check fires first',async t=>{
  const a=await normalApplication(t),pending=a.start();a.apply();
  a.h.render({busy:false});a.h.flushChecks();
  assert.equal(a.button().props.disabled,true);assert.equal(a.forecast(),a.before);assert.equal(a.worker(),undefined);
  a.finish(true);await pending;a.h.render();a.h.flushChecks();
  assert.equal(a.button().props.disabled,false);assert.equal(a.forecast(),a.before);assert.equal(a.worker(),undefined);
});

test('a completed 6-5 draft survives unrelated bases, sync flags and a different page using the execution lock',async t=>{
  const a=await normalApplication(t,false),{store,h}=a;
  store.info.airbase.push({api_area_id:7,api_rid:1,api_plane_info:[{api_slotid:99999,api_state:2}]});
  store.info.airbaseRelocations=[{itemId:99999}];
  store.airbaseSync.complete=false;a.poll();assert.equal(h.flushChecks(),0);
  store.airbaseSync.complete=true;store.info.airbase[1].api_plane_info[0].api_state=1;
  a.poll();assert.equal(h.flushChecks(),0);assert.equal(a.forecast(),a.before);
  h.render({busy:true});store.info.fleets[1].api_mission=[1,1,123];h.render({busy:false});
  assert.equal(h.flushChecks(),1);assert.equal(a.forecast(),a.before);
  assert.equal(a.worker(),undefined);assert.equal(a.requests,1);
});

test('a fleet-only run on a base map survives a map-info refresh without borrowing the old batch',async t=>{
  const a=await normalApplication(t,false),pending=a.start();a.apply();await a.resume(pending);
  for(const complete of [false,true]){
    a.store.airbaseSync.complete=complete;a.poll();a.h.flushChecks();
    assert.equal(a.forecast(),a.before);assert.equal(a.worker(),undefined);
  }
});

test('a changed hull after application cannot recover an old prediction on a display refresh',async t=>{
  const a=await normalApplication(t),pending=a.start();a.apply();await a.resume(pending);
  a.store.info.ships[1].api_fuel=1;a.poll();assert.equal(a.forecast(),a.before);
  a.store.info.ships[1].api_cond=46;a.poll();assert.doesNotMatch(a.forecast(),/明显优势/);
  a.h.set('includeLandBase',false);a.h.render();
  assert.doesNotMatch(a.forecast(),/明显优势/);assert.equal(a.worker(),undefined);
});

for(const [reason,change] of Object.entries({
  'equipment moved':a=>a.store.info.ships[1].api_slot[1]=12,
  'equipment improved':a=>a.store.info.equips[901].api_level++,
  'hull replaced':a=>a.store.info.fleets[0].api_ship[0]=7,
  'hull damaged':a=>a.store.info.ships[1].api_nowhp--,
  'account changed':a=>a.store.info.basic.api_member_id++
}))test(`the verified prediction expires on the next poll when ${reason}`,async t=>{
  const a=await normalApplication(t,false,'1-1'),pending=a.start();a.apply();await a.resume(pending);
  assert.equal(a.forecast(),a.before);change(a);a.poll();
  assert.match(a.forecast(),/点击按当前阵容重算/);assert.equal(a.worker(),undefined);
  const menu=()=>find(a.h.tree,n=>n.type?.name==='RoutePicker').props;
  assert(!menu().options.find(o=>o.key===menu().value).combat?.balance);
});

test('normal application on a map without bases keeps the forecast but uses fresh air power after resupply',async t=>{
  const a=await normalApplication(t,false,'1-1'),pending=a.start();a.apply();
  a.store.info.ships[1].api_onslot[2]=25;await a.resume(pending);
  assert.equal(a.forecast(),a.before);assert.equal(a.worker(),undefined);
  assert.equal(JSON.parse(a.reading['data-tooltip-content']).titleData.value,'20');
  const fresh=JSON.parse(a.air()['data-tooltip-content']);assert.equal(fresh.titleData.value,'50');assert.equal(fresh.sections[0].rows[0][1],'50');
});

for(const [name,change] of Object.entries({
  'failed application':()=>{},
  'different live equipment':a=>a.store.info.ships[1].api_slot[1]=12,
  'changed aircraft':a=>a.plane.api_slotid=0,
  'changed proficiency':a=>a.store.info.equips[110].api_alv--,
  'sortie return':a=>a.store.sortieReturnRevision=1,
  'edited base targets':a=>a.h.set('landBaseDrafts',{'6-5':{bases:a.landBases.map(base=>({...base,targets:['F','I']}))}}),
  'manual equipment edit':a=>a.h.set('slots',a.slots.map((slot,i)=>i?slot:{...slot,slots:[900,12,13]})),
  'route change':a=>a.h.set('mapRoute','guide:6-5-02'),
  'more live ships than requested':a=>a.store.info.fleets[0].api_ship.push(2)
}))test(`normal application discards the previous prediction on ${name}`,async t=>{
  const extra=name==='more live ships than requested';
  const a=await normalApplication(t,!extra,extra?'1-1':'6-5'),pending=a.start();a.apply();change(a);
  await a.resume(pending,name!=='failed application');
  assert.doesNotMatch(a.forecast(),/明显优势/);
  if(extra)assert.equal(a.button().props.disabled,false,'a mismatched live fleet must not leave resume locked');
  if(name==='failed application'||name==='different live equipment')assert.match(a.air()['data-tooltip-content'],/损耗待估算/);
});

test('workbench coalesces battle data updates until return while quest state stays live',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  let store=fixture();store.info.basic.api_member_id=1;store.sortie={sortieStatus:[false,false,false,false]};
  const controller=new Controller({getStore:()=>store}),service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]}),preview:(...args)=>controller.preview(...args)};
  const inspect=t.mock.method(W,'inspect'),rows=t.mock.method(V,'fleetRows'),overview=t.mock.method(W,'mapOverview'),
    h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false});h.set('slots',[W.entry(store,1),W.entry(store,2),null,null,null,null]);h.set('choices',[{key:'completed'}]);h.render();h.flushChecks();
  const oldRevision=h.get('revision'),oldInspections=inspect.mock.callCount(),oldOverviews=overview.mock.callCount(),slots=h.get('slots');
  const poll=()=>{const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));assert(timer);timer.fn();h.render();};
  const questState={known:true,tasks:[{api_no:203,api_state:2}]};
  for(let i=0;i<3;i++){
    const ships={...store.info.ships,1:{...store.info.ships[1],api_nowhp:30-i,api_maxhp:40}};
    if(i===0)delete ships[7];
    if(i===1)ships[90]={...ships[2],api_id:90};
    store={...store,questState,sortie:{sortieStatus:[true,false,false,false]},info:{...store.info,ships,maps:{...store.info.maps}}};poll();
    assert.equal(h.get('revision'),oldRevision);assert.equal(h.get('questState'),questState);assert.equal(h.get('slots'),slots);
    assert.equal(h.flushChecks(),0);assert.equal(inspect.mock.callCount(),oldInspections);
    assert.equal(overview.mock.callCount(),oldOverviews,'HP and inventory changes during sortie must not analyze routes');
    assert(!find(h.tree,n=>n.props.className==='paa-wb-calculating'));
  }
  const oldRows=rows.mock.callCount();
  store={...store,sortie:{sortieStatus:[false,false,false,false]}};poll();assert.equal(h.get('returnRefresh'),0);
  assert.equal(h.flushChecks(),0);assert.equal(inspect.mock.callCount(),oldInspections);
  let now=Date.now();t.mock.method(Date,'now',()=>now);
  store={...store,sortieReturnRevision:1,sortieReturnAt:now};poll();assert.equal(h.get('returnRefresh'),0,'wait for the port packet to reach the store');
  now+=300;poll();assert.equal(h.get('returnRefresh'),1);
  assert.equal(h.get('revision'),oldRevision);assert.equal(h.flushChecks(),0);assert.equal(inspect.mock.callCount(),oldInspections);
  assert.equal(rows.mock.callCount(),oldRows+1,'return refreshes visible ships once');
  assert.equal(overview.mock.callCount(),oldOverviews,'return must not recalculate route analysis');
  poll();assert.equal(h.get('returnRefresh'),1);assert.equal(rows.mock.callCount(),oldRows+1);
  h.render({hidden:true});store={...store,sortieReturnRevision:2};h.render({hidden:false});
  assert.equal(h.get('returnRefresh'),2,'a return while hidden refreshes once when the page is shown');
  assert.equal(rows.mock.callCount(),oldRows+2);assert.equal(inspect.mock.callCount(),oldInspections);
  assert.equal(overview.mock.callCount(),oldOverviews);
});

for(const adaptive of [false,true])test(`one-click completion keeps the selected ${adaptive?'adaptive policy':'fixed route'} and final score after applying`,async t=>{
  const store=fixture(),area=adaptive?'4-5':'3-4',controller=new Controller({getStore:()=>store});
  store.info.basic.api_member_id=1;store.airbaseSync={complete:true,relocationsComplete:true};
  const {fromRatio}=require('../../src/domain/combat/combat_balance');
  const adaptivePlan={playerChoices:[{from:'A',to:'B'},{from:'C',to:'F'}],paths:[[...'ABEMNT'],[...'CFIGHT']],probability:1};
  const options=W.mapOverview(area).options;
  const routes=adaptive?[{...options.find(o=>o.fallback),adaptivePlan,nodes:adaptivePlan.paths[0]}]:
    options.filter(o=>['guide:3-4-05','guide:3-4-06'].includes(o.key));
  const score={status:'estimated',samples:1024,balance:fromRatio(3.2)};
  let forecasts=0,submitted,finish;
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'s'}),listNormalMaps:()=>({maps:[]}),
    preview:(...args)=>controller.preview(...args),assessWorkbenchCombat:async()=>{forecasts++;return score;},
    recommendNormalFleet:()=>({routeResults:routes.map((o,i)=>({...o,chance:{probability:1},status:'available',recommendationIndex:i})),
      recommendations:routes.map((o,i)=>({routeKey:o.key,scheme:W.scheme([1,2,3,4,5,6].map(id=>W.entry(store,id+i)),1),questPlan:{objectiveKey:'boss-S',winRate:.7-i*.1}}))})};
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false,automaticOperations:true,onApply:scheme=>{submitted=scheme;return new Promise(resolve=>finish=resolve);}});
  h.set('area',area);h.render();h.flushChecks();
  const work=find(h.tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  for(let i=0;i<20&&h.get('working');i++){
    for(const timer of h.timeouts.filter(t=>t.active&&[0,20,50,120].includes(t.ms))){timer.active=false;timer.fn();}
    await new Promise(resolve=>setImmediate(resolve));h.render();
  }
  assert(!h.get('working'));await work;
  const picker=()=>find(h.tree,n=>n.type?.name==='RoutePicker').props;
  const selected=()=>picker().options.find(o=>o.key===picker().value);
  const before=selected(),count=forecasts;
  assert.equal(before.key,routes[0].key);assert.deepEqual(before.combat,score);
  if(adaptive)assert.deepEqual(before.displayPaths,adaptivePlan.paths);
  const pending=find(h.tree,n=>n.props.className==='paa-primary paa-wb-apply').props.onClick();h.render({busy:true});
  store.info={...store.info,fleets:store.info.fleets.map((row,i)=>i?row:{...row,api_ship:submitted.ships.map(s=>s.id)})};
  finish(true);h.render({busy:false});await pending;h.flushChecks();
  const verify=()=>{
    assert.equal(selected().key,before.key);assert.deepEqual(selected().adaptivePlan,before.adaptivePlan);
    assert.deepEqual(selected().displayPaths,before.displayPaths);assert.deepEqual(selected().combat,score);
    assert(!picker().options.some(o=>o.row?.questPlan||o.key!==before.key&&o.combat?.balance));
    assert(!h.timeouts.some(timer=>timer.active&&timer.ms===350));assert.equal(forecasts,count);
  };
  verify();picker().onOpen();h.render();verify();
  store.airbaseSync.complete=false;
  h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()')).fn();h.render();h.flushChecks();verify();
});

test('3-4 battle packets retire the ranked batch once, keep the draft and never restart forecasting on return',async t=>{
  let store=fixture();store.info.basic.api_member_id=1;store.sortie={sortieStatus:[true]};store.airbaseSync={complete:true,relocationsComplete:true};
  const controller=new Controller({getStore:()=>store}),{fromRatio}=require('../../src/domain/combat/combat_balance');
  const routes=W.mapOverview('3-4').options.filter(o=>['guide:3-4-05','guide:3-4-06'].includes(o.key));
  let searches=0,batches=0;
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'s'}),listNormalMaps:()=>({maps:[]}),
    preview:(...args)=>controller.preview(...args),assessWorkbenchCombat:()=>assert.fail('must reuse the settled comparison'),
    recommendNormalFleet:()=>{searches++;return {routeResults:routes.map((o,i)=>({...o,chance:{probability:1},status:'available',recommendationIndex:i})),
      recommendations:routes.map((o,i)=>({routeKey:o.key,scheme:W.scheme([W.entry(store,i+1)],1),questPlan:{objectiveKey:'boss-S',winRate:.7-i*.1}}))};},
    compareWorkbenchRoutes:async(_store,rows)=>{batches++;return rows.map(()=>({status:'estimated',samples:1024,balance:fromRatio(3.2)}));}};
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false});h.set('area','3-4');h.render();h.flushChecks();
  const work=find(h.tree,n=>n.props.className==='paa-wb-complete').props.onClick();
  for(let i=0;i<20&&h.get('working');i++){
    for(const timer of h.timeouts.filter(t=>t.active&&[0,20,50,120].includes(t.ms))){timer.active=false;timer.fn();}
    await new Promise(resolve=>setImmediate(resolve));h.render();
  }
  assert(!h.get('working'));await work;
  const picker=()=>find(h.tree,n=>n.type?.name==='RoutePicker').props;
  const poll=()=>{h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()')).fn();h.render();};
  assert.equal(picker().value,routes[0].key);assert.equal(picker().options.filter(o=>o.combat?.balance).length,2);
  const draft=h.get('slots');
  for(const hp of [28,22,19]){
    store={...store,info:{...store.info,ships:{...store.info.ships,1:{...store.info.ships[1],api_nowhp:hp,api_maxhp:38}}}};poll();
    assert(!picker().options.some(o=>o.combat?.balance||o.row?.questPlan));assert.equal(h.get('slots'),draft);
  }
  store={...store,sortieReturnRevision:1,sortie:{sortieStatus:[false]},airbaseSync:{complete:false,relocationsComplete:true}};poll();h.flushChecks();
  store.airbaseSync.complete=true;poll();h.flushChecks();
  assert.equal(h.get('returnRefresh'),1);assert(!picker().options.some(o=>o.combat?.balance));
  assert(!h.timeouts.some(timer=>timer.active&&timer.ms===350));assert.equal(searches,1);assert.equal(batches,1);
});

test('normal gauge updates independently of route and battle calculations while preserving drafts',async t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  let store=fixture();store.info.basic.api_member_id=1;store.sortie={sortieStatus:[false,false,false,false]};
  store.info.maps={11:{api_id:11},16:{api_id:16,api_gauge_num:1,api_required_defeat_count:7,api_defeat_count:2}};
  const controller=new Controller({getStore:()=>store});let combat=0;
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]}),
    preview:(...args)=>controller.preview(...args),assessWorkbenchCombat:()=>{combat++;return Promise.resolve({status:'estimated'});}};
  const inspect=t.mock.method(W,'inspect'),overview=t.mock.method(W,'mapOverview');
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false});h.set('area','1-6');h.set('target','N');
  h.set('mapRoute',W.mapOverview('1-6','N').options[0].key);
  h.set('slots',[W.entry(store,1),null,null,null,null,null]);h.render();h.flushChecks();
  const forecast=h.timeouts.find(timer=>timer.active&&timer.ms===350);
  assert(forecast,'a real selected route must schedule the initial forecast');
  forecast.active=false;forecast.fn();await Promise.resolve();h.render();
  assert.equal(combat,1,'the initial forecast completed before gauge updates');
  const draft=h.get('slots'),before=[inspect.mock.callCount(),overview.mock.callCount(),combat];
  const progress=()=>text(find(h.tree,n=>n.props.className==='paa-wb-progress-value'));
  const poll=()=>{const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));assert(timer);timer.fn();h.render();};
  assert.match(progress(),/剩余 5/);
  // The map can arrive in place or after the port packet; neither is a draft edit.
  store.info.maps[16].api_defeat_count=3;poll();assert.match(progress(),/剩余 4/);
  store={...store,sortieReturnRevision:1,sortieReturnAt:Date.now()-1000};poll();
  store={...store,info:{...store.info,maps:{...store.info.maps,16:{...store.info.maps[16],api_defeat_count:4}}}};
  poll();assert.match(progress(),/剩余 3/);
  assert.equal(h.get('slots'),draft);assert.equal(h.flushChecks(),0);
  assert.deepEqual([inspect.mock.callCount(),overview.mock.callCount(),combat],before);
  const version=h.get('progressRevision');store.info.maps[35]={api_defeat_count:2};poll();assert.equal(h.get('progressRevision'),version,'other maps do not refresh this bar');
  store.info.maps[16].api_defeat_count=0;store.info.maps[16].api_cleared=1;poll();assert.match(progress(),/剩余 7/,'monthly reset overrides historical clear');
  store.info.maps[16].api_defeat_count=7;poll();assert.match(progress(),/已完成/);
  assert.equal(h.get('slots'),draft);assert.deepEqual([inspect.mock.callCount(),overview.mock.callCount(),combat],before);
  h.render({hidden:true});store.info.maps[16].api_defeat_count=1;h.render({hidden:false});assert.match(progress(),/剩余 6/);
  assert.equal(h.get('slots'),draft);assert.deepEqual([inspect.mock.callCount(),overview.mock.callCount(),combat],before);
});

test('normal multi-stage gauges follow updated stage and preserve unknown transport progress',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  const store=fixture();store.info.maps={11:{api_id:11},73:{api_id:73,api_gauge_num:1,api_required_defeat_count:3,api_defeat_count:1}};
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]})};
  const overview=t.mock.method(W,'mapOverview'),h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false});h.set('area','7-3');h.render();h.flushChecks();
  const bars=()=>h.tree&&function walk(n){return !n||typeof n!=='object'?[]:[...(n.props.className==='paa-wb-progress'?[n]:[]),...(n.children||[]).flatMap(walk)];}(h.tree);
  const poll=()=>{const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));timer.fn();h.render();};
  assert.equal(bars().length,1);assert.match(text(bars()[0]),/E 点.*剩余 2/);
  const before=overview.mock.callCount();Object.assign(store.info.maps[73],{api_gauge_num:2,api_required_defeat_count:4,api_defeat_count:1});poll();
  assert.equal(bars().length,1);assert.match(text(bars()[0]),/P 点.*剩余 3/);assert.equal(overview.mock.callCount(),before);
  store.info.maps[56]={api_id:56,api_gauge_num:1,api_required_defeat_count:280,api_defeat_count:100};h.set('area','5-6');h.render();h.flushChecks();
  assert.match(text(bars()[0]),/进度未知/,'kill counts must not be shown as TP');
  const transportBefore=overview.mock.callCount();
  store.info.maps[56].api_gauge_type=3;poll();
  assert.equal(bars()[0].props['data-unit'],'transport');
  assert.match(text(bars()[0]),/剩余 180 \/ 280 TP/);
  const bar=()=>find(bars()[0],node=>node.type==='progress');
  assert.equal(bar().props.max,280);assert.equal(bar().props.value,180);
  store.info.maps[56].api_defeat_count=175;poll();assert.equal(bar().props.value,105);
  assert.equal(overview.mock.callCount(),transportBefore);
  Object.assign(store.info.maps[56],{api_gauge_num:2,api_gauge_type:1,api_required_defeat_count:2,api_defeat_count:0});poll();
  assert.equal(bars().length,1);assert.match(text(bars()[0]),/N 点.*剩余 2/);assert.equal(overview.mock.callCount(),transportBefore);
});

test('normal draft updates morale in port while keeping its draft and defers changes during a sortie',t=>{
  const store=fixture();store.info.basic.api_member_id=1;store.info.ships[1].api_cond=49;
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]})};
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false});h.set('slots',[W.entry(store,1),null,null,null,null,null]);h.render();h.flushChecks();
  const draft=h.get('slots'),poll=()=>{const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));assert(timer);timer.fn();h.render();};
  assert(text(h.tree).includes('士气 49'));store.info.ships[1].api_cond=39;poll();assert(text(h.tree).includes('疲劳 39'));
  store.sortie={sortieStatus:[1]};store.info.ships[1].api_cond=19;poll();assert(text(h.tree).includes('疲劳 39'));
  store.sortie.sortieStatus=[];poll();assert(text(h.tree).includes('红脸 19'));assert.equal(h.get('slots'),draft);assert.equal(h.flushChecks(),0);
  delete store.info.ships[1].api_cond;poll();
  assert.equal(find(h.tree,n=>n.props['data-mechanism']==='expedition-morale').props['data-state'],'unknown');
  assert.equal(h.get('slots'),draft);assert.equal(h.flushChecks(),0);
});

test('resuming a retained normal draft refreshes visible changes without repeating the search or route inspection',t=>{
  let store=fixture();const controller=new Controller({getStore:()=>store});
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'test'}),listNormalMaps:()=>({maps:[]}),
    preview:(...args)=>controller.preview(...args)};
  const inspect=t.mock.method(W,'inspect'),overview=t.mock.method(W,'mapOverview');
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',hidden:false,busy:false});const draft=[W.entry(store,1),null,null,null,null,null];
  h.set('slots',draft);h.render();h.flushChecks();const before=[inspect.mock.callCount(),overview.mock.callCount()];
  h.render({hidden:true});store.info.ships[1].api_cond=19;
  store={...store,info:{...store.info,useitems:{68:{api_count:15}}}};
  const tree=h.render({hidden:false});assert.match(text(tree),/红脸 19/);
  assert.equal(find(tree,n=>n.type?.name==='QuestSection').props.state.info.useitems[68].api_count,15);
  assert.equal(h.get('slots'),draft);assert.equal(h.flushChecks(),0);
  assert.deepEqual([inspect.mock.callCount(),overview.mock.callCount()],before);
});

test('expedition keeps calculations and draft while unrelated data changes and updates selected morale',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  let store=fixture();store.info.basic.api_member_id=1;
  const controller=new Controller({getStore:()=>store}),service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),
    listExpeditions:()=>({missions:[]}),preview:(...args)=>controller.preview(...args)};
  const inspect=t.mock.method(W,'inspect'),income=t.mock.method(W,'income');
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'expedition',busy:false,hidden:false});h.set('slots',[W.entry(store,1),null,null,null,null,null]);h.render();h.flushChecks();
  const draft=h.get('slots'),before=[inspect.mock.callCount(),income.mock.callCount()],revision=h.get('revision');
  const poll=()=>{const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));assert(timer);timer.fn();h.render();};
  store={...store,info:{...store.info,ships:{...store.info.ships,2:{...store.info.ships[2],api_lv:90}},equips:{...store.info.equips},maps:{...store.info.maps}}};poll();
  assert.equal(h.get('revision'),revision);assert.equal(h.get('slots'),draft);assert.deepEqual([inspect.mock.callCount(),income.mock.callCount()],before);
  store.info.ships[1].api_cond=39;poll();assert(text(h.tree).includes('疲劳 39'));
  assert.equal(h.get('slots'),draft);assert.equal(h.flushChecks(),1);
  assert.deepEqual([inspect.mock.callCount(),income.mock.callCount()],before.map(n=>n+1),'selected morale changes revalidate the expedition evaluation');
  store.info.fleets[2].api_mission=[1,1,0,0];poll();assert.equal(h.get('slots'),draft);
  assert.deepEqual([inspect.mock.callCount(),income.mock.callCount()],before.map(n=>n+1),'unrelated fleet status updates do not recalculate');
});

test('expedition application keeps the left results stable until the final inspection',t=>{
  let store=fixture();store.info.basic.api_member_id=1;
  const controller=new Controller({getStore:()=>store}),service={getRecommendationFilters:()=>({}),
    listExpeditions:()=>({missions:[{missionId:1,fleetCompos:[{}]}]}),preview:(...args)=>controller.preview(...args)};
  t.mock.method(W,'inspect',(_service,_store,slots,settings)=>({valid:true,scheme:W.scheme(slots,settings.fleet),
    settingsKey:JSON.stringify(settings),expedition:{eligible:true,checks:[],greatSuccess:{estimatedPercent:100}}}));
  t.mock.method(W,'income',current=>({bonus:0,rows:[{name:'燃料',net:100,greatNet:current.info.ships[1].api_fuel===1?60:150}]}));
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'expedition',busy:false,hidden:false,automaticOperations:true});h.set('missionId',1);
  h.set('slots',[W.entry(store,1),null,null,null,null,null]);h.render();h.flushChecks();
  const left=()=>text(find(h.tree,n=>n.props['data-result-region']==='expedition'));
  const before=left();assert.match(before,/全部满足/);assert.match(before,/150/);
  h.render({busy:true});store.info.ships[1].api_fuel=1;h.render({busy:true});
  assert.equal(left(),before,'host updates during application must not clear displayed results');
  h.render({busy:false});assert.equal(left(),before,'resume waits for final inspection without an intermediate empty result');
  assert.equal(find(h.tree,n=>n.props.className?.includes('paa-wb-apply')&&n.type==='button').props.disabled,true,'application remains locked until inspection');
  assert.equal(h.flushChecks(),1);assert.match(left(),/全部满足/);assert.match(left(),/60/);
});

test('airbase changes refresh the selected map while keeping the draft',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  const store=fixture();store.info.basic.api_member_id=1;
  store.info.airbase=[{api_area_id:6,api_rid:1,api_action_kind:1,api_distance:{api_base:5,api_bonus:0},
    api_plane_info:[{api_squadron_id:1,api_slotid:0,api_state:0}]}];
  const service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]})};
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false});h.set('area','6-4');h.render();h.flushChecks();
  const draft=h.get('slots'),oldRevision=h.get('revision');
  store.info.airbase[0].api_distance.api_base=7;
  const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));
  assert(timer);timer.fn();h.render();h.flushChecks();
  assert.equal(h.get('revision'),oldRevision);assert.equal(h.get('slots'),draft);
  assert(find(h.tree,n=>n.props.className==='paa-airbase-strip'&&n.props['aria-label'].endsWith('航程 7')));
  h.render({busy:true});store.info.airbase[0].api_distance.api_base=9;h.render({busy:true});
  assert(find(h.tree,n=>n.props.className==='paa-airbase-strip'&&n.props['aria-label'].endsWith('航程 7')),'execution keeps the displayed state fixed');
  h.render({busy:false});h.flushChecks();
  assert(find(h.tree,n=>n.props.className==='paa-airbase-strip'&&n.props['aria-label'].endsWith('航程 9')));
});

test('base synchronization revalidates an unavailable draft and preserves its fleet',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  let store=fixture();store.airbaseSync={complete:false,relocationsComplete:false};
  const controller=new Controller({getStore:()=>store}),service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]}),preview:(...args)=>controller.preview(...args)};
  const original=W.inspect;
  t.mock.method(W,'inspect',(...args)=>store.airbaseSync.relocationsComplete?original(...args):
    {valid:false,scheme:W.scheme(args[2],args[3].fleet),error:'飞机状态待同步'});
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false});h.set('slots',[W.entry(store,1),null,null,null,null,null]);
  h.render();h.flushChecks();assert.equal(h.get('report').valid,false);
  const draft=h.get('slots'),revision=h.get('revision');
  store={...store,airbaseSync:{complete:true,relocationsComplete:true}};
  const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));
  timer.fn();h.render();assert.equal(h.get('revision'),revision+1);h.flushChecks();
  assert.equal(h.get('report').valid,true);assert.equal(h.get('slots'),draft);
});

test('a changed draft after sortie refreshes its portrait and marks the old forecast for explicit recalculation',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  let store=fixture();store.info.basic.api_member_id=1;Object.assign(store.info.ships[1],{api_nowhp:40,api_maxhp:40});
  const controller=new Controller({getStore:()=>store}),service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]}),preview:(...args)=>controller.preview(...args)};
  const inspect=t.mock.method(W,'inspect'),h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service});
  h.render({kind:'normal',busy:false,hidden:false});h.set('area','1-1');h.set('slots',[W.entry(store,1),null,null,null,null,null]);
  h.set('mapRoute',require('../../src/domain/routes/route_plans').recommendedOptions('1-1')[0].key);h.render();h.flushChecks();
  assert(h.get('report').valid);const before=inspect.mock.callCount();
  store.info.ships[1].api_nowhp=10;store={...store,sortieReturnRevision:1};
  const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));timer.fn();h.render();
  assert.equal(inspect.mock.callCount(),before);assert.match(text(h.tree),/点击按当前阵容重算/);
  assert(find(h.tree,n=>n.props.className==='paa-portrait-damage'&&n.children.includes('大破')));
  const card=find(h.tree,n=>n.props.className==='paa-wb-threat');
  assert.equal(card.props['data-stale'],true);
  find(card,n=>n.props.className==='paa-forecast-recalculate').props.onClick();h.render();
  assert.equal(inspect.mock.callCount(),before+1);
  assert.doesNotMatch(text(h.tree),/点击按当前阵容重算/);
});

test('an account change is not mistaken for a sortie return',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  let store=fixture();store.info.basic.api_member_id=1;store.sortie={sortieStatus:[true,false,false,false]};
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>({getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'readonly'}),listNormalMaps:()=>({maps:[]})})});
  h.render({kind:'normal',busy:false,hidden:false});const previous=h.get('revision');
  store={...store,info:{...store.info,basic:{...store.info.basic,api_member_id:2}}};
  const timer=h.intervals.find(timer=>timer.active&&String(timer.fn).includes('const next=getStore()'));assert(timer);timer.fn();h.render();
  assert.equal(h.get('revision'),previous);assert.equal(h.get('returnRefresh'),0);
});

test('a never-opened workbench does not build catalogs, validate or calculate until shown',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  const store=fixture(),inspect=t.mock.method(W,'inspect'),rows=t.mock.method(V,'fleetRows');let snapshots=0;
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>({getRecommendationFilters:()=>({}),createSnapshot:()=>{snapshots++;return {snapshotId:'test'};},listNormalMaps:()=>({maps:[]})})});
  h.render({kind:'normal',hidden:true,busy:false});h.render({busy:true});h.render({busy:false});
  assert.equal(snapshots,0);assert.equal(inspect.mock.callCount(),0);assert.equal(rows.mock.callCount(),0);assert.equal(h.flushChecks(),0);
});

test('quest bootstrap follows the visible editable page without changing drafts or invoking recommendations',t=>{
  const mapLoading=require.cache[require.resolve('../../src/ui/maps/map_loading')]||require('../../src/ui/maps/map_loading')&&require.cache[require.resolve('../../src/ui/maps/map_loading')];
  t.mock.method(mapLoading,'exports',()=>()=>({status:'ready'}));
  const store=fixture(),calls=[],service={getRecommendationFilters:()=>({}),createSnapshot:()=>({snapshotId:'read-only'}),listNormalMaps:()=>({maps:[]})};
  const h=harness(t,require('../../src/ui/workbench/workbench'),{getStore:()=>store,getController:()=>service,
    setQuestPageActive:(owner,active)=>calls.push([owner,active])});
  h.render({kind:'normal',hidden:true,busy:false});assert.equal(calls.at(-1)[1],false);
  h.render({hidden:false});assert.deepEqual(calls.at(-1),['normal',true]);
  const slots=[W.entry(store,2),null,null,null,null,null];h.set('slots',slots);h.render();
  h.set('working',true);h.render();assert.equal(calls.at(-1)[1],false);
  h.set('working',false);h.render();assert.equal(calls.at(-1)[1],true);
  h.render({busy:true});assert.equal(calls.at(-1)[1],false);
  h.render({busy:false,hidden:true});assert.equal(calls.at(-1)[1],false);
  h.render({hidden:false});assert.equal(calls.at(-1)[1],true);
  assert.equal(h.get('slots'),slots,'page activation preserves the selected draft');
});

test('current fleets retain visible members and mechanisms while busy and read fresh data once on resume',t=>{
  t.mock.method(Date,'now',()=>1000);let store=fixture();store.info.fleets[0].api_ship=[1,2];
  const inspect=t.mock.method(F,'inspect'),summary=t.mock.method(F,'summarize');
  const h=harness(t,require('../../src/ui/fleet/current_fleet'),{getStore:()=>store});
  h.render({hidden:false,busy:false});const oldText=text(find(h.tree,n=>n.props.className==='paa-wb-ships')),before=[inspect.mock.callCount(),summary.mock.callCount()];
  h.render({busy:true});assert.equal(h.intervals.filter(timer=>timer.active).length,0);
  for(let i=0;i<6;i++){store={...store,info:{...store.info,ships:{...store.info.ships}}};h.render({stopping:i===5});assert.equal(text(find(h.tree,n=>n.props.className==='paa-wb-ships')),oldText);}
  h.render({busy:false,hidden:true});assert.deepEqual([inspect.mock.callCount(),summary.mock.callCount()],before);
  h.render({hidden:false});assert.deepEqual([inspect.mock.callCount(),summary.mock.callCount()],[before[0]+1,before[1]]);
});

test('progress and elapsed time update only the feedback component and unsubscribe when finished',t=>{
  let listener,off=0,now=1000;t.mock.method(Date,'now',()=>now);
  const progressRef={current:''},h=harness(t,require('../../src/ui/components/execution_feedback'),{getStore:()=>fixture(),subscribe:fn=>{listener=fn;return()=>off++;}});
  h.render({running:true,busy:true,stopping:false,status:{state:'running'},progressRef});
  listener({phase:'equipment',ship:1,slot:2});now=2250;h.intervals.find(timer=>timer.active).fn();
  assert(text(h.render()).includes('调整普通槽 2'));assert(text(h.tree).includes('1.3 秒'));assert(progressRef.current.includes('调整普通槽 2'));
  assert(text(h.render({stopping:true})).includes('正在停止后续操作'));
  h.render({running:false,busy:false,status:{state:'success',text:'配置已完成'}});assert.equal(off,1);assert.equal(h.intervals.filter(timer=>timer.active).length,0);assert(text(h.tree).includes('配置已完成'));
});

test('base feedback shows the current drag, response wait and confirmation while the timer keeps running',t=>{
  const i18n=require('../../src/shared/i18n'),progressRef={current:''};
  let listener,now=0;t.mock.method(Date,'now',()=>now);
  const h=harness(t,require('../../src/ui/components/execution_feedback'),{getStore:()=>({}),subscribe:fn=>{listener=fn;return()=>{};}});
  const move={phase:'land-base',base:2,operation:'swap',sourceSlot:1,slot:2};
  try{
    i18n.setLocale('zh-TW');
    h.render({running:true,busy:true,status:{state:'running'},progressRef,job:{jobId:'local',progress:{...move,stage:'submit'}}});
    assert.equal(text(h.tree),'陸航2隊 1格→2格 · 正在拖曳 · 0.0 秒');
    listener({...move,stage:'waiting'});now=9500;h.intervals.find(timer=>timer.active).fn();
    assert.equal(text(h.render()),'陸航2隊 1格→2格 · 等待遊戲回應 · 9.5 秒');
    assert.equal(progressRef.current,'陆航2队 1槽→2槽 · 等待游戏响应');
    listener({...move,stage:'confirm'});
    assert.equal(text(h.render()),'陸航2隊 1格→2格 · 等待遊戲確認 · 9.5 秒');
    assert.equal(progressRef.current,'陆航2队 1槽→2槽 · 等待游戏确认');
  }finally{i18n.setLocale('zh-CN');}
});

test('completed and stopped notifications auto-dismiss, while errors remain until closed',t=>{
  let dismissed=0;const h=harness(t,require('../../src/ui/components/execution_feedback'),{getStore:()=>fixture(),subscribe:()=>()=>{}});
  const base={running:false,busy:false,onDismiss:()=>dismissed++,progressRef:{current:''}};
  h.render({...base,status:{state:'success',text:'完成'}});
  let timer=h.timeouts.find(item=>item.active&&item.ms===5000);assert(timer);timer.active=false;timer.fn();assert.equal(dismissed,1);
  h.render({running:true,status:{state:'running'}});
  h.render({running:false,status:{state:'stopped',text:'停止'}});
  timer=h.timeouts.find(item=>item.active&&item.ms===5000);assert(timer);
  h.render({status:{state:'error',text:'错误'}});
  assert.equal(timer.active,false,'changing to error cancels the old dismissal');
  assert.equal(h.timeouts.filter(item=>item.active&&item.ms===5000).length,0,'errors never auto-dismiss');
  h.render({status:{state:'success',text:'完成'}});timer=h.timeouts.find(item=>item.active&&item.ms===5000);assert(timer);
  h.render({running:true,status:{state:'running'}});assert.equal(timer.active,false,'a new operation cancels the old timer');
});

test('execution errors use stable codes for Japanese and Traditional Chinese while preserving diagnostics',t=>{
  const i18n=require('../../src/shared/i18n'),h=harness(t,require('../../src/ui/components/execution_feedback'),{getStore:()=>fixture(),subscribe:()=>()=>{}});
  const raw='检测到远征归港，已停止编成。请先在游戏中处理归港，并核对可能已生效的部分编成后再重试。';
  const status={state:'error',text:raw,errorCode:'EXPEDITION_RETURN_REQUIRED'},props={running:false,busy:false,status,detail:'original stack: '+raw};
  try{
    i18n.setLocale('ja-JP');h.render(props);assert.match(text(find(h.tree,n=>n.props.role==='alert')),/遠征の帰投/);
    assert.match(text(find(h.tree,n=>n.type==='pre')),/检测到远征归港/);
    i18n.setLocale('zh-TW');h.render();assert.match(text(find(h.tree,n=>n.props.role==='alert')),/偵測到遠征歸港/);
    i18n.setLocale('zh-CN');h.render();assert.equal(text(find(h.tree,n=>n.props.role==='alert')),raw);
    i18n.setLocale('ja-JP');h.render({status:{state:'error',text:'unmapped detail',errorCode:'UNKNOWN'}});
    assert.equal(text(find(h.tree,n=>n.props.role==='alert')),'unmapped detail');
    for(const code of ['OBSERVATION_TIMEOUT','EQUIPMENT_CONFIRMATION_TIMEOUT','NAV_SCREEN_NOT_RECOGNIZED','NAV_RETURN_NOT_CONFIRMED','NAV_UNEXPECTED_SCREEN','NAV_SWITCH_FAILED']){
      h.render({status:{state:'error',text:'untranslated diagnostic',errorCode:code}});
      assert.notEqual(text(find(h.tree,n=>n.props.role==='alert')),'untranslated diagnostic',code);
    }
  }finally{i18n.setLocale('zh-CN');}
});

test('base request timeout asks players to check the game without implying a retry or changing diagnostics',t=>{
  const i18n=require('../../src/shared/i18n'),h=harness(t,require('../../src/ui/components/execution_feedback'),{getStore:()=>({}),subscribe:()=>()=>{}});
  const raw='No matching base request; submission will not be retried',detail='Error: '+raw;
  const status={state:'error',errorCode:'LAND_BASE_REQUEST_TIMEOUT',text:raw};
  try{
    for(const [locale,warning] of [['zh-CN',/未检测到.*未自动重试.*请先在游戏中核对/],['zh-TW',/未偵測到.*未自動重試.*請先在遊戲中核對/],['ja-JP',/検出できません.*自動再試行はしていません.*ゲーム内で.*確認/]]){
      i18n.setLocale(locale);h.render({running:false,busy:false,status,detail});
      assert.match(text(find(h.tree,n=>n.props.role==='alert')),warning);
      assert.equal(text(find(h.tree,n=>n.type==='pre')),detail);
    }
  }finally{i18n.setLocale('zh-CN');}
});

test('execution cards follow confirmed per-ship events and do not recalculate the fleet',t=>{
 const listeners=new Set(),store=fixture(),inspect=t.mock.method(W,'inspect'),summary=t.mock.method(W,'fleetSummary');
 store.info.fleets[0].api_ship=[1,2];
 const h=harness(t,require('../../src/ui/components/execution_card'),{getStore:()=>store,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}});
 const send=event=>{listeners.forEach(fn=>fn(event));return h.render();};
 const progress=()=>find(h.tree,n=>n.props.role==='progressbar');
 h.render({running:true,fleet:1,index:1,ship:8});assert(text(h.tree).includes('等待编入'));
 send({phase:'picker',fleet:1,target:8});assert(text(h.tree).includes('正在编入'));
 send({phase:'organized',fleet:1,ship:8});assert(text(h.tree).includes('已编入'));
 send({phase:'equipment-start',fleet:1,completed:[]});assert(text(h.tree).includes('等待换装'));
 send({phase:'equipment',fleet:1,ship:8,operation:'clear',completed:0,total:4});assert(text(h.tree).includes('正在卸下装备'));
 send({phase:'equipment-step',fleet:1,ship:2,completed:1,total:2});assert(text(h.tree).includes('正在卸下装备'));
 send({phase:'equipment-step',fleet:2,ship:8,completed:1,total:2});assert(text(h.tree).includes('正在卸下装备'));
 send({phase:'equipment-step',fleet:1,ship:8,completed:2,total:4});assert.equal(progress().props['aria-valuenow'],65);
 h.render({stopping:true});assert(text(h.tree).includes('正在停止'));
 send({phase:'equipment-done',fleet:1,ship:8});assert(text(h.tree).includes('已换装完毕'));assert.equal(progress().props['aria-valuenow'],100);
 h.render({running:false});assert.equal(h.tree,null);assert.equal(listeners.size,0);
 h.render({running:true,stopping:false,ship:1,index:0});assert(text(h.tree).includes('已编入'));
 send({phase:'equipment-start',fleet:1,completed:[1]});assert(text(h.tree).includes('已换装完毕'));
 assert.equal(inspect.mock.callCount(),0);assert.equal(summary.mock.callCount(),0);
});

test('practice application attaches shared progress to matching ships and keeps stop available',t=>{
 const store=fixture();store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 store.info.fleets=[{api_ship:[1,2],api_mission:[0]},{api_ship:[],api_mission:[1]},{api_ship:[],api_mission:[0]}];
 const service={preview:()=>({})},h=harness(t,require('../../src/ui/practice/practice_page'),{getStore:()=>store,getController:()=>service,subscribe:()=>()=>{}});
 let stopped=0;h.render({kind:'practice',automaticOperations:true,onStop:()=>stopped++});
 h.set('slots',[W.entry(store,1),W.entry(store,2),null,null,null,null]);
 h.render({busy:true,executionPlan:{fleet:1,targets:[1,99]}});
 const card=id=>find(h.tree,n=>n.props['data-ship-id']===id);
 const progress=id=>find(card(id),n=>n.type?.name==='ExecutionCard');
 assert.equal(progress(1).props.running,true);assert.equal(progress(1).props.ship,1);assert.equal(progress(1).props.index,0);
 assert.equal(progress(2).props.running,false);
 const stop=find(h.tree,n=>n.props.className==='paa-primary paa-wb-apply');stop.props.onClick({});assert.equal(stopped,1);
 h.render({stopping:true});assert.equal(progress(1).props.stopping,true);
 find(h.tree,n=>n.props.className==='paa-primary paa-wb-apply').props.onClick({});assert.equal(stopped,1);
 h.render({busy:false,stopping:false});assert.equal(progress(1).props.running,false);
 const options=find(h.tree,n=>n.type?.name==='FleetTargetPicker').props.options;
 assert.equal(options[0].disabled,false);assert.equal(options[1].disabled,true);assert.match(options[1].label,/远征中/);
 assert.equal(options[3].disabled,true);assert.match(options[3].label,/未同步/);
 h.render({busy:true,executionPlan:{fleet:2,targets:[1,2]}});assert.equal(progress(1).props.running,false);
});

test('practice application keeps the visible snapshot and refreshes preview after stopping',t=>{
 let store=fixture();store.practiceState={known:true,opponents:[],revision:1};store.questState={known:true,tasks:[]};
 const service={preview:()=>({})},preview=t.mock.method(service,'preview');
 const h=harness(t,require('../../src/ui/practice/practice_page'),{getStore:()=>store,getController:()=>service,subscribe:()=>()=>{}});
 h.render({kind:'practice',busy:false});h.set('slots',[W.entry(store,1),null,null,null,null,null]);h.render();
 const before=preview.mock.callCount(),oldName=store.const.$ships[store.info.ships[1].api_ship_id].api_name;
 h.render({busy:true,executionPlan:{fleet:1,targets:[1]}});
 store={...store,const:{...store.const,$ships:{...store.const.$ships,[store.info.ships[1].api_ship_id]:{...store.const.$ships[store.info.ships[1].api_ship_id],api_name:'更新舰名'}}}};
 h.render({busy:true,stopping:true});assert.equal(preview.mock.callCount(),before);assert(text(h.tree).includes(oldName));assert(!text(h.tree).includes('更新舰名'));
 h.render({busy:false,stopping:false});assert.equal(preview.mock.callCount(),before+1);assert(text(h.tree).includes('更新舰名'));
});

test('job polling never keeps a finished local run busy; MCP jobs still expose stopping',async t=>{
  let finish,job=null,cancelled=0;
  const status=()=>({mcpEnabled:false,activeJobId:job?.jobId||null,mcpHttp:{active:false}});
  const service={getExperimentalSettings:()=>({automaticOperations:true}),preview:()=>({done:false}),run:()=>{job={jobId:'local',source:'panel',state:'running'};return new Promise(resolve=>finish=resolve);},
    getJob:()=>({...job}),cancelJob:()=>{cancelled++;job={...job,state:'stopping'};}};
  const h=harness(t,require('../../src/ui/shell/panel'),{getController:()=>service,getStore:()=>fixture(),subscribe:()=>()=>{},getMcpStatus:status});
  h.render();find(h.tree,n=>n.type==='button'&&n.children.includes('常规海域')).props.onClick();h.render();
  const normal=()=>find(h.tree,n=>n.type?.name==='Workbench'&&n.props.kind==='normal');
  const pending=normal().props.onApply({fleet:1,ships:[1]});h.render();
  const poll=()=>{h.intervals.find(timer=>timer.active&&timer.ms===1000).fn();h.render();};
  poll();assert(normal().props.busy);job=null;finish({ok:true,done:true,changed:1});await pending;h.render();
  assert.equal(normal().props.busy,false,'Local completion does not wait for the next agent poll');
  job={jobId:'external',source:'mcp',state:'running'};poll();assert(normal().props.busy);
  normal().props.onStop();h.render();assert.equal(cancelled,1);assert(normal().props.stopping);
  job=null;poll();assert.equal(normal().props.busy,false);
});
