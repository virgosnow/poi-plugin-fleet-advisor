'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {parseArgs,uniqueTarget,run}=require('../../tools/dev/poi-hot-reload.cjs');
const home={valid:true,scene:'home',blocked:false};
const dry={ok:true,dryRun:true,changedFiles:['src/example.js'],workbenchDrafts:2};
const completed={ok:true,freshComponent:true,preview:true,draftPreserved:true,gameUnchanged:true,debuggerDetached:true};
function fixture({probes=[home,home],jobs=[{available:true,activeJobId:null},{available:true,activeJobId:null}],result=completed,dryResult=dry}={}){
  const calls=[],output=[];
  const deps={listTargets:async port=>{calls.push(['targets',port]);return [];},
    probeGame:async()=>{calls.push(['probe']);return probes.shift();},
    readJobStatus:async()=>{calls.push(['job']);return jobs.shift();},
    reload:async(_tabs,_root,isDry)=>{calls.push(['reload',isDry]);return isDry?dryResult:result;},
    write:value=>output.push(value)};
  return {deps,calls,output};
}
test('CLI requires an explicit action and validates connection options',()=>{
  assert.throws(()=>parseArgs([]),/Usage/);assert.throws(()=>parseArgs(['update']),/Usage/);
  assert.throws(()=>parseArgs(['apply','--cdp-port','0']),/Invalid/);
  assert.throws(()=>parseArgs(['apply','--cdp-port','9222','--cdp-port','9223']),/Usage/);
  assert.equal(parseArgs(['probe','--cdp-port','1234']).port,1234);
  assert.equal(parseArgs(['--help']).help,true);
});
test('CDP target selection rejects ambiguity and non-loopback debugger URLs',()=>{
  const target={type:'page',webSocketDebuggerUrl:'ws://127.0.0.1:9222/devtools/page/1'};
  assert.equal(uniqueTarget([target],()=>true,'main'),target);
  assert.throws(()=>uniqueTarget([],()=>true,'main'),/found 0/);
  assert.throws(()=>uniqueTarget([target,target],()=>true,'main'),/found 2/);
  assert.throws(()=>uniqueTarget([{...target,webSocketDebuggerUrl:'ws://example.com/x'}],()=>true,'main'),/loopback/);
});
test('probe and dry-run never perform an update',async()=>{
  for(const mode of ['probe','dry-run']){
    const f=fixture();await run({mode,port:9222,sourceRoot:'root'},f.deps);
    assert(!f.calls.some(([name,value])=>name==='reload'&&value===false));
    if(mode==='probe')assert(!f.calls.some(([name])=>name==='reload'));
    else assert.equal(f.output[0].stage,'dry-run');
  }
});
test('apply checks home and job state again after a successful dry-run',async()=>{
  const f=fixture();await run({mode:'apply',port:9222,sourceRoot:'root'},f.deps);
  assert.deepEqual(f.calls.map(call=>call.join(':')),['targets:9222','probe','job','reload:true','targets:9222','probe','job','reload:false']);
  assert.deepEqual(f.output.map(item=>item.stage),['dry-run','apply']);
});
test('unsafe or unverified states prevent a real update',async()=>{
  for(const options of [
    {probes:[{valid:true,scene:'other',blocked:false}]},
    {probes:[home,{valid:false,scene:'unknown',blocked:true}]},
    {jobs:[{available:false,reason:'MCP disabled'}]},
    {jobs:[{available:true,activeJobId:null},{available:true,activeJobId:'active'}]},
    {dryResult:{ok:true,dryRun:false,changedFiles:[]}},
  ]){
    const f=fixture(options);await assert.rejects(run({mode:'apply',port:9222,sourceRoot:'root'},f.deps));
    assert(!f.calls.some(([name,value])=>name==='reload'&&value===false));
  }
});
test('failed update verification reports the result and rejects success',async()=>{
  const f=fixture({result:{...completed,draftPreserved:false}});
  await assert.rejects(run({mode:'apply',port:9222,sourceRoot:'root'},f.deps),/verification is incomplete/);
  assert.equal(f.output.at(-1).draftPreserved,false);
});
