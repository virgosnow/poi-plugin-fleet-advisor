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
test('history UI displays sample limits and does not invent a status',()=>{
  const render=require('../../src/ui/components/saury_history'),h=(type,props,...children)=>({type,props:props||{},children});
  assert.equal(render(h,{area:'2-1'}),null);
  assert.match(JSON.stringify(render(h,{area:'3-2',history:{points:[]}})),/数据不足/);
  const row={node:'J',known:1,observations:2,drops:1,fish:1,recent:1,recentDrops:1,trend:'insufficient'};
  const view=JSON.stringify(render(h,{area:'3-2',history:{points:[row]}}));
  assert.match(view,/疲弊趋势：数据不足/);assert.match(view,/1 次结果未确认/);assert.match(view,/不代表真实疲弊程度或剩余数量/);
});
