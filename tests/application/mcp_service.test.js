'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {Snapshots}=require('../../src/application/snapshots');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {McpHttpServer}=require('../../src/bridge/http_server');
const {Controller}=require('../../src/application/controller');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){let finish;const promise=new Promise(resolve=>{finish=resolve;});return {promise,finish};}

function state(){
  const equips={101:{api_slotitem_id:1,api_level:0,api_alv:0}};
  for(let id=102;id<=1302;id++)equips[id]={api_slotitem_id:id===102?2:1,api_level:0,api_alv:0};
  return {info:{basic:{api_member_id:'test'},ships:{1:{api_id:1,api_ship_id:1,api_lv:30,api_slot:[101,-1],api_slot_ex:0,
    api_onslot:[0,0],api_cond:49}},equips,fleets:[{api_ship:[1,-1],api_mission:[0]}],repairs:[],airbase:[]},
    const:{$ships:{1:{api_name:'翔鶴',api_stype:7,api_slot_num:2}},
      $equips:{1:{api_name:'主砲',api_type:[0,0,1,1]},2:{api_name:'発煙装置(煙幕)',api_type:[0,0,1,1]}},
      $shipTypes:{7:{api_equip_type:{1:1}}},$exslotEquips:[],$exslotEquipShips:{},$exslotEquipLimits:{}}};
}
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'paa-mcp-test-'));
const clean=dir=>{if(!path.resolve(dir).startsWith(path.resolve(os.tmpdir())+path.sep))throw Error('unsafe test cleanup');fs.rmSync(dir,{recursive:true,force:true});};

test('update gate tracks quest reads and worker maintenance without interrupting them',async()=>{
  const dir=temp();let count=0,locked=false,finish;
  const busy=()=>Object.assign(Error('busy'),{code:'BUSY'});
  const gate={enter(){if(locked)throw busy();count++;let done=false;return ()=>{if(!done){done=true;count--;}};},
    tryAcquire(){if(locked||count)throw busy();locked=true;let done=false;return ()=>{if(!done){done=true;locked=false;}};}};
  const service=new FleetAdvisorService({controller:{dispose(){},stop(){}},getStore:state,storageDir:dir,updateGate:gate,
    readQuests:()=>new Promise(resolve=>{finish=resolve;})});
  try{
    await service.cacheReady;
    const read=service.queryQuests();assert.throws(()=>service.acquireUpdateGate(),{code:'BUSY'});
    finish({status:'unavailable'});await read;
    let end;const maintenance=service.recommendations.maintain(()=>new Promise(resolve=>{end=resolve;}));
    await Promise.resolve();assert.throws(()=>service.acquireUpdateGate(),{code:'BUSY'});end();await maintenance;
    assert.throws(()=>service.acquireUpdateGate(),{code:'BUSY'}); // Host coverage is incomplete even when idle.
    const release=gate.tryAcquire();
    assert.throws(()=>service.queryQuests(),{code:'BUSY'});
    await assert.rejects(service.recommendations.maintain(()=>{}),{code:'BUSY'});
    release();release();service.readQuests=async()=>({status:'unavailable'});await service.queryQuests();
    assert.equal(locked,false);assert.equal(count,0);
  }finally{finish?.({status:'unavailable'});await service.dispose();clean(dir);}
});

test('deferred replacement attaches the existing observation island read-only and activates exactly once',async t=>{
  const dir=temp(),gate=new UpdateGate(),jobId='legacy',file=path.join(dir,'mcp-state.json');
  const original=JSON.stringify({language:'en-US',mcpEnabled:true,experimentalSettings:{performanceDebug:true},jobs:[
    {jobId,state:'running',createdAt:new Date().toISOString(),diagnostics:[{kind:'legacy'}]},
    {jobId:'other',state:'failed',diagnosticLog:'job-0000000000000-00000000-0000-0000-0000-000000000000.json'}]});
  fs.writeFileSync(file,original);
  const observations={questProgress:{get pending(){throw Error('island is externally owned');}},questProgressObserver:{},sauryHistory:{},sortieReturnObserver:{}};
  let prepared=0,reads=0;
  const options={getStore(){reads++;return state();},storageDir:dir,eventTarget:null,controller:{dispose(){},preview:()=>42},
    updateGate:gate,deferredStart:true,observations,prepareRecommendationWorker:()=>{prepared++;}};
  assert.throws(()=>new FleetAdvisorService({...options,observations:undefined}),/观察对象/);
  const hold=gate.acquire(),service=new FleetAdvisorService(options);
  t.after(async()=>{hold();await service.dispose();clean(dir);});
  assert.equal(reads,0);assert.equal(service.preview(),42);assert.equal(service.getPanelStatus().mcpEnabled,true);
  for(const [name,value] of Object.entries(observations))assert.equal(service[name],value);
  service.setRecommendationPageActive('normal',true);service.recordWorkbenchTiming([{name:'route.base',ms:5}]);
  assert.throws(()=>service.activate(),{code:'BUSY'});assert.equal(service.diagnosticLogs.write('job',{}),null);
  await nextTurn();assert.equal(prepared,0);assert.equal(service.isUpdateIdle(),true);
  assert.deepEqual(fs.readdirSync(dir),['mcp-state.json']);assert.equal(fs.readFileSync(file,'utf8'),original);
  hold();const ready=service.activate();assert.equal(service.activate(),ready);
  assert.throws(()=>gate.acquire(),{code:'BUSY'});await ready;await gate.onIdle();
  assert.equal(prepared,1);assert.equal(service.bridge,null);assert.equal(service.isUpdateIdle(),true);
  const job=JSON.parse(fs.readFileSync(file,'utf8')).jobs[0];assert.equal(job.state,'interrupted');assert(job.diagnosticLog);
  await service.dispose();assert(!service.isUpdateIdle());
  const missing=path.join(dir,'absent'),other=new FleetAdvisorService({...options,storageDir:missing});
  const lease=gate.acquire();await other.dispose();assert(!fs.existsSync(missing));lease();
});

test('service gates mutation, asynchronous cache scans and reconciliation callbacks, preserving pure panel reads',async t=>{
  const dir=temp(),gate=new UpdateGate(),controller={dispose(){},stop(){},preview:()=>42};
  const service=new FleetAdvisorService({storageDir:dir,controller,getStore:state,updateGate:gate,updateGateComplete:true});
  t.after(async()=>{await service.dispose();clean(dir);});await service.cacheReady;
  for(const [object,key,value] of [[controller,'running',true],[service,'activeJobId','job'],[service.recommendations,'queued',1]]){
    const old=object[key];object[key]=value;assert(!service.isUpdateIdle());assert.throws(()=>service.acquireUpdateGate(),{code:'BUSY'});object[key]=old;
  }
  const scan=deferred(),started=deferred();
  service.questProgress.inspectCache=()=>{started.finish();return scan.promise;};
  const status=service.getComputationStatus();await started.promise;
  assert.throws(()=>gate.acquire(),{code:'BUSY'});scan.finish({files:0,bytes:0});await status;
  const reconcile=deferred();let activeDuringEmit=false;
  service.questProgress.reconcile=()=>reconcile.promise;
  service.subscribe(()=>{activeDuringEmit=gate.active>0;});
  const task=service.reconcileQuestProgress([]);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  reconcile.finish();await task;assert(activeDuringEmit);
  const file=fs.readFileSync(service.stateFile,'utf8'),hold=service.acquireUpdateGate();
  assert.equal(typeof hold,'function');assert.equal(service.preview(),42);assert.equal(service.getPanelStatus().activeJobId,null);
  for(const change of [()=>service.setLanguage('en-US'),()=>service.setMcpEnabled(true),()=>service.setHttpPort(5678),
    ()=>service.setSauryUiEnabled(false),()=>service.setExperimentalSettings({performanceDebug:true}),()=>service.setRecommendationFilters({})])
    assert.throws(change,{code:'BUSY'});
  for(const method of ['assessWorkbenchCombat','cancelStaleWorkbenchRecommendation','setComputationSettings','clearRecommendationCache',
    'getComputationStatus','maintainDiskCache','startMcpServer','stopMcpServer','run'])await assert.rejects(service[method](),{code:'BUSY'});
  assert.equal(service.diagnosticLogs.sync('blocked','blocked'),false);
  assert.equal(fs.readFileSync(service.stateFile,'utf8'),file);await service.dispose();hold();
  assert.throws(()=>service.acquireUpdateGate(),{code:'BUSY'});
});

test('service disposal drains outstanding reads, async log cleanup and controller disposal independently',async t=>{
  const dir=temp(),gate=new UpdateGate(),read=deferred(),logged=deferred(),controller=deferred();
  const service=new FleetAdvisorService({storageDir:dir,getStore:state,controller:{dispose:()=>controller.promise},
    readQuests:()=>read.promise,updateGate:gate});
  t.after(()=>clean(dir));await service.cacheReady;service.setExperimentalSettings({performanceDebug:true});
  service.performanceLogs.save=()=>logged.promise;const writing=service.performanceLogs.write({}),reading=service.queryQuests();
  let disposed=false;const cleanup=service.dispose().then(()=>{disposed=true;});
  await nextTurn();assert(!disposed);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  read.finish({status:'unavailable'});await reading;assert.throws(()=>gate.acquire(),{code:'BUSY'});
  logged.finish();await writing;await nextTurn();assert(!disposed);
  controller.finish();await cleanup;assert.equal(gate.active,0);
});

test('controller retains cleanup through synchronous stop and the losing branch of an execution deadline',async()=>{
  const gate=new UpdateGate(),observed=deferred(),stopped=deferred(),controller=new Controller({getStore:state,updateGate:gate});
  controller.host={check(){},cancel(){}};controller.observer={dispose:()=>stopped.promise};controller.createSession({});
  await assert.rejects(controller.session.bounded(observed.promise,1),/deadline/);
  assert.throws(()=>gate.acquire(),{code:'BUSY'});
  assert(controller.stop().stopped);observed.finish();await nextTurn();assert.throws(()=>gate.acquire(),{code:'BUSY'});
  const cleanup=controller.dispose();stopped.finish();await cleanup;assert.equal(gate.active,0);
});

test('panel polling reads live service flags without waking game data or inspecting the disk cache',async()=>{
  const dir=temp();let reads=0;
  const service=new FleetAdvisorService({controller:{dispose(){},stop(){}},getStore:()=>{reads++;return state();},storageDir:dir});
  try{
    await service.cacheReady;reads=0;
    const panel=service.getPanelStatus();assert.equal(panel.activeJobId,null);
    service.activeJobId='pending';assert.equal(service.getPanelStatus().activeJobId,'pending');
    service.activeJobId=null;assert.equal(service.isComputationBusy(),false);assert.equal(reads,0);
    const status=service.getStatus();assert.equal(reads,1);
    for(const key of ['mcpEnabled','activeJobId','experimentalSettings','mcpHttp'])assert.deepEqual(panel[key],status[key]);
  }finally{await service.dispose();clean(dir);}
});

test('service observes sortie returns and detaches its listeners on disposal',async()=>{
  const dir=temp(),listeners=new Map(),store=state();
  const eventTarget={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);}};
  const service=new FleetAdvisorService({controller:{dispose(){},stop(){}},getStore:()=>store,storageDir:dir,eventTarget,now:()=>1234});
  try{
    const emit=path=>listeners.get('game.response')({detail:{path:'/kcsapi/'+path,body:{}}});
    emit('api_port/port');assert.equal(service.getSortieReturn().revision,0);
    emit('api_req_map/start');emit('api_port/port');
    assert.deepEqual(service.getSortieReturn(),{revision:1,at:1234});
    emit('api_port/port');assert.equal(service.getSortieReturn().revision,1);
  }finally{await service.dispose();assert.equal(listeners.size,0);clean(dir);}
});

test('equipment queries allow borrowing from repair docks without making repairing hulls available',()=>{
  const store=state();
  store.info.ships[2]={...store.info.ships[1],api_id:2,api_slot:[102,-1],api_slot_ex:103,api_situation:2};
  store.info.repairs=[{api_ship_id:2}];
  const snapshots=new Snapshots(()=>store);
  let snapshotId=snapshots.create().snapshotId;
  const query=()=>snapshots.queryEquipment({snapshotId,targetShipId:1,slot:0,location:'ship',availableOnly:true,limit:100});
  for(const id of [102,103]){
    const item=query().items.find(item=>item.instanceId===id);
    assert(item?.sourceAvailable);assert(item.equipable);assert.equal(item.sourceShipId,2);
  }
  store.info.fleets.push({api_ship:[2],api_mission:[1]});snapshotId=snapshots.create().snapshotId;
  assert(!query().items.some(item=>[102,103].includes(item.instanceId)),'expedition overrides repair lending');
});

test('execution timeout diagnostics survive the service job record without changing the thrown error',async()=>{
  const dir=temp(),{observationTimeout}=require('../../src/execution/observation_diagnostics');
  const failure=observationTimeout('batch',{checks:[{kind:'equipmode'}]},
    {elapsedMs:6000,attempts:4,stableFrames:1,captureMs:50,observeMs:100,last:{valid:false,results:[{valid:false,mode:null}]}});
  const controller={preview(){return {pinned:{org:{ships:[{id:1}]}}};},run:async()=>{throw failure;},dispose(){},stop(){}};
  const service=new FleetAdvisorService({controller,getStore:state,storageDir:dir});
  try{
    service.setExperimentalSettings({automaticOperations:true});
    await assert.rejects(service.run('fleet',{fleet:1,ships:[1]}),e=>e===failure);
    const job=[...service.jobs.values()].at(-1),saved=service.getJob({jobId:job.jobId});
    assert.equal(saved.state,'failed');assert.equal(saved.verified,false);
    assert.deepEqual(saved.error.diagnostics,failure.diagnostics);
    assert.equal(service.activeJobId,null);
  }finally{await service.dispose();clean(dir);}
});

test('local equipment step diagnostics are saved in the shared log and cleared without removing job state',async()=>{
  const dir=temp(),failure=Error('store confirmation failed');let service;
  const controller={preview(){return {pinned:{org:{ships:[{id:1}]}}};},run:async()=>{
    service.recordDiagnostic({phase:'equipment',stage:'planned',slot:1,requestPath:'api_req_kaisou/slotset'});
    service.recordDiagnostic({phase:'equipment',stage:'confirmation',outcome:'timeout',target:{matched:false}});
    throw failure;
  },dispose(){},stop(){}};
  service=new FleetAdvisorService({controller,getStore:state,storageDir:dir});
  try{
    service.setExperimentalSettings({automaticOperations:true});const notifications=[];
    service.subscribe(event=>notifications.push(event));
    await assert.rejects(service.run('fleet',{fleet:1,ships:[1]}),e=>e===failure);
    const job=[...service.jobs.values()].at(-1),saved=JSON.parse(fs.readFileSync(path.join(dir,'mcp-state.json'),'utf8')).jobs.at(-1);
    assert.equal(saved.state,'failed');assert.equal(saved.diagnostics,undefined);
    const log=JSON.parse(fs.readFileSync(path.join(service.diagnosticLogs.directory,saved.diagnosticLog),'utf8'));
    assert.deepEqual(log.records.map(e=>e.stage),['planned','confirmation']);
    assert.equal(log.records[0].requestPath,'api_req_kaisou/slotset');assert.equal(log.records[1].target.matched,false);
    assert.deepEqual(service.getJob({jobId:job.jobId}).diagnostics,log.records);assert.deepEqual(notifications,[]);
    await service.clearRecommendationCache('logs');
    const cleared=JSON.parse(fs.readFileSync(path.join(dir,'mcp-state.json'),'utf8')).jobs.at(-1);
    assert.equal(cleared.state,'failed');assert.equal(cleared.diagnosticLog,undefined);
    assert.equal(service.getJob({jobId:job.jobId}).diagnostics,undefined);
    assert(!fs.existsSync(path.join(service.diagnosticLogs.directory,saved.diagnosticLog)));
  }finally{await service.dispose();clean(dir);}
});

test('legacy job diagnostics migrate to shared logs, survive restart, and stay cleared',async()=>{
  const dir=temp(),createdAt=new Date().toISOString(),jobId='legacy-job';
  fs.writeFileSync(path.join(dir,'mcp-state.json'),JSON.stringify({jobs:[{jobId,state:'failed',createdAt,
    diagnostics:[{stage:'old-step'}],error:{code:'FAILED',diagnostics:{stage:'old-timeout'}}}]}));
  let service=new FleetAdvisorService({controller:{dispose(){}},getStore:state,storageDir:dir});
  try{
    let saved=JSON.parse(fs.readFileSync(path.join(dir,'mcp-state.json'),'utf8')).jobs[0];
    assert(saved.diagnosticLog);assert.equal(saved.diagnostics,undefined);assert.equal(saved.error.diagnostics,undefined);
    assert.equal(service.getJob({jobId}).diagnostics[0].stage,'old-step');
    await service.dispose();service=new FleetAdvisorService({controller:{dispose(){}},getStore:state,storageDir:dir});
    assert.equal(service.getJob({jobId}).error.diagnostics.stage,'old-timeout');
    await service.clearRecommendationCache('logs');await service.dispose();
    service=new FleetAdvisorService({controller:{dispose(){}},getStore:state,storageDir:dir});
    saved=service.getJob({jobId});assert.equal(saved.state,'failed');assert.equal(saved.diagnostics,undefined);
    assert.equal(saved.error.diagnostics,undefined);assert.equal((await service.getComputationStatus()).cache.logs.files,0);
  }finally{await service.dispose();clean(dir);}
});

test('the controller forwards execution diagnostics to the session callback',()=>{
  const received=[],controller=new Controller({getStore:state,onDiagnostic:event=>received.push(event)});
  controller.host={};controller.observer={};controller.observerMode='image';
  controller.createSession({recognitionMode:'image'});
  controller.session.onDiagnostic({phase:'equipment',stage:'request-observed'});
  assert.deepEqual(received,[{phase:'equipment',stage:'request-observed'}]);
});

test('immutable snapshots page all equipment without duplication and match simplified characters',()=>{
  const data=state(),snapshots=new Snapshots(()=>data),created=snapshots.create();
  assert.equal(created.equipmentCount,1202);
  data.info.equips[1303]={api_slotitem_id:1};
  let cursor,items=[];
  do{
    const result=snapshots.queryEquipment({snapshotId:created.snapshotId,limit:100,cursor});
    items.push(...result.items);cursor=result.nextCursor;
  }while(cursor);
  assert.equal(items.length,1202);assert.equal(new Set(items.map(x=>x.instanceId)).size,1202);
  assert.equal(snapshots.queryEquipment({snapshotId:created.snapshotId,name:'发烟装置'}).items[0].instanceId,102);
  assert.equal(snapshots.queryShips({snapshotId:created.snapshotId,name:'翔鹤'}).items[0].instanceId,1);
  assert.equal(items.find(x=>x.instanceId===101).sourceShipId,1);
  const page=snapshots.queryEquipment({snapshotId:created.snapshotId,limit:10});
  assert.throws(()=>snapshots.queryEquipment({snapshotId:created.snapshotId,name:'发烟装置',cursor:page.nextCursor}),/游标/);
});

test('use-item queries preserve snapshot inventory and distinguish missing data from zero',()=>{
  const data=state();
  data.const.$useitems={75:{api_name:'新型砲熕兵装資材'},77:{api_name:'新型航空兵装資材'},94:{api_name:'新型兵装資材'}};
  data.info.useitems={75:{api_count:13},77:{api_count:14},94:{api_count:25}};
  const snapshots=new Snapshots(()=>data),snapshotId=snapshots.create().snapshotId;
  data.info.useitems[75].api_count=99;
  const page=snapshots.queryUseitems({snapshotId,name:'新型',limit:2});
  assert.equal(page.synced,true);
  assert.deepEqual(page.items.map(({id,count})=>[id,count]),[[75,13],[77,14]]);
  assert.deepEqual(snapshots.queryUseitems({snapshotId,name:'新型',limit:2,cursor:page.nextCursor}).items.map(x=>x.id),[94]);
  assert.throws(()=>snapshots.queryUseitems({snapshotId,name:'航空',cursor:page.nextCursor}),/游标/);
  assert.deepEqual(snapshots.queryUseitems({snapshotId,ids:[75,77,94,100]}).items.map(x=>x.count),[13,14,25,0]);
  delete data.info.useitems;
  const missing=snapshots.queryUseitems({snapshotId:snapshots.create().snapshotId,ids:[75,77]});
  assert.equal(missing.synced,false);assert.deepEqual(missing.items.map(x=>x.count),[null,null]);
  data.info.useitems={75:{api_count:-1}};
  const invalid=snapshots.queryUseitems({snapshotId:snapshots.create().snapshotId,ids:[75]});
  assert.equal(invalid.items[0].count,null);
});

test('MCP evaluation exposes candidate metrics and rejects invalid numeric conditions',async()=>{
  const dir=temp();
  try{
    const service=new FleetAdvisorService({controller:new Controller({getStore:state}),getStore:state,storageDir:dir});
    const snapshot=service.createSnapshot(),args={snapshotId:snapshot.snapshotId,scheme:{fleet:1,ships:[{id:1}]}};
    const result=service.evaluateFleet(args);
    assert.equal(result.valid,true);
    assert.equal(result.metrics.airPower.min,0);
    assert.equal(result.metrics.lineOfSight.status,'unknown');
    assert(result.supportedChecks.includes('openingASW'));
    assert.deepEqual(result.unsupportedChecks,['route']);
    assert.throws(()=>service.evaluateFleet({...args,conditions:{enemyAirPower:-1}}),e=>e.code==='INVALID_QUERY');
    await service.dispose();
  }finally{clean(dir);}
});

test('persistence failure disables MCP enablement without breaking panel execution',async()=>{
  const dir=temp();
  try{
    const data=state();let runs=0;
    const controller={running:false,preview:()=>({pinned:{org:{ships:[{id:1}]}}}),
      run:async()=>{runs++;return {ok:true,done:true,changed:0};},stop(){},dispose(){}};
    const service=new FleetAdvisorService({controller,getStore:()=>data,storageDir:dir});
    service.setExperimentalSettings({automaticOperations:true});
    service.persist=()=>{throw Error('disk unavailable');};
    assert.throws(()=>service.setMcpEnabled(true),e=>e.code==='PERSISTENCE_UNAVAILABLE');
    assert.equal(service.getStatus().mcpEnabled,false);
    const result=await service.run('fleet',{fleet:1,ships:[{id:1}]});
    assert.equal(result.ok,true);
    assert.equal(runs,1);
    assert.equal(service.getStatus().bridgeError,'disk unavailable');
    await service.dispose();
  }finally{clean(dir);}
});

const {TOOL_DEFS,PROTOCOL_VERSION}=require('../../src/bridge/mcp_tools');
const {DEFAULT_HTTP_PORT}=require('../../src/bridge/http_server');
test('HTTP-only MCP accepts URL-only clients, rejects origins and serves the shared catalog',async t=>{
  const dir=temp(),sid='11111111-1111-4111-8111-111111111111';
  const service={getStatus:()=>({dataReady:true}),getContract:()=>({version:'1'}),
    queryShips:()=>({snapshotId:sid,total:50,items:Array.from({length:50},(_,i)=>({instanceId:i+1,name:'测试'.repeat(150)})),nextCursor:null})};
  const bridge=new McpHttpServer(service,{httpPort:0});
  t.after(async()=>{await bridge.close();clean(dir);});await bridge.start();
  const post=async(payload,headers={},path='/mcp')=>{
    const response=await fetch(`http://127.0.0.1:${bridge.httpPort}${path}`,{method:'POST',headers:{
      'content-type':'application/json',...headers},
      body:typeof payload==='string'?payload:JSON.stringify(payload)});
    const text=await response.text();return {status:response.status,headers:response.headers,body:text?JSON.parse(text):null};
  };
  const ping={jsonrpc:'2.0',id:1,method:'ping'};
  assert.equal((await post(ping)).status,200);
  assert.equal(bridge.server.address().address,'127.0.0.1');
  // fetch/undici normalizes Host; use the native request API to send an
  // actual mismatched header and verify the server, rather than the client.
  const wrongHost=await new Promise((resolve,reject)=>{
    const request=require('node:http').request(bridge.httpAddress,{method:'POST',headers:{host:'evil.example','content-type':'application/json'}},response=>{
      response.resume();response.on('end',()=>resolve(response.statusCode));
    });request.on('error',reject);request.end(JSON.stringify(ping));
  });
  assert.equal(wrongHost,403);
  assert.equal((await post(ping,{origin:'http://evil.example'})).status,403);
  assert.equal((await post(ping,{origin:''})).status,403);
  assert.equal((await post(ping,{},'/v1/tool')).status,404);
  assert.equal((await post(ping,{'content-type':'text/plain'})).status,415);
  assert.equal((await post(ping,{'mcp-protocol-version':'2099-01-01'})).status,400);
  const init=await post({jsonrpc:'2.0',id:2,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'test',version:'1'}}});
  assert.equal(init.body.result.protocolVersion,'2025-03-26');
  const latest=await post({jsonrpc:'2.0',id:3,method:'initialize',params:{protocolVersion:'unknown'}});
  assert.equal(latest.body.result.protocolVersion,PROTOCOL_VERSION);
  assert.equal((await post({jsonrpc:'2.0',method:'notifications/initialized'})).status,202);
  const catalog=(await post({jsonrpc:'2.0',id:4,method:'tools/list'})).body.result.tools;
  assert.deepEqual(catalog.map(t=>t.name),TOOL_DEFS.map(t=>t.name));
  assert(catalog.every(t=>t.name.startsWith('fleet_advisor_')));
  const call=async(name,args={})=>(await post({jsonrpc:'2.0',id:5,method:'tools/call',params:{name,arguments:args}})).body;
  assert.deepEqual((await call('fleet_advisor_get_status')).result.structuredContent,{dataReady:true});
  const large=(await call('fleet_advisor_query_ships',{snapshotId:sid})).result;
  assert.equal(large.structuredContent.items.length,50);assert.match(large.content[0].text,/structuredContent/);
  assert.equal((await call('fleet_advisor_query_ships',{snapshotId:sid,typo:true})).result.structuredContent.error.code,'INVALID_QUERY');
  assert.equal((await call('assistant_get_status')).error.code,-32602);
  assert.equal((await post('{bad json')).body.error.code,-32700);
  assert.equal((await post([ping])).status,400);
  assert.equal((await post({id:2,method:'ping'})).status,400);
  const get=await fetch(bridge.httpAddress);assert.equal(get.status,405);
  assert(!require('fs').existsSync(require('path').join(__dirname,'../../mcp/package.json')),'no stdio adapter shipped');
});

test('standalone MCP admission spans body upload, client disconnect, tool completion and listener close',async t=>{
  const gate=new UpdateGate(),entered=deferred(),tool=deferred();let calls=0;
  const bridge=new McpHttpServer({getStatus(){calls++;entered.finish();return tool.promise;}},{httpPort:0,updateGate:gate});
  t.after(async()=>{tool.finish({});await bridge.dispose();});
  const starting=bridge.start();assert.throws(()=>gate.acquire(),{code:'BUSY'});await starting;
  const body=JSON.stringify({jsonrpc:'2.0',method:'tools/call',id:1,params:{name:'fleet_advisor_get_status'}});
  const hold=gate.acquire();
  const busy=await fetch(bridge.httpAddress,{method:'POST',headers:{'content-type':'application/json'},body});
  assert.equal(busy.status,503);assert.equal((await busy.json()).error.code,'BUSY');assert.equal(calls,0);
  await assert.rejects(bridge.close(),{code:'BUSY'});hold();
  const accepted=deferred();bridge.server.once('request',accepted.finish);
  const upload=require('node:http').request(bridge.httpAddress,{method:'POST',headers:{'content-type':'application/json'}});
  upload.on('error',()=>{});upload.write(body.slice(0,5));await accepted.promise;
  assert.equal(calls,0);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  upload.end(body.slice(5));await entered.promise;upload.destroy();await nextTurn();
  assert.throws(()=>gate.acquire(),{code:'BUSY'});
  let closed=false;const stopping=bridge.close().then(()=>{closed=true;});
  await nextTurn();assert(!closed);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  tool.finish({});await stopping;assert.equal(calls,1);assert.equal(gate.active,0);
});

test('MCP transitions serialize and teardown under maintenance drains even a partially opened listener',async t=>{
  const dir=temp(),gate=new UpdateGate(),service=new FleetAdvisorService({controller:{dispose(){}},storageDir:dir,getStore:state,updateGate:gate});
  t.after(async()=>{await service.dispose();clean(dir);});await service.cacheReady;service.httpPort=0;
  const start=service.startMcpServer(),stop=service.stopMcpServer();assert.throws(()=>gate.acquire(),{code:'BUSY'});
  await Promise.all([start,stop]);assert.equal(service.bridge,null);
  await service.startMcpServer();const bridge=service.bridge,hold=gate.acquire();
  await service.dispose();assert.equal(bridge.server,null);hold();assert.equal(gate.active,0);
  const direct=new McpHttpServer({},{httpPort:0,updateGate:gate});
  await Promise.all([direct.start(),direct.close()]);assert.equal(direct.server,null);assert.equal(gate.active,0);
});

test('HTTP port collision fails explicitly; rebinding uses only the configured address',async t=>{
  const dir=temp(),net=require('node:net'),squatter=net.createServer();
  const data=state(),service=new FleetAdvisorService({controller:new Controller({getStore:()=>data}),getStore:()=>data,storageDir:dir});
  t.after(async()=>{await service.dispose();await new Promise(r=>squatter.close(()=>r()));clean(dir);});
  await new Promise(r=>squatter.listen(0,'127.0.0.1',r));service.httpPort=squatter.address().port;
  await assert.rejects(()=>service.startMcpServer(),e=>e.code==='EADDRINUSE');
  assert.equal(service.bridge,null);assert.match(service.getStatus().mcpHttp.error,/已被占用/);
  await new Promise(r=>squatter.close(()=>r()));
  await service.startMcpServer();
  const rebound=await service.setHttpPort(DEFAULT_HTTP_PORT+125);
  assert(rebound.active);
  const response=await fetch(rebound.address,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'ping'})});
  assert.deepEqual((await response.json()).result,{});
  assert.throws(()=>service.setHttpPort(99999),/端口必须是/);
});

test('http port is editable while MCP is off: persists without raising the bridge',async()=>{
  const dir=temp();
  try{
    const data=state();
    const svc=new FleetAdvisorService({controller:new Controller({getStore:()=>data}),getStore:()=>data,storageDir:dir});
    assert.equal(svc.getStatus().mcpEnabled,false);
    const applied=await svc.setHttpPort(47714);
    assert.deepEqual(applied,{port:null,wanted:47714,address:null,active:false,error:null});
    assert.equal(svc.bridge,null,'no bridge raised while disabled');
    const persisted=JSON.parse(fs.readFileSync(path.join(dir,'mcp-state.json'),'utf8'));
    assert.equal(persisted.httpPort,47714);
    assert.equal(persisted.mcpEnabled,false);
    await svc.dispose();
  }finally{clean(dir);}
});

test('query_ships distinguishes upgraded hangars from aircraft aboard and trims padding',()=>{
  const data=state();
  data.const.$ships[1].api_maxeq=[24,1,0];
  Object.assign(data.info.ships[1],{api_onslot:[20,1,0],api_onslot_max:[24,2,0]});
  const snapshots=new Snapshots(()=>data),{snapshotId}=snapshots.create();
  const [ship]=snapshots.queryShips({snapshotId,fields:['slotCapacity','slotAircraft']}).items;
  assert.deepEqual(ship.slotCapacity,[24,2]);
  assert.deepEqual(ship.slotAircraft,[20,1]);
});

test('query_ships sorts with stable ties, projects fields and binds cursors to sort+fields',()=>{
  const data=state();
  // instance 1 (lv30) comes from the fixture; add ties, a low level and a
  // missing api_lv (null sorts last under either direction).
  data.info.ships[2]={api_id:2,api_ship_id:1,api_lv:99,api_slot:[-1,-1],api_slot_ex:0,api_onslot:[0,0],api_cond:40};
  data.info.ships[3]={api_id:3,api_ship_id:1,api_slot:[-1,-1],api_slot_ex:0,api_onslot:[0,0]};
  data.info.ships[4]={api_id:4,api_ship_id:1,api_lv:99,api_slot:[-1,-1],api_slot_ex:0,api_onslot:[0,0],api_cond:80};
  const snapshots=new Snapshots(()=>data),created=snapshots.create();
  const top=snapshots.queryShips({snapshotId:created.snapshotId,sort:'level',order:'desc',limit:2,fields:['level','condition']});
  assert.deepEqual(top.items.map(x=>x.instanceId),[2,4]); // 99-tie broken by instanceId asc
  assert.deepEqual(Object.keys(top.items[0]),['instanceId','name','level','condition']);
  const ascending=snapshots.queryShips({snapshotId:created.snapshotId,sort:'level',order:'asc',fields:['level']});
  assert.deepEqual(ascending.items.map(x=>x.instanceId),[1,2,4,3]); // 30, then the 99 pair, null level last
  assert.equal(ascending.items.find(x=>x.instanceId===3).level,null);
  // absent field projects to null instead of disappearing
  assert.equal(snapshots.queryEquipment({snapshotId:created.snapshotId,limit:1,fields:['equipable']}).items[0].equipable,null);
  assert.throws(()=>snapshots.queryShips({snapshotId:created.snapshotId,sort:'speedX'}),e=>e.code==='INVALID_QUERY');
  assert.throws(()=>snapshots.queryShips({snapshotId:created.snapshotId,order:'up'}),/order/);
  assert.throws(()=>snapshots.queryShips({snapshotId:created.snapshotId,fields:['nope']}),/未知字段/);
  const plain=snapshots.queryShips({snapshotId:created.snapshotId,limit:1});
  assert.throws(()=>snapshots.queryShips({snapshotId:created.snapshotId,sort:'level',cursor:plain.nextCursor}),/游标/);
  assert.throws(()=>snapshots.queryShips({snapshotId:created.snapshotId,fields:['level'],cursor:plain.nextCursor}),/游标/);
});

test('query_equipment sorts by improvement and projects only requested fields',()=>{
  const data=state();
  data.info.equips[101].api_level=10;data.info.equips[102].api_level=5;
  const snapshots=new Snapshots(()=>data),created=snapshots.create();
  const top=snapshots.queryEquipment({snapshotId:created.snapshotId,sort:'improvement',order:'desc',limit:2,fields:['improvement','sourceShipId']});
  assert.deepEqual(top.items.map(x=>x.instanceId),[101,102]);
  assert.deepEqual(top.items.map(x=>x.improvement),[10,5]);
  assert.deepEqual(Object.keys(top.items[0]),['instanceId','name','improvement','sourceShipId']);
  assert.equal(top.items.find(x=>x.instanceId===101).sourceShipId,1);
  assert.throws(()=>snapshots.queryEquipment({snapshotId:created.snapshotId,sort:'power'}),e=>e.code==='INVALID_QUERY');
});

test('snapshots live 15 minutes and sliding renewal keeps slow paging alive',()=>{
  let clock=0;
  const snapshots=new Snapshots(state,()=>clock),created=snapshots.create();
  clock=10*60*1000; // 10 min: past nothing yet, but a fixed 5-min TTL would be gone
  snapshots.queryShips({snapshotId:created.snapshotId,limit:1});
  clock=20*60*1000; // original 15-min window would have expired; renewal keeps it
  assert.doesNotThrow(()=>snapshots.get(created.snapshotId));
  clock=36*60*1000; // 16 min without access: genuinely expired
  assert.throws(()=>snapshots.get(created.snapshotId),e=>e.code==='SNAPSHOT_EXPIRED');
});

test('factory request snapshots are gated by the verified session and detached on disposal',async()=>{
  const dir=temp(),listeners=new Map(),store=state();let verified=false,calls=0;
  const target={addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:(name,fn)=>{if(listeners.get(name)===fn)listeners.delete(name);}};
  const service=new FleetAdvisorService({controller:{dispose(){},stop(){}},getStore:()=>store,storageDir:dir,eventTarget:target,isSaurySessionVerified:()=>verified});
  try{
    service.questProgressObserver.observeRequest=()=>calls++;
    const emit=path=>listeners.get('game.request')({detail:{path}});
    emit('/kcsapi/api_req_kousyou/destroyitem2');assert.equal(calls,0);
    verified=true;emit('/kcsapi/api_get_member/questlist');assert.equal(calls,0);
    emit('/kcsapi/api_req_kousyou/destroyitem2');emit('/kcsapi/api_req_kaisou/powerup');assert.equal(calls,2);
  }finally{await service.dispose();assert.equal(listeners.size,0);clean(dir);}
});
