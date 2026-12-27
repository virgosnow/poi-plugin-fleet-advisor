'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const {PNG}=require('pngjs');
const {QuestReader}=require('../../src/host/quest_reader');
const {UpdateGate}=require('../../src/infrastructure/update_gate');
const PORT='/kcsapi/api_port/port',QUEST='/kcsapi/api_get_member/questlist';
const step=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({wrappedFetch=false,updateGate,onDiagnostic}={}){
  const f={time:10000,busy:false,visible:true,screen:'home',captures:0,observations:0,requests:[],identityRequests:[],identityMember:123,listeners:new Map(),
    state:{info:{basic:{api_member_id:123}},plugins:[]}};
  f.buffer=PNG.sync.write(new PNG({width:1200,height:720}));
  const Clock=class extends Date{static now(){return f.time;}};
  f.context=vm.createContext({Date:Clock,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,performance:{timeOrigin:98765},
    location:{href:'https://example.test/kcs2/index.php?api_token=private-test-token',origin:'https://example.test'},
    document:{visibilityState:'visible',querySelector:()=>f.visible?{isConnected:true,getBoundingClientRect:()=>({width:1200,height:720})}:null,
      addEventListener:(name,callback,options)=>{assert.equal(options.passive,true);assert.equal(options.capture,true);f.listeners.set(name,callback);},
      removeEventListener:(name,callback)=>{if(f.listeners.get(name)===callback)f.listeners.delete(name);}},
    getComputedStyle:()=>({display:'block',visibility:'visible',opacity:'1'}),
    // A callable Proxy has the same native-source shape as the browser fetch
    // for this isolated transport double; the intrinsic itself is untouched.
    fetch:new Proxy(async function fetch(url,options){
      if(url.endsWith('/api_get_member/basic')){
        f.identityRequests.push({url,options});
        if(f.identityFetch)return f.identityFetch(url,options);
        return {ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_member_id:f.identityMember}})};
      }
      f.requests.push({url,options});
      if(f.fetch)return f.fetch(url,options);
      return {ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_count:1,api_page_count:1,api_disp_page:1,api_exec_count:1,
        api_list:[{api_no:201,api_title:'敵艦隊を撃破せよ！',api_detail:'敵艦隊を撃破',api_state:2,api_get_material:[50,50,0,0],secret:'omit'},-1],secret:'omit'}})};
    },{})});
  f.nativeFetch=f.context.fetch;
  if(wrappedFetch)f.context.fetch=async function fetch(url,options){return f.nativeFetch(url,options);};
  f.frame={get url(){return f.context.location.href;},executeJavaScript:source=>{
    if(source.includes(',"read",')&&f.beforeRead)f.beforeRead();
    return vm.runInContext(source,f.context);
  }};
  f.wc={mainFrame:{framesInSubtree:[f.frame]},capturePage:async()=>{
    f.captures++;if(f.onCapture)await f.onCapture();return {toPNG:()=>f.buffer};
  },isDestroyed:()=>false};
  f.window={getStore:key=>key==='layout.webview.ref'?{getWebContentsId:()=>7}:f.state};
  f.remote={webContents:{fromId:id=>{assert.equal(id,7);return f.wc;}}};
  f.reader=new QuestReader({window:f.window,getRemote:()=>f.remote,getStore:()=>f.state,now:()=>f.time,
    updateGate,onDiagnostic,isBusy:()=>f.busy,observeScreen:async()=>{f.observations++;return {valid:f.screen!=='unknown',mode:f.screen};}});
  f.fire=name=>f.listeners.get(name)?.({type:name});
  f.port=async()=>{
    await f.reader.installation;f.time+=10;
    f.reader.observeRequest({path:PORT,body:{api_token:'do-not-copy'}});
    f.reader.observeResponse({path:PORT,body:{api_ship:[]}});f.time+=2100;
  };
  return f;
}
const plain=value=>JSON.parse(JSON.stringify(value));

test('maintenance suppresses early and login installs, but not passive invalidation; the next probe recovers',async t=>{
  const gate=new UpdateGate(),unlock=gate.acquire(),f=fixture({updateGate:gate});
  t.after(()=>{unlock();return f.reader.dispose();});
  await f.reader.installation;assert.equal(f.listeners.size,0);
  f.reader.observeStart();await f.reader.installation;assert.equal(f.reader.loginBarrier,'unobserved');
  await f.port();assert.notEqual(f.reader.portAt,null);assert.equal(f.listeners.size,0);
  assert.deepEqual(await f.reader.context(),{ready:false,idle:false,compatible:false,sessionKey:null});
  assert.deepEqual(await f.reader.read(),{deferred:true});assert.deepEqual(await f.reader.readAll(),{status:'deferred'});
  assert.equal(f.requests.length,0);assert.equal(f.identityRequests.length,0);
  unlock();assert.equal((await f.reader.context({cached:true})).ready,true);assert.equal(f.listeners.size,4);
  f.time+=2100;assert.equal((await f.reader.readAll()).status,'ready');assert.equal(gate.active,0);
});
test('synchronous session validation rechecks account, frame and document without executing game code',async t=>{
  const gate=new UpdateGate(),f=fixture({updateGate:gate});t.after(()=>f.reader.dispose());await f.port();
  const {sessionKey}=await f.reader.context();assert.equal(f.reader.matchesSession(f.state),false);
  await f.reader.read({sessionKey,kind:'identity'});
  const unlock=gate.acquire(),execute=f.frame.executeJavaScript;let executed=0;
  f.frame.executeJavaScript=()=>{executed++;throw Error('no probes');};
  try{
    assert.equal(f.reader.matchesAccount(f.state),true);assert.equal(f.reader.matchesSession(f.state),true);
    f.state.info.basic.api_member_id=456;assert.equal(f.reader.matchesAccount(f.state),false);assert.equal(f.reader.matchesSession(f.state),false);
    f.state.info.basic.api_member_id=123;
    for(const [owner,key,value] of [[f.wc,'id',2],[f.frame,'processId',3],[f.frame,'routingId',4],[f.reader,'documentId','new'],
      [f.context.location,'href',f.context.location.href+'&changed=1'],[f.wc.mainFrame,'framesInSubtree',[]]]){
      const initial=owner[key];owner[key]=value;assert.equal(f.reader.matchesSession(f.state),false,key);owner[key]=initial;
    }
    f.reader.observeFailure();assert.equal(f.reader.matchesSession(f.state),false);assert.equal(executed,0);
  }finally{f.frame.executeJavaScript=execute;unlock();}
});
test('fresh remote wrappers must still carry the same web contents and routing identifiers',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.wc.id=7;f.frame.processId=21;f.frame.routingId=8;
  const {sessionKey}=await f.reader.context();await f.reader.read({sessionKey,kind:'identity'});
  const frame={...f.frame};f.remote.webContents.fromId=()=>({id:7,mainFrame:{framesInSubtree:[frame]}});
  assert.equal(f.reader.matchesSession(f.state),true);
  frame.routingId++;assert.equal(f.reader.matchesSession(f.state),false);
});
test('a timed-out early install still blocks maintenance and finishes before listener removal',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const gate=new UpdateGate(),calls=[];let install,remove;
  const frame={url:'https://example.test/kcs2/index.php?api_token=test',executeJavaScript:source=>new Promise(resolve=>{
    if(source.includes(',"install",')){calls.push('install');install=resolve;}
    else{calls.push('dispose');remove=resolve;}
  })};
  const reader=new QuestReader({updateGate:gate,window:{getStore:()=>({mainFrame:{framesInSubtree:[frame]}})}});
  assert.throws(()=>gate.acquire(),{code:'BUSY'});t.mock.timers.tick(1500);await reader.installation;
  assert.throws(()=>gate.acquire(),{code:'BUSY'});let closed=0;
  const closing=Promise.all([reader.dispose(),reader.dispose()].map(p=>p.then(()=>{closed++;})));
  await step();assert.deepEqual(calls,['install']);install();await step();assert.deepEqual(calls,['install','dispose']);
  t.mock.timers.tick(1500);await step();assert.equal(closed,0);assert.throws(()=>gate.acquire(),{code:'BUSY'});
  remove();await closing;assert.equal(closed,2);assert.equal(gate.active,0);
});
test('retire a stranded passive install only when the old frame is destroyed, including during disposal',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const gate=new UpdateGate(),url='https://example.test/kcs2/index.php?api_token=test';
  let dead=false,missing=true,calls=0,late;
  const old={url,detached:true,isDestroyed(){if(missing)throw Error('temporarily unavailable');return dead;},
    executeJavaScript(){calls++;return new Promise(resolve=>{late=resolve;});}};
  const wc={mainFrame:{framesInSubtree:[old]}};
  const reader=new QuestReader({updateGate:gate,window:{getStore:()=>wc}});
  wc.mainFrame.framesInSubtree=[{url,executeJavaScript:()=>Promise.resolve({})}];
  t.mock.timers.tick(1500);await reader.installation;
  assert.throws(()=>gate.acquire(),{code:'BUSY'});
  missing=false;t.mock.timers.tick(2000);await step();
  assert.throws(()=>gate.acquire(),{code:'BUSY'});
  const closing=reader.dispose();
  dead=true;t.mock.timers.tick(2000);await closing;
  assert.equal(calls,1);assert.equal(reader.pendingInstalls.size,0);assert.equal(gate.active,0);
  late();await step();assert.equal(gate.active,0);
});
test('caller timeouts and cancellation cannot retire an unfinished transport or abort cleanup',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const gate=new UpdateGate(),f=fixture({updateGate:gate});await f.port();
  const {sessionKey}=await f.reader.context();await f.reader.read({sessionKey,kind:'identity'});
  const execute=f.frame.executeJavaScript;let finish,abort;
  f.frame.executeJavaScript=source=>{
    if(source.includes(',"read",'))return new Promise(resolve=>{finish=resolve;});
    if(source.includes(',"abort",'))return new Promise(resolve=>{abort=resolve;});
    return execute(source);
  };
  const controller=new AbortController(),reading=f.reader.read({sessionKey,signal:controller.signal});
  await step();controller.abort();assert.equal(typeof abort,'function');
  t.mock.timers.tick(12000);await assert.rejects(reading,/Quest list unavailable/);
  assert.throws(()=>gate.acquire(),{code:'BUSY'});finish();await step();assert.throws(()=>gate.acquire(),{code:'BUSY'});
  const closing=f.reader.dispose();abort();await closing;assert.equal(gate.active,0);assert.equal(f.listeners.size,0);
});
test('an async diagnostic is isolated from probes but drained on shutdown even when admission closes first',async()=>{
  const gate=new UpdateGate();let finish;
  const f=fixture({updateGate:gate,onDiagnostic:()=>new Promise(resolve=>{finish=resolve;})});
  await f.reader.installation;assert.equal((await f.reader.context()).idle,false);
  assert.throws(()=>gate.acquire(),{code:'BUSY'});
  let closed=false;const closing=Promise.all([gate.close(),f.reader.dispose()]).then(()=>{closed=true;});
  await step();assert.equal(closed,false);assert.equal(f.listeners.size,0);finish();await closing;assert.equal(gate.active,0);
});
test('late plugin startup verifies the current account without requiring a port event',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  const context=await f.reader.context();assert.equal(context.idle,true);
  assert.equal(context.identityVerified,false);
  assert.equal(f.identityRequests.length,0,'readiness probes must not send game requests');
  assert.ok((await f.reader.read({sessionKey:context.sessionKey})).list);
  assert.equal(f.identityRequests.length,1);assert.equal(f.requests.length,1);
  assert.equal((await f.reader.context({cached:true})).identityVerified,true);
  await f.reader.read({sessionKey:context.sessionKey});assert.equal(f.identityRequests.length,1);
});

test('native fetch is rediscovered after a temporary startup wrapper is removed',async t=>{
  const f=fixture({wrappedFetch:true});t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  const wrapped=await f.reader.context();assert.equal(wrapped.compatible,false);assert.equal(wrapped.idle,false);
  assert.equal(f.identityRequests.length,0);assert.equal(f.requests.length,0);
  f.context.fetch=f.nativeFetch;
  const recovered=await f.reader.context();assert.equal(recovered.compatible,true);assert.equal(recovered.idle,true);
  assert.ok((await f.reader.read({sessionKey:recovered.sessionKey})).list);
  assert.equal(f.identityRequests.length,1);assert.equal(f.requests.length,1);
});

test('a captured native fetch is never replaced by a different function',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  f.context.fetch=new Proxy(f.nativeFetch,{});
  const context=await f.reader.context();assert.equal(context.compatible,false);assert.equal(context.idle,false);
  assert.equal(f.identityRequests.length,0);assert.equal(f.requests.length,0);
});

test('a failed basic identity response cannot send a business request or expose credentials',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  f.identityFetch=async()=>({ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{secret:'private-test-token'}})});
  const context=await f.reader.context(),result=await f.reader.read({sessionKey:context.sessionKey});
  assert.equal(result.deferred,true);assert.equal(f.requests.length,0);assert(!JSON.stringify(result).includes('private-test-token'));
});

test('identity failures share backoff across endpoints and natural game recovery resets it',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  f.identityFetch=async()=>{throw Error('private-test-token');};
  let context=await f.reader.context();
  const first=await f.reader.read({sessionKey:context.sessionKey,kind:'missions'});
  assert.equal(first.reason,'identity_unavailable');assert.equal(first.blocked,false);assert.equal(first.retryAt,f.time+2000);
  for(const kind of ['mapinfo','practice','presets','quest']){
    const deferred=await f.reader.read({sessionKey:context.sessionKey,kind});
    assert.equal(deferred.reason,'session_backoff');assert.equal(deferred.retryAt,first.retryAt);
  }
  assert.equal(f.identityRequests.length,1);assert.equal(f.requests.length,0);
  f.time=first.retryAt;const second=await f.reader.read({sessionKey:context.sessionKey,kind:'missions'});
  assert.equal(second.reason,'identity_unavailable');assert.equal(second.retryAt,f.time+4000);assert.equal(f.identityRequests.length,2);
  delete f.identityFetch;f.reader.observeResponse({path:'/kcsapi/api_get_member/basic',body:{api_result:1}});f.time+=2100;
  assert.ok((await f.reader.read({sessionKey:context.sessionKey})).list);
  assert.equal(f.identityRequests.length,3);assert.equal(f.requests.length,1);
});

test('maintenance or an expired session stops after the initial request and ten spaced retries',async t=>{
  for(const response of [{ok:false,status:503},{ok:false,status:403},
    {ok:true,text:async()=> 'svdata={"api_result":0,"api_result_msg":"private"}'},
    {ok:true,text:async()=> 'svdata={"api_result":100,"api_result_msg":"private-test-token"}'}]){
    const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
    f.identityFetch=async()=>response;const session=(await f.reader.context()).sessionKey;
    let result=await f.reader.read({sessionKey:session,kind:'identity'}),previousDelay=0;
    assert.equal(result.blocked,false);assert(!JSON.stringify(result).includes('private-test-token'));
    for(let i=0;i<10;i++){
      const delay=result.retryAt-f.time;assert(delay>previousDelay);previousDelay=delay;
      for(const kind of ['identity','quest','practice','mapinfo','presets','missions']){
        const waiting=await f.reader.read({sessionKey:session,kind});assert.equal(waiting.reason,'session_backoff');
      }
      f.time=result.retryAt;result=await f.reader.read({sessionKey:session,kind:'identity'});
    }
    assert.equal(result.blocked,true);f.time+=3600000;
    assert.equal((await f.reader.readAll({sessionKey:session})).blocked,true);
    assert.equal(f.identityRequests.length,11);assert.equal(f.requests.length,0);
  }
});

test('a failed business request backs off other reads until genuine game recovery',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();const session=(await f.reader.context()).sessionKey;
  f.fetch=async()=>({ok:false,status:503});
  await assert.rejects(f.reader.read({sessionKey:session,kind:'missions'}),/Quest list unavailable/);
  f.time+=1000;
  assert.equal((await f.reader.read({sessionKey:session,kind:'quest'})).reason,'session_backoff');
  assert.equal(f.identityRequests.length,1);assert.equal(f.requests.length,1);
  delete f.fetch;f.reader.observeResponse({path:PORT,body:{api_result:1}});f.time+=2100;
  assert.ok((await f.reader.read({sessionKey:session,kind:'quest'})).list);
  assert.equal(f.identityRequests.length,2);assert.equal(f.requests.length,2);
});

test('a passive network error backs off requests even when the previous account was verified',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();const session=(await f.reader.context()).sessionKey;
  assert.ok((await f.reader.read({sessionKey:session})).list);
  f.reader.observeFailure({suspend:true});f.time+=1000;
  const context=await f.reader.context({cached:true});assert.equal(context.backoff,true);assert.equal(context.identityVerified,false);
  assert.equal((await f.reader.read({sessionKey:session,kind:'practice'})).reason,'session_backoff');
  assert.equal(f.identityRequests.length,1);assert.equal(f.requests.length,1);
});

test('a mismatched account stops after ten retries until the session changes',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();f.identityMember=456;
  const session=(await f.reader.context()).sessionKey;
  let result=await f.reader.read({sessionKey:session,kind:'identity'});
  assert.equal(result.reason,'identity_mismatch');assert.equal(result.blocked,false);
  for(let i=0;i<10;i++){f.time=result.retryAt;result=await f.reader.read({sessionKey:session});}
  assert.equal(result.blocked,true);f.time+=3600000;
  assert.equal((await f.reader.read({sessionKey:session})).blocked,true);
  assert.equal(f.identityRequests.length,11);assert.equal(f.requests.length,0);
  f.state.info.basic.api_member_id=456;const next=await f.reader.context({cached:true});f.time+=2100;
  assert.notEqual(next.sessionKey,session);assert.ok((await f.reader.read({sessionKey:next.sessionKey})).list);
  assert.equal(f.identityRequests.length,12);
});

test('a successful first page cannot reset retries when the complete quest list keeps failing',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();const session=(await f.reader.context()).sessionKey;
  f.fetch=async(url,options)=>new URLSearchParams(options.body).get('api_page_no')==='2'?
    {ok:false,status:503}:{ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_count:2,api_page_count:2,api_disp_page:1,api_list:[{api_no:1}]}})};
  assert.equal((await f.reader.readAll({sessionKey:session})).status,'failed');
  for(let i=0;i<10;i++){f.time=f.reader.sessionRetryAt;assert.equal((await f.reader.readAll({sessionKey:session})).status,'failed');}
  f.time+=3600000;assert.equal((await f.reader.readAll({sessionKey:session})).blocked,true);
  assert.equal(f.requests.length,22);assert.equal(f.identityRequests.length,11);
});

test('a new account clears an old identity backoff immediately',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  f.identityMember=456;const original=await f.reader.context();
  assert.equal((await f.reader.read({sessionKey:original.sessionKey})).reason,'identity_mismatch');
  f.state.info.basic.api_member_id=456;const changed=await f.reader.context({cached:true});f.time+=2100;
  assert.ok((await f.reader.read({sessionKey:changed.sessionKey})).list);
  assert.equal(f.identityRequests.length,2);
});

test('a stale poi account never receives data from a different authenticated frame',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;f.identityMember=456;
  const context=await f.reader.context();assert.equal(context.idle,true);
  assert.equal((await f.reader.read({sessionKey:context.sessionKey})).deferred,true);
  assert.equal(f.requests.length,0);assert.equal(f.identityRequests.length,1);
  assert.equal(JSON.stringify(context).includes('private-test-token'),false);
  f.state.info.basic.api_member_id=456;await f.reader.context({cached:true});f.time+=2100;
  const fresh=await f.reader.context();assert.notEqual(fresh.sessionKey,context.sessionKey);
  assert.ok((await f.reader.read({sessionKey:fresh.sessionKey})).list);
  assert.equal(f.requests.length,1);
});

test('an account or game activity change during identity validation prevents the business request',async t=>{
  for(const change of [f=>{f.state.info.basic.api_member_id=456;},
    f=>f.reader.observeResponse({path:'/kcsapi/api_get_member/mission',body:{}}),
    f=>f.fire('pointerdown')]){
    const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
    f.identityFetch=async()=>{change(f);return {ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_member_id:123}})};};
    const context=await f.reader.context();const result=await f.reader.read({sessionKey:context.sessionKey});
    assert.equal(result.deferred,true);assert.equal(f.requests.length,0);
  }
});

test('a plugin restart preserves document session identity; a new document changes it',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  const original=(await f.reader.context()).sessionKey;
  await f.reader.dispose();
  f.reader=new QuestReader({window:f.window,getRemote:()=>f.remote,getStore:()=>f.state,now:()=>f.time,isBusy:()=>f.busy});
  await f.reader.installation;f.time+=2100;
  assert.equal((await f.reader.context({cached:true})).sessionKey,original);
  await f.reader.execute(f.frame,'dispose');f.context.performance.timeOrigin++;
  const changed=await f.reader.context({cached:true});assert.notEqual(changed.sessionKey,original);
  assert.equal((await f.reader.read({sessionKey:original})).deferred,true);
});

test('a game start will not reuse the old frame during account re-login',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  const original=await f.reader.context();assert.equal(original.idle,true);
  f.reader.observeStart();f.time+=2100;
  assert.equal((await f.reader.context()).ready,false);
  // A late response from the old document cannot prove that re-login ended.
  f.reader.observeResponse({path:PORT,body:{api_ship:[]}});f.time+=2100;
  assert.equal((await f.reader.context()).ready,false);
  await f.reader.execute(f.frame,'dispose');f.context.performance.timeOrigin++;
  const changed=await f.reader.context({cached:true});assert.equal(changed.ready,true);
  assert.notEqual(changed.sessionKey,original.sessionKey);
  f.time+=2100;assert.ok((await f.reader.read({sessionKey:changed.sessionKey})).list);
});

test('poi repeated game.start in the same document recovers after start2 and port',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  const original=await f.reader.context();assert.equal(original.idle,true);
  // poi emits game.start immediately before it publishes start2/getData.
  f.reader.observeStart();f.time+=2100;
  f.reader.observeResponse({path:'/kcsapi/api_start2/getData',body:{}});f.time+=2100;
  assert.equal((await f.reader.context()).ready,false,'start data alone is insufficient');
  f.reader.observeResponse({path:PORT,body:{api_ship:[]}});f.time+=2100;
  const context=await f.reader.context();assert.equal(context.ready,true);assert.equal(context.idle,true);
  f.identityMember=456;
  assert.equal((await f.reader.read({sessionKey:context.sessionKey})).reason,'identity_mismatch');
  assert.equal(f.requests.length,0,'account identity is still verified before accessing tasks');
  f.identityMember=123;await f.port();
  assert.ok((await f.reader.read({sessionKey:context.sessionKey})).list);
});

test('a failed startup or port observed before start data cannot clear the login barrier',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=2100;
  await f.reader.context();f.reader.observeStart();
  f.reader.observeResponse({path:PORT,body:{api_ship:[]}});
  f.reader.observeResponse({path:'/kcsapi/api_start2/getData',body:{}});f.time+=2100;
  assert.equal((await f.reader.context()).ready,false);
  f.reader.observeFailure();f.reader.observeResponse({path:PORT,body:{api_ship:[]}});f.time+=2100;
  assert.equal((await f.reader.context()).ready,false);
});

test('login before the old document was probed never treats it as the new session',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;
  f.reader.observeStart();f.time+=3000;
  assert.equal((await f.reader.context()).ready,false);assert.equal(f.requests.length,0);
  f.reader.observeResponse({path:PORT,body:{api_ship:[]}});f.time+=2100;
  assert.equal((await f.reader.context()).ready,true);
});

test('guarded practice reads use the real read-only endpoints and return only allowed opponent fields',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.fetch=async(url)=>({ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:url.endsWith('/practice')?
    {api_list:[{api_enemy_id:12,api_enemy_name:'对手',api_enemy_rank:'大将',api_enemy_comment:'测试签名',api_enemy_level:99,api_enemy_flag_ship:17,api_state:1,secret:'omit'}]}:
    {api_member_id:12,api_cmt:'更新签名',api_deck:{api_ships:[{api_ship_id:17,api_level:50,secret:'omit'}]},secret:'omit'}})});
  const sessionKey=(await f.reader.context()).sessionKey;
  const list=await f.reader.read({sessionKey,kind:'practice'}),enemy=await f.reader.read({sessionKey,kind:'practice-enemy',enemyId:12});
  assert.deepEqual(plain(list),{list:{api_list:[{api_enemy_id:12,api_enemy_name:'对手',api_enemy_rank:'大将',api_enemy_comment:'测试签名',api_enemy_level:99,api_enemy_flag_ship:17,api_state:1}]}});
  assert.deepEqual(plain(enemy),{enemy:{api_member_id:12,api_cmt:'更新签名',api_deck:{api_ships:[{api_ship_id:17,api_level:50}]}}});
  assert.equal(f.requests[0].url,'https://example.test/kcsapi/api_get_member/practice');
  assert.equal(f.requests[1].url,'https://example.test/kcsapi/api_req_member/get_practice_enemyinfo');
  assert.equal(new URLSearchParams(f.requests[1].options.body).get('api_member_id'),'12');
  assert(!JSON.stringify([list,enemy]).includes('private-test-token'));assert(!JSON.stringify([list,enemy]).includes('omit'));
  f.busy=true;assert.equal((await f.reader.read({sessionKey,kind:'practice'})).deferred,true);assert.equal(f.requests.length,2);
});
test('input during an automatic practice request aborts it and allows a later safe retry',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();let started;
  const pending=new Promise(resolve=>{started=resolve;});
  f.fetch=async(_url,options)=>{started();return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));};
  const sessionKey=(await f.reader.context()).sessionKey,read=f.reader.read({sessionKey,kind:'practice'});
  await pending;f.fire('pointerdown');assert.equal((await read).deferred,true);
});
test('task and practice background reads share one in-flight guard',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();let start,release;
  const started=new Promise(resolve=>{start=resolve;}),gate=new Promise(resolve=>{release=resolve;});
  f.fetch=async()=>{start();await gate;return {ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_list:[]}})};};
  const sessionKey=(await f.reader.context()).sessionKey;
  const first=f.reader.read({sessionKey,kind:'practice'});await started;
  assert.equal((await f.reader.read({sessionKey})).deferred,true);assert.equal(f.requests.length,1);
  release();assert.deepEqual(plain(await first),{list:{api_list:[]}});
});
test('guarded startup reads sanitize map, airbase, preset and mission data',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.fetch=async url=>({ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:url.endsWith('/mapinfo')?
    {api_map_info:[{api_id:25,api_cleared:1,api_gauge_num:2,api_eventmap:{api_now_maphp:30,secret:'omit'},secret:'omit'},{api_id:11}],
      api_air_base:[{api_area_id:6,api_rid:1,api_plane_info:[{api_slotid:123,api_count:18,secret:'omit'}]}]}:
    url.endsWith('/preset_deck')?{api_max_num:5,api_deck:{1:{api_name:'队伍',api_ship:[1,2,-1],secret:'omit'}}}:
      {api_list_items:[{api_mission_id:1,api_state:2,secret:'omit'}]}})});
  const sessionKey=(await f.reader.context()).sessionKey;
  const map=await f.reader.read({sessionKey,kind:'mapinfo'}),preset=await f.reader.read({sessionKey,kind:'presets'}),mission=await f.reader.read({sessionKey,kind:'missions'});
  assert.equal(map.mapinfo.maps[0].api_eventmap.api_now_maphp,30);assert.equal(map.mapinfo.airbase[0].api_plane_info[0].api_slotid,123);
  assert.deepEqual(plain(preset.presets.api_deck['1'].api_ship),[1,2,-1]);assert.equal(mission.missions.api_list_items[0].api_state,2);
  assert(!JSON.stringify([map,preset,mission]).includes('omit'));assert(!JSON.stringify([map,preset,mission]).includes('private-test-token'));
  assert.deepEqual(f.requests.map(x=>new URL(x.url).pathname),['/kcsapi/api_get_member/mapinfo','/kcsapi/api_get_member/preset_deck','/kcsapi/api_get_member/mission']);
});
test('mapinfo sanitation distinguishes missing 5-5 counters from malformed ones',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  const row={api_id:55,api_gauge_num:1,api_gauge_type:1,api_cleared:1};
  f.fetch=async()=>({ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_map_info:[{api_id:11},row],api_air_base:[]}})});
  const sessionKey=(await f.reader.context()).sessionKey;
  const read=async()=>plain((await f.reader.read({sessionKey,kind:'mapinfo'})).mapinfo.maps[1]);
  assert.deepEqual(await read(),row);
  row.api_defeat_count='invalid';
  assert.deepEqual(await read(),{...row,api_defeat_count:null,api_required_defeat_count:null});
});

test('incomplete airbase data is never treated as an empty equipment inventory',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.fetch=async()=>({ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_map_info:[{api_id:11}],api_air_base:[{api_area_id:6,api_rid:1}]}})});
  const sessionKey=(await f.reader.context()).sessionKey;
  await assert.rejects(f.reader.read({sessionKey,kind:'mapinfo'}),/Quest list unavailable/);
});

test('explicit full read requests each page and never claims an incomplete list',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.fetch=async(url,options)=>{
    const page=Number(new URLSearchParams(options.body).get('api_page_no')||1);
    return {ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_count:2,api_page_count:2,
      api_disp_page:page,api_list:[{api_no:200+page,api_state:1,api_title:`task ${page}`},-1]}})};
  };
  let result=await f.reader.readAll();
  assert.equal(result.status,'ready');assert.deepEqual(plain(result.tasks.map(x=>x.api_no)),[201,202]);
  assert.deepEqual(f.requests.map(x=>new URLSearchParams(x.options.body).get('api_page_no')),[null,'2']);
  f.fetch=async()=>({ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_count:2,
    api_page_count:2,api_disp_page:1,api_list:[{api_no:201,api_state:1}]}})});
  result=await f.reader.readAll();assert.equal(result.status,'incomplete');assert.equal(result.tasks,undefined);
});

test('a modern unpaged task list is complete only when count and unique rows agree',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.fetch=async()=>({ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_count:2,
    api_list:[{api_no:442,api_state:2,api_label_type:102},{api_no:443,api_state:1,api_label_type:1}]}})});
  const result=await f.reader.readAll();assert.equal(result.status,'ready');assert.equal(result.tasks.length,2);
  assert.equal(result.tasks[0].api_label_type,102);assert.equal(f.requests.length,1);
});

test('a changed game state during full collection prevents partial results',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.fetch=async()=>{
    f.reader.observeResponse({path:'/kcsapi/api_get_member/basic',body:{}});
    return {ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_count:1,
      api_page_count:1,api_disp_page:1,api_list:[{api_no:201,api_state:1}]}})};
  };
  const result=await f.reader.readAll();assert.equal(result.status,'deferred');assert.equal(result.tasks,undefined);
});

test('quest reader verifies identity and uses a read-only request without exporting credentials',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  const context=await f.reader.context();assert.equal(context.idle,true);assert.equal(context.compatible,true);
  assert.match(context.sessionKey,/^[a-f0-9]{64}$/);assert.equal(JSON.stringify(context).includes('private-test-token'),false);
  const result=await f.reader.read({sessionKey:context.sessionKey});
  assert.equal(f.identityRequests.length,1);
  assert.equal(new URL(f.identityRequests[0].url).pathname,'/kcsapi/api_get_member/basic');
  assert.equal(f.requests.length,1);const {url,options}=f.requests[0];
  assert.equal(url,'https://example.test'+QUEST);assert.equal(options.method,'POST');assert.equal(options.credentials,'same-origin');
  const body=new URLSearchParams(options.body);assert.equal(body.get('api_tab_id'),'0');assert.equal(body.get('api_token'),'private-test-token');
  assert.deepEqual([...body.keys()].sort(),['api_tab_id','api_token','api_verno']);
  assert.deepEqual(plain(result),{list:{api_list:[{api_no:201,api_state:2,api_title:'敵艦隊を撃破せよ！',api_detail:'敵艦隊を撃破',api_get_material:[50,50,0,0]},-1],
    api_count:1,api_page_count:1,api_disp_page:1,api_exec_count:1}});
  assert.equal(JSON.stringify(result).includes('private-test-token'),false);
  assert.equal(f.context.fetch,f.nativeFetch);
});

test('quest reader forwards only safe fields from game-provided selectable rewards',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.fetch=async()=>({ok:true,text:async()=> 'svdata='+JSON.stringify({api_result:1,api_data:{api_list:[{
    api_no:201,api_state:2,api_select_rewards:[[{api_no:1,api_kind:12,api_mst_id:35,api_count:2,secret:'omit'}]],secret:'omit'}]}})});
  const context=await f.reader.context(),result=await f.reader.read({sessionKey:context.sessionKey});
  assert.deepEqual(plain(result.list.api_list[0].api_select_rewards),[[{api_no:1,api_kind:12,api_mst_id:35,api_count:2}]]);
  assert(!JSON.stringify(result).includes('omit'));
});

test('cached context supplies the opaque session while busy or incompatible without taking a capture',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();f.busy=true;
  f.context.fetch=async()=>{};
  const context=await f.reader.context({cached:true});
  assert.match(context.sessionKey,/^[a-f0-9]{64}$/);assert.equal(context.compatible,false);assert.equal(context.idle,false);assert.equal(f.captures,0);
  assert.equal((await f.reader.context({cached:true})).sessionKey,context.sessionKey);
});

test('late bootstrap and ordinary input need no port, while activity and busy state defer',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.reader.installation;f.time+=3000;
  assert.equal((await f.reader.context()).idle,true);assert.equal(f.captures,0);
  await f.port();f.busy=true;assert.equal((await f.reader.context()).idle,false);f.busy=false;
  f.reader.observeRequest({path:'/kcsapi/api_get_member/mission'});
  assert.equal((await f.reader.context()).idle,false);
  // game.request arrives at XHR load. A missing matching notification must
  // not leave a fabricated in-flight counter stuck indefinitely.
  f.time+=2100;assert.equal((await f.reader.context()).idle,true);
  f.reader.observeResponse({path:'/kcsapi/api_get_member/mission',body:[]});
  assert.equal((await f.reader.context()).idle,false);f.time+=2100;
  assert.equal((await f.reader.context()).idle,true);
  f.fire('pointerdown');assert.equal((await f.reader.context()).idle,false);
  f.time+=2100;assert.equal((await f.reader.context()).idle,true);
  assert.equal(f.requests.length,0);
});

test('network errors and ordinary responses reset the quiet interval without needing a port',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.reader.observeFailure();assert.equal((await f.reader.context()).idle,false);
  f.time+=3000;assert.equal((await f.reader.context()).idle,true);
  f.reader.observeResponse({path:'/kcsapi/api_get_member/basic',body:{}});
  assert.equal((await f.reader.context()).idle,false);
  f.time+=2100;assert.equal((await f.reader.context()).idle,true);
  assert.equal(f.requests.length,0);
});

test('background and non-home game documents remain readable without capture or focus',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.screen='organization';f.context.document.visibilityState='hidden';
  assert.equal((await f.reader.context()).idle,true);assert.equal(f.captures,0);
  f.visible=false;assert.equal((await f.reader.context()).idle,false);
});

test('a failed port backs off reads until a successful game response revalidates identity',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();
  f.reader.observeRequest({path:PORT});f.reader.observeResponse({path:PORT,body:{api_result:0}});f.time+=1000;
  assert.equal((await f.reader.context()).backoff,true);
  f.reader.observeRequest({path:'/kcsapi/api_get_member/basic'});f.reader.observeFailure();
  assert.equal((await f.reader.context()).backoff,true);assert.equal(f.requests.length,0);
  f.reader.observeResponse({path:PORT,body:{api_result:1}});f.time+=2100;
  assert.equal((await f.reader.context()).idle,true);
});

test('no game webview leaves remote undiscovered and context unready',async()=>{
  let calls=0;const reader=new QuestReader({window:{getStore:()=>null},getRemote:()=>{calls++;throw Error('unexpected');},
    getStore:()=>({})});
  await reader.installation;assert.equal((await reader.context()).ready,false);assert.equal(calls,0);await reader.dispose();
});

test('account or fetch changes immediately before sending invalidate the final read guard',async t=>{
  for(const change of [f=>{f.state.info.basic.api_member_id=456;},f=>{
    f.context.fetch=async()=>{};
  }]){
    const f=fixture();t.after(()=>f.reader.dispose());await f.port();const context=await f.reader.context();
    f.beforeRead=()=>change(f);
    assert.equal((await f.reader.read({sessionKey:context.sessionKey})).deferred,true);
    assert.equal(f.requests.length,0);
  }
});

test('a wrapped fetch at installation is unavailable and cannot be disguised with its own toString',async t=>{
  const f=fixture({wrappedFetch:true});t.after(()=>f.reader.dispose());await f.port();
  f.context.fetch.toString=()=> 'function fetch() { [native code] }';
  const context=await f.reader.context();assert.equal(context.compatible,false);assert.equal(context.idle,false);
  assert.equal((await f.reader.read({sessionKey:context.sessionKey})).deferred,true);assert.equal(f.requests.length,0);
});

test('the last frame guard rejects replaced fetch or inspection intrinsic before sending',async t=>{
  for(const change of [f=>{f.context.fetch=new Proxy(f.nativeFetch,{});},f=>{
    vm.runInContext('Function.prototype.toString=function(){return "function fetch() { [native code] }";}',f.context);
  }]){
    const f=fixture();t.after(()=>f.reader.dispose());await f.port();const context=await f.reader.context();
    f.beforeRead=()=>change(f);
    assert.equal((await f.reader.read({sessionKey:context.sessionKey})).deferred,true);assert.equal(f.requests.length,0);
  }
});

test('final frame guard catches input after the host capture and before fetch',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();const context=await f.reader.context();
  f.beforeRead=()=>f.fire('wheel');
  assert.equal((await f.reader.read({sessionKey:context.sessionKey})).deferred,true);assert.equal(f.requests.length,0);
});

test('session changes invalidate an old port and previous session cannot read',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();const original=await f.reader.context();
  f.state.info.basic.api_member_id=456;
  const changed=await f.reader.context({cached:true});assert.notEqual(changed.sessionKey,original.sessionKey);
  assert.equal((await f.reader.context()).idle,false);
  assert.equal((await f.reader.read({sessionKey:original.sessionKey})).deferred,true);assert.equal(f.requests.length,0);
  await f.port();assert.equal((await f.reader.context()).idle,true);
  f.reader.observeStart();assert.equal((await f.reader.context()).idle,false);
});

test('a queued read is cancellable and dispose removes only its own passive listeners',async t=>{
  const f=fixture();t.after(()=>f.reader.dispose());await f.port();const context=await f.reader.context();
  const abort=new AbortController();let started;
  const requestStarted=new Promise(resolve=>{started=resolve;});
  f.fetch=async(url,options)=>new Promise((resolve,reject)=>{
    started();options.signal.addEventListener('abort',()=>reject(Error('private URL must not escape')),{once:true});
  });
  const result=f.reader.read({sessionKey:context.sessionKey,signal:abort.signal});
  const rejected=assert.rejects(result,/Quest list unavailable/);
  await requestStarted;abort.abort();await rejected;assert.equal(f.requests.length,1);
  await f.reader.dispose();assert.equal(f.listeners.size,0);assert.equal((await f.reader.context()).ready,false);
});

test('transport or malformed response errors are sanitized and not retried',async t=>{
  for(const response of [{ok:false},{ok:true,text:async()=> 'invalid private-token text'},
    {ok:true,text:async()=> 'svdata={"api_result":0}'},{ok:true,text:async()=> 'svdata={"api_result":1,"api_data":{}}'}]){
    const f=fixture();t.after(()=>f.reader.dispose());await f.port();const context=await f.reader.context();
    f.fetch=async()=>response;
    await assert.rejects(f.reader.read({sessionKey:context.sessionKey}),/^Error: Quest list unavailable$/);
    assert.equal(f.requests.length,1);
  }
});
