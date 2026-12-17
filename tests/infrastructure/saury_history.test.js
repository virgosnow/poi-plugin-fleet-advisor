'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {SauryHistory,fishResult,summarize}=require('../../src/infrastructure/persistence/saury_history');
const state=id=>({info:{basic:{api_member_id:id},useitems:{68:{api_count:0}}},const:{$useitems:{68:{api_name:'秋刀魚'}}}});
test('passive fishing persistence holds admission for cache accounting and asynchronous notification',async t=>{
  const {UpdateGate}=require('../../src/infrastructure/update_gate');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-gate-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const gate=new UpdateGate(),updateGate={isHeld:true,enter:()=>gate.enter()},store=state('test');let active,finish;
  const tracker=new SauryHistory(dir,{updateGate,now:()=>Date.UTC(2026,10,30),
    getCacheLimit:()=>{active=gate.active;return 1024**2;},onChange:()=>new Promise(resolve=>{finish=resolve;})});
  tracker.observe({path:'/kcsapi/api_req_map/start',postBody:{api_maparea_id:3,api_mapinfo_no:2},body:{api_no:10}},store);
  tracker.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S',api_get_eventflag:0}},store);
  assert.ok(active>0);assert.equal(tracker.view(store,'3-2').total,1);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  const closing=tracker.dispose();finish();await closing;assert.equal(gate.active,0);
});
test('records verified fishing results once per node, separates accounts and persists only confirmed facts',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let time=Date.parse('2026-11-30T00:00:00Z'),changes=0;
  const tracker=new SauryHistory(dir,{now:()=>time++,onChange:()=>changes++}),store=state('one');
  const send=(api,body,postBody)=>tracker.observe({path:'/kcsapi/'+api,body,postBody},store);
  send('api_req_map/start',{api_no:3},{api_maparea_id:3,api_mapinfo_no:2});
  send('api_req_map/next',{api_no:10});
  send('api_req_sortie/battleresult',{api_win_rank:'S',api_get_eventitem:{api_id:68,api_count:1}});
  send('api_req_sortie/battleresult',{api_win_rank:'S',api_get_eventitem:{api_id:68,api_count:1}});
  send('api_req_map/next',{api_no:11});send('api_req_sortie/battleresult',{api_win_rank:'A',api_get_eventflag:0});
  send('api_req_map/next',{api_no:12});send('api_req_sortie/battleresult',{api_win_rank:'A'});
  assert.equal(changes,3);
  let view=tracker.view(store,'3-2');assert.equal(view.total,3);
  assert.deepEqual(view.points.map(p=>[p.node,p.known,p.fish]),[['J',1,1],['K',1,0],['L',0,0]]);
  assert.equal(tracker.view(state('two'),'3-2').total,0);
  assert.equal(new SauryHistory(dir,{now:()=>time}).view(store,'3-2').total,3);
});
test('missing, capped and ambiguous outcomes never become false misses',()=>{
  const store=state('one');
  assert.equal(fishResult({},store),null);assert.equal(fishResult({api_get_eventflag:0},store),0);
  store.info.useitems[68].api_count=99;assert.equal(fishResult({api_get_eventflag:0},store),null);
  assert.equal(fishResult({api_get_eventitem:{api_id:68,api_count:1},api_get_useitem:{api_id:68,api_count:1}},store),1);
  delete store.info.useitems;assert.equal(fishResult({api_get_eventflag:0},store),null);
});
test('records enemy combined fleet results at 6-5 M once even when the ordinary result event is repeated',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-combined-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let time=Date.parse('2026-12-08T00:00:00Z');const tracker=new SauryHistory(dir,{now:()=>time++}),store=state('one');
  tracker.observe({path:'/kcsapi/api_req_map/start',postBody:{api_maparea_id:6,api_mapinfo_no:5},body:{api_no:13}},store);
  const body={api_win_rank:'S',api_get_eventflag:0,api_get_useitem:{api_useitem_id:68,api_useitem_name:''}};
  tracker.observe({path:'/kcsapi/api_req_combined_battle/battleresult',body},store);
  tracker.observe({path:'/kcsapi/api_req_sortie/battleresult',body},store);
  const view=tracker.view(store,'6-5');assert.equal(view.total,1);assert.deepEqual(view.points.map(p=>[p.node,p.fish]),[['M',1]]);
  assert.equal(new SauryHistory(dir,{now:()=>time}).view(store,'6-5').total,1);
});
test('fishing history and its backup survive cache pressure and recover without erasing corrupt evidence',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-backup-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let time=Date.parse('2026-11-30T00:00:00Z');const tracker=new SauryHistory(dir,{now:()=>time++}),store=state('one');
  const battle=()=>{tracker.observe({path:'/kcsapi/api_req_map/start',postBody:{api_maparea_id:3,api_mapinfo_no:2},body:{api_no:10}},store);
    tracker.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S',api_get_eventflag:0}},store);};
  battle();battle();const file=tracker.file(),backup=file+'.bak';assert(fs.existsSync(backup));
  const {reserveCacheSpace,cacheFiles}=require('../../src/infrastructure/cache/disk_cache_budget'),root=path.join(dir,'recommendation-cache');
  fs.mkdirSync(root,{recursive:true});const other=path.join(root,'a'.repeat(64)+'.bin');fs.writeFileSync(other,Buffer.alloc(2000));
  fs.utimesSync(file,new Date(0),new Date(0));fs.utimesSync(backup,new Date(0),new Date(0));
  const result=await reserveCacheSpace(root,{limitBytes:500});assert.equal(result.removed,1);assert(!fs.existsSync(other));
  assert(fs.existsSync(file));assert(fs.existsSync(backup));assert((await cacheFiles(root,'gameData')).filter(f=>f.file===file||f.file===backup).every(f=>f.primary));
  fs.writeFileSync(file,'corrupt original');const recovered=new SauryHistory(dir,{now:()=>time++});
  assert.equal(recovered.view(store,'3-2').total,1);assert.equal(recovered.view(store,'3-2').error,null);
  recovered.observe({path:'/kcsapi/api_req_map/start',postBody:{api_maparea_id:3,api_mapinfo_no:2},body:{api_no:10}},store);
  recovered.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S',api_get_eventflag:0}},store);
  assert.equal(recovered.view(store,'3-2').total,2);assert(fs.readdirSync(dir).some(name=>name.includes('.json.corrupt-')));
  assert.equal(fs.readFileSync(path.join(dir,fs.readdirSync(dir).find(name=>name.includes('.json.corrupt-'))),'utf8'),'corrupt original');
});

test('pending account verification is not presented as an empty fishing history',async t=>{
  const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-pending-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const store=state('one');let verified=false;const service=new FleetAdvisorService({controller:{dispose(){},stop(){}},getStore:()=>store,storageDir:dir,eventTarget:null,isSaurySessionVerified:()=>verified});
  const render=require('../../src/ui/components/saury_history'),h=(type,props,...children)=>({type,props:props||{},children});
  try{const history=service.getSauryHistory('3-2');assert.equal(history.pending,true);
    const view=render(h,{area:'3-2',history,store});assert.match(view.props['data-tooltip'],/记录正在同步/);assert.doesNotMatch(view.props['data-tooltip'],/暂无记录/);
    verified=true;assert.equal(service.getSauryHistory('3-2').pending,undefined);
    delete store.info.basic;assert.equal(service.getSauryHistory('3-2').pending,true);
  }finally{await service.dispose();}
});

test('automatic capacity maintenance never clears observed records when the limit cannot be met',async t=>{
  const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-limit-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const store=state('one'),service=new FleetAdvisorService({controller:{dispose(){},stop(){}},getStore:()=>store,storageDir:dir,eventTarget:null});
  try{await service.cacheReady;const history=new SauryHistory(dir);history.sync(store);
    fs.writeFileSync(history.file(),JSON.stringify({version:1,rows:[]}));
    const old=service.questProgress.clearCache;let cleared=0;service.questProgress.clearCache=async()=>{cleared++;return old.call(service.questProgress);};
    service.computationSettings={...service.computationSettings,cacheLimitMiB:128};
    const logs=path.join(dir,'recommendation-cache','logs');fs.mkdirSync(logs,{recursive:true});
    const fd=fs.openSync(path.join(logs,`performance-${Date.now()}-${require('node:crypto').randomUUID()}.json`),'w');
    try{fs.ftruncateSync(fd,129*1024*1024);}finally{fs.closeSync(fd);}
    const outcome=await service.maintainDiskCache();assert(outcome.overLimit>0);assert.equal(cleared,0);assert(fs.existsSync(history.file()));
  }finally{await service.dispose();}
});
test('new 1-4 I, 1-5 H and 3-4 N cells persist as separate fishing observations',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-new-cells-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let time=Date.parse('2026-11-30T00:00:00Z');const tracker=new SauryHistory(dir,{now:()=>time++}),store=state('one');
  for(const [world,map,cell,node] of [[1,1,2,'B'],[1,4,9,'I'],[1,5,8,'H'],[3,4,14,'N']]){
    tracker.observe({path:'/kcsapi/api_req_map/start',postBody:{api_maparea_id:world,api_mapinfo_no:map},body:{api_no:cell}},store);
    tracker.observe({path:'/kcsapi/api_req_sortie/battleresult',body:{api_win_rank:'S',api_get_eventitem:{api_id:68,api_count:1}}},store);
    const point=tracker.view(store,`${world}-${map}`).points.find(row=>row.node===node);
    assert(point);assert.equal(point.fish,1);
  }
  const reloaded=new SauryHistory(dir,{now:()=>time});
  assert.equal(reloaded.view(store,'3-4').points.find(row=>row.node==='N').fish,1);
  const cells=require('../../data/saury_cell_routes.json');
  for(const [area,nodes] of Object.entries(require('../../src/domain/routes/saury').nodes))
    assert(nodes.every(node=>Object.values(cells[area]).includes(node)),area);
});
test('confirmed fishing results silently update the field warning as they are recorded',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-field-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  let time=Date.parse('2026-11-30T00:00:00Z');const tracker=new SauryHistory(dir,{now:()=>time++}),store=state('one');
  const send=(api,body,postBody)=>tracker.observe({path:'/kcsapi/'+api,body,postBody},store);
  const battle=body=>{send('api_req_map/start',{api_no:10},{api_maparea_id:3,api_mapinfo_no:2});send('api_req_sortie/battleresult',{api_win_rank:'S',...body});};
  battle({api_get_eventflag:0});battle({api_get_eventflag:0});
  assert.equal(tracker.view(store,'3-2').field.status,'observing');
  battle({api_get_eventflag:0});let field=tracker.view(store,'3-2').field;
  assert.equal(field.status,'possiblyDepleted');assert.equal(field.points.find(p=>p.node==='J').possiblyDepleted,true);
  battle({api_get_eventitem:{api_id:68,api_count:1}});field=tracker.view(store,'3-2').field;
  assert.notEqual(field.status,'possiblyDepleted');assert.equal(field.points.find(p=>p.node==='J').possiblyDepleted,false);
});
test('trend compares two complete batches on the same node and excludes unknown outcomes',()=>{
  const row=(node,fish)=>({area:'3-2',node,fish});
  const rows=[...Array.from({length:10},(_,i)=>row('J',i<6?1:0)),row('K',1),
    ...Array.from({length:10},(_,i)=>row('J',i<2?1:0)),row('J',null)];
  const view=summarize(rows,'3-2'),j=view.points.find(p=>p.node==='J'),k=view.points.find(p=>p.node==='K');
  assert.deepEqual([j.known,j.drops,j.recent,j.recentDrops,j.trend],[20,8,10,2,'lower']);
  assert.equal(k.trend,'insufficient');assert.equal(summarize(rows.slice(0,19),'3-2').points[0].trend,'insufficient');
});
test('saury display defaults off for new and legacy settings and remembers either choice',async t=>{
  const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-settings-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const controller={dispose(){},stop(){}};
  const create=()=>new FleetAdvisorService({controller,getStore:()=>state('one'),storageDir:dir,eventTarget:null});
  let service=create();assert.equal(service.getSauryUiEnabled(),false);
  const file=service.stateFile;
  await service.dispose();
  for(const legacy of [{},{sauryUiEnabled:true},{sauryUiEnabled:false}]){
    fs.writeFileSync(file,JSON.stringify({language:'zh-CN',...legacy}));
    service=create();assert.equal(service.getSauryUiEnabled(),false);
    await service.dispose();
  }
  service=create();
  assert.equal(service.setSauryUiEnabled(true),true);await service.dispose();
  service=create();assert.equal(service.getSauryUiEnabled(),true);
  assert.equal(service.setSauryUiEnabled(false),false);assert.throws(()=>service.setSauryUiEnabled('false'));
  await service.dispose();service=create();assert.equal(service.getSauryUiEnabled(),false);
  await service.dispose();
});
test('field tooltip shows inventory and observed catches without inventing unknown results',()=>{
  const render=require('../../src/ui/components/saury_history'),h=(type,props,...children)=>({type,props:props||{},children});
  assert.equal(render(h,{area:'2-1'}),null);
  const store=state('one'),history={points:[{node:'J',known:3,fish:2},{node:'K',known:2,fish:0},{node:'L',known:0,fish:0}]};
  const view=render(h,{area:'3-2',history,store}),tip=view.props['data-tooltip'];
  assert.equal(tip,'秋刀鱼库存：0 条\n本海域本机已记录渔获\nJ 点：2 条\nK 点：0 条\nL 点：结果未确认');
  assert.equal(view.children[0].children[0].props.className,'paa-saury-icon');assert.equal(view.children[0].children[1],'秋刀鱼');assert.doesNotMatch(tip,/48 小时|真实鱼量/);
  assert.match(render(h,{area:'3-2',history:{points:[]}}).props['data-tooltip'],/库存：未同步[\s\S]*J 点：暂无记录/);
  assert.match(render(h,{area:'3-2',history:{error:'failed'},store}).props['data-tooltip'],/记录读取或保存失败/);
});
test('field indicator exposes the estimated status for coloring and the matching number of filled segments',()=>{
  const render=require('../../src/ui/components/saury_history'),{estimateField}=require('../../src/domain/routes/saury_field_estimate');
  const h=(type,props,...children)=>({type,props:props||{},children}),now=Date.now(),store=state('one');
  const cases=[
    [[], 'assumedUnfished', '观察中', 4],
    [[0], 'observing', '观察中', 3],
    [[0,0], 'observing', '观察中', 2],
    [[1,0,1], 'active', '活跃', 4],
    [[0,1,0,0], 'low', '偏少', 3],
    [[0,0,0,0,0,0,0,1], 'scarce', '稀少', 2],
    [[0,0,0], 'possiblyDepleted', '疑似枯竭', 1]
  ];
  for(const [catches,status,label,filled] of cases){
    const rows=catches.map((fish,i)=>({area:'3-2',node:'J',at:now-catches.length+i,fish}));
    const field=estimateField(rows,'3-2',now);
    const view=render(h,{area:'3-2',store,history:{field}});
    const [,bar,value]=view.children;
    assert.equal(bar.props['data-status'],status);
    assert.equal(bar.props['aria-label'],label);
    assert.equal(value.children[0],label);
    assert.deepEqual(bar.children.map(segment=>segment.props['data-filled']),[1,2,3,4].map(i=>i<=filled));
  }
  const failed=render(h,{area:'3-2',store,history:{error:'failed',field:{status:'active'}}});
  assert.equal(failed.children[1].props.className,'paa-wb-progress-unknown');
  assert.match(failed.props['aria-label'],/读取失败/);
});
