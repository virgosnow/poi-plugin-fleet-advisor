'use strict';
// Development-only CDP client. Never sends game input or calls game handlers.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const DEFAULT_ROOT=path.resolve(__dirname,'../..');
const USAGE='Usage: node tools/dev/poi-hot-reload.cjs <probe|dry-run|update [--expected-digest SHA256] [--wait-ms 0..30000]|apply --expected-digest SHA256> [--cdp-port PORT] [--source-root PATH]';
const validDigest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
const transient=new Set(['background_read','observation_write','logging','warmup','cache','map_load']);
function validateCommand(options){
  const {mode,expectedDigest,waitMs}=options;
  if(!['probe','dry-run','apply','update'].includes(mode)||
    Object.keys(options).some(key=>!['mode','port','sourceRoot','expectedDigest','waitMs'].includes(key)))throw Error(USAGE);
  if(waitMs!==undefined&&(mode!=='update'||!Number.isInteger(waitMs)||waitMs<0||waitMs>30000))throw Error(USAGE);
  if(mode==='apply'&&expectedDigest===undefined)throw Error('Reviewed snapshot digest missing; '+USAGE);
  if(expectedDigest!==undefined){
    if(!['apply','update'].includes(mode))throw Error(USAGE);
    if(!validDigest(expectedDigest))throw Error('Invalid expected digest');
  }
}
function parseArgs(args){
  if(args.length===1&&['-h','--help'].includes(args[0]))return {help:true};
  const options={mode:args[0],port:9222,sourceRoot:DEFAULT_ROOT},seen=new Set();
  for(let i=1;i<args.length;){
    const key=args[i++],value=args[i++];
    if(seen.has(key)||!value||value.startsWith('--'))throw Error(USAGE);
    seen.add(key);
    if(key==='--cdp-port'){
      if(!/^\d+$/.test(value)||Number(value)<1||Number(value)>65535)throw Error('Invalid CDP port');
      options.port=Number(value);
    }else if(key==='--expected-digest')options.expectedDigest=value;
    else if(key==='--source-root')options.sourceRoot=path.resolve(value);
    else if(key==='--wait-ms'&&/^\d+$/.test(value))options.waitMs=Number(value);
    else throw Error(USAGE);
  }
  validateCommand(options);return options;
}
function uniqueTarget(tabs,predicate,label){
  const matches=tabs.filter(predicate);
  if(matches.length!==1)throw Error(`Expected one ${label} target; found ${matches.length}`);
  const ws=new URL(matches[0].webSocketDebuggerUrl);
  if(ws.protocol!=='ws:'||!['127.0.0.1','localhost','[::1]'].includes(ws.hostname))throw Error('CDP target is not loopback');
  return matches[0];
}
function mainTarget(tabs){
  const target=uniqueTarget(tabs,t=>t.type==='page'&&t.url?.endsWith('/index.html'),'poi main window');
  if(!nonempty(target.id)||!target.url.startsWith('file:///'))throw Error('Main window identity is unavailable');
  return target;
}
function gameTarget(tabs){
  const target=uniqueTarget(tabs,t=>t.type==='webview'&&/^https:\/\/play\.games\.dmm\.com\/game\/kancolle(?:[/?#]|$)/.test(t.url),'game webview');
  if(!nonempty(target.id))throw Error('Game webview identity is unavailable');
  return target;
}
// Input guards and scenes do not identify a game document. Navigation can
// keep both the target and frame IDs, so also bind performance.timeOrigin.
function isSnapshotAllowed(snapshot){
  return !!snapshot&&typeof snapshot==='object'&&!Array.isArray(snapshot)&&nonempty(snapshot.frameId)&&
    Number.isFinite(snapshot.documentId)&&snapshot.documentId>0;
}
function classifySnapshot(snapshot){
  return isSnapshotAllowed(snapshot)?{classification:'identified',reason:'Game document identified'}:
    {classification:'unknown',reason:'Game document identity unavailable'};
}
function sameIdentity(before,after){
  return isSnapshotAllowed(before)&&isSnapshotAllowed(after)&&nonempty(before.id)&&nonempty(before.url)&&
    before.id===after.id&&before.url===after.url&&before.frameId===after.frameId&&before.documentId===after.documentId;
}
function ensureReport(report,apply=false){
  if(report?.ok!==true)throw Error(`Hot reload failed: ${report?.error||'invalid response'}`);
  if(apply&&['freshComponent','preview','draftPreserved','gameIdentityUnchanged','debuggerDetached','maintenanceProtected'].some(key=>report[key]!==true))
    throw Error('Hot reload verification is incomplete; inspect its result and backup');
}
function ensureCompatibility(compatibility,expectedSchema){
  const {compatible,fromSchema,toSchema,mode,reason}=compatibility??{};
  const {supportsTransition}=require('./reload-transaction');
  if(compatible!==true||!supportsTransition(fromSchema,toSchema,mode)||reason!==null){
    const stage=expectedSchema===undefined?'Hot reload preflight':'Post-update verification';
    throw Error(`${stage} failed: compatibility check refused (${nonempty(reason)?reason:'missing or invalid report'})`);
  }
  if(expectedSchema!==undefined&&(mode!=='adopt'||toSchema!==expectedSchema))
    throw Error(`Post-update verification failed: expected adoption of schema ${expectedSchema}`);
  return toSchema;
}
function ensureIdle(job){
  if(job?.activeJobId!=null)throw Error('Active plugin job reported by MCP; wait before updating');
  if(job?.available!==false&&(job?.available!==true||job.activeJobId!==null))throw Error('Cannot verify plugin job status via MCP');
}
function ensureGate(gate,instanceId){
  if(gate?.supported!==true)throw Error('Plugin maintenance gate unavailable; update refused');
  if(!nonempty(gate.instanceId)||instanceId!==undefined&&gate.instanceId!==instanceId)
    throw Error('Plugin maintenance gate instance identity unavailable or changed; update refused');
  if(gate.idle!==true)throw Error(`Plugin maintenance gate is busy: ${gate.reason||'unknown'}`);
}
function connect(target){
  if(typeof WebSocket!=='function')throw Error('This development tool requires Node.js 22 or newer');
  return new Promise((resolve,reject)=>{
    const ws=new WebSocket(target.webSocketDebuggerUrl),contexts=[],pending=new Map();let sequence=0;
    const timer=setTimeout(()=>{ws.close();reject(Error('CDP connection timed out'));},8000);
    ws.onerror=()=>{clearTimeout(timer);reject(Error('CDP connection failed'));};
    ws.onopen=()=>{
      clearTimeout(timer);
      const call=(method,params={})=>new Promise((yes,no)=>{
        const id=++sequence,timeout=setTimeout(()=>{pending.delete(id);no(Error(`CDP ${method} timed out`));},45000);
        pending.set(id,{yes,no,timeout});ws.send(JSON.stringify({id,method,params}));
      });
      const evaluate=async(expression,contextId)=>{
        const result=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,...contextId===undefined?{}:{contextId}});
        if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);
        return result.result.value;
      };
      resolve({call,evaluate,contexts,close:()=>ws.close()});
    };
    ws.onmessage=event=>{
      const m=JSON.parse(event.data);
      if(m.method==='Runtime.executionContextCreated')contexts.push(m.params.context);
      const request=pending.get(m.id);if(!request)return;
      pending.delete(m.id);clearTimeout(request.timeout);
      if(m.error)request.no(Error(m.error.message));else request.yes(m.result);
    };
    ws.onclose=()=>{for(const request of pending.values()){clearTimeout(request.timeout);request.no(Error('CDP connection closed'));}pending.clear();};
  });
}
async function jsonFetch(url,options={}){
  const response=await fetch(url,{...options,signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error(`Local endpoint returned HTTP ${response.status}`);
  return response.json();
}
async function listTargets(port){
  const tabs=await jsonFetch(`http://127.0.0.1:${port}/json/list`);
  if(!Array.isArray(tabs))throw Error('Invalid CDP target list');return tabs;
}
async function probeGame(tabs,sourceRoot){
  const client=await connect(gameTarget(tabs));
  try{
    const reader=require(path.join(sourceRoot,'src/host/control_reader.js')).readControlSnapshot;
    await client.call('Runtime.enable');
    const contexts=client.contexts.filter(c=>c.auxData?.isDefault&&/^https?:\/\/(?:[a-z0-9-]+\.)*kancolle-server\.com(?::\d+)?$/.test(c.origin||''));
    const results=[];
    for(const context of contexts){
      try{const result=await client.evaluate(`(()=>{const {documentId,valid,scene,blocked,reason,interruption}=(${reader.toString()})();return {documentId,valid,scene,blocked,reason,interruption}})()`,context.id);
        if(result?.valid||result?.reason!=='Game renderer unavailable')results.push({...result,frameId:context.auxData.frameId});
      }catch(error){if(!/context|Cannot find/i.test(error.message))throw error;}
    }
    if(results.length>1)throw Error('Multiple game frames returned control observations');
    return results[0]||{valid:false,blocked:true,reason:'Game renderer unavailable in game frames'};
  }finally{client.close();}
}
async function readJobStatus(){
  let settings;
  try{settings=JSON.parse(fs.readFileSync(path.join(os.homedir(),'.poi-plugin-fleet-advisor','mcp-state.json'),'utf8'));}
  catch(error){if(error.code==='ENOENT')return {available:false,reason:'MCP settings unavailable'};throw error;}
  if(settings.mcpEnabled!==true)return {available:false,reason:'MCP disabled'};
  const port=Number(settings.httpPort);
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid configured MCP port');
  const response=await jsonFetch(`http://127.0.0.1:${port}/mcp`,{method:'POST',headers:{'content-type':'application/json',accept:'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'fleet_advisor_get_status',arguments:{}}})});
  const status=response?.result?.structuredContent;
  if(response?.error||response?.result?.isError||!status||!Object.hasOwn(status,'activeJobId'))throw Error('Cannot verify plugin job status');
  return {available:true,activeJobId:status.activeJobId};
}
async function reload(tabs,sourceRoot,options){
  const client=await connect(mainTarget(tabs));
  try{
    const source=fs.readFileSync(path.join(sourceRoot,'tools/dev/hot-reload.js'),'utf8');
    await client.evaluate(source);
    return await client.evaluate(`window.__hotReload(${JSON.stringify({sourceRoot,...options})})`);
  }finally{client.close();}
}
async function confirm(){
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('Review the dry-run and supply --expected-digest to update non-interactively');
  const terminal=require('node:readline/promises').createInterface({input:process.stdin,output:process.stderr});
  try{return (await terminal.question('应用以上文件差异？[y/N] ')).trim().toLowerCase()==='y';}
  finally{terminal.close();}
}
function gameIdentity(tabs,probe){
  const {id,url}=gameTarget(tabs);
  return {id,url,documentId:probe?.documentId,frameId:probe?.frameId};
}
const defaults={listTargets,probeGame,readJobStatus,reload,confirm,write:value=>console.log(JSON.stringify(value))};
async function run(options,deps=defaults){
  if(options.help){deps.write(USAGE);return;}
  validateCommand(options);
  const {mode,expectedDigest,sourceRoot,port}=options;
  const tabs=await deps.listTargets(port),main=mainTarget(tabs);
  const probe=await deps.probeGame(tabs,sourceRoot),identity=gameIdentity(tabs,probe);
  const classification=classifySnapshot(probe);
  const job=mode==='probe'?null:await deps.readJobStatus();
  const inspect=()=>deps.reload(tabs,sourceRoot,{dryRun:true,inspectOnly:true});
  const dry=mode==='probe'?await inspect():await deps.reload(tabs,sourceRoot,{dryRun:true});
  ensureReport(dry);
  if(dry.dryRun!==true)throw Error('Invalid hot reload dry-run response');
  const gate=dry.gate??{supported:false,idle:false,reason:'Plugin maintenance gate unavailable'};
  const observation={probe:{scene:probe?.scene,valid:probe?.valid,blocked:probe?.blocked,reason:probe?.reason,interruption:probe?.interruption},classification,gate};
  if(mode==='probe'){deps.write({stage:'probe',...observation});return;}
  const {snapshotDigest,changedFiles}=dry;
  if(!Array.isArray(changedFiles)||!validDigest(snapshotDigest))throw Error('Invalid hot reload dry-run response');
  deps.write({...dry,...observation,stage:'dry-run',job:{available:job?.available,busy:job?.activeJobId!=null,reason:job?.reason}});
  if(mode==='dry-run')return;
  if(expectedDigest!==undefined&&expectedDigest!==snapshotDigest)throw Error('Reviewed snapshot digest missing or changed; inspect dry-run and retry');
  if(!changedFiles.length){deps.write({stage:mode,ok:true,skipped:true,reason:'no_changes'});return;}
  const targetSchema=ensureCompatibility(dry.compatibility);
  ensureIdle(job);
  if(!isSnapshotAllowed(probe))throw Error(classification.reason);
  const instanceId=gate.instanceId;
  const pause=deps.pause||require('node:timers/promises').setTimeout,now=deps.now||(()=>performance.now());
  const deadline=now()+(mode==='update'?options.waitMs??3000:0);
  let current=gate;
  while(current?.supported===true&&nonempty(instanceId)&&current.instanceId===instanceId&&current.idle===false&&transient.has(current.reason)){
    const remaining=Math.ceil(deadline-now());if(remaining<=0)break;
    deps.write({stage:'waiting',reason:current.reason,remainingMs:remaining});
    await pause(Math.min(250,remaining));
    const status=await inspect();ensureReport(status);
    if(status.dryRun!==true)throw Error('Invalid maintenance gate inspection');
    current=status.gate;
  }
  ensureGate(current,instanceId);
  if(!expectedDigest&&(await deps.confirm?.(dry))!==true){
    deps.write({stage:mode,ok:false,skipped:true,reason:'not_confirmed'});return;
  }
  const verifyIdentity=async()=>{
    const freshTabs=await deps.listTargets(port),freshMain=mainTarget(freshTabs);
    if(freshMain.id!==main.id||freshMain.url!==main.url)throw Error('Main window identity changed during preflight');
    const freshProbe=await deps.probeGame(freshTabs,sourceRoot);
    if(!sameIdentity(identity,gameIdentity(freshTabs,freshProbe)))throw Error('Game webview or document identity changed during preflight');
    return freshTabs;
  };
  const freshTabs=await verifyIdentity();ensureIdle(await deps.readJobStatus());
  // Only read-only admission probes may be retried. A write is never retried.
  const result=await deps.reload(freshTabs,sourceRoot,{dryRun:false,expectedDigest:snapshotDigest,expectedInstanceId:instanceId,expectedDocumentId:identity.documentId});
  deps.write({...result,stage:'apply'});ensureReport(result,true);
  if(mode==='apply')return;
  const verified=await deps.reload(await verifyIdentity(),sourceRoot,{dryRun:true});ensureReport(verified);
  ensureCompatibility(verified.compatibility,targetSchema);
  if(verified.dryRun!==true||!Array.isArray(verified.changedFiles)||verified.changedFiles.length||!validDigest(verified.snapshotDigest)||
    verified.installed!==dry.installed||verified.gate?.supported!==true||!nonempty(verified.gate.instanceId)||verified.gate.instanceId===instanceId||
    typeof verified.gate.idle!=='boolean'||['offline','initializing','maintenance','session_unverified'].includes(verified.gate.reason))
    throw Error('Post-update verification failed; inspect the installed files and instance');
  const after=await deps.readJobStatus();
  if(typeof after?.available!=='boolean'||job.available&&!after.available||after.available&&!Object.hasOwn(after,'activeJobId'))
    throw Error('MCP did not return after update');
  deps.write({stage:'update',ok:true,updatedFiles:changedFiles.length,remainingFiles:0,workbenchDrafts:result.workbenchDrafts,
    draftPreserved:result.draftPreserved,gate:verified.gate,job:{available:after.available,busy:after.activeJobId!=null}});
}
if(require.main===module){
  try{run(parseArgs(process.argv.slice(2))).catch(error=>{console.error(error.message);process.exitCode=1;});}
  catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={parseArgs,uniqueTarget,ensureIdle,ensureReport,run,classifySnapshot,isSnapshotAllowed,sameIdentity,
  listTargets,mainTarget,connect};
