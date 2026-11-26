'use strict';
// Development-only CDP client. Never sends game input or calls game handlers.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const DEFAULT_ROOT=path.resolve(__dirname,'../..');
const USAGE='Usage: node tools/dev/poi-hot-reload.cjs <probe|dry-run|apply> [--maintenance] [--cdp-port PORT] [--source-root PATH]';
function parseArgs(args){
  if(args.length===1&&['-h','--help'].includes(args[0]))return {help:true};
  const mode=args[0];if(!['probe','dry-run','apply'].includes(mode))throw Error(USAGE);
  let port=9222,sourceRoot=DEFAULT_ROOT,maintenance=false;const seen=new Set();
  for(let i=1;i<args.length;){
    const key=args[i++];
    if(key==='--maintenance'){
      if(seen.has(key))throw Error(USAGE);
      seen.add(key);maintenance=true;continue;
    }
    const value=args[i++];
    if(!['--cdp-port','--source-root'].includes(key)||seen.has(key)||!value||value.startsWith('--'))throw Error(USAGE);
    seen.add(key);
    if(key==='--cdp-port'){
      if(!/^\d+$/.test(value)||Number(value)<1||Number(value)>65535)throw Error('Invalid CDP port');
      port=Number(value);
    }else sourceRoot=path.resolve(value);
  }
  return {mode,port,sourceRoot,maintenance};
}
function uniqueTarget(tabs,predicate,label){
  const matches=tabs.filter(predicate);
  if(matches.length!==1)throw Error(`Expected one ${label} target; found ${matches.length}`);
  const ws=new URL(matches[0].webSocketDebuggerUrl);
  if(ws.protocol!=='ws:'||!['127.0.0.1','localhost','[::1]'].includes(ws.hostname))throw Error('CDP target is not loopback');
  return matches[0];
}
function ensureHome(probe){
  if(probe?.valid!==true||probe.scene!=='home'||probe.blocked!==false)
    throw Error(`Game is not confirmed at idle home: ${probe?.reason||probe?.scene||'unknown'}`);
}
function maintenanceTarget(tabs,probe){
  if(probe?.valid!==false||probe?.blocked!==true||probe?.reason!=='Game renderer unavailable in game frames')
    throw Error('Maintenance mode requires an unavailable game renderer; other states remain blocked');
  const target=uniqueTarget(tabs,t=>t.type==='webview'&&/^https:\/\/play\.games\.dmm\.com\/game\/kancolle(?:[/?#]|$)/.test(t.url),'game webview');
  if(!target.id)throw Error('Game webview identity is unavailable');
  return {id:target.id,url:target.url};
}
function ensureReport(report,apply=false){
  if(!report?.ok)throw Error(`Hot reload failed: ${report?.error||'invalid response'}`);
  if(apply&&['freshComponent','preview','draftPreserved','gameUnchanged','debuggerDetached'].some(key=>report[key]!==true))
    throw Error('Hot reload verification is incomplete; inspect its result and backup');
}
function ensureIdle(job){
  if(job?.available!==true||job.activeJobId!==null)throw Error('Cannot confirm no active plugin job; enable MCP and retry');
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
  const target=uniqueTarget(tabs,t=>t.type==='webview'&&/^https:\/\/play\.games\.dmm\.com\/game\/kancolle(?:[/?#]|$)/.test(t.url),'game webview');
  const client=await connect(target);
  try{
    const reader=require(path.join(sourceRoot,'src/host/control_reader.js')).readControlSnapshot;
    await client.call('Runtime.enable');
    const contexts=client.contexts.filter(c=>c.auxData?.isDefault&&/^https?:\/\/[^/]*kancolle-server\.com(?::\d+)?$/.test(c.origin||''));
    const results=[];
    for(const context of contexts){
      try{const result=await client.evaluate(`(()=>{const r=(${reader.toString()})();return {valid:r.valid,scene:r.scene,blocked:r.blocked,reason:r.reason,interruption:r.interruption}})()`,context.id);
        if(result?.valid||result?.reason!=='Game renderer unavailable')results.push(result);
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
  if(status.activeJobId!==null)throw Error('Plugin job is active; wait before updating');
  return {available:true,activeJobId:null};
}
async function reload(tabs,sourceRoot,dryRun){
  const target=uniqueTarget(tabs,t=>t.type==='page'&&t.url.endsWith('/index.html'),'poi main window');
  const client=await connect(target);
  try{
    const source=fs.readFileSync(path.join(sourceRoot,'tools/dev/hot-reload.js'),'utf8');
    await client.evaluate(source);
    return await client.evaluate(`window.__hotReload(${JSON.stringify({dryRun,sourceRoot})})`);
  }finally{client.close();}
}
async function run(options,deps={listTargets,probeGame,readJobStatus,reload,write:value=>console.log(JSON.stringify(value))}){
  if(options.help){deps.write(USAGE);return;}
  const tabs=await deps.listTargets(options.port),probe=await deps.probeGame(tabs,options.sourceRoot);
  if(options.mode==='probe'){deps.write({probe});return;}
  const maintenance=options.maintenance?maintenanceTarget(tabs,probe):null;
  if(!maintenance)ensureHome(probe);
  const job=await deps.readJobStatus();
  // Dry runs can diagnose unavailable MCP; an actual update fails closed
  // unless an independent live status read confirms there is no active job.
  const dry=await deps.reload(tabs,options.sourceRoot,true);ensureReport(dry);
  if(dry.dryRun!==true||!Array.isArray(dry.changedFiles))throw Error('Invalid hot reload dry-run response');
  deps.write({stage:'dry-run',probe,job,...dry});
  if(options.mode==='dry-run')return;
  ensureIdle(job);
  const freshTabs=await deps.listTargets(options.port),freshProbe=await deps.probeGame(freshTabs,options.sourceRoot);
  if(maintenance){
    const fresh=maintenanceTarget(freshTabs,freshProbe);
    if(fresh.id!==maintenance.id||fresh.url!==maintenance.url)throw Error('Game webview changed during maintenance preflight');
  }else ensureHome(freshProbe);
  ensureIdle(await deps.readJobStatus());
  const result=await deps.reload(freshTabs,options.sourceRoot,false);
  deps.write({stage:'apply',...result});ensureReport(result,true);
}
if(require.main===module){
  try{run(parseArgs(process.argv.slice(2))).catch(error=>{console.error(error.message);process.exitCode=1;});}
  catch(error){console.error(error.message);process.exitCode=1;}
}
module.exports={parseArgs,uniqueTarget,ensureHome,ensureIdle,ensureReport,run};
