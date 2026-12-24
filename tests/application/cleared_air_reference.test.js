'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const fixture=require('../helpers/workbench_fixture');
const {FleetAdvisorService}=require('../../src/application/fleet_advisor_service');
const {handleMcpPost}=require('../../src/bridge/mcp_http');
const {evaluateNormalRoute}=require('../../src/domain/routes/normal_routes');

test('5-5 MCP departure thresholds follow the encounter stage and retain the shared H profile',async t=>{
  const store=fixture();store.info.fleets[0].api_ship=[1,2,3,4,5,6];
  const storageDir=fs.mkdtempSync(path.join(os.tmpdir(),'fleet-air-'));
  const service=new FleetAdvisorService({storageDir,getStore:()=>store,controller:{dispose(){}}});
  t.after(async()=>{await service.dispose();fs.rmSync(storageDir,{recursive:true,force:true});});
  for(const [stage,done,ids,superiority,supremacy] of [
    ['after',5,['bossAfterClear','middleH'],356,711],
    ['before',1,['bossBeforeClear','middleH'],392,783],
    ['final',4,['bossBeforeClear','middleH'],392,783],
    ['unknown',null,['bossBeforeClear','bossAfterClear','middleH'],392,783]
  ]){
    store.info.maps=done===null?{}:{55:{api_gauge_type:1,api_required_defeat_count:5,api_defeat_count:done}};
    const args={snapshotId:service.createSnapshot().snapshotId,area:'5-5',routeKey:'guide:5-5-surface-center'};
    const response=await handleMcpPost(service,JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',
      params:{name:'fleet_advisor_evaluate_normal_route',arguments:args}}));
    const {result}=JSON.parse(response.body);
    assert(!result.isError,result.content[0].text);
    const {encounterStage,airControl,fleetSummary}=result.structuredContent;
    assert.equal(encounterStage,stage);
    assert.deepEqual(airControl.profiles.map(p=>p.id),ids,stage);
    assert.deepEqual(airControl.referenceMaximum,{superiority,supremacy},stage);
    for(const goal of ['superiority','supremacy'])
      assert.equal(airControl.assessment[goal].required,fleetSummary.air.reference[goal],stage);
  }
});

test('7-2 keeps its own gauge-based quick reference selection',()=>{
  const store=fixture();
  store.info.maps={72:{api_gauge_num:2,api_gauge_type:1,api_required_defeat_count:4,api_defeat_count:4}};
  const route=evaluateNormalRoute(store,{area:'7-2',phase:'gauge2'});
  assert.equal(route.encounterStage,'after');
  assert.deepEqual(route.airControl.profiles.map(p=>p.id),['gauge2BeforeClear','gauge2AfterClear']);
});
