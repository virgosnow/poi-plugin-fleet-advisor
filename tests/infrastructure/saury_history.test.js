'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {SauryHistory,fishResult,summarize}=require('../../src/infrastructure/persistence/saury_history');
const state=id=>({info:{basic:{api_member_id:id},useitems:{68:{api_count:0}}},const:{$useitems:{68:{api_name:'秋刀魚'}}}});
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
test('activity display preference persists independently of game and other settings',async t=>{
  const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'paa-saury-settings-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const controller={dispose(){},stop(){}};
  const create=()=>new FleetAdvisorService({controller,getStore:()=>state('one'),storageDir:dir,eventTarget:null});
  let service=create();assert.equal(service.getSauryUiEnabled(),true);
  assert.equal(service.setSauryUiEnabled(false),false);assert.throws(()=>service.setSauryUiEnabled('false'));
  await service.dispose();service=create();assert.equal(service.getSauryUiEnabled(),false);
  assert.equal(service.setSauryUiEnabled(true),true);await service.dispose();
});
test('field tooltip shows inventory and observed catches without inventing unknown results',()=>{
  const render=require('../../src/ui/components/saury_history'),h=(type,props,...children)=>({type,props:props||{},children});
  assert.match(render(h,{area:'2-1'}).children.join(''),/暂无已确认的秋刀鱼打捞点/);
  const store=state('one'),history={points:[{node:'J',known:3,fish:2},{node:'K',known:2,fish:0},{node:'L',known:0,fish:0}]};
  const view=render(h,{area:'3-2',history,store}),tip=view.props['data-tooltip'];
  assert.equal(tip,'秋刀鱼库存：0 条\n本海域本机已记录渔获\nJ 点：2 条\nK 点：0 条\nL 点：结果未确认');
  assert.match(JSON.stringify(view),/渔场估算/);assert.doesNotMatch(tip,/48 小时|真实鱼量/);
  assert.match(render(h,{area:'3-2',history:{points:[]}}).props['data-tooltip'],/库存：未同步[\s\S]*J 点：暂无记录/);
  assert.match(render(h,{area:'3-2',history:{error:'failed'},store}).props['data-tooltip'],/记录读取或保存失败/);
});
test('field indicator starts in observation and updates with early confirmed misses',()=>{
  const render=require('../../src/ui/components/saury_history'),{estimateField}=require('../../src/domain/routes/saury_field_estimate');
  const h=(type,props,...children)=>({type,props:props||{},children}),now=Date.now(),store=state('one');
  const view=rows=>render(h,{area:'3-2',store,history:{field:estimateField(rows,'3-2',now)}});
  const misses=Array.from({length:3},(_,i)=>({area:'3-2',node:'J',at:now-i,fish:0}));
  const level=v=>v.children[1].children.filter(row=>row.props['data-filled']).length;
  assert.match(view([]).props['aria-label'],/观察中/);assert.equal(level(view([])),4);
  assert.match(view(misses.slice(0,1)).props['aria-label'],/观察中/);assert.equal(level(view(misses.slice(0,1))),3);
  assert.equal(level(view(misses.slice(0,2))),2);
  assert.match(view(misses).props['aria-label'],/疑似枯竭/);assert.equal(level(view(misses)),1);
  assert.match(render(h,{area:'3-2',store,history:{error:'failed'}}).props['aria-label'],/读取失败/);
});
