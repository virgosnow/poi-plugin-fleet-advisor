'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parseArgs,uniqueTarget,run}=require('../../tools/dev/poi-hot-reload.cjs');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const home={version:1,documentId:123,frameId:'frame',valid:true,scene:'home',blocked:false};
const idleGate={supported:true,idle:true,instanceId:'plugin-instance'};
const dry={ok:true,dryRun:true,changedFiles:['src/example.js'],snapshotDigest:'a'.repeat(64),gate:idleGate};
const completed={ok:true,freshComponent:true,preview:true,draftPreserved:true,gameIdentityUnchanged:true,gameUnchanged:false,debuggerDetached:true,maintenanceProtected:true};
const game={id:'game',type:'webview',url:'https://play.games.dmm.com/game/kancolle/',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/game'};
const main={id:'main',type:'page',url:'file:///poi/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/main'};
const apply={mode:'apply',port:9222,sourceRoot:'root',expectedDigest:dry.snapshotDigest};
const draftDigest='b'.repeat(64);
const exportDrafts={...apply,mode:'export-drafts'};
const restoreDrafts={mode:'restore-drafts',port:9222,sourceRoot:'root',draftDigest};
const legacyDry={...dry,gate:{supported:false,idle:false,reason:'legacy'}};
const installedDry={...dry,changedFiles:[],snapshotDigest:'c'.repeat(64)};
function fixture({probes=[home,home],jobs=[{available:true,activeJobId:null},{available:true,activeJobId:null}],result=completed,dryResult=dry,targets=[[game,main],[game,main]]}={}){
  const calls=[],output=[];
  const deps={listTargets:async port=>{calls.push(['targets',port]);return targets.shift()||[];},
    probeGame:async()=>{calls.push(['probe']);return probes.shift();},
    readJobStatus:async()=>{calls.push(['job']);return jobs.shift();},
    reload:async(_tabs,_root,isDry,...args)=>{
      calls.push(['reload',isDry,...args]);return isDry?dryResult:result;
    },
    write:value=>output.push(value)};
  return {deps,calls,output};
}
async function rendererFixture(mod){
  let disables=0,releases=0;
  const fiber={type:mod.reactClass,return:null};
  const panel={__reactFiber$test:fiber,querySelector:()=>null};
  const plugin={id:'poi-plugin-fleet-advisor',enabled:true,isRead:true,isBroken:false,pluginPath:'/installed',reactClass:mod.reactClass};
  const wc={id:1,getOSProcessId:()=>2,getURL:()=> 'game',debugger:{isAttached:()=>false}};
  const window={getStore:key=>key?{getWebContentsId:()=>1}:{plugins:[plugin],info:{fleets:[],ships:{}}}};
  const manager={disablePlugin:async()=>{disables++;},enablePlugin:async()=>{}};
  const localRequire=name=>name.replace(/\\/g,'/').endsWith('views/services/plugin-manager/index.js')?{default:manager}:
    name==='@electron/remote'?{webContents:{fromId:()=>wc}}:name==='/installed'?mod:require(name);
  const source=fs.readFileSync(path.join(__dirname,'../../tools/dev/hot-reload.js'),'utf8');
  await vm.runInNewContext(source,{window,document:{querySelector:selector=>selector==='.paa'?panel:null},location:{href:require('node:url').pathToFileURL(path.resolve('host/index.html')).href},require:localRequire,setTimeout,clearTimeout,console});
  return {window,disables:()=>disables,releases:()=>releases,gate:()=>({updateGateCoverage:'complete-v1',acquireUpdateGate:()=>()=>{releases++;}})};
}

test('renderer refuses legacy gates and refuses startup without an atomic handshake',async()=>{
  for(const kind of ['legacy','no-unload','startup']){
    const mod={reactClass:function FleetAdvisorPanel(){}};
    const f=await rendererFixture(mod);
    if(kind!=='legacy')mod.getUpdateGate=f.gate;
    if(kind==='startup')mod.getUnloadCompletion=()=>Promise.resolve();
    const report=await f.window.__hotReload();
    assert.equal(report.ok,false);
    assert.match(report.error,kind==='startup'?/startup maintenance handshake/:/unload completion/);
    assert.equal(f.disables(),0);
    assert.equal(f.releases(),0,'reject an incompatible startup protocol before taking any lease');
    assert.equal(f.window.__fleetAdvisorUpdateBusy,false);
  }
});

test('CLI validates action and options',()=>{
  assert.throws(()=>parseArgs([]),/Usage/);assert.throws(()=>parseArgs(['update']),/Usage/);
  assert.throws(()=>parseArgs(['apply','--cdp-port','0']),/Invalid/);
  assert.throws(()=>parseArgs(['apply','--cdp-port','9222','--cdp-port','9223']),/Usage/);
  assert.equal(parseArgs(['probe','--cdp-port','1234']).port,1234);
  assert.equal(parseArgs(['apply','--expected-digest',dry.snapshotDigest]).expectedDigest,dry.snapshotDigest);
  assert.throws(()=>parseArgs(['apply','--expected-digest','invalid']),/Invalid/);
  assert.throws(()=>parseArgs(['apply','--confirm-unknown']),/Usage/);
  assert.throws(()=>parseArgs(['apply','--maintenance']),/Usage/);
  assert.equal(parseArgs(['--help']).help,true);
});
test('draft commands take only their designated digest and reject unknown actions before preflight',async()=>{
  const snapshot=['--expected-digest',dry.snapshotDigest],draft=['--draft-digest',draftDigest];
  assert.equal(parseArgs(['export-drafts',...snapshot]).expectedDigest,dry.snapshotDigest);
  assert.equal(parseArgs(['restore-drafts',...draft]).draftDigest,draftDigest);
  for(const args of [[],['apply'],['export-drafts'],['restore-drafts'],['restore-drafts',...snapshot],
    ['export-drafts',...draft],['apply',...snapshot,...draft],['dry-run',...draft],['probe',...snapshot],
    ['restore-drafts',...draft,...draft],['restore-drafts',...draft,...snapshot],['export-drafts',...snapshot,...draft],
    ['restore-drafts','--draft-digest','z'.repeat(64)],['restore-drafts','--draft-digest','a'.repeat(63)],
    ['export-drafts','--expected-digest','a'.repeat(65)],['restore',...snapshot]])assert.throws(()=>parseArgs(args));
  for(const options of [{...apply,mode:'restore'},{...apply,mode:'__proto__'},{...apply,mode:undefined},
    {...restoreDrafts,draftDigest:undefined},{...restoreDrafts,draftDigest:[draftDigest]},
    {...exportDrafts,expectedDigest:undefined},{...exportDrafts,draftDigest},{...apply,draftDigest}]){
    const f=fixture();await assert.rejects(run(options,f.deps));assert.deepEqual(f.calls,[]);
  }
});
test('CDP target selection rejects ambiguity and non-loopback debugger URLs',()=>{
  const target={type:'page',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/1'};
  assert.equal(uniqueTarget([target],()=>true,'main'),target);
  assert.throws(()=>uniqueTarget([],()=>true,'main'),/found 0/);
  assert.throws(()=>uniqueTarget([target,target],()=>true,'main'),/found 2/);
  assert.throws(()=>uniqueTarget([{...target,webSocketDebuggerUrl:'ws://example.com/x'}],()=>true,'main'),/loopback/);
});
const reloads=f=>f.calls.filter(([name])=>name==='reload');
const noUpdate=f=>assert(!reloads(f).some(([,isDry])=>isDry!==true));
const mcpOff={available:false,reason:'MCP disabled'};
test('probe and dry-run only inspect the renderer and diagnose missing, unsupported or busy gates',async()=>{
  for(const mode of ['probe','dry-run'])for(const gate of [undefined,{supported:false,idle:false,reason:'legacy'},
    {...idleGate,idle:false,reason:'busy'},idleGate]){
    const f=fixture({dryResult:{...dry,gate},jobs:[mcpOff]});
    await run({mode,port:9222,sourceRoot:'root'},f.deps);
    assert.deepEqual(reloads(f),[['reload',true]]);
    assert.equal(f.output[0].stage,mode);
    if(gate)assert.deepEqual(f.output[0].gate,gate);
    else {
      assert.equal(f.output[0].gate.supported,false);assert.equal(f.output[0].gate.idle,false);
      assert.match(f.output[0].gate.reason,/gate unavailable/);
    }
  }
});
test('legacy, malformed, busy or unbound plugin gates cannot be replaced by MCP idle or disabled',async()=>{
  for(const gate of [undefined,null,{supported:false,idle:true,instanceId:'legacy'},
    {...idleGate,supported:'true'},{...idleGate,idle:false},{...idleGate,idle:1},
    ...[undefined,null,0,'','  '].map(instanceId=>({...idleGate,instanceId}))]){
    for(const jobs of [undefined,[mcpOff,mcpOff]]){
      const f=fixture({jobs,dryResult:{...dry,gate}});
      await assert.rejects(run(apply,f.deps),/maintenance gate/);noUpdate(f);
    }
  }
});
test('stable host and idle gate allow scene changes with MCP off; apply binds reviewed digest and instance',async()=>{
  const gate={...idleGate,instanceId:'current-instance'};
  for(const observation of [{scene:'battle'},{scene:'quest'},{scene:'unknown'},
    {reason:'Port scene unavailable'},{reason:'Game transition or input guard active'},
    {reason:'Unrecognized modal covers the game controls'},{interruption:'expedition-return'}]){
    const observed={...home,valid:false,blocked:true,...observation};
    for(const probes of [[home,observed],[observed,home]]){
      const f=fixture({probes,jobs:[mcpOff,mcpOff],dryResult:{...dry,gate}});
      await run(apply,f.deps);
      assert.deepEqual(reloads(f),[['reload',true],['reload',false,apply.expectedDigest,gate.instanceId,undefined,home.documentId]]);
      assert.equal(f.output.at(-1).stage,'apply');
    }
  }
});
test('explicit draft commands bind the fresh document and snapshot and emit only their own receipt',async()=>{
  const documentId=456.25,probes=[{...home,documentId},{...home,documentId,scene:'battle',valid:false,blocked:true}];
  for(const [command,dryResult,bootstrap,receipt,jobs] of [
    [exportDrafts,legacyDry,{bootstrap:'export-drafts'},{exported:true,draftDigest}],
    [restoreDrafts,installedDry,{bootstrap:'restore-drafts',draftDigest},{draftRestored:true},[mcpOff,mcpOff]],
  ]){
    const result={ok:true,stage:'apply',draft:'not-for-output',...receipt};
    const f=fixture({dryResult,probes:[...probes],result,jobs});
    await run(command,f.deps);
    assert.deepEqual(f.calls.map(([name])=>name),['targets','probe','job','reload','targets','probe','job','reload']);
    assert.deepEqual(reloads(f),[['reload',true],['reload',false,dryResult.snapshotDigest,dryResult.gate.instanceId,bootstrap,documentId]]);
    assert.deepEqual(f.output.at(-1),{ok:true,stage:command.mode,...receipt});
    assert.doesNotMatch(JSON.stringify(f.output),/not-for-output/);
  }
});
test('export requires explicit legacy status, matching review and two available idle MCP observations',async()=>{
  for(const gate of [undefined,null,{},idleGate,{...idleGate,idle:false},{supported:'false'}]){
    const f=fixture({dryResult:{...legacyDry,gate}});
    await assert.rejects(run(exportDrafts,f.deps),/legacy/);noUpdate(f);
  }
  const changed=fixture({dryResult:legacyDry});
  await assert.rejects(run({...exportDrafts,expectedDigest:installedDry.snapshotDigest},changed.deps),/Reviewed snapshot digest/);noUpdate(changed);
  const idle={available:true,activeJobId:null};
  for(const bad of [mcpOff,{available:false,activeJobId:null},{available:true},undefined]){
    for(const jobs of [[idle,bad],[bad,idle]]){
      const f=fixture({dryResult:legacyDry,jobs});await assert.rejects(run(exportDrafts,f.deps),/MCP/);noUpdate(f);
    }
  }
});
test('restore requires a matching installation and a complete, idle, identified gate',async()=>{
  for(const dryResult of [dry,{...installedDry,changedFiles:null},...[
    undefined,legacyDry.gate,{...idleGate,idle:false},{...idleGate,instanceId:' '},{...idleGate,supported:1},
  ].map(gate=>({...installedDry,gate}))]){
    const f=fixture({dryResult});await assert.rejects(run(restoreDrafts,f.deps),/changed files|dry-run response|maintenance gate/);noUpdate(f);
  }
});
test('draft commands reject identity drift or active jobs on either side of preflight',async()=>{
  const busy={available:true,activeJobId:'active'},idle={available:true,activeJobId:null};
  for(const [command,dryResult] of [[exportDrafts,legacyDry],[restoreDrafts,installedDry]]){
    for(const options of [
      {probes:[{},home]},{probes:[home,{...home,documentId:124}]},{probes:[home,{...home,frameId:'new'}]},
      {targets:[[game,main],[{...game,id:'other'},main]]},{targets:[[game,main],[game,{...main,id:'other'}]]},
      {jobs:[busy,idle]},{jobs:[idle,busy]},
    ]){
      const f=fixture({dryResult,...options});await assert.rejects(run(command,f.deps),/identity|plugin job/);noUpdate(f);
    }
  }
});
test('draft actions require positive action-specific receipts and never retry as apply',async()=>{
  for(const [command,dryResult,invalid] of [
    [exportDrafts,legacyDry,[{ok:true,exported:true},{ok:true,exported:true,draftDigest:'bad'},{ok:true,exported:false,draftDigest}]],
    [restoreDrafts,installedDry,[{ok:true,draftRestored:false},{ok:true,draftRestored:1}]],
  ]){
    for(const result of [...invalid,completed,{ok:false,error:'Document changed'}]){
      const f=fixture({dryResult,result});await assert.rejects(run(command,f.deps));
      assert.equal(reloads(f).length,2);assert.equal(reloads(f).at(-1)[4].bootstrap,command.mode);
      assert.equal(f.output.at(-1).stage,'dry-run');
    }
  }
});
test('missing or changed host or document identity prevents apply even at home',async()=>{
  const missing={valid:false,blocked:true,reason:'Game renderer unavailable in game frames'};
  for(const options of [
    {probes:[missing,home]},{probes:[home,missing]},
    {probes:[home,{...home,documentId:124}]},
    {probes:[home,{...home,frameId:'other'}]},
    {probes:[{...home,frameId:''},{...home,frameId:''}]},
    {targets:[[game,main],[{...game,id:'another'},main]]},
    {targets:[[game,main],[{...game,url:game.url+'?changed'},main]]},
    {targets:[[game,main],[game,{...main,id:'other'}]]},
    {targets:[[game,main],[game,{...main,url:'file:///other/index.html'}]]},
    {targets:[[game,{...main,id:' '}]]},{targets:[[{...game,id:''},main]]},
    {targets:[[game,main],[game,main,main]]},{targets:[[game,game,main]]},
  ]){
    const f=fixture(options);await assert.rejects(run(apply,f.deps),/identity|Expected one/);noUpdate(f);
  }
});
test('MCP busy or invalid at either observation remains a veto and job identifiers are not logged',async()=>{
  for(const job of [{available:true,activeJobId:'test-job'},{available:false,activeJobId:'test-job'},{available:true},undefined]){
    for(const jobs of [[job,mcpOff],[mcpOff,job]]){
      const f=fixture({jobs});await assert.rejects(run(apply,f.deps),/plugin job/);noUpdate(f);
      assert.doesNotMatch(JSON.stringify(f.output),/test-job|documentId|frameId|games\.dmm/);
    }
  }
});
test('invalid dry-run, including failed renderer occupancy checks, prevents apply',async()=>{
  for(const dryResult of [{...dry,ok:false,error:'Game debugger is occupied'},
    {...dry,dryRun:false},{...dry,changedFiles:null},{...dry,snapshotDigest:'bad'},{...dry,snapshotDigest:[dry.snapshotDigest]}]){
    const f=fixture({dryResult});await assert.rejects(run(apply,f.deps));noUpdate(f);
  }
});
test('apply requires the reviewed digest',async()=>{
  for(const expectedDigest of [undefined,'b'.repeat(64)]){
    const f=fixture();await assert.rejects(run({...apply,expectedDigest},f.deps),/Reviewed snapshot digest/);
    assert(!f.calls.some(([name,value])=>name==='reload'&&value===false));
  }
});
test('failed update or incomplete gate and identity verification is reported',async()=>{
  for(const result of [{ok:false,error:'Plugin cannot prove complete update gate coverage'},
    {...completed,maintenanceProtected:false},{...completed,gameIdentityUnchanged:false},
    {...completed,debuggerDetached:false},{...completed,draftPreserved:false}]){
    const f=fixture({result});await assert.rejects(run(apply,f.deps));
    assert.equal(f.output.at(-1).stage,'apply');
  }
});
