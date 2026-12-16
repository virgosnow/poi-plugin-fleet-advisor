'use strict';
// Development-only CDP client. Never sends game input or calls game handlers.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const safety=require('./hot-reload-safety');
const DEFAULT_ROOT=path.resolve(__dirname,'../..');
const USAGE='Usage: node tools/dev/poi-hot-reload.cjs <probe|dry-run|apply --expected-digest SHA256|export-drafts --expected-digest SHA256|restore-drafts --draft-digest SHA256> [--cdp-port PORT] [--source-root PATH]';
const validDigest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
function validateCommand({mode,expectedDigest,draftDigest,maintenance,confirmUnknown}){
  if(!['probe','dry-run','apply','export-drafts','restore-drafts'].includes(mode)||maintenance||confirmUnknown)throw Error(USAGE);
  const reviewed=mode==='apply'||mode==='export-drafts';
  if((!reviewed&&expectedDigest!==undefined)||(mode!=='restore-drafts'&&draftDigest!==undefined))throw Error(USAGE);
  if(reviewed&&expectedDigest===undefined)throw Error('Reviewed snapshot digest missing; '+USAGE);
  if(reviewed&&!validDigest(expectedDigest))throw Error('Invalid expected digest');
  if(mode==='restore-drafts'&&!validDigest(draftDigest))throw Error('Invalid or missing draft digest; '+USAGE);
}
function parseArgs(args){
  if(args.length===1&&['-h','--help'].includes(args[0]))return {help:true};
  const mode=args[0];
  let port=9222,sourceRoot=DEFAULT_ROOT,expectedDigest,draftDigest;const seen=new Set();
  for(let i=1;i<args.length;){
    const key=args[i++],value=args[i++];
    if(!['--cdp-port','--source-root','--expected-digest','--draft-digest'].includes(key)||seen.has(key)||!value||value.startsWith('--'))throw Error(USAGE);
    seen.add(key);
    if(key==='--cdp-port'){
      if(!/^\d+$/.test(value)||Number(value)<1||Number(value)>65535)throw Error('Invalid CDP port');
      port=Number(value);
    }else if(key==='--expected-digest')expectedDigest=value;
    else if(key==='--draft-digest')draftDigest=value;
    else sourceRoot=path.resolve(value);
  }
  const options={mode,port,sourceRoot,expectedDigest,draftDigest};
  validateCommand(options);
  return options;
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
  if(typeof target.id!=='string'||!target.id.trim()||!target.url.startsWith('file:///'))throw Error('Main window identity is unavailable');
  return target;
}
function gameTarget(tabs){
  const target=uniqueTarget(tabs,t=>t.type==='webview'&&/^https:\/\/play\.games\.dmm\.com\/game\/kancolle(?:[/?#]|$)/.test(t.url),'game webview');
  if(typeof target.id!=='string'||!target.id.trim())throw Error('Game webview identity is unavailable');
  return target;
}
function ensureReport(report,apply=false){
  if(report?.ok!==true)throw Error(`Hot reload failed: ${report?.error||'invalid response'}`);
  if(apply&&['freshComponent','preview','draftPreserved','gameIdentityUnchanged','debuggerDetached','maintenanceProtected'].some(key=>report[key]!==true))
    throw Error('Hot reload verification is incomplete; inspect its result and backup');
}
function ensureIdle(job,requireMcp=false){
  // Only the legacy draft export requires positive MCP evidence of idle.
  if(job?.activeJobId!=null)throw Error('Active plugin job reported by MCP; wait before updating');
  if(job?.available===false&&!requireMcp)return;
  if(job?.available!==true||job.activeJobId!==null)throw Error('Cannot verify plugin job status via MCP');
}
function ensureGate(gate){
  if(gate?.supported!==true)throw Error('Plugin maintenance gate unavailable; update refused');
  if(gate.idle!==true)throw Error('Plugin maintenance gate is busy or idle state is unknown; update refused');
  if(typeof gate.instanceId!=='string'||!gate.instanceId.trim())throw Error('Plugin maintenance gate instance identity unavailable; update refused');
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
async function reload(tabs,sourceRoot,dryRun,expectedDigest,expectedInstanceId,bootstrapOptions,expectedDocumentId){
  const client=await connect(mainTarget(tabs));
  try{
    const source=fs.readFileSync(path.join(sourceRoot,'tools/dev/hot-reload.js'),'utf8');
    await client.evaluate(source);
    const options={dryRun,sourceRoot,expectedDigest,expectedInstanceId,expectedDocumentId,...bootstrapOptions};
    return await client.evaluate(`window.__hotReload(${JSON.stringify(options)})`);
  }finally{client.close();}
}
function gameIdentity(tabs,probe){
  const {id,url}=gameTarget(tabs);
  return {id,url,documentId:probe?.documentId,frameId:probe?.frameId};
}
async function run(options,deps={listTargets,probeGame,readJobStatus,reload,write:value=>console.log(JSON.stringify(value))}){
  if(options.help){deps.write(USAGE);return;}
  validateCommand(options);
  const {mode,expectedDigest,draftDigest}=options;
  const tabs=await deps.listTargets(options.port),main=mainTarget(tabs);
  const probe=await deps.probeGame(tabs,options.sourceRoot),identity=gameIdentity(tabs,probe);
  const classification=safety.classifySnapshot(probe);
  const job=mode==='probe'?null:await deps.readJobStatus();
  // Even a legacy plugin without a maintenance API must be diagnosable. Only
  // the renderer can inspect the installed module; MCP cannot supply a gate.
  const dry=await deps.reload(tabs,options.sourceRoot,true);ensureReport(dry);
  if(dry.dryRun!==true)throw Error('Invalid hot reload dry-run response');
  const gate=dry.gate??{supported:false,idle:false,reason:'Plugin maintenance gate unavailable'};
  // Keep the target URL, document identifiers and job IDs out of diagnostics.
  const observation={probe:{scene:probe?.scene,valid:probe?.valid,blocked:probe?.blocked,reason:probe?.reason,interruption:probe?.interruption},classification,gate};
  if(mode==='probe'){deps.write({stage:'probe',...observation});return;}
  const {snapshotDigest}=dry;
  if(!Array.isArray(dry.changedFiles)||!validDigest(snapshotDigest))throw Error('Invalid hot reload dry-run response');
  deps.write({...dry,...observation,stage:'dry-run',job:{available:job?.available,busy:job?.activeJobId!=null,reason:job?.reason}});
  if(mode==='dry-run')return;
  if(mode!=='restore-drafts'&&expectedDigest!==snapshotDigest)throw Error('Reviewed snapshot digest missing or changed; inspect dry-run and retry');
  let bootstrapOptions;
  switch(mode){
    case 'apply':
      ensureGate(dry.gate);
      break;
    case 'export-drafts':
      // A diagnostic fallback for a missing response is not evidence of a legacy plugin.
      if(dry.gate?.supported!==false)throw Error('Draft export requires a confirmed legacy plugin without a maintenance gate');
      bootstrapOptions={bootstrap:mode};
      break;
    case 'restore-drafts':
      ensureGate(dry.gate);
      if(dry.changedFiles.length)throw Error('Draft restore requires no changed files; finish the manual installation first');
      bootstrapOptions={bootstrap:mode,draftDigest};
      break;
    default:throw Error(USAGE);
  }
  const expectedInstanceId=dry.gate?.instanceId;
  ensureIdle(job,mode==='export-drafts');
  if(!safety.isSnapshotAllowed(probe))throw Error(classification.reason);
  const freshTabs=await deps.listTargets(options.port),freshMain=mainTarget(freshTabs);
  if(freshMain.id!==main.id||freshMain.url!==main.url)throw Error('Main window identity changed during preflight');
  const freshProbe=await deps.probeGame(freshTabs,options.sourceRoot);
  if(!safety.sameIdentity(identity,gameIdentity(freshTabs,freshProbe)))throw Error('Game webview or document identity changed during preflight');
  ensureIdle(await deps.readJobStatus(),mode==='export-drafts');
  const result=await deps.reload(freshTabs,options.sourceRoot,false,snapshotDigest,expectedInstanceId,bootstrapOptions,freshProbe.documentId);
  if(mode==='apply'){
    deps.write({...result,stage:mode});ensureReport(result,true);
    return;
  }
  ensureReport(result);
  // Only return the receipt, never draft contents or arbitrary renderer fields.
  if(mode==='export-drafts'){
    if(result.exported!==true||!validDigest(result.draftDigest))throw Error('Invalid draft export receipt');
    deps.write({ok:true,stage:mode,draftDigest:result.draftDigest,exported:true});
  }else{
    if(result.draftRestored!==true)throw Error('Draft restoration not confirmed');
    deps.write({ok:true,stage:mode,draftRestored:true,...(result.cleanupRequired===true?{cleanupRequired:true}:{})});
  }
}
if(require.main===module){
  try{run(parseArgs(process.argv.slice(2))).catch(error=>{console.error(error.message);process.exitCode=1;});}
  catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={parseArgs,uniqueTarget,ensureIdle,ensureReport,run};
