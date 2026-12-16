'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {createRequire}=require('node:module');
const {PROTOCOL_VERSION}=require('../../src/bridge/mcp_tools');
const fixture=require('../helpers/workbench_fixture');

// Use the plugin's real event hub, observation session, settings and HTTP bridge.
// Keep both persistence and legacy log migration inside the temporary host.
async function host(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fa-battle-events-'));
  const window=new EventTarget(),store=fixture(),plugin={};
  window.getStore=()=>store;window.document={};
  store.info.basic.api_member_id=1;store.info.fleets[0].api_ship[0]=1;
  class Reader{
    verify(key){this.sessionKey=this.verifiedSessionKey=key;this.document=window.document;}
    matchesAccount(state){return state.info.basic.api_member_id===1;}
    matchesSession(state){return this.matchesAccount(state)&&this.document===window.document;}
    observeStart(){this.sessionKey=this.verifiedSessionKey=null;}
    async context(){return {ready:false};}
    async read(){throw Error('Unexpected game read');}
    async readAll(){throw Error('Unexpected quest read');}
  }
  const entry=path.resolve(__dirname,'../../index.js'),load=createRequire(entry);
  const mocks={react:{},os:{homedir:()=>root},'@fortawesome/fontawesome-svg-core':{library:{}},
    './src/host/quest_reader':{QuestReader:Reader},
    './src/ui/shell/plugin_brand':{register(){},unregister(){}},
    './src/ui/shell/panel':(_react,callbacks)=>callbacks};
  t.after(async()=>{
    try{await plugin.pluginWillUnload?.();}finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  vm.runInNewContext(fs.readFileSync(entry,'utf8'),{exports:plugin,window,__dirname:root,
    require:name=>mocks[name]??load(name),setInterval:()=>1,clearInterval(){}});
  plugin.pluginDidLoad();
  const panel=plugin.reactClass,service=panel.getController(),session=service.observations;
  await service.cacheReady;await service.updateGate.onIdle();
  service.httpPort=0; // Never connect to a running plugin's configured port.
  const response=(api,body,postBody={})=>window.dispatchEvent(Object.assign(new Event('game.response'),{
    detail:{path:'/kcsapi/'+api,body,postBody}}));
  return {service,session,window,response,
    verify(key='login-1'){session.raw.verify(key);assert.equal(session.identity(),key);},
    sortie(){response('api_req_map/start',{api_no:1,api_maparea_id:1,api_mapinfo_no:1},
      {api_deck_id:1,api_maparea_id:1,api_mapinfo_no:1});},
    async enable(enabled=true){
      assert.equal(await panel.setMcpEnabled(enabled),enabled);
      const {active,address,error}=panel.getMcpStatus().mcpHttp;
      assert.equal(active,enabled,error);if(!enabled){assert.equal(address,null);return;}
      assert.match(address,/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);return address;
    }};
}

async function client(address,name){
  let id=0;
  async function rpc(method,params){
    const request={jsonrpc:'2.0',id:++id,method,params};
    const response=await fetch(address,{method:'POST',headers:{'content-type':'application/json',
      'mcp-protocol-version':PROTOCOL_VERSION},body:JSON.stringify(request)});
    assert.equal(response.status,200);
    const body=await response.json();assert.equal(body.id,request.id);assert.ifError(body.error);
    assert(!body.result.isError,JSON.stringify(body.result.structuredContent));return body.result;
  }
  await rpc('initialize',{protocolVersion:PROTOCOL_VERSION,capabilities:{},clientInfo:{name,version:'1'}});
  return async(args={})=>(await rpc('tools/call',{name:'fleet_advisor_query_battle_events',arguments:args})).structuredContent;
}

function page(result,types,{status='recording',hasMore=false,gap=null}={}){
  assert.equal(result.status,status);assert.deepEqual(result.items.map(item=>item.type),types);
  assert.equal(result.hasMore,hasMore);assert.equal(result.gap,gap);assert.equal(result.truncated,false);
  if(status==='recording')assert.match(result.nextCursor,/^.+$/);
  else assert.equal(result.nextCursor,null);
}

test('MCP off clears battle history and ignores responses until the bridge is enabled again',async t=>{
  const f=await host(t);f.verify();
  f.sortie();page(await f.service.queryBattleEvents({}),[],{status:'disabled'});
  const query=await client(await f.enable(),'before-disable');
  page(await query(),[]);
  f.sortie();page(await query(),['sortie_start','node']);
  await f.enable(false);
  page(await f.service.queryBattleEvents({}),[],{status:'disabled'});
  assert.deepEqual(f.session.battleEvents.query({}).items,[]);
  f.sortie();
  const resumed=await client(await f.enable(),'after-disable');
  page(await resumed(),[]);
  f.sortie();page(await resumed(),['sortie_start','node']);
});

test('unverified responses never surface and same-account relogin invalidates the old cursor',async t=>{
  const f=await host(t),query=await client(await f.enable(),'login');
  assert.equal(f.session.identity(),null);f.sortie();
  page(await query(),[],{status:'not_ready'});
  f.verify();page(await query(),[]);
  f.sortie();const old=await query();page(old,['sortie_start','node']);
  // The document can change before game.start clears the previous history.
  f.window.document={};assert.equal(f.session.identity(),null);
  page(await query(),[],{status:'not_ready'});
  f.window.dispatchEvent(new Event('game.start'));
  assert.equal(f.session.identity(),null);
  page(await query({cursor:old.nextCursor}),[],{status:'not_ready'});
  f.verify('login-2');page(await query(),[]);
  page(await query({cursor:old.nextCursor}),[],{gap:'session_reset'});
});

test('a battle journal failure preserves the shared session, later observers and cursor continuity',async t=>{
  const f=await host(t);f.verify();const query=await client(await f.enable(),'isolation');
  const {battleEvents,diagnostics,sortieReturnObserver}=f.session,logs=[];
  diagnostics.write=message=>logs.push(message);
  f.sortie();const before=await query();assert.equal(before.observationErrors,0);
  const clock=battleEvents.now;
  battleEvents.now=()=>{throw Error('private-response-data');};
  f.response('api_req_sortie/battle',{api_deck_id:1});
  f.response('api_req_battle_midnight/battle',{api_deck_id:1});
  battleEvents.now=clock;
  assert.equal(f.session.identity(),'login-1');assert.equal(f.session.failure,null);
  assert.equal(logs.filter(message=>message.includes('battle_event_failed')).length,1);
  assert.doesNotMatch(logs.join(' '),/private-response-data/);
  const failed=await query();assert.equal(failed.observationErrors,2);
  assert.deepEqual(failed.items,before.items);assert.equal(failed.nextCursor,before.nextCursor);
  f.response('api_req_sortie/battleresult',{api_win_rank:'S'});
  const resumed=await query({cursor:before.nextCursor});page(resumed,['result']);
  assert.equal(resumed.items[0].partial,true);assert.equal(resumed.items[0].seq,3);
  assert.notEqual(resumed.items[0].runId,before.items[0].runId);
  battleEvents.now=()=>{throw Error('return event interrupted');};
  f.response('api_port/port',{api_basic:{api_member_id:1}});
  assert.equal(sortieReturnObserver.revision,1); // Runs after the journal on the same dispatch.
  battleEvents.now=clock;f.sortie();
  const fresh=await query({cursor:resumed.nextCursor});page(fresh,['sortie_start','node']);
  assert.equal(fresh.items[0].partial,false);assert.equal(fresh.observationErrors,3);
  f.window.dispatchEvent(new Event('game.start'));f.verify('login-2');
  assert.equal((await query()).observationErrors,0);
});

test('two MCP clients see the same sortie and independently drain incremental pages without repeats',async t=>{
  const f=await host(t);f.verify();const address=await f.enable();
  const [a,b]=await Promise.all([client(address,'reader-a'),client(address,'reader-b')]);
  f.sortie();
  const [first,other]=await Promise.all([a(),b()]);
  page(first,['sortie_start','node']);assert.deepEqual(other.items,first.items);
  page(await a({cursor:first.nextCursor}),[]);
  const battle={api_deck_id:1,api_ship_ke:[1513],api_f_nowhps:[30],api_e_nowhps:[20]};
  f.response('api_req_sortie/battle',battle);
  f.response('api_req_battle_midnight/battle',battle);
  f.response('api_req_sortie/battleresult',{api_win_rank:'S',api_mvp:1});
  f.response('api_port/port',{api_basic:{api_member_id:1}});
  const middle=await a({cursor:first.nextCursor,limit:2});page(middle,['day','night'],{hasMore:true});
  const all=await b({cursor:other.nextCursor});page(all,['day','night','result','return']);
  const end=await a({cursor:middle.nextCursor,limit:2});page(end,['result','return']);
  assert.deepEqual([...middle.items,...end.items],all.items);
  page(await a({cursor:end.nextCursor}),[]);page(await b({cursor:all.nextCursor}),[]);
});
