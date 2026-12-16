'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parseArgs,uniqueTarget,run}=require('../../tools/dev/poi-hot-reload.cjs');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const home={version:1,documentId:123,frameId:'frame',valid:true,scene:'home',blocked:false};
const idleGate={supported:true,idle:true,instanceId:'plugin-instance'};
const adopt={compatible:true,fromSchema:3,toSchema:3,mode:'adopt',reason:null};
const migrate={...adopt,fromSchema:2,mode:'migrate'};
const reject={compatible:false,fromSchema:1,toSchema:3,mode:'reject',reason:'unsupported migration'};
const dry={ok:true,dryRun:true,changedFiles:['src/example.js'],snapshotDigest:'a'.repeat(64),gate:idleGate,compatibility:adopt};
const completed={ok:true,freshComponent:true,preview:true,draftPreserved:true,gameIdentityUnchanged:true,gameUnchanged:false,debuggerDetached:true,maintenanceProtected:true};
const game={id:'game',type:'webview',url:'https://play.games.dmm.com/game/kancolle/',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/game'};
const main={id:'main',type:'page',url:'file:///poi/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/main'};
const apply={mode:'apply',port:9222,sourceRoot:'root',expectedDigest:dry.snapshotDigest};
function fixture({probes=[home,home],jobs=[{available:true,activeJobId:null},{available:true,activeJobId:null}],result=completed,dryResult=dry,targets=[[game,main],[game,main]]}={}){
  const calls=[],output=[];
  const deps={listTargets:async port=>{calls.push(['targets',port]);return targets.shift()||[];},
    probeGame:async()=>{calls.push(['probe']);return probes.shift();},
    readJobStatus:async()=>{calls.push(['job']);return jobs.shift();},
    reload:async(_tabs,_root,options)=>{
      calls.push(['reload',options]);return options.dryRun?dryResult:result;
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
  assert.throws(()=>parseArgs([]),/Usage/);assert.equal(parseArgs(['update']).mode,'update');
  assert.throws(()=>parseArgs(['apply','--cdp-port','0']),/Invalid/);
  assert.throws(()=>parseArgs(['apply','--cdp-port','9222','--cdp-port','9223']),/Usage/);
  assert.equal(parseArgs(['probe','--cdp-port','1234']).port,1234);
  assert.equal(parseArgs(['apply','--expected-digest',dry.snapshotDigest]).expectedDigest,dry.snapshotDigest);
  assert.throws(()=>parseArgs(['apply','--expected-digest','invalid']),/Invalid/);
  assert.throws(()=>parseArgs(['apply','--confirm-unknown']),/Usage/);
  assert.throws(()=>parseArgs(['apply','--maintenance']),/Usage/);
  assert.equal(parseArgs(['--help']).help,true);
});
test('unknown commands and obsolete flags never reach preflight',async()=>{
  for(const mode of ['restore','__proto__',undefined,'export-drafts','restore-drafts']){
    assert.throws(()=>parseArgs([mode]),/Usage/);
    const f=fixture();await assert.rejects(run({...apply,mode},f.deps));assert.deepEqual(f.calls,[]);
  }
  assert.throws(()=>parseArgs(['apply','--draft-digest',dry.snapshotDigest]),/Usage/);
  const f=fixture();await assert.rejects(run({...apply,force:true},f.deps),/Usage/);assert.deepEqual(f.calls,[]);
});
test('CDP target selection rejects ambiguity and non-loopback debugger URLs',()=>{
  const target={type:'page',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/1'};
  assert.equal(uniqueTarget([target],()=>true,'main'),target);
  assert.throws(()=>uniqueTarget([],()=>true,'main'),/found 0/);
  assert.throws(()=>uniqueTarget([target,target],()=>true,'main'),/found 2/);
  assert.throws(()=>uniqueTarget([{...target,webSocketDebuggerUrl:'ws://example.com/x'}],()=>true,'main'),/loopback/);
});
const reloads=f=>f.calls.filter(([name])=>name==='reload');
const noUpdate=f=>assert(reloads(f).every(([,options])=>options.dryRun===true));
const mcpOff={available:false,reason:'MCP disabled'};
test('probe and dry-run only inspect the renderer and diagnose missing, unsupported or busy gates',async()=>{
  for(const mode of ['probe','dry-run'])for(const gate of [undefined,{supported:false,idle:false,reason:'legacy'},
    {...idleGate,idle:false,reason:'busy'},idleGate]){
    const dryResult=mode==='probe'?{ok:true,dryRun:true,gate}:{...dry,gate};
    const f=fixture({dryResult,jobs:[mcpOff]});
    await run({mode,port:9222,sourceRoot:'root'},f.deps);
    assert.deepEqual(reloads(f),[['reload',mode==='probe'?{dryRun:true,inspectOnly:true}:{dryRun:true}]]);
    assert.equal(f.output[0].stage,mode);
    if(mode==='probe')assert(!f.calls.some(([name])=>name==='job'));
    if(gate)assert.deepEqual(f.output[0].gate,gate);
    else {
      assert.equal(f.output[0].gate.supported,false);assert.equal(f.output[0].gate.idle,false);
      assert.match(f.output[0].gate.reason,/gate unavailable/);
    }
  }
});
test('dry-run preserves the full review even when compatibility is unknown or rejected',async()=>{
  for(const compatibility of [adopt,migrate,reject,{...reject,fromSchema:null,toSchema:null,reason:'unknown schema'},undefined]){
    const dryResult={...dry,installed:'/installed',workbenchDrafts:4,compatibility};
    const f=fixture({dryResult});await run({mode:'dry-run'},f.deps);
    assert.equal(f.output.length,1);noUpdate(f);
    for(const [key,value] of Object.entries(dryResult))assert.deepEqual(f.output[0][key],value);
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
      assert.deepEqual(reloads(f),[['reload',{dryRun:true}],['reload',{dryRun:false,expectedDigest:apply.expectedDigest,expectedInstanceId:gate.instanceId,expectedDocumentId:home.documentId}]]);
      assert.equal(f.output.at(-1).stage,'apply');
    }
  }
});
const update={...apply,mode:'update'};
const busy=reason=>({...idleGate,idle:false,reason});
const post={...dry,changedFiles:[],gate:{...idleGate,instanceId:'replacement'}};
function updateFixture({gates=[idleGate],before=dry,after=post,accept=true,result=completed}={}){
  const f=fixture({probes:[home,home,home],targets:Array(3).fill([game,main]),jobs:Array(3).fill(mcpOff)});
  let time=0,applied=false;
  f.deps.now=()=>time;
  f.deps.pause=async ms=>{time+=ms;f.calls.push(['wait',ms]);};
  f.deps.confirm=async report=>{f.calls.push(['confirm',report.snapshotDigest]);return accept;};
  f.deps.reload=async(_tabs,_root,options)=>{
    f.calls.push(['reload',options]);
    if(!options.dryRun){assert(!applied,'never retry a write');applied=true;return result;}
    if(applied)return after;
    const gate=gates.length>1?gates.shift():gates[0];
    return options.inspectOnly?{ok:true,dryRun:true,gate}:{...before,gate};
  };
  return f;
}
test('update accepts only bounded waits and never upgrades a rejected review to an apply',async()=>{
  assert.equal(parseArgs(['update','--wait-ms','0']).waitMs,0);
  for(const wait of ['-1','1.2','30001','NaN'])assert.throws(()=>parseArgs(['update','--wait-ms',wait]));
  assert.throws(()=>parseArgs(['apply','--expected-digest',dry.snapshotDigest,'--wait-ms','1']));
  const f=updateFixture({accept:false});await run({...update,expectedDigest:undefined},f.deps);noUpdate(f);
  assert.equal(f.output.at(-1).reason,'not_confirmed');
  const mismatch=updateFixture();await assert.rejects(run({...update,expectedDigest:'b'.repeat(64)},mismatch.deps),/digest/);noUpdate(mismatch);
});
test('incompatible or malformed preflight stops both commands before waiting, confirmation or writing',async()=>{
  const invalid=[undefined,null,{},reject,{...reject,compatible:true},{...adopt,compatible:false},
    {...adopt,compatible:'true'},{...adopt,mode:'unknown'},{...adopt,reason:undefined},{...adopt,reason:42},
    {...adopt,fromSchema:2},{...migrate,fromSchema:3},{...migrate,fromSchema:4},
    {...adopt,fromSchema:4,toSchema:4},{...migrate,toSchema:4},{...adopt,reason:'mismatch'}];
  for(const value of [undefined,null,0,-1,1.5,'3'])invalid.push({...migrate,fromSchema:value},{...migrate,toSchema:value});
  for(const compatibility of invalid)for(const options of [apply,update,{...update,expectedDigest:undefined}]){
    const f=updateFixture({before:{...dry,compatibility},gates:[busy('cache'),idleGate]});
    await assert.rejects(run(options,f.deps),compatibility===reject?/unsupported migration/:/compatibility/);
    assert.deepEqual(f.output.map(row=>row.stage),['dry-run']);
    assert.deepEqual(f.output[0].compatibility,compatibility);
    assert(!f.calls.some(([name])=>name==='wait'||name==='confirm'));
    assert.deepEqual(reloads(f),[['reload',{dryRun:true}]]);
  }
});
test('no differences means no confirmation, no waiting and no unload for either command',async()=>{
  for(const compatibility of [adopt,undefined,reject])for(const options of [apply,{...update,expectedDigest:undefined}]){
    const f=updateFixture({before:{...dry,changedFiles:[],compatibility},gates:[busy('cache')]});
    await run(options,f.deps);noUpdate(f);assert.equal(reloads(f).length,1);
    assert(!f.calls.some(([name])=>name==='wait'||name==='confirm'));
    assert.deepEqual(f.output.at(-1),{ok:true,stage:options.mode,skipped:true,reason:'no_changes'});
  }
});
test('migration is admitted for both commands; update verifies adoption of the reviewed target',async()=>{
  for(const options of [apply,update]){
    const f=updateFixture({before:{...dry,compatibility:migrate}});
    await run(options,f.deps);
    assert.equal(f.output.at(-1).stage,options.mode);assert.equal(f.output.at(-1).ok,true);
    assert.deepEqual(reloads(f).map(([,o])=>o.dryRun),options===apply?[true,false]:[true,false,true]);
  }
  for(const compatibility of [undefined,reject,migrate,{...adopt,fromSchema:2,toSchema:2},{...adopt,fromSchema:4,toSchema:4},
    {...adopt,fromSchema:null},{...adopt,toSchema:4},{...adopt,compatible:false}]){
    const f=updateFixture({before:{...dry,compatibility:migrate},after:{...post,compatibility}});
    await assert.rejects(run(update,f.deps),/compatibility|Post-update verification/);
    assert.deepEqual(reloads(f).map(([,o])=>o.dryRun),[true,false,true]);
    assert(!f.output.some(row=>row.stage==='update'&&row.ok));
  }
});
test('update retries lightweight background inspections only, then verifies the replacement and the zero diff',async()=>{
  const f=updateFixture({gates:[busy('background_read'),busy('observation_write'),idleGate]});
  await run({...update,expectedDigest:undefined},f.deps);
  assert.deepEqual(f.calls.filter(([k])=>k==='confirm'),[['confirm',dry.snapshotDigest]]);
  assert.deepEqual(f.output.map(o=>o.stage),['dry-run','waiting','waiting','apply','update']);
  assert.deepEqual(reloads(f).map(([,o])=>o.inspectOnly?'probe':o.dryRun?'scan':'apply'),['scan','probe','probe','apply','scan']);
  assert.equal(f.output.at(-1).remainingFiles,0);assert.equal(f.output.at(-1).gate.instanceId,'replacement');
  assert.equal(reloads(f)[3][1].expectedDigest,dry.snapshotDigest);
});
test('update refuses execution, unknown work, identity drift and exceeded wait budgets before writing',async()=>{
  for(const reason of ['execution','recommendation','worker_exit','maintenance','session_unverified','plugin_busy','unknown']){
    const f=updateFixture({gates:[busy(reason)]});await assert.rejects(run(update,f.deps),new RegExp(reason));
    assert.equal(f.deps.now(),0);noUpdate(f);
  }
  for(const gate of [busy('execution'),{...idleGate,instanceId:'another'},undefined]){
    const f=updateFixture({gates:[busy('warmup'),gate]});await assert.rejects(run(update,f.deps),/maintenance gate/);noUpdate(f);
  }
  for(const waitMs of [0,510]){
    const f=updateFixture({gates:[busy('cache')]});await assert.rejects(run({...update,waitMs},f.deps),/cache/);
    assert.equal(f.deps.now(),waitMs);noUpdate(f);
  }
});
test('an activated replacement may already be reading again during the post-check',async()=>{
  const f=updateFixture({after:{...post,gate:{...post.gate,idle:false,reason:'background_read'}}});
  await run(update,f.deps);assert.equal(f.output.at(-1).stage,'update');assert(f.output.at(-1).ok);
});
test('a failed update or post-check never retries apply or reports completed verification',async()=>{
  const blocked=['initializing','maintenance','offline','session_unverified'].map(reason=>({after:{...post,gate:{...post.gate,idle:false,reason}}}));
  for(const settings of [{result:{ok:false,error:'busy',rollback:true}},{after:dry},{after:{...post,gate:idleGate}},
    ...blocked,{after:{...post,snapshotDigest:null}}]){
    const f=updateFixture(settings);await assert.rejects(run(update,f.deps));
    assert.equal(reloads(f).filter(([,options])=>!options.dryRun).length,1);
    assert(!f.output.some(row=>row.stage==='update'&&row.ok));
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
    noUpdate(f);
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
